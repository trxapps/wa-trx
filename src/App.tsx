import { MessageSquare, Package, PenSquare, Settings as SettingsIcon, Workflow } from "lucide-react";
import { useState } from "react";
import { MessageComposer } from "./components/composer/MessageComposer";
import { useConversations } from "./hooks/useConversations";
import { useMessages } from "./hooks/useMessages";
import { useOrders } from "./hooks/useOrders";
import { useSession } from "./hooks/useSession";
import { ChatDetail } from "./pages/ChatDetail";
import { ChatList } from "./pages/ChatList";
import { FlowBuilder } from "./pages/FlowBuilder";
import { Login } from "./pages/Login";
import { Orders } from "./pages/Orders";
import { Settings } from "./pages/Settings";
import type { ComposerMode } from "./types/whatsapp";

type ActiveTab = "chats" | "orders" | "flows" | "compose" | "settings";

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
  const [orderSearchQuery, setOrderSearchQuery] = useState("");
  const [orderWaFilter, setOrderWaFilter] = useState("all");
  const [sheetOpen, setSheetOpen] = useState(false);
  const [sheetRecipient, setSheetRecipient] = useState("");
  const [composerMode, setComposerMode] = useState<ComposerMode>("text");
  const [composerFlowId, setComposerFlowId] = useState("");
  const [flowBuilderOrderId, setFlowBuilderOrderId] = useState("");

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

  const {
    orders,
    loading: loadingOrders,
    error: ordersError,
    refresh: refreshOrders,
    silentRefresh: silentRefreshOrders,
  } = useOrders(token, orderSearchQuery, orderWaFilter, handleUnauthorized);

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
            onClick={() => setActiveTab("orders")}
            aria-label="Orders"
            aria-current={activeTab === "orders" ? "page" : undefined}
            className={`h-11 w-11 rounded-xl flex items-center justify-center transition-colors ${
              activeTab === "orders"
                ? "bg-[#e7f6f2] text-[#008069]"
                : "text-[#54656f] hover:bg-[#edf0ee] hover:text-[#111b21]"
            }`}
          >
            <Package className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("flows")}
            aria-label="Flows"
            aria-current={activeTab === "flows" ? "page" : undefined}
            className={`h-11 w-11 rounded-xl flex items-center justify-center transition-colors ${
              activeTab === "flows"
                ? "bg-[#e7f6f2] text-[#008069]"
                : "text-[#54656f] hover:bg-[#edf0ee] hover:text-[#111b21]"
            }`}
          >
            <Workflow className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setSheetRecipient(activeConversation?.phone_number ?? "");
              setComposerMode("text");
              setComposerFlowId("");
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

        {/* Workspace Column: Chat Detail / Orders / Flows / Compose / Settings */}
        <main
          className={`flex-1 min-w-0 min-h-0 ${
            showingMobileDetail ||
            activeTab === "orders" ||
            activeTab === "flows" ||
            activeTab === "compose" ||
            activeTab === "settings"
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
          ) : activeTab === "flows" ? (
            <FlowBuilder
              token={session.token}
              orders={orders}
              ordersLoading={loadingOrders}
              initialOrderId={flowBuilderOrderId}
              onRefreshOrders={() => void refreshOrders()}
              onOrderFlowSent={(conversationId) => {
                void silentRefreshOrders();
                void silentRefreshConvs();
                if (conversationId) {
                  setSelectedConversationId(conversationId);
                  void silentRefreshMsgs();
                }
              }}
              onUnauthorized={handleUnauthorized}
              onUseFlowInComposer={(flowId) => {
                setComposerFlowId(flowId);
                setComposerMode("flow");
                setSheetRecipient(activeConversation?.phone_number ?? "");
                setActiveTab("compose");
              }}
            />
          ) : activeTab === "orders" ? (
            <Orders
              token={session.token}
              orders={orders}
              searchQuery={orderSearchQuery}
              waStatusFilter={orderWaFilter}
              loading={loadingOrders}
              error={ordersError}
              onSearchChange={setOrderSearchQuery}
              onWaStatusFilterChange={setOrderWaFilter}
              onRefresh={() => void refreshOrders()}
              onOpenChatWithPhone={(phone) => {
                let digits = phone.replace(/\D/g, "");
                if (digits.startsWith("08")) digits = `62${digits.slice(1)}`;
                const match = conversations.find(
                  (c) => c.phone_number.replace(/\D/g, "") === digits
                );
                if (match) {
                  setSelectedConversationId(match.id);
                  setActiveTab("chats");
                } else {
                  handleOpenRichComposer(digits || phone);
                }
              }}
              onOpenInFlowBuilder={(orderId) => {
                setFlowBuilderOrderId(orderId);
                setActiveTab("flows");
              }}
              onConfirmationSent={(conversationId) => {
                void silentRefreshOrders();
                void silentRefreshConvs();
                if (conversationId) {
                  setSelectedConversationId(conversationId);
                  void silentRefreshMsgs();
                }
              }}
              onUnauthorized={handleUnauthorized}
            />
          ) : activeTab === "compose" ? (
            <div className="h-full bg-[#f7f8f7] lg:p-6 flex flex-col">
              <div className="flex-1 min-h-0 w-full max-w-2xl mx-auto lg:rounded-2xl lg:border lg:border-[#e1e6e3] overflow-hidden bg-white">
                <MessageComposer
                  key={`${composerMode}-${composerFlowId}-${sheetRecipient}`}
                  token={session.token}
                  initialRecipient={sheetRecipient}
                  initialMode={composerMode}
                  initialFlowId={composerFlowId}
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
          className="lg:hidden shrink-0 h-16 bg-white/95 backdrop-blur-md border-t border-[#e1e6e3] grid grid-cols-5 items-center pb-safe"
        >
          <button
            type="button"
            onClick={() => setActiveTab("chats")}
            className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
              activeTab === "chats" ? "text-[#008069]" : "text-[#54656f]"
            }`}
          >
            <MessageSquare className="h-5 w-5" />
            <span>Chats</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("orders")}
            className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
              activeTab === "orders" ? "text-[#008069]" : "text-[#54656f]"
            }`}
          >
            <Package className="h-5 w-5" />
            <span>Orders</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("flows")}
            className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
              activeTab === "flows" ? "text-[#008069]" : "text-[#54656f]"
            }`}
          >
            <Workflow className="h-5 w-5" />
            <span>Flows</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setSheetRecipient("");
              setComposerMode("text");
              setComposerFlowId("");
              setActiveTab("compose");
            }}
            className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
              activeTab === "compose" ? "text-[#008069]" : "text-[#54656f]"
            }`}
          >
            <PenSquare className="h-5 w-5" />
            <span>Compose</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("settings")}
            className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
              activeTab === "settings" ? "text-[#008069]" : "text-[#54656f]"
            }`}
          >
            <SettingsIcon className="h-5 w-5" />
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
