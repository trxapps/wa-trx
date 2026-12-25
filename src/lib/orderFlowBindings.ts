import type { TrxOrder, TrxOrderItem } from "../types/orders";

export type OrderFlowFieldKey =
  | "order_id"
  | "order_number"
  | "customer_name"
  | "customer_phone"
  | "total_amount"
  | "payment_status"
  | "shipping_method"
  | "shipping_address"
  | "items_summary"
  | "notes"
  | "order_heading"
  | "order_subheading"
  | "order_summary_text"
  | "order_action_text"
  | "product_image"
  | "product_image_2"
  | "product_image_3";

export const TRANSPARENT_1PX_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

export function isImageFlowFieldKey(key: string): boolean {
  return key === "product_image" || key === "product_image_2" || key === "product_image_3";
}

export function stripDataUriPrefix(raw: string): string {
  const trimmed = raw.trim();
  const match = /^data:image\/[a-zA-Z0-9.+-]+;base64,(.+)$/s.exec(trimmed);
  return match ? match[1].trim() : trimmed;
}

export function resolvePreviewImageSrc(raw: string | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.includes("${data.")) return null;

  if (trimmed.startsWith("data:image/")) {
    return /^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i.test(trimmed)
      ? trimmed
      : null;
  }

  const safeHttp = getSafeImageUrl(trimmed);
  if (safeHttp) return safeHttp;

  // Detect raw Base64 image payloads for live browser preview
  if (/^[A-Za-z0-9+/=\s]{24,}$/.test(trimmed)) {
    const compact = trimmed.replace(/\s+/g, "");
    let mime = "image/png";
    if (compact.startsWith("/9j/")) mime = "image/jpeg";
    else if (compact.startsWith("UklGR")) mime = "image/webp";
    else if (compact.startsWith("R0lGOD")) mime = "image/gif";
    return `data:${mime};base64,${compact}`;
  }

  return null;
}

export interface OrderFlowFieldDef {
  key: OrderFlowFieldKey;
  label: string;
  token: string;
  example: string;
  extract: (order: TrxOrder) => string;
}

export function formatOrderIdr(value: number | string): string {
  const num = Number(value);
  if (!Number.isFinite(num)) return String(value ?? "");
  return `Rp ${new Intl.NumberFormat("id-ID", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(num)}`;
}

export function getOrderItemLabel(item: TrxOrderItem): string {
  return String(item.product_name ?? item.name ?? item.title ?? item.sku ?? "Item");
}

export function getOrderItemQty(item: TrxOrderItem): number {
  const q = Number(item.quantity ?? item.qty ?? 1);
  return Number.isFinite(q) && q > 0 ? q : 1;
}

export function formatOrderItemsSummary(order: TrxOrder): string {
  const items = Array.isArray(order.items) ? order.items : [];
  if (items.length === 0) return "-";
  const summary = items
    .map((item) => `${getOrderItemLabel(item)} x${getOrderItemQty(item)}`)
    .join(", ");
  return summary.length > 180 ? `${summary.slice(0, 177)}...` : summary;
}

export function getSafeImageUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.href;
    }
    return null;
  } catch {
    return null;
  }
}

