import type { DaySummary } from '../lib/types';
import { fmtShortDate } from '../lib/format';

interface Props {
  days: DaySummary[];
  selectedDay: number | null;
  onSelect: (dayStart: number) => void;
}

const colorFor = (tir: number): string =>
  tir >= 70 ? 'var(--chart-target-strong)' : tir >= 50 ? 'var(--amber)' : 'var(--rose)';

export default function DayStrip({ days, selectedDay, onSelect }: Props) {
  if (days.length === 0) return null;
  return (
    <div className="day-strip" role="tablist" aria-label="Select a day">
      {days.map((day) => {
        const active = selectedDay === day.dayStart;
        return (
          <button
            key={day.dayStart}
            role="tab"
            aria-selected={active}
            className={active ? 'day-chip active' : 'day-chip'}
            onClick={() => onSelect(day.dayStart)}
            title={`${fmtShortDate(day.dayStart)} · observed ${day.observedTir.toFixed(0)}% in range · scenario ${day.projectedTir.toFixed(0)}%`}
          >
            <span className="day-chip-date">{fmtShortDate(day.dayStart)}</span>
            <span className="day-chip-track">
              <span
                className="day-chip-obs"
                style={{ width: `${Math.min(100, day.observedTir)}%` }}
              />
              <span
                className="day-chip-proj"
                style={{
                  width: `${Math.min(100, day.projectedTir)}%`,
                  background: colorFor(day.projectedTir),
                }}
              />
            </span>
            <span className="day-chip-value">{day.projectedTir.toFixed(0)}%</span>
          </button>
        );
      })}
    </div>
  );
}
