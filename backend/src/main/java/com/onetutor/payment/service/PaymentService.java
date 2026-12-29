package com.onetutor.payment.service;

import com.onetutor.audit.service.AuditService;
import com.onetutor.common.PageResponse;
import com.onetutor.common.exceptions.BadRequestException;
import com.onetutor.common.exceptions.ConflictException;
import com.onetutor.common.exceptions.NotFoundException;
import com.onetutor.courses.entity.Course;
import com.onetutor.courses.entity.CourseStatus;
import com.onetutor.courses.repository.CourseRepository;
import com.onetutor.enrollment.dto.EnrollmentResponse;
import com.onetutor.enrollment.entity.Enrollment;
import com.onetutor.enrollment.entity.EnrollmentStatus;
import com.onetutor.enrollment.repository.EnrollmentRepository;
import com.onetutor.enrollment.service.EnrollmentService;
import com.onetutor.notifications.service.NotificationService;
import com.onetutor.payment.dto.CheckoutRequest;
import com.onetutor.payment.dto.PaymentResponse;
import com.onetutor.payment.dto.PaymentStatsResponse;
import com.onetutor.payment.entity.Payment;
import com.onetutor.payment.entity.PaymentStatus;
import com.onetutor.payment.repository.PaymentRepository;
import com.onetutor.users.entity.User;
import com.onetutor.users.entity.UserRole;
import com.onetutor.users.repository.UserRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

@Service
@Transactional
public class PaymentService {

    private static final Logger log = LoggerFactory.getLogger(PaymentService.class);

    private final PaymentRepository paymentRepository;
    private final CourseRepository courseRepository;
    private final EnrollmentRepository enrollmentRepository;
    private final EnrollmentService enrollmentService;
    private final AuditService auditService;
    private final NotificationService notificationService;
    private final UserRepository userRepository;
    private final com.onetutor.coupons.service.CouponService couponService;
    private final com.onetutor.courses.service.CourseService courseService;

    public PaymentService(PaymentRepository paymentRepository,
                          CourseRepository courseRepository,
                          EnrollmentRepository enrollmentRepository,
                          EnrollmentService enrollmentService,
                          AuditService auditService,
                          NotificationService notificationService,
                          UserRepository userRepository,
                          com.onetutor.coupons.service.CouponService couponService,
                          com.onetutor.courses.service.CourseService courseService) {
        this.paymentRepository = paymentRepository;
        this.courseRepository = courseRepository;
        this.enrollmentRepository = enrollmentRepository;
        this.enrollmentService = enrollmentService;
        this.auditService = auditService;
        this.notificationService = notificationService;
        this.userRepository = userRepository;
        this.couponService = couponService;
        this.courseService = courseService;
    }

    public static String normalizePlanType(String planType) {
        if (planType == null || planType.isBlank()) {
            return "FULL_ACCESS";
        }
        String normalized = planType.trim().toUpperCase();
        if ("LIVE_ONLY".equals(normalized) || "RECORDED_ONLY".equals(normalized) || "FULL_ACCESS".equals(normalized)) {
            return normalized;
        }
        return "FULL_ACCESS";
    }

    /**
     * Resolves the resulting enrollment planType when a student already holds an active enrollment
     * and purchases another tier. Buying LIVE_ONLY or RECORDED_ONLY while holding the complementary
     * tier (or buying FULL_ACCESS) unlocks FULL_ACCESS; re-buying the same tier or buying anything
     * while already holding FULL_ACCESS is rejected.
     */
    public static String resolvePlanForPurchase(String existingPlanType, String requestedPlanType) {
        String current = normalizePlanType(existingPlanType);
        String target = normalizePlanType(requestedPlanType);

        if ("FULL_ACCESS".equals(current)) {
            throw new ConflictException("ALREADY_ENROLLED", "You are already actively enrolled with Live + Recording Videos access.");
        }
        if (current.equals(target)) {
            throw new ConflictException("ALREADY_ENROLLED", "You have already purchased this access tier.");
        }
        if (("LIVE_ONLY".equals(current) && ("RECORDED_ONLY".equals(target) || "FULL_ACCESS".equals(target)))
                || ("RECORDED_ONLY".equals(current) && ("LIVE_ONLY".equals(target) || "FULL_ACCESS".equals(target)))) {
            return "FULL_ACCESS";
        }
        throw new ConflictException("ALREADY_ENROLLED", "You are already actively enrolled in this course.");
    }

