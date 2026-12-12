package com.onetutor.auth.dto;

import com.fasterxml.jackson.annotation.JsonIgnore;

// accessToken/refreshToken are carried in httpOnly cookies, not the response body —
// @JsonIgnore keeps them out of the JSON while AuthController still reads them off
// this record (in plain Java) to build those cookies.
public record AuthResponse(
        @JsonIgnore String accessToken,
        @JsonIgnore String refreshToken,
        long expiresIn,
        UserSummary user
) {}
