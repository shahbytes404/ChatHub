import { useMemo } from "react";
import type { Conversation, MessageSearchResult } from "../../../core/models";
import { getConversationTitle } from "../../../utils/conversation-utils";
import { formatShortTime, highlightText } from "../../../utils/utils";

import styles from "./ConversationList.module.css";
import searchStyles from "./SearchResultsList.module.css";

interface SearchResultsListProps {
  conversations: Conversation[];
  currentUserId?: string;
  searchQuery: string;
  searchResults: MessageSearchResult[];
  searchLoading: boolean;
  onSearchResultSelected: (result: MessageSearchResult) => void;
}

export function SearchResultsList({
  conversations,
  currentUserId,
  searchQuery,
  searchResults,
  searchLoading,
  onSearchResultSelected,
}: SearchResultsListProps) {
  const conversationById = useMemo(
    () =>
      new Map(
        conversations.map((conversation) => [conversation.id, conversation]),
      ),
    [conversations],
  );

  return (
    <div className="search-results">
      {searchLoading ? (
        <p className="empty-state">Searching messages...</p>
      ) : searchResults?.length ? (
        searchResults.map((result) => {
          const conversation = conversationById.get(result.conversationId);
          const title = conversation
            ? getConversationTitle(conversation, currentUserId)
            : "Conversation";

          return (
            <button
              key={result.messageId}
              className={styles.conversationRow}
              type="button"
              onClick={() => onSearchResultSelected(result)}>
              <span className="avatar">
                {title.slice(0, 1).toUpperCase() || "C"}
              </span>
              <span className={`${styles.conversationCopy} ${searchStyles.searchResultMark}`}>
                <span className={styles.conversationTopline}>
                  <strong
                    className={styles.conversationName}
                    dangerouslySetInnerHTML={{
                      __html: highlightText(title, searchQuery),
                    }}
                  />
                  <span className={styles.conversationTime}>
                    {formatShortTime(result.createdAt)}
                  </span>
                </span>
                <small
                  className={`${styles.conversationPreview} muted`}
                  dangerouslySetInnerHTML={{
                    __html: highlightText(result.content, searchQuery),
                  }}
                />
              </span>
            </button>
          );
        })
      ) : (
        <p className="empty-state">
          {searchQuery.trim()
            ? "No message matches found."
            : "Type to search messages."}
        </p>
      )}
    </div>
  );
}
