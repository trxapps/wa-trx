import { requireSession } from "../_shared/auth.ts";
import { handleCorsPreflight } from "../_shared/cors.ts";
import { errorResponse, jsonResponse, methodNotAllowed, readJsonBody } from "../_shared/http.ts";
import { ensureConversationForContact, getMetaConfig, sendMetaMessage } from "../_shared/meta.ts";
import { getServiceClient } from "../_shared/supabase.ts";
import { buildInteractivePayload } from "../_shared/validation.ts";

Deno.serve(async (req) => {
  const preflight = handleCorsPreflight(req);
  if (preflight) return preflight;
  if (req.method !== "POST") return methodNotAllowed(req, "POST");

  const auth = await requireSession(req);
  if (!auth.ok) return auth.response;

  const parsed = await readJsonBody<Record<string, unknown>>(req, 128 * 1024);
  if (!parsed.ok) {
    return errorResponse(req, "INVALID_REQUEST", parsed.message, parsed.status);
  }

  const built = buildInteractivePayload(parsed.data);
  if (built.errors.length > 0 || !built.to || !built.interactive || !built.interactiveType) {
    return errorResponse(req, "VALIDATION_ERROR", built.errors[0]?.message ?? "Invalid interactive payload.", 400, {
      fields: built.errors,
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

  if (built.clientRequestId) {
    const { data: existing } = await supabase
      .from("wa_messages")
      .select("id, wamid, message_status, conversation_id")
      .eq("client_request_id", built.clientRequestId)
      .maybeSingle();

    if (existing) {
      return jsonResponse(req, { ok: true, duplicate: true, message: existing });
    }
  }

  const { conversationId } = await ensureConversationForContact(supabase, built.to);

  const metaPayload = {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: built.to,
    type: "interactive",
    interactive: built.interactive,
  };

  const result = await sendMetaMessage(metaConfig, metaPayload);
  const nowIso = new Date().toISOString();
  const status = result.ok ? "accepted" : "failed";
  const messageType = built.interactiveType === "list" ? "interactive_list" : "interactive_buttons";

  const { data: savedMessage } = await supabase
    .from("wa_messages")
    .insert({
      conversation_id: conversationId,
      wamid: result.wamid ?? null,
      client_request_id: built.clientRequestId ?? null,
      direction: "outbound",
      message_type: messageType,
      message_content: built.interactive,
      message_status: status,
      raw_metadata: { api_response: result.raw ?? null },
      error_message: result.errorMessage ?? null,
      created_at: nowIso,
    })
    .select(
      "id, conversation_id, wamid, direction, message_type, message_content, message_status, interactive_response, flow_response, error_message, created_at"
    )
    .single();

  await supabase
    .from("wa_conversations")
    .update({
      last_message_at: nowIso,
      last_message_preview: built.previewText ?? "Interactive message",
      last_message_direction: "outbound",
      last_message_status: status,
    })
    .eq("id", conversationId);

  if (!result.ok) {
    return errorResponse(
      req,
      "META_API_ERROR",
      result.errorMessage ?? "WhatsApp Cloud API rejected the interactive message.",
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
