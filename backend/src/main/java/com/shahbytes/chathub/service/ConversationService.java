package com.shahbytes.chathub.service;

import com.shahbytes.chathub.api.dto.request.AddMemberRequest;
import com.shahbytes.chathub.api.dto.request.CreateConversationRequest;
import com.shahbytes.chathub.api.dto.request.UpdateConversationRequest;
import com.shahbytes.chathub.api.dto.response.ConversationMemberResponse;
import com.shahbytes.chathub.api.dto.response.ConversationResponse;
import com.shahbytes.chathub.api.dto.response.ConversationReadProgress;
import com.shahbytes.chathub.api.dto.response.MemberResponse;
import com.shahbytes.chathub.domain.Conversation;
import com.shahbytes.chathub.domain.ConversationMember;
import com.shahbytes.chathub.domain.Message;
import com.shahbytes.chathub.domain.type.ConversationType;
import com.shahbytes.chathub.domain.type.EventType;
import com.shahbytes.chathub.domain.type.MemberRole;
import com.shahbytes.chathub.domain.type.ResourceType;
import com.shahbytes.chathub.exception.ConflictException;
import com.shahbytes.chathub.exception.NotFoundException;
import com.shahbytes.chathub.repository.ConversationMemberRepository;
import com.shahbytes.chathub.repository.ConversationRepository;
import com.shahbytes.chathub.repository.MessageRepository;
import com.shahbytes.chathub.repository.UserAccountRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.*;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
public class ConversationService {

    private final UserAccountRepository userAccountRepository;
    private final ConversationRepository conversationRepository;
    private final ConversationMemberRepository convMemberRepository;
    private final MessageRepository messageRepository;

    private final MembershipService membershipService;
    private final MessageService messageService;
    private final AuditService auditService;

    private final ConversationEventService conversationEventService;
    private final ReceiptService receiptService;

    @Transactional
    public ConversationResponse create(UUID creatorId, CreateConversationRequest request) {
        var memberIds = new LinkedHashSet<>(request.memberIds());

        memberIds.add(creatorId);

        if (request.type() == ConversationType.DIRECT && memberIds.size() != 2) {
            throw new ConflictException(
                    "A direct conversation must contain exactly two members"
            );
        }

        if (request.type() == ConversationType.GROUP && memberIds.size() < 3) {
            throw new ConflictException(
                    "A group conversation must contain at least three members"
            );
        }

        if (request.type() == ConversationType.DIRECT) {
            var existingConversationOptional = findDuplicateDirectConversation(memberIds);

            if (existingConversationOptional.isPresent()) {
                return toResponse(existingConversationOptional.get());
            }
        }

        var users = userAccountRepository.findAllById(memberIds);

        if (users.size() != memberIds.size()) {
            throw new NotFoundException("One or more conversation members do not exist");
        }

        var conversation = conversationRepository.save(
                new Conversation(
                        request.type(),
                        request.type() == ConversationType.GROUP ? request.title() : null,
                        creatorId
                )
        );

        var members = memberIds.stream()
                .map(memberId -> new ConversationMember(
                        conversation.getId(),
                        memberId,
                        memberId.equals(creatorId)
                                ? MemberRole.OWNER
                                : MemberRole.MEMBER
                )).toList();

        var recipientIds = members.stream().map(ConversationMember::getUserId).toList();

        convMemberRepository.saveAll(members);

        if (request.type() == ConversationType.GROUP) {
            var creatorName = users.stream()
                    .filter(user -> user.getId().equals(creatorId))
                    .findFirst()
                    .orElseThrow(() -> new NotFoundException("Creator not found"))
                    .getDisplayName();


            messageService.sendSystemMessage(
                    creatorId,
                    conversation.getId(),
                    creatorName + " started the conversation",
                    recipientIds
            );
        }

        auditService.record(
                creatorId,
                EventType.CONVERSATION_CREATED.name(),
                ResourceType.CONVERSATION.name(),
                conversation.getId().toString(),
                Map.of(
                        "type", request.type().name(),
                        "memberCount", members.size()
                )
        );

        var response = toResponse(conversation);

        conversationEventService.conversationChangedForMembers(
                recipientIds,
                conversation.getId(),
                creatorId,
                EventType.CONVERSATION_CREATED,
                response
        );

        return response;
    }

