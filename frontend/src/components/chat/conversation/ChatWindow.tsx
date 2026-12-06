import { Send, Users } from "lucide-react";
import type {
  ChatMessage,
  Conversation,
  MessageSearchResult,
} from "../../../core/models";
import type { MessageHistoryControls } from "../../../hooks/useMessages";
import { useMemo, useState } from "react";
import { getConversationTitle } from "../../../utils/conversation-utils";
import type { ChatStatus } from "../../../utils/presence-utils";
import { MessageFeed } from "./MessageFeed";
import { ChatToolbar } from "./ChatToolbar";
import type { SubmitEvent } from "react";
import styles from "./ChatWindow.module.css";

interface ChatWindowProps {
  conversation: Conversation | null;
  messages: ChatMessage[];
  historyControls: MessageHistoryControls;
  currentUserId?: string;
  onSendMessage: (content: string) => void;
  onTypingChange: (hasText: boolean) => void;
  chatStatus: ChatStatus | null;
  onReadThrough: (conversationId: string, sequence: number) => void;
  onAddPeople: () => void;
  onRenameGroup: (
    conversationId: string,
    title: string | null,
  ) => Promise<boolean>;
  onRemoveGroupMember: (
    conversationId: string,
    userId: string,
  ) => Promise<boolean>;
  onBlockUser: (userId: string) => void;
  onUnblockUser: (userId: string) => void;
  blockedByMe: boolean;
  focusedMessage: MessageSearchResult | null;
  scrollToLatest: { conversationId: string } | null;
}

export function ChatWindow({
  conversation,
  messages,
  historyControls,
  currentUserId,
  onSendMessage,
  onTypingChange,
  chatStatus,
  onReadThrough,
  onAddPeople,
  onRenameGroup,
  onRemoveGroupMember,
  onBlockUser,
  onUnblockUser,
  blockedByMe,
  focusedMessage,
  scrollToLatest,
}: ChatWindowProps) {
  const [draft, setDraft] = useState("");

  const title = useMemo(() => {
    if (!conversation) {
      return "";
    }
    return getConversationTitle(conversation, currentUserId);
  }, [conversation, currentUserId]);

  const canSendMessages =
    !!conversation && !(conversation.type === "DIRECT" && blockedByMe);

  const sendDraft = () => {
    const content = draft.trim();
    if (!content || !canSendMessages) {
      return;
    }
    onSendMessage(content);
    onTypingChange(false);
    setDraft("");
  };

  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    sendDraft();
  };

  if (!conversation) {
    return (
      <section className={styles.chatEmpty}>
        <Users size={42} />
        <h2>Select a conversation</h2>
        <p className="muted">Create a chat or open one from the list.</p>
      </section>
    );
  }

  const headerTitle = (
    <div className={styles.chatTitle}>
      <span className="avatar large">
        {title.slice(0, 1).toUpperCase() || "C"}
      </span>
      <div className={styles.chatTitleCopy}>
        <h2 className={styles.chatName}>{title}</h2>
        {chatStatus && (
          <p className={`${styles.chatStatus} ${chatStatus.active ? styles.chatStatusActive : ""}`}>
            {chatStatus.text}
          </p>
        )}
      </div>
    </div>
  );

  return (
    <section className={styles.chatPane}>
      <ChatToolbar
        key={conversation.id}
        conversation={conversation}
        currentUserId={currentUserId}
        onAddPeople={onAddPeople}
        onRename={(title) => onRenameGroup(conversation.id, title)}
        onRemoveMember={(userId) =>
          onRemoveGroupMember(conversation.id, userId)
        }
        onBlockUser={onBlockUser}
        onUnblockUser={onUnblockUser}
        blockedByMe={blockedByMe}>
        {headerTitle}
      </ChatToolbar>

      {/* Reset the feed on chat switches and keep its key distinct from the toolbar's. */}
      <MessageFeed
        key={`messages-${conversation.id}`}
        conversation={conversation}
        messages={messages}
        historyControls={historyControls}
        onReadThrough={onReadThrough}
        currentUserId={currentUserId}
        focusedMessage={focusedMessage}
        scrollToLatest={scrollToLatest}
      />

      <form className={styles.composer} onSubmit={submit}>
        <textarea
          className={styles.composerInput}
          rows={1}
          placeholder="Message"
          value={draft}
          disabled={!canSendMessages}
          onChange={(event) => {
            const value = event.target.value;
            setDraft(value);
            onTypingChange(Boolean(value.trim()));
          }}
          onBlur={() => onTypingChange(false)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              sendDraft();
            }
          }}
        />
        <button
          className={styles.sendButton}
          type="submit"
          title="Send message"
          disabled={!draft.trim() || !canSendMessages}>
          <Send size={20} />
        </button>
      </form>
    </section>
  );
}
