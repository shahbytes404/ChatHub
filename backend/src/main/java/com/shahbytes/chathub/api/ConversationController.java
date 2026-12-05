package com.shahbytes.chathub.api;

import com.shahbytes.chathub.api.dto.request.AddMemberRequest;
import com.shahbytes.chathub.api.dto.response.ConversationResponse;
import com.shahbytes.chathub.api.dto.response.ConversationReadProgress;
import com.shahbytes.chathub.api.dto.request.CreateConversationRequest;
import com.shahbytes.chathub.api.dto.request.UpdateConversationRequest;
import com.shahbytes.chathub.security.CurrentUser;
import com.shahbytes.chathub.service.ConversationService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api/conversations")
@RequiredArgsConstructor
public class ConversationController {
    private final ConversationService conversationService;
    private final CurrentUser currentUser;

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public ConversationResponse created(
            Authentication authentication,
            @Valid @RequestBody CreateConversationRequest createConversationRequest
    ) {
        return conversationService.create(currentUser.id(authentication), createConversationRequest);
    }

    @GetMapping("/{conversationId}")
    public ConversationResponse get(
            Authentication authentication,
            @PathVariable("conversationId") UUID conversationId
    ) {
        return conversationService.get(currentUser.id(authentication), conversationId);
    }

    @GetMapping
    public List<ConversationResponse> list(Authentication authentication) {
        return conversationService.list(currentUser.id(authentication));
    }

    @PostMapping("/{conversationId}/read")
    public ConversationReadProgress markRead(
            Authentication authentication,
            @PathVariable UUID conversationId,
            @RequestParam long throughSequence
    ) {
        if (throughSequence <= 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "throughSequence must be positive");
        }
        return conversationService.markReadThrough(currentUser.id(authentication), conversationId, throughSequence);
    }

    @PostMapping("/{conversationId}/members")
    public ConversationResponse addMember(
            Authentication authentication,
            @PathVariable("conversationId") UUID conversationId,
            @Valid @RequestBody AddMemberRequest request
    ) {
        return conversationService.addMember(currentUser.id(authentication), conversationId, request);
    }

    @DeleteMapping("/{conversationId}/members/{userId}")
    public ConversationResponse removeMember(
            Authentication authentication,
            @PathVariable("conversationId") UUID conversationId,
            @PathVariable("userId") UUID userId
    ) {
        return conversationService.removeMember(currentUser.id(authentication), conversationId, userId);
    }

    @PatchMapping("/{conversationId}")
    public ConversationResponse update(
            Authentication authentication,
            @PathVariable("conversationId") UUID conversationId,
            @Valid @RequestBody UpdateConversationRequest request
    ) {
        return conversationService.update(currentUser.id(authentication), conversationId, request);
    }

    @DeleteMapping("/{conversationId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(
            Authentication authentication,
            @PathVariable("conversationId") UUID conversationId,
            @RequestParam(
                    name = "permanent",
                    defaultValue = "false"
            ) boolean permanent
    ) {
        conversationService.deleteForUser(
                currentUser.id(authentication),
                conversationId,
                permanent
        );
    }
}
