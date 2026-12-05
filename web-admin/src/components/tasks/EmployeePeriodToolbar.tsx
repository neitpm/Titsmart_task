import React, { useState } from 'react';
import { CustomSelect } from '../common/CustomSelect';
import { TimePeriodType } from '../../utils/taskPeriodFilter';

export interface EmployeePeriodToolbarProps {
  // Bộ lọc Nhân sự
  engineers: Array<{ id: string; name: string; code?: string }>;
  selectedEmployeeId: string; // 'all' hoặc id nhân sự
  onEmployeeChange: (id: string) => void;

  // Bộ lọc Thời gian
  periodType: TimePeriodType;
  onPeriodChange: (type: TimePeriodType) => void;
  customStartDate?: string;
  customEndDate?: string;
  onCustomRangeChange?: (startDate: string, endDate: string) => void;

  // Tùy chọn hiển thị
  showStatusFilter?: boolean;
  statusFilter?: 'all' | 'in_progress' | 'completed';
  onStatusFilterChange?: (status: 'all' | 'in_progress' | 'completed') => void;

  // Compact layout (dành cho modal hoặc màn hình hẹp)
  compact?: boolean;
}

export const EmployeePeriodToolbar: React.FC<EmployeePeriodToolbarProps> = ({
  engineers,
  selectedEmployeeId,
  onEmployeeChange,
  periodType,
  onPeriodChange,
  customStartDate = '',
  customEndDate = '',
  onCustomRangeChange,
  showStatusFilter = false,
  statusFilter = 'all',
  onStatusFilterChange,
  compact = false
}) => {
  const [isFilterSheetOpen, setIsFilterSheetOpen] = useState(false);

  return (
    <div className={`flex flex-wrap items-center gap-2 ${compact ? 'text-xs' : 'text-xs sm:text-sm'}`}>
      {/* 1. Dropdown Chọn Nhân viên */}
      <div className="shrink-0 w-48 sm:w-56 min-w-0">
        <CustomSelect
          value={selectedEmployeeId}
          onChange={(e: any) => onEmployeeChange(e.target.value)}
          searchable={true}
          className="w-full h-[32px] text-xs font-semibold bg-white border-slate-200"
        >
          <option value="all">Tất cả Nhân viên</option>
          {engineers.map((eng) => (
            <option key={eng.id} value={eng.id}>
              {eng.name} {eng.code ? `(${eng.code})` : ''}
            </option>
          ))}
        </CustomSelect>
      </div>

      {/* 2. Bộ lọc khoảng ngày (Desktop Only) */}
      <div className="hidden md:flex items-center gap-1.5 text-xs shrink-0">
        <span className="text-slate-500 font-medium">Ngày:</span>
        <div className="flex items-center bg-white border border-slate-200 rounded px-2 py-1 gap-1.5">
          <span className="text-slate-400 text-[11px]">Từ</span>
          <input
            type="date"
            value={customStartDate}
            onChange={(e) => {
              const val = e.target.value;
              onCustomStartDateChange(val);
              if (val || customEndDate) onPeriodChange('custom');
              else onPeriodChange('all');
            }}
            className="bg-transparent border-none outline-none text-xs w-[108px] text-slate-700 cursor-pointer font-medium"
          />
          <span className="text-slate-300">|</span>
          <span className="text-slate-400 text-[11px]">Đến</span>
          <input
            type="date"
            value={customEndDate}
            onChange={(e) => {
              const val = e.target.value;
              onCustomEndDateChange(val);
              if (customStartDate || val) onPeriodChange('custom');
              else onPeriodChange('all');
            }}
            className="bg-transparent border-none outline-none text-xs w-[108px] text-slate-700 cursor-pointer font-medium"
          />
        </div>
      </div>

      {/* Filter Trigger Button (Mobile Only) */}
      <button
        type="button"
        onClick={() => setIsFilterSheetOpen(true)}
        className="md:hidden h-[32px] px-2.5 rounded-md border border-slate-200 bg-white text-slate-800 text-xs font-semibold flex items-center gap-1 shrink-0 cursor-pointer active:scale-95 transition-all"
      >
        <span className="material-symbols-outlined text-sm">tune</span>
        <span>Lọc</span>
        {periodType !== 'all' && (
          <span className="w-1.5 h-1.5 rounded-full bg-primary shrink-0" />
        )}
      </button>

      {/* Tùy chọn dải ngày nếu periodType === 'custom' (Desktop Only) */}
      {periodType === 'custom' && onCustomRangeChange && (
        <div className="hidden md:flex items-center gap-1 bg-white border border-slate-200 rounded-lg px-2 py-0.5 h-[32px] text-xs shrink-0 shadow-2xs">
          <input
            type="date"
            value={customStartDate}
            onChange={(e) => onCustomRangeChange(e.target.value, customEndDate)}
            className="border-0 p-0 text-[11px] font-medium text-slate-700 outline-none bg-transparent cursor-pointer"
          />
          <span className="text-slate-400 font-bold">→</span>
          <input
            type="date"
            value={customEndDate}
            onChange={(e) => onCustomRangeChange(customStartDate, e.target.value)}
            className="border-0 p-0 text-[11px] font-medium text-slate-700 outline-none bg-transparent cursor-pointer"
          />
        </div>
      )}

      {/* 3. Bộ lọc Trạng thái: Tất cả | Đang làm | Đã hoàn thành (nếu bật showStatusFilter) (Desktop Only) */}
      {showStatusFilter && onStatusFilterChange && (
        <div className="hidden md:flex items-center bg-slate-100 p-0.5 rounded-lg border border-slate-200 shrink-0 gap-0.5">
          <button
            type="button"
            onClick={() => onStatusFilterChange('all')}
            className={`h-7 px-2.5 rounded-md text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap ${
              statusFilter === 'all'
                ? 'bg-white text-primary shadow-xs ring-1 ring-slate-200/80'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Tất cả
          </button>
          <button
            type="button"
            onClick={() => onStatusFilterChange('in_progress')}
            className={`h-7 px-2.5 rounded-md text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap ${
              statusFilter === 'in_progress'
                ? 'bg-white text-amber-700 shadow-xs ring-1 ring-slate-200/80'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Đang làm
          </button>
          <button
            type="button"
            onClick={() => onStatusFilterChange('completed')}
            className={`h-7 px-2.5 rounded-md text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap ${
              statusFilter === 'completed'
                ? 'bg-white text-emerald-700 shadow-xs ring-1 ring-slate-200/80'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Đã hoàn thành
          </button>
        </div>
      )}

      {/* MOBILE FILTER BOTTOM SHEET */}
      {isFilterSheetOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex flex-col justify-end">
          <div
            className="absolute inset-0 bg-slate-900/40 backdrop-blur-xs"
            onClick={() => setIsFilterSheetOpen(false)}
          />
          <div className="relative bg-white rounded-t-2xl p-4 space-y-4 shadow-2xl z-10 border-t border-slate-200">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <div className="flex items-center gap-1.5 font-bold text-sm text-slate-900">
                <span className="material-symbols-outlined text-primary text-base">tune</span>
                <span>Bộ lọc thời gian & Công việc</span>
              </div>
              <button
                type="button"
                onClick={() => setIsFilterSheetOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-600"
              >
                <span className="material-symbols-outlined text-lg">close</span>
              </button>
            </div>

            {/* Section 1: Thời gian */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-500 uppercase tracking-wider block">Kỳ thời gian</label>
              <div className="grid grid-cols-2 gap-1.5">
                {[
                  { id: 'all', label: 'Tất cả' },
                  { id: 'today', label: 'Hôm nay' },
                  { id: 'this_month', label: 'Tháng này' },
                  { id: 'this_quarter', label: 'Quý này' },
                  { id: 'custom', label: 'Tùy chọn ngày' },
                ].map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => onPeriodChange(p.id as TimePeriodType)}
                    className={`py-2 px-3 rounded-lg text-xs font-bold border text-center transition-all cursor-pointer ${
                      periodType === p.id
                        ? 'bg-[#002060] text-white border-[#002060] shadow-2xs'
                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Custom Date Range */}
            {periodType === 'custom' && onCustomRangeChange && (
              <div className="space-y-1.5 bg-slate-50 p-2.5 rounded-xl border border-slate-200">
                <label className="text-xs font-bold text-slate-600 block">Dải ngày tùy chọn</label>
                <div className="flex items-center gap-2">
                  <input
                    type="date"
                    value={customStartDate}
                    onChange={(e) => onCustomRangeChange(e.target.value, customEndDate)}
                    className="flex-1 bg-white border border-slate-200 rounded-lg p-2 text-xs font-semibold text-slate-800"
                  />
                  <span className="text-slate-400 font-bold">→</span>
                  <input
                    type="date"
                    value={customEndDate}
                    onChange={(e) => onCustomRangeChange(customStartDate, e.target.value)}
                    className="flex-1 bg-white border border-slate-200 rounded-lg p-2 text-xs font-semibold text-slate-800"
                  />
                </div>
              </div>
            )}

            {/* Section 2: Trạng thái (nếu bật) */}
            {showStatusFilter && onStatusFilterChange && (
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-500 uppercase tracking-wider block">Trạng thái công việc</label>
                <div className="grid grid-cols-3 gap-1.5">
                  {[
                    { id: 'all', label: 'Tất cả' },
                    { id: 'in_progress', label: 'Đang làm' },
                    { id: 'completed', label: 'Đã xong' },
                  ].map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => onStatusFilterChange(st.id as any)}
                      className={`py-2 px-2 rounded-lg text-xs font-bold border text-center transition-all cursor-pointer ${
                        statusFilter === st.id
                          ? 'bg-[#002060] text-white border-[#002060] shadow-2xs'
                          : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {st.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Action Buttons */}
            <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => {
                  onPeriodChange('all');
                  if (onStatusFilterChange) onStatusFilterChange('all');
                  setIsFilterSheetOpen(false);
                }}
                className="flex-1 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-slate-600 font-bold text-xs"
              >
                Xóa bộ lọc
              </button>
              <button
                type="button"
                onClick={() => setIsFilterSheetOpen(false)}
                className="flex-1 py-2.5 rounded-xl bg-[#002060] text-white font-bold text-xs shadow-2xs"
              >
                Áp dụng
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