    @Transactional
    public PaymentResponse processCheckout(CheckoutRequest req, User student) {
        if (student == null) {
            throw new BadRequestException("AUTH_REQUIRED", "Student authentication required for checkout");
        }

        Course course = courseRepository.findById(req.courseId())
                .orElseThrow(() -> new NotFoundException("COURSE_NOT_FOUND", "Course not found"));

        if (course.getStatus() != CourseStatus.published) {
            throw new BadRequestException("COURSE_NOT_AVAILABLE", "Course is not published or currently accepting purchases.");
        }
        if (!courseService.isReadyForPurchase(course)) {
            throw new BadRequestException("COURSE_NOT_AVAILABLE", "This course is not yet ready for enrollment. Please check back soon.");
        }

        String requestedPlanType = normalizePlanType(req.planType());
        Enrollment existingEnrollment = enrollmentRepository
                .findByStudentIdAndCourseIdAndStatus(student.getId(), course.getId(), EnrollmentStatus.active)
                .orElse(null);

        String resolvedPlanType = requestedPlanType;
        boolean isUpgrade = false;
        if (existingEnrollment != null) {
            resolvedPlanType = resolvePlanForPurchase(existingEnrollment.getPlanType(), requestedPlanType);
            isUpgrade = true;
        }

        // This endpoint never touches a payment gateway, so it must never be trusted to
        // decide the amount itself — otherwise any authenticated student could POST
        // {courseId, amount: 0} for a paid course and be enrolled for free. The only
        // legitimate price it may resolve to is zero: either the course is genuinely free,
        // or a coupon (re-validated here server-side, ignoring any client-supplied discount)
        // brings it to zero. Any non-zero price must go through Razorpay instead.
        double originalPrice = course.getPriceDouble() > 0 ? course.getPriceDouble() : 0.0;
        double amountValue = 0.0;
        if (originalPrice > 0) {
            if (req.couponCode() == null || req.couponCode().isBlank()) {
                throw new BadRequestException("PAYMENT_REQUIRED", "This course requires payment. Please complete checkout via Razorpay.");
            }
            var couponResult = couponService.validateCoupon(
                    new com.onetutor.coupons.dto.CouponValidateRequest(req.couponCode(), java.math.BigDecimal.valueOf(originalPrice), course.getId()),
                    student);
            if (!couponResult.valid()) {
                throw new BadRequestException("INVALID_COUPON", couponResult.message() != null ? couponResult.message() : "Invalid or inapplicable coupon.");
            }
            double couponFinalPrice = couponResult.finalPrice() != null ? couponResult.finalPrice().doubleValue() : originalPrice;
            if (couponFinalPrice > 0) {
                throw new BadRequestException("PAYMENT_REQUIRED", "This coupon does not fully cover the course price. Please complete the remaining payment via Razorpay.");
            }
            amountValue = 0.0;
        }
        Double amount = amountValue;
        String currency = course.getCurrency() != null && !course.getCurrency().isBlank() ? course.getCurrency() : (req.currency() != null ? req.currency() : "INR");
        String pricingType = course.getPricingType() != null ? course.getPricingType() : "subscription";
        String period = course.getSubscriptionPeriod() != null ? course.getSubscriptionPeriod() : "lifetime";

        String txnId = req.transactionId();
        if (txnId == null || txnId.isBlank()) {
            txnId = "OT-TXN-" + System.currentTimeMillis() + "-" + UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        }

        String previousPlan = existingEnrollment != null ? normalizePlanType(existingEnrollment.getPlanType()) : null;
        String baseDetails = req.paymentDetails() != null ? req.paymentDetails() : "";
        String fullDetails = isUpgrade
                ? (baseDetails.isBlank() ? "" : baseDetails + " | ") + "Upgrade: " + previousPlan + " + " + requestedPlanType + " -> " + resolvedPlanType
                : baseDetails;

        // Create Payment record
        Payment payment = new Payment();
        payment.setStudent(student);
        payment.setCourse(course);
        payment.setAmount(amount);
        payment.setCurrency(currency);
        payment.setPaymentMethod("FREE_COUPON");
        payment.setTransactionId(txnId);
        payment.setStatus(PaymentStatus.SUCCESS);
        payment.setPricingType(pricingType);
        payment.setSubscriptionPeriod(period);
        payment.setPlanType(requestedPlanType);
        payment.setPaymentDetails(fullDetails);
        payment.setCreatedAt(Instant.now());

        payment = paymentRepository.save(payment);

        Enrollment enrollment;
        if (isUpgrade) {
            existingEnrollment.setPlanType(resolvedPlanType);
            existingEnrollment.setPaymentId(payment.getId());
            existingEnrollment.setAmountPaid(existingEnrollment.getAmountPaidDouble() + (amount != null ? amount : 0.0));
            enrollment = enrollmentRepository.save(existingEnrollment);
            payment.setEnrollment(enrollment);
            payment = paymentRepository.save(payment);
        } else {
            // Perform enrolled course registration
            EnrollmentResponse enrResponse = enrollmentService.enrollPaidCourse(
                    course.getId(),
                    req.batchId(),
                    student,
                    payment.getId(),
                    pricingType,
                    amount
            );

            enrollment = enrollmentRepository.findById(enrResponse.id()).orElse(null);
            if (enrollment != null) {
                enrollment.setPlanType(resolvedPlanType);
                enrollmentRepository.save(enrollment);
                payment.setEnrollment(enrollment);
                payment = paymentRepository.save(payment);
            }
        }

        // Record coupon redemption if coupon was applied — discount is always the full
        // server-computed original price here, since this endpoint only ever accepts
        // coupons that fully cover the course price (see the validation above).
        if (req.couponCode() != null && !req.couponCode().isBlank()) {
            couponService.recordRedemption(req.couponCode(), student, payment.getId(), java.math.BigDecimal.valueOf(originalPrice));
        }

        // Audit log
        String actionType = isUpgrade ? "PLAN_UPGRADED" : "PAYMENT_COMPLETED";
        String actionSummary = isUpgrade
                ? "Student " + student.getName() + " upgraded plan to " + resolvedPlanType + " via " + requestedPlanType + " (" + currency + " " + amount + ") for course '" + course.getName() + "' (Txn: " + txnId + ")"
                : "Student " + student.getName() + " completed payment of " + currency + " " + amount + " for course '" + course.getName() + "' (Txn: " + txnId + ")";
        auditService.log(student, actionType, "payment", payment.getId(), actionSummary);

        // Notify Admins
        try {
            List<User> admins = userRepository.findByRole(UserRole.super_admin);
            if (admins != null && !admins.isEmpty()) {
                String adminTitle = (isUpgrade ? "Course Plan Upgrade: " : "New Course Purchase: ") + course.getName();
                String adminMsg = student.getName() + " (" + student.getEmail() + ") "
                        + (isUpgrade ? "upgraded to " + resolvedPlanType + " on '" : "purchased '")
                        + course.getName() + "' for " + currency + " " + amount + " (Txn: " + txnId + ").";
                notificationService.notifyUsers(admins, adminTitle, adminMsg,
                        com.onetutor.notifications.entity.NotificationType.ENROLLMENT,
                        course.getThumbnail(), "/admin/enrollments");
            }
        } catch (Exception e) {
            log.warn("Failed to notify admins of course payment: {}", e.getMessage());
        }

        return PaymentResponse.from(payment);
    }

