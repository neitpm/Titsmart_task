import { printCurrentView } from '../utils/nativeFileUtils';
import { getMissingFields, isNonEmptyString, translateDbError } from '../utils/formValidation';
import { Permission, Engineer } from '../types';
import { getDefaultPermissions, hasPermission, isDirector } from '../services/authStore';
import React, { useMemo, useState, useRef, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { StatusDot, InfoText } from '@/components/common/StatusDot';
import * as XLSX from 'xlsx';
import { exportToStyledExcel } from '../utils/excelExportUtils';
import { useRealtimeStore } from '../services/realtimeStore';
import { useAuthStore } from '../services/authStore';
import { Toast } from '../components/common/Toast';
import { MobileMenuTrigger } from '../components/common/MobileMenuTrigger';
import { Modal } from '../components/common/Modal';
import { RoleLevelConfigModal } from '../components/common/RoleLevelConfigModal';
import { useRoleLevelStore, CustomRoleLevel } from '../services/roleLevelStore';
import { isSystemAdmin } from '../services/authStore';
import { CustomSelect } from '@/components/common/CustomSelect';
import { PullToRefresh } from '../components/common/PullToRefresh';
import { TimePeriodType, getDateRangeForPeriod, isTaskInPeriod, getTaskTimeBounds } from '../utils/taskPeriodFilter';
import { cleanNotes } from '../utils/cleanNotesUtils';
import { uploadAttachment } from '../utils/fileUploadHelper';
import { useUIStore } from '../services/uiStore';
import { TabOverview } from '../components/common/TabOverview';
import { PersonnelOverviewTab } from '../components/personnel/PersonnelOverviewTab';
import { api } from '../services/apiSupabase';
import { mergeFundRequestIfNewer, subscribeFundRequestUpdated } from '../services/fundRequestService';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, Cell } from 'recharts';
import { isHighestLevelPerson, getUserRankLevel, isTechnicalAdminUser } from '../utils/taskPermission';
import { ViewModeToolbar, resolveViewMode, AppViewMode } from '../components/common/ViewModeToolbar';
import { StatusKanbanBoard } from '../components/common/StatusKanbanBoard';
import { RowActionMenu } from '../components/common/RowActionMenu';
import { PersonnelOverviewModal } from '../components/personnel/PersonnelOverviewModal';
import { DepartmentManagementView } from '../components/personnel/DepartmentManagementView';
import { DepartmentTransferModal } from '../components/personnel/DepartmentTransferModal';
import { DepartmentHistoryModal } from '../components/personnel/DepartmentHistoryModal';
import { useDepartmentStore } from '../services/departmentStore';
import { ImportExportDropdown } from '../components/common/ImportExportDropdown';
import { useTableColumnResize } from '../services/useTableColumnResize';
import { ColumnResizeHandle } from '../components/common/ColumnResizeHandle';

const filters = [
  { key: 'all', label: 'Tất cả' },
  { key: 'manager', label: 'Quản lý' },
  { key: 'worker', label: 'Nhân viên' },
  { key: 'active', label: 'Đang hoạt động' },
  { key: 'locked', label: 'Bị khóa' },
];

const ALL_AVAILABLE_PERMISSIONS: Permission[] = [
  'VIEW_PROJECTS', 'CREATE_PROJECTS', 'EDIT_PROJECTS', 'DELETE_PROJECTS',
  'VIEW_TASKS', 'IMPORT_TASKS', 'EDIT_TASKS', 'ASSIGN_TASKS', 'UPDATE_TASK_PROGRESS', 'APPROVE_TASKS', 'VIEW_FIELD_LOGS', 'MANAGE_FIELD_LOGS',
  'VIEW_MATERIALS', 'IMPORT_MATERIALS', 'EDIT_MATERIALS', 'UPDATE_MATERIAL_STATUS', 'MANAGE_INVENTORY',
  'VIEW_FINANCE', 'EDIT_PRICES', 'VIEW_PAYMENTS', 'EDIT_PAYMENTS', 'VIEW_EXPENSES', 'EDIT_EXPENSES',
  'VIEW_USERS', 'EDIT_USERS', 'MANAGE_USERS', 'MANAGE_PERMISSIONS', 'MANAGE_PAYROLL', 'APPROVE_LEAVE_STEP1', 'APPROVE_LEAVE_FINAL', 'EXPORT_DATA', 'VIEW_ACTIVITY_LOG',
  'VIEW_PROJECT_DIAGRAM', 'MANAGE_PROJECT_DIAGRAM', 'VIEW_DOCUMENTS', 'CREATE_DOCUMENTS', 'EDIT_DOCUMENTS', 'DELETE_DOCUMENTS', 'MANAGE_DOCUMENTS'
];

export const formatPhoneNumber = (phoneStr?: string): string => {
  if (!phoneStr) return 'Chưa cập nhật';
  const clean = String(phoneStr).trim();
  if (!clean || clean === 'Chưa cập nhật' || clean === '-') return 'Chưa cập nhật';
  
  const digits = clean.replace(/\D/g, '');
  if (digits.length === 10) {
    return `${digits.slice(0, 4)}.${digits.slice(4, 7)}.${digits.slice(7)}`;
  }
  if (digits.length === 11) {
    return `${digits.slice(0, 3)}.${digits.slice(3, 7)}.${digits.slice(7)}`;
  }
  return clean;
};

export const formatDate = (iso?: string): string => {
  if (!iso) return '-';
  try {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    const day = String(d.getDate()).padStart(2, '0');
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const year = d.getFullYear();
    return `${day}/${month}/${year}`;
  } catch {
    return iso;
  }
};

const getPersonTasks = (person: any, allTasks: any[]) => {
  if (!person || !Array.isArray(allTasks)) return [];
  const personId = String(person.id || '').trim().toLowerCase();
  const personUsername = String(person.username || '').trim().toLowerCase();
  const personCode = String(person.code || '').trim().toLowerCase();
  const personName = String(person.name || '').trim().toLowerCase();

  return allTasks.filter(t => {
    if (t.isSectionHeader) return false;
    const assignedId = String(t.assignedEngineerId || '').trim().toLowerCase();
    const assignedName = String(t.assignedEngineerName || '').trim().toLowerCase();

    if (personId && assignedId === personId) return true;
    if (personUsername && assignedId === personUsername) return true;
    if (personCode && assignedId === personCode) return true;
    if (personName && assignedName === personName) return true;
    if (personName && assignedName && (assignedName.includes(personName) || personName.includes(assignedName))) return true;

    return false;
  });
};

const computePersonKpi = (person: any, allTasks: any[], periodRange?: { startDate: string; endDate: string } | null) => {
  let pTasks = getPersonTasks(person, allTasks);
  if (periodRange) {
    pTasks = pTasks.filter(t => isTaskInPeriod(t, periodRange));
  }
  const totalCount = pTasks.length;
  
  const todayStr = new Date().toISOString().split('T')[0];

  const completedTasks = pTasks.filter(t => t.isDone || t.status === 'Hoàn thành' || (t.progress !== undefined && t.progress >= 1));
  const completedCount = completedTasks.length;

  const inProgressTasks = pTasks.filter(t => !t.isDone && t.status !== 'Hoàn thành' && (t.status === 'Đang làm' || (t.progress !== undefined && t.progress > 0 && t.progress < 1)));
  const inProgressCount = inProgressTasks.length;

  const pendingTasks = pTasks.filter(t => !t.isDone && t.status !== 'Hoàn thành' && (t.progress === undefined || t.progress < 1));
  const pendingCount = pendingTasks.length;

  const overdueTasks = pendingTasks.filter(t => {
    if (!t.dueDate) return false;
    const due = String(t.dueDate).split('T')[0];
    return due < todayStr;
  });
  const overdueCount = overdueTasks.length;

  const percent = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;
  
  const avgProgress = totalCount > 0 
    ? Math.round(pTasks.reduce((sum, t) => sum + (t.isDone || t.status === 'Hoàn thành' ? 100 : Math.round((t.progress || 0) * 100)), 0) / totalCount) 
    : 0;

  return {
    tasks: pTasks,
    totalCount,
    completedCount,
    inProgressCount,
    pendingCount,
    overdueCount,
    percent,
    avgProgress
  };
};

