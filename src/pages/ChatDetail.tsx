import { ArrowLeft, Plus, RefreshCw, Send } from "lucide-react";
import { Fragment, useEffect, useRef, useState } from "react";
import { MessageBubble } from "../components/messages/MessageBubble";
import { Avatar } from "../components/ui/Avatar";
import {
  createClientRequestId,
  formatDateDivider,
  formatPhoneDisplay,
} from "../lib/format";
import { ApiError } from "../services/api";
import { sendTextMessage } from "../services/whatsapp";
import type { ConversationDetail, MessageItem } from "../types/whatsapp";

interface ChatDetailProps {
  token: string;
  conversation: ConversationDetail | null;
  messages: MessageItem[];
  loading: boolean;
  error: string | null;
  onBack: () => void;
  onRefresh: () => void;
  onOpenRichComposer: (recipientPhone: string) => void;
  onMessageSent: () => void;
  onUnauthorized: () => void;
}

export function ChatDetail({
  token,
  conversation,
  messages,
  loading,
  error,
  onBack,
  onRefresh,
  onOpenRichComposer,
  onMessageSent,
  onUnauthorized,
}: ChatDetailProps) {
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: "auto" });
  }, [messages.length, conversation?.id]);

  useEffect(() => {
    setSendError(null);
  }, [conversation?.id]);

  async function handleQuickSend(e: React.FormEvent) {
    e.preventDefault();
    if (!conversation) return;
    const text = draft.trim();
    if (!text) return;
    if (text.length > 4096) {
      setSendError("Text messages cannot exceed 4,096 characters.");
      return;
    }

    setSending(true);
    setSendError(null);
    try {
      await sendTextMessage(
        token,
        {
          to: conversation.phone_number,
          body: text,
          client_request_id: createClientRequestId(),
        },
        onUnauthorized
      );
      setDraft("");
      onMessageSent();
    } catch (err) {
      setSendError(err instanceof ApiError ? err.message : "Could not send message.");
    } finally {
      setSending(false);
    }
  }

  if (!conversation) {
    return (
      <div className="h-full chat-wallpaper flex flex-col items-center justify-center p-8 text-center">
        <h2 className="text-lg font-semibold text-[#111b21] font-[var(--font-display)]">
          Select a conversation
        </h2>
        <p className="mt-1.5 text-sm text-[#54656f] max-w-[320px] leading-relaxed">
          Choose a contact from the list or open the composer to send a text, interactive button, list, or WhatsApp Flow message.
        </p>
      </div>
    );
  }

  let lastDateLabel = "";

  return (
    <section className="flex flex-col h-full chat-wallpaper" aria-label="Chat detail">
      {/* Top Bar */}
      <header className="shrink-0 h-14 px-2 sm:px-4 bg-white border-b border-[#e1e6e3] flex items-center justify-between gap-2 pt-safe">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to chats"
            className="lg:hidden min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full text-[#54656f] hover:bg-[#f0f2f1] hover:text-[#111b21]"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <Avatar name={conversation.contact_name} phone={conversation.phone_number} size="sm" />
          <div className="min-w-0 pl-1">
            <h2 className="text-[15px] font-semibold text-[#111b21] truncate leading-tight">
              {conversation.contact_name || formatPhoneDisplay(conversation.phone_number)}
            </h2>
            <p className="text-xs text-[#54656f] font-mono tabular-nums truncate leading-tight">
              {formatPhoneDisplay(conversation.phone_number)}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          aria-label="Refresh messages"
          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full text-[#54656f] hover:bg-[#f0f2f1] hover:text-[#111b21]"
        >
          <RefreshCw className={`h-[18px] w-[18px] ${loading ? "animate-spin" : ""}`} />
        </button>
      </header>

      {/* Message stream */}
      <div className="flex-1 overflow-y-auto px-3 sm:px-6 py-4 space-y-2.5">
        {error && (
          <p role="alert" className="text-sm text-[#b42318] bg-[#fef3f2] border border-[#fecdca] rounded-xl px-3.5 py-2.5">
            {error}
          </p>
        )}

        {messages.length === 0 && !loading && (
          <div className="py-12 text-center">
            <span className="inline-block px-3.5 py-1.5 rounded-lg bg-white/90 text-xs text-[#54656f] border border-[#e3e7e5]">
              No messages recorded in this conversation yet.
            </span>
          </div>
        )}

        {messages.map((msg) => {
          const dateLabel = formatDateDivider(msg.created_at);
          const showDate = dateLabel !== lastDateLabel;
          lastDateLabel = dateLabel;
          return (
            <Fragment key={msg.id}>
              {showDate && (
                <div className="flex justify-center py-1.5">
                  <span className="px-3 py-1 rounded-lg bg-white/90 text-[11px] font-medium text-[#54656f] border border-[#e3e7e5]">
                    {dateLabel}
                  </span>
                </div>
              )}
              <MessageBubble
                message={msg}
                token={token}
                onUnauthorized={onUnauthorized}
              />
            </Fragment>
          );
        })}
        <div ref={scrollEndRef} />
      </div>

      {/* Inline error toast */}
      {sendError && (
        <div className="shrink-0 px-3 sm:px-5 pt-2 bg-[#f0f2f1]">
          <p role="alert" className="text-xs text-[#b42318] bg-[#fef3f2] border border-[#fecdca] rounded-xl px-3 py-2">
            {sendError}
          </p>
        </div>
      )}

      {/* Bottom Text & Interactive Composer Bar */}
      <form
        onSubmit={handleQuickSend}
        className="shrink-0 px-2.5 sm:px-4 py-2.5 bg-[#f0f2f1] border-t border-[#dde3df] flex items-end gap-2 pb-safe"
      >
        <button
          type="button"
          onClick={() => onOpenRichComposer(conversation.phone_number)}
          aria-label="Send interactive message or WhatsApp Flow"
          title="Interactive buttons, lists, or Flow"
          className="shrink-0 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full bg-white text-[#54656f] border border-[#d9e0dc] hover:text-[#008069] hover:border-[#008069] transition-colors"
        >
          <Plus className="h-5 w-5" />
        </button>

        <textarea
          rows={1}
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value);
            if (sendError) setSendError(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void handleQuickSend(e);
            }
          }}
          placeholder="Type a message"
          aria-label="Message text"
          className="flex-1 min-h-[44px] max-h-32 px-4 py-2.5 rounded-2xl bg-white border border-[#d9e0dc] text-[15px] text-[#111b21] placeholder:text-[#667781] resize-none leading-snug"
        />

        <button
          type="submit"
          disabled={sending || !draft.trim()}
          aria-label="Send message"
          className="shrink-0 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full bg-[#008069] text-white hover:bg-[#006b57] disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
        >
          <Send className="h-[18px] w-[18px]" />
        </button>
      </form>
    </section>
  );
}
