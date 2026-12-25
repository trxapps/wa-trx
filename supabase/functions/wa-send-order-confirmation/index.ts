import { requireSession } from "../_shared/auth.ts";
import { handleCorsPreflight } from "../_shared/cors.ts";
import { errorResponse, jsonResponse, methodNotAllowed, readJsonBody } from "../_shared/http.ts";
import { ensureConversationForContact, getMetaConfig, sendMetaMessage } from "../_shared/meta.ts";
import { formatMYRAmount, normalizeWhatsAppPhone } from "../_shared/order-utils.ts";
import { getServiceClient } from "../_shared/supabase.ts";

function buildOrderSummaryText(order: Record<string, unknown>, customMessage?: string): string {
  if (customMessage?.trim()) return customMessage.trim().slice(0, 1024);

  const items = Array.isArray(order.items) ? order.items : [];
  const itemCount = items.reduce((sum, item) => {
    const row = item as Record<string, unknown>;
    const qty = Number(row?.quantity ?? row?.qty ?? 1);
    return sum + (Number.isFinite(qty) && qty > 0 ? qty : 1);
  }, 0);

  return [
    `Halo ${String(order.customer_name ?? "")},`,
    `Konfirmasi pesanan #${String(order.order_number ?? "")}:`,
    `- Total: ${formatMYRAmount(order.total_amount as number | string)}`,
    `- Item: ${itemCount || items.length} produk`,
    `- Pengiriman: ${String(order.shipping_method ?? "-")}`,
    `- Alamat: ${String(order.shipping_address ?? "-")}`,
  ].join("\n").slice(0, 1024);
}

