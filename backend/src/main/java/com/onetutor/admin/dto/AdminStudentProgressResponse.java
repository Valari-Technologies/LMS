package com.onetutor.admin.dto;

import java.time.Instant;

public record AdminStudentProgressResponse(
        Long studentId,
        String studentName,
        String studentEmail,
        Long courseId,
        String courseName,
        String courseType,
        String planType,
        double progressPercent,
        long completedContents,
        long totalContents,
        Instant enrolledAt,
        Instant lastAccessedAt
) {}
