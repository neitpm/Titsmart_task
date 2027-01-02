import { printCurrentView } from '../utils/nativeFileUtils';
import React, { useState, useEffect, useRef } from 'react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid, Cell } from 'recharts';
import { useSearchParams } from 'react-router-dom';
import { StatusDot, InfoText } from '@/components/common/StatusDot';
import { MobileMenuTrigger } from '../components/common/MobileMenuTrigger';
import { useRealtimeStore } from '../services/realtimeStore';
import { useAuthStore, isSystemAdmin, isCompanyAdmin, isDirector, hasPermission } from '../services/authStore';
import { api } from '../services/apiSupabase';
import { supabase } from '../lib/supabase';
import { uploadAttachment } from '../utils/fileUploadHelper';
import { reverseGeocodeCoords } from '../utils/geoHelper';
import { stampAttendanceWatermark } from '../utils/attendanceWatermark';
import { Modal } from '../components/common/Modal';
import { ConfirmModal } from '../components/common/ConfirmModal';
import { CustomSelect } from '../components/common/CustomSelect';
import { RowActionMenu } from '../components/common/RowActionMenu';
import { useTableDisplay, TablePaginationFooter } from '../components/common/TablePagination';
import { Toast } from '../components/common/Toast';
import { TabOverview } from '../components/common/TabOverview';
import { AttendanceOverviewTab } from '../components/attendance/AttendanceOverviewTab';
import { ImportExportDropdown } from '../components/common/ImportExportDropdown';
import * as XLSX from 'xlsx';
import { exportToStyledExcel } from '../utils/excelExportUtils';
import { exportMonthlyAttendanceTitsmart } from '../utils/exportMonthlyAttendance';
import { saveWorkbookFile } from '../utils/nativeFileUtils';
import { calculateYearLeaveAccrual, YearLeaveBalanceSummary } from '../utils/leaveAccrualRules';
import { isHighestLevelPerson, isTechnicalAdminUser, getHighestRankLeader, getUserRankLevel } from '../utils/taskPermission';

import { 
  LeaveRequest, 
  LeaveType, 
  AttendanceAdjustmentRequest, 
  AttendanceAdjustmentType,
  AttendanceConfig,
  DEFAULT_ATTENDANCE_CONFIG,
  WorkShift,
  AttendanceGpsLocation,
  ProjectStation,
  WorkLocationType
} from '../types';
import { 
  findNearestLocation, 
  formatDistance, 
  getGoogleMapsLink, 
  evaluateShiftStatus, 
  suggestBestShift,
  calculateDistanceMeters,
  buildCheckInPoints,
  suggestCheckInPoint
} from '../utils/attendanceUtils';
import { AttendanceConfigModal } from '../components/attendance/AttendanceConfigModal';
import { GpsMiniMap } from '../components/attendance/GpsMiniMap';
import { MonthlyPayrollTab } from '../components/payroll/MonthlyPayrollTab';
import { PullToRefresh } from '../components/common/PullToRefresh';
import { useUIStore } from '../services/uiStore';
import { ViewModeToolbar, resolveViewMode, AppViewMode } from '../components/common/ViewModeToolbar';
import { StatusKanbanBoard } from '../components/common/StatusKanbanBoard';
import { useTableColumnResize } from '../services/useTableColumnResize';
import { ColumnResizeHandle } from '../components/common/ColumnResizeHandle';
import { Capacitor } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';

interface AttendanceLog {
  id: string;
  userId: string;
  userName: string;
  projectId?: string;
  projectName?: string;
  stationId?: string | null; // Trạm đã chấm công; null = vị trí chính của dự án
  stationName?: string | null;
  checkInTime: string;
  checkOutTime?: string;
  checkInImage?: string;
  checkOutImage?: string;
  notes?: string;
  createdAt?: string;

  // Ca làm việc & Loại chấm công
  attendanceType?: 'time' | 'shift';
  workLocationType?: WorkLocationType;
  shiftId?: string;
  shiftName?: string;
  shiftStatus?: 'on_time' | 'late' | 'early' | 'normal';
  shiftLateMinutes?: number;

  // Định vị GPS khi Check-in
  checkInLat?: number;
  checkInLng?: number;
  checkInLocationName?: string;
  checkInAccuracyMeters?: number | null;
  checkInDistanceMeters?: number;
  checkInWithinRadius?: boolean;
  matchedBy?: 'center' | 'station' | null;

  // Định vị GPS khi Check-out
  checkOutLat?: number;
  checkOutLng?: number;
  checkOutLocationName?: string;
  checkOutDistanceMeters?: number;
  checkOutWithinRadius?: boolean;
}

const formatDateTime = (iso: string) => {
  try {
    return new Date(iso).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' });
  } catch { return iso; }
};

const formatTime = (iso: string) => {
  try { return new Date(iso).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }); } catch { return iso; }
};

const formatDate = (iso: string) => {
  try { return new Date(iso).toLocaleDateString('vi-VN'); } catch { return iso; }
};

const normalizeStr = (s: any): string => {
  return String(s || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/\s+/g, ' ');
};

const getDuration = (checkIn: string, checkOut?: string) => {
  if (!checkOut) return '—';
  const ms = new Date(checkOut).getTime() - new Date(checkIn).getTime();
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  return `${h}h ${m}m`;
};

// In-memory persistent cache across tab and route navigation
let cachedLogs: AttendanceLog[] = [];
let cachedLeaves: LeaveRequest[] = [];
let cachedAdjustments: AttendanceAdjustmentRequest[] = [];
let cachedUserId: string | null = null;
let hasFetchedAttendanceData = false;

export const clearCachedAttendance = () => {
  cachedLogs = [];
  cachedLeaves = [];
  cachedAdjustments = [];
  cachedUserId = null;
  hasFetchedAttendanceData = false;
  try {
    localStorage.removeItem('titsmart_attendance_logs');
    localStorage.removeItem('titsmart_leave_requests');
    localStorage.removeItem('titsmart_attendance_adjustments');
  } catch {}
};

