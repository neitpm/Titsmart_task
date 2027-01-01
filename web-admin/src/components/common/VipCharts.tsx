import React, { useMemo, useState } from 'react';
import { ResponsiveContainer, PieChart, Pie, Cell, Tooltip } from 'recharts';

export const formatCompactVnd = (val: number): string => {
  const num = Number(val || 0);
  if (!Number.isFinite(num) || num === 0) return '0 đ';
  const abs = Math.abs(num);
  const sign = num < 0 ? '-' : '';
  const fmt = (n: number) => (n >= 10 ? n.toFixed(0) : n.toFixed(1).replace(/\.0$/, ''));
  if (abs >= 1_000_000_000) return `${sign}${fmt(abs / 1_000_000_000)} tỷ`;
  if (abs >= 1_000_000) return `${sign}${fmt(abs / 1_000_000)} tr`;
  if (abs >= 1_000) return `${sign}${fmt(abs / 1_000)} k`;
  return `${sign}${Math.round(abs)} đ`;
};

export type EmptyVariant = 'bars' | 'flow' | 'donut' | 'list';

export const ChartEmptyState: React.FC<{
  icon: string;
  title: string;
  subtitle?: string;
  variant?: EmptyVariant;
  actionLabel?: string;
  onAction?: () => void;
  compact?: boolean;
}> = ({ icon, title, subtitle, variant = 'bars', actionLabel, onAction, compact = false }) => (
  <div className="relative h-full w-full flex items-center justify-center overflow-hidden select-none rounded-lg">
    <div
      className="pointer-events-none absolute inset-0 opacity-60"
      style={{
        backgroundImage: 'radial-gradient(circle, #cbd5e1 1px, transparent 1px)',
        backgroundSize: '18px 18px',
      }}
    />
    <div className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-[0.42]">
      {variant === 'bars' && (
        <div className={`flex items-end gap-3 ${compact ? 'h-[80px] pt-2' : 'h-[115px] pt-6'}`}>
          {[42, 74, 56, 92, 68, 84].map((h, i) => (
            <div key={i} className="flex items-end gap-1">
              <div className="w-3.5 bg-sky-200" style={{ height: `${h}%` }} />
              <div className="w-3.5 bg-rose-200" style={{ height: `${Math.max(22, h - 22)}%` }} />
            </div>
          ))}
        </div>
      )}
      {variant === 'flow' && (
        <svg viewBox="0 0 280 110" className="w-[82%] max-w-[300px] h-[110px]">
          {[18, 62, 106, 150, 194, 238].map((x, i) => (
            <g key={i}>
              <rect x={x} y={62 - (i % 3) * 14} width="11" height={34 + (i % 3) * 14} rx="3" fill="#bae6fd" />
              <rect x={x + 13} y={70 - ((i + 1) % 3) * 10} width="11" height={26 + ((i + 1) % 3) * 10} rx="3" fill="#fecdd3" />
            </g>
          ))}
          <path d="M 16 74 Q 70 42, 128 56 T 258 26" fill="none" stroke="#6ee7b7" strokeWidth="2.5" strokeDasharray="5 4" />
        </svg>
      )}
      {variant === 'donut' && (
        <div className="w-32 h-32 rounded-full border-[14px] border-dashed border-slate-200/90 flex items-center justify-center">
          <div className="w-16 h-16 rounded-full border border-slate-200/70 bg-slate-50/70" />
        </div>
      )}
      {variant === 'list' && (
        <div className="w-[78%] max-w-[260px] space-y-3">
          {[78, 56, 88, 42].map((w, i) => (
            <div key={i} className="flex items-center gap-2.5">
              <div className="w-12 h-2 rounded-full bg-slate-200" />
              <div className="flex-1 h-2.5 rounded-full bg-slate-100 overflow-hidden">
                <div className="h-full rounded-full bg-slate-200/90" style={{ width: `${w}%` }} />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>

    <div className={`relative z-10 flex flex-col items-center text-center rounded-none bg-white border border-slate-200 max-w-[270px] gap-1 ${compact ? 'px-4 py-2.5' : 'px-5 py-3.5'}`}>
      <div className={`${compact ? 'w-8 h-8' : 'w-10 h-10'} rounded-none bg-[#002060] text-white flex items-center justify-center mb-0.5`}>
        <span className={`material-symbols-outlined ${compact ? 'text-[17px]' : 'text-[20px]'}`}>{icon}</span>
      </div>
      <span className="text-xs font-bold text-slate-800">{title}</span>
      {subtitle && <span className="text-[11px] text-slate-500 leading-snug">{subtitle}</span>}
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="mt-1 inline-flex items-center gap-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white px-3 py-1.5 text-[11px] font-semibold shadow-sm transition-all cursor-pointer"
        >
          {actionLabel}
          <span className="material-symbols-outlined text-[14px]">arrow_forward</span>
        </button>
      )}
    </div>
  </div>
);

export interface ModernTooltipProps {
  active?: boolean;
  payload?: any[];
  label?: string;
  valueFormatter?: (value: number, name: string, entry: any) => string;
  labelFormatter?: (label: string, payload: any[]) => string;
  footer?: (payload: any[]) => React.ReactNode;
}

export const ModernChartTooltip: React.FC<ModernTooltipProps> = ({
  active,
  payload,
  label,
  valueFormatter,
  labelFormatter,
  footer,
}) => {
  if (!active || !payload || payload.length === 0) return null;
  const headerText = labelFormatter ? labelFormatter(String(label ?? ''), payload) : (label ?? payload[0]?.name);
  return (
    <div className="min-w-[200px] max-w-[300px] rounded-xl border border-slate-700/70 bg-slate-900/95 px-4 py-3 shadow-2xl shadow-slate-950/30 text-xs text-white">
      {headerText && (
        <div className="mb-2 pb-2 border-b border-slate-700/70 font-bold text-slate-100 truncate tracking-tight">
          {headerText}
        </div>
      )}
      <div className="space-y-2">
        {payload.map((entry, idx) => {
          const color = entry.color || entry.payload?.fill || entry.payload?.color || '#38bdf8';
          const name = entry.name || '';
          const val = Number(entry.value ?? 0);
          return (
            <div key={`${name}-${idx}`} className="flex items-center justify-between gap-3.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: color, boxShadow: `0 0 8px ${color}` }}
                />
                <span className="text-slate-300 truncate">{name}</span>
              </div>
              <span className="font-bold text-white tabular-nums shrink-0">
                {valueFormatter ? valueFormatter(val, name, entry) : val.toLocaleString('vi-VN')}
              </span>
            </div>
          );
        })}
      </div>
      {footer && <div className="mt-2 pt-1.5 border-t border-slate-700/70">{footer(payload)}</div>}
    </div>
  );
};

export const ChartKpiItem: React.FC<{ label: string; value: string; valueClass?: string }> = ({
  label,
  value,
  valueClass = 'text-slate-900',
}) => (
  <div className="flex-1 min-w-0 px-3 first:pl-0 last:pr-0">
    <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 truncate">{label}</div>
    <div className={`text-[13px] font-bold tabular-nums truncate leading-tight mt-1 ${valueClass}`}>{value}</div>
  </div>
);

export interface DonutSliceItem {
  name: string;
  value: number;
  color: string;
}

export const InteractiveDonutPanel: React.FC<{
  data: DonutSliceItem[];
  totalLabel: string;
  totalDisplay: string;
  valueFormatter: (value: number, total: number) => string;
  emptyIcon: string;
  emptyTitle: string;
  emptySubtitle: string;
  emptyActionLabel?: string;
  onEmptyAction?: () => void;
}> = ({
  data,
  totalLabel,
  totalDisplay,
  valueFormatter,
  emptyIcon,
  emptyTitle,
  emptySubtitle,
  emptyActionLabel,
  onEmptyAction,
}) => {
  const [activeIdx, setActiveIdx] = useState<number | null>(null);
  const total = useMemo(() => data.reduce((s, d) => s + Number(d.value || 0), 0), [data]);

  if (data.length === 0 || total <= 0) {
    return (
      <ChartEmptyState
        variant="donut"
        icon={emptyIcon}
        title={emptyTitle}
        subtitle={emptySubtitle}
        actionLabel={emptyActionLabel}
        onAction={onEmptyAction}
      />
    );
  }

  const activeItem = activeIdx !== null ? data[activeIdx] : null;
  const activePct = activeItem && total > 0 ? Math.round((activeItem.value / total) * 100) : 0;

  return (
    <div className="h-full w-full flex flex-col sm:flex-row items-center gap-3">
      <div className="relative w-full sm:w-[48%] h-[165px] sm:h-full shrink-0 flex items-center justify-center">
        <div className="pointer-events-none absolute w-[112px] h-[112px] rounded-full border border-slate-100 shadow-inner bg-slate-50/40" />
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-3">
          <span
            className="text-[11px] font-bold uppercase tracking-wider truncate max-w-[92px]"
            style={{ color: activeItem ? activeItem.color : '#94a3b8' }}
          >
            {activeItem ? activeItem.name : totalLabel}
          </span>
          <span className="text-sm font-extrabold text-slate-900 tabular-nums leading-tight mt-0.5 truncate max-w-[100px]">
            {activeItem ? valueFormatter(activeItem.value, total).split(' (')[0] : totalDisplay}
          </span>
          {activeItem && (
            <span
              className="mt-0.5 rounded-full px-1.5 py-[1px] text-[11px] font-bold text-white tabular-nums"
              style={{ backgroundColor: activeItem.color }}
            >
              {activePct}%
            </span>
          )}
        </div>
        <ResponsiveContainer width="100%" height="100%" debounce={100}>
          <PieChart>
            <Pie
              data={data}
              cx="50%"
              cy="50%"
              innerRadius="62%"
              outerRadius="88%"
              paddingAngle={3}
              cornerRadius={7}
              dataKey="value"
              stroke="none"
              onMouseEnter={(_, idx) => setActiveIdx(idx)}
              onMouseLeave={() => setActiveIdx(null)}
            >
              {data.map((entry, idx) => (
                <Cell
                  key={idx}
                  fill={entry.color}
                  fillOpacity={activeIdx === null || activeIdx === idx ? 1 : 0.32}
                  style={{
                    cursor: 'pointer',
                    transition: 'fill-opacity 180ms ease, transform 180ms ease',
                  }}
                />
              ))}
            </Pie>
            <Tooltip
              content={
                <ModernChartTooltip
                  valueFormatter={(val) => valueFormatter(val, total)}
                />
              }
            />
          </PieChart>
        </ResponsiveContainer>
      </div>

      <div className="flex-1 w-full min-w-0 max-h-full overflow-y-auto pr-1 space-y-2">
        {data.map((item, idx) => {
          const pct = total > 0 ? Math.round((item.value / total) * 100) : 0;
          const isActive = activeIdx === idx;
          return (
            <button
              type="button"
              key={`${item.name}-${idx}`}
              aria-label={`${item.name}: ${valueFormatter(item.value, total)}`}
              aria-pressed={isActive}
              onFocus={() => setActiveIdx(idx)}
              onBlur={() => setActiveIdx(null)}
              onMouseEnter={() => setActiveIdx(idx)}
              onMouseLeave={() => setActiveIdx(null)}
              className={`w-full text-left rounded-lg px-2.5 py-2 transition-all cursor-pointer border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-1 ${
                isActive
                  ? 'bg-slate-50 border-slate-200 shadow-2xs'
                  : 'bg-transparent border-transparent hover:bg-slate-50/70'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span
                    className="w-2 h-2 rounded-full shrink-0 transition-transform"
                    style={{
                      backgroundColor: item.color,
                      transform: isActive ? 'scale(1.25)' : 'scale(1)',
                      boxShadow: isActive ? `0 0 8px ${item.color}` : undefined,
                    }}
                  />
                  <span className="font-semibold text-slate-700 truncate">{item.name}</span>
                </div>
                <span className="font-extrabold text-slate-900 tabular-nums shrink-0">{pct}%</span>
              </div>
              <div className="mt-1 flex items-center gap-2">
                <div className="flex-1 h-1.5 rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${Math.max(pct, item.value > 0 ? 4 : 0)}%`,
                      backgroundColor: item.color,
                    }}
                  />
                </div>
                <span className="text-[11px] font-medium text-slate-500 tabular-nums shrink-0">
                  {valueFormatter(item.value, total).split(' (')[0]}
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
};

export interface ChartBoxProps {
  title: string;
  subtitle?: string;
  icon?: string;
  accent?: string;
  badge?: React.ReactNode;
  actionText?: string;
  onAction?: () => void;
  summaryStrip?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}

export const ChartBox: React.FC<ChartBoxProps> = React.memo(
  ({ title, subtitle, icon = 'monitoring', accent = '#3b82f6', badge, actionText, onAction, summaryStrip, className = '', children }) => (
    <div
      className={`group relative flex flex-col bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_8px_20px_-14px_rgba(15,23,42,0.12)] hover:shadow-[0_6px_18px_-10px_rgba(15,23,42,0.12),0_16px_32px_-16px_rgba(15,23,42,0.16)] hover:border-slate-300/90 transition-all duration-200 h-[360px] min-w-0 w-full max-w-full overflow-hidden ${className}`}
    >
      <div
        className="h-[2.5px] w-full shrink-0"
        style={{ backgroundColor: accent }}
      />
      <div className="bg-slate-100/80 border-b border-slate-200 px-4 py-3 flex items-center justify-between gap-3 min-w-0 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0 border"
            style={{
              backgroundColor: `${accent}12`,
              borderColor: `${accent}28`,
              color: accent,
            }}
          >
            <span className="material-symbols-outlined text-[18px]">{icon}</span>
          </div>
          <div className="min-w-0">
            <div className="text-sm font-bold text-slate-900 truncate" title={title}>
              {title}
            </div>
            {subtitle && (
              <div className="text-xs font-medium text-slate-500 truncate leading-tight mt-0.5">
                {subtitle}
              </div>
            )}
          </div>
        </div>
        {(badge || (onAction && actionText)) && (
          <div className="flex items-center gap-2 shrink-0">
            {badge}
            {onAction && actionText && (
              <button
                type="button"
                onClick={onAction}
                className="inline-flex items-center gap-0.5 text-xs font-semibold text-primary hover:text-blue-700 hover:underline cursor-pointer"
              >
                <span>{actionText}</span>
                <span className="material-symbols-outlined text-[13px]">chevron_right</span>
              </button>
            )}
          </div>
        )}
      </div>
      {summaryStrip && (
        <div className="bg-slate-50/65 border-b border-slate-100 px-4 py-2.5 flex items-center divide-x divide-slate-200/75 shrink-0">
          {summaryStrip}
        </div>
      )}
      <div className="flex-1 w-full min-h-0 min-w-0 max-w-full relative px-4 pt-3 pb-3 overflow-hidden">
        {children}
      </div>
    </div>
  )
);
