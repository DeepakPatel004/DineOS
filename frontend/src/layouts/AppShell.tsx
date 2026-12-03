import React, {useEffect, useState} from 'react';
import {OfflineIndicator} from '@/src/components/pwa/PWAControls';
import type {FloorNotification, NavSection, Outlet} from '@/src/features/floor/types/floor.types';
import {ROLE_PERMISSIONS, type StaffUser} from '@/src/features/operations/types/operations.types';
import {ChangeLockPinModal} from './ChangeLockPinModal';
import {LockScreenModal} from './LockScreenModal';
import {Sidebar} from './Sidebar';
import {Topbar} from './Topbar';

interface AppShellProps {
  activeNav: NavSection;
  onSelectNav: (nav: NavSection) => void;
  outlets: Outlet[];
  selectedOutlet: Outlet | null;
  onSelectOutlet: (outletId: string) => void;
  staff: StaffUser;
  notifications: FloorNotification[];
  onNotificationSelect: (notification: FloorNotification) => void;
  onVerifyLockPin: (pin: string) => Promise<{ok: boolean; error?: string}>;
  onUpdateLockPin: (currentPin: string, newPin: string) => Promise<{ok: boolean; error?: string}>;
  onOpenRoleSwitcher?: () => void;
  onLogout: () => void;
  children: React.ReactNode;
}

export const AppShell: React.FC<AppShellProps> = ({
  activeNav,
  onSelectNav,
  outlets,
  selectedOutlet,
  onSelectOutlet,
  staff,
  notifications,
  onNotificationSelect,
  onVerifyLockPin,
  onUpdateLockPin,
  onOpenRoleSwitcher,
  onLogout,
  children,
}) => {
  const [isLocked, setIsLocked] = useState(false);
  const [isChangePinOpen, setIsChangePinOpen] = useState(false);

  const canUseLockScreen = ROLE_PERMISSIONS[staff.role].canUseLockScreen;

  useEffect(() => {
    setIsLocked(false);
    setIsChangePinOpen(false);
  }, [staff.id, canUseLockScreen]);

  const handleLockTerminal = () => {
    if (!canUseLockScreen) return;
    if (!staff.hasPin) {
      setIsChangePinOpen(true);
      return;
    }
    setIsLocked(true);
  };

  const handleOpenChangePin = () => {
    if (!canUseLockScreen) return;
    setIsChangePinOpen(true);
  };

  return (
    <div className="flex h-dvh w-full flex-col overflow-hidden bg-white text-[#202124]">
      <Topbar
        outlets={outlets}
        selectedOutlet={selectedOutlet}
        onSelectOutlet={onSelectOutlet}
        staff={staff}
        notifications={notifications}
        onNotificationSelect={onNotificationSelect}
        onLockTerminal={handleLockTerminal}
        onOpenChangePin={handleOpenChangePin}
        onOpenRoleSwitcher={onOpenRoleSwitcher}
        onLogout={onLogout}
      />

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden sm:flex-row">
        <Sidebar
          activeNav={activeNav}
          onSelectNav={onSelectNav}
          staff={staff}
          onLockTerminal={handleLockTerminal}
          onLogout={onLogout}
        />

        <main className="order-1 relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-white sm:order-2">
          {children}
        </main>
      </div>

      <OfflineIndicator />

      {canUseLockScreen && (
        <>
          <LockScreenModal
            isOpen={isLocked}
            staff={staff}
            outletName={selectedOutlet?.name ?? 'Outlet'}
            onVerifyPin={onVerifyLockPin}
            onUnlock={() => setIsLocked(false)}
            onLogout={onLogout}
          />
          <ChangeLockPinModal
            isOpen={isChangePinOpen}
            staff={staff}
            onClose={() => setIsChangePinOpen(false)}
            onUpdatePin={onUpdateLockPin}
          />
        </>
      )}
    </div>
  );
};
