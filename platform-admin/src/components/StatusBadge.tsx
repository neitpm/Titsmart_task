import React from 'react';

export const StatusBadge: React.FC<{ status?: string | null }> = ({ status }) => {
  const s = String(status || 'active').toLowerCase();
  if (s === 'active') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#15803D] whitespace-nowrap">
        <span className="w-1.5 h-1.5 rounded-full bg-[#15803D]" />
        Đang chạy
      </span>
    );
  }
  if (s === 'expired') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#B45309] whitespace-nowrap">
        <span className="w-1.5 h-1.5 rounded-full bg-[#B45309]" />
        Hết hạn
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#BA1A1A] whitespace-nowrap">
      <span className="w-1.5 h-1.5 rounded-full bg-[#BA1A1A]" />
      Đã khóa
    </span>
  );
};

export function formatDateVN(iso?: string | null): string {
  if (!iso) return 'Không giới hạn';
  try {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    return d.toLocaleDateString('vi-VN');
  } catch {
    return String(iso);
  }
}

export function formatCurrencyVND(amount?: number | null): string {
  return `${Number(amount || 0).toLocaleString('vi-VN')} đ`;
}

export function getDaysUntilExpiry(expiryDate?: string | null): number | null {
  if (!expiryDate) return null;
  const target = new Date(String(expiryDate).slice(0, 10) + 'T00:00:00');
  if (isNaN(target.getTime())) return null;
  const today = new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00');
  return Math.ceil((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
}
