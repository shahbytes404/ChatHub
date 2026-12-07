import { Users } from "lucide-react";
import type {
  ChatMessage,
  Conversation,
  MessagePagingControls,
  MessageSearchResult,
} from "../../../core/models";
import { formatShortTime, randomColor } from "../../../utils/utils";
import {
  receiptGlyph,
  receiptStateForMessage,
} from "../../../utils/message-utils";
import styles from "./MessageFeed.module.css";
import { useMessageFeedScroll } from "../../../hooks/useMessageFeedScroll.ts";
import {
  type UIEvent,
  useEffect,
  useEffectEvent,
  type WheelEvent,
} from "react";
import { useRef } from "react";

const PAGE_LOAD_THRESHOLD_PX = 64;

interface MessageFeedProps {
  conversation: Conversation;
  messages: ChatMessage[];
  messagePagingControls: MessagePagingControls;
  currentUserId?: string;
  focusedMessage: MessageSearchResult | null;
  scrollToLatest: { conversationId: string } | null;
}

export function MessageFeed({
  conversation,
  messages,
  messagePagingControls,
  currentUserId,
  focusedMessage,
  scrollToLatest,
}: MessageFeedProps) {
  const feedRef = useRef<HTMLDivElement | null>(null);
  const scrollAnchor = useRef<{ element: HTMLElement; top: number } | null>(
    null,
  );
  // lastScrollTop.current remembers the chat feed’s last saved scroll position.
  // That’s how many pixels the feed had already scrolled down from its own top.
  const lastScrollTop = useRef(0);
  const { hasOlder, hasNewer, loading } = messagePagingControls;

  useMessageFeedScroll({
    feedRef,
    scrollAnchorRef: scrollAnchor,
    lastScrollTopRef: lastScrollTop,
    messages,
    loading,
    focusedMessage,
    scrollToLatest,
  });

  const loadOlder = () => {
    if (!hasOlder || loading) {
      return;
    }
    // When loading older messages,
    // we want to keep the scroll position anchored to the first message that was visible before the load.
    // We do this by finding the first message in the feed
    // and recording its position relative to the viewport.
    // After the older messages are loaded, we can scroll back to that position.
    const element =
      feedRef.current?.querySelector<HTMLElement>("[data-message-id]");
    if (element) {
      // Use the first rendered message as the anchor when older messages are inserted.
      scrollAnchor.current = {
        element,
        top: element.getBoundingClientRect().top,
      };
    }
    messagePagingControls.loadOlder();
  };

  const fillShortFeed = useEffectEvent(() => {
    const feed = feedRef.current;
    if (!feed || loading || feed.scrollHeight > feed.clientHeight) {
      return;
    }

    if (hasOlder) {
      loadOlder();
    } else if (hasNewer) {
      messagePagingControls.loadNewer();
    }
  });

  const oldestSequence = messages[0]?.sequenceNumber;
  const newestSequence = messages.at(-1)?.sequenceNumber;

  useEffect(() => {
    if (hasOlder || hasNewer) {
      fillShortFeed();
    }
  }, [hasOlder, hasNewer, oldestSequence, newestSequence]);

  const handleWheel = ({
    currentTarget: feed,
    deltaY,
  }: WheelEvent<HTMLDivElement>) => {
    if (loading) {
      return;
    }

    // event.deltaY tells you which way the mouse wheel or trackpad is trying to scroll vertically:
    if (deltaY < 0 && hasOlder && feed.scrollTop <= 0) {
      loadOlder();
      return;
    }

    if (deltaY > 0 && hasNewer) {
      const distanceToBottom =
        feed.scrollHeight - feed.clientHeight - feed.scrollTop;
      if (distanceToBottom <= 1) {
        messagePagingControls.loadNewer();
      }
    }
  };

  const handleScroll = ({ currentTarget: feed }: UIEvent<HTMLDivElement>) => {
    const scrollTop = feed.scrollTop;
    const scrollDelta = scrollTop - lastScrollTop.current;
    lastScrollTop.current = scrollTop;

    const anchor = scrollAnchor.current;
    if (loading === "older" && anchor) {
      anchor.top = anchor.element.getBoundingClientRect().top;
    }
    if (loading) {
      return;
    }

    if (scrollDelta < 0 && scrollTop <= PAGE_LOAD_THRESHOLD_PX) {
      loadOlder();
    } else if (scrollDelta > 0 && hasNewer) {
      const distanceToBottom =
        feed.scrollHeight - feed.clientHeight - scrollTop;
      if (distanceToBottom <= PAGE_LOAD_THRESHOLD_PX) {
        messagePagingControls.loadNewer();
      }
    }
  };

  const loadingText =
    loading &&
    {
      older: "Loading older messages…",
      newer: "Loading newer messages…",
      search: "Loading matching message…",
    }[loading];

  return (
    <div
      className={styles.messageFeed}
      ref={feedRef}
      onWheel={handleWheel}
      onScroll={handleScroll}
    >
      {loadingText && (
        <div
          className={`${styles.loadingMessagePage} ${loading === "newer" ? styles.loadingNewer : ""}`}
        >
          {loadingText}
        </div>
      )}
      {messages.length ? (
        messages.map((message) =>
          message.type === "SYSTEM" ? (
            <article
              key={message.id}
              className={`${styles.systemBubble} ${message.id === focusedMessage?.messageId ? styles.focusedMessage : ""}`}
              data-message-id={message.id}
              data-message-sequence={message.sequenceNumber}
            >
              <span>{message.content}</span>
            </article>
          ) : (
            <article
              key={message.id}
              className={`${styles.messageBubble} ${message.senderId === currentUserId ? styles.messageBubbleMine : ""}`}
              data-message-id={message.id}
              data-message-sequence={message.sequenceNumber}
            >
              {conversation.type === "GROUP" &&
              message.senderId !== currentUserId ? (
                <div
                  className={styles.senderName}
                  style={{ color: randomColor(message.senderId) }}
                >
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
                    }`}
                  >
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
