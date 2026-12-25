import { requireSession } from "../_shared/auth.ts";
import { handleCorsPreflight } from "../_shared/cors.ts";
import { errorResponse, jsonResponse, methodNotAllowed, readJsonBody } from "../_shared/http.ts";
import { ensureConversationForContact, getMetaConfig, sendMetaMessage } from "../_shared/meta.ts";
import { getServiceClient } from "../_shared/supabase.ts";

function normalizeWhatsAppPhone(input: string): string | null {
  let digits = input.replace(/\D/g, "");
  if (digits.startsWith("08")) {
    digits = `62${digits.slice(1)}`;
  }
  if (digits.length < 7 || digits.length > 15) return null;
  return digits;
}

function formatIdrAmount(value: number | string): string {
  const num = Number(value);
  if (!Number.isFinite(num)) return String(value);
  return new Intl.NumberFormat("id-ID", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(num);
}

function buildOrderSummaryText(order: Record<string, unknown>, customMessage?: string): string {
  if (customMessage?.trim()) return customMessage.trim().slice(0, 1024);

  const items = Array.isArray(order.items) ? order.items : [];
  const itemCount = items.reduce((sum, item) => {
    const qty = Number((item as Record<string, unknown>)?.quantity ?? (item as Record<string, unknown>)?.qty ?? 1);
    return sum + (Number.isFinite(qty) && qty > 0 ? qty : 1);
  }, 0);

  const lines = [
    `Halo ${String(order.customer_name ?? "")},`,
    `Konfirmasi pesanan #${String(order.order_number ?? "")}:`,
    `- Total: Rp ${formatIdrAmount(order.total_amount as number | string)}`,
    `- Item: ${itemCount || items.length} produk`,
    `- Pengiriman: ${String(order.shipping_method ?? "-")}`,
    `- Alamat: ${String(order.shipping_address ?? "-")}`,
  ];

  return lines.join("\n").slice(0, 1024);
}

Deno.serve(async (req) => {
  const preflight = handleCorsPreflight(req);
  if (preflight) return preflight;
  if (req.method !== "POST") return methodNotAllowed(req, "POST");

  const auth = await requireSession(req);
  if (!auth.ok) return auth.response;

  const parsed = await readJsonBody<{
    order_id?: unknown;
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

  if (mode === "flow" && !flowId) {
    return errorResponse(req, "VALIDATION_ERROR", "flow_id is required when mode is 'flow'.", 400);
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
  const { data: order, error: orderErr } = await supabase
    .from("trx_orders")
    .select("*")
    .eq("id", orderId)
    .maybeSingle();

  if (orderErr || !order) {
    return errorResponse(req, "NOT_FOUND", "Order not found.", 404);
  }

  const recipient = normalizeWhatsAppPhone(String(order.customer_phone ?? ""));
  if (!recipient) {
    await supabase
      .from("trx_orders")
      .update({
        whatsapp_confirmation_status: "failed",
        whatsapp_last_error: "Invalid customer_phone format.",
      })
      .eq("id", order.id);

    return errorResponse(req, "VALIDATION_ERROR", "Order customer_phone is not a valid WhatsApp phone number.", 400);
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

  const { conversationId } = await ensureConversationForContact(
    supabase,
    recipient,
    String(order.customer_name ?? "")
  );

  const result = await sendMetaMessage(metaConfig, metaPayload);
  const nowIso = new Date().toISOString();

  await supabase.from("wa_messages").insert({
    conversation_id: conversationId,
    wamid: result.wamid ?? null,
    direction: "outbound",
    message_type: messageType,
    message_content: storedContent,
    message_status: result.ok ? "accepted" : "failed",
    raw_metadata: {
      order_id: order.id,
      order_number: order.order_number,
      flow_token: flowToken,
      api_response: result.raw ?? null,
    },
    error_message: result.errorMessage ?? null,
    created_at: nowIso,
  });

  await supabase
    .from("wa_conversations")
    .update({
      last_message_at: nowIso,
      last_message_preview: `Order #${order.order_number}: ${summaryBody}`.slice(0, 120),
      last_message_direction: "outbound",
      last_message_status: result.ok ? "accepted" : "failed",
    })
    .eq("id", conversationId);

  // Sync status back to public.trx_orders respecting its exact check constraints:
  // whatsapp_confirmation_status: pending | queued | sent | delivered | read | failed | confirmed | rejected
  // whatsapp_flow_status: not_started | sent | opened | submitted | confirmed | rejected | failed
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

  const { data: updatedOrder } = await supabase
    .from("trx_orders")
    .update(orderUpdate)
    .eq("id", order.id)
    .select("*")
    .single();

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
