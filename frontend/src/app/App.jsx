import { useEffect, useLayoutEffect, useState, lazy, Suspense } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { toRouterPath } from '../utils/pipManager';
import oneTutorBrandImg from '../assets/images/oneTutorBrand.png';
import { AuthProvider, useAuth } from '../auth/AuthContext';
import { ThemeProvider } from '../context/ThemeContext';
import { NotificationProvider } from '../context/NotificationContext';
import { ProtectedRoute, AdminRoute, GuestOnlyRoute } from '../routes/guards';
import AdminLayout from '../components/AdminLayout';
import StudentLayout from '../components/StudentLayout';
import FcmNotificationManager from '../components/FcmNotificationManager';
import CookieConsentBanner from '../components/CookieConsentBanner';
import ErrorBoundary from '../components/ErrorBoundary';

// Route-level code splitting to keep initial bundle small
const VerifyEmailPage = lazy(() => import('../pages/auth/VerifyEmailPage'));
const ResetPasswordPage = lazy(() => import('../pages/auth/ResetPasswordPage'));

// Student Pages
const StudentDashboard = lazy(() => import('../pages/student/StudentDashboard'));
const CourseCatalogPage = lazy(() => import('../pages/student/CourseCatalogPage'));
const CourseDetailsPage = lazy(() => import('../pages/student/CourseDetailsPage'));
const MyCoursesPage = lazy(() => import('../pages/student/MyCoursesPage'));
const StudentCourseDashboardPage = lazy(() => import('../pages/student/StudentCourseDashboardPage'));
const LearningPage = lazy(() => import('../pages/student/LearningPage'));
const StudentLiveClassesPage = lazy(() => import('../pages/student/StudentLiveClassesPage'));
const StudentNotificationsPage = lazy(() => import('../pages/student/StudentNotificationsPage'));
const StudentProfilePage = lazy(() => import('../pages/student/StudentProfilePage'));
const StudentCommunityPage = lazy(() => import('../pages/student/StudentCommunityPage'));
const AboutPage = lazy(() => import('../pages/AboutPage'));
const CareersPage = lazy(() => import('../pages/CareersPage'));
const ContactPage = lazy(() => import('../pages/ContactPage'));
const BlogPage = lazy(() => import('../pages/BlogPage'));
const TeachPage = lazy(() => import('../pages/TeachPage'));
const PrivacyPolicyPage = lazy(() => import('../pages/PrivacyPolicyPage'));
const TermsPage = lazy(() => import('../pages/TermsPage'));
const HelpCenterPage = lazy(() => import('../pages/HelpCenterPage'));
const SystemStatusPage = lazy(() => import('../pages/SystemStatusPage'));
const NotFoundPage = lazy(() => import('../pages/NotFoundPage'));

