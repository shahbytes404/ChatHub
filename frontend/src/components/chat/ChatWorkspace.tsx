import { useMemo, useState } from "react";
import type {
  AuthResponse,
  Conversation,
  MessageSearchResult,
  PickerMode,
  SidebarMode,
  ThemeMode,
} from "../../core/models";
import { WorkspaceRail } from "./WorkspaceRail";
import { useChatWorkspace } from "../../hooks/useChatWorkspace";
import styles from "./ChatWorkspace.module.css";
import { ConversationList } from "./sidebar/ConversationList";
import { ChatWindow } from "./conversation/ChatWindow";
import { MEMBER_ROLES } from "../../core/constants";
import { ContactPicker } from "./contacts/ContactPicker";
import {
  getConversationTitle,
  isConversationBlocked,
} from "../../utils/conversation-utils";
import { useMessageSearch } from "../../hooks/useMessageSearch";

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
  const [focusedMessage, setFocusedMessage] =
    useState<MessageSearchResult | null>(null);
  const [latestScroll, setLatestScroll] = useState<{
    conversationId: string;
    ready: boolean;
  } | null>(null);

  const [listSearchOpen, setListSearchOpen] = useState(false);

  const [error, setError] = useState("");

  const currentUserId = session.userId;
  const currentUserName = session.displayName ?? "You";

  const [pickerMode, setPickerMode] = useState<PickerMode>("direct");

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
    selectedConversation,
    selectedConversationId,
    selectedMessages,
    messagePagingControls,
    selectConversation,
    connectedUsersCount,
    unreadByConversation,
    blockedByUserId,
    sendMessage,
    deleteConversation,
    executePickedUser,
    renameGroup,
    removeGroupMember,
    blockUser,
    unblockUser,
  } = useChatWorkspace({
    accessToken: session.accessToken,
    currentUserId,
    onError: setError,
  });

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

  const excludedPickerIds =
    selectedConversation?.members.map((member) => member.userId) ?? [];

  const canAssignOwner =
    selectedConversation?.members.find(
      (member) => member.userId === currentUserId,
    )?.role === MEMBER_ROLES.OWNER;

  const openLatestConversation = async (conversation: Conversation) => {
    const request = { conversationId: conversation.id, ready: false };
    setLatestScroll(request);
    setFocusedMessage(null);
    await selectConversation(conversation);
    // A later chat selection may have replaced this scroll request while the page was loading.
    setLatestScroll((current) =>
      current === request ? { ...request, ready: true } : current,
    );
  };

  return (
    <main className={styles.appShell}>
      <WorkspaceRail
        displayName={session.displayName}
        sidebarMode={sidebarMode}
        theme={theme}
        onToggleTheme={onToggleTheme}
        onShowChats={() => {
          setSidebarMode("chats");
          setListSearchOpen(false);
          clearSearch();
          setFocusedMessage(null);
        }}
        onShowSearch={() => setSidebarMode("search")}
      />

      {error ? (
        <button
          className={styles.toast}
          type="button"
          onClick={() => setError("")}
        >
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
            setFocusedMessage(null);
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
            const conversation = getConversation(result.conversationId);
            if (!conversation) {
              setError(
                "This search result's conversation is no longer available.",
              );
              return;
            }

            setLatestScroll(null);
            setFocusedMessage(result);
            setSidebarMode("chats");
            setListSearchOpen(false);

            clearSearch();
            void selectConversation(conversation, result);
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
          messagePagingControls={messagePagingControls}
          currentUserId={currentUserId}
          onSendMessage={async (content) => {
            const message = await sendMessage(content);
            if (!message) {
              return;
            }
            if (messagePagingControls.hasNewer && selectedConversation) {
              await openLatestConversation(selectedConversation);
              return;
            }
            setLatestScroll({
              conversationId: message.conversationId,
              ready: true,
            });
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
          focusedMessage={
            focusedMessage?.conversationId === selectedConversationId
              ? focusedMessage
              : null
          }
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
