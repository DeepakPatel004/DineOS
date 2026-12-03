import React, {useEffect, useMemo, useRef, useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {
  AlertCircle,
  CheckCircle2,
  ChefHat,
  Clock,
  Flame,
  History,
  RefreshCw,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {liveApi} from '@/src/features/operations/services/live-api';
import type {KitchenTicket, StaffUser} from '@/src/features/operations/types/operations.types';
import {formatElapsedMinutes} from '@/src/utils/format';

function playKitchenChime() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as {webkitAudioContext?: typeof AudioContext}).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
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
  const [ticketErrors, setTicketErrors] = useState<Record<string, string>>({});
  const [busyTicketIds, setBusyTicketIds] = useState<Record<string, boolean>>({});
  const [viewMode, setViewMode] = useState<'QUEUE' | 'HISTORY'>('QUEUE');
  const [soundEnabled, setSoundEnabled] = useState(true);
  const seenKotIdsRef = useRef<Set<string> | null>(null);

  // 5-second KDS live age & queue polling tick (Part C.1 & E of PDF)
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 5000);
    return () => window.clearInterval(id);
  }, []);

  const ticketsQuery = useQuery({
    queryKey: ['kitchen-tickets', outletId],
    queryFn: () => liveApi.listKitchenTickets(outletId),
    enabled: Boolean(outletId),
    refetchInterval: 5000,
    staleTime: 4000,
  });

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
        playKitchenChime();
      }
    }
    seenKotIdsRef.current = currentNewIds;
  }, [ticketsQuery.data, newTickets, soundEnabled]);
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
      await ticketsQuery.refetch();
      onMutated();
      onNotify({
        title: `${kot.kotNumber} moved to Preparing`,
        description: 'Kitchen preparation started and ingredient stock deducted atomically.',
        tone: 'success',
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Stock check failed.';
      setTicketErrors((prev) => ({...prev, [kot.id]: message}));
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
      await ticketsQuery.refetch();
      onMutated();
      onNotify({
        title: `${kot.kotNumber} marked Ready`,
        description: `${kot.tableNumber ? `Table ${kot.tableNumber}` : 'Takeaway'} notified for pickup.`,
        tone: 'success',
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Invalid KOT state.';
      setTicketErrors((prev) => ({...prev, [kot.id]: message}));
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

    return (
      <article
        key={kot.id}
        className={`dine-animate-in rounded-xl border bg-white p-4 shadow-2xs transition-shadow hover:shadow-xs ${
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

        {/* Atomic Stock Shortage Error */}
        {inlineError && (
          <div className="mt-3 flex items-start gap-2 rounded-lg border border-[#F5C3B3] bg-[#FFF4F0] p-2.5 text-xs text-[#B84220]">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{inlineError}</span>
          </div>
        )}

        {/* Action Button */}
        <div className="mt-3.5 pt-1">
          {kot.status === 'NEW' && (
            <button
              type="button"
              disabled={Boolean(busyTicketIds[kot.id])}
              onClick={() => handleStartPreparing(kot)}
              className="flex min-h-[50px] w-full items-center justify-center gap-2 rounded-xl bg-[#E85D35] text-sm font-semibold text-white transition-all hover:bg-[#D44E28] active:scale-[0.98] disabled:opacity-60"
            >
              <Flame className="h-4 w-4" />
              {busyTicketIds[kot.id] ? 'Starting...' : 'Start Preparing'}
            </button>
          )}
          {kot.status === 'PREPARING' && (
            <button
              type="button"
              disabled={Boolean(busyTicketIds[kot.id])}
              onClick={() => handleMarkReady(kot)}
              className="flex min-h-[50px] w-full items-center justify-center gap-2 rounded-xl bg-[#1E8E5A] text-sm font-semibold text-white transition-all hover:bg-[#167347] active:scale-[0.98] disabled:opacity-60"
            >
              <CheckCircle2 className="h-4 w-4" />
              {busyTicketIds[kot.id] ? 'Marking Ready...' : 'Mark Ready'}
            </button>
          )}
          {kot.status === 'READY' && (
            <div className="flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-[#F4FBF7] text-xs font-semibold text-[#156D44]">
              <CheckCircle2 className="h-4 w-4" />
              Ready for Pickup
            </div>
          )}
        </div>
      </article>
    );
  };

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-[#F5F6F8]">
      {/* KDS Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5E7EB] bg-white px-4 py-2">
        <h1 className="font-[family-name:var(--font-display)] text-base font-bold tracking-[-0.02em] text-[#202124]">
          Kitchen · {outletName}
        </h1>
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
              void ticketsQuery.refetch();
            }}
            className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 text-xs font-medium text-[#202124] hover:bg-[#F5F6F8] disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${ticketsQuery.isFetching ? 'animate-spin' : ''}`} />
            {ticketsQuery.isFetching ? 'Syncing...' : 'Sync'}
          </button>
        </div>
      </div>

      {/* 3-Column Tablet KDS Board OR Completed/Cancelled History */}
      {viewMode === 'HISTORY' ? (
        <div className="min-h-0 flex-1 overflow-y-auto p-5 dine-scroll">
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
      <div className="grid min-h-0 flex-1 grid-cols-1 divide-y divide-[#E5E7EB] overflow-y-auto md:grid-cols-3 md:divide-x md:divide-y-0 md:overflow-hidden dine-scroll">
        {/* Column 1: NEW */}
        <section className="flex flex-col md:min-h-0">
          <div className="flex items-center justify-between border-b border-[#E5E7EB] bg-white px-3.5 py-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#C97A10]">
              <ChefHat className="h-4 w-4" />
              New
            </span>
            <span className="font-mono text-xs font-bold text-[#202124] tabular-nums">
              {newTickets.length}
            </span>
          </div>
          <div className="grid grid-cols-1 gap-2.5 p-3 sm:grid-cols-2 md:min-h-0 md:flex-1 md:grid-cols-1 md:content-start md:overflow-y-auto dine-scroll">
            {newTickets.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#D1D5DB] bg-white/70 p-6 text-center text-xs text-[#737780] sm:col-span-2 md:col-span-1">
                No new tickets
              </div>
            ) : (
              newTickets.map(renderTicketCard)
            )}
          </div>
        </section>

        {/* Column 2: PREPARING */}
        <section className="flex flex-col md:min-h-0">
          <div className="flex items-center justify-between border-b border-[#E5E7EB] bg-white px-3.5 py-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#E85D35]">
              <Flame className="h-4 w-4" />
              Preparing
            </span>
            <span className="font-mono text-xs font-bold text-[#202124] tabular-nums">
              {preparingTickets.length}
            </span>
          </div>
          <div className="grid grid-cols-1 gap-2.5 p-3 sm:grid-cols-2 md:min-h-0 md:flex-1 md:grid-cols-1 md:content-start md:overflow-y-auto dine-scroll">
            {preparingTickets.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#D1D5DB] bg-white/70 p-6 text-center text-xs text-[#737780] sm:col-span-2 md:col-span-1">
                None preparing
              </div>
            ) : (
              preparingTickets.map(renderTicketCard)
            )}
          </div>
        </section>

        {/* Column 3: READY */}
        <section className="flex flex-col md:min-h-0">
          <div className="flex items-center justify-between border-b border-[#E5E7EB] bg-white px-3.5 py-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#1E8E5A]">
              <CheckCircle2 className="h-4 w-4" />
              Ready
            </span>
            <span className="font-mono text-xs font-bold text-[#202124] tabular-nums">
              {readyTickets.length}
            </span>
          </div>
          <div className="grid grid-cols-1 gap-2.5 p-3 sm:grid-cols-2 md:min-h-0 md:flex-1 md:grid-cols-1 md:content-start md:overflow-y-auto dine-scroll">
            {readyTickets.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#D1D5DB] bg-white/70 p-6 text-center text-xs text-[#737780] sm:col-span-2 md:col-span-1">
                None ready
              </div>
            ) : (
              readyTickets.map(renderTicketCard)
            )}
          </div>
        </section>
      </div>
      )}
    </div>
  );
};
