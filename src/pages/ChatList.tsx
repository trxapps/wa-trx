import { MessageSquarePlus, RefreshCw, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { Avatar } from "../components/ui/Avatar";
import { MessageStatusIcon } from "../components/ui/MessageStatusIcon";
import { formatListTimestamp, formatPhoneDisplay } from "../lib/format";
import type { ConversationSummary } from "../types/whatsapp";

interface ChatListProps {
  conversations: ConversationSummary[];
  selectedConversationId: string | null;
  searchQuery: string;
  loading: boolean;
  error: string | null;
  onSearchChange: (q: string) => void;
  onSelectConversation: (id: string) => void;
  onOpenComposer: () => void;
  onRefresh: () => void;
}

export function ChatList({
  conversations,
  selectedConversationId,
  searchQuery,
  loading,
  error,
  onSearchChange,
  onSelectConversation,
  onOpenComposer,
  onRefresh,
}: ChatListProps) {
  const [filter, setFilter] = useState<"all" | "unread">("all");

  const visibleConversations = useMemo(() => {
    if (filter === "unread") {
      return conversations.filter((c) => c.unread_count > 0);
    }
    return conversations;
  }, [conversations, filter]);

  const unreadTotal = useMemo(
    () => conversations.reduce((sum, c) => sum + (c.unread_count > 0 ? 1 : 0), 0),
    [conversations]
  );

  return (
    <section className="flex flex-col h-full bg-white" aria-label="Conversations">
      {/* Header */}
      <header className="shrink-0 h-14 px-4 flex items-center justify-between border-b border-[#e1e6e3] bg-white pt-safe">
        <h1 className="text-[19px] font-bold tracking-tight text-[#111b21] font-[var(--font-display)]">
          Chats
        </h1>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onRefresh}
            aria-label="Refresh conversations"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full text-[#54656f] hover:bg-[#f0f2f1] hover:text-[#111b21] transition-colors"
          >
            <RefreshCw className={`h-[18px] w-[18px] ${loading ? "animate-spin" : ""}`} />
          </button>
          <button
            type="button"
            onClick={onOpenComposer}
            aria-label="Compose new message"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full text-[#008069] hover:bg-[#e7f6f2] transition-colors"
          >
            <MessageSquarePlus className="h-5 w-5" />
          </button>
        </div>
      </header>

      {/* Search & filter controls */}
      <div className="shrink-0 px-3.5 pt-3 pb-2.5 space-y-2.5 border-b border-[#eff2f0]">
        <div className="relative flex items-center">
          <Search className="h-4 w-4 text-[#667781] absolute left-3.5 pointer-events-none" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search contacts or messages"
            aria-label="Search contacts"
            className="w-full min-h-[42px] pl-10 pr-3.5 rounded-xl bg-[#f0f2f1] border border-transparent text-sm text-[#111b21] placeholder:text-[#667781] focus:bg-white focus:border-[#008069]"
          />
        </div>

        <div className="flex items-center gap-1.5" role="group" aria-label="Filter chats">
          <button
            type="button"
            onClick={() => setFilter("all")}
            className={`min-h-[34px] px-3.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
              filter === "all"
                ? "bg-[#e7f6f2] text-[#006b57]"
                : "bg-[#f4f6f5] text-[#54656f] hover:text-[#111b21]"
            }`}
          >
            All chats
          </button>
          <button
            type="button"
            onClick={() => setFilter("unread")}
            className={`min-h-[34px] px-3.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors tabular-nums ${
              filter === "unread"
                ? "bg-[#e7f6f2] text-[#006b57]"
                : "bg-[#f4f6f5] text-[#54656f] hover:text-[#111b21]"
            }`}
          >
            Unread{unreadTotal > 0 ? ` (${unreadTotal})` : ""}
          </button>
        </div>
      </div>

      {/* Scrollable conversation list */}
      <div className="flex-1 overflow-y-auto">
        {error && (
          <p role="alert" className="mx-4 mt-4 text-sm text-[#b42318] bg-[#fef3f2] border border-[#fecdca] rounded-xl px-3.5 py-2.5">
            {error}
          </p>
        )}

        {loading && conversations.length === 0 ? (
          <div className="px-4 py-12 text-center text-sm text-[#54656f]">
            Loading conversations...
          </div>
        ) : visibleConversations.length === 0 ? (
          <div className="px-6 py-14 text-center flex flex-col items-center">
            <h2 className="text-base font-semibold text-[#111b21] mb-1.5">
              {searchQuery
                ? "No matching conversations"
                : filter === "unread"
                ? "All caught up"
                : "No conversations yet"}
            </h2>
            <p className="text-sm text-[#54656f] max-w-[260px] leading-relaxed mb-5">
              {searchQuery
                ? "Try searching by contact name, phone number, or message text."
                : filter === "unread"
                ? "Unread incoming messages from your WhatsApp webhook will appear here."
                : "Send a message via the official WhatsApp Cloud API or wait for an incoming webhook event."}
            </p>
            {!searchQuery && filter === "all" && (
              <button
                type="button"
                onClick={onOpenComposer}
                className="min-h-[44px] px-5 rounded-xl bg-[#008069] hover:bg-[#006b57] text-white text-sm font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap"
              >
                <MessageSquarePlus className="h-4 w-4" />
                <span>New message</span>
              </button>
            )}
          </div>
        ) : (
          <ul className="divide-y divide-[#eff2f0]">
            {visibleConversations.map((conv) => {
              const isSelected = conv.id === selectedConversationId;
              const isUnread = conv.unread_count > 0;
              return (
                <li key={conv.id}>
                  <button
                    type="button"
                    onClick={() => onSelectConversation(conv.id)}
                    className={`w-full min-h-[72px] px-4 py-3 flex items-center gap-3 text-left transition-colors ${
                      isSelected ? "bg-[#eef4f1]" : "hover:bg-[#f7f8f7]"
                    }`}
                  >
                    <Avatar name={conv.contact_name} phone={conv.phone_number} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-[15px] font-semibold text-[#111b21] truncate">
                          {conv.contact_name || formatPhoneDisplay(conv.phone_number)}
                        </span>
                        <span
                          className={`text-xs shrink-0 tabular-nums ${
                            isUnread ? "text-[#008069] font-medium" : "text-[#667781]"
                          }`}
                        >
                          {formatListTimestamp(conv.last_message_at)}
                        </span>
                      </div>
                      <div className="mt-0.5 flex items-center justify-between gap-2">
                        <p className="min-w-0 flex items-center gap-1 text-[13px] text-[#54656f] truncate">
                          {conv.last_message_direction === "outbound" && conv.last_message_status && (
                            <MessageStatusIcon status={conv.last_message_status} className="shrink-0" />
                          )}
                          <span className="truncate">
                            {conv.last_message_preview || formatPhoneDisplay(conv.phone_number)}
                          </span>
                        </p>
                        {isUnread && (
                          <span
                            aria-label={`${conv.unread_count} unread`}
                            className="shrink-0 min-w-[20px] h-5 px-1.5 rounded-full bg-[#008069] text-white text-[11px] font-semibold flex items-center justify-center tabular-nums"
                          >
                            {conv.unread_count > 99 ? "99+" : conv.unread_count}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
