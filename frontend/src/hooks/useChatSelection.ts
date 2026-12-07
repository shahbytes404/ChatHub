import type { Conversation, MessageSearchResult } from "../core/models";
import { useEffect, useRef } from "react";

interface UseChatSelectionOptions {
  currentUserId: string | undefined;
  setSelectedConversationId: (conversationId: string | null) => void;
  loadMessages: (
    conversationId: string,
    target: MessageSearchResult | undefined,
    signal: AbortSignal,
  ) => Promise<void>;
  loadBlockStatus: (conversation: Conversation) => void | Promise<void>;
  onClearUnread: (conversationId: string) => void;
}

export function useChatSelection({
  setSelectedConversationId,
  loadMessages,
  loadBlockStatus,
  onClearUnread,
}: UseChatSelectionOptions) {
  // An AbortController is a cancel button for an operation that’s already running.
  // It has two parts:
  // • controller.signal is what you pass to the operation
  //    so it can listen for cancellation.
  // • controller.abort() sends the cancellation signal.
  //    Once aborted, that signal stays aborted,
  //    so each new request gets a fresh controller.
  const selection = useRef<AbortController | null>(null);

  useEffect(() => () => selection.current?.abort(), []);

  const selectConversation = async (
    conversation: Conversation,
    target?: MessageSearchResult,
  ) => {
    // Cancel the previous chat's initial load if the user switches before it finishes.
    selection.current?.abort();
    const request = new AbortController();
    selection.current = request;
    setSelectedConversationId(conversation.id);

    const messagesLoaded = loadMessages(
      conversation.id,
      target,
      request.signal,
    );
    void loadBlockStatus(conversation);
    onClearUnread(conversation.id);
    await messagesLoaded;
  };

  return {
    selectConversation,
  };
}
