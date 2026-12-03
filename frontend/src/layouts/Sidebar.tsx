import React from 'react';
import {motion} from 'motion/react';
import {
  BarChart3,
  Boxes,
  ChefHat,
  ClipboardList,
  LayoutGrid,
  Lock,
  LogOut,
  UtensilsCrossed,
} from 'lucide-react';
import type {NavSection} from '@/src/features/floor/types/floor.types';
import {ROLE_PERMISSIONS, type StaffUser} from '@/src/features/operations/types/operations.types';

interface SidebarProps {
  activeNav: NavSection;
  onSelectNav: (nav: NavSection) => void;
  staff: StaffUser;
  onLockTerminal: () => void;
  onLogout: () => void;
}

const NAV_ITEMS: Array<{
  id: NavSection;
  label: string;
  icon: React.ComponentType<{className?: string}>;
}> = [
  {id: 'floor', label: 'Floor', icon: LayoutGrid},
  {id: 'orders', label: 'Orders', icon: ClipboardList},
  {id: 'kitchen', label: 'Kitchen', icon: ChefHat},
  {id: 'menu', label: 'Menu', icon: UtensilsCrossed},
  {id: 'inventory', label: 'Stock', icon: Boxes},
  {id: 'dashboard', label: 'Admin', icon: BarChart3},
];

export const Sidebar: React.FC<SidebarProps> = ({
  activeNav,
  onSelectNav,
  staff,
  onLockTerminal,
  onLogout,
}) => {
  const permissions = ROLE_PERMISSIONS[staff.role];
  const allowedNavs = permissions.allowedNav;
  const visibleItems = allowedNavs
    .map((navId) => NAV_ITEMS.find((item) => item.id === navId))
    .filter((item): item is (typeof NAV_ITEMS)[number] => Boolean(item));

  return (
    <aside
      aria-label="Primary navigation"
      className="order-2 flex min-h-[60px] w-full shrink-0 flex-row items-center justify-between border-t border-[#E5E7EB] bg-white px-2 pb-[env(safe-area-inset-bottom)] select-none sm:order-1 sm:h-full sm:w-[72px] sm:flex-col sm:border-r sm:border-t-0 sm:px-0 sm:py-2.5"
    >
      <nav className="flex flex-1 flex-row items-center justify-around gap-1 sm:w-full sm:flex-none sm:flex-col sm:justify-start sm:gap-1.5 sm:px-1.5">
        {visibleItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeNav === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectNav(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`group relative flex min-h-[48px] min-w-[54px] flex-col items-center justify-center gap-1 rounded-xl px-2 py-1.5 transition-colors active:scale-[0.96] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E85D35] sm:min-h-[56px] sm:w-full sm:px-1 ${
                isActive
                  ? 'text-[#E85D35]'
                  : 'text-[#737780] hover:bg-[#F5F6F8] hover:text-[#202124]'
              }`}
            >
              {isActive && (
                <motion.span
                  layoutId="sidebar-active-indicator"
                  transition={{type: 'spring', stiffness: 460, damping: 36}}
                  className="pointer-events-none absolute inset-0 rounded-xl bg-[#FFF4F0]"
                />
              )}
              <Icon
                className={`relative z-10 h-5 w-5 transition-colors ${
                  isActive ? 'text-[#E85D35]' : 'text-[#737780] group-hover:text-[#202124]'
                }`}
              />
              <span
                className={`relative z-10 whitespace-nowrap text-[11px] leading-none tracking-[-0.01em] ${
                  isActive ? 'font-semibold text-[#E85D35]' : 'font-medium'
                }`}
              >
                {item.label}
              </span>
            </button>
          );
        })}
      </nav>

      <div className="hidden w-full flex-col items-center gap-1 border-t border-[#E5E7EB] px-1.5 pt-2.5 sm:flex">
        {permissions.canUseLockScreen && (
          <button
            type="button"
            onClick={onLockTerminal}
            title="Lock screen"
            className="flex min-h-[46px] w-full flex-col items-center justify-center gap-1 rounded-xl py-1 text-[#737780] transition-all hover:bg-[#F5F6F8] hover:text-[#202124] active:scale-[0.96]"
          >
            <Lock className="h-4 w-4" />
            <span className="whitespace-nowrap text-[10px] font-medium leading-none">Lock</span>
          </button>
        )}

        <button
          type="button"
          onClick={onLogout}
          title="Sign out"
          className="flex min-h-[46px] w-full flex-col items-center justify-center gap-1 rounded-xl py-1 text-[#737780] transition-all hover:bg-[#FFF4F0] hover:text-[#E85D35] active:scale-[0.96]"
        >
          <LogOut className="h-4 w-4" />
          <span className="whitespace-nowrap text-[10px] font-medium leading-none">Exit</span>
        </button>
      </div>
    </aside>
  );
};
