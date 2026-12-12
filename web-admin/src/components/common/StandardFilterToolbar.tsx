import React, { useState, useRef, useEffect, useId, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useLocation } from 'react-router-dom';

let activeHeaderPortalId: string | null = null;
import { CustomSelect } from './CustomSelect';

export interface FilterSelectOption {
  value: string | undefined;
  label: string | undefined;
}

export interface FilterSelectConfig {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: FilterSelectOption[] | string[];
  placeholder?: string;
  minWidth?: string;
  maxWidth?: string;
}

export interface DateRangeFilterConfig {
  label: string;
  fromDate: string;
  toDate: string;
  onFromChange: (date: string) => void;
  onToChange: (date: string) => void;
}

export interface StandardFilterToolbarProps {
  /** Bộ lọc dạng Combobox/Select bên trái */
  selectFilters?: FilterSelectConfig[];
  /** Bộ lọc khoảng ngày (Từ - Đến) */
  dateRange?: DateRangeFilterConfig;
  /** Giá trị ô tìm kiếm nhanh */
  searchQuery?: string;
  onSearchChange?: (query: string) => void;
  searchPlaceholder?: string;
  /** Nút reset toàn bộ bộ lọc */
  onResetFilters?: () => void;
  /** Hiển thị tổng số kết quả sau lọc */
  totalCount?: number;
  totalCountLabel?: string;
  /** Nút khôi phục độ rộng cột mặc định (khi bảng bật resize) */
  onResetColumnWidths?: () => void;
  /** Các nút hành động nghiệp vụ bổ sung (VD: Thêm đầu mục, Yêu cầu...) */
  actionButtons?: ReactNode;
  /** Dropdown Nhập/Xuất file nếu có */
  importExportComponent?: ReactNode;
  /** Custom extra filter elements */
  children?: ReactNode;
  className?: string;
}

