import React from 'react';
import {formatElapsedMinutes, formatINR} from '@/src/utils/format';
import type {FloorTable} from '../types/floor.types';
import {TABLE_STATUS_META} from './TableStatus';

interface RestaurantTableProps {
  table: FloorTable;
  isSelected: boolean;
  isDimmed: boolean;
  nowMs: number;
  isLayoutAdminMode?: boolean;
  isDragging?: boolean;
  hasCollision?: boolean;
  onSelect: (tableId: string) => void;
  onDragStart?: (tableId: string, event: React.PointerEvent<SVGGElement>) => void;
  onNudgePosition?: (tableId: string, dx: number, dy: number) => void;
}

interface SeatGeometry {
  cx: number;
  cy: number;
  angleDeg: number;
  kind: 'chair' | 'stool' | 'bench';
  width: number;
  depth: number;
}

/**
 * Computes realistic top-down architectural chair positions around each table shape
 * so every table reads unmistakably as physical restaurant seating.
 */
function computeSeats(table: FloorTable): SeatGeometry[] {
  const {shape, width, height, capacity} = table;
  const hw = width / 2;
  const hh = height / 2;

  if (shape === 'round') {
    const r = Math.min(hw, hh);
    const orbit = r + 11;
    const angles =
      capacity === 2
        ? [180, 0]
        : capacity === 3
          ? [-90, 30, 150]
          : capacity === 4
            ? [-135, -45, 45, 135]
            : Array.from({length: capacity}, (_, i) => (i * 360) / capacity - 90);

    return angles.map((deg) => {
      const rad = (deg * Math.PI) / 180;
      return {
        cx: Math.cos(rad) * orbit,
        cy: Math.sin(rad) * orbit,
        angleDeg: deg + 90,
        kind: 'chair',
        width: 24,
        depth: 11,
      };
    });
  }

  if (shape === 'booth') {
    // Upholstered banquettes along top and bottom sides
    return [
      {cx: 0, cy: -hh - 12, angleDeg: 0, kind: 'bench', width: width - 16, depth: 14},
      {cx: 0, cy: hh + 12, angleDeg: 180, kind: 'bench', width: width - 16, depth: 14},
    ];
  }

  if (shape === 'bar-top') {
    // High-top bar stools arranged along the guest-facing edge
    const count = Math.max(2, capacity);
    const spacing = (width - 28) / Math.max(1, count - 1);
    return Array.from({length: count}, (_, idx) => ({
      cx: -((width - 28) / 2) + idx * spacing,
      cy: hh + 14,
      angleDeg: 0,
      kind: 'stool',
      width: 20,
      depth: 20,
    }));
  }

  if (shape === 'square') {
    if (capacity <= 2) {
      return [
        {cx: 0, cy: -hh - 10, angleDeg: 0, kind: 'chair', width: 28, depth: 11},
        {cx: 0, cy: hh + 10, angleDeg: 180, kind: 'chair', width: 28, depth: 11},
      ];
    }
    return [
      {cx: 0, cy: -hh - 10, angleDeg: 0, kind: 'chair', width: 30, depth: 11},
      {cx: 0, cy: hh + 10, angleDeg: 180, kind: 'chair', width: 30, depth: 11},
      {cx: -hw - 10, cy: 0, angleDeg: -90, kind: 'chair', width: 30, depth: 11},
      {cx: hw + 10, cy: 0, angleDeg: 90, kind: 'chair', width: 30, depth: 11},
    ];
  }

  // Rectangular 4-top, 6-top, 8-top, or 10-top dining table
  const perSide =
    capacity >= 10 ? 4 : capacity >= 8 ? 3 : Math.max(2, Math.floor(capacity / 2));
  const seats: SeatGeometry[] = [];
  const marginX = 28;
  const usableW = Math.max(40, width - marginX * 2);
  const step = perSide > 1 ? usableW / (perSide - 1) : 0;

  for (let i = 0; i < perSide; i++) {
    const xPos = perSide > 1 ? -usableW / 2 + i * step : 0;
    seats.push({cx: xPos, cy: -hh - 10, angleDeg: 0, kind: 'chair', width: 28, depth: 11});
    seats.push({cx: xPos, cy: hh + 10, angleDeg: 180, kind: 'chair', width: 28, depth: 11});
  }

  // Head-of-table chairs for 8-tops (or odd capacities)
  if (capacity > perSide * 2) {
    seats.push({cx: -hw - 10, cy: 0, angleDeg: -90, kind: 'chair', width: 26, depth: 11});
    if (capacity >= perSide * 2 + 2) {
      seats.push({cx: hw + 10, cy: 0, angleDeg: 90, kind: 'chair', width: 26, depth: 11});
    }
  }

  return seats;
}

