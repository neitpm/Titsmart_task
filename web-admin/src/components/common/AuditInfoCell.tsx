import React, { useState } from 'react';
import { useRealtimeStore } from '../../services/realtimeStore';
import { Modal } from './Modal';
import { useNavigate } from 'react-router-dom';
import { api } from '../../services/apiSupabase';
import { useAuthStore } from '../../services/authStore';
import { isNotificationForUser } from './NotificationBell';
import { stripDiscussionThread } from '../../utils/taskDiscussion';

export const formatAuditDateTime = (isoString?: string): string => {
  if (!isoString || typeof isoString !== 'string') return '';
  const str = isoString.trim();
  if (!str) return '';
  if (/^\d{1,2}:\d{2}\s+\d{1,2}\/\d{1,2}\/\d{4}$/.test(str)) {
    return str;
  }
  try {
    const d = new Date(str);
    if (isNaN(d.getTime())) return str;
    const dateStr = d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
    const timeStr = d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', hour12: false });
    return `${timeStr} ${dateStr}`;
  } catch {
    return str;
  }
};

export const parseAuditTime = (str?: string): number => {
  if (!str || typeof str !== 'string') return 0;
  const trimmed = str.trim();
  if (!trimmed) return 0;

  const vnMatch = trimmed.match(/(?:(\d{1,2}):(\d{2})(?::\d{2})?\s+)?(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
  if (vnMatch) {
    const [, hh = '0', mm = '0', d, m, y] = vnMatch;
    const dt = new Date(Number(y), Number(m) - 1, Number(d), Number(hh), Number(mm));
    if (!isNaN(dt.getTime())) return dt.getTime();
  }

  const isoMs = new Date(trimmed).getTime();
  return isNaN(isoMs) ? 0 : isoMs;
};

const getActionBadge = (action: string) => {
  const clean = action.toLowerCase();
  if (clean.includes('checkintime') || clean.includes('chấm công') || clean.includes('điểm danh')) {
    return { icon: 'fingerprint', color: 'text-purple-700 bg-purple-50 border-purple-200' };
  }
  if (clean.includes('nghiệm thu') || clean.includes('hoàn thành')) {
    return { icon: 'verified', color: 'text-emerald-700 bg-emerald-50 border-emerald-200' };
  }
  if (clean.includes('giao công việc') || clean.includes('giao việc') || clean.includes('phân công')) {
    return { icon: 'assignment_ind', color: 'text-blue-700 bg-blue-50 border-blue-200' };
  }
  if (clean.includes('nhận việc') || clean.includes('xác nhận')) {
    return { icon: 'task_alt', color: 'text-teal-700 bg-teal-50 border-teal-200' };
  }
  if (clean.includes('thắc mắc') || clean.includes('trao đổi')) {
    return { icon: 'help_center', color: 'text-amber-700 bg-amber-50 border-amber-200' };
  }
  if (clean.includes('xóa') || clean.includes('hủy')) {
    return { icon: 'cancel', color: 'text-rose-700 bg-rose-50 border-rose-200' };
  }
  if (clean.includes('cấp quỹ') || clean.includes('unc') || clean.includes('tạm ứng')) {
    return { icon: 'payments', color: 'text-purple-700 bg-purple-50 border-purple-200' };
  }
  return { icon: 'edit_note', color: 'text-slate-600 bg-slate-100 border-slate-200' };
};

/**
 * Từ action text + projectCode → tạo URL navigate tới nguồn gốc thông báo.
 * Trả về null nếu không xác định được.
 */
export const getLogNavigatePath = (action: string, projectCode?: string): string | null => {
  if (!action) return null;
  const a = action.toLowerCase();

  // Helper: trích tên task trong ngoặc kép
  const extractQuoted = (str: string): string => {
    const m = str.match(/["""](.*?)["""]/);
    return m ? m[1] : '';
  };
  const taskName = extractQuoted(action);
  // Một số nhật ký không đặt tên hạng mục trong dấu ngoặc kép mà ghi sau dấu
  // hai chấm, ví dụ: "Cập nhật Mua hàng nhà thầu: Cáp đồng bọc 2x4mm2".
  const colonItem = action.includes(':')
    ? action.substring(action.indexOf(':') + 1).trim()
    : '';
  const referencedItem = taskName || colonItem;

  // Link tới task cụ thể
  const isTaskAction =
    a.includes('công việc') || a.includes('hạng mục') ||
    a.includes('nghiệm thu') || a.includes('giao việc') ||
    a.includes('nhận việc') || a.includes('phân công') ||
    a.includes('thắc mắc') || a.includes('trao đổi') || a.includes('phản hồi');

  // Các cập nhật mua hàng nhà thầu/vật tư trong bảng dự án thực chất gắn với
  // một dòng công việc. Mở tab Tiến độ và highlight đúng dòng đó để người
  // dùng nhìn thấy ngay nội dung vừa thay đổi.
  const isTaskMaterialUpdate =
    (a.includes('mua hàng nhà thầu') || a.includes('mua sắm hàng hóa')) &&
    Boolean(referencedItem);
  if (isTaskMaterialUpdate && projectCode) {
    return `/projects/${encodeURIComponent(projectCode)}/tasks?highlight=${encodeURIComponent(referencedItem)}`;
  }

  if (isTaskAction && projectCode && referencedItem) {
    return `/projects/${encodeURIComponent(projectCode)}/tasks?highlight=${encodeURIComponent(referencedItem)}`;
  }
  if (isTaskAction && projectCode) {
    return `/projects/${encodeURIComponent(projectCode)}/tasks`;
  }

  // Link tới tab Vật tư & Chi phí, chọn đúng nhóm theo nội dung nhật ký
  if (a.includes('mua hàng nhà thầu') || a.includes('mua hàng') || a.includes('mua sắm') || a.includes('nhà thầu') || a.includes('vật tư') || a.includes('kế hoạch vật tư')) {
    if (projectCode) return `/projects/${encodeURIComponent(projectCode)}/cost-plan?tab=TECH`;
  }
  // Nếu là nhật ký liên quan đến Cấp quỹ / Tạm ứng / Chuyển khoản / UNC / Xác nhận nhận tiền -> Mở thẳng popup danh sách Duyệt cấp quỹ
  if (a.includes('cấp quỹ') || a.includes('tạm ứng') || a.includes('chuyển khoản') || a.includes('unc') || a.includes('nhận tiền')) {
    if (projectCode && projectCode !== 'COMPANY' && projectCode !== 'Hệ thống') {
      return `/projects/${encodeURIComponent(projectCode)}/cost-plan?tab=EXPENSE&openFundRequests=true`;
    }
    return `/cost-plan?tab=EXPENSE&openFundRequests=true`;
  }
  if (a.includes('chi phí') || a.includes('phiếu chi') || a.includes('thanh toán')) {
    if (projectCode) return `/projects/${encodeURIComponent(projectCode)}/cost-plan?tab=EXPENSE`;
  }

  // Link tới hồ sơ
  if (a.includes('hồ sơ') || a.includes('tài liệu') || a.includes('văn bản')) {
    if (projectCode) return `/projects/${encodeURIComponent(projectCode)}/documents`;
  }

  // Link tới nhật ký hiện trường
  if (a.includes('hiện trường') || a.includes('nhật ký') || a.includes('field log')) {
    if (projectCode) return `/projects/${encodeURIComponent(projectCode)}/field-logs`;
  }

  // Link tới kho dự án (Kiểm tra từ riêng biệt để tránh trùng với 'chuyển khoản', 'khóa', 'khoản'...)
  const isKhoAction = /(?:^|[^\p{L}\p{N}])(kho|tồn\s*kho|nhập\s*kho|xuất\s*kho|inventory)(?:[^\p{L}\p{N}]|$)/iu.test(a);
  if (isKhoAction) {
    if (projectCode) return `/projects/${encodeURIComponent(projectCode)}/inventory`;
  }

  // Link tới tổng quan dự án (cập nhật thông tin dự án)
  if (projectCode && (a.includes('dự án') || a.includes('tổng quan') || a.includes('thông tin dự án'))) {
    return `/projects/${encodeURIComponent(projectCode)}/overview`;
  }

  // Fallback: overview
  if (projectCode) return `/projects/${encodeURIComponent(projectCode)}/overview`;
  return null;
};

export const cleanDisplayNotes = (val: string): string => {
  if (!val || typeof val !== 'string') return '';
  // 1. Loại bỏ [THREAD:[...]] an toàn theo depth bracket
  let str = stripDiscussionThread(val);

  // 2. Loại bỏ các tag ẩn / metadata kỹ thuật
  str = str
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
    .replace(/Nhà thầu cung cấp/gi, '')
    .replace(/Chủ đầu tư cung cấp/gi, '')
    .replace(/Import từ phụ lục dự án/gi, '')
    .replace(/Đồng bộ từ phụ lục khi tạo dự án/gi, '');

  // 3. Loại bỏ các ký tự thừa như ngoặc vuông ']' hoặc '[' còn sót lại từ metadata
  str = str.replace(/^[\]\[\s,;:\-—"']+|[\]\[\s,;:\-—"']+$/g, '').trim();

  // 4. Nếu toàn bộ chuỗi chỉ còn lại các ký tự đặc biệt / ngoặc vuông hoặc rác
  if (!str || /^[\]\[\s,;:\-—"']*$/.test(str)) {
    return '';
  }

  return str;
};

const renderChangeBadge = (val: string, type: 'before' | 'after') => {
  if (!val || val === '—' || val === '(trống)') return <span className="text-slate-500 italic font-normal">Chưa có</span>;
  const clean = val.toLowerCase().trim();

  // Nhóm trạng thái cần làm / chưa làm / tồn đọng (tạo nên số thông báo dự án)
  if (clean === 'chưa làm' || clean.includes('chưa làm')) {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-300 shadow-2xs">
        <span className="w-1.5 h-1.5 rounded-full bg-rose-500 animate-pulse"></span>
        {val}
      </span>
    );
  }
  if (clean === 'chờ nhận việc' || clean.includes('chờ nhận việc')) {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-amber-50 text-amber-700 border border-amber-300 shadow-2xs">
        <span className="w-1.5 h-1.5 rounded-full bg-amber-500"></span>
        {val}
      </span>
    );
  }
  if (clean === 'chờ nghiệm thu' || clean.includes('chờ nghiệm thu')) {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-purple-50 text-purple-700 border border-purple-300 shadow-2xs">
        <span className="w-1.5 h-1.5 rounded-full bg-purple-500"></span>
        {val}
      </span>
    );
  }
  if (clean === 'có thắc mắc' || clean.includes('thắc mắc') || clean.includes('vướng mắc')) {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-amber-100 text-amber-800 border border-amber-400 shadow-2xs">
        <span className="material-symbols-outlined text-[12px] text-amber-700">warning</span>
        {val}
      </span>
    );
  }
  if (clean === 'hoàn thành' || clean.includes('đã hoàn thành') || clean.includes('đáp ứng') || clean === 'đã có hàng') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-300 shadow-2xs">
        <span className="material-symbols-outlined text-[12px] text-emerald-600">check_circle</span>
        {val}
      </span>
    );
  }
  if (clean === 'đang làm' || clean.includes('đang thi công') || clean === 'in progress') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-blue-50 text-blue-700 border border-blue-300 shadow-2xs">
        <span className="w-1.5 h-1.5 rounded-full bg-blue-500"></span>
        {val}
      </span>
    );
  }

  // Giá trị thường
  return (
    <span className={type === 'before' ? 'text-rose-700 font-medium' : 'text-slate-800 font-semibold'}>
      {val}
    </span>
  );
};

