package com.onetutor.live.controller;

import com.onetutor.live.service.ZoomWebhookService;
import org.springframework.web.bind.annotation.*;

import java.util.Map;

/**
 * Zoom calls this directly (no user session), so it is permitted publicly in SecurityConfig and
 * authenticated instead via the x-zm-signature HMAC check inside ZoomWebhookService. The raw
 * request body is needed byte-for-byte for signature verification, so it is read as a plain
 * String rather than deserialized into a DTO — mirrors PaymentController's Razorpay webhook.
 */
@RestController
@RequestMapping("/api/v1/zoom")
public class ZoomWebhookController {

    private final ZoomWebhookService zoomWebhookService;

    public ZoomWebhookController(ZoomWebhookService zoomWebhookService) {
        this.zoomWebhookService = zoomWebhookService;
    }

    @PostMapping("/webhook")
    public Map<String, Object> webhook(
            @RequestBody String rawBody,
            @RequestHeader(value = "x-zm-signature", required = false) String signature,
            @RequestHeader(value = "x-zm-request-timestamp", required = false) String timestamp) {
        Map<String, Object> challengeResponse = zoomWebhookService.handleWebhook(rawBody, signature, timestamp);
        return challengeResponse != null ? challengeResponse : Map.of("status", "ok");
    }
}
