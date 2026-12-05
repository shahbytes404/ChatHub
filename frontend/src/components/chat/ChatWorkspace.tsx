import { useEffect, useMemo, useRef, useState } from "react";
import type {
  AuthResponse,
  PickerMode,
  SidebarMode,
  ThemeMode,
} from "../../core/models";
import { LogOut, MessageCircle, Moon, Search, Sun } from "lucide-react";
import { authStore } from "../../core/auth-store";
import styles from "./ChatWorkspace.module.css";
import { ConversationList } from "./sidebar/ConversationList";
import { ChatWindow } from "./conversation/ChatWindow";
import { useConversations } from "../../hooks/useConversations";
import { useChatSelection } from "../../hooks/useChatSelection";
import { useMessages } from "../../hooks/useMessages";
import { useUnreadMessages } from "../../hooks/useUnreadMessages";
import { useChatActions } from "../../hooks/useChatActions";
import { MEMBER_ROLES } from "../../core/constants";
import { ContactPicker } from "./contacts/ContactPicker";
import { useBlockStatus } from "../../hooks/useBlockStatus";
import {
  getConversationTitle,
  isConversationBlocked,
} from "../../utils/conversation-utils";
import { useMessageSearch } from "../../hooks/useMessageSearch";
import { useChatRealtime } from "../../hooks/useChatRealtime";
import { useMessageReceipts } from "../../hooks/useMessageReceipts";

interface ChatWorkspaceProps {
  session: AuthResponse;
  theme: ThemeMode;
  onToggleTheme: () => void;
}

