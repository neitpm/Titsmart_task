import React, { useEffect, useState } from 'react';
import { useRealtimeStore } from '../../services/realtimeStore';
import { listMyEmailAccounts, EmailAccount } from '../../services/emailService';
import { checkBrowserPermissionStates, BrowserPermState } from '../../services/appSettingsService';
import { exportToStyledExcel } from '../../utils/excelExportUtils';
import { TablePaginationFooter } from '../common/TablePagination';
import { CustomSelect } from '../common/CustomSelect';
import {
  AccessDeniedPanel,
  DevelopingBadge,
  FlatSettingRow,
  SettingsGroupTitle,
  SettingsSectionHeader,
} from './AppSettingsShared';

interface SystemTabsProps {
  activeKey: 'app_sync' | 'app_integrations' | 'app_backup' | 'app_audit';
  canAccessSystemAdmin: boolean;
  canExportData: boolean;
  canViewAudit: boolean;
  isPushRegistered: boolean;
  projects: any[];
  tasks: any[];
  materials: any[];
  engineers: any[];
  activityLogs: any[];
  // Audit tab filters & pagination
  filteredLogs: any[];
  auditPagination: any;
  logSearchQuery: string;
  setLogSearchQuery: (v: string) => void;
  logModuleFilter: string;
  setLogModuleFilter: (v: any) => void;
  logDateFrom: string;
  setLogDateFrom: (v: string) => void;
  logDateTo: string;
  setLogDateTo: (v: string) => void;
  onExportLogs: () => Promise<void>;
  triggerToast: (msg: string, type?: 'success' | 'info' | 'warning' | 'error') => void;
}

