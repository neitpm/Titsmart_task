import React from 'react';

export interface InlineProgressBarProps {
  percent: number; // 0 - 100
  variant?: 'inline' | 'standalone'; // inline: 3dp, standalone: 6dp
  showLabel?: boolean;
  className?: string;
}

export const getProgressBarColor = (pct: number): string => {
  if (pct <= 0) return 'bg-[#E2E8F0]';
  if (pct < 30) return 'bg-[#3B82F6]';
  if (pct < 70) return 'bg-[#2563EB]';
  return 'bg-[#16A34A]';
};

export const InlineProgressBar: React.FC<InlineProgressBarProps> = ({
  percent,
  variant = 'inline',
  showLabel = false,
  className = ''
}) => {
  const normPct = Math.min(100, Math.max(0, Math.round(percent || 0)));
  const fillColor = getProgressBarColor(normPct);
  const isFinished = normPct >= 100;

  const barHeightClass = variant === 'standalone' ? 'h-[6px]' : 'h-[3px]';

  return (
    <div className={`flex items-center gap-2 w-full shrink-0 ${className}`}>
      {isFinished && <span className="text-[#16A34A] font-bold text-xs select-none">✓</span>}
      <div className={`flex-1 bg-[#E2E8F0] rounded-full overflow-hidden ${barHeightClass}`}>
        <div
          className={`h-full ${fillColor} rounded-full transition-all duration-300`}
          style={{ width: `${normPct}%` }}
        />
      </div>
      {showLabel && (
        <span className="text-[12px] font-sans tabular-nums font-bold text-[#1E293B] shrink-0 text-right w-9 select-none">
          {normPct}%
        </span>
      )}
    </div>
  );
};