async function duplicateRequestResponse(
  req: Request,
  supabase: ReturnType<typeof getServiceClient>,
  existing: {
    conversation_id: string;
    wamid: string | null;
    message_status: string;
    error_message: string | null;
    raw_metadata: unknown;
  },
  orderId: string
): Promise<Response> {
  const metadata = existing.raw_metadata as Record<string, unknown> | null;
  if (metadata?.order_id !== orderId) {
    return errorResponse(req, "IDEMPOTENCY_KEY_REUSED", "request_id has already been used for another order.", 409);
  }

  if (["accepted", "sent", "delivered", "read"].includes(existing.message_status)) {
    const orderUpdate: Record<string, unknown> = {
      whatsapp_confirmation_status: "queued",
      whatsapp_confirmation_wamid: existing.wamid,
      whatsapp_last_error: null,
      ...(metadata?.flow_token ? { whatsapp_flow_status: "sent" } : {}),
    };
    const { error } = await supabase.from("trx_orders").update(orderUpdate).eq("id", orderId);
    if (error) {
      return errorResponse(req, "DB_SYNC_ERROR", "The message was already accepted, but trx_orders could not be synchronized.", 500);
    }

    return jsonResponse(req, {
      ok: true,
      duplicate: true,
      wamid: existing.wamid,
      conversation_id: existing.conversation_id,
    });
  }

  if (existing.message_status === "pending") {
    return errorResponse(
      req,
      "REQUEST_IN_PROGRESS",
      "This request is already reserved or its delivery result is unknown. Do not resend with the same request_id.",
      409
    );
  }

  if (existing.message_status === "failed") {
    const orderUpdate: Record<string, unknown> = {
      whatsapp_confirmation_status: "failed",
      whatsapp_last_error: existing.error_message ?? "WhatsApp Cloud API rejected request.",
      ...(metadata?.flow_token ? { whatsapp_flow_status: "failed" } : {}),
    };
    const { error } = await supabase.from("trx_orders").update(orderUpdate).eq("id", orderId);
    if (error) {
      return errorResponse(req, "DB_SYNC_ERROR", "The message failed, but trx_orders could not be synchronized.", 500);
    }
  }

  return errorResponse(
    req,
    "REQUEST_ALREADY_FAILED",
    existing.error_message ?? "This request already failed. Use a new request_id for an intentional retry.",
    409
  );
}
Deno.serve(async (req) => {
  const preflight = handleCorsPreflight(req);
  if (preflight) return preflight;
  if (req.method !== "POST") return methodNotAllowed(req, "POST");

  const auth = await requireSession(req);
  if (!auth.ok) return auth.response;

  const parsed = await readJsonBody<{
    order_id?: unknown;
    request_id?: unknown;
    mode?: unknown;
    flow_id?: unknown;
    flow_cta?: unknown;
    flow_screen?: unknown;
    custom_message?: unknown;
  }>(req, 32 * 1024);

  if (!parsed.ok) {
    return errorResponse(req, "INVALID_REQUEST", parsed.message, parsed.status);
  }

  const orderId = typeof parsed.data.order_id === "string" ? parsed.data.order_id.trim() : "";
  const requestId = typeof parsed.data.request_id === "string" ? parsed.data.request_id.trim() : "";
  const mode =
    parsed.data.mode === "flow"
      ? "flow"
      : parsed.data.mode === "text"
      ? "text"
      : "buttons";
  const flowId = typeof parsed.data.flow_id === "string" ? parsed.data.flow_id.trim() : "";
  const flowCta =
    typeof parsed.data.flow_cta === "string" && parsed.data.flow_cta.trim()
      ? parsed.data.flow_cta.trim().slice(0, 20)
      : "Konfirmasi Order";
  const flowScreen = typeof parsed.data.flow_screen === "string" ? parsed.data.flow_screen.trim() : "";
  const customMessage = typeof parsed.data.custom_message === "string" ? parsed.data.custom_message : undefined;

  if (!orderId) {
    return errorResponse(req, "VALIDATION_ERROR", "order_id is required.", 400);
  }
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) {
    return errorResponse(req, "VALIDATION_ERROR", "A UUID v4 request_id is required.", 400);
  }
  if (mode === "flow" && !flowId) {
    return errorResponse(req, "VALIDATION_ERROR", "flow_id is required when mode is 'flow'.", 400);
  }

  const supabase = getServiceClient();
  const { data: order, error: orderErr } = await supabase
    .from("trx_orders")
    .select("*")
    .eq("id", orderId)
    .maybeSingle();

  if (orderErr || !order) {
    return errorResponse(req, "NOT_FOUND", "Order not found.", 404);
  }

  const { data: previousRequest, error: previousRequestError } = await supabase
    .from("wa_messages")
    .select("conversation_id, wamid, message_status, error_message, raw_metadata")
    .eq("client_request_id", requestId)
    .maybeSingle();

  if (previousRequestError) {
    return errorResponse(req, "DB_ERROR", "Could not check request idempotency.", 500);
  }
  if (previousRequest) {
    return await duplicateRequestResponse(req, supabase, previousRequest, order.id);
  }

  const recipient = normalizeWhatsAppPhone(String(order.customer_phone ?? ""));
  if (!recipient) {
    const { error: invalidPhoneUpdateError } = await supabase
      .from("trx_orders")
      .update({
        whatsapp_confirmation_status: "failed",
        whatsapp_last_error: "Invalid customer_phone format.",
      })
      .eq("id", order.id);

    if (invalidPhoneUpdateError) {
      return errorResponse(req, "DB_ERROR", "Could not record the invalid customer phone.", 500);
    }
    return errorResponse(req, "VALIDATION_ERROR", "Order customer_phone is not a valid WhatsApp phone number.", 400);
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

  const summaryBody = buildOrderSummaryText(order as Record<string, unknown>, customMessage);
  let metaPayload: Record<string, unknown>;
  let messageType: "text" | "interactive_buttons" | "flow" = "interactive_buttons";
  let storedContent: Record<string, unknown>;
  let flowToken: string | null = null;

  if (mode === "text") {
    messageType = "text";
    storedContent = { body: summaryBody };
    metaPayload = {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: recipient,
      type: "text",
      text: { preview_url: false, body: summaryBody },
    };
  } else if (mode === "flow") {
    messageType = "flow";
    flowToken = `order:${order.id}:${crypto.randomUUID()}`;
    const parameters: Record<string, unknown> = {
      flow_message_version: "3",
      flow_token: flowToken,
      flow_id: flowId,
      flow_cta: flowCta,
      flow_action: "navigate",
      mode: "published",
    };
    if (flowScreen) {
      parameters.flow_action_payload = {
        screen: flowScreen,
        data: {
          order_id: order.id,
          order_number: order.order_number,
          customer_name: order.customer_name,
          total_amount: String(order.total_amount),
        },
      };
    }

    storedContent = {
      type: "flow",
      header: { type: "text", text: `Order #${order.order_number}` },
      body: { text: summaryBody },
      footer: { text: "Balas via formulir konfirmasi" },
      action: { name: "flow", parameters },
    };
    metaPayload = {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: recipient,
      type: "interactive",
      interactive: storedContent,
    };
  } else {
    storedContent = {
      type: "button",
      header: { type: "text", text: `Order #${order.order_number}` },
      body: { text: summaryBody },
      footer: { text: "Pilih konfirmasi di bawah" },
      action: {
        buttons: [
          { type: "reply", reply: { id: `order_confirm:${order.id}`, title: "Konfirmasi" } },
          { type: "reply", reply: { id: `order_reject:${order.id}`, title: "Tolak / Batal" } },
        ],
      },
    };
    metaPayload = {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: recipient,
      type: "interactive",
      interactive: storedContent,
    };
  }

  let conversationId: string;
  try {
    ({ conversationId } = await ensureConversationForContact(
      supabase,
      recipient,
      String(order.customer_name ?? "")
    ));
  } catch (error) {
    return errorResponse(
      req,
      "DB_ERROR",
      error instanceof Error ? error.message : "Could not prepare the WhatsApp conversation.",
      500
    );
  }

  const { data: reservedMessage, error: reserveError } = await supabase
    .from("wa_messages")
    .insert({
      conversation_id: conversationId,
      client_request_id: requestId,
      direction: "outbound",
      message_type: messageType,
      message_content: storedContent,
      message_status: "pending",
      raw_metadata: {
        order_id: order.id,
        order_number: order.order_number,
        flow_token: flowToken,
        request_id: requestId,
      },
    })
    .select("id")
    .single();

  if (reserveError || !reservedMessage) {
    if (reserveError?.code === "23505") {
      const { data: duplicate, error: duplicateError } = await supabase
        .from("wa_messages")
        .select("conversation_id, wamid, message_status, error_message, raw_metadata")
        .eq("client_request_id", requestId)
        .maybeSingle();

      if (!duplicateError && duplicate) {
        return await duplicateRequestResponse(req, supabase, duplicate, order.id);
      }
    }
    return errorResponse(req, "DB_ERROR", "Could not reserve this WhatsApp send request.", 500);
  }

  let result: Awaited<ReturnType<typeof sendMetaMessage>>;
  try {
    result = await sendMetaMessage(metaConfig, metaPayload);
  } catch {
    // Keep the reservation pending: the provider may have accepted the request before
    // the connection failed, so an automatic retry could send the same message twice.
    await supabase
      .from("wa_messages")
      .update({ error_message: "Delivery status unknown after network failure; verify before retrying." })
      .eq("id", reservedMessage.id);

    return errorResponse(
      req,
      "DELIVERY_STATUS_UNKNOWN",
      "WhatsApp delivery status is unknown. Verify the conversation before sending a new request.",
      502
    );
  }

  const nowIso = new Date().toISOString();
  const { error: messageUpdateError } = await supabase
    .from("wa_messages")
    .update({
      wamid: result.wamid ?? null,
      message_status: result.ok ? "accepted" : "failed",
      raw_metadata: {
        order_id: order.id,
        order_number: order.order_number,
        flow_token: flowToken,
        request_id: requestId,
        api_response: result.raw ?? null,
      },
      error_message: result.errorMessage ?? null,
      updated_at: nowIso,
    })
    .eq("id", reservedMessage.id);

  if (messageUpdateError) {
    return errorResponse(
      req,
      "DB_SYNC_ERROR",
      "WhatsApp was contacted, but the message record could not be finalized. Do not resend this request.",
      500
    );
  }

  const { error: conversationUpdateError } = await supabase
    .from("wa_conversations")
    .update({
      last_message_at: nowIso,
      last_message_preview: `Order #${order.order_number}: ${summaryBody}`.slice(0, 120),
      last_message_direction: "outbound",
      last_message_status: result.ok ? "accepted" : "failed",
    })
    .eq("id", conversationId);

  if (conversationUpdateError) {
    return errorResponse(
      req,
      "DB_SYNC_ERROR",
      "The message result was recorded, but the conversation summary could not be updated.",
      500,
      { delivery_status: result.ok ? "accepted" : "failed", conversation_id: conversationId }
    );
  }

  const orderUpdate: Record<string, unknown> = result.ok
    ? {
        whatsapp_confirmation_status: "queued",
        whatsapp_confirmation_wamid: result.wamid ?? null,
        whatsapp_last_error: null,
        ...(mode === "flow" ? { whatsapp_flow_status: "sent" } : {}),
      }
    : {
        whatsapp_confirmation_status: "failed",
        whatsapp_last_error: result.errorMessage ?? "WhatsApp Cloud API rejected request.",
        ...(mode === "flow" ? { whatsapp_flow_status: "failed" } : {}),
      };

  const { data: updatedOrder, error: orderUpdateError } = await supabase
    .from("trx_orders")
    .update(orderUpdate)
    .eq("id", order.id)
    .select("*")
    .single();

  if (orderUpdateError || !updatedOrder) {
    return errorResponse(
      req,
      "DB_SYNC_ERROR",
      "The WhatsApp message result was recorded, but trx_orders could not be synchronized. Do not resend this request.",
      500,
      { delivery_status: result.ok ? "accepted" : "failed", conversation_id: conversationId }
    );
  }

  if (!result.ok) {
    return errorResponse(
      req,
      "META_API_ERROR",
      result.errorMessage ?? "WhatsApp Cloud API rejected the order confirmation.",
      result.status >= 400 && result.status < 600 ? result.status : 502,
      { order: updatedOrder, conversation_id: conversationId }
    );
  }

  return jsonResponse(req, {
    ok: true,
    wamid: result.wamid ?? null,
    conversation_id: conversationId,
    order: updatedOrder,
  });
});
