package com.onetutor.common.validation;

import jakarta.validation.ConstraintValidator;
import jakarta.validation.ConstraintValidatorContext;

import java.util.Set;
import java.util.regex.Pattern;

/**
 * Validates password shape (8+ characters, at least one letter and one digit) and
 * rejects passwords that merely satisfy that shape while still being one of the most
 * commonly used/breached passwords (e.g. "password1").
 */
public class PasswordValidator implements ConstraintValidator<ValidPassword, String> {

    private static final Pattern SHAPE_REGEX = Pattern.compile("^(?=.*[A-Za-z])(?=.*\\d).{8,}$");

    // Common passwords that satisfy the 8-char/letter+digit shape rule and would
    // otherwise pass. Compared case-insensitively.
    private static final Set<String> COMMON_PASSWORDS = Set.of(
            "password1", "password12", "password123", "password1234", "passw0rd1", "passw0rd123",
            "qwerty123", "qwerty1234", "qwertyuiop1", "letmein123", "letmein12",
            "welcome123", "welcome1234", "admin12345", "administrator1", "trustno1",
            "iloveyou1", "iloveyou123", "monkey123", "dragon123", "football1", "football123",
            "baseball1", "baseball123", "superman1", "batman123", "master123",
            "shadow123", "sunshine1", "sunshine123", "princess1", "princess123",
            "jennifer1", "michael123", "jordan123", "hunter123", "flower123",
            "summer123", "summer2023", "summer2024", "summer2025",
            "thomas123", "hockey123", "charlie123", "andrew123", "michelle1",
            "computer1", "computer123", "chocolate1", "startrek1", "whatever1",
            "donald123", "freedom123", "password2023", "password2024", "password2025",
            "abc123456", "zaq12wsx", "qazwsx123", "changeme1", "newpassword1",
            "test12345", "demo12345", "guest12345", "student123", "teacher123"
    );

    @Override
    public boolean isValid(String value, ConstraintValidatorContext context) {
        return isStrong(value);
    }

    public static boolean isStrong(String password) {
        if (password == null || !SHAPE_REGEX.matcher(password).matches()) {
            return false;
        }
        return !COMMON_PASSWORDS.contains(password.toLowerCase());
    }
}
