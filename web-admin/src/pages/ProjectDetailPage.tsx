import React, { useMemo, useState, useEffect } from 'react';
import { useParams, Link, useLocation, Outlet, Navigate, useNavigate } from 'react-router-dom';
import { useRealtimeStore } from '../services/realtimeStore';
import { useAuthStore, hasPermission } from '../services/authStore';
import { useUIStore } from '../services/uiStore';
import { isModuleEnabledFromConfig } from '../utils/permissionCatalog';
import { TaskManagementPage } from './TaskManagementPage';
import { ProjectCostPlanPage } from './ProjectCostPlanPage';

export const ProjectDetailPage: React.FC = () => {
  const { projectId } = useParams();
  const projects = useRealtimeStore(state => state.projects);
  const location = useLocation();
  const user = useAuthStore(state => state.user);
  const isOpsErp = useUIStore(state => state.appThemeMode) === 'ops_erp';
  const navigationConfig = useUIStore(state => state.navigationConfig);
  const role = user?.role;
  const [subTitle, setSubTitle] = useState('');
  const navigate = useNavigate();

  const costPlanSubTitle = useMemo(() => {
    if (location.pathname.includes('/cost-plan')) {
      const sp = new URLSearchParams(location.search);
      const tab = sp.get('tab');
      if (tab === 'OVERVIEW') return 'Tổng quan chi phí';
      if (tab === 'PROFIT' || tab === 'FINANCIAL_PERFORMANCE') return 'Hiệu quả tài chính';
      if (tab === 'TECH') return 'Đặt hàng';
      if (tab === 'DOCS') return 'Chứng từ';
      if (tab === 'FINANCE') return 'Thanh toán';
      if (tab === 'EXPENSE') return 'Chi phí';
      return 'Đặt hàng';
    }
    return '';
  }, [location.pathname, location.search]);

  const [isNavSheetOpen, setIsNavSheetOpen] = useState(false);

  const inventorySubTitle = useMemo(() => {
    if (location.pathname.includes('/inventory')) {
      const sp = new URLSearchParams(location.search);
      const tab = sp.get('tab');
      if (tab === 'transactions' || tab === 'import' || tab === 'export') return 'Nhập / Xuất kho';
      if (tab === 'assets') return 'Cấp phát tài sản';
      if (tab === 'overview') return 'Tổng quan kho';
      return 'Tổng quan kho';
    }
    return '';
  }, [location.pathname, location.search]);

  const documentsSubTitle = useMemo(() => {
    if (location.pathname.includes('/documents')) {
      const sp = new URLSearchParams(location.search);
      const tab = sp.get('tab');
      if (tab === 'input') return 'Hồ sơ đầu vào';
      if (tab === 'output') return 'Hồ sơ đầu ra';
      if (tab === 'unclassified') return 'Chưa phân loại';
      if (tab === 'overview') return 'Tổng quan hồ sơ';
      return 'Chưa phân loại';
    }
    return '';
  }, [location.pathname, location.search]);

  const displaySubTitle = subTitle || costPlanSubTitle || inventorySubTitle || documentsSubTitle;

  const mobileTabLabel = useMemo(() => {
    if (displaySubTitle) return displaySubTitle;
    if (location.pathname.includes('/overview')) return 'Tổng quan';
    if (location.pathname.includes('/plan')) return 'Kế hoạch';
    if (location.pathname.includes('/tasks')) return 'Tiến độ';
    if (location.pathname.includes('/diagram')) return 'Thư viện';
    if (location.pathname.includes('/field-logs')) return 'Hiện trường';
    return 'Dự án';
  }, [displaySubTitle, location.pathname]);

  // Lazy keep-alive: Only mount heavy tab components after the user visits them for the first time in this project
  const [visitedTabs, setVisitedTabs] = useState<Set<string>>(() => {
    const initial = new Set<string>();
    if (location.pathname.includes('/tasks')) initial.add('tasks');
    if (location.pathname.includes('/cost-plan')) initial.add('cost-plan');
    return initial;
  });

  // Reset visited tabs when switching to a different project
  useEffect(() => {
    const initial = new Set<string>();
    if (location.pathname.includes('/tasks')) initial.add('tasks');
    if (location.pathname.includes('/cost-plan')) initial.add('cost-plan');
    setVisitedTabs(initial);
  }, [projectId]);

  // Track tab visits
  useEffect(() => {
    if (location.pathname.includes('/tasks') && !visitedTabs.has('tasks')) {
      setVisitedTabs(prev => new Set(prev).add('tasks'));
    }
    if (location.pathname.includes('/cost-plan') && !visitedTabs.has('cost-plan')) {
      setVisitedTabs(prev => new Set(prev).add('cost-plan'));
    }
  }, [location.pathname, visitedTabs]);

  const handleTabClick = (e: React.MouseEvent, path: string) => {
    e.preventDefault();
    navigate(path, { state: { reset: Date.now() } });
  };

  const project = useMemo(() => {
    // Find project by ID or Code (case-insensitive & URL decoded)
    if (!projectId) return null;
    const decodedId = decodeURIComponent(projectId).trim().toLowerCase();
    return projects.find(p => 
      p.id?.toLowerCase() === decodedId || 
      p.code?.toLowerCase() === decodedId ||
      p.name?.toLowerCase() === decodedId
    );
  }, [projects, projectId]);

  // Tabs for the project detail view
  const baseTabs = useMemo(() => [
    { key: 'overview', label: 'Tổng quan', path: `/projects/${projectId}/overview`, icon: 'dashboard' },
    { key: 'plan', label: 'Kế hoạch', path: `/projects/${projectId}/plan`, icon: 'calendar_month' },
    { key: 'tasks', label: 'Tiến độ', path: `/projects/${projectId}/tasks`, icon: 'fact_check' },
    { key: 'cost-plan', label: 'Vật tư & Chi phí', path: `/projects/${projectId}/cost-plan`, icon: 'account_balance_wallet' },
    { key: 'documents', label: 'Hồ sơ', path: `/projects/${projectId}/documents`, icon: 'file_present', requireAdmin: true },
    { key: 'diagram', label: 'Thư viện', path: `/projects/${projectId}/diagram`, icon: 'photo_library', reqPerm: 'VIEW_PROJECT_DIAGRAM' },
    { key: 'inventory', label: 'Kho Dự án', path: `/projects/${projectId}/inventory`, icon: 'inventory_2' },
    { key: 'field-logs', label: 'Hiện trường', path: `/projects/${projectId}/field-logs`, icon: 'add_a_photo' }
  ], [projectId]);

  const tabs = useMemo(() => {
    return baseTabs.filter(tab => {
      if (!isModuleEnabledFromConfig(navigationConfig, 'projects', tab.key)) return false;
      if (tab.key === 'cost-plan' && !isModuleEnabledFromConfig(navigationConfig, 'finance')) return false;
      if (tab.key === 'documents' && !isModuleEnabledFromConfig(navigationConfig, 'documents')) return false;
      if (tab.key === 'inventory' && !isModuleEnabledFromConfig(navigationConfig, 'materials')) return false;
      if (tab.requireAdmin && !hasPermission(user, 'VIEW_DOCUMENTS')) return false;
      if (tab.reqPerm && !hasPermission(user, tab.reqPerm as any)) return false;
      return true;
    });
  }, [baseTabs, user, navigationConfig]);

  const activeTab = useMemo(() => {
    if (!project) return undefined;
    return tabs.find(t => 
      location.pathname.includes(t.path) || 
      (project.code && location.pathname.includes(`/projects/${project.code}/${t.path.split('/').pop()}`))
    );
  }, [tabs, location.pathname, project]);

  if (!project) {
    return (
      <div className="flex flex-col items-center justify-center h-full p-8 bg-slate-50">
        <span className="material-symbols-outlined text-5xl text-rose-500 mb-3 animate-pulse">error</span>
        <h2 className="text-lg font-bold text-slate-800">Không tìm thấy dự án</h2>
        <p className="text-slate-500 text-sm mb-5 text-center max-w-sm">Dự án này không tồn tại, đã bị xóa hoặc bạn không có quyền truy cập.</p>
        <Link to="/projects" className="page-title text-lg font-extrabold text-slate-900 hover:text-primary transition-colors border-l-4 border-primary pl-2 shrink-0 cursor-pointer inline-flex items-center">
          Quay lại Danh sách Dự án
        </Link>
      </div>
    );
  }

  // Redirect to first tab if we are exactly on /projects/:projectId
  const isExactBaseRoute = location.pathname.replace(/\/$/, '') === `/projects/${projectId}` ||
    location.pathname.replace(/\/$/, '') === `/projects/${project.id}` ||
    location.pathname.replace(/\/$/, '') === `/projects/${project.code}`;

  if (isExactBaseRoute) {
    return <Navigate to={tabs[0]?.path || `/projects/${project.code || project.id}/overview`} replace />;
  }

  return (
    <div className="flex-col h-full bg-slate-50 flex overflow-hidden">
      {/* Top Project Bar */}
      <div className="bg-white border-b border-slate-200 pl-3 pr-28 md:px-6 md:pr-14 py-2 md:py-1 min-h-[3rem] flex flex-wrap items-center justify-between gap-2 shrink-0 relative z-40 no-drag-region electron-no-drag" style={{ WebkitAppRegion: 'no-drag' } as any}>
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <Link
            to="/projects"
            className="md:hidden inline-flex items-center justify-center w-8 h-8 rounded-none bg-slate-100 text-slate-700 hover:bg-slate-200 transition-colors shrink-0"
            title="Quay lại tất cả dự án"
          >
            <span className="material-symbols-outlined text-base">arrow_back</span>
          </Link>

          {/* Mobile View Header Layout */}
          <div className="md:hidden border-l-4 border-primary pl-2 flex flex-col justify-center gap-0.5 min-w-0 flex-1 overflow-hidden">
            <Link to="/projects" className="page-title text-[11px] font-extrabold text-slate-800 hover:text-primary transition-colors truncate cursor-pointer leading-tight block w-full">
              {project.name}
            </Link>
            <div className="flex items-center min-w-0 w-full">
              <button
                type="button"
                onClick={() => setIsNavSheetOpen(true)}
                className="inline-flex items-center gap-1 text-xs font-extrabold text-[#002060] bg-slate-100 border border-slate-200 rounded-md px-1.5 py-0.5 outline-none cursor-pointer max-w-full active:scale-95 transition-all truncate shrink-0"
              >
                <span className="truncate">{mobileTabLabel}</span>
                <span className="material-symbols-outlined text-sm text-slate-500 shrink-0">expand_more</span>
              </button>
            </div>
          </div>

          {/* Desktop View Header Layout (Standard horizontal layout) */}
          <div className="hidden md:flex items-center gap-2 min-w-0 flex-1">
            <Link to="/projects" className={`page-title text-base md:text-lg font-extrabold ${isOpsErp ? 'font-headline text-[#18181B] hover:text-[#932616]' : 'text-slate-900 hover:text-primary border-l-4 border-primary pl-2'} transition-colors min-w-0 truncate max-w-[240px] lg:max-w-[340px] cursor-pointer`}>
              {project.name}
            </Link>
            {activeTab && !(activeTab.path.includes('/documents') && displaySubTitle) && (
              <>
                <span className="material-symbols-outlined text-slate-500 text-[14px] shrink-0">arrow_forward_ios</span>
                <a href={activeTab.path} onClick={(e) => handleTabClick(e, activeTab.path)} className="text-[15px] font-bold text-slate-700 hover:text-primary transition-colors shrink-0 cursor-pointer">
                  {activeTab.label}
                </a>
              </>
            )}
            {displaySubTitle && (
              <>
                <span className="material-symbols-outlined text-slate-500 text-[12px] shrink-0">arrow_forward_ios</span>
                <span className="text-[14px] font-medium text-slate-600 truncate">{displaySubTitle}</span>
              </>
            )}
            {activeTab?.path.endsWith('/overview') && (
              <div className="ml-auto flex items-center gap-2 min-w-0">
                <span className={`shrink-0 px-1.5 py-0.5 text-[11px] font-bold rounded-sm uppercase border ${project.status === 'active' ? 'border-[#059669] text-[#059669]' : 'border-slate-300 text-slate-600'}`}>
                  {project.status === 'active' ? 'Đang triển khai' : 'Hoàn thành'}
                </span>
                <span className="text-slate-500 text-[11px] truncate">
                  CĐT: <strong className="text-slate-700">{project.client || '---'}</strong> • Địa điểm: <strong className="text-slate-700">{project.location || '---'}</strong> • PM: <strong className="text-slate-700">{project.managerName || 'Chưa phân công'}</strong>
                </span>
              </div>
            )}
          </div>
        </div>

        <div id="project-header-actions" className="w-full md:w-auto empty:hidden flex flex-wrap items-center gap-2 min-w-0 justify-end"></div>
      </div>

      {/* Horizontal 8-tab bar on Desktop when ops_erp is active (since left Sidebar is hidden) */}
      {isOpsErp && (
        <div className="hidden md:flex ui-tab-bar px-4 border-[#D4D4D8] shrink-0">
          {tabs.map((tab) => {
            const isTabActive = location.pathname.startsWith(tab.path);
            return (
              <a
                key={tab.path}
                href={tab.path}
                onClick={(e) => handleTabClick(e, tab.path)}
                className={`ui-tab-btn ${
                  isTabActive
                    ? 'border-[#932616] text-[#932616] font-bold'
                    : 'border-transparent text-[#52525B] hover:text-[#18181B]'
                }`}
              >
                <span className="material-symbols-outlined text-[15px]">{tab.icon}</span>
                <span>{tab.label}</span>
              </a>
            );
          })}
        </div>
      )}

      {/* Content wrapper with Lazy Keep-Alive DOM caching */}
      <div className="flex-1 overflow-hidden flex flex-col min-h-0 relative">
        {/* If standard sub-tab (Overview, Field logs, Diagram, Documents, Inventory), render via Outlet */}
        {(!location.pathname.includes('/tasks') && !location.pathname.includes('/cost-plan')) && (
          <Outlet context={{ setSubTitle }} key={location.state?.reset || location.pathname} />
        )}

        {/* Lazy Keep-Alive TaskManagementPage */}
        {visitedTabs.has('tasks') && (
          <div className={location.pathname.includes('/tasks') ? 'flex-1 flex flex-col h-full overflow-hidden' : 'hidden'}>
            <TaskManagementPage />
          </div>
        )}

        {/* Lazy Keep-Alive ProjectCostPlanPage */}
        {visitedTabs.has('cost-plan') && (
          <div className={location.pathname.includes('/cost-plan') ? 'flex-1 flex flex-col h-full overflow-hidden' : 'hidden'}>
            <ProjectCostPlanPage />
          </div>
        )}
      </div>

      {/* TITSMART CUSTOM PROJECT NAVIGATION BOTTOM SHEET */}
      {isNavSheetOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex flex-col justify-end">
          <div
            className="absolute inset-0 bg-slate-900/40"
            onClick={() => setIsNavSheetOpen(false)}
          />
          <div className="relative bg-white rounded-t-2xl p-4 space-y-3 shadow-2xl z-10 border-t border-slate-200 max-h-[88vh] overflow-y-auto custom-scrollbar pb-[calc(5rem+env(safe-area-inset-bottom,0px))]">
            {/* Header: Project Name + Close Button */}
            <div className="flex items-center justify-between pb-2.5 border-b border-slate-100">
              <div className="flex items-center gap-2 font-black text-sm text-slate-900 min-w-0">
                <span className="material-symbols-outlined text-primary text-lg shrink-0">domain</span>
                <span className="truncate">{project.name}</span>
              </div>
              <button
                type="button"
                onClick={() => setIsNavSheetOpen(false)}
                className="p-1 text-slate-500 hover:text-slate-600 cursor-pointer shrink-0"
              >
                <span className="material-symbols-outlined text-lg">close</span>
              </button>
            </div>

            {/* Tree Structure Menu (100% Synchronized with Desktop Sidebar) */}
            <div className="space-y-1 text-xs select-none">
              {(
                [
                  {
                    subKey: 'overview',
                    label: 'Tổng quan',
                    path: `/projects/${project.code || project.id}/overview`,
                    icon: 'dashboard',
                    req: 'VIEW_PROJECTS',
                    isActive: () => location.pathname.includes('/overview'),
                  },
                  {
                    subKey: 'plan',
                    label: 'Kế hoạch',
                    path: `/projects/${project.code || project.id}/plan`,
                    icon: 'calendar_month',
                    req: 'VIEW_TASKS',
                    isActive: () => location.pathname.includes('/plan'),
                  },
                  {
                    subKey: 'tasks',
                    label: 'Tiến độ',
                    path: `/projects/${project.code || project.id}/tasks`,
                    icon: 'fact_check',
                    req: 'VIEW_TASKS',
                    isActive: () => location.pathname.includes('/tasks'),
                  },
                  {
                    subKey: 'cost-plan',
                    label: 'Vật tư & Chi phí',
                    path: `/projects/${project.code || project.id}/cost-plan?tab=TECH`,
                    icon: 'account_balance_wallet',
                    req: 'VIEW_FINANCE',
                    isActive: () => location.pathname.includes('/cost-plan'),
                    children: [
                      {
                        label: 'Tổng quan chi phí',
                        tab: 'OVERVIEW',
                        icon: 'dashboard',
                        path: `/projects/${project.code || project.id}/cost-plan?tab=OVERVIEW`,
                      },
                      {
                        label: 'Hiệu quả tài chính',
                        tab: 'PROFIT',
                        icon: 'trending_up',
                        path: `/projects/${project.code || project.id}/cost-plan?tab=PROFIT`,
                      },
                      {
                        label: 'Đặt hàng',
                        tab: 'TECH',
                        icon: 'list_alt',
                        path: `/projects/${project.code || project.id}/cost-plan?tab=TECH`,
                      },
                      {
                        label: 'Chứng từ',
                        tab: 'DOCS',
                        icon: 'description',
                        path: `/projects/${project.code || project.id}/cost-plan?tab=DOCS`,
                      },
                      {
                        label: 'Thanh toán',
                        tab: 'FINANCE',
                        icon: 'payments',
                        path: `/projects/${project.code || project.id}/cost-plan?tab=FINANCE`,
                      },
                      {
                        label: 'Chi phí',
                        tab: 'EXPENSE',
                        icon: 'receipt_long',
                        path: `/projects/${project.code || project.id}/cost-plan?tab=EXPENSE`,
                      },
                    ].filter((c) => isModuleEnabledFromConfig(navigationConfig, 'finance', c.tab)),
                  },
                  {
                    subKey: 'documents',
                    label: 'Hồ sơ',
                    path: `/projects/${project.code || project.id}/documents`,
                    icon: 'file_present',
                    req: 'VIEW_DOCUMENTS',
                    isActive: () => location.pathname.includes('/documents'),
                    children: [
                      {
                        label: 'Chưa phân loại',
                        tab: 'unclassified',
                        icon: 'help_outline',
                        path: `/projects/${project.code || project.id}/documents?tab=unclassified`,
                      },
                      {
                        label: 'Hồ sơ đầu vào',
                        tab: 'input',
                        icon: 'upload_file',
                        path: `/projects/${project.code || project.id}/documents?tab=input`,
                      },
                      {
                        label: 'Hồ sơ đầu ra',
                        tab: 'output',
                        icon: 'download_for_offline',
                        path: `/projects/${project.code || project.id}/documents?tab=output`,
                      },
                    ],
                  },
                  {
                    subKey: 'diagram',
                    label: 'Thư viện',
                    path: `/projects/${project.code || project.id}/diagram`,
                    icon: 'photo_library',
                    req: 'VIEW_PROJECT_DIAGRAM',
                    isActive: () => location.pathname.includes('/diagram'),
                  },
                  {
                    subKey: 'inventory',
                    label: 'Kho Dự án',
                    path: `/projects/${project.code || project.id}/inventory?tab=overview`,
                    icon: 'inventory_2',
                    req: 'VIEW_MATERIALS',
                    isActive: () => location.pathname.includes('/inventory'),
                    children: [
                      {
                        label: 'Tổng quan',
                        tab: 'overview',
                        icon: 'dashboard',
                        path: `/projects/${project.code || project.id}/inventory?tab=overview`,
                      },
                      {
                        label: 'Nhập / Xuất kho',
                        tab: 'transactions',
                        icon: 'swap_horiz',
                        path: `/projects/${project.code || project.id}/inventory?tab=transactions`,
                      },
                      {
                        label: 'Cấp phát tài sản',
                        tab: 'assets',
                        icon: 'badge',
                        path: `/projects/${project.code || project.id}/inventory?tab=assets`,
                      },
                    ].filter((c) => isModuleEnabledFromConfig(navigationConfig, 'materials', c.tab.toUpperCase())),
                  },
                  {
                    subKey: 'field-logs',
                    label: 'Hiện trường',
                    path: `/projects/${project.code || project.id}/field-logs`,
                    icon: 'add_a_photo',
                    req: 'VIEW_FIELD_LOGS',
                    isActive: () => location.pathname.includes('/field-logs'),
                  },
                ] as Array<{
                  subKey: string;
                  label: string;
                  path: string;
                  icon: string;
                  req: string;
                  isActive: () => boolean;
                  children?: readonly { label: string; tab: string; icon: string; path: string }[];
                }>
              )
                .filter((item) => isModuleEnabledFromConfig(navigationConfig, 'projects', item.subKey) && hasPermission(user, item.req as any))
                .map((group) => {
                  const isGroupActive = group.isActive();
                  const hasChildren = Boolean(group.children && group.children.length > 0);

                  return (
                    <div key={group.label} className="w-full">
                      {/* Top Level Item */}
                      <div
                        onClick={() => {
                          setIsNavSheetOpen(false);
                          navigate(group.path);
                        }}
                        className={`w-full px-3 py-2.5 flex items-center justify-between text-xs font-bold cursor-pointer transition-all ${
                          isGroupActive
                            ? 'bg-blue-50/80 text-[#002060] font-extrabold border-l-[3px] border-l-[#002060]'
                            : 'text-slate-800 hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center gap-2.5">
                          <span className={`material-symbols-outlined text-lg ${isGroupActive ? 'text-[#002060]' : 'text-slate-500'}`}>
                            {group.icon}
                          </span>
                          <span>{group.label}</span>
                        </div>
                        {isGroupActive && !hasChildren && (
                          <span className="material-symbols-outlined text-primary text-base font-bold">check</span>
                        )}
                      </div>

                      {/* Sub-items List (Indent with thin vertical line) */}
                      {hasChildren && group.children && (
                        <div className="ml-4 pl-2 border-l border-blue-200 space-y-0.5 my-1">
                          {group.children.map((sub: any) => {
                            const currentTabParam = new URLSearchParams(location.search).get('tab');
                            const isSubActive = isGroupActive && currentTabParam === sub.tab;

                            return (
                              <div
                                key={sub.path}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setIsNavSheetOpen(false);
                                  navigate(sub.path);
                                }}
                                className={`w-full px-2.5 py-2 flex items-center justify-between text-xs font-medium cursor-pointer transition-all ${
                                  isSubActive
                                    ? 'bg-blue-50/80 text-[#002060] font-bold border-l-[3px] border-l-[#002060]'
                                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                                }`}
                              >
                                <div className="flex items-center gap-2">
                                  <span className={`material-symbols-outlined text-base ${isSubActive ? 'text-[#002060]' : 'text-slate-500'}`}>
                                    {sub.icon}
                                  </span>
                                  <span>{sub.label}</span>
                                </div>
                                {isSubActive && (
                                  <span className="material-symbols-outlined text-[#002060] text-sm font-bold">check</span>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
            </div>

            <div className="pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setIsNavSheetOpen(false)}
                className="w-full py-2.5 rounded-none border border-slate-200 bg-slate-50 text-slate-600 font-bold text-xs cursor-pointer"
              >
                Đóng
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default ProjectDetailPage;
