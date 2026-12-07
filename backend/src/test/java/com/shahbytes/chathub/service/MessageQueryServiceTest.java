package com.shahbytes.chathub.service;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.shahbytes.chathub.api.dto.response.MessagePageResponse;
import com.shahbytes.chathub.api.dto.response.MessageResponse;
import com.shahbytes.chathub.domain.ConversationMember;
import com.shahbytes.chathub.domain.Message;
import com.shahbytes.chathub.domain.type.MemberRole;
import com.shahbytes.chathub.domain.type.MessageType;
import com.shahbytes.chathub.repository.ConversationMemberRepository;
import com.shahbytes.chathub.repository.MessageReceiptRepository;
import com.shahbytes.chathub.repository.MessageRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.SliceImpl;
import tools.jackson.databind.json.JsonMapper;

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class MessageQueryServiceTest {
    private final UUID userId = UUID.randomUUID();
    private final UUID conversationId = UUID.randomUUID();
    private final PageRequest pageRequest = PageRequest.of(0, 2);
    private final MembershipService membershipService = mock(MembershipService.class);
    private final MessageRepository messageRepository = mock(MessageRepository.class);
    private final MessageQueryService service = new MessageQueryService(
            membershipService,
            messageRepository,
            mock(MessageReceiptRepository.class),
            new MessageReceiptStateService(),
            mock(ConversationMemberRepository.class)
    );

    @BeforeEach
    void setUp() {
        when(membershipService.requireMember(conversationId, userId))
                .thenReturn(new ConversationMember(conversationId, userId, MemberRole.MEMBER));
    }

    @ParameterizedTest
    @CsvSource({"true, 4", "false,"})
    void newerPageReturnsCursorOnlyWhenAnotherNewerPageExists(boolean hasMore, Long nextCursor) {
        when(messageRepository.findVisibleMessagesAfterSequence(userId, conversationId, 2L, pageRequest))
                .thenReturn(new SliceImpl<>(List.of(message(3), message(4)), pageRequest, hasMore));

        var page = service.getMessages(userId, conversationId, 2L, null, null, 2);

        assertThat(page.messages()).extracting(MessageResponse::sequenceNumber).containsExactly(3L, 4L);
        assertThat(page.nextAfterSequence()).isEqualTo(nextCursor);
        assertThat(page.nextBeforeSequence()).isNull();
        assertThat(page.hasMore()).isEqualTo(hasMore);
    }

    @ParameterizedTest
    @CsvSource({"0, true, 3", "5, true, 3", "5, false,"})
    void latestAndOlderPagesReturnOnlyAnOlderCursor(long before, boolean hasMore, Long nextCursor) {
        when(messageRepository.findLatestVisibleMessages(userId, conversationId, 0L, before, pageRequest))
                .thenReturn(new SliceImpl<>(List.of(message(4), message(3)), pageRequest, hasMore));

        var page = service.getMessages(userId, conversationId, null, before == 0 ? null : before, null, 2);

        assertThat(page.messages()).extracting(MessageResponse::sequenceNumber).containsExactly(3L, 4L);
        assertThat(page.nextBeforeSequence()).isEqualTo(nextCursor);
        assertThat(page.nextAfterSequence()).isNull();
        assertThat(page.hasMore()).isEqualTo(hasMore);
    }

    @Test
    void searchPageCanHaveMoreOlderMessagesWithNoNewerCursor() {
        when(messageRepository.findLatestVisibleMessages(userId, conversationId, 0L, 5L, pageRequest))
                .thenReturn(new SliceImpl<>(List.of(message(4), message(3)), pageRequest, true));
        when(messageRepository.findVisibleMessagesAfterSequence(userId, conversationId, 4L, pageRequest))
                .thenReturn(new SliceImpl<>(List.of(message(5)), pageRequest, false));

        var page = service.getMessages(userId, conversationId, null, null, 4L, 2);

        assertThat(page.nextBeforeSequence()).isEqualTo(3L);
        assertThat(page.nextAfterSequence()).isNull();
        assertThat(page.hasMore()).isTrue();
    }

    @Test
    void responseIncludesNullCursorsWithNonNullSerializationDefaults() {
        var mapper = JsonMapper.builder()
                .changeDefaultPropertyInclusion(value -> value.withValueInclusion(JsonInclude.Include.NON_NULL))
                .build();

        var json = mapper.valueToTree(new MessagePageResponse(List.of(), null, null, false));

        assertThat(json.path("nextBeforeSequence").isNull()).isTrue();
        assertThat(json.path("nextAfterSequence").isNull()).isTrue();
    }

    private Message message(long sequenceNumber) {
        return new Message(conversationId, userId, "message-" + sequenceNumber, sequenceNumber, MessageType.TEXT, "Hello");
    }
}
