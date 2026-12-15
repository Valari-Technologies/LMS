package com.onetutor.auth.dto;

import com.onetutor.common.validation.ValidPassword;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record VerifyResetPasswordOtpRequest(
        @NotBlank @Email String email,
        @NotBlank @Size(min = 6, max = 6, message = "OTP must be 6 digits") String otp,
        @NotBlank
        @ValidPassword
        String newPassword
) {}
