import React from 'react';
import { SidebarContainer } from './SidebarContainer';
import { useUIStore } from '../../services/uiStore';
import { RealtimeClock } from '../common/RealtimeClock';
import { BottomTabBar } from './BottomTabBar';

interface LayoutProps {
  children: React.ReactNode;
}

export const Layout: React.FC<LayoutProps> = ({ children }) => {
  const isSidebarExpanded = useUIStore(state => state.isSidebarExpanded);
  const sidebarShowToggleButton = useUIStore(state => state.sidebarShowToggleButton);
  const setIsSidebarExpanded = useUIStore(state => state.setIsSidebarExpanded);

  React.useEffect(() => {
    if (!sidebarShowToggleButton) {
      setIsSidebarExpanded(false);
    }
  }, [sidebarShowToggleButton, setIsSidebarExpanded]);

  return (
    <div className="h-[100dvh] w-full bg-slate-50 text-slate-800 flex flex-col font-sans overflow-hidden relative">
      <SidebarContainer />
      
      <div className={`layout-content-wrapper ml-0 ${isSidebarExpanded ? 'md:ml-[56px] lg:ml-[185px]' : 'md:ml-[56px]'} flex flex-col h-full flex-1 min-h-0 overflow-hidden transition-all duration-300 ease-in-out relative pt-[env(safe-area-inset-top,0px)] pb-[env(safe-area-inset-bottom,0px)]`}>
        <RealtimeClock />
        <main className="flex-1 bg-slate-50 flex flex-col w-full max-w-full overflow-hidden min-h-0">{children}</main>
        <BottomTabBar />
      </div>
    </div>
  );
};
