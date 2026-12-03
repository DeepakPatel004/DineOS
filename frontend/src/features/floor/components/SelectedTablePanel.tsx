import React, {useEffect, useState} from 'react';
import {
  ArrowRight,
  ChefHat,
  Clock,
  Loader2,
  Minus,
  Plus,
  ReceiptText,
  Users,
  X,
} from 'lucide-react';
import {formatElapsedMinutes, formatINR, formatTimeIST} from '@/src/utils/format';
import type {DataSourceMode, FloorTable} from '../types/floor.types';
import {TableStatus} from './TableStatus';

interface SelectedTablePanelProps {
  table: FloorTable | null;
  floorName: string;
  nowMs: number;
  dataSourceMode: DataSourceMode;
  isStartingOrder: boolean;
  isRequestingBill: boolean;
  onClose: () => void;
  onStartOrder: (payload: {tableId: string; guestCount: number; notes?: string}) => void;
  onRequestBill: (payload: {tableId: string; orderId: string}) => void;
  onContinueOrder: (table: FloorTable, intent: 'view' | 'add' | 'bill') => void;
}

const KOT_STAGE_LABEL: Record<string, {label: string; color: string}> = {
  NONE: {label: 'Draft', color: '#737780'},
  NEW: {label: 'Sent to Kitchen', color: '#C97A10'},
  PREPARING: {label: 'Preparing', color: '#E85D35'},
  READY: {label: 'Ready', color: '#1E8E5A'},
};

