import {useMutation, useQuery, useQueryClient} from '@tanstack/react-query';
import {floorService} from '../services/floor.service';
import type {
  CreateTakeawayPayload,
  FloorSummaryCounts,
  FloorTable,
  RequestBillPayload,
  StartOrderPayload,
} from '../types/floor.types';

export const floorQueryKeys = {
  outlets: () => ['outlets', 'live'] as const,
  floors: (outletId: string) => ['floors', outletId, 'live'] as const,
  tables: (outletId: string, floorId: string) => ['tables', outletId, floorId, 'live'] as const,
  notifications: (outletId: string) => ['notifications', outletId, 'live'] as const,
};

export function useOutlets(enabled = true) {
  return useQuery({
    queryKey: floorQueryKeys.outlets(),
    queryFn: () => floorService.fetchOutlets(),
    enabled,
    staleTime: 60_000,
    retry: 1,
  });
}

export function useFloors(outletId: string) {
  return useQuery({
    queryKey: floorQueryKeys.floors(outletId),
    queryFn: () => floorService.fetchFloors(outletId),
    enabled: Boolean(outletId),
    staleTime: 30_000,
    retry: 1,
  });
}

export function useFloorTables(
  outletId: string,
  floorId: string,
  refetchIntervalMs: number | false = 10_000,
) {
  return useQuery({
    queryKey: floorQueryKeys.tables(outletId, floorId),
    queryFn: () => floorService.fetchTables(outletId, floorId),
    enabled: Boolean(outletId && floorId),
    staleTime: 8_000,
    refetchInterval: refetchIntervalMs,
    retry: 1,
  });
}

export function useFloorNotifications(outletId: string, enabled = true) {
  return useQuery({
    queryKey: floorQueryKeys.notifications(outletId),
    queryFn: () => floorService.fetchNotifications(outletId),
    enabled: Boolean(outletId && enabled),
    staleTime: 8_000,
    refetchInterval: 8_000,
  });
}

export function useStartOrderMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: StartOrderPayload) => floorService.startOrder(payload),
    onSuccess: (_res, variables) => {
      void queryClient.invalidateQueries({queryKey: ['tables', variables.outletId]});
      void queryClient.invalidateQueries({queryKey: ['floors', variables.outletId]});
      void queryClient.invalidateQueries({queryKey: ['orders', variables.outletId]});
      void queryClient.invalidateQueries({queryKey: ['notifications', variables.outletId]});
    },
  });
}

export function useRequestBillMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: RequestBillPayload) => floorService.requestBill(payload),
    onSuccess: (_res, variables) => {
      void queryClient.invalidateQueries({queryKey: ['tables', variables.outletId]});
      void queryClient.invalidateQueries({queryKey: ['orders', variables.outletId]});
      void queryClient.invalidateQueries({queryKey: ['notifications', variables.outletId]});
    },
  });
}

export function useCreateTakeawayMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: CreateTakeawayPayload) => floorService.createTakeawayOrder(payload),
    onSuccess: (_result, variables) => {
      void queryClient.invalidateQueries({queryKey: ['orders', variables.outletId]});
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
