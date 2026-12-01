package com.onetutor.live.dto;

public record CourseTopPerformerResponse(
        int rank,
        Long studentId,
        String studentName,
        Double attendancePercent,
        Integer attendedSessions,
        Integer totalHeldSessions,
        Integer assessmentObtainedMarks,
        Integer assessmentTotalMarks,
        Double assessmentScorePercent,
        boolean isCurrentUser
) {}
