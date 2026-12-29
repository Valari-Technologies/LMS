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

    @Test
    @DisplayName("N2: accepts E.164 international numbers (e.g. a US +1 number) so profile save no longer rejects them")
    void acceptsE164InternationalNumbers() {
        assertTrue(PhoneNumberValidator.isValidPhoneNumber("+14155552671"));
        assertTrue(PhoneNumberValidator.isValidPhoneNumber("+919876501234"));
        assertTrue(PhoneNumberValidator.isValidPhoneNumber("+442071838750"));
    }

    @Test
    @DisplayName("N2: still accepts bare Indian 10-digit numbers and rejects malformed international ones")
    void stillAcceptsBareIndianAndRejectsMalformedInternational() {
        assertTrue(PhoneNumberValidator.isValidPhoneNumber("9876501234"));
        assertFalse(PhoneNumberValidator.isValidPhoneNumber("+0123456789"));
        assertFalse(PhoneNumberValidator.isValidPhoneNumber("+1"));
        assertFalse(PhoneNumberValidator.isValidPhoneNumber("++14155552671"));
        assertFalse(PhoneNumberValidator.isValidPhoneNumber(""));
    }

    @Test
    @DisplayName("BUG-S18: tolerates spaces/hyphens in an already-stored number instead of rejecting it on an unrelated profile save")
    void toleratesSpacesAndHyphensInStoredNumber() {
        assertTrue(PhoneNumberValidator.isValidPhoneNumber("+1 555 010 4477"));
        assertTrue(PhoneNumberValidator.isValidPhoneNumber("+1-555-010-4477"));
        assertTrue(PhoneNumberValidator.isValidPhoneNumber("98765 01234"));
    }

    @Test
    @DisplayName("BUG-S18: normalize() strips spaces/hyphens so a saved number is stored clean going forward")
    void normalizeStripsSpacesAndHyphens() {
        assertEquals("+15550104477", PhoneNumberValidator.normalize("+1 555 010 4477"));
        assertEquals("+15550104477", PhoneNumberValidator.normalize("+1-555-010-4477"));
        assertEquals("9876501234", PhoneNumberValidator.normalize("98765 01234"));
        assertNull(PhoneNumberValidator.normalize(null));
    }
}
