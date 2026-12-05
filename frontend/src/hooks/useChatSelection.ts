import { useEffect, useRef } from "react";
import type { Conversation, MessageSearchResult } from "../core/models";

interface UseChatSelectionOptions {
  setSelectedConversationId: (conversationId: string | null) => void;
  loadMessages: (
    conversationId: string,
    target: MessageSearchResult | undefined,
    signal: AbortSignal,
  ) => Promise<void>;
  loadBlockStatus: (conversation: Conversation) => void | Promise<void>;
}

export function useChatSelection({
  setSelectedConversationId,
  loadMessages,
  loadBlockStatus,
}: UseChatSelectionOptions) {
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

    const messagesLoaded = loadMessages(conversation.id, target, request.signal);
    void loadBlockStatus(conversation);
    await messagesLoaded;
  };

  return {
    selectConversation,
  };
}
