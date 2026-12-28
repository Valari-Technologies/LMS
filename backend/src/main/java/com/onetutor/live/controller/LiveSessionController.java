package com.onetutor.live.controller;

import com.onetutor.common.ApiResponse;
import com.onetutor.live.dto.CourseAttendanceSummaryResponse;
import com.onetutor.live.dto.LiveSessionResponse;
import com.onetutor.live.dto.SessionRecordingRatingRequest;
import com.onetutor.live.dto.SessionRecordingRatingResponse;
import com.onetutor.live.service.LiveSessionService;
import com.onetutor.users.entity.User;
import jakarta.validation.Valid;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/v1/live-sessions")
public class LiveSessionController {

    private final LiveSessionService liveSessionService;

    public LiveSessionController(LiveSessionService liveSessionService) {
        this.liveSessionService = liveSessionService;
    }

    @GetMapping
    public ApiResponse<List<LiveSessionResponse>> listUpcoming(@AuthenticationPrincipal User student) {
        return ApiResponse.ok(liveSessionService.listStudentUpcomingSessions(student));
    }

    @GetMapping("/{id}")
    public ApiResponse<LiveSessionResponse> get(@PathVariable Long id, @AuthenticationPrincipal User user) {
        return ApiResponse.ok(liveSessionService.getSession(id, user));
    }

    @GetMapping("/{id}/join-info")
    public ApiResponse<com.onetutor.live.dto.LiveClassroomJoinInfo> getJoinInfo(@PathVariable Long id,
                                                                                @AuthenticationPrincipal User user) {
        return ApiResponse.ok(liveSessionService.getJoinInfo(id, user));
    }

    @PostMapping("/recordings/{recordingId}/rate")
    public ApiResponse<SessionRecordingRatingResponse> rateRecording(
            @PathVariable Long recordingId,
            @Valid @RequestBody SessionRecordingRatingRequest req,
            @AuthenticationPrincipal User student) {
        return ApiResponse.ok("Rating saved successfully", liveSessionService.rateRecording(recordingId, req, student));
    }

    @GetMapping("/recordings/{recordingId}/ratings")
    public ApiResponse<List<SessionRecordingRatingResponse>> getRecordingRatings(
            @PathVariable Long recordingId,
            @AuthenticationPrincipal User student) {
        return ApiResponse.ok(liveSessionService.getRecordingRatings(recordingId, student));
    }

    @GetMapping("/courses/{courseId}/attendance")
    public ApiResponse<CourseAttendanceSummaryResponse> getCourseAttendance(
            @PathVariable Long courseId,
            @AuthenticationPrincipal User student) {
        return ApiResponse.ok(liveSessionService.getCourseAttendance(courseId, student));
    }

    @GetMapping("/courses/{courseId}/top-performers")
    public ApiResponse<List<com.onetutor.live.dto.CourseTopPerformerResponse>> getCourseTopPerformers(
            @PathVariable Long courseId,
            @AuthenticationPrincipal User student) {
        return ApiResponse.ok(liveSessionService.getCourseTopPerformers(courseId, student));
    }

    @PostMapping("/{sessionId}/attendance/check-in")
    public ApiResponse<Void> checkInAttendance(
            @PathVariable Long sessionId,
            @AuthenticationPrincipal User student) {
        liveSessionService.checkInAttendance(sessionId, student);
        return ApiResponse.ok("Attendance checked in successfully", null);
    }

    @GetMapping("/{id}/attendance")
    public ApiResponse<com.onetutor.live.dto.SessionAttendanceSheetResponse> getSessionAttendance(
            @PathVariable Long id,
            @AuthenticationPrincipal User actor) {
        return ApiResponse.ok(liveSessionService.getSessionAttendanceSheet(id, actor));
    }
}

