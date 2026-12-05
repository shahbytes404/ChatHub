package com.shahbytes.chathub.api.dto.response;

import java.util.UUID;

public record ConversationReadProgress(
        UUID conversationId,
        long lastReadSequence,
        long unreadCount,
        long unreadThroughSequence
) {
}
