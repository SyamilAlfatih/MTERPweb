import React, { useState, useRef, useEffect } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { LogOut, CheckCheck, ArrowUpRight } from 'lucide-react';
import {
  ClipboardList,
  CheckCircle2,
  XCircle,
  FileText,
  HardHat,
  DollarSign,
  Clock,
  Megaphone,
  Bell,
} from 'lucide-react';
import { AnimatedIcon } from '../shared';
import { useTranslation } from 'react-i18next';
import Sidebar from './Sidebar';
import MobileNav from './MobileNav';
import Breadcrumbs from './Breadcrumbs';
import CommandPalette from './CommandPalette';
import TabBar from './TabBar';
import TabbedOutlet from './TabbedOutlet';
import MobileTabSwitcher from './MobileTabSwitcher';
import { GlobalNearDeadlineWidget } from '../tasks/GlobalNearDeadlineWidget';
import { useAuth } from '../../contexts/AuthContext';
import { useNotifications } from '../../contexts/NotificationContext';
import { useSidebar } from '../../contexts/SidebarContext';
import { useCommandPalette } from '../../contexts/CommandPaletteContext';
import { useTabs } from '../../contexts/TabsContext';
import { useTheme } from '../../hooks/useTheme';
import type { AppNotification, NotificationType } from '../../types';
import { timeAgo } from '../../utils/date';

/* ── Notification type → icon/color ── */
const TYPE_ICONS: Record<NotificationType, { icon: React.ElementType; color: string; bg: string }> = {
  task_assigned:    { icon: ClipboardList, color: '#D97706', bg: '#FEF3C7' },
  task_completed:   { icon: CheckCircle2,  color: '#059669', bg: '#D1FAE5' },
  request_approved: { icon: CheckCircle2,  color: '#10B981', bg: '#D1FAE5' },
  request_rejected: { icon: XCircle,       color: '#EF4444', bg: '#FEE2E2' },
  kasbon_approved:  { icon: DollarSign,    color: '#10B981', bg: '#D1FAE5' },
  kasbon_rejected:  { icon: XCircle,       color: '#EF4444', bg: '#FEE2E2' },
  daily_report:     { icon: FileText,      color: '#3B82F6', bg: '#DBEAFE' },
  project_created:  { icon: HardHat,       color: '#D97706', bg: '#FEF3C7' },
  report_approved:  { icon: CheckCircle2,  color: '#059669', bg: '#D1FAE5' },
  attendance_permit:{ icon: Clock,         color: '#7C3AED', bg: '#EDE9FE' },
  general:          { icon: Megaphone,     color: '#6366F1', bg: '#EEF2FF' },
};

