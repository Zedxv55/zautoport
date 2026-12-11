export function AutoportLogo({
  size = 'md',
  showWordmark = true,
}: {
  size?: 'sm' | 'md' | 'lg';
  showWordmark?: boolean;
}) {
  const iconClass = size === 'sm' ? 'w-7 h-7' : size === 'lg' ? 'w-11 h-11' : 'w-9 h-9';
  const textClass =
    size === 'sm' ? 'text-base' : size === 'lg' ? 'text-2xl' : 'text-xl';

  return (
    <div className="inline-flex items-center gap-2.5 select-none">
      <svg
        viewBox="0 0 40 40"
        className={`${iconClass} shrink-0`}
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="autoport-logo-grad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#38BDF8" />
            <stop offset="100%" stopColor="#8B5CF6" />
          </linearGradient>
        </defs>
        <rect
          x="1"
          y="1"
          width="38"
          height="38"
          rx="10"
          fill="#0F172A"
          stroke="#1E293B"
          strokeWidth="1.5"
        />
        <path
          d="M10.5 11.5v17l11-8.5-11-8.5z"
          fill="url(#autoport-logo-grad)"
        />
        <path
          d="M21 20h5M23.8 14.2l5.2-2.2M23.8 25.8l5.2 2.2"
          stroke="#38BDF8"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <circle cx="30.5" cy="11.5" r="2.2" fill="#38BDF8" />
        <circle cx="30.5" cy="20" r="2.2" fill="#7DD3FC" />
        <circle cx="30.5" cy="28.5" r="2.2" fill="#8B5CF6" />
      </svg>

      {showWordmark && (
        <span
          className={`font-display ${textClass} font-bold tracking-tight text-slate-50`}
        >
          Autoport
        </span>
      )}
    </div>
  );
}
