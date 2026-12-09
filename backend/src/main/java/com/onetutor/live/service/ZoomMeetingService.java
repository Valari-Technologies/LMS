package com.onetutor.live.service;

import com.onetutor.common.exceptions.BadRequestException;
import com.onetutor.config.ZoomProperties;
import com.onetutor.live.entity.LiveSession;
import com.onetutor.live.entity.ZoomMeeting;
import com.onetutor.live.entity.ZoomParticipant;
import com.onetutor.live.entity.ZoomParticipantMatchMethod;
import com.onetutor.live.repository.ZoomAttendanceSessionRepository;
import com.onetutor.live.repository.ZoomMeetingRepository;
import com.onetutor.live.repository.ZoomParticipantRepository;
import com.onetutor.users.entity.User;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Duration;
import java.time.Instant;
import java.util.Optional;

/**
 * Orchestrates Zoom meeting lifecycle for a {@link LiveSession}: creation/update/deletion of the
 * underlying Zoom meeting, and lazily registering students so every join carries a registrant_id
 * (the reliable attendance-matching key — see ZoomAttendanceFinalizationService).
 */
@Service
public class ZoomMeetingService {

    private static final Logger log = LoggerFactory.getLogger(ZoomMeetingService.class);

    private final ZoomProperties zoomProperties;
    private final ZoomApiClient zoomApiClient;
    private final ZoomMeetingRepository zoomMeetingRepository;
    private final ZoomParticipantRepository zoomParticipantRepository;
    private final ZoomAttendanceSessionRepository zoomAttendanceSessionRepository;

    public ZoomMeetingService(ZoomProperties zoomProperties,
                              ZoomApiClient zoomApiClient,
                              ZoomMeetingRepository zoomMeetingRepository,
                              ZoomParticipantRepository zoomParticipantRepository,
                              ZoomAttendanceSessionRepository zoomAttendanceSessionRepository) {
        this.zoomProperties = zoomProperties;
        this.zoomApiClient = zoomApiClient;
        this.zoomMeetingRepository = zoomMeetingRepository;
        this.zoomParticipantRepository = zoomParticipantRepository;
        this.zoomAttendanceSessionRepository = zoomAttendanceSessionRepository;
    }

    private int resolveDurationMinutes(LiveSession session) {
        if (session.getScheduledAt() != null && session.getEndTime() != null
                && session.getEndTime().isAfter(session.getScheduledAt())) {
            long minutes = Duration.between(session.getScheduledAt(), session.getEndTime()).toMinutes();
            return (int) Math.max(15, minutes);
        }
        return 60;
    }

    // Not @Transactional: always called from within LiveSessionService.create()'s own transaction
    // and wrapped in a try/catch there. If this were transactional, a Zoom API failure would mark
    // the shared transaction rollback-only even though the caller swallows the exception, causing
    // an UnexpectedRollbackException (surfacing as a 500) once the caller's transaction commits.
    public ZoomMeeting createForSession(LiveSession session) {
        if (!zoomProperties.isConfigured()) {
            throw new BadRequestException("ZOOM_NOT_CONFIGURED",
                    "Zoom integration is not configured on the server (missing account/client credentials or host email). " +
                    "Set ZOOM_ACCOUNT_ID, ZOOM_CLIENT_ID, ZOOM_CLIENT_SECRET, ZOOM_HOST_EMAIL and ZOOM_ENABLED=true.");
        }
        int durationMinutes = resolveDurationMinutes(session);
        var created = zoomApiClient.createMeeting(session.getTitle(), session.getScheduledAt(), durationMinutes);

        ZoomMeeting meeting = new ZoomMeeting();
        meeting.setSession(session);
        meeting.setZoomMeetingId(created.zoomMeetingId());
        meeting.setTopic(created.topic());
        meeting.setJoinUrl(created.joinUrl());
        meeting.setStartUrl(created.startUrl());
        meeting.setPassword(created.password());
        meeting.setHostEmail(zoomProperties.getHostEmail());
        meeting.setHostZoomUserId(created.hostId());
        meeting.setDurationMinutes(durationMinutes);
        meeting.setZoomScheduledStart(session.getScheduledAt());
        return zoomMeetingRepository.save(meeting);
    }

    @Transactional
    public void syncForSessionUpdate(LiveSession session, ZoomMeeting meeting) {
        if (meeting == null || !zoomProperties.isConfigured()) {
            return;
        }
        try {
            int durationMinutes = resolveDurationMinutes(session);
            zoomApiClient.updateMeeting(meeting.getZoomMeetingId(), session.getTitle(), session.getScheduledAt(), durationMinutes);
            meeting.setTopic(session.getTitle());
            meeting.setDurationMinutes(durationMinutes);
            meeting.setZoomScheduledStart(session.getScheduledAt());
            zoomMeetingRepository.save(meeting);
        } catch (Exception e) {
            // Best-effort: don't block the OneTutor-side session update if Zoom's API hiccups.
            log.warn("[Zoom] Failed to sync meeting #{} after session update: {}", meeting.getZoomMeetingId(), e.getMessage());
        }
    }

