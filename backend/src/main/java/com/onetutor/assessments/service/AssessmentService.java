package com.onetutor.assessments.service;

import com.onetutor.assessments.dto.*;
import com.onetutor.assessments.entity.*;
import com.onetutor.assessments.repository.*;
import com.onetutor.audit.service.AuditService;
import com.onetutor.common.exceptions.BadRequestException;
import com.onetutor.common.exceptions.NotFoundException;
import com.onetutor.batches.entity.Batch;
import com.onetutor.batches.repository.BatchRepository;
import com.onetutor.contents.entity.Content;
import com.onetutor.contents.repository.ContentRepository;
import com.onetutor.courses.entity.Course;
import com.onetutor.sections.entity.Section;
import com.onetutor.users.entity.User;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.stream.Collectors;

@Service
@Transactional
public class AssessmentService {

    private final AssessmentRepository assessmentRepository;
    private final AssessmentQuestionRepository questionRepository;
    private final ContentRepository contentRepository;
    private final BatchRepository batchRepository;
    private final AuditService auditService;
    private final com.onetutor.batches.service.TrainerScopeService trainerScopeService;

    public AssessmentService(AssessmentRepository assessmentRepository,
                             AssessmentQuestionRepository questionRepository,
                             ContentRepository contentRepository,
                             BatchRepository batchRepository,
                             AuditService auditService,
                             com.onetutor.batches.service.TrainerScopeService trainerScopeService) {
        this.assessmentRepository = assessmentRepository;
        this.questionRepository = questionRepository;
        this.contentRepository = contentRepository;
        this.batchRepository = batchRepository;
        this.auditService = auditService;
        this.trainerScopeService = trainerScopeService;
    }

    @Transactional(readOnly = true)
    public Optional<AssessmentAdminResponse> getAdminAssessment(Long contentId) {
        return getAdminAssessment(contentId, null);
    }

    @Transactional(readOnly = true)
    public Optional<AssessmentAdminResponse> getAdminAssessment(Long contentId, User actor) {
        if (actor != null) {
            Content content = contentRepository.findById(contentId)
                    .orElseThrow(() -> new NotFoundException("CONTENT_NOT_FOUND", "Content not found"));
            Long courseId = (content.getSection() != null && content.getSection().getCourse() != null)
                    ? content.getSection().getCourse().getId()
                    : null;
            trainerScopeService.assertOwnsCourse(actor, courseId);
        }
        return assessmentRepository.findByContentId(contentId)
                .map(this::toAdminResponse);
    }

    @Transactional(readOnly = true)
    public List<AssessmentAdminResponse> getAdminCourseAssessments(Long courseId, User actor) {
        trainerScopeService.assertOwnsCourse(actor, courseId);
        List<Assessment> assessments = assessmentRepository.findAllByCourseId(courseId);
        return assessments.stream()
                .map(this::toAdminResponse)
                .toList();
    }

    @Transactional(readOnly = true)
    public List<AssessmentAdminResponse> getAllAdminAssessments(User actor) {
        if (trainerScopeService.isTrainer(actor)) {
            java.util.Set<Long> ownedIds = trainerScopeService.ownedCourseIds(actor.getId());
            if (ownedIds.isEmpty()) return List.of();
            return assessmentRepository.findAllByCourseIdIn(ownedIds).stream()
                    .map(this::toAdminResponse)
                    .toList();
        }
        List<Assessment> assessments = assessmentRepository.findAll();
        return assessments.stream()
                .map(this::toAdminResponse)
                .toList();
    }

