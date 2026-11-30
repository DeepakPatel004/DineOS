import {operationsStore} from '@/src/features/operations/services/operations.store';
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

function simulateLatency(ms = 90): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export const floorDemoAdapter = {
  async getOutlets(): Promise<Outlet[]> {
    await simulateLatency(70);
    return operationsStore.outlets.map((o) => ({...o, activeShift: {...o.activeShift}}));
  },

  async getFloors(outletId: string): Promise<FloorZone[]> {
    await simulateLatency(70);
    return operationsStore.floors.filter((f) => f.outletId === outletId);
  },

  async getTables(outletId: string, floorId: string): Promise<FloorTable[]> {
    await simulateLatency(90);
    return operationsStore.getTablesForFloor(outletId, floorId);
  },

  async getNotifications(outletId: string): Promise<FloorNotification[]> {
    return operationsStore.getNotifications(outletId);
  },

  async startOrder(payload: StartOrderPayload, actorName = 'Aarav Kapoor'): Promise<FloorTable> {
    await simulateLatency(120);
    const {table} = operationsStore.startDineInOrder({
      outletId: payload.outletId,
      tableId: payload.tableId,
      guestCount: payload.guestCount,
      serverName: actorName,
      notes: payload.notes,
    });
    return table;
  },

  async requestBill(payload: RequestBillPayload): Promise<FloorTable> {
    await simulateLatency(120);
    operationsStore.requestBill({
      outletId: payload.outletId,
      orderId: payload.orderId,
    });
    const updated = operationsStore
      .getTablesForFloor(payload.outletId)
      .find((t) => t.id === payload.tableId);
    if (!updated) throw new Error('Table not found after billing update.');
    return updated;
  },

  async createTakeawayOrder(
    payload: CreateTakeawayPayload,
    actorName = 'Aarav Kapoor',
  ): Promise<TakeawayOrderResult> {
    await simulateLatency(120);
    const order = operationsStore.createTakeawayOrder({
      outletId: payload.outletId,
      customerLabel: payload.customerLabel,
      phone: payload.phone,
      notes: payload.notes,
      serverName: actorName,
    });
    return {
      id: order.id,
      orderNumber: order.orderNumber,
      outletId: order.outletId,
      customerLabel: order.customerLabel ?? 'Walk-in Guest',
      state: order.state,
      createdAt: order.openedAt,
    };
  },

  resetDemoState(): void {
    operationsStore.reset();
  },
};
