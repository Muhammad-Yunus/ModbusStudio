interface RockerSwitchProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  label?: string;
  size?: 'sm' | 'md';
  disabled?: boolean;
}

/**
 * Animated neobrutalist toggle switch ("saklar") matching the exact
 * Modbus Studio ink border, hard offset shadow, and royal-blue / sunny-yellow palette.
 */
export function RockerSwitch({
  checked,
  onChange,
  label,
  size = 'sm',
  disabled = false,
}: RockerSwitchProps) {
  const isMd = size === 'md';
  const trackSize = isMd ? 'w-[60px] h-[30px]' : 'w-[50px] h-[26px]';
  const knobSize = isMd ? 'w-[22px] h-[22px]' : 'w-[18px] h-[18px]';
  const translateOn = isMd ? 'translate-x-[30px]' : 'translate-x-[24px]';

  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label ?? (checked ? 'Turn off coil' : 'Turn on coil')}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`group relative inline-flex items-center rounded-full border-2 border-[var(--ms-ink)] shadow-[2px_2px_0px_var(--ms-shadow-color)] transition-colors duration-200 cursor-pointer shrink-0 select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#315eff] disabled:opacity-50 disabled:cursor-not-allowed active:translate-x-[1px] active:translate-y-[1px] active:shadow-[1px_1px_0px_var(--ms-shadow-color)] ${trackSize} ${
        checked ? 'bg-[#315eff]' : 'bg-[var(--ms-card-subtle)]'
      }`}
    >
      {/* Subtle 1 / 0 embossed symbol inside the switch track */}
      <span
        aria-hidden="true"
        className={`absolute left-1.5 text-[9px] font-extrabold leading-none transition-opacity duration-150 ${
          checked ? 'opacity-100 text-white' : 'opacity-0'
        }`}
      >
        ON
      </span>
      <span
        aria-hidden="true"
        className={`absolute right-1.5 text-[9px] font-extrabold leading-none transition-opacity duration-150 ${
          checked ? 'opacity-0' : 'opacity-100 text-[var(--ms-muted)]'
        }`}
      >
        OFF
      </span>

      {/* Animated sliding knob */}
      <span
        className={`relative z-10 ml-[2px] rounded-full border-[1.5px] border-[#111111] transition-transform duration-200 ease-out flex items-center justify-center ${knobSize} ${
          checked
            ? `${translateOn} bg-[#ffcf33]`
            : 'translate-x-0 bg-white'
        }`}
      >
        <span
          className={`rounded-full transition-colors duration-150 ${
            isMd ? 'w-1.5 h-1.5' : 'w-1 h-1'
          } ${checked ? 'bg-[#111111]' : 'bg-[#64748b]'}`}
        />
      </span>
    </button>
  );
}
