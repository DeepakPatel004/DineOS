import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {useQuery, useQueryClient} from '@tanstack/react-query';
import {AnimatePresence, motion} from 'motion/react';
import {
  AlertCircle,
  AlertTriangle,
  Boxes,
  CheckCircle2,
  ChefHat,
  ChevronDown,
  ChevronUp,
  Clock,
  Flame,
  History,
  Package,
  RefreshCw,
  Search,
  UtensilsCrossed,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {liveApi} from '@/src/features/operations/services/live-api';
import type {
  KitchenPantryIngredient,
  KitchenTicket,
  StaffUser,
} from '@/src/features/operations/types/operations.types';
import {ApiError} from '@/src/services/api-client';
import {formatElapsedMinutes} from '@/src/utils/format';

interface StockShortageDetail {
  ingredientId: string;
  ingredientName: string;
  baseUnit: string;
  needed: number;
  available: number;
}

interface TicketFailureState {
  message: string;
  shortages?: StockShortageDetail[];
}

interface KitchenKdsScreenProps {
  outletId: string;
  outletName: string;
  currentUser: StaffUser;
  revision: number;
  onMutated: () => void;
  onNotify: (toast: {title: string; description?: string; tone: 'success' | 'info' | 'warning' | 'error'}) => void;
}

export const KitchenKdsScreen: React.FC<KitchenKdsScreenProps> = ({
  outletId,
  outletName,
  onMutated,
  onNotify,
}) => {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [ticketErrors, setTicketErrors] = useState<Record<string, TicketFailureState>>({});
  const [busyTicketIds, setBusyTicketIds] = useState<Record<string, boolean>>({});
  const [expandedRecipes, setExpandedRecipes] = useState<Record<string, boolean>>({});
  const [viewMode, setViewMode] = useState<'QUEUE' | 'HISTORY'>('QUEUE');
  const [historyWindow, setHistoryWindow] = useState<'TODAY' | 'LAST_7_DAYS' | 'LAST_30_DAYS'>('TODAY');
  const [compactStage, setCompactStage] = useState<'ALL' | 'NEW' | 'PREPARING' | 'READY'>('ALL');
  const [isPantryOpen, setIsPantryOpen] = useState(false);
  const [pantryTab, setPantryTab] = useState<'ingredients' | 'dishes'>('ingredients');
  const [pantrySearch, setPantrySearch] = useState('');
  const [onlyPantryLow, setOnlyPantryLow] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const seenKotIdsRef = useRef<Set<string> | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const queryClient = useQueryClient();

  const syncKitchenOperationalQueries = () => {
    void queryClient.invalidateQueries({queryKey: ['tables']});
    void queryClient.invalidateQueries({queryKey: ['floors']});
    void queryClient.invalidateQueries({queryKey: ['orders']});
    void queryClient.invalidateQueries({queryKey: ['order-detail']});
    void queryClient.invalidateQueries({queryKey: ['outlet-menu']});
    void queryClient.invalidateQueries({queryKey: ['inventory-ingredients']});
  };

  const playChime = useCallback(() => {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as {webkitAudioContext?: typeof AudioContext}).webkitAudioContext;
      if (!AudioCtx) return;
      if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
        audioCtxRef.current = new AudioCtx();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === 'suspended') {
        void ctx.resume();
      }
      const now = ctx.currentTime;
      const playTone = (freq: number, start: number, duration: number) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, start);
        gain.gain.setValueAtTime(0.001, start);
        gain.gain.exponentialRampToValueAtTime(0.12, start + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, start + duration);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + duration);
      };
      playTone(587.33, now, 0.16);
      playTone(880, now + 0.14, 0.24);
    } catch {
      // Ignore audio context autoplay restrictions cleanly
    }
  }, []);

  useEffect(() => {
    return () => {
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        void audioCtxRef.current.close().catch(() => undefined);
      }
    };
  }, []);

  // 5-second KDS live age & queue polling tick (Part C.1 & E of PDF)
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 5000);
    return () => window.clearInterval(id);
  }, []);

  const activeWindow = viewMode === 'QUEUE' ? 'LIVE' : historyWindow;

  const ticketsQuery = useQuery({
    queryKey: ['kitchen-tickets', outletId, activeWindow],
    queryFn: () => liveApi.listKitchenTickets(outletId, {window: activeWindow}),
    enabled: Boolean(outletId),
    refetchInterval: viewMode === 'QUEUE' ? 5000 : 15000,
    staleTime: 4000,
  });

  const pantryQuery = useQuery({
    queryKey: ['kitchen-pantry', outletId],
    queryFn: () => liveApi.getKitchenPantry(outletId),
    enabled: Boolean(outletId),
    refetchInterval: 8000,
    staleTime: 5000,
  });

  const pantryIngredientMap = useMemo(() => {
    const map = new Map<string, KitchenPantryIngredient>();
    for (const ing of pantryQuery.data?.ingredients ?? []) {
      map.set(ing.ingredientId, ing);
    }
    return map;
  }, [pantryQuery.data]);

  const pantryLowOrOutCount = useMemo(
    () => (pantryQuery.data?.ingredients ?? []).filter((i) => i.isLowStock || i.isOutOfStock).length,
    [pantryQuery.data],
  );

  const pantryOutCount = useMemo(
    () => (pantryQuery.data?.ingredients ?? []).filter((i) => i.isOutOfStock).length,
    [pantryQuery.data],
  );

  const filteredPantryIngredients = useMemo(() => {
    const q = pantrySearch.trim().toLowerCase();
    return (pantryQuery.data?.ingredients ?? []).filter((ing) => {
      if (onlyPantryLow && !ing.isLowStock && !ing.isOutOfStock) return false;
      if (q && !ing.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [pantryQuery.data, pantrySearch, onlyPantryLow]);

  const filteredPantryDishes = useMemo(() => {
    const q = pantrySearch.trim().toLowerCase();
    return (pantryQuery.data?.dishes ?? []).filter((d) => {
      if (onlyPantryLow && !d.isLowStock && !d.isOutOfStock) return false;
      if (q && !d.name.toLowerCase().includes(q) && !d.categoryName.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [pantryQuery.data, pantrySearch, onlyPantryLow]);

  const allOutletKots = useMemo(
    () => ticketsQuery.data ?? [],
    [ticketsQuery.data],
  );

  const outletKots = useMemo(
    () => allOutletKots.filter((k) => k.status !== 'CANCELLED'),
    [allOutletKots],
  );

  const newTickets = outletKots.filter((k) => k.status === 'NEW');
  const preparingTickets = outletKots.filter((k) => k.status === 'PREPARING');
  const readyTickets = outletKots.filter((k) => k.status === 'READY');

  useEffect(() => {
    if (!ticketsQuery.data) return;
    const currentNewIds = new Set(newTickets.map((t) => t.id));
    if (seenKotIdsRef.current !== null) {
      const hasArrival = newTickets.some((t) => !seenKotIdsRef.current!.has(t.id));
      if (hasArrival && soundEnabled) {
        playChime();
      }
    }
    seenKotIdsRef.current = currentNewIds;
  }, [ticketsQuery.data, newTickets, soundEnabled, playChime]);

  const activeAllDayItems = useMemo(() => {
    const tally = new Map<string, {name: string; qty: number}>();
    for (const kot of [...newTickets, ...preparingTickets]) {
      for (const line of kot.lines) {
        const activeQty = line.quantity - line.cancelledQuantity;
        if (activeQty <= 0) continue;
        const prev = tally.get(line.itemId);
        if (prev) {
          prev.qty += activeQty;
        } else {
          tally.set(line.itemId, {name: line.nameSnapshot, qty: activeQty});
        }
      }
    }
    return Array.from(tally.values()).sort((a, b) => b.qty - a.qty).slice(0, 8);
  }, [newTickets, preparingTickets]);
  const historyTickets = useMemo(
    () =>
      allOutletKots
        .filter((k) => k.status === 'READY' || k.status === 'CANCELLED')
        .sort(
          (a, b) =>
            new Date(b.readyAt ?? b.cancelledAt ?? b.createdAt).getTime() -
            new Date(a.readyAt ?? a.cancelledAt ?? a.createdAt).getTime(),
        ),
    [allOutletKots],
  );

  // Clear stale inline stock errors once background sync updates/removes/promotes the ticket
  useEffect(() => {
    setTicketErrors((prev) => {
      const next = {...prev};
      let changed = false;
      for (const id of Object.keys(next)) {
        const match = allOutletKots.find((k) => k.id === id);
        if (!match || match.status !== 'NEW') {
          delete next[id];
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [allOutletKots]);

  const handleStartPreparing = async (kot: KitchenTicket) => {
    if (busyTicketIds[kot.id]) return;
    setTicketErrors((prev) => {
      const copy = {...prev};
      delete copy[kot.id];
      return copy;
    });
    setBusyTicketIds((prev) => ({...prev, [kot.id]: true}));
    try {
      await liveApi.updateKitchenTicketStatus(kot.id, 'PREPARING');
      await Promise.all([ticketsQuery.refetch(), pantryQuery.refetch()]);
      syncKitchenOperationalQueries();
      onMutated();
      onNotify({
        title: `${kot.kotNumber} moved to Preparing`,
        description: 'Kitchen preparation started and ingredient stock deducted atomically.',
        tone: 'success',
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Stock check failed.';
      const rawDetails = err instanceof ApiError ? (err.details as {shortages?: StockShortageDetail[]} | undefined) : undefined;
      setTicketErrors((prev) => ({
        ...prev,
        [kot.id]: {
          message,
          shortages: Array.isArray(rawDetails?.shortages) ? rawDetails.shortages : undefined,
        },
      }));
      void ticketsQuery.refetch();
      onNotify({
        title: `Cannot start ${kot.kotNumber}`,
        description: message,
        tone: 'error',
      });
    } finally {
      setBusyTicketIds((prev) => ({...prev, [kot.id]: false}));
    }
  };

  const handleMarkReady = async (kot: KitchenTicket) => {
    if (busyTicketIds[kot.id]) return;
    setBusyTicketIds((prev) => ({...prev, [kot.id]: true}));
    try {
      await liveApi.updateKitchenTicketStatus(kot.id, 'READY');
      await Promise.all([ticketsQuery.refetch(), pantryQuery.refetch()]);
      syncKitchenOperationalQueries();
      onMutated();
      onNotify({
        title: `${kot.kotNumber} marked Ready`,
        description: `${kot.tableNumber ? `Table ${kot.tableNumber}` : 'Takeaway'} notified for pickup.`,
        tone: 'success',
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Invalid KOT state.';
      setTicketErrors((prev) => ({...prev, [kot.id]: {message}}));
      void ticketsQuery.refetch();
      onNotify({
        title: 'Transition rejected',
        description: message,
        tone: 'error',
      });
    } finally {
      setBusyTicketIds((prev) => ({...prev, [kot.id]: false}));
    }
  };

  const renderTicketCard = (kot: KitchenTicket) => {
    const ageMins = Math.floor((nowMs - new Date(kot.createdAt).getTime()) / 60000);
    const isUrgent = ageMins >= 20 && kot.status !== 'READY';
    const isWarn = ageMins >= 12 && !isUrgent && kot.status !== 'READY';
    const ageColorClass = isUrgent
      ? 'bg-[#FFF4F0] text-[#E85D35] border-[#F5C3B3]'
      : isWarn
        ? 'bg-[#FFF9ED] text-[#C97A10] border-[#F6D79A]'
        : 'bg-[#F5F6F8] text-[#737780] border-[#E5E7EB]';
    const inlineError = ticketErrors[kot.id];
    const hasRecipeInfo = kot.lines.some((l) => (l.quantity - l.cancelledQuantity) > 0 && l.recipeSnapshot.length > 0);
    const isRecipeExpanded = Boolean(expandedRecipes[kot.id]);

    // Pre-flight stock check for NEW tickets so Chefs see missing ingredients BEFORE tapping Start Preparing
    const preflightShortages: Array<{ingredientName: string; baseUnit: string; needed: number; onHand: number}> = [];
    if (kot.status === 'NEW' && pantryIngredientMap.size > 0) {
      const needByIng = new Map<string, {name: string; unit: string; needed: number}>();
      for (const line of kot.lines) {
        const activeQty = line.quantity - line.cancelledQuantity;
        if (activeQty <= 0) continue;
        for (const rs of line.recipeSnapshot) {
          const prev = needByIng.get(rs.ingredientId);
          const addQty = rs.quantityPerDish * activeQty;
          if (prev) {
            prev.needed += addQty;
          } else {
            needByIng.set(rs.ingredientId, {
              name: rs.ingredientName,
              unit: rs.baseUnit,
              needed: addQty,
            });
          }
        }
      }
      for (const [ingId, req] of needByIng.entries()) {
        const pantryIng = pantryIngredientMap.get(ingId);
        if (pantryIng && pantryIng.balance + 0.0001 < req.needed) {
          preflightShortages.push({
            ingredientName: req.name,
            baseUnit: req.unit,
            needed: Number(req.needed.toFixed(3)),
            onHand: pantryIng.balance,
          });
        }
      }
    }

    return (
      <motion.article
        key={kot.id}
        layout="position"
        initial={{opacity: 0, y: 10, scale: 0.985}}
        animate={{opacity: 1, y: 0, scale: 1}}
        exit={{opacity: 0, scale: 0.97}}
        transition={{duration: 0.18, ease: [0.16, 1, 0.3, 1]}}
        className={`rounded-xl border bg-white p-4 shadow-2xs transition-shadow hover:shadow-xs ${
          isUrgent
            ? 'border-[#F5C3B3] border-l-4 border-l-[#E85D35]'
            : isWarn
              ? 'border-[#F6D79A] border-l-4 border-l-[#C97A10]'
              : 'border-[#E5E7EB]'
        }`}
      >
        {/* Ticket Metadata Header — Strictly ZERO prices for Kitchen Staff! */}
        <div className="flex items-start justify-between gap-2 border-b border-[#ECEEF2] pb-2.5">
          <div>
            <div className="flex items-center gap-2">
              <span className="font-[family-name:var(--font-display)] text-base font-bold text-[#202124]">
                {kot.tableNumber ? `Table ${kot.tableNumber}` : 'Takeaway'}
              </span>
              {kot.floorName && (
                <span className="rounded bg-[#F5F6F8] px-1.5 py-0.5 text-[10px] font-medium text-[#52565E]">
                  {kot.floorName}
                </span>
              )}
              <span className="font-mono text-xs font-medium text-[#737780] tabular-nums">
                {kot.kotNumber}
              </span>
            </div>
            <div className="mt-0.5 text-[11px] text-[#737780]">
              {kot.orderNumber}
              {kot.customerLabel ? ` · ${kot.customerLabel}` : ''}
            </div>
          </div>

          <span className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-xs font-semibold tabular-nums ${ageColorClass}`}>
            <Clock className="h-3.5 w-3.5" />
            {formatElapsedMinutes(kot.createdAt, nowMs)}
          </span>
        </div>

        {/* Ticket Lines */}
        <ul className="mt-2.5 space-y-2">
          {kot.lines.map((line) => {
            const activeQty = line.quantity - line.cancelledQuantity;
            return (
              <li key={line.id} className="text-sm">
                <div className="flex items-baseline justify-between gap-2">
                  <span
                    className={`font-medium ${
                      activeQty === 0 ? 'text-[#9AA0A6] line-through' : 'text-[#202124]'
                    }`}
                  >
                    <span className="mr-1.5 font-mono font-bold text-[#E85D35] tabular-nums">
                      {activeQty}×
                    </span>
                    {line.nameSnapshot}
                  </span>
                  {line.cancelledQuantity > 0 && (
                    <span className="font-mono text-[11px] text-[#E85D35]">
                      -{line.cancelledQuantity}
                    </span>
                  )}
                </div>
                {line.notes && (
                  <p className="mt-0.5 text-xs font-medium text-[#C97A10]">
                    Note: {line.notes}
                  </p>
                )}
              </li>
            );
          })}
        </ul>

        {/* Expandable Recipe Ingredient Snapshot (Zero prices, scaled to active qty) */}
        {hasRecipeInfo && (
          <div className="mt-2.5 border-t border-dashed border-[#ECEEF2] pt-2">
            <button
              type="button"
              onClick={() =>
                setExpandedRecipes((prev) => ({...prev, [kot.id]: !prev[kot.id]}))
              }
              className="inline-flex min-h-[32px] items-center gap-1.5 rounded-md px-1.5 text-[11px] font-semibold text-[#737780] hover:bg-[#F5F6F8] hover:text-[#202124]"
            >
              <Package className="h-3.5 w-3.5" />
              <span>{kot.stockDeducted ? 'Deducted Ingredients' : 'Recipe Ingredients'}</span>
              {isRecipeExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            </button>
            {isRecipeExpanded && (
              <div className="mt-1.5 space-y-1 rounded-lg bg-[#F5F6F8] p-2.5 text-[11px] text-[#202124]">
                {kot.lines.map((line) => {
                  const activeQty = line.quantity - line.cancelledQuantity;
                  if (activeQty <= 0 || line.recipeSnapshot.length === 0) return null;
                  return (
                    <div key={line.id}>
                      <div className="font-semibold text-[#737780]">
                        {activeQty}× {line.nameSnapshot}
                      </div>
                      <div className="mt-0.5 flex flex-wrap gap-1.5">
                        {line.recipeSnapshot.map((rs) => {
                          const needAmt = Number((rs.quantityPerDish * activeQty).toFixed(3));
                          const pantryIng = pantryIngredientMap.get(rs.ingredientId);
                          const isShort = pantryIng ? pantryIng.balance < needAmt : false;
                          return (
                            <span
                              key={rs.ingredientId}
                              className={`rounded border px-1.5 py-0.5 font-mono text-[10px] tabular-nums ${
                                isShort
                                  ? 'border-[#F5C3B3] bg-[#FFF4F0] text-[#B84220] font-semibold'
                                  : 'border-[#E5E7EB] bg-white text-[#202124]'
                              }`}
                            >
                              {rs.ingredientName}: {needAmt} {rs.baseUnit}
                              {!kot.stockDeducted && pantryIng ? ` · ${pantryIng.balance} left` : ''}
                            </span>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Proactive Pre-Flight Stock Shortage Banner on NEW Ticket */}
        {!inlineError && preflightShortages.length > 0 && (
          <div className="mt-3 rounded-lg border border-[#F6D79A] bg-[#FFF9ED] p-2.5 text-xs text-[#925708]">
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#C97A10]" />
              <span className="font-semibold">Stock short — ask Admin to restock:</span>
            </div>
            <div className="mt-1.5 flex flex-wrap gap-1.5 pl-6">
              {preflightShortages.map((s) => (
                <span
                  key={s.ingredientName}
                  className="rounded border border-[#F6D79A] bg-white px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#925708] tabular-nums"
                >
                  {s.ingredientName}: need {s.needed} {s.baseUnit} · left {s.onHand} {s.baseUnit}
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Atomic Stock Shortage Error */}
        {inlineError && (
          <div className="mt-3 rounded-lg border border-[#F5C3B3] bg-[#FFF4F0] p-2.5 text-xs text-[#B84220]">
            <div className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span className="font-medium">{inlineError.message}</span>
            </div>
            {inlineError.shortages && inlineError.shortages.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5 pl-6">
                {inlineError.shortages.map((s) => (
                  <span
                    key={s.ingredientId}
                    className="rounded border border-[#F5C3B3] bg-white px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#B84220] tabular-nums"
                  >
                    {s.ingredientName}: need {s.needed} {s.baseUnit} · have {s.available} {s.baseUnit}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Action Button */}
        <div className="mt-3.5 pt-1">
          {kot.status === 'NEW' && (
            <motion.button
              type="button"
              whileTap={{scale: 0.98}}
              disabled={Boolean(busyTicketIds[kot.id])}
              onClick={() => handleStartPreparing(kot)}
              className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-[#E85D35] text-sm font-semibold text-white transition-colors hover:bg-[#D44E28] disabled:opacity-60"
            >
              <Flame className="h-4 w-4" />
              {busyTicketIds[kot.id]
                ? 'Starting...'
                : inlineError
                  ? 'Retry Start Preparing'
                  : 'Start Preparing'}
            </motion.button>
          )}
          {kot.status === 'PREPARING' && (
            <motion.button
              type="button"
              whileTap={{scale: 0.98}}
              disabled={Boolean(busyTicketIds[kot.id])}
              onClick={() => handleMarkReady(kot)}
              className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-[#1E8E5A] text-sm font-semibold text-white transition-colors hover:bg-[#167347] disabled:opacity-60"
            >
              <CheckCircle2 className="h-4 w-4" />
              {busyTicketIds[kot.id] ? 'Marking Ready...' : 'Mark Ready'}
            </motion.button>
          )}
          {kot.status === 'READY' && (
            <div className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl bg-[#F4FBF7] text-xs font-semibold text-[#156D44]">
              <CheckCircle2 className="h-4 w-4" />
              Ready for Pickup
            </div>
          )}
        </div>
      </motion.article>
    );
  };

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-[#F5F6F8]">
      {/* KDS Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5E7EB] bg-white px-4 py-2">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="font-[family-name:var(--font-display)] text-base font-bold tracking-[-0.02em] text-[#202124]">
            Kitchen · {outletName}
          </h1>
          {(() => {
            const delayedCount = [...newTickets, ...preparingTickets].filter(
              (k) => Math.floor((nowMs - new Date(k.createdAt).getTime()) / 60000) >= 12,
            ).length;
            return delayedCount > 0 ? (
              <span className="inline-flex items-center gap-1 rounded-md border border-[#F5C3B3] bg-[#FFF4F0] px-2 py-0.5 text-[11px] font-semibold text-[#B84220]">
                <Clock className="h-3 w-3" />
                {delayedCount} waiting 12m+
              </span>
            ) : null;
          })()}
        </div>
        <div className="flex items-center gap-2.5 text-xs text-[#737780]">
          <div className="inline-flex h-10 items-center rounded-lg border border-[#E5E7EB] bg-[#F5F6F8] p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('QUEUE')}
              className={`inline-flex h-full items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors ${
                viewMode === 'QUEUE'
                  ? 'bg-white text-[#202124] shadow-xs'
                  : 'text-[#737780] hover:text-[#202124]'
              }`}
            >
              <ChefHat className="h-3.5 w-3.5" />
              Live Queue ({newTickets.length + preparingTickets.length})
            </button>
            <button
              type="button"
              onClick={() => setViewMode('HISTORY')}
              className={`inline-flex h-full items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors ${
                viewMode === 'HISTORY'
                  ? 'bg-white text-[#202124] shadow-xs'
                  : 'text-[#737780] hover:text-[#202124]'
              }`}
            >
              <History className="h-3.5 w-3.5" />
              History ({historyTickets.length})
            </button>
          </div>
          <button
            type="button"
            onClick={() => setIsPantryOpen(true)}
            className={`inline-flex h-10 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors ${
              pantryOutCount > 0
                ? 'border-[#F5C3B3] bg-[#FFF4F0] text-[#B84220] hover:bg-[#FEE8E1]'
                : pantryLowOrOutCount > 0
                  ? 'border-[#F6D79A] bg-[#FFF9ED] text-[#925708] hover:bg-[#FDEFC7]'
                  : 'border-[#E5E7EB] bg-white text-[#202124] hover:bg-[#F5F6F8]'
            }`}
          >
            <Boxes className="h-3.5 w-3.5" />
            <span>Pantry</span>
            {pantryLowOrOutCount > 0 && (
              <span className="rounded bg-[#202124] px-1.5 py-0.2 font-mono text-[10px] font-bold text-white tabular-nums">
                {pantryOutCount > 0 ? `${pantryOutCount} out` : `${pantryLowOrOutCount} low`}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setSoundEnabled((prev) => !prev)}
            title={soundEnabled ? 'Mute new-ticket chime' : 'Enable new-ticket chime'}
            aria-label={soundEnabled ? 'Mute new-ticket chime' : 'Enable new-ticket chime'}
            className={`inline-flex h-10 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors ${
              soundEnabled
                ? 'border-[#B7E4CC] bg-[#F4FBF7] text-[#156D44]'
                : 'border-[#E5E7EB] bg-white text-[#737780]'
            }`}
          >
            {soundEnabled ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
            <span className="hidden sm:inline">{soundEnabled ? 'Sound On' : 'Muted'}</span>
          </button>
          <button
            type="button"
            disabled={ticketsQuery.isFetching}
            onClick={() => {
              setNowMs(Date.now());
              void Promise.all([ticketsQuery.refetch(), pantryQuery.refetch()]);
            }}
            className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 text-xs font-medium text-[#202124] hover:bg-[#F5F6F8] disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${ticketsQuery.isFetching ? 'animate-spin' : ''}`} />
            {ticketsQuery.isFetching ? 'Syncing...' : 'Sync'}
          </button>
        </div>
      </div>

      {/* All-Day Active Dish Tally Bar + Portrait Tablet Stage Filter */}
      {viewMode === 'QUEUE' && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5E7EB] bg-[#FAFAFB] px-4 py-1.5">
          {/* Portrait / Small Tablet Stage Tabs (< lg) */}
          <div className="flex items-center gap-1 overflow-x-auto lg:hidden dine-scroll">
            {(
              [
                {id: 'ALL', label: `All (${outletKots.length})`},
                {id: 'NEW', label: `New (${newTickets.length})`},
                {id: 'PREPARING', label: `Preparing (${preparingTickets.length})`},
                {id: 'READY', label: `Ready (${readyTickets.length})`},
              ] as const
            ).map((stage) => (
              <button
                key={stage.id}
                type="button"
                onClick={() => setCompactStage(stage.id)}
                className={`min-h-[36px] shrink-0 rounded-lg border px-2.5 text-xs font-semibold transition-colors ${
                  compactStage === stage.id
                    ? 'border-[#202124] bg-[#202124] text-white'
                    : 'border-[#E5E7EB] bg-white text-[#737780] hover:text-[#202124]'
                }`}
              >
                {stage.label}
              </button>
            ))}
          </div>

          {/* All-Day Active Kitchen Item Summary */}
          {activeAllDayItems.length > 0 && (
            <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto dine-scroll">
              <span className="shrink-0 text-[11px] font-semibold uppercase tracking-[0.04em] text-[#737780]">
                Queue:
              </span>
              {activeAllDayItems.map((entry) => (
                <span
                  key={entry.name}
                  className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[#E5E7EB] bg-white px-2 py-0.5 text-[11px] font-medium text-[#202124]"
                >
                  <span className="font-mono font-bold text-[#E85D35] tabular-nums">{entry.qty}×</span>
                  <span className="max-w-[140px] truncate">{entry.name}</span>
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 3-Column Tablet KDS Board OR Completed/Cancelled History */}
      {viewMode === 'HISTORY' ? (
        <div className="min-h-0 flex-1 overflow-y-auto p-5 dine-scroll">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex h-9 items-center rounded-lg border border-[#E5E7EB] bg-white p-0.5">
              {(
                [
                  {id: 'TODAY', label: 'Today'},
                  {id: 'LAST_7_DAYS', label: 'Last 7 Days'},
                  {id: 'LAST_30_DAYS', label: 'Last 30 Days'},
                ] as const
              ).map((win) => (
                <button
                  key={win.id}
                  type="button"
                  onClick={() => setHistoryWindow(win.id)}
                  className={`h-full rounded-md px-3 text-xs font-semibold transition-colors ${
                    historyWindow === win.id
                      ? 'bg-[#202124] text-white'
                      : 'text-[#737780] hover:text-[#202124]'
                  }`}
                >
                  {win.label}
                </button>
              ))}
            </div>
            <span className="text-[11px] text-[#737780]">
              Ready rail stays visible until bill payment & order close · Shift history keeps full timeline
            </span>
          </div>
          {historyTickets.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#D1D5DB] bg-white p-10 text-center text-sm text-[#737780]">
              No completed or cancelled tickets in this shift yet.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
              {historyTickets.map((kot) => (
                <article
                  key={kot.id}
                  className="rounded-xl border border-[#E5E7EB] bg-white p-4"
                >
                  <div className="flex items-start justify-between gap-2 border-b border-[#ECEEF2] pb-2.5">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-[family-name:var(--font-display)] text-sm font-bold text-[#202124]">
                          {kot.tableNumber ? `Table ${kot.tableNumber}` : 'Takeaway'}
                        </span>
                        {kot.floorName && (
                          <span className="rounded bg-[#F5F6F8] px-1.5 py-0.5 text-[10px] font-medium text-[#52565E]">
                            {kot.floorName}
                          </span>
                        )}
                        <span className="font-mono text-xs text-[#737780]">{kot.kotNumber}</span>
                      </div>
                      <div className="mt-0.5 text-[11px] text-[#737780]">
                        {kot.orderNumber} · Sent {formatElapsedMinutes(kot.createdAt, nowMs)} ago
                      </div>
                    </div>
                    <span
                      className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                        kot.status === 'READY'
                          ? 'border-[#B7E4CC] bg-[#F4FBF7] text-[#156D44]'
                          : 'border-[#F5C3B3] bg-[#FFF4F0] text-[#B84220]'
                      }`}
                    >
                      {kot.status === 'READY' ? 'Ready' : 'Cancelled'}
                    </span>
                  </div>
                  <ul className="mt-2.5 space-y-1.5 text-xs">
                    {kot.lines.map((line) => {
                      const activeQty = line.quantity - line.cancelledQuantity;
                      return (
                        <li key={line.id} className="flex items-baseline justify-between gap-2">
                          <span className={activeQty === 0 ? 'text-[#9AA0A6] line-through' : 'font-medium text-[#202124]'}>
                            <span className="mr-1.5 font-mono font-bold text-[#202124]">
                              {line.quantity}×
                            </span>
                            {line.nameSnapshot}
                          </span>
                          {line.cancelledQuantity > 0 && (
                            <span className="font-mono text-[11px] text-[#E85D35]">
                              -{line.cancelledQuantity} cancelled
                            </span>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </article>
              ))}
            </div>
          )}
        </div>
      ) : (
      <div className="grid min-h-0 flex-1 grid-cols-1 divide-y divide-[#E5E7EB] overflow-y-auto lg:grid-cols-3 lg:divide-x lg:divide-y-0 lg:overflow-hidden dine-scroll">
        {/* Column 1: NEW */}
        <section className={`${compactStage === 'ALL' || compactStage === 'NEW' ? 'flex' : 'hidden lg:flex'} flex-col lg:min-h-0`}>
          <div className="flex items-center justify-between border-b border-[#E5E7EB] bg-white px-3.5 py-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#C97A10]">
              <ChefHat className="h-4 w-4" />
              New
            </span>
            <span className="font-mono text-xs font-bold text-[#202124] tabular-nums">
              {newTickets.length}
            </span>
          </div>
          <div className="grid grid-cols-1 gap-2.5 p-3 sm:grid-cols-2 lg:min-h-0 lg:flex-1 lg:grid-cols-1 lg:content-start lg:overflow-y-auto dine-scroll">
            <AnimatePresence initial={false}>
              {newTickets.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#D1D5DB] bg-white/70 p-6 text-center text-xs text-[#737780] sm:col-span-2 lg:col-span-1">
                  No new tickets
                </div>
              ) : (
                newTickets.map(renderTicketCard)
              )}
            </AnimatePresence>
          </div>
        </section>

        {/* Column 2: PREPARING */}
        <section className={`${compactStage === 'ALL' || compactStage === 'PREPARING' ? 'flex' : 'hidden lg:flex'} flex-col lg:min-h-0`}>
          <div className="flex items-center justify-between border-b border-[#E5E7EB] bg-white px-3.5 py-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#E85D35]">
              <Flame className="h-4 w-4" />
              Preparing
            </span>
            <span className="font-mono text-xs font-bold text-[#202124] tabular-nums">
              {preparingTickets.length}
            </span>
          </div>
          <div className="grid grid-cols-1 gap-2.5 p-3 sm:grid-cols-2 lg:min-h-0 lg:flex-1 lg:grid-cols-1 lg:content-start lg:overflow-y-auto dine-scroll">
            <AnimatePresence initial={false}>
              {preparingTickets.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#D1D5DB] bg-white/70 p-6 text-center text-xs text-[#737780] sm:col-span-2 lg:col-span-1">
                  None preparing
                </div>
              ) : (
                preparingTickets.map(renderTicketCard)
              )}
            </AnimatePresence>
          </div>
        </section>

        {/* Column 3: READY */}
        <section className={`${compactStage === 'ALL' || compactStage === 'READY' ? 'flex' : 'hidden lg:flex'} flex-col lg:min-h-0`}>
          <div className="flex items-center justify-between border-b border-[#E5E7EB] bg-white px-3.5 py-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#1E8E5A]">
              <CheckCircle2 className="h-4 w-4" />
              Ready
            </span>
            <span className="font-mono text-xs font-bold text-[#202124] tabular-nums">
              {readyTickets.length}
            </span>
          </div>
          <div className="grid grid-cols-1 gap-2.5 p-3 sm:grid-cols-2 lg:min-h-0 lg:flex-1 lg:grid-cols-1 lg:content-start lg:overflow-y-auto dine-scroll">
            <AnimatePresence initial={false}>
              {readyTickets.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#D1D5DB] bg-white/70 p-6 text-center text-xs text-[#737780] sm:col-span-2 lg:col-span-1">
                  None ready
                </div>
              ) : (
                readyTickets.map(renderTicketCard)
              )}
            </AnimatePresence>
          </div>
        </section>
      </div>
      )}

      {/* Kitchen Pantry & Dish Prep Capacity Slide-Over Drawer (Strictly ZERO prices) */}
      <AnimatePresence>
        {isPantryOpen && (
          <motion.div
            key="kitchen-pantry-backdrop"
            initial={{opacity: 0}}
            animate={{opacity: 1}}
            exit={{opacity: 0}}
            transition={{duration: 0.16}}
            className="fixed inset-0 z-50 flex justify-end bg-[#202124]/40"
            role="dialog"
            aria-modal="true"
            aria-label="Kitchen pantry and dish recipe capacity"
            onClick={() => setIsPantryOpen(false)}
          >
            <motion.aside
              key="kitchen-pantry-drawer"
              initial={{x: 40, opacity: 0.92}}
              animate={{x: 0, opacity: 1}}
              exit={{x: 40, opacity: 0}}
              transition={{duration: 0.18, ease: [0.16, 1, 0.3, 1]}}
              onClick={(e) => e.stopPropagation()}
              className="flex h-full w-full max-w-[460px] flex-col border-l border-[#E5E7EB] bg-white shadow-2xl"
            >
              <div className="flex items-start justify-between gap-2 border-b border-[#E5E7EB] px-5 py-4">
                <div>
                  <h2 className="font-[family-name:var(--font-display)] text-base font-bold text-[#202124]">
                    Kitchen Pantry · {outletName}
                  </h2>
                  <p className="mt-0.5 text-xs text-[#737780]">
                    Live ingredient balances, queued demand, and portion capacity per dish.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsPantryOpen(false)}
                  aria-label="Close kitchen pantry"
                  className="flex h-10 w-10 items-center justify-center rounded-lg text-[#737780] hover:bg-[#F5F6F8] hover:text-[#202124]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="space-y-2.5 border-b border-[#E5E7EB] bg-[#F5F6F8] px-4 py-3">
                <div className="grid grid-cols-2 gap-1 rounded-lg border border-[#E5E7EB] bg-white p-0.5">
                  <button
                    type="button"
                    onClick={() => setPantryTab('ingredients')}
                    className={`inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-md text-xs font-semibold transition-colors ${
                      pantryTab === 'ingredients'
                        ? 'bg-[#202124] text-white'
                        : 'text-[#737780] hover:text-[#202124]'
                    }`}
                  >
                    <Boxes className="h-3.5 w-3.5" />
                    Ingredients ({pantryQuery.data?.ingredients.length ?? 0})
                  </button>
                  <button
                    type="button"
                    onClick={() => setPantryTab('dishes')}
                    className={`inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-md text-xs font-semibold transition-colors ${
                      pantryTab === 'dishes'
                        ? 'bg-[#202124] text-white'
                        : 'text-[#737780] hover:text-[#202124]'
                    }`}
                  >
                    <UtensilsCrossed className="h-3.5 w-3.5" />
                    Dishes &amp; Recipes ({pantryQuery.data?.dishes.length ?? 0})
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#9AA0A6]" />
                    <input
                      type="text"
                      value={pantrySearch}
                      onChange={(e) => setPantrySearch(e.target.value)}
                      placeholder={
                        pantryTab === 'ingredients'
                          ? 'Search ingredient...'
                          : 'Search dish or category...'
                      }
                      className="h-9 w-full rounded-lg border border-[#E5E7EB] bg-white pl-8 pr-3 text-xs text-[#202124] focus:border-[#E85D35] focus:outline-none"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setOnlyPantryLow((p) => !p)}
                    className={`inline-flex h-9 items-center gap-1 rounded-lg border px-2.5 text-xs font-semibold ${
                      onlyPantryLow
                        ? 'border-[#F5C3B3] bg-[#FFF4F0] text-[#B84220]'
                        : 'border-[#E5E7EB] bg-white text-[#737780] hover:text-[#202124]'
                    }`}
                  >
                    <AlertTriangle className="h-3.5 w-3.5" />
                    <span>Low / Out</span>
                  </button>
                </div>
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto p-4 dine-scroll">
                {pantryTab === 'ingredients' ? (
                  <div className="space-y-2.5">
                    {filteredPantryIngredients.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-[#D1D5DB] bg-[#F5F6F8] p-8 text-center text-xs text-[#737780]">
                        No ingredients match this filter.
                      </div>
                    ) : (
                      filteredPantryIngredients.map((ing) => (
                        <div
                          key={ing.ingredientId}
                          className={`rounded-xl border p-3.5 ${
                            ing.isOutOfStock
                              ? 'border-[#F5C3B3] bg-[#FFF4F0]/60'
                              : ing.isLowStock
                                ? 'border-[#F6D79A] bg-[#FFF9ED]/60'
                                : 'border-[#E5E7EB] bg-white'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="text-sm font-bold text-[#202124]">{ing.name}</div>
                              <div className="mt-0.5 font-mono text-[11px] text-[#737780] tabular-nums">
                                Alert at {ing.lowStockThreshold} {ing.baseUnit}
                                {ing.promisedInNewKots > 0 && (
                                  <span className="ml-2 text-[#C97A10]">
                                    · {ing.promisedInNewKots} {ing.baseUnit} queued
                                  </span>
                                )}
                              </div>
                            </div>
                            <span
                              className={`shrink-0 rounded-md border px-2 py-0.5 font-mono text-xs font-bold tabular-nums ${
                                ing.isOutOfStock
                                  ? 'border-[#F5C3B3] bg-white text-[#B84220]'
                                  : ing.isLowStock
                                    ? 'border-[#F6D79A] bg-white text-[#B96C08]'
                                    : 'border-[#B7E4CC] bg-[#F4FBF7] text-[#156D44]'
                              }`}
                            >
                              {ing.availableAfterQueue} {ing.baseUnit} free
                            </span>
                          </div>
                          {ing.promisedInNewKots > 0 && (
                            <div className="mt-1 text-[11px] text-[#737780]">
                              On hand before queue:{' '}
                              <span className="font-mono font-semibold text-[#202124]">
                                {ing.balance} {ing.baseUnit}
                              </span>
                            </div>
                          )}
                          {ing.usedInDishes.length > 0 && (
                            <div className="mt-2 flex flex-wrap gap-1">
                              {ing.usedInDishes.map((d) => (
                                <span
                                  key={d.menuItemId}
                                  className="rounded border border-[#ECEEF2] bg-[#F5F6F8] px-1.5 py-0.5 text-[10px] text-[#737780]"
                                >
                                  {d.name}: {d.quantityPerUnit} {ing.baseUnit}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {filteredPantryDishes.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-[#D1D5DB] bg-[#F5F6F8] p-8 text-center text-xs text-[#737780]">
                        No dishes match this filter.
                      </div>
                    ) : (
                      filteredPantryDishes.map((dish) => (
                        <div
                          key={dish.menuItemId}
                          className={`rounded-xl border p-3.5 ${
                            dish.isOutOfStock
                              ? 'border-[#F5C3B3] bg-[#FFF4F0]/55'
                              : dish.isLowStock
                                ? 'border-[#F6D79A] bg-[#FFF9ED]/55'
                                : 'border-[#E5E7EB] bg-white'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="text-sm font-bold text-[#202124]">{dish.name}</div>
                              <div className="text-[11px] text-[#737780]">{dish.categoryName}</div>
                            </div>
                            <span
                              className={`shrink-0 rounded-md border px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums ${
                                dish.maxPortionsAfterQueue === null
                                  ? 'border-[#E5E7EB] bg-[#F5F6F8] text-[#737780]'
                                  : dish.maxPortionsAfterQueue === 0
                                    ? 'border-[#F5C3B3] bg-white text-[#B84220]'
                                    : dish.isLowStock
                                      ? 'border-[#F6D79A] bg-white text-[#B96C08]'
                                      : 'border-[#B7E4CC] bg-[#F4FBF7] text-[#156D44]'
                              }`}
                            >
                              {dish.maxPortionsAfterQueue === null
                                ? 'No recipe'
                                : `${dish.maxPortionsAfterQueue} portions`}
                            </span>
                          </div>
                          {dish.components.length > 0 && (
                            <div className="mt-2 space-y-1 border-t border-[#ECEEF2] pt-2">
                              {dish.components.map((comp) => (
                                <div
                                  key={comp.ingredientId}
                                  className="flex items-center justify-between text-[11px]"
                                >
                                  <span className="text-[#202124]">{comp.ingredientName}</span>
                                  <span className="font-mono text-[#737780] tabular-nums">
                                    Needs{' '}
                                    <strong className="text-[#202124]">
                                      {comp.quantityPerUnit} {comp.baseUnit}
                                    </strong>{' '}
                                    · Free {comp.availableAfterQueue} {comp.baseUnit}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
            </motion.aside>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
