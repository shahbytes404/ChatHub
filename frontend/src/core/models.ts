import type {
  ConversationType,
  MemberRole,
  MessageType,
  RealtimeEventType,
  ReceiptState,
} from "./constants";

export type ThemeMode = "light" | "dark";

export interface AuthResponse {
  accessToken: string;
  tokenType: "Bearer";
  expiresAt: string;
  userId: string;
  displayName: string;
  email: string;
}

export interface ErrorResponse {
  status: number;
  error?: string | null;
  message?: string;
}

export type SidebarMode = "chats" | "search";

export interface Member {
  userId: string;
  displayName: string;
  role: MemberRole;
  lastReadSequence: number;
  hiddenAfterSequence?: number | null;
}

export interface Conversation {
  id: string;
  type: ConversationType;
  title: string | null;
  createdBy: string;
  createdAt: string;
  members: Member[];
  latestMessagePreview?: string | null;
  unreadCount?: number;
  unreadThroughSequence?: number;
}

export interface RealtimeEvent {
  type: RealtimeEventType | string;
  targetUserId: string;
  conversationId: string;
  actorUserId: string;
  messageID?: string;
  payload?: unknown;
  occurredAt: string;
}

export interface Presence {
  userId: string;
  online: boolean;
  lastSeenAt?: string | null;
}

export interface TypingPayload {
  sessionId?: string;
  expiresInSeconds?: number;
}

export interface DeleteConversationAction {
  conversation: Conversation;
  permanent: boolean;
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  senderId: string;
  clientMessageId: string;
  sequenceNumber: number;
  type: MessageType;
  content: string;
  createdAt: string;
  receiptState?: ReceiptState | null;
}

export interface MessagePage {
  messages: ChatMessage[];
  hasMore: boolean;
  nextAfterSequence?: number | null;
  nextBeforeSequence?: number | null;
}

export interface UserSummary {
  id: string;
  displayName: string;
  email: string;
}

export type PickerMode = "direct" | "add";

export interface ContactSelection {
  user: UserSummary;
  role?: MemberRole;
}

export interface BlockStatus {
  blockedByMe: boolean;
}

export interface MessageSearchResult {
  messageId: string;
  conversationId: string;
  senderId: string;
  content: string;
  createdAt: string;
  sequenceNumber: number;
}

export interface ReceiptResponse {
  messageId: string;
  userId: string;
  deliveredAt: string | null;
  readAt: string | null;
  receiptState: ReceiptState | null;
}

export interface ConversationReadProgress {
  conversationId: string;
  lastReadSequence: number;
  unreadCount: number;
  unreadThroughSequence: number;
}
