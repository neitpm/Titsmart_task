import React from 'react';

export interface EmptyStateProps {
  icon?: string;
  title: string;
  subtitle?: string;
  actionText?: string;
  onAction?: () => void;
  className?: string;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  icon = 'inbox',
  title,
  subtitle,
  actionText,
  onAction,
  className = '',
}) => {
  return (
    <div className={`flex flex-col items-center justify-center p-8 text-center min-h-[220px] w-full my-auto ${className}`}>
      {/* Icon: outline, 32dp, text-muted, NO background circle */}
      {icon && (
        <span className="material-symbols-outlined text-[32px] text-[#94A3B8] mb-2.5 select-none">
          {icon}
        </span>
      )}

      {/* Title: 15sp/600 text-primary */}
      <h3 className="text-[15px] font-semibold text-[#1E293B] leading-tight">
        {title}
      </h3>

      {/* Subtitle: 13sp/400 text-secondary, max 2 lines */}
      {subtitle && (
        <p className="text-[13px] font-normal text-[#64748B] mt-1 max-w-xs leading-normal line-clamp-2">
          {subtitle}
        </p>
      )}

      {/* Action button: Secondary style, 44dp height, margin-top 16dp */}
      {actionText && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="mt-4 h-[44px] px-4 bg-white border border-[#CBD5E1] text-[#0F172A] font-medium text-[13px] rounded-[4px] hover:bg-[#F8FAFC] active:scale-98 transition-all cursor-pointer select-none"
        >
          {actionText}
        </button>
      )}
    </div>
  );
};

// ── PRESET EMPTY STATES ────────────────────────────────────────────────────────

export const TaskEmptyState: React.FC<{ onAdd?: () => void }> = ({ onAdd }) => (
  <EmptyState
    icon="check_box_outline_blank"
    title="Không có công việc nào"
    subtitle="Thêm hạng mục mới hoặc điều chỉnh bộ lọc"
    actionText={onAdd ? "+ Thêm hạng mục" : undefined}
    onAction={onAdd}
  />
);

export const ProjectEmptyState: React.FC = () => (
  <EmptyState
    icon="folder_open"
    title="Chưa có dự án nào"
    subtitle="Liên hệ quản trị viên để được thêm vào dự án"
  />
);

export const MaterialEmptyState: React.FC<{ onImport?: () => void }> = ({ onImport }) => (
  <EmptyState
    icon="inventory_2"
    title="Kho đang trống"
    subtitle="Chưa có vật tư nào được nhập"
    actionText={onImport ? "+ Nhập kho" : undefined}
    onAction={onImport}
  />
);

export const DocumentEmptyState: React.FC<{ onAdd?: () => void }> = ({ onAdd }) => (
  <EmptyState
    icon="description"
    title="Chưa có hồ sơ nào"
    subtitle="Tạo hồ sơ mới hoặc điều chỉnh bộ lọc"
    actionText={onAdd ? "+ Thêm hồ sơ" : undefined}
    onAction={onAdd}
  />
);

export const FieldLogEmptyState: React.FC<{ onCapture?: () => void }> = ({ onCapture }) => (
  <EmptyState
    icon="photo_camera"
    title="Chưa có ảnh hiện trường"
    subtitle="Chụp ảnh hiện trường đầu tiên cho công trình"
    actionText={onCapture ? "📷 Chụp ảnh ngay" : undefined}
    onAction={onCapture}
  />
);

export const ActivityLogEmptyState: React.FC = () => (
  <EmptyState
    icon="history"
    title="Chưa có nhật ký nào"
    subtitle="Các hoạt động hệ thống sẽ hiển thị ở đây"
  />
);
