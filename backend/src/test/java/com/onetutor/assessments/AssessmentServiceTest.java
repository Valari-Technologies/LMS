package com.onetutor.assessments;

import com.onetutor.assessments.dto.AssessmentOverviewItem;
import com.onetutor.assessments.entity.Assessment;
import com.onetutor.assessments.repository.AssessmentQuestionRepository;
import com.onetutor.assessments.repository.AssessmentRepository;
import com.onetutor.assessments.service.AssessmentService;
import com.onetutor.audit.service.AuditService;
import com.onetutor.batches.entity.Batch;
import com.onetutor.batches.repository.BatchRepository;
import com.onetutor.batches.service.TrainerScopeService;
import com.onetutor.contents.entity.Content;
import com.onetutor.contents.repository.ContentRepository;
import com.onetutor.courses.entity.Course;
import com.onetutor.sections.entity.Section;
import com.onetutor.users.entity.User;
import com.onetutor.users.entity.UserRole;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class AssessmentServiceTest {

    @Mock private AssessmentRepository assessmentRepository;
    @Mock private AssessmentQuestionRepository questionRepository;
    @Mock private ContentRepository contentRepository;
    @Mock private BatchRepository batchRepository;
    @Mock private AuditService auditService;
    @Mock private TrainerScopeService trainerScopeService;

    private AssessmentService assessmentService;
    private User admin;
    private Course course;
    private Section section;

    @BeforeEach
    void setUp() {
        assessmentService = new AssessmentService(
                assessmentRepository, questionRepository, contentRepository, batchRepository,
                auditService, trainerScopeService);

        admin = new User();
        admin.setRole(UserRole.admin);
        ReflectionTestUtils.setField(admin, "id", 1L);

        course = new Course();
        course.setName("Java Fundamentals");
        ReflectionTestUtils.setField(course, "id", 100L);

        section = new Section();
        section.setTitle("Final Assessment");
        section.setCourse(course);
        ReflectionTestUtils.setField(section, "id", 200L);
    }

    private Content assessmentContent(long id, String title) {
        Content c = new Content();
        c.setTitle(title);
        c.setCompletionRule("ASSESSMENT");
        c.setSection(section);
        ReflectionTestUtils.setField(c, "id", id);
        return c;
    }

    @Test
    void getAssessmentsOverview_withNoAssessmentContent_returnsEmptyListWithoutFurtherLookups() {
        when(trainerScopeService.isTrainer(admin)).thenReturn(false);
        when(contentRepository.findAllAssessmentTypeContents()).thenReturn(List.of());

        List<AssessmentOverviewItem> result = assessmentService.getAssessmentsOverview(admin);

        assertTrue(result.isEmpty());
    }

    @Test
    void getAssessmentsOverview_matchesBatchNameFromContentTitle_andMarksUnconfiguredSlotsNull() {
        Content content = assessmentContent(300L, "Weekend Batch Final Assessment");

        Batch weekendBatch = new Batch();
        weekendBatch.setName("Weekend Batch");
        weekendBatch.setCourse(course);
        ReflectionTestUtils.setField(weekendBatch, "id", 1L);

        when(trainerScopeService.isTrainer(admin)).thenReturn(false);
        when(contentRepository.findAllAssessmentTypeContents()).thenReturn(List.of(content));
        when(batchRepository.findByCourseIdIn(anySet())).thenReturn(List.of(weekendBatch));
        when(assessmentRepository.findByContentIdIn(anyList())).thenReturn(List.of());

        List<AssessmentOverviewItem> result = assessmentService.getAssessmentsOverview(admin);

        assertEquals(1, result.size());
        AssessmentOverviewItem item = result.get(0);
        assertEquals(100L, item.courseId());
        assertEquals("Weekend Batch", item.batchName());
        assertNull(item.assessment(), "content with no saved Assessment row should surface as an unconfigured slot, not be skipped");
    }

    @Test
    void getAssessmentsOverview_attachesTheSavedAssessmentWhenOneExists() {
        Content content = assessmentContent(301L, "Module 2 Assessment");

        Assessment saved = new Assessment();
        saved.setContent(content);
        saved.setEnabled(true);
        saved.setPassPercentage(70);
        ReflectionTestUtils.setField(saved, "id", 900L);

        when(trainerScopeService.isTrainer(admin)).thenReturn(false);
        when(contentRepository.findAllAssessmentTypeContents()).thenReturn(List.of(content));
        when(batchRepository.findByCourseIdIn(anySet())).thenReturn(List.of());
        when(assessmentRepository.findByContentIdIn(anyList())).thenReturn(List.of(saved));

        List<AssessmentOverviewItem> result = assessmentService.getAssessmentsOverview(admin);

        assertEquals(1, result.size());
        assertNotNull(result.get(0).assessment());
        assertTrue(result.get(0).assessment().enabled());
        assertEquals(70, result.get(0).assessment().passPercentage());
        assertEquals("All Batches", result.get(0).batchName());
    }

    @Test
    void getAssessmentsOverview_forATrainer_onlyQueriesOwnedCourses() {
        when(trainerScopeService.isTrainer(admin)).thenReturn(true);
        when(trainerScopeService.ownedCourseIds(1L)).thenReturn(java.util.Set.of(100L));
        when(contentRepository.findAllAssessmentTypeContentsByCourseIdIn(java.util.Set.of(100L))).thenReturn(List.of());

        assessmentService.getAssessmentsOverview(admin);

        org.mockito.Mockito.verify(contentRepository).findAllAssessmentTypeContentsByCourseIdIn(java.util.Set.of(100L));
        org.mockito.Mockito.verify(contentRepository, org.mockito.Mockito.never()).findAllAssessmentTypeContents();
    }
}
