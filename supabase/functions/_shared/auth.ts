import { sha256Hex } from "./crypto.ts";
import { errorResponse } from "./http.ts";
import { getServiceClient } from "./supabase.ts";

export interface ValidatedSession {
  id: string;
  expiresAt: string;
  tokenHash: string;
}

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.get("authorization");
  if (!header || !header.toLowerCase().startsWith("bearer ")) {
    return null;
  }
  const token = header.slice(7).trim();
  return token.length >= 16 ? token : null;
}

export async function requireSession(
  req: Request
): Promise<{ ok: true; session: ValidatedSession } | { ok: false; response: Response }> {
  const token = extractBearerToken(req);
  if (!token) {
    return {
      ok: false,
      response: errorResponse(req, "UNAUTHORIZED", "Authentication required.", 401),
    };
  }

  const tokenHash = await sha256Hex(token);
  const supabase = getServiceClient();

  const { data, error } = await supabase
    .from("wa_sessions")
    .select("id, expires_at, revoked_at")
    .eq("token_hash", tokenHash)
    .maybeSingle();

  if (error || !data) {
    return {
      ok: false,
      response: errorResponse(req, "UNAUTHORIZED", "Invalid or expired session.", 401),
    };
  }

  if (data.revoked_at || new Date(data.expires_at).getTime() <= Date.now()) {
    return {
      ok: false,
      response: errorResponse(req, "SESSION_EXPIRED", "Session has expired. Please log in again.", 401),
    };
  }

  return {
    ok: true,
    session: {
      id: data.id,
      expiresAt: data.expires_at,
      tokenHash,
    },
  };
}
