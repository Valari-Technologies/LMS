package com.onetutor.common.validation;

import java.util.regex.Pattern;

/**
 * Defense-in-depth cleanup for a display name just before it is persisted (CP-12).
 * DTO-level {@code @Pattern} validation already blocks HTML-tag-like input on the
 * registration/profile-update forms, but a couple of paths bypass that DTO layer
 * entirely — a Google OAuth display name is taken as-is from the user's external
 * Google profile (not run through our own form validation), and admin-created staff
 * accounts (CreateAdminRequest) never had the pattern either. This strips any
 * tag-like substring so a name can never be stored (or re-stored) containing one,
 * regardless of which path set it.
 */
public final class NameSanitizer {

    private static final Pattern HTML_TAG = Pattern.compile("<[^>]+>");
    private static final Pattern WHITESPACE_RUN = Pattern.compile("\\s+");

    private NameSanitizer() {
    }

    public static String sanitize(String raw) {
        if (raw == null) {
            return raw;
        }
        String withoutTags = HTML_TAG.matcher(raw).replaceAll("");
        return WHITESPACE_RUN.matcher(withoutTags).replaceAll(" ").trim();
    }
}