    @Transactional(readOnly = true)
    public ConversationResponse get(
            UUID userId,
            UUID conversationId
    ) {
        membershipService.requireMember(conversationId, userId);

        var conversation = conversationRepository.findById(conversationId)
                .orElseThrow(() -> new NotFoundException("Conversation not found"));

        return toResponse(conversation);
    }

    @Transactional(readOnly = true)
    public List<ConversationResponse> list(UUID userId) {
        var conversations = conversationRepository.findAllForUser(userId);

        if (conversations.isEmpty()) {
            return List.of();
        }

        var conversationsIds = conversations.stream()
                .map(Conversation::getId).toList();

        var latestMessagePreviews =
                messageRepository.findLatestMessagePreviews(
                                userId,
                                conversationsIds
                        ).stream()
                        .collect(
                                Collectors.toMap(
                                        row -> (UUID) row[0],
                                        row -> (String) row[1]
                                )
                        );

        var members = convMemberRepository.findConversationMemberResponses(conversationsIds);

        var membersByConversation = members.stream()
                .collect(
                        Collectors.groupingBy(
                                ConversationMemberResponse::conversationId
                        )
                );

        var latestSequences = messageRepository
                .findLatestSequences(conversationsIds)
                .stream()
                .collect(
                        Collectors.toMap(
                                row -> (UUID) row[0],
                                row -> ((Number) row[1]).longValue()
                        )
                );

        var unreadByConversation = messageRepository.findUnreadCounts(userId, conversationsIds)
                .stream()
                .collect(Collectors.toMap(row -> (UUID) row[0], row -> row));

        return conversations.stream()
                .filter(conversation -> {
                    var conversationMembers =
                            membersByConversation.getOrDefault(
                                    conversation.getId(),
                                    List.of()
                            );

                    var membership = conversationMembers.stream()
                            .filter(member -> member.userId().equals(userId))
                            .findFirst()
                            .orElse(null);

                    if (membership == null) {
                        return false;
                    }


                    long latestSequence = latestSequences.getOrDefault(
                            conversation.getId(),
                            0L
                    );

                    boolean hidden =
                            membership.hiddenAfterSequence() != null
                                    && latestSequence <= membership.hiddenAfterSequence();

                    if (!hidden) {
                        return true;
                    }

                    return conversation.getType() == ConversationType.GROUP
                            || conversation.getCreatedBy().equals(userId)
                            || latestSequence > 0;

                })
                .map(conversation -> {
                    var conversationMembers = membersByConversation.getOrDefault(
                            conversation.getId(),
                            List.of()
                    );

                    var memberResponses =
                            conversationMembers.stream()
                                    .map(member -> new MemberResponse(
                                            member.userId(),
                                            member.displayName(),
                                            member.role(),
                                            member.lastReadSequence()
                                    )).toList();

                    var unread = unreadByConversation.get(conversation.getId());
                    return new ConversationResponse(
                            conversation.getId(),
                            conversation.getType(),
                            conversation.getTitle(),
                            conversation.getCreatedBy(),
                            conversation.getCreatedAt(),
                            memberResponses,
                            latestMessagePreviews.get(conversation.getId()),
                            unread == null ? 0L : ((Number) unread[1]).longValue(),
                            unread == null ? 0L : ((Number) unread[2]).longValue()
                    );
                }).toList();

    }

    public ConversationReadProgress markReadThrough(UUID userId, UUID conversationId, long throughSequence) {
        return receiptService.markReadThrough(userId, conversationId, throughSequence);
    }