// Admin Pages
const AdminDashboard = lazy(() => import('../pages/admin/AdminDashboard'));
const AdminCoursesPage = lazy(() => import('../pages/admin/AdminCoursesPage'));
const AdminCourseFormPage = lazy(() => import('../pages/admin/AdminCourseFormPage'));
const AdminCoursePreviewPage = lazy(() => import('../pages/admin/AdminCoursePreviewPage'));
const AdminCategoriesPage = lazy(() => import('../pages/admin/AdminCategoriesPage'));
const AdminStudentsPage = lazy(() => import('../pages/admin/AdminStudentsPage'));
const AdminAdminsPage = lazy(() => import('../pages/admin/AdminAdminsPage'));
const AdminMediaPage = lazy(() => import('../pages/admin/AdminMediaPage'));
const AdminLiveSessionsPage = lazy(() => import('../pages/admin/AdminLiveSessionsPage'));
const AdminAssessmentsPage = lazy(() => import('../pages/admin/AdminAssessmentsPage'));
const AdminEnrollmentsPage = lazy(() => import('../pages/admin/AdminEnrollmentsPage'));
const AdminProgressPage = lazy(() => import('../pages/admin/AdminProgressPage'));
const AdminAuditLogsPage = lazy(() => import('../pages/admin/AdminAuditLogsPage'));
const AdminBannersPage = lazy(() => import('../pages/admin/AdminBannersPage'));
const AdminPromoBannerPage = lazy(() => import('../pages/admin/AdminPromoBannerPage'));
const AdminCouponsPage = lazy(() => import('../pages/admin/AdminCouponsPage'));
const AdminCommunityPage = lazy(() => import('../pages/admin/AdminCommunityPage'));
const AdminDoubtsPage = lazy(() => import('../pages/admin/AdminDoubtsPage'));
const AdminBatchesPage = lazy(() => import('../pages/admin/AdminBatchesPage'));
const AdminBatchDetailsPage = lazy(() => import('../pages/admin/AdminBatchDetailsPage'));
const AdminNotificationCenterPage = lazy(() => import('../pages/admin/AdminNotificationCenterPage'));
const AdminContactMessagesPage = lazy(() => import('../pages/admin/AdminContactMessagesPage'));
const AdminReviewsPage = lazy(() => import('../pages/admin/AdminReviewsPage'));
const ContentCreatorDashboard = lazy(() => import('../pages/admin/ContentCreatorDashboard'));
const LiveClassroomPage = lazy(() => import('../pages/LiveClassroomPage'));

function RootRoute() {
  const { user, loading } = useAuth();
  if (loading) return <div className="page-loading"><img src={oneTutorBrandImg} alt="" className="ot-logo-loading" aria-hidden="true" /></div>;
  if (user) {
    const isStaff = user.role ? ['admin', 'super_admin', 'superadmin', 'content_creator', 'creator', 'readonly_admin', 'read_only_admin', 'trainer'].includes(user.role.toLowerCase()) : false;
    if (isStaff) {
      return <Navigate to="/admin" replace />;
    }
  }
  return <StudentDashboard />;
}

function AuthRedirectRoute({ tab = 'login' }) {
  const { openAuthModal } = useAuth();
  const location = useLocation();
  const searchParams = new URLSearchParams(location.search);
  const redirect = searchParams.get('redirect');

  useEffect(() => {
    openAuthModal(tab, redirect);
  }, [tab, redirect, openAuthModal]);

  return <Navigate to={redirect || '/'} replace />;
}

function ScrollToTop() {
  const { pathname, search } = useLocation();

  useLayoutEffect(() => {
    if ('scrollRestoration' in window.history) {
      window.history.scrollRestoration = 'manual';
    }

    const scrollContainersToTop = () => {
      try {
        window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
      } catch {
        window.scrollTo(0, 0);
      }
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;

      document.querySelectorAll('.admin-content-area, .admin-main-wrap, .app-main, main').forEach((el) => {
        if (typeof el.scrollTop === 'number' && el.scrollTop > 0) {
          el.scrollTop = 0;
        }
      });
    };

    scrollContainersToTop();
    const rafId = window.requestAnimationFrame(scrollContainersToTop);
    return () => window.cancelAnimationFrame(rafId);
  }, [pathname, search]);

  return null;
}

const DEFAULT_TITLE = 'OneTutor - Learn Anything, Anytime';

