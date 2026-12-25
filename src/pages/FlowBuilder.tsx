import {
  ArrowDown,
  ArrowUp,
  Check,
  Code2,
  Copy,
  Download,
  ExternalLink,
  Plus,
  RefreshCw,
  Send,
  Smartphone,
  Trash2,
  Upload,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  FlowPreviewImage,
  ImageComponentInspector,
} from "../components/flows/ImageComponentInspector";
import { OrderBindingCard } from "../components/flows/OrderBindingCard";
import {
  collectFlowDataKeys,
  compileMetaFlowJson,
  createDefaultComponent,
  FLOW_PRESETS,
  sanitizeFieldName,
  sanitizeScreenId,
  uid,
} from "../lib/flowTemplates";
import {
  buildOrderFlowDataMap,
  interpolateOrderFlowText,
  isImageFlowFieldKey,
  ORDER_FLOW_FIELDS,
} from "../lib/orderFlowBindings";
import { ApiError } from "../services/api";
import { createMetaFlow, listMetaFlows, publishMetaFlow } from "../services/flows";
import { sendOrderConfirmation } from "../services/orders";
import type {
  FlowCategory,
  FlowComponentDraft,
  FlowComponentType,
  FlowImageFormat,
  FlowJsonVersion,
  FlowScreenDraft,
  MetaFlowSummary,
} from "../types/flows";
import type { TrxOrder } from "../types/orders";

interface FlowBuilderProps {
  token: string;
  orders: TrxOrder[];
  ordersLoading: boolean;
  initialOrderId?: string;
  onRefreshOrders: () => void;
  onOrderFlowSent: (conversationId?: string) => void;
  onUnauthorized: () => void;
  onUseFlowInComposer: (flowId: string) => void;
}

const PALETTE: Array<{ type: FlowComponentType; label: string }> = [
  { type: "Image", label: "Image" },
  { type: "TextHeading", label: "Heading" },
  { type: "TextSubheading", label: "Subheading" },
  { type: "TextBody", label: "Body text" },
  { type: "TextCaption", label: "Caption" },
  { type: "TextInput", label: "Text input" },
  { type: "TextArea", label: "Text area" },
  { type: "RadioButtonsGroup", label: "Radio group" },
  { type: "CheckboxGroup", label: "Checkboxes" },
  { type: "Dropdown", label: "Dropdown" },
  { type: "DatePicker", label: "Date picker" },
  { type: "OptIn", label: "Opt-in" },
  { type: "Footer", label: "Footer CTA" },
];

const CATEGORIES: FlowCategory[] = [
  "OTHER",
  "CUSTOMER_SUPPORT",
  "APPOINTMENT_BOOKING",
  "SIGN_UP",
  "LEAD_GENERATION",
  "SURVEY",
  "CONTACT_US",
];

const TEXT_COMPONENT_TYPES = new Set<FlowComponentType>([
  "TextHeading",
  "TextSubheading",
  "TextBody",
  "TextCaption",
]);

