import React from 'react';
import { LucideIcon } from 'lucide-react';
import AnimatedIcon, { type AnimatedIconName } from './AnimatedIcon';

interface EmptyStateProps {
  icon: LucideIcon;
  animatedIcon?: AnimatedIconName;
  title: string;
  description?: string;
  action?: React.ReactNode;
}

export default function EmptyState({
  icon: Icon,
  animatedIcon,
  title,
  description,
  action,
}: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center p-10 text-center">
      <div className="w-16 h-16 rounded-2xl bg-primary/10 text-primary flex items-center justify-center mb-4">
        {animatedIcon ? (
          <AnimatedIcon name={animatedIcon} size={32} />
        ) : (
          <Icon size={32} aria-hidden="true" />
        )}
      </div>
      <h3 className="text-lg font-semibold text-text-primary m-0 mb-1.5">{title}</h3>
      {description && <p className="text-sm text-text-muted m-0 max-w-sm">{description}</p>}
      {action && <div className="mt-6">{action}</div>}
    </div>
  );
}
