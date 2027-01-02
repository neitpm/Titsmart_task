import React from 'react';

export interface TelemetryRingGaugeProps {
  label: string;
  valuePct: number;
  centerText?: string;
  subLabel?: string;
  color?: string;
  accentColor?: string;
  size?: number;
  onClick?: () => void;
}

/**
 * Đồng hồ vòng tròn MES Control-Center trên nền sáng (#FFFFFF / #F4F6F9).
 * Dùng SVG thuần để hiển thị sắc nét, không animation nặng.
 */
export const TelemetryRingGauge: React.FC<TelemetryRingGaugeProps> = ({
  label,
  valuePct,
  centerText,
  subLabel,
  color = '#0284C7',
  accentColor,
  size = 76,
  onClick,
}) => {
  const clamped = Math.max(0, Math.min(100, Number.isFinite(valuePct) ? valuePct : 0));
  const strokeWidth = 7;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const primaryLen = (clamped / 100) * circumference;
  const remainderLen = Math.max(0, circumference - primaryLen);
  const displayCenter = centerText ?? `${Math.round(clamped)}%`;

  return (
    <div
      onClick={onClick}
      className={`flex flex-col items-center justify-center p-2.5 bg-white border border-slate-200 rounded-none min-w-0 text-center ${
        onClick ? 'cursor-pointer hover:border-[#002060] hover:bg-slate-50/70 transition-colors' : ''
      }`}
    >
      <div className="relative flex items-center justify-center shrink-0" style={{ width: size, height: size }}>
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="#E2E8F0"
            strokeWidth={strokeWidth}
          />
          {accentColor && remainderLen > 0.5 && (
            <circle
              cx={size / 2}
              cy={size / 2}
              r={radius}
              fill="none"
              stroke={accentColor}
              strokeWidth={strokeWidth}
              strokeDasharray={`${remainderLen} ${circumference}`}
              strokeDashoffset={-primaryLen}
              strokeLinecap="butt"
              opacity={0.85}
            />
          )}
          {primaryLen > 0 && (
            <circle
              cx={size / 2}
              cy={size / 2}
              r={radius}
              fill="none"
              stroke={color}
              strokeWidth={strokeWidth}
              strokeDasharray={`${primaryLen} ${circumference}`}
              strokeLinecap="butt"
            />
          )}
        </svg>
        <span className="absolute inset-0 flex items-center justify-center font-sans text-xs font-extrabold text-slate-900 tabular-nums px-1 truncate">
          {displayCenter}
        </span>
      </div>
      <div className="mt-1.5 text-[11px] font-bold text-slate-800 truncate max-w-full" title={label}>
        {label}
      </div>
      {subLabel && (
        <div className="text-[11px] font-medium text-slate-600 tabular-nums truncate max-w-full" title={subLabel}>
          {subLabel}
        </div>
      )}
    </div>
  );
};

export interface BentoPanelProps {
  title: string;
  subtitle?: string;
  rightSlot?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  bodyClassName?: string;
}

/**
 * Khung Bento chuẩn MES nền sáng dùng chung cho cả 6 tab Tổng quan.
 */
export const BentoPanel: React.FC<BentoPanelProps> = ({
  title,
  subtitle,
  rightSlot,
  children,
  className = '',
  bodyClassName = 'p-3',
}) => {
  return (
    <div className={`bg-white border border-slate-300/80 rounded-none flex flex-col min-w-0 ${className}`}>
      <div className="px-3 py-2 border-b border-slate-200 border-l-4 border-l-[#002060] bg-slate-100/80 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="min-w-0 flex items-baseline gap-2">
          <h3 className="font-display text-xs font-extrabold text-slate-900 uppercase tracking-tight truncate">
            {title}
          </h3>
          {subtitle && (
            <span className="text-[11px] font-medium text-slate-600 truncate hidden sm:inline">
              {subtitle}
            </span>
          )}
        </div>
        {rightSlot && <div className="flex items-center gap-2 shrink-0">{rightSlot}</div>}
      </div>
      <div className={`flex-1 min-w-0 ${bodyClassName}`}>{children}</div>
    </div>
  );
};
