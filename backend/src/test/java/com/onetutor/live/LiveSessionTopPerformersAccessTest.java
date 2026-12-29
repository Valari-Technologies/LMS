package com.onetutor.live;

import com.onetutor.audit.service.AuditService;
import com.onetutor.assessments.repository.AssessmentAttemptRepository;
import com.onetutor.batches.repository.BatchRepository;
import com.onetutor.batches.service.TrainerScopeService;
import com.onetutor.common.exceptions.ForbiddenException;
import com.onetutor.courses.entity.Course;
import com.onetutor.courses.repository.CourseRepository;
import com.onetutor.enrollment.entity.Enrollment;
import com.onetutor.enrollment.entity.EnrollmentStatus;
import com.onetutor.enrollment.repository.EnrollmentRepository;
import com.onetutor.live.dto.CourseTopPerformerResponse;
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
import com.onetutor.users.entity.User;
import com.onetutor.users.entity.UserRole;
import com.onetutor.users.repository.UserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.when;

/**
 * BUG-S21: GET /api/v1/live-sessions/courses/{id}/top-performers returned 200 with
 * the name, student id and scores of enrolled students to a caller who had never
 * enrolled in the course — every sibling endpoint (session view, join, recording
 * reviews) already requires active enrolment; this one was missed.
 */
@ExtendWith(MockitoExtension.class)
class LiveSessionTopPerformersAccessTest {

    @Mock private CourseRepository courseRepository;
    @Mock private EnrollmentRepository enrollmentRepository;
    @Mock private TrainerScopeService trainerScopeService;

    private LiveSessionService liveSessionService;

    @BeforeEach
    void setUp() {
        liveSessionService = new LiveSessionService(
                org.mockito.Mockito.mock(LiveSessionRepository.class),
                org.mockito.Mockito.mock(SessionRecordingRepository.class),
                courseRepository,
                org.mockito.Mockito.mock(SectionRepository.class),
                enrollmentRepository,
                org.mockito.Mockito.mock(MediaAssetRepository.class),
                org.mockito.Mockito.mock(ZoomMeetingService.class),
                org.mockito.Mockito.mock(AuditService.class),
                org.mockito.Mockito.mock(BatchRepository.class),
                org.mockito.Mockito.mock(NotificationService.class),
                org.mockito.Mockito.mock(SubtitleService.class),
                org.mockito.Mockito.mock(SessionRecordingRatingRepository.class),
                org.mockito.Mockito.mock(LiveSessionAttendanceRepository.class),
                org.mockito.Mockito.mock(UserRepository.class),
                trainerScopeService,
                org.mockito.Mockito.mock(AssessmentAttemptRepository.class)
        );
    }

    @Test
    @DisplayName("A student who is not enrolled in the course is refused, instead of getting 200 with other students' data")
    void nonEnrolledStudent_isForbidden() {
        Course course = new Course();
        ReflectionTestUtils.setField(course, "id", 1L);
        when(courseRepository.findById(1L)).thenReturn(Optional.of(course));

        User outsider = new User();
        ReflectionTestUtils.setField(outsider, "id", 99L);
        outsider.setRole(UserRole.student);
        when(enrollmentRepository.findByStudentIdAndCourseIdAndStatus(99L, 1L, EnrollmentStatus.active))
                .thenReturn(Optional.empty());
        when(trainerScopeService.isTrainer(outsider)).thenReturn(false);

        ForbiddenException ex = assertThrows(ForbiddenException.class,
                () -> liveSessionService.getCourseTopPerformers(1L, outsider));
        assertEquals("ENROLLMENT_REQUIRED", ex.getCode());
    }

    @Test
    @DisplayName("An enrolled student is not blocked by the new check")
    void enrolledStudent_isNotForbidden() {
        Course course = new Course();
        ReflectionTestUtils.setField(course, "id", 1L);
        when(courseRepository.findById(1L)).thenReturn(Optional.of(course));

        User enrolledStudent = new User();
        ReflectionTestUtils.setField(enrolledStudent, "id", 7L);
        enrolledStudent.setRole(UserRole.student);
        Enrollment enrollment = new Enrollment();
        when(enrollmentRepository.findByStudentIdAndCourseIdAndStatus(7L, 1L, EnrollmentStatus.active))
                .thenReturn(Optional.of(enrollment));
        when(enrollmentRepository.findActiveEnrollmentsWithStudentByCourseId(1L)).thenReturn(List.of());

        List<CourseTopPerformerResponse> result = liveSessionService.getCourseTopPerformers(1L, enrolledStudent);
        assertNotNull(result);
    }

    @Test
    @DisplayName("A staff member (trainer/admin) is not blocked even without a student enrolment")
    void staffRole_isNotForbidden() {
        Course course = new Course();
        ReflectionTestUtils.setField(course, "id", 1L);
        when(courseRepository.findById(1L)).thenReturn(Optional.of(course));

        User trainer = new User();
        ReflectionTestUtils.setField(trainer, "id", 50L);
        trainer.setRole(UserRole.trainer);
        when(enrollmentRepository.findByStudentIdAndCourseIdAndStatus(50L, 1L, EnrollmentStatus.active))
                .thenReturn(Optional.empty());
        when(trainerScopeService.isTrainer(trainer)).thenReturn(true);
        when(enrollmentRepository.findActiveEnrollmentsWithStudentByCourseId(1L)).thenReturn(List.of());

        List<CourseTopPerformerResponse> result = liveSessionService.getCourseTopPerformers(1L, trainer);
        assertNotNull(result);
    }
}
