export interface TabItem {
  id: string;
  label: string;
  icon: string;
  emoji: string;
  path: string;
  isPrimary: boolean;
}

export const MATERIAL_ICON_MAP: Record<string, string> = {
  analytics: '📊',
  dashboard: '📊',
  cell_tower: '📡',
  domain: '📡',
  checklist: '📋',
  fact_check: '📋',
  add_a_photo: '📷',
  photo_camera: '📷',
  person: '👤',
  account_circle: '👤',
  account_balance_wallet: '💼',
  receipt_long: '💼',
  warehouse: '📦',
  inventory_2: '📦',
  groups: '👥',
  corporate_fare: '👥',
  folder_managed: '📜',
  file_present: '📜',
  settings: '⚙️',
  mail: '✉️',
  history: '📜',
};

export const PRIMARY_TABS: TabItem[] = [
  {
    id: 'dashboard',
    label: 'Tổng quan',
    icon: 'analytics',
    emoji: '📊',
    path: '/dashboard',
    isPrimary: true,
  },
  {
    id: 'projects',
    label: 'Dự án',
    icon: 'cell_tower',
    emoji: '📡',
    path: '/projects',
    isPrimary: true,
  },
  {
    id: 'tasks',
    label: 'Công việc',
    icon: 'checklist',
    emoji: '📋',
    path: '/my-tasks',
    isPrimary: true,
  },
  {
    id: 'field',
    label: 'Hiện trường',
    icon: 'add_a_photo',
    emoji: '📷',
    path: '/activity-log',
    isPrimary: true,
  },
  {
    id: 'account',
    label: 'Cá nhân',
    icon: 'person',
    emoji: '👤',
    path: '/account',
    isPrimary: true,
  },
];

export const SECONDARY_TABS: TabItem[] = [
  {
    id: 'cost_plan',
    label: 'Vật tư & Chi phí',
    icon: 'account_balance_wallet',
    emoji: '💼',
    path: '/cost-plan',
    isPrimary: false,
  },
  {
    id: 'materials',
    label: 'Kho vật tư',
    icon: 'warehouse',
    emoji: '📦',
    path: '/materials',
    isPrimary: false,
  },
  {
    id: 'personnel',
    label: 'Nhân sự',
    icon: 'groups',
    emoji: '👥',
    path: '/personnel',
    isPrimary: false,
  },
  {
    id: 'documents',
    label: 'Quản lý hồ sơ',
    icon: 'folder_managed',
    emoji: '📜',
    path: '/document-tracking',
    isPrimary: false,
  },
];

export const ALL_MOBILE_TABS: TabItem[] = [...PRIMARY_TABS, ...SECONDARY_TABS];

export function getEmojiForIcon(iconName: string): string {
  return MATERIAL_ICON_MAP[iconName] || '📌';
}
