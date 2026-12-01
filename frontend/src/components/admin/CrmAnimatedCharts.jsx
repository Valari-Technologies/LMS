import { useState, useEffect } from 'react';

export function AnimatedNumber({ value, duration = 900, suffix = '', prefix = '' }) {
  const [displayValue, setDisplayValue] = useState(0);
  const target = typeof value === 'number'
    ? value
    : (typeof value === 'string' ? parseFloat(value.replace(/[^0-9.-]/g, '')) || 0 : 0);

  useEffect(() => {
    if (!target || target === 0) {
      setDisplayValue(0);
      return;
    }

    let startTimestamp = null;
    let animationFrameId;

    const step = (timestamp) => {
      if (!startTimestamp) startTimestamp = timestamp;
      const elapsed = timestamp - startTimestamp;
      const progress = Math.min(elapsed / duration, 1);
      const easeOut = 1 - Math.pow(1 - progress, 3);
      setDisplayValue(Math.round(easeOut * target));

      if (progress < 1) {
        animationFrameId = requestAnimationFrame(step);
      } else {
        setDisplayValue(target);
      }
    };

    animationFrameId = requestAnimationFrame(step);
    return () => {
      if (animationFrameId) cancelAnimationFrame(animationFrameId);
    };
  }, [target, duration]);

  return <>{prefix}{displayValue.toLocaleString()}{suffix}</>;
}