const EXACT_TITLES = {
  '/login': 'Sign In — OneTutor',
  '/register': 'Sign Up — OneTutor',
  '/forgot-password': 'Reset Password — OneTutor',
  '/about': 'About Us — OneTutor',
  '/about-us': 'About Us — OneTutor',
  '/contact': 'Contact Us — OneTutor',
  '/contact-us': 'Contact Us — OneTutor',
  '/student/courses': 'Explore Courses — OneTutor',
  '/student/live-classes': 'Live Classes — OneTutor',
  '/help-center': 'Help Center & FAQ — OneTutor',
  '/privacy-policy': 'Privacy Policy — OneTutor',
  '/terms-of-service': 'Terms of Service — OneTutor',
  '/careers': 'Careers — OneTutor',
  '/blog': 'Blog — OneTutor',
  '/teach': 'Teach on OneTutor — OneTutor',
  '/system-status': 'System Status — OneTutor',
  '/admin': 'Dashboard · OneTutor Admin',
  '/admin/courses': 'Courses · OneTutor Admin',
  '/admin/courses/create': 'Create Course · OneTutor Admin',
  '/admin/batches': 'Batches · OneTutor Admin',
  '/admin/categories': 'Categories · OneTutor Admin',
  '/admin/students': 'Students · OneTutor Admin',
  '/admin/admins': 'Administrators · OneTutor Admin',
  '/admin/media': 'Media · OneTutor Admin',
  '/admin/live-sessions': 'Live Sessions · OneTutor Admin',
  '/admin/assessments': 'Assessments · OneTutor Admin',
  '/admin/enrollments': 'Enrollments · OneTutor Admin',
  '/admin/progress': 'Progress Tracking · OneTutor Admin',
  '/admin/audit-logs': 'Audit Logs · OneTutor Admin',
  '/admin/banners': 'Hero Banners · OneTutor Admin',
  '/admin/promo-banner': 'Promo Banner · OneTutor Admin',
  '/admin/coupons': 'Coupons · OneTutor Admin',
  '/admin/reviews': 'Course Reviews · OneTutor Admin',
  '/admin/community': 'Community · OneTutor Admin',
  '/admin/doubts': 'Doubt Clearance · OneTutor Admin',
  '/admin/contact-messages': 'Support Inquiries · OneTutor Admin',
  '/admin/notifications': 'Notification Center · OneTutor Admin',
  '/admin/creator-dashboard': 'Creator Studio · OneTutor Admin',
};

const PREFIX_TITLES = [
  ['/admin/courses/', 'Course · OneTutor Admin'],
  ['/admin/batches/', 'Batch Details · OneTutor Admin'],
  ['/admin/live-classroom/', 'Live Classroom · OneTutor Admin'],
  ['/admin/', 'OneTutor Admin'],
];

function titleForPath(pathname) {
  if (EXACT_TITLES[pathname]) return EXACT_TITLES[pathname];
  const prefixMatch = PREFIX_TITLES.find(([prefix]) => pathname.startsWith(prefix));
  return prefixMatch ? prefixMatch[1] : DEFAULT_TITLE;
}

function DocumentTitleSync() {
  const { pathname } = useLocation();

  useEffect(() => {
    document.title = titleForPath(pathname);
  }, [pathname]);

  return null;
}

// Every admin pop-up renders its own `.modal-backdrop` div whose onClick already closes it
// (clicking outside the dialog). Rather than touching every one of those call sites, Escape
// is wired up once here by replaying that same click on whichever backdrop is topmost.
function ModalEscapeToClose() {
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key !== 'Escape') return;
      const backdrops = document.querySelectorAll('.modal-backdrop');
      if (backdrops.length === 0) return;
      backdrops[backdrops.length - 1].dispatchEvent(
        new MouseEvent('click', { bubbles: true, cancelable: true })
      );
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  return null;
}

// Keeps Tab/Shift+Tab inside whichever `[role="dialog"][aria-modal="true"]` is topmost,
// so keyboard focus can never silently land on page content hidden behind the modal.
function ModalFocusTrap() {
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key !== 'Tab') return;
      const dialogs = document.querySelectorAll('[role="dialog"][aria-modal="true"]');
      if (dialogs.length === 0) return;
      const dialog = dialogs[dialogs.length - 1];
      const focusable = dialog.querySelectorAll(
        'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!dialog.contains(document.activeElement)) {
        e.preventDefault();
        first.focus();
      } else if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  return null;
}

