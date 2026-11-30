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
import type {UserRole} from '@/src/features/operations/types/operations.types';

interface LoginScreenProps {
  onAuthenticate: (email: string, password: string) => Promise<{ok: boolean; error?: string}>;
}

interface SeededRolePreset {
  role: UserRole;
  title: string;
  subtitle: string;
  outletTag: string;
  email: string;
  name: string;
  icon: React.ComponentType<{className?: string}>;
  badgeClass: string;
}

const SEEDED_ACCOUNTS: SeededRolePreset[] = [
  {
    role: 'BRAND_ADMIN',
    title: 'Brand Admin',
    subtitle: 'Outlets, menu, stock, staff & dashboard',
    outletTag: 'All Outlets',
    email: 'admin@urbanfork.in',
    name: 'Aarav Mehta',
    icon: Shield,
    badgeClass: 'border-[#F5C3B3] bg-[#FFF4F0] text-[#E85D35]',
  },
  {
    role: 'OUTLET_STAFF',
    title: 'Outlet Staff — Chandigarh',
    subtitle: 'Floor, POS ordering, KOT & billing',
    outletTag: 'Chandigarh (CHD)',
    email: 'staff.chd@urbanfork.in',
    name: 'Riya Sharma',
    icon: Store,
    badgeClass: 'border-[#B7E4CC] bg-[#F4FBF7] text-[#1E8E5A]',
  },
  {
    role: 'OUTLET_STAFF',
    title: 'Outlet Staff — Mohali',
    subtitle: 'Floor, POS ordering, KOT & billing',
    outletTag: 'Mohali (MOH)',
    email: 'staff.moh@urbanfork.in',
    name: 'Kabir Verma',
    icon: Store,
    badgeClass: 'border-[#B7E4CC] bg-[#F4FBF7] text-[#1E8E5A]',
  },
  {
    role: 'KITCHEN_STAFF',
    title: 'Kitchen Display — Chandigarh',
    subtitle: 'Price-free KDS preparation queue',
    outletTag: 'Chandigarh Kitchen',
    email: 'kitchen.chd@urbanfork.in',
    name: 'Vikram Singh',
    icon: ChefHat,
    badgeClass: 'border-[#F6D79A] bg-[#FFF9ED] text-[#B96C08]',
  },
  {
    role: 'KITCHEN_STAFF',
    title: 'Kitchen Display — Mohali',
    subtitle: 'Price-free KDS preparation queue',
    outletTag: 'Mohali Kitchen',
    email: 'kitchen.moh@urbanfork.in',
    name: 'Harpreet Kaur',
    icon: ChefHat,
    badgeClass: 'border-[#F6D79A] bg-[#FFF9ED] text-[#B96C08]',
  },
];

export const LoginScreen: React.FC<LoginScreenProps> = ({onAuthenticate}) => {
  const [email, setEmail] = useState('admin@urbanfork.in');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsSubmitting(true);

    try {
      const res = await onAuthenticate(email.trim(), password);
      if (!res.ok) {
        setError(res.error ?? 'Invalid email or password.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-dvh w-full flex-col overflow-y-auto bg-[#F5F6F8] text-[#202124] lg:h-dvh lg:flex-row lg:overflow-hidden">
      {/* Left / Top Pane: Live JWT Email & Password Sign-In */}
      <section className="flex w-full shrink-0 flex-col justify-between border-b border-[#E5E7EB] bg-white p-6 sm:p-8 lg:w-[430px] lg:border-b-0 lg:border-r lg:p-10">
        <div>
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
            <p className="mt-1 text-xs text-[#737780]">
              Authenticated via live PostgreSQL &amp; JWT session.
            </p>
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
                  placeholder="Enter password (DineOS@2026 for seeded accounts)"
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

        <p className="mt-6 text-[11px] text-[#737780]">
          Lock screen uses your 4-digit tablet PIN after signing in.
        </p>
      </section>

      {/* Right / Bottom Pane: Seeded Account Directory (fills email cleanly without bypassing auth) */}
      <section className="flex flex-1 flex-col justify-center p-6 sm:p-8 lg:overflow-y-auto lg:p-12">
        <div className="mx-auto w-full max-w-2xl">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-[family-name:var(--font-display)] text-lg font-bold text-[#202124]">
                Seeded Staff Accounts
              </h2>
              <p className="mt-0.5 text-xs text-[#737780]">
                Tap any account to pre-fill its email, then enter password{' '}
                <code className="rounded bg-white px-1.5 py-0.5 font-mono text-[11px] text-[#202124] border border-[#E5E7EB]">
                  DineOS@2026
                </code>
              </p>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {SEEDED_ACCOUNTS.map((acct) => {
              const Icon = acct.icon;
              const isSelected = email.trim().toLowerCase() === acct.email;
              return (
                <button
                  key={acct.email}
                  type="button"
                  onClick={() => {
                    setEmail(acct.email);
                    setError(null);
                  }}
                  className={`flex flex-col justify-between rounded-xl border p-4 text-left transition-all ${
                    isSelected
                      ? 'border-[#E85D35] bg-white ring-1 ring-[#E85D35]/30'
                      : 'border-[#E5E7EB] bg-white hover:border-[#D1D5DB]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${acct.badgeClass}`}
                    >
                      <Icon className="h-3 w-3" />
                      {acct.title}
                    </span>
                    <span className="font-mono text-[10px] text-[#737780]">{acct.outletTag}</span>
                  </div>
                  <div className="mt-3">
                    <div className="text-sm font-semibold text-[#202124]">{acct.name}</div>
                    <div className="font-mono text-xs text-[#737780]">{acct.email}</div>
                    <div className="mt-1 text-[11px] text-[#737780]">{acct.subtitle}</div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </section>
    </div>
  );
};
