import { create } from 'zustand';

export type ToastType = 'success' | 'info' | 'warning' | 'error';

export interface ToastItem {
  id: string;
  message: string;
  type: ToastType;
  duration: number;
}

interface ToastStoreState {
  toasts: ToastItem[];
  showToast: (message: string, type?: ToastType, duration?: number) => string;
  removeToast: (id: string) => void;
  pauseToast: (id: string) => void;
  resumeToast: (id: string) => void;
  clearToasts: () => void;
}

const MAX_VISIBLE_TOASTS = 3;

interface TimerMeta {
  timerId: ReturnType<typeof setTimeout> | null;
  startedAt: number;
  remaining: number;
}

const toastTimers = new Map<string, TimerMeta>();
let toastSequence = 0;

const getDefaultDuration = (type: ToastType): number =>
  type === 'warning' || type === 'error' ? 4500 : 2800;

const clearTimerEntry = (id: string) => {
  const entry = toastTimers.get(id);
  if (entry?.timerId) {
    clearTimeout(entry.timerId);
  }
  toastTimers.delete(id);
};

const scheduleTimer = (id: string, duration: number, removeFn: (id: string) => void) => {
  clearTimerEntry(id);
  const timerId = setTimeout(() => {
    clearTimerEntry(id);
    removeFn(id);
  }, duration);
  toastTimers.set(id, {
    timerId,
    startedAt: Date.now(),
    remaining: duration,
  });
};

export const useToastStore = create<ToastStoreState>((set, get) => ({
  toasts: [],

  showToast: (rawMessage, type = 'success', customDuration) => {
    const message = String(rawMessage || '').trim();
    if (!message) return '';

    const duration = typeof customDuration === 'number' && customDuration > 0
      ? customDuration
      : getDefaultDuration(type);

    const existing = get().toasts.find((t) => t.message === message);
    if (existing) {
      set((state) => ({
        toasts: state.toasts.map((t) =>
          t.id === existing.id ? { ...t, type, duration } : t
        ),
      }));
      scheduleTimer(existing.id, duration, get().removeToast);
      return existing.id;
    }

    const id = `toast_${Date.now()}_${++toastSequence}`;
    const nextItem: ToastItem = { id, message, type, duration };

    set((state) => {
      // Prepend newest item so flex-col-reverse displays it closest to bottom
      const combined = [nextItem, ...state.toasts];
      const kept = combined.slice(0, MAX_VISIBLE_TOASTS);
      const dropped = combined.slice(MAX_VISIBLE_TOASTS);
      dropped.forEach((d) => clearTimerEntry(d.id));
      return { toasts: kept };
    });

    scheduleTimer(id, duration, get().removeToast);
    return id;
  },

  removeToast: (id) => {
    clearTimerEntry(id);
    set((state) => ({
      toasts: state.toasts.filter((t) => t.id !== id),
    }));
  },

  pauseToast: (id) => {
    const entry = toastTimers.get(id);
    if (!entry || !entry.timerId) return;
    clearTimeout(entry.timerId);
    const elapsed = Date.now() - entry.startedAt;
    const remaining = Math.max(400, entry.remaining - elapsed);
    toastTimers.set(id, {
      timerId: null,
      startedAt: Date.now(),
      remaining,
    });
  },

  resumeToast: (id) => {
    const exists = get().toasts.some((t) => t.id === id);
    if (!exists) {
      clearTimerEntry(id);
      return;
    }
    const entry = toastTimers.get(id);
    if (!entry || entry.timerId) return;
    scheduleTimer(id, entry.remaining, get().removeToast);
  },

  clearToasts: () => {
    toastTimers.forEach((entry) => {
      if (entry.timerId) clearTimeout(entry.timerId);
    });
    toastTimers.clear();
    set({ toasts: [] });
  },
}));

export const showToast = (message: string, type: ToastType = 'success', duration?: number): string =>
  useToastStore.getState().showToast(message, type, duration);
