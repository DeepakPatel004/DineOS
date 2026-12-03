import React from 'react';
import {Pencil, Plus, Trash2} from 'lucide-react';
import type {FloorZone} from '../types/floor.types';

interface FloorSelectorProps {
  floors: FloorZone[];
  selectedFloorId: string;
  onSelectFloor: (floorId: string) => void;
  tableCountsByFloor?: Record<string, number>;
  canManageFloors?: boolean;
  onOpenAddFloor?: () => void;
  onRenameFloor?: (floor: FloorZone) => void;
  onDeleteFloor?: (floor: FloorZone) => void;
}

export const FloorSelector: React.FC<FloorSelectorProps> = ({
  floors,
  selectedFloorId,
  onSelectFloor,
  tableCountsByFloor,
  canManageFloors = false,
  onOpenAddFloor,
  onRenameFloor,
  onDeleteFloor,
}) => {
  const activeFloor = floors.find((f) => f.id === selectedFloorId) ?? floors[0] ?? null;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div
        role="tablist"
        aria-label="Restaurant floors and rooms"
        className="inline-flex h-11 max-w-full items-center gap-1 overflow-x-auto rounded-lg bg-[#F5F6F8] p-1 dine-scroll"
      >
        {floors.map((floor) => {
          const isActive = floor.id === selectedFloorId;
          const count = tableCountsByFloor?.[floor.id];
          return (
            <button
              key={floor.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => onSelectFloor(floor.id)}
              className={`inline-flex h-full shrink-0 items-center gap-2 rounded-md px-3.5 text-sm transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E85D35] ${
                isActive
                  ? 'bg-white font-semibold text-[#202124] shadow-xs'
                  : 'font-medium text-[#737780] hover:text-[#202124]'
              }`}
            >
              <span>{floor.name}</span>
              {typeof count === 'number' && (
                <span
                  className={`font-mono text-xs tabular-nums ${
                    isActive ? 'text-[#E85D35]' : 'text-[#9AA0A6]'
                  }`}
                >
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {canManageFloors && (
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onOpenAddFloor}
            className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-dashed border-[#D1D5DB] bg-white px-3 text-xs font-semibold text-[#202124] transition-colors hover:border-[#E85D35] hover:text-[#E85D35] whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            <span>Add Floor</span>
          </button>

          {activeFloor && (
            <>
              <button
                type="button"
                onClick={() => onRenameFloor?.(activeFloor)}
                title={`Rename ${activeFloor.name}`}
                aria-label={`Rename ${activeFloor.name}`}
                className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#E5E7EB] bg-white text-[#737780] transition-colors hover:bg-[#F5F6F8] hover:text-[#202124]"
              >
                <Pencil className="h-4 w-4" />
              </button>
              {floors.length > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    if (window.confirm(`Remove floor "${activeFloor.name}" and its available tables?`)) {
                      onDeleteFloor?.(activeFloor);
                    }
                  }}
                  title={`Delete ${activeFloor.name}`}
                  aria-label={`Delete ${activeFloor.name}`}
                  className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#E5E7EB] bg-white text-[#737780] transition-colors hover:border-[#F5C3B3] hover:bg-[#FFF4F0] hover:text-[#E85D35]"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
};
