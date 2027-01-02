import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export interface RowActionItem {
  key: string;
  label: string;
  icon?: string;
  onClick: () => void;
  danger?: boolean;
  disabled?: boolean;
  hidden?: boolean;
  badgeCount?: number;
}

export interface RowActionMenuProps {
  items: RowActionItem[];
  badgeCount?: number;
  title?: string;
}

export const RowActionMenu: React.FC<RowActionMenuProps> = ({
  items,
  badgeCount = 0,
  title = 'Thao tác',
}) => {
  const visibleItems = items.filter((item) => !item.hidden);
  const [isOpen, setIsOpen] = useState(false);
  const [coords, setCoords] = useState<{ top?: number; bottom?: number; left: number } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const updatePosition = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const menuWidth = 208;
    const estimatedHeight = Math.min(visibleItems.length * 36 + 16, 360);
    let left = rect.right - menuWidth;
    if (left < 8) left = 8;
    if (left + menuWidth > window.innerWidth - 8) {
      left = Math.max(8, window.innerWidth - 8 - menuWidth);
    }

    const spaceBelow = window.innerHeight - rect.bottom;
    if (spaceBelow < estimatedHeight && rect.top > estimatedHeight) {
      setCoords({ bottom: window.innerHeight - rect.top + 4, left });
    } else {
      setCoords({ top: rect.bottom + 4, left });
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    updatePosition();

    const handleCloseOnScroll = () => setIsOpen(false);
    const handleResize = () => updatePosition();
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        (triggerRef.current && triggerRef.current.contains(target)) ||
        (menuRef.current && menuRef.current.contains(target))
      ) {
        return;
      }
      setIsOpen(false);
    };

    window.addEventListener('resize', handleResize);
    window.addEventListener('scroll', handleCloseOnScroll, true);
    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handleClickOutside);

    return () => {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('scroll', handleCloseOnScroll, true);
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isOpen, visibleItems.length]);

  if (visibleItems.length === 0) return null;

  const badgeText = badgeCount > 99 ? '99+' : String(badgeCount);

  return (
    <div
      className="relative inline-flex items-center justify-center"
      onClick={(e) => e.stopPropagation()}
    >
      <button
        ref={triggerRef}
        type="button"
        title={title}
        aria-label={title}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        onClick={(e) => {
          e.stopPropagation();
          setIsOpen((prev) => !prev);
        }}
        className={`relative w-7 h-7 rounded-full inline-flex items-center justify-center text-slate-600 transition-colors cursor-pointer ${
          isOpen ? 'bg-slate-200/80 text-slate-900' : 'hover:bg-slate-100 hover:text-slate-900'
        }`}
      >
        <span className="material-symbols-outlined text-[18px]">more_horiz</span>
        {badgeCount > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[15px] h-[15px] px-1 rounded-full bg-rose-600 text-white text-[11px] font-bold leading-none inline-flex items-center justify-center tabular-nums">
            {badgeText}
          </span>
        )}
      </button>

      {isOpen &&
        coords &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            onClick={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            style={{
              position: 'fixed',
              top: coords.top !== undefined ? `${coords.top}px` : undefined,
              bottom: coords.bottom !== undefined ? `${coords.bottom}px` : undefined,
              left: `${coords.left}px`,
              zIndex: 10500,
            }}
            className="w-52 bg-white border border-slate-200 rounded-lg shadow-xl py-1 text-left select-none"
          >
            {visibleItems.map((item) => (
              <button
                key={item.key}
                type="button"
                role="menuitem"
                disabled={item.disabled}
                onClick={(e) => {
                  e.stopPropagation();
                  if (item.disabled) return;
                  setIsOpen(false);
                  item.onClick();
                }}
                className={`w-full px-3 py-2 text-xs font-semibold flex items-center justify-between gap-2 transition-colors ${
                  item.disabled
                    ? 'text-slate-400 cursor-not-allowed opacity-60'
                    : item.danger
                      ? 'text-rose-700 hover:bg-rose-50 cursor-pointer'
                      : 'text-slate-700 hover:bg-slate-50 cursor-pointer'
                }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  {item.icon && (
                    <span
                      className={`material-symbols-outlined text-[16px] shrink-0 ${
                        item.disabled
                          ? 'text-slate-400'
                          : item.danger
                            ? 'text-rose-600'
                            : 'text-slate-500'
                      }`}
                    >
                      {item.icon}
                    </span>
                  )}
                  <span className="truncate">{item.label}</span>
                </span>
                {typeof item.badgeCount === 'number' && item.badgeCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-rose-600 text-white text-[11px] font-bold leading-none tabular-nums shrink-0">
                    {item.badgeCount > 99 ? '99+' : item.badgeCount}
                  </span>
                )}
              </button>
            ))}
          </div>,
          document.body
        )}
    </div>
  );
};
