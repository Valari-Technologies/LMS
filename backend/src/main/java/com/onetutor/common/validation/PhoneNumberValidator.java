package com.onetutor.common.validation;

import jakarta.validation.ConstraintValidator;
import jakarta.validation.ConstraintValidatorContext;

import java.util.regex.Pattern;

/**
 * Validates Indian 10-digit mobile numbers ([6-9]XXXXXXXXX), rejecting
 * obvious synthetic/keyboard-mash inputs (repeated digits, alternating pairs,
 * repeating 3/5-digit cycles, and 6+ digit ascending/descending sequences), and
 * also accepts E.164-format international numbers (a leading '+' followed by
 * the country code and subscriber number, e.g. "+14155552671") since this
 * platform has students outside India (N2) and has no India-only SMS/OTP
 * dependency on the stored value (OTP delivery here is email-based).
 */
public class PhoneNumberValidator implements ConstraintValidator<ValidPhoneNumber, String> {

    private static final Pattern SHAPE_REGEX = Pattern.compile("^[6-9]\\d{9}$");
    private static final Pattern SIX_IDENTICAL_RUN = Pattern.compile("(\\d)\\1{5,}");
    private static final Pattern ALTERNATING_PAIR_RUN = Pattern.compile("(\\d)(\\d)\\1\\2\\1\\2");
    private static final Pattern TRIPLE_CYCLE = Pattern.compile("^(\\d{3})\\1{2,}\\d?$");
    private static final Pattern HALVED_REPEAT = Pattern.compile("^(\\d{5})\\1$");
    private static final Pattern E164_REGEX = Pattern.compile("^\\+[1-9]\\d{7,14}$");

    private boolean allowBlank;

    @Override
    public void initialize(ValidPhoneNumber annotation) {
        this.allowBlank = annotation.allowBlank();
    }

    @Override
    public boolean isValid(String value, ConstraintValidatorContext context) {
        if (value == null || value.isBlank()) {
            return allowBlank;
        }
        return isValidPhoneNumber(value.trim());
    }

    public static boolean isValidPhoneNumber(String value) {
        if (value == null) {
            return false;
        }
        String normalized = normalize(value);
        if (normalized.startsWith("+")) {
            return E164_REGEX.matcher(normalized).matches();
        }
        return isValidIndianMobile(normalized);
    }

    /**
     * Strips spaces/hyphens (BUG-S18) — a number already stored with them (e.g. a
     * format accepted before this check tightened) must still validate on a
     * profile save that didn't touch the phone field, and going forward a saved
     * number is stored in this clean form rather than re-persisting the spaces.
     */
    public static String normalize(String value) {
        return value == null ? null : value.trim().replaceAll("[\\s-]", "");
    }

    public static boolean isValidIndianMobile(String digits) {
        if (digits == null || !SHAPE_REGEX.matcher(digits).matches()) {
            return false;
        }
        if (SIX_IDENTICAL_RUN.matcher(digits).find()
                || ALTERNATING_PAIR_RUN.matcher(digits).find()
                || TRIPLE_CYCLE.matcher(digits).matches()
                || HALVED_REPEAT.matcher(digits).matches()) {
            return false;
        }
        return !hasSequentialRun(digits, 7) && !hasWrappedSequentialRun(digits, 9);
    }

    private static boolean hasSequentialRun(String digits, int minLen) {
        int asc = 1;
        int desc = 1;
        for (int i = 1; i < digits.length(); i++) {
            int diff = digits.charAt(i) - digits.charAt(i - 1);
            asc = (diff == 1) ? asc + 1 : 1;
            desc = (diff == -1) ? desc + 1 : 1;
            if (asc >= minLen || desc >= minLen) {
                return true;
            }
        }
        return false;
    }

    private static boolean hasWrappedSequentialRun(String digits, int minLen) {
        int asc = 1;
        int desc = 1;
        for (int i = 1; i < digits.length(); i++) {
            int diff = (digits.charAt(i) - digits.charAt(i - 1) + 10) % 10;
            asc = (diff == 1) ? asc + 1 : 1;
            desc = (diff == 9) ? desc + 1 : 1;
            if (asc >= minLen || desc >= minLen) {
                return true;
            }
        }
        return false;
    }
}
