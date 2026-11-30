import React from 'react';
import {CheckCircle2, Layers, ReceiptText, Users, Utensils} from 'lucide-react';
import type {FloorSummaryCounts, StatusFilter} from '../types/floor.types';

interface StatusSummaryProps {
  counts: FloorSummaryCounts;
  activeFilter: StatusFilter;
  onSelectFilter: (filter: StatusFilter) => void;
}

export const StatusSummary: React.FC<StatusSummaryProps> = ({
  counts,
  activeFilter,
  onSelectFilter,
}) => {
  const items: Array<{
    id: StatusFilter;
    label: string;
    count: number;
    iconColorClass: string;
    icon: React.ComponentType<{className?: string}>;
  }> = [
    {
      id: 'ALL',
      label: 'All',
      count: counts.total,
      iconColorClass: 'text-[#202124]',
      icon: Layers,
    },
    {
      id: 'AVAILABLE',
      label: 'Open',
      count: counts.available,
      iconColorClass: 'text-[#1E8E5A]',
      icon: CheckCircle2,
    },
    {
      id: 'OCCUPIED',
      label: 'Seated',
      count: counts.occupied,
      iconColorClass: 'text-[#E85D35]',
      icon: Utensils,
    },
    {
      id: 'BILL_PENDING',
      label: 'Bill Due',
      count: counts.billPending,
      iconColorClass: 'text-[#C97A10]',
      icon: ReceiptText,
    },
  ];

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5E7EB] bg-white px-4 py-1.5">
      <div
        className="flex min-w-0 items-center gap-1.5 overflow-x-auto dine-scroll"
        role="group"
        aria-label="Filter tables by status"
      >
        {items.map((item) => {
          const Icon = item.icon;
          const isActive = activeFilter === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectFilter(item.id)}
              aria-pressed={isActive}
              className={`inline-flex min-h-[40px] items-center gap-2 rounded-lg border px-3.5 text-xs transition-colors active:scale-[0.98] whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E85D35] ${
                isActive
                  ? 'border-[#202124] bg-[#202124] font-semibold text-white'
                  : 'border-transparent bg-transparent font-medium text-[#737780] hover:border-[#E5E7EB] hover:bg-[#F5F6F8] hover:text-[#202124]'
              }`}
            >
              <Icon
                className={`h-3.5 w-3.5 shrink-0 ${isActive ? 'text-white' : item.iconColorClass}`}
              />
              <span>{item.label}</span>
              <span
                className={`font-mono text-xs font-semibold tabular-nums ${
                  isActive ? 'text-white' : 'text-[#202124]'
                }`}
              >
                {item.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Quiet unboxed capacity metadata */}
      <div className="hidden items-center gap-1.5 text-xs text-[#737780] sm:flex whitespace-nowrap">
        <Users className="h-3.5 w-3.5 text-[#737780]" />
        <span className="font-mono font-semibold text-[#202124] tabular-nums">
          {counts.seatedGuests}/{counts.totalSeats}
        </span>
        <span>seated</span>
      </div>
    </div>
  );
};
