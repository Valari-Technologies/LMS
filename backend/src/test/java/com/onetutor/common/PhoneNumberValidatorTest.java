package com.onetutor.common;

import com.onetutor.common.validation.PhoneNumberValidator;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;

class PhoneNumberValidatorTest {

    @Test
    @DisplayName("Accepts valid 10-digit Indian mobile numbers starting with 6-9")
    void acceptsValidNumbers() {
        assertTrue(PhoneNumberValidator.isValidIndianMobile("9876501234"));
        assertTrue(PhoneNumberValidator.isValidIndianMobile("9840751234"));
        assertTrue(PhoneNumberValidator.isValidIndianMobile("8870543219"));
        assertTrue(PhoneNumberValidator.isValidIndianMobile("7010987654"));
        assertTrue(PhoneNumberValidator.isValidIndianMobile("6382947105"));
        assertTrue(PhoneNumberValidator.isValidIndianMobile("9940112233"));
    }

    @Test
    @DisplayName("Rejects invalid lengths, prefixes 0-5, and repeated/alternating/sequential fake numbers")
    void rejectsFakeAndMalformedNumbers() {
        assertFalse(PhoneNumberValidator.isValidIndianMobile("0123456789"));
        assertFalse(PhoneNumberValidator.isValidIndianMobile("5432167890"));
        assertFalse(PhoneNumberValidator.isValidIndianMobile("987654321"));
        assertFalse(PhoneNumberValidator.isValidIndianMobile("6666666666"));
        assertFalse(PhoneNumberValidator.isValidIndianMobile("6000000000"));
        assertFalse(PhoneNumberValidator.isValidIndianMobile("9999991234"));
        assertFalse(PhoneNumberValidator.isValidIndianMobile("6565656565"));
        assertFalse(PhoneNumberValidator.isValidIndianMobile("6546565654"));
        assertFalse(PhoneNumberValidator.isValidIndianMobile("6546546546"));
        assertFalse(PhoneNumberValidator.isValidIndianMobile("9876598765"));
        assertFalse(PhoneNumberValidator.isValidIndianMobile("9876543210"));
        assertFalse(PhoneNumberValidator.isValidIndianMobile("6789012345"));
    }
}
