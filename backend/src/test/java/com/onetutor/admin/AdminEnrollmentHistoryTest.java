package com.onetutor.admin;

import com.onetutor.admin.controller.AdminEnrollmentController;
import com.onetutor.admin.dto.AdminEnrollmentResponse;
import com.onetutor.audit.service.AuditService;
import com.onetutor.batches.repository.BatchRepository;
import com.onetutor.courses.entity.Course;
import com.onetutor.enrollment.entity.Enrollment;
import com.onetutor.enrollment.entity.EnrollmentStatus;
import com.onetutor.enrollment.repository.EnrollmentRepository;
import com.onetutor.notifications.service.NotificationService;
import com.onetutor.payment.entity.Payment;
import com.onetutor.payment.entity.PaymentStatus;
import com.onetutor.payment.repository.PaymentRepository;
import com.onetutor.users.entity.User;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;
import org.springframework.test.util.ReflectionTestUtils;

import java.time.Instant;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class AdminEnrollmentHistoryTest {

    @Mock private EnrollmentRepository enrollmentRepository;
    @Mock private BatchRepository batchRepository;
    @Mock private AuditService auditService;
    @Mock private NotificationService notificationService;
    @Mock private PaymentRepository paymentRepository;

    @Test
    @DisplayName("AdminEnrollmentController attaches chronological payment history and sums total paid across upgrades")
    void listAndHistory_returnsCombinedUpgradePaymentsAndTotal() {
        AdminEnrollmentController controller = new AdminEnrollmentController(
                enrollmentRepository, batchRepository, auditService, notificationService, paymentRepository);

        User student = new User();
        ReflectionTestUtils.setField(student, "id", 10L);
        student.setName("Surya .S");
        student.setEmail("suryavish2003@gmail.com");

        Course course = new Course();
        ReflectionTestUtils.setField(course, "id", 1L);
        course.setName("Mern Full Stack Development");
        course.setCourseType("live");

        Enrollment enrollment = new Enrollment();
        ReflectionTestUtils.setField(enrollment, "id", 20L);
        ReflectionTestUtils.setField(enrollment, "enrolledAt", Instant.parse("2026-12-11T09:00:00Z"));
        enrollment.setStudent(student);
        enrollment.setCourse(course);
        enrollment.setStatus(EnrollmentStatus.active);
        enrollment.setPricingType("subscription");
        enrollment.setPlanType("FULL_ACCESS");
        enrollment.setAmountPaid(397.0);

        Payment initial = new Payment();
        ReflectionTestUtils.setField(initial, "id", 100L);
        initial.setStudent(student);
        initial.setCourse(course);
        initial.setEnrollment(enrollment);
        initial.setAmount(397.0);
        initial.setCurrency("INR");
        initial.setPaymentMethod("RAZORPAY");
        initial.setTransactionId("pay_live_397");
        initial.setStatus(PaymentStatus.SUCCESS);
        initial.setPlanType("LIVE_ONLY");
        initial.setCreatedAt(Instant.parse("2026-12-11T09:00:00Z"));

        Payment upgrade = new Payment();
        ReflectionTestUtils.setField(upgrade, "id", 101L);
        upgrade.setStudent(student);
        upgrade.setCourse(course);
        upgrade.setEnrollment(enrollment);
        upgrade.setAmount(299.0);
        upgrade.setCurrency("INR");
        upgrade.setPaymentMethod("RAZORPAY");
        upgrade.setTransactionId("pay_rec_299");
        upgrade.setStatus(PaymentStatus.SUCCESS);
        upgrade.setPlanType("RECORDED_ONLY");
        upgrade.setPaymentDetails("Razorpay Order: ord_2 | Upgrade: LIVE_ONLY + RECORDED_ONLY -> FULL_ACCESS");
        upgrade.setCreatedAt(Instant.parse("2026-12-12T04:00:00Z"));

        when(enrollmentRepository.findAll(any(PageRequest.class))).thenReturn(new PageImpl<>(List.of(enrollment)));
        when(paymentRepository.findByStudentIdsAndCourseIdsOrderByCreatedAtAsc(any(), any()))
                .thenReturn(List.of(initial, upgrade));

        var listRes = controller.list(null, null, null, 0, 20).data();
        assertEquals(1, listRes.content().size());
        AdminEnrollmentResponse item = listRes.content().get(0);
        assertEquals(696.0, item.amountPaid(), 0.001);
        assertEquals("FULL_ACCESS", item.planType());
        assertEquals(2, item.payments().size());
        assertEquals("LIVE_ONLY", item.payments().get(0).planType());
        assertEquals("RECORDED_ONLY", item.payments().get(1).planType());

        when(enrollmentRepository.findById(20L)).thenReturn(Optional.of(enrollment));
        when(paymentRepository.findHistoryForEnrollment(20L, 10L, 1L)).thenReturn(List.of(initial, upgrade));
        var histRes = controller.paymentHistory(20L).data();
        assertEquals(2, histRes.size());
        assertEquals(397.0, histRes.get(0).amount(), 0.001);
        assertEquals(299.0, histRes.get(1).amount(), 0.001);
    }
}
