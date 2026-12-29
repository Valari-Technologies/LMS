package com.onetutor.progress;

import com.onetutor.assessments.repository.AssessmentAttemptRepository;
import com.onetutor.assessments.repository.AssessmentRepository;
import com.onetutor.contents.entity.Content;
import com.onetutor.contents.entity.ContentStatus;
import com.onetutor.contents.entity.ContentType;
import com.onetutor.contents.repository.ContentRepository;
import com.onetutor.courses.entity.Course;
import com.onetutor.enrollment.service.EnrollmentService;
import com.onetutor.progress.dto.CourseProgressResponse;
import com.onetutor.progress.entity.Progress;
import com.onetutor.progress.repository.ProgressRepository;
import com.onetutor.progress.repository.VideoPlaybackSessionRepository;
import com.onetutor.progress.service.ProgressService;
import com.onetutor.sections.entity.Section;
import com.onetutor.sections.entity.SectionStatus;
import com.onetutor.sections.repository.SectionRepository;
import com.onetutor.users.entity.User;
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
import static org.mockito.Mockito.*;

/**
 * Regression coverage for BUG-S09: My Learning showed 0% progress for a lesson
 * the student had already marked complete, because the progress aggregate was
 * read from a stale/derived field instead of the live Progress rows. These
 * tests exercise ProgressService.getCourseProgressForStudent directly, the
 * exact method the My Learning dashboard calls, against mocked repositories.
 */
@ExtendWith(MockitoExtension.class)
class ProgressServiceTest {

    @Mock private ProgressRepository progressRepository;
    @Mock private ContentRepository contentRepository;
    @Mock private SectionRepository sectionRepository;
    @Mock private EnrollmentService enrollmentService;
    @Mock private AssessmentRepository assessmentRepository;
    @Mock private AssessmentAttemptRepository attemptRepository;
    @Mock private UserRepository userRepository;
    @Mock private VideoPlaybackSessionRepository sessionRepository;

    private ProgressService progressService;
    private Course course;
    private Section section;
    private Content lesson;
    private User student;

    @BeforeEach
    void setUp() {
        progressService = new ProgressService(
                progressRepository, contentRepository, sectionRepository, enrollmentService,
                assessmentRepository, attemptRepository, userRepository, sessionRepository
        );

        course = new Course();
        ReflectionTestUtils.setField(course, "id", 1L);
        course.setName("Java Fullstack");

        section = new Section();
        ReflectionTestUtils.setField(section, "id", 11L);
        section.setTitle("Module 1");
        section.setStatus(SectionStatus.active);
        section.setCourse(course);

        lesson = new Content();
        ReflectionTestUtils.setField(lesson, "id", 111L);
        lesson.setTitle("Intro Video");
        lesson.setContentType(ContentType.VIDEO);
        lesson.setStatus(ContentStatus.active);
        lesson.setSection(section);

        student = new User();
        ReflectionTestUtils.setField(student, "id", 7L);

        lenient().when(sectionRepository.findByCourseIdOrderByDisplayOrderAsc(1L)).thenReturn(List.of(section));
        lenient().when(contentRepository.findAllByCourseIdOrdered(1L)).thenReturn(List.of(lesson));
        lenient().when(assessmentRepository.findByContentId(111L)).thenReturn(Optional.empty());
    }

    @Test
    @DisplayName("A lesson with no Progress row yet shows 0% in My Learning")
    void noProgress_showsZeroPercent() {
        when(progressRepository.findByStudentIdAndContentIdIn(7L, List.of(111L))).thenReturn(List.of());

        CourseProgressResponse resp = progressService.getCourseProgressForStudent(1L, 7L);

        assertEquals(0, resp.completedContents());
        assertEquals(0.0, resp.progressPercent(), 0.001);
        assertTrue(resp.completedContentIds().isEmpty());
    }

    @Test
    @DisplayName("A lesson marked complete is reflected as 100% in My Learning, not 0%")
    void completedLesson_showsFullPercent_notZero() {
        Progress progress = new Progress();
        progress.setStudent(student);
        progress.setContent(lesson);
        progress.setCompleted(true);
        progress.setProgressPercent(100);

        when(progressRepository.findByStudentIdAndContentIdIn(7L, List.of(111L))).thenReturn(List.of(progress));

        CourseProgressResponse resp = progressService.getCourseProgressForStudent(1L, 7L);

        assertEquals(1, resp.completedContents());
        assertEquals(100.0, resp.progressPercent(), 0.001);
        assertEquals(List.of(111L), resp.completedContentIds());
    }

    @Test
    @DisplayName("CP-05: a course made entirely of NIL-type (media-free topic) lessons still counts them, instead of showing totalContents:0")
    void nilTypeLesson_isStillCountedInTotals() {
        Content nilLesson = new Content();
        ReflectionTestUtils.setField(nilLesson, "id", 222L);
        nilLesson.setTitle("Course Overview");
        nilLesson.setContentType(ContentType.NIL);
        nilLesson.setStatus(ContentStatus.active);
        nilLesson.setSection(section);

        when(contentRepository.findAllByCourseIdOrdered(1L)).thenReturn(List.of(nilLesson));
        when(assessmentRepository.findByContentId(222L)).thenReturn(Optional.empty());

        Progress progress = new Progress();
        progress.setStudent(student);
        progress.setContent(nilLesson);
        progress.setCompleted(true);
        progress.setProgressPercent(100);
        when(progressRepository.findByStudentIdAndContentIdIn(7L, List.of(222L))).thenReturn(List.of(progress));

        CourseProgressResponse resp = progressService.getCourseProgressForStudent(1L, 7L);

        assertEquals(1, resp.totalContents(), "NIL-type lessons must still be counted in the total, not dropped");
        assertEquals(1, resp.completedContents());
        assertEquals(100.0, resp.progressPercent(), 0.001);
    }

    @Test
    @DisplayName("CP-06: a concurrent first-access race (two near-simultaneous opens right after enrolment) does not 500 — the DB-level upsert guard wins instead")
    void recordAccess_concurrentFirstOpenRace_doesNotThrow() {
        when(contentRepository.findById(111L)).thenReturn(Optional.of(lesson));

        Progress raceWinnerRow = new Progress();
        raceWinnerRow.setStudent(student);
        raceWinnerRow.setContent(lesson);
        // First SELECT misses (no row yet); after insertIfAbsent, the re-SELECT finds the
        // row a concurrent near-simultaneous request already inserted first.
        when(progressRepository.findByStudentIdAndContentId(7L, 111L))
                .thenReturn(Optional.empty())
                .thenReturn(Optional.of(raceWinnerRow));

        assertDoesNotThrow(() -> progressService.recordAccess(111L, student));

        verify(progressRepository).insertIfAbsent(7L, 111L);
        verify(progressRepository).save(raceWinnerRow);
    }
}
