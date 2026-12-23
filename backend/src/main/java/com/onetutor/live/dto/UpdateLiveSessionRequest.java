package com.onetutor.live.dto;

import java.time.Instant;

public record UpdateLiveSessionRequest(
        Long courseId,
        Long batchId,
        String title,
        String description,
        Instant scheduledAt,
        Instant endTime,
        String meetingUrl,
        String status,
        String recordingMetadata
) {
    public UpdateLiveSessionRequest(Long courseId, Long batchId, String title, String description,
                                    Instant scheduledAt, Instant endTime, String meetingUrl, String status) {
        this(courseId, batchId, title, description, scheduledAt, endTime, meetingUrl, status, null);
    }
}
