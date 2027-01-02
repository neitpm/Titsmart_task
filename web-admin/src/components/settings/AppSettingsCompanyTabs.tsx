import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { MAX_COMPANY_NAME_LEN, MAX_COMPANY_SLOGAN_LEN } from '../../services/uiStore';
import { useDepartmentStore } from '../../services/departmentStore';
import { CustomRoleLevel } from '../../services/roleLevelStore';
import { CompanyAppSettings } from '../../services/appSettingsService';
import { Permission } from '../../types';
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

interface CompanyTabsProps {
  activeKey: 'app_company' | 'app_org_roles' | 'app_permissions' | 'app_approvals';
  canEditCompany: boolean;
  canViewOrg: boolean;
  canManageRoles: boolean;
  canManageApprovals: boolean;
  // Branding
  companyName: string;
  inputCompanyName: string;
  setInputCompanyName: (v: string) => void;
  inputCompanySlogan: string;
  setInputCompanySlogan: (v: string) => void;
  inputCompanyHotline: string;
  setInputCompanyHotline: (v: string) => void;
  inputCompanyEmail: string;
  setInputCompanyEmail: (v: string) => void;
  inputCompanyAddress: string;
  setInputCompanyAddress: (v: string) => void;
  inputCompanyLogo: string | null;
  onResetLogo: () => void;
  onTriggerLogoUpload: () => void;
  savingBranding: boolean;
  onSaveBranding: () => Promise<void>;
  // Org & Personnel
  engineers: any[];
  // Roles & Permissions
  levels: CustomRoleLevel[];
  activeLevelId: string;
  setActiveLevelId: (id: string) => void;
  isEditingLevel: boolean;
  isCreatingLevel: boolean;
  onStartCreateLevel: () => void;
  onStartEditLevel: (lvl: CustomRoleLevel) => void;
  onCancelEditLevel: () => void;
  onDeleteLevel: (lvl: CustomRoleLevel) => void;
  formLevelName: string;
  setFormLevelName: (v: string) => void;
  formLevelDesc: string;
  setFormLevelDesc: (v: string) => void;
  formLevelRole: string;
  setFormLevelRole: (v: string) => void;
  formLevelPerms: Permission[];
  setFormLevelPerms: React.Dispatch<React.SetStateAction<Permission[]>>;
  savingLevel: boolean;
  onSaveRoleLevel: (e: React.FormEvent) => Promise<void>;
  permissionGroups: { title: string; items: { key: Permission; label: string }[] }[];
  // Approvals & Company settings
  companySettings: CompanyAppSettings;
  savingCompanySettings: boolean;
  companySettingsError: string | null;
  onUpdateCompanySettings: (patch: Partial<CompanyAppSettings>, auditMsg?: string) => Promise<void>;
  activityLogs: any[];
}

