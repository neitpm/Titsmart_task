import React, { useMemo, useState } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Cell,
} from 'recharts';
import { ProjectExpense } from '../../types';
import { COMPANY_PAYMENT_THRESHOLD, FundRequest } from '../../services/fundRequestService';
import { useUIStore } from '../../services/uiStore';

interface OfficeCostsOverviewChartsProps {
  expenses: ProjectExpense[];
  fundRequests: FundRequest[];
}

type RangeKey = 'month' | 'quarter' | 'year' | 'all';

const OPS_CATEGORY_COLORS = ['#932616', '#2D4A6E', '#059669', '#D97706', '#4F46E5', '#52525B'];
const CLASSIC_CATEGORY_COLORS = ['#002060', '#2563EB', '#059669', '#D97706', '#4F46E5', '#64748B'];

export const OfficeCostsOverviewCharts: React.FC<OfficeCostsOverviewChartsProps> = ({
  expenses,
  fundRequests,
}) => {
  const isOpsErp = useUIStore((s) => s.appThemeMode) === 'ops_erp';
  const categoryColors = isOpsErp ? OPS_CATEGORY_COLORS : CLASSIC_CATEGORY_COLORS;
  const incomeColor = isOpsErp ? '#2D4A6E' : '#2563EB';
  const expenseColor = isOpsErp ? '#932616' : '#002060';
  const cardBorderCls = isOpsErp ? 'border-[#E4E4E7]' : 'border-slate-200';
  const ctrlBorderCls = isOpsErp ? 'border-[#D4D4D8]' : 'border-slate-300';
  const subtleBgCls = isOpsErp ? 'bg-[#F9FAFB]' : 'bg-slate-50';
  const [range, setRange] = useState<RangeKey>('year');

  const filteredExpenses = useMemo(() => {
    const now = new Date();
    const curYear = now.getFullYear();
    const curMonth = now.getMonth();
    const curQuarterStartMonth = Math.floor(curMonth / 3) * 3;

    return (expenses || []).filter((e) => {
      if (range === 'all') return true;
      if (!e.date) return false;
      const dt = new Date(e.date);
      if (isNaN(dt.getTime())) return false;
      if (range === 'month') {
        return dt.getFullYear() === curYear && dt.getMonth() === curMonth;
      }
      if (range === 'quarter') {
        return (
          dt.getFullYear() === curYear &&
          dt.getMonth() >= curQuarterStartMonth &&
          dt.getMonth() < curQuarterStartMonth + 3
        );
      }
      return dt.getFullYear() === curYear;
    });
  }, [expenses, range]);

  const monthlySeries = useMemo(() => {
    const map = new Map<string, { key: string; label: string; income: number; expense: number }>();
    for (const e of filteredExpenses) {
      if (!e.date) continue;
      const dt = new Date(e.date);
      if (isNaN(dt.getTime())) continue;
      const y = dt.getFullYear();
      const m = dt.getMonth() + 1;
      const key = `${y}-${String(m).padStart(2, '0')}`;
      const label = `${String(m).padStart(2, '0')}/${String(y).slice(2)}`;
      const cur = map.get(key) || { key, label, income: 0, expense: 0 };
      cur.income += Number(e.incomeAmount || 0);
      cur.expense += Number(e.totalAmount || 0);
      map.set(key, cur);
    }
    return Array.from(map.values())
      .sort((a, b) => a.key.localeCompare(b.key))
      .slice(-12);
  }, [filteredExpenses]);

  const categoryBreakdown = useMemo(() => {
    const map = new Map<string, number>();
    let totalSpent = 0;
    for (const e of filteredExpenses) {
      const amt = Number(e.totalAmount || 0);
      if (amt <= 0) continue;
      const cat = String(e.content || 'Chi phí khác').trim() || 'Chi phí khác';
      map.set(cat, (map.get(cat) || 0) + amt);
      totalSpent += amt;
    }
    return Array.from(map.entries())
      .map(([name, amount], idx) => ({
        name,
        amount,
        percent: totalSpent > 0 ? Math.round((amount / totalSpent) * 100) : 0,
        color: categoryColors[idx % categoryColors.length],
      }))
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 6);
  }, [filteredExpenses, categoryColors]);

  const requestStats = useMemo(() => {
    let selfPaidCount = 0;
    let selfPaidAmount = 0;
    let over5mCount = 0;
    let over5mAmount = 0;
    let completedCount = 0;
    let pendingCount = 0;

    for (const fr of fundRequests || []) {
      if (fr.status === 'REJECTED') continue;
      const amt = Number(fr.amount || 0);
      if (fr.paymentFlowType === 'SELF_PAID') {
        selfPaidCount += 1;
        selfPaidAmount += amt;
      } else if (amt >= COMPANY_PAYMENT_THRESHOLD || fr.paymentFlowType === 'ACCOUNTANT_TRANSFER') {
        over5mCount += 1;
        over5mAmount += amt;
      }
      if (fr.status === 'COMPLETED') completedCount += 1;
      else pendingCount += 1;
    }
    return {
      selfPaidCount,
      selfPaidAmount,
      over5mCount,
      over5mAmount,
      completedCount,
      pendingCount,
    };
  }, [fundRequests]);

  return (
    <div className="space-y-2.5 min-w-0 max-w-full overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
        <div className="min-w-0 max-w-full">
          <h3 className="text-xs font-extrabold text-slate-900 uppercase tracking-wide flex items-center gap-1.5">
            <span className={`material-symbols-outlined text-[16px] ${isOpsErp ? 'text-[#932616]' : 'text-[#002060]'} shrink-0`}>bar_chart</span>
            <span className="truncate">Biểu đồ Chi phí &amp; Luồng Thanh toán</span>
          </h3>
          <p className="text-[11px] text-slate-500">
            Theo dõi xu hướng quỹ nhận vs thực chi và cơ cấu danh mục chi công ty
          </p>
        </div>

        <div className={`inline-flex items-center bg-white border ${ctrlBorderCls} p-0.5 text-[11px] font-semibold max-w-full overflow-x-auto no-scrollbar`}>
          {(
            [
              { key: 'month', label: 'Tháng này' },
              { key: 'quarter', label: 'Quý này' },
              { key: 'year', label: 'Năm nay' },
              { key: 'all', label: 'Tất cả' },
            ] as { key: RangeKey; label: string }[]
          ).map((opt) => (
            <button
              key={opt.key}
              type="button"
              onClick={() => setRange(opt.key)}
              className={`px-2.5 py-1 transition-colors cursor-pointer ${
                range === opt.key
                  ? isOpsErp
                    ? 'bg-[#932616] text-white font-bold'
                    : 'bg-[#002060] text-white font-bold'
                  : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5 min-w-0">
        {/* Biểu đồ 1: Quỹ nhận vs Thực chi theo tháng */}
        <div className={`lg:col-span-7 bg-white border ${cardBorderCls} p-2.5 sm:p-3 min-w-0 overflow-hidden`}>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2 min-w-0">
            <span className="text-xs font-bold text-slate-800">Quỹ nhận &amp; Thực chi theo tháng</span>
            <div className="flex items-center gap-3 text-[11px] text-slate-600 shrink-0">
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 inline-block" style={{ backgroundColor: incomeColor }} /> Quỹ nhận
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 inline-block" style={{ backgroundColor: expenseColor }} /> Thực chi
              </span>
            </div>
          </div>
          {monthlySeries.length === 0 ? (
            <div className="h-[220px] flex items-center justify-center text-xs text-slate-500">
              Chưa có dữ liệu thu/chi trong kỳ lọc này.
            </div>
          ) : (
            <div className="h-[220px] w-full min-w-0">
              <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                <BarChart data={monthlySeries} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E4E4E7" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#52525B' }} axisLine={{ stroke: '#D4D4D8' }} />
                  <YAxis
                    tick={{ fontSize: 10, fill: '#52525B' }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v) =>
                      v >= 1_000_000 ? `${(v / 1_000_000).toFixed(1)}tr` : v >= 1000 ? `${Math.round(v / 1000)}k` : String(v)
                    }
                  />
                  <Tooltip
                    formatter={(val: any, name: string) => [
                      `${Number(val || 0).toLocaleString('vi-VN')} đ`,
                      name === 'income' ? 'Quỹ nhận' : 'Thực chi',
                    ]}
                    contentStyle={{
                      fontSize: '11px',
                      borderRadius: '2px',
                      border: '1px solid #D4D4D8',
                    }}
                  />
                  <Bar dataKey="income" name="income" fill={incomeColor} maxBarSize={26} />
                  <Bar dataKey="expense" name="expense" fill={expenseColor} maxBarSize={26} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Biểu đồ 2: Cơ cấu theo danh mục + Thống kê luồng phiếu */}
        <div className={`lg:col-span-5 bg-white border ${cardBorderCls} p-2.5 sm:p-3 flex flex-col justify-between gap-2.5 min-w-0 overflow-hidden`}>
          <div className="min-w-0">
            <div className="flex items-center justify-between mb-2 gap-2">
              <span className="text-xs font-bold text-slate-800 truncate">Tỷ trọng theo Loại chi phí</span>
              <span className="text-[11px] font-sans tabular-nums text-slate-500 shrink-0">Top {categoryBreakdown.length}</span>
            </div>
            {categoryBreakdown.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500">Chưa có khoản chi nào trong kỳ.</div>
            ) : (
              <div className="space-y-2 min-w-0">
                {categoryBreakdown.map((item) => (
                  <div key={item.name} className="space-y-1 min-w-0">
                    <div className="flex items-center justify-between text-[11px] gap-2 min-w-0">
                      <span className="font-semibold text-slate-800 truncate min-w-0 flex-1">{item.name}</span>
                      <span className="font-sans font-bold text-slate-900 tabular-nums shrink-0">
                        {item.amount.toLocaleString('vi-VN')} đ ({item.percent}%)
                      </span>
                    </div>
                    <div className="w-full h-1.5 bg-[#F4F4F5] overflow-hidden">
                      <div
                        className="h-full"
                        style={{ width: `${Math.max(4, item.percent)}%`, backgroundColor: item.color }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className={`pt-2.5 border-t ${cardBorderCls} grid grid-cols-2 gap-2 text-[11px] min-w-0`}>
            <div className={`p-2 ${subtleBgCls} border ${cardBorderCls} min-w-0 overflow-hidden`}>
              <div className="text-slate-500 font-medium truncate">Phiếu Tự chi (&lt; 5tr)</div>
              <div className="mt-0.5 font-sans font-bold text-slate-900 tabular-nums break-words">
                {requestStats.selfPaidCount} phiếu · {requestStats.selfPaidAmount.toLocaleString('vi-VN')} đ
              </div>
            </div>
            <div className={`p-2 ${subtleBgCls} border ${cardBorderCls} min-w-0 overflow-hidden`}>
              <div className="text-slate-500 font-medium truncate">Kế toán &amp; UNC (&ge; 5tr)</div>
              <div className={`mt-0.5 font-sans font-bold ${isOpsErp ? 'text-[#932616]' : 'text-[#002060]'} tabular-nums break-words`}>
                {requestStats.over5mCount} phiếu · {requestStats.over5mAmount.toLocaleString('vi-VN')} đ
              </div>
            </div>
          </div>
        </div>
      </div>

      {categoryBreakdown.length > 0 && (
        <div className={`hidden md:block bg-white border ${cardBorderCls} p-3`}>
          <div className="text-xs font-bold text-slate-800 mb-2">So sánh Chi phí theo Nhóm nội dung</div>
          <div className="h-[150px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={categoryBreakdown}
                layout="vertical"
                margin={{ top: 0, right: 24, left: 10, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#E4E4E7" horizontal={false} />
                <XAxis
                  type="number"
                  tick={{ fontSize: 10, fill: '#52525B' }}
                  tickFormatter={(v) => (v >= 1_000_000 ? `${(v / 1_000_000).toFixed(1)}tr` : String(v))}
                />
                <YAxis
                  dataKey="name"
                  type="category"
                  width={150}
                  tick={{ fontSize: 11, fill: '#18181B' }}
                />
                <Tooltip
                  formatter={(val: any) => [`${Number(val || 0).toLocaleString('vi-VN')} đ`, 'Đã chi']}
                  contentStyle={{ fontSize: '11px', borderRadius: '2px', border: '1px solid #D4D4D8' }}
                />
                <Bar dataKey="amount" maxBarSize={18}>
                  {categoryBreakdown.map((entry) => (
                    <Cell key={entry.name} fill={entry.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
    </div>
  );
};
