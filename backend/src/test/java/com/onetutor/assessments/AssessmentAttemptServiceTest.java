package com.onetutor.assessments;

import com.onetutor.assessments.repository.*;
import com.onetutor.assessments.service.AssessmentAttemptService;
import com.onetutor.batches.service.TrainerScopeService;
import com.onetutor.common.exceptions.ForbiddenException;
import com.onetutor.contents.repository.ContentRepository;
import com.onetutor.enrollment.repository.EnrollmentRepository;
import com.onetutor.enrollment.service.EnrollmentService;
import com.onetutor.progress.repository.ProgressRepository;
import com.onetutor.users.entity.User;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class AssessmentAttemptServiceTest {

    @Mock private AssessmentRepository assessmentRepository;
    @Mock private AssessmentQuestionRepository questionRepository;
    @Mock private AssessmentAttemptRepository attemptRepository;
    @Mock private AssessmentAttemptAnswerRepository answerRepository;
    @Mock private AssessmentAuditLogRepository auditLogRepository;
    @Mock private ContentRepository contentRepository;
    @Mock private ProgressRepository progressRepository;
    @Mock private EnrollmentService enrollmentService;
    @Mock private EnrollmentRepository enrollmentRepository;
    @Mock private TrainerScopeService trainerScopeService;

    private AssessmentAttemptService service;

    @BeforeEach
    void setUp() {
        service = new AssessmentAttemptService(
                assessmentRepository,
                questionRepository,
                attemptRepository,
                answerRepository,
                auditLogRepository,
                contentRepository,
                progressRepository,
                enrollmentService,
                enrollmentRepository,
                trainerScopeService
        );
    }

    @Test
    void getCourseAssessments_propagatesForbiddenInsteadOfSwallowingTransactionRollback() {
        doThrow(new ForbiddenException("AUTHENTICATION_REQUIRED", "Please log in to view course content"))
                .when(enrollmentService).assertActiveEnrollment((User) null, 1L);

        assertThrows(ForbiddenException.class, () -> service.getCourseAssessments(1L, null));
        verifyNoInteractions(assessmentRepository);
    }
}
