package com.onetutor.live.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.onetutor.common.exceptions.BadRequestException;
import com.onetutor.config.ZoomProperties;
import com.onetutor.live.entity.*;
import com.onetutor.live.repository.ZoomAttendanceSessionRepository;
import com.onetutor.live.repository.ZoomMeetingRepository;
import com.onetutor.live.repository.ZoomParticipantRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.HexFormat;
import java.util.Map;
import java.util.Optional;

/**
 * Handles incoming Zoom webhook deliveries: the one-time endpoint.url_validation challenge,
 * signature verification, and the four subscribed meeting/participant lifecycle events.
 * Modeled directly on RazorpayService.handleWebhook()'s structure (raw-body HMAC verification +
 * idempotent upserts), adapted to Zoom's v0 signature scheme and event shapes.
 */
@Service
public class ZoomWebhookService {

    private static final Logger log = LoggerFactory.getLogger(ZoomWebhookService.class);

    private final ZoomProperties zoomProperties;
    private final ObjectMapper objectMapper;
    private final ZoomMeetingRepository zoomMeetingRepository;
    private final ZoomParticipantRepository zoomParticipantRepository;
    private final ZoomAttendanceSessionRepository zoomAttendanceSessionRepository;
    private final ZoomAttendanceFinalizationService finalizationService;

    public ZoomWebhookService(ZoomProperties zoomProperties,
                              ObjectMapper objectMapper,
                              ZoomMeetingRepository zoomMeetingRepository,
                              ZoomParticipantRepository zoomParticipantRepository,
                              ZoomAttendanceSessionRepository zoomAttendanceSessionRepository,
                              ZoomAttendanceFinalizationService finalizationService) {
        this.zoomProperties = zoomProperties;
        this.objectMapper = objectMapper;
        this.zoomMeetingRepository = zoomMeetingRepository;
        this.zoomParticipantRepository = zoomParticipantRepository;
        this.zoomAttendanceSessionRepository = zoomAttendanceSessionRepository;
        this.finalizationService = finalizationService;
    }

    /** Returns the JSON body to send back (non-null only for the url_validation challenge). */
    @Transactional
    public Map<String, Object> handleWebhook(String rawBody, String signatureHeader, String timestampHeader) {
        JsonNode root;
        try {
            root = objectMapper.readTree(rawBody);
        } catch (Exception e) {
            throw new BadRequestException("INVALID_PAYLOAD", "Could not parse Zoom webhook payload");
        }

        String event = root.path("event").asText("");

        // Zoom's one-time (and periodically repeated) URL validation challenge arrives with no
        // signature headers at all — must be handled before any signature check.
        if ("endpoint.url_validation".equals(event)) {
            return handleUrlValidation(root);
        }

        if (!zoomProperties.isWebhookConfigured()) {
            throw new BadRequestException("WEBHOOK_NOT_CONFIGURED", "Zoom webhook secret token is not configured on the server");
        }
        if (signatureHeader == null || signatureHeader.isBlank() || timestampHeader == null || timestampHeader.isBlank()) {
            throw new BadRequestException("SIGNATURE_REQUIRED", "x-zm-signature / x-zm-request-timestamp headers are required");
        }
        if (!verifySignature(rawBody, timestampHeader, signatureHeader)) {
            log.warn("[Zoom] Webhook signature verification failed for event '{}'", event);
            throw new BadRequestException("INVALID_SIGNATURE", "Zoom webhook signature verification failed");
        }

        JsonNode payloadObject = root.path("payload").path("object");

        switch (event) {
            case "meeting.started" -> handleMeetingStarted(payloadObject);
            case "meeting.ended" -> handleMeetingEnded(payloadObject);
            case "meeting.participant_joined" -> handleParticipantJoined(payloadObject);
            case "meeting.participant_left" -> handleParticipantLeft(payloadObject);
            default -> log.info("[Zoom] Webhook received unhandled event '{}' — no action taken", event);
        }
        return null;
    }

