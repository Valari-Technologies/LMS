package com.onetutor.live.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;

import java.time.Instant;

public record GenerateZoomLinkRequest(
        @NotBlank(message = "Title is required")
        String title,

        @NotNull(message = "Scheduled time is required")
        Instant scheduledAt,

        Instant endTime
) {}
