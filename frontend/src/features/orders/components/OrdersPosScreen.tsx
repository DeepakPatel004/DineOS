import React, {useMemo, useState} from 'react';
import {
  AlertCircle,
  CheckCircle2,
  CreditCard,
  Minus,
  Percent,
  Plus,
  ReceiptText,
  Search,
  Send,
  ShoppingBag,
  Trash2,
  X,
} from 'lucide-react';
import {DishImage} from '@/src/components/ui/DishImage';
import {
  calculateOrderBill,
  doesDiscountScopeMatchOutlet,
  operationsStore,
} from '@/src/features/operations/services/operations.store';
import type {
  ManagedOrder,
  ManagedOrderLine,
  OrderDiscount,
  PaymentMethod,
  StaffUser,
} from '@/src/features/operations/types/operations.types';
import {formatElapsedMinutes, formatINR} from '@/src/utils/format';

interface OrdersPosScreenProps {
  outletId: string;
  outletName: string;
  currentUser: StaffUser;
  initialOrderId: string | null;
  revision: number;
  onMutated: () => void;
  onNotify: (toast: {title: string; description?: string; tone: 'success' | 'info' | 'warning' | 'error'}) => void;
  onReturnToFloor: () => void;
}

export const OrdersPosScreen: React.FC<OrdersPosScreenProps> = ({
  outletId,
  outletName,
  currentUser,
  initialOrderId,
  revision,
  onMutated,
  onNotify,
  onReturnToFloor,
}) => {
  const openOrders = useMemo(
    () =>
      operationsStore.orders.filter(
        (o) => o.outletId === outletId && o.state !== 'CLOSED' && o.state !== 'CANCELLED',
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [outletId, revision],
  );

  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(
    initialOrderId ?? openOrders[0]?.id ?? null,
  );
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('ALL');
  const [menuSearch, setMenuSearch] = useState('');
  const [noteEditingLineId, setNoteEditingLineId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [cancelTargetLine, setCancelTargetLine] = useState<ManagedOrderLine | null>(null);
  const [cancelQty, setCancelQty] = useState<number>(1);
  const [cancelReason, setCancelReason] = useState('');
  const [isBillingModalOpen, setIsBillingModalOpen] = useState(false);

  // Billing modal local form state
  const [discountType, setDiscountType] = useState<OrderDiscount['type']>('PERCENT');
  const [discountValue, setDiscountValue] = useState('');
  const [payMethod, setPayMethod] = useState<PaymentMethod>('UPI');
  const [payAmount, setPayAmount] = useState('');
  const [payReference, setPayReference] = useState('');

  // Keep selected order synced if initialOrderId changes or list updates
  const activeOrder: ManagedOrder | null = useMemo(() => {
    if (selectedOrderId) {
      const found = openOrders.find((o) => o.id === selectedOrderId);
      if (found) return found;
    }
    if (initialOrderId) {
      const fromInit = openOrders.find((o) => o.id === initialOrderId);
      if (fromInit) return fromInit;
    }
    return openOrders[0] ?? null;
  }, [openOrders, selectedOrderId, initialOrderId]);

  const categories = useMemo(
    () => [...operationsStore.categories].sort((a, b) => a.displayOrder - b.displayOrder),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [revision],
  );

  const menuItems = useMemo(() => {
    const q = menuSearch.trim().toLowerCase();
    return operationsStore.menuItems.filter((item) => {
      if (selectedCategoryId !== 'ALL' && item.categoryId !== selectedCategoryId) return false;
      if (q && !item.name.toLowerCase().includes(q) && !item.description.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedCategoryId, menuSearch, revision]);

  const billCalc = useMemo(
    () => (activeOrder ? calculateOrderBill(activeOrder) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activeOrder, revision],
  );

  const unsubmittedCount = activeOrder
    ? activeOrder.lines.reduce((sum, l) => sum + Math.max(0, l.quantity - l.submittedQuantity), 0)
    : 0;

  const orderKots = useMemo(
    () =>
      activeOrder
        ? operationsStore.kots.filter(
            (k) => k.orderId === activeOrder.id && k.status !== 'CANCELLED',
          )
        : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activeOrder, revision],
  );

  const hasUnreadyKots = orderKots.some((k) => k.status === 'NEW' || k.status === 'PREPARING');

  const handleAddItem = (itemId: string) => {
    if (!activeOrder) {
      onNotify({
        title: 'Select or open a table first',
        description: 'Open a table from the Floor screen or start a Takeaway order.',
        tone: 'warning',
      });
      return;
    }
    try {
      operationsStore.addItemToOrder({
        outletId,
        orderId: activeOrder.id,
        itemId,
        quantity: 1,
      });
      onMutated();
    } catch (err) {
      onNotify({
        title: 'Cannot add item',
        description: err instanceof Error ? err.message : 'Item unavailable in this outlet.',
        tone: 'error',
      });
    }
  };

  const handleStepDraft = (lineId: string, delta: number) => {
    if (!activeOrder) return;
    try {
      operationsStore.updateDraftLine({
        outletId,
        orderId: activeOrder.id,
        lineId,
        deltaQty: delta,
      });
      onMutated();
    } catch (err) {
      onNotify({
        title: 'Cannot edit submitted quantity',
        description: err instanceof Error ? err.message : 'Use Cancel with reason for submitted items.',
        tone: 'warning',
      });
    }
  };

  const handleSaveNote = (lineId: string) => {
    if (!activeOrder) return;
    try {
      operationsStore.updateDraftLine({
        outletId,
        orderId: activeOrder.id,
        lineId,
        notes: noteDraft,
      });
      setNoteEditingLineId(null);
      setNoteDraft('');
      onMutated();
    } catch (err) {
      onNotify({
        title: 'Could not update note',
        description: err instanceof Error ? err.message : 'Order locked.',
        tone: 'error',
      });
    }
  };

  const handleSendToKitchen = () => {
    if (!activeOrder) return;
    try {
      const {kot} = operationsStore.sendToKitchen({
        outletId,
        orderId: activeOrder.id,
      });
      onMutated();
      onNotify({
        title: `${kot.kotNumber} sent to Kitchen`,
        description: `${kot.lines.length} item${kot.lines.length === 1 ? '' : 's'} sent to ${outletName} kitchen.`,
        tone: 'success',
      });
    } catch (err) {
      onNotify({
        title: 'Could not send to kitchen',
        description: err instanceof Error ? err.message : 'Please try again.',
        tone: 'error',
      });
    }
  };

  const handleConfirmCancelLine = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrder || !cancelTargetLine) return;
    try {
      operationsStore.cancelSubmittedLine({
        outletId,
        orderId: activeOrder.id,
        lineId: cancelTargetLine.id,
        cancelQty,
        reason: cancelReason,
        actorName: currentUser.name,
      });
      setCancelTargetLine(null);
      setCancelReason('');
      onMutated();
      onNotify({
        title: `Cancelled ${cancelQty}× ${cancelTargetLine.nameSnapshot}`,
        description: 'Removed from the bill and stock updated automatically.',
        tone: 'warning',
      });
    } catch (err) {
      onNotify({
        title: 'Cancellation failed',
        description: err instanceof Error ? err.message : 'Unable to cancel item.',
        tone: 'error',
      });
    }
  };

  const handleOpenBilling = () => {
    if (!activeOrder || !billCalc) return;
    try {
      if (activeOrder.state !== 'READY_FOR_BILLING' && unsubmittedCount === 0 && billCalc.lines.length > 0) {
        operationsStore.requestBill({outletId, orderId: activeOrder.id});
        onMutated();
      }
      setPayAmount(billCalc.outstandingBalance > 0 ? billCalc.outstandingBalance.toFixed(2) : '');
      setIsBillingModalOpen(true);
    } catch (err) {
      onNotify({
        title: 'Cannot preview bill yet',
        description: err instanceof Error ? err.message : 'Send draft items first.',
        tone: 'warning',
      });
    }
  };

  const handleApplyDiscount = () => {
    if (!activeOrder) return;
    const numeric = Number(discountValue);
    if (Number.isNaN(numeric) || numeric < 0) return;
    try {
      operationsStore.applyOrderDiscount({
        outletId,
        orderId: activeOrder.id,
        discount:
          numeric === 0
            ? {type: 'NONE', value: 0}
            : {type: discountType, value: numeric},
      });
      onMutated();
      onNotify({
        title: numeric === 0 ? 'Discount removed' : 'Order discount applied',
        description: 'Updated bill totals.',
        tone: 'info',
      });
    } catch (err) {
      onNotify({
        title: 'Discount blocked',
        description: err instanceof Error ? err.message : 'Bill is frozen.',
        tone: 'error',
      });
    }
  };

  const handleRecordPayment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrder) return;
    const amount = Number(payAmount);
    if (Number.isNaN(amount) || amount <= 0) {
      onNotify({title: 'Enter a valid payment amount', tone: 'warning'});
      return;
    }
    try {
      operationsStore.recordPayment({
        outletId,
        orderId: activeOrder.id,
        method: payMethod,
        amount,
        reference: payReference,
        actorName: currentUser.name,
      });
      setPayReference('');
      onMutated();
      const updatedCalc = calculateOrderBill(activeOrder);
      setPayAmount(
        updatedCalc.outstandingBalance > 0 ? updatedCalc.outstandingBalance.toFixed(2) : '',
      );
      onNotify({
        title: `${formatINR(amount, true)} recorded via ${payMethod}`,
        description:
          updatedCalc.outstandingBalance === 0
            ? 'Bill fully settled — ready to close order and release table.'
            : `Remaining balance: ${formatINR(updatedCalc.outstandingBalance, true)}`,
        tone: 'success',
      });
    } catch (err) {
      onNotify({
        title: 'Payment rejected',
        description: err instanceof Error ? err.message : 'Invalid payment entry.',
        tone: 'error',
      });
    }
  };

  const handleCloseOrder = () => {
    if (!activeOrder) return;
    try {
      const closed = operationsStore.closeOrder({
        outletId,
        orderId: activeOrder.id,
      });
      setIsBillingModalOpen(false);
      setSelectedOrderId(null);
      onMutated();
      onNotify({
        title: `${closed.orderNumber} closed`,
        description: closed.tableNumber
          ? `Table ${closed.tableNumber} released to Available and revenue posted.`
          : 'Takeaway order settled and revenue posted.',
        tone: 'success',
      });
    } catch (err) {
      onNotify({
        title: 'Cannot close order yet',
        description: err instanceof Error ? err.message : 'Closure prerequisites not met.',
        tone: 'error',
      });
    }
  };

  const handleQuickTakeaway = () => {
    const created = operationsStore.createTakeawayOrder({
      outletId,
      customerLabel: 'Counter Walk-in',
      serverName: currentUser.name,
    });
    setSelectedOrderId(created.id);
    onMutated();
    onNotify({
      title: `${created.orderNumber} started`,
      description: 'Add items and send directly to kitchen (no table occupied).',
      tone: 'success',
    });
  };

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-white md:flex-row">
      {/* PANE 1: Active Orders (Horizontal strip on portrait, compact ticket rail on landscape tablet) */}
      <section className="flex w-full shrink-0 flex-col border-b border-[#E5E7EB] bg-[#F5F6F8]/60 md:h-full md:w-[176px] md:border-b-0 md:border-r lg:w-[196px] xl:w-[216px]">
        <div className="flex items-center justify-between gap-2 border-b border-[#E5E7EB] bg-white px-3 py-2">
          <div className="flex items-baseline gap-1.5">
            <h1 className="font-[family-name:var(--font-display)] text-sm font-bold text-[#202124]">
              Orders
            </h1>
            <span className="font-mono text-xs font-semibold text-[#737780] tabular-nums">
              {openOrders.length}
            </span>
          </div>
          <button
            type="button"
            onClick={handleQuickTakeaway}
            title="New takeaway order"
            className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-[#E85D35] px-3 text-xs font-semibold text-white transition-all hover:bg-[#D44E28] active:scale-[0.97] md:w-10 md:justify-center md:px-0"
          >
            <ShoppingBag className="h-4 w-4" />
            <span className="md:hidden">Takeaway</span>
          </button>
        </div>

        <div className="flex flex-row gap-2 overflow-x-auto p-2 md:min-h-0 md:flex-1 md:flex-col md:space-y-1.5 md:gap-0 md:overflow-x-hidden md:overflow-y-auto dine-scroll">
          {openOrders.length === 0 ? (
            <div className="w-full rounded-xl border border-dashed border-[#D1D5DB] bg-white p-3 text-center">
              <p className="text-xs font-medium text-[#202124]">No open orders</p>
              <button
                type="button"
                onClick={onReturnToFloor}
                className="mt-2.5 min-h-[40px] rounded-lg border border-[#D1D5DB] bg-white px-3 text-xs font-semibold text-[#202124] hover:bg-[#F5F6F8] md:w-full"
              >
                Open Floor
              </button>
            </div>
          ) : (
            openOrders.map((ord) => {
              const isSelected = activeOrder?.id === ord.id;
              const summaryCalc = calculateOrderBill(ord);
              return (
                <button
                  key={ord.id}
                  type="button"
                  onClick={() => setSelectedOrderId(ord.id)}
                  className={`min-w-[152px] shrink-0 rounded-xl border p-2.5 text-left transition-all active:scale-[0.98] md:min-w-0 md:w-full ${
                    isSelected
                      ? 'border-[#E85D35] bg-white shadow-xs ring-1 ring-[#E85D35]/30'
                      : 'border-[#E5E7EB] bg-white/85 hover:bg-white'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="truncate font-[family-name:var(--font-display)] text-sm font-bold text-[#202124]">
                      {ord.tableNumber ? `Table ${ord.tableNumber}` : 'Takeaway'}
                    </span>
                    <span
                      className={`shrink-0 text-[11px] font-semibold ${
                        ord.state === 'READY_FOR_BILLING'
                          ? 'text-[#C97A10]'
                          : ord.state === 'DRAFT'
                            ? 'text-[#737780]'
                            : 'text-[#E85D35]'
                      }`}
                    >
                      {ord.state === 'READY_FOR_BILLING'
                        ? 'Bill'
                        : ord.state === 'DRAFT'
                          ? 'Draft'
                          : 'Active'}
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-center justify-between text-xs">
                    <span className="font-mono text-[11px] text-[#737780] tabular-nums">
                      {formatElapsedMinutes(ord.openedAt)}
                    </span>
                    <span className="font-mono font-bold text-[#202124] tabular-nums">
                      {formatINR(summaryCalc.payableTotal)}
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </section>

      {/* PANE 2 & 3 CONTAINER: Menu Browser + Order Cart */}
      <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">

      {/* PANE 2: Fast Category & Menu Browser (Domino's-style touch tiles) */}
      <section className="flex min-w-0 flex-1 flex-col bg-white">
        <div className="border-b border-[#E5E7EB] px-3 py-2.5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9AA0A6]" />
            <input
              type="text"
              value={menuSearch}
              onChange={(e) => setMenuSearch(e.target.value)}
              placeholder="Search dishes..."
              className="h-11 w-full rounded-lg border border-[#E5E7EB] bg-[#F5F6F8] pl-9 pr-3 text-sm text-[#202124] placeholder:text-[#9AA0A6] focus:border-[#E85D35] focus:bg-white focus:outline-none"
            />
          </div>

          {/* Touch-Sized Category Strip */}
          <div className="mt-2 flex items-center gap-1.5 overflow-x-auto pb-0.5 dine-scroll">
            <button
              type="button"
              onClick={() => setSelectedCategoryId('ALL')}
              className={`min-h-[42px] shrink-0 rounded-lg px-3.5 text-xs font-semibold transition-all active:scale-[0.97] whitespace-nowrap ${
                selectedCategoryId === 'ALL'
                  ? 'bg-[#202124] text-white'
                  : 'bg-[#F5F6F8] text-[#737780] hover:text-[#202124]'
              }`}
            >
              All
            </button>
            {categories.map((cat) => {
              const catDiscountApplies =
                cat.discountPercent > 0 &&
                cat.isActive &&
                doesDiscountScopeMatchOutlet(cat.discountScope, outletId);
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSelectedCategoryId(cat.id)}
                  className={`inline-flex min-h-[42px] shrink-0 items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold transition-all active:scale-[0.97] whitespace-nowrap ${
                    selectedCategoryId === cat.id
                      ? 'bg-[#202124] text-white'
                      : 'bg-[#F5F6F8] text-[#737780] hover:text-[#202124]'
                  } ${!cat.isActive ? 'opacity-50 line-through' : ''}`}
                >
                  <span>{cat.name}</span>
                  {catDiscountApplies && (
                    <span
                      className={`font-mono text-[10px] font-semibold ${
                        selectedCategoryId === cat.id ? 'text-[#F5C3B3]' : 'text-[#E85D35]'
                      }`}
                    >
                      -{cat.discountPercent}%
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Fast-Tap Landscape Dish Grid */}
        <div className="min-h-0 flex-1 overflow-y-auto bg-[#F5F6F8]/50 p-2.5 lg:p-3 dine-scroll">
          <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-3 xl:grid-cols-4">
            {menuItems.map((item) => {
              const check = operationsStore.isMenuItemOrderableInOutlet(item.id, outletId);
              const pricing = operationsStore.getEffectiveItemPricing(item.id, outletId);

              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={!check.ok || !activeOrder || activeOrder.billFrozen}
                  onClick={() => handleAddItem(item.id)}
                  className={`group flex flex-col overflow-hidden rounded-xl border text-left transition-all ${
                    check.ok
                      ? 'border-[#E5E7EB] bg-white hover:border-[#E85D35] active:scale-[0.97] active:bg-[#FFF4F0]'
                      : 'cursor-not-allowed border-[#E5E7EB] bg-[#F5F6F8] opacity-60'
                  }`}
                >
                  <div className="relative h-20 w-full shrink-0 border-b border-[#ECEEF2] bg-[#F5F6F8]">
                    <DishImage
                      src={item.imageUrl}
                      alt={item.name}
                      disabled={!check.ok}
                      className="h-full w-full"
                    />
                    {!check.ok && (
                      <span className="absolute right-1.5 top-1.5 rounded bg-[#202124]/85 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                        Out
                      </span>
                    )}
                    {check.ok && pricing.discountPercent > 0 && (
                      <span className="absolute left-1.5 top-1.5 rounded bg-[#E85D35] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-white">
                        -{pricing.discountPercent}%
                      </span>
                    )}
                  </div>

                  <div className="flex flex-1 flex-col justify-between p-2.5">
                    <div className="flex items-start justify-between gap-1.5">
                      <span className="line-clamp-2 font-[family-name:var(--font-display)] text-[13px] font-semibold leading-snug text-[#202124]">
                        {item.name}
                      </span>
                      <span
                        className={`mt-1 h-2.5 w-2.5 shrink-0 rounded-xs border ${
                          item.isVeg
                            ? 'border-[#1E8E5A] bg-[#1E8E5A]/20'
                            : 'border-[#E85D35] bg-[#E85D35]/20'
                        }`}
                        title={item.isVeg ? 'Veg' : 'Non-Veg'}
                      />
                    </div>

                    <div className="mt-2 flex items-center justify-between pt-1">
                      <div className="flex items-baseline gap-1.5">
                        <span
                          className={`font-mono text-sm font-bold tabular-nums ${
                            pricing.discountPercent > 0 ? 'text-[#1E8E5A]' : 'text-[#202124]'
                          }`}
                        >
                          {formatINR(pricing.effectivePrice)}
                        </span>
                        {pricing.discountPercent > 0 && (
                          <span className="font-mono text-[11px] text-[#9AA0A6] line-through tabular-nums">
                            {formatINR(pricing.basePrice)}
                          </span>
                        )}
                      </div>

                      {check.ok && (
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#FFF4F0] text-[#E85D35] transition-colors group-hover:bg-[#E85D35] group-hover:text-white">
                          <Plus className="h-4 w-4" />
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* PANE 3: Order Cart, KOT Submission & Billing */}
      <aside className="flex h-full w-[268px] shrink-0 flex-col border-l border-[#E5E7EB] bg-white md:w-[280px] lg:w-[298px] xl:w-[324px]">
        {!activeOrder || !billCalc ? (
          <div className="flex h-full flex-col items-center justify-center p-6 text-center">
            <p className="text-sm font-semibold text-[#202124]">No order selected</p>
            <p className="mt-1 text-xs text-[#737780]">
              Select an active order on the left or open a table on the Floor Map.
            </p>
          </div>
        ) : (
          <>
            {/* Cart Header */}
            <div className="border-b border-[#E5E7EB] px-3.5 py-2.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="truncate font-[family-name:var(--font-display)] text-base font-bold text-[#202124]">
                  {activeOrder.tableNumber ? `Table ${activeOrder.tableNumber}` : activeOrder.customerLabel}
                </h2>
                <span className="shrink-0 font-mono text-[11px] font-semibold text-[#737780] tabular-nums">
                  {orderKots.length} KOT{orderKots.length === 1 ? '' : 's'}
                </span>
              </div>
              <div className="mt-0.5 text-xs text-[#737780]">
                {activeOrder.orderType === 'DINE_IN'
                  ? `${activeOrder.guestCount} guests`
                  : 'Takeaway'}
              </div>
              {activeOrder.billFrozen && (
                <div className="mt-1.5 rounded-lg border border-[#ECC57B] bg-[#FFF9ED] px-2.5 py-1 text-[11px] font-medium text-[#925708]">
                  Payment started — locked
                </div>
              )}
            </div>

            {/* Order Lines */}
            <div className="min-h-0 flex-1 overflow-y-auto px-3.5 py-2 dine-scroll">
              {activeOrder.lines.length === 0 ? (
                <div className="py-10 text-center text-xs text-[#737780]">
                  Tap a dish to add
                </div>
              ) : (
                <ul className="divide-y divide-[#ECEEF2]">
                  {activeOrder.lines.map((line) => {
                    const activeQty = line.quantity - line.cancelledQuantity;
                    const draftDelta = line.quantity - line.submittedQuantity;
                    const canCancelSubmitted =
                      !activeOrder.billFrozen &&
                      line.submittedQuantity - line.cancelledQuantity > 0 &&
                      line.kotStage !== 'READY';

                    return (
                      <li key={line.id} className="py-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div
                              className={`text-sm font-medium ${
                                activeQty === 0 ? 'text-[#9AA0A6] line-through' : 'text-[#202124]'
                              }`}
                            >
                              {line.nameSnapshot}
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[11px] text-[#737780]">
                              {line.categoryDiscountSnapshot > 0 ? (
                                <>
                                  <span className="font-mono font-semibold text-[#1E8E5A] tabular-nums">
                                    {formatINR(
                                      Math.round(
                                        line.unitPriceSnapshot *
                                          (1 - line.categoryDiscountSnapshot / 100) *
                                          100,
                                      ) / 100,
                                    )}
                                  </span>
                                  <span className="font-mono text-[10px] text-[#9AA0A6] line-through tabular-nums">
                                    {formatINR(line.unitPriceSnapshot)}
                                  </span>
                                  <span className="font-mono text-[10px] font-semibold text-[#1E8E5A]">
                                    -{line.categoryDiscountSnapshot}%
                                  </span>
                                </>
                              ) : (
                                <span className="font-mono tabular-nums">
                                  {formatINR(line.unitPriceSnapshot)}
                                </span>
                              )}
                              <span>·</span>
                              <span
                                className={
                                  line.kotStage === 'READY'
                                    ? 'font-medium text-[#1E8E5A]'
                                    : line.kotStage === 'PREPARING'
                                      ? 'font-medium text-[#E85D35]'
                                      : line.kotStage === 'NEW'
                                        ? 'font-medium text-[#C97A10]'
                                        : 'text-[#737780]'
                                }
                              >
                                {draftDelta > 0
                                  ? `${draftDelta} draft`
                                  : activeQty === 0
                                    ? 'Cancelled'
                                    : line.kotStage}
                              </span>
                            </div>
                            {line.notes && (
                              <div className="mt-0.5 text-[11px] text-[#737780]">
                                Note: {line.notes}
                              </div>
                            )}
                            {line.cancelReason && (
                              <div className="mt-0.5 text-[11px] text-[#E85D35]">
                                Cancelled: {line.cancelReason}
                              </div>
                            )}
                          </div>

                          {/* Quantity Stepper (40px touch buttons) */}
                          <div className="flex items-center gap-1">
                            {!activeOrder.billFrozen && activeQty > 0 && (
                              <>
                                <button
                                  type="button"
                                  disabled={line.quantity <= line.submittedQuantity}
                                  onClick={() => handleStepDraft(line.id, -1)}
                                  aria-label="Decrease draft quantity"
                                  className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#E5E7EB] bg-[#F5F6F8] text-[#202124] active:scale-[0.95] disabled:opacity-35"
                                >
                                  <Minus className="h-4 w-4" />
                                </button>
                                <span className="min-w-[24px] text-center font-mono text-xs font-bold text-[#202124] tabular-nums">
                                  {activeQty}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleStepDraft(line.id, 1)}
                                  aria-label="Increase quantity"
                                  className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#E5E7EB] bg-[#F5F6F8] text-[#202124] active:scale-[0.95]"
                                >
                                  <Plus className="h-4 w-4" />
                                </button>
                              </>
                            )}
                          </div>
                        </div>

                        {/* Line Action Controls */}
                        {!activeOrder.billFrozen && activeQty > 0 && (
                          <div className="mt-1.5 flex items-center gap-2 text-[11px]">
                            <button
                              type="button"
                              onClick={() => {
                                setNoteEditingLineId(line.id);
                                setNoteDraft(line.notes ?? '');
                              }}
                              className="h-8 rounded-md bg-[#F5F6F8] px-2.5 font-medium text-[#737780] hover:text-[#202124]"
                            >
                              {line.notes ? 'Edit note' : 'Note'}
                            </button>
                            {canCancelSubmitted && (
                              <button
                                type="button"
                                onClick={() => {
                                  const maxCancel = Math.max(
                                    1,
                                    line.submittedQuantity - line.cancelledQuantity,
                                  );
                                  setCancelTargetLine(line);
                                  setCancelQty(maxCancel);
                                  setCancelReason('');
                                }}
                                className="inline-flex h-8 items-center gap-1 rounded-md bg-[#FFF4F0] px-2.5 font-medium text-[#E85D35]"
                              >
                                <Trash2 className="h-3 w-3" />
                                Cancel
                              </button>
                            )}
                          </div>
                        )}

                        {noteEditingLineId === line.id && (
                          <div className="mt-2 flex gap-1.5">
                            <input
                              type="text"
                              value={noteDraft}
                              onChange={(e) => setNoteDraft(e.target.value)}
                              placeholder="Kitchen instruction..."
                              className="h-8 flex-1 rounded-md border border-[#D1D5DB] px-2 text-xs focus:border-[#E85D35] focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => handleSaveNote(line.id)}
                              className="h-8 rounded-md bg-[#202124] px-2.5 text-xs font-medium text-white"
                            >
                              Save
                            </button>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            {/* Totals & Sticky POS Actions */}
            <div className="border-t border-[#E5E7EB] bg-[#F5F6F8]/60 p-3.5">
              <div className="space-y-1 text-xs text-[#737780]">
                <div className="flex justify-between">
                  <span>Subtotal</span>
                  <span className="font-mono text-[#202124] tabular-nums">
                    {formatINR(billCalc.subtotal, true)}
                  </span>
                </div>
                {billCalc.discountTotal > 0 && (
                  <div className="flex justify-between text-[#1E8E5A]">
                    <span>Discount</span>
                    <span className="font-mono tabular-nums">
                      -{formatINR(billCalc.discountTotal, true)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span>GST</span>
                  <span className="font-mono text-[#202124] tabular-nums">
                    {formatINR(billCalc.taxTotal, true)}
                  </span>
                </div>
                <div className="flex items-baseline justify-between border-t border-[#E5E7EB] pt-1.5 text-sm font-bold text-[#202124]">
                  <span>Total</span>
                  <span className="font-mono text-base tabular-nums">
                    {formatINR(billCalc.payableTotal, true)}
                  </span>
                </div>
              </div>

              <div className="mt-2.5 space-y-2">
                <button
                  type="button"
                  disabled={unsubmittedCount === 0 || activeOrder.billFrozen}
                  onClick={handleSendToKitchen}
                  className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#E85D35] px-4 text-sm font-semibold text-white transition-all hover:bg-[#D44E28] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <Send className="h-4 w-4" />
                  {unsubmittedCount > 0 ? `Send to Kitchen (${unsubmittedCount})` : 'Sent to Kitchen'}
                </button>

                <button
                  type="button"
                  disabled={unsubmittedCount > 0 || billCalc.lines.length === 0}
                  onClick={handleOpenBilling}
                  className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-[#202124] px-4 text-xs font-semibold text-white transition-all hover:bg-[#35373B] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <ReceiptText className="h-4 w-4" />
                  Bill & Pay
                  {billCalc.paidTotal > 0 && ` (${formatINR(billCalc.outstandingBalance)})`}
                </button>
              </div>
            </div>
          </>
        )}
      </aside>
      </div>

      {/* Cancel Submitted Item Modal (supports partial-quantity cancellation) */}
      {cancelTargetLine && (() => {
        const maxCancelable = Math.max(
          1,
          cancelTargetLine.submittedQuantity - cancelTargetLine.cancelledQuantity,
        );
        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#202124]/45 p-4"
            role="dialog"
            aria-modal="true"
          >
            <form
              onSubmit={handleConfirmCancelLine}
              className="w-full max-w-md rounded-xl border border-[#E5E7EB] bg-white p-5 shadow-xl"
            >
              <h3 className="text-base font-bold text-[#202124]">
                Cancel {cancelTargetLine.nameSnapshot}
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-[#737780]">
                Choose how many sent items to cancel. If the kitchen has started cooking, ingredients return to stock automatically.
              </p>

              {/* Partial Quantity Stepper */}
              <div className="mt-4 flex items-center justify-between rounded-lg border border-[#E5E7EB] bg-[#F5F6F8] px-3 py-2.5">
                <div>
                  <div className="text-xs font-semibold text-[#202124]">Quantity to Cancel</div>
                  <div className="text-[11px] text-[#737780]">
                    {cancelQty} of {maxCancelable} active submitted unit{maxCancelable === 1 ? '' : 's'}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={cancelQty <= 1}
                    onClick={() => setCancelQty((q) => Math.max(1, q - 1))}
                    aria-label="Decrease cancel quantity"
                    className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#D1D5DB] bg-white text-[#202124] disabled:opacity-40"
                  >
                    <Minus className="h-4 w-4" />
                  </button>
                  <span className="min-w-[28px] text-center font-mono text-sm font-bold text-[#202124] tabular-nums">
                    {cancelQty}
                  </span>
                  <button
                    type="button"
                    disabled={cancelQty >= maxCancelable}
                    onClick={() => setCancelQty((q) => Math.min(maxCancelable, q + 1))}
                    aria-label="Increase cancel quantity"
                    className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#D1D5DB] bg-white text-[#202124] disabled:opacity-40"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <label htmlFor="cancel-reason" className="mt-4 block text-xs font-semibold text-[#202124]">
                Reason for cancellation
              </label>
              <input
                id="cancel-reason"
                type="text"
                required
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="e.g., Guest changed mind, wrong spice level"
                className="mt-1.5 h-11 w-full rounded-lg border border-[#D1D5DB] px-3 text-sm focus:border-[#E85D35] focus:outline-none"
              />
              <div className="mt-5 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCancelTargetLine(null)}
                  className="min-h-[42px] rounded-lg border border-[#D1D5DB] px-4 text-xs font-medium text-[#202124]"
                >
                  Keep Item
                </button>
                <button
                  type="submit"
                  className="min-h-[42px] rounded-lg bg-[#E85D35] px-4 text-xs font-semibold text-white hover:bg-[#D44E28]"
                >
                  Confirm Cancel ({cancelQty}×)
                </button>
              </div>
            </form>
          </div>
        );
      })()}

      {/* Bill Preview, Discount & Split Payment Modal */}
      {isBillingModalOpen && activeOrder && billCalc && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#202124]/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-[#E5E7EB] bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#E5E7EB] px-6 py-4">
              <div>
                <h2 className="font-[family-name:var(--font-display)] text-lg font-bold text-[#202124]">
                  Bill & Split Payment · {activeOrder.tableNumber ? `Table ${activeOrder.tableNumber}` : 'Takeaway'}
                </h2>
                <p className="font-mono text-xs text-[#737780] tabular-nums">
                  {activeOrder.billNumber ?? activeOrder.orderNumber} · {outletName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsBillingModalOpen(false)}
                className="flex h-10 w-10 items-center justify-center rounded-lg text-[#737780] hover:bg-[#F5F6F8]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid min-h-0 flex-1 grid-cols-1 divide-y divide-[#E5E7EB] overflow-y-auto md:grid-cols-2 md:divide-x md:divide-y-0 dine-scroll">
              {/* Left: Itemized Bill & Order Discount */}
              <div className="flex flex-col justify-between p-5">
                <div>
                  <div className="text-xs font-semibold text-[#737780]">Itemized Tax Invoice Preview</div>
                  <table className="mt-2.5 w-full text-xs">
                    <thead className="border-b border-[#E5E7EB] text-[#737780]">
                      <tr>
                        <th className="py-1.5 text-left font-medium">Item</th>
                        <th className="py-1.5 text-right font-medium">Net</th>
                        <th className="py-1.5 text-right font-medium">GST</th>
                        <th className="py-1.5 text-right font-medium">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#ECEEF2]">
                      {billCalc.lines.map((line) => (
                        <tr key={line.orderLineId}>
                          <td className="py-2 pr-2 text-[#202124]">
                            <span className="font-mono font-semibold">{line.chargeableQty}×</span> {line.name}
                          </td>
                          <td className="py-2 text-right font-mono tabular-nums text-[#737780]">
                            {formatINR(line.netBase, true)}
                          </td>
                          <td className="py-2 text-right font-mono tabular-nums text-[#737780]">
                            {formatINR(line.taxAmount, true)}
                          </td>
                          <td className="py-2 text-right font-mono font-semibold tabular-nums text-[#202124]">
                            {formatINR(line.lineTotal, true)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>

                  {/* Order-level Discount (frozen once first payment recorded) */}
                  <div className="mt-4 rounded-xl border border-[#E5E7EB] bg-[#F5F6F8] p-3">
                    <div className="flex items-center justify-between text-xs font-semibold text-[#202124]">
                      <span className="inline-flex items-center gap-1.5">
                        <Percent className="h-3.5 w-3.5 text-[#E85D35]" />
                        Order Discount
                      </span>
                      {activeOrder.billFrozen && (
                        <span className="text-[11px] font-medium text-[#C97A10]">Frozen</span>
                      )}
                    </div>
                    <div className="mt-2 flex gap-1.5">
                      <select
                        disabled={activeOrder.billFrozen}
                        value={discountType}
                        onChange={(e) => setDiscountType(e.target.value as OrderDiscount['type'])}
                        className="h-9 rounded-lg border border-[#D1D5DB] bg-white px-2 text-xs"
                      >
                        <option value="PERCENT">% Off</option>
                        <option value="FIXED">₹ Fixed</option>
                      </select>
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        disabled={activeOrder.billFrozen}
                        value={discountValue}
                        onChange={(e) => setDiscountValue(e.target.value)}
                        placeholder={discountType === 'PERCENT' ? 'e.g. 10' : 'e.g. 100'}
                        className="h-9 min-w-0 flex-1 rounded-lg border border-[#D1D5DB] bg-white px-2.5 font-mono text-xs"
                      />
                      <button
                        type="button"
                        disabled={activeOrder.billFrozen}
                        onClick={handleApplyDiscount}
                        className="h-9 rounded-lg bg-[#202124] px-3 text-xs font-medium text-white disabled:opacity-40"
                      >
                        Apply
                      </button>
                    </div>
                  </div>
                </div>

                <div className="mt-4 space-y-1 border-t border-[#E5E7EB] pt-3 text-xs">
                  <div className="flex justify-between text-[#737780]">
                    <span>Subtotal</span>
                    <span className="font-mono tabular-nums">{formatINR(billCalc.subtotal, true)}</span>
                  </div>
                  <div className="flex justify-between text-[#1E8E5A]">
                    <span>Order Discount</span>
                    <span className="font-mono tabular-nums">-{formatINR(billCalc.discountTotal, true)}</span>
                  </div>
                  <div className="flex justify-between text-[#737780]">
                    <span>Tax</span>
                    <span className="font-mono tabular-nums">{formatINR(billCalc.taxTotal, true)}</span>
                  </div>
                  <div className="flex justify-between border-t border-[#E5E7EB] pt-2 text-base font-bold text-[#202124]">
                    <span>Payable Total</span>
                    <span className="font-mono tabular-nums">{formatINR(billCalc.payableTotal, true)}</span>
                  </div>
                </div>
              </div>

              {/* Right: Partial & Split Payment Recording + Close Table */}
              <div className="flex flex-col justify-between p-5">
                <div>
                  <div className="grid grid-cols-2 gap-2.5 rounded-xl border border-[#E5E7EB] bg-[#F5F6F8] p-3">
                    <div>
                      <div className="text-[11px] text-[#737780]">Collected</div>
                      <div className="font-mono text-base font-bold text-[#1E8E5A] tabular-nums">
                        {formatINR(billCalc.paidTotal, true)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-[#737780]">Outstanding Balance</div>
                      <div className="font-mono text-base font-bold text-[#E85D35] tabular-nums">
                        {formatINR(billCalc.outstandingBalance, true)}
                      </div>
                    </div>
                  </div>

                  {billCalc.outstandingBalance > 0 && (
                    <form onSubmit={handleRecordPayment} className="mt-4 space-y-3">
                      <div>
                        <label className="block text-xs font-semibold text-[#202124]">
                          Payment Method
                        </label>
                        <div className="mt-1.5 grid grid-cols-3 gap-2">
                          {(['UPI', 'CASH', 'CARD'] as PaymentMethod[]).map((method) => (
                            <button
                              key={method}
                              type="button"
                              onClick={() => setPayMethod(method)}
                              className={`min-h-[46px] rounded-xl border text-xs font-semibold transition-all active:scale-[0.97] ${
                                payMethod === method
                                  ? 'border-[#202124] bg-[#202124] text-white'
                                  : 'border-[#E5E7EB] bg-white text-[#202124] hover:bg-[#F5F6F8]'
                              }`}
                            >
                              {method}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div>
                        <div className="flex items-center justify-between">
                          <label htmlFor="pay-amount" className="text-xs font-semibold text-[#202124]">
                            Amount (₹)
                          </label>
                          <button
                            type="button"
                            onClick={() => setPayAmount(billCalc.outstandingBalance.toFixed(2))}
                            className="text-[11px] font-medium text-[#E85D35] hover:underline"
                          >
                            Pay full balance
                          </button>
                        </div>
                        <input
                          id="pay-amount"
                          type="number"
                          step="0.01"
                          min="0.01"
                          max={billCalc.outstandingBalance}
                          value={payAmount}
                          onChange={(e) => setPayAmount(e.target.value)}
                          placeholder="Enter partial or full amount"
                          className="mt-1 h-11 w-full rounded-lg border border-[#D1D5DB] px-3 font-mono text-sm font-semibold focus:border-[#E85D35] focus:outline-none"
                        />
                      </div>

                      <div>
                        <label htmlFor="pay-ref" className="block text-xs font-semibold text-[#202124]">
                          Reference <span className="font-normal text-[#737780]">(optional)</span>
                        </label>
                        <input
                          id="pay-ref"
                          type="text"
                          value={payReference}
                          onChange={(e) => setPayReference(e.target.value)}
                          placeholder="UPI UTR or last 4 card digits"
                          className="mt-1 h-10 w-full rounded-lg border border-[#D1D5DB] px-3 text-xs focus:border-[#E85D35] focus:outline-none"
                        />
                      </div>

                      <button
                        type="submit"
                        className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#E85D35] text-xs font-semibold text-white hover:bg-[#D44E28]"
                      >
                        <CreditCard className="h-4 w-4" />
                        Record {payMethod} Payment
                      </button>
                    </form>
                  )}

                  {/* Recorded Payments List */}
                  {activeOrder.payments.length > 0 && (
                    <div className="mt-4 border-t border-[#E5E7EB] pt-3">
                      <div className="text-xs font-semibold text-[#737780]">Recorded Payments</div>
                      <ul className="mt-2 space-y-1.5">
                        {activeOrder.payments.map((p) => (
                          <li
                            key={p.id}
                            className="flex items-center justify-between rounded-lg bg-[#F5F6F8] px-3 py-2 text-xs"
                          >
                            <span className="font-medium text-[#202124]">
                              {p.method}
                              {p.reference ? ` · ${p.reference}` : ''}
                            </span>
                            <span className="font-mono font-semibold text-[#1E8E5A] tabular-nums">
                              {formatINR(p.amount, true)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>

                {/* Close Order Prerequisite Check & Action */}
                <div className="mt-5 border-t border-[#E5E7EB] pt-4">
                  {hasUnreadyKots && (
                    <div className="mb-2.5 flex items-start gap-2 rounded-lg border border-[#F5C3B3] bg-[#FFF4F0] p-2.5 text-xs text-[#B84220]">
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>
                        Some kitchen orders are still being prepared. Wait until all tickets are marked Ready before closing.
                      </span>
                    </div>
                  )}
                  <button
                    type="button"
                    disabled={billCalc.outstandingBalance > 0.009 || hasUnreadyKots}
                    onClick={handleCloseOrder}
                    className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#1E8E5A] text-sm font-semibold text-white transition-all hover:bg-[#167347] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    Close & Release Table
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
