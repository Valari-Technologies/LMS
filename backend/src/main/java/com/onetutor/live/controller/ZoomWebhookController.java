package com.onetutor.live.controller;

import com.onetutor.config.ZoomProperties;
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
    private final ZoomProperties zoomProperties;

    public ZoomWebhookController(ZoomWebhookService zoomWebhookService, ZoomProperties zoomProperties) {
        this.zoomWebhookService = zoomWebhookService;
        this.zoomProperties = zoomProperties;
    }

    @PostMapping("/webhook")
    public Map<String, Object> webhook(
            @RequestBody String rawBody,
            @RequestHeader(value = "x-zm-signature", required = false) String signature,
            @RequestHeader(value = "x-zm-request-timestamp", required = false) String timestamp) {
        Map<String, Object> challengeResponse = zoomWebhookService.handleWebhook(rawBody, signature, timestamp);
        return challengeResponse != null ? challengeResponse : Map.of("status", "ok");
    }

    // Temporary diagnostic endpoint — no secrets exposed, just config presence/length. Remove once
    // Render env var wiring is confirmed working.
    @GetMapping("/webhook/status")
    public Map<String, Object> status() {
        String token = zoomProperties.getWebhookSecretToken();
        return Map.of(
                "webhookConfigured", zoomProperties.isWebhookConfigured(),
                "configured", zoomProperties.isConfigured(),
                "enabled", zoomProperties.isEnabled(),
                "webhookTokenLength", token == null ? 0 : token.length(),
                "accountIdLength", zoomProperties.getAccountId() == null ? 0 : zoomProperties.getAccountId().length(),
                "hostEmailSet", zoomProperties.getHostEmail() != null && !zoomProperties.getHostEmail().isBlank()
        );
    }
}
