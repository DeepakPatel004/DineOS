import React, {useState} from 'react';
import {Download, Share, WifiOff, X} from 'lucide-react';
import {useOnlineStatus} from '@/src/hooks/useOnlineStatus';
import {usePWAInstall} from '@/src/hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const {isInstallable, isInstalled, isIOS, install} = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    setShowGuide(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        title={isInstallable ? 'Install DineOS on this tablet' : 'How to install DineOS PWA'}
        className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#E5E7EB] bg-white px-2.5 text-xs font-medium text-[#202124] transition-colors hover:bg-[#F5F6F8] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E85D35]"
      >
        <Download className="h-3.5 w-3.5 text-[#E85D35]" />
        <span className="hidden lg:inline">Install App</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#202124]/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-guide-title"
        >
          <div className="w-full max-w-md rounded-xl border border-[#E5E7EB] bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 id="pwa-guide-title" className="text-base font-semibold text-[#202124]">
                  Install DineOS on this tablet
                </h3>
                <p className="mt-1 text-xs text-[#737780]">
                  Run DineOS full-screen from your tablet home screen without browser chrome.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Close install instructions"
                className="flex h-9 w-9 items-center justify-center rounded-lg text-[#737780] hover:bg-[#F5F6F8] hover:text-[#202124]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="mt-4 space-y-3 rounded-lg bg-[#F5F6F8] p-4 text-sm text-[#202124]">
                <li className="flex items-start gap-2.5">
                  <span className="font-mono text-xs font-semibold text-[#E85D35]">1.</span>
                  <span>
                    Tap the <strong className="inline-flex items-center gap-1 font-semibold"><Share className="h-3.5 w-3.5" /> Share</strong> button in Safari&apos;s toolbar.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="font-mono text-xs font-semibold text-[#E85D35]">2.</span>
                  <span>
                    Scroll down and choose <strong className="font-semibold">Add to Home Screen</strong>.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="font-mono text-xs font-semibold text-[#E85D35]">3.</span>
                  <span>
                    Tap <strong className="font-semibold">Add</strong> to launch DineOS in standalone landscape mode.
                  </span>
                </li>
              </ol>
            ) : (
              <ol className="mt-4 space-y-3 rounded-lg bg-[#F5F6F8] p-4 text-sm text-[#202124]">
                <li className="flex items-start gap-2.5">
                  <span className="font-mono text-xs font-semibold text-[#E85D35]">1.</span>
                  <span>
                    Open the browser address bar or menu (<strong className="font-semibold">⋮</strong>) in Chrome or Edge.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="font-mono text-xs font-semibold text-[#E85D35]">2.</span>
                  <span>
                    Select <strong className="font-semibold">Install DineOS</strong> or <strong className="font-semibold">Add to Home screen</strong>.
                  </span>
                </li>
              </ol>
            )}

            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="min-h-[44px] rounded-lg bg-[#202124] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#35373B]"
              >
                Got it
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-4 left-24 z-50 flex items-center gap-2 rounded-lg border border-[#F3D49B] bg-[#FFF9ED] px-3.5 py-2 text-xs font-medium text-[#8A5307] shadow-sm"
    >
      <WifiOff className="h-4 w-4 shrink-0 text-[#C97A10]" />
      <span>Offline — Displaying cached workspace assets. Reconnect to sync live orders.</span>
    </div>
  );
};
