import React from 'react';
import {AnimatePresence, motion} from 'motion/react';
import {AlertCircle, CheckCircle2, Info, RefreshCw, SearchX, X} from 'lucide-react';
import type {ToastItem} from '@/src/hooks/useToast';

export const LoadingState: React.FC<{mode?: 'grid' | 'list' | 'map'; message?: string}> = ({
  mode = 'grid',
  message = 'Loading tables...',
}) => {
  if (mode === 'list') {
    return (
      <div className="h-full w-full bg-white p-5">
        <div className="mb-3 flex items-center justify-between text-xs text-[#737780]">
          <span>{message}</span>
        </div>
        <div className="space-y-2.5">
          {Array.from({length: 8}).map((_, idx) => (
            <div
              key={idx}
              className="flex h-12 items-center justify-between rounded-lg border border-[#E5E7EB] bg-[#F5F6F8]/70 px-4 animate-pulse"
            >
              <div className="flex items-center gap-4">
                <div className="h-4 w-12 rounded bg-[#E5E7EB]" />
                <div className="h-4 w-24 rounded bg-[#E5E7EB]" />
                <div className="h-4 w-28 rounded bg-[#E5E7EB]" />
              </div>
              <div className="flex items-center gap-6">
                <div className="h-4 w-16 rounded bg-[#E5E7EB]" />
                <div className="h-4 w-20 rounded bg-[#E5E7EB]" />
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="h-full w-full bg-[#F5F6F8]/50 p-5">
      <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 xl:grid-cols-4">
        {Array.from({length: 8}).map((_, idx) => (
          <div
            key={idx}
            className="h-32 rounded-xl border border-[#E5E7EB] bg-white p-4 animate-pulse"
          >
            <div className="flex items-center justify-between">
              <div className="h-5 w-12 rounded bg-[#E5E7EB]" />
              <div className="h-5 w-16 rounded bg-[#F5F6F8]" />
            </div>
            <div className="mt-5 h-4 w-24 rounded bg-[#F5F6F8]" />
            <div className="mt-3 h-4 w-20 rounded bg-[#F5F6F8]" />
          </div>
        ))}
      </div>
      <p className="mt-6 text-center text-xs font-medium text-[#737780]">{message}</p>
    </div>
  );
};

interface EmptyStateProps {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  title,
  description,
  actionLabel,
  onAction,
}) => {
  return (
    <div className="flex h-full w-full flex-col items-center justify-center bg-[#F5F6F8]/60 p-8 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-[#E5E7EB] bg-white text-[#737780]">
        <SearchX className="h-5 w-5" />
      </div>
      <h3 className="mt-4 text-base font-semibold text-[#202124]">{title}</h3>
      <p className="mt-1.5 max-w-sm text-sm text-[#737780]">{description}</p>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="mt-5 inline-flex min-h-[44px] items-center justify-center rounded-lg border border-[#D1D5DB] bg-white px-4 py-2 text-sm font-medium text-[#202124] transition-colors hover:bg-[#F5F6F8] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E85D35]"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
};

interface ErrorStateProps {
  title?: string;
  message: string;
  code?: string;
  onRetry: () => void;
  secondaryActionLabel?: string;
  onSecondaryAction?: () => void;
}

export const ErrorState: React.FC<ErrorStateProps> = ({
  title = 'Could not load floor data',
  message,
  code,
  onRetry,
  secondaryActionLabel,
  onSecondaryAction,
}) => {
  return (
    <div className="flex h-full w-full flex-col items-center justify-center bg-[#F5F6F8]/60 p-8 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-[#F5C3B3] bg-[#FFF4F0] text-[#E85D35]">
        <AlertCircle className="h-5 w-5" />
      </div>
      <h3 className="mt-4 text-base font-semibold text-[#202124]">{title}</h3>
      <p className="mt-1.5 max-w-md text-sm leading-relaxed text-[#737780]">{message}</p>
      {code && (
        <p className="mt-2 font-mono text-xs text-[#9AA0A6]">Error reference: {code}</p>
      )}
      <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#E85D35] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#D44E28] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E85D35]"
        >
          <RefreshCw className="h-4 w-4" />
          Retry Request
        </button>
        {secondaryActionLabel && onSecondaryAction && (
          <button
            type="button"
            onClick={onSecondaryAction}
            className="inline-flex min-h-[44px] items-center rounded-lg border border-[#D1D5DB] bg-white px-4 py-2 text-sm font-medium text-[#202124] transition-colors hover:bg-[#F5F6F8]"
          >
            {secondaryActionLabel}
          </button>
        )}
      </div>
    </div>
  );
};

export const ToastContainer: React.FC<{
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}> = ({toasts, onDismiss}) => {
  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed bottom-20 right-4 z-50 flex w-[340px] max-w-[calc(100vw-2rem)] flex-col gap-2 sm:bottom-4"
    >
      <AnimatePresence initial={false}>
        {toasts.map((toast) => {
          const icon =
            toast.tone === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-[#1E8E5A]" />
            ) : toast.tone === 'error' ? (
              <AlertCircle className="h-4 w-4 shrink-0 text-[#E85D35]" />
            ) : toast.tone === 'warning' ? (
              <AlertCircle className="h-4 w-4 shrink-0 text-[#C97A10]" />
            ) : (
              <Info className="h-4 w-4 shrink-0 text-[#737780]" />
            );

          return (
            <motion.div
              key={toast.id}
              layout
              initial={{opacity: 0, y: 12, scale: 0.96}}
              animate={{opacity: 1, y: 0, scale: 1}}
              exit={{opacity: 0, y: 8, scale: 0.96}}
              transition={{duration: 0.16, ease: [0.16, 1, 0.3, 1]}}
              className="pointer-events-auto flex items-start gap-3 rounded-xl border border-[#E5E7EB] bg-white px-3.5 py-3 shadow-lg"
            >
              <div className="mt-0.5">{icon}</div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-[#202124]">{toast.title}</p>
                {toast.description && (
                  <p className="mt-0.5 text-xs leading-relaxed text-[#737780]">{toast.description}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => onDismiss(toast.id)}
                aria-label="Dismiss notification"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[#737780] transition-colors hover:bg-[#F5F6F8] hover:text-[#202124]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
};
