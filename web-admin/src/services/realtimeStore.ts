import { create } from 'zustand';
import { resolveProjectCode } from '../utils/projectRef';
import {
  Project,
  Task,
  Material,
  Issue,
  Engineer,
  NotificationItem,
  ActivityLog,
  IssueStatus,
  TaskStatus,
  InventoryTransaction,
  ProjectMaterialPlan,
  ProjectPurchasing,
  ProjectExpense,
  LaborPayroll,
  DocumentTrack,
  FieldLog,
  DirectMessage,
  isTaskSectionHeaderItem,
  isTaskActuallyDone,
  getTaskEffectiveProgress,
  getProjectPriorityWeight
} from '../types';
import { api } from './apiSupabase';
import { AuthUser, useAuthStore } from './authStore';
import { EdgeServiceError } from './serviceClient';
import { pushToUsers } from './notificationDispatchService';
import { stripDiscussionThread } from '../utils/taskDiscussion';

const cleanNoteForLog = (val?: any): string => {
  if (!val) return '';
  return stripDiscussionThread(String(val))
    .replace(/\[tech-status:[^\]]*\]/gi, '')
    .replace(/\[FOLLOWERS:[^\]]*\]/gi, '')
    .replace(/\[ASSIGNER:[^\]]*\]/gi, '')
    .replace(/\[order:[\d.]*\]/gi, '')
    .replace(/\[section\]/gi, '')
    .replace(/\[contractor\]/gi, '')
    .replace(/\[owner\]/gi, '')
    .replace(/\[STATUS:[^\]]*\]/gi, '')
    .replace(/\[doc-track\s*\]/gi, '')
    .replace(/\[DOC-DATA\]/gi, '')
    .replace(/\[DOC-NOTE\][\s\S]*$/gi, '')
    .replace(/\[DOC-FILENAME\]/gi, '')
    .replace(/^[\]\[\s,;:\-—"']+|[\]\[\s,;:\-—"']+$/g, '')
    .trim();
};

const mapEngineerAuthRole = (rawRole?: string, companyRole?: string, fallbackRole?: string): string => {
  const r = String(rawRole || '').trim();
  const lower = r.toLowerCase();
  const cRole = String(companyRole || '').trim().toLowerCase();
  if (
    cRole === 'company_admin' ||
    lower === 'admin' ||
    lower === 'system_admin' ||
    lower === 'quản trị viên' ||
    lower === 'quản trị hệ thống'
  ) {
    return 'admin';
  }
  if (lower === 'pm' || lower === 'quản lý dự án' || lower === 'project_manager') return 'pm';
  if (lower === 'engineer' || lower === 'kỹ sư hiện trường' || lower === 'kỹ sư') return 'engineer';
  if (lower === 'staff' || lower === 'nhân viên') return 'staff';
  return r || fallbackRole || 'staff';
};

export const resetRealtimeStoreMemory = () => {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {}
  if (typeof useRealtimeStore !== 'undefined') {
    useRealtimeStore.setState({
      projects: [],
      tasks: [],
      materials: [],
      issues: [],
      engineers: [],
      activityLogs: [],
      notifications: [],
      inventoryTransactions: [],
      materialPlans: [],
      purchasingPlans: [],
      expenses: [],
      laborPayrolls: [],
      documentTracks: [],
      fieldLogs: [],
      directMessages: [],
    });
  }
};

const getAuthUser = () => {
  try {
    const raw = localStorage.getItem('titsmart_auth_session');
    return raw ? JSON.parse(raw) as AuthUser : null;
  } catch {
    return null;
  }
};

const getAuditFields = () => {
  const user = getAuthUser();
  return {
    updatedBy: user?.name || user?.username || 'Hệ thống',
    updatedAt: new Date().toISOString(),
    createdById: user?.id,
    createdByName: user?.name || user?.username || 'Hệ thống',
  };
};

const filterByProject = (items: any[], codeField: string) => {
  const user = getAuthUser();
  if (!user || !Array.isArray(items)) return items;

  // Admin & PM, Quản lý, Giám đốc, Kế toán luôn xem được tất cả dự án
  const roleLower = String(user.role || '').toLowerCase();
  const usernameLower = String(user.username || '').toLowerCase();
  if (
    usernameLower === 'admin' ||
    roleLower === 'admin' ||
    roleLower === 'pm' ||
    roleLower.includes('quản trị') ||
    roleLower.includes('quản lý') ||
    roleLower.includes('giám đốc') ||
    roleLower.includes('kế toán')
  ) {
    return items;
  }

  const assigned = Array.isArray(user.projectCodes) ? user.projectCodes : [];
  const assignedUpper = assigned.map(a => String(a || '').trim().toUpperCase()).filter(Boolean);

  // Nếu người dùng không bị giới hạn dự án cụ thể nào (mảng projectCodes rỗng) -> cho phép xem toàn bộ
  if (assignedUpper.length === 0) {
    return items;
  }

  const userEngId = (user as any).id || '';
  const userUsernameUpper = String(user.username || '').trim().toUpperCase();
  const userNameUpper = String(user.name || '').trim().toUpperCase();

  // Tra cứu tất cả alias (id, code, name) của các dự án được gán cho người dùng
  const allProjects = useRealtimeStore?.getState?.()?.projects || [];
  const allowedAliasSet = new Set<string>();
  assignedUpper.forEach(a => {
    allowedAliasSet.add(a);
    allowedAliasSet.add(normalizeVietnamese(a).toUpperCase());
    const matched = allProjects.find(p => 
      (p.id && String(p.id).toUpperCase() === a) ||
      (p.code && String(p.code).toUpperCase() === a) ||
      (p.name && String(p.name).toUpperCase() === a) ||
      (p.name && normalizeVietnamese(p.name).toUpperCase() === normalizeVietnamese(a).toUpperCase())
    );
    if (matched) {
      if (matched.id) allowedAliasSet.add(String(matched.id).toUpperCase());
      if (matched.code) allowedAliasSet.add(String(matched.code).toUpperCase());
      if (matched.name) {
        allowedAliasSet.add(String(matched.name).toUpperCase());
        allowedAliasSet.add(normalizeVietnamese(matched.name).toUpperCase());
      }
    }
  });

  return items.filter(item => {
    // Check if user is explicit member/manager of this project item
    if (userEngId && Array.isArray(item.members) && item.members.includes(userEngId)) return true;
    if (userEngId && Array.isArray(item.memberIds) && item.memberIds.includes(userEngId)) return true;
    if (userEngId && (item.assignedEngineerId === userEngId || item.assignerId === userEngId || item.createdById === userEngId)) return true;
    if (userUsernameUpper && (String(item.assignedEngineerId || '').toUpperCase() === userUsernameUpper || String(item.assignerId || '').toUpperCase() === userUsernameUpper)) return true;
    if (userNameUpper && (
      (item.assignedEngineerName && String(item.assignedEngineerName).toUpperCase().includes(userNameUpper)) ||
      (item.managerName && String(item.managerName).toUpperCase().includes(userNameUpper)) ||
      (item.assignerName && String(item.assignerName).toUpperCase().includes(userNameUpper))
    )) return true;

    const val = String(item[codeField] || item.projectCode || item.project_code || '').trim().toUpperCase();
    const itemId = String(item.id || '').trim().toUpperCase();
    const itemCode = String(item.code || '').trim().toUpperCase();
    const itemName = String(item.name || '').trim().toUpperCase();

    // Cho phép hiển thị các hồ sơ/mục chung nội bộ không gán mã dự án cụ thể hoặc mã COMPANY / OFFICE / CHI_PHI_VAN_PHONG
    if (codeField !== 'code' && (!val || val === 'COMPANY' || val === 'OFFICE' || val === 'KHÁC' || val === 'CHI_PHI_VAN_PHONG' || val === 'VAN_PHONG')) return true;

    if (allowedAliasSet.has(val) || allowedAliasSet.has(itemId) || allowedAliasSet.has(itemCode) || allowedAliasSet.has(itemName)) {
      return true;
    }

    const valNorm = normalizeVietnamese(val).toUpperCase();
    if (allowedAliasSet.has(valNorm)) return true;

    return Array.from(allowedAliasSet).some(assigned => {
      if (!assigned) return false;
      return (val && (val === assigned || assigned.includes(val) || val.includes(assigned))) || 
             (itemId && (itemId === assigned || assigned.includes(itemId) || itemId.includes(assigned))) || 
             (itemCode && (itemCode === assigned || assigned.includes(itemCode) || itemCode.includes(assigned))) ||
             (itemName && (itemName === assigned || assigned.includes(itemName) || itemName.includes(assigned)));
    });
  });
};
import { hasValidAuthSession, isAuthPermissionError, recoverOrForceLogoutOnAuthError, supabase } from '../lib/supabase';

const ensureWriteAuthSession = async (): Promise<void> => {
  const validJwt = await hasValidAuthSession();
  if (!validJwt) {
    await recoverOrForceLogoutOnAuthError({ code: '42501', status: 401 });
    throw new Error('Phiên xác thực đã hết hạn. Vui lòng đăng nhập lại để lưu dữ liệu.');
  }
};
import inventorySeedData from './inventorySeedData.json';

const inventorySeed = inventorySeedData as {
  materials: Material[];
  inventoryTransactions: InventoryTransaction[];
};

const seedMaterialsForProject = (projectId?: string) => (
  projectId
    ? inventorySeed.materials.filter((material) => material.projectCode === projectId)
    : inventorySeed.materials
);

const mergeMaterialsWithSeed = (materials: Material[], projectId?: string) => {
  const seen = new Set(materials.flatMap((material) => [
    material.id,
    material.code?.toLowerCase(),
  ].filter(Boolean)));

  const seed = seedMaterialsForProject(projectId).filter((material) => (
    !seen.has(material.id) && !seen.has(material.code.toLowerCase())
  ));

  return [...materials, ...seed];
};

// Utility to check if STT or row is a section header (I, II, III...)
const isRomanOrSection = (stt: string, volume: number, unit: string) => {
  if (!stt) return volume === 0 && !unit;
  const clean = stt.trim().toUpperCase();
  const romanRegex = /^(I|II|III|IV|V|VI|VII|VIII|IX|X|XI|XII|MỤC\s+[A-Z0-9]+|[A-Z]{1,2})$/;
  return romanRegex.test(clean) || (volume === 0 && (!unit || unit.trim() === ''));
};

const normalizeStatusText = (value?: string) => (value || '')
  .trim()
  .toLowerCase()
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/\u0111/g, 'd');

export const purchaseProgressScore = (status?: string): number => {
  const clean = normalizeStatusText(status);
  if (!clean || clean === 'khong co hang' || clean === 'chua dat hang') return 0;
  if (clean === 'dang dat hang') return 0.3;
  if (clean === 'da dat hang') return 0.6;
  if (clean === 'dang giao' || clean === 'dang giao hang') return 0.85;
  if (clean === 'da co hang' || clean === 'da nhan du' || clean === 'hang gia cong') return 1.0;
  return 0;
};

export const constructionProgressScore = (status?: string): number => {
  const clean = normalizeStatusText(status);
  if (!clean || clean === 'chua thi cong' || clean === 'dang vuong mac') return 0;
  if (clean === 'vuong mac' || clean === 'da keo day' || clean === 'da lap thiet bi vao tu') return 0.2;
  if (clean === 'da lap tb + keo day') return 0.3;
  if (clean.includes('ete') || clean.includes('thu nghiem')) return 0.4;
  if (clean === 'dang thi cong') return 0.5;
  if (clean === 'cho nghiem thu') return 0.95;
  if (clean === 'da thi cong' || clean === 'da hoan thanh' || clean === 'hoan thanh') return 1.0;
  return 0;
};

export const calculateTaskProgressFromStatuses = (purchaseStatus?: string, constrStatus?: string): number => {
  const pScore = purchaseProgressScore(purchaseStatus);
  const cScore = constructionProgressScore(constrStatus);
  const progress = pScore * 0.5 + cScore * 0.5;
  return Math.max(0, Math.min(1, Number(progress.toFixed(4))));
};

const taskStatusFromProgress = (t: Pick<Task, 'isSectionHeader' | 'issue' | 'issueStatus' | 'status' | 'progress'>, progress: number): TaskStatus => {
  if (t.isSectionHeader) return 'Chưa làm';
  const isComplete = progress >= 1;
  if (isComplete || t.status === 'Hoàn thành') return 'Hoàn thành';
  if (t.issueStatus === 'OPEN' || t.issueStatus === 'PROCESSING') return 'Chờ nghiệm thu';
  if (t.status === 'Chờ nhận việc' || t.status === 'Có thắc mắc') return t.status;
  return t.progress > 0 ? 'Đang làm' : 'Chưa làm';
};

const withAutoProgress = (task: Task): Task => {
  if (task.isSectionHeader) {
    const isComplete = task.progress >= 1;
    return { ...task, isDone: isComplete, status: isComplete ? 'Hoàn thành' : 'Chưa làm' };
  }

  const progress = calculateTaskProgressFromStatuses(task.purchaseStatus, task.constrStatus);
  return {
    ...task,
    progress,
    isDone: progress >= 1,
    status: taskStatusFromProgress(task, progress),
  };
};

const recalculateProjectsFromTasks = (projects: Project[], tasks: Task[], projectCodes?: string[]) => {
  const targetCodes = projectCodes ? new Set(projectCodes.filter(Boolean)) : null;
  return projects.map((project) => {
    if (targetCodes && !targetCodes.has(project.code)) return project;

    const pCodeUpper = (project.code || '').trim().toUpperCase();
    const pIdUpper = (project.id || '').trim().toUpperCase();
    const pNameUpper = (project.name || '').trim().toUpperCase();
    const isProjectTask = (task: Task) => {
      const u = (task.projectCode || (task as any).projectId || '').trim().toUpperCase();
      const n = (task.projectName || '').trim().toUpperCase();
      return (u && (u === pCodeUpper || u === pIdUpper)) || (n && pNameUpper && n === pNameUpper);
    };

    const projectTasks = tasks.filter((task) => isProjectTask(task) && !isTaskSectionHeaderItem(task));
    if (projectTasks.length === 0) {
      return { ...project, totalTasks: 0, completedTasks: 0, progressPercent: 0 };
    }

    const totalProgress = projectTasks.reduce((sum, task) => sum + getTaskEffectiveProgress(task), 0);
    const completedTasks = projectTasks.filter((task) => isTaskActuallyDone(task)).length;
    const progressPercent = Math.round((totalProgress / projectTasks.length) * 100);

    return {
      ...project,
      totalTasks: projectTasks.length,
      completedTasks,
      progressPercent,
      status: progressPercent >= 100 ? ('completed' as const) : project.status,
    };
  });
};

const parseFlexibleDate = (dateStr?: string | null): Date | null => {
  if (!dateStr || typeof dateStr !== 'string') return null;
  const trimmed = dateStr.trim();
  if (!trimmed) return null;

  // Check if string has time part (T or space followed by HH:mm)
  let timeHours = 23;
  let timeMinutes = 59;
  let timeSeconds = 59;
  let hasTime = false;

  const timeMatch = trimmed.match(/[T\s](\d{1,2}):(\d{1,2})(?::(\d{1,2}))?/);
  if (timeMatch) {
    timeHours = parseInt(timeMatch[1], 10);
    timeMinutes = parseInt(timeMatch[2], 10);
    timeSeconds = timeMatch[3] ? parseInt(timeMatch[3], 10) : 0;
    hasTime = true;
  }

  // DD/MM/YYYY or DD-MM-YYYY
  const dmyMatch = trimmed.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
  if (dmyMatch) {
    const day = parseInt(dmyMatch[1], 10);
    const month = parseInt(dmyMatch[2], 10) - 1;
    const year = parseInt(dmyMatch[3], 10);
    const d = new Date(year, month, day, timeHours, timeMinutes, timeSeconds);
    if (!isNaN(d.getTime())) return d;
  }

  // YYYY-MM-DD or YYYY/MM/DD
  const ymdMatch = trimmed.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
  if (ymdMatch) {
    const year = parseInt(ymdMatch[1], 10);
    const month = parseInt(ymdMatch[2], 10) - 1;
    const day = parseInt(ymdMatch[3], 10);
    const d = new Date(year, month, day, timeHours, timeMinutes, timeSeconds);
    if (!isNaN(d.getTime())) return d;
  }

  const d = new Date(trimmed);
  if (!isNaN(d.getTime())) {
    if (!hasTime) {
      d.setHours(23, 59, 59, 999);
    }
    return d;
  }
  return null;
};

const resolveAlertProjectPrefix = (pCode?: string, fallbackName?: string, projectsList?: Project[]): string => {
  const code = String(pCode || '').trim();
  const list = projectsList || (typeof useRealtimeStore !== 'undefined' ? useRealtimeStore.getState().projects : []) || [];
  const matched = code
    ? list.find((p) => String(p.code || '').trim().toLowerCase() === code.toLowerCase() || p.id === code)
    : undefined;
  const rawName = String(matched?.name || fallbackName || '').trim();
  if (rawName && rawName.toLowerCase() !== code.toLowerCase()) {
    return `${rawName} — `;
  }
  return '';
};

const generateDocumentDueNotifications = (tracks: DocumentTrack[], existingNotifications: NotificationItem[], projectsList?: Project[]) => {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const newNotifs: NotificationItem[] = [];
  const parentMap = new Map(tracks.map((t) => [t.id, t]));
  const parentIdsWithChildren = new Set(tracks.map((t) => t.parentId).filter(Boolean) as string[]);

  tracks.forEach(track => {
    // Nếu là hồ sơ chính có đợt con: cảnh báo hạn sẽ phát sinh theo từng đợt con cụ thể
    if (!track.parentId && parentIdsWithChildren.has(track.id)) return;
    // Nếu hồ sơ đã hoàn thành, hoặc đã ký/nhận đủ/đã duyệt/đã nộp, hoặc đã thanh toán -> không tạo thông báo
    const isSigned = track.docStatus === 'Đã ký' || 
      track.docStatus === 'Đã nhận đủ' || 
      track.docStatus === 'Đã duyệt' || 
      track.docStatus === 'Đã nộp' || 
      track.docStatus === 'Đã hoàn thành' ||
      track.docStatus === 'Hoàn thành';
    const isPaid = track.paymentStatus?.includes('Đã');
    // Quy tắc: Nếu người dùng không nhập hạn (dueDate là null, rỗng hoặc undefined), KHÔNG bao giờ tự tính hạn hay báo quá hạn/hạn hôm nay
    if (!track.dueDate || !track.dueDate.trim()) return;
    if (track.isCompleted || isSigned || isPaid) return;

    const effectiveDueDate = track.dueDate;
    const due = parseFlexibleDate(effectiveDueDate);
    if (!due) return;
    due.setHours(0, 0, 0, 0);

    const diffTime = due.getTime() - today.getTime();
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
    const remind = track.remindDays || 3;

    const baseName = track.contractNo || track.contractName || 'Hồ sơ';
    const parentDoc = track.parentId ? parentMap.get(track.parentId) : undefined;
    const docLabel = parentDoc
      ? `Đợt ${track.batchNo ?? '?'} – ${parentDoc.contractName || parentDoc.contractNo || baseName}`
      : baseName;
    const pCode = track.projectCode || 'COMPANY';
    const projPrefix = resolveAlertProjectPrefix(pCode, (track as any).projectName, projectsList);

    const nowIso = new Date().toISOString();

    if (diffDays < 0) {
      const absDays = Math.abs(diffDays);
      const notifKey = `overdue-doc-${track.id}-${absDays}-${effectiveDueDate}`;
      newNotifs.push({
        id: notifKey,
        title: parentDoc ? `Hồ sơ quá hạn nộp (Đợt ${track.batchNo ?? '?'})` : 'Hồ sơ quá hạn nộp',
        message: `${projPrefix}${docLabel} đã quá hạn ${absDays} ngày (Hạn: ${effectiveDueDate}).`,
        timestamp: nowIso,
        read: false,
        type: `document_due:::${pCode}`,
        icon: 'warning',
        link: `/document-tracking?project=${encodeURIComponent(pCode)}&highlight=${encodeURIComponent(parentDoc?.contractNo || baseName)}`
      });
    } else if (diffDays <= remind) {
      const notifKey = `due-doc-${track.id}-${diffDays}-${effectiveDueDate}`;
      newNotifs.push({
        id: notifKey,
        title: parentDoc ? `Nhắc hạn nộp hồ sơ (Đợt ${track.batchNo ?? '?'})` : 'Nhắc hạn nộp hồ sơ',
        message: diffDays === 0 
          ? `${projPrefix}${docLabel} đến hạn nộp hôm nay!` 
          : `${projPrefix}${docLabel} sắp đến hạn nộp (Còn ${diffDays} ngày).`,
        timestamp: nowIso,
        read: false,
        type: `document_due:::${pCode}`,
        icon: 'notifications',
        link: `/document-tracking?project=${encodeURIComponent(pCode)}&highlight=${encodeURIComponent(parentDoc?.contractNo || baseName)}`
      });
    }
  });

  const existingKeys = new Set(existingNotifications.map(n => `${n.id}:::${n.title}:::${n.message}`));
  const existingIds = new Set(existingNotifications.map(n => n.id));
  return newNotifs.filter(n => !existingIds.has(n.id) && !existingKeys.has(`${n.id}:::${n.title}:::${n.message}`));
};

