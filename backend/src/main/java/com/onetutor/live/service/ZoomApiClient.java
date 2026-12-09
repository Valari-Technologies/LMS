package com.onetutor.live.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.onetutor.common.exceptions.BadRequestException;
import com.onetutor.config.ZoomProperties;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.Map;

/**
 * Thin wrapper around Zoom's REST API using Server-to-Server OAuth, mirroring the plain
 * {@link java.net.http.HttpClient} approach already used by RazorpayService — no extra HTTP
 * client dependency needed. Every call here is best-effort-logged and throws BadRequestException
 * on failure so callers can decide whether to surface or swallow the error.
 */
@Component
public class ZoomApiClient {

    private static final Logger log = LoggerFactory.getLogger(ZoomApiClient.class);
    private static final String OAUTH_URL = "https://zoom.us/oauth/token";
    private static final String API_BASE = "https://api.zoom.us/v2";

    private final ZoomProperties zoomProperties;
    private final ObjectMapper objectMapper;
    private final HttpClient httpClient;

    private volatile String cachedToken;
    private volatile Instant cachedTokenExpiry = Instant.EPOCH;

    public ZoomApiClient(ZoomProperties zoomProperties, ObjectMapper objectMapper) {
        this.zoomProperties = zoomProperties;
        this.objectMapper = objectMapper;
        this.httpClient = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(10))
                .build();
    }

    /** Server-to-Server OAuth access token, cached in-memory with a 5-minute expiry buffer. */
    private synchronized String getAccessToken() {
        if (cachedToken != null && Instant.now().isBefore(cachedTokenExpiry)) {
            return cachedToken;
        }
        String authHeader = "Basic " + Base64.getEncoder().encodeToString(
                (zoomProperties.getClientId() + ":" + zoomProperties.getClientSecret()).getBytes(StandardCharsets.UTF_8));
        String url = OAUTH_URL + "?grant_type=account_credentials&account_id=" + zoomProperties.getAccountId();

        HttpRequest request = HttpRequest.newBuilder()
                .uri(URI.create(url))
                .header("Authorization", authHeader)
                .POST(HttpRequest.BodyPublishers.noBody())
                .build();

        try {
            HttpResponse<String> response = httpClient.send(request, HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() != 200) {
                throw new RuntimeException("Zoom OAuth token request failed: " + response.statusCode() + " " + response.body());
            }
            JsonNode root = objectMapper.readTree(response.body());
            String token = root.path("access_token").asText(null);
            int expiresIn = root.path("expires_in").asInt(3600);
            if (token == null) {
                throw new RuntimeException("Zoom OAuth response missing access_token");
            }
            cachedToken = token;
            cachedTokenExpiry = Instant.now().plusSeconds(Math.max(60, expiresIn - 300));
            return token;
        } catch (Exception e) {
            log.error("[Zoom] Failed to obtain Server-to-Server OAuth token: {}", e.getMessage());
            throw new BadRequestException("ZOOM_AUTH_FAILED", "Could not authenticate with Zoom: " + e.getMessage());
        }
    }

    private HttpRequest.Builder authedRequest(String path) {
        return HttpRequest.newBuilder()
                .uri(URI.create(API_BASE + path))
                .header("Authorization", "Bearer " + getAccessToken())
                .header("Content-Type", "application/json");
    }

    private JsonNode send(HttpRequest request, String action) {
        try {
            HttpResponse<String> response = httpClient.send(request, HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() >= 200 && response.statusCode() < 300) {
                if (response.body() == null || response.body().isBlank()) {
                    return objectMapper.createObjectNode();
                }
                return objectMapper.readTree(response.body());
            }
            log.error("[Zoom] {} failed: status={} body={}", action, response.statusCode(), response.body());
            throw new BadRequestException("ZOOM_API_ERROR", "Zoom API call (" + action + ") failed with status " + response.statusCode());
        } catch (BadRequestException e) {
            throw e;
        } catch (Exception e) {
            log.error("[Zoom] {} errored: {}", action, e.getMessage());
            throw new BadRequestException("ZOOM_API_ERROR", "Zoom API call (" + action + ") errored: " + e.getMessage());
        }
    }

    public record CreatedMeeting(Long zoomMeetingId, String topic, String joinUrl, String startUrl,
                                  String password, String hostId, Instant startTime, Integer durationMinutes) {}

    public CreatedMeeting createMeeting(String topic, Instant startTime, int durationMinutes) {
        Map<String, Object> settings = Map.of(
                "join_before_host", true,
                "approval_type", 0,
                "registrants_require_approval", false,
                "waiting_room", false,
                "registration_type", 1
        );
        Map<String, Object> body = Map.of(
                "topic", topic,
                "type", 2,
                "start_time", startTime.toString(),
                "duration", durationMinutes,
                "timezone", "UTC",
                "settings", settings
        );
        try {
            String json = objectMapper.writeValueAsString(body);
            HttpRequest request = authedRequest("/users/" + zoomProperties.getHostEmail() + "/meetings")
                    .POST(HttpRequest.BodyPublishers.ofString(json))
                    .build();
            JsonNode root = send(request, "createMeeting");
            return new CreatedMeeting(
                    root.path("id").asLong(),
                    root.path("topic").asText(topic),
                    root.path("join_url").asText(null),
                    root.path("start_url").asText(null),
                    root.path("password").asText(null),
                    root.path("host_id").asText(null),
                    startTime,
                    durationMinutes
            );
        } catch (BadRequestException e) {
            throw e;
        } catch (Exception e) {
            throw new BadRequestException("ZOOM_API_ERROR", "Failed to create Zoom meeting: " + e.getMessage());
        }
    }

    public void updateMeeting(Long zoomMeetingId, String topic, Instant startTime, int durationMinutes) {
        Map<String, Object> body = Map.of(
                "topic", topic,
                "start_time", startTime.toString(),
                "duration", durationMinutes,
                "timezone", "UTC"
        );
        try {
            String json = objectMapper.writeValueAsString(body);
            HttpRequest request = authedRequest("/meetings/" + zoomMeetingId)
                    .method("PATCH", HttpRequest.BodyPublishers.ofString(json))
                    .build();
            send(request, "updateMeeting");
        } catch (BadRequestException e) {
            throw e;
        } catch (Exception e) {
            throw new BadRequestException("ZOOM_API_ERROR", "Failed to update Zoom meeting: " + e.getMessage());
        }
    }

    public void deleteMeeting(Long zoomMeetingId) {
        HttpRequest request = authedRequest("/meetings/" + zoomMeetingId)
                .DELETE()
                .build();
        send(request, "deleteMeeting");
    }

    public record Registrant(String registrantId, String joinUrl) {}

    public Registrant addRegistrant(Long zoomMeetingId, String email, String firstName, String lastName) {
        Map<String, Object> body = Map.of(
                "email", email,
                "first_name", firstName == null || firstName.isBlank() ? "Student" : firstName,
                "last_name", lastName == null || lastName.isBlank() ? "" : lastName
        );
        try {
            String json = objectMapper.writeValueAsString(body);
            HttpRequest request = authedRequest("/meetings/" + zoomMeetingId + "/registrants")
                    .POST(HttpRequest.BodyPublishers.ofString(json))
                    .build();
            JsonNode root = send(request, "addRegistrant");
            return new Registrant(root.path("registrant_id").asText(null), root.path("join_url").asText(null));
        } catch (BadRequestException e) {
            throw e;
        } catch (Exception e) {
            throw new BadRequestException("ZOOM_API_ERROR", "Failed to register student for Zoom meeting: " + e.getMessage());
        }
    }

    public record ReportParticipant(String joinInstanceId, String registrantId, String userId, String name,
                                     String email, Instant joinTime, Instant leaveTime, Integer durationSeconds) {}

    /** Authoritative post-meeting participant list (one row per join/leave instance), paginated. */
    public List<ReportParticipant> getPastMeetingParticipants(Long zoomMeetingId) {
        List<ReportParticipant> results = new ArrayList<>();
        String nextPageToken = "";
        do {
            String path = "/report/meetings/" + zoomMeetingId + "/participants?page_size=300"
                    + (nextPageToken.isBlank() ? "" : "&next_page_token=" + nextPageToken);
            HttpRequest request = authedRequest(path).GET().build();
            JsonNode root = send(request, "getPastMeetingParticipants");
            for (JsonNode p : root.path("participants")) {
                results.add(new ReportParticipant(
                        p.path("id").asText(null),
                        p.path("registrant_id").asText(null),
                        p.path("user_id").asText(null),
                        p.path("name").asText(null),
                        p.path("user_email").asText(null),
                        parseInstant(p.path("join_time").asText(null)),
                        parseInstant(p.path("leave_time").asText(null)),
                        p.has("duration") ? p.path("duration").asInt() : null
                ));
            }
            nextPageToken = root.path("next_page_token").asText("");
        } while (!nextPageToken.isBlank());
        return results;
    }

    private Instant parseInstant(String iso) {
        if (iso == null || iso.isBlank()) return null;
        try {
            return Instant.parse(iso);
        } catch (Exception e) {
            return null;
        }
    }
}
