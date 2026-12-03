package com.onetutor.auth.dto;

import java.time.LocalDate;

public record UserSummary(
        Long id,
        String name,
        String email,
        String role,
        boolean emailVerified,
        String profileImage,
        String permissions,
        String phoneNumber,
        LocalDate dateOfBirth
) {
    public UserSummary(Long id, String name, String email, String role, boolean emailVerified, String profileImage) {
        this(id, name, email, role, emailVerified, profileImage, null, null, null);
    }

    public UserSummary(Long id, String name, String email, String role, boolean emailVerified, String profileImage, String permissions) {
        this(id, name, email, role, emailVerified, profileImage, permissions, null, null);
    }
}
