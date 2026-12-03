import React, {useCallback, useEffect, useRef, useState} from 'react';
import {Delete, Lock, LogOut} from 'lucide-react';
import type {StaffUser} from '@/src/features/operations/types/operations.types';

interface LockScreenModalProps {
  isOpen: boolean;
  staff: StaffUser;
  outletName: string;
  onVerifyPin: (pin: string) => Promise<{ok: boolean; error?: string}>;
  onUnlock: () => void;
  onLogout: () => void;
}

export const LockScreenModal: React.FC<LockScreenModalProps> = ({
  isOpen,
  staff,
  outletName,
  onVerifyPin,
  onUnlock,
  onLogout,
}) => {
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isVerifying, setIsVerifying] = useState(false);
  const clearTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (clearTimerRef.current !== null) {
        window.clearTimeout(clearTimerRef.current);
      }
    };
  }, []);

  const submitPin = useCallback(
    async (entered: string) => {
      setIsVerifying(true);
      setError(null);
      try {
        const res = await onVerifyPin(entered);
        if (res.ok) {
          setPin('');
          onUnlock();
        } else {
          setError(res.error ?? 'Incorrect lock PIN. Try again.');
          clearTimerRef.current = window.setTimeout(() => setPin(''), 300);
        }
      } finally {
        setIsVerifying(false);
      }
    },
    [onVerifyPin, onUnlock],
  );

  const handleDigit = useCallback(
    (digit: string) => {
      if (isVerifying || pin.length >= 4) return;
      if (clearTimerRef.current !== null) {
        window.clearTimeout(clearTimerRef.current);
        clearTimerRef.current = null;
      }
      setError(null);
      const next = `${pin}${digit}`;
      setPin(next);
      if (next.length === 4) {
        void submitPin(next);
      }
    },
    [isVerifying, pin, submitPin],
  );

  const handleBackspace = useCallback(() => {
    if (isVerifying) return;
    setError(null);
    setPin((prev) => prev.slice(0, -1));
  }, [isVerifying]);

  const handleClear = useCallback(() => {
    if (isVerifying) return;
    setError(null);
    setPin('');
  }, [isVerifying]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) {
        e.preventDefault();
        handleDigit(e.key);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        handleBackspace();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        handleClear();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, handleDigit, handleBackspace, handleClear]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#202124]/65 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="lock-screen-heading"
    >
      <div className="w-full max-w-sm rounded-2xl border border-[#E5E7EB] bg-white p-6 shadow-2xl">
        <div className="flex flex-col items-center text-center">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#FFF4F0] text-[#E85D35]">
            <Lock className="h-5 w-5" />
          </div>
          <h2 id="lock-screen-heading" className="mt-2.5 text-lg font-bold text-[#202124]">
            Screen Locked
          </h2>
          <p className="mt-0.5 text-xs text-[#737780]">
            <span className="font-medium text-[#202124]">{staff.name}</span> · {outletName}
          </p>

          {/* PIN Dots */}
          <div className="mt-4 flex items-center gap-3.5" aria-label="Entered PIN digits">
            {[0, 1, 2, 3].map((slot) => (
              <span
                key={slot}
                className={`h-3.5 w-3.5 rounded-full border transition-colors ${
                  slot < pin.length
                    ? 'border-[#E85D35] bg-[#E85D35]'
                    : 'border-[#D1D5DB] bg-[#F5F6F8]'
                }`}
              />
            ))}
          </div>

          {error ? (
            <p className="mt-2 text-xs font-medium text-[#E85D35]">{error}</p>
          ) : (
            <p className="mt-2 text-xs text-[#737780]">
              {isVerifying ? 'Verifying PIN...' : 'Enter your 4-digit lock PIN'}
            </p>
          )}
        </div>

        {/* Tactile Tablet Numpad */}
        <div className="mt-4 grid grid-cols-3 gap-2">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
            <button
              key={digit}
              type="button"
              disabled={isVerifying}
              onClick={() => handleDigit(digit)}
              className="flex h-13 items-center justify-center rounded-xl border border-[#E5E7EB] bg-[#F5F6F8] font-mono text-lg font-semibold text-[#202124] transition-all hover:bg-[#ECEEF2] active:scale-[0.96] active:bg-[#E5E7EB] disabled:opacity-60"
            >
              {digit}
            </button>
          ))}
          <button
            type="button"
            disabled={isVerifying}
            onClick={handleClear}
            className="flex h-13 items-center justify-center rounded-xl border border-[#E5E7EB] bg-white text-xs font-semibold text-[#737780] transition-all hover:bg-[#F5F6F8] hover:text-[#202124] active:scale-[0.96] disabled:opacity-60"
          >
            Clear
          </button>
          <button
            type="button"
            disabled={isVerifying}
            onClick={() => handleDigit('0')}
            className="flex h-13 items-center justify-center rounded-xl border border-[#E5E7EB] bg-[#F5F6F8] font-mono text-lg font-semibold text-[#202124] transition-all hover:bg-[#ECEEF2] active:scale-[0.96] active:bg-[#E5E7EB] disabled:opacity-60"
          >
            0
          </button>
          <button
            type="button"
            disabled={isVerifying}
            onClick={handleBackspace}
            aria-label="Backspace"
            className="flex h-13 items-center justify-center rounded-xl border border-[#E5E7EB] bg-white text-[#737780] transition-all hover:bg-[#F5F6F8] hover:text-[#202124] active:scale-[0.96] disabled:opacity-60"
          >
            <Delete className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 border-t border-[#E5E7EB] pt-4">
          <button
            type="button"
            onClick={() => {
              setPin('');
              setError(null);
              onUnlock();
              onLogout();
            }}
            className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl border border-[#F5C3B3] bg-[#FFF4F0] px-4 text-xs font-semibold text-[#E85D35] transition-all hover:bg-[#E85D35] hover:text-white active:scale-[0.98]"
          >
            <LogOut className="h-4 w-4" />
            Sign Out
          </button>
        </div>
      </div>
    </div>
  );
};
