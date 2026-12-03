import React, {useEffect, useMemo, useRef, useState} from 'react';
import {useQuery, useQueryClient} from '@tanstack/react-query';
import {AnimatePresence, motion} from 'motion/react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  CreditCard,
  Lock,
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
import {liveApi} from '@/src/features/operations/services/live-api';
import {
  calculateOrderBill,
  resolveEffectiveItemPricing,
  scopeAppliesToOutlet,
} from '@/src/features/operations/services/pricing';
import type {
  ManagedOrder,
  ManagedOrderLine,
  OrderDiscount,
  PaymentMethod,
  StaffUser,
} from '@/src/features/operations/types/operations.types';
import {formatElapsedMinutes, formatINR} from '@/src/utils/format';
import {ApiError} from '@/src/services/api-client';

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, any>) => {open: () => void};
  }
}

interface OrdersPosScreenProps {
  outletId: string;
  outletName: string;
  currentUser: StaffUser;
  initialOrderId: string | null;
  initialIntent?: 'view' | 'add' | 'bill';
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
  initialIntent,
  onMutated,
  onNotify,
  onReturnToFloor,
}) => {
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(initialOrderId);
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('ALL');
  const [menuSearch, setMenuSearch] = useState('');
  const [vegOnly, setVegOnly] = useState(false);
  const queryClient = useQueryClient();
  const inFlightAddByItemRef = useRef<Map<string, number>>(new Map());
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
  const [showManualUpi, setShowManualUpi] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [pendingLineIds, setPendingLineIds] = useState<Record<string, boolean>>({});
  const [isCreatingTakeaway, setIsCreatingTakeaway] = useState(false);
  const [quickAddPromptItem, setQuickAddPromptItem] = useState<{
    id: string;
    name: string;
    price: number;
  } | null>(null);
  const [compactTab, setCompactTab] = useState<'menu' | 'cart'>(
    initialIntent === 'bill' ? 'cart' : 'menu',
  );
  const consumedInitialBillRef = useRef<string | null>(null);

  const canApplyOrderDiscount =
    currentUser.role === 'BRAND_ADMIN' || currentUser.role === 'SUPER_ADMIN';

  const ordersQuery = useQuery({
    queryKey: ['orders', outletId],
    queryFn: () => liveApi.listOrders(outletId),
    enabled: Boolean(outletId),
    staleTime: 5_000,
    refetchInterval: 10_000,
  });

  const openOrders = useMemo(
    () =>
      (ordersQuery.data ?? []).filter(
        (o) => o.state !== 'CLOSED' && o.state !== 'CANCELLED',
      ),
    [ordersQuery.data],
  );

  useEffect(() => {
    if (initialOrderId) {
      setSelectedOrderId(initialOrderId);
      consumedInitialBillRef.current = null;
    }
  }, [initialOrderId]);

  const activeOrderId = useMemo(() => {
    if (selectedOrderId && openOrders.some((o) => o.id === selectedOrderId)) {
      return selectedOrderId;
    }
    return openOrders[0]?.id ?? null;
  }, [openOrders, selectedOrderId]);

  const orderDetailQuery = useQuery({
    queryKey: ['order-detail', activeOrderId],
    queryFn: () => liveApi.getOrderDetail(activeOrderId!),
    enabled: Boolean(activeOrderId),
    staleTime: 4_000,
    refetchInterval: 8_000,
  });

  const menuBundleQuery = useQuery({
    queryKey: ['outlet-menu', outletId],
    queryFn: () => liveApi.listOutletMenuBundle(outletId),
    enabled: Boolean(outletId),
    staleTime: 6_000,
    refetchInterval: 8_000,
  });

  const activeOrderDetailReady = Boolean(
    activeOrderId && orderDetailQuery.data?.order?.id === activeOrderId,
  );
  const activeOrder: ManagedOrder | null = useMemo(
    () =>
      (activeOrderDetailReady ? orderDetailQuery.data?.order : null) ??
      openOrders.find((o) => o.id === activeOrderId) ??
      null,
    [activeOrderDetailReady, orderDetailQuery.data, openOrders, activeOrderId],
  );

    const orderDetailData = orderDetailQuery.data?.order;
    const isDetailNotFound =
      Boolean(activeOrderId) &&
      orderDetailQuery.isError &&
      orderDetailQuery.error instanceof ApiError &&
      orderDetailQuery.error.status === 404;
    const isDetailExternallyEnded =
      Boolean(activeOrderId && orderDetailData && orderDetailData.id === activeOrderId) &&
      (orderDetailData?.state === 'CLOSED' || orderDetailData?.state === 'CANCELLED');

  // Recover cleanly if another terminal/account closes or deletes the viewed order
  useEffect(() => {
    if (!isDetailNotFound && !isDetailExternallyEnded) return;
    setIsBillingModalOpen(false);
    setCancelTargetLine(null);
    setCancelReason('');
    setSelectedOrderId(null);
    void Promise.all([ordersQuery.refetch(), menuBundleQuery.refetch()]);
    void queryClient.invalidateQueries({queryKey: ['tables']});
    void queryClient.invalidateQueries({queryKey: ['kitchen-tickets']});
    onNotify({
      title: 'Order updated by another terminal',
      description: 'That order was closed or removed elsewhere. Open orders refreshed.',
      tone: 'info',
    });
  }, [isDetailNotFound, isDetailExternallyEnded]);

  // Clear stale line/modal form state whenever switching to another order or outlet
  useEffect(() => {
    setNoteEditingLineId(null);
    setNoteDraft('');
    setCancelTargetLine(null);
    setCancelReason('');
    setIsBillingModalOpen(false);
    setPayReference('');
  }, [activeOrderId, outletId]);

  const categories = useMemo(
    () =>
      [...(menuBundleQuery.data?.categories ?? [])].sort(
        (a, b) => a.displayOrder - b.displayOrder,
      ),
    [menuBundleQuery.data],
  );

  const allBundleItems = useMemo(
    () => menuBundleQuery.data?.items ?? [],
    [menuBundleQuery.data],
  );

  const menuItems = useMemo(() => {
    const q = menuSearch.trim().toLowerCase();
    return allBundleItems.filter((item) => {
      if (vegOnly && !item.isVeg) return false;
      if (selectedCategoryId !== 'ALL' && item.categoryId !== selectedCategoryId) return false;
      if (q && !item.name.toLowerCase().includes(q) && !item.description.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [allBundleItems, vegOnly, selectedCategoryId, menuSearch]);

  const billCalc = useMemo(
    () => (activeOrder ? calculateOrderBill(activeOrder) : null),
    [activeOrder],
  );

  const unsubmittedCount = activeOrder
    ? activeOrder.lines.reduce((sum, l) => sum + Math.max(0, l.quantity - l.submittedQuantity), 0)
    : 0;

  const activeCartQtyByItemId = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const line of activeOrder?.lines ?? []) {
      const q = line.quantity - line.cancelledQuantity;
      if (q > 0) {
        counts[line.itemId] = (counts[line.itemId] ?? 0) + q;
      }
    }
    return counts;
  }, [activeOrder]);

  const orderKots = useMemo(
    () => (activeOrder?.kots ?? []).filter((k) => k.status !== 'CANCELLED'),
    [activeOrder],
  );

  const hasUnreadyKots = orderKots.some((k) => k.status === 'NEW' || k.status === 'PREPARING');

  const refreshOrderQueries = async () => {
    await Promise.all([ordersQuery.refetch(), orderDetailQuery.refetch(), menuBundleQuery.refetch()]);
    void queryClient.invalidateQueries({queryKey: ['tables']});
    void queryClient.invalidateQueries({queryKey: ['floors']});
    void queryClient.invalidateQueries({queryKey: ['kitchen-tickets']});
    void queryClient.invalidateQueries({queryKey: ['kitchen-pantry']});
    void queryClient.invalidateQueries({queryKey: ['inventory-ingredients']});
    void queryClient.invalidateQueries({queryKey: ['dashboard-metrics']});
    onMutated();
  };

  const recoverFromConflict = () => {
    void Promise.all([
      ordersQuery.refetch(),
      activeOrderId ? orderDetailQuery.refetch() : Promise.resolve(),
      menuBundleQuery.refetch(),
    ]);
    void queryClient.invalidateQueries({queryKey: ['tables']});
    void queryClient.invalidateQueries({queryKey: ['kitchen-tickets']});
  };

  const draftStockStatus = useMemo(() => {
    const empty = {
      draftNeedByIngId: new Map<string, number>(),
      shortages: [] as Array<{ingredientName: string; baseUnit: string; needed: number; available: number}>,
      itemById: new Map(allBundleItems.map((i) => [i.id, i])),
    };
    if (!activeOrder) return empty;

    const ingMetaMap = new Map<
      string,
      {name: string; unit: string; available: number; needed: number}
    >();

    for (const line of activeOrder.lines) {
      const unsub = Math.max(0, line.quantity - line.submittedQuantity);
      if (unsub <= 0) continue;
      const item = empty.itemById.get(line.itemId);
      for (const comp of item?.recipeAvailability ?? []) {
        const addQty = comp.quantityPerUnit * unsub;
        const prev = ingMetaMap.get(comp.ingredientId);
        if (prev) {
          prev.needed += addQty;
        } else {
          ingMetaMap.set(comp.ingredientId, {
            name: comp.ingredientName,
            unit: comp.baseUnit,
            available: comp.availableBalance,
            needed: addQty,
          });
        }
      }
    }

    const draftNeedByIngId = new Map<string, number>();
    const shortages: Array<{ingredientName: string; baseUnit: string; needed: number; available: number}> = [];
    for (const [ingId, meta] of ingMetaMap.entries()) {
      draftNeedByIngId.set(ingId, meta.needed);
      if (meta.needed - 0.0001 > meta.available) {
        shortages.push({
          ingredientName: meta.name,
          baseUnit: meta.unit,
          needed: Number(meta.needed.toFixed(3)),
          available: Number(meta.available.toFixed(3)),
        });
      }
    }

    return {draftNeedByIngId, shortages, itemById: empty.itemById};
  }, [activeOrder, allBundleItems]);

  const getRemainingPortionsAfterCart = (item: (typeof allBundleItems)[number]): number | null => {
    if (!item.hasRecipe || !item.recipeAvailability || item.recipeAvailability.length === 0) {
      return item.maxPreparableQty ?? null;
    }
    let minPortions = Infinity;
    for (const comp of item.recipeAvailability) {
      const usedInCart = draftStockStatus.draftNeedByIngId.get(comp.ingredientId) ?? 0;
      const remainingIng = Math.max(0, comp.availableBalance - usedInCart);
      const portions = comp.quantityPerUnit > 0 ? Math.floor(remainingIng / comp.quantityPerUnit) : 0;
      if (portions < minPortions) minPortions = portions;
    }
    return Number.isFinite(minPortions) ? Math.max(0, minPortions) : null;
  };

  const handleAddItem = async (itemId: string) => {
    const targetItem = draftStockStatus.itemById.get(itemId);
    if (!activeOrder) {
      const pricing = targetItem
        ? resolveEffectiveItemPricing(targetItem, categories, outletId)
        : null;
      setQuickAddPromptItem({
        id: itemId,
        name: targetItem?.name ?? 'Dish',
        price: pricing?.effectivePrice ?? targetItem?.basePrice ?? 0,
      });
      return;
    }
    if (activeOrder.billFrozen) {
      onNotify({
        title: 'Order locked after payment started',
        description: 'Open another table or start a new Takeaway for new dishes.',
        tone: 'warning',
      });
      return;
    }
    const inFlightSameItem = inFlightAddByItemRef.current.get(itemId) ?? 0;
    if (targetItem) {
      const remainingAfterCart = getRemainingPortionsAfterCart(targetItem);
      if (remainingAfterCart !== null && remainingAfterCart - inFlightSameItem <= 0) {
        onNotify({
          title: `Insufficient stock for ${targetItem.name}`,
          description: targetItem.lowStockReason || 'Ingredients are exhausted or already in this cart.',
          tone: 'error',
        });
        return;
      }
    }
    inFlightAddByItemRef.current.set(itemId, inFlightSameItem + 1);
    try {
      await liveApi.addOrderItem(activeOrder.id, {menuItemId: itemId, quantity: 1});
      await refreshOrderQueries();
    } catch (err) {
      recoverFromConflict();
      onNotify({
        title: 'Cannot add item',
        description: err instanceof Error ? err.message : 'Item unavailable in this outlet.',
        tone: 'error',
      });
    } finally {
      const nextCount = Math.max(0, (inFlightAddByItemRef.current.get(itemId) ?? 1) - 1);
      if (nextCount === 0) {
        inFlightAddByItemRef.current.delete(itemId);
      } else {
        inFlightAddByItemRef.current.set(itemId, nextCount);
      }
    }
  };

  const handleStepDraft = async (lineId: string, delta: number) => {
    if (!activeOrder || pendingLineIds[lineId]) return;
    const line = activeOrder.lines.find((l) => l.id === lineId);
    if (!line) return;
    if (delta > 0) {
      const targetItem = draftStockStatus.itemById.get(line.itemId);
      const remainingAfterCart = targetItem ? getRemainingPortionsAfterCart(targetItem) : null;
      if (remainingAfterCart !== null && remainingAfterCart < delta) {
        onNotify({
          title: `Max available portions reached`,
          description: targetItem?.lowStockReason || 'Not enough free ingredient stock to add more.',
          tone: 'error',
        });
        return;
      }
    }
    const nextQty = line.quantity + delta;

    setPendingLineIds((prev) => ({...prev, [lineId]: true}));
    try {
      const liveItem = draftStockStatus.itemById.get(line.itemId);
      const livePricing = liveItem ? resolveEffectiveItemPricing(liveItem, categories, outletId) : null;
      const menuChangedSinceLine = Boolean(
        liveItem &&
          livePricing &&
          (Math.abs(livePricing.effectivePrice - line.unitPriceSnapshot) > 0.001 ||
            liveItem.name !== line.nameSnapshot),
      );
      if (nextQty <= 0 && line.submittedQuantity === 0) {
        await liveApi.deleteOrderItem(activeOrder.id, lineId);
      } else if ((line.submittedQuantity > 0 || menuChangedSinceLine) && delta > 0) {
        await liveApi.addOrderItem(activeOrder.id, {
          menuItemId: line.itemId,
          quantity: delta,
          notes: line.notes ?? '',
        });
      } else if (nextQty >= line.submittedQuantity && line.submittedQuantity === 0) {
        await liveApi.updateOrderItem(activeOrder.id, lineId, {quantity: nextQty});
      } else {
        onNotify({
          title: 'Cannot edit submitted quantity',
          description: 'Use Cancel with reason for items already sent to kitchen.',
          tone: 'warning',
        });
        return;
      }
      await refreshOrderQueries();
    } catch (err) {
      recoverFromConflict();
      onNotify({
        title: 'Could not update item',
        description: err instanceof Error ? err.message : 'Use Cancel with reason for submitted items.',
        tone: 'warning',
      });
    } finally {
      setPendingLineIds((prev) => ({...prev, [lineId]: false}));
    }
  };

  const handleClearDraftItems = async () => {
    if (!activeOrder || isBusy || unsubmittedCount === 0) return;
    setIsBusy(true);
    try {
      await liveApi.clearDraftOrderItems(activeOrder.id);
      setNoteEditingLineId(null);
      setNoteDraft('');
      await refreshOrderQueries();
      onNotify({
        title: 'Draft items cleared',
        description: 'Unsubmitted dishes removed from this order.',
        tone: 'info',
      });
    } catch (err) {
      recoverFromConflict();
      onNotify({
        title: 'Could not clear draft items',
        description: err instanceof Error ? err.message : 'Please try again.',
        tone: 'error',
      });
    } finally {
      setIsBusy(false);
    }
  };

  const handleSaveNote = async (lineId: string) => {
    if (!activeOrder) return;
    try {
      await liveApi.updateOrderItem(activeOrder.id, lineId, {notes: noteDraft});
      setNoteEditingLineId(null);
      setNoteDraft('');
      await refreshOrderQueries();
    } catch (err) {
      onNotify({
        title: 'Could not update note',
        description: err instanceof Error ? err.message : 'Order locked.',
        tone: 'error',
      });
    }
  };

  const handleSendToKitchen = async () => {
    if (!activeOrder || isBusy) return;
    setIsBusy(true);
    try {
      const {kot, stockWarnings} = await liveApi.sendToKitchen(activeOrder.id);
      await refreshOrderQueries();
      const warningPreview =
        stockWarnings.length > 0
          ? stockWarnings
              .slice(0, 2)
              .map((w: any) =>
                w.severity === 'INSUFFICIENT_FOR_PREPARING'
                  ? `${w.ingredientName} short (need ${w.needed} ${w.baseUnit}, avail ${w.available})`
                  : `${w.ingredientName} low (${w.available} ${w.baseUnit} avail)`,
              )
              .join(' · ') + (stockWarnings.length > 2 ? ` (+${stockWarnings.length - 2} more)` : '')
          : '';
      onNotify({
        title: `${kot.kotNumber} sent to Kitchen`,
        description:
          stockWarnings.length > 0
            ? `Sent to kitchen · Stock alert: ${warningPreview}`
            : `${kot.lines.length} item${kot.lines.length === 1 ? '' : 's'} sent to ${outletName} kitchen.`,
        tone: stockWarnings.length > 0 ? 'warning' : 'success',
      });
    } catch (err) {
      recoverFromConflict();
      onNotify({
        title:
          err instanceof ApiError && err.code === 'INSUFFICIENT_STOCK'
            ? 'Blocked — Insufficient ingredient stock'
            : 'Cannot send to Kitchen',
        description: err instanceof Error ? err.message : 'Please adjust draft items and try again.',
        tone: 'error',
      });
    } finally {
      setIsBusy(false);
    }
  };

  const handleConfirmCancelLine = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrder || !cancelTargetLine || isBusy) return;
    const trimmedReason = cancelReason.trim();
    if (trimmedReason.length < 2) {
      onNotify({
        title: 'Enter a cancellation reason',
        description: 'Reason must be at least 2 characters.',
        tone: 'warning',
      });
      return;
    }
    setIsBusy(true);
    try {
      await liveApi.cancelSubmittedItem(activeOrder.id, cancelTargetLine.id, {
        quantity: cancelQty,
        reason: trimmedReason,
      });
      const cancelledName = cancelTargetLine.nameSnapshot;
      setCancelTargetLine(null);
      setCancelReason('');
      await refreshOrderQueries();
      onNotify({
        title: `Cancelled ${cancelQty}× ${cancelledName}`,
        description: 'Removed from the bill and stock updated automatically.',
        tone: 'warning',
      });
    } catch (err) {
      recoverFromConflict();
      onNotify({
        title: 'Cancellation failed',
        description: err instanceof Error ? err.message : 'Unable to cancel item.',
        tone: 'error',
      });
    } finally {
      setIsBusy(false);
    }
  };

  const handleOpenBilling = async () => {
    if (!activeOrder || !billCalc || isBusy) return;
    setIsBusy(true);
    try {
      let currentCalc = billCalc;
      if (!activeOrder.billNumber && unsubmittedCount === 0 && billCalc.lines.length > 0) {
        await liveApi.generateBill(activeOrder.id);
        await refreshOrderQueries();
      }
      setPayAmount(currentCalc.outstandingBalance > 0 ? currentCalc.outstandingBalance.toFixed(2) : '');
      setIsBillingModalOpen(true);
    } catch (err) {
      onNotify({
        title: 'Cannot preview bill yet',
        description: err instanceof Error ? err.message : 'Send draft items first.',
        tone: 'warning',
      });
    } finally {
      setIsBusy(false);
    }
  };

  useEffect(() => {
    if (
      initialIntent === 'bill' &&
      initialOrderId &&
      activeOrderDetailReady &&
      activeOrder?.id === initialOrderId &&
      consumedInitialBillRef.current !== initialOrderId
    ) {
      consumedInitialBillRef.current = initialOrderId;
      void handleOpenBilling();
    }
  }, [initialIntent, initialOrderId, activeOrderDetailReady, activeOrder]);

  const handleApplyDiscount = async () => {
    if (!activeOrder || !canApplyOrderDiscount) return;
    const numeric = Number(discountValue);
    if (Number.isNaN(numeric) || numeric < 0) return;
    try {
      const updatedBill = await liveApi.applyOrderDiscount(activeOrder.id, {
        discountType: numeric === 0 ? 'NONE' : discountType,
        discountValue: numeric === 0 ? null : numeric,
      });
      await refreshOrderQueries();
      if (updatedBill?.outstandingBalance !== undefined) {
        setPayAmount(
          updatedBill.outstandingBalance > 0 ? Number(updatedBill.outstandingBalance).toFixed(2) : '',
        );
      }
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

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrder || isBusy || (payMethod !== 'CASH' && !(payMethod === 'UPI' && showManualUpi))) {
      return;
    }
    const amount = Number(payAmount);
    if (Number.isNaN(amount) || amount <= 0) {
      onNotify({title: 'Enter a valid payment amount', tone: 'warning'});
      return;
    }
    setIsBusy(true);
    try {
      const {bill} = await liveApi.recordPayment(activeOrder.id, {
        method: payMethod,
        amount,
        reference: payReference.trim() || undefined,
      });
      setPayReference('');
      setShowManualUpi(false);
      await refreshOrderQueries();
      const remaining = Number(bill?.outstandingBalance ?? 0);
      setPayAmount(remaining > 0 ? remaining.toFixed(2) : '');
      onNotify({
        title: `${formatINR(amount, true)} recorded via ${payMethod}`,
        description:
          remaining === 0
            ? 'Bill fully settled — ready to close order and release table.'
            : `Remaining balance: ${formatINR(remaining, true)}`,
        tone: 'success',
      });
    } catch (err) {
      recoverFromConflict();
      onNotify({
        title: 'Payment rejected',
        description: err instanceof Error ? err.message : 'Invalid payment entry.',
        tone: 'error',
      });
    } finally {
      setIsBusy(false);
    }
  };

  const ensureRazorpayCheckoutLoaded = (): Promise<boolean> => {
    if (window.Razorpay) return Promise.resolve(true);
    return new Promise((resolve) => {
      const src = 'https://checkout.razorpay.com/v1/checkout.js';
      const existing = document.querySelector<HTMLScriptElement>(`script[src="${src}"]`);
      if (existing) {
        const status = existing.dataset.rzpStatus;
        if (status === 'error' || (status === 'loaded' && !window.Razorpay)) {
          existing.remove();
        } else {
          let settled = false;
          const finish = (ok: boolean) => {
            if (settled) return;
            settled = true;
            resolve(ok);
          };
          existing.addEventListener('load', () => finish(Boolean(window.Razorpay)), {once: true});
          existing.addEventListener('error', () => finish(false), {once: true});
          window.setTimeout(() => finish(Boolean(window.Razorpay)), 3500);
          return;
        }
      }
      const script = document.createElement('script');
      script.src = src;
      script.async = true;
      script.onload = () => {
        script.dataset.rzpStatus = 'loaded';
        resolve(Boolean(window.Razorpay));
      };
      script.onerror = () => {
        script.dataset.rzpStatus = 'error';
        resolve(false);
      };
      document.body.appendChild(script);
    });
  };

  useEffect(() => {
    if (isBillingModalOpen) {
      void ensureRazorpayCheckoutLoaded();
    }
  }, [isBillingModalOpen]);

  const handleRazorpayCheckout = async () => {
    if (!activeOrder || isBusy || payMethod !== 'UPI') return;
    const amount = Number(payAmount);
    if (Number.isNaN(amount) || amount <= 0) {
      onNotify({title: 'Enter a valid payment amount', tone: 'warning'});
      return;
    }

    const targetOrder = activeOrder;
    setIsBusy(true);
    try {
      const [gw, scriptReady] = await Promise.all([
        liveApi.createRazorpayOrder(targetOrder.id, {
          method: 'UPI',
          amount,
        }),
        ensureRazorpayCheckoutLoaded(),
      ]);

      if (!scriptReady || !window.Razorpay) {
        setIsBusy(false);
        setShowManualUpi(true);
        onNotify({
          title: 'Razorpay script failed to load',
          description: 'Check network or browser tracker/popup blocker, or record UPI reference below.',
          tone: 'warning',
        });
        return;
      }

      const rzp = new window.Razorpay({
        key: gw.keyId,
        amount: gw.amountPaise,
        currency: gw.currency,
        name: 'Urban Fork · DineOS',
        description: `Bill ${gw.billNumber}`,
        order_id: gw.razorpayOrderId,
        prefill: {
          name: targetOrder.customerLabel || currentUser.name || 'DineOS Guest',
          email: currentUser.email || 'pos@urbanfork.in',
          contact: '9999999999',
        },
        modal: {
          ondismiss: () => {
            setIsBusy(false);
          },
        },
        handler: async (resp: {
          razorpay_order_id: string;
          razorpay_payment_id: string;
          razorpay_signature: string;
        }) => {
          try {
            const verified = await liveApi.verifyRazorpayPayment(targetOrder.id, {
              razorpayOrderId: resp.razorpay_order_id,
              razorpayPaymentId: resp.razorpay_payment_id,
              razorpaySignature: resp.razorpay_signature,
              method: 'UPI',
            });
            await refreshOrderQueries();
            const remaining = Number(verified.bill?.outstandingBalance ?? 0);
            setPayAmount(remaining > 0 ? remaining.toFixed(2) : '');
            onNotify({
              title: `${formatINR(amount, true)} paid via Razorpay (UPI)`,
              description:
                remaining === 0
                  ? 'Bill settled in full — ready to close order.'
                  : `Remaining balance: ${formatINR(remaining, true)}`,
              tone: 'success',
            });
          } catch (verifyErr) {
            onNotify({
              title: 'Payment verification failed',
              description: verifyErr instanceof Error ? verifyErr.message : 'Verification error.',
              tone: 'error',
            });
          } finally {
            setIsBusy(false);
          }
        },
        theme: {color: '#E85D35'},
      }) as {open: () => void; on?: (event: string, cb: (resp: any) => void) => void};

      rzp.on?.('payment.failed', (resp: any) => {
        setIsBusy(false);
        onNotify({
          title: 'UPI payment failed',
          description: resp?.error?.description || 'Payment was declined. Please retry.',
          tone: 'error',
        });
      });

      rzp.open();
    } catch (err) {
      setIsBusy(false);
      if (err instanceof ApiError && err.code === 'PAYMENT_GATEWAY_UNCONFIGURED') {
        setShowManualUpi(true);
      }
      onNotify({
        title: 'Could not start Razorpay checkout',
        description: err instanceof Error ? err.message : 'Gateway initialization failed.',
        tone: 'error',
      });
    }
  };

  const handleCloseOrder = async () => {
    if (!activeOrder || isBusy) return;
    setIsBusy(true);
    try {
      const closed = await liveApi.closeOrder(activeOrder.id);
      setIsBillingModalOpen(false);
      setSelectedOrderId(null);
      await refreshOrderQueries();
      onNotify({
        title: `${closed.orderNumber} closed`,
        description: closed.tableNumber
          ? `Table ${closed.tableNumber} released to Available and revenue posted.`
          : 'Takeaway order settled and revenue posted.',
        tone: 'success',
      });
    } catch (err) {
      recoverFromConflict();
      onNotify({
        title: 'Cannot close order yet',
        description: err instanceof Error ? err.message : 'Closure prerequisites not met.',
        tone: 'error',
      });
    } finally {
      setIsBusy(false);
    }
  };

  const handleCancelEmptyOrder = async () => {
    if (!activeOrder || isBusy) return;
    setIsBusy(true);
    try {
      const cancelled = await liveApi.cancelEmptyOrder(activeOrder.id);
      setIsBillingModalOpen(false);
      setSelectedOrderId(null);
      await refreshOrderQueries();
      onNotify({
        title: `${cancelled.orderNumber} removed`,
        description:
          activeOrder.orderType === 'TAKEAWAY'
            ? 'Empty takeaway order deleted.'
            : `Empty order cancelled and Table ${activeOrder.tableNumber ?? ''} released.`,
        tone: 'info',
      });
    } catch (err) {
      recoverFromConflict();
      onNotify({
        title: 'Cannot delete order',
        description: err instanceof Error ? err.message : 'Remove or cancel all items first.',
        tone: 'error',
      });
    } finally {
      setIsBusy(false);
    }
  };

  const handleQuickTakeaway = async () => {
    if (isCreatingTakeaway || isBusy) return;
    setIsCreatingTakeaway(true);
    try {
      const created = await liveApi.createTakeawayOrder({
        outletId,
        customerLabel: 'Counter Walk-in',
      });
      await ordersQuery.refetch();
      setSelectedOrderId(created.id);
      onMutated();
      onNotify({
        title: `${created.orderNumber} started`,
        description: 'Add items and send directly to kitchen (no table occupied).',
        tone: 'success',
      });
    } catch (err) {
      onNotify({
        title: 'Could not create takeaway',
        description: err instanceof Error ? err.message : 'Please try again.',
        tone: 'error',
      });
    } finally {
      setIsCreatingTakeaway(false);
    }
  };

  const handleConfirmQuickTakeawayWithDish = async () => {
    if (!quickAddPromptItem || isCreatingTakeaway || isBusy) return;
    const itemToAdd = quickAddPromptItem;
    setIsCreatingTakeaway(true);
    try {
      const created = await liveApi.createTakeawayOrder({
        outletId,
        customerLabel: 'Counter Walk-in',
      });
      await liveApi.addOrderItem(created.id, {menuItemId: itemToAdd.id, quantity: 1});
      setQuickAddPromptItem(null);
      await Promise.all([ordersQuery.refetch(), menuBundleQuery.refetch()]);
      setSelectedOrderId(created.id);
      void queryClient.invalidateQueries({queryKey: ['kitchen-pantry']});
      onMutated();
      onNotify({
        title: `${created.orderNumber} started with ${itemToAdd.name}`,
        description: 'Add more dishes or tap Send to Kitchen.',
        tone: 'success',
      });
    } catch (err) {
      recoverFromConflict();
      onNotify({
        title: 'Could not add dish to new order',
        description: err instanceof Error ? err.message : 'Please try again.',
        tone: 'error',
      });
    } finally {
      setIsCreatingTakeaway(false);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-white lg:flex-row">
      {/* PANE 1: Active Orders (Horizontal strip on portrait tablet/mobile, ticket rail on landscape tablet/desktop) */}
      <section className="flex w-full shrink-0 flex-col border-b border-[#E5E7EB] bg-[#F5F6F8]/60 lg:h-full lg:w-[192px] lg:border-b-0 lg:border-r xl:w-[216px]">
        <div className="flex items-center justify-between gap-2 border-b border-[#E5E7EB] bg-white px-3 py-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onReturnToFloor}
              title="Back to Floor Map"
              aria-label="Back to Floor Map"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#E5E7EB] bg-[#F5F6F8] text-[#202124] transition-colors hover:bg-[#ECEEF2] lg:hidden"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
            <h1 className="font-[family-name:var(--font-display)] text-sm font-bold text-[#202124]">
              Orders
            </h1>
            <span className="font-mono text-xs font-semibold text-[#737780] tabular-nums">
              {openOrders.length}
            </span>
          </div>
          <button
            type="button"
            disabled={isCreatingTakeaway}
            onClick={handleQuickTakeaway}
            title="New takeaway order"
            className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-[#E85D35] px-3 text-xs font-semibold text-white transition-all hover:bg-[#D44E28] active:scale-[0.97] disabled:opacity-50 lg:w-10 lg:justify-center lg:px-0"
          >
            <ShoppingBag className="h-4 w-4" />
            <span className="lg:hidden">Takeaway</span>
          </button>
        </div>

        <div className="flex flex-row gap-2 overflow-x-auto p-2 lg:min-h-0 lg:flex-1 lg:flex-col lg:gap-0 lg:space-y-1.5 lg:overflow-x-hidden lg:overflow-y-auto dine-scroll">
          {openOrders.length === 0 ? (
            <div className="w-full rounded-xl border border-dashed border-[#D1D5DB] bg-white p-3 text-center">
              <p className="text-xs font-medium text-[#202124]">No open orders</p>
              <button
                type="button"
                onClick={onReturnToFloor}
                className="mt-2.5 min-h-[40px] rounded-lg border border-[#D1D5DB] bg-white px-3 text-xs font-semibold text-[#202124] hover:bg-[#F5F6F8] lg:w-full"
              >
                Open Floor
              </button>
            </div>
          ) : (
            openOrders.map((ord) => {
              const isSelected = activeOrder?.id === ord.id;
              const summaryCalc = ord.lines.length > 0 ? calculateOrderBill(ord) : null;
              const summaryPayable = summaryCalc
                ? summaryCalc.payableTotal
                : (ord.payableTotal ?? ord.totalAmount ?? 0);
              const summaryDue = summaryCalc
                ? summaryCalc.outstandingBalance
                : (ord.outstandingBalance ?? summaryPayable);
              const hasPaidPartial = (summaryCalc ? summaryCalc.paidTotal : (ord.paidAmount ?? 0)) > 0;
              return (
                <button
                  key={ord.id}
                  type="button"
                  onClick={() => setSelectedOrderId(ord.id)}
                  className={`min-w-[152px] shrink-0 rounded-xl border p-2.5 text-left transition-all active:scale-[0.98] lg:min-w-0 lg:w-full ${
                    isSelected
                      ? 'border-[#E85D35] bg-white shadow-xs ring-1 ring-[#E85D35]/30'
                      : 'border-[#E5E7EB] bg-white/85 hover:bg-white'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="truncate font-[family-name:var(--font-display)] text-sm font-bold text-[#202124]">
                      {ord.tableNumber
                        ? `Table ${ord.tableNumber}${ord.floorName ? ` · ${ord.floorName}` : ''}`
                        : 'Takeaway'}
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
                      {hasPaidPartial ? `Due ${formatINR(summaryDue)}` : formatINR(summaryPayable)}
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </section>

      {/* Compact Tablet/Mobile Menu vs Cart Switcher (< 768px only) */}
      <div className="flex shrink-0 border-b border-[#E5E7EB] bg-[#F5F6F8] px-3 py-1.5 md:hidden">
        <div className="grid w-full grid-cols-2 gap-1 rounded-lg bg-[#ECEEF2] p-0.5">
          <button
            type="button"
            onClick={() => setCompactTab('menu')}
            className={`min-h-[38px] rounded-md text-xs font-semibold transition-all ${
              compactTab === 'menu'
                ? 'bg-white text-[#202124] shadow-2xs'
                : 'text-[#737780]'
            }`}
          >
            Menu ({menuItems.length})
          </button>
          <button
            type="button"
            onClick={() => setCompactTab('cart')}
            className={`min-h-[38px] rounded-md text-xs font-semibold transition-all ${
              compactTab === 'cart'
                ? 'bg-white text-[#E85D35] shadow-2xs'
                : 'text-[#737780]'
            }`}
          >
            Cart {billCalc ? `(${formatINR(billCalc.outstandingBalance > 0 ? billCalc.outstandingBalance : billCalc.payableTotal)})` : ''}
          </button>
        </div>
      </div>

      {/* PANE 2 & 3 CONTAINER: Menu Browser + Order Cart */}
      <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">

      {/* PANE 2: Fast Category & Menu Browser (Domino's-style touch tiles) */}
      <section className={`${compactTab === 'menu' ? 'flex' : 'hidden'} min-w-0 flex-1 flex-col bg-white md:flex`}>
        <div className="border-b border-[#E5E7EB] px-3 py-2.5">
          <div className="flex items-center gap-2">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9AA0A6]" />
              <input
                type="text"
                value={menuSearch}
                onChange={(e) => setMenuSearch(e.target.value)}
                placeholder="Search dishes..."
                className="h-11 w-full rounded-lg border border-[#E5E7EB] bg-[#F5F6F8] pl-9 pr-9 text-sm text-[#202124] placeholder:text-[#9AA0A6] focus:border-[#E85D35] focus:bg-white focus:outline-none"
              />
              {menuSearch && (
                <button
                  type="button"
                  onClick={() => setMenuSearch('')}
                  aria-label="Clear dish search"
                  className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-[#737780] hover:bg-[#ECEEF2] hover:text-[#202124]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => setVegOnly((prev) => !prev)}
              aria-pressed={vegOnly}
              className={`inline-flex h-11 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                vegOnly
                  ? 'border-[#1E8E5A] bg-[#F4FBF7] text-[#156D44]'
                  : 'border-[#E5E7EB] bg-white text-[#737780] hover:text-[#202124]'
              }`}
            >
              <span className="h-2.5 w-2.5 rounded-xs border border-[#1E8E5A] bg-[#1E8E5A]/25" />
              Veg
            </button>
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
                scopeAppliesToOutlet(cat.discountScope, outletId);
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
          {!activeOrder && (
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#F2E6DE] bg-[#FFF8F4] px-3 py-2 text-xs text-[#8B3A1D]">
              <span>No active order selected — tap any dish to start a Takeaway, or seat a table first.</span>
              <button
                type="button"
                onClick={onReturnToFloor}
                className="shrink-0 rounded-lg border border-[#E85D35] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#E85D35] hover:bg-[#FFF4F0]"
              >
                Pick Table on Floor
              </button>
            </div>
          )}
          <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-3 xl:grid-cols-4">
            {menuItems.map((item) => {
              const cat = categories.find((c) => c.id === item.categoryId);
              const isMenuEnabled = Boolean(
                item.isActive && (cat?.isActive ?? true) && item.outletAvailability[outletId] !== false,
              );
              const remainingPortions = getRemainingPortionsAfterCart(item);
              const isStockBlocked = isMenuEnabled && remainingPortions !== null && remainingPortions <= 0;
              const isOrderable = isMenuEnabled && !isStockBlocked;
              const pricing = resolveEffectiveItemPricing(item, categories, outletId);
              const inCartQty = activeCartQtyByItemId[item.id] ?? 0;
              const hasOtherDraftReserve =
                isOrderable &&
                remainingPortions !== null &&
                item.recipeAvailability?.some(
                  (ra) =>
                    ra.draftReservedQty > (draftStockStatus.draftNeedByIngId.get(ra.ingredientId) ?? 0) &&
                    ra.availableBalance - ra.draftReservedQty < ra.quantityPerUnit,
                );

              return (
                <motion.button
                  key={item.id}
                  type="button"
                  whileTap={isOrderable ? {scale: 0.965} : undefined}
                  disabled={!isOrderable}
                  onClick={() => handleAddItem(item.id)}
                  className={`group flex flex-col overflow-hidden rounded-xl border text-left transition-colors ${
                    isOrderable
                      ? inCartQty > 0
                        ? 'border-[#F5C3B3] bg-white shadow-2xs hover:border-[#E85D35]'
                        : 'border-[#E5E7EB] bg-white hover:border-[#E85D35]'
                      : 'cursor-not-allowed border-[#E5E7EB] bg-[#F5F6F8] opacity-65'
                  }`}
                >
                  <div className="relative h-20 w-full shrink-0 border-b border-[#ECEEF2] bg-[#F5F6F8]">
                    <DishImage
                      src={item.imageUrl}
                      alt={item.name}
                      disabled={!isOrderable}
                      className="h-full w-full"
                    />
                    {!isMenuEnabled && (
                      <span className="absolute right-1.5 top-1.5 rounded bg-[#202124]/85 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                        Out
                      </span>
                    )}
                    {isStockBlocked && (
                      <span className="absolute right-1.5 top-1.5 rounded bg-[#B84220]/95 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                        {(item.maxPreparableQty ?? 0) === 0 ? 'Stock Out' : 'Cart Max'}
                      </span>
                    )}
                    {isOrderable && inCartQty > 0 && (
                      <span className="absolute right-1.5 top-1.5 rounded-md bg-[#E85D35] px-1.5 py-0.5 font-mono text-[11px] font-bold text-white shadow-2xs">
                        ×{inCartQty}
                      </span>
                    )}
                    {isOrderable && pricing.discountPercent > 0 && (
                      <span className="absolute left-1.5 top-1.5 rounded bg-[#E85D35] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-white">
                        -{pricing.discountPercent}%
                      </span>
                    )}
                    {isOrderable &&
                      (item.stockStatus === 'LOW_STOCK' || (remainingPortions !== null && remainingPortions <= 3)) && (
                        <span
                          className={`absolute bottom-1.5 left-1.5 rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold shadow-2xs ${
                            hasOtherDraftReserve
                              ? 'bg-[#B84220] text-white'
                              : 'bg-[#FFF9ED]/95 text-[#925708] border border-[#F6D79A]'
                          }`}
                        >
                          {hasOtherDraftReserve
                            ? `${remainingPortions} left · Contended`
                            : remainingPortions !== null
                              ? `Low · ${remainingPortions} left`
                              : 'Low Stock'}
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

                      {isOrderable && (
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#FFF4F0] text-[#E85D35] transition-colors group-hover:bg-[#E85D35] group-hover:text-white">
                          <Plus className="h-4 w-4" />
                        </span>
                      )}
                    </div>
                  </div>
                </motion.button>
              );
            })}
          </div>
        </div>
      </section>

      {/* PANE 3: Order Cart, KOT Submission & Billing */}
      <aside className={`${compactTab === 'cart' ? 'flex w-full' : 'hidden'} h-full shrink-0 flex-col border-l border-[#E5E7EB] bg-white md:flex md:w-[296px] lg:w-[316px] xl:w-[348px]`}>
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
                  {activeOrder.tableNumber
                    ? `Table ${activeOrder.tableNumber}${activeOrder.floorName ? ` · ${activeOrder.floorName}` : ''}`
                    : activeOrder.customerLabel}
                </h2>
                <span className="shrink-0 font-mono text-[11px] font-semibold text-[#737780] tabular-nums">
                  {orderKots.length} KOT{orderKots.length === 1 ? '' : 's'}
                </span>
              </div>
              <div className="mt-0.5 flex items-center justify-between gap-2 text-xs text-[#737780]">
                <span className="inline-flex items-center gap-1.5">
                  {activeOrder.orderType === 'DINE_IN'
                    ? `${activeOrder.guestCount} guests`
                    : 'Takeaway'}
                  {activeOrder.billFrozen && (
                    <span className="inline-flex items-center gap-1 rounded bg-[#FFF9ED] px-1.5 py-0.2 text-[10px] font-semibold text-[#925708]">
                      <Lock className="h-2.5 w-2.5" />
                      Locked
                    </span>
                  )}
                </span>
                {unsubmittedCount > 0 && !activeOrder.billFrozen && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={handleClearDraftItems}
                    className="rounded px-1.5 py-0.5 text-[11px] font-semibold text-[#B84220] hover:bg-[#FFF4F0] disabled:opacity-50"
                  >
                    Clear draft ({unsubmittedCount})
                  </button>
                )}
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
                  <AnimatePresence initial={false}>
                  {activeOrder.lines.map((line) => {
                    const activeQty = line.quantity - line.cancelledQuantity;
                    const draftDelta = line.quantity - line.submittedQuantity;
                    const cancellableQty =
                      line.unreadyCancellableQty ??
                      (line.kotStage !== 'READY'
                        ? Math.max(0, line.submittedQuantity - line.cancelledQuantity)
                        : 0);
                    const canCancelSubmitted =
                      !activeOrder.billFrozen && cancellableQty > 0;

                    return (
                      <motion.li
                        key={line.id}
                        initial={{opacity: 0, y: 6}}
                        animate={{opacity: 1, y: 0}}
                        exit={{opacity: 0, height: 0}}
                        transition={{duration: 0.14}}
                        className="py-2.5"
                      >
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
                                  {activeQty > 1 ? ` · ${formatINR(line.unitPriceSnapshot * activeQty)}` : ''}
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
                                  disabled={line.quantity <= line.submittedQuantity || Boolean(pendingLineIds[line.id])}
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
                                  disabled={Boolean(pendingLineIds[line.id])}
                                  onClick={() => handleStepDraft(line.id, 1)}
                                  aria-label="Increase quantity"
                                  className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#E5E7EB] bg-[#F5F6F8] text-[#202124] active:scale-[0.95] disabled:opacity-45"
                                >
                                  <Plus className="h-4 w-4" />
                                </button>
                              </>
                            )}
                          </div>
                        </div>

                        {/* Line Action Controls */}
                        {!activeOrder.billFrozen && activeQty > 0 && (line.submittedQuantity === 0 || canCancelSubmitted) && (
                          <div className="mt-1.5 flex items-center gap-2 text-[11px]">
                            {line.submittedQuantity === 0 && (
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
                            )}
                            {canCancelSubmitted && (
                              <button
                                type="button"
                                onClick={() => {
                                  const maxCancel = Math.max(1, cancellableQty);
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
                      </motion.li>
                    );
                  })}
                  </AnimatePresence>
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
                {billCalc.paidTotal > 0 && (
                  <>
                    <div className="flex justify-between pt-0.5 text-[#1E8E5A]">
                      <span>Paid</span>
                      <span className="font-mono font-medium tabular-nums">
                        -{formatINR(billCalc.paidTotal, true)}
                      </span>
                    </div>
                    <div className="flex items-baseline justify-between text-xs font-bold text-[#E85D35]">
                      <span>Balance Due</span>
                      <span className="font-mono text-sm tabular-nums">
                        {formatINR(billCalc.outstandingBalance, true)}
                      </span>
                    </div>
                  </>
                )}
              </div>

              <div className="mt-2.5 space-y-2">
                {unsubmittedCount > 0 && draftStockStatus.shortages.length > 0 && (
                  <div className="rounded-xl border border-[#F5C3B3] bg-[#FFF4F0] p-2.5 text-[11px] text-[#B84220]">
                    <div className="flex items-start gap-1.5 font-semibold">
                      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span>Cannot send draft — insufficient stock:</span>
                    </div>
                    <div className="mt-1 space-y-0.5 pl-5 font-mono">
                      {draftStockStatus.shortages.map((s) => (
                        <div key={s.ingredientName}>
                          {s.ingredientName}: need {s.needed} {s.baseUnit} · avail {s.available} {s.baseUnit}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  disabled={
                    unsubmittedCount === 0 ||
                    activeOrder.billFrozen ||
                    draftStockStatus.shortages.length > 0 ||
                    isBusy
                  }
                  onClick={handleSendToKitchen}
                  className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#E85D35] px-4 text-sm font-semibold text-white transition-all hover:bg-[#D44E28] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <Send className="h-4 w-4" />
                  {isBusy && unsubmittedCount > 0
                    ? 'Sending...'
                    : draftStockStatus.shortages.length > 0
                      ? 'Adjust Stock-Short Drafts'
                      : unsubmittedCount > 0
                        ? `Send to Kitchen (${unsubmittedCount})`
                        : 'Sent to Kitchen'}
                </button>

                <button
                  type="button"
                  disabled={unsubmittedCount > 0 || billCalc.lines.length === 0 || isBusy}
                  onClick={handleOpenBilling}
                  className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-[#202124] px-4 text-xs font-semibold text-white transition-all hover:bg-[#35373B] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <ReceiptText className="h-4 w-4" />
                  Bill & Pay
                  {billCalc.paidTotal > 0 && ` (${formatINR(billCalc.outstandingBalance)})`}
                </button>

                {activeOrderDetailReady &&
                  !activeOrder.billFrozen &&
                  billCalc.paidTotal === 0 &&
                  !activeOrder.lines.some((l) => l.quantity - l.cancelledQuantity > 0) && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={handleCancelEmptyOrder}
                      className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl border border-[#F5C3B3] bg-[#FFF4F0] px-4 text-xs font-semibold text-[#B84220] transition-colors hover:bg-[#FEE2E2] disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      {activeOrder.orderType === 'TAKEAWAY'
                        ? 'Delete Takeaway Order'
                        : 'Cancel Empty Order & Free Table'}
                    </button>
                  )}
              </div>
            </div>
          </>
        )}
      </aside>
      </div>

      {/* Cancel Submitted Item Modal (supports partial-quantity cancellation) */}
      <AnimatePresence>
      {cancelTargetLine && (() => {
        const maxCancelable = Math.max(
          1,
          cancelTargetLine.unreadyCancellableQty ??
            cancelTargetLine.submittedQuantity - cancelTargetLine.cancelledQuantity,
        );
        return (
          <motion.div
            key="cancel-line-modal"
            initial={{opacity: 0}}
            animate={{opacity: 1}}
            exit={{opacity: 0}}
            transition={{duration: 0.15}}
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#202124]/45 p-4"
            role="dialog"
            aria-modal="true"
          >
            <motion.form
              initial={{opacity: 0, scale: 0.97, y: 8}}
              animate={{opacity: 1, scale: 1, y: 0}}
              exit={{opacity: 0, scale: 0.97, y: 8}}
              transition={{duration: 0.16, ease: [0.16, 1, 0.3, 1]}}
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
                  disabled={isBusy}
                  onClick={() => setCancelTargetLine(null)}
                  className="min-h-[42px] rounded-lg border border-[#D1D5DB] px-4 text-xs font-medium text-[#202124] disabled:opacity-50"
                >
                  Keep Item
                </button>
                <button
                  type="submit"
                  disabled={isBusy || cancelReason.trim().length < 2}
                  className="min-h-[42px] rounded-lg bg-[#E85D35] px-4 text-xs font-semibold text-white hover:bg-[#D44E28] disabled:opacity-50"
                >
                  {isBusy ? 'Cancelling...' : `Confirm Cancel (${cancelQty}×)`}
                </button>
              </div>
            </motion.form>
          </motion.div>
        );
      })()}
      </AnimatePresence>

      {/* Bill Preview, Discount & Split Payment Modal */}
      <AnimatePresence>
      {isBillingModalOpen && activeOrder && billCalc && (
        <motion.div
          key="billing-modal"
          initial={{opacity: 0}}
          animate={{opacity: 1}}
          exit={{opacity: 0}}
          transition={{duration: 0.16}}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#202124]/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <motion.div
            initial={{opacity: 0, scale: 0.97, y: 10}}
            animate={{opacity: 1, scale: 1, y: 0}}
            exit={{opacity: 0, scale: 0.97, y: 10}}
            transition={{duration: 0.18, ease: [0.16, 1, 0.3, 1]}}
            className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-[#E5E7EB] bg-white shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-[#E5E7EB] px-6 py-4">
              <div>
                <h2 className="font-[family-name:var(--font-display)] text-lg font-bold text-[#202124]">
                  Bill &amp; Split Payment ·{' '}
                  {activeOrder.tableNumber
                    ? `Table ${activeOrder.tableNumber}${activeOrder.floorName ? ` · ${activeOrder.floorName}` : ''}`
                    : 'Takeaway'}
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

                  {/* Order-level Discount (Admin only, frozen once first payment recorded) */}
                  {canApplyOrderDiscount && (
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
                  )}
                </div>

                <div className="mt-4 space-y-1 border-t border-[#E5E7EB] pt-3 text-xs">
                  <div className="flex justify-between text-[#737780]">
                    <span>Subtotal</span>
                    <span className="font-mono tabular-nums">{formatINR(billCalc.subtotal, true)}</span>
                  </div>
                  {(canApplyOrderDiscount || billCalc.discountTotal > 0) && (
                    <div className="flex justify-between text-[#1E8E5A]">
                      <span>Order Discount</span>
                      <span className="font-mono tabular-nums">-{formatINR(billCalc.discountTotal, true)}</span>
                    </div>
                  )}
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
                    <form
                      onSubmit={(e) => {
                        if (payMethod === 'UPI' && !showManualUpi) {
                          e.preventDefault();
                          void handleRazorpayCheckout();
                          return;
                        }
                        void handleRecordPayment(e);
                      }}
                      className="mt-4 space-y-3"
                    >
                      <div>
                        <label className="block text-xs font-semibold text-[#202124]">
                          Payment Method
                        </label>
                        <div className="mt-1.5 grid grid-cols-2 gap-2">
                          {(['UPI', 'CASH'] as PaymentMethod[]).map((method) => (
                            <button
                              key={method}
                              type="button"
                              onClick={() => {
                                setPayMethod(method);
                                if (method === 'CASH') setShowManualUpi(false);
                              }}
                              className={`min-h-[46px] rounded-xl border text-xs font-semibold transition-all active:scale-[0.97] ${
                                payMethod === method
                                  ? 'border-[#202124] bg-[#202124] text-white'
                                  : 'border-[#E5E7EB] bg-white text-[#202124] hover:bg-[#F5F6F8]'
                              }`}
                            >
                              {method === 'UPI' ? 'UPI' : 'CASH'}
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
                        {billCalc.outstandingBalance >= 2 && (
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            <button
                              type="button"
                              onClick={() => setPayAmount(billCalc.outstandingBalance.toFixed(2))}
                              className="min-h-[34px] rounded-lg border border-[#E5E7EB] bg-[#F5F6F8] px-2.5 font-mono text-[11px] font-semibold text-[#202124] hover:border-[#202124]"
                            >
                              Full ({formatINR(billCalc.outstandingBalance, true)})
                            </button>
                            <button
                              type="button"
                              onClick={() => setPayAmount((billCalc.outstandingBalance / 2).toFixed(2))}
                              className="min-h-[34px] rounded-lg border border-[#E5E7EB] bg-[#F5F6F8] px-2.5 font-mono text-[11px] font-semibold text-[#737780] hover:border-[#202124] hover:text-[#202124]"
                            >
                              50% Split ({formatINR(billCalc.outstandingBalance / 2, true)})
                            </button>
                          </div>
                        )}
                      </div>

                      {payMethod === 'CASH' ? (
                        <>
                          <div>
                            <label htmlFor="pay-ref" className="block text-xs font-semibold text-[#202124]">
                              Reference <span className="font-normal text-[#737780]">(optional)</span>
                            </label>
                            <input
                              id="pay-ref"
                              type="text"
                              value={payReference}
                              onChange={(e) => setPayReference(e.target.value)}
                              placeholder="Receipt / cash slip note (optional)"
                              className="mt-1 h-10 w-full rounded-lg border border-[#D1D5DB] px-3 text-xs focus:border-[#E85D35] focus:outline-none"
                            />
                          </div>

                          <button
                            type="submit"
                            disabled={isBusy}
                            className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#E85D35] text-xs font-semibold text-white hover:bg-[#D44E28] disabled:opacity-60"
                          >
                            <CreditCard className="h-4 w-4" />
                            Record Cash Payment
                          </button>
                        </>
                      ) : (
                        <div className="space-y-2">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleRazorpayCheckout()}
                            className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#202124] text-xs font-semibold text-white hover:bg-[#33353A] disabled:opacity-60"
                          >
                            Pay via Razorpay
                          </button>
                          <div className="text-center">
                            <button
                              type="button"
                              onClick={() => setShowManualUpi((prev) => !prev)}
                              className="text-[11px] font-medium text-[#737780] hover:text-[#202124] hover:underline"
                            >
                              {showManualUpi ? 'Hide manual UPI entry' : 'Record counter UPI reference instead'}
                            </button>
                          </div>
                          {showManualUpi && (
                            <div className="space-y-2 rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] p-2.5">
                              <input
                                type="text"
                                value={payReference}
                                onChange={(e) => setPayReference(e.target.value)}
                                placeholder="UPI Transaction / UTR Reference"
                                className="h-10 w-full rounded-lg border border-[#D1D5DB] bg-white px-3 text-xs focus:border-[#E85D35] focus:outline-none"
                              />
                              <button
                                type="submit"
                                disabled={isBusy}
                                className="flex min-h-[40px] w-full items-center justify-center gap-2 rounded-lg bg-[#E85D35] text-xs font-semibold text-white hover:bg-[#D44E28] disabled:opacity-60"
                              >
                                Record UPI Payment
                              </button>
                            </div>
                          )}
                        </div>
                      )}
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
                    disabled={billCalc.outstandingBalance > 0.009 || hasUnreadyKots || isBusy}
                    onClick={handleCloseOrder}
                    className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#1E8E5A] text-sm font-semibold text-white transition-all hover:bg-[#167347] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    {isBusy
                      ? 'Closing...'
                      : activeOrder.orderType === 'TAKEAWAY'
                        ? 'Close Takeaway Order'
                        : 'Close & Release Table'}
                  </button>
                </div>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
      </AnimatePresence>

      {/* Quick Start Order Prompt when staff taps a dish with no order/table selected */}
      <AnimatePresence>
        {quickAddPromptItem && (
          <motion.div
            key="quick-add-prompt-modal"
            initial={{opacity: 0}}
            animate={{opacity: 1}}
            exit={{opacity: 0}}
            transition={{duration: 0.15}}
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#202124]/45 p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Start order for selected dish"
          >
            <motion.div
              initial={{opacity: 0, scale: 0.97, y: 8}}
              animate={{opacity: 1, scale: 1, y: 0}}
              exit={{opacity: 0, scale: 0.97, y: 8}}
              transition={{duration: 0.16, ease: [0.16, 1, 0.3, 1]}}
              className="w-full max-w-sm rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-xl"
            >
              <h3 className="font-[family-name:var(--font-display)] text-base font-bold text-[#202124]">
                No table or order selected
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-[#737780]">
                Start a new walk-in Takeaway order with{' '}
                <strong className="text-[#202124]">
                  {quickAddPromptItem.name} ({formatINR(quickAddPromptItem.price)})
                </strong>
                , or pick a dining table on the Floor Map.
              </p>

              <div className="mt-4 space-y-2">
                <button
                  type="button"
                  disabled={isCreatingTakeaway}
                  onClick={handleConfirmQuickTakeawayWithDish}
                  className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-[#E85D35] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#D44E28] disabled:opacity-50"
                >
                  <ShoppingBag className="h-4 w-4" />
                  {isCreatingTakeaway ? 'Starting Takeaway...' : 'Start Takeaway & Add Dish'}
                </button>
                <button
                  type="button"
                  disabled={isCreatingTakeaway}
                  onClick={() => {
                    setQuickAddPromptItem(null);
                    onReturnToFloor();
                  }}
                  className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-[#D1D5DB] bg-white px-4 text-xs font-semibold text-[#202124] hover:bg-[#F5F6F8] disabled:opacity-50"
                >
                  <ArrowLeft className="h-4 w-4" />
                  Pick Table on Floor
                </button>
                <button
                  type="button"
                  disabled={isCreatingTakeaway}
                  onClick={() => setQuickAddPromptItem(null)}
                  className="flex min-h-[38px] w-full items-center justify-center rounded-lg text-xs font-medium text-[#737780] hover:text-[#202124]"
                >
                  Cancel
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
