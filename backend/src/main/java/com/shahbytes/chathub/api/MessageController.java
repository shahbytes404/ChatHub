package com.shahbytes.chathub.api;

import com.shahbytes.chathub.api.dto.response.MessagePageResponse;
import com.shahbytes.chathub.api.dto.response.MessageResponse;
import com.shahbytes.chathub.api.dto.request.DeliveredReceiptsRequest;
import com.shahbytes.chathub.api.dto.request.ReceiptRequest;
import com.shahbytes.chathub.api.dto.response.ReceiptResponse;
import com.shahbytes.chathub.api.dto.request.SendMessageRequest;
import com.shahbytes.chathub.security.CurrentUser;
import com.shahbytes.chathub.service.MessageQueryService;
import com.shahbytes.chathub.service.MessageService;
import com.shahbytes.chathub.service.ReceiptService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.util.UUID;

@RestController
@RequestMapping("/api/conversations/{conversationId}/messages")
@RequiredArgsConstructor
public class MessageController {
    private final MessageService messageService;
    private final CurrentUser currentUser;
    private final ReceiptService receiptService;
    private final MessageQueryService messageQueryService;

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public MessageResponse send(
            Authentication authentication,
            @PathVariable UUID conversationId,
            @Valid @RequestBody SendMessageRequest request
    ) {
        return messageService.send(currentUser.id(authentication), conversationId, request);
    }

    @GetMapping
    public MessagePageResponse sync(
            Authentication authentication,
            @PathVariable UUID conversationId,
            @RequestParam(required = false) Long afterSequence,
            @RequestParam(required = false) Long beforeSequence,
            @RequestParam(required = false) Long aroundSequence,
            @RequestParam(defaultValue = "50") int size
    ) {
        if (beforeSequence != null && (afterSequence != null || beforeSequence <= 0)) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "beforeSequence must be positive and used without afterSequence"
            );
        }
        if (aroundSequence != null && (aroundSequence <= 0 || beforeSequence != null || afterSequence != null)) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "aroundSequence must be positive and used without beforeSequence or afterSequence"
            );
        }
        return messageQueryService.getMessages(
                currentUser.id(authentication), conversationId,
                afterSequence == null ? 0L : afterSequence, beforeSequence, aroundSequence, size
        );
    }

    @PostMapping("/{messageId}/receipts")
    public ReceiptResponse receipt(
            Authentication authentication,
            @PathVariable UUID conversationId,
            @PathVariable UUID messageId,
            @Valid @RequestBody ReceiptRequest request
    ) {
        return receiptService.acknowledge(
                currentUser.id(authentication), conversationId, messageId, request
        );
    }

    @PostMapping("/receipts/delivered")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delivered(
            Authentication authentication,
            @PathVariable UUID conversationId,
            @Valid @RequestBody DeliveredReceiptsRequest request
    ) {
        receiptService.acknowledgeDelivered(currentUser.id(authentication), conversationId, request.messageIds());
    }
}
