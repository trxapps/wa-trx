import { handleCorsPreflight } from "../_shared/cors.ts";
import {
  generateOpaqueToken,
  sha256Hex,
  timingSafeEqualString,
} from "../_shared/crypto.ts";
import { errorResponse, jsonResponse, methodNotAllowed, readJsonBody } from "../_shared/http.ts";
import { getServiceClient } from "../_shared/supabase.ts";

const MAX_FAILED_ATTEMPTS = 5;
const WINDOW_MS = 15 * 60 * 1000;
const LOCKOUT_MS = 15 * 60 * 1000;
const DEFAULT_SESSION_HOURS = 12;

function getClientKey(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const realIp = req.headers.get("x-real-ip")?.trim();
  return `pin:${forwarded || realIp || "global"}`;
}

Deno.serve(async (req) => {
  const preflight = handleCorsPreflight(req);
  if (preflight) return preflight;
  if (req.method !== "POST") return methodNotAllowed(req, "POST");

  const expectedPin = Deno.env.get("PIN_LOGIN");
  if (!expectedPin || !expectedPin.trim()) {
    return errorResponse(
      req,
      "PIN_NOT_CONFIGURED",
      "PIN_LOGIN secret is not configured in Supabase Edge Function Secrets.",
      503
    );
  }

  const parsed = await readJsonBody<{ pin?: unknown }>(req, 4096);
  if (!parsed.ok) {
    return errorResponse(req, "INVALID_REQUEST", parsed.message, parsed.status);
  }

  const submittedPin = typeof parsed.data.pin === "string" ? parsed.data.pin : "";
  if (!submittedPin) {
    return errorResponse(req, "PIN_REQUIRED", "Enter your PIN to continue.", 400);
  }

  const supabase = getServiceClient();
  const rateKey = await sha256Hex(getClientKey(req));
  const now = Date.now();

  const { data: attempt } = await supabase
    .from("wa_login_attempts")
    .select("failed_count, window_started_at, locked_until")
    .eq("key", rateKey)
    .maybeSingle();

  if (attempt?.locked_until && new Date(attempt.locked_until).getTime() > now) {
    const retryAfterSec = Math.ceil((new Date(attempt.locked_until).getTime() - now) / 1000);
    return errorResponse(
      req,
      "RATE_LIMITED",
      `Too many failed attempts. Try again in ${Math.ceil(retryAfterSec / 60)} min.`,
      429,
      { retry_after_seconds: retryAfterSec }
    );
  }

  const matches = await timingSafeEqualString(submittedPin, expectedPin);

  if (!matches) {
    const windowExpired =
      !attempt?.window_started_at ||
      now - new Date(attempt.window_started_at).getTime() > WINDOW_MS;
    const nextFailed = windowExpired ? 1 : (attempt?.failed_count ?? 0) + 1;
    const windowStartedAt = windowExpired
      ? new Date(now).toISOString()
      : attempt!.window_started_at;
    const lockedUntil =
      nextFailed >= MAX_FAILED_ATTEMPTS
        ? new Date(now + LOCKOUT_MS).toISOString()
        : null;

    await supabase.from("wa_login_attempts").upsert({
      key: rateKey,
      failed_count: nextFailed,
      window_started_at: windowStartedAt,
      locked_until: lockedUntil,
    });

    if (lockedUntil) {
      return errorResponse(
        req,
        "RATE_LIMITED",
        "Too many failed attempts. Login is temporarily locked for 15 minutes.",
        429,
        { retry_after_seconds: Math.ceil(LOCKOUT_MS / 1000) }
      );
    }

    const remaining = Math.max(0, MAX_FAILED_ATTEMPTS - nextFailed);
    return errorResponse(
      req,
      "INVALID_PIN",
      `Incorrect PIN. ${remaining} attempt${remaining === 1 ? "" : "s"} remaining before lockout.`,
      401
    );
  }

  // Clear failed attempt state after valid login
  await supabase.from("wa_login_attempts").delete().eq("key", rateKey);

  const sessionHoursRaw = Number(Deno.env.get("WA_SESSION_TTL_HOURS") ?? DEFAULT_SESSION_HOURS);
  const sessionHours = Number.isFinite(sessionHoursRaw) && sessionHoursRaw >= 1 && sessionHoursRaw <= 72
    ? sessionHoursRaw
    : DEFAULT_SESSION_HOURS;

  const rawToken = generateOpaqueToken(32);
  const tokenHash = await sha256Hex(rawToken);
  const expiresAt = new Date(now + sessionHours * 60 * 60 * 1000).toISOString();

  const { error: insertError } = await supabase.from("wa_sessions").insert({
    token_hash: tokenHash,
    expires_at: expiresAt,
  });

  if (insertError) {
    console.error("wa-login session insert failed");
    return errorResponse(req, "SESSION_CREATE_FAILED", "Could not create session.", 500);
  }

  return jsonResponse(req, {
    ok: true,
    session_token: rawToken,
    expires_at: expiresAt,
  });
});