    @Transactional
    public ConversationResponse addMember(
            UUID actorId,
            UUID conversationId,
            AddMemberRequest request
    ) {
        membershipService.requireManager(conversationId, actorId);

        var conversation = conversationRepository.findById(conversationId)
                .orElseThrow(() -> new NotFoundException("Conversation not found"));

        if (conversation.getType().equals(ConversationType.DIRECT)) {
            throw new ConflictException(
                    "Create a group conversation instead of adding to a direct conversation"
            );
        }

        if (!userAccountRepository.existsById(request.userId())) {
            throw new NotFoundException("User not found");
        }

        if (convMemberRepository.existsByConversationIdAndUserId(conversationId, request.userId())) {
            throw new ConflictException("User is already a member");
        }

        long latestSequence = messageRepository
                .findTopByConversationIdOrderBySequenceNumberDesc(
                        conversationId
                )
                .map(Message::getSequenceNumber)
                .orElse(0L);

        var newMember = new ConversationMember(conversationId, request.userId(), request.role());

        newMember.softHideAt(latestSequence);

        convMemberRepository.save(newMember);

        var joinedUser = userAccountRepository.findById(request.userId())
                .orElseThrow(() -> new NotFoundException("User not found"));

        var recipientIds = convMemberRepository.
                findAllByConversationId(conversationId).stream()
                .map(ConversationMember::getUserId).toList();

        messageService.sendSystemMessage(
                actorId,
                conversationId,
                joinedUser.getDisplayName() + " joined",
                recipientIds
        );

        auditService.record(
                actorId,
                EventType.CONVERSATION_MEMBER_ADDED.name(),
                ResourceType.CONVERSATION.name(),
                conversationId.toString(),
                Map.of(
                        "userId", request.userId(),
                        "role", request.role().name()
                )
        );

        var response = toResponse(conversation);

        conversationEventService.conversationChangedForMembers(
                recipientIds,
                conversationId,
                actorId,
                EventType.CONVERSATION_UPDATED,
                response
        );

        return response;
    }

    @Transactional
    public ConversationResponse removeMember(
            UUID actorId,
            UUID conversationId,
            UUID memberUserId
    ) {
        membershipService.requireManager(conversationId, actorId);

        var conversation = conversationRepository.findById(conversationId)
                .orElseThrow(() -> new NotFoundException("Conversation not found"));

        if (conversation.getType().equals(ConversationType.DIRECT)) {
            throw new ConflictException(
                    "Direct conversation do not support member removal"
            );
        }

        if (memberUserId.equals(actorId)) {
            throw new ConflictException(
                    "Use delete conversation to leave for yourself"
            );
        }

        var targetMember =
                convMemberRepository.findByConversationIdAndUserId(conversationId, memberUserId)
                        .orElseThrow(() -> new NotFoundException("Member not found"));

        if (targetMember.getRole() == MemberRole.OWNER) {
            throw new ConflictException(
                    "Owner cannot be removed from group"
            );
        }

        var actor = userAccountRepository.findById(actorId)
                .orElseThrow(() -> new NotFoundException("Actor not found"));

        var removedUser = userAccountRepository.findById(memberUserId)
                .orElseThrow(() -> new NotFoundException("User not found"));

        convMemberRepository.delete(targetMember);

        receiptService.recalculateForRemovedMember(
                conversationId,
                memberUserId
        );

        var recipientIds = convMemberRepository.findAllByConversationId(conversationId).stream()
                .map(ConversationMember::getUserId).toList();

        messageService.sendSystemMessage(
                actorId,
                conversationId,
                actor.getDisplayName() + " removed " + removedUser.getDisplayName(),
                recipientIds
        );

        auditService.record(
                actorId,
                EventType.CONVERSATION_MEMBER_REMOVED.name(),
                ResourceType.CONVERSATION.name(),
                conversationId.toString(),
                Map.of(
                        "userId", memberUserId
                )
        );

        conversationEventService.memberRemoved(
                memberUserId,
                conversationId,
                actorId
        );

        var response = toResponse(conversation);

        conversationEventService.conversationChangedForMembers(
                recipientIds,
                conversationId,
                actorId,
                EventType.CONVERSATION_UPDATED,
                response
        );

        return response;
    }

