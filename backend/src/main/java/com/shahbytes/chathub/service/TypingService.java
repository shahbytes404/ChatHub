package com.shahbytes.chathub.service;

import com.shahbytes.chathub.api.dto.event.RealtimeEvent;
import com.shahbytes.chathub.domain.UserAccount;
import com.shahbytes.chathub.domain.type.EventType;
import com.shahbytes.chathub.messaging.RedisRealtimePublisher;
import com.shahbytes.chathub.repository.ConversationMemberRepository;
import com.shahbytes.chathub.repository.UserAccountRepository;
import com.shahbytes.chathub.repository.UserBlockRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.HashSet;
import java.util.Map;
import java.util.UUID;

@Service
@RequiredArgsConstructor
public class TypingService {

    private final MembershipService membershipService;
    private final ConversationMemberRepository memberRepository;
    private final UserAccountRepository userAccountRepository;
    private final UserBlockRepository userBlockRepository;
    private final RedisRealtimePublisher publisher;

    public void update(
            UUID actorId,
            UUID conversationId,
            String sessionId,
            boolean typing
    ) {
        membershipService.requireMember(conversationId, actorId);
        if (sessionId == null) {
            return;
        }

        var recipientIds = memberRepository.findRecipientIds(conversationId, actorId);
        if (recipientIds.isEmpty()) {
            return;
        }
        var blocked = new HashSet<>(userBlockRepository.findBlockedPeers(actorId, recipientIds));

        var actorDisplayName = userAccountRepository.findById(actorId)
                .map(UserAccount::getDisplayName)
                .orElse("Someone");

        // The receiver can expire one tab's indicator without clearing another tab's activity.
        var typingSession = UUID.nameUUIDFromBytes(sessionId.getBytes(StandardCharsets.UTF_8));
        var payload = Map.of("actorDisplayName", actorDisplayName, "sessionId", typingSession, "expiresInSeconds", 5);
        var eventType = typing ? EventType.TYPING_STARTED : EventType.TYPING_STOPPED;
        var now = Instant.now();
        recipientIds.stream()
                .filter(userId -> !blocked.contains(userId))
                .forEach(userId -> publisher.publish(new RealtimeEvent(
                        eventType, userId, conversationId, actorId, null, payload, now
                )));
    }
}
