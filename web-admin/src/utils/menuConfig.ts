import { hasPermission, isSystemAdmin } from '../services/authStore';

export interface MenuItemConfig {
  id: string;
  label: string;
  icon: string;
  path: string;
  reqPermission?: string;
  children?: MenuItemConfig[];
  isActive?: (pathname: string, search: string) => boolean;
}

export function getSystemMenuConfig(user: any, isAdmin: boolean): MenuItemConfig[] {
  const isSystemAdminUser = isSystemAdmin(user);

  if (isSystemAdminUser && !isAdmin) {
    return [
      { id: 'dashboard', label: 'Tổng quan', icon: 'analytics', path: '/dashboard' },
      { id: 'email', label: 'Hộp thư', icon: 'mail', path: '/email' },
      { id: 'settings', label: 'Cài đặt hệ thống', icon: 'settings', path: '/settings' },
      { id: 'activity_log', label: 'Nhật ký kỹ thuật', icon: 'history', path: '/activity-log' },
    ];
  }

  const defaultTaskPath = isAdmin ? '/tasks-overview' : '/my-tasks';

  const menu: MenuItemConfig[] = [
    {
      id: 'dashboard',
      label: 'Tổng quan',
      icon: 'analytics',
      path: '/dashboard',
      reqPermission: 'VIEW_PROJECTS',
      isActive: (pathname) => pathname === '/dashboard' || pathname === '/',
    },
    {
      id: 'attendance',
      label: 'Công và lương',
      icon: 'schedule',
      path: '/attendance?tab=overview',
      reqPermission: 'VIEW_TASKS',
      isActive: (pathname) => pathname === '/attendance',
      children: [
        {
          id: 'att_timesheet',
          label: 'Bảng chấm công',
          icon: 'calendar_month',
          path: '/attendance?tab=attendance&sub=timesheet',
          isActive: (pathname, search) => {
            const sp = new URLSearchParams(search);
            const tab = sp.get('tab');
            const sub = sp.get('sub');
            return pathname === '/attendance' && (tab === 'attendance' || tab === 'payroll' || !tab) && sub !== 'logs';
          },
        },
        {
          id: 'att_logs',
          label: 'Nhật ký vào/ra',
          icon: 'fingerprint',
          path: '/attendance?tab=attendance&sub=logs',
          isActive: (pathname, search) => {
            const sp = new URLSearchParams(search);
            return pathname === '/attendance' && sp.get('tab') === 'attendance' && sp.get('sub') === 'logs';
          },
        },
        {
          id: 'att_leave',
          label: 'Xin nghỉ',
          icon: 'event_busy',
          path: '/attendance?tab=leave',
          isActive: (pathname, search) => {
            const sp = new URLSearchParams(search);
            return pathname === '/attendance' && (sp.get('tab') === 'leave' || sp.get('tab') === 'leaves');
          },
        },
        {
          id: 'att_adjustment',
          label: 'Bù công',
          icon: 'edit_calendar',
          path: '/attendance?tab=adjustment',
          isActive: (pathname, search) => {
            const sp = new URLSearchParams(search);
            return pathname === '/attendance' && (sp.get('tab') === 'adjustment' || sp.get('tab') === 'adjustments');
          },
        },
      ],
    },
    {
      id: 'projects',
      label: 'Tất cả dự án',
      icon: 'cell_tower',
      path: '/projects?status=all',
      reqPermission: 'VIEW_PROJECTS',
      isActive: (pathname) => pathname === '/projects',
      children: [
        {
          id: 'proj_all',
          label: 'Tất cả',
          icon: 'apps',
          path: '/projects?status=all',
          isActive: (pathname, search) => {
            const sp = new URLSearchParams(search);
            return pathname === '/projects' && (sp.get('status') === 'all' || !sp.get('status'));
          },
        },
        {
          id: 'proj_active',
          label: 'Đang triển khai',
          icon: 'play_circle',
          path: '/projects?status=active',
          isActive: (pathname, search) => {
            const sp = new URLSearchParams(search);
            return pathname === '/projects' && sp.get('status') === 'active';
          },
        },
        {
          id: 'proj_completed',
          label: 'Hoàn thành',
          icon: 'check_circle',
          path: '/projects?status=completed',
          isActive: (pathname, search) => {
            const sp = new URLSearchParams(search);
            return pathname === '/projects' && sp.get('status') === 'completed';
          },
        },
      ],
    },
    {
      id: 'tasks',
      label: 'Công việc',
      icon: 'checklist',
      path: defaultTaskPath,
      reqPermission: 'VIEW_TASKS',
      isActive: (pathname) => pathname === '/tasks-overview' || pathname === '/my-tasks' || pathname === '/task-assignment' || pathname === '/work-plan',
      children: [
        {
          id: 'task_overview',
          label: 'Tổng quan',
          icon: 'dashboard',
          path: isAdmin ? '/tasks-overview' : '/my-tasks?tab=overview',
          isActive: (pathname, search) => {
            const sp = new URLSearchParams(search);
            return pathname === '/tasks-overview' || (pathname === '/my-tasks' && sp.get('tab') === 'overview');
          },
        },
        {
          id: 'task_plan',
          label: 'Kế hoạch',
          icon: 'calendar_month',
          path: '/work-plan',
          isActive: (pathname) => pathname === '/work-plan',
        },
        {
          id: 'task_proj',
          label: 'Dự án',
          icon: 'folder_open',
          path: isAdmin ? '/task-assignment?tab=project_tasks' : '/my-tasks?category=project',
          isActive: (pathname, search) => {
            const sp = new URLSearchParams(search);
            if (isAdmin) return pathname === '/task-assignment' && (sp.get('tab') === 'project_tasks' || !sp.get('tab'));
            return pathname === '/my-tasks' && (sp.get('category') === 'project' || !sp.get('category'));
          },
        },
        {
          id: 'task_direct',
          label: 'Phát sinh',
          icon: 'bolt',
          path: isAdmin ? '/task-assignment?tab=direct' : '/my-tasks?category=direct',
          isActive: (pathname, search) => {
            const sp = new URLSearchParams(search);
            if (isAdmin) return pathname === '/task-assignment' && sp.get('tab') === 'direct';
            return pathname === '/my-tasks' && sp.get('category') === 'direct';
          },
        },
        {
          id: 'task_mine',
          label: 'Việc của tôi',
          icon: 'person',
          path: '/my-tasks?scope=assigned',
          isActive: (pathname, search) => {
            const sp = new URLSearchParams(search);
            return pathname === '/my-tasks' && (sp.get('scope') === 'assigned' || !sp.get('scope'));
          },
        },
        {
          id: 'task_related',
          label: 'Việc liên quan',
          icon: 'visibility',
          path: '/my-tasks?scope=following',
          isActive: (pathname, search) => {
            const sp = new URLSearchParams(search);
            return pathname === '/my-tasks' && (sp.get('scope') === 'following' || sp.get('scope') === 'related');
          },
        },
      ],
    },
    {
      id: 'cost_plan',
      label: 'Vật tư & Chi phí',
      icon: 'account_balance_wallet',
      path: '/cost-plan?tab=TECH',
      reqPermission: 'VIEW_FINANCE',
      isActive: (pathname) => pathname.includes('/cost-plan') || pathname === '/office-costs',
      children: [
        {
          id: 'cp_overview',
          label: 'Tổng quan chi phí',
          icon: 'dashboard',
          path: '/cost-plan?tab=OVERVIEW',
          isActive: (pathname, search) => {
            const sp = new URLSearchParams(search);
            return pathname.includes('/cost-plan') && sp.get('tab') === 'OVERVIEW';
          },
        },
        {
          id: 'cp_order',
          label: 'Đặt hàng',
          icon: 'list_alt',
          path: '/cost-plan?tab=TECH',
          isActive: (pathname, search) => {
            const sp = new URLSearchParams(search);
            return pathname.includes('/cost-plan') && (sp.get('tab') === 'TECH' || !sp.get('tab'));
          },
        },
        {
          id: 'cp_docs',
          label: 'Chứng từ',
          icon: 'description',
          path: '/cost-plan?tab=DOCS',
          isActive: (pathname, search) => {
            const sp = new URLSearchParams(search);
            return pathname.includes('/cost-plan') && sp.get('tab') === 'DOCS';
          },
        },
        {
          id: 'cp_finance',
          label: 'Thanh toán',
          icon: 'payments',
          path: '/cost-plan?tab=FINANCE',
          isActive: (pathname, search) => {
            const sp = new URLSearchParams(search);
            return pathname.includes('/cost-plan') && sp.get('tab') === 'FINANCE';
          },
        },
        {
          id: 'cp_expense',
          label: 'Sổ chi phí',
          icon: 'receipt_long',
          path: '/cost-plan?tab=EXPENSE',
          isActive: (pathname, search) => {
            const sp = new URLSearchParams(search);
            return pathname.includes('/cost-plan') && sp.get('tab') === 'EXPENSE';
          },
        },
        {
          id: 'cp_office_costs',
          label: 'Chi phí',
          icon: 'account_balance_wallet',
          path: '/office-costs?tab=overview',
          isActive: (pathname) => pathname === '/office-costs',
        },
        {
          id: 'cp_payment_req',
          label: 'Yêu cầu chi',
          icon: 'request_quote',
          path: '/cost-plan?tab=PAYMENT_REQUEST',
          isActive: (pathname, search) => {
            const sp = new URLSearchParams(search);
            return pathname.includes('/cost-plan') && sp.get('tab') === 'PAYMENT_REQUEST';
          },
        },
        {
          id: 'cp_profit',
          label: 'Hiệu quả tài chính',
          icon: 'trending_up',
          path: '/cost-plan?tab=PROFIT',
          isActive: (pathname, search) => {
            const sp = new URLSearchParams(search);
            const tab = sp.get('tab');
            return pathname.includes('/cost-plan') && (tab === 'PROFIT' || tab === 'FINANCIAL_PERFORMANCE');
          },
        },
      ],
    },
    {
      id: 'materials',
      label: 'Tổng kho',
      icon: 'warehouse',
      path: '/materials?tab=overview',
      reqPermission: 'VIEW_MATERIALS',
      isActive: (pathname) => pathname === '/materials',
      children: [
        {
          id: 'mat_overview',
          label: 'Tổng quan',
          icon: 'analytics',
          path: '/materials?tab=overview',
          isActive: (pathname, search) => {
            const sp = new URLSearchParams(search);
            return pathname === '/materials' && (sp.get('tab') === 'overview' || !sp.get('tab'));
          },
        },
        {
          id: 'mat_stock',
          label: 'Tồn kho',
          icon: 'inventory_2',
          path: '/materials?tab=stock',
          isActive: (pathname, search) => {
            const sp = new URLSearchParams(search);
            return pathname === '/materials' && sp.get('tab') === 'stock';
          },
        },
        {
          id: 'mat_import',
          label: 'Nhập kho',
          icon: 'login',
          path: '/materials?tab=import',
          isActive: (pathname, search) => {
            const sp = new URLSearchParams(search);
            return pathname === '/materials' && sp.get('tab') === 'import';
          },
        },
        {
          id: 'mat_export',
          label: 'Xuất kho',
          icon: 'logout',
          path: '/materials?tab=export',
          isActive: (pathname, search) => {
            const sp = new URLSearchParams(search);
            return pathname === '/materials' && sp.get('tab') === 'export';
          },
        },
        {
          id: 'mat_assets',
          label: 'Cấp phát tài sản',
          icon: 'badge',
          path: '/materials?tab=assets',
          isActive: (pathname, search) => {
            const sp = new URLSearchParams(search);
            return pathname === '/materials' && sp.get('tab') === 'assets';
          },
        },
      ],
    },
    {
      id: 'personnel',
      label: 'Nhân sự',
      icon: 'groups',
      path: '/personnel',
      reqPermission: 'VIEW_USERS',
      isActive: (pathname) => pathname === '/personnel',
      children: [
        {
          id: 'per_dept',
          label: 'Phòng ban',
          icon: 'corporate_fare',
          path: '/personnel?tab=department',
          isActive: (pathname, search) => {
            const sp = new URLSearchParams(search);
            return pathname === '/personnel' && sp.get('tab') === 'department';
          },
        },
        {
          id: 'per_list',
          label: 'Nhân sự',
          icon: 'person',
          path: '/personnel?tab=list',
          isActive: (pathname, search) => {
            const sp = new URLSearchParams(search);
            return pathname === '/personnel' && (sp.get('tab') === 'list' || !sp.get('tab'));
          },
        },
      ],
    },
    {
      id: 'documents',
      label: 'Quản lý hồ sơ',
      icon: 'folder_managed',
      path: '/document-tracking',
      reqPermission: 'VIEW_DOCUMENTS',
      isActive: (pathname) => pathname.includes('/document-tracking') || pathname.includes('/documents'),
      children: [
        {
          id: 'doc_overview',
          label: 'Tổng quan',
          icon: 'analytics',
          path: '/document-tracking',
          isActive: (pathname, search) => {
            const sp = new URLSearchParams(search);
            return pathname.includes('/document-tracking') && !sp.get('tab');
          },
        },
        {
          id: 'doc_unclass',
          label: 'Chưa phân loại',
          icon: 'help_outline',
          path: '/document-tracking?tab=unclassified',
          isActive: (pathname, search) => {
            const sp = new URLSearchParams(search);
            return pathname.includes('/document-tracking') && sp.get('tab') === 'unclassified';
          },
        },
        {
          id: 'doc_input',
          label: 'Hồ sơ đầu vào',
          icon: 'upload_file',
          path: '/document-tracking?tab=input',
          isActive: (pathname, search) => {
            const sp = new URLSearchParams(search);
            return pathname.includes('/document-tracking') && sp.get('tab') === 'input';
          },
        },
        {
          id: 'doc_output',
          label: 'Hồ sơ đầu ra',
          icon: 'download_for_offline',
          path: '/document-tracking?tab=output',
          isActive: (pathname, search) => {
            const sp = new URLSearchParams(search);
            return pathname.includes('/document-tracking') && sp.get('tab') === 'output';
          },
        },
      ],
    },
    {
      id: 'field_logs',
      label: 'Nhật ký hiện trường',
      icon: 'add_a_photo',
      path: '/activity-log',
      reqPermission: 'VIEW_FIELD_LOGS',
      isActive: (pathname) => pathname === '/activity-log' || pathname.includes('/field-logs'),
    },
    {
      id: 'email',
      label: 'Hộp thư',
      icon: 'mail',
      path: '/email',
      isActive: (pathname) => pathname === '/email',
    },
  ];

  return menu.filter((item) => !item.reqPermission || hasPermission(user, item.reqPermission as any));
}
