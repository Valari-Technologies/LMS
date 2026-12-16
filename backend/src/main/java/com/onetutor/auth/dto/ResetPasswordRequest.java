package com.onetutor.auth.dto;

import com.onetutor.common.validation.ValidPassword;
import jakarta.validation.constraints.NotBlank;

public record ResetPasswordRequest(
        @NotBlank String token,
        @NotBlank
        @ValidPassword
        String newPassword
) {}
