import React, { useEffect, useState } from 'react';
import { api } from '../../services/apiSupabase';
import { AttendanceConfig, DEFAULT_ATTENDANCE_CONFIG } from '../../types';
import { CompanyAppSettings } from '../../services/appSettingsService';
import { AttendanceConfigModal } from '../attendance/AttendanceConfigModal';
import { CustomSelect } from '../common/CustomSelect';
import {
  AccessDeniedPanel,
  DevelopingBadge,
  FlatSettingRow,
  FlatToggle,
  SettingsGroupTitle,
  SettingsSectionHeader,
  SyncStatusBadge,
} from './AppSettingsShared';

interface DomainTabsProps {
  activeKey: 'app_attendance' | 'app_finance' | 'app_inventory' | 'app_documents' | 'app_projects';
  user: any;
  canAccessAttendance: boolean;
  canAccessFinance: boolean;
  canAccessInventory: boolean;
  canAccessDocuments: boolean;
  canAccessProjects: boolean;
  canEditCompanyConfig: boolean;
  companySettings: CompanyAppSettings;
  savingCompanySettings: boolean;
  companySettingsError: string | null;
  onUpdateCompanySettings: (patch: Partial<CompanyAppSettings>, auditMsg?: string) => Promise<void>;
  projects: any[];
  tasks: any[];
  materials: any[];
  inventoryTransactions: any[];
  documents: any[];
  triggerToast: (msg: string, type?: 'success' | 'info' | 'warning' | 'error') => void;
}

