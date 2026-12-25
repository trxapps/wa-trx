import {
  AlertCircle,
  CheckCircle2,
  MessageSquare,
  Package,
  RefreshCw,
  Search,
  Send,
  Workflow,
  X,
} from "lucide-react";
import { useMemo, useState } from "react";
import { formatListTimestamp } from "../lib/format";
import { ApiError } from "../services/api";
import { sendOrderConfirmation } from "../services/orders";
import type { TrxOrder, TrxOrderItem } from "../types/orders";

interface OrdersProps {
  token: string;
  orders: TrxOrder[];
  searchQuery: string;
  waStatusFilter: string;
  loading: boolean;
  error: string | null;
  onSearchChange: (q: string) => void;
  onWaStatusFilterChange: (filter: string) => void;
  onRefresh: () => void;
  onOpenChatWithPhone: (phone: string) => void;
  onOpenInFlowBuilder?: (orderId: string) => void;
  onConfirmationSent: (conversationId?: string) => void;
  onUnauthorized: () => void;
}

const WA_FILTERS = [
  { id: "all", label: "All" },
  { id: "pending", label: "Pending" },
  { id: "sent", label: "Sent" },
  { id: "confirmed", label: "Confirmed" },
  { id: "failed", label: "Failed" },
];

function formatMoney(value: number | string): string {
  const num = Number(value);
  if (!Number.isFinite(num)) return String(value);
  return `Rp ${new Intl.NumberFormat("id-ID", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(num)}`;
}

function getItemLabel(item: TrxOrderItem): string {
  return String(item.product_name ?? item.name ?? item.title ?? item.sku ?? "Item");
}

function getItemQty(item: TrxOrderItem): number {
  const q = Number(item.quantity ?? item.qty ?? 1);
  return Number.isFinite(q) && q > 0 ? q : 1;
}

function getSafeProductImageUrl(value: unknown): string | null {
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

function OrderItemThumbnail({ src, alt }: { src: unknown; alt: string }) {
  const safeUrl = getSafeProductImageUrl(src);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);

  if (!safeUrl || failedUrl === safeUrl) {
    return (
      <div
        className="h-11 w-11 rounded-lg border border-[#e1e6e3] bg-[#f4f6f5] flex items-center justify-center shrink-0"
        aria-hidden="true"
      >
        <Package className="h-4 w-4 text-[#8c9aa2]" />
      </div>
    );
  }

  return (
    <img
      src={safeUrl}
      alt={alt}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setFailedUrl(safeUrl)}
      className="h-11 w-11 rounded-lg object-cover border border-[#e1e6e3] bg-[#f4f6f5] shrink-0"
    />
  );
}

function getWaStatusColor(status: TrxOrder["whatsapp_confirmation_status"]): string {
  if (status === "confirmed") return "text-[#065f46] font-medium";
  if (status === "failed" || status === "rejected") return "text-[#b42318] font-medium";
  if (status === "read") return "text-[#0284c7] font-medium";
  return "text-[#54656f]";
}

