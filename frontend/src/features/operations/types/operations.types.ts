import type {
  ActiveOrderSummary,
  ArchitecturalFixture,
  DataSourceMode,
  FloorNotification,
  FloorTable,
  FloorZone,
  KotStage,
  NavSection,
  OrderLineItem,
  OrderState,
  Outlet,
  TableDerivedStatus,
  TableShape,
  TakeawayOrderResult,
} from '@/src/features/floor/types/floor.types';

export type UserRole = 'SUPER_ADMIN' | 'BRAND_ADMIN' | 'OUTLET_STAFF' | 'KITCHEN_STAFF';

export interface StaffUser {
  id: string;
  brandId?: string;
  name: string;
  email: string;
  initials: string;
  role: UserRole;
  roleLabel: string;
  hasPin?: boolean;
  pinChangedByUser?: boolean;
  assignedOutletIds: string[];
  accessibleOutletIds?: string[];
  isActive: boolean;
  superAdminSession?: {
    id: string;
    email: string;
    fullName: string;
  } | null;
}

export type DiscountScope = 'ALL' | string[];

export interface MenuCategory {
  id: string;
  name: string;
  displayOrder: number;
  isActive: boolean;
  /** Optional promotional category discount percentage (0 - 90) managed by Brand Admin */
  discountPercent: number;
  /** 'ALL' for all outlets or an array of selected outletIds */
  discountScope: DiscountScope;
}

export interface MenuItem {
  id: string;
  categoryId: string;
  name: string;
  description: string;
  basePrice: number;
  gstRate: number;
  taxRate?: number;
  imageUrl?: string;
  isActive: boolean;
  isVeg: boolean;
  /** Optional item-level discount percentage (0 - 90) managed by Brand Admin */
  discountPercent: number;
  /** 'ALL' for all outlets or an array of selected outletIds */
  discountScope: DiscountScope;
  /** Independent per-outlet availability map: outletId -> boolean */
  outletAvailability: Record<string, boolean>;
}

export interface EffectiveItemPricing {
  basePrice: number;
  effectivePrice: number;
  discountPercent: number;
  discountSource: 'ITEM' | 'CATEGORY' | 'NONE';
  discountScope: DiscountScope;
}

export interface AuditLogEntry {
  id: string;
  outletId: string | 'ALL';
  outletName?: string | null;
  category: 'OUTLET' | 'FLOOR' | 'MENU' | 'INVENTORY' | 'STAFF' | 'ORDER';
  importance: 'IMPORTANT' | 'ROUTINE';
  rawAction?: string;
  positionOnly?: boolean;
  action: string;
  detail: string;
  actorName: string;
  createdAt: string;
}

export type BaseUnit = 'g' | 'ml' | 'piece';

export interface Ingredient {
  id: string;
  name: string;
  baseUnit: BaseUnit;
  lowStockThreshold: number;
  /** Independent per-outlet balances: outletId -> numeric quantity */
  outletBalances: Record<string, number>;
  /** Effective per-outlet low-stock alert threshold: outletId -> numeric threshold */
  outletThresholds?: Record<string, number>;
  /** Explicit per-outlet overrides only: outletId -> custom threshold */
  outletThresholdOverrides?: Record<string, number>;
}

export interface RecipeComponent {
  ingredientId: string;
  ingredientName?: string;
  baseUnit?: BaseUnit;
  quantityPerUnit: number;
}

export type MovementType =
  | 'OPENING'
  | 'ADDITION'
  | 'MANUAL_ADJUSTMENT'
  | 'KOT_CONSUMPTION'
  | 'CANCEL_REVERSAL';

export interface InventoryMovement {
  id: string;
  outletId: string;
  ingredientId: string;
  ingredientName: string;
  baseUnit: BaseUnit;
  movementType: MovementType;
  delta: number;
  balanceAfter?: number;
  reason: string;
  referenceCode?: string;
  createdAt: string;
  actorName: string;
}

export interface KotRecipeSnapshot {
  ingredientId: string;
  ingredientName: string;
  baseUnit: BaseUnit;
  quantityPerDish: number;
}

export interface KotLine {
  id: string;
  orderLineId: string;
  itemId: string;
  nameSnapshot: string;
  quantity: number;
  cancelledQuantity: number;
  notes?: string;
  recipeSnapshot: KotRecipeSnapshot[];
}

export type KotStatus = 'NEW' | 'PREPARING' | 'READY' | 'CANCELLED';

export interface KitchenTicket {
  id: string;
  kotNumber: string;
  outletId: string;
  orderId: string;
  orderNumber: string;
  orderType: 'DINE_IN' | 'TAKEAWAY';
  tableNumber?: string;
  customerLabel?: string;
  status: KotStatus;
  createdAt: string;
  startedAt?: string;
  readyAt?: string;
  cancelledAt?: string;
  stockDeducted: boolean;
  lines: KotLine[];
}

export type PaymentMethod = 'CASH' | 'UPI' | 'CARD';

