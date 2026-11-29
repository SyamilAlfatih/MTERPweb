import React from 'react';
import { LucideIcon } from 'lucide-react';

interface BadgeProps {
  label: string;
  variant?: 'primary' | 'success' | 'warning' | 'danger' | 'neutral';
  size?: 'small' | 'medium';
  icon?: LucideIcon;
  style?: React.CSSProperties;
  className?: string;
}

export default function Badge({
  label,
  variant = 'primary',
  size = 'small',
  icon: Icon,
  style,
  className = '',
}: BadgeProps) {
  const sizeClasses = {
    small: 'px-2 py-0.5 text-xs',
    medium: 'px-2.5 py-1 text-sm',
  };

  const variantClasses = {
    primary: 'bg-semantic-info-bg text-semantic-info border-semantic-info/30',
    success: 'bg-semantic-success-bg text-semantic-success border-semantic-success/30',
    warning: 'bg-semantic-warning-bg text-semantic-warning border-semantic-warning/30',
    danger: 'bg-semantic-danger-bg text-semantic-danger border-semantic-danger/30',
    neutral: 'bg-bg-secondary text-text-secondary border-border-light',
  };

  return (
    <span
      className={`inline-flex items-center gap-1 font-bold uppercase tracking-[0.4px] rounded-full border ${sizeClasses[size]} ${variantClasses[variant]} ${className}`}
      style={style}
    >
      {Icon && <Icon size={size === 'small' ? 12 : 14} aria-hidden="true" />}
      <span>{label}</span>
    </span>
  );
}
