import {useMutation, useQuery, useQueryClient} from '@tanstack/react-query';
import {floorService} from '../services/floor.service';
import type {
  CreateTakeawayPayload,
  DataSourceMode,
  FloorSummaryCounts,
  FloorTable,
  RequestBillPayload,
  StartOrderPayload,
} from '../types/floor.types';

export const floorQueryKeys = {
  outlets: (mode: DataSourceMode) => ['outlets', mode] as const,
  floors: (outletId: string, mode: DataSourceMode) => ['floors', outletId, mode] as const,
  tables: (outletId: string, floorId: string, mode: DataSourceMode) =>
    ['tables', outletId, floorId, mode] as const,
  notifications: (outletId: string, mode: DataSourceMode) => ['notifications', outletId, mode] as const,
};

export function useOutlets(mode: DataSourceMode) {
  return useQuery({
    queryKey: floorQueryKeys.outlets(mode),
    queryFn: () => floorService.fetchOutlets(mode),
    staleTime: 60_000,
    retry: mode === 'live' ? 1 : 0,
  });
}

export function useFloors(outletId: string, mode: DataSourceMode) {
  return useQuery({
    queryKey: floorQueryKeys.floors(outletId, mode),
    queryFn: () => floorService.fetchFloors(outletId, mode),
    enabled: Boolean(outletId),
    staleTime: 60_000,
    retry: mode === 'live' ? 1 : 0,
  });
}

export function useFloorTables(outletId: string, floorId: string, mode: DataSourceMode) {
  return useQuery({
    queryKey: floorQueryKeys.tables(outletId, floorId, mode),
    queryFn: () => floorService.fetchTables(outletId, floorId, mode),
    enabled: Boolean(outletId && floorId),
    staleTime: 10_000,
    retry: mode === 'live' ? 1 : 0,
  });
}

export function useFloorNotifications(outletId: string, mode: DataSourceMode) {
  return useQuery({
    queryKey: floorQueryKeys.notifications(outletId, mode),
    queryFn: () => floorService.fetchNotifications(outletId, mode),
    enabled: Boolean(outletId),
    staleTime: 15_000,
  });
}

export function useStartOrderMutation(mode: DataSourceMode) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: StartOrderPayload) => floorService.startOrder(payload, mode),
    onSuccess: (_updatedTable, variables) => {
      void queryClient.invalidateQueries({queryKey: ['tables', variables.outletId]});
      void queryClient.invalidateQueries({queryKey: ['notifications', variables.outletId]});
    },
  });
}

export function useRequestBillMutation(mode: DataSourceMode) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: RequestBillPayload) => floorService.requestBill(payload, mode),
    onSuccess: (_updatedTable, variables) => {
      void queryClient.invalidateQueries({queryKey: ['tables', variables.outletId]});
      void queryClient.invalidateQueries({queryKey: ['notifications', variables.outletId]});
    },
  });
}

export function useCreateTakeawayMutation(mode: DataSourceMode) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: CreateTakeawayPayload) => floorService.createTakeawayOrder(payload, mode),
    onSuccess: (_result, variables) => {
      void queryClient.invalidateQueries({queryKey: ['notifications', variables.outletId]});
    },
  });
}

export function computeFloorCounts(tables: FloorTable[]): FloorSummaryCounts {
  let available = 0;
  let occupied = 0;
  let billPending = 0;
  let totalSeats = 0;
  let seatedGuests = 0;

  for (const table of tables) {
    totalSeats += table.capacity;
    if (table.derivedStatus === 'AVAILABLE') {
      available += 1;
    } else if (table.derivedStatus === 'OCCUPIED') {
      occupied += 1;
      seatedGuests += table.activeOrder?.guestCount ?? 0;
    } else if (table.derivedStatus === 'BILL_PENDING') {
      billPending += 1;
      seatedGuests += table.activeOrder?.guestCount ?? 0;
    }
  }

  return {
    total: tables.length,
    available,
    occupied,
    billPending,
    totalSeats,
    seatedGuests,
  };
}
