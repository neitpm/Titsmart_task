import React, { useState, useMemo, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { MobileMenuTrigger } from '../components/common/MobileMenuTrigger';
import { useRealtimeStore } from '../services/realtimeStore';
import { useAuthStore, hasPermission, isDirector, isSystemAdmin } from '../services/authStore';
import { Task, TaskPriority, TaskStatus, isTaskActuallyDone } from '../types';
import { Modal } from '../components/common/Modal';
import { ConfirmModal } from '../components/common/ConfirmModal';
import { Toast } from '../components/common/Toast';
import { CustomSelect } from '../components/common/CustomSelect';
import { getTaskTimeBounds } from '../utils/taskPeriodFilter';
import { cleanNotes } from '../utils/cleanNotesUtils';
import { getMissingFields, isNonEmptyString } from '../utils/formValidation';
import { isUserTaskAssignee, formatAssigneeDisplayName, isHighestLevelPerson } from '../utils/taskPermission';

type CalendarViewMode = 'month' | 'week' | 'agenda';

const padZero = (n: number) => (n < 10 ? `0${n}` : `${n}`);

const formatDateToYMD = (d: Date): string => {
  return `${d.getFullYear()}-${padZero(d.getMonth() + 1)}-${padZero(d.getDate())}`;
};

const formatDateVN = (dateStr?: string): string => {
  if (!dateStr) return '—';
  const clean = dateStr.split('T')[0];
  const parts = clean.split('-');
  if (parts.length === 3) {
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }
  return dateStr;
};

export interface DeadlineAlertConfig {
  days: number;
  hours: number;
  minutes: number;
}

const DEFAULT_ALERT_CONFIG: DeadlineAlertConfig = {
  days: 3,
  hours: 0,
  minutes: 0,
};

const ALERT_PRESETS = [
  { label: '30 phút', days: 0, hours: 0, minutes: 30 },
  { label: '1 giờ', days: 0, hours: 1, minutes: 0 },
  { label: '2 giờ', days: 0, hours: 2, minutes: 0 },
  { label: '12 giờ', days: 0, hours: 12, minutes: 0 },
  { label: '1 ngày', days: 1, hours: 0, minutes: 0 },
  { label: '2 ngày', days: 2, hours: 0, minutes: 0 },
  { label: '3 ngày', days: 3, hours: 0, minutes: 0 },
  { label: '7 ngày', days: 7, hours: 0, minutes: 0 },
];

const loadAlertConfig = (): DeadlineAlertConfig => {
  try {
    const savedConfig = localStorage.getItem('titsmart_deadline_alert_config');
    if (savedConfig) {
      const parsed = JSON.parse(savedConfig);
      const days = Math.max(0, parseInt(parsed.days, 10) || 0);
      const hours = Math.max(0, Math.min(23, parseInt(parsed.hours, 10) || 0));
      const minutes = Math.max(0, Math.min(59, parseInt(parsed.minutes, 10) || 0));
      if (days > 0 || hours > 0 || minutes > 0) {
        return { days, hours, minutes };
      }
    }
    const legacyDays = localStorage.getItem('titsmart_deadline_alert_days');
    if (legacyDays) {
      const d = parseInt(legacyDays, 10);
      if (!isNaN(d) && d > 0) return { days: d, hours: 0, minutes: 0 };
    }
  } catch {}
  return DEFAULT_ALERT_CONFIG;
};

const formatAlertConfigLabel = (config: DeadlineAlertConfig): string => {
  const parts: string[] = [];
  if (config.days > 0) parts.push(`${config.days} ngày`);
  if (config.hours > 0) parts.push(`${config.hours} giờ`);
  if (config.minutes > 0) parts.push(`${config.minutes} phút`);
  return parts.length > 0 ? parts.join(' ') : '0 phút';
};

const getAlertConfigTotalMinutes = (config: DeadlineAlertConfig): number => {
  return (config.days * 24 * 60) + (config.hours * 60) + config.minutes;
};

const parseTargetDueDate = (dueStr?: string | null): Date | null => {
  if (!dueStr) return null;
  const s = String(dueStr).trim();
  if (!s) return null;

  if (s.includes('T')) {
    const d = new Date(s);
    if (!isNaN(d.getTime())) return d;
  }
  if (s.includes(' ')) {
    const d = new Date(s.replace(' ', 'T'));
    if (!isNaN(d.getTime())) return d;
  }

  const ymdParts = s.split('-');
  if (ymdParts.length === 3) {
    const y = parseInt(ymdParts[0], 10);
    const m = parseInt(ymdParts[1], 10) - 1;
    const d = parseInt(ymdParts[2], 10);
    if (!isNaN(y) && !isNaN(m) && !isNaN(d)) {
      return new Date(y, m, d, 23, 59, 59, 999);
    }
  }

  const dmyParts = s.split('/');
  if (dmyParts.length === 3) {
    const d = parseInt(dmyParts[0], 10);
    const m = parseInt(dmyParts[1], 10) - 1;
    const y = parseInt(dmyParts[2], 10);
    if (!isNaN(y) && !isNaN(m) && !isNaN(d)) {
      return new Date(y, m, d, 23, 59, 59, 999);
    }
  }

  const d = new Date(s);
  return isNaN(d.getTime()) ? null : d;
};

const getDiffDays = (targetYMD: string, baseYMD: string): number => {
  const target = new Date(`${targetYMD}T00:00:00Z`).getTime();
  const base = new Date(`${baseYMD}T00:00:00Z`).getTime();
  return Math.round((target - base) / (1000 * 60 * 60 * 24));
};

const isTaskSectionHeader = (node: any) => {
  if (node?.isSectionHeader) return true;
  if (String(node?.notes || '').toLowerCase().includes('[section]')) return true;
  const vol = Number(node?.volume || 0);
  const unitVal = String(node?.unit || '').trim();
  const name = String(node?.name || '').trim();
  const stt = String(node?.stt || '').trim();
  const romanRegex = /^(I|II|III|IV|V|VI|VII|VIII|IX|X|XI|XII|XIII|XIV|XV|XVI|XVII|XVIII|XIX|XX)$/i;

  if (romanRegex.test(stt) || /^[A-Z]{1,2}$/i.test(stt)) return true;
  if (name.endsWith(':') && (vol === 0 || !vol) && (unitVal === '' || unitVal === '-')) return true;

  const hasNoVolumeAndUnit = (vol === 0 || !vol) && (unitVal === '' || unitVal === '-');
  if (hasNoVolumeAndUnit) {
    if (!stt.includes('.')) return true;
    if (/^\d+\.\d+$/.test(stt)) return true;
    if (name === name.toUpperCase() && /[A-ZÀ-Ỹ]/.test(name)) return true;
  }
  return false;
};

export const WorkPlanPage: React.FC = () => {
  const navigate = useNavigate();
  const tasks = useRealtimeStore((state) => state.tasks);
  const projects = useRealtimeStore((state) => state.projects);
  const engineers = useRealtimeStore((state) => state.engineers);
  const fetchProjects = useRealtimeStore((state) => state.fetchProjects);
  const fetchEngineers = useRealtimeStore((state) => state.fetchEngineers);
  const addTask = useRealtimeStore((state) => state.addTask);
  const updateTask = useRealtimeStore((state) => state.updateTask);
  const deleteTask = useRealtimeStore((state) => state.deleteTask);
  const updateTaskProgress = useRealtimeStore((state) => state.updateTaskProgress);
  const logActivity = useRealtimeStore((state) => state.logActivity);
  const user = useAuthStore((state) => state.user);
  const canViewSharedPlans = isDirector(user) || isSystemAdmin(user) || user?.role === 'admin' || user?.role === 'pm' || user?.companyRole === 'company_admin';

  // The work-plan page can be opened directly, so make sure its selectors
  // are populated even when the Personnel/Projects pages have not been opened.
  useEffect(() => {
    void Promise.all([fetchProjects(), fetchEngineers()]).catch((error) => {
      console.warn('Không thể tải danh sách dự án và nhân sự cho kế hoạch:', error);
    });
  }, [fetchProjects, fetchEngineers]);

  // User configurable deadline alert threshold (days, hours, minutes)
  const [alertConfig, setAlertConfig] = useState<DeadlineAlertConfig>(loadAlertConfig);
  const [tempConfig, setTempConfig] = useState<DeadlineAlertConfig>(alertConfig);
  const [showAlertSetting, setShowAlertSetting] = useState(false);

  useEffect(() => {
    if (showAlertSetting) {
      setTempConfig(alertConfig);
    }
  }, [showAlertSetting, alertConfig]);

  const handleSaveAlertConfig = () => {
    const totalMin = getAlertConfigTotalMinutes(tempConfig);
    if (totalMin <= 0) {
      triggerToast('Vui lòng nhập thời gian cảnh báo trước lớn hơn 0!', 'warning');
      return;
    }
    setAlertConfig(tempConfig);
    try {
      localStorage.setItem('titsmart_deadline_alert_config', JSON.stringify(tempConfig));
      const totalDays = tempConfig.days + (tempConfig.hours / 24) + (tempConfig.minutes / 1440);
      localStorage.setItem('titsmart_deadline_alert_days', String(Math.ceil(totalDays) || 1));
      window.dispatchEvent(new Event('titsmart_alert_config_changed'));
    } catch {}
    triggerToast(`Đã lưu mức cảnh báo: Sắp đến hạn trước ${formatAlertConfigLabel(tempConfig)}`, 'success');
    setShowAlertSetting(false);
  };

  const handleQuickPreset = (preset: { days: number; hours: number; minutes: number }) => {
    setTempConfig(preset);
  };

  // View mode
  const [viewMode, setViewMode] = useState<CalendarViewMode>(() => {
    try {
      const saved = localStorage.getItem('titsmart_workplan_view_mode') as CalendarViewMode;
      if (saved === 'month' || saved === 'week' || saved === 'agenda') return saved;
    } catch {}
    return 'month';
  });

  const handleSetViewMode = (mode: CalendarViewMode) => {
    setViewMode(mode);
    try {
      localStorage.setItem('titsmart_workplan_view_mode', mode);
    } catch {}
  };

  // Current calendar navigation date
  const [currentDate, setCurrentDate] = useState<Date>(new Date());
  const [selectedMobileDate, setSelectedMobileDate] = useState<string>(() => formatDateToYMD(new Date()));

  // Filters
  const [selectedProject, setSelectedProject] = useState<string>('all');
  const [showDesktopFilterPopover, setShowDesktopFilterPopover] = useState(false);
  const [planScope, setPlanScope] = useState<'all_projects' | 'project' | 'personal'>('personal');
  const [selectedAssignee, setSelectedAssignee] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'overdue' | 'due_today' | 'due_soon' | 'in_progress' | 'completed'>('all');
  const [searchKeyword, setSearchKeyword] = useState<string>('');
  const [isWorkPlanFilterSheetOpen, setIsWorkPlanFilterSheetOpen] = useState<boolean>(false);

  // Toast
  const [toastState, setToastState] = useState({
    show: false,
    message: '',
    type: 'success' as 'success' | 'info' | 'warning'
  });
  const triggerToast = (message: string, type: 'success' | 'info' | 'warning' = 'success') => {
    setToastState({ show: true, message, type });
    setTimeout(() => setToastState({ show: false, message: '', type: 'success' }), 3000);
  };

  // Modal: Add Plan / Task
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [formName, setFormName] = useState('');
  const [formProjectCode, setFormProjectCode] = useState('');
  const [formAssigneeId, setFormAssigneeId] = useState('');
  const [formStartDate, setFormStartDate] = useState('');
  const [formDueDate, setFormDueDate] = useState('');
  const [formPriority, setFormPriority] = useState<TaskPriority>('Medium');
  const [formNotes, setFormNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Modal: Day detail in Month View
  const [dayDetailModalDate, setDayDetailModalDate] = useState<string | null>(null);

  // Modal: Task Detail View / Quick Update
  const [selectedTaskDetail, setSelectedTaskDetail] = useState<Task | null>(null);
  const [editingPlanTask, setEditingPlanTask] = useState<Task | null>(null);
  const [planTaskToDelete, setPlanTaskToDelete] = useState<Task | null>(null);

  // Today string
  const todayStr = useMemo(() => formatDateToYMD(new Date()), []);

  const isSelfCreatedPlan = (task: Task) => {
    return (
      task.projectCode === 'KE_HOACH_CONG_TY' ||
      task.projectCode === 'COMPANY' ||
      task.sectionName === 'Kế hoạch làm việc' ||
      String(task.code || '').startsWith('PLAN-')
    );
  };

  const canEditPlanTask = (task: Task) => {
    if (!user) return false;
    if (isHighestLevelPerson(user) || isDirector(user) || isSystemAdmin(user)) return true;
    if (hasPermission(user, 'EDIT_TASKS') || hasPermission(user, 'ASSIGN_TASKS')) return true;
    if (task.assignerId && task.assignerId === user.id) return true;
    return isUserTaskAssignee(user, task, engineers);
  };

  const canDeletePlanTask = (task: Task) => {
    if (!user || !isSelfCreatedPlan(task)) return false;
    if (isHighestLevelPerson(user) || isDirector(user) || isSystemAdmin(user)) return true;
    if (hasPermission(user, 'EDIT_TASKS')) return true;
    return Boolean(task.assignerId && task.assignerId === user.id);
  };

  // Set default form values when opening Add Modal
  const openAddModal = (targetDate?: string) => {
    const initDate = targetDate || todayStr;
    setEditingPlanTask(null);
    setFormName('');
    setFormProjectCode(projects[0]?.code || 'KE_HOACH_CONG_TY');
    setFormAssigneeId(user?.id || (engineers[0]?.id || ''));
    setFormStartDate(initDate);
    setFormDueDate(initDate);
    setFormPriority('Medium');
    setFormNotes('');
    setIsAddModalOpen(true);
  };

  const openEditPlanModal = (task: Task) => {
    const rawEngIds = String(task.assignedEngineerName || '').includes('|')
      ? String(task.assignedEngineerName).split('|')[1]
      : (task.assignedEngineerId || '');
    const firstEngId = rawEngIds.split(',').map((s) => s.trim()).filter(Boolean)[0] || '';
    setEditingPlanTask(task);
    setFormName(task.name || '');
    setFormProjectCode(task.projectCode || 'KE_HOACH_CONG_TY');
    setFormAssigneeId(firstEngId || user?.id || (engineers[0]?.id || ''));
    setFormStartDate(task.startDate ? String(task.startDate).slice(0, 10) : todayStr);
    setFormDueDate(task.dueDate ? String(task.dueDate).slice(0, 10) : todayStr);
    setFormPriority(task.priority || 'Medium');
    setFormNotes(cleanNotes(task.notes) || '');
    setIsAddModalOpen(true);
  };

  const handleConfirmDeletePlanTask = async () => {
    if (!planTaskToDelete) return;
    try {
      await deleteTask(planTaskToDelete.id);
      logActivity(
        `Đã xóa kế hoạch: "${planTaskToDelete.name}"`,
        planTaskToDelete.projectName || 'Kế hoạch chung'
      );
      if (selectedTaskDetail?.id === planTaskToDelete.id) {
        setSelectedTaskDetail(null);
      }
      setPlanTaskToDelete(null);
      triggerToast('Đã xóa kế hoạch thành công!', 'success');
    } catch (err) {
      console.error('Failed to delete plan task:', err);
      triggerToast('Lỗi khi xóa kế hoạch!', 'warning');
    }
  };

  // Submit new / edited Plan / Task
  const handleCreatePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formName.trim()) {
      triggerToast('Vui lòng nhập tên công việc / kế hoạch', 'warning');
      return;
    }

    setIsSubmitting(true);
    try {
      const targetProject = projects.find((p) => p.code === formProjectCode);
      const targetAssignee = engineers.find((e) => e.id === formAssigneeId);

      const creatorName = user?.name || user?.username || 'Quản lý';
      const assignerId = user?.id || '';

      if (editingPlanTask) {
        const isSelfPlan = isSelfCreatedPlan(editingPlanTask);
        const existingTags = (editingPlanTask.notes || '').match(/\[[^\]]+\]/g) || [];
        const tagSuffix = existingTags.filter((tag) => !/^\[Kế hoạch mới\]/i.test(tag)).join('\n');
        const noteText = formNotes.trim()
          ? (tagSuffix ? `${formNotes.trim()}\n${tagSuffix}` : formNotes.trim())
          : (tagSuffix || undefined);

        const updates: Partial<Task> = {
          ...(isSelfPlan
            ? {
                name: formName.trim(),
                projectCode: formProjectCode || 'KE_HOACH_CONG_TY',
                projectName: targetProject?.name || 'Kế hoạch chung công ty',
              }
            : {}),
          assignedEngineerId: targetAssignee?.id || editingPlanTask.assignedEngineerId,
          assignedEngineerName: targetAssignee?.name || editingPlanTask.assignedEngineerName,
          startDate: formStartDate || undefined,
          dueDate: formDueDate || undefined,
          priority: formPriority,
          notes: noteText,
          updatedAt: new Date().toISOString(),
          updatedBy: creatorName,
        };

        await updateTask(editingPlanTask.id, updates);
        if (selectedTaskDetail?.id === editingPlanTask.id) {
          setSelectedTaskDetail({ ...selectedTaskDetail, ...updates });
        }
        logActivity(
          `Đã cập nhật kế hoạch: "${(updates.name || editingPlanTask.name).trim()}"`,
          updates.projectName || editingPlanTask.projectName || 'Kế hoạch chung'
        );
        triggerToast('Đã cập nhật kế hoạch thành công!', 'success');
        setEditingPlanTask(null);
        setIsAddModalOpen(false);
        return;
      }

      const newTaskData: Omit<Task, 'id'> = {
        stt: String((tasks || []).length + 1),
        code: `PLAN-${Date.now().toString().slice(-4)}`,
        name: formName.trim(),
        projectCode: formProjectCode || 'KE_HOACH_CONG_TY',
        projectName: targetProject?.name || 'Kế hoạch chung công ty',
        volume: 1,
        unit: 'Hạng mục',
        progress: 0,
        status: 'Đang làm',
        purchaseStatus: 'Không có hàng',
        constrStatus: 'Đang triển khai',
        isDone: false,
        isSectionHeader: false,
        sectionName: 'Kế hoạch làm việc',
        assignedEngineerId: targetAssignee?.id || user?.id,
        assignedEngineerName: targetAssignee?.name || user?.name || creatorName,
        assignerId: assignerId,
        assignerName: creatorName,
        startDate: formStartDate || undefined,
        dueDate: formDueDate || undefined,
        priority: formPriority,
        notes: formNotes.trim() ? `[Kế hoạch mới] ${formNotes.trim()}` : undefined,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        updatedBy: creatorName
      };

      await addTask(newTaskData);
      logActivity(
        `Đã lên kế hoạch công việc mới: "${formName.trim()}" (Hạn: ${formatDateVN(formDueDate)})`,
        targetProject?.name || 'Kế hoạch chung'
      );

      triggerToast('Đã thêm kế hoạch công việc thành công!', 'success');
      setIsAddModalOpen(false);
    } catch (err) {
      console.error('Failed to create plan task:', err);
      triggerToast('Lỗi khi lưu kế hoạch công việc', 'warning');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Quick toggle completion
  const handleToggleTaskDone = async (task: Task, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const currentlyDone = isTaskActuallyDone(task);
    const nextDone = !currentlyDone;
    const nextProgress = nextDone ? 1 : 0;
    const nextStatus: TaskStatus = nextDone ? 'Hoàn thành' : 'Đang làm';

    try {
      if (updateTaskProgress) {
        updateTaskProgress(task.id, nextProgress, nextDone);
      } else {
        updateTask(task.id, {
          isDone: nextDone,
          progress: nextProgress,
          status: nextStatus,
          completedAt: nextDone ? new Date().toISOString() : undefined,
          updatedAt: new Date().toISOString(),
          updatedBy: user?.name || user?.username || 'Người dùng'
        });
      }

      logActivity(
        nextDone ? `Đã hoàn thành công việc: "${task.name}"` : `Mở lại công việc: "${task.name}"`,
        task.projectName || task.projectCode
      );

      triggerToast(nextDone ? `Đã hoàn thành: "${task.name}"` : `Đã chuyển về đang làm: "${task.name}"`, 'success');

      // Update selected modal if open
      if (selectedTaskDetail && selectedTaskDetail.id === task.id) {
        setSelectedTaskDetail({
          ...selectedTaskDetail,
          isDone: nextDone,
          progress: nextProgress,
          status: nextStatus
        });
      }
    } catch (err) {
      console.error('Toggle task done failed:', err);
      triggerToast('Không thể cập nhật trạng thái', 'warning');
    }
  };

  // Map and analyze tasks (Loại trừ toàn bộ đầu mục / tiêu đề nhóm)
  const analyzedTasks = useMemo(() => {
    const list = tasks.filter((t) => !isTaskSectionHeader(t) && t.name && t.name.trim());
    const totalAlertMin = getAlertConfigTotalMinutes(alertConfig);
    const now = new Date();

    return list.map((task) => {
      const bounds = getTaskTimeBounds(task);
      const isDone = isTaskActuallyDone(task);
      const rawDue = task.dueDate || bounds.dueDate || '';
      const dueYMD = bounds.dueDate || (task.dueDate ? String(task.dueDate).split('T')[0] : '');
      const startYMD = bounds.acceptedDate || (task.startDate ? String(task.startDate).split('T')[0] : '');

      let diffDays: number | null = null;
      let diffMinutes: number | null = null;
      let deadlineStatus: 'overdue' | 'due_today' | 'due_soon' | 'upcoming' | 'completed' | 'no_due' = 'no_due';

      if (isDone) {
        deadlineStatus = 'completed';
      } else if (rawDue) {
        const targetDate = parseTargetDueDate(rawDue);
        if (targetDate) {
          const diffMs = targetDate.getTime() - now.getTime();
          diffMinutes = Math.floor(diffMs / 60000);
          diffDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24));

          if (diffMs < 0) {
            deadlineStatus = 'overdue';
          } else if (diffMinutes <= totalAlertMin) {
            deadlineStatus = 'due_soon';
          } else if (targetDate.toDateString() === now.toDateString()) {
            deadlineStatus = 'due_today';
          } else {
            deadlineStatus = 'upcoming';
          }
        }
      }

      return {
        ...task,
        dueYMD,
        startYMD,
        isDone,
        diffDays,
        diffMinutes,
        deadlineStatus
      };
    });
  }, [tasks, todayStr, alertConfig]);

  // Filtered task list
  const personalIdentityKeys = useMemo(() => {
    const keys = new Set<string>();
    const addKey = (value?: string | null) => {
      const normalized = String(value || '').trim().toLowerCase();
      if (normalized) keys.add(normalized);
    };

    addKey(user?.id);
    addKey(user?.username);
    addKey(user?.email);
    addKey(user?.name);

    // The account ID and the personnel ID can differ in older local data.
    // Include every linked personnel identity so personal plans remain visible.
    engineers.forEach((engineer) => {
      const sameUser = [engineer.id, engineer.authUserId, engineer.username, engineer.email, engineer.name]
        .some((value) => {
          const normalized = String(value || '').trim().toLowerCase();
          return normalized && keys.has(normalized);
        });
      if (sameUser) {
        addKey(engineer.id);
        addKey(engineer.authUserId);
        addKey(engineer.username);
        addKey(engineer.email);
        addKey(engineer.name);
      }
    });

    return keys;
  }, [engineers, user]);

  // Scope tasks by planScope, project, assignee, search (excluding statusFilter) so stats match filteredTasks
  const scopedTasksForStats = useMemo(() => {
    return analyzedTasks.filter((t) => {
      const currentUserName = String(user?.name || '').trim().toLowerCase();
      const assigneeId = String(t.assignedEngineerId || '').toLowerCase();
      const assigneeName = String(t.assignedEngineerName || '').split('|')[0].trim().toLowerCase();
      const assignerId = String(t.assignerId || '').toLowerCase();
      const assignerName = String(t.assignerName || '').trim().toLowerCase();

      if (planScope === 'personal') {
        const isMine = personalIdentityKeys.has(assigneeId) || personalIdentityKeys.has(assignerId) ||
          (currentUserName && (assigneeName === currentUserName || assignerName === currentUserName));
        if (!isMine) return false;
      } else if (planScope === 'project') {
        if (!t.projectCode || t.projectCode === 'KE_HOACH_CONG_TY') return false;
      }

      if (selectedProject !== 'all' && t.projectCode !== selectedProject) {
        return false;
      }

      if (selectedAssignee === 'me') {
        if (!isUserTaskAssignee(user, t, engineers)) return false;
      } else if (selectedAssignee !== 'all') {
        if (t.assignedEngineerId !== selectedAssignee && t.assignedEngineerName !== selectedAssignee) {
          return false;
        }
      }

      if (searchKeyword.trim()) {
        const q = searchKeyword.trim().toLowerCase();
        const matchName = t.name.toLowerCase().includes(q);
        const matchCode = (t.code || '').toLowerCase().includes(q);
        const matchProject = (t.projectName || t.projectCode || '').toLowerCase().includes(q);
        const matchAssignee = (t.assignedEngineerName || '').toLowerCase().includes(q);
        const matchNotes = (t.notes || '').toLowerCase().includes(q);
        if (!matchName && !matchCode && !matchProject && !matchAssignee && !matchNotes) {
          return false;
        }
      }

      return true;
    });
  }, [analyzedTasks, selectedProject, selectedAssignee, planScope, searchKeyword, user, engineers, personalIdentityKeys]);

  // Statistics for KPIs & Alerts (aligned with active scope/filters)
  const stats = useMemo(() => {
    let overdue = 0;
    let dueToday = 0;
    let dueSoon = 0;
    let upcoming = 0;
    let completed = 0;
    const total = scopedTasksForStats.length;

    scopedTasksForStats.forEach((t) => {
      if (t.isDone) {
        completed++;
      } else if (t.deadlineStatus === 'overdue') {
        overdue++;
      } else if (t.deadlineStatus === 'due_today') {
        dueToday++;
      } else if (t.deadlineStatus === 'due_soon') {
        dueSoon++;
      } else if (t.deadlineStatus === 'upcoming') {
        upcoming++;
      }
    });

    return { overdue, dueToday, dueSoon, upcoming, completed, total };
  }, [scopedTasksForStats]);

  const filteredTasks = useMemo(() => {
    return scopedTasksForStats.filter((t) => {
      if (statusFilter === 'overdue' && (t.isDone || t.deadlineStatus !== 'overdue')) return false;
      if (statusFilter === 'due_today' && (t.isDone || t.deadlineStatus !== 'due_today')) return false;
      if (statusFilter === 'due_soon' && (t.isDone || t.deadlineStatus !== 'due_soon')) return false;
      if (statusFilter === 'in_progress' && (t.isDone || t.deadlineStatus === 'overdue')) return false;
      if (statusFilter === 'completed' && !t.isDone) return false;
      return true;
    });
  }, [scopedTasksForStats, statusFilter]);

  // Month navigation helpers
  const year = currentDate.getFullYear();
  const month = currentDate.getMonth(); // 0 - 11

  const goToPrevMonth = () => {
    setCurrentDate(new Date(year, month - 1, 1));
  };
  const goToNextMonth = () => {
    setCurrentDate(new Date(year, month + 1, 1));
  };
  const goToPrevWeek = () => {
    const d = new Date(currentDate);
    d.setDate(d.getDate() - 7);
    setCurrentDate(d);
  };
  const goToNextWeek = () => {
    const d = new Date(currentDate);
    d.setDate(d.getDate() + 7);
    setCurrentDate(d);
  };
  const goToToday = () => {
    setCurrentDate(new Date());
  };

  // Calendar Month Grid Generation
  const calendarDays = useMemo(() => {
    const firstDayOfMonth = new Date(year, month, 1);
    const lastDayOfMonth = new Date(year, month + 1, 0);

    // Monday as start of week (0 = Monday, ..., 6 = Sunday)
    const startDayIndex = (firstDayOfMonth.getDay() + 6) % 7;
    const daysInCurrentMonth = lastDayOfMonth.getDate();

    const days: Array<{
      dateStr: string;
      dayNumber: number;
      isCurrentMonth: boolean;
      isToday: boolean;
      tasks: typeof filteredTasks;
    }> = [];

    // Previous month filler days
    const prevMonthLastDay = new Date(year, month, 0).getDate();
    for (let i = startDayIndex - 1; i >= 0; i--) {
      const dNum = prevMonthLastDay - i;
      const prevDate = new Date(year, month - 1, dNum);
      const dStr = formatDateToYMD(prevDate);
      days.push({
        dateStr: dStr,
        dayNumber: dNum,
        isCurrentMonth: false,
        isToday: dStr === todayStr,
        tasks: filteredTasks.filter((t) => t.dueYMD === dStr || t.startYMD === dStr)
      });
    }

    // Current month days
    for (let d = 1; d <= daysInCurrentMonth; d++) {
      const thisDate = new Date(year, month, d);
      const dStr = formatDateToYMD(thisDate);
      days.push({
        dateStr: dStr,
        dayNumber: d,
        isCurrentMonth: true,
        isToday: dStr === todayStr,
        tasks: filteredTasks.filter((t) => t.dueYMD === dStr || t.startYMD === dStr)
      });
    }

    // Next month filler days to complete rows (up to 35 or 42 cells)
    const remaining = (7 - (days.length % 7)) % 7;
    for (let i = 1; i <= remaining; i++) {
      const nextDate = new Date(year, month + 1, i);
      const dStr = formatDateToYMD(nextDate);
      days.push({
        dateStr: dStr,
        dayNumber: i,
        isCurrentMonth: false,
        isToday: dStr === todayStr,
        tasks: filteredTasks.filter((t) => t.dueYMD === dStr || t.startYMD === dStr)
      });
    }

    return days;
  }, [year, month, filteredTasks, todayStr]);

  // Week View Days (Monday to Sunday)
  const weekDays = useMemo(() => {
    const d = new Date(currentDate);
    const dayOfWeek = (d.getDay() + 6) % 7; // 0: Mon, 6: Sun
    const monday = new Date(d);
    monday.setDate(d.getDate() - dayOfWeek);

    const week: Array<{
      dayName: string;
      dateStr: string;
      displayDate: string;
      isToday: boolean;
      tasks: typeof filteredTasks;
    }> = [];

    const dayNames = ['Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7', 'Chủ nhật'];

    for (let i = 0; i < 7; i++) {
      const cur = new Date(monday);
      cur.setDate(monday.getDate() + i);
      const dStr = formatDateToYMD(cur);
      week.push({
        dayName: dayNames[i],
        dateStr: dStr,
        displayDate: `${cur.getDate()}/${cur.getMonth() + 1}`,
        isToday: dStr === todayStr,
        tasks: filteredTasks.filter((t) => t.dueYMD === dStr || t.startYMD === dStr)
      });
    }

    return week;
  }, [currentDate, filteredTasks, todayStr]);

  // Agenda Groups
  const agendaGroups = useMemo(() => {
    const overdueList: typeof filteredTasks = [];
    const todayList: typeof filteredTasks = [];
    const tomorrowList: typeof filteredTasks = [];
    const thisWeekList: typeof filteredTasks = [];
    const nextWeekList: typeof filteredTasks = [];
    const futureList: typeof filteredTasks = [];
    const noDueList: typeof filteredTasks = [];

    filteredTasks.forEach((t) => {
      if (!t.dueYMD) {
        noDueList.push(t);
        return;
      }
      if (t.isDone) {
        futureList.push(t);
        return;
      }

      const diff = t.diffDays !== null ? t.diffDays : getDiffDays(t.dueYMD, todayStr);
      if (diff < 0) {
        overdueList.push(t);
      } else if (diff === 0) {
        todayList.push(t);
      } else if (diff === 1) {
        tomorrowList.push(t);
      } else if (diff <= 7) {
        thisWeekList.push(t);
      } else if (diff <= 14) {
        nextWeekList.push(t);
      } else {
        futureList.push(t);
      }
    });

    // Sort overdue from most overdue to least
    overdueList.sort((a, b) => (a.diffDays || 0) - (b.diffDays || 0));
    todayList.sort((a, b) => a.name.localeCompare(b.name));
    tomorrowList.sort((a, b) => a.name.localeCompare(b.name));
    thisWeekList.sort((a, b) => (a.diffDays || 0) - (b.diffDays || 0));
    nextWeekList.sort((a, b) => (a.diffDays || 0) - (b.diffDays || 0));

    return [
      { key: 'overdue', label: 'CÔNG VIỆC QUÁ HẠN (CẦN XỬ LÝ NGAY)', icon: 'warning', color: 'rose', items: overdueList },
      { key: 'today', label: 'HÔM NAY', icon: 'today', color: 'amber', items: todayList },
      { key: 'tomorrow', label: 'NGÀY MAI', icon: 'event', color: 'blue', items: tomorrowList },
      { key: 'this_week', label: 'TRONG TUẦN NÀY (2-7 NGÀY TỚI)', icon: 'date_range', color: 'indigo', items: thisWeekList },
      { key: 'next_week', label: 'TUẦN TỚI (8-14 NGÀY TỚI)', icon: 'calendar_month', color: 'slate', items: nextWeekList },
      { key: 'future', label: 'KẾ HOẠCH XA HƠN & TƯƠNG LAI', icon: 'forward', color: 'slate', items: futureList },
      { key: 'no_due', label: 'CHƯA ĐẶT THỜI HẠN (CẦN LÊN LỊCH)', icon: 'schedule', color: 'slate', items: noDueList }
    ].filter((g) => g.items.length > 0);
  }, [filteredTasks, todayStr]);

  // Priority clean text helper
  const getPriorityBadge = (p?: TaskPriority) => {
    switch (p) {
      case 'High':
        return <span className="text-[11px] font-bold text-rose-700 shrink-0">Ưu tiên cao</span>;
      case 'Low':
        return <span className="text-[11px] font-medium text-slate-500 shrink-0">Thấp</span>;
      default:
        return <span className="text-[11px] font-semibold text-blue-700 shrink-0">Bình thường</span>;
    }
  };

  // Clean deadline status indicator for agenda rows
  const renderAgendaDeadlineMeta = (task: typeof filteredTasks[0]) => {
    if (task.deadlineStatus === 'overdue') {
      return (
        <span className="text-[11px] font-bold text-rose-700 shrink-0 whitespace-nowrap">
          · Trễ {Math.abs(task.diffDays || 0)} ngày
        </span>
      );
    }
    if (task.deadlineStatus === 'due_today') {
      return (
        <span className="text-[11px] font-bold text-amber-700 shrink-0 whitespace-nowrap">
          · Hạn hôm nay
        </span>
      );
    }
    if (task.deadlineStatus === 'due_soon') {
      return (
        <span className="text-[11px] font-semibold text-slate-600 shrink-0 whitespace-nowrap">
          · Còn {task.diffDays} ngày
        </span>
      );
    }
    return null;
  };

  // Status Chip Badge helper for Month View
  const renderTaskChip = (task: typeof filteredTasks[0]) => {
    let bgClass = 'bg-white text-blue-700 border-slate-200 border-l-2 border-l-blue-600 hover:bg-slate-50';
    let icon = 'fiber_manual_record';

    if (task.isDone) {
      bgClass = 'bg-white text-emerald-700 border-slate-200 border-l-2 border-l-emerald-600 line-through opacity-80';
      icon = 'check_circle';
    } else if (task.deadlineStatus === 'overdue') {
      // allow-badge-border
      bgClass = 'bg-white text-rose-700 border-rose-200 border-l-2 border-l-rose-600 font-bold hover:bg-rose-50/40';
      icon = 'warning';
    } else if (task.deadlineStatus === 'due_today') {
      bgClass = 'bg-white text-amber-800 border-slate-200 border-l-2 border-l-amber-500 font-semibold hover:bg-slate-50';
      icon = 'schedule';
    } else if (task.deadlineStatus === 'due_soon') {
      bgClass = 'bg-white text-sky-800 border-slate-200 border-l-2 border-l-sky-500 font-medium hover:bg-slate-50';
      icon = 'alarm';
    }

    return (
      <button
        key={task.id}
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setSelectedTaskDetail(task);
        }}
        className={`w-full text-left px-1.5 py-1 rounded text-[11px] leading-tight border transition-all truncate flex items-center gap-1 shadow-2xs mb-1 cursor-pointer ${bgClass}`}
        title={`${task.name} - ${task.projectName || task.projectCode} (${task.assignedEngineerName || 'Chưa giao'})`}
      >
        <span className="material-symbols-outlined text-[12px] shrink-0">{icon}</span>
        <span className="truncate flex-1">
          <span className="font-bold">{task.name}</span>
          {(task.projectName || task.projectCode) && (
            <>
              <span className="mx-1 text-slate-500">·</span>
              <span className="text-[11px] opacity-75">{task.projectName || task.projectCode}</span>
            </>
          )}
        </span>
      </button>
    );
  };

  return (
    <div className="flex flex-col h-full bg-slate-50 w-full max-w-full overflow-x-hidden">
      {/* Toast */}
      <Toast
        show={toastState.show}
        message={toastState.message}
        type={toastState.type}
        onClose={() => setToastState((prev) => ({ ...prev, show: false }))}
      />

      {/* TOP HEADER BAR */}
      <div 
        className="border-b border-slate-200 bg-white shadow-xs px-3 md:pr-20 min-h-[44px] md:min-h-[48px] py-1 md:py-0 flex flex-wrap items-center justify-between gap-2 relative z-40 shrink-0 no-drag-region electron-no-drag"
        style={{ WebkitAppRegion: 'no-drag' } as any}
      >
        <div className="flex items-center gap-1.5 shrink-0 min-w-0">
          <MobileMenuTrigger />
          <span className="page-title text-sm md:text-base font-extrabold text-slate-900 border-l-4 border-primary pl-2 shrink-0 whitespace-nowrap">
            Công việc
          </span>
          <span className="hidden md:inline material-symbols-outlined text-slate-500 text-[13px] shrink-0 select-none">
            arrow_forward_ios
          </span>
          <h1 className="hidden md:inline text-sm md:text-base font-bold text-slate-700 shrink-0 whitespace-nowrap">
            Kế hoạch
          </h1>
        </div>

        {/* Right Controls: Cài đặt cảnh báo và Chuyển đổi Tháng/Tuần/Lộ trình (Desktop Only) */}
        <div className="hidden md:flex items-center gap-2 flex-wrap justify-end w-full md:w-auto">
          {/* Cài đặt cảnh báo thời hạn */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setShowAlertSetting(!showAlertSetting)}
              className={`ui-btn-toolbar rounded-md font-bold border transition-colors shadow-2xs cursor-pointer ${
                stats.overdue > 0 || stats.dueSoon > 0
                  ? 'bg-white text-amber-800 border-slate-200 hover:bg-slate-50'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
              title="Tùy chỉnh thời gian cảnh báo sắp đến thời hạn công việc (Ngày - Giờ - Phút)"
            >
              <span className="material-symbols-outlined text-base text-amber-500">notifications_active</span>
              <span>Cảnh báo: <span className="font-black text-primary underline">{formatAlertConfigLabel(alertConfig)}</span></span>
              <span className="material-symbols-outlined text-sm">tune</span>
            </button>

            {/* Alert setting popover */}
            {showAlertSetting && (
              <div className="absolute right-0 top-full mt-2 w-[340px] max-w-[95vw] bg-white rounded shadow-2xl border border-slate-200 p-3.5 z-50 animate-in fade-in zoom-in-95 duration-150">
                <div className="text-xs font-bold text-slate-800 mb-2 flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <span className="material-symbols-outlined text-amber-500 text-base">notifications_active</span>
                    <span>Cài đặt cảnh báo thời hạn</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowAlertSetting(false)}
                    className="text-slate-500 hover:text-slate-600 p-0.5 rounded cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-sm">close</span>
                  </button>
                </div>
                <p className="text-[11px] text-slate-500 mb-3 leading-relaxed">
                  Hệ thống sẽ chủ động cảnh báo màu vàng cam khi công việc còn cách hạn hoàn thành:
                </p>

                {/* Tùy biến Ngày - Giờ - Phút */}
                <div className="bg-slate-50 p-2.5 rounded border border-slate-200 mb-3">
                  <div className="text-[11px] font-semibold text-slate-700 mb-2 flex items-center justify-between">
                    <span>Tùy chỉnh thời gian trước hạn:</span>
                    <span className="text-primary font-bold">{formatAlertConfigLabel(tempConfig)}</span>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="block text-[11px] font-medium text-slate-500 mb-1 text-center">Ngày</label>
                      <div className="relative">
                        <input
                          type="number"
                          min="0"
                          max="365"
                          value={tempConfig.days === 0 ? '' : tempConfig.days}
                          placeholder="0"
                          onChange={(e) => {
                            const val = e.target.value === '' ? 0 : Math.max(0, parseInt(e.target.value) || 0);
                            setTempConfig(prev => ({ ...prev, days: val }));
                          }}
                          className="w-full text-center px-1 py-1.5 pr-6 rounded-md border border-slate-300 bg-white text-xs font-bold text-slate-800 focus:border-primary focus:ring-1 focus:ring-primary outline-none"
                        />
                        <span className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[11px] text-slate-500 pointer-events-none">ng</span>
                      </div>
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-500 mb-1 text-center">Giờ</label>
                      <div className="relative">
                        <input
                          type="number"
                          min="0"
                          max="23"
                          value={tempConfig.hours === 0 ? '' : tempConfig.hours}
                          placeholder="0"
                          onChange={(e) => {
                            const val = e.target.value === '' ? 0 : Math.max(0, Math.min(23, parseInt(e.target.value) || 0));
                            setTempConfig(prev => ({ ...prev, hours: val }));
                          }}
                          className="w-full text-center px-1 py-1.5 pr-6 rounded-md border border-slate-300 bg-white text-xs font-bold text-slate-800 focus:border-primary focus:ring-1 focus:ring-primary outline-none"
                        />
                        <span className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[11px] text-slate-500 pointer-events-none">giờ</span>
                      </div>
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-500 mb-1 text-center">Phút</label>
                      <div className="relative">
                        <input
                          type="number"
                          min="0"
                          max="59"
                          value={tempConfig.minutes === 0 ? '' : tempConfig.minutes}
                          placeholder="0"
                          onChange={(e) => {
                            const val = e.target.value === '' ? 0 : Math.max(0, Math.min(59, parseInt(e.target.value) || 0));
                            setTempConfig(prev => ({ ...prev, minutes: val }));
                          }}
                          className="w-full text-center px-1 py-1.5 pr-6 rounded-md border border-slate-300 bg-white text-xs font-bold text-slate-800 focus:border-primary focus:ring-1 focus:ring-primary outline-none"
                        />
                        <span className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[11px] text-slate-500 pointer-events-none">ph</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Chọn nhanh */}
                <div className="mb-3">
                  <div className="text-[11px] text-slate-500 mb-1.5 font-medium">Hoặc bấm chọn nhanh mốc phổ biến:</div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {ALERT_PRESETS.map((p) => {
                      const isSel = tempConfig.days === p.days && tempConfig.hours === p.hours && tempConfig.minutes === p.minutes;
                      return (
                        <button
                          key={p.label}
                          type="button"
                          onClick={() => handleQuickPreset(p)}
                          className={`px-1.5 py-1 rounded text-[11px] font-bold transition-all text-center cursor-pointer ${
                            isSel
                              ? 'bg-primary text-white shadow-xs'
                              : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                          }`}
                        >
                          {p.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Nút thao tác */}
                <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setShowAlertSetting(false)}
                    className="flex-1 py-1.5 px-3 rounded text-xs font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 transition-colors cursor-pointer text-center"
                  >
                    Hủy
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveAlertConfig}
                    className="flex-1 py-1.5 px-3 rounded text-xs font-bold text-white bg-primary hover:bg-primary/90 shadow-xs transition-colors flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-sm">check</span>
                    Lưu cài đặt
                  </button>
                </div>

                <div className="text-[11px] text-slate-500 italic text-center mt-2">
                  Cài đặt lưu riêng cho tài khoản của bạn
                </div>
              </div>
            )}
          </div>

          {/* Phạm vi kế hoạch */}
          <div className="ui-tab-bar border-b border-slate-200 bg-transparent shrink-0">
            <button type="button" onClick={() => { setPlanScope('personal'); setSelectedProject('all'); }} className={`ui-tab-btn font-bold ${planScope === 'personal' ? 'border-primary text-primary' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>Kế hoạch cá nhân</button>
            {canViewSharedPlans && <>
              <button type="button" onClick={() => setPlanScope('project')} className={`ui-tab-btn font-bold ${planScope === 'project' ? 'border-primary text-primary' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>Kế hoạch dự án</button>
            </>}
          </div>

          {/* View Mode Switcher */}
          <div className="ui-segment-wrap bg-white">
            <button
              type="button"
              onClick={() => handleSetViewMode('month')}
              className={`ui-segment-btn font-bold transition-colors cursor-pointer ${
                viewMode === 'month' ? 'bg-slate-100 text-primary' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <span className="material-symbols-outlined text-sm">calendar_view_month</span>
              <span>Tháng</span>
            </button>
            <button
              type="button"
              onClick={() => handleSetViewMode('week')}
              className={`ui-segment-btn font-bold transition-colors cursor-pointer ${
                viewMode === 'week' ? 'bg-slate-100 text-primary' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <span className="material-symbols-outlined text-sm">calendar_view_week</span>
              <span>Tuần</span>
            </button>
            <button
              type="button"
              onClick={() => handleSetViewMode('agenda')}
              className={`ui-segment-btn font-bold transition-colors cursor-pointer ${
                viewMode === 'agenda' ? 'bg-slate-100 text-primary' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <span className="material-symbols-outlined text-sm">view_agenda</span>
              <span>Lộ trình</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => openAddModal()}
            className="ui-btn-toolbar bg-primary hover:bg-blue-700 text-white rounded-md font-bold transition-colors shadow-sm cursor-pointer"
          >
            <span className="material-symbols-outlined text-base">add_task</span>
            <span>Lên kế hoạch</span>
          </button>

        </div>
      </div>



      {/* MOBILE COMPACT CONTROLS - Row 1: Scope & View Switcher */}
      <div className="md:hidden w-full bg-white border-b border-slate-200 px-3 py-1 flex items-center justify-between gap-2 shrink-0 select-none">
        {/* Scope Tabs: Cá nhân | Dự án */}
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
          <button
            type="button"
            onClick={() => { setPlanScope('personal'); setSelectedProject('all'); }}
            className={`inline-flex items-center h-9 px-2.5 border-b-2 text-xs font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              planScope === 'personal' ? 'border-[#002060] text-[#002060]' : 'border-transparent text-slate-500'
            }`}
          >
            Cá nhân
          </button>
          {canViewSharedPlans && (
            <button
              type="button"
              onClick={() => setPlanScope('project')}
              className={`inline-flex items-center h-9 px-2.5 border-b-2 text-xs font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                planScope === 'project' ? 'border-[#002060] text-[#002060]' : 'border-transparent text-slate-500'
              }`}
            >
              Dự án
            </button>
          )}
        </div>

        {/* View Switcher: Tháng | Tuần | Lộ trình */}
        <div className="ui-segment-wrap">
          <button
            type="button"
            onClick={() => handleSetViewMode('month')}
            className={`ui-segment-btn text-[11px] transition-all cursor-pointer ${
              viewMode === 'month' ? 'bg-white text-[#002060] shadow-2xs font-extrabold' : 'text-slate-600'
            }`}
          >
            Tháng
          </button>
          <button
            type="button"
            onClick={() => handleSetViewMode('week')}
            className={`ui-segment-btn text-[11px] transition-all cursor-pointer ${
              viewMode === 'week' ? 'bg-white text-[#002060] shadow-2xs font-extrabold' : 'text-slate-600'
            }`}
          >
            Tuần
          </button>
          <button
            type="button"
            onClick={() => handleSetViewMode('agenda')}
            className={`ui-segment-btn text-[11px] transition-all cursor-pointer ${
              viewMode === 'agenda' ? 'bg-white text-[#002060] shadow-2xs font-extrabold' : 'text-slate-600'
            }`}
          >
            Lộ trình
          </button>
        </div>
      </div>

      {/* MOBILE CONTROLS - Row 2: Search + Filter + 1 Single Create Button */}
      <div className="md:hidden w-full bg-white border-b border-slate-200 px-3 py-2 flex items-center gap-2 shrink-0">
        <div className="relative flex-1 min-w-0">
          <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500 text-xs">
            search
          </span>
          <input
            type="text"
            placeholder="Tìm công việc..."
            value={searchKeyword}
            onChange={(e) => setSearchKeyword(e.target.value)}
            className="w-full bg-slate-50 border border-slate-200 rounded-md pl-8 pr-2 h-9 text-xs font-medium focus:outline-none focus:border-[#002060] focus:bg-white transition-all"
          />
        </div>

        <button
          type="button"
          onClick={() => setIsWorkPlanFilterSheetOpen(true)}
          className="h-9 px-3 rounded-md border border-slate-200 bg-white text-slate-800 text-xs font-semibold flex items-center gap-1 shrink-0 cursor-pointer active:opacity-90 transition-all shadow-2xs"
        >
          <span className="material-symbols-outlined text-sm">tune</span>
          <span>Lọc</span>
          {(selectedProject !== 'all' || selectedAssignee !== 'all' || statusFilter !== 'all') && (
            <span className="w-1.5 h-1.5 rounded-full bg-[#002060] shrink-0" />
          )}
        </button>

        <button
          type="button"
          onClick={() => openAddModal()}
          className="h-9 w-9 rounded-md bg-[#002060] text-white font-bold shadow-2xs flex items-center justify-center shrink-0 active:opacity-90 transition-all cursor-pointer"
          title="Lên kế hoạch"
        >
          <span className="material-symbols-outlined text-base">add</span>
        </button>
      </div>

      {/* SCROLLABLE BODY */}
      <div className="flex-1 overflow-y-auto min-h-0 bg-slate-50 p-0 custom-scrollbar">

        {/* Proactive Alert Banner */}
        {(stats.overdue > 0 || stats.dueSoon > 0 || stats.dueToday > 0) && (
          <div className="bg-slate-50 border-b border-slate-200 px-4 py-1.5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
            <div className="flex items-center gap-3 flex-wrap text-xs font-semibold text-slate-800">
              <span>Cảnh báo thời hạn:</span>
              {stats.overdue > 0 && (
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-rose-700">
                  <span className="w-1.5 h-1.5 rounded-full bg-rose-600" />
                  {stats.overdue} Quá hạn
                </span>
              )}
              {stats.dueToday > 0 && (
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-amber-800">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                  {stats.dueToday} Đến hạn hôm nay
                </span>
              )}
              {stats.dueSoon > 0 && (
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700">
                  <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
                  {stats.dueSoon} Sắp đến hạn (≤ {formatAlertConfigLabel(alertConfig)})
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
              {stats.overdue > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    const next = statusFilter === 'overdue' ? 'all' : 'overdue';
                    setStatusFilter(next);
                    if (next === 'overdue') setViewMode('agenda');
                  }}
                  // allow-badge-border
                  className="px-2.5 py-1 rounded text-xs font-bold border border-rose-300 bg-white text-rose-700 hover:bg-rose-50 transition-colors cursor-pointer"
                >
                  Xem việc quá hạn ({stats.overdue})
                </button>
              )}
              {stats.dueSoon > 0 && (
                <button
                  type="button"
                  onClick={() => setStatusFilter(statusFilter === 'due_soon' ? 'all' : 'due_soon')}
                  className="px-2.5 py-1 rounded text-xs font-bold border border-slate-300 bg-white text-amber-800 hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  Xem việc sắp đến hạn ({stats.dueSoon})
                </button>
              )}
            </div>
          </div>
        )}

        {/* KPI Summary Stat Strip - Single 5-column row */}
        <div className="grid grid-cols-5 w-full bg-white border-b border-slate-200 divide-x divide-slate-200 select-none">
          <button
            type="button"
            onClick={() => setStatusFilter(statusFilter === 'overdue' ? 'all' : 'overdue')}
            className={`py-2 px-1 text-center cursor-pointer transition-colors ${
              statusFilter === 'overdue' ? 'bg-rose-50/60 border-b-2 border-b-rose-600' : 'hover:bg-slate-50'
            }`}
          >
            <div className="text-base font-extrabold tabular-nums text-rose-600 leading-tight">{stats.overdue}</div>
            <div className="text-[11px] font-semibold text-slate-500 truncate mt-0.5">Quá hạn</div>
          </button>

          <button
            type="button"
            onClick={() => setStatusFilter(statusFilter === 'due_today' ? 'all' : 'due_today')}
            className={`py-2 px-1 text-center cursor-pointer transition-colors ${
              statusFilter === 'due_today' ? 'bg-amber-50/60 border-b-2 border-b-amber-600' : 'hover:bg-slate-50'
            }`}
          >
            <div className="text-base font-extrabold tabular-nums text-amber-600 leading-tight">{stats.dueToday}</div>
            <div className="text-[11px] font-semibold text-slate-500 truncate mt-0.5">Hôm nay</div>
          </button>

          <button
            type="button"
            onClick={() => setStatusFilter(statusFilter === 'due_soon' ? 'all' : 'due_soon')}
            className={`py-2 px-1 text-center cursor-pointer transition-colors ${
              statusFilter === 'due_soon' ? 'bg-blue-50/60 border-b-2 border-b-[#002060]' : 'hover:bg-slate-50'
            }`}
          >
            <div className="text-base font-extrabold tabular-nums text-[#002060] leading-tight">{stats.dueSoon}</div>
            <div className="text-[11px] font-semibold text-slate-500 truncate mt-0.5">≤ 3 ngày</div>
          </button>

          <button
            type="button"
            onClick={() => setStatusFilter(statusFilter === 'in_progress' ? 'all' : 'in_progress')}
            className={`py-2 px-1 text-center cursor-pointer transition-colors ${
              statusFilter === 'in_progress' ? 'bg-slate-100 border-b-2 border-b-slate-800' : 'hover:bg-slate-50'
            }`}
          >
            <div className="text-base font-extrabold tabular-nums text-slate-900 leading-tight">{stats.upcoming}</div>
            <div className="text-[11px] font-semibold text-slate-500 truncate mt-0.5">Đang làm</div>
          </button>

          <button
            type="button"
            onClick={() => setStatusFilter(statusFilter === 'completed' ? 'all' : 'completed')}
            className={`py-2 px-1 text-center cursor-pointer transition-colors ${
              statusFilter === 'completed' ? 'bg-emerald-50/60 border-b-2 border-b-emerald-600' : 'hover:bg-slate-50'
            }`}
          >
            <div className="text-base font-extrabold tabular-nums text-emerald-600 leading-tight">{stats.completed}</div>
            <div className="text-[11px] font-semibold text-slate-500 truncate mt-0.5">Xong</div>
          </button>
        </div>

        {/* Desktop Filter Bar */}
        <div className="hidden md:flex bg-white rounded p-2 border border-slate-200 shadow-xs flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[280px]">
            {/* Search Input */}
            <div className="relative min-w-[160px] flex-1 max-w-[210px]">
              <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500 text-base">
                search
              </span>
              <input
                type="text"
                placeholder="Tìm kế hoạch, công việc..."
                value={searchKeyword}
                onChange={(e) => setSearchKeyword(e.target.value)}
                className="w-full h-8 pl-8 pr-2.5 text-xs bg-white border border-slate-300 rounded focus:outline-none focus:border-[#002060] font-medium"
              />
            </div>

            {/* Filter: Dự án */}
            {/* Nút Lọc gộp Dự án + Người phụ trách + Trạng thái */}
            <div className="relative shrink-0">
              {(() => {
                const activeCount = [
                  selectedProject !== 'all' ? selectedProject : '',
                  selectedAssignee !== 'all' ? selectedAssignee : '',
                  statusFilter !== 'all' ? statusFilter : '',
                ].filter(Boolean).length;
                return (
                  <>
                    <button
                      type="button"
                      onClick={() => setShowDesktopFilterPopover((prev) => !prev)}
                      className={`h-8 px-2.5 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
                        activeCount > 0 || showDesktopFilterPopover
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

                    {showDesktopFilterPopover && (
                      <div className="fixed inset-0 z-40" onClick={() => setShowDesktopFilterPopover(false)} />
                    )}

                    {showDesktopFilterPopover && (
                      <div className="absolute left-0 top-full mt-1.5 w-[310px] bg-white border border-slate-200 rounded-xl shadow-xl p-3.5 z-[100] space-y-3">
                        <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                          <span className="text-xs font-extrabold text-slate-800">Bộ lọc kế hoạch</span>
                          {activeCount > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedProject('all');
                                setSelectedAssignee('all');
                                setStatusFilter('all');
                              }}
                              className="text-[11px] font-bold text-rose-600 hover:underline cursor-pointer"
                            >
                              Xóa bộ lọc
                            </button>
                          )}
                        </div>

                        <div>
                          <label className="block text-[11px] font-bold text-slate-500 mb-1">Dự án</label>
                          <CustomSelect
                            variant="toolbar"
                            value={selectedProject}
                            onChange={(e) => setSelectedProject(e.target.value)}
                            searchable={true}
                            placeholder="-- Tất cả dự án --"
                            className="w-full bg-slate-50 hover:bg-slate-100 text-slate-800"
                          >
                            <option value="all">Tất cả dự án</option>
                            <option value="KE_HOACH_CONG_TY">Kế hoạch chung công ty</option>
                            {projects.map((p) => (
                              <option key={p.id} value={p.code}>
                                {p.code} - {p.name}
                              </option>
                            ))}
                          </CustomSelect>
                        </div>

                        <div>
                          <label className="block text-[11px] font-bold text-slate-500 mb-1">Người phụ trách</label>
                          <CustomSelect
                            variant="toolbar"
                            value={selectedAssignee}
                            onChange={(e) => setSelectedAssignee(e.target.value)}
                            searchable={true}
                            placeholder="-- Tất cả người phụ trách --"
                            className="w-full bg-slate-50 hover:bg-slate-100 text-slate-800"
                          >
                            <option value="all">Tất cả người phụ trách</option>
                            <option value="me">Việc của tôi</option>
                            {engineers.map((eng) => (
                              <option key={eng.id} value={eng.id}>
                                {eng.name} ({eng.title || eng.role || 'Kỹ sư'})
                              </option>
                            ))}
                          </CustomSelect>
                        </div>

                        <div>
                          <label className="block text-[11px] font-bold text-slate-500 mb-1">Trạng thái</label>
                          <CustomSelect
                            variant="toolbar"
                            value={statusFilter}
                            onChange={(e) => setStatusFilter(e.target.value as any)}
                            className="w-full bg-slate-50 hover:bg-slate-100 text-slate-800"
                          >
                            <option value="all">Tất cả trạng thái</option>
                            <option value="overdue">Quá hạn</option>
                            <option value="due_today">Hạn hôm nay</option>
                            <option value="due_soon">Sắp đến hạn (≤ {formatAlertConfigLabel(alertConfig)})</option>
                            <option value="in_progress">Đang thực hiện</option>
                            <option value="completed">Đã hoàn thành</option>
                          </CustomSelect>
                        </div>
                      </div>
                    )}
                  </>
                );
              })()}
            </div>

            {/* Reset Filter Button */}
            {(selectedProject !== 'all' || selectedAssignee !== 'all' || statusFilter !== 'all' || searchKeyword) && (
              <button
                type="button"
                onClick={() => {
                  setSelectedProject('all');
                  setSelectedAssignee('all');
                  setStatusFilter('all');
                  setSearchKeyword('');
                }}
                className="px-2.5 py-1.5 text-xs text-rose-600 hover:bg-rose-50 rounded-md font-bold transition-colors flex items-center gap-1 cursor-pointer"
              >
                <span className="material-symbols-outlined text-sm">filter_alt_off</span>
                <span>Đặt lại bộ lọc</span>
              </button>
            )}
          </div>

          {/* Navigation Controls (Month / Week) */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={goToToday}
              className="px-3 py-1.5 text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors cursor-pointer"
            >
              Hôm nay
            </button>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={viewMode === 'week' ? goToPrevWeek : goToPrevMonth}
                className="w-7 h-7 flex items-center justify-center rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors cursor-pointer"
                title={viewMode === 'week' ? 'Tuần trước' : 'Tháng trước'}
              >
                <span className="material-symbols-outlined text-lg">chevron_left</span>
              </button>

              <span className="text-xs sm:text-sm font-black text-slate-800 px-2 min-w-[140px] text-center">
                {viewMode === 'week' ? (
                  `Tuần ${weekDays[0]?.displayDate} - ${weekDays[6]?.displayDate}`
                ) : (
                  `Tháng ${month + 1} / ${year}`
                )}
              </span>

              <button
                type="button"
                onClick={viewMode === 'week' ? goToNextWeek : goToNextMonth}
                className="w-7 h-7 flex items-center justify-center rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors cursor-pointer"
                title={viewMode === 'week' ? 'Tuần sau' : 'Tháng sau'}
              >
                <span className="material-symbols-outlined text-lg">chevron_right</span>
              </button>
            </div>
          </div>
        </div>

        {/* View Mode 1: Lịch Tháng (Month View) */}
        {viewMode === 'month' && (
          <div>
            {/* MOBILE CALENDAR + AGENDA (Calendar Top + Agenda Bottom) */}
            <div className="md:hidden bg-white border-b border-slate-200 select-none">
              {/* Month Nav Bar */}
              <div className="w-full px-3 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={goToPrevMonth}
                    className="p-1 rounded text-slate-600 hover:bg-slate-200 cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-base">chevron_left</span>
                  </button>
                  <span className="font-extrabold text-slate-800">
                    Tháng {padZero(month + 1)} / {year}
                  </span>
                  <button
                    type="button"
                    onClick={goToNextMonth}
                    className="p-1 rounded text-slate-600 hover:bg-slate-200 cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-base">chevron_right</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    goToToday();
                    setSelectedMobileDate(formatDateToYMD(new Date()));
                  }}
                  className="px-2.5 py-1 rounded bg-white border border-slate-200 text-[11px] font-bold text-slate-700 hover:bg-slate-50 cursor-pointer shadow-2xs"
                >
                  Hôm nay
                </button>
              </div>

              {/* 7-col Weekday Header */}
              <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50 text-center font-bold text-[11px] text-slate-600 py-1.5">
                <div>T2</div>
                <div>T3</div>
                <div>T4</div>
                <div>T5</div>
                <div>T6</div>
                <div className="text-blue-600">T7</div>
                <div className="text-rose-600">CN</div>
              </div>

              {/* 7-col Days Grid */}
              <div className="grid grid-cols-7 divide-x divide-y divide-slate-100 bg-white">
                {calendarDays.map((cell) => {
                  const isSelected = selectedMobileDate === cell.dateStr;
                  const hasOverdue = cell.tasks.some(t => !isTaskActuallyDone(t) && t.dueDate && String(t.dueDate).split('T')[0] < formatDateToYMD(new Date()));
                  const hasCompleted = cell.tasks.some(t => isTaskActuallyDone(t));
                  const hasInProgress = cell.tasks.some(t => !isTaskActuallyDone(t));

                  return (
                    <div
                      key={cell.dateStr}
                      onClick={() => setSelectedMobileDate(cell.dateStr)}
                      className={`h-11 py-1 px-0.5 flex flex-col items-center justify-between cursor-pointer transition-colors ${
                        cell.isCurrentMonth ? 'bg-white' : 'bg-slate-50/60'
                      }`}
                    >
                      <span
                        className={`text-xs font-bold w-6 h-6 flex items-center justify-center rounded-md ${
                          isSelected
                            ? 'bg-[#002060] text-white font-extrabold shadow-2xs'
                            : cell.isToday
                            ? 'border border-[#002060] text-[#002060] font-black'
                            : cell.isCurrentMonth
                            ? 'text-slate-800'
                            : 'text-slate-500'
                        }`}
                      >
                        {cell.dayNumber}
                      </span>

                      {/* Indicator Dots */}
                      <div className="flex items-center justify-center gap-0.5 h-2">
                        {cell.tasks.length > 0 ? (
                          <>
                            {hasOverdue && <span className="w-1.5 h-1.5 rounded-full bg-rose-600 shrink-0" />}
                            {hasInProgress && !hasOverdue && <span className="w-1.5 h-1.5 rounded-full bg-[#002060] shrink-0" />}
                            {hasCompleted && <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 shrink-0" />}
                            {cell.tasks.length > 1 && (
                              <span className="text-[11px] font-bold text-slate-500 tabular-nums ml-0.5">
                                ·{cell.tasks.length}
                              </span>
                            )}
                          </>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Bottom Half — Agenda Block */}
              {(() => {
                const selectedCell = calendarDays.find(c => c.dateStr === selectedMobileDate);
                const dayTasks = selectedCell ? selectedCell.tasks : [];
                const formattedSelectedDate = selectedMobileDate ? formatDateVN(selectedMobileDate) : 'Hôm nay';

                return (
                  <div className="bg-white border-t border-slate-200">
                    <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                      <span className="border-l-3 border-[#002060] pl-2 text-xs font-extrabold uppercase text-slate-800">
                        Kế hoạch ngày {formattedSelectedDate} ({dayTasks.length} việc)
                      </span>
                      <button
                        type="button"
                        onClick={() => openAddModal(selectedMobileDate)}
                        className="px-2.5 py-1 rounded bg-[#002060] text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer active:opacity-90 shadow-2xs"
                      >
                        <span className="material-symbols-outlined text-xs">add</span>
                        <span>Thêm ngày này</span>
                      </button>
                    </div>

                    {dayTasks.length === 0 ? (
                      <div className="py-8 px-3 text-center text-xs text-slate-500 font-medium">
                        Không có kế hoạch / công việc nào trong ngày này.
                      </div>
                    ) : (
                      <div className="divide-y divide-slate-200 pb-[calc(7rem+env(safe-area-inset-bottom,0px))]">
                        {dayTasks.map((t) => (
                          <div
                            key={t.id}
                            onClick={() => setSelectedTaskDetail(t)}
                            className="px-3 py-3 relative active:bg-slate-50 transition-colors cursor-pointer"
                          >
                            {/* Left Status Bar */}
                            <div className={`absolute left-0 top-0 bottom-0 w-[3px] ${
                              isTaskActuallyDone(t)
                                ? 'bg-emerald-600'
                                : t.deadlineStatus === 'overdue'
                                ? 'bg-rose-600'
                                : 'bg-[#002060]'
                            }`} />

                            {/* Row 1: Name + Status Badge */}
                            <div className="flex items-start justify-between gap-2 pl-1">
                              <h3 className="text-sm font-bold text-slate-900 leading-snug line-clamp-2 flex-1 min-w-0">
                                {t.name}
                              </h3>
                              <span className={`inline-flex items-center gap-1.5 text-[11px] font-semibold shrink-0 whitespace-nowrap ${
                                isTaskActuallyDone(t)
                                  ? 'text-emerald-700'
                                  : t.deadlineStatus === 'overdue'
                                  ? 'text-rose-700'
                                  : 'text-[#002060]'
                              }`}>
                                <span className={`w-1.5 h-1.5 rounded-full ${
                                  isTaskActuallyDone(t)
                                    ? 'bg-emerald-600'
                                    : t.deadlineStatus === 'overdue'
                                    ? 'bg-rose-600'
                                    : 'bg-[#002060]'
                                }`} />
                                {t.status || (isTaskActuallyDone(t) ? 'Hoàn thành' : 'Đang làm')}
                              </span>
                            </div>

                            {/* Row 2: Project + Time info */}
                            <div className="text-[11px] text-slate-500 font-sans tabular-nums mt-1 pl-1 flex items-center justify-between gap-2 truncate">
                              <span className="font-bold text-[#002060] truncate max-w-[200px]">
                                {t.projectName || t.projectCode || 'Cá nhân'}
                              </span>
                              {t.dueDate && (
                                <span>Hạn: <b>{formatDateVN(t.dueDate)}</b></span>
                              )}
                            </div>

                            {/* Row 3: Progress Bar + % */}
                            <div className="flex items-center justify-between gap-2.5 mt-2 pl-1">
                              <div /* allow-badge-border */ className="flex-1 h-1.5 bg-slate-100 rounded-full overflow-hidden border border-slate-200/60">
                                <div
                                  className="h-full bg-[#002060] rounded-full transition-all"
                                  style={{ width: `${t.progress || 0}%` }}
                                />
                              </div>
                              <span className="text-xs font-extrabold tabular-nums text-slate-800 w-9 text-right shrink-0">
                                {t.progress || 0}%
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>

            {/* Desktop Month View */}
            <div className="hidden md:flex bg-white rounded border border-slate-200 shadow-xs overflow-hidden flex-col">
              {/* Weekday Header */}
              <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50 text-center font-bold text-xs text-slate-600 py-2.5 select-none">
                <div className="text-slate-700">Thứ 2</div>
                <div className="text-slate-700">Thứ 3</div>
                <div className="text-slate-700">Thứ 4</div>
                <div className="text-slate-700">Thứ 5</div>
                <div className="text-slate-700">Thứ 6</div>
                <div className="text-blue-600">Thứ 7</div>
                <div className="text-rose-600">Chủ nhật</div>
              </div>

              {/* Days Grid */}
              <div className="grid grid-cols-7 auto-rows-fr divide-x divide-y divide-slate-100 min-h-[600px]">
                {calendarDays.map((cell) => {
                  return (
                    <div
                      key={cell.dateStr}
                      onClick={() => openAddModal(cell.dateStr)}
                      className={`min-h-[110px] p-1.5 sm:p-2 transition-all flex flex-col group relative cursor-pointer ${
                        cell.isToday
                          ? 'bg-blue-50/40 ring-1 ring-inset ring-primary/40'
                          : cell.isCurrentMonth
                          ? 'bg-white hover:bg-slate-50/80'
                          : 'bg-slate-50/50 text-slate-500'
                      }`}
                    >
                      {/* Date Number & Top Bar */}
                      <div className="flex items-center justify-between mb-1.5">
                        <span
                          className={`text-xs font-black rounded w-6 h-6 flex items-center justify-center ${
                            cell.isToday
                              ? 'bg-primary text-white shadow-2xs'
                              : cell.isCurrentMonth
                              ? 'text-slate-700'
                              : 'text-slate-500'
                          }`}
                        >
                          {cell.dayNumber}
                        </span>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openAddModal(cell.dateStr);
                          }}
                          className="opacity-100 md:opacity-0 md:group-hover:opacity-100 transition-opacity w-5 h-5 rounded bg-blue-100 hover:bg-primary text-primary hover:text-white flex items-center justify-center text-xs"
                          title="Thêm kế hoạch / công việc cho ngày này"
                        >
                          <span className="material-symbols-outlined text-[14px]">add</span>
                        </button>
                      </div>

                      <div className="flex-1 space-y-1 overflow-hidden">
                        {cell.tasks.slice(0, 3).map((task) => renderTaskChip(task))}

                        {cell.tasks.length > 3 && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setDayDetailModalDate(cell.dateStr);
                            }}
                            className="w-full text-center py-0.5 text-[11px] font-bold text-primary hover:underline bg-blue-50/60 rounded cursor-pointer"
                          >
                            + {cell.tasks.length - 3} việc khác
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* View Mode 2: Lịch Tuần (Week View) */}
        {viewMode === 'week' && (
          <div>
            {/* Mobile Week View */}
            <div className="md:hidden bg-white border-b border-slate-200 select-none">
              {/* Week Navigation Bar */}
              <div className="w-full px-3 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={goToPrevWeek}
                    className="p-1 rounded text-slate-600 hover:bg-slate-200 cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-base">chevron_left</span>
                  </button>
                  <span className="font-extrabold text-slate-800">
                    Tuần {weekDays[0]?.displayDate} – {weekDays[6]?.displayDate}
                  </span>
                  <button
                    type="button"
                    onClick={goToNextWeek}
                    className="p-1 rounded text-slate-600 hover:bg-slate-200 cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-base">chevron_right</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    goToToday();
                    setSelectedMobileDate(formatDateToYMD(new Date()));
                  }}
                  className="px-2.5 py-1 rounded bg-white border border-slate-200 text-[11px] font-bold text-[#002060] hover:bg-slate-50 cursor-pointer shadow-2xs"
                >
                  Hôm nay
                </button>
              </div>

              {/* 7-Day Quick Selection Bar */}
              <div className="grid grid-cols-7 border-b border-slate-200 bg-white">
                {weekDays.map((col) => {
                  const isSelected = selectedMobileDate === col.dateStr;
                  const hasOverdue = col.tasks.some(t => !isTaskActuallyDone(t) && t.dueDate && String(t.dueDate).split('T')[0] < formatDateToYMD(new Date()));
                  const hasCompleted = col.tasks.some(t => isTaskActuallyDone(t));
                  const hasInProgress = col.tasks.some(t => !isTaskActuallyDone(t));

                  return (
                    <div
                      key={col.dateStr}
                      onClick={() => setSelectedMobileDate(col.dateStr)}
                      className={`h-11 py-1 px-0.5 flex flex-col items-center justify-between cursor-pointer transition-colors border-r border-slate-100 last:border-r-0 ${
                        col.isToday ? 'bg-blue-50/30' : 'bg-white'
                      }`}
                    >
                      <span className="text-[11px] font-semibold text-slate-500">{col.dayName}</span>
                      <span
                        className={`text-xs font-bold w-6 h-6 flex items-center justify-center rounded-md ${
                          isSelected
                            ? 'bg-[#002060] text-white font-extrabold shadow-2xs'
                            : col.isToday
                            ? 'border border-[#002060] text-[#002060] font-black'
                            : 'text-slate-800'
                        }`}
                      >
                        {col.displayDate.split('/')[0]}
                      </span>

                      {/* Dots */}
                      <div className="flex items-center justify-center gap-0.5 h-1.5">
                        {col.tasks.length > 0 && (
                          <>
                            {hasOverdue && <span className="w-1.5 h-1.5 rounded-full bg-rose-600 shrink-0" />}
                            {hasInProgress && !hasOverdue && <span className="w-1.5 h-1.5 rounded-full bg-[#002060] shrink-0" />}
                            {hasCompleted && <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 shrink-0" />}
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* 7-Day Compact Full-Width List */}
              <div className="w-full bg-white divide-y divide-slate-200 pb-[calc(7rem+env(safe-area-inset-bottom,0px))]">
                {weekDays.map((col) => {
                  const hasTasks = col.tasks.length > 0;

                  return (
                    <div key={col.dateStr} className="w-full">
                      {/* Compact Header for Day */}
                      <div className={`h-10 px-3 flex items-center justify-between border-b border-slate-100 ${
                        col.isToday ? 'bg-blue-50/50' : 'bg-slate-50/70'
                      }`}>
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-xs font-extrabold text-slate-900">
                            {col.dayName}, {col.displayDate}
                          </span>
                          {col.isToday && (
                            <span className="px-1.5 py-0.5 rounded-sm bg-[#002060] text-white text-[11px] font-bold shrink-0">
                              Hôm nay
                            </span>
                          )}
                          <span className={`text-[11px] ${hasTasks ? 'font-bold text-[#002060]' : 'text-slate-500 font-normal'}`}>
                            {hasTasks ? `(${col.tasks.length} việc)` : '• Chưa có lịch'}
                          </span>
                        </div>

                        <button
                          type="button"
                          onClick={() => openAddModal(col.dateStr)}
                          className="w-7 h-7 rounded-md border border-slate-200 bg-white text-[#002060] hover:bg-slate-50 flex items-center justify-center shrink-0 cursor-pointer shadow-2xs"
                          title="Thêm việc ngày này"
                        >
                          <span className="material-symbols-outlined text-base">add</span>
                        </button>
                      </div>

                      {/* Tasks List in Day (Only rendered if > 0) */}
                      {hasTasks && (
                        <div className="divide-y divide-slate-100">
                          {col.tasks.map((task) => (
                            <div
                              key={task.id}
                              onClick={() => setSelectedTaskDetail(task)}
                              className="w-full px-3 py-2.5 flex items-start justify-between gap-2 active:bg-slate-50 transition-colors cursor-pointer"
                            >
                              <div className="min-w-0 flex-1 pr-2">
                                <div className="flex items-center gap-2 mb-0.5">
                                  <span className="text-[11px] font-bold text-[#002060] truncate max-w-[180px]">
                                    {task.projectName || task.projectCode || 'Cá nhân'}
                                  </span>
                                  {getPriorityBadge(task.priority)}
                                </div>

                                <div className={`text-[13px] font-bold text-slate-900 leading-snug line-clamp-2 ${
                                  task.isDone ? 'line-through text-slate-500' : ''
                                }`}>
                                  {task.name}
                                </div>

                                <div className="text-[11px] text-slate-500 font-sans tabular-nums mt-1 flex items-center gap-2">
                                  <span className="truncate">
                                    {formatAssigneeDisplayName(task.assignedEngineerName, 'Chưa giao')}
                                  </span>
                                  <span>•</span>
                                  <span className={task.isDone ? 'text-emerald-700 font-bold' : 'text-[#002060] font-semibold'}>
                                    {task.status || (task.isDone ? 'Hoàn thành' : 'Đang làm')}
                                  </span>
                                </div>
                              </div>

                              <button
                                type="button"
                                onClick={(e) => handleToggleTaskDone(task, e)}
                                className={`w-8 h-8 flex items-center justify-center rounded-lg shrink-0 transition-colors ${
                                  task.isDone
                                    ? 'text-emerald-600 bg-emerald-50 hover:bg-emerald-100'
                                    : 'text-slate-500 hover:text-emerald-600 hover:bg-slate-100'
                                }`}
                                title={task.isDone ? 'Đánh dấu chưa xong' : 'Đánh dấu hoàn thành'}
                              >
                                <span className="material-symbols-outlined text-xl">
                                  {task.isDone ? 'check_circle' : 'radio_button_unchecked'}
                                </span>
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Desktop Week View Grid */}
            <div className="hidden md:block bg-white rounded border border-slate-200 shadow-xs overflow-hidden">
              <div className="grid grid-cols-1 md:grid-cols-7 divide-y md:divide-y-0 md:divide-x divide-slate-200">
                {weekDays.map((col) => (
                  <div
                    key={col.dateStr}
                    className={`flex flex-col min-h-[500px] ${
                      col.isToday ? 'bg-blue-50/30' : 'bg-white'
                    }`}
                  >
                    <div
                      className={`p-3 border-b border-slate-200 text-center ${
                        col.isToday ? 'bg-primary text-white' : 'bg-slate-50 text-slate-800'
                      }`}
                    >
                      <div className="text-xs font-bold uppercase tracking-wider">{col.dayName}</div>
                      <div className={`text-base font-black ${col.isToday ? 'text-white' : 'text-slate-900'}`}>
                        {col.displayDate}
                      </div>
                      {col.isToday && (
                        <span className="inline-block px-2 py-0.5 mt-1 text-[11px] font-bold rounded bg-white/20 text-white">
                          Hôm nay
                        </span>
                      )}
                    </div>

                    <div className="flex-1 p-2 space-y-2 overflow-y-auto max-h-[700px]">
                      {col.tasks.length === 0 ? (
                        <div className="text-center py-8 text-slate-500 text-xs italic">
                          Chưa có lịch
                        </div>
                      ) : (
                        col.tasks.map((task) => (
                          <div /* allow-badge-border */
                            key={task.id}
                              onClick={() => setSelectedTaskDetail(task)}
                              className={`p-2.5 rounded-md border transition-all shadow-2xs hover:shadow-xs cursor-pointer ${
                                task.isDone
                                  ? 'bg-slate-50 border-slate-200 opacity-70'
                                  : task.deadlineStatus === 'overdue'
                                  ? 'bg-rose-50 border-rose-300'
                                  : task.deadlineStatus === 'due_today'
                                  ? 'bg-amber-50 border-amber-300'
                                  : 'bg-white border-slate-200 hover:border-primary/50'
                              }`}
                            >
                            <div className="flex items-start justify-between gap-1 mb-1">
                              <span className="text-[11px] font-bold text-slate-500 truncate max-w-[110px]">
                                {task.projectName || task.projectCode}
                              </span>
                              {getPriorityBadge(task.priority)}
                            </div>

                            <div
                              className={`text-xs font-bold text-slate-800 leading-tight ${
                                task.isDone ? 'line-through text-slate-500' : ''
                              }`}
                            >
                              {task.name}
                            </div>

                            <div className="mt-2 pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
                              <span className="truncate flex items-center gap-1">
                                <span className="material-symbols-outlined text-[13px] text-slate-500">person</span>
                                {formatAssigneeDisplayName(task.assignedEngineerName, 'Chưa giao')}
                              </span>
                              <button
                                type="button"
                                onClick={(e) => handleToggleTaskDone(task, e)}
                                className={`p-1 rounded transition-colors ${
                                  task.isDone
                                    ? 'text-emerald-600 hover:bg-emerald-100'
                                    : 'text-slate-500 hover:text-emerald-600 hover:bg-slate-100'
                                }`}
                                title={task.isDone ? 'Đánh dấu chưa xong' : 'Đánh dấu hoàn thành'}
                              >
                                <span className="material-symbols-outlined text-base">
                                  {task.isDone ? 'check_circle' : 'radio_button_unchecked'}
                                </span>
                              </button>
                            </div>
                          </div>
                        ))
                      )}
                    </div>

                    <div className="p-2 border-t border-slate-100 bg-slate-50/50">
                      <button
                        type="button"
                        onClick={() => openAddModal(col.dateStr)}
                        className="w-full py-1.5 px-2 rounded text-[11px] font-bold text-slate-600 hover:text-primary hover:bg-blue-50 border border-dashed border-slate-200 transition-colors flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <span className="material-symbols-outlined text-sm">add</span>
                        <span>Thêm việc</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* View Mode 3: Lộ trình / Danh sách Kế hoạch (Agenda View) */}
        {viewMode === 'agenda' && (
          <div>
            {/* Mobile Agenda / Roadmap List */}
            <div className="md:hidden w-full bg-white divide-y divide-slate-200 pb-[calc(7rem+env(safe-area-inset-bottom,0px))]">
              {agendaGroups.length === 0 ? (
                <div className="bg-white p-8 text-center border-b border-slate-200">
                  <span className="material-symbols-outlined text-4xl text-slate-300">event_busy</span>
                  <p className="text-sm font-bold text-slate-600 mt-2">Không tìm thấy công việc nào phù hợp</p>
                  <p className="text-xs text-slate-500 mt-1">Thử thay đổi bộ lọc hoặc thêm kế hoạch mới</p>
                  <button
                    type="button"
                    onClick={() => openAddModal()}
                    className="mt-3 px-3 py-1.5 bg-[#002060] text-white text-xs font-bold rounded-md cursor-pointer"
                  >
                    + Lên kế hoạch ngay
                  </button>
                </div>
              ) : (
                agendaGroups.map((group) => (
                  <div key={group.key} className="w-full">
                    {/* Group Header */}
                    <div className="w-full px-3 py-2 bg-slate-50 border-y border-slate-200 flex items-center justify-between select-none">
                      <div className="flex items-center gap-2">
                        <span className={`material-symbols-outlined text-base ${
                          group.key === 'overdue' ? 'text-rose-600' : group.key === 'today' ? 'text-amber-600' : 'text-slate-500'
                        }`}>{group.icon}</span>
                        <span className="text-xs font-extrabold text-slate-800 uppercase tracking-tight">{group.label}</span>
                      </div>
                      <span className="text-[11px] font-bold text-slate-500 shrink-0">
                        {group.items.length} việc
                      </span>
                    </div>

                    {/* Group Items */}
                    <div className="divide-y divide-slate-100">
                      {group.items.map((task) => {
                        return (
                          <div
                            key={task.id}
                            onClick={() => setSelectedTaskDetail(task)}
                            className="w-full px-3 py-2.5 active:bg-slate-50 transition-colors cursor-pointer"
                          >
                            {/* Row 1: Checkbox + Project Tag + Badges + Arrow */}
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2 min-w-0 flex-1 flex-wrap">
                                <button
                                  type="button"
                                  onClick={(e) => handleToggleTaskDone(task, e)}
                                  className={`p-0.5 rounded transition-colors shrink-0 ${
                                    task.isDone
                                      ? 'text-emerald-600 hover:bg-emerald-100'
                                      : 'text-slate-500 hover:text-emerald-600 hover:bg-slate-100'
                                  }`}
                                  title={task.isDone ? 'Đánh dấu chưa xong' : 'Đánh dấu hoàn thành'}
                                >
                                  <span className="material-symbols-outlined text-[20px]">
                                    {task.isDone ? 'check_circle' : 'radio_button_unchecked'}
                                  </span>
                                </button>

                                <span className="text-xs font-bold text-[#002060] truncate max-w-[180px]">
                                  {task.projectName || task.projectCode || 'Cá nhân'}
                                </span>

                                {getPriorityBadge(task.priority)}
                                {renderAgendaDeadlineMeta(task)}
                              </div>

                              <span className="material-symbols-outlined text-slate-500 text-[18px] shrink-0">
                                chevron_right
                              </span>
                            </div>

                            {/* Row 2: Task Name (Full Width Left Aligned) */}
                            <div className={`text-sm font-bold text-slate-900 leading-snug line-clamp-2 mt-1 pr-6 ${
                              task.isDone ? 'line-through text-slate-500' : ''
                            }`}>
                              {task.name}
                            </div>

                            {/* Row 3: Assignee & Due Date (Left Aligned 1 Row) */}
                            <div className="flex items-center flex-wrap gap-x-3 gap-y-1 mt-1.5 text-[11px] text-slate-500">
                              <span className="inline-flex items-center gap-1">
                                <span className="material-symbols-outlined text-[13px] text-slate-500">person</span>
                                {formatAssigneeDisplayName(task.assignedEngineerName, 'Chưa giao')}
                              </span>
                              <span className="inline-flex items-center gap-1">
                                <span className="material-symbols-outlined text-[13px] text-slate-500">calendar_today</span>
                                Hạn: {task.dueDate ? formatDateVN(task.dueDate) : '—'}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Desktop Agenda View */}
            <div className="hidden md:block space-y-1.5">
              {agendaGroups.length === 0 ? (
                <div className="bg-white rounded p-8 text-center border border-slate-200 shadow-xs">
                  <span className="material-symbols-outlined text-4xl text-slate-300">event_busy</span>
                  <p className="text-sm font-bold text-slate-600 mt-2">Không tìm thấy công việc nào phù hợp</p>
                  <p className="text-xs text-slate-500 mt-1">Thử thay đổi bộ lọc hoặc thêm kế hoạch mới</p>
                  <button
                    type="button"
                    onClick={() => openAddModal()}
                    className="mt-3 px-3 py-1.5 bg-primary text-white text-xs font-bold rounded-md shadow-xs cursor-pointer"
                  >
                    + Lên kế hoạch ngay
                  </button>
                </div>
              ) : (
                agendaGroups.map((group) => (
                  <div
                    key={group.key}
                    className="bg-white rounded-md border border-slate-200 overflow-hidden"
                  >
                    <div
                      className="px-3 py-2 flex items-center justify-between border-b border-slate-200 bg-slate-50 text-slate-800"
                    >
                      <div className="flex items-center gap-2">
                        <span className={`material-symbols-outlined text-base ${
                          group.key === 'overdue' ? 'text-rose-600' : group.key === 'today' ? 'text-amber-600' : 'text-slate-500'
                        }`}>{group.icon}</span>
                        <span className="text-xs font-bold tracking-tight text-slate-800">{group.label}</span>
                      </div>
                      <span className="text-[11px] font-bold text-slate-500 shrink-0">
                        {group.items.length} việc
                      </span>
                    </div>

                    <div className="divide-y divide-slate-100">
                      {group.items.map((task) => {
                        return (
                          <div
                            key={task.id}
                            onClick={() => setSelectedTaskDetail(task)}
                            className="p-2 sm:p-2.5 hover:bg-slate-50/80 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-2 cursor-pointer"
                          >
                            <div className="flex items-start gap-3 flex-1 min-w-0">
                              <button
                                type="button"
                                onClick={(e) => handleToggleTaskDone(task, e)}
                                className={`mt-0.5 p-1 rounded transition-colors shrink-0 ${
                                  task.isDone
                                    ? 'text-emerald-600 hover:bg-emerald-100'
                                    : 'text-slate-500 hover:text-emerald-600 hover:bg-slate-100'
                                }`}
                                title={task.isDone ? 'Đánh dấu chưa xong' : 'Đánh dấu hoàn thành'}
                              >
                                <span className="material-symbols-outlined text-2xl">
                                  {task.isDone ? 'check_circle' : 'radio_button_unchecked'}
                                </span>
                              </button>

                              <div className="flex-1 min-w-0">
                                <div className="flex flex-wrap items-center gap-2 mb-1">
                                  <span className="text-xs font-bold text-[#002060] truncate max-w-[180px]">
                                    {task.projectName || task.projectCode}
                                  </span>
                                  {getPriorityBadge(task.priority)}
                                  {renderAgendaDeadlineMeta(task)}
                                </div>

                                <div
                                  className={`text-sm font-bold text-slate-800 leading-snug ${
                                    task.isDone ? 'line-through text-slate-500' : ''
                                  }`}
                                >
                                  {task.name}
                                </div>

                                {cleanNotes(task.notes) && (
                                  <p className="text-xs text-slate-500 mt-1 line-clamp-2 italic">
                                    {cleanNotes(task.notes)}
                                  </p>
                                )}
                              </div>
                            </div>

                            <div className="flex items-center gap-4 text-xs text-slate-500 shrink-0 self-end sm:self-center">
                              <div className="text-right max-w-[240px]">
                                <div className="font-bold text-slate-700 flex items-center gap-1 justify-end">
                                  <span className="material-symbols-outlined text-sm text-slate-500 shrink-0">person</span>
                                  <span className="truncate">{formatAssigneeDisplayName(task.assignedEngineerName, 'Chưa phân công')}</span>
                                </div>
                                <div className="text-[11px] text-slate-500 flex items-center gap-1 justify-end mt-0.5">
                                  <span className="material-symbols-outlined text-xs">calendar_today</span>
                                  <span>Hạn: {formatDateVN(task.dueYMD)}</span>
                                </div>
                              </div>

                              <span className="material-symbols-outlined text-slate-500">chevron_right</span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>

      {/* Modal: + Lên kế hoạch mới / Chỉnh sửa kế hoạch */}
      <Modal
        isOpen={isAddModalOpen}
        onClose={() => {
          setIsAddModalOpen(false);
          setEditingPlanTask(null);
        }}
        title={editingPlanTask ? 'Chỉnh sửa kế hoạch' : 'Lên kế hoạch & Tạo công việc mới'}
        icon={editingPlanTask ? 'edit_note' : 'add_task'}
        size="lg"
        zIndexClass="z-[10050]"
      >
        <form onSubmit={handleCreatePlan} className="space-y-4 py-2">
          {/* Tên công việc */}
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Tên kế hoạch / công việc <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              required
              autoFocus
              disabled={Boolean(editingPlanTask && !isSelfCreatedPlan(editingPlanTask))}
              placeholder="VD: Kiểm tra bản vẽ thi công trạm 110kV..."
              value={formName}
              onChange={(e) => setFormName(e.target.value)}
              className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-primary font-medium disabled:bg-slate-100 disabled:text-slate-500"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Thuộc Dự án */}
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Dự án / Phân loại <span className="text-rose-500">*</span>
              </label>
              <CustomSelect
                value={formProjectCode}
                disabled={Boolean(editingPlanTask && !isSelfCreatedPlan(editingPlanTask))}
                onChange={(e) => setFormProjectCode(e.target.value)}
                searchable={true}
                placeholder="-- Chọn dự án --"
                className="w-full h-[36px] text-sm border border-slate-300 rounded-md bg-white font-medium"
              >
                <option value="KE_HOACH_CONG_TY">Kế hoạch chung công ty</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.code}>
                    {p.code} - {p.name}
                  </option>
                ))}
              </CustomSelect>
            </div>

            {/* Người thực hiện */}
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Người chịu trách nhiệm <span className="text-rose-500">*</span>
              </label>
              <CustomSelect
                value={formAssigneeId}
                onChange={(e) => setFormAssigneeId(e.target.value)}
                searchable={true}
                placeholder="-- Chọn người chịu trách nhiệm --"
                className="w-full h-[36px] text-sm border border-slate-300 rounded-md bg-white font-medium"
              >
                {engineers.map((eng) => (
                  <option key={eng.id} value={eng.id}>
                    {eng.name} ({eng.title || eng.role || 'Kỹ sư'})
                  </option>
                ))}
              </CustomSelect>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {/* Ngày bắt đầu */}
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Ngày bắt đầu
              </label>
              <input
                type="date"
                value={formStartDate}
                onChange={(e) => setFormStartDate(e.target.value)}
                className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-primary bg-white font-medium cursor-pointer"
              />
            </div>

            {/* Hạn hoàn thành */}
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Hạn hoàn thành (Deadline) <span className="text-rose-500">*</span>
              </label>
              <input
                type="date"
                required
                value={formDueDate}
                onChange={(e) => setFormDueDate(e.target.value)}
                className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-primary bg-white font-medium cursor-pointer"
              />
            </div>

            {/* Mức độ ưu tiên */}
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Mức độ ưu tiên
              </label>
              <CustomSelect
                value={formPriority}
                onChange={(e) => setFormPriority(e.target.value as TaskPriority)}
                className="w-full h-9 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-800"
              >
                <option value="High">Ưu tiên cao</option>
                <option value="Medium">Bình thường</option>
                <option value="Low">Thấp</option>
              </CustomSelect>
            </div>
          </div>

          {/* Ghi chú */}
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Ghi chú / Kế hoạch chi tiết
            </label>
            <textarea
              rows={3}
              placeholder="Nhập nội dung cần chuẩn bị hoặc lưu ý cho những ngày tới..."
              value={formNotes}
              onChange={(e) => setFormNotes(e.target.value)}
              className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-primary font-medium resize-none"
            />
          </div>

          {/* Buttons */}
          {(() => {
            const planVal = getMissingFields([
              { label: 'Tên công việc', valid: isNonEmptyString(formName) },
              { label: 'Dự án', valid: isNonEmptyString(formProjectCode) },
              { label: 'Ngày bắt đầu', valid: isNonEmptyString(formStartDate) },
              { label: 'Hạn chót', valid: isNonEmptyString(formDueDate) },
            ]);
            return (
              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                {!planVal.canSubmit && (
                  <span className="text-[11px] text-[#DC2626] mr-auto">{planVal.summaryText}</span>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setIsAddModalOpen(false);
                    setEditingPlanTask(null);
                  }}
                  className="px-4 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-md transition-colors cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting || !planVal.canSubmit}
                  className="px-5 py-1.5 text-xs font-bold text-white bg-primary hover:bg-blue-700 rounded-md transition-colors shadow-sm disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  {isSubmitting ? 'Đang lưu...' : (editingPlanTask ? 'Lưu thay đổi' : 'Lưu kế hoạch')}
                </button>
              </div>
            );
          })()}
        </form>
      </Modal>

      {/* Modal: Day Detail (when clicked +X more tasks in Month View) */}
      {dayDetailModalDate && (
        <Modal
          isOpen={Boolean(dayDetailModalDate)}
          onClose={() => setDayDetailModalDate(null)}
          title={`Công việc ngày ${formatDateVN(dayDetailModalDate)}`}
          icon="calendar_today"
          size="md"
        >
          <div className="space-y-2 py-2">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <span className="text-xs text-slate-500 font-medium">
                Tổng cộng:{' '}
                {
                  filteredTasks.filter(
                    (t) => t.dueYMD === dayDetailModalDate || t.startYMD === dayDetailModalDate
                  ).length
                }{' '}
                công việc
              </span>
              <button
                type="button"
                onClick={() => {
                  const target = dayDetailModalDate;
                  setDayDetailModalDate(null);
                  openAddModal(target);
                }}
                className="px-2.5 py-1 text-xs font-bold text-primary hover:bg-blue-50 rounded-md flex items-center gap-1 cursor-pointer"
              >
                <span className="material-symbols-outlined text-sm">add</span>
                <span>Thêm việc ngày này</span>
              </button>
            </div>

            <div className="space-y-3 max-h-[440px] overflow-y-auto pr-1 custom-scrollbar">
              {(() => {
                const dayTasks = filteredTasks.filter(
                  (t) => t.dueYMD === dayDetailModalDate || t.startYMD === dayDetailModalDate
                );
                const grouped = dayTasks.reduce((acc, task) => {
                  const projKey = task.projectName || task.projectCode || 'Kế hoạch chung';
                  if (!acc[projKey]) acc[projKey] = [];
                  acc[projKey].push(task);
                  return acc;
                }, {} as Record<string, typeof dayTasks>);

                return Object.entries(grouped).map(([projName, projTasks]) => (
                  <div key={projName} className="border border-slate-200 rounded overflow-hidden bg-white">
                    <div className="px-3 py-1.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-[#002060] truncate">{projName}</span>
                      <span className="text-[11px] font-bold text-slate-500 shrink-0">
                        {projTasks.length} việc
                      </span>
                    </div>
                    <div className="divide-y divide-slate-100">
                      {projTasks.map((task) => {
                        const assigneeText = formatAssigneeDisplayName(task.assignedEngineerName, 'Chưa giao');
                        return (
                          <div
                            key={task.id}
                            onClick={() => {
                              setDayDetailModalDate(null);
                              setSelectedTaskDetail(task);
                            }}
                            className="px-3 py-2 hover:bg-slate-50 transition-colors flex items-center justify-between gap-3 cursor-pointer"
                          >
                            <div className="flex-1 min-w-0">
                              <div className="text-xs font-bold text-slate-800 truncate">{task.name}</div>
                              <div className="text-[11px] text-slate-500 flex items-center gap-2 mt-0.5 flex-wrap">
                                <span className="truncate max-w-[320px]">{assigneeText}</span>
                                {task.dueDate && (
                                  <>
                                    <span className="text-slate-300">•</span>
                                    <span className="text-slate-600 font-medium shrink-0">Hạn: {formatDateVN(task.dueDate)}</span>
                                  </>
                                )}
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <span className={`px-2 py-0.5 rounded text-[11px] font-bold ${task.isDone ? 'bg-emerald-50 text-emerald-700' : 'bg-blue-50 text-blue-700'}`}>
                                {task.isDone ? 'Hoàn thành' : (task.status || 'Đang làm')}
                              </span>
                              {getPriorityBadge(task.priority)}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ));
              })()}
            </div>
          </div>
        </Modal>
      )}

      {/* Modal: Task Detail & Quick Reschedule / Complete */}
      {selectedTaskDetail && (
        <Modal
          isOpen={Boolean(selectedTaskDetail)}
          onClose={() => setSelectedTaskDetail(null)}
          title="Chi tiết kế hoạch công việc"
          icon="event_note"
          size="lg"
        >
          <div className="space-y-4 py-2">
            {/* Header info */}
            <div className="bg-slate-50 p-3 rounded border border-slate-200">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                <span className="text-xs font-bold px-2 py-0.5 rounded bg-blue-100 text-primary">
                  {selectedTaskDetail.projectName || selectedTaskDetail.projectCode}
                </span>
                <div className="flex items-center gap-2">
                  {getPriorityBadge(selectedTaskDetail.priority)}
                  <span
                    className={`text-xs font-bold px-2 py-0.5 rounded ${
                      selectedTaskDetail.isDone
                        ? 'bg-emerald-100 text-emerald-700'
                        : selectedTaskDetail.status === 'Đang làm'
                        ? 'bg-blue-100 text-blue-700'
                        : 'bg-amber-100 text-amber-700'
                    }`}
                  >
                    {selectedTaskDetail.isDone ? 'Đã hoàn thành' : (selectedTaskDetail.status || 'Đang triển khai')}
                  </span>
                </div>
              </div>

              <h2 className="text-base font-black text-slate-800 leading-snug">
                {selectedTaskDetail.name}
              </h2>
            </div>

            {/* Date and Assignee info */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="p-2.5 bg-white border border-slate-200 rounded-md">
                <div className="text-slate-500 font-bold mb-1">Người phụ trách</div>
                <div className="font-bold text-slate-800 flex items-center gap-1.5">
                  <span className="material-symbols-outlined text-base text-primary">person</span>
                  <span>{formatAssigneeDisplayName(selectedTaskDetail.assignedEngineerName, 'Chưa phân công')}</span>
                </div>
              </div>

              <div className="p-2.5 bg-white border border-slate-200 rounded-md">
                <div className="text-slate-500 font-bold mb-1">Người giao / Lên lịch</div>
                <div className="font-bold text-slate-800 flex items-center gap-1.5">
                  <span className="material-symbols-outlined text-base text-slate-500">assignment_ind</span>
                  <span>{selectedTaskDetail.assignerName || 'Hệ thống'}</span>
                </div>
              </div>

              <div className="p-2.5 bg-white border border-slate-200 rounded-md">
                <div className="text-slate-500 font-bold mb-1">Ngày bắt đầu</div>
                <div className="font-bold text-slate-800 flex items-center gap-1.5">
                  <span className="material-symbols-outlined text-base text-slate-500">play_arrow</span>
                  <span>{formatDateVN(selectedTaskDetail.startDate)}</span>
                </div>
              </div>

              <div className="p-2.5 bg-white border border-slate-200 rounded-md">
                <div className="text-slate-500 font-bold mb-1">Hạn hoàn thành (Deadline)</div>
                <div className="font-bold text-slate-800 flex items-center gap-1.5">
                  <span className="material-symbols-outlined text-base text-rose-500">event</span>
                  <span>{formatDateVN(selectedTaskDetail.dueDate)}</span>
                </div>
              </div>
            </div>

            {/* Notes */}
            {cleanNotes(selectedTaskDetail.notes) && (
              <div className="p-2.5 bg-white border border-slate-200 rounded-md">
                <div className="text-xs font-bold text-slate-500 mb-1">Ghi chú / Nội dung</div>
                <div className="text-xs text-slate-700 whitespace-pre-line">
                  {cleanNotes(selectedTaskDetail.notes)}
                </div>
              </div>
            )}

            {/* Action Buttons */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => {
                  setSelectedTaskDetail(null);
                  if (selectedTaskDetail.projectCode && selectedTaskDetail.projectCode !== 'KE_HOACH_CONG_TY') {
                    const matchedProj = projects.find((p) => p.code === selectedTaskDetail.projectCode);
                    if (matchedProj) {
                      navigate(`/projects/${matchedProj.id}/tasks`);
                      return;
                    }
                  }
                  navigate('/task-assignment');
                }}
                className="px-3 py-1.5 text-xs font-bold text-primary hover:bg-blue-50 rounded-md transition-colors flex items-center gap-1 cursor-pointer"
              >
                <span className="material-symbols-outlined text-base">open_in_new</span>
                <span>Xem tại trang công việc</span>
              </button>

              <div className="flex flex-wrap items-center gap-2">
                {canDeletePlanTask(selectedTaskDetail) && (
                  <button
                    type="button"
                    onClick={() => setPlanTaskToDelete(selectedTaskDetail)}
                    // allow-badge-border
                    className="px-3 py-1.5 text-xs font-bold rounded-md bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 transition-colors flex items-center gap-1 cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-base">delete</span>
                    <span>Xóa</span>
                  </button>
                )}
                {canEditPlanTask(selectedTaskDetail) && (
                  <button
                    type="button"
                    onClick={() => openEditPlanModal(selectedTaskDetail)}
                    // allow-badge-border
                    className="px-3 py-1.5 text-xs font-bold rounded-md bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 transition-colors flex items-center gap-1 cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-base">edit</span>
                    <span>Sửa</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleToggleTaskDone(selectedTaskDetail)}
                  className={`px-3.5 py-1.5 text-xs font-bold rounded-md transition-colors flex items-center gap-1.5 cursor-pointer ${
                    selectedTaskDetail.isDone
                      ? 'bg-slate-200 hover:bg-slate-300 text-slate-700'
                      : 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs'
                  }`}
                >
                  <span className="material-symbols-outlined text-base">
                    {selectedTaskDetail.isDone ? 'replay' : 'task_alt'}
                  </span>
                  <span>
                    {selectedTaskDetail.isDone ? 'Đánh dấu chưa xong' : 'Xác nhận hoàn thành'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </Modal>
      )}

      {/* Modal xác nhận xóa kế hoạch tự tạo */}
      <ConfirmModal
        isOpen={Boolean(planTaskToDelete)}
        onClose={() => setPlanTaskToDelete(null)}
        onConfirm={handleConfirmDeletePlanTask}
        title="Xác nhận xóa kế hoạch"
        message={`Bạn có chắc chắn muốn xóa kế hoạch "${planTaskToDelete?.name || ''}"? Hành động này không thể hoàn tác.`}
        confirmText="Xóa kế hoạch"
        isDestructive={true}
        zIndexClass="z-[10060]"
      />

      {/* MOBILE WORK PLAN FILTER BOTTOM SHEET */}
      {isWorkPlanFilterSheetOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex flex-col justify-end">
          <div
            className="absolute inset-0 bg-slate-900/40"
            onClick={() => setIsWorkPlanFilterSheetOpen(false)}
          />
          <div className="relative bg-white rounded-t-2xl p-4 space-y-4 shadow-2xl z-10 border-t border-slate-200 max-h-[85vh] overflow-y-auto pb-[calc(2.5rem+env(safe-area-inset-bottom,0px))]">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <div className="flex items-center gap-1.5 font-bold text-sm text-slate-900">
                <span className="material-symbols-outlined text-primary text-base">tune</span>
                <span>Bộ lọc Kế hoạch công việc</span>
              </div>
              <button
                type="button"
                onClick={() => setIsWorkPlanFilterSheetOpen(false)}
                className="p-1 text-slate-500 hover:text-slate-600"
              >
                <span className="material-symbols-outlined text-lg">close</span>
              </button>
            </div>

            {/* Filter 1: Chọn Dự án */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-500 uppercase tracking-wider block">Dự án</label>
              <CustomSelect
                variant="toolbar"
                value={selectedProject}
                onChange={(e) => setSelectedProject(e.target.value)}
                searchable={true}
                className="w-full h-9 text-xs font-bold bg-slate-50 hover:bg-slate-100 text-slate-800 cursor-pointer"
              >
                <option value="all">Tất cả dự án ({projects.length})</option>
                <option value="KE_HOACH_CONG_TY">Kế hoạch chung công ty</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.code}>[{p.code}] {p.name}</option>
                ))}
              </CustomSelect>
            </div>

            {/* Filter 2: Chọn Người phụ trách */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-500 uppercase tracking-wider block">Người phụ trách / Nhân sự</label>
              <CustomSelect
                variant="toolbar"
                value={selectedAssignee}
                onChange={(e) => setSelectedAssignee(e.target.value)}
                searchable={true}
                className="w-full h-9 text-xs font-bold bg-slate-50 hover:bg-slate-100 text-slate-800 cursor-pointer"
              >
                <option value="all">Tất cả phụ trách ({engineers.length})</option>
                <option value="me">Việc của tôi</option>
                {engineers.map((eng) => (
                  <option key={eng.id} value={eng.id}>{eng.name}</option>
                ))}
              </CustomSelect>
            </div>

            {/* Filter 3: Trạng thái công việc */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-500 uppercase tracking-wider block">Trạng thái kế hoạch</label>
              <div className="grid grid-cols-2 gap-1.5">
                {[
                  { key: 'all', label: `Tất cả (${stats.total})` },
                  { key: 'overdue', label: `Quá hạn (${stats.overdue})` },
                  { key: 'due_today', label: `Hạn hôm nay (${stats.dueToday})` },
                  { key: 'due_soon', label: `Sắp đến hạn (${stats.dueSoon})` },
                  { key: 'in_progress', label: `Đang triển khai (${stats.upcoming})` },
                  { key: 'completed', label: `Đã hoàn thành (${stats.completed})` },
                ].map((st) => (
                  <button
                    key={st.key}
                    type="button"
                    onClick={() => setStatusFilter(st.key as any)}
                    className={`py-2 px-2.5 rounded-lg text-xs font-bold border text-center transition-all cursor-pointer ${
                      statusFilter === st.key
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
                  setSelectedProject('all');
                  setSelectedAssignee('all');
                  setStatusFilter('all');
                  setSearchKeyword('');
                  setIsWorkPlanFilterSheetOpen(false);
                }}
                className="flex-1 py-2.5 rounded-lg border border-slate-200 bg-slate-50 text-slate-600 font-bold text-xs cursor-pointer"
              >
                Xóa bộ lọc
              </button>
              <button
                type="button"
                onClick={() => setIsWorkPlanFilterSheetOpen(false)}
                className="flex-1 py-2.5 rounded-lg bg-[#002060] text-white font-bold text-xs shadow-2xs cursor-pointer"
              >
                Áp dụng
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
export default WorkPlanPage;
