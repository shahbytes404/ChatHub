package com.shahbytes.chathub.repository;

import com.shahbytes.chathub.domain.Message;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Slice;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface MessageRepository extends JpaRepository<Message, UUID> {

    Optional<Message> findBySenderIdAndClientMessageId(UUID senderId, String clientMessageId);

    Optional<Message> findByIdAndConversationId(UUID id, UUID conversationId);

    /*
    select 1 from userBlock ub where
        (
            ub.blockerId = :userId
            and ub.blockedId = m.senderId
        )
        or
        (
            ub.blockerId = m.senderId
            and ub.blockedId = :userId
        )
     */

    Optional<Message> findTopByConversationIdOrderBySequenceNumberDesc(UUID conversationId);

    @Query("""
            select m from Message m 
                where m.conversationId = :conversationId
                    and m.sequenceNumber > :afterSequence
                        and(
                            m.senderId = :userId
                            or not exists (
                                select 1 
                                      from UserBlock ub
                                           where
                                            (
                                              ub.blockerId = :userId
                                              and ub.blockedId = m.senderId           
                                            )
                                            or
                                            (
                                              ub.blockerId = m.senderId
                                              and ub.blockedId = :userId           
                                            )
                                )
                            )
                        order by m.sequenceNumber asc
            """)
    Slice<Message> findVisibleMessagesAfterSequence(
            @Param("userId") UUID userId,
            @Param("conversationId") UUID conversationId,
            @Param("afterSequence") long afterSequence,
            Pageable pageable
    );
    
    // Zero opens the latest page. A positive cursor loads messages strictly before it.
    @Query("""
            select m from Message m 
                where m.conversationId = :conversationId
                    and m.sequenceNumber > :hiddenAfterSequence
                    and (:beforeSequence = 0 or m.sequenceNumber < :beforeSequence)
                        and(
                            m.senderId = :userId
                            or not exists (
                                select 1 
                                      from UserBlock ub
                                           where
                                            (
                                              ub.blockerId = :userId
                                              and ub.blockedId = m.senderId           
                                            )
                                            or
                                            (
                                              ub.blockerId = m.senderId
                                              and ub.blockedId = :userId           
                                            )
                                )
                            )
                        order by m.sequenceNumber desc
            """)
    Slice<Message> findLatestVisibleMessages(
            @Param("userId") UUID userId,
            @Param("conversationId") UUID conversationId,
            @Param("hiddenAfterSequence") long hiddenAfterSequence,
            @Param("beforeSequence") long beforeSequence,
            Pageable pageable
    );

    @Query("""
                select m
                    from Message m
                        join ConversationMember cm on cm.conversationId=m.conversationId
                            where cm.userId = :userId
                                and lower(m.content) like lower(concat('%',:query,'%'))
                                            order by m.createdAt desc
            """)
    Slice<Message> searchVisibleMessages(UUID userId, String query, Pageable pageable);

    @Query("""
            select m.conversationId, max(m.sequenceNumber) from Message m
                    where m.conversationId in :conversationIds
                            group by m.conversationId
            """)
    List<Object[]> findLatestSequences(
            @Param("conversationIds") Collection<UUID> conversationIds
    );

    @Query("""
            select m.conversationId, m.content
                    from Message m
                            join ConversationMember cm
                                    on cm.conversationId = m.conversationId
                                            and cm.userId = :userId
                   where m.conversationId in :conversationIds
                      and m.sequenceNumber > coalesce(cm.hiddenAfterSequence, 0)
            
                      and (
                             m.senderId = :userId
            
                             or not exists(
                                    select 1 from UserBlock ub
                                  where
                                   (ub.blockerId = :userId and ub.blockedId = m.senderId)
                                               or
                                   (ub.blockerId = m.senderId and ub.blockedId = :userId)
                              )
                     )
                     and m.sequenceNumber = (
                        select max(m2.sequenceNumber)
                                    from Message m2
                                      where m2.conversationId = m.conversationId
                                         and m2.sequenceNumber > coalesce(cm.hiddenAfterSequence, 0)
            
                                     and (
                             m2.senderId = :userId
            
                             or not exists(
                                    select 1 from UserBlock ub2
                                  where
                                   (ub2.blockerId = :userId and ub2.blockedId = m2.senderId)
                                               or
                                   (ub2.blockerId = m2.senderId and ub2.blockedId = :userId)
                              )
                     )
                        )
            
            """)
    List<Object[]> findLatestMessagePreviews(
            @Param("userId") UUID userId,
            @Param("conversationIds") Collection<UUID> conversationIds
    );

    @Query("""
            select m from Message m
                    join MessageReceipt r
                            on r.messageId = m.id
                                    where m.conversationId = :conversationId
                                            and r.userId = :userId
            """)
    List<Message> findMessageWithReceiptForUser(
            @Param("conversationId") UUID conversationId,
            @Param("userId") UUID userId
    );
}
