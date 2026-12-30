import React, { useEffect, useMemo, useState } from 'react';
import { platformApi } from '../services/platformApi';
import { PlatformAuditLogItem } from '../types/platform';
import { PlatformSelect } from '../components/PlatformSelect';

const ACTION_LABELS: Record<string, string> = {
  CREATE_COMPANY: 'Tạo công ty mới',
  UPDATE_COMPANY_MODULES: 'Cập nhật module công ty',
  UPDATE_COMPANY_STATUS: 'Đổi trạng thái / thông tin công ty',
  RENEW_SUBSCRIPTION: 'Gia hạn thuê bao',
  RESET_COMPANY_ADMIN_PASSWORD: 'Đặt lại mật khẩu Company Admin',
  CREATE_SUBSCRIPTION_INVOICE: 'Tạo hóa đơn VietQR',
  AUTO_PAID_INVOICE: 'Tự động thu tiền SePay',
  MANUAL_MARK_PAID_INVOICE: 'Xác nhận thu thủ công',
  CANCEL_SUBSCRIPTION_INVOICE: 'Hủy hóa đơn',
  UPDATE_BILLING_SETTINGS: 'Cập nhật cấu hình VietQR',
  SUBSCRIPTION_EXPIRY_REMINDER: 'Nhắc hạn thuê bao',
  AUTO_EXPIRE_COMPANY: 'Tự khóa quá hạn',
  CLEANUP_OPERATIONAL_LOGS: 'Dọn log vận hành cũ',
};

export const AuditPage: React.FC = () => {
  const [logs, setLogs] = useState<PlatformAuditLogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState<string>('ALL');

  const loadLogs = async () => {
    setLoading(true);
    try {
      const res = await platformApi.getAuditLogs();
      setLogs(res.logs || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadLogs();
  }, []);

  const actionOptions = useMemo(() => {
    const uniqueActions = Array.from(new Set(logs.map((l) => l.action).filter(Boolean)));
    return [
      { value: 'ALL', label: `Tất cả hành động (${logs.length})` },
      ...uniqueActions.map((act) => ({
        value: act,
        label: ACTION_LABELS[act] || act,
        subLabel: act,
      })),
    ];
  }, [logs]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((l) => {
      if (actionFilter !== 'ALL' && l.action !== actionFilter) return false;
      if (!q) return true;
      return `${l.action} ${l.target_company_code || ''} ${l.actor_email || ''} ${JSON.stringify(l.details || {})}`
        .toLowerCase()
        .includes(q);
    });
  }, [logs, search, actionFilter]);

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="font-headline text-xl font-bold text-[#18181B] flex items-center gap-2">
            <span className="material-symbols-outlined text-[20px] text-[#2D4A6E]">receipt_long</span>
            <span>Nhật ký Thao tác Super Admin (Platform Audit)</span>
          </h2>
          <p className="text-xs text-[#52525B] mt-0.5">
            Theo dõi toàn bộ lịch sử tạo tenant, cấp/khóa module, gia hạn, thu phí và bảo trì hệ thống
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadLogs()}
          className="h-9 px-3 rounded-md border border-[#D4D4D8] bg-white hover:bg-[#F9FAFB] text-xs font-semibold text-[#18181B] inline-flex items-center gap-1.5 cursor-pointer"
        >
          <span className={`material-symbols-outlined text-[16px] ${loading ? 'animate-spin' : ''}`}>
            refresh
          </span>
          <span>Làm mới</span>
        </button>
      </div>

      <div className="bg-white border border-[#D4D4D8] rounded-lg p-3 flex flex-col sm:flex-row sm:items-center gap-3">
        <div className="relative flex-1">
          <span className="material-symbols-outlined text-[18px] text-[#52525B] absolute left-3 top-1/2 -translate-y-1/2">
            search
          </span>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm theo hành động, mã công ty, email Super Admin hoặc chi tiết..."
            className="w-full h-9 pl-9 pr-3 border border-[#D4D4D8] rounded-md text-xs text-[#18181B] outline-none focus:border-[#932616]"
          />
        </div>
        <PlatformSelect
          searchable
          value={actionFilter}
          onChange={setActionFilter}
          options={actionOptions}
          className="sm:w-64"
        />
      </div>

      <div className="bg-white border border-[#D4D4D8] rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F9FAFB] text-[#52525B] font-semibold border-b border-[#E4E4E7]">
              <tr>
                <th className="py-3 px-4 w-44">Thời gian</th>
                <th className="py-3 px-4">Người thực hiện</th>
                <th className="py-3 px-4">Hành động</th>
                <th className="py-3 px-4">Công ty</th>
                <th className="py-3 px-4">Chi tiết</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E4E7]">
              {filtered.map((l) => (
                <tr key={l.id} className="hover:bg-[#F9FAFB] align-top">
                  <td className="py-3 px-4 font-mono tabular-nums text-[11px] text-[#52525B] whitespace-nowrap">
                    {new Date(l.created_at).toLocaleString('vi-VN')}
                  </td>
                  <td className="py-3 px-4">
                    <div className="font-semibold text-[#18181B]">
                      {String(l.actor_name || '').replace(/^TITSMART\s+Super\s+Admin$/i, 'XD Super Admin') ||
                        'XD Super Admin'}
                    </div>
                    <div className="text-[11px] font-mono text-[#52525B]">{l.actor_email}</div>
                  </td>
                  <td className="py-3 px-4">
                    <span className="font-semibold text-[#2D4A6E]">
                      {ACTION_LABELS[l.action] || l.action}
                    </span>
                  </td>
                  <td className="py-3 px-4 font-mono font-semibold text-[#2D4A6E]">
                    {l.target_company_code || '-'}
                  </td>
                  <td className="py-3 px-4 font-mono text-[11px] text-[#52525B] max-w-md break-all">
                    {JSON.stringify(l.details || {})}
                  </td>
                </tr>
              ))}
              {!loading && filtered.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-[#52525B]">
                    Chưa có nhật ký thao tác nào.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
