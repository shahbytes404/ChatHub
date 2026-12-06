import { Users } from "lucide-react";
import type {
  ChatMessage,
  Conversation,
  MessageSearchResult,
} from "../../../core/models";
import type { MessageHistoryControls } from "../../../hooks/useMessages";
import { formatShortTime, randomColor } from "../../../utils/utils";
import {
  receiptGlyph,
  receiptStateForMessage,
} from "../../../utils/message-utils";
import styles from "./MessageFeed.module.css";
import { useEffect, useEffectEvent, useLayoutEffect, useRef } from "react";

interface MessageFeedProps {
  conversation: Conversation;
  messages: ChatMessage[];
  historyControls: MessageHistoryControls;
  onReadThrough: (conversationId: string, sequence: number) => void;
  currentUserId?: string;
  focusedMessage: MessageSearchResult | null;
  scrollToLatest: { conversationId: string } | null;
}

export function MessageFeed({
  conversation,
  messages,
  historyControls,
  onReadThrough,
  currentUserId,
  focusedMessage,
  scrollToLatest,
}: MessageFeedProps) {
  const feedRef = useRef<HTMLDivElement | null>(null);
  const followingTail = useRef(false);
  const displayedCatchUp = useRef(historyControls.catchUpVersion);
  // Track programmatic scrolls too, so their scroll events don't start another fetch.
  const lastScrollTop = useRef(0);
  const scrollAnchor = useRef<{ element: HTMLElement; top: number } | null>(
    null,
  );
  const { hasOlder, hasNewer, loading } = historyControls;

  const loadOlder = () => {
    if (!hasOlder || loading) {
      return;
    }

    const element =
      feedRef.current?.querySelector<HTMLElement>("[data-message-id]");
    if (element) {
      // Use the first rendered message as the anchor when older messages are inserted.
      scrollAnchor.current = {
        element,
        top: element.getBoundingClientRect().top,
      };
    }
    historyControls.loadOlder();
  };

  // A short page cannot produce a scroll event, so fill it automatically.
  const fillShortFeed = useEffectEvent(() => {
    const feed = feedRef.current;
    if (!feed || loading || feed.scrollHeight > feed.clientHeight) {
      return;
    }

    if (hasOlder) {
      loadOlder();
    } else if (hasNewer) {
      historyControls.loadNewer();
    }
  });

  const oldestSequence = messages[0]?.sequenceNumber;
  const newestSequence = messages.at(-1)?.sequenceNumber;
  useEffect(() => {
    if (hasOlder || hasNewer) {
      fillShortFeed();
    }
  }, [hasOlder, hasNewer, oldestSequence, newestSequence]);

  useLayoutEffect(() => {
    const feed = feedRef.current;
    const anchor = scrollAnchor.current;
    if (loading === "older" || !feed || !anchor) {
      return;
    }

    if (feed.contains(anchor.element)) {
      feed.scrollTop += anchor.element.getBoundingClientRect().top - anchor.top;
      lastScrollTop.current = feed.scrollTop;
    }
    scrollAnchor.current = null;
  }, [loading, messages]);

  useLayoutEffect(() => {
    const feed = feedRef.current;
    if (scrollToLatest && feed) {
      // scrollTop is how far the div has scrolled down.
      // scrollHeight is the full height of its content.
      // Setting scrollTop to scrollHeight asks the browser to scroll farther than it can,
      // so it stops at the bottom.
      feed.scrollTop = feed.scrollHeight;
      lastScrollTop.current = feed.scrollTop;
      followingTail.current = true;
    }
  }, [scrollToLatest]);

  useLayoutEffect(() => {
    const feed = feedRef.current;
    if (displayedCatchUp.current !== historyControls.catchUpVersion) {
      displayedCatchUp.current = historyControls.catchUpVersion;
      // Reconnecting should only scroll to the end for someone already following it.
      if (feed && followingTail.current && !hasNewer) {
        feed.scrollTop = feed.scrollHeight;
        lastScrollTop.current = feed.scrollTop;
      }
    }
  }, [hasNewer, historyControls.catchUpVersion]);

  const loadingSearchResult = loading === "search";
  const canFocusMessage = messages.some(
    (message) => message.id === focusedMessage?.messageId,
  );
  useLayoutEffect(() => {
    const feed = feedRef.current;
    if (!feed || !focusedMessage || !canFocusMessage || loadingSearchResult) {
      return;
    }

    const target = feed.querySelector<HTMLElement>(
      `[data-message-id="${focusedMessage.messageId}"]`,
    );
    if (target) {
      const { top, height } = target.getBoundingClientRect();
      const centeredTop =
        feed.getBoundingClientRect().top + (feed.clientHeight - height) / 2;
      feed.scrollTop += top - centeredTop;
      lastScrollTop.current = feed.scrollTop;
      followingTail.current = feed.scrollHeight - feed.clientHeight - feed.scrollTop <= 64;
    }
  }, [focusedMessage, canFocusMessage, loadingSearchResult]);

  const reportVisibleRead = useEffectEvent((visible: Set<HTMLElement>) => {
    if (!feedRef.current || document.visibilityState !== "visible") {
      return;
    }
    let through = 0;
    for (const element of visible) {
      const bounds = element.getBoundingClientRect();
      if (bounds.bottom > 0 && bounds.top < window.innerHeight) {
        through = Math.max(through, Number(element.dataset.messageSequence));
      }
    }
    if (through > 0) onReadThrough(conversation.id, through);
  });

  useEffect(() => {
    const feed = feedRef.current;
    if (!feed || !messages.length || loadingSearchResult) {
      return;
    }
    const visible = new Set<HTMLElement>();
    // Loaded history can be off-screen. Only queue a read for messages in the viewport.
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        const element = entry.target as HTMLElement;
        if (entry.isIntersecting && entry.intersectionRect.height > 0) visible.add(element);
        else visible.delete(element);
      }
      reportVisibleRead(visible);
    }, { root: feed, threshold: [0, 0.001] });
    feed.querySelectorAll("[data-message-sequence]").forEach((element) => observer.observe(element));
    const onVisibilityChange = () => reportVisibleRead(visible);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      observer.disconnect();
    };
  }, [messages, loadingSearchResult]);

  const loadingText = loading && {
    older: "Loading older messages…",
    newer: "Loading newer messages…",
    search: "Loading matching message…",
  }[loading];

  return (
    <div
      className={styles.messageFeed}
      ref={feedRef}
      onWheel={(event) => {
        const feed = event.currentTarget;
        if (loading) {
          return;
        }
        const distanceToBottom = feed.scrollHeight - feed.clientHeight - feed.scrollTop;
        if (event.deltaY < 0 && feed.scrollTop <= 0) {
          loadOlder();
        } else if (event.deltaY > 0 && hasNewer && distanceToBottom <= 1) {
          historyControls.loadNewer();
        }
      }}
      onScroll={(event) => {
        const feed = event.currentTarget;
        const distance = feed.scrollTop - lastScrollTop.current;
        lastScrollTop.current = feed.scrollTop;
        followingTail.current = feed.scrollHeight - feed.clientHeight - feed.scrollTop <= 64;
        const anchor = scrollAnchor.current;
        if (loading === "older" && anchor) {
          anchor.top = anchor.element.getBoundingClientRect().top;
        }
        if (loading) {
          return;
        }
        if (distance < 0 && feed.scrollTop <= 64) {
          loadOlder();
        } else if (distance > 0 && hasNewer &&
          feed.scrollHeight - feed.clientHeight - feed.scrollTop <= 64) {
          historyControls.loadNewer();
        }
      }}>
      {loadingText && (
        <div
          className={`${styles.loadingHistory} ${loading === "newer" ? styles.loadingNewer : ""}`}
          role="status">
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
              data-message-sequence={message.sequenceNumber}>
              <span>{message.content}</span>
            </article>
          ) : (
            <article
              key={message.id}
              className={`${styles.messageBubble} ${message.senderId === currentUserId ? styles.messageBubbleMine : ""} ${message.id === focusedMessage?.messageId ? styles.focusedMessage : ""}`}
              data-message-id={message.id}
              data-message-sequence={message.sequenceNumber}>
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
