import { useRef, useState } from 'react';
import { clamp, hourLabel } from '../lib/format';

interface Props {
  values: number[];
  baseline: number[];
  onChange: (values: number[]) => void;
}

const MAX_RATE = 2.6;

export default function BasalBars({ values, baseline, onChange }: Props) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [dragging, setDragging] = useState(false);
  const [activeHour, setActiveHour] = useState<number | null>(null);

  const apply = (clientX: number, clientY: number) => {
    const node = svgRef.current;
    if (!node) return;
    const rect = node.getBoundingClientRect();
    const hour = clamp(Math.floor(((clientX - rect.left) / rect.width) * 24), 0, 23);
    const ratio = 1 - (clientY - rect.top) / rect.height;
    const next = [...values];
    next[hour] = Math.round(clamp(ratio * MAX_RATE, 0, 3) * 100) / 100;
    setActiveHour(hour);
    onChange(next);
  };

  const total = values.reduce((sum, value) => sum + value, 0);
  const baselineTotal = baseline.reduce((sum, value) => sum + value, 0);

  return (
    <div className="basal">
      <div className="basal-head">
        <span className="basal-title">24-hour basal profile</span>
        <span className="basal-total">
          {total.toFixed(1)} U/day
          <span className="basal-reference">base {baselineTotal.toFixed(1)}</span>
        </span>
      </div>
      <svg
        ref={svgRef}
        className="basal-svg"
        viewBox="0 0 240 104"
        preserveAspectRatio="none"
        role="img"
        aria-label="Draggable hourly basal rates"
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          setDragging(true);
          apply(event.clientX, event.clientY);
        }}
        onPointerMove={(event) => {
          if (dragging) apply(event.clientX, event.clientY);
        }}
        onPointerUp={(event) => {
          setDragging(false);
          event.currentTarget.releasePointerCapture(event.pointerId);
        }}
        onPointerLeave={() => {
          if (!dragging) setActiveHour(null);
        }}
      >
        {values.map((value, hour) => {
          const barHeight = (clamp(value, 0, MAX_RATE) / MAX_RATE) * 88;
          const baseHeight = (clamp(baseline[hour] ?? 0, 0, MAX_RATE) / MAX_RATE) * 88;
          return (
            <g key={hour}>
              <rect
                x={hour * 10 + 1.2}
                y={4}
                width={7.6}
                height={88}
                rx={2}
                className={activeHour === hour ? 'basal-track active' : 'basal-track'}
              />
              <rect
                x={hour * 10 + 1.2}
                y={92 - barHeight}
                width={7.6}
                height={barHeight}
                rx={2}
                className="basal-bar"
              />
              <line
                x1={hour * 10 + 1.2}
                x2={hour * 10 + 8.8}
                y1={92 - baseHeight}
                y2={92 - baseHeight}
                className="basal-marker"
              />
            </g>
          );
        })}
        {[0, 6, 12, 18].map((hour) => (
          <text key={hour} x={hour * 10 + 4} y={102} textAnchor="middle" className="basal-hour">
            {String(hour).padStart(2, '0')}
          </text>
        ))}
      </svg>
      <p className="basal-note">
        {activeHour != null ? (
          <>
            {hourLabel(activeHour)} · <strong>{values[activeHour].toFixed(2)} U/h</strong>
          </>
        ) : (
          'Drag a bar to reshape the profile. The hairline marks your baseline.'
        )}
      </p>
    </div>
  );
}
