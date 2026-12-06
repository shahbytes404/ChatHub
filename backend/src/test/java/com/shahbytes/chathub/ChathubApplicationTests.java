package com.shahbytes.chathub;

import com.shahbytes.chathub.api.dto.response.ConversationResponse;
import com.shahbytes.chathub.api.dto.response.MessagePageResponse;
import com.shahbytes.chathub.api.dto.response.MessageResponse;
import com.shahbytes.chathub.api.dto.response.PresenceResponse;
import com.shahbytes.chathub.domain.Conversation;
import com.shahbytes.chathub.domain.ConversationMember;
import com.shahbytes.chathub.domain.Message;
import com.shahbytes.chathub.domain.MessageReceipt;
import com.shahbytes.chathub.domain.UserAccount;
import com.shahbytes.chathub.domain.UserBlock;
import com.shahbytes.chathub.domain.type.ConversationType;
import com.shahbytes.chathub.domain.type.MemberRole;
import com.shahbytes.chathub.domain.type.MessageType;
import com.shahbytes.chathub.repository.ConversationMemberRepository;
import com.shahbytes.chathub.repository.ConversationRepository;
import com.shahbytes.chathub.repository.MessageRepository;
import com.shahbytes.chathub.repository.MessageReceiptRepository;
import com.shahbytes.chathub.repository.OutboxRepository;
import com.shahbytes.chathub.repository.UserAccountRepository;
import com.shahbytes.chathub.repository.UserBlockRepository;
import com.shahbytes.chathub.service.MessageQueryService;
import com.shahbytes.chathub.service.ConversationService;
import com.shahbytes.chathub.service.PresenceService;
import com.shahbytes.chathub.service.ReceiptService;
import com.shahbytes.chathub.security.JwtService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.http.HttpHeaders;
import org.springframework.messaging.converter.ByteArrayMessageConverter;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.messaging.simp.stomp.StompFrameHandler;
import org.springframework.messaging.simp.stomp.StompHeaders;
import org.springframework.messaging.simp.stomp.StompSessionHandlerAdapter;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.socket.WebSocketHttpHeaders;
import org.springframework.web.socket.client.standard.StandardWebSocketClient;
import org.springframework.web.socket.messaging.WebSocketStompClient;

