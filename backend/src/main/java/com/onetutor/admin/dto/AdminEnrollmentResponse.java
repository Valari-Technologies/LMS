package com.onetutor.admin.dto;

import com.onetutor.enrollment.entity.Enrollment;
import com.onetutor.payment.entity.Payment;

import java.time.Instant;
import java.util.List;

public record AdminEnrollmentResponse(
        Long id,
        Long studentId,
        String studentName,
        String studentEmail,
        Long courseId,
        String courseName,
        Long batchId,
        String batchName,
        String status,
        Instant enrolledAt,
        String pricingType,
        Double amountPaid,
        String courseType,
        String planType,
        List<EnrollmentPaymentItem> payments
) {
    public record EnrollmentPaymentItem(
            Long id,
            Double amount,
            String currency,
            String paymentMethod,
            String transactionId,
            String status,
            String planType,
            String paymentDetails,
            Instant createdAt
    ) {
        public static EnrollmentPaymentItem from(Payment p) {
            return new EnrollmentPaymentItem(
                    p.getId(),
                    p.getAmountDouble(),
                    p.getCurrency(),
                    p.getPaymentMethod(),
                    p.getTransactionId(),
                    p.getStatus() != null ? p.getStatus().name() : "SUCCESS",
                    p.getPlanType(),
                    p.getPaymentDetails(),
                    p.getCreatedAt()
            );
        }
    }

    public AdminEnrollmentResponse(
            Long id,
            Long studentId,
            String studentName,
            String studentEmail,
            Long courseId,
            String courseName,
            Long batchId,
            String batchName,
            String status,
            Instant enrolledAt,
            String pricingType,
            Double amountPaid
    ) {
        this(id, studentId, studentName, studentEmail, courseId, courseName, batchId, batchName, status, enrolledAt, pricingType, amountPaid, "live", "FULL_ACCESS", List.of());
    }

    public AdminEnrollmentResponse(
            Long id,
            Long studentId,
            String studentName,
            String studentEmail,
            Long courseId,
            String courseName,
            Long batchId,
            String batchName,
            String status,
            Instant enrolledAt,
            String pricingType,
            Double amountPaid,
            String courseType,
            String planType
    ) {
        this(id, studentId, studentName, studentEmail, courseId, courseName, batchId, batchName, status, enrolledAt, pricingType, amountPaid, courseType, planType, List.of());
    }

    public static AdminEnrollmentResponse from(Enrollment e) {
        return from(e, List.of());
    }

    public static AdminEnrollmentResponse from(Enrollment e, List<Payment> relatedPayments) {
        String courseType = (e.getCourse() != null && e.getCourse().getCourseType() != null)
                ? e.getCourse().getCourseType()
                : "live";

        List<EnrollmentPaymentItem> paymentItems = (relatedPayments == null || relatedPayments.isEmpty())
                ? List.of()
                : relatedPayments.stream().map(EnrollmentPaymentItem::from).toList();

        double successPaymentsSum = (relatedPayments == null) ? 0.0 : relatedPayments.stream()
                .filter(p -> p.getStatus() == null || p.getStatus() == com.onetutor.payment.entity.PaymentStatus.SUCCESS)
                .mapToDouble(Payment::getAmountDouble)
                .sum();
        double effectiveAmountPaid = Math.max(e.getAmountPaidDouble(), successPaymentsSum);

        return new AdminEnrollmentResponse(
                e.getId(),
                e.getStudent() != null ? e.getStudent().getId() : null,
                e.getStudent() != null ? e.getStudent().getName() : "Unknown Student",
                e.getStudent() != null ? e.getStudent().getEmail() : "",
                e.getCourse() != null ? e.getCourse().getId() : null,
                e.getCourse() != null ? e.getCourse().getName() : "Unknown Course",
                e.getBatch() != null ? e.getBatch().getId() : null,
                e.getBatch() != null ? e.getBatch().getName() : null,
                e.getStatus() != null ? e.getStatus().name() : "active",
                e.getEnrolledAt(),
                e.getPricingType() != null ? e.getPricingType() : "free",
                effectiveAmountPaid,
                courseType,
                e.getPlanType() != null ? e.getPlanType() : "FULL_ACCESS",
                paymentItems
        );
    }
}

