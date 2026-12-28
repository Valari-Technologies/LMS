package com.onetutor.coupons;

import com.onetutor.audit.service.AuditService;
import com.onetutor.categories.repository.CategoryRepository;
import com.onetutor.courses.repository.CourseRepository;
import com.onetutor.coupons.dto.CouponRequest;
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
}
