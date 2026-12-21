import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, RefreshCw, Edit3, PlusCircle, Phone, Mail } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAuthStore } from '../../services/authStore';
import type { Project, Task, ProjectExpense, InventoryTransaction } from '../../types';
import {
  loadPersonnelProfileData,
  invalidatePersonnelProfileCache,
  type PersonnelProfileData,
  type PersonnelProfileTabKey,
} from '../../services/personnelProfileService';
import { PersonnelProfileTabs } from './PersonnelProfileTabs';

interface PersonnelOverviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  person: any | null;
  projects: Project[];
  tasks: Task[];
  expenses: ProjectExpense[];
  inventoryTransactions: InventoryTransaction[];
  fundRequests?: any[];
  onOpenEditModal?: (person: any) => void;
  onOpenQuickAssign?: (person: any) => void;
  onOpenProject?: (projectCode: string) => void;
  onOpenTask?: (taskId: string) => void;
}

export const PersonnelOverviewModal: React.FC<PersonnelOverviewModalProps> = ({
  isOpen,
  onClose,
  person,
  projects,
  tasks,
  expenses,
  inventoryTransactions,
  fundRequests = [],
  onOpenEditModal,
  onOpenQuickAssign,
  onOpenProject,
  onOpenTask,
}) => {
  const { user: currentUser } = useAuthStore();
  const [activeTab, setActiveTab] = useState<PersonnelProfileTabKey>('overview');
  const [profileData, setProfileData] = useState<PersonnelProfileData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const employeeId = String(person?.id || person?.username || person?.code || '');

  const canViewFunds = useMemo(() => {
    const role = String(currentUser?.role || '').toUpperCase();
    const isSelf = currentUser?.id && person?.id && currentUser.id === person.id;
    return (
      isSelf ||
      role === 'ADMIN' ||
      role === 'SYSTEM_ADMIN' ||
      role === 'DIRECTOR' ||
      role === 'ACCOUNTANT' ||
      role === 'MANAGER'
    );
  }, [currentUser, person]);

  const fetchProfile = useCallback(
    async (forceRefresh = false) => {
      if (!isOpen || !person || !employeeId) return;
      setLoading(true);
      setError(null);
      try {
        const res = await loadPersonnelProfileData(
          {
            id: employeeId,
            username: person.username,
            code: person.code || person.employeeCode,
            name: person.name || person.fullName,
          },
          {
            projects,
            tasks,
            expenses,
            inventoryTransactions,
            fundRequests,
            forceRefresh,
          }
        );
        setProfileData(res);
      } catch (err: any) {
        setError(err?.message || 'Không thể tải dữ liệu hồ sơ nhân sự.');
      } finally {
        setLoading(false);
      }
    },
    [isOpen, person, employeeId, projects, tasks, expenses, inventoryTransactions, fundRequests]
  );

  useEffect(() => {
    if (isOpen && person) {
      setActiveTab('overview');
      fetchProfile(false);
    }
  }, [isOpen, employeeId, fetchProfile]);

  // Realtime scoped to opened employeeId
  useEffect(() => {
    if (!isOpen || !employeeId) return;
    const channel = supabase
      .channel(`personnel-profile-${employeeId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tasks' }, () => {
        invalidatePersonnelProfileCache(employeeId);
        fetchProfile(true);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'fund_requests' }, () => {
        invalidatePersonnelProfileCache(employeeId);
        fetchProfile(true);
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [isOpen, employeeId, fetchProfile]);

  const canViewAdmin = useMemo(() => {
    const role = String(currentUser?.role || '').toUpperCase();
    return role === 'ADMIN' || role === 'SYSTEM_ADMIN' || role === 'DIRECTOR' || role === 'MANAGER';
  }, [currentUser]);

  if (!isOpen || !person) return null;

  const fullName = person.fullName || person.name || person.username || 'Nhân sự';
  const empCode = person.employeeCode || person.code || person.username || '—';
  const department = person.department || person.departmentName || 'Chưa phân phòng';
  const title = person.position || person.title || person.role || 'Chưa có chức danh';
  const isActive = person.status !== 'INACTIVE' && person.isActive !== false;
  const contact = person.phone || person.email || 'Chưa cập nhật';

  const tabs: Array<{ key: PersonnelProfileTabKey; label: string; badge?: number }> = [
    { key: 'overview', label: 'Tổng quan' },
    { key: 'attendance_payroll', label: 'Công & Lương', badge: profileData?.attendanceLogs.length },
    { key: 'projects_plan', label: 'Dự án & Kế hoạch', badge: profileData?.projects.length },
    { key: 'tasks_issues', label: 'Tiến độ & Vướng mắc', badge: profileData?.tasks.length },
    { key: 'field_logs', label: 'Hiện trường', badge: profileData?.fieldLogs.length },
    { key: 'funds', label: 'Quỹ & Chi phí', badge: canViewFunds ? profileData?.funds.length : undefined },
    { key: 'materials', label: 'Vật tư & Đồ nghề', badge: profileData?.materials.length },
    { key: 'profile_bank', label: 'Hồ sơ & Ngân hàng' },
    ...(canViewAdmin ? [{ key: 'permissions' as PersonnelProfileTabKey, label: 'Phân quyền' }] : []),
  ];

  const modalContent = (
    <div className="fixed inset-0 z-[10000] bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-2 sm:p-4">
      <div className="bg-white w-[96vw] max-w-[1360px] max-h-[92vh] rounded-xl border border-slate-200 shadow-xl flex flex-col overflow-hidden">
        {/* Compact Fixed Header */}
        <div className="px-4 py-2.5 border-b border-slate-200 bg-white flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 bg-[#002060] text-white flex items-center justify-center font-semibold text-sm shrink-0">
              {person.avatar ? (
                <img src={person.avatar} alt={fullName} className="w-full h-full object-cover" />
              ) : (
                fullName.charAt(0).toUpperCase()
              )}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm font-bold text-[#002060] truncate">{fullName}</h2>
              </div>
              <div className="text-xs text-slate-500 flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-0.5">
                <span>{department}</span>
                <span>•</span>
                <span>{title}</span>
                <span>•</span>
                <span className="inline-flex items-center gap-1">
                  {person.phone ? <Phone className="w-3 h-3" /> : <Mail className="w-3 h-3" />}
                  {contact}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {onOpenEditModal && (
              <button
                type="button"
                onClick={() => onOpenEditModal(person)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5" />
                Chỉnh sửa hồ sơ
              </button>
            )}
            <button
              type="button"
              onClick={() => fetchProfile(true)}
              title="Tải lại dữ liệu"
              className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              title="Đóng"
              className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Flat Underline Tab Bar */}
        <div className="px-4 border-b border-slate-200 bg-white flex items-center gap-5 overflow-x-auto shrink-0">
          {tabs.map((t) => {
            const active = activeTab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => setActiveTab(t.key)}
                className={`py-2.5 text-xs whitespace-nowrap border-b-2 transition-colors flex items-center gap-1.5 focus:outline-none cursor-pointer ${
                  active
                    ? 'border-[#002060] text-[#002060] font-semibold'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                <span>{t.label}</span>
                {typeof t.badge === 'number' && t.badge > 0 && (
                  <span className="px-1.5 py-0.2 text-[10px] bg-slate-100 text-slate-700 border border-slate-200">
                    {t.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Full-width Tab Content (no outer margin/padding) */}
        <div className="flex-1 overflow-y-auto bg-white">
          <PersonnelProfileTabs
            activeTab={activeTab}
            person={person}
            data={profileData}
            loading={loading}
            error={error}
            canViewFunds={canViewFunds}
            canViewAdmin={canViewAdmin}
            onRetry={() => fetchProfile(true)}
            onNavigateTab={setActiveTab}
            onOpenProject={onOpenProject}
            onOpenTask={onOpenTask}
          />
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
};
