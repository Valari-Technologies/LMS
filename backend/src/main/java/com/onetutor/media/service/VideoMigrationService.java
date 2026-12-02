package com.onetutor.media.service;

import com.onetutor.contents.entity.Content;
import com.onetutor.contents.entity.ContentType;
import com.onetutor.contents.repository.ContentRepository;
import com.onetutor.live.entity.SessionRecording;
import com.onetutor.live.repository.SessionRecordingRepository;
import com.onetutor.media.entity.MediaAsset;
import com.onetutor.media.repository.MediaAssetRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.scheduling.annotation.Async;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * One-time idempotent migration that converts existing public Cloudinary video URLs
 * across MediaAssets, Course Contents, and SessionRecordings into authenticated
 * Cloudinary delivery with HLS streaming profiles and removes raw public URLs from DB fields.
 */
@Service
public class VideoMigrationService {

    private static final Logger log = LoggerFactory.getLogger(VideoMigrationService.class);
    private static final Pattern MEDIA_FILE_PATTERN = Pattern.compile("(?:/media/files/|secure-video://media/)(\\d+)");

    private final CloudinaryService cloudinaryService;
    private final MediaAssetRepository mediaAssetRepository;
    private final ContentRepository contentRepository;
    private final SessionRecordingRepository sessionRecordingRepository;

    public VideoMigrationService(CloudinaryService cloudinaryService,
                                 MediaAssetRepository mediaAssetRepository,
                                 ContentRepository contentRepository,
                                 SessionRecordingRepository sessionRecordingRepository) {
        this.cloudinaryService = cloudinaryService;
        this.mediaAssetRepository = mediaAssetRepository;
        this.contentRepository = contentRepository;
        this.sessionRecordingRepository = sessionRecordingRepository;
    }

    @Async
    @Transactional
    @EventListener(ApplicationReadyEvent.class)
    public void migrateOnStartup() {
        try {
            Map<String, Integer> summary = migrateAllVideos();
            int total = summary.getOrDefault("mediaMigrated", 0)
                    + summary.getOrDefault("contentsMigrated", 0)
                    + summary.getOrDefault("recordingsMigrated", 0);
            if (total > 0) {
                log.info("[VideoMigrationService] Startup migration completed: {}", summary);
            }
        } catch (Exception e) {
            log.warn("[VideoMigrationService] Startup video migration encountered an error: {}", e.getMessage());
        }
    }

