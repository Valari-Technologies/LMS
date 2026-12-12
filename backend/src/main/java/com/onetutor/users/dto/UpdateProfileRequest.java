package com.onetutor.users.dto;

import jakarta.validation.constraints.Past;
import jakarta.validation.constraints.Pattern;
import java.time.LocalDate;

public record UpdateProfileRequest(
        @Pattern(regexp = "^$|^[A-Za-z\\u00C0-\\u024F]+(?:[\\s'.\\-][A-Za-z\\u00C0-\\u024F]+)*$",
                message = "Name must contain letters only (no numbers, symbols, or tags)")
        String name,
        String profileImage,
        String currentPassword,
        @Pattern(regexp = "^$|^(?=.*[A-Za-z])(?=.*\\d).{8,}$",
                message = "Password must be at least 8 characters and include both letters and numbers")
        String newPassword,
        @Pattern(regexp = "^$|^(?!(\\d)\\1{9}$)[6-9]\\d{9}$", message = "Please enter a valid 10-digit mobile number")
        String phoneNumber,
        @Past(message = "Date of birth must be in the past")
        LocalDate dateOfBirth
) {
    public UpdateProfileRequest(String name, String profileImage, String currentPassword, String newPassword) {
        this(name, profileImage, currentPassword, newPassword, null, null);
    }
}
