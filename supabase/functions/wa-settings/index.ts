import { requireSession } from "../_shared/auth.ts";
import { handleCorsPreflight } from "../_shared/cors.ts";
import { maskIdentifier } from "../_shared/crypto.ts";
import { jsonResponse, methodNotAllowed } from "../_shared/http.ts";
import { getServiceClient } from "../_shared/supabase.ts";

Deno.serve(async (req) => {
  const preflight = handleCorsPreflight(req);
  if (preflight) return preflight;
  if (req.method !== "GET" && req.method !== "POST") return methodNotAllowed(req, "GET, POST");

  const auth = await requireSession(req);
  if (!auth.ok) return auth.response;

  const accessTokenSet = Boolean(Deno.env.get("WHATSAPP_ACCESS_TOKEN")?.trim());
  const appSecretSet = Boolean(Deno.env.get("WHATSAPP_APP_SECRET")?.trim());
  const verifyTokenSet = Boolean(Deno.env.get("WHATSAPP_VERIFY_TOKEN")?.trim());
  const phoneNumberId = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID")?.trim();
  const wabaId = Deno.env.get("WHATSAPP_BUSINESS_ACCOUNT_ID")?.trim();
  const apiVersion = Deno.env.get("WHATSAPP_API_VERSION")?.trim() || "v22.0";

  let dbHealthy = false;
  let lastWebhookAt: string | null = null;
  let webhookEventCount = 0;

  try {
    const supabase = getServiceClient();
    const { data, count, error } = await supabase
      .from("wa_webhook_events")
      .select("received_at", { count: "exact" })
      .order("received_at", { ascending: false })
      .limit(1);

    if (!error) {
      dbHealthy = true;
      webhookEventCount = count ?? 0;
      lastWebhookAt = data?.[0]?.received_at ?? null;
    }
  } catch {
    dbHealthy = false;
  }

  return jsonResponse(req, {
    ok: true,
    backend_mode: "supabase",
    whatsapp_connected: Boolean(accessTokenSet && phoneNumberId),
    phone_number_id_masked: maskIdentifier(phoneNumberId),
    waba_id_masked: maskIdentifier(wabaId),
    api_version: apiVersion,
    webhook_configured: Boolean(appSecretSet && verifyTokenSet),
    verify_token_configured: verifyTokenSet,
    app_secret_configured: appSecretSet,
    access_token_configured: accessTokenSet,
    api_healthy: dbHealthy,
    database_healthy: dbHealthy,
    last_webhook_at: lastWebhookAt,
    webhook_event_count: webhookEventCount,
  });
});
