/**
 * Centralized REST API endpoint definitions for DineOS Floor & Table Management.
 *
 * NOTE: The external Express + PostgreSQL backend is currently under development.
 * Keep all URL paths isolated here so UI components remain completely decoupled
 * from backend route naming when the final OpenAPI / Postman contract is connected.
 */
export const FLOOR_API_ENDPOINTS = {
  outlets: () => '/outlets',
  floorsByOutlet: (outletId: string) => `/outlets/${encodeURIComponent(outletId)}/floors`,
  tablesByFloor: (outletId: string, floorId: string) =>
    `/outlets/${encodeURIComponent(outletId)}/floors/${encodeURIComponent(floorId)}/tables`,
  activeOrderByTable: (outletId: string, tableId: string) =>
    `/outlets/${encodeURIComponent(outletId)}/tables/${encodeURIComponent(tableId)}/active-order`,
  startDineInOrder: (outletId: string) => `/outlets/${encodeURIComponent(outletId)}/orders`,
  requestBill: (outletId: string, orderId: string) =>
    `/outlets/${encodeURIComponent(outletId)}/orders/${encodeURIComponent(orderId)}/bill`,
  createTakeawayOrder: (outletId: string) => `/outlets/${encodeURIComponent(outletId)}/orders`,
} as const;
