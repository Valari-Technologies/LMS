package com.onetutor.users.dto;

import jakarta.validation.constraints.Past;
import jakarta.validation.constraints.Pattern;
import java.time.LocalDate;

public record UpdateProfileRequest(
        String name,
        String profileImage,
        String currentPassword,
        String newPassword,
        @Pattern(regexp = "^$|^[+]?[0-9\\s\\-()]{7,20}$", message = "Please enter a valid phone number")
        String phoneNumber,
        @Past(message = "Date of birth must be in the past")
        LocalDate dateOfBirth
) {
    public UpdateProfileRequest(String name, String profileImage, String currentPassword, String newPassword) {
        this(name, profileImage, currentPassword, newPassword, null, null);
    }
}
