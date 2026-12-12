package com.onetutor.auth.dto;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Past;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.time.LocalDate;

public record RegisterRequest(
        @NotBlank(message = "Name is required")
        @Size(max = 100)
        @Pattern(regexp = "^[A-Za-z\\u00C0-\\u024F]+(?:[\\s'.\\-][A-Za-z\\u00C0-\\u024F]+)*$",
                message = "Name must contain letters only (no numbers, symbols, or tags)")
        String name,

        @NotBlank(message = "Email is required")
        @Email(message = "Email must be a valid address")
        String email,

        @NotBlank(message = "Password is required")
        @Pattern(regexp = "^(?=.*[A-Za-z])(?=.*\\d).{8,}$",
                message = "Password must be at least 8 characters and include both letters and numbers")
        String password,

        @NotBlank(message = "Phone number is required")
        @Pattern(regexp = "^(?!(\\d)\\1{9}$)[6-9]\\d{9}$", message = "Please enter a valid 10-digit mobile number")
        String phoneNumber,

        @NotNull(message = "Date of birth is required")
        @Past(message = "Date of birth must be in the past")
        LocalDate dateOfBirth
) {}
