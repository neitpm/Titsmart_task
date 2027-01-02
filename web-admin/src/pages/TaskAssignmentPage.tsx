
import React, { useState, useMemo, useEffect, useRef } from 'react';
import { useLocation, useSearchParams, useNavigate, Navigate } from 'react-router-dom';
import { CustomSelect } from '../components/common/CustomSelect';
import { Modal, MODAL_Z_INDEX } from '../components/common/Modal';
import { MobileMenuTrigger } from '../components/common/MobileMenuTrigger';
import { useRealtimeStore, calculateTaskProgressFromStatuses } from '../services/realtimeStore';
import { useAuthStore, hasPermission, isDirector, isSystemAdmin } from '../services/authStore';
import { AuditInfoCell } from '../components/common/AuditInfoCell';
import { ConfirmModal } from '../components/common/ConfirmModal';
import { Task, isTaskActuallyDone, isTaskSectionHeaderItem, getProjectPriorityWeight, getProjectPriorityInfo } from '../types';
import { TaskDiscussionModal } from '../components/tasks/TaskDiscussionModal';
import { appendTaskDiscussion, parseTaskDiscussions, getLatestDiscussion, stripDiscussionThread } from '../utils/taskDiscussion';
import { getEngineersForProject } from '../utils/projectMemberUtils';
import { deleteStorageFiles, uploadAttachment } from '../utils/fileUploadHelper';
import { Toast } from '../components/common/Toast';
import { getMissingFields, isNonEmptyString } from '../utils/formValidation';

const formatDateVN = (val?: string): string => {
  if (!val) return '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return val;
  return d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
};
import { isUserTaskAssignee, isUserTaskAssigner, isUserTaskFollower, getTaskFollowerNames, isTaskReadyForAssignment, getTaskDiscussionSenderRole, canUserApproveTask, formatAssigneeDisplayName, isHighestLevelPerson } from '../utils/taskPermission';
import { EmployeePeriodToolbar } from '../components/tasks/EmployeePeriodToolbar';
import { TimePeriodType, getDateRangeForPeriod, isTaskInPeriod, isTaskAssignedToPerson, getTaskTimeBounds } from '../utils/taskPeriodFilter';
import { useUIStore } from '../services/uiStore';
import { TabOverview } from '../components/common/TabOverview';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, Cell } from 'recharts';

