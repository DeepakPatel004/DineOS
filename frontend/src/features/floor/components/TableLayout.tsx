import React, {useEffect, useMemo, useRef, useState} from 'react';
import {Maximize2, Minus, Move, Plus} from 'lucide-react';
import type {ArchitecturalFixture, FloorTable, FloorZone} from '../types/floor.types';
import {RestaurantTable} from './RestaurantTable';

interface TableLayoutProps {
  floor: FloorZone | null;
  tables: FloorTable[];
  matchingTableIds?: Set<string>;
  selectedTableId: string | null;
  onSelectTable: (tableId: string | null) => void;
  nowMs: number;
  isLayoutAdminMode?: boolean;
  onMoveTable?: (payload: {tableId: string; x: number; y: number}) => void;
}

const GRID_SNAP_PX = 12;
const FLOOR_MAX_WIDTH = 1400;
const FLOOR_MAX_HEIGHT = 900;
const FLOOR_BORDER_PAD = 28;
const CHAIR_BUFFER_PX = 20;

function snapToGrid(value: number): number {
  return Math.round(value / GRID_SNAP_PX) * GRID_SNAP_PX;
}

function findOverlappingTable(
  candidate: {id: string; x: number; y: number; width: number; height: number},
  allTables: FloorTable[],
): FloorTable | null {
  return (
    allTables.find(
      (other) =>
        other.id !== candidate.id &&
        Math.abs(candidate.x - other.x) < (candidate.width + other.width) / 2 + CHAIR_BUFFER_PX &&
        Math.abs(candidate.y - other.y) < (candidate.height + other.height) / 2 + CHAIR_BUFFER_PX,
    ) ?? null
  );
}

function clientToSvgPoint(
  svg: SVGSVGElement | null,
  clientX: number,
  clientY: number,
): {x: number; y: number} | null {
  if (!svg) return null;
  const ctm = svg.getScreenCTM();
  if (!ctm) return null;
  const pt = svg.createSVGPoint();
  pt.x = clientX;
  pt.y = clientY;
  const transformed = pt.matrixTransform(ctm.inverse());
  return {x: transformed.x, y: transformed.y};
}

const MIN_ZOOM = 0.75;
const MAX_ZOOM = 2.0;
const ZOOM_STEP = 0.15;

const ArchitecturalFixtureItem: React.FC<{fixture: ArchitecturalFixture}> = ({fixture}) => {
  switch (fixture.kind) {
    case 'entrance':
      return (
        <g transform={`translate(${fixture.x}, ${fixture.y})`}>
          <rect
            width={fixture.width}
            height={fixture.height}
            rx={6}
            fill="#F5F6F8"
            stroke="#CBD2DE"
            strokeWidth={1.2}
            strokeDasharray="4 3"
          />
          {fixture.label && (
            <text
              x={fixture.width / 2}
              y={fixture.height / 2 + 4}
              textAnchor="middle"
              fill="#737780"
              fontSize={10}
              fontWeight={600}
              letterSpacing="0.06em"
            >
              {fixture.label.toUpperCase()}
            </text>
          )}
        </g>
      );
    case 'kitchen-pass':
    case 'bar-counter':
      return (
        <g transform={`translate(${fixture.x}, ${fixture.y})`}>
          <rect
            width={fixture.width}
            height={fixture.height}
            rx={8}
            fill="#EEF0F4"
            stroke="#CBD2DE"
            strokeWidth={1.4}
          />
          {fixture.label && (
            <text
              x={fixture.width / 2}
              y={fixture.height / 2 + 4}
              textAnchor="middle"
              fill="#5F6368"
              fontSize={10}
              fontWeight={700}
              letterSpacing="0.08em"
            >
              {fixture.label.toUpperCase()}
            </text>
          )}
        </g>
      );
    case 'pillar':
      return (
        <rect
          x={fixture.x}
          y={fixture.y}
          width={fixture.width}
          height={fixture.height}
          rx={4}
          fill="#DDE1E8"
          stroke="#B8C0CC"
          strokeWidth={1.2}
        />
      );
    case 'planter':
      return (
        <rect
          x={fixture.x}
          y={fixture.y}
          width={fixture.width}
          height={fixture.height}
          rx={10}
          fill="#E8F5EE"
          stroke="#B2DFC7"
          strokeWidth={1.2}
        />
      );
    case 'window-wall':
      return (
        <rect
          x={fixture.x}
          y={fixture.y}
          width={fixture.width}
          height={fixture.height}
          rx={3}
          fill="#E6F0FA"
          stroke="#B8D4EE"
          strokeWidth={1}
        />
      );
    case 'zone-label':
      return fixture.label ? (
        <text
          x={fixture.x}
          y={fixture.y}
          fill="#9AA0A6"
          fontSize={10.5}
          fontWeight={700}
          letterSpacing="0.1em"
        >
          {fixture.label.toUpperCase()}
        </text>
      ) : null;
    default:
      return null;
  }
};

