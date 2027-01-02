import { doubleTapTouch } from '../utils/touchUtils';
import { saveBlobFile } from '../utils/nativeFileUtils';
import React, { useState, useRef, useEffect } from 'react';
import { resolveProjectCode } from '../utils/projectRef';
import { createPortal } from 'react-dom';
import { useNavigate, useSearchParams, useParams, useLocation } from 'react-router-dom';
import * as XLSX from 'xlsx';
import { exportToStyledExcel } from '../utils/excelExportUtils';
import jsPDF from 'jspdf';
import { useRealtimeStore, calculateTaskProgressFromStatuses } from '../services/realtimeStore';
import { useAuthStore, hasPermission, isDirector, isSystemAdmin } from '../services/authStore';
import { Modal } from '../components/common/Modal';
import { Toast } from '../components/common/Toast';
import { OcrUploadPanel } from '../components/common/OcrUploadPanel';
import { WebOcrExtractedData } from '../services/webOcrService';
import { Task, isTaskActuallyDone, isTaskSectionHeaderItem, getStatusColorStyle , calculateAutoProgressRatio, calculateAutoProgressPercent, normalizeStatusText, purchaseProgressScore, constructionProgressScore, TECH_SPEC_STATUS_OPTIONS, PURCHASE_STATUS_OPTIONS, CONSTRUCTION_STATUS_OPTIONS, ISSUE_STATUS_OPTIONS, getIssueStatusColorStyle } from '../types';
import { CustomSelect } from '@/components/common/CustomSelect';
import { ImportExportDropdown } from '../components/common/ImportExportDropdown';
import { compareTaskStt, formatSectionTitle } from '../utils/taskTreeUtils';
import { AuditInfoCell } from '../components/common/AuditInfoCell';
import { AlertTriangle } from 'lucide-react';
import { TaskDiscussionModal } from '../components/tasks/TaskDiscussionModal';
import { appendTaskDiscussion, getLatestDiscussion, stripDiscussionThread, parseTaskDiscussions } from '../utils/taskDiscussion';
import { getEngineersForProject } from '../utils/projectMemberUtils';
import { deleteStorageFiles, uploadAttachment } from '../utils/fileUploadHelper';
import { PullToRefresh } from '../components/common/PullToRefresh';
import { isUserTaskAssignee, isUserTaskAssigner, isUserTaskFollower, isTaskReadyForAssignment, getTaskDiscussionSenderRole, canUserApproveTask, isHighestLevelPerson } from '../utils/taskPermission';
import { getTaskTimeBounds } from '../utils/taskPeriodFilter';
import { useUIStore } from '../services/uiStore';
import { useTableColumnResize } from '../services/useTableColumnResize';
import { ColumnResizeHandle } from '../components/common/ColumnResizeHandle';

// Convert integer to Roman numeral
const toRoman = (num: number): string => {
  if (num <= 0) return 'I';
  const lookup: [string, number][] = [
    ['M', 1000], ['CM', 900], ['D', 500], ['CD', 400],
    ['C', 100], ['XC', 90], ['L', 50], ['XL', 40],
    ['X', 10], ['IX', 9], ['V', 5], ['IV', 4], ['I', 1]
  ];
  let roman = '';
  let n = num;
  for (const [letter, value] of lookup) {
    while (n >= value) {
      roman += letter;
      n -= value;
    }
  }
  return roman;
};

const fromRoman = (roman: string): number => {
  const values: Record<string, number> = {
    I: 1,
    V: 5,
    X: 10,
    L: 50,
    C: 100,
    D: 500,
    M: 1000,
  };

  return roman
    .toUpperCase()
    .split('')
    .reduce((total, char, index, chars) => {
      const value = values[char] || 0;
      const nextValue = values[chars[index + 1]] || 0;
      return total + (value < nextValue ? -value : value);
    }, 0);
};

const extractLeadingRomanNumber = (text: string): number | null => {
  const match = text.trim().match(/^([IVXLCDM]+)(?:[\s.)-]|$)/i);
  if (!match) return null;

  const roman = match[1].toUpperCase();
  return toRoman(fromRoman(roman)) === roman ? fromRoman(roman) : null;
};

type ImportFileFormat = 'xlsx' | 'csv' | 'pdf' | 'docx';
type ExportFileFormat = 'xlsx' | 'csv' | 'pdf' | 'docx';

const todayStamp = () => new Date().toISOString().split('T')[0];

const downloadBlob = (content: BlobPart, fileName: string, type: string): Promise<void> => saveBlobFile(new Blob([content], { type }), fileName);

const escapeHtml = (value: unknown) => String(value ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;');



const taskStatusFromProgress = (progress: number, currentStatus?: Task['status']): Task['status'] => {
  if ((currentStatus === 'Chờ nhận việc' || currentStatus === 'Có thắc mắc') && progress < 1) return currentStatus;
  if (currentStatus === 'Chờ nghiệm thu' && progress >= 1) return 'Chờ nghiệm thu';
  return (progress >= 1 ? 'Hoàn thành' : progress > 0 ? 'Đang làm' : 'Chưa làm') as Task['status'];
};

const sttSortParts = (value?: string) => {
  const text = String(value || '').trim();
  if (!text) return [Number.POSITIVE_INFINITY];
  const parts = text.match(/\d+/g)?.map((part) => Number.parseInt(part, 10)) || [];
  return parts.length ? parts : [Number.POSITIVE_INFINITY];
};


const cleanIssue = (value?: string) => {
  return String(value || '').split('[DOC-DATA]')[0].trim();
};

const cleanNotes = (value?: string) => {
  return stripDiscussionThread(String(value || ''))
    .replace(/\[order:[\d.]+\]/g, '')
    .replace(/\[section\]/gi, '')
    .replace(/\[contractor\]/gi, '')
    .replace(/\[tech-status:[^\]]+\]/gi, '')
    .replace(/\[STATUS:[^\]]+\]/gi, '')
    .replace(/\[ASSIGNED_USERS:[^\]]+\]/gi, '')
    .replace(/\[FOLLOWERS:[^\]]+\]/gi, '')
    .replace(/\[ASSIGNER:[^\]]+\]/gi, '')
    .replace(/\[START_DATE:[^\]]+\]/gi, '')
    .replace(/\[DUE_DATE:[^\]]+\]/gi, '')
    .replace(/\[THREAD:[\s\S]*?\]\]/gi, '')
    .replace(/\[owner\]/gi, '').replace(/\[doc-track\]/gi, '').replace(/\[doc-track\s*]/gi, '')
    .replace(/Nhà thầu cung cấp/gi, '')
    .replace(/Chủ đầu tư cung cấp/gi, '')
    .replace(/Import từ phụ lục dự án/gi, '')
    .replace(/Đồng bộ từ phụ lục khi tạo dự án/gi, '')
    .split('[DOC-NOTE]')[0]
    .replace(/[\[\]]/g, '') // loại bỏ các dấu ngoặc vuông đơn lẻ bị sót
    .split('|')
    .map(s => s.trim())
    .filter(s => Boolean(s) && !s.startsWith('{') && !s.includes('"senderId"') && s !== ']')
    .join(' | ');
};

// Helper function to truncate long text cleanly
const truncateText = (text: string, maxLength: number = 40): string => {
  if (!text) return '';
  if (text.length <= maxLength) return text;
  return text.substring(0, maxLength) + '...';
};