export const ORDER_FLOW_FIELDS: OrderFlowFieldDef[] = [
  {
    key: "order_heading",
    label: "Heading",
    token: "${data.order_heading}",
    example: "Pesanan #ORD-2026-0001",
    extract: (o) => `Pesanan #${String(o.order_number ?? "")}`,
  },
  {
    key: "order_subheading",
    label: "Subheading",
    token: "${data.order_subheading}",
    example: "Budi Santoso • unpaid",
    extract: (o) =>
      `${String(o.customer_name ?? "")} • ${String(o.payment_status ?? "").replace(/_/g, " ")}`,
  },
  {
    key: "order_summary_text",
    label: "Summary",
    token: "${data.order_summary_text}",
    example: "Produk: Produk A x1\nTotal: Rp 250.000\nKurir: JNE REG\nAlamat: Jl. Sudirman No. 10\nCatatan: -",
    extract: (o) => {
      const note = o.notes?.trim() ? o.notes.trim() : "-";
      return [
        `Produk: ${formatOrderItemsSummary(o)}`,
        `Total: ${formatOrderIdr(o.total_amount)}`,
        `Kurir: ${String(o.shipping_method ?? "-")}`,
        `Alamat: ${String(o.shipping_address ?? "-")}`,
        `Catatan: ${note}`,
      ].join("\n");
    },
  },
  {
    key: "order_action_text",
    label: "Action text",
    token: "${data.order_action_text}",
    example: "Halo Budi Santoso, total pesanan Anda sebesar Rp 250.000. Pilih tindakan di bawah ini:",
    extract: (o) =>
      `Halo ${String(o.customer_name ?? "")}, total pesanan Anda sebesar ${formatOrderIdr(
        o.total_amount
      )}. Pilih tindakan di bawah ini:`,
  },
  {
    key: "order_number",
    label: "Order #",
    token: "${data.order_number}",
    example: "ORD-2026-0001",
    extract: (o) => String(o.order_number ?? ""),
  },
  {
    key: "customer_name",
    label: "Customer",
    token: "${data.customer_name}",
    example: "Budi Santoso",
    extract: (o) => String(o.customer_name ?? ""),
  },
  {
    key: "total_amount",
    label: "Total",
    token: "${data.total_amount}",
    example: "Rp 250.000",
    extract: (o) => formatOrderIdr(o.total_amount),
  },
  {
    key: "items_summary",
    label: "Items",
    token: "${data.items_summary}",
    example: "Produk A x1, Produk B x2",
    extract: (o) => formatOrderItemsSummary(o),
  },
  {
    key: "shipping_method",
    label: "Shipping",
    token: "${data.shipping_method}",
    example: "JNE REG",
    extract: (o) => String(o.shipping_method ?? "-"),
  },
  {
    key: "shipping_address",
    label: "Address",
    token: "${data.shipping_address}",
    example: "Jl. Sudirman No. 10, Jakarta",
    extract: (o) => String(o.shipping_address ?? "-"),
  },
  {
    key: "payment_status",
    label: "Payment",
    token: "${data.payment_status}",
    example: "unpaid",
    extract: (o) => String(o.payment_status ?? "").replace(/_/g, " "),
  },
  {
    key: "customer_phone",
    label: "Phone",
    token: "${data.customer_phone}",
    example: "6281234567890",
    extract: (o) => String(o.customer_phone ?? ""),
  },
  {
    key: "notes",
    label: "Notes",
    token: "${data.notes}",
    example: "-",
    extract: (o) => (o.notes?.trim() ? o.notes.trim() : "-"),
  },
  {
    key: "order_id",
    label: "Order ID",
    token: "${data.order_id}",
    example: "00000000-0000-0000-0000-000000000000",
    extract: (o) => String(o.id ?? ""),
  },
  {
    key: "product_image",
    label: "Image #1",
    token: "${data.product_image}",
    example: TRANSPARENT_1PX_PNG_BASE64,
    extract: (o) => getSafeImageUrl(Array.isArray(o.items) ? o.items[0]?.product_image : null) ?? "",
  },
  {
    key: "product_image_2",
    label: "Image #2",
    token: "${data.product_image_2}",
    example: TRANSPARENT_1PX_PNG_BASE64,
    extract: (o) => getSafeImageUrl(Array.isArray(o.items) ? o.items[1]?.product_image : null) ?? "",
  },
  {
    key: "product_image_3",
    label: "Image #3",
    token: "${data.product_image_3}",
    example: TRANSPARENT_1PX_PNG_BASE64,
    extract: (o) => getSafeImageUrl(Array.isArray(o.items) ? o.items[2]?.product_image : null) ?? "",
  },
];

export const ORDER_FLOW_FIELD_MAP = new Map<string, OrderFlowFieldDef>(
  ORDER_FLOW_FIELDS.map((f) => [f.key, f])
);

const DATA_TOKEN_REGEX = /\$\{data\.([a-zA-Z0-9_]+)\}/g;

export function extractDataKeysFromText(text: string | undefined): string[] {
  if (!text) return [];
  const keys = new Set<string>();
  DATA_TOKEN_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = DATA_TOKEN_REGEX.exec(text)) !== null) {
    if (match[1]) keys.add(match[1]);
  }
  return Array.from(keys);
}

export function buildOrderFlowDataMap(
  order: TrxOrder | null,
  keys?: string[]
): Record<string, string> {
  const result: Record<string, string> = {};
  const list = keys
    ? keys.map((k) => ORDER_FLOW_FIELD_MAP.get(k)).filter((d): d is OrderFlowFieldDef => Boolean(d))
    : ORDER_FLOW_FIELDS;

  for (const field of list) {
    result[field.key] = order ? field.extract(order) : field.example;
  }
  return result;
}

export function interpolateOrderFlowText(
  text: string | undefined,
  dataMap: Record<string, string>
): string {
  if (!text) return "";
  return text.replace(DATA_TOKEN_REGEX, (full, key: string) => {
    if (Object.prototype.hasOwnProperty.call(dataMap, key)) {
      return dataMap[key];
    }
    return full;
  });
}
