import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ProjectExpense, Project } from '../../types';
import { useTableDisplay, TablePaginationFooter } from '../common/TablePagination';
import { RowActionMenu } from '../common/RowActionMenu';

interface PersonnelCostSummaryProps {
  expenses: ProjectExpense[];
  projects: Project[];
  selectedProjectCodes?: string[];
  hideOuterHeader?: boolean;
}

const money = (val: number) => val.toLocaleString('vi-VN');

const formatCompactMoney = (val: number) => {
  if (val === 0) return '0';
  const abs = Math.abs(val);
  const sign = val < 0 ? '-' : '';
  if (abs >= 1_000_000_000) {
    const formatted = (abs / 1_000_000_000).toFixed(1).replace(/\.0$/, '');
    return `${sign}${formatted} tỷ`;
  }
  if (abs >= 1_000_000) {
    const formatted = (abs / 1_000_000).toFixed(1).replace(/\.0$/, '');
    return `${sign}${formatted} tr`;
  }
  if (abs >= 1_000) {
    const formatted = Math.round(abs / 1_000);
    return `${sign}${formatted}k`;
  }
  return `${sign}${abs}`;
};

export const PersonnelCostSummaryCard: React.FC<PersonnelCostSummaryProps> = ({
  expenses,
  projects,
  selectedProjectCodes,
  hideOuterHeader = false,
}) => {
  const navigate = useNavigate();
  const [searchName, setSearchName] = useState('');
  const [filterStatus, setFilterStatus] = useState<'all' | 'remaining' | 'over' | 'zero'>('all');
  const [selectedSpenderDetail, setSelectedSpenderDetail] = useState<string | null>(null);
  const [expandedSpender, setExpandedSpender] = useState<string | null>(null);
  const [isCollapsed, setIsCollapsed] = useState(false);

  // Tính toán dữ liệu theo từng nhân sự
  const summaryData = useMemo(() => {
    const bySpender: Record<string, {
      name: string;
      totalFund: number;
      totalSpent: number;
      balance: number;
      count: number;
      projects: Set<string>;
      projectDetails: Record<string, { fund: number; spent: number; lastCreator?: string }>;
    }> = {};

    let grandFund = 0;
    let grandSpent = 0;

    expenses.forEach((exp) => {
      const pCode = (exp.projectCode || (exp as any).project_code || '').trim();
      // Nếu có lọc dự án thì chỉ tính các dự án được chọn
      if (selectedProjectCodes && selectedProjectCodes.length > 0) {
        if (!pCode || !selectedProjectCodes.includes(pCode)) return;
      }

      const name = (exp.spenderName || '').trim() || 'DỰ ÁN';
      if (!bySpender[name]) {
        bySpender[name] = {
          name,
          totalFund: 0,
          totalSpent: 0,
          balance: 0,
          count: 0,
          projects: new Set(),
          projectDetails: {}
        };
      }

      const isFundRow = (exp.content || '').trim().toLowerCase() === 'quỹ';
      const spent = isFundRow ? 0 : Number(exp.totalAmount || 0);
      const fund = Number(exp.incomeAmount || 0);
      const isTransfer = spent > 0 && fund === 0 && ((exp.content || '').toLowerCase().includes('chuyển quỹ') || (exp.description || '').toLowerCase().includes('chuyển quỹ'));

      if (isTransfer) {
        bySpender[name].totalFund -= spent;
      } else {
        bySpender[name].totalFund += fund;
        bySpender[name].totalSpent += spent;
        if (spent > 0) bySpender[name].count += 1;
      }
      if (pCode) {
        bySpender[name].projects.add(pCode);
        if (!bySpender[name].projectDetails[pCode]) {
          bySpender[name].projectDetails[pCode] = { fund: 0, spent: 0, lastCreator: '' };
        }
        if (isTransfer) {
          bySpender[name].projectDetails[pCode].fund -= spent;
        } else {
          bySpender[name].projectDetails[pCode].fund += fund;
          bySpender[name].projectDetails[pCode].spent += spent;
        }
        const creator = (exp as any).createdByName || (exp as any).updatedBy || (exp as any).created_by_name || '';
        if (creator && creator !== 'Hệ thống') {
          (bySpender[name].projectDetails[pCode] as any).lastCreator = creator;
        }
      }

      grandFund += fund;
      grandSpent += spent;
    });

    Object.values(bySpender).forEach(item => {
      item.balance = item.totalFund - item.totalSpent;
      // Sắp xếp danh sách dự án ưu tiên: dự án đang còn tồn quỹ nhiều nhất hoặc âm quỹ nhiều nhất lên trước
      item.projects = new Set(
        Array.from(item.projects).sort((p1, p2) => {
          const b1 = (item.projectDetails[p1]?.fund || 0) - (item.projectDetails[p1]?.spent || 0);
          const b2 = (item.projectDetails[p2]?.fund || 0) - (item.projectDetails[p2]?.spent || 0);
          return Math.abs(b2) - Math.abs(b1);
        })
      );
    });

    const list = Object.values(bySpender).sort((a, b) => {
      if (a.name === 'DỰ ÁN') return -1;
      if (b.name === 'DỰ ÁN') return 1;
      return b.totalSpent - a.totalSpent;
    });

    return {
      list,
      grandFund,
      grandSpent,
      grandBalance: grandFund - grandSpent
    };
  }, [expenses, selectedProjectCodes]);

  // Lọc theo tìm kiếm và trạng thái
  const filteredList = useMemo(() => {
    return summaryData.list.filter(item => {
      const matchName = !searchName.trim() || item.name.toLowerCase().includes(searchName.trim().toLowerCase());
      if (!matchName) return false;

      if (filterStatus === 'remaining') return item.balance > 0;
      if (filterStatus === 'over') return item.balance < 0;
      if (filterStatus === 'zero') return item.balance === 0;
      return true;
    });
  }, [summaryData.list, searchName, filterStatus]);

  const listPagination = useTableDisplay(
    filteredList,
    `${searchName}|${filterStatus}|${(selectedProjectCodes || []).join(',')}`,
    'dashboard-personnel-cost'
  );

  // Điều hướng vào chi tiết chi phí dự án (mở thẳng tab Chi phí - EXPENSE)
  const handleGoToProjectCost = (projectCode: string, spenderName?: string) => {
    const proj = projects.find(p => p.code === projectCode || p.id === projectCode);
    const query = new URLSearchParams();
    query.set('tab', 'EXPENSE');
    if (spenderName && spenderName !== 'DỰ ÁN') {
      query.set('spender', spenderName);
    }
    const searchStr = `?${query.toString()}`;

    if (proj) {
      navigate(`/projects/${proj.id || proj.code}/cost-plan${searchStr}`);
    } else {
      navigate(`/cost-plan${searchStr}`);
    }
  };

  return (
    <div className="bg-white border border-slate-300/80 rounded-none overflow-hidden flex flex-col mb-0">
      {/* HEADER SECTION */}
      {!hideOuterHeader ? (
        <div className="bg-slate-100/90 border-b border-slate-200 border-l-4 border-l-[#002060] px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setIsCollapsed(prev => !prev)}
            className="flex items-center gap-2 text-left cursor-pointer hover:opacity-80 transition-opacity"
            title={isCollapsed ? 'Mở rộng bảng' : 'Thu gọn bảng'}
          >
            <span className="material-symbols-outlined text-slate-500 text-lg leading-none">
              {isCollapsed ? 'chevron_right' : 'expand_more'}
            </span>
            <h2 className="text-xs font-extrabold text-slate-900 uppercase tracking-tight flex items-center gap-2">
              <span>Chi phí & Tồn quỹ theo nhân sự</span>
              <span className="text-slate-500 text-[11px] font-bold tabular-nums">
                ({summaryData.list.length})
              </span>
            </h2>
          </button>

          {/* METRICS SUMMARY QUICK BADGES */}
          <div className="flex items-center gap-3 flex-wrap text-xs">
            <div className="px-1 py-0.5">
              <span className="text-slate-500 text-[11px]">Tổng quỹ: </span>
              <strong className="text-blue-700 font-bold text-xs tabular-nums">{money(summaryData.grandFund)} đ</strong>
            </div>
            <span className="text-slate-300">|</span>
            <div className="px-1 py-0.5">
              <span className="text-slate-500 text-[11px]">Tổng đã chi: </span>
              <strong className="text-slate-800 font-bold text-xs tabular-nums">{money(summaryData.grandSpent)} đ</strong>
            </div>
            <span className="text-slate-300">|</span>
            <div className="px-1 py-0.5">
              <span className="text-slate-500 text-[11px]">Tổng tồn: </span>
              <strong className={`font-bold text-xs tabular-nums ${summaryData.grandBalance < 0 ? 'text-rose-600' : 'text-emerald-700'}`}>{money(summaryData.grandBalance)} đ</strong>
            </div>
          </div>
        </div>
      ) : (
        <div className="px-3.5 py-2 border-b border-slate-200 bg-slate-50/40 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-[11px] font-semibold text-slate-500">
            {summaryData.list.length} nhân sự có phát sinh quỹ / chi phí
          </span>
          <div className="flex items-center gap-3 flex-wrap text-xs">
            <div>
              <span className="text-slate-500 text-[11px]">Tổng quỹ: </span>
              <strong className="text-blue-700 font-bold text-xs tabular-nums">{money(summaryData.grandFund)} đ</strong>
            </div>
            <span className="text-slate-300">|</span>
            <div>
              <span className="text-slate-500 text-[11px]">Tổng đã chi: </span>
              <strong className="text-slate-800 font-bold text-xs tabular-nums">{money(summaryData.grandSpent)} đ</strong>
            </div>
            <span className="text-slate-300">|</span>
            <div>
              <span className="text-slate-500 text-[11px]">Tổng tồn: </span>
              <strong className={`font-bold text-xs tabular-nums ${summaryData.grandBalance < 0 ? 'text-rose-600' : 'text-emerald-700'}`}>{money(summaryData.grandBalance)} đ</strong>
            </div>
          </div>
        </div>
      )}

      {(hideOuterHeader || !isCollapsed) && (
      <>
      {/* FILTER TOOLBAR */}
      <div className="px-3 py-1.5 border-b border-slate-100 bg-slate-50/50 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 flex-1 min-w-[180px] max-w-sm">
          <div className="relative w-full">
            <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500 text-[15px]">
              search
            </span>
            <input
              type="text"
              placeholder="Tìm nhân sự..."
              value={searchName}
              onChange={(e) => setSearchName(e.target.value)}
              className="w-full pl-8 pr-3 py-1 bg-white border border-slate-200 rounded-lg text-xs focus:ring-1 focus:ring-primary focus:outline-none h-7"
            />
          </div>
        </div>

        <div className="inline-flex items-center border-b border-slate-200 flex-wrap text-xs">
          {(['all', 'remaining', 'over', 'zero'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setFilterStatus(st)}
              className={`px-2.5 py-1 -mb-px border-b-2 text-[11px] whitespace-nowrap transition-colors cursor-pointer ${
                filterStatus === st
                  ? 'border-[#002060] text-[#002060] font-bold'
                  : 'border-transparent text-slate-500 hover:text-slate-800 font-semibold'
              }`}
            >
              {st === 'all' && 'Tất cả'}
              {st === 'remaining' && 'Còn tồn'}
              {st === 'over' && 'Âm quỹ'}
              {st === 'zero' && '0đ'}
            </button>
          ))}
        </div>
      </div>

      {/* MOBILE LIST CARD VIEW (Master Spec Redesign) */}
      <div className="md:hidden divide-y divide-slate-100 bg-white">
        {filteredList.length === 0 ? (
          <div className="py-8 text-center text-slate-500 text-xs italic">
            Không tìm thấy nhân sự phù hợp
          </div>
        ) : (
          listPagination.displayedItems.map((item) => {
            const isExpanded = expandedSpender === item.name;
            const projectCodesList = Array.from(item.projects);
            const isNegative = item.balance < 0;

            return (
              <div key={item.name} className="p-3 space-y-2 hover:bg-slate-50 transition-colors">
                {/* Row 1: Name + Balance Badge */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="w-7 h-7 rounded-full bg-slate-100 text-slate-700 font-bold text-xs flex items-center justify-center uppercase shrink-0">
                      {item.name ? item.name.charAt(0) : 'U'}
                    </div>
                    <div className="min-w-0">
                      <h4 className="text-xs font-extrabold text-slate-900 truncate">{item.name}</h4>
                      <span className="text-[11px] text-slate-500 font-medium block">
                        {projectCodesList.length} dự án tham gia
                      </span>
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <span className="text-[11px] text-slate-500 uppercase font-bold block">Tồn quỹ</span>
                    <span className={`font-sans tabular-nums text-xs font-bold ${isNegative ? 'text-rose-600' : 'text-emerald-700'}`}>
                      {money(item.balance)} đ
                    </span>
                  </div>
                </div>

                {/* Row 2: Fund vs Spent Metrics */}
                <div className="flex items-center justify-between text-[11px] font-sans tabular-nums bg-slate-50 p-2 rounded-lg border border-slate-100">
                  <span>Ứng: <b className="text-blue-700">{money(item.totalFund)} đ</b></span>
                  <span className="text-slate-300">|</span>
                  <span>Đã chi: <b className="text-indigo-700">{money(item.totalSpent)} đ</b></span>
                </div>

                {/* Row 3: Action Buttons */}
                {projectCodesList.length > 0 && (
                  <div className="flex items-center justify-between pt-1 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setExpandedSpender(isExpanded ? null : item.name)}
                      className="text-primary font-bold hover:underline flex items-center gap-1 cursor-pointer"
                    >
                      <span>{isExpanded ? '▲ Thu gọn' : '▼ Xem chi tiết dự án'}</span>
                    </button>
                  </div>
                )}

                {/* Expanded Projects List */}
                {isExpanded && (
                  <div className="mt-2 space-y-1.5 pl-2 border-l-2 border-primary bg-slate-50/80 p-2 rounded-lg text-xs">
                    {projectCodesList.map((pCode) => {
                      const pData = item.projectDetails[pCode] || { fund: 0, spent: 0 };
                      const pBal = pData.fund - pData.spent;

                      return (
                        <div key={pCode} className="flex items-center justify-between text-[11px] font-sans tabular-nums">
                          <span className="font-bold text-slate-800">[{pCode}]</span>
                          <span>Tồn: <b className={pBal < 0 ? 'text-rose-600' : 'text-emerald-700'}>{money(pBal)} đ</b></span>
                          <button
                            type="button"
                            onClick={() => handleGoToProjectCost(pCode, item.name)}
                            className="text-primary text-[11px] font-bold underline cursor-pointer"
                          >
                            Xem chi tiết
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* DESKTOP MAIN TABLE */}
      <div
        onScroll={listPagination.handleScroll}
        className="hidden md:block overflow-x-auto overflow-y-auto custom-scrollbar max-h-[420px]"
      >
        <table className="w-full text-left border-collapse min-w-[750px] text-xs">
          <thead className="sticky top-0 z-10 bg-slate-100/95 border-b border-slate-200 text-[11px] font-bold text-slate-600 uppercase tracking-tight">
            <tr>
              <th className="py-2 px-2 text-center w-10">STT</th>
              <th className="py-2 px-2.5 min-w-[140px]">Nhân sự / Người phụ trách</th>
              <th className="py-2 px-2.5 min-w-[130px]">Dự án tham gia</th>
              <th className="py-2 px-2.5 text-right min-w-[105px]">Quỹ nhận (đ)</th>
              <th className="py-2 px-2.5 text-right min-w-[105px]">Đã chi (đ)</th>
              <th className="py-2 px-2.5 text-right min-w-[110px]">Còn tồn quỹ (đ)</th>
              <th className="py-2 px-2 text-center w-24">Trạng thái</th>
              <th className="py-2 px-2 text-center w-20">Chi tiết</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-slate-700">
            {filteredList.length === 0 ? (
              <tr>
                <td colSpan={8} className="py-8 text-center text-slate-500 italic">
                  Không tìm thấy nhân sự phù hợp điều kiện lọc.
                </td>
              </tr>
            ) : (
              listPagination.displayedItems.map((item, idx) => {
                const rowNumber = listPagination.mode === 'pagination'
                  ? (listPagination.page - 1) * listPagination.pageSize + idx + 1
                  : idx + 1;
                const isOver = item.balance < 0;
                const projectList = Array.from(item.projects);
                const isExpanded = expandedSpender === item.name;
                const projEntries = Object.entries(item.projectDetails).sort((a, b) => {
                  const balA = a[1].fund - a[1].spent;
                  const balB = b[1].fund - b[1].spent;
                  return Math.abs(balB) - Math.abs(balA);
                });

                return (
                  <React.Fragment key={item.name}>
                    <tr
                      className={`hover:bg-blue-50/40 transition-colors cursor-pointer select-none ${
                        isExpanded ? 'bg-blue-50/30' : idx % 2 === 1 ? 'bg-slate-50/20' : ''
                      }`}
                      onClick={() => setExpandedSpender(isExpanded ? null : item.name)}
                    >
                      <td className="py-1.5 px-2 text-center text-slate-500 text-[11px] font-sans tabular-nums">
                        {rowNumber}
                      </td>
                      <td className="py-1.5 px-2.5 font-bold text-slate-900">
                        <div className="flex items-center gap-2">
                          <span className="text-slate-500 text-xs font-sans tabular-nums">
                            {isExpanded ? '▼' : '▶'}
                          </span>
                          <span>{item.name}</span>
                        </div>
                      </td>
                      <td className="py-1.5 px-2.5">
                        <span className={`text-xs ${projectList.length > 0 ? 'font-semibold text-[#002060] hover:underline' : 'text-slate-500'}`}>
                          {projectList.length} dự án {projectList.length > 0 && <span className="font-normal text-slate-500">{isExpanded ? '(thu gọn)' : '(xem chi tiết)'}</span>}
                        </span>
                      </td>
                      <td className="py-1.5 px-2.5 text-right font-semibold text-slate-800">
                        {money(item.totalFund)}
                      </td>
                      <td className="py-1.5 px-2.5 text-right font-semibold text-slate-800">
                        {money(item.totalSpent)}
                      </td>
                      <td className={`py-1.5 px-2.5 text-right font-bold ${isOver ? 'text-red-600' : 'text-emerald-700'}`}>
                        {money(item.balance)}
                      </td>
                      <td className="py-1.5 px-2 text-center">
                        <span className={`inline-block text-[11px] font-bold ${
                          isOver
                            ? 'text-red-700'
                            : item.balance === 0
                              ? 'text-slate-600'
                              : 'text-emerald-700'
                        }`}>
                          {isOver ? 'Âm quỹ' : item.balance === 0 ? 'Hết quỹ' : 'Còn giữ quỹ'}
                        </span>
                      </td>
                      <td className="py-1.5 px-2 text-center" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          onClick={() => setExpandedSpender(isExpanded ? null : item.name)}
                          className="px-2 py-0.5 rounded text-[11px] font-bold text-blue-700 hover:bg-blue-100 border border-blue-200 transition-colors"
                        >
                          {isExpanded ? 'Đóng ▲' : 'Chi tiết ▼'}
                        </button>
                      </td>
                    </tr>

                    {/* DÒNG CHI TIẾT XỔ XUỐNG DƯỚI NHÂN SỰ */}
                    {isExpanded && (
                      <tr className="bg-slate-50/70 border-y border-blue-100">
                        <td colSpan={8} className="p-2 pl-6">
                          <div className="bg-white rounded-lg border border-slate-200 shadow-2xs overflow-hidden">
                            <div className="px-3 py-2 bg-slate-100/70 border-b border-slate-200 flex items-center justify-between text-xs font-bold text-slate-700">
                              <span>Bảng phân bổ chi phí của {item.name} ({projEntries.length} dự án)</span>
                              <span className="text-slate-500 font-normal text-[11px]">Bấm &quot;Vào dự án&quot; để mở thẳng tab Chi phí</span>
                            </div>
                            <table className="w-full text-left border-collapse text-xs">
                              <thead>
                                <tr className="border-b border-slate-200 text-slate-500 font-bold text-[11px] uppercase bg-slate-50">
                                  <th className="py-1.5 px-3 w-10 text-center">STT</th>
                                  <th className="py-1.5 px-3">Tên dự án &amp; Mã</th>
                                  <th className="py-1.5 px-3 text-center">Người lập phiếu gần nhất</th>
                                  <th className="py-1.5 px-3 text-right">Quỹ nhận (đ)</th>
                                  <th className="py-1.5 px-3 text-right">Đã chi (đ)</th>
                                  <th className="py-1.5 px-3 text-right">Còn tồn quỹ (đ)</th>
                                  <th className="py-1.5 px-2 text-center w-[56px]">Thao tác</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {projEntries.length === 0 ? (
                                  <tr>
                                    <td colSpan={6} className="py-2 px-2.5 text-center text-slate-500 italic">
                                      Chưa phát sinh dự án
                                    </td>
                                  </tr>
                                ) : (
                                  projEntries.map(([pCode, details], pIdx) => {
                                    const proj = projects.find(p => p.code === pCode || p.id === pCode);
                                    const pName = proj?.name || pCode;
                                    const pBal = details.fund - details.spent;
                                    const isBalOver = pBal < 0;

                                    return (
                                      <tr key={pCode} className="hover:bg-blue-50/30 transition-colors">
                                        <td className="py-1.5 px-2 text-center text-slate-500 text-[11px]">
                                          {pIdx + 1}
                                        </td>
                                        <td className="py-1.5 px-3">
                                          <div className="font-bold text-slate-900 leading-tight">{pName}</div>
                                          <div className="text-[11px] text-slate-500 font-sans tabular-nums leading-tight">{pCode}</div>
                                        </td>
                                        <td className="py-1.5 px-2.5 text-center text-slate-600 text-[11px]">
                                          <span className="text-slate-700 font-medium">
                                            {(details as any).lastCreator || 'Chính chủ'}
                                          </span>
                                        </td>
                                        <td className="py-1.5 px-2.5 text-right font-semibold text-slate-700">
                                          {money(details.fund)}
                                        </td>
                                        <td className="py-1.5 px-2.5 text-right font-semibold text-slate-700">
                                          {money(details.spent)}
                                        </td>
                                        <td className={`py-1.5 px-2.5 text-right font-bold ${
                                          isBalOver ? 'text-red-600' : pBal === 0 ? 'text-slate-500' : 'text-emerald-700'
                                        }`}>
                                          {money(pBal)}
                                        </td>
                                        <td className="py-1.5 px-1.5 text-center w-[48px]" onClick={(e) => e.stopPropagation()}>
                                          <RowActionMenu
                                            items={[
                                              {
                                                key: 'open_project',
                                                label: 'Vào chi phí dự án',
                                                icon: 'open_in_new',
                                                onClick: () => handleGoToProjectCost(pCode, item.name),
                                              },
                                            ]}
                                          />
                                        </td>
                                      </tr>
                                    );
                                  })
                                )}
                              </tbody>
                            </table>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })
            )}
          </tbody>
          <tfoot>
            <tr className="bg-slate-100 font-black border-t-2 border-slate-300 text-slate-900 text-xs">
              <td colSpan={3} className="py-2 px-3 text-right uppercase text-[11px] text-slate-700">
                Tổng cộng toàn hệ thống:
              </td>
              <td className="py-2 px-3 text-right text-blue-900 font-bold">
                {money(summaryData.grandFund)} đ
              </td>
              <td className="py-2 px-3 text-right text-indigo-900 font-bold">
                {money(summaryData.grandSpent)} đ
              </td>
              <td className={`py-2 px-3 text-right font-black ${
                summaryData.grandBalance < 0 ? 'text-red-600' : 'text-emerald-700'
              }`}>
                {money(summaryData.grandBalance)} đ
              </td>
              <td colSpan={2} className="py-2 px-3 text-center text-[11px] font-semibold text-slate-600">
                {summaryData.grandBalance < 0 ? '⚠️ Toàn hệ thống đang âm quỹ' : '✓ Toàn hệ thống còn tồn quỹ'}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
      <TablePaginationFooter pagination={listPagination} unitLabel="nhân sự" />
      </>
      )}

      {/* MODAL CHI TIẾT DỰ ÁN THEO NHÂN SỰ */}
      {selectedSpenderDetail && (() => {
        const item = summaryData.list.find(s => s.name === selectedSpenderDetail);
        if (!item) return null;

        const projEntries = Object.entries(item.projectDetails).sort((a, b) => b[1].spent - a[1].spent);

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
            <div className="bg-white rounded-none shadow-xl border border-slate-300 w-full max-w-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150 flex flex-col max-h-[85vh]">
              {/* Modal Header */}
              <div className="px-5 py-3 bg-slate-100/90 border-b border-slate-200 border-l-4 border-l-[#002060] flex items-center justify-between">
                <div>
                  <h3 className="font-display font-extrabold text-slate-900 text-sm sm:text-base flex items-center gap-2">
                    <span>Phân bổ chi phí: {item.name}</span>
                    <span className="text-xs font-semibold text-[#002060]">
                      · {projEntries.length} dự án
                    </span>
                  </h3>
                  <p className="text-slate-600 text-xs">
                    Chi tiết quỹ nhận, chi tiêu và số dư tồn quỹ theo từng dự án
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedSpenderDetail(null)}
                  className="w-8 h-8 rounded-md flex items-center justify-center text-slate-500 hover:text-slate-700 hover:bg-slate-200/60 transition-colors"
                >
                  <span className="material-symbols-outlined text-[20px]">close</span>
                </button>
              </div>

              {/* Summary stat cards */}
              <div className="grid grid-cols-3 gap-3 p-4 bg-slate-50 border-b border-slate-200 text-xs">
                <div className="bg-white p-2.5 rounded-lg border border-slate-200 shadow-2xs">
                  <div className="text-slate-500 text-[11px]">Tổng quỹ nhận</div>
                  <div className="font-bold text-sm text-slate-900">{money(item.totalFund)} đ</div>
                </div>
                <div className="bg-white p-2.5 rounded-lg border border-slate-200 shadow-2xs">
                  <div className="text-slate-500 text-[11px]">Tổng đã chi</div>
                  <div className="font-bold text-sm text-slate-900">{money(item.totalSpent)} đ</div>
                </div>
                <div className={`p-2.5 rounded-lg border shadow-2xs ${
                  item.balance < 0 ? 'bg-red-50/80 border-red-200 text-red-700' : 'bg-slate-50 border-slate-200 text-slate-900'
                }`}>
                  <div className="text-[11px] opacity-80">Tổng tồn quỹ</div>
                  <div className="font-bold text-sm">{money(item.balance)} đ</div>
                </div>
              </div>

              {/* Table projects list */}
              <div className="overflow-y-auto custom-scrollbar p-3 flex-1">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500 font-bold text-[11px] uppercase">
                      <th className="py-2 px-2 text-center w-10">STT</th>
                      <th className="py-2 px-3">Dự án</th>
                      <th className="py-2 px-2.5 text-right">Quỹ nhận</th>
                      <th className="py-2 px-2.5 text-right">Đã chi</th>
                      <th className="py-2 px-2.5 text-right">Tồn quỹ</th>
                      <th className="py-2 px-1.5 text-center w-[48px]">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {projEntries.map(([pCode, details], pIdx) => {
                      const proj = projects.find(p => p.code === pCode || p.id === pCode);
                      const pName = proj?.name || pCode;
                      const pBal = details.fund - details.spent;
                      const isBalOver = pBal < 0;

                      return (
                        <tr key={pCode} className="hover:bg-slate-50/80 transition-colors">
                          <td className="py-1.5 px-2 text-center text-slate-500 font-medium">{pIdx + 1}</td>
                          <td className="py-1.5 px-3">
                            <div className="font-bold text-slate-900 leading-tight">{pName}</div>
                            <div className="text-[11px] text-slate-500 font-sans tabular-nums leading-tight">{pCode}</div>
                          </td>
                          <td className="py-1.5 px-2.5 text-right font-semibold text-slate-700">
                            {money(details.fund)} đ
                          </td>
                          <td className="py-1.5 px-2.5 text-right font-semibold text-slate-700">
                            {money(details.spent)} đ
                          </td>
                          <td className={`py-1.5 px-2.5 text-right font-bold ${
                            isBalOver ? 'text-red-600' : pBal === 0 ? 'text-slate-500' : 'text-emerald-700'
                          }`}>
                            {money(pBal)} đ
                          </td>
                          <td className="py-1.5 px-1.5 text-center w-[48px]" onClick={(e) => e.stopPropagation()}>
                            <RowActionMenu
                              items={[
                                {
                                  key: 'open_project',
                                  label: 'Vào chi phí dự án',
                                  icon: 'open_in_new',
                                  onClick: () => {
                                    setSelectedSpenderDetail(null);
                                    handleGoToProjectCost(pCode, item.name);
                                  },
                                },
                              ]}
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Modal Footer */}
              <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end">
                <button
                  type="button"
                  onClick={() => setSelectedSpenderDetail(null)}
                  className="px-4 py-1.5 rounded-lg text-xs font-bold text-slate-700 hover:bg-slate-200/80 border border-slate-300 transition-colors"
                >
                  Đóng
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
