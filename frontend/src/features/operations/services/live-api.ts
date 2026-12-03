import {apiClient} from '@/src/services/api-client';
import {generateIdempotencyKey} from '@/src/utils/format';
import type {
  ActiveOrderSummary,
  ArchitecturalFixture,
  AuditLogEntry,
  BaseUnit,
  DashboardMetrics,
  DiscountScope,
  FloorNotification,
  FloorTable,
  FloorZone,
  Ingredient,
  InventoryMovement,
  KitchenPantrySnapshot,
  KitchenTicket,
  ManagedOrder,
  MenuCategory,
  MenuItem,
  MovementType,
  Outlet,
  PaymentMethod,
  PaymentRecord,
  RecipeComponent,
  StaffPerformanceEntry,
  StaffUser,
  TableShape,
  TakeawayOrderResult,
  UserRole,
} from '../types/operations.types';

const ROLE_LABELS: Record<UserRole, string> = {
  SUPER_ADMIN: 'Super Admin',
  BRAND_ADMIN: 'Brand Admin',
  OUTLET_STAFF: 'Outlet Staff',
  KITCHEN_STAFF: 'Kitchen Staff',
};

const DEFAULT_FLOOR_FIXTURES: ArchitecturalFixture[] = [
  {id: 'fix-entrance', kind: 'entrance', label: 'MAIN ENTRANCE', x: 110, y: 24, width: 185, height: 32},
  {id: 'fix-kitchen', kind: 'kitchen-pass', label: 'KITCHEN PASS', x: 420, y: 24, width: 230, height: 36},
];

