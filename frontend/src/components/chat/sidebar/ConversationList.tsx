import { MessageCirclePlus, Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type {
  Conversation,
  DeleteConversationAction,
  MessageSearchResult,
  SidebarMode,
} from "../../../core/models";
import { ChatList } from "./ChatList";
import { SearchResultsList } from "./SearchResultsList";

import styles from "./ConversationList.module.css";

interface ConversationListProps {
  conversations: Conversation[];
  allConversations: Conversation[];
  sidebarMode: SidebarMode;
  selectedId: string | null;
  onlineCount: number | null;
  totalCount: number;
  currentUserId?: string;
  currentUserName: string;
  onSelectConversation: (conversation: Conversation) => void;
  onNewConversation: () => void;
  onDeleteConversation: (action: DeleteConversationAction) => void;
  unreadByConversation: Record<string, number>;
  searchQuery: string;
  onSearchQueryChange: (value: string) => void;
  listSearchOpen: boolean;
  onSearchToggle: () => void;
  searchResults: MessageSearchResult[];
  searchLoading: boolean;
  onSearchResultSelected: (result: MessageSearchResult) => void;
}

export function ConversationList({
  conversations,
  allConversations,
  sidebarMode,
  selectedId,
  onlineCount,
  totalCount,
  currentUserId,
  currentUserName,
  onSelectConversation,
  onNewConversation,
  onDeleteConversation,
  unreadByConversation,
  searchQuery,
  onSearchQueryChange,
  listSearchOpen,
  onSearchToggle,
  onSearchResultSelected,
  searchLoading,
  searchResults,
}: ConversationListProps) {
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const [deleteMenuConversationId, setDeleteMenuConversationId] = useState<
    string | null
  >(null);

  useEffect(() => {
    if (listSearchOpen || sidebarMode === "search") {
      searchInputRef.current?.focus();
    }
  }, [listSearchOpen, sidebarMode]);

  return (
    <aside className={styles.sidebar}>
      <header className={styles.sidebarHeader}>
        <div>
          <h2 className={styles.sidebarTitle}>{currentUserName}</h2>
          <p className="muted">
            {sidebarMode === "search"
              ? "Search across all messages"
              : onlineCount === null
                ? `${totalCount} contacts`
                : `${onlineCount} online of ${totalCount} contacts`}
          </p>
        </div>

        <div className={styles.sidebarActions}>
          {sidebarMode === "chats" && (
            <>
              <button
                className="icon-button"
                type="button"
                title="Search"
                onClick={onSearchToggle}>
                <Search size={18} />
              </button>
              <button
                className="icon-button accent"
                type="button"
                title="New chat"
                onClick={onNewConversation}>
                <MessageCirclePlus size={20} />
              </button>
            </>
          )}
        </div>
      </header>

      {(sidebarMode === "search" || listSearchOpen) && (
        <div className={styles.searchBox}>
          <Search size={16} />
          <input
            className={styles.searchInput}
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            placeholder={
              sidebarMode === "search"
                ? "Search messages"
                : "Search conversations"
            }
            onChange={(event) => onSearchQueryChange(event.target.value)}
          />
        </div>
      )}

      <div className={styles.conversationList}>
        {sidebarMode === "search" ? (
          <SearchResultsList
            conversations={allConversations}
            currentUserId={currentUserId}
            searchQuery={searchQuery}
            searchResults={searchResults}
            searchLoading={searchLoading}
            onSearchResultSelected={onSearchResultSelected}
          />
        ) : (
          <ChatList
            conversations={conversations}
            selectedId={selectedId}
            currentUserId={currentUserId}
            unreadByConversation={unreadByConversation}
            onSelectConversation={onSelectConversation}
            onDeleteConversation={onDeleteConversation}
            deleteMenuConversationId={deleteMenuConversationId}
            setDeleteMenuConversationId={setDeleteMenuConversationId}
          />
        )}
      </div>
    </aside>
  );
}