export const generateTaskDueNotifications = (tasksList: Task[], existingNotifications: NotificationItem[], projectsList?: Project[]): NotificationItem[] => {
  const now = new Date();
  const nowIso = now.toISOString();
  const newNotifs: NotificationItem[] = [];

  let alertTotalMinutes = 3 * 24 * 60; // Mặc định 3 ngày
  try {
    const savedConfig = typeof window !== 'undefined' ? localStorage.getItem('titsmart_deadline_alert_config') : null;
    if (savedConfig) {
      const parsed = JSON.parse(savedConfig);
      const m = (Number(parsed.days) || 0) * 1440 + (Number(parsed.hours) || 0) * 60 + (Number(parsed.minutes) || 0);
      if (m > 0) alertTotalMinutes = m;
    } else {
      const savedDays = typeof window !== 'undefined' ? localStorage.getItem('titsmart_deadline_alert_days') : null;
      if (savedDays) {
        const d = parseFloat(savedDays);
        if (!isNaN(d) && d > 0) alertTotalMinutes = Math.round(d * 1440);
      }
    }
  } catch {}

  tasksList.forEach(task => {
    if (task.isSectionHeader || task.status === 'Hoàn thành' || task.status === 'Chờ nghiệm thu' || task.isDone) return;
    if (!task.dueDate) return;

    const due = parseFlexibleDate(task.dueDate);
    if (!due) return;

    const diffMs = due.getTime() - now.getTime();
    const diffMinutes = Math.floor(diffMs / (1000 * 60));
    const pCode = task.projectCode || 'PROJECT';
    const taskName = task.name || 'Công việc';
    const projPrefix = resolveAlertProjectPrefix(pCode, task.projectName, projectsList);

    const isDirect = task.sectionName === 'Giao việc trực tiếp' || task.projectCode === 'COMPANY' || task.code?.startsWith('TASK-DIRECT');
    const taskLink = isDirect
      ? `/my-tasks?taskId=${encodeURIComponent(task.id)}&highlight=${encodeURIComponent(taskName)}&category=direct`
      : `/projects/${encodeURIComponent(pCode)}/tasks?taskId=${encodeURIComponent(task.id)}&highlight=${encodeURIComponent(taskName)}&category=project`;

    const parts = String(task.assignedEngineerName || '').split('|');
    const assignedIds = (parts.length > 1 ? parts[1] : (task.assignedEngineerId || '')).split(',').map(s => s.trim()).filter(Boolean);
    const assignedNames = (parts[0] || (task.assignedEngineerName || '')).split(',').map(s => s.trim()).filter(Boolean);
    const targetIdList = Array.from(new Set([task.assignerId || 'admin', ...assignedIds, ...(task.followerIds || [])])).filter(Boolean);
    const targetNameList = Array.from(new Set([task.assignerName || 'Quản lý', ...assignedNames, ...(task.followerNames || [])])).filter(Boolean);

    if (diffMinutes < 0) {
      const absMinutes = Math.abs(diffMinutes);
      let overdueText = '';
      let overdueBucket = 0;
      if (absMinutes >= 1440) {
        const absDays = Math.floor(absMinutes / 1440);
        overdueText = `${absDays} ngày`;
        overdueBucket = absDays;
      } else if (absMinutes >= 60) {
        const absHours = Math.floor(absMinutes / 60);
        overdueText = `${absHours} giờ`;
        overdueBucket = absHours;
      } else {
        overdueText = `${absMinutes} phút`;
        overdueBucket = Math.floor(absMinutes / 15);
      }

      const notifKey = `overdue-task-${task.id}-b${overdueBucket}-${task.dueDate}`;
      newNotifs.push({
        id: notifKey,
        title: 'Công việc quá hạn hoàn thành',
        message: `${projPrefix}Công việc "${taskName}" đã quá hạn ${overdueText} (Hạn: ${task.dueDate}).`,
        timestamp: nowIso,
        read: false,
        type: `task_due:::${targetIdList.join(',')}:::${targetNameList.join(',')}`,
        icon: 'warning',
        link: taskLink
      });
    } else if (diffMinutes <= alertTotalMinutes) {
      let remainingText = '';
      let timeBucket = 0;

      if (diffMinutes >= 1440) {
        const days = Math.floor(diffMinutes / 1440);
        const remH = Math.floor((diffMinutes % 1440) / 60);
        remainingText = remH > 0 ? `${days} ngày ${remH} giờ` : `${days} ngày`;
        timeBucket = days;
      } else if (diffMinutes >= 60) {
        const hours = Math.floor(diffMinutes / 60);
        const remM = diffMinutes % 60;
        remainingText = remM > 0 ? `${hours} giờ ${remM} phút` : `${hours} giờ`;
        timeBucket = hours;
      } else {
        remainingText = diffMinutes <= 1 ? 'dưới 1 phút' : `${diffMinutes} phút`;
        timeBucket = Math.max(1, Math.floor(diffMinutes / 10));
      }

      const notifKey = `due-task-${task.id}-tb${timeBucket}-${task.dueDate}`;
      newNotifs.push({
        id: notifKey,
        title: 'Nhắc hạn công việc',
        message: diffMinutes <= 0
          ? `${projPrefix}Công việc "${taskName}" đến hạn hoàn thành ngay bây giờ! (Hạn: ${task.dueDate})`
          : `${projPrefix}Công việc "${taskName}" sắp đến hạn hoàn thành (Còn ${remainingText} - Hạn: ${task.dueDate}).`,
        timestamp: nowIso,
        read: false,
        type: `task_due:::${targetIdList.join(',')}:::${targetNameList.join(',')}`,
        icon: 'notifications',
        link: taskLink
      });
    }
  });

  const existingKeys = new Set(existingNotifications.map(n => `${n.id}:::${n.title}:::${n.message}`));
  const existingIds = new Set(existingNotifications.map(n => n.id));
  return newNotifs.filter(n => !existingIds.has(n.id) && !existingKeys.has(`${n.id}:::${n.title}:::${n.message}`));
};

interface RealtimeStoreState {
  lastMutationTime: number;
  markMutation: () => void;
  isFetchingProjects: boolean;
  isFetchingTasks: boolean;
  // State
  projects: Project[];
  tasks: Task[];
  materials: Material[];
  issues: Issue[];
  engineers: Engineer[];
  notifications: NotificationItem[];
  activityLogs: ActivityLog[];
  inventoryTransactions: InventoryTransaction[];
  materialPlans: ProjectMaterialPlan[];
  purchasingPlans: ProjectPurchasing[];
  expenses: ProjectExpense[];
  laborPayrolls: LaborPayroll[];
  documentTracks: DocumentTrack[];
  fieldLogs: FieldLog[];
  directMessages: DirectMessage[];

  // Chat Actions
  fetchDirectMessages: () => Promise<void>;
  sendDirectMessage: (msg: {
    senderId: string;
    senderName: string;
    senderAvatar?: string;
    receiverId?: string;
    projectCode?: string;
    content: string;
    fileUrl?: string;
    fileType?: 'image' | 'file';
    fileName?: string;
  }) => Promise<void>;
  markDirectMessageRead: (messageId: string, userId: string) => Promise<void>;

  // Fetch Actions
  fetchProjects: () => Promise<void>;
  fetchTasks: (projectId?: string) => Promise<void>;
  fetchMaterials: (projectId?: string) => Promise<void>;
  fetchIssues: (projectId?: string) => Promise<void>;
  fetchEngineers: () => Promise<void>;
  fetchActivityLogs: () => Promise<void>;
  fetchDocumentTracks: () => Promise<void>;
  fetchAccounting: (force?: boolean) => Promise<void>;
  fetchFieldLogs: () => Promise<void>;

  // Actions
  addTask: (task: Omit<Task, 'id'>) => Promise<string | undefined>;
  addTasksBatch: (tasks: Omit<Task, 'id'>[]) => Promise<void>;
  updateTask: (id: string, updatedFields: Partial<Task>) => void;
  updateTaskProgress: (id: string, progress: number, isDone: boolean, extraFields?: Partial<Task>) => Promise<Task | undefined>;
  assignTask: (taskId: string, updatedFields: Partial<Task>, notification?: any) => Promise<Task | undefined>;
  approveTask: (taskId: string, updatedFields: Partial<Task> & { reject?: boolean }) => Promise<Task | undefined>;
  assignEngineer: (taskId: string, engineerId: string, engineerName: string) => void;
  addEngineer: (engineer: Omit<Engineer, 'id'>) => Engineer;
  createEngineer: (input: { name: string; avatar?: string; phone?: string; emergencyPhone?: string; joinDate?: string; address?: string; identityNumber?: string; emergencyContactName?: string; email?: string; title?: string; role?: string; username?: string; password?: string; isLocked?: boolean; projectCodes?: string[]; permissions?: import('../types').Permission[] }) => Promise<Engineer>;
  updateEngineer: (id: string, input: { name: string; avatar?: string; phone?: string; emergencyPhone?: string; joinDate?: string; address?: string; identityNumber?: string; emergencyContactName?: string; email?: string; title?: string; role?: string; username?: string; password?: string; isLocked?: boolean; projectCodes?: string[]; permissions?: import('../types').Permission[]; accountStatus?: import('../types').AccountStatus; syncError?: string }) => Promise<Engineer>;
  syncEngineerAuth: (engineer: Engineer, password?: string) => Promise<{ success: boolean; error?: string }>;
  deleteEngineer: (id: string) => Promise<void>;
  deleteTask: (id: string) => void;

  addMaterial: (mat: Omit<Material, 'id'>) => Promise<Material | void>;
  addMaterialsBatch: (mats: Omit<Material, 'id'>[]) => Promise<Material[]>;
  updateMaterial: (id: string, updatedFields: Partial<Material>) => void;
  updateMaterialStatus: (id: string, status: string) => void;
  deleteMaterial: (id: string) => void;
  setMaterials: (materials: Material[]) => void;

  addInventoryTransaction: (transaction: Omit<InventoryTransaction, 'id' | 'createdAt'>) => Promise<void>;
  addInventoryTransactionsBatch: (transactions: Omit<InventoryTransaction, 'id' | 'createdAt'>[]) => Promise<void>;
  updateInventoryTransaction: (id: string, fields: Partial<InventoryTransaction>) => Promise<void>;
  deleteInventoryTransaction: (id: string) => Promise<void>;

  addIssue: (issue: Omit<Issue, 'id'> & { id?: string }) => Promise<Issue | undefined>;
  updateIssueStatus: (id: string, status: IssueStatus) => Promise<void>;
  addDirective: (issueId: string, directive: string) => Promise<void>;
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => Promise<void>;
  deleteNotification: (id: string) => Promise<void>;
  clearNotifications: () => void;
  addNotification: (notif: Omit<NotificationItem, 'id' | 'timestamp' | 'read'>) => Promise<void>;
  fetchNotifications: () => Promise<void>;
  addProject: (proj: Omit<Project, 'id'>) => Promise<Project | undefined>;
  updateProject: (id: string, proj: Partial<Project>) => Promise<Project | undefined>;
  deleteProject: (id: string) => Promise<void>;

  // New Actions
  addMaterialPlan: (plan: Omit<ProjectMaterialPlan, 'id'> & { id?: string }, skipLog?: boolean) => Promise<string | undefined>;
  addMaterialPlansBatch: (plans: (Omit<ProjectMaterialPlan, 'id'> & { id?: string })[]) => Promise<ProjectMaterialPlan[]>;
  updateMaterialPlan: (id: string, fields: Partial<ProjectMaterialPlan>, skipLog?: boolean) => Promise<void>;
  deleteMaterialPlan: (id: string) => Promise<void>;
  addPurchasingPlan: (plan: Omit<ProjectPurchasing, 'id'> & { id?: string }, skipLog?: boolean) => Promise<string | undefined>;
  addPurchasingsBatch: (plans: (Omit<ProjectPurchasing, 'id'> & { id?: string })[]) => Promise<ProjectPurchasing[]>;
  updatePurchasingPlan: (id: string, fields: Partial<ProjectPurchasing>) => void;
  deletePurchasingPlan: (id: string) => void;

  addExpense: (expense: Omit<ProjectExpense, 'id'>) => Promise<ProjectExpense | void>;
  addExpensesBatch: (expenses: (Omit<ProjectExpense, 'id'> | ProjectExpense)[]) => Promise<ProjectExpense[]>;
  updateExpense: (id: string, fields: Partial<ProjectExpense>) => void;
  deleteExpense: (id: string) => void;

  addLaborPayroll: (payroll: Omit<LaborPayroll, 'id'>) => void;
  updateLaborPayroll: (id: string, fields: Partial<LaborPayroll>) => void;
  deleteLaborPayroll: (id: string) => void;

  addDocumentTrack: (track: Omit<DocumentTrack, 'id'>) => Promise<DocumentTrack | void>;
  updateDocumentTrack: (id: string, fields: Partial<DocumentTrack>) => Promise<void>;
  deleteDocumentTrack: (id: string, options?: { deleteChildren?: boolean }) => Promise<void>;
  
  addFieldLog: (input: { projectCode: string; note?: string; images: string[]; taskId?: string; timestamp?: string; createdById?: string; createdByName?: string }) => Promise<void>;
  deleteFieldLog: (id: string) => Promise<void>;
  updateFieldLog: (id: string, input: { note?: string; images?: string[]; existingImages?: string[]; taskId?: string; timestamp?: string; updatedBy?: string; updatedAt?: string }) => Promise<void>;
  logActivity: (action: string, project: string, user?: string) => void;
}

const STORAGE_KEY = 'buildcore_pro_excel_db_v7';


const normalizeVietnamese = (value: string) =>
  String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\u0111\u0110]/g, 'd')
    .toLowerCase();

const isTempMaterialRef = (value?: string) => {
  const text = String(value || '').toLowerCase();
  return !text || text.startsWith('mat-temp-');
};

const findMaterialIndexForTransaction = (materials: Material[], txData: Partial<InventoryTransaction>) => (
  materials.findIndex((m) => {
    if (txData.materialId && !isTempMaterialRef(txData.materialId) && m.id === txData.materialId) return true;
    if (txData.materialCode && !isTempMaterialRef(txData.materialCode) && m.code.toLowerCase() === txData.materialCode.toLowerCase()) return true;

    const normName = normalizeVietnamese(m.name);
    const normSpecs = normalizeVietnamese(m.specs || m.englishName || '');
    const normTxName = normalizeVietnamese(txData.materialName || '');
    const normTxSpecs = normalizeVietnamese(txData.specs || '');
    return Boolean(normTxName) && normName === normTxName && normSpecs === normTxSpecs;
  })
);

const mergeInventoryTransactionIntoState = (
  materials: Material[],
  inventoryTransactions: InventoryTransaction[],
  txData: Omit<InventoryTransaction, 'id' | 'createdAt'>,
  persisted?: { material?: Material; transaction?: InventoryTransaction }
) => {
  const newTransaction: InventoryTransaction = persisted?.transaction || {
    ...txData,
    id: 'inv-' + Date.now(),
    createdAt: new Date().toISOString(),
  };

  let nextMats = [...materials];

  // Tìm vật tư trong local state theo thông tin từ DB (sau khi API trả về)
  let materialIndex = findMaterialIndexForTransaction(nextMats, persisted?.material ? {
    materialId: persisted.material.id,
    materialCode: persisted.material.code,
    materialName: persisted.material.name,
    specs: persisted.material.specs || persisted.material.englishName || '',
  } : txData);

  // Fallback: nếu không tìm thấy theo thông tin DB, thử tìm bằng ID gốc từ request
  // (tránh trường hợp vật tư seed có id='mat-xxx' không khớp UUID từ DB)
  if (materialIndex < 0 && persisted?.material && txData.materialId) {
    materialIndex = nextMats.findIndex((m) => m.id === txData.materialId);
  }

  if (persisted?.material) {
    nextMats = materialIndex >= 0
      // Cập nhật bản ghi hiện có (kể cả khi ID local khác UUID từ DB) với data mới nhất từ server
      ? nextMats.map((m, index) => index === materialIndex ? { ...m, ...persisted.material } : m)
      // Vật tư hoàn toàn mới (chưa có trong local state) — thêm vào đầu
      : [persisted.material, ...nextMats];
  } else if (materialIndex >= 0) {
    const matchedMat = nextMats[materialIndex];
    const totalImport = (matchedMat.totalImport || 0) + (txData.type === 'IMPORT' ? txData.quantity : 0);
    const totalExport = (matchedMat.totalExport || 0) + (txData.type === 'EXPORT' ? txData.quantity : 0);
    const currentStock = (matchedMat.initialStock || 0) + totalImport - totalExport;

    nextMats = nextMats.map((m, index) => index === materialIndex ? {
      ...m,
      totalImport,
      totalExport,
      currentStock,
    } : m);
  } else {
    // Fallback: Nếu không tìm thấy vật tư và backend chưa trả về persisted.material, tự tạo mới vật tư trong local state
    const isImport = txData.type === 'IMPORT';
    const initStock = (txData as any).initialStock || 0;
    const totalImport = isImport ? txData.quantity : 0;
    const totalExport = !isImport ? txData.quantity : 0;
    const fallbackMat: Material = {
      id: txData.materialId && !isTempMaterialRef(txData.materialId) ? txData.materialId : ('mat-' + Date.now()),
      code: txData.materialCode || ('MAT-' + Date.now().toString().slice(-4)),
      name: txData.materialName || 'Vật tư mới',
      specs: txData.specs || '',
      category: (txData as any).category || 'Vật tư chung',
      unit: txData.unit || 'cái',
      projectCode: (txData as any).projectCode || 'COMPANY',
      projectName: (txData as any).projectName || 'Kho Tổng (Kho Công Ty)',
      volume: (txData as any).volume || txData.quantity,
      initialStock: initStock,
      totalImport,
      totalExport,
      currentStock: initStock + totalImport - totalExport,
      status: 'Đã có hàng',
      constrStatus: 'Chưa thi công',
      unitPrice: (txData as any).unitPrice || 0,
      supplier: (txData as any).supplier || txData.sourceOrProject || ''
    };
    nextMats = [fallbackMat, ...nextMats];
    materialIndex = 0;
  }

  const txMaterial = persisted?.material || nextMats[materialIndex];
  const finalTx: InventoryTransaction = txMaterial ? {
    ...newTransaction,
    materialId: txMaterial.id,
    materialCode: txMaterial.code,
    materialName: txMaterial.name,
    category: txMaterial.category || newTransaction.category || '',
    specs: txMaterial.specs || txMaterial.englishName || newTransaction.specs || '',
    unit: txMaterial.unit || newTransaction.unit || '',
  } : newTransaction;

  return {
    materials: nextMats,
    inventoryTransactions: [finalTx, ...inventoryTransactions],
  };
};

const deriveSupplyScope = (plan: any): 'contractor' | 'owner' | 'unknown' => {
  const explicit = plan.supplyScope ?? plan.supply_scope;
  if (explicit === 'contractor' || explicit === 'owner') return explicit;
  const text = normalizeVietnamese([plan.notes, plan.jobContent, plan.job_content, plan.content].filter(Boolean).join(' '));
  return 'unknown';
};

const normalizeMaterialPlan = (plan: any): ProjectMaterialPlan => ({
  id: plan.id,
  projectCode: plan.projectCode || plan.project?.code || '',
  stt: plan.stt || '',
  jobContent: plan.jobContent ?? plan.job_content ?? '',
  unit: plan.unit || '',
  contractVolume: Number(plan.contractVolume ?? plan.contract_volume ?? 0),
  techSpecModel: plan.techSpecModel ?? plan.tech_spec_model ?? '',
  techSpecOrigin: plan.techSpecOrigin ?? plan.tech_spec_origin ?? '',
  techSpecStatus: plan.techSpecStatus ?? plan.tech_spec_status ?? (String(plan.notes || '').match(/\[tech-status:([^\]]+)\]/i)?.[1] || ''),
  progressStatus: plan.progressStatus ?? plan.progress_status ?? '',
  orderedVolume: Number(plan.orderedVolume ?? plan.ordered_volume ?? 0),
  orderedStatus: plan.orderedStatus ?? plan.ordered_status ?? '',
  expectedDate: plan.expectedDate ?? plan.expected_date ?? '',
  issueContent: plan.issueContent ?? plan.issue_content ?? '',
  issueStatus: plan.issueStatus ?? plan.issue_status ?? '',
  docCo: Boolean(plan.docCo ?? plan.docCO ?? plan.doc_co ?? false),
  docCq: Boolean(plan.docCq ?? plan.docCQ ?? plan.doc_cq ?? false),
  docFireInspection: Boolean(plan.docFireInspection ?? plan.doc_fire_inspection ?? false),
  dispatchToSite: Boolean(plan.dispatchToSite ?? plan.dispatch_to_site ?? false),
  dispatchDate: plan.dispatchDate ?? plan.dispatch_date ?? '',
  supplyScope: deriveSupplyScope(plan),
  notes: plan.notes || '',
  parentId: plan.parentId ?? plan.parent_id ?? undefined,
  updatedBy: plan.updatedBy ?? plan.updated_by ?? undefined,
  updatedAt: plan.updatedAt ?? plan.updated_at ?? undefined,
});

const normalizePurchasingPlan = (plan: any): ProjectPurchasing => ({
  id: plan.id,
  projectCode: plan.projectCode || plan.project?.code || '',
  stt: plan.stt || '',
  content: plan.content || '',
  unit: plan.unit || '',
  volumeContract: Number(plan.volumeContract ?? plan.volume_contract ?? 0),
  volumeOrder: Number(plan.volumeOrder ?? plan.volume_order ?? 0),
  unitPrice: Number(plan.unitPrice ?? plan.unit_price ?? 0),
  vatRate: Number(plan.vatRate ?? plan.vat_rate ?? 0),
  vatAmount: Number(plan.vatAmount ?? plan.vat_amount ?? 0),
  totalAmount: Number(plan.totalAmount ?? plan.total_amount ?? 0),
  prepayPercent: Number(plan.prepayPercent ?? plan.prepay_percent ?? 0),
  prepayAmount: Number(plan.prepayAmount ?? plan.prepay_amount ?? 0),
  supplier: plan.supplier || '',
  costPaidAmount: Number(plan.costPaidAmount ?? plan.cost_paid_amount ?? 0),
  costPaymentDate: plan.costPaymentDate ?? plan.cost_payment_date ?? '',
  costPaymentMethod: plan.costPaymentMethod ?? plan.cost_payment_method ?? '',
  costPayerName: plan.costPayerName ?? plan.cost_payer_name ?? '',
  remainingAmount: Number(plan.remainingAmount ?? plan.remaining_amount ?? 0),
  orderStatus: plan.orderStatus ?? plan.order_status ?? '',
  contractStatus: plan.contractStatus ?? plan.contract_status ?? '',
  paymentDate: plan.paymentDate ?? plan.payment_date ?? '',
  invoiceStatus: plan.invoiceStatus ?? plan.invoice_status ?? '',
  notes: plan.notes || '',
  parentId: plan.parentId ?? plan.parent_id ?? undefined,
  updatedBy: plan.updatedBy ?? plan.updated_by ?? undefined,
  updatedAt: plan.updatedAt ?? plan.updated_at ?? undefined,
});

