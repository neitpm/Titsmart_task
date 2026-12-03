import React from 'react';

export type StatusType =
  | 'Chưa đặt hàng' | 'Đang đặt hàng' | 'Đã đặt hàng' | 'Đang giao hàng' | 'Đã có hàng'
  | 'Chưa thi công' | 'Đang thi công' | 'Chờ nghiệm thu' | 'Đã thi công' | 'Vướng mắc'
  | 'Chưa làm' | 'Đang làm' | 'Hoàn thành' | 'Trễ hạn' | string;

export interface StatusDotProps {
  status: StatusType;
  customText?: string;
  className?: string;
}

export const getStatusDotColor = (status: string): string => {
  const s = String(status || '').trim().toLowerCase();

  // Purchase Status
  if (s.includes('chưa đặt') || s === 'not ordered') return 'bg-[#94A3B8]';
  if (s.includes('đang đặt')) return 'bg-[#3B82F6]';
  if (s.includes('đã đặt')) return 'bg-[#6366F1]';
  if (s.includes('giao hàng') || s.includes('vận chuyển')) return 'bg-[#F59E0B]';
  if (s.includes('đã có hàng') || s.includes('on-site') || s.includes('hoàn thành')) return 'bg-[#16A34A]';

  // Construction Status
  if (s.includes('chưa thi công') || s.includes('chưa làm')) return 'bg-[#94A3B8]';
  if (s.includes('đang thi công') || s.includes('đang làm') || s.includes('in_progress')) return 'bg-[#2563EB]';
  if (s.includes('chờ nghiệm thu') || s.includes('chờ duyệt') || s.includes('pending')) return 'bg-[#7C3AED]';
  if (s.includes('đã thi công') || s.includes('hoàn thành') || s.includes('resolved') || s.includes('done')) return 'bg-[#16A34A]';
  if (s.includes('vướng mắc') || s.includes('trễ') || s.includes('overdue') || s.includes('critical')) return 'bg-[#DC2626]';

  return 'bg-[#94A3B8]';
};

export const StatusDot: React.FC<StatusDotProps> = ({ status, customText, className = '' }) => {
  const dotColor = getStatusDotColor(status);
  const textToShow = customText || status || 'Chưa rõ';

  return (
    <span className={`inline-flex items-center gap-1 text-[11px] font-normal text-[#1E293B] leading-none shrink-0 select-none ${className}`}>
      <span className={`w-[6px] h-[6px] rounded-full shrink-0 ${dotColor}`} />
      <span className="truncate">{textToShow}</span>
    </span>
  );
};
