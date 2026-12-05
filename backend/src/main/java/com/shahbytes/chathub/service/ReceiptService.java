package com.shahbytes.chathub.service;

import com.shahbytes.chathub.api.dto.event.RealtimeEvent;
import com.shahbytes.chathub.api.dto.request.ReceiptRequest;
import com.shahbytes.chathub.api.dto.response.ConversationReadProgress;
import com.shahbytes.chathub.api.dto.response.ReceiptResponse;
import com.shahbytes.chathub.domain.ConversationMember;
import com.shahbytes.chathub.domain.Message;
import com.shahbytes.chathub.domain.MessageReceipt;
import com.shahbytes.chathub.domain.OutboxEvent;
import com.shahbytes.chathub.domain.type.EventType;
import com.shahbytes.chathub.domain.type.ReceiptType;
import com.shahbytes.chathub.domain.type.ResourceType;
import com.shahbytes.chathub.exception.NotFoundException;
import com.shahbytes.chathub.repository.ConversationMemberRepository;
import com.shahbytes.chathub.repository.MessageReceiptRepository;
import com.shahbytes.chathub.repository.MessageRepository;
import com.shahbytes.chathub.repository.OutboxRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.ObjectMapper;

import java.time.Instant;
import java.util.Collection;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.UUID;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
public class ReceiptService {
    private static final int RECEIPT_QUERY_BATCH_SIZE = 500;
    private static final Comparator<Message> MESSAGE_LOCK_ORDER = Comparator.comparing(message -> message.getId().toString());

    private final MembershipService membershipService;
    private final MessageRepository messageRepository;
    private final MessageReceiptRepository receiptRepository;
    private final ConversationMemberRepository memberRepository;
    private final MessageReceiptStateService mrStateService;
    private final OutboxRepository outboxRepository;
    private final ObjectMapper objectMapper;

    @Transactional
    public ReceiptResponse acknowledge(
            UUID userId,
            UUID conversationId,
            UUID messageId,
            ReceiptRequest request
    ) {
        membershipService.requireMember(conversationId, userId);

        var message = messageRepository.
                findByIdAndConversationId(messageId, conversationId)
                .orElseThrow(() -> new NotFoundException("Message not found"));

        var receipts = receiptRepository.findAllByMessageIdForUpdate(messageId);

        var receipt = receipts.stream()
                .filter(item -> item.getUserId().equals(userId))
                .findFirst()
                .orElseThrow(() -> new NotFoundException("Receipt not found for this user"));

        var response = updateReceipt(message, receipt, receipts, currentMembers(conversationId), request.type(), Instant.now());
        if (request.type() == ReceiptType.READ) {
            advanceReadProgress(userId, conversationId, message.getSequenceNumber());
        }
        return response;
    }

    @Transactional
    public void acknowledgeDelivered(UUID userId, UUID conversationId, List<UUID> messageIds) {
        membershipService.requireMember(conversationId, userId);
        var messages = messageRepository.findAllByConversationIdAndIdIn(conversationId, new HashSet<>(messageIds));
        updateReceipts(userId, conversationId, messages, ReceiptType.DELIVERED);
    }

    @Transactional
    public ConversationReadProgress markReadThrough(UUID userId, UUID conversationId, long requestedSequence) {
        var member = membershipService.requireMember(conversationId, userId);
        long hiddenAfter = member.getHiddenAfterSequence() == null ? 0 : member.getHiddenAfterSequence();
        long before = requestedSequence == Long.MAX_VALUE ? 0 : requestedSequence + 1;
        // Clamp the cursor to an existing visible message so future arrivals remain unread.
        long through = messageRepository.findLatestVisibleMessages(
                userId, conversationId, hiddenAfter, before, PageRequest.of(0, 1)
        ).stream().findFirst().map(Message::getSequenceNumber).orElse(0L);

        var messages = messageRepository.findUnreadReceiptMessagesThrough(userId, conversationId, hiddenAfter, through);
        updateReceipts(userId, conversationId, messages, ReceiptType.READ);
        return advanceReadProgress(userId, conversationId, through);
    }

    private void updateReceipts(UUID userId, UUID conversationId, List<Message> messages, ReceiptType type) {
        if (messages.isEmpty()) {
            return;
        }

        var currentMemberIds = currentMembers(conversationId);
        var now = Instant.now();
        // Lock in the same message order across batches so simultaneous reads and deliveries can overlap safely.
        var ordered = messages.stream().sorted(MESSAGE_LOCK_ORDER).toList();
        for (int start = 0; start < ordered.size(); start += RECEIPT_QUERY_BATCH_SIZE) {
            var batch = ordered.subList(start, Math.min(start + RECEIPT_QUERY_BATCH_SIZE, ordered.size()));
            var byMessage = receiptRepository.findAllByMessageIdsForUpdate(batch.stream().map(Message::getId).toList())
                    .stream().collect(Collectors.groupingBy(MessageReceipt::getMessageId));
            for (var message : batch) {
                var receipts = byMessage.getOrDefault(message.getId(), List.of());
                // A stale ID or a message with no receipt for this recipient can be skipped independently.
                receipts.stream().filter(receipt -> receipt.getUserId().equals(userId)).findFirst()
                        .ifPresent(receipt -> updateReceipt(message, receipt, receipts, currentMemberIds, type, now));
            }
        }
    }

