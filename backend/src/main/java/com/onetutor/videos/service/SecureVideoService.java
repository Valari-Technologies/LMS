package com.onetutor.videos.service;

import com.onetutor.batches.service.TrainerScopeService;
import com.onetutor.common.exceptions.BadRequestException;
import com.onetutor.common.exceptions.ForbiddenException;
import com.onetutor.common.exceptions.NotFoundException;
import com.onetutor.common.exceptions.UnauthorizedException;
import com.onetutor.config.JwtProperties;
import com.onetutor.contents.entity.Content;
import com.onetutor.contents.entity.ContentStatus;
import com.onetutor.contents.entity.ContentType;
import com.onetutor.contents.repository.ContentRepository;
import com.onetutor.enrollment.entity.Enrollment;
import com.onetutor.enrollment.entity.EnrollmentStatus;
import com.onetutor.enrollment.repository.EnrollmentRepository;
import com.onetutor.enrollment.service.EnrollmentService;
import com.onetutor.live.entity.LiveSession;
import com.onetutor.live.entity.SessionRecording;
import com.onetutor.live.repository.SessionRecordingRepository;
import com.onetutor.media.entity.MediaAsset;
import com.onetutor.media.repository.MediaAssetRepository;
import com.onetutor.media.service.CloudinaryService;
import com.onetutor.media.service.MediaService;
import com.onetutor.media.service.StorageService;
import com.onetutor.progress.service.ProgressService;
import com.onetutor.sections.entity.SectionStatus;
import com.onetutor.users.entity.User;
import com.onetutor.users.entity.UserRole;
import com.onetutor.users.repository.UserRepository;
import com.onetutor.videos.dto.SecureVideoAuthorizationResponse;
import io.jsonwebtoken.Claims;
import io.jsonwebtoken.ExpiredJwtException;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.Resource;
import org.springframework.http.HttpHeaders;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

import javax.crypto.Mac;
import javax.crypto.SecretKey;
import javax.crypto.spec.SecretKeySpec;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.Date;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Generates short-lived playback authorizations and proxies encrypted/authenticated HLS
 * manifests, segments, and range-seekable video bytes without ever exposing Cloudinary
 * secrets, permanent URLs, or upstream redirects to the browser.
 */
@Service
public class SecureVideoService {

    private static final Logger log = LoggerFactory.getLogger(SecureVideoService.class);
    private static final String PLAYBACK_PURPOSE = "VIDEO_PLAYBACK";
    private static final Pattern HLS_URI_ATTR_PATTERN = Pattern.compile("URI=\"([^\"]+)\"");
    private static final Pattern MEDIA_ASSET_REF_PATTERN = Pattern.compile("(?:/media/files/|secure-video://media/)(\\d+)");

    private final SecretKey signingKey;
    private final long playbackTokenTtlSeconds;
    private final ContentRepository contentRepository;
    private final SessionRecordingRepository sessionRecordingRepository;
    private final MediaAssetRepository mediaAssetRepository;
    private final UserRepository userRepository;
    private final EnrollmentRepository enrollmentRepository;
    private final EnrollmentService enrollmentService;
    private final ProgressService progressService;
    private final TrainerScopeService trainerScopeService;
    private final CloudinaryService cloudinaryService;
    private final MediaService mediaService;
    private final StorageService storageService;
    private final HttpClient httpClient;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private PlatformTransactionManager transactionManager;

