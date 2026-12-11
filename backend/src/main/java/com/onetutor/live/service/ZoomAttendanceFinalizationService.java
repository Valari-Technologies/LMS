package com.onetutor.live.service;

import com.onetutor.enrollment.entity.Enrollment;
import com.onetutor.enrollment.entity.EnrollmentStatus;
import com.onetutor.enrollment.repository.EnrollmentRepository;
import com.onetutor.live.entity.*;
import com.onetutor.live.repository.LiveSessionAttendanceRepository;
import com.onetutor.live.repository.ZoomAttendanceSessionRepository;
import com.onetutor.live.repository.ZoomMeetingRepository;
import com.onetutor.live.repository.ZoomParticipantRepository;
import com.onetutor.users.entity.User;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Duration;
import java.time.Instant;
import java.util.*;

/**
 * The core correctness logic (SRS: 90% attendance rule). Reconciles Zoom's authoritative
 * post-meeting Report API data into {@link ZoomParticipant}/{@link ZoomAttendanceSession}, then
 * computes each enrolled student's real attended duration — merging overlapping/adjacent
 * join-leave intervals so simultaneous multi-device joins are never double-counted — against the
 * meeting's *actual* duration (never the scheduled one, when they differ), and upserts the result
 * into the existing {@link LiveSessionAttendance} row (never while the meeting is still running).
 */
@Service
public class ZoomAttendanceFinalizationService {

    private static final Logger log = LoggerFactory.getLogger(ZoomAttendanceFinalizationService.class);
    private static final double PRESENT_THRESHOLD_PERCENT = 90.0;

    private final ZoomApiClient zoomApiClient;
    private final ZoomMeetingRepository zoomMeetingRepository;
    private final ZoomParticipantRepository zoomParticipantRepository;
    private final ZoomAttendanceSessionRepository zoomAttendanceSessionRepository;
    private final LiveSessionAttendanceRepository liveSessionAttendanceRepository;
    private final EnrollmentRepository enrollmentRepository;
    private final com.onetutor.notifications.service.NotificationService notificationService;

    public ZoomAttendanceFinalizationService(ZoomApiClient zoomApiClient,
                                             ZoomMeetingRepository zoomMeetingRepository,
                                             ZoomParticipantRepository zoomParticipantRepository,
                                             ZoomAttendanceSessionRepository zoomAttendanceSessionRepository,
                                             LiveSessionAttendanceRepository liveSessionAttendanceRepository,
                                             EnrollmentRepository enrollmentRepository,
                                             com.onetutor.notifications.service.NotificationService notificationService) {
        this.zoomApiClient = zoomApiClient;
        this.zoomMeetingRepository = zoomMeetingRepository;
        this.zoomParticipantRepository = zoomParticipantRepository;
        this.zoomAttendanceSessionRepository = zoomAttendanceSessionRepository;
        this.liveSessionAttendanceRepository = liveSessionAttendanceRepository;
        this.enrollmentRepository = enrollmentRepository;
        this.notificationService = notificationService;
    }

