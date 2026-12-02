package com.onetutor.videos.dto;

import java.time.Instant;

public record SecureVideoAuthorizationResponse(
        String playbackToken,
        String hlsUrl,
        String fallbackUrl,
        String externalUrl,
        long ttlSeconds,
        Instant expiresAt,
        String watermarkText,
        String userEmail,
        Long userId,
        String resourceType,
        Long resourceId
) {}
