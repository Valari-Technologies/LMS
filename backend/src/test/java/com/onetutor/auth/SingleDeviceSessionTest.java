package com.onetutor.auth;

import com.onetutor.auth.dto.AuthResponse;
import com.onetutor.auth.dto.LoginRequest;
import com.onetutor.auth.entity.PasswordResetToken;
import com.onetutor.auth.entity.RefreshToken;
import com.onetutor.auth.repository.EmailOtpRepository;
import com.onetutor.auth.repository.EmailVerificationRepository;
import com.onetutor.auth.repository.PasswordResetTokenRepository;
import com.onetutor.auth.repository.RefreshTokenRepository;
import com.onetutor.auth.service.AuthCookieService;
import com.onetutor.auth.service.AuthService;
import com.onetutor.auth.service.JwtAuthenticationFilter;
import com.onetutor.auth.service.JwtService;
import com.onetutor.common.email.EmailDeliverabilityChecker;
import com.onetutor.common.email.EmailService;
import com.onetutor.config.JwtProperties;
import com.onetutor.users.entity.User;
import com.onetutor.users.entity.UserRole;
import com.onetutor.users.entity.UserStatus;
import com.onetutor.users.repository.UserRepository;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpHeaders;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.crypto.password.PasswordEncoder;

import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class SingleDeviceSessionTest {

    @Mock private UserRepository userRepository;
    @Mock private RefreshTokenRepository refreshTokenRepository;
    @Mock private EmailVerificationRepository verificationTokenRepository;
    @Mock private PasswordResetTokenRepository resetTokenRepository;
    @Mock private EmailOtpRepository emailOtpRepository;
    @Mock private PasswordEncoder passwordEncoder;
    @Mock private AuthenticationManager authenticationManager;
    @Mock private EmailService emailService;

    private JwtService jwtService;
    private AuthCookieService authCookieService;
    private AuthService authService;
    private JwtAuthenticationFilter jwtAuthenticationFilter;

    @BeforeEach
    void setUp() {
        JwtProperties props = new JwtProperties();
        props.setSecret("onetutor-test-secret-key-must-be-at-least-32-bytes-long");
        props.setAccessExpirationMs(900_000L);
        props.setRefreshExpirationMs(604_800_000L);

        jwtService = new JwtService(props);
        authCookieService = new AuthCookieService();
        jwtAuthenticationFilter = new JwtAuthenticationFilter(jwtService, userRepository, authCookieService);

        authService = new AuthService(
                userRepository,
                refreshTokenRepository,
                verificationTokenRepository,
                resetTokenRepository,
                emailOtpRepository,
                passwordEncoder,
                authenticationManager,
                jwtService,
                emailService,
                new EmailDeliverabilityChecker(),
                "http://localhost:5173",
                false,
                ""
        );
    }

    @AfterEach
    void tearDown() {
        SecurityContextHolder.clearContext();
    }

    @Test
    void loginOnNewDevice_rotatesSessionAndRevokesOldTokens() {
        User user = new User();
        user.setId(42L);
        user.setEmail("student@gmail.com");
        user.setName("Student");
        user.setRole(UserRole.student);
        user.setStatus(UserStatus.active);
        user.setEmailVerified(true);
        user.setActiveSessionId("old-device-sid");

        when(userRepository.findByEmail("student@gmail.com")).thenReturn(Optional.of(user));
        when(userRepository.save(any(User.class))).thenAnswer(inv -> inv.getArgument(0));
        when(refreshTokenRepository.save(any(RefreshToken.class))).thenAnswer(inv -> inv.getArgument(0));

        AuthResponse response = authService.login(new LoginRequest("student@gmail.com", "Secret123"));

        verify(refreshTokenRepository).deleteByUserId(42L);
        assertNotNull(user.getActiveSessionId());
        assertNotEquals("old-device-sid", user.getActiveSessionId());
        assertEquals(user.getActiveSessionId(), jwtService.extractSessionId(response.accessToken()));
    }

    @Test
    @org.junit.jupiter.api.DisplayName("BUG-S23: resetPassword (token link) rotates the session id so already-issued access tokens stop working")
    void resetPassword_rotatesSessionIdAndRevokesRefreshTokens() {
        User user = new User();
        user.setId(77L);
        user.setEmail("student@gmail.com");
        user.setActiveSessionId("device-a-sid");

        PasswordResetToken token = new PasswordResetToken();
        token.setUser(user);
        token.setToken("reset-token-123");
        token.setExpiresAt(java.time.Instant.now().plusSeconds(3600));

        when(resetTokenRepository.findByToken("reset-token-123")).thenReturn(Optional.of(token));
        when(passwordEncoder.encode(anyString())).thenReturn("new-hash");
        when(userRepository.save(any(User.class))).thenAnswer(inv -> inv.getArgument(0));
        when(resetTokenRepository.save(any(PasswordResetToken.class))).thenAnswer(inv -> inv.getArgument(0));

        authService.resetPassword("reset-token-123", "NewSecret123");

        assertNotNull(user.getActiveSessionId());
        assertNotEquals("device-a-sid", user.getActiveSessionId());
        verify(refreshTokenRepository).deleteByUserId(77L);
    }

    @Test
    void filter_allowsLoginEndpointsWithStaleSessionCookie_andRejectsOldDeviceApiCalls() throws Exception {
        User user = new User();
        user.setId(42L);
        user.setEmail("student@gmail.com");
        user.setName("Student");
        user.setRole(UserRole.student);
        user.setStatus(UserStatus.active);
        user.setEmailVerified(true);

        // Old device received token with sid = old-sid
        user.setActiveSessionId("old-sid");
        String oldAccessToken = jwtService.generateAccessToken(user);

        // New device logged in -> activeSessionId rotated to new-sid
        user.setActiveSessionId("new-sid");
        String newAccessToken = jwtService.generateAccessToken(user);

        lenient().when(userRepository.findByEmail("student@gmail.com")).thenReturn(Optional.of(user));

        // 1. Stale cookie MUST NOT block /api/v1/auth/login or /api/v1/auth/google
        for (String authUri : List.of("/api/v1/auth/login", "/api/v1/auth/google", "/api/v1/auth/refresh")) {
            MockHttpServletRequest authReq = new MockHttpServletRequest("POST", authUri);
            authReq.setCookies(new Cookie(AuthCookieService.ACCESS_COOKIE, oldAccessToken));
            MockHttpServletResponse authRes = new MockHttpServletResponse();
            MockFilterChain authChain = new MockFilterChain();

            jwtAuthenticationFilter.doFilter(authReq, authRes, authChain);

            assertEquals(200, authRes.getStatus(), "Auth endpoint should not be blocked by stale cookie: " + authUri);
            assertNotNull(authChain.getRequest(), "Filter chain must continue for auth endpoint: " + authUri);
        }

        // 2. Old device hitting API gets 401 SESSION_EXPIRED_ANOTHER_DEVICE + Set-Cookie clear
        MockHttpServletRequest oldDeviceReq = new MockHttpServletRequest("POST", "/api/v1/users/heartbeat");
        oldDeviceReq.setCookies(new Cookie(AuthCookieService.ACCESS_COOKIE, oldAccessToken));
        MockHttpServletResponse oldDeviceRes = new MockHttpServletResponse();
        MockFilterChain oldDeviceChain = new MockFilterChain();

        jwtAuthenticationFilter.doFilter(oldDeviceReq, oldDeviceRes, oldDeviceChain);

        assertEquals(401, oldDeviceRes.getStatus());
        assertTrue(oldDeviceRes.getContentAsString().contains("SESSION_EXPIRED_ANOTHER_DEVICE"));
        assertNull(oldDeviceChain.getRequest());
        List<String> setCookies = oldDeviceRes.getHeaders(HttpHeaders.SET_COOKIE);
        assertTrue(setCookies.stream().anyMatch(c -> c.startsWith(AuthCookieService.ACCESS_COOKIE + "=;") || c.contains("Max-Age=0")));

        // 3. Old device calling /api/v1/auth/logout clears local cookies cleanly without 401
        MockHttpServletRequest logoutReq = new MockHttpServletRequest("POST", "/api/v1/auth/logout");
        logoutReq.setCookies(new Cookie(AuthCookieService.ACCESS_COOKIE, oldAccessToken));
        MockHttpServletResponse logoutRes = new MockHttpServletResponse();
        MockFilterChain logoutChain = new MockFilterChain();

        jwtAuthenticationFilter.doFilter(logoutReq, logoutRes, logoutChain);

        assertEquals(200, logoutRes.getStatus());
        assertNotNull(logoutChain.getRequest());
        assertNull(SecurityContextHolder.getContext().getAuthentication());

        // 4. New device token is accepted normally
        MockHttpServletRequest newDeviceReq = new MockHttpServletRequest("POST", "/api/v1/users/heartbeat");
        newDeviceReq.setCookies(new Cookie(AuthCookieService.ACCESS_COOKIE, newAccessToken));
        MockHttpServletResponse newDeviceRes = new MockHttpServletResponse();
        MockFilterChain newDeviceChain = new MockFilterChain();

        jwtAuthenticationFilter.doFilter(newDeviceReq, newDeviceRes, newDeviceChain);

        assertEquals(200, newDeviceRes.getStatus());
        assertNotNull(newDeviceChain.getRequest());
        assertNotNull(SecurityContextHolder.getContext().getAuthentication());
        assertEquals("student@gmail.com", ((User) SecurityContextHolder.getContext().getAuthentication().getPrincipal()).getEmail());
    }
}