export function AnimatedDonutChart({ data, total, centerValue, centerLabel, onSliceClick }) {
  const [hoveredIdx, setHoveredIdx] = useState(null);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setMounted(true), 40);
    return () => clearTimeout(t);
  }, [total]);

  const radius = 52;
  const strokeWidth = 18;
  const hoverStrokeWidth = 22;
  const center = 75;
  const circumference = 2 * Math.PI * radius;

  let cumulative = 0;
  const slices = (data || []).map((item, idx) => {
    const val = Number(item.value) || 0;
    const fraction = total > 0 ? val / total : 0;
    const length = fraction * circumference;
    const offset = cumulative;
    cumulative += length;
    return {
      ...item,
      fraction,
      percentage: total > 0 ? Math.round(fraction * 100) : 0,
      length,
      offset,
      idx
    };
  });

  const activeItem = hoveredIdx !== null ? slices[hoveredIdx] : null;

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '22px', flexWrap: 'wrap' }}>
      <div style={{ position: 'relative', width: '150px', height: '150px', flexShrink: 0, margin: '0 auto' }}>
        <svg
          viewBox="0 0 150 150"
          style={{
            width: '100%',
            height: '100%',
            overflow: 'visible',
            transform: 'rotate(-90deg)',
            animation: 'crmDonutSpinIn 0.75s cubic-bezier(0.16, 1, 0.3, 1) forwards'
          }}
        >
          <circle
            cx={center}
            cy={center}
            r={radius}
            fill="transparent"
            stroke="var(--border-subtle, #e2e8f0)"
            strokeWidth={strokeWidth}
          />
          {total === 0 ? (
            <circle
              cx={center}
              cy={center}
              r={radius}
              fill="transparent"
              stroke="#cbd5e1"
              strokeWidth={strokeWidth}
              strokeDasharray="4 4"
            />
          ) : (
            slices.map((slice, i) => {
              if (slice.length <= 0) return null;
              const isHovered = hoveredIdx === i;
              const animatedLen = mounted ? slice.length : 0;
              return (
                <circle
                  key={slice.label || i}
                  cx={center}
                  cy={center}
                  r={radius}
                  fill="transparent"
                  stroke={slice.color}
                  strokeWidth={isHovered ? hoverStrokeWidth : strokeWidth}
                  strokeDasharray={`${animatedLen} ${circumference}`}
                  strokeDashoffset={-slice.offset}
                  strokeLinecap={slices.filter(s => s.length > 0).length === 1 ? 'round' : 'butt'}
                  onMouseEnter={() => setHoveredIdx(i)}
                  onMouseLeave={() => setHoveredIdx(null)}
                  onClick={() => onSliceClick && slice.filterKey !== undefined && onSliceClick(slice.filterKey)}
                  style={{
                    transition: 'stroke-dasharray 0.7s cubic-bezier(0.16, 1, 0.3, 1), stroke-width 0.25s ease, opacity 0.2s ease, filter 0.25s ease',
                    opacity: hoveredIdx !== null && !isHovered ? 0.45 : 1,
                    filter: isHovered ? `drop-shadow(0 0 6px ${slice.color}88)` : 'none',
                    cursor: onSliceClick && slice.filterKey !== undefined ? 'pointer' : 'default'
                  }}
                />
              );
            })
          )}
        </svg>

        <div
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            pointerEvents: 'none',
            textAlign: 'center',
            padding: '10px'
          }}
        >
          <span
            style={{
              fontSize: '1.4rem',
              fontWeight: '800',
              lineHeight: 1.1,
              color: activeItem ? activeItem.color : 'var(--text-primary)',
              transition: 'color 0.2s ease, transform 0.2s ease',
              transform: activeItem ? 'scale(1.08)' : 'scale(1)'
            }}
          >
            {activeItem ? (
              `${activeItem.percentage}%`
            ) : typeof centerValue === 'number' ? (
              <AnimatedNumber value={centerValue} />
            ) : typeof centerValue === 'string' && centerValue.endsWith('%') ? (
              <AnimatedNumber value={parseInt(centerValue, 10) || 0} suffix="%" />
            ) : (
              centerValue
            )}
          </span>
          <span
            style={{
              fontSize: '0.7rem',
              fontWeight: '700',
              color: 'var(--text-muted)',
              textTransform: 'uppercase',
              letterSpacing: '0.04em',
              marginTop: '3px',
              maxWidth: '94px',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap'
            }}
          >
            {activeItem ? activeItem.label : centerLabel}
          </span>
        </div>
      </div>

      <div style={{ flex: 1, minWidth: '170px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
        {slices.map((slice, i) => {
          const isHovered = hoveredIdx === i;
          return (
            <div
              key={slice.label || i}
              onMouseEnter={() => setHoveredIdx(i)}
              onMouseLeave={() => setHoveredIdx(null)}
              onClick={() => onSliceClick && slice.filterKey !== undefined && onSliceClick(slice.filterKey)}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '7px 10px',
                borderRadius: '8px',
                background: isHovered ? 'var(--bg-surface, rgba(90, 112, 211, 0.08))' : 'transparent',
                cursor: onSliceClick && slice.filterKey !== undefined ? 'pointer' : 'default',
                transition: 'all 0.2s ease',
                transform: isHovered ? 'translateX(4px)' : 'none'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                <span
                  style={{
                    width: '10px',
                    height: '10px',
                    borderRadius: '50%',
                    backgroundColor: slice.color,
                    flexShrink: 0,
                    boxShadow: isHovered ? `0 0 8px ${slice.color}` : 'none',
                    transition: 'box-shadow 0.2s ease'
                  }}
                />
                <span
                  style={{
                    fontSize: '0.83rem',
                    fontWeight: isHovered ? 700 : 600,
                    color: 'var(--text-primary)',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap'
                  }}
                >
                  {slice.label}
                </span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                <span style={{ fontSize: '0.84rem', fontWeight: 800, color: 'var(--text-primary)' }}>
                  {slice.value}
                </span>
                <span style={{
                  fontSize: '0.72rem',
                  fontWeight: 700,
                  color: slice.color,
                  background: `${slice.color}15`,
                  padding: '2px 7px',
                  borderRadius: '9999px',
                  minWidth: '38px',
                  textAlign: 'center'
                }}>
                  {slice.percentage}%
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function AnimatedBarChart({
  data = [],
  maxValue,
  valueSuffix = '',
  emptyMessage = 'No activity data available yet'
}) {
  const [hoveredIdx, setHoveredIdx] = useState(null);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(false);
    const t = setTimeout(() => setMounted(true), 60);
    return () => clearTimeout(t);
  }, [data.length]);

  if (!data || data.length === 0) {
    return (
      <div style={{
        height: '175px',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: '8px',
        color: 'var(--text-muted)',
        fontSize: '0.85rem',
        background: 'var(--bg-surface, #f8fafc)',
        borderRadius: '12px',
        border: '1px dashed var(--border-default, #cbd5e1)'
      }}>
        <i className="fa-solid fa-chart-column" style={{ fontSize: '1.6rem', opacity: 0.5 }}></i>
        <span>{emptyMessage}</span>
      </div>
    );
  }

  const computedMax = maxValue || Math.max(1, ...data.map(d => Number(d.value) || 0));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      <div style={{
        display: 'flex',
        alignItems: 'flex-end',
        gap: '10px',
        height: '165px',
        padding: '18px 12px 6px',
        background: 'var(--bg-surface, #f8fafc)',
        borderRadius: '12px',
        border: '1px solid var(--border-default, #e2e8f0)',
        position: 'relative'
      }}>
        {data.map((item, idx) => {
          const val = Number(item.value) || 0;
          const heightPct = Math.max(val > 0 ? 10 : 3, Math.round((val / computedMax) * 100));
          const isHovered = hoveredIdx === idx;
          const color = item.color || '#5A70D3';

          return (
            <div
              key={item.label || idx}
              onMouseEnter={() => setHoveredIdx(idx)}
              onMouseLeave={() => setHoveredIdx(null)}
              style={{
                flex: 1,
                height: '100%',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'flex-end',
                position: 'relative',
                cursor: 'pointer',
                minWidth: 0
              }}
            >
              {/* Value Tooltip / Pill */}
              <div style={{
                fontSize: '0.72rem',
                fontWeight: 800,
                color: isHovered ? '#ffffff' : 'var(--text-secondary)',
                background: isHovered ? color : 'transparent',
                padding: isHovered ? '2px 7px' : '2px 0',
                borderRadius: '9999px',
                marginBottom: '4px',
                transition: 'all 0.2s ease',
                transform: isHovered ? 'translateY(-3px)' : 'none',
                whiteSpace: 'nowrap'
              }}>
                {val}{valueSuffix}
              </div>

              {/* Animated Bar */}
              <div
                style={{
                  width: '100%',
                  maxWidth: '38px',
                  height: mounted ? `${heightPct}%` : '4px',
                  borderRadius: '8px 8px 4px 4px',
                  background: `linear-gradient(180deg, ${color} 0%, ${color}bb 100%)`,
                  boxShadow: isHovered ? `0 6px 16px ${color}45` : '0 2px 6px rgba(15, 23, 42, 0.06)',
                  opacity: hoveredIdx !== null && !isHovered ? 0.55 : 1,
                  transform: isHovered ? 'scaleY(1.04)' : 'scaleY(1)',
                  transformOrigin: 'bottom',
                  transition: `height 0.65s cubic-bezier(0.16, 1, 0.3, 1) ${idx * 65}ms, transform 0.2s ease, opacity 0.2s ease, box-shadow 0.2s ease`
                }}
                title={item.tooltip || `${item.label}: ${val}${valueSuffix}`}
              />
            </div>
          );
        })}
      </div>

      {/* X-Axis Labels */}
      <div style={{ display: 'flex', gap: '10px', padding: '0 12px' }}>
        {data.map((item, idx) => (
          <div
            key={item.label || idx}
            style={{
              flex: 1,
              minWidth: 0,
              textAlign: 'center',
              fontSize: '0.72rem',
              fontWeight: hoveredIdx === idx ? 800 : 600,
              color: hoveredIdx === idx ? 'var(--text-primary)' : 'var(--text-muted)',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap'
            }}
            title={item.label}
          >
            {item.label}
          </div>
        ))}
      </div>
    </div>
  );
}

export function AnimatedAreaTrendChart({ data = [], color = '#5A70D3', valueSuffix = '', emptyMessage = 'Not enough trend data yet' }) {
  const [hoveredIdx, setHoveredIdx] = useState(null);
  const [drawn, setDrawn] = useState(false);

  useEffect(() => {
    setDrawn(false);
    const t = setTimeout(() => setDrawn(true), 60);
    return () => clearTimeout(t);
  }, [data.length]);

  if (!data || data.length === 0) {
    return (
      <div style={{
        height: '165px',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: '8px',
        color: 'var(--text-muted)',
        fontSize: '0.85rem',
        background: 'var(--bg-surface, #f8fafc)',
        borderRadius: '12px',
        border: '1px dashed var(--border-default, #cbd5e1)'
      }}>
        <i className="fa-solid fa-chart-line" style={{ fontSize: '1.6rem', opacity: 0.5 }}></i>
        <span>{emptyMessage}</span>
      </div>
    );
  }

  const width = 460;
  const height = 150;
  const padX = 24;
  const padY = 22;
  const plotW = width - padX * 2;
  const plotH = height - padY * 2;
  const maxVal = Math.max(1, ...data.map(d => Number(d.value) || 0));

  const points = data.map((d, i) => {
    const x = data.length === 1 ? width / 2 : padX + (i / (data.length - 1)) * plotW;
    const y = padY + plotH - ((Number(d.value) || 0) / maxVal) * plotH;
    return { x, y, ...d };
  });

  const linePath = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
  const areaPath = points.length > 1
    ? `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${(height - padY).toFixed(1)} L ${points[0].x.toFixed(1)} ${(height - padY).toFixed(1)} Z`
    : '';
  const gradId = `crmAreaGrad-${color.replace('#', '')}`;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
      <div style={{
        background: 'var(--bg-surface, #f8fafc)',
        borderRadius: '12px',
        border: '1px solid var(--border-default, #e2e8f0)',
        padding: '10px 12px 4px',
        position: 'relative'
      }}>
        <svg viewBox={`0 0 ${width} ${height}`} style={{ width: '100%', height: '155px', overflow: 'visible' }}>
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity="0.28" />
              <stop offset="100%" stopColor={color} stopOpacity="0.02" />
            </linearGradient>
          </defs>

          {/* Horizontal dashed guidelines */}
          {[0.25, 0.5, 0.75, 1].map((ratio, idx) => {
            const y = padY + plotH * (1 - ratio);
            return (
              <line
                key={idx}
                x1={padX}
                y1={y}
                x2={width - padX}
                y2={y}
                stroke="var(--border-default, #e2e8f0)"
                strokeDasharray="3 4"
                strokeWidth="1"
              />
            );
          })}

          {areaPath && (
            <path
              d={areaPath}
              fill={`url(#${gradId})`}
              style={{
                opacity: drawn ? 1 : 0,
                transition: 'opacity 0.8s ease'
              }}
            />
          )}

          {points.length > 1 && (
            <path
              d={linePath}
              fill="none"
              stroke={color}
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
              pathLength="100"
              strokeDasharray="100"
              strokeDashoffset={drawn ? 0 : 100}
              style={{
                transition: 'stroke-dashoffset 0.9s cubic-bezier(0.16, 1, 0.3, 1)'
              }}
            />
          )}

          {points.map((p, idx) => {
            const isHovered = hoveredIdx === idx;
            return (
              <g
                key={idx}
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
                style={{ cursor: 'pointer' }}
              >
                <circle
                  cx={p.x}
                  cy={p.y}
                  r={isHovered ? 7 : 4.5}
                  fill="#ffffff"
                  stroke={color}
                  strokeWidth={isHovered ? 3 : 2.5}
                  style={{ transition: 'all 0.2s ease' }}
                />
                {(isHovered || points.length <= 7) && (
                  <text
                    x={p.x}
                    y={p.y - 10}
                    textAnchor="middle"
                    fill={isHovered ? color : '#475569'}
                    fontSize={isHovered ? '12' : '10.5'}
                    fontWeight="800"
                  >
                    {p.value}{valueSuffix}
                  </text>
                )}
              </g>
            );
          })}
        </svg>

        <div style={{ display: 'flex', justifyContent: 'space-between', padding: '0 8px 6px', gap: '6px' }}>
          {points.map((p, idx) => (
            <span
              key={idx}
              style={{
                fontSize: '0.7rem',
                fontWeight: hoveredIdx === idx ? 800 : 600,
                color: hoveredIdx === idx ? color : 'var(--text-muted)',
                textAlign: 'center',
                flex: 1,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap'
              }}
            >
              {p.label}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