    public SecureVideoService(JwtProperties jwtProperties,
                              @Value("${app.video.playback-token-ttl-seconds:300}") long playbackTokenTtlSeconds,
                              ContentRepository contentRepository,
                              SessionRecordingRepository sessionRecordingRepository,
                              MediaAssetRepository mediaAssetRepository,
                              UserRepository userRepository,
                              EnrollmentRepository enrollmentRepository,
                              EnrollmentService enrollmentService,
                              ProgressService progressService,
                              TrainerScopeService trainerScopeService,
                              CloudinaryService cloudinaryService,
                              MediaService mediaService,
                              StorageService storageService) {
        this.signingKey = Keys.hmacShaKeyFor(jwtProperties.getSecret().getBytes(StandardCharsets.UTF_8));
        this.playbackTokenTtlSeconds = Math.max(30, playbackTokenTtlSeconds);
        this.contentRepository = contentRepository;
        this.sessionRecordingRepository = sessionRecordingRepository;
        this.mediaAssetRepository = mediaAssetRepository;
        this.userRepository = userRepository;
        this.enrollmentRepository = enrollmentRepository;
        this.enrollmentService = enrollmentService;
        this.progressService = progressService;
        this.trainerScopeService = trainerScopeService;
        this.cloudinaryService = cloudinaryService;
        this.mediaService = mediaService;
        this.storageService = storageService;
        this.httpClient = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(15))
                .followRedirects(HttpClient.Redirect.NORMAL)
                .build();
    }

    @Transactional(readOnly = true)
    public SecureVideoAuthorizationResponse authorizeLessonVideo(Long contentId, Long expectedCourseId, User caller) {
        User user = requireAuthenticatedActiveUser(caller);
        Content content = contentRepository.findById(contentId)
                .orElseThrow(() -> new NotFoundException("CONTENT_NOT_FOUND", "Lesson content not found"));

        assertLessonPlaybackAllowed(content, expectedCourseId, user);

        String externalUrl = resolveExternalOnlyUrl(content.getMediaReference());
        if (externalUrl != null) {
            return buildExternalResponse(user, "LESSON", contentId, externalUrl);
        }

        ResolvedBacking backing = resolveContentBacking(content);
        if (backing == null || backing.isEmpty()) {
            throw new NotFoundException("VIDEO_SOURCE_NOT_FOUND", "No playable video source configured for this lesson");
        }
        return issuePlaybackResponse(user, "LESSON", contentId, backing.hasHls());
    }

    @Transactional(readOnly = true)
    public SecureVideoAuthorizationResponse authorizeRecordingVideo(Long recordingId, Long expectedCourseId, User caller) {
        User user = requireAuthenticatedActiveUser(caller);
        SessionRecording recording = sessionRecordingRepository.findById(recordingId)
                .orElseThrow(() -> new NotFoundException("RECORDING_NOT_FOUND", "Session recording not found"));

        assertRecordingPlaybackAllowed(recording, expectedCourseId, user);

        String externalUrl = resolveExternalOnlyUrl(recording.getUrl());
        if (externalUrl != null) {
            return buildExternalResponse(user, "RECORDING", recordingId, externalUrl);
        }

        ResolvedBacking backing = resolveRecordingBacking(recording);
        if (backing == null || backing.isEmpty()) {
            throw new NotFoundException("VIDEO_SOURCE_NOT_FOUND", "No playable video source configured for this recording");
        }
        return issuePlaybackResponse(user, "RECORDING", recordingId, backing.hasHls());
    }

    @Transactional(readOnly = true)
    public SecureVideoAuthorizationResponse authorizeMediaVideo(Long mediaAssetId, User caller) {
        User user = requireAuthenticatedActiveUser(caller);
        if (!isStaffRole(user.getRole())) {
            throw new ForbiddenException("STAFF_REQUIRED", "Only staff members can preview raw media library videos");
        }
        MediaAsset asset = mediaAssetRepository.findById(mediaAssetId)
                .orElseThrow(() -> new NotFoundException("MEDIA_NOT_FOUND", "Media asset not found"));
        ResolvedBacking backing = resolveAssetBacking(asset);
        if (backing == null || backing.isEmpty()) {
            throw new NotFoundException("VIDEO_SOURCE_NOT_FOUND", "No playable video source configured for this asset");
        }
        return issuePlaybackResponse(user, "MEDIA", mediaAssetId, backing.hasHls());
    }

    public void streamMasterPlaylist(String playbackToken,
                                     String secFetchDest,
                                     HttpServletResponse response) throws IOException {
        rejectDirectDocumentNavigation(secFetchDest);
        PlaybackContext ctx = validateAndAuthorizeContext(playbackToken);
        if (ctx.backing().cloudinaryPublicId() == null || !cloudinaryService.isConfigured()) {
            response.sendError(HttpServletResponse.SC_NOT_FOUND, "HLS stream unavailable");
            return;
        }

        int signTtl = (int) Math.max(playbackTokenTtlSeconds, 300);
        String hlsUrl = cloudinaryService.generateSignedHlsUrl(ctx.backing().cloudinaryPublicId(), ctx.backing().deliveryType(), signTtl);
        if (hlsUrl == null || hlsUrl.isBlank()) {
            response.sendError(HttpServletResponse.SC_NOT_FOUND, "HLS manifest unavailable");
            return;
        }

        HttpResponse<String> upstream;
        try {
            HttpRequest upstreamReq = HttpRequest.newBuilder(URI.create(hlsUrl))
                    .GET()
                    .timeout(Duration.ofSeconds(20))
                    .build();
            upstream = httpClient.send(upstreamReq, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
        } catch (InterruptedException ie) {
            Thread.currentThread().interrupt();
            response.sendError(HttpServletResponse.SC_BAD_GATEWAY, "Interrupted fetching HLS stream");
            return;
        }

        if (upstream.statusCode() < 200 || upstream.statusCode() >= 300 || upstream.body() == null) {
            log.debug("[SecureVideo] HLS manifest status {} for publicId={}; caller can use /source fallback",
                    upstream.statusCode(), ctx.backing().cloudinaryPublicId());
            applyNoCacheSecurityHeaders(response);
            response.setStatus(HttpServletResponse.SC_NOT_FOUND);
            return;
        }

        String rewritten = rewriteHlsPlaylist(upstream.body(), hlsUrl, playbackToken);
        applyNoCacheSecurityHeaders(response);
        response.setStatus(HttpServletResponse.SC_OK);
        response.setContentType("application/vnd.apple.mpegurl");
        byte[] bytes = rewritten.getBytes(StandardCharsets.UTF_8);
        response.setContentLength(bytes.length);
        response.getOutputStream().write(bytes);
    }

    public void streamVariantOrSegment(String playbackToken,
                                       String encodedUrl,
                                       String signature,
                                       String secFetchDest,
                                       String rangeHeader,
                                       HttpServletRequest request,
                                       HttpServletResponse response) throws IOException {
        rejectDirectDocumentNavigation(secFetchDest);
        validateAndAuthorizeContext(playbackToken);

        if (encodedUrl == null || signature == null || !verifyHmac(playbackToken + ":" + encodedUrl, signature)) {
            throw new ForbiddenException("INVALID_STREAM_SIGNATURE", "Stream segment signature is invalid");
        }

        String rawUpstreamUrl = new String(Base64.getUrlDecoder().decode(encodedUrl), StandardCharsets.UTF_8);
        if (!rawUpstreamUrl.contains("cloudinary.com/")) {
            throw new ForbiddenException("DISALLOWED_UPSTREAM", "Disallowed upstream segment origin");
        }

        String signedUpstream = cloudinaryService.signCloudinaryVideoResourceUrl(rawUpstreamUrl);
        if (rawUpstreamUrl.toLowerCase().contains(".m3u8")) {
            try {
                HttpRequest upstreamReq = HttpRequest.newBuilder(URI.create(signedUpstream))
                        .GET()
                        .timeout(Duration.ofSeconds(20))
                        .build();
                HttpResponse<String> upstream = httpClient.send(upstreamReq, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
                if (upstream.statusCode() < 200 || upstream.statusCode() >= 300 || upstream.body() == null) {
                    response.sendError(upstream.statusCode());
                    return;
                }
                String rewritten = rewriteHlsPlaylist(upstream.body(), signedUpstream, playbackToken);
                applyNoCacheSecurityHeaders(response);
                response.setStatus(HttpServletResponse.SC_OK);
                response.setContentType("application/vnd.apple.mpegurl");
                byte[] bytes = rewritten.getBytes(StandardCharsets.UTF_8);
                response.setContentLength(bytes.length);
                response.getOutputStream().write(bytes);
                return;
            } catch (InterruptedException ie) {
                Thread.currentThread().interrupt();
                response.sendError(HttpServletResponse.SC_BAD_GATEWAY);
                return;
            }
        }

        proxyHttpMediaStream(signedUpstream, rangeHeader, "HEAD".equalsIgnoreCase(request.getMethod()), response);
    }

    public void streamSourceVideo(String playbackToken,
                                  String quality,
                                  String secFetchDest,
                                  String rangeHeader,
                                  HttpServletRequest request,
                                  HttpServletResponse response) throws IOException {
        rejectDirectDocumentNavigation(secFetchDest);
        PlaybackContext ctx = validateAndAuthorizeContext(playbackToken);
        boolean isHead = "HEAD".equalsIgnoreCase(request.getMethod());
        ResolvedBacking backing = ctx.backing();

        if (backing.cloudinaryPublicId() != null && cloudinaryService.isConfigured()) {
            String effectiveQuality = (quality != null && !quality.isBlank()) ? quality : "high";
            int signTtl = (int) Math.max(playbackTokenTtlSeconds, 300);
            String signedUrl = cloudinaryService.generateSignedVideoUrl(
                    backing.cloudinaryPublicId(), backing.cloudinaryFormat(), effectiveQuality, backing.deliveryType(), signTtl);
            if (signedUrl == null || signedUrl.isBlank()) {
                response.sendError(HttpServletResponse.SC_BAD_GATEWAY, "Failed to sign upstream video stream");
                return;
            }
            proxyHttpMediaStream(signedUrl, rangeHeader, isHead, response);
            return;
        }

        if (backing.httpUrl() != null && !backing.httpUrl().isBlank()) {
            proxyHttpMediaStream(backing.httpUrl(), rangeHeader, isHead, response);
            return;
        }

        Resource localRes = null;
        if (backing.mediaAssetId() != null) {
            localRes = mediaService.loadAsResource(backing.mediaAssetId());
        } else if (backing.localPath() != null) {
            localRes = storageService.loadAsResource(backing.localPath());
        }
        if (localRes == null || !localRes.exists() || !localRes.isReadable()) {
            response.sendError(HttpServletResponse.SC_NOT_FOUND, "Video resource not found");
            return;
        }
        streamLocalResourceWithRange(localRes, rangeHeader, isHead, response);
    }

    /**
     * Validates a playbackToken and confirms session & course enrollment eligibility.
     */
    public PlaybackContext validateAndAuthorizeContext(String playbackToken) {
        Claims claims;
        try {
            claims = Jwts.parser()
                    .verifyWith(signingKey)
                    .build()
                    .parseSignedClaims(playbackToken)
                    .getPayload();
        } catch (ExpiredJwtException ex) {
            throw new UnauthorizedException("PLAYBACK_TOKEN_EXPIRED", "Playback authorization has expired. Please refresh playback.");
        } catch (Exception ex) {
            throw new UnauthorizedException("INVALID_PLAYBACK_TOKEN", "Invalid video playback authorization token");
        }

        String purpose = claims.get("purpose", String.class);
        if (!PLAYBACK_PURPOSE.equals(purpose)) {
            throw new UnauthorizedException("INVALID_PLAYBACK_TOKEN", "Invalid token purpose");
        }

        Number uidNum = claims.get("uid", Number.class);
        String tokenSid = claims.get("sid", String.class);
        String rtype = claims.get("rtype", String.class);
        Number ridNum = claims.get("rid", Number.class);
        if (uidNum == null || tokenSid == null || rtype == null || ridNum == null) {
            throw new UnauthorizedException("INVALID_PLAYBACK_TOKEN", "Malformed playback authorization claims");
        }

        long resourceId = ridNum.longValue();
        if (transactionManager != null) {
            TransactionTemplate tx = new TransactionTemplate(transactionManager);
            tx.setReadOnly(true);
            return tx.execute(status -> authorizePlaybackResourceInTx(uidNum.longValue(), tokenSid, rtype, resourceId));
        }
        return authorizePlaybackResourceInTx(uidNum.longValue(), tokenSid, rtype, resourceId);
    }

    private PlaybackContext authorizePlaybackResourceInTx(Long userId, String tokenSid, String rtype, long resourceId) {
        User user = userRepository.findById(userId)
                .orElseThrow(() -> new UnauthorizedException("UNAUTHORIZED", "User account no longer active"));
        if (!user.isEnabled()) {
            throw new UnauthorizedException("UNAUTHORIZED", "Account disabled or suspended");
        }
        if (user.getActiveSessionId() == null || !user.getActiveSessionId().equals(tokenSid)) {
            throw new UnauthorizedException("SESSION_INVALIDATED", "Session has been logged out or superseded");
        }

        ResolvedBacking backing;
        if ("LESSON".equals(rtype)) {
            Content content = contentRepository.findById(resourceId)
                    .orElseThrow(() -> new NotFoundException("CONTENT_NOT_FOUND", "Lesson content not found"));
            assertLessonPlaybackAllowed(content, null, user);
            backing = resolveContentBacking(content);
        } else if ("RECORDING".equals(rtype)) {
            SessionRecording recording = sessionRecordingRepository.findById(resourceId)
                    .orElseThrow(() -> new NotFoundException("RECORDING_NOT_FOUND", "Session recording not found"));
            assertRecordingPlaybackAllowed(recording, null, user);
            backing = resolveRecordingBacking(recording);
        } else if ("MEDIA".equals(rtype)) {
            if (!isStaffRole(user.getRole())) {
                throw new ForbiddenException("STAFF_REQUIRED", "Only staff members can preview raw media library videos");
            }
            MediaAsset asset = mediaAssetRepository.findById(resourceId)
                    .orElseThrow(() -> new NotFoundException("MEDIA_NOT_FOUND", "Media asset not found"));
            backing = resolveAssetBacking(asset);
        } else {
            throw new UnauthorizedException("INVALID_PLAYBACK_TOKEN", "Unknown resource type");
        }

        return new PlaybackContext(user, rtype, resourceId, backing);
    }

    private void assertLessonPlaybackAllowed(Content content, Long expectedCourseId, User caller) {
        if (content.getSection() == null || content.getSection().getCourse() == null) {
            throw new NotFoundException("COURSE_NOT_FOUND", "Lesson does not belong to an active course");
        }
        Long actualCourseId = content.getSection().getCourse().getId();
        if (expectedCourseId != null && !actualCourseId.equals(expectedCourseId)) {
            throw new ForbiddenException("LESSON_COURSE_MISMATCH", "Requested lesson does not belong to this course");
        }
        if (content.getContentType() != ContentType.VIDEO) {
            throw new BadRequestException("NOT_A_VIDEO_LESSON", "Requested lesson does not contain video playback");
        }

        if (isStaffRole(caller.getRole())) {
            trainerScopeService.assertOwnsCourse(caller, actualCourseId);
            return;
        }

        // Student checks: active enrollment + published content + sequential completion guard
        enrollmentService.assertActiveEnrollment(caller, actualCourseId);
        if (content.getStatus() != ContentStatus.active || content.getSection().getStatus() != SectionStatus.active) {
            throw new ForbiddenException("CONTENT_UNAVAILABLE", "This lesson is not currently published for students");
        }
        progressService.assertContentUnlocked(content, caller);
    }

    private void assertRecordingPlaybackAllowed(SessionRecording recording, Long expectedCourseId, User caller) {
        LiveSession session = recording.getSession();
        if (session == null || session.getCourse() == null) {
            throw new NotFoundException("SESSION_NOT_FOUND", "Recording is not attached to an active live session");
        }
        Long actualCourseId = session.getCourse().getId();
        if (expectedCourseId != null && !actualCourseId.equals(expectedCourseId)) {
            throw new ForbiddenException("RECORDING_COURSE_MISMATCH", "Requested recording does not belong to this course");
        }

        if (isStaffRole(caller.getRole())) {
            if (session.getBatch() != null) {
                trainerScopeService.assertOwnsBatch(caller, session.getBatch());
            } else {
                trainerScopeService.assertOwnsCourse(caller, actualCourseId);
            }
            return;
        }

        if (recording.getStatus() != null && !"PUBLISHED".equalsIgnoreCase(recording.getStatus())) {
            throw new ForbiddenException("RECORDING_UNPUBLISHED", "This recording is not published yet");
        }

        enrollmentService.assertActiveEnrollment(caller, actualCourseId);
        Enrollment enrollment = enrollmentRepository
                .findByStudentIdAndCourseIdAndStatus(caller.getId(), actualCourseId, EnrollmentStatus.active)
                .orElseThrow(() -> new ForbiddenException("NOT_ENROLLED", "You are not enrolled in this course"));

        String planType = enrollment.getPlanType() != null ? enrollment.getPlanType() : "FULL_ACCESS";
        if ("LIVE_ONLY".equalsIgnoreCase(planType)) {
            throw new ForbiddenException("PLAN_RESTRICTED",
                    "Your current plan (Live Sessions Only) does not include recording playback.");
        }

        if (session.isScoped()) {
            Long studentBatchId = enrollment.getBatch() != null ? enrollment.getBatch().getId() : null;
            if (!session.isOpenToBatch(studentBatchId)) {
                throw new ForbiddenException("BATCH_MISMATCH",
                        "This recording is not available to your batch" +
                        (session.getBatch() != null ? " (" + session.getBatch().getName() + ")" : "") + ".");
            }
        }
    }

    private SecureVideoAuthorizationResponse issuePlaybackResponse(User user, String rtype, Long resourceId, boolean hasHls) {
        Instant now = Instant.now();
        Instant expiresAt = now.plusSeconds(playbackTokenTtlSeconds);
        String sid = user.getActiveSessionId();
        if (sid == null || sid.isBlank()) {
            throw new UnauthorizedException("SESSION_INVALIDATED", "Session has expired. Please sign in again.");
        }

        String token = Jwts.builder()
                .subject(user.getEmail())
                .claim("purpose", PLAYBACK_PURPOSE)
                .claim("uid", user.getId())
                .claim("sid", sid)
                .claim("rtype", rtype)
                .claim("rid", resourceId)
                .issuedAt(Date.from(now))
                .expiration(Date.from(expiresAt))
                .signWith(signingKey)
                .compact();

        String baseStreamPath = "/api/v1/videos/stream/" + token;
        String hlsUrl = hasHls ? (baseStreamPath + "/master.m3u8") : null;
        String fallbackUrl = baseStreamPath + "/source";
        String watermarkText = buildWatermarkText(user);

        return new SecureVideoAuthorizationResponse(
                token, hlsUrl, fallbackUrl, null,
                playbackTokenTtlSeconds, expiresAt,
                watermarkText, user.getEmail(), user.getId(),
                rtype, resourceId
        );
    }

    private SecureVideoAuthorizationResponse buildExternalResponse(User user, String rtype, Long resourceId, String externalUrl) {
        Instant expiresAt = Instant.now().plusSeconds(playbackTokenTtlSeconds);
        return new SecureVideoAuthorizationResponse(
                null, null, null, externalUrl,
                playbackTokenTtlSeconds, expiresAt,
                buildWatermarkText(user), user.getEmail(), user.getId(),
                rtype, resourceId
        );
    }

    private String buildWatermarkText(User user) {
        String email = user.getEmail() != null ? user.getEmail() : "student";
        return email + " • ID #" + user.getId();
    }

    private User requireAuthenticatedActiveUser(User caller) {
        if (caller == null || caller.getId() == null) {
            throw new UnauthorizedException("UNAUTHORIZED", "Authentication required for video playback");
        }
        User fresh = userRepository.findById(caller.getId())
                .orElseThrow(() -> new UnauthorizedException("UNAUTHORIZED", "Account not found"));
        if (!fresh.isEnabled()) {
            throw new UnauthorizedException("UNAUTHORIZED", "Account suspended or disabled");
        }
        return fresh;
    }

    private boolean isStaffRole(UserRole role) {
        return role == UserRole.admin
                || role == UserRole.super_admin
                || role == UserRole.content_creator
                || role == UserRole.readonly_admin
                || role == UserRole.trainer;
    }

    private void rejectDirectDocumentNavigation(String secFetchDest) {
        if ("document".equalsIgnoreCase(secFetchDest)) {
            throw new ForbiddenException("DIRECT_BROWSER_ACCESS_DENIED",
                    "Opening video stream URLs directly in a browser tab is prohibited.");
        }
    }

    private String resolveExternalOnlyUrl(String rawUrl) {
        if (rawUrl == null || rawUrl.isBlank()) return null;
        String lower = rawUrl.toLowerCase();
        if (lower.contains("youtube.com") || lower.contains("youtu.be") || lower.contains("vimeo.com")) {
            return rawUrl.trim();
        }
        return null;
    }

    /**
     * Maps the entity-level "access_mode" ("public"/"authenticated") to the Cloudinary
     * delivery "type" used when signing URLs ("upload"/"authenticated"). Un-migrated legacy
     * videos are still physically stored under Cloudinary's "upload" type, so signing them
     * as "authenticated" would target a resource variant that doesn't exist upstream.
     */
    private String deliveryTypeFromAccessMode(String accessMode) {
        return "authenticated".equalsIgnoreCase(accessMode) ? "authenticated" : "upload";
    }

    private ResolvedBacking resolveContentBacking(Content content) {
        if (content.getCloudinaryPublicId() != null && !content.getCloudinaryPublicId().isBlank()) {
            return new ResolvedBacking(content.getCloudinaryPublicId(), content.getCloudinaryFormat(), null, null, null,
                    deliveryTypeFromAccessMode(content.getAccessMode()));
        }
        return resolveRawBacking(content.getMediaReference(), null);
    }

    private ResolvedBacking resolveRecordingBacking(SessionRecording rec) {
        if (rec.getCloudinaryPublicId() != null && !rec.getCloudinaryPublicId().isBlank()) {
            return new ResolvedBacking(rec.getCloudinaryPublicId(), rec.getCloudinaryFormat(), null, null, null,
                    deliveryTypeFromAccessMode(rec.getAccessMode()));
        }
        if (rec.getMediaAsset() != null) {
            ResolvedBacking fromAsset = resolveAssetBacking(rec.getMediaAsset());
            if (fromAsset != null && !fromAsset.isEmpty()) {
                return fromAsset;
            }
        }
        return resolveRawBacking(rec.getUrl(), rec.getMediaAsset() != null ? rec.getMediaAsset().getId() : null);
    }

    private ResolvedBacking resolveAssetBacking(MediaAsset asset) {
        if (asset.getCloudinaryPublicId() != null && !asset.getCloudinaryPublicId().isBlank()) {
            return new ResolvedBacking(asset.getCloudinaryPublicId(), asset.getCloudinaryFormat(), asset.getId(), null, null,
                    deliveryTypeFromAccessMode(asset.getAccessMode()));
        }
        return resolveRawBacking(asset.getStoragePath(), asset.getId());
    }

    private ResolvedBacking resolveRawBacking(String ref, Long fallbackAssetId) {
        if (ref == null || ref.isBlank()) {
            return fallbackAssetId != null ? new ResolvedBacking(null, null, fallbackAssetId, null, null, "upload") : null;
        }
        String trimmed = ref.trim();
        if (trimmed.startsWith("cloudinary://")) {
            String withoutScheme = trimmed.substring("cloudinary://".length());
            int slash = withoutScheme.indexOf('/');
            String mode = slash > 0 ? withoutScheme.substring(0, slash) : "authenticated";
            String publicId = slash > 0 ? withoutScheme.substring(slash + 1) : withoutScheme;
            return new ResolvedBacking(publicId, null, fallbackAssetId, null, null, deliveryTypeFromAccessMode(mode));
        }
        if (trimmed.contains("cloudinary.com/") && cloudinaryService.isConfigured()) {
            var parsed = cloudinaryService.parseCloudinaryUrl(trimmed);
            if (parsed != null && parsed.get("public_id") != null && !parsed.get("public_id").isBlank()) {
                return new ResolvedBacking(parsed.get("public_id"), parsed.get("format"), fallbackAssetId, null, trimmed,
                        deliveryTypeFromAccessMode(parsed.getOrDefault("delivery_type", "upload")));
            }
        }
        Matcher assetMatcher = MEDIA_ASSET_REF_PATTERN.matcher(trimmed);
        if (assetMatcher.find()) {
            Long assetId = Long.parseLong(assetMatcher.group(1));
            var assetOpt = mediaAssetRepository.findById(assetId);
            if (assetOpt.isPresent()) {
                return resolveAssetBacking(assetOpt.get());
            }
        }
        if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
            return new ResolvedBacking(null, null, fallbackAssetId, null, trimmed, "upload");
        }
        return new ResolvedBacking(null, null, fallbackAssetId, trimmed, null, "upload");
    }

    private String rewriteHlsPlaylist(String manifestBody, String baseUrl, String playbackToken) {
        URI baseUri = URI.create(baseUrl);
        StringBuilder out = new StringBuilder();
        for (String line : manifestBody.split("\\r?\\n")) {
            String trimmed = line.trim();
            if (trimmed.isEmpty()) {
                continue;
            }
            if (trimmed.startsWith("#")) {
                if (trimmed.contains("URI=\"")) {
                    Matcher m = HLS_URI_ATTR_PATTERN.matcher(line);
                    StringBuffer sb = new StringBuffer();
                    while (m.find()) {
                        String resolved = resolveManifestTarget(baseUri, m.group(1));
                        String proxyUri = buildSignedAssetProxyUrl(playbackToken, resolved);
                        m.appendReplacement(sb, Matcher.quoteReplacement("URI=\"" + proxyUri + "\""));
                    }
                    m.appendTail(sb);
                    out.append(sb).append('\n');
                } else {
                    out.append(line).append('\n');
                }
            } else {
                String resolved = resolveManifestTarget(baseUri, trimmed);
                out.append(buildSignedAssetProxyUrl(playbackToken, resolved)).append('\n');
            }
        }
        return out.toString();
    }

    private String resolveManifestTarget(URI baseUri, String rawTarget) {
        if (rawTarget.startsWith("http://") || rawTarget.startsWith("https://")) {
            return rawTarget;
        }
        return baseUri.resolve(rawTarget).toString();
    }

    private String buildSignedAssetProxyUrl(String playbackToken, String upstreamUrl) {
        String encoded = Base64.getUrlEncoder().withoutPadding()
                .encodeToString(upstreamUrl.getBytes(StandardCharsets.UTF_8));
        String sig = computeHmac(playbackToken + ":" + encoded);
        return "/api/v1/videos/stream/" + playbackToken + "/asset?u="
                + URLEncoder.encode(encoded, StandardCharsets.UTF_8)
                + "&sig=" + URLEncoder.encode(sig, StandardCharsets.UTF_8);
    }

    private void proxyHttpMediaStream(String upstreamUrl,
                                      String rangeHeader,
                                      boolean isHead,
                                      HttpServletResponse response) throws IOException {
        HttpRequest.Builder reqBuilder = HttpRequest.newBuilder(URI.create(upstreamUrl))
                .timeout(Duration.ofSeconds(30));
        if (rangeHeader != null && !rangeHeader.isBlank()) {
            reqBuilder.header(HttpHeaders.RANGE, rangeHeader);
        }
        if (isHead) {
            reqBuilder.method("HEAD", HttpRequest.BodyPublishers.noBody());
        } else {
            reqBuilder.GET();
        }

        HttpResponse<InputStream> upstream;
        try {
            upstream = httpClient.send(reqBuilder.build(), HttpResponse.BodyHandlers.ofInputStream());
        } catch (InterruptedException ie) {
            Thread.currentThread().interrupt();
            response.sendError(HttpServletResponse.SC_BAD_GATEWAY, "Video stream interrupted");
            return;
        }

        int status = upstream.statusCode();
        if (status >= 400) {
            try (InputStream body = upstream.body()) {
                // drain/close
            }
            response.sendError(status == 404 ? HttpServletResponse.SC_NOT_FOUND : HttpServletResponse.SC_BAD_GATEWAY,
                    "Upstream video fetch failed (" + status + ")");
            return;
        }

        applyNoCacheSecurityHeaders(response);
        response.setStatus(status);

        String contentType = upstream.headers().firstValue(HttpHeaders.CONTENT_TYPE).orElse("video/mp4");
        response.setContentType(contentType);
        upstream.headers().firstValue(HttpHeaders.CONTENT_LENGTH)
                .ifPresent(len -> response.setHeader(HttpHeaders.CONTENT_LENGTH, len));
        upstream.headers().firstValue(HttpHeaders.CONTENT_RANGE)
                .ifPresent(cr -> response.setHeader(HttpHeaders.CONTENT_RANGE, cr));
        response.setHeader(HttpHeaders.ACCEPT_RANGES,
                upstream.headers().firstValue(HttpHeaders.ACCEPT_RANGES).orElse("bytes"));
        response.setHeader(HttpHeaders.CONTENT_DISPOSITION, "inline");

        try (InputStream in = upstream.body()) {
            if (!isHead && in != null) {
                OutputStream out = response.getOutputStream();
                in.transferTo(out);
                out.flush();
            }
        } catch (IOException clientAbort) {
            // Browser canceled byte-range request during scrub/seek — harmless
            log.debug("[SecureVideo] Client closed stream during playback: {}", clientAbort.getMessage());
        }
    }

    private void streamLocalResourceWithRange(Resource resource,
                                              String rangeHeader,
                                              boolean isHead,
                                              HttpServletResponse response) throws IOException {
        long fileLength = resource.contentLength();
        applyNoCacheSecurityHeaders(response);
        response.setContentType("video/mp4");
        response.setHeader(HttpHeaders.ACCEPT_RANGES, "bytes");
        response.setHeader(HttpHeaders.CONTENT_DISPOSITION, "inline");

        long start = 0;
        long end = fileLength - 1;
        boolean partial = false;
        if (rangeHeader != null && rangeHeader.startsWith("bytes=")) {
            partial = true;
            String spec = rangeHeader.substring("bytes=".length()).split(",")[0].trim();
            String[] parts = spec.split("-", -1);
            if (!parts[0].isEmpty()) {
                start = Long.parseLong(parts[0]);
            }
            if (parts.length > 1 && !parts[1].isEmpty()) {
                end = Long.parseLong(parts[1]);
            } else if (parts[0].isEmpty() && parts.length > 1 && !parts[1].isEmpty()) {
                long suffixLen = Long.parseLong(parts[1]);
                start = Math.max(0, fileLength - suffixLen);
                end = fileLength - 1;
            }
            if (start < 0 || start >= fileLength || end < start) {
                response.setStatus(HttpServletResponse.SC_REQUESTED_RANGE_NOT_SATISFIABLE);
                response.setHeader(HttpHeaders.CONTENT_RANGE, "bytes */" + fileLength);
                return;
            }
            end = Math.min(end, fileLength - 1);
            response.setStatus(HttpServletResponse.SC_PARTIAL_CONTENT);
            response.setHeader(HttpHeaders.CONTENT_RANGE, "bytes " + start + "-" + end + "/" + fileLength);
        } else {
            response.setStatus(HttpServletResponse.SC_OK);
        }

        long contentLen = end - start + 1;
        response.setHeader(HttpHeaders.CONTENT_LENGTH, String.valueOf(contentLen));
        if (isHead) return;

        try (InputStream in = resource.getInputStream()) {
            long skipped = 0;
            while (skipped < start) {
                long s = in.skip(start - skipped);
                if (s <= 0) break;
                skipped += s;
            }
            byte[] buf = new byte[65536];
            long remaining = contentLen;
            OutputStream out = response.getOutputStream();
            while (remaining > 0) {
                int read = in.read(buf, 0, (int) Math.min(buf.length, remaining));
                if (read == -1) break;
                out.write(buf, 0, read);
                remaining -= read;
            }
            out.flush();
        } catch (IOException ignored) {}
    }

    private void applyNoCacheSecurityHeaders(HttpServletResponse response) {
        response.setHeader(HttpHeaders.CACHE_CONTROL, "no-store, no-cache, must-revalidate, private");
        response.setHeader(HttpHeaders.PRAGMA, "no-cache");
        response.setHeader("X-Content-Type-Options", "nosniff");
    }

    private String computeHmac(String payload) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(signingKey.getEncoded(), "HmacSHA256"));
            byte[] digest = mac.doFinal(payload.getBytes(StandardCharsets.UTF_8));
            return Base64.getUrlEncoder().withoutPadding().encodeToString(digest);
        } catch (Exception e) {
            throw new IllegalStateException("Failed to sign stream segment", e);
        }
    }

    private boolean verifyHmac(String payload, String candidate) {
        String expected = computeHmac(payload);
        return MessageDigest.isEqual(
                expected.getBytes(StandardCharsets.UTF_8),
                candidate.getBytes(StandardCharsets.UTF_8));
    }

    public record ResolvedBacking(
            String cloudinaryPublicId,
            String cloudinaryFormat,
            Long mediaAssetId,
            String localPath,
            String httpUrl,
            String deliveryType
    ) {
        public boolean isEmpty() {
            return (cloudinaryPublicId == null || cloudinaryPublicId.isBlank())
                    && mediaAssetId == null
                    && (localPath == null || localPath.isBlank())
                    && (httpUrl == null || httpUrl.isBlank());
        }

        public boolean hasHls() {
            return cloudinaryPublicId != null && !cloudinaryPublicId.isBlank();
        }
    }

    public record PlaybackContext(
            User user,
            String resourceType,
            Long resourceId,
            ResolvedBacking backing
    ) {}
}