export const AttendancePage: React.FC = () => {
  const { user } = useAuthStore();
  const [searchParams] = useSearchParams();
  const projects = useRealtimeStore(state => state.projects);
  const updateProject = useRealtimeStore(state => state.updateProject);
  const engineers = useRealtimeStore(state => state.engineers);
  const notifications = useRealtimeStore(state => state.notifications);
  const addNotification = useRealtimeStore(state => state.addNotification);
  const lastHandledNotifIdRef = useRef<string | null>(null);
  const latestNotif = notifications[0];

  const isAdmin = isCompanyAdmin(user) || isDirector(user) || isHighestLevelPerson(user) || getUserRankLevel(user) <= 2 || hasPermission(user, 'APPROVE_LEAVE_STEP1' as any) || hasPermission(user, 'APPROVE_LEAVE_FINAL' as any);
  const businessEngineers = React.useMemo(
    () => (engineers || []).filter((eng) => !isTechnicalAdminUser(eng)),
    [engineers]
  );

  const [mainTab, setMainTab] = useState<'overview' | 'attendance' | 'leave' | 'adjustment'>('attendance');
  const [attendanceSubTab, setAttendanceSubTab] = useState<'timesheet' | 'logs'>('timesheet');
  const isOpsErp = useUIStore(s => s.appThemeMode) === 'ops_erp';
  const [highlightLeaveId, setHighlightLeaveId] = useState<string | null>(null);
  const [isHighlightActive, setIsHighlightActive] = useState<boolean>(false);
  const [logs, setLogs] = useState<AttendanceLog[]>(cachedLogs);
  const [loading, setLoading] = useState(!hasFetchedAttendanceData && cachedLogs.length === 0);
  const [selectedProject, setSelectedProject] = useState('');
  const [projectStations, setProjectStations] = useState<ProjectStation[]>([]);
  const [isLoadingStations, setIsLoadingStations] = useState(false);
  // null = tự chọn điểm gần nhất theo GPS; '' = vị trí chính; còn lại = id trạm do nhân viên chọn
  const [pickedStationId, setPickedStationId] = useState<string | null>(null);
  const [notes, setNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [tab, setTab] = useState<'my' | 'all'>('my');
  const canViewAll = isHighestLevelPerson(user) || (user?.permissions || []).includes('VIEW_ALL_ATTENDANCE' as any);
  const [reviewAdj, setReviewAdj] = useState<any>(null);
  const [reviewAdjStep, setReviewAdjStep] = useState<1 | 2>(1);
  const [deleteAdjId, setDeleteAdjId] = useState<string | null>(null);
  const [isGpsScanning, setIsGpsScanning] = useState(false);
  const [gpsData, setGpsData] = useState<any>(null);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [deleteLeaveId, setDeleteLeaveId] = useState<string | null>(null);
  const [selectedShiftId, setSelectedShiftId] = useState<string>('');
  const [workLocationType, setWorkLocationType] = useState<'office' | 'field' | 'remote'>('office');
  const [overviewDateFrom, setOverviewDateFrom] = useState('');
  const [overviewDateTo, setOverviewDateTo] = useState('');
  const [filterDateFrom, setFilterDateFrom] = useState('');
  const [showLogsFilterPopover, setShowLogsFilterPopover] = useState(false);
  const [showLeaveFilterPopover, setShowLeaveFilterPopover] = useState(false);
  const [showAdjFilterPopover, setShowAdjFilterPopover] = useState(false);
  const [filterAdjStatus, setFilterAdjStatus] = useState('all');
  const [filterLeaveStatus, setFilterLeaveStatus] = useState('all');
  const [filterLeaveType, setFilterLeaveType] = useState('all');
  const [filterLogType, setFilterLogType] = useState('all');
  const [filterLogProject, setFilterLogProject] = useState('all');
  const [filterDateTo, setFilterDateTo] = useState('');
  const [filterUser, setFilterUser] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const deferredSearchQuery = React.useDeferredValue(searchQuery);
  const [isAttendanceFilterSheetOpen, setIsAttendanceFilterSheetOpen] = useState(false);
  const [checkInImage, setCheckInImage] = useState<string | null>(null);
  const [viewImage, setViewImage] = useState<string | null>(null);
  const [viewLogMeta, setViewLogMeta] = useState<AttendanceLog | null>(null);
  const [showCheckInModal, setShowCheckInModal] = useState(false);

  // Cấu hình hình thức chấm công (Admin Setup)
  const [attendanceConfig, setAttendanceConfig] = useState<AttendanceConfig>(DEFAULT_ATTENDANCE_CONFIG);
  const [showConfigModal, setShowConfigModal] = useState(false);

  // State cho Xin nghỉ phép (khởi tạo từ cache)
  const [leaves, setLeaves] = useState<LeaveRequest[]>(cachedLeaves);
  const [leaveSearchQuery, setLeaveSearchQuery] = useState('');
  const [leaveFilterDateFrom, setLeaveFilterDateFrom] = useState('');
  const [leaveFilterDateTo, setLeaveFilterDateTo] = useState('');
  const [leaveSelectedYear, setLeaveSelectedYear] = useState<number>(new Date().getFullYear());
  const [leaveSelectedUser, setLeaveSelectedUser] = useState<string>('me');
  const [leavesLoading, setLeavesLoading] = useState(!hasFetchedAttendanceData && cachedLeaves.length === 0);
  const [showLeaveModal, setShowLeaveModal] = useState(false);
  const [editingLeave, setEditingLeave] = useState<LeaveRequest | null>(null);
  const [leaveType, setLeaveType] = useState<LeaveType>('Nghỉ phép năm');
  const [leaveDurationType, setLeaveDurationType] = useState<'FULL_DAY' | 'HALF_DAY'>('FULL_DAY');
  const [leaveStartDate, setLeaveStartDate] = useState(new Date().toISOString().split('T')[0]);
  const [leaveEndDate, setLeaveEndDate] = useState(new Date().toISOString().split('T')[0]);
  const [leaveSession, setLeaveSession] = useState<'ALL_DAY' | 'MORNING' | 'AFTERNOON'>('ALL_DAY');
  const [leaveReason, setLeaveReason] = useState('');
  const [step1ReviewerId, setStep1ReviewerId] = useState('');
  const [step2ReviewerId, setStep2ReviewerId] = useState('');
  const [followerIds, setFollowerIds] = useState<string[]>([]);
  const [modalError, setModalError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ show: boolean; message: string; type: 'success' | 'warning' | 'info' | 'error' }>({ show: false, message: '', type: 'info' });
  const [reviewAdjNote, setReviewAdjNote] = useState('');

  // State cho Chấm công bù
  const [adjustments, setAdjustments] = useState<AttendanceAdjustmentRequest[]>(cachedAdjustments);
  const [adjSearchQuery, setAdjSearchQuery] = useState('');
  const [adjFilterDateFrom, setAdjFilterDateFrom] = useState('');
  const [adjFilterDateTo, setAdjFilterDateTo] = useState('');
  const [adjTypeFilter, setAdjTypeFilter] = useState<string>('');
  const [showAdjModal, setShowAdjModal] = useState(false);
  const [editingAdj, setEditingAdj] = useState<AttendanceAdjustmentRequest | null>(null);
  const [adjType, setAdjType] = useState<AttendanceAdjustmentType>('Bù vào ca');
  const [adjDate, setAdjDate] = useState(new Date().toISOString().split('T')[0]);
  const [adjInTime, setAdjInTime] = useState('08:00');
  const [adjOutTime, setAdjOutTime] = useState('17:30');
  const [adjProject, setAdjProject] = useState('');
  const [adjReason, setAdjReason] = useState('');
  const [adjStep1ReviewerId, setAdjStep1ReviewerId] = useState('');
  const [adjStep2ReviewerId, setAdjStep2ReviewerId] = useState('');
  const [adjFollowerIds, setAdjFollowerIds] = useState<string[]>([]);

  const fetchLogs = async (forceShowSpinner = false) => {
    if (forceShowSpinner || (!hasFetchedAttendanceData && cachedLogs.length === 0)) {
      setLoading(true);
    }
    try {
      if (cachedLogs.length === 0) {
        const local = localStorage.getItem('titsmart_attendance_logs');
        if (local) {
          try {
            const parsed = JSON.parse(local);
            if (Array.isArray(parsed) && parsed.length > 0) {
              cachedLogs = parsed;
              setLogs(parsed);
            }
          } catch {}
        }
      }

      const data = await api.attendance.getAll();
      if (Array.isArray(data)) {
        cachedLogs = data;
        setLogs(data);
        try {
          localStorage.setItem('titsmart_attendance_logs', JSON.stringify(data.slice(0, 100)));
        } catch {}
      }
    } catch (e) {
      console.error('Failed to fetch attendance logs', e);
    } finally {
      setLoading(false);
    }
  };

  const fetchLeaves = async (forceShowSpinner = false) => {
    if (forceShowSpinner || (!hasFetchedAttendanceData && cachedLeaves.length === 0)) {
      setLeavesLoading(true);
    }
    try {
      if (cachedLeaves.length === 0) {
        const local = localStorage.getItem('titsmart_leave_requests');
        if (local) {
          try {
            const parsed = JSON.parse(local);
            if (Array.isArray(parsed) && parsed.length > 0) {
              cachedLeaves = parsed;
              setLeaves(parsed);
            }
          } catch {}
        }
      }

      const data = await api.leaves.getAll();
      if (Array.isArray(data)) {
        cachedLeaves = data;
        setLeaves(data);
        try {
          localStorage.setItem('titsmart_leave_requests', JSON.stringify(data.slice(0, 100)));
        } catch {}
      }
      hasFetchedAttendanceData = true;
    } catch (e) {
      console.error('Failed to fetch leave requests', e);
    } finally {
      setLeavesLoading(false);
    }
  };

  const fetchAdjustments = async () => {
    try {
      const raw = localStorage.getItem('titsmart_attendance_adjustments');
      let localList: AttendanceAdjustmentRequest[] = [];
      if (raw) {
        try {
          localList = JSON.parse(raw);
          if (localList.length > 0 && adjustments.length === 0) {
            setAdjustments(localList);
            cachedAdjustments = localList;
          }
        } catch { /* ignore */ }
      }

      const remote = await api.adjustments.getAll();
      if (remote && remote.length > 0) {
        cachedAdjustments = remote;
        setAdjustments(remote);
        localStorage.setItem('titsmart_attendance_adjustments', JSON.stringify(remote));
      } else if (localList.length > 0) {
        for (const item of localList) {
          try {
            await api.adjustments.create(item);
          } catch (mErr) {
            console.warn('[Adjustments] Migration failed for item:', item, mErr);
          }
        }
        const synced = await api.adjustments.getAll();
        if (synced && synced.length > 0) {
          cachedAdjustments = synced;
          setAdjustments(synced);
          localStorage.setItem('titsmart_attendance_adjustments', JSON.stringify(synced));
        }
      } else {
        cachedAdjustments = [];
        setAdjustments([]);
        localStorage.setItem('titsmart_attendance_adjustments', JSON.stringify([]));
      }
    } catch (e) {
      console.error('Failed to fetch adjustments', e);
    }
  };

  const saveAdjustments = (data: AttendanceAdjustmentRequest[]) => {
    cachedAdjustments = data;
    setAdjustments(data);
    localStorage.setItem('titsmart_attendance_adjustments', JSON.stringify(data));
  };

  const fetchAttendanceConfig = async () => {
    try {
      const cfg = await api.attendance.getConfig();
      setAttendanceConfig(cfg);
    } catch (e) {
      console.warn('[AttendanceConfig] Lỗi tải cấu hình:', e);
    }
  };

  const handleSaveAttendanceConfig = async (newConfig: AttendanceConfig) => {
    try {
      const saved = await api.attendance.saveConfig(newConfig, user?.name || user?.username || 'Admin');
      setAttendanceConfig(saved);
      setShowConfigModal(false);
      showToast('Đã lưu cấu hình hình thức chấm công!', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Lỗi khi lưu cấu hình', 'error');
    }
  };

  // Tự động đồng bộ và nạp lại đơn từ tức thì khi nhận được thông báo liên quan đến nghỉ phép / chấm công
  useEffect(() => {
    if (!latestNotif || latestNotif.id === lastHandledNotifIdRef.current) return;
    lastHandledNotifIdRef.current = latestNotif.id;

    const type = String(latestNotif.type || '').toLowerCase();
    const title = String(latestNotif.title || '').toLowerCase();
    const link = String(latestNotif.link || '').toLowerCase();

    if (type.includes('leave') || title.includes('nghỉ phép') || link.includes('tab=leave')) {
      fetchLeaves(false);
    }
    if (type.includes('adj') || title.includes('chấm công') || link.includes('adjustment')) {
      fetchAdjustments();
      fetchLogs(false);
    }
  }, [latestNotif]);
  // Column widths for Attendance Logs Table
  const defaultAttendanceColWidths = React.useMemo(() => ({
    col_user: 145,
    col_shift: 135,
    col_time: 120,
    col_gps: 160,
    col_project: 135,
    col_notes: 135,
    col_image: 65,
    col_status: 52,
  }), []);

  const { widths: colWidths, startResize: startColResize } = useTableColumnResize({
    tableId: 'table_attendance_logs_v2',
    defaultWidths: defaultAttendanceColWidths,
  });

  const defaultLeaveColWidths = React.useMemo(() => ({
    col_emp: 135,
    col_type: 105,
    col_date_range: 140,
    col_days: 60,
    col_reason: 195,
    col_follower: 115,
    col_status: 105,
    col_mgr: 115,
    col_director: 115,
    col_actions: 48,
  }), []);

  const { widths: leaveColWidths, startResize: startLeaveResize } = useTableColumnResize({
    tableId: 'table_leave_requests_v2',
    defaultWidths: defaultLeaveColWidths,
  });

  const showToast = (message: string, type: 'success' | 'warning' | 'info' | 'error' = 'info') => {
    setToast({ show: true, message, type });
    setTimeout(() => setToast(prev => ({ ...prev, show: false })), 3500);
  };

  const [reviewLeave, setReviewLeave] = useState<LeaveRequest | null>(null);
  const [reviewStep, setReviewStep] = useState<1 | 2>(1);
  const [reviewAction, setReviewAction] = useState<'APPROVE' | 'REJECT'>('APPROVE');
  const [reviewNote, setReviewNote] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const [showAttachMenu, setShowAttachMenu] = useState(false);

  // Người có cấp bậc cao nhất trong công ty (Cấp 1 - Ban Giám Đốc)
  const highestLeader = React.useMemo(() => {
    return getHighestRankLeader(engineers);
  }, [engineers]);

  const highestRankDisplayName = highestLeader?.name || 'Ban Giám Đốc';

  const getStep2ReviewerDisplayName = (name?: string | null) => {
    if (!name) return highestRankDisplayName;
    const nLow = name.trim().toLowerCase();
    // Nếu dữ liệu cũ lưu tên tài khoản kỹ thuật admin -> hiển thị đại diện Ban Giám Đốc
    if (nLow === 'admin' || nLow === 'quản trị viên' || nLow === 'quản trị' || nLow === 'administrator') {
      return highestRankDisplayName;
    }
    return name;
  };

  // Danh sách Người duyệt Cấp 2 (Quản lý / Chỉ huy trưởng: Cấp 2 hoặc APPROVE_LEAVE_STEP1)
  const step1Reviewers = React.useMemo(() => {
    return engineers.filter(eng => {
      if (eng.id === user?.id || eng.isLocked || (eng as any).is_locked) return false;
      if (isTechnicalAdminUser(eng)) return false;
      const rank = getUserRankLevel(eng);
      return rank === 2 || (eng.permissions || []).includes('APPROVE_LEAVE_STEP1' as any);
    });
  }, [engineers, user]);

  // Danh sách Người duyệt Cấp 1 (Ban Giám Đốc: Cấp 1 hoặc APPROVE_LEAVE_FINAL)
  const step2Reviewers = React.useMemo(() => {
    return engineers.filter(eng => {
      if (eng.id === user?.id || eng.isLocked || (eng as any).is_locked) return false;
      if (isTechnicalAdminUser(eng)) return false;
      const rank = getUserRankLevel(eng);
      return rank === 1 || (eng.permissions || []).includes('APPROVE_LEAVE_FINAL' as any);
    });
  }, [engineers, user]);

  // Kiểm tra quyền duyệt Đơn nghỉ phép đảm bảo bảo mật và phân quyền chính xác theo Cấp
  const checkCanReviewLeave = (l: LeaveRequest) => {
    if (!user) return { canReviewStep1: false, canReviewStep2: false };

    // 1. Không bao giờ cho phép tự duyệt đơn của chính mình
    const isApplicant = user.id === l.userId || user.name === l.userName || (user.username && user.username === l.userName);
    if (isApplicant) return { canReviewStep1: false, canReviewStep2: false };

    // 2. Kiểm tra nếu là Người theo dõi (Follower) -> Chỉ theo dõi, không có quyền duyệt
    // trừ khi chính người đó được chỉ định đích danh là step1Reviewer hoặc step2Reviewer
    const isFollower = (
      (Array.isArray(l.followerIds) && l.followerIds.includes(user.id)) ||
      (Array.isArray(l.followerNames) && (
        l.followerNames.includes(user.name) || 
        l.followerNames.some((f: string) => f.toLowerCase() === (user.name || '').toLowerCase() || f.toLowerCase() === (user.username || '').toLowerCase())
      ))
    );

    if (!l || !user) return false;
    const isDesignatedStep1 = Boolean(l.step1ReviewerId && (user.id === l.step1ReviewerId || user.name === l.step1ReviewerName));
    const isDesignatedStep2 = Boolean(l.step2ReviewerId && (user.id === l.step2ReviewerId || user.name === l.step2ReviewerName));

    const isLevel1 = getUserRankLevel(user) === 1 || isHighestLevelPerson(user);
    const isLevel2 = getUserRankLevel(user) === 2 || (user.permissions || []).includes('APPROVE_LEAVE_STEP1' as any);

    // Quyền Quản lý duyệt (Step 1 - Cấp 2)
    let canReviewStep1 = false;
    if (l.status === 'PENDING_STEP1' || (l.status === 'PENDING' && l.step1ReviewerId)) {
      if (isDesignatedStep1) {
        canReviewStep1 = true;
      } else if (!l.step1ReviewerId) {
        if (isLevel1 || (!isFollower && isLevel2)) {
          canReviewStep1 = true;
        }
      } else if (isLevel1) {
        canReviewStep1 = true;
      }
    }

    // Quyền Lãnh đạo duyệt (Step 2 - Cấp 1)
    let canReviewStep2 = false;
    if (l.status === 'APPROVED_STEP1' || (l.status === 'PENDING' && !l.step1ReviewerId)) {
      if (isDesignatedStep2) {
        canReviewStep2 = true;
      } else if (isLevel1) {
        canReviewStep2 = true;
      }
    }

    return { canReviewStep1, canReviewStep2 };
  };

  // Kiểm tra quyền duyệt Chấm công bù theo Cấp
  const checkCanReviewAdj = (adj: AttendanceAdjustmentRequest) => {
    if (!user) return { canReview1: false, canReview2: false };

    // Không tự duyệt đơn chấm công bù của mình
    if (user.id === adj.userId || user.name === adj.userName) {
      return { canReview1: false, canReview2: false };
    }

    const isDesignated1 = Boolean(adj.step1ReviewerId && (user.id === adj.step1ReviewerId || user.name === adj.step1ReviewerName));
    const isDesignated2 = Boolean(adj.step2ReviewerId && (user.id === adj.step2ReviewerId || user.name === adj.step2ReviewerName));

    const isLevel1 = getUserRankLevel(user) === 1 || isHighestLevelPerson(user);
    const isLevel2 = getUserRankLevel(user) === 2 || (user.permissions || []).includes('APPROVE_LEAVE_STEP1' as any);

    let canReview1 = false;
    if (adj.status === 'PENDING_STEP1' || (adj.status === 'PENDING' && adj.step1ReviewerId)) {
      if (isDesignated1) {
        canReview1 = true;
      } else if (!adj.step1ReviewerId) {
        if (isLevel1 || isLevel2) {
          canReview1 = true;
        }
      } else if (isLevel1) {
        canReview1 = true;
      }
    }

    let canReview2 = false;
    if (adj.status === 'APPROVED_STEP1' || (adj.status === 'PENDING' && !adj.step1ReviewerId)) {
      if (isDesignated2) {
        canReview2 = true;
      } else if (isLevel1) {
        canReview2 = true;
      }
    }

    return { canReview1, canReview2 };
  };

  useEffect(() => {
    const rawTab = searchParams.get('tab');
    const tabParam = searchParams.get('mainTab') || (rawTab && rawTab !== 'all' ? rawTab : null);
    const viewParam =
      searchParams.get('view') ||
      searchParams.get('type') ||
      searchParams.get('scope') ||
      (rawTab === 'all' ? 'all' : null);
    const leaveIdParam = searchParams.get('leaveId') || searchParams.get('id');
    const highlightParam = searchParams.get('highlight');

    if (tabParam === 'adjustment' || tabParam === 'adjustments' || tabParam === 'cham-cong-bu') {
      setMainTab('adjustment');
    } else if (tabParam === 'leave' || tabParam === 'leaves' || (!tabParam && (leaveIdParam || highlightParam))) {
      setMainTab('leave');
      if (leaveIdParam) {
        setHighlightLeaveId(leaveIdParam);
        setIsHighlightActive(true);
      }
    } else if (tabParam === 'payroll' || tabParam === 'salary' || tabParam === 'bang-luong') {
      setMainTab('attendance');
      setAttendanceSubTab('timesheet');
    } else if (tabParam === 'logs' || tabParam === 'nhat-ky') {
      setMainTab('attendance');
      setAttendanceSubTab('logs');
    } else if (tabParam === 'overview') {
      setMainTab('overview');
    } else if (tabParam === 'attendance') {
      setMainTab('attendance');
      const subParam = searchParams.get('sub');
      setAttendanceSubTab(subParam === 'logs' ? 'logs' : 'timesheet');
    }

    if ((viewParam === 'all' || viewParam === 'tat-ca') && canViewAll) {
      setTab('all');
    } else {
      setTab('my');
    }
  }, [searchParams, canViewAll]);

  useEffect(() => {
    if (!canViewAll && tab !== 'my') {
      setTab('my');
    }
  }, [canViewAll, tab]);

  useEffect(() => {
    if (isHighlightActive && highlightLeaveId) {
      const timer = setTimeout(() => {
        const elem = document.querySelector('.highlighted-leave-row');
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
  }, [isHighlightActive, highlightLeaveId, leaves]);

  const handleExportMonthlyTitsmart = async () => {
    try {
      // Xác định tháng và năm từ filterDateFrom hoặc ngày hiện tại
      let targetMonth = new Date().getMonth() + 1;
      let targetYear = new Date().getFullYear();

      if (filterDateFrom) {
        const d = new Date(filterDateFrom);
        if (!isNaN(d.getTime())) {
          targetMonth = d.getMonth() + 1;
          targetYear = d.getFullYear();
        }
      }

      await exportMonthlyAttendanceTitsmart({
        month: targetMonth,
        year: targetYear,
        logs: logs,
        leaves: leaves,
        adjustments: adjustments,
        engineers: businessEngineers
      });

      showToast(`Đã xuất Bảng chấm công Tháng ${targetMonth}/${targetYear} theo form chuẩn TITSMART thành công!`, 'success');
    } catch (err: any) {
      console.error('Lỗi khi xuất bảng chấm công:', err);
      showToast(err.message || 'Lỗi khi xuất file Excel', 'error');
    }
  };

  const handleExportExcel = async (format: 'xlsx' | 'csv' | 'docx' = 'xlsx') => {
    if (!filteredLogs.length) return;
    const exportData = filteredLogs.map((log, index) => ({
      'STT': index + 1,
      'Ngày': formatDate(log.checkInTime),
      'Giờ': formatTime(log.checkInTime),
      'Nhân viên': log.userName,
      'Dự án': log.projectName || '',
      'Trạm / Vị trí': log.stationName || (log.matchedBy === 'center' ? 'Vị trí chính' : ''),
      'Ghi chú': log.notes || '',
    }));

    const today = new Date().toISOString().split('T')[0];
    if (format === 'csv') {
      const worksheet = XLSX.utils.json_to_sheet(exportData);
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, 'ChamCong');
      await saveWorkbookFile(workbook, `BangChamCong_${today}.csv`, 'csv');
    } else if (format === 'docx') {
      const worksheet = XLSX.utils.json_to_sheet(exportData);
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, 'ChamCong');
      await saveWorkbookFile(workbook, `BangChamCong_${today}.xlsx`, 'xlsx');
    } else {
      await exportToStyledExcel({
        fileName: `BangChamCong_${today}.xlsx`,
        sheetName: 'ChamCong',
        title: 'BẢNG THEO DÕI CHẤM CÔNG NHÂN VIÊN',
        data: exportData,
      });
    }
  };

  const handleExportLeavesExcel = async (format: 'xlsx' | 'csv' | 'docx' = 'xlsx') => {
    if (!displayedLeaves.length) return;
    const exportData = displayedLeaves.map((leave, index) => {
      let statusStr = 'Chờ duyệt';
      if (leave.status === 'PENDING_STEP1') statusStr = 'Chờ Quản lý duyệt';
      else if (leave.status === 'APPROVED_STEP1') statusStr = 'Quản lý đã duyệt - Chờ BGD phê duyệt';
      else if (leave.status === 'APPROVED') statusStr = 'Đã duyệt hoàn tất';
      else if (leave.status === 'REJECTED') statusStr = 'Từ chối';

      return {
        'STT': index + 1,
        'Nhân viên': leave.userName,
        'Loại nghỉ': leave.leaveType,
        'Từ ngày': formatDate(leave.startDate),
        'Đến ngày': formatDate(leave.endDate),
        'Số ngày': leave.session === 'MORNING' ? `${leave.totalDays} (Sáng)` : leave.session === 'AFTERNOON' ? `${leave.totalDays} (Chiều)` : leave.totalDays,
        'Lý do': leave.reason,
        'Người theo dõi': (leave.followerNames && leave.followerNames.length > 0) ? leave.followerNames.join(', ') : '—',
        'Trạng thái': statusStr,
        'Quản lý duyệt': leave.step1ReviewerName ? `${leave.step1ReviewerName} (${leave.step1ReviewedAt ? 'Đã duyệt' : 'Chờ'})` : '—',
        'Ý kiến Quản lý': leave.step1ReviewNote || '',
        'Ban Giám Đốc duyệt': leave.step2ReviewerName || leave.reviewerName || '—',
        'Ý kiến Ban Giám Đốc': leave.step2ReviewNote || leave.reviewNote || ''
      };
    });

    const today = new Date().toISOString().split('T')[0];
    if (format === 'csv') {
      const worksheet = XLSX.utils.json_to_sheet(exportData);
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, 'XinNghiPheP');
      await saveWorkbookFile(workbook, `BangNghiPhep_${today}.csv`, 'csv');
    } else if (format === 'docx') {
      const worksheet = XLSX.utils.json_to_sheet(exportData);
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, 'XinNghiPheP');
      await saveWorkbookFile(workbook, `BangNghiPhep_${today}.xlsx`, 'xlsx');
    } else {
      await exportToStyledExcel({
        fileName: `BangNghiPhep_${today}.xlsx`,
        sheetName: 'XinNghiPhep',
        title: 'DANH SÁCH ĐƠN XIN NGHỈ PHÉP',
        data: exportData,
      });
    }
  };

  // Lọc danh sách nghỉ phép ngay trong bộ nhớ (0ms latency, không reload, không spinner khi đổi tab)
  const displayedLeaves = React.useMemo(() => {
    let list = leaves;
    if ((!canViewAll || tab === 'my') && user) {
      list = list.filter(l => {
        const matchId = String(l.userId || '') === String(user.id || '');
        const matchName = user.name && l.userName && l.userName.trim().toLowerCase() === user.name.trim().toLowerCase();
        const matchUsername = user.username && l.userName && l.userName.trim().toLowerCase() === user.username.trim().toLowerCase();
        const matchFollower = Array.isArray(l.followerIds) && (
          l.followerIds.includes(user.id) || 
          (user.name && l.followerNames?.includes(user.name)) ||
          (user.username && l.followerNames?.includes(user.username))
        );
        return matchId || matchName || matchUsername || matchFollower;
      });
    }
    if (leaveSearchQuery.trim()) {
      const q = leaveSearchQuery.toLowerCase().trim();
      list = list.filter(l => {
        const matchUser = l.userName?.toLowerCase().includes(q);
        const matchType = l.leaveType?.toLowerCase().includes(q);
        const matchReason = l.reason?.toLowerCase().includes(q);
        const matchReviewer1 = l.step1ReviewerName?.toLowerCase().includes(q);
        const matchReviewer2 = l.step2ReviewerName?.toLowerCase().includes(q);
        const matchStartDate = formatDate(l.startDate)?.toLowerCase().includes(q);
        const matchEndDate = formatDate(l.endDate)?.toLowerCase().includes(q);
        return matchUser || matchType || matchReason || matchReviewer1 || matchReviewer2 || matchStartDate || matchEndDate;
      });
    }
    if (leaveFilterDateFrom || leaveFilterDateTo) {
      list = list.filter(l => {
        const start = l.startDate ? String(l.startDate).split('T')[0] : '';
        const end = l.endDate ? String(l.endDate).split('T')[0] : start;
        if (leaveFilterDateFrom && end < leaveFilterDateFrom) return false;
        if (leaveFilterDateTo && start > leaveFilterDateTo) return false;
        return true;
      });
    }
    if (canViewAll && filterUser) {
      list = list.filter((l: any) => (l.userName || l.employeeName || '').toLowerCase().includes(filterUser.toLowerCase()));
    }
    if (filterLeaveType !== 'all') {
      list = list.filter((l: any) => String(l.type || '').toLowerCase() === filterLeaveType);
    }
    if (filterLeaveStatus !== 'all') {
      list = list.filter((l: any) => String(l.status || '').toLowerCase() === filterLeaveStatus);
    }
    return list;
  }, [leaves, tab, user, leaveSearchQuery, leaveFilterDateFrom, leaveFilterDateTo, filterUser, filterLeaveType, filterLeaveStatus, canViewAll]);

  // Tính toán hạn mức phép năm và bù trừ linh hoạt theo tháng cho nhân viên được chọn hoặc cá nhân
  const targetLeaveUserId = React.useMemo(() => {
    if (tab === 'my' || !canViewAll || leaveSelectedUser === 'me') {
      return user?.id || '';
    }
    return leaveSelectedUser;
  }, [tab, canViewAll, leaveSelectedUser, user]);

  const targetLeaveUserName = React.useMemo(() => {
    if (tab === 'my' || !canViewAll || leaveSelectedUser === 'me') {
      return user?.name || 'Cá nhân';
    }
    const found = engineers.find(e => e.id === leaveSelectedUser);
    return found ? found.name : 'Nhân sự';
  }, [tab, canViewAll, leaveSelectedUser, user, engineers]);

  const myLeaveBalance: YearLeaveBalanceSummary | null = React.useMemo(() => {
    if (!targetLeaveUserId) return null;
    const currentMonth = leaveSelectedYear === new Date().getFullYear() ? (new Date().getMonth() + 1) : 12;
    const targetEngineer = engineers.find(e => e.id === targetLeaveUserId);
    return calculateYearLeaveAccrual(targetLeaveUserId, leaveSelectedYear, leaves, currentMonth, adjustments, targetEngineer?.joinDate);
  }, [targetLeaveUserId, leaveSelectedYear, leaves, adjustments, engineers]);

  // Lọc danh sách chấm công bù ngay trong bộ nhớ (0ms latency)
  const displayedAdjustments = React.useMemo(() => {
    let list = adjustments;
    if ((!canViewAll || tab === 'my') && user) {
      list = list.filter(a => {
        const matchId = String(a.userId || '') === String(user.id || '');
        const matchName = user.name && a.userName && a.userName.trim().toLowerCase() === user.name.trim().toLowerCase();
        const matchUsername = user.username && a.userName && a.userName.trim().toLowerCase() === user.username.trim().toLowerCase();
        const matchFollower = Array.isArray(a.followerIds) && (
          a.followerIds.includes(user.id) ||
          (user.name && a.followerNames?.includes(user.name)) ||
          (user.username && a.followerNames?.includes(user.username))
        );
        return matchId || matchName || matchUsername || matchFollower;
      });
    }
    if (adjTypeFilter) {
      list = list.filter(a => a.adjustmentType === adjTypeFilter);
    }
    if (canViewAll && filterUser) {
      list = list.filter((a: any) => (a.userName || a.employeeName || '').toLowerCase().includes(filterUser.toLowerCase()));
    }
    if (filterAdjStatus !== 'all') {
      list = list.filter((a: any) => String(a.status || '').toLowerCase() === filterAdjStatus);
    }
    if (adjSearchQuery.trim()) {
      const q = adjSearchQuery.toLowerCase().trim();
      list = list.filter(a => {
        const matchUser = a.userName?.toLowerCase().includes(q);
        const matchType = a.adjustmentType?.toLowerCase().includes(q);
        const matchReason = a.reason?.toLowerCase().includes(q);
        const matchProject = a.projectName?.toLowerCase().includes(q);
        const matchReviewer1 = a.step1ReviewerName?.toLowerCase().includes(q);
        const matchReviewer2 = a.step2ReviewerName?.toLowerCase().includes(q);
        const matchDate = formatDate(a.adjustmentDate)?.toLowerCase().includes(q);
        return matchUser || matchType || matchReason || matchProject || matchReviewer1 || matchReviewer2 || matchDate;
      });
    }
    if (adjFilterDateFrom || adjFilterDateTo) {
      list = list.filter(a => {
        const d = a.adjustmentDate ? String(a.adjustmentDate).split('T')[0] : '';
        if (adjFilterDateFrom && d < adjFilterDateFrom) return false;
        if (adjFilterDateTo && d > adjFilterDateTo) return false;
        return true;
      });
    }
    return list;
  }, [adjustments, tab, user, adjSearchQuery, adjFilterDateFrom, adjFilterDateTo, adjTypeFilter, filterUser, filterAdjStatus, canViewAll]);

  // Các điểm có thể chấm công của dự án đang chọn, kèm khoảng cách từ GPS hiện tại
  const checkInProject = projects.find(p => p.id === selectedProject || p.code === selectedProject);
  const checkInPoints = React.useMemo(
    () => (checkInProject ? buildCheckInPoints(checkInProject, projectStations, gpsData) : []),
    [checkInProject, projectStations, gpsData]
  );
  const checkInPoint = checkInPoints.find(p => p.stationId === pickedStationId) || suggestCheckInPoint(checkInPoints);

  const checkInProjectId = checkInProject?.id;
  useEffect(() => {
    setProjectStations([]);
    setPickedStationId(null);
    if (!showCheckInModal || !checkInProjectId) {
      setIsLoadingStations(false);
      return;
    }
    let isStale = false;
    setIsLoadingStations(true);
    api.projects
      .getStations(checkInProjectId, true)
      .then(list => {
        if (!isStale) setProjectStations(list);
      })
      .catch(err => {
        console.warn('[Attendance] Không tải được danh sách trạm:', err);
        if (!isStale) showToast('Không tải được danh sách trạm của dự án. Vui lòng kiểm tra kết nối mạng.', 'warning');
      })
      .finally(() => {
        if (!isStale) setIsLoadingStations(false);
      });
    return () => {
      isStale = true;
    };
  }, [showCheckInModal, checkInProjectId]);

  const applyGpsCoordinates = (lat: number, lng: number, accuracy?: number) => {
    // Ưu tiên đối chiếu với dự án Văn phòng (OFFICE) hoặc dự án đầu tiên có tọa độ
    const officeProj = projects.find(p => (p.code || '').toUpperCase() === 'OFFICE' && p.latitude !== undefined && p.longitude !== undefined)
      || projects.find(p => (p.name || '').toLowerCase().includes('văn phòng') && p.latitude !== undefined && p.longitude !== undefined);

    let distanceMeters = 0;
    let isWithinRadius = true;
    let locationName = 'Vị trí hiện tại';

    if (officeProj && officeProj.latitude !== undefined && officeProj.longitude !== undefined) {
      distanceMeters = calculateDistanceMeters(lat, lng, officeProj.latitude, officeProj.longitude);
      isWithinRadius = distanceMeters <= (officeProj.radiusMeters || 500);
      locationName = officeProj.name || 'Văn phòng';
    } else {
      const nearest = findNearestLocation(lat, lng, attendanceConfig.locations);
      distanceMeters = nearest.distanceMeters;
      isWithinRadius = nearest.isWithinRadius;
      locationName = nearest.nearestLocation?.name || 'Vị trí hiện tại';
    }

    setGpsData({
      lat,
      lng,
      accuracy,
      distanceMeters,
      locationName,
      isWithinRadius,
    });

    reverseGeocodeCoords(lat, lng).then((resolvedAddress) => {
      if (!resolvedAddress) return;
      setGpsData((prev: any) =>
        prev && prev.lat === lat && prev.lng === lng
          ? { ...prev, address: resolvedAddress }
          : prev
      );
    });

    // Nếu ở xa văn phòng (> 500m) và cho phép làm việc ngoài văn phòng, tự động chuyển sang "Tại công trình / Dự án"
    if (distanceMeters > 500 && attendanceConfig.allowFieldWork !== false) {
      setWorkLocationType(prev => prev === 'office' ? 'field' : prev);
    }
    setIsGpsScanning(false);
  };

  const handleTriggerGpsScan = async () => {
    if (typeof window === 'undefined') return;

    setIsGpsScanning(true);
    setGpsError(null);

    // Bỏ tọa độ cũ: chỉ chấm công bằng GPS vừa đọc được từ thiết bị
    setGpsData(null);

    const onGpsSuccessData = (coords: { latitude: number; longitude: number; accuracy: number }) => {
      applyGpsCoordinates(coords.latitude, coords.longitude, coords.accuracy);
    };

    // 1. NẾU ĐANG CHẠY TRÊN NATIVE (Android APK / iOS app qua Capacitor)
    if (Capacitor.isNativePlatform()) {
      try {
        let permStatus = await Geolocation.checkPermissions();
        if (permStatus.location !== 'granted') {
          permStatus = await Geolocation.requestPermissions({ permissions: ['location'] });
        }

        if (permStatus.location !== 'granted') {
          setIsGpsScanning(false);
          setGpsError('Ứng dụng chưa được cấp quyền vị trí. Vui lòng vào Cài đặt điện thoại -> Ứng dụng -> TITSMART -> Quyền -> Cho phép Vị trí.');
          return;
        }

        const position = await Geolocation.getCurrentPosition({
          enableHighAccuracy: true,
          timeout: 6000,
          maximumAge: 30000
        });

        if (position?.coords) {
          onGpsSuccessData(position.coords);
          return;
        }
      } catch (nativeErr: any) {
        console.warn('Native GPS scan failed, trying web fallback...', nativeErr);
        // Thử lại với độ chính xác thấp hơn
        try {
          const fallbackPos = await Geolocation.getCurrentPosition({
            enableHighAccuracy: false,
            timeout: 6000,
            maximumAge: 60000
          });
          if (fallbackPos?.coords) {
            onGpsSuccessData(fallbackPos.coords);
            return;
          }
        } catch (e: any) {
          setIsGpsScanning(false);
          setGpsError('Không thể lấy vị trí từ thiết bị. Hãy chắc chắn bạn đã bật GPS trong Cài đặt điện thoại và cấp quyền Vị trí cho ứng dụng.');
          return;
        }
      }
    }

    // 2. NẾU CHẠY TRÊN WEB TRÌNH DUYỆT / DESKTOP
    if (!window.isSecureContext) {
      setIsGpsScanning(false);
      setGpsError('Trình duyệt chặn lấy vị trí ở địa chỉ HTTP không bảo mật. Vui lòng mở bằng HTTPS hoặc dùng file cài đặt App TITSMART.');
      return;
    }

    if (!navigator.geolocation) {
      setIsGpsScanning(false);
      setGpsError('Thiết bị hoặc trình duyệt không hỗ trợ định vị GPS.');
      return;
    }

    const onGpsSuccess = (pos: GeolocationPosition) => {
      onGpsSuccessData(pos.coords);
    };

    const formatGpsError = (error: GeolocationPositionError) => {
      let errorMsg = 'Chưa thể lấy vị trí GPS.';
      if (error.code === error.PERMISSION_DENIED) {
        errorMsg = 'Quyền truy cập vị trí GPS đang bị chặn. Vui lòng bấm biểu tượng ổ khóa/vị trí trên thanh địa chỉ trình duyệt hoặc vào Cài đặt điện thoại để cho phép vị trí.';
      } else if (error.code === error.POSITION_UNAVAILABLE) {
        errorMsg = 'Thiết bị chưa xác định được vị trí. Hãy bật Dịch vụ định vị GPS, bật Wi‑Fi/4G và thử lại ở nơi thoáng.';
      } else if (error.code === error.TIMEOUT) {
        errorMsg = 'Hết thời gian lấy vị trí. Hãy kiểm tra tín hiệu GPS/mạng rồi bấm “Lấy lại vị trí”.';
      }
      return errorMsg;
    };

    const onGpsError = (err: GeolocationPositionError) => {
      // Lỗi timeout hoặc unavailable: thử lại với độ chính xác thấp hơn.
      // Không dùng vị trí theo IP hay tọa độ văn phòng thay cho GPS của thiết bị.
      if (err.code !== err.PERMISSION_DENIED) {
        navigator.geolocation.getCurrentPosition(
          onGpsSuccess,
          (fallbackErr) => {
            setIsGpsScanning(false);
            setGpsError(formatGpsError(fallbackErr));
          },
          { enableHighAccuracy: false, timeout: 20000, maximumAge: 60000 }
        );
        return;
      }
      setIsGpsScanning(false);
      setGpsError(formatGpsError(err));
    };

    // Thử lấy vị trí qua Web Geolocation
    navigator.geolocation.getCurrentPosition(
      onGpsSuccess,
      onGpsError,
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 30000 }
    );
  };

  useEffect(() => {
    if (showCheckInModal) {
      // 1. Tự động gợi ý ca làm việc phù hợp nhất
      const best = suggestBestShift(attendanceConfig.shifts);
      if (best) setSelectedShiftId(best.id);

      // 2. Tự động chọn dự án đầu tiên nếu chưa chọn
      if (!selectedProject && projects.length > 0) {
        setSelectedProject(projects[0].id);
      }

      // 3. Luôn kích hoạt quét GPS khi mở modal chấm công
      handleTriggerGpsScan();
    }
  }, [showCheckInModal, attendanceConfig, projects]);

  useEffect(() => {
    // Nếu chuyển tài khoản đăng nhập hoặc user thay đổi, xóa sạch cache để nạp lại mới
    if (user?.id && cachedUserId !== user.id) {
      cachedUserId = user.id;
      cachedLogs = [];
      cachedLeaves = [];
      cachedAdjustments = [];
      hasFetchedAttendanceData = false;
    }

    // Nạp dữ liệu ban đầu
    fetchLogs(false);
    fetchLeaves(false);
    fetchAdjustments();
    fetchAttendanceConfig();

    // ⚡ 1. LẮNG NGHE REALTIME DATABASE TỨC THÌ CHO NGHỈ PHÉP, CHẤM CÔNG VÀ CHẤM CÔNG BÙ
    const attendanceChannel = supabase
      .channel(`attendance-realtime-${Date.now()}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'activity_logs' },
        (payload: any) => {
          const newRow = payload?.new;
          const oldRow = payload?.old;
          const icon = newRow?.icon || oldRow?.icon;
          if (!icon || icon === 'ATTENDANCE_SESSION') {
            fetchLogs(false);
          }
          if (!icon || icon === 'LEAVE_REQUEST') {
            fetchLeaves(false);
          }
          if (!icon || icon === 'ATTENDANCE_ADJUSTMENT' || icon === 'ADJUSTMENT_REQUEST') {
            fetchAdjustments();
          }
          if (icon === 'ATTENDANCE_CONFIG') {
            fetchAttendanceConfig();
          }
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'attendance_logs' },
        () => {
          fetchLogs(false);
        }
      )
      .subscribe();

    // ⚡ 2. LẮNG NGHE SỰ KIỆN ĐỒNG BỘ NỘI BỘ GIỮA CÁC TAB / CỬA SỔ
    const handleLeavesSync = () => fetchLeaves(false);
    const handleAttendanceSync = () => {
      fetchAdjustments();
      fetchLogs(false);
    };
    const handleUserSwitched = () => {
      clearCachedAttendance();
      fetchLogs(true);
      fetchLeaves(true);
      fetchAdjustments();
      fetchAttendanceConfig();
    };

    window.addEventListener('titsmart_leaves_updated', handleLeavesSync);
    window.addEventListener('titsmart_attendance_updated', handleAttendanceSync);
    window.addEventListener('titsmart_user_switched', handleUserSwitched);

    return () => {
      supabase.removeChannel(attendanceChannel);
      window.removeEventListener('titsmart_leaves_updated', handleLeavesSync);
      window.removeEventListener('titsmart_attendance_updated', handleAttendanceSync);
      window.removeEventListener('titsmart_user_switched', handleUserSwitched);
    };
  }, [user?.id]);

  const canEditPendingRequest = (item: { status?: string; userId?: string; userName?: string }) => {
    const isPending = item.status === 'PENDING' || item.status === 'PENDING_STEP1' || item.status === 'Chờ duyệt';
    if (!isPending || !user) return false;
    if (isAdmin || isHighestLevelPerson(user)) return true;
    return item.userId === user.id || Boolean(user.name && item.userName === user.name);
  };

  const openEditLeaveModal = (l: LeaveRequest) => {
    setEditingLeave(l);
    setLeaveType(l.leaveType || 'Nghỉ phép năm');
    setLeaveDurationType(Number(l.totalDays) === 0.5 ? 'HALF_DAY' : 'FULL_DAY');
    setLeaveSession((l.session as any) || 'ALL_DAY');
    setLeaveStartDate(l.startDate ? String(l.startDate).slice(0, 10) : '');
    setLeaveEndDate(l.endDate ? String(l.endDate).slice(0, 10) : (l.startDate ? String(l.startDate).slice(0, 10) : ''));
    setLeaveReason(l.reason || '');
    setStep1ReviewerId(l.step1ReviewerId || '');
    setStep2ReviewerId(l.step2ReviewerId || '');
    setFollowerIds(Array.isArray(l.followerIds) ? l.followerIds : []);
    setModalError(null);
    setShowLeaveModal(true);
  };

  const openEditAdjModal = (adj: AttendanceAdjustmentRequest) => {
    setEditingAdj(adj);
    setAdjDate(adj.adjustmentDate ? String(adj.adjustmentDate).slice(0, 10) : '');
    setAdjType(adj.adjustmentType || 'Bù cả ngày');
    const inTime = adj.checkInTime && String(adj.checkInTime).includes('T') ? String(adj.checkInTime).split('T')[1].slice(0, 5) : '08:00';
    const outTime = adj.checkOutTime && String(adj.checkOutTime).includes('T') ? String(adj.checkOutTime).split('T')[1].slice(0, 5) : '17:30';
    setAdjInTime(inTime);
    setAdjOutTime(outTime);
    setAdjProject(adj.projectId || '');
    setAdjReason(adj.reason || '');
    setAdjStep1ReviewerId(adj.step1ReviewerId || '');
    setAdjStep2ReviewerId(adj.step2ReviewerId || '');
    setAdjFollowerIds(Array.isArray(adj.followerIds) ? adj.followerIds : []);
    setModalError(null);
    setShowAdjModal(true);
  };

  const handleCreateAdjustment = async () => {
    if (!user || isSubmitting) return;

    if (!adjReason.trim()) {
      setModalError('Vui lòng nhập lý do giải trình chấm công bù!');
      return;
    }

    setModalError(null);
    setIsSubmitting(true);
    try {
      const step1Eng = adjStep1ReviewerId ? engineers.find(e => e.id === adjStep1ReviewerId) : undefined;
      const step2Eng = adjStep2ReviewerId ? engineers.find(e => e.id === adjStep2ReviewerId) : undefined;
      const followerEngs = engineers.filter(e => adjFollowerIds.includes(e.id));
      const proj = projects.find(p => p.id === adjProject);

      const adjPayload: any = {
        userId: user.id,
        userName: user.name || user.username || 'Unknown',
        userTitle: (user as any).title || user.role,
        projectId: adjProject || undefined,
        projectName: proj?.name,
        adjustmentDate: adjDate,
        adjustmentType: adjType,
        checkInTime: adjType === 'Bù ra ca' ? undefined : `${adjDate}T${adjInTime}:00`,
        checkOutTime: adjType === 'Bù vào ca' ? undefined : `${adjDate}T${adjOutTime}:00`,
        reason: adjReason.trim(),
        status: step1Eng ? 'PENDING_STEP1' : 'PENDING',
        step1ReviewerId: step1Eng?.id,
        step1ReviewerName: step1Eng?.name,
        step2ReviewerId: step2Eng?.id,
        step2ReviewerName: step2Eng?.name,
        followerIds: adjFollowerIds.length > 0 ? adjFollowerIds : undefined,
        followerNames: followerEngs.length > 0 ? followerEngs.map(e => e.name) : undefined,
        createdAt: new Date().toISOString(),
      };

      if (editingAdj) {
        const updatedAdj = await api.adjustments.update(editingAdj.id, {
          projectId: adjProject || undefined,
          projectName: proj?.name || undefined,
          adjustmentDate: adjDate,
          adjustmentType: adjType,
          checkInTime: adjType === 'Bù ra ca' ? undefined : `${adjDate}T${adjInTime}:00`,
          checkOutTime: adjType === 'Bù vào ca' ? undefined : `${adjDate}T${adjOutTime}:00`,
          reason: adjReason.trim(),
          status: step1Eng ? 'PENDING_STEP1' : 'PENDING',
          step1ReviewerId: step1Eng?.id || null,
          step1ReviewerName: step1Eng?.name || null,
          step2ReviewerId: step2Eng?.id || null,
          step2ReviewerName: step2Eng?.name || null,
          followerIds: adjFollowerIds.length > 0 ? adjFollowerIds : [],
          followerNames: followerEngs.length > 0 ? followerEngs.map(e => e.name) : [],
        });
        const nextList = adjustments.map(a => (a.id === editingAdj.id ? { ...a, ...updatedAdj } : a));
        saveAdjustments(nextList);
        setEditingAdj(null);
        setShowAdjModal(false);
        setAdjReason('');
        setAdjProject('');
        setAdjStep1ReviewerId('');
        setAdjStep2ReviewerId('');
        setAdjFollowerIds([]);
        showToast('Đã cập nhật yêu cầu bù công!', 'success');
        setIsSubmitting(false);
        return;
      }

      // Đồng bộ trực tiếp lên Supabase
      const createdItem = await api.adjustments.create(adjPayload);
      const newAdj: AttendanceAdjustmentRequest = createdItem || {
        ...adjPayload,
        id: 'adj-' + Date.now(),
      };

      const updatedList = [newAdj, ...adjustments.filter(a => a.id !== newAdj.id)];
      saveAdjustments(updatedList);

      setShowAdjModal(false);
      setAdjReason('');
      setAdjProject('');
      setAdjStep1ReviewerId('');
      setAdjStep2ReviewerId('');
      setAdjFollowerIds([]);
      showToast('Tạo yêu cầu chấm công bù thành công!', 'success');

      // Gửi thông báo
      if (step1Eng) {
        await addNotification({
          title: 'Yêu cầu chấm công bù mới (Chờ duyệt)',
          message: `${user.name} vừa gửi yêu cầu ${adjType.toLowerCase()} ngày ${formatDate(adjDate)} (chờ ${step1Eng.name} duyệt bước 1)`,
          type: `adj_pending:::${step1Eng.id}:::${step1Eng.name}`,
          icon: 'edit_calendar',
          link: '/attendance?tab=adjustment',
        });
      } else {
        await addNotification({
          title: 'Yêu cầu chấm công bù mới',
          message: `${user.name} vừa gửi yêu cầu ${adjType.toLowerCase()} ngày ${formatDate(adjDate)} (chờ Ban Giám Đốc duyệt)`,
          type: highestLeader ? `adj_pending:::${highestLeader.id},admin:::${highestLeader.name},Lãnh đạo` : 'adj_pending:::admin:::Ban Giám Đốc',
          icon: 'edit_calendar',
          link: '/attendance?tab=adjustment',
        });
      }
    } catch (e: any) {
      showToast('Lỗi tạo yêu cầu chấm công bù: ' + (e.message || 'Không thể gửi yêu cầu'), 'error');
    }
    setIsSubmitting(false);
  };

  const handleReviewAdjustment = async (status: 'APPROVED' | 'REJECTED') => {
    if (!reviewAdj || !user || isSubmitting) return;
    setIsSubmitting(true);
    try {
      let finalStatus: 'APPROVED_STEP1' | 'APPROVED' | 'REJECTED' = status;
      if (status === 'APPROVED') {
        if (reviewAdjStep === 1) {
          finalStatus = 'APPROVED_STEP1';
        } else {
          finalStatus = 'APPROVED';
        }
      }

      const updatedAdj: AttendanceAdjustmentRequest = {
        ...reviewAdj,
        status: finalStatus,
        updatedAt: new Date().toISOString(),
        updatedBy: user.name || user.username || 'Admin',
      };

      if (reviewAdjStep === 1) {
        updatedAdj.step1ReviewerId = user.id;
        updatedAdj.step1ReviewerName = user.name || user.username || 'Quản lý';
        updatedAdj.step1ReviewNote = reviewAdjNote.trim() || undefined;
        updatedAdj.step1ReviewedAt = new Date().toISOString();
      } else {
        updatedAdj.step2ReviewerId = user.id;
        updatedAdj.step2ReviewerName = user.name || user.username || 'Ban Giám Đốc';
        updatedAdj.step2ReviewNote = reviewAdjNote.trim() || undefined;
        updatedAdj.step2ReviewedAt = new Date().toISOString();
      }

      // Nếu duyệt HOÀN TẤT -> Tự động đồng bộ / bổ sung 1 bản ghi Chấm công (AttendanceLog) vào danh sách logs
      if (finalStatus === 'APPROVED') {
        const inIso = updatedAdj.checkInTime || `${updatedAdj.adjustmentDate}T08:00:00`;
        const outIso = updatedAdj.checkOutTime || `${updatedAdj.adjustmentDate}T17:30:00`;
        
        try {
          const logObj = await api.attendance.checkIn({
            userId: updatedAdj.userId,
            userName: updatedAdj.userName,
            projectId: updatedAdj.projectId,
            projectName: updatedAdj.projectName,
            checkInTime: inIso,
            notes: `[Chấm công bù - Đã duyệt] ${updatedAdj.adjustmentType}: ${updatedAdj.reason}`,
          });
          // Ghi đè thời gian chính xác
          logObj.checkInTime = inIso;
          logObj.createdAt = updatedAdj.createdAt;
          if (updatedAdj.adjustmentType !== 'Bù vào ca') {
            logObj.checkOutTime = outIso;
          }
          cachedLogs = [logObj, ...cachedLogs];
          setLogs(prev => [logObj, ...prev]);
        } catch (err) {
          console.warn('Could not save to api.attendance, adding local log', err);
          const localLog: AttendanceLog = {
            id: 'log-adj-' + Date.now(),
            userId: updatedAdj.userId,
            userName: updatedAdj.userName,
            projectId: updatedAdj.projectId,
            projectName: updatedAdj.projectName,
            checkInTime: inIso,
            createdAt: updatedAdj.createdAt,
            checkOutTime: updatedAdj.adjustmentType !== 'Bù vào ca' ? outIso : undefined,
            notes: `[Chấm công bù - Đã duyệt] ${updatedAdj.adjustmentType}: ${updatedAdj.reason}`,
          };
          cachedLogs = [localLog, ...cachedLogs];
          setLogs(prev => [localLog, ...prev]);
        }
      }

      // Cập nhật trạng thái lên Supabase
      try {
        await api.adjustments.review(reviewAdj.id, {
          status: finalStatus,
          reviewerId: user.id,
          reviewerName: user.name || user.username || 'Reviewer',
          reviewNote: reviewAdjNote.trim() || undefined,
          step: reviewAdjStep,
        });
      } catch (cloudErr) {
        console.warn('[Adjustments] Failed to review on Supabase:', cloudErr);
      }

      const updatedList = adjustments.map(a => a.id === reviewAdj.id ? updatedAdj : a);
      saveAdjustments(updatedList);
      setReviewAdj(null);
      setReviewAdjNote('');
      showToast(finalStatus === 'REJECTED' ? 'Đã từ chối yêu cầu chấm công bù.' : 'Đã phê duyệt yêu cầu chấm công bù!', 'success');

      // Thông báo
      let notifTitle = '';
      let notifMsg = '';
      let notifType = '';

      if (finalStatus === 'APPROVED_STEP1') {
        notifTitle = 'Yêu cầu chấm công bù đã được Quản lý duyệt';
        notifMsg = `Yêu cầu của ${reviewAdj.userName} ngày ${formatDate(reviewAdj.adjustmentDate)} đã được ${user.name} duyệt → Chờ Ban Giám Đốc phê duyệt cuối cùng.`;
        notifType = highestLeader
          ? `adj_step1_approved:::${highestLeader.id},admin,${reviewAdj.userId}:::${highestLeader.name},${reviewAdj.userName}`
          : `adj_step1_approved:::admin,${reviewAdj.userId}:::Ban Giám Đốc,${reviewAdj.userName}`;
      } else if (finalStatus === 'APPROVED') {
        notifTitle = 'Yêu cầu chấm công bù đã được PHÊ DUYỆT';
        notifMsg = `Yêu cầu ${reviewAdj.adjustmentType.toLowerCase()} ngày ${formatDate(reviewAdj.adjustmentDate)} của bạn đã được phê duyệt thành công bởi ${user.name}. Dữ liệu chấm công đã được tự động cập nhật.`;
        notifType = `adj_approved:::${reviewAdj.userId}:::${reviewAdj.userName}`;
      } else {
        notifTitle = 'Yêu cầu chấm công bù bị TỪ CHỐI';
        notifMsg = `Yêu cầu ${reviewAdj.adjustmentType.toLowerCase()} ngày ${formatDate(reviewAdj.adjustmentDate)} của bạn đã bị từ chối bởi ${user.name}. Lý do: ${reviewAdjNote.trim() || 'Không có lý do cụ thể'}`;
        notifType = `adj_rejected:::${reviewAdj.userId}:::${reviewAdj.userName}`;
      }

      await addNotification({
        title: notifTitle,
        message: notifMsg,
        type: notifType,
        icon: finalStatus === 'REJECTED' ? 'cancel' : 'check_circle',
        link: '/attendance?tab=adjustment',
      });
    } catch (e: any) {
      showToast('Lỗi duyệt yêu cầu: ' + (e.message || 'Không thể xử lý'), 'error');
    }
    setIsSubmitting(false);
  };

  const handleConfirmDeleteAdj = async () => {
    if (!deleteAdjId) return;
    try {
      await api.adjustments.delete(deleteAdjId);
    } catch (dErr) {
      console.warn('[Adjustments] Failed to delete from Supabase:', dErr);
    }
    const updated = adjustments.filter(a => a.id !== deleteAdjId);
    saveAdjustments(updated);
    setDeleteAdjId(null);
    showToast('Đã xóa yêu cầu chấm công bù.', 'info');
  };

  const handleExportAdjustmentsExcel = async (format: 'xlsx' | 'csv' | 'docx' = 'xlsx') => {
    if (!displayedAdjustments.length) return;
    const exportData = displayedAdjustments.map((adj, index) => {
      let statusStr = 'Chờ duyệt';
      if (adj.status === 'PENDING_STEP1') statusStr = 'Chờ Quản lý duyệt';
      else if (adj.status === 'APPROVED_STEP1') statusStr = 'Quản lý đã duyệt - Chờ BGD phê duyệt';
      else if (adj.status === 'APPROVED') statusStr = 'Đã duyệt hoàn tất';
      else if (adj.status === 'REJECTED') statusStr = 'Từ chối';

      return {
        'STT': index + 1,
        'Nhân viên': adj.userName,
        'Loại bù': adj.adjustmentType,
        'Ngày tạo đơn': formatDateTime(adj.createdAt),
        'Ngày cần bù': formatDate(adj.adjustmentDate),
        'Giờ vào yêu cầu': adj.checkInTime ? formatTime(adj.checkInTime) : '—',
        'Giờ ra yêu cầu': adj.checkOutTime ? formatTime(adj.checkOutTime) : '—',
        'Dự án': adj.projectName || '—',
        'Lý do giải trình': adj.reason,
        'Trạng thái': statusStr,
        'Quản lý duyệt': adj.step1ReviewerName ? `${adj.step1ReviewerName} (${adj.step1ReviewedAt ? 'Đã duyệt' : 'Chờ'})` : '—',
        'Ý kiến Quản lý': adj.step1ReviewNote || '',
        'Ban Giám Đốc duyệt': adj.step2ReviewerName || '—',
        'Ý kiến Ban Giám Đốc': adj.step2ReviewNote || ''
      };
    });

    const today = new Date().toISOString().split('T')[0];
    if (format === 'csv') {
      const worksheet = XLSX.utils.json_to_sheet(exportData);
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, 'ChamCongBu');
      await saveWorkbookFile(workbook, `BangChamCongBu_${today}.csv`, 'csv');
    } else if (format === 'docx') {
      const worksheet = XLSX.utils.json_to_sheet(exportData);
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, 'ChamCongBu');
      await saveWorkbookFile(workbook, `BangChamCongBu_${today}.xlsx`, 'xlsx');
    } else {
      await exportToStyledExcel({
        fileName: `BangChamCongBu_${today}.xlsx`,
        sheetName: 'ChamCongBu',
        title: 'DANH SÁCH YÊU CẦU CHẤM CÔNG BÙ',
        data: exportData,
      });
    }
  };

  const handleCreateLeave = async () => {
    if (!user || isSubmitting) return;

    if (!leaveReason.trim()) {
      setModalError('Vui lòng nhập lý do xin nghỉ cụ thể!');
      return;
    }

    const todayStr = new Date().toISOString().slice(0, 10);
    const safeStartStr = leaveStartDate && !isNaN(new Date(leaveStartDate).getTime()) ? leaveStartDate : todayStr;
    const safeEndStr = leaveEndDate && !isNaN(new Date(leaveEndDate).getTime()) ? leaveEndDate : safeStartStr;
    if (safeStartStr !== leaveStartDate) setLeaveStartDate(safeStartStr);
    if (safeEndStr !== leaveEndDate) setLeaveEndDate(safeEndStr);

    const start = new Date(safeStartStr);
    const end = new Date(safeEndStr);
    if (isNaN(start.getTime()) || isNaN(end.getTime())) {
      setModalError('Vui lòng chọn ngày nghỉ hợp lệ!');
      return;
    }
    if (end < start) {
      setModalError('Ngày kết thúc không thể trước ngày bắt đầu!');
      return;
    }

    setModalError(null);
    setIsSubmitting(true);
    try {
      let diffDays = 1;
      let actualSession = leaveSession;

      if (leaveDurationType === 'HALF_DAY') {
        diffDays = 0.5;
        if (actualSession === 'ALL_DAY') {
          actualSession = 'MORNING';
        }
      } else {
        diffDays = Math.max(0, end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24) + 1;
        diffDays = Math.ceil(diffDays);
        if (leaveStartDate === leaveEndDate && (leaveSession === 'MORNING' || leaveSession === 'AFTERNOON')) {
          diffDays = 0.5;
          actualSession = leaveSession;
        } else {
          actualSession = 'ALL_DAY';
        }
      }

      const step1Eng = step1ReviewerId ? engineers.find(e => e.id === step1ReviewerId) : undefined;
      const step2Eng = step2ReviewerId ? engineers.find(e => e.id === step2ReviewerId) : undefined;
      const followerEngs = engineers.filter(e => followerIds.includes(e.id));
      const followerNames = followerEngs.map(e => e.name);

      if (editingLeave) {
        const updatedLeave = await api.leaves.update(editingLeave.id, {
          leaveType,
          startDate: leaveStartDate,
          endDate: leaveEndDate,
          totalDays: diffDays,
          session: actualSession,
          reason: leaveReason.trim(),
          status: step1ReviewerId ? 'PENDING_STEP1' : 'PENDING',
          step1ReviewerId: step1ReviewerId || null,
          step1ReviewerName: step1Eng?.name || null,
          step2ReviewerId: step2ReviewerId || null,
          step2ReviewerName: step2Eng?.name || null,
          followerIds: followerIds.length > 0 ? followerIds : [],
          followerNames: followerNames.length > 0 ? followerNames : [],
        });
        cachedLeaves = cachedLeaves.map(l => (l.id === editingLeave.id ? { ...l, ...updatedLeave } : l));
        setLeaves(prev => prev.map(l => (l.id === editingLeave.id ? { ...l, ...updatedLeave } : l)));
        setEditingLeave(null);
        setShowLeaveModal(false);
        setLeaveReason('');
        setStep1ReviewerId('');
        setStep2ReviewerId('');
        setFollowerIds([]);
        setLeaveDurationType('FULL_DAY');
        setLeaveSession('ALL_DAY');
        setModalError(null);
        showToast('Đã cập nhật đơn xin nghỉ!', 'success');
        setIsSubmitting(false);
        return;
      }

      const newLeave = await api.leaves.create({
        userId: user.id,
        userName: user.name || user.username || 'Unknown',
        leaveType,
        startDate: leaveStartDate,
        endDate: leaveEndDate,
        totalDays: diffDays,
        session: actualSession,
        reason: leaveReason.trim(),
        step1ReviewerId: step1ReviewerId || undefined,
        step1ReviewerName: step1Eng?.name || undefined,
        step2ReviewerId: step2ReviewerId || undefined,
        step2ReviewerName: step2Eng?.name || undefined,
        followerIds: followerIds.length > 0 ? followerIds : undefined,
        followerNames: followerNames.length > 0 ? followerNames : undefined,
      });

      cachedLeaves = [newLeave, ...cachedLeaves];
      setLeaves(prev => [newLeave, ...prev]);
      setShowLeaveModal(false);
      setLeaveReason('');
      setStep1ReviewerId('');
      setStep2ReviewerId('');
      setFollowerIds([]);
      setLeaveDurationType('FULL_DAY');
      setLeaveSession('ALL_DAY');
      setModalError(null);
      showToast('Gửi đơn xin nghỉ phép thành công!', 'success');

      // Gửi thông báo: Nếu có chọn Quản lý thì gửi Quản lý duyệt trước, nếu không thì mặc định gửi Admin
      if (step1Eng) {
        await addNotification({
          title: 'Đơn xin nghỉ phép mới (Chờ duyệt)',
          message: `${user.name} vừa tạo đơn xin ${leaveType.toLowerCase()} (${diffDays} ngày: từ ${formatDate(leaveStartDate)} đến ${formatDate(leaveEndDate)}) (chờ ${step1Eng.name} duyệt bước 1)`,
          type: `leave_pending:::${step1Eng.id}:::${step1Eng.name}`,
          icon: 'event_busy',
          link: '/attendance?tab=leave',
        });
      } else {
        // Mặc định thông báo đến Ban Giám Đốc / Admin
        await addNotification({
          title: 'Đơn xin nghỉ phép mới',
          message: `${user.name} vừa tạo đơn xin ${leaveType.toLowerCase()} (${diffDays} ngày: từ ${formatDate(leaveStartDate)} đến ${formatDate(leaveEndDate)}) (chờ Ban Giám Đốc duyệt)`,
          type: highestLeader ? `leave_pending:::${highestLeader.id},admin:::${highestLeader.name},Lãnh đạo` : 'leave_pending:::admin:::Ban Giám Đốc',
          icon: 'event_busy',
          link: '/attendance?tab=leave',
        });
      }

      // Gửi thông báo cho những người theo dõi (Followers)
      if (followerIds.length > 0) {
        await addNotification({
          title: 'Thông báo nghỉ phép (Theo dõi)',
          message: `${user.name} đã tạo đơn xin ${leaveType.toLowerCase()} (${diffDays} ngày: từ ${formatDate(leaveStartDate)} đến ${formatDate(leaveEndDate)}). Bạn nhận thông báo này vì được thêm vào theo dõi.`,
          type: `leave_follower:::${followerIds.join(',')}:::${followerNames.join(',')}`,
          icon: 'visibility',
          link: '/attendance?tab=leave',
        });
      }
    } catch (e: any) {
      showToast('Lỗi tạo đơn xin nghỉ: ' + (e.message || 'Không thể tạo đơn'), 'error');
    }
    setIsSubmitting(false);
  };

  const handleReviewLeave = async (status: 'APPROVED' | 'REJECTED') => {
    if (!reviewLeave || !user || isSubmitting) return;
    setIsSubmitting(true);
    try {
      // Xác định trạng thái mới dựa trên reviewStep
      let finalStatus: 'APPROVED_STEP1' | 'APPROVED' | 'REJECTED' = status;
      if (status === 'APPROVED') {
        if (reviewStep === 1) {
          // Quản lý duyệt bước 1 -> Luôn chuyển lên Quản trị / Ban Giám Đốc duyệt bước cuối
          finalStatus = 'APPROVED_STEP1';
        } else {
          // Quản trị / Ban Giám Đốc phê duyệt -> Hoàn tất đơn
          finalStatus = 'APPROVED';
        }
      }

      const reviewerDisplayName = isTechnicalAdminUser(user) ? highestRankDisplayName : (user.name || user.username || highestRankDisplayName);

      const updated = await api.leaves.review(reviewLeave.id, {
        status: finalStatus,
        reviewerId: user.id,
        reviewerName: reviewerDisplayName,
        reviewNote: reviewNote.trim() || undefined,
        step: reviewStep,
      });

      cachedLeaves = cachedLeaves.map(l => l.id === reviewLeave.id ? updated : l);
      setLeaves(prev => prev.map(l => l.id === reviewLeave.id ? updated : l));
      setReviewLeave(null);
      setReviewNote('');
      showToast(finalStatus === 'REJECTED' ? 'Đã từ chối đơn xin nghỉ.' : 'Đã xét duyệt đơn xin nghỉ thành công.', 'success');

      // Tiêu đề & nội dung & đối tượng nhận thông báo đích danh
      let notifTitle = '';
      let notifMsg = '';
      let notifType = '';

      if (finalStatus === 'APPROVED_STEP1') {
        // Quản lý đã duyệt bước 1 -> Mặc định gửi thông báo đến Lãnh đạo duyệt bước cuối và nhân viên
        notifTitle = 'Đơn nghỉ phép đã được Quản lý duyệt';
        notifMsg = `Đơn của ${reviewLeave.userName} đã được ${user.name} duyệt → Chờ Ban Giám Đốc phê duyệt cuối cùng.`;
        notifType = highestLeader
          ? `leave_step1_approved:::${highestLeader.id},admin,${reviewLeave.userId}:::${highestLeader.name},${reviewLeave.userName}`
          : `leave_step1_approved:::admin,${reviewLeave.userId}:::Ban Giám Đốc,${reviewLeave.userName}`;
      } else if (finalStatus === 'APPROVED') {
        // Phê duyệt hoàn tất -> Gửi đích danh cho nhân viên làm đơn
        notifTitle = 'Đơn nghỉ phép đã được PHÊ DUYỆT';
        notifMsg = `Đơn xin ${reviewLeave.leaveType.toLowerCase()} của bạn đã được phê duyệt chính thức bởi ${user.name}.`;
        notifType = `leave_approved:::${reviewLeave.userId}:::${reviewLeave.userName}`;
      } else {
        // Từ chối -> Gửi đích danh cho nhân viên làm đơn
        notifTitle = 'Đơn nghỉ phép bị TỪ CHỐI';
        notifMsg = `Đơn xin ${reviewLeave.leaveType.toLowerCase()} của bạn đã bị từ chối bởi ${user.name}. Lý do: ${reviewNote.trim() || 'Không có lý do cụ thể'}`;
        notifType = `leave_rejected:::${reviewLeave.userId}:::${reviewLeave.userName}`;
      }

      await addNotification({
        title: notifTitle,
        message: notifMsg,
        type: notifType,
        icon: finalStatus === 'REJECTED' ? 'cancel' : 'check_circle',
        link: '/attendance?tab=leave',
      });

      // Nếu đơn được duyệt hoàn tất và có người theo dõi, gửi thông báo cập nhật cho người theo dõi
      if (finalStatus === 'APPROVED' && reviewLeave.followerIds && reviewLeave.followerIds.length > 0) {
        await addNotification({
          title: 'Đơn nghỉ phép đã duyệt (Theo dõi)',
          message: `Đơn xin ${reviewLeave.leaveType.toLowerCase()} của ${reviewLeave.userName} (${reviewLeave.totalDays} ngày: từ ${formatDate(reviewLeave.startDate)} đến ${formatDate(reviewLeave.endDate)}) đã được phê duyệt.`,
          type: `leave_follower_approved:::${reviewLeave.followerIds.join(',')}:::${(reviewLeave.followerNames || []).join(',')}`,
          icon: 'event_available',
          link: '/attendance?tab=leave',
        });
      }
    } catch (e: any) {
      showToast('Lỗi duyệt đơn: ' + (e.message || 'Không thể duyệt đơn'), 'error');
    }
    setIsSubmitting(false);
  };

  const handleDeleteLeave = (id: string) => {
    setDeleteLeaveId(id);
  };

  const handleConfirmDeleteLeave = async () => {
    if (!deleteLeaveId) return;
    try {
      await api.leaves.delete(deleteLeaveId);
      cachedLeaves = cachedLeaves.filter(l => l.id !== deleteLeaveId);
      setLeaves(prev => prev.filter(l => l.id !== deleteLeaveId));
      showToast('Đã xóa đơn nghỉ phép thành công.', 'info');
    } catch (e: any) {
      showToast('Lỗi xóa đơn: ' + (e.message || 'Không thể xóa đơn'), 'error');
    }
    setDeleteLeaveId(null);
  };

  const uploadImage = async (file: File): Promise<string> => {
    const res = await uploadAttachment(file, 'attendance');
    return res.url;
  };

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const proj = checkInProject;
      const now = new Date();
      const pad2 = (n: number) => String(n).padStart(2, '0');
      const timestampText = `${pad2(now.getDate())}/${pad2(now.getMonth() + 1)}/${now.getFullYear()} ${pad2(now.getHours())}:${pad2(now.getMinutes())}:${pad2(now.getSeconds())}`;
      const distMeters = checkInPoint?.distanceMeters;
      const placeName = proj && checkInPoint?.stationId ? `${proj.name} - ${checkInPoint.name}` : proj?.name;

      const stampedFile = await stampAttendanceWatermark(file, {
        employeeName: user?.name || user?.username || 'Nhân sự',
        projectName: placeName || gpsData?.locationName,
        timestampText,
        lat: gpsData?.lat,
        lng: gpsData?.lng,
        address: gpsData?.address,
        distanceText: distMeters !== undefined ? `Cách ${formatDistance(distMeters)}` : undefined,
      });

      const url = await uploadImage(stampedFile);
      setCheckInImage(url);
    } catch (err: any) {
      console.error('Upload failed', err);
      showToast('Lỗi tải ảnh: ' + (err.message || 'Không thể tải ảnh'), 'error');
    }
    e.target.value = '';
  };

  const handleCheckIn = async () => {
    if (!user || isSubmitting) return;

    if (!selectedProject) {
      showToast('Vui lòng chọn Dự án / Công trình cần chấm công!', 'warning');
      return;
    }

    const proj = checkInProject;
    const stationName = checkInPoint?.stationId ? checkInPoint.name : undefined;
    // Khoảng cách tới đúng điểm đã chọn (trạm hoặc vị trí chính); undefined nếu dự án chưa có tọa độ
    const actualDistanceMeters = checkInPoint?.distanceMeters;

    if (isLoadingStations) {
      showToast('Đang tải danh sách trạm, vui lòng đợi trong giây lát...', 'warning');
      return;
    }
    // 1. Bắt buộc phải có vị trí GPS (cả desktop và mobile)
    if (isGpsScanning) {
      showToast('Đang quét tọa độ GPS, vui lòng đợi trong giây lát...', 'warning');
      return;
    }
    if (!gpsData) {
      showToast('Vui lòng bật định vị GPS trên thiết bị / trình duyệt để thực hiện chấm công!', 'error');
      return;
    }
    if (attendanceConfig.gpsRequirement === 'strict' && checkInPoint && !checkInPoint.isWithinRadius) {
      showToast(`Bạn đang cách ${checkInPoint.name} ${formatDistance(actualDistanceMeters)}, vượt bán kính cho phép ${checkInPoint.radiusMeters}m!`, 'error');
      return;
    }

    // 2. Bắt buộc phải có ảnh hiện trường / khuôn mặt
    if (!checkInImage) {
      showToast('Vui lòng chụp ảnh hoặc tải ảnh hiện trường để chấm công!', 'warning');
      return;
    }

    setIsSubmitting(true);
    try {
      const detectedWorkLocationType: 'office' | 'field' | 'remote' = 'field';

      const baseLocationLabel = proj
        ? stationName
          ? `${proj.name} - ${stationName}`
          : (proj.location ? `${proj.name} (${proj.location})` : proj.name)
        : (gpsData?.locationName || 'Công trình');
      const locationLabel = gpsData?.address
        ? `${baseLocationLabel} — ${gpsData.address}`
        : baseLocationLabel;

      const result = await api.attendance.checkIn({
        userId: user.id,
        userName: user.name || user.username || 'Unknown',
        projectId: selectedProject,
        projectName: proj?.name,
        stationId: checkInPoint?.stationId || undefined,
        stationName,
        checkInImage: checkInImage || undefined,
        notes: notes || undefined,
        attendanceType: 'time',
        workLocationType: detectedWorkLocationType,
        checkInLat: gpsData?.lat,
        checkInLng: gpsData?.lng,
        checkInLocationName: locationLabel,
        checkInAccuracyMeters: gpsData.accuracy !== undefined ? Math.round(gpsData.accuracy) : undefined,
        checkInDistanceMeters: actualDistanceMeters,
        checkInWithinRadius: actualDistanceMeters !== undefined ? checkInPoint?.isWithinRadius : undefined,
      });

      cachedLogs = [result, ...cachedLogs];
      setLogs(prev => [result, ...prev]);
      setCheckInImage(null);
      setNotes('');
      setSelectedProject('');
      setGpsData(null);
      setWorkLocationType('office');
      setShowCheckInModal(false);
      showToast('Chấm công thành công!', 'success');

      // Gửi thông báo realtime chỉ đến admin
      await addNotification({
        title: 'Chấm công',
        message: `${user.name} đã chấm công tại ${proj?.name || 'dự án'}${stationName ? ` - ${stationName}` : ''} lúc ${formatTime(result.checkInTime)}${actualDistanceMeters !== undefined ? ` (${formatDistance(actualDistanceMeters)})` : ''}`,
        link: '/attendance?tab=attendance&view=all',
        type: 'attendance:::admin',
        icon: 'fingerprint',
      });
    } catch (e: any) {
      console.error('Attendance failed', e);
      showToast('Lỗi chấm công: ' + (e.message || 'Chấm công thất bại'), 'error');
    }
    setIsSubmitting(false);
  };

  const handleDelete = async () => {
    if (!deleteId) return;
    try {
      await api.attendance.delete(deleteId);
      cachedLogs = cachedLogs.filter(l => l.id !== deleteId);
      setLogs(prev => prev.filter(l => l.id !== deleteId));
    } catch (e) { console.error(e); }
    setDeleteId(null);
  };

  // Filter logs (0ms latency, lọc ngay trong bộ nhớ khi chuyển tab 'Của tôi' / 'Tất cả')
  const filteredLogs = React.useMemo(() => {
    let list = logs;
    if ((!canViewAll || tab === 'my') && user) {
      list = list.filter(l => {
        const matchId = String(l.userId || '') === String(user.id || '');
        const matchName = user.name && l.userName && l.userName.trim().toLowerCase() === user.name.trim().toLowerCase();
        return matchId || matchName;
      });
    }
    return list.filter(l => {
      if (filterDateFrom || filterDateTo) {
        const dObj = new Date(l.checkInTime);
        const logDate = `${dObj.getFullYear()}-${String(dObj.getMonth() + 1).padStart(2, '0')}-${String(dObj.getDate()).padStart(2, '0')}`;
        if (filterDateFrom && logDate < filterDateFrom) return false;
        if (filterDateTo && logDate > filterDateTo) return false;
      }
      if (filterLogType !== 'all') {
        const modeLabel = (l as any).workMode === 'daily' ? 'Theo ngày' : 'Theo giờ';
        if (modeLabel !== filterLogType) return false;
      }
      if (filterLogProject !== 'all') {
        if ((l.projectName || l.projectId || '') !== filterLogProject) return false;
      }
      if (filterUser) {
        const selectedEng = engineers.find(e => String(e.id) === String(filterUser) || String((e as any).username) === String(filterUser));
        const targetIds = new Set([
          String(filterUser).toLowerCase(),
          String(filterUser).replace(/^user-/, '').replace(/^eng-/, '').toLowerCase(),
          selectedEng?.id ? String(selectedEng.id).toLowerCase() : '',
          selectedEng?.id ? String(selectedEng.id).replace(/^user-/, '').replace(/^eng-/, '').toLowerCase() : '',
          (selectedEng as any)?.userId ? String((selectedEng as any).userId).toLowerCase() : '',
          selectedEng?.username ? String(selectedEng.username).toLowerCase() : ''
        ].filter(Boolean));

        const targetNames = new Set([
          selectedEng?.name ? String(selectedEng.name).trim().toLowerCase() : '',
          selectedEng?.username ? String(selectedEng.username).trim().toLowerCase() : '',
          selectedEng?.name ? normalizeStr(selectedEng.name) : ''
        ].filter(Boolean));

        const logUserId = String(l.userId || '').trim().toLowerCase();
        const logUserIdClean = logUserId.replace(/^user-/, '').replace(/^eng-/, '');
        const logUserName = String(l.userName || '').trim().toLowerCase();
        const logUserNorm = normalizeStr(l.userName);

        const matchId = targetIds.has(logUserId) || targetIds.has(logUserIdClean);
        const matchName = targetNames.has(logUserName) || targetNames.has(logUserNorm) || (selectedEng?.name && logUserName.includes(selectedEng.name.toLowerCase()));

        if (!matchId && !matchName) return false;
      }
      if (deferredSearchQuery.trim()) {
        const q = deferredSearchQuery.toLowerCase().trim();
        const matchUser = l.userName?.toLowerCase().includes(q);
        const matchProject = l.projectName?.toLowerCase().includes(q) || l.stationName?.toLowerCase().includes(q);
        const matchNotes = l.notes?.toLowerCase().includes(q);
        const matchDate = formatDate(l.checkInTime)?.toLowerCase().includes(q);
        if (!matchUser && !matchProject && !matchNotes && !matchDate) return false;
      }
      return true;
    });
  }, [logs, tab, user, filterDateFrom, filterDateTo, filterUser, filterLogType, filterLogProject, deferredSearchQuery, canViewAll, engineers]);

  const logsPagination = useTableDisplay(
    filteredLogs,
    `${tab}|${filterDateFrom}|${filterDateTo}|${filterUser}|${filterLogType}|${filterLogProject}|${searchQuery}`,
    'attendance-overview-logs'
  );

  const todayStr = new Date().toLocaleDateString('vi-VN', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' });

  return (
    <div className="flex flex-col flex-1 min-h-0 bg-slate-100 overflow-hidden">
      {/* Header */}
      <header className={`sticky top-0 z-30 border-b border-slate-200 bg-white pl-3 pr-36 sm:px-6 sm:pr-20 py-2 flex items-center justify-between gap-1.5 shrink-0 relative no-drag-region electron-no-drag ${mainTab !== 'overview' ? 'md:hidden' : ''}`}>
        <div className="flex items-center gap-1 sm:gap-2 min-w-0 flex-1 overflow-hidden">
          <MobileMenuTrigger />
          <span className="page-title text-[11px] sm:text-sm md:text-base font-extrabold text-slate-900 border-l-4 border-primary pl-1.5 sm:pl-2 shrink-0">
            CÔNG &amp; LƯƠNG
          </span>
          <span className="material-symbols-outlined text-slate-500 text-[13px] shrink-0 select-none">
            arrow_forward_ios
          </span>
          <h1 className="text-xs sm:text-sm md:text-base font-bold text-slate-700 truncate min-w-0">
            {mainTab === 'overview' ? 'Tổng quan' : mainTab === 'attendance' ? (attendanceSubTab === 'timesheet' ? 'Bảng chấm công' : 'Nhật ký vào/ra') : mainTab === 'leave' ? 'Xin nghỉ' : 'Bù công'}
          </h1>
        </div>
      </header>

      {/* MOBILE ATTENDANCE COMPACT ACTION BAR (Only when not on Overview) */}
      {mainTab !== 'overview' && (
        <div className="md:hidden flex items-center justify-between px-3 py-2 bg-white border-b border-slate-200 shrink-0 gap-2">
          <div className="relative flex-1 min-w-0">
            <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500 text-xs">
              search
            </span>
            <input
              type="text"
              placeholder="Tìm kiếm..."
              value={mainTab === 'leave' ? leaveSearchQuery : (mainTab === 'adjustment' ? adjSearchQuery : searchQuery)}
              onChange={(e) => {
                const val = e.target.value;
                if (mainTab === 'leave') setLeaveSearchQuery(val);
                else if (mainTab === 'adjustment') setAdjSearchQuery(val);
                else setSearchQuery(val);
              }}
              className="w-full bg-slate-50 border border-slate-200 rounded-md pl-8 pr-2 h-9 text-xs font-medium focus:outline-none focus:border-[#002060] focus:bg-white transition-all"
            />
          </div>

          <button
            type="button"
            onClick={() => setIsAttendanceFilterSheetOpen(true)}
            className="h-9 px-3 rounded-md border border-slate-200 bg-white text-slate-800 text-xs font-semibold flex items-center gap-1 shrink-0 cursor-pointer active:opacity-90 transition-all shadow-2xs relative"
            title="Bộ lọc chấm công"
          >
            <span className="material-symbols-outlined text-sm">tune</span>
            <span>Lọc</span>
            {(filterUser || selectedProject || filterDateFrom || filterDateTo) && (
              <span className="w-1.5 h-1.5 rounded-full bg-[#002060] shrink-0 absolute top-1 right-1" />
            )}
          </button>

          {mainTab === 'attendance' && (
            <button
              type="button"
              onClick={() => setShowCheckInModal(true)}
              className="h-9 w-9 flex items-center justify-center bg-[#002060] text-white rounded-md shadow-2xs shrink-0 active:opacity-90 transition-all cursor-pointer"
              title="Chấm công ngay"
            >
              <span className="material-symbols-outlined text-[18px]">fingerprint</span>
            </button>
          )}

          {mainTab === 'leave' && (
            <button
              type="button"
              onClick={() => { const todayStr = new Date().toISOString().slice(0, 10); setEditingLeave(null); setLeaveReason(''); setLeaveStartDate(todayStr); setLeaveEndDate(todayStr); setModalError(null); setShowLeaveModal(true); }}
              className="h-9 w-9 flex items-center justify-center bg-[#002060] text-white font-bold rounded-md shadow-2xs shrink-0 active:opacity-90 transition-all cursor-pointer"
              title="Tạo đơn xin nghỉ"
            >
              <span className="material-symbols-outlined text-[18px]">add</span>
            </button>
          )}

          {mainTab === 'adjustment' && (
            <button
              type="button"
              onClick={() => { setEditingAdj(null); setAdjReason(''); setModalError(null); setShowAdjModal(true); }}
              className="h-9 w-9 flex items-center justify-center bg-[#002060] text-white font-bold rounded-md shadow-2xs shrink-0 active:opacity-90 transition-all cursor-pointer"
              title="Tạo đơn bù công"
            >
              <span className="material-symbols-outlined text-[18px]">add</span>
            </button>
          )}
        </div>
      )}

      {/* DESKTOP TOOLBAR (Chỉ hiển thị trên Desktop >= 768px) */}
      {mainTab !== 'overview' && (
        <section className="hidden md:flex border-b border-slate-200 bg-white px-3 py-2 flex-wrap items-center justify-between gap-2 shrink-0 pr-14 sm:pr-16">
          <div className="flex items-center gap-2">
            <span className="page-title text-sm md:text-base font-extrabold text-slate-900 border-l-4 border-primary pl-2 shrink-0">
              Công và lương
            </span>
            <span className="material-symbols-outlined text-slate-500 text-[13px] shrink-0 select-none">
              arrow_forward_ios
            </span>
            <h1 className="text-sm md:text-base font-bold text-slate-700 shrink-0">
              {mainTab === 'attendance' ? (attendanceSubTab === 'timesheet' ? 'Bảng chấm công' : 'Nhật ký vào/ra') : mainTab === 'leave' ? 'Xin nghỉ' : 'Bù công'}
            </h1>
          </div>

          {/* Desktop-only Right controls (My/All switcher + Action Button) pushed to far right */}
          <div className="flex items-center gap-1.5 lg:gap-2 shrink-0 ml-auto">
          {canViewAll && (mainTab !== 'attendance' || attendanceSubTab === 'logs') && (
            <div className="ui-segment-wrap">
              <button
                onClick={() => setTab('my')}
                className={`ui-segment-btn transition-all cursor-pointer ${tab === 'my' ? 'bg-white text-slate-900 shadow-xs font-bold ring-1 ring-slate-200/80' : 'text-slate-600 hover:text-slate-900'}`}
              >Của tôi</button>
              <button
                onClick={() => setTab('all')}
                className={`ui-segment-btn transition-all cursor-pointer ${tab === 'all' ? 'bg-white text-slate-900 shadow-xs font-bold ring-1 ring-slate-200/80' : 'text-slate-600 hover:text-slate-900'}`}
              >Tất cả</button>
            </div>
          )}

          {mainTab === 'attendance' ? (
            attendanceSubTab === 'timesheet' ? (
              <div className="flex items-center gap-2">
                <div id="payroll-filter-slot" className="hidden md:flex items-center gap-1.5 shrink-0" />
                {(isSystemAdmin(user) || hasPermission(user, 'MANAGE_SETTINGS')) && (
                  <button
                    type="button"
                    onClick={() => setShowConfigModal(true)}
                    className="ui-btn-toolbar bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-bold rounded-md border border-indigo-200 transition-colors cursor-pointer shadow-xs active:scale-95"
                    title="Cài đặt hình thức chấm công (Theo ca / GPS / Thời gian)"
                  >
                    <span className="material-symbols-outlined text-[16px]">tune</span>
                    <span className="hidden sm:inline">Cài đặt chấm công</span>
                  </button>
                )}

                <div id="payroll-header-actions" className="flex items-center gap-1.5 shrink-0" />
              </div>
            ) : (
              <div className="flex items-center gap-2">
                {/* Desktop Date Filter for Attendance (Gộp vào nút Lọc) */}
                <div className="relative shrink-0">
                  {(() => {
                    const activeCount = [
                      filterUser,
                      filterLogType !== 'all' ? filterLogType : '',
                      filterLogProject !== 'all' ? filterLogProject : '',
                      filterDateFrom,
                      filterDateTo,
                    ].filter(Boolean).length;
                    const uniqueLogProjects = Array.from(new Set(logs.map((l) => l.projectName || l.projectId).filter(Boolean))) as string[];
                    return (
                      <>
                        <button
                          type="button"
                          onClick={() => setShowLogsFilterPopover((prev) => !prev)}
                          className={`ui-btn-toolbar rounded-md font-bold cursor-pointer transition-colors ${
                            activeCount > 0 || showLogsFilterPopover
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

                        {showLogsFilterPopover && (
                          <div className="fixed inset-0 z-40" onClick={() => setShowLogsFilterPopover(false)} />
                        )}

                        {showLogsFilterPopover && (
                          <div className="absolute right-0 top-full mt-1.5 w-[330px] bg-white border border-slate-200 rounded-xl shadow-xl p-3.5 z-[100] space-y-3">
                            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                              <span className="text-xs font-extrabold text-slate-800">Bộ lọc nhật ký</span>
                              {activeCount > 0 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setFilterUser('');
                                    setFilterLogType('all');
                                    setFilterLogProject('all');
                                    setFilterDateFrom('');
                                    setFilterDateTo('');
                                  }}
                                  className="text-[11px] font-bold text-rose-600 hover:underline cursor-pointer"
                                >
                                  Xóa bộ lọc
                                </button>
                              )}
                            </div>

                            {canViewAll && (
                              <div>
                                <label className="block text-[11px] font-bold text-slate-500 mb-1">Nhân viên</label>
                                <CustomSelect
                                  value={filterUser}
                                  onChange={(e) => setFilterUser(e.target.value)}
                                  searchable={true}
                                  className="w-full h-8 text-xs font-semibold bg-white border border-slate-200 rounded-lg"
                                >
                                  <option value="">Tất cả nhân viên</option>
                                  {businessEngineers.map((eng) => (
                                    <option key={eng.id} value={eng.name}>{eng.name}</option>
                                  ))}
                                </CustomSelect>
                              </div>
                            )}

                            <div>
                              <label className="block text-[11px] font-bold text-slate-500 mb-1">Hình thức / Ca</label>
                              <CustomSelect
                                variant="toolbar"
                                value={filterLogType}
                                onChange={(e) => setFilterLogType(e.target.value)}
                                className="w-full bg-slate-50 hover:bg-slate-100 text-slate-800"
                              >
                                <option value="all">Tất cả hình thức</option>
                                <option value="Theo giờ">Theo giờ</option>
                                <option value="Theo ngày">Theo ngày</option>
                              </CustomSelect>
                            </div>

                            <div>
                              <label className="block text-[11px] font-bold text-slate-500 mb-1">Dự án</label>
                              <CustomSelect
                                variant="toolbar"
                                value={filterLogProject}
                                onChange={(e) => setFilterLogProject(e.target.value)}
                                searchable={true}
                                className="w-full bg-slate-50 hover:bg-slate-100 text-slate-800"
                              >
                                <option value="all">Tất cả dự án</option>
                                {uniqueLogProjects.map((pName) => (
                                  <option key={pName} value={pName}>{pName}</option>
                                ))}
                              </CustomSelect>
                            </div>

                            <div>
                              <label className="block text-[11px] font-bold text-slate-500 mb-1">Khoảng ngày</label>
                              <div className="flex items-center gap-1.5 border border-transparent rounded-md px-2.5 h-8 bg-slate-50 overflow-hidden">
                                <span className="text-slate-500 text-[11px] shrink-0">Từ</span>
                                <input
                                  type="date"
                                  value={filterDateFrom}
                                  onChange={(e) => setFilterDateFrom(e.target.value)}
                                  className="bg-transparent border-none outline-none text-[11px] flex-1 min-w-0 w-full text-slate-700 cursor-pointer"
                                />
                                <span className="text-slate-300 shrink-0">|</span>
                                <span className="text-slate-500 text-[11px] shrink-0">Đến</span>
                                <input
                                  type="date"
                                  value={filterDateTo}
                                  onChange={(e) => setFilterDateTo(e.target.value)}
                                  className="bg-transparent border-none outline-none text-[11px] flex-1 min-w-0 w-full text-slate-700 cursor-pointer"
                                />
                              </div>
                            </div>
                          </div>
                        )}
                      </>
                    );
                  })()}
                </div>

                {/* User filter if viewing all */}
                {canViewAll && tab === 'all' && (
                  <div className="hidden lg:flex items-center gap-1">
                    <span className="material-symbols-outlined text-slate-500 text-[18px]">person</span>
                    <CustomSelect
                      variant="toolbar"
                      value={filterUser}
                      onChange={e => setFilterUser(e.target.value)}
                      searchable={true}
                      className="max-w-[190px]"
                    >
                      <option value="">Tất cả nhân viên</option>
                      {businessEngineers.map(e => (
                        <option key={e.id} value={e.id}>{e.name}</option>
                      ))}
                    </CustomSelect>
                  </div>
                )}

                {/* Desktop Search for Attendance */}
                <div className="relative flex items-center">
                  <span className="material-symbols-outlined absolute left-2 text-slate-500 text-sm pointer-events-none">search</span>
                  <input
                    type="text"
                    placeholder="Tìm kiếm..."
                    value={searchQuery}
                    onChange={e => setSearchQuery(e.target.value)}
                    className="pl-7 pr-6 py-1 bg-slate-100 border border-transparent rounded-md text-xs focus:ring-1 focus:ring-primary/30 focus:border-slate-300 focus:bg-white focus:outline-none h-8 w-24 md:w-28 lg:w-36 transition-colors"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="absolute right-2 text-slate-500 hover:text-slate-600 cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-xs">close</span>
                    </button>
                  )}
                </div>

                {/* Export file for Attendance */}
                {filteredLogs.length > 0 && (
                  <ImportExportDropdown
                    onExportExcel={handleExportMonthlyTitsmart}
                    onExportCsv={() => handleExportExcel('csv')}
                    onExportPdf={() => printCurrentView()}
                    onExportWord={() => handleExportExcel('docx')}
                    buttonClassName="!h-8"
                  />
                )}

                {(isSystemAdmin(user) || hasPermission(user, 'MANAGE_SETTINGS')) && (
                  <button
                    type="button"
                    onClick={() => setShowConfigModal(true)}
                    className="ui-btn-toolbar bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-bold rounded-md border border-indigo-200 transition-colors cursor-pointer shadow-xs active:scale-95"
                    title="Cài đặt hình thức chấm công (Theo ca / GPS / Thời gian)"
                  >
                    <span className="material-symbols-outlined text-[16px]">tune</span>
                    <span className="hidden sm:inline">Cài đặt chấm công</span>
                  </button>
                )}

                <div id="payroll-header-actions" className="flex items-center gap-1.5 shrink-0" />
              </div>
            )
          ) : mainTab === 'leave' ? (
            <div className="flex items-center gap-2">
              {/* Desktop Date Filter for Leave (Gộp vào nút Lọc) */}
              <div className="relative shrink-0">
                {(() => {
                  const activeCount = [
                    canViewAll && filterUser ? filterUser : '',
                    filterLeaveType !== 'all' ? filterLeaveType : '',
                    filterLeaveStatus !== 'all' ? filterLeaveStatus : '',
                    leaveFilterDateFrom,
                    leaveFilterDateTo,
                  ].filter(Boolean).length;
                  return (
                    <>
                      <button
                        type="button"
                        onClick={() => setShowLeaveFilterPopover((prev) => !prev)}
                        className={`ui-btn-toolbar rounded-md font-bold cursor-pointer transition-colors ${
                          activeCount > 0 || showLeaveFilterPopover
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

                      {showLeaveFilterPopover && (
                        <div className="fixed inset-0 z-40" onClick={() => setShowLeaveFilterPopover(false)} />
                      )}

                      {showLeaveFilterPopover && (
                        <div className="absolute right-0 top-full mt-1.5 w-[330px] bg-white border border-slate-200 rounded-xl shadow-xl p-3.5 z-[100] space-y-3">
                          <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                            <span className="text-xs font-extrabold text-slate-800">Bộ lọc xin nghỉ</span>
                            {activeCount > 0 && (
                              <button
                                type="button"
                                onClick={() => {
                                  if (canViewAll) setFilterUser('');
                                  setFilterLeaveType('all');
                                  setFilterLeaveStatus('all');
                                  setLeaveFilterDateFrom('');
                                  setLeaveFilterDateTo('');
                                }}
                                className="text-[11px] font-bold text-rose-600 hover:underline cursor-pointer"
                              >
                                Xóa bộ lọc
                              </button>
                            )}
                          </div>

                          {canViewAll && (
                            <div>
                              <label className="block text-[11px] font-bold text-slate-500 mb-1">Nhân viên</label>
                              <CustomSelect
                                variant="toolbar"
                                value={filterUser}
                                onChange={(e) => setFilterUser(e.target.value)}
                                searchable={true}
                                className="w-full bg-slate-50 hover:bg-slate-100 text-slate-800"
                              >
                                <option value="">Tất cả nhân viên</option>
                                {engineers.map((eng) => (
                                  <option key={eng.id} value={eng.name}>{eng.name}</option>
                                ))}
                              </CustomSelect>
                            </div>
                          )}

                          <div>
                            <label className="block text-[11px] font-bold text-slate-500 mb-1">Loại nghỉ</label>
                            <CustomSelect
                              variant="toolbar"
                              value={filterLeaveType}
                              onChange={(e) => setFilterLeaveType(e.target.value)}
                              className="w-full bg-slate-50 hover:bg-slate-100 text-slate-800"
                            >
                              <option value="all">Tất cả loại nghỉ</option>
                              <option value="annual">Nghỉ phép năm</option>
                              <option value="sick">Nghỉ ốm</option>
                              <option value="unpaid">Nghỉ không lương</option>
                              <option value="other">Khác</option>
                            </CustomSelect>
                          </div>

                          <div>
                            <label className="block text-[11px] font-bold text-slate-500 mb-1">Trạng thái</label>
                            <CustomSelect
                              variant="toolbar"
                              value={filterLeaveStatus}
                              onChange={(e) => setFilterLeaveStatus(e.target.value)}
                              className="w-full bg-slate-50 hover:bg-slate-100 text-slate-800"
                            >
                              <option value="all">Tất cả trạng thái</option>
                              <option value="pending">Chờ duyệt</option>
                              <option value="approved">Đã duyệt</option>
                              <option value="rejected">Từ chối</option>
                            </CustomSelect>
                          </div>

                          <div>
                            <label className="block text-[11px] font-bold text-slate-500 mb-1">Khoảng ngày</label>
                            <div className="flex items-center gap-1.5 border border-transparent rounded-md px-2.5 h-8 bg-slate-50 overflow-hidden">
                              <span className="text-slate-500 text-[11px] shrink-0">Từ</span>
                              <input
                                type="date"
                                value={leaveFilterDateFrom}
                                onChange={(e) => setLeaveFilterDateFrom(e.target.value)}
                                className="bg-transparent border-none outline-none text-[11px] flex-1 min-w-0 w-full text-slate-700 cursor-pointer"
                              />
                              <span className="text-slate-300 shrink-0">|</span>
                              <span className="text-slate-500 text-[11px] shrink-0">Đến</span>
                              <input
                                type="date"
                                value={leaveFilterDateTo}
                                onChange={(e) => setLeaveFilterDateTo(e.target.value)}
                                className="bg-transparent border-none outline-none text-[11px] flex-1 min-w-0 w-full text-slate-700 cursor-pointer"
                              />
                            </div>
                          </div>
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>

              {/* Desktop Search for Leave */}
              <div className="relative flex items-center">
                <span className="material-symbols-outlined absolute left-2 text-slate-500 text-sm pointer-events-none">search</span>
                <input
                  type="text"
                  placeholder="Tìm kiếm nghỉ phép..."
                  value={leaveSearchQuery}
                  onChange={e => setLeaveSearchQuery(e.target.value)}
                  className="pl-7 pr-6 py-1 bg-slate-100 border border-transparent rounded-md text-xs focus:ring-1 focus:ring-primary/30 focus:border-slate-300 focus:bg-white focus:outline-none h-8 w-24 md:w-28 lg:w-40 transition-colors"
                />
                {leaveSearchQuery && (
                  <button
                    type="button"
                    onClick={() => setLeaveSearchQuery('')}
                    className="absolute right-2 text-slate-500 hover:text-slate-600 cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-xs">close</span>
                  </button>
                )}
              </div>

              {leaves.length > 0 && (
                <ImportExportDropdown
                  onExportExcel={() => handleExportLeavesExcel('xlsx')}
                  onExportCsv={() => handleExportLeavesExcel('csv')}
                  onExportPdf={() => printCurrentView()}
                  onExportWord={() => handleExportLeavesExcel('docx')}
                  buttonClassName="!h-8"
                />
              )}
              <button
                onClick={() => { const todayStr = new Date().toISOString().slice(0, 10); setEditingLeave(null); setLeaveReason(''); setLeaveStartDate(todayStr); setLeaveEndDate(todayStr); setModalError(null); setShowLeaveModal(true); }}
                className="ui-btn-toolbar bg-primary hover:bg-blue-800 text-white font-bold rounded-md shadow-sm transition-colors cursor-pointer active:scale-95"
                title="Tạo đơn xin nghỉ"
              >
                <span className="material-symbols-outlined text-[18px]">add</span>
                <span>Tạo đơn xin nghỉ</span>
              </button>
            </div>
          ) : mainTab === 'adjustment' ? (
            <div className="flex items-center gap-1.5 lg:gap-2">
              {/* Desktop Filter Bar for Adjustment Tab */}
              <div className="flex items-center gap-1.5 lg:gap-2">
                <div className="relative shrink-0">
                  {(() => {
                    const activeCount = [
                      canViewAll && filterUser ? filterUser : '',
                      adjTypeFilter,
                      filterAdjStatus !== 'all' ? filterAdjStatus : '',
                      adjFilterDateFrom,
                      adjFilterDateTo,
                    ].filter(Boolean).length;
                    return (
                      <>
                        <button
                          type="button"
                          onClick={() => setShowAdjFilterPopover((prev) => !prev)}
                          className={`ui-btn-toolbar rounded-md font-bold cursor-pointer transition-colors ${
                            activeCount > 0 || showAdjFilterPopover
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

                        {showAdjFilterPopover && (
                          <div className="fixed inset-0 z-40" onClick={() => setShowAdjFilterPopover(false)} />
                        )}

                        {showAdjFilterPopover && (
                          <div className="absolute right-0 top-full mt-1.5 w-[330px] bg-white border border-slate-200 rounded-xl shadow-xl p-3.5 z-[100] space-y-3">
                            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                              <span className="text-xs font-extrabold text-slate-800">Bộ lọc bù công</span>
                              {activeCount > 0 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (canViewAll) setFilterUser('');
                                    setAdjTypeFilter('');
                                    setFilterAdjStatus('all');
                                    setAdjFilterDateFrom('');
                                    setAdjFilterDateTo('');
                                  }}
                                  className="text-[11px] font-bold text-rose-600 hover:underline cursor-pointer"
                                >
                                  Xóa bộ lọc
                                </button>
                              )}
                            </div>

                            {canViewAll && (
                              <div>
                                <label className="block text-[11px] font-bold text-slate-500 mb-1">Nhân viên</label>
                                <CustomSelect
                                  variant="toolbar"
                                  value={filterUser}
                                  onChange={(e) => setFilterUser(e.target.value)}
                                  searchable={true}
                                  className="w-full bg-slate-50 hover:bg-slate-100 text-slate-800"
                                >
                                  <option value="">Tất cả nhân viên</option>
                                  {businessEngineers.map((eng) => (
                                    <option key={eng.id} value={eng.name}>{eng.name}</option>
                                  ))}
                                </CustomSelect>
                              </div>
                            )}

                            <div>
                              <label className="block text-[11px] font-bold text-slate-500 mb-1">Loại bù</label>
                              <CustomSelect
                                variant="toolbar"
                                value={adjTypeFilter}
                                onChange={(e) => setAdjTypeFilter(e.target.value)}
                                className="w-full bg-slate-50 hover:bg-slate-100 text-slate-800"
                              >
                                <option value="">Tất cả loại bù</option>
                                <option value="Bù vào ca">Bù vào ca</option>
                                <option value="Bù ra ca">Bù ra ca</option>
                                <option value="Bù cả ngày">Bù cả ngày</option>
                              </CustomSelect>
                            </div>

                            <div>
                              <label className="block text-[11px] font-bold text-slate-500 mb-1">Trạng thái</label>
                              <CustomSelect
                                variant="toolbar"
                                value={filterAdjStatus}
                                onChange={(e) => setFilterAdjStatus(e.target.value)}
                                className="w-full bg-slate-50 hover:bg-slate-100 text-slate-800"
                              >
                                <option value="all">Tất cả trạng thái</option>
                                <option value="pending">Chờ duyệt</option>
                                <option value="approved">Đã duyệt</option>
                                <option value="rejected">Từ chối</option>
                              </CustomSelect>
                            </div>

                            <div>
                              <label className="block text-[11px] font-bold text-slate-500 mb-1">Khoảng ngày</label>
                              <div className="flex items-center gap-1.5 border border-transparent rounded-md px-2.5 h-8 bg-slate-50 overflow-hidden">
                                <span className="text-slate-500 text-[11px] shrink-0">Từ</span>
                                <input
                                  type="date"
                                  value={adjFilterDateFrom}
                                  onChange={(e) => setAdjFilterDateFrom(e.target.value)}
                                  className="bg-transparent border-none outline-none text-[11px] flex-1 min-w-0 w-full text-slate-700 cursor-pointer"
                                />
                                <span className="text-slate-300 shrink-0">|</span>
                                <span className="text-slate-500 text-[11px] shrink-0">Đến</span>
                                <input
                                  type="date"
                                  value={adjFilterDateTo}
                                  onChange={(e) => setAdjFilterDateTo(e.target.value)}
                                  className="bg-transparent border-none outline-none text-[11px] flex-1 min-w-0 w-full text-slate-700 cursor-pointer"
                                />
                              </div>
                            </div>
                          </div>
                        )}
                      </>
                    );
                  })()}
                </div>

                <div className="relative flex items-center">
                  <span className="material-symbols-outlined absolute left-2 text-slate-500 text-sm pointer-events-none">search</span>
                  <input
                    type="text"
                    placeholder="Tìm kiếm..."
                    value={adjSearchQuery}
                    onChange={e => setAdjSearchQuery(e.target.value)}
                    className="pl-7 pr-6 py-1 bg-slate-100 border border-transparent rounded-md text-xs focus:ring-1 focus:ring-primary/30 focus:border-slate-300 focus:bg-white focus:outline-none h-8 w-20 md:w-24 lg:w-32 transition-colors"
                  />
                  {adjSearchQuery && (
                    <button type="button" onClick={() => setAdjSearchQuery('')} className="absolute right-2 text-slate-500 hover:text-slate-600 cursor-pointer">
                      <span className="material-symbols-outlined text-xs">close</span>
                    </button>
                  )}
                </div>
              </div>

              {displayedAdjustments.length > 0 && (
                <ImportExportDropdown
                  onExportExcel={() => handleExportAdjustmentsExcel('xlsx')}
                  onExportCsv={() => handleExportAdjustmentsExcel('csv')}
                  onExportPdf={() => printCurrentView()}
                  onExportWord={() => handleExportAdjustmentsExcel('docx')}
                  buttonClassName="!h-8"
                />
              )}

              <button
                onClick={() => { setEditingAdj(null); setAdjReason(''); setModalError(null); setShowAdjModal(true); }}
                className="ui-btn-toolbar bg-primary hover:bg-blue-800 text-white font-bold rounded-md shadow-sm transition-colors cursor-pointer active:scale-95"
                title="Tạo yêu cầu chấm công bù"
              >
                <span className="material-symbols-outlined text-[18px]">add</span>
                <span>Tạo bù công</span>
              </button>
            </div>
          ) : null}
        </div>
      </section>
      )}

      {isOpsErp && (
        <div className="hidden md:flex ui-tab-bar px-4 border-[#D4D4D8] shrink-0">
          {([
            { key: 'overview', main: 'overview', label: 'Tổng quan', icon: 'analytics' },
            { key: 'timesheet', main: 'attendance', sub: 'timesheet', label: 'Bảng chấm công & Lương', icon: 'calendar_month' },
            { key: 'logs', main: 'attendance', sub: 'logs', label: 'Nhật ký vào/ra', icon: 'fingerprint' },
            { key: 'leave', main: 'leave', label: 'Xin nghỉ', icon: 'event_busy' },
            { key: 'adjustment', main: 'adjustment', label: 'Bù công', icon: 'edit_calendar' },
          ] as const).map((t) => {
            const isTabActive =
              mainTab === t.main &&
              (!('sub' in t) || attendanceSubTab === t.sub);
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => {
                  setMainTab(t.main);
                  if ('sub' in t && t.sub) setAttendanceSubTab(t.sub);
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

      {mainTab === 'overview' ? (
        <AttendanceOverviewTab
          logs={logs}
          leaves={leaves}
          adjustments={adjustments}
          engineers={businessEngineers}
          projects={projects}
          loading={loading}
          canViewAll={canViewAll}
          isAdmin={isAdmin}
          onNavigateTab={(targetTab, opts) => {
            if (opts?.dateFrom) setFilterDateFrom(opts.dateFrom);
            if (opts?.dateTo) setFilterDateTo(opts.dateTo);
            if (opts?.userId && canViewAll) {
              setTab('all');
              setFilterUser(opts.userId);
            }
            if (targetTab === 'payroll') {
              setMainTab('attendance');
              setAttendanceSubTab('timesheet');
              return;
            }
            if (targetTab === 'attendance') {
              setAttendanceSubTab(opts?.subTab || 'logs');
            }
            setMainTab(targetTab);
          }}
        />
      ) : mainTab === 'attendance' ? (
        attendanceSubTab === 'timesheet' ? (
          /* BẢNG CHẤM CÔNG & LƯƠNG TRỰC TIẾP TRONG TAB CHẤM CÔNG */
          <div className="flex-1 w-full max-w-full overflow-y-auto bg-slate-50 flex flex-col">
            <PullToRefresh
              onRefresh={async () => {
                await Promise.all([fetchLogs(true), fetchLeaves(true), fetchAdjustments()]);
              }}
              className="flex-1 w-full"
            >
              <MonthlyPayrollTab
                onCheckIn={() => setShowCheckInModal(true)}
                logs={logs}
                leaves={leaves}
                adjustments={adjustments}
                showToast={showToast}
                isAdmin={isAdmin}
                canViewAll={canViewAll}
                externalSearchQuery={searchQuery}
                onRefresh={async () => {
                  await Promise.all([fetchLogs(true), fetchLeaves(true), fetchAdjustments()]);
                }}
              />
            </PullToRefresh>
          </div>
        ) : (
          <div className="flex-1 w-full max-w-full overflow-hidden flex flex-col bg-slate-50">

          {/* Attendance Table Area */}
          <div className="flex-1 overflow-hidden flex flex-col bg-white">
            <PullToRefresh
              onRefresh={async () => {
                await Promise.all([fetchLogs(true), fetchLeaves(true)]);
              }}
              className="flex-1"
            >
              {loading ? (
                <div className="p-8 text-center text-slate-500 text-sm">Đang tải lịch sử chấm công...</div>
              ) : filteredLogs.length === 0 ? (
                <div className="p-8 text-center text-slate-500 text-sm">Chưa có bản ghi chấm công nào.</div>
              ) : (
                <>
                {/* Mobile Check-in Logs List (Flush Zero-Margin) */}
                <div className="md:hidden w-full bg-white divide-y divide-slate-200 pb-[calc(80px+env(safe-area-inset-bottom,0px))]">
                  {logsPagination.displayedItems.map((log) => (
                    <div key={log.id} className="w-full px-3 py-3 bg-white">
                      {/* Row 1: Employee + Shift + Time */}
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1 flex items-center flex-wrap gap-1.5">
                          <span className="text-sm font-bold text-slate-900">{log.userName}</span>
                          {log.shiftName ? (
                            <>
                              <InfoText subtleBg className="font-bold text-slate-700">
                                {log.shiftName}
                              </InfoText>
                              {log.shiftStatus === 'late' && (
                                <StatusDot
                                  status={`Trễ ${log.shiftLateMinutes || ''}p`}
                                  tone="warning"
                                />
                              )}
                              {log.shiftStatus === 'on_time' && (
                                <StatusDot status="Đúng giờ" tone="success" />
                              )}
                            </>
                          ) : (
                            <InfoText>Theo giờ</InfoText>
                          )}
                        </div>

                        <span className="shrink-0 text-right text-xs font-semibold tabular-nums text-slate-700 whitespace-nowrap">
                          {formatDateTime(log.checkInTime)}
                        </span>
                      </div>

                      {/* Row 2: Project, GPS Location Link & Notes */}
                      <div className="flex flex-col gap-1.5 mt-2 text-[11px]">
                        {log.projectName && (
                          <div className="inline-flex items-center gap-1 text-slate-700 font-medium min-w-0">
                            <span className="material-symbols-outlined text-[14px] text-slate-500 shrink-0">folder</span>
                            <span className="truncate">{log.projectName}{log.stationName ? ` · ${log.stationName}` : ''}</span>
                          </div>
                        )}

                        {log.checkInLat && log.checkInLng && (
                          <a
                            href={getGoogleMapsLink(log.checkInLat, log.checkInLng)}
                            target="_blank"
                            rel="noreferrer"
                            className={`inline-flex w-fit items-center gap-1.5 text-xs font-sans tabular-nums hover:underline ${
                              log.checkInWithinRadius === false ? 'text-rose-700 font-bold' : 'text-slate-800 font-semibold'
                            }`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                log.checkInWithinRadius === false
                                  ? 'bg-rose-600'
                                  : log.workLocationType === 'remote'
                                  ? 'bg-sky-600'
                                  : 'bg-emerald-600'
                              }`}
                            />
                            <span>
                              {`${log.checkInLat!.toFixed(4)}, ${log.checkInLng!.toFixed(4)}`}
                              {log.checkInDistanceMeters !== undefined && log.checkInDistanceMeters !== null
                                ? ` • ${formatDistance(log.checkInDistanceMeters)}`
                                : ''}
                            </span>
                            {log.checkInWithinRadius === false && (
                              <span className="text-[11px] font-semibold text-rose-700 whitespace-nowrap">
                                Ngoài BK
                              </span>
                            )}
                          </a>
                        )}

                        {log.notes && (
                          <div className="text-slate-500 italic line-clamp-2">
                            Ghi chú: {log.notes}
                          </div>
                        )}
                      </div>

                      {/* Row 3: Image & Delete Action */}
                      {(log.checkInImage || log.checkOutImage || isAdmin) && (
                        <div className="flex items-center gap-2 mt-2 pt-1.5 border-t border-slate-100">
                          {(log.checkInImage || log.checkOutImage) && (
                            <button
                              type="button"
                              onClick={() => {
                                setViewLogMeta(log);
                                setViewImage(log.checkInImage || log.checkOutImage || null);
                              }}
                              // allow-badge-border
                              className="h-7 px-2.5 rounded-md bg-blue-50 border border-blue-200 text-[#002060] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer active:opacity-90 transition-all shadow-2xs"
                            >
                              <span className="material-symbols-outlined text-sm">image</span>
                              <span>Xem ảnh</span>
                            </button>
                          )}

                          {isAdmin && (
                            <button
                              type="button"
                              onClick={() => setDeleteId(log.id)}
                              // allow-badge-border
                              className="h-7 px-2.5 rounded-md bg-rose-50 border border-rose-200 text-rose-600 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer active:opacity-90 transition-all shadow-2xs"
                            >
                              <span className="material-symbols-outlined text-sm">delete</span>
                              <span>Xóa</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                {/* Desktop Table View */}
                <div onScroll={logsPagination.handleScroll} className="hidden md:block w-full overflow-x-auto overflow-y-auto table-scrollbar custom-scrollbar flex-1">
                  <table className="w-full text-left border-collapse text-xs table-fixed min-w-[900px]">
                  <colgroup>
                    <col style={{ width: colWidths.col_user }} />
                    <col style={{ width: colWidths.col_shift }} />
                    <col style={{ width: colWidths.col_time }} />
                    <col style={{ width: colWidths.col_gps }} />
                    <col style={{ width: colWidths.col_project }} />
                    <col style={{ width: colWidths.col_notes }} />
                    <col style={{ width: colWidths.col_image }} />
                    {isAdmin && <col style={{ width: colWidths.col_status }} />}
                  </colgroup>
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-100/70 text-slate-600 font-bold uppercase sticky top-0 z-10 text-[11px] sm:text-xs select-none">
                      <th className="py-2 px-2.5 leading-tight break-words relative group/th">
                        <span>Nhân viên</span>
                        <ColumnResizeHandle colKey="col_user" onResizeStart={startColResize} />
                      </th>
                      <th className="py-2 px-2.5 leading-tight break-words relative group/th">
                        <span>Hình thức / Ca</span>
                        <ColumnResizeHandle colKey="col_shift" onResizeStart={startColResize} />
                      </th>
                      <th className="py-2 px-2.5 leading-tight break-words relative group/th">
                        <span>Thời gian</span>
                        <ColumnResizeHandle colKey="col_time" onResizeStart={startColResize} />
                      </th>
                      <th className="py-2 px-2.5 leading-tight break-words relative group/th">
                        <span>Vị trí GPS</span>
                        <ColumnResizeHandle colKey="col_gps" onResizeStart={startColResize} />
                      </th>
                      <th className="py-2 px-2.5 leading-tight break-words relative group/th">
                        <span>Dự án</span>
                        <ColumnResizeHandle colKey="col_project" onResizeStart={startColResize} />
                      </th>
                      <th className="py-2 px-2.5 leading-tight break-words relative group/th">
                        <span>Ghi chú</span>
                        <ColumnResizeHandle colKey="col_notes" onResizeStart={startColResize} />
                      </th>
                      <th className="py-2 px-2 text-center leading-tight break-words relative group/th">
                        <span>Hình ảnh</span>
                        <ColumnResizeHandle colKey="col_image" onResizeStart={startColResize} />
                      </th>
                      {isAdmin && <th className="py-2 px-1.5 text-center leading-tight">TT</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {logsPagination.displayedItems.map((log) => (
                      <tr key={log.id} className="hover:bg-slate-50 transition-colors">
                        <td className="py-1.5 px-2.5 font-bold text-slate-800">{log.userName}</td>
                        <td className="py-1.5 px-2.5 whitespace-nowrap">
                          {log.shiftName ? (
                            <div className="flex items-center gap-1.5">
                              <span className="font-bold text-slate-800 text-xs">{log.shiftName}</span>
                              {log.shiftStatus === 'late' && (
                                <StatusDot
                                  status={`Trễ ${log.shiftLateMinutes || ''}p`}
                                  tone="warning"
                                />
                              )}
                              {log.shiftStatus === 'on_time' && (
                                <StatusDot status="Đúng giờ" tone="success" />
                              )}
                            </div>
                          ) : (
                            <span className="text-slate-500 font-medium text-xs">Theo giờ</span>
                          )}
                        </td>
                        <td className="py-1.5 px-2.5 text-slate-700 font-medium whitespace-nowrap">
                          {formatDateTime(log.checkInTime)}
                        </td>
                        <td className="py-1.5 px-2.5 max-w-0">
                          {log.checkInLat && log.checkInLng ? (
                            <a
                              href={getGoogleMapsLink(log.checkInLat, log.checkInLng)}
                              target="_blank"
                              rel="noreferrer"
                              className={`inline-flex max-w-full items-center gap-1.5 text-xs font-sans tabular-nums hover:underline ${
                                log.checkInWithinRadius === false ? 'text-rose-700 font-bold' : 'text-slate-800 font-semibold'
                              }`}
                              title={`Xem vị trí trên Google Maps (${log.checkInLocationName || ''} - Cách điểm chấm công ${formatDistance(log.checkInDistanceMeters)})`}
                            >
                              <span
                                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                  log.checkInWithinRadius === false
                                    ? 'bg-rose-600'
                                    : log.workLocationType === 'remote'
                                    ? 'bg-sky-600'
                                    : 'bg-emerald-600'
                                }`}
                              />
                              <span className="truncate">
                                {`${log.checkInLat!.toFixed(4)}, ${log.checkInLng!.toFixed(4)}`}
                                {log.checkInDistanceMeters !== undefined && log.checkInDistanceMeters !== null
                                  ? ` • ${formatDistance(log.checkInDistanceMeters)}`
                                  : ''}
                              </span>
                              {log.checkInWithinRadius === false && (
                                <span className="text-[11px] font-semibold text-rose-700 whitespace-nowrap shrink-0">
                                  Ngoài BK
                                </span>
                              )}
                            </a>
                          ) : (
                            <span className="text-slate-300">—</span>
                          )}
                        </td>
                        <td className="py-1.5 px-2.5 text-slate-600 max-w-[200px] truncate" title={[log.projectName, log.stationName].filter(Boolean).join(' · ')}>
                          {log.projectName || <span className="text-slate-500">—</span>}
                          {log.stationName && <div className="text-[11px] text-slate-500 truncate">{log.stationName}</div>}
                        </td>
                        <td className="py-1.5 px-2.5 text-slate-600 max-w-[200px] truncate" title={log.notes}>
                          {log.notes || <span className="text-slate-500">—</span>}
                        </td>
                        <td className="py-1.5 px-2 text-center whitespace-nowrap">
                          {log.checkInImage || log.checkOutImage ? (
                            <button
                              onClick={() => {
                                setViewLogMeta(log);
                                setViewImage(log.checkInImage || log.checkOutImage || null);
                              }}
                              // allow-badge-border
                              className="inline-flex items-center gap-1 text-primary hover:text-blue-700 transition-colors bg-blue-50 px-2 py-0.5 rounded border border-blue-100 text-[11px] font-bold cursor-pointer"
                            >
                              <span className="material-symbols-outlined text-[13px]">image</span>
                              <span>Xem ảnh</span>
                            </button>
                          ) : (
                            <span className="text-slate-300 text-xs">—</span>
                          )}
                        </td>
                        {isAdmin && (
                          <td className="py-1.5 px-1.5 text-center whitespace-nowrap">
                            <button onClick={() => setDeleteId(log.id)} className="w-7 h-7 rounded-full inline-flex items-center justify-center text-slate-500 hover:text-red-500 hover:bg-red-50 transition-colors">
                              <span className="material-symbols-outlined text-[18px]">delete</span>
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <TablePaginationFooter pagination={logsPagination} unitLabel="lượt" />
              </>
            )}
            </PullToRefresh>
          </div>
        </div>
        )
      ) : mainTab === 'leave' ? (
        /* Tab Xin nghỉ phép */
        <div className="flex-1 w-full max-w-full overflow-hidden flex flex-col bg-slate-50">

          <PullToRefresh
            onRefresh={async () => {
              await Promise.all([fetchLeaves(true), fetchLogs(true)]);
            }}
            className="flex-1 bg-slate-50 md:bg-white flex flex-col"
          >
            {/* Widget Thống kê Quỹ Phép Năm & Tình hình Bù trừ Lũy kế */}
            {myLeaveBalance && (
              <>
                {/* Mobile View: Single 4-Column Row */}
                <div className="md:hidden grid grid-cols-4 w-full bg-white border-b border-slate-200 divide-x divide-slate-200 select-none text-center py-2 px-1">
                  <div className="px-1 text-center">
                    <div className="text-sm font-extrabold tabular-nums text-slate-900 leading-tight">
                      {myLeaveBalance.totalAccruedToDate} / 12
                    </div>
                    <div className="text-[11px] font-semibold text-slate-500 truncate mt-0.5">Lũy kế</div>
                  </div>
                  <div className="px-1 text-center">
                    <div className="text-sm font-extrabold tabular-nums text-emerald-700 leading-tight">
                      {myLeaveBalance.totalPaidLeaveUsed}
                    </div>
                    <div className="text-[11px] font-semibold text-slate-500 truncate mt-0.5">Đã dùng</div>
                  </div>
                  <div className="px-1 text-center">
                    <div className="text-sm font-extrabold tabular-nums text-[#002060] leading-tight">
                      {myLeaveBalance.currentRemainingLeave}
                    </div>
                    <div className="text-[11px] font-semibold text-slate-500 truncate mt-0.5">Khả dụng</div>
                  </div>
                  <div className="px-1 text-center">
                    <div className={`text-sm font-extrabold tabular-nums leading-tight ${myLeaveBalance.totalUnpaidLeave > 0 ? 'text-rose-600' : 'text-slate-700'}`}>
                      {myLeaveBalance.totalUnpaidLeave}
                    </div>
                    <div className="text-[11px] font-semibold text-slate-500 truncate mt-0.5">Vắng (V)</div>
                  </div>
                </div>

                {/* Desktop View */}
                <div className="hidden md:flex mx-6 py-2 border-b border-slate-200/80 items-center justify-between gap-3">
                  <div className="flex items-center gap-2 flex-wrap">
                    {canViewAll && tab === 'all' && (
                      <div className="w-36">
                        <CustomSelect
                          value={leaveSelectedUser}
                          onChange={e => setLeaveSelectedUser(e.target.value)}
                          className="px-2 py-0.5 border border-slate-200 rounded-lg text-xs font-bold bg-slate-50 outline-none h-7"
                        >
                          <option value="me">{user?.name} (Cá nhân)</option>
                          {businessEngineers.map(e => (
                            <option key={e.id} value={e.id}>{e.name}</option>
                          ))}
                        </CustomSelect>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-3 text-xs tabular-nums">
                    <span className="text-slate-600 font-medium">
                      <span className="text-[11px] text-slate-500 font-semibold uppercase mr-1">Lũy kế:</span>
                      <b className="text-slate-900 font-bold">{myLeaveBalance.totalAccruedToDate}/12</b>
                    </span>
                    <span className="text-slate-300">|</span>
                    <span className="text-slate-600 font-medium">
                      <span className="text-[11px] text-slate-500 font-semibold uppercase mr-1">Đã dùng:</span>
                      <b className="text-emerald-700 font-bold">{myLeaveBalance.totalPaidLeaveUsed} ngày</b>
                    </span>
                    <span className="text-slate-300">|</span>
                    <span className="text-slate-600 font-medium">
                      <span className="text-[11px] text-slate-500 font-semibold uppercase mr-1">Khả dụng:</span>
                      <b className="text-[#002060] font-bold">{myLeaveBalance.currentRemainingLeave} ngày</b>
                    </span>
                    <span className="text-slate-300">|</span>
                    <span className="text-slate-600 font-medium">
                      <span className="text-[11px] text-slate-500 font-semibold uppercase mr-1">Vắng (V):</span>
                      <b className={myLeaveBalance.totalUnpaidLeave > 0 ? 'text-rose-700 font-bold' : 'text-slate-700 font-bold'}>
                        {myLeaveBalance.totalUnpaidLeave} ngày
                      </b>
                    </span>
                  </div>
                </div>
              </>
            )}
            {leavesLoading ? (
              <div className="p-12 flex flex-col items-center justify-center gap-3 text-slate-500">
                <div /* allow-badge-border */ className="w-8 h-8 border-3 border-primary/20 border-t-primary rounded-full animate-spin" />
                <span className="text-xs font-semibold text-slate-500">Đang tải danh sách nghỉ phép...</span>
              </div>
            ) : displayedLeaves.length === 0 ? (
              <div className="p-12 text-center text-slate-500 text-xs sm:text-sm flex flex-col items-center justify-center gap-2">
                <span className="material-symbols-outlined text-4xl text-slate-300">event_busy</span>
                <span>Chưa có đơn xin nghỉ phép nào.</span>
              </div>
            ) : (
              <>
                {/* Mobile Leave Cards List (Flush Zero-Margin) */}
                <div className="md:hidden w-full bg-white divide-y divide-slate-200 pb-[calc(80px+env(safe-area-inset-bottom,0px))]">
                  {displayedLeaves.map((l, idx) => {
                    const isMatch = Boolean(highlightLeaveId && l.id === highlightLeaveId);
                    const reviewPerm = checkCanReviewLeave(l);
                    const canReviewStep1 = reviewPerm ? reviewPerm.canReviewStep1 : false;
                    const canReviewStep2 = reviewPerm ? reviewPerm.canReviewStep2 : false;

                    return (
                      <div
                        key={l.id}
                        onClick={() => setIsHighlightActive(false)}
                        className={`w-full px-3 py-3 active:bg-slate-50 transition-colors cursor-pointer relative ${
                          isMatch ? 'bg-amber-50/70 border-l-4 border-l-amber-500' : ''
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="w-5 h-5 rounded-full bg-slate-100 text-slate-500 font-bold text-[11px] flex items-center justify-center shrink-0">
                              {idx + 1}
                            </span>
                            <div>
                              <h4 className="text-xs font-bold text-slate-800">{l.userName}</h4>
                              <p className="text-[11px] text-slate-500 font-medium">
                                {formatDate(l.startDate)} → {formatDate(l.endDate)} ({l.totalDays} ngày{l.session === 'MORNING' ? ' • Sáng' : l.session === 'AFTERNOON' ? ' • Chiều' : ''})
                              </p>
                            </div>
                          </div>
                          <div>
                            {l.status === 'PENDING_STEP1' && (
                              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-amber-700 whitespace-nowrap">
                                <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                                Chờ Quản lý duyệt
                              </span>
                            )}
                            {l.status === 'PENDING' && (
                              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-amber-700 whitespace-nowrap">
                                <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                                {l.step1ReviewerId ? 'Chờ Quản lý duyệt' : 'Chờ Lãnh đạo duyệt'}
                              </span>
                            )}
                            {l.status === 'APPROVED_STEP1' && (
                              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#002060] whitespace-nowrap">
                                <span className="w-1.5 h-1.5 rounded-full bg-[#2563EB]" />
                                Quản lý đã duyệt • Chờ Lãnh đạo
                              </span>
                            )}
                            {l.status === 'APPROVED' && (
                              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700 whitespace-nowrap">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-600" />
                                Đã duyệt hoàn tất
                              </span>
                            )}
                            {l.status === 'REJECTED' && (
                              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-rose-700 whitespace-nowrap">
                                <span className="w-1.5 h-1.5 rounded-full bg-rose-600" />
                                Từ chối
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-100 text-xs space-y-1.5">
                          <div className="flex items-center justify-between text-slate-600">
                            <span className="font-semibold text-slate-500">Loại nghỉ:</span>
                            <span className="font-bold text-slate-800">{l.leaveType}</span>
                          </div>
                          <div className="text-slate-600">
                            <span className="font-semibold text-slate-500">Lý do: </span>
                            <span>{l.reason}</span>
                          </div>
                          <div className="grid grid-cols-2 gap-2 pt-1.5 border-t border-slate-200/60 text-[11px]">
                            <div>
                              <span className="text-slate-500 font-semibold block">Quản lý duyệt:</span>
                              {l.step1ReviewerName ? (
                                <div>
                                  <span className="font-bold text-slate-700">{l.step1ReviewerName}</span>
                                  {l.step1ReviewedAt ? (
                                    <span className="ml-1 text-[11px] font-bold text-emerald-600">✓ Đã duyệt</span>
                                  ) : (
                                    <span className="ml-1 text-[11px] text-amber-600">(Đang chờ)</span>
                                  )}
                                </div>
                              ) : (
                                <span className="text-slate-500 italic">—</span>
                              )}
                            </div>
                            <div>
                              <span className="text-slate-500 font-semibold block">Lãnh đạo duyệt:</span>
                              {l.step2ReviewerName || (l.reviewerName && !l.step1ReviewerName) ? (
                                <div>
                                  <span className="font-bold text-slate-700">{getStep2ReviewerDisplayName(l.step2ReviewerName || l.reviewerName)}</span>
                                  {l.status === 'APPROVED' ? (
                                    <span className="ml-1 text-[11px] font-bold text-emerald-600">✓ Đã duyệt</span>
                                  ) : (
                                    <span className="ml-1 text-[11px] text-slate-500">(Chờ duyệt)</span>
                                  )}
                                </div>
                              ) : (
                                <div>
                                  <span className="font-semibold text-slate-700">{highestRankDisplayName}</span>
                                  {l.status === 'APPROVED' ? (
                                    <span className="ml-1 text-[11px] font-bold text-emerald-600">✓ Đã duyệt</span>
                                  ) : l.status === 'APPROVED_STEP1' ? (
                                    <span className="ml-1 text-[11px] font-bold text-amber-600">(Chờ duyệt)</span>
                                  ) : (
                                    <span className="ml-1 text-[11px] text-slate-500 italic">—</span>
                                  )}
                                </div>
                              )}
                            </div>
                          </div>
                          {l.followerNames && l.followerNames.length > 0 && (
                            <div className="pt-1.5 border-t border-slate-200/60 flex items-center justify-between text-[11px]">
                              <span className="text-slate-500 font-semibold flex items-center gap-1">
                                <span className="material-symbols-outlined text-[13px] text-primary">visibility</span>
                                <span>Người theo dõi:</span>
                              </span>
                              <span className="font-bold text-primary truncate max-w-[200px]">
                                {l.followerNames.join(', ')}
                              </span>
                            </div>
                          )}
                        </div>

                        {/* Thao tác trên Mobile */}
                        <div className="flex items-center justify-end gap-2 pt-1">
                          {canReviewStep1 && (
                            <>
                              <button
                                onClick={() => { setReviewLeave(l); setReviewStep(1); setReviewAction('APPROVE'); setReviewNote(''); }}
                                // allow-badge-border
                                className="px-3 py-1.5 bg-blue-50 text-primary hover:bg-blue-100 rounded-lg text-xs font-bold border border-blue-200 active:scale-95 transition-all shadow-2xs cursor-pointer"
                                title="Quản lý duyệt"
                              >
                                Duyệt
                              </button>
                              <button
                                onClick={() => { setReviewLeave(l); setReviewStep(1); setReviewAction('REJECT'); setReviewNote(''); }}
                                // allow-badge-border
                                className="px-3 py-1.5 bg-rose-50 text-rose-700 hover:bg-rose-100 rounded-lg text-xs font-bold border border-rose-200 active:scale-95 transition-all shadow-2xs cursor-pointer"
                                title="Quản lý không duyệt"
                              >
                                Không duyệt
                              </button>
                            </>
                          )}
                          {canReviewStep2 && (
                            <>
                              <button
                                onClick={() => { setReviewLeave(l); setReviewStep(2); setReviewAction('APPROVE'); setReviewNote(''); }}
                                className="px-3 py-1.5 bg-primary text-white hover:bg-blue-800 rounded-lg text-xs font-bold shadow-2xs active:scale-95 transition-all cursor-pointer"
                                title="Lãnh đạo duyệt"
                              >
                                Duyệt
                              </button>
                              <button
                                onClick={() => { setReviewLeave(l); setReviewStep(2); setReviewAction('REJECT'); setReviewNote(''); }}
                                // allow-badge-border
                                className="px-3 py-1.5 bg-rose-50 text-rose-700 hover:bg-rose-100 rounded-lg text-xs font-bold border border-rose-200 active:scale-95 transition-all shadow-2xs cursor-pointer"
                                title="Lãnh đạo không duyệt"
                              >
                                Không duyệt
                              </button>
                            </>
                          )}
                          {canEditPendingRequest(l) && (
                            <button
                              onClick={() => openEditLeaveModal(l)}
                              className="w-7 h-7 rounded-full inline-flex items-center justify-center text-slate-500 hover:text-primary hover:bg-blue-50 transition-colors cursor-pointer"
                              title="Sửa đơn"
                            >
                              <span className="material-symbols-outlined text-[16px]">edit</span>
                            </button>
                          )}
                          {(isAdmin || l.userId === user?.id || (user?.username && l.userName === user.name)) && (
                            <button
                              onClick={() => handleDeleteLeave(l.id)}
                              className="w-7 h-7 rounded-full inline-flex items-center justify-center text-slate-500 hover:text-red-500 hover:bg-red-50 transition-colors cursor-pointer"
                              title="Xóa đơn"
                            >
                              <span className="material-symbols-outlined text-[16px]">delete</span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Desktop View: Table */}
                <div className="hidden md:block overflow-x-auto table-scrollbar custom-scrollbar">
                  <table className="w-full text-left border-collapse text-xs table-fixed min-w-[1310px]">
                    <colgroup>
                      <col style={{ width: leaveColWidths.col_emp }} />
                      <col style={{ width: leaveColWidths.col_type }} />
                      <col style={{ width: leaveColWidths.col_date_range }} />
                      <col style={{ width: leaveColWidths.col_days }} />
                      <col style={{ width: leaveColWidths.col_reason }} />
                      <col style={{ width: leaveColWidths.col_follower }} />
                      <col style={{ width: leaveColWidths.col_status }} />
                      <col style={{ width: leaveColWidths.col_mgr }} />
                      <col style={{ width: leaveColWidths.col_director }} />
                      <col style={{ width: leaveColWidths.col_actions }} />
                    </colgroup>
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-100/70 text-slate-600 font-bold uppercase sticky top-0 z-10">
                        <th className="py-2 px-2.5 relative">Nhân viên<ColumnResizeHandle onMouseDown={(e) => startLeaveResize('col_emp', e)} /></th>
                        <th className="py-2 px-2.5 relative">Loại nghỉ<ColumnResizeHandle onMouseDown={(e) => startLeaveResize('col_type', e)} /></th>
                        <th className="py-2 px-2.5 relative">Thời gian nghỉ<ColumnResizeHandle onMouseDown={(e) => startLeaveResize('col_date_range', e)} /></th>
                        <th className="py-2 px-2 text-center relative">Số ngày<ColumnResizeHandle onMouseDown={(e) => startLeaveResize('col_days', e)} /></th>
                        <th className="py-2 px-2.5 relative">Lý do<ColumnResizeHandle onMouseDown={(e) => startLeaveResize('col_reason', e)} /></th>
                        <th className="py-2 px-2.5 relative">Người theo dõi<ColumnResizeHandle onMouseDown={(e) => startLeaveResize('col_follower', e)} /></th>
                        <th className="py-2 px-2.5 text-center relative">Trạng thái<ColumnResizeHandle onMouseDown={(e) => startLeaveResize('col_status', e)} /></th>
                        <th className="py-2 px-2.5 relative">Quản lý duyệt<ColumnResizeHandle onMouseDown={(e) => startLeaveResize('col_mgr', e)} /></th>
                        <th className="py-2 px-2.5 relative">Lãnh đạo duyệt<ColumnResizeHandle onMouseDown={(e) => startLeaveResize('col_director', e)} /></th>
                        <th className="py-2 px-1.5 text-center w-[48px] relative">Thao tác<ColumnResizeHandle onMouseDown={(e) => startLeaveResize('col_actions', e)} /></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {displayedLeaves.map((l) => {
                        const isMatch = Boolean(highlightLeaveId && l.id === highlightLeaveId);
                        const reviewPerm = checkCanReviewLeave(l);
                    const canReviewStep1 = reviewPerm ? reviewPerm.canReviewStep1 : false;
                    const canReviewStep2 = reviewPerm ? reviewPerm.canReviewStep2 : false;

                        return (
                        <tr 
                          key={l.id} 
                          onClick={() => setIsHighlightActive(false)}
                          className={`transition-colors ${
                            isMatch
                              ? 'highlighted-leave-row bg-amber-100/60 hover:bg-amber-100/80 border-l-4 border-l-amber-500 border-y border-amber-300/70 ring-1 ring-inset ring-amber-300/50 font-medium'
                              : 'hover:bg-slate-50'
                          }`}
                        >
                          <td className="py-1.5 px-2.5 font-bold text-slate-800">{l.userName}</td>
                          <td className="py-1.5 px-2.5 font-semibold text-slate-700">{l.leaveType}</td>
                          <td className="py-1.5 px-2.5 whitespace-nowrap text-slate-700">
                            {formatDate(l.startDate)} → {formatDate(l.endDate)}
                          </td>
                          <td className="py-1.5 px-2 text-center whitespace-nowrap">
                            <span className="font-bold text-slate-800">{l.totalDays} ngày</span>
                            {l.session === 'MORNING' && (
                              <InfoText className="block mt-0.5 text-amber-700">Sáng</InfoText>
                            )}
                            {l.session === 'AFTERNOON' && (
                              <InfoText className="block mt-0.5 text-blue-700">Chiều</InfoText>
                            )}
                          </td>
                          <td className="py-1.5 px-2.5 text-slate-700 min-w-[180px] max-w-[300px] whitespace-normal break-words leading-tight">
                            {l.reason}
                          </td>
                          {/* Cột Người theo dõi */}
                          <td className="py-1.5 px-2.5 text-slate-600 max-w-[150px]">
                            {l.followerNames && l.followerNames.length > 0 ? (
                              <div className="flex items-center gap-1.5 whitespace-nowrap" title={l.followerNames.join(', ')}>
                                <span className="text-xs font-medium text-slate-700 truncate max-w-[115px]">
                                  {l.followerNames[0]}
                                </span>
                                {l.followerNames.length > 1 && (
                                  <span className="px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[11px] font-bold shrink-0">
                                    +{l.followerNames.length - 1}
                                  </span>
                                )}
                              </div>
                            ) : (
                              <span className="text-slate-500 italic">—</span>
                            )}
                          </td>
                          <td className="py-1.5 px-2.5 text-center whitespace-nowrap">
                            {l.status === 'PENDING_STEP1' && (
                              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 whitespace-nowrap">
                                <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                                Chờ Quản lý duyệt
                              </span>
                            )}
                            {l.status === 'PENDING' && (
                              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 whitespace-nowrap">
                                <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                                {l.step1ReviewerId ? 'Chờ Quản lý duyệt' : 'Chờ Lãnh đạo duyệt'}
                              </span>
                            )}
                            {l.status === 'APPROVED_STEP1' && (
                              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#002060] whitespace-nowrap">
                                <span className="w-1.5 h-1.5 rounded-full bg-[#2563EB]" />
                                Quản lý đã duyệt • Chờ Lãnh đạo
                              </span>
                            )}
                            {l.status === 'APPROVED' && (
                              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 whitespace-nowrap">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-600" />
                                Đã duyệt hoàn tất
                              </span>
                            )}
                            {l.status === 'REJECTED' && (
                              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-700 whitespace-nowrap">
                                <span className="w-1.5 h-1.5 rounded-full bg-rose-600" />
                                Từ chối
                              </span>
                            )}
                          </td>
                          {/* Cột Quản lý */}
                          <td className="py-1.5 px-2.5 text-slate-600">
                            {l.step1ReviewerName ? (
                              <div>
                                <span className="font-bold text-slate-800">{l.step1ReviewerName}</span>
                                {l.step1ReviewedAt ? (
                                  <span className="ml-1 text-[11px] font-bold text-emerald-600">✓ Đã duyệt</span>
                                ) : l.status === 'REJECTED' ? (
                                  <span className="ml-1 text-[11px] font-bold text-red-600">✗ Từ chối</span>
                                ) : (
                                  <span className="ml-1 text-[11px] font-medium text-amber-600">(Đang chờ)</span>
                                )}
                                {l.step1ReviewNote && <p className="text-[11px] text-slate-500 italic truncate max-w-[150px]" title={l.step1ReviewNote}>{l.step1ReviewNote}</p>}
                              </div>
                            ) : (
                              <span className="text-slate-500 italic">—</span>
                            )}
                          </td>
                          {/* Cột Lãnh đạo duyệt */}
                          <td className="py-1.5 px-2.5 text-slate-600">
                            {l.step2ReviewerName || (l.reviewerName && !l.step1ReviewerName) ? (
                              <div>
                                <span className="font-bold text-slate-800">{getStep2ReviewerDisplayName(l.step2ReviewerName || l.reviewerName)}</span>
                                {l.status === 'APPROVED' ? (
                                  <span className="ml-1 text-[11px] font-bold text-emerald-600">✓ Phê duyệt</span>
                                ) : l.status === 'REJECTED' && !l.step1ReviewedAt ? (
                                  <span className="ml-1 text-[11px] font-bold text-red-600">✗ Từ chối</span>
                                ) : (
                                  <span className="ml-1 text-[11px] font-medium text-slate-500">(Chờ duyệt)</span>
                                )}
                                {(l.step2ReviewNote || l.reviewNote) && <p className="text-[11px] text-slate-500 italic truncate max-w-[150px]" title={l.step2ReviewNote || l.reviewNote}>{l.step2ReviewNote || l.reviewNote}</p>}
                              </div>
                            ) : (
                              <div>
                                <span className="font-semibold text-slate-700">{highestRankDisplayName}</span>
                                {l.status === 'APPROVED_STEP1' ? (
                                  <span className="ml-1 text-[11px] font-bold text-amber-600 animate-pulse">(Chờ duyệt)</span>
                                ) : l.status === 'APPROVED' ? (
                                  <span className="ml-1 text-[11px] font-bold text-emerald-600">✓ Đã duyệt</span>
                                ) : (
                                  <span className="ml-1 text-[11px] text-slate-500 italic">—</span>
                                )}
                              </div>
                            )}
                          </td>
                          {/* Thao tác */}
                          <td className="p-2 text-center w-[56px] whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                            <RowActionMenu
                              items={[
                                {
                                  key: 'approve_s1',
                                  label: 'Quản lý duyệt đơn',
                                  icon: 'check_circle',
                                  hidden: !canReviewStep1,
                                  onClick: () => { setReviewLeave(l); setReviewStep(1); setReviewAction('APPROVE'); setReviewNote(''); },
                                },
                                {
                                  key: 'reject_s1',
                                  label: 'Quản lý không duyệt',
                                  icon: 'cancel',
                                  danger: true,
                                  hidden: !canReviewStep1,
                                  onClick: () => { setReviewLeave(l); setReviewStep(1); setReviewAction('REJECT'); setReviewNote(''); },
                                },
                                {
                                  key: 'approve_s2',
                                  label: 'Lãnh đạo phê duyệt',
                                  icon: 'verified',
                                  hidden: !canReviewStep2,
                                  onClick: () => { setReviewLeave(l); setReviewStep(2); setReviewAction('APPROVE'); setReviewNote(''); },
                                },
                                {
                                  key: 'reject_s2',
                                  label: 'Lãnh đạo không duyệt',
                                  icon: 'cancel',
                                  danger: true,
                                  hidden: !canReviewStep2,
                                  onClick: () => { setReviewLeave(l); setReviewStep(2); setReviewAction('REJECT'); setReviewNote(''); },
                                },
                                {
                                  key: 'edit',
                                  label: 'Sửa đơn xin nghỉ',
                                  icon: 'edit',
                                  hidden: !canEditPendingRequest(l),
                                  onClick: () => openEditLeaveModal(l),
                                },
                                {
                                  key: 'delete',
                                  label: 'Xóa đơn',
                                  icon: 'delete',
                                  danger: true,
                                  hidden: !(isAdmin || l.userId === user?.id || (user?.username && l.userName === user.name)),
                                  onClick: () => handleDeleteLeave(l.id),
                                },
                              ]}
                            />
                          </td>
                        </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </PullToRefresh>
        </div>
      ) : mainTab === 'adjustment' ? (
        /* Tab Chấm công bù */
        <div className="flex-1 w-full max-w-full overflow-hidden flex flex-col bg-slate-50">



          {/* Adjustment List / Table Area */}
          <PullToRefresh
            onRefresh={async () => {
              await Promise.all([fetchAdjustments(), fetchLogs(true)]);
            }}
            className="flex-1 bg-slate-50 md:bg-white"
          >
            {displayedAdjustments.length === 0 ? (
              <div className="p-12 text-center text-slate-500 text-xs sm:text-sm flex flex-col items-center justify-center gap-2">
                <span className="material-symbols-outlined text-4xl text-slate-300">edit_calendar</span>
                <span>Chưa có yêu cầu chấm công bù nào.</span>
              </div>
            ) : (
              <>
                {/* Mobile View Cards (Flush Zero-Margin) */}
                <div className="md:hidden w-full bg-white divide-y divide-slate-200 pb-[calc(80px+env(safe-area-inset-bottom,0px))]">
                  {displayedAdjustments.map(adj => {
                    const { canReview1, canReview2 } = checkCanReviewAdj(adj);

                    return (
                      <div key={adj.id} className="w-full px-3 py-3 bg-white">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <span className="font-bold text-slate-900 text-xs">{adj.userName}</span>
                            <span className="ml-2 text-[11px] font-semibold text-slate-600 whitespace-nowrap">· {adj.adjustmentType}</span>
                          </div>
                          {adj.status === 'PENDING_STEP1' && <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-amber-700 whitespace-nowrap"><span className="w-1.5 h-1.5 rounded-full bg-amber-500" />Chờ Quản lý</span>}
                          {adj.status === 'PENDING' && <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-amber-700 whitespace-nowrap"><span className="w-1.5 h-1.5 rounded-full bg-amber-500" />Chờ duyệt</span>}
                          {adj.status === 'APPROVED_STEP1' && <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#002060] whitespace-nowrap"><span className="w-1.5 h-1.5 rounded-full bg-[#2563EB]" />QL đã duyệt</span>}
                          {adj.status === 'APPROVED' && <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700 whitespace-nowrap"><span className="w-1.5 h-1.5 rounded-full bg-emerald-600" />Đã duyệt hoàn tất</span>}
                          {adj.status === 'REJECTED' && <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-rose-700 whitespace-nowrap"><span className="w-1.5 h-1.5 rounded-full bg-rose-600" />Từ chối</span>}
                        </div>

                        <div className="text-xs text-slate-600 space-y-1 bg-slate-50 p-2.5 rounded-lg border border-slate-100">
                          <p><strong className="text-slate-700">Ngày tạo:</strong> <span className="text-blue-600 font-semibold">{formatDateTime(adj.createdAt)}</span></p>
                          <p><strong className="text-slate-700">Ngày bù:</strong> {formatDate(adj.adjustmentDate)}</p>
                          {adj.checkInTime && <p><strong className="text-slate-700">Giờ vào:</strong> {formatTime(adj.checkInTime)}</p>}
                          {adj.checkOutTime && <p><strong className="text-slate-700">Giờ ra:</strong> {formatTime(adj.checkOutTime)}</p>}
                          {adj.projectName && <p><strong className="text-slate-700">Dự án:</strong> {adj.projectName}</p>}
                          <p><strong className="text-slate-700">Lý do:</strong> {adj.reason}</p>
                        </div>

                        <div className="flex items-center justify-between pt-1 text-[11px]">
                          <span className="text-slate-500">Tạo: {formatDate(adj.createdAt)}</span>
                          <div className="flex items-center gap-1.5">
                            {canReview1 && (
                              <button
                                onClick={() => { setReviewAdj(adj); setReviewAdjStep(1); setReviewAdjNote(''); }}
                                // allow-badge-border
                                className="px-2.5 py-1 bg-blue-50 text-primary font-bold rounded border border-blue-200 text-xs"
                              >
                                QL Duyệt
                              </button>
                            )}
                            {canReview2 && (
                              <button
                                onClick={() => { setReviewAdj(adj); setReviewAdjStep(2); setReviewAdjNote(''); }}
                                className="px-2.5 py-1 bg-primary text-white font-bold rounded text-xs"
                              >
                                Duyệt
                              </button>
                            )}
                            {canEditPendingRequest(adj) && (
                              <button onClick={() => openEditAdjModal(adj)} className="p-1 text-slate-500 hover:text-primary cursor-pointer" title="Sửa yêu cầu">
                                <span className="material-symbols-outlined text-[16px]">edit</span>
                              </button>
                            )}
                            {(isAdmin || adj.userId === user?.id) && (
                              <button onClick={() => setDeleteAdjId(adj.id)} className="p-1 text-slate-500 hover:text-red-500">
                                <span className="material-symbols-outlined text-[16px]">delete</span>
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Desktop View Table: Full Width tràn viền giống Nghỉ phép */}
                <div className="hidden md:block overflow-x-auto table-scrollbar custom-scrollbar">
                  <table className="w-full text-left border-collapse text-xs min-w-[900px]">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-100/70 text-slate-600 font-bold uppercase sticky top-0 z-10 text-[11px]">
                        <th className="py-2 px-2.5 w-36 whitespace-nowrap">Nhân viên</th>
                        <th className="py-2 px-2.5 w-24 whitespace-nowrap">Loại bù</th>
                        <th className="py-2 px-2.5 w-28 whitespace-nowrap">Ngày tạo</th>
                        <th className="py-2 px-2.5 w-24 whitespace-nowrap">Ngày cần bù</th>
                        <th className="py-2 px-2.5 w-28 whitespace-nowrap">Giờ vào/ra</th>
                        <th className="py-2 px-2.5 w-32 whitespace-nowrap">Dự án</th>
                        <th className="py-2 px-2.5 min-w-[150px]">Lý do giải trình</th>
                        <th className="py-2 px-2.5 text-center w-32 whitespace-nowrap">Trạng thái</th>
                        <th className="py-2 px-2.5 w-32 whitespace-nowrap">Quản lý duyệt</th>
                        <th className="py-2 px-2.5 w-32 whitespace-nowrap">Ban Giám Đốc</th>
                        <th className="py-2 px-1.5 text-center w-[48px] whitespace-nowrap">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {displayedAdjustments.map(adj => {
                        const { canReview1, canReview2 } = checkCanReviewAdj(adj);

                        return (
                          <tr key={adj.id} className="hover:bg-slate-50 transition-colors">
                            <td className="py-1.5 px-2.5 font-bold text-slate-900">{adj.userName}</td>
                            <td className="py-1.5 px-2.5 whitespace-nowrap">
                              <span className="whitespace-nowrap text-xs font-semibold text-slate-700">
                                {adj.adjustmentType}
                              </span>
                            </td>
                            <td className="py-1.5 px-2.5 text-slate-500 whitespace-nowrap font-medium text-[11px]">
                              {formatDateTime(adj.createdAt)}
                            </td>
                            <td className="py-1.5 px-2.5 font-bold text-slate-800 whitespace-nowrap">{formatDate(adj.adjustmentDate)}</td>
                            <td className="py-1.5 px-2.5 font-medium text-slate-700 whitespace-nowrap">
                              {adj.checkInTime ? formatTime(adj.checkInTime) : '—'}
                              {' → '}
                              {adj.checkOutTime ? formatTime(adj.checkOutTime) : '—'}
                            </td>
                            <td className="py-1.5 px-2.5 text-slate-600 max-w-[150px] truncate" title={adj.projectName}>{adj.projectName || '—'}</td>
                            <td className="py-1.5 px-2.5 text-slate-600 max-w-[200px] truncate" title={adj.reason}>{adj.reason}</td>
                            <td className="py-1.5 px-2.5 text-center whitespace-nowrap">
                              {adj.status === 'PENDING_STEP1' && <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 whitespace-nowrap"><span className="w-1.5 h-1.5 rounded-full bg-amber-500" />Chờ Quản lý duyệt</span>}
                              {adj.status === 'PENDING' && <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 whitespace-nowrap"><span className="w-1.5 h-1.5 rounded-full bg-amber-500" />Chờ duyệt</span>}
                              {adj.status === 'APPROVED_STEP1' && <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#002060] whitespace-nowrap"><span className="w-1.5 h-1.5 rounded-full bg-[#2563EB]" />Quản lý đã duyệt • Chờ BGD</span>}
                              {adj.status === 'APPROVED' && <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 whitespace-nowrap"><span className="w-1.5 h-1.5 rounded-full bg-emerald-600" />Đã duyệt hoàn tất</span>}
                              {adj.status === 'REJECTED' && <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-700 whitespace-nowrap"><span className="w-1.5 h-1.5 rounded-full bg-rose-600" />Từ chối</span>}
                            </td>
                            <td className="py-1.5 px-2.5 text-slate-600">
                              {adj.step1ReviewerName ? (
                                <div>
                                  <span className="font-bold text-slate-800">{adj.step1ReviewerName}</span>
                                  {adj.step1ReviewedAt ? <span className="ml-1 text-[11px] font-bold text-emerald-600">✓ Đã duyệt</span> : <span className="ml-1 text-[11px] text-amber-600">(Đang chờ)</span>}
                                  {adj.step1ReviewNote && <p className="text-[11px] text-slate-500 italic truncate max-w-[130px]">{adj.step1ReviewNote}</p>}
                                </div>
                              ) : <span className="text-slate-500 italic">—</span>}
                            </td>
                            <td className="py-1.5 px-2.5 text-slate-600">
                              {adj.step2ReviewerName ? (
                                <div>
                                  <span className="font-bold text-slate-800">{getStep2ReviewerDisplayName(adj.step2ReviewerName)}</span>
                                  {adj.status === 'APPROVED' ? <span className="ml-1 text-[11px] font-bold text-emerald-600">✓ Phê duyệt</span> : <span className="ml-1 text-[11px] text-slate-500">(Chờ)</span>}
                                  {adj.step2ReviewNote && <p className="text-[11px] text-slate-500 italic truncate max-w-[130px]">{adj.step2ReviewNote}</p>}
                                </div>
                              ) : <span className="text-slate-500 italic">—</span>}
                            </td>
                            <td className="py-1.5 px-1.5 text-center w-[48px] whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                              <RowActionMenu
                                items={[
                                  {
                                    key: 'review_s1',
                                    label: 'Quản lý duyệt bù công',
                                    icon: 'check_circle',
                                    hidden: !canReview1,
                                    onClick: () => { setReviewAdj(adj); setReviewAdjStep(1); setReviewAdjNote(''); },
                                  },
                                  {
                                    key: 'review_s2',
                                    label: 'Lãnh đạo phê duyệt',
                                    icon: 'verified',
                                    hidden: !canReview2,
                                    onClick: () => { setReviewAdj(adj); setReviewAdjStep(2); setReviewAdjNote(''); },
                                  },
                                  {
                                    key: 'edit',
                                    label: 'Sửa yêu cầu',
                                    icon: 'edit',
                                    hidden: !canEditPendingRequest(adj),
                                    onClick: () => openEditAdjModal(adj),
                                  },
                                  {
                                    key: 'delete',
                                    label: 'Xóa yêu cầu',
                                    icon: 'delete',
                                    danger: true,
                                    hidden: !(isAdmin || adj.userId === user?.id),
                                    onClick: () => setDeleteAdjId(adj.id),
                                  },
                                ]}
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </PullToRefresh>
        </div>
      ) : null}

      {/* Modal Tạo / Sửa yêu cầu chấm công bù */}
      <Modal isOpen={showAdjModal} onClose={() => { setShowAdjModal(false); setEditingAdj(null); }} title={editingAdj ? 'Chỉnh sửa yêu cầu bù công' : 'Tạo yêu cầu chấm công bù'} icon={editingAdj ? 'edit_note' : 'edit_calendar'} size="lg">
        <div className="space-y-4 py-2">
          {modalError && (
            <div /* allow-badge-border */ className="p-3 bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-lg flex items-center gap-2">
              <span className="material-symbols-outlined text-[18px] text-rose-600 shrink-0">error</span>
              <span className="font-semibold">{modalError}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Loại chấm công bù</label>
              <CustomSelect value={adjType} onChange={e => setAdjType(e.target.value as AttendanceAdjustmentType)} className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white">
                <option value="Bù vào ca">Bù vào ca (Quên check-in đầu ca)</option>
                <option value="Bù ra ca">Bù ra ca (Quên check-out cuối ca)</option>
                <option value="Bù cả ngày">Bù cả ngày (Cả ngày đi công tác / không check-in)</option>
              </CustomSelect>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Ngày cần bù</label>
              <input type="date" value={adjDate} onChange={e => setAdjDate(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white outline-none focus:ring-2 focus:ring-primary" />
            </div>
          </div>

          {(adjType === 'Bù vào ca' || adjType === 'Bù cả ngày') && (
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Giờ vào ca (yêu cầu bổ sung)</label>
              <input type="time" value={adjInTime} onChange={e => setAdjInTime(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white outline-none focus:ring-2 focus:ring-primary" />
            </div>
          )}

          {(adjType === 'Bù ra ca' || adjType === 'Bù cả ngày') && (
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Giờ ra ca (yêu cầu bổ sung)</label>
              <input type="time" value={adjOutTime} onChange={e => setAdjOutTime(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white outline-none focus:ring-2 focus:ring-primary" />
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Dự án làm việc (tùy chọn)</label>
            <CustomSelect value={adjProject} onChange={e => setAdjProject(e.target.value)} searchable={true} className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white">
              <option value="">-- Không thuộc dự án cụ thể --</option>
              {projects.map(p => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </CustomSelect>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Lý do giải trình <span className="text-red-500">*</span></label>
            <textarea rows={3} value={adjReason} onChange={e => setAdjReason(e.target.value)} placeholder="Nhập lý do cụ thể (vd: đi công tác công trường, điện thoại hỏng, làm việc ngoài cơ quan...)" className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:ring-2 focus:ring-primary outline-none resize-none" />
          </div>

          {/* Gom Quản lý trực tiếp duyệt & Người theo dõi lên cùng 1 hàng giống đơn xin nghỉ */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1 border-t border-slate-100">
            {/* Ô Quản lý trực tiếp duyệt (Bước 1 - Tùy chọn) */}
            <div className="bg-slate-50 p-3 rounded-lg border border-slate-200/80 space-y-2 flex flex-col justify-between">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5 flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-slate-800">
                    <span className="material-symbols-outlined text-[16px] text-primary">person_check</span>
                    <span>Quản lý trực tiếp duyệt</span>
                  </span>
                  <span className="text-[11px] font-normal text-slate-500">(Tùy chọn)</span>
                </label>
                <CustomSelect
                  value={adjStep1ReviewerId}
                  onChange={e => {
                    setAdjStep1ReviewerId(e.target.value);
                    if (modalError) setModalError(null);
                  }}
                  searchable={true}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs bg-white font-medium"
                >
                  <option value="">-- Để trống (Chuyển thẳng lên người có cấp bậc cao nhất duyệt) --</option>
                  {step1Reviewers.map(r => (
                    <option key={r.id} value={r.id}>
                      {r.name} ({r.title || r.role || 'Quản lý'})
                    </option>
                  ))}
                </CustomSelect>
              </div>
              <p className="text-[11px] text-slate-500 italic mt-1">* Để trống thì chuyển thẳng lên người có cấp bậc cao nhất duyệt</p>
            </div>

            {/* Ô Người theo dõi (Follow / CC) */}
            <div className="bg-slate-50 p-3 rounded-lg border border-slate-200/80 space-y-2">
              <label className="block text-xs font-bold text-slate-700 flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-slate-800">
                  <span className="material-symbols-outlined text-[16px] text-primary">visibility</span>
                  <span>Người theo dõi (Follow / CC)</span>
                </span>
                <span className="text-[11px] font-normal text-slate-500">(Tùy chọn)</span>
              </label>

              <div className="space-y-2">
                <CustomSelect
                  value=""
                  onChange={e => {
                    const val = e.target.value;
                    if (val && !adjFollowerIds.includes(val)) {
                      setAdjFollowerIds(prev => [...prev, val]);
                    }
                  }}
                  searchable={true}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs bg-white font-medium"
                >
                  <option value="">+ Chọn người theo dõi / thông báo...</option>
                  {engineers
                    .filter(eng => eng.id !== user?.id && !adjFollowerIds.includes(eng.id))
                    .map(eng => (
                      <option key={eng.id} value={eng.id}>
                        {eng.name} ({eng.role || eng.title || 'Nhân viên'})
                      </option>
                    ))}
                </CustomSelect>

                {/* Danh sách người theo dõi đã chọn dạng chip */}
                {adjFollowerIds.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {adjFollowerIds.map(fid => {
                      const eng = engineers.find(e => e.id === fid);
                      return (
                        <span
                          key={fid}
                          // allow-badge-border
                          className="inline-flex items-center gap-1 px-2 py-0.5 bg-blue-50/90 text-primary border border-blue-200/80 rounded-lg text-xs font-semibold animate-in fade-in"
                        >
                          <span className="material-symbols-outlined text-[13px]">person</span>
                          <span>{eng?.name || fid}</span>
                          <button
                            type="button"
                            onClick={() => setAdjFollowerIds(prev => prev.filter(id => id !== fid))}
                            className="w-3.5 h-3.5 rounded-full bg-blue-200/70 hover:bg-red-100 hover:text-red-600 inline-flex items-center justify-center transition-colors text-slate-600 cursor-pointer"
                            title="Bỏ chọn"
                          >
                            <span className="material-symbols-outlined text-[11px]">close</span>
                          </button>
                        </span>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
            <button onClick={() => { setShowAdjModal(false); setEditingAdj(null); }} className="px-4 py-2 bg-slate-100 text-slate-700 font-bold rounded-lg hover:bg-slate-200 text-sm">Hủy</button>
            <button onClick={handleCreateAdjustment} disabled={isSubmitting || !adjReason.trim()} className="px-5 py-2 bg-primary text-white font-bold rounded-lg text-sm hover:bg-blue-800 disabled:opacity-50 shadow-xs">{editingAdj ? 'Lưu thay đổi' : 'Gửi yêu cầu bù công'}</button>
          </div>
        </div>
      </Modal>

      {/* Modal Duyệt Chấm công bù */}
      <Modal isOpen={!!reviewAdj} onClose={() => setReviewAdj(null)} title={reviewAdjStep === 1 ? 'Xét duyệt bù công (Quản lý)' : 'Phê duyệt bù công (Ban Giám Đốc)'} icon="rate_review" size="md">
        {reviewAdj && (
          <div className="space-y-4 py-2">
            <div className="bg-slate-50 p-3 rounded-lg border border-slate-200 text-xs space-y-1.5">
              <p><span className="font-bold text-slate-700">Nhân viên:</span> <strong className="text-slate-900">{reviewAdj.userName}</strong></p>
              <p><span className="font-bold text-slate-700">Loại bù:</span> {reviewAdj.adjustmentType}</p>
              <p><span className="font-bold text-slate-700">Ngày tạo đơn:</span> <span className="text-blue-600 font-semibold">{formatDateTime(reviewAdj.createdAt)}</span></p>
              <p><span className="font-bold text-slate-700">Ngày cần bù:</span> <strong className="text-slate-900">{formatDate(reviewAdj.adjustmentDate)}</strong></p>
              <p><span className="font-bold text-slate-700">Giờ vào/ra:</span> {reviewAdj.checkInTime ? formatTime(reviewAdj.checkInTime) : '—'} → {reviewAdj.checkOutTime ? formatTime(reviewAdj.checkOutTime) : '—'}</p>
              <p><span className="font-bold text-slate-700">Lý do:</span> {reviewAdj.reason}</p>
              {(() => {
                const adjDayStr = String(reviewAdj.adjustmentDate || '').slice(0, 10);
                const matchingLeave = leaves.find(l => {
                  if (l.userId !== reviewAdj.userId) return false;
                  if (l.status !== 'APPROVED' && l.status !== 'APPROVED_STEP1') return false;
                  const s = String(l.startDate || '').slice(0, 10);
                  const e = String(l.endDate || '').slice(0, 10);
                  return adjDayStr >= s && adjDayStr <= e;
                });
                if (matchingLeave) {
                  return (
                    <div /* allow-badge-border */ className="mt-2 p-2 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 flex items-start gap-1.5 font-medium">
                      <span className="material-symbols-outlined text-[15px] text-emerald-600 mt-0.5 shrink-0">check_circle</span>
                      <span>
                        Ngày này nhân sự từng xin <strong>{matchingLeave.leaveType}</strong>. Sau khi duyệt hoàn tất, hệ thống sẽ <strong>tự động hoàn trả lại ngày nghỉ phép</strong> vào Quỹ phép năm.
                      </span>
                    </div>
                  );
                }
                return null;
              })()}
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Ý kiến / Ghi chú duyệt</label>
              <textarea rows={2} value={reviewAdjNote} onChange={e => setReviewAdjNote(e.target.value)} placeholder="Nhập ghi chú ý kiến phê duyệt..." className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:ring-2 focus:ring-primary outline-none resize-none" />
            </div>
            <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-200">
              <button onClick={() => handleReviewAdjustment('REJECTED')} disabled={isSubmitting} className="px-4 py-2 bg-slate-100 text-slate-700 font-bold rounded-lg text-sm hover:bg-slate-200">Từ chối</button>
              <button onClick={() => handleReviewAdjustment('APPROVED')} disabled={isSubmitting} className="px-5 py-2 bg-primary text-white font-bold rounded-lg text-sm hover:bg-blue-800 shadow-sm">Duyệt</button>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmModal
        isOpen={deleteAdjId !== null}
        onClose={() => setDeleteAdjId(null)}
        onConfirm={handleConfirmDeleteAdj}
        title="Xác nhận xóa yêu cầu"
        message="Bạn có chắc chắn muốn xóa yêu cầu chấm công bù này?"
        confirmText="Xóa yêu cầu"
        icon="delete"
      />

      {/* Modal tạo đơn xin nghỉ phép */}
      <Modal isOpen={showLeaveModal} onClose={() => { setShowLeaveModal(false); setEditingLeave(null); }} title={editingLeave ? 'Chỉnh sửa đơn xin nghỉ' : 'Tạo đơn xin nghỉ phép'} icon={editingLeave ? 'edit_note' : 'event_busy'} size="lg">
        <div className="space-y-4 py-2">
          {modalError && (
            <div /* allow-badge-border */ className="p-3 bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-lg flex items-center gap-2 animate-in fade-in">
              <span className="material-symbols-outlined text-[18px] text-rose-600 shrink-0">error</span>
              <span className="font-semibold">{modalError}</span>
            </div>
          )}
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Loại nghỉ phép</label>
            <CustomSelect
              value={leaveType}
              onChange={e => setLeaveType(e.target.value as LeaveType)}
              className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white"
            >
              <option value="Nghỉ phép năm">Nghỉ phép năm</option>
              <option value="Nghỉ bệnh">Nghỉ bệnh</option>
              <option value="Nghỉ việc riêng">Nghỉ việc riêng</option>
              <option value="Nghỉ không lương">Nghỉ không lương</option>
              <option value="Khác">Khác</option>
            </CustomSelect>
          </div>
          {/* Chế độ thời gian nghỉ: Nghỉ theo ngày hoặc Nghỉ nửa ngày (1 buổi) */}
          <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-200 space-y-2.5">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">Thời lượng xin nghỉ</label>
              <div className="grid grid-cols-2 gap-2 bg-slate-200/70 p-1 rounded-lg">
                <button
                  type="button"
                  onClick={() => {
                    setLeaveDurationType('FULL_DAY');
                    setLeaveSession('ALL_DAY');
                  }}
                  className={`py-1.5 px-3 rounded-md text-xs font-bold transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                    leaveDurationType === 'FULL_DAY'
                      ? 'bg-white text-primary shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <span className="material-symbols-outlined text-base">calendar_month</span>
                  <span>Nghỉ theo ngày</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setLeaveDurationType('HALF_DAY');
                    if (leaveSession === 'ALL_DAY') setLeaveSession('MORNING');
                    setLeaveEndDate(leaveStartDate);
                  }}
                  className={`py-1.5 px-3 rounded-md text-xs font-bold transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                    leaveDurationType === 'HALF_DAY'
                      ? 'bg-white text-primary shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <span className="material-symbols-outlined text-base">schedule</span>
                  <span>Nghỉ 1 buổi</span>
                </button>
              </div>
            </div>

            {leaveDurationType === 'HALF_DAY' ? (
              <div className="space-y-2.5 pt-1">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Ngày nghỉ</label>
                  <input
                    type="date"
                    value={leaveStartDate}
                    onChange={e => {
                      setLeaveStartDate(e.target.value);
                      setLeaveEndDate(e.target.value);
                    }}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white font-medium"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">Chọn buổi nghỉ</label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setLeaveSession('MORNING')}
                      className={`px-3 py-2 rounded-lg text-xs font-bold border transition-all cursor-pointer flex items-center justify-center gap-2 ${
                        leaveSession === 'MORNING'
                          ? 'bg-amber-500 text-white border-amber-500 shadow-sm'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      <span className="material-symbols-outlined text-base">wb_sunny</span>
                      <span>Buổi sáng</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setLeaveSession('AFTERNOON')}
                      className={`px-3 py-2 rounded-lg text-xs font-bold border transition-all cursor-pointer flex items-center justify-center gap-2 ${
                        leaveSession === 'AFTERNOON'
                          ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      <span className="material-symbols-outlined text-base">dark_mode</span>
                      <span>Buổi chiều</span>
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-2.5 pt-1">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Từ ngày</label>
                    <input
                      type="date"
                      value={leaveStartDate}
                      onChange={e => {
                        setLeaveStartDate(e.target.value);
                        if (e.target.value > leaveEndDate) setLeaveEndDate(e.target.value);
                      }}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Đến ngày</label>
                    <input
                      type="date"
                      value={leaveEndDate}
                      onChange={e => {
                        setLeaveEndDate(e.target.value);
                        if (e.target.value < leaveStartDate) setLeaveStartDate(e.target.value);
                      }}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Gom Quản lý trực tiếp duyệt & Người theo dõi lên cùng 1 hàng */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {/* Ô Quản lý trực tiếp duyệt (Bước 1 - Tùy chọn) */}
            <div className="bg-slate-50 p-3 rounded-lg border border-slate-200/80 space-y-2 flex flex-col justify-between">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5 flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-slate-800">
                    <span className="material-symbols-outlined text-[16px] text-primary">person_check</span>
                    <span>Quản lý trực tiếp duyệt</span>
                  </span>
                  <span className="text-[11px] font-normal text-slate-500">(Tùy chọn)</span>
                </label>
                <CustomSelect
                  value={step1ReviewerId}
                  onChange={e => {
                    setStep1ReviewerId(e.target.value);
                    if (modalError) setModalError(null);
                  }}
                  searchable={true}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs bg-white font-medium"
                >
                  <option value="">-- Để trống (Chuyển thẳng lên người có cấp bậc cao nhất duyệt) --</option>
                  {step1Reviewers.map(r => (
                    <option key={r.id} value={r.id}>
                      {r.name} ({r.title || r.role || 'Quản lý'})
                    </option>
                  ))}
                </CustomSelect>
              </div>
              <p className="text-[11px] text-slate-500 italic mt-1">* Để trống thì chuyển thẳng lên người có cấp bậc cao nhất duyệt</p>
            </div>

            {/* Ô Người theo dõi (Follow / CC) */}
            <div className="bg-slate-50 p-3 rounded-lg border border-slate-200/80 space-y-2">
              <label className="block text-xs font-bold text-slate-700 flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-slate-800">
                  <span className="material-symbols-outlined text-[16px] text-primary">visibility</span>
                  <span>Người theo dõi (Follow / CC)</span>
                </span>
                <span className="text-[11px] font-normal text-slate-500">(Tùy chọn)</span>
              </label>

              <div className="space-y-2">
                <CustomSelect
                  value=""
                  onChange={e => {
                    const val = e.target.value;
                    if (val && !followerIds.includes(val)) {
                      setFollowerIds(prev => [...prev, val]);
                    }
                  }}
                  searchable={true}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs bg-white font-medium"
                >
                  <option value="">+ Chọn người theo dõi / thông báo...</option>
                  {engineers
                    .filter(eng => eng.id !== user?.id && !followerIds.includes(eng.id))
                    .map(eng => (
                      <option key={eng.id} value={eng.id}>
                        {eng.name} ({eng.role || eng.title || 'Nhân viên'})
                      </option>
                    ))}
                </CustomSelect>

                {/* Danh sách người theo dõi đã chọn dạng chip */}
                {followerIds.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {followerIds.map(fid => {
                      const eng = engineers.find(e => e.id === fid);
                      return (
                        <span
                          key={fid}
                          // allow-badge-border
                          className="inline-flex items-center gap-1 px-2 py-0.5 bg-blue-50/90 text-primary border border-blue-200/80 rounded-lg text-xs font-semibold animate-in fade-in"
                        >
                          <span className="material-symbols-outlined text-[13px]">person</span>
                          <span>{eng?.name || fid}</span>
                          <button
                            type="button"
                            onClick={() => setFollowerIds(prev => prev.filter(id => id !== fid))}
                            className="w-3.5 h-3.5 rounded-full bg-blue-200/70 hover:bg-red-100 hover:text-red-600 inline-flex items-center justify-center transition-colors text-slate-600 cursor-pointer"
                            title="Bỏ chọn"
                          >
                            <span className="material-symbols-outlined text-[11px]">close</span>
                          </button>
                        </span>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Lý do xin nghỉ</label>
            <textarea
              rows={3}
              value={leaveReason}
              onChange={e => setLeaveReason(e.target.value)}
              placeholder="Nhập lý do cụ thể..."
              className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:ring-2 focus:ring-primary outline-none resize-none"
            />
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
            <button
              onClick={() => { setShowLeaveModal(false); setEditingLeave(null); }}
              className="px-4 py-2 bg-slate-100 text-slate-700 font-bold rounded-lg text-sm hover:bg-slate-200"
            >
              Hủy
            </button>
            <button
              onClick={handleCreateLeave}
              disabled={isSubmitting || !leaveReason.trim()}
              className="px-5 py-2 bg-primary text-white font-bold rounded-lg text-sm hover:bg-blue-800 disabled:opacity-50"
            >
              {editingLeave ? 'Lưu thay đổi' : 'Gửi đơn xin nghỉ'}
            </button>
          </div>
        </div>
      </Modal>

      {/* Modal Duyệt đơn xin nghỉ phép */}
      <Modal
        isOpen={!!reviewLeave}
        onClose={() => setReviewLeave(null)}
        title={
          reviewAction === 'REJECT'
            ? `Không duyệt đơn xin nghỉ (${reviewStep === 1 ? 'Quản lý' : 'Lãnh đạo'})`
            : `Phê duyệt đơn xin nghỉ (${reviewStep === 1 ? 'Quản lý' : 'Lãnh đạo'})`
        }
        icon={reviewAction === 'REJECT' ? 'cancel' : 'rate_review'}
        size="md"
      >
        {reviewLeave && (
          <div className="space-y-4 py-2">
            <div className="bg-slate-50 p-3 rounded-lg border border-slate-200 text-xs space-y-1.5">
              <p><span className="font-bold text-slate-700">Nhân viên làm đơn:</span> <strong className="text-slate-900">{reviewLeave.userName}</strong></p>
              <p><span className="font-bold text-slate-700">Loại nghỉ:</span> {reviewLeave.leaveType}</p>
              <p><span className="font-bold text-slate-700">Thời gian nghỉ:</span> {formatDate(reviewLeave.startDate)} → {formatDate(reviewLeave.endDate)} ({reviewLeave.totalDays} ngày{reviewLeave.session === 'MORNING' ? ' - Buổi sáng' : reviewLeave.session === 'AFTERNOON' ? ' - Buổi chiều' : ''})</p>
              <div className="text-slate-800 leading-relaxed">
                <span className="font-bold text-slate-700">Lý do xin nghỉ:</span> {reviewLeave.reason}
              </div>
              {reviewStep === 2 && reviewLeave.step1ReviewerName && (
                <div className="pt-2 border-t border-slate-200/80 text-slate-800">
                  <p><span className="font-bold text-primary">Quản lý đã duyệt:</span> {reviewLeave.step1ReviewerName} {reviewLeave.step1ReviewedAt && `(${formatDate(reviewLeave.step1ReviewedAt)})`}</p>
                  {reviewLeave.step1ReviewNote && <p className="italic text-slate-600">Ý kiến Quản lý: "{reviewLeave.step1ReviewNote}"</p>}
                </div>
              )}
            </div>

            {/* Chuyển đổi trạng thái xử lý Duyệt / Không duyệt trong Modal */}
            <div className="flex items-center gap-2 bg-slate-100 p-1 rounded-lg border border-slate-200">
              <button
                type="button"
                onClick={() => setReviewAction('APPROVE')}
                className={`flex-1 py-1.5 text-xs font-bold rounded-md flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  reviewAction === 'APPROVE'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <span className="material-symbols-outlined text-[15px]">check_circle</span>
                <span>Phê duyệt đơn</span>
              </button>
              <button
                type="button"
                onClick={() => setReviewAction('REJECT')}
                className={`flex-1 py-1.5 text-xs font-bold rounded-md flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  reviewAction === 'REJECT'
                    ? 'bg-rose-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <span className="material-symbols-outlined text-[15px]">cancel</span>
                <span>Không duyệt đơn</span>
              </button>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                {reviewAction === 'REJECT' ? (
                  <span>
                    Lý do / Bình luận không duyệt <span className="text-rose-500">*</span>
                  </span>
                ) : (
                  <span>Ý kiến / Ghi chú phê duyệt (tùy chọn)</span>
                )}
              </label>
              <textarea
                rows={3}
                value={reviewNote}
                onChange={e => setReviewNote(e.target.value)}
                placeholder={
                  reviewAction === 'REJECT'
                    ? 'Nhập lý do không duyệt (bình luận sẽ được gửi thông báo trực tiếp đến nhân viên)...'
                    : (reviewStep === 1 ? 'Ghi chú ý kiến của quản lý trực tiếp...' : 'Ghi chú phê duyệt của Lãnh đạo...')
                }
                className={`w-full px-3 py-2 border rounded-lg text-sm outline-none resize-none transition-all ${
                  reviewAction === 'REJECT'
                    // allow-badge-border
                    ? 'border-rose-300 focus:ring-2 focus:ring-rose-400 bg-rose-50/20'
                    : 'border-slate-200 focus:ring-2 focus:ring-primary'
                }`}
              />
            </div>

            <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setReviewLeave(null)}
                disabled={isSubmitting}
                className="px-4 py-2 bg-slate-100 text-slate-700 hover:bg-slate-200 font-bold rounded-lg text-sm transition-all disabled:opacity-50 cursor-pointer"
              >
                Hủy
              </button>
              {reviewAction === 'REJECT' ? (
                <button
                  type="button"
                  onClick={() => {
                    if (!reviewNote.trim()) {
                      showToast('Vui lòng nhập lý do/bình luận không duyệt!', 'warning');
                      return;
                    }
                    handleReviewLeave('REJECTED');
                  }}
                  disabled={isSubmitting}
                  className="px-5 py-2 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-lg text-sm shadow-sm transition-all disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
                >
                  <span className="material-symbols-outlined text-[16px]">cancel</span>
                  <span>Xác nhận không duyệt</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => handleReviewLeave('APPROVED')}
                  disabled={isSubmitting}
                  className="px-5 py-2 bg-primary hover:bg-blue-800 text-white font-bold rounded-lg text-sm shadow-sm transition-all disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
                >
                  <span className="material-symbols-outlined text-[16px]">check_circle</span>
                  <span>Xác nhận duyệt</span>
                </button>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* View Image Modal */}
      <Modal
        isOpen={!!viewImage}
        onClose={() => {
          setViewImage(null);
          setViewLogMeta(null);
        }}
        title="Ảnh hiện trường"
        icon="image"
        size="lg"
      >
        {viewImage && (
          <div className="flex flex-col gap-3">
            <div className="bg-slate-100 rounded-lg overflow-hidden border border-slate-200 flex items-center justify-center min-h-[260px]">
              <img src={viewImage} alt="Attendance" className="max-w-full max-h-[60vh] object-contain" />
            </div>
            {viewLogMeta?.checkInLat !== undefined && viewLogMeta?.checkInLng !== undefined && (
              <GpsMiniMap
                lat={viewLogMeta.checkInLat}
                lng={viewLogMeta.checkInLng}
                address={viewLogMeta.checkInLocationName}
                heightClass="h-48 sm:h-56"
              />
            )}
            <div className="flex justify-end border-t border-slate-100 pt-3">
              <button
                onClick={() => {
                  setViewImage(null);
                  setViewLogMeta(null);
                }}
                className="px-5 py-2 bg-slate-100 text-slate-700 font-bold rounded-lg hover:bg-slate-200 transition-colors text-sm"
              >
                Đóng
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Chấm công Modal */}
      <Modal isOpen={showCheckInModal} onClose={() => setShowCheckInModal(false)} title="Chấm công" icon="fingerprint" size="md">
        <div className="space-y-2.5">
          <p className="text-xs text-slate-600">
            Thời gian chấm công: <span className="font-bold text-slate-800">{formatTime(new Date().toISOString())} {formatDate(new Date().toISOString())}</span>
          </p>

          {/* CHỌN DỰ ÁN / CÔNG TRÌNH */}
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Dự án / Công trình:
            </label>
            <CustomSelect
              value={selectedProject}
              onChange={e => setSelectedProject(e.target.value)}
              searchable={true}
              className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:ring-2 focus:ring-primary focus:outline-none bg-white font-medium"
            >
              <option value="">-- Chọn dự án / công trình --</option>
              {projects.map(p => (
                <option key={p.id} value={p.id}>
                  {p.name} {p.location ? `(${p.location})` : ''}
                </option>
              ))}
            </CustomSelect>
          </div>

          {/* CHỌN VỊ TRÍ CHẤM CÔNG: VỊ TRÍ CHÍNH HOẶC TRẠM PHỤ */}
          {checkInProject && (
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Vị trí chấm công:
              </label>
              <CustomSelect
                value={checkInPoint?.stationId ?? ''}
                onChange={e => setPickedStationId(e.target.value)}
                disabled={isLoadingStations}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:ring-2 focus:ring-primary focus:outline-none bg-white font-medium"
              >
                {checkInPoints.map(p => (
                  <option key={p.stationId || 'center'} value={p.stationId}>
                    {`${p.name}${p.distanceMeters !== undefined ? ` - cách ${formatDistance(p.distanceMeters)}` : ''}`}
                  </option>
                ))}
              </CustomSelect>
              {pickedStationId === null && gpsData && checkInPoints.length > 1 && (
                <p className="text-[11px] text-slate-500 mt-1">Đã chọn sẵn điểm phù hợp nhất theo GPS hiện tại.</p>
              )}
            </div>
          )}

          {/* ĐỊNH VỊ GPS SO SÁNH TRỰC TIẾP VỚI ĐIỂM CHẤM CÔNG ĐÃ CHỌN */}
          <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-bold text-slate-700">
                  Kiểm tra vị trí GPS:
                </label>
                <button
                  type="button"
                  onClick={handleTriggerGpsScan}
                  disabled={isGpsScanning}
                  className="text-[11px] font-bold text-primary hover:text-blue-800 flex items-center gap-1 cursor-pointer"
                >
                  <span className={`material-symbols-outlined text-[14px] ${isGpsScanning ? 'animate-spin' : ''}`}>sync</span>
                  {isGpsScanning ? 'Đang quét...' : 'Lấy lại vị trí'}
                </button>
              </div>

              {isGpsScanning ? (
                <div /* allow-badge-border */ className="p-3 bg-blue-50/70 border border-blue-200 rounded-lg flex items-center gap-3">
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-primary border-t-transparent shrink-0" />
                  <span className="text-xs text-blue-800 font-medium">Đang xác định tọa độ GPS của thiết bị...</span>
                </div>
              ) : gpsData ? (() => {
                const currentSelectedProj = checkInProject;
                if (!currentSelectedProj || !checkInPoint) {
                  return (
                    <div className="p-3 rounded-lg border border-slate-200 bg-slate-50 text-slate-600 text-xs flex items-center justify-between">
                      <span>Vui lòng chọn Dự án ở trên để đối chiếu khoảng cách GPS.</span>
                      <span className="text-[11px] font-bold text-slate-500">
                        {gpsData.lat.toFixed(5)}, {gpsData.lng.toFixed(5)}
                      </span>
                    </div>
                  );
                }

                const targetRadius = checkInPoint.radiusMeters;
                const distanceToTarget = checkInPoint.distanceMeters ?? null;
                const isWithinRadius = checkInPoint.isWithinRadius; // Dự án chưa có tọa độ: cho phép lưu vết thực địa

                return (
                  <div className={`p-3 rounded-lg border ${
                    // allow-badge-border
                    distanceToTarget !== null
                      ? (isWithinRadius
                          ? 'bg-emerald-50/80 border-emerald-300 text-emerald-950'
                          : attendanceConfig.gpsRequirement === 'strict'
                          ? 'bg-red-50/80 border-red-300 text-red-950'
                          : 'bg-amber-50/80 border-amber-300 text-amber-950')
                      : 'bg-blue-50/80 border-blue-300 text-blue-950'
                  }`}>
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-800">
                        {checkInPoint.stationId ? `${currentSelectedProj.name} · ${checkInPoint.name}` : currentSelectedProj.name}
                      </span>
                      {distanceToTarget !== null ? (
                        <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full border ${
                          isWithinRadius
                            ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                            : 'bg-amber-100 text-amber-800 border-amber-300'
                        }`}>
                          {isWithinRadius ? 'Trong phạm vi' : `Ngoài bán kính (${formatDistance(distanceToTarget)})`}
                        </span>
                      ) : (
                        <StatusDot status="Lưu vết thực địa" tone="info" />
                      )}
                    </div>
                    
                    <div className="text-[11px] mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-slate-700">
                      <span>Tọa độ của bạn: <b className="font-sans tabular-nums">{gpsData.lat.toFixed(5)}, {gpsData.lng.toFixed(5)}</b></span>
                      {distanceToTarget !== null && (
                        <span className="font-semibold text-slate-600">
                          (Cách {checkInPoint.stationId ? checkInPoint.name : 'dự án'} <b>{formatDistance(distanceToTarget)}</b> / bán kính ≤ {targetRadius}m)
                        </span>
                      )}
                      <a
                        href={getGoogleMapsLink(gpsData.lat, gpsData.lng)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-0.5 font-bold text-primary hover:underline"
                      >
                        <span>Xem trên Google Maps</span>
                        <span className="material-symbols-outlined text-[12px]">open_in_new</span>
                      </a>
                    </div>

                    {gpsData.address && (
                      <div className="text-[11px] mt-1 text-slate-700 flex items-start gap-1">
                        <span className="material-symbols-outlined text-[13px] text-slate-500 mt-0.5 shrink-0">location_on</span>
                        <span><b>Địa chỉ:</b> {gpsData.address}</span>
                      </div>
                    )}

                    <GpsMiniMap
                      lat={gpsData.lat}
                      lng={gpsData.lng}
                      address={gpsData.address}
                      heightClass="h-52 sm:h-64"
                    />

                    {distanceToTarget === null && (
                      <div className="text-[11px] text-blue-800 mt-1.5 bg-blue-100/70 p-2 rounded flex flex-wrap items-center justify-between gap-2">
                        <span>Dự án này chưa lưu tọa độ GPS cố định. Hệ thống sẽ ghi nhận tọa độ GPS thực tế của bạn.</span>
                        {(isAdmin || canViewAll) && (
                          <button
                            type="button"
                            onClick={async () => {
                              if (!window.confirm(`Ghim tọa độ (${gpsData.lat.toFixed(5)}, ${gpsData.lng.toFixed(5)}) làm vị trí dự án "${currentSelectedProj.name}" (bán kính 500m)?`)) {
                                return;
                              }
                              try {
                                await updateProject(currentSelectedProj.id, {
                                  latitude: gpsData.lat,
                                  longitude: gpsData.lng,
                                  radiusMeters: currentSelectedProj.radiusMeters || 500,
                                });
                                showToast(`Đã ghim tọa độ GPS cho dự án "${currentSelectedProj.name}" (bán kính 500m)!`, 'success');
                              } catch (err: any) {
                                showToast('Không thể lưu tọa độ dự án: ' + (err?.message || 'Lỗi kết nối'), 'error');
                              }
                            }}
                            className="px-2 py-1 bg-primary hover:bg-primary-hover text-white text-[11px] font-bold rounded-lg inline-flex items-center gap-1 cursor-pointer shrink-0"
                          >
                            <span className="material-symbols-outlined text-[13px]">push_pin</span>
                            <span>Ghim tọa độ này cho dự án</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })() : gpsError ? (
                <div /* allow-badge-border */ className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900 flex flex-col gap-2">
                  <div className="flex items-start gap-2">
                    <span className="material-symbols-outlined text-[20px] shrink-0 text-amber-600">location_off</span>
                    <div className="flex-1 min-w-0">
                      <div className="font-bold text-slate-800">Cần bật quyền truy cập vị trí GPS</div>
                      <div className="text-[11px] text-slate-600 mt-0.5 leading-relaxed">{gpsError}</div>
                    </div>
                  </div>
                  <div className="flex items-center justify-end gap-2 pt-1 border-t border-amber-200/60">
                    <button
                      type="button"
                      onClick={handleTriggerGpsScan}
                      disabled={isGpsScanning}
                      className="px-3 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded-md font-bold text-xs flex items-center gap-1 cursor-pointer transition shadow-2xs"
                    >
                      <span className="material-symbols-outlined text-[15px]">my_location</span>
                      <span>Thử lại GPS</span>
                    </button>
                  </div>
                </div>
              ) : null}
            </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
              Ảnh hiện trường <span className="text-rose-600 font-bold">*</span>
            </label>
            <div className="flex items-start gap-3 flex-wrap">
              {checkInImage ? (
                <div className="relative w-24 h-24 rounded-lg overflow-hidden border border-slate-200 shadow-xs group">
                  <img src={checkInImage} alt="preview" className="w-full h-full object-cover" />
                  <button
                    type="button"
                    onClick={() => setCheckInImage(null)}
                    className="absolute top-1 right-1 w-5 h-5 rounded-full bg-rose-500 hover:bg-rose-600 text-white flex items-center justify-center cursor-pointer shadow transition"
                    title="Xóa ảnh"
                  >
                    <span className="material-symbols-outlined text-[13px]">close</span>
                  </button>
                </div>
              ) : (
                <>
                  {/* Mobile: Ưu tiên nút Chụp ảnh trực tiếp */}
                  <div className="flex md:hidden items-center gap-2 w-full">
                    <button
                      type="button"
                      onClick={() => cameraInputRef.current?.click()}
                      className="flex-1 h-11 px-3 bg-primary hover:bg-primary-hover text-white text-xs font-bold rounded-lg inline-flex items-center justify-center gap-1.5 cursor-pointer active:opacity-90"
                    >
                      <span className="material-symbols-outlined text-[18px]">photo_camera</span>
                      <span>Chụp ảnh trực tiếp</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="h-11 px-3 border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-lg inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
                    >
                      <span className="material-symbols-outlined text-[18px]">image</span>
                      <span>Chọn ảnh</span>
                    </button>
                  </div>

                  {/* Desktop: Ô chọn / chụp ảnh gọn */}
                  <div className="hidden md:block relative w-24 h-24">
                    <button
                      type="button"
                      onClick={() => setShowAttachMenu(!showAttachMenu)}
                      className={`h-full w-full flex flex-col items-center justify-center rounded-lg border-2 border-dashed transition cursor-pointer ${
                        showAttachMenu
                          ? 'border-primary bg-blue-50 text-primary'
                          : 'border-slate-300 text-slate-500 hover:border-primary hover:bg-slate-50 hover:text-primary'
                      }`}
                    >
                      <span className="material-symbols-outlined mb-1 text-2xl">add_a_photo</span>
                      <span className="text-[11px] font-bold">Thêm ảnh</span>
                    </button>

                    {/* Popover Menu: Chụp ảnh mới / Chọn từ thư viện */}
                    {showAttachMenu && (
                      <>
                        <div className="fixed inset-0 z-40" onClick={() => setShowAttachMenu(false)} />
                        <div className="absolute left-0 top-full mt-1.5 z-50 bg-white rounded-xl shadow-md border border-slate-200 p-1.5 flex flex-col gap-1 min-w-[190px] animate-in fade-in zoom-in-95 duration-150">
                          <button
                            type="button"
                            onClick={() => {
                              setShowAttachMenu(false);
                              cameraInputRef.current?.click();
                            }}
                            className="flex items-center gap-2.5 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-emerald-50 hover:text-emerald-900 rounded-lg transition-colors text-left cursor-pointer"
                          >
                            <span className="material-symbols-outlined text-emerald-600 text-lg">photo_camera</span>
                            <span>Chụp ảnh mới</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setShowAttachMenu(false);
                              fileInputRef.current?.click();
                            }}
                            className="flex items-center gap-2.5 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-blue-50 hover:text-blue-900 rounded-lg transition-colors text-left cursor-pointer"
                          >
                            <span className="material-symbols-outlined text-blue-600 text-lg">image</span>
                            <span>Chọn từ thư viện / File</span>
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                </>
              )}
              {/* Input chọn ảnh từ máy */}
              <input ref={fileInputRef} type="file" accept="image/*" className="hidden" onChange={handleFileSelect} />
              {/* Input mở trực tiếp máy ảnh trên mobile / camera */}
              <input ref={cameraInputRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={handleFileSelect} />
            </div>
            {!checkInImage && (
              <p className="text-[11px] text-amber-600 mt-1.5 flex items-center gap-1">
                <span className="material-symbols-outlined text-[14px]">info</span>
                <span>Yêu cầu có ảnh chụp hiện trường để xác nhận công.</span>
              </p>
            )}
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Ghi chú (tùy chọn)</label>
            <textarea
              rows={2}
              value={notes}
              onChange={e => setNotes(e.target.value)}
              placeholder="Nhập ghi chú công việc..."
              className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:ring-2 focus:ring-primary focus:outline-none resize-none"
            />
          </div>
        </div>
        <div className="flex justify-end gap-2 pt-4 border-t border-slate-200 mt-2">
          <button onClick={() => setShowCheckInModal(false)}
            className="px-4 py-2 bg-slate-100 text-slate-700 font-bold rounded-lg hover:bg-slate-200 transition-colors text-sm cursor-pointer">
            Hủy
          </button>
          <button 
            onClick={handleCheckIn} 
            disabled={isSubmitting || isGpsScanning}
            className="flex items-center gap-2 px-5 py-2 bg-[#002060] hover:bg-blue-800 text-white font-bold rounded-lg disabled:opacity-50 transition-colors text-sm cursor-pointer shadow-sm active:scale-95"
          >
            {/* allow-badge-border */}
            {isSubmitting ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" /> : <span className="material-symbols-outlined text-lg">fingerprint</span>}
            Xác nhận Chấm công
          </button>
        </div>
      </Modal>

      {/* Admin Attendance Config Modal */}
      <AttendanceConfigModal
        isOpen={showConfigModal && (isSystemAdmin(user) || hasPermission(user, 'MANAGE_SETTINGS'))}
        onClose={() => setShowConfigModal(false)}
        config={attendanceConfig}
        onSave={handleSaveAttendanceConfig}
      />

      <ConfirmModal
        isOpen={deleteId !== null}
        onClose={() => setDeleteId(null)}
        onConfirm={handleDelete}
        title="Xác nhận xóa"
        message="Bạn có chắc chắn muốn xóa bản ghi chấm công này?"
        confirmText="Xóa"
        icon="delete"
      />

      <ConfirmModal
        isOpen={deleteLeaveId !== null}
        onClose={() => setDeleteLeaveId(null)}
        onConfirm={handleConfirmDeleteLeave}
        title="Xác nhận xóa đơn"
        message="Bạn có chắc chắn muốn xóa đơn nghỉ phép này?"
        confirmText="Xóa đơn"
        icon="delete"
      />

      {/* MOBILE ATTENDANCE FILTER BOTTOM SHEET */}
      {isAttendanceFilterSheetOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex flex-col justify-end">
          <div
            className="absolute inset-0 bg-slate-900/40"
            onClick={() => setIsAttendanceFilterSheetOpen(false)}
          />
          <div className="relative bg-white rounded-t-2xl p-4 space-y-4 shadow-2xl z-10 border-t border-slate-200 max-h-[85vh] overflow-y-auto pb-[calc(4.5rem+env(safe-area-inset-bottom,0px))]">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <div className="flex items-center gap-1.5 font-bold text-sm text-slate-900">
                <span className="material-symbols-outlined text-primary text-base">tune</span>
                <span>Bộ lọc Bảng chấm công & Lương</span>
              </div>
              <button
                type="button"
                onClick={() => setIsAttendanceFilterSheetOpen(false)}
                className="p-1 text-slate-500 hover:text-slate-600"
              >
                <span className="material-symbols-outlined text-lg">close</span>
              </button>
            </div>

            {/* Filter 0: Chế độ xem Chấm công */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-500 uppercase tracking-wider block">Mục quản lý</label>
              <div className="grid grid-cols-2 gap-1.5">
                {[
                  { key: 'timesheet', main: 'attendance', label: 'Bảng chấm công' },
                  { key: 'logs', main: 'attendance', label: 'Nhật ký vào/ra' },
                  { key: 'leave', main: 'leave', label: 'Xin nghỉ phép' },
                  { key: 'adjustment', main: 'adjustment', label: 'Bù công' },
                ].map((st) => (
                  <button
                    key={st.label}
                    type="button"
                    onClick={() => {
                      setMainTab(st.main as any);
                      if (st.main === 'attendance') setAttendanceSubTab(st.key as any);
                    }}
                    className={`py-2 px-2.5 rounded-lg text-xs font-bold border text-center transition-all cursor-pointer ${
                      (st.main === 'leave' && mainTab === 'leave') ||
                      (st.main === 'adjustment' && mainTab === 'adjustment') ||
                      (mainTab === 'attendance' && attendanceSubTab === st.key)
                        ? 'bg-[#002060] text-white border-[#002060] shadow-2xs'
                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {st.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Filter 1: Lọc Nhân viên */}
            {canViewAll && (
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-500 uppercase tracking-wider block">Nhân sự / Người dùng</label>
                <CustomSelect
                  variant="toolbar"
                  value={filterUser}
                  onChange={(e) => setFilterUser(e.target.value)}
                  className="w-full h-9 text-xs font-bold bg-slate-50 hover:bg-slate-100 text-slate-800 cursor-pointer"
                >
                  <option value="">Tất cả Nhân sự ({businessEngineers.length})</option>
                  {businessEngineers.map((eng) => (
                    <option key={eng.id} value={eng.name}>{eng.name}</option>
                  ))}
                </CustomSelect>
              </div>
            )}

            {/* Filter 2: Lọc Dự án */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-500 uppercase tracking-wider block">Dự án / Công trình</label>
              <CustomSelect
                variant="toolbar"
                value={selectedProject}
                onChange={(e) => setSelectedProject(e.target.value)}
                className="w-full h-9 text-xs font-bold bg-slate-50 hover:bg-slate-100 text-slate-800 cursor-pointer"
              >
                <option value="">Tất cả Dự án ({projects.length})</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>[{p.code || 'DA'}] {p.name}</option>
                ))}
              </CustomSelect>
            </div>

            {/* Filter 3: Dải ngày */}
            <div className="space-y-1.5 bg-slate-50 p-2.5 rounded-lg border border-transparent">
              <label className="text-xs font-bold text-slate-600 block">Khoảng thời gian chấm công</label>
              <div className="flex items-center gap-2 overflow-hidden">
                <input
                  type="date"
                  value={filterDateFrom}
                  onChange={(e) => setFilterDateFrom(e.target.value)}
                  className="flex-1 min-w-0 bg-white border border-transparent rounded-md p-2 text-xs font-semibold text-slate-800"
                />
                <span className="text-slate-500 font-bold shrink-0">→</span>
                <input
                  type="date"
                  value={filterDateTo}
                  onChange={(e) => setFilterDateTo(e.target.value)}
                  className="flex-1 min-w-0 bg-white border border-transparent rounded-md p-2 text-xs font-semibold text-slate-800"
                />
              </div>
            </div>

            {/* Action Buttons */}
            <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => {
                  setFilterUser('');
                  setSelectedProject('');
                  setFilterDateFrom('');
                  setFilterDateTo('');
                  setSearchQuery('');
                  setIsAttendanceFilterSheetOpen(false);
                }}
                className="flex-1 py-2.5 rounded-lg border border-slate-200 bg-slate-50 text-slate-600 font-bold text-xs cursor-pointer"
              >
                Xóa bộ lọc
              </button>
              <button
                type="button"
                onClick={() => setIsAttendanceFilterSheetOpen(false)}
                className="flex-1 py-2.5 rounded-lg bg-[#002060] text-white font-bold text-xs shadow-2xs cursor-pointer"
              >
                Áp dụng
              </button>
            </div>
          </div>
        </div>
      )}

      <Toast
        show={toast.show}
        message={toast.message}
        type={toast.type}
        onClose={() => setToast(prev => ({ ...prev, show: false }))}
      />
    </div>
  );
};