    @Transactional
    public void deleteForSession(ZoomMeeting meeting) {
        if (meeting == null) {
            return;
        }
        if (zoomProperties.isConfigured()) {
            try {
                zoomApiClient.deleteMeeting(meeting.getZoomMeetingId());
            } catch (Exception e) {
                log.warn("[Zoom] Failed to delete meeting #{} on Zoom's side (best-effort, removing our own record regardless): {}",
                        meeting.getZoomMeetingId(), e.getMessage());
            }
        }
        // Always drop our own bookkeeping row, independent of whether the Zoom-side call
        // succeeded, so findBySession/getJoinUrlForSession stop pointing at it (e.g. when a
        // session switches to a manually-supplied link that must take over as the join URL).
        zoomMeetingRepository.delete(meeting);
    }

    /**
     * Finds or creates the student's {@link ZoomParticipant} row for this meeting, registering
     * them with Zoom (if not already registered) so their join carries a registrant_id. Returns
     * the personalized join URL, falling back to the meeting's generic join URL if registration
     * fails (e.g. Zoom API hiccup) so the student can still attempt to join.
     */
    @Transactional
    public String ensureRegistrantJoinUrl(ZoomMeeting meeting, User student) {
        ZoomParticipant participant = zoomParticipantRepository
                .findByZoomMeetingIdAndStudentId(meeting.getId(), student.getId())
                .orElseGet(() -> {
                    ZoomParticipant p = new ZoomParticipant();
                    p.setZoomMeeting(meeting);
                    p.setStudent(student);
                    p.setParticipantEmail(student.getEmail());
                    p.setParticipantName(student.getName());
                    return p;
                });

        if (participant.getRegistrantId() != null && !participant.getRegistrantId().isBlank()) {
            if (participant.getPersonalJoinUrl() != null && !participant.getPersonalJoinUrl().isBlank()) {
                return participant.getPersonalJoinUrl();
            }
            return meeting.getJoinUrl();
        }

        if (!zoomProperties.isConfigured()) {
            // Zoom not configured yet (e.g. local dev) — fall back to the plain join URL so the
            // UI still has something to show; attendance just won't be registrant-matched.
            zoomParticipantRepository.save(participant);
            return meeting.getJoinUrl();
        }

        try {
            String[] nameParts = splitName(student.getName());
            var registrant = zoomApiClient.addRegistrant(meeting.getZoomMeetingId(), student.getEmail(), nameParts[0], nameParts[1]);
            participant.setRegistrantId(registrant.registrantId());
            participant.setPersonalJoinUrl(registrant.joinUrl());
            participant.setMatchMethod(ZoomParticipantMatchMethod.REGISTRANT_ID);
            zoomParticipantRepository.save(participant);
            return registrant.joinUrl() != null ? registrant.joinUrl() : meeting.getJoinUrl();
        } catch (Exception e) {
            log.warn("[Zoom] Failed to register student #{} for meeting #{}, falling back to generic join URL: {}",
                    student.getId(), meeting.getZoomMeetingId(), e.getMessage());
            zoomParticipantRepository.save(participant);
            return meeting.getJoinUrl();
        }
    }

    private String[] splitName(String fullName) {
        if (fullName == null || fullName.isBlank()) {
            return new String[]{"Student", ""};
        }
        String trimmed = fullName.trim();
        int idx = trimmed.indexOf(' ');
        if (idx < 0) {
            return new String[]{trimmed, ""};
        }
        return new String[]{trimmed.substring(0, idx), trimmed.substring(idx + 1).trim()};
    }

    /**
     * Creates a one-off Zoom meeting not tied to any OneTutor session (no ZoomMeeting row is
     * persisted) — used by the admin's "Generate Zoom Link" button so the resulting join link can
     * be reviewed/edited before the session itself is saved, same as pasting any other manual
     * meeting link. Attendance isn't tracked for sessions created this way, exactly like any other
     * manually-supplied link.
     */
    public ZoomApiClient.CreatedMeeting generateStandaloneMeeting(String topic, Instant startTime, Instant endTime) {
        if (!zoomProperties.isConfigured()) {
            throw new BadRequestException("ZOOM_NOT_CONFIGURED",
                    "Zoom integration is not configured on the server (missing account/client credentials or host email).");
        }
        int durationMinutes = 60;
        if (startTime != null && endTime != null && endTime.isAfter(startTime)) {
            durationMinutes = (int) Math.max(15, Duration.between(startTime, endTime).toMinutes());
        }
        return zoomApiClient.createMeeting(topic, startTime != null ? startTime : Instant.now(), durationMinutes);
    }

    /** The Zoom meeting backing this session, if one was created (absent for legacy/pre-Zoom sessions). */
    public Optional<ZoomMeeting> findBySession(LiveSession session) {
        return zoomMeetingRepository.findBySessionId(session.getId());
    }

    /**
     * The best join URL to show for a session in list/summary views: the Zoom meeting's generic
     * join URL when one exists, else whatever legacy meeting URL is stored on the session itself
     * (pre-Zoom-migration sessions, or Zoom not configured on this environment).
     */
    public String getJoinUrlForSession(LiveSession session) {
        return findBySession(session)
                .map(ZoomMeeting::getJoinUrl)
                .filter(url -> url != null && !url.isBlank())
                .orElse(session.getMeetingUrl());
    }

    public long getLiveParticipantCount(Long zoomMeetingId) {
        return zoomAttendanceSessionRepository.countLiveParticipants(zoomMeetingId);
    }
}
