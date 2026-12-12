package com.onetutor.auth.dto;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Past;
import jakarta.validation.constraints.Pattern;
import java.time.LocalDate;

public record GoogleAuthRequest(
        String idToken,
        @NotBlank @Email String email,
        @NotBlank String name,
        String picture,
        @Pattern(regexp = "^$|^(?!(\\d)\\1{9}$)[6-9]\\d{9}$", message = "Please enter a valid 10-digit mobile number")
        String phoneNumber,
        @Past(message = "Date of birth must be in the past")
        LocalDate dateOfBirth
) {
    public GoogleAuthRequest(String idToken, String email, String name, String picture) {
        this(idToken, email, name, picture, null, null);
    }
}