    @Transactional
    public void finalize(ZoomMeeting meeting) {
        if (meeting.isAttendanceFinalized()) {
            return;
        }

        // 1. Reconcile against Zoom's authoritative Report API when available. This is best-effort:
        // accounts without a paid plan (or without the report:read scope) can never call this
        // successfully, so blocking finalization on it would mean attendance is never recorded at
        // all for those accounts. When it fails, fall back to whatever the join/leave webhooks
        // already captured (source=WEBHOOK) rather than refusing to finalize.
        try {
            reconcileFromReportApi(meeting);
        } catch (Exception e) {
            log.warn("[Zoom] Report API reconciliation unavailable for meeting #{}, finalizing from webhook data only: {}",
                    meeting.getZoomMeetingId(), e.getMessage());
        }

        LiveSession session = meeting.getSession();
        Instant effectiveEnd = meeting.getActualEndTime() != null ? meeting.getActualEndTime() : Instant.now();

        // 2. Recompute each participant's total attended duration (merged intervals).
        List<ZoomParticipant> participants = zoomParticipantRepository.findByZoomMeetingId(meeting.getId());
        Map<Long, ZoomParticipant> byStudentId = new HashMap<>();
        for (ZoomParticipant p : participants) {
            List<ZoomAttendanceSession> sessions = zoomAttendanceSessionRepository.findByZoomParticipantId(p.getId());
            long totalSeconds = mergeDurationSeconds(sessions, effectiveEnd);
            p.setTotalDurationSeconds((int) Math.min(Integer.MAX_VALUE, totalSeconds));
            zoomParticipantRepository.save(p);
            if (p.getStudent() != null) {
                byStudentId.put(p.getStudent().getId(), p);
            }
        }

        // 3. Denominator: actual meeting duration if known, else the scheduled window — never
        // trust the scheduled duration alone when the actual one differs (per the edge-case spec).
        long denominatorSeconds = resolveDenominatorSeconds(meeting, session);

        // 4. Build the enrolled roster the same way the attendance sheet does.
        List<Enrollment> enrollments;
        if (session.getBatch() != null) {
            enrollments = enrollmentRepository.findBatchStudentsWithUser(session.getBatch().getId(), EnrollmentStatus.active, Pageable.unpaged()).getContent();
        } else if (!session.getRestrictedBatchIds().isEmpty()) {
            enrollments = enrollmentRepository.findActiveEnrollmentsWithStudentByBatchIdIn(session.getRestrictedBatchIds());
        } else {
            enrollments = enrollmentRepository.findActiveEnrollmentsWithStudentByCourseId(session.getCourse().getId());
        }

        List<User> presentStudents = new ArrayList<>();
        for (Enrollment e : enrollments) {
            User student = e.getStudent();
            if (student == null) continue;

            ZoomParticipant participant = byStudentId.get(student.getId());
            long attendedSeconds = participant != null ? participant.getTotalDurationSeconds() : 0;
            double percentage = denominatorSeconds > 0
                    ? Math.min(100.0, Math.max(0.0, (attendedSeconds * 100.0) / denominatorSeconds))
                    : 0.0;
            percentage = Math.round(percentage * 100.0) / 100.0;
            boolean present = percentage >= PRESENT_THRESHOLD_PERCENT;

            Instant firstJoin = null;
            Instant lastLeave = null;
            if (participant != null) {
                for (ZoomAttendanceSession s : zoomAttendanceSessionRepository.findByZoomParticipantId(participant.getId())) {
                    if (s.getJoinTime() != null && (firstJoin == null || s.getJoinTime().isBefore(firstJoin))) {
                        firstJoin = s.getJoinTime();
                    }
                    if (s.getLeaveTime() != null && (lastLeave == null || s.getLeaveTime().isAfter(lastLeave))) {
                        lastLeave = s.getLeaveTime();
                    }
                }
            }

            LiveSessionAttendance att = liveSessionAttendanceRepository.findBySessionIdAndStudentId(session.getId(), student.getId())
                    .orElseGet(() -> {
                        LiveSessionAttendance a = new LiveSessionAttendance();
                        a.setSession(session);
                        a.setStudent(student);
                        a.setCourse(session.getCourse());
                        a.setBatch(session.getBatch());
                        return a;
                    });
            att.setStatus(present ? "PRESENT" : "ABSENT");
            att.setTotalAttendedSeconds((int) attendedSeconds);
            att.setScheduledDurationSeconds((int) denominatorSeconds);
            att.setAttendancePercentage(percentage);
            att.setAttendanceSource("ZOOM_AUTO");
            att.setFinalizedAt(Instant.now());
            if (firstJoin != null) att.setJoinTime(firstJoin);
            if (lastLeave != null) att.setLeaveTime(lastLeave);
            if (att.getAttendedAt() == null && firstJoin != null) att.setAttendedAt(firstJoin);
            liveSessionAttendanceRepository.save(att);

            if (present) {
                presentStudents.add(student);
            }
        }

        meeting.setAttendanceFinalized(true);
        zoomMeetingRepository.save(meeting);

        try {
            if (!presentStudents.isEmpty()) {
                String title = "Attendance Recorded: " + session.getTitle();
                String body = "Your attendance for '" + session.getTitle() + "' has been recorded based on your time in the live class.";
                notificationService.notifyUsers(presentStudents, title, body,
                        com.onetutor.notifications.entity.NotificationType.LIVE_CLASS,
                        session.getCourse() != null ? session.getCourse().getThumbnail() : null,
                        "/student/live-classes");
            }
        } catch (Exception e) {
            log.warn("[Zoom] Failed to notify students of finalized attendance for session #{}: {}", session.getId(), e.getMessage());
        }
    }

    private long resolveDenominatorSeconds(ZoomMeeting meeting, LiveSession session) {
        Long actual = meeting.getActualDurationSeconds();
        if (actual != null && actual > 0) {
            return actual;
        }
        if (session.getScheduledAt() != null && session.getEndTime() != null && session.getEndTime().isAfter(session.getScheduledAt())) {
            return Duration.between(session.getScheduledAt(), session.getEndTime()).getSeconds();
        }
        // Last-resort fallback (no scheduled end time at all): default to the Zoom meeting's
        // originally scheduled duration so the percentage calc never divides by zero.
        return meeting.getDurationMinutes() != null ? meeting.getDurationMinutes() * 60L : 3600L;
    }

