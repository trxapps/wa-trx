import {
  ChevronDown,
  ChevronUp,
  Plus,
  RefreshCw,
  Send,
  Trash2,
  X,
} from "lucide-react";
import { useMemo, useState } from "react";
import { createClientRequestId } from "../../lib/format";
import { ApiError } from "../../services/api";
import {
  sendFlowMessage,
  sendListMessage,
  sendReplyButtonsMessage,
  sendTextMessage,
} from "../../services/whatsapp";
import type {
  ComposerMode,
  ListSectionDraft,
  ReplyButtonDraft,
} from "../../types/whatsapp";

interface MessageComposerProps {
  token: string;
  initialRecipient?: string;
  initialMode?: ComposerMode;
  initialFlowId?: string;
  onUnauthorized: () => void;
  onClose?: () => void;
  onSent: (conversationId: string) => void;
  isSheet?: boolean;
}

const MODE_OPTIONS: Array<{ id: ComposerMode; label: string }> = [
  { id: "text", label: "Text" },
  { id: "button", label: "Buttons" },
  { id: "list", label: "List" },
  { id: "flow", label: "Flow" },
];

export function MessageComposer({
  token,
  initialRecipient = "",
  initialMode = "text",
  initialFlowId = "",
  onUnauthorized,
  onClose,
  onSent,
  isSheet = false,
}: MessageComposerProps) {
  const [mode, setMode] = useState<ComposerMode>(initialMode);
  const [recipient, setRecipient] = useState(initialRecipient);
  const [header, setHeader] = useState("");
  const [body, setBody] = useState("");
  const [footer, setFooter] = useState("");
  const [previewUrl, setPreviewUrl] = useState(false);

  // Reply buttons state (max 3)
  const [buttons, setButtons] = useState<ReplyButtonDraft[]>([
    { id: "confirm", title: "Confirm" },
    { id: "reschedule", title: "Reschedule" },
  ]);

  // List state (max 10 sections, max 10 total rows)
  const [listButtonText, setListButtonText] = useState("Choose option");
  const [sections, setSections] = useState<ListSectionDraft[]>([
    {
      title: "Available Options",
      rows: [
        { id: "opt_1", title: "Option 1", description: "" },
        { id: "opt_2", title: "Option 2", description: "" },
      ],
    },
  ]);

  // WhatsApp Flow state
  const [flowId, setFlowId] = useState(initialFlowId);
  const [flowCta, setFlowCta] = useState("Open form");
  const [flowToken, setFlowToken] = useState("");
  const [flowAction, setFlowAction] = useState<"navigate" | "data_exchange">("navigate");
  const [flowMode, setFlowMode] = useState<"published" | "draft">("published");
  const [flowScreen, setFlowScreen] = useState("");
  const [flowDataJson, setFlowDataJson] = useState("");

  const [showPayload, setShowPayload] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successNote, setSuccessNote] = useState<string | null>(null);

  const totalListRows = useMemo(
    () => sections.reduce((sum, s) => sum + s.rows.length, 0),
    [sections]
  );

  const previewPayload = useMemo(() => {
    const cleanTo = recipient.replace(/\D/g, "") || "<RECIPIENT_PHONE>";
    if (mode === "text") {
      return {
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: cleanTo,
        type: "text",
        text: { preview_url: previewUrl, body: body || "<MESSAGE_BODY>" },
      };
    }

    if (mode === "button") {
      const interactive: Record<string, unknown> = {
        type: "button",
        body: { text: body || "<MESSAGE_BODY>" },
        action: {
          buttons: buttons.map((b) => ({
            type: "reply",
            reply: { id: b.id, title: b.title },
          })),
        },
      };
      if (header.trim()) interactive.header = { type: "text", text: header.trim() };
      if (footer.trim()) interactive.footer = { text: footer.trim() };
      return { messaging_product: "whatsapp", recipient_type: "individual", to: cleanTo, type: "interactive", interactive };
    }

    if (mode === "list") {
      const interactive: Record<string, unknown> = {
        type: "list",
        body: { text: body || "<MESSAGE_BODY>" },
        action: {
          button: listButtonText,
          sections: sections.map((sec) => ({
            ...(sec.title.trim() ? { title: sec.title.trim() } : {}),
            rows: sec.rows.map((r) => ({
              id: r.id,
              title: r.title,
              ...(r.description.trim() ? { description: r.description.trim() } : {}),
            })),
          })),
        },
      };
      if (header.trim()) interactive.header = { type: "text", text: header.trim() };
      if (footer.trim()) interactive.footer = { text: footer.trim() };
      return { messaging_product: "whatsapp", recipient_type: "individual", to: cleanTo, type: "interactive", interactive };
    }

    const parameters: Record<string, unknown> = {
      flow_message_version: "3",
      flow_token: flowToken.trim() || "<AUTO_UUID>",
      flow_id: flowId.trim() || "<PUBLISHED_FLOW_ID>",
      flow_cta: flowCta.trim() || "Open form",
      flow_action: flowAction,
      mode: flowMode,
    };
    if (flowAction === "navigate" && (flowScreen.trim() || flowDataJson.trim())) {
      const payload: Record<string, unknown> = {};
      if (flowScreen.trim()) payload.screen = flowScreen.trim();
      if (flowDataJson.trim()) payload.data = flowDataJson.trim();
      parameters.flow_action_payload = payload;
    }

    const interactive: Record<string, unknown> = {
      type: "flow",
      body: { text: body || "<FLOW_BODY>" },
      action: { name: "flow", parameters },
    };
    if (header.trim()) interactive.header = { type: "text", text: header.trim() };
    if (footer.trim()) interactive.footer = { text: footer.trim() };
    return { messaging_product: "whatsapp", recipient_type: "individual", to: cleanTo, type: "interactive", interactive };
  }, [
    mode,
    recipient,
    body,
    header,
    footer,
    previewUrl,
    buttons,
    listButtonText,
    sections,
    flowId,
    flowCta,
    flowToken,
    flowAction,
    flowMode,
    flowScreen,
    flowDataJson,
  ]);

  const bodyLimit = mode === "button" || mode === "flow" ? 1024 : 4096;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccessNote(null);

    const digits = recipient.replace(/\D/g, "");
    if (digits.length < 7 || digits.length > 15) {
      setError("Enter a valid phone number in international format (7 to 15 digits).");
      return;
    }
    if (!body.trim()) {
      setError("Message body is required.");
      return;
    }
    if (body.trim().length > bodyLimit) {
      setError(`Message body exceeds ${bodyLimit.toLocaleString()} characters.`);
      return;
    }

    const clientRequestId = createClientRequestId();
    setSending(true);

    try {
      let response;
      if (mode === "text") {
        response = await sendTextMessage(
          token,
          { to: digits, body: body.trim(), preview_url: previewUrl, client_request_id: clientRequestId },
          onUnauthorized
        );
      } else if (mode === "button") {
        if (buttons.length < 1 || buttons.length > 3) {
          setError("Include between 1 and 3 reply buttons.");
          setSending(false);
          return;
        }
        response = await sendReplyButtonsMessage(
          token,
          {
            to: digits,
            header: header.trim() || undefined,
            body: body.trim(),
            footer: footer.trim() || undefined,
            buttons,
            client_request_id: clientRequestId,
          },
          onUnauthorized
        );
      } else if (mode === "list") {
        if (!listButtonText.trim() || listButtonText.trim().length > 20) {
          setError("List button text is required (max 20 characters).");
          setSending(false);
          return;
        }
        if (totalListRows > 10) {
          setError("List messages support at most 10 rows across all sections.");
          setSending(false);
          return;
        }
        response = await sendListMessage(
          token,
          {
            to: digits,
            header: header.trim() || undefined,
            body: body.trim(),
            footer: footer.trim() || undefined,
            button_text: listButtonText.trim(),
            sections,
            client_request_id: clientRequestId,
          },
          onUnauthorized
        );
      } else {
        if (!flowId.trim()) {
          setError("Enter a published WhatsApp Flow ID.");
          setSending(false);
          return;
        }
        if (!flowCta.trim() || flowCta.trim().length > 20) {
          setError("Flow CTA text is required (max 20 characters).");
          setSending(false);
          return;
        }
        let parsedData: Record<string, unknown> | undefined;
        if (flowAction === "navigate" && flowDataJson.trim()) {
          try {
            const candidate = JSON.parse(flowDataJson);
            if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) {
              setError("Initial Flow data must be a JSON object.");
              setSending(false);
              return;
            }
            parsedData = candidate as Record<string, unknown>;
          } catch {
            setError("Initial Flow data is not valid JSON.");
            setSending(false);
            return;
          }
        }
        response = await sendFlowMessage(
          token,
          {
            to: digits,
            header: header.trim() || undefined,
            body: body.trim(),
            footer: footer.trim() || undefined,
            flow_id: flowId.trim(),
            flow_cta: flowCta.trim(),
            flow_token: flowToken.trim() || undefined,
            flow_action: flowAction,
            mode: flowMode,
            screen: flowScreen.trim() || undefined,
            data: parsedData,
            client_request_id: clientRequestId,
          },
          onUnauthorized
        );
      }

      setSuccessNote("Accepted by WhatsApp Cloud API. Delivery updates arrive via webhook.");
      setBody("");
      if (response.conversation_id) {
        onSent(response.conversation_id);
      }
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError("Could not send message.");
      }
    } finally {
      setSending(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className={`flex flex-col bg-white ${
        isSheet ? "max-h-[88dvh] rounded-t-3xl lg:rounded-2xl lg:max-h-[85vh]" : "h-full"
      }`}
    >
      {/* Header */}
      <div className="shrink-0 flex items-center justify-between gap-4 px-5 py-4 border-b border-[#e1e6e3]">
        <div>
          <h2 className="text-base font-semibold text-[#111b21] font-[var(--font-display)]">
            Compose message
          </h2>
          <p className="text-xs text-[#54656f]">
            Official WhatsApp Cloud API payloads
          </p>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close composer"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full text-[#54656f] hover:bg-[#f0f2f1] hover:text-[#111b21] transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        )}
      </div>

      {/* Scrollable form body */}
      <div className="flex-1 overflow-y-auto px-5 py-5 space-y-5">
        {/* Segmented message mode tabs */}
        <div
          role="tablist"
          aria-label="Message type"
          className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-[#f0f2f1]"
        >
          {MODE_OPTIONS.map((opt) => {
            const active = mode === opt.id;
            return (
              <button
                key={opt.id}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => {
                  setMode(opt.id);
                  setError(null);
                  setSuccessNote(null);
                }}
                className={`min-h-[40px] px-2 text-xs sm:text-sm font-medium rounded-lg whitespace-nowrap transition-colors ${
                  active
                    ? "bg-white text-[#006b57] shadow-[0_1px_2px_rgba(17,27,33,0.08)]"
                    : "text-[#54656f] hover:text-[#111b21]"
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        {/* Recipient */}
        <div className="space-y-1.5">
          <label htmlFor="composer-recipient" className="block text-sm font-medium text-[#111b21]">
            Recipient phone number
          </label>
          <input
            id="composer-recipient"
            type="tel"
            inputMode="tel"
            value={recipient}
            onChange={(e) => setRecipient(e.target.value)}
            placeholder="15551234567 (country code + number)"
            className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#d5ddd9] bg-white text-sm font-mono tabular-nums text-[#111b21] placeholder:text-[#7c8a92] focus:border-[#008069]"
            required
          />
        </div>

        {/* Optional header & footer for interactive / flow messages */}
        {mode !== "text" && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="composer-header" className="font-medium text-[#111b21]">
                  Header (optional)
                </label>
                <span className="text-[#54656f] tabular-nums">{header.length}/60</span>
              </div>
              <input
                id="composer-header"
                type="text"
                maxLength={60}
                value={header}
                onChange={(e) => setHeader(e.target.value)}
                placeholder="Short title"
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#d5ddd9] text-sm text-[#111b21] placeholder:text-[#7c8a92]"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="composer-footer" className="font-medium text-[#111b21]">
                  Footer (optional)
                </label>
                <span className="text-[#54656f] tabular-nums">{footer.length}/60</span>
              </div>
              <input
                id="composer-footer"
                type="text"
                maxLength={60}
                value={footer}
                onChange={(e) => setFooter(e.target.value)}
                placeholder="Muted note"
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#d5ddd9] text-sm text-[#111b21] placeholder:text-[#7c8a92]"
              />
            </div>
          </div>
        )}

        {/* Body */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <label htmlFor="composer-body" className="text-sm font-medium text-[#111b21]">
              Message body
            </label>
            <span className="text-[#54656f] tabular-nums">
              {body.length}/{bodyLimit}
            </span>
          </div>
          <textarea
            id="composer-body"
            rows={4}
            maxLength={bodyLimit}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder={
              mode === "flow"
                ? "Tap below to complete your request."
                : "Write your WhatsApp message..."
            }
            className="w-full px-3.5 py-2.5 rounded-xl border border-[#d5ddd9] text-sm leading-relaxed text-[#111b21] placeholder:text-[#7c8a92] resize-y"
            required
          />
          {mode === "text" && (
            <label className="inline-flex items-center gap-2 pt-1 text-xs text-[#54656f] select-none cursor-pointer">
              <input
                type="checkbox"
                checked={previewUrl}
                onChange={(e) => setPreviewUrl(e.target.checked)}
                className="h-4 w-4 rounded border-[#b8c4be] accent-[#008069]"
              />
              Enable URL link preview
            </label>
          )}
        </div>

        {/* Reply Buttons Configuration */}
        {mode === "button" && (
          <div className="space-y-3 pt-1">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-[#111b21]">
                Reply buttons <span className="text-[#54656f] font-normal">({buttons.length}/3)</span>
              </span>
              <button
                type="button"
                disabled={buttons.length >= 3}
                onClick={() =>
                  setButtons((prev) => [
                    ...prev,
                    { id: `btn_${prev.length + 1}`, title: "" },
                  ])
                }
                className="inline-flex items-center gap-1 min-h-[36px] px-3 rounded-lg text-xs font-medium text-[#006b57] hover:bg-[#e7f6f2] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              >
                <Plus className="h-3.5 w-3.5" />
                Add button
              </button>
            </div>
            <div className="space-y-2.5">
              {buttons.map((btn, idx) => (
                <div key={idx} className="grid grid-cols-[1fr_1fr_auto] gap-2 items-center">
                  <input
                    type="text"
                    maxLength={256}
                    value={btn.id}
                    onChange={(e) =>
                      setButtons((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, id: e.target.value } : item))
                      )
                    }
                    placeholder={`Button ${idx + 1} ID`}
                    aria-label={`Button ${idx + 1} ID`}
                    className="min-h-[42px] px-3 rounded-lg border border-[#d5ddd9] text-xs font-mono text-[#111b21]"
                    required
                  />
                  <input
                    type="text"
                    maxLength={20}
                    value={btn.title}
                    onChange={(e) =>
                      setButtons((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, title: e.target.value } : item))
                      )
                    }
                    placeholder="Title (max 20)"
                    aria-label={`Button ${idx + 1} title`}
                    className="min-h-[42px] px-3 rounded-lg border border-[#d5ddd9] text-sm text-[#111b21]"
                    required
                  />
                  <button
                    type="button"
                    disabled={buttons.length <= 1}
                    onClick={() => setButtons((prev) => prev.filter((_, i) => i !== idx))}
                    aria-label={`Remove button ${idx + 1}`}
                    className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-lg text-[#54656f] hover:bg-[#fef2f2] hover:text-[#b42318] disabled:opacity-30 transition-colors"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* List Message Configuration */}
        {mode === "list" && (
          <div className="space-y-4 pt-1">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="list-btn-text" className="text-sm font-medium text-[#111b21]">
                  List button label
                </label>
                <span className="text-[#54656f] tabular-nums">{listButtonText.length}/20</span>
              </div>
              <input
                id="list-btn-text"
                type="text"
                maxLength={20}
                value={listButtonText}
                onChange={(e) => setListButtonText(e.target.value)}
                placeholder="Choose option"
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#d5ddd9] text-sm text-[#111b21]"
                required
              />
            </div>

            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-[#111b21]">
                Sections & rows{" "}
                <span className="text-[#54656f] font-normal tabular-nums">({totalListRows}/10 rows)</span>
              </span>
              <button
                type="button"
                disabled={sections.length >= 10 || totalListRows >= 10}
                onClick={() =>
                  setSections((prev) => [
                    ...prev,
                    {
                      title: `Section ${prev.length + 1}`,
                      rows: [{ id: `row_${Date.now().toString(36)}`, title: "", description: "" }],
                    },
                  ])
                }
                className="inline-flex items-center gap-1 min-h-[36px] px-3 rounded-lg text-xs font-medium text-[#006b57] hover:bg-[#e7f6f2] disabled:opacity-40 transition-colors"
              >
                <Plus className="h-3.5 w-3.5" />
                Add section
              </button>
            </div>

            <div className="space-y-4">
              {sections.map((sec, sIdx) => (
                <div key={sIdx} className="space-y-2.5 pb-4 border-b border-[#e8ecea] last:border-b-0">
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      maxLength={24}
                      value={sec.title}
                      onChange={(e) =>
                        setSections((prev) =>
                          prev.map((item, i) => (i === sIdx ? { ...item, title: e.target.value } : item))
                        )
                      }
                      placeholder={`Section ${sIdx + 1} title (max 24)`}
                      aria-label={`Section ${sIdx + 1} title`}
                      className="flex-1 min-h-[40px] px-3 rounded-lg border border-[#d5ddd9] text-sm font-medium text-[#111b21]"
                    />
                    <button
                      type="button"
                      disabled={sections.length <= 1}
                      onClick={() => setSections((prev) => prev.filter((_, i) => i !== sIdx))}
                      aria-label={`Remove section ${sIdx + 1}`}
                      className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-[#54656f] hover:bg-[#fef2f2] hover:text-[#b42318] disabled:opacity-30"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>

                  {sec.rows.map((row, rIdx) => (
                    <div key={rIdx} className="pl-2 space-y-1.5">
                      <div className="grid grid-cols-[1fr_1fr_auto] gap-2">
                        <input
                          type="text"
                          maxLength={200}
                          value={row.id}
                          onChange={(e) =>
                            setSections((prev) =>
                              prev.map((s, si) =>
                                si === sIdx
                                  ? {
                                      ...s,
                                      rows: s.rows.map((r, ri) =>
                                        ri === rIdx ? { ...r, id: e.target.value } : r
                                      ),
                                    }
                                  : s
                              )
                            )
                          }
                          placeholder="Row ID"
                          aria-label={`Section ${sIdx + 1} row ${rIdx + 1} ID`}
                          className="min-h-[40px] px-3 rounded-lg border border-[#d5ddd9] text-xs font-mono text-[#111b21]"
                          required
                        />
                        <input
                          type="text"
                          maxLength={24}
                          value={row.title}
                          onChange={(e) =>
                            setSections((prev) =>
                              prev.map((s, si) =>
                                si === sIdx
                                  ? {
                                      ...s,
                                      rows: s.rows.map((r, ri) =>
                                        ri === rIdx ? { ...r, title: e.target.value } : r
                                      ),
                                    }
                                  : s
                              )
                            )
                          }
                          placeholder="Title (max 24)"
                          aria-label={`Section ${sIdx + 1} row ${rIdx + 1} title`}
                          className="min-h-[40px] px-3 rounded-lg border border-[#d5ddd9] text-sm text-[#111b21]"
                          required
                        />
                        <button
                          type="button"
                          disabled={sec.rows.length <= 1}
                          onClick={() =>
                            setSections((prev) =>
                              prev.map((s, si) =>
                                si === sIdx
                                  ? { ...s, rows: s.rows.filter((_, ri) => ri !== rIdx) }
                                  : s
                              )
                            )
                          }
                          aria-label={`Remove row ${rIdx + 1}`}
                          className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-[#54656f] hover:bg-[#fef2f2] hover:text-[#b42318] disabled:opacity-30"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <input
                        type="text"
                        maxLength={72}
                        value={row.description}
                        onChange={(e) =>
                          setSections((prev) =>
                            prev.map((s, si) =>
                              si === sIdx
                                ? {
                                    ...s,
                                    rows: s.rows.map((r, ri) =>
                                      ri === rIdx ? { ...r, description: e.target.value } : r
                                    ),
                                  }
                                : s
                            )
                          )
                        }
                        placeholder="Optional description (max 72)"
                        aria-label={`Section ${sIdx + 1} row ${rIdx + 1} description`}
                        className="w-full min-h-[38px] px-3 rounded-lg border border-[#e3e7e5] bg-[#fafbfb] text-xs text-[#111b21]"
                      />
                    </div>
                  ))}

                  <button
                    type="button"
                    disabled={totalListRows >= 10}
                    onClick={() =>
                      setSections((prev) =>
                        prev.map((s, si) =>
                          si === sIdx
                            ? {
                                ...s,
                                rows: [
                                  ...s.rows,
                                  { id: `row_${sIdx + 1}_${s.rows.length + 1}`, title: "", description: "" },
                                ],
                              }
                            : s
                        )
                      )
                    }
                    className="ml-2 inline-flex items-center gap-1 text-xs font-medium text-[#006b57] hover:underline disabled:opacity-40"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add row
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* WhatsApp Flow Configuration */}
        {mode === "flow" && (
          <div className="space-y-4 pt-1">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label htmlFor="flow-id" className="block text-sm font-medium text-[#111b21]">
                  Flow ID
                </label>
                <input
                  id="flow-id"
                  type="text"
                  value={flowId}
                  onChange={(e) => setFlowId(e.target.value)}
                  placeholder="Published Meta Flow ID"
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#d5ddd9] text-sm font-mono text-[#111b21]"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <label htmlFor="flow-cta" className="text-sm font-medium text-[#111b21]">
                    CTA button text
                  </label>
                  <span className="text-[#54656f] tabular-nums">{flowCta.length}/20</span>
                </div>
                <input
                  id="flow-cta"
                  type="text"
                  maxLength={20}
                  value={flowCta}
                  onChange={(e) => setFlowCta(e.target.value)}
                  placeholder="Open form"
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#d5ddd9] text-sm text-[#111b21]"
                  required
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="flow-token" className="block text-sm font-medium text-[#111b21]">
                Flow token (optional)
              </label>
              <div className="flex gap-2">
                <input
                  id="flow-token"
                  type="text"
                  value={flowToken}
                  onChange={(e) => setFlowToken(e.target.value)}
                  placeholder="Auto-generated if left blank"
                  className="flex-1 min-h-[44px] px-3.5 rounded-xl border border-[#d5ddd9] text-xs font-mono text-[#111b21]"
                />
                <button
                  type="button"
                  onClick={() => setFlowToken(createClientRequestId())}
                  aria-label="Generate random flow token"
                  className="min-h-[44px] px-3.5 rounded-xl border border-[#d5ddd9] text-xs font-medium text-[#111b21] hover:bg-[#f0f2f1] inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Generate
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label htmlFor="flow-action" className="block text-sm font-medium text-[#111b21]">
                  Flow action
                </label>
                <select
                  id="flow-action"
                  value={flowAction}
                  onChange={(e) => setFlowAction(e.target.value as "navigate" | "data_exchange")}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-[#d5ddd9] bg-white text-sm text-[#111b21]"
                >
                  <option value="navigate">navigate (no data endpoint needed)</option>
                  <option value="data_exchange">data_exchange</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="flow-mode" className="block text-sm font-medium text-[#111b21]">
                  Flow mode
                </label>
                <select
                  id="flow-mode"
                  value={flowMode}
                  onChange={(e) => setFlowMode(e.target.value as "published" | "draft")}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-[#d5ddd9] bg-white text-sm text-[#111b21]"
                >
                  <option value="published">published</option>
                  <option value="draft">draft (testing only)</option>
                </select>
              </div>
            </div>

            {flowAction === "navigate" && (
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <label htmlFor="flow-screen" className="block text-sm font-medium text-[#111b21]">
                    Initial screen ID (optional)
                  </label>
                  <input
                    id="flow-screen"
                    type="text"
                    value={flowScreen}
                    onChange={(e) => setFlowScreen(e.target.value)}
                    placeholder="e.g. WELCOME_SCREEN"
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#d5ddd9] text-sm font-mono text-[#111b21]"
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="flow-data" className="block text-sm font-medium text-[#111b21]">
                    Initial screen data JSON (optional)
                  </label>
                  <textarea
                    id="flow-data"
                    rows={3}
                    value={flowDataJson}
                    onChange={(e) => setFlowDataJson(e.target.value)}
                    placeholder='{"customer_name": "Alex"}'
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#d5ddd9] text-xs font-mono text-[#111b21]"
                  />
                </div>
              </div>
            )}
          </div>
        )}

        {/* Collapsible official payload preview */}
        <div className="pt-2 border-t border-[#e8ecea]">
          <button
            type="button"
            onClick={() => setShowPayload((prev) => !prev)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#54656f] hover:text-[#111b21] min-h-[36px]"
          >
            {showPayload ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            {showPayload ? "Hide Cloud API JSON payload" : "Preview Cloud API JSON payload"}
          </button>
          {showPayload && (
            <pre className="mt-2 p-3 rounded-xl bg-[#f4f6f5] border border-[#e1e6e3] text-[11px] font-mono text-[#111b21] overflow-x-auto max-h-56">
              {JSON.stringify(previewPayload, null, 2)}
            </pre>
          )}
        </div>

        {error && (
          <p role="alert" className="text-sm text-[#b42318] bg-[#fef3f2] border border-[#fecdca] rounded-xl px-3.5 py-2.5">
            {error}
          </p>
        )}
        {successNote && (
          <p role="status" className="text-sm text-[#065f46] bg-[#ecfdf5] border border-[#a7f3d0] rounded-xl px-3.5 py-2.5">
            {successNote}
          </p>
        )}
      </div>

      {/* Footer action */}
      <div className="shrink-0 px-5 py-3.5 border-t border-[#e1e6e3] bg-[#fafbfb] pb-safe flex items-center justify-end gap-3 rounded-b-none lg:rounded-b-2xl">
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-4 rounded-xl text-sm font-medium text-[#54656f] hover:bg-[#edf0ee] hover:text-[#111b21] transition-colors"
          >
            Cancel
          </button>
        )}
        <button
          type="submit"
          disabled={sending}
          className="min-h-[44px] px-5 rounded-xl bg-[#008069] hover:bg-[#006b57] text-white text-sm font-medium inline-flex items-center gap-2 disabled:opacity-50 transition-colors whitespace-nowrap"
        >
          <Send className="h-4 w-4" />
          <span>{sending ? "Sending..." : "Send message"}</span>
        </button>
      </div>
    </form>
  );
}
