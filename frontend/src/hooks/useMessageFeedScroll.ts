import { useLayoutEffect } from "react";
import type { RefObject } from "react";
import type {
  ChatMessage,
  MessagePagingControls,
  MessageSearchResult,
} from "../core/models.ts";

interface MessageFeedScrollOptions {
  feedRef: RefObject<HTMLDivElement | null>;
  scrollAnchorRef: RefObject<{ element: HTMLElement; top: number } | null>;
  lastScrollTopRef: RefObject<number>;
  messages: ChatMessage[];
  loading: MessagePagingControls["loading"];
  focusedMessage: MessageSearchResult | null;
  scrollToLatest: { conversationId: string } | null;
}

export function useMessageFeedScroll({
  feedRef,
  scrollAnchorRef,
  lastScrollTopRef,
  messages,
  loading,
  focusedMessage,
  scrollToLatest,
}: MessageFeedScrollOptions) {
  // Load older messages and keep your place
  useLayoutEffect(() => {
    const feed = feedRef.current;
    const anchor = scrollAnchorRef.current;
    if (loading === "older" || !feed || !anchor) {
      return;
    }

    if (feed.contains(anchor.element)) {
      // Adjust by how far the anchored message moved after older messages were inserted.
      feed.scrollTop += anchor.element.getBoundingClientRect().top - anchor.top;
      lastScrollTopRef.current = feed.scrollTop;
    }
    scrollAnchorRef.current = null;
  }, [feedRef, scrollAnchorRef, lastScrollTopRef, loading, messages]);

  // Open a chat and jump to the latest message
  useLayoutEffect(() => {
    const feed = feedRef.current;
    if (scrollToLatest && feed) {
      // The browser clamps this to the maximum scroll position.
      feed.scrollTop = feed.scrollHeight;
      lastScrollTopRef.current = feed.scrollTop;
    }
  }, [feedRef, lastScrollTopRef, scrollToLatest]);

  const loadingSearchResult = loading === "search";
  const canFocusMessage = messages.some(
    (message) => message.id === focusedMessage?.messageId,
  );

  // Open a search result and center it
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
      lastScrollTopRef.current = feed.scrollTop;
    }
  }, [
    feedRef,
    lastScrollTopRef,
    focusedMessage,
    canFocusMessage,
    loadingSearchResult,
  ]);
}