export interface PaymentRecord {
  id: string;
  outletId: string;
  orderId: string;
  billNumber?: string;
  method: PaymentMethod;
  amount: number;
  reference?: string;
  gatewayProvider?: 'MANUAL' | 'RAZORPAY';
  recordedBy: string;
  createdAt: string;
}

export interface OrderDiscount {
  type: 'NONE' | 'FIXED' | 'PERCENT';
  value: number;
  label?: string;
}

export interface ManagedOrderLine extends OrderLineItem {
  submittedQuantity: number;
  cancelledQuantity: number;
  unreadyCancellableQty?: number;
  categoryDiscountSnapshot: number;
  cancelReason?: string;
}

export interface ManagedOrder {
  id: string;
  orderNumber: string;
  outletId: string;
  orderType: 'DINE_IN' | 'TAKEAWAY';
  tableId: string | null;
  tableNumber?: string;
  customerLabel?: string;
  guestCount: number;
  state: OrderState;
  openedAt: string;
  closedAt?: string;
  serverName: string;
  notes?: string;
  lines: ManagedOrderLine[];
  discount: OrderDiscount;
  billNumber?: string;
  billFrozen: boolean;
  subtotal?: number;
  discountAmount?: number;
  taxAmount?: number;
  totalAmount?: number;
  payableTotal?: number;
  paidAmount?: number;
  outstandingBalance?: number;
  payments: PaymentRecord[];
  kots?: Array<{id: string; kotNumber: string; status: KotStatus}>;
}

export interface BillCalculationLine {
  orderLineId: string;
  name: string;
  chargeableQty: number;
  unitPrice: number;
  taxRate: number;
  lineBase: number;
  discountShare: number;
  netBase: number;
  taxAmount: number;
  lineTotal: number;
}

export interface BillCalculation {
  lines: BillCalculationLine[];
  subtotal: number;
  discountTotal: number;
  taxableTotal: number;
  taxTotal: number;
  payableTotal: number;
  paidTotal: number;
  outstandingBalance: number;
}

export interface DashboardMetrics {
  collectedRevenue: number;
  closedOrderCount: number;
  averageOrderValue: number;
  taxCollected?: number;
  discountTotal?: number;
  paymentBreakdown: Record<PaymentMethod, number>;
  openOrdersCount: number;
  pendingKotsCount: number;
  lowStockCount: number;
  outletBreakdown: Array<{
    outletId: string;
    outletName: string;
    code: string;
    collectedRevenue: number;
    closedOrders: number;
    openOrders: number;
    lowStockCount: number;
  }>;
}

export const ROLE_PERMISSIONS: Record<
  UserRole,
  {
    allowedNav: NavSection[];
    defaultNav: NavSection;
    canSwitchOutlet: boolean;
    canManageMenu: boolean;
    canManageInventory: boolean;
    canManageTables: boolean;
    canManageStaff: boolean;
    canViewPrices: boolean;
    canOperatePos: boolean;
    canOperateKds: boolean;
    canUseLockScreen: boolean;
  }
> = {
  SUPER_ADMIN: {
    allowedNav: ['dashboard', 'menu', 'inventory', 'floor'],
    defaultNav: 'dashboard',
    canSwitchOutlet: true,
    canManageMenu: true,
    canManageInventory: true,
    canManageTables: true,
    canManageStaff: true,
    canViewPrices: true,
    canOperatePos: false,
    canOperateKds: false,
    canUseLockScreen: false,
  },
  BRAND_ADMIN: {
    allowedNav: ['dashboard', 'menu', 'inventory', 'floor'],
    defaultNav: 'dashboard',
    canSwitchOutlet: true,
    canManageMenu: true,
    canManageInventory: true,
    canManageTables: true,
    canManageStaff: true,
    canViewPrices: true,
    canOperatePos: false,
    canOperateKds: false,
    canUseLockScreen: false,
  },
  OUTLET_STAFF: {
    allowedNav: ['floor', 'orders'],
    defaultNav: 'floor',
    canSwitchOutlet: false,
    canManageMenu: false,
    canManageInventory: false,
    canManageTables: false,
    canManageStaff: false,
    canViewPrices: true,
    canOperatePos: true,
    canOperateKds: false,
    canUseLockScreen: true,
  },
  KITCHEN_STAFF: {
    allowedNav: ['kitchen'],
    defaultNav: 'kitchen',
    canSwitchOutlet: false,
    canManageMenu: false,
    canManageInventory: false,
    canManageTables: false,
    canManageStaff: false,
    canViewPrices: false,
    canOperatePos: false,
    canOperateKds: true,
    canUseLockScreen: true,
  },
};

export type {
  ActiveOrderSummary,
  ArchitecturalFixture,
  DataSourceMode,
  FloorNotification,
  FloorTable,
  FloorZone,
  KotStage,
  NavSection,
  OrderLineItem,
  OrderState,
  Outlet,
  TableDerivedStatus,
  TableShape,
  TakeawayOrderResult,
};
