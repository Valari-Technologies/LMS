package com.onetutor.auth.service;

import com.onetutor.common.exceptions.TooManyRequestsException;
import org.springframework.stereotype.Component;

import java.time.Instant;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Lightweight in-memory fixed-window rate limiter for authentication and OTP
 * endpoints to mitigate brute-force password guessing and OTP flooding.
 */
@Component
public class AuthRateLimiter {

    private static final long WINDOW_SECONDS = 60;
    private static final int MAX_LOGIN_FAILURES_PER_ACCOUNT = 5;
    private static final int MAX_LOGIN_REQUESTS_PER_IP = 15;
    private static final int MAX_OTP_SEND_PER_IP = 6;
    private static final int MAX_OTP_VERIFY_FAILURES_PER_ACCOUNT = 5;
    private static final int MAX_OTP_VERIFY_PER_IP = 15;
    private static final int MAX_TRACKED_KEYS = 4096;

    private record Window(long windowStartEpochSec, int count) {}

    private final Map<String, Window> counters = new ConcurrentHashMap<>();

    public void checkLoginAllowed(String email, String clientIp) {
        long now = Instant.now().getEpochSecond();
        cleanupIfOversized(now);

        if (email != null && !email.isBlank()) {
            String acctKey = "login-fail:" + email.toLowerCase().trim();
            if (currentCount(acctKey, now) >= MAX_LOGIN_FAILURES_PER_ACCOUNT) {
                throw new TooManyRequestsException(
                        "TOO_MANY_LOGIN_ATTEMPTS",
                        "Too many failed login attempts. Please wait a minute and try again."
                );
            }
        }

        if (clientIp != null && !clientIp.isBlank()) {
            String ipKey = "login-ip:" + clientIp;
            int ipCount = increment(ipKey, now);
            if (ipCount > MAX_LOGIN_REQUESTS_PER_IP) {
                throw new TooManyRequestsException(
                        "TOO_MANY_LOGIN_ATTEMPTS",
                        "Too many login requests from this network. Please wait a minute and try again."
                );
            }
        }
    }

    public void recordLoginFailure(String email) {
        if (email == null || email.isBlank()) return;
        increment("login-fail:" + email.toLowerCase().trim(), Instant.now().getEpochSecond());
    }

    public void clearLoginFailures(String email) {
        if (email == null || email.isBlank()) return;
        counters.remove("login-fail:" + email.toLowerCase().trim());
    }

    public void checkOtpSendAllowed(String purpose, String clientIp) {
        long now = Instant.now().getEpochSecond();
        cleanupIfOversized(now);
        if (clientIp != null && !clientIp.isBlank()) {
            int ipCount = increment("otp-send:" + purpose + ":" + clientIp, now);
            if (ipCount > MAX_OTP_SEND_PER_IP) {
                throw new TooManyRequestsException(
                        "TOO_MANY_OTP_REQUESTS",
                        "Too many verification code requests. Please wait a minute and try again."
                );
            }
        }
    }

    public void checkOtpVerifyAllowed(String purpose, String email, String clientIp) {
        long now = Instant.now().getEpochSecond();
        cleanupIfOversized(now);

        if (email != null && !email.isBlank()) {
            String acctKey = "otp-verify-fail:" + purpose + ":" + email.toLowerCase().trim();
            if (currentCount(acctKey, now) >= MAX_OTP_VERIFY_FAILURES_PER_ACCOUNT) {
                throw new TooManyRequestsException(
                        "TOO_MANY_OTP_ATTEMPTS",
                        "Too many failed verification attempts. Please wait a minute and try again."
                );
            }
        }

        if (clientIp != null && !clientIp.isBlank()) {
            int ipCount = increment("otp-verify-ip:" + purpose + ":" + clientIp, now);
            if (ipCount > MAX_OTP_VERIFY_PER_IP) {
                throw new TooManyRequestsException(
                        "TOO_MANY_OTP_ATTEMPTS",
                        "Too many verification attempts from this network. Please wait a minute and try again."
                );
            }
        }
    }

    public void recordOtpVerifyFailure(String purpose, String email) {
        if (email == null || email.isBlank()) return;
        increment("otp-verify-fail:" + purpose + ":" + email.toLowerCase().trim(), Instant.now().getEpochSecond());
    }

    public void clearOtpVerifyFailures(String purpose, String email) {
        if (email == null || email.isBlank()) return;
        counters.remove("otp-verify-fail:" + purpose + ":" + email.toLowerCase().trim());
    }

    private int currentCount(String key, long now) {
        Window w = counters.get(key);
        if (w == null || now - w.windowStartEpochSec() >= WINDOW_SECONDS) {
            return 0;
        }
        return w.count();
    }

    private int increment(String key, long now) {
        Window updated = counters.compute(key, (k, existing) -> {
            if (existing == null || now - existing.windowStartEpochSec() >= WINDOW_SECONDS) {
                return new Window(now, 1);
            }
            return new Window(existing.windowStartEpochSec(), existing.count() + 1);
        });
        return updated.count();
    }

    private void cleanupIfOversized(long now) {
        if (counters.size() > MAX_TRACKED_KEYS) {
            counters.entrySet().removeIf(e -> now - e.getValue().windowStartEpochSec() >= WINDOW_SECONDS);
        }
    }
}
