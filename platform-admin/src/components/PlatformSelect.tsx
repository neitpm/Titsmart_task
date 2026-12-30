import React, { useEffect, useMemo, useRef, useState } from 'react';

export interface PlatformSelectOption {
  value: string;
  label: string;
  subLabel?: string;
}

interface PlatformSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: PlatformSelectOption[];
  placeholder?: string;
  searchable?: boolean;
  disabled?: boolean;
  className?: string;
}

export const PlatformSelect: React.FC<PlatformSelectProps> = ({
  value,
  onChange,
  options,
  placeholder = 'Chọn...',
  searchable = false,
  disabled = false,
  className = '',
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const rootRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const selected = useMemo(
    () => options.find((opt) => opt.value === value) || null,
    [options, value]
  );

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((opt) =>
      `${opt.label} ${opt.subLabel || ''} ${opt.value}`.toLowerCase().includes(q)
    );
  }, [options, query]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
    const handleClickOutside = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    if (searchable) {
      window.setTimeout(() => searchInputRef.current?.focus(), 0);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, searchable]);

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => {
          if (!disabled) setOpen((prev) => !prev);
        }}
        className={`w-full h-9 px-3 rounded-md border bg-white text-xs text-left flex items-center justify-between gap-2 transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
          open
            ? 'border-[#932616] ring-1 ring-[#932616]/20'
            : 'border-[#D4D4D8] hover:border-[#A1A1AA]'
        }`}
      >
        <span className={`truncate ${selected ? 'font-medium text-[#18181B]' : 'text-[#52525B]'}`}>
          {selected ? selected.label : placeholder}
        </span>
        <span
          className={`material-symbols-outlined text-[18px] text-[#52525B] shrink-0 transition-transform ${
            open ? 'rotate-180 text-[#932616]' : ''
          }`}
        >
          expand_more
        </span>
      </button>

      {open && (
        <div
          role="listbox"
          className="absolute left-0 right-0 mt-1 z-50 bg-white border border-[#D4D4D8] rounded-md overflow-hidden"
        >
          {searchable && (
            <div className="p-2 border-b border-[#E4E4E7] bg-[#F9FAFB]">
              <div className="relative">
                <span className="material-symbols-outlined text-[16px] text-[#52525B] absolute left-2.5 top-1/2 -translate-y-1/2">
                  search
                </span>
                <input
                  ref={searchInputRef}
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Tìm nhanh..."
                  className="w-full h-8 pl-8 pr-2.5 border border-[#D4D4D8] rounded bg-white text-xs text-[#18181B] outline-none focus:border-[#932616]"
                />
              </div>
            </div>
          )}

          <div className="max-h-60 overflow-y-auto divide-y divide-[#F4F4F5]">
            {filteredOptions.map((opt) => {
              const isSelected = opt.value === value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => {
                    onChange(opt.value);
                    setOpen(false);
                  }}
                  className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                    isSelected
                      ? 'bg-[#FFEDE9] text-[#660700] font-semibold'
                      : 'text-[#18181B] hover:bg-[#F9FAFB]'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate">{opt.label}</div>
                    {opt.subLabel && (
                      <div className="text-[11px] font-mono text-[#52525B] truncate">
                        {opt.subLabel}
                      </div>
                    )}
                  </div>
                  {isSelected && (
                    <span className="material-symbols-outlined text-[16px] text-[#932616] shrink-0">
                      check
                    </span>
                  )}
                </button>
              );
            })}
            {filteredOptions.length === 0 && (
              <div className="px-3 py-4 text-center text-xs text-[#52525B]">
                Không tìm thấy lựa chọn phù hợp.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
