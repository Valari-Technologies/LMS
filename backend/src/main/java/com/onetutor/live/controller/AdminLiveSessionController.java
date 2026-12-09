package com.onetutor.live.controller;

import com.onetutor.common.ApiResponse;
import com.onetutor.common.PageResponse;
import com.onetutor.live.dto.*;
import com.onetutor.live.service.AttendanceExportService;
import com.onetutor.live.service.LiveSessionService;
import com.onetutor.media.service.CloudinaryService;
import com.onetutor.users.entity.User;
import jakarta.validation.Valid;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.util.Map;

@RestController
@RequestMapping("/api/v1/admin/live-sessions")
@PreAuthorize("hasAnyRole('ADMIN', 'SUPER_ADMIN', 'CONTENT_CREATOR', 'TRAINER')")
public class AdminLiveSessionController {

    private final LiveSessionService liveSessionService;
    private final CloudinaryService cloudinaryService;
    private final com.onetutor.media.service.MediaService mediaService;
    private final AttendanceExportService attendanceExportService;

    @org.springframework.beans.factory.annotation.Autowired
    public AdminLiveSessionController(LiveSessionService liveSessionService,
                                      CloudinaryService cloudinaryService,
                                      com.onetutor.media.service.MediaService mediaService,
                                      AttendanceExportService attendanceExportService) {
        this.liveSessionService = liveSessionService;
        this.cloudinaryService = cloudinaryService;
        this.mediaService = mediaService;
        this.attendanceExportService = attendanceExportService;
    }

    public AdminLiveSessionController(LiveSessionService liveSessionService, CloudinaryService cloudinaryService) {
        this(liveSessionService, cloudinaryService, null, new AttendanceExportService());
    }

    /**
     * Uploads a live-class recording video under Cloudinary's "authenticated" delivery type,
     * persisting a protected MediaAsset record so preview and playback use secure-video://
     * authorization without exposing any permanent Cloudinary CDN URL.
     */
    @PostMapping("/recordings/upload")
    public ApiResponse<Map<String, Object>> uploadRecordingVideo(
            @RequestParam("file") MultipartFile file,
            @AuthenticationPrincipal User actor) throws IOException {
        if (mediaService != null) {
            com.onetutor.media.entity.MediaAsset asset = mediaService.uploadEntity(file, "recordings", actor);
            Map<String, Object> payload = new java.util.HashMap<>();
            payload.put("id", asset.getId());
            payload.put("mediaAssetId", asset.getId());
            payload.put("public_id", asset.getCloudinaryPublicId());
            payload.put("format", asset.getCloudinaryFormat());
            payload.put("access_mode", asset.getAccessMode() != null ? asset.getAccessMode() : "authenticated");
            payload.put("bytes", asset.getFileSize());
            payload.put("original_filename", asset.getOriginalName());
            payload.put("url", "secure-video://media/" + asset.getId());
            return ApiResponse.ok("Recording uploaded successfully", payload);
        }
        return ApiResponse.ok("Recording uploaded successfully", cloudinaryService.uploadAuthenticatedVideo(file, "recordings"));
    }

    @GetMapping
    public ApiResponse<PageResponse<LiveSessionResponse>> list(
            @RequestParam(required = false) Long courseId,
            @RequestParam(required = false) Long batchId,
            @RequestParam(required = false) String status,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size,
            @AuthenticationPrincipal User actor) {
        return ApiResponse.ok(liveSessionService.adminList(courseId, batchId, status, PageRequest.of(page, size), actor));
    }

    @GetMapping("/upcoming-count")
    public ApiResponse<Long> upcomingCount() {
        return ApiResponse.ok(liveSessionService.getUpcomingAndLiveCount());
    }

    @PostMapping
    public ApiResponse<LiveSessionResponse> create(@Valid @RequestBody CreateLiveSessionRequest req,
                                                   @AuthenticationPrincipal User actor) {
        return ApiResponse.ok("Live session scheduled successfully", liveSessionService.create(req, actor));
    }

