import { requireSession } from "../_shared/auth.ts";
import { handleCorsPreflight } from "../_shared/cors.ts";
import { errorResponse, jsonResponse, methodNotAllowed, readJsonBody } from "../_shared/http.ts";
import { ensureConversationForContact, getMetaConfig, sendMetaMessage } from "../_shared/meta.ts";
import { getServiceClient } from "../_shared/supabase.ts";
import { validateTextMessage } from "../_shared/validation.ts";

Deno.serve(async (req) => {
  const preflight = handleCorsPreflight(req);
  if (preflight) return preflight;
  if (req.method !== "POST") return methodNotAllowed(req, "POST");

  const auth = await requireSession(req);
  if (!auth.ok) return auth.response;

  const parsed = await readJsonBody<Record<string, unknown>>(req, 64 * 1024);
  if (!parsed.ok) {
    return errorResponse(req, "INVALID_REQUEST", parsed.message, parsed.status);
  }

  const validated = validateTextMessage(parsed.data);
  if (validated.errors.length > 0 || !validated.to || !validated.text) {
    return errorResponse(req, "VALIDATION_ERROR", validated.errors[0]?.message ?? "Invalid message.", 400, {
      fields: validated.errors,
    });
  }

  const metaConfig = getMetaConfig();
  if (!metaConfig) {
    return errorResponse(
      req,
      "WHATSAPP_NOT_CONFIGURED",
      "Configure WHATSAPP_ACCESS_TOKEN and WHATSAPP_PHONE_NUMBER_ID in Supabase Edge Function Secrets.",
      503
    );
  }

  const supabase = getServiceClient();

  // Prevent accidental duplicate send when client_request_id is reused
  if (validated.clientRequestId) {
    const { data: existing } = await supabase
      .from("wa_messages")
      .select("id, wamid, message_status, conversation_id")
      .eq("client_request_id", validated.clientRequestId)
      .maybeSingle();

    if (existing) {
      return jsonResponse(req, { ok: true, duplicate: true, message: existing });
    }
  }

  const { conversationId } = await ensureConversationForContact(supabase, validated.to);

  const metaPayload = {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: validated.to,
    type: "text",
    text: {
      preview_url: Boolean(validated.previewUrl),
      body: validated.text,
    },
  };

  const result = await sendMetaMessage(metaConfig, metaPayload);
  const nowIso = new Date().toISOString();
  const status = result.ok ? "accepted" : "failed";

  const { data: savedMessage, error: saveError } = await supabase
    .from("wa_messages")
    .insert({
      conversation_id: conversationId,
      wamid: result.wamid ?? null,
      client_request_id: validated.clientRequestId ?? null,
      direction: "outbound",
      message_type: "text",
      message_content: { body: validated.text, preview_url: Boolean(validated.previewUrl) },
      message_status: status,
      raw_metadata: { api_response: result.raw ?? null },
      error_message: result.errorMessage ?? null,
      created_at: nowIso,
    })
    .select(
      "id, conversation_id, wamid, direction, message_type, message_content, message_status, interactive_response, flow_response, error_message, created_at"
    )
    .single();

  if (saveError) {
    console.error("wa-send-message save failed", saveError.message);
  }

  await supabase
    .from("wa_conversations")
    .update({
      last_message_at: nowIso,
      last_message_preview: validated.text.slice(0, 120),
      last_message_direction: "outbound",
      last_message_status: status,
    })
    .eq("id", conversationId);

  if (!result.ok) {
    return errorResponse(
      req,
      "META_API_ERROR",
      result.errorMessage ?? "WhatsApp Cloud API rejected the message.",
      result.status >= 400 && result.status < 600 ? result.status : 502,
      { message: savedMessage }
    );
  }

  return jsonResponse(req, {
    ok: true,
    wamid: result.wamid ?? null,
    status: "accepted",
    conversation_id: conversationId,
    message: savedMessage,
  });
});
