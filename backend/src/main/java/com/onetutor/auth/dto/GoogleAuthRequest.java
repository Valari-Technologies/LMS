package com.onetutor.auth.dto;

import com.onetutor.common.validation.ValidDateOfBirth;
import com.onetutor.common.validation.ValidPhoneNumber;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import java.time.LocalDate;

public record GoogleAuthRequest(
        String idToken,
        @NotBlank @Email String email,
        @NotBlank String name,
        String picture,
        @ValidPhoneNumber(allowBlank = true)
        String phoneNumber,
        @ValidDateOfBirth(allowNull = true)
        LocalDate dateOfBirth
) {
    public GoogleAuthRequest(String idToken, String email, String name, String picture) {
        this(idToken, email, name, picture, null, null);
    }
}
