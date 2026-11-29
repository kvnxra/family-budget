interface CategoryIconProps {
  categoryId: string;
  size?: number;
}

/** Монохромная иконка категории в стиле Material Symbols Rounded. */
export function CategoryIcon({ categoryId, size = 20 }: CategoryIconProps) {
  const shared = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.85,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true as const,
  };

  switch (categoryId) {
    case 'groceries':
      return (
        <svg {...shared} data-category-icon="groceries">
          <path d="M4 10h16l-1.4 7.5a2 2 0 0 1-2 1.5H7.4a2 2 0 0 1-2-1.5L4 10z" />
          <path d="M8.5 10 10.5 5" />
          <path d="M15.5 10 13.5 5" />
          <path d="M3 10h18" />
        </svg>
      );
    case 'home':
      return (
        <svg {...shared} data-category-icon="home">
          <path d="M4 10.5 12 4l8 6.5V19a1.5 1.5 0 0 1-1.5 1.5H5.5A1.5 1.5 0 0 1 4 19v-8.5z" />
          <path d="M9.5 20.5v-5.5a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v5.5" />
        </svg>
      );
    case 'transport':
      return (
        <svg {...shared} data-category-icon="transport">
          <rect x="5" y="4" width="14" height="13.5" rx="3" />
          <path d="M5 11h14" />
          <path d="M8.5 14.5h.01" />
          <path d="M15.5 14.5h.01" />
          <path d="M8 17.5V20" />
          <path d="M16 17.5V20" />
        </svg>
      );
    case 'pharmacy':
      return (
        <svg {...shared} data-category-icon="pharmacy">
          <rect x="4" y="4" width="16" height="16" rx="4.5" />
          <path d="M12 8.5v7" />
          <path d="M8.5 12h7" />
        </svg>
      );
    case 'clothes':
      return (
        <svg {...shared} data-category-icon="clothes">
          <path d="M9 4.5a3 3 0 0 0 6 0l4 2.2-1.8 3.8-2.2-1v9.5a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1V9.5l-2.2 1L5 6.7l4-2.2z" />
        </svg>
      );
    case 'cafe':
      return (
        <svg {...shared} data-category-icon="cafe">
          <path d="M5 9.5h10v4.5a4.5 4.5 0 0 1-4.5 4.5h-1A4.5 4.5 0 0 1 5 14V9.5z" />
          <path d="M15 10.5h2a2 2 0 0 1 0 4h-2" />
          <path d="M8.5 5v2" />
          <path d="M12 4.5v2.5" />
        </svg>
      );
    default:
      return (
        <svg {...shared} data-category-icon={categoryId || 'other'}>
          <rect x="4" y="4" width="16" height="16" rx="4" />
          <path d="M9 9.5h6" />
          <path d="M9 14h4" />
        </svg>
      );
  }
}
