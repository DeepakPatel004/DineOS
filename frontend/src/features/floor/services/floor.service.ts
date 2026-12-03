import {liveApi} from '@/src/features/operations/services/live-api';
import type {
  CreateTakeawayPayload,
  FloorNotification,
  FloorTable,
  FloorZone,
  Outlet,
  RequestBillPayload,
  StartOrderPayload,
  TakeawayOrderResult,
} from '../types/floor.types';

export const floorService = {
  async fetchOutlets(): Promise<Outlet[]> {
    return liveApi.listOutlets(false);
  },

  async fetchFloors(outletId: string): Promise<FloorZone[]> {
    return liveApi.listFloors(outletId);
  },

  async fetchTables(outletId: string, floorId: string): Promise<FloorTable[]> {
    return liveApi.listTablesByFloor(outletId, floorId);
  },

  async fetchNotifications(outletId: string): Promise<FloorNotification[]> {
    try {
      const tables = await liveApi.listAllOutletTables(outletId);
      const notifs: FloorNotification[] = [];
      for (const t of tables) {
        if (t.derivedStatus === 'BILL_PENDING' && t.activeOrder) {
          notifs.push({
            id: `notif-bill-${t.id}`,
            title: `Bill pending at ${t.tableNumber}`,
            detail: `${t.activeOrder.orderNumber} · ${t.activeOrder.guestCount} guests`,
            timeAgo: 'Billing',
            category: 'billing',
            tableId: t.id,
            floorId: t.floorId,
          });
        }
      }
      return notifs;
    } catch {
      return [];
    }
  },

  async startOrder(payload: StartOrderPayload): Promise<void> {
    await liveApi.createOrder(payload.outletId, {
      orderType: 'DINE_IN',
      tableId: payload.tableId,
      guestCount: payload.guestCount,
      notes: payload.notes,
    });
  },

  async requestBill(payload: RequestBillPayload): Promise<void> {
    await liveApi.generateBill(payload.orderId);
  },

  async createTakeawayOrder(payload: CreateTakeawayPayload): Promise<TakeawayOrderResult> {
    return liveApi.createTakeawayOrder(payload);
  },
};
