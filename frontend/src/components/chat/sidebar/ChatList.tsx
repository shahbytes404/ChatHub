import { Trash2 } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import type {
  Conversation,
  DeleteConversationAction,
} from "../../../core/models";
import { getConversationTitle } from "../../../utils/conversation-utils";
import { formatShortTime } from "../../../utils/utils";

import styles from "./ConversationList.module.css";
import chatStyles from "./ChatList.module.css";

interface ChatListProps {
  conversations: Conversation[];
  selectedId: string | null;
  currentUserId?: string;
  unreadByConversation: Record<string, number>;
  onSelectConversation: (conversation: Conversation) => void;
  onDeleteConversation: (action: DeleteConversationAction) => void;
  deleteMenuConversationId: string | null;
  setDeleteMenuConversationId: Dispatch<SetStateAction<string | null>>;
}

export function ChatList({
  conversations,
  selectedId,
  currentUserId,
  unreadByConversation,
  onSelectConversation,
  onDeleteConversation,
  deleteMenuConversationId,
  setDeleteMenuConversationId,
}: ChatListProps) {
  if (!conversations.length) {
    return <p className="empty-state">No conversations yet.</p>;
  }

  return conversations.map((conversation) => {
    const title = getConversationTitle(conversation, currentUserId);
    const unreadCount = unreadByConversation[conversation.id] ?? 0;
    const canDeletePermanently =
      conversation.type === "GROUP" &&
      conversation.members.find((member) => member.userId === currentUserId)
        ?.role === "OWNER";

    return (
      <div
        key={conversation.id}
        className={`${styles.conversationRow} ${conversation.id === selectedId ? styles.conversationRowActive : ""}`}
        tabIndex={0}
        onClick={() => onSelectConversation(conversation)}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            onSelectConversation(conversation);
          }
        }}
      >
        <span className="avatar">{title.slice(0, 1).toUpperCase() || "C"}</span>
        <span className={`${styles.conversationCopy} ${chatStyles.copy}`}>
          <span className={styles.conversationTopline}>
            <strong className={styles.conversationName}>{title}</strong>
            <span className={styles.conversationTime}>
              {formatShortTime(conversation.createdAt)}
            </span>
          </span>
          <span className={chatStyles.previewRow}>
            <small className={`${styles.conversationPreview} muted`}>
              {conversation.latestMessagePreview || "No messages yet"}
            </small>
            {unreadCount > 0 && (
              <span
                className={chatStyles.unreadBadge}
                title={`${unreadCount} unread ${unreadCount === 1 ? "message" : "messages"}`}
              >
                {unreadCount}
              </span>
            )}
          </span>
        </span>
        <span className={styles.rowActions}>
          <button
            className="icon-button danger ghost"
            type="button"
            title="Delete conversation"
            onClick={(event) => {
              event.stopPropagation();
              if (!canDeletePermanently) {
                onDeleteConversation({ conversation, permanent: false });
                return;
              }
              setDeleteMenuConversationId((current) =>
                current === conversation.id ? null : conversation.id,
              );
            }}
          >
            <Trash2 size={17} />
          </button>

          {deleteMenuConversationId === conversation.id &&
          canDeletePermanently ? (
            <div
              className={styles.deleteMenu}
              onClick={(event) => event.stopPropagation()}
            >
              <button
                type="button"
                className={styles.deleteMenuItem}
                onClick={() => {
                  setDeleteMenuConversationId(null);
                  onDeleteConversation({ conversation, permanent: false });
                }}
              >
                Delete conversation
              </button>
              <button
                type="button"
                className={`${styles.deleteMenuItem} ${styles.deleteMenuItemDanger}`}
                onClick={() => {
                  setDeleteMenuConversationId(null);
                  onDeleteConversation({ conversation, permanent: true });
                }}
              >
                Delete group
              </button>
            </div>
          ) : null}
        </span>
      </div>
    );
  });
}
