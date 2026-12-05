import type { Metrics } from '../lib/metrics';
import { fmtNum, fmtSigned } from '../lib/format';

interface Props {
  observed: Metrics;
  projected: Metrics;
}

interface Tile {
  label: string;
  value: string;
  sub: string;
  delta: number;
  good: 'up' | 'down';
  digits: number;
  suffix: string;
}

export default function MetricsRow({ observed, projected }: Props) {
  const tiles: Tile[] = [
    {
      label: 'Time in range',
      value: `${fmtNum(projected.tir, 1)}%`,
      sub: `70–180 mg/dL · was ${fmtNum(observed.tir, 1)}%`,
      delta: projected.tir - observed.tir,
      good: 'up',
      digits: 1,
      suffix: 'pp',
    },
    {
      label: 'Below 70',
      value: `${fmtNum(projected.tbr70, 1)}%`,
      sub: `${projected.hypoEvents} episodes · was ${fmtNum(observed.tbr70, 1)}%`,
      delta: projected.tbr70 - observed.tbr70,
      good: 'down',
      digits: 1,
      suffix: 'pp',
    },
    {
      label: 'Above 180',
      value: `${fmtNum(projected.tar180, 1)}%`,
      sub: `above 250: ${fmtNum(projected.tar250, 1)}%`,
      delta: projected.tar180 - observed.tar180,
      good: 'down',
      digits: 1,
      suffix: 'pp',
    },
    {
      label: 'GMI',
      value: `${fmtNum(projected.gmi, 1)}%`,
      sub: 'glucose management indicator',
      delta: projected.gmi - observed.gmi,
      good: 'down',
      digits: 1,
      suffix: '%',
    },
    {
      label: 'Variability',
      value: `${fmtNum(projected.cv, 0)}%`,
      sub: `mean ${fmtNum(projected.mean, 0)} mg/dL`,
      delta: projected.cv - observed.cv,
      good: 'down',
      digits: 0,
      suffix: '%',
    },
  ];

  return (
    <div className="metrics-row">
      {tiles.map((tile) => {
        const improved = tile.good === 'up' ? tile.delta >= 0 : tile.delta <= 0;
        const flat = Math.abs(tile.delta) < 0.05;
        return (
          <article key={tile.label} className="metric-tile">
            <span className="metric-label">{tile.label}</span>
            <span className="metric-value">{tile.value}</span>
            <span className="metric-sub">{tile.sub}</span>
            <span className={flat ? 'metric-delta flat' : improved ? 'metric-delta good' : 'metric-delta bad'}>
              {flat
                ? 'no change'
                : `${fmtSigned(tile.delta, tile.digits)}${tile.suffix}`}
            </span>
          </article>
        );
      })}
    </div>
  );
}
