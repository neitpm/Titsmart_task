import React, { useEffect, useState, useCallback } from 'react';
import { Modal } from './Modal';
import type { UpdateStatusPayload } from '@/types/electron';
import { useUIStore } from '../../services/uiStore';
import { useRealtimeStore } from '../../services/realtimeStore';
import { sendSystemNotification } from '../../services/systemNotificationService';

type UiState = {
  visible: boolean;
  status: 'available' | 'downloading' | 'downloaded' | 'error';
  version?: string;
  source?: 'electron' | 'web';
  message?: string;
};

const initialState: UiState = { visible: false, status: 'available' };

const POLL_INTERVAL = 5 * 60 * 1000; // 5 phút

function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const na = pa[i] || 0;
    const nb = pb[i] || 0;
    if (na > nb) return 1;
    if (na < nb) return -1;
  }
  return 0;
}

export const UpdateNotifier: React.FC = () => {
  const [state, setState] = useState<UiState>(initialState);
  const [isRestarting, setIsRestarting] = useState(false);
  const { setAvailableUpdateVersion, availableUpdateVersion, isUpdatingApp, setIsUpdatingApp } = useUIStore();

  const isUpdating = isRestarting || isUpdatingApp;
  const currentVer = state.version || availableUpdateVersion || '';

  const notifyNewVersion = useCallback((ver: string, source: 'electron' | 'web', downloadUrl?: string) => {
    setState({
      visible: true,
      status: 'downloaded',
      version: ver,
      source,
      message: downloadUrl,
    });
    setAvailableUpdateVersion(ver);

    // Gửi thông báo hệ thống ra ngoài ứng dụng (Desktop Windows / Mobile Phone)
    const hasNotifiedKey = `titsmart_notified_ver_${ver}`;
    if (!sessionStorage.getItem(hasNotifiedKey)) {
      sessionStorage.setItem(hasNotifiedKey, 'true');
      sendSystemNotification({
        id: `update-${ver}`,
        title: `TITSMART có phiên bản mới v${ver}`,
        body: `Bản cập nhật v${ver} đã sẵn sàng. Mở ứng dụng để cập nhật ngay!`,
      });
    }

    // Đưa thông báo cập nhật vào danh sách Thông báo (Quả chuông) để người dùng thấy rõ ràng
    try {
      const updateNotifId = `app-update-notif-${ver}`;
      const curNotifs = useRealtimeStore.getState().notifications || [];
      if (!curNotifs.some(n => n.id === updateNotifId)) {
        const updateNotifItem = {
          id: updateNotifId,
          title: `Cập nhật phần mềm TITSMART v${ver}`,
          message: `Đã có bản phát hành mới v${ver}. Bấm vào đây để khởi động lại và cập nhật ứng dụng ngay!`,
          timestamp: new Date().toISOString(),
          read: false,
          type: 'app_update',
          icon: 'system_update',
          link: '__RESTART_UPDATE__'
        };
        useRealtimeStore.setState({ notifications: [updateNotifItem, ...curNotifs] });
      }
    } catch (_) {}
  }, [setAvailableUpdateVersion]);

  // Cho phép kiểm tra hiển thị nút demo qua url ?demo_update=1 hoặc hash
  useEffect(() => {
    const search = window.location.search || (window.location.hash.includes('?') ? '?' + window.location.hash.split('?')[1] : '');
    const params = new URLSearchParams(search);
    if (params.get('demo_update') === '1' || params.get('demo_update') === 'true' || localStorage.getItem('titsmart_show_update_preview') === 'true') {
      notifyNewVersion('3.8.176', 'web');
    }
  }, [notifyNewVersion]);

  // ─── Electron auto-update listener ───
  useEffect(() => {
    const api = window.electronAPI;
    if (!api) return;

    api.onUpdateStatus((p: UpdateStatusPayload) => {
      switch (p.status) {
        case 'available':
          break;
        case 'downloaded':
          if (p.version) {
            notifyNewVersion(p.version, 'electron');
          }
          break;
        case 'error':
          console.warn('[UpdateNotifier] Electron auto-updater:', p.message);
          break;
        default:
          break;
      }
    });
  }, [notifyNewVersion]);

  // ─── Web & Mobile In-App Update Checker (GitHub Releases) ───
  const checkWebVersion = useCallback(async () => {
    try {
      const response = await fetch('https://api.github.com/repos/neitpm/Titsmart_task/releases/latest', {
        headers: { 'Accept': 'application/vnd.github.v3+json' }
      });
      if (!response.ok) return;
      const data = await response.json();
      const latestTag = (data.tag_name || '').replace(/^v/, '').trim();
      const currentVerEnv = import.meta.env.VITE_APP_VERSION || '1.0.0';

      if (latestTag && compareVersions(latestTag, currentVerEnv) > 0) {
        const apkAsset = data.assets?.find((a: any) => a.name.toLowerCase().endsWith('.apk'));
        const downloadUrl = apkAsset?.browser_download_url 
          || `https://github.com/neitpm/Titsmart_task/releases/download/v${latestTag}/TITSMART-v${latestTag}.apk`;

        notifyNewVersion(latestTag, 'web', downloadUrl);
      }
    } catch (err) {
      console.warn('[UpdateNotifier] Check release failed:', err);
    }
  }, [notifyNewVersion]);

  useEffect(() => {
    if (window.electronAPI) {
      // Khi tab / cửa sổ active lại, gọi kiểm tra update
      const handleVisibility = () => {
        if (document.visibilityState === 'visible') {
          window.electronAPI?.checkForUpdates();
        }
      };
      document.addEventListener('visibilitychange', handleVisibility);
      return () => {
        document.removeEventListener('visibilitychange', handleVisibility);
      };
    }

    checkWebVersion();
    const interval = setInterval(checkWebVersion, POLL_INTERVAL);
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        checkWebVersion();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [checkWebVersion]);

  const handleRestart = async () => {
    setIsRestarting(true);
    setIsUpdatingApp(true);

    // 1. Electron Desktop App: Gọi updater restart & install ngay lập tức
    if (state.source === 'electron') {
      try {
        window.electronAPI?.installUpdate();
      } catch (e) {
        console.error(e);
        setIsRestarting(false);
        setIsUpdatingApp(false);
      }
      return;
    }

    // 2. Mobile App (Capacitor Native APK)
    const isCapacitorNative = !!(window as any).Capacitor?.isNativePlatform?.();
    if (isCapacitorNative) {
      const downloadUrl = (state.message && state.message.startsWith('http')) 
        ? state.message 
        : `https://github.com/neitpm/Titsmart_task/releases/download/v${state.version || availableUpdateVersion}/TITSMART-v${state.version || availableUpdateVersion}.apk`;
      try {
        window.open(downloadUrl, '_system');
      } catch (_) {
        window.location.href = downloadUrl;
      }
      setTimeout(() => {
        setIsRestarting(false);
        setIsUpdatingApp(false);
      }, 3000);
      return;
    }

    // 3. Web Browser: Dọn sạch cache và tải lại trang tức thì
    try {
      if ('caches' in window) {
        const cacheKeys = await caches.keys();
        await Promise.all(cacheKeys.map(k => caches.delete(k)));
      }
      if ('serviceWorker' in navigator) {
        const registrations = await navigator.serviceWorker.getRegistrations();
        await Promise.all(registrations.map(r => r.unregister()));
      }
    } catch (err) {
      console.warn('Lỗi dọn cache web:', err);
    }

    setTimeout(() => {
      try {
        const url = new URL(window.location.href);
        url.searchParams.set('_v', Date.now().toString());
        window.location.replace(url.toString());
      } catch (_) {
        window.location.reload();
      }
    }, 300);
  };

  return (
    <>
      {/* ─── FLOATING BADGE NÚT TẢI LẠI (ĐÃ CHUẨN HÓA CHO CẢ MOBILE & DESKTOP) ─── */}
      {state.visible && (
        <Modal
          isOpen={state.visible}
          onClose={() => {}}
          title="Yêu cầu cập nhật phiên bản mới"
          size="sm"
          zIndexClass="z-[99999]"
          icon="system_update"
        >
          <div className="space-y-3 text-xs">
            <div className="bg-slate-50 p-3 rounded border border-slate-200 space-y-1">
              <div>
                <span className="text-slate-500">Phiên bản mới: </span>
                <span className="font-mono font-bold text-[#002060]">v{state.version || ''}</span>
              </div>
              <p className="text-slate-600 leading-relaxed">
                Hệ thống đã phát hành phiên bản mới với các bản sửa lỗi và tối ưu hiệu năng. Vui lòng cập nhật ngay để tiếp tục sử dụng.
              </p>
            </div>
            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={handleRestart}
                disabled={isUpdating}
                className="px-3 py-1.5 rounded bg-[#002060] hover:bg-blue-900 text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer"
              >
                <span className={`material-symbols-outlined text-[15px] ${isUpdating ? 'animate-spin' : ''}`}>
                  restart_alt
                </span>
                <span>{isUpdating ? 'Đang cập nhật...' : `Cập nhật ngay (v${state.version || ''})`}</span>
              </button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
};

export default UpdateNotifier;
