import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuthStore, hasPermission } from '../../services/authStore';

export interface SharedTaskTabsProps {
  activeTab: 'project_tasks' | 'unassigned' | 'assigned' | 'completed' | 'direct' | 'my-tasks' | 'my-tasks-completed' | 'work-plan';
  onTabChange?: (tab: 'project_tasks' | 'unassigned' | 'assigned' | 'completed' | 'direct' | 'my-tasks' | 'work-plan') => void;
  myTasksSubTab?: 'pending' | 'in_progress' | 'completed';
  onMyTasksSubTabChange?: (subTab: 'pending' | 'in_progress' | 'completed') => void;
  category?: 'project' | 'direct';
  onCategoryChange?: (category: 'project' | 'direct') => void;
}

export const SharedTaskTabs: React.FC<SharedTaskTabsProps> = ({ 
  activeTab, 
  onTabChange, 
  category = 'project',
  onCategoryChange
}) => {
  const navigate = useNavigate();
  const user = useAuthStore(s => s.user);
  const isAdmin = user?.role === 'admin' || user?.role === 'Quản trị viên' || user?.role === 'pm' || user?.username === 'admin' || hasPermission(user, 'ASSIGN_TASKS');

  const isWorkPlan = activeTab === 'work-plan';
  const isDirectTab = (category === 'direct' || activeTab === 'direct') && !isWorkPlan;
  const isProjectTab = !isDirectTab && !isWorkPlan && (activeTab === 'project_tasks' || activeTab === 'unassigned' || activeTab === 'assigned' || activeTab === 'completed');
  const isMyTasksTab = activeTab === 'my-tasks' || activeTab === 'my-tasks-completed';

  const tabBtnClass = (active: boolean) =>
    `h-[44px] px-3.5 flex items-center justify-center text-xs transition-colors whitespace-nowrap cursor-pointer select-none relative ${
      active
        ? 'text-[#0F172A] font-bold border-b-2 border-b-[#2563EB]'
        : 'text-[#64748B] font-medium hover:text-[#0F172A]'
    }`;

  return (
    <div className="h-[44px] w-full max-w-full overflow-x-auto custom-scrollbar flex items-center bg-white border-b border-[#E2E8F0] shrink-0 gap-1 px-2">
      <button 
        type="button"
        onClick={() => {
          if (onCategoryChange) onCategoryChange('project');
          else if (onTabChange) onTabChange('project_tasks');
          else navigate(isAdmin ? '/task-assignment?tab=project_tasks' : '/my-tasks?category=project');
        }}
        className={tabBtnClass(isProjectTab)}
      >
        Dự án
      </button>

      <button
        type="button"
        onClick={() => {
          if (onCategoryChange) onCategoryChange('direct');
          else if (onTabChange) onTabChange('direct');
          else navigate(isAdmin ? '/task-assignment?tab=direct' : '/my-tasks?category=direct');
        }}
        className={tabBtnClass(isDirectTab)}
      >
        Phát sinh
      </button>

      <button
        type="button"
        onClick={() => {
          if (activeTab !== 'my-tasks') navigate('/my-tasks');
        }}
        className={tabBtnClass(isMyTasksTab)}
      >
        Việc của tôi
      </button>

      <button
        type="button"
        onClick={() => {
          if (activeTab !== 'work-plan') navigate('/work-plan');
        }}
        className={tabBtnClass(isWorkPlan)}
      >
        Kế hoạch
      </button>
    </div>
  );
};
