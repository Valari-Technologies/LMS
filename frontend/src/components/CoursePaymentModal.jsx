import { useState, useEffect, useId, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { checkoutPayment, createRazorpayOrder, verifyRazorpayPayment } from '../api/payment';
import { loadRazorpayScript } from '../utils/razorpayUtils';
import { useAuth } from '../auth/AuthContext';
import { resolveMediaUrl } from '../utils/mediaUtils';
import { validateAndApplyCoupon, AVAILABLE_COUPONS } from '../utils/couponUtils';
import { validateCoupon, getAvailableCoupons } from '../api/coupons';
import { saveStudentEnrolledPlan, resolveUpgradedPlanId, PLAN_DEFINITIONS, PLAN_TYPES } from '../utils/courseSellingPlans';
import { getCourseLaunchPath } from '../utils/courseNavigation';
import oneTutorBrandImg from '../assets/images/oneTutorBrand.png';

export default function CoursePaymentModal({ course, batchId, isOpen, onClose, onSuccess, initialCoupon = null, selectedPlan = null, currentEnrolledPlanId = null }) {
  const navigate = useNavigate();
  const { user } = useAuth();

  // Preselects Razorpay's own UPI screen when a quick-pay app icon is tapped; Razorpay's
  // widget (not our code) performs the actual installed-UPI-app detection on the device.
  const [quickPayMethod, setQuickPayMethod] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [processingStep, setProcessingStep] = useState('');
  const [error, setError] = useState('');
  const [completedOrder, setCompletedOrder] = useState(null);

  // Coupon state
  const [couponInput, setCouponInput] = useState(initialCoupon?.code || '');
  const [appliedCoupon, setAppliedCoupon] = useState(initialCoupon || null);
  const [couponError, setCouponError] = useState('');
  const [couponLoading, setCouponLoading] = useState(false);
  const [availableCoupons, setAvailableCoupons] = useState([]);
  const [showMobileDetails, setShowMobileDetails] = useState(false);

  const activePlanForPricing = selectedPlan || PLAN_DEFINITIONS.find(p => p.id === PLAN_TYPES.FULL_ACCESS);
  const planPriceForCoupon = (activePlanForPricing && activePlanForPricing.price !== undefined)
    ? Number(activePlanForPricing.price)
    : (Number(course?.price) || 0);

  useEffect(() => {
    if (!isOpen) return;
    getAvailableCoupons()
      .then((data) => {
        if (Array.isArray(data) && data.length > 0) {
          setAvailableCoupons(data);
        }
      })
      .catch(() => {});
  }, [isOpen]);

  useEffect(() => {
    if (initialCoupon) {
      setAppliedCoupon(initialCoupon);
      setCouponInput(initialCoupon.code);
    }
  }, [initialCoupon, isOpen]);

  // CP-08: an already-applied coupon's discount/finalPrice was computed against
  // whichever plan's price was active at the moment it was applied. If the student
  // then switches plans (different price) without reopening the modal, that discount
  // becomes stale. Re-validate (or drop) it against the newly selected plan's price
  // instead of continuing to show a number computed for the previous plan.
  const prevPlanPriceRef = useRef(planPriceForCoupon);
  useEffect(() => {
    if (!isOpen) return;
    if (prevPlanPriceRef.current === planPriceForCoupon) return;
    prevPlanPriceRef.current = planPriceForCoupon;
    setAppliedCoupon((current) => {
      if (!current?.code || !course?.id) return current;
      setCouponLoading(true);
      validateCoupon(current.code, planPriceForCoupon, course.id)
        .then((res) => {
          if (!res.valid) {
            setAppliedCoupon(null);
            setCouponError(res.message || 'This coupon no longer applies to the selected plan.');
            return;
          }
          setAppliedCoupon({
            valid: true,
            code: res.code,
            discount: Number(res.discount),
            finalPrice: Number(res.finalPrice),
            label: res.discountType === 'PERCENTAGE' ? `${res.discountValue}% OFF` : `₹${res.discountValue} OFF`,
            description: res.description
          });
        })
        .catch(() => {
          setAppliedCoupon(null);
          setCouponError('Could not re-validate your coupon for the selected plan. Please re-apply it.');
        })
        .finally(() => setCouponLoading(false));
      return current;
    });
  }, [planPriceForCoupon, isOpen, course?.id]);

  const suggestedCoupons = useMemo(() => {
    if (availableCoupons && availableCoupons.length > 0) {
      const filtered = availableCoupons.filter(c => {
        if (c.scope === 'COURSE' && c.courseId && course?.id && c.courseId !== course.id) return false;
        if (c.scope === 'CATEGORY' && c.categoryId && course?.categoryId && c.categoryId !== course.categoryId) return false;
        return true;
      });
      return (filtered.length > 0 ? filtered : availableCoupons).slice(0, 4);
    }
    return AVAILABLE_COUPONS.slice(0, 3);
  }, [availableCoupons, course]);

  if (!isOpen || !course) return null;

  const activePlan = activePlanForPricing;

  const currencySymbol = course.currency === 'USD' ? '$' : course.currency === 'EUR' ? '€' : course.currency === 'GBP' ? '£' : '₹';
  const originalPrice = planPriceForCoupon;
  const discountAmount = appliedCoupon ? appliedCoupon.discount : 0;
  const finalPrice = appliedCoupon ? appliedCoupon.finalPrice : originalPrice;
  const formatPrice = (amt) => {
    const num = Number(amt) || 0;
    return Number.isInteger(num) ? num.toLocaleString() : num.toFixed(2);
  };
  const isSubscription = (course.pricingType === 'subscription' || course.pricingType === 'subscription_access')
    && course.subscriptionPeriod !== 'lifetime'
    && course.subscriptionPeriod !== 'one-time'
    && course.pricingType !== 'paid';
  const isMonthly = isSubscription && (course.subscriptionPeriod === 'monthly' || !course.subscriptionPeriod);
  const isYearly = isSubscription && course.subscriptionPeriod === 'yearly';

  const handleApplyCoupon = async (codeToUse) => {
    setCouponError('');
    const code = (codeToUse || couponInput).trim();
    if (!code) {
      setCouponError('Please enter a coupon code.');
      return;
    }
    try {
      const res = await validateCoupon(code, originalPrice, course.id);
      if (!res.valid) {
        setCouponError(res.message || 'Invalid or inapplicable coupon.');
        return;
      }
      setAppliedCoupon({
        valid: true,
        code: res.code,
        discount: Number(res.discount),
        finalPrice: Number(res.finalPrice),
        label: res.discountType === 'PERCENTAGE' ? `${res.discountValue}% OFF` : `₹${res.discountValue} OFF`,
        description: res.description
      });
      setCouponInput(res.code);
    } catch (err) {
      const fallback = validateAndApplyCoupon(code, originalPrice, course.currency);
      if (!fallback.valid) {
        setCouponError(err.response?.data?.message || fallback.error || 'Invalid or expired coupon.');
        return;
      }
      setAppliedCoupon(fallback);
      setCouponInput(fallback.code);
    }
  };

  const handleRemoveCoupon = () => {
    setAppliedCoupon(null);
    setCouponInput('');
    setCouponError('');
  };

  const handlePay = async (e, methodOverride) => {
    if (e?.preventDefault) e.preventDefault();
    setError('');
    const quickPay = methodOverride || quickPayMethod;

    // Coupon reduced the price to zero — nothing to charge, so skip the gateway entirely
    // (this is the only remaining case that bypasses Razorpay, and only because there is
    // genuinely nothing to collect).
    if (finalPrice <= 0) {
      setSubmitting(true);
      setProcessingStep('Activating your free enrollment…');
      try {
        const payload = {
          courseId: course.id,
          batchId: batchId ? Number(batchId) : null,
          amount: 0,
          currency: course.currency || 'INR',
          paymentMethod: 'FREE_COUPON',
          paymentDetails: `Full discount via coupon ${appliedCoupon?.code || ''}`.trim(),
          couponCode: appliedCoupon?.code || null,
          couponDiscount: appliedCoupon ? appliedCoupon.discount : 0,
          planType: activePlan?.id || 'FULL_ACCESS'
        };
        const result = await checkoutPayment(payload);
        const resolvedPlanId = resolveUpgradedPlanId(currentEnrolledPlanId, activePlan?.id || PLAN_TYPES.FULL_ACCESS);
        saveStudentEnrolledPlan(course.id, user?.id || user?.email, resolvedPlanId);
        setCompletedOrder(result);
        if (onSuccess) onSuccess(result, resolvedPlanId);
      } catch (err) {
        setError(err.response?.data?.message || 'Could not complete your free enrollment. Please try again.');
      } finally {
        setSubmitting(false);
        setProcessingStep('');
      }
      return;
    }

    // Razorpay Checkout flow
    setSubmitting(true);
    setProcessingStep('Preparing Razorpay checkout…');
    try {
        const scriptLoaded = await loadRazorpayScript();
        if (!scriptLoaded && typeof window.Razorpay === 'undefined') {
          throw new Error('Razorpay payment gateway script could not load. Please verify your connection.');
        }

        setProcessingStep('Creating secure order with Razorpay…');
        const orderData = await createRazorpayOrder({
          courseId: course.id,
          batchId: batchId ? Number(batchId) : null,
          amount: finalPrice,
          currency: course.currency || 'INR',
          couponCode: appliedCoupon?.code || null,
          planType: activePlan?.id || 'FULL_ACCESS'
        });

        if (!orderData || !orderData.orderId) {
          throw new Error('Failed to generate Razorpay order ID.');
        }

        // Official Razorpay Checkout Modal
        setProcessingStep('Awaiting completion in Razorpay…');
        const options = {
          key: orderData.keyId,
          amount: orderData.amountInPaise,
          currency: orderData.currency || 'INR',
          name: 'OneTutor Academy',
          description: `Enrollment for ${course.name}`,
          // Razorpay's checkout is a different origin, so a site-relative asset path must be
          // made absolute here or the logo request resolves against checkout.razorpay.com.
          image: new URL(oneTutorBrandImg, window.location.href).href,
          order_id: orderData.orderId,
          handler: async function (response) {
            setSubmitting(true);
            setProcessingStep('Verifying payment signature with OneTutor…');
            try {
              const verifyPayload = {
                courseId: course.id,
                batchId: batchId ? Number(batchId) : null,
                amount: finalPrice,
                currency: course.currency || 'INR',
                razorpayOrderId: response.razorpay_order_id || orderData.orderId,
                razorpayPaymentId: response.razorpay_payment_id,
                razorpaySignature: response.razorpay_signature,
                couponCode: appliedCoupon?.code || null,
                planType: activePlan?.id || 'FULL_ACCESS'
              };
              const verified = await verifyRazorpayPayment(verifyPayload);
              const resolvedPlanId = resolveUpgradedPlanId(currentEnrolledPlanId, activePlan?.id || PLAN_TYPES.FULL_ACCESS);
              saveStudentEnrolledPlan(course.id, user?.id || user?.email, resolvedPlanId);
              setCompletedOrder(verified);
              if (onSuccess) onSuccess(verified, resolvedPlanId);
            } catch (verifyErr) {
              console.error('Signature verification error:', verifyErr);
              setError(verifyErr.response?.data?.message || 'Payment signature verification failed. Please contact support.');
            } finally {
              setSubmitting(false);
              setProcessingStep('');
            }
          },
          prefill: {
            name: orderData.studentName || user?.fullName || '',
            email: orderData.studentEmail || user?.email || '',
            contact: user?.phoneNumber || '',
            // Jumps straight to Razorpay's own UPI screen when a quick-pay app icon was
            // tapped; Razorpay then detects/offers installed UPI apps on the device itself.
            ...(quickPay ? { method: quickPay } : {})
          },
          notes: {
            courseId: String(course.id),
            courseName: course.name,
            couponCode: appliedCoupon?.code || ''
          },
          theme: {
            color: '#5A70D3'
          },
          // Surfaces UPI as the first, most prominent block in Razorpay's own widget —
          // still Razorpay's native UPI screen underneath, so installed-app detection,
          // Cards, NetBanking, Wallets and EMI all remain available via the default blocks.
          config: {
            display: {
              blocks: {
                upi_block: {
                  name: 'Pay via UPI apps',
                  instruments: [{ method: 'upi' }]
                }
              },
              sequence: ['block.upi_block', 'block.other'],
              preferences: { show_default_blocks: true }
            }
          },
          modal: {
            ondismiss: function () {
              setSubmitting(false);
              setProcessingStep('');
              setQuickPayMethod(null);
            }
          }
        };

        const rzp = new window.Razorpay(options);
        rzp.on('payment.failed', function (resp) {
          setError(resp.error?.description || 'Razorpay payment was cancelled or failed.');
          setSubmitting(false);
          setProcessingStep('');
        });
        rzp.open();
    } catch (err) {
      console.error('Razorpay flow failed:', err);
      setError(err.response?.data?.message || err.message || 'Razorpay checkout could not be initiated.');
      setSubmitting(false);
      setProcessingStep('');
    }
  };

  // Quick-pay icon tap: pin the method so Razorpay opens directly on its UPI screen, then
  // submit immediately — same flow as the main button otherwise.
  const handleQuickPay = (method) => {
    setQuickPayMethod(method);
    handlePay(null, method);
  };

  return (
    <div
      className="ot-cpm-overlay"
      onClick={!submitting ? onClose : undefined}
    >
      <style>{`
        @keyframes modalSlideUp {
          from {
            opacity: 0;
            transform: translateY(16px) scale(0.98);
          }
          to {
            opacity: 1;
            transform: translateY(0) scale(1);
          }
        }
        .ot-cpm-overlay {
          position: fixed;
          top: 0;
          left: 0;
          right: 0;
          bottom: 0;
          background-color: rgba(15, 23, 42, 0.78);
          backdrop-filter: blur(8px);
          z-index: 9999;
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 16px;
          overflow-y: auto;
          -webkit-overflow-scrolling: touch;
        }
        .ot-cpm-modal {
          background: var(--bg-card, #ffffff);
          border-radius: 20px;
          width: 100%;
          box-shadow: 0 25px 50px -12px rgba(0, 0, 0, 0.35);
          overflow: hidden;
          border: 1px solid var(--border-default, #e2e8f0);
          animation: modalSlideUp 0.25s ease-out;
          color: var(--text-primary);
          margin: auto 0;
          position: relative;
        }
        .ot-cpm-receipt-view {
          padding: 36px 32px;
          text-align: center;
        }
        .ot-cpm-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 18px 24px;
          border-bottom: 1px solid var(--border-default, #e2e8f0);
          background: linear-gradient(to right, #0f172a, #1e293b);
          color: #ffffff;
        }
        .ot-cpm-grid {
          display: grid;
          grid-template-columns: 1fr 1.08fr;
        }
        .ot-cpm-summary-col {
          padding: 24px;
          background: var(--bg-surface, #f8fafc);
          border-right: 1px solid var(--border-default, #e2e8f0);
          display: flex;
          flex-direction: column;
          justify-content: space-between;
        }
        .ot-cpm-payment-col {
          padding: 24px;
        }
        .ot-cpm-razorpay-grid {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 8px;
          font-size: 0.8rem;
          color: #475569;
        }
        .ot-cpm-mobile-bar {
          display: none;
        }
        .ot-cpm-desktop-course-card {
          display: flex;
        }
        .ot-cpm-summary-details {
          display: block;
        }

        @media (max-width: 768px) {
          .ot-cpm-overlay {
            padding: 8px 6px;
            align-items: flex-start;
          }
          .ot-cpm-modal {
            border-radius: 16px;
            margin: 0;
            max-width: 100% !important;
          }
          .ot-cpm-receipt-view {
            padding: 24px 16px;
          }
          .ot-cpm-header {
            padding: 12px 14px;
          }
          .ot-cpm-grid {
            display: flex;
            flex-direction: column;
          }
          .ot-cpm-summary-col {
            padding: 12px 14px;
            border-right: none;
            border-bottom: 1px solid var(--border-default, #e2e8f0);
          }
          .ot-cpm-payment-col {
            padding: 14px 14px 22px 14px;
          }
          .ot-cpm-razorpay-grid {
            grid-template-columns: 1fr;
            gap: 6px;
          }
          .ot-cpm-quickpay-grid {
            grid-template-columns: repeat(2, 1fr) !important;
          }

          .ot-cpm-desktop-course-card {
            display: none !important;
          }
          .ot-cpm-mobile-bar {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 10px;
            padding: 10px 12px;
            background: #ffffff;
            border: 1px solid var(--border-default, #cbd5e1);
            border-radius: 12px;
            cursor: pointer;
            box-shadow: 0 2px 6px rgba(0, 0, 0, 0.03);
          }
          .ot-cpm-summary-details {
            display: none;
          }
          .ot-cpm-summary-details.is-mobile-open {
            display: block;
            margin-top: 10px;
            padding-top: 10px;
            border-top: 1px dashed #cbd5e1;
            animation: modalSlideUp 0.2s ease-out;
          }
        }
      `}</style>
      <div
        className="ot-cpm-modal"
        style={{
          maxWidth: completedOrder ? '540px' : '880px'
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* ================= COMPLETED RECEIPT VIEW ================= */}
        {completedOrder ? (
          <div style={{ padding: '36px 32px', textAlign: 'center' }}>
            <div
              style={{
                width: '76px',
                height: '76px',
                borderRadius: '50%',
                background: 'linear-gradient(135deg, #10b981, #059669)',
                color: '#ffffff',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '2.4rem',
                marginBottom: '20px',
                boxShadow: '0 10px 25px rgba(16, 185, 129, 0.35)'
              }}
            >
              <i className="fa-solid fa-check"></i>
            </div>

            <h2 style={{ fontSize: '1.6rem', fontWeight: 850, margin: '0 0 6px 0', color: '#0f172a' }}>
              Payment &amp; Enrollment Confirmed!
            </h2>
            <p style={{ margin: '0 0 24px 0', color: '#64748b', fontSize: '0.94rem' }}>
              Thank you for purchasing <strong>{course.name}</strong>. You have gained full lifetime access to curriculum lessons and live sessions.
            </p>

            {/* Receipt Summary Card */}
            <div
              style={{
                background: '#f8fafc',
                border: '1px solid #e2e8f0',
                borderRadius: '14px',
                padding: '20px',
                textAlign: 'left',
                marginBottom: '28px'
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', paddingBottom: '10px', borderBottom: '1px dashed #cbd5e1', fontSize: '0.88rem' }}>
                <span style={{ color: '#64748b' }}>Transaction ID:</span>
                <span style={{ fontWeight: 700, fontFamily: 'monospace', color: '#0f172a' }}>{completedOrder.transactionId}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 0', borderBottom: '1px dashed #cbd5e1', fontSize: '0.88rem' }}>
                <span style={{ color: '#64748b' }}>Course Name:</span>
                <span style={{ fontWeight: 700, color: '#0f172a', maxWidth: '280px', textAlign: 'right', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {course.name}
                </span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 0', borderBottom: '1px dashed #cbd5e1', fontSize: '0.88rem' }}>
                <span style={{ color: '#64748b' }}>Payment Mode:</span>
                <span style={{ fontWeight: 700, color: '#0f172a' }}>{completedOrder.paymentMethod}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', paddingTop: '10px', fontSize: '1.05rem' }}>
                <span style={{ fontWeight: 700, color: '#0f172a' }}>Total Amount Paid:</span>
                <span style={{ fontWeight: 850, color: '#059669' }}>{currencySymbol}{completedOrder?.amount ?? finalPrice}</span>
              </div>
            </div>

            <div style={{ display: 'flex', gap: '12px' }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={onClose}
                style={{ flex: 1, padding: '12px', fontSize: '0.92rem', fontWeight: 700 }}
              >
                Close Receipt
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  onClose();
                  navigate(getCourseLaunchPath(course));
                }}
                style={{
                  flex: 1.6,
                  padding: '12px',
                  fontSize: '0.96rem',
                  fontWeight: 800,
                  background: 'linear-gradient(135deg, #5A70D3, #4338ca)',
                  border: 'none',
                  boxShadow: '0 6px 20px rgba(90, 112, 211, 0.4)'
                }}
              >
                <i className="fa-solid fa-circle-play" style={{ marginRight: '8px' }}></i>
                Start Learning Now
              </button>
            </div>
          </div>
        ) : (
          /* ================= ACTIVE CHECKOUT FLOW ================= */
          <div>
            {/* Modal Header */}
            <div className="ot-cpm-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <div
                  style={{
                    width: '36px',
                    height: '36px',
                    borderRadius: '10px',
                    background: 'rgba(90, 112, 211, 0.25)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: '#818cf8',
                    border: '1px solid rgba(129, 140, 248, 0.4)'
                  }}
                >
                  <i className="fa-solid fa-shield-halved" style={{ fontSize: '1rem' }}></i>
                </div>
                <div>
                  <h3 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 850, letterSpacing: '-0.02em', color: '#ffffff' }}>
                    Secure Course Checkout
                  </h3>
                  <div style={{ fontSize: '0.74rem', color: '#94a3b8', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <i className="fa-solid fa-lock" style={{ fontSize: '0.66rem', color: '#10b981' }}></i>
                    <span>256-Bit Bank Grade SSL Encrypted</span>
                  </div>
                </div>
              </div>

              {!submitting && (
                <button
                  type="button"
                  onClick={onClose}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: '#94a3b8',
                    cursor: 'pointer',
                    fontSize: '1.2rem',
                    padding: '4px'
                  }}
                  aria-label="Close checkout"
                >
                  <i className="fa-solid fa-xmark"></i>
                </button>
              )}
            </div>

            {/* Modal Body: Split 2 columns on desktop */}
            <div className="ot-cpm-grid">
              {/* LEFT COLUMN: Order Summary */}
              <div className="ot-cpm-summary-col">
                <div>
                  <div style={{ fontSize: '0.78rem', textTransform: 'uppercase', fontWeight: 800, color: 'var(--accent-primary, #4f62b9)', marginBottom: '8px' }}>
                    Order Summary
                  </div>

                  {/* Compact Mobile Summary Bar (Click to toggle details on small screens) */}
                  <div
                    className="ot-cpm-mobile-bar"
                    onClick={() => setShowMobileDetails(!showMobileDetails)}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flex: 1, minWidth: 0 }}>
                      <div
                        style={{
                          width: '40px',
                          height: '40px',
                          borderRadius: '8px',
                          overflow: 'hidden',
                          background: '#0f172a',
                          flexShrink: 0
                        }}
                      >
                        {course.thumbnail ? (
                          <img src={resolveMediaUrl(course.thumbnail)} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                        ) : (
                          <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#818cf8', fontSize: '0.9rem' }}>
                            <i className="fa-solid fa-graduation-cap"></i>
                          </div>
                        )}
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: 800, fontSize: '0.86rem', color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {course.name}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '2px', flexWrap: 'wrap' }}>
                          {activePlan && (
                            <span style={{
                              fontSize: '0.66rem',
                              fontWeight: 800,
                              padding: '1px 6px',
                              borderRadius: '6px',
                              background: activePlan.bgColor || 'rgba(90, 112, 211, 0.1)',
                              color: activePlan.color || '#4f62b9',
                              border: `1px solid ${activePlan.borderColor || '#5A70D3'}`
                            }}>
                              <i className={activePlan.icon || 'fa-solid fa-layer-group'} style={{ marginRight: '3px' }}></i>
                              {activePlan.shortName || activePlan.name}
                            </span>
                          )}
                          {appliedCoupon && (
                            <span style={{ fontSize: '0.66rem', fontWeight: 800, color: '#059669' }}>
                              🎉 -{currencySymbol}{discountAmount}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div style={{ textAlign: 'right', flexShrink: 0, paddingLeft: '4px' }}>
                      <div style={{ fontSize: '1.15rem', fontWeight: 900, color: 'var(--accent-primary, #5A70D3)' }}>
                        {currencySymbol}{formatPrice(finalPrice)}
                      </div>
                      <div style={{ fontSize: '0.72rem', color: 'var(--accent-primary, #4f62b9)', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '3px', justifyContent: 'flex-end' }}>
                        <span>{showMobileDetails ? 'Hide details' : 'Coupons & Info'}</span>
                        <i className={`fa-solid ${showMobileDetails ? 'fa-chevron-up' : 'fa-chevron-down'}`} style={{ fontSize: '0.62rem' }}></i>
                      </div>
                    </div>
                  </div>

                  {/* Desktop Course Card Summary */}
                  <div className="ot-cpm-desktop-course-card" style={{ gap: '14px', marginBottom: '20px' }}>
                    <div
                      style={{
                        width: '84px',
                        height: '62px',
                        borderRadius: '8px',
                        overflow: 'hidden',
                        background: '#0f172a',
                        flexShrink: 0
                      }}
                    >
                      {course.thumbnail ? (
                        <img src={resolveMediaUrl(course.thumbnail)} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                      ) : (
                        <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#818cf8' }}>
                          <i className="fa-solid fa-graduation-cap"></i>
                        </div>
                      )}
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <h4 style={{ margin: '0 0 4px 0', fontSize: '0.94rem', fontWeight: 800, color: 'var(--text-primary)', lineHeight: 1.3 }}>
                        {course.name}
                      </h4>
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                        {course.categoryName || 'Technical Course'} • {course.level || 'All Levels'}
                      </div>
                      {activePlan && (
                        <div style={{
                          marginTop: '6px',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '6px',
                          background: activePlan.bgColor || 'rgba(90, 112, 211, 0.1)',
                          border: `1px solid ${activePlan.borderColor || '#5A70D3'}`,
                          color: activePlan.color || '#4f62b9',
                          padding: '3px 8px',
                          borderRadius: '8px',
                          fontSize: '0.72rem',
                          fontWeight: 800
                        }}>
                          <i className={activePlan.icon || 'fa-solid fa-layer-group'}></i>
                          <span>{activePlan.name}</span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Expandable Section: Coupons, Itemized Price Breakdown & Perks */}
                  <div className={`ot-cpm-summary-details ${showMobileDetails ? 'is-mobile-open' : ''}`}>

                  {/* Coupon Code Section */}
                  <div style={{ marginBottom: '18px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                      <span style={{ fontSize: '0.82rem', fontWeight: 800, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <i className="fa-solid fa-tag" style={{ color: 'var(--accent-primary, #4f62b9)', fontSize: '0.8rem' }}></i>
                        <span>Apply Coupon Code</span>
                      </span>
                      {appliedCoupon && (
                        <button
                          type="button"
                          onClick={handleRemoveCoupon}
                          style={{
                            background: 'none',
                            border: 'none',
                            color: '#ef4444',
                            fontSize: '0.78rem',
                            fontWeight: 700,
                            cursor: 'pointer',
                            padding: 0
                          }}
                        >
                          Remove Coupon
                        </button>
                      )}
                    </div>

                    {!appliedCoupon ? (
                      <div>
                        <div style={{ display: 'flex', gap: '8px' }}>
                          <div style={{ position: 'relative', flex: 1 }}>
                            <input
                              type="text"
                              placeholder="Enter coupon code (e.g. ONETUTOR20)"
                              value={couponInput}
                              onChange={(e) => {
                                setCouponInput(e.target.value.toUpperCase());
                                setCouponError('');
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  handleApplyCoupon();
                                }
                              }}
                              style={{
                                width: '100%',
                                padding: '10px 12px',
                                border: couponError ? '1px solid #ef4444' : '1px solid var(--border-default, #cbd5e1)',
                                borderRadius: '8px',
                                fontSize: '0.85rem',
                                fontWeight: 700,
                                textTransform: 'uppercase',
                                outline: 'none',
                                background: '#ffffff',
                                color: 'var(--text-primary)'
                              }}
                            />
                          </div>
                          <button
                            type="button"
                            onClick={() => handleApplyCoupon()}
                            style={{
                              padding: '10px 18px',
                              background: 'var(--accent-primary, #5A70D3)',
                              color: '#ffffff',
                              border: 'none',
                              borderRadius: '8px',
                              fontSize: '0.84rem',
                              fontWeight: 800,
                              cursor: 'pointer',
                              whiteSpace: 'nowrap',
                              transition: 'all 0.2s ease',
                              boxShadow: '0 2px 6px rgba(90, 112, 211, 0.25)'
                            }}
                          >
                            Apply
                          </button>
                        </div>

                        {couponError && (
                          <div style={{ color: '#ef4444', fontSize: '0.78rem', marginTop: '6px', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '5px' }}>
                            <i className="fa-solid fa-circle-exclamation"></i>
                            <span>{couponError}</span>
                          </div>
                        )}

                        {/* Available Coupon Chips */}
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '8px', flexWrap: 'wrap' }}>
                          <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', fontWeight: 600 }}>Available:</span>
                          {suggestedCoupons.map((cpn) => (
                            <button
                              key={cpn.code}
                              type="button"
                              onClick={() => {
                                setCouponInput(cpn.code);
                                handleApplyCoupon(cpn.code);
                              }}
                              style={{
                                background: 'rgba(90, 112, 211, 0.08)',
                                border: '1px dashed rgba(90, 112, 211, 0.45)',
                                borderRadius: '6px',
                                padding: '3px 8px',
                                fontSize: '0.72rem',
                                fontWeight: 700,
                                color: 'var(--accent-primary, #4f62b9)',
                                cursor: 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                                transition: 'all 0.15s ease'
                              }}
                              title={cpn.description}
                            >
                              <i className="fa-solid fa-tag" style={{ fontSize: '0.62rem' }}></i>
                              <span>{cpn.code} ({cpn.discountType === 'PERCENTAGE' ? `${cpn.discountValue}% OFF` : (cpn.label || `₹${cpn.discountValue || 500} OFF`)})</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    ) : (
                      <div
                        style={{
                          background: '#ecfdf5',
                          border: '1px solid #a7f3d0',
                          borderRadius: '8px',
                          padding: '10px 14px',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '10px'
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                          <div
                            style={{
                              width: '28px',
                              height: '28px',
                              borderRadius: '50%',
                              background: '#10b981',
                              color: '#ffffff',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              fontSize: '0.8rem',
                              flexShrink: 0
                            }}
                          >
                            <i className="fa-solid fa-check"></i>
                          </div>
                          <div>
                            <div style={{ fontSize: '0.86rem', fontWeight: 800, color: '#065f46' }}>
                              Coupon "{appliedCoupon.code}" Applied!
                            </div>
                            <div style={{ fontSize: '0.75rem', color: '#047857' }}>
                              {appliedCoupon.description} • Saved {currencySymbol}{discountAmount}
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={handleRemoveCoupon}
                          style={{
                            background: 'none',
                            border: 'none',
                            color: '#047857',
                            cursor: 'pointer',
                            fontSize: '0.9rem',
                            padding: '4px'
                          }}
                          title="Remove coupon"
                        >
                          <i className="fa-solid fa-xmark"></i>
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Price Breakdown */}
                  <div style={{ background: 'var(--bg-card, #ffffff)', border: '1px solid var(--border-default, #e2e8f0)', borderRadius: '12px', padding: '16px', marginBottom: '18px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.86rem', marginBottom: '10px' }}>
                      <span style={{ color: 'var(--text-secondary)' }}>Tuition Fee</span>
                      <span style={{ fontWeight: 700, textDecoration: appliedCoupon ? 'line-through' : 'none', color: appliedCoupon ? '#94a3b8' : 'inherit' }}>
                        {currencySymbol}{originalPrice}
                      </span>
                    </div>

                    {appliedCoupon && (
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.86rem', marginBottom: '10px', color: '#10b981', fontWeight: 700 }}>
                        <span style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                          <i className="fa-solid fa-tag" style={{ fontSize: '0.75rem' }}></i>
                          <span>Coupon Discount ({appliedCoupon.code})</span>
                        </span>
                        <span>-{currencySymbol}{discountAmount}</span>
                      </div>
                    )}

                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.86rem', marginBottom: '10px' }}>
                      <span style={{ color: 'var(--text-secondary)' }}>Live Class &amp; Community Access</span>
                      <span style={{ fontWeight: 700, color: '#10b981' }}>Included</span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.86rem', marginBottom: '12px' }}>
                      <span style={{ color: 'var(--text-secondary)' }}>Tax &amp; Service Fee</span>
                      <span style={{ fontWeight: 700, color: '#10b981' }}>₹0.00 (Waived)</span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', paddingTop: '10px', borderTop: '1px solid var(--border-default, #e2e8f0)', fontSize: '1.05rem', fontWeight: 800 }}>
                      <span>{isSubscription ? 'Total Due Today:' : 'Total Amount:'}</span>
                      <span style={{ color: 'var(--accent-primary, #5A70D3)', fontSize: '1.25rem' }}>
                        {currencySymbol}{formatPrice(finalPrice)}
                        {isMonthly && <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', fontWeight: 600 }}>/mo</span>}
                        {isYearly && <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', fontWeight: 600 }}>/yr</span>}
                      </span>
                    </div>
                  </div>

                  {/* Guarantee Perks */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <i className="fa-solid fa-check" style={{ color: '#10b981' }}></i>
                      <span>Instant Unrestricted Access Upon Payment</span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <i className="fa-solid fa-certificate" style={{ color: '#f59e0b' }}></i>
                      <span>Official Certificate of Completion Included</span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <i className="fa-solid fa-infinity" style={{ color: '#6366f1' }}></i>
                      <span>Lifetime Access to Video Lessons &amp; Updates</span>
                    </div>
                  </div>
                </div>
              </div>

                <div style={{ marginTop: '16px', fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                  By completing this purchase, you agree to OneTutor's Terms of Service and refund policy.
                </div>
              </div>

              {/* RIGHT COLUMN: Payment */}
              <div className="ot-cpm-payment-col">
                <div style={{ fontSize: '0.78rem', textTransform: 'uppercase', fontWeight: 800, color: 'var(--accent-primary, #4f62b9)', marginBottom: '12px' }}>
                  Payment
                </div>

                {error && (
                  <div style={{ background: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c', padding: '10px 14px', borderRadius: '8px', fontSize: '0.84rem', fontWeight: 600, marginBottom: '16px' }}>
                    <i className="fa-solid fa-circle-exclamation" style={{ marginRight: '6px' }}></i>
                    {error}
                  </div>
                )}

                <form onSubmit={handlePay}>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                    {/* Razorpay brand panel */}
                    <div
                      style={{
                        background: '#ffffff',
                        border: '1px solid #e2e8f0',
                        borderRadius: '14px',
                        padding: '18px 20px'
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <div
                          style={{
                            width: '38px',
                            height: '38px',
                            borderRadius: '10px',
                            background: '#0284c7',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            color: '#ffffff',
                            fontSize: '1.2rem',
                            flexShrink: 0
                          }}
                        >
                          <i className="fa-solid fa-bolt"></i>
                        </div>
                        <div>
                          <div style={{ fontWeight: 800, fontSize: '0.96rem', color: '#0f172a' }}>
                            Powered by Razorpay
                          </div>
                          <div style={{ fontSize: '0.76rem', color: '#64748b' }}>RBI-approved payment gateway</div>
                        </div>
                      </div>
                    </div>

                    {/* Quick Pay via UPI apps — a tap here opens Razorpay's own UPI screen,
                        where Razorpay (not our code) detects which apps are installed. */}
                    {finalPrice > 0 && (
                      <div>
                        <div style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '8px' }}>
                          Quick Pay with UPI
                        </div>
                        <div className="ot-cpm-quickpay-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '8px' }}>
                          {[
                            { name: 'Google Pay', bg: '#ffffff', fg: '#374151', border: '#e2e8f0', icon: 'fa-brands fa-google-pay', iconColor: '#4285F4' },
                            { name: 'PhonePe', bg: '#5f259f', fg: '#ffffff', border: '#5f259f', icon: 'fa-solid fa-mobile-screen-button', iconColor: '#ffffff' },
                            { name: 'Paytm', bg: '#002e6e', fg: '#ffffff', border: '#002e6e', icon: 'fa-solid fa-wallet', iconColor: '#00baf2' },
                            { name: 'BHIM / Other', bg: '#ffffff', fg: '#374151', border: '#e2e8f0', icon: 'fa-solid fa-qrcode', iconColor: '#0284c7' },
                          ].map((app) => (
                            <button
                              key={app.name}
                              type="button"
                              disabled={submitting}
                              onClick={() => handleQuickPay('upi')}
                              title={`Pay with ${app.name} via Razorpay`}
                              style={{
                                display: 'flex',
                                flexDirection: 'column',
                                alignItems: 'center',
                                gap: '6px',
                                padding: '10px 4px',
                                borderRadius: '10px',
                                border: `1px solid ${app.border}`,
                                background: app.bg,
                                color: app.fg,
                                cursor: submitting ? 'not-allowed' : 'pointer',
                                opacity: submitting ? 0.6 : 1,
                                transition: 'transform 0.15s ease'
                              }}
                            >
                              <i className={app.icon} style={{ fontSize: '1.1rem', color: app.iconColor }}></i>
                              <span style={{ fontSize: '0.66rem', fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '100%' }}>
                                {app.name}
                              </span>
                            </button>
                          ))}
                        </div>
                        <div style={{ fontSize: '0.7rem', color: '#94a3b8', marginTop: '8px' }}>
                          Opens Razorpay's secure UPI screen, which automatically shows the apps installed on your device.
                        </div>
                      </div>
                    )}

                    {/* Other supported methods — all handled inside the one Razorpay screen */}
                    <div>
                      {finalPrice > 0 && (
                        <div style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '8px' }}>
                          Also accepts
                        </div>
                      )}
                      <div className="ot-cpm-razorpay-grid">
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', background: '#f8fafc', padding: '9px 12px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                          <i className="fa-regular fa-credit-card" style={{ color: '#64748b', fontSize: '1rem' }}></i>
                          <span style={{ color: '#475569' }}>Debit &amp; Credit Cards</span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', background: '#f8fafc', padding: '9px 12px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                          <i className="fa-solid fa-building-columns" style={{ color: '#64748b', fontSize: '1rem' }}></i>
                          <span style={{ color: '#475569' }}>NetBanking (50+ banks)</span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', background: '#f8fafc', padding: '9px 12px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                          <i className="fa-solid fa-wallet" style={{ color: '#64748b', fontSize: '1rem' }}></i>
                          <span style={{ color: '#475569' }}>Wallets</span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', background: '#f8fafc', padding: '9px 12px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                          <i className="fa-solid fa-calendar-check" style={{ color: '#64748b', fontSize: '1rem' }}></i>
                          <span style={{ color: '#475569' }}>EMI</span>
                        </div>
                      </div>
                    </div>

                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '10px 14px',
                        background: '#f8fafc',
                        borderRadius: '10px',
                        border: '1px solid #e2e8f0',
                        fontSize: '0.78rem',
                        color: '#64748b'
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <i className="fa-solid fa-shield-halved" style={{ color: '#10b981' }}></i>
                        <span>PCI-DSS Level 1 Certified</span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <i className="fa-solid fa-lock" style={{ color: '#0284c7' }}></i>
                        <span>256-Bit Bank Grade SSL</span>
                      </div>
                    </div>
                  </div>

                  {/* Submit Button */}
                  <div style={{ marginTop: '24px' }}>
                    <button
                      type="submit"
                      disabled={submitting}
                      style={{
                        width: '100%',
                        padding: '14px',
                        borderRadius: '12px',
                        border: 'none',
                        background: submitting ? '#94a3b8' : 'linear-gradient(135deg, #5A70D3, #4338ca)',
                        color: '#ffffff',
                        fontWeight: 850,
                        fontSize: '1rem',
                        cursor: submitting ? 'not-allowed' : 'pointer',
                        boxShadow: submitting ? 'none' : '0 8px 25px rgba(90, 112, 211, 0.4)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '10px',
                        transition: 'all 0.2s ease'
                      }}
                    >
                      {submitting ? (
                        <>
                          <i className="fa-solid fa-spinner fa-spin"></i>
                          <span>{processingStep || 'Processing…'}</span>
                        </>
                      ) : finalPrice <= 0 ? (
                        <>
                          <i className="fa-solid fa-gift"></i>
                          <span>Claim Free Enrollment</span>
                        </>
                      ) : (
                        <>
                          <i className="fa-solid fa-bolt"></i>
                          <span>Pay {currencySymbol}{formatPrice(finalPrice)} Securely with Razorpay</span>
                        </>
                      )}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
