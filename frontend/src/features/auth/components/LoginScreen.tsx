import React, {useState} from 'react';
import {
  AlertCircle,
  ArrowRight,
  ChefHat,
  Eye,
  EyeOff,
  Lock,
  Mail,
  Shield,
  Store,
} from 'lucide-react';
import type {StaffUser, UserRole} from '@/src/features/operations/types/operations.types';

interface LoginScreenProps {
  staffList: StaffUser[];
  onAuthenticate: (email: string, password: string) => {ok: boolean; error?: string};
  onQuickSignIn: (userId: string) => void;
}

const WORKSPACE_META: Record<
  UserRole,
  {
    title: string;
    subtitle: string;
    icon: React.ComponentType<{className?: string}>;
    badgeClass: string;
  }
> = {
  BRAND_ADMIN: {
    title: 'Admin',
    subtitle: 'Outlets, menu, stock & staff',
    icon: Shield,
    badgeClass: 'border-[#F5C3B3] bg-[#FFF4F0] text-[#E85D35]',
  },
  OUTLET_STAFF: {
    title: 'Outlet Staff',
    subtitle: 'Floor, orders & billing',
    icon: Store,
    badgeClass: 'border-[#B7E4CC] bg-[#F4FBF7] text-[#1E8E5A]',
  },
  KITCHEN_STAFF: {
    title: 'Kitchen',
    subtitle: 'Order tickets',
    icon: ChefHat,
    badgeClass: 'border-[#F6D79A] bg-[#FFF9ED] text-[#B96C08]',
  },
};

