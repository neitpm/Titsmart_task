/**
 * Mapping Material Design icon names (từ desktop) sang Unicode characters
 * để sử dụng trên mobile mà không cần tạo icon mới
 */

export const MATERIAL_ICON_MAP: Record<string, string> = {
  // Từ desktop Sidebar
  'dashboard': '📊',
  'analytics': '📊',
  'cell_tower': '📡',
  'checklist': '📋',
  'folder_managed': '📁',
  'warehouse': '📦',
  'schedule': '📅',
  'mail': '✉️',
  'groups': '👥',
  'folder_open': '📂',
  'bolt': '⚡',
  'person': '👤',
  'visibility': '👁️',
  'calendar_month': '📆',
  'fingerprint': '🔐',
  'event_busy': '🚫',
  'edit_calendar': '📝',
  'inventory_2': '📦',
  'login': '📥',
  'logout': '📤',
  'badge': '🎖️',
  'help_outline': '❓',
  'upload_file': '📤',
  'download_for_offline': '📥',
  'corporate_fare': '🏢',
  'fact_check': '✅',
  'history': '📜',
  'settings': '⚙️',
  'play_circle': '▶️',
  'check_circle': '✓',
  'apps': '📱',
  'list_alt': '📋',
  'description': '📄',
  'payments': '💳',
  'receipt_long': '🧾',
  'request_quote': '💬',
  'trending_up': '📈',
  'photo_library': '🖼️',
  'add_a_photo': '📷',
  'account_balance_wallet': '💰',
  'file_present': '📄',
  
  // Các icon phổ biến khác
  'add': '➕',
  'delete': '🗑️',
  'edit': '✏️',
  'search': '🔍',
  'arrow_back': '←',
  'arrow_forward': '→',
  'close': '✕',
  'check': '✓',
  'error': '❌',
  'warning': '⚠️',
  'info': 'ℹ️',
  'expand_more': '▼',
  'expand_less': '▲',
};

/**
 * Lấy icon từ Material Design icon name
 * Nếu không tìm thấy, sẽ trả về icon mặc định
 */
export const getIconFromMaterialName = (materialIconName: string | undefined): string => {
  if (!materialIconName) return '📌';
  return MATERIAL_ICON_MAP[materialIconName.toLowerCase()] || '📌';
};

/**
 * Tab navigation items mapping từ desktop
 * Dùng Material Icon names để tương thích với Sidebar.tsx
 */
export const TAB_ICONS: Record<string, string> = {
  'Dashboard': 'dashboard',
  'Projects': 'cell_tower',
  'Tasks': 'checklist',
  'OfficeCosts': 'schedule',
  'AttendanceOverview': 'schedule',
  'Materials': 'warehouse',
  'Field': 'add_a_photo',
  'Personnel': 'groups',
  'ActivityLog': 'history',
  'Account': 'person',
};

export const TAB_LABELS: Record<string, string> = {
  'Dashboard': 'Tổng quan',
  'Projects': 'Dự án',
  'Tasks': 'Công việc',
  'OfficeCosts': 'Quỹ VP',
  'AttendanceOverview': 'Công & lương',
  'Materials': 'Tổng kho',
  'Field': 'Hiện trường',
  'Personnel': 'Nhân sự',
  'ActivityLog': 'Nhật ký',
  'Account': 'Tài khoản',
};
