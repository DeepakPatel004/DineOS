import React, {useEffect, useState} from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  Eye,
  Info,
  Minus,
  Move,
  Plus,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type {FloorTable, FloorZone, TableShape} from '../types/floor.types';

export interface TableDraftPreview {
  mode: 'edit' | 'create';
  tableId: string;
  tableNumber: string;
  capacity: number;
  shape: TableShape;
  width: number;
  height: number;
  x?: number;
  y?: number;
}

export interface TableShapeRule {
  value: TableShape;
  label: string;
  min: number;
  max: number;
  step: number;
  seatingDetail: string;
}

export const TABLE_SHAPE_RULES: Record<TableShape, TableShapeRule> = {
  round: {
    value: 'round',
    label: 'Round Bistro',
    min: 2,
    max: 6,
    step: 1,
    seatingDetail: 'Evenly spaced 360° around circular top (1-seat step).',
  },
  square: {
    value: 'square',
    label: 'Square',
    min: 2,
    max: 4,
    step: 2,
    seatingDetail: 'Pairs only (multiple of 2): 2 opposite sides or all 4 sides.',
  },
  rectangle: {
    value: 'rectangle',
    label: 'Dining Table',
    min: 4,
    max: 10,
    step: 2,
    seatingDetail: 'Even pairs only (multiple of 2): side rows + head chairs at 8–10.',
  },
  booth: {
    value: 'booth',
    label: 'Booth',
    min: 2,
    max: 6,
    step: 2,
    seatingDetail: 'Even pairs only (multiple of 2): facing upholstered benches.',
  },
  'bar-top': {
    value: 'bar-top',
    label: 'High Top',
    min: 2,
    max: 6,
    step: 1,
    seatingDetail: 'Single-row counter stools along guest-facing edge (1-seat step).',
  },
};

export const SHAPE_DEFAULT_DIMENSIONS: Record<TableShape, {width: number; height: number}> = {
  round: {width: 100, height: 100},
  square: {width: 108, height: 98},
  rectangle: {width: 168, height: 94},
  booth: {width: 124, height: 92},
  'bar-top': {width: 108, height: 74},
};

export function getShapeDimensions(
  shape: TableShape,
  capacity: number,
): {width: number; height: number} {
  switch (shape) {
    case 'round':
      return {width: 100, height: 100};
    case 'square':
      return {width: 108, height: 98};
    case 'rectangle':
      return {width: capacity >= 10 ? 204 : capacity >= 8 ? 184 : 168, height: 94};
    case 'booth':
      return {width: capacity >= 6 ? 156 : 124, height: 92};
    case 'bar-top':
      return {width: capacity >= 5 ? 156 : capacity >= 4 ? 132 : 108, height: 74};
    default:
      return {width: 108, height: 98};
  }
}

function clampCapacityToShape(shape: TableShape, rawCapacity: number): number {
  const rule = TABLE_SHAPE_RULES[shape];
  const clamped = Math.min(rule.max, Math.max(rule.min, rawCapacity));
  const offset = clamped - rule.min;
  const snapped = rule.min + Math.round(offset / rule.step) * rule.step;
  return Math.min(rule.max, Math.max(rule.min, snapped));
}

function getValidCapacities(shape: TableShape): number[] {
  const rule = TABLE_SHAPE_RULES[shape];
  const list: number[] = [];
  for (let c = rule.min; c <= rule.max; c += rule.step) {
    list.push(c);
  }
  return list;
}

interface AdminTableLayoutPanelProps {
  mode: 'edit' | 'create';
  table: FloorTable | null;
  allFloorTables?: FloorTable[];
  allOutletTables?: FloorTable[];
  floors?: FloorZone[];
  floorId: string;
  floorName: string;
  onDraftChange?: (draft: TableDraftPreview | null) => void;
  onMoveTable?: (payload: {tableId: string; x: number; y: number}) => void;
  onClose: () => void;
  onSaveTable: (payload: {
    tableId: string;
    tableNumber: string;
    capacity: number;
    shape: TableShape;
  }) => void;
  onCreateTable: (payload: {
    floorId: string;
    tableNumber: string;
    capacity: number;
    shape: TableShape;
  }) => void;
  onRemoveTable: (tableId: string) => void;
}

