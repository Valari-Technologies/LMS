package com.onetutor.payment.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.onetutor.audit.service.AuditService;
import com.onetutor.common.exceptions.BadRequestException;
import com.onetutor.common.exceptions.ConflictException;
import com.onetutor.common.exceptions.NotFoundException;
import com.onetutor.config.RazorpayProperties;
import com.onetutor.courses.entity.Course;
import com.onetutor.courses.entity.CourseStatus;
import com.onetutor.courses.repository.CourseRepository;
import com.onetutor.enrollment.dto.EnrollmentResponse;
import com.onetutor.enrollment.entity.Enrollment;
import com.onetutor.enrollment.entity.EnrollmentStatus;
import com.onetutor.enrollment.repository.EnrollmentRepository;
import com.onetutor.enrollment.service.EnrollmentService;
import com.onetutor.notifications.service.NotificationService;
import com.onetutor.payment.dto.*;
import com.onetutor.payment.entity.Payment;
import com.onetutor.payment.entity.PaymentStatus;
import com.onetutor.payment.repository.PaymentRepository;
import com.onetutor.users.entity.User;
import com.onetutor.users.entity.UserRole;
import com.onetutor.users.repository.UserRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;

@Service
public class RazorpayService {

    private static final Logger log = LoggerFactory.getLogger(RazorpayService.class);

    private final RazorpayProperties razorpayProperties;
    private final CourseRepository courseRepository;
    private final PaymentRepository paymentRepository;
    private final EnrollmentRepository enrollmentRepository;
    private final EnrollmentService enrollmentService;
    private final AuditService auditService;
    private final NotificationService notificationService;
    private final UserRepository userRepository;
    private final ObjectMapper objectMapper;
    private final com.onetutor.coupons.service.CouponService couponService;
    private final com.onetutor.courses.service.CourseService courseService;
    private final HttpClient httpClient;

