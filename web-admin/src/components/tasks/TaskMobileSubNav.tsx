import React from 'react';
import { useNavigate, useLocation } from 'react-router-dom';

export type TaskMobileTabKey = 'overview' | 'work_plan' | 'project_tasks' | 'direct_tasks' | 'my_tasks' | 'related_tasks';

interface TaskMobileSubNavProps {
  activeKey: TaskMobileTabKey;
}

export const TaskMobileSubNav: React.FC<TaskMobileSubNavProps> = ({ activeKey }) => {
  const navigate = useNavigate();

  const tabs: Array<{ key: TaskMobileTabKey; label: string; icon: string; path: string }> = [
    { key: 'overview', label: 'Tổng quan', icon: 'analytics', path: '/tasks-overview' },
    { key: 'work_plan', label: 'Kế hoạch', icon: 'calendar_month', path: '/work-plan' },
    { key: 'project_tasks', label: 'Dự án', icon: 'folder', path: '/task-assignment?tab=project_tasks' },
    { key: 'direct_tasks', label: 'Phát sinh', icon: 'bolt', path: '/task-assignment?tab=direct' },
    { key: 'my_tasks', label: 'Việc của tôi', icon: 'assignment_ind', path: '/my-tasks' },
    { key: 'related_tasks', label: 'Việc liên quan', icon: 'group', path: '/my-tasks?view=related' },
  ];

  return (
    <div className="md:hidden w-full bg-white border-b border-slate-200 select-none shrink-0 z-20">
      <div className="grid grid-cols-3 w-full">
        {tabs.map((tab) => {
          const isActive = activeKey === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => navigate(tab.path)}
              className={`py-2 px-1 text-[11px] text-center border-b border-r border-slate-200 flex items-center justify-center gap-1 whitespace-nowrap truncate cursor-pointer transition-colors ${
                isActive
                  ? 'bg-blue-50/40 text-[#002060] font-bold shadow-[inset_0_-2px_0_#002060]'
                  : 'bg-white text-slate-600 font-semibold hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              <span className="material-symbols-outlined text-[15px] shrink-0">{tab.icon}</span>
              <span className="truncate">{tab.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