// A fixed banner, not a toast, since being offline can last a while and the
// user should be able to see it regardless of which page/toast queue is active.
function OfflineBanner() {
  const [isOffline, setIsOffline] = useState(typeof navigator !== 'undefined' && !navigator.onLine);

  useEffect(() => {
    const goOffline = () => setIsOffline(true);
    const goOnline = () => setIsOffline(false);
    window.addEventListener('offline', goOffline);
    window.addEventListener('online', goOnline);
    return () => {
      window.removeEventListener('offline', goOffline);
      window.removeEventListener('online', goOnline);
    };
  }, []);

  if (!isOffline) return null;

  return (
    <div
      role="status"
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        zIndex: 20000,
        background: '#b91c1c',
        color: '#ffffff',
        textAlign: 'center',
        padding: '8px 16px',
        fontSize: '0.85rem',
        fontWeight: 600,
      }}
    >
      You're offline — some actions may not work until your connection is restored.
    </div>
  );
}

function NavigationBridge() {
  const navigate = useNavigate();
  useEffect(() => {
    window.__onetutor_navigate = (targetPath) => {
      navigate(toRouterPath(targetPath));
    };
    const handleRestore = (e) => {
      const target = e.detail?.routerPath || e.detail?.originUrl;
      if (target) {
        navigate(toRouterPath(target));
      }
    };
    window.addEventListener('onetutor:pip:restore', handleRestore);
    return () => {
      window.removeEventListener('onetutor:pip:restore', handleRestore);
      window.__onetutor_navigate = null;
    };
  }, [navigate]);
  return null;
}

function AuthModalStateBridge() {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, loading, openAuthModal } = useAuth();

  useEffect(() => {
    const requestedTab = location.state?.openAuthModal;
    if (!loading && !user && requestedTab) {
      openAuthModal(requestedTab, location.state?.redirect || null);
      navigate(location.pathname + location.search, { replace: true, state: null });
    }
  }, [loading, user, location, openAuthModal, navigate]);

  return null;
}