    @Transactional
    public ConversationResponse update(
            UUID actorId,
            UUID conversationId,
            UpdateConversationRequest request
    ) {
        membershipService.requireManager(conversationId, actorId);

        var conversation = conversationRepository.findById(conversationId)
                .orElseThrow(() -> new NotFoundException("Conversation not found"));

        if (conversation.getType().equals(ConversationType.DIRECT)) {
            throw new ConflictException(
                    "Only group conversations can be updated"
            );
        }

        conversation.rename(request.title());

        auditService.record(
                actorId,
                EventType.CONVERSATION_UPDATED.name(),
                ResourceType.CONVERSATION.name(),
                conversationId.toString(),
                Map.of(
                        "title",
                        request.title() == null ? ""
                                : request.title()
                )
        );

        var actor = userAccountRepository.findById(actorId)
                .orElseThrow(() -> new NotFoundException("Actor not found"));

        var recipientIds = convMemberRepository.findAllByConversationId(conversationId).stream()
                .map(ConversationMember::getUserId).toList();

        messageService.sendSystemMessage(
                actorId,
                conversationId,
                actor.getDisplayName()
                        + " changed the group name to "
                        + conversation.getTitle(),
                recipientIds
        );

        var response = toResponse(conversation);

        conversationEventService.conversationChangedForMembers(
                recipientIds,
                conversationId,
                actorId,
                EventType.CONVERSATION_UPDATED,
                response
        );

        return response;
    }

    @Transactional
    public void deleteForUser(
            UUID actorId,
            UUID conversationId,
            boolean permanent
    ) {
        var actor = membershipService.requireMember(conversationId, actorId);

        var conversation = conversationRepository.findById(conversationId)
                .orElseThrow(() -> new NotFoundException("Conversation not found"));

        if (permanent
                && (
                conversation.getType() != ConversationType.GROUP
                        || actor.getRole() != MemberRole.OWNER
        )) {
            throw new ConflictException(
                    "Permanent delete is only available to the group owner"
            );
        }

        if (permanent) {
            var members = convMemberRepository.findAllByConversationId(conversationId);

            for (var member : members) {
                conversationEventService.conversationRemoved(
                        member.getUserId(),
                        conversationId,
                        actorId,
                        true
                );
            }

            conversationRepository.deleteById(conversationId);

            auditService.record(
                    actorId,
                    EventType.CONVERSATION_DELETED.name(),
                    ResourceType.CONVERSATION.name(),
                    conversationId.toString(),
                    Map.of(
                            "scope", "GROUP_HARD_DELETE"
                    )
            );

            return;
        }

        var latestSequence =
                messageRepository
                        .findTopByConversationIdOrderBySequenceNumberDesc(conversationId)
                        .map(Message::getSequenceNumber)
                        .orElse(0L);

        actor.softHideAt(latestSequence);

        convMemberRepository.save(actor);

        conversationEventService.conversationRemoved(
                actorId,
                conversationId,
                actorId,
                false
        );

        auditService.record(
                actorId,
                EventType.CONVERSATION_DELETED_FOR_USER.name(),
                ResourceType.CONVERSATION.name(),
                conversationId.toString(),
                Map.of()
        );
    }

    private Optional<Conversation> findDuplicateDirectConversation(
            LinkedHashSet<UUID> memberIds
    ) {
        return conversationRepository.findExistingDirectConversation(ConversationType.DIRECT, memberIds);
    }

    private ConversationResponse toResponse(Conversation conversation) {
        var memberResponses = convMemberRepository.findMemberResponses(conversation.getId());

        var latestMessagePreview = messageRepository
                .findTopByConversationIdOrderBySequenceNumberDesc(conversation.getId())
                .map(Message::getContent)
                .orElse(null);

        // Shared conversation payloads omit unread counts because they depend on the viewer.
        return new ConversationResponse(
                conversation.getId(),
                conversation.getType(),
                conversation.getTitle(),
                conversation.getCreatedBy(),
                conversation.getCreatedAt(),
                memberResponses,
                latestMessagePreview,
                null,
                null
        );
    }
}
