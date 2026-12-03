import React, {useEffect, useState} from 'react';
import {AlertCircle, Eye, EyeOff, KeyRound, Lock, Mail, X} from 'lucide-react';
import type {StaffUser} from '@/src/features/operations/types/operations.types';

interface ChangeLockPinModalProps {
  isOpen: boolean;
  staff: StaffUser;
  onClose: () => void;
  onUpdatePin: (currentPin: string, newPin: string) => Promise<{ok: boolean; error?: string}>;
}

export const ChangeLockPinModal: React.FC<ChangeLockPinModalProps> = ({
  isOpen,
  staff,
  onClose,
  onUpdatePin,
}) => {
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [showPins, setShowPins] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setCurrentPin('');
      setNewPin('');
      setConfirmPin('');
      setShowPins(false);
      setError(null);
      setIsSaving(false);
    }
  }, [isOpen, staff.id]);

  if (!isOpen) return null;

  const resetAndClose = () => {
    setCurrentPin('');
    setNewPin('');
    setConfirmPin('');
    setError(null);
    setShowPins(false);
    setIsSaving(false);
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (staff.hasPin && !/^\d{4}$/.test(currentPin)) {
      setError('Enter your current 4-digit lock PIN.');
      return;
    }
    if (!/^\d{4}$/.test(newPin)) {
      setError('New lock PIN must be exactly 4 digits.');
      return;
    }
    if (newPin !== confirmPin) {
      setError('New lock PIN and confirmation do not match.');
      return;
    }

    setIsSaving(true);
    try {
      const res = await onUpdatePin(currentPin, newPin);
      if (!res.ok) {
        setError(res.error ?? 'Could not update lock PIN.');
        return;
      }
      resetAndClose();
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#202124]/55 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="change-pin-heading"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#FFF4F0] text-[#E85D35]">
              <KeyRound className="h-4 w-4" />
            </span>
            <div>
              <h2
                id="change-pin-heading"
                className="font-[family-name:var(--font-display)] text-base font-bold text-[#202124]"
              >
                Change Lock PIN
              </h2>
              <p className="text-[11px] text-[#737780]">{staff.name}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={resetAndClose}
            aria-label="Close"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-[#737780] hover:bg-[#F5F6F8]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Locked Login Credentials (Read-Only — Managed by Admin) */}
        <div className="mt-4 rounded-xl border border-[#E5E7EB] bg-[#F5F6F8] p-3">
          <div className="flex items-center justify-between text-[11px] font-semibold text-[#737780]">
            <span>Login Credentials</span>
            <span className="inline-flex items-center gap-1 text-[10px] font-medium text-[#737780]">
              <Lock className="h-3 w-3" />
              Managed by Admin
            </span>
          </div>
          <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white/75 px-2.5 py-2 text-xs text-[#737780]">
              <Mail className="h-3.5 w-3.5 shrink-0 text-[#9AA0A6]" />
              <span className="truncate font-mono text-[11px]">{staff.email}</span>
            </div>
            <div className="flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white/75 px-2.5 py-2 text-xs text-[#737780]">
              <Lock className="h-3.5 w-3.5 shrink-0 text-[#9AA0A6]" />
              <span className="font-mono text-[11px]">••••••••</span>
            </div>
          </div>
        </div>

        {/* Editable Lock PIN Fields */}
        <div className="mt-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#202124]">4-Digit Lock PIN</span>
            <button
              type="button"
              onClick={() => setShowPins((prev) => !prev)}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-[#737780] hover:bg-[#F5F6F8] hover:text-[#202124]"
            >
              {showPins ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              {showPins ? 'Hide' : 'Show'}
            </button>
          </div>

          {staff.hasPin && (
            <div>
              <label htmlFor="pin-current" className="block text-xs font-medium text-[#202124]">
                Current Lock PIN
              </label>
              <input
                id="pin-current"
                type={showPins ? 'text' : 'password'}
                inputMode="numeric"
                maxLength={4}
                required
                value={currentPin}
                onChange={(e) => {
                  setCurrentPin(e.target.value.replace(/\D/g, '').slice(0, 4));
                  setError(null);
                }}
                placeholder="••••"
                className="mt-1 h-11 w-full rounded-lg border border-[#D1D5DB] bg-white px-3 font-mono text-base tracking-[0.25em] text-[#202124] focus:border-[#E85D35] focus:outline-none"
              />
            </div>
          )}

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label htmlFor="pin-new" className="block text-xs font-medium text-[#202124]">
                New Lock PIN
              </label>
              <input
                id="pin-new"
                type={showPins ? 'text' : 'password'}
                inputMode="numeric"
                maxLength={4}
                required
                value={newPin}
                onChange={(e) => {
                  setNewPin(e.target.value.replace(/\D/g, '').slice(0, 4));
                  setError(null);
                }}
                placeholder="••••"
                className="mt-1 h-11 w-full rounded-lg border border-[#D1D5DB] bg-white px-3 font-mono text-base tracking-[0.25em] text-[#202124] focus:border-[#E85D35] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="pin-confirm" className="block text-xs font-medium text-[#202124]">
                Confirm PIN
              </label>
              <input
                id="pin-confirm"
                type={showPins ? 'text' : 'password'}
                inputMode="numeric"
                maxLength={4}
                required
                value={confirmPin}
                onChange={(e) => {
                  setConfirmPin(e.target.value.replace(/\D/g, '').slice(0, 4));
                  setError(null);
                }}
                placeholder="••••"
                className="mt-1 h-11 w-full rounded-lg border border-[#D1D5DB] bg-white px-3 font-mono text-base tracking-[0.25em] text-[#202124] focus:border-[#E85D35] focus:outline-none"
              />
            </div>
          </div>

          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-[#F5C3B3] bg-[#FFF4F0] p-2.5 text-xs font-medium text-[#B84220]">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
        </div>

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={resetAndClose}
            className="min-h-[44px] rounded-xl border border-[#D1D5DB] px-4 text-xs font-medium text-[#202124] hover:bg-[#F5F6F8]"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={isSaving}
            className="min-h-[44px] rounded-xl bg-[#E85D35] px-5 text-xs font-semibold text-white transition-all hover:bg-[#D44E28] active:scale-[0.98] disabled:opacity-60"
          >
            {isSaving ? 'Saving...' : staff.hasPin ? 'Update Lock PIN' : 'Set Lock PIN'}
          </button>
        </div>
      </form>
    </div>
  );
};
