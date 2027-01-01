import React from 'react';
import { SidebarContainer } from './SidebarContainer';
import { Header } from './Header';
import { useUIStore } from '../../services/uiStore';
import { useAuthStore, isSystemAdmin } from '../../services/authStore';
import { RealtimeClock } from '../common/RealtimeClock';

interface LayoutProps {
  children: React.ReactNode;
}

export const Layout: React.FC<LayoutProps> = ({ children }) => {
  const user = useAuthStore(state => state.user);
  const isSysAdmin = isSystemAdmin(user);
  const appThemeMode = useUIStore(state => state.appThemeMode);
  const isSidebarExpanded = useUIStore(state => state.isSidebarExpanded);
  const sidebarShowToggleButton = useUIStore(state => state.sidebarShowToggleButton);
  const setIsSidebarExpanded = useUIStore(state => state.setIsSidebarExpanded);
  const isOpsErp = appThemeMode === 'ops_erp';
  const showTopErpHeader = isOpsErp && !isSysAdmin;
  const hideDesktopSidebar = isOpsErp && !isSysAdmin;

  React.useEffect(() => {
    if (!sidebarShowToggleButton) {
      setIsSidebarExpanded(false);
    }
  }, [sidebarShowToggleButton, setIsSidebarExpanded]);

  return (
    <div
      data-admin-console={isSysAdmin ? 'true' : undefined}
      className={`h-[100dvh] w-full ${isSysAdmin ? 'bg-white text-[#18181B] font-sans' : isOpsErp ? 'erp-grid-bg text-[#18181B] font-sans' : 'bg-app-bg text-slate-900 font-sans'} flex flex-col overflow-hidden relative`}
    >
      <SidebarContainer />

      <div className={`layout-content-wrapper ml-0 ${hideDesktopSidebar ? 'md:ml-0' : isSidebarExpanded ? (isSysAdmin ? 'md:ml-[228px]' : 'md:ml-[185px]') : 'md:ml-[56px]'} flex flex-col h-full flex-1 min-h-0 overflow-hidden md:transition-[margin] md:duration-300 md:ease-in-out relative pt-[env(safe-area-inset-top,0px)] pb-[env(safe-area-inset-bottom,0px)]`}>
        {showTopErpHeader && <Header />}
        <RealtimeClock />
        <main className={`flex-1 flex flex-col w-full max-w-full overflow-hidden min-h-0 ${isSysAdmin ? 'bg-white' : isOpsErp ? 'bg-[#F3F4F6]' : 'bg-app-bg'}`}>
          {children}
        </main>
      </div>
    </div>
  );
};
