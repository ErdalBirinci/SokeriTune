import { useMemo } from 'react';
import { activityRate, insulinKernel, remainingFraction } from '../lib/pk';

interface Props {
  diaHours: number;
}

export default function PkCard({ diaHours }: Props) {
  const { activityPath, iobPath, peak } = useMemo(() => {
    const kernel = insulinKernel(diaHours);
    const points: { t: number; a: number; iob: number }[] = [];
    let peakValue = 0;
    let peakAt = 0;
    for (let minute = 0; minute <= 360; minute += 5) {
      const activity = activityRate(kernel, minute);
      if (activity > peakValue) {
        peakValue = activity;
        peakAt = minute;
      }
      points.push({
        t: minute,
        a: activity,
        iob: remainingFraction(kernel, minute),
      });
    }
    const maxActivity = Math.max(...points.map((point) => point.a), 0.00001);
    const toPath = (key: 'a' | 'iob', height: number) =>
      points
        .map((point, index) => {
          const x = (point.t / 360) * 220;
          const value = key === 'a' ? point.a / maxActivity : point.iob;
          const y = 4 + (1 - Math.min(1, Math.max(0, value))) * height;
          return `${index === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
        })
        .join('');
    return {
      activityPath: toPath('a', 46),
      iobPath: toPath('iob', 46),
      peak: peakAt,
    };
  }, [diaHours]);

  return (
    <div className="pk-card">
      <div className="pk-head">
        <span>Insulin action model</span>
        <span className="pk-pill">DIA {diaHours.toFixed(1)} h</span>
      </div>
      <div className="pk-plots">
        <div className="pk-plot">
          <svg viewBox="0 0 220 54" preserveAspectRatio="none" aria-label="Insulin activity curve">
            <path d={activityPath} className="pk-line" fill="none" />
          </svg>
          <div className="pk-caption">
            Activity <strong>peak {Math.round(peak)} min</strong>
          </div>
        </div>
        <div className="pk-plot">
          <svg viewBox="0 0 220 54" preserveAspectRatio="none" aria-label="Insulin on board curve">
            <path d={iobPath} className="pk-line muted" fill="none" />
          </svg>
          <div className="pk-caption">
            Remaining <strong>IOB</strong>
          </div>
        </div>
      </div>
    </div>
  );
}
