package com.shahbytes.chathub.repository;

import com.shahbytes.chathub.domain.UserBlock;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Collection;
import java.util.List;
import java.util.UUID;

public interface UserBlockRepository extends JpaRepository<UserBlock, UUID> {

    boolean existsByBlockerIdAndBlockedId(UUID blockerId, UUID blockedId);

    void deleteByBlockerIdAndBlockedId(UUID blockerId, UUID blockedId);

    @Query("""
            select distinct case when block.blockerId = :userId then block.blockedId else block.blockerId end
            from UserBlock block
            where (block.blockerId = :userId and block.blockedId in :peerIds)
               or (block.blockedId = :userId and block.blockerId in :peerIds)
            """)
    List<UUID> findBlockedPeers(
            @Param("userId") UUID userId,
            @Param("peerIds") Collection<UUID> peerIds
    );


}
