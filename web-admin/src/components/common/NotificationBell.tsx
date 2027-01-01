import { openExternalUrl } from '../../utils/nativeFileUtils';
import React, { useState, useRef, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { Modal } from './Modal';
import { useRealtimeStore, generateTaskDueNotifications } from '../../services/realtimeStore';
import { useAuthStore, isSystemAdmin, isDirector } from '../../services/authStore';
import { useUIStore } from '../../services/uiStore';
import { sendSystemNotification, requestSystemNotificationPermission } from '../../services/systemNotificationService';
import { registerWebDeviceToken } from '../../services/notificationDispatchService';
import { isUserTaskAssigner, isUserTaskAssignee, isUserTaskFollower } from '../../utils/taskPermission';

interface NotificationBellProps {
  isSidebar?: boolean;
  isExpanded?: boolean;
}

const normalizeStr = (s: any): string => {
  return String(s || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/\s+/g, ' ');
};

export const isNotificationForUser = (notification: any, user: any, engineers: any[] = [], allTasks: any[] = []) => {
  if (!user) return true;
  const role = String(user.role || '').toLowerCase();
  const username = String(user.username || '').trim().toLowerCase();
  const name = String(user.name || '').trim().toLowerCase();
  const normName = normalizeStr(user.name);
  const userId = String(user.id || '').trim().toLowerCase();
  const userEmail = String(user.email || '').trim().toLowerCase();
  const userPhone = String(user.phone || '').trim();

  // Admin hệ thống (kỹ thuật): nếu CHỈ là tài khoản quản trị kỹ thuật thuần túy (không kiêm Giám đốc, không kiêm Quản lý/PM)
  // thì chỉ xem các thông báo hệ thống / cập nhật app để tránh loãng.
  // Nhưng nếu có chức danh/quyền hạn điều hành (Giám đốc, PM, hoặc phân quyền cụ thể) thì vẫn nhận thông báo nghiệp vụ bình thường.
  const isSysAdmin = isSystemAdmin(user);
  const isDirectorUser = isDirector(user);
  const hasBusinessLeadership = isDirectorUser || role === 'pm' || role === 'quản lý dự án' || role === 'manager' || role === 'quản lý' || role === 'giám sát' || (user?.permissions && user.permissions.length > 5);

  if (isSysAdmin && !hasBusinessLeadership) {
    // Admin kỹ thuật thuần túy chỉ nhận thông báo về cập nhật phần mềm hoặc bảo trì hệ thống
    const typeStr = String(notification?.type || '');
    const tLow = String(notification?.title || '').toLowerCase();
    return typeStr.startsWith('system_') || typeStr.startsWith('app_update') || tLow.includes('cập nhật phần mềm');
  }

  const isAdmin = isDirectorUser || role === 'pm' || role === 'quản lý dự án' || role === 'manager' || role === 'quản lý' || role === 'giám sát' || (isSysAdmin && hasBusinessLeadership);

  // Find engineer object(s) corresponding to current user
  const myEngs = (engineers || []).filter(e => {
    if (!e) return false;
    const eId = String(e.id || '').trim().toLowerCase();
    const eName = String(e.name || '').trim().toLowerCase();
    const eNormName = normalizeStr(e.name);
    const eUsername = String(e.username || '').trim().toLowerCase();
    const ePhone = String(e.phone || '').trim();
    const eEmail = String(e.email || '').trim().toLowerCase();

    return (
      (eId && (eId === userId || (userId.startsWith('user-') && eId === userId.replace('user-', '')))) ||
      (e.auth_user_id && String(e.auth_user_id).trim().toLowerCase() === userId) ||
      (eName && (eName === name || eNormName === normName)) ||
      (eUsername && (eUsername === username || (userId.startsWith('user-') && eUsername === userId.replace('user-', '')))) ||
      (eEmail && userEmail && (eEmail === userEmail || eEmail.split('@')[0] === userEmail.split('@')[0])) ||
      (ePhone && userPhone && ePhone.replace(/\D/g, '') === userPhone.replace(/\D/g, '') && ePhone.replace(/\D/g, '').length >= 7)
    );
  });

  const myEng = myEngs[0];

  const myIds = Array.from(new Set([
    userId,
    userId.replace(/^user-/, ''),
    username,
    ...myEngs.map(e => String(e.id || '').trim().toLowerCase()),
    ...myEngs.map(e => String(e.auth_user_id || '').trim().toLowerCase()),
    ...myEngs.map(e => String(e.username || '').trim().toLowerCase())
  ].filter(Boolean)));

  const userTitle = String(user.title || '').trim().toLowerCase();
  const myNames = Array.from(new Set([
    name,
    username,
    normName,
    userTitle,
    normalizeStr(userTitle),
    username.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase(),
    ...myEngs.map(e => String(e.name || '').trim().toLowerCase()),
    ...myEngs.map(e => normalizeStr(e.name)),
    ...myEngs.map(e => String(e.username || '').trim().toLowerCase()),
    ...myEngs.map(e => String(e.title || '').trim().toLowerCase()),
    ...myEngs.map(e => normalizeStr(e.title))
  ].filter(Boolean)));

  const isMatchingName = (target: string) => {
    if (!target) return false;
    const tTrim = target.trim().toLowerCase();
    const tNorm = normalizeStr(target);
    if (!tTrim || !tNorm) return false;
    
    return myNames.some(n => {
      if (!n) return false;
      if (tTrim === n || tNorm === n) return true;
      const nNorm = normalizeStr(n);
      if (tNorm === nNorm) return true;
      if (nNorm.length >= 3 && (tNorm.includes(nNorm) || nNorm.includes(tNorm))) return true;
      if (tTrim.length >= 3 && (tTrim.includes(n) || n.includes(tTrim))) return true;
      return false;
    });
  };

  const isMatchingId = (targetId: string) => {
    if (!targetId) return false;
    const tId = String(targetId).trim().toLowerCase();
    if (myIds.includes(tId) || myIds.includes(tId.replace(/^user-/, ''))) return true;
    
    // Cross-reference targetId with engineers list:
    // If targetId is an engineer.id or engineer.auth_user_id belonging to one of myEngs
    const matchedEng = (engineers || []).find(e => {
      if (!e) return false;
      const eId = String(e.id || '').trim().toLowerCase();
      const eAuthId = String(e.auth_user_id || '').trim().toLowerCase();
      return eId === tId || eAuthId === tId;
    });
    if (matchedEng) {
      const eId = String(matchedEng.id || '').trim().toLowerCase();
      const eAuthId = String(matchedEng.auth_user_id || '').trim().toLowerCase();
      if (myIds.includes(eId) || (eAuthId && myIds.includes(eAuthId))) return true;
    }
    return false;
  };

  // User's assigned project codes
  const userProjectCodes = new Set<string>([
    ...(Array.isArray(user.projectCodes) ? user.projectCodes : []),
    ...(Array.isArray(myEng?.projects) ? myEng.projects : []),
    ...(Array.isArray(myEng?.projectCodes) ? myEng.projectCodes : []),
    user.projectCode || ''
  ].map(p => String(p || '').trim().toUpperCase()).filter(Boolean));

  const title = String(notification.title || '');
  const message = String(notification.message || '');
  const typeStr = String(notification.type || '');
  const linkStr = String(notification.link || '');
  const tLow = title.toLowerCase();
  const mLow = message.toLowerCase();

  // 0. SENDER / CREATOR FILTER (do not notify the action author themselves)
  const isSenderById = Boolean(
    (notification.senderId && isMatchingId(notification.senderId)) ||
    (notification.createdById && isMatchingId(notification.createdById))
  );

  const senderNameStr = String(notification.senderName || '').trim().toLowerCase();
  const isGenericSender = ['quản trị hệ thống', 'quản trị viên', 'hệ thống', 'admin', 'quản lý'].includes(senderNameStr);
  const isSenderByName = !isGenericSender && Boolean(senderNameStr && (
    senderNameStr === name || 
    senderNameStr === username || 
    (normName && normalizeStr(senderNameStr) === normName)
  ));

  // 0.5 CHAT MENTION (@tag): chỉ người được nhắc tên mới nhận (`chat_mention:::id:::tên`)
  if (typeStr.startsWith('chat_mention')) {
    const parts = typeStr.split(':::');
    const targetIds = (parts[1] || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
    const targetNames = (parts[2] || '').split(',').map(s => s.trim()).filter(Boolean);
    if (isSenderById || isSenderByName) return false;
    return Boolean(targetIds.some(tId => isMatchingId(tId)) || targetNames.some(tName => isMatchingName(tName)));
  }

  // ─── 1. TASK-RELATED NOTIFICATIONS: STRICT RECIPIENT FILTERING ───
  const isTaskNotification = 
    typeStr.startsWith('task_') ||
    tLow.startsWith('giao việc') ||
    tLow.includes('giao việc') ||
    tLow.includes('được giao') ||
    tLow.includes('nhận việc') ||
    tLow.includes('nghiệm thu') ||
    tLow.includes('thắc mắc') ||
    tLow.includes('trao đổi') ||
    tLow.includes('hướng dẫn') ||
    tLow.includes('phản hồi') ||
    tLow.includes('hoàn thành công việc') ||
    tLow.includes('báo cáo hoàn thành') ||
    tLow.includes('nhắc hạn công việc') ||
    tLow.includes('quá hạn hoàn thành');

  if (isTaskNotification) {
    if (isSenderById || isSenderByName) return false;

    // Look up associated task in memory if available
    let associatedTask: any = null;
    if (Array.isArray(allTasks) && allTasks.length > 0) {
      if (linkStr.includes('taskId=')) {
        const match = linkStr.match(/taskId=([^&]+)/);
        if (match) {
          const tId = decodeURIComponent(match[1]);
          associatedTask = allTasks.find(t => t.id === tId || String(t.id).toLowerCase() === tId.toLowerCase());
        }
      }
      if (!associatedTask && linkStr) {
        associatedTask = allTasks.find(t => t.id && (linkStr.includes(encodeURIComponent(t.id)) || linkStr.includes(t.id)));
      }
    }

    if (associatedTask) {
      const isTaskAssigner = isUserTaskAssigner(user, associatedTask, engineers);
      const isTaskAssignee = isUserTaskAssignee(user, associatedTask, engineers);
      const isTaskFollower = isUserTaskFollower(user, associatedTask, engineers);

      // 1A. Nhận việc / Báo cáo hoàn thành -> Người giao việc VÀ người theo dõi nhận
      if (
        typeStr.startsWith('task_accepted') || 
        typeStr.startsWith('task_completed') ||
        tLow.includes('đã nhận việc') || 
        tLow.includes('hoàn thành công việc') || 
        tLow.includes('báo cáo hoàn thành') ||
        tLow.includes('báo cáo xong')
      ) {
        if (isTaskAssigner || isTaskFollower) return true;
      }

      // 1B. Phản hồi / Trao đổi / Thắc mắc / Hướng dẫn / Xóa -> Cả Assigner, Assignee, Follower đều nhận
      if (
        typeStr.startsWith('task_reply') || 
        typeStr.startsWith('task_question') || 
        typeStr.startsWith('task_due') ||
        typeStr.startsWith('task_deleted') ||
        tLow.includes('phản hồi') || 
        tLow.includes('trao đổi') || 
        tLow.includes('thắc mắc') || 
        tLow.includes('hướng dẫn') || 
        tLow.includes('quá hạn hoàn thành') || 
        tLow.includes('nhắc hạn công việc') ||
        tLow.includes('xóa công việc')
      ) {
        if (isTaskAssigner || isTaskAssignee || isTaskFollower) return true;
      }

      // 1C. Giao việc / Nghiệm thu -> Assignee nhận
      if (
        typeStr.startsWith('task_assigned') || 
        typeStr.startsWith('task_approved') ||
        tLow.startsWith('giao việc') || 
        tLow.includes('giao việc') ||
        tLow.includes('được giao') || 
        tLow.includes('nghiệm thu')
      ) {
        if (isTaskAssignee) return true;
      }

      // 1D. Theo dõi công việc -> Follower nhận
      if (
        typeStr.startsWith('task_follower') ||
        tLow.includes('theo dõi')
      ) {
        if (isTaskFollower) return true;
      }
    }

    // Fallback based on type payload :::id1,id2:::name1,name2
    if (
      typeStr.startsWith('task_accepted') || 
      typeStr.startsWith('task_completed') ||
      tLow.includes('đã nhận việc') || 
      tLow.includes('hoàn thành công việc') || 
      tLow.includes('báo cáo hoàn thành') ||
      tLow.includes('báo cáo xong')
    ) {
      if (typeStr.includes(':::')) {
        const parts = typeStr.split(':::');
        const targetIds = (parts[1] || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
        const targetNames = (parts[2] || '').split(',').map(s => s.trim()).filter(Boolean);

        const isMeId = targetIds.some(tId => isMatchingId(tId));
        const isMeName = targetNames.some(tName => isMatchingName(tName));

        if (isMeId || isMeName) return true;
        if (targetIds.includes('admin') || targetIds.length === 0 || targetNames.some(tn => tn.toLowerCase().includes('quản lý') || tn.toLowerCase().includes('quản trị viên') || tn.toLowerCase().includes('admin'))) {
          return isAdmin;
        }
        return false;
      }
      return isAdmin;
    }

    if (
      typeStr.startsWith('task_reply') || 
      typeStr.startsWith('task_question') || 
      typeStr.startsWith('task_due') ||
      tLow.includes('phản hồi') || 
      tLow.includes('trao đổi') || 
      tLow.includes('thắc mắc') || 
      tLow.includes('hướng dẫn') || 
      tLow.includes('quá hạn hoàn thành') || 
      tLow.includes('nhắc hạn công việc')
    ) {
      if (typeStr.includes(':::')) {
        const parts = typeStr.split(':::');
        const targetIds = (parts[1] || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
        const targetNames = (parts[2] || '').split(',').map(s => s.trim()).filter(Boolean);

        const isMeId = targetIds.some(tId => isMatchingId(tId));
        const isMeName = targetNames.some(tName => isMatchingName(tName));

        if (isMeId || isMeName) return true;
        if (targetIds.includes('admin') || targetIds.length === 0 || targetNames.some(tn => tn.toLowerCase().includes('quản lý') || tn.toLowerCase().includes('quản trị viên') || tn.toLowerCase().includes('admin'))) {
          return isAdmin;
        }
        return false;
      }
      return true;
    }

    if (
      typeStr.startsWith('task_follower') ||
      tLow.includes('theo dõi')
    ) {
      if (typeStr.includes(':::')) {
        const parts = typeStr.split(':::');
        const targetIds = (parts[1] || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
        const targetNames = (parts[2] || '').split(',').map(s => s.trim()).filter(Boolean);

        const isMeId = targetIds.some(tId => isMatchingId(tId));
        const isMeName = targetNames.some(tName => isMatchingName(tName));
        return Boolean(isMeId || isMeName);
      }
      return false;
    }

    if (
      typeStr.startsWith('task_assigned') || 
      typeStr.startsWith('task_approved') ||
      tLow.startsWith('giao việc') || 
      tLow.includes('giao việc') ||
      tLow.includes('được giao') || 
      tLow.includes('nghiệm thu')
    ) {
      if (typeStr.includes(':::')) {
        const parts = typeStr.split(':::');
        const targetIds = (parts[1] || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
        const targetNames = (parts[2] || '').split(',').map(s => s.trim()).filter(Boolean);

        const isMeId = targetIds.some(tId => isMatchingId(tId));
        const isMeName = targetNames.some(tName => isMatchingName(tName));

        if (isMeId || isMeName) {
          return true;
        }
        return false;
      }

      if (notification.recipientId && isMatchingId(notification.recipientId)) return true;
      if (notification.recipientName && isMatchingName(notification.recipientName)) return true;

      if (tLow.startsWith('giao việc:')) {
        const assignedNames = title.replace(/^giao việc:\s*/i, '').split(',').map(s => s.trim());
        if (assignedNames.some(aName => isMatchingName(aName))) return true;
      }

      if (mLow.includes('cho bạn')) return true;

      const match = message.match(/cho\s+([^.]+)\.?$/i);
      if (match && match[1]) {
        const candidateNames = match[1].split(',').map(s => s.trim());
        if (candidateNames.some(cName => isMatchingName(cName))) return true;
      }

      return false;
    }

    return true;
  }

  // Filter sender from seeing non-task broadcast
  if (isSenderById || isSenderByName) {
    return false;
  }

  // 2. Attendance notifications (e.g. 'Chấm công vào ca', 'Chấm công ra ca'): ONLY for Admin/Managers & Authorized Personnel
  if (
    tLow.includes('chấm công') || 
    tLow.includes('vào ca') || 
    tLow.includes('ra ca') || 
    tLow.includes('điểm danh') || 
    mLow.includes('check-in') || 
    mLow.includes('check-out') || 
    typeStr.startsWith('attendance')
  ) {
    const userTitleNorm = normalizeStr(user.title || '');
    const isAttendanceManager = Boolean(
      isAdmin ||
      role.includes('quản lý') ||
      role.includes('giám sát') ||
      role.includes('chỉ huy') ||
      role.includes('manager') ||
      role.includes('pm') ||
      userTitleNorm.includes('quan ly') ||
      userTitleNorm.includes('truong') ||
      userTitleNorm.includes('chi huy') ||
      userTitleNorm.includes('giam doc') ||
      user.permissions?.includes('VIEW_ALL_ATTENDANCE') ||
      user.permissions?.includes('MANAGE_ATTENDANCE') ||
      user.permissions?.includes('MANAGE_PAYROLL') ||
      user.permissions?.includes('APPROVE_LEAVE_STEP1') ||
      user.permissions?.includes('APPROVE_LEAVE_FINAL')
    );
    return isAttendanceManager;
  }

  // 3. Leave requests: Targeted notifications based on metadata type (`leave_pending:::targetId:::targetName`)
  if (tLow.includes('nghỉ phép') || mLow.includes('nghỉ phép') || typeStr.startsWith('leave')) {
    if (typeStr.includes(':::')) {
      const parts = typeStr.split(':::');
      const actionType = parts[0];
      const targetIds = (parts[1] || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
      const targetNames = (parts[2] || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);

      const isMeId = targetIds.some(tId => isMatchingId(tId));
      const isMeName = targetNames.some(tName => isMatchingName(tName));

      if (isMeId || isMeName) return true;

      // Khi Quản lý duyệt bước 1 -> Luôn gửi thông báo cho Quản trị viên / Ban Giám Đốc
      if (actionType === 'leave_step1_approved' || tLow.includes('quản lý duyệt') || mLow.includes('chờ quản trị')) {
        if (isAdmin || user?.permissions?.includes('APPROVE_LEAVE_FINAL' as any)) return true;
      }

      // Khi đơn gửi cho Admin / Quản trị viên
      if (targetIds.includes('admin') || targetNames.some(tn => tn.includes('quản trị') || tn.includes('admin') || tn.includes('giám đốc'))) {
        return isAdmin || user?.permissions?.includes('APPROVE_LEAVE_FINAL' as any);
      }

      return false; // Chỉ gửi đích danh người duyệt được chọn, không spam người khác
    }

    if (tLow.includes('đã được duyệt') || tLow.includes('từ chối') || tLow.includes('phê duyệt')) {
      if (myNames.some(n => mLow.includes(n))) return true;
    }
    return isAdmin;
  }

  // 4. Fund requests (Yêu cầu cấp quỹ: `fund_request_...:::targetId:::targetName`)
  if (tLow.includes('cấp quỹ') || mLow.includes('cấp quỹ') || typeStr.startsWith('fund_request')) {
    // 1. Không gửi thông báo "Yêu cầu cấp quỹ mới (chờ duyệt/kiểm tra)" cho chính người tạo đơn
    const isFundRequestPending = typeStr.startsWith('fund_request_pending') || typeStr.startsWith('fund_request_checked') || tLow.includes('yêu cầu cấp quỹ mới');
    const isSenderInMessage = myNames.some(n => n && mLow.startsWith(n.toLowerCase()));
    if (isFundRequestPending && (isSenderById || isSenderByName || isSenderInMessage)) {
      return false;
    }

    if (typeStr.includes(':::')) {
      const parts = typeStr.split(':::');
      const targetIds = (parts[1] || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
      const targetNames = (parts[2] || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);

      const isMeId = targetIds.some(tId => isMatchingId(tId));
      const isMeName = targetNames.some(tName => isMatchingName(tName));

      // Người được chỉ định đích danh luôn thấy
      if (isMeId || isMeName) return true;

      // Nếu tên người dùng xuất hiện trong nội dung hoặc tiêu đề (ví dụ: "cho Nguyễn Văn A", "yêu cầu của B")
      if (myNames.some(n => n && n.length >= 3 && (mLow.includes(n.toLowerCase()) || tLow.includes(n.toLowerCase())))) {
        return true;
      }

      // Admin / Quản trị viên / Người có quyền kiểm tra, duyệt, chuyển tiền (nếu không phải người tạo đơn) luôn thấy yêu cầu chờ xử lý
      if (
        isAdmin || 
        user?.role === 'admin' || 
        user?.permissions?.includes('CHECK_FUND_REQUEST' as any) ||
        user?.permissions?.includes('APPROVE_FUND_REQUEST' as any) ||
        user?.permissions?.includes('PROCESS_FUND_TRANSFER' as any) ||
        user?.permissions?.includes('CONFIRM_FUND_RECEIPT' as any) ||
        user?.permissions?.includes('MANAGE_PAYROLL' as any) || 
        user?.permissions?.includes('APPROVE_LEAVE_FINAL' as any)
      ) {
        return true;
      }

      return false;
    }

    if (tLow.includes('đã được duyệt') || tLow.includes('từ chối') || tLow.includes('phê duyệt')) {
      if (myNames.some(n => mLow.includes(n))) return true;
    }
    return isAdmin;
  }

  // 5. Admins and managers can see all other project/general notifications
  if (isAdmin) return true;

  // 6. Check explicit recipient properties if available
  if (notification.recipientId) {
    if (String(notification.recipientId).toLowerCase() === userId || (myEng && String(notification.recipientId).toLowerCase() === String(myEng.id).toLowerCase())) {
      return true;
    }
  }
  if (notification.recipientName) {
    const rName = String(notification.recipientName).toLowerCase();
    if (myNames.some(n => rName.includes(n) || n.includes(rName))) {
      return true;
    }
  }

  // 7. Check metadata in type (e.g. 'project_created:::PJ_CODE:::ID1,ID2', 'document_update:::PJ_CODE')
  if (typeStr.includes(':::')) {
    const parts = typeStr.split(':::');
    const prefix = parts[0];
    const targetProject = parts[1]?.toUpperCase();
    const decodedTargetProj = decodeURIComponent(parts[1] || '').toUpperCase();
    const targetIds = (parts[2] || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);

    if (['project', 'project_created', 'project_new', 'document_update', 'field_log', 'material_update', 'issue_alert', 'document_due'].includes(prefix)) {
      if (targetIds.some(tId => isMatchingId(tId))) return true;
      if (decodedTargetProj && (userProjectCodes.has(decodedTargetProj) || userProjectCodes.has(targetProject))) return true;
      if (targetProject === 'COMPANY') return true;
      return false;
    }

    const targetId = parts[1]?.toLowerCase();
    const targetName = parts[2]?.toLowerCase();
    if (targetId && (isMatchingId(targetId) || (myEng && targetId === String(myEng.id).toLowerCase()))) return true;
    if (targetName && isMatchingName(targetName)) return true;
    return false;
  }

  // 8. Match project code in message tag like [PROJECT_CODE]
  const pMatch = message.match(/\[([A-Za-z0-9_-]+)\]/);
  if (pMatch) {
    const code = pMatch[1].toUpperCase();
    if (code === 'COMPANY') return true;
    if (userProjectCodes.has(code)) return true;
    return false;
  }

  // Không spam thông báo dự án cho nhân sự không liên quan
  if (tLow.includes('dự án mới') || tLow.includes('tạo dự án') || typeStr.startsWith('project')) {
    return false;
  }

  return false;
};

// Helper phân loại Thông báo (người dùng/nghiệp vụ) vs Cảnh báo (hệ thống/quá hạn/nhắc hạn)
export const isAlertNotification = (n: any): boolean => {
  if (!n) return false;
  const typeStr = String(n.type || '').toLowerCase();
  const titleLower = String(n.title || '').toLowerCase();
  const icon = String(n.icon || '').toLowerCase();

  return (
    typeStr.startsWith('document_due') ||
    typeStr.startsWith('task_deadline') ||
    typeStr.startsWith('task_due') ||
    typeStr.startsWith('due_') ||
    typeStr.startsWith('overdue_') ||
    typeStr === 'issue_alert' ||
    icon === 'warning' ||
    icon === 'report_problem' ||
    titleLower.includes('quá hạn') ||
    titleLower.includes('cảnh báo') ||
    titleLower.includes('nhắc hạn') ||
    titleLower.includes('sắp hết hạn') ||
    titleLower.includes('chậm tiến độ')
  );
};

export const NotificationBell: React.FC<NotificationBellProps> = ({ isSidebar = false, isExpanded = false }) => {
  const navigate = useNavigate();
  const notifications = useRealtimeStore(s => s.notifications);
  const projects = useRealtimeStore(s => s.projects);
  const engineers = useRealtimeStore(s => s.engineers);
  const tasks = useRealtimeStore(s => s.tasks);
  const markNotificationRead = useRealtimeStore(s => s.markNotificationRead);
  const markAllNotificationsRead = useRealtimeStore(s => s.markAllNotificationsRead);
  const deleteNotification = useRealtimeStore(s => s.deleteNotification);
  const clearNotifications = useRealtimeStore(s => s.clearNotifications);
  const user = useAuthStore(state => state.user);
  const showNotificationBell = useUIStore(state => state.showNotificationBell);
  const autoShowNotificationPopup = useUIStore(state => state.autoShowNotificationPopup);
  const availableUpdateVersion = useUIStore(state => state.availableUpdateVersion);
  const isOpsErp = useUIStore(state => state.appThemeMode) === 'ops_erp';
  
  const [showPopover, setShowPopover] = useState(false);
  const [showCenterModal, setShowCenterModal] = useState(false);
  const [alertTab, setAlertTab] = useState<'ALL' | 'OVERDUE' | 'UPCOMING'>('ALL');
  const [categoryTab, setCategoryTab] = useState<'notifications' | 'alerts'>('notifications');
  const [activeTab, setActiveTab] = useState<'unread' | 'all'>('unread');
  const popoverRef = useRef<HTMLDivElement>(null);

  // ─── Dragging functionality state & refs (transient per session, resets to default on reload) ───
  const [position, setPosition] = useState<{ x: number; y: number } | null>(null);

  const isDraggingRef = useRef(false);
  const dragStartRef = useRef<{ startX: number; startY: number; initX: number; initY: number }>({ startX: 0, startY: 0, initX: 0, initY: 0 });
  const hasMovedRef = useRef(false);
  const buttonRef = useRef<HTMLDivElement>(null);

  const handlePointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;

    const btnElem = buttonRef.current;
    if (!btnElem) return;

    const rect = btnElem.getBoundingClientRect();
    const currentX = position ? position.x : rect.left;
    const currentY = position ? position.y : rect.top;

    isDraggingRef.current = true;
    hasMovedRef.current = false;
    dragStartRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      initX: currentX,
      initY: currentY,
    };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!isDraggingRef.current) return;

    const dx = e.clientX - dragStartRef.current.startX;
    const dy = e.clientY - dragStartRef.current.startY;

    if (!hasMovedRef.current && (Math.abs(dx) > 5 || Math.abs(dy) > 5)) {
      hasMovedRef.current = true;
      try {
        (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
      } catch (err) {}
    }

    if (hasMovedRef.current) {
      const newX = Math.max(10, Math.min(window.innerWidth - 50, dragStartRef.current.initX + dx));
      const newY = Math.max(10, Math.min(window.innerHeight - 50, dragStartRef.current.initY + dy));
      setPosition({ x: newX, y: newY });
    }
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (!isDraggingRef.current) return;
    isDraggingRef.current = false;

    try {
      (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId);
    } catch (err) {}

    setTimeout(() => {
      hasMovedRef.current = false;
    }, 120);
  };

  const handlePointerCancel = (e: React.PointerEvent) => {
    isDraggingRef.current = false;
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId);
    } catch (err) {}
    setTimeout(() => {
      hasMovedRef.current = false;
    }, 120);
  };

  const [isPushRegistered, setIsPushRegistered] = useState(false);
  const [isRegisteringPush, setIsRegisteringPush] = useState(false);

  const handleEnableDevicePush = async (e: React.MouseEvent) => {
    e.stopPropagation();
    setIsRegisteringPush(true);
    try {
      const ok = await registerWebDeviceToken(user?.id, user?.username);
      if (ok) {
        setIsPushRegistered(true);
        sendSystemNotification({
          title: 'Đã kích hoạt thông báo đẩy!',
          body: 'Điện thoại của bạn giờ đây sẽ nhận được chuông và thông báo ngay cả khi tắt ứng dụng.',
        });
      } else {
        alert('Vui lòng bấm [Cho phép / Allow] khi trình duyệt hoặc điện thoại hiển thị yêu cầu thông báo.');
      }
    } finally {
      setIsRegisteringPush(false);
    }
  };

  const handleBellClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    // Kích hoạt xin quyền thông báo khi người dùng bấm vào chuông (Đáp ứng chính sách bắt buộc User Gesture của Apple iOS Safari)
    requestSystemNotificationPermission();
    setShowPopover(prev => !prev);
  };




  // Per-user dismissed/cleared notification IDs (so each user account only deletes notifications for themselves)
  const userStorageKey = useMemo(() => {
    const uKey = user?.id || user?.username || 'guest';
    return `buildcore_dismissed_notifs_${uKey}`;
  }, [user]);

  const [dismissedNotifIds, setDismissedNotifIds] = useState<Set<string>>(() => {
    try {
      const uKey = user?.id || user?.username || 'guest';
      const raw = localStorage.getItem(`buildcore_dismissed_notifs_${uKey}`);
      return raw ? new Set(JSON.parse(raw)) : new Set();
    } catch {
      return new Set();
    }
  });

  // Per-user READ state. The DB `read` column is shared by every account, so using it made one
  // user's "read"/"mark all read" hide the notification from everybody else (e.g. the assigner).
  const readStorageKey = useMemo(() => `buildcore_read_notifs_${user?.id || user?.username || 'guest'}`, [user]);
  const [readNotifIds, setReadNotifIds] = useState<Set<string>>(() => {
    try {
      const raw = localStorage.getItem(`buildcore_read_notifs_${user?.id || user?.username || 'guest'}`);
      return raw ? new Set(JSON.parse(raw)) : new Set();
    } catch {
      return new Set();
    }
  });
  const addReadIds = (ids: string[]) => {
    setReadNotifIds(prev => {
      const next = new Set(prev);
      ids.forEach(id => next.add(id));
      try {
        localStorage.setItem(readStorageKey, JSON.stringify(Array.from(next).slice(-500)));
      } catch {}
      return next;
    });
  };

  // First run for this account: notifications already flagged read in DB count as read (avoid flood of "unread")
  useEffect(() => {
    try {
      const seedKey = `${readStorageKey}_seeded`;
      if (localStorage.getItem(seedKey) || !Array.isArray(notifications) || notifications.length === 0) return;
      localStorage.setItem(seedKey, '1');
      addReadIds(notifications.filter((n: any) => n.read).map((n: any) => n.id));
    } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readStorageKey, notifications.length]);

  // Keep dismissed state in sync if user changes
  useEffect(() => {
    try {
      const raw = localStorage.getItem(userStorageKey);
      setDismissedNotifIds(raw ? new Set(JSON.parse(raw)) : new Set());
    } catch {
      setDismissedNotifIds(new Set());
    }
  }, [userStorageKey]);

  const handleMarkAllAsRead = async (e: React.MouseEvent) => {
    e.stopPropagation();
    // Đánh dấu đã đọc cho danh mục hiện tại (hoặc tất cả nếu muốn)
    const targetList = categoryNotifications.length > 0 ? categoryNotifications : displayNotifications;
    const ids = targetList.map((n: any) => n.id);
    addReadIds(ids);
    const store = useRealtimeStore.getState();
    ids.forEach(id => {
      store.markNotificationRead(id);
    });
  };

  const handleClearRead = (e: React.MouseEvent) => {
    e.stopPropagation();
    // CHỈ ẩn các thông báo ĐÃ ĐỌC thuộc danh mục đang xem cho riêng tài khoản hiện tại
    const targetList = categoryNotifications.length > 0 ? categoryNotifications : displayNotifications;
    const readIds = targetList.filter(n => n.read).map(n => n.id);
    if (readIds.length === 0) return;

    setDismissedNotifIds(prev => {
      const next = new Set(prev);
      readIds.forEach(id => next.add(id));
      try {
        localStorage.setItem(userStorageKey, JSON.stringify(Array.from(next)));
      } catch (err) {
        console.error(err);
      }
      return next;
    });
  };

  const handleDismissNotification = (e: React.MouseEvent, notifId: string) => {
    e.stopPropagation();
    setDismissedNotifIds(prev => {
      const next = new Set(prev);
      next.add(notifId);
      try {
        localStorage.setItem(userStorageKey, JSON.stringify(Array.from(next)));
      } catch (err) {
        console.error(err);
      }
      return next;
    });
  };

  const handleNotificationClick = (notification: any) => {
    // Đánh dấu đã đọc ngay lập tức trong per-user local storage và trong realtime store / DB (giảm badge ngay lập tức)
    addReadIds([notification.id]);
    useRealtimeStore.getState().markNotificationRead(notification.id);

    setShowPopover(false);
    setShowCenterModal(false);
    sessionStorage.setItem('has_shown_center_notif_modal', 'true');

    if (notification.type === 'app_update' || notification.link === '__RESTART_UPDATE__') {
      useUIStore.getState().setIsUpdatingApp(true);
      const isCapacitorNative = !!(window as any).Capacitor?.isNativePlatform?.();
      if ((window as any).electronAPI?.installUpdate) {
        (window as any).electronAPI.installUpdate();
      } else if (isCapacitorNative) {
        const downloadUrl = `https://github.com/neitpm/Titsmart_task/releases/download/v${availableUpdateVersion}/TITSMART-v${availableUpdateVersion}.apk`;
        openExternalUrl(downloadUrl).catch(() => { window.location.href = downloadUrl; });
      } else {
        (async () => {
          try {
            if ('caches' in window) {
              const cacheKeys = await caches.keys();
              await Promise.all(cacheKeys.map(k => caches.delete(k)));
            }
            if ('serviceWorker' in navigator) {
              const registrations = await navigator.serviceWorker.getRegistrations();
              await Promise.all(registrations.map(r => r.unregister()));
            }
          } catch (_) {}
          try {
            const url = new URL(window.location.href);
            url.searchParams.set('_v', Date.now().toString());
            window.location.replace(url.toString());
          } catch (_) {
            window.location.reload();
          }
        })();
      }
      return;
    }

    const role = String(user?.role || '').toLowerCase();
    const isDirectorUser = isDirector(user);
    const isAdmin = isDirectorUser || role === 'pm' || role === 'quản lý dự án' || role === 'manager' || role === 'quản lý' || role === 'giám sát';

    const title = (notification.title || '');
    const message = (notification.message || '');
    const titleLower = title.toLowerCase();
    const msgLower = message.toLowerCase();
    let link = notification.link || '';

    // Trích xuất mã dự án nếu có dạng [PROJECT_CODE] hoặc "dự án X"
    // Ưu tiên mã dự án được lưu trực tiếp trên notification; nhiều thông báo
    // cũ không nhúng mã dự án vào message nên chỉ đọc message sẽ làm mất ngữ
    // cảnh và rơi về trang Tổng quan.
    let pCode = String((notification as any).projectCode || (notification as any).project_code || '').trim();
    if (!pCode) {
      const notificationProjectId = String((notification as any).projectId || (notification as any).project_id || '').trim();
      if (notificationProjectId) pCode = notificationProjectId;
    }
    const pCodeMatch = message.match(/\[([A-Za-z0-9_-]+)\]/);
    if (!pCode && pCodeMatch) {
      pCode = pCodeMatch[1];
    } else if (!pCode) {
      const pProjectMatch = message.match(/thuộc dự án\s+([A-Za-z0-9_-]+)/i) || message.match(/dự án\s+([A-Za-z0-9_-]+)/i);
      if (pProjectMatch) {
        pCode = pProjectMatch[1].replace(/[.,:;]$/, '').trim();
      }
    }

    // Nếu tiêu đề dạng "Yêu cầu cấp quỹ mới: Tên dự án" hoặc "Yêu cầu cấp quỹ đã được duyệt: Tên dự án"
    if (!pCode && title.includes('cấp quỹ')) {
      const colonParts = title.split(':');
      if (colonParts.length > 1) {
        const potentialProj = colonParts.slice(1).join(':').trim();
        if (potentialProj) {
          const store = useRealtimeStore.getState();
          const found = (store.projects || []).find(p => 
            p.name?.toLowerCase().includes(potentialProj.toLowerCase()) || 
            potentialProj.toLowerCase().includes(p.name?.toLowerCase() || '') ||
            p.code?.toLowerCase() === potentialProj.toLowerCase()
          );
          if (found) {
            pCode = found.code || found.id;
          }
        }
      }
    }

    // Trích xuất tên hạng mục/hồ sơ sau dấu hai chấm nếu có
    let itemName = '';
    if (title.includes(':')) {
      itemName = title.split(':').slice(1).join(':').trim();
    } else if (message.includes(':')) {
      itemName = message.split(':').slice(1).join(':').trim();
    }

    // Trích xuất tên công việc trong ngoặc kép nếu có
    const quoteMatch = message.match(/"([^"]+)"/);
    const taskName = quoteMatch ? quoteMatch[1] : (itemName || '');

    // Tìm kiếm task trong realtime store để có đầy đủ projectCode và taskId
    const store = useRealtimeStore.getState();
    const allTasks = store.tasks || [];
    const allProjects = store.projects || [];
    const targetTask = taskName 
      ? allTasks.find(t => t.name?.trim().toLowerCase() === taskName.trim().toLowerCase()) 
      : (link.includes('taskId=') ? allTasks.find(t => link.includes(encodeURIComponent(t.id)) || link.includes(t.id)) : null);

    const isDirectTask = Boolean(
      targetTask && (
        targetTask.sectionName === 'Giao việc trực tiếp' ||
        targetTask.projectCode === 'COMPANY' ||
        targetTask.code?.startsWith('TASK-DIRECT')
      )
    ) || link.includes('/projects/COMPANY/') || msgLower.includes('[company]') || pCode === 'COMPANY';

    let finalProjectCode = pCode || targetTask?.projectCode || '';
    if (finalProjectCode) {
      const matchedProj = allProjects.find(p => p.code?.toLowerCase() === finalProjectCode.toLowerCase() || p.name?.toLowerCase() === finalProjectCode.toLowerCase() || p.id === finalProjectCode);
      if (matchedProj) {
        finalProjectCode = matchedProj.code;
      }
    }

    // Task-related notifications check
    const isTaskNotification = 
      notification.type?.startsWith('task_') ||
      titleLower.includes('công việc') ||
      titleLower.includes('giao việc') ||
      titleLower.includes('nhận việc') ||
      titleLower.includes('nghiệm thu') ||
      titleLower.includes('thắc mắc') ||
      titleLower.includes('trao đổi') ||
      titleLower.includes('nhắc hạn công việc') ||
      titleLower.includes('quá hạn hoàn thành') ||
      titleLower.includes('báo cáo hoàn thành');

    if (isTaskNotification) {
      if (!isAdmin) {
        // Regular employees always navigate to My Tasks with category and taskId/highlight
        const params = new URLSearchParams();
        if (targetTask?.id) params.set('taskId', targetTask.id);
        if (taskName || targetTask?.name) params.set('highlight', taskName || targetTask?.name || '');
        params.set('category', isDirectTask ? 'direct' : 'project');
        navigate(`/my-tasks?${params.toString()}`);
        return;
      } else {
        // Admin user
        if (isDirectTask) {
          const params = new URLSearchParams();
          if (targetTask?.id) params.set('taskId', targetTask.id);
          if (taskName || targetTask?.name) params.set('highlight', taskName || targetTask?.name || '');
          navigate(`/task-assignment?tab=direct&${params.toString()}`, { state: { tab: 'direct' } });
          return;
        }

        // Notification cũ có thể lưu link chỉ tới /projects/:code (trang
        // Tổng quan). Khi đã xác định được công việc, luôn dựng lại link tới
        // tab Tiến độ và highlight đúng dòng công việc.
        if (finalProjectCode && (targetTask?.id || taskName || itemName)) {
          const params = new URLSearchParams();
          if (targetTask?.id) params.set('taskId', targetTask.id);
          params.set('highlight', taskName || targetTask?.name || itemName);
          navigate(`/projects/${encodeURIComponent(finalProjectCode)}/tasks?${params.toString()}`);
          return;
        }
      }
    }

    // Xử lý thông báo Yêu cầu cấp quỹ (ưu tiên link lưu trực tiếp trên thông báo mang projectCode và fundId)
    const isFundNotification = 
      titleLower.includes('cấp quỹ') || 
      msgLower.includes('cấp quỹ') || 
      (notification.type && notification.type.startsWith('fund_request'));

    if (isFundNotification) {
      // 1. Ưu tiên điều hướng thẳng theo notification.link nếu đã chứa đường dẫn cost-plan
      if (link && (link.includes('cost-plan') || link.includes('fundId='))) {
        navigate(link);
        return;
      }

      // 2. Nếu thông báo cũ chưa có link trực tiếp, lấy projectCode từ notification hoặc trích xuất từ link
      let targetProjectCode = pCode || finalProjectCode;
      let targetFundId = '';
      if (link && link.includes('fundId=')) {
        const m = link.match(/fundId=([^&]+)/);
        if (m && m[1]) targetFundId = decodeURIComponent(m[1]);
      }
      if (!targetFundId && notification.id) {
        targetFundId = notification.id;
      }

      const notifFundId = targetFundId ? `&fundId=${encodeURIComponent(targetFundId)}` : '';

      if (targetProjectCode) {
        navigate(`/projects/${encodeURIComponent(targetProjectCode)}/cost-plan?tab=EXPENSE&openFundRequests=true${notifFundId}`);
      } else {
        navigate(`/cost-plan?tab=EXPENSE&openFundRequests=true${notifFundId}`);
      }
      return;
    }

    // Các thông báo phát sinh từ Vật tư / Mua hàng / Chi phí phải mở đúng
    // phân hệ của dự án, kể cả khi bản ghi cũ đang chứa link mặc định về
    // trang Tổng quan.
    const isCostPlanNotification =
      titleLower.includes('mua hàng') ||
      titleLower.includes('mua sắm') ||
      titleLower.includes('nhà thầu') ||
      titleLower.includes('vật tư') ||
      titleLower.includes('phiếu chi') ||
      msgLower.includes('mua hàng') ||
      msgLower.includes('mua sắm') ||
      msgLower.includes('nhà thầu') ||
      msgLower.includes('vật tư') ||
      msgLower.includes('phiếu chi');
    const isProjectTaskMaterialUpdate =
      finalProjectCode &&
      (titleLower.includes('mua hàng nhà thầu') || msgLower.includes('mua hàng nhà thầu') ||
        titleLower.includes('mua sắm hàng hóa') || msgLower.includes('mua sắm hàng hóa')) &&
      Boolean(itemName || taskName);
    if (isProjectTaskMaterialUpdate) {
      navigate(`/projects/${encodeURIComponent(finalProjectCode)}/tasks?highlight=${encodeURIComponent(itemName || taskName)}`);
      return;
    }
    if (isCostPlanNotification && finalProjectCode) {
      const tab = titleLower.includes('chi phí') || titleLower.includes('phiếu chi')
        ? 'EXPENSE'
        : 'TECH';
      navigate(`/projects/${encodeURIComponent(finalProjectCode)}/cost-plan?tab=${tab}`);
      return;
    }

    // Điều hướng theo link có sẵn nếu hợp lệ
    if (link) {
      if (link.includes('/projects/COMPANY/')) {
        if (isAdmin) {
          navigate('/task-assignment?tab=direct', { state: { tab: 'direct' } });
        } else {
          navigate('/my-tasks?category=direct');
        }
        return;
      }
      navigate(link);
      return;
    }

    if (titleLower.includes('hồ sơ') || msgLower.includes('hồ sơ') || (notification.type && notification.type.includes('document'))) {
      const params = new URLSearchParams();
      if (itemName) params.set('highlight', itemName);
      navigate(`/document-tracking${params.toString() ? `?${params.toString()}` : ''}`);
    } else if (titleLower.includes('nhật ký') || msgLower.includes('nhật ký') || (notification.type && notification.type.includes('field_log'))) {
      const params = new URLSearchParams();
      const projectCodeTarget = finalProjectCode || (pCode && pCode !== 'Hệ thống' ? pCode : '');
      if (projectCodeTarget) params.set('project', projectCodeTarget);
      if (taskName || itemName || targetTask?.name) {
        params.set('highlight', taskName || itemName || targetTask?.name || '');
      }
      if (targetTask?.id || notification.taskId || notification.itemId) {
        params.set('taskId', targetTask?.id || notification.taskId || notification.itemId || '');
      }
      if (projectCodeTarget) {
        navigate(`/projects/${encodeURIComponent(projectCodeTarget)}/field-logs?${params.toString()}`);
      } else {
        navigate(`/field-logs?${params.toString()}`);
      }
    } else if (
      titleLower.includes('báo cáo hoàn thành') ||
      titleLower.includes('báo cáo xong') ||
      (notification.type && notification.type.startsWith('task_completed'))
    ) {
      // Khi nhân viên báo cáo hoàn thành -> Admin / Quản lý nhấn vào thông báo đi đến tab Tiến độ công việc của dự án để nghiệm thu
      if (finalProjectCode) {
        const taskIdParam = targetTask?.id ? `taskId=${encodeURIComponent(targetTask.id)}&` : '';
        navigate(`/projects/${encodeURIComponent(finalProjectCode)}/tasks?${taskIdParam}highlight=${encodeURIComponent(taskName || '')}`);
      } else {
        const params = new URLSearchParams();
        params.set('tab', 'assigned');
        if (taskName) params.set('highlight', taskName);
        navigate(`/task-assignment?${params.toString()}`, { state: { tab: 'assigned' } });
      }
    } else if (
      titleLower.includes('nghiệm thu') ||
      (notification.type && notification.type.startsWith('task_approved'))
    ) {
      const role = String(user?.role || '').toLowerCase();
      const isManagerOrDirector = isDirector(user) || role === 'pm' || role === 'quản lý dự án' || role === 'manager' || role === 'phó giám đốc' || role === 'giám đốc';
      if (isManagerOrDirector && finalProjectCode) {
        const taskIdParam = targetTask?.id ? `taskId=${encodeURIComponent(targetTask.id)}&` : '';
        navigate(`/projects/${encodeURIComponent(finalProjectCode)}/tasks?${taskIdParam}highlight=${encodeURIComponent(taskName || '')}`);
      } else {
        const params = new URLSearchParams();
        if (taskName) params.set('highlight', taskName);
        navigate(`/my-tasks?${params.toString()}`);
      }
    } else if (
      titleLower.includes('thắc mắc') ||
      (notification.type && notification.type.startsWith('task_question'))
    ) {
      if (finalProjectCode) {
        const taskIdParam = targetTask?.id ? `taskId=${encodeURIComponent(targetTask.id)}&` : '';
        navigate(`/projects/${encodeURIComponent(finalProjectCode)}/tasks?${taskIdParam}highlight=${encodeURIComponent(taskName || '')}&discuss=true`);
      } else {
        const params = new URLSearchParams();
        params.set('tab', 'assigned');
        params.set('discuss', 'true');
        if (taskName) params.set('highlight', taskName);
        navigate(`/task-assignment?${params.toString()}`, { state: { tab: 'assigned' } });
      }
    } else if (
      titleLower.includes('phản hồi') ||
      (notification.type && notification.type.startsWith('task_reply'))
    ) {
      const params = new URLSearchParams();
      if (targetTask?.id) params.set('taskId', targetTask.id);
      if (taskName) params.set('highlight', taskName);
      params.set('discuss', 'true');
      navigate(`/my-tasks?${params.toString()}`);
    } else if (
      titleLower.includes('đã nhận việc') || 
      (notification.type && notification.type.startsWith('task_accepted'))
    ) {
      if (finalProjectCode) {
        const taskIdParam = targetTask?.id ? `taskId=${encodeURIComponent(targetTask.id)}&` : '';
        navigate(`/projects/${encodeURIComponent(finalProjectCode)}/tasks?${taskIdParam}highlight=${encodeURIComponent(taskName || '')}`);
      } else {
        const params = new URLSearchParams();
        params.set('tab', 'assigned');
        if (taskName) params.set('highlight', taskName);
        navigate(`/task-assignment?${params.toString()}`, { state: { tab: 'assigned' } });
      }
    } else if (
      titleLower.includes('giao việc') || 
      titleLower.includes('công việc') || 
      titleLower.includes('nhiệm vụ') || 
      msgLower.includes('nhiệm vụ') || 
      msgLower.includes('công việc') ||
      (notification.type && notification.type.startsWith('task_assigned'))
    ) {
      const role = String(user?.role || '').toLowerCase();
      const isManagerOrDirector = isDirector(user) || role === 'pm' || role === 'quản lý dự án' || role === 'manager' || role === 'phó giám đốc' || role === 'giám đốc';

      if (isManagerOrDirector) {
        if (finalProjectCode) {
          const taskIdParam = targetTask?.id ? `taskId=${encodeURIComponent(targetTask.id)}&` : '';
          navigate(`/projects/${encodeURIComponent(finalProjectCode)}/tasks?${taskIdParam}highlight=${encodeURIComponent(taskName || '')}`);
        } else {
          const params = new URLSearchParams();
          params.set('tab', 'assigned');
          if (taskName) params.set('highlight', taskName);
          navigate(`/task-assignment?${params.toString()}`, { state: { tab: 'assigned' } });
        }
      } else {
        const params = new URLSearchParams();
        if (taskName) params.set('highlight', taskName);
        navigate(`/my-tasks?${params.toString()}`);
      }
    } else if (
      titleLower.includes('chấm công') || 
      titleLower.includes('vào ca') || 
      titleLower.includes('ra ca') || 
      titleLower.includes('điểm danh') || 
      msgLower.includes('chấm công') || 
      msgLower.includes('vào ca') || 
      msgLower.includes('ra ca') || 
      msgLower.includes('check-in') || 
      msgLower.includes('check-out') || 
      (notification.type && notification.type.startsWith('attendance'))
    ) {
      navigate('/attendance?tab=attendance&view=all');
    } else if (titleLower.includes('nghỉ phép') || msgLower.includes('nghỉ phép')) {
      navigate('/attendance?tab=leaves');
    } else if (pCode && pCode !== 'Hệ thống' && pCode !== 'COMPANY') {
      navigate(`/projects/${encodeURIComponent(pCode)}`);
    } else {
      navigate('/projects');
    }
  };

  const displayNotifications = useMemo(() => {
    const uniqueList: typeof notifications = [];

    // Inject app update notification if available
    if (availableUpdateVersion && !dismissedNotifIds.has(`app-update-${availableUpdateVersion}`)) {
      uniqueList.push({
        id: `app-update-${availableUpdateVersion}`,
        title: `Bản cập nhật mới v${availableUpdateVersion}`,
        message: `Đã có phiên bản mới v${availableUpdateVersion}. Nhấn vào đây để khởi động lại và cập nhật ngay.`,
        timestamp: new Date().toISOString(),
        read: false,
        icon: 'system_update',
        type: 'app_update',
        link: '__RESTART_UPDATE__'
      } as any);
    }

    notifications.forEach(n => {
      // Filter out notifications not intended for this user
      if (!isNotificationForUser(n, user, engineers, tasks)) return;
      // Filter out notifications dismissed by this specific user account
      if (dismissedNotifIds.has(n.id)) return;

      // Không gộp các thông báo giống nhau: mỗi bản ghi là một hành động
      // riêng (thêm, sửa, tạo, giao việc, cập nhật trạng thái...) và phải
      // được giữ lại để người dùng truy vết đầy đủ lịch sử thao tác.
      uniqueList.push(n.type === 'app_update' ? n : { ...n, read: readNotifIds.has(n.id) });
    });
    return uniqueList.sort((a, b) => {
      const aTime = new Date(a.timestamp || '').getTime();
      const bTime = new Date(b.timestamp || '').getTime();
      return (Number.isNaN(bTime) ? 0 : bTime) - (Number.isNaN(aTime) ? 0 : aTime);
    });
  }, [notifications, user, engineers, tasks, dismissedNotifIds, availableUpdateVersion, readNotifIds]);

  // Priority notifications for popup: Chỉ đưa các CẢNH BÁO (quá hạn, cấp bách) lên popup nổi giữa màn hình theo yêu cầu người dùng
  const centerModalNotifications = useMemo(() => {
    const unread = displayNotifications.filter(n => !n.read);
    const alertUnread = unread.filter(n => isAlertNotification(n));
    // Chỉ hiển thị các cảnh báo chưa đọc (tối đa 10 cảnh báo)
    return alertUnread.slice(0, 10);
  }, [displayNotifications]);



  const userClosedCenterModalRef = useRef(false);
  const [hasInitialScanDone, setHasInitialScanDone] = useState(false);

  useEffect(() => {
    try {
      const hasShown = sessionStorage.getItem('has_shown_center_notif_modal');
      if (!autoShowNotificationPopup || hasShown || userClosedCenterModalRef.current) {
        return;
      }
      if (!hasInitialScanDone) {
        if (centerModalNotifications.length > 0) {
          setShowCenterModal(true);
        }
        return;
      }
      if (centerModalNotifications.length > 0) {
        setShowCenterModal(true);
      } else {
        setShowCenterModal(false);
      }
    } catch {}
  }, [centerModalNotifications, autoShowNotificationPopup, hasInitialScanDone]);

  const closeCenterModal = (e?: React.MouseEvent) => {
    if (e) {
      e.stopPropagation();
      e.preventDefault();
    }
    userClosedCenterModalRef.current = true;
    setShowCenterModal(false);
    try {
      sessionStorage.setItem('has_shown_center_notif_modal', 'true');
    } catch {}
  };

  const unreadNotifications = useMemo(() => displayNotifications.filter(item => !item.read), [displayNotifications]);
  const unreadCount = unreadNotifications.length;

  // Phân chia theo Danh mục: Thông báo (trực tiếp/nghiệp vụ) vs Cảnh báo (quá hạn/nhắc hạn)
  const categoryNotifications = useMemo(() => {
    return displayNotifications.filter(n => {
      const isAlert = isAlertNotification(n);
      return categoryTab === 'alerts' ? isAlert : !isAlert;
    });
  }, [displayNotifications, categoryTab]);

  const unreadDirectCount = useMemo(() => {
    return displayNotifications.filter(n => !n.read && !isAlertNotification(n)).length;
  }, [displayNotifications]);

  const unreadAlertCount = useMemo(() => {
    return displayNotifications.filter(n => !n.read && isAlertNotification(n)).length;
  }, [displayNotifications]);

  const activeCategoryUnreadList = useMemo(() => {
    return categoryNotifications.filter(n => !n.read);
  }, [categoryNotifications]);

  const activeNotifications = activeTab === 'unread' ? activeCategoryUnreadList : categoryNotifications;

  const floatingPopoverStyle = useMemo<React.CSSProperties>(() => {
    if (!position) {
      return {
        position: 'fixed',
        top: 'calc(env(safe-area-inset-top, 0px) + 48px)',
        right: '12px',
        zIndex: 9995,
      };
    }
    const isRight = typeof window !== 'undefined' ? position.x > window.innerWidth / 2 : true;
    const isBottom = typeof window !== 'undefined' ? position.y > window.innerHeight / 2 : false;

    const style: React.CSSProperties = {
      position: 'fixed',
      zIndex: 9995,
    };

    if (isBottom) {
      style.bottom = `${Math.max(10, (typeof window !== 'undefined' ? window.innerHeight : 800) - position.y + 8)}px`;
      style.top = 'auto';
    } else {
      style.top = `${Math.max(10, position.y + 42)}px`;
      style.bottom = 'auto';
    }

    if (isRight) {
      style.right = `${Math.max(10, (typeof window !== 'undefined' ? window.innerWidth : 400) - position.x - 36)}px`;
      style.left = 'auto';
    } else {
      style.left = `${Math.max(10, position.x)}px`;
      style.right = 'auto';
    }

    return style;
  }, [position]);

  // ─── ĐỊNH KỲ QUÉT CẢNH BÁO HẠN CÔNG VIỆC THEO MỐC NGÀY - GIỜ - PHÚT ───
  useEffect(() => {
    const scanDeadlines = () => {
      try {
        const store = useRealtimeStore.getState();
        const tasks = store.tasks || [];
        const currentNotifs = store.notifications || [];
        if (tasks.length === 0) return;

        const newDueNotifs = generateTaskDueNotifications(tasks, currentNotifs);
        if (newDueNotifs.length > 0) {
          useRealtimeStore.setState({
            notifications: [...newDueNotifs, ...currentNotifs]
          });
        }
      } catch (err) {
        console.warn('Deadline scan error:', err);
      } finally {
        setHasInitialScanDone(true);
      }
    };

    const timer = setTimeout(scanDeadlines, 2000);
    const interval = setInterval(scanDeadlines, 60000);
    window.addEventListener('titsmart_alert_config_changed', scanDeadlines);

    return () => {
      clearTimeout(timer);
      clearInterval(interval);
      window.removeEventListener('titsmart_alert_config_changed', scanDeadlines);
    };
  }, []);

  // ─── TỰ ĐỘNG BẮN THÔNG BÁO RA HỆ ĐIỀU HÀNH (DESKTOP BANNER + MOBILE LOCKSCREEN) ───
  const isInitialNotifLoadRef = useRef(true);
  const knownNotificationIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    requestSystemNotificationPermission();
  }, []);

  useEffect(() => {
    if (displayNotifications.length === 0) return;

    if (isInitialNotifLoadRef.current) {
      isInitialNotifLoadRef.current = false;
      displayNotifications.forEach(n => knownNotificationIdsRef.current.add(n.id));
      return;
    }

    // Lọc các thông báo mới chưa đọc vừa được gửi tới
    const newlyArrived = displayNotifications.filter(n => !n.read && !knownNotificationIdsRef.current.has(n.id));

    if (newlyArrived.length > 0) {
      const topNotif = newlyArrived[0];
      const osStorageKey = `titsmart_os_notified_${user?.id || 'guest'}`;
      let osNotifiedIds: string[] = [];
      try {
        osNotifiedIds = JSON.parse(localStorage.getItem(osStorageKey) || '[]');
      } catch {
        osNotifiedIds = [];
      }

      const isAppFocused =
        typeof document !== 'undefined' &&
        document.visibilityState === 'visible' &&
        typeof document.hasFocus === 'function' &&
        document.hasFocus();

      // Quy tắc 1 nguồn: chỉ bắn banner hệ điều hành khi app đang ẩn/không focus và ID chưa từng bắn
      if (!isAppFocused && !osNotifiedIds.includes(topNotif.id)) {
        const cleanTitle = (topNotif.title || 'Thông báo TITSMART')
          .replace(/[\u{1F300}-\u{1F9FF}]|[\u{2600}-\u{26FF}]/gu, '')
          .trim();

        sendSystemNotification({
          id: topNotif.id,
          title: cleanTitle || 'Thông báo mới',
          body: topNotif.message || 'Bạn có thông báo mới từ hệ thống TITSMART.',
          url: topNotif.link
        });

        try {
          const nextIds = [topNotif.id, ...osNotifiedIds].slice(0, 200);
          localStorage.setItem(osStorageKey, JSON.stringify(nextIds));
        } catch {
          // ignore storage quota errors
        }
      }

      newlyArrived.forEach(n => knownNotificationIdsRef.current.add(n.id));
    }
  }, [displayNotifications]);

  useEffect(() => {
    // Initial fetch of notifications and engineers
    const store = useRealtimeStore.getState();
    store.fetchNotifications();
    store.fetchEngineers();
  }, [user?.id, user?.username]);

  useEffect(() => {
    const handleResize = () => {
      // Khi người dùng thay đổi kích thước / phóng to / thu nhỏ cửa sổ ứng dụng, tự động đưa chuông về vị trí mặc định
      setPosition(null);
    };

    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(event.target as Node)) {
        setShowPopover(false);
      }
    };

    if (showPopover) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [showPopover]);

  const resolveHumanProjectName = (codeOrName: string): string => {
    const token = String(codeOrName || '').trim();
    if (!token) return '';
    if (token.toUpperCase() === 'COMPANY' || token.toUpperCase() === 'OFFICE') return 'Công ty';
    const allProjects = projects || useRealtimeStore.getState().projects || [];
    const matchedProj = allProjects.find(
      (p) =>
        String(p.code || '').trim().toLowerCase() === token.toLowerCase() ||
        String(p.id || '').trim().toLowerCase() === token.toLowerCase()
    );
    if (matchedProj?.name) return matchedProj.name;
    // Nếu chỉ là chuỗi mã in hoa nối gạch (VD: TRAM-BIEN-AP-110KV-...) thì không hiển thị mã thô
    if (/^[A-Z0-9_-]{3,}$/.test(token) && token.includes('-')) return '';
    return token;
  };

  const formatNotificationTitle = (rawTitle: string): string => {
    const cleaned = String(rawTitle || '')
      .replace(/[\u{1F300}-\u{1F9FF}]|[\u{2600}-\u{26FF}]/gu, '')
      .trim();
    const colonMatch = cleaned.match(/^(.+?):\s*([A-Z0-9][A-Z0-9_-]{2,})$/);
    if (colonMatch) {
      const prefix = colonMatch[1].trim();
      const maybeCode = colonMatch[2].trim();
      const projName = resolveHumanProjectName(maybeCode);
      return projName ? `${prefix}: ${projName}` : prefix;
    }
    return cleaned;
  };

  const formatNotificationMessage = (rawMsg: string): string => {
    let msg = String(rawMsg || '').trim();
    if (!msg) return '';

    // 1. Dạng đầu dòng "[PROJECT_CODE] ..." -> thay bằng "Tên dự án — ..." hoặc bỏ hẳn mã
    const leadMatch = msg.match(/^\[([^\]]+)\]\s*/);
    if (leadMatch) {
      const codeToken = leadMatch[1].trim();
      const restMsg = msg.slice(leadMatch[0].length).trim();
      const humanName = resolveHumanProjectName(codeToken);
      msg = humanName && codeToken.toUpperCase() !== 'COMPANY' ? `${humanName} — ${restMsg}` : restMsg;
    }

    // 2. Dạng gắn mã trong ngoặc vuông giữa câu: "công việc \"...\" [CODE]" -> thay bằng "(Tên dự án)" hoặc bỏ
    msg = msg.replace(/\s*\[([A-Za-z0-9_-]{2,}(?:\s+[A-Za-z0-9_-]+)*)\]/g, (full, inner) => {
      const token = String(inner || '').trim();
      if (/^(LƯƠNG THÁNG|VĂN PHÒNG|TỔNG QUAN)$/i.test(token)) return full;
      const humanName = resolveHumanProjectName(token);
      if (humanName && humanName.toLowerCase() !== token.toLowerCase()) {
        return ` (${humanName})`;
      }
      return '';
    });

    return msg.replace(/\s{2,}/g, ' ').trim();
  };

  const parseSystemAlertMessage = (rawMsg: string, notif?: { link?: string; type?: string }) => {
    const msg = String(rawMsg || '').trim();
    const projMatch = msg.match(/^\[([^\]]+)\]\s*/);
    let projectCode = projMatch ? projMatch[1].trim() : '';
    let rest = projMatch ? msg.slice(projMatch[0].length) : msg;

    // Hỗ trợ định dạng mới: "Tên dự án — Công việc ..."
    let inlineProjectName = '';
    const dashProjMatch = rest.match(/^(.+?)\s+—\s+((?:Công việc|Hồ sơ|Đơn hàng|Phiếu)\s+".*)$/i);
    if (!projMatch && dashProjMatch) {
      inlineProjectName = dashProjMatch[1].trim();
      rest = dashProjMatch[2].trim();
    }

    if (!projectCode && notif?.link) {
      const linkMatch =
        String(notif.link).match(/\/projects\/([^/?#]+)/i) ||
        String(notif.link).match(/[?&]project=([^&#]+)/i);
      if (linkMatch?.[1]) {
        try {
          projectCode = decodeURIComponent(linkMatch[1]);
        } catch {
          projectCode = linkMatch[1];
        }
      }
    }

    const projectName =
      inlineProjectName ||
      resolveHumanProjectName(projectCode) ||
      (projectCode ? 'Dự án' : '');

    const taskMatch = rest.match(/(?:Công việc|Hồ sơ|Đơn hàng|Phiếu)\s+"([^"]+)"/i);
    const taskName = taskMatch ? taskMatch[1].trim() : '';

    const overdueMatch = rest.match(/đã quá hạn\s+(\d+\s*(?:ngày|giờ|phút))/i);
    const upcomingMatch = rest.match(/Còn\s+(\d+\s*(?:ngày|giờ|phút))/i);
    const timeBadge = overdueMatch
      ? `Quá ${overdueMatch[1]}`
      : upcomingMatch
        ? `Còn ${upcomingMatch[1]}`
        : '';

    const dateMatch = rest.match(/Hạn:\s*(\d{4})-(\d{2})-(\d{2})/i);
    const dueDate = dateMatch ? `${dateMatch[3]}/${dateMatch[2]}/${dateMatch[1]}` : '';

    return { projectName, taskName, timeBadge, dueDate, fallback: formatNotificationMessage(rest) };
  };

  const renderCenterModal = () => {
    const isCenterModalOpen = showCenterModal && (!hasInitialScanDone || centerModalNotifications.length > 0);
    if (!isCenterModalOpen) return null;

    const overdueAlerts = centerModalNotifications.filter((n) =>
      String(n.title || '').toLowerCase().includes('quá hạn')
    );
    const upcomingAlerts = centerModalNotifications.filter(
      (n) => !String(n.title || '').toLowerCase().includes('quá hạn')
    );
    const visibleAlerts =
      alertTab === 'OVERDUE'
        ? overdueAlerts
        : alertTab === 'UPCOMING'
          ? upcomingAlerts
          : centerModalNotifications;

    return (
      <Modal
        isOpen={isCenterModalOpen}
        onClose={closeCenterModal}
        title={`Cảnh báo hệ thống (${centerModalNotifications.length})`}
        icon="warning"
        size="md"
        mobileSheet
        noPadding
        zIndexClass="z-[10200]"
        footer={
          <div className="w-full flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                closeCenterModal();
                navigate('/my-tasks');
              }}
              className="text-xs font-semibold text-primary hover:underline cursor-pointer inline-flex items-center gap-1"
            >
              <span>Mở Việc của tôi</span>
              <span aria-hidden="true">→</span>
            </button>
            <button
              type="button"
              onClick={closeCenterModal}
              className="bg-primary hover:opacity-95 text-white font-semibold text-xs h-9 px-4 rounded-lg transition-opacity cursor-pointer"
            >
              Đã hiểu
            </button>
          </div>
        }
      >
        <div className="flex flex-col bg-white">
          {/* Dải tab lọc nhanh 1 dòng */}
          {hasInitialScanDone && (
            <div className="px-4 border-b border-slate-200 bg-white flex items-center gap-5 text-xs overflow-x-auto no-scrollbar">
              <button
                type="button"
                onClick={() => setAlertTab('ALL')}
                className={`py-2.5 border-b-2 whitespace-nowrap cursor-pointer transition-colors ${
                  alertTab === 'ALL'
                    ? 'border-primary text-primary font-semibold'
                    : 'border-transparent text-slate-600 hover:text-slate-900 font-medium'
                }`}
              >
                Tất cả ({centerModalNotifications.length})
              </button>
              <button
                type="button"
                onClick={() => setAlertTab('OVERDUE')}
                className={`py-2.5 border-b-2 whitespace-nowrap cursor-pointer transition-colors ${
                  alertTab === 'OVERDUE'
                    ? 'border-primary text-primary font-semibold'
                    : `border-transparent ${overdueAlerts.length > 0 ? 'text-rose-600 font-semibold' : 'text-slate-500 font-medium'} hover:text-rose-700`
                }`}
              >
                Quá hạn ({overdueAlerts.length})
              </button>
              <button
                type="button"
                onClick={() => setAlertTab('UPCOMING')}
                className={`py-2.5 border-b-2 whitespace-nowrap cursor-pointer transition-colors ${
                  alertTab === 'UPCOMING'
                    ? 'border-primary text-primary font-semibold'
                    : 'border-transparent text-slate-600 hover:text-slate-900 font-medium'
                }`}
              >
                Sắp đến hạn ({upcomingAlerts.length})
              </button>
            </div>
          )}

          {/* Danh sách phẳng duy nhất */}
          <div className="divide-y divide-slate-100 bg-white max-h-[60vh] overflow-y-auto custom-scrollbar">
            {!hasInitialScanDone ? (
              <div className="py-10 flex items-center justify-center gap-2.5 text-xs text-slate-500">
                <span
                  style={{ borderRadius: '9999px' }}
                  className="w-5 h-5 border-2 border-primary border-t-transparent rounded-full animate-spin shrink-0"
                />
                <span className="font-semibold">Đang tải dữ liệu cảnh báo...</span>
              </div>
            ) : visibleAlerts.length === 0 ? (
              <div className="py-10 px-4 text-center text-xs text-slate-500">
                Không có cảnh báo nào trong mục này.
              </div>
            ) : (
              visibleAlerts.map((n) => {
                const isOverdue = String(n.title || '').toLowerCase().includes('quá hạn');
                const parsed = parseSystemAlertMessage(n.message, n);
                return (
                  <div
                    key={n.id}
                    onClick={() => handleNotificationClick(n)}
                    className="px-4 py-3 hover:bg-slate-50/80 cursor-pointer transition-colors"
                  >
                    {parsed.taskName ? (
                      <div className="space-y-1">
                        {/* Dòng 1: Dot + Nhãn trạng thái + Tên công việc · timeBadge */}
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0 flex-1">
                            <span
                              className={`inline-flex items-center gap-1.5 text-[11px] font-semibold shrink-0 ${
                                isOverdue ? 'text-rose-700' : 'text-amber-700'
                              }`}
                            >
                              <span
                                className={`w-1.5 h-1.5 rounded-full ${
                                  isOverdue ? 'bg-rose-600' : 'bg-amber-500'
                                }`}
                              />
                              {isOverdue ? 'Quá hạn' : 'Sắp hạn'}
                            </span>
                            <span className="text-slate-300">·</span>
                            <span className="text-xs font-semibold text-slate-900 truncate">
                              {parsed.taskName}
                            </span>
                          </div>
                          {parsed.timeBadge && (
                            <span
                              className={`text-[11px] font-semibold tabular-nums shrink-0 ${
                                isOverdue ? 'text-rose-600' : 'text-amber-700'
                              }`}
                            >
                              {parsed.timeBadge}
                            </span>
                          )}
                        </div>

                        {/* Dòng 2: Mã dự án · Ngày hạn */}
                        <div className="flex items-center justify-between gap-2 text-[11px] text-slate-600">
                          <span className="truncate">{parsed.projectName || n.title}</span>
                          {parsed.dueDate && (
                            <span className="font-sans tabular-nums shrink-0">Hạn: {parsed.dueDate}</span>
                          )}
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-0.5">
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`inline-flex items-center gap-1.5 text-[11px] font-semibold ${
                              isOverdue ? 'text-rose-700' : 'text-amber-700'
                            }`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${
                                isOverdue ? 'bg-rose-600' : 'bg-amber-500'
                              }`}
                            />
                            {n.title}
                          </span>
                        </div>
                        <p className="text-xs text-slate-700 line-clamp-2">{parsed.fallback}</p>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      </Modal>
    );
  };

  if (!showNotificationBell) {
    return renderCenterModal();
  }

  const renderPopoverContent = () => (
    <>
      <div className="border-b border-slate-200 bg-white">
        {/* Header: Tiêu đề + Nút Đã đọc / Dọn dẹp */}
        <div className="flex items-center justify-between px-3.5 pt-2.5 pb-1">
          <span className="font-bold text-xs text-slate-800 uppercase tracking-tight">Trung tâm thông báo</span>
          {activeTab === 'unread' ? (
            unreadCount > 0 && (
              <button
                type="button"
                onClick={handleMarkAllAsRead}
                className="text-[11px] text-primary font-bold hover:underline cursor-pointer flex items-center gap-0.5 transition-colors whitespace-nowrap"
                title="Đánh dấu tất cả là đã đọc"
              >
                <span className="material-symbols-outlined text-[14px]">done_all</span>
                <span>Đã đọc</span>
              </button>
            )
          ) : (
            displayNotifications.some(n => n.read) && (
              <button
                type="button"
                onClick={handleClearRead}
                className="text-[11px] text-rose-600 font-bold hover:underline cursor-pointer flex items-center gap-0.5 transition-colors whitespace-nowrap"
                title="Dọn dẹp các thông báo đã đọc"
              >
                <span className="material-symbols-outlined text-[14px]">delete_sweep</span>
                <span>Dọn dẹp</span>
              </button>
            )
          )}
        </div>

        {/* Hàng Tab chuẩn doanh nghiệp: border dưới, phẳng */}
        <div className="flex items-center px-3 gap-4 border-b border-slate-200 text-xs font-bold">
          <button
            type="button"
            onClick={() => setCategoryTab('notifications')}
            className={`py-2 border-b-2 flex items-center gap-1.5 transition-colors cursor-pointer ${
              categoryTab === 'notifications'
                ? 'border-primary text-primary'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <span>Thông báo</span>
            {unreadDirectCount > 0 && (
              <span className="px-1.5 py-0.2 bg-slate-100 text-slate-700 border border-slate-300 rounded-full text-[11px] font-bold">
                {unreadDirectCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setCategoryTab('alerts')}
            className={`py-2 border-b-2 flex items-center gap-1.5 transition-colors cursor-pointer ${
              categoryTab === 'alerts'
                ? 'border-amber-600 text-amber-700'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <span>Cảnh báo</span>
            {unreadAlertCount > 0 && (
              <span className="px-1.5 py-0.2 bg-amber-100 text-amber-800 border border-amber-300 rounded-full text-[11px] font-bold">
                {unreadAlertCount}
              </span>
            )}
          </button>
        </div>

        {/* Bộ lọc trạng thái: Chưa đọc | Tất cả */}
        <div className="flex items-center justify-between px-3.5 py-1.5 bg-slate-50 text-[11px] text-slate-500 font-medium">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('unread')}
              className={`cursor-pointer transition-colors ${activeTab === 'unread' ? 'text-primary font-bold' : 'hover:text-slate-800'}`}
            >
              Chưa đọc ({activeCategoryUnreadList.length})
            </button>
            <span>•</span>
            <button
              type="button"
              onClick={() => setActiveTab('all')}
              className={`cursor-pointer transition-colors ${activeTab === 'all' ? 'text-primary font-bold' : 'hover:text-slate-800'}`}
            >
              Tất cả ({categoryNotifications.length})
            </button>
          </div>
        </div>
      </div>

      <div className="max-h-[60vh] overflow-y-auto custom-scrollbar divide-y divide-slate-100">
        {activeNotifications.length === 0 ? (
          <div className="p-8 text-center flex flex-col items-center justify-center gap-2">
            <span className="material-symbols-outlined text-slate-300 text-3xl">
              {activeTab === 'unread' ? 'task_alt' : (categoryTab === 'alerts' ? 'verified' : 'notifications_off')}
            </span>
            <span className="text-slate-500 text-xs font-medium">
              {activeTab === 'unread'
                ? (categoryTab === 'alerts' ? 'Không có cảnh báo mới nào' : 'Tất cả thông báo đã được đọc')
                : (categoryTab === 'alerts' ? 'Không có cảnh báo quá hạn nào' : 'Không có thông báo nào')
              }
            </span>
          </div>
        ) : (
          activeNotifications.map(notification => {
            let dateStr = notification.timestamp;
            try {
              const d = new Date(notification.timestamp || '');
              if (!isNaN(d.getTime())) {
                dateStr = `${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')} ${d.getDate()}/${d.getMonth() + 1}`;
              }
            } catch (e) {}

            const isOverdue = notification.title.includes('quá hạn');
            const iconName = isOverdue ? 'warning' : (notification.icon || 'notifications');
            const iconColorClass = isOverdue ? 'text-amber-700' : (!notification.read ? 'text-primary' : 'text-slate-500');

            return (
              <div
                key={notification.id}
                onClick={() => handleNotificationClick(notification)}
                className={`group relative p-3 text-xs hover:bg-blue-50/50 cursor-pointer flex gap-2.5 transition-colors ${!notification.read ? 'bg-blue-50/35 font-medium' : 'opacity-80'}`}
              >
                <span className={`material-symbols-outlined text-lg flex-shrink-0 mt-0.5 ${iconColorClass}`}>
                  {iconName}
                </span>
                <div className="flex-1 min-w-0 pr-2">
                  <div className="flex justify-between items-start gap-2 mb-1">
                    <span className={`font-bold truncate ${!notification.read ? 'text-slate-900' : 'text-slate-700'}`}>
                      {formatNotificationTitle(notification.title)}
                    </span>
                    <span className="text-[11px] text-slate-500 font-sans tabular-nums flex-shrink-0">{dateStr}</span>
                  </div>
                  <p className={`leading-tight text-xs ${!notification.read ? 'text-slate-700' : 'text-slate-500'}`}>{formatNotificationMessage(notification.message)}</p>
                </div>
                <div className="flex flex-col items-center justify-between flex-shrink-0">
                  {!notification.read ? (
                    <div className="w-2 h-2 bg-blue-500 rounded-full mt-1"></div>
                  ) : <div className="w-2 h-2"></div>}
                  <button
                    type="button"
                    onClick={(e) => handleDismissNotification(e, notification.id)}
                    className="opacity-100 md:opacity-0 md:group-hover:opacity-100 p-1 text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded transition-all cursor-pointer"
                    title="Xóa thông báo này"
                  >
                    <span className="material-symbols-outlined text-[15px] block">close</span>
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </>
  );

  if (isSidebar) {
    return (
      <>
        {showPopover && (
          <div
            className="fixed inset-0 z-[9988] bg-transparent"
            onClick={(e) => {
              e.stopPropagation();
              setShowPopover(false);
            }}
          />
        )}
        <div ref={popoverRef} className="relative w-full">
        <button
          onClick={handleBellClick}
          title="Thông báo hệ thống"
          className={`flex items-center rounded-none transition-all overflow-hidden whitespace-normal h-10 hover:bg-slate-100 relative ${
            isExpanded ? 'w-full px-2.5 py-2 gap-2.5 h-auto' : 'w-10 justify-center gap-0'
          } ${showPopover ? 'bg-blue-50 text-primary' : 'text-slate-700'}`}
        >
          <div className="w-8 h-8 rounded-full flex-shrink-0 flex items-center justify-center text-slate-600 bg-slate-100 shadow-xs border border-slate-200 relative">
            <span className="material-symbols-outlined text-[20px]">notifications</span>
            {unreadCount > 0 && (
              <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 bg-red-500 text-white rounded-full text-[11px] font-black flex items-center justify-center border-2 border-white">
                {unreadCount > 99 ? '99+' : unreadCount}
              </span>
            )}
          </div>
          <div className={`text-left leading-tight transition-all duration-300 overflow-hidden ${isExpanded ? 'flex-1 opacity-100 delay-0 min-w-0' : 'flex-none w-0 opacity-0 delay-200'}`}>
            <span className="block font-bold text-xs text-slate-800 truncate">
              Thông báo
            </span>
            <span className="block text-[11px] text-slate-500 truncate">
              {unreadCount > 0 ? `${unreadCount} tin mới` : 'Không có tin mới'}
            </span>
          </div>
          {unreadCount > 0 && isExpanded && (
            <span className="flex-shrink-0 px-1.5 py-0.5 bg-red-100 text-red-700 text-[11px] font-black rounded-full">
              {unreadCount}
            </span>
          )}
        </button>

        {showPopover && (
          <div className="fixed left-[12px] sm:left-[60px] md:left-[175px] bottom-4 sm:bottom-6 bg-white rounded-none shadow-[0_12px_40px_rgba(0,0,0,0.18)] border border-slate-200 overflow-hidden z-[9999] w-[calc(100vw-24px)] sm:w-[350px] max-w-[350px] animate-in fade-in slide-in-from-left-2 duration-150 flex flex-col">
            {renderPopoverContent()}
          </div>
        )}

        </div>
        {renderCenterModal()}
      </>
    );
  }

  return (
    <>
      {showPopover && (
        <div
          className="fixed inset-0 z-[9988] bg-transparent"
          onClick={(e) => {
            e.stopPropagation();
            setShowPopover(false);
          }}
        />
      )}

      <div
        ref={buttonRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        style={
          position
            ? { position: 'fixed', left: `${position.x}px`, top: `${position.y}px`, right: 'auto', bottom: 'auto' }
            : undefined
        }
        className={`fixed z-[9990] touch-none select-none pointer-events-auto ${
          position
            ? ''
            : isOpsErp
              ? 'top-[calc(env(safe-area-inset-top,0px)+8px)] md:top-4 right-3 md:right-4'
              : 'top-[calc(env(safe-area-inset-top,0px)+8px)] sm:top-[6px] right-3 sm:right-4'
        }`}
      >
        <button
          type="button"
          onClick={handleBellClick}
          onDoubleClick={(e) => {
            e.stopPropagation();
            setPosition(null);
          }}
          title="Thông báo hệ thống (Nhấn giữ & kéo để di chuyển, nhấp đúp để đặt lại vị trí)"
          className={`${
            isOpsErp
              ? `w-8 h-8 rounded-lg ${showPopover ? 'bg-[#F3F4F6] text-[#932616]' : 'bg-white text-[#52525B] hover:bg-[#F9FAFB] hover:text-[#18181B]'}`
              : `w-[36px] h-[36px] rounded-none shadow-xs ${showPopover ? 'bg-blue-50 text-primary' : 'bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-800'}`
          } flex items-center justify-center transition-all relative cursor-grab active:cursor-grabbing touch-none select-none`}
        >
          <span className="material-symbols-outlined text-[20px] pointer-events-none">notifications</span>
          {unreadCount > 0 && (
            <span className={`absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 ${isOpsErp ? 'bg-[#932616] font-sans tabular-nums font-bold' : 'bg-red-500 font-black'} text-white rounded-full text-[11px] flex items-center justify-center border-2 border-white pointer-events-none shadow-xs`}>
              {unreadCount > 99 ? '99+' : unreadCount}
            </span>
          )}
        </button>
      </div>

      {showPopover && (
        <div
          style={floatingPopoverStyle}
          className={`bg-white ${isOpsErp ? 'rounded-xl border-[#D4D4D8]' : 'rounded-none border-slate-200'} shadow-[0_12px_40px_rgba(0,0,0,0.18)] border overflow-hidden w-[calc(100vw-24px)] sm:w-[380px] max-w-[380px] flex flex-col pointer-events-auto animate-in fade-in zoom-in-95 duration-150`}
        >
          {renderPopoverContent()}
        </div>
      )}

      {renderCenterModal()}
    </>
  );
};