    /**
     * Generates a standalone Zoom meeting (no session attached yet) so the admin can preview/edit
     * the resulting link in the "Meeting Link" field before saving — same manual-link path as
     * pasting any other URL. Attendance isn't tracked for sessions created this way.
     */
    @PostMapping("/zoom/generate-link")
    public ApiResponse<Map<String, Object>> generateZoomLink(@jakarta.validation.Valid @RequestBody com.onetutor.live.dto.GenerateZoomLinkRequest req) {
        var created = liveSessionService.generateStandaloneZoomLink(req);
        return ApiResponse.ok(Map.of(
                "joinUrl", created.joinUrl() != null ? created.joinUrl() : "",
                "startUrl", created.startUrl() != null ? created.startUrl() : "",
                "password", created.password() != null ? created.password() : ""
        ));
    }

    @PutMapping("/{id}")
    public ApiResponse<LiveSessionResponse> update(@PathVariable Long id,
                                                   @RequestBody UpdateLiveSessionRequest req,
                                                   @AuthenticationPrincipal User actor) {
        return ApiResponse.ok("Live session updated successfully", liveSessionService.update(id, req, actor));
    }

    @PostMapping("/{id}/complete")
    public ApiResponse<LiveSessionResponse> complete(@PathVariable Long id,
                                                     @AuthenticationPrincipal User actor) {
        return ApiResponse.ok("Live session marked as completed", liveSessionService.complete(id, actor));
    }

    @PostMapping("/{id}/cancel")
    public ApiResponse<LiveSessionResponse> cancel(@PathVariable Long id,
                                                   @AuthenticationPrincipal User actor) {
        return ApiResponse.ok("Live session cancelled successfully", liveSessionService.cancel(id, actor));
    }

    @PostMapping("/{id}/recording")
    public ApiResponse<SessionRecordingResponse> attachRecording(@PathVariable Long id,
                                                                 @Valid @RequestBody AttachRecordingRequest req,
                                                                 @AuthenticationPrincipal User actor) {
        return ApiResponse.ok("Recording attached successfully", liveSessionService.attachRecording(id, req, actor));
    }

    @PutMapping("/{sessionId}/recordings/{recordingId}")
    public ApiResponse<SessionRecordingResponse> updateRecording(@PathVariable Long sessionId,
                                                                 @PathVariable Long recordingId,
                                                                 @Valid @RequestBody AttachRecordingRequest req,
                                                                 @AuthenticationPrincipal User actor) {
        return ApiResponse.ok("Recording updated successfully", liveSessionService.updateRecording(sessionId, recordingId, req, actor));
    }

    @DeleteMapping("/{sessionId}/recordings/{recordingId}")
    public ApiResponse<Void> deleteRecording(@PathVariable Long sessionId,
                                            @PathVariable Long recordingId,
                                            @AuthenticationPrincipal User actor) {
        liveSessionService.deleteRecording(sessionId, recordingId, actor);
        return ApiResponse.ok("Recording deleted successfully", null);
    }

    @PatchMapping("/{sessionId}/recordings/{recordingId}/verify-publish")
    @PreAuthorize("hasRole('SUPER_ADMIN')")
    public ApiResponse<SessionRecordingResponse> verifyAndPublishRecording(
            @PathVariable Long sessionId,
            @PathVariable Long recordingId,
            @AuthenticationPrincipal User actor) {
        return ApiResponse.ok("Recording verified and published live to students successfully",
                liveSessionService.verifyAndPublishRecording(sessionId, recordingId, actor));
    }

    @DeleteMapping("/{sessionId}/recordings/{recordingId}/reject")
    @PreAuthorize("hasRole('SUPER_ADMIN')")
    public ApiResponse<Void> rejectRecording(
            @PathVariable Long sessionId,
            @PathVariable Long recordingId,
            @AuthenticationPrincipal User actor) {
        liveSessionService.rejectRecording(sessionId, recordingId, actor);
        return ApiResponse.ok("Recording rejected and removed successfully", null);
    }

