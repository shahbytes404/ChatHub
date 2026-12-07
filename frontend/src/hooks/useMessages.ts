import { useRef, useState } from "react";
import type {
  ChatMessage,
  Conversation,
  ErrorResponse,
  LoadMessagePageOptions,
  MergeMessagePageOptions,
  MessagePage,
  MessagePageRequest,
  MessagePagingControls,
  MessagePagingState,
  MessageSearchResult,
} from "../core/models";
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

// now that the server sent a batch of messages, what should the chat show?
function mergeMessagePage({
  pageMessages,
  cachedMessages,
  messagesAtStart,
  keepExistingMessages,
  keepCachedMessagesAfterPage,
  hiddenAfterSequence,
}: MergeMessagePageOptions) {
  // A Map holds one value per key, so if the server and the cache both have message 95,
  // the function can choose which copy to keep.
  const pageMessagesById = new Map(
    pageMessages.map((message) => [message.id, message]),
  );

  const lastPageSequence = pageMessages.at(-1)?.sequenceNumber ?? 0;

  for (const message of cachedMessages) {
    const messageAtStart = messagesAtStart.get(message.id);

    // Keep receipt updates made while the page was loading.
    const updatedDuringRequest =
      pageMessagesById.has(message.id) && messageAtStart !== message;

    // Keep live arrivals after this page. If there's a newer page, also keep
    // messages that were already cached after this one.
    const keepLaterMessage =
      message.sequenceNumber > lastPageSequence &&
      (keepCachedMessagesAfterPage || messageAtStart === undefined);

    if (keepExistingMessages || updatedDuringRequest || keepLaterMessage) {
      pageMessagesById.set(message.id, message);
    }
  }

  return Array.from(pageMessagesById.values())
    .filter((message) => message.sequenceNumber > hiddenAfterSequence)
    .sort((left, right) => left.sequenceNumber - right.sequenceNumber);
}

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
  const [messagePagingByConversation, setMessagePagingByConversation] =
    useState<Record<string, MessagePagingState>>({});
  const requests = useRef(new Map<string, symbol>());

  const emptyMessagePagingState: MessagePagingState = {
    nextBeforeSequence: null,
    nextAfterSequence: null,
    loading: null,
    loaded: false,
  };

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

  // prepares one conversation for a fetch.
  // It answers “Can this request start?”
  // and, if yes,
  // gives loadMessagePage the information it will need when the server responds.
  const startMessagePageRequest = (
    conversationId: string,
    { beforeSequence, afterSequence, target }: LoadMessagePageOptions,
  ): MessagePageRequest | undefined => {
    // Are we loading older or newer messages,
    // and is there already a request running for this conversation?
    /*
    For example,
    imagine you scroll up twice while the first batch of older messages is still loading.
    The second call exits early.
    A search result or a latest-page load can start while another request is active,
     because those calls supply neither beforeSequence nor afterSequence.
    The check is per conversation, so a request for Chat A has no effect on Chat B.
     */
    const requestedOlder = beforeSequence !== undefined;
    const requestedNewer = afterSequence !== undefined;
    if (
      (requestedOlder || requestedNewer) &&
      requests.current.has(conversationId)
    ) {
      return;
    }

    // Symbol() creates a unique value every time it runs.
    // Think of it as a ticket number.
    // The requests map holds one current ticket per conversation.
    const token = Symbol();
    requests.current.set(conversationId, token);

    /*
    The lookup saves the message objects as they were when the request began. Imagine message 42 was cached as delivered. While the fetch is running, a receipt update replaces it in the cache with a new object marked read. When the response comes back, the merge can compare the current object with the saved one and keep the updated read copy. Merge check
    */
    const messagesAtStart = new Map(
      messagesByConversation[conversationId]?.map((message) => [
        message.id,
        message,
      ]),
    );

    const direction = requestedOlder
      ? "older"
      : requestedNewer
        ? "newer"
        : null;

    /*
    On the first load, it starts from emptyMessagePagingState. The new loading value follows these rules in order:
    1. If there’s a search target, use "search".
    2. Otherwise, if beforeSequence was supplied, use "older".
    3. Otherwise, if afterSequence was supplied, use "newer".
    4. Otherwise, use null. A latest-page request still has a token in the map.
     */
    setMessagePagingByConversation((state) => ({
      ...state,
      [conversationId]: {
        ...(state[conversationId] ?? emptyMessagePagingState),
        loading: target ? "search" : direction,
      },
    }));

    return { token, messagesAtStart, requestedOlder, requestedNewer };
  };

  const isCurrentRequest = (
    conversationId: string,
    request: MessagePageRequest,
  ) => requests.current.get(conversationId) === request.token;

  const finishMessagePageRequest = (
    conversationId: string,
    request: MessagePageRequest,
  ) => {
    if (!isCurrentRequest(conversationId, request)) {
      return;
    }

    requests.current.delete(conversationId);
    setMessagePagingByConversation((state) => ({
      ...state,
      [conversationId]: { ...state[conversationId], loading: null },
    }));
  };

  const updateMessagePagingState = (
    conversationId: string,
    page: MessagePage,
    { requestedOlder, requestedNewer }: MessagePageRequest,
  ) => {
    // A page loaded in one direction keeps the cursor for the opposite direction.
    setMessagePagingByConversation((state) => ({
      ...state,
      [conversationId]: {
        nextBeforeSequence: requestedNewer
          ? state[conversationId].nextBeforeSequence
          : (page.nextBeforeSequence ?? null),
        nextAfterSequence: requestedOlder
          ? state[conversationId].nextAfterSequence
          : (page.nextAfterSequence ?? null),
        loading: null,
        loaded: true,
      },
    }));
  };

  const reportMissingSearchResult = (
    pageMessages: ChatMessage[],
    target: MessageSearchResult | undefined,
    hiddenAfterSequence: number,
  ) => {
    if (!target) {
      return;
    }

    const resultIsVisible = pageMessages.some(
      (message) =>
        message.id === target.messageId &&
        message.sequenceNumber > hiddenAfterSequence,
    );
    if (!resultIsVisible) {
      onError("This search result is no longer available in the conversation.");
    }
  };

  /*
  Its job is to work out which messages to show, save them,
  and remember where the next page starts.
   */
  const applyMessagePage = (
    conversationId: string,
    page: MessagePage,
    // request holds the cache snapshot and the older/newer flags
    request: MessagePageRequest,
    // target is the search result, if this load came from a search.
    target: MessageSearchResult | undefined,
  ) => {
    const myself = getConversation(conversationId)?.members.find(
      (member) => member.userId === currentUserId,
    );

    const hiddenAfterSequence = myself?.hiddenAfterSequence ?? 0;

    // Merge the server page with the current cache
    setMessagesByConversation((state) => ({
      ...state,
      [conversationId]: mergeMessagePage({
        pageMessages: page.messages,
        cachedMessages: state[conversationId] ?? [],
        messagesAtStart: request.messagesAtStart,
        keepExistingMessages: request.requestedOlder || request.requestedNewer,
        keepCachedMessagesAfterPage: page.nextAfterSequence != null,
        hiddenAfterSequence,
      }),
    }));

    updateMessagePagingState(conversationId, page, request);
    reportMissingSearchResult(page.messages, target, hiddenAfterSequence);
  };

  const loadMessagePage = async (
    conversationId: string,
    options: LoadMessagePageOptions = {},
  ) => {
    const { beforeSequence, afterSequence, target, signal } = options;
    const request = startMessagePageRequest(conversationId, options);
    if (!request) {
      return;
    }

    try {
      const page = await chatApi.messages(conversationId, {
        beforeSequence,
        afterSequence,
        aroundSequence: target?.sequenceNumber,
        signal,
      });
      if (signal?.aborted || !isCurrentRequest(conversationId, request)) {
        return;
      }

      applyMessagePage(conversationId, page, request, target);
    } catch (requestError) {
      if (!signal?.aborted && isCurrentRequest(conversationId, request)) {
        const error = requestError as ErrorResponse;
        const fallback = target
          ? "Could not load the search result."
          : "Could not load messages.";
        onError(error.message ?? fallback);
      }
    } finally {
      finishMessagePageRequest(conversationId, request);
    }
  };

  const loadMessages = async (
    conversationId: string,
    target: MessageSearchResult | undefined,
    signal: AbortSignal,
  ) => {
    /**
     *
     * Opening a conversation means there’s no target, so it fetches the latest page.
     *
     * Opening a search result gives it a target.
     * It skips the fetch only if a page has already loaded,
     * the result is within the loaded range,
     * and the message ID is already in the cache.
     * Otherwise, it fetches a page centered on the result.
     */
    const paging = messagePagingByConversation[conversationId];

    if (target && paging?.loaded) {
      const { nextAfterSequence } = paging;

      const isWithinLoadedRange =
        nextAfterSequence === null ||
        target.sequenceNumber <= nextAfterSequence;

      const canReuseCachedResult =
        isWithinLoadedRange &&
        messagesByConversation[conversationId]?.some(
          (message) => message.id === target.messageId,
        );

      if (canReuseCachedResult) {
        return;
      }
    }

    await loadMessagePage(conversationId, { target, signal });
  };

  const selectedMessagePagingState = selectedConversationId
    ? (messagePagingByConversation[selectedConversationId] ??
      emptyMessagePagingState)
    : emptyMessagePagingState;

  const { nextBeforeSequence, nextAfterSequence, loading } =
    selectedMessagePagingState;

  const messagePagingControls: MessagePagingControls = {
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
    setMessagePagingByConversation((state) => {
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
  const selectedMessages =
    nextAfterSequence === null
      ? cachedMessages
      : cachedMessages.filter(
          (message) => message.sequenceNumber <= nextAfterSequence,
        );

  return {
    messagesByConversation,
    setMessagesByConversation,
    selectedMessages,
    messagePagingControls,
    loadMessages,
    appendMessage,
    removeConversationMessages,
  };
}
