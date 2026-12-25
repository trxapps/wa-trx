import { requireSession } from "../_shared/auth.ts";
import { handleCorsPreflight } from "../_shared/cors.ts";
import { errorResponse, jsonResponse, methodNotAllowed } from "../_shared/http.ts";
import { getServiceClient } from "../_shared/supabase.ts";

Deno.serve(async (req) => {
  const preflight = handleCorsPreflight(req);
  if (preflight) return preflight;
  if (req.method !== "GET" && req.method !== "POST") return methodNotAllowed(req, "GET, POST");

  const auth = await requireSession(req);
  if (!auth.ok) return auth.response;

  const url = new URL(req.url);
  const conversationId = url.searchParams.get("conversation_id")?.trim();
  const markRead = url.searchParams.get("mark_read") !== "false";

  if (!conversationId) {
    return errorResponse(req, "INVALID_REQUEST", "conversation_id query parameter is required.", 400);
  }

  const supabase = getServiceClient();
  const { data: conversation, error: convErr } = await supabase
    .from("wa_conversations")
    .select(`
      id,
      unread_count,
      wa_contacts (
        id,
        phone_number,
        wa_id,
        display_name
      )
    `)
    .eq("id", conversationId)
    .maybeSingle();

  if (convErr || !conversation) {
    return errorResponse(req, "NOT_FOUND", "Conversation not found.", 404);
  }

  const { data: messages, error: msgErr } = await supabase
    .from("wa_messages")
    .select(
      "id, conversation_id, wamid, direction, message_type, message_content, message_status, interactive_response, flow_response, error_message, created_at, updated_at"
    )
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: true })
    .limit(200);

  if (msgErr) {
    return errorResponse(req, "DB_ERROR", "Could not load messages.", 500);
  }

  if (markRead && (conversation.unread_count ?? 0) > 0) {
    await supabase
      .from("wa_conversations")
      .update({ unread_count: 0 })
      .eq("id", conversationId);
  }

  const contact = Array.isArray(conversation.wa_contacts)
    ? conversation.wa_contacts[0]
    : conversation.wa_contacts;

  return jsonResponse(req, {
    ok: true,
    conversation: {
      id: conversation.id,
      contact_name: contact?.display_name ?? "Unknown",
      phone_number: contact?.phone_number ?? "",
      wa_id: contact?.wa_id ?? "",
    },
    messages: messages ?? [],
  });
});