const normalizeExpense = (exp: any): ProjectExpense => ({
  id: exp.id,
  projectCode: exp.projectCode || exp.project?.code || '',
  stt: exp.stt || '',
  date: exp.date ?? exp.expenseDate ?? exp.expense_date ?? '',
  content: exp.content || '',
  description: exp.description || '',
  spenderName: exp.spenderName ?? exp.spender_name ?? '',
  unit: exp.unit || '',
  quantity: Number(exp.quantity || 0),
  unitPrice: Number(exp.unitPrice ?? exp.unit_price ?? 0),
  taxAmount: Number(exp.taxAmount ?? exp.tax_amount ?? 0),
  totalAmount: Number(exp.totalAmount ?? exp.total_amount ?? 0),
  incomeAmount: Number(exp.incomeAmount ?? exp.income_amount ?? 0),
  balanceFund: Number(exp.balanceFund ?? exp.balance_fund ?? 0),
  notes: exp.notes || '',
  invoiceUrl: exp.invoiceUrl ?? exp.invoice_url ?? '',
  updatedBy: exp.updatedBy ?? exp.updated_by ?? undefined,
  createdByName: exp.createdByName ?? exp.created_by_name ?? exp.updatedBy ?? exp.updated_by ?? undefined,
  updatedAt: exp.updatedAt ?? exp.updated_at ?? undefined,
});

const normalizeLaborPayroll = (lab: any): LaborPayroll => ({
  id: lab.id,
  projectCode: lab.projectCode || lab.project?.code || '',
  stt: lab.stt || '',
  date: lab.date ?? lab.payrollDate ?? lab.payroll_date ?? '',
  workerName: lab.workerName ?? lab.worker_name ?? '',
  content: lab.content || '',
  description: lab.description || '',
  unit: lab.unit || '',
  quantity: Number(lab.quantity || 0),
  unitPrice: Number(lab.unitPrice ?? lab.unit_price ?? 0),
  totalAmount: Number(lab.totalAmount ?? lab.total_amount ?? 0),
  bankAccount: lab.bankAccount ?? lab.bank_account ?? '',
  bankInfo: lab.bankInfo ?? lab.bank_info ?? '',
  idCardFrontUrl: lab.idCardFrontUrl ?? lab.id_card_front_url ?? '',
  idCardBackUrl: lab.idCardBackUrl ?? lab.id_card_back_url ?? '',
  paymentStatus: lab.paymentStatus ?? lab.payment_status ?? '',
  notes: lab.notes || '',
  updatedBy: lab.updatedBy ?? lab.updated_by ?? undefined,
  updatedAt: lab.updatedAt ?? lab.updated_at ?? undefined,
});

const normalizeDocumentTrack = (doc: any): DocumentTrack => ({
  id: doc.id,
  projectId: doc.projectId ?? doc.project_id ?? undefined,
  projectCode: doc.projectCode || doc.project?.code || '',
  stt: doc.stt || '',
  contractNo: doc.contractNo ?? doc.contract_no ?? '',
  contractName: doc.contractName ?? doc.contract_name ?? '',
  company: doc.company || '',
  receiverName: doc.receiverName ?? doc.receiver_name ?? '',
  phone: doc.phone || '',
  address: doc.address || '',
  sendDate: doc.sendDate ?? doc.send_date ?? '',
  receiveDate: doc.receiveDate ?? doc.receive_date ?? '',
  docStatus: doc.docStatus ?? doc.doc_status ?? '',
  side: doc.side || '',
  contractValue: Number(doc.contractValue ?? doc.contract_value ?? 0),
  prepayPercent: Number(doc.prepayPercent ?? doc.prepay_percent ?? 0),
  prepayAmount: Number(doc.prepayAmount ?? doc.prepay_amount ?? 0),
  paymentStatus: doc.paymentStatus ?? doc.payment_status ?? '',
  isCompleted: !!(doc.isCompleted ?? doc.is_completed ?? false),
  notes: doc.notes || '',
  fileUrls: doc.fileUrls ?? doc.file_urls ?? [],
  docType: doc.docType ?? doc.doc_type ?? 'Giao',
  updatedBy: doc.updatedBy ?? doc.updated_by ?? undefined,
  updatedAt: doc.updatedAt ?? doc.updated_at ?? undefined,
});

let tasksFetchInFlight: Promise<void> | null = null;
let lastGlobalTasksFetchAt = 0;
let notificationsFetchInFlight: Promise<void> | null = null;
let directMessagesFetchInFlight: Promise<void> | null = null;
let engineersFetchInFlight: Promise<void> | null = null;
let lastEngineersSyncAt = 0;

export const getDocumentChildren = (tracks: DocumentTrack[], parentId: string): DocumentTrack[] =>
  (tracks || [])
    .filter((t) => t.parentId === parentId)
    .sort((a, b) => {
      const ba = a.batchNo != null ? Number(a.batchNo) : Number.MAX_SAFE_INTEGER;
      const bb = b.batchNo != null ? Number(b.batchNo) : Number.MAX_SAFE_INTEGER;
      if (ba !== bb) return ba - bb;
      return new Date(a.createdAt || a.sendDate || 0).getTime() - new Date(b.createdAt || b.sendDate || 0).getTime();
    });

export const getDocumentRollup = (
  parent: DocumentTrack,
  tracks: DocumentTrack[]
): {
  childCount: number;
  contractAmount: number;
  issued: number;
  paid: number;
  remaining: number;
  beforeTax: number;
  vat: number;
  actualRevenue: number;
  effectiveDueDate: string | null;
} => {
  const children = getDocumentChildren(tracks, parent.id);
  const contractAmount = Number(parent.approvedAmount ?? parent.totalAmount ?? parent.contractValue ?? 0) || 0;
  const parentVatRate = parent.vatRate ?? 10;
  const parentBeforeTax =
    parent.beforeTaxAmount ?? (contractAmount > 0 ? Math.round(contractAmount / (1 + parentVatRate / 100)) : 0);
  const parentVat = parent.vatAmount ?? Math.max(0, contractAmount - parentBeforeTax);

  if (children.length === 0) {
    const paid = Number(parent.paidAmount ?? parent.prepayAmount ?? 0) || 0;
    const actualRevenue = parent.isSettled
      ? Number(parent.actualRevenue ?? paid)
      : parent.actualRevenue != null
      ? Number(parent.actualRevenue)
      : parent.acceptedAmount && parent.acceptedAmount > 0
      ? Number(parent.acceptedAmount)
      : paid;
    const remaining = parent.isSettled ? 0 : Math.max(0, contractAmount - paid);
    return {
      childCount: 0,
      contractAmount,
      issued: contractAmount,
      paid,
      remaining,
      beforeTax: parentBeforeTax,
      vat: parentVat,
      actualRevenue,
      effectiveDueDate: parent.dueDate || null,
    };
  }

  let issued = 0;
  let paid = 0;
  let beforeTax = 0;
  let vat = 0;
  let actualRevenue = 0;
  let nearestDue: string | null = null;

  children.forEach((c) => {
    const cVal = Number(c.approvedAmount ?? c.totalAmount ?? c.contractValue ?? 0) || 0;
    const cVatRate = c.vatRate ?? 10;
    const cBefore = c.beforeTaxAmount ?? (cVal > 0 ? Math.round(cVal / (1 + cVatRate / 100)) : 0);
    const cVat = c.vatAmount ?? Math.max(0, cVal - cBefore);
    const cPaid = Number(c.paidAmount ?? c.prepayAmount ?? 0) || 0;
    const cRev = c.isSettled
      ? Number(c.actualRevenue ?? cPaid)
      : c.actualRevenue != null
      ? Number(c.actualRevenue)
      : c.acceptedAmount && c.acceptedAmount > 0
      ? Number(c.acceptedAmount)
      : cPaid;

    issued += cVal;
    paid += cPaid;
    beforeTax += cBefore;
    vat += cVat;
    actualRevenue += cRev;

    const cDone =
      c.isCompleted ||
      c.isSettled ||
      c.docStatus === 'Hủy' ||
      c.docStatus === 'Đã hoàn thành' ||
      c.docStatus === 'Hoàn thành';
    if (!cDone && c.dueDate && c.dueDate.trim()) {
      const dStr = c.dueDate.trim().slice(0, 10);
      if (!nearestDue || dStr < nearestDue) {
        nearestDue = dStr;
      }
    }
  });

  const baseForRemaining = contractAmount > 0 ? contractAmount : issued;
  const remaining = parent.isSettled ? 0 : Math.max(0, baseForRemaining - paid);

  return {
    childCount: children.length,
    contractAmount,
    issued,
    paid,
    remaining,
    beforeTax,
    vat,
    actualRevenue,
    effectiveDueDate: nearestDue || parent.dueDate || null,
  };
};

const stripDocMetaNotes = (raw?: string) =>
  String(raw || '')
    .replace(/\[STATUS:[^\]]+\]/g, '')
    .replace(/\[FLOW:(?:input|output)\]/gi, '')
    .replace(/\[TAX:[^\]]+\]/gi, '')
    .trim();

