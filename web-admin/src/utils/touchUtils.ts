import type { TouchEvent } from 'react';

const DOUBLE_TAP_MS = 350;
const lastTapAt = new WeakMap<object, number>();

/**
 * Điện thoại không có nhấp đúp chuột: hai lần chạm nhanh liên tiếp vào cùng một dòng
 * được coi như nhấp đúp. Chạm vào nút / ô nhập bên trong dòng thì không tính.
 * Trên máy tính, onDoubleClick gốc vẫn hoạt động như cũ.
 */
export const doubleTapTouch = (onDoubleTap: () => void) => (event: TouchEvent<HTMLElement>): void => {
  const target = event.target as HTMLElement | null;
  if (target && typeof target.closest === 'function' && target.closest('button, a, input, select, textarea, label')) {
    return;
  }

  const row = event.currentTarget;
  const now = Date.now();
  const previous = lastTapAt.get(row) ?? 0;
  if (now - previous < DOUBLE_TAP_MS) {
    lastTapAt.delete(row);
    onDoubleTap();
  } else {
    lastTapAt.set(row, now);
  }
};
