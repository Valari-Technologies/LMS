package com.onetutor.live.dto;

import java.time.Instant;

public record LiveClassroomJoinInfo(
        Long sessionId,
        Long courseId,
        String courseName,
        Long batchId,
        String batchName,
        String title,
        String description,
        Instant scheduledAt,
        Instant endTime,
        String zoomJoinUrl,
        String zoomStartUrl,
        Long zoomMeetingNumber,
        String zoomPassword,
        String userDisplayName,
        String userEmail,
        boolean isModerator,
        String status
) {}
