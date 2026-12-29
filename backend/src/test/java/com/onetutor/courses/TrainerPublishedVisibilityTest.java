package com.onetutor.courses;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.onetutor.audit.service.AuditService;
import com.onetutor.batches.dto.BatchResponse;
import com.onetutor.batches.entity.Batch;
import com.onetutor.batches.entity.BatchStatus;
import com.onetutor.batches.repository.BatchRepository;
import com.onetutor.batches.service.BatchService;
import com.onetutor.batches.service.TrainerScopeService;
import com.onetutor.categories.service.CategoryService;
import com.onetutor.common.PageResponse;
import com.onetutor.common.exceptions.ForbiddenException;
import com.onetutor.common.exceptions.NotFoundException;
import com.onetutor.contents.repository.ContentRepository;
import com.onetutor.contents.repository.ResourceRepository;
import com.onetutor.courses.dto.CourseDetailResponse;
import com.onetutor.courses.entity.Course;
import com.onetutor.courses.entity.CourseStatus;
import com.onetutor.courses.repository.CourseRepository;
import com.onetutor.courses.service.CourseService;
import com.onetutor.enrollment.repository.EnrollmentRepository;
import com.onetutor.notifications.service.NotificationService;
import com.onetutor.progress.service.ProgressService;
import com.onetutor.sections.repository.SectionRepository;
import com.onetutor.users.entity.User;
import com.onetutor.users.entity.UserRole;
import com.onetutor.users.repository.UserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.List;
import java.util.Optional;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class TrainerPublishedVisibilityTest {

    @Mock private BatchRepository batchRepository;
    @Mock private CourseRepository courseRepository;
    @Mock private EnrollmentRepository enrollmentRepository;
    @Mock private UserRepository userRepository;
    @Mock private AuditService auditService;
    @Mock private ProgressService progressService;
    @Mock private NotificationService notificationService;
    @Mock private SectionRepository sectionRepository;
    @Mock private ContentRepository contentRepository;
    @Mock private ResourceRepository resourceRepository;
    @Mock private CategoryService categoryService;

    private TrainerScopeService trainerScopeService;
    private CourseService courseService;
    private BatchService batchService;

    private User trainer;
    private User student;
    private User admin;
    private Course draftCourse;
    private Course archivedCourse;
    private Course publishedCourse;
    private Batch draftBatch;
    private Batch archivedBatch;
    private Batch publishedBatch;

    @BeforeEach
    void setUp() {
        trainerScopeService = new TrainerScopeService(batchRepository);
        courseService = new CourseService(
                courseRepository, sectionRepository, contentRepository, resourceRepository,
                categoryService, auditService, enrollmentRepository, userRepository,
                notificationService, new ObjectMapper(), trainerScopeService, batchRepository
        );
        batchService = new BatchService(
                batchRepository, courseRepository, enrollmentRepository, userRepository,
                auditService, progressService, notificationService, trainerScopeService
        );

        trainer = new User();
        ReflectionTestUtils.setField(trainer, "id", 50L);
        trainer.setName("Surya");
        trainer.setRole(UserRole.trainer);

        student = new User();
        ReflectionTestUtils.setField(student, "id", 60L);
        student.setRole(UserRole.student);

        admin = new User();
        ReflectionTestUtils.setField(admin, "id", 1L);
        admin.setRole(UserRole.super_admin);

        draftCourse = new Course();
        ReflectionTestUtils.setField(draftCourse, "id", 10L);
        draftCourse.setName("Digital Marketing");
        draftCourse.setStatus(CourseStatus.draft);

        archivedCourse = new Course();
        ReflectionTestUtils.setField(archivedCourse, "id", 11L);
        archivedCourse.setName("Archived Track");
        archivedCourse.setStatus(CourseStatus.archived);

        publishedCourse = new Course();
        ReflectionTestUtils.setField(publishedCourse, "id", 12L);
        publishedCourse.setName("Java Full Stack");
        publishedCourse.setStatus(CourseStatus.published);

        draftBatch = new Batch();
        ReflectionTestUtils.setField(draftBatch, "id", 100L);
        draftBatch.setCourse(draftCourse);
        draftBatch.setTrainer(trainer);
        draftBatch.setStatus(BatchStatus.active);

        archivedBatch = new Batch();
        ReflectionTestUtils.setField(archivedBatch, "id", 101L);
        archivedBatch.setCourse(archivedCourse);
        archivedBatch.setTrainer(trainer);
        archivedBatch.setStatus(BatchStatus.active);

        publishedBatch = new Batch();
        ReflectionTestUtils.setField(publishedBatch, "id", 102L);
        publishedBatch.setCourse(publishedCourse);
        publishedBatch.setTrainer(trainer);
        publishedBatch.setStatus(BatchStatus.active);
    }

    @Test
    @DisplayName("TrainerScopeService excludes batches belonging to draft or archived courses")
    void trainerScope_excludesUnpublishedBatches() {
        when(batchRepository.findByTrainerId(50L))
                .thenReturn(List.of(draftBatch, archivedBatch, publishedBatch));

        Set<Long> ownedBatches = trainerScopeService.ownedBatchIds(50L);
        assertEquals(Set.of(102L), ownedBatches);

        assertFalse(trainerScopeService.ownsBatch(draftBatch, 50L));
        assertFalse(trainerScopeService.ownsBatch(archivedBatch, 50L));
        assertTrue(trainerScopeService.ownsBatch(publishedBatch, 50L));

        assertThrows(ForbiddenException.class, () -> trainerScopeService.assertOwnsBatch(trainer, draftBatch));
        assertDoesNotThrow(() -> trainerScopeService.assertOwnsBatch(trainer, publishedBatch));
    }

    @Test
    @DisplayName("CourseService.adminList for trainer only queries published courses and blocks draft status filter")
    void courseAdminList_forTrainer_onlyReturnsPublished() {
        PageRequest pageable = PageRequest.of(0, 20);

        PageResponse<CourseDetailResponse> draftRes = courseService.adminList("draft", pageable, trainer);
        assertTrue(draftRes.content().isEmpty());
        verify(courseRepository, never()).findByIdIn(any(), any());

        when(batchRepository.findDistinctCourseIdsByTrainerId(50L)).thenReturn(List.of(12L));
        when(courseRepository.findByIdInAndStatus(eq(Set.of(12L)), eq(CourseStatus.published), eq(pageable)))
                .thenReturn(new PageImpl<>(List.of(publishedCourse)));

        PageResponse<CourseDetailResponse> pubRes = courseService.adminList(null, pageable, trainer);
        assertEquals(1, pubRes.content().size());
        assertEquals("Java Full Stack", pubRes.content().get(0).name());
    }

    @Test
    @DisplayName("Trainer cannot view draft course via public detail endpoint")
    void trainer_cannotViewDraftCourseDetail() {
        when(courseRepository.findById(10L)).thenReturn(Optional.of(draftCourse));
        assertThrows(NotFoundException.class, () -> courseService.getDetail(10L, trainer));
    }

    @Test
    @DisplayName("listBatchesForCourse hides draft course batches from students and trainers, but keeps them visible to admins")
    void listBatchesForCourse_hidesDraftFromStudentAndTrainer() {
        when(courseRepository.findById(10L)).thenReturn(Optional.of(draftCourse));
        when(courseRepository.findById(12L)).thenReturn(Optional.of(publishedCourse));
        when(batchRepository.findByCourseIdOrderByIdAsc(10L)).thenReturn(List.of(draftBatch));
        when(batchRepository.findByCourseIdOrderByIdAsc(12L)).thenReturn(List.of(publishedBatch));

        assertTrue(batchService.listBatchesForCourse(10L, false, null).isEmpty());
        assertTrue(batchService.listBatchesForCourse(10L, false, student).isEmpty());
        assertTrue(batchService.listBatchesForCourse(10L, false, trainer).isEmpty());

        List<BatchResponse> adminDraftBatches = batchService.listBatchesForCourse(10L, false, admin);
        assertEquals(1, adminDraftBatches.size());

        List<BatchResponse> studentPubBatches = batchService.listBatchesForCourse(12L, false, student);
        assertEquals(1, studentPubBatches.size());
    }
}
