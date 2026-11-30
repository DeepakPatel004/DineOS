import React, {useEffect, useState} from 'react';
import {Check, Minus, Plus, Trash2, Users, X} from 'lucide-react';
import type {FloorTable, TableShape} from '../types/floor.types';

interface AdminTableLayoutPanelProps {
  mode: 'edit' | 'create';
  table: FloorTable | null;
  floorId: string;
  floorName: string;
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

export const AdminTableLayoutPanel: React.FC<AdminTableLayoutPanelProps> = ({
  mode,
  table,
  floorId,
  floorName,
  onClose,
  onSaveTable,
  onCreateTable,
  onRemoveTable,
}) => {
  const [tableNumber, setTableNumber] = useState('');
  const [capacity, setCapacity] = useState<number>(4);
  const [shape, setShape] = useState<TableShape>('square');

  useEffect(() => {
    if (mode === 'edit' && table) {
      setTableNumber(table.tableNumber);
      setCapacity(table.capacity);
      setShape(table.shape);
    } else if (mode === 'create') {
      setTableNumber('');
      setCapacity(4);
      setShape('square');
    }
  }, [mode, table?.id, table?.tableNumber, table?.capacity, table?.shape]);

  if (mode === 'edit' && !table) return null;

  const handleEditSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!table || !tableNumber.trim()) return;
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
        <div className="flex items-baseline gap-2">
          <h2 className="font-[family-name:var(--font-display)] text-lg font-bold tracking-[-0.02em] text-[#202124]">
            {mode === 'create' ? 'Add Table' : `Table ${table?.tableNumber}`}
          </h2>
          <span className="text-xs text-[#737780]">{floorName}</span>
        </div>
        <button
          type="button"
          onClick={onClose}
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
          {/* Editable Table Number (both Create and Edit modes) */}
          <div>
            <label htmlFor="admin-table-number" className="block text-xs font-semibold text-[#202124]">
              Table Number
            </label>
            <input
              id="admin-table-number"
              type="text"
              required
              maxLength={10}
              value={tableNumber}
              onChange={(e) => setTableNumber(e.target.value)}
              placeholder="e.g., T15 or VIP1"
              className="mt-1.5 h-11 w-full rounded-lg border border-[#D1D5DB] bg-white px-3 font-mono text-sm uppercase text-[#202124] placeholder:normal-case placeholder:text-[#9AA0A6] focus:border-[#E85D35] focus:outline-none"
            />
          </div>

          {/* Seating Capacity Stepper */}
          <div>
            <label className="block text-xs font-semibold text-[#202124]">
              Seating Capacity
            </label>
            <div className="mt-2 flex items-center justify-between rounded-xl border border-[#E5E7EB] bg-white p-2">
              <button
                type="button"
                onClick={() => setCapacity((c) => Math.max(2, c - 1))}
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
                onClick={() => setCapacity((c) => Math.min(10, c + 1))}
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
                  onClick={() => setCapacity(num)}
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

          {/* Table Shape */}
          <div>
            <label className="block text-xs font-semibold text-[#202124]">Shape</label>
            <div className="mt-2 grid grid-cols-2 gap-1.5">
              {SHAPE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setShape(opt.value)}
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
        </div>

        {/* Footer Actions */}
        <div className="mt-5 space-y-2 border-t border-[#E5E7EB] pt-3.5">
          <button
            type="submit"
            className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#E85D35] px-4 text-sm font-semibold text-white transition-all hover:bg-[#D44E28] active:scale-[0.98]"
          >
            {mode === 'create' ? (
              <>
                <Plus className="h-4 w-4" />
                Add Table
              </>
            ) : (
              <>
                <Check className="h-4 w-4" />
                Save
              </>
            )}
          </button>

          {mode === 'edit' && table && (
            <button
              type="button"
              onClick={() => onRemoveTable(table.id)}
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
