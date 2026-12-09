import { useState, useEffect } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { getLiveClassroomJoinInfo } from '../api/live';

export default function LiveClassroomPage({ role = 'student' }) {
  const { sessionId } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();

  const [joinInfo, setJoinInfo] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [errorCode, setErrorCode] = useState(null);

  useEffect(() => {
    let active = true;

    async function fetchJoinInfo() {
      setLoading(true);
      setError(null);
      setErrorCode(null);

      try {
        const data = await getLiveClassroomJoinInfo(sessionId);
        if (active) {
          setJoinInfo(data);
        }
      } catch (err) {
        if (active) {
          const status = err.response?.status;
          const code = err.response?.data?.error?.code || err.response?.data?.code || '';
          const message = err.response?.data?.error?.message || err.response?.data?.message || 'Failed to enter the live classroom.';
          setErrorCode(code || (status === 403 ? 'ENROLLMENT_REQUIRED' : 'ERROR'));
          setError(message);
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    if (sessionId) {
      fetchJoinInfo();
    }

    return () => {
      active = false;
    };
  }, [sessionId]);

  const handleLeave = () => {
    const isAdminRole = role === 'admin' || role === 'super_admin' || role === 'superadmin';
    if (isAdminRole) {
      navigate('/admin/live-sessions');
    } else {
      navigate('/student/live-classes');
    }
  };

  const handleJoinZoom = () => {
    const url = joinInfo?.isModerator ? (joinInfo?.zoomStartUrl || joinInfo?.zoomJoinUrl) : joinInfo?.zoomJoinUrl;
    if (url) {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
  };

  // 1. Loading screen
  if (loading) {
    return (
      <div
        style={{
          width: '100vw',
          height: '100vh',
          background: '#0b0f19',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          color: '#ffffff',
          gap: '20px',
        }}
      >
        <div
          style={{
            width: '56px',
            height: '56px',
            borderRadius: '50%',
            border: '4px solid rgba(255,255,255,0.12)',
            borderTopColor: '#6366f1',
            animation: 'classroomSpin 0.8s linear infinite',
          }}
        />
        <style>{`
          @keyframes classroomSpin {
            from { transform: rotate(0deg); }
            to { transform: rotate(360deg); }
          }
        `}</style>
        <div style={{ textAlign: 'center' }}>
          <h2 style={{ margin: 0, fontSize: '1.35rem', fontWeight: 800 }}>Verifying Classroom Access…</h2>
          <p style={{ margin: '8px 0 0', color: '#94a3b8', fontSize: '0.9rem' }}>
            Checking course enrollment and preparing your Zoom link
          </p>
        </div>
      </div>
    );
  }

  // 2. Access Denied / Enrollment Required screen
  if (error || !joinInfo) {
    const isEnrollmentError = errorCode === 'ENROLLMENT_REQUIRED';

    return (
      <div
        style={{
          width: '100vw',
          height: '100vh',
          background: '#0b0f19',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '24px',
          boxSizing: 'border-box',
        }}
      >
        <div
          style={{
            maxWidth: '520px',
            width: '100%',
            background: '#1e293b',
            borderRadius: '16px',
            padding: '36px',
            border: '1px solid rgba(255,255,255,0.08)',
            boxShadow: '0 24px 48px rgba(0,0,0,0.5)',
            textAlign: 'center',
            color: '#ffffff',
          }}
        >
          <div
            style={{
              width: '64px',
              height: '64px',
              borderRadius: '50%',
              background: isEnrollmentError ? 'rgba(239, 68, 68, 0.15)' : 'rgba(245, 158, 11, 0.15)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              marginBottom: '20px',
            }}
          >
            <i
              className={`fa-solid ${isEnrollmentError ? 'fa-lock' : 'fa-triangle-exclamation'}`}
              style={{ fontSize: '1.8rem', color: isEnrollmentError ? '#ef4444' : '#f59e0b' }}
            />
          </div>

          <h2 style={{ margin: '0 0 10px', fontSize: '1.5rem', fontWeight: 800 }}>
            {isEnrollmentError ? 'Course Enrollment Required' : 'Unable to Join Classroom'}
          </h2>

          <p style={{ color: '#cbd5e1', fontSize: '0.95rem', lineHeight: 1.55, margin: '0 0 28px' }}>
            {error || 'You do not have permission to join this live classroom.'}
          </p>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {joinInfo?.courseId ? (
              <Link
                to={`/student/courses/${joinInfo.courseId}`}
                className="btn btn-primary"
                style={{ padding: '12px 20px', fontSize: '0.95rem', justifyContent: 'center' }}
              >
                <i className="fa-solid fa-graduation-cap" style={{ marginRight: '8px' }} />
                View & Enroll in Course
              </Link>
            ) : null}

            <button
              type="button"
              className="btn btn-secondary"
              onClick={handleLeave}
              style={{ padding: '12px 20px', fontSize: '0.95rem', justifyContent: 'center' }}
            >
              <i className="fa-solid fa-arrow-left" style={{ marginRight: '8px' }} />
              {role === 'admin' ? 'Return to Live Sessions' : 'Return to Live Classes'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // 3. Join card — redirects to Zoom instead of embedding a meeting SDK
  const hasJoinUrl = Boolean(joinInfo.isModerator ? (joinInfo.zoomStartUrl || joinInfo.zoomJoinUrl) : joinInfo.zoomJoinUrl);
  const isLive = (joinInfo.status || '').toLowerCase() === 'live';
  const isCompleted = (joinInfo.status || '').toLowerCase() === 'completed';
  const isCancelled = (joinInfo.status || '').toLowerCase() === 'cancelled';

  return (
    <div
      style={{
        width: '100vw',
        height: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'radial-gradient(circle at 50% 0%, #1e1b4b 0%, #090d16 60%)',
        padding: '24px',
        boxSizing: 'border-box',
      }}
    >
      <div
        style={{
          maxWidth: '560px',
          width: '100%',
          position: 'relative',
          background: '#111827',
          borderRadius: '20px',
          padding: '40px',
          border: '1px solid rgba(255,255,255,0.08)',
          boxShadow: '0 32px 64px rgba(0,0,0,0.55)',
          color: '#ffffff',
          textAlign: 'center',
        }}
      >
        <button
          type="button"
          onClick={handleLeave}
          className="btn btn-sm btn-secondary"
          style={{
            position: 'absolute',
            top: '24px',
            left: '24px',
            padding: '6px 14px',
            fontSize: '0.8rem',
            fontWeight: 700,
            borderRadius: '8px',
            background: 'rgba(255,255,255,0.08)',
            borderColor: 'rgba(255,255,255,0.15)',
            color: '#ffffff',
          }}
        >
          <i className="fa-solid fa-arrow-left" style={{ marginRight: '6px' }} />
          Back
        </button>

        <div
          style={{
            width: '72px',
            height: '72px',
            margin: '0 auto 20px',
            borderRadius: '50%',
            background: 'rgba(37, 99, 235, 0.15)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <i className="fa-solid fa-video" style={{ fontSize: '2rem', color: '#60a5fa' }} />
        </div>

        {isLive ? (
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '4px 12px',
              background: 'rgba(239, 68, 68, 0.18)',
              border: '1px solid rgba(239, 68, 68, 0.4)',
              borderRadius: '20px',
              color: '#ef4444',
              fontSize: '0.75rem',
              fontWeight: 800,
              letterSpacing: '0.5px',
              marginBottom: '14px',
            }}
          >
            <span
              style={{
                width: '8px',
                height: '8px',
                borderRadius: '50%',
                background: '#ef4444',
                boxShadow: '0 0 8px #ef4444',
                animation: 'pulseDot 1.5s infinite',
              }}
            />
            <style>{`
              @keyframes pulseDot {
                0%, 100% { transform: scale(1); opacity: 1; }
                50% { transform: scale(1.3); opacity: 0.6; }
              }
            `}</style>
            <span>LIVE NOW</span>
          </div>
        ) : null}

        <h2 style={{ margin: '0 0 6px', fontSize: '1.4rem', fontWeight: 800 }}>{joinInfo.title}</h2>
        <p style={{ margin: '0 0 24px', color: '#94a3b8', fontSize: '0.9rem' }}>
          {joinInfo.courseName}
          {joinInfo.batchName ? ` • ${joinInfo.batchName}` : ''}
        </p>

        {isCancelled ? (
          <p style={{ color: '#f87171', fontWeight: 600, marginBottom: '8px' }}>
            This live class has been cancelled.
          </p>
        ) : isCompleted ? (
          <p style={{ color: '#94a3b8', marginBottom: '8px' }}>
            This class has already ended. Check your dashboard for the recording once it's published.
          </p>
        ) : !hasJoinUrl ? (
          <p style={{ color: '#fbbf24', marginBottom: '8px' }}>
            The Zoom meeting link isn't ready yet. Please check back closer to the scheduled time or contact your administrator.
          </p>
        ) : (
          <>
            <button
              type="button"
              onClick={handleJoinZoom}
              className="btn btn-primary"
              style={{
                padding: '14px 32px',
                fontSize: '1rem',
                fontWeight: 800,
                borderRadius: '12px',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '10px',
                background: 'linear-gradient(135deg, #2563eb, #4f46e5)',
                border: 'none',
                boxShadow: '0 12px 24px rgba(37, 99, 235, 0.35)',
              }}
            >
              <i className="fa-solid fa-up-right-from-square" />
              {joinInfo.isModerator ? 'Start Meeting on Zoom' : 'Join Live Class on Zoom'}
            </button>

            <p style={{ margin: '18px 0 0', color: '#64748b', fontSize: '0.8rem', lineHeight: 1.5 }}>
              Opens in a new tab. {joinInfo.isModerator ? '' : "Your attendance is tracked automatically from the time you spend connected — no need to do anything else."}
              {joinInfo.zoomPassword ? (
                <>
                  <br />
                  Meeting passcode: <strong style={{ color: '#cbd5e1' }}>{joinInfo.zoomPassword}</strong>
                </>
              ) : null}
            </p>
          </>
        )}
      </div>
    </div>
  );
}
