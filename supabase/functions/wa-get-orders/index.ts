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
  const statusFilter = (url.searchParams.get("status") ?? "").trim().toLowerCase();
  const waStatusFilter = (url.searchParams.get("wa_status") ?? "").trim().toLowerCase();

  const supabase = getServiceClient();
  let query = supabase
    .from("trx_orders")
    .select(
      `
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
    `
    )
    .order("created_at", { ascending: false })
    .limit(100);

  if (statusFilter && statusFilter !== "all") {
    query = query.eq("status", statusFilter);
  }
  if (waStatusFilter && waStatusFilter !== "all") {
    query = query.eq("whatsapp_confirmation_status", waStatusFilter);
  }

  const { data, error } = await query;

  if (error) {
    return errorResponse(req, "DB_ERROR", error.message || "Could not load orders.", 500);
  }

  const orders = (data ?? []).filter((order) => {
    if (!search) return true;
    return (
      String(order.order_number ?? "").toLowerCase().includes(search) ||
      String(order.customer_name ?? "").toLowerCase().includes(search) ||
      String(order.customer_phone ?? "").toLowerCase().includes(search) ||
      String(order.shipping_name ?? "").toLowerCase().includes(search)
    );
  });

  return jsonResponse(req, { ok: true, orders });
});
