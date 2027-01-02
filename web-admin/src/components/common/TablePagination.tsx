import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useUIStore } from '../../services/uiStore';
import { CustomSelect } from './CustomSelect';

interface CachedTableState {
  visibleLimit: number;
  page: number;
  pageSize: number;
  resetKey: string;
}

const tableDisplayCache = new Map<string, CachedTableState>();

export interface TablePaginationState<T> {
  displayedItems: T[];
  mode: 'infinite' | 'pagination';
  totalItems: number;
  page: number;
  totalPages: number;
  pageSize: number;
  visibleLimit: number;
  hasMore: boolean;
  isLoadingMore: boolean;
  setPage: React.Dispatch<React.SetStateAction<number>>;
  setPageSize: (size: number) => void;
  loadMore: () => void;
  handleScroll: (e: React.UIEvent<HTMLElement>) => void;
  sentinelRef: React.RefObject<HTMLDivElement>;
}

export function useTableDisplay<T>(
  items: T[],
  resetKey?: unknown,
  cacheKey?: string
): TablePaginationState<T> {
  const tablePaginationMode = useUIStore((s) => s.tablePaginationMode);
  const tablePageSize = useUIStore((s) => s.tablePageSize) || 25;
  const serializedResetKey = resetKey === undefined ? '' : String(resetKey);

  const initialCache = cacheKey ? tableDisplayCache.get(cacheKey) : undefined;
  const canRestoreCache =
    Boolean(initialCache) &&
    initialCache!.resetKey === serializedResetKey &&
    initialCache!.pageSize === tablePageSize;

  const [page, setPageState] = useState(() => (canRestoreCache ? initialCache!.page : 1));
  const [pageSize, setPageSizeState] = useState(() => (canRestoreCache ? initialCache!.pageSize : tablePageSize));
  const [visibleLimit, setVisibleLimit] = useState(() =>
    canRestoreCache ? Math.max(tablePageSize, initialCache!.visibleLimit) : tablePageSize
  );
  const [isLoadingMore, setIsLoadingMore] = useState(false);

  const sentinelRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const loadingRef = useRef(false);
  const prevPageSizeSettingRef = useRef(tablePageSize);
  const prevResetKeyRef = useRef(serializedResetKey);

  const clearPendingTimer = () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  useEffect(() => () => clearPendingTimer(), []);

  useEffect(() => {
    if (prevPageSizeSettingRef.current === tablePageSize) return;
    prevPageSizeSettingRef.current = tablePageSize;
    clearPendingTimer();
    loadingRef.current = false;
    setIsLoadingMore(false);
    setPageSizeState(tablePageSize);
    setVisibleLimit(tablePageSize);
    setPageState(1);
  }, [tablePageSize]);

  useEffect(() => {
    if (prevResetKeyRef.current === serializedResetKey) return;
    prevResetKeyRef.current = serializedResetKey;
    clearPendingTimer();
    loadingRef.current = false;
    setIsLoadingMore(false);
    setPageState(1);
    setVisibleLimit(tablePageSize);
  }, [serializedResetKey, tablePageSize]);

  useEffect(() => {
    if (!cacheKey) return;
    tableDisplayCache.set(cacheKey, {
      visibleLimit,
      page,
      pageSize,
      resetKey: serializedResetKey,
    });
  }, [cacheKey, visibleLimit, page, pageSize, serializedResetKey]);

  const effectivePageSize = pageSize || tablePageSize || 25;
  const totalItems = items.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / effectivePageSize));
  const safePage = Math.min(page, totalPages);

  const displayedItems = useMemo(() => {
    if (tablePaginationMode === 'infinite') {
      return items.slice(0, visibleLimit);
    }
    const start = (safePage - 1) * effectivePageSize;
    return items.slice(start, start + effectivePageSize);
  }, [items, tablePaginationMode, visibleLimit, safePage, effectivePageSize]);

  const hasMore = tablePaginationMode === 'infinite' && visibleLimit < totalItems;

  const loadMore = useCallback(() => {
    if (tablePaginationMode !== 'infinite' || loadingRef.current || visibleLimit >= totalItems) return;
    setVisibleLimit((prev) => (prev < totalItems ? Math.min(totalItems, prev + effectivePageSize) : prev));
    loadingRef.current = false;
    setIsLoadingMore(false);
  }, [tablePaginationMode, visibleLimit, totalItems, effectivePageSize]);

  const setPage: React.Dispatch<React.SetStateAction<number>> = useCallback((action) => {
    clearPendingTimer();
    setIsLoadingMore(false);
    setPageState(action);
  }, []);

  const setPageSize = useCallback((size: number) => {
    clearPendingTimer();
    setIsLoadingMore(false);
    setPageSizeState(size);
    setPageState(1);
  }, []);

  const handleScroll = (e: React.UIEvent<HTMLElement>) => {
    if (tablePaginationMode !== 'infinite') return;
    const el = e.currentTarget;
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 120) {
      loadMore();
    }
  };

  useEffect(() => {
    if (tablePaginationMode !== 'infinite' || !hasMore) return;
    const node = sentinelRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          loadMore();
        }
      },
      { rootMargin: '80px' }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [tablePaginationMode, hasMore, loadMore]);

  return {
    displayedItems,
    mode: tablePaginationMode,
    totalItems,
    page: safePage,
    totalPages,
    pageSize: effectivePageSize,
    visibleLimit: Math.min(visibleLimit, totalItems),
    hasMore,
    isLoadingMore,
    setPage,
    setPageSize,
    loadMore,
    handleScroll,
    sentinelRef,
  };
}

