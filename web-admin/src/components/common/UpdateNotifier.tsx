import { openExternalUrl } from '../../utils/nativeFileUtils';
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
  remoteBuildId?: string;
  loopDetected?: boolean;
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
  const [downloadProgress, setDownloadProgress] = useState<number | null>(null);
  const [electronDownloading, setElectronDownloading] = useState<{ version?: string; percent: number } | null>(null);
  const [androidPromptMsg, setAndroidPromptMsg] = useState<string | null>(null);
  const { setAvailableUpdateVersion, availableUpdateVersion, isUpdatingApp, setIsUpdatingApp } = useUIStore();

  const isUpdating = isRestarting || isUpdatingApp;
  const currentVer = state.version || availableUpdateVersion || '';

  const notifyNewVersion = useCallback(
    (ver: string, source: 'electron' | 'web', downloadUrl?: string, remoteBuildId?: string, loopDetected?: boolean) => {
      setState({
        visible: true,
        status: 'downloaded',
        version: ver,
        remoteBuildId,
        loopDetected,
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
        case 'available': {
          const ver = p.version || availableUpdateVersion || '';
          if (ver) {
            setAvailableUpdateVersion(ver);
            const hasNotifiedKey = `titsmart_notified_avail_${ver}`;
            if (!sessionStorage.getItem(hasNotifiedKey)) {
              sessionStorage.setItem(hasNotifiedKey, 'true');
              sendSystemNotification({
                id: `update-avail-${ver}`,
                title: `TITSMART có phiên bản mới v${ver}`,
                body: `Đang tự động tải bản cập nhật v${ver}...`,
              });
            }
          }
          setElectronDownloading({ version: ver, percent: 0 });
          break;
        }
        case 'downloading':
          setElectronDownloading((prev) => ({
            version: p.version || prev?.version || availableUpdateVersion || '',
            percent:
              typeof p.percent === 'number'
                ? Math.max(0, Math.min(100, Math.round(p.percent)))
                : (prev?.percent ?? 0),
          }));
          break;
        case 'downloaded':
          setElectronDownloading(null);
          if (p.version) {
            notifyNewVersion(p.version, 'electron');
          }
          break;
        case 'not-available':
          setElectronDownloading(null);
          break;
        case 'error':
          setElectronDownloading(null);
          console.warn('[UpdateNotifier] Electron auto-updater:', p.message);
          break;
        default:
          break;
      }
    });
  }, [notifyNewVersion, availableUpdateVersion, setAvailableUpdateVersion]);

  // ─── Web & Mobile In-App Update Checker ───
  const checkWebVersion = useCallback(async () => {
    try {
      const isCapacitorNative = !!(window as any).Capacitor?.isNativePlatform?.();
      const currentVerEnv = (import.meta.env.VITE_APP_VERSION || '1.0.0').trim();
      const currentBuildId = String((import.meta.env as any).VITE_APP_BUILD_ID || '').trim();

      // 1. Mobile Native APK: kiểm tra GitHub Releases để lấy link tải .apk
      if (isCapacitorNative) {
        const response = await fetch('https://api.github.com/repos/neitpm/Titsmart_task/releases/latest', {
          headers: { 'Accept': 'application/vnd.github.v3+json' },
        });
        if (!response.ok) return;
        const data = await response.json();
        const latestTag = (data.tag_name || '').replace(/^v/, '').trim();
        if (latestTag && compareVersions(latestTag, currentVerEnv) > 0) {
          const apkAsset = data.assets?.find((a: any) => a.name.toLowerCase().endsWith('.apk'));
          const downloadUrl =
            apkAsset?.browser_download_url ||
            `https://github.com/neitpm/Titsmart_task/releases/download/v${latestTag}/TITSMART-v${latestTag}.apk`;
          notifyNewVersion(latestTag, 'web', downloadUrl);
        }
        return;
      }

      // 2. Web / iOS PWA (Netlify): kiểm tra trực tiếp /version.json từ chính domain đang chạy
      if (window.location.protocol !== 'http:' && window.location.protocol !== 'https:') return;
      const versionUrl = `${window.location.origin}/version.json?t=${Date.now()}`;
      const response = await fetch(versionUrl, { cache: 'no-store' });
      if (!response.ok) return;
      const data = await response.json();
      const remoteVersion = String(data?.version || '').replace(/^v/, '').trim();
      const remoteBuildId = String(data?.buildId || '').trim();
      if (!remoteVersion) return;

      const hasNewerVersion = compareVersions(remoteVersion, currentVerEnv) > 0;
      const hasNewerBuild =
        remoteVersion === currentVerEnv &&
        Boolean(remoteBuildId) &&
        Boolean(currentBuildId) &&
        remoteBuildId !== currentBuildId;

      if (hasNewerVersion || hasNewerBuild) {
        const targetKey = `${remoteVersion}:${remoteBuildId}`;
        const prevTarget = sessionStorage.getItem('titsmart_update_target');
        const isLoop = prevTarget === targetKey;
        notifyNewVersion(remoteVersion, 'web', undefined, remoteBuildId, isLoop);
      } else if (remoteVersion === currentVerEnv && (!remoteBuildId || !currentBuildId || remoteBuildId === currentBuildId)) {
        sessionStorage.removeItem('titsmart_update_target');
      }
    } catch (err) {
      console.warn('[UpdateNotifier] Check release failed:', err);
    }
  }, [notifyNewVersion]);

  useEffect(() => {
    if (window.electronAPI) {
      const initialTimer = setTimeout(() => {
        window.electronAPI?.checkForUpdates();
      }, 1500);
      // Khi tab / cửa sổ active lại, gọi kiểm tra update
      const handleVisibility = () => {
        if (document.visibilityState === 'visible') {
          window.electronAPI?.checkForUpdates();
        }
      };
      document.addEventListener('visibilitychange', handleVisibility);
      return () => {
        clearTimeout(initialTimer);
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
      const targetVer = state.version || availableUpdateVersion || '';
      const downloadUrl = (state.message && state.message.startsWith('http'))
        ? state.message
        : `https://github.com/neitpm/Titsmart_task/releases/download/v${targetVer}/TITSMART-v${targetVer}.apk`;
      const appUpdater = (window as any).Capacitor?.Plugins?.AppUpdater;

      if (typeof appUpdater?.downloadAndInstallApk === 'function') {
        setAndroidPromptMsg(null);
        setDownloadProgress(0);
        let progressListener: { remove?: () => Promise<void> } | null = null;
        try {
          if (typeof appUpdater.addListener === 'function') {
            progressListener = await appUpdater.addListener('downloadProgress', (data: { percent?: number }) => {
              if (typeof data?.percent === 'number') {
                setDownloadProgress(data.percent);
              }
            });
          }

          const res = await appUpdater.downloadAndInstallApk({
            url: downloadUrl,
            fileName: targetVer ? `TITSMART-v${targetVer}.apk` : 'TITSMART-update.apk',
          });

          if (res?.status === 'PERMISSION_REQUIRED') {
            setAndroidPromptMsg("Vui lòng bật 'Cho phép cài ứng dụng từ nguồn này' cho TITSMART rồi bấm Cập nhật lại.");
          }
        } catch (err: any) {
          const msg = String(err?.message || '');
          if (msg.toLowerCase().includes('not implemented') || msg.toLowerCase().includes('unimplemented')) {
            openExternalUrl(downloadUrl).catch(() => { window.location.href = downloadUrl; });
          } else {
            setAndroidPromptMsg(msg || 'Không thể tải bản cập nhật. Vui lòng thử lại.');
          }
        } finally {
          await progressListener?.remove?.().catch(() => {});
          setDownloadProgress(null);
          setIsRestarting(false);
          setIsUpdatingApp(false);
        }
        return;
      }

      // Fallback cho APK bản cũ chưa có AppUpdaterPlugin
      openExternalUrl(downloadUrl).catch(() => { window.location.href = downloadUrl; });
      setTimeout(() => {
        setIsRestarting(false);
        setIsUpdatingApp(false);
      }, 3000);
      return;
    }

    // 3. Web Browser / iOS PWA: Dọn cache, giữ SW để không mất Web Push & ép WebKit tải lại index.html mới
    try {
      sessionStorage.setItem('titsmart_update_target', `${currentVer}:${state.remoteBuildId || ''}`);
      if ('caches' in window) {
        const cacheKeys = await caches.keys();
        await Promise.all(cacheKeys.map(k => caches.delete(k)));
      }
      if ('serviceWorker' in navigator) {
        const registrations = await navigator.serviceWorker.getRegistrations();
        await Promise.all(
          registrations.map(async (r) => {
            await r.update().catch(() => {});
            r.waiting?.postMessage({ type: 'SKIP_WAITING' });
          })
        );
      }
      await Promise.allSettled([
        fetch('/index.html', { cache: 'reload' }),
        fetch('/', { cache: 'reload' }),
      ]);
    } catch (err) {
      console.warn('Lỗi dọn cache web:', err);
    }

    setTimeout(() => {
      try {
        const nextUrl = `${window.location.origin}/?_v=${Date.now()}${window.location.hash || ''}`;
        window.location.replace(nextUrl);
      } catch (_) {
        window.location.reload();
      }
    }, 300);
  };

  return (
    <>
      {!state.visible && electronDownloading && (
        <div className="fixed bottom-4 left-4 z-[99990] w-72 bg-white border border-[#D4D4D8] p-3 shadow-lg text-xs space-y-1.5">
          <div className="flex items-center justify-between gap-2 font-bold text-[#18181B]">
            <span className="inline-flex items-center gap-1.5 truncate">
              <span className="material-symbols-outlined text-[16px] text-[#002060] animate-pulse">system_update</span>
              <span>
                Đang tải bản mới{electronDownloading.version ? ` v${electronDownloading.version}` : ''}
              </span>
            </span>
            <span className="tabular-nums text-[#002060] shrink-0">{electronDownloading.percent}%</span>
          </div>
          <div className="h-1.5 w-full bg-slate-100 overflow-hidden">
            <div
              className="h-full bg-[#002060] transition-all duration-200"
              style={{ width: `${electronDownloading.percent}%` }}
            />
          </div>
        </div>
      )}

      {/* ─── MODAL KHÓA MÀN HÌNH BẮT BUỘC CẬP NHẬT ─── */}
      {state.visible && (
        <div className="fixed inset-0 z-[99999] bg-slate-900/60 flex flex-col items-center justify-center gap-2.5 p-4">
          <button
            type="button"
            onClick={handleRestart}
            disabled={isUpdating}
            className="px-6 py-2.5 rounded-lg bg-[#002060] hover:bg-blue-900 text-white text-xs font-bold shadow-xl disabled:opacity-60 cursor-pointer transition-colors"
          >
            {downloadProgress !== null
              ? `Đang tải bản cập nhật... ${downloadProgress}%`
              : isUpdating
              ? 'Đang cập nhật...'
              : 'Cập nhật ngay'}
          </button>
          {(androidPromptMsg || state.loopDetected) && (
            <div className="max-w-xs bg-amber-50 text-amber-900 border border-amber-200 rounded-lg px-3 py-2 text-[11px] font-medium text-center leading-relaxed shadow-lg">
              {androidPromptMsg ||
                'Nếu chưa lên bản mới, vui lòng mở Safari tải lại trang hoặc xóa icon cũ và Thêm lại vào Màn hình chính.'}
            </div>
          )}
        </div>
      )}
    </>
  );
};

export default UpdateNotifier;
