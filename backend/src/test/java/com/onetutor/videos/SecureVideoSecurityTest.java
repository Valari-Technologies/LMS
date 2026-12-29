package com.onetutor.videos;

import com.onetutor.auth.entity.RefreshToken;
import com.onetutor.auth.repository.EmailOtpRepository;
import com.onetutor.auth.repository.EmailVerificationRepository;
import com.onetutor.auth.repository.PasswordResetTokenRepository;
import com.onetutor.auth.repository.RefreshTokenRepository;
import com.onetutor.auth.service.AuthService;
import com.onetutor.auth.service.JwtService;
import com.onetutor.batches.service.TrainerScopeService;
import com.onetutor.common.email.EmailDeliverabilityChecker;
import com.onetutor.common.email.EmailService;
import com.onetutor.common.exceptions.ForbiddenException;
import com.onetutor.common.exceptions.UnauthorizedException;
import com.onetutor.config.JwtProperties;
import com.onetutor.contents.entity.Content;
import com.onetutor.contents.entity.ContentStatus;
import com.onetutor.contents.entity.ContentType;
import com.onetutor.contents.repository.ContentRepository;
import com.onetutor.contents.repository.ContentResourceRepository;
import com.onetutor.contents.repository.ResourceRepository;
import com.onetutor.contents.service.ContentService;
import com.onetutor.courses.entity.Course;
import com.onetutor.courses.entity.CourseStatus;
import com.onetutor.courses.repository.CourseRepository;
import com.onetutor.enrollment.entity.Enrollment;
import com.onetutor.enrollment.entity.EnrollmentStatus;
import com.onetutor.enrollment.repository.EnrollmentRepository;
import com.onetutor.enrollment.service.EnrollmentService;
import com.onetutor.live.entity.LiveSession;
import com.onetutor.live.entity.SessionRecording;
import com.onetutor.live.repository.SessionRecordingRepository;
import com.onetutor.media.controller.MediaController;
import com.onetutor.media.dto.MediaAssetResponse;
import com.onetutor.media.entity.MediaAsset;
import com.onetutor.media.repository.MediaAssetRepository;
import com.onetutor.media.service.CloudinaryService;
import com.onetutor.media.service.MediaService;
import com.onetutor.media.service.StorageService;
import com.onetutor.media.service.VideoQualityService;
import com.onetutor.progress.service.ProgressService;
import com.onetutor.sections.entity.Section;
import com.onetutor.sections.entity.SectionStatus;
import com.onetutor.sections.repository.SectionRepository;
import com.onetutor.users.entity.User;
import com.onetutor.users.entity.UserRole;
import com.onetutor.users.entity.UserStatus;
import com.onetutor.users.repository.UserRepository;
import com.onetutor.videos.dto.SecureVideoAuthorizationResponse;
import com.onetutor.videos.service.SecureVideoService;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;
import jakarta.servlet.http.HttpServletResponse;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.util.ReflectionTestUtils;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Date;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class SecureVideoSecurityTest {

    private static final String TEST_SECRET = "onetutor-super-secret-jwt-test-key-min-32-bytes-long";

    @Mock private ContentRepository contentRepository;
    @Mock private SessionRecordingRepository sessionRecordingRepository;
    @Mock private MediaAssetRepository mediaAssetRepository;
    @Mock private UserRepository userRepository;
    @Mock private EnrollmentRepository enrollmentRepository;
    @Mock private ProgressService progressService;
    @Mock private TrainerScopeService trainerScopeService;
    @Mock private CloudinaryService cloudinaryService;
    @Mock private MediaService mediaService;
    @Mock private StorageService storageService;

    @Mock private RefreshTokenRepository refreshTokenRepository;
    @Mock private EmailVerificationRepository verificationTokenRepository;
    @Mock private PasswordResetTokenRepository resetTokenRepository;
    @Mock private EmailOtpRepository emailOtpRepository;
    @Mock private PasswordEncoder passwordEncoder;
    @Mock private AuthenticationManager authenticationManager;
    @Mock private EmailService emailService;

    private JwtProperties jwtProperties;
    private EnrollmentService enrollmentService;
    private SecureVideoService secureVideoService;
    private AuthService authService;

    private User enrolledStudent;
    private User nonEnrolledStudent;
    private Course course;
    private Section section;
    private Content lessonVideo;
    private SessionRecording publishedRecording;

    @BeforeEach
    void setUp() {
        jwtProperties = new JwtProperties();
        jwtProperties.setSecret(TEST_SECRET);
        jwtProperties.setAccessExpirationMs(86400000L);
        jwtProperties.setRefreshExpirationMs(2592000000L);

        enrollmentService = new EnrollmentService(
                enrollmentRepository,
                mock(CourseRepository.class),
                mock(com.onetutor.batches.repository.BatchRepository.class),
                mock(com.onetutor.audit.service.AuditService.class),
                mock(com.onetutor.notifications.service.NotificationService.class),
                progressService
        );

        secureVideoService = new SecureVideoService(
                jwtProperties,
                300L,
                contentRepository,
                sessionRecordingRepository,
                mediaAssetRepository,
                userRepository,
                enrollmentRepository,
                enrollmentService,
                progressService,
                trainerScopeService,
                cloudinaryService,
                mediaService,
                storageService
        );

        authService = new AuthService(
                userRepository,
                refreshTokenRepository,
                verificationTokenRepository,
                resetTokenRepository,
                emailOtpRepository,
                passwordEncoder,
                authenticationManager,
                new JwtService(jwtProperties),
                emailService,
                new EmailDeliverabilityChecker(),
                "http://localhost:5173",
                false,
                ""
        );

        enrolledStudent = new User();
        ReflectionTestUtils.setField(enrolledStudent, "id", 42L);
        enrolledStudent.setEmail("student@onetutor.test");
        enrolledStudent.setName("Test Student");
        enrolledStudent.setRole(UserRole.student);
        enrolledStudent.setStatus(UserStatus.active);
        enrolledStudent.setActiveSessionId("session-active-42");

        nonEnrolledStudent = new User();
        ReflectionTestUtils.setField(nonEnrolledStudent, "id", 99L);
        nonEnrolledStudent.setEmail("outsider@onetutor.test");
        nonEnrolledStudent.setName("Outsider");
        nonEnrolledStudent.setRole(UserRole.student);
        nonEnrolledStudent.setStatus(UserStatus.active);
        nonEnrolledStudent.setActiveSessionId("session-active-99");

        course = new Course();
        ReflectionTestUtils.setField(course, "id", 10L);
        course.setName("Java Full Stack");
        course.setStatus(CourseStatus.published);

        section = new Section();
        ReflectionTestUtils.setField(section, "id", 20L);
        section.setCourse(course);
        section.setStatus(SectionStatus.active);

        lessonVideo = new Content();
        ReflectionTestUtils.setField(lessonVideo, "id", 300L);
        lessonVideo.setSection(section);
        lessonVideo.setTitle("Spring Boot Security");
        lessonVideo.setContentType(ContentType.VIDEO);
        lessonVideo.setStatus(ContentStatus.active);
        lessonVideo.setCloudinaryPublicId("onetutor/videos/lesson_300");
        lessonVideo.setCloudinaryFormat("mp4");
        lessonVideo.setAccessMode("authenticated");
        lessonVideo.setMediaReference("cloudinary://authenticated/onetutor/videos/lesson_300");

        LiveSession session = new LiveSession();
        ReflectionTestUtils.setField(session, "id", 500L);
        session.setCourse(course);

        publishedRecording = new SessionRecording();
        ReflectionTestUtils.setField(publishedRecording, "id", 700L);
        publishedRecording.setSession(session);
        publishedRecording.setStatus("PUBLISHED");
        publishedRecording.setCloudinaryPublicId("onetutor/recordings/rec_700");
        publishedRecording.setCloudinaryFormat("mp4");
        publishedRecording.setAccessMode("authenticated");
        publishedRecording.setUrl("cloudinary://authenticated/onetutor/recordings/rec_700");
    }

    @Test
    @DisplayName("Enrolled student playback authorization succeeds and issues short-lived token + watermark")
    void enrolledStudentPlaybackAuthorized() {
        Enrollment enrollment = new Enrollment();
        enrollment.setStatus(EnrollmentStatus.active);
        enrollment.setPlanType("FULL_ACCESS");

        when(userRepository.findById(42L)).thenReturn(Optional.of(enrolledStudent));
        when(contentRepository.findById(300L)).thenReturn(Optional.of(lessonVideo));
        when(enrollmentRepository.findByStudentIdAndCourseId(42L, 10L)).thenReturn(Optional.of(enrollment));
        when(enrollmentRepository.findByStudentIdAndCourseIdAndStatus(42L, 10L, EnrollmentStatus.active))
                .thenReturn(Optional.of(enrollment));

        SecureVideoAuthorizationResponse resp = secureVideoService.authorizeLessonVideo(300L, 10L, enrolledStudent);

        assertNotNull(resp.playbackToken());
        assertTrue(resp.hlsUrl().endsWith("/master.m3u8"));
        assertTrue(resp.fallbackUrl().endsWith("/source"));
        assertEquals(300L, resp.ttlSeconds());
        assertEquals("student@onetutor.test • ID #42", resp.watermarkText());

        // Stream token validates cleanly while enrolled & logged in
        SecureVideoService.PlaybackContext ctx = secureVideoService.validateAndAuthorizeContext(resp.playbackToken());
        assertEquals("LESSON", ctx.resourceType());
        assertEquals(300L, ctx.resourceId());
        assertEquals("onetutor/videos/lesson_300", ctx.backing().cloudinaryPublicId());
    }

    @Test
    @DisplayName("Non-enrolled student and mismatched course requests are rejected")
    void nonEnrolledStudentAccessRejected() {
        when(userRepository.findById(99L)).thenReturn(Optional.of(nonEnrolledStudent));
        when(contentRepository.findById(300L)).thenReturn(Optional.of(lessonVideo));
        when(enrollmentRepository.findByStudentIdAndCourseId(99L, 10L)).thenReturn(Optional.empty());
        when(enrollmentRepository.findByStudentIdAndCourseIdAndStatus(99L, 10L, EnrollmentStatus.active))
                .thenReturn(Optional.empty());

        ForbiddenException notEnrolled = assertThrows(ForbiddenException.class,
                () -> secureVideoService.authorizeLessonVideo(300L, 10L, nonEnrolledStudent));
        assertEquals("NOT_ENROLLED", notEnrolled.getCode());

        // Mismatched courseId fails even before checking enrollment
        ForbiddenException courseMismatch = assertThrows(ForbiddenException.class,
                () -> secureVideoService.authorizeLessonVideo(300L, 999L, nonEnrolledStudent));
        assertEquals("LESSON_COURSE_MISMATCH", courseMismatch.getCode());

        // Non-enrolled student cannot authorize live session recording either
        when(sessionRecordingRepository.findById(700L)).thenReturn(Optional.of(publishedRecording));
        ForbiddenException recNotEnrolled = assertThrows(ForbiddenException.class,
                () -> secureVideoService.authorizeRecordingVideo(700L, 10L, nonEnrolledStudent));
        assertEquals("NOT_ENROLLED", recNotEnrolled.getCode());

        // Enrolled student with LIVE_ONLY plan cannot play recordings
        Enrollment liveOnly = new Enrollment();
        liveOnly.setStatus(EnrollmentStatus.active);
        liveOnly.setPlanType("LIVE_ONLY");
        when(userRepository.findById(42L)).thenReturn(Optional.of(enrolledStudent));
        when(enrollmentRepository.findByStudentIdAndCourseId(42L, 10L)).thenReturn(Optional.of(liveOnly));
        when(enrollmentRepository.findByStudentIdAndCourseIdAndStatus(42L, 10L, EnrollmentStatus.active))
                .thenReturn(Optional.of(liveOnly));
        ForbiddenException planRestricted = assertThrows(ForbiddenException.class,
                () -> secureVideoService.authorizeRecordingVideo(700L, 10L, enrolledStudent));
        assertEquals("PLAN_RESTRICTED", planRestricted.getCode());
    }

    @Test
    @DisplayName("Expired playback authorization token is rejected with 401")
    void expiredPlaybackAuthorizationRejected() {
        String expiredToken = Jwts.builder()
                .subject(enrolledStudent.getEmail())
                .claim("purpose", "VIDEO_PLAYBACK")
                .claim("uid", enrolledStudent.getId())
                .claim("sid", enrolledStudent.getActiveSessionId())
                .claim("rtype", "LESSON")
                .claim("rid", 300L)
                .issuedAt(Date.from(Instant.now().minusSeconds(600)))
                .expiration(Date.from(Instant.now().minusSeconds(60)))
                .signWith(Keys.hmacShaKeyFor(TEST_SECRET.getBytes(StandardCharsets.UTF_8)))
                .compact();

        UnauthorizedException ex = assertThrows(UnauthorizedException.class,
                () -> secureVideoService.validateAndAuthorizeContext(expiredToken));
        assertEquals("PLAYBACK_TOKEN_EXPIRED", ex.getCode());
    }

    @Test
    @DisplayName("Direct video URL navigation and unauthenticated media file downloads are blocked")
    void directVideoUrlAccessBlockedAndHiddenFromResponses() throws Exception {
        // 1. Sec-Fetch-Dest: document (opening stream URL directly in a browser tab) is forbidden
        assertThrows(ForbiddenException.class,
                () -> secureVideoService.streamSourceVideo(
                        "any-token",
                        "high",
                        "document",
                        null,
                        new MockHttpServletRequest("GET", "/api/v1/videos/stream/any-token/source"),
                        new MockHttpServletResponse()
                ));

        // 2. Direct /api/v1/media/files/{id} on video asset returns 403
        MediaAsset videoAsset = new MediaAsset();
        ReflectionTestUtils.setField(videoAsset, "id", 55L);
        videoAsset.setFileName("lecture.mp4");
        videoAsset.setOriginalName("lecture.mp4");
        videoAsset.setFileType("video");
        videoAsset.setMimeType("video/mp4");
        videoAsset.setCloudinaryPublicId("onetutor/media/lecture_55");
        videoAsset.setAccessMode("authenticated");
        videoAsset.setStoragePath("cloudinary://authenticated/onetutor/media/lecture_55");

        when(mediaService.findOrThrow(55L)).thenReturn(videoAsset);
        MediaController mediaController = new MediaController(
                mediaService, storageService, mock(VideoQualityService.class));
        MockHttpServletResponse mockResp = new MockHttpServletResponse();
        mediaController.serveFile(55L, null, null, null, new MockHttpServletRequest(), mockResp);
        assertEquals(HttpServletResponse.SC_FORBIDDEN, mockResp.getStatus());

        // 3. API DTOs never expose res.cloudinary.com URLs for video content or assets
        MediaAssetResponse assetResp = MediaAssetResponse.from(videoAsset);
        assertEquals("secure-video://media/55", assetResp.url());
        assertFalse(assetResp.url().contains("cloudinary.com"));
        assertFalse(assetResp.storagePath().contains("cloudinary.com"));

        ResourceRepository resourceRepo = mock(ResourceRepository.class);
        ContentResourceRepository contentResRepo = mock(ContentResourceRepository.class);
        when(resourceRepo.findByContentIdOrderByDisplayOrderAsc(300L)).thenReturn(List.of());
        when(contentResRepo.findByContentIdOrderByDisplayOrderAsc(300L)).thenReturn(List.of());
        ContentService contentService = new ContentService(
                contentRepository,
                resourceRepo,
                contentResRepo,
                mediaAssetRepository,
                mock(SectionRepository.class),
                mock(CourseRepository.class),
                mock(com.onetutor.audit.service.AuditService.class),
                mock(com.onetutor.subtitles.service.SubtitleService.class),
                trainerScopeService
        );
        String exposedRef = contentService.toResponse(lessonVideo).mediaReference();
        assertEquals("secure-video://lesson/300", exposedRef);
        assertFalse(exposedRef.contains("cloudinary.com"));
    }

    @Test
    @DisplayName("A lesson video mis-typed as DOWNLOAD/RESOURCE/EXTERNAL_LINK is still secured, never exposed raw")
    void misTypedVideoLessonStillSecured() throws Exception {
        // A video file that got tagged with the wrong contentType (admin mistake, or a
        // legacy/imported row) must not bypass the secure-video pipeline just because
        // contentType != VIDEO.
        Content misTyped = new Content();
        ReflectionTestUtils.setField(misTyped, "id", 301L);
        misTyped.setSection(section);
        misTyped.setTitle("Accidentally Tagged As Download");
        misTyped.setContentType(ContentType.DOWNLOAD);
        misTyped.setStatus(ContentStatus.active);
        misTyped.setCloudinaryPublicId("onetutor/videos/lesson_301");
        misTyped.setCloudinaryFormat("mp4");
        misTyped.setAccessMode("authenticated");
        misTyped.setMediaReference("cloudinary://authenticated/onetutor/videos/lesson_301");

        ResourceRepository resourceRepo = mock(ResourceRepository.class);
        ContentResourceRepository contentResRepo = mock(ContentResourceRepository.class);
        when(resourceRepo.findByContentIdOrderByDisplayOrderAsc(301L)).thenReturn(List.of());
        when(contentResRepo.findByContentIdOrderByDisplayOrderAsc(301L)).thenReturn(List.of());
        ContentService contentService = new ContentService(
                contentRepository,
                resourceRepo,
                contentResRepo,
                mediaAssetRepository,
                mock(SectionRepository.class),
                mock(CourseRepository.class),
                mock(com.onetutor.audit.service.AuditService.class),
                mock(com.onetutor.subtitles.service.SubtitleService.class),
                trainerScopeService
        );

        // 1. Never exposed as a raw/public link to the client
        String exposedRef = contentService.toResponse(misTyped).mediaReference();
        assertEquals("secure-video://lesson/301", exposedRef);
        assertFalse(exposedRef.contains("cloudinary.com"));

        // 2. Still actually playable through the real signed/token-gated pipeline for an
        //    enrolled student, rather than failing closed as "not a video lesson" forever.
        Enrollment enrollment = new Enrollment();
        enrollment.setStatus(EnrollmentStatus.active);
        enrollment.setPlanType("FULL_ACCESS");

        when(userRepository.findById(42L)).thenReturn(Optional.of(enrolledStudent));
        when(contentRepository.findById(301L)).thenReturn(Optional.of(misTyped));
        when(enrollmentRepository.findByStudentIdAndCourseId(42L, 10L)).thenReturn(Optional.of(enrollment));
        when(enrollmentRepository.findByStudentIdAndCourseIdAndStatus(42L, 10L, EnrollmentStatus.active))
                .thenReturn(Optional.of(enrollment));

        SecureVideoAuthorizationResponse resp = secureVideoService.authorizeLessonVideo(301L, 10L, enrolledStudent);
        assertNotNull(resp.playbackToken());
        assertTrue(resp.hlsUrl().endsWith("/master.m3u8"));

        // 3. A non-video lesson (genuinely no playable media) still correctly fails closed
        Content textLesson = new Content();
        ReflectionTestUtils.setField(textLesson, "id", 302L);
        textLesson.setSection(section);
        textLesson.setContentType(ContentType.DOWNLOAD);
        textLesson.setStatus(ContentStatus.active);
        textLesson.setMediaReference("/api/v1/media/files/999");
        when(contentRepository.findById(302L)).thenReturn(Optional.of(textLesson));
        assertThrows(com.onetutor.common.exceptions.BadRequestException.class,
                () -> secureVideoService.authorizeLessonVideo(302L, 10L, enrolledStudent));
    }

    @Test
    @DisplayName("Playback token stops working immediately after student logs out")
    void playbackAfterLogoutRejected() {
        Enrollment enrollment = new Enrollment();
        enrollment.setStatus(EnrollmentStatus.active);

        when(userRepository.findById(42L)).thenReturn(Optional.of(enrolledStudent));
        when(contentRepository.findById(300L)).thenReturn(Optional.of(lessonVideo));
        when(enrollmentRepository.findByStudentIdAndCourseId(42L, 10L)).thenReturn(Optional.of(enrollment));
        when(enrollmentRepository.findByStudentIdAndCourseIdAndStatus(42L, 10L, EnrollmentStatus.active))
                .thenReturn(Optional.of(enrollment));

        SecureVideoAuthorizationResponse resp = secureVideoService.authorizeLessonVideo(300L, 10L, enrolledStudent);
        String oldSessionId = enrolledStudent.getActiveSessionId();

        RefreshToken rt = new RefreshToken();
        rt.setUser(enrolledStudent);
        rt.setToken("refresh-xyz");
        when(refreshTokenRepository.findByToken("refresh-xyz")).thenReturn(Optional.of(rt));

        authService.logout("refresh-xyz", enrolledStudent);

        assertTrue(rt.isRevoked());
        assertNotEquals(oldSessionId, enrolledStudent.getActiveSessionId());

        UnauthorizedException ex = assertThrows(UnauthorizedException.class,
                () -> secureVideoService.validateAndAuthorizeContext(resp.playbackToken()));
        assertEquals("SESSION_INVALIDATED", ex.getCode());
    }
}
