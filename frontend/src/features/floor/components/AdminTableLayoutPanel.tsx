import React, {useEffect, useState} from 'react';
import {AlertTriangle, Check, Eye, Minus, Plus, Trash2, Users, X} from 'lucide-react';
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

export const SHAPE_DEFAULT_DIMENSIONS: Record<TableShape, {width: number; height: number}> = {
  round: {width: 100, height: 100},
  square: {width: 108, height: 98},
  rectangle: {width: 168, height: 94},
  booth: {width: 124, height: 92},
  'bar-top': {width: 108, height: 74},
};

interface AdminTableLayoutPanelProps {
  mode: 'edit' | 'create';
  table: FloorTable | null;
  allFloorTables?: FloorTable[];
  allOutletTables?: FloorTable[];
  floors?: FloorZone[];
  floorId: string;
  floorName: string;
  onDraftChange?: (draft: TableDraftPreview | null) => void;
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

const SHAPE_OPTIONS: Array<{value: TableShape; label: string}> = [
  {value: 'round', label: 'Round'},
  {value: 'square', label: 'Square'},
  {value: 'rectangle', label: 'Dining Table'},
  {value: 'booth', label: 'Booth'},
  {value: 'bar-top', label: 'High Top'},
];

const CAPACITY_PRESETS = [2, 4, 6, 8, 10];
const CHAIR_BUFFER_PX = 20;
const FLOOR_MAX_WIDTH = 1400;
const FLOOR_MAX_HEIGHT = 900;
const FLOOR_BORDER_PAD = 28;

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
      const initialDims = SHAPE_DEFAULT_DIMENSIONS[initialShape];
      const spot = findFreePreviewPosition(allFloorTables, initialDims);
      setTableNumber(initialNum);
      setCapacity(4);
      setShape(initialShape);
      onDraftChange?.({
        mode: 'create',
        tableId: '__draft_create__',
        tableNumber: initialNum,
        capacity: 4,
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
    if (mode === 'create') {
      const dims = SHAPE_DEFAULT_DIMENSIONS[nextShape] ?? SHAPE_DEFAULT_DIMENSIONS.square;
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
    const dims = SHAPE_DEFAULT_DIMENSIONS[nextShape] ?? {width: table.width, height: table.height};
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

  const previewDims =
    SHAPE_DEFAULT_DIMENSIONS[shape] ?? {width: table?.width ?? 108, height: table?.height ?? 98};

  const isDirty =
    mode === 'edit' &&
    Boolean(table) &&
    (tableNumber.trim() !== table!.tableNumber ||
      capacity !== table!.capacity ||
      shape !== table!.shape);

  // Live pre-save validation warning (matches backend bounds + overlap + outlet uniqueness rules)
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
    const minX = Math.ceil(previewDims.width / 2 + FLOOR_BORDER_PAD);
    const maxX = Math.floor(FLOOR_MAX_WIDTH - previewDims.width / 2 - FLOOR_BORDER_PAD);
    const minY = Math.ceil(previewDims.height / 2 + FLOOR_BORDER_PAD);
    const maxY = Math.floor(FLOOR_MAX_HEIGHT - previewDims.height / 2 - FLOOR_BORDER_PAD);
    if (table.x < minX || table.x > maxX || table.y < minY || table.y > maxY) {
      previewConflict = 'Resized table crosses floor edge — drag slightly inward before saving.';
    } else {
      const hit = allFloorTables.find(
        (other) =>
          other.id !== table.id &&
          Math.abs(table.x - other.x) < (previewDims.width + other.width) / 2 + CHAIR_BUFFER_PX &&
          Math.abs(table.y - other.y) < (previewDims.height + other.height) / 2 + CHAIR_BUFFER_PX,
      );
      if (hit) {
        previewConflict = `New shape overlaps ${hit.tableNumber} — drag table slightly apart before saving.`;
      }
    }
  }

  const handleEditSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!table || !tableNumber.trim()) return;
    onDraftChange?.(null);
    onSaveTable({
      tableId: table.id,
      tableNumber: tableNumber.trim(),
      capacity,
      shape,
    });
  };

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!tableNumber.trim()) return;
    onCreateTable({
      floorId,
      tableNumber: tableNumber.trim(),
      capacity,
      shape,
    });
  };

  return (
    <aside
      aria-label={mode === 'create' ? 'Add new table' : `Edit Table ${table?.tableNumber} layout`}
      className="fixed inset-y-0 right-0 z-40 flex h-full w-full max-w-[332px] shrink-0 flex-col border-l border-[#E5E7EB] bg-white shadow-2xl lg:static lg:z-auto lg:w-[312px] lg:max-w-none lg:shadow-none"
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
          <div>
            <label htmlFor="admin-table-number" className="block text-xs font-semibold text-[#202124]">
              Table Number
            </label>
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

          <div>
            <label className="block text-xs font-semibold text-[#202124]">
              Seating Capacity
            </label>
            <div className="mt-2 flex items-center justify-between rounded-xl border border-[#E5E7EB] bg-white p-2">
              <button
                type="button"
                onClick={() => {
                  const nextCap = Math.max(2, capacity - 1);
                  setCapacity(nextCap);
                  emitDraft(tableNumber, nextCap, shape);
                }}
                disabled={capacity <= 2}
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
                onClick={() => {
                  const nextCap = Math.min(10, capacity + 1);
                  setCapacity(nextCap);
                  emitDraft(tableNumber, nextCap, shape);
                }}
                disabled={capacity >= 10}
                aria-label="Increase seats"
                className="flex h-12 w-12 items-center justify-center rounded-lg bg-[#F5F6F8] text-[#202124] transition-colors hover:bg-[#ECEEF2] active:scale-[0.96] disabled:opacity-40"
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-2 grid grid-cols-5 gap-1.5">
              {CAPACITY_PRESETS.map((num) => (
                <button
                  key={num}
                  type="button"
                  onClick={() => {
                    setCapacity(num);
                    emitDraft(tableNumber, num, shape);
                  }}
                  className={`min-h-[44px] rounded-lg border font-mono text-sm font-semibold transition-all active:scale-[0.96] tabular-nums ${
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

          <div>
            <label className="block text-xs font-semibold text-[#202124]">Shape</label>
            <div className="mt-2 grid grid-cols-2 gap-1.5">
              {SHAPE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => {
                    setShape(opt.value);
                    emitDraft(tableNumber, capacity, opt.value);
                  }}
                  className={`flex min-h-[44px] items-center justify-center rounded-lg border px-3 text-xs font-semibold transition-all active:scale-[0.97] ${
                    shape === opt.value
                      ? 'border-[#E85D35] bg-[#FFF4F0] text-[#E85D35]'
                      : 'border-[#E5E7EB] bg-white text-[#202124] hover:bg-[#F5F6F8]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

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
              onClick={() => {
                onDraftChange?.(null);
                onRemoveTable(table.id);
              }}
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-[#E5E7EB] bg-white px-4 text-xs font-semibold text-[#B84220] transition-colors hover:border-[#F5C3B3] hover:bg-[#FFF4F0]"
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