    private ReceiptResponse updateReceipt(Message message, MessageReceipt receipt,
                                          List<MessageReceipt> receipts, Collection<UUID> memberIds,
                                          ReceiptType type, Instant now) {
        boolean read = type == ReceiptType.READ;
        boolean changed = read ? receipt.getReadAt() == null : receipt.getDeliveredAt() == null;
        if (read) {
            receipt.markRead(now);
        } else {
            receipt.markDelivered(now);
        }
        var state = mrStateService.resolveForSender(message, message.getSenderId(), receipts, memberIds).orElseThrow();
        var response = new ReceiptResponse(message.getId(), receipt.getUserId(), receipt.getDeliveredAt(), receipt.getReadAt(), state);
        if (changed) {
            var typeOfEvent = read ? EventType.MESSAGE_READ : EventType.MESSAGE_DELIVERED;
            publish(ResourceType.MESSAGE, message.getId(), new RealtimeEvent(typeOfEvent, message.getSenderId(),
                    message.getConversationId(), receipt.getUserId(), message.getId(), response, now));
        }
        return response;
    }

    private ConversationReadProgress advanceReadProgress(UUID userId, UUID conversationId, long sequence) {
        int advanced = memberRepository.advanceLastReadSequence(conversationId, userId, sequence);
        var row = messageRepository.findUnreadCounts(userId, List.of(conversationId)).stream().findFirst()
                .orElseThrow(() -> new NotFoundException("Conversation member not found"));
        var progress = new ConversationReadProgress(conversationId, ((Number) row[3]).longValue(),
                ((Number) row[1]).longValue(), ((Number) row[2]).longValue());
        if (advanced > 0) {
            publish(ResourceType.CONVERSATION, conversationId, new RealtimeEvent(EventType.CONVERSATION_READ_PROGRESS,
                    userId, conversationId, userId, null, progress, Instant.now()));
        }
        return progress;
    }

    private List<UUID> currentMembers(UUID conversationId) {
        return memberRepository.findAllByConversationId(conversationId).stream()
                .map(ConversationMember::getUserId).toList();
    }

    private void publish(ResourceType resourceType, UUID resourceId, RealtimeEvent event) {
        outboxRepository.save(new OutboxEvent(resourceType.name(), resourceId, event.type().name(), toJson(event)));
    }

    @Transactional
    public void recalculateForRemovedMember(
            UUID conversationId,
            UUID removedUserId
    ) {
        var messages = messageRepository.findMessageWithReceiptForUser(
                conversationId, removedUserId
        );

        if (messages.isEmpty()) {
            return;
        }

        var currentMemberIds = memberRepository
                .findAllByConversationId(conversationId)
                .stream()
                .map(ConversationMember::getUserId)
                .toList();

        for (var message : messages.stream().sorted(MESSAGE_LOCK_ORDER).toList()) {
            var receipts = receiptRepository.findAllByMessageIdForUpdate(message.getId());

            var receiptState = mrStateService.resolveForSender(
                    message,
                    message.getSenderId(),
                    receipts,
                    currentMemberIds
            ).orElse(null);

            if (receiptState == null) {
                continue;
            }

            var eventType =
                    switch (receiptState) {
                        case DELIVERED -> EventType.MESSAGE_DELIVERED;
                        case READ -> EventType.MESSAGE_READ;
                        case SENT -> null;
                    };

            if (eventType == null) {
                continue;
            }

            var response = new ReceiptResponse(
                    message.getId(),
                    message.getSenderId(),
                    null,
                    null,
                    receiptState
            );

            outboxRepository.save(
                    new OutboxEvent(
                            ResourceType.MESSAGE.name(),
                            message.getId(),
                            eventType.name(),
                            toJson(
                                    new RealtimeEvent(
                                            eventType,
                                            message.getSenderId(),
                                            conversationId,
                                            removedUserId,
                                            message.getId(),
                                            response,
                                            Instant.now()
                                    )
                            )
                    )
            );
        }
    }

    private String toJson(RealtimeEvent event) {
        try {
            return objectMapper.writeValueAsString(event);
        } catch (JacksonException exception) {
            throw new IllegalStateException(
                    "Could not serialize receipt event",
                    exception
            );
        }
    }
}