    @Transactional
    public Map<String, Integer> migrateAllVideos() {
        int mediaMigrated = 0;
        int contentsMigrated = 0;
        int recordingsMigrated = 0;
        int failed = 0;

        if (!cloudinaryService.isConfigured()) {
            log.debug("[VideoMigrationService] Cloudinary not configured; skipping migration.");
            Map<String, Integer> skipped = new LinkedHashMap<>();
            skipped.put("mediaMigrated", 0);
            skipped.put("contentsMigrated", 0);
            skipped.put("recordingsMigrated", 0);
            skipped.put("failed", 0);
            return skipped;
        }

        // 1. Migrate MediaAsset videos first so Contents/Recordings referencing them can inherit publicId
        for (MediaAsset asset : mediaAssetRepository.findAll()) {
            try {
                boolean isVideo = "video".equalsIgnoreCase(asset.getFileType())
                        || (asset.getMimeType() != null && asset.getMimeType().toLowerCase().startsWith("video/"));
                String path = asset.getStoragePath();
                if (!isVideo && (path == null || !path.contains("cloudinary.com/") || !path.contains("/video/"))) {
                    continue;
                }
                boolean needsUpdate = !"authenticated".equalsIgnoreCase(asset.getAccessMode())
                        || asset.getCloudinaryPublicId() == null || asset.getCloudinaryPublicId().isBlank()
                        || (path != null && path.contains("cloudinary.com/"));
                if (!needsUpdate) {
                    continue;
                }

                String publicId = asset.getCloudinaryPublicId();
                String format = asset.getCloudinaryFormat();
                String deliveryType = asset.getAccessMode();
                if ((publicId == null || publicId.isBlank()) && path != null && path.contains("cloudinary.com/")) {
                    var parsed = cloudinaryService.parseCloudinaryUrl(path);
                    if (parsed != null) {
                        publicId = parsed.get("public_id");
                        format = parsed.get("format");
                        deliveryType = parsed.get("delivery_type");
                    }
                }
                if ((publicId == null || publicId.isBlank()) && asset.getThumbnailPath() != null && !asset.getThumbnailPath().startsWith("local_")) {
                    publicId = asset.getThumbnailPath();
                }

                if (publicId != null && !publicId.isBlank()) {
                    if ("authenticated".equalsIgnoreCase(deliveryType) || cloudinaryService.migrateVideoToAuthenticated(publicId)) {
                        asset.setCloudinaryPublicId(publicId);
                        asset.setCloudinaryFormat(format);
                        asset.setAccessMode("authenticated");
                        asset.setStoragePath("cloudinary://authenticated/" + publicId);
                        mediaAssetRepository.save(asset);
                        mediaMigrated++;
                    } else {
                        failed++;
                    }
                }
            } catch (Exception e) {
                failed++;
                log.warn("[VideoMigrationService] Failed migrating MediaAsset #{}: {}", asset.getId(), e.getMessage());
            }
        }

        // 2. Migrate Course Video Contents
        for (Content content : contentRepository.findAll()) {
            try {
                if (content.getContentType() != ContentType.VIDEO) {
                    continue;
                }
                String ref = content.getMediaReference();
                if (isYouTubeUrl(ref)) {
                    continue;
                }
                boolean needsUpdate = !"authenticated".equalsIgnoreCase(content.getAccessMode())
                        || content.getCloudinaryPublicId() == null || content.getCloudinaryPublicId().isBlank()
                        || (ref != null && ref.contains("cloudinary.com/"));
                if (!needsUpdate) {
                    continue;
                }

                MediaAsset linkedAsset = findLinkedMediaAsset(ref);
                if (linkedAsset != null && linkedAsset.getCloudinaryPublicId() != null && !linkedAsset.getCloudinaryPublicId().isBlank()) {
                    content.setCloudinaryPublicId(linkedAsset.getCloudinaryPublicId());
                    content.setCloudinaryFormat(linkedAsset.getCloudinaryFormat());
                    content.setAccessMode(linkedAsset.getAccessMode() != null ? linkedAsset.getAccessMode() : "authenticated");
                    content.setMediaReference("cloudinary://" + content.getAccessMode() + "/" + linkedAsset.getCloudinaryPublicId());
                    contentRepository.save(content);
                    contentsMigrated++;
                    continue;
                }

                String publicId = content.getCloudinaryPublicId();
                String format = content.getCloudinaryFormat();
                String deliveryType = content.getAccessMode();
                if ((publicId == null || publicId.isBlank()) && ref != null && ref.contains("cloudinary.com/")) {
                    var parsed = cloudinaryService.parseCloudinaryUrl(ref);
                    if (parsed != null) {
                        publicId = parsed.get("public_id");
                        format = parsed.get("format");
                        deliveryType = parsed.get("delivery_type");
                    }
                }
                if (publicId != null && !publicId.isBlank()) {
                    if ("authenticated".equalsIgnoreCase(deliveryType) || cloudinaryService.migrateVideoToAuthenticated(publicId)) {
                        content.setCloudinaryPublicId(publicId);
                        content.setCloudinaryFormat(format);
                        content.setAccessMode("authenticated");
                        content.setMediaReference("cloudinary://authenticated/" + publicId);
                        contentRepository.save(content);
                        contentsMigrated++;
                    } else {
                        failed++;
                    }
                }
            } catch (Exception e) {
                failed++;
                log.warn("[VideoMigrationService] Failed migrating Content #{}: {}", content.getId(), e.getMessage());
            }
        }

        // 3. Migrate Live Session Recordings
        for (SessionRecording rec : sessionRecordingRepository.findAll()) {
            try {
                String url = rec.getUrl();
                boolean needsUpdate = (rec.getCloudinaryPublicId() == null || rec.getCloudinaryPublicId().isBlank())
                        || !"authenticated".equalsIgnoreCase(rec.getAccessMode())
                        || (url != null && url.contains("cloudinary.com/"));
                if (!needsUpdate) {
                    continue;
                }

                MediaAsset asset = rec.getMediaAsset() != null ? rec.getMediaAsset() : findLinkedMediaAsset(url);
                if (asset != null && asset.getCloudinaryPublicId() != null && !asset.getCloudinaryPublicId().isBlank()) {
                    rec.setCloudinaryPublicId(asset.getCloudinaryPublicId());
                    rec.setCloudinaryFormat(asset.getCloudinaryFormat());
                    rec.setAccessMode(asset.getAccessMode() != null ? asset.getAccessMode() : "authenticated");
                    rec.setUrl("cloudinary://" + rec.getAccessMode() + "/" + asset.getCloudinaryPublicId());
                    sessionRecordingRepository.save(rec);
                    recordingsMigrated++;
                    continue;
                }

                String publicId = rec.getCloudinaryPublicId();
                String format = rec.getCloudinaryFormat();
                String deliveryType = rec.getAccessMode();
                if ((publicId == null || publicId.isBlank()) && url != null && url.contains("cloudinary.com/")) {
                    var parsed = cloudinaryService.parseCloudinaryUrl(url);
                    if (parsed != null) {
                        publicId = parsed.get("public_id");
                        format = parsed.get("format");
                        deliveryType = parsed.get("delivery_type");
                    }
                }
                if (publicId != null && !publicId.isBlank()) {
                    if ("authenticated".equalsIgnoreCase(deliveryType) || cloudinaryService.migrateVideoToAuthenticated(publicId)) {
                        rec.setCloudinaryPublicId(publicId);
                        rec.setCloudinaryFormat(format);
                        rec.setAccessMode("authenticated");
                        rec.setUrl("cloudinary://authenticated/" + publicId);
                        sessionRecordingRepository.save(rec);
                        recordingsMigrated++;
                    } else {
                        failed++;
                    }
                }
            } catch (Exception e) {
                failed++;
                log.warn("[VideoMigrationService] Failed migrating SessionRecording #{}: {}", rec.getId(), e.getMessage());
            }
        }

        Map<String, Integer> result = new LinkedHashMap<>();
        result.put("mediaMigrated", mediaMigrated);
        result.put("contentsMigrated", contentsMigrated);
        result.put("recordingsMigrated", recordingsMigrated);
        result.put("failed", failed);
        return result;
    }

    private MediaAsset findLinkedMediaAsset(String ref) {
        if (ref == null) return null;
        Matcher m = MEDIA_FILE_PATTERN.matcher(ref);
        if (m.find()) {
            try {
                Long id = Long.parseLong(m.group(1));
                return mediaAssetRepository.findById(id).orElse(null);
            } catch (Exception ignored) {}
        }
        return null;
    }

    private boolean isYouTubeUrl(String ref) {
        if (ref == null) return false;
        String lower = ref.toLowerCase();
        return lower.contains("youtube.com") || lower.contains("youtu.be");
    }
}
