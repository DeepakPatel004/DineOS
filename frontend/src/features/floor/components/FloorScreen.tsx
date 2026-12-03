import React, {useEffect, useMemo, useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {
  Building2,
  List,
  Map,
  Minus,
  Plus,
  RefreshCw,
  Search,
  ShoppingBag,
  Users,
  X,
} from 'lucide-react';
import {EmptyState, ErrorState, LoadingState} from '@/src/components/ui/StateViews';
import {liveApi} from '@/src/features/operations/services/live-api';
import {ApiError} from '@/src/services/api-client';
import {computeFloorCounts} from '../hooks/useFloorData';
import type {
  DataSourceMode,
  FloorTable,
  FloorViewMode,
  FloorZone,
  Outlet,
  StatePreviewOverride,
  StatusFilter,
  TableShape,
  TakeawayOrderResult,
} from '../types/floor.types';
import {AdminTableLayoutPanel, type TableDraftPreview} from './AdminTableLayoutPanel';
import {FloorSelector} from './FloorSelector';
import {NewTakeawayDrawer} from './NewTakeawayDrawer';
import {SelectedTablePanel} from './SelectedTablePanel';
import {StatusSummary} from './StatusSummary';
import {TableLayout} from './TableLayout';
import {TableListView} from './TableListView';

interface FloorScreenProps {
  outlet: Outlet | null;
  outlets?: Outlet[];
  onSelectOutlet?: (outletId: string) => void;
  floors: FloorZone[];
  selectedFloorId: string;
  onSelectFloor: (floorId: string) => void;
  tables: FloorTable[];
  isLoading: boolean;
  isFetching: boolean;
  error: Error | null;
  onRetry: () => void;
  selectedTableId: string | null;
  onSelectTable: (tableId: string | null) => void;
  dataSourceMode: DataSourceMode;
  onSwitchToDemoMode: () => void;
  statePreview: StatePreviewOverride;
  onClearStatePreview: () => void;
  isLayoutAdminMode?: boolean;
  onAddFloor?: (payload: {name: string; initialTables: number}) => void;
  onRenameFloor?: (payload: {floorId: string; name: string}) => void;
  onRemoveFloor?: (floorId: string) => void;
  onUpdateTableLayout?: (payload: {
    tableId: string;
    tableNumber: string;
    capacity: number;
    shape: TableShape;
  }) => void;
  onMoveTable?: (payload: {tableId: string; x: number; y: number}) => void;
  onAddTable?: (payload: {
    floorId: string;
    tableNumber: string;
    capacity: number;
    shape: TableShape;
  }) => Promise<boolean> | void;
  onRemoveTable?: (tableId: string) => void;
  onSetFloorTableCount?: (payload: {floorId: string; targetCount: number}) => void;
  isStartingOrder: boolean;
  isRequestingBill: boolean;
  isCreatingTakeaway: boolean;
  recentTakeaways: TakeawayOrderResult[];
  onStartOrder: (payload: {tableId: string; guestCount: number; notes?: string}) => void;
  onRequestBill: (payload: {tableId: string; orderId: string}) => void;
  onCreateTakeaway: (payload: {customerLabel: string; phone?: string; notes?: string}) => Promise<boolean | void> | void;
  onContinueOrder: (table: FloorTable, intent: 'view' | 'add' | 'bill') => void;
}

export const FloorScreen: React.FC<FloorScreenProps> = ({
  outlet,
  outlets = [],
  onSelectOutlet,
  floors,
  selectedFloorId,
  onSelectFloor,
  tables,
  isLoading,
  isFetching,
  error,
  onRetry,
  selectedTableId,
  onSelectTable,
  dataSourceMode,
  onSwitchToDemoMode,
  statePreview,
  onClearStatePreview,
  isLayoutAdminMode = false,
  onAddFloor,
  onRenameFloor,
  onRemoveFloor,
  onUpdateTableLayout,
  onMoveTable,
  onAddTable,
  onRemoveTable,
  onSetFloorTableCount,
  isStartingOrder,
  isRequestingBill,
  isCreatingTakeaway,
  recentTakeaways,
  onStartOrder,
  onRequestBill,
  onCreateTakeaway,
  onContinueOrder,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [viewMode, setViewMode] = useState<FloorViewMode>('map');
  const [isTakeawayOpen, setIsTakeawayOpen] = useState(false);
  const [isAddingTable, setIsAddingTable] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Dynamic Floor / Room modal state (Admin only)
  const [floorModalMode, setFloorModalMode] = useState<'add' | 'rename' | null>(null);
  const [editingFloorTarget, setEditingFloorTarget] = useState<FloorZone | null>(null);
  const [floorNameDraft, setFloorNameDraft] = useState('');
  const [floorInitialTables, setFloorInitialTables] = useState(4);
  const [draftTablePreview, setDraftTablePreview] = useState<TableDraftPreview | null>(null);

  useEffect(() => {
    setDraftTablePreview(null);
  }, [selectedFloorId, outlet?.id]);

  const allOutletTablesQuery = useQuery({
    queryKey: ['tables', outlet?.id ?? '', 'all-outlet'],
    queryFn: () => liveApi.listAllOutletTables(outlet!.id),
    enabled: Boolean(isLayoutAdminMode && outlet?.id),
    staleTime: 10_000,
  });

  // Tick elapsed timers once every 30s without unnecessary re-renders
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  const activeFloor = useMemo(
    () => floors.find((f) => f.id === selectedFloorId) ?? floors[0] ?? null,
    [floors, selectedFloorId],
  );

  const effectiveTables = useMemo(() => {
    const base = statePreview === 'empty' ? [] : tables;
    if (!isLayoutAdminMode || !draftTablePreview) return base;

    if (draftTablePreview.mode === 'create' && activeFloor && outlet) {
      const previewTable: FloorTable = {
        id: '__draft_create__',
        outletId: outlet.id,
        floorId: activeFloor.id,
        tableNumber: draftTablePreview.tableNumber,
        capacity: draftTablePreview.capacity,
        shape: draftTablePreview.shape,
        x: draftTablePreview.x ?? 140,
        y: draftTablePreview.y ?? 140,
        width: draftTablePreview.width,
        height: draftTablePreview.height,
        derivedStatus: 'AVAILABLE',
        activeOrder: null,
      };
      return [...base, previewTable];
    }

    return base.map((t) =>
      t.id === draftTablePreview.tableId
        ? {
            ...t,
            tableNumber: draftTablePreview.tableNumber,
            capacity: draftTablePreview.capacity,
            shape: draftTablePreview.shape,
            width: draftTablePreview.width,
            height: draftTablePreview.height,
          }
        : t,
    );
  }, [statePreview, tables, isLayoutAdminMode, draftTablePreview, activeFloor, outlet]);
  const counts = useMemo(() => computeFloorCounts(effectiveTables), [effectiveTables]);

  const filteredTables = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return effectiveTables.filter((table) => {
      if (!isLayoutAdminMode && statusFilter !== 'ALL' && table.derivedStatus !== statusFilter) {
        return false;
      }
      if (!query) return true;
      const matchesNumber = table.tableNumber.toLowerCase().includes(query);
      if (isLayoutAdminMode) return matchesNumber;
      const matchesOrder = table.activeOrder?.orderNumber.toLowerCase().includes(query) ?? false;
      const matchesServer = table.activeOrder?.serverName.toLowerCase().includes(query) ?? false;
      return matchesNumber || matchesOrder || matchesServer;
    });
  }, [effectiveTables, searchQuery, statusFilter, isLayoutAdminMode]);

  const matchingTableIds = useMemo(() => {
    const filtering =
      searchQuery.trim().length > 0 || (!isLayoutAdminMode && statusFilter !== 'ALL');
    return filtering ? new Set(filteredTables.map((t) => t.id)) : undefined;
  }, [filteredTables, searchQuery, statusFilter, isLayoutAdminMode]);

  const selectedTable = useMemo(
    () => tables.find((t) => t.id === selectedTableId) ?? null,
    [tables, selectedTableId],
  );

  const showLoading = statePreview === 'loading' || isLoading;
  const showError = statePreview === 'error' || Boolean(error);
  const effectiveError =
    statePreview === 'error'
      ? new ApiError({
          message: 'Could not load the floor plan right now. Please try again.',
          code: 'LOAD_ERROR',
        })
      : error;

  const hasActiveFilters = searchQuery.trim().length > 0 || statusFilter !== 'ALL';

  const handleClearFilters = () => {
    setSearchQuery('');
    setStatusFilter('ALL');
  };

  const handleSubmitFloorModal = (e: React.FormEvent) => {
    e.preventDefault();
    if (!floorNameDraft.trim()) return;
    if (floorModalMode === 'add') {
      onAddFloor?.({name: floorNameDraft.trim(), initialTables: floorInitialTables});
    } else if (floorModalMode === 'rename' && editingFloorTarget) {
      onRenameFloor?.({floorId: editingFloorTarget.id, name: floorNameDraft.trim()});
    }
    setFloorModalMode(null);
    setEditingFloorTarget(null);
    setFloorNameDraft('');
  };

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-white">
      {/* Floor Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5E7EB] bg-white px-4 py-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
          <h1 className="font-[family-name:var(--font-display)] text-base font-bold leading-tight tracking-[-0.02em] text-[#202124] whitespace-nowrap">
            {isLayoutAdminMode ? 'Floor Layout' : 'Floor'}
          </h1>

          {/* Prominent Restaurant Selector for Brand Admin */}
          {isLayoutAdminMode && outlets.length > 0 && onSelectOutlet && (
            <div
              role="group"
              aria-label="Select restaurant for floor layout"
              className="inline-flex h-11 max-w-full items-center gap-0.5 overflow-x-auto rounded-lg border border-[#E5E7EB] bg-[#F5F6F8] p-1 dine-scroll"
            >
              <span className="flex items-center pl-2 pr-1 text-[#E85D35]">
                <Building2 className="h-4 w-4" />
              </span>
              {outlets.map((o) => {
                const isSelected = o.id === outlet?.id;
                return (
                  <button
                    key={o.id}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => {
                      onSelectOutlet(o.id);
                      onSelectTable(null);
                      setIsAddingTable(false);
                    }}
                    className={`flex h-full items-center gap-1.5 rounded-md px-3.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                      isSelected
                        ? 'bg-[#202124] text-white shadow-xs'
                        : 'text-[#737780] hover:bg-white/70 hover:text-[#202124]'
                    }`}
                  >
                    <span>{o.name}</span>
                  </button>
                );
              })}
            </div>
          )}

          {floors.length > 0 && (
            <FloorSelector
              floors={floors}
              selectedFloorId={selectedFloorId}
              onSelectFloor={(id) => {
                onSelectFloor(id);
                onSelectTable(null);
                setIsAddingTable(false);
              }}
              canManageFloors={isLayoutAdminMode}
              onOpenAddFloor={() => {
                setFloorModalMode('add');
                setEditingFloorTarget(null);
                setFloorNameDraft('');
                setFloorInitialTables(4);
              }}
              onRenameFloor={(floor) => {
                setFloorModalMode('rename');
                setEditingFloorTarget(floor);
                setFloorNameDraft(floor.name);
              }}
              onDeleteFloor={(floor) => {
                onRemoveFloor?.(floor.id);
              }}
            />
          )}
        </div>

        {/* Right Controls: Search + Grid/List Toggle + Refresh + Primary CTA */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Search Table */}
          <div className="relative w-[160px] sm:w-[190px] xl:w-[220px]">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9AA0A6]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search table"
              aria-label="Search table"
              className="h-10 w-full rounded-lg border border-[#E5E7EB] bg-[#F5F6F8] pl-9 pr-8 text-xs text-[#202124] placeholder:text-[#9AA0A6] transition-colors focus:border-[#E85D35] focus:bg-white focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded text-[#737780] hover:text-[#202124]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* Floor Plan / List Toggle */}
          <div
            role="group"
            aria-label="Floor view mode"
            className="inline-flex h-10 items-center rounded-lg border border-[#E5E7EB] bg-[#F5F6F8] p-0.5"
          >
            <button
              type="button"
              onClick={() => setViewMode('map')}
              aria-pressed={viewMode === 'map'}
              title="Floor plan view"
              className={`flex h-full items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
                viewMode === 'map'
                  ? 'bg-white text-[#202124] shadow-xs'
                  : 'text-[#737780] hover:text-[#202124]'
              }`}
            >
              <Map className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Floor Plan</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              aria-pressed={viewMode === 'list'}
              title="Compact table list view"
              className={`flex h-full items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
                viewMode === 'list'
                  ? 'bg-white text-[#202124] shadow-xs'
                  : 'text-[#737780] hover:text-[#202124]'
              }`}
            >
              <List className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">List</span>
            </button>
          </div>

          {/* Refresh Table Data */}
          <button
            type="button"
            onClick={onRetry}
            disabled={isFetching}
            aria-label="Refresh floor table data"
            title="Refresh floor data"
            className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#E5E7EB] bg-white text-[#202124] transition-colors hover:bg-[#F5F6F8] disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-[#E85D35]"
          >
            <RefreshCw className={`h-4 w-4 ${isFetching ? 'animate-spin text-[#E85D35]' : ''}`} />
          </button>

          {/* Primary CTA: Add Table (Admin) vs New Takeaway (Outlet Staff) */}
          {isLayoutAdminMode ? (
            <button
              type="button"
              onClick={() => {
                onSelectTable(null);
                setIsAddingTable(true);
              }}
              className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#E85D35] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#D44E28] whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E85D35]"
            >
              <Plus className="h-4 w-4" />
              <span>Add Table</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setIsTakeawayOpen(true)}
              className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#E85D35] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#D44E28] whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E85D35]"
            >
              <ShoppingBag className="h-4 w-4" />
              <span>Takeaway</span>
            </button>
          )}
        </div>
      </div>

      {/* Compact Bar: Admin Table Count & Capacity Editor vs Outlet Staff Live Status Summary */}
      {isLayoutAdminMode ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5E7EB] bg-[#F5F6F8]/80 px-4 py-1.5">
          <div className="flex flex-wrap items-center gap-4">
            <div className="flex items-center gap-2.5">
              <span className="text-xs font-semibold text-[#202124]">Tables</span>
              <div className="inline-flex items-center gap-1 rounded-lg border border-[#E5E7EB] bg-white p-0.5">
                <button
                  type="button"
                  disabled={!activeFloor || tables.length <= 1}
                  onClick={() =>
                    activeFloor &&
                    onSetFloorTableCount?.({
                      floorId: activeFloor.id,
                      targetCount: tables.length - 1,
                    })
                  }
                  aria-label="Decrease number of tables"
                  className="flex h-9 w-9 items-center justify-center rounded-md text-[#202124] transition-colors hover:bg-[#F5F6F8] disabled:opacity-40"
                >
                  <Minus className="h-4 w-4" />
                </button>
                <span className="min-w-[36px] text-center font-mono text-sm font-bold text-[#202124] tabular-nums">
                  {tables.length}
                </span>
                <button
                  type="button"
                  disabled={!activeFloor || tables.length >= 24}
                  onClick={() =>
                    activeFloor &&
                    onSetFloorTableCount?.({
                      floorId: activeFloor.id,
                      targetCount: tables.length + 1,
                    })
                  }
                  aria-label="Increase number of tables"
                  className="flex h-9 w-9 items-center justify-center rounded-md text-[#202124] transition-colors hover:bg-[#F5F6F8] disabled:opacity-40"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>
            </div>

            <span className="h-4 w-px bg-[#D1D5DB]" aria-hidden="true" />

            <div className="inline-flex items-center gap-1.5 text-xs text-[#737780]">
              <Users className="h-4 w-4 text-[#737780]" />
              <span className="font-mono font-bold text-[#202124] tabular-nums">
                {counts.totalSeats} seats
              </span>
            </div>
          </div>

          <span className="hidden text-[11px] font-medium text-[#737780] md:inline">
            Drag tables to reposition · Tap to edit seats &amp; shape
          </span>
        </div>
      ) : (
        <StatusSummary
          counts={counts}
          activeFilter={statusFilter}
          onSelectFilter={setStatusFilter}
        />
      )}

      {/* Main Split Stage: Table Card Grid / List + Responsive Side Panel */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        <div className="relative min-w-0 flex-1 overflow-hidden">
          {showLoading ? (
            <LoadingState mode={viewMode} />
          ) : showError && effectiveError ? (
            <ErrorState
              title="Unable to load floor plan"
              message={effectiveError.message}
              onRetry={() => {
                if (statePreview === 'error') {
                  onClearStatePreview();
                } else {
                  onRetry();
                }
              }}
              secondaryActionLabel={dataSourceMode === 'live' ? 'Use Offline Mode' : undefined}
              onSecondaryAction={dataSourceMode === 'live' ? onSwitchToDemoMode : undefined}
            />
          ) : effectiveTables.length === 0 ? (
            <EmptyState
              title="No tables on this floor"
              description="Add tables to this dining area to begin seating guests."
              actionLabel="Refresh Floor"
              onAction={() => {
                if (statePreview === 'empty') {
                  onClearStatePreview();
                } else {
                  onRetry();
                }
              }}
            />
          ) : filteredTables.length === 0 && hasActiveFilters ? (
            <EmptyState
              title="No matching tables"
              description={`No tables match "${searchQuery || statusFilter.replace('_', ' ').toLowerCase()}" in ${activeFloor?.name ?? 'this area'}.`}
              actionLabel="Clear Filters"
              onAction={handleClearFilters}
            />
          ) : viewMode === 'map' ? (
            <TableLayout
              floor={activeFloor}
              tables={effectiveTables}
              matchingTableIds={matchingTableIds}
              selectedTableId={selectedTableId}
              isLayoutAdminMode={isLayoutAdminMode}
              onMoveTable={onMoveTable}
              onSelectTable={(tableId) => {
                setIsAddingTable(false);
                onSelectTable(tableId);
              }}
              nowMs={nowMs}
            />
          ) : (
            <TableListView
              tables={filteredTables}
              selectedTableId={selectedTableId}
              onSelectTable={(tableId) => {
                setIsAddingTable(false);
                onSelectTable(tableId);
              }}
              nowMs={nowMs}
              isLayoutAdminMode={isLayoutAdminMode}
            />
          )}
        </div>

        {/* Backdrop on portrait tablets when side panel is open */}
        {!showLoading &&
          !showError &&
          (selectedTable || (isLayoutAdminMode && isAddingTable)) && (
            <div
              onClick={() => {
                onSelectTable(null);
                setIsAddingTable(false);
              }}
              className="fixed inset-0 z-30 bg-[#202124]/25 lg:hidden"
              aria-hidden="true"
            />
          )}

        {/* Contextual Side Panel: Admin Layout Editor vs Outlet Staff Table Order Panel */}
        {!showLoading &&
          !showError &&
          (isLayoutAdminMode ? (
            (selectedTable || isAddingTable) && activeFloor ? (
              <AdminTableLayoutPanel
                mode={isAddingTable ? 'create' : 'edit'}
                table={selectedTable}
                allFloorTables={tables}
                allOutletTables={allOutletTablesQuery.data ?? tables}
                floors={floors}
                floorId={activeFloor.id}
                floorName={activeFloor.name}
                onDraftChange={setDraftTablePreview}
                onMoveTable={onMoveTable}
                onClose={() => {
                  setDraftTablePreview(null);
                  onSelectTable(null);
                  setIsAddingTable(false);
                }}
                onSaveTable={(payload) => {
                  setDraftTablePreview(null);
                  onUpdateTableLayout?.(payload);
                }}
                onCreateTable={async (payload) => {
                  const ok = await onAddTable?.(payload);
                  if (ok !== false) {
                    setDraftTablePreview(null);
                    setIsAddingTable(false);
                  }
                }}
                onRemoveTable={(tableId) => {
                  onRemoveTable?.(tableId);
                  onSelectTable(null);
                }}
              />
            ) : null
          ) : selectedTable ? (
            <SelectedTablePanel
              table={selectedTable}
              floorName={activeFloor?.name ?? 'Floor'}
              nowMs={nowMs}
              dataSourceMode={dataSourceMode}
              isStartingOrder={isStartingOrder}
              isRequestingBill={isRequestingBill}
              onClose={() => onSelectTable(null)}
              onStartOrder={onStartOrder}
              onRequestBill={onRequestBill}
              onContinueOrder={onContinueOrder}
            />
          ) : null)}
      </div>

      {/* Add / Rename Floor Modal (Admin only) */}
      {isLayoutAdminMode && floorModalMode && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#202124]/45 p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSubmitFloorModal}
            className="w-full max-w-md rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-[family-name:var(--font-display)] text-base font-bold text-[#202124]">
                  {floorModalMode === 'add' ? 'Add Floor or Room' : 'Rename Floor / Room'}
                </h2>
                <p className="mt-0.5 text-xs text-[#737780]">
                  {outlet ? `For ${outlet.name}` : 'Restaurant dining area'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFloorModalMode(null)}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-[#737780] hover:bg-[#F5F6F8]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-[#202124]">
                  Floor / Room Name
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={floorNameDraft}
                  onChange={(e) => setFloorNameDraft(e.target.value)}
                  placeholder="e.g., First Floor, Private Dining, Roof Deck"
                  className="mt-1 h-10 w-full rounded-lg border border-[#D1D5DB] px-3 text-sm text-[#202124] focus:border-[#E85D35] focus:outline-none"
                />
              </div>

              {floorModalMode === 'add' && (
                <div>
                  <label className="block text-xs font-semibold text-[#202124]">
                    Starting Number of Tables
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    required
                    value={floorInitialTables}
                    onChange={(e) => setFloorInitialTables(Math.max(1, Math.min(20, Number(e.target.value) || 1)))}
                    className="mt-1 h-10 w-full rounded-lg border border-[#D1D5DB] px-3 font-mono text-sm text-[#202124] focus:border-[#E85D35] focus:outline-none"
                  />
                </div>
              )}
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setFloorModalMode(null)}
                className="h-10 rounded-lg border border-[#D1D5DB] px-4 text-xs font-medium text-[#202124]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="h-10 rounded-lg bg-[#E85D35] px-4 text-xs font-semibold text-white hover:bg-[#D44E28]"
              >
                {floorModalMode === 'add' ? 'Create Floor' : 'Save Name'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Takeaway Initiation Sheet (Outlet Staff only) */}
      {!isLayoutAdminMode && (
        <NewTakeawayDrawer
          isOpen={isTakeawayOpen}
          outlet={outlet}
          dataSourceMode={dataSourceMode}
          isSubmitting={isCreatingTakeaway}
          recentTakeaways={recentTakeaways}
          onClose={() => setIsTakeawayOpen(false)}
          onCreateTakeaway={async (payload) => {
            const ok = await onCreateTakeaway(payload);
            if (ok !== false) {
              setIsTakeawayOpen(false);
            }
            return ok;
          }}
        />
      )}
    </div>
  );
};
