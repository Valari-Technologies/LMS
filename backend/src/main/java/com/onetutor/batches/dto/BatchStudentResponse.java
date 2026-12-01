package com.onetutor.batches.dto;

import com.onetutor.enrollment.entity.Enrollment;

import java.time.Instant;

public record BatchStudentResponse(
        Long enrollmentId,
        Long studentId,
        String studentName,
        String studentEmail,
        String profileImage,
        String status,
        Instant enrolledAt,
        Double progressPercent,
        Integer completedContents,
        Integer totalContents,
        Double attendanceRate,
        Integer attendedSessions,
        Integer totalHeldSessions,
        Integer missedSessions,
        String planType,
        String pricingType,
        Double amountPaid,
        Integer assessmentObtainedMarks,
        Integer assessmentTotalMarks,
        Double assessmentScorePercent,
        Integer assessmentsAttempted
) {
    public BatchStudentResponse(
            Long enrollmentId,
            Long studentId,
            String studentName,
            String studentEmail,
            String profileImage,
            String status,
            Instant enrolledAt,
            Double progressPercent,
            Integer completedContents,
            Integer totalContents,
            Double attendanceRate,
            Integer attendedSessions,
            Integer totalHeldSessions,
            Integer missedSessions,
            String planType,
            String pricingType,
            Double amountPaid
    ) {
        this(enrollmentId, studentId, studentName, studentEmail, profileImage, status, enrolledAt,
                progressPercent, completedContents, totalContents, attendanceRate, attendedSessions,
                totalHeldSessions, missedSessions, planType, pricingType, amountPaid,
                0, 0, 0.0, 0);
    }

    public static BatchStudentResponse from(Enrollment e, Double progressPercent, Integer completedContents, Integer totalContents,
                                            Double attendanceRate, Integer attendedSessions, Integer totalHeldSessions, Integer missedSessions,
                                            Integer assessmentObtainedMarks, Integer assessmentTotalMarks, Double assessmentScorePercent, Integer assessmentsAttempted) {
        return new BatchStudentResponse(
                e.getId(),
                e.getStudent().getId(),
                e.getStudent().getName(),
                e.getStudent().getEmail(),
                e.getStudent().getProfileImage(),
                e.getStatus() != null ? e.getStatus().name() : "active",
                e.getEnrolledAt(),
                progressPercent != null ? progressPercent : 0.0,
                completedContents != null ? completedContents : 0,
                totalContents != null ? totalContents : 0,
                attendanceRate != null ? attendanceRate : 100.0,
                attendedSessions != null ? attendedSessions : 0,
                totalHeldSessions != null ? totalHeldSessions : 0,
                missedSessions != null ? missedSessions : 0,
                e.getPlanType() != null ? e.getPlanType() : "FULL_ACCESS",
                e.getPricingType() != null ? e.getPricingType() : "free",
                e.getAmountPaidDouble(),
                assessmentObtainedMarks != null ? assessmentObtainedMarks : 0,
                assessmentTotalMarks != null ? assessmentTotalMarks : 0,
                assessmentScorePercent != null ? assessmentScorePercent : 0.0,
                assessmentsAttempted != null ? assessmentsAttempted : 0
        );
    }

    public static BatchStudentResponse from(Enrollment e, Double progressPercent, Integer completedContents, Integer totalContents,
                                            Double attendanceRate, Integer attendedSessions, Integer totalHeldSessions, Integer missedSessions) {
        return from(e, progressPercent, completedContents, totalContents,
                attendanceRate, attendedSessions, totalHeldSessions, missedSessions,
                0, 0, 0.0, 0);
    }

    public static BatchStudentResponse from(Enrollment e, Double progressPercent, Integer completedContents, Integer totalContents) {
        return from(e, progressPercent, completedContents, totalContents, 100.0, 0, 0, 0);
    }

    public static BatchStudentResponse from(Enrollment e) {
        return from(e, 0.0, 0, 0, 100.0, 0, 0, 0);
    }
}