interface TablePaginationFooterProps {
  pagination: TablePaginationState<any>;
  unitLabel?: string;
}

export const TablePaginationFooter: React.FC<TablePaginationFooterProps> = ({
  pagination,
  unitLabel = 'dòng',
}) => {
  const {
    mode,
    totalItems,
    page,
    totalPages,
    pageSize,
    visibleLimit,
    hasMore,
    isLoadingMore,
    setPage,
    setPageSize,
    loadMore,
    sentinelRef,
  } = pagination;

  if (totalItems === 0) return null;

  const loadingBanner = (
    <div className="px-3 py-2.5 flex items-center justify-center gap-2 text-xs text-slate-500 border-t border-slate-200 bg-white">
      <span className="w-4 h-4 border-2 border-[#002060] border-t-transparent rounded-full animate-spin" />
      <span>Đang tải dữ liệu...</span>
    </div>
  );

  if (mode === 'infinite') {
    return (
      <div ref={sentinelRef}>
        {isLoadingMore ? (
          loadingBanner
        ) : (
          hasMore && (
            <div className="flex items-center justify-between px-3 py-1.5 border-t border-slate-200 bg-slate-50/70 text-[11px] text-slate-500">
              <span>
                Đang hiển thị {visibleLimit} / {totalItems} {unitLabel}
              </span>
              <button
                type="button"
                onClick={loadMore}
                className="text-[#002060] hover:underline font-medium cursor-pointer"
              >
                Tải thêm {Math.min(pageSize, totalItems - visibleLimit)} {unitLabel}
              </button>
            </div>
          )
        )}
      </div>
    );
  }

  if (isLoadingMore) {
    return loadingBanner;
  }

  if (totalItems <= pageSize && page === 1) {
    return (
      <div className="flex items-center justify-between px-3 py-1.5 border-t border-slate-200 bg-slate-50/70 text-[11px] text-slate-500 select-none">
        <span>
          Hiển thị 1–{totalItems} / {totalItems} {unitLabel}
        </span>
        <CustomSelect
          searchable={false}
          value={String(pageSize)}
          onChange={(e) => setPageSize(Number(e.target.value))}
          className="w-24 h-7 rounded-lg border border-slate-200 bg-white px-2 text-xs font-medium text-slate-800"
        >
          <option value="25">25 / trang</option>
          <option value="50">50 / trang</option>
          <option value="100">100 / trang</option>
        </CustomSelect>
      </div>
    );
  }

  const start = (page - 1) * pageSize + 1;
  const end = Math.min(page * pageSize, totalItems);

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 border-t border-slate-200 bg-slate-50/70 text-[11px] text-slate-600 select-none">
      <div className="flex items-center gap-2">
        <span>
          Hiển thị {start}–{end} / {totalItems} {unitLabel}
        </span>
        <CustomSelect
          searchable={false}
          value={String(pageSize)}
          onChange={(e) => setPageSize(Number(e.target.value))}
          className="w-24 h-7 rounded-lg border border-slate-200 bg-white px-2 text-xs font-medium text-slate-800"
        >
          <option value="25">25 / trang</option>
          <option value="50">50 / trang</option>
          <option value="100">100 / trang</option>
        </CustomSelect>
      </div>
      <div className="flex items-center gap-1">
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => setPage(1)}
          className="rounded border border-slate-300 bg-white px-2 py-0.5 disabled:cursor-not-allowed disabled:opacity-40 hover:bg-slate-50 font-medium cursor-pointer"
        >
          Đầu
        </button>
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => setPage((p) => Math.max(1, p - 1))}
          className="rounded border border-slate-300 bg-white px-2 py-0.5 disabled:cursor-not-allowed disabled:opacity-40 hover:bg-slate-50 font-medium cursor-pointer"
        >
          Trước
        </button>
        <span className="px-2 font-semibold text-slate-700">
          Trang {page} / {totalPages}
        </span>
        <button
          type="button"
          disabled={page >= totalPages}
          onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
          className="rounded border border-slate-300 bg-white px-2 py-0.5 disabled:cursor-not-allowed disabled:opacity-40 hover:bg-slate-50 font-medium cursor-pointer"
        >
          Sau
        </button>
        <button
          type="button"
          disabled={page >= totalPages}
          onClick={() => setPage(totalPages)}
          className="rounded border border-slate-300 bg-white px-2 py-0.5 disabled:cursor-not-allowed disabled:opacity-40 hover:bg-slate-50 font-medium cursor-pointer"
        >
          Cuối
        </button>
      </div>
    </div>
  );
};
