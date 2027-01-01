import React from 'react';
import { ResponsiveContainer, BarChart, Bar, LineChart, Line, LabelList, Cell, CartesianGrid, XAxis, YAxis, Tooltip } from 'recharts';

export interface AltRow {
  label: string;
  value: number;
  color: string;
  display?: string;
}

const fmt = (r: AltRow) => r.display ?? r.value.toLocaleString('vi-VN');

export const BarsView: React.FC<{ rows: AltRow[]; max?: number }> = ({ rows, max }) => {
  const data = rows.length > 0 ? rows : [{ label: '—', value: 0, color: '#94A3B8' }];
  const top = max ?? Math.max(1, ...data.map(r => Math.abs(r.value)));
  return (
    <table className="w-full text-xs tabular-nums">
      <tbody className="divide-y divide-slate-200">
        {data.map((r, i) => (
          <tr key={`${r.label}-${i}`} className="hover:bg-slate-50">
            <td className="px-2.5 py-1.5 text-slate-700 font-medium break-words">{r.label}</td>
            <td className="px-1 w-28">
              <div className="w-full h-1.5 bg-slate-100">
                <div className="h-full" style={{ width: `${Math.min(100, Math.round((Math.abs(r.value) / top) * 100))}%`, background: r.color }} />
              </div>
            </td>
            <td className="px-2.5 text-right font-semibold text-slate-800 whitespace-nowrap">{fmt(r)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
};

export const ColumnsView: React.FC<{ rows: AltRow[]; kind?: 'bar' | 'line' }> = ({ rows, kind = 'bar' }) => {
  const data = (rows.length > 0 ? rows : [{ label: '—', value: 0, color: '#94A3B8' }]).map(r => ({ ...r, name: r.label }));
  const axis = { fontSize: 10, fill: '#64748B' };
  const common = { data, margin: { top: 16, right: 8, left: 0, bottom: 0 } };
  const label = (
    <LabelList dataKey="value" position="top" fontSize={10} fill="#334155" formatter={(v: number) => (v ? String(data.find(d => d.value === v)?.display ?? v.toLocaleString('vi-VN')) : '')} />
  );
  return (
    <div className="h-full min-h-[230px] px-2 pt-3">
      <ResponsiveContainer width="100%" height="100%">
        {kind === 'line' ? (
          <LineChart {...common}>
            <CartesianGrid vertical={false} stroke="#F1F5F9" />
            <XAxis dataKey="name" tick={axis} axisLine={{ stroke: '#E2E8F0' }} tickLine={false} interval={0} />
            <YAxis tick={axis} axisLine={false} tickLine={false} width={44} allowDecimals={false} domain={[0, (m: number) => (m > 0 ? m : 1)]} />
            <Tooltip wrapperStyle={{ fontSize: '11px' }} />
            <Line type="linear" dataKey="value" stroke="#002060" strokeWidth={2} dot={{ r: 3, fill: '#002060' }} isAnimationActive={false}>{label}</Line>
          </LineChart>
        ) : (
          <BarChart {...common}>
            <CartesianGrid vertical={false} stroke="#F1F5F9" />
            <XAxis dataKey="name" tick={axis} axisLine={{ stroke: '#E2E8F0' }} tickLine={false} interval={0} />
            <YAxis tick={axis} axisLine={false} tickLine={false} width={44} allowDecimals={false} domain={[0, (m: number) => (m > 0 ? m : 1)]} />
            <Tooltip wrapperStyle={{ fontSize: '11px' }} />
            <Bar dataKey="value" maxBarSize={28} isAnimationActive={false}>
              {data.map((d, i) => <Cell key={i} fill={d.color} />)}
              {label}
            </Bar>
          </BarChart>
        )}
      </ResponsiveContainer>
    </div>
  );
};
