import { useRef, useState } from "react";
import type { ChatMessage, Conversation, MessageSearchResult } from "../core/models";
import { chatApi } from "../core/chat-api";

interface UseMessagesOptions {
  getConversation: (conversationId: string) => Conversation | undefined;
  onUpdateConversationPreview: (
    conversationId: string,
    preview: string,
  ) => void;

  currentUserId: string | undefined;
  selectedConversationId: string | null;
  onError: (message: string) => void;
}

type HistoryLoading = "older" | "newer" | "search" | null;

interface HistoryState {
  nextBeforeSequence: number | null;
  nextAfterSequence: number | null;
  loading: HistoryLoading;
  loaded: boolean;
}

export interface MessageHistoryControls {
  hasOlder: boolean;
  hasNewer: boolean;
  loading: HistoryLoading;
  loadOlder: () => void;
  loadNewer: () => void;
}

const emptyHistory: HistoryState = {
  nextBeforeSequence: null,
  nextAfterSequence: null,
  loading: null,
  loaded: false,
};

export function useMessages({
  getConversation,
  onUpdateConversationPreview,
  currentUserId,
  selectedConversationId,
  onError,
}: UseMessagesOptions) {
  const [messagesByConversation, setMessagesByConversation] = useState<
    Record<string, ChatMessage[]>
  >({});
  const [historyByConversation, setHistoryByConversation] = useState<
    Record<string, HistoryState>
  >({});
  const requests = useRef(new Map<string, symbol>());

  const appendMessage = (
    message: ChatMessage,
    loadedConversation?: Conversation,
  ) => {
    const conversation =
      loadedConversation ?? getConversation(message.conversationId);

    if (!conversation) {
      return false;
    }

    const myself = conversation.members.find(
      (member) => member.userId === currentUserId,
    );
    const hiddenAfterSequence = myself?.hiddenAfterSequence ?? null;

    if (
      hiddenAfterSequence != null &&
      message.sequenceNumber <= hiddenAfterSequence
    ) {
      return false;
    }
    const existingMessages =
      messagesByConversation[message.conversationId] ?? [];

    const alreadyExists = existingMessages.some(
      (item) => item.id === message.id,
    );

    if (alreadyExists) {
      return false;
    }

    setMessagesByConversation((state) => {
      const existing = state[message.conversationId] ?? [];

      const visibleExisting =
        hiddenAfterSequence == null
          ? existing
          : existing.filter(
              (item) => item.sequenceNumber > hiddenAfterSequence,
            );

      if (visibleExisting.some((item) => item.id === message.id)) {
        return state;
      }

      return {
        ...state,
        [message.conversationId]: [...visibleExisting, message].sort(
          (left, right) => left.sequenceNumber - right.sequenceNumber,
        ),
      };
    });

    onUpdateConversationPreview(message.conversationId, message.content);

    return true;
  };

  const loadMessagePage = async (
    conversationId: string,
    options: {
      beforeSequence?: number;
      afterSequence?: number;
      target?: MessageSearchResult;
      signal?: AbortSignal;
    } = {},
  ) => {
    const { beforeSequence, afterSequence, target, signal } = options;
    const loadingOlder = beforeSequence !== undefined;
    const loadingNewer = afterSequence !== undefined;
    const extendingHistory = loadingOlder || loadingNewer;
    const direction = loadingOlder ? "older" : loadingNewer ? "newer" : null;
    if (extendingHistory && requests.current.has(conversationId)) {
      return;
    }

    // Only the request that still owns this chat can apply its response or clear loading state.
    const request = Symbol();
    requests.current.set(conversationId, request);
    const messagesAtStart = new Map(
      messagesByConversation[conversationId]?.map((message) => [
        message.id,
        message,
      ]),
    );
    setHistoryByConversation((state) => ({
      ...state,
      [conversationId]: {
        ...(state[conversationId] ?? emptyHistory),
        loading: target ? "search" : direction,
      },
    }));

    try {
      const page = await chatApi.messages(conversationId, {
        beforeSequence,
        afterSequence,
        aroundSequence: target?.sequenceNumber,
        signal,
      });
      if (signal?.aborted || requests.current.get(conversationId) !== request) {
        return;
      }

      const myself = getConversation(conversationId)?.members.find(
        (member) => member.userId === currentUserId,
      );
      const hiddenAfterSequence = myself?.hiddenAfterSequence ?? 0;
      const latestPageSequence = page.messages.at(-1)?.sequenceNumber ?? 0;
      // A regular forward page can return its last sequence even when there are no more pages.
      const nextAfter = target || (loadingNewer && page.hasMore)
        ? page.nextAfterSequence ?? null
        : null;

      setMessagesByConversation((state) => {
        const byId = new Map(
          page.messages.map((message) => [message.id, message]),
        );
        for (const message of state[conversationId] ?? []) {
          // Keep receipt updates and live arrivals made during the fetch.
          // A search page can also end before messages the cache already holds.
          const updatedDuringRequest =
            byId.has(message.id) && messagesAtStart.get(message.id) !== message;
          const followsPage =
            message.sequenceNumber > latestPageSequence &&
            (nextAfter !== null || !messagesAtStart.has(message.id));
          if (extendingHistory || updatedDuringRequest || followsPage) {
            byId.set(message.id, message);
          }
        }
        const messages = Array.from(byId.values())
          .filter((message) => message.sequenceNumber > hiddenAfterSequence)
          .sort((left, right) => left.sequenceNumber - right.sequenceNumber);
        return { ...state, [conversationId]: messages };
      });
      setHistoryByConversation((state) => ({
        ...state,
        [conversationId]: {
          nextBeforeSequence: loadingNewer
            ? state[conversationId].nextBeforeSequence
            : page.nextBeforeSequence ?? null,
          nextAfterSequence: loadingOlder
            ? state[conversationId].nextAfterSequence
            : nextAfter,
          loading: null,
          loaded: true,
        },
      }));
      if (
        target && !page.messages.some((message) =>
          message.id === target.messageId && message.sequenceNumber > hiddenAfterSequence,
        )
      ) {
        onError("This search result is no longer available in the conversation.");
      }
    } catch (requestError) {
      if (!signal?.aborted && requests.current.get(conversationId) === request) {
        const error = requestError as { message?: string };
        const fallback = target
          ? "Could not load the search result."
          : "Could not load messages.";
        onError(error.message ?? fallback);
      }
    } finally {
      if (requests.current.get(conversationId) === request) {
        requests.current.delete(conversationId);
        setHistoryByConversation((state) => ({
          ...state,
          [conversationId]: { ...state[conversationId], loading: null },
        }));
      }
    }
  };

  const loadMessages = async (
    conversationId: string,
    target: MessageSearchResult | undefined,
    signal: AbortSignal,
  ) => {
    const history = historyByConversation[conversationId];
    // A cached hit beyond the forward cursor is separated by an unloaded gap.
    if (
      target && history?.loaded &&
      (history.nextAfterSequence === null || target.sequenceNumber <= history.nextAfterSequence) &&
      messagesByConversation[conversationId]?.some(
        (message) => message.id === target.messageId,
      )
    ) {
      return;
    }
    await loadMessagePage(conversationId, { target, signal });
  };
  const selectedHistory = selectedConversationId
    ? historyByConversation[selectedConversationId] ?? emptyHistory
    : emptyHistory;
  const { nextBeforeSequence, nextAfterSequence, loading } = selectedHistory;
  const historyControls: MessageHistoryControls = {
    hasOlder: nextBeforeSequence !== null,
    hasNewer: nextAfterSequence !== null,
    loading,
    loadOlder: () => {
      if (selectedConversationId && nextBeforeSequence !== null) {
        void loadMessagePage(selectedConversationId, {
          beforeSequence: nextBeforeSequence,
        });
      }
    },
    loadNewer: () => {
      if (selectedConversationId && nextAfterSequence !== null) {
        void loadMessagePage(selectedConversationId, {
          afterSequence: nextAfterSequence,
        });
      }
    },
  };

  const removeConversationMessages = (conversationId: string) => {
    requests.current.delete(conversationId);
    setHistoryByConversation((state) => {
      const next = { ...state };
      delete next[conversationId];
      return next;
    });
    const messages = messagesByConversation[conversationId] ?? [];

    setMessagesByConversation((state) => {
      const next = { ...state };
      delete next[conversationId];
      return next;
    });

    return messages;
  };

  const cachedMessages = selectedConversationId
    ? (messagesByConversation[selectedConversationId] ?? [])
    : [];
  // Live messages can arrive beyond the history window. Reveal them once the gap is loaded.
  const selectedMessages = nextAfterSequence === null
    ? cachedMessages
    : cachedMessages.filter((message) => message.sequenceNumber <= nextAfterSequence);

  return {
    messagesByConversation,
    setMessagesByConversation,
    selectedMessages,
    historyControls,
    loadMessages,
    appendMessage,
    removeConversationMessages,
  };
}