function computeInitials(name: string): string {
  const clean = (name || '').replace(/\(.*?\)/g, '').trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function mapApiOutlet(raw: any): Outlet {
  return {
    id: raw.id,
    code: raw.code,
    brandName: raw.brandName ?? 'Urban Fork',
    name: raw.name,
    city: raw.address || raw.city || raw.name,
    currency: 'INR',
    isActive: raw.isActive ?? true,
    activeShift: {
      name: 'All-Day Dining',
      window: '11:00 – 23:30 IST',
    },
  };
}

export function mapApiUser(raw: any): StaffUser {
  const role: UserRole = raw.role;
  const fullName = raw.fullName ?? raw.name ?? raw.email;
  return {
    id: raw.id,
    brandId: raw.brandId,
    name: fullName,
    email: raw.email,
    initials: raw.initials || computeInitials(fullName),
    role,
    roleLabel: ROLE_LABELS[role] ?? role,
    hasPin: Boolean(raw.hasPin),
    pinChangedByUser: Boolean(raw.pinChangedByUser),
    assignedOutletIds: Array.isArray(raw.assignedOutletIds) ? raw.assignedOutletIds : [],
    accessibleOutletIds: Array.isArray(raw.accessibleOutletIds)
      ? raw.accessibleOutletIds
      : Array.isArray(raw.assignedOutletIds)
        ? raw.assignedOutletIds
        : [],
    isActive: raw.isActive ?? true,
    superAdminSession: raw.superAdminSession ?? null,
  };
}

export function mapApiFloor(raw: any, outletId: string): FloorZone {
  return {
    id: raw.id || raw.name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    outletId: raw.outletId || outletId,
    name: raw.name,
    code: raw.name
      .split(/\s+/)
      .map((w: string) => w[0])
      .join('')
      .toUpperCase()
      .slice(0, 3) || 'FLR',
    description: `${raw.tableCount ?? 0} tables`,
    canvasWidth: 740,
    canvasHeight: 440,
    fixtures: DEFAULT_FLOOR_FIXTURES,
  };
}

export function mapApiTable(raw: any): FloorTable {
  const activeOrder: ActiveOrderSummary | null = raw.activeOrder
    ? {
        id: raw.activeOrder.id,
        orderNumber: raw.activeOrder.orderNumber,
        orderType: 'DINE_IN',
        state: raw.activeOrder.state,
        guestCount: raw.activeOrder.guestCount ?? 1,
        openedAt: raw.activeOrder.openedAt,
        serverName: raw.activeOrder.serverName ?? 'Staff',
        notes: raw.activeOrder.notes ?? undefined,
        kotSummary: raw.activeOrder.kotSummary ?? {
          totalKots: 0,
          pendingCount: 0,
          preparingCount: 0,
          readyCount: 0,
        },
        items: (raw.activeOrder.items ?? []).map((it: any) => {
          const qty = Number(it.quantity ?? 0);
          const unitPrice = Number(it.unitPriceSnapshot ?? it.unitPrice ?? 0);
          const taxRate = Number(it.taxRateSnapshot ?? it.taxRate ?? 0);
          const computedLineTotal = Number((qty * unitPrice * (1 + taxRate / 100)).toFixed(2));
          return {
            id: it.id,
            itemId: it.menuItemId ?? it.itemId,
            nameSnapshot: it.itemNameSnapshot ?? it.name ?? it.nameSnapshot,
            quantity: qty,
            submittedQuantity:
              it.submittedQuantity !== undefined ? Number(it.submittedQuantity) : undefined,
            unitPriceSnapshot: unitPrice,
            taxRateSnapshot: taxRate,
            lineTotal: Number(it.lineTotal ?? computedLineTotal),
            kotStage: it.kotStage ?? (it.status === 'SUBMITTED' ? 'PREPARING' : 'NONE'),
            notes: it.notes ?? undefined,
          };
        }),
        billNumber: raw.activeOrder.billNumber ?? null,
        billFrozen: Boolean(raw.activeOrder.billFrozen),
        subtotal: Number(raw.activeOrder.subtotal ?? 0),
        discountAmount: Number(raw.activeOrder.discountAmount ?? 0),
        taxAmount: Number(raw.activeOrder.taxAmount ?? 0),
        totalAmount: Number(raw.activeOrder.totalAmount ?? 0),
        paidAmount: Number(raw.activeOrder.paidAmount ?? 0),
        outstandingBalance:
          raw.activeOrder.outstandingBalance !== undefined
            ? Number(raw.activeOrder.outstandingBalance)
            : Number(raw.activeOrder.totalAmount ?? 0),
      }
    : null;

  return {
    id: raw.id,
    outletId: raw.outletId,
    floorId: raw.floorId,
    tableNumber: raw.tableNumber,
    capacity: raw.capacity ?? raw.seatingCapacity ?? 4,
    shape: (raw.shape ?? 'square') as TableShape,
    x: Number(raw.posX ?? raw.x ?? 180),
    y: Number(raw.posY ?? raw.y ?? 180),
    width: Number(raw.width ?? 108),
    height: Number(raw.height ?? 98),
    derivedStatus: raw.derivedStatus ?? 'AVAILABLE',
    activeOrder,
  };
}

export function mapApiOrder(raw: any, payments: PaymentRecord[] = []): ManagedOrder {
  const discountType: 'NONE' | 'FIXED' | 'PERCENT' =
    raw.discountType === 'FIXED'
      ? 'FIXED'
      : raw.discountType === 'PERCENTAGE' || raw.discountType === 'PERCENT'
        ? 'PERCENT'
        : 'NONE';

  return {
    id: raw.id,
    orderNumber: raw.orderNumber,
    outletId: raw.outletId,
    orderType: raw.orderType,
    tableId: raw.tableId ?? null,
    tableNumber: raw.tableNumber ?? undefined,
    floorName: raw.floorName ?? undefined,
    customerLabel: raw.customerLabel ?? undefined,
    guestCount: raw.guestCount ?? 1,
    state: raw.state ?? raw.status,
    openedAt: raw.openedAt,
    closedAt: raw.closedAt ?? undefined,
    serverName: raw.serverName ?? 'Staff',
    notes: raw.notes || undefined,
    lines: (raw.lines ?? []).map((l: any) => ({
      id: l.id,
      itemId: l.menuItemId ?? l.itemId,
      nameSnapshot: l.itemNameSnapshot ?? l.nameSnapshot,
      quantity: l.quantity,
      submittedQuantity: l.submittedQuantity ?? 0,
      cancelledQuantity: l.cancelledQuantity ?? 0,
      unreadyCancellableQty:
        l.unreadyCancellableQty !== undefined ? Number(l.unreadyCancellableQty) : undefined,
      unitPriceSnapshot: Number(l.unitPriceSnapshot),
      taxRateSnapshot: Number(l.taxRateSnapshot),
      lineTotal: Number(l.lineTotal ?? 0),
      kotStage: l.kotStage ?? 'NONE',
      categoryDiscountSnapshot: 0,
      notes: l.notes || undefined,
    })),
    discount: {
      type: discountType,
      value: raw.discountValue ? Number(raw.discountValue) : 0,
    },
    billNumber: raw.billNumber ?? undefined,
    billFrozen: Boolean(raw.billFrozen),
    subtotal: raw.subtotal !== undefined ? Number(raw.subtotal) : undefined,
    discountAmount: raw.discountAmount !== undefined ? Number(raw.discountAmount) : undefined,
    taxAmount: raw.taxAmount !== undefined ? Number(raw.taxAmount) : undefined,
    totalAmount: raw.totalAmount !== undefined ? Number(raw.totalAmount) : undefined,
    payableTotal:
      raw.payableTotal !== undefined
        ? Number(raw.payableTotal)
        : raw.totalAmount !== undefined
          ? Number(raw.totalAmount)
          : undefined,
    paidAmount:
      raw.paidAmount !== undefined
        ? Number(raw.paidAmount)
        : payments.length > 0
          ? payments.reduce((sum, p) => sum + p.amount, 0)
          : undefined,
    outstandingBalance:
      raw.outstandingBalance !== undefined ? Number(raw.outstandingBalance) : undefined,
    payments,
    kots: Array.isArray(raw.kots)
      ? raw.kots.map((k: any) => ({id: k.id, kotNumber: k.kotNumber, status: k.status}))
      : [],
  };
}

export function mapApiCategory(raw: any): MenuCategory {
  return {
    id: raw.id,
    name: raw.name,
    displayOrder: raw.displayOrder ?? 0,
    isActive: Boolean(raw.isActive),
    discountPercent: Number(raw.discountPercent ?? 0),
    discountScope: raw.discountScope ?? 'ALL',
  };
}

export function mapApiMenuItem(raw: any): MenuItem {
  return {
    id: raw.id,
    categoryId: raw.categoryId,
    name: raw.name,
    description: raw.description ?? '',
    basePrice: Number(raw.basePrice),
    gstRate: Number(raw.taxRate ?? raw.gstRate ?? 5),
    taxRate: Number(raw.taxRate ?? raw.gstRate ?? 5),
    imageUrl: raw.imageUrl ?? undefined,
    isActive: Boolean(raw.isActive),
    isVeg: Boolean(raw.isVeg),
    discountPercent: Number(raw.discountPercent ?? 0),
    discountScope: raw.discountScope ?? 'ALL',
    outletAvailability: raw.outletAvailability ?? (raw.outletId ? {[raw.outletId]: Boolean(raw.outletAvailable)} : {}),
    hasRecipe: raw.hasRecipe,
    maxPreparableQty:
      raw.maxPreparableQty !== undefined ? (raw.maxPreparableQty === null ? null : Number(raw.maxPreparableQty)) : undefined,
    stockStatus: raw.stockStatus,
    lowStockReason: raw.lowStockReason ?? null,
    recipeAvailability: Array.isArray(raw.recipeAvailability) ? raw.recipeAvailability : undefined,
  };
}

function classifyAuditCategory(action: string, entityType: string): AuditLogEntry['category'] {
  const act = (action || '').toUpperCase();
  const ent = (entityType || '').toLowerCase();
  if (act.includes('OUTLET') || ent === 'outlet') return 'OUTLET';
  if (act.includes('TABLE') || act.includes('FLOOR') || ent === 'dining_table' || ent === 'floor') return 'FLOOR';
  if (act.includes('MENU') || act.includes('CATEGORY') || act.includes('RECIPE') || ent.includes('menu')) return 'MENU';
  if (act.includes('STOCK') || act.includes('INGREDIENT') || act.includes('INVENTORY') || ent.includes('ingredient')) return 'INVENTORY';
  if (act.includes('USER') || act.includes('PIN') || ent === 'app_user') return 'STAFF';
  return 'ORDER';
}

function formatAuditRole(role: unknown): string {
  const map: Record<string, string> = {
    SUPER_ADMIN: 'Super Admin',
    BRAND_ADMIN: 'Brand Admin',
    OUTLET_STAFF: 'Outlet Staff',
    KITCHEN_STAFF: 'Kitchen Staff',
  };
  return typeof role === 'string' && map[role] ? map[role] : String(role ?? '');
}

function formatAuditFieldName(field: string): string {
  const labels: Record<string, string> = {
    tableNumber: 'Table Number',
    seatingCapacity: 'Seating Capacity',
    floorName: 'Floor',
    posX: 'Horizontal Position',
    posY: 'Vertical Position',
    shape: 'Table Shape',
    fullName: 'Full Name',
    assignedOutletIds: 'Assigned Outlets',
    isActive: 'Active Status',
    basePrice: 'Base Price',
    taxRate: 'GST %',
    discountPercent: 'Discount %',
    discountScope: 'Discount Outlets',
    imageUrl: 'Dish Photo',
    lowStockThreshold: 'Low-Stock Threshold',
    outletId: 'Restaurant Scope',
    categoryId: 'Category',
  };
  if (labels[field]) return labels[field];
  return field
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

const ROUTINE_AUDIT_ACTIONS = new Set([
  'USER_LOGIN',
  'USER_LOGOUT',
  'PIN_UPDATED',
  'MENU_ITEM_IMAGE_UPDATED',
  'DISH_IMAGE_UPLOADED',
  'MENU_IMAGE_UPLOADED',
  'BILL_GENERATED',
  'PAYMENT_RECORDED',
  'RAZORPAY_PAYMENT_VERIFIED',
  'RAZORPAY_WEBHOOK_CAPTURED',
  'ORDER_CLOSED',
]);

function isRoutineAuditEvent(action: string, meta: Record<string, any>): boolean {
  if (ROUTINE_AUDIT_ACTIONS.has(action)) return true;
  if (action === 'TABLE_UPDATED') {
    if (meta.positionOnly === true) return true;
    if (
      Array.isArray(meta.updatedFields) &&
      meta.updatedFields.length > 0 &&
      meta.updatedFields.every((f: string) => f === 'posX' || f === 'posY')
    ) {
      return true;
    }
  }
  return false;
}

function formatAuditActionLabel(action: string): string {
  const labels: Record<string, string> = {
    USER_LOGIN: 'Signed In',
    USER_LOGOUT: 'Signed Out',
    SUPER_ADMIN_IMPERSONATE: 'Testing Role Switch',
    SUPER_ADMIN_RESTORED: 'Returned to Super Admin',
    PIN_UPDATED: 'Lock PIN Updated',
    USER_CREATED: 'Staff Account Created',
    USER_UPDATED: 'Staff Account Updated',
    USER_DEACTIVATED: 'Staff Account Deactivated',
    USER_DELETED: 'Staff Account Removed',
    OUTLET_CREATED: 'Restaurant Added',
    OUTLET_UPDATED: 'Restaurant Updated',
    OUTLET_DEACTIVATED: 'Restaurant Archived',
    OUTLET_DELETED: 'Restaurant Removed',
    FLOOR_RENAMED: 'Floor Renamed',
    FLOOR_REMOVED: 'Floor Removed',
    TABLE_CREATED: 'Table Added',
    TABLE_UPDATED: 'Table Updated',
    TABLE_REMOVED: 'Table Removed',
    CATEGORY_CREATED: 'Category Created',
    CATEGORY_UPDATED: 'Category Updated',
    CATEGORY_DELETED: 'Category Deleted',
    MENU_ITEM_CREATED: 'Dish Added',
    MENU_ITEM_UPDATED: 'Dish Updated',
    MENU_ITEM_DELETED: 'Dish Deleted',
    MENU_ITEM_DEACTIVATED: 'Dish Archived',
    OUTLET_AVAILABILITY_UPDATED: 'Outlet Availability Changed',
    MENU_ITEM_IMAGE_UPDATED: 'Dish Photo Updated',
    DISH_IMAGE_UPLOADED: 'Dish Photo Uploaded',
    MENU_IMAGE_UPLOADED: 'Dish Photo Uploaded',
    INGREDIENT_CREATED: 'Ingredient Added',
    INGREDIENT_UPDATED: 'Ingredient Updated',
    INVENTORY_ADJUSTMENT: 'Stock Adjusted',
    STOCK_ADJUSTED: 'Stock Adjusted',
    RECIPE_UPDATED: 'Recipe Updated',
    ORDER_CREATED: 'Order Opened',
    ORDER_CANCELLED: 'Order Cancelled',
    KOT_SUBMITTED: 'KOT Sent to Kitchen',
    KOT_STATUS_UPDATED: 'Kitchen Status Changed',
    ITEM_CANCELLED: 'Submitted Item Cancelled',
    BILL_GENERATED: 'Bill Generated',
    DISCOUNT_UPDATED: 'Order Discount Updated',
    DISCOUNT_APPLIED: 'Order Discount Applied',
    PAYMENT_RECORDED: 'Payment Recorded',
    RAZORPAY_PAYMENT_VERIFIED: 'Online Payment Verified',
    RAZORPAY_WEBHOOK_CAPTURED: 'Online Webhook Captured',
    ORDER_CLOSED: 'Order Settled & Closed',
  };
  return (
    labels[action] ??
    action
      .toLowerCase()
      .split('_')
      .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ''))
      .join(' ')
  );
}

