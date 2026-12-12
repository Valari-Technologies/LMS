package com.onetutor.auth.service;

import org.springframework.http.ResponseCookie;
import org.springframework.stereotype.Component;

import java.time.Duration;

/**
 * Builds the httpOnly cookies that carry the access/refresh tokens. No Domain
 * attribute is set: a host-only cookie issued by api.onetutor.tech is still sent on
 * every request back to api.onetutor.tech regardless of which site's page made the
 * request (the same way any cross-origin credentialed API cookie works) — and
 * frontend/backend already share the registrable domain onetutor.tech, so
 * SameSite=Lax still allows it on normal fetch/XHR calls between them.
 */
@Component
public class AuthCookieService {

    public static final String ACCESS_COOKIE = "ot_at";
    public static final String REFRESH_COOKIE = "ot_rt";

    public ResponseCookie accessCookie(String token, long maxAgeSeconds) {
        return build(ACCESS_COOKIE, token, "/", maxAgeSeconds);
    }

    public ResponseCookie refreshCookie(String token, long maxAgeSeconds) {
        return build(REFRESH_COOKIE, token, "/api/v1/auth", maxAgeSeconds);
    }

    public ResponseCookie clearAccessCookie() {
        return build(ACCESS_COOKIE, "", "/", 0);
    }

    public ResponseCookie clearRefreshCookie() {
        return build(REFRESH_COOKIE, "", "/api/v1/auth", 0);
    }

    private ResponseCookie build(String name, String value, String path, long maxAgeSeconds) {
        return ResponseCookie.from(name, value)
                .httpOnly(true)
                .secure(true)
                .sameSite("Lax")
                .path(path)
                .maxAge(Duration.ofSeconds(maxAgeSeconds))
                .build();
    }
}