export const PersonnelPage: React.FC = () => {
  const engineers = useRealtimeStore(state => state.engineers);
  const projects = useRealtimeStore(state => state.projects);
  const tasks = useRealtimeStore(state => state.tasks);
  const expenses = useRealtimeStore(state => state.expenses);
  const inventoryTransactions = useRealtimeStore(state => state.inventoryTransactions);
  const fetchAccounting = useRealtimeStore(state => state.fetchAccounting);
  const fetchMaterials = useRealtimeStore(state => state.fetchMaterials);
  const createEngineer = useRealtimeStore(state => state.createEngineer);
  const updateEngineer = useRealtimeStore(state => state.updateEngineer);
  const syncEngineerAuth = useRealtimeStore(state => state.syncEngineerAuth);
  const deleteEngineer = useRealtimeStore(state => state.deleteEngineer);
  const fetchProjects = useRealtimeStore(state => state.fetchProjects);
  const fetchEngineers = useRealtimeStore(state => state.fetchEngineers);
  const fetchTasks = useRealtimeStore(state => state.fetchTasks);
  const addTask = useRealtimeStore(state => state.addTask);
  const [filter, setFilter] = useState('all');
  const [loading, setLoading] = useState(false);
  const isSubmittingRef = useRef(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [showExportMenu, setShowExportMenu] = useState(false);

  // Chế độ xem theo chuẩn appViewMode chung và toolbar
  const appViewMode = useUIStore(s => s.appViewMode);
  const isOpsErp = useUIStore(s => s.appThemeMode) === 'ops_erp';
  const supportedPersonnelModes: AppViewMode[] = ['grid', 'compact_grid', 'table', 'table_detailed', 'kanban'];
  const viewMode = resolveViewMode(appViewMode, supportedPersonnelModes);

  // Cột cho bảng Personnel (Chi tiết)
  const defaultPersonnelColWidths = useMemo(() => ({
    col_name: 165,
    col_code: 78,
    col_username: 110,
    col_auth: 140,
    col_role: 130,
    col_projects: 125,
    col_kpi: 115,
    col_phone: 100,
    col_status: 96,
    col_actions: 48,
  }), []);

  const { widths: colWidths, startResize: startColResize } = useTableColumnResize({
    tableId: 'table_personnel_detailed_v2',
    defaultWidths: defaultPersonnelColWidths,
  });

  const [lockedIds, setLockedIds] = useState<string[]>([]);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [phone, setPhone] = useState('');
  const [emergencyPhone, setEmergencyPhone] = useState('');
  const [joinDate, setJoinDate] = useState('');
  const [address, setAddress] = useState('');
  const [identityNumber, setIdentityNumber] = useState('');
  const [emergencyContactName, setEmergencyContactName] = useState('');
  const [avatar, setAvatar] = useState('');
  const [avatarUploading, setAvatarUploading] = useState(false);
  const user = useAuthStore(state => state.user);
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  // Tab Điều hướng: 'overview' (Tổng quan) | 'department' (Phòng ban) | 'list' (Nhân sự)
  const [activeTab, setActiveTab] = useState<'overview' | 'department' | 'list'>(() => {
    const tabParam = searchParams.get('tab');
    if (tabParam === 'department') return 'department';
    if (tabParam === 'list' || tabParam === 'personnel') return 'list';
    return 'overview';
  });

  useEffect(() => {
    const tabParam = searchParams.get('tab');
    if (tabParam === 'department') {
      setActiveTab('department');
    } else if (tabParam === 'list' || tabParam === 'personnel') {
      setActiveTab('list');
    } else {
      setActiveTab('overview');
    }
  }, [searchParams]);

  const handleSelectTab = (tab: 'overview' | 'department' | 'list') => {
    setActiveTab(tab);
    const nextParams = new URLSearchParams(searchParams);
    if (tab === 'overview') {
      nextParams.delete('tab');
    } else {
      nextParams.set('tab', tab);
    }
    setSearchParams(nextParams, { replace: true });
  };
  const isDirectorUser = isDirector(user);
  const isSysAdminUser = isSystemAdmin(user);
  const isCompanyAdminUser = user?.companyRole === 'company_admin' || user?.role === 'admin' || isDirectorUser || isSysAdminUser;
  const canViewPersonnel = isCompanyAdminUser || hasPermission(user, 'VIEW_USERS') || hasPermission(user, 'MANAGE_USERS');

  // CHẶN BẢO MẬT: Kiểm tra quyền xem danh sách Nhân sự
  useEffect(() => {
    if (user && !canViewPersonnel) {
      navigate('/dashboard', { replace: true });
    }
  }, [user, canViewPersonnel, navigate]);
  const [role, setRole] = useState(user?.role || 'Nhân viên');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [selectedProjectCodes, setSelectedProjectCodes] = useState<string[]>([]);
  const [isAllProjects, setIsAllProjects] = useState(false);
  const [permissions, setPermissions] = useState<Permission[]>([]);
  const [selectedLevel, setSelectedLevel] = useState<string | null>(null);
  const [isRoleConfigModalOpen, setIsRoleConfigModalOpen] = useState(false);
  const { levels: roleLevels, fetchLevelsFromCloud } = useRoleLevelStore();

  useEffect(() => {
    fetchLevelsFromCloud();
  }, [fetchLevelsFromCloud]);
  const [submitting, setSubmitting] = useState(false);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingPersonId, setEditingPersonId] = useState<string | null>(null);
  const [showPermissionsSection, setShowPermissionsSection] = useState(false);
  const [deletingPerson, setDeletingPerson] = useState<{ id: string; name: string } | null>(null);
  const [viewingProjectsPerson, setViewingProjectsPerson] = useState<any | null>(null);
  const [projectModalSearch, setProjectModalSearch] = useState('');
  
  // Department States
  const departments = useDepartmentStore((s) => s.departments);
  const fetchDepartments = useDepartmentStore((s) => s.fetchDepartments);
  const [selectedDepartmentFilter, setSelectedDepartmentFilter] = useState<string>('all');
  const [showPersonnelFilterPopover, setShowPersonnelFilterPopover] = useState(false);
  const [filterRole, setFilterRole] = useState<string>('all');
  const [filterPersonStatus, setFilterPersonStatus] = useState<string>('all');
  const [transferringPerson, setTransferringPerson] = useState<Engineer | null>(null);
  const [historyPerson, setHistoryPerson] = useState<Engineer | null>(null);
  const [showAllDeptHistory, setShowAllDeptHistory] = useState(false);
  const [departmentId, setDepartmentId] = useState<string>('');
  const [editingDeptFallback, setEditingDeptFallback] = useState<{ id: string; code: string; name: string } | null>(null);

  // Overview Modal state
  const [viewingOverviewPerson, setViewingOverviewPerson] = useState<any | null>(null);
  const [isPersonnelFilterSheetOpen, setIsPersonnelFilterSheetOpen] = useState(false);
  const [fundRequests, setFundRequests] = useState<any[]>([]);

  // KPI Modal state
  const [viewingKpiPerson, setViewingKpiPerson] = useState<any | null>(null);
  const [kpiFilterTab, setKpiFilterTab] = useState<'all' | 'in_progress' | 'pending' | 'completed' | 'overdue'>('all');
  const [kpiSearch, setKpiSearch] = useState('');
  const [kpiPeriodType, setKpiPeriodType] = useState<TimePeriodType>('all');
  const [kpiCustomStart, setKpiCustomStart] = useState<string>('');
  const [kpiCustomEnd, setKpiCustomEnd] = useState<string>('');

  // Quick Task Assign State
  const [isQuickAssignModalOpen, setIsQuickAssignModalOpen] = useState(false);
  const [assigningToPerson, setAssigningToPerson] = useState<any | null>(null);
  const [quickTaskName, setQuickTaskName] = useState('');
  const [quickTaskProject, setQuickTaskProject] = useState('');
  const [quickTaskDueDate, setQuickTaskDueDate] = useState('');
  const [quickTaskPriority, setQuickTaskPriority] = useState<'Low' | 'Medium' | 'High'>('Medium');
  const [quickTaskNotes, setQuickTaskNotes] = useState('');
  const [savingQuickTask, setSavingQuickTask] = useState(false);

  const toggleProjectCode = (code: string) => {
    setSelectedProjectCodes(prev => prev.includes(code) ? prev.filter(c => c !== code) : [...prev, code]);
  };

  useEffect(() => { 
    fetchProjects(); 
    fetchEngineers();
    fetchTasks();
    fetchAccounting();
    fetchMaterials(undefined);
    fetchDepartments();

    api.fundRequests.getAll({ page: 1, pageSize: 100 }).then((res: any) => {
      if (Array.isArray(res)) setFundRequests(res);
    }).catch(() => {});

    const unsubFund = subscribeFundRequestUpdated(async (detail) => {
      if (!detail.requestId) return;
      try {
        const fresh = await api.fundRequests.getById(detail.requestId);
        if (fresh) setFundRequests((prev) => mergeFundRequestIfNewer(prev, fresh));
      } catch {}
    });
    return () => {
      unsubFund();
    };
  }, []);

  const [toastState, setToastState] = useState({ show: false, message: '', type: 'success' as 'success' | 'info' | 'warning' });
  const triggerToast = (message: string, type: 'success' | 'info' | 'warning' = 'success') => {
    setToastState({ show: true, message, type });
    setTimeout(() => setToastState({ show: false, message: '', type: 'success' }), 3000);
  };

  const handleSaveQuickTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickTaskName.trim() || !assigningToPerson) {
      triggerToast('Vui lòng nhập tên công việc!', 'warning');
      return;
    }
    setSavingQuickTask(true);
    try {
      const projObj = projects.find(p => p.code === quickTaskProject || p.id === quickTaskProject);
      const pCode = projObj ? projObj.code : (quickTaskProject || 'COMPANY');
      const pName = projObj ? projObj.name : (quickTaskProject === 'COMPANY' ? 'Nội bộ Công ty' : quickTaskProject);

      await addTask({
        stt: String(tasks.filter(t => t.projectCode === pCode && !t.isSectionHeader).length + 1),
        code: `TSK-${Date.now().toString().slice(-6)}`,
        name: quickTaskName.trim(),
        projectCode: pCode,
        projectName: pName,
        assignedEngineerId: assigningToPerson.id || assigningToPerson.code || '',
        assignedEngineerName: assigningToPerson.name,
        assignerId: user?.id || 'admin',
        assignerName: user?.name || user?.username || 'Quản trị viên',
        dueDate: quickTaskDueDate || undefined,
        priority: quickTaskPriority,
        notes: quickTaskNotes.trim() || undefined,
        status: 'Chưa làm',
        progress: 0,
        volume: 1,
        unit: 'việc',
        purchaseStatus: 'Không có hàng',
        constrStatus: 'Chưa thi công',
        isDone: false
      });

      triggerToast(`Đã giao việc thành công cho ${assigningToPerson.name}!`, 'success');
      setIsQuickAssignModalOpen(false);
      setQuickTaskName('');
      setQuickTaskNotes('');
    } catch (err: any) {
      triggerToast(`Lỗi giao việc: ${err.message || err}`, 'warning');
    } finally {
      setSavingQuickTask(false);
    }
  };

  const handleExportExcel = async () => {
    const data = people.map((p, index) => {
      const kpi = computePersonKpi(p, tasks);
      return {
        'STT': index + 1,
        'Mã nhân viên': p.code,
        'Họ tên': p.name,
        'Phòng ban': p.departmentName || (p as any).department || 'Chưa phân phòng',
        'Tên đăng nhập': p.username || '',
        'Vai trò': p.role,
        'Đội/Nhóm': p.team || '',
        'Số điện thoại': formatPhoneNumber(p.phone),
        'Tổng số công việc': kpi.totalCount,
        'Đã hoàn thành': kpi.completedCount,
        'Chưa hoàn thành': kpi.pendingCount,
        'Quá hạn': kpi.overdueCount,
        'Tỷ lệ hoàn thành (%)': `${kpi.percent}%`,
        'Tiến độ TB (%)': `${kpi.avgProgress}%`,
        'Trạng thái': p.locked ? 'Bị khóa' : 'Đang hoạt động'
      };
    });

    if (data.length === 0) {
      triggerToast('Không có dữ liệu nhân sự để xuất!', 'warning');
      return;
    }

    await exportToStyledExcel({
      fileName: `Danh_Sach_Nhan_Su_KPI_${new Date().toISOString().split('T')[0]}.xlsx`,
      sheetName: 'NhanSu_KPI',
      title: 'BÁO CÁO DANH SÁCH NHÂN SỰ VÀ ĐÁNH GIÁ KPI CÔNG VIỆC',
      data,
    });
  };

  const handleExportIndividualKpi = async (person: any, kpiData: any) => {
    const data = kpiData.tasks.map((t: any, idx: number) => ({
      'STT': idx + 1,
      'Mã dự án': t.projectCode || '-',
      'Tên dự án': t.projectName || '-',
      'Tên công việc': t.name,
      'Người giao việc': t.assignerName || '-',
      'Hạn hoàn thành': t.dueDate || '-',
      'Tiến độ (%)': t.isDone || t.status === 'Hoàn thành' ? '100%' : `${Math.round((t.progress || 0) * 100)}%`,
      'Trạng thái': t.status || (t.isDone ? 'Hoàn thành' : 'Chưa làm'),
      'Ghi chú': t.notes || ''
    }));

    if (data.length === 0) {
      triggerToast(`Không có công việc nào của ${person.name} để xuất!`, 'warning');
      return;
    }

    await exportToStyledExcel({
      fileName: `KPI_${person.name}_${new Date().toISOString().split('T')[0]}.xlsx`,
      sheetName: 'CongViec_KPI',
      title: `BÁO CÁO CHI TIẾT KPI CÔNG VIỆC - ${person.name.toUpperCase()}`,
      data,
    });
  };

  const hasUserManagePerm = Boolean(
    user && (isHighestLevelPerson(user) || hasPermission(user, 'MANAGE_USERS') || hasPermission(user, 'EDIT_USERS'))
  );

  const canManageTargetPerson = (target: any) => {
    if (!hasUserManagePerm) return false;
    if (!isHighestLevelPerson(user) && getUserRankLevel(target) === 1) return false;
    return true;
  };

  const canLockOrDeleteTargetPerson = (target: any) => {
    if (!canManageTargetPerson(target)) return false;
    if (user?.id && target?.id === user.id) return false;
    return true;
  };

  const toggleLock = async (person: any) => {
    if (!canLockOrDeleteTargetPerson(person)) {
      triggerToast('Không thể khóa/mở khóa tài khoản này!', 'warning');
      return;
    }
    try {
      const currentLocked = Boolean(person.isLocked ?? person.locked);
      const newStatus = !currentLocked;
      await updateEngineer(person.id, { isLocked: newStatus } as any);
      triggerToast(`Đã ${newStatus ? 'khóa' : 'mở khóa'} tài khoản ${person.name}`, 'success');
    } catch (e: any) {
      triggerToast(`Lỗi: ${e?.message}`, 'warning');
    }
  };

  const resetForm = () => {
    setEditingPersonId(null);
    setName('');
    setEmail('');
    setPhone('');
    setEmergencyPhone('');
    setJoinDate('');
    setAddress('');
    setIdentityNumber('');
    setEmergencyContactName('');
    setAvatar('');
    setRole('Nhân viên');
    setUsername('');
    setPassword('');
    setSelectedProjectCodes([]);
    setIsAllProjects(false);
    setPermissions(getDefaultPermissions('Nhân viên'));
    setDepartmentId('');
    setEditingDeptFallback(null);
  };

  const closeForm = () => {
    resetForm();
    setIsFormOpen(false);
  };

  const people = useMemo(() => engineers.map((engineer, index) => {
    let assignedProjects = [];
    
    // Combine all sources of assigned projects
    const allAssigned = [
      ...(engineer.managedProjects || []),
      ...(engineer.memberProjects || []),
    ];
    
    if (engineer.projectCodes && Array.isArray(engineer.projectCodes)) {
      engineer.projectCodes.forEach((code: string) => {
        const uCode = (code || '').trim().toUpperCase();
        if (uCode === 'COMPANY') {
          allAssigned.push({ code: 'COMPANY', name: 'Kho Tổng (Kho Công Ty)' });
        } else {
          const found = projects.find(p => (p.code || '').trim().toUpperCase() === uCode || (p.id || '').trim().toUpperCase() === uCode);
          if (found) {
            allAssigned.push({ code: found.code || found.id, name: found.name });
          }
        }
      });
    }

    // Also check projects where this engineer is listed in project.members, memberIds, or managerName/managerId
    const engNameUpper = (engineer.name || '').trim().toUpperCase();
    const engIdUpper = String(engineer.id || '').trim().toUpperCase();
    projects.forEach(p => {
      const isMember = (Array.isArray(p.members) && p.members.some(m => String(m).trim().toUpperCase() === engIdUpper)) ||
                       (Array.isArray(p.memberIds) && p.memberIds.some(m => String(m).trim().toUpperCase() === engIdUpper));
      const isManager = p.managerName ? p.managerName.split(',').map(s => s.trim().toUpperCase()).includes(engNameUpper) : false;
      const isManagerId = p.managerId ? String(p.managerId).trim().toUpperCase() === engIdUpper : false;
      if (isMember || isManager || isManagerId) {
        allAssigned.push({ code: p.code || p.id, name: p.name });
      }
    });

    // Filter out duplicates and projects that no longer exist in the projects list
    assignedProjects = allAssigned.filter((value, assignedIndex, self) => 
      (value.code === 'COMPANY' || projects.some(p => (p.code || p.name || '').trim().toUpperCase() === (value.code || value.name || '').trim().toUpperCase() || (p.id || '').trim().toUpperCase() === (value.code || '').trim().toUpperCase())) &&
      self.findIndex((item) => (item.code || item.name || '').trim().toUpperCase() === (value.code || value.name || '').trim().toUpperCase()) === assignedIndex
    );

    let rawRole = (engineer as any).role || engineer.title?.trim() || 'Nhân viên';
    if (rawRole === 'Nhân viên/Thợ') rawRole = 'Nhân viên';
    
    const removeAccents = (str: string) => {
      return str.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D");
    };
    
    const cleanRole = removeAccents(rawRole).toUpperCase().replace(/\s+/g, '-');
    const cleanName = removeAccents(engineer.name).toUpperCase().replace(/\s+/g, '-');

    let legacyCode = engineer.code || '';
    if (legacyCode.includes('/THO')) {
      legacyCode = legacyCode.replace('/THO', '');
    }

    // Khớp phòng ban theo departmentId -> departmentCode -> departmentName; chỉ fallback PB-UNASSIGNED khi cả 3 đều rỗng
    let assignedDeptId = engineer.departmentId;
    let assignedDeptCode = engineer.departmentCode;
    let assignedDeptName = engineer.departmentName || (engineer as any).department;

    const matchedDept = departments.find(
      (d) =>
        (assignedDeptId && d.id === assignedDeptId) ||
        (assignedDeptCode && d.code?.toUpperCase() === assignedDeptCode.toUpperCase()) ||
        (assignedDeptName && d.name.trim().toLowerCase() === assignedDeptName.trim().toLowerCase())
    );
    if (matchedDept) {
      assignedDeptId = matchedDept.id;
      assignedDeptCode = matchedDept.code;
      assignedDeptName = matchedDept.name;
    } else if (!assignedDeptId && !assignedDeptCode && !assignedDeptName) {
      const defaultDept = departments.find(d => d.code === 'PB-UNASSIGNED') || departments[0];
      if (defaultDept) {
        assignedDeptId = defaultDept.id;
        assignedDeptCode = defaultDept.code;
        assignedDeptName = defaultDept.name;
      }
    }

    return {
      ...engineer,
      assignedProjects,
      code: legacyCode || `TSM-${cleanRole}-${cleanName}`,
      departmentId: assignedDeptId,
      departmentCode: assignedDeptCode,
      departmentName: assignedDeptName,
      team: assignedProjects[0]?.name || 'Chưa gán dự án',
      locked: (engineer as any).isLocked || false,
      username: (engineer as any).username || '',
      role: rawRole,
    };
  }).filter((person) => {
    if (isTechnicalAdminUser(person)) return false;
    
    const term = searchTerm.toLowerCase();
    const termDigits = term.replace(/\D/g, '');
    const personPhoneDigits = (person.phone || '').replace(/\D/g, '');
    const matchSearch = !term 
      || person.name.toLowerCase().includes(term)
      || person.code.toLowerCase().includes(term)
      || person.role.toLowerCase().includes(term)
      || (person.phone && person.phone.toLowerCase().includes(term))
      || (termDigits.length >= 3 && personPhoneDigits.includes(termDigits));

    const matchDepartment = selectedDepartmentFilter === 'all'
      || person.departmentId === selectedDepartmentFilter
      || person.departmentCode?.toUpperCase() === selectedDepartmentFilter.toUpperCase()
      || departments.find(d => d.id === selectedDepartmentFilter)?.name.toLowerCase() === (person.departmentName || (person as any).department || '').trim().toLowerCase();

    const matchFilter = (filter === 'all'
      || (filter === 'manager' && person.role.includes('Quản lý'))
      || (filter === 'worker' && person.role.includes('Nhân viên'))
      || (filter === 'active' && !person.locked)
      || (filter === 'locked' && person.locked)) && matchDepartment;
    const matchRole = filterRole === 'all' || (person.title || person.role || '').trim().toLowerCase() === filterRole.toLowerCase();
    const matchPersonStatus = filterPersonStatus === 'all' || (filterPersonStatus === 'active' ? !person.locked : Boolean(person.locked));
    return matchFilter && matchSearch && matchRole && matchPersonStatus;
  }).sort((a, b) => {
    // Sắp xếp ổn định cố định: Theo ngày tạo (created_at / createdAt)
    const timeA = new Date(a.createdAt || (a as any).created_at || 0).getTime();
    const timeB = new Date(b.createdAt || (b as any).created_at || 0).getTime();
    if (timeA && timeB && timeA !== timeB) return timeA - timeB;
    // Nếu cùng ngày tạo hoặc không có ngày: Sắp xếp theo tên A-Z
    return String(a.name || '').localeCompare(String(b.name || ''), 'vi');
  }), [engineers, filter, searchTerm, selectedDepartmentFilter, filterRole, filterPersonStatus, departments]);

  const openCreateModal = () => {
    resetForm();
    setIsFormOpen(true);
  };

  const openEditModal = (person: typeof people[number]) => {
    setEditingPersonId(person.id);
    setName(person.name || '');
    setEmail((person as any).email || '');
    setPermissions((person.permissions?.length ?? 0) > 0 ? person.permissions! : getDefaultPermissions(person.role || 'Nhân viên'));
    setPhone(person.phone || '');
    setEmergencyPhone((person as any).emergencyPhone || (person as any).emergency_phone || '');
    setJoinDate((person as any).joinDate || (person as any).join_date || '');
    setAddress((person as any).address || '');
    setIdentityNumber((person as any).identityNumber || (person as any).identity_number || '');
    setEmergencyContactName((person as any).emergencyContactName || (person as any).emergency_contact_name || '');
    setAvatar((person as any).avatar || '');
    setRole(person.role || (person as any).title || 'Nhân viên');
    setUsername((person as any).username || '');
    setPassword('');

    // Read projectCodes & roleLevel directly from engineer object in engineers store
    const eng = engineers.find(e => e.id === person.id) || person;
    const explicitLevel = (eng as any).roleLevel || (eng as any).role_level || '';
    if (explicitLevel) {
      setSelectedLevel(explicitLevel);
    } else {
      const roleStr = String(eng.role || eng.title || '').toLowerCase();
      if (roleStr.includes('giám đốc') || roleStr.includes('chủ tịch') || roleStr.includes('director')) {
        setSelectedLevel('level1');
      } else if (roleStr.includes('quản lý') || roleStr.includes('trưởng phòng') || roleStr.includes('chỉ huy trưởng') || roleStr.includes('manager')) {
        setSelectedLevel('level2');
      } else {
        setSelectedLevel(null);
      }
    }
    const rawProjectCodes = (eng as any).projectCodes || (eng as any).project_codes || [];
    const initialCodes = Array.isArray(rawProjectCodes) ? rawProjectCodes : [];
    
    setSelectedProjectCodes(initialCodes);

    // Set department
    const fallbackDeptName = (eng.departmentName || (eng as any).department || '').trim();
    const fallbackDeptCode = (eng.departmentCode || '').trim();
    const foundDept = departments.find(d =>
      d.id === eng.departmentId ||
      (fallbackDeptCode && d.code?.toUpperCase() === fallbackDeptCode.toUpperCase()) ||
      (fallbackDeptName && d.name.toLowerCase() === fallbackDeptName.toLowerCase())
    );
    if (foundDept) {
      setEditingDeptFallback(null);
      setDepartmentId(foundDept.id);
    } else if (eng.departmentId || fallbackDeptName || fallbackDeptCode) {
      const fallbackId = eng.departmentId || `__legacy_${fallbackDeptCode || fallbackDeptName}`;
      setEditingDeptFallback({
        id: fallbackId,
        code: fallbackDeptCode,
        name: fallbackDeptName || fallbackDeptCode || 'Phòng ban hiện tại',
      });
      setDepartmentId(fallbackId);
    } else {
      setEditingDeptFallback(null);
      setDepartmentId('');
    }

    setIsFormOpen(true);
  };

  const handleAvatarUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      triggerToast('Vui lòng chọn tệp hình ảnh!', 'warning');
      return;
    }
    setAvatarUploading(true);
    try {
      const result = await uploadAttachment(file, 'personnel_avatars');
      setAvatar(result.url);
      triggerToast('Đã tải ảnh nhân sự lên!', 'success');
    } catch (error: any) {
      triggerToast(`Không thể tải ảnh lên: ${error?.message || 'Lỗi không xác định'}`, 'warning');
    } finally {
      setAvatarUploading(false);
    }
  };

  const resolveDepartmentForSave = (deptId: string) => {
    const isUuidStr = (v?: string) =>
      typeof v === 'string' &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v.trim());
    const rawDeptObj = departments.find(d => d.id === deptId);
    if (rawDeptObj) {
      if (!isUuidStr(rawDeptObj.id) && rawDeptObj.code) {
        const uuidMatch = departments.find(
          d => isUuidStr(d.id) && d.code?.toUpperCase() === rawDeptObj.code?.toUpperCase()
        );
        if (uuidMatch) return uuidMatch;
      }
      return rawDeptObj;
    }
    if (editingDeptFallback && editingDeptFallback.id === deptId) {
      return {
        id: isUuidStr(editingDeptFallback.id) ? editingDeptFallback.id : undefined,
        code: editingDeptFallback.code || undefined,
        name: editingDeptFallback.name || undefined,
      };
    }
    return undefined;
  };

  const handleSavePerson = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!name.trim() || submitting) return;
    if (avatarUploading) {
      triggerToast('Vui lòng chờ ảnh tải lên hoàn tất trước khi lưu!', 'warning');
      return;
    }
    // Nhân sự mới cần được gán ít nhất một dự án; hồ sơ đã có thì vẫn
    // cho phép lưu thông tin cá nhân/ảnh kể cả khi không gán dự án nào.
    if (!editingPersonId && selectedProjectCodes.length === 0) {
      triggerToast('Vui lòng chọn ít nhất 1 dự án cho nhân sự!', 'warning');
      return;
    }
    
    const finalProjectCodes = selectedProjectCodes;
    
    setSubmitting(true);
    try {
      if (editingPersonId) {
        const selectedDeptObj = resolveDepartmentForSave(departmentId);
        const cleanRoleValue = role.trim() || 'Nhân viên';
        await updateEngineer(editingPersonId, {
          name: name.trim(),
          avatar,
          email: email.trim(),
          phone,
          emergencyPhone,
          joinDate: joinDate ? joinDate.trim() : null,
          address,
          identityNumber,
          emergencyContactName,
          role: cleanRoleValue,
          title: cleanRoleValue,
          ...(selectedLevel ? { roleLevel: selectedLevel } : {}),
          ...(username ? { username: username.trim() } : {}),
          ...(password ? { password } : {}),
          projectCodes: finalProjectCodes,
          permissions,
          departmentId: selectedDeptObj ? selectedDeptObj.id : undefined,
          departmentCode: selectedDeptObj ? selectedDeptObj.code : undefined,
          departmentName: selectedDeptObj ? selectedDeptObj.name : undefined,
        } as any);

        // Synchronize updated personnel with projects member arrays
        const engId = editingPersonId;
        const targetCodesUpper = finalProjectCodes.map(c => String(c || '').trim().toUpperCase());
        const projectSyncPromises: Promise<any>[] = [];
        
        for (const proj of projects) {
          const pCodeUpper = String(proj.code || '').trim().toUpperCase();
          const pIdUpper = String(proj.id || '').trim().toUpperCase();
          const currentMembers = Array.isArray(proj.members) ? proj.members : [];
          const currentMemberIds = Array.isArray(proj.memberIds) ? proj.memberIds : [];
          
          const isAssigned = targetCodesUpper.includes(pCodeUpper) || targetCodesUpper.includes(pIdUpper);
          const hasMember = currentMembers.includes(engId) || currentMemberIds.includes(engId);

          if (isAssigned && !hasMember) {
            const nextMembers = Array.from(new Set([...currentMembers, engId]));
            const nextMemberIds = Array.from(new Set([...currentMemberIds, engId]));
            projectSyncPromises.push(useRealtimeStore.getState().updateProject(proj.id, { members: nextMembers, memberIds: nextMemberIds }));
          } else if (!isAssigned && hasMember) {
            const nextMembers = currentMembers.filter(m => m !== engId);
            const nextMemberIds = currentMemberIds.filter(m => m !== engId);
            projectSyncPromises.push(useRealtimeStore.getState().updateProject(proj.id, { members: nextMembers, memberIds: nextMemberIds }));
          }
        }
        if (projectSyncPromises.length > 0) {
          await Promise.all(projectSyncPromises).catch(err => console.warn('Project member sync failed:', err));
        }

        await Promise.all([fetchProjects(), fetchEngineers()]).catch(() => {});

        triggerToast(`Đã cập nhật nhân sự "${name.trim()}" thành công!`, 'success');
      } else {
        // KIỂM TRA TRÙNG LẶP TRƯỚC KHI TẠO MỚI
        const normalizeStr = (str: string) => (str || '').normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase().trim();
        const targetUsername = username.trim().toLowerCase();
        const targetName = normalizeStr(name);
        const targetPhone = phone.trim();

        const duplicate = engineers.find(eng => {
          if (eng.role === 'Quản trị viên' || (eng as any).username === 'admin') return false;
          const engUsername = ((eng as any).username || '').trim().toLowerCase();
          const engName = normalizeStr(eng.name || '');
          const engPhone = (eng.phone || '').trim();

          const matchUsername = targetUsername && engUsername && engUsername === targetUsername;
          const matchName = targetName && engName === targetName;
          const matchPhone = targetPhone && targetPhone.length >= 8 && engPhone === targetPhone;

          return matchUsername || matchName || (matchPhone && matchName);
        });

        if (duplicate) {
          triggerToast('Cảnh báo: Tên đăng nhập hoặc tài khoản này đã tồn tại trong hệ thống! Vui lòng kiểm tra lại.', 'warning');
          setSubmitting(false);
          return;
        }

        const selectedDeptObj = resolveDepartmentForSave(departmentId);
        const created = await createEngineer({
          name: name.trim(),
          avatar,
          email: email.trim(),
          phone,
          emergencyPhone,
          joinDate,
          address,
          identityNumber,
          emergencyContactName,
          role,
          title: role,
          ...(selectedLevel ? { roleLevel: selectedLevel } : {}),
          username: username.trim(),
          password,
          projectCodes: finalProjectCodes,
          permissions,
          departmentId: selectedDeptObj ? selectedDeptObj.id : undefined,
          departmentCode: selectedDeptObj ? selectedDeptObj.code : undefined,
          departmentName: selectedDeptObj ? selectedDeptObj.name : undefined,
        } as any);

        if (created && created.id) {
          const engId = created.id;

          // TỰ ĐỘNG PROVISION TÀI KHOẢN QUA EDGE FUNCTION NẾU CÓ EMAIL
          if (email.trim()) {
            try {
              const syncRes = await syncEngineerAuth(created, password);
              if (syncRes.success) {
                triggerToast(`Đã tạo hồ sơ và kích hoạt tài khoản đăng nhập cho "${name.trim()}"!`, 'success');
              } else {
                triggerToast(`Đã tạo hồ sơ "${name.trim()}", nhưng chưa kích hoạt tài khoản Auth: ${syncRes.error}`, 'warning');
              }
            } catch (authErr: any) {
              console.warn('Auto sync auth failed on create:', authErr);
              triggerToast(`Đã tạo hồ sơ "${name.trim()}", vui lòng bấm "Kích hoạt tài khoản" để cấp quyền đăng nhập.`, 'warning');
            }
          } else {
            triggerToast(`Đã tạo hồ sơ "${name.trim()}". Chưa kích hoạt tài khoản do chưa nhập email.`, 'info');
          }

          const targetCodesUpper = finalProjectCodes.map(c => String(c || '').trim().toUpperCase());
          const projectSyncPromises: Promise<any>[] = [];
          
          for (const proj of projects) {
            const pCodeUpper = String(proj.code || '').trim().toUpperCase();
            const pIdUpper = String(proj.id || '').trim().toUpperCase();
            const currentMembers = Array.isArray(proj.members) ? proj.members : [];
            const currentMemberIds = Array.isArray(proj.memberIds) ? proj.memberIds : [];
            
            const isAssigned = targetCodesUpper.includes(pCodeUpper) || targetCodesUpper.includes(pIdUpper);
            const hasMember = currentMembers.includes(engId) || currentMemberIds.includes(engId);

            if (isAssigned && !hasMember) {
              const nextMembers = Array.from(new Set([...currentMembers, engId]));
              const nextMemberIds = Array.from(new Set([...currentMemberIds, engId]));
              projectSyncPromises.push(useRealtimeStore.getState().updateProject(proj.id, { members: nextMembers, memberIds: nextMemberIds }));
            }
          }
          if (projectSyncPromises.length > 0) {
            await Promise.all(projectSyncPromises).catch(err => console.warn('Project member sync failed on create:', err));
          }
        }

        await Promise.all([fetchProjects(), fetchEngineers()]).catch(() => {});

        triggerToast(`Đã thêm nhân sự "${name.trim()}" và gán ${selectedProjectCodes.length} dự án!`, 'success');
      }
      await fetchProjects();
      await fetchEngineers();
      closeForm();
    } catch (e: any) {
      const translated = translateDbError(e?.response?.data || e, 'Không xác định');
      triggerToast(
        `${editingPersonId ? 'Lỗi khi cập nhật nhân sự: ' : 'Lỗi khi thêm nhân sự: '}${translated}`,
        'warning'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeletePerson = async (id: string, name: string) => {
    try {
      await deleteEngineer(id);
      projects.forEach(proj => {
        if ((proj.members && proj.members.includes(id)) || (proj.memberIds && proj.memberIds.includes(id))) {
          useRealtimeStore.getState().updateProject(proj.id, {
            members: (proj.members || []).filter(m => m !== id),
            memberIds: (proj.memberIds || []).filter(m => m !== id),
          });
        }
      });
      await fetchProjects();
      await fetchEngineers();
      triggerToast(`Đã xóa nhân sự "${name}"`, 'success');
    } catch (err: any) {
      triggerToast(`Lỗi khi xóa nhân sự: ${err?.response?.data?.error || err.message}`, 'warning');
    }
  };

  return (
    <div className="flex flex-col flex-1 min-h-full bg-slate-50 relative overflow-hidden select-none">
      {/* MOBILE HEADER */}
      <section className="md:hidden border-b border-slate-200 bg-white pl-3 pr-14 py-2 flex items-center justify-between h-11 shrink-0 z-30 select-none">
        <div className="flex items-center gap-1.5 shrink-0 min-w-0">
          <MobileMenuTrigger />
          <span className="page-title text-xs font-extrabold text-slate-900 border-l-4 border-[#002060] pl-2 uppercase tracking-wide shrink-0">
            Tổ chức
          </span>
          <span className="material-symbols-outlined text-slate-500 text-[11px] shrink-0 select-none">
            arrow_forward_ios
          </span>
          <span className="text-xs font-bold text-slate-700 shrink-0 truncate">
            {activeTab === 'department' ? 'Phòng ban' : activeTab === 'list' ? 'Nhân sự' : 'Tổng quan'}
          </span>
        </div>
      </section>

      {/* DESKTOP HEADER */}
      <section className="hidden md:block border-b border-slate-200 bg-white px-3 md:pr-20 md:h-12 shadow-sm">
        <div className="flex flex-row items-center justify-between gap-2 h-full">
          <div className="flex items-center gap-2 shrink-0">
            <MobileMenuTrigger />
            <h2 className="page-title text-base md:text-lg font-extrabold text-slate-900 border-l-4 border-primary pl-2 uppercase tracking-wide whitespace-nowrap">
              Tổ chức
            </h2>
            <span className="material-symbols-outlined text-slate-500 text-[13px] shrink-0 select-none">
              arrow_forward_ios
            </span>
            <span className="text-sm md:text-base font-bold text-slate-700 shrink-0 whitespace-nowrap">
              {activeTab === 'department' ? 'Phòng ban' : activeTab === 'list' ? 'Nhân sự' : 'Tổng quan'}
            </span>
          </div>

          <div className="flex items-center gap-2 justify-end w-auto flex-nowrap min-w-0">
            {activeTab === 'list' && (
              <div className="relative shrink-0">
                {(() => {
                  const activeCount = [
                    selectedDepartmentFilter !== 'all' ? selectedDepartmentFilter : '',
                    filterRole !== 'all' ? filterRole : '',
                    filterPersonStatus !== 'all' ? filterPersonStatus : '',
                  ].filter(Boolean).length;
                  const uniqueRoles = Array.from(new Set(engineers.map((p) => (p.title || p.role || '').trim()).filter(Boolean))) as string[];
                  return (
                    <>
                      <button
                        type="button"
                        onClick={() => setShowPersonnelFilterPopover((prev) => !prev)}
                        className={`ui-btn-toolbar rounded-md font-bold cursor-pointer transition-colors ${
                          activeCount > 0 || showPersonnelFilterPopover
                            ? 'bg-blue-50 text-[#002060]'
                            : 'bg-transparent text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        <span className="material-symbols-outlined text-[16px]">tune</span>
                        <span>Lọc</span>
                        {activeCount > 0 && (
                          <span className="ml-0.5 px-1.5 py-0.2 rounded-full bg-[#002060] text-white text-[11px] font-bold">
                            {activeCount}
                          </span>
                        )}
                      </button>

                      {showPersonnelFilterPopover && (
                        <div className="fixed inset-0 z-40" onClick={() => setShowPersonnelFilterPopover(false)} />
                      )}

                      {showPersonnelFilterPopover && (
                        <div className="absolute right-0 top-full mt-1.5 w-[310px] bg-white border border-slate-200 rounded-xl shadow-xl p-3.5 z-[100] space-y-3">
                          <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                            <span className="text-xs font-extrabold text-slate-800">Bộ lọc nhân sự</span>
                            {activeCount > 0 && (
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedDepartmentFilter('all');
                                  setFilterRole('all');
                                  setFilterPersonStatus('all');
                                }}
                                className="text-[11px] font-bold text-rose-600 hover:underline cursor-pointer"
                              >
                                Xóa bộ lọc
                              </button>
                            )}
                          </div>

                          <div>
                            <label className="block text-[11px] font-bold text-slate-500 mb-1">Phòng ban</label>
                            <CustomSelect
                              variant="toolbar"
                              value={selectedDepartmentFilter}
                              onChange={(e) => setSelectedDepartmentFilter(e.target.value)}
                              searchable={true}
                              className="w-full bg-slate-50 hover:bg-slate-100 text-slate-800"
                            >
                              <option value="all">-- Tất cả phòng ban ({engineers.length}) --</option>
                              {departments.map((dept) => {
                                const count = people.filter(p =>
                                  p.departmentId === dept.id ||
                                  p.departmentCode?.toUpperCase() === dept.code.toUpperCase() ||
                                  (p.departmentName && p.departmentName.toLowerCase() === dept.name.toLowerCase()) ||
                                  ((p as any).department && (p as any).department.toLowerCase() === dept.name.toLowerCase())
                                ).length;
                                return (
                                  <option key={dept.id} value={dept.id}>
                                    {dept.name} ({count}) {dept.status === 'INACTIVE' ? '- Ngừng dùng' : ''}
                                  </option>
                                );
                              })}
                            </CustomSelect>
                          </div>

                          <div>
                            <label className="block text-[11px] font-bold text-slate-500 mb-1">Vai trò / Chức danh</label>
                            <CustomSelect
                              variant="toolbar"
                              value={filterRole}
                              onChange={(e) => setFilterRole(e.target.value)}
                              searchable={true}
                              className="w-full bg-slate-50 hover:bg-slate-100 text-slate-800"
                            >
                              <option value="all">-- Tất cả chức danh --</option>
                              {uniqueRoles.map((r) => (
                                <option key={r} value={r}>{r}</option>
                              ))}
                            </CustomSelect>
                          </div>

                          <div>
                            <label className="block text-[11px] font-bold text-slate-500 mb-1">Trạng thái</label>
                            <CustomSelect
                              variant="toolbar"
                              value={filterPersonStatus}
                              onChange={(e) => setFilterPersonStatus(e.target.value)}
                              className="w-full bg-slate-50 hover:bg-slate-100 text-slate-800"
                            >
                              <option value="all">Tất cả trạng thái</option>
                              <option value="active">Đang hoạt động</option>
                              <option value="inactive">Ngừng hoạt động</option>
                            </CustomSelect>
                          </div>
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>
            )}
            {/* Search Input (Desktop Only) */}
            {activeTab === 'list' && (
              <div className="relative flex-1 min-w-[120px] md:w-56 md:flex-initial">
                <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500 text-xs">search</span>
                <input
                  type="text"
                  placeholder="Tìm nhân sự..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-full bg-slate-100 border border-transparent rounded-md pl-8 pr-2 py-1 text-xs focus:outline-none focus:ring-1 focus:ring-primary/30 focus:border-slate-300 focus:bg-white transition-all h-9 md:h-8"
                />
              </div>
            )}

            {activeTab !== 'overview' && (
              <>
                <span className="h-8 px-2 flex items-center text-primary text-xs font-bold whitespace-nowrap shrink-0 order-2">
                  {activeTab === 'department'
                    ? `${departments.length} phòng ban`
                    : `${engineers.filter(e => !isTechnicalAdminUser(e)).length} nhân sự`
                  }
                </span>

                {/* Menu Gộp Nhập / Xuất file */}
                <div className="order-3 shrink-0">
                  <ImportExportDropdown
                    onExportExcel={handleExportExcel}
                    onExportCsv={handleExportExcel}
                    onExportPdf={() => printCurrentView()}
                    onExportWord={handleExportExcel}
                  />
                </div>
              </>
            )}

            {activeTab === 'department' && (
              <>
                <button
                  type="button"
                  onClick={() => setShowAllDeptHistory(true)}
                  title="Lịch sử điều chuyển phòng ban"
                  className="order-4 ui-btn-toolbar rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-bold shadow-2xs cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[15px] text-primary">history</span>
                  <span className="hidden md:inline">Lịch sử điều chuyển</span>
                </button>
                <div id="dept-header-toolbar" className="contents" />
              </>
            )}

            {activeTab === 'list' && (hasPermission(user, 'MANAGE_USERS') || hasPermission(user, 'EDIT_USERS')) && (
              <button
                onClick={openCreateModal}
                title="Thêm nhân sự"
                className="order-4 bg-primary text-white ui-btn-toolbar w-9 md:w-auto px-0 md:px-3.5 rounded-md font-bold hover:opacity-90 shadow-xs cursor-pointer"
              >
                <span className="material-symbols-outlined text-[14px]">add</span>
                <span className="hidden md:inline">Thêm nhân sự</span>
              </button>
            )}
          </div>
        </div>
      </section>

      {isOpsErp && (
        <div className="hidden md:flex ui-tab-bar px-4 border-[#D4D4D8] shrink-0">
          {([
            { key: 'overview', label: 'Tổng quan', icon: 'analytics' },
            { key: 'department', label: 'Phòng ban', icon: 'corporate_fare' },
            { key: 'list', label: 'Danh sách nhân sự', icon: 'groups' },
          ] as const).map((t) => {
            const isTabActive = activeTab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => {
                  setActiveTab(t.key);
                  const next = new URLSearchParams(searchParams);
                  next.set('tab', t.key);
                  setSearchParams(next, { replace: true });
                }}
                className={`ui-tab-btn ${
                  isTabActive
                    ? 'border-[#932616] text-[#932616] font-bold'
                    : 'border-transparent text-[#52525B] hover:text-[#18181B]'
                }`}
              >
                <span className="material-symbols-outlined text-[15px]">{t.icon}</span>
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* NỘI DUNG THEO TỪNG TAB */}
      {activeTab === 'overview' && (
        <PersonnelOverviewTab
          engineers={engineers}
          departments={departments}
          onOpenProfile={(person) => openEditModal(person as any)}
          onNavigateList={(filters) => {
            if (filters?.departmentId) setSelectedDepartmentFilter(filters.departmentId);
            else setSelectedDepartmentFilter('all');
            if (filters?.status) setFilterPersonStatus(filters.status);
            else setFilterPersonStatus('all');
            if (filters?.role) setFilterRole(filters.role);
            else setFilterRole('all');
            handleSelectTab('list');
          }}
          onNavigateDepartments={() => handleSelectTab('department')}
        />
      )}

      {activeTab === 'department' && (
        <DepartmentManagementView
          engineers={engineers}
          onSelectDepartmentFilter={(deptId) => {
            setSelectedDepartmentFilter(deptId);
            handleSelectTab('list');
          }}
          isInline={true}
        />
      )}

      {activeTab === 'list' && (
        <div className="flex-1 w-full max-w-full overflow-hidden flex flex-col">
          {/* MOBILE PERSONNEL SUB-TOOLBAR (Single Compact Row) */}
          <div className="md:hidden bg-white border-b border-slate-200 p-2 flex items-center gap-2 shrink-0">
            <div className="relative flex-1 min-w-0">
              <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500 text-xs">
                search
              </span>
              <input
                type="text"
                placeholder="Tìm tên, mã, SĐT, email..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-lg pl-8 pr-2 h-8 text-[11px] font-medium focus:outline-none focus:border-primary focus:bg-white transition-all"
              />
            </div>

            {/* Filter Trigger Button */}
            <button
              type="button"
              onClick={() => setIsPersonnelFilterSheetOpen(true)}
              className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white text-slate-800 text-xs font-semibold flex items-center gap-1 shrink-0 cursor-pointer active:scale-95 transition-all shadow-2xs relative"
              title="Bộ lọc nhân sự"
            >
              <span className="material-symbols-outlined text-sm">tune</span>
              <span>Lọc</span>
              {(selectedDepartmentFilter !== 'all' || filter !== 'all') && (
                <span className="w-1.5 h-1.5 rounded-full bg-primary shrink-0 absolute top-1 right-1" />
              )}
            </button>

            <ImportExportDropdown
              onExportExcel={handleExportExcel}
              onExportCsv={handleExportExcel}
              onExportPdf={() => printCurrentView()}
              onExportWord={handleExportExcel}
            />

            {(hasPermission(user, 'MANAGE_USERS') || hasPermission(user, 'EDIT_USERS')) && (
              <button
                onClick={openCreateModal}
                title="Thêm nhân sự"
                className="h-8 w-8 bg-[#002060] text-white rounded-lg text-xs font-bold flex items-center justify-center shadow-2xs shrink-0 active:scale-95 cursor-pointer"
              >
                <span className="material-symbols-outlined text-[18px]">add</span>
              </button>
            )}
          </div>

        <section className="flex-1 grid grid-cols-1 gap-0 overflow-hidden">
          <div className="bg-white border-b border-r border-slate-200 shadow-xs overflow-hidden flex flex-col">

            {/* MOBILE STAFF FILTER TABS (Grid 4 Columns Equal, Underline) */}
            <div className="md:hidden grid grid-cols-4 w-full bg-white border-b border-slate-200 select-none text-center">
              <button
                type="button"
                onClick={() => setFilter('all')}
                className={`py-2 px-1 text-[11px] font-bold border-b-2 transition-colors cursor-pointer ${
                  filter === 'all' ? 'border-[#002060] text-[#002060] bg-blue-50/30' : 'border-transparent text-slate-500'
                }`}
              >
                Tất cả ({people.length})
              </button>
              <button
                type="button"
                onClick={() => setFilter('manager')}
                className={`py-2 px-1 text-[11px] font-bold border-b-2 transition-colors cursor-pointer ${
                  filter === 'manager' ? 'border-[#002060] text-[#002060] bg-blue-50/30' : 'border-transparent text-slate-500'
                }`}
              >
                Quản lý
              </button>
              <button
                type="button"
                onClick={() => setFilter('worker')}
                className={`py-2 px-1 text-[11px] font-bold border-b-2 transition-colors cursor-pointer ${
                  filter === 'worker' ? 'border-[#002060] text-[#002060] bg-blue-50/30' : 'border-transparent text-slate-500'
                }`}
              >
                Nhân viên
              </button>
              <button
                type="button"
                onClick={() => setFilter('active')}
                className={`py-2 px-1 text-[11px] font-bold border-b-2 transition-colors cursor-pointer ${
                  filter === 'active' ? 'border-[#002060] text-[#002060] bg-blue-50/30' : 'border-transparent text-slate-500'
                }`}
              >
                Hoạt động
              </button>
            </div>

            {/* MOBILE STAFF CARD LIST (Flush Zero-Margin, NO EMOJIS) */}
            <div className="md:hidden flex-1 overflow-y-auto bg-white divide-y divide-slate-200 pb-[calc(80px+env(safe-area-inset-bottom,0px))] custom-scrollbar">
              {people.length === 0 ? (
                <div className="py-12 px-4 text-center text-slate-500 bg-white border-b border-slate-200">
                  <span className="material-symbols-outlined text-4xl block mb-2 text-slate-300">
                    badge
                  </span>
                  <span className="text-xs font-medium">Không tìm thấy nhân sự nào.</span>
                </div>
              ) : (
                people.map((person) => {
                  const projectCount = (person.projectCodes || (person as any).project_codes || []).length;

                  return (
                    <div
                      key={person.id}
                      onClick={() => setViewingOverviewPerson(person)}
                      className="w-full px-3 py-3 active:bg-slate-50 transition-colors cursor-pointer relative"
                    >
                      {/* Row 1: Avatar + Name + Role/Department + Status */}
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          <div /* allow-badge-border */ className="w-9 h-9 rounded-full bg-[#002060] text-white font-bold text-xs flex items-center justify-center uppercase shrink-0 border border-slate-200 shadow-2xs">
                            {(person as any).avatar ? (
                              <img src={(person as any).avatar} alt="" className="w-full h-full object-cover rounded-full" />
                            ) : (
                              person.name ? person.name.charAt(0) : 'N'
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <h4 className="text-sm font-bold text-slate-900 truncate leading-snug">{person.name}</h4>
                            <span className="text-[11px] text-slate-500 font-medium block truncate">
                              {person.title || person.role || 'Kỹ sư'} {person.departmentName ? `• ${person.departmentName}` : ''}
                            </span>
                          </div>
                        </div>

                        <StatusDot
                          status={person.isLocked ? 'Đã khóa' : 'Hoạt động'}
                          tone={person.isLocked ? 'danger' : 'success'}
                        />
                      </div>

                      {/* Row 2: Metadata (Mail, Phone, Code, Projects — NO EMOJIS) */}
                      <div className="flex items-center flex-wrap gap-x-3 gap-y-1 mt-1.5 text-[11px] text-slate-600">
                        {person.email && (
                          <span className="inline-flex items-center gap-1 shrink-0">
                            <span className="material-symbols-outlined text-[14px] text-slate-500 shrink-0">mail</span>
                            <span className="truncate max-w-[150px]">{person.email}</span>
                          </span>
                        )}
                        {person.phone && (
                          <span className="inline-flex items-center gap-1 shrink-0">
                            <span className="material-symbols-outlined text-[14px] text-slate-500 shrink-0">call</span>
                            <span>{formatPhoneNumber(person.phone)}</span>
                          </span>
                        )}
                        <span className="inline-flex items-center gap-1 shrink-0">
                          <span className="material-symbols-outlined text-[14px] text-slate-500 shrink-0">badge</span>
                          <span>Mã: <b className="font-sans tabular-nums text-[#002060]">{person.code || person.username}</b></span>
                        </span>
                        <span className="inline-flex items-center gap-1 shrink-0">
                          <span className="material-symbols-outlined text-[14px] text-slate-500 shrink-0">folder</span>
                          <span>{projectCount} dự án</span>
                        </span>
                      </div>

                      {/* Row 3: Action Buttons (Chi tiết, Sửa / Phân quyền, Khóa/Mở, Xóa) */}
                      <div className="flex flex-wrap items-center gap-1.5 mt-2.5" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          onClick={() => setViewingOverviewPerson(person)}
                          className="h-8 px-2.5 rounded-md border border-slate-200 bg-white text-slate-700 text-xs font-semibold inline-flex items-center gap-1 active:opacity-90 transition-all cursor-pointer shadow-2xs"
                        >
                          <span className="material-symbols-outlined text-sm">visibility</span>
                          <span>Chi tiết</span>
                        </button>

                        {canManageTargetPerson(person) && (
                          <button
                            type="button"
                            onClick={() => openEditModal(person)}
                            className="h-8 px-2.5 rounded-md border border-slate-200 bg-white text-slate-700 text-xs font-semibold inline-flex items-center gap-1 active:opacity-90 transition-all cursor-pointer shadow-2xs"
                          >
                            <span className="material-symbols-outlined text-sm">edit</span>
                            <span>Sửa</span>
                          </button>
                        )}

                        {canLockOrDeleteTargetPerson(person) && (
                          <>
                            <button
                              type="button"
                              onClick={() => toggleLock(person)}
                              className={`h-8 px-2.5 rounded-md border text-xs font-semibold inline-flex items-center gap-1 active:opacity-90 transition-all cursor-pointer shadow-2xs ${
                                (person.isLocked ?? person.locked)
                                  // allow-badge-border
                                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                                  : 'border-slate-200 bg-slate-50 text-slate-700'
                              }`}
                            >
                              <span className="material-symbols-outlined text-sm">
                                {(person.isLocked ?? person.locked) ? 'lock_open' : 'lock'}
                              </span>
                              <span>{(person.isLocked ?? person.locked) ? 'Mở khóa' : 'Khóa'}</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => setDeletingPerson({ id: person.id, name: person.name })}
                              // allow-badge-border
                              className="h-8 px-2.5 rounded-md border border-rose-200 bg-rose-50 text-rose-700 text-xs font-semibold inline-flex items-center gap-1 active:opacity-90 transition-all cursor-pointer shadow-2xs"
                              title="Xóa nhân sự"
                            >
                              <span className="material-symbols-outlined text-sm">delete</span>
                              <span>Xóa</span>
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* DESKTOP PERSONNEL VIEW */}
            <div className="hidden md:flex flex-col flex-1 min-h-0 overflow-hidden">
            <PullToRefresh onRefresh={async () => { await Promise.all([fetchEngineers(), fetchProjects()]); }} className="flex-1 overflow-x-auto overflow-y-auto custom-scrollbar relative p-0">
            {/* 1. DẠNG THẺ (GRID) - Hồ sơ nhân sự đầy đủ */}
            {viewMode === 'grid' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
                {people.map((person) => {
                  const kpi = computePersonKpi(person, tasks);
                  const canEditPerson = canManageTargetPerson(person);
                  return (
                    <div
                      key={person.id}
                      onClick={() => setViewingOverviewPerson(person)}
                      className={`p-4 rounded-lg border bg-white shadow-2xs hover: transition-all flex flex-col justify-between cursor-pointer hover:border-primary/50 group ${
                        // allow-badge-border
                        person.locked ? 'border-red-200 bg-red-50/20' : 'border-slate-200'
                      }`}
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2 mb-3">
                          <div className="flex items-center gap-3">
                            <div /* allow-badge-border */ className="h-12 w-12 shrink-0 overflow-hidden rounded-full border border-slate-200 bg-slate-100 flex items-center justify-center">
                              {(person as any).avatar ? (
                                <img src={(person as any).avatar} alt="" className="h-full w-full object-cover" />
                              ) : (
                                <span className="material-symbols-outlined text-2xl text-slate-500">person</span>
                              )}
                            </div>
                            <div className="min-w-0">
                              <h3 className="text-xs sm:text-sm font-bold text-slate-900 truncate group-hover:text-primary transition-colors" title={person.name}>
                                {person.name}
                              </h3>
                              <div className="text-[11px] font-medium text-slate-500 truncate">{person.role}</div>
                              <span className="text-[11px] font-sans tabular-nums text-primary font-semibold">{person.code}</span>
                            </div>
                          </div>
                          <StatusDot
                            status={person.locked ? 'Bị khóa' : 'Hoạt động'}
                            tone={person.locked ? 'danger' : 'success'}
                          />
                        </div>

                        <div className="space-y-1.5 py-2 border-t border-slate-100 text-[11px] text-slate-600">
                          <div className="flex items-center gap-1.5 truncate">
                            <span className="material-symbols-outlined text-[14px] text-slate-500">phone</span>
                            <span>{formatPhoneNumber(person.phone)}</span>
                          </div>
                          <div className="flex items-center gap-1.5 truncate">
                            <span className="material-symbols-outlined text-[14px] text-slate-500">folder</span>
                            <span>{person.assignedProjects.length} dự án tham gia</span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <span className="material-symbols-outlined text-[14px] text-slate-500">task_alt</span>
                            <span>KPI: <b>{kpi.completedCount}/{kpi.totalCount}</b> ({kpi.percent}%)</span>
                          </div>
                        </div>
                      </div>

                      <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-1.5 mt-2" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          onClick={() => setViewingOverviewPerson(person)}
                          className="px-2.5 py-1 rounded-md text-[11px] font-bold bg-primary/10 hover:bg-primary text-primary hover:text-white transition-all flex items-center gap-1 shadow-2xs"
                        >
                          <span className="material-symbols-outlined text-[13px]">dashboard</span>
                          <span>Tổng quan</span>
                        </button>
                        <div className="flex items-center gap-1.5">
                          {canEditPerson && (
                            <>
                              {canLockOrDeleteTargetPerson(person) && (
                                <button
                                  onClick={() => toggleLock(person)}
                                  className={`px-2 py-1 rounded text-[11px] font-bold border transition-all ${
                                    // allow-badge-border
                                    (person.isLocked ?? person.locked) ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-slate-50 text-slate-700 border-slate-200'
                                  }`}
                                >
                                  {(person.isLocked ?? person.locked) ? 'Mở khóa' : 'Khóa'}
                                </button>
                              )}
                              <button
                                onClick={() => openEditModal(person)}
                                className="px-2 py-1 rounded text-[11px] font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200"
                              >
                                Sửa
                              </button>
                              <button
                                onClick={() => setTransferringPerson(person)}
                                title="Điều chuyển phòng ban"
                                // allow-badge-border
                                className="px-2 py-1 rounded text-[11px] font-bold bg-blue-50 hover:bg-blue-100 text-primary border border-blue-200"
                              >
                                Chuyển phòng
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* 2. THẺ THU GỌN (COMPACT_GRID) - Avatar + tên + vai trò */}
            {viewMode === 'compact_grid' && (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-2.5">
                {people.map((person) => {
                  const canEditPerson = canManageTargetPerson(person);
                  return (
                    <div
                      key={person.id}
                      onClick={() => setViewingOverviewPerson(person)}
                      className={`p-2.5 rounded-lg border bg-white shadow-2xs hover:shadow-xs transition-all flex items-center gap-2.5 cursor-pointer hover:border-primary/50 group ${
                        // allow-badge-border
                        person.locked ? 'border-red-200 bg-red-50/10' : 'border-slate-200'
                      }`}
                    >
                      <div /* allow-badge-border */ className="h-9 w-9 shrink-0 overflow-hidden rounded-full border border-slate-200 bg-slate-100 flex items-center justify-center">
                        {(person as any).avatar ? (
                          <img src={(person as any).avatar} alt="" className="h-full w-full object-cover" />
                        ) : (
                          <span className="material-symbols-outlined text-xl text-slate-500">person</span>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-bold text-slate-800 truncate" title={person.name}>
                          {person.name}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">{person.role}</div>
                      </div>
                      <span className={`w-2 h-2 rounded-full shrink-0 ${person.locked ? 'bg-red-500' : 'bg-emerald-500'}`} />
                    </div>
                  );
                })}
              </div>
            )}

            {/* 3. BẢNG GỌN (TABLE) - Danh sách nhân sự rút gọn */}
            {viewMode === 'table' && (
              <div className="overflow-x-auto table-scrollbar custom-scrollbar">
                <table className="w-full text-[11px] sm:text-xs text-left border-collapse min-w-[700px]">
                <thead className="sticky top-0 z-20 bg-slate-50 text-slate-700 font-semibold text-[11px] sm:text-[11px] border-b border-slate-200">
                  <tr>
                    <th className="p-2 sm:p-2.5 bg-slate-50">Họ tên</th>
                    <th className="p-2 sm:p-2.5 bg-slate-50">Tài khoản</th>
                    <th className="p-2 sm:p-2.5 bg-slate-50">Vai trò</th>
                    <th className="p-2 sm:p-2.5 bg-slate-50">SĐT</th>
                    <th className="p-2 sm:p-2.5 bg-slate-50 text-center">Trạng thái</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {people.map((person) => {
                    const canEditPerson = canManageTargetPerson(person);
                    return (
                      <tr
                        key={person.id}
                        className="cursor-pointer hover:bg-slate-50 transition-colors"
                        onClick={() => setViewingOverviewPerson(person)}
                      >
                        <td className="p-2 sm:p-2.5 font-semibold text-slate-900">
                          <div className="flex items-center gap-2">
                            <div /* allow-badge-border */ className="h-6 w-6 shrink-0 overflow-hidden rounded-full border border-slate-200 bg-slate-100 flex items-center justify-center">
                              {(person as any).avatar ? <img src={(person as any).avatar} alt="" className="h-full w-full object-cover" /> : <span className="material-symbols-outlined text-sm text-slate-500">person</span>}
                            </div>
                            <span>{person.name}</span>
                          </div>
                        </td>
                        <td className="p-2 sm:p-2.5 text-slate-600 font-sans tabular-nums text-[11px]">{person.username || '-'}</td>
                        <td className="p-2 sm:p-2.5 text-slate-700">{person.role}</td>
                        <td className="p-2 sm:p-2.5 text-slate-600">{formatPhoneNumber(person.phone)}</td>
                        <td className="p-2 sm:p-2.5 text-center">
                          <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${person.locked ? 'bg-red-50 text-red-700' : 'bg-emerald-50 text-emerald-700'}`}>
                            {person.locked ? 'Bị khóa' : 'Hoạt động'}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            )}

            {/* 4. BẢNG CHI TIẾT (TABLE_DETAILED) - Đầy đủ thông tin, dự án, KPI, trạng thái */}
            {viewMode === 'table_detailed' && (
              <div className="overflow-x-auto table-scrollbar custom-scrollbar">
                <table className="w-full text-[11px] sm:text-xs text-left border-collapse table-fixed min-w-[1050px]">
                  <colgroup>
                    <col style={{ width: colWidths.col_name }} />
                    <col style={{ width: colWidths.col_username }} />
                    <col style={{ width: colWidths.col_auth }} />
                    <col style={{ width: colWidths.col_role }} />
                    <col style={{ width: colWidths.col_status }} />
                    {(hasPermission(user, 'MANAGE_USERS') || hasPermission(user, 'EDIT_USERS')) && (
                      <col style={{ width: colWidths.col_actions }} />
                    )}
                  </colgroup>
                  <thead className="sticky top-0 z-20 bg-slate-50 text-slate-700 font-semibold text-[11px] sm:text-[11px] shadow-[0_1px_2px_rgba(0,0,0,0.05)] border-b border-slate-200 select-none">
                    <tr>
                      <th className="text-left py-2 px-3 bg-slate-50 relative group/th">
                        <span>Họ tên</span>
                        <ColumnResizeHandle colKey="col_name" onResizeStart={startColResize} />
                      </th>
                      <th className="text-left py-2 px-2.5 bg-slate-50 relative group/th">
                        <span>Tài khoản</span>
                        <ColumnResizeHandle colKey="col_username" onResizeStart={startColResize} />
                      </th>
                      <th className="text-left py-2 px-2.5 bg-slate-50 relative group/th">
                        <span>Tài khoản Auth</span>
                        <ColumnResizeHandle colKey="col_auth" onResizeStart={startColResize} />
                      </th>
                      <th className="text-left py-2 px-2.5 bg-slate-50 relative group/th">
                        <span>Vai trò / Chức danh</span>
                        <ColumnResizeHandle colKey="col_role" onResizeStart={startColResize} />
                      </th>
                      <th className="text-left py-2 px-2.5 bg-slate-50 relative group/th">
                        <span>Trạng thái</span>
                        <ColumnResizeHandle colKey="col_status" onResizeStart={startColResize} />
                      </th>
                      {(hasPermission(user, 'MANAGE_USERS') || hasPermission(user, 'EDIT_USERS')) && (
                        <th className="text-center py-2 px-1.5 bg-slate-50 w-[48px] whitespace-nowrap">Thao tác</th>
                      )}
                    </tr>
                  </thead>
                <tbody className="divide-y divide-slate-100">
                  {people.map((person) => {
                    const kpi = computePersonKpi(person, tasks);
                    const canEditPerson = canManageTargetPerson(person);
                    return (
                      <tr
                        key={person.id}
                        className="cursor-pointer hover:bg-slate-50 transition-colors"
                        onClick={() => setViewingOverviewPerson(person)}
                      >
                        <td className="py-1.5 px-3 text-xs font-semibold text-slate-900 tracking-tight min-w-[155px] whitespace-nowrap">
                          <div className="flex items-center gap-2">
                            <div /* allow-badge-border */ className="h-7 w-7 shrink-0 overflow-hidden rounded-full border border-slate-200 bg-slate-100 flex items-center justify-center">
                              {(person as any).avatar ? <img src={(person as any).avatar} alt="" className="h-full w-full object-cover" /> : <span className="material-symbols-outlined text-base text-slate-500">person</span>}
                            </div>
                            <span>{person.name}</span>
                          </div>
                        </td>
  
                        <td className="py-1.5 px-2.5 text-slate-700 font-semibold max-w-[110px] truncate whitespace-nowrap text-[11px] sm:text-xs" title={person.username || '-'}>{person.username || '-'}</td>
                        <td className="py-1.5 px-2.5 whitespace-nowrap">
                          {(() => {
                            const status = (person as any).accountStatus || (person as any).account_status || ((person as any).auth_user_id || (person as any).authUserId ? 'ACTIVE' : 'NOT_CREATED');
                            if (status === 'ACTIVE') {
                              return (
                                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 whitespace-nowrap">
                                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-600"></span>
                                  Đã kích hoạt
                                </span>
                              );
                            }
                            if (status === 'SYNC_ERROR') {
                              return (
                                <div className="flex items-center gap-1.5">
                                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-700 whitespace-nowrap" title={(person as any).syncError || (person as any).sync_error || 'Lỗi đồng bộ Auth'}>
                                    <span className="w-1.5 h-1.5 rounded-full bg-rose-600"></span>
                                    Lỗi Auth
                                  </span>
                                  {(hasPermission(user, 'MANAGE_USERS') || hasPermission(user, 'EDIT_USERS')) && (
                                    <button
                                      type="button"
                                      disabled={syncingId === person.id}
                                      onClick={async (e) => {
                                        e.stopPropagation();
                                        setSyncingId(person.id);
                                        try {
                                          const res = await syncEngineerAuth(person, (person as any).password || '123456');
                                          if (res.success) {
                                            triggerToast(`Đã đồng bộ lại tài khoản cho "${person.name}" thành công!`, 'success');
                                          } else {
                                            triggerToast(`Đồng bộ thất bại: ${res.error}`, 'warning');
                                          }
                                        } catch (err: any) {
                                          triggerToast(`Lỗi: ${err?.message}`, 'warning');
                                        } finally {
                                          setSyncingId(null);
                                        }
                                      }}
                                      className="p-1 rounded bg-rose-100 hover:bg-rose-200 text-rose-800 text-[11px] font-bold transition-all cursor-pointer"
                                      title="Thử lại đồng bộ tài khoản"
                                    >
                                      <span className="material-symbols-outlined text-[13px]">{syncingId === person.id ? 'sync' : 'refresh'}</span>
                                    </button>
                                  )}
                                </div>
                              );
                            }
                            return (
                              <div className="flex items-center gap-1.5">
                                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 whitespace-nowrap">
                                  <span className="w-1.5 h-1.5 rounded-full bg-amber-500"></span>
                                  Chưa tạo
                                </span>
                                {(hasPermission(user, 'MANAGE_USERS') || hasPermission(user, 'EDIT_USERS')) && (
                                  <button
                                    type="button"
                                    disabled={syncingId === person.id}
                                    onClick={async (e) => {
                                      e.stopPropagation();
                                      if (!(person as any).email) {
                                        triggerToast(`Vui lòng chỉnh sửa và bổ sung Email cho "${person.name}" trước khi kích hoạt!`, 'warning');
                                        openEditModal(person);
                                        return;
                                      }
                                      setSyncingId(person.id);
                                      try {
                                        const res = await syncEngineerAuth(person, (person as any).password || '123456');
                                        if (res.success) {
                                          triggerToast(`Đã kích hoạt tài khoản đăng nhập cho "${person.name}" thành công!`, 'success');
                                        } else {
                                          triggerToast(`Kích hoạt thất bại: ${res.error}`, 'warning');
                                        }
                                      } catch (err: any) {
                                        triggerToast(`Lỗi: ${err?.message}`, 'warning');
                                      } finally {
                                        setSyncingId(null);
                                      }
                                    }}
                                    // allow-badge-border
                                    className="px-2 py-0.5 rounded bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-[11px] font-bold transition-all cursor-pointer flex items-center gap-1 shadow-2xs"
                                    title="Kích hoạt tài khoản đăng nhập Supabase Auth"
                                  >
                                    <span className="material-symbols-outlined text-[12px]">{syncingId === person.id ? 'sync' : 'bolt'}</span>
                                    <span>{syncingId === person.id ? 'Đang tạo...' : 'Kích hoạt'}</span>
                                  </button>
                                )}
                              </div>
                            );
                          })()}
                        </td>
                        <td className="py-1.5 px-2.5 whitespace-nowrap">
                          <span className="text-[11px] sm:text-[11px] font-medium text-slate-700">
                            {person.role}
                          </span>
                        </td>
                      <td className="py-1.5 px-2.5 whitespace-nowrap"><span className={`text-[11px] sm:text-[11px] font-bold ${(person.isLocked ?? person.locked) ? 'text-red-700' : 'text-emerald-700'}`}>{(person.isLocked ?? person.locked) ? 'Bị khóa' : 'Đang hoạt động'}</span></td>
                      {(hasPermission(user, 'MANAGE_USERS') || hasPermission(user, 'EDIT_USERS')) && (
                        <td className="py-1.5 px-1.5 text-center w-[48px] whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                          <RowActionMenu
                            items={[
                              {
                                key: 'edit',
                                label: 'Chỉnh sửa hồ sơ',
                                icon: 'edit',
                                onClick: () => openEditModal(person),
                              },
                              {
                                key: 'transfer',
                                label: 'Chuyển phòng',
                                icon: 'swap_horiz',
                                onClick: () => setTransferringPerson(person),
                              },
                              {
                                key: 'lock',
                                label: (person.isLocked ?? person.locked) ? 'Mở khóa tài khoản' : 'Khóa tài khoản',
                                icon: (person.isLocked ?? person.locked) ? 'lock_open' : 'lock',
                                hidden: !canLockOrDeleteTargetPerson(person),
                                onClick: () => toggleLock(person),
                              },
                              {
                                key: 'delete',
                                label: 'Xóa nhân sự',
                                icon: 'delete',
                                danger: true,
                                hidden: !canLockOrDeleteTargetPerson(person),
                                onClick: () => setDeletingPerson({ id: person.id, name: person.name }),
                              },
                            ]}
                          />
                        </td>
                      )}
                    </tr>
                  );
                })}
                </tbody>
              </table>
              </div>
            )}

            {/* 5. KANBAN - Theo phòng ban / vai trò */}
            {viewMode === 'kanban' && (() => {
              const rolesList = Array.from(new Set(people.map(p => p.role || 'Chưa phân loại')));
              const kanbanCols = rolesList.map(r => ({
                id: r,
                title: r,
                items: people.filter(p => (p.role || 'Chưa phân loại') === r),
              }));

              return (
                <StatusKanbanBoard
                  columns={kanbanCols}
                  keyExtractor={(person) => person.id}
                  renderCard={(person) => {
                    const canEditPerson = canManageTargetPerson(person);
                    return (
                      <div
                        onClick={() => setViewingOverviewPerson(person)}
                        className="p-3 rounded-lg border bg-white shadow-2xs hover:shadow-xs transition-all cursor-pointer hover:border-primary/50 group"
                      >
                        <div className="flex items-center gap-2.5 mb-2">
                          <div /* allow-badge-border */ className="h-8 w-8 shrink-0 overflow-hidden rounded-full border border-slate-200 bg-slate-100 flex items-center justify-center">
                            {(person as any).avatar ? (
                              <img src={(person as any).avatar} alt="" className="h-full w-full object-cover" />
                            ) : (
                              <span className="material-symbols-outlined text-base text-slate-500">person</span>
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-bold text-slate-800 truncate">{person.name}</div>
                            <div className="text-[11px] font-sans tabular-nums text-primary font-semibold">{person.code}</div>
                          </div>
                          <span className={`w-2 h-2 rounded-full ${person.locked ? 'bg-red-500' : 'bg-emerald-500'}`} />
                        </div>
                        <div className="text-[11px] text-slate-500 flex items-center justify-between pt-1.5 border-t border-slate-100">
                          <span>{person.assignedProjects.length} dự án</span>
                          <span>{formatPhoneNumber(person.phone)}</span>
                        </div>
                      </div>
                    );
                  }}
                />
              );
            })()}
          </PullToRefresh>
        </div>
        </div>
      </section>
      </div>
      )}

      <Modal size={showPermissionsSection ? 'xl' : 'lg'} noPadding isOpen={isFormOpen} onClose={closeForm} title={editingPersonId ? `Chỉnh sửa nhân sự${name ? ` — ${name}` : ''}` : 'Thêm nhân sự'}>
        <form onSubmit={async (e) => { e.preventDefault(); if (loading || isSubmittingRef.current) return; isSubmittingRef.current = true; setLoading(true); try { await handleSavePerson(e); } finally { isSubmittingRef.current = false; setLoading(false); } }} className="bg-white">
<div className={showPermissionsSection ? 'grid grid-cols-1 lg:grid-cols-[42%_58%] divide-y lg:divide-y-0 lg:divide-x divide-slate-200' : 'flex flex-col divide-y divide-slate-200'}>
<div className="p-3 space-y-2.5 max-h-[75vh] overflow-y-auto">
          <div className="mb-1 text-[11px] font-extrabold uppercase tracking-wide text-slate-500">Thông tin cá nhân</div>
          <div className="flex items-center gap-3 rounded border border-slate-200 bg-slate-50 p-3">
            <div className="h-16 w-16 shrink-0 overflow-hidden rounded border border-slate-200 bg-white flex items-center justify-center">
              {avatar ? <img src={avatar} alt="Ảnh nhân sự" className="h-full w-full object-cover" /> : <span className="material-symbols-outlined text-3xl text-slate-300">account_circle</span>}
            </div>
            <div className="min-w-0">
              <label className={`inline-flex cursor-pointer items-center gap-1.5 rounded border border-primary/30 bg-primary/10 px-3 py-1.5 text-xs font-bold text-primary hover:bg-primary/20 ${avatarUploading ? 'pointer-events-none opacity-60' : ''}`}>
                <span className="material-symbols-outlined text-[16px]">{avatarUploading ? 'sync' : 'photo_camera'}</span>
                {avatarUploading ? 'Đang tải ảnh...' : 'Tải ảnh người dùng'}
                <input type="file" accept="image/*" onChange={handleAvatarUpload} disabled={avatarUploading} className="hidden" />
              </label>
              <p className="mt-1 text-[11px] text-slate-500">JPG, PNG hoặc WEBP. Ảnh sẽ được nén trước khi lưu.</p>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-[13px] font-bold text-slate-700">Họ tên <span className="text-red-500">*</span></label>
              <input value={name} onChange={(event) => setName(event.target.value)} placeholder="Nhập họ tên" className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:ring-2 focus:ring-primary focus:outline-none" required />
            </div>
            <div className="space-y-1">
              <label className="text-[13px] font-bold text-slate-700">Số CCCD</label>
              <input value={identityNumber} onChange={(event) => setIdentityNumber(event.target.value)} placeholder="Nhập số CCCD" className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:ring-2 focus:ring-primary focus:outline-none" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-[13px] font-bold text-slate-700">Email liên hệ <span className="text-red-500">*</span></label>
              <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="email@titsmart.vn" className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:ring-2 focus:ring-primary focus:outline-none" required />
            </div>
            <div className="space-y-1">
              <label className="text-[13px] font-bold text-slate-700">Số điện thoại</label>
              <input value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="Nhập SĐT" className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:ring-2 focus:ring-primary focus:outline-none" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-[13px] font-bold text-slate-700">Ngày vào công ty</label>
              <input type="date" value={joinDate} onChange={(event) => setJoinDate(event.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:ring-2 focus:ring-primary focus:outline-none" />
            </div>
            <div className="space-y-1">
              <label className="text-[13px] font-bold text-slate-700">Địa chỉ</label>
              <input value={address} onChange={(event) => setAddress(event.target.value)} placeholder="Nhập địa chỉ hiện tại" className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:ring-2 focus:ring-primary focus:outline-none" />
            </div>
          </div>

          <div className="mt-3 mb-1 text-[11px] font-extrabold uppercase tracking-wide text-slate-500">Thông tin người thân</div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-[13px] font-bold text-slate-700">Tên người thân</label>
              <input value={emergencyContactName} onChange={(event) => setEmergencyContactName(event.target.value)} placeholder="Họ tên người liên hệ" className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:ring-2 focus:ring-primary focus:outline-none" />
            </div>
            <div className="space-y-1">
              <label className="text-[13px] font-bold text-slate-700">SĐT người thân khẩn cấp</label>
              <input value={emergencyPhone} onChange={(event) => setEmergencyPhone(event.target.value)} placeholder="Dùng khi không liên lạc được" className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:ring-2 focus:ring-primary focus:outline-none" />
            </div>
          </div>
          
            <div className="mt-3 mb-1 text-[11px] font-extrabold uppercase tracking-wide text-slate-500">Công việc & Phòng ban</div>
            <div className="grid grid-cols-2 gap-3 mb-3">
              <div className="space-y-1">
                <label className="text-[13px] font-bold text-slate-700">Phòng ban trực thuộc <span className="text-red-500">*</span></label>
                <CustomSelect
                  value={departmentId}
                  onChange={(e) => setDepartmentId(e.target.value)}
                  searchable={true}
                  className="w-full text-sm font-semibold"
                >
                  <option value="">-- Chọn phòng ban --</option>
                  {editingDeptFallback && !departments.some(d => d.id === editingDeptFallback.id) && (
                    <option value={editingDeptFallback.id}>
                      {editingDeptFallback.name}{editingDeptFallback.code ? ` (${editingDeptFallback.code})` : ''}
                    </option>
                  )}
                  {departments.filter(d => d.status === 'ACTIVE' || d.id === departmentId).map((dept) => (
                    <option key={dept.id} value={dept.id}>
                      {dept.name} ({dept.code}) {dept.status === 'INACTIVE' ? '- Ngừng dùng' : ''}
                    </option>
                  ))}
                </CustomSelect>
              </div>
              <div className="space-y-1">
                <label className="text-[13px] font-bold text-slate-700">Vai trò / Chức danh</label>
                <input value={role} onChange={(event) => setRole(event.target.value)} placeholder="Nhập chức danh (VD: Kỹ sư, Chuyên viên...)" className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:ring-2 focus:ring-primary focus:outline-none" />
              </div>
            </div>

            <div className="mt-2 mb-1 text-[11px] font-extrabold uppercase tracking-wide text-slate-500">Tài khoản truy cập</div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-[13px] font-bold text-slate-700">Tên đăng nhập</label>
                <input value={username} onChange={(event) => setUsername(event.target.value)} placeholder="Nhập tên đăng nhập" className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:ring-2 focus:ring-primary focus:outline-none" />
              </div>
              <div className="space-y-1">
                <label className="text-[13px] font-bold text-slate-700">Mật khẩu {editingPersonId && <span className="text-slate-500 font-normal text-[11px]">(Bỏ trống nếu không đổi)</span>}</label>
                <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder={editingPersonId ? "••••••••" : "Nhập mật khẩu"} className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:ring-2 focus:ring-primary focus:outline-none" />
              </div>
            </div>

            {/* CẤP ĐỘ PHÂN QUYỀN */}
            <div className="space-y-2 pt-2 border-t border-slate-100">
              <div className="flex items-center justify-between">
                <label className="text-[13px] font-bold text-slate-700">
                  Phân quyền
                </label>
                
              </div>
              
              <div className="space-y-1.5 bg-slate-50 border border-slate-200 rounded-lg p-2.5 max-h-48 overflow-y-auto custom-scrollbar">
                {roleLevels.filter(lvl => lvl.id !== 'admin_sys' && !lvl.name.toLowerCase().includes('admin')).map((lvl) => {
                  const isChecked = selectedLevel === lvl.id;

                  return (
                    <label
                      key={lvl.id}
                      className="flex items-center gap-2.5 text-sm p-1 hover:bg-slate-100/80 rounded cursor-pointer transition-colors select-none"
                    >
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelectedLevel(lvl.id);
                            setPermissions([...lvl.permissions]);
                            if (lvl.defaultRoleName && (!role || role === 'Nhân viên')) {
                              setRole(lvl.defaultRoleName);
                            }
                          } else {
                            setSelectedLevel(null);
                            setPermissions([]);
                          }
                        }}
                        className="w-4 h-4 rounded border-slate-300 text-primary focus:ring-primary cursor-pointer shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <span className="text-xs font-semibold text-slate-800 block truncate">
                          {lvl.name}
                        </span>
                        {lvl.description && (
                          <span className="text-[11px] text-slate-500 block truncate">
                            {lvl.description}
                          </span>
                        )}
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>
          
            {(() => {
              const personVal = getMissingFields([
                { label: 'Họ tên', valid: isNonEmptyString(name) },
                { label: 'Email / SĐT liên hệ', valid: isNonEmptyString(email) || isNonEmptyString(phone) },
                { label: 'Phòng ban trực thuộc', valid: isNonEmptyString(departmentId) },
                { label: 'Tên đăng nhập', valid: isNonEmptyString(username) },
                ...(!editingPersonId ? [{ label: 'Mật khẩu', valid: isNonEmptyString(password) }] : []),
              ]);
              return (
                <div className="pt-4 mt-3 flex items-center justify-end gap-3 border-t border-slate-100">
                  {!personVal.canSubmit && (
                    <span className="text-[11px] text-[#DC2626] mr-auto">{personVal.summaryText}</span>
                  )}
                  <button type="button" onClick={closeForm} className="px-5 py-2 bg-slate-100 text-slate-700 rounded-lg font-bold text-sm hover:bg-slate-200 transition-colors">Hủy</button>
                  <button
                    type="submit"
                    disabled={submitting || projects.length === 0 || !personVal.canSubmit}
                    className="bg-primary text-white px-5 py-2 rounded-lg text-sm font-bold hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed shadow-sm transition-all"
                  >
                    {submitting ? 'Đang xử lý...' : (editingPersonId ? 'Lưu thay đổi' : 'Thêm nhân sự')}
                  </button>
                </div>
              );
            })()}
</div>
<div className={showPermissionsSection ? 'w-full p-3 max-h-[75vh] overflow-y-auto' : 'w-full p-3 border-t border-slate-200'}>
<div className="mb-2 flex items-center justify-between">
  <button
    type="button"
    onClick={() => setShowPermissionsSection((v) => !v)}
    className="px-3 py-1.5 rounded border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-700 flex items-center gap-1.5 cursor-pointer"
  >
    <span className="material-symbols-outlined text-[16px]">
      {showPermissionsSection ? 'expand_less' : 'admin_panel_settings'}
    </span>
    {showPermissionsSection ? 'Ẩn Phân quyền Dự án & Chi tiết' : 'Mở Phân quyền Dự án & Chi tiết'}
  </button>
</div>
{showPermissionsSection && (
<>
<div className="mt-2">
  <div className="flex justify-between items-center mb-1.5">
    <label className="block text-[13px] font-bold text-slate-700">
      Phân quyền Dự án <span className="text-red-500">*</span>
    </label>
    {projects.length > 0 && (
      <label /* allow-badge-border */ className="flex items-center gap-1.5 text-xs font-bold text-primary hover:text-blue-700 cursor-pointer select-none bg-blue-50 hover:bg-blue-100 px-2 py-0.5 rounded transition-colors border border-blue-200">
        <input
          type="checkbox"
          checked={
            selectedProjectCodes.includes('COMPANY') &&
            projects.every(p => selectedProjectCodes.includes(p.code))
          }
          onChange={(e) => {
            if (e.target.checked) {
              const allCodes = ['COMPANY', ...projects.map(p => p.code)];
              setSelectedProjectCodes(allCodes);
            } else {
              setSelectedProjectCodes([]);
            }
          }}
          className="accent-primary w-3.5 h-3.5 cursor-pointer rounded"
        />
        <span>Chọn tất cả</span>
      </label>
    )}
  </div>
  <div>
    <div className={`max-h-48 overflow-y-auto border rounded-lg p-2 space-y-1.5 bg-slate-50 custom-scrollbar ${selectedProjectCodes.length === 0 ? 'border-red-300' : 'border-slate-200'}`}>
      <label key="COMPANY" className="flex items-center gap-2 text-sm p-1.5 hover:bg-slate-100 rounded cursor-pointer transition-colors border-b border-slate-200/60 pb-2 mb-1">
        <input type="checkbox" checked={selectedProjectCodes.includes('COMPANY')} onChange={() => toggleProjectCode('COMPANY')} className="w-4 h-4 rounded border-slate-300 text-primary focus:ring-primary" />
        <span className="font-bold text-primary">Kho Tổng (Kho Công Ty)</span>
        <span className="text-slate-500 text-xs">(COMPANY)</span>
      </label>
      {projects.length === 0 && <p className="text-[11px] text-slate-500 p-2">Chưa có dự án nào trong hệ thống.</p>}
      {projects.map((p) => (
        <label key={p.code} className="flex items-center gap-2 text-sm p-1.5 hover:bg-slate-100 rounded cursor-pointer transition-colors">
          <input type="checkbox" checked={selectedProjectCodes.includes(p.code)} onChange={() => toggleProjectCode(p.code)} className="w-4 h-4 rounded border-slate-300 text-primary focus:ring-primary" />
          <span className="font-semibold text-slate-700">{p.name}</span>
          <span className="text-slate-500 text-xs">({p.code})</span>
        </label>
      ))}
    </div>
    {selectedProjectCodes.length === 0 && (
      <p className="mt-1 text-[11px] text-red-500">Bắt buộc chọn ít nhất 1 dự án để nhân sự có quyền truy cập.</p>
    )}
  </div>
<div className="border-t border-slate-100 my-2"></div>

              <div className="flex justify-between items-center mb-2">
                <h3 className="text-[13px] font-bold text-slate-700 uppercase">Phân quyền chi tiết</h3>
                <label /* allow-badge-border */ className="flex items-center gap-1.5 text-xs font-bold text-primary hover:text-blue-700 cursor-pointer select-none bg-blue-50 hover:bg-blue-100 px-2.5 py-1 rounded transition-colors border border-blue-200">
                  <input
                    type="checkbox"
                    checked={ALL_AVAILABLE_PERMISSIONS.every(p => permissions.includes(p))}
                    onChange={(e) => {
                      if (e.target.checked) {
                        setPermissions([...ALL_AVAILABLE_PERMISSIONS]);
                      } else {
                        setPermissions([]);
                      }
                    }}
                    className="accent-primary w-4 h-4 cursor-pointer rounded"
                  />
                  <span>Chọn tất cả</span>
                </label>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {/* DỰ ÁN */}
                <div className="space-y-1">
                  <h4 className="text-xs font-bold text-slate-500 uppercase border-b pb-1">Dự án & Tổng quan</h4>
                  <label className="flex items-center gap-2 text-[13px] text-slate-700 font-medium"><input type="checkbox" checked={permissions.includes('VIEW_PROJECTS')} onChange={(e) => e.target.checked ? setPermissions(p => [...p, 'VIEW_PROJECTS']) : setPermissions(p => p.filter(x => x !== 'VIEW_PROJECTS'))} className="accent-primary w-3.5 h-3.5"/>Xem danh sách dự án</label>
                  <label className="flex items-center gap-2 text-[13px] text-slate-700 font-medium"><input type="checkbox" checked={permissions.includes('CREATE_PROJECTS')} onChange={(e) => e.target.checked ? setPermissions(p => [...p, 'CREATE_PROJECTS']) : setPermissions(p => p.filter(x => x !== 'CREATE_PROJECTS'))} className="accent-primary w-3.5 h-3.5"/>Tạo dự án mới</label>
                  <label className="flex items-center gap-2 text-[13px] text-slate-700 font-medium"><input type="checkbox" checked={permissions.includes('EDIT_PROJECTS')} onChange={(e) => e.target.checked ? setPermissions(p => [...p, 'EDIT_PROJECTS']) : setPermissions(p => p.filter(x => x !== 'EDIT_PROJECTS'))} className="accent-primary w-3.5 h-3.5"/>Sửa thông tin dự án</label>
                  <label className="flex items-center gap-2 text-[13px] text-slate-700 font-medium"><input type="checkbox" checked={permissions.includes('DELETE_PROJECTS')} onChange={(e) => e.target.checked ? setPermissions(p => [...p, 'DELETE_PROJECTS']) : setPermissions(p => p.filter(x => x !== 'DELETE_PROJECTS'))} className="accent-primary w-3.5 h-3.5"/>Xóa dự án</label>
                </div>
                {/* TIẾN ĐỘ */}
                <div className="space-y-1">
                  <h4 className="text-xs font-bold text-slate-500 uppercase border-b pb-1">Tiến độ công việc</h4>
                  <label className="flex items-center gap-2 text-[13px] text-slate-700 font-medium"><input type="checkbox" checked={permissions.includes('VIEW_TASKS')} onChange={(e) => e.target.checked ? setPermissions(p => [...p, 'VIEW_TASKS']) : setPermissions(p => p.filter(x => x !== 'VIEW_TASKS'))} className="accent-primary w-3.5 h-3.5"/>Xem tiến độ</label>
                  <label className="flex items-center gap-2 text-[13px] text-slate-700 font-medium"><input type="checkbox" checked={permissions.includes('IMPORT_TASKS')} onChange={(e) => e.target.checked ? setPermissions(p => [...p, 'IMPORT_TASKS']) : setPermissions(p => p.filter(x => x !== 'IMPORT_TASKS'))} className="accent-primary w-3.5 h-3.5"/>Nhập Excel/OCR</label>
                  <label className="flex items-center gap-2 text-[13px] text-slate-700 font-medium"><input type="checkbox" checked={permissions.includes('EDIT_TASKS')} onChange={(e) => e.target.checked ? setPermissions(p => [...p, 'EDIT_TASKS']) : setPermissions(p => p.filter(x => x !== 'EDIT_TASKS'))} className="accent-primary w-3.5 h-3.5"/>Thêm/Sửa/Xóa công việc</label>
                  <label className="flex items-center gap-2 text-[13px] text-slate-700 font-medium"><input type="checkbox" checked={permissions.includes('ASSIGN_TASKS')} onChange={(e) => e.target.checked ? setPermissions(p => [...p, 'ASSIGN_TASKS']) : setPermissions(p => p.filter(x => x !== 'ASSIGN_TASKS'))} className="accent-primary w-3.5 h-3.5"/>Giao việc</label>
                  <label className="flex items-center gap-2 text-[13px] text-slate-700 font-medium"><input type="checkbox" checked={permissions.includes('UPDATE_TASK_PROGRESS')} onChange={(e) => e.target.checked ? setPermissions(p => [...p, 'UPDATE_TASK_PROGRESS']) : setPermissions(p => p.filter(x => x !== 'UPDATE_TASK_PROGRESS'))} className="accent-primary w-3.5 h-3.5"/>Cập nhật % và Trạng thái</label>
                  <label className="flex items-center gap-2 text-[13px] text-slate-700 font-medium"><input type="checkbox" checked={permissions.includes('APPROVE_TASKS')} onChange={(e) => e.target.checked ? setPermissions(p => [...p, 'APPROVE_TASKS']) : setPermissions(p => p.filter(x => x !== 'APPROVE_TASKS'))} className="accent-primary w-3.5 h-3.5"/>Nghiệm thu công việc</label>
                  <label className="flex items-center gap-2 text-[13px] text-slate-700 font-medium"><input type="checkbox" checked={permissions.includes('VIEW_FIELD_LOGS')} onChange={(e) => e.target.checked ? setPermissions(p => [...p, 'VIEW_FIELD_LOGS']) : setPermissions(p => p.filter(x => x !== 'VIEW_FIELD_LOGS'))} className="accent-primary w-3.5 h-3.5"/>Xem nhật ký công trường</label>
                  <label className="flex items-center gap-2 text-[13px] text-slate-700 font-medium"><input type="checkbox" checked={permissions.includes('MANAGE_FIELD_LOGS')} onChange={(e) => e.target.checked ? setPermissions(p => [...p, 'MANAGE_FIELD_LOGS']) : setPermissions(p => p.filter(x => x !== 'MANAGE_FIELD_LOGS'))} className="accent-primary w-3.5 h-3.5"/>Cập nhật nhật ký công trường</label>
                </div>
                {/* VẬT TƯ */}
                <div className="space-y-1">
                  <h4 className="text-xs font-bold text-slate-500 uppercase border-b pb-1">Kế hoạch Vật tư</h4>
                  <label className="flex items-center gap-2 text-[13px] text-slate-700 font-medium"><input type="checkbox" checked={permissions.includes('VIEW_MATERIALS')} onChange={(e) => e.target.checked ? setPermissions(p => [...p, 'VIEW_MATERIALS']) : setPermissions(p => p.filter(x => x !== 'VIEW_MATERIALS'))} className="accent-primary w-3.5 h-3.5"/>Xem danh sách vật tư</label>
                  <label className="flex items-center gap-2 text-[13px] text-slate-700 font-medium"><input type="checkbox" checked={permissions.includes('IMPORT_MATERIALS')} onChange={(e) => e.target.checked ? setPermissions(p => [...p, 'IMPORT_MATERIALS']) : setPermissions(p => p.filter(x => x !== 'IMPORT_MATERIALS'))} className="accent-primary w-3.5 h-3.5"/>Nhập Excel vật tư</label>
                  <label className="flex items-center gap-2 text-[13px] text-slate-700 font-medium"><input type="checkbox" checked={permissions.includes('EDIT_MATERIALS')} onChange={(e) => e.target.checked ? setPermissions(p => [...p, 'EDIT_MATERIALS']) : setPermissions(p => p.filter(x => x !== 'EDIT_MATERIALS'))} className="accent-primary w-3.5 h-3.5"/>Sửa/Xóa vật tư</label>
                  <label className="flex items-center gap-2 text-[13px] text-slate-700 font-medium"><input type="checkbox" checked={permissions.includes('UPDATE_MATERIAL_STATUS')} onChange={(e) => e.target.checked ? setPermissions(p => [...p, 'UPDATE_MATERIAL_STATUS']) : setPermissions(p => p.filter(x => x !== 'UPDATE_MATERIAL_STATUS'))} className="accent-primary w-3.5 h-3.5"/>Cập nhật trạng thái</label>
                  <label className="flex items-center gap-2 text-[13px] text-slate-700 font-medium"><input type="checkbox" checked={permissions.includes('MANAGE_INVENTORY')} onChange={(e) => e.target.checked ? setPermissions(p => [...p, 'MANAGE_INVENTORY']) : setPermissions(p => p.filter(x => x !== 'MANAGE_INVENTORY'))} className="accent-primary w-3.5 h-3.5"/>Nhập/Xuất/Chuyển kho</label>
                </div>
                {/* TÀI CHÍNH */}
                <div className="space-y-1">
                  <h4 className="text-xs font-bold text-slate-500 uppercase border-b pb-1">Tài chính & Hợp đồng</h4>
                  <label className="flex items-center gap-2 text-[13px] text-slate-700 font-medium"><input type="checkbox" checked={permissions.includes('VIEW_FINANCE')} onChange={(e) => e.target.checked ? setPermissions(p => [...p, 'VIEW_FINANCE']) : setPermissions(p => p.filter(x => x !== 'VIEW_FINANCE'))} className="accent-primary w-3.5 h-3.5"/>Xem bảng giá</label>
                  <label className="flex items-center gap-2 text-[13px] text-slate-700 font-medium"><input type="checkbox" checked={permissions.includes('EDIT_PRICES')} onChange={(e) => e.target.checked ? setPermissions(p => [...p, 'EDIT_PRICES']) : setPermissions(p => p.filter(x => x !== 'EDIT_PRICES'))} className="accent-primary w-3.5 h-3.5"/>Cập nhật giá, VAT</label>
                  <label className="flex items-center gap-2 text-[13px] text-slate-700 font-medium"><input type="checkbox" checked={permissions.includes('VIEW_PAYMENTS')} onChange={(e) => e.target.checked ? setPermissions(p => [...p, 'VIEW_PAYMENTS']) : setPermissions(p => p.filter(x => x !== 'VIEW_PAYMENTS'))} className="accent-primary w-3.5 h-3.5"/>Xem Kế hoạch thanh toán</label>
                  <label className="flex items-center gap-2 text-[13px] text-slate-700 font-medium"><input type="checkbox" checked={permissions.includes('EDIT_PAYMENTS')} onChange={(e) => e.target.checked ? setPermissions(p => [...p, 'EDIT_PAYMENTS']) : setPermissions(p => p.filter(x => x !== 'EDIT_PAYMENTS'))} className="accent-primary w-3.5 h-3.5"/>Cập nhật thanh toán</label>
                  <label className="flex items-center gap-2 text-[13px] text-slate-700 font-medium"><input type="checkbox" checked={permissions.includes('VIEW_EXPENSES')} onChange={(e) => e.target.checked ? setPermissions(p => [...p, 'VIEW_EXPENSES']) : setPermissions(p => p.filter(x => x !== 'VIEW_EXPENSES'))} className="accent-primary w-3.5 h-3.5"/>Xem chi phí công trình</label>
                  <label className="flex items-center gap-2 text-[13px] text-slate-700 font-medium"><input type="checkbox" checked={permissions.includes('EDIT_EXPENSES')} onChange={(e) => e.target.checked ? setPermissions(p => [...p, 'EDIT_EXPENSES']) : setPermissions(p => p.filter(x => x !== 'EDIT_EXPENSES'))} className="accent-primary w-3.5 h-3.5"/>Quản lý chi phí công trình</label>
                </div>
                {/* HỆ THỐNG */}
                <div className="space-y-1">
                  <h4 className="text-xs font-bold text-slate-500 uppercase border-b pb-1">Nhân sự & Hệ thống</h4>
                  <label className="flex items-center gap-2 text-[13px] text-slate-700 font-medium"><input type="checkbox" checked={permissions.includes('VIEW_USERS')} onChange={(e) => e.target.checked ? setPermissions(p => [...p, 'VIEW_USERS']) : setPermissions(p => p.filter(x => x !== 'VIEW_USERS'))} className="accent-primary w-3.5 h-3.5"/>Xem nhân sự</label>
                  <label className="flex items-center gap-2 text-[13px] text-slate-700 font-medium"><input type="checkbox" checked={permissions.includes('EDIT_USERS')} onChange={(e) => e.target.checked ? setPermissions(p => [...p, 'EDIT_USERS']) : setPermissions(p => p.filter(x => x !== 'EDIT_USERS'))} className="accent-primary w-3.5 h-3.5"/>Chỉnh sửa nhân sự</label>
                  <label className="flex items-center gap-2 text-[13px] text-slate-700 font-medium"><input type="checkbox" checked={permissions.includes('MANAGE_USERS')} onChange={(e) => e.target.checked ? setPermissions(p => [...p, 'MANAGE_USERS']) : setPermissions(p => p.filter(x => x !== 'MANAGE_USERS'))} className="accent-primary w-3.5 h-3.5"/>Quản lý nhân sự</label>
                  <label className="flex items-center gap-2 text-[13px] text-slate-700 font-medium"><input type="checkbox" checked={permissions.includes('MANAGE_PERMISSIONS')} onChange={(e) => e.target.checked ? setPermissions(p => [...p, 'MANAGE_PERMISSIONS']) : setPermissions(p => p.filter(x => x !== 'MANAGE_PERMISSIONS'))} className="accent-primary w-3.5 h-3.5"/>Cấp quyền hệ thống</label>
                  <label className="flex items-center gap-2 text-[13px] text-slate-700 font-medium"><input type="checkbox" checked={permissions.includes('MANAGE_PAYROLL')} onChange={(e) => e.target.checked ? setPermissions(p => [...p, 'MANAGE_PAYROLL']) : setPermissions(p => p.filter(x => x !== 'MANAGE_PAYROLL'))} className="accent-primary w-3.5 h-3.5"/>Bảng chấm công</label>
                  <label className="flex items-center gap-2 text-[13px] text-slate-700 font-medium"><input type="checkbox" checked={permissions.includes('EXPORT_DATA')} onChange={(e) => e.target.checked ? setPermissions(p => [...p, 'EXPORT_DATA']) : setPermissions(p => p.filter(x => x !== 'EXPORT_DATA'))} className="accent-primary w-3.5 h-3.5"/>Xuất báo cáo (Excel/PDF)</label>
                  <label className="flex items-center gap-2 text-[13px] text-slate-700 font-medium"><input type="checkbox" checked={permissions.includes('VIEW_ACTIVITY_LOG')} onChange={(e) => e.target.checked ? setPermissions(p => [...p, 'VIEW_ACTIVITY_LOG']) : setPermissions(p => p.filter(x => x !== 'VIEW_ACTIVITY_LOG'))} className="accent-primary w-3.5 h-3.5"/>Xem lịch sử hoạt động</label>
                </div>
                {/* HỒ SƠ */}
                <div className="space-y-1">
                  <h4 className="text-xs font-bold text-slate-500 uppercase border-b pb-1">Hồ sơ & Tài liệu</h4>
                  <label className="flex items-center gap-2 text-[13px] text-slate-700 font-medium"><input type="checkbox" checked={permissions.includes('VIEW_PROJECT_DIAGRAM')} onChange={(e) => e.target.checked ? setPermissions(p => [...p, 'VIEW_PROJECT_DIAGRAM']) : setPermissions(p => p.filter(x => x !== 'VIEW_PROJECT_DIAGRAM'))} className="accent-primary w-3.5 h-3.5"/>Xem Thư viện</label>
                  <label className="flex items-center gap-2 text-[13px] text-slate-700 font-medium"><input type="checkbox" checked={permissions.includes('MANAGE_PROJECT_DIAGRAM')} onChange={(e) => e.target.checked ? setPermissions(p => [...p, 'MANAGE_PROJECT_DIAGRAM']) : setPermissions(p => p.filter(x => x !== 'MANAGE_PROJECT_DIAGRAM'))} className="accent-primary w-3.5 h-3.5"/>Chỉnh sửa Thư viện</label>
                  <label className="flex items-center gap-2 text-[13px] text-slate-700 font-medium"><input type="checkbox" checked={permissions.includes('VIEW_DOCUMENTS')} onChange={(e) => e.target.checked ? setPermissions(p => [...p, 'VIEW_DOCUMENTS']) : setPermissions(p => p.filter(x => x !== 'VIEW_DOCUMENTS'))} className="accent-primary w-3.5 h-3.5"/>Xem hồ sơ & chứng từ</label>
                  <label className="flex items-center gap-2 text-[13px] text-slate-700 font-medium"><input type="checkbox" checked={permissions.includes('CREATE_DOCUMENTS')} onChange={(e) => e.target.checked ? setPermissions(p => [...p, 'CREATE_DOCUMENTS']) : setPermissions(p => p.filter(x => x !== 'CREATE_DOCUMENTS'))} className="accent-primary w-3.5 h-3.5"/>Thêm mới hồ sơ gửi đi</label>
                  <label className="flex items-center gap-2 text-[13px] text-slate-700 font-medium"><input type="checkbox" checked={permissions.includes('EDIT_DOCUMENTS')} onChange={(e) => e.target.checked ? setPermissions(p => [...p, 'EDIT_DOCUMENTS']) : setPermissions(p => p.filter(x => x !== 'EDIT_DOCUMENTS'))} className="accent-primary w-3.5 h-3.5"/>Cập nhật thông tin & tình trạng ký</label>
                  <label className="flex items-center gap-2 text-[13px] text-slate-700 font-medium"><input type="checkbox" checked={permissions.includes('DELETE_DOCUMENTS')} onChange={(e) => e.target.checked ? setPermissions(p => [...p, 'DELETE_DOCUMENTS']) : setPermissions(p => p.filter(x => x !== 'DELETE_DOCUMENTS'))} className="accent-primary w-3.5 h-3.5"/>Xóa hồ sơ</label>
                  <label className="flex items-center gap-2 text-[13px] text-slate-700 font-medium"><input type="checkbox" checked={permissions.includes('MANAGE_DOCUMENTS')} onChange={(e) => e.target.checked ? setPermissions(p => [...p, 'MANAGE_DOCUMENTS']) : setPermissions(p => p.filter(x => x !== 'MANAGE_DOCUMENTS'))} className="accent-primary w-3.5 h-3.5"/>Toàn quyền quản lý hồ sơ</label>
                </div></div></div>
</>
)}
</div>
</div>
</form>
      </Modal>
      <RoleLevelConfigModal
        isOpen={isRoleConfigModalOpen}
        onClose={() => setIsRoleConfigModalOpen(false)}
        onSelectLevel={(lvl) => {
          setSelectedLevel(lvl.id);
          setPermissions([...lvl.permissions]);
          if (lvl.defaultRoleName && (!role || role === 'Nhân viên')) {
            setRole(lvl.defaultRoleName);
          }
        }}
      />

      {deletingPerson && (
        <Modal isOpen={!!deletingPerson} onClose={() => setDeletingPerson(null)} title="Xác nhận xóa">
          <div className="py-4">
            <p className="mb-3 text-sm font-medium text-slate-700">
              Bạn chắc chắn muốn xóa nhân sự <strong>"{deletingPerson.name}"</strong>?
            </p>
            <p /* allow-badge-border */ className="mb-6 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-2.5">
              Lưu ý: Nếu nhân sự đã tham gia dự án hoặc công việc, bạn nên ưu tiên <strong>Khóa tài khoản</strong> thay vì Xóa để giữ nguyên lịch sử dữ liệu.
            </p>
            <div className="flex justify-end gap-3 border-t pt-4">
              <button onClick={() => setDeletingPerson(null)} className="h-[40px] px-5 border border-slate-300 text-slate-700 bg-white rounded hover:bg-slate-50 transition-colors font-medium">Hủy</button>
              <button onClick={() => { const { id, name } = deletingPerson; setDeletingPerson(null); handleDeletePerson(id, name); }} className="h-[40px] px-5 bg-[#e53935] text-white rounded hover:bg-red-700 transition-colors font-bold">Xóa</button>
            </div>
          </div>
        </Modal>
      )}

      {/* Modal Xem danh sách dự án của nhân sự */}
      <Modal
        size="md"
        isOpen={Boolean(viewingProjectsPerson)}
        onClose={() => setViewingProjectsPerson(null)}
        title={`Dự án tham gia - ${viewingProjectsPerson?.name || ''}`}
      >
        <div className="space-y-3 p-1">
          <div className="flex items-center justify-between text-xs text-slate-500 pb-2.5 border-b border-slate-100">
            <div className="flex items-center gap-2">
              <span className="font-bold text-slate-700">Mã NV:</span>
              <span className="font-sans tabular-nums font-bold text-primary">{viewingProjectsPerson?.code}</span>
            </div>
            <InfoText subtleBg className="font-bold text-primary">
              {viewingProjectsPerson?.assignedProjects?.length || 0} dự án
            </InfoText>
          </div>

          {(viewingProjectsPerson?.assignedProjects?.length || 0) > 4 && (
            <div className="relative">
              <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500 text-sm">search</span>
              <input
                type="text"
                value={projectModalSearch}
                onChange={(e) => setProjectModalSearch(e.target.value)}
                placeholder="Tìm kiếm dự án..."
                className="w-full pl-8 pr-3 py-2 border border-slate-200 rounded-lg text-xs focus:ring-1 focus:ring-primary focus:outline-none bg-slate-50 focus:bg-white transition-all"
              />
            </div>
          )}

          <div className="max-h-[55vh] overflow-y-auto space-y-2 pr-1 custom-scrollbar">
            {viewingProjectsPerson?.assignedProjects
              ?.filter((p: any) => !projectModalSearch || p.name?.toLowerCase().includes(projectModalSearch.toLowerCase()) || p.code?.toLowerCase().includes(projectModalSearch.toLowerCase()))
              .map((p: any, idx: number) => {
                const matchedProject = projects.find(proj => 
                  (proj.code || '').trim().toUpperCase() === (p.code || '').trim().toUpperCase() || 
                  (proj.id || '').trim().toUpperCase() === (p.code || '').trim().toUpperCase() || 
                  proj.name?.trim().toUpperCase() === p.name?.trim().toUpperCase()
                );
                return (
                  <div
                    key={p.code || idx}
                    // allow-badge-border
                    className="flex items-center justify-between gap-3 p-2.5 rounded-lg border border-slate-200/80 bg-white hover:bg-blue-50/40 hover:border-blue-300 transition-all shadow-2xs"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-6 h-6 rounded-md bg-slate-100 text-slate-600 font-extrabold text-[11px] flex items-center justify-center shrink-0">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-800 truncate" title={p.name}>
                          {p.name}
                        </p>
                        {p.code && p.code !== 'COMPANY' && (
                          <span className="text-[11px] font-sans tabular-nums font-semibold text-slate-500">
                            Mã: {p.code}
                          </span>
                        )}
                      </div>
                    </div>
                    {matchedProject && (
                      <button
                        type="button"
                        onClick={() => {
                          setViewingProjectsPerson(null);
                          window.location.href = `#/projects/${matchedProject.id}/overview`;
                        }}
                        // allow-badge-border
                        className="px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-primary hover:text-white text-primary border border-blue-200 text-[11px] font-bold whitespace-nowrap shrink-0 active:scale-95 transition-all shadow-2xs flex items-center gap-1 cursor-pointer"
                        title="Đi đến dự án này"
                      >
                        <span>Mở</span>
                        <span className="material-symbols-outlined text-[13px]">arrow_forward</span>
                      </button>
                    )}
                  </div>
                );
              })}
            {(!viewingProjectsPerson?.assignedProjects || viewingProjectsPerson.assignedProjects.length === 0) && (
              <p className="text-xs text-slate-500 italic text-center py-4">Chưa phân công dự án nào.</p>
            )}
          </div>

          <div className="flex justify-end pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setViewingProjectsPerson(null)}
              className="px-4 py-2 bg-slate-100 text-slate-700 rounded-lg text-xs font-bold hover:bg-slate-200 active:scale-95 transition-all cursor-pointer"
            >
              Đóng
            </button>
          </div>
        </div>
      </Modal>

      {/* Modal Xem KPI & Chi Tiết Công Việc của nhân sự */}
      <Modal
        size="xl"
        isOpen={Boolean(viewingKpiPerson)}
        onClose={() => setViewingKpiPerson(null)}
        title={`Đánh giá KPI & Chi tiết công việc — ${viewingKpiPerson?.name || ''}`}
      >
        {viewingKpiPerson && (() => {
          const dateRange = getDateRangeForPeriod(kpiPeriodType, {
            startDate: kpiCustomStart,
            endDate: kpiCustomEnd
          });
          const kpi = computePersonKpi(viewingKpiPerson, tasks, dateRange);
          const filteredTasks = kpi.tasks.filter((t: any) => {
            const todayStr = new Date().toISOString().split('T')[0];
            const isCompleted = t.isDone || t.status === 'Hoàn thành' || (t.progress !== undefined && t.progress >= 1);
            const isInProgress = !isCompleted && (t.status === 'Đang làm' || (t.progress !== undefined && t.progress > 0 && t.progress < 1));
            const isPending = !isCompleted;
            const isOverdue = isPending && t.dueDate && String(t.dueDate).split('T')[0] < todayStr;

            if (kpiFilterTab === 'completed' && !isCompleted) return false;
            if (kpiFilterTab === 'in_progress' && !isInProgress) return false;
            if (kpiFilterTab === 'pending' && !isPending) return false;
            if (kpiFilterTab === 'overdue' && !isOverdue) return false;

            if (kpiSearch.trim()) {
              const q = kpiSearch.toLowerCase().trim();
              const matchName = (t.name || '').toLowerCase().includes(q);
              const matchProj = (t.projectCode || '').toLowerCase().includes(q) || (t.projectName || '').toLowerCase().includes(q);
              const matchNotes = (t.notes || '').toLowerCase().includes(q);
              const matchAssigner = (t.assignerName || '').toLowerCase().includes(q);
              if (!matchName && !matchProj && !matchNotes && !matchAssigner) return false;
            }
            return true;
          });

          return (
            <div className="space-y-4 text-slate-800 p-1">
              {/* Info Header */}
              <div /* allow-badge-border */ className="flex flex-wrap items-center justify-between gap-3 bg-blue-50/70 border border-blue-100 rounded-lg p-3">
                <div className="flex items-center gap-3">
                  <div /* allow-badge-border */ className="w-10 h-10 rounded-full bg-primary/10 text-primary font-black flex items-center justify-center text-sm border border-primary/20 shrink-0">
                    {viewingKpiPerson.name?.charAt(0)?.toUpperCase() || 'N'}
                  </div>
                  <div>
                    <h3 className="text-sm font-extrabold text-slate-900">{viewingKpiPerson.name}</h3>
                    <div className="flex items-center gap-2 text-xs text-slate-600 font-medium">
                      <span className="font-sans tabular-nums text-primary font-bold">{viewingKpiPerson.code}</span>
                      <span>•</span>
                      <span>{viewingKpiPerson.role}</span>
                      {viewingKpiPerson.phone && (
                        <>
                          <span>•</span>
                          <span>{formatPhoneNumber(viewingKpiPerson.phone)}</span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleExportIndividualKpi(viewingKpiPerson, kpi)}
                    // allow-badge-border
                    className="px-3 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 text-xs font-bold flex items-center gap-1.5 transition-all active:scale-95 shadow-2xs cursor-pointer"
                    title="Xuất file Excel báo cáo KPI"
                  >
                    <span className="material-symbols-outlined text-[16px]">file_download</span>
                    <span>Xuất KPI Excel</span>
                  </button>
                </div>
              </div>

              {/* Search & Period Toolbar */}
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2 pt-1">
                {/* Tabs trạng thái + Bộ lọc thời gian */}
                <div className="flex flex-wrap items-center gap-2 overflow-x-auto custom-scrollbar">
                  {/* Bộ lọc khoảng ngày */}
                  <div className="flex items-center gap-1.5 bg-slate-50 border border-transparent rounded-md px-2.5 h-8 text-xs shrink-0 overflow-hidden">
                    <span className="text-slate-500 font-bold text-[11px] shrink-0">Ngày:</span>
                    <div className="flex items-center gap-1 text-[11px] min-w-0">
                      <input
                        type="date"
                        value={kpiCustomStart}
                        onChange={(e) => {
                          setKpiCustomStart(e.target.value);
                          setKpiPeriodType(e.target.value || kpiCustomEnd ? 'custom' : 'all');
                        }}
                        className="border-0 p-0 text-[11px] outline-none bg-transparent min-w-0 cursor-pointer"
                      />
                        <span className="text-slate-500 shrink-0">→</span>
                        <input
                          type="date"
                          value={kpiCustomEnd}
                          onChange={(e) => {
                            setKpiCustomEnd(e.target.value);
                            setKpiPeriodType(kpiCustomStart || e.target.value ? 'custom' : 'all');
                          }}
                          className="border-0 p-0 text-[11px] outline-none bg-transparent min-w-0 cursor-pointer"
                        />
                      </div>
                  </div>

                  {/* Tabs phân loại trạng thái: Tất cả (n) | Đang làm (n) | Đã xong (n) | Chưa xong (n) | Quá hạn (n) */}
                  <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg border border-slate-200 shrink-0">
                    {[
                      { id: 'all', label: `Tất cả (${kpi.totalCount})` },
                      { id: 'in_progress', label: `Đang làm (${kpi.inProgressCount})` },
                      { id: 'completed', label: `Đã xong (${kpi.completedCount})` },
                      { id: 'pending', label: `Chưa xong (${kpi.pendingCount})` },
                      { id: 'overdue', label: `Quá hạn (${kpi.overdueCount})` },
                    ].map(tab => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setKpiFilterTab(tab.id as any)}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-all whitespace-nowrap cursor-pointer ${
                          kpiFilterTab === tab.id
                            ? 'bg-white text-primary shadow-xs ring-1 ring-slate-200/80'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Ô tìm kiếm công việc & dự án */}
                <div className="relative w-full sm:w-64 shrink-0">
                  <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500 text-xs">search</span>
                  <input
                    type="text"
                    value={kpiSearch}
                    onChange={(e) => setKpiSearch(e.target.value)}
                    placeholder="Tìm việc, dự án..."
                    className="w-full pl-8 pr-2.5 py-1.5 border border-slate-200 rounded-lg text-xs focus:ring-1 focus:ring-primary focus:bg-white bg-slate-50 transition-all focus:outline-none"
                  />
                </div>
              </div>

              {/* Task Table */}
              <div className="border border-slate-200 rounded-lg overflow-hidden shadow-2xs max-h-[42vh] overflow-y-auto overflow-x-auto custom-scrollbar">
                <table className="w-full text-left text-xs border-collapse min-w-[820px]">
                  <thead className="bg-slate-50 text-slate-500 font-bold uppercase text-[11px] sticky top-0 border-b border-slate-200 shadow-xs z-10">
                    <tr>
                      <th className="p-2 text-center w-10">STT</th>
                      <th className="p-2 w-28">Dự án</th>
                      <th className="p-2 min-w-[160px]">Tên công việc</th>
                      <th className="p-2 text-center w-24">Tiến độ</th>
                      <th className="p-2 whitespace-nowrap w-24">Trạng thái</th>
                      <th className="p-2 whitespace-nowrap w-36">Thời gian</th>
                      <th className="p-2 whitespace-nowrap w-28">Người giao</th>
                      <th className="p-2 text-center w-[56px] sticky right-0 bg-slate-50 shadow-[-4px_0_6px_-2px_rgba(0,0,0,0.05)] z-20">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredTasks.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="p-8 text-center text-slate-500 italic font-medium">
                          Không có công việc nào theo bộ lọc.
                        </td>
                      </tr>
                    ) : (
                      filteredTasks.map((t: any, idx: number) => {
                        const isDone = t.isDone || t.status === 'Hoàn thành' || (t.progress !== undefined && t.progress >= 1);
                        const todayStr = new Date().toISOString().split('T')[0];
                        const isOverdue = !isDone && t.dueDate && String(t.dueDate).split('T')[0] < todayStr;
                        const progVal = isDone ? 100 : Math.round((t.progress || 0) * 100);
                        const displayNote = cleanNotes(t.notes);

                        return (
                          <tr key={t.id} className="hover:bg-slate-50 transition-colors">
                            <td className="p-2 text-center text-slate-500 font-sans tabular-nums font-bold">{idx + 1}</td>
                            <td className="p-2">
                              <span className="px-2 py-0.5 rounded font-bold text-[11px] bg-slate-100 text-slate-700 inline-block max-w-[120px] truncate" title={t.projectName || t.projectCode}>
                                {t.projectCode || t.projectName || '-'}
                              </span>
                            </td>
                            <td className="p-2">
                              <div className="font-bold text-slate-900 leading-snug">{t.name}</div>
                              {displayNote && <div className="text-[11px] text-slate-500 truncate max-w-xs">{displayNote}</div>}
                            </td>
                            <td className="p-2 text-center">
                              <div className="flex items-center gap-1.5 justify-center">
                                <div className="w-12 h-2 bg-slate-200 rounded-full overflow-hidden">
                                  <div style={{ width: `${progVal}%` }} className={`h-full ${isDone ? 'bg-emerald-500' : progVal > 0 ? 'bg-blue-500' : 'bg-slate-300'}`} />
                                </div>
                                <span className="font-bold text-[11px] text-slate-700">{progVal}%</span>
                              </div>
                            </td>
                            <td className="p-2 whitespace-nowrap">
                              <StatusDot
                                status={t.status || (isDone ? 'Hoàn thành' : 'Chưa làm')}
                                tone={isDone ? 'success' : progVal > 0 ? 'info' : 'neutral'}
                              />
                            </td>
                            <td className="p-2 whitespace-nowrap">
                              {(() => {
                                const bounds = getTaskTimeBounds(t);
                                return (
                                  <div className="flex flex-col gap-0.5 text-[11px]">
                                    {isDone ? (
                                      <span className="font-bold text-emerald-700 flex items-center gap-1">
                                        <span className="material-symbols-outlined text-[13px]">check_circle</span>
                                        Xong: {formatDate(bounds.completedDate || bounds.updatedDate || t.dueDate)}
                                      </span>
                                    ) : (
                                      bounds.acceptedDate && (
                                        <span className="font-semibold text-blue-700 flex items-center gap-1">
                                          <span className="material-symbols-outlined text-[13px]">play_circle</span>
                                          Nhận việc: {formatDate(bounds.acceptedDate)}
                                        </span>
                                      )
                                    )}
                                    {t.dueDate ? (
                                      <span className={`text-[11px] flex items-center gap-1 ${isOverdue ? 'font-bold text-rose-600' : 'text-slate-500'}`}>
                                        {isOverdue && <span className="material-symbols-outlined text-[12px]">warning</span>}
                                        Hạn: {formatDate(t.dueDate)}
                                      </span>
                                    ) : (
                                      <span className="text-slate-500 text-[11px]">Hạn: Chưa đặt</span>
                                    )}
                                  </div>
                                );
                              })()}
                            </td>
                            <td className="p-2 whitespace-nowrap text-slate-600 text-xs font-medium">
                              {t.assignerName || '-'}
                            </td>
                            <td className="p-2 text-center w-[56px] sticky right-0 bg-white group-hover:bg-slate-50 shadow-[-4px_0_6px_-2px_rgba(0,0,0,0.05)] z-10">
                              <RowActionMenu
                                items={[
                                  {
                                    key: 'open_task',
                                    label: 'Mở chi tiết công việc',
                                    icon: 'open_in_new',
                                    onClick: () => {
                                      setViewingKpiPerson(null);
                                      const targetProj = projects.find(p => p.code === t.projectCode || p.name === t.projectName);
                                      const pId = targetProj ? targetProj.id : t.projectCode;
                                      window.location.href = `#/projects/${encodeURIComponent(pId)}/tasks?taskId=${encodeURIComponent(t.id)}&highlight=${encodeURIComponent(t.name)}`;
                                    },
                                  },
                                ]}
                              />
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              {/* Modal Footer */}
              <div className="flex justify-end pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setViewingKpiPerson(null)}
                  className="px-4 py-2 bg-slate-100 text-slate-700 rounded-lg text-xs font-bold hover:bg-slate-200 active:scale-95 transition-all cursor-pointer"
                >
                  Đóng
                </button>
              </div>
            </div>
          );
        })()}
      </Modal>

      {/* Modal Giao Việc Nhanh Trực Tiếp */}
      <Modal
        size="md"
        isOpen={isQuickAssignModalOpen}
        onClose={() => setIsQuickAssignModalOpen(false)}
        title={`Giao việc nhanh cho: ${assigningToPerson?.name || ''}`}
      >
        <form onSubmit={handleSaveQuickTask} className="space-y-3 p-1 text-xs">
          <div /* allow-badge-border */ className="p-3 bg-blue-50 border border-blue-100 rounded-lg text-slate-800">
            <div className="flex items-center gap-2">
              <span className="font-bold text-slate-500">Người nhận việc:</span>
              <span className="font-extrabold text-primary text-sm">{assigningToPerson?.name}</span>
              <span className="font-sans tabular-nums text-slate-500 font-semibold">({assigningToPerson?.code})</span>
            </div>
            <div className="text-[11px] text-slate-500 mt-1">
              Người giao: <span className="font-bold text-slate-700">{user?.name || user?.username || 'Quản trị viên'}</span>
            </div>
          </div>

          <div>
            <label className="block font-bold text-slate-700 mb-1">
              Dự án / Nơi thực hiện <span className="text-rose-500">*</span>
            </label>
            <CustomSelect
              value={quickTaskProject}
              onChange={(e) => setQuickTaskProject(e.target.value)}
              className="w-full px-3 py-2 border border-slate-200 rounded-lg focus:ring-2 focus:ring-primary focus:outline-none bg-white font-semibold"
            >
              <option value="COMPANY">Nội bộ Công ty / Văn phòng</option>
              {projects.map(p => (
                <option key={p.code || p.id} value={p.code || p.id}>
                  {p.code} - {p.name}
                </option>
              ))}
            </CustomSelect>
          </div>

          <div>
            <label className="block font-bold text-slate-700 mb-1">
              Tên công việc <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              required
              placeholder="VD: Kiểm tra bản vẽ thi công tầng 2, Lắp đặt tủ nguồn..."
              value={quickTaskName}
              onChange={(e) => setQuickTaskName(e.target.value)}
              className="w-full px-3 py-2 border border-slate-200 rounded-lg focus:ring-2 focus:ring-primary focus:outline-none bg-white text-xs font-medium"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-slate-700 mb-1">Hạn hoàn thành</label>
              <input
                type="date"
                value={quickTaskDueDate}
                onChange={(e) => setQuickTaskDueDate(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg focus:ring-2 focus:ring-primary focus:outline-none bg-white text-xs"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">Mức độ ưu tiên</label>
              <CustomSelect
                value={quickTaskPriority}
                onChange={(e) => setQuickTaskPriority(e.target.value as any)}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg focus:ring-2 focus:ring-primary focus:outline-none bg-white text-xs"
              >
                <option value="Low">Thấp</option>
                <option value="Medium">Bình thường</option>
                <option value="High">Ưu tiên cao / Gấp</option>
              </CustomSelect>
            </div>
          </div>

          <div>
            <label className="block font-bold text-slate-700 mb-1">Ghi chú / Yêu cầu chi tiết</label>
            <textarea
              rows={3}
              placeholder="Nhập nội dung mô tả chi tiết, hướng dẫn thực hiện..."
              value={quickTaskNotes}
              onChange={(e) => setQuickTaskNotes(e.target.value)}
              className="w-full px-3 py-2 border border-slate-200 rounded-lg focus:ring-2 focus:ring-primary focus:outline-none bg-white text-xs"
            />
          </div>

          {(() => {
            const quickVal = getMissingFields([
              { label: 'Dự án', valid: isNonEmptyString(quickTaskProject) },
              { label: 'Tên công việc', valid: isNonEmptyString(quickTaskName) },
            ]);
            return (
              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                {!quickVal.canSubmit && (
                  <span className="text-[11px] text-[#DC2626] mr-auto">{quickVal.summaryText}</span>
                )}
                <button
                  type="button"
                  onClick={() => setIsQuickAssignModalOpen(false)}
                  className="px-4 py-2 border border-slate-200 rounded-lg font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={savingQuickTask || !quickVal.canSubmit}
                  className="px-5 py-2 bg-primary hover:bg-primary-dark text-white rounded-lg font-bold flex items-center gap-1.5 shadow-xs transition-all active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[16px]">send</span>
                  <span>{savingQuickTask ? 'Đang giao việc...' : 'Xác nhận giao việc'}</span>
                </button>
              </div>
            );
          })()}
        </form>
      </Modal>

      {/* Modal Tổng quan Nhân sự - Bao gồm Dự án, Tiến độ, Quỹ, Vật tư & Đồ nghề */}
      <PersonnelOverviewModal
        isOpen={Boolean(viewingOverviewPerson)}
        onClose={() => setViewingOverviewPerson(null)}
        person={viewingOverviewPerson}
        projects={projects}
        tasks={tasks}
        expenses={expenses}
        inventoryTransactions={inventoryTransactions}
        fundRequests={fundRequests}
        onOpenEditModal={(person) => {
          setViewingOverviewPerson(null);
          openEditModal(person);
        }}
        onOpenQuickAssign={(person) => {
          setViewingOverviewPerson(null);
          setAssigningToPerson(person);
          setQuickTaskProject((person.assignedProjects && person.assignedProjects[0]?.code) || 'COMPANY');
          setIsQuickAssignModalOpen(true);
        }}
      />

      {/* Modal Điều chuyển phòng ban cho nhân sự */}
      <DepartmentTransferModal
        isOpen={Boolean(transferringPerson)}
        onClose={() => setTransferringPerson(null)}
        engineer={transferringPerson}
        onSuccess={async () => {
          await fetchEngineers();
          await fetchDepartments();
          triggerToast('Điều chuyển phòng ban thành công!', 'success');
        }}
      />

      {/* Modal Lịch sử điều chuyển phòng ban */}
      <DepartmentHistoryModal
        isOpen={Boolean(historyPerson) || showAllDeptHistory}
        onClose={() => {
          setHistoryPerson(null);
          setShowAllDeptHistory(false);
        }}
        engineer={historyPerson}
      />

      {/* MOBILE PERSONNEL FILTER BOTTOM SHEET */}
      {isPersonnelFilterSheetOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex flex-col justify-end">
          <div
            className="absolute inset-0 bg-slate-900/40"
            onClick={() => setIsPersonnelFilterSheetOpen(false)}
          />
          <div className="relative bg-white rounded-t-2xl p-4 space-y-4 shadow-2xl z-10 border-t border-slate-200 max-h-[85vh] overflow-y-auto pb-[calc(4.5rem+env(safe-area-inset-bottom,0px))]">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <div className="flex items-center gap-1.5 font-bold text-sm text-slate-900">
                <span className="material-symbols-outlined text-primary text-base">tune</span>
                <span>Bộ lọc Danh sách Nhân sự</span>
              </div>
              <button
                type="button"
                onClick={() => setIsPersonnelFilterSheetOpen(false)}
                className="p-1 text-slate-500 hover:text-slate-600"
              >
                <span className="material-symbols-outlined text-lg">close</span>
              </button>
            </div>

            {/* Filter 1: Phòng ban */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-500 uppercase tracking-wider block">Phòng ban trực thuộc</label>
              <CustomSelect
                variant="toolbar"
                value={selectedDepartmentFilter}
                onChange={(e) => setSelectedDepartmentFilter(e.target.value)}
                searchable={true}
                className="w-full h-9 text-xs font-bold bg-slate-50 hover:bg-slate-100 text-slate-800 cursor-pointer"
              >
                <option value="all">Toàn bộ Phòng ban ({engineers.length})</option>
                {departments.map((dept) => {
                  const count = people.filter(p =>
                    p.departmentId === dept.id ||
                    p.departmentCode?.toUpperCase() === dept.code.toUpperCase() ||
                    (p.departmentName && p.departmentName.toLowerCase() === dept.name.toLowerCase()) ||
                    ((p as any).department && (p as any).department.toLowerCase() === dept.name.toLowerCase())
                  ).length;
                  return (
                    <option key={dept.id} value={dept.id}>
                      {dept.name} ({count}) {dept.status === 'INACTIVE' ? '- Ngừng dùng' : ''}
                    </option>
                  );
                })}
              </CustomSelect>
            </div>

            {/* Filter 2: Trạng thái Nhân sự */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-500 uppercase tracking-wider block">Trạng thái nhân sự</label>
              <div className="grid grid-cols-3 gap-1.5">
                {[
                  { key: 'all', label: `Tất cả (${engineers.length})` },
                  { key: 'active', label: 'Đang làm việc' },
                  { key: 'locked', label: 'Đã khóa' },
                ].map((st) => (
                  <button
                    key={st.key}
                    type="button"
                    onClick={() => setFilter(st.key as any)}
                    className={`py-2 px-2.5 rounded-lg text-xs font-bold border text-center transition-all cursor-pointer ${
                      filter === st.key
                        ? 'bg-[#002060] text-white border-[#002060] shadow-2xs'
                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {st.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Action Buttons */}
            <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => {
                  setSelectedDepartmentFilter('all');
                  setFilter('all');
                  setSearchTerm('');
                  setIsPersonnelFilterSheetOpen(false);
                }}
                className="flex-1 py-2.5 rounded-lg border border-slate-200 bg-slate-50 text-slate-600 font-bold text-xs cursor-pointer"
              >
                Xóa bộ lọc
              </button>
              <button
                type="button"
                onClick={() => setIsPersonnelFilterSheetOpen(false)}
                className="flex-1 py-2.5 rounded-lg bg-[#002060] text-white font-bold text-xs shadow-2xs cursor-pointer"
              >
                Áp dụng
              </button>
            </div>
          </div>
        </div>
      )}

      <Toast show={toastState.show} message={toastState.message} type={toastState.type} />
    </div>
  );
};