function formatAuditDetail(action: string, entityType: string, meta: Record<string, any>): string {
  if (typeof meta.description === 'string' && meta.description.trim()) {
    return meta.description.trim();
  }

  const parts: string[] = [];

  if (action === 'USER_LOGIN') {
    if (meta.role) return `Session started as ${formatAuditRole(meta.role)}`;
    return 'Session started';
  }
  if (action === 'USER_LOGOUT') return 'Session ended';
  if (action === 'PIN_UPDATED') return '4-digit tablet lock PIN updated';

  if (action === 'SUPER_ADMIN_IMPERSONATE') {
    const target = meta.targetEmail || 'staff account';
    const role = meta.targetRole ? ` (${formatAuditRole(meta.targetRole)})` : '';
    return `Switched testing view to ${target}${role}`;
  }
  if (action === 'SUPER_ADMIN_RESTORED') {
    return 'Returned session to Super Admin hub';
  }

  if (action === 'INVENTORY_ADJUSTMENT' || action === 'STOCK_ADJUSTED') {
    const ingName = meta.ingredientName || 'Ingredient';
    const qty = meta.quantityDelta !== undefined ? Number(meta.quantityDelta) : null;
    const prefix = qty !== null ? `${ingName}: ${qty > 0 ? `+${qty}` : qty}` : ingName;
    const reason = meta.reason ? ` — ${meta.reason}` : '';
    return `${prefix}${reason}`;
  }

  if (action === 'RECIPE_UPDATED') {
    const itemName = meta.itemName || 'Dish';
    const count = meta.componentCount !== undefined ? ` (${meta.componentCount} ingredients)` : '';
    return `${itemName} recipe updated${count}`;
  }

  if (action === 'OUTLET_AVAILABILITY_UPDATED') {
    const itemName = meta.itemName || 'Dish';
    return `${itemName} marked ${meta.isAvailable ? 'Available' : 'Unavailable'}`;
  }

  if (action === 'ITEM_CANCELLED') {
    const item = meta.itemName || 'Item';
    const qty = meta.quantity ?? 1;
    const orderNum = meta.orderNumber ? `${meta.orderNumber} · ` : '';
    const rev = meta.stockReversed ? ' · Stock reversed' : '';
    return `${orderNum}${qty}× ${item}${meta.reason ? ` (${meta.reason})` : ''}${rev}`;
  }

  if (action === 'DISCOUNT_UPDATED' || action === 'DISCOUNT_APPLIED') {
    const orderNum = meta.orderNumber ? `Order ${meta.orderNumber} · ` : '';
    if (!meta.discountType || meta.discountType === 'NONE') {
      return `${orderNum}Discount removed`;
    }
    const valStr =
      meta.discountType === 'PERCENTAGE' || meta.discountType === 'PERCENT'
        ? `${meta.discountValue}%`
        : `₹${meta.discountValue}`;
    return `${orderNum}${valStr} discount applied`;
  }

  if (action === 'INGREDIENT_UPDATED') {
    const ingName = meta.ingredientName || meta.name;
    if (meta.lowStockThreshold !== undefined || (meta.outletThresholdsCount ?? 0) > 0) {
      const scopeLabel =
        meta.scope === 'OUTLET'
          ? 'for selected outlet'
          : meta.scope === 'DEFAULT_AND_OVERRIDES'
          ? 'default & per-outlet thresholds updated'
          : 'for all outlets';
      const thText =
        meta.lowStockThreshold !== undefined && meta.lowStockThreshold !== null
          ? `Threshold set to ${meta.lowStockThreshold} (${scopeLabel})`
          : scopeLabel;
      return `${ingName ? `${ingName}: ` : ''}${thText}`;
    }
    if (Array.isArray(meta.updatedFields) && meta.updatedFields.length > 0) {
      const fields = meta.updatedFields.map((f: string) => formatAuditFieldName(f)).join(', ');
      return `${ingName ? `${ingName} — ` : ''}Updated ${fields}`;
    }
  }

  if (meta.tableNumber) {
    parts.push(`Table ${meta.tableNumber}`);
  }
  if (meta.floorName) {
    parts.push(`Floor: ${meta.floorName}`);
  }
  if (meta.seatingCapacity !== undefined) {
    parts.push(`${meta.seatingCapacity} seats`);
  }
  if (meta.fullName) {
    parts.push(String(meta.fullName));
  } else if (meta.name) {
    parts.push(String(meta.name));
  }
  if (meta.email) {
    parts.push(String(meta.email));
  }
  if (meta.role) {
    parts.push(`Role: ${formatAuditRole(meta.role)}`);
  }
  if (meta.baseUnit) {
    parts.push(`Unit: ${meta.baseUnit}`);
  }
  if (meta.basePrice !== undefined) {
    parts.push(`Price: ₹${meta.basePrice}`);
  }
  if (meta.discountPercent !== undefined && Number(meta.discountPercent) > 0) {
    parts.push(`Discount: ${meta.discountPercent}%`);
  }
  if (meta.orderNumber) {
    parts.push(`Order ${meta.orderNumber}`);
  }
  if (meta.billNumber) {
    parts.push(`Bill ${meta.billNumber}`);
  }
  if (meta.kotNumber) {
    parts.push(`KOT ${meta.kotNumber}`);
  }
  if (meta.method && meta.amount !== undefined) {
    parts.push(`${meta.method} ₹${meta.amount}`);
  }
  if (Array.isArray(meta.assignedOutletIds)) {
    const count = meta.assignedOutletIds.length;
    parts.push(`${count} ${count === 1 ? 'outlet' : 'outlets'} assigned`);
  }
  if (Array.isArray(meta.updatedFields) && meta.updatedFields.length > 0) {
    const labels = meta.updatedFields
      .filter((f: string) => f !== 'posX' && f !== 'posY')
      .map((f: string) => formatAuditFieldName(f));
    if (labels.length > 0) {
      parts.push(`Changed: ${labels.join(', ')}`);
    } else if (meta.updatedFields.includes('posX') || meta.updatedFields.includes('posY')) {
      parts.push('Repositioned on floor plan');
    }
  }
  if (meta.reason) {
    parts.push(`Reason: ${meta.reason}`);
  }
  if (meta.softDeleted) {
    parts.push('Kept for historical records');
  }

  if (parts.length > 0) {
    return parts.join(' · ');
  }

  const cleanEntity = (entityType || '').replace(/[_-]+/g, ' ').trim();
  return cleanEntity ? `${cleanEntity[0].toUpperCase()}${cleanEntity.slice(1)} updated` : 'Record updated';
}