export const TableLayout: React.FC<TableLayoutProps> = ({
  floor,
  tables,
  matchingTableIds,
  selectedTableId,
  onSelectTable,
  nowMs,
  isLayoutAdminMode = false,
  onMoveTable,
}) => {
  const [zoom, setZoom] = useState(1);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const suppressBackdropClickRef = useRef(false);
  const lockedFitScaleRef = useRef(1);
  const [stageSize, setStageSize] = useState<{width: number; height: number}>({width: 0, height: 0});

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;

    const measure = () => {
      const rect = el.getBoundingClientRect();
      setStageSize((prev) =>
        Math.abs(prev.width - rect.width) < 1 && Math.abs(prev.height - rect.height) < 1
          ? prev
          : {width: rect.width, height: rect.height},
      );
    };

    measure();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }
    const observer = new ResizeObserver(() => measure());
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const dragSessionRef = useRef<{
    tableId: string;
    tableNumber: string;
    pointerId: number;
    startSvgX: number;
    startSvgY: number;
    originX: number;
    originY: number;
    latestX: number;
    latestY: number;
    halfW: number;
    halfH: number;
    width: number;
    height: number;
    collidesWith: string | null;
    hasMoved: boolean;
  } | null>(null);

  const dragCanvasLockRef = useRef<{canvasWidth: number; canvasHeight: number} | null>(null);
  const [dragPreview, setDragPreview] = useState<{
    tableId: string;
    tableNumber: string;
    x: number;
    y: number;
    collidesWith: string | null;
  } | null>(null);
  const [pendingMove, setPendingMove] = useState<{
    tableId: string;
    x: number;
    y: number;
  } | null>(null);

  useEffect(() => {
    if (!pendingMove) return;
    const match = tables.find((t) => t.id === pendingMove.tableId);
    if (!match || (match.x === pendingMove.x && match.y === pendingMove.y)) {
      setPendingMove(null);
      return;
    }
    const timer = window.setTimeout(() => setPendingMove(null), 1800);
    return () => window.clearTimeout(timer);
  }, [tables, pendingMove]);

  // Content-fitted viewBox: wraps active tables & fixtures tightly in POS view so tables stay large & legible,
  // while leaving breathing room in Admin mode and expanding cleanly up to 1400×900 when dragging or adding tables.
  const {canvasWidth, canvasHeight} = useMemo(() => {
    if (dragPreview && dragCanvasLockRef.current) {
      return dragCanvasLockRef.current;
    }
    const floorBaseW = Math.min(FLOOR_MAX_WIDTH, floor?.canvasWidth ?? 740);
    const floorBaseH = Math.min(FLOOR_MAX_HEIGHT, floor?.canvasHeight ?? 440);

    let contentRight = 0;
    let contentBottom = 0;

    for (const fixture of floor?.fixtures ?? []) {
      contentRight = Math.max(contentRight, fixture.x + fixture.width + 44);
      contentBottom = Math.max(contentBottom, fixture.y + fixture.height + 44);
    }

    for (const t of tables) {
      const activeX = pendingMove?.tableId === t.id ? pendingMove.x : t.x;
      const activeY = pendingMove?.tableId === t.id ? pendingMove.y : t.y;
      contentRight = Math.max(contentRight, Math.ceil(activeX + t.width / 2 + 56));
      contentBottom = Math.max(contentBottom, Math.ceil(activeY + t.height / 2 + 58));
    }

    const minW = tables.length > 0 ? Math.max(660, Math.min(floorBaseW, 740)) : floorBaseW;
    const minH = tables.length > 0 ? Math.max(330, Math.min(floorBaseH, 380)) : floorBaseH;
    const adminPad = isLayoutAdminMode ? 88 : 0;

    const computed = {
      canvasWidth: Math.min(FLOOR_MAX_WIDTH, Math.max(minW, contentRight + adminPad)),
      canvasHeight: Math.min(FLOOR_MAX_HEIGHT, Math.max(minH, contentBottom + adminPad)),
    };
    dragCanvasLockRef.current = computed;
    return computed;
  }, [floor, tables, dragPreview, pendingMove, isLayoutAdminMode]);

  const hasMeasuredStage = stageSize.width > 0 && stageSize.height > 0;
  const stagePad = stageSize.width < 640 ? 16 : 24;
  const availW = Math.max(220, stageSize.width - stagePad);
  const availH = Math.max(180, stageSize.height - stagePad);
  const computedFitScale = hasMeasuredStage
    ? Math.min(1.65, Math.min(availW / canvasWidth, availH / canvasHeight))
    : 1;

  // Keep scale steady during an active table drag so tables never shrink under the pointer
  const activeFitScale = dragPreview ? lockedFitScaleRef.current : computedFitScale;
  if (!dragPreview) {
    lockedFitScaleRef.current = computedFitScale;
  }

  const renderedWidth = hasMeasuredStage ? Math.max(200, Math.round(canvasWidth * activeFitScale * zoom)) : undefined;
  const renderedHeight = hasMeasuredStage ? Math.max(150, Math.round(canvasHeight * activeFitScale * zoom)) : undefined;

  const handleZoomIn = () => setZoom((z) => Math.min(MAX_ZOOM, Number((z + ZOOM_STEP).toFixed(2))));
  const handleZoomOut = () => setZoom((z) => Math.max(MIN_ZOOM, Number((z - ZOOM_STEP).toFixed(2))));
  const handleResetZoom = () => setZoom(1);

  const handleTableDragStart = (tableId: string, event: React.PointerEvent<SVGGElement>) => {
    if (!isLayoutAdminMode || tableId === '__draft_create__') return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;

    const targetTable = tables.find((t) => t.id === tableId);
    const svgPt = clientToSvgPoint(svgRef.current, event.clientX, event.clientY);
    if (!targetTable || !svgPt) return;

    event.stopPropagation();
    svgRef.current?.setPointerCapture?.(event.pointerId);

    dragSessionRef.current = {
      tableId: targetTable.id,
      tableNumber: targetTable.tableNumber,
      pointerId: event.pointerId,
      startSvgX: svgPt.x,
      startSvgY: svgPt.y,
      originX: targetTable.x,
      originY: targetTable.y,
      latestX: targetTable.x,
      latestY: targetTable.y,
      halfW: targetTable.width / 2,
      halfH: targetTable.height / 2,
      width: targetTable.width,
      height: targetTable.height,
      collidesWith: null,
      hasMoved: false,
    };
  };

  const handleSvgPointerMove = (event: React.PointerEvent<SVGSVGElement>) => {
    const session = dragSessionRef.current;
    if (!session || event.pointerId !== session.pointerId) return;

    const svgPt = clientToSvgPoint(svgRef.current, event.clientX, event.clientY);
    if (!svgPt) return;

    const dx = svgPt.x - session.startSvgX;
    const dy = svgPt.y - session.startSvgY;

    if (!session.hasMoved && Math.hypot(dx, dy) < 4) {
      return;
    }
    session.hasMoved = true;

    const minX = Math.ceil(session.halfW + FLOOR_BORDER_PAD);
    const minY = Math.ceil(session.halfH + FLOOR_BORDER_PAD);
    const maxX = Math.floor(FLOOR_MAX_WIDTH - session.halfW - FLOOR_BORDER_PAD);
    const maxY = Math.floor(FLOOR_MAX_HEIGHT - session.halfH - FLOOR_BORDER_PAD);

    const nextX = Math.min(maxX, Math.max(minX, snapToGrid(session.originX + dx)));
    const nextY = Math.min(maxY, Math.max(minY, snapToGrid(session.originY + dy)));

    const overlap = findOverlappingTable(
      {id: session.tableId, x: nextX, y: nextY, width: session.width, height: session.height},
      tables,
    );

    session.latestX = nextX;
    session.latestY = nextY;
    session.collidesWith = overlap ? overlap.tableNumber : null;

    setDragPreview({
      tableId: session.tableId,
      tableNumber: session.tableNumber,
      x: nextX,
      y: nextY,
      collidesWith: session.collidesWith,
    });
  };

  const finishDragSession = (event: React.PointerEvent<SVGSVGElement>) => {
    const session = dragSessionRef.current;
    if (!session || event.pointerId !== session.pointerId) return;

    if (svgRef.current?.hasPointerCapture?.(event.pointerId)) {
      svgRef.current.releasePointerCapture(event.pointerId);
    }

    dragSessionRef.current = null;
    setDragPreview(null);
    suppressBackdropClickRef.current = true;

    onSelectTable(session.tableId);

    if (
      session.hasMoved &&
      (session.latestX !== session.originX || session.latestY !== session.originY)
    ) {
      if (!session.collidesWith) {
        setPendingMove({
          tableId: session.tableId,
          x: session.latestX,
          y: session.latestY,
        });
      }
      // Pass even if colliding OR let store/API report the exact collision error while snapping back cleanly
      onMoveTable?.({
        tableId: session.tableId,
        x: session.latestX,
        y: session.latestY,
      });
    }
  };

  const handleNudgeTable = (tableId: string, dx: number, dy: number) => {
    if (!isLayoutAdminMode || !onMoveTable) return;
    const target = tables.find((t) => t.id === tableId);
    if (!target) return;
    const minX = Math.ceil(target.width / 2 + FLOOR_BORDER_PAD);
    const minY = Math.ceil(target.height / 2 + FLOOR_BORDER_PAD);
    const maxX = Math.floor(FLOOR_MAX_WIDTH - target.width / 2 - FLOOR_BORDER_PAD);
    const maxY = Math.floor(FLOOR_MAX_HEIGHT - target.height / 2 - FLOOR_BORDER_PAD);
    onMoveTable({
      tableId,
      x: Math.min(maxX, Math.max(minX, snapToGrid(target.x + dx))),
      y: Math.min(maxY, Math.max(minY, snapToGrid(target.y + dy))),
    });
  };

  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden bg-[#F5F6F8]">
      {/* Responsive Fit-to-Viewport Architectural Canvas Stage */}
      <div
        ref={stageRef}
        className="flex h-full w-full overflow-auto p-2 sm:p-3 dine-scroll"
        onClick={() => {
          if (suppressBackdropClickRef.current) {
            suppressBackdropClickRef.current = false;
            return;
          }
          onSelectTable(null);
        }}
      >
        <div
          className={`relative m-auto shrink-0 ${
            dragPreview ? '' : 'transition-[width,height] duration-150 ease-out'
          }`}
          style={
            renderedWidth && renderedHeight
              ? {width: `${renderedWidth}px`, height: `${renderedHeight}px`}
              : {width: '100%', maxWidth: `${canvasWidth}px`}
          }
        >
          <svg
            ref={svgRef}
            viewBox={`0 0 ${canvasWidth} ${canvasHeight}`}
            preserveAspectRatio="xMidYMid meet"
            onPointerMove={handleSvgPointerMove}
            onPointerUp={finishDragSession}
            onPointerCancel={finishDragSession}
            className={`block select-none rounded-2xl border border-[#DDE1E8] bg-white shadow-xs ${
              isLayoutAdminMode ? 'touch-none' : ''
            } ${
              renderedWidth && renderedHeight ? 'h-full w-full' : 'h-auto w-full'
            }`}
            role="img"
            aria-label={`${floor?.name ?? 'Floor'} architectural table plan`}
          >
            <defs>
              {/* Crisp Architectural Dot Grid */}
              <pattern
                id="floor-dot-grid"
                width="24"
                height="24"
                patternUnits="userSpaceOnUse"
              >
                <circle cx="12" cy="12" r="1.15" fill="#DCE0E8" />
              </pattern>

              {/* Soft Elevation Shadow for Tables */}
              <filter id="table-soft-shadow" x="-25%" y="-25%" width="150%" height="150%">
                <feDropShadow
                  dx="0"
                  dy="3"
                  stdDeviation="4"
                  floodColor="#202124"
                  floodOpacity="0.08"
                />
              </filter>

              {/* Elevated Shadow for Selected Table */}
              <filter id="table-selected-shadow" x="-30%" y="-30%" width="160%" height="160%">
                <feDropShadow
                  dx="0"
                  dy="6"
                  stdDeviation="7"
                  floodColor="#E85D35"
                  floodOpacity="0.18"
                />
              </filter>
            </defs>

            {/* Architectural Drafting Paper Background */}
            <rect
              x={0}
              y={0}
              width={canvasWidth}
              height={canvasHeight}
              rx={16}
              fill="#FAFBFD"
            />
            <rect
              x={16}
              y={16}
              width={canvasWidth - 32}
              height={canvasHeight - 32}
              rx={12}
              fill="url(#floor-dot-grid)"
              stroke="#E5E7EB"
              strokeWidth={1.25}
            />

            {/* Optional Architectural Fixtures */}
            {floor?.fixtures.map((fixture) => (
              <ArchitecturalFixtureItem key={fixture.id} fixture={fixture} />
            ))}

            {/* Restaurant Tables with Architectural Chairs / Booths / Stools */}
            {tables.map((table) => {
              const isDraftPreview = table.id === '__draft_create__';
              const isDimmed = !isDraftPreview && matchingTableIds ? !matchingTableIds.has(table.id) : false;
              const isDraggingThis = dragPreview?.tableId === table.id;
              const isPendingThis = !isDraggingThis && pendingMove?.tableId === table.id;
              const effectiveTable = isDraggingThis
                ? {...table, x: dragPreview.x, y: dragPreview.y}
                : isPendingThis
                  ? {...table, x: pendingMove.x, y: pendingMove.y}
                  : table;
              return (
                <RestaurantTable
                  key={table.id}
                  table={effectiveTable}
                  isSelected={isDraftPreview || table.id === selectedTableId || isDraggingThis}
                  isDimmed={isDimmed}
                  nowMs={nowMs}
                  isLayoutAdminMode={isLayoutAdminMode}
                  isDragging={isDraggingThis}
                  hasCollision={Boolean(isDraggingThis && dragPreview?.collidesWith)}
                  onSelect={(id) => {
                    if (id !== '__draft_create__') onSelectTable(id);
                  }}
                  onDragStart={handleTableDragStart}
                  onNudgePosition={handleNudgeTable}
                />
              );
            })}
          </svg>
        </div>
      </div>

      {/* Live Drag Position Pill (Admin Mode) */}
      {isLayoutAdminMode && dragPreview && (
        <div
          className={`pointer-events-none absolute bottom-3 left-3 z-10 inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold shadow-sm backdrop-blur-xs ${
            dragPreview.collidesWith
              ? 'border-[#DC2626] bg-[#FEF2F2]/95 text-[#991B1B]'
              : 'border-[#E85D35]/40 bg-white/95 text-[#202124]'
          }`}
        >
          <Move className={`h-3.5 w-3.5 ${dragPreview.collidesWith ? 'text-[#DC2626]' : 'text-[#E85D35]'}`} />
          <span>{dragPreview.tableNumber}</span>
          <span className="font-mono text-[11px] tabular-nums opacity-80">
            X {dragPreview.x} · Y {dragPreview.y}
          </span>
          {dragPreview.collidesWith && (
            <span className="rounded bg-[#DC2626] px-1.5 py-0.5 text-[10px] font-bold text-white">
              Overlaps {dragPreview.collidesWith}
            </span>
          )}
        </div>
      )}

      {/* Tablet-Friendly Floating Zoom Controls */}
      <div
        className="pointer-events-auto absolute bottom-3 right-3 z-10 inline-flex items-center gap-0.5 rounded-xl border border-[#DDE1E8] bg-white/95 p-1 shadow-sm backdrop-blur-xs"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={handleZoomOut}
          disabled={zoom <= MIN_ZOOM}
          aria-label="Zoom out floor plan"
          className="flex h-10 w-10 items-center justify-center rounded-lg text-[#202124] transition-colors hover:bg-[#F5F6F8] active:scale-[0.96] disabled:opacity-35"
        >
          <Minus className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={handleResetZoom}
          aria-label="Fit floor plan to screen"
          title="Fit to screen"
          className="flex h-10 min-w-[52px] items-center justify-center gap-1 rounded-lg px-2 font-mono text-xs font-semibold text-[#202124] tabular-nums transition-colors hover:bg-[#F5F6F8]"
        >
          {zoom === 1 ? (
            <>
              <Maximize2 className="h-3.5 w-3.5 text-[#737780]" />
              <span>Fit</span>
            </>
          ) : (
            <span>{Math.round(zoom * 100)}%</span>
          )}
        </button>
        <button
          type="button"
          onClick={handleZoomIn}
          disabled={zoom >= MAX_ZOOM}
          aria-label="Zoom in floor plan"
          className="flex h-10 w-10 items-center justify-center rounded-lg text-[#202124] transition-colors hover:bg-[#F5F6F8] active:scale-[0.96] disabled:opacity-35"
        >
          <Plus className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
};
