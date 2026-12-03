export type NavSection = 'floor' | 'orders' | 'kitchen' | 'menu' | 'inventory' | 'dashboard';

export type TableDerivedStatus = 'AVAILABLE' | 'OCCUPIED' | 'BILL_PENDING';

export type OrderState = 'DRAFT' | 'ACTIVE' | 'READY_FOR_BILLING' | 'CLOSED' | 'CANCELLED';

export type KotStage = 'NONE' | 'NEW' | 'PREPARING' | 'READY';

export type TableShape = 'round' | 'square' | 'rectangle' | 'booth' | 'bar-top';

export type DataSourceMode = 'demo' | 'live';

export type StatePreviewOverride = 'none' | 'loading' | 'empty' | 'error';

export type FloorViewMode = 'map' | 'list';

export type StatusFilter = 'ALL' | TableDerivedStatus;

export interface Outlet {
  id: string;
  code: string;
  brandName: string;
  name: string;
  city: string;
  currency: 'INR';
  isActive?: boolean;
  activeShift: {
    name: string;
    window: string;
  };
}

export interface StaffProfile {
  id: string;
  name: string;
  initials: string;
  role: 'BRAND_ADMIN' | 'OUTLET_STAFF' | 'KITCHEN_STAFF';
  roleLabel: string;
  pinCode: string;
  assignedOutletIds: string[];
}

export interface ArchitecturalFixture {
  id: string;
  kind: 'entrance' | 'kitchen-pass' | 'bar-counter' | 'window-wall' | 'planter' | 'pillar' | 'zone-label';
  label?: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface FloorZone {
  id: string;
  outletId: string;
  name: string;
  code: string;
  description: string;
  canvasWidth: number;
  canvasHeight: number;
  fixtures: ArchitecturalFixture[];
}

export interface OrderLineItem {
  id: string;
  itemId: string;
  nameSnapshot: string;
  quantity: number;
  submittedQuantity?: number;
  unitPriceSnapshot: number;
  taxRateSnapshot: number;
  lineTotal: number;
  kotStage: KotStage;
  notes?: string;
}

export interface ActiveOrderSummary {
  id: string;
  orderNumber: string;
  orderType: 'DINE_IN' | 'TAKEAWAY';
  state: OrderState;
  guestCount: number;
  openedAt: string;
  serverName: string;
  notes?: string;
  kotSummary: {
    totalKots: number;
    pendingCount: number;
    preparingCount: number;
    readyCount: number;
  };
  items: OrderLineItem[];
  billNumber?: string | null;
  billFrozen?: boolean;
  subtotal: number;
  discountAmount?: number;
  taxAmount: number;
  totalAmount: number;
  paidAmount?: number;
  outstandingBalance?: number;
}

export interface FloorTable {
  id: string;
  outletId: string;
  floorId: string;
  tableNumber: string;
  capacity: number;
  shape: TableShape;
  x: number;
  y: number;
  width: number;
  height: number;
  /**
   * Derived strictly from active open dine-in order (never manually mutated independently):
   * - no open order -> AVAILABLE
   * - DRAFT or ACTIVE -> OCCUPIED
   * - READY_FOR_BILLING -> BILL_PENDING
   */
  derivedStatus: TableDerivedStatus;
  activeOrder: ActiveOrderSummary | null;
}

export interface FloorSummaryCounts {
  total: number;
  available: number;
  occupied: number;
  billPending: number;
  totalSeats: number;
  seatedGuests: number;
}

export interface StartOrderPayload {
  outletId: string;
  tableId: string;
  guestCount: number;
  notes?: string;
}

export interface RequestBillPayload {
  outletId: string;
  orderId: string;
  tableId: string;
}

export interface CreateTakeawayPayload {
  outletId: string;
  customerLabel: string;
  phone?: string;
  notes?: string;
}

export interface TakeawayOrderResult {
  id: string;
  orderNumber: string;
  outletId: string;
  customerLabel: string;
  state: OrderState;
  createdAt: string;
}

export interface FloorNotification {
  id: string;
  title: string;
  detail: string;
  timeAgo: string;
  category: 'billing' | 'kitchen' | 'table' | 'inventory';
  outletId?: string;
  tableId?: string;
  floorId?: string;
}
