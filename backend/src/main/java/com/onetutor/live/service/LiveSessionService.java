package com.onetutor.live.service;

import com.onetutor.audit.service.AuditService;
import com.onetutor.common.PageResponse;
import com.onetutor.common.exceptions.BadRequestException;
import com.onetutor.common.exceptions.ForbiddenException;
import com.onetutor.common.exceptions.NotFoundException;
import com.onetutor.common.exceptions.UnauthorizedException;
import com.onetutor.courses.entity.Course;
import com.onetutor.courses.repository.CourseRepository;
import com.onetutor.enrollment.entity.Enrollment;
import com.onetutor.enrollment.entity.EnrollmentStatus;
import com.onetutor.enrollment.repository.EnrollmentRepository;
import com.onetutor.live.dto.*;
import com.onetutor.live.entity.LiveSession;
import com.onetutor.live.entity.LiveSessionStatus;
import com.onetutor.live.entity.SessionRecording;
import com.onetutor.live.entity.LiveSessionAttendance;
import com.onetutor.live.entity.SessionRecordingRating;
import com.onetutor.live.entity.ZoomMeeting;
import com.onetutor.live.repository.LiveSessionAttendanceRepository;
import com.onetutor.live.repository.LiveSessionRepository;
import com.onetutor.live.repository.SessionRecordingRatingRepository;
import com.onetutor.live.repository.SessionRecordingRepository;
import com.onetutor.sections.repository.SectionRepository;
import com.onetutor.users.entity.User;
import com.onetutor.users.entity.UserRole;
import com.onetutor.users.repository.UserRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import jakarta.persistence.criteria.Join;
import jakarta.persistence.criteria.JoinType;
import jakarta.persistence.criteria.Predicate;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.*;
import java.util.stream.Collectors;

@Service
@Transactional
public class LiveSessionService {

    private static final Logger log = LoggerFactory.getLogger(LiveSessionService.class);

    private final LiveSessionRepository liveSessionRepository;
    private final SessionRecordingRepository sessionRecordingRepository;
    private final CourseRepository courseRepository;
    private final SectionRepository sectionRepository;
    private final EnrollmentRepository enrollmentRepository;
    private final com.onetutor.media.repository.MediaAssetRepository mediaAssetRepository;
    private final ZoomMeetingService zoomMeetingService;
    private final AuditService auditService;
    private final com.onetutor.batches.repository.BatchRepository batchRepository;
    private final com.onetutor.notifications.service.NotificationService notificationService;
    private final com.onetutor.subtitles.service.SubtitleService subtitleService;
    private final SessionRecordingRatingRepository sessionRecordingRatingRepository;
    private final LiveSessionAttendanceRepository liveSessionAttendanceRepository;
    private final UserRepository userRepository;
    private final com.onetutor.batches.service.TrainerScopeService trainerScopeService;
    private final com.onetutor.assessments.repository.AssessmentAttemptRepository assessmentAttemptRepository;

    // Field-injected (rather than added to the constructors above) to avoid touching the
    // several telescoping legacy constructors already in this class.
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.onetutor.media.service.CloudinaryService cloudinaryService;

    @org.springframework.beans.factory.annotation.Autowired
    public LiveSessionService(LiveSessionRepository liveSessionRepository,
                              SessionRecordingRepository sessionRecordingRepository,
                              CourseRepository courseRepository,
                              SectionRepository sectionRepository,
                              EnrollmentRepository enrollmentRepository,
                              com.onetutor.media.repository.MediaAssetRepository mediaAssetRepository,
                              ZoomMeetingService zoomMeetingService,
                              AuditService auditService,
                              com.onetutor.batches.repository.BatchRepository batchRepository,
                              com.onetutor.notifications.service.NotificationService notificationService,
                              @org.springframework.context.annotation.Lazy com.onetutor.subtitles.service.SubtitleService subtitleService,
                              SessionRecordingRatingRepository sessionRecordingRatingRepository,
                              LiveSessionAttendanceRepository liveSessionAttendanceRepository,
                              UserRepository userRepository,
                              com.onetutor.batches.service.TrainerScopeService trainerScopeService,
                              com.onetutor.assessments.repository.AssessmentAttemptRepository assessmentAttemptRepository) {
        this.liveSessionRepository = liveSessionRepository;
        this.sessionRecordingRepository = sessionRecordingRepository;
        this.courseRepository = courseRepository;
        this.sectionRepository = sectionRepository;
        this.enrollmentRepository = enrollmentRepository;
        this.mediaAssetRepository = mediaAssetRepository;
        this.zoomMeetingService = zoomMeetingService;
        this.auditService = auditService;
        this.batchRepository = batchRepository;
        this.notificationService = notificationService;
        this.subtitleService = subtitleService;
        this.sessionRecordingRatingRepository = sessionRecordingRatingRepository;
        this.liveSessionAttendanceRepository = liveSessionAttendanceRepository;
        this.userRepository = userRepository;
        this.trainerScopeService = trainerScopeService;
        this.assessmentAttemptRepository = assessmentAttemptRepository;
    }

    public LiveSessionService(LiveSessionRepository liveSessionRepository,
                              SessionRecordingRepository sessionRecordingRepository,
                              CourseRepository courseRepository,
                              SectionRepository sectionRepository,
                              EnrollmentRepository enrollmentRepository,
                              com.onetutor.media.repository.MediaAssetRepository mediaAssetRepository,
                              ZoomMeetingService zoomMeetingService,
                              AuditService auditService,
                              com.onetutor.batches.repository.BatchRepository batchRepository,
                              com.onetutor.notifications.service.NotificationService notificationService,
                              @org.springframework.context.annotation.Lazy com.onetutor.subtitles.service.SubtitleService subtitleService,
                              SessionRecordingRatingRepository sessionRecordingRatingRepository,
                              LiveSessionAttendanceRepository liveSessionAttendanceRepository,
                              UserRepository userRepository,
                              com.onetutor.batches.service.TrainerScopeService trainerScopeService) {
        this(liveSessionRepository, sessionRecordingRepository, courseRepository, sectionRepository,
                enrollmentRepository, mediaAssetRepository, zoomMeetingService, auditService, batchRepository,
                notificationService, subtitleService, sessionRecordingRatingRepository,
                liveSessionAttendanceRepository, userRepository, trainerScopeService, null);
    }

    public LiveSessionService(LiveSessionRepository liveSessionRepository,
                              SessionRecordingRepository sessionRecordingRepository,
                              CourseRepository courseRepository,
                              SectionRepository sectionRepository,
                              EnrollmentRepository enrollmentRepository,
                              com.onetutor.media.repository.MediaAssetRepository mediaAssetRepository,
                              ZoomMeetingService zoomMeetingService,
                              AuditService auditService,
                              com.onetutor.batches.repository.BatchRepository batchRepository,
                              com.onetutor.notifications.service.NotificationService notificationService,
                              com.onetutor.subtitles.service.SubtitleService subtitleService) {
        this(liveSessionRepository, sessionRecordingRepository, courseRepository, sectionRepository,
                enrollmentRepository, mediaAssetRepository, zoomMeetingService, auditService, batchRepository,
                notificationService, subtitleService, null, null, null,
                new com.onetutor.batches.service.TrainerScopeService(batchRepository));
    }

    public LiveSessionService(LiveSessionRepository liveSessionRepository,
                              SessionRecordingRepository sessionRecordingRepository,
                              CourseRepository courseRepository,
                              SectionRepository sectionRepository,
                              EnrollmentRepository enrollmentRepository,
                              com.onetutor.media.repository.MediaAssetRepository mediaAssetRepository,
                              ZoomMeetingService zoomMeetingService,
                              AuditService auditService,
                              com.onetutor.batches.repository.BatchRepository batchRepository,
                              com.onetutor.notifications.service.NotificationService notificationService) {
        this(liveSessionRepository, sessionRecordingRepository, courseRepository, sectionRepository,
                enrollmentRepository, mediaAssetRepository, zoomMeetingService, auditService, batchRepository,
                notificationService, null, null, null, null,
                new com.onetutor.batches.service.TrainerScopeService(batchRepository));
    }

    /** Active students who should see/receive notifications for this session, covering all 3 targeting modes. */
    private List<User> studentsForSession(LiveSession session) {
        if (session.getBatch() != null) {
            return enrollmentRepository.findActiveStudentsByBatchId(session.getBatch().getId());
        }
        if (!session.getRestrictedBatchIds().isEmpty()) {
            return enrollmentRepository.findActiveStudentsByBatchIdIn(session.getRestrictedBatchIds());
        }
        return enrollmentRepository.findActiveStudentsByCourseId(session.getCourse().getId());
    }

    /**
     * Whether a student in the given batch can see/join this session, covering all 3 targeting
     * modes: a single batch, a trainer-restricted set of batches ("All Batches" for that trainer),
     * or a literal course-wide session (no batch, no restriction).
     */
    private boolean batchMatchesSession(LiveSession session, Long studentBatchId) {
        return session.isOpenToBatch(studentBatchId);
    }

    /** Trainer ownership check covering single-batch, trainer-restricted, and course-wide sessions. */
    private boolean isStaffRole(User actor) {
        if (actor == null) return false;
        return actor.getRole() == UserRole.admin
                || actor.getRole() == UserRole.super_admin
                || actor.getRole() == UserRole.content_creator
                || actor.getRole() == UserRole.readonly_admin
                || trainerScopeService.isTrainer(actor);
    }

    private void assertOwnsSession(User actor, LiveSession session) {
        if (!trainerScopeService.isTrainer(actor)) {
            return;
        }
        if (session.getBatch() != null) {
            trainerScopeService.assertOwnsBatch(actor, session.getBatch());
            return;
        }
        if (!session.getRestrictedBatchIds().isEmpty()
                && trainerScopeService.ownedBatchIds(actor.getId()).containsAll(session.getRestrictedBatchIds())) {
            return;
        }
        throw new ForbiddenException("NOT_YOUR_BATCH", "You are not allocated to this batch");
    }