    /**
     * One query pass over every assessment-eligible content slot (configured or
     * not), with batches and saved assessments batch-loaded instead of fetched
     * per course/section. Replaces the admin Assessments page's former
     * course x section x content fan-out (BUG-11).
     */
    @Transactional(readOnly = true)
    public List<AssessmentOverviewItem> getAssessmentsOverview(User actor) {
        List<Content> assessmentContents = trainerScopeService.isTrainer(actor)
                ? contentRepository.findAllAssessmentTypeContentsByCourseIdIn(trainerScopeService.ownedCourseIds(actor.getId()))
                : contentRepository.findAllAssessmentTypeContents();

        if (assessmentContents.isEmpty()) {
            return List.of();
        }

        Set<Long> courseIds = assessmentContents.stream()
                .map(c -> c.getSection().getCourse().getId())
                .collect(Collectors.toSet());

        Map<Long, List<Batch>> batchesByCourseId = batchRepository.findByCourseIdIn(courseIds).stream()
                .collect(Collectors.groupingBy(b -> b.getCourse().getId()));

        Map<Long, Assessment> assessmentByContentId = assessmentRepository
                .findByContentIdIn(assessmentContents.stream().map(Content::getId).toList()).stream()
                .collect(Collectors.toMap(a -> a.getContent().getId(), a -> a));

        List<AssessmentOverviewItem> result = new ArrayList<>(assessmentContents.size());
        for (Content content : assessmentContents) {
            Section section = content.getSection();
            Course course = section.getCourse();

            String matchedBatch = "All Batches";
            String titleLower = content.getTitle() != null ? content.getTitle().toLowerCase() : "";
            for (Batch b : batchesByCourseId.getOrDefault(course.getId(), List.of())) {
                if (b.getName() != null && !b.getName().isBlank() && titleLower.contains(b.getName().toLowerCase())) {
                    matchedBatch = b.getName();
                    break;
                }
            }

            Assessment existing = assessmentByContentId.get(content.getId());
            result.add(new AssessmentOverviewItem(
                    course.getId(),
                    course.getName() != null ? course.getName() : course.getShortDesc(),
                    matchedBatch,
                    section.getId(),
                    section.getTitle(),
                    content.getId(),
                    content.getTitle(),
                    existing != null ? toAdminResponse(existing) : null
            ));
        }
        return result;
    }

    @Transactional
    public AssessmentAdminResponse saveAssessment(Long contentId, AssessmentSaveRequest req, User actor) {
        if (req.questions() == null || req.questions().isEmpty()) {
            throw new BadRequestException("EMPTY_QUESTIONS", "Assessment must contain at least one question");
        }
        Content content = contentRepository.findById(contentId)
                .orElseThrow(() -> new NotFoundException("CONTENT_NOT_FOUND", "Content not found"));
        Long courseId = (content.getSection() != null && content.getSection().getCourse() != null)
                ? content.getSection().getCourse().getId()
                : null;
        trainerScopeService.assertOwnsCourse(actor, courseId);

        Assessment assessment = assessmentRepository.findByContentId(contentId)
                .orElseGet(() -> {
                    Assessment a = new Assessment();
                    a.setContent(content);
                    return a;
                });

        assessment.setEnabled(req.enabled());
        assessment.setRequired(req.required());
        assessment.setPassPercentage(req.passPercentage());
        if (req.completionMode() != null && !req.completionMode().isBlank()) {
            try {
                assessment.setCompletionMode(CompletionMode.valueOf(req.completionMode().toUpperCase()));
            } catch (IllegalArgumentException e) {
                assessment.setCompletionMode(CompletionMode.PASS_ASSESSMENT);
            }
        }
        assessment.setTimerEnabled(req.timerEnabled());
        assessment.setTimerDurationMinutes(req.timerDurationMinutes() > 0 ? req.timerDurationMinutes() : 10);
        assessment.setRandomizeQuestions(req.randomizeQuestions());
        assessment.setRandomizeOptions(req.randomizeOptions());

        assessmentRepository.save(assessment);

        // Update questions list
        questionRepository.deleteByAssessmentId(assessment.getId());
        assessment.getQuestions().clear();

        if (req.questions() != null && !req.questions().isEmpty()) {
            List<AssessmentQuestion> newQuestions = new ArrayList<>();
            for (int i = 0; i < req.questions().size(); i++) {
                AssessmentQuestionAdminDto qDto = req.questions().get(i);
                validateQuestion(qDto);

                AssessmentQuestion q = new AssessmentQuestion();
                q.setAssessment(assessment);
                q.setQuestionText(qDto.questionText().trim());
                q.setOptionA(qDto.optionA().trim());
                q.setOptionB(qDto.optionB().trim());
                q.setOptionC(qDto.optionC().trim());
                q.setOptionD(qDto.optionD().trim());
                q.setCorrectAnswer(qDto.correctAnswer().trim().toUpperCase());
                q.setDisplayOrder(i);
                newQuestions.add(q);
            }
            questionRepository.saveAll(newQuestions);
            assessment.getQuestions().addAll(newQuestions);
        }

        auditService.log(actor, "ASSESSMENT_UPDATED", "content", contentId,
                "Configured assessment for lesson '" + content.getTitle() + "' with " + assessment.getQuestions().size() + " questions");

        return toAdminResponse(assessment);
    }