export function FlowBuilder({
  token,
  orders,
  ordersLoading,
  initialOrderId,
  onRefreshOrders,
  onOrderFlowSent,
  onUnauthorized,
  onUseFlowInComposer,
}: FlowBuilderProps) {
  const initialPreset = FLOW_PRESETS[0];
  const [flowName, setFlowName] = useState(initialPreset.name);
  const [category, setCategory] = useState<FlowCategory>(initialPreset.category);
  const [jsonVersion, setJsonVersion] = useState<FlowJsonVersion>("7.0");
  const [screens, setScreens] = useState<FlowScreenDraft[]>(initialPreset.screens);
  const [activeScreenIdx, setActiveScreenIdx] = useState(0);
  const [selectedComponentId, setSelectedComponentId] = useState<string | null>(
    initialPreset.screens[0]?.components[0]?.id ?? null
  );

  // Supabase trx_orders binding state
  const [selectedOrderId, setSelectedOrderId] = useState<string>(initialOrderId ?? "");
  const [sendFlowId, setSendFlowId] = useState("");
  const [sendFlowCta, setSendFlowCta] = useState("Konfirmasi Order");
  const [sendImageFormat, setSendImageFormat] = useState<FlowImageFormat>("raw_base64");
  const [sendingToOrder, setSendingToOrder] = useState(false);

  useEffect(() => {
    if (initialOrderId) {
      setSelectedOrderId(initialOrderId);
    }
  }, [initialOrderId]);

  const effectiveOrder = useMemo(() => {
    if (selectedOrderId === "__sample__") return null;
    if (selectedOrderId) {
      return orders.find((o) => o.id === selectedOrderId) ?? null;
    }
    return orders[0] ?? null;
  }, [orders, selectedOrderId]);

  // Mobile pane toggle & right-side pane tab
  const [mobileView, setMobileView] = useState<"builder" | "preview" | "meta">("builder");
  const [rightTab, setRightTab] = useState<"preview" | "json" | "meta">("preview");

  // Live preview form state
  const [previewValues, setPreviewValues] = useState<Record<string, unknown>>({});
  const [previewScreenId, setPreviewScreenId] = useState<string | null>(null);
  const [simulatedReply, setSimulatedReply] = useState<Record<string, unknown> | null>(null);

  // Export & Meta API state
  const [copied, setCopied] = useState(false);
  const [metaFlows, setMetaFlows] = useState<MetaFlowSummary[]>([]);
  const [metaLoading, setMetaLoading] = useState(false);
  const [metaError, setMetaError] = useState<string | null>(null);
  const [metaNotice, setMetaNotice] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [publishingId, setPublishingId] = useState<string | null>(null);

  const safeScreenIdx = Math.min(activeScreenIdx, Math.max(0, screens.length - 1));
  const activeScreen = screens[safeScreenIdx];
  const previewScreen =
    screens.find((s) => s.id === previewScreenId) ?? activeScreen ?? screens[0];

  const referencedDataKeys = useMemo(
    () => collectFlowDataKeys(screens, Boolean(effectiveOrder)),
    [screens, effectiveOrder]
  );

  const orderDataMap = useMemo(
    () => buildOrderFlowDataMap(effectiveOrder),
    [effectiveOrder]
  );

  const compiledJson = useMemo(
    () => compileMetaFlowJson(jsonVersion, screens, { includeOrderId: Boolean(effectiveOrder) }),
    [jsonVersion, screens, effectiveOrder]
  );
  const compiledJsonString = useMemo(
    () => JSON.stringify(compiledJson, null, 2),
    [compiledJson]
  );

  const selectedComponent = useMemo(
    () => activeScreen?.components.find((c) => c.id === selectedComponentId) ?? null,
    [activeScreen, selectedComponentId]
  );

  const hasSelectedTextComponent = Boolean(
    selectedComponent && TEXT_COMPONENT_TYPES.has(selectedComponent.type)
  );

  function loadPreset(presetId: string) {
    const preset = FLOW_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    const cloned = structuredClone(preset.screens) as FlowScreenDraft[];
    setFlowName(preset.name);
    setCategory(preset.category);
    setScreens(cloned);
    setActiveScreenIdx(0);
    setSelectedComponentId(cloned[0]?.components[0]?.id ?? null);
    setPreviewScreenId(cloned[0]?.id ?? null);
    setPreviewValues({});
    setSimulatedReply(null);
    setMetaNotice(null);
    setMetaError(null);
  }

  function updateActiveScreen(updater: (screen: FlowScreenDraft) => FlowScreenDraft) {
    setScreens((prev) => prev.map((s, idx) => (idx === safeScreenIdx ? updater(s) : s)));
  }

  function addScreen() {
    const newId = `SCREEN_${screens.length + 1}`;
    const newScreen: FlowScreenDraft = {
      id: newId,
      title: `Screen ${screens.length + 1}`,
      terminal: true,
      success: true,
      components: [
        { id: uid(), type: "TextHeading", text: `Screen ${screens.length + 1}` },
        { id: uid(), type: "Footer", label: "Done", footerAction: "complete" },
      ],
    };
    setScreens((prev) => [...prev, newScreen]);
    setActiveScreenIdx(screens.length);
    setSelectedComponentId(newScreen.components[0].id);
    setPreviewScreenId(newId);
  }

  function removeScreen(idx: number) {
    if (screens.length <= 1) return;
    const next = screens.filter((_, i) => i !== idx);
    setScreens(next);
    setActiveScreenIdx(Math.max(0, idx - 1));
    setPreviewScreenId(null);
  }

  const activeScreenImageCount = activeScreen
    ? activeScreen.components.filter((c) => c.type === "Image").length
    : 0;
  const hasBoundImageKeys = referencedDataKeys.some((k) => isImageFlowFieldKey(k));

  function addComponent(type: FlowComponentType) {
    if (type === "Image" && activeScreenImageCount >= 3) {
      return;
    }
    const cmp = createDefaultComponent(type);
    updateActiveScreen((s) => ({ ...s, components: [...s.components, cmp] }));
    setSelectedComponentId(cmp.id);
  }

  function moveComponent(id: string, dir: -1 | 1) {
    updateActiveScreen((s) => {
      const idx = s.components.findIndex((c) => c.id === id);
      const target = idx + dir;
      if (idx < 0 || target < 0 || target >= s.components.length) return s;
      const copy = [...s.components];
      const [item] = copy.splice(idx, 1);
      copy.splice(target, 0, item);
      return { ...s, components: copy };
    });
  }

  function deleteComponent(id: string) {
    updateActiveScreen((s) => ({
      ...s,
      components: s.components.filter((c) => c.id !== id),
    }));
    if (selectedComponentId === id) setSelectedComponentId(null);
  }

  function updateComponent(id: string, patch: Partial<FlowComponentDraft>) {
    updateActiveScreen((s) => ({
      ...s,
      components: s.components.map((c) => (c.id === id ? { ...c, ...patch } : c)),
    }));
  }

  function insertOrderToken(fieldToken: string) {
    if (!selectedComponent || !TEXT_COMPONENT_TYPES.has(selectedComponent.type)) return;
    // Meta Flow JSON validator treats each dynamic text field as a single ${data.key} lookup.
    updateComponent(selectedComponent.id, { text: fieldToken });
  }

  async function handleCopyJson() {
    try {
      await navigator.clipboard.writeText(compiledJsonString);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  function handleDownloadJson() {
    const blob = new Blob([compiledJsonString], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${sanitizeFieldName(flowName || "whatsapp_flow")}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const refreshMetaFlows = useCallback(async () => {
    setMetaLoading(true);
    setMetaError(null);
    try {
      const list = await listMetaFlows(token, onUnauthorized);
      setMetaFlows(list);
    } catch (err) {
      setMetaError(err instanceof ApiError ? err.message : "Could not load Flows from Meta.");
    } finally {
      setMetaLoading(false);
    }
  }, [token, onUnauthorized]);

  async function handleCreateOnMeta(publishNow: boolean) {
    setCreating(true);
    setMetaError(null);
    setMetaNotice(null);
    try {
      const res = await createMetaFlow(
        token,
        {
          name: flowName.trim() || "whatsapp_flow",
          categories: [category],
          flow_json: compiledJsonString,
          publish: publishNow,
        },
        onUnauthorized
      );
      if (res.flow_id) {
        setSendFlowId(res.flow_id);
      }
      if (res.validation_errors && res.validation_errors.length > 0) {
        const msg = res.validation_errors
          .map((e) => e.message || e.error || JSON.stringify(e))
          .join(" · ");
        setMetaNotice(`Flow created (${res.flow_id ?? "draft"}) with Meta warnings: ${msg}`);
      } else {
        setMetaNotice(
          `Flow ${publishNow ? "published" : "saved as draft"} on Meta${
            res.flow_id ? ` (ID: ${res.flow_id})` : ""
          }.`
        );
      }
      await refreshMetaFlows();
    } catch (err) {
      setMetaError(err instanceof ApiError ? err.message : "Failed to create Flow on Meta.");
    } finally {
      setCreating(false);
    }
  }

  async function handlePublishFlow(flowId: string) {
    setPublishingId(flowId);
    setMetaError(null);
    setMetaNotice(null);
    try {
      await publishMetaFlow(token, flowId, onUnauthorized);
      setSendFlowId(flowId);
      setMetaNotice(`Flow ${flowId} published.`);
      await refreshMetaFlows();
    } catch (err) {
      setMetaError(err instanceof ApiError ? err.message : "Failed to publish Flow.");
    } finally {
      setPublishingId(null);
    }
  }

  async function handleSendFlowToOrder() {
    if (!effectiveOrder) {
      setMetaError("Select an order from Supabase trx_orders first.");
      return;
    }
    const targetFlowId = sendFlowId.trim();
    if (!targetFlowId) {
      setMetaError("Enter or select a published Meta Flow ID.");
      return;
    }
    setSendingToOrder(true);
    setMetaError(null);
    setMetaNotice(null);
    try {
      const entryScreenId = screens[0]?.id ? sanitizeScreenId(screens[0].id) : undefined;
      const res = await sendOrderConfirmation(
        token,
        {
          order_id: effectiveOrder.id,
          mode: "flow",
          flow_id: targetFlowId,
          flow_cta: sendFlowCta.trim() || "Konfirmasi Order",
          flow_screen: entryScreenId,
          flow_data_fields: referencedDataKeys,
          flow_image_format: sendImageFormat,
        },
        onUnauthorized
      );
      const warningSuffix =
        res.image_warnings && res.image_warnings.length > 0
          ? ` (Image notice: ${res.image_warnings.join(" · ")})`
          : "";
      setMetaNotice(
        `Flow ${targetFlowId} queued for Order #${effectiveOrder.order_number} via WhatsApp Cloud API.${warningSuffix}`
      );
      onOrderFlowSent(res.conversation_id);
      onRefreshOrders();
    } catch (err) {
      setMetaError(
        err instanceof ApiError ? err.message : "Could not send Flow to selected order."
      );
    } finally {
      setSendingToOrder(false);
    }
  }

  function handlePreviewFooterClick(cmp: FlowComponentDraft) {
    if (cmp.footerAction === "navigate" && cmp.nextScreenId) {
      const next = screens.find((s) => sanitizeScreenId(s.id) === sanitizeScreenId(cmp.nextScreenId!));
      if (next) {
        setPreviewScreenId(next.id);
        setSimulatedReply(null);
        return;
      }
    }
    setSimulatedReply({
      ...(effectiveOrder
        ? {
            order_id: effectiveOrder.id,
            order_number: effectiveOrder.order_number,
          }
        : {}),
      ...previewValues,
      flow_token: effectiveOrder ? `order:${effectiveOrder.id}:<UUID>` : "<FLOW_TOKEN>",
    });
  }

  return (
    <section className="flex flex-col h-full bg-[#f7f8f7]" aria-label="WhatsApp Flow Builder">
      {/* Header */}
      <header className="shrink-0 h-14 px-4 sm:px-6 bg-white border-b border-[#e1e6e3] flex items-center justify-between gap-4 pt-safe">
        <div className="flex items-baseline gap-2.5 min-w-0">
          <h1 className="text-[19px] font-bold tracking-tight text-[#111b21] font-[var(--font-display)] truncate">
            Flow Builder
          </h1>
          <span className="text-xs text-[#667781] font-mono hidden sm:inline">
            Flow JSON v{jsonVersion}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void handleCopyJson()}
            className="min-h-[38px] px-3 rounded-lg border border-[#d5ddd9] bg-white text-xs font-medium text-[#111b21] hover:bg-[#f0f2f1] inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-[#008069]" /> : <Copy className="h-3.5 w-3.5" />}
            <span>{copied ? "Copied" : "Copy JSON"}</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadJson}
            className="min-h-[38px] px-3 rounded-lg bg-[#008069] hover:bg-[#006b57] text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Export</span>
          </button>
        </div>
      </header>

      {/* Mobile section switcher */}
      <div className="lg:hidden shrink-0 px-4 py-2 bg-white border-b border-[#e1e6e3]">
        <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#f0f2f1]">
          {(
            [
              { id: "builder", label: "Builder" },
              { id: "preview", label: "Preview" },
              { id: "meta", label: "JSON & Meta" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setMobileView(tab.id);
                if (tab.id === "meta") {
                  setRightTab("meta");
                  void refreshMetaFlows();
                } else if (tab.id === "preview") {
                  setRightTab("preview");
                }
              }}
              className={`min-h-[36px] rounded-lg text-xs font-medium whitespace-nowrap ${
                mobileView === tab.id
                  ? "bg-white text-[#006b57] shadow-[0_1px_2px_rgba(17,27,33,0.08)]"
                  : "text-[#54656f]"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Main Responsive Workbench */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Editor Column */}
        <div
          className={`flex-1 min-w-0 overflow-y-auto px-4 sm:px-6 py-5 space-y-5 ${
            mobileView === "builder" ? "block" : "hidden lg:block"
          }`}
        >
          {/* Flow metadata & preset picker */}
          <div className="bg-white rounded-2xl border border-[#e1e6e3] p-4 sm:p-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <label htmlFor="fb-name" className="text-xs font-medium text-[#54656f]">
                  Flow name
                </label>
                <input
                  id="fb-name"
                  type="text"
                  value={flowName}
                  onChange={(e) => setFlowName(e.target.value)}
                  className="w-full min-h-[40px] px-3 rounded-xl border border-[#d5ddd9] text-sm font-mono text-[#111b21]"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="fb-cat" className="text-xs font-medium text-[#54656f]">
                  Category
                </label>
                <select
                  id="fb-cat"
                  value={category}
                  onChange={(e) => setCategory(e.target.value as FlowCategory)}
                  className="w-full min-h-[40px] px-3 rounded-xl border border-[#d5ddd9] bg-white text-sm text-[#111b21]"
                >
                  {CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat.replace(/_/g, " ")}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label htmlFor="fb-ver" className="text-xs font-medium text-[#54656f]">
                  Flow JSON version
                </label>
                <select
                  id="fb-ver"
                  value={jsonVersion}
                  onChange={(e) => setJsonVersion(e.target.value as FlowJsonVersion)}
                  className="w-full min-h-[40px] px-3 rounded-xl border border-[#d5ddd9] bg-white text-sm font-mono text-[#111b21]"
                >
                  <option value="7.3">7.3 (Latest)</option>
                  <option value="7.0">7.0 (Recommended)</option>
                  <option value="6.0">6.0</option>
                </select>
              </div>
            </div>

            <div className="space-y-1.5 pt-1">
              <span className="text-xs font-medium text-[#54656f]">Starter template</span>
              <div className="flex flex-wrap gap-1.5">
                {FLOW_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => loadPreset(preset.id)}
                    className="min-h-[34px] px-3 rounded-lg bg-[#f4f6f5] hover:bg-[#e7f6f2] hover:text-[#006b57] text-xs font-medium text-[#54656f] transition-colors whitespace-nowrap"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Supabase trx_orders Live Connector */}
          <OrderBindingCard
            orders={orders}
            loading={ordersLoading}
            selectedOrder={effectiveOrder}
            onSelectOrderId={(id) => setSelectedOrderId(id || "__sample__")}
            onRefreshOrders={onRefreshOrders}
            referencedKeys={referencedDataKeys}
            hasSelectedTextComponent={hasSelectedTextComponent}
            onInsertToken={insertOrderToken}
          />

          {/* Screens switcher */}
          <div className="bg-white rounded-2xl border border-[#e1e6e3] p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1.5 flex-wrap">
                {screens.map((s, idx) => (
                  <button
                    key={`${s.id}-${idx}`}
                    type="button"
                    onClick={() => {
                      setActiveScreenIdx(idx);
                      setPreviewScreenId(s.id);
                      setSelectedComponentId(s.components[0]?.id ?? null);
                      setSimulatedReply(null);
                    }}
                    className={`min-h-[36px] px-3 rounded-lg text-xs font-mono font-medium transition-colors whitespace-nowrap ${
                      idx === safeScreenIdx
                        ? "bg-[#e7f6f2] text-[#006b57]"
                        : "bg-[#f4f6f5] text-[#54656f] hover:text-[#111b21]"
                    }`}
                  >
                    {s.id}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={addScreen}
                  className="min-h-[36px] px-3 rounded-lg border border-dashed border-[#c3cdc8] text-xs font-medium text-[#006b57] hover:bg-[#e7f6f2] inline-flex items-center gap-1 whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add screen
                </button>
              </div>
              {screens.length > 1 && (
                <button
                  type="button"
                  onClick={() => removeScreen(safeScreenIdx)}
                  className="text-xs font-medium text-[#b42318] hover:underline"
                >
                  Remove screen
                </button>
              )}
            </div>

            {activeScreen && (
              <div className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-3 items-end pt-2 border-t border-[#eff2f0]">
                <div className="space-y-1">
                  <label htmlFor="screen-id" className="text-xs font-medium text-[#54656f]">
                    Screen ID (uppercase)
                  </label>
                  <input
                    id="screen-id"
                    type="text"
                    value={activeScreen.id}
                    onChange={(e) => {
                      const val = sanitizeScreenId(e.target.value);
                      updateActiveScreen((s) => ({ ...s, id: val }));
                      setPreviewScreenId(val);
                    }}
                    className="w-full min-h-[40px] px-3 rounded-xl border border-[#d5ddd9] text-xs font-mono text-[#111b21]"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="screen-title" className="text-xs font-medium text-[#54656f]">
                    Screen title
                  </label>
                  <input
                    id="screen-title"
                    type="text"
                    value={activeScreen.title}
                    onChange={(e) => updateActiveScreen((s) => ({ ...s, title: e.target.value }))}
                    className="w-full min-h-[40px] px-3 rounded-xl border border-[#d5ddd9] text-sm text-[#111b21]"
                  />
                </div>
                <label className="min-h-[40px] inline-flex items-center gap-2 text-xs text-[#111b21] cursor-pointer select-none px-1">
                  <input
                    type="checkbox"
                    checked={activeScreen.terminal}
                    onChange={(e) =>
                      updateActiveScreen((s) => ({
                        ...s,
                        terminal: e.target.checked,
                        success: e.target.checked,
                      }))
                    }
                    className="h-4 w-4 accent-[#008069]"
                  />
                  Terminal screen
                </label>
              </div>
            )}
          </div>

          {/* Component Palette */}
          <div className="bg-white rounded-2xl border border-[#e1e6e3] p-4 sm:p-5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-semibold text-[#54656f]">Add component</h2>
              {activeScreenImageCount > 0 && (
                <span className="text-[11px] font-mono text-[#667781] tabular-nums">
                  Images: {activeScreenImageCount}/3
                </span>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {PALETTE.map((item) => {
                const disabled = item.type === "Image" && activeScreenImageCount >= 3;
                return (
                  <button
                    key={item.type}
                    type="button"
                    disabled={disabled}
                    title={disabled ? "WhatsApp Flows supports up to 3 Image components per screen." : undefined}
                    onClick={() => addComponent(item.type)}
                    className="min-h-[34px] px-3 rounded-lg border border-[#dce2df] bg-white hover:border-[#008069] hover:text-[#006b57] text-xs font-medium text-[#111b21] inline-flex items-center gap-1 transition-colors whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <Plus className="h-3 w-3" />
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Components List & Inspector */}
          {activeScreen && (
            <div className="bg-white rounded-2xl border border-[#e1e6e3] divide-y divide-[#eff2f0]">
              <div className="px-4 sm:px-5 py-3 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-[#111b21]">
                  Screen layout ({activeScreen.components.length})
                </h2>
                <span className="text-xs text-[#667781]">SingleColumnLayout</span>
              </div>

              {activeScreen.components.map((cmp, idx) => {
                const isSelected = cmp.id === selectedComponentId;
                return (
                  <div
                    key={cmp.id}
                    className={`px-4 sm:px-5 py-3 transition-colors ${
                      isSelected ? "bg-[#f4fbf8]" : "hover:bg-[#fafbfb]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setSelectedComponentId(isSelected ? null : cmp.id)}
                        className="flex-1 min-w-0 text-left"
                      >
                        <p className="text-sm font-medium text-[#111b21] truncate">
                          {cmp.type === "Image"
                            ? cmp.altText || "Product image"
                            : cmp.label || cmp.text || cmp.type}
                        </p>
                        <p className="text-xs text-[#667781] font-mono truncate">
                          {cmp.type}
                          {cmp.type === "Image" && cmp.src?.includes("${data.")
                            ? ` · ${cmp.src}`
                            : ""}
                          {cmp.name ? ` · ${cmp.name}` : ""}
                          {cmp.required ? " · required" : ""}
                        </p>
                      </button>

                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => moveComponent(cmp.id, -1)}
                          aria-label="Move component up"
                          className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-[#54656f] hover:bg-[#edf0ee] disabled:opacity-30"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === activeScreen.components.length - 1}
                          onClick={() => moveComponent(cmp.id, 1)}
                          aria-label="Move component down"
                          className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-[#54656f] hover:bg-[#edf0ee] disabled:opacity-30"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteComponent(cmp.id)}
                          aria-label="Delete component"
                          className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-[#54656f] hover:bg-[#fef2f2] hover:text-[#b42318]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Inline inspector */}
                    {isSelected && selectedComponent && (
                      <div className="mt-3 pt-3 border-t border-[#dce6e1] space-y-3">
                        {selectedComponent.type === "Image" && (
                          <ImageComponentInspector
                            component={selectedComponent}
                            orderDataMap={orderDataMap}
                            onChange={(patch) => updateComponent(cmp.id, patch)}
                          />
                        )}

                        {"text" in selectedComponent &&
                          (selectedComponent.type === "TextHeading" ||
                            selectedComponent.type === "TextSubheading" ||
                            selectedComponent.type === "TextBody" ||
                            selectedComponent.type === "TextCaption") && (
                            <div className="space-y-2">
                              <textarea
                                rows={selectedComponent.type === "TextBody" ? 3 : 1}
                                value={selectedComponent.text ?? ""}
                                onChange={(e) => updateComponent(cmp.id, { text: e.target.value })}
                                aria-label="Component text"
                                className="w-full px-3 py-2 rounded-lg border border-[#d5ddd9] bg-white text-sm text-[#111b21]"
                              />
                              <div className="flex flex-wrap gap-1">
                                {ORDER_FLOW_FIELDS.filter((f) => !isImageFlowFieldKey(f.key))
                                  .slice(0, 6)
                                  .map((field) => (
                                    <button
                                      key={field.key}
                                      type="button"
                                      onClick={() => insertOrderToken(field.token)}
                                      className="px-2 py-0.5 rounded bg-[#f0f2f1] hover:bg-[#e7f6f2] hover:text-[#006b57] text-[10px] font-mono text-[#54656f] transition-colors"
                                    >
                                      +{field.key}
                                    </button>
                                  ))}
                              </div>
                              {selectedComponent.text?.includes("${data.") && (
                                <p className="text-[11px] text-[#006b57] whitespace-pre-line bg-[#f4fbf8] border border-[#dcebe5] rounded-lg px-2.5 py-1.5">
                                  {interpolateOrderFlowText(selectedComponent.text, orderDataMap)}
                                </p>
                              )}
                              {selectedComponent.text?.includes("${data.") &&
                                !/^\$\{data\.[a-zA-Z0-9_]+\}$/.test(
                                  selectedComponent.text.trim()
                                ) && (
                                  <p
                                    role="alert"
                                    className="text-[11px] text-[#b42318] bg-[#fef3f2] border border-[#fecdca] rounded-lg px-2.5 py-1.5 leading-snug"
                                  >
                                    Meta Flow JSON only allows one pure{" "}
                                    <code className="font-mono">{`\${data.key}`}</code> per text
                                    field. Use{" "}
                                    <code className="font-mono">order_heading</code>,{" "}
                                    <code className="font-mono">order_subheading</code>,{" "}
                                    <code className="font-mono">order_summary_text</code>, or{" "}
                                    <code className="font-mono">order_action_text</code> instead.
                                  </p>
                                )}
                            </div>
                          )}

                        {selectedComponent.type !== "Image" &&
                          selectedComponent.type !== "TextHeading" &&
                          selectedComponent.type !== "TextSubheading" &&
                          selectedComponent.type !== "TextBody" &&
                          selectedComponent.type !== "TextCaption" && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                              <div className="space-y-1">
                                <label className="text-xs text-[#54656f]">Label</label>
                                <input
                                  type="text"
                                  value={selectedComponent.label ?? ""}
                                  onChange={(e) => updateComponent(cmp.id, { label: e.target.value })}
                                  className="w-full min-h-[38px] px-3 rounded-lg border border-[#d5ddd9] bg-white text-sm text-[#111b21]"
                                />
                              </div>
                              {selectedComponent.type !== "Footer" && (
                                <div className="space-y-1">
                                  <label className="text-xs text-[#54656f]">Field name (JSON key)</label>
                                  <input
                                    type="text"
                                    value={selectedComponent.name ?? ""}
                                    onChange={(e) =>
                                      updateComponent(cmp.id, { name: sanitizeFieldName(e.target.value) })
                                    }
                                    className="w-full min-h-[38px] px-3 rounded-lg border border-[#d5ddd9] bg-white text-xs font-mono text-[#111b21]"
                                  />
                                </div>
                              )}
                            </div>
                          )}

                        {selectedComponent.type === "TextInput" && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div className="space-y-1">
                              <label className="text-xs text-[#54656f]">Input type</label>
                              <select
                                value={selectedComponent.inputType ?? "text"}
                                onChange={(e) =>
                                  updateComponent(cmp.id, {
                                    inputType: e.target.value as FlowComponentDraft["inputType"],
                                  })
                                }
                                className="w-full min-h-[38px] px-3 rounded-lg border border-[#d5ddd9] bg-white text-sm text-[#111b21]"
                              >
                                <option value="text">text</option>
                                <option value="number">number</option>
                                <option value="email">email</option>
                                <option value="phone">phone</option>
                                <option value="password">password</option>
                              </select>
                            </div>
                            <div className="space-y-1">
                              <label className="text-xs text-[#54656f]">Helper text</label>
                              <input
                                type="text"
                                value={selectedComponent.helperText ?? ""}
                                onChange={(e) => updateComponent(cmp.id, { helperText: e.target.value })}
                                className="w-full min-h-[38px] px-3 rounded-lg border border-[#d5ddd9] bg-white text-sm text-[#111b21]"
                              />
                            </div>
                          </div>
                        )}

                        {selectedComponent.type === "TextArea" && (
                          <div className="space-y-1">
                            <label className="text-xs text-[#54656f]">Helper text</label>
                            <input
                              type="text"
                              value={selectedComponent.helperText ?? ""}
                              onChange={(e) => updateComponent(cmp.id, { helperText: e.target.value })}
                              className="w-full min-h-[38px] px-3 rounded-lg border border-[#d5ddd9] bg-white text-sm text-[#111b21]"
                            />
                          </div>
                        )}

                        {(selectedComponent.type === "RadioButtonsGroup" ||
                          selectedComponent.type === "CheckboxGroup" ||
                          selectedComponent.type === "Dropdown") && (
                          <div className="space-y-2">
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-medium text-[#54656f]">Options</span>
                              <button
                                type="button"
                                onClick={() =>
                                  updateComponent(cmp.id, {
                                    options: [
                                      ...(selectedComponent.options ?? []),
                                      {
                                        id: `opt_${(selectedComponent.options?.length ?? 0) + 1}`,
                                        title: `Option ${(selectedComponent.options?.length ?? 0) + 1}`,
                                      },
                                    ],
                                  })
                                }
                                className="text-xs font-medium text-[#006b57] hover:underline"
                              >
                                + Add option
                              </button>
                            </div>
                            {(selectedComponent.options ?? []).map((opt, oIdx) => (
                              <div key={oIdx} className="grid grid-cols-[1fr_1fr_auto] gap-2">
                                <input
                                  type="text"
                                  value={opt.id}
                                  onChange={(e) => {
                                    const nextOpts = [...(selectedComponent.options ?? [])];
                                    nextOpts[oIdx] = { ...opt, id: sanitizeFieldName(e.target.value) };
                                    updateComponent(cmp.id, { options: nextOpts });
                                  }}
                                  placeholder="option_id"
                                  aria-label={`Option ${oIdx + 1} ID`}
                                  className="min-h-[36px] px-2.5 rounded-lg border border-[#d5ddd9] bg-white text-xs font-mono text-[#111b21]"
                                />
                                <input
                                  type="text"
                                  value={opt.title}
                                  onChange={(e) => {
                                    const nextOpts = [...(selectedComponent.options ?? [])];
                                    nextOpts[oIdx] = { ...opt, title: e.target.value };
                                    updateComponent(cmp.id, { options: nextOpts });
                                  }}
                                  placeholder="Title"
                                  aria-label={`Option ${oIdx + 1} title`}
                                  className="min-h-[36px] px-2.5 rounded-lg border border-[#d5ddd9] bg-white text-xs text-[#111b21]"
                                />
                                <button
                                  type="button"
                                  disabled={(selectedComponent.options?.length ?? 0) <= 1}
                                  onClick={() => {
                                    const nextOpts = (selectedComponent.options ?? []).filter(
                                      (_, i) => i !== oIdx
                                    );
                                    updateComponent(cmp.id, { options: nextOpts });
                                  }}
                                  aria-label={`Remove option ${oIdx + 1}`}
                                  className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-[#54656f] hover:text-[#b42318] disabled:opacity-30"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            ))}
                          </div>
                        )}

                        {selectedComponent.type === "Footer" && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div className="space-y-1">
                              <label className="text-xs text-[#54656f]">Click action</label>
                              <select
                                value={selectedComponent.footerAction ?? "complete"}
                                onChange={(e) =>
                                  updateComponent(cmp.id, {
                                    footerAction: e.target.value as "complete" | "navigate",
                                    nextScreenId:
                                      e.target.value === "navigate"
                                        ? selectedComponent.nextScreenId ?? screens[0]?.id
                                        : undefined,
                                  })
                                }
                                className="w-full min-h-[38px] px-3 rounded-lg border border-[#d5ddd9] bg-white text-sm text-[#111b21]"
                              >
                                <option value="complete">complete (submit flow)</option>
                                <option value="navigate">navigate (next screen)</option>
                              </select>
                            </div>
                            {selectedComponent.footerAction === "navigate" && (
                              <div className="space-y-1">
                                <label className="text-xs text-[#54656f]">Target screen</label>
                                <select
                                  value={selectedComponent.nextScreenId ?? ""}
                                  onChange={(e) =>
                                    updateComponent(cmp.id, { nextScreenId: e.target.value })
                                  }
                                  className="w-full min-h-[38px] px-3 rounded-lg border border-[#d5ddd9] bg-white text-xs font-mono text-[#111b21]"
                                >
                                  {screens.map((s) => (
                                    <option key={s.id} value={s.id}>
                                      {s.id}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            )}
                          </div>
                        )}

                        {selectedComponent.name !== undefined && selectedComponent.type !== "Footer" && (
                          <label className="inline-flex items-center gap-2 text-xs text-[#111b21] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={Boolean(selectedComponent.required)}
                              onChange={(e) => updateComponent(cmp.id, { required: e.target.checked })}
                              className="h-4 w-4 accent-[#008069]"
                            />
                            Required field
                          </label>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Panel: Live Preview / JSON / Meta Flows API */}
        <aside
          className={`w-full lg:w-[400px] xl:w-[430px] shrink-0 lg:border-l lg:border-[#e1e6e3] bg-white flex flex-col min-h-0 ${
            mobileView === "preview" || mobileView === "meta" ? "flex" : "hidden lg:flex"
          }`}
        >
          <div className="hidden lg:grid grid-cols-3 border-b border-[#e1e6e3] shrink-0">
            {(
              [
                { id: "preview", label: "Preview", icon: Smartphone },
                { id: "json", label: "Flow JSON", icon: Code2 },
                { id: "meta", label: "Meta API", icon: Upload },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const active = rightTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setRightTab(tab.id);
                    if (tab.id === "meta") void refreshMetaFlows();
                  }}
                  className={`min-h-[46px] flex items-center justify-center gap-1.5 text-xs font-medium border-b-2 transition-colors ${
                    active
                      ? "border-[#008069] text-[#006b57]"
                      : "border-transparent text-[#54656f] hover:text-[#111b21]"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex-1 overflow-y-auto p-4 sm:p-5">
            {(mobileView === "preview" && rightTab !== "json" && rightTab !== "meta") ||
            rightTab === "preview" ? (
              <div className="flex flex-col items-center">
                {/* Interactive WhatsApp Mobile Flow Sheet Preview */}
                <div className="w-full max-w-[330px] rounded-[28px] border-[6px] border-[#1f2c34] bg-[#f7f8f7] overflow-hidden shadow-[0_8px_24px_rgba(17,27,33,0.12)]">
                  <div className="h-12 px-4 bg-white border-b border-[#e1e6e3] flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-[#111b21] truncate">
                      {interpolateOrderFlowText(previewScreen?.title, orderDataMap) || "Flow preview"}
                    </span>
                    <span className="text-[11px] font-mono text-[#667781] shrink-0">
                      {previewScreen?.id}
                    </span>
                  </div>

                  {effectiveOrder && (
                    <div className="px-4 py-1.5 bg-[#e7f6f2] border-b border-[#cfe8e0] flex items-center justify-between gap-2 text-[10px] text-[#006b57]">
                      <span className="font-mono font-medium truncate">
                        trx_orders: #{effectiveOrder.order_number}
                      </span>
                      <span className="truncate">{effectiveOrder.customer_name}</span>
                    </div>
                  )}

                  <div className="p-4 space-y-3.5 min-h-[380px] max-h-[520px] overflow-y-auto bg-white">
                    {previewScreen?.components.map((cmp) => {
                      if (cmp.type === "Image") {
                        return (
                          <FlowPreviewImage
                            key={cmp.id}
                            component={cmp}
                            orderDataMap={orderDataMap}
                          />
                        );
                      }
                      if (cmp.type === "TextHeading") {
                        return (
                          <h3 key={cmp.id} className="text-lg font-bold text-[#111b21] leading-snug">
                            {interpolateOrderFlowText(cmp.text, orderDataMap)}
                          </h3>
                        );
                      }
                      if (cmp.type === "TextSubheading") {
                        return (
                          <h4 key={cmp.id} className="text-sm font-semibold text-[#111b21]">
                            {interpolateOrderFlowText(cmp.text, orderDataMap)}
                          </h4>
                        );
                      }
                      if (cmp.type === "TextBody") {
                        return (
                          <p key={cmp.id} className="text-sm text-[#3b4a54] leading-relaxed whitespace-pre-line">
                            {interpolateOrderFlowText(cmp.text, orderDataMap)}
                          </p>
                        );
                      }
                      if (cmp.type === "TextCaption") {
                        return (
                          <p key={cmp.id} className="text-xs text-[#667781] whitespace-pre-line">
                            {interpolateOrderFlowText(cmp.text, orderDataMap)}
                          </p>
                        );
                      }
                      if (cmp.type === "TextInput") {
                        const fieldKey = sanitizeFieldName(cmp.name || cmp.id);
                        return (
                          <div key={cmp.id} className="space-y-1">
                            <label className="block text-xs font-medium text-[#111b21]">
                              {cmp.label}
                              {cmp.required ? " *" : ""}
                            </label>
                            <input
                              type={cmp.inputType === "password" ? "password" : cmp.inputType === "email" ? "email" : cmp.inputType === "number" ? "number" : "text"}
                              value={String(previewValues[fieldKey] ?? "")}
                              onChange={(e) =>
                                setPreviewValues((prev) => ({ ...prev, [fieldKey]: e.target.value }))
                              }
                              className="w-full min-h-[40px] px-3 rounded-lg border border-[#ccd5d0] text-sm text-[#111b21]"
                            />
                            {cmp.helperText && (
                              <p className="text-[11px] text-[#667781]">{cmp.helperText}</p>
                            )}
                          </div>
                        );
                      }
                      if (cmp.type === "TextArea") {
                        const fieldKey = sanitizeFieldName(cmp.name || cmp.id);
                        return (
                          <div key={cmp.id} className="space-y-1">
                            <label className="block text-xs font-medium text-[#111b21]">
                              {cmp.label}
                              {cmp.required ? " *" : ""}
                            </label>
                            <textarea
                              rows={3}
                              value={String(previewValues[fieldKey] ?? "")}
                              onChange={(e) =>
                                setPreviewValues((prev) => ({ ...prev, [fieldKey]: e.target.value }))
                              }
                              className="w-full px-3 py-2 rounded-lg border border-[#ccd5d0] text-sm text-[#111b21]"
                            />
                            {cmp.helperText && (
                              <p className="text-[11px] text-[#667781]">{cmp.helperText}</p>
                            )}
                          </div>
                        );
                      }
                      if (cmp.type === "RadioButtonsGroup") {
                        const fieldKey = sanitizeFieldName(cmp.name || cmp.id);
                        return (
                          <fieldset key={cmp.id} className="space-y-1.5">
                            <legend className="text-xs font-medium text-[#111b21] mb-1">
                              {cmp.label}
                              {cmp.required ? " *" : ""}
                            </legend>
                            {(cmp.options ?? []).map((opt) => (
                              <label
                                key={opt.id}
                                className="flex items-center gap-2.5 px-3 py-2 rounded-lg border border-[#e1e6e3] text-sm text-[#111b21] cursor-pointer"
                              >
                                <input
                                  type="radio"
                                  name={`preview-${cmp.id}`}
                                  checked={previewValues[fieldKey] === opt.id}
                                  onChange={() =>
                                    setPreviewValues((prev) => ({ ...prev, [fieldKey]: opt.id }))
                                  }
                                  className="accent-[#008069]"
                                />
                                <span>{opt.title}</span>
                              </label>
                            ))}
                          </fieldset>
                        );
                      }
                      if (cmp.type === "CheckboxGroup") {
                        const fieldKey = sanitizeFieldName(cmp.name || cmp.id);
                        const current = Array.isArray(previewValues[fieldKey])
                          ? (previewValues[fieldKey] as string[])
                          : [];
                        return (
                          <fieldset key={cmp.id} className="space-y-1.5">
                            <legend className="text-xs font-medium text-[#111b21] mb-1">
                              {cmp.label}
                            </legend>
                            {(cmp.options ?? []).map((opt) => (
                              <label
                                key={opt.id}
                                className="flex items-center gap-2.5 px-3 py-2 rounded-lg border border-[#e1e6e3] text-sm text-[#111b21] cursor-pointer"
                              >
                                <input
                                  type="checkbox"
                                  checked={current.includes(opt.id)}
                                  onChange={(e) => {
                                    const next = e.target.checked
                                      ? [...current, opt.id]
                                      : current.filter((x) => x !== opt.id);
                                    setPreviewValues((prev) => ({ ...prev, [fieldKey]: next }));
                                  }}
                                  className="accent-[#008069]"
                                />
                                <span>{opt.title}</span>
                              </label>
                            ))}
                          </fieldset>
                        );
                      }
                      if (cmp.type === "Dropdown") {
                        const fieldKey = sanitizeFieldName(cmp.name || cmp.id);
                        return (
                          <div key={cmp.id} className="space-y-1">
                            <label className="block text-xs font-medium text-[#111b21]">
                              {cmp.label}
                            </label>
                            <select
                              value={String(previewValues[fieldKey] ?? "")}
                              onChange={(e) =>
                                setPreviewValues((prev) => ({ ...prev, [fieldKey]: e.target.value }))
                              }
                              className="w-full min-h-[40px] px-3 rounded-lg border border-[#ccd5d0] bg-white text-sm text-[#111b21]"
                            >
                              <option value="">Select...</option>
                              {(cmp.options ?? []).map((opt) => (
                                <option key={opt.id} value={opt.id}>
                                  {opt.title}
                                </option>
                              ))}
                            </select>
                          </div>
                        );
                      }
                      if (cmp.type === "DatePicker") {
                        const fieldKey = sanitizeFieldName(cmp.name || cmp.id);
                        return (
                          <div key={cmp.id} className="space-y-1">
                            <label className="block text-xs font-medium text-[#111b21]">
                              {cmp.label}
                            </label>
                            <input
                              type="date"
                              value={String(previewValues[fieldKey] ?? "")}
                              onChange={(e) =>
                                setPreviewValues((prev) => ({ ...prev, [fieldKey]: e.target.value }))
                              }
                              className="w-full min-h-[40px] px-3 rounded-lg border border-[#ccd5d0] text-sm text-[#111b21]"
                            />
                          </div>
                        );
                      }
                      if (cmp.type === "OptIn") {
                        const fieldKey = sanitizeFieldName(cmp.name || cmp.id);
                        return (
                          <label key={cmp.id} className="flex items-start gap-2 text-xs text-[#111b21] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={Boolean(previewValues[fieldKey])}
                              onChange={(e) =>
                                setPreviewValues((prev) => ({ ...prev, [fieldKey]: e.target.checked }))
                              }
                              className="mt-0.5 accent-[#008069]"
                            />
                            <span>{cmp.label}</span>
                          </label>
                        );
                      }
                      return (
                        <button
                          key={cmp.id}
                          type="button"
                          onClick={() => handlePreviewFooterClick(cmp)}
                          className="w-full min-h-[44px] rounded-full bg-[#008069] hover:bg-[#006b57] text-white text-sm font-semibold transition-colors"
                        >
                          {cmp.label || "Continue"}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {simulatedReply && (
                  <div className="mt-4 w-full max-w-[330px] rounded-xl bg-[#f4f6f5] border border-[#e1e6e3] p-3 space-y-1.5">
                    <p className="text-xs font-semibold text-[#006b57]">
                      Simulated nfm_reply JSON
                    </p>
                    <pre className="text-[11px] font-mono text-[#111b21] overflow-x-auto max-h-40">
                      {JSON.stringify(simulatedReply, null, 2)}
                    </pre>
                  </div>
                )}
              </div>
            ) : rightTab === "json" ? (
              <div className="space-y-3">
                <p className="text-xs text-[#54656f] leading-relaxed">
                  Official Meta WhatsApp Flow JSON ready for upload to Meta Flows Manager or the Graph API.
                </p>
                <pre className="p-3.5 rounded-xl bg-[#f4f6f5] border border-[#e1e6e3] text-[11px] font-mono text-[#111b21] overflow-x-auto max-h-[65dvh]">
                  {compiledJsonString}
                </pre>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="space-y-2">
                  <p className="text-xs text-[#54656f] leading-relaxed">
                    Create this Flow directly in your Meta WhatsApp Business Account via <code className="font-mono">wa-flows</code>.
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={creating}
                      onClick={() => void handleCreateOnMeta(false)}
                      className="min-h-[42px] px-3 rounded-xl border border-[#008069] text-[#006b57] hover:bg-[#e7f6f2] text-xs font-semibold disabled:opacity-50"
                    >
                      {creating ? "Saving..." : "Create Draft"}
                    </button>
                    <button
                      type="button"
                      disabled={creating}
                      onClick={() => void handleCreateOnMeta(true)}
                      className="min-h-[42px] px-3 rounded-xl bg-[#008069] hover:bg-[#006b57] text-white text-xs font-semibold disabled:opacity-50"
                    >
                      Create & Publish
                    </button>
                  </div>
                </div>

                {metaError && (
                  <p role="alert" className="text-xs text-[#b42318] bg-[#fef3f2] border border-[#fecdca] rounded-xl px-3 py-2.5">
                    {metaError}
                  </p>
                )}
                {metaNotice && (
                  <p role="status" className="text-xs text-[#065f46] bg-[#ecfdf5] border border-[#a7f3d0] rounded-xl px-3 py-2.5">
                    {metaNotice}
                  </p>
                )}

                {/* Direct send to selected trx_orders record */}
                <div className="pt-3 border-t border-[#e1e6e3] space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold text-[#111b21]">
                      Send Flow to <code className="font-mono">trx_orders</code>
                    </h3>
                    {effectiveOrder && (
                      <span className="text-[11px] font-mono text-[#006b57]">
                        #{effectiveOrder.order_number}
                      </span>
                    )}
                  </div>

                  {!effectiveOrder ? (
                    <p className="text-xs text-[#667781]">
                      Select an order from <code className="font-mono">Supabase trx_orders</code> in the Builder panel to send this Flow directly.
                    </p>
                  ) : (
                    <div className="rounded-xl bg-[#f7f8f7] border border-[#e5eae7] p-3 space-y-2.5">
                      <div className="text-xs text-[#54656f]">
                        To <span className="font-semibold text-[#111b21]">{effectiveOrder.customer_name}</span>{" "}
                        (<span className="font-mono">{effectiveOrder.customer_phone}</span>)
                      </div>
                      <input
                        type="text"
                        value={sendFlowId}
                        onChange={(e) => setSendFlowId(e.target.value)}
                        placeholder="Published Flow ID"
                        aria-label="Published Flow ID for order"
                        className="w-full min-h-[38px] px-3 rounded-lg border border-[#d5ddd9] bg-white text-xs font-mono text-[#111b21]"
                      />
                      <input
                        type="text"
                        maxLength={20}
                        value={sendFlowCta}
                        onChange={(e) => setSendFlowCta(e.target.value)}
                        placeholder="Button CTA (max 20 chars)"
                        aria-label="Flow CTA button text"
                        className="w-full min-h-[38px] px-3 rounded-lg border border-[#d5ddd9] bg-white text-xs text-[#111b21]"
                      />
                      {hasBoundImageKeys && (
                        <div className="space-y-1">
                          <label htmlFor="fb-img-fmt" className="text-[11px] text-[#54656f]">
                            Image payload format
                          </label>
                          <select
                            id="fb-img-fmt"
                            value={sendImageFormat}
                            onChange={(e) => setSendImageFormat(e.target.value as FlowImageFormat)}
                            className="w-full min-h-[36px] px-2.5 rounded-lg border border-[#d5ddd9] bg-white text-xs text-[#111b21]"
                          >
                            <option value="raw_base64">Raw Base64 (recommended)</option>
                            <option value="data_uri">Data URI (data:image/...;base64,...)</option>
                          </select>
                        </div>
                      )}
                      {referencedDataKeys.length > 0 && (
                        <p className="text-[10px] text-[#54656f] font-mono break-words">
                          Payload data: {referencedDataKeys.join(", ")}
                        </p>
                      )}
                      <button
                        type="button"
                        disabled={sendingToOrder || !sendFlowId.trim()}
                        onClick={() => void handleSendFlowToOrder()}
                        className="w-full min-h-[40px] rounded-lg bg-[#008069] hover:bg-[#006b57] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50 transition-colors"
                      >
                        <Send className="h-3.5 w-3.5" />
                        <span>
                          {sendingToOrder
                            ? "Sending..."
                            : `Send Flow to #${effectiveOrder.order_number}`}
                        </span>
                      </button>
                    </div>
                  )}
                </div>

                <div className="pt-3 border-t border-[#e1e6e3] space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-semibold text-[#111b21]">
                      Existing WABA Flows
                    </h3>
                    <button
                      type="button"
                      onClick={() => void refreshMetaFlows()}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#006b57] hover:underline"
                    >
                      <RefreshCw className={`h-3 w-3 ${metaLoading ? "animate-spin" : ""}`} />
                      Refresh
                    </button>
                  </div>

                  {metaFlows.length === 0 && !metaLoading ? (
                    <p className="text-xs text-[#667781]">
                      No Flows loaded yet. Ensure <code className="font-mono">WHATSAPP_BUSINESS_ACCOUNT_ID</code> is set in Supabase Secrets.
                    </p>
                  ) : (
                    <ul className="space-y-2">
                      {metaFlows.map((flow) => (
                        <li
                          key={flow.id}
                          className="rounded-xl border border-[#e1e6e3] p-3 space-y-2"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-sm font-medium text-[#111b21] truncate">{flow.name}</p>
                              <p className="text-[11px] font-mono text-[#54656f]">
                                {flow.id} · {flow.status}
                              </p>
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            {flow.status === "PUBLISHED" && (
                              <button
                                type="button"
                                onClick={() => setSendFlowId(flow.id)}
                                className="min-h-[34px] px-3 rounded-lg bg-[#008069] text-white text-xs font-medium inline-flex items-center gap-1 hover:bg-[#006b57]"
                              >
                                Select for Order
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => onUseFlowInComposer(flow.id)}
                              className="min-h-[34px] px-3 rounded-lg bg-[#e7f6f2] text-[#006b57] text-xs font-medium inline-flex items-center gap-1 hover:bg-[#d5efe8]"
                            >
                              <Send className="h-3 w-3" />
                              Use in Composer
                            </button>
                            {flow.status === "DRAFT" && (
                              <button
                                type="button"
                                disabled={publishingId === flow.id}
                                onClick={() => void handlePublishFlow(flow.id)}
                                className="min-h-[34px] px-3 rounded-lg border border-[#d5ddd9] text-[#111b21] text-xs font-medium inline-flex items-center gap-1 hover:bg-[#f0f2f1] disabled:opacity-50"
                              >
                                <ExternalLink className="h-3 w-3" />
                                {publishingId === flow.id ? "Publishing..." : "Publish"}
                              </button>
                            )}
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                {/* Inline JSON view on mobile when in JSON & Meta tab */}
                <div className="lg:hidden pt-3 border-t border-[#e1e6e3] space-y-2">
                  <h3 className="text-xs font-semibold text-[#111b21]">Generated Flow JSON</h3>
                  <pre className="p-3 rounded-xl bg-[#f4f6f5] border border-[#e1e6e3] text-[11px] font-mono text-[#111b21] overflow-x-auto max-h-60">
                    {compiledJsonString}
                  </pre>
                </div>
              </div>
            )}
          </div>
        </aside>
      </div>
    </section>
  );
}
