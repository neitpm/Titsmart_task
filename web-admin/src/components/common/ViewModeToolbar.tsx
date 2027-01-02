import React from 'react';

export type AppViewMode = 'grid' | 'compact_grid' | 'table' | 'table_detailed' | 'kanban';

export const VIEW_MODE_LABELS: Record<AppViewMode, string> = {
  grid: '⊞ Dạng thẻ',
  compact_grid: '▦ Thẻ thu gọn',
  table: '☰ Bảng gọn',
  table_detailed: '☷ Bảng chi tiết',
  kanban: '▥ Bảng Kanban',
};

export const ALL_VIEW_MODES: AppViewMode[] = ['grid', 'compact_grid', 'table', 'table_detailed', 'kanban'];

/**
 * Luôn ưu tiên 'table_detailed' (Bảng chi tiết) trên toàn hệ thống.
 * Nếu màn hình không hỗ trợ 'table_detailed' mới fallback về mode đầu tiên trong supportedModes.
 */
export function resolveViewMode(
  _preferredMode: AppViewMode,
  supportedModes: AppViewMode[]
): AppViewMode {
  if (supportedModes.includes('table_detailed')) return 'table_detailed';
  return supportedModes[0] || 'table';
}

interface ViewModeToolbarProps {
  currentMode: AppViewMode;
  onModeChange: (mode: AppViewMode) => void;
  supportedModes?: AppViewMode[];
  className?: string;
}

export const ViewModeToolbar: React.FC<ViewModeToolbarProps> = () => null;
