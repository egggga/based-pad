interface HubGlyphProps {
  id: string;
  size?: number;
  className?: string;
}

/**
 * Схематичные изображения хабов. Это не логотипы и не копии фирменных
 * изображений — только нейтральные контуры для выбора типа устройства.
 */
export default function HubGlyph({ id, size = 40, className }: HubGlyphProps) {
  const common = {
    width: size,
    height: size,
    viewBox: '0 0 64 64',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 2,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    className,
    'aria-hidden': true,
  };

  switch (id) {
    case 'movehub':
      return (
        <svg {...common}>
          <rect x="13" y="19" width="38" height="27" rx="8" />
          <circle cx="24" cy="48" r="3.5" />
          <circle cx="40" cy="48" r="3.5" />
          <path d="M24 27h16" opacity="0.45" />
          <circle cx="45" cy="27" r="2.5" opacity="0.6" />
        </svg>
      );
    case 'cityhub':
      return (
        <svg {...common}>
          <rect x="11" y="19" width="42" height="26" rx="13" />
          <circle cx="32" cy="32" r="8" />
          <circle cx="32" cy="32" r="3" opacity="0.5" />
          <path d="M18 32h6M40 32h6" opacity="0.45" />
        </svg>
      );
    case 'technichub':
      return (
        <svg {...common}>
          <rect x="14" y="13" width="36" height="38" rx="9" />
          <circle cx="25" cy="25" r="4" />
          <circle cx="39" cy="25" r="4" />
          <circle cx="25" cy="39" r="4" />
          <circle cx="39" cy="39" r="4" />
          <path d="M29 32h6" opacity="0.45" />
        </svg>
      );
    case 'primehub':
      return (
        <svg {...common}>
          <rect x="20" y="7" width="24" height="50" rx="8" />
          <rect x="24" y="13" width="16" height="13" rx="2" />
          <circle cx="26" cy="45" r="3" />
          <circle cx="32" cy="45" r="3" />
          <circle cx="38" cy="45" r="3" />
          <path d="M26 52h12" opacity="0.45" />
        </svg>
      );
    case 'essentialhub':
      return (
        <svg {...common}>
          <rect x="18" y="11" width="28" height="42" rx="8" />
          <rect x="23" y="17" width="18" height="12" rx="2" />
          <circle cx="25" cy="43" r="3" />
          <circle cx="32" cy="43" r="3" />
          <circle cx="39" cy="43" r="3" />
          <path d="M25 50h14" opacity="0.45" />
        </svg>
      );
    case 'inventorhub':
      return (
        <svg {...common}>
          <rect x="19" y="7" width="26" height="50" rx="8" />
          <rect x="24" y="13" width="16" height="15" rx="2" />
          <circle cx="25" cy="41" r="3" />
          <circle cx="32" cy="41" r="3" />
          <circle cx="39" cy="41" r="3" />
          <circle cx="25" cy="49" r="3" opacity="0.7" />
          <circle cx="39" cy="49" r="3" opacity="0.7" />
        </svg>
      );
    case 'ev3':
      return (
        <svg {...common}>
          <rect x="9" y="17" width="46" height="31" rx="6" />
          <rect x="15" y="23" width="22" height="14" rx="2" />
          <circle cx="45" cy="27" r="3" />
          <circle cx="45" cy="35" r="3" />
          <circle cx="52" cy="31" r="2.5" opacity="0.6" />
          <path d="M16 42h32" opacity="0.45" />
        </svg>
      );
    default:
      return (
        <svg {...common}>
          <rect x="14" y="18" width="36" height="28" rx="8" />
          <circle cx="32" cy="32" r="7" opacity="0.6" />
        </svg>
      );
  }
}
