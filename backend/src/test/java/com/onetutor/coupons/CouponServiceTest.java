package com.onetutor.coupons;

import com.onetutor.audit.service.AuditService;
import com.onetutor.categories.repository.CategoryRepository;
import com.onetutor.courses.repository.CourseRepository;
import com.onetutor.coupons.dto.CouponRequest;
import com.onetutor.coupons.dto.CouponValidateRequest;
import com.onetutor.coupons.dto.CouponValidateResponse;
import com.onetutor.coupons.entity.Coupon;
import com.onetutor.coupons.entity.CouponScope;
import com.onetutor.coupons.entity.DiscountType;
import com.onetutor.coupons.repository.CouponRedemptionRepository;
import com.onetutor.coupons.repository.CouponRepository;
import com.onetutor.coupons.service.CouponService;
import com.onetutor.users.entity.User;
import com.onetutor.users.entity.UserRole;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class CouponServiceTest {

    @Mock private CouponRepository couponRepository;
    @Mock private CouponRedemptionRepository couponRedemptionRepository;
    @Mock private CategoryRepository categoryRepository;
    @Mock private CourseRepository courseRepository;
    @Mock private AuditService auditService;

    private CouponService couponService;
    private User admin;

    @BeforeEach
    void setUp() {
        couponService = new CouponService(couponRepository, couponRedemptionRepository,
                categoryRepository, courseRepository, auditService);
        admin = new User();
        admin.setId(1L);
        admin.setRole(UserRole.admin);
    }

    private Coupon sampleCoupon(Long id, String code) {
        return Coupon.builder()
                .id(id)
                .code(code)
                .discountType(DiscountType.PERCENTAGE)
                .discountValue(BigDecimal.TEN)
                .scope(CouponScope.ALL_COURSES)
                .active(true)
                .usedCount(0)
                .build();
    }

    @Test
    void createCoupon_writesAnAuditLogEntry() {
        when(couponRepository.existsByCodeIgnoreCase("SAVE10")).thenReturn(false);
        when(couponRepository.save(any(Coupon.class))).thenAnswer(inv -> {
            Coupon c = inv.getArgument(0);
            c.setId(5L);
            return c;
        });

        CouponRequest req = new CouponRequest("save10", DiscountType.PERCENTAGE, BigDecimal.TEN,
                CouponScope.ALL_COURSES, null, null, null, null, null, null, null, null, null, null, true, true, "desc");

        couponService.createCoupon(req, admin);

        verify(auditService).log(eq(admin), eq("COUPON_CREATED"), eq("Coupon"), eq(5L), contains("SAVE10"));
    }

    @Test
    void deleteCoupon_writesAnAuditLogEntry() {
        Coupon coupon = sampleCoupon(7L, "OLD5");
        when(couponRepository.findById(7L)).thenReturn(Optional.of(coupon));

        couponService.deleteCoupon(7L, admin);

        verify(couponRepository).delete(coupon);
        verify(auditService).log(eq(admin), eq("COUPON_DELETED"), eq("Coupon"), eq(7L), contains("OLD5"));
    }

    @Test
    void toggleCouponStatus_writesAnAuditLogEntryNamedForTheNewState() {
        Coupon coupon = sampleCoupon(9L, "FLASH20");
        coupon.setActive(true);
        when(couponRepository.findById(9L)).thenReturn(Optional.of(coupon));
        when(couponRepository.save(any(Coupon.class))).thenAnswer(inv -> inv.getArgument(0));

        couponService.toggleCouponStatus(9L, false, admin);

        verify(auditService).log(eq(admin), eq("COUPON_DEACTIVATED"), eq("Coupon"), eq(9L), anyString());
    }

    @Test
    void createCoupon_defaultsToHiddenFromStudents_whenVisibleToStudentsOmitted() {
        when(couponRepository.existsByCodeIgnoreCase("STEALTH10")).thenReturn(false);
        when(couponRepository.save(any(Coupon.class))).thenAnswer(inv -> {
            Coupon c = inv.getArgument(0);
            c.setId(11L);
            return c;
        });

        // BUG-S06: visibleToStudents left null, as an admin client that doesn't
        // send the field yet would — must not silently become visible.
        CouponRequest req = new CouponRequest("stealth10", DiscountType.PERCENTAGE, BigDecimal.TEN,
                CouponScope.ALL_COURSES, null, null, null, null, null, null, null, null, null, null, true, null, "desc");

        var response = couponService.createCoupon(req, admin);

        assertFalse(response.visibleToStudents(), "A coupon must default to hidden, not visible, when the field is omitted");
    }

    @Test
    void validateCoupon_rejectsAnExpiredCoupon() {
        Coupon coupon = sampleCoupon(20L, "EXPIRED5");
        coupon.setExpiryDate(Instant.now().minusSeconds(3600));
        when(couponRepository.findByCodeIgnoreCase("EXPIRED5")).thenReturn(Optional.of(coupon));

        CouponValidateResponse res = couponService.validateCoupon(
                new CouponValidateRequest("EXPIRED5", BigDecimal.valueOf(499), null), null);

        assertFalse(res.valid());
    }

    @Test
    void validateCoupon_rejectsOnceTotalUsageLimitIsReached() {
        Coupon coupon = sampleCoupon(21L, "LIMIT5");
        coupon.setUsageLimit(3);
        coupon.setUsedCount(3);
        when(couponRepository.findByCodeIgnoreCase("LIMIT5")).thenReturn(Optional.of(coupon));

        CouponValidateResponse res = couponService.validateCoupon(
                new CouponValidateRequest("LIMIT5", BigDecimal.valueOf(499), null), null);

        assertFalse(res.valid());
    }

    @Test
    void validateCoupon_rejectsOnceThisStudentHasReachedThePerUserLimit() {
        Coupon coupon = sampleCoupon(22L, "ONCE5");
        coupon.setPerUserLimit(1);
        when(couponRepository.findByCodeIgnoreCase("ONCE5")).thenReturn(Optional.of(coupon));

        User student = new User();
        student.setId(55L);
        student.setRole(UserRole.student);
        when(couponRedemptionRepository.countByCouponIdAndUserId(22L, 55L)).thenReturn(1L);

        CouponValidateResponse res = couponService.validateCoupon(
                new CouponValidateRequest("ONCE5", BigDecimal.valueOf(499), null), student);

        assertFalse(res.valid());
        assertTrue(res.message().contains("already used"));
    }
}
