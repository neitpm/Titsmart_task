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
  popoverAlign?: 'left' | 'right';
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
  popoverAlign = 'left',
}) => {
  const [isFilterSheetOpen, setIsFilterSheetOpen] = useState(false);
  const [showDesktopFilterPopover, setShowDesktopFilterPopover] = useState(false);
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
          className="h-8 px-3 rounded-lg border border-slate-200 bg-white text-slate-700 text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap hover:bg-slate-50 transition-colors cursor-pointer ml-auto"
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
      <div className="hidden md:flex items-center gap-1.5 flex-nowrap py-0.5 shrink min-w-0 relative z-30">

        {/* Gộp toàn bộ bộ lọc vào nút Lọc */}
        {(selectFilters.length > 0 || dateRange) && (
          <div className="relative shrink-0">
            {(() => {
              const activeFilterCount =
                selectFilters.filter((f) => f.value && f.value.toLowerCase() !== 'all' && f.value !== '').length +
                (dateRange?.fromDate ? 1 : 0) +
                (dateRange?.toDate ? 1 : 0);
              return (
                <>
                  <button
                    type="button"
                    onClick={() => setShowDesktopFilterPopover((prev) => !prev)}
                    className={`h-8 px-3 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                      activeFilterCount > 0 || showDesktopFilterPopover
                        ? 'bg-blue-50 text-[#002060]'
                        : 'bg-transparent text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <span className="material-symbols-outlined text-[16px]">tune</span>
                    <span>Lọc</span>
                    {activeFilterCount > 0 && (
                      <span className="ml-0.5 px-1.5 py-0.2 rounded-full bg-[#002060] text-white text-[11px] font-bold">
                        {activeFilterCount}
                      </span>
                    )}
                  </button>

                  {showDesktopFilterPopover && (
                    <div className="fixed inset-0 z-40" onClick={() => setShowDesktopFilterPopover(false)} />
                  )}

                  {showDesktopFilterPopover && (
                    <div className={`absolute ${popoverAlign === 'right' ? 'right-0' : 'left-0'} top-full mt-1.5 w-[420px] max-w-[95vw] bg-white border border-slate-200 rounded-xl shadow-xl p-3.5 z-[100] space-y-3`}>
                      <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                        <span className="text-xs font-extrabold text-slate-800">Bộ lọc chi tiết</span>
                        {activeFilterCount > 0 && onResetFilters && (
                          <button
                            type="button"
                            onClick={onResetFilters}
                            className="text-[11px] font-bold text-rose-600 hover:underline cursor-pointer"
                          >
                            Xóa bộ lọc
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-2 gap-2.5">
                        {selectFilters.map((filter) => {
                          const formattedOptions: FilterSelectOption[] = filter.options.map((opt) =>
                            typeof opt === 'string'
                              ? { value: opt, label: opt === 'all' ? 'Tất cả' : opt }
                              : opt
                          );
                          return (
                            <div key={filter.id}>
                              <label className="block text-[11px] font-bold text-slate-500 mb-1">{filter.label}</label>
                              <CustomSelect
                                variant="toolbar"
                                value={filter.value}
                                onChange={(e) => filter.onChange(e.target.value)}
                                className="w-full bg-slate-50 hover:bg-slate-100 text-slate-800"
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

                        {dateRange && (
                          <div className="col-span-2">
                            <label className="block text-[11px] font-bold text-slate-500 mb-1">{dateRange.label}</label>
                            <div className="flex items-center gap-1.5 border border-transparent rounded-md px-2.5 h-8 bg-slate-50 overflow-hidden">
                              <span className="text-slate-500 text-[11px] shrink-0">Từ</span>
                              <input
                                type="date"
                                value={dateRange.fromDate}
                                onChange={(e) => dateRange.onFromChange(e.target.value)}
                                className="bg-transparent border-none outline-none text-xs flex-1 min-w-0 w-full text-slate-800 cursor-pointer"
                              />
                              <span className="text-slate-300 shrink-0">|</span>
                              <span className="text-slate-500 text-[11px] shrink-0">Đến</span>
                              <input
                                type="date"
                                value={dateRange.toDate}
                                onChange={(e) => dateRange.onToChange(e.target.value)}
                                className="bg-transparent border-none outline-none text-xs flex-1 min-w-0 w-full text-slate-800 cursor-pointer"
                              />
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </>
              );
            })()}
          </div>
        )}

        {children}
      </div>

      {/* KHU VỰC BÊN PHẢI: TÌM KIẾM NHANH + NÚT THAO TÁC + IMPORT/EXPORT */}
      <div className="hidden md:flex items-center gap-1.5 md:ml-auto shrink-0 flex-nowrap justify-end self-start">
        {onSearchChange && (
          <div className="relative w-36 sm:w-44 lg:w-48 h-8 flex items-center shrink-0">
            <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500 text-[16px]">
              search
            </span>
            <input
              type="text"
              placeholder={searchPlaceholder}
              value={searchQuery || ''}
              onChange={(e) => onSearchChange(e.target.value)}
              className="w-full h-8 pl-8 pr-6 bg-slate-50/70 border border-slate-200 rounded-lg text-xs focus:ring-1 focus:ring-primary/20 focus:border-primary focus:bg-white transition-all outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => onSearchChange('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-600 cursor-pointer"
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
                  {importExportComponent}
                  {actionButtons}
                </div>,
                headerEl
              );
            }
          }
          return (
            <>
              {importExportComponent}
              {actionButtons}
            </>
          );
        })()}
      </div>

      {/* MOBILE FILTER BOTTOM SHEET */}
      {isFilterSheetOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex flex-col justify-end">
          <div
            className="absolute inset-0 bg-slate-900/40"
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
                className="p-1 text-slate-500 hover:text-slate-600"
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
                    variant="toolbar"
                    value={filter.value}
                    onChange={(e) => filter.onChange(e.target.value)}
                    className="w-full h-9 bg-slate-50 hover:bg-slate-100 text-slate-800"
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
              <div className="space-y-1.5 bg-slate-50 p-2.5 rounded-xl">
                <label className="text-xs font-bold text-slate-600 block">{dateRange.label}</label>
                <div className="flex items-center gap-2 overflow-hidden">
                  <input
                    type="date"
                    value={dateRange.fromDate}
                    onChange={(e) => dateRange.onFromChange(e.target.value)}
                    className="flex-1 min-w-0 w-full bg-white border border-transparent rounded-md p-2 text-xs font-semibold text-slate-800 outline-none"
                  />
                  <span className="text-slate-500 font-bold shrink-0">→</span>
                  <input
                    type="date"
                    value={dateRange.toDate}
                    onChange={(e) => dateRange.onToChange(e.target.value)}
                    className="flex-1 min-w-0 w-full bg-white border border-transparent rounded-md p-2 text-xs font-semibold text-slate-800 outline-none"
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
