import { useSyncExternalStore } from 'react';

export interface UploadLockState {
  activeCount: number;
  totalCount: number;
  completedCount: number;
  currentFileName: string;
}

let state: UploadLockState = {
  activeCount: 0,
  totalCount: 0,
  completedCount: 0,
  currentFileName: '',
};

const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) {
    listener();
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): UploadLockState {
  return state;
}

/**
 * Đánh dấu bắt đầu tải 1 tệp lên hệ thống và trả về hàm done() để giải phóng khóa.
 */
export function beginUpload(fileName?: string): () => void {
  state = {
    activeCount: state.activeCount + 1,
    totalCount: state.totalCount + 1,
    completedCount: state.completedCount,
    currentFileName: fileName?.trim() || state.currentFileName,
  };
  emit();

  let called = false;
  return () => {
    if (called) return;
    called = true;

    const nextActive = Math.max(0, state.activeCount - 1);
    if (nextActive === 0) {
      state = {
        activeCount: 0,
        totalCount: 0,
        completedCount: 0,
        currentFileName: '',
      };
    } else {
      state = {
        ...state,
        activeCount: nextActive,
        completedCount: state.completedCount + 1,
      };
    }
    emit();
  };
}

/**
 * Giải phóng khẩn cấp trạng thái khóa upload nếu kết nối mạng bị treo.
 */
export function resetUploadLock(): void {
  if (state.activeCount === 0 && state.totalCount === 0) return;
  state = {
    activeCount: 0,
    totalCount: 0,
    completedCount: 0,
    currentFileName: '',
  };
  emit();
}

/**
 * Bọc tác vụ bất đồng bộ trong khóa upload toàn cục, luôn tự giải phóng trong khối finally.
 */
export async function withUploadLock<T>(fn: () => Promise<T>, label?: string): Promise<T> {
  const done = beginUpload(label);
  try {
    return await fn();
  } finally {
    done();
  }
}

export function useUploadLock(): UploadLockState {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