export const AppSettingsSystemTabs: React.FC<SystemTabsProps> = ({
  activeKey,
  canAccessSystemAdmin,
  canExportData,
  canViewAudit,
  isPushRegistered,
  projects,
  tasks,
  materials,
  engineers,
  activityLogs,
  filteredLogs,
  auditPagination,
  logSearchQuery,
  setLogSearchQuery,
  logModuleFilter,
  setLogModuleFilter,
  logDateFrom,
  setLogDateFrom,
  logDateTo,
  setLogDateTo,
  onExportLogs,
  triggerToast,
}) => {
  const fetchProjects = useRealtimeStore((s) => s.fetchProjects);
  const fetchTasks = useRealtimeStore((s) => s.fetchTasks);
  const fetchMaterials = useRealtimeStore((s) => s.fetchMaterials);
  const fetchEngineers = useRealtimeStore((s) => s.fetchEngineers);
  const fetchAccounting = useRealtimeStore((s) => s.fetchAccounting);
  const fetchActivityLogs = useRealtimeStore((s) => s.fetchActivityLogs);

  const [syncingNow, setSyncingNow] = useState(false);
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [emailAccounts, setEmailAccounts] = useState<EmailAccount[]>([]);
  const [emailLoading, setEmailLoading] = useState(false);
  const [browserPerms, setBrowserPerms] = useState<{
    notifications: BrowserPermState;
    geolocation: BrowserPermState;
    camera: BrowserPermState;
  }>({ notifications: 'prompt', geolocation: 'prompt', camera: 'prompt' });
  const [exportingKey, setExportingKey] = useState<string | null>(null);

  useEffect(() => {
    if (activeKey === 'app_integrations' && canAccessSystemAdmin) {
      setEmailLoading(true);
      listMyEmailAccounts()
        .then((res) => setEmailAccounts(res))
        .catch(() => setEmailAccounts([]))
        .finally(() => setEmailLoading(false));
      checkBrowserPermissionStates().then(setBrowserPerms).catch(() => {});
    }
  }, [activeKey, canAccessSystemAdmin]);

  const handleManualSync = async () => {
    setSyncingNow(true);
    setSyncError(null);
    try {
      await Promise.all([
        fetchProjects(),
        fetchTasks(),
        fetchMaterials(),
        fetchEngineers(),
        fetchAccounting(true),
        fetchActivityLogs?.(),
      ]);
      const now = new Date().toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' });
      setLastSyncAt(now);
      triggerToast('Đã đồng bộ dữ liệu mới nhất từ Cloud', 'success');
    } catch (err: any) {
      setSyncError(err?.message || 'Lỗi kết nối Cloud');
      triggerToast('Đồng bộ thất bại, vui lòng thử lại', 'error');
    } finally {
      setSyncingNow(false);
    }
  };

  if (activeKey === 'app_sync') {
    if (!canAccessSystemAdmin) {
      return <AccessDeniedPanel message="Chỉ System Admin mới có quyền xem và điều khiển đồng bộ hệ thống." />;
    }

    const recentConfigEvents = (activityLogs || [])
      .filter((l) => String(l.project || '').includes('SYSTEM') || String(l.action || '').toLowerCase().includes('cấu hình'))
      .slice(0, 12);

    return (
      <div>
        <SettingsSectionHeader
          title="Đồng bộ dữ liệu"
          description="Trạng thái kết nối Supabase Cloud Realtime, làm mới dữ liệu và lịch sử sự kiện cấu hình."
          right={
            <button
              type="button"
              disabled={syncingNow}
              onClick={handleManualSync}
              className="px-3 py-1.5 rounded-md text-xs font-bold text-white bg-[#932616] hover:bg-[#781D10] disabled:opacity-50 cursor-pointer"
            >
              {syncingNow ? 'Đang đồng bộ...' : 'Đồng bộ ngay'}
            </button>
          }
        />

        <SettingsGroupTitle title="Trạng thái kết nối Cloud" />
        <div className="divide-y divide-[#E4E4E7] border-b border-[#E4E4E7]">
          <FlatSettingRow
            icon="cloud_sync"
            title="Kết nối dữ liệu Cloud"
            description={syncError ? syncError : 'Đồng bộ thời gian thực qua Supabase Realtime.'}
            control={
              <span className={`inline-flex items-center gap-1.5 text-[11px] font-semibold ${
                typeof navigator !== 'undefined' && navigator.onLine && !syncError
                  ? 'text-[#15803D]'
                  : 'text-[#991B1B]'
              }`}>
                <span className={`w-1.5 h-1.5 rounded-full ${typeof navigator !== 'undefined' && navigator.onLine && !syncError ? 'bg-[#15803D]' : 'bg-[#991B1B]'}`} />
                {typeof navigator !== 'undefined' && navigator.onLine && !syncError ? 'Trực tuyến' : 'Ngoại tuyến / Lỗi'}
              </span>
            }
          />
          <FlatSettingRow
            icon="schedule"
            title="Lần đồng bộ thủ công gần nhất"
            description="Thời điểm tải lại toàn bộ store dữ liệu trên phiên làm việc hiện tại."
            control={<span className="text-xs font-sans tabular-nums text-slate-600">{lastSyncAt || 'Tự động khi mở ứng dụng'}</span>}
          />
          <FlatSettingRow
            icon="queue"
            title="Hàng đợi thử lại khi mất mạng (Retry Queue)"
            description="Lưu tạm thao tác khi offline và tự động đẩy lên khi có kết nối."
            control={<DevelopingBadge />}
          />
        </div>

        <SettingsGroupTitle title={`Sự kiện đồng bộ & cấu hình gần đây (${recentConfigEvents.length})`} />
        <div className="divide-y divide-slate-100 border-b border-slate-200 bg-white">
          {recentConfigEvents.length === 0 ? (
            <div className="px-4 py-4 text-xs text-slate-500">Chưa có sự kiện cấu hình nào được ghi nhận.</div>
          ) : (
            recentConfigEvents.map((ev, idx) => (
              <div key={ev.id || idx} className="px-4 py-2 flex items-center justify-between gap-3 text-xs">
                <span className="text-slate-700 truncate">{ev.action}</span>
                <span className="text-[11px] text-slate-500 font-sans tabular-nums shrink-0">{ev.user} • {ev.timestamp}</span>
              </div>
            ))
          )}
        </div>
      </div>
    );
  }

  if (activeKey === 'app_integrations') {
    if (!canAccessSystemAdmin) {
      return <AccessDeniedPanel message="Chỉ System Admin mới có quyền kiểm tra trạng thái tích hợp hệ thống." />;
    }

    const activeEmail = emailAccounts.find((a) => a.is_active) || emailAccounts[0];

    return (
      <div>
        <SettingsSectionHeader
          title="Tích hợp"
          description="Trạng thái kết nối thực tế của Email, Push Notification, GPS và Lưu trữ tệp Cloud (không hiển thị khóa bí mật)."
        />

        <SettingsGroupTitle title="Dịch vụ đang tích hợp" />
        <div className="divide-y divide-[#E4E4E7] border-b border-[#E4E4E7]">
          <FlatSettingRow
            icon="mail"
            title="Tích hợp Email doanh nghiệp"
            description={
              emailLoading
                ? 'Đang kiểm tra tài khoản email...'
                : activeEmail
                ? `Đang kết nối: ${activeEmail.email} (${activeEmail.provider || 'SMTP/OAuth'})`
                : 'Chưa liên kết tài khoản gửi/nhận email cho phiên hiện tại.'
            }
            control={
              <span className={`inline-flex items-center gap-1.5 text-[11px] font-semibold ${
                activeEmail ? 'text-[#15803D]' : 'text-[#52525B]'
              }`}>
                <span className={`w-1.5 h-1.5 rounded-full ${activeEmail ? 'bg-[#15803D]' : 'bg-[#52525B]'}`} />
                {activeEmail ? 'Đã kết nối' : 'Chưa kết nối'}
              </span>
            }
          />
          <FlatSettingRow
            icon="notifications_active"
            title="Push Notification (Web / Desktop / Mobile)"
            description="Thông báo đẩy qua Service Worker / FCM."
            control={
              <span className={`inline-flex items-center gap-1.5 text-[11px] font-semibold ${
                isPushRegistered && browserPerms.notifications === 'granted'
                  ? 'text-[#15803D]'
                  : 'text-[#52525B]'
              }`}>
                <span className={`w-1.5 h-1.5 rounded-full ${isPushRegistered && browserPerms.notifications === 'granted' ? 'bg-[#15803D]' : 'bg-[#52525B]'}`} />
                {isPushRegistered && browserPerms.notifications === 'granted' ? 'Đang hoạt động' : 'Chưa kích hoạt'}
              </span>
            }
          />
          <FlatSettingRow
            icon="map"
            title="Dịch vụ định vị GPS"
            description="Sử dụng API định vị của thiết bị để đối soát chấm công."
            control={
              <span className={`inline-flex items-center gap-1.5 text-[11px] font-semibold ${
                browserPerms.geolocation === 'granted' ? 'text-[#15803D]' : 'text-[#52525B]'
              }`}>
                <span className={`w-1.5 h-1.5 rounded-full ${browserPerms.geolocation === 'granted' ? 'bg-[#15803D]' : 'bg-[#52525B]'}`} />
                {browserPerms.geolocation === 'granted' ? 'Đã cấp quyền' : 'Theo quyền thiết bị'}
              </span>
            }
          />
          <FlatSettingRow
            icon="cloud_upload"
            title="Lưu trữ tệp Cloud Storage"
            description="Lưu trữ ảnh hiện trường, logo công ty, chứng từ PDF."
            control={
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#15803D]">
                <span className="w-1.5 h-1.5 rounded-full bg-[#15803D]" />
                Đang hoạt động
              </span>
            }
          />
          <FlatSettingRow
            icon="webhook"
            title="Webhook & API đối tác ngoài"
            description="Kết nối ERP, hóa đơn điện tử hoặc hệ thống kế toán bên thứ ba."
            control={<DevelopingBadge />}
          />
        </div>
      </div>
    );
  }

  if (activeKey === 'app_backup') {
    if (!canExportData) {
      return <AccessDeniedPanel message="Bạn không có quyền sao lưu hoặc xuất dữ liệu hệ thống." />;
    }

    const runExport = async (key: string, fileName: string, title: string, data: any[]) => {
      if (!data || data.length === 0) {
        triggerToast('Không có dữ liệu để xuất', 'warning');
        return;
      }
      setExportingKey(key);
      try {
        await exportToStyledExcel({
          fileName: `${fileName}_${new Date().toISOString().split('T')[0]}.xlsx`,
          sheetName: 'DuLieu',
          title,
          data,
        });
        triggerToast(`Đã xuất file ${title}`, 'success');
      } catch (err: any) {
        triggerToast(`Lỗi xuất file: ${err?.message || 'Không xác định'}`, 'error');
      } finally {
        setExportingKey(null);
      }
    };

    return (
      <div>
        <SettingsSectionHeader
          title="Sao lưu / xuất dữ liệu"
          description="Xuất dữ liệu nghiệp vụ ra định dạng Excel (.xlsx) theo quyền tài khoản."
        />

        <SettingsGroupTitle title="Xuất dữ liệu nghiệp vụ (Excel)" />
        <div className="divide-y divide-slate-100 border-b border-slate-200">
          <FlatSettingRow
            icon="apartment"
            title="Danh sách dự án"
            description={`${projects.length} dự án hiện có`}
            control={
              <button
                type="button"
                disabled={exportingKey === 'projects'}
                onClick={() =>
                  runExport(
                    'projects',
                    'Danh_sach_du_an',
                    'DANH SÁCH DỰ ÁN TITSMART',
                    projects.map((p, i) => ({
                      STT: i + 1,
                      'Mã dự án': p.code || '',
                      'Tên dự án': p.name || '',
                      'Khách hàng': p.client || '',
                      'Trạng thái': p.status || '',
                      'Tiến độ (%)': p.progress ?? 0,
                    }))
                  )
                }
                className="px-3 py-1 text-xs font-bold text-[#18181B] border border-[#D4D4D8] rounded-md bg-white hover:bg-[#F9FAFB] cursor-pointer"
              >
                {exportingKey === 'projects' ? 'Đang xuất...' : 'Xuất Excel'}
              </button>
            }
          />
          <FlatSettingRow
            icon="task_alt"
            title="Danh sách công việc"
            description={`${tasks.length} công việc hiện có`}
            control={
              <button
                type="button"
                disabled={exportingKey === 'tasks'}
                onClick={() =>
                  runExport(
                    'tasks',
                    'Danh_sach_cong_viec',
                    'DANH SÁCH CÔNG VIỆC TITSMART',
                    tasks.map((t, i) => ({
                      STT: i + 1,
                      'Tên công việc': t.title || t.name || '',
                      'Dự án': t.projectName || t.projectCode || '',
                      'Người phụ trách': t.assignedEngineerName || '',
                      'Hạn hoàn thành': t.dueDate || '',
                      'Trạng thái': t.status || '',
                      'Tiến độ (%)': t.progress ?? 0,
                    }))
                  )
                }
                className="px-3 py-1 text-xs font-bold text-[#18181B] border border-[#D4D4D8] rounded-md bg-white hover:bg-[#F9FAFB] cursor-pointer"
              >
                {exportingKey === 'tasks' ? 'Đang xuất...' : 'Xuất Excel'}
              </button>
            }
          />
          <FlatSettingRow
            icon="inventory_2"
            title="Danh sách vật tư & tồn kho"
            description={`${materials.length} mã vật tư`}
            control={
              <button
                type="button"
                disabled={exportingKey === 'materials'}
                onClick={() =>
                  runExport(
                    'materials',
                    'Danh_sach_vat_tu',
                    'DANH SÁCH VẬT TƯ TỒN KHO',
                    materials.map((m, i) => ({
                      STT: i + 1,
                      'Mã': m.code || '',
                      'Tên vật tư': m.name || '',
                      'Danh mục': m.category || '',
                      'Đơn vị': m.unit || '',
                      'Tồn hiện tại': m.currentStock ?? 0,
                    }))
                  )
                }
                className="px-3 py-1 text-xs font-bold text-[#18181B] border border-[#D4D4D8] rounded-md bg-white hover:bg-[#F9FAFB] cursor-pointer"
              >
                {exportingKey === 'materials' ? 'Đang xuất...' : 'Xuất Excel'}
              </button>
            }
          />
          <FlatSettingRow
            icon="group"
            title="Danh sách nhân sự"
            description={`${engineers.length} hồ sơ nhân sự`}
            control={
              <button
                type="button"
                disabled={exportingKey === 'engineers'}
                onClick={() =>
                  runExport(
                    'engineers',
                    'Danh_sach_nhan_su',
                    'DANH SÁCH NHÂN SỰ TITSMART',
                    engineers.map((e, i) => ({
                      STT: i + 1,
                      'Họ tên': e.name || '',
                      'Phòng ban': e.departmentName || '',
                      'Chức danh': e.title || e.role || '',
                      'Email': e.email || '',
                      'Số điện thoại': e.phone || '',
                    }))
                  )
                }
                className="px-3 py-1 text-xs font-bold text-[#18181B] border border-[#D4D4D8] rounded-md bg-white hover:bg-[#F9FAFB] cursor-pointer"
              >
                {exportingKey === 'engineers' ? 'Đang xuất...' : 'Xuất Excel'}
              </button>
            }
          />
          <FlatSettingRow
            icon="history"
            title="Nhật ký hoạt động (theo bộ lọc hiện tại)"
            description={`${filteredLogs.length} bản ghi nhật ký`}
            control={
              <button
                type="button"
                onClick={onExportLogs}
                className="px-3 py-1 text-xs font-bold text-[#18181B] border border-[#D4D4D8] rounded-md bg-white hover:bg-[#F9FAFB] cursor-pointer"
              >
                Xuất Excel
              </button>
            }
          />
        </div>

        <SettingsGroupTitle title="Sao lưu tự động" />
        <div className="divide-y divide-slate-100 border-b border-slate-200">
          <FlatSettingRow
            icon="backup"
            title="Sao lưu toàn bộ cơ sở dữ liệu định kỳ"
            description="Lên lịch snapshot tự động hàng ngày/tuần trên máy chủ."
            control={<DevelopingBadge />}
          />
        </div>
      </div>
    );
  }

  // app_audit: Nhật ký bảo mật & audit
  if (!canViewAudit) {
    return <AccessDeniedPanel message="Bạn không có quyền xem nhật ký bảo mật & audit hệ thống." />;
  }

  return (
    <div>
      <SettingsSectionHeader
        title="Nhật ký bảo mật & audit"
        description="Theo dõi lịch sử thao tác nghiệp vụ, thay đổi cấu hình và xuất báo cáo kiểm toán."
        right={
          <button
            type="button"
            onClick={onExportLogs}
            className="px-3 py-1.5 rounded-md text-xs font-bold text-[#18181B] border border-[#D4D4D8] bg-white hover:bg-[#F9FAFB] cursor-pointer"
          >
            Xuất Excel ({filteredLogs.length})
          </button>
        }
      />

      <div className="bg-white px-4 py-2.5 border-b border-[#E4E4E7] flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[180px]">
          <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-[#52525B] text-[16px]">search</span>
          <input
            type="text"
            value={logSearchQuery}
            onChange={(e) => setLogSearchQuery(e.target.value)}
            placeholder="Tìm hành động, nhân sự, dự án..."
            className="w-full h-9 pl-8 pr-2 bg-white border border-[#D4D4D8] rounded-md text-xs text-[#18181B] focus:outline-none focus:border-[#932616]"
          />
        </div>

        <CustomSelect
          variant="admin"
          value={logModuleFilter}
          onChange={(e) => setLogModuleFilter(e.target.value)}
          className="w-48 h-9 text-xs font-semibold"
        >
          <option value="all">Tất cả phân hệ</option>
          <option value="tasks">Công việc</option>
          <option value="attendance">Chấm công</option>
          <option value="expenses">Chi phí &amp; Quỹ</option>
          <option value="field_logs">Nhật ký hiện trường</option>
          <option value="library">Thư viện</option>
          <option value="inventory">Kho</option>
          <option value="documents">Hồ sơ</option>
        </CustomSelect>

        <div className="flex items-center gap-1 border border-[#D4D4D8] rounded-md px-2 h-9 text-xs bg-white">
          <span className="text-[#52525B]">Từ</span>
          <input type="date" value={logDateFrom} onChange={(e) => setLogDateFrom(e.target.value)} className="text-[#18181B] focus:outline-none" />
          <span className="text-[#E4E4E7]">|</span>
          <span className="text-[#52525B]">Đến</span>
          <input type="date" value={logDateTo} onChange={(e) => setLogDateTo(e.target.value)} className="text-[#18181B] focus:outline-none" />
        </div>
      </div>

      {filteredLogs.length === 0 ? (
        <div className="px-4 py-8 text-center text-xs text-[#52525B] bg-white border-b border-[#E4E4E7]">
          Chưa có dữ liệu nhật ký phù hợp với bộ lọc.
        </div>
      ) : (
        <div className="bg-white border-b border-[#E4E4E7]">
          {/* Mobile Card List View */}
          <div className="md:hidden w-full bg-white divide-y divide-[#E4E4E7]">
            {auditPagination.displayedItems.map((log: any, idx: number) => (
              <div key={log.id || idx} className="p-3 text-xs space-y-1 active:bg-[#F9FAFB] transition-colors">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[#18181B]">{log.user || 'Hệ thống'}</span>
                  <span className="font-sans tabular-nums text-[11px] text-[#52525B] shrink-0">{log.timestamp}</span>
                </div>
                <div className="text-[#18181B] font-medium line-clamp-2">{log.action}</div>
                <div className="text-[11px] text-[#52525B] font-medium truncate">
                  Phạm vi: {log.project || 'Toàn hệ thống'}
                </div>
              </div>
            ))}
          </div>

          {/* Desktop Table View */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#F9FAFB] border-b border-[#E4E4E7] text-[11px] font-bold text-[#52525B] uppercase">
                  <th className="py-2 px-3 w-40">Thời gian</th>
                  <th className="py-2 px-3 w-40">Người thực hiện</th>
                  <th className="py-2 px-3 w-44">Phạm vi / Dự án</th>
                  <th className="py-2 px-3">Hành động chi tiết</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E4E7]">
                {auditPagination.displayedItems.map((log: any, idx: number) => (
                  <tr key={log.id || idx} className="hover:bg-[#F9FAFB]">
                    <td className="py-2 px-3 font-sans tabular-nums text-[#52525B] whitespace-nowrap">{log.timestamp}</td>
                    <td className="py-2 px-3 font-semibold text-[#18181B] whitespace-nowrap">{log.user || 'Hệ thống'}</td>
                    <td className="py-2 px-3 text-[#52525B] truncate max-w-[180px]">{log.project || 'Toàn hệ thống'}</td>
                    <td className="py-2 px-3 text-[#18181B]">{log.action}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <TablePaginationFooter pagination={auditPagination} unitLabel="thao tác" />
        </div>
      )}
    </div>
  );
};
