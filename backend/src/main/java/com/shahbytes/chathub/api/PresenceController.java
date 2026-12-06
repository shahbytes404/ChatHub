package com.shahbytes.chathub.api;

import com.shahbytes.chathub.api.dto.response.PresenceResponse;
import com.shahbytes.chathub.security.CurrentUser;
import com.shahbytes.chathub.service.MembershipService;
import com.shahbytes.chathub.service.PresenceService;
import lombok.RequiredArgsConstructor;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.UUID;

@RestController
@RequiredArgsConstructor
public class PresenceController {

    private final MembershipService membershipService;

    private final CurrentUser currentUser;

    private final PresenceService presenceService;

    @GetMapping("/api/presence/contacts")
    public List<PresenceResponse> contacts(Authentication authentication) {
        return presenceService.contacts(currentUser.id(authentication));
    }

    @GetMapping("/api/conversations/{conversationId}/presence/{userId}")
    public PresenceResponse get(
            Authentication authentication,
            @PathVariable UUID conversationId,
            @PathVariable UUID userId
    ) {
        var viewerId = currentUser.id(authentication);
        membershipService.requireMember(conversationId, viewerId);

        membershipService.requireMember(
                conversationId, userId
        );

        return presenceService.get(viewerId, userId);
    }

    @GetMapping("/api/conversations/{conversationId}/presence")
    public List<PresenceResponse> list(
            Authentication authentication,
            @PathVariable UUID conversationId
    ) {
        var viewerId = currentUser.id(authentication);
        membershipService.requireMember(conversationId, viewerId);
        return presenceService.list(viewerId, conversationId);
    }
}
