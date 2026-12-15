package com.onetutor.auth.dto;

import com.onetutor.common.validation.ValidPhoneNumber;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Past;
import java.time.LocalDate;

public record GoogleAuthRequest(
        String idToken,
        @NotBlank @Email String email,
        @NotBlank String name,
        String picture,
        @ValidPhoneNumber(allowBlank = true)
        String phoneNumber,
        @Past(message = "Date of birth must be in the past")
        LocalDate dateOfBirth
) {
    public GoogleAuthRequest(String idToken, String email, String name, String picture) {
        this(idToken, email, name, picture, null, null);
    }
}