export const TaskManagementPage: React.FC = () => {
  const navigate = useNavigate();
  const authStore = useAuthStore();
  const { projectId } = useParams();
  const [searchParams] = useSearchParams();
  const tasks = useRealtimeStore(s => s.tasks);
  const projects = useRealtimeStore(s => s.projects);
  const engineers = useRealtimeStore(s => s.engineers);
  const addTask = useRealtimeStore(s => s.addTask);
  const addTasksBatch = useRealtimeStore(s => s.addTasksBatch);
  const updateTask = useRealtimeStore(s => s.updateTask);
  const updateTaskProgress = useRealtimeStore(s => s.updateTaskProgress);
  const approveTask = useRealtimeStore(s => s.approveTask);
  const addProject = useRealtimeStore(s => s.addProject);
  const addNotification = useRealtimeStore(s => s.addNotification);
  const addEngineer = useRealtimeStore(s => s.addEngineer);
  const assignEngineer = useRealtimeStore(s => s.assignEngineer);
  const deleteTask = useRealtimeStore(s => s.deleteTask);
  const addMaterialPlan = useRealtimeStore(s => s.addMaterialPlan);
  const addMaterialPlansBatch = useRealtimeStore(s => s.addMaterialPlansBatch);
  const addPurchasingPlan = useRealtimeStore(s => s.addPurchasingPlan);
  const addPurchasingsBatch = useRealtimeStore(s => s.addPurchasingsBatch);
  const materialPlans = useRealtimeStore(s => s.materialPlans);
  const purchasingPlans = useRealtimeStore(s => s.purchasingPlans);
  const deleteMaterialPlan = useRealtimeStore(s => s.deleteMaterialPlan);
  const deletePurchasingPlan = useRealtimeStore(s => s.deletePurchasingPlan);
  const updateMaterialPlan = useRealtimeStore(s => s.updateMaterialPlan);
  const updatePurchasingPlan = useRealtimeStore(s => s.updatePurchasingPlan);
  const fetchTasks = useRealtimeStore(s => s.fetchTasks);
  const isFetchingTasks = useRealtimeStore(s => s.isFetchingTasks);

  const resolvedProjectCode = React.useMemo(() => {
    if (!projectId) return '';
    const decodedId = decodeURIComponent(projectId).trim().toLowerCase();
    const proj = projects.find(p => 
      p.id?.toLowerCase() === decodedId || 
      p.code?.toLowerCase() === decodedId ||
      p.name?.toLowerCase() === decodedId
    );
    return proj ? proj.code : '';
  }, [projectId, projects]);

  const selectedProjectFromUrl = resolvedProjectCode || searchParams.get('project') || '';

  const highlightTaskId = searchParams.get('taskId');
  const highlightKeyword = searchParams.get('highlight') || searchParams.get('search');
  const [isHighlightActive, setIsHighlightActive] = useState(false);
  const [discussionTask, setDiscussionTask] = useState<Task | null>(null);

  // Fetch tasks and material plans on initial mount if not loaded (Supabase Realtime handles live updates automatically)
  useEffect(() => {
    const store = useRealtimeStore.getState();
    store.fetchTasks(resolvedProjectCode || undefined);
    const hasPlansForProj = resolvedProjectCode
      ? store.materialPlans.some(
          (m) => String(m.projectCode || '').trim().toLowerCase() === resolvedProjectCode.trim().toLowerCase()
        )
      : store.materialPlans.length > 0;
    if (!hasPlansForProj) {
      store.fetchAccounting();
    }
  }, [resolvedProjectCode]);

  // Keep discussionTask synced with updated tasks from realtime store
  useEffect(() => {
    if (discussionTask) {
      const updated = tasks.find(t => t.id === discussionTask.id);
      if (updated && (updated.notes !== discussionTask.notes || updated.status !== discussionTask.status || updated.issue !== discussionTask.issue)) {
        setDiscussionTask(updated);
      }
    }
  }, [tasks, discussionTask]);

  const openedHighlightTaskRef = useRef<string | null>(null);

  useEffect(() => {
    if (highlightTaskId && openedHighlightTaskRef.current !== highlightTaskId) {
      const found = tasks.find(t => t.id === highlightTaskId);
      const latestDisc = found ? getLatestDiscussion(found.notes, found.issue) : null;
      const shouldOpenDiscussion = searchParams.get('discuss') === 'true' || found?.status === 'Có thắc mắc' || Boolean(latestDisc);
      if (found && shouldOpenDiscussion) {
        openedHighlightTaskRef.current = highlightTaskId;
        setDiscussionTask(found);
      }
    }
  }, [highlightTaskId, tasks, searchParams]);

  const handleCloseDiscussion = () => {
    setDiscussionTask(null);
    if (searchParams.get('taskId') || searchParams.get('discuss')) {
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete('taskId');
      nextParams.delete('discuss');
      navigate({ search: nextParams.toString() }, { replace: true });
    }
  };

  useEffect(() => {
    if (highlightTaskId || highlightKeyword) {
      setIsHighlightActive(true);
      // Giữ highlight đủ lâu để dữ liệu công việc tải xong và người dùng
      // kịp nhìn thấy dòng vừa được mở từ lịch sử/thông báo.
      const timer = setTimeout(() => setIsHighlightActive(false), 30000);
      return () => clearTimeout(timer);
    }
  }, [highlightTaskId, highlightKeyword]);

  useEffect(() => {
    if (isHighlightActive) {
      const timer = setTimeout(() => {
        const el = document.querySelector('.system-row-highlighted');
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }, 300);
      return () => clearTimeout(timer);
    }
  }, [isHighlightActive, tasks]);

  const handleAcceptTask = async (task: Task) => {
    const effectivePurchase = resolveEffectivePurchaseStatus(task);
    const effectiveTechSpec = resolveEffectiveTechSpecStatus(task);
    const taskForReadiness = { ...task, purchaseStatus: effectivePurchase, techSpecStatus: effectiveTechSpec || task.techSpecStatus };
    // Kiểm tra điều kiện tiên quyết trước khi cho phép nhận việc
    const readiness = isTaskReadyForAssignment(taskForReadiness, materialPlans);
    if (!readiness.ready) {
      triggerToast(readiness.reason || 'Công việc chưa đủ điều kiện nhận việc (cần Tình trạng "Đáp ứng" và TT Đặt hàng "Đã có hàng")!', 'warning');
      return;
    }

    const constrStatus = task.constrStatus && task.constrStatus !== 'Chưa thi công' ? task.constrStatus : 'Đang thi công';
    const nextProgress = calculateTaskProgressFromStatuses(effectivePurchase, constrStatus);
    const userName = authStore.user?.name || authStore.user?.username || 'Một nhân sự';
    const userId = authStore.user?.id || '';
    const nowIso = new Date().toISOString();
    const todayDateStr = nowIso.split('T')[0];
    const startDateVal = task.startDate || todayDateStr;

    let updatedNotes = appendTaskDiscussion(task.notes || '', {
      type: 'system',
      content: 'Đã xác nhận nhận công việc',
      senderId: userId,
      senderName: userName,
      senderRole: 'Nhân sự đảm nhiệm',
      createdAt: nowIso
    });
    if (!updatedNotes.includes('[START_DATE:')) {
      updatedNotes = `[START_DATE:${startDateVal}] ${updatedNotes}`.trim();
    }

    handleUpdateTaskSync(task.id, { 
      status: 'Đang làm', 
      progress: nextProgress, 
      constrStatus: constrStatus,
      startDate: startDateVal,
      updatedBy: userName,
      updatedAt: nowIso,
      notes: updatedNotes
    });
    triggerToast('Đã xác nhận nhận việc!', 'success');
    
    // Log activity to inform Admin
    const store = useRealtimeStore.getState();
    store.logActivity(`Nhân sự ${userName} đã XÁC NHẬN NHẬN VIỆC hạng mục: "${task.name}"`, task.projectCode || task.projectName);
    
    // Also add explicit notification to assigner
    if (store.addNotification) {
      await store.addNotification({
        title: 'Nhân sự đã nhận việc',
        message: `${userName} đã xác nhận nhận công việc "${task.name}" thuộc dự án ${task.projectCode}.`,
        link: `/projects/${encodeURIComponent(task.projectCode)}/tasks?taskId=${encodeURIComponent(task.id)}&highlight=${encodeURIComponent(task.name || '')}`,
        type: `task_accepted:::${task.assignerId || 'admin'}:::${task.assignerName || 'Quản lý'}`,
        icon: 'check_circle',
        senderId: userId,
        senderName: userName
      });
    }
  };

  const handleReportDone = async (task: Task) => {
    const constrStatus = 'Chờ nghiệm thu';
    const nextProgress = calculateTaskProgressFromStatuses(resolveEffectivePurchaseStatus(task), constrStatus);
    const userName = authStore.user?.name || authStore.user?.username || 'Một nhân sự';
    const userId = authStore.user?.id || '';
    const nowIso = new Date().toISOString();

    const updatedNotes = appendTaskDiscussion(task.notes || '', {
      type: 'system',
      content: 'Đã báo cáo hoàn thành công việc (Chờ nghiệm thu)',
      senderId: userId,
      senderName: userName,
      senderRole: 'Nhân sự đảm nhiệm',
      createdAt: nowIso
    });

    try {
      await updateTaskProgress(task.id, nextProgress, false, {
        status: 'Chờ nghiệm thu',
        constrStatus: constrStatus,
        updatedBy: userName,
        updatedAt: nowIso,
        notes: updatedNotes
      });
      triggerToast('Đã báo cáo hoàn thành! Đang chờ người giao việc nghiệm thu.', 'success');
    } catch (err: any) {
      triggerToast(err?.message || 'Không thể báo cáo hoàn thành công việc!', 'warning');
      return;
    }

    const store = useRealtimeStore.getState();
    store.logActivity(`Nhân sự ${userName} đã BÁO CÁO HOÀN THÀNH hạng mục: "${task.name}" (Chờ nghiệm thu)`, task.projectCode || task.projectName);

    if (store.addNotification) {
      await store.addNotification({
        title: 'Báo cáo hoàn thành công việc',
        message: `${userName} đã báo cáo hoàn thành công việc "${task.name}" thuộc dự án ${task.projectCode}.`,
        link: `/projects/${encodeURIComponent(task.projectCode)}/tasks?taskId=${encodeURIComponent(task.id)}&highlight=${encodeURIComponent(task.name || '')}`,
        type: `task_completed:::${task.assignerId || 'admin'}:::${task.assignerName || 'Quản lý'}`,
        icon: 'done_all',
        senderId: userId,
        senderName: userName
      });
    }
  };

  const canApproveTask = (currentUser: any, task: any): boolean => {
    return canUserApproveTask(currentUser, task, engineers);
  };

  const handleApproveTask = async (task: Task) => {
    if (!canUserApproveTask(authStore.user, task, engineers)) {
      triggerToast('Chỉ người giao việc hoặc người có cấp bậc cao nhất mới có quyền nghiệm thu!', 'warning');
      return;
    }
    const adminName = authStore.user?.name || authStore.user?.username || 'Quản lý';
    const adminId = authStore.user?.id || '';
    const nowIso = new Date().toISOString();

    const updatedNotes = appendTaskDiscussion(task.notes || '', {
      type: 'system',
      content: `Đã nghiệm thu hoàn thành công việc`,
      senderId: adminId,
      senderName: adminName,
      senderRole: 'Người giao việc',
      createdAt: nowIso
    });

    try {
      await approveTask(task.id, {
        status: 'Hoàn thành',
        progress: 1,
        constrStatus: 'Đã hoàn thành',
        isDone: true,
        completedAt: nowIso.split('T')[0],
        reviewerId: adminId,
        reviewerName: adminName,
        updatedBy: adminName,
        updatedAt: nowIso,
        notes: updatedNotes
      });
      triggerToast(`Đã nghiệm thu hoàn thành: "${task.name}"!`, 'success');
    } catch (err: any) {
      triggerToast(err?.message || 'Không thể nghiệm thu công việc!', 'warning');
      return;
    }

    const store = useRealtimeStore.getState();
    store.logActivity(`Người giao việc ${adminName} đã NGHIỆM THU HOÀN THÀNH công việc: "${task.name}"`, task.projectCode || task.projectName);

    if (store.addNotification && (task.assignedEngineerId || task.assignedEngineerName)) {
      const engId = task.assignedEngineerId || '';
      const engName = task.assignedEngineerName?.split('|')[0] || '';
      await store.addNotification({
        title: 'Công việc đã được nghiệm thu',
        message: `${adminName} đã nghiệm thu hoàn thành công việc "${task.name}"${task.projectName ? ` (${task.projectName})` : ''}.`,
        link: `/my-tasks?taskId=${encodeURIComponent(task.id)}&highlight=${encodeURIComponent(task.name || '')}`,
        type: `task_approved:::${engId}:::${engName}`,
        icon: 'verified',
        senderId: adminId,
        senderName: adminName
      });
    }
  };

  const handleRejectTask = async (task: Task, reason: string, fileAttachment?: { url: string; type: 'image' | 'file'; name: string }) => {
    if (!canUserApproveTask(authStore.user, task, engineers)) {
      triggerToast('Chỉ người giao việc hoặc người có cấp bậc cao nhất mới có quyền từ chối nghiệm thu!', 'warning');
      return;
    }

    const reviewerName = authStore.user?.name || authStore.user?.username || 'Quản lý';
    const reviewerId = authStore.user?.id || '';
    const nowIso = new Date().toISOString();
    const updatedNotes = appendTaskDiscussion(task.notes || '', {
      type: 'system',
      content: `Từ chối nghiệm thu. Yêu cầu bổ sung: ${reason || `Vui lòng kiểm tra và thực hiện bổ sung${fileAttachment ? ` (đã đính kèm: ${fileAttachment.name})` : ''}.`}`,
      senderId: reviewerId,
      senderName: reviewerName,
      senderRole: 'Người giao việc',
      fileUrl: fileAttachment?.url,
      fileType: fileAttachment?.type,
      fileName: fileAttachment?.name,
      createdAt: nowIso
    });

    try {
      await approveTask(task.id, {
        reject: true,
        status: 'Đang làm',
        progress: calculateTaskProgressFromStatuses(resolveEffectivePurchaseStatus(task), 'Đang thi công'),
        constrStatus: 'Đang thi công',
        isDone: false,
        reviewerId: undefined,
        reviewerName: undefined,
        updatedBy: reviewerName,
        updatedAt: nowIso,
        notes: updatedNotes
      });
      triggerToast(`Đã từ chối nghiệm thu: "${task.name}". Công việc được chuyển lại để thực hiện.`, 'info');
    } catch (err: any) {
      triggerToast(err?.message || 'Không thể từ chối nghiệm thu công việc!', 'warning');
      return;
    }

    const store = useRealtimeStore.getState();
    store.logActivity(`${reviewerName} đã TỪ CHỐI NGHIỆM THU công việc: "${task.name}"`, task.projectCode || task.projectName);

    if (store.addNotification && (task.assignedEngineerId || task.assignedEngineerName)) {
      const engineerId = task.assignedEngineerId || '';
      const engineerName = task.assignedEngineerName?.split('|')[0] || '';
      await store.addNotification({
        title: 'Công việc bị từ chối nghiệm thu',
        message: `${reviewerName} đã từ chối nghiệm thu công việc "${task.name}". Vui lòng kiểm tra và thực hiện bổ sung.`,
        link: `/my-tasks?taskId=${encodeURIComponent(task.id)}&highlight=${encodeURIComponent(task.name || '')}`,
        type: `task_rejected:::${engineerId}:::${engineerName}`,
        icon: 'assignment_late',
        senderId: reviewerId,
        senderName: reviewerName
      });
    }
  };

  const handleSendQuestion = async (task: Task, questionText: string, fileAttachment?: { url: string; type: 'image' | 'file'; name: string }) => {
    const userName = authStore.user?.name || authStore.user?.username || 'Nhân sự';
    const userId = authStore.user?.id || '';
    const isCurrentlyDoing = task.status === 'Đang làm';
    const isDoneOrCompleted = task.status === 'Hoàn thành' || task.status === 'Chờ nghiệm thu' || task.isDone;
    // Nếu công việc đã Hoàn thành hoặc Chờ nghiệm thu thì GIỮ NGUYÊN trạng thái, chỉ ghi nhận trao đổi
    const nextStatus = isDoneOrCompleted ? task.status : (isCurrentlyDoing ? 'Đang làm' : 'Có thắc mắc');

    const updatedNotes = appendTaskDiscussion(task.notes || '', {
      senderId: userId,
      senderName: userName,
      senderRole: 'Người nhận việc',
      type: isDoneOrCompleted || isCurrentlyDoing ? 'note' : 'question',
      content: questionText,
      fileUrl: fileAttachment?.url,
      fileType: fileAttachment?.type,
      fileName: fileAttachment?.name
    });

    handleUpdateTaskSync(task.id, {
      status: nextStatus,
      notes: updatedNotes
    });

    triggerToast('Đã gửi thắc mắc đến người giao việc và các nhân sự đảm nhiệm!', 'success');
    const store = useRealtimeStore.getState();
    store.logActivity(`Nhân sự ${userName} đã GỬI THẮC MẮC về hạng mục: "${task.name}"`, task.projectCode || task.projectName);

    if (store.addNotification) {
      const parts = String(task.assignedEngineerName || '').split('|');
      const assignedIds = (parts.length > 1 ? parts[1] : (task.assignedEngineerId || '')).split(',').map(s => s.trim()).filter(Boolean);
      const assignedNames = (parts[0] || (task.assignedEngineerName || '')).split(',').map(s => s.trim()).filter(Boolean);

      const targetIdList = Array.from(new Set([task.assignerId || 'admin', ...assignedIds, ...(task.followerIds || [])])).filter(Boolean);
      const targetNameList = Array.from(new Set([task.assignerName || 'Quản lý', ...assignedNames, ...(task.followerNames || [])])).filter(Boolean);

      await store.addNotification({
        title: 'Thắc mắc công việc mới',
        message: `${userName} có thắc mắc về công việc "${task.name}"${task.projectName ? ` (${task.projectName})` : ''}: "${questionText || (fileAttachment ? (fileAttachment.type === 'image' ? 'Đã gửi 1 hình ảnh' : `Đã đính kèm tệp: ${fileAttachment.name}`) : '')}".`,
        link: `/projects/${encodeURIComponent(task.projectCode)}/tasks?taskId=${encodeURIComponent(task.id)}&highlight=${encodeURIComponent(task.name || '')}&discuss=true`,
        type: `task_question:::${targetIdList.join(',')}:::${targetNameList.join(',')}`,
        icon: 'help_center',
        senderId: userId,
        senderName: userName
      });
    }
  };

  const handleSendReply = async (task: Task, replyText: string, fileAttachment?: { url: string; type: 'image' | 'file'; name: string }) => {
    const userName = authStore.user?.name || authStore.user?.username || 'Người dùng';
    const userId = authStore.user?.id || '';
    const senderRole = getTaskDiscussionSenderRole(authStore.user, task, engineers);
    const updatedNotes = appendTaskDiscussion(task.notes || '', {
      senderId: userId,
      senderName: userName,
      senderRole: senderRole,
      type: 'reply',
      content: replyText,
      fileUrl: fileAttachment?.url,
      fileType: fileAttachment?.type,
      fileName: fileAttachment?.name
    });

    const isDoneOrCompleted = task.status === 'Hoàn thành' || task.status === 'Chờ nghiệm thu' || task.isDone;
    const nextStatus = isDoneOrCompleted
      ? task.status
      : (task.status === 'Đang làm'
        ? task.status
        : (task.status === 'Có thắc mắc' ? 'Chờ nhận việc' : task.status));

    handleUpdateTaskSync(task.id, {
      status: nextStatus,
      notes: updatedNotes
    });

    triggerToast('Đã gửi phản hồi hướng dẫn!', 'success');
    const store = useRealtimeStore.getState();
    store.logActivity(`Người giao việc ${userName} đã PHẢN HỒI THẮC MẮC về hạng mục: "${task.name}"`, task.projectCode || task.projectName);

    if (store.addNotification && (task.assignedEngineerId || task.assignedEngineerName)) {
      const parts = String(task.assignedEngineerName || '').split('|');
      const engIds = (parts.length > 1 ? parts[1] : (task.assignedEngineerId || '')).split(',').map(s => s.trim()).filter(Boolean);
      const engNames = (parts[0] || (task.assignedEngineerName || '')).split(',').map(s => s.trim()).filter(Boolean);

      const targetIdList = Array.from(new Set([task.assignerId || 'admin', ...engIds, ...(task.followerIds || [])])).filter(Boolean);
      const targetNameList = Array.from(new Set([task.assignerName || 'Quản lý', ...engNames, ...(task.followerNames || [])])).filter(Boolean);

      await store.addNotification({
        title: 'Phản hồi hướng dẫn công việc',
        message: `${userName} đã phản hồi thắc mắc về công việc "${task.name}"${task.projectName ? ` (${task.projectName})` : ''}: "${replyText}".`,
        link: `/my-tasks?taskId=${encodeURIComponent(task.id)}&highlight=${encodeURIComponent(task.name || '')}`,
        type: `task_reply:::${targetIdList.join(',')}:::${targetNameList.join(',')}`,
        icon: 'chat',
        senderId: userId,
        senderName: userName
      });
    }
  };

  // Cập nhật trạng thái công việc và đồng bộ tên, STT, ĐVT, khối lượng sang Vật tư & Mua hàng
  const handleUpdateTaskSync = (id: string, updates: Partial<Task>) => {
    const existingTask = tasks.find(t => t.id === id);
    const oldStt = existingTask?.stt || '';
    const oldName = existingTask?.name || '';
    const projCode = existingTask?.projectCode || '';

    updateTask(id, updates);

    // Đồng bộ nếu có thay đổi STT, Tên công việc/đầu mục, Đơn vị tính hoặc Khối lượng
    if (updates.name !== undefined || updates.stt !== undefined || updates.unit !== undefined || updates.volume !== undefined) {
      if (existingTask) {
        const norm = (s?: string) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
        const normStt = (s?: string) => norm(s).replace(/\.+$/, '');
        const matchingMats = materialPlans.filter(m =>
          m.id === id || (
            m.projectCode === projCode &&
            (
              (normStt(m.stt) === normStt(oldStt) && norm(m.jobContent) === norm(oldName)) ||
              (!normStt(oldStt) && norm(m.jobContent) === norm(oldName))
            )
          )
        );
        matchingMats.forEach((matchingMat) => {
          updateMaterialPlan(matchingMat.id, {
            ...(updates.name !== undefined ? { jobContent: updates.name } : {}),
            ...(updates.stt !== undefined ? { stt: updates.stt } : {}),
            ...(updates.unit !== undefined ? { unit: updates.unit } : {}),
            ...(updates.volume !== undefined ? { contractVolume: Number(updates.volume) } : {}),
          });
        });

        const matchedMatIds = new Set(matchingMats.map(m => m.id));
        const matchingPurs = purchasingPlans.filter(p =>
          p.id === id ||
          (p.materialPlanId && matchedMatIds.has(p.materialPlanId)) || (
            p.projectCode === projCode &&
            normStt(p.stt) === normStt(oldStt) &&
            norm(p.content) === norm(oldName)
          )
        );
        matchingPurs.forEach((matchingPur) => {
          updatePurchasingPlan(matchingPur.id, {
            ...(updates.name !== undefined ? { content: updates.name } : {}),
            ...(updates.stt !== undefined ? { stt: updates.stt } : {}),
            ...(updates.unit !== undefined ? { unit: updates.unit } : {}),
            ...(updates.volume !== undefined ? { volumeContract: Number(updates.volume) } : {}),
          });
        });
      }
    }
  };

const hasSyncedRef = useRef(false);
  useEffect(() => {
    if (hasSyncedRef.current) return;
    if (tasks.length === 0 || (materialPlans.length === 0 && purchasingPlans.length === 0)) return;
    hasSyncedRef.current = true;

    const norm = (s?: string) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
    let syncCount = 0;

    tasks.forEach(task => {
      if (task.isSectionHeader) return;
      const hasPurchase = task.purchaseStatus && task.purchaseStatus !== 'Chưa đặt hàng';
      const hasConstr = task.constrStatus && task.constrStatus !== 'Chưa thi công';
      // if (!hasPurchase && !hasConstr) return; // Removed to allow sync of issues

      // Sync to MaterialPlan
      const matchingMaterial = materialPlans.find(m =>
        m.projectCode === task.projectCode &&
        norm(m.stt) === norm(task.stt) &&
        norm(m.jobContent) === norm(task.name)
      );
      if (matchingMaterial) {
        const matUpdates: Record<string, any> = {};
        if (hasPurchase && norm(matchingMaterial.orderedStatus) !== norm(task.purchaseStatus)) {
          matUpdates.orderedStatus = task.purchaseStatus;
        }
        if (hasConstr && norm(matchingMaterial.progressStatus) !== norm(task.constrStatus)) {
          matUpdates.progressStatus = task.constrStatus;
        }
        if (norm(cleanIssue(matchingMaterial.issueContent)) !== norm(cleanIssue(task.issue))) {
          const docPart = String(matchingMaterial.issueContent || '').split('[DOC-DATA]');
          matUpdates.issueContent = (task.issue || '') + (docPart.length > 1 ? ' [DOC-DATA]' + docPart[1] : '');
        }
        if (norm(matchingMaterial.issueStatus) !== norm(task.issueStatus)) {
          matUpdates.issueStatus = task.issueStatus || '';
        }
        const techNoteOnly = String(matchingMaterial.notes || '').split('[DOC-NOTE]')[0];
        if (norm(techNoteOnly) !== norm(task.notes)) {
          const docPart = String(matchingMaterial.notes || '').split('[DOC-NOTE]');
          matUpdates.notes = (task.notes || '') + (docPart.length > 1 ? ' [DOC-NOTE]' + docPart[1] : '');
        }
        if (Object.keys(matUpdates).length > 0) {
          updateMaterialPlan(matchingMaterial.id, matUpdates, true);
          syncCount++;
        }
      }

      // Sync to Purchasing
      if (hasPurchase) {
        const matchingPurchasing = purchasingPlans.find(p =>
          p.projectCode === task.projectCode &&
          norm(p.stt) === norm(task.stt) &&
          norm(p.content) === norm(task.name)
        );
        if (matchingPurchasing && norm(matchingPurchasing.orderStatus) !== norm(task.purchaseStatus)) {
          updatePurchasingPlan(matchingPurchasing.id, { orderStatus: task.purchaseStatus });
          syncCount++;
        }
      }
    });

    if (syncCount > 0) {
      console.log(`[TaskSync] Auto-synced ${syncCount} status(es) from Tasks to MaterialPlan/Purchasing`);
    }
  }, [tasks, materialPlans, purchasingPlans]);

  const [selectedProjectCode, setSelectedProjectCode] = useState<string>('all');
  const [selectedTaskId, setSelectedTaskId] = useState<string>('all');
  const [searchTerm, setSearchTerm] = useState(searchParams.get('search') || '');
  const deferredSearchTerm = React.useDeferredValue(searchTerm);
  const [loading, setLoading] = useState(false);
  const isSubmittingRef = useRef(false);

  // Column Filters
  const [filterSection, setFilterSection] = useState<string>('all');
  const [showFilterPopover, setShowFilterPopover] = useState(false);
  const [filterUnit, setFilterUnit] = useState<string>('all');
  const [filterDateFrom, setFilterDateFrom] = useState<string>('');
  const [filterDateTo, setFilterDateTo] = useState<string>('');
  
  // Detailed Attribute Filters
  const [filterPurchase, setFilterPurchase] = useState<string>('all');
  const [filterConstr, setFilterConstr] = useState<string>('all');
  const [assignFilter, setAssignFilter] = useState<'all'|'mine'|'delegated'>('all');

  // Collapsed sections state: Set of sectionName strings that are collapsed
  // Quản lý kéo thay đổi độ rộng cột bảng công việc
  const defaultTaskColWidths = React.useMemo(() => ({
    col_stt: 44,
    col_content: 280,
    col_qty: 45,
    col_unit: 54,
    col_percent: 48,
    col_order_status: 112,
    col_progress: 112,
    col_assign: 145,
    col_start_date: 152,
    col_deadline: 120,
    col_finish_date: 100,
    col_note: 85,
    col_updated_by: 120,
  }), []);

  const { widths: colWidths, startResize: startTaskColResize, resetWidths: resetTaskColWidths } = useTableColumnResize({
    tableId: 'table_tasks_list_v2',
    defaultWidths: defaultTaskColWidths,
  });

  const [collapsedSections, setCollapsedSections] = useState<Set<string>>(new Set());
  const [sliderTask, setSliderTask] = useState<Task | null>(null);
  const [sliderProgressVal, setSliderProgressVal] = useState<number>(0);
  const tablePaginationMode = useUIStore(s => s.tablePaginationMode);
  const tablePageSize = useUIStore(s => s.tablePageSize);
  const appViewMode = useUIStore(s => s.appViewMode);

  const [taskPage, setTaskPage] = useState(1);
  const [visibleLimit, setVisibleLimit] = useState(tablePageSize || 25);

  useEffect(() => {
    setVisibleLimit(tablePageSize || 25);
  }, [tablePageSize]);

  useEffect(() => {
    setTaskPage(1);
    setVisibleLimit(tablePageSize || 25);
  }, [projectId, selectedProjectCode, filterPurchase, filterConstr, assignFilter, searchTerm]);

  const toggleSection = (sectionKey: string) => {
    setCollapsedSections(prev => {
      const next = new Set(prev);
      if (next.has(sectionKey)) {
        next.delete(sectionKey);
      } else {
        next.add(sectionKey);
      }
      return next;
    });
  };

  // File import/export state
  const [currentImportFormat, setCurrentImportFormat] = useState<ImportFileFormat>('xlsx');
  const [deleteConfirm, setDeleteConfirm] = useState<{isOpen: boolean; task: any | null}>({isOpen: false, task: null});

  const [toastState, setToastState] = useState({ show: false, message: '', type: 'success' as 'success' | 'info' | 'warning' });
  const triggerToast = (message: string, type: 'success' | 'info' | 'warning' = 'success') => {
    setToastState({ show: true, message, type });
    setTimeout(() => setToastState({ show: false, message: '', type: 'success' }), 3000);
  };

  const [isNewTaskModalOpen, setIsNewTaskModalOpen] = useState(false);


  // Edit Task Modal state
  const [isEditTaskModalOpen, setIsEditTaskModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [assigningTask, setAssigningTask] = useState<Task | null>(null);
  const [assignEngineerSearch, setAssignEngineerSearch] = useState<string>('');
  const [assigningUserIds, setAssigningUserIds] = useState<string[]>([]);
  const [assigningFollowerIds, setAssigningFollowerIds] = useState<string[]>([]);
  const [assignDueDate, setAssignDueDate] = useState('');
  const [assignNote, setAssignNote] = useState('');
  const [assignSelectedFile, setAssignSelectedFile] = useState<{ url: string; type: 'image' | 'file'; name: string } | null>(null);
  const [assignShowAttachMenu, setAssignShowAttachMenu] = useState(false);
  const assignFileInputRef = useRef<HTMLInputElement>(null);
  const assignCameraInputRef = useRef<HTMLInputElement>(null);
  const assignImageInputRef = useRef<HTMLInputElement>(null);

  const [bulkAssignSection, setBulkAssignSection] = useState<{ sectionKey: string; sectionName: string; projectCode: string } | null>(null);
  const [isAssignUploading, setIsAssignUploading] = useState(false);

  const openAssignModal = (t: Task) => {
    setAssigningTask(t);
    setAssignNote('');
    const bounds = getTaskTimeBounds(t);
    setAssignDueDate(t.dueDate ? String(t.dueDate).split('T')[0] : (bounds.dueDate || ''));
    
    // Parse ID người đảm nhiệm từ assignedEngineerName hoặc notes tag [ASSIGNED_USERS:...]
    let ids: string[] = [];
    if (t.assignedEngineerName && t.assignedEngineerName.includes('|')) {
      const parts = t.assignedEngineerName.split('|');
      ids = (parts[1] || '').split(',').map(s => s.trim()).filter(Boolean);
    } else if (t.notes && t.notes.includes('[ASSIGNED_USERS:')) {
      const match = t.notes.match(/\[ASSIGNED_USERS:([^\]]+)\]/i);
      if (match) {
        const parts = match[1].split(':::');
        ids = (parts[0] || '').split(',').map(s => s.trim()).filter(Boolean);
      }
    }
    if (ids.length === 0 && t.assignedEngineerId) {
      ids = String(t.assignedEngineerId).split(',').map(s => s.trim()).filter(Boolean);
    }
    setAssigningUserIds(ids);

    // Parse người theo dõi
    let followers: string[] = t.followerIds || [];
    if (followers.length === 0 && t.notes && t.notes.includes('[FOLLOWERS:')) {
      const match = t.notes.match(/\[FOLLOWERS:([^\]]+)\]/i);
      if (match) {
        const parts = match[1].split(':::');
        followers = (parts[0] || '').split(',').map(s => s.trim()).filter(Boolean);
      }
    }
    setAssigningFollowerIds(followers);
  };

  const handleAssignFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsAssignUploading(true);
    try {
      const result = await uploadAttachment(file, 'task_assignments');
      setAssignSelectedFile(result);
    } catch (err) {
      console.error('Lỗi tải file:', err);
      triggerToast('Không thể tải file lên. Vui lòng thử lại.', 'warning');
    } finally {
      setIsAssignUploading(false);
      e.target.value = '';
    }
  };

  const handleAssignPaste = async (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (let i = 0; i < items.length; i++) {
      if (items[i].type.indexOf('image') !== -1) {
        const blob = items[i].getAsFile();
        if (blob) {
          setIsAssignUploading(true);
          try {
            const result = await uploadAttachment(blob, 'task_assignments');
            setAssignSelectedFile(result);
          } catch (err) {
            console.error('Lỗi tải ảnh:', err);
          } finally {
            setIsAssignUploading(false);
          }
          break;
        }
      }
    }
  };

  const [editingCell, setEditingCell] = useState<{ id: string; field: keyof Task } | null>(null);
  const [tempValue, setTempValue] = useState<any>('');

  const startEditing = (id: string, field: keyof Task, value: any) => {
    setEditingCell({ id, field });
    if (field === 'progress') {
      const n = Number(value || 0);
      setTempValue(n <= 1 ? Math.round(n * 100) : n);
    } else {
      setTempValue(value === undefined || value === null ? '' : value);
    }
  };

  const saveEditing = (task: Task) => {
    if (!editingCell) return;
    const { id, field } = editingCell;

    // Nếu người dùng chỉ click vào ô rồi click ra ngoài (onBlur) mà KHÔNG thay đổi giá trị gì, bỏ qua không cập nhật
    if (field === 'notes') {
      const cleanCurrent = cleanNotes(task.notes);
      const cleanNew = typeof tempValue === 'string' ? tempValue.trim() : String(tempValue || '').trim();
      if (cleanCurrent === cleanNew) {
        setEditingCell(null);
        return;
      }
    } else {
      const originalValue = (task as any)[field];
      if (field === 'volume' && Number(tempValue || 0) === Number(originalValue || 0)) {
        setEditingCell(null);
        return;
      }
      if (field === 'progress' && Math.round(Number(tempValue || 0)) === Math.round(Number(originalValue || 0) * 100)) {
        setEditingCell(null);
        return;
      }
      if (String(tempValue ?? '').trim() === String(originalValue ?? '').trim()) {
        setEditingCell(null);
        return;
      }
    }

    let finalValue = tempValue;
    if (field === 'notes') {
      // Giữ nguyên các tag kỹ thuật ẩn (như [tech-status:...], [THREAD:...], [ASSIGNER:...]) và chỉ thay đổi phần text người dùng nhập
      const originalNotes = String(task.notes || '');
      const threadMatch = originalNotes.match(/\[THREAD:[\s\S]*?\]\]/i);
      const techStatusMatch = originalNotes.match(/\[tech-status:[^\]]+\]/i);
      const assignerMatch = originalNotes.match(/\[ASSIGNER:[^\]]+\]/i);
      const followersMatch = originalNotes.match(/\[FOLLOWERS:[^\]]+\]/i);
      const startDateMatch = originalNotes.match(/\[START_DATE:[^\]]+\]/i);
      const dueDateMatch = originalNotes.match(/\[DUE_DATE:[^\]]+\]/i);
      const existingTags = originalNotes.match(/(\[order:[\d.]+\]|\[section\]|\[contractor\]|\[owner\])/gi) || [];

      const parts: string[] = [];
      if (techStatusMatch) parts.push(techStatusMatch[0]);
      if (existingTags.length > 0) parts.push(...existingTags);
      if (typeof tempValue === 'string' && tempValue.trim()) parts.push(tempValue.trim());
      if (threadMatch) parts.push(threadMatch[0]);
      if (assignerMatch) parts.push(assignerMatch[0]);
      if (followersMatch) parts.push(followersMatch[0]);
      if (startDateMatch) parts.push(startDateMatch[0]);
      if (dueDateMatch) parts.push(dueDateMatch[0]);

      finalValue = parts.join(' ').trim();
    } else if (field === 'volume') {
      finalValue = Number(tempValue || 0);
    } else if (field === 'progress') {
      finalValue = Number(tempValue || 0) / 100;
    }
    const nextProgress = field === 'progress' ? finalValue : task.progress;
    
    let targetId = id;
    if (id.startsWith('synth_')) {
      const realTask = tasks.find(t => 
        t.projectCode === task.projectCode && 
        String(t.stt || '').trim() === String(task.stt || '').trim()
      );
      if (realTask) {
        targetId = realTask.id;
      }
    }

    handleUpdateTaskSync(targetId, { 
      [field]: finalValue,
      ...(field === 'progress' ? {
        isDone: nextProgress >= 1,
        status: taskStatusFromProgress(task.isSectionHeader ? 0 : nextProgress, task.status),
      } : {})
    });
    setEditingCell(null);
  };
  const [editStt, setEditStt] = useState('');
  const [editName, setEditName] = useState('');
  const [editSectionName, setEditSectionName] = useState('');
  const [editCustomSection, setEditCustomSection] = useState('');
  const [editVolume, setEditVolume] = useState<number>(1);
  const [editUnit, setEditUnit] = useState('');
  const [editPurchaseStatus, setEditPurchaseStatus] = useState('Chưa đặt hàng');
  const [editConstrStatus, setEditConstrStatus] = useState('Chưa thi công');
  const [editIssue, setEditIssue] = useState('');
  const [editIssueStatus, setEditIssueStatus] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editProgressCustom, setEditProgressCustom] = useState<number | ''>('');
  const [editEngineerId, setEditEngineerId] = useState('');
  const [editEngineerIds, setEditEngineerIds] = useState<string[]>([]);
  const [editDueDate, setEditDueDate] = useState('');
  const [editParentId, setEditParentId] = useState<string>('');

  const fileInputRef = useRef<HTMLInputElement>(null);

  // New task form state
  const [stt, setStt] = useState('');
  const [name, setName] = useState('');
  const [projectCode, setProjectCode] = useState(projects[0]?.code || 'DAKRLAP');
  const [sectionSelect, setSectionSelect] = useState<string>('default');
  const [customSectionInput, setCustomSectionInput] = useState('');
  const [volume, setVolume] = useState<number>(1);
  const [unit, setUnit] = useState('');
  const [techSpecStatus, setTechSpecStatus] = useState('Chưa xác định');
  const [purchaseStatus, setPurchaseStatus] = useState('Chưa đặt hàng');
  const [constrStatus, setConstrStatus] = useState('Chưa thi công');
  const [engineerId, setEngineerId] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [isSectionHeader, setIsSectionHeader] = useState(false);
  const [ocrIssueDraft, setOcrIssueDraft] = useState('');
  const [parentIdSelect, setParentIdSelect] = useState<string>('default');

  useEffect(() => {
    if (!selectedProjectFromUrl) return;
    setSelectedProjectCode(selectedProjectFromUrl);
    setProjectCode(selectedProjectFromUrl);
  }, [selectedProjectFromUrl]);

  // Khi đang ở /projects/:projectId/tasks, mã dự án trên URL luôn là nguồn lọc chính.
  // Không để giá trị mặc định của form tạo công việc làm lẫn công việc dự án khác.
  // Mã dự án dùng để lọc phải lấy từ URL hoặc dropdown. Không dùng `projectCode`
  // của form tạo công việc vì nó có giá trị mặc định và làm bộ lọc bị khóa sai dự án.
  const effectiveProjectCode = selectedProjectFromUrl || selectedProjectCode;

  const materialPlanLookup = React.useMemo(() => {
    const normTxt = (s?: string) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
    const normStt = (s?: string) => String(s || '').trim().toLowerCase().replace(/\.+$/, '').replace(/\s+/g, '');
    const byExact = new Map<string, any>();
    const byNameCounts = new Map<string, any[]>();
    (materialPlans || []).forEach((mp: any) => {
      const pCode = String(mp.projectCode || '').trim().toLowerCase();
      const mpName = normTxt(mp.jobContent || mp.name);
      const mpStt = normStt(mp.stt);
      if (!pCode || !mpName) return;
      if (mpStt) {
        const exactKey = `${pCode}:::${mpStt}:::${mpName}`;
        if (!byExact.has(exactKey)) byExact.set(exactKey, mp);
      }
      const nameKey = `${pCode}:::${mpName}`;
      const arr = byNameCounts.get(nameKey) || [];
      arr.push(mp);
      byNameCounts.set(nameKey, arr);
    });
    return { byExact, byNameCounts };
  }, [materialPlans]);

  const findLinkedMaterialPlan = React.useCallback(
    (task: Task) => {
      const normTxt = (s?: string) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
      const normStt = (s?: string) => String(s || '').trim().toLowerCase().replace(/\.+$/, '').replace(/\s+/g, '');
      const pCode = String(task.projectCode || '').trim().toLowerCase();
      const tName = normTxt(task.name);
      if (!pCode || !tName) return undefined;
      const tStt = normStt(task.stt);
      if (tStt) {
        const exact = materialPlanLookup.byExact.get(`${pCode}:::${tStt}:::${tName}`);
        if (exact) return exact;
      }
      const matches = materialPlanLookup.byNameCounts.get(`${pCode}:::${tName}`) || [];
      if (matches.length === 1) return matches[0];
      return undefined;
    },
    [materialPlanLookup]
  );

  const resolveEffectivePurchaseStatus = React.useCallback(
    (task: Task): string => {
      const raw = String(task.purchaseStatus || '').trim();
      const mp = findLinkedMaterialPlan(task);
      const mpStatus = String(mp?.orderedStatus || '').trim();
      if (mpStatus && mpStatus !== 'Chưa đặt hàng' && (!raw || raw === 'Chưa đặt hàng' || (mpStatus === 'Đã có hàng' && raw !== 'Đã có hàng'))) {
        return mpStatus;
      }
      return raw || 'Chưa đặt hàng';
    },
    [findLinkedMaterialPlan]
  );

  const resolveEffectiveTechSpecStatus = React.useCallback(
    (task: Task): string => {
      const raw = String(task.techSpecStatus || '').trim();
      if (raw) return raw;
      const mp = findLinkedMaterialPlan(task);
      const mpTech = String(mp?.techSpecStatus || '').trim();
      if (mpTech) return mpTech;
      const m = String(mp?.notes || '').match(/\[tech-status:([^\]]+)\]/i);
      return m?.[1]?.trim() || '';
    },
    [findLinkedMaterialPlan]
  );

  // Tự động đồng bộ ngầm 1 lần đối với dữ liệu cũ bị lệch giữa material_plans và tasks
  const backfilledTaskIdsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!effectiveProjectCode || effectiveProjectCode === 'all' || materialPlans.length === 0 || tasks.length === 0) {
      return;
    }
    const normProj = effectiveProjectCode.trim().toLowerCase();
    const candidates = tasks.filter(
      (t) =>
        !t.isSectionHeader &&
        String(t.projectCode || '').trim().toLowerCase() === normProj &&
        !backfilledTaskIdsRef.current.has(t.id)
    );
    if (candidates.length === 0) return;

    candidates.forEach((t) => {
      const mp = findLinkedMaterialPlan(t);
      if (!mp) return;
      const rawPurchase = String(t.purchaseStatus || '').trim();
      const mpOrder = String(mp.orderedStatus || '').trim();
      const needPurchaseSync =
        Boolean(mpOrder && mpOrder !== 'Chưa đặt hàng') &&
        (!rawPurchase || rawPurchase === 'Chưa đặt hàng' || (mpOrder === 'Đã có hàng' && rawPurchase !== 'Đã có hàng'));

      const effTech = resolveEffectiveTechSpecStatus(t);
      const needTechSync = !String(t.techSpecStatus || '').trim() && Boolean(effTech);

      if (!needPurchaseSync && !needTechSync) return;

      backfilledTaskIdsRef.current.add(t.id);
      const nextPurchaseStatus = needPurchaseSync ? mpOrder : (rawPurchase || 'Chưa đặt hàng');
      const nextConstrStatus = t.constrStatus || 'Chưa thi công';
      const nextProgress = calculateAutoProgressRatio(nextPurchaseStatus, nextConstrStatus);
      let nextStatus = t.status;
      if (nextProgress >= 1) {
        nextStatus = 'Hoàn thành';
      } else if (t.status === 'Chờ nhận việc' || t.status === 'Có thắc mắc') {
        nextStatus = t.status;
      } else if (t.status === 'Đang làm' || (nextConstrStatus && nextConstrStatus !== 'Chưa thi công')) {
        nextStatus = 'Đang làm';
      } else {
        nextStatus = t.assignedEngineerId ? 'Chờ nhận việc' : 'Chưa làm';
      }

      void updateTask(t.id, {
        purchaseStatus: nextPurchaseStatus,
        ...(needTechSync ? { techSpecStatus: effTech } : {}),
        progress: nextProgress,
        isDone: nextProgress >= 1,
        status: nextStatus,
      });
    });
  }, [effectiveProjectCode, tasks, materialPlans, findLinkedMaterialPlan, resolveEffectiveTechSpecStatus, updateTask]);
  const activeTasksForProj = tasks.filter((t) => 
    effectiveProjectCode === 'all' || 
    t.projectCode?.toLowerCase() === effectiveProjectCode.toLowerCase()
  );
  
  const rawSectionsList = tasks
    .filter((t) => effectiveProjectCode === 'all' || t.projectCode === effectiveProjectCode)
    .map((t) => (t.isSectionHeader || !t.stt?.includes('.')) ? (t.sectionName || t.name) : t.sectionName)
    .filter((secName): secName is string => !!secName && secName.trim().length > 0);

  const uniqueSectionsForProj = Array.from(new Set(rawSectionsList));
  const currentProject = projects.find((project) =>
    project.code === effectiveProjectCode || project.id === effectiveProjectCode
  );
  
  // Danh sách nhân viên / kỹ sư thuộc dự án hiện tại (chỉ cho phép giao việc cho thành viên dự án)
  const projectEngineers = React.useMemo(() => {
    return getEngineersForProject(effectiveProjectCode, engineers, projects);
  }, [effectiveProjectCode, engineers, projects]);

  // Danh sách nhân viên / kỹ sư cho task đang mở modal giao việc
  const assigningTaskEngineers = React.useMemo(() => {
    const taskProjCode = assigningTask?.projectCode || assigningTask?.projectName || effectiveProjectCode;
    const list = getEngineersForProject(taskProjCode, engineers, projects)
      .slice()
      .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'vi'));
    const q = assignEngineerSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (eng) =>
        String(eng.name || '').toLowerCase().includes(q) ||
        String(eng.title || '').toLowerCase().includes(q)
    );
  }, [assigningTask, effectiveProjectCode, engineers, projects, assignEngineerSearch]);

  // Danh sách nhân viên / kỹ sư cho task đang mở modal chỉnh sửa
  const editingTaskEngineers = React.useMemo(() => {
    const taskProjCode = editingTask?.projectCode || editingTask?.projectName || effectiveProjectCode;
    return getEngineersForProject(taskProjCode, engineers, projects);
  }, [editingTask, effectiveProjectCode, engineers, projects]);

  const activeSectionName = sectionSelect === '__CUSTOM__'
    ? customSectionInput
    : sectionSelect !== 'default'
    ? sectionSelect
    : uniqueSectionsForProj[0] || '';

  const getNextRomanSectionPrefix = () => {
    const maxRomanNumber = uniqueSectionsForProj.reduce((max, sectionName) => {
      const romanNumber = extractLeadingRomanNumber(sectionName);
      return romanNumber ? Math.max(max, romanNumber) : max;
    }, 0);

    return `${toRoman(maxRomanNumber + 1)}. `;
  };

  const globalUniqueSections = Array.from(
    new Set(
      activeTasksForProj
        .map((t) => t.sectionName)
        .filter((secName): secName is string => !!secName && secName.trim().length > 0)
    )
  );

  // (Auto STT calculation removed per user request to force manual input)

  const handleAddSubtask = (parentTask: Task) => {
    if (selectedProjectCode !== 'all' && selectedProjectCode !== parentTask.projectCode) {
      setProjectCode(parentTask.projectCode);
    }
    const isSecHeader = parentTask.isSectionHeader || !parentTask.stt?.includes('.');
    const parentSttPrefix = parentTask.stt ? parentTask.stt.trim() : '';
    const targetSecName = parentTask.sectionName || (isSecHeader ? parentTask.name : 'default');

    setIsSectionHeader(false);
    setSectionSelect(targetSecName);
    setParentIdSelect(isSecHeader ? 'default' : parentTask.id);
    setName('');
    
    const siblingTasks = isSecHeader
      ? activeTasksForProj.filter(t => !t.isSectionHeader && (t.parentId === parentTask.id || (targetSecName !== 'default' && t.sectionName === targetSecName) || (parentSttPrefix && String(t.stt || '').startsWith(`${parentSttPrefix}.`))))
      : activeTasksForProj.filter(t => t.parentId === parentTask.id);

    let nextStt = parentSttPrefix ? `${parentSttPrefix}.1` : '1';

    if (siblingTasks.length > 0) {
      let maxNum = 0;
      siblingTasks.forEach(st => {
        const s = String(st.stt || '').trim();
        // Nếu cùng prefix (ví dụ "5.") thì lấy số đuôi lớn nhất
        if (parentSttPrefix && s.startsWith(`${parentSttPrefix}.`)) {
          const subNum = parseInt(s.substring(parentSttPrefix.length + 1).split('.')[0], 10);
          if (!isNaN(subNum) && subNum > maxNum) maxNum = subNum;
        } else {
          const m = s.match(/^(.*?)(\d+)$/);
          if (m) {
            const num = parseInt(m[2], 10);
            if (num > maxNum) maxNum = num;
          }
        }
      });
      if (maxNum > 0) {
        nextStt = parentSttPrefix ? `${parentSttPrefix}.${maxNum + 1}` : String(maxNum + 1);
      } else if (parentSttPrefix) {
        nextStt = `${parentSttPrefix}.${siblingTasks.length + 1}`;
      }
    }
    setStt(nextStt);
    setTechSpecStatus('Chưa xác định');
    setPurchaseStatus('Chưa đặt hàng');
    setConstrStatus('Chưa thi công');
    setEngineerId('');
    
    setOcrIssueDraft('');
    setIsNewTaskModalOpen(true);
  };

  // Open Edit Task Modal
  const handleOpenEditModal = (t: Task) => {
    setEditingTask(t);
    setEditStt(t.stt || '');
    setEditName(t.name || '');
    setEditSectionName(t.sectionName || '');
    setEditCustomSection('');
    setEditVolume(t.volume || 0);
    setEditUnit(t.unit || '');
    setEditPurchaseStatus(resolveEffectivePurchaseStatus(t));
    setEditConstrStatus(t.constrStatus || 'Chưa thi công');
    setEditIssue(cleanIssue(t.issue) || '');
    setEditIssueStatus(t.issueStatus || '');
    setEditNotes(t.notes || '');
    setEditProgressCustom(t.progress !== undefined ? Math.round(Number(t.progress) * 100) : '');
    const parts = t.assignedEngineerName?.split('|') || [];
    const idsString = parts.length > 1 ? parts[1] : (t.assignedEngineerId || '');
    const currentAssignedIds = idsString ? idsString.split(',').map(s => s.trim()).filter(Boolean) : [];
    setEditEngineerIds(currentAssignedIds);
    setEditEngineerId(currentAssignedIds[0] || t.assignedEngineerId || '');
    const bounds = getTaskTimeBounds(t);
    setEditDueDate(t.dueDate ? String(t.dueDate).split('T')[0] : (bounds.dueDate || ''));

    let parentIdVal = t.parentId || '';
    if (parentIdVal) {
      const parentTaskObj = tasks.find(x => x.id === parentIdVal);
      if (!parentTaskObj || parentTaskObj.isSectionHeader) {
        parentIdVal = '';
      }
    }
    setEditParentId(parentIdVal);
    setIsEditTaskModalOpen(true);
  };

  // Submit Save Edited Task
  const handleSaveEditTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTask || !editName.trim()) return;

    const finalSection = editSectionName === '__CUSTOM__' ? editCustomSection : editSectionName;
    const selectedEngs = engineers.filter((e) => editEngineerIds.includes(e.id));
    const finalEngineerId = editEngineerIds.length > 0 ? editEngineerIds[0] : '';
    const finalEngineerName = selectedEngs.map(e => e.name).join(', ');
    const finalEngineerIdsStr = editEngineerIds.join(',');
    const finalAssignedPayload = finalEngineerName + (finalEngineerIdsStr ? '|' + finalEngineerIdsStr : '');
    const autoCalcRatio = calculateAutoProgressRatio(editPurchaseStatus, editConstrStatus);
    const customRatio = editProgressCustom !== '' ? Number(editProgressCustom) / 100 : autoCalcRatio;
    const nextProgress = editingTask.isSectionHeader 
      ? editingTask.progress 
      : (editProgressCustom !== '' ? customRatio : autoCalcRatio);

    // Nếu editingTask là tổng hợp giả lập (synth_sec_...), tìm task thật có cùng STT hoặc tạo mới
    let targetTaskId = editingTask.id;
    if (editingTask.id.startsWith('synth_')) {
      const realTask = tasks.find(t => 
        t.projectCode === editingTask.projectCode && 
        String(t.stt || '').trim() === String(editingTask.stt || '').trim()
      );
      if (realTask) {
        targetTaskId = realTask.id;
      } else {
        // Chưa có task thật trong DB -> Tạo mới task header thật
        addTask({
          projectCode: editingTask.projectCode,
          projectName: editingTask.projectName,
          code: '',
          stt: editStt,
          name: editName,
          isSectionHeader: true,
          sectionName: finalSection || editName,
          volume: 0,
          unit: '',
          progress: 0,
          status: 'Chưa làm',
          purchaseStatus: '',
          constrStatus: '',
          isDone: false,
          notes: '[section]',
        });
        triggerToast(`Đã lưu "${editName}" thành công!`, 'success');
        setIsEditTaskModalOpen(false);
        setEditingTask(null);
        return;
      }
    }

    const isNewlyAssigned = editEngineerIds.length > 0 && finalEngineerIdsStr !== (editingTask.assignedEngineerName?.split('|')[1] || editingTask.assignedEngineerId || '');
    if (!editingTask.isSectionHeader && editEngineerIds.length > 0) {
      const readiness = isTaskReadyForAssignment(
        {
          ...editingTask,
          purchaseStatus: resolveEffectivePurchaseStatus(editingTask),
          techSpecStatus: resolveEffectiveTechSpecStatus(editingTask) || editingTask.techSpecStatus,
        },
        materialPlans
      );
      if (!readiness.ready) {
        triggerToast(readiness.reason || 'Hạng mục chưa đủ điều kiện giao việc (cần "Đáp ứng" và "Đã có hàng")!', 'warning');
        return;
      }
    }
    let updatedStatus = taskStatusFromProgress(!editingTask.isSectionHeader ? nextProgress : 0, editingTask.status);
    if (!editingTask.isSectionHeader && isNewlyAssigned && nextProgress < 1) {
      updatedStatus = 'Chờ nhận việc';
    }

    handleUpdateTaskSync(targetTaskId, {
      stt: editStt,
      name: editName,
      sectionName: finalSection,
      volume: editVolume,
      unit: editUnit,
      purchaseStatus: editPurchaseStatus,
      constrStatus: editConstrStatus,
      progress: nextProgress,
      isDone: !editingTask.isSectionHeader && nextProgress >= 1,
      status: updatedStatus,
      issue: editIssue,
      issueStatus: editIssueStatus,
      notes: editNotes,
      assignedEngineerId: finalEngineerId,
      assignedEngineerName: finalAssignedPayload,
      dueDate: editDueDate ? editDueDate : undefined,
      assignerId: isNewlyAssigned
        ? (authStore.user?.id || editingTask.assignerId) 
        : editingTask.assignerId,
      assignerName: isNewlyAssigned
        ? (authStore.user?.name || authStore.user?.username || editingTask.assignerName) 
        : editingTask.assignerName,
      parentId: editParentId || undefined,
    });

    // Gửi thông báo realtime nếu có giao việc mới qua modal sửa
    if (editEngineerIds.length > 0 && isNewlyAssigned) {
      const store = useRealtimeStore.getState();
      const assignerName = authStore.user?.name || authStore.user?.username || 'Quản lý';
      const assignerId = authStore.user?.id || '';
      const targetName = finalEngineerName || 'nhân sự';
      store.logActivity(`Quản lý ${assignerName} đã GIAO CÔNG VIỆC: "${editName}" cho ${targetName}`, editingTask.projectName || editingTask.projectCode || 'Dự án');
      if (store.addNotification) {
        store.addNotification({
          title: `Giao việc: ${targetName}`,
          message: `${assignerName} đã giao công việc "${editName}" thuộc dự án ${editingTask.projectName || editingTask.projectCode} cho ${targetName}.`,
          type: `task_assigned:::${editEngineerId}:::${targetName}`,
          icon: 'assignment_ind',
          senderId: assignerId,
          senderName: assignerName
        });
      }
    }

    triggerToast(`Đã cập nhật \"${editName}\" thành công!`, 'success');
    setIsEditTaskModalOpen(false);
    setEditingTask(null);
  };


  const handleStartCustomSection = () => {
    setIsSectionHeader(true);
    setSectionSelect('default');
    setCustomSectionInput('');
    setName('');
    setStt('');
  };

  const openNewSectionModal = () => {
    const activeCode = selectedProjectCode !== 'all' ? selectedProjectCode : (projects[0]?.code || '');
    if (activeCode) {
      setProjectCode(activeCode);
    }
    setIsSectionHeader(true);
    setSectionSelect('default');
    setCustomSectionInput('');
    setName('');
    
    // Auto calculate next Section STT (e.g. 1, 2, 3...)
    const projTasks = tasks.filter(t => t.projectCode === activeCode);
    let maxSecNum = 0;
    projTasks.forEach(t => {
      const isSec = isTaskSectionHeaderItem(t) || !t.stt?.includes('.');
      const cleanStt = String(t.stt || '').trim();
      if (isSec && /^\d+$/.test(cleanStt)) {
        const n = parseInt(cleanStt, 10);
        if (n > maxSecNum) maxSecNum = n;
      }
    });
    const nextSecNum = maxSecNum > 0 ? maxSecNum + 1 : (projTasks.filter(t => isTaskSectionHeaderItem(t)).length + 1);
    setStt(String(nextSecNum));
    
    setOcrIssueDraft('');
    setIsNewTaskModalOpen(true);
  };

  const openNewTaskModal = () => {
    const activeCode = selectedProjectCode !== 'all' ? selectedProjectCode : (projects[0]?.code || '');
    if (activeCode) {
      setProjectCode(activeCode);
    }
    setIsSectionHeader(false);
    setName('');
    
    // Auto select target section if available
    const projSections = Array.from(new Set(
      tasks.filter(t => t.projectCode === activeCode && t.sectionName && t.sectionName.trim().length > 0)
        .map(t => t.sectionName as string)
    ));

    const targetSection = (filterSection !== 'all' && filterSection) 
      ? filterSection 
      : (projSections.length > 0 ? projSections[0] : 'default');
    
    setSectionSelect(targetSection);
    
    // Calculate intelligent next STT based on maximum existing suffix in section
    const siblingTasks = tasks.filter(t => t.projectCode === activeCode && !t.parentId && (targetSection === 'default' || t.sectionName === targetSection) && !t.isSectionHeader);
    let nextStt = '1';
    if (siblingTasks.length > 0) {
      let maxPrefix = '';
      let maxNum = 0;
      siblingTasks.forEach(st => {
        const m = (st.stt?.trim() || '').match(/^(.*?)(\d+)$/);
        if (m) {
          const num = parseInt(m[2], 10);
          if (num > maxNum) {
            maxNum = num;
            maxPrefix = m[1];
          }
        }
      });
      if (maxNum > 0) {
        nextStt = `${maxPrefix}${maxNum + 1}`;
      } else {
        nextStt = String(siblingTasks.length + 1);
      }
    } else if (targetSection !== 'default') {
      const secHeader = tasks.find(t => t.projectCode === activeCode && t.isSectionHeader && (t.name === targetSection || t.sectionName === targetSection));
      if (secHeader && secHeader.stt) {
        nextStt = `${secHeader.stt.trim()}.1`;
      }
    }
    setStt(nextStt);
    setTechSpecStatus('Chưa xác định');
    setPurchaseStatus('Chưa đặt hàng');
    setConstrStatus('Chưa thi công');
    setEngineerId('');
    
    setOcrIssueDraft('');
    setParentIdSelect('default');
    setIsNewTaskModalOpen(true);
  };

  // ----------------------------------------------------------------
  // XÓA TASK KÈM XÓA MATERIALPLAN + PURCHASINGPLAN TƯƠNG ỨNG
  // ----------------------------------------------------------------
  const confirmDeleteTask = (task: Task) => {
    setDeleteConfirm({ isOpen: true, task });
  };

  const handleDeleteTask = () => {
    if (!deleteConfirm.task) return;
    const task = deleteConfirm.task;
    // Xóa task
    deleteTask(task.id);

    // Tìm và xóa MaterialPlan khớp theo stt + tên + dự án
    const matchingMaterial = materialPlans.find(
      m => m.projectCode === task.projectCode &&
           m.stt?.trim() === (task.stt || '').trim() &&
           m.jobContent?.trim().toLowerCase() === (task.name || '').trim().toLowerCase()
    );
    if (matchingMaterial) {
      deleteMaterialPlan(matchingMaterial.id);
      // Xóa PurchasingPlan nếu có
      const matchingPurchasing = purchasingPlans.find(
        p => p.projectCode === task.projectCode &&
             p.stt?.trim() === (task.stt || '').trim() &&
             p.content?.trim().toLowerCase() === (task.name || '').trim().toLowerCase()
      );
      if (matchingPurchasing) deletePurchasingPlan(matchingPurchasing.id);
    }
    triggerToast(`Đã xóa \"${task.name}\" thành công!`, 'success');
    setDeleteConfirm({ isOpen: false, task: null });
  };


  const openImportPicker = (format: ImportFileFormat) => {
    setCurrentImportFormat(format);
    window.setTimeout(() => fileInputRef.current?.click(), 0);
  };

  // Dynamic spreadsheet import handler
  const handleFileImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (currentImportFormat === 'pdf' || currentImportFormat === 'docx') {
      triggerToast('Định dạng PDF/DOCX hiện dng để xuất file. Để nhập dữ liệu tiến độ vo bảng, vui lng dng Excel hoặc CSV.', 'warning');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = async (evt) => {
      try {
        const bstr = evt.target?.result;
        const wb = XLSX.read(bstr, { type: 'binary' });

        // Reject if this is a Project Cost Plan / Material Plan / Doc tracking / Inventory workbook
        const forbiddenKeywords = ['KẾ HOẠCH VẬT TƯ', 'K HOẠCH VẬT TƯ', 'MUA SẮM HNG HA', 'CHI PH CT', 'LƯƠNG CNG NHẬT', 'THEO DI HỒ SƠ', 'HOSO', 'TỒN', 'NHẬP KHO', 'XUẤT KHO', 'TONKHO', 'NHAPKHO', 'XUATKHO', 'NHN SỰ', 'NHANSU'];
        const isForbiddenWorkbook = wb.SheetNames.some(name => 
          forbiddenKeywords.some(keyword => name.toUpperCase().includes(keyword))
        );
        if (isForbiddenWorkbook) {
          triggerToast('File ny thuộc phn hệ khc (Chi ph/Kho/Nhn sự/Hồ sơ). Vui lng khng nhập vo tab Tiến độ Cng việc!', 'warning');
          if (fileInputRef.current) fileInputRef.current.value = '';
          return;
        }

        const importedTasks: any[] = [];
        const importedMaterials: any[] = [];
        const importedPurchasings: any[] = [];
        let createdProjectsCount = 0;

        for (const sheetName of wb.SheetNames) {
          const sheet = wb.Sheets[sheetName];
          const rows = XLSX.utils.sheet_to_json<any>(sheet, { header: 1, defval: '' });
          if (!rows || rows.length === 0) continue;

          const codeUpper = sheetName.toUpperCase().replace(/\s+/g, '_');
          let existingProj = projects.find((p) => p.code.toUpperCase() === codeUpper || p.name.toLowerCase() === sheetName.toLowerCase());

          if (!existingProj) {
            const newProj = await addProject({
              code: codeUpper,
              name: sheetName,
              location: 'Hiện trường mới',
              progressPercent: 0,
              status: 'active',
              activeTeams: 1,
              totalTasks: 0,
              completedTasks: 0,
              issueTasksCount: 0,
              managerName: 'Kỹ sư Nam',
              startDate: todayStamp(),
              endDate: '2025-12-31',
            });
            if (newProj) {
              existingProj = newProj;
              createdProjectsCount++;
            }
          }

          const targetProjectId = existingProj ? existingProj.id : '';
          const targetProjectCode = existingProj ? existingProj.code : codeUpper;

          let startRow = -1;
          let headerRow: any[] = [];
          for (let rIdx = 0; rIdx < Math.min(rows.length, 15); rIdx++) {
            const r = rows[rIdx];
            if (r && (r.includes('STT') || r.includes('stt') || r.includes('Stt') || r.some((cell: any) => String(cell).toLowerCase() === 'stt'))) {
              startRow = rIdx + 1;
              const nextRow = rows[rIdx + 1] || [];
              const isNextRowData = !!(nextRow[0] || nextRow[1]);
              const maxLen = Math.max(r.length, nextRow.length);
              for (let i = 0; i < maxLen; i++) {
                  let h1 = r[i] || '';
                  let h2 = !isNextRowData && nextRow[i] ? nextRow[i] : '';
                  headerRow[i] = String(h1) + ' ' + String(h2);
              }
              if (!isNextRowData) startRow = rIdx + 2;
              break;
            }
          }

          if (startRow === -1) {
            triggerToast('Khng tm thấy dng tiu đề (STT) trong sheet ' + sheetName, 'warning');
            return;
          }

          const cleanText = (str: any) =>
            String(str || '')
              .toLowerCase()
              .normalize('NFD')
              .replace(/[\u0300-\u036f]/g, '')
              .replace(/đ/g, 'd')
              .trim();

          const getColIdx = (headers: any[], keywords: string[], fallback: number) => {
            const idx = headers.findIndex((h) => {
              const cleaned = cleanText(h);
              return keywords.some((kw) => cleaned.includes(kw));
            });
            return idx >= 0 ? idx : fallback;
          };

          const headerString = headerRow.map(c => String(c || '').toLowerCase()).join('|');
          const isProgress = headerString.includes('nội dung cng việc') || headerString.includes('m tả') || headerString.includes('khối lượng') || headerString.includes('tiến độ') || headerString.includes('đơn vị');
          if (!isProgress) {
            triggerToast('File khng đng cấu trc Tiến độ Cng việc (thiếu cột Nội dung cng việc/Khối lượng/M tả)!', 'warning');
            return;
          }

          const sttCol = getColIdx(headerRow, ['stt'], 0);
          const nameCol = getColIdx(headerRow, ['noi dung', 'mo ta', 'dien giai', 'hang muc'], 1);
          const volCol = getColIdx(headerRow, ['khoi luong'], 2);
          const unitCol = getColIdx(headerRow, ['don vi', 'dvt'], 3);
          const progressCol = getColIdx(headerRow, ['tien do'], -1);
          const purchaseCol = getColIdx(headerRow, ['mua hang', 'vat tu', 'cung cap'], -1);
          const constrCol = getColIdx(headerRow, ['thi cong', 'xay lap'], -1);
          const issueCol = getColIdx(headerRow, ['vuong mac', 'su co', 'ton dong'], -1);
          const issueStatusCol = getColIdx(headerRow, ['trang thai xu ly', 'tt xu ly'], -1);
          const isDoneCol = getColIdx(headerRow, ['hoan thanh', 'da xong'], -1);
          
          const priceCol = getColIdx(headerRow, ['don gia'], -1);
          const vatRateCol = headerRow.findIndex(h => {
            const c = cleanText(h);
            return (c.includes('thue vat') || c.includes('vat %') || c.includes('vat')) && !c.includes('thanh tien') && !c.includes('truoc thue');
          });
          const vatAmountCol = headerRow.findIndex(h => cleanText(h).includes('tien thue'));
          const originCol = getColIdx(headerRow, ['nguon', 'xuat xu'], -1);
          const codeCol = getColIdx(headerRow, ['ma hieu', 'ma'], -1);

          let currentSection = 'Mục chung';
          let currentMainSectionId: string | undefined = undefined;
          let currentSubSectionId: string | undefined = undefined;
          const sttIdMap = new Map<string, string>();

          let currentMainMatId: string | undefined = undefined;
          let currentSubMatId: string | undefined = undefined;
          const matSttIdMap = new Map<string, string>();

          let currentMainPurId: string | undefined = undefined;
          let currentSubPurId: string | undefined = undefined;
          const purSttIdMap = new Map<string, string>();

          const isMainSectionName = (name: string): boolean => {
            const norm = name.toLowerCase();
            return norm.startsWith('phần ');
          };

          for (let i = startRow; i < rows.length; i++) {
            const r = rows[i];
            if (!r || (!r[nameCol] && !r[sttCol])) continue;

            const itemName = r[nameCol] || r[sttCol];
            if (!itemName || String(itemName).trim().length === 0) continue;
            // Remove aggressive regex

            const sttVal = r[sttCol] ? String(r[sttCol]).trim() : '';
            const volVal = volCol >= 0 ? (typeof r[volCol] === 'number' ? r[volCol] : (parseFloat(r[volCol]) || 0)) : 0;
            const unitVal = unitCol >= 0 ? String(r[unitCol] || '').trim() : '';

            // Bỏ qua dòng tiêu đề phụ hoặc dòng rác / tổng giá trị
            const itemNameClean = String(itemName).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
            const sttValClean = String(sttVal).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
            if (sttVal.toLowerCase() === 'stt' || 
                itemNameClean.includes('mo ta cong viec moi thau') ||
                itemNameClean.includes('tong gia tri') ||
                itemNameClean.includes('thue vat') ||
                itemNameClean.includes('tien thue') ||
                itemNameClean.includes('bang chu') ||
                sttValClean.includes('bang chu') ||
                sttValClean.includes('tong gia tri') ||
                sttValClean.includes('thue vat') ||
                itemNameClean.startsWith('cong ')) continue;

            const romanRegex = /^(I|II|III|IV|V|VI|VII|VIII|IX|X|XI|XII|XIII|XIV|XV|XVI|XVII|XVIII|XIX|XX|MỤC\s+[A-Z0-9]+)$/i;
            const cleanUnitVal = unitVal.replace(/^[-–—_.\s]+$/, '').trim();
            const cleanStt = String(sttVal || '').trim().replace(/\.$/, '');
            const hasNoDot = !cleanStt.includes('.');
            const isRoman = romanRegex.test(cleanStt);
            const actualName = r[nameCol] ? String(r[nameCol]) : String(itemName);
            const startsWithPhan = actualName.trim().toUpperCase().startsWith('PHẦN ');
            const endsWithColon = actualName.trim().endsWith(':');
            const hasNoVolumeAndUnit = (volVal === 0 || !volVal) && (!cleanUnitVal || cleanUnitVal === '' || cleanUnitVal === '-' || cleanUnitVal === '–' || cleanUnitVal === '—');
            const isLetterHeader = /^[A-Z]{1,2}$/i.test(cleanStt);

            // Kiểm tra xem dòng tiếp theo có phải là con của dòng này không (ví dụ STT "2" theo sau bởi "2.1")
            let hasSubItemsFollowing = false;
            for (let nextIdx = i + 1; nextIdx < Math.min(rows.length, i + 5); nextIdx++) {
              const nextR = rows[nextIdx];
              if (!nextR) continue;
              const nextStt = String(nextR[sttCol] || '').trim().replace(/\.$/, '');
              if (nextStt) {
                if (cleanStt && nextStt.startsWith(cleanStt + '.')) {
                  hasSubItemsFollowing = true;
                }
                break;
              }
            }

            // Đầu mục chính cấp 1 (A, B, C hoặc I, II, III hoặc "PHẦN ..." khi chưa có main section)
            const isMajorSection = (isLetterHeader || isRoman || (startsWithPhan && !currentMainSectionId)) && (hasNoVolumeAndUnit || isLetterHeader || isRoman);
            
            // Hạng mục con cấp 2 (1, 2, 3.. hoặc 1.1 khi không có khối lượng/đơn vị HOẶC là folder cha có con theo sau)
            const isSubSection = !isMajorSection && (
              (hasNoVolumeAndUnit && (
                /^\d+(\.\d+)*$/.test(cleanStt) || 
                startsWithPhan || 
                isMainSectionName(actualName) || 
                endsWithColon
              )) ||
              hasSubItemsFollowing
            );
            
            const isSection = isMajorSection || isSubSection;
            const isMainLevelSection = isMajorSection;

            if (isSection) {
              currentSection = `${sttVal ? sttVal + '. ' : ''}${actualName}`;
            }

            const rawPurchaseStatus = purchaseCol >= 0 && r[purchaseCol] ? String(r[purchaseCol]) : 'Chưa đặt hàng';
            const rawConstrStatus = constrCol >= 0 && r[constrCol] ? String(r[constrCol]) : 'Chưa thi công';
            const rawProgress = progressCol >= 0 ? (typeof r[progressCol] === 'number' ? r[progressCol] : (parseFloat(r[progressCol]) || 0)) : 0;
            const importedProgress = rawProgress > 1 ? rawProgress / 100 : rawProgress;
            const autoProgress = calculateAutoProgressRatio(rawPurchaseStatus, rawConstrStatus);
            const finalProgress = progressCol >= 0 && rawProgress > 0 ? importedProgress : autoProgress;
            
            const taskId = crypto.randomUUID();
            let parentId: string | undefined = undefined;

            if (isSection) {
               if (isMainLevelSection) {
                 currentMainSectionId = taskId;
                 currentSubSectionId = undefined; // Reset sub section khi gặp Main Section mới (VD: B)
                 parentId = undefined;
               } else {
                 if (cleanStt.includes('.')) {
                   const parts = cleanStt.split('.');
                   while (parts.length > 1) {
                     parts.pop();
                     const parentStt = parts.join('.');
                     const scopedKey = `${currentMainSectionId || 'root'}:::${parentStt}`;
                     if (sttIdMap.has(scopedKey)) {
                       parentId = sttIdMap.get(scopedKey);
                       break;
                     }
                   }
                   if (!parentId) {
                     parentId = currentSubSectionId || currentMainSectionId;
                   }
                 } else {
                   // Sub section cấp 1 không có chấm (ví dụ "1", "2", "3") -> Trực thuộc Main Section cha (A, B, C...)
                   parentId = currentMainSectionId;
                 }
                 currentSubSectionId = taskId;
               }
            } else {
               let foundDottedParent = false;
               if (cleanStt.includes('.')) {
                 const parts = cleanStt.split('.');
                 while (parts.length > 1) {
                   parts.pop();
                   const parentStt = parts.join('.');
                   const scopedKey = `${currentMainSectionId || 'root'}:::${parentStt}`;
                   if (sttIdMap.has(scopedKey)) {
                     parentId = sttIdMap.get(scopedKey);
                     foundDottedParent = true;
                     break;
                   }
                 }
               }
               
               if (!foundDottedParent) {
                 parentId = currentSubSectionId || currentMainSectionId;
               }
            }

            if (cleanStt) {
              sttIdMap.set(`${currentMainSectionId || 'root'}:::${cleanStt}`, taskId);
            }

            const priceVal = priceCol >= 0 ? (typeof r[priceCol] === 'number' ? r[priceCol] : (parseFloat(String(r[priceCol]).replace(/,/g, '')) || 0)) : 0;
            const vatRateRaw = vatRateCol >= 0 ? (typeof r[vatRateCol] === 'number' ? r[vatRateCol] : (parseFloat(String(r[vatRateCol]).replace(/%/g, '')) || 10)) : 10;
            const vatRateVal = vatRateRaw < 1 ? vatRateRaw * 100 : vatRateRaw;
            const vatAmountVal = vatAmountCol >= 0 ? (typeof r[vatAmountCol] === 'number' ? r[vatAmountCol] : (parseFloat(String(r[vatAmountCol]).replace(/,/g, '')) || 0)) : (volVal * priceVal * vatRateVal / 100);
            const originVal = originCol >= 0 ? String(r[originCol] || '').trim() : '';
            const codeVal = codeCol >= 0 ? String(r[codeCol] || '').trim() : '';
            const finalStt = sttVal || `${i - startRow + 1}`;

            importedTasks.push({
              id: taskId,
              stt: finalStt,
              code: taskId,
              name: String(itemName).trim(),
              projectCode: targetProjectCode,
              projectName: sheetName,
              volume: volVal,
              unit: unitVal,
              progress: finalProgress,
              status: (finalProgress >= 1 ? 'Hoàn thành' : finalProgress > 0 ? 'Đang làm' : 'Chưa làm'),
              purchaseStatus: rawPurchaseStatus,
              constrStatus: rawConstrStatus,
              issue: issueCol >= 0 && r[issueCol] ? String(r[issueCol]) : '',
              issueStatus: issueStatusCol >= 0 && r[issueStatusCol] ? String(r[issueStatusCol]) : '',
              isDone: isDoneCol >= 0 ? (r[isDoneCol] === true || normalizeStatusText(String(r[isDoneCol])) === 'da hoan thanh') : (finalProgress >= 1),
              isSectionHeader: isSection,
              sectionName: currentSection,
              parentId: parentId,
              notes: isSection ? `[section] [order:${i}]` : `[order:${i}]`,
              assignedEngineerId: '',
              assignedEngineerName: '',
            });

            const matId = crypto.randomUUID();
            const purId = crypto.randomUUID();
            let matParentId: string | undefined = undefined;
            let purParentId: string | undefined = undefined;

            if (isSection) {
              if (isMainLevelSection) {
                currentMainMatId = matId;
                currentSubMatId = undefined;
                currentMainPurId = purId;
                currentSubPurId = undefined;
              } else {
                if (cleanStt.includes('.')) {
                  const parts = cleanStt.split('.');
                  while (parts.length > 1) {
                    parts.pop();
                    const parentStt = parts.join('.');
                    const scopedMatKey = `${currentMainMatId || 'root'}:::${parentStt}`;
                    const scopedPurKey = `${currentMainPurId || 'root'}:::${parentStt}`;
                    if (matSttIdMap.has(scopedMatKey)) {
                      matParentId = matSttIdMap.get(scopedMatKey);
                      break;
                    }
                    if (purSttIdMap.has(scopedPurKey)) {
                      purParentId = purSttIdMap.get(scopedPurKey);
                      break;
                    }
                  }
                  if (!matParentId) matParentId = currentSubMatId || currentMainMatId;
                  if (!purParentId) purParentId = currentSubPurId || currentMainPurId;
                } else {
                  matParentId = currentMainMatId;
                  purParentId = currentMainPurId;
                }
                currentSubMatId = matId;
                currentSubPurId = purId;
              }
            } else {
              let foundMatDotted = false;
              let foundPurDotted = false;
              if (cleanStt.includes('.')) {
                const parts = cleanStt.split('.');
                while (parts.length > 1) {
                  parts.pop();
                  const parentStt = parts.join('.');
                  const scopedMatKey = `${currentMainMatId || 'root'}:::${parentStt}`;
                  const scopedPurKey = `${currentMainPurId || 'root'}:::${parentStt}`;
                  if (matSttIdMap.has(scopedMatKey)) {
                    matParentId = matSttIdMap.get(scopedMatKey);
                    foundMatDotted = true;
                    break;
                  }
                  if (purSttIdMap.has(scopedPurKey)) {
                    purParentId = purSttIdMap.get(scopedPurKey);
                    foundPurDotted = true;
                    break;
                  }
                }
              }
              if (!foundMatDotted) matParentId = currentSubMatId || currentMainMatId;
              if (!foundPurDotted) purParentId = currentSubPurId || currentMainPurId;
            }

            if (cleanStt) {
              matSttIdMap.set(`${currentMainMatId || 'root'}:::${cleanStt}`, matId);
              purSttIdMap.set(`${currentMainPurId || 'root'}:::${cleanStt}`, purId);
            }

            if (isSection) {
              importedMaterials.push({
                id: matId,
                projectCode: targetProjectCode,
                stt: finalStt,
                jobContent: String(itemName).trim(),
                unit: '',
                contractVolume: 0,
                sectionName: currentSection,
                parentId: matParentId,
                notes: '[section]'
              });

              importedPurchasings.push({
                id: purId,
                materialPlanId: matId,
                projectCode: targetProjectCode,
                stt: finalStt,
                content: String(itemName).trim(),
                unit: '',
                volumeContract: 0,
                volumeOrder: 0,
                unitPrice: 0,
                vatRate: 10,
                vatAmount: 0,
                totalAmount: 0,
                prepayPercent: 0,
                prepayAmount: 0,
                remainingAmount: 0,
                orderStatus: 'Chưa đặt hàng',
                contractStatus: 'Chưa ký',
                invoiceStatus: 'Chưa xuất',
                sectionName: currentSection,
                parentId: purParentId,
                notes: '[section]'
              });
            } else {
              importedMaterials.push({
                id: matId,
                projectCode: targetProjectCode,
                stt: finalStt,
                jobContent: String(itemName).trim(),
                unit: unitVal,
                contractVolume: volVal,
                sectionName: currentSection,
                parentId: matParentId,
                notes: ''
              });

              importedPurchasings.push({
                id: purId,
                materialPlanId: matId,
                projectCode: targetProjectCode,
                stt: finalStt,
                content: String(itemName).trim(),
                unit: unitVal,
                volumeContract: volVal,
                volumeOrder: 0,
                unitPrice: priceVal,
                vatRate: vatRateVal,
                vatAmount: vatAmountVal,
                totalAmount: (volVal * priceVal) + vatAmountVal,
                prepayPercent: 0,
                prepayAmount: 0,
                remainingAmount: (volVal * priceVal) + vatAmountVal,
                orderStatus: rawPurchaseStatus,
                contractStatus: 'Chưa ký',
                invoiceStatus: 'Chưa xuất',
                sectionName: currentSection,
                parentId: purParentId,
                notes: ''
              });
            }
          }
        }

        if (importedTasks.length > 0) {
          addTasksBatch(importedTasks);
          if (importedMaterials.length > 0) addMaterialPlansBatch(importedMaterials);
          if (importedPurchasings.length > 0) addPurchasingsBatch(importedPurchasings);
          triggerToast(`Đ nạp thnh cng ${importedTasks.length} hạng mục từ file Excel!`, 'success');
        }
      } catch (err) {
        console.error('Lỗi đọc file:', err);
        triggerToast('Khng đọc được file. Vui lng kiểm tra lại định dạng v cấu trc dữ liệu.', 'warning');
      }
    };
    reader.readAsBinaryString(file);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const cleanStaffName = (raw?: string) => {
    if (!raw) return '';
    return raw.split('|')[0].trim();
  };

  const getTaskExportData = () => groupedTasks.map((t) => {
    const isSec = !!t.isSectionHeader;
    return {
      ['Stt']: t.computedStt || t.stt || '',
      ['Mô tả công việc mời thầu']: t.name || '',
      ['ĐVT']: isSec ? '' : (t.unit || ''),
      ['Khối lượng']: isSec ? '' : (t.volume !== undefined && t.volume !== null ? t.volume : ''),
      ['Tiến độ']: isSec ? '' : `${Math.round((t.progress || 0) * 100)}%`,
      ['Người phụ trách']: isSec ? '' : (cleanStaffName(t.assignedEngineerName) || '—'),
      ['TT Đặt hàng']: isSec ? '' : (resolveEffectivePurchaseStatus(t) || '—'),
      ['TĐ Thi công']: isSec ? '' : (t.constrStatus || '—'),
      ['Hạn chót']: isSec ? '' : (t.dueDate || '—'),
      ['Mức ưu tiên']: isSec ? '' : (t.priority === 'High' ? 'Cao' : t.priority === 'Low' ? 'Thấp' : 'Chuẩn'),
      ['Vướng mắc / Tồn đọng']: isSec ? '' : (cleanIssue(t.issue) || '—'),
      ['TT Xử lý']: isSec ? '' : (t.issueStatus || '—'),
      ['Trạng thái']: isSec ? '' : (t.isDone ? 'Đã hoàn thành' : (t.status || 'Chưa làm')),
      ['Ghi chú']: isSec ? '' : (cleanNotes(t.notes) || '—'),
      _isSectionHeader: isSec,
      _depth: t.depth || 0,
    };
  });

  const handleExportFile = async (format: ExportFileFormat) => {
    const exportData = getTaskExportData();
    const baseFileName = `Tien_Do_Cong_Viec_${todayStamp()}`;

    if (format === 'xlsx') {
      await exportToStyledExcel({
        fileName: `${baseFileName}.xlsx`,
        sheetName: 'TienDoCongViec',
        title: 'BẢNG THEO DÕI TIẾN ĐỘ THI CÔNG DỰ ÁN',
        data: exportData,
      });
      return;
    }

    const worksheet = XLSX.utils.json_to_sheet(exportData);

    if (format === 'csv') {
      const csv = XLSX.utils.sheet_to_csv(worksheet);
      await downloadBlob(`﻿${csv}`, `${baseFileName}.csv`, 'text/csv;charset=utf-8;');
      return;
    }

    if (format === 'pdf') {
      const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
      pdf.setFontSize(14);
      pdf.text('Tien Do Cong Viec', 12, 12);
      pdf.setFontSize(8);

      let y = 22;
      exportData.slice(0, 80).forEach((row, index) => {
        if (y > 190) {
          pdf.addPage();
          y = 14;
        }
        const line = `${index + 1}. ${row['Stt']} | ${row['Mô tả công việc mời thầu']} | ${row['Tiến độ']} | ${row['Trạng thái']}`;
        const wrapped = pdf.splitTextToSize(line, 270);
        pdf.text(wrapped, 12, y);
        y += Math.max(7, wrapped.length * 4);
      });
      await saveBlobFile(pdf.output('blob'), `${baseFileName}.pdf`);
      return;
    }

    const rowsHtml = exportData.map((row) => (
      `<tr>${Object.values(row).map((value) => `<td>${escapeHtml(value)}</td>`).join('')}</tr>`
    )).join('');
    const headerHtml = Object.keys(exportData[0] || {}).map((key) => `<th>${escapeHtml(key)}</th>`).join('');
    const docHtml = `<!doctype html><html><head><meta charset="utf-8"><style>body{font-family:Arial,sans-serif}table{border-collapse:collapse;width:100%;font-size:11px}th,td{border:1px solid #cbd5e1;padding:4px;text-align:left}th{background:#eff6ff}</style></head><body><h2>Tiến Độ Cng Việc</h2><table><thead><tr>${headerHtml}</tr></thead><tbody>${rowsHtml}</tbody></table></body></html>`;
    await downloadBlob(docHtml, `${baseFileName}.docx`, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document;charset=utf-8;');
  };
  const applyOcrToNewTaskForm = (data: WebOcrExtractedData) => {
    const matchedProject = data.projectName
      ? projects.find((project) => {
          const projectName = project.name.toLowerCase();
          const ocrProjectName = data.projectName.toLowerCase();
          return projectName.includes(ocrProjectName) || ocrProjectName.includes(projectName) || project.code.toLowerCase() === ocrProjectName;
        })
      : null;

    const ocrName = data.taskName || data.materialName;
    if (ocrName) setName(ocrName);
    if (matchedProject) setProjectCode(matchedProject.code);
    if (data.quantity) {
      const normalizedQuantity = Number.parseFloat(data.quantity.replace(/\./g, '').replace(',', '.'));
      if (Number.isFinite(normalizedQuantity) && normalizedQuantity > 0) setVolume(normalizedQuantity);
    }
    if (data.unit) setUnit(data.unit);

    const isImage = data.sourceFileType?.startsWith('image/') || (!data.sourceFileType && !data.sourceFileName?.match(/\.(xlsx|xls|csv|txt|docx|pdf)$/i));
    const labelHeader = isImage ? 'OCR gốc:' : 'Nội dung tệp gốc:';

    const ocrNotes = [
      data.materialCode ? `M vật tư: ${data.materialCode}` : '',
      data.materialName ? `Vật tư: ${data.materialName}` : '',
      data.location ? `Địa điểm: ${data.location}` : '',
      data.dueDate ? `Hạn/Ngy: ${data.dueDate}` : '',
      data.note ? `Ghi ch: ${data.note}` : '',
      (isImage && data.rawText) ? `OCR gốc:\n${data.rawText}` : '',
    ].filter(Boolean).join('\n');

    setOcrIssueDraft(ocrNotes);
    setIsSectionHeader(false);
    triggerToast('Đ trch dữ liệu phụ lục vo form thm hạng mục. Kiểm tra lại trước khi lưu.', 'success');
  };
  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    const proj = projects.find((p) => p.code === projectCode);
    const eng = engineers.find((e) => e.id === engineerId);

    const finalSectionName = isSectionHeader ? name.trim() : activeSectionName.trim();
    if (!isSectionHeader && !finalSectionName) {
      triggerToast('Vui l\u00f2ng t\u1ea1o ho\u1eb7c ch\u1ecdn \u0110\u1ea7u m\u1ee5c cha tr\u01b0\u1edbc khi th\u00eam H\u1ea1ng m\u1ee5c nh\u1ecf.', 'warning');
      return;
    }

    const nextStt = String(tasks.filter(t => t.projectCode === projectCode).length + 1);
    const nextProgress = isSectionHeader ? 0 : calculateAutoProgressRatio(purchaseStatus, constrStatus);
    const createdSectionName = finalSectionName;
    const taskStt = stt || '';
    const taskParentId = parentIdSelect !== 'default' ? parentIdSelect : undefined;
    // Validate rằng parentId thực sự tồn tại trong tasks array (tránh FK error)
    const validatedParentId = taskParentId && tasks.find(t => t.id === taskParentId) ? taskParentId : undefined;

    const assignerName = authStore.user?.name || authStore.user?.username || 'Quản lý';
    const assignerId = authStore.user?.id || '';

    const assignedEngId = (!isSectionHeader && engineerId) ? engineerId : '';
    const initialStatus = (!isSectionHeader && assignedEngId) 
      ? 'Chờ nhận việc' 
      : taskStatusFromProgress(isSectionHeader ? 0 : nextProgress, 'Chưa làm');

    const newTaskId = await addTask({
      stt: taskStt,
      code: `TSK-${Date.now()}`,
      name,
      projectCode,
      projectName: proj ? proj.name : projectCode,
      volume: isSectionHeader ? 0 : volume,
      unit: isSectionHeader ? '' : unit,
      progress: nextProgress,
      status: initialStatus,
      techSpecStatus: isSectionHeader ? '' : (techSpecStatus === 'Chưa xác định' ? '' : techSpecStatus),
      purchaseStatus: isSectionHeader ? '' : purchaseStatus,
      constrStatus: isSectionHeader ? '' : constrStatus,
      isDone: !isSectionHeader && nextProgress >= 1,
      isSectionHeader,
      sectionName: finalSectionName,
      parentId: validatedParentId,
      dueDate: (!isSectionHeader && dueDate) ? dueDate : undefined,
      assignedEngineerId: assignedEngId,
      assignedEngineerName: assignedEngId ? (eng?.name || '') : '',
      assignerId: (!isSectionHeader && assignedEngId) ? assignerId : undefined,
      assignerName: (!isSectionHeader && assignedEngId) ? assignerName : undefined,
    });

    if (engineerId && eng) {
      const storeState = useRealtimeStore.getState();
      if (storeState.addNotification) {
        const deadlineText = dueDate ? ` (Hạn: ${dueDate.split('-').reverse().join('/')})` : '';
        storeState.addNotification({
          title: `Giao việc: ${eng.name}`,
          message: `${assignerName} đã giao công việc "${name}" thuộc dự án ${proj ? proj.name : projectCode} cho ${eng.name}${deadlineText}.`,
          type: `task_assigned:::${engineerId}:::${eng.name}`,
          icon: 'assignment_ind',
          senderId: assignerId,
          senderName: assignerName
        });
      }
    }

    // ----------------------------------------------------------------
    // ĐỒNG BỘ SANG KẾ HOẠCH VẬT TƯ
    // ----------------------------------------------------------------
    if (!isSectionHeader) {
      const stripSectionPrefix = (s?: string) =>
        String(s || '')
          .trim()
          .toLowerCase()
          .replace(/^(?:[ivxlcdm]+|\d+(?:\.\d+)*)\s*[-–.:|]\s*/i, '')
          .replace(/\s+/g, ' ')
          .trim();

      const latestMaterialPlans = useRealtimeStore.getState().materialPlans || materialPlans;
      const latestPurchasingPlans = useRealtimeStore.getState().purchasingPlans || purchasingPlans;

      // Kiểm tra đã có chưa — check theo cả STT lẫn tên (đã bỏ tiền tố) để tránh false positive
      const existingMaterial = latestMaterialPlans.find(
        m => m.projectCode === projectCode &&
             m.stt?.trim() === taskStt.trim() &&
             stripSectionPrefix(m.jobContent) === stripSectionPrefix(name)
      );
      if (!existingMaterial) {
        // Tìm section cha trong MaterialPlan theo sectionName (đọc từ store mới nhất)
        const targetSecNorm = stripSectionPrefix(finalSectionName);
        const sectionInMaterial = latestMaterialPlans.find(
          m => m.projectCode === projectCode &&
               (String(m.notes || '').toLowerCase().includes('[section]') ||
                /^[IVXLCDM]+$/i.test(String(m.stt || '').trim())) &&
               stripSectionPrefix(m.jobContent) === targetSecNorm
        );

        const normalizeVn = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/\u0111/g, 'd').replace(/đ/g,'d');
        const sectionIsContractor = sectionInMaterial && sectionInMaterial.supplyScope === 'contractor';
        const sectionIsOwner = sectionInMaterial && sectionInMaterial.supplyScope === 'owner';

        // Nếu chưa có section này trong MaterialPlan, tạo section trước
        let sectionMaterialId = sectionInMaterial?.id;
        let sectionPurchasingId: string | undefined = latestPurchasingPlans.find(
          p => p.projectCode === projectCode &&
               (String(p.notes || '').toLowerCase().includes('[section]') ||
                /^[IVXLCDM]+$/i.test(String(p.stt || '').trim())) &&
               stripSectionPrefix(p.content) === targetSecNorm
        )?.id;

        if (!sectionInMaterial && finalSectionName) {
          const sectionTask = tasks.find(
            t => t.projectCode === projectCode && t.isSectionHeader &&
                 (stripSectionPrefix(t.sectionName) === targetSecNorm || stripSectionPrefix(t.name) === targetSecNorm)
          );
          const sectionStt = sectionTask?.stt || '';
          sectionMaterialId = await addMaterialPlan({
            projectCode,
            stt: sectionStt,
            jobContent: finalSectionName,
            unit: '',
            contractVolume: 0,
            progressStatus: 'Chưa thi công',
            orderedVolume: 0,
            orderedStatus: 'Chưa đặt hàng',
            supplyScope: 'unknown',
            notes: sectionIsOwner ? '[section][owner]' : '[section]',
          }, true);

          if (!sectionPurchasingId) {
            sectionPurchasingId = await addPurchasingPlan({
              projectCode,
              materialPlanId: sectionMaterialId,
              stt: sectionStt,
              content: finalSectionName,
              unit: '',
              volumeContract: 0,
              volumeOrder: 0,
              unitPrice: 0,
              vatRate: 10,
              vatAmount: 0,
              totalAmount: 0,
              prepayPercent: 0,
              prepayAmount: 0,
              remainingAmount: 0,
              orderStatus: 'Chưa đặt hàng',
              contractStatus: 'Chưa ký',
              invoiceStatus: 'Chưa xuất',
              notes: sectionIsOwner ? '[section][owner]' : '[section]',
            }, true);
          }
        }

        // Tìm section cha trong PurchasingPlan theo sectionName
        const sectionInPurchasing = sectionPurchasingId 
          ? { id: sectionPurchasingId } 
          : latestPurchasingPlans.find(
              p => p.projectCode === projectCode &&
                   (String(p.notes || '').toLowerCase().includes('[section]') ||
                    /^[IVXLCDM]+$/i.test(String(p.stt || '').trim())) &&
                   p.content?.trim().toLowerCase() === finalSectionName.trim().toLowerCase()
            );

        // (Các biến sectionIsContractor và sectionIsOwner đã được định nghĩa ở trên)

        // Tìm item cha trong MaterialPlan tương ứng với task cha (để gắn parentId đúng)
        const parentTask = validatedParentId ? tasks.find(t => t.id === validatedParentId) : null;
        const parentMaterialPlan = parentTask ? materialPlans.find(
          m => m.projectCode === projectCode &&
               m.stt?.trim() === parentTask.stt.trim() &&
               m.jobContent?.trim().toLowerCase() === parentTask.name.trim().toLowerCase()
        ) : null;
        // Tìm item cha trong PurchasingPlan tương ứng với task cha
        const parentPurchasingPlan = parentTask ? purchasingPlans.find(
          p => p.projectCode === projectCode &&
               p.stt?.trim() === parentTask.stt.trim() &&
               p.content?.trim().toLowerCase() === parentTask.name.trim().toLowerCase()
        ) : null;

        const itemNotes = sectionIsContractor ? '[contractor]' : '';
        const itemSupplyScope: 'contractor' | 'unknown' = sectionIsContractor ? 'contractor' : 'unknown';

        let finalItemNotes = itemNotes;
        const validTechSpec = techSpecStatus && techSpecStatus !== 'Chưa xác định' ? techSpecStatus : '';
        if (validTechSpec) {
          finalItemNotes = finalItemNotes ? `${finalItemNotes} [tech-status:${validTechSpec}]` : `[tech-status:${validTechSpec}]`;
        }

        // Tạo item trong MaterialPlan nếu chưa tồn tại (tránh trùng lặp)
        const existingItemInMaterial = materialPlans.find(
          m =>
            m.projectCode === projectCode &&
            String(m.stt || '').trim().toLowerCase() === String(taskStt || '').trim().toLowerCase() &&
            String(m.jobContent || '').trim().toLowerCase() === String(name || '').trim().toLowerCase()
        );
        if (!existingItemInMaterial) {
          await addMaterialPlan({
            projectCode,
            stt: taskStt,
            jobContent: name,
            unit: unit,
            contractVolume: volume,
            progressStatus: 'Chưa thi công',
            orderedVolume: 0,
            orderedStatus: purchaseStatus,
            techSpecStatus: validTechSpec,
            supplyScope: itemSupplyScope,
            notes: finalItemNotes,
            parentId: parentMaterialPlan?.id || sectionMaterialId,
          }, true); // skipLog = true
        }

        await addPurchasingPlan({
            projectCode,
            stt: taskStt,
            content: name,
            unit: unit,
            volumeContract: volume,
            volumeOrder: 0,
            unitPrice: 0,
            vatRate: 10,
            vatAmount: 0,
            totalAmount: 0,
            prepayPercent: 0,
            prepayAmount: 0,
            remainingAmount: 0,
            orderStatus: purchaseStatus,
            contractStatus: 'Chưa ký',
            invoiceStatus: 'Chưa xuất',
            notes: finalItemNotes,
            parentId: parentPurchasingPlan?.id || sectionInPurchasing?.id,
          }, true);
      }
    }

    setName('');
    setStt('');
    setOcrIssueDraft('');
    setCustomSectionInput('');

    if (isSectionHeader) {
      // Đồng bộ section header sang Kế hoạch Vật tư
      const existingSection = materialPlans.find(
        m => m.projectCode === projectCode &&
             (String(m.notes || '').toLowerCase().includes('[section]') || /^[IVXLCDM]+$/i.test(String(m.stt || '').trim())) &&
             m.jobContent?.trim().toLowerCase() === name.trim().toLowerCase()
      );
      if (!existingSection) {
        await addMaterialPlan({
          projectCode,
          stt: taskStt,
          jobContent: name,
          unit: '',
          contractVolume: 0,
          progressStatus: 'Chưa thi công',
          orderedVolume: 0,
          orderedStatus: 'Chưa đặt hàng',
          supplyScope: 'unknown',
          notes: '[section]',
        });
        // Đồng bộ section header sang Mua hàng
        await addPurchasingPlan({
          projectCode,
          stt: taskStt,
          content: name,
          unit: '',
          volumeContract: 0,
          volumeOrder: 0,
          unitPrice: 0,
          vatRate: 10,
          vatAmount: 0,
          totalAmount: 0,
          prepayPercent: 0,
          prepayAmount: 0,
          remainingAmount: 0,
          orderStatus: 'Chưa đặt hàng',
          contractStatus: 'Chưa ký',
          invoiceStatus: 'Chưa xuất',
          notes: '[section]',
        });
      }
      setIsNewTaskModalOpen(false);
      setIsSectionHeader(false);
      setSectionSelect('default');
      triggerToast('Đã tạo Đầu mục lớn thành công!', 'success');
      return;
    }

    triggerToast(`Đã thêm \"${name}\" thành công!`, 'success');
    setIsNewTaskModalOpen(false);
    setIsSectionHeader(false);
    setSectionSelect('default');
  };

  const isMatchingProject = React.useCallback((taskProj?: string, targetProj?: string) => {
    if (!targetProj || targetProj === 'all') return true;
    if (!taskProj) return false;
    const tNorm = taskProj.trim().toLowerCase();
    const targetNorm = targetProj.trim().toLowerCase();
    return tNorm === targetNorm || tNorm.includes(targetNorm) || targetNorm.includes(tNorm);
  }, []);

  const tasksForColumnFilters = tasks.filter((t) => isMatchingProject(t.projectCode || t.projectName, effectiveProjectCode));
  const taskOptionsForProject = tasksForColumnFilters
    .filter((t) => !t.isSectionHeader)
    .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'vi'));
  const columnSections = Array.from(new Set(tasksForColumnFilters.map((t) => t.sectionName).filter((value): value is string => !!value && value.trim().length > 0))).sort((a, b) => a.localeCompare(b, 'vi'));
  const columnUnits = Array.from(new Set(tasksForColumnFilters.map((t) => t.unit).filter((value): value is string => !!value && value.trim().length > 0))).sort((a, b) => a.localeCompare(b, 'vi'));
  const columnPurchaseStatuses = Array.from(new Set(tasksForColumnFilters.map((t) => resolveEffectivePurchaseStatus(t)).filter((value): value is string => !!value && value.trim().length > 0))).sort((a, b) => a.localeCompare(b, 'vi'));
  const columnConstrStatuses = Array.from(new Set(tasksForColumnFilters.map((t) => t.constrStatus).filter((value): value is string => !!value && value.trim().length > 0))).sort((a, b) => a.localeCompare(b, 'vi'));

  // Filter Tasks by Project and visible table columns
  const displayTasks = React.useMemo(() => tasks.filter((t) => {
    const matchesProj = isMatchingProject(t.projectCode || t.projectName, effectiveProjectCode);
    const matchesTask = selectedTaskId === 'all' || t.id === selectedTaskId;

    // Column Filters
    const pct = Math.round((t.progress || 0) * 100);
    const matchesSection = filterSection === 'all' || t.sectionName === filterSection;
    const matchesUnit = filterUnit === 'all' || t.unit === filterUnit;
    const rawDate = String(t.dueDate || (t as any).startDate || t.createdAt || '').slice(0, 10);
    const matchesDateFrom = !filterDateFrom || (rawDate && rawDate >= filterDateFrom);
    const matchesDateTo = !filterDateTo || (rawDate && rawDate <= filterDateTo);
    const matchesDateRange = t.isSectionHeader || (matchesDateFrom && matchesDateTo);
        const matchesPurchase = filterPurchase === 'all' || resolveEffectivePurchaseStatus(t) === filterPurchase;
    const matchesConstr = filterConstr === 'all' || t.constrStatus === filterConstr;
    const currentUser = authStore?.user;
    const matchesAssign = assignFilter === 'all' || 
      (assignFilter === 'mine' && isUserTaskAssignee(currentUser, t, engineers)) ||
      (assignFilter === 'delegated' && isUserTaskAssigner(currentUser, t, engineers));
    const matchesSearch =
      t.name.toLowerCase().includes(deferredSearchTerm.toLowerCase()) ||
      (cleanIssue(t.issue) && cleanIssue(t.issue).toLowerCase().includes(deferredSearchTerm.toLowerCase())) ||
      (t.sectionName && t.sectionName.toLowerCase().includes(deferredSearchTerm.toLowerCase()));
    const urlStatus = searchParams.get('status');
    const matchesUrlStatus = !urlStatus || t.isSectionHeader || (() => {
      const done = isTaskActuallyDone(t);
      if (urlStatus === 'done') return done;
      if (done) return false;
      const over = !!t.dueDate && new Date(t.dueDate).getTime() < Date.now();
      if (urlStatus === 'overdue') return over;
      if (over) return false;
      const st = String(t.status || '').trim().toLowerCase();
      const working = st === 'chờ nghiệm thu' || st === 'review' || st === 'đang làm' || st === 'in_progress' || (!!t.progress && t.progress > 0);
      if (urlStatus === 'in_progress') return working;
      if (urlStatus === 'pending') return !working;
      return true;
    })();
    return (
      matchesUrlStatus &&
      matchesProj &&
      matchesTask &&
      matchesSection &&
      matchesUnit &&
      matchesDateRange &&
      matchesPurchase &&
      matchesConstr &&
      matchesAssign &&
      matchesSearch
    );
  }), [tasks, engineers, effectiveProjectCode, selectedTaskId, filterSection, filterUnit, filterDateFrom, filterDateTo, filterPurchase, filterConstr, assignFilter, deferredSearchTerm, searchParams]);

  const toRoman = (num: number): string => {
    const roman: Record<string, number> = {
      M: 1000, CM: 900, D: 500, CD: 400,
      C: 100, XC: 90, L: 50, XL: 40,
      X: 10, IX: 9, V: 5, IV: 4, I: 1
    };
    let str = '';
    for (let i of Object.keys(roman)) {
      let q = Math.floor(num / roman[i]);
      num -= q * roman[i];
      str += i.repeat(q);
    }
    return str;
  };

  const groupedTasks = React.useMemo(() => {
    const flattened: any[] = [];
    const map = new Map<string, any>();
    const roots: any[] = [];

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

    // Synthesize missing parent section headers if any child items exist (max 30 items)
    const sttSet = new Set(displayTasks.map(t => `${t.projectCode || ''}:::${String(t.stt || '').trim()}`));
    const coveredSections = new Set<string>();

    // Đăng ký các section name đã có sẵn trong displayTasks
    displayTasks.forEach(t => {
      if (isTaskSectionHeader(t)) {
        if (t.name) coveredSections.add(`${t.projectCode || ''}:::${t.name.trim().toLowerCase()}`);
        if (t.sectionName) coveredSections.add(`${t.projectCode || ''}:::${t.sectionName.trim().toLowerCase()}`);
      }
    });

    const missingParents: any[] = [];
    displayTasks.forEach(t => {
      if (missingParents.length >= 30) return;
      const stt = String(t.stt || '').trim();
      if (stt.includes('.')) {
        const parts = stt.split('.');
        parts.pop();
        const parentStt = parts.join('.');
        const parentKey = `${t.projectCode || ''}:::${parentStt}`;
        if (parentStt && !sttSet.has(parentKey)) {
          sttSet.add(parentKey);
          let synthName = '';
          const parentItem = tasks.find(d => d.projectCode === t.projectCode && String(d.stt || '').trim() === parentStt);
          if (parentItem && (parentItem.name || parentItem.sectionName)) {
            synthName = parentItem.name || parentItem.sectionName || '';
          } else if (t.sectionName && t.sectionName.trim()) {
            synthName = t.sectionName;
          } else {
            const siblingWithSection = tasks.find(d => d.projectCode === t.projectCode && (String(d.stt || '').startsWith(parentStt + '.') || String(d.stt || '').trim() === parentStt) && d.sectionName && d.sectionName.trim());
            if (siblingWithSection && siblingWithSection.sectionName && siblingWithSection.sectionName.trim()) {
              synthName = siblingWithSection.sectionName;
            } else {
              synthName = `HẠNG MỤC ${parentStt}`;
            }
          }

          if (synthName) {
            coveredSections.add(`${t.projectCode || ''}:::${synthName.trim().toLowerCase()}`);
          }
          if (t.sectionName) {
            coveredSections.add(`${t.projectCode || ''}:::${t.sectionName.trim().toLowerCase()}`);
          }

          missingParents.push({
            id: `synth_sec_${parentStt}`,
            stt: parentStt,
            name: synthName,
            projectCode: t.projectCode,
            projectName: t.projectName,
            isSectionHeader: true,
            sectionName: t.sectionName,
            parentId: t.parentId,
            volume: 0,
            unit: '',
            progress: 0,
            status: 'Chưa làm',
            purchaseStatus: '',
            constrStatus: '',
            isDone: false,
            notes: '[section]'
          });
        }
      }
    });

    // Synthesize section headers for any sectionName that has tasks but no explicit header
    const neededSections = new Map<string, any>();
    displayTasks.forEach(t => {
      if (!isTaskSectionHeader(t) && t.sectionName && t.sectionName.trim().length > 0) {
        const secKey = `${t.projectCode || ''}:::${t.sectionName.trim().toLowerCase()}`;
        if (!coveredSections.has(secKey) && !neededSections.has(secKey)) {
          // Kiểm tra xem đã có parent header tổng hợp nào cho task này chưa
          const taskStt = String(t.stt || '').trim();
          const parentStt = taskStt.includes('.') ? taskStt.split('.')[0] : '';
          const hasParentSttInMissing = parentStt && missingParents.some(p => p.projectCode === t.projectCode && p.stt === parentStt);
          if (hasParentSttInMissing) {
            // Đã có missingParent sinh ra với STT gốc (ví dụ 5) cho nhóm này -> Không sinh thêm header thứ 2
            return;
          }

          const romanMatch = extractLeadingRomanNumber(t.sectionName);
          const sttVal = romanMatch !== null ? toRoman(romanMatch) : '';
          neededSections.set(secKey, {
            id: `synth_section_${t.projectCode}_${t.sectionName}`,
            stt: sttVal,
            name: t.sectionName,
            projectCode: t.projectCode,
            projectName: t.projectName,
            isSectionHeader: true,
            sectionName: t.sectionName,
            volume: 0,
            unit: '',
            progress: 0,
            status: 'Chưa làm',
            purchaseStatus: '',
            constrStatus: '',
            isDone: false,
            notes: '[section]'
          });
        }
      }
    });

    const fullTasks = [...missingParents, ...Array.from(neededSections.values()), ...displayTasks].sort((a, b) => {
      const sttCmp = compareTaskStt(a.stt, b.stt);
      if (sttCmp !== 0) return sttCmp;
      const aIsSec = isTaskSectionHeader(a) ? 0 : 1;
      const bIsSec = isTaskSectionHeader(b) ? 0 : 1;
      if (aIsSec !== bIsSec) return aIsSec - bIsSec;
      return 0;
    });

    // Initialize map with all fullTasks
    fullTasks.forEach((t) => map.set(t.id, { ...t, children: [] }));

    const isMajorSection = (node: any) => {
      const stt = String(node?.stt || '').trim();
      const romanRegex = /^(I|II|III|IV|V|VI|VII|VIII|IX|X|XI|XII|XIII|XIV|XV|XVI|XVII|XVIII|XIX|XX)$/i;
      return /^[A-Z]{1,2}$/i.test(stt) || romanRegex.test(stt);
    };

    const orderMap = new Map<string, number>();
    fullTasks.forEach((t, i) => {
      let ord = i;
      const match = String(t.notes || '').match(/\[order:(\d+)\]/i);
      if (match) ord = parseInt(match[1], 10);
      orderMap.set(t.id, ord);
    });

    // Resolve parent globally for all tasks (strictly within same project)
    const resolveParentId = (item: any, idx: number) => {
      // 0. Major section is always root
      if (isMajorSection(item)) return undefined;

      const stt = String(item.stt || '').trim();

      // 1. Dotted STT hierarchy (find nearest preceding task in fullTasks with matching parentStt strictly within current section)
      if (stt.includes('.')) {
        const parts = stt.split('.');
        while (parts.length > 1) {
          parts.pop();
          const parentStt = parts.join('.');
          for (let j = idx - 1; j >= 0; j--) {
            const prev = fullTasks[j];
            if ((prev.projectCode || '') !== (item.projectCode || '')) continue;
            if (isMajorSection(prev)) break; // Do not cross major section boundary!
            if (String(prev.stt || '').trim() === parentStt) {
              return prev.id;
            }
          }
        }
      }

      // 2. Explicit parent task if valid and not conflicting
      if (item.parentId && item.parentId !== item.id && map.has(item.parentId)) {
        const parent = map.get(item.parentId);
        const itemRoot = stt.split('.')[0].toLowerCase();
        const parentRoot = String(parent?.stt || '').trim().split('.')[0].toLowerCase();
        const hasPrefixConflict = Boolean(itemRoot && parentRoot && itemRoot !== parentRoot);
        if ((parent?.projectCode || '') === (item.projectCode || '') && !hasPrefixConflict) {
          if (isMajorSection(parent)) return item.parentId;
          const isItemInt = /^\d+$/.test(stt);
          const isParentInt = /^\d+$/.test(String(parent?.stt || '').trim());
          if (!(isItemInt && isParentInt && stt !== parent?.stt)) {
            return item.parentId;
          }
        }
      }

      // 3. Match sectionName to an explicit section header in the same project
      if (!isTaskSectionHeader(item) && item.sectionName && item.sectionName.trim().length > 0) {
        const itemRoot = stt.split('.')[0].toLowerCase();
        const secHeader = fullTasks.find(x => {
          if ((x.projectCode || '') !== (item.projectCode || '') || x.id === item.id || !isTaskSectionHeader(x)) return false;
          const secRoot = String(x.stt || '').trim().split('.')[0].toLowerCase();
          if (itemRoot && secRoot && itemRoot !== secRoot) return false;
          return (
            x.name?.trim().toLowerCase() === item.sectionName.trim().toLowerCase() ||
            x.sectionName?.trim().toLowerCase() === item.sectionName.trim().toLowerCase() ||
            (x.stt && item.sectionName.trim().toLowerCase().startsWith(x.stt.trim().toLowerCase() + ' -')) ||
            (x.stt && item.sectionName.trim().toLowerCase().startsWith(x.stt.trim().toLowerCase() + '.'))
          );
        });
        if (secHeader && map.has(secHeader.id)) return secHeader.id;
      }

      // 4. Fallback to nearest preceding Major Section in same project (matching STT root prefix if present)
      const itemRootPrefix = String(item.stt || '').trim().split('.')[0].toLowerCase();
      for (let j = idx - 1; j >= 0; j--) {
        const prev = fullTasks[j];
        if ((prev.projectCode || '') === (item.projectCode || '') && isMajorSection(prev)) {
          const prevRootPrefix = String(prev.stt || '').trim().split('.')[0].toLowerCase();
          if (itemRootPrefix && prevRootPrefix && itemRootPrefix !== prevRootPrefix) {
            continue;
          }
          return prev.id;
        }
      }

      return undefined;
    };

    const parentOf = new Map<string, string>();
    fullTasks.forEach((t, idx) => {
      const resolvedParentId = resolveParentId(t, idx);
      if (resolvedParentId && resolvedParentId !== t.id && map.has(resolvedParentId)) {
        parentOf.set(t.id, resolvedParentId);
      }
    });

    // Break any parent-child cycles (e.g., A -> B -> A) so roots is never empty
    parentOf.forEach((_, nodeId) => {
      const seen = new Set<string>([nodeId]);
      let curr = parentOf.get(nodeId);
      while (curr) {
        if (seen.has(curr)) {
          parentOf.delete(nodeId);
          break;
        }
        seen.add(curr);
        curr = parentOf.get(curr);
      }
    });

    fullTasks.forEach((t) => {
      const resolvedParentId = parentOf.get(t.id);
      if (resolvedParentId && map.has(resolvedParentId)) {
        map.get(resolvedParentId)!.children.push(map.get(t.id));
      } else {
        roots.push(map.get(t.id));
      }
    });

    let currentSectionKey = '';

    const flattenTree = (nodes: any[], currentDepth: number = 0, prefix: string = '', visited = new Set<string>()) => {
      if (currentDepth > 15) return; // Safety guard: max 15 depth level to prevent OOM crash

      nodes.sort((a, b) => {
        const sttCompare = compareTaskStt(a.stt, b.stt);
        if (sttCompare !== 0) return sttCompare;
        const matchA = String(a.notes || '').match(/\[order:(\d+)\]/i);
        const matchB = String(b.notes || '').match(/\[order:(\d+)\]/i);
        if (matchA && matchB) {
          const ordA = parseInt(matchA[1], 10);
          const ordB = parseInt(matchB[1], 10);
          if (ordA !== ordB) return ordA - ordB;
        }
        return String(a.name || '').localeCompare(String(b.name || ''), 'vi', { numeric: true, sensitivity: 'base' });
      });

      nodes.forEach((node, idx) => {
        if (!node || !node.id || visited.has(node.id)) return;
        visited.add(node.id);

        const isSec = isTaskSectionHeader(node);
        if (isSec) {
          currentSectionKey = node.sectionName || node.name || '';
        }

        let displayDepth = currentDepth;
        if (currentDepth === 0 && !isSec && currentSectionKey !== '') {
          displayDepth = 1;
        }

        const currentNum = (idx + 1).toString();
        const computedStt = node.stt || (displayDepth === 1 ? currentNum : (displayDepth > 1 ? `${prefix}.${currentNum}` : currentNum));

        flattened.push({ 
          ...node, 
          isSectionHeader: isSec,
          depth: displayDepth, 
          computedStt, 
          _sectionKey: currentSectionKey || 'Khác' 
        });

        if (node.children && node.children.length > 0) {
          flattenTree(node.children, displayDepth + 1, computedStt, visited);
        }
      });
    };

    flattenTree(roots, 0, '');
    return flattened;
  }, [displayTasks]);

  const maxSttWidth = React.useMemo(() => {
    let maxLen = 3; // Minimum length 3 for "STT" header
    groupedTasks.forEach(t => {
      const rawVal = String((t as any).computedStt || t.stt || '').trim();
      const match = rawVal.match(/^[\d.]+/);
      const cleanVal = match ? match[0] : rawVal.split(/[\s\-]/)[0];
      const effectiveVal = cleanVal && cleanVal.length <= 8 ? cleanVal : cleanVal.slice(0, 7);
      if (effectiveVal.length > maxLen) maxLen = effectiveVal.length;
    });
    // Thu gọn vừa khít chữ số trên cả desktop và mobile, không bị rộng
    const calculated = Math.round(maxLen * 5.2 + 5);
    return Math.max(26, Math.min(45, calculated));
  }, [groupedTasks]);

  const uncollapsedTasks = React.useMemo(() => {
    return groupedTasks.filter((t) => {
      if (t.isSectionHeader) return true;
      return !collapsedSections.has(t._sectionKey || '');
    });
  }, [groupedTasks, collapsedSections]);

  const totalPureItems = groupedTasks.filter((t) => !t.isSectionHeader).length;
  const completedPureItems = groupedTasks.filter((t) => !t.isSectionHeader && (t.isDone || t.progress >= 1)).length;

  const NotificationButton: React.FC = () => {
    const notifications = useRealtimeStore(s => s.notifications);
    const markNotificationRead = useRealtimeStore(s => s.markNotificationRead);
    const clearNotifications = useRealtimeStore(s => s.clearNotifications);
    const [showNotifPopover, setShowNotifPopover] = React.useState(false);
    const unreadCount = notifications.filter((item) => !item.read).length;
    return (
      <div className="relative flex-shrink-0">
        <button
          onClick={() => setShowNotifPopover(!showNotifPopover)}
          className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-50 hover:text-primary transition-colors relative border border-slate-200"
        >
          <span className="material-symbols-outlined text-[20px]">notifications</span>
          {unreadCount > 0 && (
            <span className="absolute top-1.5 right-1.5 w-2.5 h-2.5 bg-red-500 rounded-full ring-2 ring-white"></span>
          )}
        </button>
        {showNotifPopover && (
          <div className="absolute top-full right-0 mt-2 w-72 bg-white rounded-xl shadow-xl border border-slate-200 overflow-hidden z-50">
            <div className="px-4 py-3 border-b border-slate-100 flex justify-between items-center bg-slate-50/50">
              <h3 className="font-bold text-sm text-slate-800">Thông báo</h3>
              <button onClick={clearNotifications} className="text-[11px] text-primary font-bold hover:underline">Xóa tất cả</button>
            </div>
            <div className="max-h-80 overflow-y-auto custom-scrollbar divide-y divide-slate-200">
              {notifications.length === 0 ? (
                <div className="p-6 text-center text-slate-500 text-xs">Không có thông báo nào</div>
              ) : (
                notifications.map(notification => {
                  const cleanMsg = String(notification.message || '').replace(/^\[([^\]]+)\]\s*/, (_m, code) => {
                    const matched = (projects || []).find(p => String(p.code || '').toLowerCase() === String(code || '').trim().toLowerCase());
                    return matched?.name && String(code).toUpperCase() !== 'COMPANY' ? `${matched.name} — ` : '';
                  });
                  return (
                  <div
                    key={notification.id}
                    onClick={() => markNotificationRead(notification.id)}
                    className={`p-3 text-xs hover:bg-slate-50 cursor-pointer flex gap-3 ${!notification.read ? 'bg-blue-50/50 font-medium' : 'opacity-70'}`}
                  >
                    <span className="material-symbols-outlined text-primary text-base flex-shrink-0">{notification.icon || 'info'}</span>
                    <div className="flex-1 min-w-0">
                      <div className="flex justify-between items-start gap-2 mb-0.5">
                        <span className="font-bold text-slate-800 truncate">{notification.title}</span>
                        <span className="text-[11px] text-slate-500 font-sans tabular-nums flex-shrink-0">{notification.timestamp}</span>
                      </div>
                      <p className="text-slate-600 leading-tight">{cleanMsg}</p>
                    </div>
                  </div>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="px-0 pt-0 pb-0 space-y-0 flex flex-col flex-1 overflow-hidden">
      {/* Hidden file input */}
      <input
        type="file"
        ref={fileInputRef}
        onChange={handleFileImport}
        accept=".xlsx,.xls,.csv,.pdf,.doc,.docx"
        className="hidden"
      />

      <section className="task-management-screen bg-white border-y border-r border-slate-200 shadow-xs flex flex-col flex-1 overflow-hidden">
      {/* Page Header (Only show if not nested) */}
        {!projectId && (
      <div className="sticky top-0 z-50 px-3 md:px-6 pr-28 md:pr-20 py-2 md:py-0 md:h-12 flex flex-col lg:flex-row justify-between lg:items-center border-b border-slate-200 bg-white shadow-sm relative no-drag-region electron-no-drag" style={{ WebkitAppRegion: "no-drag" } as any}>
        <div className="flex items-center justify-between w-full lg:w-auto h-8 md:h-auto mb-1 lg:mb-0">
          {selectedProjectFromUrl && (
            <button
              type="button"
              onClick={() => navigate('/projects')}
              className="relative z-50 ui-btn-icon rounded-lg border border-slate-200 bg-white text-slate-700 shadow-xs transition-all hover:bg-slate-100 active:scale-95 mr-2 no-drag-region electron-no-drag cursor-pointer" style={{ WebkitAppRegion: "no-drag" } as any}
              title="Quay lại tất cả dự án"
              aria-label="Quay lại tất cả dự án"
            >
              <span className="material-symbols-outlined text-base">arrow_back</span>
            </button>
          )}
          <div className="min-w-0 flex-1 flex items-center gap-2 flex-wrap sm:flex-nowrap">
            <h2 className="page-title text-base lg:text-lg font-extrabold text-slate-900 border-l-4 border-primary pl-2 whitespace-nowrap flex-shrink-0">Quản lý tiến độ công việc <span className="text-[11px] text-slate-500 font-sans tabular-nums font-normal tracking-normal lowercase ml-1">v1.1.88</span></h2>
            {selectedProjectFromUrl && (
              <div className="inline-flex min-w-0 items-center rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs font-bold text-slate-700">
                <span className="truncate">Dự án: {currentProject?.name || selectedProjectFromUrl}</span>
              </div>
            )}
          </div>
        </div>
      </div>
        )}

        {/* TOOLBAR BỘ LỌC */}
      <div className={`px-3 py-1.5 border-b border-slate-100 ${projectId ? 'md:hidden' : ''}`}>
        {/* Mobile Filter Row (Search + Buttons) */}
        <div className="flex md:hidden items-center justify-between gap-2 text-xs">
          <div className="relative flex-1 min-w-[140px]">
            <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500 text-sm">
              search
            </span>
            <input
              type="text"
              placeholder="Lọc theo tên công việc..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-7 pr-2 py-1 bg-slate-50 border border-slate-200 rounded-lg text-xs focus:ring-1 focus:ring-primary focus:bg-white focus:outline-none h-8"
            />
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              onClick={openNewSectionModal}
              title="Thêm đầu mục"
              className="h-8 w-8 rounded-md bg-[#002060] text-white flex items-center justify-center shrink-0 cursor-pointer active:opacity-90 transition-all shadow-2xs"
            >
              <span className="material-symbols-outlined text-base">add</span>
            </button>
            <ImportExportDropdown
              onExportExcel={() => handleExportFile('xlsx')}
              onExportCsv={() => handleExportFile('csv')}
              onExportPdf={() => handleExportFile('pdf')}
              onExportWord={() => handleExportFile('docx')}
              buttonClassName="!h-8 !px-2 rounded-md"
            />
          </div>
        </div>

        {/* Desktop Single-Row Filter Toolbar */}
        {(() => {
          const headerEl = projectId && typeof document !== 'undefined' ? document.getElementById('project-header-actions') : null;
          const isTabActive = typeof window !== 'undefined' && (window.location.pathname.includes('/tasks') || window.location.hash.includes('/tasks'));
          const toolbarEl = (
            <div className="hidden md:flex items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {!projectId && (
              <div className="flex items-center gap-1.5">
                <span className="text-slate-500 font-medium whitespace-nowrap text-[11px]">Dự án:</span>
                <CustomSelect
                  variant="toolbar"
                  value={selectedProjectCode}
                  onChange={(e) => {
                    setSelectedProjectCode(e.target.value);
                    setSelectedTaskId('all');
                  }}
                  className="max-w-[200px]"
                >
                  <option value="all">Tất cả dự án</option>
                  {projects.map((p) => {
                    const prio = p.priority === 'urgent' ? '[Cấp 1] ' : (p.priority === 'high' ? '[Cấp 2] ' : '');
                    return (
                      <option key={p.id || p.code} value={p.code}>
                        {prio}{p.name || p.code}
                      </option>
                    );
                  })}
                </CustomSelect>
              </div>
            )}

            {/* Nút Lọc gộp tất cả các cột */}
            <div className="relative shrink-0">
              {(() => {
                const activeCount = [
                  selectedTaskId !== 'all' ? selectedTaskId : '',
                  filterSection !== 'all' ? filterSection : '',
                  filterUnit !== 'all' ? filterUnit : '',
                  filterDateFrom,
                  filterDateTo,
                  filterPurchase !== 'all' ? filterPurchase : '',
                  filterConstr !== 'all' ? filterConstr : '',
                ].filter(Boolean).length;
                return (
                  <>
                    <button
                      type="button"
                      onClick={() => setShowFilterPopover((prev) => !prev)}
                      className={`h-7 px-2.5 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
                        activeCount > 0 || showFilterPopover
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

                    {showFilterPopover && (
                      <div className="fixed inset-0 z-40" onClick={() => setShowFilterPopover(false)} />
                    )}

                    {showFilterPopover && (
                      <div className="absolute left-0 top-full mt-1.5 w-[440px] max-w-[95vw] bg-white border border-slate-200 rounded-xl shadow-xl p-3.5 z-[100] space-y-3">
                        <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                          <span className="text-xs font-extrabold text-slate-800">Bộ lọc tiến độ</span>
                          {activeCount > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedTaskId('all');
                                setFilterSection('all');
                                setFilterUnit('all');
                                setFilterDateFrom('');
                                setFilterDateTo('');
                                setFilterPurchase('all');
                                setFilterConstr('all');
                              }}
                              className="text-[11px] font-bold text-rose-600 hover:underline cursor-pointer"
                            >
                              Xóa bộ lọc
                            </button>
                          )}
                        </div>

                        <div className="grid grid-cols-2 gap-2.5">
                          <div className="col-span-2">
                            <label className="block text-[11px] font-bold text-slate-500 mb-1">Công việc</label>
                            <CustomSelect
                              variant="toolbar"
                              value={selectedTaskId}
                              onChange={(e) => setSelectedTaskId(e.target.value)}
                              disabled={taskOptionsForProject.length === 0}
                              searchable={true}
                              className="w-full bg-slate-50 hover:bg-slate-100 text-slate-800"
                            >
                              <option value="all">
                                {effectiveProjectCode === 'all' ? 'Tất cả công việc' : 'Tất cả công việc trong dự án'}
                              </option>
                              {taskOptionsForProject.map((task) => (
                                <option key={task.id} value={task.id}>
                                  {task.stt ? `${task.stt} - ` : ''}{task.name}
                                </option>
                              ))}
                            </CustomSelect>
                          </div>

                          <div>
                            <label className="block text-[11px] font-bold text-slate-500 mb-1">Đầu mục</label>
                            <CustomSelect
                              variant="toolbar"
                              value={filterSection}
                              onChange={(e) => setFilterSection(e.target.value)}
                              searchable={true}
                              className="w-full bg-slate-50 hover:bg-slate-100 text-slate-800"
                            >
                              <option value="all">Tất cả</option>
                              {columnSections.map((value) => (
                                <option key={value} value={value}>{truncateText(value, 42)}</option>
                              ))}
                            </CustomSelect>
                          </div>

                          <div>
                            <label className="block text-[11px] font-bold text-slate-500 mb-1">ĐVT</label>
                            <CustomSelect
                              variant="toolbar"
                              value={filterUnit}
                              onChange={(e) => setFilterUnit(e.target.value)}
                              className="w-full bg-slate-50 hover:bg-slate-100 text-slate-800"
                            >
                              <option value="all">Tất cả</option>
                              {columnUnits.map((value) => (
                                <option key={value} value={value}>{value}</option>
                              ))}
                            </CustomSelect>
                          </div>

                          <div>
                            <label className="block text-[11px] font-bold text-slate-500 mb-1">TT Đặt hàng</label>
                            <CustomSelect
                              variant="toolbar"
                              value={filterPurchase}
                              onChange={(e) => setFilterPurchase(e.target.value)}
                              className="w-full bg-slate-50 hover:bg-slate-100 text-slate-800"
                            >
                              <option value="all">Tất cả</option>
                              {columnPurchaseStatuses.map((value) => (
                                <option key={value} value={value}>{value}</option>
                              ))}
                            </CustomSelect>
                          </div>

                          <div>
                            <label className="block text-[11px] font-bold text-slate-500 mb-1">TĐ Thi công</label>
                            <CustomSelect
                              variant="toolbar"
                              value={filterConstr}
                              onChange={(e) => setFilterConstr(e.target.value)}
                              className="w-full bg-slate-50 hover:bg-slate-100 text-slate-800"
                            >
                              <option value="all">Tất cả</option>
                              {columnConstrStatuses.map((value) => (
                                <option key={value} value={value}>{value}</option>
                              ))}
                            </CustomSelect>
                          </div>

                          <div className="col-span-2">
                            <label className="block text-[11px] font-bold text-slate-500 mb-1">Thời gian</label>
                            <div className="flex items-center gap-1.5 border border-transparent rounded-md px-2.5 h-8 bg-slate-50 overflow-hidden">
                              <span className="text-slate-500 text-[11px] shrink-0">Từ</span>
                              <input
                                type="date"
                                value={filterDateFrom}
                                onChange={(e) => setFilterDateFrom(e.target.value)}
                                className="bg-transparent border-none outline-none text-xs flex-1 min-w-0 w-full text-slate-700 cursor-pointer"
                              />
                              <span className="text-slate-300 shrink-0">|</span>
                              <span className="text-slate-500 text-[11px] shrink-0">Đến</span>
                              <input
                                type="date"
                                value={filterDateTo}
                                onChange={(e) => setFilterDateTo(e.target.value)}
                                className="bg-transparent border-none outline-none text-xs flex-1 min-w-0 w-full text-slate-700 cursor-pointer"
                              />
                            </div>
                          </div>
                        </div>
                      </div>
                    )}
                  </>
                );
              })()}
            </div>

            <div className="relative w-48 ml-1">
              <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500 text-sm">
                search
              </span>
              <input
                type="text"
                placeholder="Lọc theo tên công việc..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full pl-7 pr-2 py-1 bg-slate-50 border border-slate-200 rounded-lg text-xs focus:ring-1 focus:ring-primary focus:bg-white focus:outline-none h-7"
              />
            </div>
          </div>
          </div>
          );
          return headerEl && isTabActive ? createPortal(toolbarEl, headerEl) : toolbarEl;
        })()}

          {(() => {
            const actionContent = (
              <div className="flex items-center gap-1.5 shrink-0 self-start">
                <ImportExportDropdown
                  onExportExcel={() => handleExportFile('xlsx')}
                  onExportCsv={() => handleExportFile('csv')}
                  onExportPdf={() => handleExportFile('pdf')}
                  onExportWord={() => handleExportFile('docx')}
                  buttonClassName="!h-7 !px-2.5"
                />
                <button
                  onClick={openNewSectionModal}
                  title="Thêm đầu mục"
                  className="flex items-center justify-center gap-1 bg-primary text-white px-2.5 py-1 rounded text-[11px] font-bold hover:opacity-90 active:scale-95 shadow-xs whitespace-nowrap h-7"
                >
                  <span className="material-symbols-outlined text-base">add</span>
                  <span>Thêm đầu mục</span>
                </button>
              </div>
            );
            const headerEl = typeof document !== 'undefined' && window.innerWidth >= 768 ? document.getElementById('project-header-actions') : null;
            const isTabActive = typeof window !== 'undefined' && (window.location.pathname.includes('/tasks') || window.location.hash.includes('/tasks'));
            if (headerEl && isTabActive) {
              return createPortal(actionContent, headerEl);
            }
            return null;
          })()}
      </div>
      {/* Main Data View */}
      <PullToRefresh
        onRefresh={async () => {
          await fetchTasks(resolveProjectCode(projectId, projects) ?? (selectedProjectCode || undefined));
        }}
        className="border-t border-slate-200 flex flex-col flex-1 overflow-hidden"
      >
        {/* MOBILE SECTION-GROUPED TASK LIST (Master Spec Redesign) */}
        <div className="md:hidden flex-1 overflow-y-auto bg-slate-50 space-y-2 p-2 pb-[calc(6.5rem+env(safe-area-inset-bottom,0px))] md:pb-0 custom-scrollbar">
          {groupedTasks.length === 0 ? (
            isFetchingTasks ? (
              <div className="py-12 flex items-center justify-center gap-2.5 text-slate-500 bg-white rounded-lg border border-slate-200 shadow-2xs">
                <span
                  style={{ borderRadius: '9999px' }}
                  // allow-badge-border
                  className="w-5 h-5 border-2 border-[#002060] border-t-transparent rounded-full animate-spin shrink-0"
                />
                <span className="text-xs font-semibold">Đang tải dữ liệu...</span>
              </div>
            ) : (
              <div className="py-12 text-center text-slate-500 bg-white rounded-lg border border-slate-200 shadow-2xs">
                <span className="material-symbols-outlined text-4xl block mb-2 text-slate-300">
                  task_alt
                </span>
                <span className="text-xs font-medium">Không tìm thấy hạng mục nào phù hợp.</span>
              </div>
            )
          ) : (
            groupedTasks.map((t) => {
              if (t.isSectionHeader) {
                const isCollapsed = collapsedSections.has(t._sectionKey || '');
                const sectionChildCount = groupedTasks.filter(item => !item.isSectionHeader && item._sectionKey === t._sectionKey).length;

                return (
                  <div
                    key={t.id}
                    onClick={() => toggleSection(t._sectionKey || '')}
                    className="h-9 px-3 bg-[#F1F5F9] border border-slate-200 rounded-lg flex items-center justify-between font-bold text-xs text-primary cursor-pointer active:bg-slate-200 transition-colors select-none mt-2 first:mt-0"
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className={`material-symbols-outlined text-base transition-transform duration-200 ${isCollapsed ? '-rotate-90' : ''}`}>
                        expand_more
                      </span>
                      <span className="truncate">{formatSectionTitle(t.stt, t.name)}</span>
                    </div>
                    <span className="text-[11px] text-slate-500 font-sans tabular-nums shrink-0 ml-2">{sectionChildCount} việc</span>
                  </div>
                );
              }

              // Hide child tasks if parent section is collapsed
              if (collapsedSections.has(t._sectionKey || '')) return null;

              const pct = Math.round((t.progress || 0) * 100);
              const isFinished = t.isDone || pct >= 100;

              return (
                <div
                  key={t.id}
                  onClick={() => handleOpenEditModal(t)}
                  className="bg-white border border-slate-200 rounded-lg p-3 shadow-2xs space-y-2 active:scale-98 transition-all cursor-pointer relative"
                >
                  {/* Row 1: STT + Tên hạng mục + % Progress Badge */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2 min-w-0 flex-1">
                      <span className="font-sans tabular-nums font-bold text-xs text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded shrink-0">
                        {(t as any).computedStt || t.stt || '1.1'}
                      </span>
                      <h4 className="text-xs font-bold text-slate-900 leading-snug line-clamp-2" title={t.name}>
                        {t.name}
                      </h4>
                    </div>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSliderTask(t);
                        setSliderProgressVal(pct);
                      }}
                      // allow-badge-border
                      className={`px-2 py-0.5 rounded text-xs font-sans tabular-nums font-bold shrink-0 cursor-pointer active:scale-95 ${
                        isFinished
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          : pct > 0
                            ? 'bg-blue-50 text-primary border border-blue-200'
                            : 'bg-slate-100 text-slate-600 border border-slate-200'
                      }`}
                      title="Chạm để cập nhật tiến độ %"
                    >
                      {pct}%
                    </button>
                  </div>

                  {/* Row 2: Khối lượng & ĐVT */}
                  <div className="flex items-center gap-3 text-[11px] font-medium text-slate-600 font-sans tabular-nums bg-slate-50 p-1.5 rounded-lg border border-slate-100">
                    <span>KL: <b>{t.volume ? t.volume.toLocaleString('vi-VN') : '-'}</b></span>
                    <span>•</span>
                    <span>ĐVT: <b>{t.unit || '-'}</b></span>
                  </div>

                  {/* Row 3: Progress Bar + Status Dots */}
                  <div className="space-y-1">
                    <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          isFinished ? 'bg-emerald-500' : pct > 0 ? 'bg-primary' : 'bg-slate-300'
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[11px] font-medium text-slate-500">
                      <div className="flex items-center gap-1">
                        <span className={`w-1.5 h-1.5 rounded-full ${isFinished ? 'bg-emerald-500' : pct > 0 ? 'bg-primary' : 'bg-slate-400'}`} />
                        <span>{t.constrStatus || t.status || (isFinished ? 'Đã hoàn thành' : 'Đang thi công')}</span>
                      </div>
                      <div className="flex items-center gap-1">
                        <span className={`w-1.5 h-1.5 rounded-full ${resolveEffectivePurchaseStatus(t) === 'Đã có hàng' ? 'bg-emerald-500' : 'bg-slate-400'}`} />
                        <span>{resolveEffectivePurchaseStatus(t)}</span>
                      </div>
                    </div>
                  </div>

                  {/* Row 4: Assignee & Date Range */}
                  <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1 border-t border-slate-100">
                    <div className="flex items-center gap-1 truncate max-w-[160px]">
                      <span className="material-symbols-outlined text-sm text-slate-500">person</span>
                      <span className="truncate font-semibold text-slate-700">
                        {String(t.assignedEngineerName || '')
                          .split(',')
                          .map((p) => p.split('|')[0].trim())
                          .filter(Boolean)
                          .join(', ') || 'Chưa giao'}
                      </span>
                    </div>
                    <div className="flex items-center gap-1 font-sans tabular-nums text-[11px] shrink-0">
                      <span className="material-symbols-outlined text-xs text-slate-500">calendar_today</span>
                      <span>
                        {t.startDate ? t.startDate.split('-').reverse().slice(0, 2).join('/') : '—'}
                        {t.dueDate ? ` → ${t.dueDate.split('-').reverse().slice(0, 2).join('/')}` : ''}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* MOBILE INLINE PROGRESS SLIDER SHEET */}
        {sliderTask && (
          <div className="fixed inset-0 z-50 md:hidden flex flex-col justify-end">
            <div className="absolute inset-0 bg-slate-900/40" onClick={() => setSliderTask(null)} />
            <div className="relative bg-white rounded-t-2xl p-4 space-y-4 shadow-2xl z-10 border-t border-slate-200">
              <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                <div className="min-w-0 flex-1 pr-2">
                  <span className="font-sans tabular-nums text-xs font-bold text-slate-500 block">{sliderTask.stt}</span>
                  <h4 className="text-xs font-bold text-slate-900 truncate">{sliderTask.name}</h4>
                </div>
                <button type="button" onClick={() => setSliderTask(null)} className="p-1 text-slate-500 hover:text-slate-600">
                  <span className="material-symbols-outlined text-lg">close</span>
                </button>
              </div>

              {/* Slider & Number Input */}
              <div className="space-y-3 py-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-700">Cập nhật tiến độ (%):</span>
                  <div className="flex items-center gap-1">
                    <input
                      type="number"
                      min="0"
                      max="100"
                      value={sliderProgressVal}
                      onChange={(e) => setSliderProgressVal(Math.min(100, Math.max(0, Number(e.target.value) || 0)))}
                      className="w-16 h-8 border border-slate-200 rounded-lg text-center font-sans tabular-nums font-bold text-sm text-primary focus:outline-none focus:border-primary"
                    />
                    <span className="font-bold text-xs text-slate-600">%</span>
                  </div>
                </div>

                <input
                  type="range"
                  min="0"
                  max="100"
                  value={sliderProgressVal}
                  onChange={(e) => setSliderProgressVal(Number(e.target.value))}
                  className="w-full accent-primary h-2 bg-slate-200 rounded-lg cursor-pointer"
                />

                {/* Quick Preset Buttons */}
                <div className="grid grid-cols-5 gap-1.5 pt-1">
                  {[0, 25, 50, 75, 100].map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => setSliderProgressVal(v)}
                      className={`py-1.5 rounded-lg text-xs font-bold font-sans tabular-nums transition-colors cursor-pointer ${
                        sliderProgressVal === v
                          ? 'bg-primary text-white shadow-2xs'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      {v}%
                    </button>
                  ))}
                </div>
              </div>

              {/* Confirm Save Button */}
              <div className="pt-2 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSliderTask(null)}
                  className="flex-1 py-2.5 rounded-lg border border-slate-200 text-slate-600 font-bold text-xs hover:bg-slate-50 cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    if (sliderTask) {
                      const normVal = sliderProgressVal / 100;
                      const isDoneVal = sliderProgressVal >= 100;
                      try {
                        await updateTaskProgress(sliderTask.id, normVal, false, {
                          status: isDoneVal ? 'Chờ nghiệm thu' : (sliderProgressVal > 0 ? 'Đang làm' : 'Chưa làm'),
                          constrStatus: isDoneVal ? 'Chờ nghiệm thu' : (sliderProgressVal > 0 ? 'Đang thi công' : 'Chưa thi công')
                        });
                        triggerToast(`Đã cập nhật tiến độ ${sliderProgressVal}% cho "${sliderTask.name}"`, 'success');
                      } catch (err: any) {
                        triggerToast(err?.message || 'Không thể cập nhật tiến độ!', 'warning');
                      }
                    }
                    setSliderTask(null);
                  }}
                  className="flex-1 py-2.5 rounded-lg bg-primary text-white font-bold text-xs shadow-2xs cursor-pointer active:scale-95"
                >
                  Lưu thay đổi
                </button>
              </div>
            </div>
          </div>
        )}

        {/* DESKTOP 12-COLUMN TABLE */}
        <div
          onScroll={(e) => {
            if (tablePaginationMode === 'infinite') {
              const { scrollTop, scrollHeight, clientHeight } = e.currentTarget;
              if (scrollHeight - (scrollTop + clientHeight) < 350) {
                const totalRows = groupedTasks.filter(t => t.isSectionHeader || !collapsedSections.has(t._sectionKey || '')).length;
                setVisibleLimit(prev => (prev < totalRows ? Math.min(totalRows, prev + (tablePageSize || 25)) : prev));
              }
            }
          }}
          className="hidden md:block w-full overflow-x-auto overflow-y-auto flex-1 table-scrollbar custom-scrollbar"
        >
          {appViewMode === 'kanban' ? (
            <div className="p-3 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 bg-slate-50/70 min-h-[400px]">
              {[
                { key: 'todo', title: 'Chưa làm', match: (t: Task) => !isTaskActuallyDone(t) && t.status !== 'Đang làm' && t.status !== 'Chờ nghiệm thu' && t.status !== 'Chờ nhận việc' },
                { key: 'pending', title: 'Chờ nhận việc', match: (t: Task) => !isTaskActuallyDone(t) && t.status === 'Chờ nhận việc' },
                { key: 'doing', title: 'Đang làm / Chờ NT', match: (t: Task) => !isTaskActuallyDone(t) && (t.status === 'Đang làm' || t.status === 'Chờ nghiệm thu') },
                { key: 'done', title: 'Hoàn thành', match: (t: Task) => isTaskActuallyDone(t) },
              ].map(col => {
                const colTasks = groupedTasks.filter(t => !t.isSectionHeader && col.match(t));
                return (
                  <div key={col.key} className="bg-white rounded-lg border border-slate-200 flex flex-col max-h-[70vh]">
                    <div className="px-3 py-2 border-b border-slate-100 flex items-center justify-between bg-slate-50 rounded-t-lg">
                      <span className="text-xs font-bold text-slate-700">{col.title}</span>
                      <span className="text-[11px] font-bold px-1.5 py-0.5 rounded bg-slate-200 text-slate-700">{colTasks.length}</span>
                    </div>
                    <div className="p-2 space-y-2 overflow-y-auto flex-1">
                      {colTasks.map(t => (
                        <div
                          key={t.id}
                          onClick={() => setDiscussionTask(t)}
                          className="p-2.5 rounded border border-slate-200 hover:border-primary bg-white cursor-pointer transition-colors"
                        >
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <span className="text-[11px] font-bold text-slate-500 font-sans tabular-nums">{t.stt || '—'}</span>
                            <span className="text-[11px] font-bold text-primary">{Math.round((t.progress || 0) * 100)}%</span>
                          </div>
                          <div className="text-xs font-semibold text-slate-800 line-clamp-2 mb-1.5">{t.name}</div>
                          <div className="text-[11px] text-slate-500 truncate">{cleanStaffName(t.assignedEngineerName) || 'Chưa giao'}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (appViewMode === 'grid' || appViewMode === 'compact_grid') ? (
            <div className={`p-3 grid gap-3 ${appViewMode === 'compact_grid' ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4' : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'}`}>
              {groupedTasks.filter(t => !t.isSectionHeader).map(t => (
                <div
                  key={t.id}
                  onClick={() => setDiscussionTask(t)}
                  className="p-3 rounded-lg border border-slate-200 bg-white hover:border-primary cursor-pointer transition-colors"
                >
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="text-[11px] font-bold text-slate-500 font-sans tabular-nums">{t.stt || '—'}</span>
                    <span className="text-[11px] font-bold text-primary">{Math.round((t.progress || 0) * 100)}%</span>
                  </div>
                  <div className="text-xs font-bold text-slate-800 line-clamp-2 mb-2">{t.name}</div>
                  <div className="flex items-center justify-between text-[11px] text-slate-500">
                    <span className="truncate">{cleanStaffName(t.assignedEngineerName) || 'Chưa giao'}</span>
                    <span className="shrink-0">{t.constrStatus || t.status || 'Chưa làm'}</span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
          <table className="min-w-[1350px] w-full h-auto text-left border-collapse text-[11px] table-fixed align-top" style={{ "--stt-width": `${maxSttWidth}px` } as React.CSSProperties}>
            <colgroup>
              <col style={{ width: colWidths.col_stt }} />
              <col style={{ width: colWidths.col_content }} />
              <col style={{ width: colWidths.col_qty }} />
              <col style={{ width: colWidths.col_unit }} />
              <col style={{ width: colWidths.col_percent }} />
              <col style={{ width: colWidths.col_order_status }} />
              <col style={{ width: colWidths.col_progress }} />
               {(hasPermission(authStore.user, 'ASSIGN_TASKS') || tasks.some(task => isUserTaskAssignee(authStore.user, task, engineers))) && (
                <>
                  <col style={{ width: colWidths.col_assign }} />
                  <col style={{ width: Math.max(Number(colWidths.col_start_date || 0), 152) }} />
                  <col style={{ width: Math.max(Number(colWidths.col_deadline || 0), 120) }} />
                  <col style={{ width: colWidths.col_finish_date }} />
                </>
              )}
              <col style={{ width: colWidths.col_note }} />
              <col style={{ width: colWidths.col_updated_by }} />
            </colgroup>
            <thead className="sticky top-0 z-30 bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-500 uppercase">
              <tr>
                <th style={{ width: "var(--stt-width)", minWidth: "var(--stt-width)", maxWidth: "var(--stt-width)" }} className="relative py-2 px-0 bg-slate-50 text-center border-b border-r border-slate-200 whitespace-nowrap tracking-tighter">STT<ColumnResizeHandle onMouseDown={(e) => startTaskColResize('col_stt', e)} /></th>
                <th className="relative sticky left-0 z-30 py-2 px-2 min-w-[260px] bg-slate-50 border-b border-r border-slate-200 whitespace-normal shadow-[2px_0_5px_-2px_rgba(0,0,0,0.1)]">NỘI DUNG<ColumnResizeHandle onMouseDown={(e) => startTaskColResize('col_content', e)} /></th>
                <th className="relative py-2 px-0.5 w-[45px] text-center border-b border-r border-slate-200 whitespace-nowrap">KL<ColumnResizeHandle onMouseDown={(e) => startTaskColResize('col_qty', e)} /></th>
                <th className="relative py-2 px-0.5 w-[60px] min-w-[60px] text-center border-b border-r border-slate-200 whitespace-nowrap">ĐVT<ColumnResizeHandle onMouseDown={(e) => startTaskColResize('col_unit', e)} /></th>
                <th className="relative py-2 px-1 w-[52px] min-w-[52px] text-center border-b border-r border-slate-200 whitespace-nowrap">%<ColumnResizeHandle onMouseDown={(e) => startTaskColResize('col_percent', e)} /></th>
                <th className="relative py-2 px-2 w-[125px] min-w-[125px] text-center border-b border-r border-slate-200 whitespace-nowrap">TT ĐẶT HÀNG<ColumnResizeHandle onMouseDown={(e) => startTaskColResize('col_order_status', e)} /></th>
                <th className="relative py-2 px-2 w-[125px] min-w-[125px] text-center border-b border-r border-slate-200 whitespace-nowrap">TĐ THI CÔNG<ColumnResizeHandle onMouseDown={(e) => startTaskColResize('col_progress', e)} /></th>
                 {(hasPermission(authStore.user, 'ASSIGN_TASKS') || tasks.some(task => isUserTaskAssignee(authStore.user, task, engineers))) && (
                    <>
                      <th className="relative py-2 px-2 w-[165px] min-w-[165px] text-center border-b border-r border-slate-200 whitespace-nowrap">GIAO VIỆC<ColumnResizeHandle onMouseDown={(e) => startTaskColResize('col_assign', e)} /></th>
                      <th className="relative py-2 px-2.5 w-[152px] min-w-[152px] text-center border-b border-r border-slate-200 whitespace-nowrap">BẮT ĐẦU NHẬN VIỆC<ColumnResizeHandle onMouseDown={(e) => startTaskColResize('col_start_date', e)} /></th>
                      <th className="relative py-2 px-2 w-[120px] min-w-[120px] text-center border-b border-r border-slate-200 whitespace-nowrap">HẠN HOÀN THÀNH<ColumnResizeHandle onMouseDown={(e) => startTaskColResize('col_deadline', e)} /></th>
                      <th className="relative py-2 px-2 w-[110px] min-w-[110px] text-center border-b border-r border-slate-200 whitespace-nowrap">HOÀN THÀNH<ColumnResizeHandle onMouseDown={(e) => startTaskColResize('col_finish_date', e)} /></th>
                    </>
                  )}
                <th className="relative bg-slate-50 py-2 px-1 w-[90px] min-w-[85px] border-b border-r border-slate-200 whitespace-nowrap text-center">GHI CHÚ<ColumnResizeHandle onMouseDown={(e) => startTaskColResize('col_note', e)} /></th>
                <th className="relative py-2 px-1 w-[135px] border-b border-slate-200 whitespace-nowrap text-center">NGƯỜI CẬP NHẬT<ColumnResizeHandle onMouseDown={(e) => startTaskColResize('col_updated_by', e)} /></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 font-medium text-slate-700">
              {groupedTasks.length === 0 ? (
                isFetchingTasks ? (
                  <tr>
                    <td colSpan={8} className="p-8 text-center text-slate-500 whitespace-nowrap">
                      <div className="inline-flex items-center justify-center gap-2.5">
                        <span
                          style={{ borderRadius: '9999px' }}
                          // allow-badge-border
                  className="w-5 h-5 border-2 border-[#002060] border-t-transparent rounded-full animate-spin shrink-0"
                        />
                        <span className="text-xs font-semibold">Đang tải dữ liệu...</span>
                      </div>
                    </td>
                  </tr>
                ) : (
                  <tr><td colSpan={8} className="p-8 text-center text-slate-500 whitespace-nowrap">Không có hạng mục nào phù hợp với bộ lọc đã chọn</td></tr>
                )
              ) : (
                (() => {
                  const uncollapsedTasks = groupedTasks.filter((t) => {
                    if (t.isSectionHeader) return true;
                    return !collapsedSections.has(t._sectionKey || '');
                  });
                  if (tablePaginationMode === 'infinite') {
                    return uncollapsedTasks.slice(0, visibleLimit);
                  }
                  const effectivePageSize = tablePageSize || 25;
                  const start = (taskPage - 1) * effectivePageSize;
                  return uncollapsedTasks.slice(start, start + effectivePageSize);
                })().map((t, idx) => {
                  if (t.isSectionHeader) {
                    const isCollapsed = collapsedSections.has(t._sectionKey || '');
                    return (
                      <tr key={t.id} className="group bg-[#eff6ff] border-t-2 border-b border-blue-200 font-bold text-primary">
                        <td onClick={() => handleOpenEditModal(t)} style={{ width: "var(--stt-width)", minWidth: "var(--stt-width)", maxWidth: "var(--stt-width)" }} className="py-2 px-0 bg-[#eff6ff] border-r border-blue-200 text-center font-sans tabular-nums font-extrabold text-[11px] text-primary cursor-pointer hover:underline whitespace-nowrap tracking-tighter" title={String((t as any).computedStt || t.stt)}>{(t as any).computedStt || t.stt}</td>
                        <td className="sticky left-0 z-10 py-2 px-2 bg-[#eff6ff] uppercase tracking-tight font-extrabold text-xs text-primary border-r border-blue-200 min-w-[260px] shadow-[2px_0_5px_-2px_rgba(0,0,0,0.1)] relative">
                          <div className="flex items-center gap-1.5 min-w-0 w-full">
                            <button
                              onClick={(e) => { e.stopPropagation(); toggleSection(t._sectionKey || ''); }}
                              className="flex-shrink-0 w-4 h-4 flex items-center justify-center rounded hover:bg-blue-200 transition-colors"
                              title={isCollapsed ? 'Mở rộng đầu mục' : 'Thu gọn đầu mục'}
                            >
                              <span className={`material-symbols-outlined text-[15px] text-primary transition-transform duration-200 ${isCollapsed ? '-rotate-90' : ''}`}>expand_more</span>
                            </button>
                            <span className="material-symbols-outlined text-[15px] flex-shrink-0">{isCollapsed ? 'folder' : 'folder_open'}</span>
                            <span onClick={() => handleOpenEditModal(t)} className="cursor-pointer hover:underline flex-1 min-w-0 whitespace-normal break-words leading-tight" title={t.name}>
                              {formatSectionTitle(t.stt, t.name)}
                            </span>
                            <div className="shrink-0 flex items-center gap-1 pl-1.5 pr-1 py-0.5 md:absolute md:right-1.5 md:top-1/2 md:-translate-y-1/2 md:z-20 md:bg-[#eff6ff]/95 md:rounded md:shadow-[-6px_0_10px_-2px_rgba(239,246,255,0.95)] md:opacity-0 md:group-hover:opacity-100 md:pointer-events-none md:group-hover:pointer-events-auto transition-opacity">
                              {hasPermission(authStore.user, 'ASSIGN_TASKS') && (
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setAssigningTask(null);
                                    setBulkAssignSection({
                                      sectionKey: t._sectionKey || '',
                                      sectionName: t.name,
                                      projectCode: t.projectCode
                                    });
                                    setAssignNote('');
                                    setAssigningUserIds([]);
                                  }}
                                  className="px-1.5 py-0.5 rounded bg-primary text-white hover:bg-primary/90 text-[11px] font-bold transition-all inline-flex items-center gap-0.5 shadow-xs cursor-pointer whitespace-nowrap"
                                  title="Giao toàn bộ công việc trong đầu mục này"
                                >
                                  <span className="material-symbols-outlined text-[12px]">assignment_ind</span>
                                  <span>Giao hàng loạt</span>
                                </button>
                              )}
                              <button onClick={(e) => { e.stopPropagation(); handleAddSubtask(t); }} className="p-0.5 rounded text-blue-400 hover:text-blue-700 hover:bg-blue-100 transition-all inline-flex items-center" title="Thêm mục con"><span className="material-symbols-outlined text-[14px]">add_circle</span></button>
                              <button onClick={(e) => { e.stopPropagation(); confirmDeleteTask(t); }} className="p-0.5 rounded text-slate-500 hover:text-red-600 hover:bg-red-100 transition-all inline-flex items-center" title="Xoá"><span className="material-symbols-outlined text-[14px]">delete</span></button>
                            </div>
                          </div>
                        </td>
                         <td colSpan={(hasPermission(authStore.user, 'ASSIGN_TASKS') || tasks.some(task => isUserTaskAssignee(authStore.user, task, engineers))) ? 11 : 7} className="bg-blue-50/90 py-2 px-2 text-slate-500 truncate text-[11px]" title={cleanNotes(t.notes)}>
                          {cleanNotes(t.notes)}
                        </td>
                      </tr>
                    );
                  }
                  const pct = Math.round((t.progress || 0) * 100);
                  const isFinished = t.isDone || pct >= 100;
                  const depth = (t as any).depth || 0;
                  const paddingLeft = depth > 1 ? `${(depth - 1) * 0.4}rem` : '0';
                  
                  let rowBg = 'bg-white';
                  let stickyBg = 'bg-white';
                  let fontStyle = "font-medium text-slate-800 text-[12px] leading-snug";
                  let sttStyle = "font-bold text-slate-500 text-xs";
                  
                  if (depth === 1) {
                    rowBg = "bg-white";
                    stickyBg = "bg-white";
                    fontStyle = "font-semibold text-slate-900 text-[12px] leading-snug";
                    sttStyle = "font-bold text-slate-600 text-xs";
                  } else if (depth === 2) {
                    fontStyle = "font-medium text-slate-800 text-[12px] leading-snug";
                    sttStyle = "font-semibold text-slate-500 text-[11px]";
                  } else if (depth >= 3) {
                    fontStyle = "font-normal text-slate-700 text-xs leading-snug";
                    sttStyle = "font-medium text-slate-500 text-[11px]";
                  }
                  
                  if (cleanIssue(t.issue)) {
                    rowBg = 'bg-amber-50/50';
                    stickyBg = 'bg-[#fffbeb]';
                  } else if (isFinished) {
                    rowBg = 'bg-emerald-50/40';
                    stickyBg = 'bg-[#ecfdf5]';
                  }
                  
                  const isHighlighted = isHighlightActive && (
                    (highlightTaskId && t.id === highlightTaskId) ||
                    (highlightKeyword && (
                      t.name?.toLowerCase().includes(highlightKeyword.toLowerCase().trim()) ||
                      highlightKeyword.toLowerCase().trim().includes(t.name?.toLowerCase().trim() || '__no_task_name__') ||
                      t.stt?.toLowerCase() === highlightKeyword.toLowerCase() ||
                      (t as any).computedStt?.toString().toLowerCase() === highlightKeyword.toLowerCase()
                    ))
                  );

                  // Parse danh sách người đảm nhiệm (hỗ trợ cả assignedEngineerName format 'name1, name2|id1,id2', tag [ASSIGNED_USERS:...], và assignedEngineerId)
                  let parsedIds: string[] = [];
                  let parsedNames: string[] = [];

                  if (t.assignedEngineerName && t.assignedEngineerName.includes('|')) {
                    const parts = t.assignedEngineerName.split('|');
                    parsedNames = (parts[0] || '').split(',').map((s: string) => s.trim()).filter(Boolean);
                    parsedIds = (parts[1] || '').split(',').map((s: string) => s.trim()).filter(Boolean);
                  } else if (t.notes && t.notes.includes('[ASSIGNED_USERS:')) {
                    const match = t.notes.match(/\[ASSIGNED_USERS:([^\]]+)\]/i);
                    if (match) {
                      const parts = match[1].split(':::');
                      parsedIds = (parts[0] || '').split(',').map((s: string) => s.trim()).filter(Boolean);
                      parsedNames = (parts[1] || '').split(',').map((s: string) => s.trim()).filter(Boolean);
                    }
                  }

                  if (parsedIds.length === 0 && t.assignedEngineerId) {
                    parsedIds = String(t.assignedEngineerId).split(',').map((s: string) => s.trim()).filter(Boolean);
                  }
                  if (parsedNames.length === 0 && t.assignedEngineerName && !t.assignedEngineerName.includes('|')) {
                    parsedNames = String(t.assignedEngineerName).split(',').map((s: string) => s.trim()).filter(Boolean);
                  }

                  const resolveEngineerLabel = (value: string) => {
                    const engineer = engineers.find((item) => item.id === value || item.name === value || (item as any).username === value);
                    const looksLikeUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
                    return engineer?.name || (looksLikeUuid ? 'Chưa xác định nhân sự' : value);
                  };

                  const resolvedAssignedNames: string[] = [];
                  if (parsedIds.length > 0) {
                    parsedIds.forEach((id, idx) => {
                      const resolved = resolveEngineerLabel(id);
                      if (resolved && resolved !== 'Chưa xác định nhân sự') {
                        resolvedAssignedNames.push(resolved);
                      } else if (parsedNames[idx]) {
                        resolvedAssignedNames.push(parsedNames[idx]);
                      } else if (resolved) {
                        resolvedAssignedNames.push(resolved);
                      }
                    });
                  } else if (parsedNames.length > 0) {
                    parsedNames.forEach(n => resolvedAssignedNames.push(resolveEngineerLabel(n)));
                  }

                  const hasAssignment = parsedIds.length > 0 || resolvedAssignedNames.length > 0;

                  const rowClass = `group hover:bg-slate-100 transition-colors border-b border-slate-50 ${isHighlighted ? 'highlighted-task-row system-row-highlighted' : rowBg}`;

                  return (
                    <tr key={t.id} className={rowClass} onDoubleClick={() => handleOpenEditModal(t)} onTouchEnd={doubleTapTouch(() => handleOpenEditModal(t))}>
                      <td style={{ width: "var(--stt-width)", minWidth: "var(--stt-width)", maxWidth: "var(--stt-width)" }} className={`py-1.5 px-0 ${stickyBg} group-hover:bg-slate-100 border-r border-slate-200 font-sans tabular-nums text-center whitespace-nowrap tracking-tighter text-[11px] ${sttStyle}`}>
                        {editingCell?.id === t.id && editingCell?.field === 'stt' ? (
                          <input type="text" value={tempValue} onChange={(e) => setTempValue(e.target.value)} onBlur={() => saveEditing(t)} onKeyDown={(e) => { if (e.key === 'Enter') saveEditing(t); if (e.key === 'Escape') setEditingCell(null); }} autoFocus className="w-full text-center border rounded px-0 py-0.5 bg-white text-slate-900 font-bold focus:outline-primary text-[11px]" />
                        ) : (
                          <span onClick={() => startEditing(t.id, 'stt', (t as any).computedStt || t.stt)} className="cursor-pointer hover:bg-slate-200/50 block w-full px-0 whitespace-nowrap tracking-tighter text-center" title={String((t as any).computedStt || t.stt || idx + 1)}>{(t as any).computedStt || t.stt || idx + 1}</span>
                        )}
                      </td>
                      <td className={`sticky left-0 z-10 py-1.5 px-2 ${stickyBg} group-hover:bg-slate-100 border-r border-slate-200 whitespace-normal break-words ${fontStyle} shadow-[2px_0_5px_-2px_rgba(0,0,0,0.1)] relative`} title={t.name}>
                        {editingCell?.id === t.id && editingCell?.field === 'name' ? (
                          <input type="text" value={tempValue} onChange={(e) => setTempValue(e.target.value)} onBlur={() => saveEditing(t)} onKeyDown={(e) => { if (e.key === 'Enter') saveEditing(t); if (e.key === 'Escape') setEditingCell(null); }} autoFocus className="w-full border rounded px-1 py-0.5 bg-white text-slate-900 focus:outline-primary text-[12px] font-medium" />
                        ) : (
                          <div style={{ paddingLeft }} className="flex flex-col gap-0.5">
                            <div className="flex items-center gap-1 min-w-0 w-full">
                              {depth > 1 && <span className="material-symbols-outlined text-[12px] text-slate-500 flex-shrink-0">subdirectory_arrow_right</span>}
                              <span onClick={() => startEditing(t.id, 'name', t.name)} className="flex-1 min-w-0 cursor-pointer hover:underline hover:text-blue-600 block break-words leading-snug">{t.name}</span>
                              <div className="absolute right-1.5 top-1/2 -translate-y-1/2 flex md:hidden md:group-hover:flex items-center gap-0.5 bg-white/95 group-hover:bg-slate-100/95 pl-2 py-0.5 shadow-[-6px_0_10px_-2px_rgba(241,245,249,0.9)] z-20">
                                <button onClick={(e) => { e.stopPropagation(); handleAddSubtask(t); }} className="p-0.5 rounded text-slate-500 hover:text-blue-600 hover:bg-slate-200 transition-all inline-flex items-center" title="Thêm mục con"><span className="material-symbols-outlined text-[13px]">add_circle</span></button>
                                <button onClick={(e) => { e.stopPropagation(); confirmDeleteTask(t); }} className="p-0.5 rounded text-slate-500 hover:text-red-600 hover:bg-red-100 transition-all inline-flex items-center" title="Xoá"><span className="material-symbols-outlined text-[13px]">delete</span></button>
                              </div>
                            </div>
                            {(() => {
                              const latestDisc = getLatestDiscussion(t.notes, t.issue);
                              if (t.status !== 'Có thắc mắc' && !latestDisc && !t.issue) return null;
                              // Bỏ qua nếu nội dung là các tag kỹ thuật ẩn
                              const rawContent = latestDisc?.content || t.issue || '';
                              if (rawContent.includes('[tech-status:') || rawContent.includes('[FOLLOWERS:') || rawContent.includes('[ASSIGNER:')) return null;
                              const isQuestion = t.status === 'Có thắc mắc' || (latestDisc && (latestDisc.type === 'question' || latestDisc.senderRole === 'Người nhận việc')) || Boolean(t.issue);
                              const fileDesc = latestDisc?.fileType === 'image' 
                                ? 'Đã đính kèm hình ảnh' 
                                : (latestDisc?.fileName ? `Đính kèm tệp: ${latestDisc.fileName}` : (latestDisc?.fileUrl ? 'Đã đính kèm tệp tin' : ''));
                              const displayContent = rawContent || fileDesc || 'Cần làm rõ yêu cầu công việc';
                              return (
                                <div 
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setDiscussionTask(t);
                                  }}
                                  className="mt-0.5 p-1 bg-white hover:bg-slate-50 border border-slate-200 rounded text-[11px] text-slate-800 font-normal flex items-center gap-1 cursor-pointer shadow-2xs transition-colors"
                                  title="Nhấn để xem chi tiết thắc mắc / trao đổi và phản hồi"
                                >
                                  <span className="material-symbols-outlined text-[13px] text-amber-600 shrink-0">{isQuestion ? 'help_center' : (latestDisc?.fileUrl ? 'attach_file' : 'forum')}</span>
                                  <span className="truncate">
                                    <strong className="text-amber-800">{isQuestion ? 'Thắc mắc:' : 'Trao đổi:'}</strong> {displayContent}
                                  </span>
                                </div>
                              );
                            })()}
                          </div>
                        )}
                      </td>
                      <td className="py-1.5 px-1 text-center font-sans tabular-nums font-semibold text-slate-900 whitespace-nowrap border-r border-slate-200">
                        {editingCell?.id === t.id && editingCell?.field === 'volume' ? (
                          <input type="number" step="any" value={tempValue} onChange={(e) => setTempValue(e.target.value)} onBlur={() => saveEditing(t)} onKeyDown={(e) => { if (e.key === 'Enter') saveEditing(t); if (e.key === 'Escape') setEditingCell(null); }} autoFocus className="w-full text-center border rounded px-0.5 py-0.5 bg-white text-slate-900 font-bold focus:outline-primary text-[11px]" />
                        ) : (
                          <span onClick={() => startEditing(t.id, 'volume', t.volume)} className="cursor-pointer hover:text-blue-600 hover:bg-slate-100 block w-full px-1">{t.volume ? t.volume.toLocaleString('vi-VN') : '-'}</span>
                        )}
                      </td>
                      <td className="py-1.5 px-1 text-center font-sans tabular-nums text-slate-500 whitespace-normal break-words leading-tight border-r border-slate-200">
                        {editingCell?.id === t.id && editingCell?.field === 'unit' ? (
                          <input type="text" value={tempValue} onChange={(e) => setTempValue(e.target.value)} onBlur={() => saveEditing(t)} onKeyDown={(e) => { if (e.key === 'Enter') saveEditing(t); if (e.key === 'Escape') setEditingCell(null); }} autoFocus className="w-full text-center border rounded px-0.5 py-0.5 bg-white text-slate-900 focus:outline-primary text-[11px]" />
                        ) : (
                          <span onClick={() => startEditing(t.id, 'unit', t.unit)} className="cursor-pointer hover:bg-slate-100 block w-full">{t.unit || '-'}</span>
                        )}
                      </td>
                      <td className="py-1.5 px-1.5 text-center whitespace-nowrap border-r border-slate-200">
                        {editingCell?.id === t.id && editingCell?.field === 'progress' ? (
                          <input
                            type="number"
                            min="0"
                            max="100"
                            step="1"
                            value={tempValue}
                            onChange={(e) => setTempValue(e.target.value)}
                            onBlur={() => saveEditing(t)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') saveEditing(t);
                              if (e.key === 'Escape') setEditingCell(null);
                            }}
                            autoFocus
                            className="w-full text-center border border-primary rounded px-0 py-0.5 bg-white text-slate-900 font-bold focus:outline-primary text-[11px]"
                          />
                        ) : (
                          <span
                            onClick={() => startEditing(t.id, 'progress', t.progress)}
                            title="Nhấp chuột để chỉnh sửa tiến độ (%)"
                            className={'inline-flex min-w-[38px] items-center justify-center px-1 py-0.5 font-sans tabular-nums font-bold text-[11px] cursor-pointer hover:underline transition-all ' + (isFinished ? 'text-emerald-700' : pct > 0 ? 'text-blue-700' : 'text-slate-600')}
                          >
                            {pct}%
                          </span>
                        )}
                      </td>
                      <td className="py-1.5 px-2 text-center whitespace-nowrap border-r border-slate-200">
                        {(() => {
                          const effectivePurchase = resolveEffectivePurchaseStatus(t);
                          return (
                            <span title="Tự động đồng bộ từ tab Vật tư và Chi phí" className={`inline-block w-full max-w-[110px] rounded px-1 py-0.5 text-[11px] font-bold text-center whitespace-nowrap leading-snug ${getStatusColorStyle(effectivePurchase)}`}>
                              {effectivePurchase}
                            </span>
                          );
                        })()}
                      </td>
                      <td className="py-1.5 px-2 text-center whitespace-nowrap border-r border-slate-200">
                        {canApproveTask(authStore.user, t) ? (
                          <button 
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleApproveTask(t);
                            }}
                            title="Nhấn để nghiệm thu hoàn thành ngay (hoặc bấm Nghiệm thu / Từ chối ở cột Giao việc)" 
                            className="inline-flex items-center justify-center gap-1 w-full max-w-[115px] rounded border border-purple-300 bg-white hover:bg-purple-600 hover:text-white px-1.5 py-0.5 text-[11px] font-bold text-purple-700 text-center whitespace-nowrap leading-snug cursor-pointer shadow-2xs transition-all"
                          >
                            <span className="material-symbols-outlined text-[13px]">verified</span>
                            Chờ nghiệm thu
                          </button>
                        ) : (
                          <span 
                            title="Tiến độ thi công (được cập nhật theo tiến độ báo cáo và nghiệm thu công việc)" 
                            className={`inline-block w-full max-w-[110px] rounded px-1 py-0.5 text-[11px] font-bold text-center whitespace-nowrap leading-snug ${getStatusColorStyle(t.constrStatus || t.status || "Chưa thi công")}`}
                          >
                            {t.constrStatus || t.status || "Chưa thi công"}
                          </span>
                        )}
                      </td>
                       {(hasPermission(authStore.user, 'ASSIGN_TASKS') || isUserTaskAssignee(authStore.user, t, engineers)) && (
                          <td 
                            className="py-1.5 px-1.5 text-center whitespace-nowrap border-r border-slate-200 transition-colors cursor-pointer hover:bg-slate-50 overflow-hidden"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (hasAssignment) {
                                setDiscussionTask(t);
                              } else if (hasPermission(authStore.user, 'ASSIGN_TASKS')) {
                                openAssignModal(t);
                              }
                            }}
                          >
                          <div className="flex flex-col gap-1 items-center justify-center pointer-events-auto w-full max-w-full">
                            {hasAssignment ? (
                              <div className="flex items-center justify-center gap-1 w-full max-w-[155px]">
                                <div
                                  onClick={(e) => { e.stopPropagation(); setDiscussionTask(t); }}
                                  className="flex-1 min-w-0 flex flex-col items-center cursor-pointer group/name"
                                  title="Nhấn để mở Trao đổi & Hướng dẫn công việc"
                                >
                                  {resolvedAssignedNames.map((name: string, i: number) => (
                                    <span key={i} className="text-[11px] font-bold text-blue-700 group-hover/name:text-blue-900 truncate w-full max-w-[125px] flex items-center justify-center gap-0.5 transition-colors">
                                      <span className="material-symbols-outlined text-[12px] text-blue-600">chat</span>
                                      <span className="truncate">{name.trim()}</span>
                                    </span>
                                  ))}
                                </div>
                                {hasPermission(authStore.user, 'ASSIGN_TASKS') && (
                                  <button
                                    type="button"
                                    onClick={(e) => { e.stopPropagation(); openAssignModal(t); }}
                                    className="p-0.5 rounded hover:bg-slate-200 text-slate-500 hover:text-primary transition-colors cursor-pointer shrink-0"
                                    title="Đổi người phụ trách / Phân công lại"
                                  >
                                    <span className="material-symbols-outlined text-[13px]">edit</span>
                                  </button>
                                )}
                              </div>
                            ) : (() => {
                              const readiness = isTaskReadyForAssignment(
                                {
                                  ...t,
                                  purchaseStatus: resolveEffectivePurchaseStatus(t),
                                  techSpecStatus: resolveEffectiveTechSpecStatus(t) || t.techSpecStatus,
                                },
                                materialPlans
                              );
                              if (!readiness.ready) {
                                return (
                                  <span className="text-[11px] font-semibold text-amber-700 truncate w-full max-w-[130px] block leading-tight" title={readiness.reason}>
                                    Chưa đủ ĐK giao
                                  </span>
                                );
                              }
                              return (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (hasPermission(authStore.user, 'ASSIGN_TASKS')) openAssignModal(t);
                                  }}
                                  className="text-[11px] text-slate-500 font-medium hover:text-primary transition-colors cursor-pointer"
                                  title="Giao việc cho nhân viên"
                                >
                                  + Giao việc
                                </button>
                              );
                            })()}

                            {t.status === 'Có thắc mắc' && (
                              <button 
                                onClick={(e) => { e.stopPropagation(); setDiscussionTask(t); }} 
                                className="text-[11px] bg-amber-500 hover:bg-amber-600 text-white px-2 py-0.5 rounded shadow-xs w-full max-w-[155px] flex items-center justify-center gap-0.5 font-bold animate-pulse cursor-pointer"
                                title="Xem thắc mắc của nhân sự và phản hồi"
                              >
                                <span className="material-symbols-outlined text-[11px]">question_answer</span>
                                Xem thắc mắc
                              </button>
                            )}
                            
                            {isUserTaskAssignee(authStore.user, t, engineers) && 
                              !t.isDone && 
                              (t.progress ?? 0) < 1 && 
                              t.constrStatus !== 'Đã hoàn thành' && 
                              t.status !== 'Hoàn thành' && 
                              (t.status === 'Chờ nhận việc' || t.status === 'Có thắc mắc' || (t.status === 'Chưa làm' && t.assignedEngineerId)) && (
                              <div className="flex items-center justify-center gap-1 w-full max-w-[155px]">
                                <button onClick={(e) => { e.stopPropagation(); handleAcceptTask(t); }} className="text-[11px] bg-emerald-500 hover:bg-emerald-600 text-white px-1.5 py-0.5 rounded shadow-xs flex-1 font-bold cursor-pointer whitespace-nowrap text-center">Nhận việc</button>
                                <button onClick={(e) => { e.stopPropagation(); setDiscussionTask(t); }} className="text-[11px] bg-amber-500 hover:bg-amber-600 text-white px-1.5 py-0.5 rounded shadow-xs flex-1 font-bold cursor-pointer whitespace-nowrap text-center">Thắc mắc</button>
                              </div>
                            )}
                            {isUserTaskAssignee(authStore.user, t, engineers) && 
                              !t.isDone && 
                              (t.progress ?? 0) < 1 && 
                              t.constrStatus !== 'Đã hoàn thành' && 
                              t.status === 'Đang làm' && (
                              <div className="flex items-center justify-center gap-1 w-full max-w-[155px]">
                                <button 
                                  onClick={(e) => { e.stopPropagation(); setDiscussionTask(t); }} 
                                  className="text-[11px] bg-amber-500 hover:bg-amber-600 text-white px-1.5 py-0.5 rounded shadow-xs font-bold cursor-pointer whitespace-nowrap flex items-center justify-center gap-0.5 shrink-0"
                                  title="Trao đổi hoặc gửi thắc mắc khi đang làm việc"
                                >
                                  <span className="material-symbols-outlined text-[11px]">chat</span>
                                  Trao đổi
                                </button>
                                <button 
                                  onClick={(e) => { e.stopPropagation(); handleReportDone(t); }} 
                                  className="text-[11px] bg-blue-500 hover:bg-blue-600 text-white px-1.5 py-0.5 rounded shadow-xs flex-1 font-bold cursor-pointer whitespace-nowrap text-center"
                                  title="Báo cáo hoàn thành công việc"
                                >
                                  Báo cáo xong
                                </button>
                              </div>
                            )}
                            {canApproveTask(authStore.user, t) && (
                              <div className="grid grid-cols-2 gap-1 w-full max-w-[155px]">
                                <button onClick={(e) => { e.stopPropagation(); handleApproveTask(t); }} className="text-[11px] bg-purple-600 hover:bg-purple-700 text-white px-1 py-0.5 rounded shadow-xs min-w-0 font-bold flex items-center justify-center gap-0.5 animate-pulse cursor-pointer whitespace-nowrap" title="Nghiệm thu hoàn thành công việc">
                                  Nghiệm thu
                                </button>
                                <button onClick={(e) => { e.stopPropagation(); setDiscussionTask(t); }} className="text-[11px] bg-rose-500 hover:bg-rose-600 text-white px-1 py-0.5 rounded shadow-xs min-w-0 font-bold flex items-center justify-center gap-0.5 cursor-pointer whitespace-nowrap" title="Từ chối nghiệm thu và yêu cầu thực hiện lại">
                                  Từ chối
                                </button>
                              </div>
                            )}

                          </div>
                        </td>
                      )}
                      {(hasPermission(authStore.user, 'ASSIGN_TASKS') || isUserTaskAssignee(authStore.user, t, engineers)) && (
                        <>
                          {/* Cột Ngày bắt đầu nhận việc */}
                          <td className="py-1.5 px-1 text-center whitespace-nowrap border-r border-slate-200 font-sans tabular-nums text-[11px] text-slate-700">
                            {(() => {
                              const bounds = getTaskTimeBounds(t);
                              const isWorking = t.status === 'Đang làm' || t.constrStatus === 'Đang thi công' || t.status === 'Chờ nghiệm thu' || isTaskActuallyDone(t);
                              const startDateStr = t.startDate || bounds.acceptedDate || (isWorking && (t.assignedEngineerId || t.assignedEngineerName) ? String(t.updatedAt || t.createdAt || '').slice(0, 10) : undefined);
                              if (!startDateStr) return <span className="text-slate-300">—</span>;
                              const parts = String(startDateStr).slice(0, 10).split('-');
                              const formatted = parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : startDateStr;
                              return (
                                <span className="font-semibold text-slate-700" title={`Bắt đầu nhận việc: ${formatted}`}>
                                  {formatted}
                                </span>
                              );
                            })()}
                          </td>

                          {/* Cột Hạn hoàn thành (Deadline) */}
                          <td className="py-1.5 px-1 text-center whitespace-nowrap border-r border-slate-200 font-sans tabular-nums text-[11px]">
                            {editingCell?.id === t.id && editingCell?.field === 'dueDate' ? (
                              <input
                                type="date"
                                value={tempValue || ''}
                                onChange={(e) => setTempValue(e.target.value)}
                                onBlur={() => saveEditing(t)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') saveEditing(t);
                                  if (e.key === 'Escape') setEditingCell(null);
                                }}
                                autoFocus
                                className="w-full text-center border rounded px-0.5 py-0.5 bg-white text-slate-900 font-bold focus:outline-primary text-[11px] cursor-pointer"
                              />
                            ) : (() => {
                              const isDone = isTaskActuallyDone(t);
                              const todayStr = new Date().toISOString().split('T')[0];
                              const bounds = getTaskTimeBounds(t);
                              const dueStr = t.dueDate || bounds.dueDate;
                              const dueYMD = dueStr ? String(dueStr).slice(0, 10) : '';
                              const isOverdue = !isDone && dueYMD && dueYMD < todayStr;
                              const parts = dueYMD ? dueYMD.split('-') : [];
                              const formatted = parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : dueYMD;
                              return (
                                <span
                                  onClick={() => startEditing(t.id, 'dueDate', dueYMD)}
                                  className={`cursor-pointer hover:underline hover:bg-slate-100 block w-full px-0.5 py-0.5 rounded font-semibold ${
                                    !dueYMD
                                      ? 'text-slate-300'
                                      : isDone
                                      ? 'text-slate-500'
                                      : isOverdue
                                      ? 'text-rose-600 font-bold'
                                      : 'text-amber-700'
                                  }`}
                                  title={!dueYMD ? 'Nhấn để đặt hạn hoàn thành (Deadline)' : (isOverdue ? `Đã quá hạn hoàn thành! (${formatted}) - Nhấn để đổi hạn` : `Hạn hoàn thành: ${formatted} - Nhấn để đổi hạn`)}
                                >
                                  {formatted || '—'}
                                </span>
                              );
                            })()}
                          </td>

                          {/* Cột Thời gian hoàn thành */}
                          <td className="py-1.5 px-1 text-center whitespace-nowrap border-r border-slate-200 font-sans tabular-nums text-[11px]">
                            {(() => {
                              const isDone = isTaskActuallyDone(t);
                              const bounds = getTaskTimeBounds(t);
                              const finishDateStr = t.completedAt || (isDone ? (bounds.completedDate || bounds.updatedDate) : null);
                              if (!finishDateStr) return <span className="text-slate-300">—</span>;
                              const parts = String(finishDateStr).slice(0, 10).split('-');
                              const formatted = parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : finishDateStr;
                              return (
                                <span className="font-semibold text-emerald-700" title={`Thời gian hoàn thành: ${formatted}`}>
                                  {formatted}
                                </span>
                              );
                            })()}
                          </td>
                        </>
                      )}
                      <td className="py-1.5 px-1 group-hover:bg-slate-100 border-r border-slate-200 text-slate-500 whitespace-normal break-words leading-tight" title={cleanNotes(t.notes)}>
                        {editingCell?.id === t.id && editingCell?.field === 'notes' ? (
                          <input type="text" value={tempValue} onChange={(e) => setTempValue(e.target.value)} onBlur={() => saveEditing(t)} onKeyDown={(e) => { if (e.key === 'Enter') saveEditing(t); if (e.key === 'Escape') setEditingCell(null); }} autoFocus className="w-full border rounded px-0.5 py-0.5 bg-white text-slate-700 font-bold focus:outline-primary text-[11px]" />
                        ) : (
                          <span onClick={() => startEditing(t.id, 'notes', cleanNotes(t.notes))} className="cursor-pointer hover:underline hover:bg-slate-100 block w-full px-1">{cleanNotes(t.notes) || <span className="text-slate-300">-</span>}</span>
                        )}
                      </td>
                      <td className="py-1.5 px-1 text-left whitespace-nowrap">
                        <AuditInfoCell 
                          updatedBy={t.updatedBy} 
                          updatedAt={t.updatedAt} 
                          projectCode={t.projectCode}
                          itemTitle={t.name}
                          taskDiscussions={parseTaskDiscussions(t.notes, t.issue)}
                        />
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
          )}
        </div>

        {/* Clean Footer */}
      </PullToRefresh>

      {/* Pagination Controls */}
      {(() => {
        const uncollapsedTasks = groupedTasks.filter((t) => {
          if (t.isSectionHeader) return true;
          return !collapsedSections.has(t._sectionKey || '');
        });
        const totalRows = uncollapsedTasks.length;
        if (totalRows === 0) return null;

        if (tablePaginationMode === 'infinite') {
          return null;
        }

        const effectivePageSize = tablePageSize || 25;
        const totalPages = Math.max(1, Math.ceil(totalRows / effectivePageSize));
        return (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-white px-4 py-2 text-xs text-slate-600 shrink-0 select-none z-20 shadow-xs">
            <div className="flex items-center gap-2">
              <span className="font-medium whitespace-nowrap">
                Hiển thị {(taskPage - 1) * effectivePageSize + 1}-{Math.min(taskPage * effectivePageSize, totalRows)} / {totalRows} công việc
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={taskPage <= 1}
                onClick={() => setTaskPage(1)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-medium hover:bg-slate-50 transition-colors disabled:cursor-not-allowed disabled:opacity-40 shadow-xs"
              >
                Đầu
              </button>
              <button
                type="button"
                disabled={taskPage <= 1}
                onClick={() => setTaskPage(p => Math.max(1, p - 1))}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-medium hover:bg-slate-50 transition-colors disabled:cursor-not-allowed disabled:opacity-40 shadow-xs"
              >
                Trước
              </button>
              <span className="px-3 font-semibold text-slate-700 whitespace-nowrap">
                Trang {taskPage} / {totalPages}
              </span>
              <button
                type="button"
                disabled={taskPage >= totalPages}
                onClick={() => setTaskPage(p => Math.min(totalPages, p + 1))}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-medium hover:bg-slate-50 transition-colors disabled:cursor-not-allowed disabled:opacity-40 shadow-xs"
              >
                Sau
              </button>
              <button
                type="button"
                disabled={taskPage >= totalPages}
                onClick={() => setTaskPage(totalPages)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-medium hover:bg-slate-50 transition-colors disabled:cursor-not-allowed disabled:opacity-40 shadow-xs"
              >
                Cuối
              </button>
            </div>
          </div>
        );
      })()}

      </section>
      {/* end-task-management-screen */}
      
      {/* ASSIGN TASK MODAL */}
      <Modal
        isOpen={!!assigningTask}
        onClose={() => { setAssigningTask(null); setAssigningUserIds([]); setAssigningFollowerIds([]); setAssignNote(''); }}
        title={
          assigningTask && (assigningTask.status === 'Hoàn thành' || (assigningTask.progress ?? 0) >= 1 || assigningTask.constrStatus === 'Đã hoàn thành' || assigningTask.isDone)
            ? 'Phân công nhân sự'
            : (assigningTask?.assignedEngineerId ? 'Cập nhật phân công' : 'Giao việc cho nhân viên')
        }
      >
        <div className="space-y-4">
          <p className="text-xs font-bold text-slate-700">Hạng mục: <strong className="text-primary">{assigningTask?.name}</strong></p>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <div className="text-xs font-bold text-slate-700 mb-1.5 flex items-center justify-between">
                <span className="flex items-center gap-1">
                  <span className="material-symbols-outlined text-primary text-[16px]">assignment_ind</span>
                  Người đảm nhiệm
                  {assigningUserIds.length > 0 && (
                    <span className="px-1.5 py-0.2 rounded-full text-[11px] font-sans tabular-nums bg-blue-100 text-blue-800">
                      {assigningUserIds.length}
                    </span>
                  )}
                </span>
                <div className="flex items-center gap-2">
                  {assigningTaskEngineers.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        const visibleIds = assigningTaskEngineers.map(e => e.id);
                        const isAllSelected = visibleIds.every(id => assigningUserIds.includes(id));
                        if (isAllSelected) {
                          setAssigningUserIds([]);
                        } else {
                          setAssigningUserIds(visibleIds);
                          // Nếu đã là người đảm nhiệm thì xóa khỏi follower
                          setAssigningFollowerIds(prev => prev.filter(id => !visibleIds.includes(id)));
                        }
                      }}
                      className="text-[11px] text-primary hover:underline font-bold cursor-pointer"
                    >
                      {assigningTaskEngineers.length > 0 && assigningTaskEngineers.every(e => assigningUserIds.includes(e.id))
                        ? 'Bỏ chọn tất cả'
                        : 'Chọn tất cả'}
                    </button>
                  )}
                  <span className="text-[11px] text-slate-500 font-normal">(Bắt buộc)</span>
                </div>
              </div>
              <div className="relative mb-1.5">
                <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500 text-[15px]">search</span>
                <input
                  type="text"
                  value={assignEngineerSearch}
                  onChange={(e) => setAssignEngineerSearch(e.target.value)}
                  placeholder="Tìm kiếm tên nhân sự..."
                  className="w-full pl-8 pr-7 h-8 border border-slate-200 rounded-md text-xs focus:ring-1 focus:ring-primary focus:outline-none bg-white"
                />
                {assignEngineerSearch && (
                  <button
                    type="button"
                    onClick={() => setAssignEngineerSearch('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-600 cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[14px]">close</span>
                  </button>
                )}
              </div>
              <div className="h-48 overflow-y-auto border border-slate-200 rounded-lg p-2 space-y-1 bg-slate-50">
                {assigningTaskEngineers.length === 0 ? (
                  <div className="p-3 text-center text-xs text-slate-500 font-medium">
                    Dự án này chưa có thành viên nào được phân công. Vui lòng vào trang Quản lý dự án để thêm thành viên.
                  </div>
                ) : (
                  assigningTaskEngineers.map(eng => {
                    const isChecked = assigningUserIds.includes(eng.id);
                    return (
                      <label key={eng.id} className="flex items-center gap-2 p-1.5 hover:bg-slate-100 rounded cursor-pointer transition-colors">
                        <input 
                          type="checkbox" 
                          checked={isChecked}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setAssigningUserIds(prev => [...prev, eng.id]);
                              setAssigningFollowerIds(prev => prev.filter(id => id !== eng.id));
                            } else {
                              setAssigningUserIds(prev => prev.filter(id => id !== eng.id));
                            }
                          }}
                          className="rounded border-slate-300 text-primary focus:ring-primary"
                        />
                        <div>
                          <div className="text-xs font-bold text-slate-700">{eng.name}</div>
                          <div className="text-[11px] text-slate-500">{eng.title || 'Nhân viên'}</div>
                        </div>
                      </label>
                    );
                  })
                )}
              </div>
            </div>

            <div>
              <div className="text-xs font-bold text-slate-700 mb-1.5 flex items-center justify-between">
                <span className="flex items-center gap-1">
                  <span className="material-symbols-outlined text-amber-600 text-[16px]">visibility</span>
                  Người theo dõi (CC)
                  {assigningFollowerIds.length > 0 && (
                    <span className="px-1.5 py-0.2 rounded-full text-[11px] font-sans tabular-nums bg-amber-100 text-amber-900">
                      {assigningFollowerIds.length}
                    </span>
                  )}
                </span>
                <div className="flex items-center gap-2">
                  {assigningTaskEngineers.filter(e => !assigningUserIds.includes(e.id)).length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        const availableIds = assigningTaskEngineers.filter(e => !assigningUserIds.includes(e.id)).map(e => e.id);
                        const isAllFollowers = availableIds.every(id => assigningFollowerIds.includes(id));
                        if (isAllFollowers) {
                          setAssigningFollowerIds([]);
                        } else {
                          setAssigningFollowerIds(availableIds);
                        }
                      }}
                      className="text-[11px] text-amber-700 hover:underline font-bold cursor-pointer"
                    >
                      {assigningTaskEngineers.filter(e => !assigningUserIds.includes(e.id)).every(e => assigningFollowerIds.includes(e.id))
                        ? 'Bỏ chọn tất cả'
                        : 'Chọn tất cả'}
                    </button>
                  )}
                  <span className="text-[11px] text-slate-500 font-normal">(Tùy chọn)</span>
                </div>
              </div>
              <div className="relative mb-1.5">
                <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500 text-[15px]">search</span>
                <input
                  type="text"
                  value={assignEngineerSearch}
                  onChange={(e) => setAssignEngineerSearch(e.target.value)}
                  placeholder="Tìm kiếm tên nhân sự..."
                  className="w-full pl-8 pr-7 h-8 border border-slate-200 rounded-md text-xs focus:ring-1 focus:ring-primary focus:outline-none bg-white"
                />
                {assignEngineerSearch && (
                  <button
                    type="button"
                    onClick={() => setAssignEngineerSearch('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-600 cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[14px]">close</span>
                  </button>
                )}
              </div>
              <div className="h-48 overflow-y-auto border border-slate-200 rounded-lg p-2 space-y-1 bg-slate-50">
                {assigningTaskEngineers.length === 0 ? (
                  <div className="p-3 text-center text-xs text-slate-500 font-medium">
                    Không có nhân sự khả dụng.
                  </div>
                ) : (
                  assigningTaskEngineers.map(eng => {
                    const isAssigned = assigningUserIds.includes(eng.id);
                    const isFollowerChecked = assigningFollowerIds.includes(eng.id);
                    return (
                      <label key={`follower-${eng.id}`} className={`flex items-center gap-2 p-1.5 rounded transition-colors ${isAssigned ? 'opacity-50 cursor-not-allowed bg-slate-100' : 'hover:bg-slate-100 cursor-pointer'}`}>
                        <input 
                          type="checkbox" 
                          disabled={isAssigned}
                          checked={isFollowerChecked && !isAssigned}
                          onChange={(e) => {
                            if (e.target.checked) setAssigningFollowerIds(prev => [...prev, eng.id]);
                            else setAssigningFollowerIds(prev => prev.filter(id => id !== eng.id));
                          }}
                          className="rounded border-slate-300 text-amber-600 focus:ring-amber-500"
                        />
                        <div>
                          <div className="text-xs font-bold text-slate-700 flex items-center gap-1">
                            <span>{eng.name}</span>
                            {isAssigned && <span className="text-[11px] text-blue-600 bg-blue-50 px-1 rounded font-normal">(Đảm nhiệm)</span>}
                          </div>
                          <div className="text-[11px] text-slate-500">{eng.title || 'Nhân viên'}</div>
                        </div>
                      </label>
                    );
                  })
                )}
              </div>
            </div>
          </div>

          {/* Hạn hoàn thành (Deadline) */}
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-bold text-slate-700 flex items-center justify-between">
              <span>Hạn hoàn thành (Deadline)</span>
              <span className="text-[11px] font-normal text-slate-500">(Tùy chọn)</span>
            </label>
            <div className="relative flex items-center">
              <input
                type="date"
                value={assignDueDate}
                onChange={(e) => setAssignDueDate(e.target.value)}
                className="w-full h-[36px] px-3 border border-slate-300 rounded-lg text-xs bg-white focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary font-medium text-slate-700 cursor-pointer"
              />
              {assignDueDate && (
                <button
                  type="button"
                  onClick={() => setAssignDueDate('')}
                  className="absolute right-3 text-slate-500 hover:text-slate-600 cursor-pointer p-1"
                  title="Xóa hạn hoàn thành"
                >
                  <span className="material-symbols-outlined text-[16px]">close</span>
                </button>
              )}
            </div>
          </div>

          <div className="space-y-2 relative">
            <div className="flex items-center justify-between">
              <label className="block text-xs font-bold text-slate-700 flex items-center gap-1">
                <span className="material-symbols-outlined text-primary text-[15px]">edit_note</span>
                Ghi chú / Hướng dẫn công việc (Tùy chọn)
              </label>
              
              <button
                type="button"
                onClick={() => setAssignShowAttachMenu(prev => !prev)}
                className="flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-primary bg-primary/10 hover:bg-primary/20 rounded-lg transition-colors cursor-pointer"
              >
                <span className="material-symbols-outlined text-[15px]">attach_file</span>
                <span>Đính kèm</span>
              </button>
            </div>

            {/* Thẻ xem trước File đang đính kèm */}
            {assignSelectedFile && (
              <div /* allow-badge-border */ className="flex items-center justify-between bg-blue-50 px-2.5 py-1.5 rounded-lg text-[11px] text-blue-900 border border-blue-100">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="material-symbols-outlined text-[16px] text-blue-700 shrink-0">
                    {assignSelectedFile.type === 'image' ? 'image' : 'attach_file'}
                  </span>
                  <span className="truncate font-medium max-w-[240px]">{assignSelectedFile.name}</span>
                </div>
                <button type="button" onClick={() => { if (assignSelectedFile?.url) deleteStorageFiles([assignSelectedFile.url]); setAssignSelectedFile(null); }} className="text-red-500 hover:text-red-700 font-bold ml-2 cursor-pointer">✕</button>
              </div>
            )}

            {/* Popover Menu: Camera / Thư viện / Tệp */}
            {assignShowAttachMenu && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setAssignShowAttachMenu(false)} />
                <div className="absolute right-0 top-7 z-50 bg-white rounded-xl shadow-md border border-slate-200 p-1.5 flex flex-col gap-1 min-w-[170px] animate-in fade-in zoom-in-95 duration-150">
                  <button
                    type="button"
                    onClick={() => {
                      setAssignShowAttachMenu(false);
                      assignCameraInputRef.current?.click();
                    }}
                    className="flex items-center gap-2.5 px-3 py-2 text-[12px] font-semibold text-slate-700 hover:bg-blue-50 hover:text-blue-900 rounded-lg transition-colors text-left cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-emerald-600 text-[18px]">photo_camera</span>
                    <span>Chụp ảnh mới</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAssignShowAttachMenu(false);
                      assignImageInputRef.current?.click();
                    }}
                    className="flex items-center gap-2.5 px-3 py-2 text-[12px] font-semibold text-slate-700 hover:bg-blue-50 hover:text-blue-900 rounded-lg transition-colors text-left cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-blue-600 text-[18px]">image</span>
                    <span>Thư viện ảnh</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAssignShowAttachMenu(false);
                      assignFileInputRef.current?.click();
                    }}
                    className="flex items-center gap-2.5 px-3 py-2 text-[12px] font-semibold text-slate-700 hover:bg-blue-50 hover:text-blue-900 rounded-lg transition-colors text-left cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-amber-500 text-[18px]">folder_open</span>
                    <span>Tệp tài liệu</span>
                  </button>
                </div>
              </>
            )}

            {/* Hidden File Inputs */}
            <input type="file" ref={assignCameraInputRef} onChange={handleAssignFileUpload} className="hidden" accept="image/*" capture="environment" />
            <input type="file" ref={assignImageInputRef} onChange={handleAssignFileUpload} className="hidden" accept="image/*" />
            <input type="file" ref={assignFileInputRef} onChange={handleAssignFileUpload} className="hidden" accept="*/*" />

            <textarea
              value={assignNote}
              onChange={(e) => setAssignNote(e.target.value)}
              onPaste={handleAssignPaste}
              rows={3}
              placeholder="Nhập yêu cầu, lưu ý hoặc tiêu chuẩn kỹ thuật gửi cho nhân viên..."
              className="w-full p-2 border border-slate-200 rounded-lg text-xs focus:ring-2 focus:ring-primary focus:outline-none bg-white resize-none"
            />
          </div>

          <div className="flex items-center justify-between gap-2 mt-4 pt-4 border-t border-slate-100">
            {assigningTask?.assignedEngineerId ? (
              <button
                type="button"
                onClick={async () => {
                  if (!assigningTask) return;
                  const assignerId = authStore.user?.id || '';
                  const assignerName = authStore.user?.name || authStore.user?.username || 'Quản lý';
                  
                  const constrStatus = 'Chưa thi công';
                  const nextProgress = calculateTaskProgressFromStatuses(resolveEffectivePurchaseStatus(assigningTask), constrStatus);
                  handleUpdateTaskSync(assigningTask.id, {
                    assignedEngineerId: '',
                    assignedEngineerName: '',
                    followerIds: [],
                    followerNames: [],
                    status: 'Chưa làm',
                    constrStatus: constrStatus,
                    isDone: false,
                    progress: nextProgress
                  });

                  const store = useRealtimeStore.getState();
                  store.logActivity(`Quản lý ${assignerName} đã HỦY PHÂN CÔNG hạng mục: "${assigningTask.name}"`, assigningTask.projectName || assigningTask.projectCode || 'Dự án');

                  setAssigningTask(null);
                  setAssigningUserIds([]);
                  setAssigningFollowerIds([]);
                  setAssignNote('');
                  setAssignSelectedFile(null);
                  setAssignShowAttachMenu(false);
                  triggerToast('Đã hủy phân công công việc thành công!', 'info');
                }}
                // allow-badge-border
                className="px-3 py-2 text-xs font-bold text-red-600 bg-red-50 hover:bg-red-100 border border-red-200 rounded-lg transition-colors flex items-center gap-1 cursor-pointer"
                title="Xóa thông tin phân công người nhận việc và người theo dõi"
              >
                <span className="material-symbols-outlined text-[15px]">person_remove</span>
                <span>Hủy phân công / Xóa</span>
              </button>
            ) : <div />}

            <div className="flex items-center gap-2">
              {assigningTask?.assignedEngineerId && (
                <button
                  type="button"
                  onClick={() => {
                    const task = assigningTask;
                    setAssigningTask(null);
                    setAssigningUserIds([]);
                    setAssigningFollowerIds([]);
                    setAssignNote('');
                    setAssignSelectedFile(null);
                    setAssignShowAttachMenu(false);
                    setDiscussionTask(task);
                  }}
                  // allow-badge-border
                  className="px-3 py-2 text-xs font-bold text-amber-700 bg-amber-50 hover:bg-amber-100 border border-amber-300 rounded-lg transition-colors flex items-center gap-1 cursor-pointer"
                  title="Mở hộp thoại Trao đổi & Hướng dẫn công việc"
                >
                  <span className="material-symbols-outlined text-[15px]">chat</span>
                  <span>Mở luồng trao đổi</span>
                </button>
              )}
              <button onClick={() => { setAssigningTask(null); setAssigningUserIds([]); setAssigningFollowerIds([]); setAssignNote(''); setAssignSelectedFile(null); setAssignShowAttachMenu(false); }} className="px-4 py-2 text-sm font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer">Hủy</button>
              <button 
                onClick={async () => {
                  if (!assigningTask) return;
                  const readiness = isTaskReadyForAssignment(
                    {
                      ...assigningTask,
                      purchaseStatus: resolveEffectivePurchaseStatus(assigningTask),
                      techSpecStatus: resolveEffectiveTechSpecStatus(assigningTask) || assigningTask.techSpecStatus,
                    },
                    materialPlans
                  );
                  if (!readiness.ready) {
                    triggerToast(readiness.reason || 'Hạng mục chưa đủ điều kiện giao việc!', 'warning');
                    return;
                  }
                  const selectedEngs = engineers.filter(e => assigningUserIds.includes(e.id));
                  const names = selectedEngs.map(e => e.name).join(', ');
                  const ids = selectedEngs.map(e => e.id).join(',');
                  const firstId = selectedEngs.length > 0 ? selectedEngs[0].id : '';
                  const assignerId = authStore.user?.id || '';
                  const assignerName = authStore.user?.name || authStore.user?.username || 'Quản lý';

                  const followerEngs = engineers.filter(e => assigningFollowerIds.includes(e.id) && !assigningUserIds.includes(e.id));
                  const followerNames = followerEngs.map(e => e.name);
                  const followerIds = followerEngs.map(e => e.id);

                  let updatedNotes = assigningTask.notes || '';
                  if (assignNote.trim() || assignSelectedFile) {
                    updatedNotes = appendTaskDiscussion(updatedNotes, {
                      senderId: assignerId,
                      senderName: assignerName,
                      senderRole: 'Người giao việc',
                      type: 'note',
                      content: assignNote.trim() || (assignSelectedFile ? `Đã đính kèm ${assignSelectedFile.type === 'image' ? 'hình ảnh' : 'tài liệu'}: ${assignSelectedFile.name}` : ''),
                      fileUrl: assignSelectedFile?.url,
                      fileType: assignSelectedFile?.type,
                      fileName: assignSelectedFile?.name
                    });
                  }

                  const isReassigning = Boolean(assigningTask.assignedEngineerId);
                  const isClearingAssignment = !ids && isReassigning;
                  const isTaskDoneOrCompleted = assigningTask.status === 'Hoàn thành' || assigningTask.status === 'Chờ nghiệm thu' || assigningTask.isDone || (assigningTask.progress ?? 0) >= 1 || assigningTask.constrStatus === 'Đã hoàn thành';
                  const nextStatus = isTaskDoneOrCompleted
                    ? (assigningTask.status === 'Chờ nghiệm thu' ? 'Chờ nghiệm thu' : 'Hoàn thành')
                    : (ids ? (isReassigning ? (assigningTask.status === 'Đang làm' || assigningTask.status === 'Chờ nghiệm thu' ? assigningTask.status : 'Chờ nhận việc') : 'Chờ nhận việc') : 'Chưa làm');

                  handleUpdateTaskSync(assigningTask.id, {
                    assignedEngineerId: firstId,
                    assignedEngineerName: names + (ids ? '|' + ids : ''),
                    followerIds: followerIds.length > 0 ? followerIds : undefined,
                    followerNames: followerNames.length > 0 ? followerNames : undefined,
                    assignerId: assignerId,
                    assignerName: assignerName,
                    dueDate: assignDueDate ? assignDueDate : undefined,
                    status: nextStatus,
                    notes: updatedNotes
                  });

                  // Gửi thông báo realtime & nhật ký hoạt động
                  const store = useRealtimeStore.getState();
                  if (ids && selectedEngs.length > 0) {
                    const deadlineText = assignDueDate ? ` (Hạn: ${assignDueDate.split('-').reverse().join('/')})` : '';
                    store.logActivity(`Quản lý ${assignerName} đã ${isReassigning ? 'ĐỔI PHÂN CÔNG' : 'GIAO CÔNG VIỆC'}: "${assigningTask.name}" cho ${names}`, assigningTask.projectName || assigningTask.projectCode || 'Dự án');
                    if (store.addNotification) {
                      await store.addNotification({
                        title: isReassigning ? `Đổi phân công: ${names}` : `Giao việc: ${names}`,
                        message: `${assignerName} đã ${isReassigning ? 'thay đổi phân công' : 'giao công việc'} "${assigningTask.name}" thuộc dự án ${assigningTask.projectName || assigningTask.projectCode} cho ${names}${deadlineText}.${assignSelectedFile ? ` [Có đính kèm ${assignSelectedFile.type === 'image' ? 'hình ảnh' : 'tệp'}]` : ''}`,
                        type: `task_assigned:::${ids}:::${names}`,
                        icon: 'assignment_ind',
                        senderId: assignerId,
                        senderName: assignerName
                      });

                      if (followerIds.length > 0) {
                        await store.addNotification({
                          title: `Theo dõi công việc: ${assigningTask.name}`,
                          message: `${assignerName} đã thêm bạn vào danh sách THEO DÕI công việc "${assigningTask.name}" (phụ trách: ${names})${deadlineText}.`,
                          type: `task_follower:::${followerIds.join(',')}:::${followerNames.join(',')}`,
                          icon: 'visibility',
                          senderId: assignerId,
                          senderName: assignerName
                        });
                      }
                    }
                  }

                  setAssigningTask(null);
                  setAssigningUserIds([]);
                  setAssigningFollowerIds([]);
                  setAssignNote('');
                  setAssignSelectedFile(null);
                  setAssignShowAttachMenu(false);
                  triggerToast(
                    isTaskDoneOrCompleted
                      ? (assignNote.trim() || assignSelectedFile ? 'Đã lưu trao đổi công việc thành công!' : 'Đã cập nhật phân công công việc!')
                      : (isReassigning ? 'Đã cập nhật phân công công việc!' : 'Đã giao việc thành công!'),
                    'success'
                  );
                }}
                className="px-4 py-2 text-sm font-bold text-white bg-primary hover:bg-primary/90 rounded-lg shadow-sm transition-all cursor-pointer"
              >
                {(() => {
                  const isTaskDone = assigningTask && (assigningTask.status === 'Hoàn thành' || (assigningTask.progress ?? 0) >= 1 || assigningTask.constrStatus === 'Đã hoàn thành' || assigningTask.isDone);
                  if (isTaskDone) {
                    return 'Lưu trao đổi';
                  }
                  return assigningTask?.assignedEngineerId ? 'Lưu phân công' : 'Giao việc';
                })()}
              </button>
            </div>
          </div>
        </div>
      </Modal>

      {/* BULK ASSIGN TASK MODAL */}
      <Modal
        isOpen={!!bulkAssignSection}
        onClose={() => { setBulkAssignSection(null); setAssigningUserIds([]); setAssignNote(''); setAssignSelectedFile(null); }}
        title={`Giao hàng loạt công việc: ${bulkAssignSection?.sectionName || ''}`}
        size="lg"
      >
        {bulkAssignSection && (() => {
          const sectionChildTasks = tasks.filter(t => 
            (t.projectCode === bulkAssignSection.projectCode || !bulkAssignSection.projectCode || bulkAssignSection.projectCode === 'all') && 
            !t.isSectionHeader && 
            (
              t.sectionName === bulkAssignSection.sectionName || 
              t.sectionName === bulkAssignSection.sectionKey || 
              (t as any)._sectionKey === bulkAssignSection.sectionKey ||
              (bulkAssignSection.sectionKey && String(t.stt || '').startsWith(bulkAssignSection.sectionKey + '.'))
            )
          );
          const eligibleTasks = sectionChildTasks.filter(t =>
            isTaskReadyForAssignment(
              {
                ...t,
                purchaseStatus: resolveEffectivePurchaseStatus(t),
                techSpecStatus: resolveEffectiveTechSpecStatus(t) || t.techSpecStatus,
              },
              materialPlans
            ).ready
          );
          const tasksToAssign = eligibleTasks;
          const ineligibleCount = sectionChildTasks.length - eligibleTasks.length;
          const targetEngs = getEngineersForProject(bulkAssignSection.projectCode, engineers, projects);

          return (
            <div className="space-y-4">
              <div /* allow-badge-border */ className="bg-blue-50 border border-blue-200 rounded-lg p-3 text-xs text-blue-900 flex flex-col gap-1">
                <div className="font-bold text-sm flex items-center gap-1.5">
                  <span className="material-symbols-outlined text-primary text-base">assignment_ind</span>
                  <span>Đầu mục: {bulkAssignSection.sectionName}</span>
                </div>
                <div className="flex flex-col gap-1 mt-1 text-slate-700">
                  <div className="flex items-center gap-3">
                    <span>Tổng số công việc: <strong className="text-slate-900">{sectionChildTasks.length}</strong></span>
                    <span>Đủ điều kiện giao: <strong className="text-emerald-700">{eligibleTasks.length}</strong> công việc</span>
                    {ineligibleCount > 0 && (
                      <span className="text-amber-800 font-bold bg-amber-100 px-1.5 py-0.5 rounded text-[11px]">
                        Bỏ qua: {ineligibleCount} công việc chưa đủ điều kiện (Chưa "Đáp ứng" & "Đã có hàng")
                      </span>
                    )}
                  </div>
                  {eligibleTasks.length === 0 && sectionChildTasks.length > 0 && (
                    <div className="text-rose-700 font-semibold border border-rose-200 p-2 rounded-lg text-xs mt-1 flex items-start gap-1.5">
                      <AlertTriangle size={14} strokeWidth={2} className="text-rose-600 shrink-0 mt-0.5" />
                      <span>Tất cả {sectionChildTasks.length} công việc thuộc đầu mục này đều chưa đủ điều kiện giao việc (Yêu cầu Tình trạng: "Đáp ứng" và TT Đặt hàng: "Đã có hàng"). Không thể giao việc!</span>
                    </div>
                  )}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-bold text-slate-700">1. Chọn nhân sự nhận việc (Áp dụng cho {tasksToAssign.length} công việc trong đầu mục):</label>
                  {targetEngs.length > 0 && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          if (assigningUserIds.length === targetEngs.length) {
                            setAssigningUserIds([]);
                          } else {
                            setAssigningUserIds(targetEngs.map(e => e.id));
                          }
                        }}
                        className="text-[11px] font-bold text-primary hover:text-primary/80 transition-colors cursor-pointer select-none"
                      >
                        {assigningUserIds.length === targetEngs.length ? 'Bỏ chọn tất cả' : 'Chọn tất cả'}
                      </button>
                    </div>
                  )}
                </div>
                <div className="max-h-52 overflow-y-auto border border-slate-200 rounded-lg p-2 space-y-1 bg-slate-50">
                  {targetEngs.length === 0 ? (
                    <div className="p-4 text-center text-xs text-slate-500 font-medium">
                      Dự án này chưa có thành viên nào được phân công.
                    </div>
                  ) : (
                    targetEngs.map(eng => {
                      const isChecked = assigningUserIds.includes(eng.id);
                      return (
                        <label key={eng.id} className="flex items-center gap-2 p-2 hover:bg-slate-100 rounded cursor-pointer transition-colors">
                          <input 
                            type="checkbox" 
                            checked={isChecked}
                            onChange={(e) => {
                              if (e.target.checked) setAssigningUserIds(prev => [...prev, eng.id]);
                              else setAssigningUserIds(prev => prev.filter(id => id !== eng.id));
                            }}
                            className="rounded border-slate-300 text-primary focus:ring-primary"
                          />
                          <div>
                            <div className="text-sm font-bold text-slate-700">{eng.name}</div>
                            <div className="text-xs text-slate-500">{eng.title || 'Nhân viên'}</div>
                          </div>
                        </label>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Hạn hoàn thành hàng loạt (Deadline) */}
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-bold text-slate-700 flex items-center justify-between">
                  <span>2. Hạn hoàn thành (Deadline)</span>
                  <span className="text-[11px] font-normal text-slate-500">(Tùy chọn)</span>
                </label>
                <div className="relative flex items-center">
                  <input
                    type="date"
                    value={assignDueDate}
                    onChange={(e) => setAssignDueDate(e.target.value)}
                    className="w-full h-[36px] px-3 border border-slate-300 rounded-lg text-xs bg-white focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary font-medium text-slate-700 cursor-pointer"
                  />
                  {assignDueDate && (
                    <button
                      type="button"
                      onClick={() => setAssignDueDate('')}
                      className="absolute right-3 text-slate-500 hover:text-slate-600 cursor-pointer p-1"
                      title="Xóa hạn hoàn thành"
                    >
                      <span className="material-symbols-outlined text-[16px]">close</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="space-y-2 relative">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-bold text-slate-700 flex items-center gap-1">
                    <span className="material-symbols-outlined text-primary text-[15px]">edit_note</span>
                    3. Ghi chú / Hướng dẫn công việc chung (Tùy chọn)
                  </label>
                  
                  <button
                    type="button"
                    onClick={() => setAssignShowAttachMenu(prev => !prev)}
                    className="flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-primary bg-primary/10 hover:bg-primary/20 rounded-lg transition-colors cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[15px]">attach_file</span>
                    <span>Đính kèm</span>
                  </button>
                </div>

                {assignSelectedFile && (
              <div /* allow-badge-border */ className="flex items-center justify-between bg-blue-50 px-2.5 py-1.5 rounded-lg text-[11px] text-blue-900 border border-blue-100">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="material-symbols-outlined text-[16px] text-blue-700 shrink-0">
                        {assignSelectedFile.type === 'image' ? 'image' : 'attach_file'}
                      </span>
                      <span className="truncate font-medium max-w-[240px]">{assignSelectedFile.name}</span>
                    </div>
                    <button type="button" onClick={() => { if (assignSelectedFile?.url) deleteStorageFiles([assignSelectedFile.url]); setAssignSelectedFile(null); }} className="text-red-500 hover:text-red-700 font-bold ml-2 cursor-pointer">✕</button>
                  </div>
                )}

                {assignShowAttachMenu && (
                  <>
                    <div className="fixed inset-0 z-40" onClick={() => setAssignShowAttachMenu(false)} />
                    <div className="absolute right-0 top-7 z-50 bg-white rounded-xl shadow-md border border-slate-200 p-1.5 flex flex-col gap-1 min-w-[170px] animate-in fade-in zoom-in-95 duration-150">
                      <button
                        type="button"
                        onClick={() => {
                          setAssignShowAttachMenu(false);
                          assignCameraInputRef.current?.click();
                        }}
                        className="flex items-center gap-2.5 px-3 py-2 text-[12px] font-semibold text-slate-700 hover:bg-blue-50 hover:text-blue-900 rounded-lg transition-colors text-left cursor-pointer"
                      >
                        <span className="material-symbols-outlined text-emerald-600 text-[18px]">photo_camera</span>
                        <span>Chụp ảnh mới</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAssignShowAttachMenu(false);
                          assignImageInputRef.current?.click();
                        }}
                        className="flex items-center gap-2.5 px-3 py-2 text-[12px] font-semibold text-slate-700 hover:bg-blue-50 hover:text-blue-900 rounded-lg transition-colors text-left cursor-pointer"
                      >
                        <span className="material-symbols-outlined text-blue-600 text-[18px]">image</span>
                        <span>Thư viện ảnh</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAssignShowAttachMenu(false);
                          assignFileInputRef.current?.click();
                        }}
                        className="flex items-center gap-2.5 px-3 py-2 text-[12px] font-semibold text-slate-700 hover:bg-blue-50 hover:text-blue-900 rounded-lg transition-colors text-left cursor-pointer"
                      >
                        <span className="material-symbols-outlined text-amber-500 text-[18px]">folder_open</span>
                        <span>Tệp tài liệu</span>
                      </button>
                    </div>
                  </>
                )}

                <textarea
                  value={assignNote}
                  onChange={(e) => setAssignNote(e.target.value)}
                  onPaste={handleAssignPaste}
                  rows={3}
                  placeholder="Nhập yêu cầu, lưu ý hoặc tiêu chuẩn kỹ thuật áp dụng cho tất cả công việc trong đầu mục..."
                  className="w-full p-2 border border-slate-200 rounded-lg text-xs focus:ring-2 focus:ring-primary focus:outline-none bg-white resize-none"
                />
              </div>

              <div className="flex justify-end gap-2 mt-4 pt-4 border-t border-slate-100">
                <button onClick={() => { setBulkAssignSection(null); setAssigningUserIds([]); setAssignNote(''); setAssignSelectedFile(null); }} className="px-4 py-2 text-sm font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors">Hủy</button>
                <button
                  disabled={tasksToAssign.length === 0 || assigningUserIds.length === 0}
                  onClick={async () => {
                    if (tasksToAssign.length === 0) {
                      triggerToast('Không có công việc nào trong đầu mục để giao!', 'warning');
                      return;
                    }
                    if (assigningUserIds.length === 0) {
                      triggerToast('Vui lòng chọn ít nhất 1 nhân sự để giao việc!', 'warning');
                      return;
                    }
                    const selectedEngs = targetEngs.filter(e => assigningUserIds.includes(e.id));
                    const names = selectedEngs.map(e => e.name).join(', ');
                    const ids = selectedEngs.map(e => e.id).join(',');
                    const firstId = selectedEngs.length > 0 ? selectedEngs[0].id : '';
                    const assignerId = authStore.user?.id || '';
                    const assignerName = authStore.user?.name || authStore.user?.username || 'Quản lý';

                    for (const taskItem of tasksToAssign) {
                      let updatedNotes = taskItem.notes || '';
                      if (assignNote.trim() || assignSelectedFile) {
                        updatedNotes = appendTaskDiscussion(updatedNotes, {
                          senderId: assignerId,
                          senderName: assignerName,
                          senderRole: 'Người giao việc',
                          type: 'note',
                          content: assignNote.trim() || (assignSelectedFile ? `Đã đính kèm ${assignSelectedFile.type === 'image' ? 'hình ảnh' : 'tài liệu'}: ${assignSelectedFile.name}` : ''),
                          fileUrl: assignSelectedFile?.url,
                          fileType: assignSelectedFile?.type,
                          fileName: assignSelectedFile?.name
                        });
                      }

                      const isTaskDoneOrCompleted = taskItem.status === 'Hoàn thành' || taskItem.status === 'Chờ nghiệm thu' || taskItem.isDone || (taskItem.progress ?? 0) >= 1 || taskItem.constrStatus === 'Đã hoàn thành';
                      const nextStatus = isTaskDoneOrCompleted
                        ? (taskItem.status === 'Chờ nghiệm thu' ? 'Chờ nghiệm thu' : 'Hoàn thành')
                        : (ids ? 'Chờ nhận việc' : taskItem.status);

                      handleUpdateTaskSync(taskItem.id, {
                        assignedEngineerId: firstId,
                        assignedEngineerName: names + (ids ? '|' + ids : ''),
                        assignerId: assignerId,
                        assignerName: assignerName,
                        dueDate: assignDueDate ? assignDueDate : undefined,
                        status: nextStatus,
                        notes: updatedNotes
                      });
                    }

                    const store = useRealtimeStore.getState();
                    store.logActivity(`Quản lý ${assignerName} đã GIAO HÀNG LOẠT ${tasksToAssign.length} công việc thuộc đầu mục "${bulkAssignSection.sectionName}" cho ${names}`, bulkAssignSection.projectCode || 'Dự án');
                    if (store.addNotification) {
                      const deadlineText = assignDueDate ? ` (Hạn: ${assignDueDate.split('-').reverse().join('/')})` : '';
                      await store.addNotification({
                        title: `Giao hàng loạt: ${names}`,
                        message: `${assignerName} đã giao hàng loạt ${tasksToAssign.length} công việc thuộc đầu mục "${bulkAssignSection.sectionName}" cho ${names}${deadlineText}.`,
                        type: `task_assigned:::${ids}:::${names}`,
                        icon: 'assignment_ind',
                        senderId: assignerId,
                        senderName: assignerName
                      });
                    }

                    setBulkAssignSection(null);
                    setAssigningUserIds([]);
                    setAssignDueDate('');
                    setAssignNote('');
                    setAssignSelectedFile(null);
                    triggerToast(`Đã giao hàng loạt thành công ${tasksToAssign.length} công việc cho ${names}!`, 'success');
                  }}
                  className="px-4 py-2 text-sm font-bold text-white bg-primary hover:bg-primary/90 rounded-lg shadow-sm transition-all disabled:opacity-50 cursor-pointer"
                >
                  Giao việc hàng loạt ({tasksToAssign.length})
                </button>
              </div>
            </div>
          );
        })()}
      </Modal>

      {/* EDIT TASK MODAL */}
      <Modal
        isOpen={isEditTaskModalOpen}
        onClose={() => setIsEditTaskModalOpen(false)}
        title={editingTask?.isSectionHeader ? 'Chỉnh sửa Đầu mục cha' : 'Chỉnh sửa Hạng mục Thi công'}
      >
        <form onSubmit={async (e) => { e.preventDefault(); if (loading || isSubmittingRef.current) return; isSubmittingRef.current = true; setLoading(true); try { await handleSaveEditTask(e); } finally { isSubmittingRef.current = false; setLoading(false); } }} className="space-y-3 text-xs">
          <div className="grid grid-cols-3 gap-3">
            <div><label className="block font-bold text-slate-700 mb-1">STT / Mã</label><input type="text" value={editStt} onChange={(e) => setEditStt(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-lg focus:ring-2 focus:ring-primary focus:outline-none bg-white font-sans tabular-nums font-bold" /></div>
            <div className="col-span-2"><label className="block font-bold text-slate-700 mb-1">Dự án</label><input type="text" disabled value={editingTask?.projectName || ''} className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-slate-100 font-bold text-slate-500 cursor-not-allowed" /></div>
          </div>
          {editingTask && !editingTask.isSectionHeader && (
            <div className="grid grid-cols-2 gap-3">
              <div><label className="block font-bold text-slate-700 mb-1">Thuộc Đầu mục cha</label><CustomSelect value={editSectionName} onChange={(e) => setEditSectionName(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-lg focus:ring-2 focus:ring-primary focus:outline-none bg-blue-50/50 font-bold text-primary">{uniqueSectionsForProj.map((sec) => (<option key={sec} value={sec}>{truncateText(sec, 55)}</option>))}<option value="__CUSTOM__">+ Nhập Đầu mục cha mới...</option></CustomSelect>{editSectionName === '__CUSTOM__' && (<input type="text" required placeholder="VD: XIII. HỆ THỐNG ĐIỆN CHIẾU SÁNG" value={editCustomSection} onChange={(e) => setEditCustomSection(e.target.value)} className="w-full mt-2 px-3 py-2 border border-slate-200 rounded-lg focus:ring-2 focus:ring-primary focus:outline-none bg-white font-bold" />)}</div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Thuộc Hạng mục cha (tuỳ chọn)</label>
                <CustomSelect
                  value={editParentId}
                  onChange={(e) => setEditParentId(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg focus:ring-2 focus:ring-primary focus:outline-none bg-white font-bold"
                >
                  <option value="">-- Không có --</option>
                  {tasks
                    .filter((t) => t.projectCode === editingTask.projectCode && !t.isSectionHeader && t.id !== editingTask.id && (t.sectionName === editSectionName || t.id === editParentId))
                    .map((t) => (
                      <option key={t.id} value={t.id} title={t.name}>
                        {t.stt ? `${t.stt} - ` : ''}{truncateText(t.name, 45)}
                      </option>
                    ))}
                </CustomSelect>
              </div>
            </div>
          )}
          <div><label className="block font-bold text-slate-700 mb-1">Nội dung Công việc *</label><textarea required rows={4} value={editName} onChange={(e) => setEditName(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-lg focus:ring-2 focus:ring-primary focus:outline-none bg-white font-bold" /></div>
          {editingTask && !editingTask.isSectionHeader && (<>
            <div className="grid grid-cols-2 gap-3"><div><label className="block font-bold text-slate-700 mb-1">Khối lượng</label><input type="number" step="any" value={editVolume} onChange={(e) => setEditVolume(Number(e.target.value))} className="w-full px-3 py-2 border border-slate-200 rounded-lg focus:ring-2 focus:ring-primary focus:outline-none bg-white font-sans tabular-nums" /></div><div><label className="block font-bold text-slate-700 mb-1">Đơn vị tính (ĐVT)</label><input type="text" value={editUnit} onChange={(e) => setEditUnit(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-lg focus:ring-2 focus:ring-primary focus:outline-none bg-white font-sans tabular-nums" /></div></div>
            <div className="grid grid-cols-2 gap-3"><div><label className="block font-bold text-slate-700 mb-1">TT Đặt hàng</label><CustomSelect disabled title="Được đồng bộ tự động từ tab Vật tư" value={editPurchaseStatus} onChange={(e) => setEditPurchaseStatus(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-lg focus:ring-2 focus:ring-primary focus:outline-none bg-slate-50 opacity-80">{PURCHASE_STATUS_OPTIONS.map((option) => (<option key={option} value={option}>{option}</option>))}</CustomSelect></div><div><label className="block font-bold text-slate-700 mb-1">Tình trạng thi công</label><CustomSelect disabled title="Được cập nhật tự động theo tiến độ báo cáo và nghiệm thu công việc" value={editConstrStatus} onChange={(e) => setEditConstrStatus(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-lg focus:ring-2 focus:ring-primary focus:outline-none bg-slate-50 opacity-80">{CONSTRUCTION_STATUS_OPTIONS.map((option) => (<option key={option} value={option}>{option}</option>))}</CustomSelect></div></div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Hạn hoàn thành (Deadline)</label>
                <div className="relative flex items-center">
                  <input
                    type="date"
                    value={editDueDate}
                    onChange={(e) => setEditDueDate(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg focus:ring-2 focus:ring-primary focus:outline-none bg-white text-xs font-medium cursor-pointer"
                  />
                  {editDueDate && (
                    <button
                      type="button"
                      onClick={() => setEditDueDate('')}
                      className="absolute right-2 text-slate-500 hover:text-slate-600 cursor-pointer p-1"
                      title="Xóa hạn hoàn thành"
                    >
                      <span className="material-symbols-outlined text-[14px]">close</span>
                    </button>
                  )}
                </div>
              </div>
              <div><label className="block font-bold text-slate-700 mb-1">Ghi chú</label><input type="text" value={editNotes} onChange={(e) => setEditNotes(e.target.value)} placeholder="Ghi chú thêm cho dòng công việc" className="w-full px-3 py-2 border border-slate-200 rounded-lg focus:ring-2 focus:ring-primary focus:outline-none bg-white" /></div>
            </div>
            <div className="grid grid-cols-1 gap-3">
              <div>
                {(() => {
                  const readiness = isTaskReadyForAssignment(
                    {
                      ...editingTask,
                      purchaseStatus: resolveEffectivePurchaseStatus(editingTask),
                      techSpecStatus: resolveEffectiveTechSpecStatus(editingTask) || editingTask.techSpecStatus,
                    },
                    materialPlans
                  );
                  return (
                    <>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="block font-bold text-slate-700">
                          Người đảm nhiệm ({editEngineerIds.length} đã chọn)
                        </label>
                        <div className="flex items-center gap-2">
                          {!readiness.ready && (
                            <span className="text-[11px] text-amber-700 font-semibold">
                              Chưa đủ ĐK giao việc
                            </span>
                          )}
                          {editingTaskEngineers.length > 0 && readiness.ready && (
                            <button
                              type="button"
                              onClick={() => {
                                if (editEngineerIds.length === editingTaskEngineers.length) {
                                  setEditEngineerIds([]);
                                  setEditEngineerId('');
                                } else {
                                  const allIds = editingTaskEngineers.map(e => e.id);
                                  setEditEngineerIds(allIds);
                                  setEditEngineerId(allIds[0] || '');
                                }
                              }}
                              className="text-[11px] font-bold text-primary hover:text-primary/80 transition-colors cursor-pointer select-none"
                            >
                              {editEngineerIds.length === editingTaskEngineers.length ? 'Bỏ chọn tất cả' : 'Chọn tất cả'}
                            </button>
                          )}
                        </div>
                      </div>
                      
                      <div className={`max-h-40 overflow-y-auto border border-slate-200 rounded-lg p-2 space-y-1 ${!readiness.ready ? 'bg-slate-100 opacity-70 pointer-events-none' : 'bg-slate-50'}`}>
                        {editingTaskEngineers.length === 0 ? (
                          <div className="p-3 text-center text-xs text-slate-500 font-medium">
                            Dự án này chưa có thành viên nào.
                          </div>
                        ) : (
                          editingTaskEngineers.map((eng) => {
                            const isChecked = editEngineerIds.includes(eng.id);
                            return (
                              <label key={eng.id} className="flex items-center gap-2 p-1.5 hover:bg-slate-200/60 rounded cursor-pointer transition-colors">
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  onChange={(e) => {
                                    if (!readiness.ready) {
                                      triggerToast(readiness.reason || 'Hạng mục chưa đủ điều kiện giao việc (cần "Đáp ứng" và "Đã có hàng")!', 'warning');
                                      return;
                                    }
                                    if (e.target.checked) {
                                      const next = [...editEngineerIds, eng.id];
                                      setEditEngineerIds(next);
                                      setEditEngineerId(next[0] || '');
                                    } else {
                                      const next = editEngineerIds.filter(id => id !== eng.id);
                                      setEditEngineerIds(next);
                                      setEditEngineerId(next[0] || '');
                                    }
                                  }}
                                  className="rounded border-slate-300 text-primary focus:ring-primary"
                                />
                                <div className="flex-1 min-w-0 flex items-center justify-between">
                                  <span className="text-xs font-bold text-slate-700 truncate">{eng.name}</span>
                                  <span className="text-[11px] text-slate-500">{eng.title || 'Nhân viên'}</span>
                                </div>
                              </label>
                            );
                          })
                        )}
                      </div>
                      {!readiness.ready && (
                        <p className="text-[11px] text-amber-600 mt-1">
                          * Cần <b>Đáp ứng</b> và <b>Đã có hàng</b> để giao việc.
                        </p>
                      )}
                    </>
                  );
                })()}
              </div>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Tiến độ tự tính (%)</label>
                <div className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-slate-50 font-sans tabular-nums font-bold text-slate-700 flex items-center justify-between">
                  <span>{calculateAutoProgressPercent(editPurchaseStatus, editConstrStatus)}%</span>
                  <button
                    type="button"
                    onClick={() => setEditProgressCustom(calculateAutoProgressPercent(editPurchaseStatus, editConstrStatus))}
                    className="text-[11px] text-blue-600 hover:underline font-semibold cursor-pointer"
                    title="Gán lại theo công thức tự động"
                  >
                    Lấy theo TT
                  </button>
                </div>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Tiến độ thực tế (%) *</label>
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="1"
                  placeholder={`${calculateAutoProgressPercent(editPurchaseStatus, editConstrStatus)}`}
                  value={editProgressCustom}
                  onChange={(e) => {
                    const val = e.target.value === '' ? '' : Math.max(0, Math.min(100, Number(e.target.value)));
                    setEditProgressCustom(val);
                  }}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white font-sans tabular-nums font-bold text-primary focus:ring-1 focus:ring-primary outline-none"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Hoàn thành</label>
                <div className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-slate-50 font-bold text-slate-800">
                  {(editProgressCustom !== '' ? Number(editProgressCustom) >= 100 : calculateAutoProgressRatio(editPurchaseStatus, editConstrStatus) >= 1) ? 'Đã hoàn thành' : 'Chưa hoàn thành'}
                </div>
              </div>
            </div>
          </>)}
          <div className="pt-3 flex justify-end gap-2 border-t border-slate-100"><button type="button" onClick={() => setIsEditTaskModalOpen(false)} className="px-4 py-1.5 border border-slate-200 rounded-lg font-semibold text-slate-600 hover:bg-slate-100">Hủy</button><button type="submit" disabled={loading}  className="px-5 py-1.5 bg-primary text-white rounded-lg font-bold hover:opacity-90 disabled:opacity-50">Lưu Thay Đổi</button></div>
        </form>
      </Modal>

      {/* SLEEK NEW TASK MODAL */}
      <Modal isOpen={isNewTaskModalOpen} onClose={() => setIsNewTaskModalOpen(false)} title={isSectionHeader ? 'Thêm Đầu mục lớn (Phần / Nhóm)' : 'Thêm Công việc / Hạng mục'} size="xl">
        <form onSubmit={async (e) => { e.preventDefault(); if (loading || isSubmittingRef.current) return; isSubmittingRef.current = true; setLoading(true); try { await handleCreateTask(e); } finally { isSubmittingRef.current = false; setLoading(false); } }} className="space-y-3.5 text-xs">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-slate-700 mb-1">{'Thuộc Dự án'}</label>
              <div className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-slate-50 font-bold text-slate-700 truncate" title={currentProject?.name || projectCode}>
                {currentProject?.name || projectCode}
              </div>
            </div>
            {!isSectionHeader && (
              <div>
                <label className="block font-bold text-slate-700 mb-1">{'Thuộc Đầu mục cha'}</label>
                <div className="flex items-center gap-2.5">
                  <CustomSelect
                    value={sectionSelect}
                    onChange={(e) => {
                      const newSec = e.target.value;
                      setSectionSelect(newSec);
                      if (newSec !== 'default') {
                        const activeCode = selectedProjectCode !== 'all' ? selectedProjectCode : projectCode;
                        const secHeader = tasks.find(t => t.projectCode === activeCode && (t.isSectionHeader || !t.stt?.includes('.')) && (t.name === newSec || t.sectionName === newSec));
                        const secPrefix = secHeader?.stt ? secHeader.stt.trim() : '';
                        const siblingTasks = tasks.filter(t => t.projectCode === activeCode && !t.parentId && !t.isSectionHeader && (t.sectionName === newSec || (secPrefix && String(t.stt || '').startsWith(`${secPrefix}.`))));
                        let nextVal = secPrefix ? `${secPrefix}.1` : '1';
                        if (siblingTasks.length > 0) {
                          let maxNum = 0;
                          siblingTasks.forEach(st => {
                            const s = String(st.stt || '').trim();
                            if (secPrefix && s.startsWith(`${secPrefix}.`)) {
                              const sub = parseInt(s.substring(secPrefix.length + 1).split('.')[0], 10);
                              if (!isNaN(sub) && sub > maxNum) maxNum = sub;
                            } else {
                              const m = s.match(/^(.*?)(\d+)$/);
                              if (m) {
                                const n = parseInt(m[2], 10);
                                if (n > maxNum) maxNum = n;
                              }
                            }
                          });
                          if (maxNum > 0) {
                            nextVal = secPrefix ? `${secPrefix}.${maxNum + 1}` : String(maxNum + 1);
                          } else if (secPrefix) {
                            nextVal = `${secPrefix}.${siblingTasks.length + 1}`;
                          }
                        } else if (secPrefix) {
                          nextVal = `${secPrefix}.1`;
                        }
                        setStt(nextVal);
                      }
                    }}
                    className="flex-1 px-3 py-2 border border-slate-200 rounded-lg focus:ring-2 focus:ring-primary focus:outline-none bg-blue-50/70 font-bold text-primary truncate"
                  >
                    <option value="default">-- Chọn Đầu mục cha --</option>
                    {uniqueSectionsForProj.map((sec) => (
                      <option key={sec} value={sec} title={sec}>
                        {sec}
                      </option>
                    ))}
                  </CustomSelect>
                  <button
                    type="button"
                    onClick={handleStartCustomSection}
                    // allow-badge-border
                    className="flex-shrink-0 w-8 h-8 flex items-center justify-center border border-blue-300 bg-blue-50 text-primary rounded-md text-sm font-bold hover:bg-blue-100 transition-all"
                    title="Tạo Đầu mục lớn mới"
                  >
                    +
                  </button>
                </div>
              </div>
            )}
          </div>

          {!isSectionHeader && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mt-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">{'Thuộc Hạng mục cha (tuỳ chọn)'}</label>
                <CustomSelect
                  value={parentIdSelect}
                  onChange={(e) => setParentIdSelect(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg focus:ring-2 focus:ring-primary focus:outline-none bg-white font-bold truncate"
                >
                  <option value="default">-- Không có --</option>
                  {activeTasksForProj
                    .filter((t) => !t.isSectionHeader && (t.sectionName === sectionSelect || t.id === parentIdSelect))
                    .map((t) => (
                      <option key={t.id} value={t.id} title={t.name}>
                        {t.stt ? `${t.stt} - ` : ''}{truncateText(t.name, 45)}
                      </option>
                    ))}
                </CustomSelect>
              </div>
            </div>
          )}

          <div className={`grid grid-cols-4 gap-3 ${!isSectionHeader ? "mt-3" : ""}`}>
            <div>
              <label className="block font-bold text-slate-700 mb-1">STT</label>
              <input
                type="text"
                required
                placeholder="Nhập STT"
                value={stt}
                onChange={(e) => setStt(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg focus:ring-2 focus:ring-primary focus:outline-none bg-white font-sans tabular-nums"
              />
            </div>
            <div className="col-span-3">
              <label className="block font-bold text-slate-700 mb-1">{isSectionHeader ? 'T\u00ean \u0110\u1ea7u m\u1ee5c cha *' : 'T\u00ean H\u1ea1ng m\u1ee5c / Thi\u1ebft b\u1ecb *'}</label>
              <input
                type="text"
                required
                placeholder={isSectionHeader ? 'VD: H\u1ec6 TH\u1ed0NG \u0110I\u1ec6N CHI\u1ebeU S\u00c1NG' : 'VD: May bom dien Q=54m3/h; H=30mH2O'}
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg focus:ring-2 focus:ring-primary focus:outline-none bg-white font-bold"
              />
            </div>
          </div>

          {!isSectionHeader && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">{'Kh\u1ed1i l\u01b0\u1ee3ng'}</label>
                  <input type="number" step="any" value={volume} onChange={(e) => setVolume(Number(e.target.value))} className="w-full px-3 py-2 border border-slate-200 rounded-lg focus:ring-2 focus:ring-primary focus:outline-none bg-white font-sans tabular-nums" />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">{'\u0110\u01a1n v\u1ecb t\u00ednh (\u0110VT)'}</label>
                  <input type="text" placeholder="VD: cai, bo, m..." value={unit} onChange={(e) => setUnit(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-lg focus:ring-2 focus:ring-primary focus:outline-none bg-white font-sans tabular-nums" />
                </div>
              </div>

              {/* Tình trạng & TT Đặt hàng */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Tình trạng</label>
                  <CustomSelect 
                    value={techSpecStatus} 
                    onChange={(e) => {
                      setTechSpecStatus(e.target.value);
                    }} 
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg focus:ring-2 focus:ring-primary focus:outline-none bg-white font-medium"
                  >
                    {TECH_SPEC_STATUS_OPTIONS.map((option) => (<option key={option} value={option}>{option}</option>))}
                  </CustomSelect>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">TT Đặt hàng</label>
                  <CustomSelect 
                    value={purchaseStatus} 
                    onChange={(e) => {
                      setPurchaseStatus(e.target.value);
                    }} 
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg focus:ring-2 focus:ring-primary focus:outline-none bg-white font-medium"
                  >
                    {PURCHASE_STATUS_OPTIONS.map((option) => (<option key={option} value={option}>{option}</option>))}
                  </CustomSelect>
                </div>
              </div>

              {/* Kỹ sư phụ trách & Tiến độ */}
              {(() => {
                return (
                  <>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="block font-bold text-slate-700">Kỹ sư Phụ trách</label>
                        </div>
                        <CustomSelect 
                          value={engineerId} 
                          onChange={(e) => {
                            setEngineerId(e.target.value);
                          }} 
                          className="w-full px-3 py-2 border rounded-lg focus:ring-2 focus:ring-primary focus:outline-none bg-white border-slate-200 font-medium"
                        >
                          <option value="">-- Chưa giao --</option>
                          {projectEngineers.map((eng) => (<option key={eng.id} value={eng.id}>{eng.name} ({eng.title})</option>))}
                        </CustomSelect>
                      </div>
                      <div>
                        <label className="block font-bold text-slate-700 mb-1">Hạn hoàn thành (Deadline)</label>
                        <div className="relative flex items-center">
                          <input
                            type="date"
                            value={dueDate}
                            onChange={(e) => setDueDate(e.target.value)}
                            className="w-full px-3 py-2 border border-slate-200 rounded-lg focus:ring-2 focus:ring-primary focus:outline-none bg-white text-xs font-medium cursor-pointer"
                          />
                          {dueDate && (
                            <button
                              type="button"
                              onClick={() => setDueDate('')}
                              className="absolute right-2 text-slate-500 hover:text-slate-600 cursor-pointer p-1"
                              title="Xóa hạn hoàn thành"
                            >
                              <span className="material-symbols-outlined text-[14px]">close</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-3 mt-3">
                      <div>
                        <label className="block font-bold text-slate-700 mb-1">Tiến độ tự tính (%)</label>
                        <div className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-slate-50 font-sans tabular-nums font-bold text-slate-800">
                          {calculateAutoProgressPercent(purchaseStatus, constrStatus)}%
                        </div>
                      </div>
                      <div />
                    </div>
                  </>
                );
              })()}
            </>
          )}

          {ocrIssueDraft && (
            <div>
              <label className="block font-bold text-slate-700 mb-1">{'D\u1eef li\u1ec7u ph\u1ee5 l\u1ee5c / Ghi ch\u00fa'}</label>
              <textarea
                value={ocrIssueDraft}
                onChange={(e) => setOcrIssueDraft(e.target.value)}
                rows={4}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg focus:ring-2 focus:ring-primary focus:outline-none bg-slate-50 text-xs font-sans tabular-nums leading-5"
              />
            </div>
          )}

          <div className="pt-3 flex justify-end gap-2 border-t border-slate-100">
            <button type="button" onClick={() => setIsNewTaskModalOpen(false)} className="px-4 py-1.5 border border-slate-200 rounded-lg font-semibold text-slate-600 hover:bg-slate-100">
              Huy
            </button>
            <button type="submit" disabled={loading}  className="px-5 py-1.5 bg-primary text-white rounded-lg font-bold hover:opacity-90 disabled:opacity-50">
              {isSectionHeader ? 'L\u01b0u \u0110\u1ea7u m\u1ee5c l\u1edbn' : 'L\u01b0u H\u1ea1ng m\u1ee5c nh\u1ecf'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Confirm dialog: Xóa hạng mục */}
      <Modal isOpen={deleteConfirm.isOpen} onClose={() => setDeleteConfirm({isOpen: false, task: null})} title="Xác nhận xóa">
        <div className="py-4">
          <p className="mb-8 text-sm font-medium text-slate-700">Bạn chắc chắn muốn xóa hạng mục "{deleteConfirm.task?.name}"?</p>
          <div className="flex justify-end gap-3 border-t pt-4">
            <button onClick={() => setDeleteConfirm({isOpen: false, task: null})} className="px-4 py-2 border border-slate-300 text-slate-700 bg-white rounded hover:bg-slate-50 transition-colors font-medium">Hủy</button>
            <button onClick={handleDeleteTask} className="px-4 py-2 bg-[#e53935] text-white rounded hover:bg-red-700 transition-colors font-bold">Xóa</button>
          </div>
        </div>
      </Modal>

      <TaskDiscussionModal
        isOpen={!!discussionTask}
        onClose={handleCloseDiscussion}
        task={tasks.find(tk => tk.id === discussionTask?.id) || discussionTask}
        currentUserId={authStore.user?.id}
        currentUserName={authStore.user?.name || authStore.user?.username}
        currentUserRole={authStore.user?.role}
        isAssigner={isUserTaskAssigner(authStore.user, discussionTask, engineers)}
        isAssignee={isUserTaskAssignee(authStore.user, discussionTask, engineers)}
        onSendQuestion={handleSendQuestion}
        onSendReply={handleSendReply}
        onAccept={handleAcceptTask}
        onAcceptTask={handleAcceptTask}
        onApprove={handleApproveTask}
        onApproveTask={handleApproveTask}
        onRejectTask={handleRejectTask}
      />

      <Toast show={toastState.show} message={toastState.message} type={toastState.type} />
    </div>
  );
};

