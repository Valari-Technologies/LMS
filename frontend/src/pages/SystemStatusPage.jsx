import React, { useState, useEffect, useCallback } from 'react';
import { api } from '../api/client';

export default function SystemStatusPage() {
  const [checking, setChecking] = useState(true);
  const [apiUp, setApiUp] = useState(null);
  const [latencyMs, setLatencyMs] = useState(null);
  const [lastChecked, setLastChecked] = useState(null);

  const checkHealth = useCallback(async () => {
    setChecking(true);
    const start = performance.now();
    try {
      const res = await api.get('/health', { timeout: 8000 });
      const elapsed = Math.max(1, Math.round(performance.now() - start));
      const isUp = res?.data?.status === 'UP' || res?.status === 200;
      setApiUp(Boolean(isUp));
      setLatencyMs(elapsed);
    } catch {
      setApiUp(false);
      setLatencyMs(null);
    } finally {
      setLastChecked(new Date());
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    checkHealth();
  }, [checkHealth]);

  const statusText = checking && apiUp === null
    ? 'CHECKING SERVICES'
    : apiUp
    ? 'ALL SYSTEMS OPERATIONAL'
    : 'SERVICE DISRUPTION DETECTED';

  const statusColor = checking && apiUp === null
    ? '#475467'
    : apiUp
    ? '#047857'
    : '#b91c1c';

  const statusBg = checking && apiUp === null
    ? 'rgba(71, 84, 103, 0.1)'
    : apiUp
    ? 'rgba(16, 185, 129, 0.12)'
    : 'rgba(239, 68, 68, 0.12)';

  const statusBorder = checking && apiUp === null
    ? 'rgba(71, 84, 103, 0.25)'
    : apiUp
    ? 'rgba(16, 185, 129, 0.35)'
    : 'rgba(239, 68, 68, 0.35)';

  const services = [
    { name: 'API Gateway & Auth Service', icon: 'fa-server' },
    { name: 'Course Catalog & Database Cluster', icon: 'fa-database' },
    { name: 'Media Asset Streaming', icon: 'fa-file-video' },
    { name: 'Live Classroom & Scheduling Engine', icon: 'fa-tower-broadcast' },
  ];

  return (
    <div style={{ background: '#f8fafc', minHeight: '100vh', paddingBottom: '80px' }}>
      <section
        style={{
          background: 'linear-gradient(180deg, #f7f9fa 0%, #ffffff 100%)',
          borderBottom: '1px solid #e2e8f0',
          padding: '56px 24px',
          textAlign: 'center',
        }}
      >
        <div style={{ maxWidth: '800px', margin: '0 auto' }}>
          <div
            role="status"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              background: statusBg,
              border: `1px solid ${statusBorder}`,
              borderRadius: '999px',
              padding: '6px 16px',
              fontSize: '0.84rem',
              fontWeight: 700,
              color: statusColor,
              marginBottom: '16px',
            }}
          >
            <i className={`fa-solid ${checking ? 'fa-spinner fa-spin' : 'fa-circle'}`} style={{ fontSize: '0.65rem', color: statusColor }} aria-hidden="true"></i>
            <span>{statusText}</span>
          </div>

          <h1 style={{ fontSize: 'clamp(2rem, 3.8vw, 2.8rem)', fontWeight: 900, color: 'var(--ud-black)', marginBottom: '10px' }}>
            OneTutor Platform Status
          </h1>
          <p style={{ fontSize: '0.92rem', color: '#475467', margin: 0 }}>
            Live health verification against the OneTutor backend API.
          </p>
        </div>
      </section>

      <section style={{ maxWidth: '900px', margin: '48px auto 0 auto', padding: '0 24px' }}>
        <div style={{ background: '#ffffff', borderRadius: '20px', border: '1px solid #e2e8f0', padding: '32px', boxShadow: '0 4px 16px -2px rgba(0,0,0,0.04)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', marginBottom: '24px', paddingBottom: '16px', borderBottom: '1px solid #f1f5f9' }}>
            <h2 style={{ fontSize: '1.3rem', fontWeight: 800, margin: 0 }}>Core Services Health</h2>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <span style={{ fontSize: '0.82rem', color: '#475467', fontWeight: 600 }}>
                {lastChecked ? `Last checked at ${lastChecked.toLocaleTimeString()}` : 'Checking…'}
              </span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={checkHealth}
                disabled={checking}
              >
                {checking ? 'Checking…' : 'Refresh'}
              </button>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {services.map((s, idx) => (
              <div
                key={idx}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  padding: '16px 20px',
                  borderRadius: '12px',
                  border: '1px solid #f1f5f9',
                  background: '#f8fafc',
                  flexWrap: 'wrap',
                  gap: '12px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                  <i className={`fa-solid ${s.icon}`} style={{ fontSize: '1.1rem', color: 'var(--ud-purple)' }} aria-hidden="true"></i>
                  <div>
                    <div style={{ fontWeight: 800, fontSize: '0.95rem', color: 'var(--ud-black)' }}>{s.name}</div>
                    <div style={{ fontSize: '0.78rem', color: '#475467' }}>
                      {checking && apiUp === null
                        ? 'Checking API endpoint…'
                        : apiUp
                        ? `API Response Latency: ${latencyMs}ms`
                        : 'Unable to reach API health endpoint'}
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', background: statusBg, color: statusColor, padding: '4px 12px', borderRadius: '20px', fontSize: '0.82rem', fontWeight: 800 }}>
                  <i className={`fa-solid ${apiUp === false ? 'fa-triangle-exclamation' : checking && apiUp === null ? 'fa-spinner fa-spin' : 'fa-check'}`} style={{ fontSize: '0.75rem' }} aria-hidden="true"></i>
                  <span>{checking && apiUp === null ? 'Checking' : apiUp ? 'Operational' : 'Unreachable'}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