    private Map<String, Object> handleUrlValidation(JsonNode root) {
        if (!zoomProperties.isWebhookConfigured()) {
            throw new BadRequestException("WEBHOOK_NOT_CONFIGURED", "ZOOM_WEBHOOK_SECRET_TOKEN is not set on the server");
        }
        String plainToken = root.path("payload").path("plainToken").asText("");
        String encryptedToken = hmacHex(plainToken, zoomProperties.getWebhookSecretToken());
        return Map.of("plainToken", plainToken, "encryptedToken", encryptedToken);
    }

    private boolean verifySignature(String rawBody, String timestamp, String signatureHeader) {
        try {
            String message = "v0:" + timestamp + ":" + rawBody;
            String expected = "v0=" + hmacHex(message, zoomProperties.getWebhookSecretToken());
            return MessageDigest.isEqual(expected.getBytes(StandardCharsets.UTF_8), signatureHeader.getBytes(StandardCharsets.UTF_8));
        } catch (Exception e) {
            log.error("[Zoom] Webhook signature computation error: {}", e.getMessage());
            return false;
        }
    }

    private String hmacHex(String message, String secret) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            byte[] hash = mac.doFinal(message.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(hash);
        } catch (Exception e) {
            throw new RuntimeException("HMAC computation failed", e);
        }
    }

    private Optional<ZoomMeeting> findMeeting(JsonNode payloadObject) {
        long zoomMeetingId = payloadObject.path("id").asLong(0);
        if (zoomMeetingId == 0) {
            return Optional.empty();
        }
        return zoomMeetingRepository.findByZoomMeetingId(zoomMeetingId);
    }

    private void handleMeetingStarted(JsonNode payloadObject) {
        findMeeting(payloadObject).ifPresent(meeting -> {
            meeting.setStatus(ZoomMeetingStatus.STARTED);
            if (meeting.getActualStartTime() == null) {
                meeting.setActualStartTime(Instant.now());
            }
            zoomMeetingRepository.save(meeting);
        });
    }

    private void handleMeetingEnded(JsonNode payloadObject) {
        findMeeting(payloadObject).ifPresent(meeting -> {
            meeting.setStatus(ZoomMeetingStatus.ENDED);
            meeting.setActualEndTime(Instant.now());
            zoomMeetingRepository.save(meeting);

            // Best-effort inline finalize so attendance shows up quickly; the scheduled job is
            // the safety net if this call fails (Zoom API hiccup, report not ready yet, etc).
            try {
                finalizationService.finalize(meeting);
            } catch (Exception e) {
                log.warn("[Zoom] Inline attendance finalization failed for meeting #{}, scheduled job will retry: {}",
                        meeting.getZoomMeetingId(), e.getMessage());
            }
        });
    }

    private void handleParticipantJoined(JsonNode payloadObject) {
        findMeeting(payloadObject).ifPresent(meeting -> {
            JsonNode p = payloadObject.path("participant");
            String joinInstanceId = resolveJoinInstanceId(p);
            if (joinInstanceId == null || joinInstanceId.isBlank()) {
                log.warn("[Zoom] participant_joined event missing both participant.id and participant.user_id for meeting #{}, skipping", meeting.getZoomMeetingId());
                return;
            }
            // Idempotent: Zoom may redeliver the same event.
            if (zoomAttendanceSessionRepository.findByZoomJoinInstanceId(joinInstanceId).isPresent()) {
                return;
            }

            ZoomParticipant participant = resolveParticipant(meeting, p);

            ZoomAttendanceSession session = new ZoomAttendanceSession();
            session.setZoomParticipant(participant);
            session.setZoomJoinInstanceId(joinInstanceId);
            Instant joinTime = parseEpochOrIso(p.path("join_time").asText(null));
            session.setJoinTime(joinTime != null ? joinTime : Instant.now());
            session.setSource(ZoomAttendanceSource.WEBHOOK);
            zoomAttendanceSessionRepository.save(session);
        });
    }

    private void handleParticipantLeft(JsonNode payloadObject) {
        findMeeting(payloadObject).ifPresent(meeting -> {
            JsonNode p = payloadObject.path("participant");
            String joinInstanceId = resolveJoinInstanceId(p);
            Instant leaveTime = parseEpochOrIso(p.path("leave_time").asText(null));
            if (leaveTime == null) {
                leaveTime = Instant.now();
            }

            if (joinInstanceId != null && !joinInstanceId.isBlank()) {
                var existing = zoomAttendanceSessionRepository.findByZoomJoinInstanceId(joinInstanceId);
                if (existing.isPresent()) {
                    ZoomAttendanceSession session = existing.get();
                    if (session.getLeaveTime() == null) {
                        session.setLeaveTime(leaveTime);
                        session.setDurationSeconds((int) Math.max(0, leaveTime.getEpochSecond() - session.getJoinTime().getEpochSecond()));
                        zoomAttendanceSessionRepository.save(session);
                    }
                    return;
                }
            }

            // Leave arrived without a matching join (e.g. missed join webhook) — record what we
            // know; the Report API reconciliation pass will fill in the accurate join time later.
            ZoomParticipant participant = resolveParticipant(meeting, p);
            ZoomAttendanceSession session = new ZoomAttendanceSession();
            session.setZoomParticipant(participant);
            session.setZoomJoinInstanceId(joinInstanceId);
            session.setJoinTime(leaveTime);
            session.setLeaveTime(leaveTime);
            session.setDurationSeconds(0);
            session.setSource(ZoomAttendanceSource.WEBHOOK);
            zoomAttendanceSessionRepository.save(session);
        });
    }

    /**
     * The per-join-instance identifier for a webhook's participant object. Zoom only populates
     * participant.id for participants who are logged-in Zoom users within the host's own account;
     * for guest joins (virtually every student, since they aren't Zoom-account members of the
     * host's org) that field is blank and participant.user_id is the one actually populated.
     */
    private String resolveJoinInstanceId(JsonNode p) {
        String id = p.path("id").asText(null);
        if (id != null && !id.isBlank()) {
            return id;
        }
        return p.path("user_id").asText(null);
    }

    /** Resolves (find-or-create) the participant identity for a webhook's participant object. */
    private ZoomParticipant resolveParticipant(ZoomMeeting meeting, JsonNode p) {
        String registrantId = p.path("registrant_id").asText(null);
        String email = p.path("email").asText(null);
        String name = p.path("user_name").asText(null);
        String zoomUserId = p.path("user_id").asText(null);

        if (registrantId != null && !registrantId.isBlank()) {
            var byRegistrant = zoomParticipantRepository.findByZoomMeetingIdAndRegistrantId(meeting.getId(), registrantId);
            if (byRegistrant.isPresent()) {
                return touchParticipant(byRegistrant.get(), name, email, zoomUserId);
            }
        }
        if (email != null && !email.isBlank()) {
            var unmatchedByEmail = zoomParticipantRepository.findUnmatchedByMeetingIdAndEmail(meeting.getId(), email);
            if (!unmatchedByEmail.isEmpty()) {
                return touchParticipant(unmatchedByEmail.get(0), name, email, zoomUserId);
            }
        }

        ZoomParticipant participant = new ZoomParticipant();
        participant.setZoomMeeting(meeting);
        participant.setRegistrantId(registrantId);
        participant.setParticipantEmail(email);
        participant.setParticipantName(name);
        participant.setZoomParticipantUserId(zoomUserId);
        participant.setMatched(false);
        participant.setMatchMethod(registrantId != null && !registrantId.isBlank()
                ? ZoomParticipantMatchMethod.REGISTRANT_ID : ZoomParticipantMatchMethod.UNMATCHED);
        return zoomParticipantRepository.save(participant);
    }

    private ZoomParticipant touchParticipant(ZoomParticipant participant, String name, String email, String zoomUserId) {
        if (name != null && !name.isBlank()) participant.setParticipantName(name);
        if (email != null && !email.isBlank()) participant.setParticipantEmail(email);
        if (zoomUserId != null && !zoomUserId.isBlank()) participant.setZoomParticipantUserId(zoomUserId);
        return zoomParticipantRepository.save(participant);
    }

    private Instant parseEpochOrIso(String raw) {
        if (raw == null || raw.isBlank()) return null;
        try {
            return Instant.parse(raw);
        } catch (Exception e) {
            try {
                return Instant.ofEpochMilli(Long.parseLong(raw));
            } catch (Exception ignored) {
                return null;
            }
        }
    }
}
