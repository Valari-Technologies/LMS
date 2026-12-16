package com.onetutor.auth.controller;

import com.onetutor.auth.dto.*;
import com.onetutor.auth.service.AuthCookieService;
import com.onetutor.auth.service.AuthRateLimiter;
import com.onetutor.auth.service.AuthService;
import com.onetutor.auth.service.JwtService;
import com.onetutor.common.ApiResponse;
import com.onetutor.common.exceptions.BadRequestException;
import com.onetutor.common.exceptions.UnauthorizedException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/auth")
public class AuthController {

    private final AuthService authService;
    private final AuthCookieService authCookieService;
    private final JwtService jwtService;
    private final AuthRateLimiter authRateLimiter;

    @Autowired
    public AuthController(AuthService authService,
                          AuthCookieService authCookieService,
                          JwtService jwtService,
                          AuthRateLimiter authRateLimiter) {
        this.authService = authService;
        this.authCookieService = authCookieService;
        this.jwtService = jwtService;
        this.authRateLimiter = authRateLimiter;
    }

    public AuthController(AuthService authService, AuthCookieService authCookieService, JwtService jwtService) {
        this(authService, authCookieService, jwtService, new AuthRateLimiter());
    }

    private String clientIp(HttpServletRequest request) {
        if (request == null) return "unknown";
        String xff = request.getHeader("X-Forwarded-For");
        if (xff != null && !xff.isBlank()) {
            return xff.split(",")[0].trim();
        }
        String realIp = request.getHeader("X-Real-IP");
        if (realIp != null && !realIp.isBlank()) {
            return realIp.trim();
        }
        return request.getRemoteAddr();
    }

    // Tokens travel only as httpOnly cookies, never in the JSON body (AuthResponse's
    // accessToken/refreshToken are @JsonIgnore'd) — this sets both from any
    // AuthResponse that just issued a fresh session.
    private void setSessionCookies(AuthResponse session, HttpServletResponse response) {
        response.addHeader(org.springframework.http.HttpHeaders.SET_COOKIE,
                authCookieService.accessCookie(session.accessToken(), session.expiresIn()).toString());
        response.addHeader(org.springframework.http.HttpHeaders.SET_COOKIE,
                authCookieService.refreshCookie(session.refreshToken(), jwtService.getRefreshExpirationMs() / 1000).toString());
    }

    private void clearSessionCookies(HttpServletResponse response) {
        response.addHeader(org.springframework.http.HttpHeaders.SET_COOKIE, authCookieService.clearAccessCookie().toString());
        response.addHeader(org.springframework.http.HttpHeaders.SET_COOKIE, authCookieService.clearRefreshCookie().toString());
    }

    @PostMapping("/register")
    public ResponseEntity<ApiResponse<Void>> register(@Valid @RequestBody RegisterRequest req) {
        authService.register(req);
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(ApiResponse.ok("Registration successful. Please check your email to verify your account.", null));
    }

    @GetMapping("/verify-email")
    public ResponseEntity<ApiResponse<Void>> verifyEmail(@RequestParam String token) {
        authService.verifyEmail(token);
        return ResponseEntity.ok(ApiResponse.ok("Email verified successfully. You can now log in.", null));
    }

    @PostMapping("/login")
    public ResponseEntity<ApiResponse<AuthResponse>> login(
            @Valid @RequestBody LoginRequest req,
            HttpServletRequest httpRequest,
            HttpServletResponse httpResponse) {
        String ip = clientIp(httpRequest);
        authRateLimiter.checkLoginAllowed(req.email(), ip);
        try {
            AuthResponse response = authService.login(req);
            authRateLimiter.clearLoginFailures(req.email());
            setSessionCookies(response, httpResponse);
            return ResponseEntity.ok(ApiResponse.ok("Login successful", response));
        } catch (UnauthorizedException ex) {
            authRateLimiter.recordLoginFailure(req.email());
            throw ex;
        }
    }

    @PostMapping("/refresh")
    public ResponseEntity<ApiResponse<AuthResponse>> refresh(
            @CookieValue(name = AuthCookieService.REFRESH_COOKIE, required = false) String refreshToken,
            HttpServletResponse httpResponse) {
        if (refreshToken == null || refreshToken.isBlank()) {
            clearSessionCookies(httpResponse);
            throw new com.onetutor.common.exceptions.UnauthorizedException("INVALID_REFRESH_TOKEN", "Refresh token is invalid");
        }
        try {
            AuthResponse response = authService.refresh(refreshToken);
            setSessionCookies(response, httpResponse);
            return ResponseEntity.ok(ApiResponse.ok("Token refreshed", response));
        } catch (com.onetutor.common.exceptions.UnauthorizedException ex) {
            clearSessionCookies(httpResponse);
            throw ex;
        }
    }

    @PostMapping("/logout")
    public ResponseEntity<ApiResponse<Void>> logout(
            @CookieValue(name = AuthCookieService.REFRESH_COOKIE, required = false) String refreshToken,
            @org.springframework.security.core.annotation.AuthenticationPrincipal com.onetutor.users.entity.User caller,
            HttpServletResponse httpResponse) {
        authService.logout(refreshToken, caller);
        clearSessionCookies(httpResponse);
        return ResponseEntity.ok(ApiResponse.ok("Logged out", null));
    }

    @PostMapping("/forgot-password")
    public ResponseEntity<ApiResponse<Void>> forgotPassword(@Valid @RequestBody ForgotPasswordRequest req) {
        authService.forgotPassword(req.email());
        return ResponseEntity.ok(ApiResponse.ok(
                "If an account with that email exists, a reset link has been sent.", null));
    }

