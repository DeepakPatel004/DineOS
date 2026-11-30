import {apiClient} from '@/src/services/api-client';
import {generateIdempotencyKey} from '@/src/utils/format';
import {floorDemoAdapter} from './floor.demo-adapter';
import {FLOOR_API_ENDPOINTS} from './floor.endpoints';
import type {
  CreateTakeawayPayload,
  DataSourceMode,
  FloorNotification,
  FloorTable,
  FloorZone,
  Outlet,
  RequestBillPayload,
  StartOrderPayload,
  TakeawayOrderResult,
} from '../types/floor.types';

export const floorService = {
  async fetchOutlets(mode: DataSourceMode): Promise<Outlet[]> {
    if (mode === 'demo') {
      return floorDemoAdapter.getOutlets();
    }
    return apiClient.get<Outlet[]>(FLOOR_API_ENDPOINTS.outlets());
  },

  async fetchFloors(outletId: string, mode: DataSourceMode): Promise<FloorZone[]> {
    if (mode === 'demo') {
      return floorDemoAdapter.getFloors(outletId);
    }
    return apiClient.get<FloorZone[]>(FLOOR_API_ENDPOINTS.floorsByOutlet(outletId), {outletId});
  },

  async fetchTables(outletId: string, floorId: string, mode: DataSourceMode): Promise<FloorTable[]> {
    if (mode === 'demo') {
      return floorDemoAdapter.getTables(outletId, floorId);
    }
    return apiClient.get<FloorTable[]>(FLOOR_API_ENDPOINTS.tablesByFloor(outletId, floorId), {outletId});
  },

  async fetchNotifications(outletId: string, mode: DataSourceMode): Promise<FloorNotification[]> {
    if (mode === 'demo') {
      return floorDemoAdapter.getNotifications(outletId);
    }
    // Live notifications endpoint will be connected when backend event stream/summary ships.
    return [];
  },

  async startOrder(payload: StartOrderPayload, mode: DataSourceMode): Promise<FloorTable> {
    if (mode === 'demo') {
      return floorDemoAdapter.startOrder(payload);
    }
    return apiClient.post<FloorTable>(
      FLOOR_API_ENDPOINTS.startDineInOrder(payload.outletId),
      {
        order_type: 'DINE_IN',
        table_id: payload.tableId,
        guest_count: payload.guestCount,
        notes: payload.notes,
      },
      {
        outletId: payload.outletId,
        idempotencyKey: generateIdempotencyKey('start-order'),
      },
    );
  },

  async requestBill(payload: RequestBillPayload, mode: DataSourceMode): Promise<FloorTable> {
    if (mode === 'demo') {
      return floorDemoAdapter.requestBill(payload);
    }
    return apiClient.post<FloorTable>(
      FLOOR_API_ENDPOINTS.requestBill(payload.outletId, payload.orderId),
      {},
      {
        outletId: payload.outletId,
        idempotencyKey: generateIdempotencyKey('request-bill'),
      },
    );
  },

  async createTakeawayOrder(
    payload: CreateTakeawayPayload,
    mode: DataSourceMode,
  ): Promise<TakeawayOrderResult> {
    if (mode === 'demo') {
      return floorDemoAdapter.createTakeawayOrder(payload);
    }
    return apiClient.post<TakeawayOrderResult>(
      FLOOR_API_ENDPOINTS.createTakeawayOrder(payload.outletId),
      {
        order_type: 'TAKEAWAY',
        customer_label: payload.customerLabel,
        phone: payload.phone,
        notes: payload.notes,
      },
      {
        outletId: payload.outletId,
        idempotencyKey: generateIdempotencyKey('takeaway'),
      },
    );
  },
};