export const SelectedTablePanel: React.FC<SelectedTablePanelProps> = ({
  table,
  floorName,
  nowMs,
  dataSourceMode,
  isStartingOrder,
  isRequestingBill,
  onClose,
  onStartOrder,
  onRequestBill,
  onContinueOrder,
}) => {
  const [guestCount, setGuestCount] = useState(2);
  const [seatingNote, setSeatingNote] = useState('');

  useEffect(() => {
    if (table) {
      setGuestCount(Math.min(2, table.capacity));
      setSeatingNote('');
    }
  }, [table?.id, table?.capacity]);

  if (!table) return null;

  const order = table.activeOrder;
  const isAvailable = table.derivedStatus === 'AVAILABLE';
  const isBillPending = table.derivedStatus === 'BILL_PENDING';
  const hasUnsubmittedDrafts = Boolean(
    order?.items.some(
      (i) =>
        i.kotStage === 'NONE' ||
        (i.submittedQuantity !== undefined && i.submittedQuantity < i.quantity),
    ),
  );

  const handleStartOrderSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onStartOrder({
      tableId: table.id,
      guestCount,
      notes: seatingNote.trim() || undefined,
    });
  };

  return (
    <aside
      aria-label={`Table ${table.tableNumber} details`}
      className="dine-animate-in fixed inset-y-0 right-0 z-40 flex h-full w-full max-w-[336px] shrink-0 flex-col border-l border-[#E5E7EB] bg-white shadow-2xl lg:static lg:z-auto lg:w-[316px] lg:max-w-none lg:shadow-none"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-2 border-b border-[#E5E7EB] px-4 py-3">
        <div>
          <div className="flex items-baseline gap-2">
            <h2 className="font-[family-name:var(--font-display)] text-lg font-bold tracking-[-0.02em] text-[#202124]">
              Table {table.tableNumber}
            </h2>
            <span className="text-xs text-[#737780]">
              {floorName} · {table.capacity}s
            </span>
          </div>
          <div className="mt-1">
            <TableStatus status={table.derivedStatus} compact />
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close table details"
          className="flex h-10 w-10 items-center justify-center rounded-lg text-[#737780] transition-colors hover:bg-[#F5F6F8] hover:text-[#202124] focus-visible:outline-2 focus-visible:outline-[#E85D35]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Body */}
      {isAvailable ? (
        <form onSubmit={handleStartOrderSubmit} className="flex min-h-0 flex-1 flex-col justify-between p-4">
          <div className="space-y-4">
            {/* Guest Count Stepper */}
            <div>
              <label className="block text-xs font-semibold text-[#202124]">
                Guests
              </label>
              <div className="mt-2 flex items-center justify-between rounded-xl border border-[#E5E7EB] bg-white p-2">
                <button
                  type="button"
                  onClick={() => setGuestCount((c) => Math.max(1, c - 1))}
                  disabled={guestCount <= 1 || isStartingOrder}
                  aria-label="Decrease guests"
                  className="flex h-12 w-12 items-center justify-center rounded-lg bg-[#F5F6F8] text-[#202124] transition-colors hover:bg-[#ECEEF2] disabled:opacity-40"
                >
                  <Minus className="h-4 w-4" />
                </button>
                <div className="text-center">
                  <div className="font-mono text-2xl font-bold text-[#202124] tabular-nums">
                    {guestCount}
                  </div>
                  <div className="text-[11px] text-[#737780]">max {table.capacity}</div>
                </div>
                <button
                  type="button"
                  onClick={() => setGuestCount((c) => Math.min(table.capacity, c + 1))}
                  disabled={guestCount >= table.capacity || isStartingOrder}
                  aria-label="Increase guests"
                  className="flex h-12 w-12 items-center justify-center rounded-lg bg-[#F5F6F8] text-[#202124] transition-colors hover:bg-[#ECEEF2] disabled:opacity-40"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Quick Presets */}
            <div className="flex flex-wrap gap-2">
              {Array.from({length: Math.min(table.capacity, 6)}, (_, idx) => idx + 1).map((num) => (
                <button
                  key={num}
                  type="button"
                  disabled={isStartingOrder}
                  onClick={() => setGuestCount(num)}
                  className={`min-h-[44px] min-w-[48px] rounded-lg border font-mono text-sm font-semibold transition-colors tabular-nums disabled:opacity-50 ${
                    guestCount === num
                      ? 'border-[#202124] bg-[#202124] text-white'
                      : 'border-[#E5E7EB] bg-white text-[#202124] hover:bg-[#F5F6F8]'
                  }`}
                >
                  {num}
                </button>
              ))}
            </div>

            {/* Optional Table Note */}
            <div>
              <label htmlFor="seating-note" className="block text-xs font-semibold text-[#202124]">
                Table Note <span className="font-normal text-[#737780]">(optional)</span>
              </label>
              <input
                id="seating-note"
                type="text"
                disabled={isStartingOrder}
                value={seatingNote}
                onChange={(e) => setSeatingNote(e.target.value)}
                placeholder="e.g., High chair needed, nut allergy"
                maxLength={120}
                className="mt-1.5 h-11 w-full rounded-lg border border-[#E5E7EB] bg-white px-3 text-sm text-[#202124] placeholder:text-[#9AA0A6] focus:border-[#E85D35] focus:outline-none disabled:opacity-60"
              />
            </div>
          </div>

          <div className="border-t border-[#E5E7EB] pt-4">
            <button
              type="submit"
              disabled={isStartingOrder}
              className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg bg-[#E85D35] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#D44E28] disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E85D35]"
            >
              {isStartingOrder ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Opening Table...
                </>
              ) : (
                <>
                  Start Order ({guestCount} {guestCount === 1 ? 'Guest' : 'Guests'})
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>
          </div>
        </form>
      ) : order ? (
        <div className="flex min-h-0 flex-1 flex-col">
          {/* Active Order Metadata Strip */}
          <div className="grid grid-cols-3 divide-x divide-[#E5E7EB] border-b border-[#E5E7EB] bg-[#F5F6F8]/70 px-2 py-3 text-center">
            <div className="px-2">
              <div className="flex items-center justify-center gap-1 text-[11px] text-[#737780]">
                <Users className="h-3 w-3" />
                <span>Guests</span>
              </div>
              <div className="mt-0.5 font-mono text-sm font-semibold text-[#202124] tabular-nums">
                {order.guestCount}/{table.capacity}
              </div>
            </div>
            <div className="px-2">
              <div className="flex items-center justify-center gap-1 text-[11px] text-[#737780]">
                <Clock className="h-3 w-3" />
                <span>Elapsed</span>
              </div>
              <div className="mt-0.5 font-mono text-sm font-semibold text-[#202124] tabular-nums">
                {formatElapsedMinutes(order.openedAt, nowMs)}
              </div>
            </div>
            <div className="px-2">
              <div className="flex items-center justify-center gap-1 text-[11px] text-[#737780]">
                <ChefHat className="h-3 w-3" />
                <span>KOTs</span>
              </div>
              <div className="mt-0.5 font-mono text-sm font-semibold text-[#202124] tabular-nums">
                {order.kotSummary.totalKots === 0
                  ? 'Draft'
                  : `${order.kotSummary.readyCount}/${order.kotSummary.totalKots} Rdy`}
              </div>
            </div>
          </div>

          {/* Order Number & Server Context */}
          <div className="border-b border-[#E5E7EB] px-5 py-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-mono font-semibold text-[#202124] tabular-nums">
                {order.orderNumber}
              </span>
              <span className="text-[#737780]">
                Opened {formatTimeIST(order.openedAt)} · {order.serverName}
              </span>
            </div>
            {order.notes && (
              <p className="mt-1.5 text-xs text-[#737780]">
                Note: <span className="text-[#202124]">{order.notes}</span>
              </p>
            )}
          </div>

          {/* Order Items Summary */}
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-3 dine-scroll">
            <div className="mb-2 flex items-center justify-between text-xs font-semibold text-[#737780]">
              <span>Order Summary</span>
              <span className="font-mono tabular-nums">
                {order.items.reduce((sum, i) => sum + i.quantity, 0)} items
              </span>
            </div>

            {order.items.length === 0 ? (
              <div className="rounded-lg border border-dashed border-[#D1D5DB] bg-[#F5F6F8]/60 px-4 py-6 text-center text-xs text-[#737780]">
                No items added yet.
              </div>
            ) : (
              <ul className="divide-y divide-[#ECEEF2]">
                {order.items.map((item) => {
                  const kotInfo = KOT_STAGE_LABEL[item.kotStage] ?? KOT_STAGE_LABEL.NONE;
                  return (
                    <li key={item.id} className="flex items-start justify-between gap-3 py-2.5">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline gap-2">
                          <span className="font-mono text-xs font-semibold text-[#E85D35] tabular-nums">
                            {item.quantity}×
                          </span>
                          <span className="truncate text-sm font-medium text-[#202124]">
                            {item.nameSnapshot}
                          </span>
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] text-[#737780]">
                          <span style={{color: kotInfo.color}} className="font-medium">
                            {kotInfo.label}
                          </span>
                          {item.notes && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="truncate">{item.notes}</span>
                            </>
                          )}
                        </div>
                      </div>
                      <span className="shrink-0 font-mono text-xs font-semibold text-[#202124] tabular-nums">
                        {formatINR(item.lineTotal)}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

            {/* Totals & Operational Actions */}
          <div className="border-t border-[#E5E7EB] bg-[#F5F6F8]/50 px-4 py-3.5">
            <div className="space-y-1 text-xs text-[#737780]">
              <div className="flex justify-between">
                <span>Subtotal</span>
                <span className="font-mono text-[#202124] tabular-nums">
                  {formatINR(order.subtotal, true)}
                </span>
              </div>
              {(order.discountAmount ?? 0) > 0 && (
                <div className="flex justify-between text-[#1E8E5A]">
                  <span>Discount</span>
                  <span className="font-mono tabular-nums">
                    -{formatINR(order.discountAmount ?? 0, true)}
                  </span>
                </div>
              )}
              <div className="flex justify-between">
                <span>GST</span>
                <span className="font-mono text-[#202124] tabular-nums">
                  {formatINR(order.taxAmount, true)}
                </span>
              </div>
              <div className="flex items-baseline justify-between border-t border-[#E5E7EB] pt-1.5 text-sm font-bold text-[#202124]">
                <span>Total</span>
                <span className="font-mono text-base tabular-nums">
                  {formatINR(order.totalAmount, true)}
                </span>
              </div>
              {(order.paidAmount ?? 0) > 0 && (
                <>
                  <div className="flex justify-between pt-0.5 text-[#1E8E5A]">
                    <span>Paid</span>
                    <span className="font-mono font-medium tabular-nums">
                      -{formatINR(order.paidAmount ?? 0, true)}
                    </span>
                  </div>
                  <div className="flex items-baseline justify-between text-xs font-bold text-[#E85D35]">
                    <span>Balance Due</span>
                    <span className="font-mono text-sm tabular-nums">
                      {formatINR(order.outstandingBalance ?? order.totalAmount, true)}
                    </span>
                  </div>
                </>
              )}
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onContinueOrder(table, 'view')}
                className="flex min-h-[48px] items-center justify-center rounded-xl bg-[#202124] px-3 text-xs font-semibold text-white transition-all hover:bg-[#35373B] active:scale-[0.98] whitespace-nowrap"
              >
                Open Order
              </button>
              <button
                type="button"
                onClick={() => onContinueOrder(table, 'add')}
                className="flex min-h-[48px] items-center justify-center gap-1.5 rounded-xl border border-[#D1D5DB] bg-white px-3 text-xs font-semibold text-[#202124] transition-all hover:bg-[#F5F6F8] active:scale-[0.98] whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Items
              </button>
            </div>

            {!isBillPending ? (
              <button
                type="button"
                disabled={isRequestingBill || order.items.length === 0 || hasUnsubmittedDrafts}
                onClick={() => onRequestBill({tableId: table.id, orderId: order.id})}
                title={hasUnsubmittedDrafts ? 'Send draft items to kitchen before requesting bill' : undefined}
                className="mt-2 flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl border border-[#ECC57B] bg-[#FFF9ED] px-4 text-xs font-semibold text-[#925708] transition-all hover:bg-[#FCECC8] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45"
              >
                {isRequestingBill ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Updating...
                  </>
                ) : hasUnsubmittedDrafts ? (
                  <>
                    <ReceiptText className="h-4 w-4" />
                    Send Draft Items First
                  </>
                ) : (
                  <>
                    <ReceiptText className="h-4 w-4" />
                    Request Bill
                  </>
                )}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onContinueOrder(table, 'bill')}
                className="mt-2 flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#E85D35] px-4 text-xs font-semibold text-white transition-all hover:bg-[#D44E28] active:scale-[0.98]"
              >
                <ReceiptText className="h-4 w-4" />
                Bill & Pay ({formatINR(order.outstandingBalance ?? order.totalAmount)})
              </button>
            )}
          </div>
        </div>
      ) : null}
    </aside>
  );
};
