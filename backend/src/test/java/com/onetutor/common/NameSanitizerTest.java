package com.onetutor.common;

import com.onetutor.common.validation.NameSanitizer;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

class NameSanitizerTest {

    @Test
    @DisplayName("CP-12: strips HTML-like tags from a stored name instead of keeping them literal")
    void stripsHtmlTags() {
        assertEquals("Meera QA", NameSanitizer.sanitize("<i>Meera</i> QA"));
        assertEquals("alert", NameSanitizer.sanitize("<script>alert</script>"));
    }

    @Test
    @DisplayName("Leaves an ordinary name untouched")
    void leavesOrdinaryNameUntouched() {
        assertEquals("Meera Student", NameSanitizer.sanitize("Meera Student"));
        assertEquals("O'Brien-Smith", NameSanitizer.sanitize("O'Brien-Smith"));
    }

    @Test
    @DisplayName("Collapses whitespace left behind by stripped tags and trims the result")
    void collapsesWhitespaceAndTrims() {
        assertEquals("Meera QA", NameSanitizer.sanitize("  <b></b>Meera   <i></i>QA  "));
    }

    @Test
    @DisplayName("Passes through null unchanged")
    void passesThroughNull() {
        assertNull(NameSanitizer.sanitize(null));
    }
}
