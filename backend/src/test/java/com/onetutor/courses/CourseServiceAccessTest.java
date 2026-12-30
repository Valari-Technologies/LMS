package com.onetutor.courses;

import com.onetutor.audit.service.AuditService;
import com.onetutor.categories.service.CategoryService;
import com.onetutor.common.exceptions.NotFoundException;
import com.onetutor.contents.repository.ContentRepository;
import com.onetutor.contents.repository.ResourceRepository;
import com.onetutor.courses.dto.CourseDetailResponse;
import com.onetutor.courses.entity.Course;
import com.onetutor.courses.entity.CourseStatus;
import com.onetutor.courses.repository.CourseRepository;
import com.onetutor.courses.service.CourseService;
import com.onetutor.enrollment.entity.Enrollment;
import com.onetutor.enrollment.entity.EnrollmentStatus;
import com.onetutor.enrollment.repository.EnrollmentRepository;
import com.onetutor.notifications.service.NotificationService;
import com.onetutor.sections.repository.SectionRepository;
import com.onetutor.users.entity.User;
import com.onetutor.users.entity.UserRole;
import com.onetutor.users.repository.UserRepository;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class CourseServiceAccessTest {

    @Mock private CourseRepository courseRepository;
    @Mock private SectionRepository sectionRepository;
    @Mock private ContentRepository contentRepository;
    @Mock private ResourceRepository resourceRepository;
    @Mock private CategoryService categoryService;
    @Mock private AuditService auditService;
    @Mock private EnrollmentRepository enrollmentRepository;
    @Mock private UserRepository userRepository;
    @Mock private NotificationService notificationService;
    @Mock private com.onetutor.batches.service.TrainerScopeService trainerScopeService;
    @Mock private com.onetutor.batches.repository.BatchRepository batchRepository;

    private CourseService courseService;
    private Course draftCourse;
    private Course archivedCourse;
    private Course publishedCourse;
    private User student;
    private User admin;

    @BeforeEach
    void setUp() {
        courseService = new CourseService(
                courseRepository,
                sectionRepository,
                contentRepository,
                resourceRepository,
                categoryService,
                auditService,
                enrollmentRepository,
                userRepository,
                notificationService,
                new ObjectMapper(),
                trainerScopeService,
                batchRepository
        );

        student = new User();
        ReflectionTestUtils.setField(student, "id", 10L);
        student.setRole(UserRole.student);

        admin = new User();
        ReflectionTestUtils.setField(admin, "id", 1L);
        admin.setRole(UserRole.admin);

        draftCourse = new Course();
        ReflectionTestUtils.setField(draftCourse, "id", 101L);
        draftCourse.setName("Draft Course");
        draftCourse.setStatus(CourseStatus.draft);

        archivedCourse = new Course();
        ReflectionTestUtils.setField(archivedCourse, "id", 102L);
        archivedCourse.setName("Archived Course");
        archivedCourse.setStatus(CourseStatus.archived);

        publishedCourse = new Course();
        ReflectionTestUtils.setField(publishedCourse, "id", 103L);
        publishedCourse.setName("Published Course");
        publishedCourse.setStatus(CourseStatus.published);
    }

    @Test
    @DisplayName("Enrolled student can view detail of a draft course")
    void enrolledStudent_canViewDraftCourse() {
        when(courseRepository.findById(101L)).thenReturn(Optional.of(draftCourse));
        when(enrollmentRepository.findByStudentIdAndCourseIdAndStatus(10L, 101L, EnrollmentStatus.active))
                .thenReturn(Optional.of(new Enrollment()));

        CourseDetailResponse res = courseService.getDetail(101L, student);
        assertNotNull(res);
        assertEquals("Draft Course", res.name());
        assertEquals("draft", res.status());
    }

    @Test
    @DisplayName("Enrolled student can view detail of an archived course")
    void enrolledStudent_canViewArchivedCourse() {
        when(courseRepository.findById(102L)).thenReturn(Optional.of(archivedCourse));
        when(enrollmentRepository.findByStudentIdAndCourseIdAndStatus(10L, 102L, EnrollmentStatus.active))
                .thenReturn(Optional.of(new Enrollment()));

        CourseDetailResponse res = courseService.getDetail(102L, student);
        assertNotNull(res);
        assertEquals("Archived Course", res.name());
        assertEquals("archived", res.status());
    }

    @Test
    @DisplayName("Non-enrolled student is blocked (NotFound) from draft course")
    void nonEnrolledStudent_cannotViewDraftCourse() {
        when(courseRepository.findById(101L)).thenReturn(Optional.of(draftCourse));
        when(enrollmentRepository.findByStudentIdAndCourseIdAndStatus(10L, 101L, EnrollmentStatus.active))
                .thenReturn(Optional.empty());

        assertThrows(NotFoundException.class, () -> courseService.getDetail(101L, student));
    }

    @Test
    @DisplayName("Unauthenticated visitor is blocked (NotFound) from draft course")
    void guest_cannotViewDraftCourse() {
        when(courseRepository.findById(101L)).thenReturn(Optional.of(draftCourse));

        assertThrows(NotFoundException.class, () -> courseService.getDetail(101L, null));
    }

    @Test
    @DisplayName("Admin can view draft and archived courses even if not enrolled")
    void admin_canViewDraftAndArchivedCourses() {
        when(courseRepository.findById(101L)).thenReturn(Optional.of(draftCourse));
        CourseDetailResponse res = courseService.getDetail(101L, admin);
        assertNotNull(res);
        assertEquals("Draft Course", res.name());
    }

    @Test
    @DisplayName("Anyone can view published course")
    void anyone_canViewPublishedCourse() {
        when(courseRepository.findById(103L)).thenReturn(Optional.of(publishedCourse));
        CourseDetailResponse res = courseService.getDetail(103L, null);
        assertNotNull(res);
        assertEquals("Published Course", res.name());
    }

    @Test
    @DisplayName("Administrator role cannot publish, unpublish, approve, or reject courses; only Super Admin can")
    void admin_cannotPublishOrUnpublish_onlySuperAdminCan() {
        User superAdmin = new User();
        ReflectionTestUtils.setField(superAdmin, "id", 2L);
        superAdmin.setRole(UserRole.super_admin);

        assertThrows(com.onetutor.common.exceptions.ForbiddenException.class,
                () -> courseService.publish(101L, admin));
        assertThrows(com.onetutor.common.exceptions.ForbiddenException.class,
                () -> courseService.unpublish(103L, admin));
        assertThrows(com.onetutor.common.exceptions.ForbiddenException.class,
                () -> courseService.approveEdits(101L, admin));
        assertThrows(com.onetutor.common.exceptions.ForbiddenException.class,
                () -> courseService.rejectEdits(101L, admin));

        when(courseRepository.findById(101L)).thenReturn(Optional.of(draftCourse));
        when(sectionRepository.countByCourseId(101L)).thenReturn(1L);

        com.onetutor.contents.entity.Content playableContent = new com.onetutor.contents.entity.Content();
        playableContent.setContentType(com.onetutor.contents.entity.ContentType.VIDEO);
        playableContent.setStatus(com.onetutor.contents.entity.ContentStatus.active);
        playableContent.setMediaReference("secure-video://lesson/1");
        when(contentRepository.findAllByCourseIdOrdered(101L)).thenReturn(java.util.List.of(playableContent));

        com.onetutor.batches.entity.Batch staffedBatch = new com.onetutor.batches.entity.Batch();
        staffedBatch.setTrainer(admin);
        when(batchRepository.findByCourseId(101L)).thenReturn(java.util.List.of(staffedBatch));

        CourseDetailResponse published = courseService.publish(101L, superAdmin);
        assertEquals("published", published.status().toLowerCase());
    }

    @Test
    @DisplayName("Publishing a course with no playable lesson content is blocked, even with a staffed batch")
    void publish_blockedWhenNoPlayableContent() {
        User superAdmin = new User();
        ReflectionTestUtils.setField(superAdmin, "id", 2L);
        superAdmin.setRole(UserRole.super_admin);

        when(courseRepository.findById(101L)).thenReturn(Optional.of(draftCourse));
        when(sectionRepository.countByCourseId(101L)).thenReturn(1L);
        when(contentRepository.findAllByCourseIdOrdered(101L)).thenReturn(java.util.List.of());

        com.onetutor.common.exceptions.BadRequestException ex = assertThrows(
                com.onetutor.common.exceptions.BadRequestException.class,
                () -> courseService.publish(101L, superAdmin));
        assertEquals("COURSE_NO_PLAYABLE_CONTENT", ex.getCode());
    }

    @Test
    @DisplayName("Publishing a course with playable content but no trainer-assigned batch is blocked")
    void publish_blockedWhenNoTrainerAssigned() {
        User superAdmin = new User();
        ReflectionTestUtils.setField(superAdmin, "id", 2L);
        superAdmin.setRole(UserRole.super_admin);

        when(courseRepository.findById(101L)).thenReturn(Optional.of(draftCourse));
        when(sectionRepository.countByCourseId(101L)).thenReturn(1L);

        com.onetutor.contents.entity.Content playableContent = new com.onetutor.contents.entity.Content();
        playableContent.setContentType(com.onetutor.contents.entity.ContentType.VIDEO);
        playableContent.setStatus(com.onetutor.contents.entity.ContentStatus.active);
        playableContent.setMediaReference("secure-video://lesson/1");
        when(contentRepository.findAllByCourseIdOrdered(101L)).thenReturn(java.util.List.of(playableContent));

        com.onetutor.batches.entity.Batch unstaffedBatch = new com.onetutor.batches.entity.Batch();
        when(batchRepository.findByCourseId(101L)).thenReturn(java.util.List.of(unstaffedBatch));

        com.onetutor.common.exceptions.BadRequestException ex = assertThrows(
                com.onetutor.common.exceptions.BadRequestException.class,
                () -> courseService.publish(101L, superAdmin));
        assertEquals("COURSE_NO_TRAINER", ex.getCode());
    }

    @Test
    @DisplayName("isReadyForPurchase is false for an already-published course with no content or trainer (CP-03 grandfathered row)")
    void isReadyForPurchase_falseForEmptyGrandfatheredCourse() {
        when(contentRepository.findAllByCourseIdOrdered(103L)).thenReturn(java.util.List.of());

        assertFalse(courseService.isReadyForPurchase(publishedCourse));
    }

    @Test
    @DisplayName("isReadyForPurchase is true once the published course has real content and a trainer-assigned batch")
    void isReadyForPurchase_trueOnceStaffedAndContentAdded() {
        com.onetutor.contents.entity.Content playableContent = new com.onetutor.contents.entity.Content();
        playableContent.setContentType(com.onetutor.contents.entity.ContentType.VIDEO);
        playableContent.setStatus(com.onetutor.contents.entity.ContentStatus.active);
        playableContent.setMediaReference("secure-video://lesson/1");
        when(contentRepository.findAllByCourseIdOrdered(103L)).thenReturn(java.util.List.of(playableContent));

        com.onetutor.batches.entity.Batch staffedBatch = new com.onetutor.batches.entity.Batch();
        staffedBatch.setTrainer(admin);
        when(batchRepository.findByCourseId(103L)).thenReturn(java.util.List.of(staffedBatch));

        assertTrue(courseService.isReadyForPurchase(publishedCourse));
    }

    @Test
    @DisplayName("N1: course detail's enrollable flag is false for the same grandfathered empty course checkout rejects")
    void getDetail_enrollableFalse_matchesCheckoutRejection() {
        when(courseRepository.findById(103L)).thenReturn(Optional.of(publishedCourse));
        when(contentRepository.findAllByCourseIdOrdered(103L)).thenReturn(java.util.List.of());

        CourseDetailResponse res = courseService.getDetail(103L, null);
        assertFalse(res.enrollable());
    }

    @Test
    @DisplayName("N1: course detail's enrollable flag turns true once staffed/content added, matching checkout acceptance")
    void getDetail_enrollableTrue_onceStaffedAndContentAdded() {
        when(courseRepository.findById(103L)).thenReturn(Optional.of(publishedCourse));

        com.onetutor.contents.entity.Content playableContent = new com.onetutor.contents.entity.Content();
        playableContent.setContentType(com.onetutor.contents.entity.ContentType.VIDEO);
        playableContent.setStatus(com.onetutor.contents.entity.ContentStatus.active);
        playableContent.setMediaReference("secure-video://lesson/1");
        when(contentRepository.findAllByCourseIdOrdered(103L)).thenReturn(java.util.List.of(playableContent));

        com.onetutor.batches.entity.Batch staffedBatch = new com.onetutor.batches.entity.Batch();
        staffedBatch.setTrainer(admin);
        when(batchRepository.findByCourseId(103L)).thenReturn(java.util.List.of(staffedBatch));

        CourseDetailResponse res = courseService.getDetail(103L, null);
        assertTrue(res.enrollable());
    }

    @Test
    @DisplayName("BUG-S20: admin viewing a non-enrollable course's detail sees why it is blocked")
    void getDetail_admin_seesNotEnrollableReasons() {
        when(courseRepository.findById(103L)).thenReturn(Optional.of(publishedCourse));
        when(contentRepository.findAllByCourseIdOrdered(103L)).thenReturn(java.util.List.of());
        when(batchRepository.findByCourseId(103L)).thenReturn(java.util.List.of());

        CourseDetailResponse res = courseService.getDetail(103L, admin);
        assertFalse(res.enrollable());
        assertNotNull(res.notEnrollableReasons());
        assertEquals(2, res.notEnrollableReasons().size());
        assertTrue(res.notEnrollableReasons().stream().anyMatch(r -> r.toLowerCase().contains("content")));
        assertTrue(res.notEnrollableReasons().stream().anyMatch(r -> r.toLowerCase().contains("trainer")));
    }

    @Test
    @DisplayName("BUG-S20: a student/public viewer never sees the admin-only blocker reasons, even for the same non-enrollable course")
    void getDetail_publicViewer_neverSeesNotEnrollableReasons() {
        when(courseRepository.findById(103L)).thenReturn(Optional.of(publishedCourse));
        when(contentRepository.findAllByCourseIdOrdered(103L)).thenReturn(java.util.List.of());

        CourseDetailResponse res = courseService.getDetail(103L, null);
        assertFalse(res.enrollable());
        assertNull(res.notEnrollableReasons());
    }

    @Test
    @DisplayName("BUG-S20: notEnrollableReasons is null once the course is enrollable, even for an admin")
    void getDetail_admin_noReasonsOnceEnrollable() {
        when(courseRepository.findById(103L)).thenReturn(Optional.of(publishedCourse));

        com.onetutor.contents.entity.Content playableContent = new com.onetutor.contents.entity.Content();
        playableContent.setContentType(com.onetutor.contents.entity.ContentType.VIDEO);
        playableContent.setStatus(com.onetutor.contents.entity.ContentStatus.active);
        playableContent.setMediaReference("secure-video://lesson/1");
        when(contentRepository.findAllByCourseIdOrdered(103L)).thenReturn(java.util.List.of(playableContent));

        com.onetutor.batches.entity.Batch staffedBatch = new com.onetutor.batches.entity.Batch();
        staffedBatch.setTrainer(admin);
        when(batchRepository.findByCourseId(103L)).thenReturn(java.util.List.of(staffedBatch));

        CourseDetailResponse res = courseService.getDetail(103L, admin);
        assertTrue(res.enrollable());
        assertNull(res.notEnrollableReasons());
    }
}
