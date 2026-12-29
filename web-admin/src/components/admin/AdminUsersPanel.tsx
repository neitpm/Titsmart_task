import React, { useEffect, useMemo, useState } from 'react';
import { Engineer, Permission } from '../../types';
import { supabase } from '../../lib/supabase';
import { useAuthStore } from '../../services/authStore';
import { useRealtimeStore } from '../../services/realtimeStore';
import { useDepartmentStore } from '../../services/departmentStore';
import { useRoleLevelStore } from '../../services/roleLevelStore';
import { getUserRankLevel, isTechnicalAdminUser } from '../../utils/taskPermission';
import {
  ALL_PERMISSION_GROUPS,
  ROLE_TEMPLATES,
  normalizePermissions,
} from '../../utils/permissionCatalog';
import { Modal } from '../common/Modal';
import { ConfirmModal } from '../common/ConfirmModal';

interface AdminUsersPanelProps {
  onToast: (msg: string, type?: 'success' | 'info' | 'warning' | 'error') => void;
}

export const AdminUsersPanel: React.FC<AdminUsersPanelProps> = ({ onToast }) => {
  const currentUser = useAuthStore((s) => s.user);
  const engineers = useRealtimeStore((s) => s.engineers || []);
  const projects = useRealtimeStore((s) => s.projects || []);
  const fetchEngineers = useRealtimeStore((s) => s.fetchEngineers);
  const createEngineer = useRealtimeStore((s) => s.createEngineer);
  const updateEngineer = useRealtimeStore((s) => s.updateEngineer);
  const deleteEngineer = useRealtimeStore((s) => s.deleteEngineer);
  const syncEngineerAuth = useRealtimeStore((s) => s.syncEngineerAuth);
  const updateProject = useRealtimeStore((s) => s.updateProject);
  const departments = useDepartmentStore((s) => s.departments || []);
  const levels = useRoleLevelStore((s) => s.levels || []);

  const [refreshing, setRefreshing] = useState(false);
  const [userToDelete, setUserToDelete] = useState<Engineer | null>(null);

  useEffect(() => {
    void fetchEngineers();
  }, [fetchEngineers]);

  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('ALL');
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'LOCKED'>('ALL');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<Engineer | null>(null);
  const [saving, setSaving] = useState(false);
  const [showCustomPerms, setShowCustomPerms] = useState(false);

  // Form state
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [selectedTemplateId, setSelectedTemplateId] = useState('ENGINEER');
  const [roleTitle, setRoleTitle] = useState('Kỹ sư hiện trường');
  const [departmentId, setDepartmentId] = useState('');
  const [roleLevelId, setRoleLevelId] = useState('level3');
  const [dataScope, setDataScope] = useState<'company' | 'assigned'>('assigned');
  const [projectCodes, setProjectCodes] = useState<string[]>([]);
  const [permissions, setPermissions] = useState<Permission[]>([]);
  const [isLocked, setIsLocked] = useState(false);

  // Lọc bỏ tài khoản System Admin kỹ thuật khỏi danh sách người dùng cuối
  const businessUsers = useMemo(
    () => engineers.filter((e) => !isTechnicalAdminUser(e)),
    [engineers]
  );

  const uniqueRoles = useMemo(
    () => Array.from(new Set(businessUsers.map((u) => String(u.role || u.title || '').trim()).filter(Boolean))),
    [businessUsers]
  );

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return businessUsers.filter((u) => {
      const locked = Boolean(u.isLocked || (u as any).is_locked);
      if (statusFilter === 'ACTIVE' && locked) return false;
      if (statusFilter === 'LOCKED' && !locked) return false;
      if (roleFilter !== 'ALL' && String(u.role || u.title || '').trim() !== roleFilter) return false;
      if (deptFilter !== 'ALL' && u.departmentId !== deptFilter) return false;
      if (q) {
        const hay = `${u.name || ''} ${u.username || ''} ${u.email || ''} ${u.phone || ''} ${u.role || ''} ${u.departmentName || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [businessUsers, search, roleFilter, deptFilter, statusFilter]);

  const applyTemplate = (tplId: string) => {
    setSelectedTemplateId(tplId);
    const tpl = ROLE_TEMPLATES.find((t) => t.id === tplId);
    if (!tpl) return;
    setRoleTitle(tpl.title);
    setDataScope(tpl.dataScope);
    const matchedLvl = levels.find((l) => Number(l.level) === tpl.defaultLevel);
    if (matchedLvl) setRoleLevelId(matchedLvl.id);
    else setRoleLevelId(`level${tpl.defaultLevel}`);
    setPermissions([...tpl.permissions]);
  };

  const openCreateModal = () => {
    setEditingUser(null);
    setName('');
    setUsername('');
    setEmail('');
    setPhone('');
    setPassword('');
    setDepartmentId('');
    setProjectCodes([]);
    setIsLocked(false);
    setShowCustomPerms(false);
    applyTemplate('ENGINEER');
    setModalOpen(true);
  };

  const openEditModal = (u: Engineer) => {
    setEditingUser(u);
    setName(u.name || '');
    setUsername(u.username || '');
    setEmail(u.email || '');
    setPhone(u.phone || '');
    setPassword('');
    setRoleTitle(u.role || u.title || 'Nhân viên');
    setDepartmentId(u.departmentId || '');
    const lvlNum = getUserRankLevel(u);
    const matchedLvl = levels.find((l) => l.id === (u as any).roleLevel || Number(l.level) === lvlNum);
    setRoleLevelId(matchedLvl?.id || (u as any).roleLevel || `level${Math.min(3, Math.max(1, lvlNum))}`);
    const normalizedPerms = normalizePermissions(u.permissions);
    setPermissions(normalizedPerms);
    setDataScope(normalizedPerms.includes('VIEW_ALL_TASKS') || lvlNum === 1 ? 'company' : 'assigned');
    setProjectCodes(Array.isArray(u.projectCodes) ? [...u.projectCodes] : []);
    setIsLocked(Boolean(u.isLocked || (u as any).is_locked));
    setSelectedTemplateId('');
    setShowCustomPerms(false);
    setModalOpen(true);
  };

  const togglePermission = (perm: Permission) => {
    setPermissions((prev) =>
      prev.includes(perm) ? prev.filter((p) => p !== perm) : [...prev, perm]
    );
  };

  const handleScopeChange = (scope: 'company' | 'assigned') => {
    setDataScope(scope);
    setPermissions((prev) => {
      if (scope === 'company') {
        return prev.includes('VIEW_ALL_TASKS') ? prev : [...prev, 'VIEW_ALL_TASKS'];
      }
      return prev.filter((p) => p !== 'VIEW_ALL_TASKS');
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      onToast('Vui lòng nhập họ tên nhân sự.', 'warning');
      return;
    }
    if (!editingUser && (!username.trim() || !password.trim())) {
      onToast('Tài khoản mới cần có Tên đăng nhập và Mật khẩu.', 'warning');
      return;
    }

    setSaving(true);
    try {
      const deptObj = departments.find((d) => d.id === departmentId);
      const finalPerms = normalizePermissions(
        dataScope === 'company' && !permissions.includes('VIEW_ALL_TASKS')
          ? [...permissions, 'VIEW_ALL_TASKS']
          : permissions
      );

      if (editingUser) {
        const updatePayload: any = {
          name: name.trim(),
          email: email.trim(),
          phone: phone.trim(),
          title: roleTitle.trim(),
          role: roleTitle.trim(),
          roleLevel: roleLevelId,
          isLocked,
          departmentId: deptObj?.id || null,
          departmentCode: deptObj?.code || '',
          departmentName: deptObj?.name || '',
          projectCodes: dataScope === 'assigned' ? projectCodes : [],
          permissions: finalPerms,
        };
        if (username.trim()) updatePayload.username = username.trim();
        if (password.trim()) updatePayload.password = password.trim();

        await updateEngineer(editingUser.id, updatePayload);
        onToast(`Đã cập nhật tài khoản "${name.trim()}".`, 'success');
      } else {
        const cleanUsername = username.trim();
        const effectiveEmail = email.trim() || `${cleanUsername.toLowerCase()}@titsmart.vn`;
        const created = await createEngineer({
          name: name.trim(),
          username: cleanUsername,
          password: password.trim(),
          email: effectiveEmail,
          phone: phone.trim(),
          title: roleTitle.trim(),
          role: roleTitle.trim(),
          roleLevel: roleLevelId,
          isLocked,
          departmentId: deptObj?.id,
          departmentCode: deptObj?.code,
          departmentName: deptObj?.name,
          projectCodes: dataScope === 'assigned' ? projectCodes : [],
          permissions: finalPerms,
        } as any);
        // Tự động đồng bộ Auth user + app_metadata.company_id qua Edge Function ngay khi tạo nhân sự
        if (created?.id) {
          await syncEngineerAuth(created, password.trim()).catch(() => {});
        }
        onToast(`Đã tạo tài khoản người dùng "${name.trim()}".`, 'success');
      }
      setModalOpen(false);
    } catch (err: any) {
      onToast(err?.message || 'Lỗi khi lưu tài khoản người dùng!', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleLock = async (u: Engineer) => {
    const nextLocked = !(u.isLocked || (u as any).is_locked);
    try {
      const { error: rpcErr } = await supabase.rpc('set_engineer_lock_status', {
        p_engineer_id: u.id,
        p_locked: nextLocked,
      });
      if (!rpcErr) {
        await fetchEngineers();
      } else if (/Could not find the function|does not exist|PGRST202/i.test(String(rpcErr.message || ''))) {
        await updateEngineer(u.id, {
          name: u.name,
          isLocked: nextLocked,
        });
      } else {
        throw new Error(rpcErr.message);
      }
      onToast(
        nextLocked ? `Đã khóa tài khoản "${u.name}".` : `Đã mở khóa tài khoản "${u.name}".`,
        'info'
      );
    } catch (err: any) {
      onToast(err?.message || 'Không cập nhật được trạng thái khóa tài khoản.', 'error');
    }
  };

  const handleRefreshUsers = async () => {
    setRefreshing(true);
    try {
      await fetchEngineers();
      onToast('Đã làm mới danh sách tài khoản từ hệ thống.', 'info');
    } catch (err: any) {
      onToast(err?.message || 'Không thể tải lại danh sách tài khoản.', 'error');
    } finally {
      setRefreshing(false);
    }
  };

  const handleConfirmDelete = async () => {
    const target = userToDelete;
    if (!target) return;
    try {
      await deleteEngineer(target.id);
      const affectedProjects = projects.filter(
        (proj) =>
          (proj.members && proj.members.includes(target.id)) ||
          (proj.memberIds && proj.memberIds.includes(target.id))
      );
      if (affectedProjects.length > 0) {
        await Promise.all(
          affectedProjects.map((proj) =>
            updateProject(proj.id, {
              members: (proj.members || []).filter((m) => m !== target.id),
              memberIds: (proj.memberIds || []).filter((m) => m !== target.id),
            })
          )
        ).catch(() => {});
      }
      await fetchEngineers();
      onToast(`Đã xóa tài khoản "${target.name}" (${target.username || target.id}).`, 'info');
    } catch (err: any) {
      onToast(err?.message || 'Không thể xóa tài khoản người dùng.', 'error');
    } finally {
      setUserToDelete(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header & Filter */}
      <div className="bg-white border border-slate-200 p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-sm font-extrabold text-slate-900 uppercase tracking-tight flex items-center gap-2">
              <span className="material-symbols-outlined text-[#002060] text-[18px]">manage_accounts</span>
              <span>Quản lý Tài khoản Người dùng ({businessUsers.length})</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Tạo tài khoản nhân sự sử dụng ứng dụng, gán nhanh vai trò mẫu, phòng ban, cấp bậc và phạm vi dữ liệu.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleRefreshUsers()}
              disabled={refreshing}
              className="h-10 sm:h-8 px-3 border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <span className="material-symbols-outlined text-[15px]">refresh</span>
              <span>{refreshing ? 'Đang tải...' : 'Làm mới'}</span>
            </button>
            <button
              type="button"
              onClick={openCreateModal}
              className="h-10 sm:h-8 px-3.5 bg-[#002060] hover:bg-[#00184a] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <span className="material-symbols-outlined text-[15px]">person_add</span>
              <span>Tạo tài khoản mới</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 pt-2 border-t border-slate-100">
          <div className="relative">
            <span className="material-symbols-outlined text-[15px] text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2">search</span>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm tên, username, email, SĐT..."
              className="w-full h-10 sm:h-8 pl-8 pr-2.5 border border-slate-200 bg-slate-50 focus:bg-white text-xs focus:outline-none focus:border-[#002060]"
            />
          </div>
          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            className="h-10 sm:h-8 px-2.5 border border-slate-200 bg-white text-xs font-semibold text-slate-700 focus:outline-none focus:border-[#002060]"
          >
            <option value="ALL">Tất cả vai trò / chức danh</option>
            {uniqueRoles.map((r) => (
              <option key={r} value={r}>{r}</option>
            ))}
          </select>
          <select
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value)}
            className="h-10 sm:h-8 px-2.5 border border-slate-200 bg-white text-xs font-semibold text-slate-700 focus:outline-none focus:border-[#002060]"
          >
            <option value="ALL">Tất cả phòng ban</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>{d.name}</option>
            ))}
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as any)}
            className="h-10 sm:h-8 px-2.5 border border-slate-200 bg-white text-xs font-semibold text-slate-700 focus:outline-none focus:border-[#002060]"
          >
            <option value="ALL">Tất cả trạng thái</option>
            <option value="ACTIVE">Đang hoạt động</option>
            <option value="LOCKED">Đang khóa</option>
          </select>
        </div>
      </div>

      {/* Mobile Cards (< md) */}
      <div className="md:hidden bg-white border border-slate-200 divide-y divide-slate-200">
        {filteredUsers.length === 0 ? (
          <div className="py-8 px-4 text-center text-xs text-slate-500 italic">
            Không có tài khoản người dùng phù hợp.
          </div>
        ) : (
          filteredUsers.map((u) => {
            const locked = Boolean(u.isLocked || (u as any).is_locked);
            const lvl = getUserRankLevel(u);
            const permCount = normalizePermissions(u.permissions).length;
            return (
              <div key={u.id} className="p-3 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold text-slate-900 truncate">{u.name}</div>
                    <div className="text-[11px] font-mono text-slate-600 truncate">
                      {u.username || '—'} · {u.email || u.phone || 'Chưa có liên hệ'}
                    </div>
                  </div>
                  <span
                    className={`shrink-0 px-2 py-0.5 border text-[10px] font-bold ${
                      locked
                        ? 'bg-rose-50 text-rose-700 border-rose-200'
                        : 'bg-white text-emerald-700 border-slate-200'
                    }`}
                  >
                    {locked ? 'Đang khóa' : 'Đang hoạt động'}
                  </span>
                </div>
                <div className="text-[11px] text-slate-600 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span className="font-semibold text-slate-800">{u.role || u.title || 'Nhân viên'}</span>
                  <span>·</span>
                  <span>{u.departmentName || 'Chưa phân phòng'}</span>
                  <span>·</span>
                  <span className="font-mono">Cấp {lvl >= 99 ? 3 : lvl}</span>
                  <span>·</span>
                  <span className="font-mono">{permCount} quyền</span>
                </div>
                <div className="grid grid-cols-3 gap-1.5 pt-1">
                  <button
                    type="button"
                    onClick={() => openEditModal(u)}
                    className="h-10 px-2 border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-bold text-slate-700 cursor-pointer"
                  >
                    Sửa / Quyền
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleLock(u)}
                    className={`h-10 px-2 border text-[11px] font-bold cursor-pointer ${
                      locked
                        ? 'border-emerald-200 bg-white text-emerald-700 hover:bg-slate-50'
                        : 'border-rose-200 bg-white text-rose-700 hover:bg-rose-50'
                    }`}
                  >
                    {locked ? 'Mở khóa' : 'Khóa'}
                  </button>
                  {u.id !== currentUser?.id ? (
                    <button
                      type="button"
                      onClick={() => setUserToDelete(u)}
                      className="h-10 px-2 border border-slate-200 bg-white hover:bg-rose-50 text-rose-700 text-[11px] font-bold cursor-pointer"
                    >
                      Xóa
                    </button>
                  ) : (
                    <div />
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Desktop Table (>= md) */}
      <div className="hidden md:block bg-white border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto custom-scrollbar">
          <table className="w-full text-xs text-left border-collapse min-w-[780px]">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-600 uppercase">
                <th className="py-2.5 px-3">Người dùng</th>
                <th className="py-2.5 px-3">Username / Liên hệ</th>
                <th className="py-2.5 px-3">Vai trò &amp; Phòng ban</th>
                <th className="py-2.5 px-3 text-center">Cấp bậc</th>
                <th className="py-2.5 px-3 text-center">Quyền</th>
                <th className="py-2.5 px-3 text-center">Trạng thái</th>
                <th className="py-2.5 px-3 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredUsers.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-500 italic">
                    Không có tài khoản người dùng phù hợp.
                  </td>
                </tr>
              ) : (
                filteredUsers.map((u) => {
                  const locked = Boolean(u.isLocked || (u as any).is_locked);
                  const lvl = getUserRankLevel(u);
                  const permCount = normalizePermissions(u.permissions).length;
                  return (
                    <tr key={u.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-3 font-bold text-slate-900">{u.name}</td>
                      <td className="py-2.5 px-3">
                        <div className="font-mono text-slate-800">{u.username || '—'}</div>
                        <div className="text-[11px] text-slate-500">{u.email || u.phone || '—'}</div>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-semibold text-slate-800">{u.role || u.title || 'Nhân viên'}</div>
                        <div className="text-[11px] text-slate-500">{u.departmentName || 'Chưa phân phòng'}</div>
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono font-semibold text-slate-700">
                        Cấp {lvl >= 99 ? 3 : lvl}
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono text-slate-600">{permCount}</td>
                      <td className="py-2.5 px-3 text-center">
                        <span
                          className={`inline-block px-2 py-0.5 border text-[10.5px] font-bold ${
                            locked
                              ? 'bg-rose-50 text-rose-700 border-rose-200'
                              : 'bg-white text-emerald-700 border-slate-200'
                          }`}
                        >
                          {locked ? 'Đang khóa' : 'Đang hoạt động'}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap space-x-1.5">
                        <button
                          type="button"
                          onClick={() => openEditModal(u)}
                          className="px-2 py-1 border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-700 cursor-pointer"
                        >
                          Sửa / Phân quyền
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleLock(u)}
                          className={`px-2 py-1 border text-[11px] font-semibold cursor-pointer ${
                            locked
                              ? 'border-emerald-200 bg-white text-emerald-700 hover:bg-slate-50'
                              : 'border-rose-200 bg-white text-rose-700 hover:bg-rose-50'
                          }`}
                        >
                          {locked ? 'Mở khóa' : 'Khóa'}
                        </button>
                        {u.id !== currentUser?.id && (
                          <button
                            type="button"
                            onClick={() => setUserToDelete(u)}
                            className="px-2 py-1 border border-slate-200 bg-white hover:bg-rose-50 hover:border-rose-200 text-rose-700 text-[11px] font-semibold cursor-pointer"
                          >
                            Xóa
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <ConfirmModal
        isOpen={Boolean(userToDelete)}
        onClose={() => setUserToDelete(null)}
        onConfirm={() => void handleConfirmDelete()}
        title="Xác nhận xóa tài khoản"
        icon="person_remove"
        isDestructive
        confirmText="Xóa tài khoản"
        message={
          userToDelete ? (
            <span>
              Bạn có chắc chắn muốn xóa tài khoản <strong>{userToDelete.name}</strong>{' '}
              (<code className="font-mono text-xs">{userToDelete.username || userToDelete.id}</code>)?
              Hành động này sẽ gỡ tài khoản khỏi danh sách nhân sự và các dự án liên quan.
            </span>
          ) : (
            ''
          )
        }
      />

      {/* Create / Edit Modal */}
      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingUser ? `Cập nhật tài khoản: ${editingUser.name}` : 'Tạo tài khoản Người dùng mới'}
        icon="person_add"
        size="xl"
        mobileSheet
      >
        <form onSubmit={handleSave} className="p-4 space-y-4 text-xs max-h-[78vh] overflow-y-auto custom-scrollbar">
          {/* Chọn nhanh Vai trò mẫu */}
          <div className="p-3 border border-slate-200 bg-slate-50 space-y-2">
            <label className="block text-[11px] font-bold text-[#002060] uppercase">
              Chọn nhanh Vai trò mẫu (tự động điền Chức danh, Cấp bậc &amp; Bộ quyền)
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {ROLE_TEMPLATES.map((tpl) => {
                const active = selectedTemplateId === tpl.id;
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => applyTemplate(tpl.id)}
                    className={`p-2 text-left border transition-colors cursor-pointer ${
                      active
                        ? 'border-[#002060] bg-white ring-1 ring-[#002060]'
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <div className="font-bold text-slate-900">{tpl.name}</div>
                    <div className="text-[10.5px] text-slate-500 mt-0.5 line-clamp-2">{tpl.description}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Thông tin tài khoản */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-slate-700 mb-1">Họ và tên *</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                className="w-full h-8 px-2.5 border border-slate-200 focus:outline-none focus:border-[#002060]"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Tên đăng nhập (Username) *</label>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required={!editingUser}
                className="w-full h-8 px-2.5 border border-slate-200 font-mono focus:outline-none focus:border-[#002060]"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">
                {editingUser ? 'Mật khẩu mới (để trống nếu giữ nguyên)' : 'Mật khẩu đăng nhập *'}
              </label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required={!editingUser}
                placeholder={editingUser ? '••••••••' : 'Nhập mật khẩu'}
                className="w-full h-8 px-2.5 border border-slate-200 focus:outline-none focus:border-[#002060]"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Chức danh / Vai trò</label>
              <input
                type="text"
                value={roleTitle}
                onChange={(e) => setRoleTitle(e.target.value)}
                className="w-full h-8 px-2.5 border border-slate-200 focus:outline-none focus:border-[#002060]"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Email</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full h-8 px-2.5 border border-slate-200 focus:outline-none focus:border-[#002060]"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Số điện thoại</label>
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full h-8 px-2.5 border border-slate-200 focus:outline-none focus:border-[#002060]"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Phòng ban</label>
              <select
                value={departmentId}
                onChange={(e) => setDepartmentId(e.target.value)}
                className="w-full h-8 px-2 border border-slate-200 bg-white focus:outline-none focus:border-[#002060]"
              >
                <option value="">-- Chưa phân phòng --</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>{d.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Cấp bậc phê duyệt</label>
              <select
                value={roleLevelId}
                onChange={(e) => setRoleLevelId(e.target.value)}
                className="w-full h-8 px-2 border border-slate-200 bg-white focus:outline-none focus:border-[#002060]"
              >
                {levels.map((l) => (
                  <option key={l.id} value={l.id}>{l.name}</option>
                ))}
              </select>
            </div>
          </div>

          {/* Phạm vi dữ liệu */}
          <div className="p-3 border border-slate-200 bg-white space-y-2">
            <div className="font-bold text-slate-800">Phạm vi dữ liệu</div>
            <div className="flex flex-wrap gap-4">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="radio"
                  checked={dataScope === 'company'}
                  onChange={() => handleScopeChange('company')}
                  className="accent-[#002060]"
                />
                <span className="font-semibold text-slate-700">Xem toàn công ty</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="radio"
                  checked={dataScope === 'assigned'}
                  onChange={() => handleScopeChange('assigned')}
                  className="accent-[#002060]"
                />
                <span className="font-semibold text-slate-700">Chỉ các dự án được giao</span>
              </label>
            </div>
            {dataScope === 'assigned' && projects.length > 0 && (
              <div className="pt-2 border-t border-slate-100">
                <div className="text-[11px] font-semibold text-slate-500 mb-1.5">
                  Chọn dự án được phép truy cập ({projectCodes.length} đã chọn):
                </div>
                <div className="max-h-28 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1 border border-slate-100 p-2 bg-slate-50">
                  {projects.map((p) => {
                    const code = p.code || p.id;
                    const checked = projectCodes.includes(code);
                    return (
                      <label key={p.id} className="inline-flex items-center gap-1.5 text-[11px] cursor-pointer truncate">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setProjectCodes((prev) =>
                              prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]
                            )
                          }
                          className="accent-[#002060]"
                        />
                        <span className="truncate">{p.code ? `[${p.code}] ` : ''}{p.name}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Tùy chỉnh quyền ngoại lệ */}
          <div className="border border-slate-200">
            <button
              type="button"
              onClick={() => setShowCustomPerms((v) => !v)}
              className="w-full px-3 py-2 bg-slate-50 hover:bg-slate-100 flex items-center justify-between text-xs font-bold text-slate-800 cursor-pointer"
            >
              <span>Tùy chỉnh quyền ngoại lệ ({permissions.length} quyền đang bật)</span>
              <span className="material-symbols-outlined text-[16px]">
                {showCustomPerms ? 'expand_less' : 'expand_more'}
              </span>
            </button>
            {showCustomPerms && (
              <div className="p-3 space-y-3 max-h-60 overflow-y-auto custom-scrollbar">
                {ALL_PERMISSION_GROUPS.map((grp) => (
                  <div key={grp.moduleKey} className="space-y-1.5">
                    <div className="text-[11px] font-bold text-[#002060] border-b border-slate-100 pb-0.5">
                      {grp.title}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      {grp.items.map((item) => (
                        <label key={item.key} className="inline-flex items-center gap-1.5 text-[11px] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={permissions.includes(item.key)}
                            onChange={() => togglePermission(item.key)}
                            className="accent-[#002060]"
                          />
                          <span>{item.label}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="flex items-center justify-between pt-2 border-t border-slate-200">
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-rose-700 cursor-pointer">
              <input
                type="checkbox"
                checked={isLocked}
                onChange={(e) => setIsLocked(e.target.checked)}
                className="accent-rose-600"
              />
              <span>Khóa tài khoản này</span>
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="h-8 px-3 border border-slate-200 bg-white text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={saving}
                className="h-8 px-4 bg-[#002060] hover:bg-[#00184a] text-white text-xs font-bold cursor-pointer disabled:opacity-60"
              >
                {saving ? 'Đang lưu...' : editingUser ? 'Cập nhật tài khoản' : 'Tạo tài khoản'}
              </button>
            </div>
          </div>
        </form>
      </Modal>
    </div>
  );
};
