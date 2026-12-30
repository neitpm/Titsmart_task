import React from 'react';

interface ModuleToggleSwitchProps {
  checked: boolean;
  disabled?: boolean;
  onChange: () => void;
  ariaLabel?: string;
}

export const ModuleToggleSwitch: React.FC<ModuleToggleSwitchProps> = ({
  checked,
  disabled = false,
  onChange,
  ariaLabel,
}) => {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        if (!disabled) onChange();
      }}
      className={`relative inline-flex h-5 w-10 shrink-0 items-center rounded-full transition-colors ${
        disabled
          ? 'bg-[#E4E4E7] cursor-not-allowed'
          : checked
          ? 'bg-[#932616] cursor-pointer'
          : 'bg-[#D4D4D8] cursor-pointer'
      }`}
    >
      <span
        className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
          checked ? 'translate-x-5' : 'translate-x-0.5'
        }`}
      />
    </button>
  );
};
