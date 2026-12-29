import React, { useMemo, useState } from 'react';
import { Permission } from '../../types';
import { useRoleLevelStore, CustomRoleLevel } from '../../services/roleLevelStore';
import { useAuthStore } from '../../services/authStore';
import {
  ALL_PERMISSION_GROUPS,
  PermissionActionType,
  ROLE_TEMPLATES,
} from '../../utils/permissionCatalog';

interface AdminRoleMatrixPanelProps {
  onToast: (msg: string, type?: 'success' | 'info' | 'warning' | 'error') => void;
}

const ACTION_COLUMNS: { type: PermissionActionType; label: string }[] = [
  { type: 'view', label: 'Xem' },
  { type: 'create', label: 'Thêm' },
  { type: 'edit', label: 'Sửa' },
  { type: 'delete', label: 'Xóa' },
  { type: 'approve', label: 'Duyệt / NT' },
  { type: 'import', label: 'Import' },
  { type: 'export', label: 'Xuất' },
  { type: 'sign', label: 'Ký số' },
];

export const AdminRoleMatrixPanel: React.FC<AdminRoleMatrixPanelProps> = ({ onToast }) => {
  const user = useAuthStore((s) => s.user);
  const { levels, saveLevelsToCloud } = useRoleLevelStore();
  const [selectedRoleId, setSelectedRoleId] = useState<string>(() => levels[0]?.id || 'level1');
  const [viewMode, setViewMode] = useState<'matrix' | 'detailed'>('matrix');
  const [saving, setSaving] = useState(false);
  const [newRoleName, setNewRoleName] = useState('');
  const [selectedTemplateId, setSelectedTemplateId] = useState('');

  const activeRole = useMemo(
    () => levels.find((l) => l.id === selectedRoleId) || levels[0],
    [levels, selectedRoleId]
  );

  const updateRolePermissions = async (nextPerms: Permission[]) => {
    if (!activeRole) return;
    const nextLevels = levels.map((l) =>
      l.id === activeRole.id ? { ...l, permissions: nextPerms } : l
    );
    setSaving(true);
    try {
      await saveLevelsToCloud(nextLevels, user?.name || user?.username || 'Admin');
    } catch (err: any) {
      onToast(err?.message || 'Lỗi khi lưu ma trận phân quyền!', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleSinglePerm = (perm: Permission) => {
    if (!activeRole) return;
    const cur = activeRole.permissions || [];
    const next = cur.includes(perm) ? cur.filter((p) => p !== perm) : [...cur, perm];
    void updateRolePermissions(next);
  };

  const handleToggleCellAction = (moduleKey: string, actionType: PermissionActionType) => {
    if (!activeRole) return;
    const grp = ALL_PERMISSION_GROUPS.find((g) => g.moduleKey === moduleKey);
    if (!grp) return;
    const targetKeys = grp.items.filter((i) => i.actionType === actionType).map((i) => i.key);
    if (targetKeys.length === 0) return;
    const cur = new Set(activeRole.permissions || []);
    const allChecked = targetKeys.every((k) => cur.has(k));
    if (allChecked) {
      targetKeys.forEach((k) => cur.delete(k));
    } else {
      targetKeys.forEach((k) => cur.add(k));
    }
    void updateRolePermissions(Array.from(cur));
  };

  const handleApplyTemplateToRole = async (tplId: string) => {
    if (!activeRole || !tplId) return;
    const tpl = ROLE_TEMPLATES.find((t) => t.id === tplId);
    if (!tpl) return;
    await updateRolePermissions([...tpl.permissions]);
    onToast(`Đã áp dụng bộ quyền mẫu "${tpl.name}" cho "${activeRole.name}".`, 'success');
  };

  const handleCreateCustomRole = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newRoleName.trim();
    if (!trimmed) return;
    const tpl = ROLE_TEMPLATES.find((t) => t.id === selectedTemplateId) || ROLE_TEMPLATES[4];
    const newId = `role_${Date.now()}`;
    const newRole: CustomRoleLevel = {
      id: newId,
      level: tpl.defaultLevel,
      name: trimmed,
      description: `Khởi tạo từ mẫu ${tpl.name}`,
      defaultRoleName: tpl.title,
      permissions: [...tpl.permissions],
      isBuiltin: false,
    };
    const nextLevels = [...levels, newRole];
    setSaving(true);
    try {
      await saveLevelsToCloud(nextLevels, user?.name || user?.username || 'Admin');
      setSelectedRoleId(newId);
      setNewRoleName('');
      onToast(`Đã thêm vai trò "${trimmed}".`, 'success');
    } catch (err: any) {
      onToast(err?.message || 'Lỗi khi tạo vai trò mới!', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-sm font-extrabold text-slate-900 uppercase tracking-tight flex items-center gap-2">
              <span className="material-symbols-outlined text-[#002060] text-[18px]">admin_panel_settings</span>
              <span>Ma trận Phân quyền Chi tiết theo Vai trò</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Cấu hình chi tiết quyền Xem, Thêm, Sửa, Xóa, Duyệt/Nghiệm thu, Import, Xuất báo cáo và Ký số cho từng vai trò doanh nghiệp.
            </p>
          </div>
          <div className="inline-flex border border-slate-200 bg-slate-50 p-0.5 shrink-0">
            <button
              type="button"
              onClick={() => setViewMode('matrix')}
              className={`min-h-[40px] sm:min-h-0 px-2.5 py-1 text-xs font-bold cursor-pointer ${
                viewMode === 'matrix' ? 'bg-white text-[#002060] shadow-2xs' : 'text-slate-600'
              }`}
            >
              Ma trận hành động
            </button>
            <button
              type="button"
              onClick={() => setViewMode('detailed')}
              className={`min-h-[40px] sm:min-h-0 px-2.5 py-1 text-xs font-bold cursor-pointer ${
                viewMode === 'detailed' ? 'bg-white text-[#002060] shadow-2xs' : 'text-slate-600'
              }`}
            >
              Chi tiết từng quyền
            </button>
          </div>
        </div>

        {/* Role selector + Quick create from template */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 pt-2 border-t border-slate-100">
          <div className="lg:col-span-5 flex flex-wrap gap-1.5 items-center">
            {levels.map((lvl) => (
              <button
                key={lvl.id}
                type="button"
                onClick={() => setSelectedRoleId(lvl.id)}
                className={`min-h-[40px] sm:min-h-0 px-2.5 py-1.5 border text-xs font-bold cursor-pointer transition-colors ${
                  activeRole?.id === lvl.id
                    ? 'border-[#002060] bg-[#002060] text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                {lvl.name} ({(lvl.permissions || []).length})
              </button>
            ))}
          </div>

          <form onSubmit={handleCreateCustomRole} className="lg:col-span-7 flex flex-wrap items-center sm:justify-end gap-2">
            <select
              value={selectedTemplateId}
              onChange={(e) => {
                const v = e.target.value;
                setSelectedTemplateId(v);
                if (v) void handleApplyTemplateToRole(v);
              }}
              className="w-full sm:w-auto h-10 sm:h-8 px-2 border border-slate-200 bg-white text-xs font-semibold text-slate-700"
              title="Áp dụng bộ quyền mẫu cho vai trò đang chọn"
            >
              <option value="">-- Áp dụng nhanh từ 7 vai trò mẫu --</option>
              {ROLE_TEMPLATES.map((t) => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </select>
            <input
              type="text"
              value={newRoleName}
              onChange={(e) => setNewRoleName(e.target.value)}
              placeholder="Tên vai trò mới..."
              className="flex-1 sm:flex-none h-10 sm:h-8 px-2.5 border border-slate-200 text-xs sm:w-40 focus:outline-none focus:border-[#002060]"
            />
            <button
              type="submit"
              disabled={!newRoleName.trim() || saving}
              className="h-10 sm:h-8 px-3 border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-800 cursor-pointer disabled:opacity-50"
            >
              + Thêm vai trò
            </button>
          </form>
        </div>
      </div>

      {/* Matrix / Detailed view */}
      {activeRole && viewMode === 'matrix' && (
        <div className="bg-white border border-slate-200 overflow-x-auto custom-scrollbar">
          <table className="w-full text-xs border-collapse min-w-[760px]">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-600 uppercase">
                <th className="py-2.5 px-3 text-left">Phân hệ / Module</th>
                {ACTION_COLUMNS.map((col) => (
                  <th key={col.type} className="py-2.5 px-2 text-center w-20">{col.label}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {ALL_PERMISSION_GROUPS.map((grp) => {
                const activePerms = new Set(activeRole.permissions || []);
                return (
                  <tr key={grp.moduleKey} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-3 font-bold text-slate-800">{grp.title}</td>
                    {ACTION_COLUMNS.map((col) => {
                      const items = grp.items.filter((i) => i.actionType === col.type);
                      if (items.length === 0) {
                        return (
                          <td key={col.type} className="py-2.5 px-2 text-center text-slate-300">—</td>
                        );
                      }
                      const checkedCount = items.filter((i) => activePerms.has(i.key)).length;
                      const allChecked = checkedCount === items.length;
                      const partial = checkedCount > 0 && !allChecked;
                      return (
                        <td key={col.type} className="py-2.5 px-2 text-center">
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => handleToggleCellAction(grp.moduleKey, col.type)}
                            className={`inline-flex items-center justify-center min-w-[44px] h-10 sm:h-6 px-1.5 border text-[11px] font-mono font-bold cursor-pointer ${
                              allChecked
                                ? 'bg-[#002060] text-white border-[#002060]'
                                : partial
                                ? 'bg-slate-100 text-[#002060] border-[#002060]'
                                : 'bg-white text-slate-400 border-slate-200 hover:border-slate-300'
                            }`}
                            title={items.map((i) => i.label).join('\n')}
                          >
                            {checkedCount}/{items.length}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {activeRole && viewMode === 'detailed' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {ALL_PERMISSION_GROUPS.map((grp) => (
            <div key={grp.moduleKey} className="bg-white border border-slate-200 p-3 space-y-2">
              <div className="text-xs font-extrabold text-[#002060] border-b border-slate-100 pb-1.5">
                {grp.title}
              </div>
              <div className="space-y-1.5">
                {grp.items.map((item) => {
                  const checked = (activeRole.permissions || []).includes(item.key);
                  return (
                    <label key={item.key} className="min-h-[40px] sm:min-h-0 flex items-center justify-between gap-2 text-xs cursor-pointer hover:bg-slate-50 px-1 py-0.5">
                      <span className="text-slate-700">{item.label}</span>
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={saving}
                        onChange={() => handleToggleSinglePerm(item.key)}
                        className="w-3.5 h-3.5 accent-[#002060] cursor-pointer"
                      />
                    </label>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
