import React, { useState, useRef, useEffect } from 'react';
import ReactDOM from 'react-dom';
import { ChevronDown } from 'lucide-react';

interface CustomSelectProps extends Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'onChange'> {
  placeholder?: string;
  value?: string | number;
  onChange?: (e: any) => void;
  children?: React.ReactNode;
  searchable?: boolean;
  allowCustomInput?: boolean;
  variant?: 'default' | 'admin' | 'toolbar';
}

export const CustomSelect: React.FC<CustomSelectProps> = ({
  value,
  onChange,
  children,
  className = '',
  disabled = false,
  required = false,
  searchable = false,
  allowCustomInput = false,
  variant = 'default',
  placeholder,
  ...rest
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [dropdownStyle, setDropdownStyle] = useState<React.CSSProperties>({});
  const containerRef = useRef<HTMLDivElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const options: { value: string | number; label: React.ReactNode; className?: string; disabled?: boolean }[] = [];

  const collectOptions = (nodes: React.ReactNode) => {
    React.Children.toArray(nodes).forEach((child: any) => {
      if (!React.isValidElement(child)) return;
      if (child.type === React.Fragment) {
        collectOptions((child as React.ReactElement).props.children);
      } else if (child.type === 'option') {
        const childElement = child as React.ReactElement;
        options.push({
          value: childElement.props.value !== undefined ? childElement.props.value : childElement.props.children,
          label: childElement.props.children,
          className: childElement.props.className,
          disabled: Boolean(childElement.props.disabled)
        });
      }
    });
  };
  collectOptions(children);

  const selectedOption = options.find((opt) => String(opt.value) === String(value));
  const isUuid = typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
  const displayLabel = selectedOption
    ? selectedOption.label
    : (allowCustomInput && value
        ? String(value)
        : (isUuid ? (placeholder || '-- Không có --') : (value && value !== 'default' ? String(value) : (placeholder || ''))));

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        containerRef.current && 
        !containerRef.current.contains(target) &&
        (!dropdownRef.current || !dropdownRef.current.contains(target))
      ) {
        setIsOpen(false);
      }
    };

    const handleExternalScroll = (event: Event) => {
      if (dropdownRef.current && dropdownRef.current.contains(event.target as Node)) {
        return;
      }
      setIsOpen(false);
    };

    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside, true);
      window.addEventListener('scroll', handleExternalScroll, true);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside, true);
      window.removeEventListener('scroll', handleExternalScroll, true);
    };
  }, [isOpen]);

  const openDropdown = () => {
    if (disabled || isOpen) return;
    if (containerRef.current) {
      const rect = containerRef.current.getBoundingClientRect();
      const dropdownHeight = Math.min(options.length * 34 + 8, 240);
      const spaceBelow = window.innerHeight - rect.bottom;

      const targetWidth = Math.max(rect.width, 260);
      const safeLeft = Math.max(8, Math.min(rect.left, window.innerWidth - targetWidth - 8));

      if (spaceBelow < dropdownHeight && rect.top > dropdownHeight) {
        setDropdownStyle({
          position: 'fixed',
          bottom: window.innerHeight - rect.top + 2,
          left: safeLeft,
          minWidth: targetWidth,
          maxWidth: '94vw',
          zIndex: 999999,
        });
      } else {
        setDropdownStyle({
          position: 'fixed',
          top: rect.bottom + 2,
          left: safeLeft,
          minWidth: targetWidth,
          maxWidth: '94vw',
          zIndex: 999999,
        });
      }
    }
    if (allowCustomInput) {
      setSearchTerm(value ? String(value) : "");
    } else {
      setSearchTerm("");
    }
    setIsOpen(true);
  };

  const toggleDropdown = () => {
    if (isOpen) setIsOpen(false);
    else openDropdown();
  };

  const handleSelect = (val: string | number) => {
    if (!isOpen) return;
    setIsOpen(false);
    setSearchTerm('');
    if (onChange) {
      // Đảm bảo trình duyệt kịp vẽ lại (đóng dropdown) trước khi xử lý state nặng
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          onChange({ target: { value: val } } as any);
        });
      });
    }
  };

  const hasPadding = className.includes('px-') || className.includes('py-') || className.includes('p-');
  const hasBg = className.includes('bg-');
  const hasBorder = className.includes('border');
  const hasRounded = className.includes('rounded');

  // Tránh dùng Regex Lookbehind (?<=) vì gây UI Crash trên Safari / iOS < 16.4
  const tokens = className.split(/\s+/).filter(Boolean);
  const isAdminVariant = variant === 'admin';
  const isToolbarVariant = variant === 'toolbar';

  const layoutClasses = tokens.filter(t => 
    t.startsWith('flex-') || 
    t.startsWith('w-') || 
    t.startsWith('h-') || 
    t.startsWith('min-w-') || 
    t.startsWith('max-w-') || 
    t.startsWith('min-h-') || 
    t.startsWith('max-h-') || 
    ['hidden', 'block', 'inline-block', 'shrink-0'].includes(t)
  ).join(' ') || (isToolbarVariant ? 'inline-block w-auto shrink-0' : 'inline-block w-full');

  const fontSizeToken = tokens.find(t => 
    t === 'text-xs' ||
    t === 'text-sm' ||
    t === 'text-base' ||
    t === 'text-lg' ||
    t === 'text-xl' ||
    t === 'text-2xl' ||
    /^text-\[\d+px\]$/.test(t)
  );
  const fontSizeClass = fontSizeToken || 'text-xs';

  const innerClassName = tokens.filter(t => 
    !t.startsWith('flex-') && 
    !t.startsWith('w-') && 
    !t.startsWith('h-') && 
    !t.startsWith('min-w-') && 
    !t.startsWith('max-w-') && 
    !t.startsWith('min-h-') && 
    !t.startsWith('max-h-') && 
    !['hidden', 'block', 'inline-block', 'shrink-0'].includes(t)
  ).join(' ');

  const triggerClassName = isToolbarVariant
    ? `relative inline-flex items-center justify-between gap-1.5 min-w-0 whitespace-nowrap ${
        tokens.some(t => t.startsWith('h-') || t.startsWith('!h-')) ? '' : 'h-9 md:h-8'
      } ${hasPadding ? '' : 'px-2.5'} ${hasBg ? '' : isOpen ? 'bg-slate-100' : 'bg-transparent'} ${
        hasBorder ? '' : 'border border-transparent'
      } ${hasRounded ? '' : 'rounded-md'} text-left text-xs font-semibold focus:outline-none transition-colors cursor-pointer ${
        disabled
          ? 'opacity-60 cursor-not-allowed text-slate-400'
          : isOpen
            ? 'text-[#002060]'
            : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
      } ${innerClassName}`.replace(/focus:ring-[^\s]+/g, '')
    : `relative flex items-center justify-between min-w-0 w-full ${
        isAdminVariant ? (tokens.some(t => t.startsWith('h-')) ? 'h-full' : 'h-9') : 'h-full'
      } ${
        hasPadding ? '' : 'px-3 py-1.5'
      } ${hasBg ? '' : 'bg-white'} ${
        hasBorder ? '' : isAdminVariant ? 'border border-[#D4D4D8]' : 'border border-slate-300'
      } ${hasRounded ? '' : isAdminVariant ? 'rounded-md' : 'rounded-none'} text-left focus:outline-none transition-colors cursor-pointer ${
        disabled
          ? isAdminVariant
            ? 'opacity-60 cursor-not-allowed bg-[#F4F4F5] text-[#52525B]'
            : 'opacity-60 cursor-not-allowed bg-slate-100 text-slate-500'
          : isAdminVariant
            ? 'text-[#18181B] hover:border-[#932616]/60'
            : 'hover:border-[#002060]/60'
      } ${
        isOpen
          ? isAdminVariant
            ? 'ring-1 ring-[#932616]/25 border-[#932616]'
            : 'ring-1 ring-[#002060]/20 border-[#002060]'
          : ''
      } ${innerClassName}`.replace(/focus:ring-[^\s]+/g, '');

  const extractText = (node: any): string => {
    if (typeof node === "string" || typeof node === "number") return String(node);
    if (Array.isArray(node)) return node.map(extractText).join("");
    if (node && typeof node === "object" && node.props && node.props.children) return extractText(node.props.children);
    return "";
  };
  const normalizeVN = (str: string) => {
    return str
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'D')
      .toLowerCase();
  };
  const filteredOptions = searchable 
    ? options.filter(opt => {
        const optionText = normalizeVN(extractText(opt.label));
        const searchWords = normalizeVN(searchTerm).trim().split(/\s+/).filter(Boolean);
        return searchWords.every(word => optionText.includes(word));
      }) 
    : options;

  const dropdownEl = isOpen && !disabled ? (
    <div
      ref={dropdownRef}
      style={dropdownStyle}
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      className={`bg-white ${isAdminVariant ? 'rounded-md shadow-sm border border-[#D4D4D8]' : isToolbarVariant ? 'rounded-md shadow-sm border border-slate-200' : 'rounded-none shadow-lg border border-slate-300'} py-1 max-h-60 overflow-auto custom-scrollbar text-left`}
    >
      
      {filteredOptions.length === 0 ? (
        <div className={`px-2.5 py-1.5 text-slate-500 italic text-center ${fontSizeClass}`}>Trống</div>
      ) : (
        filteredOptions.map((option, idx) => (
          <div
            key={String(option.value) + idx}
            aria-disabled={option.disabled || undefined}
            className={`px-2.5 py-1.5 transition-colors text-[12px] leading-snug whitespace-nowrap ${option.className || ''} ${
              option.disabled
                ? 'opacity-50 cursor-not-allowed bg-slate-50/70 text-rose-500'
                : String(value) === String(option.value)
                ? isAdminVariant
                  ? 'bg-[#F9FAFB] text-[#932616] font-semibold cursor-pointer'
                  : 'bg-blue-50 text-[#002060] font-semibold cursor-pointer'
                : isAdminVariant
                  ? 'hover:bg-[#F3F4F6] text-[#18181B] cursor-pointer'
                  : 'hover:bg-slate-50 cursor-pointer'
            } ${!option.className && !option.disabled && !isAdminVariant ? 'text-slate-700' : ''}`}
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (!option.disabled) handleSelect(option.value);
            }}
          >
            {option.label}
          </div>
        ))
      )}
    </div>
  ) : null;

  return (
    <div className={`relative ${layoutClasses} min-w-0`} ref={containerRef}>
      
      {searchable ? (
        <div 
          className={triggerClassName} 
          onClick={(e) => {
            e.stopPropagation();
            toggleDropdown();
          }} 
          style={{ cursor: disabled ? "not-allowed" : "pointer" }}
        >
          <input
            type="text"
            className={`w-full h-full bg-transparent border-none outline-none pr-7 truncate cursor-pointer ${fontSizeClass}`}
            style={{ color: "inherit", fontWeight: "inherit", margin: 0, paddingLeft: 0, paddingTop: 0, paddingBottom: 0, paddingRight: '1.75rem' }}
            placeholder={isOpen ? "Tìm kiếm..." : "-- Chọn --"}
            disabled={disabled}
            value={isOpen ? searchTerm : (allowCustomInput ? String(value || "") : ((typeof displayLabel === "string" ? displayLabel : extractText(displayLabel)) || ""))}
            onChange={(e) => {
              setSearchTerm(e.target.value);
              if (!isOpen) openDropdown();
              if (allowCustomInput && onChange) {
                onChange({ target: { value: e.target.value } } as any);
              }
            }}
            onFocus={() => openDropdown()}
            onClick={(e) => {
              e.stopPropagation();
              if (!isOpen) openDropdown();
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                const firstEnabled = filteredOptions.find((o) => !o.disabled);
                if (firstEnabled) {
                  handleSelect(firstEnabled.value);
                } else if (allowCustomInput) {
                  handleSelect(searchTerm);
                }
              }
            }}
          />
          <span 
            className="absolute inset-y-0 right-0 flex items-center pr-2 cursor-pointer"
            onClick={(e) => {
              e.stopPropagation();
              toggleDropdown();
            }}
          >
            {isAdminVariant ? (
              <span className={`material-symbols-outlined text-[18px] text-[#52525B] transition-transform duration-200 ${isOpen ? 'rotate-180 text-[#932616]' : ''}`}>
                expand_more
              </span>
            ) : (
              <ChevronDown className={`w-4 h-4 text-slate-500 transition-transform duration-200 ${isOpen ? "rotate-180 text-primary" : ""}`} />
            )}
          </span>
        </div>
      ) : (
        <button
          type="button"
          className={triggerClassName}
          onClick={(e) => {
            e.stopPropagation();
            toggleDropdown();
          }}
          disabled={disabled}
        >
          <span className={`block truncate min-w-0 flex-1 ${isToolbarVariant ? 'pr-4' : className.includes('px-1') || className.includes('text-[11px]') || className.includes('text-xs') ? 'pr-4' : 'pr-6'}`} title={typeof displayLabel === "string" ? displayLabel : ""}>{displayLabel || "\u00A0"}</span>
          <span className={`absolute inset-y-0 right-0 flex items-center ${isAdminVariant ? 'pr-2' : isToolbarVariant ? 'pr-1.5' : 'pr-1'}`}>
            {isAdminVariant ? (
              <span className={`material-symbols-outlined text-[18px] text-[#52525B] transition-transform duration-200 ${isOpen ? 'rotate-180 text-[#932616]' : ''}`}>
                expand_more
              </span>
            ) : (
              <ChevronDown className={`w-3.5 h-3.5 text-slate-500 transition-transform duration-200 ${isOpen ? (isToolbarVariant ? "rotate-180 text-[#002060]" : "rotate-180 text-primary") : ""}`} />
            )}
          </span>
        </button>
      )}


      {required && (
        <input
          type="text"
          required
          value={value === undefined || value === null || value === '' ? '' : String(value)}
          onChange={() => {}}
          className="absolute opacity-0 w-0 h-0 pointer-events-none"
          tabIndex={-1}
        />
      )}

      {typeof document !== 'undefined' && ReactDOM.createPortal(dropdownEl, document.body)}
    </div>
  );
};
