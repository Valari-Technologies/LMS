package com.onetutor.auth.dto;

public record GooglePrepareResponse(
        boolean exists,
        String email,
        String name,
        String picture
) {}