export const LoginScreen: React.FC<LoginScreenProps> = ({
  staffList,
  onAuthenticate,
  onQuickSignIn,
}) => {
  const [email, setEmail] = useState('admin@urbanfork.in');
  const [password, setPassword] = useState('demo1234');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsSubmitting(true);

    window.setTimeout(() => {
      const res = onAuthenticate(email, password);
      setIsSubmitting(false);
      if (!res.ok) {
        setError(res.error ?? 'Invalid email or password.');
      }
    }, 150);
  };

  const rolesOrder: UserRole[] = ['BRAND_ADMIN', 'OUTLET_STAFF', 'KITCHEN_STAFF'];

  return (
    <div className="flex min-h-dvh w-full flex-col overflow-y-auto bg-[#F5F6F8] text-[#202124] lg:h-dvh lg:flex-row lg:overflow-hidden">
      {/* Left / Top Pane: Email & Password Sign-In */}
      <section className="flex w-full shrink-0 flex-col justify-between border-b border-[#E5E7EB] bg-white p-6 sm:p-8 lg:w-[430px] lg:border-b-0 lg:border-r lg:p-10">
        <div>
          {/* DineOS Brand Mark */}
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#202124]">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <rect x="8" y="3" width="8" height="2.4" rx="1.2" fill="#E85D35" />
                <rect x="8" y="18.6" width="8" height="2.4" rx="1.2" fill="#E85D35" />
                <rect x="3" y="8" width="2.4" height="8" rx="1.2" fill="#FFFFFF" fillOpacity="0.82" />
                <rect x="18.6" y="8" width="2.4" height="8" rx="1.2" fill="#FFFFFF" fillOpacity="0.82" />
                <rect x="7" y="7" width="10" height="10" rx="2.4" fill="#FFFFFF" />
                <circle cx="12" cy="12" r="2.2" fill="#E85D35" />
              </svg>
            </span>
            <div>
              <div className="font-[family-name:var(--font-display)] text-xl font-bold tracking-[-0.02em] text-[#202124]">
                Dine<span className="text-[#E85D35]">OS</span>
              </div>
              <div className="text-[11px] font-medium text-[#737780]">
                Urban Fork Restaurant Group
              </div>
            </div>
          </div>

          <div className="mt-7 lg:mt-9">
            <h1 className="font-[family-name:var(--font-display)] text-2xl font-bold tracking-[-0.02em] text-[#202124]">
              Sign In
            </h1>
          </div>

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div>
              <label htmlFor="login-email" className="block text-xs font-semibold text-[#202124]">
                Email
              </label>
              <div className="relative mt-1.5">
                <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9AA0A6]" />
                <input
                  id="login-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    setError(null);
                  }}
                  placeholder="name@urbanfork.in"
                  className="h-12 w-full rounded-lg border border-[#D1D5DB] bg-white pl-10 pr-3 text-sm text-[#202124] placeholder:text-[#9AA0A6] focus:border-[#E85D35] focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label htmlFor="login-password" className="block text-xs font-semibold text-[#202124]">
                Password
              </label>
              <div className="relative mt-1.5">
                <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9AA0A6]" />
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setError(null);
                  }}
                  placeholder="Enter password"
                  className="h-12 w-full rounded-lg border border-[#D1D5DB] bg-white pl-10 pr-11 text-sm text-[#202124] placeholder:text-[#9AA0A6] focus:border-[#E85D35] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-md text-[#737780] hover:bg-[#F5F6F8] hover:text-[#202124]"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {error && (
              <div className="flex items-start gap-2 rounded-lg border border-[#F5C3B3] bg-[#FFF4F0] p-3 text-xs font-medium text-[#B84220]">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={isSubmitting}
              className="flex h-12 w-full items-center justify-center gap-2 rounded-lg bg-[#E85D35] text-sm font-semibold text-white transition-colors hover:bg-[#D44E28] disabled:opacity-60"
            >
              <span>{isSubmitting ? 'Signing in...' : 'Sign In'}</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>
        </div>

        <p className="mt-6 border-t border-[#E5E7EB] pt-4 text-xs text-[#737780]">
          Default password for staff accounts:{' '}
          <span className="font-mono font-semibold text-[#202124]">demo1234</span>
        </p>
      </section>

      {/* Right / Bottom Pane: Staff Accounts Directory */}
      <section className="flex min-w-0 flex-1 flex-col justify-start p-6 sm:p-8 lg:justify-center lg:overflow-y-auto lg:p-10 dine-scroll">
        <div className="mx-auto w-full max-w-2xl">
          <h2 className="font-[family-name:var(--font-display)] text-lg font-bold tracking-[-0.02em] text-[#202124]">
            Quick Sign In
          </h2>

          <div className="mt-4 space-y-3.5">
            {rolesOrder.map((roleKey) => {
              const meta = WORKSPACE_META[roleKey];
              const Icon = meta.icon;
              const users = staffList.filter((u) => u.role === roleKey);

              return (
                <div
                  key={roleKey}
                  className="rounded-xl border border-[#E5E7EB] bg-white p-4"
                >
                  <div className="flex items-center gap-2.5 border-b border-[#ECEEF2] pb-3">
                    <span
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border ${meta.badgeClass}`}
                    >
                      <Icon className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="font-[family-name:var(--font-display)] text-sm font-bold text-[#202124]">
                        {meta.title}
                      </div>
                      <div className="text-xs text-[#737780]">{meta.subtitle}</div>
                    </div>
                  </div>

                  <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {users.map((user) => (
                      <button
                        key={user.id}
                        type="button"
                        disabled={!user.isActive}
                        onClick={() => onQuickSignIn(user.id)}
                        className="group flex min-h-[54px] items-center justify-between gap-2 rounded-lg border border-[#E5E7EB] bg-[#F5F6F8]/60 px-3 py-2 text-left transition-colors hover:border-[#E85D35] hover:bg-[#FFF4F0]/50 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#202124] text-[11px] font-semibold text-white">
                            {user.initials}
                          </span>
                          <div className="min-w-0">
                            <div className="truncate text-xs font-semibold text-[#202124]">
                              {user.name}
                            </div>
                            <div className="truncate text-[11px] text-[#737780]">
                              {user.roleLabel}
                            </div>
                            <div className="truncate font-mono text-[10px] text-[#9AA0A6]">
                              {user.email}
                            </div>
                          </div>
                        </div>
                        <ArrowRight className="h-4 w-4 shrink-0 text-[#9AA0A6] transition-transform group-hover:translate-x-0.5 group-hover:text-[#E85D35]" />
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>
    </div>
  );
};