export const TaskAssignmentPage: React.FC = () => {
  const navigate = useNavigate();
  const tasks = useRealtimeStore(state => state.tasks);
  const projects = useRealtimeStore(state => state.projects);
  const engineers = useRealtimeStore(state => state.engineers);
  const updateTask = useRealtimeStore(state => state.updateTask);
  const assignTask = useRealtimeStore(state => state.assignTask);
  const approveTask = useRealtimeStore(state => state.approveTask);
  const materialPlans = useRealtimeStore(state => state.materialPlans);
  const user = useAuthStore(state => state.user);
  const location = useLocation();
  const [searchParams] = useSearchParams();

  const [toastState, setToastState] = useState({ show: false, message: '', type: 'success' as 'success' | 'info' | 'warning' });
  const triggerToast = (message: string, type: 'success' | 'info' | 'warning' = 'success') => {
    setToastState({ show: true, message, type });
    setTimeout(() => setToastState({ show: false, message: '', type: 'success' }), 3000);
  };

  const [selectedTaskIds, setSelectedTaskIds] = useState<string[]>([]);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [selectedEngineerIds, setSelectedEngineerIds] = useState<string[]>([]);
  const [assigneeSearchQuery, setAssigneeSearchQuery] = useState('');
  const [batchDueDate, setBatchDueDate] = useState('');
  const [assignNote, setAssignNote] = useState('');
  const [selectedFile, setSelectedFile] = useState<{ url: string; type: 'image' | 'file'; name: string } | null>(null);
  const [showAttachMenu, setShowAttachMenu] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [discussionTask, setDiscussionTask] = useState<Task | null>(null);

  useEffect(() => {
    if (useRealtimeStore.getState().materialPlans.length === 0) {
      useRealtimeStore.getState().fetchAccounting();
    }
  }, []);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsUploading(true);
    try {
      const result = await uploadAttachment(file, 'task_assignments');
      setSelectedFile(result);
    } catch (err) {
      console.error('Lỗi tải file:', err);
      triggerToast('Không thể tải file lên. Vui lòng thử lại.', 'warning');
    } finally {
      setIsUploading(false);
      e.target.value = '';
    }
  };

  const handlePaste = async (e: React.ClipboardEvent) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (let i = 0; i < items.length; i++) {
      if (items[i].type.indexOf('image') !== -1) {
        const file = items[i].getAsFile();
        if (file) {
          setIsUploading(true);
          try {
            const result = await uploadAttachment(file, 'task_assignments');
            setSelectedFile(result);
          } catch (err) {
            console.error('Lỗi tải ảnh:', err);
          } finally {
            setIsUploading(false);
          }
          break;
        }
      }
    }
  };

  const canApproveTask = (currentUser: any, task: any): boolean => {
    return canUserApproveTask(currentUser, task, engineers);
  };

  const canDeleteTask = (currentUser: any, task: any): boolean => {
    if (!currentUser || !task) return false;
    const uRole = String(currentUser.role || '').toLowerCase();
    const uId = String(currentUser.id || '').toLowerCase();
    const uName = String(currentUser.name || '').toLowerCase();
    const uUsername = String(currentUser.username || '').toLowerCase();

    // 1. Giám đốc, Quản trị viên hệ thống hoặc Quản lý dự án (PM)
    if (isDirector(currentUser) || isSystemAdmin(currentUser) || uRole === 'pm') {
      return true;
    }

    // 2. Người theo dõi TUYỆT ĐỐI KHÔNG CÓ QUYỀN XÓA
    const isFollower = (Array.isArray(task.followerIds) && task.followerIds.some((fid: string) => String(fid).toLowerCase() === uId)) ||
      (Array.isArray(task.followerNames) && task.followerNames.some((fn: string) => {
        const clean = String(fn).replace(/^[:|]+|[:|]+$/g, '').trim().toLowerCase();
        return clean && (clean.includes(uName) || uName.includes(clean) || (uUsername && clean.includes(uUsername)));
      }));
    if (isFollower) return false;

    // 3. Người được giao việc (nhận việc) cũng không có quyền xóa
    const isAssignee = isUserTaskAssignee(currentUser, task, engineers);
    if (isAssignee) return false;

    // 4. Người giao việc chính chủ hoặc Người có quyền quản lý công việc
    const isCreatorOrAssigner = isUserTaskAssigner(currentUser, task, engineers);
    const hasEditPermission = hasPermission(currentUser, 'EDIT_TASKS') || hasPermission(currentUser, 'ASSIGN_TASKS');

    return Boolean(isCreatorOrAssigner || hasEditPermission);
  };

  const handleAcceptTask = async (taskToAccept: Task) => {
    try {
      const isDirect = taskToAccept.sectionName === 'Giao việc trực tiếp' || taskToAccept.projectCode === 'COMPANY' || taskToAccept.code?.startsWith('TASK-DIRECT');
      if (!isDirect) {
        const readiness = isTaskReadyForAssignment(taskToAccept, materialPlans);
        if (!readiness.ready) {
          triggerToast(readiness.reason || 'Công việc chưa đủ điều kiện nhận việc (cần Tình trạng "Đáp ứng" và TT Đặt hàng "Đã có hàng")!', 'warning');
          return;
        }
      }

      const nextStatus = 'Đang làm';
      const constrStatus = taskToAccept.constrStatus && taskToAccept.constrStatus !== 'Chưa thi công' ? taskToAccept.constrStatus : 'Đang thi công';
      const nextProgress = calculateTaskProgressFromStatuses(taskToAccept.purchaseStatus, constrStatus);
      const todayStr = new Date().toISOString().split('T')[0];
      await updateTask(taskToAccept.id, {
        status: nextStatus,
        constrStatus: constrStatus,
        progress: nextProgress,
        startDate: taskToAccept.startDate || todayStr
      });

      triggerToast(`Đã nhận việc thành công: "${taskToAccept.name}"!`, 'success');

      const store = useRealtimeStore.getState();
      const engName = user?.name || user?.username || 'Nhân sự';
      store.logActivity(`Nhân sự ${engName} đã XÁC NHẬN NHẬN VIỆC "${taskToAccept.name}"`, taskToAccept.projectCode);

      if (store.addNotification) {
        await store.addNotification({
          title: 'Nhân sự đã nhận việc',
          message: `${engName} đã xác nhận nhận việc "${taskToAccept.name}" [${taskToAccept.projectCode}].`,
          link: `/my-tasks?taskId=${encodeURIComponent(taskToAccept.id)}&highlight=${encodeURIComponent(taskToAccept.name || '')}`,
          type: `task_accepted:::${taskToAccept.assignerId || 'admin'}:::${taskToAccept.assignerName || 'Quản lý'}`,
          icon: 'task_alt',
          senderId: user?.id,
          senderName: engName
        });
      }
    } catch (err) {
      console.error('Lỗi nhận việc:', err);
      triggerToast('Không thể nhận việc. Vui lòng thử lại!', 'warning');
    }
  };

  const handleQuickApprove = async (e: React.MouseEvent, task: any) => {
    e.stopPropagation();
    if (!canApproveTask(user, task)) {
      triggerToast('Chỉ người giao việc hoặc người có cấp bậc cao nhất mới có quyền nghiệm thu!', 'warning');
      return;
    }
    const todayStr = new Date().toISOString().split('T')[0];
    try {
      await approveTask(task.id, {
        status: 'Hoàn thành',
        progress: 1,
        constrStatus: 'Đã hoàn thành',
        isDone: true,
        completedAt: task.completedAt || todayStr
      });
      triggerToast(`Đã nghiệm thu hoàn thành: "${task.name}"!`, 'success');
    } catch (err: any) {
      triggerToast(err?.message || 'Không thể nghiệm thu công việc!', 'warning');
      return;
    }

    const store = useRealtimeStore.getState();
    const adminName = user?.name || user?.username || 'Quản lý';
    const adminId = user?.id || '';
    store.logActivity(`Người giao việc ${adminName} đã NGHIỆM THU HOÀN THÀNH công việc: "${task.name}"`, task.projectCode);

    if (store.addNotification && (task.assignedEngineerId || task.assignedEngineerName)) {
      const engId = task.assignedEngineerId || '';
      const engName = task.assignedEngineerName?.split('|')[0] || '';
      await store.addNotification({
        title: `Công việc đã nghiệm thu`,
        message: `${adminName} đã nghiệm thu hoàn thành công việc "${task.name}"${task.projectName ? ` (${task.projectName})` : ''}.`,
        link: `/my-tasks?taskId=${encodeURIComponent(task.id)}&highlight=${encodeURIComponent(task.name || '')}`,
        type: `task_approved:::${engId}:::${engName}`,
        icon: 'verified',
        senderId: adminId,
        senderName: adminName
      });
    }
  };

  const handleSendReply = async (task: Task, replyText: string, fileAttachment?: { url: string; type: 'image' | 'file'; name: string }) => {
    const store = useRealtimeStore.getState();
    const userName = user?.name || user?.username || 'Thành viên';
    const userId = user?.id || '';

    const senderRole = getTaskDiscussionSenderRole(user, task, engineers);
    const isFollower = senderRole === 'Người theo dõi';
    const isAssigner = senderRole === 'Người giao việc';

    const updatedNotes = appendTaskDiscussion(task.notes || '', {
      senderId: userId,
      senderName: userName,
      senderRole: senderRole,
      type: isFollower ? 'note' : (isAssigner ? 'reply' : 'note'),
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

    updateTask(task.id, {
      status: nextStatus,
      notes: updatedNotes
    });

    triggerToast(isFollower ? 'Đã gửi trao đổi (Người theo dõi)!' : 'Đã gửi phản hồi trao đổi!', 'success');
    store.logActivity(`${senderRole} ${userName} đã TRAO ĐỔI về hạng mục: "${task.name}"`, task.projectCode);

    if (store.addNotification) {
      const parts = String(task.assignedEngineerName || '').split('|');
      const engIds = (parts.length > 1 ? parts[1] : (task.assignedEngineerId || '')).split(',').map(s => s.trim()).filter(Boolean);
      const engNames = (parts[0] || (task.assignedEngineerName || '')).split(',').map(s => s.trim()).filter(Boolean);

      const followerIds = task.followerIds || [];
      const followerNames = task.followerNames || [];

      const allRecipientIds = Array.from(new Set([
        task.assignerId || (!isAssigner ? 'admin' : ''),
        ...engIds,
        ...followerIds
      ])).filter(id => id && id !== userId);

      const allRecipientNames = Array.from(new Set([
        task.assignerName || (!isAssigner ? 'Quản lý' : ''),
        ...engNames,
        ...followerNames
      ])).filter(Boolean);

      if (allRecipientIds.length > 0) {
        await store.addNotification({
          title: `Trao đổi công việc: ${task.name}`,
          message: `${senderRole} ${userName} đã trao đổi về công việc "${task.name}"${task.projectName ? ` (${task.projectName})` : ''}: "${replyText || (fileAttachment ? (fileAttachment.type === 'image' ? 'Đã gửi 1 hình ảnh' : `Đã đính kèm tệp: ${fileAttachment.name}`) : '')}".`,
          link: `/my-tasks?taskId=${encodeURIComponent(task.id)}&highlight=${encodeURIComponent(task.name || '')}`,
          type: `task_reply:::${allRecipientIds.join(',')}:::${allRecipientNames.join(',')}`,
          icon: 'forum',
          senderId: userId,
          senderName: userName
        });
      }
    }
  };

  const handleRowClick = (task: any, pCode?: string) => {
    if (activeTab === 'unassigned') {
      handleToggleTask(task.id);
    } else {
      const targetProjectCode = pCode || task.projectCode;
      if (targetProjectCode) {
        navigate(`/projects/${encodeURIComponent(targetProjectCode)}/tasks?taskId=${encodeURIComponent(task.id)}&highlight=${encodeURIComponent(task.name || '')}`);
      }
    }
  };
  
  const [filterProjectCode, setFilterProjectCode] = useState(() => searchParams.get('project') || 'all');
  const urlTab = searchParams.get('tab') as 'overview' | 'project_tasks' | 'unassigned' | 'assigned' | 'completed' | 'direct' | 'my-tasks' | null;
  const highlightedTaskId = searchParams.get('taskId');
  const highlightKeyword = searchParams.get('highlight')?.toLowerCase().trim() || null;
  const [isHighlightActive, setIsHighlightActive] = useState<boolean>(false);
  const [activeTab, setActiveTab] = useState<'project_tasks' | 'unassigned' | 'assigned' | 'completed' | 'direct' | 'my-tasks'>(() => {
    if (urlTab === 'direct') return 'direct';
    return 'project_tasks';
  });

  // Project Task Filter State
  const [projectFilterStatus, setProjectFilterStatus] = useState<'all' | 'unassigned' | 'pending' | 'in_progress' | 'review' | 'completed' | 'overdue'>(() => {
    if (urlTab === 'completed') return 'completed';
    // Đọc status từ URL params ngay lúc khởi tạo
    const initStatus = searchParams.get('status') as 'all' | 'unassigned' | 'pending' | 'in_progress' | 'review' | 'completed' | 'overdue' | null;
    if (initStatus && ['all', 'unassigned', 'pending', 'in_progress', 'review', 'completed', 'overdue'].includes(initStatus)) {
      return initStatus;
    }
    // Nếu có highlight (từ overview project), mặc định xem tất cả thay vì unassigned
    if (searchParams.get('highlight') && !urlTab) return 'all';
    return 'all';
  });
  const [projectSearch, setProjectSearch] = useState('');
  const tablePaginationMode = useUIStore(s => s.tablePaginationMode);
  const tablePageSize = useUIStore(s => s.tablePageSize);
  const [projectTaskPage, setProjectTaskPage] = useState(1);
  const [directTaskPage, setDirectTaskPage] = useState(1);
  const [directVisibleLimit, setDirectVisibleLimit] = useState(tablePageSize || 25);
  const [projectVisibleLimit, setProjectVisibleLimit] = useState(tablePageSize || 25);

  useEffect(() => {
    setDirectVisibleLimit(tablePageSize || 25);
    setProjectVisibleLimit(tablePageSize || 25);
  }, [tablePageSize]);

  // Bộ lọc Nhân sự & Thời gian (Ngày / Tháng / Quý)
  const [filterEmployeeId, setFilterEmployeeId] = useState<string>('all');
  const [peoplePopup, setPeoplePopup] = useState<{ title: string; names: string[] } | null>(null);
  const [filterPeriodType, setFilterPeriodType] = useState<TimePeriodType>('all');
  const [filterCustomStart, setFilterCustomStart] = useState<string>('');
  const [filterCustomEnd, setFilterCustomEnd] = useState<string>('');

  // Direct Task Assignment State
  const [directTaskName, setDirectTaskName] = useState('');
  const [directEngineerId, setDirectEngineerId] = useState('');
  const [directFollowerIds, setDirectFollowerIds] = useState<string[]>([]);
  const [batchFollowerIds, setBatchFollowerIds] = useState<string[]>([]);
  const [directProjectCode, setDirectProjectCode] = useState('COMPANY');
  const [directDueDate, setDirectDueDate] = useState('');
  const [directPriority, setDirectPriority] = useState<'Low' | 'Medium' | 'High'>('Medium');
  const [directNotes, setDirectNotes] = useState('');
  const [directFile, setDirectFile] = useState<{ url: string; type: 'image' | 'file'; name: string } | null>(null);
  const [directShowAttachMenu, setDirectShowAttachMenu] = useState(false);
  const [isDirectUploading, setIsDirectUploading] = useState(false);
  const [savingDirectTask, setSavingDirectTask] = useState(false);
  const [isDirectModalOpen, setIsDirectModalOpen] = useState(false);
  const [editingDirectTask, setEditingDirectTask] = useState<Task | null>(null);
  const [directFilterStatus, setDirectFilterStatus] = useState<'all' | 'pending' | 'in_progress' | 'review' | 'completed' | 'overdue'>('all');
  const [directSearch, setDirectSearch] = useState('');
  const [directPersonFilter, setDirectPersonFilter] = useState('all');

  const directFileInputRef = useRef<HTMLInputElement>(null);
  const directCameraInputRef = useRef<HTMLInputElement>(null);
  const directImageInputRef = useRef<HTMLInputElement>(null);

  const handleDirectFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsDirectUploading(true);
    try {
      const result = await uploadAttachment(file, 'task_assignments');
      setDirectFile(result);
    } catch (err) {
      console.error('Lỗi tải file:', err);
      triggerToast('Không thể tải file lên. Vui lòng thử lại.', 'warning');
    } finally {
      setIsDirectUploading(false);
      e.target.value = '';
    }
  };

  const handleDirectPaste = async (e: React.ClipboardEvent) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (let i = 0; i < items.length; i++) {
      if (items[i].type.indexOf('image') !== -1) {
        const file = items[i].getAsFile();
        if (file) {
          setIsDirectUploading(true);
          try {
            const result = await uploadAttachment(file, 'task_assignments');
            setDirectFile(result);
          } catch (err) {
            console.error('Lỗi tải ảnh:', err);
          } finally {
            setIsDirectUploading(false);
          }
          break;
        }
      }
    }
  };

  const handleCreateDirectTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!directTaskName.trim()) {
      triggerToast('Vui lòng nhập tên công việc!', 'warning');
      return;
    }
    if (!directEngineerId) {
      triggerToast('Vui lòng chọn nhân sự nhận việc!', 'warning');
      return;
    }

    const assignedEng = engineers.find(e => e.id === directEngineerId);
    if (!assignedEng) {
      triggerToast('Không tìm thấy thông tin nhân sự đã chọn!', 'warning');
      return;
    }

    setSavingDirectTask(true);
    try {
      const store = useRealtimeStore.getState();
      const assignerName = user?.name || user?.username || 'Quản lý';
      const assignerId = user?.id || '';
      const chosenProject = projects.find(p => p.code === directProjectCode);
      const isInternal = directProjectCode === 'COMPANY' || !chosenProject;
      const finalProjectCode = isInternal ? 'COMPANY' : directProjectCode;
      const finalProjectName = isInternal ? 'Nội bộ Công ty / Văn phòng' : chosenProject.name;

      const followerEngs = engineers.filter(e => directFollowerIds.includes(e.id));
      const followerNames = followerEngs.map(e => e.name);

      if (editingDirectTask) {
        let nextNotes = editingDirectTask.notes || '';
        if (directNotes.trim() || directFile) {
          nextNotes = appendTaskDiscussion(nextNotes, {
            senderId: assignerId,
            senderName: assignerName,
            senderRole: 'Người giao việc',
            type: 'assign_note',
            content: directNotes.trim() || 'Cập nhật nội dung công việc',
            fileUrl: directFile?.url,
            fileType: directFile?.type,
            fileName: directFile?.name
          });
        }

        await updateTask(editingDirectTask.id, {
          name: directTaskName.trim(),
          projectCode: finalProjectCode,
          projectName: finalProjectName,
          assignedEngineerId: assignedEng.id,
          assignedEngineerName: assignedEng.name,
          followerIds: directFollowerIds.length > 0 ? directFollowerIds : [],
          followerNames: followerNames.length > 0 ? followerNames : [],
          dueDate: directDueDate || undefined,
          priority: directPriority,
          notes: nextNotes,
          updatedAt: new Date().toISOString(),
          updatedBy: assignerName
        });

        store.logActivity(
          `${assignerName} đã CẬP NHẬT công việc phát sinh "${directTaskName.trim()}"`,
          finalProjectCode
        );

        triggerToast('Đã cập nhật công việc phát sinh thành công!', 'success');
        setEditingDirectTask(null);
        setDirectTaskName('');
        setDirectNotes('');
        setDirectDueDate('');
        setDirectFile(null);
        setDirectFollowerIds([]);
        setDirectShowAttachMenu(false);
        setIsDirectModalOpen(false);
        return;
      }

      let initialNotes = '';
      if (directNotes.trim() || directFile) {
        initialNotes = appendTaskDiscussion('', {
          senderId: assignerId,
          senderName: assignerName,
          senderRole: 'Người giao việc',
          type: 'assign_note',
          content: directNotes.trim() || 'Giao việc trực tiếp',
          fileUrl: directFile?.url,
          fileType: directFile?.type,
          fileName: directFile?.name
        });
      }

      const newTaskData = {
        stt: String((store.tasks || []).length + 1),
        code: `TASK-DIRECT-${Date.now().toString().slice(-4)}`,
        name: directTaskName.trim(),
        projectCode: finalProjectCode,
        projectName: finalProjectName,
        volume: 1,
        unit: 'Việc',
        progress: 0,
        status: 'Chờ nhận việc' as const,
        purchaseStatus: 'Không có hàng',
        constrStatus: 'Chưa thi công',
        isDone: false,
        isSectionHeader: false,
        sectionName: 'Giao việc trực tiếp',
        assignedEngineerId: assignedEng.id,
        assignedEngineerName: assignedEng.name,
        followerIds: directFollowerIds.length > 0 ? directFollowerIds : undefined,
        followerNames: followerNames.length > 0 ? followerNames : undefined,
        assignerId: assignerId,
        assignerName: assignerName,
        dueDate: directDueDate || undefined,
        priority: directPriority,
        notes: initialNotes,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        updatedBy: assignerName
      };

      const createdTaskId = await store.addTask(newTaskData);

      store.logActivity(
        `Quản lý ${assignerName} đã GIAO VIỆC TRỰC TIẾP "${newTaskData.name}" cho ${assignedEng.name}`,
        finalProjectCode
      );

      if (store.addNotification) {
        const taskIdParam = createdTaskId ? `taskId=${encodeURIComponent(createdTaskId)}&` : '';
        await store.addNotification({
          title: `Giao việc: ${newTaskData.name}`,
          message: `${assignerName} đã giao công việc trực tiếp "${newTaskData.name}" [${finalProjectName}] cho bạn${directDueDate ? ` (Hạn: ${directDueDate})` : ''}.`,
          link: `/my-tasks?${taskIdParam}highlight=${encodeURIComponent(newTaskData.name)}&category=direct`,
          type: `task_assigned:::${assignedEng.id}:::${assignedEng.name}`,
          icon: 'assignment_ind',
          senderId: assignerId,
          senderName: assignerName
        });

        if (directFollowerIds.length > 0) {
          await store.addNotification({
            title: `Theo dõi công việc: ${newTaskData.name}`,
            message: `${assignerName} đã thêm bạn vào danh sách THEO DÕI công việc "${newTaskData.name}" (phụ trách: ${assignedEng.name}) [${finalProjectName}].`,
            link: `/my-tasks?${taskIdParam}highlight=${encodeURIComponent(newTaskData.name)}&category=direct`,
            type: `task_follower:::${directFollowerIds.join(',')}:::${followerNames.join(',')}`,
            icon: 'visibility',
            senderId: assignerId,
            senderName: assignerName
          });
        }
      }

      triggerToast(`Đã giao việc thành công cho ${assignedEng.name}!`, 'success');
      setDirectTaskName('');
      setDirectNotes('');
      setDirectDueDate('');
      setDirectFile(null);
      setDirectFollowerIds([]);
      setDirectShowAttachMenu(false);
      setIsDirectModalOpen(false);
    } catch (err) {
      console.error('Lỗi khi tạo công việc trực tiếp:', err);
      triggerToast('Lỗi khi giao việc. Vui lòng thử lại!', 'warning');
    } finally {
      setSavingDirectTask(false);
    }
  };

  const canEditDirectOrProjectTask = (task?: Task) => {
    if (!user) return false;
    if (isHighestLevelPerson(user) || isDirector(user) || isSystemAdmin(user)) return true;
    if (hasPermission(user, 'EDIT_TASKS') || hasPermission(user, 'ASSIGN_TASKS')) return true;
    return Boolean(task && task.assignerId && task.assignerId === user.id);
  };

  const openCreateDirectModal = () => {
    setEditingDirectTask(null);
    setDirectTaskName('');
    setDirectProjectCode('COMPANY');
    setDirectEngineerId('');
    setDirectFollowerIds([]);
    setDirectDueDate('');
    setDirectPriority('Medium');
    setDirectNotes('');
    setDirectFile(null);
    setIsDirectModalOpen(true);
  };

  const openEditDirectModal = (t: Task) => {
    const rawEngIds = String(t.assignedEngineerName || '').includes('|')
      ? String(t.assignedEngineerName).split('|')[1]
      : (t.assignedEngineerId || '');
    const firstEngId = rawEngIds.split(',').map(s => s.trim()).filter(Boolean)[0] || '';
    setEditingDirectTask(t);
    setDirectTaskName(t.name || '');
    setDirectProjectCode(t.projectCode || 'COMPANY');
    setDirectEngineerId(firstEngId);
    setDirectFollowerIds(Array.isArray(t.followerIds) ? t.followerIds : []);
    setDirectDueDate(t.dueDate ? String(t.dueDate).slice(0, 10) : '');
    setDirectPriority(t.priority || 'Medium');
    setDirectNotes('');
    setDirectFile(null);
    setIsDirectModalOpen(true);
  };

  const openEditProjectTaskAssignModal = (t: Task) => {
    const rawEngIds = String(t.assignedEngineerName || '').includes('|')
      ? String(t.assignedEngineerName).split('|')[1]
      : (t.assignedEngineerId || '');
    const engIds = rawEngIds.split(',').map(s => s.trim()).filter(Boolean);
    setSelectedTaskIds([t.id]);
    setSelectedEngineerIds(engIds);
    setBatchFollowerIds(Array.isArray(t.followerIds) ? t.followerIds : []);
    setBatchDueDate(t.dueDate ? String(t.dueDate).slice(0, 10) : '');
    setAssignNote('');
    setSelectedFile(null);
    setIsModalOpen(true);
  };

  const [isTaskFilterSheetOpen, setIsTaskFilterSheetOpen] = useState(false);
  const [taskToDelete, setTaskToDelete] = useState<{ id: string; name: string } | null>(null);

  const handleDeleteDirectTask = (taskId: string, taskName: string) => {
    const target = tasks.find(t => t.id === taskId);
    if (target && !canDeleteTask(user, target)) {
      triggerToast('Người theo dõi và người nhận việc không có quyền xóa công việc!', 'warning');
      return;
    }
    setTaskToDelete({ id: taskId, name: taskName });
  };

  const handleConfirmDeleteTask = async () => {
    if (!taskToDelete) return;
    const target = tasks.find(t => t.id === taskToDelete.id);
    const store = useRealtimeStore.getState();
    await store.deleteTask(taskToDelete.id);

    if (target && store.addNotification) {
      const assignerId = target.assignerId || 'admin';
      const assignerName = target.assignerName || 'Quản lý';
      const parts = String(target.assignedEngineerName || '').split('|');
      const engIds = (parts.length > 1 ? parts[1] : (target.assignedEngineerId || '')).split(',').map(s => s.trim()).filter(Boolean);
      const engNames = (parts[0] || (target.assignedEngineerName || '')).split(',').map(s => s.trim()).filter(Boolean);
      const followerIds = target.followerIds || [];
      const followerNames = target.followerNames || [];

      const currentUserId = user?.id || '';
      const currentUserName = user?.name || user?.username || 'Người dùng';

      const targetIds = Array.from(new Set([assignerId, ...engIds, ...followerIds])).filter(id => id && id !== currentUserId);
      const targetNames = Array.from(new Set([assignerName, ...engNames, ...followerNames])).filter(Boolean);

      if (targetIds.length > 0) {
        await store.addNotification({
          title: `Xóa công việc: ${target.name}`,
          message: `${currentUserName} đã XÓA công việc "${target.name}" [${target.projectName || target.projectCode || 'Dự án'}].`,
          type: `task_deleted:::${targetIds.join(',')}:::${targetNames.join(',')}`,
          icon: 'delete',
          senderId: currentUserId,
          senderName: currentUserName
        });
      }
    }

    triggerToast(`Đã xóa công việc "${taskToDelete.name}"!`, 'success');
    setTaskToDelete(null);
  };

  useEffect(() => {
    if (highlightedTaskId) {
      const found = tasks.find(t => t.id === highlightedTaskId);
      const shouldOpenDiscussion = searchParams.get('discuss') === 'true' || found?.status === 'Có thắc mắc';
      if (found && shouldOpenDiscussion) {
        setDiscussionTask(found);
      }
    }
  }, [highlightedTaskId, tasks, searchParams]);

  useEffect(() => {
    const qTab = searchParams.get('tab') as 'overview' | 'project_tasks' | 'unassigned' | 'assigned' | 'completed' | 'direct' | 'my-tasks' | null;
    const qStatus = searchParams.get('status') as 'all' | 'unassigned' | 'pending' | 'in_progress' | 'review' | 'completed' | 'overdue' | null;
    const qProject = searchParams.get('project');
    const qPeriod = searchParams.get('period') as TimePeriodType | null;

    if (qProject) {
      setFilterProjectCode(qProject);
    }
    if (qPeriod) {
      setFilterPeriodType(qPeriod);
    }

    if (qTab === 'overview') {
      navigate('/tasks-overview', { replace: true });
      return;
    } else if (qTab === 'direct') {
      setActiveTab('direct');
      if (qStatus && ['all', 'pending', 'in_progress', 'review', 'completed', 'overdue'].includes(qStatus)) {
        setDirectFilterStatus(qStatus as any);
      }
    } else if (qTab === 'unassigned' || qTab === 'assigned') {
      setActiveTab('project_tasks');
      setProjectFilterStatus('unassigned');
    } else if (qTab === 'completed') {
      setActiveTab('project_tasks');
      setProjectFilterStatus('completed');
    } else if (qTab === 'project_tasks') {
      setActiveTab('project_tasks');
      if (qStatus && ['all', 'unassigned', 'pending', 'in_progress', 'review', 'completed', 'overdue'].includes(qStatus)) {
        setProjectFilterStatus(qStatus);
      }
    } else if (qStatus && ['all', 'unassigned', 'pending', 'in_progress', 'review', 'completed', 'overdue'].includes(qStatus)) {
      setActiveTab('project_tasks');
      setProjectFilterStatus(qStatus);
    } else if ((location.state as any)?.tab) {
      const stTab = (location.state as any).tab;
      if (stTab === 'direct') {
        setActiveTab('direct');
      } else {
        setActiveTab('project_tasks');
        // Chỉ reset về unassigned nếu không có qStatus và highlight trong URL
        if (!qStatus && !searchParams.get('highlight')) {
          setProjectFilterStatus('unassigned');
        }
      }
    }
    if (highlightedTaskId || highlightKeyword) {
      setIsHighlightActive(true);
    }
  }, [location.state, searchParams, highlightedTaskId, highlightKeyword]);

  // Initial fetch for tasks (live sync is handled by Supabase Realtime)
  useEffect(() => {
    useRealtimeStore.getState().fetchTasks(undefined);
  }, []);

  // Danh sách công việc dự án (không bao gồm việc nội bộ / trực tiếp)
  const projectAllTasks = useMemo(() => {
    return tasks.filter(t => !isTaskSectionHeaderItem(t) && !t.isSectionHeader && !(
      t.sectionName === 'Giao việc trực tiếp' ||
      t.projectCode === 'COMPANY' ||
      (t.code && t.code.startsWith('TASK-DIRECT'))
    ));
  }, [tasks]);

  const projectKpiStats = useMemo(() => {
    const todayStr = new Date().toISOString().split('T')[0];
    const dateRange = getDateRangeForPeriod(filterPeriodType, {
      startDate: filterCustomStart,
      endDate: filterCustomEnd
    });
    const selectedEng = filterEmployeeId !== 'all' ? engineers.find(e => e.id === filterEmployeeId) : null;

    let list = projectAllTasks;
    if (filterProjectCode !== 'all') {
      const fCode = filterProjectCode.trim().toUpperCase();
      list = list.filter(t => (t.projectCode || '').trim().toUpperCase() === fCode);
    }
    // Lọc theo Nhân viên
    if (selectedEng) {
      list = list.filter(t => isTaskAssignedToPerson(t, selectedEng));
    }
    // Lọc theo Thời gian (Ngày / Tháng / Quý)
    if (dateRange) {
      list = list.filter(t => isTaskInPeriod(t, dateRange));
    }

    const total = list.length;
    const unassigned = list.filter(t => (!t.assignedEngineerId && !t.assignedEngineerName) || (t.status === 'Chưa làm' && !t.assignedEngineerId)).length;
    const pending = list.filter(t => !isTaskActuallyDone(t) && (t.status === 'Chờ nhận việc' || t.status === 'Có thắc mắc')).length;
    const inProgress = list.filter(t => !isTaskActuallyDone(t) && t.status === 'Đang làm').length;
    const review = list.filter(t => !isTaskActuallyDone(t) && t.status === 'Chờ nghiệm thu').length;
    const completed = list.filter(t => isTaskActuallyDone(t)).length;
    const overdue = list.filter(t => {
      if (isTaskActuallyDone(t)) return false;
      if (!t.dueDate) return false;
      return String(t.dueDate).split('T')[0] < todayStr;
    }).length;

    return { total, unassigned, pending, inProgress, review, completed, overdue };
  }, [projectAllTasks, filterProjectCode, filterEmployeeId, filterPeriodType, filterCustomStart, filterCustomEnd, engineers]);

  const projectDisplayedTasks = useMemo(() => {
    const todayStr = new Date().toISOString().split('T')[0];
    const dateRange = getDateRangeForPeriod(filterPeriodType, {
      startDate: filterCustomStart,
      endDate: filterCustomEnd
    });
    const selectedEng = filterEmployeeId !== 'all' ? engineers.find(e => e.id === filterEmployeeId) : null;

    let list = projectAllTasks;

    if (filterProjectCode !== 'all') {
      const fCode = filterProjectCode.trim().toUpperCase();
      list = list.filter(t => (t.projectCode || '').trim().toUpperCase() === fCode);
    }

    // Lọc theo Nhân viên
    if (selectedEng) {
      list = list.filter(t => isTaskAssignedToPerson(t, selectedEng));
    }

    // Lọc theo Thời gian (Ngày / Tháng / Quý)
    if (dateRange) {
      list = list.filter(t => isTaskInPeriod(t, dateRange));
    }

    if (projectFilterStatus === 'unassigned') {
      list = list.filter(t => (!t.assignedEngineerId && !t.assignedEngineerName) || (t.status === 'Chưa làm' && !t.assignedEngineerId));
    } else if (projectFilterStatus === 'pending') {
      list = list.filter(t => !isTaskActuallyDone(t) && (t.status === 'Chờ nhận việc' || t.status === 'Có thắc mắc'));
    } else if (projectFilterStatus === 'in_progress') {
      list = list.filter(t => !isTaskActuallyDone(t) && t.status === 'Đang làm');
    } else if (projectFilterStatus === 'review') {
      list = list.filter(t => !isTaskActuallyDone(t) && t.status === 'Chờ nghiệm thu');
    } else if (projectFilterStatus === 'completed') {
      list = list.filter(t => isTaskActuallyDone(t));
    } else if (projectFilterStatus === 'overdue') {
      list = list.filter(t => {
        if (isTaskActuallyDone(t)) return false;
        if (!t.dueDate) return false;
        return String(t.dueDate).split('T')[0] < todayStr;
      });
    }

    if (projectSearch.trim()) {
      const q = projectSearch.toLowerCase().trim();
      list = list.filter(t => 
        t.name?.toLowerCase().includes(q) ||
        t.sectionName?.toLowerCase().includes(q) ||
        t.assignedEngineerName?.toLowerCase().includes(q) ||
        t.projectName?.toLowerCase().includes(q) ||
        t.projectCode?.toLowerCase().includes(q) ||
        t.notes?.toLowerCase().includes(q)
      );
    }

    return list.sort((a, b) => {
      if (highlightedTaskId && a.id === highlightedTaskId) return -1;
      if (highlightedTaskId && b.id === highlightedTaskId) return 1;

      const timeA = a.updatedAt || a.createdAt ? new Date(a.updatedAt || a.createdAt!).getTime() : 0;
      const timeB = b.updatedAt || b.createdAt ? new Date(b.updatedAt || b.createdAt!).getTime() : 0;
      return timeB - timeA;
    });
  }, [projectAllTasks, filterProjectCode, filterEmployeeId, filterPeriodType, filterCustomStart, filterCustomEnd, engineers, projectFilterStatus, projectSearch, highlightedTaskId]);

  // Trạng thái thu gọn / mở rộng nhóm dự án
  const [collapsedProjects, setCollapsedProjects] = useState<Record<string, boolean>>({});
  const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>({});
  const toggleCollapseProject = (pCode: string) => {
    setCollapsedProjects(prev => ({ ...prev, [pCode]: !prev[pCode] }));
  };

  // Nhóm công việc theo từng dự án để hiển thị tinh gọn, không lặp lại cột Dự án
  const groupedProjectTasks = useMemo(() => {
    const map = new Map<string, typeof projectDisplayedTasks>();
    projectDisplayedTasks.forEach(t => {
      const pCode = t.projectCode || 'OTHER';
      if (!map.has(pCode)) {
        map.set(pCode, []);
      }
      map.get(pCode)!.push(t);
    });

    const groups: { project: { code: string; name: string; priority?: string }; tasks: typeof projectDisplayedTasks }[] = [];
    map.forEach((tList, pCode) => {
      const proj = projects.find(p => p.code === pCode) || { code: pCode, name: tList[0]?.projectName || pCode, priority: 'normal' };
      groups.push({ project: proj, tasks: tList });
    });

    // Luôn ưu tiên theo cấp bậc dự án (Cấp 1 > Cấp 2 > Cấp 3 > Cấp 4) lên trước
    groups.sort((a, b) => {
      const prioA = getProjectPriorityWeight(a.project.priority);
      const prioB = getProjectPriorityWeight(b.project.priority);
      if (prioA !== prioB) return prioA - prioB;
      return a.project.name.localeCompare(b.project.name, 'vi', { numeric: true });
    });

    return groups;
  }, [projectDisplayedTasks, projects]);

  // Danh sách công việc giao trực tiếp
  const directAllTasks = useMemo(() => {
    return tasks.filter(t => !t.isSectionHeader && (
      t.sectionName === 'Giao việc trực tiếp' ||
      t.projectCode === 'COMPANY' ||
      (t.code && t.code.startsWith('TASK-DIRECT'))
    ));
  }, [tasks]);

  const directKpiStats = useMemo(() => {
    const todayStr = new Date().toISOString().split('T')[0];
    const dateRange = getDateRangeForPeriod(filterPeriodType, {
      startDate: filterCustomStart,
      endDate: filterCustomEnd
    });
    const selectedEng = filterEmployeeId !== 'all' ? engineers.find(e => e.id === filterEmployeeId) : null;

    let list = directAllTasks;
    // Lọc theo Nhân viên
    if (selectedEng) {
      list = list.filter(t => isTaskAssignedToPerson(t, selectedEng));
    }
    // Lọc theo Thời gian (Ngày / Tháng / Quý)
    if (dateRange) {
      list = list.filter(t => isTaskInPeriod(t, dateRange));
    }

    const total = list.length;
    const completed = list.filter(t => isTaskActuallyDone(t)).length;
    const inProgress = list.filter(t => !isTaskActuallyDone(t) && t.status === 'Đang làm').length;
    const pending = list.filter(t => !isTaskActuallyDone(t) && (t.status === 'Chờ nhận việc' || t.status === 'Có thắc mắc')).length;
    const review = list.filter(t => !isTaskActuallyDone(t) && t.status === 'Chờ nghiệm thu').length;
    const overdue = list.filter(t => {
      if (isTaskActuallyDone(t)) return false;
      if (!t.dueDate) return false;
      const due = String(t.dueDate).split('T')[0];
      return due < todayStr;
    }).length;

    return { total, completed, inProgress, pending, review, overdue };
  }, [directAllTasks, filterEmployeeId, filterPeriodType, filterCustomStart, filterCustomEnd, engineers]);

  const directDisplayedTasks = useMemo(() => {
    const todayStr = new Date().toISOString().split('T')[0];
    const dateRange = getDateRangeForPeriod(filterPeriodType, {
      startDate: filterCustomStart,
      endDate: filterCustomEnd
    });
    const selectedEng = filterEmployeeId !== 'all' ? engineers.find(e => e.id === filterEmployeeId) : null;

    let list = directAllTasks;

    // Lọc theo Nhân viên
    if (selectedEng) {
      list = list.filter(t => isTaskAssignedToPerson(t, selectedEng));
    }

    // Lọc theo Thời gian (Ngày / Tháng / Quý)
    if (dateRange) {
      list = list.filter(t => isTaskInPeriod(t, dateRange));
    }

    if (directFilterStatus === 'pending') {
      list = list.filter(t => !isTaskActuallyDone(t) && (t.status === 'Chờ nhận việc' || t.status === 'Có thắc mắc'));
    } else if (directFilterStatus === 'in_progress') {
      list = list.filter(t => !isTaskActuallyDone(t) && t.status === 'Đang làm');
    } else if (directFilterStatus === 'review') {
      list = list.filter(t => !isTaskActuallyDone(t) && t.status === 'Chờ nghiệm thu');
    } else if (directFilterStatus === 'completed') {
      list = list.filter(t => isTaskActuallyDone(t));
    } else if (directFilterStatus === 'overdue') {
      list = list.filter(t => {
        if (isTaskActuallyDone(t)) return false;
        if (!t.dueDate) return false;
        return String(t.dueDate).split('T')[0] < todayStr;
      });
    }

    if (directSearch.trim()) {
      const q = directSearch.toLowerCase().trim();
      list = list.filter(t => 
        t.name?.toLowerCase().includes(q) ||
        t.assignedEngineerName?.toLowerCase().includes(q) ||
        t.projectName?.toLowerCase().includes(q) ||
        t.notes?.toLowerCase().includes(q)
      );
    }

    return list.sort((a, b) => {
      const timeA = a.updatedAt || a.createdAt ? new Date(a.updatedAt || a.createdAt!).getTime() : 0;
      const timeB = b.updatedAt || b.createdAt ? new Date(b.updatedAt || b.createdAt!).getTime() : 0;
      return timeB - timeA;
    });
  }, [directAllTasks, filterEmployeeId, filterPeriodType, filterCustomStart, filterCustomEnd, engineers, directFilterStatus, directSearch]);

  const effectivePageSize = tablePageSize || 25;

  const paginatedDirectTasks = useMemo(() => {
    if (tablePaginationMode === 'infinite') {
      return directDisplayedTasks.slice(0, directVisibleLimit);
    }
    const start = (directTaskPage - 1) * effectivePageSize;
    return directDisplayedTasks.slice(start, start + effectivePageSize);
  }, [directDisplayedTasks, directTaskPage, tablePaginationMode, directVisibleLimit, effectivePageSize]);

  const directTotalPages = Math.max(1, Math.ceil(directDisplayedTasks.length / effectivePageSize));

  useEffect(() => {
    setDirectTaskPage(1);
    setDirectVisibleLimit(effectivePageSize);
  }, [filterEmployeeId, filterPeriodType, filterCustomStart, filterCustomEnd, directFilterStatus, directSearch, effectivePageSize]);

  const paginatedProjectTasks = useMemo(() => {
    if (tablePaginationMode === 'infinite') {
      return projectDisplayedTasks.slice(0, projectVisibleLimit);
    }
    const start = (projectTaskPage - 1) * effectivePageSize;
    return projectDisplayedTasks.slice(start, start + effectivePageSize);
  }, [projectDisplayedTasks, projectTaskPage, tablePaginationMode, projectVisibleLimit, effectivePageSize]);

  const projectTotalPages = Math.max(1, Math.ceil(projectDisplayedTasks.length / effectivePageSize));

  useEffect(() => {
    setProjectTaskPage(1);
    setProjectVisibleLimit(effectivePageSize);
  }, [filterProjectCode, projectFilterStatus, filterEmployeeId, filterPeriodType, filterCustomStart, filterCustomEnd, projectSearch, effectivePageSize]);

  // Group paginated project tasks by project
  const paginatedGroupedProjectTasks = useMemo(() => {
    const map = new Map<string, typeof paginatedProjectTasks>();
    paginatedProjectTasks.forEach(t => {
      const pCode = t.projectCode || t.projectName || 'KHAC';
      if (!map.has(pCode)) {
        map.set(pCode, []);
      }
      map.get(pCode)!.push(t);
    });

    const groups: { project: { code: string; name: string; priority?: string }; tasks: typeof paginatedProjectTasks }[] = [];
    map.forEach((tList, pCode) => {
      const proj = projects.find(p => p.code === pCode || p.name === pCode);
      groups.push({
        project: { code: pCode, name: proj?.name || pCode, priority: proj?.priority },
        tasks: tList
      });
    });

    // Luôn ưu tiên theo cấp bậc dự án (Cấp 1 > Cấp 2 > Cấp 3 > Cấp 4) lên trước
    groups.sort((a, b) => {
      const prioA = getProjectPriorityWeight(a.project.priority);
      const prioB = getProjectPriorityWeight(b.project.priority);
      if (prioA !== prioB) return prioA - prioB;
      return a.project.name.localeCompare(b.project.name, 'vi', { numeric: true });
    });

    return groups;
  }, [paginatedProjectTasks, projects]);

  // Lọc danh sách kỹ sư / nhân viên thuộc các dự án của những task đang được chọn giao việc
  const assignableEngineers = useMemo(() => {
    if (selectedTaskIds.length === 0) {
      if (filterProjectCode && filterProjectCode !== 'all') {
        return getEngineersForProject(filterProjectCode, engineers, projects);
      }
      return engineers;
    }

    const selectedTasks = tasks.filter(t => selectedTaskIds.includes(t.id));
    const projectCodes = Array.from(new Set(selectedTasks.map(t => t.projectCode || t.projectName).filter(Boolean)));

    if (projectCodes.length === 0) {
      return engineers;
    }

    // Nếu tất cả các task thuộc 1 dự án (phổ biến nhất)
    if (projectCodes.length === 1) {
      return getEngineersForProject(projectCodes[0], engineers, projects);
    }

    // Nếu chọn nhiều task thuộc nhiều dự án khác nhau: nhân sự phải thuộc TẤT CẢ các dự án đó (intersection) hoặc nếu không có ai thì lấy union
    const candidateSets = projectCodes.map(pCode => getEngineersForProject(pCode, engineers, projects));
    const commonEngineers = candidateSets.reduce((acc, currentList) => {
      const currentIds = new Set(currentList.map(e => e.id));
      return acc.filter(e => currentIds.has(e.id));
    });

    if (commonEngineers.length > 0) {
      return commonEngineers;
    }

    // Fallback: union of engineers in those projects
    const allProjEngIds = new Set<string>();
    const unionEngs: typeof engineers = [];
    candidateSets.forEach(list => {
      list.forEach(eng => {
        if (!allProjEngIds.has(eng.id)) {
          allProjEngIds.add(eng.id);
          unionEngs.push(eng);
        }
      });
    });

    return unionEngs;
  }, [selectedTaskIds, tasks, filterProjectCode, engineers, projects]);

  useEffect(() => {
    if (isHighlightActive && (highlightedTaskId || highlightKeyword)) {
      const timer = setTimeout(() => {
        const elem = document.querySelector('.highlighted-task-assignment-row');
        if (elem) {
          elem.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }, 400);
      const fadeTimer = setTimeout(() => setIsHighlightActive(false), 9000);
      return () => {
        clearTimeout(timer);
        clearTimeout(fadeTimer);
      };
    }
  }, [isHighlightActive, highlightedTaskId, highlightKeyword, projectDisplayedTasks, directDisplayedTasks]);

  const handleToggleSelectAll = () => {
    if (selectedTaskIds.length > 0) {
      setSelectedTaskIds([]);
    } else if (groupedProjectTasks.length > 0) {
      setSelectedTaskIds(groupedProjectTasks[0].tasks.map(t => t.id));
    }
  };

  const handleToggleProjectGroup = (groupTasks: typeof projectDisplayedTasks) => {
    const groupIds = groupTasks.map(t => t.id);
    const isAllGroupSelected = groupIds.length > 0 && groupIds.every(id => selectedTaskIds.includes(id));
    if (isAllGroupSelected) {
      setSelectedTaskIds(prev => prev.filter(id => !groupIds.includes(id)));
    } else {
      setSelectedTaskIds(prev => Array.from(new Set([...prev, ...groupIds])));
    }
  };

  const handleToggleTask = (id: string) => {
    setSelectedTaskIds(prev => 
      prev.includes(id) ? prev.filter(tId => tId !== id) : [...prev, id]
    );
  };

  const handleAssign = () => {
    if (selectedEngineerIds.length === 0) {
      triggerToast('Vui lòng chọn ít nhất 1 người phụ trách!', 'warning');
      return;
    }
    if (selectedTaskIds.length === 0) {
      triggerToast('Vui lòng chọn ít nhất 1 hạng mục!', 'warning');
      return;
    }

    const selectedTasks = tasks.filter(t => selectedTaskIds.includes(t.id));
    const readyTasks = selectedTasks.filter(t => isTaskReadyForAssignment(t, materialPlans).ready);
    const unreadyCount = selectedTasks.length - readyTasks.length;

    if (readyTasks.length === 0) {
      triggerToast('Tất cả các công việc được chọn đều chưa đủ điều kiện giao việc (Yêu cầu: "Đáp ứng" và "Đã có hàng")!', 'warning');
      return;
    }

    if (unreadyCount > 0) {
      triggerToast(`Đã bỏ qua ${unreadyCount} công việc chưa đủ điều kiện (Chưa "Đáp ứng" & "Đã có hàng").`, 'warning');
    }

    const selectedEngs = engineers.filter(e => selectedEngineerIds.includes(e.id));
    const engNamesStr = selectedEngs.map(e => e.name).join(', ');
    const engIdsStr = selectedEngs.map(e => e.id).join(',');
    const firstEngId = selectedEngs[0]?.id || '';
    const formattedAssigneeName = `${engNamesStr}|${engIdsStr}`;

    const assignerId = user?.id || '';
    const assignerName = user?.name || user?.username || 'Quản lý';

    const followerEngs = engineers.filter(e => batchFollowerIds.includes(e.id));
    const followerNames = followerEngs.map(e => e.name);

    readyTasks.forEach(task => {
      const id = task.id;
      const existingTask = task;
      let updatedNotes = existingTask?.notes || '';
      if (assignNote.trim() || selectedFile) {
        updatedNotes = appendTaskDiscussion(updatedNotes, {
          senderId: assignerId,
          senderName: assignerName,
          senderRole: 'Người giao việc',
          type: 'assign_note',
          content: assignNote.trim(),
          fileUrl: selectedFile?.url,
          fileType: selectedFile?.type,
          fileName: selectedFile?.name
        });
      }
      const isTaskDoneOrCompleted = existingTask && (existingTask.status === 'Hoàn thành' || existingTask.status === 'Chờ nghiệm thu' || existingTask.isDone || (existingTask.progress ?? 0) >= 1 || existingTask.constrStatus === 'Đã hoàn thành');
      const prevEngIds = (existingTask?.assignedEngineerName?.includes('|')
        ? existingTask.assignedEngineerName.split('|')[1]
        : existingTask?.assignedEngineerId || ''
      ).split(',').map((s: string) => s.trim()).filter(Boolean).sort().join(',');
      const nextEngIds = [...selectedEngs.map(e => e.id)].sort().join(',');
      const keepActiveStatus = prevEngIds === nextEngIds && (existingTask?.status === 'Đang làm' || existingTask?.status === 'Có thắc mắc');
      const nextStatus = isTaskDoneOrCompleted
        ? (existingTask.status === 'Chờ nghiệm thu' ? 'Chờ nghiệm thu' : 'Hoàn thành')
        : keepActiveStatus
          ? existingTask.status
          : 'Chờ nhận việc';

      assignTask(id, {
        assignedEngineerId: firstEngId,
        assignedEngineerName: formattedAssigneeName,
        followerIds: batchFollowerIds.length > 0 ? batchFollowerIds : undefined,
        followerNames: followerNames.length > 0 ? followerNames : undefined,
        assignerId: assignerId,
        assignerName: assignerName,
        dueDate: batchDueDate ? batchDueDate : existingTask?.dueDate,
        status: nextStatus,
        notes: updatedNotes
      });
    });

    const store = useRealtimeStore.getState();
    store.logActivity(`Quản lý ${assignerName} đã GIAO ${readyTasks.length} CÔNG VIỆC cho ${engNamesStr}`, 'Hệ thống');

    if (store.addNotification) {
      const deadlineText = batchDueDate ? ` (Hạn hoàn thành: ${batchDueDate.split('-').reverse().join('/')})` : '';
      store.addNotification({
        title: `Giao việc: ${engNamesStr}`,
        message: `${assignerName} đã giao ${readyTasks.length} công việc mới cho ${engNamesStr}${deadlineText}${assignNote.trim() ? `: "${assignNote.trim()}"` : ''}${selectedFile ? (selectedFile.type === 'image' ? ' [Kèm 1 hình ảnh]' : ` [Kèm tệp: ${selectedFile.name}]`) : '.'}`,
        link: '/my-tasks?tab=pending&category=project',
        type: `task_assigned:::${engIdsStr}:::${engNamesStr}`,
        icon: 'assignment_ind',
        senderId: assignerId,
        senderName: assignerName
      });

      if (batchFollowerIds.length > 0) {
        store.addNotification({
          title: `Theo dõi ${selectedTaskIds.length} công việc mới`,
          message: `${assignerName} đã thêm bạn vào danh sách THEO DÕI ${selectedTaskIds.length} công việc giao cho ${engNamesStr}${deadlineText}.`,
          link: '/my-tasks?category=project',
          type: `task_follower:::${batchFollowerIds.join(',')}:::${followerNames.join(',')}`,
          icon: 'visibility',
          senderId: assignerId,
          senderName: assignerName
        });
      }
    }

    triggerToast(`Đã giao ${selectedTaskIds.length} hạng mục cho ${engNamesStr}!`, 'success');
    setSelectedTaskIds([]);
    setIsModalOpen(false);
    setSelectedEngineerIds([]);
    setAssigneeSearchQuery('');
    setBatchFollowerIds([]);
    setBatchDueDate('');
    setAssignNote('');
    setSelectedFile(null);
    setShowAttachMenu(false);
  };

  const [isScrolledHorizontally, setIsScrolledHorizontally] = useState(false);

  const handleDirectTableScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const scrollLeft = e.currentTarget.scrollLeft;
    if (scrollLeft > 10 && !isScrolledHorizontally) {
      setIsScrolledHorizontally(true);
    } else if (scrollLeft <= 10 && isScrolledHorizontally) {
      setIsScrolledHorizontally(false);
    }
    if (tablePaginationMode === 'infinite') {
      const { scrollTop, scrollHeight, clientHeight } = e.currentTarget;
      if (scrollHeight - (scrollTop + clientHeight) < 350) {
        if (directVisibleLimit < directDisplayedTasks.length) {
          setDirectVisibleLimit(prev => Math.min(directDisplayedTasks.length, prev + effectivePageSize));
        }
      }
    }
  };

  const handleProjectTableScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const scrollLeft = e.currentTarget.scrollLeft;
    if (scrollLeft > 10 && !isScrolledHorizontally) {
      setIsScrolledHorizontally(true);
    } else if (scrollLeft <= 10 && isScrolledHorizontally) {
      setIsScrolledHorizontally(false);
    }
    if (tablePaginationMode === 'infinite') {
      const { scrollTop, scrollHeight, clientHeight } = e.currentTarget;
      if (scrollHeight - (scrollTop + clientHeight) < 350) {
        if (projectVisibleLimit < projectDisplayedTasks.length) {
          setProjectVisibleLimit(prev => Math.min(projectDisplayedTasks.length, prev + effectivePageSize));
        }
      }
    }
  };

  const isAdmin = isDirector(user) || isSystemAdmin(user) || user?.role === 'pm';
  const canAccessAssignment = isAdmin || hasPermission(user, 'ASSIGN_TASKS');

  if (!canAccessAssignment) {
    return <Navigate to="/my-tasks" replace />;
  }

  return (
    <div className="flex flex-col flex-1 h-full w-full max-w-full min-w-0 bg-slate-50 overflow-x-hidden select-none">
      <div className="border-b border-slate-200 bg-white shadow-xs pl-3 pr-28 md:pr-20 min-h-[44px] md:min-h-[48px] py-1 md:py-0 flex flex-wrap items-center justify-between gap-2 relative z-50 shrink-0 no-drag-region electron-no-drag" style={{ WebkitAppRegion: 'no-drag' } as any}>
        <div className="flex items-center gap-1.5 shrink-0 min-w-0">
          <MobileMenuTrigger />
          <span className="page-title text-sm md:text-base font-extrabold text-slate-900 border-l-4 border-primary pl-2 shrink-0">
            Công việc
          </span>
          <span className="hidden md:inline material-symbols-outlined text-slate-500 text-[13px] shrink-0 select-none">
            arrow_forward_ios
          </span>
          <h1 className="hidden md:inline text-sm md:text-base font-bold text-slate-700 shrink-0">
            {activeTab === 'direct' ? 'Phát sinh' : 'Dự án'}
          </h1>
        </div>

        {activeTab !== 'direct' && (
          <div className="hidden md:flex items-center gap-2 ml-auto -mr-3 shrink-0">
            <EmployeePeriodToolbar
              engineers={engineers}
              selectedEmployeeId={filterEmployeeId}
              onEmployeeChange={setFilterEmployeeId}
              projects={projects}
              selectedProjectCode={filterProjectCode}
              onProjectChange={setFilterProjectCode}
              projectStatusFilter={projectFilterStatus}
              onProjectStatusChange={(val) => setProjectFilterStatus(val as any)}
              projectStatusOptions={[
                { value: 'all', label: `Tất cả (${projectKpiStats.total})` },
                { value: 'unassigned', label: `Cần phân công (${projectKpiStats.unassigned})` },
                { value: 'pending', label: `Chờ nhận (${projectKpiStats.pending})` },
                { value: 'in_progress', label: `Đang làm (${projectKpiStats.inProgress})` },
                { value: 'review', label: `Chờ nghiệm thu (${projectKpiStats.review})` },
                { value: 'completed', label: `Hoàn thành (${projectKpiStats.completed})` },
                ...(projectKpiStats.overdue > 0 ? [{ value: 'overdue', label: `Quá hạn (${projectKpiStats.overdue})` }] : []),
              ]}
              periodType={filterPeriodType}
              onPeriodChange={setFilterPeriodType}
              customStartDate={filterCustomStart}
              customEndDate={filterCustomEnd}
              onCustomRangeChange={(start, end) => {
                setFilterCustomStart(start);
                setFilterCustomEnd(end);
              }}
            />

            <div className="relative w-56 lg:w-64 shrink-0">
              <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500 text-[15px]">search</span>
              <input
                type="text"
                value={projectSearch}
                onChange={(e) => setProjectSearch(e.target.value)}
                placeholder="Tìm việc dự án..."
                className="w-full h-8 pl-8 pr-3 bg-slate-100 border border-transparent rounded-md text-xs focus:bg-white focus:border-slate-300 focus:ring-1 focus:ring-primary/30 outline-none transition-all"
              />
            </div>

            <button
              disabled={selectedTaskIds.length === 0}
              onClick={() => setIsModalOpen(true)}
              className={`ui-btn-toolbar rounded-md font-bold shadow-xs transition-all ${
                selectedTaskIds.length > 0 ? 'bg-primary text-white hover:bg-primary/90 cursor-pointer' : 'bg-slate-200 text-slate-500 cursor-not-allowed'
              }`}
            >
              <span className="material-symbols-outlined text-[15px]">send</span>
              <span>Giao việc {selectedTaskIds.length > 0 ? `(${selectedTaskIds.length})` : ''}</span>
            </button>
          </div>
        )}
        {activeTab === 'direct' && (
          <div className="hidden md:flex items-center gap-2 ml-auto -mr-3 shrink-0">
            <EmployeePeriodToolbar
              engineers={engineers}
              selectedEmployeeId={filterEmployeeId}
              onEmployeeChange={setFilterEmployeeId}
              projects={projects}
              selectedProjectCode={filterProjectCode}
              onProjectChange={setFilterProjectCode}
              projectStatusFilter={directFilterStatus}
              onProjectStatusChange={(val) => setDirectFilterStatus(val as any)}
              projectStatusOptions={[
                { value: 'all', label: `Tất cả (${directKpiStats.total})` },
                { value: 'pending', label: `Chờ nhận (${directKpiStats.pending})` },
                { value: 'in_progress', label: `Đang làm (${directKpiStats.inProgress})` },
                { value: 'review', label: `Chờ nghiệm thu (${directKpiStats.review})` },
                { value: 'completed', label: `Hoàn thành (${directKpiStats.completed})` },
                ...(directKpiStats.overdue > 0 ? [{ value: 'overdue', label: `Trễ hạn (${directKpiStats.overdue})` }] : []),
              ]}
              periodType={filterPeriodType}
              onPeriodChange={setFilterPeriodType}
              customStartDate={filterCustomStart}
              customEndDate={filterCustomEnd}
              onCustomRangeChange={(start, end) => {
                setFilterCustomStart(start);
                setFilterCustomEnd(end);
              }}
            />

            <div className="relative w-56 lg:w-64 shrink-0">
              <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500 text-[15px]">search</span>
              <input
                type="text"
                value={directSearch}
                onChange={(e) => setDirectSearch(e.target.value)}
                placeholder="Tìm nội dung, người nhận, ghi chú..."
                className="w-full h-8 pl-8 pr-3 bg-slate-100 border border-transparent rounded-md text-xs focus:bg-white focus:border-slate-300 focus:ring-1 focus:ring-primary/30 outline-none transition-all"
              />
            </div>

            <button
              type="button"
              onClick={openCreateDirectModal}
              className="ui-btn-toolbar rounded-md bg-[#002060] hover:bg-blue-900 text-white font-bold shadow-xs transition-all cursor-pointer"
            >
              <span className="material-symbols-outlined text-[15px]">add</span>
              <span>Giao việc</span>
            </button>
          </div>
        )}
      </div>



      {activeTab === 'direct' ? (
        /* GIAO DIỆN GIAO VIỆC TRỰC TIẾP / VIỆC PHÁT SINH (EDGE-TO-EDGE & TỐI ƯU MOBILE) */
        <div className="flex-1 w-full max-w-full min-w-0 overflow-y-auto overflow-x-hidden flex flex-col bg-white custom-scrollbar pb-[calc(7rem+env(safe-area-inset-bottom,0px))] md:pb-0">
          {/* Desktop Tab Overview */}
          <div className="hidden md:block">
            <TabOverview
              kpis={[
                {
                  id: 'all',
                  label: 'Tổng việc',
                  value: directKpiStats.total,
                  active: directFilterStatus === 'all',
                  onClick: () => setDirectFilterStatus('all'),
                  tone: 'default',
                },
                {
                  id: 'pending',
                  label: 'Chờ nhận',
                  value: directKpiStats.pending,
                  active: directFilterStatus === 'pending',
                  onClick: () => setDirectFilterStatus('pending'),
                  tone: 'info',
                },
                {
                  id: 'in_progress',
                  label: 'Đang làm',
                  value: directKpiStats.inProgress,
                  active: directFilterStatus === 'in_progress',
                  onClick: () => setDirectFilterStatus('in_progress'),
                  tone: 'primary',
                },
                {
                  id: 'overdue',
                  label: 'Quá hạn',
                  value: directKpiStats.overdue,
                  active: directFilterStatus === 'overdue',
                  onClick: () => setDirectFilterStatus('overdue'),
                  tone: 'danger',
                },
                {
                  id: 'completed',
                  label: 'Hoàn thành',
                  value: directKpiStats.completed,
                  active: directFilterStatus === 'completed',
                  onClick: () => setDirectFilterStatus('completed'),
                  tone: 'success',
                },
              ]}
              chartTitle="Phân bố công việc theo trạng thái (Bấm vào cột để lọc)"
              hasChartData={directKpiStats.total > 0}
              chartContent={
                <div className="h-44 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={[
                        { key: 'pending', name: 'Chờ nhận', count: directKpiStats.pending, fill: '#0284c7' },
                        { key: 'in_progress', name: 'Đang làm', count: directKpiStats.inProgress, fill: '#1d4ed8' },
                        { key: 'overdue', name: 'Quá hạn', count: directKpiStats.overdue, fill: '#e11d48' },
                        { key: 'completed', name: 'Hoàn thành', count: directKpiStats.completed, fill: '#059669' },
                      ]}
                      margin={{ top: 8, right: 16, left: 0, bottom: 4 }}
                    >
                      <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#475569' }} axisLine={false} tickLine={false} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} width={32} />
                      <Tooltip cursor={{ fill: '#f1f5f9' }} contentStyle={{ fontSize: '12px', borderRadius: '6px' }} />
                      <Bar
                        dataKey="count"
                        name="Số việc"
                        radius={[4, 4, 0, 0]}
                        barSize={38}
                        className="cursor-pointer"
                        onClick={(entry: any) => {
                          if (entry?.key) setDirectFilterStatus(entry.key);
                        }}
                      >
                        {[
                          { key: 'pending', fill: '#0284c7' },
                          { key: 'in_progress', fill: '#1d4ed8' },
                          { key: 'overdue', fill: '#e11d48' },
                          { key: 'completed', fill: '#059669' },
                        ].map((item) => (
                          <Cell key={item.key} fill={item.fill} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              }
              actionTitle="Việc phát sinh cần xử lý ngay"
              actionItems={tasks
                .filter((t) => !t.projectCode && !isTaskActuallyDone(t))
                .slice(0, 6)
                .map((t) => ({
                  id: String(t.id),
                  title: t.name || 'Công việc không tên',
                  subtitle: `Phụ trách: ${(t as any).assigneeName || (t as any).assignedTo || 'Chưa giao'}${t.dueDate ? ` • Hạn: ${t.dueDate}` : ''}`,
                  badge: String(t.status) === 'pending' ? 'Chờ nhận' : 'Đang làm',
                  badgeTone: String(t.status) === 'pending' ? 'info' : 'warning',
                  onClick: () => setActiveTab('direct'),
                }))}
              emptyActionText="Không có công việc phát sinh nào đang tồn đọng"
            />
          </div>

          {/* Single 5-Column KPI Stat Strip for Mobile */}
          <div className="md:hidden grid grid-cols-5 w-full bg-white border-b border-slate-200 divide-x divide-slate-200 shrink-0 select-none">
            <button
              type="button"
              onClick={() => setDirectFilterStatus('all')}
              className={`py-2 px-1 text-center cursor-pointer transition-colors ${
                directFilterStatus === 'all' ? 'bg-blue-50/40 border-b-2 border-b-[#002060]' : 'hover:bg-slate-50'
              }`}
            >
              <div className="text-base font-extrabold tabular-nums text-slate-900 leading-tight">{directKpiStats.total}</div>
              <div className="text-[11px] font-semibold text-slate-500 truncate mt-0.5">Tổng việc</div>
            </button>

            <button
              type="button"
              onClick={() => setDirectFilterStatus('pending')}
              className={`py-2 px-1 text-center cursor-pointer transition-colors ${
                directFilterStatus === 'pending' ? 'bg-sky-50/60 border-b-2 border-b-sky-600' : 'hover:bg-slate-50'
              }`}
            >
              <div className="text-base font-extrabold tabular-nums text-sky-600 leading-tight">{directKpiStats.pending}</div>
              <div className="text-[11px] font-semibold text-slate-500 truncate mt-0.5">Chờ nhận</div>
            </button>

            <button
              type="button"
              onClick={() => setDirectFilterStatus('in_progress')}
              className={`py-2 px-1 text-center cursor-pointer transition-colors ${
                directFilterStatus === 'in_progress' ? 'bg-blue-50/60 border-b-2 border-b-[#002060]' : 'hover:bg-slate-50'
              }`}
            >
              <div className="text-base font-extrabold tabular-nums text-[#002060] leading-tight">{directKpiStats.inProgress}</div>
              <div className="text-[11px] font-semibold text-slate-500 truncate mt-0.5">Đang làm</div>
            </button>

            <button
              type="button"
              onClick={() => setDirectFilterStatus('overdue')}
              className={`py-2 px-1 text-center cursor-pointer transition-colors ${
                directFilterStatus === 'overdue' ? 'bg-rose-50/60 border-b-2 border-b-rose-600' : 'hover:bg-slate-50'
              }`}
            >
              <div className="text-base font-extrabold tabular-nums text-rose-600 leading-tight">{directKpiStats.overdue}</div>
              <div className="text-[11px] font-semibold text-slate-500 truncate mt-0.5">Quá hạn</div>
            </button>

            <button
              type="button"
              onClick={() => setDirectFilterStatus('completed')}
              className={`py-2 px-1 text-center cursor-pointer transition-colors ${
                directFilterStatus === 'completed' ? 'bg-emerald-50/60 border-b-2 border-b-emerald-600' : 'hover:bg-slate-50'
              }`}
            >
              <div className="text-base font-extrabold tabular-nums text-emerald-600 leading-tight">{directKpiStats.completed}</div>
              <div className="text-[11px] font-semibold text-slate-500 truncate mt-0.5">Xong</div>
            </button>
          </div>

          {/* MOBILE DIRECT TASK SUB-TOOLBAR FILTERS */}
          <div className="md:hidden w-full bg-white border-b border-slate-200 px-3 py-2 flex items-center gap-2 shrink-0">
            <div className="relative flex-1 min-w-0">
              <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500 text-[16px]">
                search
              </span>
              <input
                type="text"
                value={directSearch}
                onChange={(e) => setDirectSearch(e.target.value)}
                placeholder="Tìm việc phát sinh..."
                className="w-full bg-slate-50 border border-slate-200 rounded-md pl-8 pr-2 h-9 text-xs font-medium focus:outline-none focus:border-[#002060] focus:bg-white transition-all"
              />
            </div>

            {/* Filter Trigger Button */}
            <button
              type="button"
              onClick={() => setIsTaskFilterSheetOpen(true)}
              className="h-9 px-3 rounded-md border border-slate-200 bg-white text-slate-800 text-xs font-semibold flex items-center gap-1 shrink-0 cursor-pointer active:opacity-90 transition-all shadow-2xs"
            >
              <span className="material-symbols-outlined text-sm">tune</span>
              <span>Lọc</span>
              {(filterEmployeeId !== 'all' || directFilterStatus !== 'all') && (
                <span className="w-1.5 h-1.5 rounded-full bg-[#002060] shrink-0" />
              )}
            </button>

            <button
              type="button"
              onClick={openCreateDirectModal}
              className="h-9 px-3 rounded-md bg-[#002060] text-white text-xs font-bold shadow-2xs flex items-center gap-1 shrink-0 active:opacity-90 transition-all cursor-pointer"
            >
              <span className="material-symbols-outlined text-sm">add</span>
              <span>Giao việc</span>
            </button>
          </div>

          {/* MOBILE DIRECT TASK CARDS LIST VIEW (Flush Edge-to-Edge) */}
          <div className="md:hidden w-full bg-white divide-y divide-slate-200 pb-[calc(7rem+env(safe-area-inset-bottom,0px))]">
            {directDisplayedTasks.length === 0 ? (
              <div className="py-12 px-4 text-center text-slate-500 text-xs font-medium">
                Không có công việc phát sinh nào phù hợp.
              </div>
            ) : (
              directDisplayedTasks.map((t) => {
                const isDone = isTaskActuallyDone(t);
                const proj = projects.find(p => p.code === t.projectCode);

                return (
                  <div
                    key={t.id}
                    onClick={() => setDiscussionTask(t)}
                    className="w-full px-3 py-3 active:bg-slate-50 transition-colors cursor-pointer relative"
                  >
                    {/* Row 1: Title + Status Badge */}
                    <div className="flex items-start justify-between gap-2">
                      <h4 className="text-sm font-bold text-slate-900 leading-snug line-clamp-2 flex-1 min-w-0">{t.name}</h4>

                      <span className={`inline-flex items-center gap-1.5 text-[11px] font-semibold shrink-0 ${
                        isDone
                          ? 'text-emerald-700'
                          : t.status === 'Đang làm'
                            ? 'text-[#002060]'
                            : 'text-amber-700'
                      }`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${
                          isDone ? 'bg-emerald-600' : t.status === 'Đang làm' ? 'bg-[#2563EB]' : 'bg-amber-500'
                        }`} />
                        {t.status || (isDone ? 'Hoàn thành' : 'Chờ nhận việc')}
                      </span>
                    </div>

                    {/* Row 2: Metadata Left-Aligned (NO Emojis, NO gray boxes) */}
                    <div className="flex items-center flex-wrap gap-x-3 gap-y-1 mt-1.5 text-[11px] text-slate-600">
                      <span className="inline-flex items-center gap-1 min-w-0">
                        <span className="material-symbols-outlined text-[14px] text-slate-500 shrink-0">folder</span>
                        <span className="truncate">{proj?.name || t.projectName || t.projectCode || 'Nội bộ Công ty'}</span>
                      </span>
                      <span className="inline-flex items-center gap-1 shrink-0">
                        <span className="material-symbols-outlined text-[14px] text-slate-500 shrink-0">person</span>
                        <span>{formatAssigneeDisplayName(t.assignedEngineerName, 'Chưa giao')}</span>
                      </span>
                      <span className="inline-flex items-center gap-1 shrink-0">
                        <span className="material-symbols-outlined text-[14px] text-slate-500 shrink-0">calendar_today</span>
                        <span>Hạn: {t.dueDate ? formatDateVN(t.dueDate) : '—'}</span>
                      </span>
                    </div>

                    {/* Row 3: Priority & Action */}
                    <div className="flex items-center justify-between gap-3 mt-2 pt-1.5 border-t border-slate-100 text-[11px]">
                      <span className="inline-flex items-center gap-1 text-slate-500 font-medium">
                        <span className="material-symbols-outlined text-[14px] text-amber-500">flag</span>
                        <span>Ưu tiên: <b className="text-slate-700">{t.priority === 'High' ? 'Cao' : 'Chuẩn'}</b></span>
                      </span>

                      <div className="flex items-center gap-3">
                        {canEditDirectOrProjectTask(t) && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openEditDirectModal(t);
                            }}
                            className="text-slate-600 font-bold inline-flex items-center gap-1 hover:text-primary cursor-pointer"
                          >
                            <span className="material-symbols-outlined text-sm">edit</span>
                            <span>Sửa</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setDiscussionTask(t);
                          }}
                          className="text-[#002060] font-bold inline-flex items-center gap-1 hover:underline cursor-pointer"
                        >
                          <span className="material-symbols-outlined text-sm">chat</span>
                          <span>Trao đổi</span>
                        </button>
                        {canDeleteTask(user, t) && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDeleteDirectTask(t.id, t.name);
                            }}
                            className="text-rose-600 font-bold inline-flex items-center gap-1 hover:underline cursor-pointer pr-1"
                          >
                            <span className="material-symbols-outlined text-sm">delete</span>
                            <span>Xóa</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* DESKTOP DIRECT TASK TABLE */}
          <div className="hidden md:flex flex-1 overflow-auto custom-scrollbar bg-white" onScroll={handleDirectTableScroll}>
            <table className="w-full text-left border-collapse text-xs min-w-[860px]">
              <thead className="bg-slate-50 text-slate-500 font-bold text-[11px] uppercase sticky top-0 z-10 shadow-[0_1px_0_0_#e2e8f0]">
                <tr>
                  <th className="py-2 px-2.5 w-32 border-r border-slate-200">Dự án</th>
                  <th className="py-2 px-3 border-r border-slate-200">Nội dung công việc</th>
                  <th className="py-2 px-2.5 w-32 border-r border-slate-200">Người nhận việc</th>
                  <th className="py-2 px-2.5 w-32 border-r border-slate-200">Người theo dõi</th>
                  <th className="py-2 px-2 w-32 text-center border-r border-slate-200">Thời gian</th>
                  <th className="py-2 px-2 w-20 text-center border-r border-slate-200">Ưu tiên</th>
                  <th className="py-2 px-2.5 w-24 text-center border-r border-slate-200">Trạng thái</th>
                  <th className="py-2 px-1.5 w-16 text-center"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 font-medium">
                {directDisplayedTasks.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-slate-500 italic">
                      Không có công việc phát sinh nào phù hợp.
                    </td>
                  </tr>
                ) : (
                  paginatedDirectTasks.map((t) => {
                    const todayStr = new Date().toISOString().split('T')[0];
                    const isOverdue = t.dueDate && String(t.dueDate).split('T')[0] < todayStr && !isTaskActuallyDone(t);

                    return (
                      <tr key={t.id} className="hover:bg-blue-50/40 transition-colors">
                        <td className="py-1.5 px-2.5 border-r border-slate-200">
                          {t.projectCode && t.projectCode !== 'COMPANY' ? (
                            <span 
                              onClick={() => navigate(`/projects/${encodeURIComponent(t.projectCode)}/tasks?taskId=${encodeURIComponent(t.id)}&highlight=${encodeURIComponent(t.name)}`)}
                              className="inline-flex items-center gap-1 text-xs font-semibold text-[#002060] hover:underline cursor-pointer transition-colors"
                              title="Bấm để xem trong bảng Tiến độ công việc dự án"
                            >
                              <span>{projects.find(p => p.code === t.projectCode)?.name || t.projectName || t.projectCode}</span>
                              <span className="material-symbols-outlined text-[12px] shrink-0">open_in_new</span>
                            </span>
                          ) : (
                            <span className="text-xs font-medium text-slate-600">
                              {t.projectCode === 'COMPANY' ? 'Phát sinh công ty' : 'Chưa gán dự án'}
                            </span>
                          )}
                        </td>
                        <td className="py-1.5 px-3 border-r border-slate-200">
                          <div 
                            onClick={() => navigate(`/my-tasks?scope=assigned&taskId=${encodeURIComponent(t.id)}&highlight=${encodeURIComponent(t.name)}&category=direct`)}
                            className="font-bold text-slate-900 text-xs leading-tight hover:text-primary hover:underline cursor-pointer transition-colors"
                            title="Bấm để mở công việc phát sinh trong Việc của tôi"
                          >
                            {t.name}
                          </div>
                          {(() => {
                            const latestDisc = getLatestDiscussion(t.notes, t.issue);
                            const cleanNote = stripDiscussionThread(t.notes)
                              .replace(/\[FOLLOWERS:[^\]]*\]/gi, '')
                              .replace(/\[\d{4}-\d{2}-\d{2}[^\]]*\]/g, '')
                              .trim();
                            const discContent = latestDisc?.content?.replace(/\[FOLLOWERS:[^\]]*\]/gi, '').trim() || '';
                            const displayNote = discContent || cleanNote;
                            const hasFile = latestDisc?.fileUrl || latestDisc?.fileName;
                            if (!displayNote && !hasFile) return null;
                            return (
                              <div className="text-[11px] text-slate-500 line-clamp-1 leading-tight flex items-center gap-1">
                                <span className="material-symbols-outlined text-[13px] text-slate-500 shrink-0">
                                  {hasFile ? 'attach_file' : 'notes'}
                                </span>
                                <span className="truncate">
                                  {displayNote || (latestDisc?.fileName ? `Tệp đính kèm: ${latestDisc.fileName}` : 'Có ghi chú đính kèm')}
                                </span>
                              </div>
                            );
                          })()}
                        </td>
                        <td className="py-1.5 px-2.5 border-r border-slate-200">
                          <div className="font-bold text-slate-800 flex items-center gap-1.5">
                            <span className="w-5 h-5 rounded-full bg-blue-100 text-primary flex items-center justify-center text-[11px] font-black shrink-0">
                              {t.assignedEngineerName?.[0] || 'N'}
                            </span>
                            <span className="truncate">{formatAssigneeDisplayName(t.assignedEngineerName)}</span>
                          </div>
                        </td>
                        <td className="py-1.5 px-2.5 border-r border-slate-200">
                          {(() => {
                            const followers = getTaskFollowerNames(t, engineers);
                            return followers.length > 0 ? (
                              <div className="flex flex-wrap gap-1" title={followers.join(', ')}>
                                {followers.map((fn: string, fIdx: number) => (
                                  <span
                                    key={fIdx}
                                    className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-slate-100 text-slate-700 rounded text-[11px] font-semibold border border-slate-200"
                                  >
                                    <span className="material-symbols-outlined text-[11px] text-blue-600">visibility</span>
                                    <span>{fn}</span>
                                  </span>
                                ))}
                              </div>
                            ) : (
                              <span className="text-slate-500 italic font-normal text-[11px]">—</span>
                            );
                          })()}
                        </td>
                        <td className="py-1.5 px-2 text-center border-r border-slate-200">
                          {(() => {
                            const bounds = getTaskTimeBounds(t);
                            const isDone = isTaskActuallyDone(t);
                            const formatDateStr = (d?: string) => {
                              if (!d) return '-';
                              const parts = d.split('-');
                              return parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : d;
                            };
                            return (
                              <div className="flex flex-col items-center gap-0.5 text-[11px]">
                                {isDone ? (
                                  <span className="font-bold text-emerald-700 flex items-center gap-1">
                                    <span className="material-symbols-outlined text-[13px]">check_circle</span>
                                    Xong: {formatDateStr(bounds.completedDate || bounds.updatedDate || t.dueDate)}
                                  </span>
                                ) : (
                                  bounds.acceptedDate && (
                                    <span className="font-semibold text-blue-700 flex items-center gap-1">
                                      <span className="material-symbols-outlined text-[13px]">play_circle</span>
                                      Nhận: {formatDateStr(bounds.acceptedDate)}
                                    </span>
                                  )
                                )}
                                {t.dueDate ? (
                                  <span className={`flex items-center gap-1 ${isOverdue ? 'font-bold text-rose-600' : 'text-slate-500'}`}>
                                    {isOverdue && <span className="material-symbols-outlined text-[12px]">warning</span>}
                                    Hạn: {formatDateStr(t.dueDate)}
                                  </span>
                                ) : (
                                  <span className="text-slate-500 text-[11px]">Hạn: Chưa đặt</span>
                                )}
                              </div>
                            );
                          })()}
                        </td>
                        <td className="py-1.5 px-2 text-center border-r border-slate-200 whitespace-nowrap">
                          <span className={`text-xs ${
                            t.priority === 'High'
                              ? 'font-semibold text-rose-700'
                              : t.priority === 'Low'
                                ? 'font-medium text-slate-500'
                                : 'font-semibold text-slate-700'
                          }`}>
                            {t.priority === 'High' ? 'Cao' : t.priority === 'Low' ? 'Thấp' : 'Trung bình'}
                          </span>
                        </td>
                        <td className="py-1.5 px-2.5 text-center border-r border-slate-200 whitespace-nowrap">
                          {(() => {
                            const done = isTaskActuallyDone(t);
                            const stText = t.status || (done ? 'Hoàn thành' : 'Chờ nhận việc');
                            const textCls = done
                              ? 'text-emerald-700'
                              : stText === 'Đang làm'
                                ? 'text-[#002060]'
                                : 'text-amber-700';
                            const dotCls = done
                              ? 'bg-emerald-600'
                              : stText === 'Đang làm'
                                ? 'bg-[#2563EB]'
                                : 'bg-amber-500';
                            return (
                              <span className={`inline-flex items-center gap-1.5 text-xs font-semibold ${textCls}`}>
                                <span className={`w-1.5 h-1.5 rounded-full ${dotCls}`} />
                                {stText}
                              </span>
                            );
                          })()}
                        </td>
                        <td className="py-1.5 px-1.5 text-center">
                          <div className="flex items-center justify-center gap-1">
                            {canApproveTask(user, t) && (
                              <button
                                type="button"
                                onClick={(e) => handleQuickApprove(e, t)}
                                className="p-1 bg-slate-900 hover:bg-slate-800 text-white rounded shadow-xs transition-colors"
                                title="Nghiệm thu hoàn thành"
                              >
                                <span className="material-symbols-outlined text-[15px]">verified</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setDiscussionTask(t)}
                              className="p-1 bg-slate-100 hover:bg-blue-50 text-slate-700 hover:text-primary rounded transition-colors"
                              title="Trao đổi, hướng dẫn"
                            >
                              <span className="material-symbols-outlined text-[15px]">chat</span>
                            </button>
                            {canEditDirectOrProjectTask(t) && (
                              <button
                                type="button"
                                onClick={() => openEditDirectModal(t)}
                                className="p-1 bg-slate-100 hover:bg-amber-50 text-slate-600 hover:text-amber-700 rounded transition-colors"
                                title="Sửa công việc phát sinh"
                              >
                                <span className="material-symbols-outlined text-[15px]">edit</span>
                              </button>
                            )}
                            {canDeleteTask(user, t) && (
                              <button
                                type="button"
                                onClick={() => handleDeleteDirectTask(t.id, t.name)}
                                className="p-1 hover:bg-red-50 text-slate-500 hover:text-red-600 rounded transition-colors"
                                title="Xóa công việc"
                              >
                                <span className="material-symbols-outlined text-[15px]">delete</span>
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
                {tablePaginationMode === 'infinite' && directVisibleLimit < directDisplayedTasks.length && null}
              </tbody>
            </table>
          </div>

          {/* Pagination Controls for Direct Tasks */}
          {directDisplayedTasks.length > 0 && (() => {
            if (tablePaginationMode === 'infinite') {
              return null;
            }

            return (
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-white px-4 py-2 text-xs text-slate-600 shrink-0 select-none shadow-xs">
                <div className="flex items-center gap-2">
                  <span className="font-medium whitespace-nowrap">Hiển thị {(directTaskPage - 1) * effectivePageSize + 1}-{Math.min(directTaskPage * effectivePageSize, directDisplayedTasks.length)} / {directDisplayedTasks.length} công việc phát sinh</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={directTaskPage <= 1}
                    onClick={() => setDirectTaskPage(1)}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-medium hover:bg-slate-50 transition-colors disabled:cursor-not-allowed disabled:opacity-40 shadow-xs"
                  >
                    Đầu
                  </button>
                  <button
                    type="button"
                    disabled={directTaskPage <= 1}
                    onClick={() => setDirectTaskPage(p => Math.max(1, p - 1))}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-medium hover:bg-slate-50 transition-colors disabled:cursor-not-allowed disabled:opacity-40 shadow-xs"
                  >
                    Trước
                  </button>
                  <span className="px-3 font-semibold text-slate-700 whitespace-nowrap">
                    Trang {directTaskPage} / {directTotalPages}
                  </span>
                  <button
                    type="button"
                    disabled={directTaskPage >= directTotalPages}
                    onClick={() => setDirectTaskPage(p => Math.min(directTotalPages, p + 1))}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-medium hover:bg-slate-50 transition-colors disabled:cursor-not-allowed disabled:opacity-40 shadow-xs"
                  >
                    Sau
                  </button>
                  <button
                    type="button"
                    disabled={directTaskPage >= directTotalPages}
                    onClick={() => setDirectTaskPage(directTotalPages)}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-medium hover:bg-slate-50 transition-colors disabled:cursor-not-allowed disabled:opacity-40 shadow-xs"
                  >
                    Cuối
                  </button>
                </div>
              </div>
            );
          })()}

        </div>
      ) : (
        /* GIAO DIỆN BẢNG CÔNG VIỆC DỰ ÁN (SUB-TABS & EDGE-TO-EDGE) */
        <div className="flex-1 w-full max-w-full min-w-0 overflow-y-auto overflow-x-hidden flex flex-col bg-white custom-scrollbar pb-[calc(7rem+env(safe-area-inset-bottom,0px))] md:pb-0">

            {/* MOBILE SUB-TOOLBAR FILTERS (Single Row) */}
            <div className="md:hidden w-full bg-white border-b border-slate-200 px-3 py-2 flex items-center gap-2 shrink-0">
              <div className="relative flex-1 min-w-0">
                <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500 text-[16px]">
                  search
                </span>
                <input
                  type="text"
                  value={projectSearch}
                  onChange={(e) => setProjectSearch(e.target.value)}
                  placeholder="Tìm việc dự án..."
                  className="w-full bg-slate-50 border border-slate-200 rounded-md pl-8 pr-2 h-9 text-xs font-medium focus:outline-none focus:border-[#002060] focus:bg-white transition-all"
                />
              </div>

              {/* Filter Trigger Button */}
              <button
                type="button"
                onClick={() => setIsTaskFilterSheetOpen(true)}
                className="h-9 px-3 rounded-md border border-slate-200 bg-white text-slate-800 text-xs font-semibold flex items-center gap-1 shrink-0 cursor-pointer active:opacity-90 transition-all shadow-2xs"
              >
                <span className="material-symbols-outlined text-sm">tune</span>
                <span>Lọc</span>
                {(filterProjectCode !== 'all' || filterEmployeeId !== 'all' || projectFilterStatus !== 'all') && (
                  <span className="w-1.5 h-1.5 rounded-full bg-[#002060] shrink-0" />
                )}
              </button>

              {projectFilterStatus === 'unassigned' && (
                <button
                  disabled={selectedTaskIds.length === 0}
                  onClick={() => setIsModalOpen(true)}
                  className={`h-9 px-3 rounded-md text-xs font-bold shadow-2xs flex items-center gap-1 shrink-0 transition-all ${
                    selectedTaskIds.length > 0 ? 'bg-[#002060] text-white cursor-pointer active:opacity-90' : 'bg-slate-200 text-slate-500 cursor-not-allowed'
                  }`}
                >
                  <span className="material-symbols-outlined text-sm">send</span>
                  <span>Giao {selectedTaskIds.length > 0 ? selectedTaskIds.length : ''} việc</span>
                </button>
              )}
            </div>

            {/* Quick KPI Summary Strip */}
            <div className="md:hidden grid grid-cols-4 w-full bg-white border-b border-slate-200 divide-x divide-slate-200 shrink-0 select-none">
              <div className="py-2 px-1 text-center">
                <div className="text-base font-extrabold tabular-nums text-slate-900 leading-tight">{projectKpiStats.total}</div>
                <div className="text-[11px] font-semibold text-slate-500 truncate mt-0.5">Tổng việc</div>
              </div>
              <div className="py-2 px-1 text-center">
                <div className="text-base font-extrabold tabular-nums text-[#002060] leading-tight">{projectKpiStats.inProgress}</div>
                <div className="text-[11px] font-semibold text-slate-500 truncate mt-0.5">Đang làm</div>
              </div>
              <div className="py-2 px-1 text-center">
                <div className="text-base font-extrabold tabular-nums text-emerald-600 leading-tight">{projectKpiStats.completed}</div>
                <div className="text-[11px] font-semibold text-slate-500 truncate mt-0.5">Hoàn thành</div>
              </div>
              <div className="py-2 px-1 text-center">
                <div className="text-base font-extrabold tabular-nums text-rose-600 leading-tight">{projectKpiStats.overdue}</div>
                <div className="text-[11px] font-semibold text-slate-500 truncate mt-0.5">Quá hạn</div>
              </div>
            </div>

            {/* MOBILE TASK LIST CARDS (Flush Edge-to-Edge) */}
            <div className="md:hidden w-full bg-white divide-y divide-slate-200 pb-[calc(7rem+env(safe-area-inset-bottom,0px))]">
              {projectDisplayedTasks.length === 0 ? (
                <div className="py-12 px-4 text-center text-slate-500 text-xs font-medium">
                  Không có công việc dự án nào phù hợp.
                </div>
              ) : (
                projectDisplayedTasks.map((t) => {
                  const p = projects.find(proj => proj.code === t.projectCode);
                  const isChecked = selectedTaskIds.includes(t.id);
                  const isDone = isTaskActuallyDone(t);

                  return (
                    <div
                      key={t.id}
                      onClick={() => handleRowClick(t, p?.code || t.projectCode)}
                      className="w-full px-3 py-3 active:bg-slate-50 transition-colors cursor-pointer relative"
                    >
                      {/* Row 1: Checkbox + Name + Status Badge */}
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2 min-w-0 flex-1">
                          {projectFilterStatus === 'unassigned' && (
                            <input
                              type="checkbox"
                              className="w-4 h-4 accent-[#002060] cursor-pointer mt-0.5 shrink-0"
                              checked={isChecked}
                              onChange={(e) => {
                                e.stopPropagation();
                                handleToggleTask(t.id);
                              }}
                            />
                          )}
                          <div className="min-w-0 flex-1">
                            <h4 className="text-sm font-bold text-slate-900 leading-snug line-clamp-2">{t.name}</h4>
                            {t.sectionName && (
                              <div className="text-[11px] text-slate-500 font-medium flex items-center gap-1 mt-0.5 truncate">
                                <span className="material-symbols-outlined text-[13px] text-slate-500 shrink-0">subdirectory_arrow_right</span>
                                <span className="truncate">{t.sectionName}</span>
                              </div>
                            )}
                          </div>
                        </div>

                        <span className={`inline-flex items-center gap-1.5 text-[11px] font-semibold shrink-0 ${
                          isDone
                            ? 'text-emerald-700'
                            : t.status === 'Đang làm'
                              ? 'text-[#002060]'
                              : 'text-amber-700'
                        }`}>
                          <span className={`w-1.5 h-1.5 rounded-full ${
                            isDone ? 'bg-emerald-600' : t.status === 'Đang làm' ? 'bg-[#2563EB]' : 'bg-amber-500'
                          }`} />
                          {t.status || (isDone ? 'Hoàn thành' : 'Chờ làm')}
                        </span>
                      </div>

                      {/* Row 2: Metadata Left-Aligned (NO Emojis, NO gray boxes) */}
                      <div className="flex items-center flex-wrap gap-x-3 gap-y-1 mt-1.5 text-[11px] text-slate-600">
                        <span className="inline-flex items-center gap-1 min-w-0">
                          <span className="material-symbols-outlined text-[14px] text-slate-500 shrink-0">folder</span>
                          <span className="truncate">{p?.name || t.projectName || t.projectCode || 'Dự án'}</span>
                        </span>
                        <span className="inline-flex items-center gap-1 shrink-0">
                          <span className="material-symbols-outlined text-[14px] text-slate-500 shrink-0">person</span>
                          <span>{formatAssigneeDisplayName(t.assignedEngineerName, 'Chưa giao')}</span>
                        </span>
                        <span className="inline-flex items-center gap-1 shrink-0">
                          <span className="material-symbols-outlined text-[14px] text-slate-500 shrink-0">calendar_today</span>
                          <span>Hạn: {t.dueDate ? formatDateVN(t.dueDate) : '—'}</span>
                        </span>
                      </div>

                      {/* Row 3: Progress Bar & Action */}
                      <div className="flex items-center justify-between gap-3 mt-2 pt-1.5 border-t border-slate-100 text-[11px]">
                        <div className="flex items-center gap-2">
                          <div /* allow-badge-border */ className="w-24 h-1.5 bg-slate-100 rounded-full overflow-hidden border border-slate-200/60">
                            <div
                              className="h-full bg-[#002060] rounded-full transition-all"
                              style={{ width: `${t.progress || 0}%` }}
                            />
                          </div>
                          <span className="text-[11px] font-bold tabular-nums text-slate-700 w-8">
                            {t.progress || 0}%
                          </span>
                        </div>

                        <div className="flex items-center gap-3">
                          {canEditDirectOrProjectTask(t) && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                openEditProjectTaskAssignModal(t);
                              }}
                              className="text-amber-700 font-bold inline-flex items-center gap-1 hover:underline cursor-pointer"
                            >
                              <span className="material-symbols-outlined text-sm">edit</span>
                              <span>Sửa giao việc</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleRowClick(t, p?.code || t.projectCode);
                            }}
                            className="text-[#002060] font-bold inline-flex items-center gap-1 hover:underline cursor-pointer pr-1"
                          >
                            <span>Xem chi tiết</span>
                            <span className="material-symbols-outlined text-sm">chevron_right</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

          {/* DESKTOP TABLE VIEW */}
          <div className="hidden md:block flex-1 overflow-x-hidden overflow-y-auto custom-scrollbar bg-white" onScroll={handleProjectTableScroll}>
            <table className="w-full table-fixed text-left border-collapse text-xs">
              <thead className="bg-slate-50 text-slate-600 font-bold text-[11px] uppercase sticky top-0 z-10 shadow-[0_1px_0_0_#e2e8f0]">
                <tr>
                  {(projectFilterStatus === 'unassigned' || projectFilterStatus === 'all') && (
                    <th className="py-2 px-1.5 w-9 text-center border-r border-slate-200"></th>
                  )}
                  <th className="py-2 px-3 border-r border-slate-200">Nội dung công việc</th>
                  <th className="py-2 px-2 w-28 border-r border-slate-200 whitespace-nowrap">Người phụ trách</th>
                  <th className="py-2 px-2 w-28 border-r border-slate-200 whitespace-nowrap">Người theo dõi</th>
                  <th className="py-2 px-1.5 w-[82px] text-center border-r border-slate-200 whitespace-nowrap">Hạn</th>
                  <th className="py-2 px-1.5 w-[82px] text-center border-r border-slate-200 whitespace-nowrap">Ngày nhận</th>
                  <th className="py-2 px-1.5 w-[82px] text-center border-r border-slate-200 whitespace-nowrap">Hoàn thành</th>
                  <th className="py-2 px-1.5 w-[76px] text-center border-r border-slate-200 whitespace-nowrap">Khối lượng</th>
                  <th className="py-2 px-2 w-[102px] text-center border-r border-slate-200 whitespace-nowrap">Trạng thái</th>
                  <th className="py-2 px-2 w-24 border-r border-slate-200 text-center whitespace-nowrap">Người cập nhật</th>
                  <th className="py-2 px-1.5 w-[64px] text-center"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 font-medium">
                {projectDisplayedTasks.length === 0 ? (
                  <tr>
                    <td colSpan={(projectFilterStatus === 'unassigned' || projectFilterStatus === 'all') ? 11 : 10} className="py-8 text-center text-slate-500 italic">
                      Không có công việc dự án nào phù hợp.
                    </td>
                  </tr>
                ) : (
                  paginatedGroupedProjectTasks.map((group) => {
                    const isCollapsed = Boolean(collapsedProjects[group.project.code]);
                    const completedCount = group.tasks.filter(t => isTaskActuallyDone(t)).length;
                    const inProgressCount = group.tasks.filter(t => t.status === 'Đang làm').length;

                    return (
                      <React.Fragment key={group.project.code}>
                        {/* Dòng Tiêu đề Phân nhóm theo Dự án */}
                        <tr className="bg-slate-100/95 hover:bg-slate-200/80 transition-colors border-y border-slate-300 sticky top-[33px] z-[5] select-none">
                          {projectFilterStatus === 'unassigned' && (
                            <td className="py-2 px-3 w-10 text-center border-r border-slate-200">
                              <input
                                type="checkbox"
                                className="w-4 h-4 cursor-pointer accent-primary"
                                checked={group.tasks.length > 0 && group.tasks.every(t => selectedTaskIds.includes(t.id))}
                                onChange={() => handleToggleProjectGroup(group.tasks)}
                                title="Chọn tất cả công việc của dự án này"
                              />
                            </td>
                          )}
                          <td colSpan={10} className="py-2 px-3">
                            <div className="flex items-center justify-between gap-2">
                              <button
                                type="button"
                                onClick={() => toggleCollapseProject(group.project.code)}
                                className="flex items-center gap-2 font-extrabold text-xs sm:text-sm text-slate-800 hover:text-primary transition-colors text-left cursor-pointer"
                              >
                                <span className={`material-symbols-outlined text-slate-500 text-[18px] transition-transform duration-200 ${isCollapsed ? '-rotate-90' : ''}`}>
                                  expand_more
                                </span>
                                <span className="material-symbols-outlined text-primary text-[18px]">folder_open</span>
                                <span>{group.project.name}</span>
                                {(() => {
                                  const prioInfo = getProjectPriorityInfo(group.project.priority);
                                  if (prioInfo.value === 'urgent') {
                                    return <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-600"><span className="w-1.5 h-1.5 rounded-full bg-rose-500" />{prioInfo.shortLabel}</span>;
                                  }
                                  if (prioInfo.value === 'high') {
                                    return <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-600"><span className="w-1.5 h-1.5 rounded-full bg-amber-500" />{prioInfo.shortLabel}</span>;
                                  }
                                  return null;
                                })()}
                              </button>

                              <div className="flex items-center gap-3 shrink-0">
                                <span className="text-[11px] font-bold text-blue-700">
                                  {group.tasks.length} công việc
                                </span>
                                {completedCount > 0 && (
                                  <span className="hidden sm:inline text-[11px] font-bold text-emerald-700">
                                    {completedCount} hoàn thành
                                  </span>
                                )}
                                {inProgressCount > 0 && (
                                  <span className="hidden sm:inline text-[11px] font-bold text-amber-700">
                                    {inProgressCount} đang làm
                                  </span>
                                )}
                              </div>
                            </div>
                          </td>
                        </tr>

                        {/* Danh sách công việc thuộc nhóm dự án (phân cấp theo đầu mục) */}
                        {!isCollapsed && (() => {
                          const compareStt = (aStt?: string, bStt?: string) => {
                            const pa = (aStt || '').trim().split('.');
                            const pb = (bStt || '').trim().split('.');
                            const len = Math.max(pa.length, pb.length);
                            for (let i = 0; i < len; i++) {
                              const sa = pa[i] || '';
                              const sb = pb[i] || '';
                              const na = Number(sa);
                              const nb = Number(sb);
                              if (!isNaN(na) && !isNaN(nb) && sa !== '' && sb !== '') {
                                if (na !== nb) return na - nb;
                              } else if (sa !== sb) {
                                return sa.localeCompare(sb, 'vi');
                              }
                            }
                            return 0;
                          };

                          const sortedTasks = [...group.tasks].sort((a, b) => compareStt(a.stt, b.stt));
                          const sectionBuckets: Array<{ sectionKey: string; sectionTitle: string; items: typeof sortedTasks }> = [];
                          const bucketMap = new Map<string, typeof sortedTasks>();

                          const projectHeaders = tasks.filter(
                            (x) => x.projectCode === group.project.code && (isTaskSectionHeaderItem(x) || x.isSectionHeader)
                          );
                          sortedTasks.forEach((t) => {
                            let title = (t.sectionName && t.sectionName !== t.name) ? t.sectionName : 'Công việc chung';
                            const sttStr = String(t.stt || '').trim();
                            if (sttStr.includes('.')) {
                              const parentStt = sttStr.slice(0, sttStr.lastIndexOf('.')).trim();
                              const matchedHeader = projectHeaders.find((h) => String(h.stt || '').trim() === parentStt);
                              if (matchedHeader) {
                                const hName = String(matchedHeader.name || '').trim();
                                title = matchedHeader.stt && !hName.startsWith(matchedHeader.stt) ? `${matchedHeader.stt} - ${hName}` : hName;
                              } else {
                                // Nếu sectionName bị lệch tiền tố STT (vd: task A.1.1 nhưng sectionName là E.1), dùng parentStt
                                const itemRoot = sttStr.split('.')[0].toLowerCase();
                                const titleRoot = title.trim().split(/[\s.-]/)[0].toLowerCase();
                                if (itemRoot && titleRoot && itemRoot !== titleRoot && /^[a-z0-9]+$/i.test(titleRoot)) {
                                  title = `Mục ${parentStt}`;
                                }
                              }
                            }
                            const key = `${group.project.code}::${title}`;
                            if (!bucketMap.has(key)) {
                              const arr: typeof sortedTasks = [];
                              bucketMap.set(key, arr);
                              sectionBuckets.push({ sectionKey: key, sectionTitle: title, items: arr });
                            }
                            bucketMap.get(key)!.push(t);
                          });

                          sectionBuckets.sort((a, b) =>
                            a.sectionTitle.localeCompare(b.sectionTitle, 'vi', { numeric: true, sensitivity: 'base' })
                          );

                          return sectionBuckets.map((bucket) => {
                            const isSecCollapsed = Boolean(collapsedSections[bucket.sectionKey]);
                            return (
                              <React.Fragment key={bucket.sectionKey}>
                                <tr
                                  className="bg-[#eef4fc] hover:bg-blue-100/70 border-y border-blue-200/70 cursor-pointer transition-colors"
                                  onClick={() => setCollapsedSections((prev) => ({ ...prev, [bucket.sectionKey]: !prev[bucket.sectionKey] }))}
                                >
                                  {(projectFilterStatus === 'unassigned' || projectFilterStatus === 'all') && (
                                    <td className="py-2 px-3 text-center border-r border-blue-200/70 w-10" onClick={(e) => e.stopPropagation()}>
                                      <input
                                        type="checkbox"
                                        className="w-4 h-4 cursor-pointer accent-primary"
                                        checked={bucket.items.length > 0 && bucket.items.every((t) => selectedTaskIds.includes(t.id))}
                                        onChange={() => handleToggleProjectGroup(bucket.items)}
                                        title="Chọn tất cả công việc trong đầu mục này"
                                      />
                                    </td>
                                  )}
                                  <td colSpan={10} className="py-1.5 px-2.5">
                                    <div className="flex items-center justify-between gap-2">
                                      <div className="flex items-center gap-1.5 min-w-0">
                                        <span className="material-symbols-outlined text-[16px] text-[#002060] shrink-0">
                                          {isSecCollapsed ? 'chevron_right' : 'expand_more'}
                                        </span>
                                        <span className="material-symbols-outlined text-[16px] text-[#002060] shrink-0">folder_open</span>
                                        <span className="text-[12px] font-bold text-[#002060] truncate">
                                          {(() => {
                                            const firstTask = bucket.items[0];
                                            const firstStt = (firstTask?.stt || '').trim();
                                            const secStt = firstStt.includes('.') ? firstStt.split('.').slice(0, -1).join('.') : '';
                                            const secLabel = secStt ? `${secStt} - ${bucket.sectionTitle}` : bucket.sectionTitle;
                                            if (firstTask?.parentId) {
                                              const chain: string[] = [];
                                              let curId: string | undefined = firstTask.parentId;
                                              const seen = new Set<string>();
                                              while (curId && !seen.has(curId)) {
                                                seen.add(curId);
                                                const pTask = tasks.find((x) => x.id === curId);
                                                if (!pTask) break;
                                                const pTitle = pTask.stt && !String(pTask.name || '').startsWith(pTask.stt)
                                                  ? `${pTask.stt} - ${pTask.name}`
                                                  : (pTask.name || pTask.stt || '');
                                                if (pTitle) chain.unshift(pTitle);
                                                curId = pTask.parentId;
                                              }
                                              if (chain.length > 0) return chain.join('  ›  ');
                                            }
                                            return secLabel;
                                          })()}
                                        </span>
                                      </div>
                                      <span className="text-[11px] font-bold text-blue-700 shrink-0">
                                        {bucket.items.length} mục
                                      </span>
                                    </div>
                                  </td>
                                </tr>
                                {!isSecCollapsed && bucket.items.map((t) => {
                                  const p = projects.find(proj => proj.code === t.projectCode);
                                  const isChecked = selectedTaskIds.includes(t.id);
                                  const isTargetTask = isHighlightActive && (
                                    (highlightedTaskId && t.id === highlightedTaskId) ||
                                    (highlightKeyword && (
                                      t.name?.toLowerCase().includes(highlightKeyword) ||
                                      t.sectionName?.toLowerCase().includes(highlightKeyword)
                                    ))
                                  );

                                  return (
                            <tr 
                              key={t.id} 
                              className={`transition-colors cursor-pointer group ${
                                isTargetTask 
                                  ? 'highlighted-task-assignment-row bg-amber-100/60 hover:bg-amber-100/80 border-l-4 border-l-amber-500' 
                                  : isChecked && (projectFilterStatus === 'unassigned' || projectFilterStatus === 'all') 
                                    ? 'bg-blue-50/70' 
                                    : 'hover:bg-blue-50/40'
                              }`}
                              onClick={() => handleRowClick(t, p?.code || t.projectCode)}
                              title="Nhấn vào dòng này để xem chi tiết công việc trong dự án"
                            >
                              {(projectFilterStatus === 'unassigned' || projectFilterStatus === 'all') && (
                                <td className="py-1.5 px-1.5 text-center border-r border-slate-200 w-9" onClick={e => e.stopPropagation()}>
                                  <input 
                                    type="checkbox" 
                                    className="w-4 h-4 accent-primary cursor-pointer"
                                    checked={isChecked}
                                    title="Chọn để giao việc"
                                    onChange={() => handleToggleTask(t.id)}
                                  />
                                </td>
                              )}
                              <td className="py-1.5 px-3 border-r border-slate-200">
                                <div className="flex items-start justify-between gap-2">
                                  <div className="flex items-start gap-2 min-w-0">
                                    {t.stt && (
                                      <span className="font-sans tabular-nums font-bold text-primary text-[11px] shrink-0 mt-0.5">
                                        {t.stt}
                                      </span>
                                    )}
                                    <div className="min-w-0">
                                      <div className="flex items-center gap-1.5 flex-wrap">
                                        <span className="font-bold text-slate-900 group-hover:text-primary transition-colors text-xs leading-snug">{t.name}</span>
                                        {!isTaskReadyForAssignment(t, materialPlans).ready && (
                                          <span className="text-[11px] font-bold text-amber-700 shrink-0 whitespace-nowrap" title={isTaskReadyForAssignment(t, materialPlans).reason}>
                                            Chưa đủ ĐK giao
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                  </div>
                                  <span className="material-symbols-outlined text-[15px] text-slate-300 group-hover:text-primary transition-colors shrink-0 mt-0.5" title="Đi đến dự án">
                                    arrow_forward
                                  </span>
                                </div>
                                {t.status === 'Có thắc mắc' && (() => {
                                  const latestDisc = getLatestDiscussion(t.notes, t.issue);
                                  return (
                                    <div 
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setDiscussionTask(t);
                                      }}
                                      // allow-badge-border
                                      className="mt-1.5 p-1.5 bg-amber-50 hover:bg-amber-100/80 border border-amber-300 rounded text-[11px] text-amber-950 font-medium flex items-center gap-1.5 cursor-pointer shadow-2xs transition-colors"
                                      title="Nhấn để xem chi tiết thắc mắc và phản hồi"
                                    >
                                      <span className="material-symbols-outlined text-[14px] text-amber-600 shrink-0">help_center</span>
                                      <span className="truncate">
                                        <strong>Thắc mắc:</strong> {latestDisc?.content || (latestDisc?.fileType === 'image' ? 'Đã gửi hình ảnh đính kèm' : (latestDisc?.fileName ? `Tệp: ${latestDisc.fileName}` : '')) || t.issue || 'Cần làm rõ yêu cầu công việc'}
                                      </span>
                                      <span className="text-[11px] text-amber-700 font-bold underline shrink-0 ml-auto">Xem</span>
                                    </div>
                                  );
                                })()}
                              </td>
                              <td className="py-1.5 px-2 border-r border-slate-200">
                                {t.assignedEngineerName ? (
                                  <div className="font-bold text-slate-800 flex items-center gap-1.5">
                                    <span className="w-5 h-5 rounded-full bg-blue-100 text-primary flex items-center justify-center text-[11px] font-black shrink-0">
                                      {t.assignedEngineerName[0]}
                                    </span>
                                    <span className="truncate">{formatAssigneeDisplayName(t.assignedEngineerName)}</span>
                                  </div>
                                ) : (
                                  <span className="text-slate-500 font-normal italic">Chưa phân công</span>
                                )}
                              </td>
                              <td className="py-1.5 px-2 border-r border-slate-200">
                                {(() => {
                                  const followers = getTaskFollowerNames(t, engineers);
                                  return followers.length > 0 ? (
                                    <div className="flex items-center gap-1 flex-nowrap min-w-0" title={followers.join(', ')}>
                                      <span className="inline-flex items-center gap-1 text-slate-700 text-[11px] font-semibold truncate min-w-0">
                                        <span className="material-symbols-outlined text-[13px] text-blue-600 shrink-0">visibility</span>
                                        <span className="truncate">{followers[0]}</span>
                                      </span>
                                      {followers.length > 1 && (
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            setPeoplePopup({ title: 'Danh sách người theo dõi', names: followers });
                                          }}
                                          className="text-[#002060] text-[11px] font-bold hover:underline cursor-pointer shrink-0"
                                          title="Xem tất cả người theo dõi"
                                        >
                                          +{followers.length - 1}
                                        </button>
                                      )}
                                    </div>
                                  ) : (
                                    <span className="text-slate-500 italic font-normal text-[11px]">—</span>
                                  );
                                })()}
                              </td>
                              <td className="py-1.5 px-1.5 text-center border-r border-slate-200 whitespace-nowrap">
                                {(() => {
                                  const isDone = isTaskActuallyDone(t);
                                  const todayStr = new Date().toISOString().split('T')[0];
                                  const isOverdue = !isDone && t.dueDate && String(t.dueDate).split('T')[0] < todayStr;
                                  const formatDateStr = (d?: string) => {
                                    if (!d) return '—';
                                    const parts = d.split('-');
                                    return parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : d;
                                  };
                                  if (!t.dueDate) {
                                    return <span className="text-slate-500 font-normal">—</span>;
                                  }
                                  return (
                                    <span
                                      className={`font-sans tabular-nums text-xs ${
                                        isDone
                                          ? 'text-slate-500'
                                          : isOverdue
                                          ? 'text-rose-600 font-bold'
                                          : 'text-slate-700 font-semibold'
                                      }`}
                                      title={isOverdue ? 'Đã quá hạn hoàn thành!' : 'Hạn hoàn thành'}
                                    >
                                      {formatDateStr(t.dueDate)}
                                    </span>
                                  );
                                })()}
                              </td>
                              <td className="py-1.5 px-1.5 text-center border-r border-slate-200 font-sans tabular-nums text-xs whitespace-nowrap">
                                {(() => {
                                  const bounds = getTaskTimeBounds(t);
                                  const isWorking = t.status === 'Đang làm' || t.constrStatus === 'Đang thi công' || t.status === 'Chờ nghiệm thu' || isTaskActuallyDone(t);
                                  const startDateStr = t.startDate || bounds.acceptedDate || (isWorking && (t.assignedEngineerId || t.assignedEngineerName) ? String(t.updatedAt || t.createdAt || '').slice(0, 10) : undefined);
                                  if (!startDateStr) return <span className="text-slate-500 font-normal">—</span>;
                                  const parts = String(startDateStr).slice(0, 10).split('-');
                                  const formatted = parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : startDateStr;
                                  return (
                                    <span className="font-semibold text-slate-700" title={`Ngày bắt đầu nhận việc: ${formatted}`}>
                                      {formatted}
                                    </span>
                                  );
                                })()}
                              </td>
                              <td className="py-1.5 px-1.5 text-center border-r border-slate-200 font-sans tabular-nums text-xs whitespace-nowrap">
                                {(() => {
                                  const isDone = isTaskActuallyDone(t);
                                  const bounds = getTaskTimeBounds(t);
                                  const finishDateStr = t.completedAt || (isDone ? (bounds.completedDate || bounds.updatedDate) : null);
                                  if (!finishDateStr) return <span className="text-slate-500 font-normal">—</span>;
                                  const parts = String(finishDateStr).slice(0, 10).split('-');
                                  const formatted = parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : finishDateStr;
                                  return (
                                    <span className="font-semibold text-emerald-700" title={`Thời gian hoàn thành: ${formatted}`}>
                                      {formatted}
                                    </span>
                                  );
                                })()}
                              </td>
                              <td className="py-1.5 px-1.5 text-center border-r border-slate-200 text-slate-700 font-bold whitespace-nowrap">
                                {t.volume || '-'} {t.unit || ''}
                              </td>
                              <td className="py-1.5 px-2 text-center border-r border-slate-200 whitespace-nowrap">
                                {(() => {
                                  const st = t.status || 'Chưa làm';
                                  const colorCls =
                                    st === 'Hoàn thành'
                                      ? 'text-emerald-700'
                                      : st === 'Đang làm'
                                      ? 'text-blue-700'
                                      : st === 'Chờ nghiệm thu'
                                      ? 'text-indigo-700'
                                      : st === 'Có thắc mắc'
                                      ? 'text-amber-700'
                                      : 'text-slate-600';
                                  return (
                                    <span className={`text-[11px] font-bold whitespace-nowrap ${colorCls}`}>
                                      {st}
                                    </span>
                                  );
                                })()}
                              </td>
                              <td className="py-1.5 px-2 border-r border-slate-200 text-center">
                                <AuditInfoCell 
                                  updatedBy={t.updatedBy} 
                                  updatedAt={t.updatedAt} 
                                  projectCode={t.projectCode}
                                  itemTitle={t.name}
                                  taskDiscussions={parseTaskDiscussions(t.notes, t.issue)}
                                />
                              </td>
                              <td className="py-1.5 px-1.5 text-center" onClick={e => e.stopPropagation()}>
                                <div className="flex items-center justify-center gap-1">
                                  {canApproveTask(user, t) && (
                                    <button
                                      type="button"
                                      onClick={(e) => handleQuickApprove(e, t)}
                                      className="p-1 bg-slate-900 hover:bg-slate-800 text-white rounded shadow-xs transition-colors"
                                      title="Nghiệm thu hoàn thành"
                                    >
                                      <span className="material-symbols-outlined text-[15px]">verified</span>
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => setDiscussionTask(t)}
                                    className="p-1 bg-slate-100 hover:bg-blue-50 text-slate-700 hover:text-primary rounded transition-colors"
                                    title="Trao đổi, hướng dẫn"
                                  >
                                    <span className="material-symbols-outlined text-[15px]">chat</span>
                                  </button>
                                  {canEditDirectOrProjectTask(t) && (
                                    <button
                                      type="button"
                                      onClick={() => openEditProjectTaskAssignModal(t)}
                                      className="p-1 bg-slate-100 hover:bg-amber-50 text-slate-600 hover:text-amber-700 rounded transition-colors"
                                      title="Sửa giao việc (người thực hiện / theo dõi / hạn)"
                                    >
                                      <span className="material-symbols-outlined text-[15px]">edit</span>
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                                  );
                                })}
                              </React.Fragment>
                            );
                          });
                        })()}
                      </React.Fragment>
                    );
                  })
                )}
                {tablePaginationMode === 'infinite' && projectVisibleLimit < projectDisplayedTasks.length && null}
              </tbody>
            </table>
          </div>

          {/* Pagination Controls for Project Tasks */}
          {projectDisplayedTasks.length > 0 && (() => {
            if (tablePaginationMode === 'infinite') {
              return null;
            }

            return (
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-white px-4 py-2 text-xs text-slate-600 shrink-0 select-none shadow-xs">
                <div className="flex items-center gap-2">
                  <span className="font-medium whitespace-nowrap">Hiển thị {(projectTaskPage - 1) * effectivePageSize + 1}-{Math.min(projectTaskPage * effectivePageSize, projectDisplayedTasks.length)} / {projectDisplayedTasks.length} công việc dự án</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={projectTaskPage <= 1}
                    onClick={() => setProjectTaskPage(1)}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-medium hover:bg-slate-50 transition-colors disabled:cursor-not-allowed disabled:opacity-40 shadow-xs"
                  >
                    Đầu
                  </button>
                  <button
                    type="button"
                    disabled={projectTaskPage <= 1}
                    onClick={() => setProjectTaskPage(p => Math.max(1, p - 1))}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-medium hover:bg-slate-50 transition-colors disabled:cursor-not-allowed disabled:opacity-40 shadow-xs"
                  >
                    Trước
                  </button>
                  <span className="px-3 font-semibold text-slate-700 whitespace-nowrap">
                    Trang {projectTaskPage} / {projectTotalPages}
                  </span>
                  <button
                    type="button"
                    disabled={projectTaskPage >= projectTotalPages}
                    onClick={() => setProjectTaskPage(p => Math.min(projectTotalPages, p + 1))}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-medium hover:bg-slate-50 transition-colors disabled:cursor-not-allowed disabled:opacity-40 shadow-xs"
                  >
                    Sau
                  </button>
                  <button
                    type="button"
                    disabled={projectTaskPage >= projectTotalPages}
                    onClick={() => setProjectTaskPage(projectTotalPages)}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-medium hover:bg-slate-50 transition-colors disabled:cursor-not-allowed disabled:opacity-40 shadow-xs"
                  >
                    Cuối
                  </button>
                </div>
              </div>
            );
          })()}

        </div>
      )}

      {/* Modal Giao việc trực tiếp / Phát sinh */}
      <Modal
        isOpen={isDirectModalOpen}
        onClose={() => {
          setIsDirectModalOpen(false);
          setEditingDirectTask(null);
        }}
        title={editingDirectTask ? 'Chỉnh sửa công việc phát sinh' : 'Giao việc phát sinh'}
        icon={editingDirectTask ? 'edit_note' : 'add_task'}
        size="lg"
        zIndexClass={MODAL_Z_INDEX.BASE}
        mobileSheet
        footer={(() => {
          const directVal = getMissingFields([
            { label: 'Tên công việc', valid: isNonEmptyString(directTaskName) },
            { label: 'Dự án', valid: isNonEmptyString(directProjectCode) },
            { label: 'Người nhận việc', valid: isNonEmptyString(directEngineerId) },
          ]);
          return (
            <>
              {!directVal.canSubmit && (
                <span className="text-[11px] text-[#DC2626] mr-auto">{directVal.summaryText}</span>
              )}
              <button
                type="button"
                onClick={() => {
                  setIsDirectModalOpen(false);
                  setEditingDirectTask(null);
                }}
                className="px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                form="direct-task-form"
                disabled={savingDirectTask || isDirectUploading || !directVal.canSubmit}
                className="px-4 py-2 rounded-lg bg-[#002060] hover:bg-blue-900 text-white text-xs font-bold shadow-xs flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                <span className="material-symbols-outlined text-[16px]">{editingDirectTask ? 'save' : 'send'}</span>
                <span>{savingDirectTask ? 'Đang lưu...' : (editingDirectTask ? 'Lưu thay đổi' : 'Giao việc')}</span>
              </button>
            </>
          );
        })()}
      >
        <form id="direct-task-form" onSubmit={handleCreateDirectTask} className="flex flex-col gap-4">
                
                {/* Tên công việc */}
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs sm:text-sm font-bold text-slate-700">
                    Nội dung công việc <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={directTaskName}
                    onChange={(e) => setDirectTaskName(e.target.value)}
                    placeholder="VD: Kiểm tra tình trạng vật tư kho, Soạn hợp đồng dịch vụ..."
                    className="w-full px-3 py-2 text-xs sm:text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary bg-white font-medium h-[38px]"
                  />
                </div>

                {/* Thuộc Dự án (Riêng 1 dòng) */}
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs sm:text-sm font-bold text-slate-700">
                    Dự án
                  </label>
                  <CustomSelect
                    value={directProjectCode}
                    onChange={(e) => setDirectProjectCode(e.target.value)}
                    searchable={true}
                    className="w-full h-[38px] text-xs sm:text-sm font-medium text-slate-800 bg-white"
                  >
                    <option value="COMPANY">Nội bộ Công ty / Văn phòng</option>
                    {projects.map(p => (
                      <option key={p.id} value={p.code}>
                        {p.name} ({p.code})
                      </option>
                    ))}
                  </CustomSelect>
                </div>

                {/* Hàng 2 cột: Người nhận việc & Người theo dõi */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {/* Chọn nhân sự nhận việc */}
                  <div className="flex flex-col gap-1.5">
                    <label className="text-xs sm:text-sm font-bold text-slate-700">
                      Người nhận việc <span className="text-red-500">*</span>
                    </label>
                    <CustomSelect
                      value={directEngineerId}
                      onChange={(e) => setDirectEngineerId(e.target.value)}
                      searchable={true}
                      placeholder="-- Chọn nhân sự --"
                      className="w-full h-[38px] text-xs sm:text-sm font-medium text-slate-800 bg-white"
                    >
                      <option value="">-- Chọn nhân sự --</option>
                      {engineers.map(eng => (
                        <option key={eng.id} value={eng.id}>
                          {eng.name} {eng.title ? `(${eng.title})` : ''}
                        </option>
                      ))}
                    </CustomSelect>
                  </div>

                  {/* Người theo dõi */}
                  <div className="flex flex-col gap-1.5">
                    <label className="text-xs sm:text-sm font-bold text-slate-700 flex items-center justify-between">
                      <span>Người theo dõi</span>
                      <span className="text-xs font-normal text-slate-500">(Tùy chọn)</span>
                    </label>
                    <CustomSelect
                      value=""
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val && !directFollowerIds.includes(val)) {
                          setDirectFollowerIds(prev => [...prev, val]);
                        }
                      }}
                      searchable={true}
                      placeholder="+ Thêm người theo dõi..."
                      className="w-full h-[38px] text-xs sm:text-sm font-medium text-slate-800 bg-white"
                    >
                      <option value="">+ Thêm người theo dõi...</option>
                      {engineers
                        .filter(eng => eng.id !== directEngineerId && !directFollowerIds.includes(eng.id))
                        .map(eng => (
                          <option key={eng.id} value={eng.id}>
                            {eng.name} {eng.title ? `(${eng.title})` : ''}
                          </option>
                        ))}
                    </CustomSelect>
                    {directFollowerIds.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 mt-1">
                        {directFollowerIds.map(fid => {
                          const eng = engineers.find(e => e.id === fid);
                          return (
                            <span
                              key={fid}
                              // allow-badge-border
                              className="inline-flex items-center gap-1 px-2 py-0.5 bg-blue-50 text-blue-800 border border-blue-200 rounded-lg text-xs font-semibold"
                            >
                              <span>{eng?.name || fid}</span>
                              <button
                                type="button"
                                onClick={() => setDirectFollowerIds(prev => prev.filter(id => id !== fid))}
                                className="text-red-500 hover:text-red-700 font-bold ml-1 cursor-pointer"
                              >✕</button>
                            </span>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {/* Hạn hoàn thành (Deadline) */}
                  <div className="flex flex-col gap-1.5">
                    <label className="text-xs sm:text-sm font-bold text-slate-700">
                      Hạn hoàn thành (Deadline)
                    </label>
                    <input
                      type="date"
                      value={directDueDate}
                      onChange={(e) => setDirectDueDate(e.target.value)}
                      className="w-full px-3 py-2 text-xs sm:text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary bg-white font-medium h-[38px]"
                    />
                  </div>

                  {/* Mức độ ưu tiên */}
                  <div className="flex flex-col gap-1.5">
                    <label className="text-xs sm:text-sm font-bold text-slate-700">
                      Mức độ ưu tiên
                    </label>
                    <CustomSelect
                      value={directPriority}
                      onChange={(e) => setDirectPriority(e.target.value as any)}
                      className="w-full h-[38px] text-xs sm:text-sm font-medium text-slate-800 bg-white"
                    >
                      <option value="Low">Thấp</option>
                      <option value="Medium">Trung bình</option>
                      <option value="High">Ưu tiên cao / Gấp</option>
                    </CustomSelect>
                  </div>
                </div>

                {/* Ghi chú & Đính kèm */}
                <div className="flex flex-col gap-1.5 relative">
                  <div className="flex items-center justify-between">
                    <label className="text-xs sm:text-sm font-bold text-slate-700 flex items-center gap-1">
                      <span className="material-symbols-outlined text-primary text-[16px]">edit_note</span>
                      Ghi chú / Hướng dẫn công việc (Tùy chọn)
                    </label>
                    <button
                      type="button"
                      onClick={() => setDirectShowAttachMenu(!directShowAttachMenu)}
                      className={`text-xs px-2.5 py-1 rounded-md border flex items-center gap-1 font-semibold transition-colors cursor-pointer ${
                        directShowAttachMenu ? 'bg-blue-100 border-blue-300 text-primary' : 'bg-slate-50 border-slate-200 text-slate-600 hover:text-primary'
                      }`}
                    >
                      <span className="material-symbols-outlined text-[15px]">attach_file</span>
                      <span>{directFile ? 'Đã đính kèm' : 'Đính kèm'}</span>
                    </button>
                  </div>

                  {directFile && (
                    <div /* allow-badge-border */ className="flex items-center justify-between bg-blue-50 px-3 py-1.5 rounded-lg text-xs text-blue-900 border border-blue-200">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="material-symbols-outlined text-[16px] text-primary shrink-0">
                          {directFile.type === 'image' ? 'image' : 'attach_file'}
                        </span>
                        <span className="truncate font-medium">{directFile.name}</span>
                      </div>
                      <button type="button" onClick={() => setDirectFile(null)} className="text-red-500 hover:text-red-700 font-bold ml-2 cursor-pointer">✕</button>
                    </div>
                  )}

                  {directShowAttachMenu && (
                    <div className="relative">
                      <div className="fixed inset-0 z-40" onClick={() => setDirectShowAttachMenu(false)} />
                      <div className="absolute right-0 top-1 z-50 bg-white rounded-lg border border-slate-200 p-1.5 flex flex-col gap-1 min-w-[170px] animate-in fade-in zoom-in-95 duration-150">
                        <button
                          type="button"
                          onClick={() => { setDirectShowAttachMenu(false); directCameraInputRef.current?.click(); }}
                          className="flex items-center gap-2 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-blue-50 hover:text-primary rounded-lg text-left cursor-pointer"
                        >
                          <span className="material-symbols-outlined text-emerald-600 text-[16px]">photo_camera</span>
                          <span>Chụp ảnh mới</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => { setDirectShowAttachMenu(false); directImageInputRef.current?.click(); }}
                          className="flex items-center gap-2 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-blue-50 hover:text-primary rounded-lg text-left cursor-pointer"
                        >
                          <span className="material-symbols-outlined text-blue-600 text-[16px]">image</span>
                          <span>Thư viện ảnh</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => { setDirectShowAttachMenu(false); directFileInputRef.current?.click(); }}
                          className="flex items-center gap-2 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-blue-50 hover:text-primary rounded-lg text-left cursor-pointer"
                        >
                          <span className="material-symbols-outlined text-amber-500 text-[16px]">folder_open</span>
                          <span>Tệp tài liệu</span>
                        </button>
                      </div>
                    </div>
                  )}

                  <input type="file" ref={directCameraInputRef} onChange={handleDirectFileUpload} className="hidden" accept="image/*" capture="environment" />
                  <input type="file" ref={directImageInputRef} onChange={handleDirectFileUpload} className="hidden" accept="image/*" />
                  <input type="file" ref={directFileInputRef} onChange={handleDirectFileUpload} className="hidden" accept="*/*" />

                  <textarea
                    rows={3}
                    value={directNotes}
                    onChange={(e) => setDirectNotes(e.target.value)}
                    onPaste={handleDirectPaste}
                    placeholder="Nhập hướng dẫn, yêu cầu hoặc lưu ý gửi cho nhân sự..."
                    className="w-full px-3 py-2 text-xs sm:text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary bg-white resize-none"
                  />
                </div>

        </form>
      </Modal>

      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title="Giao việc cho nhân viên"
        icon="assignment_add"
        size="sm"
        zIndexClass={MODAL_Z_INDEX.BASE}
        mobileSheet
        footer={
          <>
            <button
              type="button"
              onClick={() => setIsModalOpen(false)}
              className="px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="button"
              onClick={handleAssign}
              className="px-4 py-2 rounded-lg bg-[#002060] hover:bg-blue-900 text-white text-xs font-bold shadow-xs flex items-center gap-1.5 cursor-pointer"
            >
              <span className="material-symbols-outlined text-[16px]">check_circle</span>
              Xác nhận giao việc
            </button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
              <div /* allow-badge-border */ className="bg-blue-50 text-blue-800 p-3 rounded-lg text-sm font-medium border border-blue-100 flex items-center gap-2">
                <span className="material-symbols-outlined text-blue-500">info</span>
                Bạn đang chọn giao {selectedTaskIds.length} đầu mục công việc.
              </div>
              
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <label className="text-sm font-bold text-slate-700">Chọn người phụ trách <span className="text-red-500">*</span></label>
                    {assignableEngineers.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          const allIds = assignableEngineers.map(e => e.id);
                          const isAll = allIds.every(id => selectedEngineerIds.includes(id));
                          if (isAll) {
                            setSelectedEngineerIds([]);
                          } else {
                            setSelectedEngineerIds(allIds);
                            setBatchFollowerIds(prev => prev.filter(id => !allIds.includes(id)));
                          }
                        }}
                        className="text-xs text-primary hover:underline font-bold cursor-pointer"
                      >
                        {assignableEngineers.every(e => selectedEngineerIds.includes(e.id)) ? 'Bỏ chọn tất cả' : 'Chọn tất cả'}
                      </button>
                    )}
                  </div>
                  {assignableEngineers.length > 3 && (
                    <div className="relative">
                      <input
                        type="text"
                        placeholder="Tìm nhân sự..."
                        value={assigneeSearchQuery}
                        onChange={(e) => setAssigneeSearchQuery(e.target.value)}
                        className="text-xs px-2 py-1 pl-6 border border-slate-200 rounded-md focus:outline-none focus:border-primary w-36 bg-white"
                      />
                      <span className="material-symbols-outlined absolute left-1.5 top-1/2 -translate-y-1/2 text-slate-500 text-xs pointer-events-none">search</span>
                      {assigneeSearchQuery && (
                        <button
                          type="button"
                          onClick={() => setAssigneeSearchQuery('')}
                          className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-600 text-xs"
                        >
                          ✕
                        </button>
                      )}
                    </div>
                  )}
                </div>
                <div className="max-h-48 overflow-y-auto border border-slate-200 rounded-lg p-2 space-y-1 bg-slate-50">
                  {assignableEngineers.length === 0 ? (
                    <div className="p-3 text-center text-xs text-amber-600 font-medium">
                      Dự án này chưa có nhân sự thành viên nào. Vui lòng thêm thành viên trong Quản lý dự án trước khi giao việc.
                    </div>
                  ) : (
                    assignableEngineers
                      .filter(e => {
                        if (!assigneeSearchQuery.trim()) return true;
                        const q = assigneeSearchQuery.trim().toLowerCase();
                        return e.name?.toLowerCase().includes(q) || (e.title && e.title.toLowerCase().includes(q));
                      })
                      .map(e => {
                        const isChecked = selectedEngineerIds.includes(e.id);
                        return (
                          <label key={e.id} className="flex items-center gap-2 p-1.5 hover:bg-slate-100 rounded cursor-pointer transition-colors">
                            <input 
                              type="checkbox" 
                              checked={isChecked}
                              onChange={(ev) => {
                                if (ev.target.checked) setSelectedEngineerIds(prev => [...prev, e.id]);
                                else setSelectedEngineerIds(prev => prev.filter(id => id !== e.id));
                              }}
                              className="rounded border-slate-300 text-primary focus:ring-primary"
                            />
                            <div>
                              <div className="text-sm font-bold text-slate-700">{e.name}</div>
                              <div className="text-xs text-slate-500">{e.title || 'Nhân viên'}</div>
                            </div>
                          </label>
                        );
                      })
                  )}
                </div>
              </div>

              {/* Người theo dõi (Tùy chọn) */}
              <div className="flex flex-col gap-1.5">
                <label className="text-sm font-bold text-slate-700 flex items-center justify-between">
                  <span>Người theo dõi</span>
                  <span className="text-xs font-normal text-slate-500">(Tùy chọn)</span>
                </label>
                <CustomSelect
                  value=""
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val && !batchFollowerIds.includes(val)) {
                      setBatchFollowerIds(prev => [...prev, val]);
                    }
                  }}
                  searchable={true}
                  placeholder="+ Thêm người theo dõi..."
                  className="w-full h-[38px] text-sm bg-white font-medium"
                >
                  <option value="">+ Thêm người theo dõi...</option>
                  {engineers
                    .filter(e => !selectedEngineerIds.includes(e.id) && !batchFollowerIds.includes(e.id))
                    .map(e => (
                      <option key={e.id} value={e.id}>{e.name} {e.title ? `(${e.title})` : ''}</option>
                    ))}
                </CustomSelect>
                {batchFollowerIds.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 mt-1">
                    {batchFollowerIds.map(fid => {
                      const eng = engineers.find(e => e.id === fid);
                      return (
                        <span
                          key={fid}
                          // allow-badge-border
                          className="inline-flex items-center gap-1 px-2 py-0.5 bg-blue-50 text-blue-800 border border-blue-200 rounded-lg text-xs font-semibold"
                        >
                          <span>{eng?.name || fid}</span>
                          <button
                            type="button"
                            onClick={() => setBatchFollowerIds(prev => prev.filter(id => id !== fid))}
                            className="text-red-500 hover:text-red-700 font-bold ml-1 cursor-pointer"
                          >✕</button>
                        </span>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Hạn hoàn thành (Deadline) */}
              <div className="flex flex-col gap-1.5">
                <label className="text-sm font-bold text-slate-700 flex items-center justify-between">
                  <span>Hạn hoàn thành (Deadline)</span>
                  <span className="text-xs font-normal text-slate-500">(Tùy chọn)</span>
                </label>
                <div className="relative flex items-center">
                  <input
                    type="date"
                    value={batchDueDate}
                    onChange={(e) => setBatchDueDate(e.target.value)}
                    className="w-full h-[38px] px-3 border border-slate-300 rounded-lg text-sm bg-white focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary font-medium text-slate-700 cursor-pointer"
                  />
                  {batchDueDate && (
                    <button
                      type="button"
                      onClick={() => setBatchDueDate('')}
                      className="absolute right-8 text-slate-500 hover:text-slate-600 cursor-pointer p-1"
                      title="Xóa hạn hoàn thành"
                    >
                      <span className="material-symbols-outlined text-[16px]">close</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="flex flex-col gap-1.5 relative">
                <div className="flex items-center justify-between">
                  <label className="text-sm font-bold text-slate-700 flex items-center gap-1">
                    <span className="material-symbols-outlined text-primary text-[16px]">edit_note</span>
                    Ghi chú / Hướng dẫn công việc (Tùy chọn)
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowAttachMenu(!showAttachMenu)}
                    className={`text-xs px-2 py-1 rounded-md border flex items-center gap-1 font-semibold transition-colors cursor-pointer ${showAttachMenu ? 'bg-blue-100 border-blue-300 text-blue-900' : 'bg-slate-50 border-slate-200 text-slate-600 hover:text-blue-900'}`}
                  >
                    <span className="material-symbols-outlined text-[16px]">attach_file</span>
                    <span>Đính kèm</span>
                  </button>
                </div>

                {/* Thẻ xem trước File đang đính kèm */}
                {selectedFile && (
                  <div /* allow-badge-border */ className="flex items-center justify-between bg-blue-50 px-2.5 py-1.5 rounded-lg text-[11px] text-blue-900 border border-blue-100">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="material-symbols-outlined text-[16px] text-blue-700 shrink-0">
                        {selectedFile.type === 'image' ? 'image' : 'attach_file'}
                      </span>
                      <span className="truncate font-medium max-w-[240px]">{selectedFile.name}</span>
                    </div>
                    <button type="button" onClick={() => { if (selectedFile?.url) deleteStorageFiles([selectedFile.url]); setSelectedFile(null); }} className="text-red-500 hover:text-red-700 font-bold ml-2 cursor-pointer">✕</button>
                  </div>
                )}

                {/* Popover Menu: Camera / Thư viện / Tệp */}
                {showAttachMenu && (
                  <>
                    <div className="fixed inset-0 z-40" onClick={() => setShowAttachMenu(false)} />
                    <div className="absolute right-0 top-7 z-50 bg-white rounded-lg border border-slate-200 p-1.5 flex flex-col gap-1 min-w-[170px] animate-in fade-in zoom-in-95 duration-150">
                      <button
                        type="button"
                        onClick={() => {
                          setShowAttachMenu(false);
                          cameraInputRef.current?.click();
                        }}
                        className="flex items-center gap-2.5 px-3 py-2 text-[12px] font-semibold text-slate-700 hover:bg-blue-50 hover:text-blue-900 rounded-lg transition-colors text-left cursor-pointer"
                      >
                        <span className="material-symbols-outlined text-emerald-600 text-[18px]">photo_camera</span>
                        <span>Chụp ảnh mới</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowAttachMenu(false);
                          imageInputRef.current?.click();
                        }}
                        className="flex items-center gap-2.5 px-3 py-2 text-[12px] font-semibold text-slate-700 hover:bg-blue-50 hover:text-blue-900 rounded-lg transition-colors text-left cursor-pointer"
                      >
                        <span className="material-symbols-outlined text-blue-600 text-[18px]">image</span>
                        <span>Thư viện ảnh</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowAttachMenu(false);
                          fileInputRef.current?.click();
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
                <input type="file" ref={cameraInputRef} onChange={handleFileUpload} className="hidden" accept="image/*" capture="environment" />
                <input type="file" ref={imageInputRef} onChange={handleFileUpload} className="hidden" accept="image/*" />
                <input type="file" ref={fileInputRef} onChange={handleFileUpload} className="hidden" accept="*/*" />

                <textarea 
                  value={assignNote} 
                  onChange={(e) => setAssignNote(e.target.value)}
                  onPaste={handlePaste}
                  rows={3}
                  placeholder="Nhập yêu cầu, lưu ý hoặc tiêu chuẩn kỹ thuật gửi cho nhân viên..."
                  className="border border-slate-300 rounded-lg p-2.5 text-sm bg-white focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary w-full resize-none"
                />
              </div>
        </div>
      </Modal>

      <TaskDiscussionModal
        isOpen={!!discussionTask}
        onClose={() => setDiscussionTask(null)}
        task={tasks.find(tk => tk.id === discussionTask?.id) || discussionTask}
        currentUserId={user?.id}
        currentUserName={user?.name || user?.username}
        currentUserRole={user?.role}
        isAssigner={isUserTaskAssigner(user, discussionTask, engineers)}
        isAssignee={isUserTaskAssignee(user, discussionTask, engineers)}
        onSendReply={handleSendReply}
        onSendQuestion={handleSendReply}
        onAccept={handleAcceptTask}
        onAcceptTask={handleAcceptTask}
      />

      {/* MOBILE TASK FILTER BOTTOM SHEET */}
      {isTaskFilterSheetOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex flex-col justify-end">
          <div
            className="absolute inset-0 bg-slate-900/40"
            onClick={() => setIsTaskFilterSheetOpen(false)}
          />
          <div className="relative bg-white rounded-t-2xl p-4 space-y-4 z-10 border-t border-slate-200 max-h-[85vh] overflow-y-auto pb-[calc(4.5rem+env(safe-area-inset-bottom,0px))]">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <div className="flex items-center gap-1.5 font-bold text-sm text-slate-900">
                <span className="material-symbols-outlined text-primary text-base">tune</span>
                <span>Bộ lọc danh sách công việc</span>
              </div>
              <button
                type="button"
                onClick={() => setIsTaskFilterSheetOpen(false)}
                className="p-1 text-slate-500 hover:text-slate-600"
              >
                <span className="material-symbols-outlined text-lg">close</span>
              </button>
            </div>

            {/* Filter 1: Trạng thái công việc */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-500 uppercase tracking-wider block">Trạng thái công việc</label>
              <div className="grid grid-cols-2 gap-1.5">
                {activeTab === 'direct' ? (
                  [
                    { id: 'all', label: `Tất cả (${directKpiStats.total})` },
                    { id: 'pending', label: `Chờ nhận (${directKpiStats.pending})` },
                    { id: 'in_progress', label: `Đang làm (${directKpiStats.inProgress})` },
                    { id: 'overdue', label: `Quá hạn (${directKpiStats.overdue})` },
                    { id: 'completed', label: `Hoàn thành (${directKpiStats.completed})` },
                  ].map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => setDirectFilterStatus(st.id as any)}
                      className={`py-2 px-2.5 rounded-lg text-xs font-bold border text-center transition-all cursor-pointer ${
                        directFilterStatus === st.id
                          ? 'bg-[#002060] text-white border-[#002060] shadow-2xs'
                          : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {st.label}
                    </button>
                  ))
                ) : (
                  [
                    { id: 'all', label: `Tất cả (${projectKpiStats.total})` },
                    { id: 'unassigned', label: `Cần phân công (${projectKpiStats.unassigned})` },
                    { id: 'pending', label: `Chờ nhận (${projectKpiStats.pending})` },
                    { id: 'in_progress', label: `Đang làm (${projectKpiStats.inProgress})` },
                    { id: 'review', label: `Chờ nghiệm thu (${projectKpiStats.review})` },
                    { id: 'completed', label: `Hoàn thành (${projectKpiStats.completed})` },
                  ].map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => setProjectFilterStatus(st.id as any)}
                      className={`py-2 px-2.5 rounded-lg text-xs font-bold border text-center transition-all cursor-pointer ${
                        projectFilterStatus === st.id
                          ? 'bg-[#002060] text-white border-[#002060] shadow-2xs'
                          : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {st.label}
                    </button>
                  ))
                )}
              </div>
            </div>

            {/* Filter 2: Chọn Dự án */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-500 uppercase tracking-wider block">Dự án</label>
              <CustomSelect
                variant="toolbar"
                value={filterProjectCode}
                onChange={(e) => setFilterProjectCode(e.target.value)}
                searchable={true}
                className="w-full h-9 text-xs font-bold bg-slate-50 hover:bg-slate-100 text-slate-800 cursor-pointer"
              >
                <option value="all">Toàn bộ Dự án ({projects.length})</option>
                {projects.map(p => (
                  <option key={p.id} value={p.code}>[{p.code}] {p.name}</option>
                ))}
              </CustomSelect>
            </div>

            {/* Filter 3: Chọn Nhân viên */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-500 uppercase tracking-wider block">Người phụ trách / Nhân sự</label>
              <CustomSelect
                variant="toolbar"
                value={filterEmployeeId}
                onChange={(e) => setFilterEmployeeId(e.target.value)}
                searchable={true}
                className="w-full h-9 text-xs font-bold bg-slate-50 hover:bg-slate-100 text-slate-800 cursor-pointer"
              >
                <option value="all">Tất cả Nhân viên ({engineers.length})</option>
                {engineers.map(eng => (
                  <option key={eng.id} value={eng.id}>{eng.name}</option>
                ))}
              </CustomSelect>
            </div>

            {/* Action Buttons */}
            <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => {
                  setProjectFilterStatus('all');
                  setFilterProjectCode('all');
                  setFilterEmployeeId('all');
                  setProjectSearch('');
                  setIsTaskFilterSheetOpen(false);
                }}
                className="flex-1 py-2.5 rounded-lg border border-slate-200 bg-slate-50 text-slate-600 font-bold text-xs cursor-pointer"
              >
                Xóa bộ lọc
              </button>
              <button
                type="button"
                onClick={() => setIsTaskFilterSheetOpen(false)}
                className="flex-1 py-2.5 rounded-lg bg-[#002060] text-white font-bold text-xs shadow-2xs cursor-pointer"
              >
                Áp dụng
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        isOpen={!!taskToDelete}
        onClose={() => setTaskToDelete(null)}
        onConfirm={handleConfirmDeleteTask}
        title="Xác nhận xóa công việc"
        message={`Bạn có chắc chắn muốn xóa công việc "${taskToDelete?.name}"?`}
        confirmText="Xóa công việc"
        icon="delete"
      />

      <Toast show={toastState.show} message={toastState.message} type={toastState.type} />

      {peoplePopup && (
        <Modal
          isOpen={true}
          onClose={() => setPeoplePopup(null)}
          title={peoplePopup.title}
          size="sm"
        >
          <div className="p-3 space-y-1.5 max-h-72 overflow-y-auto custom-scrollbar">
            {peoplePopup.names.map((name, idx) => (
              <div key={idx} className="flex items-center gap-2 px-2.5 py-1.5 rounded bg-slate-50 border border-slate-100 text-xs font-semibold text-slate-700">
                <span className="w-5 h-5 rounded-full bg-[#002060]/10 text-[#002060] text-[11px] font-bold flex items-center justify-center shrink-0">
                  {idx + 1}
                </span>
                <span>{name}</span>
              </div>
            ))}
          </div>
        </Modal>
      )}
    </div>
  );
};
