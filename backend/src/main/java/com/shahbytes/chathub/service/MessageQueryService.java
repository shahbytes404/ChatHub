package com.shahbytes.chathub.service;

import com.shahbytes.chathub.api.dto.response.MessagePageResponse;
import com.shahbytes.chathub.api.dto.response.MessageResponse;
import com.shahbytes.chathub.domain.ConversationMember;
import com.shahbytes.chathub.domain.Message;
import com.shahbytes.chathub.domain.MessageReceipt;
import com.shahbytes.chathub.repository.ConversationMemberRepository;
import com.shahbytes.chathub.repository.MessageReceiptRepository;
import com.shahbytes.chathub.repository.MessageRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.*;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
public class MessageQueryService {

    private final MembershipService membershipService;
    private final MessageRepository messageRepository;
    private final MessageReceiptRepository messageReceiptRepository;
    private final MessageReceiptStateService messageReceiptStateService;
    private final ConversationMemberRepository conversationMemberRepository;

    @Transactional(readOnly = true)
    public MessagePageResponse getMessages(
            UUID userId,
            UUID conversationId,
            Long afterSequence,
            Long beforeSequence,
            Long aroundSequence,
            int size
    ) {
        var member = membershipService.requireMember(
                conversationId,
                userId
        );

        int pageSize = Math.min(
                Math.max(size, 1),
                100
        );

        var currentMemberIds = conversationMemberRepository
                .findAllByConversationId(conversationId)
                .stream()
                .map(ConversationMember::getUserId)
                .toList();

        long hiddenAfterSequence =
                member.getHiddenAfterSequence() == null
                        ? 0L
                        : member.getHiddenAfterSequence();

        var pageable = PageRequest.of(0, pageSize);

        // around sequence
        if (aroundSequence != null) {
            // Imagine you click a search result for message 50.
            // Add one to the exclusive upper bound so the older page includes the match.
            // Before 50 gives 49, 48, 47 and leaves out the message you clicked.
            // Before 51 gives 50, 49, 48 and includes the message you clicked.
            // Long.MAX_VALUE is a special case. It’s the largest possible sequence number, so adding 1 would overflow.
            // Then the code flips the first list and joins them:
            // 48, 49, [50], 51, 52, 53
            long beforeTarget = aroundSequence == Long.MAX_VALUE ? 0L : aroundSequence + 1;
            var older = messageRepository.findLatestVisibleMessages(
                    userId, conversationId, hiddenAfterSequence, beforeTarget, pageable
            );
            var newer = messageRepository.findVisibleMessagesAfterSequence(
                    userId, conversationId, Math.max(aroundSequence, hiddenAfterSequence), pageable
            );

            var context = new ArrayList<>(older.getContent());
            Collections.reverse(context);
            context.addAll(newer.getContent());

            return new MessagePageResponse(
                    toResponses(userId, context, currentMemberIds),
                    newer.hasNext() ? context.get(context.size() - 1).getSequenceNumber() : null,
                    older.hasNext() ? context.get(0).getSequenceNumber() : null,
                    older.hasNext() || newer.hasNext()
            );
        }
        // after sequence
        if (afterSequence > 0) {
            /*
            afterSequence = 10
            hiddenAfterSequence = 20
             */

            long effectiveAfterSequence = Math.max(
                    afterSequence,
                    hiddenAfterSequence
            );

            var slice = messageRepository.findVisibleMessagesAfterSequence(
                    userId,
                    conversationId,
                    effectiveAfterSequence,
                    pageable
            );

            var messages = toResponses(
                    userId,
                    slice.getContent(),
                    currentMemberIds
            );

            Long nextAfterSequence = messages.isEmpty()
                    ? null
                    : messages.get(messages.size() - 1).sequenceNumber();

            return new MessagePageResponse(
                    messages,
                    nextAfterSequence,
                    null,
                    slice.hasNext()
            );
        }

        var slice = messageRepository.findLatestVisibleMessages(
                userId,
                conversationId,
                hiddenAfterSequence,
                beforeSequence == null ? 0L : beforeSequence,
                pageable
        );

        var messages = new ArrayList<>(toResponses(
                userId,
                slice.getContent(), currentMemberIds));

        // Select the closest older messages first, then return them in reading order.
        Collections.reverse(messages);

        Long nextAfterSequence = messages.isEmpty()
                ? null
                : messages.get(messages.size() - 1).sequenceNumber();

        return new MessagePageResponse(
                messages,
                nextAfterSequence,
                slice.hasNext() ? messages.get(0).sequenceNumber() : null,
                slice.hasNext()
        );

    }

    private List<MessageResponse> toResponses(
            UUID userId,
            List<Message> messages,
            Collection<UUID> currentMemberIds
    ) {
        if (messages.isEmpty()) {
            return List.of();
        }

        var messageIds = messages.stream()
                .map(Message::getId)
                .toList();

        var receiptsByMessageId =
                messageReceiptRepository.findAllByMessageIdIn(messageIds)
                        .stream()
                        .collect(Collectors.groupingBy(
                                MessageReceipt::getMessageId
                        ));

        return messages.stream()
                .map(message -> MessageService.toResponse(
                        message,
                        messageReceiptStateService.resolveForSender(
                                message,
                                userId,
                                receiptsByMessageId.getOrDefault(
                                        message.getId(),
                                        List.of()
                                ),
                                currentMemberIds
                        ).orElse(null)
                )).toList();
    }
}
