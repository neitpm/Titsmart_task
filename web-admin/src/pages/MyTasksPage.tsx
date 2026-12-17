import React, { useState, useMemo, useEffect } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { CustomSelect } from '../components/common/CustomSelect';
import { MobileMenuTrigger } from '../components/common/MobileMenuTrigger';
import { useRealtimeStore, calculateTaskProgressFromStatuses } from '../services/realtimeStore';
import { useAuthStore, hasPermission, isSystemAdmin, isDirector } from '../services/authStore';
import { Task } from '../types';
import { TaskDiscussionModal } from '../components/tasks/TaskDiscussionModal';
import { Toast } from '../components/common/Toast';
import { appendTaskDiscussion, getLatestDiscussion } from '../utils/taskDiscussion';
import { isUserTaskAssignee, isUserTaskAssigner, isUserTaskFollower, getTaskFollowerNames, isTaskReadyForAssignment, getTaskDiscussionSenderRole, canUserApproveTask } from '../utils/taskPermission';

type StatusKey = 'all' | 'pending' | 'in_progress' | 'review' | 'completed' | 'overdue';
type GroupSortMode = 'status' | 'due' | 'name';

const STATUS_CHIPS: { key: StatusKey; label: string; idle: string; active: string }[] = [
  { key: 'all', label: 'Tất cả', idle: 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50', active: 'bg-[#002060] border-[#002060] text-white' },
  { key: 'overdue', label: 'Trễ hạn', idle: 'bg-rose-50 border-rose-200 text-rose-700', active: 'bg-rose-600 border-rose-600 text-white' },
  { key: 'pending', label: 'Chờ nhận', idle: 'bg-slate-100 border-slate-200 text-slate-700', active: 'bg-slate-700 border-slate-700 text-white' },
  { key: 'in_progress', label: 'Đang làm', idle: 'bg-amber-50 border-amber-200 text-amber-700', active: 'bg-amber-500 border-amber-500 text-white' },
  { key: 'review', label: 'Chờ nghiệm thu', idle: 'bg-amber-50 border-amber-200 text-amber-800', active: 'bg-amber-700 border-amber-700 text-white' },
  { key: 'completed', label: 'Hoàn thành', idle: 'bg-emerald-50 border-emerald-200 text-emerald-700', active: 'bg-emerald-600 border-emerald-600 text-white' },
];

const SORT_OPTIONS: { key: GroupSortMode; label: string }[] = [
  { key: 'status', label: 'Trạng thái' },
  { key: 'due', label: 'Hạn chót' },
  { key: 'name', label: 'Tên A–Z' },
];

export const MyTasksPage: React.FC = () => {
  const navigate = useNavigate();
  const tasks = useRealtimeStore(state => state.tasks);
  const projects = useRealtimeStore(state => state.projects);
  const engineers = useRealtimeStore(state => state.engineers);
  const updateTask = useRealtimeStore(state => state.updateTask);
  const materialPlans = useRealtimeStore(state => state.materialPlans);
  const user = useAuthStore(state => state.user);
  const canCreateTask = isDirector(user) || isSystemAdmin(user) || user?.role === 'pm' || hasPermission(user, 'ASSIGN_TASKS');
  const [searchParams] = useSearchParams();

  const [toastState, setToastState] = useState({ show: false, message: '', type: 'success' as 'success' | 'info' | 'warning' });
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
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const [detailTaskId, setDetailTaskId] = useState<string | null>(null);
  const [groupSort, setGroupSort] = useState<Record<string, GroupSortMode>>({});
  const [sortPanelOpen, setSortPanelOpen] = useState<string | null>(null);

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
  const toggleProjectCollapse = (pCode: string, currentlyCollapsed: boolean) => {
    setCollapsedProjects(prev => ({ ...prev, [pCode]: !currentlyCollapsed }));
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

  // ───── Helpers hiển thị ─────
  const pageTitle = assignmentScope === 'following'
    ? 'Công việc liên quan'
    : (category === 'direct' ? 'Phát sinh' : 'Việc của tôi');

  const chipCounts: Record<StatusKey, number> = {
    all: stats.all,
    overdue: stats.overdue,
    pending: stats.pending,
    in_progress: stats.inProgress,
    review: stats.review,
    completed: stats.completed,
  };

  const detailTask = detailTaskId ? (tasks.find(t => t.id === detailTaskId) || null) : null;

  const isTaskOverdue = (t: Task) =>
    t.status !== 'Hoàn thành' && !!t.dueDate && new Date(t.dueDate) < new Date();

  const getStatusMeta = (t: Task, overdue: boolean): { label: string; cls: string } => {
    if (overdue) return { label: 'Trễ hạn', cls: 'bg-rose-50 text-rose-700 ring-rose-200' };
    if (t.status === 'Hoàn thành') return { label: 'Hoàn thành', cls: 'bg-emerald-50 text-emerald-700 ring-emerald-200' };
    if (t.status === 'Chờ nghiệm thu') return { label: 'Chờ nghiệm thu', cls: 'bg-amber-50 text-amber-800 ring-amber-200' };
    if (t.status === 'Có thắc mắc') return { label: 'Có thắc mắc', cls: 'bg-orange-50 text-orange-700 ring-orange-200' };
    if (t.status === 'Đang làm') return { label: 'Đang làm', cls: 'bg-amber-50 text-amber-700 ring-amber-200' };
    if (!t.status || t.status === 'Chưa làm' || t.status === 'Chờ nhận việc') {
      return { label: 'Chờ nhận việc', cls: 'bg-slate-100 text-slate-600 ring-slate-200' };
    }
    return { label: t.status, cls: 'bg-slate-100 text-slate-600 ring-slate-200' };
  };

  const assignerNameOf = (t: Task) => (t.assignerName ? String(t.assignerName).split('|')[0] : 'Quản lý');
  const assigneeNameOf = (t: Task) => (t.assignedEngineerName ? String(t.assignedEngineerName).split('|')[0] : 'Chưa nhận');

  const dueTimeOf = (t: Task) => {
    const ms = t.dueDate ? new Date(t.dueDate).getTime() : NaN;
    return Number.isNaN(ms) ? Number.MAX_SAFE_INTEGER : ms;
  };

  // Sắp xếp trong từng nhóm dự án; công việc đang highlight luôn đứng đầu
  const sortGroupTasks = (list: Task[], mode: GroupSortMode): Task[] => {
    if (mode === 'status') return list;
    const sorted = [...list].sort((a, b) =>
      mode === 'due'
        ? dueTimeOf(a) - dueTimeOf(b)
        : (a.name || '').localeCompare(b.name || '', 'vi')
    );
    const hi = highlightTaskId ? sorted.findIndex(t => t.id === highlightTaskId) : -1;
    if (hi > 0) {
      const [hit] = sorted.splice(hi, 1);
      sorted.unshift(hit);
    }
    return sorted;
  };

  const renderSearchInput = (heightCls: string, autoFocus = false) => (
    <div className="relative w-full">
      <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 text-[18px] pointer-events-none">
        search
      </span>
      <input
        type="text"
        autoFocus={autoFocus}
        placeholder="Tìm công việc, người giao..."
        value={searchQuery}
        onChange={(e) => setSearchQuery(e.target.value)}
        className={`w-full pl-8 pr-8 ${heightCls} bg-slate-50 hover:bg-slate-100/80 focus:bg-white border border-slate-200 rounded-lg text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-[#002060] focus:border-[#002060] transition-all font-medium`}
      />
      {searchQuery && (
        <button
          type="button"
          onClick={() => setSearchQuery('')}
          className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
          aria-label="Xóa tìm kiếm"
        >
          <span className="material-symbols-outlined text-[16px]">close</span>
        </button>
      )}
    </div>
  );

  // Mở chi tiết công việc (dùng chung cho thẻ đầy đủ và thẻ thu gọn)
  const openTaskDetail = (id: string) => {
    setIsHighlightActive(false);
    setDetailTaskId(id);
  };

  // Việc đang được highlight (từ URL hoặc từ khóa tìm kiếm)
  const isHighlightMatch = (t: Task) => Boolean(
    (highlightTaskId && t.id === highlightTaskId) ||
    (highlightKeyword && (t.name || '').toLowerCase().includes(highlightKeyword))
  );

  const cardBorderOf = (t: Task) => (
    isHighlightMatch(t)
      ? 'highlighted-task-card ring-2 ring-[#002060]/60 border-[#002060]/40'
      : 'border-slate-200 hover:border-slate-300'
  );

  const dueTextOf = (t: Task) => (t.dueDate ? new Date(t.dueDate).toLocaleDateString('vi-VN') : '—');

  // Thẻ đầy đủ (việc nổi bật của nhóm): dự án + trạng thái, tên, phân hệ, khối thông tin có icon, hàng nút dưới
  const renderMobileCard = (t: Task, projectName: string) => {
    const overdue = isTaskOverdue(t);
    const meta = getStatusMeta(t, overdue);
    const latest = getLatestDiscussion(t.notes, t.issue);
    const hasQuestion = t.status === 'Có thắc mắc' || latest?.type === 'question';
    const followers = (t.followerNames || []).filter(Boolean);
    const subtitle = t.sectionName && t.sectionName !== t.name && t.sectionName !== 'Giao việc trực tiếp' ? t.sectionName : '';
    return (
      <div
        key={t.id}
        role="button"
        tabIndex={0}
        onClick={() => openTaskDetail(t.id)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            openTaskDetail(t.id);
          }
        }}
        className={`w-full text-left bg-white rounded-lg border px-3.5 py-3 cursor-pointer active:bg-slate-50 transition-colors ${cardBorderOf(t)}`}
      >
        <div className="flex items-center justify-between gap-3">
          <p className="min-w-0 flex-1 flex items-center gap-1 text-xs text-slate-500">
            <span className="material-symbols-outlined text-[15px] shrink-0">folder</span>
            <span className="truncate">{projectName}</span>
          </p>
          <span className={`shrink-0 px-1.5 py-0.5 rounded text-[11px] font-semibold whitespace-nowrap ${meta.cls}`}>
            {meta.label}
          </span>
        </div>

        <h3 className="mt-2 text-[15px] font-semibold text-slate-900 leading-snug line-clamp-2">{t.name}</h3>
        {subtitle && <p className="mt-0.5 text-xs text-slate-500 truncate">{subtitle}</p>}

        <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2.5 rounded-lg bg-slate-50 px-3 py-2.5 text-xs">
          <div className="min-w-0">
            <dt className="flex items-center gap-1 text-slate-500">
              <span className="material-symbols-outlined text-[14px]">send</span>Giao
            </dt>
            <dd className="truncate font-medium text-slate-800">{assignerNameOf(t)}</dd>
          </div>
          <div className="min-w-0">
            <dt className="flex items-center gap-1 text-slate-500">
              <span className="material-symbols-outlined text-[14px]">person</span>Nhận
            </dt>
            <dd className="truncate font-medium text-slate-800">{assigneeNameOf(t)}</dd>
          </div>
          <div className="min-w-0">
            <dt className="flex items-center gap-1 text-slate-500">
              <span className="material-symbols-outlined text-[14px]">event</span>Hạn
            </dt>
            <dd className={`font-medium ${overdue ? 'text-rose-600' : 'text-slate-800'}`}>{dueTextOf(t)}</dd>
          </div>
          <div className="min-w-0">
            <dt className="flex items-center gap-1 text-slate-500">
              <span className="material-symbols-outlined text-[14px]">visibility</span>Theo dõi
            </dt>
            <dd className="truncate font-medium text-slate-800">{followers.length ? followers.join(', ') : '—'}</dd>
          </div>
        </dl>

        <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
          {t.volume ? (
            <span className="px-2 py-1 rounded-md bg-slate-100 text-[11px] font-semibold text-slate-600 whitespace-nowrap">
              KL: {t.volume} {t.unit || ''}
            </span>
          ) : <span />}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setDiscussionTask(t);
            }}
            className={`h-8 px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1 cursor-pointer ${
              hasQuestion ? 'border-orange-300 bg-orange-50 text-orange-700' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            <span className="material-symbols-outlined text-[15px]">chat</span>
            {hasQuestion ? 'Có thắc mắc' : 'Thắc mắc'}
          </button>
        </div>
      </div>
    );
  };

  // Thẻ thu gọn (các việc còn lại): tên + trạng thái trên một dòng, dự án · hạn · người giao ở dòng dưới
  const renderCompactCard = (t: Task, projectName: string) => {
    const overdue = isTaskOverdue(t);
    const meta = getStatusMeta(t, overdue);
    return (
      <div
        key={t.id}
        role="button"
        tabIndex={0}
        onClick={() => openTaskDetail(t.id)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            openTaskDetail(t.id);
          }
        }}
        className={`w-full text-left bg-white rounded-lg border px-3 py-2.5 cursor-pointer active:bg-slate-50 transition-colors ${cardBorderOf(t)}`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <p className="min-w-0 truncate text-sm font-semibold text-slate-900">{t.name}</p>
          <span className={`shrink-0 px-1.5 py-0.5 rounded text-[11px] font-semibold whitespace-nowrap ${meta.cls}`}>
            {meta.label}
          </span>
        </div>
        <p className={`mt-1 truncate text-xs ${overdue ? 'text-rose-600' : 'text-slate-500'}`}>
          {projectName} · Hạn: {dueTextOf(t)} · Giao: {assignerNameOf(t)}
        </p>
      </div>
    );
  };

  // Bảng gọn cho desktop (giữ nguyên thao tác cũ)
  const renderDesktopTable = (list: Task[]) => (
    <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
      <table className="w-full text-xs text-left border-collapse">
        <thead className="bg-slate-50 text-slate-500 font-bold uppercase text-[10px] border-b border-slate-200 whitespace-nowrap">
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
          {list.map((t, idx) => {
            const meta = getStatusMeta(t, isTaskOverdue(t));
            const isWaiting = t.status === 'Chờ nhận việc' || t.status === 'Chưa làm';
            const isDoing = t.status === 'Đang làm';
            const isAssignee = isUserTaskAssignee(user, t, engineers);
            return (
              <tr key={t.id} className="hover:bg-slate-50/80 transition-colors">
                <td className="py-2 px-3 text-center text-slate-400 font-mono">{idx + 1}</td>
                <td className="py-2 px-3 min-w-0">
                  <button
                    type="button"
                    onClick={() => setDetailTaskId(t.id)}
                    className="text-left font-bold text-slate-800 hover:text-[#002060] line-clamp-2 cursor-pointer"
                  >
                    {t.name}
                  </button>
                  {t.category && <div className="text-[10px] text-slate-400 uppercase mt-0.5">{t.category}</div>}
                </td>
                <td className="py-2 px-3 text-slate-600 truncate max-w-[140px]">{assignerNameOf(t)}</td>
                <td className="py-2 px-3 font-medium text-slate-700 truncate max-w-[140px]">{assigneeNameOf(t)}</td>
                <td className="py-2 px-3 text-right font-mono text-slate-600 whitespace-nowrap">
                  {t.volume ? `${t.volume} ${t.unit || ''}` : '—'}
                </td>
                <td className="py-2 px-3 text-center whitespace-nowrap">
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ring-1 ring-inset ${meta.cls}`}>
                    {meta.label}
                  </span>
                </td>
                <td className="py-2 px-3 text-right whitespace-nowrap">
                  <div className="inline-flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setDiscussionTask(t)}
                      className="px-2 py-1 rounded border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-[11px] font-semibold cursor-pointer"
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
                        onClick={() => handleReportDone(t)}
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
  );

  // Bottom sheet chi tiết công việc (mobile) / hộp thoại (desktop)
  const renderDetailSheet = (t: Task) => {
    const overdue = isTaskOverdue(t);
    const meta = getStatusMeta(t, overdue);
    const proj = projects.find(p => p.code === t.projectCode);
    const isRealProject = Boolean(t.projectCode) && t.projectCode !== 'COMPANY' && t.projectCode !== 'OTHER';
    const isAssignee = isUserTaskAssignee(user, t, engineers);
    const isFollowerOnly = !isAssignee && isUserTaskFollower(user, t, engineers);
    const isWaiting = t.status === 'Chờ nhận việc' || t.status === 'Chưa làm';
    const hasQuestion = t.status === 'Có thắc mắc';
    const isDoing = t.status === 'Đang làm';
    const isWaitingApproval = t.status === 'Chờ nghiệm thu';
    const followers = getTaskFollowerNames(t, engineers);
    const latest = getLatestDiscussion(t.notes, t.issue);
    const canAccept = (isWaiting || hasQuestion) && isAssignee;
    const canReport = isDoing && isAssignee;
    const canApprove = isWaitingApproval && canUserApproveTask(user, t, engineers);

    const openDiscussion = () => {
      setDetailTaskId(null);
      setDiscussionTask(t);
    };

    const row = (label: string, icon: string, value: React.ReactNode, valueCls = 'text-slate-800') => (
      <div key={label} className="flex items-start justify-between gap-3 py-2.5">
        <dt className="flex items-center gap-1.5 text-xs text-slate-500 shrink-0">
          <span className="material-symbols-outlined text-[16px] text-slate-400">{icon}</span>
          {label}
        </dt>
        <dd className={`text-sm font-semibold text-right min-w-0 break-words ${valueCls}`}>{value}</dd>
      </div>
    );

    return (
      <div className="fixed inset-0 z-[70] flex items-end md:items-center justify-center">
        <div className="absolute inset-0 bg-slate-900/40 backdrop-blur-xs" onClick={() => setDetailTaskId(null)} />
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t.name}
          className="relative w-full md:max-w-lg bg-white rounded-t-2xl md:rounded-2xl shadow-xl flex flex-col max-h-[88vh]"
        >
          <div className="md:hidden flex justify-center pt-2">
            <span className="h-1 w-10 rounded-full bg-slate-300" />
          </div>

          <div className="flex items-start gap-3 px-4 pt-2 pb-3 border-b border-slate-100">
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-1 text-[11px] font-semibold text-slate-500 min-w-0">
                <span className="material-symbols-outlined text-[14px] shrink-0">folder</span>
                <span className="truncate">{proj?.name || t.projectName || t.projectCode}</span>
              </p>
              <h2 className="mt-0.5 text-base font-bold text-slate-900 leading-snug">{t.name}</h2>
              {t.sectionName && t.sectionName !== t.name && t.sectionName !== 'Giao việc trực tiếp' && (
                <p className="mt-0.5 text-xs text-slate-500">{t.sectionName}</p>
              )}
              <span className={`mt-2 inline-flex px-2 py-0.5 rounded-full text-[11px] font-semibold ring-1 ring-inset ${meta.cls}`}>
                {meta.label}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setDetailTaskId(null)}
              aria-label="Đóng"
              className="shrink-0 w-8 h-8 rounded-full flex items-center justify-center text-slate-500 hover:bg-slate-100 cursor-pointer"
            >
              <span className="material-symbols-outlined text-[20px]">close</span>
            </button>
          </div>

          <div className="flex-1 overflow-y-auto px-4 py-1">
            <dl className="divide-y divide-slate-100">
              {row('Người giao việc', 'person_add', assignerNameOf(t))}
              {row('Người nhận việc', 'engineering', assigneeNameOf(t), 'text-blue-700')}
              {followers.length > 0 && row('Người theo dõi', 'visibility', followers.join(', '), 'text-teal-700')}
              {t.dueDate && row(
                'Hạn chót',
                'event',
                new Date(t.dueDate).toLocaleDateString('vi-VN'),
                overdue ? 'text-rose-600' : 'text-slate-800'
              )}
              {row('Khối lượng', 'straighten', t.volume ? `${t.volume} ${t.unit || ''}` : 'Việc trực tiếp')}
            </dl>

            {latest && (
              <button
                type="button"
                onClick={openDiscussion}
                className={`mt-2 mb-3 w-full text-left p-3 rounded-xl border cursor-pointer transition-colors ${
                  latest.type === 'question'
                    ? 'bg-orange-50 hover:bg-orange-100 border-orange-200 text-orange-950'
                    : 'bg-blue-50/70 hover:bg-blue-100/70 border-blue-200/60 text-blue-900'
                }`}
              >
                <span className="flex items-center justify-between text-[11px] font-bold mb-0.5">
                  <span>{latest.type === 'question' ? 'Thắc mắc gần nhất' : 'Trao đổi gần nhất'}</span>
                  <span className="text-[10px] underline">Xem trao đổi</span>
                </span>
                <span className="block text-xs font-medium line-clamp-2 italic">
                  "{latest.content || (latest.fileType === 'image' ? 'Đã gửi 1 hình ảnh đính kèm' : (latest.fileName ? `Tệp đính kèm: ${latest.fileName}` : 'Đã đính kèm tệp tin'))}"
                </span>
              </button>
            )}

            {isRealProject && (
              <button
                type="button"
                onClick={() => {
                  setDetailTaskId(null);
                  navigate(`/projects/${encodeURIComponent(t.projectCode)}/tasks?taskId=${encodeURIComponent(t.id)}&highlight=${encodeURIComponent(t.name)}`);
                }}
                className="my-2 w-full h-9 rounded-lg border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <span className="material-symbols-outlined text-[16px]">open_in_new</span>
                Xem trong Tiến độ dự án
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 px-4 pt-3 pb-[max(12px,env(safe-area-inset-bottom))] border-t border-slate-100">
            <button
              type="button"
              onClick={openDiscussion}
              className="h-10 px-3 rounded-xl border border-slate-200 bg-white text-slate-700 text-xs font-bold flex items-center gap-1.5 shrink-0 hover:bg-slate-50 cursor-pointer"
            >
              <span className="material-symbols-outlined text-[16px]">chat</span>
              {isFollowerOnly ? 'Theo dõi & trao đổi' : (hasQuestion ? 'Thắc mắc' : 'Trao đổi')}
            </button>
            {canAccept && (
              <button
                type="button"
                onClick={() => handleAcceptTask(t)}
                className="flex-1 h-10 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <span className="material-symbols-outlined text-[16px]">check</span>
                Nhận việc
              </button>
            )}
            {canReport && (
              <button
                type="button"
                onClick={() => handleReportDone(t)}
                className="flex-1 h-10 rounded-xl bg-[#002060] hover:bg-blue-900 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <span className="material-symbols-outlined text-[16px]">done_all</span>
                Báo cáo hoàn thành
              </button>
            )}
            {canApprove && (
              <button
                type="button"
                onClick={() => handleApproveTask(t)}
                className="flex-1 h-10 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <span className="material-symbols-outlined text-[16px]">verified</span>
                Nghiệm thu
              </button>
            )}
            {isWaitingApproval && !canApprove && (
              <span className="flex-1 text-center text-xs font-semibold text-slate-500">Đang chờ nghiệm thu</span>
            )}
          </div>
        </div>
      </div>
    );
  };

  // Một nhóm dự án: thanh tiêu đề (thu gọn/mở) + thanh sắp xếp + danh sách việc
  const renderGroup = (group: { projectCode: string; projectName: string; tasks: Task[] }, index: number) => {
    const isRealProject = group.projectCode !== 'COMPANY' && group.projectCode !== 'OTHER';
    const hasHighlight = Boolean(highlightTaskId && group.tasks.some(t => t.id === highlightTaskId));
    const explicit = collapsedProjects[group.projectCode];
    const isCollapsed = explicit !== undefined ? explicit : !(index === 0 || hasHighlight);
    const sortMode: GroupSortMode = groupSort[group.projectCode] || 'status';
    const sortOpen = !isCollapsed && sortPanelOpen === group.projectCode;
    const list = sortGroupTasks(group.tasks, sortMode);
    const featured = list.find(t => isHighlightMatch(t)) || list[0];
    const rest = featured ? list.filter(t => t !== featured) : [];

    return (
      <section key={group.projectCode} className="space-y-2">
        <div className="flex items-center gap-1 bg-white border border-slate-200 rounded-xl pr-1.5 pl-1 py-1">
          <button
            type="button"
            onClick={() => toggleProjectCollapse(group.projectCode, isCollapsed)}
            aria-expanded={!isCollapsed}
            className="flex-1 min-w-0 flex items-center gap-2 px-2 py-1.5 rounded-lg text-left hover:bg-slate-50 cursor-pointer"
          >
            <span className="material-symbols-outlined text-[18px] text-[#002060] shrink-0">
              {isRealProject ? 'folder' : 'flash_on'}
            </span>
            <h2 className="min-w-0 truncate text-sm font-bold text-slate-900" title={group.projectName}>
              {group.projectName}
            </h2>
            <span className="shrink-0 text-xs font-semibold text-slate-500">({group.tasks.length})</span>
            <span className={`material-symbols-outlined ml-auto text-[20px] text-slate-400 shrink-0 transition-transform duration-200 ${isCollapsed ? '' : 'rotate-90'}`}>
              chevron_right
            </span>
          </button>
          {!isCollapsed && (
            <button
              type="button"
              onClick={() => setSortPanelOpen(prev => (prev === group.projectCode ? null : group.projectCode))}
              aria-expanded={sortOpen}
              className={`shrink-0 h-7 px-2 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors ${
                sortOpen ? 'bg-blue-50 text-[#002060]' : 'text-slate-500 hover:bg-slate-100'
              }`}
            >
              <span className="material-symbols-outlined text-[15px]">tune</span>
              <span className="sm:hidden">Sắp xếp</span>
              <span className="hidden sm:inline">Lọc &amp; Sắp xếp</span>
            </button>
          )}
        </div>

        {sortOpen && (
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar px-0.5">
            <span className="shrink-0 text-[11px] font-semibold text-slate-500">Sắp xếp:</span>
            {SORT_OPTIONS.map(opt => (
              <button
                key={opt.key}
                type="button"
                onClick={() => setGroupSort(prev => ({ ...prev, [group.projectCode]: opt.key }))}
                className={`shrink-0 h-7 px-2.5 rounded-full border text-[11px] font-bold cursor-pointer transition-colors ${
                  sortMode === opt.key
                    ? 'bg-[#002060] border-[#002060] text-white'
                    : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        )}

        {!isCollapsed && (
          <>
            <div className="md:hidden space-y-2">
              {featured && renderMobileCard(featured, group.projectName)}
              {rest.length > 0 && (
                <div className="space-y-2 pt-1">
                  <p className="px-0.5 text-[11px] font-bold uppercase tracking-wide text-slate-500">
                    Các công việc khác ({rest.length})
                  </p>
                  {rest.map(t => renderCompactCard(t, group.projectName))}
                </div>
              )}
            </div>
            <div className="hidden md:block">
              {renderDesktopTable(list)}
            </div>
          </>
        )}
      </section>
    );
  };

  return (
    <div className="flex flex-col h-full bg-slate-50 w-full overflow-hidden">
      {/* ── Header: menu · breadcrumb · tìm kiếm (chừa chỗ bên phải cho chuông thông báo nổi) ── */}
      <header
        className="bg-white border-b border-slate-200 shrink-0 relative z-50 no-drag-region electron-no-drag"
        style={{ WebkitAppRegion: 'no-drag' } as any}
      >
        <div className="flex items-center gap-2 h-14 md:h-12 px-3 md:px-4 pr-14 md:pr-20">
          <MobileMenuTrigger />
          <span className="w-1 h-5 rounded-full bg-[#002060] shrink-0" aria-hidden="true" />
          <nav className="flex items-center gap-1.5 min-w-0 flex-1 text-sm" aria-label="Vị trí hiện tại">
            <span className="page-title text-[11px] font-extrabold tracking-wider uppercase text-slate-500 shrink-0">
              Công việc
            </span>
            <span className="material-symbols-outlined text-[13px] text-slate-400 shrink-0 select-none">chevron_right</span>
            <h1 className="font-bold text-slate-900 truncate">{pageTitle}</h1>
          </nav>
          <div className="hidden md:block w-64 lg:w-80 shrink-0">
            {renderSearchInput('h-9')}
          </div>
        </div>
        <div className="md:hidden flex items-center gap-2 px-3 py-2.5 bg-white border-b border-slate-200">
          <div className="min-w-0 flex-1">{renderSearchInput('h-10')}</div>
          <button
            type="button"
            onClick={() => setIsFilterOpen(v => !v)}
            aria-expanded={isFilterOpen}
            className={`shrink-0 h-10 px-3 rounded-lg border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
              isFilterOpen || statusFilter !== 'all' || filterProjectCode !== 'all'
                ? 'border-[#002060] bg-blue-50 text-[#002060]'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            <span className="material-symbols-outlined text-[18px]">tune</span>
            Lọc
          </button>
        </div>
      </header>

      {/* ── Thanh lọc ngang: dự án + trạng thái (cuộn ngang) ── */}
      <div className={`bg-white border-b border-slate-200 shrink-0 overflow-hidden ${isFilterOpen ? '' : 'hidden'} md:block`}>
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar px-3 md:px-4 pt-2.5 pb-5 -mb-3">
          {category === 'project' && (
            <div className="shrink-0 flex items-center gap-1 h-8 pl-3 pr-1 rounded-full border border-slate-200 bg-slate-50 max-w-[75vw] md:max-w-xs">
              <span className="text-[11px] font-semibold text-slate-500 shrink-0">Dự án:</span>
              <div className="min-w-0 flex-1">
                <CustomSelect
                  value={filterProjectCode}
                  onChange={(e) => setFilterProjectCode(e.target.value)}
                  searchable={true}
                  className="w-full h-7 text-xs font-bold bg-transparent border-0 shadow-none rounded-full cursor-pointer"
                >
                  <option value="all">Tất cả dự án ({myProjects.length})</option>
                  {myProjects.map((p) => (
                    <option key={p.id} value={p.code}>{p.name}</option>
                  ))}
                </CustomSelect>
              </div>
            </div>
          )}
          {STATUS_CHIPS.map((c) => (
            <button
              key={c.key}
              type="button"
              onClick={() => setStatusFilter(c.key)}
              aria-pressed={statusFilter === c.key}
              className={`shrink-0 h-8 px-3 rounded-full border text-xs font-bold whitespace-nowrap inline-flex items-center gap-1 cursor-pointer transition-colors ${
                statusFilter === c.key ? c.active : c.idle
              }`}
            >
              {c.label}
              <span className="tabular-nums opacity-80">({chipCounts[c.key]})</span>
            </button>
          ))}
        </div>
      </div>

      {/* ── Danh sách nhóm theo dự án ── */}
      <main className="flex-1 min-h-0 overflow-y-auto custom-scrollbar">
        <div className="max-w-6xl mx-auto w-full px-3 md:px-4 pt-3 pb-24 space-y-3">
          {displayedTasks.length === 0 ? (
            <div className="py-14 px-6 text-center bg-white rounded-xl border border-dashed border-slate-300 flex flex-col items-center gap-2">
              <span className="material-symbols-outlined text-4xl text-slate-300">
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
            <>
              {tasksByProject.map((group, index) => renderGroup(group, index))}
              <p className="pt-1 text-center text-[11px] text-slate-500">
                Đang hiển thị <span className="font-bold text-slate-700">{displayedTasks.length}/{myCategoryTasks.length}</span> việc · Chạm vào việc để mở chi tiết
              </p>
            </>
          )}
        </div>
      </main>

      {/* ── Nút tạo công việc nổi (chỉ người có quyền giao việc) ── */}
      {canCreateTask && (
        <button
          type="button"
          onClick={() => navigate(`/task-assignment?tab=${category === 'direct' ? 'direct' : 'project_tasks'}`)}
          aria-label="Tạo công việc mới"
          title="Tạo công việc mới"
          className="fixed right-4 bottom-4 z-40 w-[52px] h-[52px] rounded-full bg-[#1D4ED8] hover:bg-blue-800 text-white shadow-lg shadow-blue-900/30 flex items-center justify-center active:scale-95 transition-transform cursor-pointer"
        >
          <span className="material-symbols-outlined text-[26px]">add</span>
        </button>
      )}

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

      {/* Chi tiết công việc */}
      {detailTask && renderDetailSheet(detailTask)}

      <Toast show={toastState.show} message={toastState.message} type={toastState.type} />
    </div>
  );
};
