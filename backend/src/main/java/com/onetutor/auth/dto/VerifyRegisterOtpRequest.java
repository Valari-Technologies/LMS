package com.onetutor.auth.dto;

import com.onetutor.common.validation.ValidPhoneNumber;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Past;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.time.LocalDate;

public record VerifyRegisterOtpRequest(
        @NotBlank @Size(min = 2, max = 100)
        @Pattern(regexp = "^[A-Za-z\\u00C0-\\u024F]+(?:[\\s'.\\-][A-Za-z\\u00C0-\\u024F]+)*$",
                message = "Name must contain letters only (no numbers, symbols, or tags)")
        String name,
        @NotBlank @Email String email,
        @NotBlank
        @Pattern(regexp = "^(?=.*[A-Za-z])(?=.*\\d).{8,}$",
                message = "Password must be at least 8 characters and include both letters and numbers")
        String password,
        @NotBlank @Size(min = 6, max = 6, message = "OTP must be 6 digits") String otp,
        @NotBlank(message = "Phone number is required")
        @ValidPhoneNumber
        String phoneNumber,
        @NotNull(message = "Date of birth is required")
        @Past(message = "Date of birth must be in the past")
        LocalDate dateOfBirth
) {}
