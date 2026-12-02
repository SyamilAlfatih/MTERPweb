import React, { useEffect, useRef } from 'react';
import { useReducedMotion } from 'motion/react';
import {
  HomeIcon,
  BellIcon,
  SunIcon,
  MoonIcon,
  SearchIcon,
  BriefcaseBusinessIcon,
  ClockIcon,
  ClipboardCheckIcon,
  WrenchIcon,
  TruckIcon,
  ReceiptIcon,
  ReceiptTextIcon,
  ShieldCheckIcon,
  UsersIcon,
  UserIcon,
  UserCheckIcon,
  CheckIcon,
  CheckCheckIcon,
  RefreshCwIcon,
  SettingsIcon,
  ChartColumnIncreasingIcon,
  FileTextIcon,
  PlusIcon,
  XIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  SparklesIcon,
  DollarSignIcon,
  CircleCheckIcon,
  MenuIcon,
} from 'lucide-animated';

export interface AnimatedIconHandle {
  startAnimation: () => void;
  stopAnimation: () => void;
}

export type AnimatedIconComponent = React.ForwardRefExoticComponent<
  React.HTMLAttributes<HTMLDivElement> & {
    size?: number;
    animateOnHover?: boolean;
  } & React.RefAttributes<AnimatedIconHandle>
>;

export const ANIMATED_ICONS = {
  home: HomeIcon,
  bell: BellIcon,
  sun: SunIcon,
  moon: MoonIcon,
  search: SearchIcon,
  projects: BriefcaseBusinessIcon,
  clock: ClockIcon,
  tasks: ClipboardCheckIcon,
  tools: WrenchIcon,
  materials: TruckIcon,
  payroll: ReceiptIcon,
  receipt: ReceiptTextIcon,
  shield: ShieldCheckIcon,
  users: UsersIcon,
  user: UserIcon,
  userCheck: UserCheckIcon,
  check: CheckIcon,
  checkAll: CheckCheckIcon,
  refresh: RefreshCwIcon,
  settings: SettingsIcon,
  dashboard: ChartColumnIncreasingIcon,
  fileText: FileTextIcon,
  plus: PlusIcon,
  close: XIcon,
  chevronLeft: ChevronLeftIcon,
  chevronRight: ChevronRightIcon,
  sparkles: SparklesIcon,
  dollar: DollarSignIcon,
  circleCheck: CircleCheckIcon,
  menu: MenuIcon,
} as const satisfies Record<string, AnimatedIconComponent>;

export type AnimatedIconName = keyof typeof ANIMATED_ICONS;

interface AnimatedIconProps {
  name: AnimatedIconName;
  size?: number;
  active?: boolean;
  animateOnHover?: boolean;
  className?: string;
}

/**
 * Renders a lucide-animated icon with prefers-reduced-motion protection and
 * optional one-shot playback when `active` transitions to true.
 */
export default function AnimatedIcon({
  name,
  size = 18,
  active = false,
  animateOnHover = true,
  className = '',
}: AnimatedIconProps) {
  const Icon = ANIMATED_ICONS[name];
  const ref = useRef<AnimatedIconHandle>(null);
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    if (reduceMotion || !active) return;
    ref.current?.startAnimation();
    const timer = window.setTimeout(() => {
      ref.current?.stopAnimation();
    }, 500);
    return () => window.clearTimeout(timer);
  }, [active, reduceMotion]);

  return (
    <Icon
      ref={ref}
      size={size}
      animateOnHover={!reduceMotion && animateOnHover}
      className={`inline-flex items-center justify-center shrink-0 ${className}`}
      aria-hidden="true"
    />
  );
}