export default function AppLayout() {
  const { t } = useTranslation();
  const { user, isAuthenticated, isLoading, logout } = useAuth();
  const location = useLocation();
  const { notifications, unreadCount, markAsRead, markAllRead } = useNotifications();
  const { isCollapsed } = useSidebar();
  const { open: openCommandPalette, isMac } = useCommandPalette();
  const { openTab } = useTabs();

  const [showDropdown, setShowDropdown] = useState(false);
  const [prevPathname, setPrevPathname] = useState(location.pathname);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const { isDark, toggleTheme } = useTheme();

  // Close dropdown on route change (adjusting state during render)
  if (location.pathname !== prevPathname) {
    setPrevPathname(location.pathname);
    setShowDropdown(false);
  }

  // Close dropdown on outside click or Escape
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setShowDropdown(false);
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowDropdown(false);
    };
    if (showDropdown) {
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('keydown', handleEscape);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [showDropdown]);

  const getGreetingKey = () => {
    const hour = new Date().getHours();
    if (hour < 12) return 'home.greeting.morning';
    if (hour < 17) return 'home.greeting.afternoon';
    return 'home.greeting.evening';
  };

  const handleNotificationClick = (n: AppNotification) => {
    if (!n.isRead) markAsRead(n._id);
    setShowDropdown(false);
    if (n.data?.taskId) openTab('/tasks');
    else if (n.data?.reportId && n.data?.projectId) openTab(`/project-reports/${n.data.projectId}`);
    else if (n.data?.projectId) openTab(`/project/${n.data.projectId}`);
    else if (n.data?.requestId || n.data?.kasbonId) openTab('/approvals');
    else openTab('/notifications');
  };

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-dvh gap-4 bg-bg-primary">
        <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-primary to-primary-light flex items-center justify-center shadow-lg animate-pulse">
          <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>
          </svg>
        </div>
        <div className="flex flex-col items-center gap-1">
          <span className="text-base font-bold text-text-primary">mterp.</span>
          <span className="text-sm text-text-muted">{t('home.updates.loading')}</span>
        </div>
        <div className="flex gap-1.5 mt-2">
          {[0,1,2].map(i => (
            <div
              key={i}
              className="w-2 h-2 rounded-full bg-primary/40 animate-bounce"
              style={{ animationDelay: `${i * 150}ms` }}
            />
          ))}
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/" replace />;
  }

  const isHome = location.pathname === '/home';
  const latestNotifications = notifications.slice(0, 5);

  return (
    <div className="flex min-h-dvh bg-bg-primary">
      <Sidebar />

      {/* Main area — offset by sidebar on desktop */}
      <div className={`flex-1 flex flex-col min-w-0 transition-[margin] duration-250 ease-[cubic-bezier(0.4,0,0.2,1)] ${
        isCollapsed ? 'lg:ml-[72px]' : 'lg:ml-[260px]'
      }`}>
        {/* Top Header — Apple Liquid Glass functional bar */}
        <header className="sticky top-0 z-40 flex items-center justify-between px-4 lg:px-6 min-h-16 safe-pt liquid-glass-bar">
          {/* Left: page title / breadcrumbs / greeting */}
          <div className="flex items-center min-w-0 flex-1 mr-2 sm:mr-4">
            {isHome ? (
              <div className="flex flex-col justify-center min-w-0">
                <span className="text-xs font-medium text-text-muted leading-tight">{t(getGreetingKey())}</span>
                <span className="text-base font-black text-text-primary leading-tight truncate max-w-[200px] sm:max-w-none">
                  {user?.fullName?.split(' ')[0] || 'User'}
                </span>
              </div>
            ) : (
              <Breadcrumbs />
            )}
          </div>

          {/* Center-Right: Quick Search / Command Palette Trigger */}
          <div className="flex items-center gap-2 shrink-0 mr-1 sm:mr-2">
            {/* Desktop trigger */}
            <button
              type="button"
              onClick={openCommandPalette}
              className="hidden md:flex items-center gap-2.5 px-3 py-1.5 rounded-xl bg-bg-secondary/65 border border-border-light text-text-secondary text-xs transition-[background-color,color,transform] duration-150 ease-[var(--ease-out)] active:scale-[0.98] [@media(hover:hover)_and_(pointer:fine)]:hover:bg-bg-secondary [@media(hover:hover)_and_(pointer:fine)]:hover:text-text-primary cursor-pointer shadow-2xs group"
              title={t('commandPalette.tooltip', 'Cari menu, proyek, atau aksi (Ctrl+K)')}
              aria-label={t('commandPalette.ariaLabel', 'Buka Command Palette')}
            >
              <AnimatedIcon name="search" size={14} className="text-text-muted group-hover:text-primary" />
              <span className="font-medium text-text-muted group-hover:text-text-secondary select-none">
                {t('header.search', 'Cari proyek, menu, aksi...')}
              </span>
              <kbd className="ml-2 inline-flex items-center gap-0.5 px-1.5 py-0.5 text-xs font-semibold text-text-muted bg-bg-white border border-border-light rounded shadow-2xs select-none">
                <span>{isMac ? '⌘' : 'Ctrl'}</span> K
              </kbd>
            </button>

            {/* Mobile / Tablet icon trigger */}
            <button
              type="button"
              onClick={openCommandPalette}
              className="flex md:hidden items-center justify-center w-11 h-11 rounded-xl bg-bg-secondary/70 border border-border-light text-text-secondary transition-[transform,background-color,color] duration-150 ease-[var(--ease-out)] cursor-pointer active:scale-[0.95]"
              title={t('commandPalette.tooltip', 'Cari menu, proyek, atau aksi (Ctrl+K)')}
              aria-label={t('commandPalette.ariaLabel', 'Buka Command Palette')}
            >
              <AnimatedIcon name="search" size={18} />
            </button>

            {/* Mobile Tab Switcher */}
            <MobileTabSwitcher />
          </div>

          {/* Right: theme toggle + notification bell + user chip + logout */}
          <div className="flex items-center gap-2 shrink-0 ml-1 sm:ml-2">

            {/* Dark / Light Mode Toggle */}
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={isDark ? 'Ganti ke mode terang' : 'Ganti ke mode gelap'}
              title={isDark ? 'Mode Terang' : 'Mode Gelap'}
              className="flex items-center justify-center w-10 h-10 rounded-xl bg-bg-secondary/70 border border-border-light text-text-secondary transition-[transform,background-color,color,border-color] duration-150 ease-[var(--ease-out)] active:scale-[0.94] [@media(hover:hover)_and_(pointer:fine)]:hover:bg-primary/10 [@media(hover:hover)_and_(pointer:fine)]:hover:text-primary cursor-pointer"
            >
              <AnimatedIcon name={isDark ? 'sun' : 'moon'} size={18} active={isDark} />
            </button>

            {/* Notification Bell */}
            <div className="relative" ref={dropdownRef}>
              <button
                id="notification-bell"
                onClick={() => setShowDropdown(!showDropdown)}
                className={`relative flex items-center justify-center w-10 h-10 rounded-xl transition-[transform,background-color,color,border-color] duration-150 ease-[var(--ease-out)] active:scale-[0.94] cursor-pointer border ${
                  showDropdown
                    ? 'bg-primary/12 border-primary/30 text-primary'
                    : 'bg-bg-secondary/70 border-border-light text-text-secondary [@media(hover:hover)_and_(pointer:fine)]:hover:bg-primary/10 [@media(hover:hover)_and_(pointer:fine)]:hover:text-primary'
                }`}
                aria-label="Notifications"
              >
                <AnimatedIcon name="bell" size={18} active={unreadCount > 0} />
                {/* Unread badge */}
                {unreadCount > 0 && (
                  <div className="absolute -top-1 -right-1 flex items-center justify-center pointer-events-none">
                    <span className="absolute inset-0 rounded-full bg-red-400 animate-badge-ping" />
                    <span className="relative min-w-[18px] h-[18px] flex items-center justify-center px-1 rounded-full bg-red-500 text-white text-xs font-black leading-none shadow-sm">
                      {unreadCount > 99 ? '99+' : unreadCount}
                    </span>
                  </div>
                )}
              </button>

              {/* Dropdown Panel — Origin-aware Liquid Glass popover */}
              {showDropdown && (
                <div className="absolute right-0 top-[calc(100%+8px)] w-[340px] sm:w-[380px] max-h-[420px] liquid-glass rounded-2xl overflow-hidden z-50 origin-top-right animate-dropdown-enter">
                  {/* Dropdown Header */}
                  <div className="flex items-center justify-between px-4 py-3 border-b border-border-light bg-bg-secondary/40">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-black text-text-primary tracking-tight">
                        {t('common.notifications', 'Notifikasi')}
                      </span>
                      {unreadCount > 0 && (
                        <span className="px-2 py-0.5 rounded-full bg-primary text-white text-xs font-black">
                          {unreadCount} baru
                        </span>
                      )}
                    </div>
                    {unreadCount > 0 && (
                      <button
                        onClick={() => { markAllRead(); }}
                        className="flex items-center gap-1.5 text-xs font-bold text-primary hover:text-primary-light transition-colors cursor-pointer bg-transparent border-none p-0"
                      >
                        <CheckCheck size={14} />
                        {t('common.markAllRead', 'Tandai dibaca')}
                      </button>
                    )}
                  </div>

                  {/* Notification Items */}
                  <div className="overflow-y-auto max-h-[300px] divide-y divide-border-light/40">
                    {latestNotifications.length === 0 ? (
                      <div className="flex flex-col items-center justify-center py-10 px-4 text-center">
                        <div className="w-12 h-12 rounded-2xl bg-bg-secondary flex items-center justify-center mb-2.5 text-text-muted">
                          <Bell size={20} />
                        </div>
                        <p className="text-sm font-bold text-text-primary m-0">Tidak ada notifikasi baru</p>
                        <p className="text-xs text-text-muted m-0 mt-1 max-w-[220px]">Semua tugas, persetujuan, dan status pengajuan Anda telah mutakhir.</p>
                      </div>
                    ) : (
                      <div className="py-1">
                        {latestNotifications.map((n) => {
                          const config = TYPE_ICONS[n.type] || TYPE_ICONS.general;
                          const Icon = config.icon;
                          return (
                            <button
                              key={n._id}
                              className={`w-full flex gap-3 px-4 py-3 text-left transition-colors duration-150 cursor-pointer border-none ${
                                n.isRead
                                  ? 'bg-transparent hover:bg-bg-secondary/60 opacity-70'
                                  : 'bg-primary/[0.04] hover:bg-primary/[0.08]'
                              }`}
                              onClick={() => handleNotificationClick(n)}
                            >
                              <div
                                className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 shadow-2xs"
                                style={{ backgroundColor: config.bg }}
                              >
                                <Icon size={16} style={{ color: config.color }} />
                              </div>
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-1.5">
                                    <span className="text-xs font-black text-text-muted uppercase tracking-wider">
                                      {n.title}
                                    </span>
                                    {!n.isRead && (
                                      <span className="w-2 h-2 rounded-full bg-primary shrink-0" />
                                    )}
                                  </div>
                                  <span className="text-xs font-medium text-text-muted shrink-0">{timeAgo(n.createdAt)}</span>
                                </div>
                                <p className="text-[13px] font-medium text-text-primary m-0 mt-0.5 leading-snug line-clamp-2">
                                  {n.message}
                                </p>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Dropdown Footer */}
                  <div className="border-t border-border-light px-4 py-2.5 bg-bg-secondary/20">
                    <button
                      onClick={() => { setShowDropdown(false); openTab('/notifications'); }}
                      className="flex items-center justify-center gap-1.5 w-full text-xs font-bold text-primary hover:text-primary-light transition-colors cursor-pointer bg-transparent border-none p-1"
                    >
                      <span>{t('common.viewAllNotifications', 'Buka Pusat Notifikasi')}</span>
                      <ArrowUpRight size={13} />
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Role badge — polished pill */}
            <span className="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-xl bg-bg-secondary/80 border border-border-light shadow-2xs">
              <span className="w-6 h-6 rounded-full bg-gradient-to-br from-primary to-primary-light flex items-center justify-center text-white text-xs font-black shrink-0">
                {user?.fullName?.charAt(0)?.toUpperCase() || 'U'}
              </span>
              <span className="text-xs font-semibold text-text-secondary max-w-[100px] truncate">{user?.fullName?.split(' ')[0]}</span>
              <span className="text-xs font-bold text-primary uppercase bg-primary/10 px-1.5 py-0.5 rounded-full">
                {user?.role?.replace('_', ' ') || 'Staff'}
              </span>
            </span>

            {/* Logout button */}
            <button
              onClick={logout}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-bg-secondary/70 border border-border-light text-text-secondary transition-[transform,background-color,color,border-color] duration-150 ease-[var(--ease-out)] active:scale-[0.95] [@media(hover:hover)_and_(pointer:fine)]:hover:bg-semantic-danger-bg [@media(hover:hover)_and_(pointer:fine)]:hover:text-semantic-danger cursor-pointer"
              aria-label={t('sidebar.logout')}
              title={t('sidebar.logout')}
            >
              <LogOut size={16} />
              <span className="text-xs font-semibold hidden sm:block">{t('sidebar.logout')}</span>
            </button>
          </div>
        </header>

        {/* Desktop / Tablet Tab Bar */}
        <TabBar />

        {/* Page Content: Multi-Tab Isolated Container */}
        <main className="flex-1 overflow-y-auto flex flex-col min-w-0 pb-24 lg:pb-6">
          <TabbedOutlet />
        </main>
      </div>

      {/* Mobile bottom nav */}
      <MobileNav />

      {/* Global Near-Deadline Floating Alert & Evidence Submission */}
      <GlobalNearDeadlineWidget />

      {/* Global Command Palette (Ctrl+K / ⌘K) */}
      <CommandPalette />
    </div>
  );
}
