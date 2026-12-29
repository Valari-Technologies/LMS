package com.onetutor.users;

import com.onetutor.users.dto.UpdateProfileRequest;
import jakarta.validation.ConstraintViolation;
import jakarta.validation.Validation;
import jakarta.validation.Validator;
import jakarta.validation.ValidatorFactory;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.Set;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * N2: a student whose stored phone number already includes a country code
 * (e.g. +1 for a US number) must still be able to save the rest of their
 * profile — the @ValidPhoneNumber constraint on this DTO must not reject it.
 */
class UpdateProfileRequestValidationTest {

    private static ValidatorFactory factory;
    private static Validator validator;

    @BeforeAll
    static void setUp() {
        factory = Validation.buildDefaultValidatorFactory();
        validator = factory.getValidator();
    }

    @AfterAll
    static void tearDown() {
        factory.close();
    }

    @Test
    @DisplayName("Profile save with a stored +1 international phone number passes validation")
    void internationalPhoneNumberPassesValidation() {
        UpdateProfileRequest req = new UpdateProfileRequest(
                "Meera Student", null, null, null, "+14155552671", null);
        Set<ConstraintViolation<UpdateProfileRequest>> violations = validator.validate(req);
        assertTrue(violations.isEmpty(), "Expected no violations, got: " + violations);
    }

    @Test
    @DisplayName("Profile save with a plain Indian 10-digit phone number still passes validation")
    void indianPhoneNumberStillPassesValidation() {
        UpdateProfileRequest req = new UpdateProfileRequest(
                "Meera Student", null, null, null, "9876501234", null);
        Set<ConstraintViolation<UpdateProfileRequest>> violations = validator.validate(req);
        assertTrue(violations.isEmpty(), "Expected no violations, got: " + violations);
    }

    @Test
    @DisplayName("BUG-S18: profile save with an already-stored phone number containing spaces still passes validation")
    void internationalPhoneNumberWithSpacesPassesValidation() {
        UpdateProfileRequest req = new UpdateProfileRequest(
                "Meera Student", null, null, null, "+1 555 010 4477", null);
        Set<ConstraintViolation<UpdateProfileRequest>> violations = validator.validate(req);
        assertTrue(violations.isEmpty(), "Expected no violations, got: " + violations);
    }

    @Test
    @DisplayName("Profile save with a malformed phone number is still rejected")
    void malformedPhoneNumberIsRejected() {
        UpdateProfileRequest req = new UpdateProfileRequest(
                "Meera Student", null, null, null, "not-a-phone", null);
        Set<ConstraintViolation<UpdateProfileRequest>> violations = validator.validate(req);
        assertFalse(violations.isEmpty());
    }
}