const SHAPE_OPTIONS: TableShapeRule[] = [
  TABLE_SHAPE_RULES.round,
  TABLE_SHAPE_RULES.square,
  TABLE_SHAPE_RULES.rectangle,
  TABLE_SHAPE_RULES.booth,
  TABLE_SHAPE_RULES['bar-top'],
];

const CHAIR_BUFFER_PX = 20;
const FLOOR_MAX_WIDTH = 1400;
const FLOOR_MAX_HEIGHT = 900;
const FLOOR_BORDER_PAD = 28;
const GRID_SNAP_PX = 12;

function snapToGrid(value: number): number {
  return Math.round(value / GRID_SNAP_PX) * GRID_SNAP_PX;
}

function findFreePreviewPosition(
  existingTables: FloorTable[],
  {width, height}: {width: number; height: number},
): {x: number; y: number} {
  const minX = Math.ceil(width / 2 + FLOOR_BORDER_PAD + 12);
  const maxX = Math.floor(FLOOR_MAX_WIDTH - width / 2 - FLOOR_BORDER_PAD - 12);
  const minY = Math.ceil(height / 2 + FLOOR_BORDER_PAD + 12);
  const maxY = Math.floor(FLOOR_MAX_HEIGHT - height / 2 - FLOOR_BORDER_PAD - 12);

  for (let y = Math.max(minY, 140); y <= maxY; y += 156) {
    for (let x = Math.max(minX, 140); x <= maxX; x += 180) {
      const collides = existingTables.some(
        (other) =>
          Math.abs(x - other.x) < (width + other.width) / 2 + CHAIR_BUFFER_PX &&
          Math.abs(y - other.y) < (height + other.height) / 2 + CHAIR_BUFFER_PX,
      );
      if (!collides) return {x, y};
    }
  }
  return {x: Math.max(minX, 140), y: Math.max(minY, 140)};
}

function suggestNextTableNumber(outletTables: FloorTable[]): string {
  let maxSeq = 0;
  for (const t of outletTables) {
    const match = /^T(\d+)$/i.exec(t.tableNumber.trim());
    if (match) {
      const n = Number(match[1]);
      if (n > maxSeq) maxSeq = n;
    }
  }
  const existing = new Set(outletTables.map((t) => t.tableNumber.trim().toUpperCase()));
  let seq = Math.max(maxSeq + 1, 1);
  let candidate = `T${String(seq).padStart(2, '0')}`;
  while (existing.has(candidate)) {
    seq += 1;
    candidate = `T${String(seq).padStart(2, '0')}`;
  }
  return candidate;
}

