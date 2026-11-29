import React from 'react';
import { LucideIcon } from 'lucide-react';

interface ChipProps {
  label: string;
  onPress?: () => void;
  selected?: boolean;
  variant?: 'outline' | 'filled';
  size?: 'small' | 'medium';
  icon?: LucideIcon;
  style?: React.CSSProperties;
}

export default function Chip({
  label,
  onPress,
  selected = false,
  variant = 'outline',
  size = 'medium',
  icon: Icon,
  style,
}: ChipProps) {
  const sizeClasses = {
    small: 'min-h-9 px-3 py-1.5 text-xs',
    medium: 'min-h-11 px-4 py-2 text-sm',
  };

  const outlineClasses = selected
    ? 'bg-primary border border-primary text-white'
    : 'bg-transparent border border-border-light text-text-secondary hover:border-primary hover:text-primary';

  const filledClasses = selected
    ? 'bg-primary border border-primary text-white'
    : 'bg-bg-secondary border border-transparent text-text-secondary hover:bg-border-light';

  const variantClass = variant === 'outline' ? outlineClasses : filledClasses;

  return (
    <button
      type="button"
      aria-pressed={selected}
      className={`inline-flex items-center justify-center gap-1.5 font-semibold rounded-full cursor-pointer transition-colors duration-150 ${sizeClasses[size]} ${variantClass}`}
      onClick={onPress}
      style={style}
    >
      {Icon && <Icon size={14} aria-hidden="true" />}
      <span>{label}</span>
    </button>
  );
}