export const useRealtimeStore = create<RealtimeStoreState>((set, get) => {
  let channel: BroadcastChannel | null = null;
  if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
    channel = new BroadcastChannel('buildcore_excel_events');
    channel.onmessage = (event: MessageEvent) => {
      if (event.data?.type === 'SYNC_STATE') {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) {
          try {
            const parsed = JSON.parse(raw);
            const parsedEngineersAt = Number(parsed?.engineersUpdatedAt || 0);
            const shouldApplyEngineers =
              Array.isArray(parsed?.engineers) && parsedEngineersAt > lastEngineersSyncAt;

            const nextFromStorage: Partial<RealtimeStoreState> = {};
            if (Array.isArray(parsed?.projects)) nextFromStorage.projects = parsed.projects;
            if (Array.isArray(parsed?.notifications)) nextFromStorage.notifications = parsed.notifications;
            if (Array.isArray(parsed?.documentTracks)) nextFromStorage.documentTracks = parsed.documentTracks;
            if (shouldApplyEngineers) {
              lastEngineersSyncAt = parsedEngineersAt;
              nextFromStorage.engineers = parsed.engineers;
            }
            if (Object.keys(nextFromStorage).length > 0) {
              set(nextFromStorage);
            }
            if (shouldApplyEngineers) {
              const authStore = useAuthStore.getState();
              const currentUser = authStore.user;
              if (currentUser) {
                const matchedEngineer = parsed.engineers.find(
                  (e: any) =>
                    (e.id && e.id === currentUser.id) ||
                    (e.email && currentUser.email && e.email.toLowerCase() === currentUser.email.toLowerCase()) ||
                    (e.username && currentUser.username && e.username.toLowerCase() === currentUser.username.toLowerCase())
                );
                if (matchedEngineer) {
                  if (matchedEngineer.isLocked || matchedEngineer.is_locked) {
                    authStore.logout();
                    window.location.href = '/login';
                    return;
                  }
                  const updatedUser = {
                    ...currentUser,
                    id: matchedEngineer.id || currentUser.id,
                    companyId: matchedEngineer.companyId || matchedEngineer.company_id || currentUser.companyId,
                    companyRole: matchedEngineer.companyRole || matchedEngineer.company_role || currentUser.companyRole,
                    projectCodes: matchedEngineer.projectCodes || matchedEngineer.project_codes || [],
                    permissions: matchedEngineer.permissions || currentUser.permissions,
                    role: mapEngineerAuthRole(
                      matchedEngineer.role,
                      matchedEngineer.companyRole || matchedEngineer.company_role || currentUser.companyRole,
                      currentUser.role
                    ),
                    name: matchedEngineer.name || currentUser.name,
                    title: matchedEngineer.title || currentUser.title,
                  };
                  authStore.updateUser(updatedUser);
                }
              }
            }
          } catch (err) {
            console.error('[BroadcastChannel] parse error', err);
          }
        }
        // Refetch latest notifications and tasks across local tabs
        get().fetchNotifications();
        get().fetchTasks(undefined);
      }
    };
  }

  let persistTimer: ReturnType<typeof setTimeout> | null = null;
  let pendingPersistPayload: Record<string, any> | null = null;

  const flushPersistStorage = (immediate = false) => {
    if (!pendingPersistPayload) return;
    const payload = pendingPersistPayload;
    pendingPersistPayload = null;
    const write = () => {
      try {
        try {
          const existingRaw = localStorage.getItem(STORAGE_KEY);
          if (existingRaw) {
            const existing = JSON.parse(existingRaw);
            const existingEngAt = Number(existing?.engineersUpdatedAt || 0);
            const payloadEngAt = Number(payload?.engineersUpdatedAt || 0);
            if (Array.isArray(existing?.engineers) && existingEngAt > payloadEngAt) {
              payload.engineers = existing.engineers;
              payload.engineersUpdatedAt = existingEngAt;
            }
          }
        } catch {}
        localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
        channel?.postMessage({ type: 'SYNC_STATE' });
      } catch (e) {
        console.warn('[Storage] Skipped localStorage write to prevent quota crash:', e);
      }
    };
    if (immediate) {
      write();
    } else if (typeof window !== 'undefined' && typeof (window as any).requestIdleCallback === 'function') {
      (window as any).requestIdleCallback(write, { timeout: 2000 });
    } else {
      setTimeout(write, 0);
    }
  };

  const persistAndNotify = (newState: Partial<RealtimeStoreState>) => {
    const current = get();
    if (newState.engineers !== undefined) {
      lastEngineersSyncAt = Math.max(lastEngineersSyncAt + 1, Date.now());
    }
    // Only persist lightweight session keys to localStorage to prevent QuotaExceeded / OOM renderer crash
    pendingPersistPayload = {
      projects: newState.projects !== undefined ? newState.projects : current.projects,
      notifications: newState.notifications !== undefined ? newState.notifications : current.notifications,
      engineers: newState.engineers !== undefined ? newState.engineers : current.engineers,
      documentTracks: newState.documentTracks !== undefined ? newState.documentTracks : current.documentTracks,
      engineersUpdatedAt: lastEngineersSyncAt,
    };

    if (persistTimer) {
      clearTimeout(persistTimer);
      persistTimer = null;
    }

    if (newState.engineers !== undefined || newState.documentTracks !== undefined) {
      // Ghi ngay lập tức khi danh sách nhân sự hoặc hồ sơ thay đổi để tránh F5 đọc phải cache cũ
      flushPersistStorage(true);
    } else {
      persistTimer = setTimeout(() => {
        persistTimer = null;
        flushPersistStorage(false);
      }, 1500);
    }

    try {
      broadcastRealtimeSync();
    } catch (e) {
      console.warn('[Storage] Skipped broadcast notify:', e);
    }
  };

  const loadSavedState = () => {
    try {
      const raw = typeof window !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null;
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  };
  const savedState = loadSavedState();

  const mergeAndDiffDocumentTracks = (documentTracks: any[]) => {
    const currentLocal = get().documentTracks || [];
    const localMap = new Map(currentLocal.map(d => [d.id, d]));

    const mergedFetched = documentTracks.map(fetched => {
      const local = localMap.get(fetched.id);
      if (!local) return fetched;
      // Merge fetched record with local state, giving priority to fetched data from server
      return {
        ...local,
        ...fetched,
        // Only fallback to local if fetched value is strictly empty string/undefined
        contractNo: fetched.contractNo || local.contractNo || '',
        contractName: fetched.contractName || local.contractName || '',
        projectCode: fetched.projectCode || local.projectCode || '',
        company: fetched.company || local.company || '',
        receiverName: fetched.receiverName || local.receiverName || '',
        phone: fetched.phone || local.phone || '',
        address: fetched.address || local.address || '',
        sendDate: fetched.sendDate || local.sendDate || '',
        receiveDate: fetched.receiveDate || local.receiveDate || '',
        dueDate: fetched.dueDate || local.dueDate || '',
        remindDays: fetched.remindDays ?? local.remindDays ?? 3,
        docStatus: fetched.docStatus || local.docStatus || 'Chưa ký',
        paymentStatus: fetched.paymentStatus || local.paymentStatus || 'Chưa thanh toán',
        contractValue: fetched.contractValue ?? fetched.totalAmount ?? local.contractValue ?? 0,
        prepayPercent: fetched.prepayPercent ?? local.prepayPercent ?? 0,
        prepayAmount: fetched.prepayAmount ?? fetched.paidAmount ?? local.prepayAmount ?? 0,
        totalAmount: fetched.totalAmount ?? fetched.contractValue ?? local.totalAmount ?? local.contractValue ?? 0,
        paidAmount: fetched.paidAmount ?? fetched.prepayAmount ?? local.paidAmount ?? local.prepayAmount ?? 0,
        parentId: fetched.parentId !== undefined ? fetched.parentId : (local.parentId ?? null),
        batchNo: fetched.batchNo !== undefined ? fetched.batchNo : (local.batchNo ?? null),
        vatRate: fetched.vatRate ?? local.vatRate,
        beforeTaxAmount: fetched.beforeTaxAmount ?? local.beforeTaxAmount,
        vatAmount: fetched.vatAmount ?? local.vatAmount,
        isCompleted: fetched.isCompleted !== undefined ? fetched.isCompleted : local.isCompleted,
        docType: fetched.docType || local.docType || 'Giao',
        side: fetched.side || local.side || 'Bên trả',
        fileUrls: (fetched.fileUrls && fetched.fileUrls.length > 0) ? fetched.fileUrls : (local.fileUrls || []),
        notes: stripDocMetaNotes(fetched.notes || local.notes || ''),
        createdById: fetched.createdById || local.createdById || '',
        createdByName: fetched.createdByName || local.createdByName || '',
        updatedBy: fetched.updatedBy || local.updatedBy || '',
        updatedAt: fetched.updatedAt || local.updatedAt || '',
      };
    });

    // Only keep truly pending temporary optimistic items created in the last 15 seconds
    const fetchedIds = new Set(documentTracks.map(d => d.id));
    const now = Date.now();
    const pendingOptimisticDocs = currentLocal.filter(d => {
      if (fetchedIds.has(d.id)) return false;
      const isTempId = d.id.startsWith('doc-') || d.id.startsWith('temp-') || d.id.startsWith('local-');
      if (!isTempId) return false;
      const idTimestamp = Number(d.id.replace(/\D/g, ''));
      return Number.isFinite(idTimestamp) && (now - idTimestamp < 15000);
    });

    const merged = [...mergedFetched, ...pendingOptimisticDocs];
    const filteredDocs = filterByProject(merged, 'projectCode');

    const isDocEqual =
      currentLocal.length === filteredDocs.length &&
      currentLocal.every((doc, i) => {
        const other = filteredDocs[i];
        return (
          Boolean(other) &&
          doc.id === other.id &&
          doc.updatedAt === other.updatedAt &&
          doc.docStatus === other.docStatus &&
          doc.paymentStatus === other.paymentStatus &&
          doc.contractNo === other.contractNo &&
          doc.contractName === other.contractName &&
          doc.company === other.company &&
          doc.notes === other.notes &&
          doc.contractValue === other.contractValue &&
          doc.prepayAmount === other.prepayAmount &&
          doc.totalAmount === other.totalAmount &&
          doc.paidAmount === other.paidAmount &&
          (doc.parentId ?? null) === (other.parentId ?? null) &&
          (doc.batchNo ?? null) === (other.batchNo ?? null) &&
          doc.docType === other.docType &&
          doc.side === other.side &&
          doc.isCompleted === other.isCompleted &&
          (doc.fileUrls?.length || 0) === (other.fileUrls?.length || 0)
        );
      });

    const patch: any = {};
    if (!isDocEqual) {
      patch.documentTracks = filteredDocs;
    }
    const currentNotifs = get().notifications || [];
    const docDueNotifs = generateDocumentDueNotifications(filteredDocs, currentNotifs);
    if (docDueNotifs.length > 0) {
      patch.notifications = [...docDueNotifs, ...currentNotifs];
    }
    return patch;
  };

  return {
    lastMutationTime: 0,
    markMutation: () => set({ lastMutationTime: Date.now() }),
    isFetchingProjects: true, // default to true
    isFetchingTasks: (savedState.tasks || []).length === 0,
    projects: savedState.projects || [],
    tasks: savedState.tasks || [],
    materials: savedState.materials || inventorySeed.materials,
    issues: savedState.issues || [],
    engineers: savedState.engineers || [],
    notifications: (() => {
      const rawNotifs: NotificationItem[] = savedState.notifications || [];
      const seen = new Set<string>();
      const cleanList: NotificationItem[] = [];
      rawNotifs.forEach(n => {
        const cleanTitle = (n.title || '').replace(/[\u{1F300}-\u{1F9FF}]|[\u{2600}-\u{26FF}]/gu, '').trim();
        const key = `${cleanTitle}:::${n.message}`;
        if (!seen.has(key)) {
          seen.add(key);
          cleanList.push({ ...n, title: cleanTitle });
        }
      });
      return cleanList;
    })(),
    activityLogs: savedState.activityLogs || [],
    inventoryTransactions: savedState.inventoryTransactions || inventorySeed.inventoryTransactions,
    materialPlans: savedState.materialPlans || [],
    purchasingPlans: savedState.purchasingPlans || [],
    expenses: savedState.expenses || [],
    laborPayrolls: savedState.laborPayrolls || [],
    documentTracks: savedState.documentTracks || [],
    fieldLogs: savedState.fieldLogs || [],
    directMessages: [],

    fetchDirectMessages: async () => {
      if (directMessagesFetchInFlight) return directMessagesFetchInFlight;
      directMessagesFetchInFlight = (async () => {
        try {
          if (!(await hasValidAuthSession())) return;
          const directMessages = await api.directMessages.getAll();
          set({ directMessages });
        } catch (e) {
          console.error('Failed to fetch direct messages', e);
          void recoverOrForceLogoutOnAuthError(e);
        }
      })().finally(() => {
        directMessagesFetchInFlight = null;
      });
      return directMessagesFetchInFlight;
    },

    sendDirectMessage: async (msg) => {
      const tempId = `temp-${Date.now()}-${Math.random().toString(36).substring(7)}`;
      const tempMsg: DirectMessage = {
        id: tempId,
        senderId: msg.senderId,
        senderName: msg.senderName,
        senderAvatar: msg.senderAvatar,
        receiverId: msg.receiverId,
        projectCode: msg.projectCode,
        content: msg.content,
        fileUrl: msg.fileUrl,
        fileType: msg.fileType,
        fileName: msg.fileName,
        createdAt: new Date().toISOString(),
        readBy: [msg.senderId],
      };

      // Optimistic update: Cập nhật ngay tin nhắn lên UI tức thì (0ms delay)
      set(state => ({
        directMessages: [...state.directMessages, tempMsg]
      }));

      try {
        const newMsg = await api.directMessages.sendMessage(msg);
        set(state => ({
          directMessages: state.directMessages.map(m => m.id === tempId ? newMsg : m)
        }));
        broadcastRealtimeSync('direct_messages');

        // Bắn Push Notification đến thiết bị di động (kể cả khi đã tắt app)
        try {
          const sName = msg.senderName || 'Đồng nghiệp';
          const pTag = msg.projectCode ? `[${msg.projectCode}] ` : '';
          const preview = msg.fileUrl
            ? (msg.fileType === 'image' ? '[Hình ảnh]' : (msg.fileName ? `[Tệp: ${msg.fileName}]` : '[Tệp đính kèm]'))
            : (msg.content || 'Đã gửi một tin nhắn.');
          const targetUsers = msg.receiverId ? [msg.receiverId] : [];
          if (targetUsers.length > 0) {
            pushToUsers(targetUsers, `Tin nhắn mới: ${pTag}${sName}`, preview, {
              type: 'direct_message',
              senderId: msg.senderId,
              receiverId: msg.receiverId,
            }).catch(() => {});
          }
        } catch {}
      } catch (e) {
        console.error('Failed to send direct message', e);
        set(state => ({
          directMessages: state.directMessages.filter(m => m.id !== tempId)
        }));
        throw e;
      }
    },

    markDirectMessageRead: async (messageId, userId) => {
      try {
        await api.directMessages.markAsRead(messageId, userId);
        set(state => ({
          directMessages: state.directMessages.map(m => {
            if (m.id === messageId) {
              const currentRead = Array.isArray(m.readBy) ? m.readBy : [];
              if (!currentRead.includes(userId)) {
                return { ...m, readBy: [...currentRead, userId] };
              }
            }
            return m;
          })
        }));
      } catch (e) {
        console.error('Failed to mark message as read', e);
      }
    },

    fetchProjects: async () => {
      try {
        if (!(await hasValidAuthSession())) return;
        if (get().projects.length === 0) {
          set({ isFetchingProjects: true });
        }
        const projects = await api.projects.getAll();
        set({ projects: Array.isArray(projects) ? projects : [], isFetchingProjects: false });
      } catch (e) {
        console.error('Failed to fetch projects', e);
        set({ isFetchingProjects: false });
        void recoverOrForceLogoutOnAuthError(e);
      }
    },

    fetchTasks: async (projectId) => {
      const code = resolveProjectCode(projectId, get().projects);
      const isGlobalFetch = !code;
      if (isGlobalFetch) {
        if (tasksFetchInFlight) return tasksFetchInFlight;
        const now = Date.now();
        if (
          now - lastGlobalTasksFetchAt < 15000 &&
          get().tasks.length > 0 &&
          get().lastMutationTime < lastGlobalTasksFetchAt
        ) {
          return;
        }
      }

      const run = (async () => {
        if (!(await hasValidAuthSession())) return;
        const fetchStartTime = Date.now();
        set({ isFetchingTasks: true });
        try {
          const tasks = await api.tasks.getAll(code);
          const currentTasksMap = new Map(get().tasks.map(t => [t.id, t]));
          const mergedTasks = filterByProject(tasks, 'projectCode').map((t: any) => {
            const existing = currentTasksMap.get(t.id);
            return {
              ...t,
              updatedBy: t.updatedBy || existing?.updatedBy,
              updatedAt: t.updatedAt || existing?.updatedAt,
            };
          });
          // Bảo vệ: không ghi đè nếu có mutation trong vòng 5 giây gần nhất
          const mutationGuard = get().lastMutationTime + 5000;
          if (mutationGuard > fetchStartTime) {
            console.log('[Realtime] Skipping tasks overwrite because local mutation occurred recently');
          } else {
            const currentTasks = get().tasks || [];
            const nextTasks = code
              ? [
                  ...currentTasks.filter(
                    (t) => String(t.projectCode || '').trim().toLowerCase() !== code.trim().toLowerCase()
                  ),
                  ...mergedTasks,
                ]
              : mergedTasks;
            const isTasksEqual = currentTasks.length === nextTasks.length &&
              currentTasks.every((t, i) => 
                t.id === nextTasks[i]?.id && 
                t.status === nextTasks[i]?.status && 
                t.progress === nextTasks[i]?.progress && 
                t.notes === nextTasks[i]?.notes &&
                t.issue === nextTasks[i]?.issue &&
                t.updatedAt === nextTasks[i]?.updatedAt
              );

            const currentNotifs = get().notifications || [];
            const taskDueNotifs = generateTaskDueNotifications(nextTasks, currentNotifs);
            if (taskDueNotifs.length > 0) {
              const nextNotifs = [...taskDueNotifs, ...currentNotifs];
              set({ tasks: nextTasks, notifications: nextNotifs });
              persistAndNotify({ tasks: nextTasks, notifications: nextNotifs });
            } else if (!isTasksEqual) {
              set({ tasks: nextTasks });
            }
          }
        } catch (e) {
          console.error('Failed to fetch tasks', e);
          void recoverOrForceLogoutOnAuthError(e);
        } finally {
          set({ isFetchingTasks: false });
        }
      })();

      if (isGlobalFetch) {
        tasksFetchInFlight = run.finally(() => {
          tasksFetchInFlight = null;
          lastGlobalTasksFetchAt = Date.now();
        });
        return tasksFetchInFlight;
      }
      return run;
    },

    fetchMaterials: async (projectId) => {
      try {
        if (!(await hasValidAuthSession())) return;
        const code = resolveProjectCode(projectId, get().projects);
        const [materials, inventoryTransactions] = await Promise.all([
          api.materials.getAll(code),
          api.materials.getTransactions(),
        ]);
        const currentLocal = get().materials || [];
        let fetchedMats = Array.isArray(materials) ? materials : [];
        
        // Merge remote materials with any local materials that haven't been synced or fetched yet
        const remoteIds = new Set(fetchedMats.map((m: any) => m.id));
        const remoteCodes = new Set(fetchedMats.map((m: any) => `${m.projectCode || 'COMPANY'}:::${(m.code || '').toLowerCase()}`));
        
        const unsyncedLocal = currentLocal.filter(m => 
          !remoteIds.has(m.id) && !remoteCodes.has(`${m.projectCode || 'COMPANY'}:::${(m.code || '').toLowerCase()}`)
        );

        let merged = mergeMaterialsWithSeed([...unsyncedLocal, ...fetchedMats], projectId);
        merged = filterByProject(merged, 'projectCode');
        set({
          materials: merged,
          inventoryTransactions: Array.isArray(inventoryTransactions) ? inventoryTransactions : get().inventoryTransactions,
        });
      } catch (e) {
        console.error('Failed to fetch materials', e);
        if (get().materials.length === 0) {
          set({ materials: seedMaterialsForProject(projectId) });
        }
      }
    },

    fetchIssues: async (projectId) => {
      try {
        if (!(await hasValidAuthSession())) return;
        const code = resolveProjectCode(projectId, get().projects);
        const issues = await api.issues.getAll(code);
        set({ issues: filterByProject(issues, 'projectCode') });
      } catch (e) {
        console.error('Failed to fetch issues', e);
        void recoverOrForceLogoutOnAuthError(e);
      }
    },

    fetchEngineers: async () => {
      if (engineersFetchInFlight) return engineersFetchInFlight;
      engineersFetchInFlight = (async () => {
        try {
          if (!(await hasValidAuthSession())) return;
          const rawEngineers = await api.engineers.getAll();
          const engineers = rawEngineers.map((e: any) => {
            const codes = e.projectCodes || e.project_codes || [];
            const uniqueCodes = Array.from(new Set(Array.isArray(codes) ? codes : []));
            return { ...e, projectCodes: uniqueCodes };
          });

          set({ engineers });
          persistAndNotify({ engineers });

          // Sync authStore if the logged-in user is updated
          const authStore = useAuthStore.getState();
          const currentUser = authStore.user;
          if (currentUser) {
            const matchedEngineer = engineers.find(
              (e: any) =>
                (e.email && e.email.toLowerCase() === currentUser.email?.toLowerCase()) ||
                (e.username && e.username.toLowerCase() === currentUser.username?.toLowerCase())
            );
            if (matchedEngineer) {
              // Log the user out immediately if their account was locked by an Admin
              if (matchedEngineer.isLocked || matchedEngineer.is_locked) {
                authStore.logout();
                window.location.href = '/login';
                return;
              }

              const updatedUser = {
                ...currentUser,
                id: matchedEngineer.id || currentUser.id,
                companyId: matchedEngineer.companyId || matchedEngineer.company_id || currentUser.companyId,
                companyRole: matchedEngineer.companyRole || matchedEngineer.company_role || currentUser.companyRole,
                projectCodes: matchedEngineer.projectCodes || [],
                permissions: matchedEngineer.permissions || currentUser.permissions,
                role: mapEngineerAuthRole(
                  matchedEngineer.role,
                  matchedEngineer.companyRole || matchedEngineer.company_role || currentUser.companyRole,
                  currentUser.role
                ),
                name: matchedEngineer.name || currentUser.name,
                title: matchedEngineer.title || currentUser.title,
              };

              // Only update if there's an actual change in projectCodes, permissions or role to avoid infinite loops
              if (JSON.stringify(currentUser.projectCodes) !== JSON.stringify(updatedUser.projectCodes) ||
                  JSON.stringify(currentUser.permissions) !== JSON.stringify(updatedUser.permissions) ||
                  currentUser.role !== updatedUser.role) {
                authStore.updateUser(updatedUser);
              }
            }
          }
        } catch (e) {
          console.error('Failed to fetch engineers', e);
          void recoverOrForceLogoutOnAuthError(e);
        }
      })().finally(() => {
        engineersFetchInFlight = null;
      });
      return engineersFetchInFlight;
    },

    fetchActivityLogs: async () => {
      try {
        if (!(await hasValidAuthSession())) return;
        const activityLogs = await api.activityLogs.getAll();
        set({ activityLogs });
      } catch (e) {
        console.error('Failed to fetch activity logs', e);
        void recoverOrForceLogoutOnAuthError(e);
      }
    },

    fetchFieldLogs: async () => {
      try {
        if (!(await hasValidAuthSession())) return;
        const fieldLogs = await api.fieldLogs.getAll();
        set({ fieldLogs: filterByProject(fieldLogs, 'projectCode') });
      } catch (e) {
        console.error('Failed to fetch field logs', e);
        void recoverOrForceLogoutOnAuthError(e);
      }
    },

    fetchDocumentTracks: async () => {
      try {
        if (!(await hasValidAuthSession())) return;
        const documentTracks = await api.accounting.getDocumentTracks();
        if (!Array.isArray(documentTracks)) return;
        const patch = mergeAndDiffDocumentTracks(documentTracks);
        if (Object.keys(patch).length > 0) {
          set(patch);
          persistAndNotify(patch);
        }
      } catch (e) {
        console.error('[Accounting] Failed document_tracks', e);
        void recoverOrForceLogoutOnAuthError(e);
      }
    },

    fetchAccounting: async (force: boolean = false) => {
        if (!(await hasValidAuthSession())) return;
        const now = Date.now();
        const hasCriticalData = (get().materialPlans.length > 0 || get().purchasingPlans.length > 0);
        const lastFetch = (window as any).__lastAccountingFetchAt || 0;
        const hasRecentMutation = now - (get().lastMutationTime || 0) < 10000;
        if (hasCriticalData && !hasRecentMutation && (!force || now - lastFetch < 180000)) {
          return;
        }
        (window as any).__lastAccountingFetchAt = now;

      const fetchStartTime = now;
      const nextState: any = {};

      // Tải từng bảng độc lập để 1 bảng lỗi không ảnh hưởng bảng khác
      try {
        const materialPlans = await api.accounting.getMaterialPlans();
        const currentMaterialPlans = get().materialPlans || [];
        const mutationGuardMP = get().lastMutationTime + 5000;
        if (mutationGuardMP > fetchStartTime) {
          console.log('[Realtime] Skipping materialPlans overwrite because local mutation occurred recently');
        } else if (Array.isArray(materialPlans)) {
          const normalized = materialPlans.map(normalizeMaterialPlan);
          const remoteIds = new Set(normalized.map(m => m.id));
          const unsynced = currentMaterialPlans.filter(m => !remoteIds.has(m.id) && (m.id.startsWith('mat-') || m.id.startsWith('temp-') || m.id.startsWith('plan-')));
          const merged = [...normalized, ...unsynced];
          const filtered = filterByProject(merged, 'projectCode');
          if (filtered.length > 0 || materialPlans.length > 0 || currentMaterialPlans.length === 0) {
            nextState.materialPlans = filtered;
          }
        }
        console.log('[Accounting] Loaded material_plans:', materialPlans?.length || 0);
      } catch (e) { console.error('[Accounting] Failed material_plans', e); }

      try {
        const purchasingPlans = await api.accounting.getPurchasings();
        const currentPurchasingPlans = get().purchasingPlans || [];
        const mutationGuardPP = get().lastMutationTime + 5000;
        if (mutationGuardPP > fetchStartTime) {
          console.log('[Realtime] Skipping purchasingPlans overwrite because local mutation occurred recently');
        } else if (Array.isArray(purchasingPlans)) {
          const normalized = purchasingPlans.map(normalizePurchasingPlan);
          const remoteIds = new Set(normalized.map(p => p.id));
          const unsynced = currentPurchasingPlans.filter(p => !remoteIds.has(p.id) && (p.id.startsWith('pur-') || p.id.startsWith('temp-') || p.id.startsWith('plan-')));
          const merged = [...normalized, ...unsynced];
          const filtered = filterByProject(merged, 'projectCode');
          if (filtered.length > 0 || purchasingPlans.length > 0 || currentPurchasingPlans.length === 0) {
            nextState.purchasingPlans = filtered;
          }
        }
        console.log('[Accounting] Loaded purchasing_plans:', purchasingPlans?.length || 0);
      } catch (e) { console.error('[Accounting] Failed purchasing_plans', e); }

      try {
        const expenses = await api.accounting.getExpenses();
        console.log('[Expenses] getExpenses() count:', expenses?.length, 'sample:', expenses?.slice(0, 2));
        const currentExpenses = get().expenses || [];
        if (Array.isArray(expenses)) {
          const remoteIds = new Set(expenses.map(e => e.id));
          const unsynced = currentExpenses.filter(e => !remoteIds.has(e.id) && (e.id.startsWith('exp-') || e.id.startsWith('temp-')));
          const merged = [...expenses, ...unsynced];
          const filtered = filterByProject(merged, 'projectCode');
          console.log('[Expenses] after filterByProject:', filtered.length);
          if (filtered.length > 0 || expenses.length > 0 || currentExpenses.length === 0) {
            nextState.expenses = filtered;
          }
        }
      } catch (e) { console.error('[Accounting] Failed expenses', e); }

      try {
        const laborPayrolls = await api.accounting.getLaborPayrolls();
        const currentLabor = get().laborPayrolls || [];
        if (Array.isArray(laborPayrolls)) {
          const remoteIds = new Set(laborPayrolls.map(l => l.id));
          const unsynced = currentLabor.filter(l => !remoteIds.has(l.id) && (l.id.startsWith('lab-') || l.id.startsWith('temp-')));
          const merged = [...laborPayrolls, ...unsynced];
          const filtered = filterByProject(merged, 'projectCode');
          if (filtered.length > 0 || laborPayrolls.length > 0 || currentLabor.length === 0) {
            nextState.laborPayrolls = filtered;
          }
        }
      } catch (e) { console.error('[Accounting] Failed labor_payrolls', e); }

      try {
        const documentTracks = await api.accounting.getDocumentTracks();
        if (Array.isArray(documentTracks)) {
          Object.assign(nextState, mergeAndDiffDocumentTracks(documentTracks));
        }
      } catch (e) { console.error('[Accounting] Failed document_tracks', e); }

      if (Object.keys(nextState).length > 0) {
        set(nextState);
        // Only persist if data actually changed
        if (nextState.documentTracks || nextState.notifications) {
          persistAndNotify(nextState);
        }
      }
    },

    addTask: async (taskData) => {
      await ensureWriteAuthSession();
      try {
        const createdTask = await api.tasks.create(taskData);
        set((state) => {
          const nextTasks = [createdTask, ...state.tasks];
          const nextProjects = recalculateProjectsFromTasks(state.projects, nextTasks, [createdTask.projectCode]);
          persistAndNotify({ tasks: nextTasks, projects: nextProjects });
          return { tasks: nextTasks, projects: nextProjects };
        });
        get().logActivity('Đã tạo thủ công hạng mục công việc: ' + createdTask.name, createdTask.projectName || createdTask.projectCode);

        return createdTask.id;
      } catch (e) {
        console.error('Failed to add task', e);
        return undefined;
      }
    },

    addTasksBatch: async (batchData) => {
      await ensureWriteAuthSession();
      try {
        const createdTasks = await api.tasks.createBatch(batchData);
        set((state) => {
          const nextTasks = [...createdTasks, ...state.tasks];
          const changedProjectCodes = Array.from(new Set(createdTasks.map((task: any) => task.projectCode)));
          const nextProjects = recalculateProjectsFromTasks(state.projects, nextTasks, changedProjectCodes);
          persistAndNotify({ tasks: nextTasks, projects: nextProjects });
          return { tasks: nextTasks, projects: nextProjects };
        });
        if (createdTasks.length > 0) {
          get().logActivity(`Đã nhập khẩu ${createdTasks.length} hạng mục công việc từ file Excel`, createdTasks[0].projectName || 'Tiến độ', 'Excel Sync');
        }
      } catch (e: any) {
        console.error('Failed to add tasks batch', e);
        alert('Lỗi DB khi lưu Công việc: ' + (e.message || JSON.stringify(e)));
      }
    },

    updateTask: async (id, updatedFields) => {
      await ensureWriteAuthSession();
      get().markMutation();
      const existingTask = get().tasks.find(t => t.id === id);
      const audit = getAuditFields();
      const fieldsWithAudit = {
        updatedBy: audit.updatedBy,
        updatedAt: audit.updatedAt,
        ...(existingTask?.notes !== undefined && updatedFields.notes === undefined ? { notes: existingTask.notes } : {}),
        followerIds: updatedFields.followerIds !== undefined ? updatedFields.followerIds : existingTask?.followerIds,
        followerNames: updatedFields.followerNames !== undefined ? updatedFields.followerNames : existingTask?.followerNames,
        ...updatedFields,
      };

      // Optimistic update
      set((state) => {
        const nextTasks = state.tasks.map((t) => (t.id === id ? { ...t, ...fieldsWithAudit } : t));
        const nextProjects = recalculateProjectsFromTasks(state.projects, nextTasks, state.tasks.find(t=>t.id===id)?.projectCode ? [state.tasks.find(t=>t.id===id)!.projectCode] : []);
        persistAndNotify({ tasks: nextTasks, projects: nextProjects });
        return { tasks: nextTasks, projects: nextProjects };
      });
      try {
        const updatedTask = await api.tasks.update(id, fieldsWithAudit);
        const mergedTask = {
          ...updatedTask,
          assignerId: updatedTask.assignerId || existingTask?.assignerId,
          assignerName: updatedTask.assignerName || existingTask?.assignerName,
          updatedBy: updatedTask.updatedBy || audit.updatedBy,
          updatedAt: updatedTask.updatedAt || audit.updatedAt,
        };
        set((state) => {
          const nextTasks = state.tasks.map((t) => (t.id === id ? mergedTask : t));
          const nextProjects = recalculateProjectsFromTasks(state.projects, nextTasks, [mergedTask.projectCode]);
          persistAndNotify({ tasks: nextTasks, projects: nextProjects });
          return { tasks: nextTasks, projects: nextProjects };
        });
        const changes: string[] = [];
        if (existingTask) {
          if (updatedFields.name !== undefined && updatedFields.name !== existingTask.name) changes.push(`Tên: "${existingTask.name || ''}" -> "${updatedFields.name || ''}"`);
          if (updatedFields.stt !== undefined && updatedFields.stt !== existingTask.stt) changes.push(`STT: "${existingTask.stt || ''}" -> "${updatedFields.stt || ''}"`);
          if (updatedFields.status !== undefined && updatedFields.status !== existingTask.status) changes.push(`Trạng thái: "${existingTask.status || ''}" -> "${updatedFields.status || ''}"`);
          if (updatedFields.purchaseStatus !== undefined && updatedFields.purchaseStatus !== existingTask.purchaseStatus) changes.push(`Đặt hàng: "${existingTask.purchaseStatus || ''}" -> "${updatedFields.purchaseStatus || ''}"`);
          if (updatedFields.constrStatus !== undefined && updatedFields.constrStatus !== existingTask.constrStatus) changes.push(`Thi công: "${existingTask.constrStatus || ''}" -> "${updatedFields.constrStatus || ''}"`);
          if (updatedFields.progress !== undefined && updatedFields.progress !== existingTask.progress) changes.push(`Tiến độ: ${Math.round((existingTask.progress || 0) * 100)}% -> ${Math.round(updatedFields.progress * 100)}%`);
          if (updatedFields.volume !== undefined && updatedFields.volume !== existingTask.volume) changes.push(`Khối lượng: ${existingTask.volume || 0} -> ${updatedFields.volume}`);
          if (updatedFields.unit !== undefined && updatedFields.unit !== existingTask.unit) changes.push(`ĐVT: "${existingTask.unit || ''}" -> "${updatedFields.unit || ''}"`);
          if (updatedFields.assignedEngineerName !== undefined && updatedFields.assignedEngineerName !== existingTask.assignedEngineerName) {
            const cleanName = (val: string) => String(val || '').split('|')[0].trim() || 'Chưa giao';
            const beforeName = cleanName(existingTask.assignedEngineerName || '');
            const afterName = cleanName(updatedFields.assignedEngineerName || '');
            if (beforeName !== afterName) {
              changes.push(`Phân công: "${beforeName}" -> "${afterName}"`);
            }
          }
          const fieldLabels: Record<string, string> = {
            code: 'Mã hiệu', issue: 'Vấn đề', issueStatus: 'Trạng thái vấn đề',
            techSpecStatus: 'Tình trạng kỹ thuật', dueDate: 'Hạn hoàn thành',
            notes: 'Ghi chú', followerNames: 'Người theo dõi', reviewerName: 'Người nghiệm thu',
            parentId: 'Đầu mục cha', priority: 'Độ ưu tiên', isDone: 'Hoàn thành'
          };
          // Bỏ qua các trường ID kỹ thuật nội bộ hoặc trường hệ thống gây rác log
          const ignoredFields = [
            'name', 'stt', 'status', 'purchaseStatus', 'constrStatus', 'progress', 'volume', 'unit', 'assignedEngineerName',
            'assignedEngineerId', 'assignerId', 'assignerName', 'reviewerId', 'followerIds', 'updatedBy', 'updatedAt', 'id', 'created_at'
          ];
          Object.entries(updatedFields).forEach(([key, nextValue]) => {
            if (ignoredFields.includes(key)) return;
            const previousValue = (existingTask as any)[key];
            if (key === 'notes') {
              const prevClean = cleanNoteForLog(previousValue).trim();
              const nextClean = cleanNoteForLog(nextValue).trim();
              if (prevClean !== nextClean && (prevClean || nextClean)) {
                changes.push(`Ghi chú: "${prevClean || '(trống)'}" -> "${nextClean || '(trống)'}"`);
              }
              return;
            }
            if (JSON.stringify(previousValue) !== JSON.stringify(nextValue)) {
              const label = fieldLabels[key] || key;
              const formatValue = (value: any) => Array.isArray(value) ? value.join(', ') : (value === undefined || value === null || value === '' ? '(trống)' : String(value));
              changes.push(`${label}: "${formatValue(previousValue)}" -> "${formatValue(nextValue)}"`);
            }
          });
        }
        const detailStr = changes.length > 0 ? ` |Detail:Dự án ${mergedTask.projectCode}, Đầu mục ${mergedTask.stt}: ${changes.join(', ')}` : '';
        get().logActivity(`Đã chỉnh sửa thông tin công việc: "${mergedTask.name}"${detailStr}`, mergedTask.projectName || mergedTask.projectCode);
      } catch (e) {
        console.error('Failed to update task', e);
      }
    },

    updateTaskProgress: async (id, progress, isDone, extraFields) => {
      get().markMutation();
      const existingTask = get().tasks.find(t => t.id === id);
      const audit = getAuditFields();
      const fieldsWithAudit: any = {
        progress,
        isDone,
        status: (extraFields?.status || (isDone ? 'Hoàn thành' : progress >= 1 ? 'Chờ nghiệm thu' : progress > 0 ? 'Đang làm' : 'Chưa làm')) as TaskStatus,
        updatedBy: audit.updatedBy,
        updatedAt: audit.updatedAt,
        ...(extraFields || {}),
      };

      // Optimistic update
      set((state) => {
        const nextTasks = state.tasks.map((t) => (t.id === id ? { ...t, ...fieldsWithAudit } : t));
        const nextProjects = recalculateProjectsFromTasks(state.projects, nextTasks, state.tasks.find(t=>t.id===id)?.projectCode ? [state.tasks.find(t=>t.id===id)!.projectCode] : []);
        persistAndNotify({ tasks: nextTasks, projects: nextProjects });
        return { tasks: nextTasks, projects: nextProjects };
      });
      try {
        const updatedTask = await api.tasks.updateProgress(id, fieldsWithAudit);
        const mergedTask = {
          ...updatedTask,
          updatedBy: updatedTask.updatedBy || audit.updatedBy,
          updatedAt: updatedTask.updatedAt || audit.updatedAt,
        };
        set((state) => {
          const nextTasks = state.tasks.map((t) => (t.id === id ? mergedTask : t));
          const nextProjects = recalculateProjectsFromTasks(state.projects, nextTasks, [mergedTask.projectCode]);
          persistAndNotify({ tasks: nextTasks, projects: nextProjects });
          return { tasks: nextTasks, projects: nextProjects };
        });
        get().logActivity(`Đã cập nhật tiến độ thi công thành ${Math.round(progress * 100)}%`, mergedTask.projectName || mergedTask.projectCode);
        return mergedTask;
      } catch (e) {
        if (existingTask) {
          set((state) => {
            const nextTasks = state.tasks.map((t) => (t.id === id ? existingTask : t));
            const nextProjects = recalculateProjectsFromTasks(state.projects, nextTasks, [existingTask.projectCode]);
            persistAndNotify({ tasks: nextTasks, projects: nextProjects });
            return { tasks: nextTasks, projects: nextProjects };
          });
        }
        console.error('Failed to update task progress', e);
        throw e;
      }
    },

    assignTask: async (taskId, updatedFields, notification) => {
      get().markMutation();
      const existingTask = get().tasks.find(t => t.id === taskId);
      const audit = getAuditFields();
      const fieldsWithAudit = {
        updatedBy: audit.updatedBy,
        updatedAt: audit.updatedAt,
        ...(existingTask?.notes !== undefined && updatedFields.notes === undefined ? { notes: existingTask.notes } : {}),
        followerIds: updatedFields.followerIds !== undefined ? updatedFields.followerIds : existingTask?.followerIds,
        followerNames: updatedFields.followerNames !== undefined ? updatedFields.followerNames : existingTask?.followerNames,
        ...updatedFields,
      };

      set((state) => {
        const nextTasks = state.tasks.map((t) => (t.id === taskId ? { ...t, ...fieldsWithAudit } : t));
        const nextProjects = recalculateProjectsFromTasks(state.projects, nextTasks, existingTask?.projectCode ? [existingTask.projectCode] : []);
        persistAndNotify({ tasks: nextTasks, projects: nextProjects });
        return { tasks: nextTasks, projects: nextProjects };
      });
      try {
        const updatedTask = await api.tasks.assign(taskId, fieldsWithAudit, notification);
        const mergedTask = {
          ...updatedTask,
          assignerId: updatedTask.assignerId || existingTask?.assignerId,
          assignerName: updatedTask.assignerName || existingTask?.assignerName,
          updatedBy: updatedTask.updatedBy || audit.updatedBy,
          updatedAt: updatedTask.updatedAt || audit.updatedAt,
        };
        set((state) => {
          const nextTasks = state.tasks.map((t) => (t.id === taskId ? mergedTask : t));
          const nextProjects = recalculateProjectsFromTasks(state.projects, nextTasks, [mergedTask.projectCode]);
          persistAndNotify({ tasks: nextTasks, projects: nextProjects });
          return { tasks: nextTasks, projects: nextProjects };
        });
        return mergedTask;
      } catch (e) {
        if (existingTask) {
          set((state) => {
            const nextTasks = state.tasks.map((t) => (t.id === taskId ? existingTask : t));
            const nextProjects = recalculateProjectsFromTasks(state.projects, nextTasks, [existingTask.projectCode]);
            persistAndNotify({ tasks: nextTasks, projects: nextProjects });
            return { tasks: nextTasks, projects: nextProjects };
          });
        }
        console.error('Failed to assign task', e);
        throw e;
      }
    },

    approveTask: async (taskId, updatedFields) => {
      get().markMutation();
      const existingTask = get().tasks.find(t => t.id === taskId);
      const audit = getAuditFields();
      const fieldsWithAudit = {
        updatedBy: audit.updatedBy,
        updatedAt: audit.updatedAt,
        ...updatedFields,
      };

      set((state) => {
        const nextTasks = state.tasks.map((t) => (t.id === taskId ? { ...t, ...fieldsWithAudit } : t));
        const nextProjects = recalculateProjectsFromTasks(state.projects, nextTasks, existingTask?.projectCode ? [existingTask.projectCode] : []);
        persistAndNotify({ tasks: nextTasks, projects: nextProjects });
        return { tasks: nextTasks, projects: nextProjects };
      });
      try {
        const updatedTask = await api.tasks.approve(taskId, fieldsWithAudit);
        const mergedTask = {
          ...updatedTask,
          assignerId: updatedTask.assignerId || existingTask?.assignerId,
          assignerName: updatedTask.assignerName || existingTask?.assignerName,
          updatedBy: updatedTask.updatedBy || audit.updatedBy,
          updatedAt: updatedTask.updatedAt || audit.updatedAt,
        };
        set((state) => {
          const nextTasks = state.tasks.map((t) => (t.id === taskId ? mergedTask : t));
          const nextProjects = recalculateProjectsFromTasks(state.projects, nextTasks, [mergedTask.projectCode]);
          persistAndNotify({ tasks: nextTasks, projects: nextProjects });
          return { tasks: nextTasks, projects: nextProjects };
        });
        return mergedTask;
      } catch (e) {
        if (existingTask) {
          set((state) => {
            const nextTasks = state.tasks.map((t) => (t.id === taskId ? existingTask : t));
            const nextProjects = recalculateProjectsFromTasks(state.projects, nextTasks, [existingTask.projectCode]);
            persistAndNotify({ tasks: nextTasks, projects: nextProjects });
            return { tasks: nextTasks, projects: nextProjects };
          });
        }
        console.error('Failed to approve/reject task', e);
        throw e;
      }
    },

    assignEngineer: async (taskId, engineerId, engineerName) => {
      try {
        const updatedTask = await api.tasks.assign(taskId, {
          assignedEngineerId: engineerId,
        });
        set((state) => {
          const nextTasks = state.tasks.map((t) => (t.id === taskId ? updatedTask : t));
          persistAndNotify({ tasks: nextTasks });
          return { tasks: nextTasks };
        });
        get().logActivity(`Phân công: Giao hạng mục "${updatedTask.name}" cho ${engineerName}`, updatedTask.projectName || updatedTask.projectCode);
      } catch (e) {
        console.error('Failed to assign engineer', e);
      }
    },

    addEngineer: (engineerData) => {
      const newEngineer: Engineer = {
        ...engineerData,
        id: 'eng-' + Date.now(),
      };
      set((state) => {
        const nextEngineers = [newEngineer, ...state.engineers];
        persistAndNotify({ engineers: nextEngineers });
        return { engineers: nextEngineers };
      });
      return newEngineer;
    },

    createEngineer: async (input) => {
      get().markMutation();
      const created = await api.engineers.create({
        role: input.role,
        roleLevel: (input as any).roleLevel ?? (input as any).role_level,
        username: input.username,
        password: input.password,
        isLocked: input.isLocked,
        name: input.name,
        phone: input.phone,
        emergencyPhone: input.emergencyPhone,
        joinDate: input.joinDate,
        address: input.address,
        identityNumber: input.identityNumber,
        emergencyContactName: input.emergencyContactName,
        email: input.email,
        title: input.title,
        departmentId: (input as any).departmentId,
        departmentCode: (input as any).departmentCode,
        departmentName: (input as any).departmentName,
        projectCodes: input.projectCodes,
        permissions: input.permissions,
      });
      // Nạp lại danh sách để đồng bộ managedProjects và id thật từ DB (đồng thời đảm bảo bản ghi vừa tạo luôn có mặt)
      const fetched = await api.engineers.getAll();
      const engineers =
        created?.id && !fetched.some((e: any) => e.id === created.id)
          ? [...fetched, created]
          : fetched;
      set(() => {
        persistAndNotify({ engineers });
        return { engineers };
      });
      get().logActivity('Đã thêm nhân sự: ' + input.name, input.name);
      return created;
    },

    syncEngineerAuth: async (engineer, password) => {
      const res = await api.engineers.syncAuthAccount(engineer, password);
      // Nạp lại dữ liệu sau khi sync
      const engineers = await api.engineers.getAll();
      set(() => {
        persistAndNotify({ engineers });
        return { engineers };
      });
      return res;
    },

    updateEngineer: async (id, input) => {
      get().markMutation();
      const existing = get().engineers.find(e => e.id === id);
      const updateData: any = {};
      if (input.name !== undefined) updateData.name = input.name;
      if (input.avatar !== undefined) updateData.avatar = input.avatar;
      if (input.email !== undefined) updateData.email = input.email;
      if (input.phone !== undefined) updateData.phone = input.phone;
      if (input.emergencyPhone !== undefined) updateData.emergencyPhone = input.emergencyPhone;
      if (input.joinDate !== undefined) updateData.joinDate = input.joinDate;
      if (input.address !== undefined) updateData.address = input.address;
      if (input.identityNumber !== undefined) updateData.identityNumber = input.identityNumber;
      if (input.emergencyContactName !== undefined) updateData.emergencyContactName = input.emergencyContactName;
      if (input.title !== undefined) updateData.title = input.title;
      if (input.role !== undefined) updateData.role = input.role;
      if ((input as any).roleLevel !== undefined) updateData.roleLevel = (input as any).roleLevel;
      else if ((input as any).role_level !== undefined) updateData.roleLevel = (input as any).role_level;
      if (input.username !== undefined) updateData.username = input.username;
      if (input.password !== undefined) updateData.password = input.password;
      if (input.isLocked !== undefined) updateData.isLocked = input.isLocked;
      if ((input as any).departmentId !== undefined) updateData.departmentId = (input as any).departmentId;
      if ((input as any).departmentCode !== undefined) updateData.departmentCode = (input as any).departmentCode;
      if ((input as any).departmentName !== undefined) updateData.departmentName = (input as any).departmentName;
      
      if (input.projectCodes !== undefined) {
        updateData.projectCodes = input.projectCodes;
      } else if (existing?.projectCodes) {
        updateData.projectCodes = existing.projectCodes;
      }
      
      if (input.permissions !== undefined) {
        updateData.permissions = input.permissions;
      } else if (existing?.permissions) {
        updateData.permissions = existing.permissions;
      }

      const updated = await api.engineers.update(id, updateData);
      const savedRole = (updated as any)?.role || (updated as any)?.title || updateData.role || updateData.title;
      const savedTitle = (updated as any)?.title || (updated as any)?.role || updateData.title || updateData.role;
      
      // Update in-place to preserve row order
      const currentEngineers = get().engineers || [];
      const updatedEngineers = currentEngineers.map(e =>
        e.id === id
          ? {
              ...e,
              ...updateData,
              ...updated,
              ...(savedRole ? { role: savedRole } : {}),
              ...(savedTitle ? { title: savedTitle } : {}),
            }
          : e
      );
      
      set(() => {
        persistAndNotify({ engineers: updatedEngineers });
        return { engineers: updatedEngineers };
      });
      const authState = useAuthStore.getState();
      if (authState.user?.id === id) {
        const mergedSelf = updatedEngineers.find((e) => e.id === id);
        if (mergedSelf) {
          authState.updateUser({ ...authState.user, ...(mergedSelf as any) });
        }
      }
      get().logActivity('Đã cập nhật nhân sự: ' + (input.name || existing?.name || id), input.name || existing?.name || id);
      return updated;
    },

    deleteEngineer: async (id) => {
      get().markMutation();
      await api.engineers.delete(id);
      const remaining = (get().engineers || []).filter(e => e.id !== id);
      set(() => {
        persistAndNotify({ engineers: remaining });
        return { engineers: remaining };
      });
      get().logActivity('Đã xóa nhân sự', 'Hệ thống');
    },

    deleteTask: async (id) => {
      await ensureWriteAuthSession();
      try {
        const taskToDelete = get().tasks.find(t => t.id === id);
        if (!id.startsWith('synth_section_')) {
          await api.tasks.delete(id, taskToDelete?.notes);
        }
        set((state) => {
          const nextTasks = state.tasks.filter((t) => t.id !== id);
          const projectCode = taskToDelete?.projectCode;
          const nextProjects = projectCode
            ? recalculateProjectsFromTasks(state.projects, nextTasks, [projectCode])
            : state.projects;
          persistAndNotify({ tasks: nextTasks, projects: nextProjects });
          return { tasks: nextTasks, projects: nextProjects };
        });
        if (taskToDelete) {
          get().logActivity('Đã xóa công việc: ' + taskToDelete.name, taskToDelete.projectName || taskToDelete.projectCode);
        }
      } catch (e) {
        console.error('Failed to delete task', e);
        throw e;
      }
    },

    addMaterial: async (matData) => {
      const newMat: Material = {
        ...matData,
        id: 'mat-' + Date.now(),
      };
      
      let created = newMat;
      try {
        if (api.materials && (api.materials as any).create) {
          const res = await (api.materials as any).create(newMat);
          if (res) created = res;
        }
      } catch (e) {
        console.error('Failed to create material on backend, using local created:', e);
      }
      
      set((state) => {
        const nextMats = [created, ...state.materials];
        persistAndNotify({ materials: nextMats });
        return { materials: nextMats };
      });
      return created;
    },

    addMaterialsBatch: async (matsData) => {
      try {
        const newMats = matsData.map((mat, index) => ({
          ...mat,
          id: 'mat-' + Date.now() + '-' + index,
        }));
        
        let createdMats = newMats;
        if (api.materials) {
          try {
            if ((api.materials as any).createBatch) {
              // Gửi mảng đúng thứ tự gốc (từ trên xuống dưới) cho backend.
              const result = await (api.materials as any).createBatch(newMats);
              if (Array.isArray(result) && result.length > 0) {
                createdMats = result;
              }
            } else {
              throw new Error("No createBatch method");
            }
          } catch (err) {
            console.warn('Backend createBatch failed, falling back to individual creates.', err);
            // Fallback to creating one by one from top to bottom
            if ((api.materials as any).create) {
              const results = [];
              for (const mat of newMats) {
                try {
                  const res = await (api.materials as any).create(mat);
                  results.push(res || mat);
                } catch (singleErr) {
                  console.error('Failed to create material individually', singleErr);
                  results.push(mat);
                }
              }
              createdMats = results;
            }
          }
        }
        
        set((state) => {
          // newMats are already in Top-To-Bottom order.
          // By spreading newMats before state.materials, the whole batch is inserted at the top in the correct order!
          const nextMats = [...createdMats, ...state.materials];
          get().logActivity('Thêm mới vật tư: ' + (createdMats.map(m=>m.name).join(', ') || 'Nhiều vật tư'), 'COMPANY');
          persistAndNotify({ materials: nextMats });
          return { materials: nextMats };
        });
        return createdMats;
      } catch (e) {
        console.error('Failed to add batch of materials', e);
        return [];
      }
    },

    updateMaterial: async (id, updatedFields) => {
      get().markMutation();
      // Optimistic update
      set((state) => {
        const nextMats = state.materials.map((m) => (m.id === id ? { ...m, ...updatedFields } : m));
        persistAndNotify({ materials: nextMats });
        return { materials: nextMats };
      });
      try {
        const updated = await api.materials.update(id, updatedFields);
        set((state) => {
          const nextMats = state.materials.map((m) => (m.id === id ? { ...m, ...updated } : m));
          get().logActivity('Cập nhật vật tư: ' + (updated.jobContent || id), 'COMPANY');
          persistAndNotify({ materials: nextMats });
          return { materials: nextMats };
        });
      } catch (e) {
        console.error('Failed to update material', e);
      }
    },

    updateMaterialStatus: async (id, status) => {
      get().markMutation();
      // Optimistic update
      set((state) => {
        const nextMats = state.materials.map((m) => (m.id === id ? { ...m, status } : m));
        persistAndNotify({ materials: nextMats });
        return { materials: nextMats };
      });
      try {
        const updated = await api.materials.update(id, { status });
        set((state) => {
          const nextMats = state.materials.map((m) => (m.id === id ? { ...m, ...updated } : m));
          get().logActivity('Cập nhật trạng thái vật tư: ' + (updated.jobContent || id), 'COMPANY');
          persistAndNotify({ materials: nextMats });
          return { materials: nextMats };
        });
      } catch (e) {
        console.error('Failed to update material status', e);
      }
    },

    deleteMaterial: async (id) => {
      // Xóa ở local trước để UI mượt mà (Optimistic Update) và dọn dẹp các dữ liệu bị kẹt
      set((state) => {
        const nextMats = state.materials.filter((m) => m.id !== id);
        const mat = state.materials.find(m=>m.id===id); get().logActivity('Xóa vật tư: ' + (mat?.name || id), 'COMPANY');
          persistAndNotify({ materials: nextMats });
        return { materials: nextMats };
      });
      try {
        await api.materials.delete(id);
      } catch (e) {
        console.warn('Failed to delete material from DB (might only exist locally)', e);
      }
    },

    setMaterials: (materialsList) => {
      set({ materials: materialsList });
      persistAndNotify({ materials: materialsList });
    },

    addInventoryTransaction: async (transactionData) => {
      if (transactionData.type === 'EXPORT') {
        const reqQty = Number(transactionData.quantity || 0);
        if (!Number.isFinite(reqQty) || reqQty <= 0) {
          throw new Error('Số lượng xuất kho phải lớn hơn 0.');
        }
        let availStock: number | null = null;
        let matName = transactionData.materialName || transactionData.materialCode || 'Vật tư';
        if (transactionData.materialId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(transactionData.materialId))) {
          const { data: freshMat } = await supabase
            .from('materials')
            .select('id, name, current_stock')
            .eq('id', transactionData.materialId)
            .maybeSingle();
          if (freshMat) {
            availStock = Number(freshMat.current_stock ?? 0);
            matName = freshMat.name || matName;
          }
        }
        if (availStock === null) {
          const localMat = get().materials.find((m) => m.id === transactionData.materialId);
          if (localMat) {
            availStock = Number(localMat.currentStock ?? 0);
            matName = localMat.name || matName;
          }
        }
        if (availStock !== null && (availStock <= 0 || reqQty > availStock)) {
          throw new Error(`Không đủ tồn kho để xuất "${matName}" (Hiện còn: ${availStock}, Yêu cầu: ${reqQty}).`);
        }
      }

      const authUser = useAuthStore.getState().user;
      const actorDisplayName =
        (transactionData as any).performedByName ||
        (transactionData as any).createdByName ||
        authUser?.name ||
        authUser?.username ||
        'Hệ thống';
      const enrichedTxData: any = {
        ...transactionData,
        performedByName: actorDisplayName,
        createdByName: (transactionData as any).createdByName || actorDisplayName,
      };

      try {
        const persisted = await api.materials.createTransaction(enrichedTxData);
        set((state) => {
          const nextState = mergeInventoryTransactionIntoState(
            state.materials,
            state.inventoryTransactions,
            enrichedTxData,
            persisted
          );
          persistAndNotify(nextState);
          return nextState;
        });

        // Tự động phát thông báo Realtime giao dịch kho / cấp vật tư
        try {
          const typeLabel = transactionData.type === 'IMPORT' ? 'Nhập kho' : 'Xuất kho / Cấp vật tư';
          const senderId = (window as any).__titsmart_current_user?.id || '';
          const senderName = (window as any).__titsmart_current_user?.name || (window as any).__titsmart_current_user?.username || 'Thủ kho';
          const projTarget = transactionData.sourceOrProject || 'Dự án';
          get().addNotification({
            title: `Giao dịch kho: ${typeLabel}`,
            message: `${senderName} đã thực hiện ${typeLabel.toLowerCase()} "${transactionData.materialName || 'Vật tư'}" (SL: ${transactionData.quantity || 1} ${transactionData.unit || ''}) cho ${projTarget}.`,
            link: `/materials`,
            type: `material_update:::${projTarget}`,
            icon: 'inventory_2',
            senderId,
            senderName
          });
        } catch {}
        // Đồng bộ lại toàn bộ dữ liệu kho từ DB để đảm bảo số tồn luôn chính xác
        try {
          const [freshMaterials, freshTransactions] = await Promise.all([
            api.materials.getAll(undefined),
            api.materials.getTransactions(),
          ]);
          if (Array.isArray(freshMaterials) && Array.isArray(freshTransactions)) {
            set({
              materials: mergeMaterialsWithSeed(freshMaterials),
              inventoryTransactions: freshTransactions,
            });
          }
        } catch (syncErr) {
          console.warn('Post-transaction sync failed, local state already updated', syncErr);
        }
      } catch (e: any) {
        const msg = String(e?.message || '');
        if (
          transactionData.type === 'EXPORT' ||
          msg.includes('Không đủ tồn kho') ||
          msg.includes('vượt tồn kho') ||
          (e instanceof EdgeServiceError && !e.isServiceUnavailable)
        ) {
          throw e;
        }
        console.error('Failed to persist inventory transaction, applying local fallback', e);
        set((state) => {
          const nextState = mergeInventoryTransactionIntoState(
            state.materials,
            state.inventoryTransactions,
            transactionData
          );
          persistAndNotify(nextState);
          return nextState;
        });
      }
    },

    addInventoryTransactionsBatch: async (batchData) => {
      const persistedResults: Array<{ material?: Material; transaction?: InventoryTransaction } | undefined> = [];
      for (const txData of batchData) {
        try {
          persistedResults.push(await api.materials.createTransaction(txData));
        } catch (e) {
          console.error('Failed to persist inventory transaction in batch, applying local fallback for row', e);
          persistedResults.push(undefined);
        }
      }

      set((state) => {
        let nextMaterials = state.materials;
        let nextTransactions = state.inventoryTransactions;

        batchData.forEach((txData, index) => {
          const nextState = mergeInventoryTransactionIntoState(
            nextMaterials,
            nextTransactions,
            txData,
            persistedResults[index]
          );
          nextMaterials = nextState.materials;
          nextTransactions = nextState.inventoryTransactions;
        });

        const nextState = { materials: nextMaterials, inventoryTransactions: nextTransactions };
        persistAndNotify(nextState);
        return nextState;
      });
    },

    updateInventoryTransaction: async (id, fields) => {
      try {
        await api.materials.updateTransaction(id, fields);
      } catch (e: any) {
        if (
          (e instanceof EdgeServiceError && !e.isServiceUnavailable) ||
          String(e?.message || '').includes('âm') ||
          String(e?.message || '').includes('quyền')
        ) {
          throw e;
        }
        console.error('Failed to update transaction on backend', e);
      }
      try {
        const [freshMaterials, freshTransactions] = await Promise.all([
          api.materials.getAll(undefined),
          api.materials.getTransactions(),
        ]);
        if (Array.isArray(freshMaterials) && Array.isArray(freshTransactions)) {
          set({
            materials: mergeMaterialsWithSeed(freshMaterials),
            inventoryTransactions: freshTransactions,
          });
        }
      } catch (syncErr) {
        console.warn('Sync after update failed', syncErr);
      }
    },

    deleteInventoryTransaction: async (id) => {
      try {
        await api.materials.deleteTransaction(id);
      } catch (e: any) {
        if (
          (e instanceof EdgeServiceError && !e.isServiceUnavailable) ||
          String(e?.message || '').includes('âm') ||
          String(e?.message || '').includes('quyền')
        ) {
          throw e;
        }
        console.error('Failed to delete transaction on backend', e);
      }
      try {
        const [freshMaterials, freshTransactions] = await Promise.all([
          api.materials.getAll(undefined),
          api.materials.getTransactions(),
        ]);
        if (Array.isArray(freshMaterials) && Array.isArray(freshTransactions)) {
          set({
            materials: mergeMaterialsWithSeed(freshMaterials),
            inventoryTransactions: freshTransactions,
          });
        }
      } catch (syncErr) {
        console.warn('Sync after delete failed', syncErr);
      }
    },

    addIssue: async (issueData) => {
      let persistedIssue: Issue | null = null;
      if (!issueData.id || !/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(String(issueData.id))) {
        try {
          persistedIssue = await api.issues.create(issueData);
        } catch (err) {
          console.error('Failed to create issue via API:', err);
          throw err;
        }
      }
      const newIssue: Issue = persistedIssue || {
        ...issueData,
        id: issueData.id || 'iss-' + Date.now(),
      };
      set((state) => {
        const nextIssues = [newIssue, ...state.issues];
        persistAndNotify({ issues: nextIssues });
        return { issues: nextIssues };
      });

      try {
        const senderId = (window as any).__titsmart_current_user?.id || '';
        const senderName = (window as any).__titsmart_current_user?.name || (window as any).__titsmart_current_user?.username || 'Nhân sự';
        get().addNotification({
          title: `Cảnh báo sự cố mới: ${newIssue.title}`,
          message: `${senderName} đã báo cáo sự cố "${newIssue.title}" tại ${newIssue.projectName || newIssue.projectCode || 'Dự án'}.`,
          link: `/project-diagram`,
          type: `issue_alert:::${newIssue.projectCode || ''}`,
          icon: 'warning',
          senderId,
          senderName
        });
      } catch {}
      return newIssue;
    },

    updateIssueStatus: async (id, status: IssueStatus) => {
      const prevIssue = get().issues.find(i => i.id === id);
      set((state) => {
        const nextIssues = state.issues.map((i) => (i.id === id ? { ...i, status } : i));
        get().logActivity('Cập nhật vấn đề: ' + (prevIssue?.title || id), 'COMPANY');
        persistAndNotify({ issues: nextIssues });
        return { issues: nextIssues };
      });
      if (/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(String(id))) {
        try {
          await api.issues.update(id, { status });
        } catch (err) {
          if (prevIssue) {
            set((state) => {
              const nextIssues = state.issues.map((i) => (i.id === id ? prevIssue : i));
              persistAndNotify({ issues: nextIssues });
              return { issues: nextIssues };
            });
          }
          console.error('Failed to update issue status via API:', err);
          throw err;
        }
      }
    },

    addDirective: async (issueId, directive) => {
      const prevIssue = get().issues.find(i => i.id === issueId);
      const nextTimeline = [
        {
          id: 'tl-' + Date.now(),
          time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          author: 'Ban Quản Lý Dự Án',
          message: directive,
        },
        ...(prevIssue?.timelineLogs || []),
      ];

      set((state) => {
        const nextIssues = state.issues.map((i) => {
          if (i.id === issueId) {
            return {
              ...i,
              managerDirectives: directive,
              status: 'PROCESSING' as IssueStatus,
              timelineLogs: nextTimeline,
            };
          }
          return i;
        });
        persistAndNotify({ issues: nextIssues });
        return { issues: nextIssues };
      });

      if (/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(String(issueId))) {
        try {
          await api.issues.update(issueId, {
            managerDirectives: directive,
            status: 'PROCESSING',
            timelineLogs: nextTimeline,
          });
        } catch (err) {
          console.error('Failed to persist issue directive via API:', err);
        }
      }

      try {
        const issue = get().issues.find(i => i.id === issueId);
        const senderId = (window as any).__titsmart_current_user?.id || '';
        const senderName = (window as any).__titsmart_current_user?.name || (window as any).__titsmart_current_user?.username || 'Ban Quản lý';
        get().addNotification({
          title: `Chỉ đạo xử lý sự cố: ${issue?.title || ''}`,
          message: `${senderName} đã chỉ đạo xử lý sự cố "${issue?.title || 'Sự cố'}": "${directive}".`,
          link: `/project-diagram`,
          type: `issue_alert:::${issue?.projectCode || ''}`,
          icon: 'assignment_turned_in',
          senderId,
          senderName
        });
      } catch {}
    },

    markNotificationRead: async (id) => {
      // Cập nhật optimistic để badge trên thẻ dự án giảm ngay lập tức,
      // không phụ thuộc thời gian phản hồi của Supabase/API.
      set((state) => {
        const nextNotifs = state.notifications.map((n) => (n.id === id ? { ...n, read: true } : n));
        persistAndNotify({ notifications: nextNotifs });
        return { notifications: nextNotifs };
      });
      try {
        await api.notifications.markRead(id);
      } catch (e) {
        console.error('Failed to mark read', e);
      }
    },

    markAllNotificationsRead: async () => {
      try {
        await api.notifications.markAllRead();
        set((state) => {
          const nextNotifs = state.notifications.map((n) => ({ ...n, read: true }));
          persistAndNotify({ notifications: nextNotifs });
          return { notifications: nextNotifs };
        });
      } catch (e) {
        console.error('Failed to mark all read', e);
      }
    },

    deleteNotification: async (id) => {
      try {
        await api.notifications.delete(id);
        set((state) => {
          const nextNotifs = state.notifications.filter((n) => n.id !== id);
          persistAndNotify({ notifications: nextNotifs });
          return { notifications: nextNotifs };
        });
      } catch (e) {
        console.error('Failed to delete notification', e);
      }
    },

    clearNotifications: async () => {
      try {
        await api.notifications.clear();
        set(() => {
          persistAndNotify({ notifications: [] });
          return { notifications: [] };
        });
      } catch (e) {
        console.error('Failed to clear notifications', e);
        set(() => {
          persistAndNotify({ notifications: [] });
          return { notifications: [] };
        });
      }
    },

    addNotification: async (notif) => {
      try {
        const currentUser = (window as any).__titsmart_current_user || null;
        let senderId = notif.senderId || notif.createdById || '';
        let senderName = notif.senderName || notif.createdByName || '';
        if (!senderId || !senderName) {
          try {
            const rawAuth = localStorage.getItem('auth_user') || localStorage.getItem('buildcore_auth_user');
            if (rawAuth) {
              const u = JSON.parse(rawAuth);
              if (!senderId) senderId = u.id || '';
              if (!senderName) senderName = u.name || u.username || '';
            }
          } catch {}
        }
        const payloadWithSender = {
          ...notif,
          senderId,
          senderName
        };
        // Assignee -> assigner events must ALWAYS also reach admin/managers (legacy behaviour). When the real
        // assignerId is present it used to REPLACE the 'admin' target, so admins/assigners whose id/name did not
        // match exactly stopped receiving these notifications.
        if (/^task_(accepted|completed|question|reply|due)(:::|$)/.test(String(payloadWithSender.type || ''))) {
          const tp = String(payloadWithSender.type).split(':::');
          const ids = (tp[1] || '').split(',').map(s => s.trim()).filter(Boolean);
          const names = (tp[2] || '').split(',').map(s => s.trim()).filter(Boolean);
          if (!ids.some(i => i.toLowerCase() === 'admin')) ids.push('admin');
          if (!names.some(n => n.toLowerCase() === 'quản lý')) names.push('Quản lý');
          payloadWithSender.type = `${tp[0]}:::${ids.join(',')}:::${names.join(',')}`;
        }

        const createdNotif = await api.notifications.create(payloadWithSender);
        set((state) => {
          const nextNotifs = [createdNotif, ...state.notifications];
          persistAndNotify({ notifications: nextNotifs });
          return { notifications: nextNotifs };
        });

        // Bắn broadcast realtime ngay lập tức
        broadcastRealtimeSync('notifications');

        // Bắn Push Notification đến thiết bị di động của các user nhận
        try {
          const targetUsers: string[] = [];
          if (payloadWithSender.type && payloadWithSender.type.includes(':::')) {
            const parts = payloadWithSender.type.split(':::');
            const ids = (parts[1] || '').split(',').map(s => s.trim()).filter(Boolean);
            const names = (parts[2] || '').split(',').map(s => s.trim()).filter(Boolean);
            targetUsers.push(...ids, ...names);
          }
          if (targetUsers.length > 0) {
            pushToUsers(targetUsers, payloadWithSender.title || 'Thông báo mới', payloadWithSender.message || '', {
              type: 'system_notification',
              notificationId: createdNotif.id,
            }).catch(() => {});
          }
        } catch {}
      } catch (e) {
        console.error('Failed to add notification', e);
      }
    },

    fetchNotifications: async () => {
      if (notificationsFetchInFlight) return notificationsFetchInFlight;
      notificationsFetchInFlight = (async () => {
        try {
          if (!(await hasValidAuthSession())) return;
          // Trigger DB auto-cleanup for notifications older than 30 days (throttled)
          const lastCleanupKey = 'titsmart_last_notif_cleanup';
          const lastCleanup = Number(localStorage.getItem(lastCleanupKey) || '0');
          if (Date.now() - lastCleanup > 4 * 60 * 60 * 1000) {
            localStorage.setItem(lastCleanupKey, String(Date.now()));
            if ((api.notifications as any).cleanupOld) {
              (api.notifications as any).cleanupOld(30).catch(() => {});
            }
          }

          const notifs = await api.notifications.getAll();
          if (Array.isArray(notifs)) {
            // Filter out notifications older than 30 days locally
            const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
            let freshNotifs = notifs.filter(n => {
              try {
                const t = new Date(n.timestamp).getTime();
                return isNaN(t) || t >= cutoff;
              } catch {
                return true;
              }
            });

            // Loại bỏ các thông báo quá hạn cũ của các hồ sơ / công việc đã xong
            const completedDocs = new Set(
              (get().documentTracks || [])
                .filter(t => t.isCompleted || t.docStatus === 'Đã ký' || t.docStatus === 'Đã nhận đủ' || t.docStatus === 'Đã duyệt' || t.docStatus === 'Đã nộp' || t.docStatus === 'Đã hoàn thành' || t.docStatus === 'Hoàn thành' || t.paymentStatus?.includes('Đã') || (!t.dueDate && t.receiveDate))
                .map(t => t.id)
            );
            const completedTasks = new Set(
              (get().tasks || [])
                .filter(t => t.isSectionHeader || t.status === 'Hoàn thành' || t.status === 'Chờ nghiệm thu' || t.isDone)
                .map(t => t.id)
            );

            freshNotifs = freshNotifs.filter(n => {
              if (n.id.startsWith('overdue-doc-') || n.id.startsWith('due-doc-')) {
                const docId = n.id.split('-')[2];
                if (docId && completedDocs.has(docId)) return false;
              }
              if (n.id.startsWith('overdue-task-') || n.id.startsWith('due-task-')) {
                const taskId = n.id.split('-')[2];
                if (taskId && completedTasks.has(taskId)) return false;
              }
              return true;
            });

            const docDueNotifs = generateDocumentDueNotifications(get().documentTracks || [], freshNotifs);
            const taskDueNotifs = generateTaskDueNotifications(get().tasks || [], [...docDueNotifs, ...freshNotifs]);
            const mergedNotifs = [...docDueNotifs, ...taskDueNotifs, ...freshNotifs];

            const current = get().notifications || [];
            const isEqual = current.length === mergedNotifs.length &&
              current.every((n, i) => n.id === mergedNotifs[i]?.id && n.read === mergedNotifs[i]?.read && n.timestamp === mergedNotifs[i]?.timestamp);
            if (!isEqual) {
              set({ notifications: mergedNotifs });
              persistAndNotify({ notifications: mergedNotifs });
            }
          }
        } catch (e) {
          console.error('Failed to fetch notifications', e);
        }
      })().finally(() => {
        notificationsFetchInFlight = null;
      });
      return notificationsFetchInFlight;
    },

    addProject: async (projData) => {
      try {
        const createdProj = await api.projects.create(projData);
        set((state) => {
          const rawProjs = [createdProj, ...state.projects.filter(p => p.id !== createdProj.id)];
          const nextProjs = rawProjs.sort((a, b) => {
            const pA = getProjectPriorityWeight(a.priority);
            const pB = getProjectPriorityWeight(b.priority);
            if (pA !== pB) return pA - pB;
            const tA = new Date(a.createdAt || a.created_at || a.startDate || 0).getTime();
            const tB = new Date(b.createdAt || b.created_at || b.startDate || 0).getTime();
            return tB - tA;
          });
          persistAndNotify({ projects: nextProjs });
          return { projects: nextProjs };
        });
        get().fetchEngineers();
        return createdProj;
      } catch (e) {
        console.error('Failed to add project', e);
      }
    },

    updateProject: async (id, projData) => {
      try {
        const updatedProj = await api.projects.update(id, projData);
        set((state) => {
          const rawProjs = state.projects.map((p) => (p.id === id ? { ...p, ...updatedProj } : p));
          const nextProjs = rawProjs.sort((a, b) => {
            const pA = getProjectPriorityWeight(a.priority);
            const pB = getProjectPriorityWeight(b.priority);
            if (pA !== pB) return pA - pB;
            const tA = new Date(a.createdAt || a.created_at || a.startDate || 0).getTime();
            const tB = new Date(b.createdAt || b.created_at || b.startDate || 0).getTime();
            return tB - tA;
          });
          persistAndNotify({ projects: nextProjs });
          return { projects: nextProjs };
        });
        return updatedProj;
      } catch (e) {
        console.error('Failed to update project', e);
      }
    },

    deleteProject: async (id) => {
      const allProjects = get().projects;
      let projectToDelete = allProjects.find((p) => p.id === id || p.code === id);
      if (!projectToDelete && id.startsWith('derived-')) {
        const derivedCode = id.replace('derived-', '');
        projectToDelete = { id, code: derivedCode, name: derivedCode } as any;
      }
      const projectCode = projectToDelete?.code || (id.startsWith('derived-') ? id.replace('derived-', '') : id);
      const projectName = projectToDelete?.name || '';
      const pCodeUpper = (projectCode || '').trim().toUpperCase();
      const pIdUpper = (id || '').trim().toUpperCase();

      const isMatch = (itemProjCode?: string, itemProjId?: string) => {
        const uCode = (itemProjCode || '').trim().toUpperCase();
        const uId = (itemProjId || '').trim().toUpperCase();
        return (uCode && (uCode === pCodeUpper || uCode === pIdUpper)) || (uId && (uId === pCodeUpper || uId === pIdUpper));
      };

      // 1. Optimistic Update local state immediately so UI updates instantly
      set((state) => {
        const nextProjects = state.projects.filter((p) => p.id !== id && p.code !== projectCode);
        const nextTasks = state.tasks.filter((t) => !isMatch(t.projectCode, (t as any).projectId));
        const nextMaterials = state.materials.filter((m) => !isMatch(m.projectCode, (m as any).projectId));
        const nextIssues = state.issues.filter((i) => !isMatch(i.projectCode, (i as any).projectId));
        const nextMaterialPlans = state.materialPlans.filter((mp) => !isMatch(mp.projectCode));
        const nextPurchasingPlans = state.purchasingPlans.filter((pp) => !isMatch(pp.projectCode));
        const nextExpenses = state.expenses.filter((e) => !isMatch(e.projectCode, (e as any).projectId));
        const nextLaborPayrolls = state.laborPayrolls.filter((lp) => !isMatch(lp.projectCode, (lp as any).projectId));
        const nextFieldLogs = state.fieldLogs.filter((l) => !isMatch(l.projectCode, (l as any).projectId));
        const nextDocumentTracks = state.documentTracks ? state.documentTracks.filter((d) => !isMatch(d.projectCode, (d as any).projectId)) : [];

        persistAndNotify({
          projects: nextProjects,
          tasks: nextTasks,
          materials: nextMaterials,
          issues: nextIssues,
          materialPlans: nextMaterialPlans,
          purchasingPlans: nextPurchasingPlans,
          expenses: nextExpenses,
          laborPayrolls: nextLaborPayrolls,
          fieldLogs: nextFieldLogs,
          documentTracks: nextDocumentTracks,
        });

        return {
          projects: nextProjects,
          tasks: nextTasks,
          materials: nextMaterials,
          issues: nextIssues,
          materialPlans: nextMaterialPlans,
          purchasingPlans: nextPurchasingPlans,
          expenses: nextExpenses,
          laborPayrolls: nextLaborPayrolls,
          fieldLogs: nextFieldLogs,
          documentTracks: nextDocumentTracks,
        };
      });

      // 2. Perform DB API calls in background
      try {
        await api.projects.delete(id, projectCode, projectName);

        // Clean up project from assigned engineers (case-insensitive)
        const pCodeUpper = (projectCode || '').trim().toUpperCase();
        const pNameUpper = (projectName || '').trim().toUpperCase();
        const pIdUpper = (id || '').trim().toUpperCase();

        const isProjMatch = (c?: string, n?: string) => {
          const uC = String(c || '').trim().toUpperCase();
          const uN = String(n || '').trim().toUpperCase();
          return (uC && (uC === pCodeUpper || uC === pIdUpper)) || (uN && uN === pNameUpper);
        };

        const affectedEngineers = get().engineers.filter(eng => {
          const hasManaged = eng.managedProjects?.some(p => isProjMatch(p.code, p.name));
          const hasMember = eng.memberProjects?.some(p => isProjMatch(p.code, p.name));
          const hasCode = Array.isArray(eng.projectCodes) && eng.projectCodes.some(c => isProjMatch(c));
          return hasManaged || hasMember || hasCode;
        });

        if (affectedEngineers.length > 0) {
          await Promise.all(affectedEngineers.map(eng => {
            const keepProject = (p: any) => !isProjMatch(p.code, p.name);
            return api.engineers.update(eng.id, {
              managedProjects: eng.managedProjects?.filter(keepProject) || [],
              memberProjects: eng.memberProjects?.filter(keepProject) || [],
              projectCodes: Array.isArray(eng.projectCodes) ? eng.projectCodes.filter(c => !isProjMatch(c)) : (eng.projectCodes || [])
            });
          })).catch(err => console.warn('Clean up engineers failed', err));
        }

        if (projectName) {
          get().logActivity('Đã xóa dự án: ' + projectName, projectName);
        }
        get().fetchEngineers();
      } catch (e) {
        console.error('Failed to delete project from DB', e);
        throw e;
      }
    },
    addMaterialPlansBatch: async (plansData) => {
      try {
        const createdPlans = await api.accounting.createMaterialPlanBatch(plansData);
        set((state) => {
          const nextPlans = [...createdPlans, ...state.materialPlans];
          persistAndNotify({ materialPlans: nextPlans });
          return { materialPlans: nextPlans };
        });
        return createdPlans;
      } catch (e) {
        console.error('Failed to add material plans batch', e);
        return [];
      }
    },
    addPurchasingsBatch: async (plansData) => {
      try {
        const createdPurs = await api.accounting.createPurchasingBatch(plansData);
        set((state) => {
          const nextPurs = [...createdPurs, ...state.purchasingPlans];
          persistAndNotify({ purchasingPlans: nextPurs });
          return { purchasingPlans: nextPurs };
        });
        return createdPurs;
      } catch (e) {
        console.error('Failed to add purchasing plans batch', e);
        return [];
      }
    },
    addMaterialPlan: async (planData, skipLog?: boolean) => {
      await ensureWriteAuthSession();
      try {
        const created = normalizeMaterialPlan(await api.accounting.createMaterialPlan(planData));
        set((state) => {
          const nextPlans = [created, ...state.materialPlans];
          if (!skipLog) get().logActivity('Thêm mới kế hoạch vật tư: ' + (created.jobContent || ''), 'COMPANY');
          persistAndNotify({ materialPlans: nextPlans });
          return { materialPlans: nextPlans };
        });
        return created.id;
      } catch (e) {
        console.error('Failed to add material plan', e);
        return undefined;
      }
    },

    updateMaterialPlan: async (id, fields, skipLog?: boolean) => {
      await ensureWriteAuthSession();
      get().markMutation();
      const audit = getAuditFields();
      const fieldsWithAudit = { updatedBy: audit.updatedBy, updatedAt: audit.updatedAt, ...fields };
      const oldPlan = get().materialPlans.find((p) => p.id === id);
      // Optimistic update
      set((state) => {
        const nextPlans = state.materialPlans.map((p) => (p.id === id ? { ...p, ...fieldsWithAudit } : p));
        persistAndNotify({ materialPlans: nextPlans });
        return { materialPlans: nextPlans };
      });
      try {
        const updated = normalizeMaterialPlan(await api.accounting.updateMaterialPlan(id, fieldsWithAudit));
        const merged = {
          ...updated,
          updatedBy: updated.updatedBy || audit.updatedBy,
          updatedAt: updated.updatedAt || audit.updatedAt,
        };
        get().markMutation();
        set((state) => {
          const nextPlans = state.materialPlans.map((p) => (p.id === id ? merged : p));
          
          let changes = [];
          if (oldPlan) {
            if (oldPlan.stt !== merged.stt) changes.push(`STT: "${oldPlan.stt || ''}" -> "${merged.stt || ''}"`);
            if (oldPlan.jobContent !== merged.jobContent) changes.push(`Nội dung: "${oldPlan.jobContent || ''}" -> "${merged.jobContent || ''}"`);
            if (oldPlan.contractVolume !== merged.contractVolume) changes.push(`Khối lượng: "${oldPlan.contractVolume || ''}" -> "${merged.contractVolume || ''}"`);
            if (oldPlan.unit !== merged.unit) changes.push(`ĐVT: "${oldPlan.unit || ''}" -> "${merged.unit || ''}"`);
            if (oldPlan.supplyScope !== merged.supplyScope) changes.push(`Phạm vi: "${oldPlan.supplyScope || ''}" -> "${merged.supplyScope || ''}"`);
            if (oldPlan.orderedStatus !== merged.orderedStatus) changes.push(`TT Đặt hàng: "${oldPlan.orderedStatus || 'Chưa đặt hàng'}" -> "${merged.orderedStatus || 'Chưa đặt hàng'}"`);
            if (oldPlan.techSpecStatus !== merged.techSpecStatus) changes.push(`Tình trạng kỹ thuật: "${oldPlan.techSpecStatus || 'Chưa xác định'}" -> "${merged.techSpecStatus || 'Chưa xác định'}"`);
            if (oldPlan.progressStatus !== merged.progressStatus) changes.push(`TT Thi công: "${oldPlan.progressStatus || 'Chưa thi công'}" -> "${merged.progressStatus || 'Chưa thi công'}"`);
            const oldNoteClean = cleanNoteForLog(oldPlan.notes).trim();
            const newNoteClean = cleanNoteForLog(merged.notes).trim();
            if (oldNoteClean !== newNoteClean && (oldNoteClean || newNoteClean)) changes.push(`Ghi chú: "${oldNoteClean || '(trống)'}" -> "${newNoteClean || '(trống)'}"`);
          }
          const detailStr = changes.length > 0 ? ` |Detail:Dự án ${merged.projectCode}, Đầu mục ${merged.stt}: ${changes.join(', ')}` : '';
          
          if (!skipLog) {
            get().logActivity('Cập nhật Kế hoạch vật tư: ' + (merged.jobContent || id) + detailStr, merged.projectCode || 'COMPANY');
          }
          persistAndNotify({ materialPlans: nextPlans });
          return { materialPlans: nextPlans };
        });
        } catch (e: any) {
          console.error('Failed to update material plan', e);
          if (typeof window !== 'undefined') alert('Lỗi lưu vật tư: ' + (e.message || e.details || JSON.stringify(e)));
        }
    },

    deleteMaterialPlan: async (id) => {
      await ensureWriteAuthSession();
      try {
        const plan = get().materialPlans.find((p) => p.id === id);
        await api.accounting.deleteMaterialPlan(id, plan);
        set((state) => {
          const nextPlans = state.materialPlans.filter((p) => p.id !== id);
          get().logActivity('Xóa kế hoạch vật tư: ' + (plan?.jobContent || id), 'COMPANY');
          persistAndNotify({ materialPlans: nextPlans });
          return { materialPlans: nextPlans };
        });
      } catch (e) {
        console.error('Failed to delete material plan', e);
        throw e;
      }
    },

    addPurchasingPlan: async (purData, skipLog?: boolean) => {
      await ensureWriteAuthSession();
      try {
        const created = normalizePurchasingPlan(await api.accounting.createPurchasing(purData));
        set((state) => {
          const nextPurs = [created, ...state.purchasingPlans];
          if (!skipLog) get().logActivity('Thêm mới kế hoạch mua sắm: ' + (created.content || ''), 'COMPANY');
          persistAndNotify({ purchasingPlans: nextPurs });
          return { purchasingPlans: nextPurs };
        });
        return created.id;
      } catch (e) {
        console.error('Failed to add purchasing plan', e);
        return undefined;
      }
    },

    updatePurchasingPlan: async (id, fields) => {
      await ensureWriteAuthSession();
      get().markMutation();
      const audit = getAuditFields();
      const fieldsWithAudit = { updatedBy: audit.updatedBy, updatedAt: audit.updatedAt, ...fields };
      const oldPlan = get().purchasingPlans.find((p) => p.id === id);
      // Optimistic update
      set((state) => {
        const nextPurs = state.purchasingPlans.map((p) => (p.id === id ? { ...p, ...fieldsWithAudit } : p));
        persistAndNotify({ purchasingPlans: nextPurs });
        return { purchasingPlans: nextPurs };
      });
      try {
        const updated = normalizePurchasingPlan(await api.accounting.updatePurchasing(id, fieldsWithAudit));
        const merged = {
          ...updated,
          updatedBy: updated.updatedBy || audit.updatedBy,
          updatedAt: updated.updatedAt || audit.updatedAt,
        };
        set((state) => {
          const nextPurs = state.purchasingPlans.map((p) => (p.id === id ? merged : p));
          
          let changes = [];
          if (oldPlan) {
            if (oldPlan.stt !== merged.stt) changes.push(`STT: "${oldPlan.stt || ''}" -> "${merged.stt || ''}"`);
            if (oldPlan.content !== merged.content) changes.push(`Nội dung: "${oldPlan.content || ''}" -> "${merged.content || ''}"`);
            if (oldPlan.volumeContract !== merged.volumeContract) changes.push(`KL: "${oldPlan.volumeContract || ''}" -> "${merged.volumeContract || ''}"`);
            if (oldPlan.unit !== merged.unit) changes.push(`ĐVT: "${oldPlan.unit || ''}" -> "${merged.unit || ''}"`);
            if (oldPlan.unitPrice !== merged.unitPrice) changes.push(`Đơn giá: "${oldPlan.unitPrice || ''}" -> "${merged.unitPrice || ''}"`);
            const oldNoteClean = cleanNoteForLog(oldPlan.notes).trim();
            const newNoteClean = cleanNoteForLog(merged.notes).trim();
            if (oldNoteClean !== newNoteClean && (oldNoteClean || newNoteClean)) changes.push(`Ghi chú: "${oldNoteClean || '(trống)'}" -> "${newNoteClean || '(trống)'}"`);
          }
          const detailStr = changes.length > 0 ? ` |Detail:Dự án ${merged.projectCode}, Đầu mục ${merged.stt}: ${changes.join(', ')}` : '';
          
          get().logActivity('Cập nhật Mua hàng nhà thầu: ' + (merged.content || id) + detailStr, merged.projectCode || 'COMPANY');
          persistAndNotify({ purchasingPlans: nextPurs });
          return { purchasingPlans: nextPurs };
        });
      } catch (e: any) {
        console.error('Failed to update purchasing plan', e);
        if (typeof window !== 'undefined') alert('Lỗi lưu mua sắm: ' + (e.message || String(e)));
      }
    },

    deletePurchasingPlan: async (id) => {
      await ensureWriteAuthSession();
      try {
        await api.accounting.deletePurchasing(id);
        set((state) => {
          const nextPurs = state.purchasingPlans.filter((p) => p.id !== id);
          const plan = state.purchasingPlans.find(p=>p.id===id); get().logActivity('Xóa kế hoạch mua sắm: ' + (plan?.content || id), 'COMPANY');
          persistAndNotify({ purchasingPlans: nextPurs });
          return { purchasingPlans: nextPurs };
        });
      } catch (e) {
        console.error('Failed to delete purchasing plan', e);
        throw e;
      }
    },

    addExpense: async (expData) => {
      await ensureWriteAuthSession();
      try {
        const created = normalizeExpense(await api.accounting.createExpense(expData));
        set((state) => {
          const nextExps = [created, ...state.expenses];
          get().logActivity('Thêm mới chi phí: ' + (created.content || ''), 'COMPANY');
          persistAndNotify({ expenses: nextExps });
          return { expenses: nextExps };
        });
        try {
          const projObj = get().projects.find((p) => p.code === created.projectCode || p.id === created.projectCode);
          const projTitle = projObj?.name || created.projectCode || 'Dự án';
          const actor = (window as any).__titsmart_current_user?.name || (window as any).__titsmart_current_user?.username || 'Nhân sự';
          const memberIds = Array.isArray((projObj as any)?.members) ? (projObj as any).members.map((m: any) => m.id || m.userId || m) : [];
          const targets = Array.from(new Set([
            (projObj as any)?.managerId,
            (projObj as any)?.directorId,
            ...memberIds,
          ].filter(Boolean))) as string[];
          const amt = Number((created as any).totalAmount || (created as any).amount || 0).toLocaleString('vi-VN');
          get().addNotification({
            title: `Chi phí mới: ${projTitle}`,
            message: `${actor} đã thêm chi phí "${created.content || ''}" (${amt} đ).`,
            type: 'expense_update',
            link: `/projects/${encodeURIComponent(projObj?.id || created.projectCode || '')}/cost-plan?tab=EXPENSE`,
            ...(targets.length > 0 ? { targetUserIds: targets } : {}),
          } as any);
        } catch {}
        return created;
      } catch (e) {
        console.error('Failed to add expense', e);
        throw e;
      }
    },

    addExpensesBatch: async (expDataArray) => {
      await ensureWriteAuthSession();
      try {
        const createdBatch = (await api.accounting.createExpensesBatch(expDataArray)).map(normalizeExpense);
        set((state) => {
          const nextExps = [...createdBatch, ...state.expenses];
          get().logActivity(`Nhập ${createdBatch.length} chi phí mới`, 'COMPANY');
          persistAndNotify({ expenses: nextExps });
          return { expenses: nextExps };
        });
        return createdBatch;
      } catch (e) {
        console.error('Failed to add expenses batch', e);
        // Fallback
        const results: ProjectExpense[] = [];
        for (const exp of expDataArray) {
          try {
            const created = normalizeExpense(await api.accounting.createExpense(exp));
            results.push(created);
          } catch (err) {
            console.error('Failed fallback add expense', err);
          }
        }
        if (results.length > 0) {
          set((state) => {
            const nextExps = [...results, ...state.expenses];
            persistAndNotify({ expenses: nextExps });
            return { expenses: nextExps };
          });
        }
        return results;
      }
    },

    updateExpense: async (id, fields) => {
      await ensureWriteAuthSession();
      try {
        const res = await api.accounting.updateExpense(id, fields);
        const updated = normalizeExpense(res);
        set((state) => {
          const nextExps = state.expenses.map((e) => (e.id === id ? { ...e, ...updated, ...fields } : e));
          get().logActivity('Cập nhật chi phí: ' + (updated.content || id), 'COMPANY');
          persistAndNotify({ expenses: nextExps });
          return { expenses: nextExps };
        });
      } catch (e) {
        console.error('Failed to update expense', e);
        if (isAuthPermissionError(e)) void recoverOrForceLogoutOnAuthError(e);
        throw e;
      }
    },

    deleteExpense: async (id) => {
      await ensureWriteAuthSession();
      try {
        const exp = get().expenses.find((e) => e.id === id);
        await api.accounting.deleteExpense(id, exp?.invoiceUrl);
        set((state) => {
          const nextExps = state.expenses.filter((e) => e.id !== id);
          get().logActivity('Xóa chi phí: ' + (exp?.content || id), 'COMPANY');
          persistAndNotify({ expenses: nextExps });
          return { expenses: nextExps };
        });
      } catch (e) {
        console.error('Failed to delete expense', e);
        throw e;
      }
    },

    addLaborPayroll: async (labData) => {
      await ensureWriteAuthSession();
      try {
        const created = normalizeLaborPayroll(await api.accounting.createLaborPayroll(labData));
        set((state) => {
          const nextPayrolls = [created, ...state.laborPayrolls];
          get().logActivity('Thêm mới bảng lương: ' + (created.content || ''), 'COMPANY');
          persistAndNotify({ laborPayrolls: nextPayrolls });
          return { laborPayrolls: nextPayrolls };
        });
      } catch (e) {
        console.error('Failed to add payroll', e);
        throw e;
      }
    },

    updateLaborPayroll: async (id, fields) => {
      await ensureWriteAuthSession();
      try {
        const updated = normalizeLaborPayroll(await api.accounting.updateLaborPayroll(id, fields));
        set((state) => {
          const nextPayrolls = state.laborPayrolls.map((l) => (l.id === id ? updated : l));
          get().logActivity('Cập nhật bảng lương: ' + (updated.content || id), 'COMPANY');
          persistAndNotify({ laborPayrolls: nextPayrolls });
          return { laborPayrolls: nextPayrolls };
        });
      } catch (e) {
        console.error('Failed to update payroll', e);
        if (isAuthPermissionError(e)) void recoverOrForceLogoutOnAuthError(e);
        throw e;
      }
    },

    deleteLaborPayroll: async (id) => {
      await ensureWriteAuthSession();
      try {
        await api.accounting.deleteLaborPayroll(id);
        set((state) => {
          const nextPayrolls = state.laborPayrolls.filter((l) => l.id !== id);
          const pr = state.laborPayrolls.find(l=>l.id===id); get().logActivity('Xóa bảng lương: ' + (pr?.content || id), 'COMPANY');
          persistAndNotify({ laborPayrolls: nextPayrolls });
          return { laborPayrolls: nextPayrolls };
        });
      } catch (e) {
        console.error('Failed to delete payroll', e);
        throw e;
      }
    },

    addDocumentTrack: async (trackData) => {
      await ensureWriteAuthSession();
      const tempId = `doc-${Date.now()}`;
      const audit = getAuditFields();
      const existingTracks = get().documentTracks || [];
      const parentDoc = trackData.parentId ? existingTracks.find((d) => d.id === trackData.parentId) : undefined;
      const siblingBatches = trackData.parentId ? getDocumentChildren(existingTracks, trackData.parentId) : [];
      const nextBatchNo = trackData.parentId
        ? trackData.batchNo ??
          (siblingBatches.reduce((max, b) => Math.max(max, Number(b.batchNo || 0)), 0) + 1)
        : (trackData.batchNo ?? null);

      const normalizedTrackData: any = {
        ...trackData,
        ...(parentDoc
          ? {
              parentId: parentDoc.id,
              batchNo: nextBatchNo,
              flowType: parentDoc.flowType || trackData.flowType,
              projectCode: parentDoc.projectCode || trackData.projectCode,
              company: parentDoc.company || trackData.company,
              subType: parentDoc.subType || trackData.subType,
            }
          : trackData.parentId
          ? { parentId: trackData.parentId, batchNo: nextBatchNo }
          : {}),
      };

      const optimisticDoc: DocumentTrack = {
        ...(normalizedTrackData as DocumentTrack),
        ...audit,
        createdAt: new Date().toISOString(),
        id: tempId,
        stt: normalizedTrackData.stt || '',
        contractNo: normalizedTrackData.contractNo || '',
        contractName: normalizedTrackData.contractName || '',
        projectCode: normalizedTrackData.projectCode || '',
        company: normalizedTrackData.company || '',
        receiverName: normalizedTrackData.receiverName || '',
        phone: normalizedTrackData.phone || '',
        address: normalizedTrackData.address || '',
        sendDate: normalizedTrackData.sendDate || '',
        docStatus: normalizedTrackData.docStatus || 'Chưa ký',
        contractValue: normalizedTrackData.contractValue || 0,
        prepayPercent: normalizedTrackData.prepayPercent || 0,
        prepayAmount: normalizedTrackData.prepayAmount || 0,
        paymentStatus: normalizedTrackData.paymentStatus || 'Chưa thanh toán',
        isCompleted: !!normalizedTrackData.isCompleted,
        projectId: get().projects.find(p => p.code === normalizedTrackData.projectCode)?.id
      };

      set((state) => {
        const nextTracks = [optimisticDoc, ...state.documentTracks];
        const freshNotifs = generateDocumentDueNotifications(nextTracks, state.notifications);
        const nextNotifs = freshNotifs.length > 0 ? [...freshNotifs, ...state.notifications] : state.notifications;
        persistAndNotify({ documentTracks: nextTracks, notifications: nextNotifs });
        return { documentTracks: nextTracks, notifications: nextNotifs };
      });

      try {
        const created = await api.accounting.createDocumentTrack({ ...normalizedTrackData, ...audit });
        let savedFinalDoc: DocumentTrack | undefined;
        set((state) => {
          const finalDoc: DocumentTrack = {
            ...optimisticDoc,
            ...(created || {}),
            id: (created && created.id) ? created.id : tempId,
            notes: stripDocMetaNotes((created && created.notes) || normalizedTrackData.notes || ''),
            createdById: (created && created.createdById) || optimisticDoc.createdById || '',
            createdByName: (created && created.createdByName) || optimisticDoc.createdByName || '',
            updatedBy: (created && created.updatedBy) || optimisticDoc.updatedBy || '',
            updatedAt: (created && created.updatedAt) || optimisticDoc.updatedAt || new Date().toISOString()
          };
          savedFinalDoc = finalDoc;
          const nextTracks = state.documentTracks.map(d => d.id === tempId ? finalDoc : d);
          const freshNotifs = generateDocumentDueNotifications(nextTracks, state.notifications);
          const nextNotifs = freshNotifs.length > 0 ? [...freshNotifs, ...state.notifications] : state.notifications;
          get().logActivity('Thêm mới hồ sơ: ' + (finalDoc.contractName || normalizedTrackData.contractName || ''), normalizedTrackData.projectCode || 'COMPANY');
          persistAndNotify({ documentTracks: nextTracks, notifications: nextNotifs });
          return { documentTracks: nextTracks, notifications: nextNotifs };
        });

        // Broadcast realtime notification
        const currentUser = useAuthStore.getState().user;
        const pCode = normalizedTrackData.projectCode || 'COMPANY';
        const targetScope = pCode;
        const docName = normalizedTrackData.contractName || normalizedTrackData.contractNo || 'hồ sơ';
        const actorName = audit.updatedBy || currentUser?.name || currentUser?.username || 'Thành viên';
        const projPrefix = resolveAlertProjectPrefix(pCode, undefined, get().projects);

        get().addNotification({
          title: `Hồ sơ mới: ${docName}`,
          message: `${projPrefix}${actorName} đã thêm hồ sơ: ${docName}`,
          type: `document_update:::${targetScope}`,
          icon: 'description',
          link: `/document-tracking?project=${encodeURIComponent(pCode)}&highlight=${encodeURIComponent(docName)}`
        }).catch(() => {});
        return savedFinalDoc;
      } catch (e) {
        console.error('Failed to persist document track to DB:', e);
        set((state) => {
          const nextTracks = state.documentTracks.filter(d => d.id !== tempId);
          persistAndNotify({ documentTracks: nextTracks });
          return { documentTracks: nextTracks };
        });
        throw e;
      }
    },

    updateDocumentTrack: async (id, fields) => {
      await ensureWriteAuthSession();
      const audit = getAuditFields();
      const allTracks = get().documentTracks || [];
      const existingDoc = allTracks.find(d => d.id === id);
      const previousTracksSnapshot = allTracks.map(d => ({ ...d }));
      const originalCreatorId = fields.createdById || existingDoc?.createdById || '';
      const originalCreatorName = fields.createdByName || existingDoc?.createdByName || '';

      const isParentDoc = existingDoc && !existingDoc.parentId && fields.parentId === undefined;
      const childDocs = isParentDoc ? allTracks.filter((d) => d.parentId === id) : [];
      const cascadeFields: Partial<DocumentTrack> = {};
      if (isParentDoc && childDocs.length > 0) {
        if (fields.projectCode !== undefined && fields.projectCode !== existingDoc.projectCode) {
          cascadeFields.projectCode = fields.projectCode;
        }
        if (fields.company !== undefined && fields.company !== existingDoc.company) {
          cascadeFields.company = fields.company;
        }
        if (fields.flowType !== undefined && fields.flowType !== existingDoc.flowType) {
          cascadeFields.flowType = fields.flowType;
        }
        if (fields.subType !== undefined && fields.subType !== existingDoc.subType) {
          cascadeFields.subType = fields.subType;
        }
      }
      const hasCascade = Object.keys(cascadeFields).length > 0;

      set((state) => {
        const nextTracks = state.documentTracks.map((d) => {
          if (d.id === id) {
            const merged = {
              ...d,
              ...fields,
              ...audit,
              notes: stripDocMetaNotes(fields.notes !== undefined ? fields.notes : d.notes || '')
            };
            merged.createdById = originalCreatorId || d.createdById || '';
            merged.createdByName = originalCreatorName || d.createdByName || '';
            return merged;
          }
          if (hasCascade && d.parentId === id) {
            return { ...d, ...cascadeFields, ...audit };
          }
          return d;
        });
        const freshNotifs = generateDocumentDueNotifications(nextTracks, state.notifications);
        const nextNotifs = freshNotifs.length > 0 ? [...freshNotifs, ...state.notifications] : state.notifications;
        persistAndNotify({ documentTracks: nextTracks, notifications: nextNotifs });
        return { documentTracks: nextTracks, notifications: nextNotifs };
      });
      try {
        const payload: any = {
          ...fields,
          ...audit,
          createdById: originalCreatorId,
          createdByName: originalCreatorName
        };
        const updated = await api.accounting.updateDocumentTrack(id, payload);
        if (hasCascade && childDocs.length > 0) {
          await Promise.all(
            childDocs.map((child) =>
              api.accounting.updateDocumentTrack(child.id, {
                ...cascadeFields,
                ...audit,
                createdById: child.createdById || '',
                createdByName: child.createdByName || '',
              })
            )
          );
        }
        set((state) => {
          const nextTracks = state.documentTracks.map((d) => {
            if (d.id !== id) return d;
            const merged = {
              ...d,
              ...(updated || {}),
              notes: stripDocMetaNotes((updated && updated.notes) || fields.notes || d.notes || '')
            };
            merged.createdById = originalCreatorId || updated?.createdById || d.createdById || '';
            merged.createdByName = originalCreatorName || updated?.createdByName || d.createdByName || '';
            return merged;
          });
          persistAndNotify({ documentTracks: nextTracks });
          return { documentTracks: nextTracks };
        });
        get().logActivity('Cập nhật hồ sơ: ' + (updated?.contractName || id), fields.projectCode || existingDoc?.projectCode || 'COMPANY');

        // Broadcast realtime notification
        const currentUser = useAuthStore.getState().user;
        const currentDoc = get().documentTracks.find(d => d.id === id);
        const pCode = fields.projectCode || currentDoc?.projectCode || 'COMPANY';
        const pName = get().projects.find(p => p.code === pCode || p.id === pCode)?.name || pCode;
        const targetScope = pCode;
        const docName = fields.contractName || currentDoc?.contractName || fields.contractNo || currentDoc?.contractNo || 'hồ sơ';
        const actorName = audit.updatedBy || currentUser?.name || currentUser?.username || 'Thành viên';

        get().addNotification({
          title: `Cập nhật hồ sơ: ${docName}`,
          message: `[${pName}] ${actorName} đã cập nhật hồ sơ: ${docName}`,
          type: `document_update:::${targetScope}`,
          icon: 'description',
          link: `/document-tracking?project=${encodeURIComponent(pCode)}&highlight=${encodeURIComponent(docName)}`
        }).catch(() => {});
      } catch (e) {
        console.error('Failed to update document track in DB:', e);
        set(() => {
          persistAndNotify({ documentTracks: previousTracksSnapshot });
          return { documentTracks: previousTracksSnapshot };
        });
        throw e;
      }
    },

    deleteDocumentTrack: async (id, options) => {
      await ensureWriteAuthSession();
      try {
        const allTracks = get().documentTracks || [];
        const doc = allTracks.find((d) => d.id === id);
        const children = allTracks.filter((d) => d.parentId === id);

        if (children.length > 0 && !options?.deleteChildren) {
          throw new Error(
            `Hồ sơ chính này còn ${children.length} đợt con. Vui lòng xác nhận xóa cả ${children.length} đợt.`
          );
        }

        const deletedIds = new Set<string>([id]);
        if (children.length > 0) {
          for (const child of children) {
            await api.accounting.deleteDocumentTrack(child.id, child.fileUrls);
            deletedIds.add(child.id);
          }
        }

        await api.accounting.deleteDocumentTrack(id, doc?.fileUrls);
        set((state) => {
          const nextTracks = state.documentTracks.filter((d) => !deletedIds.has(d.id));
          get().logActivity(
            children.length > 0
              ? `Xóa hồ sơ chính và ${children.length} đợt con: ${doc?.contractName || id}`
              : `Xóa hồ sơ: ${doc?.contractName || id}`,
            doc?.projectCode || 'COMPANY'
          );
          persistAndNotify({ documentTracks: nextTracks });
          return { documentTracks: nextTracks };
        });
      } catch (e) {
        console.error('Failed to delete document track', e);
        throw e;
      }
    },
    
    updateFieldLog: async (id, input) => {
      try {
        const audit = getAuditFields();
        const updated = await api.fieldLogs.update(id, { ...input, ...audit });
        set((state) => {
          const nextLogs = state.fieldLogs.map(l => l.id === id ? { ...l, ...updated, ...audit } : l);
          get().logActivity('Cập nhật nhật ký hiện trường: ' + (updated.projectCode || ''), 'COMPANY');
          persistAndNotify({ fieldLogs: nextLogs });
          return { fieldLogs: nextLogs };
        });

        const currentUser = useAuthStore.getState().user;
        const currentLog = get().fieldLogs.find(l => l.id === id);
        const pCode = updated?.projectCode || (input as any)?.projectCode || currentLog?.projectCode || 'COMPANY';
        const taskId = updated?.taskId || (input as any)?.taskId || currentLog?.taskId || '';
        const task = taskId ? get().tasks.find(t => t.id === taskId) : undefined;
        const taskName = task?.name || '';
        const targetScope = pCode;
        const actorName = audit.updatedBy || currentUser?.name || currentUser?.username || 'Kỹ sư';

        const notifParams = new URLSearchParams();
        notifParams.set('project', pCode);
        if (taskId) notifParams.set('taskId', taskId);
        if (taskName) notifParams.set('highlight', taskName);

        const projPrefix = resolveAlertProjectPrefix(pCode, undefined, get().projects);
        const titleProjSuffix = projPrefix ? `: ${projPrefix.replace(/\s+—\s+$/, '')}` : '';

        get().addNotification({
          title: `Cập nhật nhật ký hiện trường${titleProjSuffix}`,
          message: `${projPrefix}${actorName} đã cập nhật nhật ký hiện trường${taskName ? `: ${taskName}` : ''}`,
          type: `field_log:::${targetScope}:::${taskId}:::${taskName}`,
          icon: 'history_edu',
          link: `/projects/${encodeURIComponent(pCode)}/field-logs?${notifParams.toString()}`
        }).catch(() => {});
      } catch (e) {
        console.error('Failed to update field log', e);
        throw e;
      }
    },
    addFieldLog: async (input) => {
      try {
        const audit = getAuditFields();
        const created = await api.fieldLogs.create({ ...input, ...audit });
        set((state) => {
          const nextLogs = [{ ...created, ...audit }, ...state.fieldLogs];
          get().logActivity('Thêm mới nhật ký hiện trường: ' + (created.projectCode), 'COMPANY');
          persistAndNotify({ fieldLogs: nextLogs });
          return { fieldLogs: nextLogs };
        });

        const currentUser = useAuthStore.getState().user;
        const pCode = created.projectCode || input.projectCode || 'COMPANY';
        const taskId = created.taskId || input.taskId || '';
        const task = taskId ? get().tasks.find(t => t.id === taskId) : undefined;
        const taskName = task?.name || '';
        const targetScope = pCode;
        const actorName = audit.updatedBy || currentUser?.name || currentUser?.username || 'Kỹ sư';

        const notifParams = new URLSearchParams();
        notifParams.set('project', pCode);
        if (taskId) notifParams.set('taskId', taskId);
        if (taskName) notifParams.set('highlight', taskName);

        const projPrefix = resolveAlertProjectPrefix(pCode, undefined, get().projects);
        const titleProjSuffix = projPrefix ? `: ${projPrefix.replace(/\s+—\s+$/, '')}` : '';

        get().addNotification({
          title: `Nhật ký công trình mới${titleProjSuffix}`,
          message: `${projPrefix}${actorName} đã thêm nhật ký hiện trường${taskName ? `: ${taskName}` : ''}`,
          type: `field_log:::${targetScope}:::${taskId}:::${taskName}`,
          icon: 'history_edu',
          link: `/projects/${encodeURIComponent(pCode)}/field-logs?${notifParams.toString()}`
        }).catch(() => {});
      } catch (e) {
        console.error('Failed to add field log', e);
        throw e;
      }
    },

    deleteFieldLog: async (id) => {
      try {
        await api.fieldLogs.delete(id);
        set((state) => {
          const nextLogs = state.fieldLogs.filter((l) => l.id !== id);
          const log = state.fieldLogs.find(l=>l.id===id); get().logActivity('Xóa nhật ký hiện trường: ' + (log?.projectCode || id), 'COMPANY');
          persistAndNotify({ fieldLogs: nextLogs });
          return { fieldLogs: nextLogs };
        });
      } catch (e) {
        console.error('Failed to delete field log', e);
        throw e;
      }
    },

    logActivity: (action, project, user) => {
      const authUser = useAuthStore.getState().user;
      const actualUser = user || (authUser ? (authUser.name || authUser.username) : 'Hệ thống');

      const icon = action.toLowerCase().includes('tiến độ') ? 'trending_up' :
            action.toLowerCase().includes('chi') || action.toLowerCase().includes('lương') || action.toLowerCase().includes('hợp đồng') ? 'payments' :
            action.toLowerCase().includes('kho') || action.toLowerCase().includes('vật tư') ? 'warehouse' :
            action.toLowerCase().includes('hồ sơ') ? 'drafts' : 'history';
      const badgeBg = action.toLowerCase().includes('tiến độ') ? 'bg-blue-50' :
                 action.toLowerCase().includes('chi') || action.toLowerCase().includes('lương') || action.toLowerCase().includes('hợp đồng') ? 'bg-emerald-50' :
                 action.toLowerCase().includes('kho') || action.toLowerCase().includes('vật tư') ? 'bg-amber-50' :
                 action.toLowerCase().includes('hồ sơ') ? 'bg-violet-50' : 'bg-slate-50';
      const iconColor = action.toLowerCase().includes('tiến độ') ? 'text-blue-500' :
                   action.toLowerCase().includes('chi') || action.toLowerCase().includes('lương') || action.toLowerCase().includes('hợp đồng') ? 'text-emerald-500' :
                   action.toLowerCase().includes('kho') || action.toLowerCase().includes('vật tư') ? 'text-amber-500' :
                   action.toLowerCase().includes('hồ sơ') ? 'text-violet-500' : 'text-slate-500';

      // Optimistic update local state ngay lập tức
      set((state) => {
        const optimisticLog: ActivityLog = {
          id: 'act-' + Date.now() + '-' + Math.floor(Math.random() * 100),
          user: actualUser,
          action,
          project,
          timestamp: new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) + ' ' + new Date().toLocaleDateString('vi-VN'),
          icon,
          badgeBg,
          iconColor,
        };
        // Tổng quan chỉ giữ một cửa sổ nhỏ; lịch sử đầy đủ được truy vấn theo dự án khi mở chi tiết.
        const nextLogs = [optimisticLog, ...state.activityLogs].slice(0, 300);
        persistAndNotify({ activityLogs: nextLogs });
        return { activityLogs: nextLogs };
      });

      api.activityLogs.create({
        action,
        project,
        user: actualUser,
        icon,
        badgeBg,
      }).catch(err => console.warn('Could not save activity log:', err));
    },
  };
});