import java.lang.reflect.Type;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class ChathubApplicationTests {

	@Test
	void contextLoads() {
	}

    @Autowired private UserAccountRepository users;
    @Autowired private UserBlockRepository blocks;
    @Autowired private ConversationRepository conversations;
    @Autowired private ConversationMemberRepository members;
    @Autowired private MessageRepository messages;
    @Autowired private MessageQueryService messageQueries;
    @Autowired private ConversationService conversationService;
    @Autowired private ReceiptService receiptService;
    @Autowired private MessageReceiptRepository receipts;
    @Autowired private OutboxRepository outbox;
    @Autowired private JwtService jwt;
    @Autowired private SimpMessagingTemplate broker;
    @Autowired private PresenceService presence;
    @Autowired private StringRedisTemplate redis;
    @LocalServerPort private int port;

    @Test
    @Transactional
    void pagesBackwardAcrossHiddenAndBlockedMessages() {
        var reader = createUser("Reader");
        var sender = createUser("Sender");
        var blocked = createUser("Blocked sender");
        var conversation = conversations.save(new Conversation(ConversationType.GROUP, "History", reader));
        var conversationId = conversation.getId();
        var membership = new ConversationMember(conversationId, reader, MemberRole.OWNER);
        membership.softHideAt(1);
        members.save(membership);
        blocks.save(new UserBlock(reader, blocked));

        for (long sequence = 1; sequence <= 7; sequence++) {
            messages.save(new Message(conversationId, sequence == 3 ? blocked : sender,
                    UUID.randomUUID().toString(), sequence, MessageType.TEXT, "Message " + sequence));
        }

        var latest = messageQueries.getMessages(reader, conversationId, null, null, null, 2);
        assertEquals(List.of(6L, 7L), sequences(latest));
        assertTrue(latest.hasMore());
        assertEquals(6L, latest.nextBeforeSequence());

        var older = messageQueries.getMessages(reader, conversationId, null, latest.nextBeforeSequence(), null, 2);
        assertEquals(List.of(4L, 5L), sequences(older));
        assertEquals(4L, older.nextBeforeSequence());

        var oldest = messageQueries.getMessages(reader, conversationId, null, older.nextBeforeSequence(), null, 2);
        assertEquals(List.of(2L), sequences(oldest));
        assertFalse(oldest.hasMore());
        assertNull(oldest.nextBeforeSequence());

        var newest = messageQueries.getMessages(reader, conversationId, 4L, null, null, 2);
        assertEquals(List.of(5L, 6L), sequences(newest));
        assertEquals(6L, newest.nextAfterSequence());
        assertNull(newest.nextBeforeSequence());

        var around = messageQueries.getMessages(reader, conversationId, null, null, 4L, 1);
        assertEquals(List.of(4L, 5L), sequences(around));
        assertEquals(4L, around.nextBeforeSequence());
        assertEquals(5L, around.nextAfterSequence());

        var aroundNewest = messageQueries.getMessages(reader, conversationId, null, null, 7L, 2);
        assertEquals(List.of(6L, 7L), sequences(aroundNewest));
        assertEquals(6L, aroundNewest.nextBeforeSequence());
        assertNull(aroundNewest.nextAfterSequence());
    }

    @Test
    @Transactional
    void returnsViewerUnreadCountsAndKeepsReadProgressMonotonic() {
        var reader = createUser("Reader");
        var sender = createUser("Sender");
        var blocked = createUser("Blocked sender");
        var blocker = createUser("User who blocked reader");
        var conversation = conversations.save(new Conversation(ConversationType.GROUP, "Unread", reader));
        var conversationId = conversation.getId();
        var empty = conversations.save(new Conversation(ConversationType.GROUP, "Empty", reader));

        var membership = new ConversationMember(conversationId, reader, MemberRole.OWNER);
        membership.softHideAt(1);
        members.save(membership);
        members.save(new ConversationMember(conversationId, sender, MemberRole.MEMBER));
        members.save(new ConversationMember(empty.getId(), reader, MemberRole.OWNER));
        blocks.save(new UserBlock(reader, blocked));
        blocks.save(new UserBlock(blocker, reader));

        var senders = List.of(sender, sender, blocked, blocker, sender, reader);
        for (int index = 0; index < senders.size(); index++) {
            messages.save(new Message(conversationId, senders.get(index), UUID.randomUUID().toString(),
                    index + 1, MessageType.TEXT, "Message " + (index + 1)));
        }

        var initial = listedConversation(reader, conversationId);
        assertEquals(2L, initial.unreadCount());
        assertEquals(5L, initial.unreadThroughSequence());
        assertEquals(0L, listedConversation(reader, empty.getId()).unreadCount());

        conversationService.markReadThrough(reader, conversationId, 2);
        assertEquals(1L, listedConversation(reader, conversationId).unreadCount());
        conversationService.markReadThrough(reader, conversationId, 5);
        members.advanceLastReadSequence(conversationId, reader, 2);
        var read = listedConversation(reader, conversationId);
        assertEquals(0L, read.unreadCount());
        assertEquals(5L, read.unreadThroughSequence());

        conversationService.markReadThrough(reader, conversationId, Long.MAX_VALUE);
        messages.save(new Message(conversationId, sender, UUID.randomUUID().toString(),
                7, MessageType.TEXT, "New message"));
        assertEquals(1L, listedConversation(reader, conversationId).unreadCount());
        assertNull(conversationService.get(reader, conversationId).unreadCount());
    }

    @Test
    @Transactional
    void batchesDeliveriesAndReadsThroughForTheAuthenticatedRecipient() {
        var reader = createUser("Reader");
        var sender = createUser("Sender");
        var conversationId = conversations.save(new Conversation(ConversationType.GROUP, "Receipts", sender)).getId();
        var otherId = conversations.save(new Conversation(ConversationType.GROUP, "Other", sender)).getId();
        var membership = new ConversationMember(conversationId, reader, MemberRole.MEMBER);
        membership.softHideAt(1);
        members.save(membership);
        members.save(new ConversationMember(conversationId, sender, MemberRole.OWNER));

        var hidden = addMessage(conversationId, sender, 1);
        var first = addMessage(conversationId, sender, 2);
        var second = addMessage(conversationId, sender, 3);
        var later = addMessage(conversationId, sender, 4);
        var anotherChat = addMessage(otherId, sender, 1);
        for (var id : List.of(hidden, first, second, later, anotherChat)) {
            receipts.save(new MessageReceipt(id, reader));
        }

        receiptService.acknowledgeDelivered(reader, conversationId, List.of(first, first, second, anotherChat));
        var deliveredAt = receipts.findByMessageIdAndUserId(first, reader).orElseThrow().getDeliveredAt();
        assertNotNull(deliveredAt);
        assertNotNull(receipts.findByMessageIdAndUserId(second, reader).orElseThrow().getDeliveredAt());
        assertNull(receipts.findByMessageIdAndUserId(anotherChat, reader).orElseThrow().getDeliveredAt());

        var progress = receiptService.markReadThrough(reader, conversationId, 3);
        assertEquals(3, progress.lastReadSequence());
        assertEquals(1, progress.unreadCount());
        assertEquals(4, progress.unreadThroughSequence());
        var firstRead = receipts.findByMessageIdAndUserId(first, reader).orElseThrow();
        assertEquals(deliveredAt, firstRead.getDeliveredAt());
        assertNotNull(firstRead.getReadAt());
        assertNotNull(receipts.findByMessageIdAndUserId(second, reader).orElseThrow().getReadAt());
        assertNull(receipts.findByMessageIdAndUserId(hidden, reader).orElseThrow().getReadAt());
        assertNull(receipts.findByMessageIdAndUserId(later, reader).orElseThrow().getReadAt());
        assertEquals(progress, receiptService.markReadThrough(reader, conversationId, 2));

        var events = outbox.findAll().stream().filter(event ->
                List.of(first, second, conversationId).contains(event.getAggregateId())).toList();
        assertEquals(2, events.stream().filter(event -> event.getEventType().equals("MESSAGE_DELIVERED")).count());
        assertEquals(2, events.stream().filter(event -> event.getEventType().equals("MESSAGE_READ")).count());
        var update = events.stream().filter(event -> event.getEventType().equals("CONVERSATION_READ_PROGRESS")).toList();
        assertEquals(1, update.size());
        assertTrue(update.get(0).getPayloadJson().contains("\"targetUserId\":\"" + reader + "\""));
    }

    @Test
    @Transactional
    void listsEachVisibleContactOnce() {
        var viewer = createUser("Viewer");
        var visible = createUser("Visible");
        var blocked = createUser("Blocked");
        var blocker = createUser("Blocker");
        var first = conversations.save(new Conversation(ConversationType.GROUP, "First", viewer)).getId();
        var second = conversations.save(new Conversation(ConversationType.GROUP, "Second", viewer)).getId();
        for (var chat : List.of(first, second)) {
            members.save(new ConversationMember(chat, viewer, MemberRole.OWNER));
            members.save(new ConversationMember(chat, visible, MemberRole.MEMBER));
            members.save(new ConversationMember(chat, blocked, MemberRole.MEMBER));
            members.save(new ConversationMember(chat, blocker, MemberRole.MEMBER));
        }
        blocks.save(new UserBlock(viewer, blocked));
        blocks.save(new UserBlock(blocker, viewer));

        assertEquals(List.of(new PresenceResponse(visible, false, null)), presence.contacts(viewer));
    }

    @Test
    void expiresOnePresenceSessionWithoutAffectingAnother() {
        var user = UUID.randomUUID();
        var sessionsKey = "presence:user:" + user + ":session-expiries";
        var lastSeenKey = "presence:user:" + user + ":last-seen";
        try {
            presence.connected(user, "expired-tab");
            presence.connected(user, "active-tab");
            // Advance only one tab's expiry without waiting for the Redis key to expire.
            redis.opsForZSet().add(sessionsKey, "expired-tab", 0);
            presence.heartbeat(user, "active-tab");
            assertTrue(presence.isOnline(user));
            assertNull(redis.opsForZSet().score(sessionsKey, "expired-tab"));

            presence.connected(user, "expired-tab");
            redis.opsForZSet().add(sessionsKey, "expired-tab", 0);
            presence.disconnected(user, "active-tab");
            var offline = presence.get(user, user);
            assertFalse(offline.online());
            assertNotNull(offline.lastSeenAt());

            presence.disconnected(user, "expired-tab");
            assertEquals(offline, presence.get(user, user));

            presence.connected(user, "lost-connection");
            var online = presence.get(user, user);
            redis.opsForZSet().add(sessionsKey, "lost-connection", 0);
            assertEquals(new PresenceResponse(user, false, online.lastSeenAt()), presence.get(user, user));
        } finally {
            redis.delete(List.of(sessionsKey, lastSeenKey));
        }
    }

    @Test
    void readinessProbeConfirmsThePrivateSubscriptionIsActive() throws Exception {
        var user = new UserAccount("Reader", "probe@example.test", "unused");
        var headers = new StompHeaders();
        headers.add(HttpHeaders.AUTHORIZATION, "Bearer " + jwt.issue(user).value());
        var client = new WebSocketStompClient(new StandardWebSocketClient());
        var converter = new ByteArrayMessageConverter();
        converter.setContentTypeResolver(null);
        client.setMessageConverter(converter);
        var socket = client.connectAsync("ws://localhost:" + port + "/ws", new WebSocketHttpHeaders(), headers,
                new StompSessionHandlerAdapter() {}).get(5, TimeUnit.SECONDS);
        try {
            var events = new CompletableFuture<String>();
            var ready = new CompletableFuture<String>();
            socket.subscribe("/user/queue/events", textFrame(events));
            socket.subscribe("/app/realtime/ready", textFrame(ready));
            assertEquals("true", ready.get(5, TimeUnit.SECONDS));
            broker.convertAndSendToUser(user.getId().toString(), "/queue/events", "subscribed");
            assertEquals("subscribed", events.get(5, TimeUnit.SECONDS));
        } finally {
            socket.disconnect();
            client.stop();
        }
    }

    private StompFrameHandler textFrame(CompletableFuture<String> result) {
        return new StompFrameHandler() {
            @Override
            public Type getPayloadType(StompHeaders headers) {
                return byte[].class;
            }

            @Override
            public void handleFrame(StompHeaders headers, Object payload) {
                result.complete(new String((byte[]) payload, StandardCharsets.UTF_8));
            }
        };
    }

    private UUID addMessage(UUID conversationId, UUID senderId, long sequence) {
        return messages.save(new Message(conversationId, senderId, UUID.randomUUID().toString(),
                sequence, MessageType.TEXT, "Message " + sequence)).getId();
    }

    private ConversationResponse listedConversation(UUID userId, UUID conversationId) {
        return conversationService.list(userId).stream()
                .filter(conversation -> conversation.id().equals(conversationId))
                .findFirst().orElseThrow();
    }

    private UUID createUser(String name) {
        var id = UUID.randomUUID();
        return users.save(new UserAccount(name, id + "@example.test", id.toString())).getId();
    }

    private List<Long> sequences(MessagePageResponse page) {
        return page.messages().stream().map(MessageResponse::sequenceNumber).toList();
    }
}