export const StandardFilterToolbar: React.FC<StandardFilterToolbarProps> = ({
  selectFilters = [],
  dateRange,
  searchQuery,
  onSearchChange,
  searchPlaceholder = 'Tìm kiếm...',
  onResetFilters,
  totalCount,
  totalCountLabel = 'kết quả',
  onResetColumnWidths,
  actionButtons,
  importExportComponent,
  children,
  className = '',
}) => {
  const [isFilterSheetOpen, setIsFilterSheetOpen] = useState(false);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const portalId = useId();
  const { pathname } = useLocation(); // Re-render on route/tab change to sync Keep-Alive visibility
  const [, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
    return () => {
      if (activeHeaderPortalId === portalId) {
        activeHeaderPortalId = null;
      }
    };
  }, [portalId]);

  // Kiểm tra xem có điều kiện lọc nào đang khác mặc định không
  const hasActiveFilters =
    selectFilters.some((f) => f.value && f.value !== 'all' && f.value !== '') ||
    (dateRange && (dateRange.fromDate || dateRange.toDate)) ||
    (searchQuery && searchQuery.trim().length > 0);

  return (
    <div
      ref={toolbarRef}
      className={`bg-white border-b border-slate-200 px-2 py-1.5 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-1.5 text-xs select-none ${className}`}
    >
      {/* MOBILE SINGLE-ROW TOOLBAR TRIGGER */}
      <div className="md:hidden flex items-center justify-between gap-2 shrink-0 w-full">
        {/* Total Count */}
        {typeof totalCount === 'number' && (
          <span className="px-2 py-0.5 bg-slate-100 rounded text-[11px] font-bold text-slate-600 whitespace-nowrap">
            {totalCount} {totalCountLabel}
          </span>
        )}

        {/* Filter Sheet Trigger Button */}
        <button
          type="button"
          onClick={() => setIsFilterSheetOpen(true)}
          className="h-8 px-3 rounded-lg border border-slate-200 bg-white text-slate-800 text-xs font-semibold flex items-center gap-1 shrink-0 cursor-pointer active:scale-95 transition-all shadow-2xs ml-auto"
        >
          <span className="material-symbols-outlined text-sm">tune</span>
          <span>Lọc</span>
          {hasActiveFilters && (
            <span className="w-1.5 h-1.5 rounded-full bg-[#002060] shrink-0" />
          )}
        </button>

        {actionButtons}
        {importExportComponent}
      </div>

      {/* DESKTOP FILTER BAR */}
      <div className="hidden md:flex items-center gap-1.5 overflow-x-auto custom-scrollbar flex-nowrap py-0.5 shrink min-w-0">
        {/* Biểu tượng Lọc + Tổng số kết quả */}
        {(typeof totalCount === 'number' || filters.length > 0) && (
          <div className="flex items-center gap-1 text-slate-500 shrink-0 font-medium mr-0.5">
            <span className="material-symbols-outlined text-[16px] text-slate-400">filter_list</span>
            {typeof totalCount === 'number' && (
              <span className="px-1.5 py-0.5 bg-slate-100 rounded text-[10.5px] font-bold text-slate-600 whitespace-nowrap">
                {totalCount} {totalCountLabel}
              </span>
            )}
          </div>
        )}

        {/* Các dropdown combobox bộ lọc */}
        {selectFilters.map((filter) => {
          const formattedOptions: FilterSelectOption[] = filter.options.map((opt) =>
            typeof opt === 'string'
              ? { value: opt, label: opt === 'all' ? 'Tất cả' : opt }
              : opt
          );

          return (
            <div key={filter.id} className="flex items-center gap-1 shrink-0">
              <span className="hidden sm:inline text-slate-500 font-medium whitespace-nowrap text-[11px]">
                {filter.label}:
              </span>
              <CustomSelect
                value={filter.value}
                onChange={(e) => filter.onChange(e.target.value)}
                className={`${filter.minWidth || 'min-w-[80px]'} ${
                  filter.maxWidth || 'max-w-[130px]'
                } border border-slate-200 rounded px-1.5 py-0.5 bg-white text-[11px] font-medium h-7 cursor-pointer`}
              >
                {formattedOptions.map((opt) => {
                  let display = opt.label;
                  if (display && display.length > 25) display = display.slice(0, 25) + '...';
                  return (
                    <option key={opt.value} value={opt.value}>
                      {display}
                    </option>
                  );
                })}
              </CustomSelect>
            </div>
          );
        })}

        {/* Bộ lọc khoảng ngày */}
        {dateRange && (
          <div className="flex items-center gap-1 shrink-0">
            <span className="hidden sm:inline text-slate-500 font-medium whitespace-nowrap text-[11px]">
              {dateRange.label}:
            </span>
            <div className="flex items-center gap-1 border border-slate-200 rounded px-1.5 py-0.5 bg-white shadow-2xs h-7">
              <span className="text-slate-400 font-medium whitespace-nowrap text-[10px]">Từ</span>
              <input
                type="date"
                value={dateRange.fromDate}
                onChange={(e) => dateRange.onFromChange(e.target.value)}
                className="bg-transparent border-none outline-none text-[10.5px] w-[82px] text-slate-700 cursor-pointer"
              />
              <span className="text-slate-300">|</span>
              <span className="text-slate-400 font-medium whitespace-nowrap text-[10px]">Đến</span>
              <input
                type="date"
                value={dateRange.toDate}
                onChange={(e) => dateRange.onToChange(e.target.value)}
                className="bg-transparent border-none outline-none text-[10.5px] w-[82px] text-slate-700 cursor-pointer"
              />
            </div>
          </div>
        )}

        {/* Nút Xóa bộ lọc */}
        {hasActiveFilters && onResetFilters && (
          <button
            type="button"
            onClick={onResetFilters}
            className="flex items-center gap-1 px-2 py-1 text-[11px] font-bold text-slate-500 hover:text-rose-600 bg-slate-100 hover:bg-rose-50 rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            title="Xóa tất cả điều kiện lọc và tìm kiếm"
          >
            <span className="material-symbols-outlined text-[13px]">filter_alt_off</span>
            <span>Xóa lọc</span>
          </button>
        )}

        {children}
      </div>

      {/* KHU VỰC BÊN PHẢI: TÌM KIẾM NHANH + NÚT THAO TÁC + IMPORT/EXPORT */}
      <div className="hidden md:flex items-center gap-1.5 md:ml-auto shrink-0 flex-nowrap justify-end self-start">
        {onSearchChange && (
          <div className="relative w-36 sm:w-44 lg:w-48 h-8 flex items-center shrink-0">
            <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 text-[16px]">
              search
            </span>
            <input
              type="text"
              placeholder={searchPlaceholder}
              value={searchQuery || ''}
              onChange={(e) => onSearchChange(e.target.value)}
              className="w-full h-8 pl-8 pr-6 bg-slate-100 border-none rounded text-xs focus:ring-1 focus:ring-primary focus:bg-white transition-all outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => onSearchChange('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <span className="material-symbols-outlined text-[13px]">close</span>
              </button>
            )}
          </div>
        )}

        {(() => {
          const headerEl = typeof document !== 'undefined' ? document.getElementById('project-header-actions') : null;
          const isToolbarVisible = !pathname.includes('/tasks') && Boolean(toolbarRef.current && toolbarRef.current.offsetParent !== null);
          if (!isToolbarVisible && activeHeaderPortalId === portalId) {
            activeHeaderPortalId = null;
          }
          if (headerEl && isToolbarVisible && (actionButtons || importExportComponent)) {
            if (activeHeaderPortalId === null || activeHeaderPortalId === portalId) {
              activeHeaderPortalId = portalId;
              return createPortal(
                <div data-toolbar-portal={portalId} className="hidden md:flex items-center gap-1.5">
                  {actionButtons}
                  {importExportComponent}
                </div>,
                headerEl
              );
            }
          }
          return (
            <>
              {actionButtons}
              {importExportComponent}
            </>
          );
        })()}
      </div>

      {/* MOBILE FILTER BOTTOM SHEET */}
      {isFilterSheetOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex flex-col justify-end">
          <div
            className="absolute inset-0 bg-slate-900/40 backdrop-blur-xs"
            onClick={() => setIsFilterSheetOpen(false)}
          />
          <div className="relative bg-white rounded-t-2xl p-4 space-y-4 shadow-2xl z-10 border-t border-slate-200 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <div className="flex items-center gap-1.5 font-bold text-sm text-slate-900">
                <span className="material-symbols-outlined text-primary text-base">tune</span>
                <span>Bộ lọc danh sách</span>
              </div>
              <button
                type="button"
                onClick={() => setIsFilterSheetOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-600"
              >
                <span className="material-symbols-outlined text-lg">close</span>
              </button>
            </div>

            {/* Render all selectFilters */}
            {selectFilters.map((filter) => {
              const formattedOptions: FilterSelectOption[] = filter.options.map((opt) =>
                typeof opt === 'string'
                  ? { value: opt, label: opt === 'all' ? 'Tất cả' : opt }
                  : opt
              );

              return (
                <div key={filter.id} className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-500 uppercase tracking-wider block">
                    {filter.label}
                  </label>
                  <CustomSelect
                    value={filter.value}
                    onChange={(e) => filter.onChange(e.target.value)}
                    className="w-full h-9 text-xs font-bold bg-slate-50 border-slate-200 rounded-xl cursor-pointer"
                  >
                    {formattedOptions.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </CustomSelect>
                </div>
              );
            })}

            {/* Render Date Range */}
            {dateRange && (
              <div className="space-y-1.5 bg-slate-50 p-2.5 rounded-xl border border-slate-200">
                <label className="text-xs font-bold text-slate-600 block">{dateRange.label}</label>
                <div className="flex items-center gap-2">
                  <input
                    type="date"
                    value={dateRange.fromDate}
                    onChange={(e) => dateRange.onFromChange(e.target.value)}
                    className="flex-1 bg-white border border-slate-200 rounded-lg p-2 text-xs font-semibold text-slate-800"
                  />
                  <span className="text-slate-400 font-bold">→</span>
                  <input
                    type="date"
                    value={dateRange.toDate}
                    onChange={(e) => dateRange.onToChange(e.target.value)}
                    className="flex-1 bg-white border border-slate-200 rounded-lg p-2 text-xs font-semibold text-slate-800"
                  />
                </div>
              </div>
            )}

            {/* Action Buttons */}
            <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
              {onResetFilters && (
                <button
                  type="button"
                  onClick={() => {
                    onResetFilters();
                    setIsFilterSheetOpen(false);
                  }}
                  className="flex-1 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-slate-600 font-bold text-xs cursor-pointer"
                >
                  Xóa bộ lọc
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsFilterSheetOpen(false)}
                className="flex-1 py-2.5 rounded-xl bg-[#002060] text-white font-bold text-xs shadow-2xs cursor-pointer"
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