    /** Pulls the authoritative Report API data and upserts it into ZoomParticipant/ZoomAttendanceSession. */
    private void reconcileFromReportApi(ZoomMeeting meeting) {
        List<ZoomApiClient.ReportParticipant> reportRows = zoomApiClient.getPastMeetingParticipants(meeting.getZoomMeetingId());

        for (ZoomApiClient.ReportParticipant row : reportRows) {
            ZoomParticipant participant = resolveParticipantForReportRow(meeting, row);

            // Idempotency/dedup key: Zoom's own per-join id when present, else a synthetic key
            // from (participant identity + join time) so repeated finalize retries never create
            // duplicate rows for the same join instance.
            String instanceKey = row.joinInstanceId();
            if (instanceKey == null || instanceKey.isBlank()) {
                instanceKey = "report-" + participant.getId() + "-" + (row.joinTime() != null ? row.joinTime().getEpochSecond() : 0);
            }

            ZoomAttendanceSession existing = zoomAttendanceSessionRepository.findByZoomJoinInstanceId(instanceKey).orElse(null);
            if (existing == null) {
                existing = new ZoomAttendanceSession();
                existing.setZoomJoinInstanceId(instanceKey);
                existing.setZoomParticipant(participant);
            }
            if (row.joinTime() != null) existing.setJoinTime(row.joinTime());
            if (existing.getJoinTime() == null) existing.setJoinTime(Instant.now());
            existing.setLeaveTime(row.leaveTime());
            existing.setDurationSeconds(row.durationSeconds());
            existing.setSource(ZoomAttendanceSource.REPORT_API);
            zoomAttendanceSessionRepository.save(existing);
        }
    }

    private ZoomParticipant resolveParticipantForReportRow(ZoomMeeting meeting, ZoomApiClient.ReportParticipant row) {
        if (row.registrantId() != null && !row.registrantId().isBlank()) {
            var byRegistrant = zoomParticipantRepository.findByZoomMeetingIdAndRegistrantId(meeting.getId(), row.registrantId());
            if (byRegistrant.isPresent()) {
                return touch(byRegistrant.get(), row);
            }
        }
        if (row.email() != null && !row.email().isBlank()) {
            var unmatched = zoomParticipantRepository.findUnmatchedByMeetingIdAndEmail(meeting.getId(), row.email());
            if (!unmatched.isEmpty()) {
                return touch(unmatched.get(0), row);
            }
        }
        ZoomParticipant participant = new ZoomParticipant();
        participant.setZoomMeeting(meeting);
        participant.setRegistrantId(row.registrantId());
        participant.setParticipantEmail(row.email());
        participant.setParticipantName(row.name());
        participant.setZoomParticipantUserId(row.userId());
        participant.setMatchMethod(row.registrantId() != null && !row.registrantId().isBlank()
                ? ZoomParticipantMatchMethod.REGISTRANT_ID : ZoomParticipantMatchMethod.UNMATCHED);
        return zoomParticipantRepository.save(participant);
    }

    private ZoomParticipant touch(ZoomParticipant participant, ZoomApiClient.ReportParticipant row) {
        if (row.name() != null && !row.name().isBlank()) participant.setParticipantName(row.name());
        if (row.email() != null && !row.email().isBlank()) participant.setParticipantEmail(row.email());
        return zoomParticipantRepository.save(participant);
    }

    /** Merges overlapping/adjacent join-leave intervals so multi-device overlap isn't double-counted. */
    private long mergeDurationSeconds(List<ZoomAttendanceSession> sessions, Instant fallbackEnd) {
        List<long[]> intervals = new ArrayList<>();
        for (ZoomAttendanceSession s : sessions) {
            if (s.getJoinTime() == null) continue;
            long start = s.getJoinTime().getEpochSecond();
            Instant leave = s.getLeaveTime() != null ? s.getLeaveTime() : fallbackEnd;
            long end = leave != null ? leave.getEpochSecond() : start;
            if (end < start) end = start;
            intervals.add(new long[]{start, end});
        }
        if (intervals.isEmpty()) {
            return 0;
        }
        intervals.sort(Comparator.comparingLong(a -> a[0]));

        long total = 0;
        long curStart = intervals.get(0)[0];
        long curEnd = intervals.get(0)[1];
        for (int i = 1; i < intervals.size(); i++) {
            long[] iv = intervals.get(i);
            if (iv[0] > curEnd) {
                total += curEnd - curStart;
                curStart = iv[0];
                curEnd = iv[1];
            } else {
                curEnd = Math.max(curEnd, iv[1]);
            }
        }
        total += curEnd - curStart;
        return Math.max(0, total);
    }
}
