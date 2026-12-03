import React, {useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {
  AlertCircle,
  ArrowRight,
  ChefHat,
  LogOut,
  RefreshCw,
  Shield,
  ShieldCheck,
  Store,
} from 'lucide-react';
import {liveApi} from '@/src/features/operations/services/live-api';
import type {StaffUser, UserRole} from '@/src/features/operations/types/operations.types';

interface SuperAdminHubProps {
  currentUser: StaffUser;
  onSelectAccount: (userId: string) => Promise<void>;
  onContinueAsAdmin: () => void;
  onLogout: () => void;
}

const ROLE_META: Record<
  Exclude<UserRole, 'SUPER_ADMIN'>,
  {
    label: string;
    description: string;
    icon: React.ComponentType<{className?: string}>;
    badgeClass: string;
  }
> = {
  BRAND_ADMIN: {
    label: 'Brand Admin',
    description: 'Dashboard, menu, stock, staff & floor designer',
    icon: Shield,
    badgeClass: 'border-[#F5C3B3] bg-[#FFF4F0] text-[#E85D35]',
  },
  OUTLET_STAFF: {
    label: 'Outlet Staff',
    description: 'Floor operations, POS ordering, KOT & UPI/Cash settlement',
    icon: Store,
    badgeClass: 'border-[#B7E4CC] bg-[#F4FBF7] text-[#1E8E5A]',
  },
  KITCHEN_STAFF: {
    label: 'Kitchen Staff',
    description: 'Price-free KDS preparation & ready queue',
    icon: ChefHat,
    badgeClass: 'border-[#F6D79A] bg-[#FFF9ED] text-[#B96C08]',
  },
};

export const SuperAdminHub: React.FC<SuperAdminHubProps> = ({
  currentUser,
  onSelectAccount,
  onContinueAsAdmin,
  onLogout,
}) => {
  const [switchingUserId, setSwitchingUserId] = useState<string | null>(null);
  const [switchError, setSwitchError] = useState<string | null>(null);

  const accountsQuery = useQuery({
    queryKey: ['super-admin-test-accounts'],
    queryFn: () => liveApi.listTestAccounts(),
    staleTime: 10_000,
  });

  const outlets = accountsQuery.data?.outlets ?? [];
  const accounts = accountsQuery.data?.accounts ?? [];

  const getOutletNames = (acct: StaffUser) => {
    if (acct.role === 'BRAND_ADMIN') return 'All Outlets';
    const names = acct.assignedOutletIds
      .map((id) => outlets.find((o) => o.id === id)?.name)
      .filter(Boolean);
    return names.length > 0 ? names.join(', ') : 'Assigned Outlet';
  };

  const handleDirectLogin = async (userId: string) => {
    setSwitchError(null);
    setSwitchingUserId(userId);
    try {
      await onSelectAccount(userId);
    } catch (err) {
      setSwitchError(err instanceof Error ? err.message : 'Unable to switch into account.');
    } finally {
      setSwitchingUserId(null);
    }
  };

  const superAdminLabel = currentUser.superAdminSession?.fullName ?? currentUser.name;

  return (
    <div className="flex min-h-dvh w-full flex-col bg-[#F5F6F8] p-4 text-[#202124] sm:p-8">
      <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col justify-center">
        <div className="rounded-2xl border border-[#E5E7EB] bg-white p-6 shadow-xs sm:p-8">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#E5E7EB] pb-5">
            <div className="flex items-center gap-3">
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#202124] text-white">
                <ShieldCheck className="h-5 w-5 text-[#E85D35]" />
              </span>
              <div>
                <div className="inline-flex items-center gap-2">
                  <h1 className="font-[family-name:var(--font-display)] text-xl font-bold tracking-[-0.02em] text-[#202124]">
                    Super Admin — Direct Testing Login
                  </h1>
                </div>
                <p className="mt-0.5 text-xs text-[#737780]">
                  Signed in as <strong className="text-[#202124]">{superAdminLabel}</strong>. Pick any Admin or Staff account to enter directly without re-entering passwords.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {currentUser.superAdminSession && (
                <button
                  type="button"
                  disabled={Boolean(switchingUserId)}
                  onClick={() => handleDirectLogin(currentUser.superAdminSession!.id)}
                  className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-[#202124] bg-[#202124] px-3.5 text-xs font-semibold text-white hover:bg-[#33353A] disabled:opacity-50"
                >
                  <ShieldCheck className="h-3.5 w-3.5 text-[#E85D35]" />
                  Return to Super Admin
                </button>
              )}
              {currentUser.role === 'SUPER_ADMIN' || currentUser.superAdminSession ? (
                <button
                  type="button"
                  onClick={onContinueAsAdmin}
                  className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3.5 text-xs font-semibold text-[#202124] hover:bg-[#F5F6F8]"
                >
                  {currentUser.role === 'SUPER_ADMIN' ? 'Open Admin Console' : 'Back to Workspace'}
                </button>
              ) : null}
              <button
                type="button"
                onClick={onLogout}
                className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-[#F5C3B3] bg-[#FFF4F0] px-3.5 text-xs font-semibold text-[#E85D35] hover:bg-[#E85D35] hover:text-white"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign Out
              </button>
            </div>
          </div>

          {switchError && (
            <div className="mt-4 flex items-center gap-2 rounded-lg border border-[#F5C3B3] bg-[#FFF4F0] p-3 text-xs font-medium text-[#B84220]">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{switchError}</span>
            </div>
          )}

          {accountsQuery.isLoading ? (
            <div className="flex items-center justify-center gap-2 py-12 text-xs text-[#737780]">
              <RefreshCw className="h-4 w-4 animate-spin text-[#E85D35]" />
              Loading team accounts...
            </div>
          ) : accountsQuery.isError ? (
            <div className="mt-4 flex items-center justify-between rounded-xl border border-[#F5C3B3] bg-[#FFF4F0] p-4 text-xs text-[#B84220]">
              <span>Could not load accounts for direct login.</span>
              <button
                type="button"
                onClick={() => accountsQuery.refetch()}
                className="rounded-lg bg-white px-3 py-1.5 font-semibold text-[#202124] border border-[#E5E7EB]"
              >
                Retry
              </button>
            </div>
          ) : (
            <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {accounts.map((acct) => {
                const roleKey =
                  acct.role === 'SUPER_ADMIN'
                    ? 'BRAND_ADMIN'
                    : (acct.role as Exclude<UserRole, 'SUPER_ADMIN'>);
                const meta = ROLE_META[roleKey] ?? ROLE_META.OUTLET_STAFF;
                const Icon = meta.icon;
                const isBusy = switchingUserId === acct.id;
                const isCurrentTarget = currentUser.id === acct.id;

                return (
                  <button
                    key={acct.id}
                    type="button"
                    disabled={Boolean(switchingUserId)}
                    onClick={() => handleDirectLogin(acct.id)}
                    className={`group flex flex-col justify-between rounded-xl border p-4 text-left transition-all ${
                      isCurrentTarget
                        ? 'border-[#E85D35] bg-[#FFF9F6] ring-1 ring-[#E85D35]/30'
                        : 'border-[#E5E7EB] bg-white hover:border-[#202124] hover:shadow-xs'
                    } disabled:opacity-60`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${meta.badgeClass}`}
                        >
                          <Icon className="h-3 w-3" />
                          {meta.label}
                        </span>
                        <span className="text-[10px] font-medium text-[#737780] truncate">
                          {getOutletNames(acct)}
                        </span>
                      </div>
                      <div className="mt-3 text-sm font-bold text-[#202124]">{acct.name}</div>
                      <div className="font-mono text-xs text-[#737780]">{acct.email}</div>
                      <div className="mt-1.5 text-[11px] leading-snug text-[#737780]">
                        {meta.description}
                      </div>
                    </div>

                    <div className="mt-4 flex items-center justify-between border-t border-[#F0F1F4] pt-2.5 text-xs font-semibold text-[#E85D35]">
                      <span>
                        {isBusy
                          ? 'Switching...'
                          : isCurrentTarget
                            ? 'Active Session — Re-enter'
                            : 'Login Directly'}
                      </span>
                      <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