    @Transactional
    public LiveSessionResponse create(CreateLiveSessionRequest req, User actor) {
        Course course = courseRepository.findById(req.courseId())
                .orElseThrow(() -> new NotFoundException("COURSE_NOT_FOUND", "Course not found"));

        LiveSession session = new LiveSession();
        session.setCourse(course);
        if (req.batchId() != null) {
            com.onetutor.batches.entity.Batch batch = batchRepository.findById(req.batchId())
                    .orElseThrow(() -> new NotFoundException("BATCH_NOT_FOUND", "Batch not found with ID: " + req.batchId()));
            if (!batch.getCourse().getId().equals(course.getId())) {
                throw new BadRequestException("INVALID_BATCH_COURSE", "Selected batch does not belong to the course");
            }
            trainerScopeService.assertOwnsBatch(actor, batch);
            session.setBatch(batch);
        } else if (trainerScopeService.isTrainer(actor)) {
            // "All Batches" selected by a trainer: restrict to the trainer's own allocated
            // batches for this course, never to every batch system-wide (other trainers' too).
            Set<Long> ownedBatchIdsForCourse = trainerScopeService.ownedBatchIdsForCourse(actor.getId(), course.getId());
            if (ownedBatchIdsForCourse.isEmpty()) {
                throw new BadRequestException("BATCH_REQUIRED", "You are not allocated to any batch in this course");
            }
            session.setRestrictedBatchIds(ownedBatchIdsForCourse);
        }
        if (req.sectionId() != null) {
            var section = sectionRepository.findById(req.sectionId())
                    .orElseThrow(() -> new NotFoundException("SECTION_NOT_FOUND", "Section not found"));
            session.setSection(section);
        }
        if (req.scheduledAt() != null && req.scheduledAt().isBefore(Instant.now())) {
            throw new BadRequestException("INVALID_SCHEDULE_TIME", "Session start time must be in the future");
        }
        if (req.scheduledAt() != null && req.endTime() != null && !req.endTime().isAfter(req.scheduledAt())) {
            throw new BadRequestException("INVALID_SESSION_TIMES", "Session end time must be after start time");
        }
        session.setTitle(req.title().trim());
        String cleanDesc = LiveSessionResponse.stripRecordingComment(req.description());
        session.setDescription(cleanDesc);
        String extractedMeta = LiveSessionResponse.extractRecordingComment(req.description());
        if (req.recordingMetadata() != null && !req.recordingMetadata().isBlank()) {
            session.setRecordingMetadata(req.recordingMetadata());
        } else if (extractedMeta != null) {
            session.setRecordingMetadata(extractedMeta);
        }
        session.setScheduledAt(req.scheduledAt());
        session.setEndTime(req.endTime());
        session.setStatus(LiveSessionStatus.upcoming);

        // A manually-supplied link (pasted Zoom link, Google Meet, etc.) always wins: skip
        // auto-creating a Zoom meeting entirely so the manual link isn't shadowed by it.
        boolean manualLink = req.meetingUrl() != null && !req.meetingUrl().isBlank();
        if (manualLink) {
            session.setMeetingUrl(req.meetingUrl().trim());
        }

        liveSessionRepository.save(session);

        // Auto-create the backing Zoom meeting, unless a manual link was given. Best-effort: if
        // Zoom isn't configured yet (e.g. during initial rollout) we still let the session get
        // created so course management isn't blocked — getJoinInfo/adminList fall back gracefully
        // when no ZoomMeeting exists.
        try {
            if (!manualLink) {
                zoomMeetingService.createForSession(session);
            }
        } catch (Exception e) {
            log.warn("[LiveSessionService] Failed to auto-create Zoom meeting for session #{}: {}", session.getId(), e.getMessage());
        }

        auditService.log(actor, "CREATE_LIVE_SESSION", "LiveSession", session.getId(),
                "Scheduled live session: " + session.getTitle() + " for course " + course.getName() +
                (session.getBatch() != null ? " (" + session.getBatch().getName() + ")" : ""));

        // Notify enrolled students of upcoming live session
        try {
            List<User> students = studentsForSession(session);
            if (students != null && !students.isEmpty()) {
                String title = "Upcoming Live Class: " + session.getTitle();
                String body = "A new live class for '" + course.getName() + "' is scheduled. Check your live schedule!";
                String linkUrl = "/student/live-classes";
                notificationService.notifyUsers(students, title, body,
                        com.onetutor.notifications.entity.NotificationType.LIVE_CLASS,
                        course.getThumbnail(), linkUrl);
            }
        } catch (Exception e) {
            // Log and ignore to prevent failing live session creation
        }

        return LiveSessionResponse.from(session, zoomMeetingService.getJoinUrlForSession(session));
    }

    @Transactional
    public LiveSessionResponse update(Long id, UpdateLiveSessionRequest req, User actor) {
        LiveSession session = liveSessionRepository.findById(id)
                .orElseThrow(() -> new NotFoundException("SESSION_NOT_FOUND", "Live session not found"));
        assertOwnsSession(actor, session);

        LiveSessionStatus oldStatus = session.getStatus();

        if (req.courseId() != null) {
            Course course = courseRepository.findById(req.courseId())
                    .orElseThrow(() -> new NotFoundException("COURSE_NOT_FOUND", "Course not found"));
            session.setCourse(course);
        }
        if (req.batchId() != null) {
            com.onetutor.batches.entity.Batch batch = batchRepository.findById(req.batchId())
                    .orElseThrow(() -> new NotFoundException("BATCH_NOT_FOUND", "Batch not found with ID: " + req.batchId()));
            if (!batch.getCourse().getId().equals(session.getCourse().getId())) {
                throw new BadRequestException("INVALID_BATCH_COURSE", "Selected batch does not belong to the session course");
            }
            trainerScopeService.assertOwnsBatch(actor, batch);
            session.setBatch(batch);
        } else {
            // Leave an existing "All Batches" (restricted-to-trainer's-batches) session as is;
            // only block trainers from clearing a genuine single-batch assignment down to none.
            if (trainerScopeService.isTrainer(actor) && session.getRestrictedBatchIds().isEmpty()) {
                throw new BadRequestException("BATCH_REQUIRED", "Tutors cannot remove a session's batch assignment");
            }
            session.setBatch(null);
        }
        boolean scheduleChanged = req.scheduledAt() != null && !req.scheduledAt().equals(session.getScheduledAt());
        Instant effectiveStart = req.scheduledAt() != null ? req.scheduledAt() : session.getScheduledAt();
        Instant effectiveEnd = req.endTime() != null ? req.endTime() : session.getEndTime();
        if (scheduleChanged && req.scheduledAt().isBefore(Instant.now())
                && session.getStatus() != LiveSessionStatus.completed
                && session.getStatus() != LiveSessionStatus.cancelled) {
            throw new BadRequestException("INVALID_SCHEDULE_TIME", "Rescheduled start time must be in the future");
        }
        if (effectiveStart != null && effectiveEnd != null && !effectiveEnd.isAfter(effectiveStart)) {
            throw new BadRequestException("INVALID_SESSION_TIMES", "Session end time must be after start time");
        }
        if (req.title() != null && !req.title().isBlank()) session.setTitle(req.title().trim());
        if (req.description() != null) {
            session.setDescription(LiveSessionResponse.stripRecordingComment(req.description()));
            String legacyMeta = LiveSessionResponse.extractRecordingComment(req.description());
            if ((req.recordingMetadata() == null || req.recordingMetadata().isBlank()) && legacyMeta != null) {
                session.setRecordingMetadata(legacyMeta);
            }
        }
        if (req.recordingMetadata() != null) {
            session.setRecordingMetadata(req.recordingMetadata());
        }
        if (req.scheduledAt() != null) session.setScheduledAt(req.scheduledAt());
        if (req.endTime() != null) {
            scheduleChanged = scheduleChanged || !req.endTime().equals(session.getEndTime());
            session.setEndTime(req.endTime());
        }

        if (req.status() != null && !req.status().isBlank()) {
            try {
                session.setStatus(LiveSessionStatus.valueOf(req.status().toLowerCase()));
            } catch (IllegalArgumentException e) {
                throw new BadRequestException("INVALID_STATUS", "Invalid live session status: " + req.status());
            }
        }

        // A manually-supplied link always wins: switch the session to manual mode and drop any
        // auto-created Zoom meeting so it doesn't keep shadowing the manual link (getJoinUrlForSession
        // prefers the ZoomMeeting's join URL over session.meetingUrl whenever one exists).
        boolean switchedToManualLink = req.meetingUrl() != null && !req.meetingUrl().isBlank();
        if (switchedToManualLink) {
            session.setMeetingUrl(req.meetingUrl().trim());
            zoomMeetingService.findBySession(session).ifPresent(zoomMeetingService::deleteForSession);
        }

        // If scheduled time is in the future, it must be 'upcoming' unless explicitly cancelled or completed
        if (session.getScheduledAt() != null && session.getScheduledAt().isAfter(Instant.now())) {
            if (session.getStatus() == LiveSessionStatus.live) {
                session.setStatus(LiveSessionStatus.upcoming);
            }
        }

        liveSessionRepository.save(session);
        auditService.log(actor, "UPDATE_LIVE_SESSION", "LiveSession", session.getId(),
                "Updated live session: " + session.getTitle());

        if (scheduleChanged && !switchedToManualLink) {
            try {
                zoomMeetingService.syncForSessionUpdate(session, zoomMeetingService.findBySession(session).orElse(null));
            } catch (Exception e) {
                log.warn("[LiveSessionService] Failed to sync Zoom meeting for session #{}: {}", session.getId(), e.getMessage());
            }
        }

        // Notify enrolled students when class starts live
        if (session.getStatus() == LiveSessionStatus.live && oldStatus != LiveSessionStatus.live) {
            try {
                List<User> students = studentsForSession(session);
                if (students != null && !students.isEmpty()) {
                    String title = "Live Class Started: " + session.getTitle();
                    String body = "The live class for '" + session.getCourse().getName() + "' is now live! Join the classroom now.";
                    String linkUrl = "/student/live-classroom/" + session.getId();
                    String coverImage = session.getCourse() != null ? session.getCourse().getThumbnail() : null;
                    notificationService.notifyUsers(students, title, body,
                            com.onetutor.notifications.entity.NotificationType.LIVE_CLASS, coverImage, linkUrl);
                }
            } catch (Exception e) {
                // ignore
            }
        }

        return LiveSessionResponse.from(session, zoomMeetingService.getJoinUrlForSession(session));
    }

