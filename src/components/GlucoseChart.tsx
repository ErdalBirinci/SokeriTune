import { useEffect, useMemo, useRef, useState } from 'react';
import { clamp, fmtClock } from '../lib/format';

export interface SeriesPoint {
  t: number;
  g: number;
}

export interface ChartSeries {
  id: string;
  label: string;
  color: string;
  points: SeriesPoint[];
  width?: number;
  dashed?: boolean;
  fill?: boolean;
}

interface Props {
  series: ChartSeries[];
  xStart: number;
  xEnd: number;
  height?: number;
  formatX?: (t: number) => string;
  interactive?: boolean;
  showBands?: boolean;
  compact?: boolean;
}

const Y_MIN = 40;
const Y_MAX = 320;

function nearestValue(points: SeriesPoint[], time: number): SeriesPoint | null {
  if (points.length === 0) return null;
  let lo = 0;
  let hi = points.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (points[mid].t < time) lo = mid + 1;
    else hi = mid;
  }
  const before = points[Math.max(0, lo - 1)];
  const after = points[lo];
  const nearest = Math.abs(before.t - time) <= Math.abs(after.t - time) ? before : after;
  return Math.abs(nearest.t - time) <= 15 * 60_000 ? nearest : null;
}

export default function GlucoseChart({
  series,
  xStart,
  xEnd,
  height = 340,
  formatX = fmtClock,
  interactive = true,
  showBands = true,
  compact = false,
}: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  const [hoverX, setHoverX] = useState<number | null>(null);

  useEffect(() => {
    const node = wrapRef.current;
    if (!node) return;
    const observer = new ResizeObserver((entries) => {
      const next = entries[0]?.contentRect.width ?? 640;
      setWidth(Math.max(280, next));
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const padding = compact
    ? { left: 30, right: 10, top: 8, bottom: 16 }
    : { left: 40, right: 14, top: 14, bottom: 26 };
  const plotWidth = Math.max(10, width - padding.left - padding.right);
  const plotHeight = Math.max(10, height - padding.top - padding.bottom);

  const xScale = (t: number) =>
    padding.left + ((t - xStart) / Math.max(1, xEnd - xStart)) * plotWidth;
  const yScale = (g: number) =>
    padding.top + (1 - (clamp(g, Y_MIN, Y_MAX) - Y_MIN) / (Y_MAX - Y_MIN)) * plotHeight;

  const buildLine = (points: SeriesPoint[]): string => {
    let path = '';
    let previous: number | null = null;
    for (const point of points) {
      if (!Number.isFinite(point.g)) continue;
      const x = xScale(point.t).toFixed(1);
      const y = yScale(point.g).toFixed(1);
      if (previous == null || point.t - previous > 20 * 60_000) path += `M${x},${y}`;
      else path += `L${x},${y}`;
      previous = point.t;
    }
    return path;
  };

  const buildArea = (points: SeriesPoint[]): string => {
    const usable = points.filter((point) => Number.isFinite(point.g));
    if (usable.length < 2) return '';
    const line = buildLine(usable);
    const first = usable[0];
    const last = usable[usable.length - 1];
    return `${line}L${xScale(last.t).toFixed(1)},${(padding.top + plotHeight).toFixed(1)}L${xScale(first.t).toFixed(1)},${(padding.top + plotHeight).toFixed(1)}Z`;
  };

  const xTicks = useMemo(() => {
    const ticks: number[] = [];
    for (let i = 0; i <= 6; i++) ticks.push(xStart + ((xEnd - xStart) * i) / 6);
    return ticks;
  }, [xStart, xEnd]);

  const hoverTime =
    hoverX == null ? null : xStart + ((hoverX - padding.left) / plotWidth) * (xEnd - xStart);

  const hoverRows =
    hoverTime == null
      ? []
      : series.map((item) => ({
          item,
          point: nearestValue(item.points, hoverTime),
        }));

  const bandTop = yScale(180);
  const bandBottom = yScale(70);
  const lowHeight = yScale(70) - padding.top;

  return (
    <div className="chart-shell" ref={wrapRef}>
      <svg
        width={width}
        height={height}
        role="img"
        aria-label="Glucose traces, observed and simulated"
        onMouseMove={(event) => {
          if (!interactive) return;
          const rect = event.currentTarget.getBoundingClientRect();
          setHoverX(clamp(event.clientX - rect.left, padding.left, width - padding.right));
        }}
        onMouseLeave={() => setHoverX(null)}
      >
        <defs>
          {series.map((item) => (
            <linearGradient key={item.id} id={`fill-${item.id}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={item.color} stopOpacity="0.16" />
              <stop offset="100%" stopColor={item.color} stopOpacity="0" />
            </linearGradient>
          ))}
        </defs>

        {showBands && (
          <>
            <rect
              x={padding.left}
              y={padding.top}
              width={plotWidth}
              height={Math.max(0, lowHeight)}
              fill="var(--chart-low)"
            />
            <rect
              x={padding.left}
              y={bandTop}
              width={plotWidth}
              height={Math.max(0, bandBottom - bandTop)}
              fill="var(--chart-target)"
            />
            <rect
              x={padding.left}
              y={padding.top}
              width={plotWidth}
              height={Math.max(0, bandTop - padding.top)}
              fill="var(--chart-high)"
            />
          </>
        )}

        {[70, 180, 250].map((value) => (
          <g key={value}>
            <line
              x1={padding.left}
              x2={width - padding.right}
              y1={yScale(value)}
              y2={yScale(value)}
              className="chart-gridline"
              strokeDasharray={value === 180 ? '' : '3 5'}
            />
            <text
              x={padding.left - 8}
              y={yScale(value) + 4}
              textAnchor="end"
              className="chart-axis-label"
            >
              {value}
            </text>
          </g>
        ))}

        {xTicks.map((tick, index) => (
          <text
            key={index}
            x={xScale(tick)}
            y={height - 8}
            textAnchor={index === 0 ? 'start' : index === xTicks.length - 1 ? 'end' : 'middle'}
            className="chart-axis-label"
          >
            {formatX(tick)}
          </text>
        ))}

        {series
          .filter((item) => item.fill)
          .map((item) => (
            <path
              key={`area-${item.id}`}
              d={buildArea(item.points)}
              fill={`url(#fill-${item.id})`}
              stroke="none"
            />
          ))}

        {[...series]
          .sort((a, b) => Number(Boolean(a.dashed)) - Number(Boolean(b.dashed)))
          .map((item) => (
            <path
              key={item.id}
              d={buildLine(item.points)}
              fill="none"
              stroke={item.color}
              strokeWidth={item.width ?? 2}
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray={item.dashed ? '4 4' : undefined}
              opacity={item.dashed ? 0.9 : 1}
            />
          ))}

        {hoverTime != null && (
          <g>
            <line
              x1={xScale(hoverTime)}
              x2={xScale(hoverTime)}
              y1={padding.top}
              y2={padding.top + plotHeight}
              stroke="var(--ink)"
              strokeOpacity="0.22"
              strokeDasharray="3 4"
            />
            {hoverRows.map(({ item, point }) =>
              point ? (
                <circle
                  key={item.id}
                  cx={xScale(point.t)}
                  cy={yScale(point.g)}
                  r={3.5}
                  fill="var(--surface)"
                  stroke={item.color}
                  strokeWidth={2}
                />
              ) : null,
            )}
          </g>
        )}
      </svg>

      {hoverTime != null && interactive && !compact && (
        <div
          className="chart-tip"
          style={{
            left: clamp(xScale(hoverTime) + 12, 8, Math.max(8, width - 176)),
          }}
        >
          <div className="chart-tip-time">{formatX(hoverTime)}</div>
          {hoverRows.map(({ item, point }) => (
            <div className="chart-tip-row" key={item.id}>
              <span className="chart-tip-dot" style={{ background: item.color }} />
              <span>{item.label}</span>
              <strong>{point ? Math.round(point.g) : '—'}</strong>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