export const formatAuditDetail = (value: string): string => {
  if (!value) return '';
  let str = stripDiscussionThread(value);
  str = str
    .replace(/,?\s*Ghi chú\s*:\s*(?:"[^"]*"\s*[-=]+>\s*)?\[tech-status:[^\]]+\]/gi, '')
    .replace(/\[tech-status:[^\]]+\]/gi, '')
    .replace(/\[FOLLOWERS:[^\]]+\]/gi, '')
    .replace(/\[ASSIGNER:[^\]]+\]/gi, '')
    .replace(/,?\s*Người thực hiện\s*:\s*"[^"]*"\s*[-=]+>\s*"[0-9a-f-]{20,}"/gi, '')
    .replace(/,?\s*assignerId\s*:\s*"[^"]*"\s*[-=]+>\s*"[0-9a-f-]{20,}"/gi, '')
    .replace(/,?\s*assignerName\s*:\s*"[^"]*"\s*[-=]+>\s*"[^"]*"/gi, '')
    .replace(/\bfollowerNames\s*:/gi, 'Người theo dõi:')
    .replace(/\s*,\s*(?=(?:Đầu mục|TT Đặt hàng|Tình trạng kỹ thuật|Ghi chú|Trạng thái|Phân công|Người theo dõi|Tiến độ|Khối lượng|ĐVT)\s*:)/gi, '\n')
    .replace(/\s+-\s+(?=(?:Đầu mục|TT Đặt hàng|Tình trạng kỹ thuật|Ghi chú|Trạng thái|Phân công|Người theo dõi|Tiến độ|Khối lượng|ĐVT)\s*:)/gi, '\n')
    .replace(/\s*\|\s*/g, '\n')
    .trim();

  // Lọc bỏ từng dòng nếu dòng đó là Ghi chú và không có thay đổi thực sự
  const cleanedLines = str.split('\n')
    .map(line => line.trim())
    .filter(line => {
      if (!line) return false;
      if (line.includes('Ghi chú:')) {
        const noteIdx = line.indexOf('Ghi chú:');
        const notePart = line.substring(noteIdx);
        const parts = notePart.replace(/^Ghi chú:\s*/i, '').split(/(?:[-=]+>|→)/);
        if (parts.length === 2) {
          const b = cleanDisplayNotes(parts[0].replace(/^["'\s]+|["'\s]+$/g, ''));
          const a = cleanDisplayNotes(parts[1].replace(/^["'\s]+|["'\s]+$/g, ''));
          if (!b && !a) return false;
          if (b === a) return false;
        }
      }
      if (/^[\]\[\s,;:\-—"']*$/.test(line)) return false;
      return true;
    });

  const result = cleanedLines.join('\n').trim();
  if (/^(?:Dự án[^:]+,\s*Đầu mục[^:]+:\s*)+$/i.test(result)) {
    return '';
  }
  return result;
};

export const parseAuditChangeRows = (value: string): Array<{ field: string; before: string; after: string }> => {
  const normalized = String(value || '')
    .replace(/\bfollowerNames\s*:/gi, 'Người theo dõi:')
    .replace(/\s+/g, ' ')
    .trim();
  const rows: Array<{ field: string; before: string; after: string }> = [];
  const fieldNames = [
    'TT Đặt hàng', 'Tình trạng kỹ thuật', 'Ghi chú', 'Trạng thái', 'Phân công', 'Người theo dõi',
    'Thi công', 'Tiến độ', 'Khối lượng', 'ĐVT', 'Tên', 'Hạn hoàn thành', 'Vấn đề'
  ].join('|');
  const pattern = new RegExp(`(${fieldNames})\\s*:\\s*["“]?([^"”]*?)["”]?\\s*(?:[-=]+>|→)\\s*["“]?([^"”]*?)["”]?(?=,\\s*(?:${fieldNames})\\s*:|$)`, 'gi');
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(normalized)) !== null) {
    const rawBefore = match[2].replace(/^"|"$/g, '').split('|')[0].trim();
    const rawAfter = match[3].replace(/^"|"$/g, '').split('|')[0].trim();
    const field = match[1].trim();

    if (field.toLowerCase() === 'ghi chú') {
      const cleanBefore = cleanDisplayNotes(rawBefore);
      const cleanAfter = cleanDisplayNotes(rawAfter);
      if (cleanBefore === cleanAfter || (!cleanBefore && !cleanAfter)) {
        continue;
      }
      rows.push({
        field,
        before: cleanBefore || '(trống)',
        after: cleanAfter || '(trống)',
      });
      continue;
    }

    if (rawBefore !== rawAfter) {
      rows.push({
        field,
        before: rawBefore,
        after: rawAfter,
      });
    }
  }
  return rows.filter(row => {
    if (row.field.toLowerCase() !== 'ghi chú') return true;
    const combined = `${row.before} ${row.after}`.toLowerCase();
    return Boolean(combined.trim()) && !combined.includes('tech-status') && !combined.includes('[tech-status:');
  });
};

const renderActionText = (text: string, timestamp?: string) => {
  if (!text) return text;

  // Handle JSON action payload (e.g. attendance records or system logs)
  if (text.startsWith('{') && (text.includes('"userId"') || text.includes('"checkInTime"') || text.includes('"action"'))) {
    try {
      const parsed = JSON.parse(text);
      if (parsed.checkInTime || parsed.checkOutTime) {
        const inTime = formatAuditDateTime(parsed.checkInTime);
        const outTime = parsed.checkOutTime ? formatAuditDateTime(parsed.checkOutTime) : '';
        return (
          <div className="leading-snug">
            <span className="font-semibold text-slate-800">Thực hiện chấm công / điểm danh</span>
            <div className="text-[11px] text-slate-500 font-sans tabular-nums mt-0.5">
              Vào ca: <strong>{inTime}</strong>{outTime ? ` • Ra ca: ${outTime}` : ''}
            </div>
          </div>
        );
      }
      if (parsed.action) {
        text = String(parsed.action);
      } else if (parsed.type || parsed.note) {
        text = `Hoạt động hệ thống: ${parsed.note || parsed.type}`;
      }
    } catch {
      // Fallback to normal string processing if JSON parse fails
    }
  }

  let mainText = text;
  // Làm sạch các tham chiếu legacy gán "Duyệt: admin" hoặc "Người duyệt: admin" thành "Ban Giám Đốc"
  if (mainText) {
    mainText = mainText
      .replace(/- Duyệt:\s*admin\b/gi, '- Duyệt: Ban Giám Đốc')
      .replace(/- Người duyệt:\s*admin\b/gi, '- Người duyệt: Ban Giám Đốc')
      .replace(/\(Duyệt:\s*admin\)/gi, '(Duyệt: Ban Giám Đốc)')
      .replace(/\bAdmin duyệt\b/gi, 'Ban Giám Đốc duyệt');
  }
  let detailText = '';
  const detailIndex = text.indexOf(' |Detail:');
  if (detailIndex !== -1) {
    mainText = text.substring(0, detailIndex);
    detailText = text.substring(detailIndex + 9);
  }

  // Format detail text sạch sẽ, loại bỏ code metadata
  if (detailText) {
    const parts = detailText.split(/[-=]+>|→/).map(s => s.trim());
    if (parts.length === 2 && detailText.includes('Ghi chú:')) {
      const fromVal = cleanDisplayNotes(parts[0].replace(/^.*Ghi chú:\s*"?/i, '').replace(/"?$/, ''));
      const toVal = cleanDisplayNotes(parts[1].replace(/^"?/, '').replace(/"?$/, ''));
      if (!fromVal && !toVal) {
        detailText = '';
      } else if (fromVal === toVal) {
        detailText = '';
      } else if (fromVal && toVal) {
        detailText = `Ghi chú: "${fromVal}" → "${toVal}"`;
      } else if (!fromVal && toVal) {
        detailText = `Ghi chú: "(trống)" → "${toVal}"`;
      } else if (fromVal && !toVal) {
        detailText = `Ghi chú: "${fromVal}" → "(trống)"`;
      }
    }
  }

  let changeRows: Array<{ field: string; before: string; after: string }> = [];
  let formattedDetailStr = '';
  if (detailText) {
    changeRows = parseAuditChangeRows(detailText);
    formattedDetailStr = formatAuditDetail(detailText);
    const hasMeaningfulText = Boolean(
      formattedDetailStr &&
      formattedDetailStr.trim() !== ']' &&
      !/^(?:Dự án[^:]+,\s*Đầu mục[^:]+:\s*)+$/i.test(formattedDetailStr.trim())
    );
    if (changeRows.length === 0 && !hasMeaningfulText) {
      detailText = '';
    }
  }

  const splitIndex = mainText.indexOf(': ');
  let renderedMain;
  if (splitIndex !== -1) {
    const actionPart = mainText.substring(0, splitIndex + 1);
    const variablePart = mainText.substring(splitIndex + 2);
    renderedMain = (
      <>
        <span>{actionPart}</span> <strong className="font-bold text-slate-900">{variablePart}</strong>
      </>
    );
  } else {
    renderedMain = <>{mainText}</>;
  }

  return (
    <div className="leading-snug">
      <div>{renderedMain}</div>
      {detailText ? (
        <details
          className="mt-1 overflow-hidden rounded-lg border border-slate-200 bg-white text-[11px] font-sans shadow-2xs"
          onClick={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
        >
          <summary className="flex cursor-pointer select-none items-center justify-between gap-2 px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-50">
            <span className="flex items-center gap-1.5">
              <span className="material-symbols-outlined text-[14px] text-slate-500">difference</span>
              Xem chi tiết thay đổi
            </span>
            <span className="material-symbols-outlined text-[15px] text-slate-500">expand_more</span>
          </summary>
          <div className="border-t border-slate-200 bg-slate-50 px-2.5 py-2 text-slate-600">
            {changeRows.length > 0 ? (
              <div className="overflow-x-auto rounded border border-slate-200 bg-white">
                <table className="w-full min-w-[520px] border-collapse text-[11px]">
                  <thead className="bg-slate-100 text-left text-[11px] font-bold uppercase text-slate-500">
                    <tr>
                      <th className="border-b border-slate-200 px-2 py-1.5">Nội dung</th>
                      <th className="border-b border-slate-200 px-2 py-1.5">Trước đây</th>
                      <th className="border-b border-slate-200 px-2 py-1.5">Sau khi cập nhật</th>
                      <th className="border-b border-slate-200 px-2 py-1.5 whitespace-nowrap">Thời gian</th>
                    </tr>
                  </thead>
                  <tbody>
                    {changeRows.map((row, index) => (
                      <tr key={`${row.field}-${index}`} className="border-b border-slate-100 last:border-b-0 hover:bg-slate-50/70 transition-colors">
                        <td className="px-2.5 py-1.5 font-semibold text-slate-700 whitespace-nowrap">{row.field}</td>
                        <td className="px-2.5 py-1.5">{renderChangeBadge(row.before, 'before')}</td>
                        <td className="px-2.5 py-1.5">{renderChangeBadge(row.after, 'after')}</td>
                        <td className="px-2.5 py-1.5 whitespace-nowrap text-slate-500 font-sans tabular-nums text-[11px]">{formatAuditDateTime(timestamp)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : formattedDetailStr ? (
              <div className="whitespace-pre-line leading-relaxed">{formattedDetailStr}</div>
            ) : null}
          </div>
        </details>
      ) : null}
    </div>
  );
};

interface AuditUserLogItem {
  action: string;
  timestamp: string;
  rawTimeMs: number;
}

interface AuditUserInfo {
  name: string;
  count: number;
  lastTime: string;
  rawTimeMs: number;
  title?: string;
  logs: AuditUserLogItem[];
}

interface AuditInfoCellProps {
  auditHistory?: any[];
  updatedBy?: string;
  updatedAt?: string;
  projectCode?: string;
  itemTitle?: string;
  taskDiscussions?: Array<{ senderName: string; senderRole?: string; type: string; content: string; createdAt: string; fileUrl?: string; fileName?: string; fileType?: string }>;
  className?: string;
  forceOpen?: boolean;
  onForceOpenHandled?: () => void;
  hideTrigger?: boolean;
}

const AuditInfoCellModal: React.FC<{
  onClose: () => void;
  updatedBy?: string;
  updatedAt?: string;
  formattedTime: string;
  projectCode?: string;
  itemTitle?: string;
  taskDiscussions?: AuditInfoCellProps['taskDiscussions'];
}> = ({ onClose, updatedBy, updatedAt, formattedTime, projectCode, itemTitle, taskDiscussions }) => {
  const [scopedLogs, setScopedLogs] = useState<any[] | null>(null);
  const [expandedUser, setExpandedUser] = useState<Record<string, boolean>>({});
  const navigate = useNavigate();

  React.useEffect(() => {
    if (!projectCode) return;
    let cancelled = false;
    api.activityLogs.getAll(projectCode).then((logs: any[]) => {
      if (!cancelled) setScopedLogs(logs);
    }).catch(() => { if (!cancelled) setScopedLogs([]); });
    return () => { cancelled = true; };
  }, [projectCode]);
  const activityLogs = useRealtimeStore(s => s.activityLogs);
  const engineers = useRealtimeStore(s => s.engineers);
  const projects = useRealtimeStore(s => s.projects);
  const notifications = useRealtimeStore(s => s.notifications);
  const currentUser = useAuthStore(s => s.user);

  const toggleExpand = (userName: string) => {
    setExpandedUser(prev => ({ ...prev, [userName]: !prev[userName] }));
  };

  const userList = React.useMemo(() => {
    const map = new Map<string, AuditUserInfo>();

    const normalizeUser = (nameStr?: string): string => {
      const trimmed = String(nameStr || '').trim();
      if (!trimmed) return '';
      if (trimmed.toLowerCase() === 'admin' || trimmed.toLowerCase() === 'quản trị hệ thống') {
        return 'Quản trị hệ thống';
      }
      return trimmed;
    };

    const cleanItemTitle = (itemTitle || '').trim().toLowerCase();

    // 1. Tích hợp dòng thảo luận / thắc mắc / giao việc từ taskDiscussions (nếu có)
    if (taskDiscussions && taskDiscussions.length > 0) {
      taskDiscussions.forEach(disc => {
        const u = normalizeUser(disc.senderName || 'Người tham gia');
        const logTimeMs = parseAuditTime(disc.createdAt);
        const displayTime = formatAuditDateTime(disc.createdAt);
        const fileDesc = disc.fileType === 'image' 
          ? 'Đã gửi hình ảnh đính kèm' 
          : (disc.fileName ? `Đã đính kèm tệp: ${disc.fileName}` : (disc.fileUrl ? 'Đã gửi tệp đính kèm' : ''));
        const bodyText = disc.content || fileDesc || '';
        let actionLabel = 'Trao đổi / Thảo luận công việc';
        if (disc.type === 'question') actionLabel = `Thắc mắc: "${bodyText}"`;
        else if (disc.type === 'reply') actionLabel = `Phản hồi hướng dẫn: "${bodyText}"`;
        else if (disc.type === 'assign_note') actionLabel = `Ghi chú giao việc: "${bodyText}"`;
        else if (disc.type === 'system' || bodyText.toLowerCase().includes('nghiệm thu') || bodyText.toLowerCase().includes('hoàn thành') || bodyText.toLowerCase().includes('nhận việc')) {
          actionLabel = bodyText;
        } else {
          actionLabel = `Ghi chú: "${bodyText}"`;
        }

        if (!map.has(u)) {
          const eng = (engineers || []).find(e => e?.name?.toLowerCase() === u.toLowerCase());
          const title = u === 'Quản trị hệ thống' ? 'Ban Giám Đốc' : (disc.senderRole || eng?.title);
          map.set(u, {
            name: u,
            count: 1,
            lastTime: displayTime,
            rawTimeMs: logTimeMs,
            title,
            logs: [{ action: actionLabel, timestamp: disc.createdAt, rawTimeMs: logTimeMs }]
          });
        } else {
          const existing = map.get(u)!;
          existing.count += 1;
          if (logTimeMs > existing.rawTimeMs) {
            existing.rawTimeMs = logTimeMs;
            existing.lastTime = displayTime;
          }
          if (!existing.logs.some(l => l.action === actionLabel && l.timestamp === disc.createdAt)) {
            existing.logs.push({ action: actionLabel, timestamp: disc.createdAt, rawTimeMs: logTimeMs });
          }
        }
      });
    }

    // 2. Lọc activityLogs theo dự án và tên hạng mục (nếu có)
    // Gộp cả scopedLogs từ server và activityLogs từ store để hiển thị tức thì mọi hành động vừa diễn ra
    const rawCombinedLogs = [...(scopedLogs || []), ...(activityLogs || [])];
    const seenLogKeys = new Set<string>();
    const sourceLogs = rawCombinedLogs.filter(log => {
      if (!log) return false;
      const key = `${log.id || ''}:::${log.action || ''}:::${log.timestamp || ''}`;
      if (seenLogKeys.has(key)) return false;
      seenLogKeys.add(key);
      return true;
    });
    const filteredLogs = sourceLogs.filter(log => {
      if (!log) return false;
      const logAction = String(log.action || '').toLowerCase();

      // Nếu có tên công việc / hạng mục cụ thể (itemTitle), ưu tiên khớp đúng công việc này
      if (cleanItemTitle && cleanItemTitle.length >= 3) {
        if (logAction.includes(cleanItemTitle)) {
          return true;
        }
      }

      // Khớp theo mã dự án
      if (projectCode) {
        const logProj = String(log.project || '').trim().toLowerCase();
        const pCode = String(projectCode).trim().toLowerCase();
        let isProjectMatch = logProj === pCode;
        if (!isProjectMatch) {
          const matchedProj = projects.find(p => p.code?.toLowerCase() === pCode || p.id?.toLowerCase() === pCode);
          if (matchedProj && matchedProj.name) {
            isProjectMatch = logProj === matchedProj.name.trim().toLowerCase();
          }
        }
        if (!isProjectMatch) return false;

        // Nếu có itemTitle mà log không chứa itemTitle và là loại log cụ thể khác, bỏ qua để tránh nhiễm log vật tư / công việc khác
        if (cleanItemTitle && cleanItemTitle.length >= 3) {
          // Bỏ qua các log chứa tên công việc khác
          if (logAction.includes('kế hoạch vật tư') || logAction.includes('mua sắm') || logAction.includes('vật tư:')) {
            return false;
          }
        }
        return true;
      }

      // Nếu không có cả projectCode lẫn itemTitle khớp thì chỉ lấy log chung
      return !projectCode && !cleanItemTitle;
    });

    filteredLogs.forEach(log => {
      const rawUser = String(log.user || '').trim();
      if (!rawUser || rawUser === 'Excel Sync' || rawUser.toLowerCase().includes('excel')) return;
      const u = normalizeUser(rawUser);
      const logTimeMs = parseAuditTime(log.timestamp);
      const displayTime = formatAuditDateTime(log.timestamp);
      const actionText = String(log.action || '').trim() || 'Cập nhật thông tin trên hệ thống';
      const actionMain = actionText.split(' |Detail:')[0].trim();
      const itemPart = actionMain.includes(':')
        ? actionMain.substring(actionMain.indexOf(':') + 1).trim().toLowerCase()
        : actionMain.toLowerCase();
      const actionType = actionMain.includes(':')
        ? actionMain.split(':')[0].trim().toLowerCase()
        : actionMain.toLowerCase();
      const timeBucket = logTimeMs ? Math.floor(logTimeMs / 60000) : actionText;
      const mergeKey = `${timeBucket}:::${actionType}:::${itemPart}`;

      if (!map.has(u)) {
        const eng = (engineers || []).find(e => e?.name?.toLowerCase() === u.toLowerCase());
        const title = u === 'Quản trị hệ thống' ? 'Ban Giám Đốc' : eng?.title;
        map.set(u, {
          name: u,
          count: 1,
          lastTime: displayTime,
          rawTimeMs: logTimeMs,
          title,
          logs: [{ action: actionText, timestamp: log.timestamp, rawTimeMs: logTimeMs, mergeKey } as any]
        });
      } else {
        const existing = map.get(u)!;
        existing.count += 1;
        if (logTimeMs > existing.rawTimeMs) {
          existing.rawTimeMs = logTimeMs;
          existing.lastTime = displayTime;
        }
        const sameHistory = (existing.logs as any[]).find(l =>
          l.mergeKey === mergeKey || (l.action === actionText && l.timestamp === log.timestamp)
        );
        if (sameHistory) {
          const incomingDetail = actionText.split(' |Detail:')[1]?.trim();
          const currentDetail = String(sameHistory.action).split(' |Detail:')[1]?.trim();
          if (incomingDetail && incomingDetail !== currentDetail && !String(currentDetail || '').includes(incomingDetail)) {
            sameHistory.action = `${String(sameHistory.action).split(' |Detail:')[0]} |Detail:${currentDetail ? `${currentDetail}; ${incomingDetail}` : incomingDetail}`;
          }
        } else {
          existing.logs.push({ action: actionText, timestamp: log.timestamp, rawTimeMs: logTimeMs, mergeKey } as any);
        }
      }
    });

    // 3. Đảm bảo người cập nhật gần nhất của dòng (updatedBy) luôn có mặt
    const currentMs = parseAuditTime(updatedAt);
    if (updatedBy && updatedBy !== 'Excel Sync' && !updatedBy.toLowerCase().includes('excel')) {
      const u = normalizeUser(updatedBy);
      if (!map.has(u)) {
        const eng = (engineers || []).find(e => e?.name?.toLowerCase() === u.toLowerCase());
        const title = u === 'Quản trị hệ thống' ? 'Ban Giám Đốc' : eng?.title;
        map.set(u, {
          name: u,
          count: 1,
          lastTime: formattedTime,
          rawTimeMs: currentMs,
          title,
          logs: [{ action: itemTitle ? `Cập nhật thông tin công việc: "${itemTitle}"` : 'Cập nhật thông tin trên hệ thống', timestamp: updatedAt || '', rawTimeMs: currentMs }]
        });
      } else {
        const existing = map.get(u)!;
        if (currentMs > existing.rawTimeMs) {
          existing.rawTimeMs = currentMs;
          existing.lastTime = formattedTime;
        }
        if (existing.logs.length === 0) {
          existing.logs.push({ action: itemTitle ? `Cập nhật thông tin công việc: "${itemTitle}"` : 'Cập nhật thông tin trên hệ thống', timestamp: updatedAt || '', rawTimeMs: currentMs });
        }
      }
    }

    // 4. Tích hợp Thông báo của dự án từ notifications (tạo nên số thông báo của dự án)
    if (projectCode) {
      const pCodeUpper = String(projectCode).trim().toUpperCase();
      const pCodeLower = pCodeUpper.toLowerCase();
      const matchedProj = (projects || []).find(p => p.code?.toUpperCase() === pCodeUpper || p.id?.toUpperCase() === pCodeUpper);
      const pNameUpper = matchedProj?.name ? matchedProj.name.trim().toUpperCase() : '';
      const pNameLower = pNameUpper.toLowerCase();

      const readStorageKey = `buildcore_read_notifs_${currentUser?.id || currentUser?.username || 'guest'}`;
      let readNotifIds = new Set<string>();
      try {
        const raw = localStorage.getItem(readStorageKey);
        if (raw) readNotifIds = new Set(JSON.parse(raw));
      } catch {}

      const projectNotifs = (notifications || []).filter(notif => {
        if (!isNotificationForUser(notif, currentUser, engineers)) return false;

        const notifProj = String((notif as any).projectCode || (notif as any).projectId || '').trim().toUpperCase();
        if (notifProj && (notifProj === pCodeUpper || (matchedProj?.id && notifProj === matchedProj.id.toUpperCase()))) return true;

        const notifLink = String(notif.link || '').toLowerCase();
        if (pCodeLower && notifLink.includes(pCodeLower)) return true;
        if (matchedProj?.id && notifLink.includes(matchedProj.id.toLowerCase())) return true;

        const notifText = `${notif.title || ''} ${notif.message || ''}`.toLowerCase();
        if (pNameLower && pNameLower.length >= 4 && notifText.includes(pNameLower)) return true;
        if (pCodeLower && pCodeLower.length >= 3 && notifText.includes(pCodeLower)) return true;

        return false;
      });

      projectNotifs.forEach(notif => {
        let actorName = String(notif.senderName || (notif as any).sender_name || '').trim();
        if (!actorName && notif.message) {
          const msg = notif.message;
          const actorMatch = msg.match(/\[[^\]]+\]\s*([^đv\n]+?)\s+(?:đã|vừa)/i) ||
            msg.match(/Người thực hiện:\s*([^,\n]+?)\s+lúc/i) ||
            msg.match(/^([^đv\n]+?)\s+(?:đã|vừa)/i);
          if (actorMatch && actorMatch[1]) {
            actorName = actorMatch[1].trim();
          }
        }
        if (!actorName) {
          actorName = 'Quản trị hệ thống';
        }

        const u = normalizeUser(actorName);
        const logTimeMs = parseAuditTime(notif.timestamp);
        const displayTime = formatAuditDateTime(notif.timestamp);

        const cleanMsg = String(notif.message || '')
          .replace(/​?\[\[META:.*?\]\]/g, '')
          .trim();
        const actionText = `${notif.title || 'Thông báo'}${cleanMsg ? ': ' + cleanMsg : ''}`;

        let targetLink = notif.link || '';
        if (!targetLink && notif.message && notif.message.includes('[[META:')) {
          try {
            const match = notif.message.match(/\[\[META:(.*?)\]\]/);
            if (match && match[1]) {
              const meta = JSON.parse(decodeURIComponent(match[1]));
              if (meta?.l) targetLink = meta.l;
            }
          } catch {}
        }

        const isUnread = !notif.read && !readNotifIds.has(notif.id);

        const notifEntry = {
          action: actionText,
          timestamp: notif.timestamp,
          rawTimeMs: logTimeMs,
          targetLink,
          notifId: notif.id,
          isUnread
        };

        if (!map.has(u)) {
          const eng = (engineers || []).find(e => e?.name?.toLowerCase() === u.toLowerCase());
          const title = u === 'Quản trị hệ thống' ? 'Ban Giám Đốc' : eng?.title;
          map.set(u, {
            name: u,
            count: 1,
            lastTime: displayTime,
            rawTimeMs: logTimeMs,
            title,
            logs: [notifEntry as any]
          });
        } else {
          const existing = map.get(u)!;
          if (logTimeMs > existing.rawTimeMs) {
            existing.rawTimeMs = logTimeMs;
            existing.lastTime = displayTime;
          }
          const alreadyExists = existing.logs.some((l: any) => 
            l.notifId === notif.id || 
            (l.action === actionText && Math.abs((l.rawTimeMs || 0) - logTimeMs) < 60000)
          );
          if (!alreadyExists) {
            existing.count += 1;
            existing.logs.push(notifEntry as any);
          }
        }
      });
    }

    // Sort logs inside each user by rawTimeMs descending
    const currentNorm = normalizeUser(updatedBy);
    return Array.from(map.values()).map(u => ({
      ...u,
      count: u.logs.length,
      logs: u.logs.sort((a, b) => b.rawTimeMs - a.rawTimeMs)
    })).sort((a, b) => {
      if (currentNorm && a.name.toLowerCase() === currentNorm.toLowerCase()) return -1;
      if (currentNorm && b.name.toLowerCase() === currentNorm.toLowerCase()) return 1;
      return b.rawTimeMs - a.rawTimeMs;
    });
  }, [activityLogs, scopedLogs, engineers, projects, updatedBy, updatedAt, formattedTime, projectCode, itemTitle, taskDiscussions, notifications, currentUser]);

  return (
      <Modal
        isOpen={true}
        onClose={onClose}
        title="Danh sách người cập nhật & Lịch sử thao tác"
        icon="history"
        size="lg"
      >
        <div className="p-3 space-y-4 max-h-[75vh] overflow-y-auto">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <p className="text-xs text-slate-500 font-medium">
              Chi tiết nhân sự và nhật ký các nội dung cập nhật trên hệ thống:
            </p>
            {projectCode && userList.some(u => u.logs.some((l: any) => l.isUnread)) && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  const readStorageKey = `buildcore_read_notifs_${currentUser?.id || currentUser?.username || 'guest'}`;
                  const store = useRealtimeStore.getState();
                  try {
                    const raw = localStorage.getItem(readStorageKey);
                    const set = raw ? new Set<string>(JSON.parse(raw)) : new Set<string>();
                    userList.forEach(u => {
                      u.logs.forEach((l: any) => {
                        if (l.notifId) {
                          set.add(l.notifId);
                          store.markNotificationRead(l.notifId);
                        }
                      });
                    });
                    localStorage.setItem(readStorageKey, JSON.stringify(Array.from(set).slice(-500)));
                  } catch {}
                }}
                className="px-2.5 py-1 text-[11px] font-bold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg flex items-center gap-1 cursor-pointer transition-colors shadow-2xs"
              >
                <span className="material-symbols-outlined text-[13px]">done_all</span>
                Đánh dấu tất cả đã đọc
              </button>
            )}
          </div>

          {userList.length === 0 ? (
            <div className="text-center py-8 text-slate-500 text-xs italic">
              Chưa có lịch sử cập nhật.
            </div>
          ) : (
            <div className="space-y-4">
              {userList.map((user, index) => {
                const isLatest = index === 0;
                const isExpanded = Boolean(expandedUser[user.name]);
                const displayedLogs = isExpanded ? user.logs : user.logs.slice(0, 4);
                const hasMore = user.logs.length > 4;

                return (
                  <div 
                    key={user.name} 
                    className={`border rounded-md overflow-hidden bg-white transition-all ${
                      isLatest ? 'border-blue-400' : 'border-slate-200'
                    }`}
                  >
                    {/* User Header */}
                    <div className="flex items-center justify-between px-3 py-2 border-b border-slate-200 bg-slate-50">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className={`w-7 h-7 rounded flex items-center justify-center font-bold text-xs shrink-0 ${
                          isLatest ? 'bg-[#002060] text-white' : 'bg-slate-200 text-slate-700'
                        }`}>
                          {user.name.charAt(0).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-xs text-slate-900 truncate">{user.name}</span>
                            {isLatest && (
                              <span className="px-1.5 py-0.5 text-[11px] font-bold bg-blue-50 text-blue-700 rounded border border-blue-200 shrink-0">
                                Vừa cập nhật
                              </span>
                            )}
                          </div>
                          {user.title && <p className="text-[11px] text-slate-500 truncate mt-0.5">{user.title}</p>}
                        </div>
                      </div>
                      <div className="text-right shrink-0 flex flex-col items-end gap-0.5">
                        {user.lastTime && (
                          <span className="text-[11px] text-slate-600 font-sans tabular-nums font-bold">
                            {user.lastTime}
                          </span>
                        )}
                        <span className="text-[11px] font-medium text-slate-500">
                          Tổng cộng {user.logs.length} nhật ký
                        </span>
                      </div>
                    </div>

                    {/* Table-based Log List to Prevent ANY Text Overlap */}
                    <div className="p-3 bg-white">
                      <div className="overflow-x-auto border border-slate-100 rounded-lg">
                        <table className="w-full text-xs text-left border-collapse">
                          <thead>
                            <tr className="text-[11px] uppercase font-bold text-slate-500 bg-slate-50/70 border-b border-slate-100">
                              <th className="py-2 px-3 font-semibold">Nội dung cập nhật</th>
                              <th className="py-2 px-3 font-semibold text-right w-36 whitespace-nowrap">Thời gian</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {displayedLogs.map((log, lIdx) => {
                              const badge = getActionBadge(log.action);
                              return (
                                <tr
                                  key={lIdx}
                                  className="hover:bg-slate-50/80 transition-colors cursor-pointer"
                                  title="Mở nội dung đã phát sinh thông báo"
                                  onClick={() => {
                                    if ((log as any).notifId) {
                                      const store = useRealtimeStore.getState();
                                      store.markNotificationRead((log as any).notifId);
                                      const readStorageKey = `buildcore_read_notifs_${currentUser?.id || currentUser?.username || 'guest'}`;
                                      try {
                                        const raw = localStorage.getItem(readStorageKey);
                                        const set = raw ? new Set<string>(JSON.parse(raw)) : new Set<string>();
                                        set.add((log as any).notifId);
                                        localStorage.setItem(readStorageKey, JSON.stringify(Array.from(set).slice(-500)));
                                      } catch {}
                                    }
                                    const target = (log as any).targetLink || getLogNavigatePath(log.action, projectCode);
                                    if (target) {
                                      onClose();
                                      navigate(target, { state: { reset: Date.now() } });
                                    }
                                  }}
                                >
                                  <td className="py-1.5 px-2.5 text-slate-800 text-[11px] align-top">
                                    <div className="flex items-start gap-2">
                                      <span className={`material-symbols-outlined text-[15px] shrink-0 mt-0.5 p-0.5 rounded border ${badge.color}`}>
                                        {badge.icon}
                                      </span>
                                      <div className="min-w-0 flex-1 break-words">
                                        {(log as any).isUnread && (
                                          <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded-full text-[11px] font-extrabold bg-rose-50 text-rose-600 border border-rose-200 mr-1.5 shadow-2xs">
                                            <span className="w-1.5 h-1.5 rounded-full bg-rose-500 animate-pulse" />
                                            Mới
                                          </span>
                                        )}
                                        {(() => {
                                          const raw = String(log.action || '').trim();
                                          if (raw.startsWith('{')) {
                                            try {
                                              const p = JSON.parse(raw);
                                              if (p?.code) {
                                                return renderActionText(
                                                  `Yêu cầu mua hàng [${p.code}]${p.status ? ` (${p.status})` : ''}${p.reason ? `: ${p.reason}` : ''}`,
                                                  log.timestamp
                                                );
                                              }
                                              if (p?.amount !== undefined) {
                                                return renderActionText(
                                                  `Yêu cầu cấp quỹ (${Number(p.amount || 0).toLocaleString('vi-VN')} đ)${p.reason ? `: ${p.reason}` : ''}`,
                                                  log.timestamp
                                                );
                                              }
                                            } catch {}
                                          }
                                          return renderActionText(log.action, log.timestamp);
                                        })()}
                                      </div>
                                    </div>
                                  </td>
                                  <td className="py-1.5 px-2.5 text-right font-sans tabular-nums text-[11px] text-slate-500 whitespace-nowrap align-top font-medium">
                                    {formatAuditDateTime(log.timestamp)}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>

                      {hasMore && (
                        <button
                          onClick={() => toggleExpand(user.name)}
                          className="mt-2.5 text-[11px] font-bold text-primary hover:text-blue-700 flex items-center gap-1 cursor-pointer transition-colors px-1"
                        >
                          <span>{isExpanded ? 'Thu gọn nhật ký' : `Xem thêm ${user.logs.length - 4} nội dung cập nhật khác...`}</span>
                          <span className="material-symbols-outlined text-[14px]">
                            {isExpanded ? 'expand_less' : 'expand_more'}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="mt-3 pt-2 border-t border-slate-100 flex justify-end">
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); onClose(); }}
            onMouseDown={(e) => e.stopPropagation()}
            className="px-4 py-1.5 text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg transition-colors cursor-pointer"
          >
            Đóng
          </button>
        </div>
      </Modal>
  );
};

export const AuditInfoCell: React.FC<AuditInfoCellProps> = React.memo(({
  updatedBy,
  updatedAt,
  projectCode,
  itemTitle,
  taskDiscussions,
  className = '',
  forceOpen,
  onForceOpenHandled,
  hideTrigger = false,
}) => {
  const [showModal, setShowModal] = useState(false);

  React.useEffect(() => {
    if (forceOpen) {
      setShowModal(true);
      onForceOpenHandled?.();
    }
  }, [forceOpen, onForceOpenHandled]);

  const formattedTime = formatAuditDateTime(updatedAt);
  const isSystemOrEmpty = !updatedBy || updatedBy.trim() === '';

  if (isSystemOrEmpty && !formattedTime && !hideTrigger && !forceOpen) {
    return <div className="text-center w-full"><span className="text-slate-300 italic text-[11px]">-</span></div>;
  }

  return (
    <>
      {!hideTrigger && (
        <div
          onClick={(e) => {
            e.stopPropagation();
            setShowModal(true);
          }}
          title="Click để xem danh sách người cập nhật và lịch sử chi tiết"
          className={`flex flex-col items-center justify-center text-center text-[11px] leading-tight w-full cursor-pointer hover:bg-slate-100/80 p-1 rounded transition-colors group/audit ${className}`}
        >
          <span className="font-bold text-slate-700 truncate w-full group-hover/audit:text-primary underline decoration-dotted decoration-slate-300 underline-offset-2">
            {updatedBy}
          </span>
          {formattedTime && (
            <span className="text-slate-500 font-sans tabular-nums text-[11px] mt-0.5" title={formattedTime}>
              {formattedTime}
            </span>
          )}
        </div>
      )}

      {showModal && (
        <AuditInfoCellModal
          onClose={() => setShowModal(false)}
          updatedBy={updatedBy}
          updatedAt={updatedAt}
          formattedTime={formattedTime}
          projectCode={projectCode}
          itemTitle={itemTitle}
          taskDiscussions={taskDiscussions}
        />
      )}
    </>
  );
});
