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

function formatOrderItemsSummary(order: Record<string, unknown>): string {
  const items = Array.isArray(order.items) ? order.items : [];
  if (items.length === 0) return "-";
  const summary = items
    .map((raw) => {
      const item = (raw ?? {}) as Record<string, unknown>;
      const label = String(item.product_name ?? item.name ?? item.title ?? item.sku ?? "Item");
      const qty = Number(item.quantity ?? item.qty ?? 1);
      return `${label} x${Number.isFinite(qty) && qty > 0 ? qty : 1}`;
    })
    .join(", ");
  return summary.length > 180 ? `${summary.slice(0, 177)}...` : summary;
}

const TRANSPARENT_1PX_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const MAX_FLOW_IMAGE_BYTES = 500 * 1024;
const ALLOWED_IMAGE_MIME = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp"]);
const IMAGE_FIELD_INDEX: Record<string, number> = {
  product_image: 0,
  product_image_2: 1,
  product_image_3: 2,
};

function isBlockedPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host === "0.0.0.0" ||
    host === "::1"
  ) {
    return true;
  }
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a >= 224) return true;
  }
  if (host.includes(":")) {
    // Block link-local/unique-local IPv6 addresses
    if (host.startsWith("fc") || host.startsWith("fd") || host.startsWith("fe80")) return true;
  }
  return false;
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

async function fetchProductImageAsBase64(
  rawUrl: unknown,
  format: "raw_base64" | "data_uri"
): Promise<{ value: string; warning?: string }> {
  const fallback =
    format === "data_uri"
      ? `data:image/png;base64,${TRANSPARENT_1PX_PNG_BASE64}`
      : TRANSPARENT_1PX_PNG_BASE64;

  if (typeof rawUrl !== "string" || !rawUrl.trim()) {
    return { value: fallback, warning: "Missing product_image URL." };
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { value: fallback, warning: "Invalid product_image URL." };
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return { value: fallback, warning: "Only http/https product_image URLs are supported." };
  }
  if (isBlockedPrivateHost(parsed.hostname)) {
    return { value: fallback, warning: "Blocked private product_image host." };
  }

  try {
    const resp = await fetch(parsed.href, {
      method: "GET",
      redirect: "follow",
      signal: AbortSignal.timeout(6000),
    });
    if (!resp.ok) {
      return { value: fallback, warning: `Image fetch returned HTTP ${resp.status}.` };
    }

    const contentType = (resp.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
    if (!ALLOWED_IMAGE_MIME.has(contentType)) {
      return { value: fallback, warning: `Unsupported image type (${contentType || "unknown"}).` };
    }

    const contentLength = Number(resp.headers.get("content-length") ?? "0");
    if (contentLength > MAX_FLOW_IMAGE_BYTES) {
      return { value: fallback, warning: "product_image exceeds 500 KB Flow limit." };
    }

    const buf = new Uint8Array(await resp.arrayBuffer());
    if (buf.byteLength === 0 || buf.byteLength > MAX_FLOW_IMAGE_BYTES) {
      return { value: fallback, warning: "product_image is empty or exceeds 500 KB Flow limit." };
    }

    const base64 = uint8ArrayToBase64(buf);
    const normalizedMime = contentType === "image/jpg" ? "image/jpeg" : contentType;
    return {
      value: format === "data_uri" ? `data:${normalizedMime};base64,${base64}` : base64,
    };
  } catch {
    return { value: fallback, warning: "Could not download product_image within timeout." };
  }
}

const DEFAULT_FLOW_DATA_FIELDS = ["order_id", "order_number", "customer_name", "total_amount"];

async function buildOrderFlowPayloadData(
  order: Record<string, unknown>,
  requestedFields: string[] | null,
  imageFormat: "raw_base64" | "data_uri"
): Promise<{ data: Record<string, string>; imageWarnings: string[] }> {
  const extractors: Record<string, () => string> = {
    order_id: () => String(order.id ?? ""),
    order_number: () => String(order.order_number ?? ""),
    customer_name: () => String(order.customer_name ?? ""),
    customer_phone: () => String(order.customer_phone ?? ""),
    total_amount: () => `Rp ${formatIdrAmount(order.total_amount as number | string)}`,
    payment_status: () => String(order.payment_status ?? "").replace(/_/g, " "),
    shipping_method: () => String(order.shipping_method ?? "-"),
    shipping_address: () => String(order.shipping_address ?? "-"),
    items_summary: () => formatOrderItemsSummary(order),
    notes: () => {
      const raw = typeof order.notes === "string" ? order.notes.trim() : "";
      return raw || "-";
    },
    order_heading: () => `Pesanan #${String(order.order_number ?? "")}`,
    order_subheading: () =>
      `${String(order.customer_name ?? "")} • ${String(order.payment_status ?? "").replace(/_/g, " ")}`,
    order_summary_text: () => {
      const note = typeof order.notes === "string" && order.notes.trim() ? order.notes.trim() : "-";
      return [
        `Produk: ${formatOrderItemsSummary(order)}`,
        `Total: Rp ${formatIdrAmount(order.total_amount as number | string)}`,
        `Kurir: ${String(order.shipping_method ?? "-")}`,
        `Alamat: ${String(order.shipping_address ?? "-")}`,
        `Catatan: ${note}`,
      ].join("\n");
    },
    order_action_text: () =>
      `Halo ${String(order.customer_name ?? "")}, total pesanan Anda sebesar Rp ${formatIdrAmount(
        order.total_amount as number | string
      )}. Pilih tindakan di bawah ini:`,
  };

  const keys =
    requestedFields && requestedFields.length > 0
      ? requestedFields.filter(
          (k) =>
            Object.prototype.hasOwnProperty.call(extractors, k) ||
            Object.prototype.hasOwnProperty.call(IMAGE_FIELD_INDEX, k)
        )
      : DEFAULT_FLOW_DATA_FIELDS;

  const items = Array.isArray(order.items) ? order.items : [];
  const data: Record<string, string> = {};
  const imageWarnings: string[] = [];

  for (const key of keys) {
    if (Object.prototype.hasOwnProperty.call(IMAGE_FIELD_INDEX, key)) {
      const idx = IMAGE_FIELD_INDEX[key];
      const item = (items[idx] ?? null) as Record<string, unknown> | null;
      const converted = await fetchProductImageAsBase64(item?.product_image, imageFormat);
      data[key] = converted.value;
      if (converted.warning) {
        imageWarnings.push(`${key}: ${converted.warning}`);
      }
    } else {
      data[key] = extractors[key]();
    }
  }
  return { data, imageWarnings };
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
    flow_data_fields?: unknown;
    flow_image_format?: unknown;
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
  const flowDataFields = Array.isArray(parsed.data.flow_data_fields)
    ? parsed.data.flow_data_fields
        .filter((f): f is string => typeof f === "string" && f.trim().length > 0)
        .map((f) => f.trim())
    : null;
  const flowImageFormat: "raw_base64" | "data_uri" =
    parsed.data.flow_image_format === "data_uri" ? "data_uri" : "raw_base64";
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
  let imageWarnings: string[] = [];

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
      const built = await buildOrderFlowPayloadData(
        order as Record<string, unknown>,
        flowDataFields,
        flowImageFormat
      );
      imageWarnings = built.imageWarnings;
      parameters.flow_action_payload = {
        screen: flowScreen,
        data: built.data,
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
    ...(imageWarnings.length > 0 ? { image_warnings: imageWarnings } : {}),
  });
});