    @PostMapping("/{sessionId}/recordings/{recordingId}/generate-subtitles")
    public ApiResponse<SessionRecordingResponse> generateSubtitles(@PathVariable Long sessionId,
                                                                   @PathVariable Long recordingId,
                                                                   @AuthenticationPrincipal User actor) {
        return ApiResponse.ok("Subtitle generation job queued successfully",
                liveSessionService.generateRecordingSubtitles(sessionId, recordingId, actor));
    }

    @PatchMapping("/recordings/ratings/{id}/publish")
    @PreAuthorize("hasRole('SUPER_ADMIN')")
    public ApiResponse<SessionRecordingRatingResponse> togglePublishRating(
            @PathVariable Long id,
            @RequestParam(defaultValue = "true") boolean publish,
            @AuthenticationPrincipal User actor) {
        return ApiResponse.ok(publish ? "Recording review published successfully" : "Recording review moved to pending approval",
                liveSessionService.adminPublishRecordingRating(id, publish, actor));
    }

    @DeleteMapping("/recordings/ratings/{id}")
    @PreAuthorize("hasAnyRole('ADMIN', 'SUPER_ADMIN', 'CONTENT_CREATOR')")
    public ApiResponse<Void> deleteRating(
            @PathVariable Long id,
            @AuthenticationPrincipal User actor) {
        liveSessionService.adminDeleteRecordingRating(id, actor);
        return ApiResponse.ok("Recording review removed successfully", null);
    }

    @GetMapping("/recordings/{recordingId}/ratings")
    public ApiResponse<java.util.List<SessionRecordingRatingResponse>> getAdminRecordingRatings(
            @PathVariable Long recordingId,
            @AuthenticationPrincipal User actor) {
        return ApiResponse.ok(liveSessionService.getRecordingRatings(recordingId, actor));
    }

    @GetMapping("/{id}/attendance")
    public ApiResponse<SessionAttendanceSheetResponse> getSessionAttendance(@PathVariable Long id,
                                                                            @AuthenticationPrincipal User actor) {
        return ApiResponse.ok(liveSessionService.getSessionAttendanceSheet(id, actor));
    }

    @PostMapping("/{id}/attendance/mark")
    public ApiResponse<Void> markAttendance(@PathVariable Long id,
                                            @Valid @RequestBody MarkAttendanceRequest req,
                                            @AuthenticationPrincipal User actor) {
        liveSessionService.markAdminAttendance(id, req, actor);
        return ApiResponse.ok("Attendance recorded successfully", null);
    }

    @GetMapping("/{id}/zoom/live-count")
    public ApiResponse<Long> getLiveParticipantCount(@PathVariable Long id, @AuthenticationPrincipal User actor) {
        return ApiResponse.ok(liveSessionService.getLiveParticipantCount(id, actor));
    }

    @GetMapping("/{id}/attendance/export")
    public ResponseEntity<byte[]> exportAttendance(@PathVariable Long id,
                                                   @RequestParam(defaultValue = "xlsx") String format,
                                                   @AuthenticationPrincipal User actor) {
        SessionAttendanceSheetResponse sheet = liveSessionService.getSessionAttendanceSheet(id, actor);
        byte[] content;
        String contentType;
        String filename;
        if ("pdf".equalsIgnoreCase(format)) {
            content = attendanceExportService.exportPdf(sheet);
            contentType = "application/pdf";
            filename = "attendance-session-" + id + ".pdf";
        } else {
            content = attendanceExportService.exportExcel(sheet);
            contentType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
            filename = "attendance-session-" + id + ".xlsx";
        }
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"" + filename + "\"")
                .contentType(MediaType.parseMediaType(contentType))
                .body(content);
    }
}