    @PostMapping("/reset-password")
    public ResponseEntity<ApiResponse<Void>> resetPassword(@Valid @RequestBody ResetPasswordRequest req) {
        authService.resetPassword(req.token(), req.newPassword());
        return ResponseEntity.ok(ApiResponse.ok("Password reset successfully. You can now log in.", null));
    }

    @PostMapping("/google/prepare")
    public ResponseEntity<ApiResponse<GooglePrepareResponse>> prepareGoogle(@Valid @RequestBody GoogleAuthRequest req) {
        GooglePrepareResponse response = authService.prepareGoogleAuth(req);
        return ResponseEntity.ok(ApiResponse.ok("Google profile checked", response));
    }

    @PostMapping("/google")
    public ResponseEntity<ApiResponse<AuthResponse>> googleLogin(@Valid @RequestBody GoogleAuthRequest req, HttpServletResponse httpResponse) {
        AuthResponse response = authService.loginWithGoogle(req);
        setSessionCookies(response, httpResponse);
        return ResponseEntity.ok(ApiResponse.ok("Google sign-in successful", response));
    }

    @PostMapping("/register-otp/send")
    public ResponseEntity<ApiResponse<OtpResponse>> sendRegisterOtp(
            @Valid @RequestBody SendOtpRequest req,
            HttpServletRequest httpRequest) {
        authRateLimiter.checkOtpSendAllowed("REGISTER", clientIp(httpRequest));
        OtpResponse response = authService.sendRegistrationOtp(req.email());
        return ResponseEntity.ok(ApiResponse.ok(response.message(), response));
    }

    @PostMapping("/register-otp/verify")
    public ResponseEntity<ApiResponse<AuthResponse>> verifyRegisterOtp(
            @Valid @RequestBody VerifyRegisterOtpRequest req,
            HttpServletRequest httpRequest,
            HttpServletResponse httpResponse) {
        authRateLimiter.checkOtpVerifyAllowed("REGISTER", req.email(), clientIp(httpRequest));
        try {
            AuthResponse response = authService.verifyRegistrationOtp(req);
            authRateLimiter.clearOtpVerifyFailures("REGISTER", req.email());
            setSessionCookies(response, httpResponse);
            return ResponseEntity.status(HttpStatus.CREATED)
                    .body(ApiResponse.ok("Account verified and registered successfully", response));
        } catch (BadRequestException ex) {
            authRateLimiter.recordOtpVerifyFailure("REGISTER", req.email());
            throw ex;
        }
    }

    @PostMapping("/forgot-password-otp/send")
    public ResponseEntity<ApiResponse<OtpResponse>> sendForgotPasswordOtp(
            @Valid @RequestBody SendOtpRequest req,
            HttpServletRequest httpRequest) {
        authRateLimiter.checkOtpSendAllowed("RESET_PASSWORD", clientIp(httpRequest));
        OtpResponse response = authService.sendPasswordResetOtp(req.email());
        return ResponseEntity.ok(ApiResponse.ok(response.message(), response));
    }

    @PostMapping("/forgot-password-otp/verify")
    public ResponseEntity<ApiResponse<Void>> verifyForgotPasswordOtp(
            @Valid @RequestBody VerifyResetPasswordOtpRequest req,
            HttpServletRequest httpRequest) {
        authRateLimiter.checkOtpVerifyAllowed("RESET_PASSWORD", req.email(), clientIp(httpRequest));
        try {
            authService.verifyPasswordResetOtp(req);
            authRateLimiter.clearOtpVerifyFailures("RESET_PASSWORD", req.email());
            return ResponseEntity.ok(ApiResponse.ok("Password reset successfully. You can now log in.", null));
        } catch (BadRequestException ex) {
            authRateLimiter.recordOtpVerifyFailure("RESET_PASSWORD", req.email());
            throw ex;
        }
    }

    @PostMapping("/login-otp/send")
    public ResponseEntity<ApiResponse<OtpResponse>> sendLoginOtp(
            @Valid @RequestBody SendOtpRequest req,
            HttpServletRequest httpRequest) {
        authRateLimiter.checkOtpSendAllowed("LOGIN", clientIp(httpRequest));
        OtpResponse response = authService.sendLoginOtp(req.email());
        return ResponseEntity.ok(ApiResponse.ok(response.message(), response));
    }

    @PostMapping("/login-otp/verify")
    public ResponseEntity<ApiResponse<AuthResponse>> verifyLoginOtp(
            @Valid @RequestBody VerifyLoginOtpRequest req,
            HttpServletRequest httpRequest,
            HttpServletResponse httpResponse) {
        authRateLimiter.checkOtpVerifyAllowed("LOGIN", req.email(), clientIp(httpRequest));
        try {
            AuthResponse response = authService.verifyLoginOtp(req);
            authRateLimiter.clearOtpVerifyFailures("LOGIN", req.email());
            setSessionCookies(response, httpResponse);
            return ResponseEntity.ok(ApiResponse.ok("Login successful", response));
        } catch (BadRequestException ex) {
            authRateLimiter.recordOtpVerifyFailure("LOGIN", req.email());
            throw ex;
        }
    }

    @PostMapping("/test-email")
    public ResponseEntity<ApiResponse<Void>> testEmail(@RequestParam(required = false) String email) {
        authService.sendTestEmail(email);
        return ResponseEntity.ok(ApiResponse.ok("Test email dispatched successfully", null));
    }
}