export const AdminTableLayoutPanel: React.FC<AdminTableLayoutPanelProps> = ({
  mode,
  table,
  allFloorTables = [],
  allOutletTables = [],
  floors = [],
  floorId,
  floorName,
  onDraftChange,
  onMoveTable,
  onClose,
  onSaveTable,
  onCreateTable,
  onRemoveTable,
}) => {
  const [tableNumber, setTableNumber] = useState('');
  const [capacity, setCapacity] = useState<number>(4);
  const [shape, setShape] = useState<TableShape>('square');

  const outletTableScope = allOutletTables.length > 0 ? allOutletTables : allFloorTables;
  const suggestedNextNumber = suggestNextTableNumber(outletTableScope);

  useEffect(() => {
    if (mode === 'edit' && table) {
      setTableNumber(table.tableNumber);
      setCapacity(table.capacity);
      setShape(table.shape);
      onDraftChange?.(null);
    } else if (mode === 'create') {
      const initialNum = suggestNextTableNumber(outletTableScope);
      const initialShape: TableShape = 'square';
      const initialCap = clampCapacityToShape(initialShape, 4);
      const initialDims = getShapeDimensions(initialShape, initialCap);
      const spot = findFreePreviewPosition(allFloorTables, initialDims);
      setTableNumber(initialNum);
      setCapacity(initialCap);
      setShape(initialShape);
      onDraftChange?.({
        mode: 'create',
        tableId: '__draft_create__',
        tableNumber: initialNum,
        capacity: initialCap,
        shape: initialShape,
        width: initialDims.width,
        height: initialDims.height,
        x: spot.x,
        y: spot.y,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, table?.id, floorId]);

  const emitDraft = (nextNum: string, nextCap: number, nextShape: TableShape) => {
    const dims = getShapeDimensions(nextShape, nextCap);
    if (mode === 'create') {
      const spot = findFreePreviewPosition(allFloorTables, dims);
      onDraftChange?.({
        mode: 'create',
        tableId: '__draft_create__',
        tableNumber: nextNum.trim() || suggestedNextNumber,
        capacity: nextCap,
        shape: nextShape,
        width: dims.width,
        height: dims.height,
        x: spot.x,
        y: spot.y,
      });
      return;
    }
    if (!table) return;
    onDraftChange?.({
      mode: 'edit',
      tableId: table.id,
      tableNumber: nextNum.trim() || table.tableNumber,
      capacity: nextCap,
      shape: nextShape,
      width: dims.width,
      height: dims.height,
    });
  };

  if (mode === 'edit' && !table) return null;

  const shapeRule = TABLE_SHAPE_RULES[shape];
  const validCapacities = getValidCapacities(shape);
  const previewDims = getShapeDimensions(shape, capacity);

  const isDirty =
    mode === 'edit' &&
    Boolean(table) &&
    (tableNumber.trim() !== table!.tableNumber ||
      capacity !== table!.capacity ||
      shape !== table!.shape);

  // Live pre-save validation (outlet-wide unique number, active guest count, floor bounds, overlap)
  let previewConflict: string | null = null;
  const cleanEnteredNumber = tableNumber.trim().toUpperCase();
  if (cleanEnteredNumber) {
    const duplicate = outletTableScope.find(
      (other) =>
        other.id !== table?.id && other.tableNumber.trim().toUpperCase() === cleanEnteredNumber,
    );
    if (duplicate) {
      const dupFloorName =
        floors.find((f) => f.id === duplicate.floorId)?.name ?? duplicate.floorId;
      previewConflict =
        duplicate.floorId === floorId
          ? `Table ${duplicate.tableNumber} already exists on ${floorName}.`
          : `Table ${duplicate.tableNumber} is already used on "${dupFloorName}" in this outlet.`;
    }
  }

  if (!previewConflict && mode === 'edit' && table) {
    if (table.activeOrder && capacity < table.activeOrder.guestCount) {
      previewConflict = `Cannot shrink below ${table.activeOrder.guestCount} seated guests on active order ${table.activeOrder.orderNumber}.`;
    } else {
      const minX = Math.ceil(previewDims.width / 2 + FLOOR_BORDER_PAD);
      const maxX = Math.floor(FLOOR_MAX_WIDTH - previewDims.width / 2 - FLOOR_BORDER_PAD);
      const minY = Math.ceil(previewDims.height / 2 + FLOOR_BORDER_PAD);
      const maxY = Math.floor(FLOOR_MAX_HEIGHT - previewDims.height / 2 - FLOOR_BORDER_PAD);
      if (table.x < minX || table.x > maxX || table.y < minY || table.y > maxY) {
        previewConflict = `Resized table crosses floor edge (allowed X ${minX}–${maxX}, Y ${minY}–${maxY}). Move inward before saving.`;
      } else {
        const hit = allFloorTables.find(
          (other) =>
            other.id !== table.id &&
            Math.abs(table.x - other.x) < (previewDims.width + other.width) / 2 + CHAIR_BUFFER_PX &&
            Math.abs(table.y - other.y) <
              (previewDims.height + other.height) / 2 + CHAIR_BUFFER_PX,
        );
        if (hit) {
          previewConflict = `Overlaps ${hit.tableNumber} with 20px chair clearance — move slightly apart before saving.`;
        }
      }
    }
  }

  const handleSelectShape = (nextShape: TableShape) => {
    const adjustedCap = clampCapacityToShape(nextShape, capacity);
    setShape(nextShape);
    setCapacity(adjustedCap);
    emitDraft(tableNumber, adjustedCap, nextShape);
  };

  const handleStepCapacity = (direction: -1 | 1) => {
    const nextCap = clampCapacityToShape(shape, capacity + direction * shapeRule.step);
    setCapacity(nextCap);
    emitDraft(tableNumber, nextCap, shape);
  };

  const handleNudge = (dx: number, dy: number) => {
    if (!table || !onMoveTable) return;
    const minX = Math.ceil(previewDims.width / 2 + FLOOR_BORDER_PAD);
    const maxX = Math.floor(FLOOR_MAX_WIDTH - previewDims.width / 2 - FLOOR_BORDER_PAD);
    const minY = Math.ceil(previewDims.height / 2 + FLOOR_BORDER_PAD);
    const maxY = Math.floor(FLOOR_MAX_HEIGHT - previewDims.height / 2 - FLOOR_BORDER_PAD);
    const nextX = Math.min(maxX, Math.max(minX, snapToGrid(table.x + dx)));
    const nextY = Math.min(maxY, Math.max(minY, snapToGrid(table.y + dy)));
    const overlapsOther = allFloorTables.some(
      (other) =>
        other.id !== table.id &&
        Math.abs(nextX - other.x) < (previewDims.width + other.width) / 2 + CHAIR_BUFFER_PX &&
        Math.abs(nextY - other.y) < (previewDims.height + other.height) / 2 + CHAIR_BUFFER_PX,
    );
    if (overlapsOther) return;
    onMoveTable({
      tableId: table.id,
      x: nextX,
      y: nextY,
    });
  };

  const handleEditSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!table || !tableNumber.trim() || previewConflict) return;
    onDraftChange?.(null);
    onSaveTable({
      tableId: table.id,
      tableNumber: tableNumber.trim().toUpperCase(),
      capacity,
      shape,
    });
  };

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!tableNumber.trim() || previewConflict) return;
    onCreateTable({
      floorId,
      tableNumber: tableNumber.trim().toUpperCase(),
      capacity,
      shape,
    });
  };

  const isOccupied = Boolean(table?.activeOrder);

  return (
    <aside
      aria-label={mode === 'create' ? 'Add new table' : `Edit Table ${table?.tableNumber} layout`}
      className="fixed inset-y-0 right-0 z-40 flex h-full w-full max-w-[348px] shrink-0 flex-col border-l border-[#E5E7EB] bg-white shadow-2xl lg:static lg:z-auto lg:w-[328px] lg:max-w-none lg:shadow-none"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-3 border-b border-[#E5E7EB] px-4 py-3">
        <div>
          <div className="flex items-baseline gap-2">
            <h2 className="font-[family-name:var(--font-display)] text-lg font-bold tracking-[-0.02em] text-[#202124]">
              {mode === 'create' ? 'Add Table' : `Table ${tableNumber || table?.tableNumber}`}
            </h2>
            <span className="text-xs text-[#737780]">{floorName}</span>
          </div>
          {(isDirty || mode === 'create') && (
            <div className="mt-0.5 inline-flex items-center gap-1 text-[10px] font-semibold text-[#E85D35]">
              <Eye className="h-3 w-3" />
              {mode === 'create'
                ? 'Live preview on map · click Add Table to create'
                : 'Live preview on map · click Save to keep'}
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={() => {
            onDraftChange?.(null);
            onClose();
          }}
          aria-label="Close layout panel"
          className="flex h-10 w-10 items-center justify-center rounded-lg text-[#737780] transition-colors hover:bg-[#F5F6F8] hover:text-[#202124] focus-visible:outline-2 focus-visible:outline-[#E85D35]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Form Body */}
      <form
        onSubmit={mode === 'create' ? handleCreateSubmit : handleEditSubmit}
        className="flex min-h-0 flex-1 flex-col justify-between overflow-y-auto p-4 dine-scroll"
      >
        <div className="space-y-4">
          {/* Table Number */}
          <div>
            <div className="flex items-center justify-between">
              <label htmlFor="admin-table-number" className="text-xs font-semibold text-[#202124]">
                Table Number
              </label>
              <span className="text-[10px] text-[#737780]">Unique across outlet</span>
            </div>
            <input
              id="admin-table-number"
              type="text"
              required
              maxLength={10}
              autoComplete="off"
              value={tableNumber}
              onChange={(e) => {
                const next = e.target.value;
                setTableNumber(next);
                emitDraft(next, capacity, shape);
              }}
              placeholder={`e.g., ${suggestedNextNumber} or VIP1`}
              className="mt-1.5 h-11 w-full rounded-lg border border-[#D1D5DB] bg-white px-3 font-mono text-sm uppercase text-[#202124] placeholder:normal-case placeholder:text-[#9AA0A6] focus:border-[#E85D35] focus:outline-none"
            />
          </div>

          {/* Shape Selection (with clear per-shape rules) */}
          <div>
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-[#202124]">Table Shape</label>
              <span className="font-mono text-[10px] font-semibold text-[#737780]">
                {shapeRule.min}–{shapeRule.max} seats
              </span>
            </div>
            <div className="mt-2 grid grid-cols-2 gap-1.5">
              {SHAPE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => handleSelectShape(opt.value)}
                  className={`flex min-h-[42px] flex-col items-center justify-center rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-all active:scale-[0.97] ${
                    shape === opt.value
                      ? 'border-[#E85D35] bg-[#FFF4F0] text-[#E85D35]'
                      : 'border-[#E5E7EB] bg-white text-[#202124] hover:bg-[#F5F6F8]'
                  }`}
                >
                  <span>{opt.label}</span>
                  <span className="text-[10px] font-normal opacity-75">
                    {opt.min}–{opt.max}
                    {opt.step > 1 ? ` · ×${opt.step}` : ''}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {/* Seating Capacity (Shape-Aware Min, Max & Step Multiple) */}
          <div>
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-[#202124]">Seating Capacity</label>
              <span className="rounded bg-[#F5F6F8] px-1.5 py-0.5 text-[10px] font-semibold text-[#737780]">
                Min {shapeRule.min} · Max {shapeRule.max}
                {shapeRule.step > 1 ? ` · Multiple of ${shapeRule.step}` : ' · Step 1'}
              </span>
            </div>

            <div className="mt-2 flex items-center justify-between rounded-xl border border-[#E5E7EB] bg-white p-2">
              <button
                type="button"
                onClick={() => handleStepCapacity(-1)}
                disabled={capacity <= shapeRule.min}
                aria-label="Decrease seats"
                className="flex h-11 w-11 items-center justify-center rounded-lg bg-[#F5F6F8] text-[#202124] transition-colors hover:bg-[#ECEEF2] disabled:opacity-40"
              >
                <Minus className="h-4 w-4" />
              </button>
              <div className="text-center">
                <div className="flex items-center justify-center gap-1.5 font-mono text-xl font-bold text-[#202124] tabular-nums">
                  <Users className="h-4 w-4 text-[#737780]" />
                  {capacity}
                </div>
                <div className="text-[11px] text-[#737780]">seats</div>
              </div>
              <button
                type="button"
                onClick={() => handleStepCapacity(1)}
                disabled={capacity >= shapeRule.max}
                aria-label="Increase seats"
                className="flex h-11 w-11 items-center justify-center rounded-lg bg-[#F5F6F8] text-[#202124] transition-colors hover:bg-[#ECEEF2] active:scale-[0.96] disabled:opacity-40"
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>

            <div
              className="mt-2 grid gap-1.5"
              style={{gridTemplateColumns: `repeat(${validCapacities.length}, minmax(0, 1fr))`}}
            >
              {validCapacities.map((num) => (
                <button
                  key={num}
                  type="button"
                  onClick={() => {
                    setCapacity(num);
                    emitDraft(tableNumber, num, shape);
                  }}
                  className={`min-h-[40px] rounded-lg border font-mono text-sm font-semibold transition-all active:scale-[0.96] tabular-nums ${
                    capacity === num
                      ? 'border-[#202124] bg-[#202124] text-white'
                      : 'border-[#E5E7EB] bg-white text-[#202124] hover:bg-[#F5F6F8]'
                  }`}
                >
                  {num}
                </button>
              ))}
            </div>
          </div>

          {/* Configuration Specification & Edge-Case Summary */}
          <div className="rounded-xl border border-[#E5E7EB] bg-[#F5F6F8]/70 p-3 text-[11px] text-[#5F6368]">
            <div className="flex items-center gap-1.5 font-semibold text-[#202124]">
              <Info className="h-3.5 w-3.5 text-[#E85D35]" />
              <span>Table Configuration Details</span>
            </div>
            <p className="mt-1 leading-snug">{shapeRule.seatingDetail}</p>
            <div className="mt-2 grid grid-cols-2 gap-1.5 border-t border-[#E5E7EB] pt-2 font-mono text-[10px]">
              <div>
                <span className="text-[#737780]">Footprint:</span>{' '}
                <strong className="text-[#202124]">
                  {previewDims.width}×{previewDims.height}
                </strong>
              </div>
              <div>
                <span className="text-[#737780]">Buffer:</span>{' '}
                <strong className="text-[#202124]">+{CHAIR_BUFFER_PX}px chairs</strong>
              </div>
              <div>
                <span className="text-[#737780]">Min/Max:</span>{' '}
                <strong className="text-[#202124]">
                  {shapeRule.min}–{shapeRule.max} seats
                </strong>
              </div>
              <div>
                <span className="text-[#737780]">Step:</span>{' '}
                <strong className="text-[#202124]">
                  {shapeRule.step === 1 ? 'Any (×1)' : `Multiple of ${shapeRule.step}`}
                </strong>
              </div>
            </div>
          </div>

          {/* Position & Precision Grid Nudge (Edit Mode) */}
          {mode === 'edit' && table && onMoveTable && (
            <div className="rounded-xl border border-[#E5E7EB] bg-white p-3">
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1.5 font-semibold text-[#202124]">
                  <Move className="h-3.5 w-3.5 text-[#E85D35]" />
                  Floor Position
                </span>
                <span className="font-mono text-[11px] text-[#737780] tabular-nums">
                  X {table.x} · Y {table.y}
                </span>
              </div>
              <div className="mt-2 grid grid-cols-4 gap-1.5">
                <button
                  type="button"
                  onClick={() => handleNudge(-24, 0)}
                  aria-label="Move table left"
                  title="Move left 24px"
                  className="flex h-9 items-center justify-center rounded-lg border border-[#E5E7EB] bg-[#F5F6F8] text-[#202124] hover:bg-[#ECEEF2]"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => handleNudge(0, -24)}
                  aria-label="Move table up"
                  title="Move up 24px"
                  className="flex h-9 items-center justify-center rounded-lg border border-[#E5E7EB] bg-[#F5F6F8] text-[#202124] hover:bg-[#ECEEF2]"
                >
                  <ArrowUp className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => handleNudge(0, 24)}
                  aria-label="Move table down"
                  title="Move down 24px"
                  className="flex h-9 items-center justify-center rounded-lg border border-[#E5E7EB] bg-[#F5F6F8] text-[#202124] hover:bg-[#ECEEF2]"
                >
                  <ArrowDown className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => handleNudge(24, 0)}
                  aria-label="Move table right"
                  title="Move right 24px"
                  className="flex h-9 items-center justify-center rounded-lg border border-[#E5E7EB] bg-[#F5F6F8] text-[#202124] hover:bg-[#ECEEF2]"
                >
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
              <p className="mt-1.5 text-[10px] text-[#737780]">
                Drag directly on map or tap arrows to nudge ({GRID_SNAP_PX}px grid snap).
              </p>
            </div>
          )}

          {isOccupied && mode === 'edit' && table?.activeOrder && (
            <div className="flex items-start gap-2 rounded-lg border border-[#D1D5DB] bg-[#F5F6F8] p-2.5 text-[11px] text-[#5F6368]">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#202124]" />
              <span>
                Active order <strong>{table.activeOrder.orderNumber}</strong> ({table.activeOrder.guestCount} guests) — cannot remove while occupied.
              </span>
            </div>
          )}

          {previewConflict && (
            <div className="flex items-start gap-2 rounded-lg border border-[#F6D79A] bg-[#FFF9ED] p-2.5 text-[11px] font-medium text-[#B96C08]">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{previewConflict}</span>
            </div>
          )}
        </div>

        <div className="mt-5 space-y-2 border-t border-[#E5E7EB] pt-3.5">
          <button
            type="submit"
            disabled={Boolean(previewConflict)}
            className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#E85D35] px-4 text-sm font-semibold text-white transition-all hover:bg-[#D44E28] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45"
          >
            {mode === 'create' ? (
              <>
                <Plus className="h-4 w-4" />
                Add Table
              </>
            ) : (
              <>
                <Check className="h-4 w-4" />
                Save Changes
              </>
            )}
          </button>

          {mode === 'edit' && table && (
            <button
              type="button"
              disabled={isOccupied}
              onClick={() => {
                onDraftChange?.(null);
                onRemoveTable(table.id);
              }}
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-[#E5E7EB] bg-white px-4 text-xs font-semibold text-[#B84220] transition-colors hover:border-[#F5C3B3] hover:bg-[#FFF4F0] disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Remove Table
            </button>
          )}
        </div>
      </form>
    </aside>
  );
};
