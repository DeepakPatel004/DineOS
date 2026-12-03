import React, {useEffect, useRef, useState} from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  Bell,
  Building2,
  ChevronDown,
  Clock,
  KeyRound,
  Lock,
  LogOut,
  Receipt,
  Utensils,
} from 'lucide-react';
import {PWAInstallButton} from '@/src/components/pwa/PWAControls';
import type {FloorNotification, Outlet} from '@/src/features/floor/types/floor.types';
import {
  ROLE_PERMISSIONS,
  type StaffUser,
  type UserRole,
} from '@/src/features/operations/types/operations.types';

interface TopbarProps {
  outlets?: Outlet[];
  selectedOutlet: Outlet | null;
  onSelectOutlet?: (outletId: string) => void;
  staff: StaffUser;
  notifications: FloorNotification[];
  onNotificationSelect: (notification: FloorNotification) => void;
  onLockTerminal: () => void;
  onOpenChangePin: () => void;
  onOpenRoleSwitcher?: () => void;
  onLogout: () => void;
}

const ROLE_SHORT_LABEL: Record<UserRole, string> = {
  SUPER_ADMIN: 'Super Admin',
  BRAND_ADMIN: 'Admin',
  OUTLET_STAFF: 'Outlet POS',
  KITCHEN_STAFF: 'Kitchen',
};

