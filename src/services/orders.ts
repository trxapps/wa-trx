import type { TrxOrder } from "../types/orders";
import { callApi } from "./api";

export async function fetchOrders(
  token: string,
  params: { q?: string; status?: string; wa_status?: string } = {},
  onUnauthorized?: () => void
): Promise<TrxOrder[]> {
  const res = await callApi<{ ok: boolean; orders: TrxOrder[] }>("wa-get-orders", {
    method: "GET",
    token,
    query: {
      q: params.q?.trim() || undefined,
      status: params.status && params.status !== "all" ? params.status : undefined,
      wa_status: params.wa_status && params.wa_status !== "all" ? params.wa_status : undefined,
    },
    onUnauthorized,
  });
  return res.orders ?? [];
}

export async function sendOrderConfirmation(
  token: string,
  params: {
    order_id: string;
    mode: "buttons" | "flow" | "text";
    flow_id?: string;
    flow_cta?: string;
    flow_screen?: string;
    flow_data_fields?: string[];
    flow_image_format?: "raw_base64" | "data_uri";
    custom_message?: string;
  },
  onUnauthorized?: () => void
): Promise<{
  ok: boolean;
  wamid?: string | null;
  conversation_id?: string;
  order?: TrxOrder;
  image_warnings?: string[];
}> {
  return callApi("wa-send-order-confirmation", {
    method: "POST",
    token,
    body: params,
    onUnauthorized,
  });
}
