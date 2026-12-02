import { useState, useMemo } from 'react';
import { useLocation } from 'react-router-dom';
import {
  MoreHorizontal,
  LogOut,
  ChevronRight,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../contexts/AuthContext';
import { useTabs } from '../../contexts/TabsContext';
import { NAV_GROUPS, NavItemConfig } from './navConfig';
import { Sheet, AnimatedIcon, type AnimatedIconName } from '../shared';

const OFFICE_ROLES = [
  'owner',
  'president_director',
  'operational_director',
  'director',
  'admin_project',
  'asset_admin',
  'device_admin',
];

const WORKER_ROLES = ['worker', 'tukang', 'helper'];

export default function MobileNav() {
  const { t } = useTranslation();
  const location = useLocation();
  const { user, logout } = useAuth();
  const { openTab } = useTabs();
  const [moreOpen, setMoreOpen] = useState(false);
  const userRole = user?.role?.toLowerCase() || 'worker';

  const visibleGroups = useMemo(() => {
    return NAV_GROUPS.map((group) => ({
      ...group,
      items: group.items.filter((item) => item.roles.includes(userRole)),
    })).filter((group) => group.items.length > 0);
  }, [userRole]);

  const primaryTabs = useMemo(() => {
    const attendanceTab = OFFICE_ROLES.includes(userRole)
      ? { id: 'office-attendance', label: 'Absensi', animIcon: 'clock' as AnimatedIconName, route: '/office-attendance' }
      : WORKER_ROLES.includes(userRole)
        ? { id: 'attendance', label: 'Absensi', animIcon: 'clock' as AnimatedIconName, route: '/attendance' }
        : { id: 'group-attendance', label: 'Absensi', animIcon: 'clock' as AnimatedIconName, route: '/group-attendance' };

    const fourthTab = WORKER_ROLES.includes(userRole) || userRole === 'foreman'
      ? { id: 'my-payments', label: 'Gaji', animIcon: 'dollar' as AnimatedIconName, route: '/my-payments' }
      : { id: 'materials', label: 'Material', animIcon: 'materials' as AnimatedIconName, route: '/materials' };

    return [
      { id: 'home', label: 'Beranda', animIcon: 'home' as AnimatedIconName, route: '/home' },
      attendanceTab,
      { id: 'tasks', label: 'Tugas', animIcon: 'tasks' as AnimatedIconName, route: '/tasks' },
      fourthTab,
    ];
  }, [userRole]);

  const isRouteActive = (route: string) =>
    location.pathname === route ||
    (route !== '/home' && location.pathname.startsWith(route + '/'));

  const isMoreActive = !primaryTabs.some((tab) => isRouteActive(tab.route));

  const handleNavigation = (route: string) => {
    openTab(route);
    setMoreOpen(false);
  };

  const handleLogout = () => {
    logout();
    setMoreOpen(false);
  };

  return (
    <>
      {/* Floating Liquid Glass Bottom Tab Bar (Apple iOS 26 style) */}
      <nav
        aria-label="Navigasi utama"
        className="fixed bottom-3 inset-x-3 z-[990] lg:hidden liquid-glass rounded-[28px] max-w-md mx-auto safe-pb px-1.5"
      >
        <div className="grid grid-cols-5 h-16 items-center">
          {primaryTabs.map((tab) => {
            const active = isRouteActive(tab.route);
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleNavigation(tab.route)}
                aria-current={active ? 'page' : undefined}
                className={`flex flex-col items-center justify-center gap-0.5 min-h-12 px-1 mx-0.5 rounded-2xl border-none cursor-pointer transition-[transform,background-color,color] duration-150 ease-[var(--ease-out)] active:scale-[0.94] ${
                  active
                    ? 'bg-primary/14 text-primary font-semibold'
                    : 'bg-transparent text-text-secondary font-medium [@media(hover:hover)_and_(pointer:fine)]:hover:text-text-primary'
                }`}
              >
                <AnimatedIcon name={tab.animIcon} size={20} active={active} />
                <span className="text-xs leading-tight truncate max-w-full">{tab.label}</span>
              </button>
            );
          })}

          {/* Lainnya (More) Tab */}
          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            aria-expanded={moreOpen}
            aria-haspopup="dialog"
            className={`flex flex-col items-center justify-center gap-0.5 min-h-12 px-1 mx-0.5 rounded-2xl border-none cursor-pointer transition-[transform,background-color,color] duration-150 ease-[var(--ease-out)] active:scale-[0.94] ${
              moreOpen || isMoreActive
                ? 'bg-primary/14 text-primary font-semibold'
                : 'bg-transparent text-text-secondary font-medium [@media(hover:hover)_and_(pointer:fine)]:hover:text-text-primary'
            }`}
          >
            <MoreHorizontal size={20} strokeWidth={moreOpen || isMoreActive ? 2.3 : 1.9} aria-hidden="true" />
            <span className="text-xs leading-tight">Lainnya</span>
          </button>
        </div>
      </nav>

      {/* More Sheet */}
      <Sheet
        open={moreOpen}
        title="Menu Navigasi"
        onClose={() => setMoreOpen(false)}
        size="sm"
      >
        <div className="flex flex-col gap-4">
          <div className="flex items-center justify-between px-1">
            <span className="text-sm font-semibold text-text-primary truncate">{user?.fullName || 'Pengguna'}</span>
            <span className="text-xs font-bold text-primary uppercase bg-primary/10 px-2.5 py-0.5 rounded-full">
              {user?.role?.replace(/_/g, ' ') || 'Staff'}
            </span>
          </div>

          {visibleGroups.map((group) => {
            const groupTitle = group.titleKey ? t(group.titleKey, group.defaultTitle) : group.defaultTitle;
            return (
              <div key={group.id} className="flex flex-col gap-1">
                <span className="text-xs font-bold uppercase tracking-wider text-text-muted px-2">
                  {groupTitle}
                </span>
                <div className="flex flex-col bg-bg-primary rounded-2xl overflow-hidden border border-border-light divide-y divide-border-light">
                  {group.items.map((item: NavItemConfig) => {
                    const Icon = item.icon;
                    const active = isRouteActive(item.route);
                    const labelText = item.label.includes('sidebar.') ? t(item.label) : item.label;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleNavigation(item.route)}
                        aria-current={active ? 'page' : undefined}
                        className={`flex items-center gap-3 min-h-12 px-3.5 py-2.5 text-left cursor-pointer border-none transition-colors ${
                          active
                            ? 'bg-primary/10 text-primary font-bold'
                            : 'bg-bg-white text-text-primary hover:bg-bg-secondary'
                        }`}
                      >
                        <div
                          className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                            active ? 'bg-primary text-white' : 'bg-bg-secondary text-text-secondary'
                          }`}
                        >
                          <Icon size={17} aria-hidden="true" />
                        </div>
                        <span className="text-sm font-medium truncate flex-1">{labelText}</span>
                        <ChevronRight size={16} className="text-text-muted shrink-0" aria-hidden="true" />
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}

          <button
            type="button"
            onClick={handleLogout}
            className="flex items-center gap-3 min-h-12 px-3.5 py-2.5 bg-semantic-danger-bg rounded-2xl border border-semantic-danger/30 text-left cursor-pointer"
          >
            <div className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 bg-red-700 text-white">
              <LogOut size={17} aria-hidden="true" />
            </div>
            <span className="text-sm font-bold text-semantic-danger">{t('sidebar.logout', 'Keluar')}</span>
          </button>
        </div>
      </Sheet>
    </>
  );
}
