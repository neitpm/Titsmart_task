
import React, { useState, useMemo, useEffect, useRef } from 'react';
import { useLocation, useSearchParams, useNavigate, Navigate } from 'react-router-dom';
import { CustomSelect } from '../components/common/CustomSelect';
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
import { isUserTaskAssignee, isUserTaskAssigner, isUserTaskFollower, getTaskFollowerNames, isTaskReadyForAssignment, getTaskDiscussionSenderRole, canUserApproveTask } from '../utils/taskPermission';
import { EmployeePeriodToolbar } from '../components/tasks/EmployeePeriodToolbar';
import { TimePeriodType, getDateRangeForPeriod, isTaskInPeriod, isTaskAssignedToPerson, getTaskTimeBounds } from '../utils/taskPeriodFilter';
import { useUIStore } from '../services/uiStore';
import { TabOverview } from '../components/common/TabOverview';
import { ResponsiveContainer, BarChart, Bar, LineChart, Line, CartesianGrid, XAxis, YAxis, Tooltip, Cell } from 'recharts';

export const TaskAssignmentPage: React.FC = () => {
  const navigate = useNavigate();
  const tasks = useRealtimeStore(state => state.tasks);
  const projects = useRealtimeStore(state => state.projects);
  const engineers = useRealtimeStore(state => state.engineers);
  const updateTask = useRealtimeStore(state => state.updateTask);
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

  const [staffOverviewPeriod, setStaffOverviewPeriod] = useState<'today' | 'month' | 'quarter' | 'year' | 'all'>('all');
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
    updateTask(task.id, {
      status: 'Hoàn thành',
      progress: 1,
      constrStatus: 'Đã hoàn thành',
      isDone: true,
      completedAt: task.completedAt || todayStr
    });
    triggerToast(`Đã nghiệm thu hoàn thành: "${task.name}"!`, 'success');

    const store = useRealtimeStore.getState();
    const adminName = user?.name || user?.username || 'Quản lý';
    const adminId = user?.id || '';
    store.logActivity(`Người giao việc ${adminName} đã NGHIỆM THU HOÀN THÀNH công việc: "${task.name}"`, task.projectCode);

    if (store.addNotification && (task.assignedEngineerId || task.assignedEngineerName)) {
      const engId = task.assignedEngineerId || '';
      const engName = task.assignedEngineerName?.split('|')[0] || '';
      await store.addNotification({
        title: `Công việc đã nghiệm thu`,
        message: `${adminName} đã nghiệm thu hoàn thành công việc "${task.name}" [${task.projectCode}].`,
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
          message: `${senderRole} ${userName} đã trao đổi về công việc "${task.name}" [${task.projectCode}]: "${replyText || (fileAttachment ? (fileAttachment.type === 'image' ? 'Đã gửi 1 hình ảnh' : `Đã đính kèm tệp: ${fileAttachment.name}`) : '')}".`,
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
  const [activeTab, setActiveTab] = useState<'overview' | 'project_tasks' | 'unassigned' | 'assigned' | 'completed' | 'direct' | 'my-tasks'>(() => {
    if (urlTab === 'overview') return 'overview';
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
    return 'unassigned';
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
      setActiveTab('overview');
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
      const nextStatus = isTaskDoneOrCompleted
        ? (existingTask.status === 'Chờ nghiệm thu' ? 'Chờ nghiệm thu' : 'Hoàn thành')
        : 'Chờ nhận việc';

      updateTask(id, {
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
    <div className="flex flex-col h-full bg-slate-50 w-full overflow-hidden">
      <div className="border-b border-slate-200 bg-white shadow-sm px-3 md:px-6 md:pr-20 py-2.5 md:py-0 md:h-12 flex flex-col md:flex-row justify-between items-start md:items-center gap-2.5 md:gap-2 relative z-50 shrink-0 no-drag-region electron-no-drag" style={{ WebkitAppRegion: 'no-drag' } as any}>
        <div className="flex flex-col sm:flex-row sm:items-center gap-2 md:gap-4 w-full md:w-auto min-w-0">
          <div className="flex items-center gap-1.5 shrink-0 h-7 sm:h-8 md:h-auto pr-12 md:pr-0">
            <MobileMenuTrigger />
            <span className="page-title text-sm md:text-base font-extrabold text-slate-900 border-l-4 border-primary pl-2 shrink-0">
              Công việc
            </span>
            <span className="material-symbols-outlined text-slate-400 text-[13px] shrink-0 select-none">
              arrow_forward_ios
            </span>
            <h1 className="text-sm md:text-base font-bold text-slate-700 shrink-0">
              {activeTab === 'overview' ? 'Tổng quan' : activeTab === 'direct' ? 'Phát sinh' : 'Dự án'}
            </h1>
          </div>
        </div>
      </div>

      {activeTab === 'overview' ? (() => {
        const todayStr = new Date().toISOString().split('T')[0];
        const allActionableTasks = tasks.filter((t) => !isTaskSectionHeaderItem(t));
        const pendingCount = allActionableTasks.filter((t) => String(t.status) === 'pending' || (!t.assignedEngineerId && !isTaskActuallyDone(t))).length;
        const inProgressCount = allActionableTasks.filter((t) => !isTaskActuallyDone(t) && (String(t.status) === 'in_progress' || String(t.status) === 'review')).length;
        const overdueCount = allActionableTasks.filter((t) => !isTaskActuallyDone(t) && t.dueDate && String(t.dueDate).slice(0, 10) < todayStr).length;
        const completedCount = allActionableTasks.filter((t) => isTaskActuallyDone(t)).length;
        return (
        <div className="flex-1 overflow-y-auto bg-slate-50">
          <TabOverview
            kpis={[
              {
                id: 'all',
                label: 'Tổng công việc',
                value: allActionableTasks.length,
                onClick: () => {
                  setProjectFilterStatus('all');
                  setActiveTab('project_tasks');
                },
                tone: 'default',
              },
              {
                id: 'pending',
                label: 'Chờ nhận / Chưa giao',
                value: pendingCount,
                onClick: () => {
                  setProjectFilterStatus('unassigned');
                  setActiveTab('project_tasks');
                },
                tone: 'info',
              },
              {
                id: 'in_progress',
                label: 'Đang làm',
                value: inProgressCount,
                onClick: () => {
                  setProjectFilterStatus('in_progress');
                  setActiveTab('project_tasks');
                },
                tone: 'primary',
              },
              {
                id: 'overdue',
                label: 'Quá hạn',
                value: overdueCount,
                onClick: () => {
                  setProjectFilterStatus('overdue');
                  setActiveTab('project_tasks');
                },
                tone: 'danger',
              },
              {
                id: 'completed',
                label: 'Hoàn thành',
                value: completedCount,
                onClick: () => {
                  setProjectFilterStatus('completed');
                  setActiveTab('project_tasks');
                },
                tone: 'success',
              },
            ]}
            chartTitle="Phân bố trạng thái & Xu hướng 7 ngày gần nhất"
            hasChartData={allActionableTasks.length > 0}
            chartContent={
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                <div className="h-52 w-full bg-white border border-slate-200 rounded-md p-2">
                  <div className="text-[11px] font-bold text-slate-600 mb-1">Theo trạng thái (Bấm cột để lọc)</div>
                  <ResponsiveContainer width="100%" height="88%">
                    <BarChart
                      data={[
                        { key: 'unassigned', name: 'Chờ nhận', count: pendingCount, fill: '#0284c7' },
                        { key: 'in_progress', name: 'Đang làm', count: inProgressCount, fill: '#1d4ed8' },
                        { key: 'overdue', name: 'Quá hạn', count: overdueCount, fill: '#e11d48' },
                        { key: 'completed', name: 'Hoàn thành', count: completedCount, fill: '#059669' },
                      ]}
                      margin={{ top: 8, right: 12, left: 0, bottom: 4 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                      <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#475569' }} axisLine={false} tickLine={false} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} width={28} />
                      <Tooltip cursor={{ fill: '#f1f5f9' }} contentStyle={{ fontSize: '12px', borderRadius: '6px' }} />
                      <Bar
                        dataKey="count"
                        name="Số việc"
                        radius={[4, 4, 0, 0]}
                        barSize={36}
                        className="cursor-pointer"
                        onClick={(entry: any) => {
                          if (entry?.key) {
                            setProjectFilterStatus(entry.key);
                            setActiveTab('project_tasks');
                          }
                        }}
                      >
                        {[
                          { key: 'unassigned', fill: '#0284c7' },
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
                <div className="h-52 w-full bg-white border border-slate-200 rounded-md p-2">
                  <div className="text-[11px] font-bold text-slate-600 mb-1">Xu hướng tạo mới & hoàn thành (7 ngày)</div>
                  <ResponsiveContainer width="100%" height="88%">
                    <LineChart
                      data={Array.from({ length: 7 }, (_, i) => {
                        const d = new Date();
                        d.setDate(d.getDate() - (6 - i));
                        const iso = d.toISOString().split('T')[0];
                        const label = `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
                        const createdCount = allActionableTasks.filter((t) => String(t.createdAt || '').startsWith(iso)).length;
                        const doneCount = allActionableTasks.filter((t) => isTaskActuallyDone(t) && String(t.completedAt || t.updatedAt || '').startsWith(iso)).length;
                        return { label, created: createdCount, completed: doneCount };
                      })}
                      margin={{ top: 8, right: 12, left: 0, bottom: 4 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                      <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#475569' }} axisLine={false} tickLine={false} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} width={28} />
                      <Tooltip contentStyle={{ fontSize: '12px', borderRadius: '6px' }} />
                      <Line type="monotone" dataKey="created" name="Tạo mới" stroke="#1d4ed8" strokeWidth={2} dot={{ r: 3 }} />
                      <Line type="monotone" dataKey="completed" name="Hoàn thành" stroke="#059669" strokeWidth={2} dot={{ r: 3 }} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>
            }
          />
          {/* Bảng theo dõi công việc theo từng nhân sự cấp dưới */}
          <div>
            <div className="bg-white border-t border-slate-200 overflow-hidden">
              <div className="px-3.5 py-2 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                  Theo dõi công việc theo nhân sự ({engineers.length})
                </span>
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="text-slate-500 font-bold uppercase tracking-wide mr-1">KỲ THỐNG KÊ:</span>
                  {[
                    { key: 'today', label: 'Hôm nay' },
                    { key: 'month', label: 'Tháng này' },
                    { key: 'quarter', label: 'Quý này' },
                    { key: 'year', label: 'Năm nay' },
                    { key: 'all', label: 'Tất cả' },
                  ].map((p) => (
                    <button
                      key={p.key}
                      type="button"
                      onClick={() => setStaffOverviewPeriod(p.key as any)}
                      className={`px-2.5 py-1 rounded text-[11px] font-semibold transition-all cursor-pointer border ${
                        staffOverviewPeriod === p.key
                          ? 'bg-[#002060] text-white border-[#002060]'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                  <span className="text-slate-400 hidden md:inline ml-1">• Nhấp vào nhân sự để lọc chi tiết</span>
                </div>
              </div>
              <div className="overflow-x-auto max-h-72 overflow-y-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-slate-50/80 text-[10px] font-bold uppercase text-slate-500 border-b border-slate-200 sticky top-0">
                    <tr>
                      <th className="py-2 px-3">Nhân sự</th>
                      <th className="py-2 px-3 text-center">Tổng việc</th>
                      <th className="py-2 px-3 text-center">Chờ nhận</th>
                      <th className="py-2 px-3 text-center">Đang làm</th>
                      <th className="py-2 px-3 text-center">Quá hạn</th>
                      <th className="py-2 px-3 text-center">Hoàn thành</th>
                      <th className="py-2 px-3 text-right">Tỷ lệ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {engineers
                      .map((eng) => {
                        const engTasks = allActionableTasks.filter((t) => {
                          if (!isUserTaskAssignee(eng as any, t, engineers)) return false;
                          if (staffOverviewPeriod !== 'all') {
                            const taskDateStr = String(t.dueDate || (t as any).createdAt || (t as any).startDate || '').slice(0, 10);
                            if (!taskDateStr) return false;
                            const now = new Date();
                            const todayYmd = now.toISOString().slice(0, 10);
                            if (staffOverviewPeriod === 'today' && taskDateStr !== todayYmd) return false;
                            if (staffOverviewPeriod === 'month' && taskDateStr.slice(0, 7) !== todayYmd.slice(0, 7)) return false;
                            if (staffOverviewPeriod === 'quarter') {
                              const q = Math.floor(now.getMonth() / 3);
                              const d = new Date(taskDateStr);
                              if (d.getFullYear() !== now.getFullYear() || Math.floor(d.getMonth() / 3) !== q) return false;
                            }
                            if (staffOverviewPeriod === 'year' && taskDateStr.slice(0, 4) !== todayYmd.slice(0, 4)) return false;
                          }
                          return true;
                        });
                        const total = engTasks.length;
                        const pending = engTasks.filter((t) => !isTaskActuallyDone(t) && t.status === 'Chờ nhận việc').length;
                        const doing = engTasks.filter((t) => !isTaskActuallyDone(t) && (t.status === 'Đang làm' || t.status === 'Chờ nghiệm thu')).length;
                        const todayYmd = new Date().toISOString().slice(0, 10);
                        const overdue = engTasks.filter((t) => !isTaskActuallyDone(t) && t.dueDate && String(t.dueDate).slice(0, 10) < todayYmd).length;
                        const done = engTasks.filter((t) => isTaskActuallyDone(t)).length;
                        const pct = total > 0 ? Math.round((done / total) * 100) : 0;
                        return { eng, total, pending, doing, overdue, done, pct };
                      })
                      .filter((row) => row.total > 0)
                      .sort((a, b) => b.total - a.total)
                      .map(({ eng, total, pending, doing, overdue, done, pct }) => (
                        <tr
                          key={eng.id}
                          onClick={() => {
                            setProjectFilterAssignee(eng.id);
                            setActiveTab('project_tasks');
                          }}
                          className="hover:bg-blue-50/50 cursor-pointer transition-colors"
                        >
                          <td className="py-2 px-3 font-semibold text-slate-800">{eng.name}</td>
                          <td className="py-2 px-3 text-center font-bold text-slate-700">{total}</td>
                          <td className="py-2 px-3 text-center font-semibold text-blue-600">{pending}</td>
                          <td className="py-2 px-3 text-center font-semibold text-amber-600">{doing}</td>
                          <td className="py-2 px-3 text-center font-bold text-rose-600">{overdue}</td>
                          <td className="py-2 px-3 text-center font-bold text-emerald-600">{done}</td>
                          <td className="py-2 px-3 text-right font-mono font-bold text-slate-700">{pct}%</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
          <div className="p-3 grid grid-cols-1 sm:grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => navigate('/task-assignment?tab=unassigned')}
              className="text-left p-3 bg-white border border-slate-200 rounded-md hover:border-primary transition-colors cursor-pointer"
            >
              <div className="text-xs font-bold text-slate-900">Công việc Dự án</div>
              <div className="text-[11px] text-slate-500 mt-0.5">Xem và giao việc theo từng hạng mục dự án</div>
            </button>
            <button
              type="button"
              onClick={() => navigate('/task-assignment?tab=direct')}
              className="text-left p-3 bg-white border border-slate-200 rounded-md hover:border-primary transition-colors cursor-pointer"
            >
              <div className="text-xs font-bold text-slate-900">Công việc Phát sinh</div>
              <div className="text-[11px] text-slate-500 mt-0.5">Quản lý việc giao trực tiếp và xử lý nhanh</div>
            </button>
            <button
              type="button"
              onClick={() => navigate('/work-plan')}
              className="text-left p-3 bg-white border border-slate-200 rounded-md hover:border-primary transition-colors cursor-pointer"
            >
              <div className="text-xs font-bold text-slate-900">Kế hoạch công việc</div>
              <div className="text-[11px] text-slate-500 mt-0.5">Theo dõi lịch tổng hợp theo tháng, tuần</div>
            </button>
          </div>
        </div>
        );
      })() : activeTab === 'direct' ? (
        /* GIAO DIỆN GIAO VIỆC TRỰC TIẾP / VIỆC PHÁT SINH (EDGE-TO-EDGE & TỐI ƯU MOBILE) */
        <div className="flex-1 overflow-hidden flex flex-col bg-white">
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
          
          {/* Thanh Filter Nhân sự & Thời gian (Desktop Only) */}
          <div className="hidden md:flex border-b border-slate-200/80 bg-slate-50/70 px-3 sm:px-4 py-1.5 flex-wrap items-center justify-between gap-2 shrink-0">
            <EmployeePeriodToolbar
              engineers={engineers}
              selectedEmployeeId={filterEmployeeId}
              onEmployeeChange={setFilterEmployeeId}
              periodType={filterPeriodType}
              onPeriodChange={setFilterPeriodType}
              customStartDate={filterCustomStart}
              customEndDate={filterCustomEnd}
              onCustomRangeChange={(start, end) => {
                setFilterCustomStart(start);
                setFilterCustomEnd(end);
              }}
            />
          </div>

          {/* Thanh Filter & Search & Nút Giao việc (Desktop Only) */}
          <div className="hidden md:flex border-b border-slate-200 bg-white px-3 sm:px-4 py-2 flex-col sm:flex-row justify-between items-start sm:items-center gap-2 shrink-0">
            {/* Filter Status Chips */}
            <div className="flex items-center gap-1 overflow-x-auto custom-scrollbar w-full sm:w-auto pb-1 sm:pb-0">
              <button
                type="button"
                onClick={() => setDirectFilterStatus('all')}
                className={`px-2.5 py-1 rounded text-[11px] font-bold transition-colors whitespace-nowrap cursor-pointer ${
                  directFilterStatus === 'all' ? 'bg-slate-900 text-white shadow-xs' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                Tất cả ({directKpiStats.total})
              </button>
              <button
                type="button"
                onClick={() => setDirectFilterStatus('pending')}
                className={`px-2.5 py-1 rounded text-[11px] font-bold transition-colors whitespace-nowrap cursor-pointer ${
                  directFilterStatus === 'pending' ? 'bg-slate-900 text-white shadow-xs' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                Chờ nhận ({directKpiStats.pending})
              </button>
              <button
                type="button"
                onClick={() => setDirectFilterStatus('in_progress')}
                className={`px-2.5 py-1 rounded text-[11px] font-bold transition-colors whitespace-nowrap cursor-pointer ${
                  directFilterStatus === 'in_progress' ? 'bg-slate-900 text-white shadow-xs' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                Đang làm ({directKpiStats.inProgress})
              </button>
              <button
                type="button"
                onClick={() => setDirectFilterStatus('review')}
                className={`px-2.5 py-1 rounded text-[11px] font-bold transition-colors whitespace-nowrap cursor-pointer ${
                  directFilterStatus === 'review' ? 'bg-slate-900 text-white shadow-xs' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                Chờ nghiệm thu ({directKpiStats.review})
              </button>
              <button
                type="button"
                onClick={() => setDirectFilterStatus('completed')}
                className={`px-2.5 py-1 rounded text-[11px] font-bold transition-colors whitespace-nowrap cursor-pointer ${
                  directFilterStatus === 'completed' ? 'bg-slate-900 text-white shadow-xs' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                Hoàn thành ({directKpiStats.completed})
              </button>
              {directKpiStats.overdue > 0 && (
                <button
                  type="button"
                  onClick={() => setDirectFilterStatus('overdue')}
                  className={`px-2.5 py-1 rounded text-[11px] font-bold transition-colors whitespace-nowrap cursor-pointer ${
                    directFilterStatus === 'overdue' ? 'bg-slate-900 text-white shadow-xs' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  Trễ hạn ({directKpiStats.overdue})
                </button>
              )}
            </div>

            {/* Actions: Search & Nút Giao việc */}
            <div className="flex items-center gap-2 w-full sm:w-auto shrink-0 flex-nowrap">
              <div className="relative flex-1 sm:w-60 md:w-72 lg:w-80 sm:flex-initial">
                <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 text-[15px]">search</span>
                <input
                  type="text"
                  value={directSearch}
                  onChange={(e) => setDirectSearch(e.target.value)}
                  placeholder="Tìm nội dung, người nhận, ghi chú..."
                  className="w-full pl-8 pr-7 py-1 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary bg-white h-[32px] font-medium"
                />
                {directSearch && (
                  <button
                    type="button"
                    onClick={() => setDirectSearch('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[14px]">close</span>
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => setIsDirectModalOpen(true)}
                className="flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-bold transition-all shadow-xs shrink-0 cursor-pointer bg-primary text-white hover:bg-primary/90 h-[32px]"
                title="Giao việc"
              >
                <span className="material-symbols-outlined text-[16px]">add</span>
                <span className="hidden sm:inline">Giao việc</span>
              </button>
            </div>
          </div>

          {/* MOBILE DIRECT TASK SUB-TOOLBAR FILTERS */}
          <div className="md:hidden bg-white border-b border-slate-200 p-2 flex items-center gap-2 shrink-0">
            <div className="relative flex-1 min-w-0">
              <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 text-xs">
                search
              </span>
              <input
                type="text"
                value={directSearch}
                onChange={(e) => setDirectSearch(e.target.value)}
                placeholder="Tìm việc phát sinh..."
                className="w-full bg-slate-50 border border-slate-200 rounded-lg pl-8 pr-2 h-8 text-[11px] font-medium focus:outline-none focus:border-primary focus:bg-white transition-all"
              />
            </div>

            {/* Filter Trigger Button */}
            <button
              type="button"
              onClick={() => setIsTaskFilterSheetOpen(true)}
              className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white text-slate-800 text-xs font-semibold flex items-center gap-1 shrink-0 cursor-pointer active:scale-95 transition-all shadow-2xs"
            >
              <span className="material-symbols-outlined text-sm">tune</span>
              <span>Lọc</span>
              {(filterEmployeeId !== 'all' || directFilterStatus !== 'all') && (
                <span className="w-1.5 h-1.5 rounded-full bg-primary shrink-0" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setIsDirectModalOpen(true)}
              className="h-8 px-2.5 rounded-lg bg-[#002060] text-white text-[11px] font-bold shadow-2xs flex items-center gap-1 shrink-0 active:scale-95 transition-all cursor-pointer"
            >
              <span className="material-symbols-outlined text-sm">add</span>
              <span>Giao việc</span>
            </button>
          </div>

          {/* MOBILE DIRECT TASK CARDS LIST VIEW (100% Width) */}
          <div className="md:hidden flex-1 overflow-y-auto bg-slate-50 p-2 space-y-2.5 custom-scrollbar pb-16">
            {directDisplayedTasks.length === 0 ? (
              <div className="py-12 text-center text-slate-400 text-xs italic bg-white rounded-xl border border-slate-200">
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
                    className="bg-white border border-slate-200 rounded-xl p-3 shadow-2xs space-y-2 active:scale-98 transition-all cursor-pointer relative"
                  >
                    {/* Row 1: Name + Status Badge */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <h4 className="text-xs font-bold text-slate-900 leading-snug line-clamp-2">{t.name}</h4>
                        <span className="text-[10.5px] text-slate-500 font-medium block truncate mt-0.5">
                          📁 Dự án: <b>{proj?.name || t.projectName || t.projectCode || 'Chưa gán dự án'}</b>
                        </span>
                      </div>

                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold border shrink-0 ${
                        isDone
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : t.status === 'Đang làm'
                            ? 'bg-blue-50 text-blue-700 border-blue-200'
                            : 'bg-amber-50 text-amber-700 border-amber-200'
                      }`}>
                        {t.status || 'Chờ nhận việc'}
                      </span>
                    </div>

                    {/* Row 2: Assignee + Due Date */}
                    <div className="flex items-center justify-between text-[11px] text-slate-600 bg-slate-50 p-2 rounded-lg border border-slate-100 font-mono">
                      <span>👤 Người nhận: <b>{t.assignedEngineerName?.split('|')[0] || 'Chưa giao'}</b></span>
                      <span>📅 Hạn: <b>{t.dueDate ? formatDateVN(t.dueDate) : '—'}</b></span>
                    </div>

                    {/* Row 3: Action Buttons */}
                    <div className="flex items-center justify-between pt-0.5 text-[10.5px]">
                      <span className="text-slate-400">Ưu tiên: <b>{t.priority === 'High' ? 'Cao' : 'Chuẩn'}</b></span>
                      <span className="font-bold text-primary">Bấm để trao đổi →</span>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* DESKTOP DIRECT TASK TABLE */}
          <div className="hidden md:flex flex-1 overflow-auto custom-scrollbar bg-white" onScroll={handleDirectTableScroll}>
            <table className="w-full text-left border-collapse text-xs min-w-[950px]">
              <thead className="bg-slate-50 text-slate-500 font-bold text-[11px] uppercase sticky top-0 z-10 shadow-[0_1px_0_0_#e2e8f0]">
                <tr>
                  <th className="py-2.5 px-3 w-36 border-r border-slate-200">Dự án</th>
                  <th className="py-2.5 px-4 border-r border-slate-200">Nội dung công việc</th>
                  <th className="py-2.5 px-3 w-36 border-r border-slate-200">Người nhận việc</th>
                  <th className="py-2.5 px-3 w-36 border-r border-slate-200">Người theo dõi</th>
                  <th className="py-2.5 px-3 w-36 text-center border-r border-slate-200">Thời gian</th>
                  <th className="py-2.5 px-3 w-20 text-center border-r border-slate-200">Ưu tiên</th>
                  <th className="py-2.5 px-3 w-28 text-center border-r border-slate-200">Trạng thái</th>
                  <th className="py-2.5 px-3 w-24 text-center">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 font-medium">
                {directDisplayedTasks.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-slate-400 italic">
                      Không có công việc phát sinh nào phù hợp.
                    </td>
                  </tr>
                ) : (
                  paginatedDirectTasks.map((t) => {
                    const todayStr = new Date().toISOString().split('T')[0];
                    const isOverdue = t.dueDate && String(t.dueDate).split('T')[0] < todayStr && !isTaskActuallyDone(t);

                    return (
                      <tr key={t.id} className="hover:bg-blue-50/40 transition-colors">
                        <td className="py-2.5 px-3 border-r border-slate-200">
                          {t.projectCode ? (
                            <span 
                              onClick={() => navigate(`/projects/${encodeURIComponent(t.projectCode)}/tasks?taskId=${encodeURIComponent(t.id)}&highlight=${encodeURIComponent(t.name)}`)}
                              className="px-2 py-0.5 rounded bg-blue-50 text-blue-800 hover:bg-blue-100 hover:underline font-bold text-[10px] border border-blue-200 cursor-pointer inline-flex items-center gap-1 transition-colors"
                              title="Bấm để xem trong bảng Tiến độ công việc dự án"
                            >
                              <span>{projects.find(p => p.code === t.projectCode)?.name || t.projectName || t.projectCode}</span>
                              <span className="material-symbols-outlined text-[11px]">open_in_new</span>
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-bold text-[10px] border border-slate-200">
                              Chưa gán dự án
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-4 border-r border-slate-200">
                          <div 
                            onClick={() => {
                              if (t.projectCode) {
                                navigate(`/projects/${encodeURIComponent(t.projectCode)}/tasks?taskId=${encodeURIComponent(t.id)}&highlight=${encodeURIComponent(t.name)}`);
                              }
                            }}
                            className={`font-bold text-slate-900 text-xs ${t.projectCode ? 'hover:text-primary hover:underline cursor-pointer transition-colors' : ''}`}
                            title={t.projectCode ? 'Bấm để mở công việc trong bảng Tiến độ dự án' : undefined}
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
                              <div className="text-[11px] text-slate-500 line-clamp-2 mt-0.5 flex items-center gap-1">
                                <span className="material-symbols-outlined text-[13px] text-slate-400 shrink-0">
                                  {hasFile ? 'attach_file' : 'notes'}
                                </span>
                                <span className="truncate">
                                  {displayNote || (latestDisc?.fileName ? `Tệp đính kèm: ${latestDisc.fileName}` : 'Có ghi chú đính kèm')}
                                </span>
                              </div>
                            );
                          })()}
                        </td>
                        <td className="py-2.5 px-3 border-r border-slate-200">
                          <div className="font-bold text-slate-800 flex items-center gap-1.5">
                            <span className="w-5 h-5 rounded-full bg-blue-100 text-primary flex items-center justify-center text-[10px] font-black shrink-0">
                              {t.assignedEngineerName?.[0] || 'N'}
                            </span>
                            <span className="truncate">{t.assignedEngineerName?.split('|')[0] || 'Chưa giao'}</span>
                          </div>
                        </td>
                        <td className="py-2.5 px-3 border-r border-slate-200">
                          {(() => {
                            const followers = getTaskFollowerNames(t, engineers);
                            return followers.length > 0 ? (
                              <div className="flex flex-wrap gap-1" title={followers.join(', ')}>
                                {followers.map((fn: string, fIdx: number) => (
                                  <span
                                    key={fIdx}
                                    className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-slate-100 text-slate-700 rounded text-[10px] font-semibold border border-slate-200"
                                  >
                                    <span className="material-symbols-outlined text-[11px] text-blue-600">visibility</span>
                                    <span>{fn}</span>
                                  </span>
                                ))}
                              </div>
                            ) : (
                              <span className="text-slate-400 italic font-normal text-[11px]">—</span>
                            );
                          })()}
                        </td>
                        <td className="py-2 px-3 text-center border-r border-slate-200">
                          {(() => {
                            const bounds = getTaskTimeBounds(t);
                            const isDone = isTaskActuallyDone(t);
                            const formatDateStr = (d?: string) => {
                              if (!d) return '-';
                              const parts = d.split('-');
                              return parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : d;
                            };
                            return (
                              <div className="flex flex-col items-center gap-0.5 text-[10.5px]">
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
                                  <span className="text-slate-400 text-[10px]">Hạn: Chưa đặt</span>
                                )}
                              </div>
                            );
                          })()}
                        </td>
                        <td className="py-2.5 px-3 text-center border-r border-slate-200">
                          <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-700 border border-slate-200">
                            {t.priority === 'High' ? 'Cao' : t.priority === 'Low' ? 'Thấp' : 'Chuẩn'}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-center border-r border-slate-200">
                          <span className="px-2.5 py-1 rounded-md text-[10px] font-semibold inline-block bg-slate-100 text-slate-700 border border-slate-200">
                            {t.status || 'Chờ nhận việc'}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-center">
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
                            {canDeleteTask(user, t) && (
                              <button
                                type="button"
                                onClick={() => handleDeleteDirectTask(t.id, t.name)}
                                className="p-1 hover:bg-red-50 text-slate-400 hover:text-red-600 rounded transition-colors"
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
        <div className="flex-1 overflow-hidden flex flex-col bg-white">
          
          {/* Thanh Filter Nhân sự & Thời gian (Desktop Only) */}
          <div className="hidden md:flex border-b border-slate-200/80 bg-slate-50/70 px-3 sm:px-4 py-1.5 flex-wrap items-center justify-between gap-2 shrink-0">
            <EmployeePeriodToolbar
              engineers={engineers}
              selectedEmployeeId={filterEmployeeId}
              onEmployeeChange={setFilterEmployeeId}
              periodType={filterPeriodType}
              onPeriodChange={setFilterPeriodType}
              customStartDate={filterCustomStart}
              customEndDate={filterCustomEnd}
              onCustomRangeChange={(start, end) => {
                setFilterCustomStart(start);
                setFilterCustomEnd(end);
              }}
            />
          </div>

          {/* Thanh Filter & Search & Action đồng bộ (Desktop Only) */}
          <div className="hidden md:flex border-b border-slate-200 bg-white px-3 sm:px-4 py-2 flex-col sm:flex-row justify-between items-start sm:items-center gap-2 shrink-0">
            {/* Filter Status Chips */}
            <div className="flex items-center gap-1 overflow-x-auto custom-scrollbar w-full sm:w-auto pb-1 sm:pb-0">
              <button
                type="button"
                onClick={() => setProjectFilterStatus('all')}
                className={`px-2.5 py-1 rounded text-[11px] font-bold transition-colors whitespace-nowrap cursor-pointer ${
                  projectFilterStatus === 'all' ? 'bg-slate-900 text-white shadow-xs' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                Tất cả ({projectKpiStats.total})
              </button>
              <button
                type="button"
                onClick={() => setProjectFilterStatus('unassigned')}
                className={`px-2.5 py-1 rounded text-[11px] font-bold transition-colors whitespace-nowrap cursor-pointer ${
                  projectFilterStatus === 'unassigned' ? 'bg-slate-900 text-white shadow-xs' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                Cần phân công ({projectKpiStats.unassigned})
              </button>
              <button
                type="button"
                onClick={() => setProjectFilterStatus('pending')}
                className={`px-2.5 py-1 rounded text-[11px] font-bold transition-colors whitespace-nowrap cursor-pointer ${
                  projectFilterStatus === 'pending' ? 'bg-slate-900 text-white shadow-xs' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                Chờ nhận ({projectKpiStats.pending})
              </button>
              <button
                type="button"
                onClick={() => setProjectFilterStatus('in_progress')}
                className={`px-2.5 py-1 rounded text-[11px] font-bold transition-colors whitespace-nowrap cursor-pointer ${
                  projectFilterStatus === 'in_progress' ? 'bg-slate-900 text-white shadow-xs' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                Đang làm ({projectKpiStats.inProgress})
              </button>
              <button
                type="button"
                onClick={() => setProjectFilterStatus('review')}
                className={`px-2.5 py-1 rounded text-[11px] font-bold transition-colors whitespace-nowrap cursor-pointer ${
                  projectFilterStatus === 'review' ? 'bg-slate-900 text-white shadow-xs' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                Chờ nghiệm thu ({projectKpiStats.review})
              </button>
              <button
                type="button"
                onClick={() => setProjectFilterStatus('completed')}
                className={`px-2.5 py-1 rounded text-[11px] font-bold transition-colors whitespace-nowrap cursor-pointer ${
                  projectFilterStatus === 'completed' ? 'bg-slate-900 text-white shadow-xs' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                Hoàn thành ({projectKpiStats.completed})
              </button>
              {projectKpiStats.overdue > 0 && (
                <button
                  type="button"
                  onClick={() => setProjectFilterStatus('overdue')}
                  className={`px-2.5 py-1 rounded text-[11px] font-bold transition-colors whitespace-nowrap cursor-pointer ${
                    projectFilterStatus === 'overdue' ? 'bg-slate-900 text-white shadow-xs' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  Trễ hạn ({projectKpiStats.overdue})
                </button>
              )}
            </div>

            {/* Desktop Actions */}
            <div className="flex items-center gap-2 w-full sm:w-auto shrink-0 flex-wrap sm:flex-nowrap">
              {projectFilterStatus === 'unassigned' && (
                <button
                  disabled={selectedTaskIds.length === 0}
                  onClick={() => setIsModalOpen(true)}
                  className={`flex items-center gap-1.5 px-3 py-1 rounded text-xs font-bold shadow-xs transition-all whitespace-nowrap shrink-0 ${
                    selectedTaskIds.length > 0 ? 'bg-primary text-white hover:bg-primary/90 cursor-pointer' : 'bg-slate-200 text-slate-400 cursor-not-allowed'
                  }`}
                >
                  <span className="material-symbols-outlined text-[15px]">send</span>
                  Giao {selectedTaskIds.length > 0 ? selectedTaskIds.length : ''} việc
                </button>
              )}

              <CustomSelect
                value={filterProjectCode}
                onChange={(e) => setFilterProjectCode(e.target.value)}
                searchable={true}
                className="w-full sm:w-[190px] md:w-[210px] h-[32px] text-xs font-semibold bg-white shrink-0"
              >
                <option value="all">-- Tất cả Dự án --</option>
                {projects.map(p => {
                  const prio = p.priority === 'urgent' ? '[Cấp 1] ' : (p.priority === 'high' ? '[Cấp 2] ' : '');
                  return <option key={p.id} value={p.code}>{prio}{p.name}</option>;
                })}
              </CustomSelect>

              <div className="relative w-full sm:w-60 md:w-72 lg:w-80 shrink-0">
                <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 text-[15px]">search</span>
                <input
                  type="text"
                  value={projectSearch}
                  onChange={(e) => setProjectSearch(e.target.value)}
                  placeholder="Tìm việc dự án..."
                  className="w-full pl-8 pr-7 py-1 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary bg-white h-[32px] font-medium"
                />
                {projectSearch && (
                  <button
                    type="button"
                    onClick={() => setProjectSearch('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[14px]">close</span>
                  </button>
                )}
              </div>
            </div>
          </div>

            {/* MOBILE SUB-TOOLBAR FILTERS (Single Row Only) */}
            <div className="md:hidden bg-white border-b border-slate-200 p-2 flex items-center gap-2 shrink-0">
              <div className="relative flex-1 min-w-0">
                <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 text-xs">
                  search
                </span>
                <input
                  type="text"
                  value={projectSearch}
                  onChange={(e) => setProjectSearch(e.target.value)}
                  placeholder="Tìm việc dự án..."
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg pl-8 pr-2 h-8 text-[11px] font-medium focus:outline-none focus:border-primary focus:bg-white transition-all"
                />
              </div>

              {/* Filter Trigger Button */}
              <button
                type="button"
                onClick={() => setIsTaskFilterSheetOpen(true)}
                className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white text-slate-800 text-xs font-semibold flex items-center gap-1 shrink-0 cursor-pointer active:scale-95 transition-all shadow-2xs"
              >
                <span className="material-symbols-outlined text-sm">tune</span>
                <span>Lọc</span>
                {(filterProjectCode !== 'all' || filterEmployeeId !== 'all' || projectFilterStatus !== 'all') && (
                  <span className="w-1.5 h-1.5 rounded-full bg-primary shrink-0" />
                )}
              </button>

              {projectFilterStatus === 'unassigned' && (
                <button
                  disabled={selectedTaskIds.length === 0}
                  onClick={() => setIsModalOpen(true)}
                  className={`h-8 px-2.5 rounded-lg text-[11px] font-bold shadow-2xs flex items-center gap-1 shrink-0 transition-all ${
                    selectedTaskIds.length > 0 ? 'bg-[#002060] text-white cursor-pointer active:scale-95' : 'bg-slate-200 text-slate-400 cursor-not-allowed'
                  }`}
                >
                  <span className="material-symbols-outlined text-sm">send</span>
                  <span>Giao {selectedTaskIds.length > 0 ? selectedTaskIds.length : ''} việc</span>
                </button>
              )}
            </div>

            {/* DESKTOP TOOLBAR */}
            <div className="hidden md:flex items-center gap-2 w-full sm:w-auto shrink-0 flex-wrap sm:flex-nowrap">
              {projectFilterStatus === 'unassigned' && (
                <button 
                  disabled={selectedTaskIds.length === 0}
                  onClick={() => setIsModalOpen(true)}
                  className={`flex items-center gap-1.5 px-3 py-1 rounded text-xs font-bold shadow-xs transition-all whitespace-nowrap shrink-0 ${
                    selectedTaskIds.length > 0 ? 'bg-primary text-white hover:bg-primary/90 cursor-pointer' : 'bg-slate-200 text-slate-400 cursor-not-allowed'
                  }`}
                >
                  <span className="material-symbols-outlined text-[15px]">send</span>
                  Giao {selectedTaskIds.length > 0 ? selectedTaskIds.length : ''} việc
                </button>
              )}

              <CustomSelect 
                value={filterProjectCode} 
                onChange={(e) => setFilterProjectCode(e.target.value)}
                searchable={true}
                className="w-full sm:w-[190px] md:w-[210px] h-[32px] text-xs font-semibold bg-white shrink-0"
              >
                <option value="all">-- Tất cả Dự án --</option>
                {projects.map(p => {
                  const prio = p.priority === 'urgent' ? '[Cấp 1] ' : (p.priority === 'high' ? '[Cấp 2] ' : '');
                  return <option key={p.id} value={p.code}>{prio}{p.name}</option>;
                })}
              </CustomSelect>

              <div className="relative w-full sm:w-60 md:w-72 lg:w-80 shrink-0">
                <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 text-[15px]">search</span>
                <input
                  type="text"
                  value={projectSearch}
                  onChange={(e) => setProjectSearch(e.target.value)}
                  placeholder="Tìm việc dự án..."
                  className="w-full pl-8 pr-7 py-1 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary bg-white h-[32px] font-medium"
                />
                {projectSearch && (
                  <button
                    type="button"
                    onClick={() => setProjectSearch('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[14px]">close</span>
                  </button>
                )}
              </div>
            </div>

          {/* MOBILE TASK LIST CARDS (100% Width - Master Spec Redesign) */}
          <div className="md:hidden flex-1 overflow-y-auto bg-slate-50 p-2 space-y-2.5 custom-scrollbar pb-16">
            {projectDisplayedTasks.length === 0 ? (
              <div className="py-12 text-center text-slate-400 text-xs italic bg-white rounded-xl border border-slate-200">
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
                    className="bg-white border border-slate-200 rounded-xl p-3 shadow-2xs space-y-2 active:scale-98 transition-all cursor-pointer relative"
                  >
                    {/* Row 1: Checkbox + Name + Status Badge */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2 min-w-0 flex-1">
                        {projectFilterStatus === 'unassigned' && (
                          <input
                            type="checkbox"
                            className="w-4 h-4 accent-primary cursor-pointer mt-0.5 shrink-0"
                            checked={isChecked}
                            onChange={(e) => {
                              e.stopPropagation();
                              handleToggleTask(t.id);
                            }}
                          />
                        )}
                        <div className="min-w-0">
                          <h4 className="text-xs font-bold text-slate-900 leading-snug line-clamp-2">{t.name}</h4>
                          {t.sectionName && (
                            <span className="text-[10.5px] text-slate-500 font-medium block truncate">
                              ↳ {t.sectionName}
                            </span>
                          )}
                        </div>
                      </div>

                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold border shrink-0 ${
                        isDone
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : t.status === 'Đang làm'
                            ? 'bg-blue-50 text-blue-700 border-blue-200'
                            : 'bg-amber-50 text-amber-700 border-amber-200'
                      }`}>
                        {t.status || 'Chờ làm'}
                      </span>
                    </div>

                    {/* Row 2: Project + Assignee */}
                    <div className="flex items-center justify-between text-[11px] text-slate-600 bg-slate-50 p-2 rounded-lg border border-slate-100 font-mono">
                      <span>📁 Dự án: <b>{p?.name || t.projectCode || 'VP'}</b></span>
                      <span>👤 {(t as any).assigneeName || (t as any).assignedTo || 'Chưa giao'}</span>
                    </div>

                    {/* Row 3: Due Date */}
                    <div className="flex items-center justify-between text-[10.5px] text-slate-500 pt-0.5">
                      <span className="font-mono">📅 Hạn: <b>{t.dueDate ? formatDateVN(t.dueDate) : '—'}</b></span>
                      <span className="font-bold text-primary">Xem chi tiết →</span>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* DESKTOP TABLE VIEW */}
          <div className="hidden md:flex flex-1 overflow-auto custom-scrollbar bg-white" onScroll={handleProjectTableScroll}>
            <table className="w-full text-left border-collapse text-xs min-w-[900px]">
              <thead className="bg-slate-50 text-slate-500 font-bold text-[11px] uppercase sticky top-0 z-10 shadow-[0_1px_0_0_#e2e8f0]">
                <tr>
                  {projectFilterStatus === 'unassigned' && (
                    <th className="py-2.5 px-3 w-10 text-center border-r border-slate-200"></th>
                  )}
                  <th className="py-2.5 px-4 border-r border-slate-200">Nội dung công việc</th>
                  <th className="py-2.5 px-3 w-36 border-r border-slate-200">Người phụ trách</th>
                  <th className="py-2.5 px-3 w-36 border-r border-slate-200">Người theo dõi</th>
                  <th className="py-2.5 px-3 w-28 text-center border-r border-slate-200">Thời hạn / Hạn</th>
                  <th className="py-2.5 px-3 w-28 text-center border-r border-slate-200">Ngày nhận việc</th>
                  <th className="py-2.5 px-3 w-28 text-center border-r border-slate-200">Hoàn thành</th>
                  <th className="py-2.5 px-3 w-24 text-center border-r border-slate-200">Khối lượng</th>
                  <th className="py-2.5 px-3 w-28 text-center border-r border-slate-200">Trạng thái</th>
                  <th className="py-2.5 px-4 w-36 border-r border-slate-200 text-center">Người cập nhật</th>
                  <th className="py-2.5 px-3 w-24 text-center">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 font-medium">
                {projectDisplayedTasks.length === 0 ? (
                  <tr>
                    <td colSpan={projectFilterStatus === 'unassigned' ? 11 : 10} className="py-8 text-center text-slate-400 italic">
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
                                    return <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-red-100 text-red-700 border border-red-300">{prioInfo.shortLabel}</span>;
                                  }
                                  if (prioInfo.value === 'high') {
                                    return <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-300">{prioInfo.shortLabel}</span>;
                                  }
                                  return null;
                                })()}
                              </button>

                              <div className="flex items-center gap-2 shrink-0">
                                <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 text-[10.5px] font-bold border border-blue-200">
                                  {group.tasks.length} công việc
                                </span>
                                {completedCount > 0 && (
                                  <span className="hidden sm:inline-flex px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 text-[10px] font-bold border border-emerald-200">
                                    {completedCount} hoàn thành
                                  </span>
                                )}
                                {inProgressCount > 0 && (
                                  <span className="hidden sm:inline-flex px-2 py-0.5 rounded bg-amber-50 text-amber-700 text-[10px] font-bold border border-amber-200">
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

                          sortedTasks.forEach((t) => {
                            const title = (t.sectionName && t.sectionName !== t.name) ? t.sectionName : 'Công việc chung';
                            const key = `${group.project.code}::${title}`;
                            if (!bucketMap.has(key)) {
                              const arr: typeof sortedTasks = [];
                              bucketMap.set(key, arr);
                              sectionBuckets.push({ sectionKey: key, sectionTitle: title, items: arr });
                            }
                            bucketMap.get(key)!.push(t);
                          });

                          return sectionBuckets.map((bucket) => {
                            const isSecCollapsed = Boolean(collapsedSections[bucket.sectionKey]);
                            return (
                              <React.Fragment key={bucket.sectionKey}>
                                <tr
                                  className="bg-[#eef4fc] hover:bg-blue-100/70 border-y border-blue-200/70 cursor-pointer transition-colors"
                                  onClick={() => setCollapsedSections((prev) => ({ ...prev, [bucket.sectionKey]: !prev[bucket.sectionKey] }))}
                                >
                                  <td colSpan={projectFilterStatus === 'unassigned' ? 10 : 9} className="py-2 px-4">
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
                                      <span className="text-[10.5px] font-bold text-blue-700 bg-white/80 border border-blue-200 px-2 py-0.5 rounded-full shrink-0">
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
                                  : isChecked && projectFilterStatus === 'unassigned' 
                                    ? 'bg-blue-50/70' 
                                    : 'hover:bg-blue-50/40'
                              }`}
                              onClick={() => handleRowClick(t, p?.code || t.projectCode)}
                              title="Nhấn vào dòng này để xem chi tiết công việc trong dự án"
                            >
                              {projectFilterStatus === 'unassigned' && (
                                <td className="py-2.5 px-3 text-center border-r border-slate-200 w-10" onClick={e => e.stopPropagation()}>
                                  <input 
                                    type="checkbox" 
                                    className="w-4 h-4 accent-primary cursor-pointer"
                                    checked={isChecked}
                                    title="Chọn để giao việc"
                                    onChange={() => handleToggleTask(t.id)}
                                  />
                                </td>
                              )}
                              <td className="py-2.5 px-4 border-r border-slate-200">
                                <div className="flex items-start justify-between gap-2">
                                  <div className="flex items-start gap-2 min-w-0">
                                    {t.stt && (
                                      <span className="font-mono font-bold text-primary bg-blue-50 border border-blue-100 px-1.5 py-0.5 rounded text-[11px] shrink-0 mt-0.5">
                                        {t.stt}
                                      </span>
                                    )}
                                    <div className="min-w-0">
                                      <div className="flex items-center gap-1.5 flex-wrap">
                                        <span className="font-bold text-slate-900 group-hover:text-primary transition-colors text-xs leading-snug">{t.name}</span>
                                        {!isTaskReadyForAssignment(t, materialPlans).ready && (
                                          <span className="text-[9.5px] font-bold text-amber-700 bg-amber-50 border border-amber-200 px-1 py-0.2 rounded shrink-0 whitespace-nowrap" title={isTaskReadyForAssignment(t, materialPlans).reason}>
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
                                      className="mt-1.5 p-1.5 bg-amber-50 hover:bg-amber-100/80 border border-amber-300 rounded text-[11px] text-amber-950 font-medium flex items-center gap-1.5 cursor-pointer shadow-2xs transition-colors"
                                      title="Nhấn để xem chi tiết thắc mắc và phản hồi"
                                    >
                                      <span className="material-symbols-outlined text-[14px] text-amber-600 shrink-0">help_center</span>
                                      <span className="truncate">
                                        <strong>Thắc mắc:</strong> {latestDisc?.content || (latestDisc?.fileType === 'image' ? 'Đã gửi hình ảnh đính kèm' : (latestDisc?.fileName ? `Tệp: ${latestDisc.fileName}` : '')) || t.issue || 'Cần làm rõ yêu cầu công việc'}
                                      </span>
                                      <span className="text-[10px] text-amber-700 font-bold underline shrink-0 ml-auto">Xem</span>
                                    </div>
                                  );
                                })()}
                              </td>
                              <td className="py-2.5 px-3 border-r border-slate-200">
                                {t.assignedEngineerName ? (
                                  <div className="font-bold text-slate-800 flex items-center gap-1.5">
                                    <span className="w-5 h-5 rounded-full bg-blue-100 text-primary flex items-center justify-center text-[10px] font-black shrink-0">
                                      {t.assignedEngineerName[0]}
                                    </span>
                                    <span className="truncate">{t.assignedEngineerName.split('|')[0]}</span>
                                  </div>
                                ) : (
                                  <span className="text-slate-400 font-normal italic">Chưa phân công</span>
                                )}
                              </td>
                              <td className="py-2.5 px-3 border-r border-slate-200">
                                {(() => {
                                  const followers = getTaskFollowerNames(t, engineers);
                                  return followers.length > 0 ? (
                                    <div className="flex flex-wrap gap-1" title={followers.join(', ')}>
                                      {followers.map((fn: string, fIdx: number) => (
                                        <span
                                          key={fIdx}
                                          className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-slate-100 text-slate-700 rounded text-[10px] font-semibold border border-slate-200"
                                        >
                                          <span className="material-symbols-outlined text-[11px] text-blue-600">visibility</span>
                                          <span>{fn}</span>
                                        </span>
                                      ))}
                                    </div>
                                  ) : (
                                    <span className="text-slate-400 italic font-normal text-[11px]">—</span>
                                  );
                                })()}
                              </td>
                              <td className="py-2.5 px-3 text-center border-r border-slate-200">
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
                                    return <span className="text-slate-400 font-normal">—</span>;
                                  }
                                  return (
                                    <span
                                      className={`font-mono text-xs ${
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
                              <td className="py-2.5 px-3 text-center border-r border-slate-200 font-mono text-xs">
                                {(() => {
                                  const bounds = getTaskTimeBounds(t);
                                  const isWorking = t.status === 'Đang làm' || t.constrStatus === 'Đang thi công' || t.status === 'Chờ nghiệm thu' || isTaskActuallyDone(t);
                                  const startDateStr = t.startDate || bounds.acceptedDate || (isWorking && (t.assignedEngineerId || t.assignedEngineerName) ? String(t.updatedAt || t.createdAt || '').slice(0, 10) : undefined);
                                  if (!startDateStr) return <span className="text-slate-400 font-normal">—</span>;
                                  const parts = String(startDateStr).slice(0, 10).split('-');
                                  const formatted = parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : startDateStr;
                                  return (
                                    <span className="font-semibold text-slate-700" title={`Ngày bắt đầu nhận việc: ${formatted}`}>
                                      {formatted}
                                    </span>
                                  );
                                })()}
                              </td>
                              <td className="py-2.5 px-3 text-center border-r border-slate-200 font-mono text-xs">
                                {(() => {
                                  const isDone = isTaskActuallyDone(t);
                                  const bounds = getTaskTimeBounds(t);
                                  const finishDateStr = t.completedAt || (isDone ? (bounds.completedDate || bounds.updatedDate) : null);
                                  if (!finishDateStr) return <span className="text-slate-400 font-normal">—</span>;
                                  const parts = String(finishDateStr).slice(0, 10).split('-');
                                  const formatted = parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : finishDateStr;
                                  return (
                                    <span className="font-semibold text-emerald-700" title={`Thời gian hoàn thành: ${formatted}`}>
                                      {formatted}
                                    </span>
                                  );
                                })()}
                              </td>
                              <td className="py-2.5 px-3 text-center border-r border-slate-200 text-slate-700 font-bold">
                                {t.volume || '-'} {t.unit || ''}
                              </td>
                              <td className="py-2.5 px-3 text-center border-r border-slate-200">
                                <span className="px-2.5 py-1 rounded-md text-[10px] font-semibold inline-block bg-slate-100 text-slate-700 border border-slate-200">
                                  {t.status || 'Chưa làm'}
                                </span>
                              </td>
                              <td className="py-2.5 px-4 border-r border-slate-200 text-center">
                                <AuditInfoCell 
                                  updatedBy={t.updatedBy} 
                                  updatedAt={t.updatedAt} 
                                  projectCode={t.projectCode}
                                  itemTitle={t.name}
                                  taskDiscussions={parseTaskDiscussions(t.notes, t.issue)}
                                />
                              </td>
                              <td className="py-2.5 px-3 text-center" onClick={e => e.stopPropagation()}>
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
      {isDirectModalOpen && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-3 sm:p-4 backdrop-blur-xs overflow-y-auto">
          <div className="bg-white rounded-xl shadow-2xl w-full max-w-2xl flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150 my-auto">
            {/* Modal Header */}
            <div className="px-5 py-4 border-b border-slate-100 flex justify-between items-center bg-slate-50">
              <h2 className="text-base sm:text-lg font-bold text-slate-800 flex items-center gap-2">
                <span className="material-symbols-outlined text-primary text-[22px]">add_task</span>
                Giao việc phát sinh
              </h2>
              <button 
                type="button"
                onClick={() => setIsDirectModalOpen(false)} 
                className="text-slate-400 hover:text-slate-600 transition-colors cursor-pointer"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>

            {/* Modal Body / Form */}
            <form onSubmit={handleCreateDirectTask} className="flex flex-col">
              <div className="p-5 sm:p-6 flex flex-col gap-4 max-h-[75vh] overflow-y-auto custom-scrollbar">
                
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
                      <span className="text-xs font-normal text-slate-400">(Tùy chọn)</span>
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
                    <div className="flex items-center justify-between bg-blue-50 px-3 py-1.5 rounded-lg text-xs text-blue-900 border border-blue-200">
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
                      <div className="absolute right-0 top-1 z-50 bg-white rounded-xl shadow-2xl border border-slate-200 p-1.5 flex flex-col gap-1 min-w-[170px] animate-in fade-in zoom-in-95 duration-150">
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

              </div>

              {/* Modal Footer */}
              <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-100 flex justify-end gap-3">
                <button 
                  type="button"
                  onClick={() => setIsDirectModalOpen(false)} 
                  className="px-4 py-2 rounded-lg text-xs sm:text-sm font-bold text-slate-600 hover:bg-slate-200 transition-colors bg-white border border-slate-300 cursor-pointer"
                >
                  Hủy
                </button>
                <button 
                  type="submit"
                  disabled={savingDirectTask || isDirectUploading}
                  className="px-5 py-2 bg-primary hover:bg-primary/90 active:scale-95 text-white font-bold text-xs sm:text-sm rounded-lg shadow-xs transition-all flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[16px]">send</span>
                  <span>{savingDirectTask ? 'Đang gửi...' : 'Giao việc'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {isModalOpen && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white rounded-xl shadow-2xl w-full max-w-md flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            <div className="px-6 py-4 border-b border-slate-100 flex justify-between items-center bg-slate-50">
              <h2 className="text-lg font-bold text-slate-800 flex items-center gap-2">
                <span className="material-symbols-outlined text-primary">assignment_add</span>
                Giao việc cho nhân viên
              </h2>
              <button onClick={() => setIsModalOpen(false)} className="text-slate-400 hover:text-slate-600 transition-colors cursor-pointer">
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>
            
            <div className="px-6 py-6 flex flex-col gap-4">
              <div className="bg-blue-50 text-blue-800 p-3 rounded-lg text-sm font-medium border border-blue-100 flex items-center gap-2">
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
                      <span className="material-symbols-outlined absolute left-1.5 top-1/2 -translate-y-1/2 text-slate-400 text-xs pointer-events-none">search</span>
                      {assigneeSearchQuery && (
                        <button
                          type="button"
                          onClick={() => setAssigneeSearchQuery('')}
                          className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 text-xs"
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
                  <span className="text-xs font-normal text-slate-400">(Tùy chọn)</span>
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
                  <span className="text-xs font-normal text-slate-400">(Tùy chọn)</span>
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
                      className="absolute right-8 text-slate-400 hover:text-slate-600 cursor-pointer p-1"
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
                  <div className="flex items-center justify-between bg-blue-50 px-2.5 py-1.5 rounded-lg text-[11px] text-blue-900 border border-blue-100">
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
                    <div className="absolute right-0 top-7 z-50 bg-white rounded-xl shadow-2xl border border-slate-200 p-1.5 flex flex-col gap-1 min-w-[170px] animate-in fade-in zoom-in-95 duration-150">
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

            <div className="px-6 py-4 bg-slate-50 border-t border-slate-100 flex justify-end gap-3">
              <button onClick={() => setIsModalOpen(false)} className="px-4 py-2 rounded-lg text-sm font-bold text-slate-600 hover:bg-slate-200 transition-colors bg-white border border-slate-300 cursor-pointer">
                Hủy
              </button>
              <button onClick={handleAssign} className="px-6 py-2 rounded-lg text-sm font-bold text-white bg-primary hover:bg-primary/90 shadow-md transition-all flex items-center gap-2 cursor-pointer">
                <span className="material-symbols-outlined text-base">check_circle</span>
                Xác nhận giao việc
              </button>
            </div>
          </div>
        </div>
      )}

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
            className="absolute inset-0 bg-slate-900/40 backdrop-blur-xs"
            onClick={() => setIsTaskFilterSheetOpen(false)}
          />
          <div className="relative bg-white rounded-t-2xl p-4 space-y-4 shadow-2xl z-10 border-t border-slate-200 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <div className="flex items-center gap-1.5 font-bold text-sm text-slate-900">
                <span className="material-symbols-outlined text-primary text-base">tune</span>
                <span>Bộ lọc danh sách công việc</span>
              </div>
              <button
                type="button"
                onClick={() => setIsTaskFilterSheetOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-600"
              >
                <span className="material-symbols-outlined text-lg">close</span>
              </button>
            </div>

            {/* Filter 1: Trạng thái công việc */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-500 uppercase tracking-wider block">Trạng thái công việc</label>
              <div className="grid grid-cols-2 gap-1.5">
                {[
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
                ))}
              </div>
            </div>

            {/* Filter 2: Chọn Dự án */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-500 uppercase tracking-wider block">Dự án</label>
              <CustomSelect
                value={filterProjectCode}
                onChange={(e) => setFilterProjectCode(e.target.value)}
                searchable={true}
                className="w-full h-9 text-xs font-bold bg-slate-50 border-slate-200 rounded-xl cursor-pointer"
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
                value={filterEmployeeId}
                onChange={(e) => setFilterEmployeeId(e.target.value)}
                searchable={true}
                className="w-full h-9 text-xs font-bold bg-slate-50 border-slate-200 rounded-xl cursor-pointer"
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
                className="flex-1 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-slate-600 font-bold text-xs cursor-pointer"
              >
                Xóa bộ lọc
              </button>
              <button
                type="button"
                onClick={() => setIsTaskFilterSheetOpen(false)}
                className="flex-1 py-2.5 rounded-xl bg-[#002060] text-white font-bold text-xs shadow-2xs cursor-pointer"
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
    </div>
  );
};