export const RestaurantTable: React.FC<RestaurantTableProps> = ({
  table,
  isSelected,
  isDimmed,
  nowMs,
  isLayoutAdminMode = false,
  isDragging = false,
  hasCollision = false,
  onSelect,
  onDragStart,
  onNudgePosition,
}) => {
  const meta = TABLE_STATUS_META[table.derivedStatus];
  const seats = computeSeats(table);
  const hw = table.width / 2;
  const hh = table.height / 2;
  const radius = Math.min(hw, hh);

  const guestCount = table.activeOrder?.guestCount ?? 0;
  const elapsedLabel = table.activeOrder
    ? formatElapsedMinutes(table.activeOrder.openedAt, nowMs)
    : null;
  const displayBalance = table.activeOrder
    ? (table.activeOrder.outstandingBalance ?? table.activeOrder.totalAmount)
    : 0;
  const hasPartialPaid = Boolean(table.activeOrder && (table.activeOrder.paidAmount ?? 0) > 0);
  const totalLabel =
    table.activeOrder && table.activeOrder.totalAmount > 0
      ? hasPartialPaid
        ? `Due ${formatINR(displayBalance)}`
        : formatINR(table.activeOrder.totalAmount)
      : table.activeOrder
        ? 'Draft'
        : null;

  const isRound = table.shape === 'round';
  const fillSurface = isLayoutAdminMode
    ? hasCollision
      ? '#FEE2E2'
      : isSelected
        ? '#FFF4F0'
        : '#FFFFFF'
    : table.derivedStatus === 'AVAILABLE'
      ? '#FFFFFF'
      : meta.surfaceBg;
  const strokeColor = isLayoutAdminMode
    ? hasCollision
      ? '#DC2626'
      : isSelected
        ? '#E85D35'
        : '#CBD2DE'
    : isSelected
      ? '#202124'
      : meta.borderColor;
  const strokeWidth = isSelected ? 2.5 : 1.75;

  const ariaLabel = isLayoutAdminMode
    ? `Table ${table.tableNumber}, ${table.capacity} seats`
    : table.activeOrder
      ? `Table ${table.tableNumber}, ${meta.label}, ${guestCount} of ${table.capacity} guests, ${elapsedLabel}, total ${totalLabel}`
      : `Table ${table.tableNumber}, ${meta.label}, ${table.capacity} seats`;

  const handleKeyDown = (event: React.KeyboardEvent<SVGGElement>) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onSelect(table.id);
      return;
    }
    if (isLayoutAdminMode && onNudgePosition) {
      const step = event.shiftKey ? 24 : 12;
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        onNudgePosition(table.id, -step, 0);
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        onNudgePosition(table.id, step, 0);
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        onNudgePosition(table.id, 0, -step);
      } else if (event.key === 'ArrowDown') {
        event.preventDefault();
        onNudgePosition(table.id, 0, step);
      }
    }
  };

  return (
    <g
      transform={`translate(${table.x}, ${table.y})`}
      role="button"
      tabIndex={0}
      aria-label={ariaLabel}
      aria-pressed={isSelected}
      onPointerDown={(e) => {
        if (isLayoutAdminMode && onDragStart) {
          onDragStart(table.id, e);
        }
      }}
      onClick={(e) => {
        e.stopPropagation();
        if (!isLayoutAdminMode) {
          onSelect(table.id);
        }
      }}
      onKeyDown={handleKeyDown}
      className={`${
        isLayoutAdminMode
          ? isDragging
            ? 'cursor-grabbing'
            : 'cursor-grab'
          : 'cursor-pointer'
      } outline-none transition-opacity duration-150 focus-visible:opacity-100`}
      style={{
        opacity: isDragging ? 0.92 : isDimmed ? 0.24 : 1,
        touchAction: isLayoutAdminMode ? 'none' : undefined,
      }}
    >
      {/* Selected Halo Ring */}
      {isSelected &&
        (isRound ? (
          <circle
            cx={0}
            cy={0}
            r={radius + 20}
            fill="none"
            stroke="#E85D35"
            strokeWidth={2}
            strokeDasharray="6 4"
            opacity={0.9}
          />
        ) : (
          <rect
            x={-hw - 20}
            y={-hh - 20}
            width={table.width + 40}
            height={table.height + 40}
            rx={22}
            fill="none"
            stroke="#E85D35"
            strokeWidth={2}
            strokeDasharray="6 4"
            opacity={0.9}
          />
        ))}

      {/* Architectural Seats / Chairs / Booth Banquettes / Bar Stools */}
      {seats.map((seat, idx) => {
        const isSeatOccupied =
          !isLayoutAdminMode &&
          table.derivedStatus !== 'AVAILABLE' &&
          (seat.kind === 'bench' ? guestCount > idx * 2 : idx < guestCount);

        const seatFill = isSeatOccupied ? meta.chairActiveFill : '#E4E7EE';
        const seatStroke = isSeatOccupied ? meta.color : '#C9CFD9';

        if (seat.kind === 'stool') {
          return (
            <g key={idx} transform={`translate(${seat.cx}, ${seat.cy})`}>
              <circle
                r={9.5}
                fill={seatFill}
                stroke={seatStroke}
                strokeWidth={1.3}
              />
              <circle r={4.5} fill="#FFFFFF" fillOpacity={0.55} />
            </g>
          );
        }

        if (seat.kind === 'bench') {
          return (
            <g
              key={idx}
              transform={`translate(${seat.cx}, ${seat.cy}) rotate(${seat.angleDeg})`}
            >
              {/* Upholstered booth back + seat cushion */}
              <rect
                x={-seat.width / 2}
                y={-seat.depth / 2}
                width={seat.width}
                height={seat.depth}
                rx={6}
                fill={seatFill}
                stroke={seatStroke}
                strokeWidth={1.4}
              />
              <line
                x1={-seat.width / 2 + 8}
                y1={-seat.depth / 2 + 4}
                x2={seat.width / 2 - 8}
                y2={-seat.depth / 2 + 4}
                stroke={seatStroke}
                strokeWidth={1.2}
                strokeLinecap="round"
              />
            </g>
          );
        }

        return (
          <g
            key={idx}
            transform={`translate(${seat.cx}, ${seat.cy}) rotate(${seat.angleDeg})`}
          >
            {/* Seat cushion */}
            <rect
              x={-seat.width / 2}
              y={-seat.depth / 2 + 2}
              width={seat.width}
              height={seat.depth - 2}
              rx={4}
              fill={seatFill}
              stroke={seatStroke}
              strokeWidth={1.2}
            />
            {/* Chair backrest rail */}
            <rect
              x={-seat.width / 2 - 1}
              y={-seat.depth / 2 - 2.5}
              width={seat.width + 2}
              height={4}
              rx={2}
              fill={seatStroke}
            />
          </g>
        );
      })}

      {/* Tabletop Surface */}
      <g filter={isSelected ? 'url(#table-selected-shadow)' : 'url(#table-soft-shadow)'}>
        {isRound ? (
          <circle
            cx={0}
            cy={0}
            r={radius}
            fill={fillSurface}
            stroke={strokeColor}
            strokeWidth={strokeWidth}
          />
        ) : (
          <rect
            x={-hw}
            y={-hh}
            width={table.width}
            height={table.height}
            rx={14}
            fill={fillSurface}
            stroke={strokeColor}
            strokeWidth={strokeWidth}
          />
        )}

        {/* Inner architectural bevel hairline */}
        {isRound ? (
          <circle
            cx={0}
            cy={0}
            r={radius - 5}
            fill="none"
            stroke={isLayoutAdminMode ? '#9AA0A6' : meta.color}
            strokeOpacity={isLayoutAdminMode ? 0.2 : table.derivedStatus === 'AVAILABLE' ? 0.14 : 0.18}
            strokeWidth={1}
          />
        ) : (
          <rect
            x={-hw + 5}
            y={-hh + 5}
            width={table.width - 10}
            height={table.height - 10}
            rx={10}
            fill="none"
            stroke={isLayoutAdminMode ? '#9AA0A6' : meta.color}
            strokeOpacity={isLayoutAdminMode ? 0.2 : table.derivedStatus === 'AVAILABLE' ? 0.14 : 0.18}
            strokeWidth={1}
          />
        )}
      </g>

      {/* Non-Color-Only Status Corner Indicator (Outlet Staff live view only) */}
      {!isLayoutAdminMode && (
        <g
          transform={
            isRound
              ? `translate(0, ${-radius + 17})`
              : `translate(${hw - 16}, ${-hh + 15})`
          }
        >
          {table.derivedStatus === 'AVAILABLE' && (
            <g>
              <circle r={7} fill="#E6F6EE" stroke="#1E8E5A" strokeWidth={1.2} />
              <path
                d="M -3 0.2 L -0.8 2.4 L 3.4 -2.2"
                fill="none"
                stroke="#1E8E5A"
                strokeWidth={1.5}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </g>
          )}
          {table.derivedStatus === 'OCCUPIED' && (
            <g>
              <circle r={7} fill="#FDE6DE" stroke="#E85D35" strokeWidth={1.2} />
              <circle r={2.6} fill="#E85D35" />
            </g>
          )}
          {table.derivedStatus === 'BILL_PENDING' && (
            <g>
              <circle r={7.5} fill="#FCECC8" stroke="#C97A10" strokeWidth={1.2} />
              <text
                x={0}
                y={3.2}
                textAnchor="middle"
                fill="#925708"
                fontSize={9.5}
                fontWeight={700}
                fontFamily="JetBrains Mono, monospace"
              >
                ₹
              </text>
            </g>
          )}
        </g>
      )}

      {/* Primary Table Number & Metrics (Layout-only for Admin; live service info for Outlet Staff) */}
      {isLayoutAdminMode ? (
        <g textAnchor="middle">
          <text
            x={0}
            y={isRound ? 0 : -4}
            fill="#202124"
            fontSize={16}
            fontWeight={700}
            fontFamily="Plus Jakarta Sans, sans-serif"
            letterSpacing="-0.02em"
          >
            {table.tableNumber}
          </text>
          <text
            x={0}
            y={isRound ? 17 : 14}
            fill="#5F6368"
            fontSize={11}
            fontWeight={600}
            fontFamily="DM Sans, sans-serif"
          >
            {table.capacity} seats
          </text>
        </g>
      ) : table.derivedStatus === 'AVAILABLE' ? (
        <g textAnchor="middle">
          <text
            x={0}
            y={isRound ? 2 : -4}
            fill="#202124"
            fontSize={16}
            fontWeight={700}
            fontFamily="Plus Jakarta Sans, sans-serif"
            letterSpacing="-0.02em"
          >
            {table.tableNumber}
          </text>
          <text
            x={0}
            y={isRound ? 18 : 13}
            fill="#156D44"
            fontSize={10.5}
            fontWeight={600}
            fontFamily="DM Sans, sans-serif"
          >
            Open · {table.capacity}s
          </text>
        </g>
      ) : (
        <g textAnchor="middle">
          <text
            x={0}
            y={isRound ? -5 : -13}
            fill="#202124"
            fontSize={15.5}
            fontWeight={700}
            fontFamily="Plus Jakarta Sans, sans-serif"
            letterSpacing="-0.02em"
          >
            {table.tableNumber}
          </text>
          <text
            x={0}
            y={isRound ? 11 : 4}
            fill="#5F6368"
            fontSize={10.5}
            fontWeight={500}
            fontFamily="JetBrains Mono, monospace"
          >
            {guestCount}/{table.capacity} · {elapsedLabel}
          </text>
          <text
            x={0}
            y={isRound ? 26 : 21}
            fill={meta.textColor}
            fontSize={11.5}
            fontWeight={700}
            fontFamily="JetBrains Mono, monospace"
          >
            {table.derivedStatus === 'BILL_PENDING' ? `Bill ${totalLabel}` : totalLabel}
          </text>
        </g>
      )}
    </g>
  );
};
