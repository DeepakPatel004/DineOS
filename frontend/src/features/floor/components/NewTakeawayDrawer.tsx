import React, {useState} from 'react';
import {AnimatePresence, motion} from 'motion/react';
import {Loader2, ShoppingBag, X} from 'lucide-react';
import {formatTimeIST} from '@/src/utils/format';
import type {DataSourceMode, Outlet, TakeawayOrderResult} from '../types/floor.types';

interface NewTakeawayDrawerProps {
  isOpen: boolean;
  outlet: Outlet | null;
  dataSourceMode: DataSourceMode;
  isSubmitting: boolean;
  recentTakeaways: TakeawayOrderResult[];
  onClose: () => void;
  onCreateTakeaway: (payload: {customerLabel: string; phone?: string; notes?: string}) => Promise<boolean | void> | void;
}

export const NewTakeawayDrawer: React.FC<NewTakeawayDrawerProps> = ({
  isOpen,
  outlet,
  dataSourceMode,
  isSubmitting,
  recentTakeaways,
  onClose,
  onCreateTakeaway,
}) => {
  const [customerLabel, setCustomerLabel] = useState('');
  const [phone, setPhone] = useState('');
  const [notes, setNotes] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    const result = await onCreateTakeaway({
      customerLabel: customerLabel.trim() || 'Walk-in Guest',
      phone: phone.trim() || undefined,
      notes: notes.trim() || undefined,
    });
    if (result !== false) {
      setCustomerLabel('');
      setPhone('');
      setNotes('');
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="takeaway-backdrop"
          initial={{opacity: 0}}
          animate={{opacity: 1}}
          exit={{opacity: 0}}
          transition={{duration: 0.16}}
          className="fixed inset-0 z-40 flex justify-end bg-[#202124]/30"
          role="dialog"
          aria-modal="true"
          aria-labelledby="takeaway-drawer-title"
          onClick={onClose}
        >
          <motion.div
            key="takeaway-panel"
            initial={{x: 32, opacity: 0.9}}
            animate={{x: 0, opacity: 1}}
            exit={{x: 32, opacity: 0}}
            transition={{duration: 0.18, ease: [0.16, 1, 0.3, 1]}}
            onClick={(e) => e.stopPropagation()}
            className="flex h-full w-full max-w-[380px] flex-col border-l border-[#E5E7EB] bg-white shadow-xl"
          >
        <div className="flex items-start justify-between border-b border-[#E5E7EB] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#FFF4F0] text-[#E85D35]">
              <ShoppingBag className="h-4 w-4" />
            </span>
            <div>
              <h2 id="takeaway-drawer-title" className="text-base font-bold text-[#202124]">
                New Takeaway Order
              </h2>
              <p className="text-xs text-[#737780]">
                {outlet ? `${outlet.brandName} · ${outlet.city}` : 'Active Outlet'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close takeaway drawer"
            className="flex h-10 w-10 items-center justify-center rounded-lg text-[#737780] hover:bg-[#F5F6F8] hover:text-[#202124]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col justify-between p-5">
          <div className="space-y-4 overflow-y-auto dine-scroll">
            <div className="rounded-xl border border-[#E5E7EB] bg-[#F5F6F8] p-3.5 text-xs leading-relaxed text-[#737780]">
              Takeaway orders are created without assigning a dining table and do not affect floor occupancy counts.
            </div>

            <div>
              <label htmlFor="tw-customer" className="block text-xs font-semibold text-[#202124]">
                Guest Name or Counter Label
              </label>
              <input
                id="tw-customer"
                type="text"
                value={customerLabel}
                onChange={(e) => setCustomerLabel(e.target.value)}
                placeholder="e.g., Priya Verma or Counter #4"
                maxLength={80}
                autoFocus
                className="mt-1.5 h-11 w-full rounded-lg border border-[#E5E7EB] bg-white px-3 text-sm text-[#202124] placeholder:text-[#9AA0A6] focus:border-[#E85D35] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="tw-phone" className="block text-xs font-semibold text-[#202124]">
                Phone Number <span className="font-normal text-[#737780]">(optional)</span>
              </label>
              <input
                id="tw-phone"
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+91 98765 43210"
                maxLength={20}
                className="mt-1.5 h-11 w-full rounded-lg border border-[#E5E7EB] bg-white px-3 font-mono text-sm text-[#202124] placeholder:text-[#9AA0A6] focus:border-[#E85D35] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="tw-notes" className="block text-xs font-semibold text-[#202124]">
                Packaging or Kitchen Note <span className="font-normal text-[#737780]">(optional)</span>
              </label>
              <textarea
                id="tw-notes"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g., Extra cutlery, pack sauces separately"
                maxLength={140}
                className="mt-1.5 w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2.5 text-sm text-[#202124] placeholder:text-[#9AA0A6] focus:border-[#E85D35] focus:outline-none"
              />
            </div>

            {recentTakeaways.length > 0 && (
              <div className="border-t border-[#E5E7EB] pt-4">
                <div className="text-xs font-semibold text-[#737780]">
                  Active Takeaways This Shift ({recentTakeaways.length})
                </div>
                <ul className="mt-2 space-y-2">
                  {recentTakeaways.slice(0, 4).map((tw) => (
                    <li
                      key={tw.id}
                      className="flex items-center justify-between rounded-lg border border-[#E5E7EB] bg-[#F5F6F8]/70 px-3 py-2.5 text-xs"
                    >
                      <div>
                        <div className="font-mono font-semibold text-[#202124] tabular-nums">
                          {tw.orderNumber}
                        </div>
                        <div className="text-[#737780]">{tw.customerLabel}</div>
                      </div>
                      <span className="font-mono text-[11px] text-[#737780]">
                        {formatTimeIST(tw.createdAt)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          <div className="border-t border-[#E5E7EB] pt-4">
            <button
              type="submit"
              disabled={isSubmitting}
              className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg bg-[#E85D35] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#D44E28] disabled:opacity-60"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Creating Takeaway...
                </>
              ) : (
                <>
                  <ShoppingBag className="h-4 w-4" />
                  Create Takeaway Order
                </>
              )}
            </button>
          </div>
        </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