    @Transactional
    public LiveSessionResponse cancel(Long id, User actor) {
        LiveSession session = liveSessionRepository.findById(id)
                .orElseThrow(() -> new NotFoundException("SESSION_NOT_FOUND", "Live session not found"));
        assertOwnsSession(actor, session);

        try {
            zoomMeetingService.findBySession(session).ifPresent(zoomMeetingService::deleteForSession);
        } catch (Exception e) {
            log.warn("[LiveSessionService] Failed to delete Zoom meeting for cancelled session #{}: {}", session.getId(), e.getMessage());
        }

        session.setStatus(LiveSessionStatus.cancelled);
        liveSessionRepository.save(session);
        auditService.log(actor, "CANCEL_LIVE_SESSION", "LiveSession", session.getId(),
                "Cancelled live session: " + session.getTitle());

        return LiveSessionResponse.from(session, zoomMeetingService.getJoinUrlForSession(session));
    }

    /**
     * Queues async subtitle generation for a recording only after the enclosing transaction
     * commits. Firing the @Async call directly from within attachRecording/updateRecording's
     * own @Transactional method races the background thread (on its own DB connection) against
     * the not-yet-committed insert/update, so it finds no row, logs a warning and silently gives
     * up — leaving the recording with no subtitle at all, with no retry and no sign to the admin.
     */
    private void scheduleSubtitleGeneration(Long recordingId) {
        if (subtitleService == null) {
            return;
        }
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    try {
                        subtitleService.processSessionRecordingSubtitlesAsync(recordingId);
                    } catch (Exception e) {
                        log.warn("[LiveSessionService] Failed to auto-trigger subtitles for recording #{}: {}", recordingId, e.getMessage());
                    }
                }
            });
        } else {
            try {
                subtitleService.processSessionRecordingSubtitlesAsync(recordingId);
            } catch (Exception e) {
                log.warn("[LiveSessionService] Failed to auto-trigger subtitles for recording #{}: {}", recordingId, e.getMessage());
            }
        }
    }

    @Transactional
    public SessionRecordingResponse attachRecording(Long id, AttachRecordingRequest req, User actor) {
        LiveSession session = liveSessionRepository.findById(id)
                .orElseThrow(() -> new NotFoundException("SESSION_NOT_FOUND", "Live session not found"));
        assertOwnsSession(actor, session);

        SessionRecording recording = new SessionRecording();
        recording.setSession(session);
        recording.setUploadedBy(actor);
        boolean requiresSuperAdminApproval = actor != null && actor.getRole() != UserRole.super_admin;
        if (requiresSuperAdminApproval) {
            recording.setStatus("PENDING_APPROVAL");
        } else {
            recording.setStatus("PUBLISHED");
        }

        String effectiveUrl = req.url() != null ? req.url().trim() : null;
        if (req.mediaAssetId() != null) {
            com.onetutor.media.entity.MediaAsset asset = mediaAssetRepository.findById(req.mediaAssetId())
                    .orElseThrow(() -> new NotFoundException("MEDIA_NOT_FOUND", "Media asset not found"));
            recording.setMediaAsset(asset);
            if (asset.getCloudinaryPublicId() != null && !asset.getCloudinaryPublicId().isBlank()) {
                recording.setCloudinaryPublicId(asset.getCloudinaryPublicId());
                recording.setCloudinaryFormat(asset.getCloudinaryFormat());
                recording.setAccessMode(asset.getAccessMode() != null ? asset.getAccessMode() : "authenticated");
                effectiveUrl = "cloudinary://" + recording.getAccessMode() + "/" + asset.getCloudinaryPublicId();
            } else if (asset.getStoragePath() != null && !asset.getStoragePath().isBlank()) {
                effectiveUrl = asset.getStoragePath();
            } else if (effectiveUrl == null || effectiveUrl.isBlank()) {
                effectiveUrl = "/api/v1/media/files/" + asset.getId();
            }
        }
        effectiveUrl = resolveCloudinaryUrl(effectiveUrl);
        if (req.cloudinaryPublicId() != null && !req.cloudinaryPublicId().isBlank()) {
            String pubId = req.cloudinaryPublicId().trim();
            recording.setCloudinaryPublicId(pubId);
            recording.setCloudinaryFormat(req.cloudinaryFormat() != null ? req.cloudinaryFormat().trim() : null);
            recording.setAccessMode("authenticated");
            effectiveUrl = "cloudinary://authenticated/" + pubId;
        } else if (effectiveUrl != null && effectiveUrl.contains("cloudinary.com/") && cloudinaryService != null) {
            var parsed = cloudinaryService.parseCloudinaryUrl(effectiveUrl);
            if (parsed != null && parsed.get("public_id") != null && !parsed.get("public_id").isBlank()) {
                String pubId = parsed.get("public_id");
                String deliveryType = parsed.getOrDefault("delivery_type", "upload");
                if ("upload".equalsIgnoreCase(deliveryType) && cloudinaryService.migrateVideoToAuthenticated(pubId)) {
                    deliveryType = "authenticated";
                }
                recording.setCloudinaryPublicId(pubId);
                recording.setCloudinaryFormat(parsed.get("format"));
                recording.setAccessMode(deliveryType);
                effectiveUrl = "cloudinary://" + deliveryType + "/" + pubId;
            }
        }
        if (effectiveUrl == null || effectiveUrl.isBlank()) {
            throw new BadRequestException("INVALID_RECORDING", "Either url or mediaAssetId must be provided");
        }
        recording.setUrl(effectiveUrl);

        recording.setDuration(req.duration());
        sessionRecordingRepository.save(recording);

        if (session.getStatus() == LiveSessionStatus.live || session.getStatus() == LiveSessionStatus.upcoming) {
            session.setStatus(LiveSessionStatus.completed);
            liveSessionRepository.save(session);
        }

        // If uploaded by non-super_admin, notify Super Admins that a recording awaits verification & publish
        if (requiresSuperAdminApproval) {
            try {
                List<User> superAdmins = userRepository.findByRoleIn(List.of(UserRole.super_admin));
                String creatorName = actor.getName() != null ? actor.getName() : "Staff Member";
                String courseName = session.getCourse() != null ? session.getCourse().getName() : "Course";
                String title = "New Recording Pending Verification";
                String msg = creatorName + " uploaded a video recording for session '" + session.getTitle() + "' in '" + courseName + "'. Please review and publish.";
                notificationService.notifyUsers(superAdmins, title, msg, com.onetutor.notifications.entity.NotificationType.LIVE_CLASS, null, "/admin/live-sessions");
            } catch (Exception ex) {
                log.warn("[LiveSessionService] Failed to notify super admins of pending recording: {}", ex.getMessage());
            }
        }

        // Automatically trigger English subtitle generation for this recording
        scheduleSubtitleGeneration(recording.getId());

        auditService.log(actor, "ATTACH_RECORDING", "LiveSession", session.getId(),
                "Attached recording to live session: " + session.getTitle());

        return SessionRecordingResponse.from(recording, resolvePlaybackUrl(recording), null, 0, null, null);
    }

    @Transactional
    public SessionRecordingResponse updateRecording(Long sessionId, Long recordingId, AttachRecordingRequest req, User actor) {
        LiveSession session = liveSessionRepository.findById(sessionId)
                .orElseThrow(() -> new NotFoundException("SESSION_NOT_FOUND", "Live session not found"));
        assertOwnsSession(actor, session);
        SessionRecording recording = sessionRecordingRepository.findById(recordingId)
                .orElseThrow(() -> new NotFoundException("RECORDING_NOT_FOUND", "Recording not found"));
        if (!recording.getSession().getId().equals(session.getId())) {
            throw new BadRequestException("INVALID_RECORDING", "Recording does not belong to this session");
        }

        boolean urlChanged = false;
        String effectiveUrl = req.url() != null && !req.url().isBlank() ? req.url().trim() : null;
        if (effectiveUrl != null && effectiveUrl.startsWith("secure-video://recording/")) {
            effectiveUrl = recording.getUrl();
        }
        boolean matchedAssetFromRequest = false;
        if (req.mediaAssetId() != null) {
            com.onetutor.media.entity.MediaAsset asset = mediaAssetRepository.findById(req.mediaAssetId())
                    .orElseThrow(() -> new NotFoundException("MEDIA_NOT_FOUND", "Media asset not found"));
            recording.setMediaAsset(asset);
            if (asset.getCloudinaryPublicId() != null && !asset.getCloudinaryPublicId().isBlank()) {
                recording.setCloudinaryPublicId(asset.getCloudinaryPublicId());
                recording.setCloudinaryFormat(asset.getCloudinaryFormat());
                recording.setAccessMode(asset.getAccessMode() != null ? asset.getAccessMode() : "authenticated");
                effectiveUrl = "cloudinary://" + recording.getAccessMode() + "/" + asset.getCloudinaryPublicId();
                matchedAssetFromRequest = true;
            } else if (asset.getStoragePath() != null && !asset.getStoragePath().isBlank()) {
                effectiveUrl = asset.getStoragePath();
            } else if (effectiveUrl == null || effectiveUrl.isBlank()) {
                effectiveUrl = "/api/v1/media/files/" + asset.getId();
            }
        }
        effectiveUrl = resolveCloudinaryUrl(effectiveUrl);
        if (req.cloudinaryPublicId() != null && !req.cloudinaryPublicId().isBlank()) {
            String pubId = req.cloudinaryPublicId().trim();
            recording.setCloudinaryPublicId(pubId);
            recording.setCloudinaryFormat(req.cloudinaryFormat() != null ? req.cloudinaryFormat().trim() : null);
            recording.setAccessMode("authenticated");
            effectiveUrl = "cloudinary://authenticated/" + pubId;
        } else if (effectiveUrl != null && effectiveUrl.contains("cloudinary.com/") && cloudinaryService != null) {
            var parsed = cloudinaryService.parseCloudinaryUrl(effectiveUrl);
            if (parsed != null && parsed.get("public_id") != null && !parsed.get("public_id").isBlank()) {
                String pubId = parsed.get("public_id");
                String deliveryType = parsed.getOrDefault("delivery_type", "upload");
                if ("upload".equalsIgnoreCase(deliveryType) && cloudinaryService.migrateVideoToAuthenticated(pubId)) {
                    deliveryType = "authenticated";
                }
                recording.setCloudinaryPublicId(pubId);
                recording.setCloudinaryFormat(parsed.get("format"));
                recording.setAccessMode(deliveryType);
                effectiveUrl = "cloudinary://" + deliveryType + "/" + pubId;
            }
        }
        if (effectiveUrl != null && !effectiveUrl.isBlank() && !effectiveUrl.equals(recording.getUrl())) {
            recording.setUrl(effectiveUrl);
            urlChanged = true;
        }
        if (urlChanged && !matchedAssetFromRequest && (req.cloudinaryPublicId() == null || req.cloudinaryPublicId().isBlank())
                && (effectiveUrl == null || !effectiveUrl.startsWith("cloudinary://"))) {
            // Replaced with a plain external URL/media asset instead of Cloudinary video
            recording.setCloudinaryPublicId(null);
            recording.setCloudinaryFormat(null);
            recording.setAccessMode("public");
        }

        if (req.duration() != null) {
            recording.setDuration(req.duration());
        }

        boolean requiresApprovalUpdate = actor != null && actor.getRole() != UserRole.super_admin;
        if (requiresApprovalUpdate) {
            recording.setStatus("PENDING_APPROVAL");
            recording.setUploadedBy(actor);
        }

        sessionRecordingRepository.save(recording);

        if (requiresApprovalUpdate) {
            try {
                List<User> superAdmins = userRepository.findByRoleIn(List.of(UserRole.super_admin));
                String creatorName = actor.getName() != null ? actor.getName() : "Staff Member";
                String courseName = session.getCourse() != null ? session.getCourse().getName() : "Course";
                String title = "Recording Update Pending Verification";
                String msg = creatorName + " updated a recording for session '" + session.getTitle() + "' in '" + courseName + "'. Please review and publish.";
                notificationService.notifyUsers(superAdmins, title, msg, com.onetutor.notifications.entity.NotificationType.LIVE_CLASS, null, "/admin/live-sessions");
            } catch (Exception ex) {
                log.warn("[LiveSessionService] Failed to notify super admins of updated recording: {}", ex.getMessage());
            }
        }

        if (urlChanged) {
            scheduleSubtitleGeneration(recording.getId());
        }

        auditService.log(actor, "UPDATE_RECORDING", "LiveSession", session.getId(),
                "Updated recording on live session: " + session.getTitle());

        return SessionRecordingResponse.from(recording, resolvePlaybackUrl(recording), null, 0, null, null);
    }

    @Transactional
    public SessionRecordingResponse generateRecordingSubtitles(Long sessionId, Long recordingId, User actor) {
        SessionRecording recording = sessionRecordingRepository.findById(recordingId)
                .orElseThrow(() -> new NotFoundException("RECORDING_NOT_FOUND", "Recording not found"));
        if (recording.getSession() != null) {
            assertOwnsSession(actor, recording.getSession());
        } else {
            trainerScopeService.assertOwnsBatch(actor, null);
        }
        if (subtitleService != null) {
            subtitleService.triggerSessionRecordingSubtitles(recording.getId());
        }
        return SessionRecordingResponse.from(recording, resolvePlaybackUrl(recording), null, 0, null, null);
    }

    @Transactional
    public void deleteRecording(Long sessionId, Long recordingId, User actor) {
        LiveSession session = liveSessionRepository.findById(sessionId)
                .orElseThrow(() -> new NotFoundException("SESSION_NOT_FOUND", "Live session not found"));
        assertOwnsSession(actor, session);
        SessionRecording recording = sessionRecordingRepository.findById(recordingId)
                .orElseThrow(() -> new NotFoundException("RECORDING_NOT_FOUND", "Recording not found"));
        if (!recording.getSession().getId().equals(session.getId())) {
            throw new BadRequestException("INVALID_RECORDING", "Recording does not belong to this session");
        }
        sessionRecordingRepository.delete(recording);
        auditService.log(actor, "DELETE_RECORDING", "LiveSession", session.getId(),
                "Deleted recording from live session: " + session.getTitle());
    }

    @Transactional
    public LiveSessionResponse complete(Long id, User actor) {
        LiveSession session = liveSessionRepository.findById(id)
                .orElseThrow(() -> new NotFoundException("SESSION_NOT_FOUND", "Live session not found"));
        assertOwnsSession(actor, session);

        if (session.getStatus() == LiveSessionStatus.cancelled) {
            throw new BadRequestException("SESSION_CANCELLED", "Cannot complete a cancelled session");
        }
        if (session.getStatus() == LiveSessionStatus.completed) {
            // Already completed — return existing session idempotently
            return LiveSessionResponse.from(session, zoomMeetingService.getJoinUrlForSession(session));
        }

        session.setStatus(LiveSessionStatus.completed);
        liveSessionRepository.save(session);
        auditService.log(actor, "COMPLETE_LIVE_SESSION", "LiveSession", session.getId(),
                "Manually completed live session: " + session.getTitle());

        return LiveSessionResponse.from(session, zoomMeetingService.getJoinUrlForSession(session));
    }

    /** Returns the start of today (midnight) for use in auto-complete threshold. */
    public Instant startOfToday() {
        return LocalDate.now(ZoneId.systemDefault()).atStartOfDay(ZoneId.systemDefault()).toInstant();
    }

    @Transactional
    public long getUpcomingAndLiveCount() {
        Instant now = Instant.now();
        Instant startOfToday = startOfToday();
        try {
            liveSessionRepository.markCompletedSessions(now, startOfToday);
            liveSessionRepository.revertFutureLiveSessions(now);
            liveSessionRepository.markLiveSessions(now);
        } catch (Exception ignored) {}
        return liveSessionRepository.countUpcomingAndLive(now, startOfToday);
    }

    @Transactional
    public PageResponse<LiveSessionResponse> adminList(Long courseId, String statusStr, Pageable pageable) {
        return adminList(courseId, null, statusStr, pageable);
    }

    @Transactional
    public PageResponse<LiveSessionResponse> adminList(Long courseId, Long batchId, String statusStr, Pageable pageable) {
        return adminList(courseId, batchId, statusStr, pageable, null);
    }

    @Transactional
    public PageResponse<LiveSessionResponse> adminList(Long courseId, Long batchId, String statusStr, Pageable pageable, User actor) {
        try {
            Instant now = Instant.now();
            liveSessionRepository.markCompletedSessions(now, startOfToday());
            liveSessionRepository.revertFutureLiveSessions(now);
            liveSessionRepository.markLiveSessions(now);
        } catch (Exception ignored) {}

        LiveSessionStatus status = null;
        if (statusStr != null && !statusStr.isBlank() && !statusStr.equalsIgnoreCase("ALL")) {
            try {
                status = LiveSessionStatus.valueOf(statusStr.toLowerCase());
            } catch (IllegalArgumentException ignored) {}
        }

        Page<LiveSession> page;
        if (trainerScopeService.isTrainer(actor)) {
            Set<Long> ownedBatchIds = trainerScopeService.ownedBatchIds(actor.getId());
            if (batchId != null) {
                if (!ownedBatchIds.contains(batchId)) {
                    throw new ForbiddenException("NOT_YOUR_BATCH", "You are not allocated to this batch");
                }
                page = liveSessionRepository.filterSessions(courseId, batchId, status, pageable);
            } else if (ownedBatchIds.isEmpty()) {
                page = Page.empty(pageable);
            } else {
                page = liveSessionRepository.filterSessionsByBatchIds(courseId, ownedBatchIds, status, pageable);
            }
        } else {
            page = liveSessionRepository.filterSessions(courseId, batchId, status, pageable);
        }
        return PageResponse.from(page.map(s -> toSessionResponseWithRatings(s, zoomMeetingService.getJoinUrlForSession(s), true, null, true)));
    }

    @Transactional
    public List<LiveSessionResponse> listStudentUpcomingSessions(User student) {
        try {
            Instant now = Instant.now();
            liveSessionRepository.markCompletedSessions(now, startOfToday());
            liveSessionRepository.revertFutureLiveSessions(now);
            liveSessionRepository.markLiveSessions(now);
        } catch (Exception ignored) {}

        java.util.Set<Long> enrolledCourseIds = new java.util.HashSet<>();
        java.util.Map<Long, Long> studentCourseBatchMap = new java.util.HashMap<>();

        if (student != null) {
            List<Enrollment> enrollments = enrollmentRepository.findAllByStudentIdAndStatusWithCourse(student.getId(), EnrollmentStatus.active);
            for (Enrollment e : enrollments) {
                enrolledCourseIds.add(e.getCourse().getId());
                if (e.getBatch() != null) {
                    studentCourseBatchMap.put(e.getCourse().getId(), e.getBatch().getId());
                }
            }
        }

        List<LiveSession> sessions = liveSessionRepository.findAllForStudent();
        return sessions.stream()
                .filter(s -> {
                    boolean courseEnrolled = enrolledCourseIds.contains(s.getCourse().getId());
                    boolean isScoped = s.isScoped();
                    if (isScoped) {
                        // Live class is scheduled for a specific batch, or a trainer's own set of
                        // batches ("All Batches" for that trainer): only matching students see it.
                        // "if i select certain batch the live class only for that batch other batch can't recieve that live class details in their webspage"
                        if (!courseEnrolled) {
                            return false;
                        }
                        Long studentBatchId = studentCourseBatchMap.get(s.getCourse().getId());
                        return batchMatchesSession(s, studentBatchId);
                    } else {
                        // Live class is scheduled for Course only (no batch selected):
                        // "if i select course only then it will be for all batch"
                        // All students enrolled in any batch of this course receive it.
                        return true;
                    }
                })
                .map(s -> {
                    boolean courseEnrolled = enrolledCourseIds.contains(s.getCourse().getId());
                    boolean isScoped = s.isScoped();
                    boolean canJoin = isScoped || courseEnrolled;
                    return toSessionResponseWithRatings(
                            s,
                            zoomMeetingService.getJoinUrlForSession(s),
                            canJoin,
                            student
                    );
                })
                .toList();
    }

    public LiveSessionResponse toSessionResponseWithRatings(LiveSession s, String joinUrl, Boolean enrolled, User student) {
        return toSessionResponseWithRatings(s, joinUrl, enrolled, student, false);
    }

    /**
     * Resolves an internal secure-video descriptor for a recording instead of exposing a
     * permanent/raw storage URL in API payloads. Only a recognized external video platform
     * link (YouTube/Vimeo, hosted and access-controlled by that platform, not by us) is ever
     * allowed to pass through as-is; anything else — Cloudinary, a MediaAsset, or any other
     * raw stored URL (e.g. pasted directly by an admin without going through Cloudinary) —
     * must always go through the signed, session-bound secure-video pipeline. Defaulting to
     * "secure unless recognized as external" (rather than the reverse) closes the gap where a
     * recording stored via a plain, non-Cloudinary URL used to leak straight to the client.
     */
    private String resolvePlaybackUrl(SessionRecording r) {
        if (r == null || r.getId() == null) {
            return null;
        }
        String raw = r.getUrl();
        if (raw != null) {
            String lower = raw.toLowerCase();
            if (lower.contains("youtube.com") || lower.contains("youtu.be") || lower.contains("vimeo.com")) {
                return null;
            }
        }
        return "secure-video://recording/" + r.getId();
    }

    public LiveSessionResponse toSessionResponseWithRatings(LiveSession s, String joinUrl, Boolean enrolled, User student, boolean includeAllRecordings) {
        List<SessionRecordingResponse> recordingsWithRatings = List.of();
        if (s.getRecordings() != null && !s.getRecordings().isEmpty()) {
            boolean isStaff = includeAllRecordings || (student != null && (student.getRole() == UserRole.admin || student.getRole() == UserRole.super_admin || student.getRole() == UserRole.content_creator || student.getRole() == UserRole.readonly_admin));

            boolean allowsRecordings = true;
            if (!isStaff && student != null) {
                allowsRecordings = enrollmentRepository.findByStudentIdAndCourseIdAndStatus(
                        student.getId(), s.getCourse().getId(), EnrollmentStatus.active
                ).map(e -> !"LIVE_ONLY".equals(e.getPlanType() != null ? e.getPlanType() : "FULL_ACCESS"))
                 .orElse(true);
            }

            recordingsWithRatings = (!isStaff && !allowsRecordings) ? List.of() : s.getRecordings().stream()
                    .filter(r -> isStaff || r.getStatus() == null || "PUBLISHED".equalsIgnoreCase(r.getStatus()))
                    .map(r -> {
                Double avg = null;
                long count = 0;
                Integer userRating = null;
                String userComment = null;
                if (sessionRecordingRatingRepository != null) {
                    try {
                        avg = sessionRecordingRatingRepository.getAverageRatingForRecording(r.getId());
                        if (avg != null) {
                            avg = Math.round(avg * 10.0) / 10.0;
                        }
                        count = sessionRecordingRatingRepository.countPublishedByRecordingId(r.getId());
                        if (student != null) {
                            var userRatingOpt = sessionRecordingRatingRepository.findByRecordingIdAndStudentId(r.getId(), student.getId());
                            if (userRatingOpt.isPresent()) {
                                userRating = userRatingOpt.get().getRating();
                                userComment = userRatingOpt.get().getComment();
                            }
                        }
                    } catch (Exception ignored) {}
                }
                return SessionRecordingResponse.from(r, resolvePlaybackUrl(r), avg, (int) count, userRating, userComment);
            }).toList();
        }

        String rawDesc = s.getDescription();
        String cleanDesc = LiveSessionResponse.stripRecordingComment(rawDesc);
        String metadata = s.getRecordingMetadata();
        if (metadata == null || metadata.isBlank()) {
            metadata = LiveSessionResponse.extractRecordingComment(rawDesc);
        }

        return new LiveSessionResponse(
                s.getId(),
                s.getCourse().getId(),
                s.getCourse().getName(),
                s.getBatch() != null ? s.getBatch().getId() : null,
                s.getBatch() != null ? s.getBatch().getName() : null,
                s.getBatch() != null ? s.getBatch().getCode() : null,
                s.getSection() != null ? s.getSection().getId() : null,
                s.getSection() != null ? s.getSection().getTitle() : null,
                s.getTitle(),
                cleanDesc,
                metadata,
                s.getScheduledAt(),
                s.getEndTime(),
                joinUrl != null ? joinUrl : s.getMeetingUrl(),
                s.getStatus().name(),
                recordingsWithRatings,
                s.getCreatedAt(),
                enrolled != null ? enrolled : false
        );
    }

    @Transactional
    public LiveSessionResponse getSession(Long id, User actor) {
        if (actor == null) {
            throw new UnauthorizedException("UNAUTHORIZED", "Authentication required");
        }
        try {
            Instant now = Instant.now();
            liveSessionRepository.markCompletedSessions(now, startOfToday());
            liveSessionRepository.revertFutureLiveSessions(now);
            liveSessionRepository.markLiveSessions(now);
        } catch (Exception ignored) {}

        LiveSession session = liveSessionRepository.findById(id)
                .orElseThrow(() -> new NotFoundException("SESSION_NOT_FOUND", "Live session not found"));

        boolean isStaff = isStaffRole(actor);
        boolean enrolled = isStaff || (session.getCourse() != null && enrollmentRepository.findByStudentIdAndCourseIdAndStatus(
                actor.getId(), session.getCourse().getId(), EnrollmentStatus.active).isPresent());
        if (!enrolled) {
            throw new ForbiddenException("ENROLLMENT_REQUIRED", "You must be enrolled in " + session.getCourse().getName() + " to view this live session.");
        }

        // Students must use /join-info to get a join link; this endpoint never hands out the
        // raw meeting URL/passcode, even to an enrolled student.
        String joinUrl = isStaff ? zoomMeetingService.getJoinUrlForSession(session) : null;
        LiveSessionResponse base = LiveSessionResponse.from(session, joinUrl, true);
        return isStaff ? base : new LiveSessionResponse(
                base.id(), base.courseId(), base.courseName(), base.batchId(), base.batchName(), base.batchCode(),
                base.sectionId(), base.sectionTitle(), base.title(), base.description(), base.recordingMetadata(),
                base.scheduledAt(), base.endTime(), null, base.status(), base.recordings(), base.createdAt(), base.enrolled()
        );
    }

    @Transactional
    public LiveClassroomJoinInfo getJoinInfo(Long sessionId, User actor) {
        if (actor == null) {
            throw new UnauthorizedException("UNAUTHORIZED", "Authentication required to join live classroom");
        }

        try {
            Instant now = Instant.now();
            liveSessionRepository.markCompletedSessions(now, startOfToday());
            liveSessionRepository.revertFutureLiveSessions(now);
            liveSessionRepository.markLiveSessions(now);
        } catch (Exception ignored) {}

        LiveSession session = liveSessionRepository.findById(sessionId)
                .orElseThrow(() -> new NotFoundException("SESSION_NOT_FOUND", "Live session not found"));

        boolean isAdmin = actor.getRole() == com.onetutor.users.entity.UserRole.admin || actor.getRole() == com.onetutor.users.entity.UserRole.super_admin;
        boolean isOwningTrainer = trainerScopeService.isTrainer(actor);
        if (isOwningTrainer) {
            // A trainer joining their own class is staff (gets the moderator Zoom start URL), not
            // a student — but must actually own this session, same as every other live-session action.
            assertOwnsSession(actor, session);
        }
        boolean isStaff = isAdmin || isOwningTrainer;

        if (!isStaff) {
            Enrollment enrollment = enrollmentRepository.findByStudentIdAndCourseIdAndStatus(
                    actor.getId(),
                    session.getCourse().getId(),
                    EnrollmentStatus.active
            ).orElseThrow(() -> new ForbiddenException("ENROLLMENT_REQUIRED",
                    "Access restricted. You must be actively enrolled in " + session.getCourse().getName() + " to join this live classroom."));

            String planType = enrollment.getPlanType() != null ? enrollment.getPlanType() : "FULL_ACCESS";
            if ("RECORDED_ONLY".equals(planType)) {
                throw new ForbiddenException("PLAN_RESTRICTED",
                        "Your enrollment plan (Recording Videos Only) does not include live classroom access. Upgrade your plan to join live sessions.");
            }

            if (session.isScoped()) {
                Long studentBatchId = enrollment.getBatch() != null ? enrollment.getBatch().getId() : null;
                if (!batchMatchesSession(session, studentBatchId)) {
                    String enrolledBatchName = enrollment.getBatch() != null ? enrollment.getBatch().getName() : "another batch";
                    throw new ForbiddenException("BATCH_MISMATCH",
                            "Access restricted. This live session is not scheduled for your batch" +
                            (session.getBatch() != null ? " (" + session.getBatch().getName() + ")" : "") +
                            ". You are enrolled in " + enrolledBatchName + ".");
                }
            }

            // Attendance is no longer written here on page-open — it's measured server-side from
            // real Zoom join/leave time and finalized after the meeting ends (see
            // ZoomAttendanceFinalizationService). Writing a row here would mark a student PRESENT
            // the instant they merely opened the page, which is exactly the bug this migration fixes.
        }

        Optional<ZoomMeeting> zoomMeetingOpt = zoomMeetingService.findBySession(session);

        String zoomJoinUrl;
        String zoomStartUrl = null;
        Long zoomMeetingNumber = null;
        String zoomPassword = null;

        if (zoomMeetingOpt.isPresent()) {
            ZoomMeeting meeting = zoomMeetingOpt.get();
            zoomMeetingNumber = meeting.getZoomMeetingId();
            zoomPassword = meeting.getPassword();
            if (isStaff) {
                zoomStartUrl = meeting.getStartUrl();
                zoomJoinUrl = meeting.getJoinUrl();
            } else {
                zoomJoinUrl = zoomMeetingService.ensureRegistrantJoinUrl(meeting, actor);
            }
        } else {
            // Legacy session predating the Zoom migration, or Zoom isn't configured on this
            // environment yet — fall back to whatever meeting URL is stored on the session.
            zoomJoinUrl = session.getMeetingUrl();
        }

        return new LiveClassroomJoinInfo(
                session.getId(),
                session.getCourse().getId(),
                session.getCourse().getName(),
                session.getBatch() != null ? session.getBatch().getId() : null,
                session.getBatch() != null ? session.getBatch().getName() : null,
                session.getTitle(),
                session.getDescription(),
                session.getScheduledAt(),
                session.getEndTime(),
                zoomJoinUrl,
                zoomStartUrl,
                zoomMeetingNumber,
                zoomPassword,
                actor.getName() != null ? actor.getName() : "OneTutor User",
                actor.getEmail() != null ? actor.getEmail() : "",
                isStaff,
                session.getStatus().name()
        );
    }

    private String resolveCloudinaryUrl(String url) {
        if (url == null || !url.contains("/media/files/")) {
            return url;
        }
        try {
            java.util.regex.Matcher m = java.util.regex.Pattern.compile("/media/files/(\\d+)").matcher(url);
            if (m.find()) {
                Long assetId = Long.parseLong(m.group(1));
                var assetOpt = mediaAssetRepository.findById(assetId);
                if (assetOpt.isPresent()) {
                    String cloud = assetOpt.get().getStoragePath();
                    if (cloud != null && (cloud.startsWith("http://") || cloud.startsWith("https://"))) {
                        return cloud;
                    }
                }
            }
        } catch (Exception ignored) {}
        return url;
    }

    @Transactional
    public SessionRecordingRatingResponse rateRecording(Long recordingId, SessionRecordingRatingRequest req, User student) {
        if (student == null) {
            throw new UnauthorizedException("UNAUTHORIZED", "Authentication required to rate recordings");
        }
        SessionRecording recording = sessionRecordingRepository.findById(recordingId)
                .orElseThrow(() -> new NotFoundException("RECORDING_NOT_FOUND", "Recording not found with ID: " + recordingId));

        SessionRecordingRating rating = sessionRecordingRatingRepository
                .findByRecordingIdAndStudentId(recordingId, student.getId())
                .orElseGet(() -> {
                    SessionRecordingRating newRating = new SessionRecordingRating();
                    newRating.setRecording(recording);
                    newRating.setStudent(student);
                    return newRating;
                });

        rating.setRating(req.rating());
        String newComment = req.comment() != null && !req.comment().trim().isEmpty() ? req.comment().trim() : null;
        if (newComment != null) {
            // New or modified comment starts in pending approval status
            if (!newComment.equals(rating.getComment())) {
                rating.setComment(newComment);
                rating.setStatus("pending");
            }
        } else {
            rating.setComment(null);
            rating.setStatus("published");
        }
        sessionRecordingRatingRepository.save(rating);

        auditService.log(student, "RATE_SESSION_RECORDING", "SessionRecording", recording.getId(),
                "Student rated recording #" + recordingId + " with " + req.rating() + " stars");

        return SessionRecordingRatingResponse.from(rating, student.getId(), false);
    }

    @Transactional(readOnly = true)
    public List<SessionRecordingRatingResponse> getRecordingRatings(Long recordingId, User currentActor) {
        boolean isAdmin = isStaffRole(currentActor);
        if (!isAdmin) {
            SessionRecording recording = sessionRecordingRepository.findById(recordingId)
                    .orElseThrow(() -> new NotFoundException("RECORDING_NOT_FOUND", "Recording not found with ID: " + recordingId));
            LiveSession recSession = recording.getSession();
            boolean enrolled = currentActor != null && recSession != null && recSession.getCourse() != null
                    && enrollmentRepository.findByStudentIdAndCourseIdAndStatus(
                            currentActor.getId(), recSession.getCourse().getId(), EnrollmentStatus.active).isPresent();
            if (!enrolled) {
                throw new ForbiddenException("ENROLLMENT_REQUIRED", "You must be enrolled in this course to view these reviews");
            }
        }
        Long currentUserId = currentActor != null ? currentActor.getId() : null;

        return sessionRecordingRatingRepository.findByRecordingIdWithStudent(recordingId).stream()
                .filter(r -> isAdmin || "published".equalsIgnoreCase(r.getStatus()) || (currentUserId != null && r.getStudent() != null && currentUserId.equals(r.getStudent().getId())))
                .map(r -> SessionRecordingRatingResponse.from(r, currentUserId, isAdmin))
                .toList();
    }

    @Transactional
    public SessionRecordingRatingResponse adminPublishRecordingRating(Long id, boolean publish, User actor) {
        SessionRecordingRating rating = sessionRecordingRatingRepository.findById(id)
                .orElseThrow(() -> new NotFoundException("RATING_NOT_FOUND", "Recording review not found with ID: " + id));
        rating.setStatus(publish ? "published" : "pending");
        sessionRecordingRatingRepository.save(rating);
        if (actor != null) {
            auditService.log(actor, "MODERATE_RECORDING_RATING", "SessionRecordingRating", id,
                    (publish ? "Published" : "Unpublished") + " recording review #" + id);
        }
        return SessionRecordingRatingResponse.from(rating, null, true);
    }

    @Transactional
    public void adminDeleteRecordingRating(Long id, User actor) {
        SessionRecordingRating rating = sessionRecordingRatingRepository.findById(id)
                .orElseThrow(() -> new NotFoundException("RATING_NOT_FOUND", "Recording review not found with ID: " + id));
        sessionRecordingRatingRepository.delete(rating);
        if (actor != null) {
            auditService.log(actor, "DELETE_RECORDING_RATING", "SessionRecordingRating", id,
                    "Deleted recording review #" + id);
        }
    }

    @Transactional(readOnly = true)
    public Page<SessionRecordingRatingResponse> adminGetRecordingRatings(
            Long courseId, Integer rating, String status, String search, Pageable pageable) {

        Specification<SessionRecordingRating> spec = (root, query, cb) -> {
            List<Predicate> predicates = new ArrayList<>();

            if (courseId != null) {
                Join<SessionRecordingRating, SessionRecording> recJoin = root.join("recording", JoinType.LEFT);
                Join<SessionRecording, LiveSession> sessionJoin = recJoin.join("session", JoinType.LEFT);
                Join<LiveSession, Course> courseJoin = sessionJoin.join("course", JoinType.LEFT);
                predicates.add(cb.equal(courseJoin.get("id"), courseId));
            }

            if (rating != null && rating >= 1 && rating <= 5) {
                predicates.add(cb.equal(root.get("rating"), rating));
            }

            if (status != null && !status.isBlank() && !status.equalsIgnoreCase("ALL")) {
                predicates.add(cb.equal(cb.lower(root.get("status")), status.trim().toLowerCase()));
            }

            if (search != null && !search.isBlank()) {
                String pattern = "%" + search.trim().toLowerCase() + "%";
                Join<SessionRecordingRating, User> userJoin = root.join("student", JoinType.LEFT);
                Join<SessionRecordingRating, SessionRecording> recJoin = root.join("recording", JoinType.LEFT);
                Join<SessionRecording, LiveSession> sessionJoin = recJoin.join("session", JoinType.LEFT);
                Join<LiveSession, Course> courseJoin = sessionJoin.join("course", JoinType.LEFT);

                Predicate userName = cb.like(cb.lower(userJoin.get("name")), pattern);
                Predicate userEmail = cb.like(cb.lower(userJoin.get("email")), pattern);
                Predicate recTitle = cb.like(cb.lower(recJoin.get("title")), pattern);
                Predicate sessionTitle = cb.like(cb.lower(sessionJoin.get("title")), pattern);
                Predicate courseName = cb.like(cb.lower(courseJoin.get("name")), pattern);
                Predicate comment = cb.like(cb.lower(root.get("comment")), pattern);

                predicates.add(cb.or(userName, userEmail, recTitle, sessionTitle, courseName, comment));
            }

            if (query != null) {
                query.orderBy(cb.desc(root.get("createdAt")));
            }

            return cb.and(predicates.toArray(new Predicate[0]));
        };

        return sessionRecordingRatingRepository.findAll(spec, pageable)
                .map(r -> SessionRecordingRatingResponse.from(r, null, true));
    }

    @Transactional(readOnly = true)
    public com.onetutor.reviews.dto.AdminReviewStats adminGetRecordingRatingStats() {
        long total = sessionRecordingRatingRepository.count();
        Double rawAvg = sessionRecordingRatingRepository.getOverallAverageRating();
        double roundedAvg = 0.0;
        if (rawAvg != null && total > 0) {
            roundedAvg = BigDecimal.valueOf(rawAvg).setScale(1, RoundingMode.HALF_UP).doubleValue();
        }
        long fiveStar = sessionRecordingRatingRepository.countFiveStarRatings();
        long uniqueStudents = sessionRecordingRatingRepository.countDistinctStudents();
        long uniqueCourses = sessionRecordingRatingRepository.countDistinctCourses();
        long pendingCount = sessionRecordingRatingRepository.countPendingRatings();

        return new com.onetutor.reviews.dto.AdminReviewStats(total, roundedAvg, fiveStar, uniqueStudents, uniqueCourses, pendingCount);
    }

    @Transactional
    public void checkInAttendance(Long sessionId, User student) {
        if (student == null) {
            throw new UnauthorizedException("UNAUTHORIZED", "Authentication required");
        }
        LiveSession session = liveSessionRepository.findById(sessionId)
                .orElseThrow(() -> new NotFoundException("SESSION_NOT_FOUND", "Live session not found"));

        var attOpt = liveSessionAttendanceRepository.findBySessionIdAndStudentId(sessionId, student.getId());
        if (attOpt.isEmpty()) {
            LiveSessionAttendance att = new LiveSessionAttendance();
            att.setSession(session);
            att.setStudent(student);
            att.setCourse(session.getCourse());
            att.setBatch(session.getBatch());
            att.setStatus("PRESENT");
            att.setAttendedAt(Instant.now());
            att.setJoinTime(Instant.now());
            liveSessionAttendanceRepository.save(att);
        }
    }

    @Transactional(readOnly = true)
    public CourseAttendanceSummaryResponse getCourseAttendance(Long courseId, User student) {
        if (student == null) {
            throw new UnauthorizedException("UNAUTHORIZED", "Authentication required");
        }
        Course course = courseRepository.findById(courseId)
                .orElseThrow(() -> new NotFoundException("COURSE_NOT_FOUND", "Course not found"));

        Enrollment enrollment = enrollmentRepository.findByStudentIdAndCourseIdAndStatus(student.getId(), courseId, EnrollmentStatus.active)
                .orElse(null);

        Long batchId = (enrollment != null && enrollment.getBatch() != null) ? enrollment.getBatch().getId() : null;
        String batchName = (enrollment != null && enrollment.getBatch() != null) ? enrollment.getBatch().getName() : null;

        Instant enrolledAt = enrollment != null ? enrollment.getEnrolledAt() : null;

        List<LiveSession> allSessions = liveSessionRepository.findAllForStudent().stream()
                .filter(s -> s.getCourse().getId().equals(courseId))
                .filter(s -> batchMatchesSession(s, batchId))
                .filter(s -> enrolledAt == null || s.getScheduledAt() == null || !s.getScheduledAt().isBefore(enrolledAt))
                .sorted(Comparator.comparing(LiveSession::getScheduledAt).reversed())
                .toList();

        List<Long> sessionIds = allSessions.stream().map(LiveSession::getId).toList();
        List<LiveSessionAttendance> attendances = sessionIds.isEmpty()
                ? List.of()
                : liveSessionAttendanceRepository.findBySessionIdInAndStudentId(sessionIds, student.getId());
        Map<Long, LiveSessionAttendance> attendanceMap = attendances.stream()
                .collect(Collectors.toMap(a -> a.getSession().getId(), a -> a, (k1, k2) -> k1));

        List<CourseAttendanceSummaryResponse.SessionAttendanceItem> items = new ArrayList<>();
        int attendedCount = 0;
        int totalHeld = 0;

        Instant now = Instant.now();
        for (LiveSession s : allSessions) {
            boolean isHeld = s.getStatus() == LiveSessionStatus.completed || (s.getScheduledAt() != null && s.getScheduledAt().isBefore(now));
            if (isHeld) {
                totalHeld++;
            }
            LiveSessionAttendance att = attendanceMap.get(s.getId());
            boolean attended = att != null && "PRESENT".equalsIgnoreCase(att.getStatus());
            if (attended) {
                attendedCount++;
            }
            String attStatus = attended ? "PRESENT" : (isHeld ? "ABSENT" : "UPCOMING");
            items.add(new CourseAttendanceSummaryResponse.SessionAttendanceItem(
                    s.getId(),
                    s.getTitle(),
                    s.getScheduledAt(),
                    s.getEndTime(),
                    s.getStatus().name(),
                    attStatus,
                    att != null ? att.getAttendedAt() : null
            ));
        }

        int missedCount = Math.max(0, totalHeld - attendedCount);
        double percentage = totalHeld > 0 ? Math.round((attendedCount * 100.0 / totalHeld) * 10.0) / 10.0 : 0.0;

        return new CourseAttendanceSummaryResponse(
                course.getId(),
                course.getName(),
                batchId,
                batchName,
                totalHeld,
                attendedCount,
                missedCount,
                percentage,
                items
        );
    }

    /** Returns the top 5 students in the student's batch/course ranked by attendance % and assessment marks. */
    @Transactional(readOnly = true)
    public List<CourseTopPerformerResponse> getCourseTopPerformers(Long courseId, User currentUser) {
        if (currentUser == null) {
            throw new UnauthorizedException("UNAUTHORIZED", "Authentication required");
        }
        Course course = courseRepository.findById(courseId)
                .orElseThrow(() -> new NotFoundException("COURSE_NOT_FOUND", "Course not found"));

        Enrollment myEnrollment = enrollmentRepository
                .findByStudentIdAndCourseIdAndStatus(currentUser.getId(), courseId, EnrollmentStatus.active)
                .orElse(null);

        // BUG-S21: this endpoint was missed when the others (session view, join,
        // recording reviews) got their enrolment check — without it, any signed-in
        // student could read enrolled students' names, ids and scores for a course
        // they never joined.
        if (myEnrollment == null && !isStaffRole(currentUser)) {
            throw new ForbiddenException("ENROLLMENT_REQUIRED", "You must be enrolled in this course to view top performers");
        }

        Long batchId = (myEnrollment != null && myEnrollment.getBatch() != null) ? myEnrollment.getBatch().getId() : null;
        List<Enrollment> cohortEnrollments = (batchId != null)
                ? enrollmentRepository.findActiveEnrollmentsWithStudentByBatchId(batchId)
                : enrollmentRepository.findActiveEnrollmentsWithStudentByCourseId(courseId);

        if (cohortEnrollments.isEmpty()) {
            return List.of();
        }

        // Deduplicate active students in case of multiple enrollments
        Map<Long, User> studentMap = new LinkedHashMap<>();
        for (Enrollment e : cohortEnrollments) {
            if (e.getStudent() != null) {
                studentMap.putIfAbsent(e.getStudent().getId(), e.getStudent());
            }
        }
        List<Long> studentIds = new ArrayList<>(studentMap.keySet());
        if (studentIds.isEmpty()) {
            return List.of();
        }

        Instant now = Instant.now();
        List<LiveSession> heldSessions = liveSessionRepository.findAllForStudent().stream()
                .filter(s -> s.getCourse().getId().equals(course.getId()))
                .filter(s -> batchMatchesSession(s, batchId))
                .filter(s -> s.getStatus() == LiveSessionStatus.completed || (s.getScheduledAt() != null && s.getScheduledAt().isBefore(now)))
                .toList();

        int totalHeld = heldSessions.size();
        Map<Long, Integer> attendedByStudent = new HashMap<>();
        if (totalHeld > 0 && liveSessionAttendanceRepository != null) {
            List<Long> heldIds = heldSessions.stream().map(LiveSession::getId).toList();
            List<LiveSessionAttendance> attendances = liveSessionAttendanceRepository.findBySessionIdIn(heldIds);
            Map<Long, Set<Long>> presentSessionsPerStudent = new HashMap<>();
            for (LiveSessionAttendance att : attendances) {
                if (att.getStudent() != null && att.getSession() != null && "PRESENT".equalsIgnoreCase(att.getStatus())) {
                    presentSessionsPerStudent
                            .computeIfAbsent(att.getStudent().getId(), k -> new HashSet<>())
                            .add(att.getSession().getId());
                }
            }
            presentSessionsPerStudent.forEach((sid, sesSet) -> attendedByStudent.put(sid, sesSet.size()));
        }

        Map<Long, Map<Long, com.onetutor.assessments.entity.AssessmentAttempt>> bestAttemptsByStudent = new HashMap<>();
        if (assessmentAttemptRepository != null) {
            List<com.onetutor.assessments.entity.AssessmentAttempt> attempts =
                    assessmentAttemptRepository.findAllByCourseIdAndStudentIdIn(course.getId(), studentIds);
            for (var attempt : attempts) {
                if (attempt.getStatus() != com.onetutor.assessments.entity.AssessmentStatus.COMPLETED
                        && attempt.getStatus() != com.onetutor.assessments.entity.AssessmentStatus.FAILED) {
                    continue;
                }
                Long sid = attempt.getStudent().getId();
                Long assId = attempt.getAssessment().getId();
                bestAttemptsByStudent
                        .computeIfAbsent(sid, k -> new HashMap<>())
                        .merge(assId, attempt, (a, b) -> {
                            int cmpMarks = Integer.compare(b.getObtainedMarks(), a.getObtainedMarks());
                            if (cmpMarks != 0) return cmpMarks > 0 ? b : a;
                            return b.getPercentage() >= a.getPercentage() ? b : a;
                        });
            }
        }

        record ScoredStudent(
                Long studentId,
                String studentName,
                double attendancePercent,
                int attendedSessions,
                int totalHeldSessions,
                int obtainedMarks,
                int totalMarks,
                double scorePercent
        ) {}

        List<ScoredStudent> scored = new ArrayList<>();
        for (User st : studentMap.values()) {
            int attended = attendedByStudent.getOrDefault(st.getId(), 0);
            double attPct = totalHeld > 0 ? Math.round((attended * 100.0 / totalHeld) * 10.0) / 10.0 : 0.0;

            int obtained = 0;
            int totalMarks = 0;
            for (var best : bestAttemptsByStudent.getOrDefault(st.getId(), Collections.emptyMap()).values()) {
                obtained += best.getObtainedMarks();
                totalMarks += best.getTotalQuestions();
            }
            double scorePct = totalMarks > 0 ? Math.round((obtained * 1000.0) / totalMarks) / 10.0 : 0.0;

            scored.add(new ScoredStudent(
                    st.getId(),
                    st.getName() != null ? st.getName() : "Student",
                    attPct,
                    attended,
                    totalHeld,
                    obtained,
                    totalMarks,
                    scorePct
            ));
        }

        scored.sort(Comparator
                .comparingDouble(ScoredStudent::attendancePercent).reversed()
                .thenComparingInt(ScoredStudent::obtainedMarks).reversed()
                .thenComparingDouble(ScoredStudent::scorePercent).reversed()
                .thenComparing(ScoredStudent::studentName, String.CASE_INSENSITIVE_ORDER));

        List<CourseTopPerformerResponse> topFive = new ArrayList<>();
        int limit = Math.min(5, scored.size());
        for (int i = 0; i < limit; i++) {
            ScoredStudent s = scored.get(i);
            topFive.add(new CourseTopPerformerResponse(
                    i + 1,
                    s.studentId(),
                    s.studentName(),
                    s.attendancePercent(),
                    s.attendedSessions(),
                    s.totalHeldSessions(),
                    s.obtainedMarks(),
                    s.totalMarks(),
                    s.scorePercent(),
                    s.studentId().equals(currentUser.getId())
            ));
        }
        return topFive;
    }

    @Transactional(readOnly = true)
    public com.onetutor.live.dto.SessionAttendanceSheetResponse getSessionAttendanceSheet(Long sessionId, User actor) {
        if (!isStaffRole(actor)) {
            throw new ForbiddenException("STAFF_ONLY", "Attendance records are only available to tutors and admins");
        }
        LiveSession session = liveSessionRepository.findById(sessionId)
                .orElseThrow(() -> new NotFoundException("SESSION_NOT_FOUND", "Live session not found"));
        assertOwnsSession(actor, session);

        List<Enrollment> enrollments;
        if (session.getBatch() != null) {
            enrollments = enrollmentRepository.findBatchStudentsWithUser(session.getBatch().getId(), EnrollmentStatus.active, org.springframework.data.domain.Pageable.unpaged()).getContent();
        } else if (!session.getRestrictedBatchIds().isEmpty()) {
            enrollments = enrollmentRepository.findActiveEnrollmentsWithStudentByBatchIdIn(session.getRestrictedBatchIds());
        } else {
            enrollments = enrollmentRepository.findActiveEnrollmentsWithStudentByCourseId(session.getCourse().getId());
        }

        List<LiveSessionAttendance> attendances = liveSessionAttendanceRepository.findBySessionId(sessionId);
        Map<Long, LiveSessionAttendance> attMap = attendances.stream()
                .collect(Collectors.toMap(a -> a.getStudent().getId(), a -> a, (k1, k2) -> k1));

        Instant now = Instant.now();
        boolean isHeld = session.getStatus() == LiveSessionStatus.completed || (session.getScheduledAt() != null && session.getScheduledAt().isBefore(now));

        List<com.onetutor.live.dto.SessionAttendanceSheetResponse.StudentAttendanceItem> studentItems = new ArrayList<>();
        Set<Long> processedStudentIds = new HashSet<>();
        int presentCount = 0;

        for (Enrollment e : enrollments) {
            if (e.getStudent() == null) continue;
            User student = e.getStudent();
            processedStudentIds.add(student.getId());
            LiveSessionAttendance att = attMap.get(student.getId());
            boolean isPresent = att != null && "PRESENT".equalsIgnoreCase(att.getStatus());
            if (isPresent) {
                presentCount++;
            }
            String status = isPresent ? "PRESENT" : (isHeld ? "ABSENT" : "UPCOMING");

            studentItems.add(new com.onetutor.live.dto.SessionAttendanceSheetResponse.StudentAttendanceItem(
                    student.getId(),
                    student.getName(),
                    student.getEmail(),
                    student.getProfileImage(),
                    status,
                    att != null ? att.getAttendedAt() : null,
                    att != null ? att.getJoinTime() : null,
                    att != null ? att.getLeaveTime() : null,
                    att != null && att.getTotalAttendedSeconds() != null ? att.getTotalAttendedSeconds() : 0,
                    att != null && att.getAttendancePercentage() != null ? att.getAttendancePercentage() : 0.0
            ));
        }

        // Guarantee: Include any students who checked in to this session even if not in the specific batch/enrollment query
        for (LiveSessionAttendance att : attendances) {
            if (att.getStudent() != null && !processedStudentIds.contains(att.getStudent().getId())) {
                User student = att.getStudent();
                processedStudentIds.add(student.getId());
                boolean isPresent = "PRESENT".equalsIgnoreCase(att.getStatus());
                if (isPresent) {
                    presentCount++;
                }
                studentItems.add(new com.onetutor.live.dto.SessionAttendanceSheetResponse.StudentAttendanceItem(
                        student.getId(),
                        student.getName(),
                        student.getEmail(),
                        student.getProfileImage(),
                        isPresent ? "PRESENT" : "ABSENT",
                        att.getAttendedAt(),
                        att.getJoinTime(),
                        att.getLeaveTime(),
                        att.getTotalAttendedSeconds() != null ? att.getTotalAttendedSeconds() : 0,
                        att.getAttendancePercentage() != null ? att.getAttendancePercentage() : 0.0
                ));
            }
        }

        int total = studentItems.size();
        int absentCount = Math.max(0, total - presentCount);
        double rate = total > 0 ? Math.round((presentCount * 100.0 / total) * 10.0) / 10.0 : 100.0;
        int atLeast90Count = (int) studentItems.stream().filter(it -> it.attendancePercentage() >= 90.0).count();
        double avgAttendancePercentage = total > 0
                ? Math.round(studentItems.stream().mapToDouble(com.onetutor.live.dto.SessionAttendanceSheetResponse.StudentAttendanceItem::attendancePercentage).average().orElse(0.0) * 10.0) / 10.0
                : 0.0;

        Long totalMeetingDurationSeconds = zoomMeetingService.findBySession(session)
                .map(ZoomMeeting::getActualDurationSeconds)
                .orElse(null);
        Long liveParticipantCount = session.getStatus() == LiveSessionStatus.live
                ? zoomMeetingService.findBySession(session).map(m -> zoomMeetingService.getLiveParticipantCount(m.getZoomMeetingId())).orElse(null)
                : null;

        return new com.onetutor.live.dto.SessionAttendanceSheetResponse(
                session.getId(),
                session.getTitle(),
                session.getCourse().getId(),
                session.getCourse().getName(),
                session.getBatch() != null ? session.getBatch().getId() : null,
                session.getBatch() != null ? session.getBatch().getName() : null,
                session.getScheduledAt(),
                session.getStatus().name(),
                total,
                presentCount,
                absentCount,
                rate,
                atLeast90Count,
                avgAttendancePercentage,
                totalMeetingDurationSeconds,
                liveParticipantCount,
                studentItems
        );
    }

    public com.onetutor.live.service.ZoomApiClient.CreatedMeeting generateStandaloneZoomLink(com.onetutor.live.dto.GenerateZoomLinkRequest req) {
        return zoomMeetingService.generateStandaloneMeeting(req.title().trim(), req.scheduledAt(), req.endTime());
    }

    @Transactional(readOnly = true)
    public long getLiveParticipantCount(Long sessionId, User actor) {
        LiveSession session = liveSessionRepository.findById(sessionId)
                .orElseThrow(() -> new NotFoundException("SESSION_NOT_FOUND", "Live session not found"));
        assertOwnsSession(actor, session);
        return zoomMeetingService.findBySession(session)
                .map(m -> zoomMeetingService.getLiveParticipantCount(m.getZoomMeetingId()))
                .orElse(0L);
    }

    @Transactional
    public void markAdminAttendance(Long sessionId, com.onetutor.live.dto.MarkAttendanceRequest req, User actor) {
        LiveSession session = liveSessionRepository.findById(sessionId)
                .orElseThrow(() -> new NotFoundException("SESSION_NOT_FOUND", "Live session not found"));
        assertOwnsSession(actor, session);

        var attOpt = liveSessionAttendanceRepository.findBySessionIdAndStudentId(sessionId, req.studentId());
        String newStatus = (req.status() != null && !req.status().isBlank()) ? req.status().toUpperCase() : "PRESENT";

        if (attOpt.isPresent()) {
            LiveSessionAttendance att = attOpt.get();
            att.setStatus(newStatus);
            att.setAttendanceSource("MANUAL");
            if ("PRESENT".equalsIgnoreCase(newStatus) && att.getAttendedAt() == null) {
                att.setAttendedAt(Instant.now());
                att.setJoinTime(Instant.now());
            }
            liveSessionAttendanceRepository.save(att);
        } else {
            User student = enrollmentRepository.findByStudentIdAndCourseIdAndStatus(req.studentId(), session.getCourse().getId(), EnrollmentStatus.active)
                    .map(Enrollment::getStudent)
                    .orElseGet(() -> userRepository.findById(req.studentId())
                            .orElseThrow(() -> new BadRequestException("STUDENT_NOT_FOUND", "Student not found")));

            LiveSessionAttendance att = new LiveSessionAttendance();
            att.setSession(session);
            att.setStudent(student);
            att.setCourse(session.getCourse());
            att.setBatch(session.getBatch());
            att.setStatus(newStatus);
            if ("PRESENT".equalsIgnoreCase(newStatus)) {
                att.setAttendedAt(Instant.now());
                att.setJoinTime(Instant.now());
            }
            liveSessionAttendanceRepository.save(att);
        }
    }

    @Transactional
    public SessionRecordingResponse verifyAndPublishRecording(Long sessionId, Long recordingId, User actor) {
        SessionRecording recording = sessionRecordingRepository.findById(recordingId)
                .orElseThrow(() -> new NotFoundException("RECORDING_NOT_FOUND", "Recording not found with ID: " + recordingId));
        if (sessionId != null && !recording.getSession().getId().equals(sessionId)) {
            throw new BadRequestException("INVALID_RECORDING", "Recording does not belong to this session");
        }
        recording.setStatus("PUBLISHED");
        sessionRecordingRepository.save(recording);

        auditService.log(actor, "PUBLISH_RECORDING", "SessionRecording", recording.getId(),
                "Verified and published recording #" + recordingId + " for session '" + recording.getSession().getTitle() + "'");

        // Notify Content Creator who uploaded it
        if (recording.getUploadedBy() != null) {
            try {
                String sessionTitle = recording.getSession().getTitle();
                String courseName = recording.getSession().getCourse() != null ? recording.getSession().getCourse().getName() : "Course";
                String title = "Recording Verified & Published Live";
                String msg = "Your uploaded video recording for session '" + sessionTitle + "' (" + courseName + ") has been verified and published live to students.";
                notificationService.notify(recording.getUploadedBy(), title, msg, com.onetutor.notifications.entity.NotificationType.LIVE_CLASS, null, "/admin/live-sessions");
            } catch (Exception ex) {
                log.warn("[LiveSessionService] Failed to notify creator of published recording: {}", ex.getMessage());
            }
        }

        return SessionRecordingResponse.from(recording, resolvePlaybackUrl(recording), null, 0, null, null);
    }

    @Transactional
    public void rejectRecording(Long sessionId, Long recordingId, User actor) {
        SessionRecording recording = sessionRecordingRepository.findById(recordingId)
                .orElseThrow(() -> new NotFoundException("RECORDING_NOT_FOUND", "Recording not found with ID: " + recordingId));
        if (sessionId != null && !recording.getSession().getId().equals(sessionId)) {
            throw new BadRequestException("INVALID_RECORDING", "Recording does not belong to this session");
        }
        LiveSession session = recording.getSession();
        User creator = recording.getUploadedBy();

        sessionRecordingRepository.delete(recording);

        auditService.log(actor, "REJECT_RECORDING", "SessionRecording", recordingId,
                "Rejected and removed recording #" + recordingId + " for session '" + session.getTitle() + "'");

        // Notify Content Creator who uploaded it
        if (creator != null) {
            try {
                String sessionTitle = session.getTitle();
                String courseName = session.getCourse() != null ? session.getCourse().getName() : "Course";
                String title = "Recording Rejected";
                String msg = "Your uploaded video recording for session '" + sessionTitle + "' in course '" + courseName + "' was reviewed and rejected by the administrator.";
                notificationService.notify(creator, title, msg, com.onetutor.notifications.entity.NotificationType.LIVE_CLASS, null, "/admin/live-sessions");
            } catch (Exception ex) {
                log.warn("[LiveSessionService] Failed to notify creator of rejected recording: {}", ex.getMessage());
            }
        }
    }
}