export default function App() {
  const routerBasename = import.meta.env.BASE_URL || '/';

  return (
    <BrowserRouter basename={routerBasename}>
      <ScrollToTop />
      <DocumentTitleSync />
      <ModalEscapeToClose />
      <ModalFocusTrap />
      <OfflineBanner />
      <NavigationBridge />
      <ThemeProvider>
        <AuthProvider>
          <AuthModalStateBridge />
          <NotificationProvider>
            <ErrorBoundary>
              <Suspense fallback={<div className="page-loading"><img src={oneTutorBrandImg} alt="" className="ot-logo-loading" aria-hidden="true" /></div>}>
                <Routes>
            {/* Public & Student browsing routes within StudentLayout */}
            <Route element={<StudentLayout />}>
              <Route path="/" element={<RootRoute />} />
              <Route path="/student" element={<StudentDashboard />} />
              <Route path="/student/courses" element={<CourseCatalogPage />} />
              <Route path="/student/courses/:id" element={<CourseDetailsPage />} />
              <Route path="/about" element={<AboutPage />} />
              <Route path="/about-us" element={<AboutPage />} />
              <Route path="/student/about" element={<AboutPage />} />
              <Route path="/careers" element={<CareersPage />} />
              <Route path="/contact" element={<ContactPage />} />
              <Route path="/contact-us" element={<ContactPage />} />
              <Route path="/blog" element={<BlogPage />} />
              <Route path="/teach" element={<TeachPage />} />
              <Route path="/teach-on-onetutor" element={<TeachPage />} />
              <Route path="/privacy-policy" element={<PrivacyPolicyPage />} />
              <Route path="/terms-of-service" element={<TermsPage />} />
              <Route path="/help-center" element={<HelpCenterPage />} />
              <Route path="/system-status" element={<SystemStatusPage />} />

              {/* Protected student routes */}
              <Route element={<ProtectedRoute />}>
                <Route path="/student/my-courses" element={<MyCoursesPage />} />
                <Route path="/student/live-classes" element={<StudentLiveClassesPage />} />
                <Route path="/student/notifications" element={<StudentNotificationsPage />} />
                <Route path="/student/profile" element={<StudentProfilePage />} />
                <Route path="/student/community" element={<StudentCommunityPage />} />
                <Route path="/student/community/:courseId" element={<StudentCommunityPage />} />
                <Route path="/student/courses/:courseId/dashboard" element={<StudentCourseDashboardPage />} />
                <Route path="/student/learn/:courseId/dashboard" element={<StudentCourseDashboardPage />} />
                <Route path="/student/learn/:courseId" element={<LearningPage />} />
              </Route>

              {/* Public 404 inside student layout */}
              <Route path="*" element={<NotFoundPage />} />
            </Route>

            {/* Floating auth modal triggers — redirect to home and open modal */}
            <Route path="/login" element={<AuthRedirectRoute tab="login" />} />
            <Route path="/register" element={<AuthRedirectRoute tab="register" />} />
            <Route path="/forgot-password" element={<AuthRedirectRoute tab="forgot" />} />
            <Route path="/reset-password" element={<ResetPasswordPage />} />
            <Route path="/verify-email" element={<VerifyEmailPage />} />

            {/* Dedicated full-screen learning environment */}
            <Route element={<ProtectedRoute />}>
              <Route path="/student/live-classroom/:sessionId" element={<LiveClassroomPage role="student" />} />
            </Route>

            {/* Admin authenticated routes */}
            <Route element={<AdminRoute />}>
              <Route element={<AdminLayout />}>
                <Route path="/admin" element={<AdminDashboard />} />
                <Route path="/admin/courses" element={<AdminCoursesPage />} />
                <Route path="/admin/courses/create" element={<AdminCourseFormPage />} />
                <Route path="/admin/courses/:id/edit" element={<AdminCourseFormPage />} />
                <Route path="/admin/courses/:id/preview" element={<AdminCoursePreviewPage />} />
                <Route path="/admin/courses/:courseId/batches" element={<AdminBatchesPage />} />
                <Route path="/admin/batches" element={<AdminBatchesPage />} />
                <Route path="/admin/batches/:batchId" element={<AdminBatchDetailsPage />} />
                <Route path="/admin/categories" element={<AdminCategoriesPage />} />
                <Route path="/admin/students" element={<AdminStudentsPage />} />
                <Route path="/admin/admins" element={<AdminAdminsPage />} />
                <Route path="/admin/media" element={<AdminMediaPage />} />
                <Route path="/admin/live-sessions" element={<AdminLiveSessionsPage />} />
                <Route path="/admin/assessments" element={<AdminAssessmentsPage />} />
                <Route path="/admin/enrollments" element={<AdminEnrollmentsPage />} />
                <Route path="/admin/progress" element={<AdminProgressPage />} />
                <Route path="/admin/audit-logs" element={<AdminAuditLogsPage />} />
                <Route path="/admin/banners" element={<AdminBannersPage />} />
                <Route path="/admin/promo-banner" element={<AdminPromoBannerPage />} />
                <Route path="/admin/coupons" element={<AdminCouponsPage />} />
                <Route path="/admin/reviews" element={<AdminReviewsPage />} />
                <Route path="/admin/community" element={<AdminCommunityPage />} />
                <Route path="/admin/doubts" element={<AdminDoubtsPage />} />
                <Route path="/admin/contact-messages" element={<AdminContactMessagesPage />} />
                <Route path="/admin/notifications" element={<AdminNotificationCenterPage />} />
                <Route path="/admin/creator-dashboard" element={<ContentCreatorDashboard />} />
              </Route>
              {/* Dedicated in-app Live Classroom for Admin */}
              <Route path="/admin/live-classroom/:sessionId" element={<LiveClassroomPage role="admin" />} />
            </Route>


            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
              </Suspense>
            </ErrorBoundary>
          <FcmNotificationManager />
          <CookieConsentBanner />
          </NotificationProvider>
        </AuthProvider>
      </ThemeProvider>
    </BrowserRouter>
  );
}
