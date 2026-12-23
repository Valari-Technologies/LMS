package com.onetutor.live.dto;

import com.onetutor.live.entity.LiveSession;

import java.time.Instant;
import java.util.List;

public record LiveSessionResponse(
        Long id,
        Long courseId,
        String courseName,
        Long batchId,
        String batchName,
        String batchCode,
        Long sectionId,
        String sectionTitle,
        String title,
        String description,
        String recordingMetadata,
        Instant scheduledAt,
        Instant endTime,
        String meetingUrl,
        String status,
        List<SessionRecordingResponse> recordings,
        Instant createdAt,
        Boolean enrolled
) {
    private static final String REC_TAG_START = "<!--OT_REC_DATA:";
    private static final String REC_TAG_END = "-->";

    public static String stripRecordingComment(String desc) {
        if (desc == null) return null;
        int idx = desc.indexOf(REC_TAG_START);
        if (idx == -1) return desc;
        int endIdx = desc.indexOf(REC_TAG_END, idx);
        if (endIdx == -1) return desc.substring(0, idx).trim();
        return (desc.substring(0, idx) + desc.substring(endIdx + REC_TAG_END.length())).trim();
    }

    public static String extractRecordingComment(String desc) {
        if (desc == null) return null;
        int idx = desc.indexOf(REC_TAG_START);
        if (idx == -1) return null;
        int endIdx = desc.indexOf(REC_TAG_END, idx);
        if (endIdx == -1) return null;
        String json = desc.substring(idx + REC_TAG_START.length(), endIdx).trim();
        return json.isEmpty() ? null : json;
    }

    public static LiveSessionResponse from(LiveSession s, String joinUrl) {
        return from(s, joinUrl, true);
    }

    public static LiveSessionResponse from(LiveSession s, String joinUrl, Boolean enrolled) {
        String status = s.getStatus().name();
        String cleanDesc = stripRecordingComment(s.getDescription());
        String metadata = s.getRecordingMetadata();
        if (metadata == null || metadata.isBlank()) {
            metadata = extractRecordingComment(s.getDescription());
        }

        return new LiveSessionResponse(
                s.getId(),
                s.getCourse().getId(),
                s.getCourse().getName(),
                s.getBatch() != null ? s.getBatch().getId() : null,
                s.getBatch() != null ? s.getBatch().getName() : null,
                s.getBatch() != null ? s.getBatch().getCode() : null,
                s.getSection() != null ? s.getSection().getId() : null,
                s.getSection() != null ? s.getSection().getTitle() : null,
                s.getTitle(),
                cleanDesc,
                metadata,
                s.getScheduledAt(),
                s.getEndTime(),
                joinUrl != null ? joinUrl : s.getMeetingUrl(),
                status,
                s.getRecordings() != null ? s.getRecordings().stream().map(SessionRecordingResponse::from).toList() : List.of(),
                s.getCreatedAt(),
                enrolled != null ? enrolled : false
        );
    }
}
