import { MessageSquare, PenSquare, Settings as SettingsIcon } from "lucide-react";
import { useState } from "react";
import { MessageComposer } from "./components/composer/MessageComposer";
import { useConversations } from "./hooks/useConversations";
import { useInboxRealtime } from "./hooks/useInboxRealtime";
import { useMessages } from "./hooks/useMessages";
import { useSession } from "./hooks/useSession";
import { ChatDetail } from "./pages/ChatDetail";
import { ChatList } from "./pages/ChatList";
import { Login } from "./pages/Login";
import { Settings } from "./pages/Settings";

type ActiveTab = "chats" | "compose" | "settings";

export default function App() {
  const {
    session,
    bootstrapping,
    setupRequired,
    authError,
    submitting,
    lockoutUntilMs,
    submitPin,
    submitInitialPin,
    logout,
    handleUnauthorized,
    clearAuthError,
  } = useSession();

  const [activeTab, setActiveTab] = useState<ActiveTab>("chats");
  const [selectedConversationId, setSelectedConversationId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [sheetOpen, setSheetOpen] = useState(false);
  const [sheetRecipient, setSheetRecipient] = useState("");

  const token = session?.token ?? null;

  const {
    conversations,
    loading: loadingConvs,
    error: convsError,
    refresh: refreshConvs,
    silentRefresh: silentRefreshConvs,
  } = useConversations(token, searchQuery, handleUnauthorized);

  const {
    conversation: activeConversation,
    messages,
    loading: loadingMsgs,
    error: msgsError,
    refresh: refreshMsgs,
    silentRefresh: silentRefreshMsgs,
  } = useMessages(token, selectedConversationId, handleUnauthorized);

  useInboxRealtime(Boolean(token), () => {
    void silentRefreshConvs();
    void silentRefreshMsgs();
  });

  if (bootstrapping) {
    return (
      <main className="min-h-[100dvh] bg-[#f0f2f1] flex items-center justify-center">
        <p className="text-sm text-[#54656f]">Loading CloudChat...</p>
      </main>
    );
  }

  if (!session) {
    return (
      <Login
        setupRequired={setupRequired}
        authError={authError}
        submitting={submitting}
        lockoutUntilMs={lockoutUntilMs}
        onSubmitPin={submitPin}
        onSubmitInitialPin={submitInitialPin}
        onClearError={clearAuthError}
      />
    );
  }

  function handleSelectConversation(id: string) {
    setSelectedConversationId(id);
    setActiveTab("chats");
  }

  function handleOpenRichComposer(recipient = "") {
    setSheetRecipient(recipient);
    setSheetOpen(true);
  }

  function handleSent(conversationId: string) {
    setSheetOpen(false);
    setSelectedConversationId(conversationId);
    setActiveTab("chats");
    void silentRefreshConvs();
    void silentRefreshMsgs();
  }

  const showingMobileDetail = activeTab === "chats" && selectedConversationId !== null;

  return (
    <div className="h-[100dvh] w-full flex flex-col lg:flex-row overflow-hidden bg-[#f0f2f1]">
      {/* Desktop Left Navigation Rail */}
      <nav
        aria-label="Primary navigation"
        className="hidden lg:flex flex-col items-center justify-between w-[68px] shrink-0 bg-[#f7f8f7] border-r border-[#e1e6e3] py-4"
      >
        <div className="flex flex-col items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab("chats")}
            aria-label="Chats"
            aria-current={activeTab === "chats" ? "page" : undefined}
            className={`h-11 w-11 rounded-xl flex items-center justify-center transition-colors ${
              activeTab === "chats"
                ? "bg-[#e7f6f2] text-[#008069]"
                : "text-[#54656f] hover:bg-[#edf0ee] hover:text-[#111b21]"
            }`}
          >
            <MessageSquare className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setSheetRecipient(activeConversation?.phone_number ?? "");
              setActiveTab("compose");
            }}
            aria-label="Compose"
            aria-current={activeTab === "compose" ? "page" : undefined}
            className={`h-11 w-11 rounded-xl flex items-center justify-center transition-colors ${
              activeTab === "compose"
                ? "bg-[#e7f6f2] text-[#008069]"
                : "text-[#54656f] hover:bg-[#edf0ee] hover:text-[#111b21]"
            }`}
          >
            <PenSquare className="h-5 w-5" />
          </button>
        </div>

        <button
          type="button"
          onClick={() => setActiveTab("settings")}
          aria-label="Settings"
          aria-current={activeTab === "settings" ? "page" : undefined}
          className={`h-11 w-11 rounded-xl flex items-center justify-center transition-colors ${
            activeTab === "settings"
              ? "bg-[#e7f6f2] text-[#008069]"
              : "text-[#54656f] hover:bg-[#edf0ee] hover:text-[#111b21]"
          }`}
        >
          <SettingsIcon className="h-5 w-5" />
        </button>
      </nav>

      {/* Main Content Area */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Conversation List Column (always visible on desktop when in chats; full screen on mobile chats tab) */}
        <aside
          className={`w-full lg:w-[370px] xl:w-[400px] lg:shrink-0 lg:border-r lg:border-[#e1e6e3] min-h-0 ${
            activeTab === "chats" && !showingMobileDetail
              ? "block"
              : "hidden lg:block"
          }`}
        >
          <ChatList
            conversations={conversations}
            selectedConversationId={selectedConversationId}
            searchQuery={searchQuery}
            loading={loadingConvs}
            error={convsError}
            onSearchChange={setSearchQuery}
            onSelectConversation={handleSelectConversation}
            onOpenComposer={() => handleOpenRichComposer("")}
            onRefresh={() => void refreshConvs()}
          />
        </aside>

        {/* Workspace Column: Chat Detail / Compose / Settings */}
        <main
          className={`flex-1 min-w-0 min-h-0 ${
            showingMobileDetail || activeTab === "compose" || activeTab === "settings"
              ? "block"
              : "hidden lg:block"
          }`}
        >
          {activeTab === "settings" ? (
            <Settings
              token={session.token}
              sessionExpiresAt={session.expiresAt}
              onLogout={logout}
              onUnauthorized={handleUnauthorized}
            />
          ) : activeTab === "compose" ? (
            <div className="h-full bg-[#f7f8f7] lg:p-6 flex flex-col">
              <div className="flex-1 min-h-0 w-full max-w-2xl mx-auto lg:rounded-2xl lg:border lg:border-[#e1e6e3] overflow-hidden bg-white">
                <MessageComposer
                  token={session.token}
                  initialRecipient={sheetRecipient}
                  onUnauthorized={handleUnauthorized}
                  onSent={handleSent}
                />
              </div>
            </div>
          ) : (
            <ChatDetail
              token={session.token}
              conversation={activeConversation}
              messages={messages}
              loading={loadingMsgs}
              error={msgsError}
              onBack={() => setSelectedConversationId(null)}
              onRefresh={() => void refreshMsgs()}
              onOpenRichComposer={(phone) => handleOpenRichComposer(phone)}
              onMessageSent={() => {
                void silentRefreshMsgs();
                void silentRefreshConvs();
              }}
              onUnauthorized={handleUnauthorized}
            />
          )}
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar (hidden inside full-screen Chat Detail so sticky chrome stays <=15%) */}
      {!showingMobileDetail && (
        <nav
          aria-label="Mobile navigation"
          className="lg:hidden shrink-0 h-16 bg-white/95 backdrop-blur-md border-t border-[#e1e6e3] grid grid-cols-3 items-center pb-safe"
        >
          <button
            type="button"
            onClick={() => setActiveTab("chats")}
            className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
              activeTab === "chats" ? "text-[#008069]" : "text-[#54656f]"
            }`}
          >
            <MessageSquare className="h-[22px] w-[22px]" />
            <span>Chats</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setSheetRecipient("");
              setActiveTab("compose");
            }}
            className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
              activeTab === "compose" ? "text-[#008069]" : "text-[#54656f]"
            }`}
          >
            <PenSquare className="h-[22px] w-[22px]" />
            <span>Compose</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("settings")}
            className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
              activeTab === "settings" ? "text-[#008069]" : "text-[#54656f]"
            }`}
          >
            <SettingsIcon className="h-[22px] w-[22px]" />
            <span>Settings</span>
          </button>
        </nav>
      )}

      {/* Rich Composer Modal / Bottom Sheet */}
      {sheetOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px] flex items-end lg:items-center justify-center lg:p-6"
          role="dialog"
          aria-modal="true"
          aria-label="Compose WhatsApp message"
        >
          <div className="w-full max-w-2xl">
            <MessageComposer
              token={session.token}
              initialRecipient={sheetRecipient}
              onUnauthorized={handleUnauthorized}
              onClose={() => setSheetOpen(false)}
              onSent={handleSent}
              isSheet
            />
          </div>
        </div>
      )}
    </div>
  );
}
