import { useCallback, useRef, useState } from "react";
import type { Conversation, ConversationReadProgress } from "../core/models";
import { chatApi } from "../core/chat-api";
import { mergeLocalReadProgress } from "../utils/conversation-utils";

interface useConversationOptions {
  currentUserId: string | undefined;
  onError: (message: string) => void;
}

export function useConversations({
  currentUserId,
  onError,
}: useConversationOptions) {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const listRequests = useRef({ started: 0, applied: 0 });

  const getConversation = (
    conversationId: string,
  ): Conversation | undefined => {
    return conversations.find(
      (conversation) => conversation.id === conversationId,
    );
  };

  const loadConversations = useCallback(async () => {
    if (!currentUserId) {
      return;
    }

    const request = ++listRequests.current.started;
    try {
      const loaded = await chatApi.conversations();
      if (request < listRequests.current.applied) {
        return loaded;
      }
      listRequests.current.applied = request;

      setConversations((prevConv) =>
        loaded.map((conversation) => {
          const existingConv = prevConv.find(
            (item) => item.id === conversation.id,
          );

          return mergeLocalReadProgress(
            conversation,
            existingConv,
            currentUserId,
          );
        }),
      );

      return loaded;
    } catch (requestError) {
      const apiError = requestError as {
        error?: {
          message?: string;
        };
      };

      onError(apiError.error?.message ?? "Could not load conversations");

      return undefined;
    }
  }, [currentUserId, onError]);

  // used in chat realtime, and chat actions
  const upsertConversations = (conversation: Conversation) => {
    setConversations((prevConv) => {
      const existing = prevConv.find((item) => item.id === conversation.id);

      // A conversation update can arrive before the server has saved our latest read receipt.
      const merged = mergeLocalReadProgress(
        conversation,
        existing,
        currentUserId,
      );

      // Insert
      if (!existing) {
        return [merged, ...prevConv];
      }

      // now update
      return prevConv.map((item) =>
        item.id === conversation.id ? merged : item,
      );
    });
  };

  const updateConversationPreview = (
    conversationId: string,
    preview: string,
  ) => {
    setConversations((items) =>
      items.map((conversation) =>
        conversation.id === conversationId
          ? {
              ...conversation,
              latestMessagePreview: preview,
            }
          : conversation,
      ),
    );
  };

  const applyReadProgress = (progress: ConversationReadProgress) => {
    if (!currentUserId) {
      return;
    }

    setConversations((items) =>
      items.map((conversation) => {
        if (conversation.id !== progress.conversationId) {
          return conversation;
        }

        const member = conversation.members.find(({ userId }) => userId === currentUserId);
        // HTTP responses and events from other sessions can arrive out of order.
        if (!member || member.lastReadSequence > progress.lastReadSequence || (
          member.lastReadSequence === progress.lastReadSequence &&
          (conversation.unreadThroughSequence ?? 0) > progress.unreadThroughSequence
        )) {
          return conversation;
        }

        return {
          ...conversation,
          unreadCount: progress.unreadCount,
          unreadThroughSequence: progress.unreadThroughSequence,
          members: conversation.members.map((member) =>
            member.userId === currentUserId
              ? {
                  ...member,
                  lastReadSequence: progress.lastReadSequence,
                }
              : member,
          ),
        };
      }),
    );
  };

  const removeConversation = (conversationId: string) => {
    setConversations((prevConv) =>
      prevConv.filter((conv) => conv.id !== conversationId),
    );
  };

  // during sign out
  const clearConversations = () => {
    setConversations([]);
  };

  return {
    conversations,
    getConversation,
    loadConversations,
    clearConversations,
    upsertConversations,
    removeConversation,
    updateConversationPreview,
    applyReadProgress,
  };
}