    @Transactional
    public void deleteAssessment(Long contentId, User actor) {
        Assessment assessment = assessmentRepository.findByContentId(contentId)
                .orElseThrow(() -> new NotFoundException("ASSESSMENT_NOT_FOUND", "No assessment found for this lesson"));
        Long courseId = (assessment.getContent() != null && assessment.getContent().getSection() != null && assessment.getContent().getSection().getCourse() != null)
                ? assessment.getContent().getSection().getCourse().getId()
                : null;
        trainerScopeService.assertOwnsCourse(actor, courseId);

        assessmentRepository.delete(assessment);
        auditService.log(actor, "ASSESSMENT_DELETED", "content", contentId, "Deleted assessment for lesson " + contentId);
    }

    private void validateQuestion(AssessmentQuestionAdminDto q) {
        if (q.questionText() == null || q.questionText().isBlank()) {
            throw new BadRequestException("INVALID_QUESTION", "Question text cannot be blank");
        }
        if (q.optionA() == null || q.optionA().isBlank() ||
            q.optionB() == null || q.optionB().isBlank() ||
            q.optionC() == null || q.optionC().isBlank() ||
            q.optionD() == null || q.optionD().isBlank()) {
            throw new BadRequestException("INVALID_OPTIONS", "Every question must have exactly 4 non-empty options (A, B, C, D)");
        }
        String correct = q.correctAnswer() != null ? q.correctAnswer().trim().toUpperCase() : "";
        if (!List.of("A", "B", "C", "D").contains(correct)) {
            throw new BadRequestException("INVALID_CORRECT_ANSWER", "Correct answer must be one of A, B, C, or D");
        }
    }

    public AssessmentAdminResponse toAdminResponse(Assessment a) {
        List<AssessmentQuestionAdminDto> qDtos = a.getQuestions().stream()
                .sorted(Comparator.comparingInt(AssessmentQuestion::getDisplayOrder))
                .map(q -> new AssessmentQuestionAdminDto(
                        q.getId(),
                        q.getQuestionText(),
                        q.getOptionA(),
                        q.getOptionB(),
                        q.getOptionC(),
                        q.getOptionD(),
                        q.getCorrectAnswer(),
                        q.getDisplayOrder()
                )).toList();

        Content content = a.getContent();
        Section section = content != null ? content.getSection() : null;
        Course course = section != null ? section.getCourse() : null;

        Long courseId = course != null ? course.getId() : null;
        String courseName = course != null ? (course.getName() != null ? course.getName() : course.getShortDesc()) : "Course";
        Long sectionId = section != null ? section.getId() : null;
        String sectionTitle = section != null ? section.getTitle() : "Section";
        String contentTitle = content != null ? content.getTitle() : "Assessment";

        return new AssessmentAdminResponse(
                a.getId(),
                content != null ? content.getId() : null,
                contentTitle,
                sectionId,
                sectionTitle,
                courseId,
                courseName,
                a.isEnabled(),
                a.isRequired(),
                a.getPassPercentage(),
                a.getCompletionMode().name(),
                a.isTimerEnabled(),
                a.getTimerDurationMinutes(),
                a.isRandomizeQuestions(),
                a.isRandomizeOptions(),
                qDtos,
                a.getCreatedAt(),
                a.getUpdatedAt()
        );
    }
}
