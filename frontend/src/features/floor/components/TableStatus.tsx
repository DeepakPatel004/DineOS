import React from 'react';
import {CheckCircle2, ReceiptText, Utensils} from 'lucide-react';
import type {TableDerivedStatus} from '../types/floor.types';

interface TableStatusProps {
  status: TableDerivedStatus;
  compact?: boolean;
}

export const TABLE_STATUS_META: Record<
  TableDerivedStatus,
  {
    label: string;
    shortLabel: string;
    color: string;
    surfaceBg: string;
    borderColor: string;
    textColor: string;
    chairActiveFill: string;
    icon: React.ComponentType<{className?: string}>;
  }
> = {
  AVAILABLE: {
    label: 'Available',
    shortLabel: 'Open',
    color: '#1E8E5A',
    surfaceBg: '#F4FBF7',
    borderColor: '#9CD8B8',
    textColor: '#156D44',
    chairActiveFill: '#B7E4CC',
    icon: CheckCircle2,
  },
  OCCUPIED: {
    label: 'Occupied',
    shortLabel: 'Seated',
    color: '#E85D35',
    surfaceBg: '#FFF4F0',
    borderColor: '#F2B4A0',
    textColor: '#B84220',
    chairActiveFill: '#F2A38B',
    icon: Utensils,
  },
  BILL_PENDING: {
    label: 'Billing Pending',
    shortLabel: 'Bill Due',
    color: '#C97A10',
    surfaceBg: '#FFF9ED',
    borderColor: '#ECC57B',
    textColor: '#925708',
    chairActiveFill: '#ECC57B',
    icon: ReceiptText,
  },
};

export const TableStatus: React.FC<TableStatusProps> = ({status, compact = false}) => {
  const meta = TABLE_STATUS_META[status];
  const Icon = meta.icon;

  return (
    <span
      className="inline-flex items-center gap-1.5 whitespace-nowrap font-medium"
      style={{color: meta.textColor}}
    >
      <Icon className={compact ? 'h-3.5 w-3.5 shrink-0' : 'h-4 w-4 shrink-0'} />
      <span className={compact ? 'text-xs' : 'text-sm'}>{compact ? meta.shortLabel : meta.label}</span>
    </span>
  );
};
