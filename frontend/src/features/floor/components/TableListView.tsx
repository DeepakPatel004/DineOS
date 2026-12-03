import React from 'react';
import {ChevronRight, Clock, Users} from 'lucide-react';
import {formatElapsedMinutes, formatINR} from '@/src/utils/format';
import type {FloorTable} from '../types/floor.types';
import {TableStatus} from './TableStatus';

interface TableListViewProps {
  tables: FloorTable[];
  selectedTableId: string | null;
  onSelectTable: (tableId: string) => void;
  nowMs: number;
  isLayoutAdminMode?: boolean;
}

const SHAPE_LABELS: Record<FloorTable['shape'], string> = {
  round: 'Round',
  square: 'Square',
  rectangle: 'Dining Table',
  booth: 'Booth',
  'bar-top': 'Bar Top',
};

export const TableListView: React.FC<TableListViewProps> = ({
  tables,
  selectedTableId,
  onSelectTable,
  nowMs,
  isLayoutAdminMode = false,
}) => {
  return (
    <div className="h-full w-full overflow-auto bg-white dine-scroll">
      <table className="w-full min-w-[540px] border-collapse text-left">
        <thead className="sticky top-0 z-10 border-b border-[#E5E7EB] bg-[#F5F6F8] text-xs font-semibold text-[#737780]">
          <tr>
            <th className="py-3 pl-5 pr-3">Table</th>
            {!isLayoutAdminMode && <th className="px-3 py-3">Status</th>}
            <th className="px-3 py-3">{isLayoutAdminMode ? 'Capacity' : 'Seating'}</th>
            {isLayoutAdminMode ? (
              <th className="px-3 py-3">Table Shape</th>
            ) : (
              <>
                <th className="px-3 py-3">Active Order</th>
                <th className="px-3 py-3">Elapsed</th>
                <th className="px-3 py-3 text-right">Current Total</th>
              </>
            )}
            <th className="w-10 py-3 pl-2 pr-4" aria-label="Action" />
          </tr>
        </thead>
        <tbody className="divide-y divide-[#ECEEF2] text-sm">
          {tables.map((table) => {
            const isSelected = table.id === selectedTableId;
            const order = table.activeOrder;
            const elapsed = order ? formatElapsedMinutes(order.openedAt, nowMs) : '—';
            const hasPaidPartial = Boolean(order && (order.paidAmount ?? 0) > 0);
            const balanceDue = order ? (order.outstandingBalance ?? order.totalAmount) : 0;
            const total = order
              ? order.totalAmount > 0
                ? hasPaidPartial
                  ? `Due ${formatINR(balanceDue)}`
                  : formatINR(order.totalAmount)
                : 'Draft'
              : '—';

            return (
              <tr
                key={table.id}
                onClick={() => onSelectTable(table.id)}
                className={`cursor-pointer transition-colors ${
                  isSelected
                    ? 'bg-[#FFF4F0]'
                    : 'bg-white hover:bg-[#F5F6F8]'
                }`}
              >
                <td className="py-3.5 pl-5 pr-3">
                  <div className="flex items-center gap-2.5">
                    <span className="font-[family-name:var(--font-display)] text-sm font-bold text-[#202124]">
                      {table.tableNumber}
                    </span>
                    {!isLayoutAdminMode && (
                      <span className="text-xs text-[#737780]">
                        {SHAPE_LABELS[table.shape]}
                      </span>
                    )}
                  </div>
                </td>

                {!isLayoutAdminMode && (
                  <td className="px-3 py-3.5">
                    <TableStatus status={table.derivedStatus} compact />
                  </td>
                )}

                <td className="px-3 py-3.5">
                  <span className="inline-flex items-center gap-1.5 font-mono text-xs text-[#202124] tabular-nums">
                    <Users className="h-3.5 w-3.5 text-[#737780]" />
                    {isLayoutAdminMode
                      ? `${table.capacity} seats`
                      : order
                        ? `${order.guestCount}/${table.capacity}`
                        : `0/${table.capacity}`}
                  </span>
                </td>

                {isLayoutAdminMode ? (
                  <td className="px-3 py-3.5 text-xs text-[#202124]">
                    {SHAPE_LABELS[table.shape]}
                  </td>
                ) : (
                  <>
                    <td className="px-3 py-3.5">
                      {order ? (
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-medium text-[#202124] tabular-nums">
                            {order.orderNumber}
                          </span>
                          <span className="text-xs text-[#737780]">
                            · {order.items.length} {order.items.length === 1 ? 'item' : 'items'}
                          </span>
                        </div>
                      ) : (
                        <span className="text-xs text-[#9AA0A6]">Ready to seat</span>
                      )}
                    </td>

                    <td className="px-3 py-3.5">
                      {order ? (
                        <span className="inline-flex items-center gap-1.5 font-mono text-xs text-[#737780] tabular-nums">
                          <Clock className="h-3.5 w-3.5" />
                          {elapsed}
                        </span>
                      ) : (
                        <span className="font-mono text-xs text-[#9AA0A6]">—</span>
                      )}
                    </td>

                    <td className="px-3 py-3.5 text-right font-mono text-sm font-semibold text-[#202124] tabular-nums">
                      {total}
                    </td>
                  </>
                )}

                <td className="py-3.5 pl-2 pr-4 text-right text-[#9AA0A6]">
                  <ChevronRight
                    className={`ml-auto h-4 w-4 ${isSelected ? 'text-[#E85D35]' : ''}`}
                  />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};
