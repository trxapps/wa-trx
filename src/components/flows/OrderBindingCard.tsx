import { Check, Database, Package, RefreshCw } from "lucide-react";
import { useState } from "react";
import {
  formatOrderIdr,
  formatOrderItemsSummary,
  getOrderItemLabel,
  getSafeImageUrl,
  isImageFlowFieldKey,
  ORDER_FLOW_FIELDS,
} from "../../lib/orderFlowBindings";
import type { TrxOrder } from "../../types/orders";

interface OrderBindingCardProps {
  orders: TrxOrder[];
  loading: boolean;
  selectedOrder: TrxOrder | null;
  onSelectOrderId: (id: string) => void;
  onRefreshOrders: () => void;
  referencedKeys: string[];
  hasSelectedTextComponent: boolean;
  onInsertToken: (token: string) => void;
}

function MiniProductThumb({ src, alt }: { src: unknown; alt: string }) {
  const safeUrl = getSafeImageUrl(src);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);

  if (!safeUrl || failedUrl === safeUrl) {
    return (
      <div
        className="h-9 w-9 rounded-lg border border-[#e1e6e3] bg-[#f4f6f5] flex items-center justify-center shrink-0"
        aria-hidden="true"
      >
        <Package className="h-3.5 w-3.5 text-[#8c9aa2]" />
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
      className="h-9 w-9 rounded-lg object-cover border border-[#e1e6e3] bg-[#f4f6f5] shrink-0"
    />
  );
}

export function OrderBindingCard({
  orders,
  loading,
  selectedOrder,
  onSelectOrderId,
  onRefreshOrders,
  referencedKeys,
  hasSelectedTextComponent,
  onInsertToken,
}: OrderBindingCardProps) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const items = selectedOrder && Array.isArray(selectedOrder.items) ? selectedOrder.items : [];
  const referencedSet = new Set(referencedKeys);

  function handleChipClick(key: string, token: string) {
    if (hasSelectedTextComponent) {
      onInsertToken(token);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1200);
      return;
    }
    void navigator.clipboard?.writeText(token).catch(() => undefined);
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1400);
  }

  return (
    <div className="bg-white rounded-2xl border border-[#e1e6e3] p-4 sm:p-5 space-y-3.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="h-7 w-7 rounded-lg bg-[#e7f6f2] text-[#008069] flex items-center justify-center shrink-0">
            <Database className="h-3.5 w-3.5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-[#111b21] leading-tight truncate">
              Supabase <code className="font-mono text-xs font-medium">trx_orders</code>
            </h2>
            <p className="text-[11px] text-[#667781] tabular-nums">
              {orders.length} order{orders.length === 1 ? "" : "s"} synced ·{" "}
              {referencedKeys.length} bound field{referencedKeys.length === 1 ? "" : "s"}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onRefreshOrders}
          aria-label="Refresh trx_orders"
          className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-[#54656f] hover:bg-[#f0f2f1] hover:text-[#111b21] transition-colors shrink-0"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
        </button>
      </div>

      <div className="space-y-1">
        <label htmlFor="fb-order-select" className="text-xs font-medium text-[#54656f]">
          Bound order for live preview &amp; sending
        </label>
        <select
          id="fb-order-select"
          value={selectedOrder?.id ?? ""}
          onChange={(e) => onSelectOrderId(e.target.value)}
          className="w-full min-h-[40px] px-3 rounded-xl border border-[#d5ddd9] bg-white text-xs sm:text-sm text-[#111b21]"
        >
          <option value="">Sample preview data (no order selected)</option>
          {orders.map((order) => (
            <option key={order.id} value={order.id}>
              #{order.order_number} · {order.customer_name} · {formatOrderIdr(order.total_amount)} (
              {order.whatsapp_confirmation_status})
            </option>
          ))}
        </select>
      </div>

      {selectedOrder && (
        <div className="rounded-xl bg-[#f7f8f7] border border-[#e5eae7] p-3 space-y-2.5">
          <div className="flex items-start justify-between gap-3 text-xs">
            <div className="min-w-0">
              <p className="font-semibold text-[#111b21] truncate">
                <span className="font-mono">#{selectedOrder.order_number}</span> ·{" "}
                {selectedOrder.customer_name}
              </p>
              <p className="text-[#54656f] font-mono tabular-nums truncate">
                {selectedOrder.customer_phone} · {selectedOrder.shipping_method}
              </p>
            </div>
            <div className="text-right shrink-0">
              <p className="font-semibold text-[#111b21] tabular-nums">
                {formatOrderIdr(selectedOrder.total_amount)}
              </p>
              <p className="text-[11px] text-[#54656f]">
                WA: {selectedOrder.whatsapp_confirmation_status}
              </p>
            </div>
          </div>

          {items.length > 0 && (
            <div className="flex items-center gap-2 pt-2 border-t border-[#e5eae7]">
              <div className="flex items-center gap-1.5 shrink-0">
                {items.slice(0, 4).map((item, idx) => (
                  <MiniProductThumb
                    key={idx}
                    src={item.product_image}
                    alt={getOrderItemLabel(item)}
                  />
                ))}
              </div>
              <p className="text-[11px] text-[#54656f] leading-snug line-clamp-2 min-w-0">
                {formatOrderItemsSummary(selectedOrder)}
              </p>
            </div>
          )}
        </div>
      )}

      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-[#54656f]">
            {hasSelectedTextComponent
              ? "Click to insert into selected text component"
              : "Click to copy field placeholder (or select a text component)"}
          </span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {ORDER_FLOW_FIELDS.filter((field) => !isImageFlowFieldKey(field.key)).map((field) => {
            const isUsed = referencedSet.has(field.key);
            const justCopied = copiedKey === field.key;
            return (
              <button
                key={field.key}
                type="button"
                onClick={() => handleChipClick(field.key, field.token)}
                title={`${field.token} — ${selectedOrder ? field.extract(selectedOrder) : field.example}`}
                className={`min-h-[30px] px-2.5 rounded-lg border text-[11px] font-mono inline-flex items-center gap-1 transition-colors ${
                  isUsed
                    ? "bg-[#e7f6f2] text-[#006b57] border-[#b7e2d7]"
                    : "bg-[#f4f6f5] text-[#54656f] border-transparent hover:border-[#c3cdc8] hover:text-[#111b21]"
                }`}
              >
                {justCopied && <Check className="h-3 w-3 shrink-0" />}
                <span>{field.key}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
