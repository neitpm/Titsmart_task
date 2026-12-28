import React from 'react';

// ── 1. FORM INPUT ─────────────────────────────────────────────────────────────
export interface FormInputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  iconRight?: string;
  onIconRightClick?: () => void;
}

export const FormInput: React.FC<FormInputProps> = ({
  label,
  error,
  iconRight,
  onIconRightClick,
  className = '',
  id,
  ...props
}) => {
  const inputId = id || (label ? `input_${label.replace(/\s+/g, '_')}` : undefined);

  return (
    <div className="w-full space-y-1.5">
      {label && (
        <label htmlFor={inputId} className="block text-xs font-semibold text-slate-600 mb-1">
          {label}
        </label>
      )}
      <div className="relative flex items-center w-full">
        <input
          id={inputId}
          className={`h-10 md:h-9 w-full bg-white border ${
            error ? 'border-[#DC2626]' : 'border-slate-300 focus:border-[#002060]'
          } rounded-none px-3 text-[14px] md:text-xs font-normal text-slate-900 placeholder-slate-400 focus:outline-none disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed transition-colors ${
            iconRight ? 'pr-9' : ''
          } ${className}`}
          {...props}
        />
        {iconRight && (
          <button
            type="button"
            onClick={onIconRightClick}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-900 cursor-pointer"
          >
            <span className="material-symbols-outlined text-[18px]">{iconRight}</span>
          </button>
        )}
      </div>
      {error && <p className="text-[11px] font-medium text-[#DC2626] mt-1">{error}</p>}
    </div>
  );
};

// ── 2. FORM TEXTAREA ──────────────────────────────────────────────────────────
export interface FormTextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  error?: string;
}

export const FormTextarea: React.FC<FormTextareaProps> = ({
  label,
  error,
  className = '',
  id,
  ...props
}) => {
  const textareaId = id || (label ? `textarea_${label.replace(/\s+/g, '_')}` : undefined);

  return (
    <div className="w-full space-y-1.5">
      {label && (
        <label htmlFor={textareaId} className="block text-xs font-semibold text-slate-600 mb-1">
          {label}
        </label>
      )}
      <textarea
        id={textareaId}
        className={`min-h-[80px] w-full bg-white border ${
          error ? 'border-[#DC2626]' : 'border-slate-300 focus:border-[#002060]'
        } rounded-none p-2.5 text-[14px] md:text-xs font-normal text-slate-900 placeholder-slate-400 focus:outline-none disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed transition-colors ${className}`}
        {...props}
      />
      {error && <p className="text-[11px] font-medium text-[#DC2626] mt-1">{error}</p>}
    </div>
  );
};

// ── 3. FORM BUTTON ────────────────────────────────────────────────────────────
export interface FormButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'danger';
  isLoading?: boolean;
}

export const FormButton: React.FC<FormButtonProps> = ({
  children,
  variant = 'primary',
  isLoading = false,
  disabled,
  className = '',
  ...props
}) => {
  let variantClass = 'bg-[#002060] text-white hover:bg-[#00184A]';
  if (variant === 'secondary') {
    variantClass = 'bg-white border border-slate-300 text-slate-900 hover:bg-slate-50';
  } else if (variant === 'danger') {
    variantClass = 'bg-[#DC2626] text-white hover:bg-[#B91C1C]';
  }

  if (disabled || isLoading) {
    variantClass = 'bg-slate-200 text-slate-400 cursor-not-allowed border-transparent';
  }

  return (
    <button
      type="button"
      disabled={disabled || isLoading}
      className={`h-10 md:h-9 px-4 rounded-none font-semibold text-[14px] md:text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer select-none ${variantClass} ${className}`}
      {...props}
    >
      {isLoading ? (
        <div className="w-5 h-5 border-2 border-white/40 border-t-white rounded-full animate-spin shrink-0" />
      ) : (
        children
      )}
    </button>
  );
};

// ── 4. SECTION GROUP (iOS / Notion Style) ──────────────────────────────────────
export interface SectionGroupProps {
  title?: string;
  children: React.ReactNode;
  className?: string;
}

export const SectionGroup: React.FC<SectionGroupProps> = ({ title, children, className = '' }) => {
  return (
    <div className={`w-full space-y-1.5 ${className}`}>
      {title && (
        <div className="h-8 px-4 flex items-center text-[11px] font-semibold text-[#64748B] uppercase tracking-wider bg-transparent">
          {title}
        </div>
      )}
      <div className="bg-white border-y border-[#E2E8F0] divide-y divide-[#E2E8F0]">
        {children}
      </div>
    </div>
  );
};

// ── 5. SECTION ROW ITEM ───────────────────────────────────────────────────────
export interface SectionRowProps {
  label: string;
  value?: React.ReactNode;
  hint?: string;
  onClick?: () => void;
  isEditable?: boolean;
}

export const SectionRow: React.FC<SectionRowProps> = ({
  label,
  value,
  hint,
  onClick,
  isEditable = false,
}) => {
  return (
    <div
      onClick={onClick}
      className={`px-4 min-h-[48px] flex items-center justify-between gap-3 ${
        onClick ? 'cursor-pointer active:bg-slate-50 transition-colors' : ''
      }`}
    >
      <div className="min-w-0 flex-1">
        <span className="text-[14px] font-normal text-[#1E293B] block leading-tight">{label}</span>
        {hint && <span className="text-[11px] font-normal text-[#64748B] block mt-0.5">{hint}</span>}
      </div>

      <div className="flex items-center gap-1.5 text-right shrink-0">
        {typeof value === 'string' || typeof value === 'number' ? (
          <span className="text-[14px] font-normal text-[#64748B]">{value}</span>
        ) : (
          value
        )}
        {onClick && isEditable && (
          <span className="material-symbols-outlined text-[#94A3B8] text-base">chevron_right</span>
        )}
      </div>
    </div>
  );
};