export function mapApiAuditLog(raw: any): AuditLogEntry {
  const meta = raw.metadata && typeof raw.metadata === 'object' ? raw.metadata : {};
  const rawAction = String(raw.action || 'UPDATED').toUpperCase();
  const routine = isRoutineAuditEvent(rawAction, meta);
  return {
    id: raw.id,
    outletId: raw.outletId ?? 'ALL',
    outletName: raw.outletName ?? null,
    category: classifyAuditCategory(rawAction, raw.entityType),
    importance: routine ? 'ROUTINE' : 'IMPORTANT',
    rawAction,
    positionOnly: Boolean(meta.positionOnly),
    action: formatAuditActionLabel(rawAction),
    detail: formatAuditDetail(rawAction, raw.entityType, meta),
    actorName: raw.actorName ?? 'System',
    createdAt: raw.createdAt,
  };
}

export const liveApi = {
  // --- AUTH ---
  async login(email: string, password: string): Promise<{token: string; user: StaffUser; outlets: Outlet[]}> {
    const res = await apiClient.post<{token: string; user: any; outlets: any[]}>('/api/auth/login', {
      email,
      password,
    });
    apiClient.setAuthToken(res.token);
    return {
      token: res.token,
      user: mapApiUser(res.user),
      outlets: (res.outlets ?? []).map(mapApiOutlet),
    };
  },

  async me(): Promise<{user: StaffUser; outlets: Outlet[]}> {
    const res = await apiClient.get<{user: any; outlets: any[]}>('/api/auth/me');
    return {
      user: mapApiUser(res.user),
      outlets: (res.outlets ?? []).map(mapApiOutlet),
    };
  },

  async logout(): Promise<void> {
    try {
      if (apiClient.getAuthToken()) {
        await apiClient.post('/api/auth/logout', {});
      }
    } catch {
      // Ignore network errors on sign out
    } finally {
      apiClient.setAuthToken(null);
    }
  },

  async verifyPin(pin: string): Promise<{verified: boolean}> {
    return apiClient.post<{verified: boolean}>('/api/auth/verify-pin', {pin});
  },

  async updateLockPin(params: {currentPin?: string; newPin: string}): Promise<{hasPin: boolean}> {
    return apiClient.patch<{hasPin: boolean}>('/api/auth/pin', params);
  },

  async listTestAccounts(): Promise<{accounts: StaffUser[]; outlets: Outlet[]}> {
    const res = await apiClient.get<{accounts: any[]; outlets: any[]}>('/api/auth/test-accounts');
    return {
      accounts: (res.accounts ?? []).map(mapApiUser),
      outlets: (res.outlets ?? []).map(mapApiOutlet),
    };
  },

  async impersonateUser(userId: string): Promise<{token: string; user: StaffUser; outlets: Outlet[]}> {
    const res = await apiClient.post<{token: string; user: any; outlets: any[]}>('/api/auth/impersonate', {
      userId,
    });
    apiClient.setAuthToken(res.token);
    return {
      token: res.token,
      user: mapApiUser(res.user),
      outlets: (res.outlets ?? []).map(mapApiOutlet),
    };
  },

  // --- OUTLETS ---
  async listOutlets(includeInactive = true): Promise<Outlet[]> {
    const rows = await apiClient.get<any[]>(`/api/outlets?includeInactive=${includeInactive ? 'true' : 'false'}`);
    return rows.map(mapApiOutlet);
  },

  async createOutlet(input: {name: string; city?: string; code: string}): Promise<Outlet> {
    const row = await apiClient.post<any>('/api/outlets', {
      name: input.name,
      address: input.city || input.name,
      code: input.code,
    });
    return mapApiOutlet(row);
  },

  async updateOutlet(
    outletId: string,
    input: {name?: string; city?: string; code?: string; isActive?: boolean},
  ): Promise<Outlet> {
    const row = await apiClient.patch<any>(`/api/outlets/${outletId}`, {
      name: input.name,
      address: input.city,
      code: input.code,
      isActive: input.isActive,
    });
    return mapApiOutlet(row);
  },

  async deleteOutlet(outletId: string): Promise<{deleted: boolean; deactivated: boolean}> {
    return apiClient.delete(`/api/outlets/${outletId}`);
  },

  // --- USERS & AUDIT LOGS ---
  async listUsers(): Promise<StaffUser[]> {
    const rows = await apiClient.get<any[]>('/api/users');
    return rows.map(mapApiUser);
  },

  async createUser(input: {
    fullName: string;
    email: string;
    password: string;
    role: UserRole;
    assignedOutletIds: string[];
    pin?: string;
  }): Promise<StaffUser> {
    const row = await apiClient.post<any>('/api/users', input);
    return mapApiUser(row);
  },

  async updateUser(
    userId: string,
    input: {fullName?: string; role?: UserRole; assignedOutletIds?: string[]; isActive?: boolean; pin?: string | null},
  ): Promise<StaffUser> {
    const row = await apiClient.patch<any>(`/api/users/${userId}`, input);
    return mapApiUser(row);
  },

  async deleteUser(userId: string): Promise<{deleted: boolean; deactivated: boolean}> {
    return apiClient.delete(`/api/users/${userId}`);
  },

  async listAuditLogs(params?: {
    outletId?: string;
    range?: 'TODAY' | 'YESTERDAY' | 'LAST_7_DAYS' | 'LAST_30_DAYS' | 'ALL';
    limit?: number;
  }): Promise<AuditLogEntry[]> {
    const qs = new URLSearchParams();
    if (params?.outletId && params.outletId !== 'ALL') qs.set('outletId', params.outletId);
    if (params?.range && params.range !== 'ALL') qs.set('range', params.range);
    qs.set('limit', String(params?.limit ?? 100));
    const rows = await apiClient.get<any[]>(`/api/audit-logs?${qs.toString()}`);
    return rows.map(mapApiAuditLog);
  },

  // --- FLOORS & TABLES ---
  async listFloors(outletId: string): Promise<FloorZone[]> {
    const rows = await apiClient.get<any[]>(`/api/outlets/${outletId}/floors`);
    return rows.map((r) => mapApiFloor(r, outletId));
  },

  async listTablesByFloor(outletId: string, floorId: string): Promise<FloorTable[]> {
    const rows = await apiClient.get<any[]>(`/api/outlets/${outletId}/floors/${encodeURIComponent(floorId)}/tables`);
    return rows.map(mapApiTable);
  },

  async listAllOutletTables(outletId: string): Promise<FloorTable[]> {
    const rows = await apiClient.get<any[]>(`/api/outlets/${outletId}/tables`);
    return rows.map(mapApiTable);
  },

  async renameFloor(outletId: string, floorId: string, name: string): Promise<FloorZone> {
    const raw = await apiClient.patch<any>(`/api/outlets/${outletId}/floors/${encodeURIComponent(floorId)}`, {name});
    return mapApiFloor(raw, outletId);
  },

  async deleteFloor(outletId: string, floorId: string): Promise<void> {
    await apiClient.delete(`/api/outlets/${outletId}/floors/${encodeURIComponent(floorId)}`);
  },

  async createTable(
    outletId: string,
    input: {
      tableNumber: string;
      floorName: string;
      seatingCapacity: number;
      shape?: TableShape;
      posX?: number;
      posY?: number;
    },
  ): Promise<FloorTable> {
    const row = await apiClient.post<any>(`/api/outlets/${outletId}/tables`, input);
    return mapApiTable(row);
  },

  async updateTable(
    tableId: string,
    input: {
      tableNumber?: string;
      floorName?: string;
      seatingCapacity?: number;
      shape?: TableShape;
      posX?: number;
      posY?: number;
      isActive?: boolean;
    },
  ): Promise<FloorTable> {
    const row = await apiClient.patch<any>(`/api/tables/${tableId}`, input);
    return mapApiTable(row);
  },

  async deleteTable(tableId: string): Promise<void> {
    await apiClient.delete(`/api/tables/${tableId}`);
  },

  // --- MENU & RECIPES ---
  async listCategories(includeInactive = true): Promise<MenuCategory[]> {
    const rows = await apiClient.get<any[]>(`/api/menu/categories?includeInactive=${includeInactive ? 'true' : 'false'}`);
    return rows.map(mapApiCategory);
  },

  async createCategory(input: {name: string; displayOrder?: number}): Promise<MenuCategory> {
    const row = await apiClient.post<any>('/api/menu/categories', input);
    return mapApiCategory(row);
  },

  async updateCategory(
    categoryId: string,
    input: {name?: string; displayOrder?: number; isActive?: boolean; discountPercent?: number; discountScope?: DiscountScope},
  ): Promise<MenuCategory> {
    const row = await apiClient.patch<any>(`/api/menu/categories/${categoryId}`, input);
    return mapApiCategory(row);
  },

  async deleteCategory(categoryId: string): Promise<{id: string; deleted: boolean}> {
    return apiClient.delete(`/api/menu/categories/${categoryId}`);
  },

  async listBrandMenuItems(includeInactive = true): Promise<MenuItem[]> {
    const rows = await apiClient.get<any[]>(`/api/menu/items?includeInactive=${includeInactive ? 'true' : 'false'}`);
    return rows.map(mapApiMenuItem);
  },

  async listOutletMenuBundle(outletId: string): Promise<{categories: MenuCategory[]; items: MenuItem[]}> {
    const res = await apiClient.get<{categories: any[]; items: any[]}>(`/api/outlets/${outletId}/menu`);
    return {
      categories: (res.categories ?? []).map(mapApiCategory),
      items: (res.items ?? []).map(mapApiMenuItem),
    };
  },

  async createMenuItem(input: {
    categoryId: string;
    name: string;
    description: string;
    basePrice: number;
    taxRate: number;
    imageUrl?: string | null;
    isVeg: boolean;
    discountPercent?: number;
    discountScope?: DiscountScope;
    availableOutletIds?: string[];
  }): Promise<MenuItem> {
    const row = await apiClient.post<any>('/api/menu/items', input);
    return mapApiMenuItem(row);
  },

  async updateMenuItem(
    itemId: string,
    input: {
      categoryId?: string;
      name?: string;
      description?: string;
      basePrice?: number;
      taxRate?: number;
      imageUrl?: string | null;
      isVeg?: boolean;
      isActive?: boolean;
      discountPercent?: number;
      discountScope?: DiscountScope;
    },
  ): Promise<MenuItem> {
    const row = await apiClient.patch<any>(`/api/menu/items/${itemId}`, input);
    return mapApiMenuItem(row);
  },

  async setItemAvailability(outletId: string, itemId: string, isAvailable: boolean): Promise<MenuItem> {
    const row = await apiClient.patch<any>(`/api/outlets/${outletId}/menu/items/${itemId}/availability`, {
      isAvailable,
    });
    return mapApiMenuItem(row);
  },

  async deleteMenuItem(
    itemId: string,
    permanent = true,
  ): Promise<{id: string; deleted: boolean; archived?: boolean; isActive: boolean}> {
    return apiClient.delete(`/api/menu/items/${itemId}?permanent=${permanent ? 'true' : 'false'}`);
  },

  // --- INVENTORY & RECIPES ---
  async listIngredients(): Promise<Ingredient[]> {
    const rows = await apiClient.get<any[]>('/api/inventory/ingredients');
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      baseUnit: r.baseUnit as BaseUnit,
      lowStockThreshold: Number(r.lowStockThreshold),
      outletBalances: r.outletBalances ?? {},
      outletQueued: r.outletQueued ?? {},
      outletThresholds: r.outletThresholds ?? {},
      outletThresholdOverrides: r.outletThresholdOverrides ?? {},
    }));
  },

  async createIngredient(input: {
    name: string;
    baseUnit: BaseUnit;
    lowStockThreshold: number;
    openingBalances: Array<{outletId: string; quantity: number}>;
  }): Promise<Ingredient> {
    const r = await apiClient.post<any>('/api/inventory/ingredients', input);
    return {
      id: r.id,
      name: r.name,
      baseUnit: r.baseUnit as BaseUnit,
      lowStockThreshold: Number(r.lowStockThreshold),
      outletBalances: r.outletBalances ?? {},
      outletQueued: r.outletQueued ?? {},
      outletThresholds: r.outletThresholds ?? {},
      outletThresholdOverrides: r.outletThresholdOverrides ?? {},
    };
  },

  async updateIngredient(
    ingredientId: string,
    input: {
      lowStockThreshold?: number | null;
      outletId?: string;
      preserveOutletOverrides?: boolean;
      outletThresholds?: Array<{outletId: string; lowStockThreshold: number | null}>;
      name?: string;
      baseUnit?: BaseUnit;
      isActive?: boolean;
    },
  ): Promise<Ingredient> {
    const r = await apiClient.patch<any>(`/api/inventory/ingredients/${ingredientId}`, input);
    return {
      id: r.id,
      name: r.name,
      baseUnit: r.baseUnit as BaseUnit,
      lowStockThreshold: Number(r.lowStockThreshold),
      outletBalances: r.outletBalances ?? {},
      outletQueued: r.outletQueued ?? {},
      outletThresholds: r.outletThresholds ?? {},
      outletThresholdOverrides: r.outletThresholdOverrides ?? {},
    };
  },

  async adjustStock(input: {
    outletId: string;
    ingredientId: string;
    movementType: 'OPENING' | 'ADDITION' | 'MANUAL_ADJUSTMENT';
    quantityDelta: number;
    reason: string;
  }): Promise<void> {
    await apiClient.post('/api/inventory/adjustments', input);
  },

  async listInventoryLedger(outletId: string, movementType?: MovementType): Promise<InventoryMovement[]> {
    const qs = new URLSearchParams({outletId, limit: '200'});
    if (movementType) qs.set('movementType', movementType);
    const rows = await apiClient.get<any[]>(`/api/inventory/ledger?${qs.toString()}`);
    return rows.map((m) => ({
      id: m.id,
      outletId: m.outletId,
      ingredientId: m.ingredientId,
      ingredientName: m.ingredientName,
      baseUnit: m.baseUnit as BaseUnit,
      movementType: m.movementType,
      delta: Number(m.quantityDelta),
      balanceAfter:
        m.balanceAfter !== null && m.balanceAfter !== undefined
          ? Number(m.balanceAfter)
          : undefined,
      reason: m.reason,
      referenceCode: m.kotNumber ?? undefined,
      createdAt: m.createdAt,
      actorName: m.actorName ?? 'Staff',
    }));
  },

  async listAllRecipes(): Promise<Record<string, RecipeComponent[]>> {
    const res = await apiClient.get<
      | Array<{menuItemId: string; components: any[]}>
      | {recipes?: Array<{menuItemId: string; components: any[]}>}
    >('/api/inventory/recipes');
    const entries = Array.isArray(res) ? res : (res?.recipes ?? []);
    const map: Record<string, RecipeComponent[]> = {};
    for (const entry of entries) {
      map[entry.menuItemId] = (entry.components ?? []).map((c) => ({
        ingredientId: c.ingredientId,
        ingredientName: c.ingredientName,
        baseUnit: c.baseUnit,
        quantityPerUnit: Number(c.quantityPerUnit),
      }));
    }
    return map;
  },

  async saveItemRecipe(
    menuItemId: string,
    components: Array<{ingredientId: string; quantityPerUnit: number}>,
  ): Promise<void> {
    await apiClient.put(`/api/menu/items/${menuItemId}/recipe`, {components});
  },

  // --- ORDERS & BILLING & PAYMENTS ---
  async listOrders(outletId: string, status?: string): Promise<ManagedOrder[]> {
    const qs = new URLSearchParams({outletId});
    if (status) qs.set('status', status);
    const rows = await apiClient.get<any[]>(`/api/outlets/${outletId}/orders?${qs.toString()}`);
    return rows.map((r) => mapApiOrder(r));
  },

  async getOrderDetail(orderId: string): Promise<{order: ManagedOrder; bill: any}> {
    const [rawOrder, billRes] = await Promise.all([
      apiClient.get<any>(`/api/orders/${orderId}`),
      apiClient.get<{bill: any}>(`/api/orders/${orderId}/bill`).catch(() => ({bill: null})),
    ]);
    const payments: PaymentRecord[] = (billRes?.bill?.payments ?? []).map((p: any) => ({
      id: p.id,
      outletId: p.outletId,
      orderId: p.orderId,
      billNumber: p.billNumber,
      method: p.method,
      amount: Number(p.amount),
      reference: p.reference ?? undefined,
      gatewayProvider: p.gatewayProvider,
      recordedBy: p.recordedByName ?? p.recordedBy ?? 'Staff',
      createdAt: p.createdAt,
    }));
    return {
      order: mapApiOrder(rawOrder, payments),
      bill: billRes?.bill ?? null,
    };
  },

  async createOrder(
    outletId: string,
    input: {
      orderType: 'DINE_IN' | 'TAKEAWAY';
      tableId?: string | null;
      guestCount?: number;
      customerLabel?: string;
      customerPhone?: string;
      notes?: string;
    },
  ): Promise<ManagedOrder> {
    const raw = await apiClient.post<any>(`/api/outlets/${outletId}/orders`, input, {
      idempotencyKey: generateIdempotencyKey('create-order'),
    });
    return mapApiOrder(raw);
  },

  async createTakeawayOrder(input: {
    outletId: string;
    customerLabel: string;
    phone?: string;
    notes?: string;
  }): Promise<TakeawayOrderResult> {
    const order = await this.createOrder(input.outletId, {
      orderType: 'TAKEAWAY',
      customerLabel: input.customerLabel,
      customerPhone: input.phone,
      notes: input.notes,
    });
    return {
      id: order.id,
      orderNumber: order.orderNumber,
      outletId: order.outletId,
      customerLabel: order.customerLabel ?? input.customerLabel,
      state: order.state,
      createdAt: order.openedAt,
    };
  },

  async addOrderItem(
    orderId: string,
    input: {menuItemId: string; quantity: number; notes?: string; enforceStockCheck?: boolean},
  ): Promise<ManagedOrder> {
    const raw = await apiClient.post<any>(`/api/orders/${orderId}/items`, {
      ...input,
      enforceStockCheck: input.enforceStockCheck ?? true,
    });
    return mapApiOrder(raw);
  },

  async updateOrderItem(
    orderId: string,
    lineId: string,
    input: {quantity?: number; notes?: string; enforceStockCheck?: boolean},
  ): Promise<ManagedOrder> {
    const raw = await apiClient.patch<any>(`/api/orders/${orderId}/items/${lineId}`, {
      ...input,
      enforceStockCheck: input.enforceStockCheck ?? (input.quantity !== undefined ? true : undefined),
    });
    return mapApiOrder(raw);
  },

  async deleteOrderItem(orderId: string, lineId: string): Promise<ManagedOrder> {
    const raw = await apiClient.delete<any>(`/api/orders/${orderId}/items/${lineId}`);
    return mapApiOrder(raw);
  },

  async clearDraftOrderItems(orderId: string): Promise<ManagedOrder> {
    const raw = await apiClient.delete<any>(`/api/orders/${orderId}/items`);
    return mapApiOrder(raw);
  },

  async sendToKitchen(
    orderId: string,
    options?: {enforceStockCheck?: boolean},
  ): Promise<{kot: any; order: ManagedOrder; stockWarnings: any[]}> {
    const res = await apiClient.post<{kot: any; order: any; stockWarnings: any[]}>(
      `/api/orders/${orderId}/send-to-kitchen`,
      {enforceStockCheck: options?.enforceStockCheck ?? true},
      {idempotencyKey: generateIdempotencyKey('kot')},
    );
    return {
      kot: res.kot,
      order: mapApiOrder(res.order),
      stockWarnings: res.stockWarnings ?? [],
    };
  },

  async cancelSubmittedItem(
    orderId: string,
    lineId: string,
    input: {quantity: number; reason: string},
  ): Promise<ManagedOrder> {
    const raw = await apiClient.post<any>(`/api/orders/${orderId}/items/${lineId}/cancel`, input);
    return mapApiOrder(raw);
  },

  async cancelEmptyOrder(orderId: string): Promise<{id: string; orderNumber: string; status: string}> {
    return apiClient.delete(`/api/orders/${orderId}`);
  },

  async generateBill(orderId: string): Promise<any> {
    const res = await apiClient.post<{bill: any}>(`/api/orders/${orderId}/bill`, {});
    return res.bill;
  },

  async applyOrderDiscount(
    orderId: string,
    input: {discountType: 'NONE' | 'FIXED' | 'PERCENT'; discountValue: number | null},
  ): Promise<any> {
    const res = await apiClient.patch<{bill: any}>(`/api/orders/${orderId}/discount`, input);
    return res.bill;
  },

  async recordPayment(
    orderId: string,
    input: {method: PaymentMethod; amount: number; reference?: string},
  ): Promise<{payment: any; bill: any}> {
    return apiClient.post<{payment: any; bill: any}>(`/api/orders/${orderId}/payments`, input, {
      idempotencyKey: generateIdempotencyKey('pay'),
    });
  },

  async createRazorpayOrder(
    orderId: string,
    input: {method: 'UPI' | 'CARD'; amount?: number},
  ): Promise<{
    intentId: string;
    keyId: string;
    razorpayOrderId: string;
    orderId: string;
    billId: string;
    billNumber: string;
    method: 'UPI' | 'CARD';
    amount: number;
    amountPaise: number;
    currency: string;
    receipt: string;
  }> {
    return apiClient.post(`/api/orders/${orderId}/payments/razorpay/order`, input);
  },

  async verifyRazorpayPayment(
    orderId: string,
    input: {
      razorpayOrderId: string;
      razorpayPaymentId: string;
      razorpaySignature: string;
      method?: 'UPI' | 'CARD';
    },
  ): Promise<{payment: any; bill: any; alreadyCaptured: boolean}> {
    return apiClient.post(`/api/orders/${orderId}/payments/razorpay/verify`, input);
  },

  async closeOrder(orderId: string): Promise<any> {
    return apiClient.post(`/api/orders/${orderId}/close`, {});
  },

  // --- KITCHEN DISPLAY ---
  async listKitchenTickets(
    outletId: string,
    options?: {window?: 'LIVE' | 'TODAY' | 'LAST_7_DAYS' | 'LAST_30_DAYS' | 'ALL'},
  ): Promise<KitchenTicket[]> {
    const qs = new URLSearchParams();
    if (options?.window) qs.set('window', options.window);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    const rows = await apiClient.get<any[]>(`/api/outlets/${outletId}/kitchen/tickets${suffix}`);
    return rows.map((t) => ({
      id: t.id,
      kotNumber: t.kotNumber,
      outletId: t.outletId,
      orderId: t.orderId,
      orderNumber: t.orderNumber,
      orderType: t.orderType,
      orderStatus: t.orderStatus ?? null,
      tableNumber: t.tableNumber ?? undefined,
      floorName: t.floorName ?? undefined,
      customerLabel: t.customerLabel ?? undefined,
      status: t.status,
      createdAt: t.createdAt,
      startedAt: t.startedAt ?? undefined,
      readyAt: t.readyAt ?? undefined,
      cancelledAt: t.cancelledAt ?? undefined,
      stockDeducted: Boolean(t.stockDeducted),
      lines: (t.lines ?? []).map((l: any) => ({
        id: l.id,
        orderLineId: l.orderLineId,
        itemId: l.itemId,
        nameSnapshot: l.nameSnapshot,
        quantity: l.quantity,
        cancelledQuantity: l.cancelledQuantity ?? 0,
        notes: l.notes ?? undefined,
        recipeSnapshot: l.recipeSnapshot ?? [],
      })),
    }));
  },

  async getKitchenPantry(outletId: string): Promise<KitchenPantrySnapshot> {
    return apiClient.get<KitchenPantrySnapshot>(`/api/outlets/${outletId}/kitchen/pantry`);
  },

  async updateKitchenTicketStatus(ticketId: string, status: 'PREPARING' | 'READY'): Promise<KitchenTicket> {
    const t = await apiClient.patch<any>(`/api/kitchen/tickets/${ticketId}/status`, {status});
    return {
      id: t.id,
      kotNumber: t.kotNumber,
      outletId: t.outletId,
      orderId: t.orderId,
      orderNumber: t.orderNumber,
      orderType: t.orderType,
      tableNumber: t.tableNumber ?? undefined,
      floorName: t.floorName ?? undefined,
      customerLabel: t.customerLabel ?? undefined,
      status: t.status,
      createdAt: t.createdAt,
      startedAt: t.startedAt ?? undefined,
      readyAt: t.readyAt ?? undefined,
      cancelledAt: t.cancelledAt ?? undefined,
      stockDeducted: Boolean(t.stockDeducted),
      lines: t.lines ?? [],
    };
  },

  // --- DASHBOARD ---
  async getDashboardMetrics(
    outletId: 'ALL' | string,
    range: 'TODAY' | 'YESTERDAY' | 'LAST_7_DAYS' | 'ALL',
  ): Promise<DashboardMetrics> {
    const qs = new URLSearchParams({
      outletId: outletId || 'ALL',
      range: range || 'TODAY',
    });
    return apiClient.get<DashboardMetrics>(`/api/dashboard/metrics?${qs.toString()}`);
  },

  async getStaffPerformance(
    outletId: 'ALL' | string,
    range: 'TODAY' | 'YESTERDAY' | 'LAST_7_DAYS' | 'ALL',
  ): Promise<StaffPerformanceEntry[]> {
    const qs = new URLSearchParams({
      outletId: outletId || 'ALL',
      range: range || 'TODAY',
    });
    const res = await apiClient.get<{staff: StaffPerformanceEntry[]}>(
      `/api/dashboard/staff-performance?${qs.toString()}`,
    );
    return res.staff ?? [];
  },

  // --- NOTIFICATIONS DERIVED LIVE ---
  buildKitchenNotifications(tickets: KitchenTicket[]): FloorNotification[] {
    return tickets
      .filter((k) => k.status === 'NEW' || k.status === 'PREPARING')
      .map((k) => ({
        id: `notif-kot-${k.id}`,
        title: `${k.kotNumber} · ${k.tableNumber ? `Table ${k.tableNumber}` : k.customerLabel ?? 'Takeaway'}`,
        detail: `${k.lines.reduce((s, l) => s + Math.max(0, l.quantity - l.cancelledQuantity), 0)} item(s) · ${k.status}`,
        timeAgo: k.status === 'NEW' ? 'Just arrived' : 'Cooking',
        category: 'kitchen' as const,
      }));
  },
};