export function ChatWorkspace({
  session,
  theme,
  onToggleTheme,
}: ChatWorkspaceProps) {
  const [sidebarMode, setSidebarMode] = useState<SidebarMode>("chats");
  const [focusedMessageId, setFocusedMessageId] = useState<string | null>(null);
  const [latestScroll, setLatestScroll] = useState<{
    conversationId: string;
    ready: boolean;
  } | null>(null);
  const [connected, setConnected] = useState(false);

  const [listSearchOpen, setListSearchOpen] = useState(false);

  const [error, setError] = useState("");

  const currentUserId = session.userId;
  const currentUserName = session.displayName ?? "You";

  const [pickerMode, setPickerMode] = useState<PickerMode>("direct");

  const [selectedConversationId, setSelectedConversationId] = useState<
    string | null
  >(null);
  const selectionVersion = useRef(0);
  const [showContactPicker, setShowContactPicker] = useState(false);

  const onlineCount = 5;

  const {
    searchQuery,
    setSearchQuery,
    searchResults,
    searchLoading,
    clearSearch,
  } = useMessageSearch({
    sidebarMode,
    listSearchOpen,
  });

  const {
    conversations,
    getConversation,
    loadConversations,
    updateConversationPreview,
    upsertConversations,
    removeConversation,
    clearConversations,
  } = useConversations({ currentUserId, onError: setError });

  const {
    blockedByUserId,
    loadBlockStatus,
    updateBlockedState,
    clearBlockStatus,
  } = useBlockStatus(currentUserId);

  const {
    unreadByConversation,
    setUnreadByConversation,
    clearUnread,
    refreshUnread,
    clearUnreadMessages,
  } = useUnreadMessages({
    currentUserId,
    getConversation,
  });

  const {
    messagesByConversation,
    setMessagesByConversation,
    selectedMessages,
    loadMessages,
    appendMessage,
    removeConversationMessages,
  } = useMessages({
    getConversation,
    onUpdateConversationPreview: updateConversationPreview,
    currentUserId,
    selectedConversationId,
    onError: setError,
  });

  const { acknowledgeReceipt, applyReceiptEvent } = useMessageReceipts({
    setMessagesByConversation,
  });

  const { selectConversation } = useChatSelection({
    currentUserId,
    setSelectedConversationId: (conversationId) => {
      selectionVersion.current += 1;
      setSelectedConversationId(conversationId);
    },
    loadMessages,
    loadBlockStatus,
    onClearUnread: clearUnread,
  });

  const { realtimeRef } = useChatRealtime({
    accessToken: session.accessToken,
    setConnected,
    appendMessage,
    conversations,
    loadConversations,
    removeConversation,
    selectConversation,
    selectedConversationId,
    setUnreadByConversation,
    upsertConversation: upsertConversations,
    currentUserId,
    applyReceiptEvent,
    acknowledgeReceipt,
  });

  const selectedConversation = useMemo(
    () =>
      conversations.find(
        (conversation) => conversation.id === selectedConversationId,
      ) ?? null,
    [conversations, selectedConversationId],
  );

  const filteredConversations = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) {
      return conversations;
    }

    return conversations.filter((conversation) =>
      getConversationTitle(conversation, currentUserId)
        .toLowerCase()
        .includes(query),
    );
  }, [conversations, currentUserId, searchQuery]);

  const connectedUsersCount = useMemo(() => {
    if (!currentUserId) {
      return 0;
    }
    const connectedUserIds = new Set<string>();
    conversations.forEach((conversation) => {
      conversation.members
        .filter((member) => member.userId !== currentUserId)
        .forEach((member) => connectedUserIds.add(member.userId));
    });
    return connectedUserIds.size;
  }, [conversations, currentUserId]);

  const {
    sendMessage,
    deleteConversation,
    handlePickedUser: executePickedUser,
    renameGroup,
    removeGroupMember,
    blockUser,
    unblockUser,
  } = useChatActions({
    currentUserId,
    selectedConversation,
    conversations,
    upsertConversation: upsertConversations,
    selectConversation,
    appendMessage,
    onBlockedStateChange: updateBlockedState,
    removeConversation,
    removeConversationMessages,
    onError: setError,
  });

  // load conversations
  useEffect(() => {
    const token = session.accessToken ?? null;
    if (!token) {
      return;
    }

    void loadConversations();
  }, [loadConversations, session.accessToken]);

  const excludedPickerIds =
    selectedConversation?.members.map((member) => member.userId) ?? [];

  const canAssignOwner =
    selectedConversation?.members.find(
      (member) => member.userId === currentUserId,
    )?.role === MEMBER_ROLES.OWNER;

  return (
    <main className={styles.appShell}>
      <aside className={styles.rail}>
        <button className={styles.railAvatar} type="button" title="Profile">
          <span>{session.displayName.slice(0, 1).toUpperCase() || "U"}</span>
        </button>
        <button
          className={`${styles.railIcon} ${sidebarMode === "chats" ? styles.railIconActive : ""}`}
          type="button"
          title="Chats"
          onClick={() => {
            setSidebarMode("chats");
            setListSearchOpen(false);
            clearSearch();
            setFocusedMessageId(null);
          }}>
          <MessageCircle size={18} />
        </button>
        <button
          className={`${styles.railIcon} ${sidebarMode === "search" ? styles.railIconActive : ""}`}
          type="button"
          title="Search chats"
          onClick={() => {
            setSidebarMode("search");
          }}>
          <Search size={18} />
        </button>
        <button
          className={styles.railIcon}
          type="button"
          title={
            theme === "dark" ? "Switch to light mode" : "Switch to dark mode"
          }
          onClick={onToggleTheme}>
          {theme === "dark" ? <Sun size={18} /> : <Moon size={18} />}
        </button>
        <button
          className={`${styles.railIcon} ${styles.railIconDanger}`}
          type="button"
          title="Sign out"
          onClick={() => authStore.signOut()}>
          <LogOut size={18} />
        </button>
      </aside>

      {error ? (
        <button
          className={styles.toast}
          type="button"
          onClick={() => setError("")}>
          {error}
        </button>
      ) : null}

      <section className={styles.workspace}>
        <ConversationList
          conversations={
            sidebarMode === "chats" ? filteredConversations : conversations
          }
          allConversations={conversations}
          sidebarMode={sidebarMode}
          onlineCount={onlineCount}
          totalCount={connectedUsersCount}
          currentUserName={currentUserName}
          currentUserId={currentUserId}
          selectedId={selectedConversationId}
          onSelectConversation={async (conversation) => {
            const request = { conversationId: conversation.id, ready: false };
            setLatestScroll(request);
            setFocusedMessageId(null);
            await selectConversation(conversation);
            setLatestScroll((current) =>
              current === request ? { ...request, ready: true } : current,
            );
          }}
          onNewConversation={() => {
            setPickerMode("direct");
            setShowContactPicker(true);
          }}
          onDeleteConversation={({ conversation, permanent }) => {
            void deleteConversation(conversation, permanent);
          }}
          unreadByConversation={unreadByConversation}
          searchQuery={searchQuery}
          onSearchQueryChange={setSearchQuery}
          searchResults={searchResults}
          searchLoading={searchLoading}
          onSearchResultSelected={(result) => {
            setLatestScroll(null);
            setFocusedMessageId(result.messageId);
            setSidebarMode("chats");
            setListSearchOpen(false);

            clearSearch();
            const conversation = conversations.find(
              (item) => item.id === result.conversationId,
            );
            if (conversation) {
              void selectConversation(conversation);
            } else {
              console.log("converstion not found");
            }
          }}
          listSearchOpen={listSearchOpen}
          onSearchToggle={() => {
            setListSearchOpen((current) => {
              const next = !current;
              if (!next) {
                clearSearch();
              }
              return next;
            });
          }}
        />
        <ChatWindow
          conversation={selectedConversation}
          messages={selectedMessages}
          currentUserId={currentUserId}
          onSendMessage={async (content) => {
            const version = selectionVersion.current;
            const message = await sendMessage(content);
            // Check that you’re still in the same chat
            if (message && selectionVersion.current === version) {
              setLatestScroll({
                conversationId: message.conversationId,
                ready: true,
              });
            }
          }}
          onAddPeople={() => {
            setPickerMode("add");
            setShowContactPicker(true);
          }}
          onRenameGroup={renameGroup}
          onRemoveGroupMember={removeGroupMember}
          onBlockUser={(userId) => {
            void blockUser(userId);
          }}
          onUnblockUser={(userId) => {
            void unblockUser(userId);
          }}
          blockedByMe={isConversationBlocked(
            selectedConversation,
            currentUserId,
            blockedByUserId,
          )}
          focusMessageId={focusedMessageId}
          scrollToLatest={
            latestScroll?.ready &&
            latestScroll.conversationId === selectedConversationId
              ? latestScroll
              : null
          }
        />
      </section>

      {showContactPicker ? (
        <ContactPicker
          mode={pickerMode}
          canAssignOwner={canAssignOwner}
          excludedUserIds={pickerMode === "add" ? excludedPickerIds : []}
          onClose={() => setShowContactPicker(false)}
          onSelectUser={(selection) => {
            setShowContactPicker(false);
            void executePickedUser(selection, pickerMode);
          }}
        />
      ) : null}
    </main>
  );
}
