package com.shahbytes.chathub.api.dto.response;

import com.fasterxml.jackson.annotation.JsonInclude;

import java.util.List;

/** Each cursor gives the boundary for another page in a direction covered by the request. */
public record MessagePageResponse(
        List<MessageResponse> messages,
        @JsonInclude(JsonInclude.Include.ALWAYS) Long nextAfterSequence,
        @JsonInclude(JsonInclude.Include.ALWAYS) Long nextBeforeSequence,
        boolean hasMore
) {
}
