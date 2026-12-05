import type { CSSProperties } from 'react';

interface Props {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit?: string;
  baseline?: number;
  onChange: (value: number) => void;
  hint?: string;
  digits?: number;
}

export default function Slider({
  label,
  value,
  min,
  max,
  step,
  unit,
  baseline,
  onChange,
  hint,
  digits = 0,
}: Props) {
  const delta = baseline != null && baseline !== 0 ? ((value - baseline) / baseline) * 100 : null;
  return (
    <div className="slider">
      <div className="slider-head">
        <label className="slider-label">{label}</label>
        <div className="slider-value">
          <strong>
            {value.toLocaleString('en-US', {
              minimumFractionDigits: digits,
              maximumFractionDigits: digits,
            })}
          </strong>
          {unit && <span>{unit}</span>}
        </div>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        aria-label={label}
        style={
          { '--fill': `${((value - min) / Math.max(1e-6, max - min)) * 100}%` } as CSSProperties
        }
      />
      <div className="slider-foot">
        <span>{hint ?? `${min}–${max} ${unit ?? ''}`}</span>
        {delta != null && Math.abs(delta) > 0.05 && (
          <span className={delta > 0 ? 'delta up' : 'delta down'}>
            {delta > 0 ? '+' : ''}
            {delta.toFixed(1)}% vs baseline
          </span>
        )}
      </div>
    </div>
  );
}