export const AppSettingsDomainTabs: React.FC<DomainTabsProps> = ({
  activeKey,
  user,
  canAccessAttendance,
  canAccessFinance,
  canAccessInventory,
  canAccessDocuments,
  canAccessProjects,
  canEditCompanyConfig,
  companySettings,
  savingCompanySettings,
  companySettingsError,
  onUpdateCompanySettings,
  projects,
  tasks,
  materials,
  inventoryTransactions,
  documents,
  triggerToast,
}) => {
  const [attConfig, setAttConfig] = useState<AttendanceConfig>(DEFAULT_ATTENDANCE_CONFIG);
  const [attLoading, setAttLoading] = useState(false);
  const [attSaving, setAttSaving] = useState(false);
  const [showAttModal, setShowAttModal] = useState(false);

  const [newExpenseCat, setNewExpenseCat] = useState('');
  const [newProjectType, setNewProjectType] = useState('');

  useEffect(() => {
    if (activeKey === 'app_attendance' && canAccessAttendance) {
      setAttLoading(true);
      api.attendance
        .getConfig()
        .then((cfg) => setAttConfig(cfg))
        .catch(() => {})
        .finally(() => setAttLoading(false));
    }
  }, [activeKey, canAccessAttendance]);

  const handleSaveAttendanceConfig = async (next: AttendanceConfig) => {
    setAttSaving(true);
    try {
      const saved = await api.attendance.saveConfig(next, user?.name || user?.username || 'Admin');
      setAttConfig(saved);
      triggerToast('Đã lưu cấu hình chấm công lên Cloud', 'success');
    } catch (err: any) {
      triggerToast(`Không thể lưu cấu hình chấm công: ${err?.message || 'Lỗi kết nối'}`, 'error');
    } finally {
      setAttSaving(false);
    }
  };

  if (activeKey === 'app_attendance') {
    if (!canAccessAttendance) {
      return <AccessDeniedPanel message="Bạn không có quyền xem cấu hình chấm công & nghỉ phép." />;
    }
    const activeShifts = (attConfig.shifts || []).filter((s) => s.isActive);
    const activeLocations = (attConfig.locations || []).filter((l) => l.isActive);

    return (
      <div>
        <SettingsSectionHeader
          title="Chấm công & nghỉ phép"
          description="Cấu hình hình thức chấm công, GPS, chụp ảnh, ca làm việc và ngưỡng đi muộn/về sớm đồng bộ Cloud."
          right={
            canEditCompanyConfig && (
              <button
                type="button"
                onClick={() => setShowAttModal(true)}
                className="px-3 py-1.5 rounded-md text-xs font-bold text-white bg-[#932616] hover:bg-[#781D10] cursor-pointer"
              >
                Chỉnh sửa ca &amp; vị trí GPS
              </button>
            )
          }
        />

        {attLoading ? (
          <div className="px-4 py-6 text-xs text-[#52525B] bg-white border-b border-[#E4E4E7]">Đang tải cấu hình chấm công từ Cloud...</div>
        ) : (
          <>
            <SettingsGroupTitle title="Quy định GPS, ảnh & hình thức chấm công" />
            <div className="divide-y divide-[#E4E4E7] border-b border-[#E4E4E7]">
              <FlatSettingRow
                icon="tune"
                title="Hình thức chấm công"
                description="Áp dụng chấm công theo thời gian thực, theo ca cố định hoặc kết hợp."
                control={
                  <CustomSelect
                    variant="admin"
                    disabled={!canEditCompanyConfig || attSaving}
                    value={attConfig.mode}
                    onChange={(e) => handleSaveAttendanceConfig({ ...attConfig, mode: e.target.value as AttendanceConfig['mode'] })}
                    className="w-52 h-9 text-xs font-semibold"
                  >
                    <option value="time">Theo thời gian thực</option>
                    <option value="shift">Theo ca làm việc</option>
                    <option value="hybrid">Kết hợp (Ca + Giờ)</option>
                  </CustomSelect>
                }
              />
              <FlatSettingRow
                icon="location_on"
                title="Yêu cầu vị trí GPS"
                description="Kiểm soát phạm vi bán kính khi nhân sự check-in/check-out."
                control={
                  <CustomSelect
                    variant="admin"
                    disabled={!canEditCompanyConfig || attSaving}
                    value={attConfig.gpsRequirement}
                    onChange={(e) => handleSaveAttendanceConfig({ ...attConfig, gpsRequirement: e.target.value as AttendanceConfig['gpsRequirement'] })}
                    className="w-52 h-9 text-xs font-semibold"
                  >
                    <option value="none">Không yêu cầu GPS</option>
                    <option value="record_only">Chỉ ghi nhận vị trí</option>
                    <option value="strict">Bắt buộc trong bán kính</option>
                  </CustomSelect>
                }
              />
              <FlatSettingRow
                icon="photo_camera"
                title="Bắt buộc chụp ảnh khi chấm công"
                description="Yêu cầu chụp ảnh xác thực khuôn mặt/hiện trường khi vào ca và ra ca."
                control={
                  <FlatToggle
                    checked={attConfig.requirePhoto}
                    disabled={!canEditCompanyConfig || attSaving}
                    ariaLabel="Bắt buộc chụp ảnh"
                    onChange={(next) => handleSaveAttendanceConfig({ ...attConfig, requirePhoto: next })}
                  />
                }
              />
              <FlatSettingRow
                icon="engineering"
                title="Cho phép chấm công công trường / công tác"
                description="Cho phép chọn hình thức làm việc ngoài văn phòng khi check-in."
                control={
                  <FlatToggle
                    checked={Boolean(attConfig.allowFieldWork)}
                    disabled={!canEditCompanyConfig || attSaving}
                    ariaLabel="Cho phép đi công trường"
                    onChange={(next) => handleSaveAttendanceConfig({ ...attConfig, allowFieldWork: next })}
                  />
                }
              />
            </div>

            <SettingsGroupTitle title={`Ca làm việc & Ngưỡng đi muộn / về sớm (${activeShifts.length} ca)`} />
            <div className="overflow-x-auto border-b border-[#E4E4E7] bg-white">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#F9FAFB] border-b border-[#E4E4E7] text-[11px] font-bold text-[#52525B] uppercase">
                    <th className="py-2 px-3">Tên ca</th>
                    <th className="py-2 px-3">Giờ làm</th>
                    <th className="py-2 px-3">Ngưỡng đi muộn</th>
                    <th className="py-2 px-3">Ngưỡng về sớm</th>
                    <th className="py-2 px-3 text-right">Công chuẩn</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E4E7]">
                  {activeShifts.map((s) => (
                    <tr key={s.id} className="hover:bg-[#F9FAFB]">
                      <td className="py-2 px-3 font-bold text-[#18181B]">{s.name}</td>
                      <td className="py-2 px-3 font-sans tabular-nums text-[#52525B]">{s.startTime} - {s.endTime}</td>
                      <td className="py-2 px-3 text-[#52525B]">{s.lateGraceMinutes} phút</td>
                      <td className="py-2 px-3 text-[#52525B]">{s.earlyLeaveGraceMinutes} phút</td>
                      <td className="py-2 px-3 text-right font-sans tabular-nums font-semibold text-[#18181B]">{s.workWeight}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <SettingsGroupTitle title={`Điểm GPS & Bán kính cho phép (${activeLocations.length} điểm)`} />
            <div className="divide-y divide-[#E4E4E7] border-b border-[#E4E4E7] bg-white">
              {activeLocations.map((loc) => (
                <div key={loc.id} className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs">
                  <div>
                    <div className="font-bold text-[#18181B]">{loc.name}</div>
                    <div className="text-[11px] text-[#52525B]">{loc.address || `${loc.latitude}, ${loc.longitude}`}</div>
                  </div>
                  <span className="font-sans tabular-nums font-semibold text-[#18181B]">
                    Bán kính {loc.radiusMeters}m
                  </span>
                </div>
              ))}
            </div>

            <SettingsGroupTitle title="Nghỉ phép & Hạn mức" />
            <div className="divide-y divide-slate-100 border-b border-slate-200">
              <FlatSettingRow
                icon="event_available"
                title="Hạn mức ngày phép năm theo thâm niên"
                description="Cấu hình số ngày phép năm tiêu chuẩn và tự động trừ khi duyệt đơn."
                control={<DevelopingBadge />}
              />
            </div>
          </>
        )}

        <AttendanceConfigModal
          isOpen={showAttModal}
          onClose={() => setShowAttModal(false)}
          config={attConfig}
          onSave={handleSaveAttendanceConfig}
        />
      </div>
    );
  }

  if (activeKey === 'app_finance') {
    if (!canAccessFinance) {
      return <AccessDeniedPanel message="Bạn không có quyền truy cập cấu hình tài chính, quỹ & thanh toán." />;
    }

    const handleAddExpenseCat = async () => {
      const val = newExpenseCat.trim();
      if (!val) return;
      if (companySettings.expenseCategories.includes(val)) {
        triggerToast('Danh mục chi phí này đã tồn tại', 'warning');
        return;
      }
      setNewExpenseCat('');
      await onUpdateCompanySettings(
        { expenseCategories: [...companySettings.expenseCategories, val] },
        `Thêm danh mục chi phí nội bộ: ${val}`
      );
    };

    const handleRemoveExpenseCat = async (idx: number) => {
      const removed = companySettings.expenseCategories[idx];
      await onUpdateCompanySettings(
        { expenseCategories: companySettings.expenseCategories.filter((_, i) => i !== idx) },
        `Xóa danh mục chi phí nội bộ: ${removed}`
      );
    };

    return (
      <div>
        <SettingsSectionHeader
          title="Tài chính, quỹ & thanh toán"
          description="Danh mục chi phí nội bộ đồng bộ Cloud, kế toán mặc định và các chính sách kiểm soát tài chính."
          right={<SyncStatusBadge saving={savingCompanySettings} syncedAt={companySettings.updatedAt} error={companySettingsError} />}
        />

        <SettingsGroupTitle title="Chính sách quỹ & chứng từ" />
        <div className="divide-y divide-slate-100 border-b border-slate-200">
          <FlatSettingRow
            icon="person_check"
            title="Kế toán phụ trách chuyển khoản mặc định"
            description="Đang áp dụng cho các phiếu yêu cầu cấp quỹ mới."
            control={
              <span className="text-xs font-bold text-slate-800 px-2.5 py-1 bg-slate-100 border border-slate-200 rounded">
                {companySettings.defaultAccountantName || 'Chưa cố định (Chọn khi duyệt)'}
              </span>
            }
          />
          <FlatSettingRow
            icon="account_balance"
            title="Hạn mức duyệt động theo công ty / dự án / vai trò"
            description="Tự động phân tuyến duyệt theo giá trị tiền đề nghị."
            control={<DevelopingBadge />}
          />
          <FlatSettingRow
            icon="receipt_long"
            title="Quy tắc đối soát UNC & chứng từ ngân hàng"
            description="Bắt buộc đính kèm UNC hoặc đối soát tự động khi xác nhận chi."
            control={<DevelopingBadge />}
          />
          <FlatSettingRow
            icon="warning"
            title="Cảnh báo vượt ngân sách dự án"
            description="Cảnh báo khi tổng đề nghị vượt dự toán chi phí đã duyệt."
            control={<DevelopingBadge />}
          />
        </div>

        <SettingsGroupTitle title={`Danh mục chi phí nội bộ (${companySettings.expenseCategories.length} mục)`} />
        <div className="bg-white border-b border-[#E4E4E7] p-4 space-y-3">
          {canEditCompanyConfig && (
            <div className="flex gap-2">
              <input
                type="text"
                value={newExpenseCat}
                onChange={(e) => setNewExpenseCat(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), handleAddExpenseCat())}
                placeholder="Thêm danh mục chi phí mới..."
                className="flex-1 h-9 px-3 border border-[#D4D4D8] rounded-md text-xs text-[#18181B] focus:outline-none focus:border-[#932616]"
              />
              <button
                type="button"
                disabled={savingCompanySettings}
                onClick={handleAddExpenseCat}
                className="px-3.5 h-9 bg-[#932616] hover:bg-[#781D10] text-white rounded-md text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                + Thêm
              </button>
            </div>
          )}
          <div className="divide-y divide-[#E4E4E7] border border-[#D4D4D8] rounded-lg overflow-hidden">
            {companySettings.expenseCategories.map((cat, idx) => (
              <div key={`${cat}-${idx}`} className="px-3 py-2 flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-800">{cat}</span>
                {canEditCompanyConfig && (
                  <button
                    type="button"
                    onClick={() => handleRemoveExpenseCat(idx)}
                    className="text-slate-500 hover:text-rose-600 cursor-pointer"
                    title="Xóa danh mục"
                  >
                    <span className="material-symbols-outlined text-sm">delete</span>
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (activeKey === 'app_inventory') {
    if (!canAccessInventory) {
      return <AccessDeniedPanel message="Bạn không có quyền truy cập cấu hình kho & vật tư." />;
    }
    const categories = Array.from(new Set(materials.map((m) => String(m.category || '').trim()).filter(Boolean)));
    const withMinStock = materials.filter((m) => typeof m.minStock === 'number' && m.minStock > 0).length;

    return (
      <div>
        <SettingsSectionHeader
          title="Kho & vật tư"
          description="Tổng hợp danh mục vật tư đang sử dụng từ dữ liệu thực và trạng thái cấu hình quy tắc kho."
        />

        <SettingsGroupTitle title="Số liệu cấu trúc kho hiện tại (Dữ liệu thật)" />
        <div className="divide-y divide-[#E4E4E7] border-b border-[#E4E4E7]">
          <FlatSettingRow
            icon="inventory_2"
            title="Tổng mã vật tư / tài sản"
            description="Số lượng mã vật tư và tài sản đang quản lý trong kho."
            control={<span className="text-xs font-sans tabular-nums font-semibold text-[#18181B]">{materials.length} mã</span>}
          />
          <FlatSettingRow
            icon="category"
            title="Nhóm danh mục vật tư đang có"
            description={categories.length > 0 ? categories.join(', ') : 'Chưa có phân nhóm danh mục vật tư.'}
            control={<span className="text-xs font-sans tabular-nums font-semibold text-[#2D4A6E]">{categories.length} nhóm</span>}
          />
          <FlatSettingRow
            icon="tune"
            title="Vật tư đã cấu hình ngưỡng tồn tối thiểu"
            description="Số mã vật tư có thiết lập trường minStock trên dữ liệu."
            control={<span className="text-xs font-sans tabular-nums font-semibold text-[#2D4A6E]">{withMinStock} / {materials.length}</span>}
          />
          <FlatSettingRow
            icon="swap_vert"
            title="Giao dịch nhập / xuất kho đã ghi nhận"
            description="Tổng số phiếu nhập xuất kho đang lưu trong hệ thống."
            control={<span className="text-xs font-sans tabular-nums font-semibold text-[#2D4A6E]">{inventoryTransactions.length} phiếu</span>}
          />
        </div>

        <SettingsGroupTitle title="Quy tắc vận hành kho" />
        <div className="divide-y divide-slate-100 border-b border-slate-200">
          <FlatSettingRow
            icon="block"
            title="Chặn xuất kho khi tồn âm & ngưỡng cảnh báo mặc định"
            description="Chính sách kiểm soát tồn kho tự động cấp công ty."
            control={<DevelopingBadge />}
          />
          <FlatSettingRow
            icon="assignment_return"
            title="Quy tắc cấp phát & hạn hoàn trả tài sản"
            description="Cảnh báo tự động khi tài sản cấp phát quá hạn thu hồi."
            control={<DevelopingBadge />}
          />
        </div>
      </div>
    );
  }

  if (activeKey === 'app_documents') {
    if (!canAccessDocuments) {
      return <AccessDeniedPanel message="Bạn không có quyền truy cập cấu hình hồ sơ & lưu trữ." />;
    }
    const inputDocs = documents.filter((d) => String(d.direction || '').toUpperCase() !== 'OUT').length;
    const outputDocs = documents.filter((d) => String(d.direction || '').toUpperCase() === 'OUT').length;

    return (
      <div>
        <SettingsSectionHeader
          title="Hồ sơ & lưu trữ"
          description="Trạng thái lưu trữ chứng từ Cloud và các quy chuẩn checklist hồ sơ."
        />

        <SettingsGroupTitle title="Dữ liệu hồ sơ & lưu trữ Cloud" />
        <div className="divide-y divide-[#E4E4E7] border-b border-[#E4E4E7]">
          <FlatSettingRow
            icon="folder"
            title="Hồ sơ đang quản lý"
            description={`Đầu vào: ${inputDocs} hồ sơ • Đầu ra: ${outputDocs} hồ sơ`}
            control={<span className="text-xs font-sans tabular-nums font-semibold text-[#18181B]">{documents.length} hồ sơ</span>}
          />
          <FlatSettingRow
            icon="cloud_done"
            title="Kho lưu trữ tệp đính kèm"
            description="Tệp ảnh, PDF, chứng từ được lưu trực tiếp trên Supabase Cloud Storage."
            control={<span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#15803D]"><span className="w-1.5 h-1.5 rounded-full bg-[#15803D]" />Đang hoạt động</span>}
          />
        </div>

        <SettingsGroupTitle title="Checklist & Nhắc hạn hồ sơ" />
        <div className="divide-y divide-slate-100 border-b border-slate-200">
          <FlatSettingRow
            icon="checklist"
            title="Mẫu checklist chứng từ bắt buộc theo loại hồ sơ"
            description="Cấu hình danh sách chứng từ bắt buộc trước khi duyệt thanh toán."
            control={<DevelopingBadge />}
          />
          <FlatSettingRow
            icon="notifications_paused"
            title="Số ngày nhắc trước hạn thanh toán / thu hồi"
            description="Thiết lập mốc cảnh báo sớm trước ngày đến hạn hồ sơ."
            control={<DevelopingBadge />}
          />
        </div>
      </div>
    );
  }

  // app_projects: Dự án & công việc
  if (!canAccessProjects) {
    return <AccessDeniedPanel message="Bạn không có quyền truy cập cấu hình dự án & công việc." />;
  }

  const handleAddProjectType = async () => {
    const val = newProjectType.trim();
    if (!val) return;
    if (companySettings.projectTypes.includes(val)) {
      triggerToast('Loại dự án này đã tồn tại', 'warning');
      return;
    }
    setNewProjectType('');
    await onUpdateCompanySettings(
      { projectTypes: [...companySettings.projectTypes, val] },
      `Thêm phân loại dự án: ${val}`
    );
  };

  const handleRemoveProjectType = async (idx: number) => {
    const removed = companySettings.projectTypes[idx];
    await onUpdateCompanySettings(
      { projectTypes: companySettings.projectTypes.filter((_, i) => i !== idx) },
      `Xóa phân loại dự án: ${removed}`
    );
  };

  return (
    <div>
      <SettingsSectionHeader
        title="Dự án & công việc"
        description="Quản lý phân loại dự án đồng bộ Cloud và cấu hình vận hành công việc."
        right={<SyncStatusBadge saving={savingCompanySettings} syncedAt={companySettings.updatedAt} error={companySettingsError} />}
      />

      <SettingsGroupTitle title="Tổng quan dữ liệu hiện tại" />
      <div className="divide-y divide-[#E4E4E7] border-b border-[#E4E4E7]">
        <FlatSettingRow
          icon="apartment"
          title="Dự án đang quản lý"
          description="Tổng số dự án đang có trong hệ thống."
          control={<span className="text-xs font-sans tabular-nums font-semibold text-[#18181B]">{projects.length} dự án</span>}
        />
        <FlatSettingRow
          icon="task"
          title="Công việc đang theo dõi"
          description="Tổng số hạng mục công việc thuộc các dự án."
          control={<span className="text-xs font-sans tabular-nums font-semibold text-[#2D4A6E]">{tasks.length} việc</span>}
        />
      </div>

      <SettingsGroupTitle title={`Phân loại loại dự án (${companySettings.projectTypes.length} loại)`} />
      <div className="bg-white border-b border-[#E4E4E7] p-4 space-y-3">
        {canEditCompanyConfig && (
          <div className="flex gap-2">
            <input
              type="text"
              value={newProjectType}
              onChange={(e) => setNewProjectType(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), handleAddProjectType())}
              placeholder="Thêm loại dự án mới..."
              className="flex-1 h-9 px-3 border border-[#D4D4D8] rounded-md text-xs text-[#18181B] focus:outline-none focus:border-[#932616]"
            />
            <button
              type="button"
              disabled={savingCompanySettings}
              onClick={handleAddProjectType}
              className="px-3.5 h-9 bg-[#932616] hover:bg-[#781D10] text-white rounded-md text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              + Thêm
            </button>
          </div>
        )}
        <div className="divide-y divide-[#E4E4E7] border border-[#D4D4D8] rounded-lg overflow-hidden">
          {companySettings.projectTypes.map((pt, idx) => (
            <div key={`${pt}-${idx}`} className="px-3 py-2 flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-800">{pt}</span>
              {canEditCompanyConfig && (
                <button
                  type="button"
                  onClick={() => handleRemoveProjectType(idx)}
                  className="text-slate-500 hover:text-rose-600 cursor-pointer"
                  title="Xóa loại dự án"
                >
                  <span className="material-symbols-outlined text-sm">delete</span>
                </button>
              )}
            </div>
          ))}
        </div>
      </div>

      <SettingsGroupTitle title="Mẫu công việc & Cảnh báo quá hạn" />
      <div className="divide-y divide-slate-100 border-b border-slate-200">
        <FlatSettingRow
          icon="playlist_add_check"
          title="Template danh sách công việc mẫu theo loại dự án"
          description="Tự động sinh đầu việc chuẩn khi khởi tạo dự án mới."
          control={<DevelopingBadge />}
        />
        <FlatSettingRow
          icon="notification_important"
          title="Quy tắc leo thang cảnh báo công việc quá hạn"
          description="Tự động nhắc quản lý dự án khi công việc quá hạn nhiều ngày."
          control={<DevelopingBadge />}
        />
      </div>
    </div>
  );
};
