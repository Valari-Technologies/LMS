package com.onetutor.security;

import com.onetutor.auth.dto.LoginRequest;
import com.onetutor.auth.repository.EmailOtpRepository;
import com.onetutor.auth.repository.EmailVerificationRepository;
import com.onetutor.auth.repository.PasswordResetTokenRepository;
import com.onetutor.auth.repository.RefreshTokenRepository;
import com.onetutor.auth.service.AuthCookieService;
import com.onetutor.auth.service.AuthRateLimiter;
import com.onetutor.auth.service.AuthService;
import com.onetutor.auth.service.JwtService;
import com.onetutor.auth.controller.AuthController;
import com.onetutor.batches.service.TrainerScopeService;
import com.onetutor.common.Paging;
import com.onetutor.common.email.EmailDeliverabilityChecker;
import com.onetutor.common.email.EmailService;
import com.onetutor.common.exceptions.ForbiddenException;
import com.onetutor.common.exceptions.NotFoundException;
import com.onetutor.common.exceptions.TooManyRequestsException;
import com.onetutor.common.exceptions.UnauthorizedException;
import com.onetutor.config.JwtProperties;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.crypto.password.PasswordEncoder;
import com.onetutor.contents.entity.Content;
import com.onetutor.contents.repository.ContentRepository;
import com.onetutor.courses.entity.Course;
import com.onetutor.enrollment.service.EnrollmentService;
import com.onetutor.notes.dto.CreateNoteRequest;
import com.onetutor.notes.repository.VideoNoteRepository;
import com.onetutor.notes.service.VideoNoteService;
import com.onetutor.progress.entity.Progress;
import com.onetutor.progress.repository.ProgressRepository;
import com.onetutor.progress.repository.VideoPlaybackSessionRepository;
import com.onetutor.progress.service.ProgressService;
import com.onetutor.sections.entity.Section;
import com.onetutor.sections.repository.SectionRepository;
import com.onetutor.users.entity.User;
import com.onetutor.users.entity.UserRole;
import com.onetutor.users.repository.UserRepository;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.domain.Pageable;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class QaHardeningTest {

    @Mock private AuthService authService;
    @Mock private AuthCookieService authCookieService;
    @Mock private JwtService jwtService;
    @Mock private ProgressRepository progressRepository;
    @Mock private ContentRepository contentRepository;
    @Mock private SectionRepository sectionRepository;
    @Mock private EnrollmentService enrollmentService;
    @Mock private com.onetutor.assessments.repository.AssessmentRepository assessmentRepository;
    @Mock private com.onetutor.assessments.repository.AssessmentAttemptRepository attemptRepository;
    @Mock private UserRepository userRepository;
    @Mock private VideoPlaybackSessionRepository sessionRepository;
    @Mock private VideoNoteRepository videoNoteRepository;
    @Mock private TrainerScopeService trainerScopeService;
    @Mock private RefreshTokenRepository refreshTokenRepository;
    @Mock private EmailVerificationRepository verificationTokenRepository;
    @Mock private PasswordResetTokenRepository resetTokenRepository;
    @Mock private EmailOtpRepository emailOtpRepository;
    @Mock private PasswordEncoder passwordEncoder;
    @Mock private AuthenticationManager authenticationManager;
    @Mock private EmailService emailService;

    @Test
    void loginThrottlesAfterFiveFailedAttemptsAndResetsOnClear() {
        AuthRateLimiter limiter = new AuthRateLimiter();
        AuthController controller = new AuthController(authService, authCookieService, jwtService, limiter);

        when(authService.login(any()))
                .thenThrow(new UnauthorizedException("INVALID_CREDENTIALS", "Invalid email or password"));

        MockHttpServletRequest req = new MockHttpServletRequest();
        req.setRemoteAddr("198.51.100.10");

        for (int i = 0; i < 5; i++) {
            MockHttpServletResponse res = new MockHttpServletResponse();
            assertThrows(UnauthorizedException.class,
                    () -> controller.login(new LoginRequest("student@gmail.com", "wrong"), req, res));
        }

        MockHttpServletResponse sixthRes = new MockHttpServletResponse();
        TooManyRequestsException throttled = assertThrows(TooManyRequestsException.class,
                () -> controller.login(new LoginRequest("student@gmail.com", "wrong"), req, sixthRes));
        assertEquals("TOO_MANY_LOGIN_ATTEMPTS", throttled.getCode());

        limiter.clearLoginFailures("student@gmail.com");
        assertDoesNotThrow(() -> limiter.checkLoginAllowed("student@gmail.com", "198.51.100.10"));
    }

    @Test
    void contentProgressRequiresActiveEnrollment() {
        ProgressService service = new ProgressService(
                progressRepository, contentRepository, sectionRepository, enrollmentService,
                assessmentRepository, attemptRepository, userRepository, sessionRepository
        );

        User student = new User();
        student.setId(10L);
        student.setRole(UserRole.student);

        Course course = new Course();
        ReflectionTestUtils.setField(course, "id", 5L);
        Section section = new Section();
        ReflectionTestUtils.setField(section, "id", 2L);
        section.setCourse(course);
        Content content = new Content();
        ReflectionTestUtils.setField(content, "id", 1L);
        content.setSection(section);

        when(contentRepository.findById(1L)).thenReturn(Optional.of(content));
        doThrow(new ForbiddenException("NOT_ENROLLED", "You are not enrolled in this course"))
                .when(enrollmentService).assertActiveEnrollment(student, 5L);

        ForbiddenException ex = assertThrows(ForbiddenException.class,
                () -> service.getContentProgress(1L, student));
        assertEquals("NOT_ENROLLED", ex.getCode());
        verify(progressRepository, never()).save(any(Progress.class));
    }

    @Test
    void videoNotesRequireActiveEnrollmentForStudents() {
        VideoNoteService noteService = new VideoNoteService(
                videoNoteRepository, contentRepository, enrollmentService, trainerScopeService
        );

        User student = new User();
        student.setId(11L);
        student.setRole(UserRole.student);

        Course course = new Course();
        ReflectionTestUtils.setField(course, "id", 9L);
        Section section = new Section();
        section.setCourse(course);
        Content content = new Content();
        ReflectionTestUtils.setField(content, "id", 3L);
        content.setSection(section);

        when(contentRepository.findById(3L)).thenReturn(Optional.of(content));
        doThrow(new ForbiddenException("NOT_ENROLLED", "You are not enrolled in this course"))
                .when(enrollmentService).assertActiveEnrollment(student, 9L);

        assertThrows(ForbiddenException.class, () -> noteService.getNotesByContent(3L, student));
        assertThrows(ForbiddenException.class, () -> noteService.createNote(3L,
                new CreateNoteRequest("My note", null, null, null, null, null, null, null), student));
        assertThrows(ForbiddenException.class, () -> noteService.getNotesByCourse(9L, student));
    }

    @Test
    void pagingCapsPageSizeAtHundred() {
        Pageable pageable = Paging.of(0, 100000);
        assertEquals(100, pageable.getPageSize());
    }

    @Test
    void forgotPasswordOtpRejectsNonExistentEmailBeforeIssuingOtp() {
        JwtProperties props = new JwtProperties();
        props.setSecret("onetutor-test-secret-key-must-be-at-least-32-bytes-long");
        props.setAccessExpirationMs(900_000L);
        props.setRefreshExpirationMs(604_800_000L);

        AuthService realAuthService = new AuthService(
                userRepository, refreshTokenRepository, verificationTokenRepository,
                resetTokenRepository, emailOtpRepository, passwordEncoder,
                authenticationManager, new JwtService(props), emailService,
                new EmailDeliverabilityChecker(), "http://localhost:5173", false, ""
        );

        when(userRepository.findByEmail("missing@gmail.com")).thenReturn(Optional.empty());

        NotFoundException ex = assertThrows(NotFoundException.class,
                () -> realAuthService.sendPasswordResetOtp("missing@gmail.com"));
        assertEquals("USER_NOT_FOUND", ex.getCode());
        verifyNoInteractions(emailOtpRepository);
        verifyNoInteractions(emailService);
    }
}
