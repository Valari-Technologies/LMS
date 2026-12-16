package com.onetutor.auth.controller;

import com.onetutor.auth.dto.*;
import com.onetutor.auth.service.AuthCookieService;
import com.onetutor.auth.service.AuthService;
import com.onetutor.auth.service.JwtService;
import com.onetutor.common.ApiResponse;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/auth")
public class AuthController {

    private final AuthService authService;
    private final AuthCookieService authCookieService;
    private final JwtService jwtService;

    public AuthController(AuthService authService, AuthCookieService authCookieService, JwtService jwtService) {
        this.authService = authService;
        this.authCookieService = authCookieService;
        this.jwtService = jwtService;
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
    public ResponseEntity<ApiResponse<AuthResponse>> login(@Valid @RequestBody LoginRequest req, HttpServletResponse httpResponse) {
        AuthResponse response = authService.login(req);
        setSessionCookies(response, httpResponse);
        return ResponseEntity.ok(ApiResponse.ok("Login successful", response));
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
    public ResponseEntity<ApiResponse<OtpResponse>> sendRegisterOtp(@Valid @RequestBody SendOtpRequest req) {
        OtpResponse response = authService.sendRegistrationOtp(req.email());
        return ResponseEntity.ok(ApiResponse.ok(response.message(), response));
    }

    @PostMapping("/register-otp/verify")
    public ResponseEntity<ApiResponse<AuthResponse>> verifyRegisterOtp(@Valid @RequestBody VerifyRegisterOtpRequest req, HttpServletResponse httpResponse) {
        AuthResponse response = authService.verifyRegistrationOtp(req);
        setSessionCookies(response, httpResponse);
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(ApiResponse.ok("Account verified and registered successfully", response));
    }

    @PostMapping("/forgot-password-otp/send")
    public ResponseEntity<ApiResponse<OtpResponse>> sendForgotPasswordOtp(@Valid @RequestBody SendOtpRequest req) {
        OtpResponse response = authService.sendPasswordResetOtp(req.email());
        return ResponseEntity.ok(ApiResponse.ok(response.message(), response));
    }

    @PostMapping("/forgot-password-otp/verify")
    public ResponseEntity<ApiResponse<Void>> verifyForgotPasswordOtp(@Valid @RequestBody VerifyResetPasswordOtpRequest req) {
        authService.verifyPasswordResetOtp(req);
        return ResponseEntity.ok(ApiResponse.ok("Password reset successfully. You can now log in.", null));
    }

    @PostMapping("/login-otp/send")
    public ResponseEntity<ApiResponse<OtpResponse>> sendLoginOtp(@Valid @RequestBody SendOtpRequest req) {
        OtpResponse response = authService.sendLoginOtp(req.email());
        return ResponseEntity.ok(ApiResponse.ok(response.message(), response));
    }

    @PostMapping("/login-otp/verify")
    public ResponseEntity<ApiResponse<AuthResponse>> verifyLoginOtp(@Valid @RequestBody VerifyLoginOtpRequest req, HttpServletResponse httpResponse) {
        AuthResponse response = authService.verifyLoginOtp(req);
        setSessionCookies(response, httpResponse);
        return ResponseEntity.ok(ApiResponse.ok("Login successful", response));
    }

    @PostMapping("/test-email")
    public ResponseEntity<ApiResponse<Void>> testEmail(@RequestParam(required = false) String email) {
        authService.sendTestEmail(email);
        return ResponseEntity.ok(ApiResponse.ok("Test email dispatched successfully", null));
    }
}

