package com.shahbytes.chathub;

import com.shahbytes.chathub.api.dto.event.RealtimeEvent;
import com.shahbytes.chathub.domain.type.EventType;
import com.shahbytes.chathub.messaging.RedisRealtimePublisher;
import com.shahbytes.chathub.repository.ConversationMemberRepository;
import com.shahbytes.chathub.repository.UserAccountRepository;
import com.shahbytes.chathub.repository.UserBlockRepository;
import com.shahbytes.chathub.service.MembershipService;
import com.shahbytes.chathub.service.TypingService;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class TypingServiceTests {

    @Test
    void routesEachTabSeparatelyAndSkipsBlockedRecipients() {
        var membership = mock(MembershipService.class);
        var members = mock(ConversationMemberRepository.class);
        var users = mock(UserAccountRepository.class);
        var blocks = mock(UserBlockRepository.class);
        var publisher = mock(RedisRealtimePublisher.class);
        var service = new TypingService(membership, members, users, blocks, publisher);
        var conversationId = UUID.randomUUID();
        var actor = UUID.randomUUID();
        var allowed = UUID.randomUUID();
        var blocked = UUID.randomUUID();
        var recipients = List.of(allowed, blocked);
        when(members.findRecipientIds(conversationId, actor)).thenReturn(recipients);
        when(blocks.findBlockedPeers(actor, recipients)).thenReturn(List.of(blocked));

        service.update(actor, conversationId, "first-tab", true);
        service.update(actor, conversationId, "second-tab", true);
        service.update(actor, conversationId, "first-tab", false);

        verify(membership, times(3)).requireMember(conversationId, actor);
        var captor = ArgumentCaptor.forClass(RealtimeEvent.class);
        verify(publisher, times(3)).publish(captor.capture());
        var events = captor.getAllValues();
        for (var event : events) {
            assertEquals(allowed, event.targetUserId());
            assertEquals(conversationId, event.conversationId());
            assertEquals(actor, event.actorUserId());
        }
        assertEquals(List.of(EventType.TYPING_STARTED, EventType.TYPING_STARTED, EventType.TYPING_STOPPED),
                events.stream().map(RealtimeEvent::type).toList());
        var sessions = events.stream().map(event -> ((Map<?, ?>) event.payload()).get("sessionId")).toList();
        assertInstanceOf(UUID.class, sessions.get(0));
        assertEquals(sessions.get(0), sessions.get(2));
        assertNotEquals(sessions.get(0), sessions.get(1));
    }
}
