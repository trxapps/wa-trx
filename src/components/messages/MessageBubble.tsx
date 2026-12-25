import { ChevronDown, ChevronUp, ListFilter, Workflow } from "lucide-react";
import { useState } from "react";
import { formatTimeShort, getStatusLabel } from "../../lib/format";
import type { MessageItem } from "../../types/whatsapp";
import { MessageStatusIcon } from "../ui/MessageStatusIcon";
import { WhatsAppImage } from "./WhatsAppImage";

interface MessageBubbleProps {
  message: MessageItem;
  token: string;
  onUnauthorized?: () => void;
}

export function MessageBubble({ message, token, onUnauthorized }: MessageBubbleProps) {
  const [expanded, setExpanded] = useState(false);
  const isOut = message.direction === "outbound";
  const content = message.message_content ?? {};

  const imageMediaId =
    typeof content.media_id === "string"
      ? content.media_id
      : typeof (content.image as Record<string, unknown> | undefined)?.id === "string"
      ? ((content.image as Record<string, unknown>).id as string)
      : null;

  const imageDirectUrl =
    typeof content.image_url === "string"
      ? content.image_url
      : typeof (content.image as Record<string, unknown> | undefined)?.link === "string"
      ? ((content.image as Record<string, unknown>).link as string)
      : null;

  const imageCaption =
    typeof content.caption === "string"
      ? content.caption
      : typeof (content.image as Record<string, unknown> | undefined)?.caption === "string"
      ? ((content.image as Record<string, unknown>).caption as string)
      : "";

  const isSticker = Boolean(content.is_sticker);

  const headerText =
    typeof (content.header as Record<string, unknown> | undefined)?.text === "string"
      ? ((content.header as Record<string, unknown>).text as string)
      : null;

  const footerText =
    typeof (content.footer as Record<string, unknown> | undefined)?.text === "string"
      ? ((content.footer as Record<string, unknown>).text as string)
      : null;

  const bodyText =
    typeof content.body === "string"
      ? content.body
      : typeof (content.body as Record<string, unknown> | undefined)?.text === "string"
      ? ((content.body as Record<string, unknown>).text as string)
      : "";

  const action = (content.action as Record<string, unknown> | undefined) ?? {};
  const replyButtons = Array.isArray(action.buttons)
    ? (action.buttons as Array<{ reply?: { id?: string; title?: string } }>)
    : [];
  const listSections = Array.isArray(action.sections)
    ? (action.sections as Array<{
        title?: string;
        rows?: Array<{ id?: string; title?: string; description?: string }>;
      }>)
    : [];
  const flowParams = (action.parameters as Record<string, unknown> | undefined) ?? null;

  const bubbleBase = isOut
    ? "bg-[#d9fdd3] text-[#111b21] rounded-2xl rounded-tr-xs"
    : "bg-white text-[#111b21] rounded-2xl rounded-tl-xs border border-[#e3e7e5]";

  return (
    <div className={`flex flex-col ${isOut ? "items-end" : "items-start"}`}>
      <div className={`max-w-[88%] sm:max-w-[72%] lg:max-w-[62%] px-3.5 py-2.5 shadow-[0_1px_1px_rgba(17,27,33,0.06)] ${bubbleBase}`}>
        {/* Context header for interactive/flow replies */}
        {!isOut && message.message_type === "button_reply" && (
          <p className="text-[11px] font-medium text-[#006b57] mb-1">
            Button reply
            {message.interactive_response?.id ? (
              <span className="font-mono text-[#54656f]"> · {message.interactive_response.id}</span>
            ) : null}
          </p>
        )}

        {!isOut && message.message_type === "list_reply" && (
          <p className="text-[11px] font-medium text-[#006b57] mb-1">
            List selection
            {message.interactive_response?.id ? (
              <span className="font-mono text-[#54656f]"> · {message.interactive_response.id}</span>
            ) : null}
          </p>
        )}

        {headerText && (
          <p className="text-[13px] font-semibold text-[#111b21] mb-1 leading-snug">
            {headerText}
          </p>
        )}

        {message.message_type === "flow_response" && message.flow_response ? (
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#006b57]">
              <Workflow className="h-3.5 w-3.5 shrink-0" />
              <span>Flow response received</span>
            </div>
            {message.flow_response.flow_token && (
              <p className="text-[11px] text-[#54656f] font-mono break-all">
                Token: {message.flow_response.flow_token}
              </p>
            )}
            <div className="divide-y divide-[#e6ebe8] border-t border-b border-[#e6ebe8] py-1">
              {Object.entries(message.flow_response.response_json ?? {})
                .filter(([key]) => key !== "flow_token")
                .map(([key, value]) => (
                  <div key={key} className="py-1.5 flex items-start justify-between gap-4 text-xs">
                    <span className="text-[#54656f] font-medium break-words">{key}</span>
                    <span className="text-[#111b21] text-right break-words">
                      {typeof value === "object" ? JSON.stringify(value) : String(value)}
                    </span>
                  </div>
                ))}
            </div>
            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-[#006b57] hover:underline"
            >
              {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
              {expanded ? "Hide raw JSON" : "View raw response JSON"}
            </button>
            {expanded && (
              <pre className="text-[11px] font-mono bg-[#f4f6f5] text-[#111b21] rounded-lg p-2.5 overflow-x-auto max-h-48">
                {JSON.stringify(message.flow_response.response_json, null, 2)}
              </pre>
            )}
          </div>
        ) : message.message_type === "image" && (imageMediaId || imageDirectUrl) ? (
          <div className="space-y-1.5">
            <WhatsAppImage
              token={token}
              mediaId={imageMediaId}
              imageUrl={imageDirectUrl}
              caption={imageCaption || bodyText}
              isSticker={isSticker}
              onUnauthorized={onUnauthorized}
            />
            {(imageCaption || bodyText) && (
              <p className="text-[14px] leading-[1.45] whitespace-pre-wrap break-words pt-0.5">
                {imageCaption || bodyText}
              </p>
            )}
          </div>
        ) : (
          <p className="text-[15px] leading-[1.45] whitespace-pre-wrap break-words">
            {bodyText || (message.message_type === "flow" ? "WhatsApp Flow" : "")}
          </p>
        )}

        {message.interactive_response?.description && (
          <p className="text-xs text-[#54656f] mt-1">{message.interactive_response.description}</p>
        )}

        {footerText && (
          <p className="text-[12px] text-[#54656f] mt-1.5 leading-snug">{footerText}</p>
        )}

        {/* Outgoing Reply Buttons preview */}
        {message.message_type === "interactive_buttons" && replyButtons.length > 0 && (
          <div className="mt-2.5 pt-2 border-t border-[#111b21]/10 flex flex-col gap-1.5">
            {replyButtons.map((btn, idx) => (
              <div
                key={`${btn.reply?.id ?? idx}`}
                className="w-full py-1.5 px-3 rounded-lg bg-white/75 text-center text-[13px] font-medium text-[#006b57] border border-[#111b21]/10"
              >
                {btn.reply?.title ?? "Button"}
              </div>
            ))}
          </div>
        )}

        {/* Outgoing List message preview */}
        {message.message_type === "interactive_list" && (
          <div className="mt-2.5 pt-2 border-t border-[#111b21]/10">
            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              className="w-full py-1.5 px-3 rounded-lg bg-white/75 flex items-center justify-center gap-1.5 text-[13px] font-medium text-[#006b57] border border-[#111b21]/10 hover:bg-white transition-colors"
            >
              <ListFilter className="h-3.5 w-3.5" />
              <span>{typeof action.button === "string" ? action.button : "View options"}</span>
            </button>
            {expanded && listSections.length > 0 && (
              <div className="mt-2 space-y-2 text-xs">
                {listSections.map((sec, sIdx) => (
                  <div key={sIdx} className="space-y-1">
                    {sec.title && (
                      <p className="font-semibold text-[#54656f]">{sec.title}</p>
                    )}
                    {(sec.rows ?? []).map((row, rIdx) => (
                      <div key={row.id ?? rIdx} className="pl-2 border-b border-[#111b21]/5 pb-1 last:border-b-0">
                        <p className="font-medium text-[#111b21]">{row.title}</p>
                        {row.description && (
                          <p className="text-[#54656f] text-[11px]">{row.description}</p>
                        )}
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Outgoing WhatsApp Flow preview */}
        {message.message_type === "flow" && flowParams && (
          <div className="mt-2.5 pt-2 border-t border-[#111b21]/10 space-y-1.5">
            <div className="w-full py-1.5 px-3 rounded-lg bg-white/75 flex items-center justify-center gap-1.5 text-[13px] font-medium text-[#006b57] border border-[#111b21]/10">
              <Workflow className="h-3.5 w-3.5" />
              <span>{String(flowParams.flow_cta ?? "Open Flow")}</span>
            </div>
            <p className="text-[11px] text-[#54656f] font-mono tabular-nums break-all">
              Flow {String(flowParams.flow_id ?? "")} · {String(flowParams.flow_action ?? "navigate")}
            </p>
          </div>
        )}

        {/* Meta error detail if rejected or failed */}
        {message.message_status === "failed" && message.error_message && (
          <p className="mt-2 pt-1.5 border-t border-[#b42318]/20 text-[12px] text-[#b42318] leading-snug">
            Delivery failed: {message.error_message}
          </p>
        )}

        {/* Footer timestamp & status */}
        <div className="mt-1 flex items-center justify-end gap-1.5 text-[11px] text-[#54656f] tabular-nums">
          {isOut && message.message_status === "accepted" && (
            <span>Accepted</span>
          )}
          {isOut && message.message_status === "failed" && (
            <span className="text-[#b42318] font-medium">{getStatusLabel(message.message_status)}</span>
          )}
          <span>{formatTimeShort(message.created_at)}</span>
          {isOut && <MessageStatusIcon status={message.message_status} />}
        </div>
      </div>
    </div>
  );
}
