import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext';
import { getAdminBatches } from '../../api/batches';
import { listAdminCourses } from '../../api/courses';
import { getAdminLiveSessions } from '../../api/live';
import { getAdminAssessments } from '../../api/assessments';

const STATUS_STYLES = {
  active: { bg: 'rgba(16, 185, 129, 0.12)', color: '#10b981', label: 'Active' },
  upcoming: { bg: 'rgba(245, 158, 11, 0.12)', color: '#b45309', label: 'Upcoming' },
  full: { bg: 'rgba(239, 68, 68, 0.12)', color: '#ef4444', label: 'Full' },
  completed: { bg: 'rgba(59, 130, 246, 0.12)', color: '#3b82f6', label: 'Completed' },
  cancelled: { bg: 'rgba(100, 116, 139, 0.12)', color: '#64748b', label: 'Cancelled' },
  live: { bg: 'rgba(239, 68, 68, 0.14)', color: '#ef4444', label: 'Live Now' },
  published: { bg: 'rgba(16, 185, 129, 0.12)', color: '#10b981', label: 'Published' },
  draft: { bg: 'rgba(245, 158, 11, 0.12)', color: '#b45309', label: 'Draft' },
  archived: { bg: 'rgba(100, 116, 139, 0.12)', color: '#64748b', label: 'Archived' },
};

function StatusBadge({ status }) {
  const key = (status || '').toLowerCase();
  const conf = STATUS_STYLES[key] || { bg: 'var(--bg-surface)', color: 'var(--text-muted)', label: status || '—' };
  return (
    <span
      style={{
        fontSize: '0.72rem',
        fontWeight: 800,
        padding: '3px 10px',
        borderRadius: '9999px',
        background: conf.bg,
        color: conf.color,
        textTransform: 'uppercase',
        letterSpacing: '0.03em',
        whiteSpace: 'nowrap',
      }}
    >
      {conf.label}
    </span>
  );
}

