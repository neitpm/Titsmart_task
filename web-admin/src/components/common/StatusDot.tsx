import React from 'react';

export type StatusType =
  | 'Chưa đặt hàng' | 'Đang đặt hàng' | 'Đã đặt hàng' | 'Đang giao hàng' | 'Đã có hàng'
  | 'Chưa thi công' | 'Đang thi công' | 'Chờ nghiệm thu' | 'Đã thi công' | 'Vướng mắc'
  | 'Chưa làm' | 'Đang làm' | 'Hoàn thành' | 'Trễ hạn' | string;

export type StatusTone = 'success' | 'warning' | 'danger' | 'info' | 'neutral';

export interface StatusDotProps {
  status: StatusType;
  customText?: string;
  tone?: StatusTone;
  className?: string;
}

const TONE_COLOR_MAP: Record<StatusTone, string> = {
  success: 'bg-[#16A34A]',
  warning: 'bg-[#F59E0B]',
  danger: 'bg-[#DC2626]',
  info: 'bg-[#2563EB]',
  neutral: 'bg-[#94A3B8]',
};

export const getStatusDotColor = (status: string, tone?: StatusTone): string => {
  if (tone) return TONE_COLOR_MAP[tone];
  const s = String(status || '').trim().toLowerCase();

  // Trạng thái từ chối / quá hạn / lỗi -> Đỏ (#DC2626)
  if (
    s.includes('từ chối') ||
    s.includes('không duyệt') ||
    s.includes('quá hạn') ||
    s.includes('vướng mắc') ||
    s.includes('trễ') ||
    s.includes('overdue') ||
    s.includes('critical') ||
    s.includes('rejected') ||
    s === 'hủy' ||
    s.includes('đã hủy')
  ) {
    return 'bg-[#DC2626]';
  }

  // Trạng thái hoàn thành / đã duyệt / đã thanh toán -> Xanh lá (#16A34A)
  if (
    s.includes('đã duyệt') ||
    s.includes('đã thanh toán') ||
    s.includes('đã có hàng') ||
    s.includes('on-site') ||
    s.includes('hoàn thành') ||
    s.includes('đã thi công') ||
    s.includes('đã thu') ||
    s.includes('đã chi') ||
    s.includes('đã ký') ||
    s.includes('hợp lệ') ||
    s.includes('resolved') ||
    s.includes('done') ||
    s === 'approved' ||
    s === 'completed'
  ) {
    return 'bg-[#16A34A]';
  }

  // Trạng thái chờ duyệt / chờ xử lý / đang giao -> Vàng (#F59E0B)
  if (
    s.includes('chờ duyệt') ||
    s.includes('chờ xử lý') ||
    s.includes('chờ kiểm tra') ||
    s.includes('chờ nghiệm thu') ||
    s.includes('chờ thanh toán') ||
    s.includes('chờ xác nhận') ||
    s.includes('chờ ký') ||
    s.includes('giao hàng') ||
    s.includes('vận chuyển') ||
    s.includes('pending')
  ) {
    return 'bg-[#F59E0B]';
  }

  // Trạng thái đang xử lý -> Xanh dương (#2563EB)
  if (
    s.includes('đang đặt') ||
    s.includes('đã đặt') ||
    s.includes('đang thi công') ||
    s.includes('đang làm') ||
    s.includes('đang xử lý') ||
    s.includes('in_progress')
  ) {
    return 'bg-[#2563EB]';
  }

  // Chưa bắt đầu / khác -> Xám (#94A3B8)
  return 'bg-[#94A3B8]';
};

export const StatusDot: React.FC<StatusDotProps> = ({ status, customText, tone, className = '' }) => {
  const dotColor = getStatusDotColor(status, tone);
  const textToShow = customText || status || 'Chưa rõ';

  return (
    <span className={`inline-flex items-center gap-1.5 text-[11px] font-medium text-[#1E293B] leading-none shrink-0 select-none ${className}`}>
      <span className={`w-[6px] h-[6px] rounded-full shrink-0 ${dotColor}`} />
      <span className="truncate">{textToShow}</span>
    </span>
  );
};

export interface InfoTextProps {
  children: React.ReactNode;
  subtleBg?: boolean;
  className?: string;
}

export const InfoText: React.FC<InfoTextProps> = ({ children, subtleBg = false, className = '' }) => {
  return (
    <span
      className={`text-[11px] font-medium text-slate-500 tabular-nums leading-none whitespace-nowrap ${
        subtleBg ? 'bg-slate-50 px-1.5 py-0.5 rounded' : ''
      } ${className}`}
    >
      {children}
    </span>
  );
};
