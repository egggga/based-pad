import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';

export interface SelectOption {
  value: string;
  label: string;
}

interface SelectChipProps {
  value: string;
  options: SelectOption[];
  title?: string;
  onChange: (value: string) => void;
}

export default function SelectChip({ value, options, title, onChange }: SelectChipProps) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const current = options.find(option => option.value === value);

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  return (
    <div className="chip-select" ref={root}>
      <button
        type="button"
        className={`chip-select-trigger ${open ? 'open' : ''}`}
        title={title}
        onClick={event => {
          event.stopPropagation();
          setOpen(state => !state);
        }}
      >
        <span>{current?.label ?? value}</span>
        <ChevronDown size={12} />
      </button>
      {open && (
        <div className="chip-menu">
          {options.map(option => (
            <button
              key={option.value}
              type="button"
              className={`chip-option ${option.value === value ? 'selected' : ''}`}
              onClick={event => {
                event.stopPropagation();
                onChange(option.value);
                setOpen(false);
              }}
            >
              <span>{option.label}</span>
              {option.value === value && <Check size={12} />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
