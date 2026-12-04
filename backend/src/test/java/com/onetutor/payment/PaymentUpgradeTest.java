package com.onetutor.payment;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.onetutor.audit.service.AuditService;
import com.onetutor.common.exceptions.ConflictException;
import com.onetutor.config.RazorpayProperties;
import com.onetutor.coupons.service.CouponService;
import com.onetutor.courses.entity.Course;
import com.onetutor.courses.entity.CourseStatus;
import com.onetutor.courses.repository.CourseRepository;
import com.onetutor.enrollment.entity.Enrollment;
import com.onetutor.enrollment.entity.EnrollmentStatus;
import com.onetutor.enrollment.repository.EnrollmentRepository;
import com.onetutor.enrollment.service.EnrollmentService;
import com.onetutor.notifications.service.NotificationService;
import com.onetutor.payment.dto.CheckoutRequest;
import com.onetutor.payment.dto.RazorpayOrderRequest;
import com.onetutor.payment.dto.RazorpayOrderResponse;
import com.onetutor.payment.dto.RazorpayVerifyRequest;
import com.onetutor.payment.entity.Payment;
import com.onetutor.payment.repository.PaymentRepository;
import com.onetutor.payment.service.PaymentService;
import com.onetutor.payment.service.RazorpayService;
import com.onetutor.users.entity.User;
import com.onetutor.users.entity.UserRole;
import com.onetutor.users.repository.UserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.Collections;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class PaymentUpgradeTest {

    @Mock private PaymentRepository paymentRepository;
    @Mock private CourseRepository courseRepository;
    @Mock private EnrollmentRepository enrollmentRepository;
    @Mock private EnrollmentService enrollmentService;
    @Mock private AuditService auditService;
    @Mock private NotificationService notificationService;
    @Mock private UserRepository userRepository;
    @Mock private CouponService couponService;

    private PaymentService paymentService;
    private RazorpayService razorpayService;
    private User student;
    private Course course;

    @BeforeEach
    void setUp() {
        paymentService = new PaymentService(
                paymentRepository, courseRepository, enrollmentRepository,
                enrollmentService, auditService, notificationService,
                userRepository, couponService
        );

        RazorpayProperties props = new RazorpayProperties();
        props.setEnabled(true);
        props.setKeyId("rzp_test_placeholder");
        props.setKeySecret("placeholder_secret");

        razorpayService = new RazorpayService(
                props, courseRepository, paymentRepository, enrollmentRepository,
                enrollmentService, auditService, notificationService,
                userRepository, new ObjectMapper(), couponService
        );

        student = new User();
        ReflectionTestUtils.setField(student, "id", 10L);
        student.setName("Alex Student");
        student.setEmail("alex@example.com");
        student.setRole(UserRole.student);

        course = new Course();
        ReflectionTestUtils.setField(course, "id", 2L);
        course.setName("Java Full Stack");
        course.setStatus(CourseStatus.published);
        course.setPrice(1.50);
        course.setCurrency("INR");
    }

    @Test
    @DisplayName("resolvePlanForPurchase upgrades complementary single-tier purchases to FULL_ACCESS and rejects duplicates")
    void resolvePlanRules() {
        assertEquals("FULL_ACCESS", PaymentService.resolvePlanForPurchase("RECORDED_ONLY", "LIVE_ONLY"));
        assertEquals("FULL_ACCESS", PaymentService.resolvePlanForPurchase("RECORDED_ONLY", "FULL_ACCESS"));
        assertEquals("FULL_ACCESS", PaymentService.resolvePlanForPurchase("LIVE_ONLY", "RECORDED_ONLY"));
        assertEquals("FULL_ACCESS", PaymentService.resolvePlanForPurchase("LIVE_ONLY", "FULL_ACCESS"));

        assertThrows(ConflictException.class, () -> PaymentService.resolvePlanForPurchase("FULL_ACCESS", "LIVE_ONLY"));
        assertThrows(ConflictException.class, () -> PaymentService.resolvePlanForPurchase("FULL_ACCESS", "RECORDED_ONLY"));
        assertThrows(ConflictException.class, () -> PaymentService.resolvePlanForPurchase("FULL_ACCESS", "FULL_ACCESS"));
        assertThrows(ConflictException.class, () -> PaymentService.resolvePlanForPurchase("RECORDED_ONLY", "RECORDED_ONLY"));
        assertThrows(ConflictException.class, () -> PaymentService.resolvePlanForPurchase("LIVE_ONLY", "LIVE_ONLY"));
    }

    @Test
    @DisplayName("Student with RECORDED_ONLY buying LIVE_ONLY via Razorpay upgrades enrollment to FULL_ACCESS")
    void razorpayVerify_upgradesRecordedOnlyViaLiveOnly() {
        Enrollment existing = new Enrollment();
        ReflectionTestUtils.setField(existing, "id", 50L);
        existing.setStudent(student);
        existing.setCourse(course);
        existing.setStatus(EnrollmentStatus.active);
        existing.setPlanType("RECORDED_ONLY");
        existing.setAmountPaid(1.0);

        when(courseRepository.findById(2L)).thenReturn(Optional.of(course));
        when(enrollmentRepository.findByStudentIdAndCourseIdAndStatus(10L, 2L, EnrollmentStatus.active))
                .thenReturn(Optional.of(existing));
        when(paymentRepository.save(any(Payment.class))).thenAnswer(inv -> {
            Payment p = inv.getArgument(0);
            if (p.getId() == null) ReflectionTestUtils.setField(p, "id", 99L);
            return p;
        });
        when(enrollmentRepository.save(any(Enrollment.class))).thenAnswer(inv -> inv.getArgument(0));
        when(userRepository.findByRole(UserRole.super_admin)).thenReturn(Collections.emptyList());

        RazorpayOrderResponse order = razorpayService.createOrder(
                new RazorpayOrderRequest(2L, null, 1.0, "INR", null, "LIVE_ONLY"), student);
        assertNotNull(order.orderId());

        razorpayService.verifyPayment(
                new RazorpayVerifyRequest(2L, null, 1.0, "INR", order.orderId(), "pay_sim_123", "sig", null, "LIVE_ONLY"),
                student
        );

        assertEquals("FULL_ACCESS", existing.getPlanType());
        assertEquals(2.0, existing.getAmountPaidDouble(), 0.001);
        verify(enrollmentService, never()).enrollPaidCourse(any(), any(), any(), any(), any(), any());
    }

    @Test
    @DisplayName("Student with LIVE_ONLY buying RECORDED_ONLY via checkout upgrades enrollment to FULL_ACCESS")
    void checkout_upgradesLiveOnlyViaRecordedOnly() {
        Enrollment existing = new Enrollment();
        ReflectionTestUtils.setField(existing, "id", 51L);
        existing.setStudent(student);
        existing.setCourse(course);
        existing.setStatus(EnrollmentStatus.active);
        existing.setPlanType("LIVE_ONLY");
        existing.setAmountPaid(1.0);

        when(courseRepository.findById(2L)).thenReturn(Optional.of(course));
        when(enrollmentRepository.findByStudentIdAndCourseIdAndStatus(10L, 2L, EnrollmentStatus.active))
                .thenReturn(Optional.of(existing));
        when(paymentRepository.save(any(Payment.class))).thenAnswer(inv -> {
            Payment p = inv.getArgument(0);
            if (p.getId() == null) ReflectionTestUtils.setField(p, "id", 100L);
            return p;
        });
        when(enrollmentRepository.save(any(Enrollment.class))).thenAnswer(inv -> inv.getArgument(0));
        when(userRepository.findByRole(UserRole.super_admin)).thenReturn(Collections.emptyList());

        paymentService.processCheckout(
                new CheckoutRequest(2L, null, 0.0, "INR", "FREE_COUPON", null, "Coupon", null, 0.0, "RECORDED_ONLY"),
                student
        );

        assertEquals("FULL_ACCESS", existing.getPlanType());
        verify(enrollmentService, never()).enrollPaidCourse(any(), any(), any(), any(), any(), any());
    }
}