// ==========================================
// SUPABASE REALTIME: Tự động đồng bộ dữ liệu giữa các thiết bị
// ==========================================
const REALTIME_TABLES = [
  'projects', 'tasks', 'materials', 'issues', 'engineers',
  'notifications', 'inventory_transactions',
  'material_plans', 'purchasing_plans', 'expenses',
  'labor_payrolls', 'document_tracks', 'field_logs', 'direct_messages',
  'activity_logs', 'branding'
];

let realtimeChannel: any = null;

export function broadcastRealtimeSync(table?: string) {
  if (realtimeChannel) {
    try {
      realtimeChannel.send({
        type: 'broadcast',
        event: 'REALTIME_SYNC',
        payload: { table, timestamp: Date.now() }
      });
    } catch {}
  }
}

export function setupRealtimeSync() {
  if (realtimeChannel) {
    return () => {};
  }

  // Debounce thông minh: gom nhiều sự kiện broadcast liên tiếp thành 1 lần refresh duy nhất
  // Giúp tiết kiệm 80-90% băng thông mạng (Egress) và ngăn quá tải Supabase API
  let changedTables = new Set<string>();
  let refreshTimeout: any = null;
  let chatNotificationTimeout: any = null;

  const debouncedRefresh = (payload?: any) => {
    if (payload && payload.table) {
      changedTables.add(payload.table);
    }

    // Với tin nhắn chat và thông báo: ưu tiên cập nhật nhanh (debounce 600ms)
    if (payload && (payload.table === 'direct_messages' || payload.table === 'notifications' || payload.table === 'branding')) {
      if (chatNotificationTimeout) clearTimeout(chatNotificationTimeout);
      chatNotificationTimeout = setTimeout(() => {
        const store = useRealtimeStore.getState();
        if (payload.table === 'branding') {
          import('./uiStore').then(({ useUIStore }) => {
            useUIStore.getState().fetchBrandingFromCloud();
          });
        }
        if (payload.table === 'direct_messages') store.fetchDirectMessages();
        if (payload.table === 'notifications') {
          store.fetchNotifications();
        }
      }, 2500);
      return;
    }

    // Với dữ liệu nghiệp vụ: gom nhiều thao tác trong 500ms thành 1 lần fetch chọn lọc đúng bảng thay đổi
    if (refreshTimeout) clearTimeout(refreshTimeout);
    refreshTimeout = setTimeout(async () => {
      const store = useRealtimeStore.getState();
      // Nếu thao tác vừa diễn ra trên chính tab này (trong vòng 5s) -> Bỏ qua re-fetch
      if (Date.now() - store.lastMutationTime < 5000) {
        changedTables.clear();
        return;
      }

      const tables = Array.from(changedTables);
      changedTables.clear();
      if (tables.length === 0) {
        return;
      }
      console.log('[Realtime] Đã nhận tín hiệu thay đổi từ thiết bị khác. Cập nhật dữ liệu cho:', tables);
      
      if (tables.includes('projects')) store.fetchProjects();
      if (tables.includes('tasks')) store.fetchTasks(undefined);
      if (tables.includes('materials') || tables.includes('inventory_transactions')) store.fetchMaterials(undefined);
      if (tables.includes('issues')) store.fetchIssues(undefined);
      if (tables.includes('engineers')) store.fetchEngineers();

      // Selective refresh cho từng bảng kế toán / hồ sơ thay vì fetch toàn bộ
      if (tables.includes('expenses')) {
        try {
          const expenses = await api.accounting.getExpenses();
          if (Array.isArray(expenses)) useRealtimeStore.setState({ expenses });
        } catch (e) { console.warn('[Realtime] Selective expenses fetch failed', e); }
      }
      if (tables.includes('labor_payrolls')) {
        try {
          const laborPayrolls = await api.accounting.getLaborPayrolls();
          if (Array.isArray(laborPayrolls)) useRealtimeStore.setState({ laborPayrolls });
        } catch (e) { console.warn('[Realtime] Selective labor_payrolls fetch failed', e); }
      }
      if (tables.includes('material_plans')) {
        try {
          const plans = await api.accounting.getMaterialPlans();
          if (Array.isArray(plans)) useRealtimeStore.setState({ materialPlans: plans.map(normalizeMaterialPlan) });
        } catch (e) { console.warn('[Realtime] Selective material_plans fetch failed', e); }
      }
      if (tables.includes('project_purchasing') || tables.includes('purchasing_plans')) {
        try {
          const purchasings = await api.accounting.getPurchasings();
          if (Array.isArray(purchasings)) useRealtimeStore.setState({ purchasingPlans: purchasings.map(normalizePurchasingPlan) });
        } catch (e) { console.warn('[Realtime] Selective purchasing_plans fetch failed', e); }
      }
      if (tables.includes('documents') || tables.includes('document_tracks')) {
        try {
          const docs = await api.accounting.getDocumentTracks();
          if (Array.isArray(docs)) useRealtimeStore.setState({ documentTracks: docs });
        } catch (e) { console.warn('[Realtime] Selective documents fetch failed', e); }
      }
      if (tables.includes('purchase_requests')) {
        window.dispatchEvent(new CustomEvent('titsmart-purchasing-updated'));
      }
      if (tables.includes('fund_requests')) {
        window.dispatchEvent(new CustomEvent('titsmart_fund_updated'));
      }

      // Chỉ re-fetch field_logs nếu đã từng tải
      if (store.fieldLogs.length > 0 && tables.includes('field_logs')) {
        store.fetchFieldLogs();
      }

      if (tables.includes('activity_logs')) {
        store.fetchActivityLogs();
        // Activity logs contain leave requests and attendance adjustments.
        // Notify the feature pages as well when this update came from another device.
        window.dispatchEvent(new CustomEvent('titsmart_leaves_updated'));
        window.dispatchEvent(new CustomEvent('titsmart_attendance_updated'));
      }
    }, 500);
  };

  // Tạo 1 Channel tổng lắng nghe broadcast và database changes thời gian thực
  const channel = supabase.channel('realtime-global-sync', {
    config: {
      broadcast: { self: false },
    }
  });

  // 1. Lắng nghe sự kiện Broadcast thời gian thực giữa tất cả các thiết bị/trình duyệt
  channel.on('broadcast', { event: 'REALTIME_SYNC' }, (eventData: any) => {
    debouncedRefresh(eventData?.payload);
  });

  // 2. LẮNG NGHE POSTGRES_CHANGES TRỰC TIẾP TỪ DATABASE CHO THÔNG BÁO!
  // Khi bất kỳ ai ở bất kỳ thiết bị nào (web, mobile, backend) tạo/sửa thông báo:
  channel.on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications' }, (payload: any) => {
    console.log('[Realtime] Nhận thông báo mới tức thì từ Database:', payload?.new?.title);
    useRealtimeStore.getState().fetchNotifications();
  });
  channel.on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'notifications' }, () => {
    useRealtimeStore.getState().fetchNotifications();
  });

  // 3. Lắng nghe tin nhắn chat thời gian thực
  channel.on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'direct_messages' }, () => {
    console.log('[Realtime] Nhận tin nhắn chat mới tức thì từ Database');
    useRealtimeStore.getState().fetchDirectMessages();
  });

  // 4. Chỉ giữ postgres_changes cho bảng purchase_requests để Trung tâm phê duyệt cập nhật tức thì.
  //    14 bảng còn lại đồng bộ qua Broadcast ('REALTIME_SYNC') để giảm tải WAL/RLS cho Postgres.
  channel.on('postgres_changes', { event: '*', schema: 'public', table: 'purchase_requests' }, () => {
    debouncedRefresh({ table: 'purchase_requests' });
    window.dispatchEvent(new CustomEvent('titsmart-purchasing-updated'));
  });

  // Trạng thái kết nối WebSocket cho Smart Heartbeat Polling & Exponential Backoff
  let isWsSubscribed = false;
  let lastSlowPollAt = 0;
  let retryCount = 0;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  const scheduleReconnect = () => {
    if (reconnectTimer) return;
    const delayMs = Math.min(30000, 3000 * Math.pow(2, retryCount));
    retryCount = Math.min(retryCount + 1, 4);
    console.warn(`[Realtime] Kết nối Realtime bị ngắt, thử kết nối lại sau ${Math.round(delayMs / 1000)}s...`);
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      subscribeChannel();
    }, delayMs);
  };

  // Đăng ký channel và tự động kết nối lại với Exponential Backoff nếu bị gián đoạn mạng
  const subscribeChannel = () => {
    void (async () => {
      if (!(await hasValidAuthSession())) {
        isWsSubscribed = false;
        return;
      }
      try {
        channel.subscribe((status: string) => {
          console.log('[Realtime] Trạng thái kết nối:', status);
          if (status === 'SUBSCRIBED') {
            isWsSubscribed = true;
            retryCount = 0;
            if (reconnectTimer) {
              clearTimeout(reconnectTimer);
              reconnectTimer = null;
            }
          } else if (status === 'CLOSED' || status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
            isWsSubscribed = false;
            scheduleReconnect();
          }
        });
      } catch (e) {
        isWsSubscribed = false;
        console.warn('[Realtime] Could not subscribe to realtime channel', e);
        scheduleReconnect();
      }
    })();
  };
  subscribeChannel();

  // Smart Heartbeat Polling: 180s (3 phút) khi WebSocket đang kết nối (SUBSCRIBED), 30s khi mất WebSocket.
  // Khi Electron chạy ngầm (hidden), chỉ fetchNotifications() để tránh spam query.
  const isElectron = typeof window !== 'undefined' && Boolean((window as any).electronAPI);
  const isAttendanceOrPersonnelRoute = () => {
    if (typeof window === 'undefined') return false;
    const path = `${window.location.pathname}${window.location.hash}`;
    return path.includes('/attendance') || path.includes('/personnel');
  };

  const heartbeatInterval = setInterval(() => {
    const isHidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
    if (!isElectron && isHidden) return;
    const now = Date.now();
    if (isWsSubscribed && now - lastSlowPollAt < 180000) return;
    lastSlowPollAt = now;
    void hasValidAuthSession().then((valid) => {
      if (!valid) return;
      const store = useRealtimeStore.getState();
      store.fetchNotifications();
      if (isHidden) return;
      store.fetchDirectMessages();
      if (isAttendanceOrPersonnelRoute()) {
        window.dispatchEvent(new CustomEvent('titsmart_attendance_updated'));
        window.dispatchEvent(new CustomEvent('titsmart_leaves_updated'));
      }
    });
  }, 30000);

  // Tự động đồng bộ nhẹ khi người dùng quay lại cửa sổ ứng dụng (throttle 30s, bỏ fetchTasks toàn cục)
  let lastFocusFetch = 0;
  const handleFocus = () => {
    const now = Date.now();
    if (now - lastFocusFetch < 30000) return;
    lastFocusFetch = now;
    void hasValidAuthSession().then((valid) => {
      if (!valid) return;
      const store = useRealtimeStore.getState();
      store.fetchNotifications();
      store.fetchDirectMessages();
      if (isAttendanceOrPersonnelRoute()) {
        window.dispatchEvent(new CustomEvent('titsmart_attendance_updated'));
        window.dispatchEvent(new CustomEvent('titsmart_leaves_updated'));
      }
    });
  };

  const handleVisibilityChange = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      handleFocus();
    }
  };

  const handleOnline = () => {
    console.log('[Realtime] Thiết bị trực tuyến trở lại, đồng bộ dữ liệu...');
    retryCount = 0;
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    handleFocus();
    subscribeChannel();
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('focus', handleFocus);
    window.addEventListener('online', handleOnline);
    document.addEventListener('visibilitychange', handleVisibilityChange);
  }

  realtimeChannel = channel;
  console.log('[Realtime] Đã kích hoạt 1 kênh đồng bộ thời gian thực tối ưu duy nhất (Broadcast + 3 Postgres Changes cốt lõi).');

  return () => {
    clearInterval(heartbeatInterval);
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('online', handleOnline);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    }
    if (realtimeChannel) {
      supabase.removeChannel(realtimeChannel);
    }
    realtimeChannel = null;
  };
}

