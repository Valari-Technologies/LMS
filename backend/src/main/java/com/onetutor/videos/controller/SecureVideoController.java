package com.onetutor.videos.controller;

import com.onetutor.common.ApiResponse;
import com.onetutor.media.service.VideoMigrationService;
import com.onetutor.users.entity.User;
import com.onetutor.videos.dto.SecureVideoAuthorizationResponse;
import com.onetutor.videos.service.SecureVideoService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.HttpHeaders;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.io.IOException;
import java.util.Map;

/**
 * Authorization & short-lived proxy streaming endpoints for course lessons,
 * live session recordings, and admin media previews.
 */
@RestController
public class SecureVideoController {

    private final SecureVideoService secureVideoService;
    private final VideoMigrationService videoMigrationService;

    public SecureVideoController(SecureVideoService secureVideoService,
                                 VideoMigrationService videoMigrationService) {
        this.secureVideoService = secureVideoService;
        this.videoMigrationService = videoMigrationService;
    }

    public record AuthorizeCourseScopeRequest(Long courseId) {}

    @PostMapping("/api/v1/videos/lessons/{contentId}/authorize")
    public ApiResponse<SecureVideoAuthorizationResponse> authorizeLesson(
            @PathVariable Long contentId,
            @RequestParam(required = false) Long courseId,
            @RequestBody(required = false) AuthorizeCourseScopeRequest body,
            @AuthenticationPrincipal User caller) {
        Long effectiveCourseId = courseId != null ? courseId : (body != null ? body.courseId() : null);
        return ApiResponse.ok(secureVideoService.authorizeLessonVideo(contentId, effectiveCourseId, caller));
    }

    @PostMapping("/api/v1/videos/recordings/{recordingId}/authorize")
    public ApiResponse<SecureVideoAuthorizationResponse> authorizeRecording(
            @PathVariable Long recordingId,
            @RequestParam(required = false) Long courseId,
            @RequestBody(required = false) AuthorizeCourseScopeRequest body,
            @AuthenticationPrincipal User caller) {
        Long effectiveCourseId = courseId != null ? courseId : (body != null ? body.courseId() : null);
        return ApiResponse.ok(secureVideoService.authorizeRecordingVideo(recordingId, effectiveCourseId, caller));
    }

    @PostMapping("/api/v1/videos/media/{mediaAssetId}/authorize")
    @PreAuthorize("hasAnyRole('ADMIN', 'SUPER_ADMIN', 'CONTENT_CREATOR', 'READONLY_ADMIN', 'TRAINER')")
    public ApiResponse<SecureVideoAuthorizationResponse> authorizeMedia(
            @PathVariable Long mediaAssetId,
            @AuthenticationPrincipal User caller) {
        return ApiResponse.ok(secureVideoService.authorizeMediaVideo(mediaAssetId, caller));
    }

    @GetMapping("/api/v1/videos/stream/{playbackToken}/master.m3u8")
    public void streamMasterPlaylist(
            @PathVariable String playbackToken,
            @RequestHeader(value = "Sec-Fetch-Dest", required = false) String secFetchDest,
            HttpServletResponse response) throws IOException {
        secureVideoService.streamMasterPlaylist(playbackToken, secFetchDest, response);
    }

    @RequestMapping(value = "/api/v1/videos/stream/{playbackToken}/asset", method = {RequestMethod.GET, RequestMethod.HEAD})
    public void streamAsset(
            @PathVariable String playbackToken,
            @RequestParam("u") String encodedUrl,
            @RequestParam("sig") String sig,
            @RequestHeader(value = "Sec-Fetch-Dest", required = false) String secFetchDest,
            @RequestHeader(value = HttpHeaders.RANGE, required = false) String rangeHeader,
            HttpServletRequest request,
            HttpServletResponse response) throws IOException {
        secureVideoService.streamVariantOrSegment(playbackToken, encodedUrl, sig, secFetchDest, rangeHeader, request, response);
    }

    @RequestMapping(value = "/api/v1/videos/stream/{playbackToken}/source", method = {RequestMethod.GET, RequestMethod.HEAD})
    public void streamSource(
            @PathVariable String playbackToken,
            @RequestParam(value = "quality", required = false) String quality,
            @RequestHeader(value = "Sec-Fetch-Dest", required = false) String secFetchDest,
            @RequestHeader(value = HttpHeaders.RANGE, required = false) String rangeHeader,
            HttpServletRequest request,
            HttpServletResponse response) throws IOException {
        secureVideoService.streamSourceVideo(playbackToken, quality, secFetchDest, rangeHeader, request, response);
    }

    @PostMapping("/api/v1/admin/videos/migrate-authenticated")
    @PreAuthorize("hasAnyRole('ADMIN', 'SUPER_ADMIN')")
    public ApiResponse<Map<String, Integer>> migrateExistingVideosToAuthenticated() {
        return ApiResponse.ok("Video security migration completed", videoMigrationService.migrateAllVideos());
    }
}
