import React, { useMemo, useState, useEffect } from 'react';
import { useParams, Link, useLocation, Outlet, Navigate, useNavigate } from 'react-router-dom';
import { useRealtimeStore } from '../services/realtimeStore';
import { useAuthStore, hasPermission } from '../services/authStore';
import { TaskManagementPage } from './TaskManagementPage';
import { ProjectCostPlanPage } from './ProjectCostPlanPage';

export const ProjectDetailPage: React.FC = () => {
  const { projectId } = useParams();
  const projects = useRealtimeStore(state => state.projects);
  const location = useLocation();
  const user = useAuthStore(state => state.user);
  const role = user?.role;
  const [subTitle, setSubTitle] = useState('');
  const navigate = useNavigate();

  const costPlanSubTitle = useMemo(() => {
    if (location.pathname.includes('/cost-plan')) {
      const sp = new URLSearchParams(location.search);
      const tab = sp.get('tab');
      if (tab === 'DOCS') return 'Chứng từ';
      if (tab === 'FINANCE') return 'Thanh toán';
      if (tab === 'EXPENSE') return 'Sổ chi phí & Cấp quỹ';
      if (tab === 'PAYMENT_REQUEST') return 'Yêu cầu thanh toán';
      if (tab === 'FINANCIAL_PERFORMANCE' || tab === 'PROFIT') return 'Hiệu quả tài chính';
      return 'Đặt hàng';
    }
    return '';
  }, [location.pathname, location.search]);

  const [isNavSheetOpen, setIsNavSheetOpen] = useState(false);

  const inventorySubTitle = useMemo(() => {
    if (location.pathname.includes('/inventory')) {
      const sp = new URLSearchParams(location.search);
      const tab = sp.get('tab');
      if (tab === 'import') return 'Nhập kho';
      if (tab === 'export') return 'Xuất kho';
      return 'Tồn kho tổng hợp';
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
    }
    return '';
  }, [location.pathname, location.search]);

  const displaySubTitle = subTitle || costPlanSubTitle || inventorySubTitle || documentsSubTitle;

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
    { label: 'Tổng quan', path: `/projects/${projectId}/overview`, icon: 'dashboard' },
    { label: 'Kế hoạch', path: `/projects/${projectId}/plan`, icon: 'calendar_month' },
    { label: 'Tiến độ', path: `/projects/${projectId}/tasks`, icon: 'fact_check' },
    { label: 'Vật tư & Chi phí', path: `/projects/${projectId}/cost-plan`, icon: 'account_balance_wallet' },
    { label: 'Hồ sơ', path: `/projects/${projectId}/documents`, icon: 'file_present', requireAdmin: true },
    { label: 'Thư viện', path: `/projects/${projectId}/diagram`, icon: 'photo_library', reqPerm: 'VIEW_PROJECT_DIAGRAM' },
    { label: 'Kho Dự án', path: `/projects/${projectId}/inventory`, icon: 'inventory_2' },
    { label: 'Hiện trường', path: `/projects/${projectId}/field-logs`, icon: 'add_a_photo' }
  ], [projectId]);

  const tabs = useMemo(() => {
    return baseTabs.filter(tab => {
      if (tab.requireAdmin && !hasPermission(user, 'VIEW_DOCUMENTS')) return false;
      if (tab.reqPerm && !hasPermission(user, tab.reqPerm as any)) return false;
      return true;
    });
  }, [baseTabs, user]);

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
    return <Navigate to={`/projects/${project.code || project.id}/overview`} replace />;
  }

  return (
    <div className="flex-col h-full bg-slate-50 flex overflow-hidden">
      {/* Top Project Bar */}
      <div className="bg-white border-b border-slate-200 pl-3 pr-28 md:px-6 md:pr-14 py-2 md:py-0 min-h-[3rem] flex items-center justify-between gap-2 shrink-0 relative z-40 no-drag-region electron-no-drag" style={{ WebkitAppRegion: 'no-drag' } as any}>
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <Link
            to="/projects"
            className="md:hidden inline-flex items-center justify-center w-8 h-8 rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200 transition-colors shrink-0"
            title="Quay lại tất cả dự án"
          >
            <span className="material-symbols-outlined text-base">arrow_back</span>
          </Link>

          {/* Mobile View Header Layout */}
          <div className="md:hidden border-l-4 border-primary pl-2 flex flex-col gap-0.5 min-w-0 flex-1">
            <Link to="/projects" className="page-title text-[11px] font-extrabold text-slate-800 hover:text-primary transition-colors truncate cursor-pointer leading-tight">
              {project.name}
            </Link>
            <div className="flex items-center gap-1 min-w-0">
              <button
                type="button"
                onClick={() => setIsNavSheetOpen(true)}
                className="flex items-center gap-1 text-xs font-extrabold text-[#002060] bg-slate-100 border border-slate-200 rounded-md px-1.5 py-0.5 outline-none cursor-pointer max-w-[220px] active:scale-95 transition-all truncate"
              >
                <span className="truncate">{activeTab?.label || 'Tổng quan'}{displaySubTitle ? `: ${displaySubTitle}` : ''}</span>
                <span className="material-symbols-outlined text-sm text-slate-500 shrink-0">expand_more</span>
              </button>
            </div>
          </div>

          {/* Desktop View Header Layout (Standard horizontal layout) */}
          <div className="hidden md:flex items-center gap-2 min-w-0 flex-1">
            <Link to="/projects" className="page-title text-base md:text-lg font-extrabold text-slate-900 hover:text-primary transition-colors border-l-4 border-primary pl-2 shrink-0 cursor-pointer">
              {project.name}
            </Link>
            {activeTab && !(activeTab.path.includes('/documents') && displaySubTitle) && (
              <>
                <span className="material-symbols-outlined text-slate-400 text-[14px] shrink-0">arrow_forward_ios</span>
                <a href={activeTab.path} onClick={(e) => handleTabClick(e, activeTab.path)} className="text-[15px] font-bold text-slate-700 hover:text-primary transition-colors shrink-0 cursor-pointer">
                  {activeTab.label}
                </a>
              </>
            )}
            {displaySubTitle && (
              <>
                <span className="material-symbols-outlined text-slate-400 text-[12px] shrink-0">arrow_forward_ios</span>
                <span className="text-[14px] font-medium text-slate-600 truncate">{displaySubTitle}</span>
              </>
            )}
            {activeTab?.path.endsWith('/overview') && (
              <div className="ml-auto flex items-center gap-2 min-w-0">
                <span className={`shrink-0 px-1.5 py-0.5 text-[10px] font-bold rounded-sm uppercase border ${project.status === 'active' ? 'border-[#059669] text-[#059669]' : 'border-slate-300 text-slate-600'}`}>
                  {project.status === 'active' ? 'Đang triển khai' : 'Hoàn thành'}
                </span>
                <span className="text-slate-500 text-[11px] truncate">
                  CĐT: <strong className="text-slate-700">{project.client || '---'}</strong> • Địa điểm: <strong className="text-slate-700">{project.location || '---'}</strong> • PM: <strong className="text-slate-700">{project.managerName || 'Chưa phân công'}</strong>
                </span>
              </div>
            )}
          </div>
        </div>

        <div id="project-header-actions" className="flex items-center gap-2 shrink-0 justify-end"></div>
      </div>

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
            className="absolute inset-0 bg-slate-900/40 backdrop-blur-xs"
            onClick={() => setIsNavSheetOpen(false)}
          />
          <div className="relative bg-white rounded-t-2xl p-4 space-y-3 shadow-2xl z-10 border-t border-slate-200 max-h-[88vh] overflow-y-auto custom-scrollbar">
            {/* Header: Project Name + Close Button */}
            <div className="flex items-center justify-between pb-2.5 border-b border-slate-100">
              <div className="flex items-center gap-2 font-black text-sm text-slate-900 min-w-0">
                <span className="material-symbols-outlined text-primary text-lg shrink-0">domain</span>
                <span className="truncate">{project.name}</span>
              </div>
              <button
                type="button"
                onClick={() => setIsNavSheetOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer shrink-0"
              >
                <span className="material-symbols-outlined text-lg">close</span>
              </button>
            </div>

            {/* Tree Structure Menu */}
            <div className="space-y-1.5 pt-1 text-xs font-semibold text-slate-700">
              {/* 1. Tổng quan */}
              <div
                onClick={() => {
                  setIsNavSheetOpen(false);
                  navigate(`/projects/${project.code || project.id}/overview`);
                }}
                className={`p-2.5 rounded-xl border flex items-center justify-between cursor-pointer transition-all ${
                  location.pathname.includes('/overview')
                    ? 'bg-blue-50/80 border-primary text-[#002060] font-bold shadow-2xs'
                    : 'bg-white border-slate-200 hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <span className="material-symbols-outlined text-lg text-primary">dashboard</span>
                  <span>Tổng quan</span>
                </div>
                {location.pathname.includes('/overview') && (
                  <span className="material-symbols-outlined text-primary text-base font-bold">check</span>
                )}
              </div>

              {/* 2. Kế hoạch */}
              <div
                onClick={() => {
                  setIsNavSheetOpen(false);
                  navigate(`/projects/${project.code || project.id}/plan`);
                }}
                className={`p-2.5 rounded-xl border flex items-center justify-between cursor-pointer transition-all ${
                  location.pathname.includes('/plan')
                    ? 'bg-blue-50/80 border-primary text-[#002060] font-bold shadow-2xs'
                    : 'bg-white border-slate-200 hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <span className="material-symbols-outlined text-lg text-primary">calendar_month</span>
                  <span>Kế hoạch</span>
                </div>
                {location.pathname.includes('/plan') && (
                  <span className="material-symbols-outlined text-primary text-base font-bold">check</span>
                )}
              </div>

              {/* 3. Tiến độ */}
              <div
                onClick={() => {
                  setIsNavSheetOpen(false);
                  navigate(`/projects/${project.code || project.id}/tasks`);
                }}
                className={`p-2.5 rounded-xl border flex items-center justify-between cursor-pointer transition-all ${
                  location.pathname.includes('/tasks')
                    ? 'bg-blue-50/80 border-primary text-[#002060] font-bold shadow-2xs'
                    : 'bg-white border-slate-200 hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <span className="material-symbols-outlined text-lg text-primary">fact_check</span>
                  <span>Tiến độ công việc</span>
                </div>
                {location.pathname.includes('/tasks') && (
                  <span className="material-symbols-outlined text-primary text-base font-bold">check</span>
                )}
              </div>

              {/* 4. Vật tư & Chi phí (Parent Header) */}
              <div className="pt-1">
                <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center justify-between font-bold text-slate-800">
                  <div className="flex items-center gap-2.5">
                    <span className="material-symbols-outlined text-lg text-primary">account_balance_wallet</span>
                    <span>Vật tư & Chi phí</span>
                  </div>
                </div>

                {/* Sub-items Tree */}
                <div className="pl-3.5 pr-1 py-1 space-y-1 border-l-2 border-blue-200 ml-4 my-1">
                  {[
                    { label: 'Đặt hàng vật tư', icon: 'list_alt', tab: 'TECH' },
                    { label: 'Chứng từ hóa đơn', icon: 'description', tab: 'DOCS' },
                    { label: 'Kế hoạch thanh toán', icon: 'payments', tab: 'FINANCE' },
                    { label: 'Sổ chi phí & Tồn quỹ', icon: 'receipt_long', tab: 'EXPENSE' },
                    { label: 'Yêu cầu chi & cấp quỹ', icon: 'request_quote', tab: 'PAYMENT_REQUEST' },
                    { label: 'Hiệu quả tài chính', icon: 'trending_up', tab: 'PROFIT' },
                  ].map((sub) => {
                    const targetPath = `/projects/${project.code || project.id}/cost-plan?tab=${sub.tab}`;
                    const currentTab = new URLSearchParams(location.search).get('tab') || 'OVERVIEW';
                    const isSelected = location.pathname.includes('/cost-plan') && currentTab === sub.tab;
                    return (
                      <div
                        key={sub.tab}
                        onClick={() => {
                          setIsNavSheetOpen(false);
                          navigate(targetPath);
                        }}
                        className={`p-2 rounded-lg border flex items-center justify-between cursor-pointer transition-all ${
                          isSelected
                            ? 'bg-blue-50/80 border-primary text-[#002060] font-bold shadow-2xs'
                            : 'bg-white border-slate-200 hover:bg-slate-50 text-slate-700'
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <span className={`material-symbols-outlined text-base ${isSelected ? 'text-primary' : 'text-slate-400'}`}>
                            {sub.icon}
                          </span>
                          <span>{sub.label}</span>
                        </div>
                        {isSelected && (
                          <span className="material-symbols-outlined text-primary text-sm font-bold">check</span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* 5. Hồ sơ & Thư viện (Parent Header) */}
              <div className="pt-1">
                <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center justify-between font-bold text-slate-800">
                  <div className="flex items-center gap-2.5">
                    <span className="material-symbols-outlined text-lg text-primary">file_present</span>
                    <span>Hồ sơ & Thư viện</span>
                  </div>
                </div>

                {/* Sub-items Tree */}
                <div className="pl-3.5 pr-1 py-1 space-y-1 border-l-2 border-blue-200 ml-4 my-1">
                  {[
                    { label: 'Hồ sơ & Chứng từ', icon: 'file_present', path: `/projects/${project.code || project.id}/documents` },
                    { label: 'Thư viện bản vẽ', icon: 'photo_library', path: `/projects/${project.code || project.id}/diagram` },
                    { label: 'Kho vật tư dự án', icon: 'inventory_2', path: `/projects/${project.code || project.id}/inventory` },
                    { label: 'Nhật ký hiện trường', icon: 'add_a_photo', path: `/projects/${project.code || project.id}/field-logs` },
                  ].map((sub) => {
                    const isSelected = location.pathname.includes(sub.path);
                    return (
                      <div
                        key={sub.path}
                        onClick={() => {
                          setIsNavSheetOpen(false);
                          navigate(sub.path);
                        }}
                        className={`p-2 rounded-lg border flex items-center justify-between cursor-pointer transition-all ${
                          isSelected
                            ? 'bg-blue-50/80 border-primary text-[#002060] font-bold shadow-2xs'
                            : 'bg-white border-slate-200 hover:bg-slate-50 text-slate-700'
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <span className={`material-symbols-outlined text-base ${isSelected ? 'text-primary' : 'text-slate-400'}`}>
                            {sub.icon}
                          </span>
                          <span>{sub.label}</span>
                        </div>
                        {isSelected && (
                          <span className="material-symbols-outlined text-primary text-sm font-bold">check</span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setIsNavSheetOpen(false)}
                className="w-full py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-slate-600 font-bold text-xs cursor-pointer"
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
