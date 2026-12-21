import React, { useState, useMemo, useEffect } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { CustomSelect } from '../components/common/CustomSelect';
import { MobileMenuTrigger } from '../components/common/MobileMenuTrigger';
import { useRealtimeStore, calculateTaskProgressFromStatuses } from '../services/realtimeStore';
import { useAuthStore } from '../services/authStore';
import { Task } from '../types';
import { TaskDiscussionModal } from '../components/tasks/TaskDiscussionModal';
import { TaskPaceBadge, TaskProgressReportModal } from '../components/tasks/TaskProgressReportModal';
import { Toast } from '../components/common/Toast';
import { appendTaskDiscussion, getLatestDiscussion } from '../utils/taskDiscussion';
import { isUserTaskAssignee, isUserTaskAssigner, isUserTaskFollower, getTaskFollowerNames, isTaskReadyForAssignment, getTaskDiscussionSenderRole, canUserApproveTask, formatAssigneeDisplayName } from '../utils/taskPermission';

export const MyTasksPage: React.FC = () => {
  const navigate = useNavigate();
  const tasks = useRealtimeStore(state => state.tasks);
  const projects = useRealtimeStore(state => state.projects);
  const engineers = useRealtimeStore(state => state.engineers);
  const updateTask = useRealtimeStore(state => state.updateTask);
  const materialPlans = useRealtimeStore(state => state.materialPlans);
  const user = useAuthStore(state => state.user);
  const isAdmin = user?.role === 'ADMIN' || user?.role === 'DIRECTOR' || user?.role === 'DEPUTY_DIRECTOR';
  const [searchParams] = useSearchParams();

  const [toastState, setToastState] = useState({ show: false, message: '', type: 'success' as 'success' | 'info' | 'warning' });
  const [progressReportTask, setProgressReportTask] = useState<Task | null>(null);
  const triggerToast = (message: string, type: 'success' | 'info' | 'warning' = 'success') => {
    setToastState({ show: true, message, type });
    setTimeout(() => setToastState({ show: false, message: '', type: 'success' }), 3000);
  };

  const [category, setCategory] = useState<'project' | 'direct'>(() => {
    const cat = searchParams.get('category');
    return cat === 'direct' ? 'direct' : 'project';
  });
  const [assignmentScope, setAssignmentScope] = useState<'assigned' | 'following'>(() => {
    const scope = searchParams.get('scope') || searchParams.get('view');
    return scope === 'following' || scope === 'related' ? 'following' : 'assigned';
  });
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'in_progress' | 'review' | 'completed' | 'overdue'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [filterProjectCode, setFilterProjectCode] = useState('all');
  const [isMobileFilterSheetOpen, setIsMobileFilterSheetOpen] = useState(false);
  const [showDesktopFilterPopover, setShowDesktopFilterPopover] = useState(false);

  const [highlightTaskId, setHighlightTaskId] = useState<string | null>(null);
  const [highlightKeyword, setHighlightKeyword] = useState<string | null>(null);
  const [isHighlightActive, setIsHighlightActive] = useState<boolean>(false);
  const [discussionTask, setDiscussionTask] = useState<Task | null>(null);
  const openedHighlightTaskRef = React.useRef<string | null>(null);

  useEffect(() => {
    const catParam = searchParams.get('category');
    if (catParam === 'direct' || catParam === 'project') {
      setCategory(catParam);
    }
    const scopeParam = searchParams.get('scope') || searchParams.get('view');
    if (scopeParam === 'following' || scopeParam === 'related') {
      setAssignmentScope('following');
    } else if (scopeParam === 'assigned') {
      setAssignmentScope('assigned');
    }
    const tabParam = searchParams.get('tab');
    if (tabParam === 'completed') setStatusFilter('completed');
    else if (tabParam === 'in_progress') setStatusFilter('in_progress');
    else if (tabParam === 'pending') setStatusFilter('pending');
    else if (tabParam === 'review') setStatusFilter('review');
    else if (tabParam === 'overdue') setStatusFilter('overdue');
  }, [searchParams]);

  useEffect(() => {
    const tid = searchParams.get('taskId') || searchParams.get('id');
    const highlight = searchParams.get('highlight') || searchParams.get('search');
    if (tid) {
      setHighlightTaskId(tid);
      setIsHighlightActive(true);
      setFilterProjectCode('all');
      const found = tasks.find(t => t.id === tid);
      if (found) {
        const isDirect = found.sectionName === 'Giao việc trực tiếp' || found.projectCode === 'COMPANY' || found.code?.startsWith('TASK-DIRECT');
        setCategory(isDirect ? 'direct' : 'project');

        // Tự động chuyển tab đúng: Được giao hay Liên quan
        const isAssignee = user ? isUserTaskAssignee(user, found, engineers) : false;
        const isFollower = user ? isUserTaskFollower(user, found, engineers) : false;
        if (!isAssignee && isFollower) {
          setAssignmentScope('following');
        } else {
          setAssignmentScope('assigned');
        }

        if (found.status === 'Hoàn thành') {
          setStatusFilter('completed');
        } else if (found.status === 'Chờ nhận việc' || found.status === 'Có thắc mắc') {
          setStatusFilter('pending');
        } else if (found.status === 'Chờ nghiệm thu') {
          setStatusFilter('review');
        } else {
          setStatusFilter('in_progress');
        }
      }
      if (openedHighlightTaskRef.current !== tid) {
        const shouldOpenDiscussion = searchParams.get('discuss') === 'true' || found?.status === 'Có thắc mắc';
        if (found && shouldOpenDiscussion) {
          openedHighlightTaskRef.current = tid;
          setDiscussionTask(found);
        }
      }
    }
    if (highlight) {
      setHighlightKeyword(highlight.toLowerCase().trim());
      setIsHighlightActive(true);
      setFilterProjectCode('all');
    }
  }, [searchParams, tasks]);

  const handleCloseDiscussion = () => {
    setDiscussionTask(null);
    if (searchParams.get('taskId') || searchParams.get('id') || searchParams.get('discuss')) {
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete('taskId');
      nextParams.delete('id');
      nextParams.delete('discuss');
      navigate({ search: nextParams.toString() }, { replace: true });
    }
  };

  useEffect(() => {
    if (discussionTask) {
      const updated = tasks.find(t => t.id === discussionTask.id);
      if (updated && (updated.notes !== discussionTask.notes || updated.status !== discussionTask.status || updated.issue !== discussionTask.issue)) {
        setDiscussionTask(updated);
      }
    }
  }, [tasks, discussionTask]);

  // Initial fetch for tasks (live sync is handled by Supabase Realtime)
  useEffect(() => {
    useRealtimeStore.getState().fetchTasks(undefined);
  }, []);

  // Tất cả công việc mà user có vai trò (Được giao hoặc Theo dõi)
  const allAssignedTasks = useMemo(() => {
    if (!user) return [];
    return tasks.filter(t => !t.isSectionHeader && isUserTaskAssignee(user, t, engineers));
  }, [tasks, user, engineers]);

  const allFollowingTasks = useMemo(() => {
    if (!user) return [];
    return tasks.filter(t => !t.isSectionHeader && !isUserTaskAssignee(user, t, engineers) && isUserTaskFollower(user, t, engineers));
  }, [tasks, user, engineers]);

  const allMyTasks = useMemo(() => {
    return assignmentScope === 'following' ? allFollowingTasks : allAssignedTasks;
  }, [assignmentScope, allFollowingTasks, allAssignedTasks]);

  // Counts cho 2 tab chính: Được giao và Liên quan
  const scopeCounts = useMemo(() => {
    const filterCat = (list: Task[]) => list.filter(t => {
      const isDirect = t.sectionName === 'Giao việc trực tiếp' || t.projectCode === 'COMPANY' || t.code?.startsWith('TASK-DIRECT');
      return category === 'direct' ? isDirect : !isDirect;
    });
    return {
      assigned: filterCat(allAssignedTasks).length,
      following: filterCat(allFollowingTasks).length
    };
  }, [allAssignedTasks, allFollowingTasks, category]);

  // Filter tasks strictly by category (Dự án vs Phát sinh)
  const myCategoryTasks = useMemo(() => {
    return allMyTasks.filter(t => {
      const isDirect = t.sectionName === 'Giao việc trực tiếp' || t.projectCode === 'COMPANY' || t.code?.startsWith('TASK-DIRECT');
      return category === 'direct' ? isDirect : !isDirect;
    });
  }, [allMyTasks, category]);

  // Status counts for the current category
  const stats = useMemo(() => {
    let all = myCategoryTasks.length;
    let pending = 0;
    let inProgress = 0;
    let review = 0;
    let completed = 0;
    let overdue = 0;

    const now = new Date();
    myCategoryTasks.forEach(t => {
      const isPending = t.status === 'Chờ nhận việc' || t.status === 'Có thắc mắc' || t.status === 'Chưa làm';
      if (isPending) {
        pending++;
      } else if (t.status === 'Chờ nghiệm thu') {
        review++;
      } else if (t.status === 'Hoàn thành') {
        completed++;
      } else {
        inProgress++;
      }

      if (t.status !== 'Hoàn thành' && t.dueDate) {
        const d = new Date(t.dueDate);
        if (!isNaN(d.getTime()) && d < now) {
          overdue++;
        }
      }
    });

    return { all, pending, inProgress, review, completed, overdue };
  }, [myCategoryTasks]);

  // Filtered tasks for display
  const displayedTasks = useMemo(() => {
    let list = myCategoryTasks;

    // Project filter
    if (filterProjectCode !== 'all') {
      list = list.filter(t => t.projectCode === filterProjectCode);
    }

    // Search query filter
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      list = list.filter(t => 
        (t.name || '').toLowerCase().includes(q) ||
        (t.sectionName || '').toLowerCase().includes(q) ||
        (t.projectCode || '').toLowerCase().includes(q) ||
        (t.assignerName || '').toLowerCase().includes(q) ||
        (t.assignedEngineerName || '').toLowerCase().includes(q)
      );
    }

    // Status filter
    const now = new Date();
    if (statusFilter === 'pending') {
      list = list.filter(t => t.status === 'Chờ nhận việc' || t.status === 'Có thắc mắc' || t.status === 'Chưa làm');
    } else if (statusFilter === 'in_progress') {
      list = list.filter(t => t.status !== 'Hoàn thành' && t.status !== 'Chờ nhận việc' && t.status !== 'Có thắc mắc' && t.status !== 'Chưa làm' && t.status !== 'Chờ nghiệm thu');
    } else if (statusFilter === 'review') {
      list = list.filter(t => t.status === 'Chờ nghiệm thu');
    } else if (statusFilter === 'completed') {
      list = list.filter(t => t.status === 'Hoàn thành');
    } else if (statusFilter === 'overdue') {
      list = list.filter(t => t.status !== 'Hoàn thành' && t.dueDate && new Date(t.dueDate) < now);
    }

    // Sort: highlight task first -> Có thắc mắc -> Chờ nhận việc -> Chờ nghiệm thu -> Đang làm -> Hoàn thành
    return list.sort((a, b) => {
      if (highlightTaskId && a.id === highlightTaskId) return -1;
      if (highlightTaskId && b.id === highlightTaskId) return 1;
      const rank = (status: string) => {
        if (status === 'Có thắc mắc') return 0;
        if (status === 'Chờ nhận việc' || status === 'Chưa làm') return 1;
        if (status === 'Chờ nghiệm thu') return 2;
        if (status === 'Đang làm') return 3;
        if (status === 'Hoàn thành') return 5;
        return 4;
      };
      return rank(a.status || '') - rank(b.status || '');
    });
  }, [myCategoryTasks, filterProjectCode, searchQuery, statusFilter, highlightTaskId]);

  // Group displayed tasks by project
  const tasksByProject = useMemo(() => {
    const groups: { projectCode: string; projectName: string; tasks: typeof displayedTasks }[] = [];
    const map = new Map<string, { projectCode: string; projectName: string; tasks: typeof displayedTasks }>();

    displayedTasks.forEach(t => {
      const pCode = t.projectCode || 'COMPANY';
      if (!map.has(pCode)) {
        const proj = projects.find(p => p.code === pCode || p.id === pCode);
        const group = {
          projectCode: pCode,
          projectName: category === 'direct' && pCode === 'COMPANY' 
            ? 'Nội bộ Công ty / Giao việc trực tiếp' 
            : (proj?.name || t.projectName || pCode),
          tasks: []
        };
        map.set(pCode, group);
        groups.push(group);
      }
      map.get(pCode)!.tasks.push(t);
    });

    return groups;
  }, [displayedTasks, projects, category]);

  const [collapsedProjects, setCollapsedProjects] = useState<Record<string, boolean>>({});
  const toggleProjectCollapse = (pCode: string) => {
    setCollapsedProjects(prev => ({
      ...prev,
      [pCode]: !prev[pCode]
    }));
  };

  useEffect(() => {
    if (isHighlightActive && (highlightTaskId || highlightKeyword)) {
      const timer = setTimeout(() => {
        const elem = document.querySelector('.highlighted-task-card');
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
  }, [isHighlightActive, highlightTaskId, highlightKeyword, displayedTasks]);

  const myProjects = useMemo(() => {
    const projectCodes = new Set(myCategoryTasks.map(t => t.projectCode));
    return projects.filter(p => projectCodes.has(p.code));
  }, [myCategoryTasks, projects]);

  const handleAcceptTask = async (task: any) => {
    // Kiểm tra điều kiện tiên quyết trước khi cho phép nhận việc
    const readiness = isTaskReadyForAssignment(task, materialPlans);
    if (!readiness.ready) {
      triggerToast(readiness.reason || 'Công việc chưa đủ điều kiện nhận việc (cần Tình trạng "Đáp ứng" và TT Đặt hàng "Đã có hàng")!', 'warning');
      return;
    }

    const constrStatus = task.constrStatus && task.constrStatus !== 'Chưa thi công' ? task.constrStatus : 'Đang thi công';
    const nextProgress = calculateTaskProgressFromStatuses(task.purchaseStatus, constrStatus);
    const todayStr = new Date().toISOString().split('T')[0];
    updateTask(task.id, { 
      status: 'Đang làm', 
      progress: nextProgress, 
      constrStatus: constrStatus,
      startDate: task.startDate || todayStr
    });
    triggerToast('Đã xác nhận nhận việc!', 'success');
    
    const store = useRealtimeStore.getState();
    const userName = user?.name || user?.username || 'Một nhân sự';
    const userId = user?.id || '';
    store.logActivity(`Nhân sự ${userName} đã XÁC NHẬN NHẬN VIỆC hạng mục: "${task.name}"`, task.projectName || task.projectCode);
    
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

  const handleSendQuestion = async (task: Task, questionText: string, fileAttachment?: { url: string; type: 'image' | 'file'; name: string }) => {
    const store = useRealtimeStore.getState();
    const userName = user?.name || user?.username || 'Nhân sự';
    const userId = user?.id || '';
    const isCurrentlyDoing = task.status === 'Đang làm';
    const isDoneOrCompleted = task.status === 'Hoàn thành' || task.status === 'Chờ nghiệm thu' || task.isDone;
    const nextStatus = isDoneOrCompleted ? task.status : (isCurrentlyDoing ? 'Đang làm' : 'Có thắc mắc');

    const updatedNotes = appendTaskDiscussion(task.notes || '', {
      senderId: userId,
      senderName: userName,
      senderRole: 'Nhân sự thực hiện',
      type: isDoneOrCompleted || isCurrentlyDoing ? 'note' : 'question',
      content: questionText,
      fileUrl: fileAttachment?.url,
      fileType: fileAttachment?.type,
      fileName: fileAttachment?.name
    });

    updateTask(task.id, {
      status: nextStatus,
      notes: updatedNotes
    });

    triggerToast(isCurrentlyDoing ? 'Đã gửi tin nhắn trao đổi!' : 'Đã gửi thắc mắc đến người giao việc và nhân sự đảm nhiệm!', 'success');
    store.logActivity(`Nhân sự ${userName} đã ${isCurrentlyDoing ? 'GỬI TRAO ĐỔI' : 'GỬI THẮC MẮC'} về hạng mục: "${task.name}"`, task.projectName || task.projectCode);

    if (store.addNotification) {
      const parts = String(task.assignedEngineerName || '').split('|');
      const assignedIds = (parts.length > 1 ? parts[1] : (task.assignedEngineerId || '')).split(',').map(s => s.trim()).filter(Boolean);
      const assignedNames = (parts[0] || (task.assignedEngineerName || '')).split(',').map(s => s.trim()).filter(Boolean);

      const targetIdList = Array.from(new Set([task.assignerId || 'admin', ...assignedIds])).filter(Boolean);
      const targetNameList = Array.from(new Set([task.assignerName || 'Quản lý', ...assignedNames])).filter(Boolean);

      await store.addNotification({
        title: isCurrentlyDoing ? 'Trao đổi công việc' : 'Thắc mắc công việc',
        message: `${userName} đã gửi ${isCurrentlyDoing ? 'trao đổi' : 'thắc mắc'} về công việc "${task.name}" thuộc dự án ${task.projectCode}: "${questionText || (fileAttachment ? (fileAttachment.type === 'image' ? 'Đã gửi 1 hình ảnh' : `Đã đính kèm tệp: ${fileAttachment.name}`) : '')}".`,
        link: `/projects/${encodeURIComponent(task.projectCode)}/tasks?taskId=${encodeURIComponent(task.id)}&highlight=${encodeURIComponent(task.name || '')}`,
        type: `task_question:::${targetIdList.join(',')}:::${targetNameList.join(',')}`,
        icon: isCurrentlyDoing ? 'chat' : 'help',
        senderId: userId,
        senderName: userName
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
    store.logActivity(`${senderRole} ${userName} đã TRAO ĐỔI về hạng mục: "${task.name}"`, task.projectName || task.projectCode);

    if (store.addNotification) {
      const parts = String(task.assignedEngineerName || '').split('|');
      const assignedIds = (parts.length > 1 ? parts[1] : (task.assignedEngineerId || '')).split(',').map(s => s.trim()).filter(Boolean);
      const assignedNames = (parts[0] || (task.assignedEngineerName || '')).split(',').map(s => s.trim()).filter(Boolean);

      const followerIds = task.followerIds || [];
      const followerNames = task.followerNames || [];

      const targetIdList = Array.from(new Set([
        task.assignerId || 'admin', 
        ...assignedIds, 
        ...followerIds
      ])).filter(id => id && id !== userId);

      const targetNameList = Array.from(new Set([
        task.assignerName || 'Quản lý', 
        ...assignedNames, 
        ...followerNames
      ])).filter(Boolean);

      if (targetIdList.length > 0) {
        await store.addNotification({
          title: `Trao đổi công việc: ${task.name}`,
          message: `${senderRole} ${userName} đã trao đổi về công việc "${task.name}" [${task.projectCode}]: "${replyText || (fileAttachment ? (fileAttachment.type === 'image' ? 'Đã gửi 1 hình ảnh' : `Đã đính kèm tệp: ${fileAttachment.name}`) : '')}".`,
          link: `/my-tasks?taskId=${encodeURIComponent(task.id)}&highlight=${encodeURIComponent(task.name || '')}`,
          type: `task_reply:::${targetIdList.join(',')}:::${targetNameList.join(',')}`,
          icon: 'forum',
          senderId: userId,
          senderName: userName
        });
      }
    }
  };

  const handleReportDone = async (task: any) => {
    const nextProgress = calculateTaskProgressFromStatuses(task.purchaseStatus, 'Chờ nghiệm thu');
    updateTask(task.id, { 
      status: 'Chờ nghiệm thu', 
      progress: nextProgress, 
      constrStatus: 'Chờ nghiệm thu', 
      isDone: false 
    });
    triggerToast('Đã báo cáo hoàn thành! Đang chờ người giao việc nghiệm thu.', 'success');
    
    const store = useRealtimeStore.getState();
    const userName = user?.name || user?.username || 'Một nhân sự';
    const userId = user?.id || '';
    store.logActivity(`Nhân sự ${userName} đã BÁO CÁO HOÀN THÀNH hạng mục: "${task.name}" (Chờ nghiệm thu)`, task.projectName || task.projectCode);
    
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

  const handleApproveTask = async (task: any) => {
    if (!canUserApproveTask(user, task, engineers)) {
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
    store.logActivity(`Người giao việc ${adminName} đã NGHIỆM THU HOÀN THÀNH công việc: "${task.name}"`, task.projectName || task.projectCode);

    if (store.addNotification && (task.assignedEngineerId || task.assignedEngineerName)) {
      const engId = task.assignedEngineerId || '';
      const engName = task.assignedEngineerName?.split('|')[0] || '';
      await store.addNotification({
        title: 'Công việc đã được nghiệm thu',
        message: `${adminName} đã nghiệm thu hoàn thành công việc "${task.name}" [${task.projectCode}].`,
        link: `/my-tasks?taskId=${encodeURIComponent(task.id)}&highlight=${encodeURIComponent(task.name || '')}`,
        type: `task_approved:::${engId}:::${engName}`,
        icon: 'verified',
        senderId: adminId,
        senderName: adminName
      });
    }
  };

  return (
    <div className="flex flex-col h-full bg-slate-50 w-full overflow-hidden">
      {/* Top Header Bar */}
      <div className="border-b border-slate-200 bg-white shadow-xs px-3 md:pr-20 py-2.5 md:py-0 md:h-12 flex flex-col md:flex-row justify-between items-start md:items-center gap-2.5 md:gap-2 relative z-50 shrink-0 no-drag-region electron-no-drag" style={{ WebkitAppRegion: 'no-drag' } as any}>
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
              {assignmentScope === 'following' 
                ? 'Công việc liên quan' 
                : (category === 'direct' ? 'Phát sinh' : 'Việc của tôi')}
            </h1>
          </div>
        </div>

        <div className="hidden md:flex items-center gap-2 w-full md:w-auto shrink-0 flex-wrap sm:flex-nowrap">
          {/* Nút Lọc gộp Trạng thái + Dự án */}
          <div className="relative shrink-0">
            {(() => {
              const activeCount = [
                statusFilter !== 'all' ? statusFilter : '',
                category === 'project' && filterProjectCode !== 'all' ? filterProjectCode : '',
              ].filter(Boolean).length;
              return (
                <>
                  <button
                    type="button"
                    onClick={() => setShowDesktopFilterPopover((prev) => !prev)}
                    className={`h-[34px] px-2.5 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
                      activeCount > 0 || showDesktopFilterPopover
                        ? 'bg-blue-50 text-[#002060]'
                        : 'bg-transparent text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <span className="material-symbols-outlined text-[16px]">tune</span>
                    <span>Lọc</span>
                    {activeCount > 0 && (
                      <span className="ml-0.5 px-1.5 py-0.2 rounded-full bg-[#002060] text-white text-[10px] font-bold">
                        {activeCount}
                      </span>
                    )}
                  </button>

                  {showDesktopFilterPopover && (
                    <div className="fixed inset-0 z-40" onClick={() => setShowDesktopFilterPopover(false)} />
                  )}

                  {showDesktopFilterPopover && (
                    <div className="absolute right-0 top-full mt-1.5 w-[290px] bg-white border border-slate-200 rounded-xl shadow-md p-3.5 z-[100] space-y-3">
                      <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                        <span className="text-xs font-extrabold text-slate-800">Bộ lọc công việc</span>
                        {activeCount > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setStatusFilter('all');
                              setFilterProjectCode('all');
                            }}
                            className="text-[11px] font-bold text-rose-600 hover:underline cursor-pointer"
                          >
                            Xóa bộ lọc
                          </button>
                        )}
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-slate-500 mb-1">Trạng thái</label>
                        <CustomSelect
                          value={statusFilter}
                          onChange={(e) => setStatusFilter(e.target.value as any)}
                          className="w-full h-[32px] text-xs font-semibold bg-white border-slate-200"
                        >
                          <option value="all">Tất cả ({stats.all})</option>
                          <option value="pending">Chờ nhận ({stats.pending})</option>
                          <option value="in_progress">Đang làm ({stats.inProgress})</option>
                          <option value="review">Chờ nghiệm thu ({stats.review})</option>
                          <option value="completed">Hoàn thành ({stats.completed})</option>
                        </CustomSelect>
                      </div>

                      {category === 'project' && (
                        <div>
                          <label className="block text-[11px] font-bold text-slate-500 mb-1">Dự án</label>
                          <CustomSelect
                            value={filterProjectCode}
                            onChange={(e) => setFilterProjectCode(e.target.value)}
                            searchable={true}
                            placeholder="-- Tất cả dự án --"
                            className="w-full h-[32px] text-xs font-semibold bg-white border-slate-200"
                          >
                            <option value="all">-- Tất cả dự án --</option>
                            {myProjects.map((p) => (
                              <option key={p.id} value={p.code}>{p.name}</option>
                            ))}
                          </CustomSelect>
                        </div>
                      )}
                    </div>
                  )}
                </>
              );
            })()}
          </div>

          {/* Search box */}
          <div className="relative w-full sm:w-60 md:w-72 lg:w-80 shrink-0">
            <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 text-sm">search</span>
            <input
              type="text"
              placeholder="Tìm công việc, người giao..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-8 pr-7 py-1.5 bg-slate-50 hover:bg-slate-100/80 focus:bg-white border border-slate-200 rounded-lg text-xs text-slate-800 placeholder:text-slate-400 focus:outline-hidden focus:ring-1 focus:ring-primary focus:border-primary transition-all font-medium h-[34px]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <span className="material-symbols-outlined text-[14px]">close</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* MOBILE CATEGORY SWITCHER (Dự án / Phát sinh) */}
      <div className="md:hidden bg-white border-b border-slate-200 px-3 flex items-center gap-4 shrink-0">
        {[
          { key: 'project' as const, label: 'Dự án', icon: 'folder' },
          { key: 'direct' as const, label: 'Phát sinh', icon: 'flash_on' },
        ].map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setCategory(tab.key)}
            className={`flex items-center gap-1.5 py-2 -mb-px border-b-2 text-xs font-bold transition-colors cursor-pointer ${
              category === tab.key
                ? 'border-[#002060] text-[#002060]'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <span className="material-symbols-outlined text-[15px]">{tab.icon}</span>
            <span>{tab.label}</span>
          </button>
        ))}
      </div>

      {/* MOBILE SUB-TOOLBAR FILTERS (Single Row - All Filters Grouped Into Bottom Sheet) */}
      <div className="md:hidden bg-white border-b border-slate-200 p-2 flex items-center gap-2 shrink-0">
        <div className="relative flex-1 min-w-0">
          <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 text-xs">
            search
          </span>
          <input
            type="text"
            placeholder="Tìm công việc, người giao..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full bg-slate-50 border border-slate-200 rounded-lg pl-8 pr-2 h-8 text-[11px] font-medium focus:outline-none focus:border-primary focus:bg-white transition-all"
          />
        </div>

        {/* Filter Trigger Button (Mobile Only) */}
        <button
          type="button"
          onClick={() => setIsMobileFilterSheetOpen(true)}
          className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white text-slate-800 text-xs font-semibold flex items-center gap-1 shrink-0 cursor-pointer transition-all shadow-2xs"
        >
          <span className="material-symbols-outlined text-sm">tune</span>
          <span>Lọc</span>
          {(filterProjectCode !== 'all' || statusFilter !== 'all') && (
            <span className="w-1.5 h-1.5 rounded-full bg-primary shrink-0" />
          )}
        </button>
      </div>

      {/* Main Content Area */}
      <div className="flex-1 overflow-hidden flex flex-col w-full">
        <div className="w-full h-full overflow-auto custom-scrollbar bg-white p-0 pb-[calc(15rem+env(safe-area-inset-bottom,0px))] space-y-2">
          {displayedTasks.length === 0 ? (
            <div className="py-16 text-center text-slate-500 font-medium bg-white rounded-2xl border border-dashed border-slate-300 flex flex-col items-center justify-center gap-2">
              <span className="material-symbols-outlined text-4xl text-slate-400">
                {statusFilter === 'completed' ? 'task_alt' : statusFilter === 'pending' ? 'pending_actions' : 'assignment_late'}
              </span>
              <p className="text-sm font-bold text-slate-700">
                {statusFilter === 'completed' 
                  ? 'Chưa có công việc nào đã hoàn thành.' 
                  : statusFilter === 'pending'
                  ? 'Chưa có công việc nào đang chờ nhận.'
                  : statusFilter === 'review'
                  ? 'Chưa có công việc nào đang chờ nghiệm thu.'
                  : statusFilter === 'overdue'
                  ? 'Không có công việc nào bị trễ hạn.'
                  : 'Không tìm thấy công việc nào phù hợp.'}
              </p>
              <p className="text-xs text-slate-400">
                {assignmentScope === 'following'
                  ? (category === 'direct'
                    ? 'Các công việc phát sinh bạn được thêm vào theo dõi sẽ hiển thị tại đây.'
                    : 'Các công việc dự án bạn được thêm vào theo dõi (CC) sẽ hiển thị tại đây.')
                  : (category === 'direct' 
                    ? 'Các công việc phát sinh/giao trực tiếp bạn đảm nhiệm sẽ hiển thị tại đây.'
                    : 'Các công việc dự án bạn trực tiếp đảm nhiệm sẽ hiển thị tại đây.')}
              </p>
            </div>
          ) : (
            tasksByProject.map((group) => {
              const isRealProject = group.projectCode && group.projectCode !== 'COMPANY' && group.projectCode !== 'OTHER';
              const isCollapsed = !!collapsedProjects[group.projectCode];
              return (
                <div key={group.projectCode} className="space-y-1.5 w-full">
                  {/* Project Section Accordion Header */}
                  <div 
                    onClick={() => toggleProjectCollapse(group.projectCode)}
                    className="flex items-center justify-between bg-white hover:bg-slate-50 border border-slate-200 px-3 py-2 rounded-lg shadow-xs cursor-pointer select-none transition-all group w-full"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className={`material-symbols-outlined text-slate-400 group-hover:text-primary text-xl transition-transform duration-200 shrink-0 ${isCollapsed ? '' : 'rotate-90'}`}>
                        chevron_right
                      </span>
                      <span className="material-symbols-outlined text-primary text-[18px] shrink-0">
                        {isRealProject ? 'cell_tower' : 'flash_on'}
                      </span>
                      <h2 className="text-xs sm:text-sm font-bold text-slate-900 group-hover:text-primary transition-colors truncate" title={group.projectName}>
                        {group.projectName}
                      </h2>
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-600 border border-slate-200 shrink-0">
                        {group.tasks.length} công việc
                      </span>
                    </div>

                    {isRealProject && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          navigate(`/projects/${encodeURIComponent(group.projectCode)}/tasks`);
                        }}
                        className="text-xs font-semibold text-slate-500 hover:text-primary hover:underline flex items-center gap-1 shrink-0 ml-2 cursor-pointer transition-colors"
                        title="Xem toàn bộ tiến độ dự án"
                      >
                        <span className="hidden sm:inline">Tiến độ dự án</span>
                        <span className="material-symbols-outlined text-sm">open_in_new</span>
                      </button>
                    )}
                  </div>

                  {/* Desktop Compact Table for this project */}
                  {!isCollapsed && (
                    <div className="hidden md:block bg-white border border-slate-200 overflow-x-auto">
                      <table className="w-full text-xs text-left border-collapse">
                        <thead className="bg-slate-50 text-slate-600 font-bold uppercase text-[10px] border-b border-slate-200 whitespace-nowrap">
                          <tr>
                            <th className="py-2 px-3 text-center w-10">STT</th>
                            <th className="py-2 px-3">Công việc</th>
                            <th className="py-2 px-3 w-36">Người giao</th>
                            <th className="py-2 px-3 w-36">Người nhận</th>
                            <th className="py-2 px-3 w-28 text-right">Khối lượng</th>
                            <th className="py-2 px-3 w-32 text-center">Trạng thái</th>
                            <th className="py-2 px-3 w-44 text-right">Thao tác</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {group.tasks.map((t, idx) => {
                            const isWaiting = t.status === 'Chờ nhận việc' || t.status === 'Chưa làm';
                            const isDoing = t.status === 'Đang làm';
                            const isCompleted = t.status === 'Hoàn thành';
                            const isAssignee = isUserTaskAssignee(user, t, engineers);
                            const assigneeLabel = formatAssigneeDisplayName(t.assignedEngineerName, 'Chưa nhận');
                            const assignerLabel = t.assignerName ? String(t.assignerName).split('|')[0] : 'Quản lý';
                            return (
                              <tr key={t.id} className="hover:bg-slate-50/80 transition-colors">
                                <td className="py-2 px-3 text-center text-slate-400 font-mono">{idx + 1}</td>
                                <td className="py-2 px-3">
                                  <div className="font-bold text-slate-800 line-clamp-2">{t.name}</div>
                                  {t.category && <div className="text-[10px] text-slate-400 uppercase mt-0.5">{t.category}</div>}
                                </td>
                                <td className="py-2 px-3 text-slate-600 truncate max-w-[140px]">{assignerLabel}</td>
                                <td className="py-2 px-3 font-medium text-slate-700 truncate max-w-[140px]">{assigneeLabel}</td>
                                <td className="py-2 px-3 text-right font-mono text-slate-600 whitespace-nowrap">
                                  {t.volume ? `${t.volume} ${t.unit || ''}` : '—'}
                                </td>
                                <td className="py-2 px-3 text-center whitespace-nowrap">
                                  <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                    isCompleted ? 'bg-emerald-50 text-emerald-700' :
                                    isDoing ? 'bg-blue-50 text-blue-700' :
                                    isWaiting ? 'bg-slate-100 text-slate-700' :
                                    'bg-amber-50 text-amber-700'
                                  }`}>
                                    {t.status}
                                  </span>
                                </td>
                                <td className="py-2 px-3 text-right whitespace-nowrap">
                                  <div className="inline-flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => setDiscussionTask(t)}
                                      className="px-2 py-1 rounded border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-[11px] font-semibold cursor-pointer"
                                      title="Xem trao đổi / Thắc mắc"
                                    >
                                      Trao đổi
                                    </button>
                                    {isAssignee && isWaiting && (
                                      <button
                                        type="button"
                                        onClick={() => handleAcceptTask(t)}
                                        className="px-2 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer"
                                      >
                                        Nhận việc
                                      </button>
                                    )}
                                    {isAssignee && isDoing && (
                                      <button
                                        type="button"
                                        onClick={() => setProgressReportTask(t)}
                                        className="px-2 py-1 rounded bg-[#002060] hover:bg-blue-900 text-white text-[11px] font-bold cursor-pointer"
                                      >
                                        Báo cáo
                                      </button>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {/* Mobile Task Cards Grid for this project */}
                  {!isCollapsed && (
                    <div className="md:hidden grid grid-cols-1 gap-3.5 w-full">
                      {group.tasks.map((t) => {
                const p = projects.find(proj => proj.code === t.projectCode);
                const isWaiting = t.status === 'Chờ nhận việc' || t.status === 'Chưa làm';
                const hasQuestion = t.status === 'Có thắc mắc';
                const isDoing = t.status === 'Đang làm';
                const isWaitingApproval = t.status === 'Chờ nghiệm thu';
                const isCompleted = t.status === 'Hoàn thành';
                const isOverdue = t.status !== 'Hoàn thành' && t.dueDate && new Date(t.dueDate) < new Date();
                const isMatch = Boolean(
                  (highlightTaskId && t.id === highlightTaskId) ||
                  (highlightKeyword && (t.name || '').toLowerCase().includes(highlightKeyword))
                );
                const latestDiscussion = getLatestDiscussion(t.notes, t.issue);
                
                const isAssignee = isUserTaskAssignee(user, t, engineers);
                const isFollowerOnly = !isAssignee && isUserTaskFollower(user, t, engineers);

                return (
                  <div 
                    key={t.id} 
                    onClick={() => setIsHighlightActive(false)}
                    className={`flex flex-col bg-white border rounded-xl shadow-xs overflow-hidden transition-all hover:shadow-md ${
                      isMatch
                        ? 'highlighted-task-card ring-2 ring-primary ring-offset-2 border-primary/40'
                        : 'border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    {/* Card Header */}
                    <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50/80 text-xs font-semibold text-slate-700 flex justify-between items-center">
                      <div 
                        onClick={(e) => {
                          e.stopPropagation();
                          if (t.projectCode && t.projectCode !== 'COMPANY') {
                            navigate(`/projects/${encodeURIComponent(t.projectCode)}/tasks?taskId=${encodeURIComponent(t.id)}&highlight=${encodeURIComponent(t.name)}`);
                          }
                        }}
                        className={`flex items-center gap-1.5 truncate pr-2 ${t.projectCode && t.projectCode !== 'COMPANY' ? 'hover:underline cursor-pointer text-slate-900 hover:text-primary transition-colors font-bold' : 'font-bold'}`}
                        title={t.projectCode && t.projectCode !== 'COMPANY' ? 'Bấm để xem công việc tại bảng Tiến độ công việc dự án' : undefined}
                      >
                        <span className="material-symbols-outlined text-[15px] text-slate-400">
                          {category === 'direct' ? 'flash_on' : 'folder'}
                        </span>
                        <span className="truncate">
                          {category === 'direct' ? (p?.name || t.projectCode || 'Nội bộ Công ty') : (p?.name || t.projectCode)}
                        </span>
                        {t.projectCode && t.projectCode !== 'COMPANY' && (
                          <span className="material-symbols-outlined text-[13px] text-slate-400 opacity-70 hover:opacity-100 shrink-0">
                            open_in_new
                          </span>
                        )}
                      </div>
                      
                      <div className="flex items-center gap-1.5 shrink-0">
                        {isFollowerOnly && (
                          <span className="px-2 py-0.5 rounded-md font-semibold text-[10px] bg-slate-100 text-slate-600 border border-slate-200 flex items-center gap-1">
                            <span className="material-symbols-outlined text-[12px]">visibility</span>
                            Theo dõi
                          </span>
                        )}
                        <TaskPaceBadge task={t} />
                        <span className="px-2.5 py-0.5 rounded-md font-semibold text-[11px] bg-slate-100 text-slate-700 border border-slate-200">
                          {isOverdue && !isCompleted ? 'Trễ hạn' : (t.status === 'Chưa làm' ? 'Chờ nhận việc' : (t.status || 'Chờ nhận việc'))}
                        </span>
                      </div>
                    </div>

                    {/* Card Body */}
                    <div className="p-4 flex-1 flex flex-col">
                      <div className="flex items-start justify-between gap-2 mb-1">
                        <h3 
                          onClick={(e) => {
                            if (t.projectCode && t.projectCode !== 'COMPANY') {
                              e.stopPropagation();
                              navigate(`/projects/${encodeURIComponent(t.projectCode)}/tasks?taskId=${encodeURIComponent(t.id)}&highlight=${encodeURIComponent(t.name)}`);
                            }
                          }}
                          className={`font-bold text-slate-800 text-sm leading-snug ${
                            t.projectCode && t.projectCode !== 'COMPANY' 
                              ? 'hover:text-primary hover:underline cursor-pointer transition-colors' 
                              : ''
                          }`}
                          title={t.projectCode && t.projectCode !== 'COMPANY' ? 'Bấm để mở đúng vị trí công việc trong bảng Tiến độ dự án' : undefined}
                        >
                          {t.name}
                        </h3>
                      </div>
                      {t.sectionName && t.sectionName !== t.name && t.sectionName !== 'Giao việc trực tiếp' && (
                        <p className="text-xs text-slate-500 mb-2">{t.sectionName}</p>
                      )}

                      {/* Information block */}
                      <div className="my-2 space-y-1.5 text-xs text-slate-600 bg-slate-50/90 p-2.5 rounded-lg border border-slate-100">
                        <div className="flex items-center justify-between">
                          <span className="text-slate-500 font-medium flex items-center gap-1.5">
                            <span className="material-symbols-outlined text-[15px] text-amber-600">person_add</span>
                            Người giao việc:
                          </span>
                          <span className="font-bold text-slate-800">{t.assignerName || 'Quản lý'}</span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-slate-500 font-medium flex items-center gap-1.5">
                            <span className="material-symbols-outlined text-[15px] text-blue-600">engineering</span>
                            Người nhận việc:
                          </span>
                          <span className="font-bold text-blue-700">{formatAssigneeDisplayName(t.assignedEngineerName, 'Chưa nhận')}</span>
                        </div>
                        {(() => {
                          const followers = getTaskFollowerNames(t, engineers);
                          return followers.length > 0 ? (
                            <div className="flex items-center justify-between">
                              <span className="text-slate-500 font-medium flex items-center gap-1.5">
                                <span className="material-symbols-outlined text-[15px] text-teal-600">visibility</span>
                                Người theo dõi:
                              </span>
                              <span className="font-bold text-teal-700 truncate max-w-[180px]" title={followers.join(', ')}>
                                {followers.join(', ')}
                              </span>
                            </div>
                          ) : null;
                        })()}
                        {t.dueDate && (
                          <div className="flex items-center justify-between">
                            <span className="text-slate-500 font-medium flex items-center gap-1.5">
                              <span className="material-symbols-outlined text-[15px] text-rose-500">event</span>
                              Hạn chót:
                            </span>
                            <span className={`font-bold ${isOverdue ? 'text-rose-600' : 'text-slate-700'}`}>
                              {new Date(t.dueDate).toLocaleDateString('vi-VN')}
                            </span>
                          </div>
                        )}
                      </div>

                      {/* Latest discussion snippet */}
                      {latestDiscussion && (
                        <div 
                          onClick={() => setDiscussionTask(t)}
                          className={`mb-2 p-2 rounded-lg cursor-pointer transition-colors border ${
                            latestDiscussion.type === 'question'
                              ? 'bg-orange-50 hover:bg-orange-100 border-orange-200 text-orange-950'
                              : 'bg-blue-50/70 hover:bg-blue-100/70 border-blue-200/60 text-blue-900'
                          }`}
                        >
                          <div className="flex items-center justify-between text-[11px] font-bold mb-0.5">
                            <span className="flex items-center gap-1">
                              <span className={`material-symbols-outlined text-[13px] ${latestDiscussion.type === 'question' ? 'text-orange-600' : 'text-blue-600'}`}>
                                {latestDiscussion.type === 'question' ? 'help_center' : latestDiscussion.type === 'assign_note' ? 'assignment' : (latestDiscussion.fileUrl ? 'attach_file' : 'chat')}
                              </span>
                              {latestDiscussion.type === 'assign_note' ? 'Ghi chú giao việc' : latestDiscussion.type === 'question' ? 'Thắc mắc' : 'Phản hồi người giao'}
                            </span>
                            <span className="text-[10px] text-blue-600 font-semibold underline">Xem trao đổi</span>
                          </div>
                          <p className="text-xs font-medium line-clamp-2 italic">
                            "{latestDiscussion.content || (latestDiscussion.fileType === 'image' ? 'Đã gửi 1 hình ảnh đính kèm' : (latestDiscussion.fileName ? `Tệp đính kèm: ${latestDiscussion.fileName}` : 'Đã đính kèm tệp tin'))}"
                          </p>
                        </div>
                      )}

                      {/* Card Footer Actions */}
                      <div className="mt-auto pt-3 flex items-center justify-between text-xs font-medium text-slate-600 border-t border-slate-100 gap-2 flex-wrap">
                        {t.volume ? (
                          <span className="bg-slate-100 px-2 py-1 rounded-md font-semibold text-slate-700 border border-slate-200/60 shrink-0">
                            KL: {t.volume} {t.unit}
                          </span>
                        ) : (
                          <span className="text-slate-400 text-[11px] italic">Việc trực tiếp</span>
                        )}
                        
                        <div className="flex items-center gap-2 shrink-0">
                          {(isWaiting || hasQuestion) && isAssignee && (
                            <>
                              <button 
                                onClick={() => setDiscussionTask(t)}
                                className="flex items-center gap-1 px-2.5 py-1.5 bg-orange-50 hover:bg-orange-100 border border-orange-300 text-orange-700 font-bold rounded-lg shadow-2xs transition-all"
                                title="Gửi thắc mắc hoặc yêu cầu làm rõ cho người giao việc"
                              >
                                <span className="material-symbols-outlined text-[14px]">help</span>
                                Thắc mắc
                              </button>
                              <button 
                                onClick={() => handleAcceptTask(t)} 
                                className="flex items-center gap-1 px-3 py-1.5 bg-emerald-500 hover:bg-emerald-600 text-white font-bold rounded-lg shadow-xs transition-all"
                              >
                                <span className="material-symbols-outlined text-[14px]">check</span>
                                Nhận việc
                              </button>
                            </>
                          )}
                          {isDoing && isAssignee && (
                            <>
                              <button 
                                onClick={() => setDiscussionTask(t)}
                                className="flex items-center gap-1 px-2 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-lg shadow-2xs transition-all text-[11px]"
                                title="Xem trao đổi / ghi chú"
                              >
                                <span className="material-symbols-outlined text-[14px]">chat</span>
                                Trao đổi
                              </button>
                              <button
                                type="button"
                                onClick={() => setProgressReportTask(t)}
                                className="flex items-center gap-1 px-3 min-h-[44px] bg-[#002060] hover:bg-[#00184a] active:scale-95 text-white font-bold rounded-xl shadow-xs transition-all text-xs cursor-pointer"
                              >
                                <span className="material-symbols-outlined text-[16px]">add_chart</span>
                                Báo cáo sản lượng
                              </button>
                              <button 
                                onClick={() => handleReportDone(t)} 
                                className="flex items-center gap-1 px-3 min-h-[44px] bg-blue-500 hover:bg-blue-600 text-white font-bold rounded-xl shadow-xs transition-all"
                              >
                                <span className="material-symbols-outlined text-[14px]">done_all</span>
                                Báo cáo hoàn thành
                              </button>
                            </>
                          )}
                          {isWaitingApproval && (
                            canUserApproveTask(user, t, engineers) ? (
                              <button 
                                onClick={() => handleApproveTask(t)}
                                className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-lg shadow-xs transition-all text-xs cursor-pointer"
                                title="Nghiệm thu và xác nhận hoàn thành công việc này"
                              >
                                <span className="material-symbols-outlined text-[16px]">verified</span>
                                Nghiệm thu hoàn thành
                              </button>
                            ) : (
                              <span className="text-slate-700 font-semibold flex items-center gap-1 bg-slate-100 px-2.5 py-1 rounded-md border border-slate-200 text-xs">
                                <span className="material-symbols-outlined text-[16px] text-slate-500">hourglass_top</span>
                                Chờ nghiệm thu
                              </span>
                            )
                          )}
                          {isCompleted && (
                            <div className="flex items-center gap-1.5">
                              <span className="text-slate-700 font-semibold flex items-center gap-1 bg-slate-100 px-2.5 py-1 rounded-md border border-slate-200 text-xs">
                                <span className="material-symbols-outlined text-[16px] text-slate-500">verified</span>
                                Đã nghiệm thu
                              </span>
                              <button 
                                type="button"
                                onClick={() => setDiscussionTask(t)}
                                className="flex items-center gap-1 px-2.5 py-1 bg-orange-50 hover:bg-orange-100 border border-orange-300 text-orange-700 font-bold rounded-lg shadow-2xs transition-all text-xs cursor-pointer"
                                title="Gửi thắc mắc hoặc phản hồi về công việc"
                              >
                                <span className="material-symbols-outlined text-[14px]">help</span>
                                Thắc mắc
                              </button>
                            </div>
                          )}
                          {isFollowerOnly && !isWaitingApproval && !isCompleted && (
                            <button 
                              onClick={() => setDiscussionTask(t)}
                              className="flex items-center gap-1 px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-700 font-semibold rounded-lg shadow-2xs transition-all text-[11px]"
                            >
                              <span className="material-symbols-outlined text-[14px] text-slate-500">chat</span>
                              Theo dõi & Trao đổi
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      );
    })
  )}
</div>
    </div>

      {/* Discussion Modal */}
      {discussionTask && (
        <TaskDiscussionModal
          isOpen={Boolean(discussionTask)}
          onClose={handleCloseDiscussion}
          task={tasks.find(t => t.id === discussionTask.id) || discussionTask}
          currentUserId={user?.id}
          currentUserName={user?.name || user?.username}
          currentUserRole={user?.role}
          isAssigner={canUserApproveTask(user, discussionTask, engineers)}
          isAssignee={isUserTaskAssignee(user, discussionTask, engineers)}
          onAcceptTask={handleAcceptTask}
          onSendQuestion={handleSendQuestion}
          onSendReply={handleSendReply}
        />
      )}

      <Toast show={toastState.show} message={toastState.message} type={toastState.type} />

      {/* MOBILE TASK FILTER BOTTOM SHEET */}
      {isMobileFilterSheetOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex flex-col justify-end">
          <div
            className="absolute inset-0 bg-slate-900/40 backdrop-blur-xs"
            onClick={() => setIsMobileFilterSheetOpen(false)}
          />
          <div className="relative bg-white rounded-t-2xl p-4 space-y-4 shadow-lg z-10 border-t border-slate-200 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <div className="flex items-center gap-1.5 font-bold text-sm text-slate-900">
                <span className="material-symbols-outlined text-primary text-base">tune</span>
                <span>Bộ lọc Việc của tôi</span>
              </div>
              <button
                type="button"
                onClick={() => setIsMobileFilterSheetOpen(false)}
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
                  { key: 'all', label: `Tất cả (${stats.all})` },
                  { key: 'pending', label: `Chờ nhận (${stats.pending})` },
                  { key: 'in_progress', label: `Đang làm (${stats.inProgress})` },
                  { key: 'review', label: `Chờ nghiệm thu (${stats.review})` },
                  { key: 'completed', label: `Hoàn thành (${stats.completed})` },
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

            {/* Filter 2: Chọn Dự án */}
            {category === 'project' && (
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-500 uppercase tracking-wider block">Dự án</label>
                <CustomSelect
                  value={filterProjectCode}
                  onChange={(e) => setFilterProjectCode(e.target.value)}
                  searchable={true}
                  className="w-full h-9 text-xs font-bold bg-slate-50 border-slate-200 rounded-xl cursor-pointer"
                >
                  <option value="all">Toàn bộ Dự án ({myProjects.length})</option>
                  {myProjects.map(p => (
                    <option key={p.id} value={p.code}>[{p.code}] {p.name}</option>
                  ))}
                </CustomSelect>
              </div>
            )}

            {/* Action Buttons */}
            <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => {
                  setStatusFilter('all');
                  setFilterProjectCode('all');
                  setSearchQuery('');
                  setIsMobileFilterSheetOpen(false);
                }}
                className="flex-1 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-slate-600 font-bold text-xs cursor-pointer"
              >
                Xóa bộ lọc
              </button>
              <button
                type="button"
                onClick={() => setIsMobileFilterSheetOpen(false)}
                className="flex-1 py-2.5 rounded-xl bg-[#002060] text-white font-bold text-xs shadow-2xs cursor-pointer"
              >
                Áp dụng
              </button>
            </div>
          </div>
        </div>
      )}
      <TaskProgressReportModal
        isOpen={!!progressReportTask}
        task={progressReportTask}
        onClose={() => setProgressReportTask(null)}
        onSubmitted={(msg) => triggerToast(msg, 'success')}
      />
    </div>
  );
};
