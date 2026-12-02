import { useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthContext';

/**
 * Safe perimeter positions designed so the student identity watermark remains visible
 * in normal, theater, and fullscreen playback without blocking central slides/code
 * or bottom subtitles/controls.
 */
const PERIMETER_ZONES = [
  { top: '14%', left: '4%' },
  { top: '14%', right: '4%' },
  { top: '26%', right: '5%' },
  { bottom: '22%', right: '4%' },
  { bottom: '22%', left: '4%' },
  { top: '26%', left: '5%' },
];

export default function DynamicVideoWatermark({ user: userProp, watermarkText }) {
  const { user: authUser } = useAuth() || {};
  const activeUser = userProp || authUser;

  const [zoneIndex, setZoneIndex] = useState(() => Math.floor(Math.random() * PERIMETER_ZONES.length));

  useEffect(() => {
    const intervalId = setInterval(() => {
      setZoneIndex((prev) => (prev + 1) % PERIMETER_ZONES.length);
    }, 7000);
    return () => clearInterval(intervalId);
  }, []);

  const label =
    watermarkText ||
    (activeUser?.email
      ? `${activeUser.email}${activeUser.id ? ` • ID #${activeUser.id}` : ''}`
      : activeUser?.id
      ? `ID #${activeUser.id}`
      : '');

  if (!label) return null;

  const posStyle = PERIMETER_ZONES[zoneIndex];

  return (
    <div
      aria-hidden="true"
      data-testid="dynamic-video-watermark"
      style={{
        position: 'absolute',
        ...posStyle,
        zIndex: 6,
        pointerEvents: 'none',
        userSelect: 'none',
        WebkitUserSelect: 'none',
        padding: '4px 10px',
        borderRadius: '6px',
        background: 'rgba(15, 23, 42, 0.24)',
        color: 'rgba(255, 255, 255, 0.42)',
        fontSize: '0.74rem',
        fontWeight: 600,
        letterSpacing: '0.02em',
        textShadow: '0 1px 2px rgba(0, 0, 0, 0.65)',
        backdropFilter: 'blur(1px)',
        transition: 'opacity 0.4s ease',
        maxWidth: '65%',
        whiteSpace: 'nowrap',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
      }}
    >
      {label}
    </div>
  );
}
