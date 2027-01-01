import React, { useState, useEffect, useRef, useMemo } from 'react';
import { NavLink, useNavigate, useLocation } from 'react-router-dom';
import { useRealtimeStore } from '../../services/realtimeStore';
import { useAuthStore, hasPermission, isSystemAdmin, isDirector } from '../../services/authStore';
import { useUIStore, isModuleAndEntitlementEnabled } from '../../services/uiStore';

import { NotificationBell } from '../common/NotificationBell';

interface SidebarProps {
  isExpanded?: boolean;
  toggleSidebar?: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({ isExpanded: isExpandedProp, toggleSidebar: toggleSidebarProp }) => {
  const projects = useRealtimeStore((state) => state.projects);
  const notifications = useRealtimeStore((state) => state.notifications);
  const engineers = useRealtimeStore((state) => state.engineers || []);
  const user = useAuthStore((state) => state.user);
  const logout = useAuthStore((state) => state.logout);
  const { 
    appThemeMode,
    sidebarHoverToExpand, 
    sidebarShowToggleButton, 
    isSidebarExpanded, 
    isSidebarHovered, 
    companyName,
    companySlogan,
    companyLogo,
    navigationConfig,
    platformEntitlements,
    platformEntitlementMap,
    setIsSidebarHovered, 
    toggleSidebarExpanded 
  } = useUIStore();
  
  const location = useLocation();
  const match = location.pathname.match(/^\/projects\/([^\/]+)/);
  const currentProjectId = match && match[1] !== 'new' ? match[1] : null;
  const currentProject = projects.find(p => p.id === currentProjectId || p.code === currentProjectId);

  
  const isMobileDrawerOpen = useUIStore((state) => state.isMobileDrawerOpen);
  const setIsMobileDrawerOpen = useUIStore((state) => state.setIsMobileDrawerOpen);
  
  const isExpanded = isExpandedProp !== undefined 
    ? isExpandedProp 
    : (isSidebarExpanded || isSidebarHovered);
  const toggleSidebar = toggleSidebarProp || toggleSidebarExpanded;
  const navigate = useNavigate();
  const isSystemAdminUser = isSystemAdmin(user);
  const isDirectorUser = isDirector(user);
  const isAdmin = isDirectorUser || isSystemAdminUser || user?.role === 'pm' || hasPermission(user, 'ASSIGN_TASKS');
  const defaultTaskPath = '/tasks-overview';
  const sidebarRef = useRef<HTMLElement>(null);

  // Avatar người dùng hiện tại (nếu có cập nhật thì lấy, chưa cập nhật thì fallback sang icon mặc định)
  const currentEngineer = useMemo(() => {
    if (!user) return null;
    return engineers.find(e => 
      e.id === user.id ||
      (user.username && e.username === user.username) ||
      (user.name && e.name?.trim().toLowerCase() === user.name.trim().toLowerCase()) ||
      (user.email && e.email === user.email) ||
      (user.phone && e.phone === user.phone)
    );
  }, [engineers, user]);

  const userAvatarUrl = (user as any)?.avatar || (user as any)?.avatarUrl || (currentEngineer as any)?.avatar || (currentEngineer as any)?.avatarUrl || null;
  const [avatarLoadFailed, setAvatarLoadFailed] = useState(false);

  useEffect(() => {
    setAvatarLoadFailed(false);
  }, [userAvatarUrl]);

  const activeCompanyName = companyName?.trim() || 'TITSMART';
  const activeCompanySlogan = companySlogan?.trim() || 'Project Manager';
  const activeCompanyLogo = companyLogo || './logo.png';

  // Tự động co giãn cỡ chữ theo độ dài để hiển thị trọn vẹn không bị cắt ba chấm
  const nameLength = activeCompanyName.length;
  const sloganLength = activeCompanySlogan.length;

  const nameFontSizeClass =
    nameLength > 24
      ? 'text-[11px]'
      : nameLength > 18
      ? 'text-[11px]'
      : nameLength > 12
      ? 'text-[12px]'
      : nameLength > 8
      ? 'text-[13px]'
      : 'text-[15px]';

  const sloganFontSizeClass =
    sloganLength > 26
      ? 'text-[11px] tracking-normal'
      : sloganLength > 18
      ? 'text-[11px] tracking-normal'
      : sloganLength > 13
      ? 'text-[11px] tracking-wider'
      : 'text-[11px] tracking-wider';

  const handleLogout = async () => {
    try {
      await logout();
    } finally {
      navigate('/login', { replace: true });
    }
  };

  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [openSubMenus, setOpenSubMenus] = useState<Record<string, boolean>>({
    'Công việc': true,
    'Công và lương': true,
    'Chấm công': true,
    'Tất cả dự án': true,
    'Tổng kho': true,
    'Vật tư & Chi phí': true,
    'Kho Dự án': true
  });

  const toggleSubMenu = (label: string) => {
    setOpenSubMenus(prev => ({
      ...prev,
      [label]: prev[label] === undefined ? false : !prev[label]
    }));
  };

  useEffect(() => {
    if (location.pathname === '/task-assignment' || location.pathname === '/my-tasks' || location.pathname === '/work-plan') {
      setOpenSubMenus(prev => ({ ...prev, 'Công việc': true }));
    }
    if (location.pathname === '/attendance') {
      setOpenSubMenus(prev => ({ ...prev, 'Công và lương': true, 'Chấm công': true }));
    }
    if (location.pathname === '/projects') {
      setOpenSubMenus(prev => ({ ...prev, 'Tất cả dự án': true }));
    }
    if (location.pathname === '/materials') {
      setOpenSubMenus(prev => ({ ...prev, 'Tổng kho': true }));
    }
    if (location.pathname.includes('/cost-plan')) {
      setOpenSubMenus(prev => ({ ...prev, 'Vật tư & Chi phí': true }));
    }
    if (location.pathname.includes('/inventory')) {
      setOpenSubMenus(prev => ({ ...prev, 'Kho Dự án': true }));
    }
    if (location.pathname.includes('/document-tracking') || location.pathname.includes('/documents')) {
      setOpenSubMenus(prev => ({ ...prev, 'Quản lý hồ sơ': true, 'Hồ sơ': true }));
    }
  }, [location.pathname]);

  const toggleGroup = (title: string) => {
    setCollapsedGroups(prev => ({
      ...prev,
      [title]: !prev[title]
    }));
  };

  const navGroups = React.useMemo(() => {
    const modOn = (mKey: string, subKey?: string) =>
      isModuleAndEntitlementEnabled(navigationConfig, platformEntitlements, platformEntitlementMap, mKey, subKey);

    // Đối với Admin hệ thống kỹ thuật: Hợp nhất toàn bộ 17 mục của Admin Console vào 1 Sidebar duy nhất
    if (isSystemAdminUser) {
      const makeAdminItem = (label: string, tabKey: string, icon: string) => ({
        label,
        path: tabKey === 'overview' ? '/admin' : `/admin?tab=${tabKey}`,
        icon,
        isActive: (pathname: string, search: string) => {
          if (pathname !== '/admin') return false;
          const t = new URLSearchParams(search).get('tab');
          return tabKey === 'overview' ? (!t || t === 'overview') : t === tabKey;
        },
      });

      return [
        {
          title: 'Thiết lập cốt lõi',
          collapsible: false,
          items: [
            makeAdminItem('Tổng quan Thiết lập', 'overview', 'admin_panel_settings'),
            makeAdminItem('Bật/Tắt Module & Tab', 'modules', 'view_module'),
            makeAdminItem('Tài khoản Người dùng', 'users', 'manage_accounts'),
            makeAdminItem('Ma trận Phân quyền', 'roles', 'verified_user'),
          ],
        },
        {
          title: 'Cấu hình Doanh nghiệp',
          collapsible: false,
          items: [
            makeAdminItem('Công ty & Thương hiệu', 'app_company', 'domain'),
            makeAdminItem('Phòng ban & Cấp bậc', 'app_org_roles', 'groups'),
            makeAdminItem('Danh mục dùng chung', 'catalog', 'category'),
            makeAdminItem('Quy trình phê duyệt', 'app_approvals', 'approval'),
            makeAdminItem('Thông số Chấm công', 'app_attendance', 'fingerprint'),
            makeAdminItem('Thông số Tài chính', 'app_finance', 'account_balance_wallet'),
            makeAdminItem('Thông số Kho VT', 'app_inventory', 'inventory_2'),
            makeAdminItem('Thông số Hồ sơ', 'app_documents', 'folder_open'),
            makeAdminItem('Thông số Dự án', 'app_projects', 'assignment'),
          ],
        },
        {
          title: 'Giám sát & Dữ liệu',
          collapsible: false,
          items: [
            makeAdminItem('Nhật ký Audit Log', 'app_audit', 'history'),
            makeAdminItem('Sao lưu / Xuất dữ liệu', 'app_backup', 'download'),
            makeAdminItem('Đồng bộ dữ liệu', 'app_sync', 'cloud_sync'),
            makeAdminItem('Tích hợp & Email', 'app_integrations', 'extension'),
          ],
        },
      ];
    }

    if (currentProject) {
      const costPlanSubItems = [
        ...(modOn('finance', 'OVERVIEW') ? [{
          label: 'Tổng quan chi phí',
          path: `/projects/${currentProject.id}/cost-plan?tab=OVERVIEW`,
          icon: 'dashboard',
          isActive: (pathname: string, search: string) => {
            if (!pathname.includes('/cost-plan')) return false;
            const sp = new URLSearchParams(search);
            return sp.get('tab') === 'OVERVIEW';
          }
        }] : []),
        ...(user?.role !== 'engineer' && modOn('finance', 'PROFIT') ? [
          {
            label: 'Hiệu quả tài chính',
            path: `/projects/${currentProject.id}/cost-plan?tab=PROFIT`,
            icon: 'trending_up',
            isActive: (pathname: string, search: string) => {
              if (!pathname.includes('/cost-plan')) return false;
              const sp = new URLSearchParams(search);
              const tab = sp.get('tab');
              return tab === 'PROFIT' || tab === 'FINANCIAL_PERFORMANCE';
            }
          }
        ] : []),
        ...(modOn('finance', 'TECH') ? [{
          label: 'Đặt hàng',
          path: `/projects/${currentProject.id}/cost-plan?tab=TECH`,
          icon: 'list_alt',
          isActive: (pathname: string, search: string) => {
            if (!pathname.includes('/cost-plan')) return false;
            const sp = new URLSearchParams(search);
            const tab = sp.get('tab');
            return !tab || tab === 'TECH';
          }
        }] : []),
        ...(modOn('finance', 'DOCS') ? [{
          label: 'Chứng từ',
          path: `/projects/${currentProject.id}/cost-plan?tab=DOCS`,
          icon: 'description',
          isActive: (pathname: string, search: string) => {
            if (!pathname.includes('/cost-plan')) return false;
            const sp = new URLSearchParams(search);
            return sp.get('tab') === 'DOCS';
          }
        }] : []),
        ...(user?.role !== 'engineer' ? [
          ...(modOn('finance', 'FINANCE') ? [{
            label: 'Thanh toán',
            path: `/projects/${currentProject.id}/cost-plan?tab=FINANCE`,
            icon: 'payments',
            isActive: (pathname: string, search: string) => {
              if (!pathname.includes('/cost-plan')) return false;
              const sp = new URLSearchParams(search);
              return sp.get('tab') === 'FINANCE';
            }
          }] : []),
          ...(modOn('finance', 'EXPENSE') ? [{
            label: 'Chi phí',
            path: `/projects/${currentProject.id}/cost-plan?tab=EXPENSE`,
            icon: 'receipt_long',
            isActive: (pathname: string, search: string) => {
              if (!pathname.includes('/cost-plan')) return false;
              const sp = new URLSearchParams(search);
              const tab = sp.get('tab');
              return tab === 'EXPENSE' || tab === 'PAYMENT_REQUEST';
            }
          }] : [])
        ] : modOn('finance', 'EXPENSE') ? [
          {
            label: 'Chi phí',
            path: `/projects/${currentProject.id}/cost-plan?tab=EXPENSE`,
            icon: 'receipt_long',
            isActive: (pathname: string, search: string) => {
              if (!pathname.includes('/cost-plan')) return false;
              const sp = new URLSearchParams(search);
              const tab = sp.get('tab');
              return tab === 'EXPENSE' || tab === 'PAYMENT_REQUEST';
            },
            children: [
              {
                label: 'Sổ chi phí',
                path: `/projects/${currentProject.id}/cost-plan?tab=EXPENSE`,
                icon: 'receipt_long',
                isActive: (pathname: string, search: string) => {
                  if (!pathname.includes('/cost-plan')) return false;
                  const sp = new URLSearchParams(search);
                  return sp.get('tab') === 'EXPENSE';
                }
              }
            ]
          }
        ] : [])
      ];

      const inventorySubItems = [
        ...(modOn('materials', 'TRANSACTIONS') ? [{
          label: 'Nhập / Xuất kho',
          path: `/projects/${currentProject.id}/inventory?tab=transactions`,
          icon: 'swap_horiz',
          isActive: (pathname: string, search: string) => {
            if (!pathname.includes('/inventory')) return false;
            const sp = new URLSearchParams(search);
            const t = sp.get('tab');
            return t === 'transactions' || t === 'import' || t === 'export';
          }
        }] : []),
        ...(modOn('materials', 'ASSETS') ? [{
          label: 'Cấp phát tài sản',
          path: `/projects/${currentProject.id}/inventory?tab=assets`,
          icon: 'badge',
          isActive: (pathname: string, search: string) => {
            if (!pathname.includes('/inventory')) return false;
            const sp = new URLSearchParams(search);
            return sp.get('tab') === 'assets';
          }
        }] : [])
      ];

      const baseProjectItems = [
          ...(modOn('projects', 'overview') ? [{ label: 'Tổng quan', path: `/projects/${currentProject.id}/overview`, icon: 'dashboard', req: 'VIEW_PROJECTS' }] : []),
          ...(modOn('projects', 'plan') ? [{ label: 'Kế hoạch', path: `/projects/${currentProject.id}/plan`, icon: 'calendar_month', req: 'VIEW_TASKS' }] : []),
          ...(modOn('projects', 'tasks') ? [{ label: 'Tiến độ', path: `/projects/${currentProject.id}/tasks`, icon: 'fact_check', req: 'VIEW_TASKS' }] : []),
          ...(modOn('projects', 'cost-plan') && modOn('finance') ? [{ 
            label: 'Vật tư & Chi phí', 
            path: `/projects/${currentProject.id}/cost-plan?tab=TECH`, 
            icon: 'account_balance_wallet', 
            req: 'VIEW_FINANCE',
            children: costPlanSubItems
          }] : []),
          ...(modOn('projects', 'documents') && modOn('documents') ? [{ 
            label: 'Hồ sơ', 
            path: `/projects/${currentProject.id}/documents`, 
            icon: 'file_present', 
            req: 'VIEW_DOCUMENTS',
            children: [
              {
                label: 'Chưa phân loại',
                path: `/projects/${currentProject.id}/documents?tab=unclassified`,
                icon: 'help_outline',
                isActive: (pathname: string, search: string) => {
                  const sp = new URLSearchParams(search);
                  return pathname.includes('/documents') && sp.get('tab') === 'unclassified';
                }
              },
              {
                label: 'Hồ sơ đầu vào',
                path: `/projects/${currentProject.id}/documents?tab=input`,
                icon: 'upload_file',
                isActive: (pathname: string, search: string) => {
                  const sp = new URLSearchParams(search);
                  return pathname.includes('/documents') && sp.get('tab') === 'input';
                }
              },
              {
                label: 'Hồ sơ đầu ra',
                path: `/projects/${currentProject.id}/documents?tab=output`,
                icon: 'download_for_offline',
                isActive: (pathname: string, search: string) => {
                  const sp = new URLSearchParams(search);
                  return pathname.includes('/documents') && sp.get('tab') === 'output';
                }
              }
            ]
          }] : []),
          ...(modOn('projects', 'diagram') ? [{ label: 'Thư viện', path: `/projects/${currentProject.id}/diagram`, icon: 'photo_library', req: 'VIEW_PROJECT_DIAGRAM' }] : []),
          ...(modOn('projects', 'inventory') && modOn('materials') ? [{ 
            label: 'Kho Dự án', 
            path: `/projects/${currentProject.id}/inventory?tab=overview`, 
            icon: 'inventory_2', 
            req: 'VIEW_MATERIALS',
            children: inventorySubItems
          }] : []),
          ...(modOn('projects', 'field-logs') ? [{ label: 'Hiện trường', path: `/projects/${currentProject.id}/field-logs`, icon: 'add_a_photo', req: 'VIEW_FIELD_LOGS' }] : [])
        ];

      const projectItems = baseProjectItems.filter(item => hasPermission(user, item.req as any));

      return [
        {
          title: currentProject.name,
          collapsible: false,
          backPath: hasPermission(user, 'VIEW_PROJECTS') ? '/projects' : undefined,
          backLabel: 'Tất cả dự án',
          items: projectItems
        }
      ].filter(group => group.items.length > 0);
    }

    const projectSubItems = [
      {
        label: 'Tất cả',
        path: '/projects?status=all',
        icon: 'apps',
        isActive: (pathname: string, search: string) => {
          const sp = new URLSearchParams(search);
          return pathname === '/projects' && (sp.get('status') === 'all' || !sp.get('status'));
        }
      },
      {
        label: 'Đang triển khai',
        path: '/projects?status=active',
        icon: 'play_circle',
        isActive: (pathname: string, search: string) => {
          const sp = new URLSearchParams(search);
          return pathname === '/projects' && sp.get('status') === 'active';
        }
      },
      {
        label: 'Hoàn thành',
        path: '/projects?status=completed',
        icon: 'check_circle',
        isActive: (pathname: string, search: string) => {
          const sp = new URLSearchParams(search);
          return pathname === '/projects' && sp.get('status') === 'completed';
        }
      }
    ];

    const taskSubItems = [
      {
        label: 'Tổng quan',
        path: '/tasks-overview',
        icon: 'dashboard',
        isActive: (pathname: string) => pathname === '/tasks-overview'
      },
      {
        label: 'Kế hoạch',
        path: '/work-plan',
        icon: 'calendar_month',
        isActive: (pathname: string) => pathname === '/work-plan'
      },
      {
        label: 'Dự án',
        path: isAdmin ? '/task-assignment?tab=project_tasks' : '/my-tasks?category=project',
        icon: 'folder_open',
        dividerBefore: true,
        isActive: (pathname: string, search: string) => {
          const sp = new URLSearchParams(search);
          if (isAdmin) {
            return pathname === '/task-assignment' && (sp.get('tab') === 'project_tasks' || sp.get('tab') === 'unassigned' || !sp.get('tab'));
          }
          return pathname === '/my-tasks' && (sp.get('category') === 'project' || !sp.get('category'));
        }
      },
      {
        label: 'Phát sinh',
        path: isAdmin ? '/task-assignment?tab=direct' : '/my-tasks?category=direct',
        icon: 'bolt',
        isActive: (pathname: string, search: string) => {
          const sp = new URLSearchParams(search);
          if (isAdmin) {
            return pathname === '/task-assignment' && sp.get('tab') === 'direct';
          }
          return pathname === '/my-tasks' && sp.get('category') === 'direct';
        }
      },
      ...(isAdmin ? [{
        label: 'Việc của tôi',
        path: '/my-tasks?scope=assigned',
        icon: 'person',
        dividerBefore: true,
        isActive: (pathname: string, search: string) => {
          const sp = new URLSearchParams(search);
          return pathname === '/my-tasks' && (sp.get('scope') === 'assigned' || !sp.get('scope'));
        }
      },
      {
        label: 'Việc liên quan',
        path: '/my-tasks?scope=following',
        icon: 'visibility',
        isActive: (pathname: string, search: string) => {
          const sp = new URLSearchParams(search);
          return pathname === '/my-tasks' && (sp.get('scope') === 'following' || sp.get('scope') === 'related');
        }
      }] : [
      {
        label: 'Việc liên quan',
        path: '/my-tasks?scope=following',
        icon: 'visibility',
        dividerBefore: true,
        isActive: (pathname: string, search: string) => {
          const sp = new URLSearchParams(search);
          return pathname === '/my-tasks' && (sp.get('scope') === 'following' || sp.get('scope') === 'related');
        }
      }
      ])
    ];

    const attendanceSubItems = [
      {
        label: 'Tổng quan',
        path: '/attendance?tab=overview',
        icon: 'dashboard',
        isActive: (pathname: string, search: string) => {
          const sp = new URLSearchParams(search);
          return pathname === '/attendance' && sp.get('tab') === 'overview';
        }
      },
      {
        label: 'Bảng chấm công',
        path: '/attendance?tab=attendance&sub=timesheet',
        icon: 'calendar_month',
        dividerBefore: true,
        isActive: (pathname: string, search: string) => {
          const sp = new URLSearchParams(search);
          const tab = sp.get('tab');
          const sub = sp.get('sub');
          return pathname === '/attendance' && (tab === 'attendance' || tab === 'payroll' || tab === 'salary' || !tab) && sub !== 'logs';
        }
      },
      {
        label: 'Nhật ký vào/ra',
        path: '/attendance?tab=attendance&sub=logs',
        icon: 'fingerprint',
        isActive: (pathname: string, search: string) => {
          const sp = new URLSearchParams(search);
          return pathname === '/attendance' && sp.get('tab') === 'attendance' && sp.get('sub') === 'logs';
        }
      },
      {
        label: 'Xin nghỉ',
        path: '/attendance?tab=leave',
        icon: 'event_busy',
        isActive: (pathname: string, search: string) => {
          const sp = new URLSearchParams(search);
          return pathname === '/attendance' && (sp.get('tab') === 'leave' || sp.get('tab') === 'leaves');
        }
      },
      {
        label: 'Bù công',
        path: '/attendance?tab=adjustment',
        icon: 'edit_calendar',
        isActive: (pathname: string, search: string) => {
          const sp = new URLSearchParams(search);
          return pathname === '/attendance' && (sp.get('tab') === 'adjustment' || sp.get('tab') === 'adjustments' || sp.get('tab') === 'cham-cong-bu');
        }
      }
    ];

    const materialSubItems = [
      {
        label: 'Tổng quan',
        path: '/materials?tab=overview',
        icon: 'dashboard',
        isActive: (pathname: string, search: string) => {
          const sp = new URLSearchParams(search);
          const t = sp.get('tab');
          return pathname === '/materials' && (!t || t === 'overview');
        }
      },
      {
        label: 'Nhập / Xuất kho',
        path: '/materials?tab=transactions',
        icon: 'swap_horiz',
        dividerBefore: true,
        isActive: (pathname: string, search: string) => {
          const sp = new URLSearchParams(search);
          const t = sp.get('tab');
          return pathname === '/materials' && (t === 'transactions' || t === 'import' || t === 'export');
        }
      },
      {
        label: 'Cấp phát tài sản',
        path: '/materials?tab=assets',
        icon: 'badge',
        isActive: (pathname: string, search: string) => {
          const sp = new URLSearchParams(search);
          return pathname === '/materials' && (sp.get('tab') === 'assets' || sp.get('tab') === 'custody');
        }
      }
    ];

    const documentSubItems = [
      {
        label: 'Tổng quan',
        path: '/document-tracking',
        icon: 'dashboard',
        isActive: (pathname: string, search: string) => {
          const sp = new URLSearchParams(search);
          const t = sp.get('tab');
          return pathname === '/document-tracking' && (!t || t === 'overview');
        }
      },
      {
        label: 'Chưa phân loại',
        path: '/document-tracking?tab=unclassified',
        icon: 'help_outline',
        dividerBefore: true,
        isActive: (pathname: string, search: string) => {
          const sp = new URLSearchParams(search);
          return pathname === '/document-tracking' && sp.get('tab') === 'unclassified';
        }
      },
      {
        label: 'Hồ sơ đầu vào',
        path: '/document-tracking?tab=input',
        icon: 'upload_file',
        isActive: (pathname: string, search: string) => {
          const sp = new URLSearchParams(search);
          return pathname === '/document-tracking' && sp.get('tab') === 'input';
        }
      },
      {
        label: 'Hồ sơ đầu ra',
        path: '/document-tracking?tab=output',
        icon: 'download_for_offline',
        isActive: (pathname: string, search: string) => {
          const sp = new URLSearchParams(search);
          return pathname === '/document-tracking' && sp.get('tab') === 'output';
        }
      }
    ];

    const personnelSubItems = [
      {
        label: 'Tổng quan',
        path: '/personnel',
        icon: 'dashboard',
        isActive: (pathname: string, search: string) => {
          const sp = new URLSearchParams(search);
          const tab = sp.get('tab');
          return pathname === '/personnel' && (!tab || tab === 'overview');
        }
      },
      {
        label: 'Phòng ban',
        path: '/personnel?tab=department',
        icon: 'corporate_fare',
        dividerBefore: true,
        isActive: (pathname: string, search: string) => {
          const sp = new URLSearchParams(search);
          return pathname === '/personnel' && sp.get('tab') === 'department';
        }
      },
      {
        label: 'Nhân sự',
        path: '/personnel?tab=list',
        icon: 'person',
        isActive: (pathname: string, search: string) => {
          const sp = new URLSearchParams(search);
          return pathname === '/personnel' && (sp.get('tab') === 'list' || sp.get('tab') === 'personnel');
        }
      }
    ];

    const mainItems = [
      ...(modOn('dashboard') ? [{ label: 'Tổng quan', path: '/dashboard', icon: 'analytics', req: 'VIEW_PROJECTS' }] : []),
      ...(modOn('projects') ? [{ 
        label: 'Tất cả dự án', 
        path: '/projects?status=all', 
        icon: 'cell_tower', 
        req: 'VIEW_PROJECTS',
        children: projectSubItems
      }] : []),
      ...(modOn('tasks') ? [{ 
        label: 'Công việc', 
        path: defaultTaskPath, 
        icon: 'checklist', 
        req: 'VIEW_TASKS',
        children: taskSubItems.filter((sub) => {
          if (sub.path === '/tasks-overview') return modOn('tasks', 'tasks-overview');
          if (sub.path === '/work-plan') return modOn('tasks', 'work-plan');
          return true;
        })
      }] : []),
      ...(modOn('documents') ? [{ 
        label: 'Quản lý hồ sơ', 
        path: '/document-tracking', 
        icon: 'folder_managed', 
        req: 'VIEW_DOCUMENTS',
        children: documentSubItems
      }] : []),
      ...(modOn('finance', 'EXPENSE') ? [{
        label: 'Chi phí',
        path: '/office-costs?tab=overview',
        icon: 'account_balance_wallet',
        children: [
          {
            label: 'Tổng quan',
            path: '/office-costs?tab=overview',
            icon: 'dashboard',
            isActive: (pathname: string, search: string) => {
              const sp = new URLSearchParams(search);
              const t = sp.get('tab');
              return pathname === '/office-costs' && (!t || t === 'overview');
            }
          },
          {
            label: 'Sổ chi phí',
            path: '/office-costs?tab=expenses',
            icon: 'receipt_long',
            dividerBefore: true,
            isActive: (pathname: string, search: string) => {
              const sp = new URLSearchParams(search);
              return pathname === '/office-costs' && sp.get('tab') === 'expenses';
            }
          },
          {
            label: 'Phiếu & Quỹ',
            path: '/office-costs?tab=requests',
            icon: 'payments',
            isActive: (pathname: string, search: string) => {
              const sp = new URLSearchParams(search);
              return pathname === '/office-costs' && sp.get('tab') === 'requests';
            }
          }
        ]
      }] : []),
      ...(modOn('materials') ? [{ 
        label: 'Tổng kho', 
        path: '/materials?tab=overview', 
        icon: 'warehouse', 
        req: 'VIEW_MATERIALS',
        children: materialSubItems.filter((sub) => {
          if (sub.path.includes('transactions')) return modOn('materials', 'TRANSACTIONS');
          if (sub.path.includes('assets')) return modOn('materials', 'ASSETS');
          return true;
        })
      }] : []),
      ...(modOn('hr') && (modOn('hr', 'attendance_gps') || modOn('hr', 'leave_adjustment') || modOn('hr', 'payroll')) ? [{ 
        label: 'Công và lương', 
        path: '/attendance?tab=overview', 
        icon: 'schedule', 
        req: 'VIEW_TASKS',
        children: attendanceSubItems.filter((sub) => {
          if (sub.path.includes('tab=leave') || sub.path.includes('tab=adjustment')) return modOn('hr', 'leave_adjustment');
          return modOn('hr', 'attendance_gps') || modOn('hr', 'payroll');
        })
      }] : []),
      ...(modOn('collaboration', 'email') ? [{ 
        label: 'Hộp thư', 
        path: '/email', 
        icon: 'mail',
      }] : []),
      ...(modOn('hr', 'personnel') ? [{ 
        label: 'Tổ chức', 
        path: '/personnel', 
        icon: 'groups', 
        req: 'VIEW_USERS',
        children: personnelSubItems
      }] : [])
    ];

    return [{
      title: '',
      collapsible: false,
      items: mainItems.filter(item => !item.req || hasPermission(user, item.req as any))
    }].filter(group => group.items.length > 0);
  }, [currentProject?.id, currentProject?.name, user, defaultTaskPath, isSystemAdminUser, navigationConfig, platformEntitlements, platformEntitlementMap]);

  return (
    <>
      <aside 
        ref={sidebarRef} 
        onMouseEnter={() => {
          if (typeof window !== 'undefined' && window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
            setIsSidebarHovered(true);
          }
        }}
        onMouseLeave={() => {
          if (typeof window !== 'undefined' && window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
            setIsSidebarHovered(false);
          }
        }}
        className={`${appThemeMode === 'ops_erp' && !isSystemAdminUser ? 'hidden' : 'hidden md:flex'} fixed left-0 top-0 h-[100dvh] transition-[width,box-shadow] duration-200 ease-out will-change-[width] flex-col border-r ${isSystemAdminUser ? 'border-[#D4D4D8]' : 'border-slate-200'} bg-white z-[100] ${
          !isSidebarExpanded && isSidebarHovered ? 'shadow-[4px_0_24px_rgba(0,0,0,0.18)]' : 'shadow-[0_0_15px_rgba(0,0,0,0.05)]'
        } overflow-x-hidden ${isExpanded ? (isSystemAdminUser ? 'w-[228px]' : 'w-[185px]') : 'w-[56px]'}`}
      >
        <div className="relative h-12 px-2 flex items-center border-b border-slate-100 min-w-0 flex-shrink-0">
          <div className="flex-1 flex items-center min-w-0 px-1">
            <div 
              className={`relative w-8 h-8 flex items-center justify-center flex-shrink-0 ${sidebarShowToggleButton ? 'cursor-pointer group/logo' : ''}`}
              onClick={() => sidebarShowToggleButton && toggleSidebar && toggleSidebar()}
              title={sidebarShowToggleButton ? "Ghim / Bỏ ghim thanh menu" : ""}
            >
              <img 
                src={activeCompanyLogo} 
                alt={activeCompanyName} 
                className={`w-6 h-6 object-contain rounded-md transition-opacity duration-200 ${sidebarShowToggleButton ? 'group-hover/logo:opacity-0' : ''}`} 
              />
              {sidebarShowToggleButton && (
                <div className="absolute inset-0 bg-slate-100 rounded-lg flex items-center justify-center opacity-0 group-hover/logo:opacity-100 transition-all text-slate-500 hover:text-primary hover:bg-slate-200">
                  <span className="material-symbols-outlined text-[18px] transform -scale-x-100">view_sidebar</span>
                </div>
              )}
            </div>
            
            <div className={`min-w-0 flex-1 flex flex-col justify-center ml-2.5 transition-opacity duration-200 overflow-hidden ${isExpanded ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}>
              <h1 className={`font-extrabold ${nameFontSizeClass} ${isSystemAdminUser ? 'text-[#18181B]' : 'text-[#002060]'} leading-tight tracking-tight`} title={activeCompanyName}>
                {activeCompanyName}
              </h1>
              <p className={`${sloganFontSizeClass} ${isSystemAdminUser ? 'text-[#52525B]' : 'text-slate-500'} font-bold uppercase mt-0.5 leading-none`} title={activeCompanySlogan}>
                {activeCompanySlogan}
              </p>
            </div>
          </div>
        </div>

        <nav className="flex-1 w-full px-2 mt-3 pb-4 space-y-3 overflow-y-auto overflow-x-hidden custom-scrollbar">
          {navGroups.map((group, index) => (
            <div key={group.title || index} className="space-y-1">
              {group.title && (
                <div
                  className={`flex items-center justify-between mb-2 select-none px-1 transition-opacity duration-200 ${isExpanded ? 'opacity-100' : 'opacity-0 pointer-events-none'} ${group.collapsible !== false ? 'cursor-pointer hover:text-primary' : ''}`}
                  onClick={() => group.collapsible !== false && toggleGroup(group.title)}
                >
                  <div className="flex items-center gap-1.5 min-w-0 flex-1">
                    {(group as any).backPath && (
                      <NavLink
                        to={(group as any).backPath}
                        title={(group as any).backLabel || 'Quay lại'}
                        onClick={(e) => e.stopPropagation()}
                        className="w-5 h-5 rounded flex items-center justify-center text-slate-500 hover:text-primary hover:bg-blue-50 transition-colors shrink-0"
                      >
                        <span className="material-symbols-outlined text-[15px] font-bold">arrow_back</span>
                      </NavLink>
                    )}
                    <h3 className={`text-[11px] font-black uppercase tracking-wider truncate ${(group as any).backPath ? 'text-slate-800' : (group.collapsible !== false ? 'text-slate-500 hover:text-primary' : 'text-slate-700')}`}>
                      {group.title}
                    </h3>
                  </div>
                  {group.collapsible !== false && (
                    <span className="material-symbols-outlined text-[14px] text-slate-500 shrink-0">
                      {collapsedGroups[group.title] ? 'expand_more' : 'expand_less'}
                    </span>
                  )}
                </div>
              )}

              <div className={`space-y-1 transition-all duration-200 ${group.collapsible !== false && collapsedGroups[group.title] && isExpanded ? 'max-h-0 opacity-0 overflow-hidden' : 'opacity-100'}`}>
                {group.items.map((item: any) => {
                  const hasChildren = Array.isArray(item.children) && item.children.length > 0;
                  const isTaskSection = (item.label === 'Công việc' || item.path.includes('task')) &&
                    (location.pathname === '/tasks-overview' || location.pathname === '/task-assignment' || location.pathname === '/my-tasks' || location.pathname === '/work-plan');
                  const isAttendanceSection = (item.label === 'Công và lương' || item.label === 'Chấm công') && location.pathname === '/attendance';
                  const isProjectsSection = item.label === 'Tất cả dự án' && location.pathname === '/projects';
                  const isMaterialsSection = item.label === 'Tổng kho' && location.pathname === '/materials';
                  const isCostPlanSection = (item.label === 'Vật tư & Chi phí' || item.path.includes('/cost-plan')) && location.pathname.includes('/cost-plan');
                  const isInventorySection = (item.label === 'Kho Dự án' || item.path.includes('/inventory')) && location.pathname.includes('/inventory');
                  const isPlanSection = (item.label === 'Kế hoạch' || item.path.includes('/plan')) && location.pathname.includes('/plan');
                  const isDocumentSection = (item.label === 'Quản lý hồ sơ' || item.label === 'Hồ sơ' || item.path.includes('/document-tracking') || item.path.includes('/documents')) && (location.pathname.includes('/document-tracking') || location.pathname.includes('/documents'));
                  const isPersonnelSection = (item.label === 'Nhân sự' || item.path.includes('/personnel')) && location.pathname.includes('/personnel');
                  const isParentActive = isTaskSection || isAttendanceSection || isProjectsSection || isMaterialsSection || isCostPlanSection || isInventorySection || isPlanSection || isDocumentSection || isPersonnelSection;
                  const isSubOpen = openSubMenus[item.label] ?? true;
                  
                  return (
                    <div key={item.path} className="space-y-0.5">
                      <div className="relative flex items-center">
                        <NavLink
                          to={item.path}
                          end={item.path === '/'}
                          aria-expanded={hasChildren ? isSubOpen : undefined}
                          aria-haspopup={hasChildren ? 'true' : undefined}
                          title={!isExpanded ? item.label : undefined}
                          onClick={() => {
                            if (hasChildren) {
                              if (item.label === 'Công việc') {
                                if (location.pathname === '/tasks-overview') {
                                  toggleSubMenu(item.label);
                                } else {
                                  setOpenSubMenus(prev => ({ ...prev, [item.label]: true }));
                                }
                                return;
                              }
                              if (item.label === 'Quản lý hồ sơ') {
                                const sp = new URLSearchParams(location.search);
                                const t = sp.get('tab');
                                if (location.pathname === '/document-tracking' && (!t || t === 'overview')) {
                                  toggleSubMenu(item.label);
                                } else {
                                  setOpenSubMenus(prev => ({ ...prev, [item.label]: true }));
                                }
                                return;
                              }
                              if (item.label === 'Tổng kho') {
                                const sp = new URLSearchParams(location.search);
                                const t = sp.get('tab');
                                if (location.pathname === '/materials' && (!t || t === 'overview')) {
                                  toggleSubMenu(item.label);
                                } else {
                                  setOpenSubMenus(prev => ({ ...prev, [item.label]: true }));
                                }
                                return;
                              }
                              if (item.label === 'Công và lương') {
                                const sp = new URLSearchParams(location.search);
                                if (location.pathname === '/attendance' && sp.get('tab') === 'overview') {
                                  toggleSubMenu(item.label);
                                } else {
                                  setOpenSubMenus(prev => ({ ...prev, [item.label]: true }));
                                }
                                return;
                              }
                              if (item.label === 'Tổ chức') {
                                const sp = new URLSearchParams(location.search);
                                const t = sp.get('tab');
                                if (location.pathname === '/personnel' && (!t || t === 'overview')) {
                                  toggleSubMenu(item.label);
                                } else {
                                  setOpenSubMenus(prev => ({ ...prev, [item.label]: true }));
                                }
                                return;
                              }
                              if (isParentActive) {
                                toggleSubMenu(item.label);
                              } else {
                                setOpenSubMenus(prev => ({ ...prev, [item.label]: true }));
                              }
                            }
                          }}
                          className={
                            item.isActive
                              ? (() => {
                                  const itemIsActive = item.isActive(location.pathname, location.search);
                                  return `flex items-center rounded-none ${isSystemAdminUser ? 'border-l-2 h-9' : 'border-l-[3px] h-10'} text-xs transition-colors overflow-hidden whitespace-nowrap w-full px-1 gap-2 cursor-pointer select-none ${
                                    itemIsActive
                                      ? isSystemAdminUser
                                        ? 'border-l-[#932616] text-[#932616] bg-[#F9FAFB] font-bold'
                                        : 'border-l-[#002060] text-[#002060] bg-blue-50/90 font-bold'
                                      : isSystemAdminUser
                                        ? 'border-l-transparent text-[#52525B] hover:bg-[#F3F4F6] hover:text-[#18181B] font-medium'
                                        : 'border-l-transparent text-slate-600 hover:bg-slate-100 hover:text-slate-900 font-semibold'
                                  }`;
                                })()
                              : ({ isActive }) => {
                                  const itemIsActive = isActive || isParentActive;
                                  return `flex items-center rounded-none ${isSystemAdminUser ? 'border-l-2 h-9' : 'border-l-[3px] h-10'} text-xs transition-colors overflow-hidden whitespace-nowrap w-full px-1 gap-2 cursor-pointer select-none ${
                                    itemIsActive
                                      ? isSystemAdminUser
                                        ? 'border-l-[#932616] text-[#932616] bg-[#F9FAFB] font-bold'
                                        : 'border-l-[#002060] text-[#002060] bg-blue-50/90 font-bold'
                                      : isSystemAdminUser
                                        ? 'border-l-transparent text-[#52525B] hover:bg-[#F3F4F6] hover:text-[#18181B] font-medium'
                                        : 'border-l-transparent text-slate-600 hover:bg-slate-100 hover:text-slate-900 font-semibold'
                                  }`;
                                }
                          }
                        >
                          <div className="w-8 h-8 flex-shrink-0 flex items-center justify-center">
                            <span className={`material-symbols-outlined ${isSystemAdminUser ? 'text-[18px]' : 'text-[20px]'}`}>{item.icon}</span>
                          </div>
                          <span className={`truncate flex-1 font-semibold text-xs transition-opacity duration-200 ${isExpanded ? 'opacity-100' : 'opacity-0'}`}>
                            {item.label}
                          </span>
                        </NavLink>
                      </div>

                      {hasChildren && isExpanded && isSubOpen && (
                        <div className="pl-3.5 pr-1 py-0.5 space-y-1 border-l-2 border-blue-200/70 ml-5 my-0.5 transition-all">
                          {item.children.map((child: any, idx: number) => {
                            const active = child.isActive 
                              ? child.isActive(location.pathname, location.search)
                              : location.pathname === child.path;
                            const hasGrandChildren = child.children && child.children.length > 0;
                            const isGrandChildActive = hasGrandChildren && child.children.some((gc: any) =>
                              gc.isActive ? gc.isActive(location.pathname, location.search) : location.pathname === gc.path
                            );

                            if (hasGrandChildren) {
                              return (
                                <div key={child.label} className="flex flex-col space-y-1">
                                  <div
                                    className={`flex items-center px-1.5 py-1.5 rounded-md text-[11px] select-none ${
                                      active || isGrandChildActive
                                        ? 'text-primary font-bold'
                                        : 'text-slate-600 font-semibold'
                                    }`}
                                  >
                                    <div className="flex items-center gap-1.5 leading-tight">
                                      <span className={`material-symbols-outlined text-[14px] shrink-0 ${active || isGrandChildActive ? 'text-primary' : 'text-slate-500'}`}>
                                        {child.icon}
                                      </span>
                                      <span className="whitespace-nowrap">{child.label}</span>
                                    </div>
                                  </div>

                                  <div className="pl-2.5 pr-0.5 py-0.5 space-y-1 border-l-2 border-blue-200/70 ml-2.5 my-0.5">
                                    {child.children.map((grandChild: any) => {
                                      const gcActive = grandChild.isActive
                                        ? grandChild.isActive(location.pathname, location.search)
                                        : location.pathname === grandChild.path;
                                      return (
                                        <NavLink
                                          key={grandChild.path}
                                          to={grandChild.path}
                                          onClick={() => {
                                            setOpenSubMenus(prev => ({ ...prev, [item.label]: true, [child.label]: true }));
                                          }}
                                          className={`flex items-center gap-1.5 px-2 py-1.5 rounded-md text-[11px] leading-tight select-none transition-all ${
                                            gcActive
                                              ? 'text-primary bg-blue-100 font-bold shadow-2xs border border-blue-200/80'
                                              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100 font-medium'
                                          }`}
                                        >
                                          <span className={`material-symbols-outlined text-[13px] shrink-0 ${gcActive ? 'text-primary' : 'text-slate-500'}`}>
                                            {grandChild.icon}
                                          </span>
                                          <span className="whitespace-normal break-words leading-tight flex-1">{grandChild.label}</span>
                                        </NavLink>
                                      );
                                    })}
                                  </div>
                                </div>
                              );
                            }

                            return (
                              <React.Fragment key={child.path || child.label}>
                                {child.dividerBefore && idx > 0 && (
                                  <div className="my-1 border-t border-slate-200" />
                                )}
                                <NavLink
                                  to={child.path}
                                onClick={() => {
                                  setOpenSubMenus(prev => ({ ...prev, [item.label]: true }));
                                }}
                                className={`flex items-center gap-1.5 px-2 py-1.5 rounded-none text-[11px] leading-tight transition-colors select-none border-l-[3px] ${
                                  active
                                    ? 'border-l-[#002060] bg-blue-50/70 text-[#002060] font-semibold'
                                    : 'border-l-transparent bg-transparent text-slate-600 hover:bg-slate-100/70 hover:text-slate-900 font-medium'
                                }`}
                              >
                                <span className={`material-symbols-outlined text-[14px] shrink-0 ${active ? 'text-[#002060]' : 'text-slate-500'}`}>
                                  {child.icon}
                                </span>
                                  <span className="truncate whitespace-nowrap leading-tight flex-1">{child.label}</span>
                                </NavLink>
                              </React.Fragment>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}

          </nav>
        <div className="pt-3 pb-3 px-2 border-t border-slate-100 relative flex flex-col gap-1.5 flex-shrink-0">
            {/* User Profile */}
            <button
              type="button"
              onClick={() => navigate(isSystemAdminUser ? '/admin' : '/settings?tab=account')}
              title={!isExpanded ? (isSystemAdminUser ? "Tổng quan Admin Console" : "Cài đặt & Tài khoản") : undefined}
              className="flex items-center rounded-none transition-colors overflow-hidden h-10 w-full px-1 gap-2 hover:bg-slate-100 cursor-pointer"
            >
              <div className="w-8 h-8 flex-shrink-0 flex items-center justify-center text-slate-500 rounded-full overflow-hidden border border-slate-200 bg-slate-50">
                {userAvatarUrl && !avatarLoadFailed ? (
                  <img 
                    src={userAvatarUrl} 
                    alt={user?.name || "Avatar"} 
                    className="w-full h-full object-cover" 
                    onError={() => setAvatarLoadFailed(true)} 
                  />
                ) : (
                  <span className="material-symbols-outlined text-[20px] text-slate-500">person</span>
                )}
              </div>
              <div className={`text-left leading-tight flex-1 min-w-0 transition-opacity duration-200 ${isExpanded ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}>
                <span className="block font-bold text-xs text-slate-800 truncate" title={user?.name}>
                  {user?.name ? user.name.trim().split(' ').pop() : (isSystemAdminUser ? 'Admin' : 'Nhân sự')}
                </span>
                <span className="block text-[11px] text-slate-500 truncate" title={user?.title}>{user?.title || (isSystemAdminUser ? 'Quản trị hệ thống' : 'Nhân viên')}</span>
              </div>
              {isExpanded && (
                <span className="material-symbols-outlined text-base text-slate-500 hover:text-primary shrink-0 mr-1">
                  settings
                </span>
              )}
            </button>
          </div>
      </aside>

      {/* Mobile Left Drawer Panel (Giống hệt 100% Desktop Sidebar) */}
      {isMobileDrawerOpen && (
        <div className="md:hidden fixed inset-0 z-[100] flex">
          {/* Backdrop Overlay */}
          <div
            className="fixed inset-0 bg-slate-900/50 animate-in fade-in duration-200"
            onClick={() => setIsMobileDrawerOpen(false)}
          />

          {/* Left Drawer Panel */}
          <aside className="relative w-[280px] max-w-[85vw] h-full bg-white flex flex-col z-[101] shadow-2xl border-r border-slate-200 pt-[env(safe-area-inset-top,0px)] pb-[env(safe-area-inset-bottom,0px)] animate-in slide-in-from-left duration-250">
            {/* Header Brand */}
            <div className="px-4 py-3.5 border-b border-slate-100 bg-white shrink-0 flex items-center justify-between">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-white border border-slate-200 flex items-center justify-center p-1 shadow-2xs shrink-0">
                  <img src={activeCompanyLogo} alt={activeCompanyName} className="w-full h-full object-contain" />
                </div>
                <div className="min-w-0">
                  <div className={`font-extrabold text-primary tracking-tight leading-none truncate ${nameFontSizeClass}`}>
                    {activeCompanyName}
                  </div>
                  <div className={`font-bold text-slate-500 tracking-[0.12em] uppercase truncate mt-0.5 ${sloganFontSizeClass}`}>
                    {activeCompanySlogan}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsMobileDrawerOpen(false)}
                className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-500 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
              >
                <span className="material-symbols-outlined text-lg">close</span>
              </button>
            </div>

            {/* Tree Navigation List */}
            <div className="flex-1 overflow-y-auto px-3 py-3 space-y-2 custom-scrollbar">
              {navGroups.map((group, idx) => (
                <div key={group.title || idx} className="space-y-1">
                  {group.title && (
                    <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider px-2 pt-1 pb-0.5">
                      {group.title}
                    </div>
                  )}

                  {group.items.map((item: any) => {
                    const hasChildren = item.children && item.children.length > 0;
                    const isSubOpen = openSubMenus[item.label] ?? true;
                    const isParentActive = item.isActive
                      ? item.isActive(location.pathname, location.search)
                      : location.pathname.startsWith(item.path.split('?')[0]);

                    return (
                      <div key={item.label} className="space-y-0.5">
                        <div className="flex items-center justify-between group">
                          <NavLink
                            to={item.path}
                            onClick={(e) => {
                              if (hasChildren && item.label === 'Công việc') {
                                e.preventDefault();
                                toggleSubMenu(item.label);
                                return;
                              }
                              setIsMobileDrawerOpen(false);
                            }}
                            className={
                              item.isActive
                                ? (() => {
                                    const itemIsActive = item.isActive(location.pathname, location.search);
                                    return `flex-1 flex items-center gap-2.5 px-3 py-2 ${isSystemAdminUser ? 'rounded-none border-l-2' : item.label === 'Công việc' ? 'rounded-[2px]' : 'rounded-xl'} text-xs font-bold transition-colors ${
                                      itemIsActive
                                        ? isSystemAdminUser || appThemeMode === 'ops_erp'
                                          ? 'border-l-[#932616] bg-[#F9FAFB] text-[#932616]'
                                          : item.label === 'Công việc'
                                            ? 'bg-blue-50/90 text-[#002060]'
                                            : 'bg-blue-50 text-primary border border-blue-200/80 shadow-2xs'
                                        : isSystemAdminUser || appThemeMode === 'ops_erp'
                                          ? 'border-l-transparent text-[#52525B] hover:bg-[#F3F4F6] hover:text-[#18181B] font-medium'
                                          : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                                    }`;
                                  })()
                                : ({ isActive }) => {
                                    const itemIsActive = isActive || isParentActive;
                                    return `flex-1 flex items-center gap-2.5 px-3 py-2 ${isSystemAdminUser ? 'rounded-none border-l-2' : item.label === 'Công việc' ? 'rounded-[2px]' : 'rounded-xl'} text-xs font-bold transition-colors ${
                                      itemIsActive
                                        ? isSystemAdminUser || appThemeMode === 'ops_erp'
                                          ? 'border-l-[#932616] bg-[#F9FAFB] text-[#932616]'
                                          : item.label === 'Công việc'
                                            ? 'bg-blue-50/90 text-[#002060]'
                                            : 'bg-blue-50 text-primary border border-blue-200/80 shadow-2xs'
                                        : isSystemAdminUser || appThemeMode === 'ops_erp'
                                          ? 'border-l-transparent text-[#52525B] hover:bg-[#F3F4F6] hover:text-[#18181B] font-medium'
                                          : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                                    }`;
                                  }
                            }
                          >
                            <span className={`material-symbols-outlined text-lg ${isSystemAdminUser ? '' : 'text-primary'}`}>{item.icon}</span>
                            <span className="truncate">{item.label}</span>
                          </NavLink>

                          {hasChildren && (
                            <button
                              type="button"
                              onClick={() => toggleSubMenu(item.label)}
                              className="p-1.5 text-slate-500 hover:text-slate-700 cursor-pointer"
                            >
                              <span className={`material-symbols-outlined text-sm transition-transform duration-200 ${isSubOpen ? 'rotate-180' : ''}`}>
                                expand_more
                              </span>
                            </button>
                          )}
                        </div>

                        {/* Sub-Items Tree (Vertical Blue Line Indicator) */}
                        {hasChildren && isSubOpen && (
                          <div className={`pl-3.5 pr-1 py-0.5 space-y-1 border-l-2 ${appThemeMode === 'ops_erp' || isSystemAdminUser ? 'border-[#D4D4D8]' : 'border-blue-200/80'} ml-5 my-0.5 transition-all`}>
                            {item.children.map((child: any, idx: number) => {
                              const active = child.isActive
                                ? child.isActive(location.pathname, location.search)
                                : location.pathname === child.path;

                              return (
                                <React.Fragment key={child.path || child.label}>
                                  {child.dividerBefore && idx > 0 && (
                                    <div className="my-1 border-t border-slate-200" />
                                  )}
                                  <NavLink
                                    to={child.path}
                                  onClick={() => setIsMobileDrawerOpen(false)}
                                  className={`flex items-center gap-2 px-2.5 py-1.5 rounded-none text-xs transition-colors border-l-[3px] ${
                                    active
                                      ? appThemeMode === 'ops_erp' || isSystemAdminUser
                                        ? 'border-l-[#932616] bg-[#F9FAFB] text-[#932616] font-semibold'
                                        : 'border-l-[#002060] bg-blue-50/70 text-[#002060] font-semibold'
                                      : 'border-l-transparent bg-transparent text-slate-600 hover:bg-slate-100/70 hover:text-slate-900 font-medium'
                                  }`}
                                >
                                  <span className={`material-symbols-outlined text-[15px] shrink-0 ${active ? (appThemeMode === 'ops_erp' || isSystemAdminUser ? 'text-[#932616]' : 'text-[#002060]') : 'text-slate-500'}`}>
                                    {child.icon}
                                  </span>
                                  <span className="truncate whitespace-nowrap flex-1">{child.label}</span>
                                </NavLink>
                                </React.Fragment>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>

            {/* Bottom Profile Footer Card (Giống hệt Desktop) */}
            {user && (
              <div className="p-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2.5 overflow-hidden min-w-0 flex-1">
                  <div className="w-9 h-9 rounded-full bg-white border border-slate-200 flex items-center justify-center shrink-0 overflow-hidden shadow-2xs">
                    {userAvatarUrl && !avatarLoadFailed ? (
                      <img
                        src={userAvatarUrl}
                        alt={user.name || "Avatar"}
                        className="w-full h-full object-cover"
                        onError={() => setAvatarLoadFailed(true)}
                      />
                    ) : (
                      <span className="material-symbols-outlined text-xl text-primary font-bold">person</span>
                    )}
                  </div>
                  <div className="truncate">
                    <div className="text-xs font-bold text-slate-800 truncate">{user.name || user.username}</div>
                    <div className="text-[11px] text-slate-500 font-medium truncate">{user.title || (isSystemAdminUser ? 'Quản trị hệ thống' : 'Giám đốc')}</div>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setIsMobileDrawerOpen(false);
                      navigate('/settings?tab=account');
                    }}
                    className="w-8 h-8 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 flex items-center justify-center text-slate-600 transition-colors shadow-2xs cursor-pointer shrink-0"
                    title="Cài đặt tài khoản"
                  >
                    <span className="material-symbols-outlined text-lg">settings</span>
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      setIsMobileDrawerOpen(false);
                      try {
                        await logout();
                      } finally {
                        navigate('/login', { replace: true });
                      }
                    }}
                    className="w-8 h-8 rounded-lg bg-white border border-slate-200 hover:bg-rose-50 flex items-center justify-center text-rose-500 transition-colors shadow-2xs cursor-pointer shrink-0"
                    title="Đăng xuất"
                  >
                    <span className="material-symbols-outlined text-lg">logout</span>
                  </button>
                </div>
              </div>
            )}
          </aside>
        </div>
      )}
    </>
  );
};