export function Orders({
  token,
  orders,
  searchQuery,
  waStatusFilter,
  loading,
  error,
  onSearchChange,
  onWaStatusFilterChange,
  onRefresh,
  onOpenChatWithPhone,
  onOpenInFlowBuilder,
  onConfirmationSent,
  onUnauthorized,
}: OrdersProps) {
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [confirmMode, setConfirmMode] = useState<"buttons" | "flow" | "text">("buttons");
  const [flowId, setFlowId] = useState("");
  const [flowCta, setFlowCta] = useState("Konfirmasi Order");
  const [flowScreen, setFlowScreen] = useState("");
  const [customMessage, setCustomMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  const selectedOrder = useMemo(
    () => orders.find((o) => o.id === selectedOrderId) ?? null,
    [orders, selectedOrderId]
  );

  async function handleSendConfirmation(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedOrder) return;
    setActionError(null);
    setActionSuccess(null);

    if (confirmMode === "flow" && !flowId.trim()) {
      setActionError("Enter a published WhatsApp Flow ID.");
      return;
    }

    setSending(true);
    try {
      const res = await sendOrderConfirmation(
        token,
        {
          order_id: selectedOrder.id,
          mode: confirmMode,
          flow_id: confirmMode === "flow" ? flowId.trim() : undefined,
          flow_cta: confirmMode === "flow" ? flowCta.trim() || "Konfirmasi Order" : undefined,
          flow_screen: confirmMode === "flow" && flowScreen.trim() ? flowScreen.trim() : undefined,
          custom_message: customMessage.trim() || undefined,
        },
        onUnauthorized
      );
      setActionSuccess("Confirmation queued via WhatsApp Cloud API.");
      onConfirmationSent(res.conversation_id);
      onRefresh();
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.message : "Could not send order confirmation."
      );
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="flex flex-col h-full bg-[#f7f8f7]" aria-label="Orders">
      {/* Header */}
      <header className="shrink-0 h-14 px-4 sm:px-6 bg-white border-b border-[#e1e6e3] flex items-center justify-between pt-safe">
        <div className="flex items-baseline gap-2.5 min-w-0">
          <h1 className="text-[19px] font-bold tracking-tight text-[#111b21] font-[var(--font-display)]">
            Orders
          </h1>
          <span className="text-xs text-[#667781] tabular-nums hidden sm:inline">
            {orders.length} loaded
          </span>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          aria-label="Refresh orders"
          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full text-[#54656f] hover:bg-[#f0f2f1] hover:text-[#111b21] transition-colors"
        >
          <RefreshCw className={`h-[18px] w-[18px] ${loading ? "animate-spin" : ""}`} />
        </button>
      </header>

      {/* Search & filter bar */}
      <div className="shrink-0 px-4 sm:px-6 py-3 bg-white border-b border-[#e1e6e3] space-y-2.5">
        <div className="relative flex items-center max-w-xl">
          <Search className="h-4 w-4 text-[#667781] absolute left-3.5 pointer-events-none" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search order number, customer, or phone"
            aria-label="Search orders"
            className="w-full min-h-[42px] pl-10 pr-3.5 rounded-xl bg-[#f0f2f1] border border-transparent text-sm text-[#111b21] placeholder:text-[#667781] focus:bg-white focus:border-[#008069]"
          />
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5" role="group" aria-label="Filter by WhatsApp status">
          {WA_FILTERS.map((f) => {
            const active = waStatusFilter === f.id;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => onWaStatusFilterChange(f.id)}
                className={`min-h-[34px] px-3.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? "bg-[#e7f6f2] text-[#006b57]"
                    : "bg-[#f4f6f5] text-[#54656f] hover:text-[#111b21]"
                }`}
              >
                {f.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Main split: list + detail pane on xl */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4">
          {error && (
            <p role="alert" className="mb-4 text-sm text-[#b42318] bg-[#fef3f2] border border-[#fecdca] rounded-xl px-4 py-3">
              {error}
            </p>
          )}

          {loading && orders.length === 0 ? (
            <div className="py-12 text-center text-sm text-[#54656f]">Loading orders...</div>
          ) : orders.length === 0 ? (
            <div className="py-16 text-center flex flex-col items-center px-4">
              <Package className="h-8 w-8 text-[#8c9aa2] mb-3" />
              <h2 className="text-base font-semibold text-[#111b21] mb-1">No orders found</h2>
              <p className="text-sm text-[#54656f] max-w-[320px] leading-relaxed">
                New records inserted into <code className="font-mono text-xs">public.trx_orders</code> appear here in real time.
              </p>
            </div>
          ) : (
            <div className="max-w-4xl space-y-2.5">
              {orders.map((order) => {
                const isSelected = order.id === selectedOrderId;
                return (
                  <button
                    key={order.id}
                    type="button"
                    onClick={() => {
                      setSelectedOrderId(order.id);
                      setActionError(null);
                      setActionSuccess(null);
                    }}
                    className={`w-full text-left bg-white rounded-2xl border px-4 py-3.5 transition-colors ${
                      isSelected
                        ? "border-[#008069] bg-[#f4fbf8]"
                        : "border-[#e1e6e3] hover:border-[#c3cdc8]"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-[15px] font-semibold font-mono tabular-nums text-[#111b21]">
                            #{order.order_number}
                          </span>
                          <span className="text-xs text-[#667781]" aria-hidden="true">·</span>
                          <span className="text-xs text-[#54656f] capitalize">
                            {order.status}
                          </span>
                          <span className="text-xs text-[#667781]" aria-hidden="true">·</span>
                          <span className="text-xs text-[#54656f] capitalize">
                            {order.payment_status.replace(/_/g, " ")}
                          </span>
                        </div>
                        <p className="mt-1 text-sm font-medium text-[#111b21] truncate">
                          {order.customer_name}
                        </p>
                        <p className="text-xs text-[#54656f] font-mono tabular-nums truncate">
                          {order.customer_phone}
                        </p>
                      </div>

                      <div className="text-right shrink-0">
                        <p className="text-sm font-semibold tabular-nums text-[#111b21]">
                          {formatMoney(order.total_amount)}
                        </p>
                        <p className="text-xs text-[#667781] tabular-nums mt-0.5">
                          {formatListTimestamp(order.created_at)}
                        </p>
                      </div>
                    </div>

                    <div className="mt-2.5 pt-2.5 border-t border-[#eff2f0] flex items-center justify-between gap-3 text-xs">
                      <span className={getWaStatusColor(order.whatsapp_confirmation_status)}>
                        WhatsApp: {order.whatsapp_confirmation_status}
                      </span>
                      <span className="text-[#667781]">
                        Flow: {order.whatsapp_flow_status.replace(/_/g, " ")}
                      </span>
                    </div>

                    {order.whatsapp_last_error && (
                      <p className="mt-1.5 text-xs text-[#b42318] flex items-start gap-1.5">
                        <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                        <span className="line-clamp-2">{order.whatsapp_last_error}</span>
                      </p>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Order detail & WhatsApp confirmation drawer */}
      {selectedOrder && (
        <div
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px] flex items-end lg:items-center justify-center lg:p-6"
          role="dialog"
          aria-modal="true"
          aria-label={`Order ${selectedOrder.order_number}`}
        >
          <div className="w-full max-w-xl max-h-[90dvh] bg-white rounded-t-3xl lg:rounded-2xl flex flex-col overflow-hidden">
            <div className="shrink-0 px-5 py-4 border-b border-[#e1e6e3] flex items-center justify-between gap-4">
              <div>
                <h2 className="text-base font-bold font-mono tabular-nums text-[#111b21]">
                  #{selectedOrder.order_number}
                </h2>
                <p className="text-xs text-[#54656f] capitalize">
                  {selectedOrder.status} · {selectedOrder.payment_status.replace(/_/g, " ")}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedOrderId(null)}
                aria-label="Close order details"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full text-[#54656f] hover:bg-[#f0f2f1]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-5 space-y-5">
              {/* Customer & shipping */}
              <div className="space-y-2 text-sm">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="font-semibold text-[#111b21]">{selectedOrder.customer_name}</p>
                    <p className="text-xs font-mono tabular-nums text-[#54656f]">
                      {selectedOrder.customer_phone}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const phone = selectedOrder.customer_phone;
                      setSelectedOrderId(null);
                      onOpenChatWithPhone(phone);
                    }}
                    className="min-h-[38px] px-3 rounded-lg border border-[#d5ddd9] text-xs font-medium text-[#006b57] hover:bg-[#e7f6f2] inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <MessageSquare className="h-3.5 w-3.5" />
                    Open chat
                  </button>
                </div>

                <div className="pt-2 border-t border-[#eff2f0] space-y-1 text-xs text-[#54656f]">
                  <p>
                    <span className="font-medium text-[#111b21]">Shipping:</span>{" "}
                    {selectedOrder.shipping_name} · {selectedOrder.shipping_phone}
                  </p>
                  <p>{selectedOrder.shipping_address}</p>
                  <p>Method: {selectedOrder.shipping_method}</p>
                  {selectedOrder.notes && <p>Notes: {selectedOrder.notes}</p>}
                </div>
              </div>

              {/* Items */}
              {Array.isArray(selectedOrder.items) && selectedOrder.items.length > 0 && (
                <div className="space-y-2 pt-3 border-t border-[#e1e6e3]">
                  <h3 className="text-xs font-semibold text-[#54656f]">Items</h3>
                  <ul className="divide-y divide-[#eff2f0] text-sm">
                    {selectedOrder.items.map((item, idx) => {
                      const label = getItemLabel(item);
                      return (
                        <li key={idx} className="py-2.5 flex items-center justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <OrderItemThumbnail src={item.product_image} alt={label} />
                            <span className="text-[#111b21] leading-snug break-words min-w-0">
                              {label}{" "}
                              <span className="text-[#54656f] tabular-nums whitespace-nowrap">×{getItemQty(item)}</span>
                            </span>
                          </div>
                          {item.price !== undefined && (
                            <span className="font-mono text-xs tabular-nums text-[#54656f] shrink-0">
                              {formatMoney(item.subtotal ?? Number(item.price) * getItemQty(item))}
                            </span>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}

              {/* Totals */}
              <div className="space-y-1.5 pt-3 border-t border-[#e1e6e3] text-sm tabular-nums">
                <div className="flex justify-between text-[#54656f]">
                  <span>Subtotal</span>
                  <span>{formatMoney(selectedOrder.subtotal)}</span>
                </div>
                <div className="flex justify-between text-[#54656f]">
                  <span>Shipping</span>
                  <span>{formatMoney(selectedOrder.shipping_cost)}</span>
                </div>
                {Number(selectedOrder.discount_amount) > 0 && (
                  <div className="flex justify-between text-[#54656f]">
                    <span>Discount</span>
                    <span>-{formatMoney(selectedOrder.discount_amount)}</span>
                  </div>
                )}
                <div className="flex justify-between font-bold text-[#111b21] pt-1.5 border-t border-[#eff2f0]">
                  <span>Total</span>
                  <span>{formatMoney(selectedOrder.total_amount)}</span>
                </div>
              </div>

              {/* WhatsApp Confirmation Status */}
              <div className="space-y-1 pt-3 border-t border-[#e1e6e3] text-xs text-[#54656f]">
                <p>
                  Confirmation:{" "}
                  <span className={getWaStatusColor(selectedOrder.whatsapp_confirmation_status)}>
                    {selectedOrder.whatsapp_confirmation_status}
                  </span>
                  {" · "}Flow: {selectedOrder.whatsapp_flow_status.replace(/_/g, " ")}
                </p>
                {selectedOrder.whatsapp_confirmation_wamid && (
                  <p className="font-mono break-all">WAMID: {selectedOrder.whatsapp_confirmation_wamid}</p>
                )}
                {selectedOrder.whatsapp_confirmed_at && (
                  <p className="text-[#065f46] flex items-center gap-1">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Confirmed at {new Date(selectedOrder.whatsapp_confirmed_at).toLocaleString()}
                  </p>
                )}
                {selectedOrder.whatsapp_last_error && (
                  <p className="text-[#b42318]">Last error: {selectedOrder.whatsapp_last_error}</p>
                )}
              </div>

              {/* Send WhatsApp Order Confirmation Form */}
              <form onSubmit={handleSendConfirmation} className="space-y-3.5 pt-4 border-t border-[#e1e6e3]">
                <h3 className="text-sm font-semibold text-[#111b21]">
                  Send WhatsApp confirmation
                </h3>

                <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#f0f2f1]">
                  {(
                    [
                      { id: "buttons", label: "Buttons" },
                      { id: "flow", label: "Flow" },
                      { id: "text", label: "Text" },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setConfirmMode(opt.id)}
                      className={`min-h-[38px] rounded-lg text-xs font-medium transition-colors ${
                        confirmMode === opt.id
                          ? "bg-white text-[#006b57] shadow-[0_1px_2px_rgba(17,27,33,0.08)]"
                          : "text-[#54656f] hover:text-[#111b21]"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                {confirmMode === "flow" && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <input
                      type="text"
                      value={flowId}
                      onChange={(e) => setFlowId(e.target.value)}
                      placeholder="Published Flow ID"
                      aria-label="Published Flow ID"
                      className="min-h-[42px] px-3 rounded-xl border border-[#d5ddd9] text-xs font-mono text-[#111b21]"
                      required
                    />
                    <input
                      type="text"
                      maxLength={20}
                      value={flowCta}
                      onChange={(e) => setFlowCta(e.target.value)}
                      placeholder="CTA text (max 20)"
                      aria-label="Flow CTA text"
                      className="min-h-[42px] px-3 rounded-xl border border-[#d5ddd9] text-sm text-[#111b21]"
                    />
                    <input
                      type="text"
                      value={flowScreen}
                      onChange={(e) => setFlowScreen(e.target.value)}
                      placeholder="Optional initial screen ID"
                      aria-label="Initial screen ID"
                      className="sm:col-span-2 min-h-[42px] px-3 rounded-xl border border-[#d5ddd9] text-xs font-mono text-[#111b21]"
                    />
                    {onOpenInFlowBuilder && (
                      <button
                        type="button"
                        onClick={() => {
                          const id = selectedOrder.id;
                          setSelectedOrderId(null);
                          onOpenInFlowBuilder(id);
                        }}
                        className="sm:col-span-2 min-h-[38px] px-3 rounded-lg bg-[#e7f6f2] hover:bg-[#d5efe8] text-[#006b57] text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <Workflow className="h-3.5 w-3.5" />
                        <span>Open this order in Flow Builder</span>
                      </button>
                    )}
                  </div>
                )}

                <textarea
                  rows={2}
                  maxLength={1024}
                  value={customMessage}
                  onChange={(e) => setCustomMessage(e.target.value)}
                  placeholder="Optional custom message (leave blank for automatic order summary)"
                  className="w-full px-3 py-2 rounded-xl border border-[#d5ddd9] text-xs text-[#111b21] resize-y"
                />

                {actionError && (
                  <p role="alert" className="text-xs text-[#b42318] bg-[#fef3f2] border border-[#fecdca] rounded-xl px-3 py-2">
                    {actionError}
                  </p>
                )}
                {actionSuccess && (
                  <p role="status" className="text-xs text-[#065f46] bg-[#ecfdf5] border border-[#a7f3d0] rounded-xl px-3 py-2">
                    {actionSuccess}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={sending}
                  className="w-full min-h-[46px] rounded-xl bg-[#008069] hover:bg-[#006b57] text-white text-sm font-medium inline-flex items-center justify-center gap-2 disabled:opacity-50 transition-colors"
                >
                  <Send className="h-4 w-4" />
                  <span>{sending ? "Sending..." : "Send confirmation"}</span>
                </button>
              </form>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