export const Topbar: React.FC<TopbarProps> = ({
  selectedOutlet,
  staff,
  notifications,
  onNotificationSelect,
  onLockTerminal,
  onOpenChangePin,
  onOpenRoleSwitcher,
  onLogout,
}) => {
  const [openMenu, setOpenMenu] = useState<'notifications' | 'profile' | null>(null);
  const barRef = useRef<HTMLDivElement>(null);

  const permissions = ROLE_PERMISSIONS[staff.role];
  const visibleNotifications =
    staff.role === 'BRAND_ADMIN' || staff.role === 'SUPER_ADMIN'
      ? notifications.filter((n) => n.category === 'inventory')
      : staff.role === 'KITCHEN_STAFF'
        ? notifications.filter((n) => n.category === 'kitchen')
        : notifications.filter((n) => n.category !== 'inventory');

  const notificationHeading =
    staff.role === 'BRAND_ADMIN' || staff.role === 'SUPER_ADMIN'
      ? 'Stock Alerts'
      : staff.role === 'KITCHEN_STAFF'
        ? 'Kitchen Alerts'
        : 'Shift Alerts';

  const notificationEmptyText =
    staff.role === 'BRAND_ADMIN' || staff.role === 'SUPER_ADMIN'
      ? 'All stocks healthy'
      : staff.role === 'KITCHEN_STAFF'
        ? 'No new tickets'
        : 'No alerts';

  useEffect(() => {
    const handleOutside = (event: MouseEvent) => {
      if (barRef.current && !barRef.current.contains(event.target as Node)) {
        setOpenMenu(null);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const toggleMenu = (menu: 'notifications' | 'profile') => {
    setOpenMenu((current) => (current === menu ? null : menu));
  };

  return (
    <header
      ref={barRef}
      className="relative z-30 flex h-[52px] w-full shrink-0 items-center justify-between gap-2 border-b border-[#E5E7EB] bg-white px-3 sm:px-4 select-none"
    >
      {/* Left Zone: Brand + Restaurant Name + Outlet Selector */}
      <div className="flex min-w-0 items-center gap-2 sm:gap-3">
        <div className="flex shrink-0 items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-md bg-[#202124]">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <rect x="8" y="3" width="8" height="2.4" rx="1.2" fill="#E85D35" />
              <rect x="8" y="18.6" width="8" height="2.4" rx="1.2" fill="#E85D35" />
              <rect x="3" y="8" width="2.4" height="8" rx="1.2" fill="#FFFFFF" fillOpacity="0.82" />
              <rect x="18.6" y="8" width="2.4" height="8" rx="1.2" fill="#FFFFFF" fillOpacity="0.82" />
              <rect x="7" y="7" width="10" height="10" rx="2.4" fill="#FFFFFF" />
              <circle cx="12" cy="12" r="2.2" fill="#E85D35" />
            </svg>
          </span>
          <span className="font-[family-name:var(--font-display)] text-[16px] font-bold tracking-[-0.02em] text-[#202124] whitespace-nowrap sm:text-[17px]">
            Dine<span className="text-[#E85D35]">OS</span>
          </span>
        </div>

        <span className="hidden h-5 w-px shrink-0 bg-[#E5E7EB] sm:block" aria-hidden="true" />

        <span className="hidden truncate font-[family-name:var(--font-display)] text-sm font-semibold text-[#202124] sm:inline whitespace-nowrap">
          {selectedOutlet?.brandName ?? 'Urban Fork'}
        </span>

        {/* Static Outlet Label for Outlet/Kitchen Staff only (Brand Admin selects outlets inside each screen) */}
        {!permissions.canSwitchOutlet && selectedOutlet && (
          <div className="flex h-9 items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-[#F5F6F8] px-2.5 text-xs font-medium text-[#202124] whitespace-nowrap sm:px-3">
            <Building2 className="h-3.5 w-3.5 text-[#737780]" />
            <span>{selectedOutlet.name}</span>
          </div>
        )}
      </div>

      {/* Right Zone: Shift Info (Staff/Kitchen) + PWA Install + Notifications (Staff/Kitchen) + Profile */}
      <div className="flex shrink-0 items-center gap-2">
        {!permissions.canSwitchOutlet && selectedOutlet && (
          <>
            <div className="hidden items-center gap-1.5 pr-1 text-xs text-[#737780] md:flex whitespace-nowrap">
              <Clock className="h-3.5 w-3.5 text-[#737780]" />
              <span className="font-medium text-[#202124]">{selectedOutlet.activeShift.name}</span>
            </div>
            <span className="hidden h-4 w-px bg-[#E5E7EB] md:block" aria-hidden="true" />
          </>
        )}

        {/* Super Admin Testing Switcher Trigger */}
        {onOpenRoleSwitcher && (
          <button
            type="button"
            onClick={onOpenRoleSwitcher}
            title="Switch testing account (Super Admin)"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#F5C3B3] bg-[#FFF4F0] px-2.5 text-xs font-semibold text-[#E85D35] transition-colors hover:bg-[#E85D35] hover:text-white whitespace-nowrap"
          >
            <ArrowLeftRight className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Switch Role</span>
          </button>
        )}

        {/* PWA Install Trigger */}
        <PWAInstallButton />

        {/* Notifications Bell (Strictly role-isolated: Admin=Stock Only, Staff=Shift/Billing, Kitchen=New KOTs) */}
        <div className="relative">
          <button
            type="button"
            onClick={() => toggleMenu('notifications')}
            aria-label={`${notificationHeading} (${visibleNotifications.length})`}
            aria-expanded={openMenu === 'notifications'}
            className="relative flex h-10 w-10 items-center justify-center rounded-lg border border-[#E5E7EB] bg-white text-[#202124] transition-colors hover:bg-[#F5F6F8] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E85D35]"
          >
            <Bell className="h-4 w-4" />
            {visibleNotifications.length > 0 && (
              <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#E85D35] px-1 font-mono text-[10px] font-semibold text-white tabular-nums">
                {visibleNotifications.length}
              </span>
            )}
          </button>

          {openMenu === 'notifications' && (
            <div className="absolute right-0 top-11 z-40 w-72 sm:w-80 rounded-xl border border-[#E5E7EB] bg-white p-2 shadow-lg">
              <div className="flex items-center justify-between px-2 py-1.5">
                <span className="text-xs font-semibold text-[#202124]">{notificationHeading}</span>
                <span className="text-[11px] text-[#737780]">
                  {visibleNotifications.length} active
                </span>
              </div>
              {visibleNotifications.length === 0 ? (
                <div className="px-3 py-6 text-center text-xs text-[#737780]">
                  {notificationEmptyText}
                </div>
              ) : (
                <div className="max-h-72 space-y-1 overflow-y-auto dine-scroll">
                  {visibleNotifications.map((notice) => (
                    <button
                      key={notice.id}
                      type="button"
                      onClick={() => {
                        onNotificationSelect(notice);
                        setOpenMenu(null);
                      }}
                      className="flex w-full items-start gap-2.5 rounded-lg p-2.5 text-left transition-colors hover:bg-[#F5F6F8]"
                    >
                      <span
                        className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md ${
                          notice.category === 'inventory'
                            ? 'bg-[#FFF9ED] text-[#C97A10]'
                            : notice.category === 'billing'
                              ? 'bg-[#FFF9ED] text-[#C97A10]'
                              : 'bg-[#F4FBF7] text-[#1E8E5A]'
                        }`}
                      >
                        {notice.category === 'inventory' ? (
                          <AlertTriangle className="h-3.5 w-3.5" />
                        ) : notice.category === 'billing' ? (
                          <Receipt className="h-3.5 w-3.5" />
                        ) : (
                          <Utensils className="h-3.5 w-3.5" />
                        )}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold text-[#202124]">
                          {notice.title}
                        </div>
                        <div className="mt-0.5 text-[11px] leading-snug text-[#737780]">
                          {notice.detail}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Staff Profile Menu (Strictly current session only — no role switching) */}
        <div className="relative">
          <button
            type="button"
            onClick={() => toggleMenu('profile')}
            aria-expanded={openMenu === 'profile'}
            className="flex h-10 items-center gap-2 rounded-lg border border-[#E5E7EB] bg-white pl-2 pr-2.5 transition-colors hover:bg-[#F5F6F8] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E85D35]"
          >
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#202124] text-[10px] font-semibold text-white">
              {staff.initials}
            </span>
            <div className="hidden text-left leading-tight sm:block">
              <div className="text-xs font-semibold text-[#202124] whitespace-nowrap">
                {staff.name.split(' ')[0]}
              </div>
              <div className="text-[10px] font-medium text-[#737780] whitespace-nowrap">
                {ROLE_SHORT_LABEL[staff.role]}
              </div>
            </div>
            <ChevronDown className="h-3.5 w-3.5 text-[#737780]" />
          </button>

          {openMenu === 'profile' && (
            <div className="absolute right-0 top-11 z-40 w-64 rounded-xl border border-[#E5E7EB] bg-white p-3 shadow-xl">
              <div className="flex items-center gap-2.5 border-b border-[#E5E7EB] pb-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#202124] text-xs font-semibold text-white">
                  {staff.initials}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold text-[#202124]">{staff.name}</div>
                  <div className="truncate text-xs text-[#737780]">{staff.roleLabel}</div>
                  <div className="truncate font-mono text-[10px] text-[#9AA0A6]">{staff.email}</div>
                </div>
              </div>

              <div className="mt-2.5 space-y-1.5">
                {permissions.canUseLockScreen && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setOpenMenu(null);
                        onOpenChangePin();
                      }}
                      className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg border border-[#E5E7EB] bg-white text-xs font-medium text-[#202124] transition-colors hover:bg-[#F5F6F8]"
                    >
                      <KeyRound className="h-3.5 w-3.5 text-[#E85D35]" />
                      Change Lock PIN
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setOpenMenu(null);
                        onLockTerminal();
                      }}
                      className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg border border-[#E5E7EB] bg-[#F5F6F8] text-xs font-medium text-[#202124] transition-colors hover:bg-[#ECEEF2]"
                    >
                      <Lock className="h-3.5 w-3.5" />
                      Lock Screen
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenu(null);
                    onLogout();
                  }}
                  className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg border border-[#F5C3B3] bg-[#FFF4F0] text-xs font-semibold text-[#E85D35] transition-colors hover:bg-[#E85D35] hover:text-white"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Sign Out
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
