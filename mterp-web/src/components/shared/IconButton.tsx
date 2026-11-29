import React from 'react';
import { LucideIcon } from 'lucide-react';

interface IconButtonProps {
  icon: LucideIcon;
  /** Required: icon-only controls need a text label for screen readers */
  label: string;
  onClick: () => void;
  size?: number;
  color?: string;
  backgroundColor?: string;
  variant?: 'default' | 'ghost';
  disabled?: boolean;
  style?: React.CSSProperties;
  className?: string;
}

export default function IconButton({
  icon: Icon,
  label,
  onClick,
  size = 20,
  color = 'var(--text-primary)',
  backgroundColor = 'var(--bg-secondary)',
  variant = 'default',
  disabled = false,
  style,
  className = '',
}: IconButtonProps) {
  const hoverClass = variant === 'ghost' ? 'hover:bg-bg-secondary' : 'hover:opacity-80';

  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={`flex items-center justify-center min-w-11 min-h-11 w-11 h-11 rounded-xl cursor-pointer transition-[background-color,opacity,transform] duration-150 active:scale-95 ${disabled ? 'opacity-50 cursor-not-allowed' : hoverClass} ${className}`}
      onClick={onClick}
      disabled={disabled}
      style={{ backgroundColor: variant === 'ghost' ? 'transparent' : backgroundColor, ...style }}
    >
      <Icon size={size} color={color} aria-hidden="true" />
    </button>
  );
}
