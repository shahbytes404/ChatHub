package com.shahbytes.chathub.repository;

import com.shahbytes.chathub.api.dto.response.ConversationMemberResponse;
import com.shahbytes.chathub.api.dto.response.MemberResponse;
import com.shahbytes.chathub.domain.ConversationMember;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface ConversationMemberRepository extends JpaRepository<ConversationMember, UUID> {

    Optional<ConversationMember> findByConversationIdAndUserId(
            UUID conversationId, UUID userId
    );

    // Read receipts can finish out of order. Advance the cursor atomically in the database.
    @Modifying
    @Query("""
            update ConversationMember cm set cm.lastReadSequence = :sequence
            where cm.conversationId = :conversationId and cm.userId = :userId
                and cm.lastReadSequence < :sequence
            """)
    int advanceLastReadSequence(
            @Param("conversationId") UUID conversationId,
            @Param("userId") UUID userId,
            @Param("sequence") long sequence
    );

    @Query("""
                SELECT new com.shahbytes.chathub.api.dto.response.MemberResponse(
                    cm.userId, u.displayName, cm.role, cm.lastReadSequence
                    )
                    FROM ConversationMember cm
                        JOIN UserAccount u
                            on u.id = cm.userId
                                WHERE cm.conversationId = :conversationId
            """)
    List<MemberResponse> findMemberResponses(
            @Param("conversationId") UUID conversationId
    );

    @Query("""
                SELECT new com.shahbytes.chathub.api.dto.response.ConversationMemberResponse(
                    cm.conversationId, cm.userId, u.displayName, cm.role, cm.lastReadSequence,
                                cm.hiddenAfterSequence
                    )
                    FROM ConversationMember cm
                        JOIN UserAccount u
                            on u.id = cm.userId
                                WHERE cm.conversationId IN :conversationIds
            """)
    List<ConversationMemberResponse> findConversationMemberResponses(
            @Param("conversationIds") Collection<UUID> conversationIds
    );

    boolean existsByConversationIdAndUserId(UUID conversationId, UUID userId);

    @Query("""
            select distinct peer.userId
            from ConversationMember viewer
            join ConversationMember peer on peer.conversationId = viewer.conversationId
            where viewer.userId = :userId and peer.userId <> :userId
            """)
    List<UUID> findContactIds(@Param("userId") UUID userId);

    @Query("""
                select cm.userId from ConversationMember cm
                    where cm.conversationId = :conversationId
                        and cm.userId <> :senderId
            """)
    List<UUID> findRecipientIds(
            UUID conversationId,
            UUID senderId
    );

    List<ConversationMember> findAllByConversationId(UUID conversationId);
}
