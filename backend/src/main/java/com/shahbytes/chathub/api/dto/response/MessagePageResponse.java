package com.shahbytes.chathub.api.dto.response;

import java.util.List;

/**
 * For a page around a search result, a cursor is present only if more messages
 * exist in that direction. The after cursor on a regular page also supports
 * fetching messages that arrive later.
 */
public record MessagePageResponse(
        List<MessageResponse> messages,
        Long nextAfterSequence,
        Long nextBeforeSequence,
        boolean hasMore
) {
}
