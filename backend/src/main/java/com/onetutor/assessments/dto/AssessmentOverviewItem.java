package com.onetutor.assessments.dto;

/**
 * One assessment-eligible lesson slot across every course/section, whether or
 * not it has a saved {@code Assessment} yet. Backs the admin Assessments page's
 * "overview" in a single query instead of the course x section x content fan-out
 * the page used to do per refresh.
 */
public record AssessmentOverviewItem(
        Long courseId,
        String courseName,
        String batchName,
        Long sectionId,
        String sectionTitle,
        Long contentId,
        String contentTitle,
        AssessmentAdminResponse assessment // null when this slot has no saved assessment yet
) {}
