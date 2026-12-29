package com.onetutor.auth;

import com.onetutor.auth.dto.*;
import com.onetutor.auth.entity.EmailOtp;
import com.onetutor.auth.repository.EmailOtpRepository;
import com.onetutor.auth.repository.EmailVerificationRepository;
import com.onetutor.auth.repository.PasswordResetTokenRepository;
import com.onetutor.auth.repository.RefreshTokenRepository;
import com.onetutor.auth.service.AuthService;
import com.onetutor.auth.service.JwtService;
import com.onetutor.common.email.EmailDeliverabilityChecker;
import com.onetutor.common.email.EmailService;
import com.onetutor.common.exceptions.BadRequestException;
import com.onetutor.users.entity.User;
import com.onetutor.users.entity.UserRole;
import com.onetutor.users.entity.UserStatus;
import com.onetutor.users.repository.UserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.util.ReflectionTestUtils;

import java.time.Instant;
import java.time.LocalDate;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class StudentSignupDetailsTest {

    @Mock
    private UserRepository userRepository;

    @Mock
    private RefreshTokenRepository refreshTokenRepository;

    @Mock
    private EmailVerificationRepository verificationTokenRepository;

    @Mock
    private PasswordResetTokenRepository resetTokenRepository;

    @Mock
    private EmailOtpRepository emailOtpRepository;

    @Mock
    private PasswordEncoder passwordEncoder;

    @Mock
    private AuthenticationManager authenticationManager;

    @Mock
    private JwtService jwtService;

    @Mock
    private EmailService emailService;

    private AuthService authService;

    @BeforeEach
    void setUp() {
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

    @Test
    void verifyRegistrationOtp_savesPhoneAndDateOfBirthOnNewStudent() {
        EmailOtp otp = new EmailOtp();
        otp.setEmail("student@example.com");
        otp.setOtpCode("123456");
        otp.setPurpose("REGISTRATION");
        otp.setExpiresAt(Instant.now().plusSeconds(300));

        when(emailOtpRepository.findTopByEmailIgnoreCaseAndPurposeAndUsedAtIsNullOrderByCreatedAtDesc("student@example.com", "REGISTRATION"))
                .thenReturn(Optional.of(otp));
        when(userRepository.findByEmail("student@example.com")).thenReturn(Optional.empty());
        when(passwordEncoder.encode("Password@123")).thenReturn("hashed-pw");
        when(userRepository.save(any(User.class))).thenAnswer(inv -> {
            User u = inv.getArgument(0);
            if (u.getId() == null) ReflectionTestUtils.setField(u, "id", 101L);
            return u;
        });
        when(jwtService.generateAccessToken(any(User.class))).thenReturn("access-jwt");
        when(jwtService.getRefreshExpirationMs()).thenReturn(604800000L);
        when(jwtService.getAccessExpirationSeconds()).thenReturn(900L);

        LocalDate dob = LocalDate.of(2003, 5, 14);
        VerifyRegisterOtpRequest req = new VerifyRegisterOtpRequest(
                "Asha Nair",
                "student@example.com",
                "Password@123",
                "123456",
                "+91 98765 43210",
                dob
        );

        AuthResponse response = authService.verifyRegistrationOtp(req);

        assertEquals("Asha Nair", response.user().name());
        // BUG-S18: numbers are now normalized (spaces stripped) on save.
        assertEquals("+919876543210", response.user().phoneNumber());
        assertEquals(dob, response.user().dateOfBirth());

        ArgumentCaptor<User> userCaptor = ArgumentCaptor.forClass(User.class);
        verify(userRepository, atLeastOnce()).save(userCaptor.capture());
        User saved = userCaptor.getValue();
        assertEquals("+919876543210", saved.getPhoneNumber());
        assertEquals(dob, saved.getDateOfBirth());
        assertEquals(UserRole.student, saved.getRole());
    }

    @Test
    void prepareGoogleAuth_reportsNewUserForSignupCompletion() {
        when(userRepository.findByEmail("newlearner@gmail.com")).thenReturn(Optional.empty());

        GooglePrepareResponse prep = authService.prepareGoogleAuth(
                new GoogleAuthRequest(null, "newlearner@gmail.com", "New Learner", "https://pic.test/a.png")
        );

        assertFalse(prep.exists());
        assertEquals("newlearner@gmail.com", prep.email());
        assertEquals("New Learner", prep.name());
        assertEquals("https://pic.test/a.png", prep.picture());
    }

    @Test
    void loginWithGoogle_newStudentRequiresPhoneAndDob() {
        when(userRepository.findByEmail("newlearner@gmail.com")).thenReturn(Optional.empty());

        BadRequestException ex = assertThrows(BadRequestException.class, () ->
                authService.loginWithGoogle(
                        new GoogleAuthRequest(null, "newlearner@gmail.com", "New Learner", null)
                )
        );
        assertEquals("GOOGLE_PROFILE_REQUIRED", ex.getCode());
    }

    @Test
    void loginWithGoogle_newStudentSavesEditedNameDobAndPhone() {
        when(userRepository.findByEmail("newlearner@gmail.com")).thenReturn(Optional.empty());
        when(passwordEncoder.encode(anyString())).thenReturn("random-hash");
        when(userRepository.save(any(User.class))).thenAnswer(inv -> {
            User u = inv.getArgument(0);
            if (u.getId() == null) ReflectionTestUtils.setField(u, "id", 202L);
            return u;
        });
        when(jwtService.generateAccessToken(any(User.class))).thenReturn("google-jwt");
        when(jwtService.getRefreshExpirationMs()).thenReturn(604800000L);
        when(jwtService.getAccessExpirationSeconds()).thenReturn(900L);

        LocalDate dob = LocalDate.of(2001, 11, 22);
        AuthResponse response = authService.loginWithGoogle(
                new GoogleAuthRequest(
                        null,
                        "newlearner@gmail.com",
                        "Edited Student Name",
                        "https://pic.test/avatar.png",
                        "+91 91234 56789",
                        dob
                )
        );

        assertEquals("Edited Student Name", response.user().name());
        assertEquals("newlearner@gmail.com", response.user().email());
        // BUG-S18: numbers are now normalized (spaces stripped) on save.
        assertEquals("+919123456789", response.user().phoneNumber());
        assertEquals(dob, response.user().dateOfBirth());
    }

    @Test
    @org.junit.jupiter.api.DisplayName("CP-12: a Google display name containing HTML-like tags is sanitized before being stored (this path has no @Pattern DTO validation)")
    void loginWithGoogle_sanitizesTaggedDisplayName() {
        when(userRepository.findByEmail("qa@gmail.com")).thenReturn(Optional.empty());
        when(passwordEncoder.encode(anyString())).thenReturn("random-hash");
        when(userRepository.save(any(User.class))).thenAnswer(inv -> {
            User u = inv.getArgument(0);
            if (u.getId() == null) ReflectionTestUtils.setField(u, "id", 404L);
            return u;
        });
        when(jwtService.generateAccessToken(any(User.class))).thenReturn("google-jwt");
        when(jwtService.getRefreshExpirationMs()).thenReturn(604800000L);
        when(jwtService.getAccessExpirationSeconds()).thenReturn(900L);

        LocalDate dob = LocalDate.of(2001, 11, 22);
        AuthResponse response = authService.loginWithGoogle(
                new GoogleAuthRequest(null, "qa@gmail.com", "<i>Meera</i> QA", null, "+91 91234 56789", dob)
        );

        assertEquals("Meera QA", response.user().name());

        ArgumentCaptor<User> userCaptor = ArgumentCaptor.forClass(User.class);
        verify(userRepository, atLeastOnce()).save(userCaptor.capture());
        assertEquals("Meera QA", userCaptor.getValue().getName());
    }

    @Test
    void loginWithGoogle_existingStudentLogsInDirectlyWithoutReprompting() {
        User existing = new User();
        ReflectionTestUtils.setField(existing, "id", 303L);
        existing.setName("Existing Learner");
        existing.setEmail("existing@gmail.com");
        existing.setRole(UserRole.student);
        existing.setStatus(UserStatus.active);
        existing.setEmailVerified(true);

        when(userRepository.findByEmail("existing@gmail.com")).thenReturn(Optional.of(existing));
        when(userRepository.save(any(User.class))).thenAnswer(inv -> inv.getArgument(0));
        when(jwtService.generateAccessToken(any(User.class))).thenReturn("existing-jwt");
        when(jwtService.getRefreshExpirationMs()).thenReturn(604800000L);
        when(jwtService.getAccessExpirationSeconds()).thenReturn(900L);

        AuthResponse response = authService.loginWithGoogle(
                new GoogleAuthRequest(null, "existing@gmail.com", "Existing Learner", null)
        );

        assertEquals("Existing Learner", response.user().name());
        assertEquals("existing-jwt", response.accessToken());
    }

    @Test
    void sendRegistrationOtp_blocksSignupInsteadOfLeakingCodeWhenSmtpDeliveryFails() {
        when(userRepository.findByEmail("suryavish2005@gmail.com")).thenReturn(Optional.empty());
        when(emailOtpRepository.findByEmailIgnoreCaseAndPurposeAndUsedAtIsNull("suryavish2005@gmail.com", "REGISTRATION"))
                .thenReturn(java.util.List.of());
        doThrow(new RuntimeException("Email delivery failed: connection timed out"))
                .when(emailService).sendOtpEmail(anyString(), isNull(), anyString(), eq("REGISTRATION"));

        // When email delivery fails, sign-up must be blocked rather than handing the
        // verification code back in the API response (that would let anyone register
        // an address they don't own by just reading the response body).
        BadRequestException ex = assertThrows(BadRequestException.class,
                () -> authService.sendRegistrationOtp("suryavish2005@gmail.com"));
        assertEquals("EMAIL_DELIVERY_FAILED", ex.getCode());

        ArgumentCaptor<EmailOtp> captor = ArgumentCaptor.forClass(EmailOtp.class);
        verify(emailOtpRepository, atLeastOnce()).save(captor.capture());
        assertTrue(captor.getAllValues().stream().anyMatch(o -> o.getUsedAt() != null),
                "the unsent code must be invalidated, not left valid for anyone to guess");
    }
}
