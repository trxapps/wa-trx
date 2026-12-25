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
  const search = (url.searchParams.get("q") ?? "").trim().toLowerCase();

  const supabase = getServiceClient();
  const { data, error } = await supabase
    .from("wa_conversations")
    .select(`
      id,
      contact_id,
      last_message_at,
      last_message_preview,
      last_message_direction,
      last_message_status,
      unread_count,
      updated_at,
      wa_contacts (
        id,
        phone_number,
        wa_id,
        display_name
      )
    `)
    .order("last_message_at", { ascending: false, nullsFirst: false })
    .limit(100);

  if (error) {
    return errorResponse(req, "DB_ERROR", "Could not load conversations.", 500);
  }

  const rows = (data ?? [])
    .map((conv) => {
      const contact = Array.isArray(conv.wa_contacts) ? conv.wa_contacts[0] : conv.wa_contacts;
      return {
        id: conv.id,
        contact_id: conv.contact_id,
        contact_name: contact?.display_name ?? "Unknown",
        phone_number: contact?.phone_number ?? "",
        wa_id: contact?.wa_id ?? "",
        last_message_at: conv.last_message_at,
        last_message_preview: conv.last_message_preview ?? "",
        last_message_direction: conv.last_message_direction,
        last_message_status: conv.last_message_status,
        unread_count: conv.unread_count ?? 0,
      };
    })
    .filter((item) => {
      if (!search) return true;
      return (
        item.contact_name.toLowerCase().includes(search) ||
        item.phone_number.includes(search) ||
        item.last_message_preview.toLowerCase().includes(search)
      );
    });

  return jsonResponse(req, { ok: true, conversations: rows });
});