export const AppSettingsCompanyTabs: React.FC<CompanyTabsProps> = ({
  activeKey,
  canEditCompany,
  canViewOrg,
  canManageRoles,
  canManageApprovals,
  inputCompanyName,
  setInputCompanyName,
  inputCompanySlogan,
  setInputCompanySlogan,
  inputCompanyHotline,
  setInputCompanyHotline,
  inputCompanyEmail,
  setInputCompanyEmail,
  inputCompanyAddress,
  setInputCompanyAddress,
  inputCompanyLogo,
  onResetLogo,
  onTriggerLogoUpload,
  savingBranding,
  onSaveBranding,
  engineers,
  levels,
  activeLevelId,
  setActiveLevelId,
  isEditingLevel,
  isCreatingLevel,
  onStartCreateLevel,
  onStartEditLevel,
  onCancelEditLevel,
  onDeleteLevel,
  formLevelName,
  setFormLevelName,
  formLevelDesc,
  setFormLevelDesc,
  formLevelRole,
  setFormLevelRole,
  formLevelPerms,
  setFormLevelPerms,
  savingLevel,
  onSaveRoleLevel,
  permissionGroups,
  companySettings,
  savingCompanySettings,
  companySettingsError,
  onUpdateCompanySettings,
  activityLogs,
}) => {
  const navigate = useNavigate();
  const { departments, isLoading: deptLoading, fetchDepartments } = useDepartmentStore();
  const [expandedDeptId, setExpandedDeptId] = useState<string | null>(null);

  useEffect(() => {
    if (activeKey === 'app_org_roles') {
      fetchDepartments().catch(() => {});
    }
  }, [activeKey, fetchDepartments]);

  const roleHistoryLogs = useMemo(() => {
    return (activityLogs || [])
      .filter((l: any) => {
        const txt = String(l.action || '').toLowerCase();
        return txt.includes('phân quyền') || txt.includes('cấp độ') || txt.includes('vai trò') || txt.includes('quyền');
      })
      .slice(0, 8);
  }, [activityLogs]);

  const approvalHistoryLogs = useMemo(() => {
    return (activityLogs || [])
      .filter((l: any) => {
        const txt = String(l.action || '').toLowerCase();
        return txt.includes('cấp quỹ') || txt.includes('phê duyệt') || txt.includes('kế toán phụ trách') || txt.includes('kiêm nhiệm');
      })
      .slice(0, 10);
  }, [activityLogs]);

  const brandingAuditLog = useMemo(() => {
    return (activityLogs || []).find((l: any) => {
      const txt = String(l.action || '').toLowerCase();
      return txt.includes('thương hiệu') || txt.includes('công ty');
    });
  }, [activityLogs]);

  if (activeKey === 'app_company') {
    if (!canEditCompany) {
      return <AccessDeniedPanel message="Chỉ Giám đốc hoặc Quản trị công ty mới có quyền cấu hình thông tin công ty." />;
    }
    return (
      <div>
        <SettingsSectionHeader
          title="Thông tin công ty"
          description="Tên doanh nghiệp, logo, slogan và thông tin liên hệ chính thức đồng bộ Cloud theo công ty."
          right={
            brandingAuditLog ? (
              <span className="text-[11px] text-slate-500">
                Cập nhật gần nhất: <strong>{brandingAuditLog.user}</strong> ({brandingAuditLog.timestamp})
              </span>
            ) : null
          }
        />

        <div className="p-4 bg-white border-b border-slate-200 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-bold text-slate-700">
                  Tên công ty / Doanh nghiệp <span className="text-rose-500">*</span>
                </label>
                <span className={`text-[11px] font-medium tabular-nums ${inputCompanyName.length >= MAX_COMPANY_NAME_LEN ? 'text-amber-600' : 'text-slate-400'}`}>
                  {inputCompanyName.length}/{MAX_COMPANY_NAME_LEN}
                </span>
              </div>
              <input
                type="text"
                maxLength={MAX_COMPANY_NAME_LEN}
                value={inputCompanyName}
                onChange={(e) => setInputCompanyName(e.target.value.slice(0, MAX_COMPANY_NAME_LEN))}
                placeholder="Ví dụ: TITSMART..."
                className="w-full h-9 px-3 bg-white border border-[#D4D4D8] rounded-md text-xs font-semibold text-[#18181B] focus:outline-none focus:border-[#932616]"
              />
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-bold text-[#18181B]">Slogan / Tiêu ngữ</label>
                <span className={`text-[11px] font-medium tabular-nums ${inputCompanySlogan.length >= MAX_COMPANY_SLOGAN_LEN ? 'text-amber-600' : 'text-slate-400'}`}>
                  {inputCompanySlogan.length}/{MAX_COMPANY_SLOGAN_LEN}
                </span>
              </div>
              <input
                type="text"
                maxLength={MAX_COMPANY_SLOGAN_LEN}
                value={inputCompanySlogan}
                onChange={(e) => setInputCompanySlogan(e.target.value.slice(0, MAX_COMPANY_SLOGAN_LEN))}
                placeholder="Ví dụ: Project Manager..."
                className="w-full h-9 px-3 bg-white border border-[#D4D4D8] rounded-md text-xs font-medium text-[#18181B] focus:outline-none focus:border-[#932616]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-bold text-[#18181B] mb-1">Hotline liên hệ</label>
              <input
                type="text"
                value={inputCompanyHotline}
                onChange={(e) => setInputCompanyHotline(e.target.value)}
                placeholder="VD: 0979.888.643"
                className="w-full h-9 px-3 bg-white border border-[#D4D4D8] rounded-md text-xs font-medium text-[#18181B] focus:outline-none focus:border-[#932616]"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[#18181B] mb-1">Email đại diện</label>
              <input
                type="email"
                value={inputCompanyEmail}
                onChange={(e) => setInputCompanyEmail(e.target.value)}
                placeholder="VD: contact@doanhnghiep.vn"
                className="w-full h-9 px-3 bg-white border border-[#D4D4D8] rounded-md text-xs font-medium text-[#18181B] focus:outline-none focus:border-[#932616]"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[#18181B] mb-1">Địa chỉ trụ sở</label>
              <input
                type="text"
                value={inputCompanyAddress}
                onChange={(e) => setInputCompanyAddress(e.target.value)}
                placeholder="Số nhà, đường, quận/huyện..."
                className="w-full h-9 px-3 bg-white border border-[#D4D4D8] rounded-md text-xs font-medium text-[#18181B] focus:outline-none focus:border-[#932616]"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-[#E4E4E7]">
            <div className="flex flex-wrap items-center gap-3">
              <div className="w-12 h-12 rounded-md border border-[#D4D4D8] bg-[#F9FAFB] flex items-center justify-center p-1 overflow-hidden shrink-0">
                <img src={inputCompanyLogo || './logo.png'} alt="Logo" className="w-full h-full object-contain" />
              </div>
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onTriggerLogoUpload}
                    className="px-2.5 py-1 text-xs font-semibold text-[#18181B] border border-[#D4D4D8] rounded-md bg-white hover:bg-[#F9FAFB] cursor-pointer"
                  >
                    Tải lên logo
                  </button>
                  {inputCompanyLogo && (
                    <button
                      type="button"
                      onClick={onResetLogo}
                      className="px-2.5 py-1 text-xs font-semibold text-[#991B1B] border border-[#FECACA] rounded-md bg-[#FEF2F2] hover:bg-[#FEE2E2] cursor-pointer"
                    >
                      Khôi phục mặc định
                    </button>
                  )}
                </div>
                <p className="text-[11px] text-[#52525B]">PNG, JPG, SVG. Tối đa 5MB.</p>
              </div>
              <div className="space-y-1">
                <span className="block text-[11px] font-medium text-slate-500">Xem trước trên Sidebar</span>
                <div className="w-[220px] h-12 px-2 flex items-center border border-slate-200 rounded-lg bg-white overflow-hidden">
                  <img src={inputCompanyLogo || './logo.png'} alt="Logo Preview" className="w-6 h-6 object-contain rounded-md shrink-0" />
                  <div className="min-w-0 flex-1 ml-2.5 overflow-hidden">
                    <div className={`font-extrabold text-[#18181B] truncate whitespace-nowrap leading-tight ${inputCompanyName.length > 18 ? 'text-xs' : 'text-[13px]'}`}>
                      {inputCompanyName.trim() || 'TITSMART'}
                    </div>
                    <div className="text-[10px] font-semibold text-slate-500 uppercase tracking-wide truncate whitespace-nowrap mt-0.5 leading-tight">
                      {inputCompanySlogan.trim() || 'Project Manager'}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <button
              type="button"
              disabled={savingBranding}
              onClick={onSaveBranding}
              className="px-4 py-2 rounded-md text-xs font-bold bg-[#932616] hover:bg-[#781D10] text-white disabled:opacity-50 cursor-pointer"
            >
              {savingBranding ? 'Đang lưu Cloud...' : 'Lưu thông tin công ty'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (activeKey === 'app_org_roles') {
    if (!canViewOrg) {
      return <AccessDeniedPanel message="Bạn không có quyền xem cơ cấu phòng ban, chức danh và cấp bậc." />;
    }

    const titleMap = new Map<string, number>();
    engineers.forEach((eng) => {
      const t = String(eng.title || eng.role || '').trim();
      if (t) titleMap.set(t, (titleMap.get(t) || 0) + 1);
    });
    const uniqueTitles = Array.from(titleMap.entries()).sort((a, b) => b[1] - a[1]);

    return (
      <div>
        <SettingsSectionHeader
          title="Phòng ban, chức danh & cấp bậc"
          description="Dữ liệu thực tế về cơ cấu phòng ban, trưởng bộ phận, chức danh và các cấp bậc quản trị."
          right={
            <button
              type="button"
              onClick={() => navigate('/personnel')}
              className="px-3 py-1.5 text-xs font-bold text-[#18181B] border border-[#D4D4D8] rounded-md bg-white hover:bg-[#F9FAFB] cursor-pointer"
            >
              Mở trang Tổ chức &amp; Nhân sự
            </button>
          }
        />

        <SettingsGroupTitle title={`Danh sách phòng ban (${departments.length})`} />
        {deptLoading ? (
          <div className="px-4 py-6 text-xs text-[#52525B] bg-white border-b border-[#E4E4E7]">Đang tải danh sách phòng ban...</div>
        ) : departments.length === 0 ? (
          <div className="px-4 py-6 text-xs text-[#52525B] bg-white border-b border-[#E4E4E7]">Chưa có dữ liệu phòng ban.</div>
        ) : (
          <div className="overflow-x-auto border-b border-[#E4E4E7] bg-white">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#F9FAFB] border-b border-[#E4E4E7] text-[11px] font-bold text-[#52525B] uppercase">
                  <th className="py-2 px-3">Mã</th>
                  <th className="py-2 px-3">Phòng ban</th>
                  <th className="py-2 px-3">Trưởng phòng / Phụ trách</th>
                  <th className="py-2 px-3 text-right">Nhân sự</th>
                  <th className="py-2 px-3">Trạng thái</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E4E7]">
                {departments.map((dept) => {
                  const deptEngineers = engineers.filter(
                    (e) =>
                      e.departmentId === dept.id ||
                      (dept.id === 'dept-unassigned' && !e.departmentId && !e.departmentName) ||
                      (e.departmentName && e.departmentName.trim().toLowerCase() === dept.name.trim().toLowerCase())
                  );
                  const isExpanded = expandedDeptId === dept.id;
                  return (
                    <React.Fragment key={dept.id}>
                      <tr
                        onClick={() => setExpandedDeptId(isExpanded ? null : dept.id)}
                        className="hover:bg-[#F9FAFB] cursor-pointer"
                      >
                        <td className="py-2 px-3 font-sans tabular-nums text-[#52525B]">{dept.code || '—'}</td>
                        <td className="py-2 px-3 font-bold text-[#18181B]">{dept.name}</td>
                        <td className="py-2 px-3">
                          {dept.managerName ? (
                            <span className="font-semibold text-[#18181B]">{dept.managerName}</span>
                          ) : (
                            <span className="text-[#B45309] font-semibold">Chưa có trưởng phòng</span>
                          )}
                        </td>
                        <td className="py-2 px-3 text-right font-sans tabular-nums font-semibold text-[#18181B]">{deptEngineers.length}</td>
                        <td className="py-2 px-3">
                          <span className={`inline-flex items-center gap-1.5 text-[11px] font-semibold ${
                            dept.status === 'ACTIVE' ? 'text-[#15803D]' : 'text-[#52525B]'
                          }`}>
                            <span className={`w-1.5 h-1.5 rounded-full ${dept.status === 'ACTIVE' ? 'bg-[#15803D]' : 'bg-[#52525B]'}`} />
                            {dept.status === 'ACTIVE' ? 'Đang hoạt động' : 'Ngừng hoạt động'}
                          </span>
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr className="bg-[#F9FAFB]">
                          <td colSpan={5} className="px-3 py-1.5 text-[11px] text-[#52525B]">
                            {deptEngineers.length === 0
                              ? 'Chưa có nhân sự thuộc phòng ban này.'
                              : `Nhân sự (${deptEngineers.length}): ${deptEngineers.map((e) => `${e.name}${e.title ? ` (${e.title})` : ''}`).join(', ')}`}
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <SettingsGroupTitle title={`Chức danh đang sử dụng (${uniqueTitles.length})`} />
        <div className="bg-white border-b border-[#E4E4E7] px-4 py-3 flex flex-wrap gap-2">
          {uniqueTitles.length === 0 ? (
            <span className="text-xs text-[#52525B]">Chưa có dữ liệu chức danh nhân sự.</span>
          ) : (
            uniqueTitles.map(([title, count]) => (
              <span key={title} className="text-xs text-[#18181B] font-medium">
                {title} <strong className="font-sans tabular-nums text-[#2D4A6E]">({count})</strong>
              </span>
            ))
          )}
        </div>

        <SettingsGroupTitle title={`Cấp bậc phân quyền (${levels.length})`} />
        <div className="divide-y divide-slate-100 border-b border-slate-200 bg-white">
          {levels.map((lvl) => (
            <div key={lvl.id} className="px-4 py-2.5 flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-bold text-slate-800">{lvl.name}</div>
                <div className="text-[11px] text-slate-500">{lvl.description || lvl.defaultRoleName || 'Cấp quản trị hệ thống'}</div>
              </div>
              <span className="text-[11px] font-sans tabular-nums text-slate-600">
                {lvl.permissions.length} quyền
              </span>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (activeKey === 'app_permissions') {
    if (!canManageRoles) {
      return <AccessDeniedPanel message="Bạn không có quyền xem hoặc chỉnh sửa ma trận vai trò & phân quyền." />;
    }
    const currentLevel = levels.find((l) => l.id === activeLevelId) || levels[0];

    return (
      <div>
        <SettingsSectionHeader
          title="Vai trò & phân quyền"
          description="Quản lý danh sách vai trò, bộ quyền chi tiết theo nghiệp vụ và lịch sử thay đổi quyền."
          right={
            <button
              type="button"
              onClick={onStartCreateLevel}
              className="px-3 py-1.5 rounded-md text-xs font-bold text-white bg-[#932616] hover:bg-[#781D10] cursor-pointer"
            >
              + Thêm cấp vai trò
            </button>
          }
        />

        <div className="flex flex-col md:flex-row border-b border-[#E4E4E7] bg-white">
          {/* Danh sách vai trò bên trái */}
          <div className="w-full md:w-64 border-b md:border-b-0 md:border-r border-[#E4E4E7] bg-[#F9FAFB] divide-y divide-[#E4E4E7] shrink-0">
            {levels.map((lvl) => {
              const isActive = !isCreatingLevel && lvl.id === currentLevel?.id;
              return (
                <div
                  key={lvl.id}
                  onClick={() => {
                    onCancelEditLevel();
                    setActiveLevelId(lvl.id);
                  }}
                  className={`px-3 py-2.5 cursor-pointer border-l-2 flex items-center justify-between gap-2 ${
                    isActive ? 'border-l-[#932616] bg-white' : 'border-l-transparent hover:bg-[#F9FAFB]'
                  }`}
                >
                  <div className="min-w-0">
                    <div className={`text-xs font-bold truncate ${isActive ? 'text-[#932616]' : 'text-[#18181B]'}`}>{lvl.name}</div>
                    <div className="text-[11px] text-[#52525B] font-sans tabular-nums">{lvl.permissions.length} quyền</div>
                  </div>
                  {!lvl.isBuiltin && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteLevel(lvl);
                      }}
                      className="text-slate-500 hover:text-rose-600 p-1 cursor-pointer"
                      title="Xóa vai trò"
                    >
                      <span className="material-symbols-outlined text-sm">delete</span>
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {/* Chi tiết quyền bên phải */}
          <div className="flex-1 p-4 space-y-3">
            {isCreatingLevel || isEditingLevel ? (
              <form onSubmit={onSaveRoleLevel} className="space-y-3">
                <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                  <span className="text-xs font-extrabold text-slate-900">
                    {isCreatingLevel ? 'Tạo vai trò / cấp mới' : `Chỉnh sửa: ${formLevelName}`}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={onCancelEditLevel}
                      className="px-2.5 py-1 text-xs font-semibold text-slate-600 border border-slate-300 rounded bg-white cursor-pointer"
                    >
                      Hủy
                    </button>
                    <button
                      type="submit"
                      disabled={savingLevel}
                      className="px-3 py-1 text-xs font-bold text-white bg-[#932616] hover:bg-[#781D10] rounded-md cursor-pointer disabled:opacity-50"
                    >
                      {savingLevel ? 'Đang lưu...' : 'Lưu Cloud'}
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                  <input
                    type="text"
                    required
                    value={formLevelName}
                    onChange={(e) => setFormLevelName(e.target.value)}
                    placeholder="Tên vai trò..."
                    className="h-8 px-2.5 border border-slate-300 rounded text-xs font-semibold"
                  />
                  <input
                    type="text"
                    value={formLevelRole}
                    onChange={(e) => setFormLevelRole(e.target.value)}
                    placeholder="Chức danh gợi ý..."
                    className="h-8 px-2.5 border border-slate-300 rounded text-xs"
                  />
                  <input
                    type="text"
                    value={formLevelDesc}
                    onChange={(e) => setFormLevelDesc(e.target.value)}
                    placeholder="Mô tả ngắn..."
                    className="h-8 px-2.5 border border-slate-300 rounded text-xs"
                  />
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 max-h-[420px] overflow-y-auto pr-1">
                  {permissionGroups.map((grp) => (
                    <div key={grp.title} className="border border-slate-200 rounded p-2.5 space-y-1">
                      <div className="text-[11px] font-bold text-slate-700 uppercase border-b border-slate-100 pb-1">{grp.title}</div>
                      {grp.items.map((item) => {
                        const checked = formLevelPerms.includes(item.key);
                        return (
                          <label key={item.key} className="flex items-center gap-2 text-xs text-slate-700 py-0.5 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) => {
                                if (e.target.checked) {
                                  setFormLevelPerms((prev) => Array.from(new Set([...prev, item.key])));
                                } else {
                                  setFormLevelPerms((prev) => prev.filter((k) => k !== item.key));
                                }
                              }}
                              className="rounded border-[#D4D4D8] accent-[#932616]"
                            />
                            <span>{item.label}</span>
                          </label>
                        );
                      })}
                    </div>
                  ))}
                </div>
              </form>
            ) : currentLevel ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                  <div>
                    <div className="text-sm font-extrabold text-slate-900">{currentLevel.name}</div>
                    <div className="text-xs text-slate-500">{currentLevel.description || 'Bộ quyền nghiệp vụ'}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onStartEditLevel(currentLevel)}
                    className="px-3 py-1.5 text-xs font-bold text-[#18181B] border border-[#D4D4D8] rounded-md bg-white hover:bg-[#F9FAFB] cursor-pointer"
                  >
                    Chỉnh sửa quyền
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {permissionGroups.map((grp) => {
                    const activeItems = grp.items.filter((i) => currentLevel.permissions.includes(i.key));
                    return (
                      <div key={grp.title} className="border border-[#D4D4D8] rounded-md p-2.5 space-y-1">
                        <div className="flex items-center justify-between border-b border-[#E4E4E7] pb-1">
                          <span className="text-[11px] font-bold text-[#18181B] uppercase">{grp.title}</span>
                          <span className="text-[11px] font-sans tabular-nums text-[#52525B]">{activeItems.length}/{grp.items.length}</span>
                        </div>
                        {grp.items.map((item) => {
                          const has = currentLevel.permissions.includes(item.key);
                          return (
                            <div key={item.key} className={`flex items-center gap-1.5 text-[11px] ${has ? 'text-[#18181B] font-medium' : 'text-[#52525B]/60'}`}>
                              <span className={`material-symbols-outlined text-[14px] ${has ? 'text-[#932616]' : 'text-[#D4D4D8]'}`}>
                                {has ? 'check_circle' : 'remove'}
                              </span>
                              <span>{item.label}</span>
                            </div>
                          );
                        })}
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </div>
        </div>

        <SettingsGroupTitle title="Ủy quyền & Lịch sử thay đổi quyền" />
        <div className="divide-y divide-slate-100 border-b border-slate-200 bg-white">
          <FlatSettingRow
            icon="assignment_ind"
            title="Ủy quyền có thời hạn"
            description="Cho phép ủy quyền tạm thời theo khoảng ngày khi quản lý vắng mặt."
            control={<DevelopingBadge />}
          />
          {roleHistoryLogs.length === 0 ? (
            <div className="px-4 py-3 text-xs text-slate-500">Chưa có lịch sử thay đổi phân quyền được ghi nhận.</div>
          ) : (
            roleHistoryLogs.map((log: any, idx: number) => (
              <div key={log.id || idx} className="px-4 py-2 flex items-center justify-between gap-3 text-xs">
                <span className="text-slate-700 truncate">{log.action}</span>
                <span className="text-[11px] text-slate-500 shrink-0 font-sans tabular-nums">{log.user} • {log.timestamp}</span>
              </div>
            ))
          )}
        </div>
      </div>
    );
  }

  // app_approvals: Quy trình phê duyệt
  if (!canManageApprovals) {
    return <AccessDeniedPanel message="Chỉ Lãnh đạo hoặc Quản trị công ty mới có quyền cấu hình quy trình phê duyệt." />;
  }

  return (
    <div>
      <SettingsSectionHeader
        title="Quy trình phê duyệt"
        description="Thiết lập tuyến kiểm tra, phê duyệt cấp quỹ, quy tắc chống tự duyệt và kế toán mặc định."
        right={<SyncStatusBadge saving={savingCompanySettings} syncedAt={companySettings.updatedAt} error={companySettingsError} />}
      />

      <SettingsGroupTitle title="Tuyến duyệt yêu cầu cấp quỹ & chi phí" />
      <div className="divide-y divide-slate-100 border-b border-slate-200">
        <FlatSettingRow
          icon="fast_forward"
          title="Cho phép Lãnh đạo duyệt trực tiếp (bỏ qua bước kiểm tra)"
          description="Khi bật, Lãnh đạo có thể duyệt ngay mà không cần chờ Người kiểm tra xác nhận."
          control={
            <FlatToggle
              checked={companySettings.allowDirectFundApproval}
              disabled={savingCompanySettings}
              ariaLabel="Cho phép duyệt trực tiếp"
              onChange={(next) =>
                onUpdateCompanySettings(
                  { allowDirectFundApproval: next },
                  `${next ? 'BẬT' : 'TẮT'} cấu hình Cho phép Lãnh đạo duyệt trực tiếp cấp quỹ`
                )
              }
            />
          }
        />
        <FlatSettingRow
          icon="supervisor_account"
          title="Cho phép Người kiểm tra kiêm nhiệm Người duyệt"
          description="Mặc định tắt để tách bạch kiểm tra và phê duyệt; bật khi công ty cần kiêm nhiệm."
          control={
            <FlatToggle
              checked={companySettings.allowDualCheckerReviewerRole}
              disabled={savingCompanySettings}
              ariaLabel="Cho phép kiêm nhiệm kiểm tra và duyệt"
              onChange={(next) =>
                onUpdateCompanySettings(
                  { allowDualCheckerReviewerRole: next },
                  `${next ? 'BẬT' : 'TẮT'} cấu hình Người kiểm tra kiêm Người duyệt cấp quỹ`
                )
              }
            />
          }
        />
        <FlatSettingRow
          icon="block"
          title="Chặn người tạo tự duyệt phiếu của chính mình"
          description="Ngăn người lập đề nghị tự thực hiện bước phê duyệt trên cùng một phiếu."
          control={
            <FlatToggle
              checked={companySettings.blockSelfApproval}
              disabled={savingCompanySettings}
              ariaLabel="Chặn tự duyệt"
              onChange={(next) =>
                onUpdateCompanySettings(
                  { blockSelfApproval: next },
                  `${next ? 'BẬT' : 'TẮT'} quy tắc Chặn người tạo tự duyệt`
                )
              }
            />
          }
        />
        <FlatSettingRow
          icon="account_balance_wallet"
          title="Kế toán phụ trách chuyển khoản mặc định"
          description="Tự động gán kế toán xử lý chi tiền khi nhân viên tạo yêu cầu cấp quỹ."
          control={
            <CustomSelect
              variant="admin"
              value={companySettings.defaultAccountantId || ''}
              disabled={savingCompanySettings}
              onChange={(e) => {
                const selectedId = e.target.value;
                const eng = engineers.find((item) => item.id === selectedId);
                onUpdateCompanySettings(
                  { defaultAccountantId: selectedId, defaultAccountantName: eng?.name || '' },
                  `Cập nhật Kế toán phụ trách mặc định: ${eng?.name || 'Để trống'}`
                );
              }}
              className="w-64 h-9 text-xs font-semibold"
            >
              <option value="">-- Chọn khi duyệt --</option>
              {engineers
                .filter((eng) => !eng.isLocked && !(eng as any).is_locked)
                .map((eng) => (
                  <option key={eng.id} value={eng.id}>
                    {eng.name} ({eng.title || eng.role || 'Nhân sự'})
                  </option>
                ))}
            </CustomSelect>
          }
        />
        <FlatSettingRow
          icon="event_repeat"
          title="Người thay thế có thời hạn khi người duyệt nghỉ"
          description="Tự động chuyển tuyến duyệt sang người được ủy quyền trong kỳ nghỉ."
          control={<DevelopingBadge />}
        />
      </div>

      <SettingsGroupTitle title="Lịch sử thay đổi quy trình phê duyệt" />
      <div className="divide-y divide-slate-100 border-b border-slate-200 bg-white">
        {approvalHistoryLogs.length === 0 ? (
          <div className="px-4 py-3 text-xs text-slate-500">Chưa có ghi nhận thay đổi quy trình phê duyệt.</div>
        ) : (
          approvalHistoryLogs.map((log: any, idx: number) => (
            <div key={log.id || idx} className="px-4 py-2 flex items-center justify-between gap-3 text-xs">
              <span className="text-slate-700 truncate">{log.action}</span>
              <span className="text-[11px] text-slate-500 shrink-0 font-sans tabular-nums">{log.user} • {log.timestamp}</span>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
