import { useCallback, useEffect, useRef, useState } from "react";
import type { Conversation, ConversationReadProgress } from "../core/models";
import { chatApi } from "../core/chat-api";
import { mergeLocalReadProgress } from "../utils/conversation-utils";

interface useConversationOptions {
  currentUserId: string | undefined;
  onError: (message: string) => void;
}

function withReadProgress(conversation: Conversation, userId: string, progress?: ConversationReadProgress) {
  const member = conversation.members.find((item) => item.userId === userId);
  if (!progress || !member || member.lastReadSequence > progress.lastReadSequence || (
    member.lastReadSequence === progress.lastReadSequence &&
    (conversation.unreadThroughSequence ?? 0) > progress.unreadThroughSequence
  )) {
    return conversation;
  }

  return {
    ...conversation,
    unreadCount: progress.unreadCount,
    unreadThroughSequence: progress.unreadThroughSequence,
    members: conversation.members.map((item) => item === member
      ? { ...item, lastReadSequence: progress.lastReadSequence }
      : item),
  };
}

export function useConversations({
  currentUserId,
  onError,
}: useConversationOptions) {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const listRequests = useRef({ started: 0, applied: 0 });
  const readProgressByConversation = useRef(new Map<string, ConversationReadProgress>());
  useEffect(() => {
    const snapshots = readProgressByConversation.current;
    return () => snapshots.clear();
  }, [currentUserId]);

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

          const merged = mergeLocalReadProgress(
            conversation,
            existingConv,
            currentUserId,
          );
          const progress = readProgressByConversation.current.get(conversation.id);
          const snapshotRead = conversation.members.find(({ userId }) => userId === currentUserId)?.lastReadSequence ?? 0;
          return progress && progress.lastReadSequence > snapshotRead
            ? withReadProgress(merged, currentUserId, progress)
            : merged;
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
      const current = currentUserId && !existing
        ? withReadProgress(conversation, currentUserId, readProgressByConversation.current.get(conversation.id))
        : conversation;
      const merged = mergeLocalReadProgress(
        current,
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

    const previous = readProgressByConversation.current.get(progress.conversationId);
    if (previous && (previous.lastReadSequence > progress.lastReadSequence || (
      previous.lastReadSequence === progress.lastReadSequence &&
      previous.unreadThroughSequence > progress.unreadThroughSequence
    ))) {
      return;
    }

    // A restored receipt can finish before the conversation list returns its snapshot.
    readProgressByConversation.current.set(progress.conversationId, progress);
    setConversations((items) => items.map((conversation) => conversation.id === progress.conversationId
      ? withReadProgress(conversation, currentUserId, progress)
      : conversation));
  };

  const removeConversation = (conversationId: string) => {
    readProgressByConversation.current.delete(conversationId);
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
