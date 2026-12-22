import { useState, useEffect, useRef } from 'react';
import { NavLink, Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { getUnreadNotificationCount, getNotifications, markNotificationRead, markAllNotificationsRead } from '../api/notifications';
import { getUnreadChatCount, getUnreadDoubtCount } from '../api/community';
import { getAdminLiveSessions, getUpcomingLiveSessionCount } from '../api/live';
import { getAdminContactStats } from '../api/contact';
import { listAdminCourses } from '../api/courses';
import { subscribeSyncEvents, SYNC_EVENTS } from '../utils/syncEvents';
import CommunityToastNotifier from './CommunityToastNotifier';
import oneTutorBrandImg from '../assets/images/oneTutorBrand.png';

export default function AdminLayout() {
  const { user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const location = useLocation();
  const navigate = useNavigate();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const [unreadDoubtCount, setUnreadDoubtCount] = useState(0);
  const [liveClassCount, setLiveClassCount] = useState(0);
  const [needsVerificationCount, setNeedsVerificationCount] = useState(0);
  const [pendingContactCount, setPendingContactCount] = useState(0);
  const [pendingPublishCount, setPendingPublishCount] = useState(0);
  const [showNotifications, setShowNotifications] = useState(false);
  const [recentNotifications, setRecentNotifications] = useState([]);
  const [avatarImgError, setAvatarImgError] = useState(false);
  const [showUserMenu, setShowUserMenu] = useState(false);
  // Lets a detail page (e.g. a specific batch/course) register its own name as
  // the final breadcrumb segment in the shared topbar, instead of rendering a
  // second, duplicate breadcrumb row inside the page itself.
  const [breadcrumbExtra, setBreadcrumbExtra] = useState(null);
  const notifDropdownRef = useRef(null);
  const userMenuRef = useRef(null);
  const loadUnreadInFlightRef = useRef(false);

  useEffect(() => {
    setAvatarImgError(false);
  }, [user?.profileImage]);

  // Clear any page-registered breadcrumb label whenever the route changes, so
  // a stale name never carries over to a different page.
  useEffect(() => {
    setBreadcrumbExtra(null);
  }, [location.pathname]);

  useEffect(() => {
    if (!user) return;
    loadUnread();
    const interval = setInterval(loadUnread, 15000);
    return () => clearInterval(interval);
  }, [user]);

  useEffect(() => {
    function handleSync() {
      loadUnread();
    }
    window.addEventListener('community-read', handleSync);
    window.addEventListener('community-new-message', handleSync);
    window.addEventListener('live-sessions-changed', handleSync);
    window.addEventListener('live-session-created', handleSync);
    window.addEventListener('notifications-updated', handleSync);
    return () => {
      window.removeEventListener('community-read', handleSync);
      window.removeEventListener('community-new-message', handleSync);
      window.removeEventListener('live-sessions-changed', handleSync);
      window.removeEventListener('live-session-created', handleSync);
      window.removeEventListener('notifications-updated', handleSync);
    };
  }, []);

  // Click outside to close notification dropdown / account menu
  useEffect(() => {
    function handleClickOutside(event) {
      if (notifDropdownRef.current && !notifDropdownRef.current.contains(event.target)) {
        setShowNotifications(false);
      }
      if (userMenuRef.current && !userMenuRef.current.contains(event.target)) {
        setShowUserMenu(false);
      }
    }
    if (showNotifications || showUserMenu) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [showNotifications, showUserMenu]);

  // Close mobile drawer on route change
  useEffect(() => {
    setMobileOpen(false);
    setShowNotifications(false);
    setShowUserMenu(false);
  }, [location.pathname]);

  async function loadUnread() {
    if (!user) return;
    if (isContentCreator) return;
    // Guards against the header polling interval, the mount effect, and sync-event
    // listeners all firing in close succession and sending the same batch of
    // requests twice.
    if (loadUnreadInFlightRef.current) return;
    loadUnreadInFlightRef.current = true;
    try {
      await loadUnreadInner();
    } finally {
      loadUnreadInFlightRef.current = false;
    }
  }

  async function loadUnreadInner() {
    if (isTrainer) {
      try {
        const [chatRes, doubtRes] = await Promise.allSettled([
          getUnreadChatCount(),
          getUnreadDoubtCount(),
        ]);
        if (chatRes.status === 'fulfilled') setUnreadChatCount(chatRes.value || 0);
        if (doubtRes.status === 'fulfilled') setUnreadDoubtCount(doubtRes.value || 0);
      } catch (e) {
        // ignore
      }
      return;
    }
    try {
      const [notifRes, chatRes, liveCountRes, contactStatsRes, doubtRes] = await Promise.allSettled([
        getUnreadNotificationCount(),
        getUnreadChatCount(),
        getAdminLiveSessions({ size: 100 }).catch(() => getUpcomingLiveSessionCount()),
        getAdminContactStats().catch(() => null),
        getUnreadDoubtCount().catch(() => 0),
      ]);
      if (notifRes.status === 'fulfilled') setUnreadCount(notifRes.value || 0);
      if (chatRes.status === 'fulfilled') setUnreadChatCount(chatRes.value || 0);
      if (doubtRes.status === 'fulfilled') setUnreadDoubtCount(doubtRes.value || 0);
      if (contactStatsRes.status === 'fulfilled' && contactStatsRes.value) {
        setPendingContactCount(contactStatsRes.value.pending || 0);
      }
      if (liveCountRes.status === 'fulfilled') {
        if (typeof liveCountRes.value === 'number') {
          setLiveClassCount(liveCountRes.value);
        } else {
          const sessions = Array.isArray(liveCountRes.value) ? liveCountRes.value : (liveCountRes.value?.content || []);
          
          // Count recordings awaiting administrator verification
          const pendingVerification = sessions.reduce((acc, s) => {
            return acc + (s.recordings || []).filter(r => r.status === 'PENDING_APPROVAL').length;
          }, 0);
          setNeedsVerificationCount(pendingVerification);

          const now = new Date();
          const activeUpcoming = sessions.filter(s => {
            const st = (s.status || '').toLowerCase();
            if (st === 'cancelled' || st === 'completed') return false;
            if (s.endTime && new Date(s.endTime) <= now) return false;
            return true;
          });
          setLiveClassCount(activeUpcoming.length);
        }
      }
    } catch (e) {
      // ignore
    }
  }

  async function openNotifications() {
    if (!showNotifications) {
      try {
        const res = await getNotifications({ page: 0, size: 5 });
        setRecentNotifications(res?.content || []);
      } catch (e) {
        // ignore
      }
    }
    setShowNotifications(!showNotifications);
  }

  async function handleMarkRead(id) {
    try {
      await markNotificationRead(id);
      setRecentNotifications(prev => prev.map(n => n.id === id ? { ...n, read: true } : n));
      setUnreadCount(prev => Math.max(0, prev - 1));
      window.dispatchEvent(new Event('notifications-updated'));
    } catch (e) {
      // ignore
    }
  }

  async function handleMarkAllRead() {
    try {
      await markAllNotificationsRead();
      setRecentNotifications(prev => prev.map(n => ({ ...n, read: true })));
      setUnreadCount(0);
      window.dispatchEvent(new Event('notifications-updated'));
    } catch (e) {
      // ignore
    }
  }

  function handleLogout() {
    logout();
    navigate('/login');
  }

  const rawName = user?.name;
  const isSuperAdminName = !rawName || rawName.toLowerCase().includes('super admin') || rawName.toLowerCase() === 'admin';
  const userDisplayName = isSuperAdminName ? 'One Tutor' : rawName;
  const userInitials = userDisplayName ? userDisplayName.split(' ').map(n => n[0]).join('').substring(0, 2).toUpperCase() : 'OT';

  const userRole = user?.role?.toLowerCase();
  const isContentCreator = userRole === 'content_creator' || userRole === 'creator';
  const isReadOnlyAdmin = userRole === 'readonly_admin' || userRole === 'read_only_admin';
  const isTrainer = userRole === 'trainer';

  // Count courses still pending publish (draft) or pending One Tutor approval
  // (content-creator-submitted edits), shown as a badge on the Courses nav link.
  async function loadPendingPublishCount() {
    if (!user) return;
    if (isTrainer) return;
    try {
      const data = await listAdminCourses({ size: 100 });
      const list = data?.content || [];
      const count = list.filter(c => c.status === 'draft' || c.pendingApproval || c.pending_approval).length;
      setPendingPublishCount(count);
    } catch (e) {
      // ignore
    }
  }

  useEffect(() => {
    if (!user) return;
    loadPendingPublishCount();
    const interval = setInterval(loadPendingPublishCount, 30000);
    const unsubscribe = subscribeSyncEvents((payload) => {
      if (payload?.type === SYNC_EVENTS.COURSES_CHANGED) {
        loadPendingPublishCount();
      }
    });
    return () => {
      clearInterval(interval);
      unsubscribe();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  let parsedPermissions = null;
  const hasCustomPermissions = user?.permissions !== null && user?.permissions !== undefined && user?.permissions !== '';
  if (hasCustomPermissions) {
    try {
      parsedPermissions = typeof user.permissions === 'string' ? JSON.parse(user.permissions) : user.permissions;
    } catch (e) {
      parsedPermissions = null;
    }
  }

  const CONTENT_CREATOR_DEFAULT_PATHS = [
    '/admin',
    '/admin/creator-dashboard',
    '/admin/courses',
    '/admin/reviews',
    '/admin/categories',
    '/admin/media',
    '/admin/live-sessions',
    '/admin/assessments',
    '/admin/doubts'
  ];

  const TRAINER_DEFAULT_PATHS = [
    '/admin',
    '/admin/courses',
    '/admin/batches',
    '/admin/live-sessions',
    '/admin/assessments',
    '/admin/community',
    '/admin/doubts'
  ];

  const allNavGroups = [
    {
      title: 'OVERVIEW',
      items: [
        { to: '/admin', label: 'Dashboard', icon: <i className="fa-solid fa-chart-line"></i>, end: true },
        { to: '/admin/creator-dashboard', label: 'Creator Studio', icon: <i className="fa-solid fa-wand-magic-sparkles"></i> },
      ]
    },
    {
      title: 'ACADEMICS & CONTENT',
      items: [
        {
          to: '/admin/courses',
          label: 'Courses',
          icon: <i className="fa-solid fa-book-open"></i>,
          badge: pendingPublishCount > 0 ? (pendingPublishCount > 99 ? '99+' : pendingPublishCount) : null,
          badgeColor: '#f59e0b',
          badgeTitle: `${pendingPublishCount} course${pendingPublishCount > 1 ? 's' : ''} pending publish / approval`
        },
        { to: '/admin/reviews', label: 'Course Reviews', icon: <i className="fa-solid fa-star"></i> },
        { to: '/admin/batches', label: 'Batches', icon: <i className="fa-solid fa-users-rectangle"></i> },
        { to: '/admin/categories', label: 'Categories', icon: <i className="fa-solid fa-tags"></i> },
        { to: '/admin/coupons', label: 'Coupons & Discounts', icon: <i className="fa-solid fa-ticket"></i> },
        { to: '/admin/banners', label: 'Hero Banners', icon: <i className="fa-solid fa-image"></i> },
        { to: '/admin/promo-banner', label: 'Promo Banner', icon: <i className="fa-solid fa-rectangle-ad"></i> },
        { to: '/admin/media', label: 'Cloudinary Media', icon: <i className="fa-solid fa-cloud-arrow-up"></i> },
        {
          to: '/admin/live-sessions',
          label: 'Live Sessions',
          icon: <i className="fa-solid fa-video"></i>,
          badge: needsVerificationCount > 0
            ? (needsVerificationCount > 99 ? '99+' : needsVerificationCount)
            : (liveClassCount > 0 ? (liveClassCount > 99 ? '99+' : liveClassCount) : null),
          badgeColor: needsVerificationCount > 0 ? '#f59e0b' : '#22c55e',
          badgeTitle: needsVerificationCount > 0
            ? `${needsVerificationCount} recording${needsVerificationCount > 1 ? 's' : ''} awaiting admin verification`
            : `${liveClassCount} active/upcoming live session${liveClassCount > 1 ? 's' : ''}`
        },
        { to: '/admin/assessments', label: 'Assessments', icon: <i className="fa-solid fa-list-check"></i> },
      ]
    },
    {
      title: 'COMMUNICATIONS',
      items: [
        { to: '/admin/doubts', label: 'Doubt Clearance', icon: <i className="fa-solid fa-circle-question"></i>, badge: unreadDoubtCount > 0 ? (unreadDoubtCount > 99 ? '99+' : unreadDoubtCount) : null },
        { to: '/admin/contact-messages', label: 'Support Inquiries', icon: <i className="fa-solid fa-headset"></i>, badge: pendingContactCount > 0 ? (pendingContactCount > 99 ? '99+' : pendingContactCount) : null },
        { to: '/admin/notifications', label: 'Notification Center', icon: <i className="fa-solid fa-bullhorn"></i> },
        { to: '/admin/community', label: 'Community', icon: <i className="fa-solid fa-comments"></i>, badge: unreadChatCount > 0 ? (unreadChatCount > 99 ? '99+' : unreadChatCount) : null },
      ]
    },
    {
      title: 'USERS & RECORDS',
      items: [
        { to: '/admin/students', label: 'Students', icon: <i className="fa-solid fa-user-graduate"></i> },
        { to: '/admin/admins', label: 'Administrators', icon: <i className="fa-solid fa-shield-halved"></i> },
        { to: '/admin/enrollments', label: 'Enrollments', icon: <i className="fa-solid fa-clipboard-check"></i> },
        { to: '/admin/progress', label: 'Progress Tracking', icon: <i className="fa-solid fa-chart-pie"></i> },
      ]
    },
    {
      title: 'SYSTEM',
      items: [
        { to: '/admin/audit-logs', label: 'Audit Logs', icon: <i className="fa-solid fa-clock-rotate-left"></i> },
      ]
    }
  ];

  const navGroups = (hasCustomPermissions && parsedPermissions)
    ? allNavGroups.map(group => ({
        ...group,
        items: group.items.filter(item => parsedPermissions[item.to] !== undefined)
      })).filter(group => group.items.length > 0)
    : isContentCreator
    ? [
        {
          title: 'OVERVIEW',
          items: [
            { to: '/admin', label: 'Dashboard', icon: <i className="fa-solid fa-chart-line"></i>, end: true },
            { to: '/admin/creator-dashboard', label: 'Creator Studio', icon: <i className="fa-solid fa-wand-magic-sparkles"></i> },
          ]
        },
        {
          title: 'CONTENT MANAGEMENT',
          items: [
            {
              to: '/admin/courses',
              label: 'Courses',
              icon: <i className="fa-solid fa-book-open"></i>,
              badge: pendingPublishCount > 0 ? (pendingPublishCount > 99 ? '99+' : pendingPublishCount) : null,
              badgeColor: '#f59e0b',
              badgeTitle: `${pendingPublishCount} course${pendingPublishCount > 1 ? 's' : ''} pending publish / approval`
            },
            { to: '/admin/reviews', label: 'Course Reviews', icon: <i className="fa-solid fa-star"></i> },
            { to: '/admin/categories', label: 'Categories', icon: <i className="fa-solid fa-tags"></i> },
            { to: '/admin/media', label: 'Cloudinary Media', icon: <i className="fa-solid fa-cloud-arrow-up"></i> },
            {
              to: '/admin/live-sessions',
              label: 'Live Sessions',
              icon: <i className="fa-solid fa-video"></i>,
              badge: needsVerificationCount > 0
                ? (needsVerificationCount > 99 ? '99+' : needsVerificationCount)
                : (liveClassCount > 0 ? (liveClassCount > 99 ? '99+' : liveClassCount) : null),
              badgeColor: needsVerificationCount > 0 ? '#f59e0b' : '#22c55e',
              badgeTitle: needsVerificationCount > 0
                ? `${needsVerificationCount} recording${needsVerificationCount > 1 ? 's' : ''} awaiting admin verification`
                : `${liveClassCount} active/upcoming live session${liveClassCount > 1 ? 's' : ''}`
            },
            { to: '/admin/assessments', label: 'Assessments', icon: <i className="fa-solid fa-list-check"></i> },
            { to: '/admin/doubts', label: 'Doubt Clearance', icon: <i className="fa-solid fa-circle-question"></i>, badge: unreadDoubtCount > 0 ? (unreadDoubtCount > 99 ? '99+' : unreadDoubtCount) : null },
          ]
        }
      ]
    : isTrainer
    ? [
        {
          title: 'MY TEACHING',
          items: [
            { to: '/admin', label: 'Dashboard', icon: <i className="fa-solid fa-chart-line"></i>, end: true },
            { to: '/admin/courses', label: 'My Courses', icon: <i className="fa-solid fa-book-open"></i> },
            { to: '/admin/batches', label: 'My Batches', icon: <i className="fa-solid fa-users-rectangle"></i> },
            { to: '/admin/live-sessions', label: 'Live Sessions', icon: <i className="fa-solid fa-video"></i> },
            { to: '/admin/assessments', label: 'Assessments', icon: <i className="fa-solid fa-list-check"></i> },
          ]
        },
        {
          title: 'COMMUNICATIONS',
          items: [
            { to: '/admin/doubts', label: 'Doubt Clearance', icon: <i className="fa-solid fa-circle-question"></i>, badge: unreadDoubtCount > 0 ? (unreadDoubtCount > 99 ? '99+' : unreadDoubtCount) : null },
            { to: '/admin/community', label: 'Communication', icon: <i className="fa-solid fa-comments"></i>, badge: unreadChatCount > 0 ? (unreadChatCount > 99 ? '99+' : unreadChatCount) : null },
          ]
        }
      ]
    : allNavGroups;

  const currentPath = location.pathname;

  // Determine if the current page should be rendered as read-only based on role OR granular permissions
  let isCurrentPageReadOnly = isReadOnlyAdmin;
  if (!isCurrentPageReadOnly && hasCustomPermissions && parsedPermissions) {
    const keys = Object.keys(parsedPermissions);
    const sortedKeys = keys.sort((a, b) => b.length - a.length);
    const matchedKey = sortedKeys.find(k => k !== '/admin' && currentPath.startsWith(k)) || (parsedPermissions[currentPath] ? currentPath : null);
    const permVal = matchedKey ? parsedPermissions[matchedKey] : parsedPermissions[currentPath];
    if (permVal === 'READ_ONLY' || (typeof permVal === 'object' && permVal?.mode === 'READ_ONLY')) {
      isCurrentPageReadOnly = true;
    }
  }

  // Route protection for users with custom permissions or role-based restrictions
  useEffect(() => {
    const allowedPaths = (hasCustomPermissions && parsedPermissions)
      ? Object.keys(parsedPermissions)
      : isContentCreator
      ? CONTENT_CREATOR_DEFAULT_PATHS
      : isTrainer
      ? TRAINER_DEFAULT_PATHS
      : null;

    if (!allowedPaths) return;

    const isAllowed = allowedPaths.some(p => p === currentPath || (p !== '/admin' && currentPath.startsWith(p)));

    if (!isAllowed) {
      const firstAvailable = navGroups[0]?.items[0]?.to;
      if (firstAvailable && firstAvailable !== currentPath) {
        navigate(firstAvailable, { replace: true });
      } else if (!firstAvailable) {
        navigate('/admin', { replace: true });
      }
    }
  }, [hasCustomPermissions, currentPath, navGroups, navigate, parsedPermissions, isContentCreator, isTrainer]);

  // Build a multi-step breadcrumb from the current pathname
  function buildBreadcrumbs() {
    const path = location.pathname; // e.g. /admin/courses/2/preview
    const crumbs = [];

    // Root is always Dashboard -> /admin
    crumbs.push({ label: 'Dashboard', to: '/admin' });

    // All known top-level admin sections
    const sections = navGroups.flatMap(g => g.items);

    // Find which top-level section we are under
    const section = sections.find(item =>
      item.end ? path === item.to : path.startsWith(item.to)
    );

    if (!section || path === '/admin') {
      // On Dashboard – single crumb
      return crumbs;
    }

    // Add the section crumb (e.g. Courses -> /admin/courses)
    crumbs.push({ label: section.label, to: section.to });

    // Detect well-known sub-pages
    if (/\/admin\/courses\/\d+\/preview/.test(path)) {
      crumbs.push({ label: 'Admin Preview Mode', to: null });
    } else if (/\/admin\/courses\/\d+\/sections/.test(path)) {
      crumbs.push({ label: 'Section Manager', to: null });
    } else if (/\/admin\/courses\/\d+\/edit/.test(path)) {
      crumbs.push({ label: 'Edit Course', to: null });
    } else if (/\/admin\/courses\/new/.test(path)) {
      crumbs.push({ label: 'New Course', to: null });
    } else if (/\/admin\/courses\/\d+/.test(path)) {
      crumbs.push({ label: 'Course Detail', to: null });
    } else if (/\/admin\/batches\/\d+/.test(path)) {
      crumbs.push({ label: breadcrumbExtra || 'Batch Detail', to: null });
    }

    return crumbs;
  }

  const breadcrumbs = buildBreadcrumbs();

  return (
    <div className={`admin-shell ${collapsed ? 'sidebar-collapsed' : ''}`}>
      {/* Centered Page Background Watermark */}
      <img src={oneTutorBrandImg} alt="" className="ot-page-center-watermark" aria-hidden="true" />

      {/* Mobile Backdrop Overlay */}
      {mobileOpen && (
        <div
          className="admin-backdrop"
          onClick={() => setMobileOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Modern Admin Sidebar */}
      <aside className={`admin-sidebar ${collapsed ? 'collapsed' : ''} ${mobileOpen ? 'mobile-open' : ''}`}>
        {/* Sidebar Header */}
        <div className="admin-sidebar-header" style={{ position: 'relative' }}>
          <Link
            to="/admin"
            className="admin-sidebar-brand"
            title="One Tutor"
            style={{
              justifyContent: collapsed ? 'center' : 'flex-start',
              width: collapsed ? '100%' : 'auto'
            }}
          >
            {collapsed ? (
              <div style={{
                width: '38px',
                height: '38px',
                borderRadius: '10px',
                background: 'rgba(90, 112, 211, 0.1)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#5A70D3',
                fontSize: '1.2rem',
                flexShrink: 0,
                boxShadow: '0 1px 3px rgba(90, 112, 211, 0.15)'
              }}>
                <i className="fa-solid fa-graduation-cap"></i>
              </div>
            ) : (
              <>
                <span className="ot-brand-logo-wrap">
                  <img src={oneTutorBrandImg} alt="OneTutor" className="ot-brand-logo-img" style={{ height: '30px' }} />
                </span>
                <span
                  className="brand-role-pill"
                  style={{
                    marginLeft: '8px',
                    fontSize: '0.68rem',
                    fontWeight: 800,
                    letterSpacing: '0.5px',
                    padding: '3px 9px',
                    borderRadius: '9999px',
                    background: isReadOnlyAdmin
                      ? 'rgba(245, 158, 11, 0.12)'
                      : isContentCreator
                      ? 'rgba(2, 132, 199, 0.12)'
                      : isTrainer
                      ? 'rgba(22, 163, 74, 0.12)'
                      : 'rgba(90, 112, 211, 0.12)',
                    color: isReadOnlyAdmin
                      ? '#d97706'
                      : isContentCreator
                      ? '#0284c7'
                      : isTrainer
                      ? '#16a34a'
                      : '#5A70D3',
                    border: 'none',
                    display: 'inline-flex',
                    alignItems: 'center',
                    lineHeight: 1,
                    whiteSpace: 'nowrap'
                  }}
                >
                  {isReadOnlyAdmin ? 'READ-ONLY ADMIN' : isContentCreator ? 'CONTENT CREATOR' : isTrainer ? 'TUTOR' : 'ONE TUTOR'}
                </span>
              </>
            )}
          </Link>
          <button
            type="button"
            className="sidebar-toggle-btn desktop-only"
            onClick={() => setCollapsed(!collapsed)}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            <i className={`fa-solid fa-chevron-${collapsed ? 'right' : 'left'}`}></i>
          </button>
          <button
            className="sidebar-close-btn mobile-only"
            onClick={() => setMobileOpen(false)}
            aria-label="Close sidebar"
          >
            <i className="fa-solid fa-xmark"></i>
          </button>
        </div>

        {/* Sidebar Navigation Items */}
        <nav className="admin-sidebar-body" aria-label="Admin">
          {navGroups.map((group, gIdx) => (
            <div key={gIdx} className="admin-nav-section">
              {!collapsed && <div className="admin-section-label">{group.title}</div>}
              <div className="admin-nav-list">
                {group.items.map((item) => (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.end}
                    className={({ isActive }) =>
                      `admin-nav-link ${isActive ? 'active' : ''}`
                    }
                    title={collapsed ? item.label : undefined}
                  >
                    <span className="admin-nav-icon">{item.icon}</span>
                    {!collapsed && <span className="admin-nav-text">{item.label}</span>}
                    {item.badge && !collapsed && (
                      <span
                        style={{
                          marginLeft: 'auto',
                          background: item.badgeColor || '#22c55e',
                          color: '#ffffff',
                          fontSize: '11px',
                          fontWeight: 700,
                          minWidth: '20px',
                          height: '20px',
                          borderRadius: '10px',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          padding: '0 6px',
                          boxShadow: `0 2px 4px ${item.badgeColor ? 'rgba(245, 158, 11, 0.45)' : 'rgba(34, 197, 94, 0.4)'}`,
                        }}
                        title={item.badgeTitle || undefined}
                      >
                        {item.badge}
                      </span>
                    )}
                  </NavLink>
                ))}
              </div>
            </div>
          ))}
        </nav>

        {/* Sidebar Footer */}
        <div className="admin-sidebar-footer">
          {/* Quick Profile Info */}
          <div className="admin-profile-card">
            <div className="avatar-circle">
              {user?.profileImage && !avatarImgError ? (
                <img
                  src={user.profileImage}
                  alt={user.name}
                  referrerPolicy="no-referrer"
                  onError={() => setAvatarImgError(true)}
                  style={{ width: '100%', height: '100%', borderRadius: '50%', objectFit: 'cover' }}
                />
              ) : (
                userInitials
              )}
            </div>
            {!collapsed && (
              <div className="admin-profile-meta">
                <div className="admin-name" title={userDisplayName}>{userDisplayName}</div>
                <div className="admin-email" title={user?.email}>{user?.email}</div>
              </div>
            )}
          </div>

          {/* Action Row */}
          <div className="admin-footer-actions">
            <button
              className="admin-footer-btn logout-btn"
              onClick={handleLogout}
              title="Sign out of Console"
              style={{ width: '100%', justifyContent: collapsed ? 'center' : 'flex-start' }}
            >
              <span><i className="fa-solid fa-arrow-right-from-bracket"></i></span>
              {!collapsed && <span>Sign Out</span>}
            </button>
          </div>
        </div>
      </aside>

      {/* Main Admin Area */}
      <div className="admin-main-wrap">
        {/* Top Header Bar */}
        <header className="admin-topbar">
          <div className="admin-topbar-left">
            <button
              className="admin-mobile-menu-trigger"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation sidebar"
              style={{ position: 'relative' }}
            >
              <i className="fa-solid fa-bars"></i>
              {(unreadCount > 0 || unreadChatCount > 0 || liveClassCount > 0) && (
                <span
                  style={{
                    position: 'absolute',
                    top: '4px',
                    right: '4px',
                    width: '8px',
                    height: '8px',
                    borderRadius: '50%',
                    background: '#ef4444',
                    boxShadow: '0 0 0 2px var(--bg-surface, #ffffff), 0 0 6px rgba(239, 68, 68, 0.6)',
                    pointerEvents: 'none',
                  }}
                />
              )}
            </button>
            <div className="admin-breadcrumbs">
              {breadcrumbs.map((crumb, idx) => {
                const isLast = idx === breadcrumbs.length - 1;
                return (
                  <span key={idx} style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                    {idx > 0 && <span className="admin-crumb-sep">/</span>}
                    {isLast || !crumb.to ? (
                      <span className={isLast ? 'admin-crumb-active' : 'admin-crumb-root'}>{crumb.label}</span>
                    ) : (
                      <Link to={crumb.to} className="admin-crumb-root" style={{ textDecoration: 'none' }}>{crumb.label}</Link>
                    )}
                  </span>
                );
              })}
            </div>
          </div>

          <div className="admin-topbar-right">
            {/* Student Preview Quick Switch (Hidden for Content Creators) */}
            {!isContentCreator && !isTrainer && !location.pathname.includes('creator') && (
              <Link
                to="/student"
                className="btn btn-secondary btn-sm"
                title="View student interface"
              >
                <i className="fa-solid fa-graduation-cap"></i>
                <span className="desktop-only" style={{ marginLeft: '6px' }}>Student View</span>
              </Link>
            )}

            {isReadOnlyAdmin && (
              <span
                style={{
                  fontSize: '0.78rem',
                  fontWeight: '700',
                  padding: '4px 10px',
                  borderRadius: '20px',
                  background: 'rgba(245, 158, 11, 0.15)',
                  color: '#d97706',
                  border: '1px solid rgba(245, 158, 11, 0.3)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px'
                }}
              >
                <i className="fa-solid fa-eye"></i>
                <span>Read-Only Mode</span>
              </span>
            )}


            {/* Notifications Dropdown */}
            <div style={{ position: 'relative' }} ref={notifDropdownRef}>
              <button
                className="notification-bell-btn"
                onClick={openNotifications}
                title="System Notifications"
                aria-label={unreadCount > 0 ? `System Notifications, ${unreadCount} unread` : 'System Notifications'}
              >
                <i className="fa-solid fa-bell" aria-hidden="true"></i>
                {unreadCount > 0 && <span className="notification-badge" aria-hidden="true">{unreadCount}</span>}
              </button>

              {showNotifications && (
                <div className="card admin-notifications-dropdown">
                  <div className="admin-notifications-header">
                    <div className="notif-title-wrap">
                      <strong className="notif-title-text">One Tutor Alerts</strong>
                      {unreadCount > 0 && (
                        <span className="unread-pill-badge">
                          {unreadCount} unread
                        </span>
                      )}
                    </div>
                    <div className="notif-actions-wrap">
                      {recentNotifications.some(n => !n.read) && (
                        <button
                          type="button"
                          className="btn btn-sm btn-secondary"
                          onClick={handleMarkAllRead}
                          title="Mark all notifications as read"
                          style={{
                            padding: '4px 9px',
                            fontSize: '0.74rem',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            color: 'var(--accent-primary, #4f46e5)',
                            fontWeight: 600,
                            whiteSpace: 'nowrap'
                          }}
                        >
                          <i className="fa-solid fa-check-double"></i>
                          <span>Mark all read</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setShowNotifications(false)}
                        title="Close notifications"
                        aria-label="Close notifications"
                        style={{
                          background: 'transparent',
                          border: 'none',
                          color: 'var(--text-muted, #94a3b8)',
                          cursor: 'pointer',
                          padding: '4px 6px',
                          borderRadius: '6px',
                          fontSize: '0.95rem',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          transition: 'color 0.15s ease'
                        }}
                      >
                        <i className="fa-solid fa-xmark"></i>
                      </button>
                    </div>
                  </div>
                  <div className="admin-notifications-list">
                    {recentNotifications.length === 0 ? (
                      <div className="admin-notifications-empty">
                        No pending alerts
                      </div>
                    ) : (
                      recentNotifications.map((n) => (
                        <div
                          key={n.id}
                          className={`admin-notification-item ${!n.read ? 'unread' : ''}`}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                            <div className="notification-title" style={{ flex: 1, fontWeight: 700 }}>{n.title}</div>
                            {!n.read && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleMarkRead(n.id);
                                }}
                                title="Mark this alert as read"
                                style={{
                                  background: 'var(--bg-surface, #f8fafc)',
                                  border: '1px solid var(--border-default, #cbd5e1)',
                                  color: 'var(--accent-primary, #4f46e5)',
                                  fontSize: '0.72rem',
                                  fontWeight: 600,
                                  padding: '2px 7px',
                                  borderRadius: '4px',
                                  cursor: 'pointer',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '3px',
                                  whiteSpace: 'nowrap',
                                  flexShrink: 0
                                }}
                              >
                                <i className="fa-solid fa-check"></i>
                                <span>Mark read</span>
                              </button>
                            )}
                          </div>
                          <div className="notification-message">{n.message}</div>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '6px' }}>
                            <div className="notification-time">
                              {new Date(n.createdAt).toLocaleDateString()}
                            </div>
                            {n.linkUrl && (
                              <Link
                                to={n.linkUrl}
                                onClick={() => {
                                  if (!n.read) handleMarkRead(n.id);
                                  setShowNotifications(false);
                                }}
                                style={{
                                  fontSize: '0.72rem',
                                  color: 'var(--accent-primary, #4f46e5)',
                                  fontWeight: 600,
                                  textDecoration: 'none',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '3px'
                                }}
                              >
                                <span>View</span>
                                <i className="fa-solid fa-arrow-right" style={{ fontSize: '0.65rem' }}></i>
                              </Link>
                            )}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                  <Link
                    to="/admin/notifications"
                    onClick={() => setShowNotifications(false)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '6px',
                      padding: '10px 0 0 0',
                      marginTop: '10px',
                      borderTop: '1px solid var(--border-subtle)',
                      fontSize: '0.84rem',
                      fontWeight: 700,
                      color: 'var(--accent-primary, #4f46e5)',
                      textDecoration: 'none'
                    }}
                  >
                    Notification Center <i className="fa-solid fa-arrow-right" style={{ fontSize: '0.74rem' }}></i>
                  </Link>
                </div>
              )}
            </div>

            {/* Profile Avatar Chip with Account Menu (click to reveal Sign Out) */}
            <div style={{ position: 'relative' }} ref={userMenuRef}>
              <button
                type="button"
                className="admin-topbar-user"
                onClick={() => setShowUserMenu(prev => !prev)}
                title={`Logged in as ${userDisplayName}`}
                aria-label={`${userDisplayName}, account menu`}
                aria-expanded={showUserMenu}
                style={{ cursor: 'pointer' }}
              >
                <div className="avatar-circle small" aria-hidden="true">
                  {user?.profileImage && !avatarImgError ? (
                    <img
                      src={user.profileImage}
                      alt=""
                      referrerPolicy="no-referrer"
                      onError={() => setAvatarImgError(true)}
                    />
                  ) : (
                    userInitials
                  )}
                </div>
                <span className="desktop-only admin-topbar-name">{userDisplayName}</span>
                <i
                  className="fa-solid fa-chevron-down desktop-only"
                  style={{
                    fontSize: '0.68rem',
                    color: 'var(--text-muted, #94a3b8)',
                    transition: 'transform 0.15s ease',
                    transform: showUserMenu ? 'rotate(180deg)' : 'none'
                  }}
                ></i>
              </button>

              {showUserMenu && (
                <div
                  style={{
                    position: 'absolute',
                    top: 'calc(100% + 10px)',
                    right: 0,
                    width: '230px',
                    background: 'var(--bg-surface, #ffffff)',
                    border: '1px solid var(--border-default, #e2e8f0)',
                    borderRadius: '14px',
                    boxShadow: 'var(--shadow-xl, 0 16px 36px rgba(15, 23, 42, 0.15))',
                    zIndex: 2500,
                    overflow: 'hidden'
                  }}
                >
                  <div style={{ padding: '14px 16px', borderBottom: '1px solid var(--border-subtle, #f1f5f9)' }}>
                    <div
                      style={{ fontWeight: 800, fontSize: '0.9rem', color: 'var(--text-primary, #0f172a)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}
                      title={userDisplayName}
                    >
                      {userDisplayName}
                    </div>
                    <div
                      style={{ fontSize: '0.78rem', color: 'var(--text-muted, #94a3b8)', marginTop: '2px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}
                      title={user?.email}
                    >
                      {user?.email}
                    </div>
                  </div>
                  <div style={{ padding: '8px' }}>
                    <button
                      type="button"
                      onClick={() => {
                        setShowUserMenu(false);
                        handleLogout();
                      }}
                      style={{
                        width: '100%',
                        background: 'transparent',
                        border: 'none',
                        color: '#ef4444',
                        fontWeight: 700,
                        fontSize: '0.86rem',
                        padding: '9px 10px',
                        borderRadius: '8px',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        transition: 'background 0.15s ease'
                      }}
                      onMouseEnter={(e) => (e.currentTarget.style.background = 'rgba(239, 68, 68, 0.08)')}
                      onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
                    >
                      <i className="fa-solid fa-arrow-right-from-bracket"></i>
                      <span>Sign Out</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Page Content Outlet */}
        <main className="admin-content-area">
          {navGroups.length === 0 ? (
            <div style={{ maxWidth: '520px', margin: '80px auto', textAlign: 'center', padding: '36px 24px', background: 'var(--bg-surface, #ffffff)', borderRadius: '16px', border: '1px solid var(--border-default, #e2e8f0)', boxShadow: '0 4px 16px rgba(0,0,0,0.06)' }}>
              <div style={{ width: '56px', height: '56px', borderRadius: '50%', background: 'rgba(239, 68, 68, 0.1)', color: '#ef4444', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.5rem', margin: '0 auto 16px auto' }}>
                <i className="fa-solid fa-lock"></i>
              </div>
              <h2 style={{ fontSize: '1.25rem', fontWeight: 800, color: 'var(--text-primary)', marginBottom: '8px' }}>Access Restricted</h2>
              <p style={{ color: 'var(--text-muted)', fontSize: '0.92rem', lineHeight: 1.5, marginBottom: '20px' }}>
                Your account does not currently have permissions to view any administration pages. Please contact a Super Administrator to configure your access rights.
              </p>
              <button className="btn btn-secondary" onClick={handleLogout}>
                Sign Out
              </button>
            </div>
          ) : (
            <Outlet context={{ isReadOnlyPage: isCurrentPageReadOnly, setBreadcrumbExtra }} />
          )}
        </main>
        {!isContentCreator && !isTrainer && <CommunityToastNotifier role="admin" />}
      </div>
    </div>
  );
}
