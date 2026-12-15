package com.onetutor.common.validation;

import jakarta.validation.ConstraintValidator;
import jakarta.validation.ConstraintValidatorContext;

import java.time.LocalDate;
import java.time.Period;

/**
 * Mirrors the frontend's MIN_REGISTRATION_AGE (13) / MAX_REGISTRATION_AGE (100) bounds
 * in GoogleSignupCompletionForm.jsx, so a date of birth sent straight to the API
 * (bypassing the browser form) is rejected the same way the UI would reject it.
 */
public class DateOfBirthValidator implements ConstraintValidator<ValidDateOfBirth, LocalDate> {

    public static final int MIN_AGE = 13;
    public static final int MAX_AGE = 100;

    private boolean allowNull;

    @Override
    public void initialize(ValidDateOfBirth annotation) {
        this.allowNull = annotation.allowNull();
    }

    @Override
    public boolean isValid(LocalDate dateOfBirth, ConstraintValidatorContext context) {
        if (dateOfBirth == null) {
            return allowNull;
        }
        if (!dateOfBirth.isBefore(LocalDate.now())) {
            return false;
        }
        int age = Period.between(dateOfBirth, LocalDate.now()).getYears();
        return age >= MIN_AGE && age <= MAX_AGE;
    }
}
