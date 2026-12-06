package com.shahbytes.chathub.service;

import com.shahbytes.chathub.api.dto.response.PresenceResponse;
import com.shahbytes.chathub.exception.ForbiddenException;
import com.shahbytes.chathub.repository.ConversationMemberRepository;
import com.shahbytes.chathub.repository.UserBlockRepository;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DataAccessException;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.script.DefaultRedisScript;
import org.springframework.stereotype.Service;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.UUID;

@Service
public class PresenceService {
    private static final int SNAPSHOT_BATCH_SIZE = 100;

    // Store each tab's expiry as a score. Refreshing one tab never extends another tab's presence.
    private static final DefaultRedisScript<Long> HEARTBEAT = new DefaultRedisScript<>("""
            local clock = redis.call('TIME')
            local now = tonumber(clock[1]) * 1000 + math.floor(tonumber(clock[2]) / 1000)
            local ttl = tonumber(ARGV[2])
            redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now)
            redis.call('ZADD', KEYS[1], now + ttl, ARGV[1])
            redis.call('PEXPIRE', KEYS[1], ttl)
            redis.call('SET', KEYS[2], string.format('%.0f', now))
            return 1
            """, Long.class);

    private static final DefaultRedisScript<Long> DISCONNECT = new DefaultRedisScript<>("""
            local expiry = redis.call('ZSCORE', KEYS[1], ARGV[1])
            if not expiry then return 0 end
            redis.call('ZREM', KEYS[1], ARGV[1])
            local clock = redis.call('TIME')
            local now = tonumber(clock[1]) * 1000 + math.floor(tonumber(clock[2]) / 1000)
            if tonumber(expiry) > now then
                redis.call('SET', KEYS[2], string.format('%.0f', now))
            end
            return 1
            """, Long.class);

    // Read both fields for each contact against the same Redis clock, in bounded batches.
    private static final DefaultRedisScript<List> SNAPSHOT = new DefaultRedisScript<>("""
            local clock = redis.call('TIME')
            local now = tonumber(clock[1]) * 1000 + math.floor(tonumber(clock[2]) / 1000)
            local result = {}
            for index = 1, #KEYS, 2 do
                table.insert(result, redis.call('ZCOUNT', KEYS[index], '(' .. now, '+inf'))
                table.insert(result, redis.call('GET', KEYS[index + 1]) or '')
            end
            return result
            """, List.class);

    private final StringRedisTemplate redisTemplate;
    private final ConversationMemberRepository memberRepository;
    private final UserBlockRepository userBlockRepository;
    private final String ttlMillis;

    public PresenceService(
            StringRedisTemplate redisTemplate,
            ConversationMemberRepository memberRepository,
            UserBlockRepository userBlockRepository,
            @Value("${chathub.presence.ttl}") Duration ttl
    ) {
        this.redisTemplate = redisTemplate;
        this.memberRepository = memberRepository;
        this.userBlockRepository = userBlockRepository;
        this.ttlMillis = Long.toString(ttl.toMillis());
    }

    public void connected(UUID userId, String sessionId) {
        heartbeat(userId, sessionId);
    }

    public void heartbeat(UUID userId, String sessionId) {
        if (sessionId == null) {
            return;
        }
        try {
            redisTemplate.execute(HEARTBEAT, keysFor(userId), sessionId, ttlMillis);
        } catch (DataAccessException ignored) {
            // Presence failures should not interrupt the WebSocket session.
        }
    }

    public void disconnected(UUID userId, String sessionId) {
        try {
            redisTemplate.execute(DISCONNECT, keysFor(userId), sessionId);
        } catch (DataAccessException ignored) {
            // The session will expire if Redis cannot accept the disconnect.
        }
    }

    public boolean isOnline(UUID userId) {
        try {
            return readPresence(List.of(userId)).get(0).online();
        } catch (DataAccessException ignored) {
            return false;
        }
    }

    public PresenceResponse get(UUID viewerId, UUID userId) {
        if (!visiblePeers(viewerId, List.of(userId)).contains(userId)) {
            throw new ForbiddenException("Presence is unavailable for this user");
        }
        return readPresence(List.of(userId)).get(0);
    }

    public List<PresenceResponse> list(UUID viewerId, UUID conversationId) {
        var members = memberRepository.findAllByConversationId(conversationId)
                .stream().map(member -> member.getUserId()).toList();
        return readPresence(visiblePeers(viewerId, members));
    }

    public List<PresenceResponse> contacts(UUID viewerId) {
        return readPresence(visiblePeers(viewerId, memberRepository.findContactIds(viewerId)));
    }

    private List<UUID> visiblePeers(UUID viewerId, List<UUID> ids) {
        if (ids.isEmpty()) {
            return List.of();
        }
        var blocked = new HashSet<>(userBlockRepository.findBlockedPeers(viewerId, ids));
        return ids.stream().filter(id -> !blocked.contains(id)).toList();
    }

    private List<PresenceResponse> readPresence(List<UUID> ids) {
        var results = new ArrayList<PresenceResponse>(ids.size());
        for (int start = 0; start < ids.size(); start += SNAPSHOT_BATCH_SIZE) {
            var batch = ids.subList(start, Math.min(start + SNAPSHOT_BATCH_SIZE, ids.size()));
            var keys = batch.stream().flatMap(userId -> keysFor(userId).stream()).toList();
            List<?> values = redisTemplate.execute(SNAPSHOT, keys);
            if (values == null) {
                throw new DataAccessResourceFailureException("Presence snapshot unavailable");
            }
            for (int index = 0; index < batch.size(); index++) {
                var lastSeen = values.get(index * 2 + 1).toString();
                results.add(new PresenceResponse(batch.get(index), ((Number) values.get(index * 2)).longValue() > 0,
                        parseLastSeen(lastSeen)));
            }
        }
        return results;
    }

    private static Instant parseLastSeen(String value) {
        if (value.isEmpty()) {
            return null;
        }
        // Older deployments stored last-seen values as ISO timestamps.
        return value.indexOf('T') >= 0 ? Instant.parse(value) : Instant.ofEpochMilli(Long.parseLong(value));
    }

    private static List<String> keysFor(UUID userId) {
        String prefix = "presence:user:" + userId;
        return List.of(prefix + ":session-expiries", prefix + ":last-seen");
    }
}
