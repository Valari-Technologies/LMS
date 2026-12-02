package com.onetutor.live.dto;

import com.onetutor.live.entity.SessionRecording;

import java.time.Instant;

public record SessionRecordingResponse(
        Long id,
        Long mediaAssetId,
        String url,
        String recordingUrl,
        Integer duration,
        String subtitleUrl,
        String subtitleStatus,
        String subtitleLanguage,
        Integer subtitleProgress,
        Double averageRating,
        Integer totalRatings,
        Integer userRating,
        String userComment,
        String status,
        Long uploadedById,
        String uploadedByName,
        String uploadedByRole,
        Instant createdAt,
        Instant updatedAt
) {
    public static SessionRecordingResponse from(SessionRecording r) {
        return from(r, null, 0, null, null);
    }

    public static SessionRecordingResponse from(SessionRecording r, Double averageRating, Integer totalRatings, Integer userRating, String userComment) {
        return from(r, null, averageRating, totalRatings, userRating, userComment);
    }

    public static SessionRecordingResponse from(SessionRecording r, String urlOverride, Double averageRating, Integer totalRatings, Integer userRating, String userComment) {
        if (urlOverride != null && !urlOverride.isBlank()) {
            return new SessionRecordingResponse(
                    r.getId(),
                    r.getMediaAsset() != null ? r.getMediaAsset().getId() : null,
                    urlOverride,
                    urlOverride,
                    r.getDuration(),
                    r.getSubtitleUrl(),
                    r.getSubtitleStatus() != null ? r.getSubtitleStatus() : "PENDING",
                    r.getSubtitleLanguage() != null ? r.getSubtitleLanguage() : "en",
                    r.getSubtitleProgress() != null ? r.getSubtitleProgress() : 0,
                    averageRating,
                    totalRatings != null ? totalRatings : 0,
                    userRating,
                    userComment,
                    r.getStatus() != null ? r.getStatus() : "PUBLISHED",
                    r.getUploadedBy() != null ? r.getUploadedBy().getId() : null,
                    r.getUploadedBy() != null ? r.getUploadedBy().getName() : null,
                    r.getUploadedBy() != null && r.getUploadedBy().getRole() != null ? r.getUploadedBy().getRole().name() : null,
                    r.getCreatedAt(),
                    r.getUpdatedAt()
            );
        }
        String finalUrl = r.getUrl();
        if (r.getMediaAsset() != null) {
            String assetStorage = r.getMediaAsset().getStoragePath();
            if (assetStorage != null && (assetStorage.startsWith("http://") || assetStorage.startsWith("https://"))) {
                finalUrl = assetStorage;
            } else if (finalUrl == null || finalUrl.isBlank()) {
                finalUrl = "/api/v1/media/files/" + r.getMediaAsset().getId();
            }
        }
        return new SessionRecordingResponse(
                r.getId(),
                r.getMediaAsset() != null ? r.getMediaAsset().getId() : null,
                finalUrl,
                finalUrl,
                r.getDuration(),
                r.getSubtitleUrl(),
                r.getSubtitleStatus() != null ? r.getSubtitleStatus() : "PENDING",
                r.getSubtitleLanguage() != null ? r.getSubtitleLanguage() : "en",
                r.getSubtitleProgress() != null ? r.getSubtitleProgress() : 0,
                averageRating,
                totalRatings != null ? totalRatings : 0,
                userRating,
                userComment,
                r.getStatus() != null ? r.getStatus() : "PUBLISHED",
                r.getUploadedBy() != null ? r.getUploadedBy().getId() : null,
                r.getUploadedBy() != null ? r.getUploadedBy().getName() : null,
                r.getUploadedBy() != null && r.getUploadedBy().getRole() != null ? r.getUploadedBy().getRole().name() : null,
                r.getCreatedAt(),
                r.getUpdatedAt()
        );
    }
}
