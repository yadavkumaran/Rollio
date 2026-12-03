import React from 'react';

interface BrandIconProps {
  size?: number;
  className?: string;
}

export const RollioIcon: React.FC<BrandIconProps> = ({ size = 32, className = '' }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 64 64"
    fill="none"
    aria-hidden="true"
    className={className}
  >
    <rect width="64" height="64" rx="16" fill="#153D32" />
    <rect x="8" y="8" width="14" height="14" rx="3.5" fill="#2E6454" />
    <rect x="25" y="8" width="14" height="14" rx="3.5" fill="#2E6454" />
    <rect x="42" y="8" width="14" height="14" rx="3.5" fill="#2E6454" />
    <rect x="8" y="25" width="14" height="14" rx="3.5" fill="#2E6454" />
    <rect x="25" y="25" width="14" height="14" rx="3.5" fill="#9DF2B8" />
    <path
      d="M28.5 32.2L31 34.7L35.8 29.5"
      stroke="#153D32"
      strokeWidth="2.3"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <rect x="42" y="25" width="14" height="14" rx="3.5" fill="#2E6454" />
    <rect x="8" y="42" width="14" height="14" rx="3.5" fill="#2E6454" />
    <rect x="25" y="42" width="14" height="14" rx="3.5" fill="#2E6454" />
    <rect x="42" y="42" width="14" height="14" rx="3.5" fill="#2E6454" />
  </svg>
);

interface BrandWordmarkProps {
  size?: 'sm' | 'md' | 'lg';
  showTagline?: boolean;
}

export const RollioWordmark: React.FC<BrandWordmarkProps> = ({
  size = 'md',
  showTagline = false,
}) => {
  const iconSize = size === 'sm' ? 28 : size === 'lg' ? 40 : 32;
  const textSize =
    size === 'sm' ? 'text-xl' : size === 'lg' ? 'text-3xl' : 'text-2xl';

  return (
    <div className="inline-flex items-center gap-2.5 select-none">
      <RollioIcon size={iconSize} className="shrink-0 shadow-xs" />
      <div className="flex flex-col leading-none">
        <span
          className={`${textSize} font-bold tracking-tight text-[var(--text-primary)]`}
          style={{ letterSpacing: '-0.03em' }}
        >
          rollio<span className="text-[var(--rollio-forest)] dark:text-[var(--rollio-mint)]">.</span>
        </span>
        {showTagline && (
          <span className="text-xs font-medium text-[var(--text-secondary)] mt-0.5">
            Attendance, simplified.
          </span>
        )}
      </div>
    </div>
  );
};
