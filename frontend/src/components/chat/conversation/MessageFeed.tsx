import { Users } from "lucide-react";
import type { ChatMessage, Conversation } from "../../../core/models";
import { formatShortTime, randomColor } from "../../../utils/utils";
import {
  receiptGlyph,
  receiptStateForMessage,
} from "../../../utils/message-utils";
import styles from "./MessageFeed.module.css";
import { useEffect, useLayoutEffect, useRef } from "react";

interface MessageFeedProps {
  conversation: Conversation;
  messages: ChatMessage[];
  currentUserId?: string;
  focusMessageId: string | null;
  scrollToLatest: { conversationId: string } | null;
}

export function MessageFeed({
  conversation,
  messages,
  currentUserId,
  focusMessageId,
  scrollToLatest,
}: MessageFeedProps) {
  const feedRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    const feed = feedRef.current;
    if (scrollToLatest && feed) {
      // scrollTop is how far the div has scrolled down.
      // scrollHeight is the full height of its content.
      // Setting scrollTop to scrollHeight asks the browser to scroll farther than it can,
      // so it stops at the bottom.
      feed.scrollTop = feed.scrollHeight;
    }
  }, [scrollToLatest]);

  useEffect(() => {
    if (!focusMessageId) {
      return;
    }

    const feed = feedRef.current;
    const target = feed?.querySelector<HTMLElement>(
      `[data-message-id="${focusMessageId}"]`,
    );
    target?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [focusMessageId]);

  return (
    <div className={styles.messageFeed} ref={feedRef}>
      {messages.length ? (
        messages.map((message) =>
          message.type === "SYSTEM" ? (
            <article
              key={message.id}
              className={styles.systemBubble}
              data-message-id={message.id}>
              <span>{message.content}</span>
            </article>
          ) : (
            <article
              key={message.id}
              className={`${styles.messageBubble} ${message.senderId === currentUserId ? styles.messageBubbleMine : ""}`}
              data-message-id={message.id}>
              {conversation.type === "GROUP" &&
              message.senderId !== currentUserId ? (
                <div
                  className={styles.senderName}
                  style={{ color: randomColor(message.senderId) }}>
                  {conversation.members.find(
                    (member) => member.userId === message.senderId,
                  )?.displayName ?? "Unknown"}
                </div>
              ) : null}
              <p className={styles.messageText}>{message.content}</p>
              <time className={styles.messageMeta}>
                {formatShortTime(message.createdAt)}
                {message.senderId === currentUserId ? (
                  <span
                    className={`${styles.receipt} ${
                      receiptStateForMessage(message, currentUserId) === "READ"
                        ? styles.receiptRead
                        : ""
                    }`}>
                    {receiptGlyph(
                      receiptStateForMessage(message, currentUserId),
                    )}
                  </span>
                ) : null}
              </time>
            </article>
          ),
        )
      ) : (
        <div className={styles.welcomePanel}>
          <Users size={32} />
          <h3>Start the conversation</h3>
          <p className="muted">
            Messages, typing indicators, and group changes will update here.
          </p>
        </div>
      )}
    </div>
  );
}
