interface Props {
  compact?: boolean;
}

export default function Logo({ compact = false }: Props) {
  return (
    <span className={compact ? 'logo compact' : 'logo'}>
      <svg viewBox="0 0 32 32" aria-hidden="true" className="logo-mark">
        <rect width="32" height="32" rx="9" fill="currentColor" />
        <path
          d="M5 20.5c3.3 0 3.3-7.5 6.6-7.5s3.3 9.5 6.6 9.5 3.3-11.5 6.6-11.5c1.5 0 2 2 2.5 3.5"
          fill="none"
          stroke="#F7F4EE"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <circle cx="25" cy="8" r="1.8" fill="#C9A24B" />
      </svg>
      <span className="logo-text">
        Sokeri<span>Tune</span>
      </span>
    </span>
  );
}
