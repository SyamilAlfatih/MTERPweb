import React, { useState, useMemo } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import {
  ChevronRight,
  ChevronLeft,
  ChevronDown,
  Wrench,
  Globe,
  LogOut,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../contexts/AuthContext';
import { useSidebar } from '../../contexts/SidebarContext';
import { useCommandPalette } from '../../contexts/CommandPaletteContext';
import { useTabs } from '../../contexts/TabsContext';
import { getImageUrl } from '../../utils/image';
import { NAV_GROUPS, NavItemConfig } from './navConfig';
import { AnimatedIcon, type AnimatedIconName } from '../shared';

const NAV_ANIMATED_ICON_MAP: Partial<Record<string, AnimatedIconName>> = {
  home: 'home',
  dashboard: 'dashboard',
  projects: 'projects',
  tasks: 'tasks',
  'daily-report': 'fileText',
  tools: 'tools',
  materials: 'materials',
  swakelola: 'receipt',
  attendance: 'clock',
  'group-attendance': 'clock',
  'attendance-logs': 'clock',
  'attendance-recap': 'clock',
  approvals: 'checkAll',
  'slip-gaji': 'payroll',
  'my-payments': 'dollar',
  spkl: 'fileText',
  users: 'users',
  'approval-config': 'shield',
  'audit-logs': 'shield',
  'project-assign': 'settings',
};

export default function Sidebar() {
  const { t, i18n } = useTranslation();
  const { user, logout } = useAuth();
  const { isCollapsed, toggle } = useSidebar();
  const { open: openCommandPalette, isMac } = useCommandPalette();
  const { openTab } = useTabs();
  const location = useLocation();
  const userRole = user?.role?.toLowerCase() || 'worker';

  // State for collapsible module groups (expanded/collapsed)
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>(() => {
    try {
      const saved = localStorage.getItem('mterp_collapsed_groups');
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });

  // Filter groups and items according to the current user's role
  const visibleGroups = useMemo(() => {
    return NAV_GROUPS.map((group) => ({
      ...group,
      items: group.items.filter((item) => item.roles.includes(userRole)),
    })).filter((group) => group.items.length > 0);
  }, [userRole]);

  // Automatically expand group containing the currently active route on route change
  const [prevRoutePath, setPrevRoutePath] = useState(location.pathname);
  if (location.pathname !== prevRoutePath) {
    setPrevRoutePath(location.pathname);
    const activeGroup = visibleGroups.find((group) =>
      group.items.some(
        (item) =>
          location.pathname === item.route ||
          (item.route !== '/home' && location.pathname.startsWith(item.route + '/'))
      )
    );
    if (activeGroup && collapsedGroups[activeGroup.id]) {
      const next = { ...collapsedGroups, [activeGroup.id]: false };
      setCollapsedGroups(next);
      try {
        localStorage.setItem('mterp_collapsed_groups', JSON.stringify(next));
      } catch {
        // ignore
      }
    }
  }

  const toggleGroup = (groupId: string) => {
    setCollapsedGroups((prev) => {
      const next = { ...prev, [groupId]: !prev[groupId] };
      try {
        localStorage.setItem('mterp_collapsed_groups', JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const isProfileActive = location.pathname === '/profile';

  const handleLogout = () => {
    logout();
  };

  const toggleLanguage = () => {
    const newLang = i18n.language === 'id' ? 'en' : 'id';
    i18n.changeLanguage(newLang);
  };

  return (
    <aside
      className={`min-h-screen liquid-glass border-y-0 border-l-0 flex flex-col fixed left-0 top-0 bottom-0 z-[100] transition-[width,padding] duration-250 ease-[var(--ease-out)] max-lg:hidden select-none ${
        isCollapsed ? 'w-[72px] p-3' : 'w-[260px] p-5'
      }`}
    >
      {/* Floating Toggle Pill Button */}
      <button
        type="button"
        onClick={toggle}
        aria-label={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        title={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        className="absolute -right-3 top-7 z-[102] w-6 h-6 rounded-full bg-bg-white text-text-primary shadow-md border border-border-light flex items-center justify-center cursor-pointer transition-[transform,background-color] duration-150 ease-[var(--ease-out)] active:scale-[0.92] [@media(hover:hover)_and_(pointer:fine)]:hover:bg-bg-secondary"
      >
        <ChevronLeft
          size={14}
          className={`transition-transform duration-250 ${isCollapsed ? 'rotate-180' : 'rotate-0'}`}
        />
      </button>

      {/* Brand Header */}
      <div
        className={`flex items-center gap-3 pb-5 border-b border-border-light mb-2 transition-[transform,background-color,border-color,color,opacity,box-shadow] duration-200 ${
          isCollapsed ? 'justify-center' : 'justify-start'
        }`}
      >
        <div className="w-10 h-10 bg-primary text-white rounded-xl flex items-center justify-center shrink-0 shadow-sm">
          <Wrench size={20} />
        </div>
        {!isCollapsed && (
          <div className="flex flex-col min-w-0 overflow-hidden">
            <span className="text-xl font-black text-text-primary tracking-tight leading-none truncate">
              mterp<span className="text-primary">.</span>
            </span>
            <span className="text-xs text-text-muted font-medium tracking-wide leading-tight truncate mt-1">
              Construction ERP
            </span>
          </div>
        )}
      </div>

      {/* Quick Search / Command Palette Button */}
      <button
        type="button"
        onClick={openCommandPalette}
        className={`flex items-center rounded-xl bg-bg-secondary/70 border border-border-light text-text-secondary transition-[background-color,color,transform] duration-150 ease-[var(--ease-out)] active:scale-[0.98] [@media(hover:hover)_and_(pointer:fine)]:hover:bg-bg-secondary [@media(hover:hover)_and_(pointer:fine)]:hover:text-text-primary mb-2 cursor-pointer group select-none ${
          isCollapsed ? 'justify-center py-2.5 px-0' : 'gap-2.5 py-2 px-3'
        }`}
        title={t('commandPalette.tooltip', 'Cari menu, proyek, atau aksi (Ctrl+K)')}
      >
        <AnimatedIcon name="search" size={16} className="shrink-0 text-text-muted group-hover:text-primary" />
        {!isCollapsed && (
          <>
            <span className="text-xs font-medium text-text-muted group-hover:text-text-primary flex-1 text-left truncate">
              {t('commandPalette.sidebarSearch', 'Cari...')}
            </span>
            <kbd className="px-1.5 py-0.5 text-xs font-bold text-text-muted bg-bg-white rounded border border-border-light shadow-2xs">
              {isMac ? '⌘K' : 'Ctrl+K'}
            </kbd>
          </>
        )}
      </button>

      {/* Navigation Groups */}
      <nav className="flex flex-col gap-1 flex-1 overflow-y-auto overflow-x-hidden pr-1 -mr-1 py-1 scrollbar-thin scrollbar-thumb-white/10">
        {visibleGroups.map((group, groupIndex) => {
          const isGroupCollapsed = Boolean(collapsedGroups[group.id]);
          const groupTitle = group.titleKey ? t(group.titleKey, group.defaultTitle) : group.defaultTitle;

          return (
            <div key={group.id} className="flex flex-col">
              {/* Divider in collapsed mode */}
              {isCollapsed && groupIndex > 0 && (
                <div className="w-8 mx-auto my-2 border-t border-border-light shrink-0" />
              )}

              {/* Group Accordion Header (Expanded mode only) */}
              {!isCollapsed && (
                <button
                  type="button"
                  onClick={() => toggleGroup(group.id)}
                  aria-expanded={!isGroupCollapsed}
                  className="w-full flex items-center justify-between px-2.5 pt-3 pb-1.5 text-xs font-semibold text-text-muted [@media(hover:hover)_and_(pointer:fine)]:hover:text-text-primary transition-colors select-none group cursor-pointer"
                >
                  <span className="truncate">{groupTitle}</span>
                  <ChevronDown
                    size={12}
                    className={`shrink-0 transition-transform duration-200 text-text-muted group-hover:text-text-primary ${
                      isGroupCollapsed ? '-rotate-90' : 'rotate-0'
                    }`}
                  />
                </button>
              )}

              {/* Group Nav Items */}
              {(!isGroupCollapsed || isCollapsed) && (
                <div className="flex flex-col gap-1">
                  {group.items.map((item: NavItemConfig) => {
                    const Icon = item.icon;
                    const animName = NAV_ANIMATED_ICON_MAP[item.id];
                    const isActive =
                      location.pathname === item.route ||
                      (item.route !== '/home' && location.pathname.startsWith(item.route + '/'));
                    const labelText = item.label.includes('sidebar.') ? t(item.label) : item.label;
                    const tooltipText = isCollapsed ? `${groupTitle} • ${labelText}` : undefined;

                    return (
                      <NavLink
                        key={item.id}
                        to={item.route}
                        title={tooltipText}
                        onClick={(e) => {
                          e.preventDefault();
                          openTab(item.route);
                        }}
                        onMouseDown={(e) => {
                          if (e.button === 1) {
                            e.preventDefault();
                            openTab(item.route);
                          }
                        }}
                        className={`flex items-center rounded-xl font-medium text-sm transition-[background-color,color,transform] duration-150 ease-[var(--ease-out)] active:scale-[0.98] relative group ${
                          isCollapsed
                            ? 'justify-center py-2.5 px-0'
                            : 'gap-3 py-2 px-3'
                        } ${
                          isActive
                            ? 'bg-primary/14 text-primary font-semibold'
                            : 'text-text-secondary [@media(hover:hover)_and_(pointer:fine)]:hover:bg-bg-secondary/70 [@media(hover:hover)_and_(pointer:fine)]:hover:text-text-primary'
                        }`}
                      >
                        {/* Active Slide Indicator */}
                        {isActive && (
                          <div className="absolute left-0 top-1/2 -translate-y-1/2 w-1 h-5 bg-primary rounded-r-full animate-slide-indicator origin-center" />
                        )}

                        {animName ? (
                          <AnimatedIcon
                            name={animName}
                            size={19}
                            active={isActive}
                            className={isActive ? 'text-primary' : 'text-text-secondary'}
                          />
                        ) : (
                          <Icon
                            size={19}
                            className={`shrink-0 ${
                              isActive ? 'text-primary' : 'text-text-secondary'
                            }`}
                          />
                        )}

                        {!isCollapsed && (
                          <span className="truncate flex-1 text-[13.5px]">{labelText}</span>
                        )}

                        {!isCollapsed && isActive && (
                          <ChevronRight size={14} className="ml-auto opacity-60 shrink-0" />
                        )}
                      </NavLink>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </nav>

      {/* Footer with Profile, Language & Logout */}
      <div className="mt-auto pt-3 border-t border-border-light flex flex-col gap-2 shrink-0">
        {/* Profile Card / Icon */}
        <NavLink
          to="/profile"
          title={isCollapsed ? user?.fullName || 'Profile' : undefined}
          onClick={(e) => {
            e.preventDefault();
            openTab('/profile');
          }}
          className={`flex items-center rounded-xl transition-colors relative ${
            isCollapsed
              ? 'justify-center py-2 px-0'
              : 'gap-3 p-2 bg-bg-secondary/65 [@media(hover:hover)_and_(pointer:fine)]:hover:bg-bg-secondary'
          } ${
            isProfileActive
              ? 'ring-2 ring-primary/40'
              : ''
          }`}
        >
          {isProfileActive && isCollapsed && (
            <div className="absolute left-0 top-1/2 -translate-y-1/2 w-1 h-5 bg-primary rounded-r-full animate-slide-indicator origin-center" />
          )}
          <div className="w-9 h-9 rounded-xl bg-primary/14 flex items-center justify-center text-primary shrink-0 overflow-hidden">
            {user?.profileImage ? (
              <img
                src={getImageUrl(user.profileImage)}
                alt={user?.fullName}
                className="w-full h-full object-cover"
              />
            ) : (
              <AnimatedIcon name="user" size={18} active={isProfileActive} />
            )}
          </div>
          {!isCollapsed && (
            <div className="flex flex-col overflow-hidden min-w-0 flex-1">
              <span className="text-xs font-semibold text-text-primary truncate leading-tight">
                {user?.fullName || 'User'}
              </span>
              <span className="text-xs text-text-muted capitalize truncate leading-tight mt-0.5">
                {user?.role?.replace(/_/g, ' ') || 'Worker'}
              </span>
            </div>
          )}
        </NavLink>

        {/* Language switch button */}
        <button
          type="button"
          onClick={toggleLanguage}
          title={isCollapsed ? (i18n.language === 'id' ? 'Switch to English' : 'Ganti ke Bahasa Indonesia') : undefined}
          className={`flex items-center rounded-xl bg-bg-secondary/70 border border-border-light text-text-secondary text-xs font-medium transition-[background-color,color,transform] duration-150 ease-[var(--ease-out)] active:scale-[0.98] [@media(hover:hover)_and_(pointer:fine)]:hover:bg-bg-secondary [@media(hover:hover)_and_(pointer:fine)]:hover:text-text-primary cursor-pointer ${
            isCollapsed
              ? 'justify-center py-2 px-0'
              : 'gap-2.5 py-2 px-3'
          }`}
        >
          <Globe size={16} className="shrink-0" />
          {!isCollapsed && (
            <span className="truncate">{i18n.language === 'id' ? 'English' : 'Bahasa Ind'}</span>
          )}
        </button>

        {/* Logout button */}
        <button
          type="button"
          onClick={handleLogout}
          title={isCollapsed ? t('sidebar.logout') : undefined}
          className={`flex items-center rounded-xl bg-bg-secondary/70 border border-border-light text-text-secondary text-xs font-medium transition-[background-color,color,border-color,transform] duration-150 ease-[var(--ease-out)] active:scale-[0.98] [@media(hover:hover)_and_(pointer:fine)]:hover:bg-semantic-danger-bg [@media(hover:hover)_and_(pointer:fine)]:hover:text-semantic-danger cursor-pointer ${
            isCollapsed
              ? 'justify-center py-2 px-0'
              : 'gap-2.5 py-2 px-3'
          }`}
        >
          <LogOut size={16} className="shrink-0" />
          {!isCollapsed && (
            <span className="truncate">{t('sidebar.logout')}</span>
          )}
        </button>
      </div>
    </aside>
  );
}