function formatSessionTime(value) {
  if (!value) return 'Time TBA';
  const d = new Date(value);
  return d.toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

export default function TutorDashboard() {
  const { user } = useAuth();

  const [batches, setBatches] = useState([]);
  const [courses, setCourses] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [assessmentCount, setAssessmentCount] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadTutorData();
  }, []);

  async function loadTutorData() {
    setLoading(true);
    try {
      const [batchesRes, coursesRes, sessionsRes, assessmentsRes] = await Promise.allSettled([
        getAdminBatches({ size: 100 }),
        listAdminCourses({ size: 100 }),
        getAdminLiveSessions({ size: 50 }),
        getAdminAssessments(),
      ]);

      if (batchesRes.status === 'fulfilled') {
        setBatches(batchesRes.value?.content || []);
      }
      if (coursesRes.status === 'fulfilled') {
        const v = coursesRes.value;
        setCourses(v?.content || (Array.isArray(v) ? v : []));
      }
      if (sessionsRes.status === 'fulfilled') {
        const v = sessionsRes.value;
        setSessions(v?.content || (Array.isArray(v) ? v : []));
      }
      if (assessmentsRes.status === 'fulfilled') {
        setAssessmentCount(Array.isArray(assessmentsRes.value) ? assessmentsRes.value.length : 0);
      }
    } catch (e) {
      console.error('Failed to load tutor dashboard:', e);
    } finally {
      setLoading(false);
    }
  }

  const activeBatches = batches.filter((b) => (b.status || '').toLowerCase() === 'active');
  const totalStudents = batches.reduce((sum, b) => sum + (b.enrolledCount || 0), 0);

  const upcomingSessions = sessions
    .filter((s) => ['upcoming', 'live'].includes((s.status || '').toLowerCase()))
    .sort((a, b) => new Date(a.scheduledAt) - new Date(b.scheduledAt))
    .slice(0, 5);
  const liveNowCount = sessions.filter((s) => (s.status || '').toLowerCase() === 'live').length;

  return (
    <div className="page">
      <style>{`
        @keyframes tutorFadeUp {
          0% { opacity: 0; transform: translateY(16px); }
          100% { opacity: 1; transform: translateY(0); }
        }
        .tutor-kpi-grid {
          display: grid;
          grid-template-columns: repeat(4, 1fr);
          gap: 18px;
          margin-bottom: 28px;
        }
        @media (max-width: 1100px) {
          .tutor-kpi-grid { grid-template-columns: repeat(2, 1fr); }
        }
        @media (max-width: 560px) {
          .tutor-kpi-grid { grid-template-columns: 1fr; }
        }
        .tutor-kpi-card {
          background: var(--bg-card);
          border: 1px solid var(--border-default);
          border-radius: var(--radius-lg);
          padding: 20px;
          display: flex;
          align-items: center;
          gap: 14px;
          box-shadow: var(--shadow-sm);
          animation: tutorFadeUp 0.4s cubic-bezier(0.16, 1, 0.3, 1) both;
          transition: transform 0.25s ease, box-shadow 0.25s ease;
        }
        .tutor-kpi-card:hover {
          transform: translateY(-3px);
          box-shadow: 0 10px 22px -6px rgba(90, 112, 211, 0.18);
        }
        .tutor-section-card {
          background: var(--bg-card);
          border: 1px solid var(--border-default);
          border-radius: var(--radius-lg);
          box-shadow: var(--shadow-sm);
          animation: tutorFadeUp 0.45s cubic-bezier(0.16, 1, 0.3, 1) both;
        }
        .tutor-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 14px;
          padding: 14px 18px;
          border-bottom: 1px solid var(--border-subtle, var(--border-default));
          text-decoration: none;
          color: inherit;
          transition: background 0.15s ease;
        }
        .tutor-row:last-child { border-bottom: none; }
        .tutor-row:hover { background: var(--bg-surface); }
      `}</style>

      <div className="page-header" style={{ animation: 'tutorFadeUp 0.35s ease both' }}>
        <div className="page-title-wrap">
          <h1 className="page-title">My Teaching Dashboard</h1>
          <p className="page-subtitle">
            Welcome back, <strong>{user?.name}</strong>. Here's what's happening across your batches, courses, and live classes.
          </p>
        </div>
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
          <Link to="/admin/live-sessions" className="btn btn-primary">
            <i className="fa-solid fa-video" style={{ marginRight: '6px' }}></i> Schedule Live
          </Link>
          <Link to="/admin/batches" className="btn btn-secondary">
            <i className="fa-solid fa-users-rectangle" style={{ marginRight: '6px' }}></i> My Batches
          </Link>
        </div>
      </div>

      {loading ? (
        <div className="card" style={{ textAlign: 'center', padding: '60px 20px', color: 'var(--text-muted)' }}>
          Loading your teaching overview…
        </div>
      ) : (
        <>
          {/* KPI Cards */}
          <div className="tutor-kpi-grid">
            <Link to="/admin/batches" className="tutor-kpi-card" style={{ animationDelay: '40ms', textDecoration: 'none', color: 'inherit' }}>
              <div style={{ width: '46px', height: '46px', borderRadius: 'var(--radius-md)', background: 'var(--accent-subtle)', color: 'var(--accent-primary)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.3rem', flexShrink: 0 }}>
                <i className="fa-solid fa-users-rectangle"></i>
              </div>
              <div>
                <div style={{ fontSize: '1.5rem', fontWeight: 800, color: 'var(--text-primary)', lineHeight: 1 }}>{batches.length}</div>
                <div style={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--text-secondary)', marginTop: '4px' }}>My Batches</div>
                <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginTop: '2px' }}>{activeBatches.length} active</div>
              </div>
            </Link>

            <div className="tutor-kpi-card" style={{ animationDelay: '80ms' }}>
              <div style={{ width: '46px', height: '46px', borderRadius: 'var(--radius-md)', background: 'rgba(2, 132, 199, 0.1)', color: '#0284c7', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.3rem', flexShrink: 0 }}>
                <i className="fa-solid fa-user-graduate"></i>
              </div>
              <div>
                <div style={{ fontSize: '1.5rem', fontWeight: 800, color: '#0284c7', lineHeight: 1 }}>{totalStudents}</div>
                <div style={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--text-secondary)', marginTop: '4px' }}>My Students</div>
                <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginTop: '2px' }}>Across all your batches</div>
              </div>
            </div>

            <Link to="/admin/live-sessions" className="tutor-kpi-card" style={{ animationDelay: '120ms', textDecoration: 'none', color: 'inherit' }}>
              <div style={{ width: '46px', height: '46px', borderRadius: 'var(--radius-md)', background: 'rgba(239, 68, 68, 0.1)', color: '#ef4444', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.3rem', flexShrink: 0 }}>
                <i className="fa-solid fa-video"></i>
              </div>
              <div>
                <div style={{ fontSize: '1.5rem', fontWeight: 800, color: '#ef4444', lineHeight: 1 }}>{upcomingSessions.length}</div>
                <div style={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--text-secondary)', marginTop: '4px' }}>Upcoming Live Classes</div>
                <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                  {liveNowCount > 0 ? `${liveNowCount} live right now` : 'Next scheduled sessions'}
                </div>
              </div>
            </Link>

            <Link to="/admin/courses" className="tutor-kpi-card" style={{ animationDelay: '160ms', textDecoration: 'none', color: 'inherit' }}>
              <div style={{ width: '46px', height: '46px', borderRadius: 'var(--radius-md)', background: 'rgba(13, 148, 136, 0.1)', color: '#0d9488', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.3rem', flexShrink: 0 }}>
                <i className="fa-solid fa-book-open"></i>
              </div>
              <div>
                <div style={{ fontSize: '1.5rem', fontWeight: 800, color: '#0d9488', lineHeight: 1 }}>{courses.length}</div>
                <div style={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--text-secondary)', marginTop: '4px' }}>My Courses</div>
                <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginTop: '2px' }}>{assessmentCount} assessments set up</div>
              </div>
            </Link>
          </div>

          {/* Main content: Batches + Upcoming Sessions */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: '24px', marginBottom: '24px' }}>
            {/* My Batches */}
            <div style={{ gridColumn: 'span 2' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
                <h2 style={{ fontSize: '1.15rem', fontWeight: 800, color: 'var(--text-primary)', margin: 0 }}>My Batches</h2>
                <Link to="/admin/batches" style={{ fontSize: '0.82rem', fontWeight: 700 }}>View all →</Link>
              </div>

              <div className="tutor-section-card" style={{ animationDelay: '200ms' }}>
                {batches.length === 0 ? (
                  <div style={{ textAlign: 'center', padding: '44px 20px', color: 'var(--text-muted)' }}>
                    <i className="fa-solid fa-users-rectangle" style={{ fontSize: '1.8rem', marginBottom: '10px', opacity: 0.5 }}></i>
                    <div style={{ fontSize: '0.9rem' }}>No batches assigned to you yet.</div>
                  </div>
                ) : (
                  batches.slice(0, 6).map((b) => {
                    const pct = b.capacity ? Math.min(100, Math.round(((b.enrolledCount || 0) / b.capacity) * 100)) : 0;
                    return (
                      <Link key={b.id} to={`/admin/batches/${b.id}`} className="tutor-row">
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 700, color: 'var(--text-primary)', fontSize: '0.92rem' }}>{b.name}</div>
                          <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>{b.courseName}</div>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '16px', flexShrink: 0 }}>
                          <div style={{ width: '110px' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.74rem', color: 'var(--text-muted)', marginBottom: '3px' }}>
                              <span>{b.enrolledCount || 0}/{b.capacity}</span>
                              <span>{pct}%</span>
                            </div>
                            <div style={{ height: '5px', width: '100%', background: 'var(--border-default)', borderRadius: '3px', overflow: 'hidden' }}>
                              <div style={{ height: '100%', width: `${pct}%`, background: pct >= 100 ? '#ef4444' : pct > 80 ? '#f59e0b' : '#10b981' }} />
                            </div>
                          </div>
                          <StatusBadge status={b.status} />
                        </div>
                      </Link>
                    );
                  })
                )}
              </div>
            </div>

            {/* Upcoming Live Sessions */}
            <div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
                <h2 style={{ fontSize: '1.15rem', fontWeight: 800, color: 'var(--text-primary)', margin: 0 }}>Upcoming Live Classes</h2>
                <Link to="/admin/live-sessions" style={{ fontSize: '0.82rem', fontWeight: 700 }}>All →</Link>
              </div>

              <div className="tutor-section-card" style={{ animationDelay: '240ms' }}>
                {upcomingSessions.length === 0 ? (
                  <div style={{ textAlign: 'center', padding: '44px 20px', color: 'var(--text-muted)' }}>
                    <i className="fa-solid fa-calendar-xmark" style={{ fontSize: '1.8rem', marginBottom: '10px', opacity: 0.5 }}></i>
                    <div style={{ fontSize: '0.9rem' }}>No upcoming classes scheduled.</div>
                  </div>
                ) : (
                  upcomingSessions.map((s) => (
                    <Link key={s.id} to="/admin/live-sessions" className="tutor-row">
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 700, color: 'var(--text-primary)', fontSize: '0.9rem' }}>{s.title}</div>
                        <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>{s.batchName || s.courseName}</div>
                        <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>{formatSessionTime(s.scheduledAt)}</div>
                      </div>
                      <StatusBadge status={s.status} />
                    </Link>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* My Courses */}
          <div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
              <h2 style={{ fontSize: '1.15rem', fontWeight: 800, color: 'var(--text-primary)', margin: 0 }}>My Courses</h2>
              <Link to="/admin/courses" style={{ fontSize: '0.82rem', fontWeight: 700 }}>Manage courses →</Link>
            </div>

            {courses.length === 0 ? (
              <div className="card" style={{ textAlign: 'center', padding: '44px 20px', color: 'var(--text-muted)' }}>
                No courses assigned to you yet.
              </div>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '16px' }}>
                {courses.slice(0, 8).map((c) => {
                  const id = c.id || c.courseId;
                  const name = c.name || c.courseName || c.title;
                  const status = c.status || (c.published ? 'published' : 'draft');
                  return (
                    <Link
                      key={id}
                      to={`/admin/courses/${id}/edit`}
                      className="card"
                      style={{ display: 'block', padding: '16px', textDecoration: 'none', color: 'inherit', animation: 'tutorFadeUp 0.4s ease both' }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '10px' }}>
                        <div style={{ fontWeight: 700, color: 'var(--text-primary)', fontSize: '0.92rem' }}>{name}</div>
                        <StatusBadge status={status} />
                      </div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '8px' }}>
                        {c.categoryName || c.category || 'General'}
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