    @Transactional(readOnly = true)
    public PageResponse<PaymentResponse> getMyPayments(User student, Pageable pageable) {
        Page<Payment> page = paymentRepository.findByStudentIdOrderByCreatedAtDesc(student.getId(), pageable);
        return PageResponse.from(page.map(PaymentResponse::from));
    }

    @Transactional(readOnly = true)
    public PageResponse<PaymentResponse> getAdminPayments(String search, Pageable pageable) {
        String cleanSearch = (search == null || search.isBlank()) ? null : search.trim();
        Page<Payment> page;
        if (cleanSearch == null) {
            page = paymentRepository.findAllByOrderByCreatedAtDesc(pageable);
        } else {
            page = paymentRepository.searchPayments(cleanSearch, pageable);
        }
        return PageResponse.from(page.map(PaymentResponse::from));
    }

    @Transactional(readOnly = true)
    public PaymentStatsResponse getPaymentStats() {
        Double totalRev = paymentRepository.calculateTotalRevenue();
        long successCount = paymentRepository.countByStatus(PaymentStatus.SUCCESS);
        long failedCount = paymentRepository.countByStatus(PaymentStatus.FAILED);
        return new PaymentStatsResponse(totalRev != null ? totalRev : 0.0, successCount, failedCount);
    }
}
