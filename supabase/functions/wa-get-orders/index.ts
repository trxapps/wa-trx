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
  const search = (url.searchParams.get("q") ?? "").trim().slice(0, 100);
  // Remove PostgREST filter syntax characters before constructing the OR expression.
  const safeSearch = search.replace(/[^\p{L}\p{N}\s+-]/gu, "").replace(/\s+/g, " ").trim();
  const statusFilter = (url.searchParams.get("status") ?? "").trim().toLowerCase();
  const waStatusFilter = (url.searchParams.get("wa_status") ?? "").trim().toLowerCase();

  const supabase = getServiceClient();
  let query = supabase
    .from("trx_orders")
    .select(`
      id,
      order_number,
      status,
      payment_status,
      payment_method,
      shipping_method,
      subtotal,
      shipping_cost,
      discount_amount,
      total_amount,
      customer_name,
      customer_phone,
      shipping_name,
      shipping_phone,
      shipping_address,
      notes,
      items,
      whatsapp_confirmation_status,
      whatsapp_confirmation_wamid,
      whatsapp_flow_status,
      whatsapp_last_error,
      whatsapp_confirmed_at,
      created_at,
      updated_at
    `)
    .order("created_at", { ascending: false });

  if (statusFilter && statusFilter !== "all") {
    query = query.eq("status", statusFilter);
  }
  if (waStatusFilter && waStatusFilter !== "all") {
    query = query.eq("whatsapp_confirmation_status", waStatusFilter);
  }
  if (safeSearch) {
    const pattern = `"%${safeSearch}%"`;
    query = query.or(
      `order_number.ilike.${pattern},customer_name.ilike.${pattern},customer_phone.ilike.${pattern},shipping_name.ilike.${pattern}`
    );
  }

  // Apply search and status filters in Postgres before the 100-row page limit.
  const { data, error } = await query.limit(100);

  if (error) {
    return errorResponse(req, "DB_ERROR", error.message || "Could not load orders.", 500);
  }

  return jsonResponse(req, { ok: true, orders: data ?? [] });
});