    public RazorpayService(RazorpayProperties razorpayProperties,
                           CourseRepository courseRepository,
                           PaymentRepository paymentRepository,
                           EnrollmentRepository enrollmentRepository,
                           EnrollmentService enrollmentService,
                           AuditService auditService,
                           NotificationService notificationService,
                           UserRepository userRepository,
                           ObjectMapper objectMapper,
                           com.onetutor.coupons.service.CouponService couponService,
                           com.onetutor.courses.service.CourseService courseService) {
        this.razorpayProperties = razorpayProperties;
        this.courseRepository = courseRepository;
        this.paymentRepository = paymentRepository;
        this.enrollmentRepository = enrollmentRepository;
        this.enrollmentService = enrollmentService;
        this.auditService = auditService;
        this.notificationService = notificationService;
        this.userRepository = userRepository;
        this.objectMapper = objectMapper;
        this.couponService = couponService;
        this.courseService = courseService;
        this.httpClient = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(10))
                .build();
    }

    /**
     * The price actually charged must always be computed here from the course's own
     * price plus a server-validated coupon — never trusted from the client (req.amount()),
     * otherwise a student could set an arbitrary amount for the Razorpay order/verification
     * and pay a fraction of a real course's price. Mirrors the same validation
     * PaymentService.processCheckout already applies to its free/fully-coupon-covered path.
     */
    private Double resolveServerSidePrice(Course course, String couponCode, User student) {
        double originalPrice = course.getPriceDouble() > 0 ? course.getPriceDouble() : 0.0;
        if (originalPrice <= 0) {
            return 0.0;
        }
        if (couponCode == null || couponCode.isBlank()) {
            return originalPrice;
        }
        var couponResult = couponService.validateCoupon(
                new com.onetutor.coupons.dto.CouponValidateRequest(couponCode, java.math.BigDecimal.valueOf(originalPrice), course.getId()),
                student);
        if (!couponResult.valid()) {
            throw new BadRequestException("INVALID_COUPON", couponResult.message() != null ? couponResult.message() : "Invalid or inapplicable coupon.");
        }
        return couponResult.finalPrice() != null ? couponResult.finalPrice().doubleValue() : originalPrice;
    }

    public RazorpayOrderResponse createOrder(RazorpayOrderRequest req, User student) {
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

        String requestedPlanType = PaymentService.normalizePlanType(req.planType());
        Enrollment existingEnrollment = enrollmentRepository
                .findByStudentIdAndCourseIdAndStatus(student.getId(), course.getId(), EnrollmentStatus.active)
                .orElse(null);
        if (existingEnrollment != null) {
            PaymentService.resolvePlanForPurchase(existingEnrollment.getPlanType(), requestedPlanType);
        }

        Double amount = resolveServerSidePrice(course, req.couponCode(), student);

        String currency = (req.currency() != null && !req.currency().isBlank())
                ? req.currency().toUpperCase()
                : (course.getCurrency() != null && !course.getCurrency().isBlank() ? course.getCurrency().toUpperCase() : "INR");

        long amountInPaise = Math.round(amount * 100);

        // No simulated/sandbox fallback here: if real Razorpay keys aren't configured on
        // the server, checkout must fail loudly rather than silently fabricate a fake
        // order that the verify step would then accept without ever checking a real
        // payment occurred. Use real Razorpay TEST-mode keys (rzp_test_...) for local/dev
        // testing instead — those go through this exact same code path and Razorpay's own
        // signature verification, just with test cards/UPI instead of real money.
        if (!razorpayProperties.isConfigured()) {
            throw new BadRequestException("RAZORPAY_NOT_CONFIGURED", "Online payments are not configured on the server yet. Please contact support.");
        }

        String orderId;
        boolean isLiveMode;
        try {
            orderId = callRazorpayApiCreateOrder(amountInPaise, currency, course.getId(), student.getId(), requestedPlanType);
            isLiveMode = !razorpayProperties.getKeyId().startsWith("rzp_test_");
        } catch (Exception e) {
            log.error("Failed to create Razorpay order via API: {}", e.getMessage(), e);
            throw new BadRequestException("RAZORPAY_API_ERROR", "Could not initialize Razorpay order. " + e.getMessage());
        }

        return new RazorpayOrderResponse(
                orderId,
                amount,
                amountInPaise,
                currency,
                razorpayProperties.getKeyId(),
                course.getName(),
                student.getName(),
                student.getEmail(),
                isLiveMode,
                razorpayProperties.isConfigured()
        );
    }

    public Map<String, Object> getConfig() {
        boolean configured = razorpayProperties.isConfigured();
        boolean isLive = configured && !razorpayProperties.getKeyId().startsWith("rzp_test_");
        String mode = !configured ? "SIMULATION" : (isLive ? "LIVE" : "TEST");
        return Map.of(
                "keyId", configured ? razorpayProperties.getKeyId() : "rzp_test_placeholder",
                "currency", razorpayProperties.getCurrency(),
                "enabled", razorpayProperties.isEnabled(),
                "isConfigured", configured,
                "isLiveMode", isLive,
                "mode", mode
        );
    }

    @Transactional
    public PaymentResponse verifyPayment(RazorpayVerifyRequest req, User student) {
        if (student == null) {
            throw new BadRequestException("AUTH_REQUIRED", "Student authentication required for checkout verification");
        }

        Course course = courseRepository.findById(req.courseId())
                .orElseThrow(() -> new NotFoundException("COURSE_NOT_FOUND", "Course not found"));

        if (course.getStatus() != CourseStatus.published) {
            throw new BadRequestException("COURSE_NOT_AVAILABLE", "Course is not published or currently accepting purchases.");
        }
        if (!courseService.isReadyForPurchase(course)) {
            throw new BadRequestException("COURSE_NOT_AVAILABLE", "This course is not yet ready for enrollment. Please check back soon.");
        }

        String requestedPlanType = PaymentService.normalizePlanType(req.planType());
        Enrollment existingEnrollment = enrollmentRepository
                .findByStudentIdAndCourseIdAndStatus(student.getId(), course.getId(), EnrollmentStatus.active)
                .orElse(null);
        String resolvedPlanType = requestedPlanType;
        boolean isUpgrade = false;
        if (existingEnrollment != null) {
            resolvedPlanType = PaymentService.resolvePlanForPurchase(existingEnrollment.getPlanType(), requestedPlanType);
            isUpgrade = true;
        }

        // Verify Razorpay HMAC-SHA256 signature. No configured-keys escape hatch here:
        // a payment can only be verified against real Razorpay credentials, never skipped.
        if (!razorpayProperties.isConfigured()) {
            throw new BadRequestException("RAZORPAY_NOT_CONFIGURED", "Online payments are not configured on the server yet. Please contact support.");
        }
        if (req.razorpaySignature() == null || req.razorpaySignature().isBlank()) {
            throw new BadRequestException("SIGNATURE_REQUIRED", "Razorpay payment signature is required");
        }

        boolean isValid = verifySignature(req.razorpayOrderId(), req.razorpayPaymentId(), req.razorpaySignature(), razorpayProperties.getKeySecret());
        if (!isValid) {
            log.warn("Razorpay signature verification failed for orderId: {}, paymentId: {}", req.razorpayOrderId(), req.razorpayPaymentId());
            throw new BadRequestException("INVALID_SIGNATURE", "Razorpay signature verification failed. Transaction cannot be validated.");
        }

        Double amount = resolveServerSidePrice(course, req.couponCode(), student);

        String currency = (req.currency() != null && !req.currency().isBlank())
                ? req.currency().toUpperCase()
                : (course.getCurrency() != null && !course.getCurrency().isBlank() ? course.getCurrency().toUpperCase() : "INR");

        String pricingType = course.getPricingType() != null ? course.getPricingType() : "subscription";
        String period = course.getSubscriptionPeriod() != null ? course.getSubscriptionPeriod() : "lifetime";

        String couponNote = (req.couponCode() != null && !req.couponCode().isBlank())
                ? " | Coupon: " + req.couponCode().toUpperCase()
                : "";

        String previousPlan = existingEnrollment != null ? PaymentService.normalizePlanType(existingEnrollment.getPlanType()) : null;
        String upgradeNote = isUpgrade
                ? " | Upgrade: " + previousPlan + " + " + requestedPlanType + " -> " + resolvedPlanType
                : "";

        // Create Payment record
        Payment payment = new Payment();
        payment.setStudent(student);
        payment.setCourse(course);
        payment.setAmount(amount);
        payment.setCurrency(currency);
        payment.setPaymentMethod("RAZORPAY");
        payment.setTransactionId(req.razorpayPaymentId());
        payment.setStatus(PaymentStatus.SUCCESS);
        payment.setPricingType(pricingType);
        payment.setSubscriptionPeriod(period);
        payment.setPlanType(requestedPlanType);
        payment.setPaymentDetails("Razorpay Order: " + req.razorpayOrderId() + " | Payment ID: " + req.razorpayPaymentId() + couponNote + upgradeNote);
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

        // Record coupon redemption if couponCode was supplied
        if (req.couponCode() != null && !req.couponCode().isBlank()) {
            Double origPrice = course.getPriceDouble() > 0 ? course.getPriceDouble() : 0.0;
            Double paidAmount = amount != null ? amount : 0.0;
            java.math.BigDecimal discount = java.math.BigDecimal.valueOf(Math.max(0.0, origPrice - paidAmount));
            couponService.recordRedemption(req.couponCode(), student, payment.getId(), discount);
        }

        // Audit log
        String auditAction = isUpgrade ? "PLAN_UPGRADED" : "PAYMENT_COMPLETED";
        String auditDesc = isUpgrade
                ? "Student " + student.getName() + " upgraded plan to " + resolvedPlanType + " via " + requestedPlanType + " (" + currency + " " + amount + ") for course '" + course.getName() + "' (Razorpay Txn: " + req.razorpayPaymentId() + ")"
                : "Student " + student.getName() + " completed Razorpay payment of " + currency + " " + amount + " for course '" + course.getName() + "' (Razorpay Txn: " + req.razorpayPaymentId() + ")";
        auditService.log(student, auditAction, "payment", payment.getId(), auditDesc);

        // Notify Admins
        try {
            List<User> admins = userRepository.findByRole(UserRole.super_admin);
            if (admins != null && !admins.isEmpty()) {
                String adminTitle = (isUpgrade ? "Course Plan Upgrade via Razorpay: " : "New Course Purchase via Razorpay: ") + course.getName();
                String adminMsg = student.getName() + " (" + student.getEmail() + ") "
                        + (isUpgrade ? "upgraded to " + resolvedPlanType + " on '" : "purchased '")
                        + course.getName() + "' for " + currency + " " + amount + " (Razorpay ID: " + req.razorpayPaymentId() + ").";
                notificationService.notifyUsers(admins, adminTitle, adminMsg,
                        com.onetutor.notifications.entity.NotificationType.ENROLLMENT,
                        course.getThumbnail(), "/admin/enrollments");
            }
        } catch (Exception e) {
            log.warn("Failed to notify admins of Razorpay course payment: {}", e.getMessage());
        }

        return PaymentResponse.from(payment);
    }

    /**
     * Safety net for the checkout flow: if a student's browser closes right after Razorpay
     * captures the payment but before the client calls /razorpay/verify, this webhook still
     * lands the enrollment. Idempotent against the client-side verify path via transactionId.
     */
    @Transactional
    public void handleWebhook(String rawBody, String signatureHeader) {
        if (!razorpayProperties.isWebhookConfigured()) {
            throw new BadRequestException("WEBHOOK_NOT_CONFIGURED", "Razorpay webhook secret is not configured on the server");
        }
        if (signatureHeader == null || signatureHeader.isBlank()) {
            throw new BadRequestException("SIGNATURE_REQUIRED", "X-Razorpay-Signature header is required");
        }
        if (!verifySignatureRaw(rawBody, signatureHeader, razorpayProperties.getWebhookSecret())) {
            log.warn("Razorpay webhook signature verification failed");
            throw new BadRequestException("INVALID_SIGNATURE", "Razorpay webhook signature verification failed");
        }

        JsonNode root;
        try {
            root = objectMapper.readTree(rawBody);
        } catch (Exception e) {
            throw new BadRequestException("INVALID_PAYLOAD", "Could not parse Razorpay webhook payload");
        }

        String event = root.path("event").asText("");
        if (!"payment.captured".equals(event)) {
            log.info("Razorpay webhook received event '{}' — no action taken", event);
            return;
        }

        JsonNode paymentEntity = root.path("payload").path("payment").path("entity");
        String razorpayPaymentId = paymentEntity.path("id").asText(null);
        String razorpayOrderId = paymentEntity.path("order_id").asText(null);
        if (razorpayPaymentId == null) {
            log.warn("Razorpay webhook payment.captured event missing payment id; ignoring");
            return;
        }

        // Idempotency: the client-side /razorpay/verify call (or a prior webhook delivery/retry)
        // may already have recorded this exact payment.
        if (paymentRepository.findByTransactionId(razorpayPaymentId).isPresent()) {
            log.info("Razorpay webhook: payment {} already recorded, skipping", razorpayPaymentId);
            return;
        }

        JsonNode notes = paymentEntity.path("notes");
        Long courseId = notes.path("courseId").isMissingNode() ? null : parseLongSafe(notes.path("courseId").asText(null));
        Long studentId = notes.path("studentId").isMissingNode() ? null : parseLongSafe(notes.path("studentId").asText(null));
        if (courseId == null || studentId == null) {
            log.warn("Razorpay webhook: payment {} has no courseId/studentId notes; cannot reconcile automatically", razorpayPaymentId);
            return;
        }

        Course course = courseRepository.findById(courseId).orElse(null);
        User student = userRepository.findById(studentId).orElse(null);
        if (course == null || student == null) {
            log.warn("Razorpay webhook: course {} or student {} not found for payment {}", courseId, studentId, razorpayPaymentId);
            return;
        }

        String notePlanType = notes.path("planType").isMissingNode()
                ? "FULL_ACCESS"
                : PaymentService.normalizePlanType(notes.path("planType").asText(null));

        Enrollment existingEnrollment = enrollmentRepository
                .findByStudentIdAndCourseIdAndStatus(student.getId(), course.getId(), EnrollmentStatus.active)
                .orElse(null);

        String resolvedPlanType = notePlanType;
        boolean isUpgrade = false;
        if (existingEnrollment != null) {
            try {
                resolvedPlanType = PaymentService.resolvePlanForPurchase(existingEnrollment.getPlanType(), notePlanType);
                isUpgrade = true;
            } catch (ConflictException ignored) {
                log.info("Razorpay webhook: student {} already holds compatible plan on course {}, skipping", studentId, courseId);
                return;
            }
        }

        long amountInPaise = paymentEntity.path("amount").asLong(0);
        double amount = amountInPaise / 100.0;
        String currency = paymentEntity.path("currency").asText("INR");
        String pricingType = course.getPricingType() != null ? course.getPricingType() : "subscription";

        String previousPlan = existingEnrollment != null ? PaymentService.normalizePlanType(existingEnrollment.getPlanType()) : null;
        String upgradeNote = isUpgrade
                ? " | Upgrade: " + previousPlan + " + " + notePlanType + " -> " + resolvedPlanType
                : "";

        Payment payment = new Payment();
        payment.setStudent(student);
        payment.setCourse(course);
        payment.setAmount(amount);
        payment.setCurrency(currency);
        payment.setPaymentMethod("RAZORPAY");
        payment.setTransactionId(razorpayPaymentId);
        payment.setStatus(PaymentStatus.SUCCESS);
        payment.setPricingType(pricingType);
        payment.setSubscriptionPeriod(course.getSubscriptionPeriod() != null ? course.getSubscriptionPeriod() : "lifetime");
        payment.setPlanType(notePlanType);
        payment.setPaymentDetails("Reconciled via Razorpay webhook | Order: " + razorpayOrderId + " | Payment ID: " + razorpayPaymentId + upgradeNote);
        payment.setCreatedAt(Instant.now());
        payment = paymentRepository.save(payment);

        Enrollment enrollment;
        if (isUpgrade) {
            existingEnrollment.setPlanType(resolvedPlanType);
            existingEnrollment.setPaymentId(payment.getId());
            existingEnrollment.setAmountPaid(existingEnrollment.getAmountPaidDouble() + amount);
            enrollment = enrollmentRepository.save(existingEnrollment);
            payment.setEnrollment(enrollment);
            paymentRepository.save(payment);
        } else {
            EnrollmentResponse enrResponse = enrollmentService.enrollPaidCourse(
                    course.getId(), null, student, payment.getId(), pricingType, amount);

            enrollment = enrollmentRepository.findById(enrResponse.id()).orElse(null);
            if (enrollment != null) {
                enrollment.setPlanType(resolvedPlanType);
                enrollmentRepository.save(enrollment);
                payment.setEnrollment(enrollment);
                paymentRepository.save(payment);
            }
        }

        auditService.log(student, "PAYMENT_COMPLETED", "payment", payment.getId(),
                "Reconciled via Razorpay webhook: " + student.getName() + " enrolled in '" + course.getName() +
                        "' for " + currency + " " + amount + " (Razorpay Txn: " + razorpayPaymentId + ")");

        try {
            List<User> admins = userRepository.findByRole(UserRole.super_admin);
            if (admins != null && !admins.isEmpty()) {
                notificationService.notifyUsers(admins,
                        "New Course Purchase via Razorpay: " + course.getName(),
                        student.getName() + " (" + student.getEmail() + ") purchased '" + course.getName() + "' for " + currency + " " + amount + " (Razorpay ID: " + razorpayPaymentId + ", reconciled via webhook).",
                        com.onetutor.notifications.entity.NotificationType.ENROLLMENT,
                        course.getThumbnail(), "/admin/enrollments");
            }
        } catch (Exception e) {
            log.warn("Failed to notify admins of webhook-reconciled Razorpay payment: {}", e.getMessage());
        }
    }

    private Long parseLongSafe(String s) {
        try {
            return s == null ? null : Long.valueOf(s);
        } catch (NumberFormatException e) {
            return null;
        }
    }

    private boolean verifySignatureRaw(String rawBody, String signature, String secret) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            SecretKeySpec secretKeySpec = new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256");
            mac.init(secretKeySpec);
            byte[] hash = mac.doFinal(rawBody.getBytes(StandardCharsets.UTF_8));
            String expected = HexFormat.of().formatHex(hash);
            return MessageDigest.isEqual(expected.getBytes(StandardCharsets.UTF_8), signature.getBytes(StandardCharsets.UTF_8));
        } catch (Exception e) {
            log.error("Webhook signature verification error: {}", e.getMessage());
            return false;
        }
    }

    private String callRazorpayApiCreateOrder(long amountInPaise, String currency, Long courseId, Long studentId, String planType) throws Exception {
        String url = "https://api.razorpay.com/v1/orders";
        String authStr = razorpayProperties.getKeyId() + ":" + razorpayProperties.getKeySecret();
        String authHeader = "Basic " + Base64.getEncoder().encodeToString(authStr.getBytes(StandardCharsets.UTF_8));

        String receipt = ("rcpt_" + courseId + "_" + studentId + "_" + System.currentTimeMillis()).substring(0, Math.min(40, ("rcpt_" + courseId + "_" + studentId + "_" + System.currentTimeMillis()).length()));

        // Notes travel with the order/payment to Razorpay and come back unchanged on the
        // webhook payload — used to reconcile a payment to its course/student without
        // depending on the truncated receipt string.
        Map<String, Object> bodyMap = Map.of(
                "amount", amountInPaise,
                "currency", currency,
                "receipt", receipt,
                "payment_capture", 1,
                "notes", Map.of(
                        "courseId", String.valueOf(courseId),
                        "studentId", String.valueOf(studentId),
                        "planType", PaymentService.normalizePlanType(planType)
                )
        );

        String jsonBody = objectMapper.writeValueAsString(bodyMap);

        HttpRequest request = HttpRequest.newBuilder()
                .uri(URI.create(url))
                .header("Authorization", authHeader)
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(jsonBody))
                .build();

        HttpResponse<String> response = httpClient.send(request, HttpResponse.BodyHandlers.ofString());

        if (response.statusCode() >= 200 && response.statusCode() < 300) {
            JsonNode root = objectMapper.readTree(response.body());
            return root.path("id").asText();
        } else {
            log.error("Razorpay order creation failed: Status {}, Body {}", response.statusCode(), response.body());
            throw new RuntimeException("Razorpay API returned status " + response.statusCode() + ": " + response.body());
        }
    }

    private boolean verifySignature(String orderId, String paymentId, String signature, String secret) {
        try {
            String payload = orderId + "|" + paymentId;
            Mac mac = Mac.getInstance("HmacSHA256");
            SecretKeySpec secretKeySpec = new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256");
            mac.init(secretKeySpec);
            byte[] hash = mac.doFinal(payload.getBytes(StandardCharsets.UTF_8));
            String expected = HexFormat.of().formatHex(hash);
            return MessageDigest.isEqual(expected.getBytes(StandardCharsets.UTF_8), signature.getBytes(StandardCharsets.UTF_8));
        } catch (Exception e) {
            log.error("Signature verification error: {}", e.getMessage());
            return false;
        }
    }
}
