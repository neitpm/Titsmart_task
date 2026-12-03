import React, { useMemo } from 'react';
import { useRealtimeStore } from '../../services/realtimeStore';
import { formatCurrency } from '../documents/documentConstants';
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip } from 'recharts';

interface ProjectCostOverviewTabProps {
  selectedProjectCode: string;
  onNavigateTab: (tabKey: string) => void;
}

export const ProjectCostOverviewTab: React.FC<ProjectCostOverviewTabProps> = ({
  selectedProjectCode,
  onNavigateTab
}) => {
  const projects = useRealtimeStore((s) => s.projects);
  const materialPlans = useRealtimeStore((s) => s.materialPlans);
  const expenses = useRealtimeStore((s) => s.expenses);
  const laborPayrolls = useRealtimeStore((s) => s.laborPayrolls);

  const currentProject = useMemo(() => {
    return projects.find(p => p.code === selectedProjectCode || p.id === selectedProjectCode);
  }, [projects, selectedProjectCode]);

  const currentMaterialPlans = useMemo(() => {
    return materialPlans.filter(p => p.projectCode === selectedProjectCode);
  }, [materialPlans, selectedProjectCode]);

  const currentExpenses = useMemo(() => {
    return expenses.filter(e => e.projectCode === selectedProjectCode || (e as any).project_code === selectedProjectCode);
  }, [expenses, selectedProjectCode]);

  const currentLabor = useMemo(() => {
    return laborPayrolls.filter(l => l.projectCode === selectedProjectCode || (l as any).project_code === selectedProjectCode);
  }, [laborPayrolls, selectedProjectCode]);

  // Calculations
  const totalMaterialCost = useMemo(() => {
    return currentMaterialPlans.reduce((sum, p) => sum + (p.contractValue || p.beforeTaxAmount || 0), 0);
  }, [currentMaterialPlans]);

  const totalExpenseCost = useMemo(() => {
    return currentExpenses.reduce((sum, e) => sum + (Number(e.totalAmount) || 0), 0);
  }, [currentExpenses]);

  const totalLaborCost = useMemo(() => {
    return currentLabor.reduce((sum, l) => sum + (Number(l.totalNetPay) || Number((l as any).net_pay) || 0), 0);
  }, [currentLabor]);

  const totalActualCost = totalMaterialCost + totalExpenseCost + totalLaborCost;

  // Material progress
  const totalMaterials = currentMaterialPlans.length;
  const completedMaterials = currentMaterialPlans.filter(p => {
    const st = (p.progressStatus || '').toLowerCase();
    const ord = (p.orderedStatus || '').toLowerCase();
    return st.includes('hoàn thành') || ord.includes('đã có hàng') || ord.includes('nhận đủ');
  }).length;

  // CO / CQ / PCCC warning counts
  const missingCO = currentMaterialPlans.filter(p => p.coStatus === 'Thiếu' || p.coStatus === 'Chưa có' || !p.coStatus).length;
  const missingCQ = currentMaterialPlans.filter(p => p.cqStatus === 'Thiếu' || p.cqStatus === 'Chưa có' || !p.cqStatus).length;
  const missingPCCC = currentMaterialPlans.filter(p => p.pcccStatus === 'Thiếu' || p.pcccStatus === 'Chưa có' || !p.pcccStatus).length;

  // Chart data
  const chartData = [
    { name: 'Mua sắm vật tư', value: totalMaterialCost || 1, color: '#2563EB' },
    { name: 'Chi phí công trình', value: totalExpenseCost || 1, color: '#F59E0B' },
    { name: 'Chi phí nhân công', value: totalLaborCost || 1, color: '#10B981' },
  ];

  return (
    <div className="p-3 space-y-4 overflow-y-auto bg-slate-50 flex-1 pb-16 custom-scrollbar">

      {/* ROW 1: KPI CARDS (2x2 Grid) */}
      <div className="grid grid-cols-2 gap-2.5">
        {/* Card 1: Tổng chi phí */}
        <div
          onClick={() => onNavigateTab('EXPENSE')}
          className="bg-white border border-slate-200 rounded-2xl p-3.5 shadow-2xs flex flex-col justify-between h-[110px] cursor-pointer active:scale-98 transition-all"
        >
          <div className="flex items-center justify-between">
            <div className="w-8 h-8 rounded-full bg-blue-50 text-primary flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined text-lg">account_balance_wallet</span>
            </div>
            <span className="text-[10px] font-bold text-slate-400">Thực tế</span>
          </div>
          <div>
            <div className="text-base font-extrabold text-slate-900 truncate" title={formatCurrency(totalActualCost)}>
              {formatCurrency(totalActualCost)}
            </div>
            <div className="text-[10.5px] font-medium text-slate-500 mt-0.5 truncate">Tổng chi phí thực tế</div>
          </div>
        </div>

        {/* Card 2: HĐ Mua sắm */}
        <div
          onClick={() => onNavigateTab('TECH')}
          className="bg-white border border-slate-200 rounded-2xl p-3.5 shadow-2xs flex flex-col justify-between h-[110px] cursor-pointer active:scale-98 transition-all"
        >
          <div className="flex items-center justify-between">
            <div className="w-8 h-8 rounded-full bg-purple-50 text-purple-700 flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined text-lg">shopping_cart</span>
            </div>
            <span className="text-[10px] font-bold text-purple-600">Vật tư</span>
          </div>
          <div>
            <div className="text-base font-extrabold text-slate-900 truncate" title={formatCurrency(totalMaterialCost)}>
              {formatCurrency(totalMaterialCost)}
            </div>
            <div className="text-[10.5px] font-medium text-slate-500 mt-0.5 truncate">HĐ Mua sắm vật tư</div>
          </div>
        </div>

        {/* Card 3: Lương & Chi phí khác */}
        <div
          onClick={() => onNavigateTab('EXPENSE')}
          className="bg-white border border-slate-200 rounded-2xl p-3.5 shadow-2xs flex flex-col justify-between h-[110px] cursor-pointer active:scale-98 transition-all"
        >
          <div className="flex items-center justify-between">
            <div className="w-8 h-8 rounded-full bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined text-lg">receipt_long</span>
            </div>
            <span className="text-[10px] font-bold text-amber-600">Sổ CP</span>
          </div>
          <div>
            <div className="text-base font-extrabold text-slate-900 truncate" title={formatCurrency(totalExpenseCost + totalLaborCost)}>
              {formatCurrency(totalExpenseCost + totalLaborCost)}
            </div>
            <div className="text-[10.5px] font-medium text-slate-500 mt-0.5 truncate">Lương & Chi phí khác</div>
          </div>
        </div>

        {/* Card 4: Tiến độ vật tư */}
        <div
          onClick={() => onNavigateTab('TECH')}
          className="bg-white border border-slate-200 rounded-2xl p-3.5 shadow-2xs flex flex-col justify-between h-[110px] cursor-pointer active:scale-98 transition-all"
        >
          <div className="flex items-center justify-between">
            <div className="w-8 h-8 rounded-full bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined text-lg">inventory_2</span>
            </div>
            <span className="text-[10px] font-bold text-emerald-600">Tiến độ</span>
          </div>
          <div>
            <div className="text-base font-extrabold text-slate-900 truncate">
              {completedMaterials} / {totalMaterials}
            </div>
            <div className="text-[10.5px] font-medium text-slate-500 mt-0.5 truncate">Hạng mục đã có hàng</div>
          </div>
        </div>
      </div>

      {/* ROW 2: BIỂU ĐỒ TRÒN (Donut Chart) */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-2xs space-y-3">
        <div className="flex items-center justify-between border-b border-slate-100 pb-2">
          <h3 className="text-xs font-extrabold text-slate-900 uppercase tracking-wider">Cơ cấu chi phí dự án</h3>
          <span className="text-[11px] font-mono font-bold text-primary">{formatCurrency(totalActualCost)}</span>
        </div>

        <div className="h-44 w-full relative flex items-center justify-center">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={chartData}
                innerRadius={50}
                outerRadius={75}
                paddingAngle={4}
                dataKey="value"
              >
                {chartData.map((entry, index) => (
                  <Cell key={`cell-${index}`} fill={entry.color} />
                ))}
              </Pie>
              <Tooltip formatter={(value: any) => formatCurrency(Number(value))} />
            </PieChart>
          </ResponsiveContainer>
          <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
            <span className="text-[10px] font-bold text-slate-400 uppercase">Tổng chi</span>
            <span className="text-xs font-black text-slate-900">{formatCurrency(totalActualCost)}</span>
          </div>
        </div>

        {/* Legend */}
        <div className="grid grid-cols-3 gap-1 pt-1 text-[10.5px] font-semibold text-slate-600 border-t border-slate-100">
          <div className="flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-full bg-[#2563EB] shrink-0" />
            <span className="truncate">Mua sắm</span>
          </div>
          <div className="flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-full bg-[#F59E0B] shrink-0" />
            <span className="truncate">Chi phí</span>
          </div>
          <div className="flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-full bg-[#10B981] shrink-0" />
            <span className="truncate">Lương</span>
          </div>
        </div>
      </div>

      {/* ROW 3: HỒ SƠ CHỨNG TỪ CẢNH BÁO */}
      <div className="bg-white border border-slate-200 rounded-2xl p-3.5 shadow-2xs space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-extrabold text-slate-900 uppercase tracking-wider">Chứng từ kỹ thuật & CO/CQ</h3>
          <button onClick={() => onNavigateTab('DOCS')} className="text-xs font-bold text-primary hover:underline cursor-pointer">
            Chi tiết →
          </button>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <div
            onClick={() => onNavigateTab('DOCS')}
            className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-center cursor-pointer active:scale-95 transition-all"
          >
            <span className="text-[10px] font-bold text-rose-700 block uppercase">Thiếu CO</span>
            <span className="text-lg font-black text-rose-700 font-mono">{missingCO}</span>
          </div>
          <div
            onClick={() => onNavigateTab('DOCS')}
            className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-center cursor-pointer active:scale-95 transition-all"
          >
            <span className="text-[10px] font-bold text-amber-700 block uppercase">Thiếu CQ</span>
            <span className="text-lg font-black text-amber-700 font-mono">{missingCQ}</span>
          </div>
          <div
            onClick={() => onNavigateTab('DOCS')}
            className="p-2.5 rounded-xl bg-blue-50 border border-blue-200 text-center cursor-pointer active:scale-95 transition-all"
          >
            <span className="text-[10px] font-bold text-primary block uppercase">Thiếu PCCC</span>
            <span className="text-lg font-black text-primary font-mono">{missingPCCC}</span>
          </div>
        </div>
      </div>

      {/* ROW 4: BẢNG TỔNG HỢP (Mini Table Horizontal Scroll) */}
      <div className="bg-white border border-slate-200 rounded-2xl p-3.5 shadow-2xs space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-extrabold text-slate-900 uppercase tracking-wider">Bảng tổng hợp chi phí</h3>
        </div>

        <div className="overflow-x-auto custom-scrollbar border border-slate-200 rounded-xl">
          <table className="w-full text-left border-collapse text-xs min-w-[340px]">
            <thead className="bg-slate-50 text-slate-700 font-bold border-b border-slate-200 text-[10.5px] uppercase">
              <tr>
                <th className="p-2 border-r border-slate-200">Hạng mục</th>
                <th className="p-2 text-right border-r border-slate-200">Kế hoạch</th>
                <th className="p-2 text-right border-r border-slate-200">Thực tế</th>
                <th className="p-2 text-right">Chênh lệch</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-mono text-[11px]">
              <tr>
                <td className="p-2 font-sans font-semibold text-slate-800">Mua sắm vật tư</td>
                <td className="p-2 text-right text-slate-600">{formatCurrency(currentProject?.contractValue || 0)}</td>
                <td className="p-2 text-right font-bold text-slate-900">{formatCurrency(totalMaterialCost)}</td>
                <td className="p-2 text-right text-emerald-700 font-bold">{formatCurrency((currentProject?.contractValue || 0) - totalMaterialCost)}</td>
              </tr>
              <tr>
                <td className="p-2 font-sans font-semibold text-slate-800">Chi phí công trình</td>
                <td className="p-2 text-right text-slate-600">—</td>
                <td className="p-2 text-right font-bold text-slate-900">{formatCurrency(totalExpenseCost)}</td>
                <td className="p-2 text-right text-rose-600 font-bold">-{formatCurrency(totalExpenseCost)}</td>
              </tr>
              <tr>
                <td className="p-2 font-sans font-semibold text-slate-800">Chi phí nhân công</td>
                <td className="p-2 text-right text-slate-600">—</td>
                <td className="p-2 text-right font-bold text-slate-900">{formatCurrency(totalLaborCost)}</td>
                <td className="p-2 text-right text-rose-600 font-bold">-{formatCurrency(totalLaborCost)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

    </div>
  );
};
