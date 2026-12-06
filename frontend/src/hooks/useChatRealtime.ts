import {
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  type Dispatch,
  type SetStateAction,
} from "react";
import type {
  ChatMessage,
  Conversation,
  ConversationReadProgress,
  RealtimeEvent,
  ReceiptResponse,
} from "../core/models";
import { RealtimeClient } from "../core/realtime-client";
import { REALTIME_EVENTS } from "../core/constants";

interface UseChatRealtimeOptions {
  accessToken: string | undefined;
  setConnected: Dispatch<SetStateAction<boolean>>;
  conversations: Conversation[];
  loadConversations: () => void | Promise<Conversation[] | undefined>;
  upsertConversation: (conversation: Conversation) => void;
  removeConversation: (conversationId: string) => void;
  appendMessage: (message: ChatMessage, conversation?: Conversation) => boolean;
  currentUserId: string | undefined;
  queueDelivered: (conversationId: string, messageId: string) => void;
  applyReadProgress: (progress: ConversationReadProgress) => void;
  applyReceiptEvent: (conversationId: string, receipt: ReceiptResponse) => void;
  applyTypingEvent: (event: RealtimeEvent) => void;
}

export function useChatRealtime({
  accessToken,
  setConnected,
  appendMessage,
  conversations,
  loadConversations,
  currentUserId,
  upsertConversation,
  removeConversation,
  queueDelivered,
  applyReadProgress,
  applyReceiptEvent,
  applyTypingEvent,
}: UseChatRealtimeOptions) {
  const realtimeRef = useRef<RealtimeClient | null>(null);

  const appendRealtimeMessage = useEffectEvent(
    (message: ChatMessage, conversation: Conversation) => {
      const added = appendMessage(message, conversation);
      const isIncoming = message.senderId !== currentUserId;

      if (added && message.type === "TEXT" && isIncoming) {
        queueDelivered(message.conversationId, message.id);
      }
    },
  );

  const handleMessageCreated = useEffectEvent(async (event: RealtimeEvent) => {
    if (!event.payload) {
      return;
    }

    const message = event.payload as ChatMessage;
    let conversation = conversations.find(
      (item) => item.id === message.conversationId,
    );

    if (!conversation) {
      const realtime = realtimeRef.current;
      const loaded = await loadConversations();

      if (realtimeRef.current !== realtime) {
        return;
      }

      conversation = loaded?.find((item) => item.id === message.conversationId);

      if (!conversation) {
        return;
      }
    }

    appendRealtimeMessage(message, conversation);
  });

  const handleMessageReceipt = async (event: RealtimeEvent) => {
    if (!event?.payload) {
      return;
    }
    applyReceiptEvent(event.conversationId, event.payload as ReceiptResponse);
    return;
  };

  const handleConversationCreated = async (event: RealtimeEvent) => {
    if (!event?.payload) {
      return;
    }
  };

  const handleConversationUpdated = async (event: RealtimeEvent) => {
    if (!event?.payload) {
      return;
    }

    const conversation = event.payload as Conversation;

    upsertConversation(conversation);

    return;
  };

  const handleConversationRemoved = async (event: RealtimeEvent) => {
    const payload = event.payload as {
      conversationId: string;
    };

    removeConversation(payload.conversationId || event.conversationId);

    return;
  };

  // Main dispatcher
  const handleRealtimeEvent = useEffectEvent(async (event: RealtimeEvent) => {
    switch (event.type) {
      case REALTIME_EVENTS.MESSAGE_CREATED:
        await handleMessageCreated(event);
        break;

      case REALTIME_EVENTS.MESSAGE_DELIVERED:
      case REALTIME_EVENTS.MESSAGE_READ:
        handleMessageReceipt(event);
        break;

      case REALTIME_EVENTS.CONVERSATION_CREATED:
        handleConversationCreated(event);
        break;

      case REALTIME_EVENTS.CONVERSATION_UPDATED:
        handleConversationUpdated(event);
        break;

      case REALTIME_EVENTS.CONVERSATION_REMOVED:
        handleConversationRemoved(event);
        break;

      case REALTIME_EVENTS.CONVERSATION_READ_PROGRESS:
        if (event.payload) applyReadProgress(event.payload as ConversationReadProgress);
        break;

      case REALTIME_EVENTS.TYPING_STARTED:
      case REALTIME_EVENTS.TYPING_STOPPED:
        applyTypingEvent(event);
        break;
    }
  });

  const refreshConversations = useEffectEvent(loadConversations);
  useEffect(() => {
    if (!accessToken) {
      return;
    }

    const realtime = new RealtimeClient();

    realtimeRef.current = realtime;
    // Keep the sidebar usable if the socket is slow or unavailable.
    const fallback = window.setTimeout(() => void refreshConversations(), 400);

    realtime.connect(
      accessToken,
      (event) => {
        if (realtimeRef.current === realtime) {
          void handleRealtimeEvent(event);
        }
      },
      (connected) => {
        if (realtimeRef.current !== realtime) return;
        setConnected(connected);
        if (connected) {
          window.clearTimeout(fallback);
          void refreshConversations();
        }
      },
    );

    return () => {
      window.clearTimeout(fallback);
      realtimeRef.current = null;
      realtime.disconnect();
    };
  }, [accessToken, setConnected]);

  const publishTyping = useCallback((conversationId: string, typing: boolean) => {
    realtimeRef.current?.publishTyping(conversationId, typing);
  }, []);

  return { publishTyping };
}
