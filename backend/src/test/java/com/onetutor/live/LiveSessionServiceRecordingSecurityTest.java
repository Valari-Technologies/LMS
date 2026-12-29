package com.onetutor.live;

import com.onetutor.audit.service.AuditService;
import com.onetutor.assessments.repository.AssessmentAttemptRepository;
import com.onetutor.batches.repository.BatchRepository;
import com.onetutor.batches.service.TrainerScopeService;
import com.onetutor.courses.repository.CourseRepository;
import com.onetutor.enrollment.repository.EnrollmentRepository;
import com.onetutor.live.entity.SessionRecording;
import com.onetutor.live.repository.LiveSessionAttendanceRepository;
import com.onetutor.live.repository.LiveSessionRepository;
import com.onetutor.live.repository.SessionRecordingRatingRepository;
import com.onetutor.live.repository.SessionRecordingRepository;
import com.onetutor.live.service.LiveSessionService;
import com.onetutor.live.service.ZoomMeetingService;
import com.onetutor.media.repository.MediaAssetRepository;
import com.onetutor.notifications.service.NotificationService;
import com.onetutor.sections.repository.SectionRepository;
import com.onetutor.subtitles.service.SubtitleService;
import com.onetutor.users.repository.UserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.test.util.ReflectionTestUtils;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.mock;

/**
 * Regression coverage for CP-01 (retest of the "storage video link reachable without
 * login" report): a recording whose url was a plain, non-Cloudinary, non-media-asset
 * link (e.g. pasted directly by an admin) used to leak straight through
 * SessionRecordingResponse instead of going through the secure-video signed/session-bound
 * pipeline, because LiveSessionService.resolvePlaybackUrl only wrapped it when it
 * recognized Cloudinary-shaped markers. It now defaults to secure unless the link is a
 * recognized external platform (YouTube/Vimeo).
 */
@ExtendWith(MockitoExtension.class)
class LiveSessionServiceRecordingSecurityTest {

    private LiveSessionService liveSessionService;

    @BeforeEach
    void setUp() {
        liveSessionService = new LiveSessionService(
                mock(LiveSessionRepository.class),
                mock(SessionRecordingRepository.class),
                mock(CourseRepository.class),
                mock(SectionRepository.class),
                mock(EnrollmentRepository.class),
                mock(MediaAssetRepository.class),
                mock(ZoomMeetingService.class),
                mock(AuditService.class),
                mock(BatchRepository.class),
                mock(NotificationService.class),
                mock(SubtitleService.class),
                mock(SessionRecordingRatingRepository.class),
                mock(LiveSessionAttendanceRepository.class),
                mock(UserRepository.class),
                mock(TrainerScopeService.class),
                mock(AssessmentAttemptRepository.class)
        );
    }

    private String resolve(SessionRecording r) {
        return ReflectionTestUtils.invokeMethod(liveSessionService, "resolvePlaybackUrl", r);
    }

    @Test
    @DisplayName("A recording stored via a plain, non-Cloudinary HTTP URL is secured, never exposed raw")
    void plainStorageUrl_isSecured() {
        SessionRecording recording = new SessionRecording();
        ReflectionTestUtils.setField(recording, "id", 501L);
        recording.setUrl("https://storage.example.com/raw/mern-recording-501.mp4");

        String resolved = resolve(recording);
        assertEquals("secure-video://recording/501", resolved);
    }

    @Test
    @DisplayName("A Cloudinary-hosted recording is still secured (no regression)")
    void cloudinaryUrl_isSecured() {
        SessionRecording recording = new SessionRecording();
        ReflectionTestUtils.setField(recording, "id", 502L);
        recording.setUrl("https://res.cloudinary.com/demo/video/upload/v1/onetutor/rec_502.mp4");

        assertEquals("secure-video://recording/502", resolve(recording));
    }

    @Test
    @DisplayName("A genuine YouTube/Vimeo link still passes through unsecured, since it is hosted externally")
    void externalPlatformUrl_passesThrough() {
        SessionRecording youtube = new SessionRecording();
        ReflectionTestUtils.setField(youtube, "id", 503L);
        youtube.setUrl("https://www.youtube.com/watch?v=abc123");
        assertNull(resolve(youtube));

        SessionRecording vimeo = new SessionRecording();
        ReflectionTestUtils.setField(vimeo, "id", 504L);
        vimeo.setUrl("https://vimeo.com/123456789");
        assertNull(resolve(vimeo));
    }

    @Test
    @DisplayName("A recording with no url at all (not yet uploaded) is still routed through the secure scheme")
    void noUrl_stillSecuredByDefault() {
        SessionRecording recording = new SessionRecording();
        ReflectionTestUtils.setField(recording, "id", 505L);

        assertEquals("secure-video://recording/505", resolve(recording));
    }
}
