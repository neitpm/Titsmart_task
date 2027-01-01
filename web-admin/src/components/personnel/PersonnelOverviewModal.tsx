import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw, Edit3, Phone, Mail, ChevronDown } from 'lucide-react';
import { Modal, MODAL_Z_INDEX } from '../common/Modal';
import { useUIStore } from '../../services/uiStore';
import { supabase } from '../../lib/supabase';
import { useAuthStore, isSystemAdmin, isCompanyAdmin, isDirector, hasPermission } from '../../services/authStore';
import { getUserRankLevel } from '../../utils/taskPermission';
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
  const [isMobileTabMenuOpen, setIsMobileTabMenuOpen] = useState(false);
  const [profileData, setProfileData] = useState<PersonnelProfileData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const employeeId = String(person?.id || person?.username || person?.code || '');

  const canViewFunds = useMemo(() => {
    const role = String(currentUser?.role || '').toUpperCase();
    const isSelf = currentUser?.id && person?.id && currentUser.id === person.id;
    return (
      isSelf ||
      isSystemAdmin(currentUser) ||
      isCompanyAdmin(currentUser) ||
      isDirector(currentUser) ||
      getUserRankLevel(currentUser) <= 2 ||
      hasPermission(currentUser, 'VIEW_FINANCE' as any) ||
      role === 'ACCOUNTANT'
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

  const tabs: Array<{ key: PersonnelProfileTabKey; label: string; mobileLabel?: string; badge?: number }> = [
    { key: 'overview', label: 'Tổng quan' },
    { key: 'attendance_payroll', label: 'Công & Lương', badge: profileData?.attendanceLogs.length },
    { key: 'projects_plan', label: 'Dự án & Kế hoạch', mobileLabel: 'Dự án', badge: profileData?.projects.length },
    { key: 'tasks_issues', label: 'Tiến độ & Vướng mắc', mobileLabel: 'Tiến độ', badge: profileData?.tasks.length },
    { key: 'field_logs', label: 'Hiện trường', badge: profileData?.fieldLogs.length },
    { key: 'funds', label: 'Quỹ & Chi phí', mobileLabel: 'Quỹ & Chi phí', badge: canViewFunds ? profileData?.funds.length : undefined },
    { key: 'materials', label: 'Vật tư & Đồ nghề', mobileLabel: 'Vật tư', badge: profileData?.materials.length },
    { key: 'profile_bank', label: 'Hồ sơ & Ngân hàng', mobileLabel: 'Hồ sơ & NH' },
    ...(canViewAdmin ? [{ key: 'permissions' as PersonnelProfileTabKey, label: 'Phân quyền' }] : []),
  ];

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`${fullName} — ${department} • ${title}`}
      icon="person"
      size="xl"
      zIndexClass={MODAL_Z_INDEX.BASE}
      mobileSheet
      noPadding
      headerContent={
        <div className="flex items-center gap-1.5 mr-2 shrink-0">
          {onOpenEditModal && (
            <button
              type="button"
              onClick={() => onOpenEditModal(person)}
              className="hidden md:inline-flex h-8 px-3 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 items-center gap-1.5 text-xs font-semibold cursor-pointer"
            >
              <Edit3 className="w-3.5 h-3.5" />
              <span>Chỉnh sửa hồ sơ</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => fetchProfile(true)}
            title="Tải lại dữ liệu"
            className="p-1 rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 cursor-pointer shadow-2xs"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      }
    >
      <div className="flex flex-col flex-1 min-h-0">
        {useUIStore.getState().modalLayoutMode === 'enterprise' && profileData && (
          <div className="px-3 md:px-4 py-2 bg-slate-50/70 border-b border-slate-200 grid grid-cols-4 gap-2 text-center shrink-0">
            <div className="bg-white border border-slate-200 rounded-lg py-1.5 px-2">
              <div className="text-[11px] text-slate-500">Chấm công</div>
              <div className="text-xs font-extrabold text-slate-900 font-sans tabular-nums">{profileData.attendanceLogs.length}</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg py-1.5 px-2">
              <div className="text-[11px] text-slate-500">Dự án</div>
              <div className="text-xs font-extrabold text-slate-900 font-sans tabular-nums">{profileData.projects.length}</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg py-1.5 px-2">
              <div className="text-[11px] text-slate-500">Công việc</div>
              <div className="text-xs font-extrabold text-slate-900 font-sans tabular-nums">{profileData.tasks.length}</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg py-1.5 px-2">
              <div className="text-[11px] text-slate-500">Hiện trường</div>
              <div className="text-xs font-extrabold text-slate-900 font-sans tabular-nums">{profileData.fieldLogs.length}</div>
            </div>
          </div>
        )}
        {/* Compact Contact & Mobile Edit Strip */}
        <div className="px-3 md:px-4 py-2 border-b border-slate-200 bg-white shrink-0">
          <div className="flex items-center justify-between gap-2 text-[11px] text-slate-600">
            <div className="flex items-center gap-1.5 min-w-0 flex-1 truncate">
              {person.phone ? <Phone className="w-3.5 h-3.5 text-slate-500 shrink-0" /> : <Mail className="w-3.5 h-3.5 text-slate-500 shrink-0" />}
              <span className="truncate">{contact}</span>
            </div>

            {onOpenEditModal && (
              <button
                type="button"
                onClick={() => onOpenEditModal(person)}
                className="md:hidden inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-md border border-slate-200 bg-slate-50 text-slate-700 active:bg-slate-100 cursor-pointer shrink-0 shadow-2xs"
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>Chỉnh sửa</span>
              </button>
            )}
          </div>
        </div>

        {/* MOBILE SINGLE SELECT BAR (Saves 70px height, 100% full original labels, 0 scroll, 0 empty cells) */}
        {(() => {
          const currentActiveTab = tabs.find((t) => t.key === activeTab) || tabs[0];
          return (
            <div className="md:hidden relative w-full border-b border-slate-200 bg-slate-50 shrink-0 select-none">
              <button
                type="button"
                onClick={() => setIsMobileTabMenuOpen((v) => !v)}
                className="w-full px-3 py-2.5 flex items-center justify-between gap-2 text-xs cursor-pointer active:bg-slate-100 transition-colors"
              >
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <span className="text-slate-500 font-medium shrink-0 text-xs">Mục đang xem:</span>
                  <span className="text-[#002060] font-extrabold text-xs truncate">
                    {currentActiveTab.label}
                  </span>
                  {typeof currentActiveTab.badge === 'number' && currentActiveTab.badge > 0 && (
                    <span className="px-1.5 py-0.2 text-[11px] bg-blue-100 text-[#002060] font-bold rounded border border-blue-200 shrink-0">
                      {currentActiveTab.badge}
                    </span>
                  )}
                </div>
                <ChevronDown className={`w-4 h-4 text-slate-500 shrink-0 transition-transform duration-200 ${isMobileTabMenuOpen ? 'rotate-180 text-[#002060]' : ''}`} />
              </button>

              {/* Mobile Tab Menu Dropdown */}
              {isMobileTabMenuOpen && (
                <>
                  <div className="fixed inset-0 z-[10010]" onClick={() => setIsMobileTabMenuOpen(false)} />
                  <div className="absolute left-0 right-0 top-full z-[10020] bg-white border-b border-slate-200 shadow-xl divide-y divide-slate-100 max-h-[60vh] overflow-y-auto custom-scrollbar">
                    {tabs.map((t) => {
                      const active = activeTab === t.key;
                      return (
                        <button
                          key={t.key}
                          type="button"
                          onClick={() => {
                            setActiveTab(t.key);
                            setIsMobileTabMenuOpen(false);
                          }}
                          className={`w-full px-3 py-2.5 flex items-center justify-between gap-2 text-left text-xs transition-colors cursor-pointer ${
                            active ? 'bg-blue-50/70 text-[#002060] font-bold' : 'text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0 flex-1">
                            <span className="truncate">{t.label}</span>
                            {typeof t.badge === 'number' && t.badge > 0 && (
                              <span className={`px-1.5 py-0.2 text-[11px] rounded border shrink-0 ${
                                active ? 'bg-[#002060] text-white border-[#002060]' : 'bg-slate-100 text-slate-600 border-slate-200'
                              }`}>
                                {t.badge}
                              </span>
                            )}
                          </div>
                          {active && (
                            <span className="material-symbols-outlined text-[16px] text-[#002060] shrink-0">
                              check
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          );
        })()}

        {/* DESKTOP UNDERLINE TAB BAR (Hidden on Mobile) */}
        <div className="hidden md:flex md:items-center md:gap-5 md:px-4 md:overflow-x-auto border-b border-slate-200 bg-white shrink-0 select-none">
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
                  <span className="px-1.5 py-0.2 text-[11px] bg-slate-100 text-slate-700 border border-slate-200 shrink-0">
                    {t.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Full-width Tab Content (no outer margin/padding) */}
        <div className="flex-1 overflow-y-auto bg-white pb-[calc(2rem+env(safe-area-inset-bottom,0px))]">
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
    </Modal>
  );
};
