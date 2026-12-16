import { Link } from 'react-router-dom';

export default function NotFoundPage() {
  return (
    <div
      style={{
        minHeight: '65vh',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        textAlign: 'center',
        padding: '48px 20px',
        background: '#f8fafc',
      }}
    >
      <div
        style={{
          fontSize: '0.85rem',
          fontWeight: 800,
          letterSpacing: '0.08em',
          textTransform: 'uppercase',
          color: '#5A70D3',
          background: 'rgba(90, 112, 211, 0.1)',
          padding: '6px 14px',
          borderRadius: '999px',
          marginBottom: '16px',
        }}
      >
        Error 404
      </div>
      <h1
        style={{
          fontSize: 'clamp(1.75rem, 4vw, 2.5rem)',
          fontWeight: 800,
          color: '#0f172a',
          margin: '0 0 12px 0',
        }}
      >
        Page Not Found
      </h1>
      <p
        style={{
          fontSize: '1rem',
          color: '#475569',
          maxWidth: '480px',
          margin: '0 0 28px 0',
          lineHeight: 1.6,
        }}
      >
        The page you are looking for does not exist or may have been moved. Let&apos;s get you back to learning.
      </p>
      <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', justifyContent: 'center' }}>
        <Link to="/" className="ud-btn-primary" style={{ padding: '12px 24px', borderRadius: '10px', textDecoration: 'none' }}>
          <i className="fa-solid fa-house" style={{ marginRight: '8px' }}></i>
          Back to Home
        </Link>
        <Link to="/student/courses" className="ud-btn-secondary" style={{ padding: '12px 24px', borderRadius: '10px', textDecoration: 'none' }}>
          <i className="fa-solid fa-compass" style={{ marginRight: '8px' }}></i>
          Browse Courses
        </Link>
      </div>
    </div>
  );
}
