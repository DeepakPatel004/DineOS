import type {
  ActiveOrderSummary,
  FloorNotification,
  FloorTable,
  FloorZone,
  KotStage,
  Outlet,
  TableDerivedStatus,
  TableShape,
} from '@/src/features/floor/types/floor.types';
import type {
  AuditLogEntry,
  BaseUnit,
  BillCalculation,
  BillCalculationLine,
  DashboardMetrics,
  DiscountScope,
  EffectiveItemPricing,
  Ingredient,
  InventoryMovement,
  KitchenTicket,
  KotRecipeSnapshot,
  ManagedOrder,
  ManagedOrderLine,
  MenuCategory,
  MenuItem,
  OrderDiscount,
  PaymentMethod,
  PaymentRecord,
  RecipeComponent,
  StaffUser,
  UserRole,
} from '../types/operations.types';

function minutesAgo(minutes: number): string {
  return new Date(Date.now() - minutes * 60 * 1000).toISOString();
}

function roundHalfUp2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function doesDiscountScopeMatchOutlet(
  scope: DiscountScope,
  outletId: string,
): boolean {
  if (scope === 'ALL') return true;
  return Array.isArray(scope) && scope.includes(outletId);
}

/**
 * Exact billing arithmetic from DineOS Candidate Working Document (Part C.4a):
 * - Tax-exclusive base prices
 * - Fixed or percentage discount capped at subtotal
 * - Proportional discount allocation at paise precision using largest-remainder rule (ties -> earliest line)
 * - Per-line tax calculated on net discounted base using snapshotted GST rate, round-half-up to 2 decimals
 */
export function calculateOrderBill(order: ManagedOrder): BillCalculation {
  const chargeableLines = order.lines
    .map((line) => ({
      line,
      chargeableQty: Math.max(0, line.quantity - line.cancelledQuantity),
    }))
    .filter((entry) => entry.chargeableQty > 0);

  const lineBases = chargeableLines.map(({line, chargeableQty}) => {
    const gross = roundHalfUp2(chargeableQty * line.unitPriceSnapshot);
    const catDiscount =
      line.categoryDiscountSnapshot > 0
        ? roundHalfUp2((gross * line.categoryDiscountSnapshot) / 100)
        : 0;
    return {
      line,
      chargeableQty,
      baseAfterCategory: roundHalfUp2(gross - catDiscount),
    };
  });

  const subtotal = roundHalfUp2(
    lineBases.reduce((sum, entry) => sum + entry.baseAfterCategory, 0),
  );

  let discountTotal = 0;
  if (order.discount.type === 'FIXED' && order.discount.value > 0) {
    discountTotal = Math.min(subtotal, roundHalfUp2(order.discount.value));
  } else if (order.discount.type === 'PERCENT' && order.discount.value > 0) {
    const pct = Math.min(100, order.discount.value);
    discountTotal = Math.min(subtotal, roundHalfUp2((subtotal * pct) / 100));
  }

  // Largest-remainder proportional allocation at paise precision
  const totalDiscountPaise = Math.round(discountTotal * 100);
  const rawShares = lineBases.map((entry, idx) => {
    if (subtotal <= 0 || totalDiscountPaise <= 0) {
      return {idx, floorPaise: 0, remainder: 0};
    }
    const exactPaise = (entry.baseAfterCategory / subtotal) * totalDiscountPaise;
    const floorPaise = Math.floor(exactPaise);
    return {idx, floorPaise, remainder: exactPaise - floorPaise};
  });

  let remainingPaise =
    totalDiscountPaise - rawShares.reduce((sum, s) => sum + s.floorPaise, 0);
  const sortedByRemainder = [...rawShares].sort((a, b) => {
    if (b.remainder !== a.remainder) return b.remainder - a.remainder;
    return a.idx - b.idx;
  });

  const allocatedPaise = new Map<number, number>();
  for (const item of rawShares) {
    allocatedPaise.set(item.idx, item.floorPaise);
  }
  for (let i = 0; i < sortedByRemainder.length && remainingPaise > 0; i++) {
    const target = sortedByRemainder[i];
    allocatedPaise.set(target.idx, (allocatedPaise.get(target.idx) ?? 0) + 1);
    remainingPaise -= 1;
  }

  const lines: BillCalculationLine[] = lineBases.map((entry, idx) => {
    const share = roundHalfUp2((allocatedPaise.get(idx) ?? 0) / 100);
    const netBase = roundHalfUp2(entry.baseAfterCategory - share);
    const taxAmount = roundHalfUp2((netBase * entry.line.taxRateSnapshot) / 100);
    const lineTotal = roundHalfUp2(netBase + taxAmount);

    return {
      orderLineId: entry.line.id,
      name: entry.line.nameSnapshot,
      chargeableQty: entry.chargeableQty,
      unitPrice: entry.line.unitPriceSnapshot,
      taxRate: entry.line.taxRateSnapshot,
      lineBase: entry.baseAfterCategory,
      discountShare: share,
      netBase,
      taxAmount,
      lineTotal,
    };
  });

  const taxableTotal = roundHalfUp2(lines.reduce((s, l) => s + l.netBase, 0));
  const taxTotal = roundHalfUp2(lines.reduce((s, l) => s + l.taxAmount, 0));
  const payableTotal = roundHalfUp2(lines.reduce((s, l) => s + l.lineTotal, 0));
  const paidTotal = roundHalfUp2(order.payments.reduce((s, p) => s + p.amount, 0));
  const outstandingBalance = roundHalfUp2(Math.max(0, payableTotal - paidTotal));

  return {
    lines,
    subtotal,
    discountTotal,
    taxableTotal,
    taxTotal,
    payableTotal,
    paidTotal,
    outstandingBalance,
  };
}

interface TableBlueprint {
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
}

function createInitialOutlets(): Outlet[] {
  return [
    {
      id: 'outlet-chd',
      code: 'CHD',
      brandName: 'Urban Fork',
      name: 'Chandigarh',
      city: 'Chandigarh',
      currency: 'INR',
      isActive: true,
      activeShift: {name: 'Dinner Shift', window: '6:00 – 11:30 PM'},
    },
    {
      id: 'outlet-moh',
      code: 'MOH',
      brandName: 'Urban Fork',
      name: 'Mohali',
      city: 'Mohali',
      currency: 'INR',
      isActive: true,
      activeShift: {name: 'Dinner Shift', window: '6:00 – 11:30 PM'},
    },
  ];
}

function createInitialFloors(): FloorZone[] {
  return [
    {
      id: 'floor-chd-main',
      outletId: 'outlet-chd',
      name: 'Main Dining',
      code: 'MD',
      description: 'Primary dining area.',
      canvasWidth: 960,
      canvasHeight: 560,
      fixtures: [],
    },
    {
      id: 'floor-moh-main',
      outletId: 'outlet-moh',
      name: 'Main Dining',
      code: 'MD',
      description: 'Primary dining area.',
      canvasWidth: 960,
      canvasHeight: 560,
      fixtures: [],
    },
  ];
}

function createInitialStaff(): StaffUser[] {
  return [
    {
      id: 'user-admin-1',
      name: 'Aarav Kapoor',
      email: 'admin@urbanfork.in',
      password: 'demo1234',
      initials: 'AK',
      role: 'BRAND_ADMIN',
      roleLabel: 'Brand Admin',
      pinCode: '',
      assignedOutletIds: ['outlet-chd', 'outlet-moh'],
      isActive: true,
    },
    {
      id: 'user-chd-staff',
      name: 'Rohan Mehta',
      email: 'rohan.chd@urbanfork.in',
      password: 'demo1234',
      initials: 'RM',
      role: 'OUTLET_STAFF',
      roleLabel: 'Outlet Staff · Chandigarh',
      pinCode: '1111',
      pinChangedByStaff: false,
      assignedOutletIds: ['outlet-chd'],
      isActive: true,
    },
    {
      id: 'user-chd-kitchen',
      name: 'Vikram Gill',
      email: 'kitchen.chd@urbanfork.in',
      password: 'demo1234',
      initials: 'VG',
      role: 'KITCHEN_STAFF',
      roleLabel: 'Kitchen Staff · Chandigarh',
      pinCode: '2222',
      pinChangedByStaff: false,
      assignedOutletIds: ['outlet-chd'],
      isActive: true,
    },
    {
      id: 'user-moh-staff',
      name: 'Neha Sharma',
      email: 'neha.moh@urbanfork.in',
      password: 'demo1234',
      initials: 'NS',
      role: 'OUTLET_STAFF',
      roleLabel: 'Outlet Staff · Mohali',
      pinCode: '3333',
      pinChangedByStaff: false,
      assignedOutletIds: ['outlet-moh'],
      isActive: true,
    },
    {
      id: 'user-moh-kitchen',
      name: 'Harpreet Kaur',
      email: 'kitchen.moh@urbanfork.in',
      password: 'demo1234',
      initials: 'HK',
      role: 'KITCHEN_STAFF',
      roleLabel: 'Kitchen Staff · Mohali',
      pinCode: '4444',
      pinChangedByStaff: false,
      assignedOutletIds: ['outlet-moh'],
      isActive: true,
    },
  ];
}

function createInitialCategories(): MenuCategory[] {
  return [
    {id: 'cat-starters', name: 'Starters', displayOrder: 1, isActive: true, discountPercent: 0, discountScope: 'ALL'},
    {id: 'cat-pizza', name: 'Pizza', displayOrder: 2, isActive: true, discountPercent: 0, discountScope: 'ALL'},
    {id: 'cat-pasta', name: 'Pasta', displayOrder: 3, isActive: true, discountPercent: 0, discountScope: 'ALL'},
    {id: 'cat-burgers', name: 'Burgers', displayOrder: 4, isActive: true, discountPercent: 0, discountScope: 'ALL'},
    {id: 'cat-beverages', name: 'Beverages', displayOrder: 5, isActive: true, discountPercent: 0, discountScope: 'ALL'},
    {id: 'cat-desserts', name: 'Desserts', displayOrder: 6, isActive: true, discountPercent: 0, discountScope: 'ALL'},
  ];
}

function createInitialMenuItems(): MenuItem[] {
  return [
    // Starters (3)
    {
      id: 'item-garlic-bread',
      categoryId: 'cat-starters',
      name: 'Garlic Bread',
      description: 'Toasted artisan baguette slices brushed with roasted garlic herb butter.',
      basePrice: 149,
      gstRate: 5,
      imageUrl: 'https://images.unsplash.com/photo-1573140401552-3fab0b24306f?auto=format&fit=crop&w=640&q=80',
      isActive: true,
      isVeg: true,
      discountPercent: 0,
      discountScope: 'ALL',
      outletAvailability: {'outlet-chd': true, 'outlet-moh': true},
    },
    {
      id: 'item-crispy-potato',
      categoryId: 'cat-starters',
      name: 'Crispy Potato',
      description: 'Golden double-crisp spiced potato wedges tossed with garlic and herbs.',
      basePrice: 179,
      gstRate: 5,
      imageUrl: 'https://images.unsplash.com/photo-1576107232684-1279f390859f?auto=format&fit=crop&w=640&q=80',
      isActive: true,
      isVeg: true,
      discountPercent: 0,
      discountScope: 'ALL',
      outletAvailability: {'outlet-chd': true, 'outlet-moh': true},
    },
    {
      id: 'item-paneer-tikka',
      categoryId: 'cat-starters',
      name: 'Paneer Tikka',
      description: 'Charcoal-roasted cottage cheese marinated with spiced curd, capsicum, and onion.',
      basePrice: 249,
      gstRate: 5,
      imageUrl: 'https://images.unsplash.com/photo-1567188040759-fb8a883dc6d8?auto=format&fit=crop&w=640&q=80',
      isActive: true,
      isVeg: true,
      discountPercent: 0,
      discountScope: 'ALL',
      outletAvailability: {'outlet-chd': true, 'outlet-moh': true},
    },
    // Pizza (3)
    {
      id: 'item-margherita',
      categoryId: 'cat-pizza',
      name: 'Margherita Pizza',
      description: 'Hand-stretched crust, San Marzano tomato sauce, fresh mozzarella cheese.',
      basePrice: 299,
      gstRate: 5,
      imageUrl: 'https://images.unsplash.com/photo-1574071318508-1cdbab80d002?auto=format&fit=crop&w=640&q=80',
      isActive: true,
      isVeg: true,
      discountPercent: 0,
      discountScope: 'ALL',
      outletAvailability: {'outlet-chd': true, 'outlet-moh': true},
    },
    {
      id: 'item-farmhouse-pizza',
      categoryId: 'cat-pizza',
      name: 'Farmhouse Pizza',
      description: 'Crisp capsicum, sweet red onions, mozzarella, and herbed tomato base.',
      basePrice: 399,
      gstRate: 5,
      imageUrl: 'https://images.unsplash.com/photo-1513104890138-7c749659a591?auto=format&fit=crop&w=640&q=80',
      isActive: true,
      isVeg: true,
      discountPercent: 0,
      discountScope: 'ALL',
      outletAvailability: {'outlet-chd': true, 'outlet-moh': true},
    },
    {
      id: 'item-paneer-pizza',
      categoryId: 'cat-pizza',
      name: 'Paneer Tikka Pizza',
      description: 'Smoky tandoori paneer cubes, roasted peppers, onions, and molten mozzarella.',
      basePrice: 429,
      gstRate: 5,
      imageUrl: 'https://images.unsplash.com/photo-1565299624946-b28f40a0ae38?auto=format&fit=crop&w=640&q=80',
      isActive: true,
      isVeg: true,
      discountPercent: 0,
      discountScope: 'ALL',
      outletAvailability: {'outlet-chd': true, 'outlet-moh': false},
    },
    // Pasta (2)
    {
      id: 'item-alfredo',
      categoryId: 'cat-pasta',
      name: 'Alfredo Pasta',
      description: 'Silky butter-cream mozzarella sauce tossed over al dente pasta.',
      basePrice: 329,
      gstRate: 5,
      imageUrl: 'https://images.unsplash.com/photo-1645112411341-6c4fd023714a?auto=format&fit=crop&w=640&q=80',
      isActive: true,
      isVeg: true,
      discountPercent: 0,
      discountScope: 'ALL',
      outletAvailability: {'outlet-chd': true, 'outlet-moh': true},
    },
    {
      id: 'item-arrabbiata',
      categoryId: 'cat-pasta',
      name: 'Arrabbiata Pasta',
      description: 'Spicy roasted garlic and chili tomato sauce folded into bronze-die pasta.',
      basePrice: 299,
      gstRate: 5,
      imageUrl: 'https://images.unsplash.com/photo-1621996346565-e3dbc646d9a9?auto=format&fit=crop&w=640&q=80',
      isActive: true,
      isVeg: true,
      discountPercent: 0,
      discountScope: 'ALL',
      outletAvailability: {'outlet-chd': true, 'outlet-moh': true},
    },
    // Burgers (2)
    {
      id: 'item-veg-burger',
      categoryId: 'cat-burgers',
      name: 'Classic Veg Burger',
      description: 'Crisp herb vegetable patty, crunchy lettuce, house sauce on toasted bun.',
      basePrice: 199,
      gstRate: 5,
      imageUrl: 'https://images.unsplash.com/photo-1568901346375-23c9450c58cd?auto=format&fit=crop&w=640&q=80',
      isActive: true,
      isVeg: true,
      discountPercent: 0,
      discountScope: 'ALL',
      outletAvailability: {'outlet-chd': true, 'outlet-moh': true},
    },
    {
      id: 'item-paneer-burger',
      categoryId: 'cat-burgers',
      name: 'Paneer Burger',
      description: 'Grilled spiced paneer slab, crisp lettuce, tangy sauce in soft burger bun.',
      basePrice: 249,
      gstRate: 5,
      imageUrl: 'https://images.unsplash.com/photo-1550547660-d9450f859349?auto=format&fit=crop&w=640&q=80',
      isActive: true,
      isVeg: true,
      discountPercent: 0,
      discountScope: 'ALL',
      outletAvailability: {'outlet-chd': true, 'outlet-moh': true},
    },
    // Beverages (3)
    {
      id: 'item-cold-coffee',
      categoryId: 'cat-beverages',
      name: 'Cold Coffee',
      description: 'Chilled espresso blended with creamy milk and raw sugar over ice.',
      basePrice: 149,
      gstRate: 5,
      imageUrl: 'https://images.unsplash.com/photo-1461023058943-07fcbe16d735?auto=format&fit=crop&w=640&q=80',
      isActive: true,
      isVeg: true,
      discountPercent: 0,
      discountScope: 'ALL',
      outletAvailability: {'outlet-chd': true, 'outlet-moh': true},
    },
    {
      id: 'item-lime-soda',
      categoryId: 'cat-beverages',
      name: 'Fresh Lime Soda',
      description: 'Hand-pressed fresh lime, chilled sparkling soda, balanced sweet & salt.',
      basePrice: 99,
      gstRate: 5,
      imageUrl: 'https://images.unsplash.com/photo-1513558161293-cdaf765ed2fd?auto=format&fit=crop&w=640&q=80',
      isActive: true,
      isVeg: true,
      discountPercent: 0,
      discountScope: 'ALL',
      outletAvailability: {'outlet-chd': true, 'outlet-moh': true},
    },
    {
      id: 'item-mango-shake',
      categoryId: 'cat-beverages',
      name: 'Mango Shake',
      description: 'Thick Alphonso mango smoothie blended with cold milk and lightly sweetened.',
      basePrice: 179,
      gstRate: 5,
      imageUrl: 'https://images.unsplash.com/photo-1546173159-315724a31696?auto=format&fit=crop&w=640&q=80',
      isActive: true,
      isVeg: true,
      discountPercent: 0,
      discountScope: 'ALL',
      outletAvailability: {'outlet-chd': true, 'outlet-moh': true},
    },
    // Desserts (2)
    {
      id: 'item-brownie',
      categoryId: 'cat-desserts',
      name: 'Brownie',
      description: 'Warm dark chocolate fudge brownie baked in-house with crisp crust.',
      basePrice: 149,
      gstRate: 5,
      imageUrl: 'https://images.unsplash.com/photo-1564355808539-22fda35bed7e?auto=format&fit=crop&w=640&q=80',
      isActive: true,
      isVeg: true,
      discountPercent: 0,
      discountScope: 'ALL',
      outletAvailability: {'outlet-chd': true, 'outlet-moh': true},
    },
    {
      id: 'item-cheesecake',
      categoryId: 'cat-desserts',
      name: 'Cheesecake',
      description: 'Classic baked vanilla bean cheesecake slice on buttery biscuit base.',
      basePrice: 199,
      gstRate: 5,
      imageUrl: 'https://images.unsplash.com/photo-1533134242443-d4fd215305ad?auto=format&fit=crop&w=640&q=80',
      isActive: true,
      isVeg: true,
      discountPercent: 0,
      discountScope: 'ALL',
      outletAvailability: {'outlet-chd': true, 'outlet-moh': false},
    },
    // Additional Menu Dishes with Full Recipes
    {
      id: 'item-loaded-nachos',
      categoryId: 'cat-starters',
      name: 'Loaded Nachos',
      description: 'Crisp corn tortilla chips topped with melted cheese, salsa, peppers, and cream.',
      basePrice: 219,
      gstRate: 5,
      imageUrl: 'https://images.unsplash.com/photo-1513456852971-30c0b8199d4d?auto=format&fit=crop&w=640&q=80',
      isActive: true,
      isVeg: true,
      discountPercent: 0,
      discountScope: 'ALL',
      outletAvailability: {'outlet-chd': true, 'outlet-moh': true},
    },
    {
      id: 'item-cheese-balls',
      categoryId: 'cat-starters',
      name: 'Corn Cheese Balls',
      description: 'Golden fried sweet corn and mozzarella bites with roasted garlic seasoning.',
      basePrice: 209,
      gstRate: 5,
      imageUrl: 'https://images.unsplash.com/photo-1541592106381-b31e9677c0e5?auto=format&fit=crop&w=640&q=80',
      isActive: true,
      isVeg: true,
      discountPercent: 0,
      discountScope: 'ALL',
      outletAvailability: {'outlet-chd': true, 'outlet-moh': true},
    },
    {
      id: 'item-mushroom-corn-pizza',
      categoryId: 'cat-pizza',
      name: 'Mushroom & Corn Pizza',
      description: 'Roasted button mushrooms, golden sweet corn, and molten mozzarella on thin crust.',
      basePrice: 379,
      gstRate: 5,
      imageUrl: 'https://images.unsplash.com/photo-1595854341625-f33ee10dbf94?auto=format&fit=crop&w=640&q=80',
      isActive: true,
      isVeg: true,
      discountPercent: 0,
      discountScope: 'ALL',
      outletAvailability: {'outlet-chd': true, 'outlet-moh': true},
    },
    {
      id: 'item-peri-peri-pizza',
      categoryId: 'cat-pizza',
      name: 'Peri-Peri Veg Pizza',
      description: 'Spiced peri-peri peppers, jalapeños, sweet corn, red onion, and mozzarella.',
      basePrice: 419,
      gstRate: 5,
      imageUrl: 'https://images.unsplash.com/photo-1604382354936-07c5d9983bd3?auto=format&fit=crop&w=640&q=80',
      isActive: true,
      isVeg: true,
      discountPercent: 0,
      discountScope: 'ALL',
      outletAvailability: {'outlet-chd': true, 'outlet-moh': true},
    },
    {
      id: 'item-pesto-pasta',
      categoryId: 'cat-pasta',
      name: 'Basil Pesto Pasta',
      description: 'Fresh basil pesto folded into creamy al dente pasta with garlic and mozzarella.',
      basePrice: 349,
      gstRate: 5,
      imageUrl: 'https://images.unsplash.com/photo-1473093295043-cdd812d0e601?auto=format&fit=crop&w=640&q=80',
      isActive: true,
      isVeg: true,
      discountPercent: 0,
      discountScope: 'ALL',
      outletAvailability: {'outlet-chd': true, 'outlet-moh': true},
    },
    {
      id: 'item-pink-sauce-pasta',
      categoryId: 'cat-pasta',
      name: 'Pink Sauce Pasta',
      description: 'Velvety blend of tangy tomato sauce, fresh cream, butter, and melted cheese.',
      basePrice: 339,
      gstRate: 5,
      imageUrl: 'https://images.unsplash.com/photo-1608219992759-8d74ed8d76eb?auto=format&fit=crop&w=640&q=80',
      isActive: true,
      isVeg: true,
      discountPercent: 0,
      discountScope: 'ALL',
      outletAvailability: {'outlet-chd': true, 'outlet-moh': true},
    },
    {
      id: 'item-cheese-burger',
      categoryId: 'cat-burgers',
      name: 'Crispy Cheese Burger',
      description: 'Double-cheese herb veg patty with crisp lettuce, red onion, and house dressing.',
      basePrice: 229,
      gstRate: 5,
      imageUrl: 'https://images.unsplash.com/photo-1551782450-a2132b4ba21d?auto=format&fit=crop&w=640&q=80',
      isActive: true,
      isVeg: true,
      discountPercent: 0,
      discountScope: 'ALL',
      outletAvailability: {'outlet-chd': true, 'outlet-moh': true},
    },
    {
      id: 'item-peach-iced-tea',
      categoryId: 'cat-beverages',
      name: 'Peach Iced Tea',
      description: 'Chilled brewed black tea infused with bright lime and lightly sweetened over ice.',
      basePrice: 129,
      gstRate: 5,
      imageUrl: 'https://images.unsplash.com/photo-1556679343-c7306c1976bc?auto=format&fit=crop&w=640&q=80',
      isActive: true,
      isVeg: true,
      discountPercent: 0,
      discountScope: 'ALL',
      outletAvailability: {'outlet-chd': true, 'outlet-moh': true},
    },
    {
      id: 'item-chocolate-shake',
      categoryId: 'cat-beverages',
      name: 'Belgian Chocolate Shake',
      description: 'Thick dark chocolate milkshake blended with chilled milk and whipped cream.',
      basePrice: 189,
      gstRate: 5,
      imageUrl: 'https://images.unsplash.com/photo-1572490122747-3968b75cc699?auto=format&fit=crop&w=640&q=80',
      isActive: true,
      isVeg: true,
      discountPercent: 0,
      discountScope: 'ALL',
      outletAvailability: {'outlet-chd': true, 'outlet-moh': true},
    },
    {
      id: 'item-tiramisu',
      categoryId: 'cat-desserts',
      name: 'Classic Tiramisu',
      description: 'Espresso-soaked sponge layered with whipped cream and dusted dark cocoa.',
      basePrice: 229,
      gstRate: 5,
      imageUrl: 'https://images.unsplash.com/photo-1571877227200-a0d98ea607e9?auto=format&fit=crop&w=640&q=80',
      isActive: true,
      isVeg: true,
      discountPercent: 0,
      discountScope: 'ALL',
      outletAvailability: {'outlet-chd': true, 'outlet-moh': true},
    },
  ];
}

function createInitialIngredients(): Ingredient[] {
  return [
    {id: 'ing-flour', name: 'Flour', baseUnit: 'g', lowStockThreshold: 1200, outletBalances: {'outlet-chd': 4200, 'outlet-moh': 3400}},
    {id: 'ing-cheese', name: 'Mozzarella', baseUnit: 'g', lowStockThreshold: 500, outletBalances: {'outlet-chd': 1000, 'outlet-moh': 450}},
    {id: 'ing-tomato-sauce', name: 'Tomato Sauce', baseUnit: 'g', lowStockThreshold: 500, outletBalances: {'outlet-chd': 2400, 'outlet-moh': 1800}},
    {id: 'ing-capsicum', name: 'Capsicum', baseUnit: 'g', lowStockThreshold: 300, outletBalances: {'outlet-chd': 820, 'outlet-moh': 260}},
    {id: 'ing-onion', name: 'Onion', baseUnit: 'g', lowStockThreshold: 400, outletBalances: {'outlet-chd': 1400, 'outlet-moh': 1100}},
    {id: 'ing-paneer', name: 'Paneer', baseUnit: 'g', lowStockThreshold: 500, outletBalances: {'outlet-chd': 2200, 'outlet-moh': 1600}},
    {id: 'ing-garlic', name: 'Garlic', baseUnit: 'g', lowStockThreshold: 150, outletBalances: {'outlet-chd': 480, 'outlet-moh': 390}},
    {id: 'ing-butter', name: 'Butter', baseUnit: 'g', lowStockThreshold: 300, outletBalances: {'outlet-chd': 260, 'outlet-moh': 650}},
    {id: 'ing-bread', name: 'Bread', baseUnit: 'g', lowStockThreshold: 600, outletBalances: {'outlet-chd': 1800, 'outlet-moh': 1500}},
    {id: 'ing-pasta', name: 'Pasta', baseUnit: 'g', lowStockThreshold: 600, outletBalances: {'outlet-chd': 2600, 'outlet-moh': 2100}},
    {id: 'ing-cream', name: 'Cream', baseUnit: 'ml', lowStockThreshold: 400, outletBalances: {'outlet-chd': 1400, 'outlet-moh': 350}},
    {id: 'ing-oil', name: 'Cooking Oil', baseUnit: 'ml', lowStockThreshold: 500, outletBalances: {'outlet-chd': 2200, 'outlet-moh': 1900}},
    {id: 'ing-lettuce', name: 'Lettuce', baseUnit: 'g', lowStockThreshold: 200, outletBalances: {'outlet-chd': 620, 'outlet-moh': 510}},
    {id: 'ing-buns', name: 'Burger Buns', baseUnit: 'piece', lowStockThreshold: 8, outletBalances: {'outlet-chd': 24, 'outlet-moh': 18}},
    {id: 'ing-patties', name: 'Veg Patties', baseUnit: 'piece', lowStockThreshold: 6, outletBalances: {'outlet-chd': 20, 'outlet-moh': 5}},
    {id: 'ing-milk', name: 'Milk', baseUnit: 'ml', lowStockThreshold: 1500, outletBalances: {'outlet-chd': 4600, 'outlet-moh': 3800}},
    {id: 'ing-coffee', name: 'Coffee', baseUnit: 'g', lowStockThreshold: 250, outletBalances: {'outlet-chd': 950, 'outlet-moh': 720}},
    {id: 'ing-sugar', name: 'Sugar', baseUnit: 'g', lowStockThreshold: 400, outletBalances: {'outlet-chd': 1800, 'outlet-moh': 1400}},
    {id: 'ing-mango', name: 'Mango', baseUnit: 'g', lowStockThreshold: 400, outletBalances: {'outlet-chd': 1200, 'outlet-moh': 950}},
    {id: 'ing-lime', name: 'Lime', baseUnit: 'piece', lowStockThreshold: 12, outletBalances: {'outlet-chd': 40, 'outlet-moh': 32}},
    {id: 'ing-potato', name: 'Potatoes', baseUnit: 'g', lowStockThreshold: 800, outletBalances: {'outlet-chd': 3200, 'outlet-moh': 2500}},
    {id: 'ing-mushroom', name: 'Mushrooms', baseUnit: 'g', lowStockThreshold: 300, outletBalances: {'outlet-chd': 950, 'outlet-moh': 780}},
    {id: 'ing-corn', name: 'Sweet Corn', baseUnit: 'g', lowStockThreshold: 300, outletBalances: {'outlet-chd': 1100, 'outlet-moh': 860}},
    {id: 'ing-jalapeno', name: 'Jalapeños', baseUnit: 'g', lowStockThreshold: 150, outletBalances: {'outlet-chd': 520, 'outlet-moh': 410}},
    {id: 'ing-pesto', name: 'Basil Pesto', baseUnit: 'g', lowStockThreshold: 200, outletBalances: {'outlet-chd': 640, 'outlet-moh': 480}},
    {id: 'ing-chocolate', name: 'Dark Chocolate', baseUnit: 'g', lowStockThreshold: 300, outletBalances: {'outlet-chd': 1150, 'outlet-moh': 890}},
    {id: 'ing-nachos', name: 'Tortilla Chips', baseUnit: 'g', lowStockThreshold: 400, outletBalances: {'outlet-chd': 1400, 'outlet-moh': 1050}},
    {id: 'ing-tea', name: 'Brewed Tea Mix', baseUnit: 'ml', lowStockThreshold: 500, outletBalances: {'outlet-chd': 1800, 'outlet-moh': 1400}},
  ];
}

function createInitialRecipes(): Record<string, RecipeComponent[]> {
  return {
    'item-margherita': [
      {ingredientId: 'ing-flour', quantityPerUnit: 200},
      {ingredientId: 'ing-cheese', quantityPerUnit: 100},
      {ingredientId: 'ing-tomato-sauce', quantityPerUnit: 80},
    ],
    'item-farmhouse-pizza': [
      {ingredientId: 'ing-flour', quantityPerUnit: 200},
      {ingredientId: 'ing-cheese', quantityPerUnit: 100},
      {ingredientId: 'ing-tomato-sauce', quantityPerUnit: 80},
      {ingredientId: 'ing-onion', quantityPerUnit: 40},
      {ingredientId: 'ing-capsicum', quantityPerUnit: 40},
    ],
    'item-paneer-pizza': [
      {ingredientId: 'ing-flour', quantityPerUnit: 200},
      {ingredientId: 'ing-cheese', quantityPerUnit: 100},
      {ingredientId: 'ing-tomato-sauce', quantityPerUnit: 80},
      {ingredientId: 'ing-paneer', quantityPerUnit: 100},
    ],
    'item-mushroom-corn-pizza': [
      {ingredientId: 'ing-flour', quantityPerUnit: 200},
      {ingredientId: 'ing-cheese', quantityPerUnit: 100},
      {ingredientId: 'ing-tomato-sauce', quantityPerUnit: 80},
      {ingredientId: 'ing-mushroom', quantityPerUnit: 60},
      {ingredientId: 'ing-corn', quantityPerUnit: 50},
    ],
    'item-peri-peri-pizza': [
      {ingredientId: 'ing-flour', quantityPerUnit: 200},
      {ingredientId: 'ing-cheese', quantityPerUnit: 100},
      {ingredientId: 'ing-tomato-sauce', quantityPerUnit: 80},
      {ingredientId: 'ing-capsicum', quantityPerUnit: 40},
      {ingredientId: 'ing-onion', quantityPerUnit: 35},
      {ingredientId: 'ing-jalapeno', quantityPerUnit: 25},
      {ingredientId: 'ing-corn', quantityPerUnit: 40},
    ],
    'item-garlic-bread': [
      {ingredientId: 'ing-bread', quantityPerUnit: 150},
      {ingredientId: 'ing-butter', quantityPerUnit: 20},
      {ingredientId: 'ing-garlic', quantityPerUnit: 10},
    ],
    'item-crispy-potato': [
      {ingredientId: 'ing-potato', quantityPerUnit: 220},
      {ingredientId: 'ing-oil', quantityPerUnit: 30},
      {ingredientId: 'ing-garlic', quantityPerUnit: 10},
    ],
    'item-paneer-tikka': [
      {ingredientId: 'ing-paneer', quantityPerUnit: 200},
      {ingredientId: 'ing-oil', quantityPerUnit: 15},
      {ingredientId: 'ing-capsicum', quantityPerUnit: 30},
      {ingredientId: 'ing-onion', quantityPerUnit: 30},
    ],
    'item-loaded-nachos': [
      {ingredientId: 'ing-nachos', quantityPerUnit: 140},
      {ingredientId: 'ing-cheese', quantityPerUnit: 70},
      {ingredientId: 'ing-tomato-sauce', quantityPerUnit: 60},
      {ingredientId: 'ing-capsicum', quantityPerUnit: 25},
      {ingredientId: 'ing-onion', quantityPerUnit: 25},
      {ingredientId: 'ing-jalapeno', quantityPerUnit: 15},
      {ingredientId: 'ing-cream', quantityPerUnit: 30},
    ],
    'item-cheese-balls': [
      {ingredientId: 'ing-corn', quantityPerUnit: 80},
      {ingredientId: 'ing-cheese', quantityPerUnit: 90},
      {ingredientId: 'ing-potato', quantityPerUnit: 100},
      {ingredientId: 'ing-flour', quantityPerUnit: 40},
      {ingredientId: 'ing-oil', quantityPerUnit: 35},
      {ingredientId: 'ing-garlic', quantityPerUnit: 8},
    ],
    'item-alfredo': [
      {ingredientId: 'ing-pasta', quantityPerUnit: 150},
      {ingredientId: 'ing-cream', quantityPerUnit: 100},
      {ingredientId: 'ing-cheese', quantityPerUnit: 40},
      {ingredientId: 'ing-butter', quantityPerUnit: 20},
    ],
    'item-arrabbiata': [
      {ingredientId: 'ing-pasta', quantityPerUnit: 150},
      {ingredientId: 'ing-tomato-sauce', quantityPerUnit: 100},
      {ingredientId: 'ing-oil', quantityPerUnit: 15},
      {ingredientId: 'ing-garlic', quantityPerUnit: 10},
    ],
    'item-pesto-pasta': [
      {ingredientId: 'ing-pasta', quantityPerUnit: 150},
      {ingredientId: 'ing-pesto', quantityPerUnit: 55},
      {ingredientId: 'ing-cream', quantityPerUnit: 45},
      {ingredientId: 'ing-cheese', quantityPerUnit: 35},
      {ingredientId: 'ing-garlic', quantityPerUnit: 8},
    ],
    'item-pink-sauce-pasta': [
      {ingredientId: 'ing-pasta', quantityPerUnit: 150},
      {ingredientId: 'ing-tomato-sauce', quantityPerUnit: 75},
      {ingredientId: 'ing-cream', quantityPerUnit: 65},
      {ingredientId: 'ing-cheese', quantityPerUnit: 35},
      {ingredientId: 'ing-butter', quantityPerUnit: 15},
      {ingredientId: 'ing-garlic', quantityPerUnit: 8},
    ],
    'item-veg-burger': [
      {ingredientId: 'ing-buns', quantityPerUnit: 1},
      {ingredientId: 'ing-patties', quantityPerUnit: 1},
      {ingredientId: 'ing-lettuce', quantityPerUnit: 20},
      {ingredientId: 'ing-tomato-sauce', quantityPerUnit: 20},
    ],
    'item-paneer-burger': [
      {ingredientId: 'ing-buns', quantityPerUnit: 1},
      {ingredientId: 'ing-paneer', quantityPerUnit: 120},
      {ingredientId: 'ing-lettuce', quantityPerUnit: 20},
      {ingredientId: 'ing-tomato-sauce', quantityPerUnit: 20},
    ],
    'item-cheese-burger': [
      {ingredientId: 'ing-buns', quantityPerUnit: 1},
      {ingredientId: 'ing-patties', quantityPerUnit: 1},
      {ingredientId: 'ing-cheese', quantityPerUnit: 50},
      {ingredientId: 'ing-lettuce', quantityPerUnit: 20},
      {ingredientId: 'ing-onion', quantityPerUnit: 20},
      {ingredientId: 'ing-tomato-sauce', quantityPerUnit: 20},
    ],
    'item-cold-coffee': [
      {ingredientId: 'ing-milk', quantityPerUnit: 200},
      {ingredientId: 'ing-coffee', quantityPerUnit: 15},
      {ingredientId: 'ing-sugar', quantityPerUnit: 20},
    ],
    'item-lime-soda': [
      {ingredientId: 'ing-lime', quantityPerUnit: 1},
      {ingredientId: 'ing-sugar', quantityPerUnit: 20},
    ],
    'item-mango-shake': [
      {ingredientId: 'ing-milk', quantityPerUnit: 200},
      {ingredientId: 'ing-mango', quantityPerUnit: 100},
      {ingredientId: 'ing-sugar', quantityPerUnit: 20},
    ],
    'item-peach-iced-tea': [
      {ingredientId: 'ing-tea', quantityPerUnit: 220},
      {ingredientId: 'ing-sugar', quantityPerUnit: 20},
      {ingredientId: 'ing-lime', quantityPerUnit: 1},
    ],
    'item-chocolate-shake': [
      {ingredientId: 'ing-milk', quantityPerUnit: 220},
      {ingredientId: 'ing-chocolate', quantityPerUnit: 55},
      {ingredientId: 'ing-cream', quantityPerUnit: 40},
      {ingredientId: 'ing-sugar', quantityPerUnit: 15},
    ],
    'item-brownie': [
      {ingredientId: 'ing-chocolate', quantityPerUnit: 60},
      {ingredientId: 'ing-flour', quantityPerUnit: 45},
      {ingredientId: 'ing-butter', quantityPerUnit: 25},
      {ingredientId: 'ing-sugar', quantityPerUnit: 30},
    ],
    'item-cheesecake': [
      {ingredientId: 'ing-cream', quantityPerUnit: 90},
      {ingredientId: 'ing-butter', quantityPerUnit: 25},
      {ingredientId: 'ing-sugar', quantityPerUnit: 35},
      {ingredientId: 'ing-flour', quantityPerUnit: 40},
    ],
    'item-tiramisu': [
      {ingredientId: 'ing-cream', quantityPerUnit: 100},
      {ingredientId: 'ing-coffee', quantityPerUnit: 12},
      {ingredientId: 'ing-sugar', quantityPerUnit: 30},
      {ingredientId: 'ing-chocolate', quantityPerUnit: 25},
      {ingredientId: 'ing-bread', quantityPerUnit: 50},
    ],
  };
}

function createInitialTableBlueprints(): TableBlueprint[] {
  return [
    // Chandigarh Main Dining (12 balanced tables)
    {id: 'chd-t01', outletId: 'outlet-chd', floorId: 'floor-chd-main', tableNumber: 'T01', capacity: 2, shape: 'round', x: 118, y: 126, width: 92, height: 92},
    {id: 'chd-t02', outletId: 'outlet-chd', floorId: 'floor-chd-main', tableNumber: 'T02', capacity: 4, shape: 'square', x: 118, y: 274, width: 108, height: 98},
    {id: 'chd-t03', outletId: 'outlet-chd', floorId: 'floor-chd-main', tableNumber: 'T03', capacity: 4, shape: 'booth', x: 118, y: 424, width: 116, height: 88},
    {id: 'chd-t04', outletId: 'outlet-chd', floorId: 'floor-chd-main', tableNumber: 'T04', capacity: 6, shape: 'rectangle', x: 348, y: 126, width: 172, height: 94},
    {id: 'chd-t05', outletId: 'outlet-chd', floorId: 'floor-chd-main', tableNumber: 'T05', capacity: 4, shape: 'round', x: 616, y: 126, width: 102, height: 102},
    {id: 'chd-t06', outletId: 'outlet-chd', floorId: 'floor-chd-main', tableNumber: 'T06', capacity: 4, shape: 'square', x: 330, y: 274, width: 108, height: 98},
    {id: 'chd-t07', outletId: 'outlet-chd', floorId: 'floor-chd-main', tableNumber: 'T07', capacity: 4, shape: 'round', x: 500, y: 274, width: 104, height: 104},
    {id: 'chd-t08', outletId: 'outlet-chd', floorId: 'floor-chd-main', tableNumber: 'T08', capacity: 2, shape: 'round', x: 658, y: 274, width: 92, height: 92},
    {id: 'chd-t09', outletId: 'outlet-chd', floorId: 'floor-chd-main', tableNumber: 'T09', capacity: 8, shape: 'rectangle', x: 424, y: 424, width: 212, height: 92},
    {id: 'chd-t10', outletId: 'outlet-chd', floorId: 'floor-chd-main', tableNumber: 'T10', capacity: 4, shape: 'square', x: 816, y: 138, width: 106, height: 96},
    {id: 'chd-t11', outletId: 'outlet-chd', floorId: 'floor-chd-main', tableNumber: 'T11', capacity: 2, shape: 'round', x: 816, y: 282, width: 92, height: 92},
    {id: 'chd-t12', outletId: 'outlet-chd', floorId: 'floor-chd-main', tableNumber: 'T12', capacity: 4, shape: 'booth', x: 786, y: 424, width: 118, height: 88},

    // Mohali Main Dining (10 tables)
    {id: 'moh-t01', outletId: 'outlet-moh', floorId: 'floor-moh-main', tableNumber: 'T01', capacity: 4, shape: 'square', x: 150, y: 136, width: 108, height: 98},
    {id: 'moh-t02', outletId: 'outlet-moh', floorId: 'floor-moh-main', tableNumber: 'T02', capacity: 2, shape: 'round', x: 150, y: 282, width: 92, height: 92},
    {id: 'moh-t03', outletId: 'outlet-moh', floorId: 'floor-moh-main', tableNumber: 'T03', capacity: 4, shape: 'booth', x: 150, y: 424, width: 116, height: 88},
    {id: 'moh-t04', outletId: 'outlet-moh', floorId: 'floor-moh-main', tableNumber: 'T04', capacity: 6, shape: 'rectangle', x: 416, y: 136, width: 176, height: 94},
    {id: 'moh-t05', outletId: 'outlet-moh', floorId: 'floor-moh-main', tableNumber: 'T05', capacity: 4, shape: 'round', x: 660, y: 136, width: 102, height: 102},
    {id: 'moh-t06', outletId: 'outlet-moh', floorId: 'floor-moh-main', tableNumber: 'T06', capacity: 4, shape: 'square', x: 370, y: 282, width: 108, height: 98},
    {id: 'moh-t07', outletId: 'outlet-moh', floorId: 'floor-moh-main', tableNumber: 'T07', capacity: 4, shape: 'round', x: 560, y: 282, width: 104, height: 104},
    {id: 'moh-t08', outletId: 'outlet-moh', floorId: 'floor-moh-main', tableNumber: 'T08', capacity: 2, shape: 'round', x: 742, y: 282, width: 92, height: 92},
    {id: 'moh-t09', outletId: 'outlet-moh', floorId: 'floor-moh-main', tableNumber: 'T09', capacity: 8, shape: 'rectangle', x: 454, y: 424, width: 210, height: 92},
    {id: 'moh-t10', outletId: 'outlet-moh', floorId: 'floor-moh-main', tableNumber: 'T10', capacity: 4, shape: 'square', x: 822, y: 136, width: 106, height: 96},
  ];
}

function snapshotRecipeForDish(
  itemId: string,
  recipes: Record<string, RecipeComponent[]>,
  ingredients: Ingredient[],
): KotRecipeSnapshot[] {
  const comps = recipes[itemId] ?? [];
  return comps.map((c) => {
    const ing = ingredients.find((i) => i.id === c.ingredientId);
    return {
      ingredientId: c.ingredientId,
      ingredientName: ing?.name ?? c.ingredientId,
      baseUnit: ing?.baseUnit ?? 'g',
      quantityPerDish: c.quantityPerUnit,
    };
  });
}

class DineOSOperationsStore {
  outlets: Outlet[] = [];
  floors: FloorZone[] = [];
  staff: StaffUser[] = [];
  categories: MenuCategory[] = [];
  menuItems: MenuItem[] = [];
  ingredients: Ingredient[] = [];
  recipes: Record<string, RecipeComponent[]> = {};
  tableBlueprints: TableBlueprint[] = [];
  orders: ManagedOrder[] = [];
  kots: KitchenTicket[] = [];
  movements: InventoryMovement[] = [];
  auditLogs: AuditLogEntry[] = [];
  private seq = {order: 115, kot: 40, bill: 28, line: 500, mov: 200, audit: 10};

  constructor() {
    this.reset();
  }

  private logAudit(entry: Omit<AuditLogEntry, 'id' | 'createdAt'>): void {
    this.auditLogs.unshift({
      ...entry,
      id: `aud-${++this.seq.audit}`,
      createdAt: new Date().toISOString(),
    });
  }

  reset(): void {
    this.outlets = createInitialOutlets();
    this.floors = createInitialFloors();
    this.staff = createInitialStaff();
    this.categories = createInitialCategories();
    this.menuItems = createInitialMenuItems();
    this.ingredients = createInitialIngredients();
    this.recipes = createInitialRecipes();
    this.tableBlueprints = createInitialTableBlueprints();
    this.seq = {order: 115, kot: 40, bill: 28, line: 500, mov: 200, audit: 10};

    this.auditLogs = [
      {
        id: 'aud-1',
        outletId: 'outlet-chd',
        category: 'INVENTORY',
        action: 'Opening stock verified',
        detail: 'Evening shift inventory counts recorded for Chandigarh.',
        actorName: 'Aarav Kapoor',
        createdAt: minutesAgo(180),
      },
      {
        id: 'aud-2',
        outletId: 'outlet-moh',
        category: 'INVENTORY',
        action: 'Low-stock notice',
        detail: 'Mozzarella opening balance at 450 g (threshold 500 g) in Mohali.',
        actorName: 'Aarav Kapoor',
        createdAt: minutesAgo(172),
      },
      {
        id: 'aud-3',
        outletId: 'outlet-chd',
        category: 'ORDER',
        action: 'Bill CHD-2026-000021 settled',
        detail: 'Table T06 closed via UPI (₹1,464.75).',
        actorName: 'Rohan Mehta',
        createdAt: minutesAgo(105),
      },
      {
        id: 'aud-4',
        outletId: 'outlet-moh',
        category: 'ORDER',
        action: 'Bill MOH-2026-000012 settled',
        detail: 'Table T04 closed via Card (₹1,528.80).',
        actorName: 'Neha Sharma',
        createdAt: minutesAgo(85),
      },
    ];

    // Seed opening ledger movements for key ingredients so ledger is populated
    this.movements = [
      {
        id: 'mov-1',
        outletId: 'outlet-chd',
        ingredientId: 'ing-cheese',
        ingredientName: 'Mozzarella',
        baseUnit: 'g',
        movementType: 'OPENING',
        delta: 1000,
        balanceAfter: 1000,
        reason: 'Evening shift opening stock count',
        createdAt: minutesAgo(180),
        actorName: 'Aarav Kapoor',
      },
      {
        id: 'mov-2',
        outletId: 'outlet-chd',
        ingredientId: 'ing-flour',
        ingredientName: 'Flour',
        baseUnit: 'g',
        movementType: 'OPENING',
        delta: 4200,
        balanceAfter: 4200,
        reason: 'Evening shift opening stock count',
        createdAt: minutesAgo(180),
        actorName: 'Aarav Kapoor',
      },
      {
        id: 'mov-3',
        outletId: 'outlet-moh',
        ingredientId: 'ing-cheese',
        ingredientName: 'Mozzarella',
        baseUnit: 'g',
        movementType: 'OPENING',
        delta: 450,
        balanceAfter: 450,
        reason: 'Evening shift opening stock count (low stock)',
        createdAt: minutesAgo(175),
        actorName: 'Aarav Kapoor',
      },
      {
        id: 'mov-4',
        outletId: 'outlet-chd',
        ingredientId: 'ing-butter',
        ingredientName: 'Butter',
        baseUnit: 'g',
        movementType: 'KOT_CONSUMPTION',
        delta: -80,
        balanceAfter: 260,
        reason: 'KOT preparation consumption',
        referenceCode: 'KOT-CHD-0032',
        createdAt: minutesAgo(42),
        actorName: 'Vikram Gill',
      },
    ];

    // Seed active orders + closed historical orders (Today + Yesterday + 3 days ago for real date filters!)
    this.orders = [
      // Chandigarh active dine-in T02 (ACTIVE — 1 READY KOT, 1 PREPARING KOT)
      {
        id: 'ord-chd-104',
        orderNumber: 'ORD-CHD-0104',
        outletId: 'outlet-chd',
        orderType: 'DINE_IN',
        tableId: 'chd-t02',
        tableNumber: 'T02',
        guestCount: 3,
        state: 'ACTIVE',
        openedAt: minutesAgo(24),
        serverName: 'Rohan Mehta',
        notes: 'Window table — less spicy',
        discount: {type: 'NONE', value: 0},
        billFrozen: false,
        payments: [],
        lines: [
          {
            id: 'ol-101',
            itemId: 'item-margherita',
            nameSnapshot: 'Margherita Pizza',
            quantity: 2,
            submittedQuantity: 2,
            cancelledQuantity: 0,
            unitPriceSnapshot: 299,
            taxRateSnapshot: 5,
            categoryDiscountSnapshot: 0,
            lineTotal: 598,
            kotStage: 'READY',
            notes: 'Extra crisp crust',
          },
          {
            id: 'ol-102',
            itemId: 'item-cold-coffee',
            nameSnapshot: 'Cold Coffee',
            quantity: 2,
            submittedQuantity: 2,
            cancelledQuantity: 0,
            unitPriceSnapshot: 149,
            taxRateSnapshot: 5,
            categoryDiscountSnapshot: 0,
            lineTotal: 298,
            kotStage: 'PREPARING',
          },
        ],
      },
      // Chandigarh T04 — Ready for split payment (UPI + Cash)
      {
        id: 'ord-chd-098',
        orderNumber: 'ORD-CHD-0098',
        outletId: 'outlet-chd',
        orderType: 'DINE_IN',
        tableId: 'chd-t04',
        tableNumber: 'T04',
        guestCount: 5,
        state: 'READY_FOR_BILLING',
        openedAt: minutesAgo(58),
        serverName: 'Rohan Mehta',
        notes: 'Split payment requested (UPI + Cash)',
        discount: {type: 'NONE', value: 0},
        billNumber: 'CHD-2026-000024',
        billFrozen: false,
        payments: [],
        lines: [
          {
            id: 'ol-103',
            itemId: 'item-paneer-tikka',
            nameSnapshot: 'Paneer Tikka',
            quantity: 2,
            submittedQuantity: 2,
            cancelledQuantity: 0,
            unitPriceSnapshot: 249,
            taxRateSnapshot: 5,
            categoryDiscountSnapshot: 0,
            lineTotal: 498,
            kotStage: 'READY',
          },
          {
            id: 'ol-104',
            itemId: 'item-farmhouse-pizza',
            nameSnapshot: 'Farmhouse Pizza',
            quantity: 1,
            submittedQuantity: 1,
            cancelledQuantity: 0,
            unitPriceSnapshot: 399,
            taxRateSnapshot: 5,
            categoryDiscountSnapshot: 0,
            lineTotal: 399,
            kotStage: 'READY',
          },
          {
            id: 'ol-105',
            itemId: 'item-alfredo',
            nameSnapshot: 'Alfredo Pasta',
            quantity: 1,
            submittedQuantity: 1,
            cancelledQuantity: 0,
            unitPriceSnapshot: 329,
            taxRateSnapshot: 5,
            categoryDiscountSnapshot: 0,
            lineTotal: 329,
            kotStage: 'READY',
          },
        ],
      },
      // Chandigarh T05 — NEW KOT waiting in Kitchen (3x Margherita = 300g Mozzarella)
      {
        id: 'ord-chd-109',
        orderNumber: 'ORD-CHD-0109',
        outletId: 'outlet-chd',
        orderType: 'DINE_IN',
        tableId: 'chd-t05',
        tableNumber: 'T05',
        guestCount: 2,
        state: 'ACTIVE',
        openedAt: minutesAgo(11),
        serverName: 'Rohan Mehta',
        discount: {type: 'NONE', value: 0},
        billFrozen: false,
        payments: [],
        lines: [
          {
            id: 'ol-106',
            itemId: 'item-margherita',
            nameSnapshot: 'Margherita Pizza',
            quantity: 3,
            submittedQuantity: 3,
            cancelledQuantity: 0,
            unitPriceSnapshot: 299,
            taxRateSnapshot: 5,
            categoryDiscountSnapshot: 0,
            lineTotal: 897,
            kotStage: 'NEW',
            notes: 'One less spicy',
          },
          {
            id: 'ol-107',
            itemId: 'item-garlic-bread',
            nameSnapshot: 'Garlic Bread',
            quantity: 1,
            submittedQuantity: 1,
            cancelledQuantity: 0,
            unitPriceSnapshot: 149,
            taxRateSnapshot: 5,
            categoryDiscountSnapshot: 0,
            lineTotal: 149,
            kotStage: 'NEW',
            notes: 'No extra butter',
          },
        ],
      },
      // Chandigarh T07 — ACTIVE
      {
        id: 'ord-chd-106',
        orderNumber: 'ORD-CHD-0106',
        outletId: 'outlet-chd',
        orderType: 'DINE_IN',
        tableId: 'chd-t07',
        tableNumber: 'T07',
        guestCount: 4,
        state: 'ACTIVE',
        openedAt: minutesAgo(34),
        serverName: 'Rohan Mehta',
        discount: {type: 'NONE', value: 0},
        billFrozen: false,
        payments: [],
        lines: [
          {
            id: 'ol-108',
            itemId: 'item-veg-burger',
            nameSnapshot: 'Classic Veg Burger',
            quantity: 2,
            submittedQuantity: 2,
            cancelledQuantity: 0,
            unitPriceSnapshot: 199,
            taxRateSnapshot: 5,
            categoryDiscountSnapshot: 0,
            lineTotal: 398,
            kotStage: 'READY',
          },
          {
            id: 'ol-109',
            itemId: 'item-brownie',
            nameSnapshot: 'Brownie',
            quantity: 2,
            submittedQuantity: 2,
            cancelledQuantity: 0,
            unitPriceSnapshot: 149,
            taxRateSnapshot: 5,
            categoryDiscountSnapshot: 0,
            lineTotal: 298,
            kotStage: 'PREPARING',
          },
        ],
      },
      // Chandigarh T09 — READY_FOR_BILLING
      {
        id: 'ord-chd-092',
        orderNumber: 'ORD-CHD-0092',
        outletId: 'outlet-chd',
        orderType: 'DINE_IN',
        tableId: 'chd-t09',
        tableNumber: 'T09',
        guestCount: 6,
        state: 'READY_FOR_BILLING',
        openedAt: minutesAgo(72),
        serverName: 'Aarav Kapoor',
        notes: 'Corporate dinner table',
        discount: {type: 'PERCENT', value: 10, label: 'Corporate 10%'},
        billNumber: 'CHD-2026-000025',
        billFrozen: false,
        payments: [],
        lines: [
          {
            id: 'ol-110',
            itemId: 'item-paneer-pizza',
            nameSnapshot: 'Paneer Tikka Pizza',
            quantity: 2,
            submittedQuantity: 2,
            cancelledQuantity: 0,
            unitPriceSnapshot: 429,
            taxRateSnapshot: 5,
            categoryDiscountSnapshot: 0,
            lineTotal: 858,
            kotStage: 'READY',
          },
          {
            id: 'ol-111',
            itemId: 'item-arrabbiata',
            nameSnapshot: 'Arrabbiata Pasta',
            quantity: 2,
            submittedQuantity: 2,
            cancelledQuantity: 0,
            unitPriceSnapshot: 299,
            taxRateSnapshot: 5,
            categoryDiscountSnapshot: 0,
            lineTotal: 598,
            kotStage: 'READY',
          },
        ],
      },
      // Chandigarh Main Dining T10
      {
        id: 'ord-chd-107',
        orderNumber: 'ORD-CHD-0107',
        outletId: 'outlet-chd',
        orderType: 'DINE_IN',
        tableId: 'chd-t10',
        tableNumber: 'T10',
        guestCount: 4,
        state: 'ACTIVE',
        openedAt: minutesAgo(26),
        serverName: 'Rohan Mehta',
        discount: {type: 'NONE', value: 0},
        billFrozen: false,
        payments: [],
        lines: [
          {
            id: 'ol-112',
            itemId: 'item-farmhouse-pizza',
            nameSnapshot: 'Farmhouse Pizza',
            quantity: 2,
            submittedQuantity: 2,
            cancelledQuantity: 0,
            unitPriceSnapshot: 399,
            taxRateSnapshot: 5,
            categoryDiscountSnapshot: 0,
            lineTotal: 798,
            kotStage: 'READY',
          },
          {
            id: 'ol-113',
            itemId: 'item-lime-soda',
            nameSnapshot: 'Fresh Lime Soda',
            quantity: 4,
            submittedQuantity: 4,
            cancelledQuantity: 0,
            unitPriceSnapshot: 99,
            taxRateSnapshot: 5,
            categoryDiscountSnapshot: 0,
            lineTotal: 396,
            kotStage: 'READY',
          },
        ],
      },
      // Chandigarh Main Dining T12
      {
        id: 'ord-chd-110',
        orderNumber: 'ORD-CHD-0110',
        outletId: 'outlet-chd',
        orderType: 'DINE_IN',
        tableId: 'chd-t12',
        tableNumber: 'T12',
        guestCount: 2,
        state: 'ACTIVE',
        openedAt: minutesAgo(16),
        serverName: 'Rohan Mehta',
        discount: {type: 'NONE', value: 0},
        billFrozen: false,
        payments: [],
        lines: [
          {
            id: 'ol-114',
            itemId: 'item-mango-shake',
            nameSnapshot: 'Mango Shake',
            quantity: 2,
            submittedQuantity: 2,
            cancelledQuantity: 0,
            unitPriceSnapshot: 179,
            taxRateSnapshot: 5,
            categoryDiscountSnapshot: 0,
            lineTotal: 358,
            kotStage: 'READY',
          },
          {
            id: 'ol-115',
            itemId: 'item-crispy-potato',
            nameSnapshot: 'Crispy Potato',
            quantity: 1,
            submittedQuantity: 1,
            cancelledQuantity: 0,
            unitPriceSnapshot: 179,
            taxRateSnapshot: 5,
            categoryDiscountSnapshot: 0,
            lineTotal: 179,
            kotStage: 'PREPARING',
          },
        ],
      },
      // Mohali T01 (ACTIVE with NEW KOT for Mohali Kitchen Staff!)
      {
        id: 'ord-moh-041',
        orderNumber: 'ORD-MOH-0041',
        outletId: 'outlet-moh',
        orderType: 'DINE_IN',
        tableId: 'moh-t01',
        tableNumber: 'T01',
        guestCount: 3,
        state: 'ACTIVE',
        openedAt: minutesAgo(19),
        serverName: 'Neha Sharma',
        discount: {type: 'NONE', value: 0},
        billFrozen: false,
        payments: [],
        lines: [
          {
            id: 'ol-201',
            itemId: 'item-margherita',
            nameSnapshot: 'Margherita Pizza',
            quantity: 2,
            submittedQuantity: 2,
            cancelledQuantity: 0,
            unitPriceSnapshot: 299,
            taxRateSnapshot: 5,
            categoryDiscountSnapshot: 0,
            lineTotal: 598,
            kotStage: 'NEW',
          },
          {
            id: 'ol-202',
            itemId: 'item-cold-coffee',
            nameSnapshot: 'Cold Coffee',
            quantity: 2,
            submittedQuantity: 2,
            cancelledQuantity: 0,
            unitPriceSnapshot: 149,
            taxRateSnapshot: 5,
            categoryDiscountSnapshot: 0,
            lineTotal: 298,
            kotStage: 'READY',
          },
        ],
      },
      // Mohali T05 (BILL_PENDING)
      {
        id: 'ord-moh-038',
        orderNumber: 'ORD-MOH-0038',
        outletId: 'outlet-moh',
        orderType: 'DINE_IN',
        tableId: 'moh-t05',
        tableNumber: 'T05',
        guestCount: 4,
        state: 'READY_FOR_BILLING',
        openedAt: minutesAgo(47),
        serverName: 'Neha Sharma',
        discount: {type: 'NONE', value: 0},
        billNumber: 'MOH-2026-000014',
        billFrozen: false,
        payments: [],
        lines: [
          {
            id: 'ol-203',
            itemId: 'item-paneer-burger',
            nameSnapshot: 'Paneer Burger',
            quantity: 2,
            submittedQuantity: 2,
            cancelledQuantity: 0,
            unitPriceSnapshot: 249,
            taxRateSnapshot: 5,
            categoryDiscountSnapshot: 0,
            lineTotal: 498,
            kotStage: 'READY',
          },
          {
            id: 'ol-204',
            itemId: 'item-arrabbiata',
            nameSnapshot: 'Arrabbiata Pasta',
            quantity: 2,
            submittedQuantity: 2,
            cancelledQuantity: 0,
            unitPriceSnapshot: 299,
            taxRateSnapshot: 5,
            categoryDiscountSnapshot: 0,
            lineTotal: 598,
            kotStage: 'READY',
          },
        ],
      },
      // Closed Orders Today
      {
        id: 'ord-chd-088',
        orderNumber: 'ORD-CHD-0088',
        outletId: 'outlet-chd',
        orderType: 'DINE_IN',
        tableId: null,
        tableNumber: 'T06',
        guestCount: 4,
        state: 'CLOSED',
        openedAt: minutesAgo(160),
        closedAt: minutesAgo(105),
        serverName: 'Rohan Mehta',
        discount: {type: 'NONE', value: 0},
        billNumber: 'CHD-2026-000021',
        billFrozen: true,
        lines: [
          {
            id: 'ol-c1',
            itemId: 'item-margherita',
            nameSnapshot: 'Margherita Pizza',
            quantity: 3,
            submittedQuantity: 3,
            cancelledQuantity: 0,
            unitPriceSnapshot: 299,
            taxRateSnapshot: 5,
            categoryDiscountSnapshot: 0,
            lineTotal: 897,
            kotStage: 'READY',
          },
          {
            id: 'ol-c2',
            itemId: 'item-paneer-tikka',
            nameSnapshot: 'Paneer Tikka',
            quantity: 2,
            submittedQuantity: 2,
            cancelledQuantity: 0,
            unitPriceSnapshot: 249,
            taxRateSnapshot: 5,
            categoryDiscountSnapshot: 0,
            lineTotal: 498,
            kotStage: 'READY',
          },
        ],
        payments: [
          {
            id: 'pay-c1',
            outletId: 'outlet-chd',
            orderId: 'ord-chd-088',
            billNumber: 'CHD-2026-000021',
            method: 'UPI',
            amount: 1464.75,
            reference: 'UPI-410922',
            recordedBy: 'Rohan Mehta',
            createdAt: minutesAgo(106),
          },
        ],
      },
      {
        id: 'ord-chd-089',
        orderNumber: 'ORD-CHD-0089',
        outletId: 'outlet-chd',
        orderType: 'TAKEAWAY',
        tableId: null,
        customerLabel: 'Karan Malhotra',
        guestCount: 1,
        state: 'CLOSED',
        openedAt: minutesAgo(135),
        closedAt: minutesAgo(98),
        serverName: 'Rohan Mehta',
        discount: {type: 'NONE', value: 0},
        billNumber: 'CHD-2026-000022',
        billFrozen: true,
        lines: [
          {
            id: 'ol-c3',
            itemId: 'item-farmhouse-pizza',
            nameSnapshot: 'Farmhouse Pizza',
            quantity: 2,
            submittedQuantity: 2,
            cancelledQuantity: 0,
            unitPriceSnapshot: 399,
            taxRateSnapshot: 5,
            categoryDiscountSnapshot: 0,
            lineTotal: 798,
            kotStage: 'READY',
          },
          {
            id: 'ol-c4',
            itemId: 'item-cold-coffee',
            nameSnapshot: 'Cold Coffee',
            quantity: 2,
            submittedQuantity: 2,
            cancelledQuantity: 0,
            unitPriceSnapshot: 149,
            taxRateSnapshot: 5,
            categoryDiscountSnapshot: 0,
            lineTotal: 298,
            kotStage: 'READY',
          },
        ],
        payments: [
          {
            id: 'pay-c2',
            outletId: 'outlet-chd',
            orderId: 'ord-chd-089',
            billNumber: 'CHD-2026-000022',
            method: 'UPI',
            amount: 700,
            reference: 'UPI-410988',
            recordedBy: 'Rohan Mehta',
            createdAt: minutesAgo(99),
          },
          {
            id: 'pay-c3',
            outletId: 'outlet-chd',
            orderId: 'ord-chd-089',
            billNumber: 'CHD-2026-000022',
            method: 'CASH',
            amount: 450.8,
            recordedBy: 'Rohan Mehta',
            createdAt: minutesAgo(98),
          },
        ],
      },
      {
        id: 'ord-moh-035',
        orderNumber: 'ORD-MOH-0035',
        outletId: 'outlet-moh',
        orderType: 'DINE_IN',
        tableId: null,
        tableNumber: 'T04',
        guestCount: 5,
        state: 'CLOSED',
        openedAt: minutesAgo(140),
        closedAt: minutesAgo(85),
        serverName: 'Neha Sharma',
        discount: {type: 'NONE', value: 0},
        billNumber: 'MOH-2026-000012',
        billFrozen: true,
        lines: [
          {
            id: 'ol-m10',
            itemId: 'item-farmhouse-pizza',
            nameSnapshot: 'Farmhouse Pizza',
            quantity: 2,
            submittedQuantity: 2,
            cancelledQuantity: 0,
            unitPriceSnapshot: 399,
            taxRateSnapshot: 5,
            categoryDiscountSnapshot: 0,
            lineTotal: 798,
            kotStage: 'READY',
          },
          {
            id: 'ol-m11',
            itemId: 'item-alfredo',
            nameSnapshot: 'Alfredo Pasta',
            quantity: 2,
            submittedQuantity: 2,
            cancelledQuantity: 0,
            unitPriceSnapshot: 329,
            taxRateSnapshot: 5,
            categoryDiscountSnapshot: 0,
            lineTotal: 658,
            kotStage: 'READY',
          },
        ],
        payments: [
          {
            id: 'pay-m1',
            outletId: 'outlet-moh',
            orderId: 'ord-moh-035',
            billNumber: 'MOH-2026-000012',
            method: 'CARD',
            amount: 1528.8,
            reference: 'CARD-8821',
            recordedBy: 'Neha Sharma',
            createdAt: minutesAgo(86),
          },
        ],
      },
      // Yesterday closed order (for Yesterday & Last 7 Days date filter verification)
      {
        id: 'ord-chd-074',
        orderNumber: 'ORD-CHD-0074',
        outletId: 'outlet-chd',
        orderType: 'DINE_IN',
        tableId: null,
        tableNumber: 'T03',
        guestCount: 4,
        state: 'CLOSED',
        openedAt: minutesAgo(1560),
        closedAt: minutesAgo(1500),
        serverName: 'Rohan Mehta',
        discount: {type: 'NONE', value: 0},
        billNumber: 'CHD-2026-000018',
        billFrozen: true,
        lines: [
          {
            id: 'ol-y1',
            itemId: 'item-paneer-pizza',
            nameSnapshot: 'Paneer Tikka Pizza',
            quantity: 2,
            submittedQuantity: 2,
            cancelledQuantity: 0,
            unitPriceSnapshot: 429,
            taxRateSnapshot: 5,
            categoryDiscountSnapshot: 0,
            lineTotal: 858,
            kotStage: 'READY',
          },
          {
            id: 'ol-y2',
            itemId: 'item-cheesecake',
            nameSnapshot: 'Cheesecake',
            quantity: 2,
            submittedQuantity: 2,
            cancelledQuantity: 0,
            unitPriceSnapshot: 199,
            taxRateSnapshot: 5,
            categoryDiscountSnapshot: 0,
            lineTotal: 398,
            kotStage: 'READY',
          },
        ],
        payments: [
          {
            id: 'pay-y1',
            outletId: 'outlet-chd',
            orderId: 'ord-chd-074',
            billNumber: 'CHD-2026-000018',
            method: 'CARD',
            amount: 1318.8,
            reference: 'CARD-7712',
            recordedBy: 'Rohan Mehta',
            createdAt: minutesAgo(1500),
          },
        ],
      },
      {
        id: 'ord-moh-029',
        orderNumber: 'ORD-MOH-0029',
        outletId: 'outlet-moh',
        orderType: 'DINE_IN',
        tableId: null,
        tableNumber: 'T02',
        guestCount: 3,
        state: 'CLOSED',
        openedAt: minutesAgo(1620),
        closedAt: minutesAgo(1570),
        serverName: 'Neha Sharma',
        discount: {type: 'NONE', value: 0},
        billNumber: 'MOH-2026-000010',
        billFrozen: true,
        lines: [
          {
            id: 'ol-y3',
            itemId: 'item-margherita',
            nameSnapshot: 'Margherita Pizza',
            quantity: 2,
            submittedQuantity: 2,
            cancelledQuantity: 0,
            unitPriceSnapshot: 299,
            taxRateSnapshot: 5,
            categoryDiscountSnapshot: 0,
            lineTotal: 598,
            kotStage: 'READY',
          },
          {
            id: 'ol-y4',
            itemId: 'item-mango-shake',
            nameSnapshot: 'Mango Shake',
            quantity: 2,
            submittedQuantity: 2,
            cancelledQuantity: 0,
            unitPriceSnapshot: 179,
            taxRateSnapshot: 5,
            categoryDiscountSnapshot: 0,
            lineTotal: 358,
            kotStage: 'READY',
          },
        ],
        payments: [
          {
            id: 'pay-y2',
            outletId: 'outlet-moh',
            orderId: 'ord-moh-029',
            billNumber: 'MOH-2026-000010',
            method: 'UPI',
            amount: 1003.8,
            reference: 'UPI-398120',
            recordedBy: 'Neha Sharma',
            createdAt: minutesAgo(1570),
          },
        ],
      },
    ];

    // Seed matching Kitchen Order Tickets (KOTs)
    this.kots = [
      {
        id: 'kot-chd-36',
        kotNumber: 'KOT-CHD-0036',
        outletId: 'outlet-chd',
        orderId: 'ord-chd-109',
        orderNumber: 'ORD-CHD-0109',
        orderType: 'DINE_IN',
        tableNumber: 'T05',
        status: 'NEW',
        createdAt: minutesAgo(9),
        stockDeducted: false,
        lines: [
          {
            id: 'kl-1',
            orderLineId: 'ol-106',
            itemId: 'item-margherita',
            nameSnapshot: 'Margherita Pizza',
            quantity: 3,
            cancelledQuantity: 0,
            notes: 'One less spicy',
            recipeSnapshot: snapshotRecipeForDish('item-margherita', this.recipes, this.ingredients),
          },
          {
            id: 'kl-2',
            orderLineId: 'ol-107',
            itemId: 'item-garlic-bread',
            nameSnapshot: 'Garlic Bread',
            quantity: 1,
            cancelledQuantity: 0,
            notes: 'No extra butter',
            recipeSnapshot: snapshotRecipeForDish('item-garlic-bread', this.recipes, this.ingredients),
          },
        ],
      },
      {
        id: 'kot-chd-35',
        kotNumber: 'KOT-CHD-0035',
        outletId: 'outlet-chd',
        orderId: 'ord-chd-104',
        orderNumber: 'ORD-CHD-0104',
        orderType: 'DINE_IN',
        tableNumber: 'T02',
        status: 'PREPARING',
        createdAt: minutesAgo(14),
        startedAt: minutesAgo(11),
        stockDeducted: true,
        lines: [
          {
            id: 'kl-3',
            orderLineId: 'ol-102',
            itemId: 'item-cold-coffee',
            nameSnapshot: 'Cold Coffee',
            quantity: 2,
            cancelledQuantity: 0,
            recipeSnapshot: snapshotRecipeForDish('item-cold-coffee', this.recipes, this.ingredients),
          },
        ],
      },
      {
        id: 'kot-chd-34',
        kotNumber: 'KOT-CHD-0034',
        outletId: 'outlet-chd',
        orderId: 'ord-chd-106',
        orderNumber: 'ORD-CHD-0106',
        orderType: 'DINE_IN',
        tableNumber: 'T07',
        status: 'PREPARING',
        createdAt: minutesAgo(18),
        startedAt: minutesAgo(14),
        stockDeducted: true,
        lines: [
          {
            id: 'kl-4',
            orderLineId: 'ol-109',
            itemId: 'item-brownie',
            nameSnapshot: 'Brownie',
            quantity: 2,
            cancelledQuantity: 0,
            recipeSnapshot: snapshotRecipeForDish('item-brownie', this.recipes, this.ingredients),
          },
        ],
      },
      {
        id: 'kot-chd-33',
        kotNumber: 'KOT-CHD-0033',
        outletId: 'outlet-chd',
        orderId: 'ord-chd-104',
        orderNumber: 'ORD-CHD-0104',
        orderType: 'DINE_IN',
        tableNumber: 'T02',
        status: 'READY',
        createdAt: minutesAgo(23),
        startedAt: minutesAgo(21),
        readyAt: minutesAgo(8),
        stockDeducted: true,
        lines: [
          {
            id: 'kl-5',
            orderLineId: 'ol-101',
            itemId: 'item-margherita',
            nameSnapshot: 'Margherita Pizza',
            quantity: 2,
            cancelledQuantity: 0,
            notes: 'Extra crisp crust',
            recipeSnapshot: snapshotRecipeForDish('item-margherita', this.recipes, this.ingredients),
          },
        ],
      },
      {
        id: 'kot-moh-18',
        kotNumber: 'KOT-MOH-0018',
        outletId: 'outlet-moh',
        orderId: 'ord-moh-041',
        orderNumber: 'ORD-MOH-0041',
        orderType: 'DINE_IN',
        tableNumber: 'T01',
        status: 'NEW',
        createdAt: minutesAgo(12),
        stockDeducted: false,
        lines: [
          {
            id: 'kl-6',
            orderLineId: 'ol-201',
            itemId: 'item-margherita',
            nameSnapshot: 'Margherita Pizza',
            quantity: 2,
            cancelledQuantity: 0,
            recipeSnapshot: snapshotRecipeForDish('item-margherita', this.recipes, this.ingredients),
          },
        ],
      },
    ];
  }

  private getOutletCode(outletId: string): string {
    return this.outlets.find((o) => o.id === outletId)?.code ?? 'CHD';
  }

  private toOrderSummary(order: ManagedOrder): ActiveOrderSummary {
    const calc = calculateOrderBill(order);
    const orderKots = this.kots.filter((k) => k.orderId === order.id && k.status !== 'CANCELLED');

    return {
      id: order.id,
      orderNumber: order.orderNumber,
      orderType: order.orderType,
      state: order.state,
      guestCount: order.guestCount,
      openedAt: order.openedAt,
      serverName: order.serverName,
      notes: order.notes,
      kotSummary: {
        totalKots: orderKots.length,
        pendingCount: orderKots.filter((k) => k.status === 'NEW').length,
        preparingCount: orderKots.filter((k) => k.status === 'PREPARING').length,
        readyCount: orderKots.filter((k) => k.status === 'READY').length,
      },
      items: order.lines
        .filter((l) => l.quantity - l.cancelledQuantity > 0)
        .map((l) => {
          const qty = l.quantity - l.cancelledQuantity;
          const gross = roundHalfUp2(qty * l.unitPriceSnapshot);
          const disc =
            l.categoryDiscountSnapshot > 0
              ? roundHalfUp2((gross * l.categoryDiscountSnapshot) / 100)
              : 0;
          return {
            id: l.id,
            itemId: l.itemId,
            nameSnapshot: l.nameSnapshot,
            quantity: qty,
            unitPriceSnapshot: l.unitPriceSnapshot,
            taxRateSnapshot: l.taxRateSnapshot,
            lineTotal: roundHalfUp2(gross - disc),
            kotStage: l.kotStage,
            notes: l.notes,
          };
        }),
      subtotal: calc.taxableTotal,
      taxAmount: calc.taxTotal,
      totalAmount: calc.payableTotal,
    };
  }

  private deriveTableStatus(order: ManagedOrder | null): TableDerivedStatus {
    if (!order || order.state === 'CLOSED' || order.state === 'CANCELLED') {
      return 'AVAILABLE';
    }
    if (order.state === 'READY_FOR_BILLING') {
      return 'BILL_PENDING';
    }
    return 'OCCUPIED';
  }

  getTablesForFloor(outletId: string, floorId?: string): FloorTable[] {
    return this.tableBlueprints
      .filter((t) => t.outletId === outletId && (!floorId || t.floorId === floorId))
      .map((bp) => {
        const active =
          this.orders.find(
            (o) =>
              o.outletId === outletId &&
              o.tableId === bp.id &&
              o.orderType === 'DINE_IN' &&
              o.state !== 'CLOSED' &&
              o.state !== 'CANCELLED',
          ) ?? null;

        return {
          ...bp,
          derivedStatus: this.deriveTableStatus(active),
          activeOrder: active ? this.toOrderSummary(active) : null,
        };
      });
  }

  getNotifications(outletId: string): FloorNotification[] {
    const notices: FloorNotification[] = [];
    const tables = this.getTablesForFloor(outletId);

    for (const table of tables) {
      if (table.derivedStatus === 'BILL_PENDING' && table.activeOrder) {
        notices.push({
          id: `notif-bill-${table.id}`,
          title: `Bill pending at ${table.tableNumber}`,
          detail: `${table.activeOrder.orderNumber} · ${table.activeOrder.guestCount} guests awaiting settlement`,
          timeAgo: 'Billing',
          category: 'billing',
          tableId: table.id,
          floorId: table.floorId,
        });
      }
    }

    const readyKots = this.kots.filter((k) => k.outletId === outletId && k.status === 'READY');
    for (const kot of readyKots.slice(0, 3)) {
      notices.push({
        id: `notif-kot-${kot.id}`,
        title: `${kot.kotNumber} ready for pickup`,
        detail: `${kot.tableNumber ? `Table ${kot.tableNumber}` : 'Takeaway'} · ${kot.orderNumber}`,
        timeAgo: 'Ready',
        category: 'kitchen',
      });
    }

    return notices;
  }

  getAdminNotifications(): FloorNotification[] {
    const notices: FloorNotification[] = [];
    for (const outlet of this.outlets) {
      for (const ing of this.ingredients) {
        const balance = ing.outletBalances[outlet.id] ?? 0;
        if (balance <= ing.lowStockThreshold) {
          const isOut = balance <= 0;
          notices.push({
            id: `notif-stock-${outlet.id}-${ing.id}`,
            title: isOut ? `${ing.name} out of stock` : `${ing.name} low stock`,
            detail: `${outlet.name} · ${balance} ${ing.baseUnit} left (alert at ${ing.lowStockThreshold} ${ing.baseUnit})`,
            timeAgo: isOut ? 'Out' : 'Low',
            category: 'inventory',
            outletId: outlet.id,
          });
        }
      }
    }
    return notices;
  }

  getKitchenNotifications(outletId: string): FloorNotification[] {
    const notices: FloorNotification[] = [];
    const incomingKots = this.kots.filter((k) => k.outletId === outletId && k.status === 'NEW');
    for (const kot of incomingKots.slice(0, 5)) {
      notices.push({
        id: `notif-kds-${kot.id}`,
        title: `New ticket ${kot.kotNumber}`,
        detail: `${kot.tableNumber ? `Table ${kot.tableNumber}` : 'Takeaway'} · ${kot.lines.length} ${kot.lines.length === 1 ? 'item' : 'items'} queued`,
        timeAgo: 'New',
        category: 'kitchen',
        outletId,
      });
    }
    return notices;
  }

  // --- FLOOR & TABLE MUTATIONS ---
  startDineInOrder(params: {
    outletId: string;
    tableId: string;
    guestCount: number;
    serverName: string;
    notes?: string;
  }): {table: FloorTable; order: ManagedOrder} {
    const bp = this.tableBlueprints.find(
      (t) => t.id === params.tableId && t.outletId === params.outletId,
    );
    if (!bp) throw new Error('Table not found in the active outlet.');

    const existing = this.orders.find(
      (o) =>
        o.outletId === params.outletId &&
        o.tableId === bp.id &&
        o.state !== 'CLOSED' &&
        o.state !== 'CANCELLED',
    );
    if (existing) {
      throw new Error(`Table ${bp.tableNumber} already has an open order (${existing.orderNumber}).`);
    }

    const code = this.getOutletCode(params.outletId);
    const num = ++this.seq.order;
    const order: ManagedOrder = {
      id: `ord-${code.toLowerCase()}-${num}`,
      orderNumber: `ORD-${code}-${String(num).padStart(4, '0')}`,
      outletId: params.outletId,
      orderType: 'DINE_IN',
      tableId: bp.id,
      tableNumber: bp.tableNumber,
      guestCount: Math.max(1, Math.min(params.guestCount, bp.capacity)),
      state: 'DRAFT',
      openedAt: new Date().toISOString(),
      serverName: params.serverName,
      notes: params.notes?.trim() || undefined,
      lines: [],
      discount: {type: 'NONE', value: 0},
      billFrozen: false,
      payments: [],
    };
    this.orders.unshift(order);
    const table = this.getTablesForFloor(params.outletId, bp.floorId).find((t) => t.id === bp.id)!;
    return {table, order};
  }

  createTakeawayOrder(params: {
    outletId: string;
    customerLabel: string;
    serverName: string;
    phone?: string;
    notes?: string;
  }): ManagedOrder {
    const code = this.getOutletCode(params.outletId);
    const num = ++this.seq.order;
    const order: ManagedOrder = {
      id: `tw-${code.toLowerCase()}-${num}`,
      orderNumber: `TW-${code}-${String(num).padStart(4, '0')}`,
      outletId: params.outletId,
      orderType: 'TAKEAWAY',
      tableId: null,
      customerLabel: params.customerLabel.trim() || 'Walk-in Guest',
      guestCount: 1,
      state: 'DRAFT',
      openedAt: new Date().toISOString(),
      serverName: params.serverName,
      notes: [params.phone, params.notes].filter(Boolean).join(' · ') || undefined,
      lines: [],
      discount: {type: 'NONE', value: 0},
      billFrozen: false,
      payments: [],
    };
    this.orders.unshift(order);
    return order;
  }

  // --- OUTLET-SCOPED MENU PRICING & DISCOUNTS ---
  getEffectiveItemPricing(itemId: string, outletId: string): EffectiveItemPricing {
    const item = this.menuItems.find((m) => m.id === itemId);
    if (!item) {
      return {
        basePrice: 0,
        effectivePrice: 0,
        discountPercent: 0,
        discountSource: 'NONE',
        discountScope: 'ALL',
      };
    }

    const cat = this.categories.find((c) => c.id === item.categoryId);
    const itemMatchesOutlet =
      item.discountPercent > 0 &&
      doesDiscountScopeMatchOutlet(item.discountScope, outletId);
    const catMatchesOutlet =
      Boolean(cat) &&
      (cat?.discountPercent ?? 0) > 0 &&
      Boolean(cat && doesDiscountScopeMatchOutlet(cat.discountScope, outletId));

    if (itemMatchesOutlet) {
      const effectivePrice = roundHalfUp2(
        item.basePrice * (1 - item.discountPercent / 100),
      );
      return {
        basePrice: item.basePrice,
        effectivePrice,
        discountPercent: item.discountPercent,
        discountSource: 'ITEM',
        discountScope: item.discountScope,
      };
    }

    if (cat && catMatchesOutlet) {
      const effectivePrice = roundHalfUp2(
        item.basePrice * (1 - cat.discountPercent / 100),
      );
      return {
        basePrice: item.basePrice,
        effectivePrice,
        discountPercent: cat.discountPercent,
        discountSource: 'CATEGORY',
        discountScope: cat.discountScope,
      };
    }

    return {
      basePrice: item.basePrice,
      effectivePrice: item.basePrice,
      discountPercent: 0,
      discountSource: 'NONE',
      discountScope: 'ALL',
    };
  }

  // --- POS ORDER & CART MUTATIONS ---
  isMenuItemOrderableInOutlet(itemId: string, outletId: string): {ok: boolean; reason?: string} {
    const item = this.menuItems.find((m) => m.id === itemId);
    if (!item) return {ok: false, reason: 'Menu item does not exist.'};
    const cat = this.categories.find((c) => c.id === item.categoryId);
    if (!cat || !cat.isActive) {
      return {ok: false, reason: `Category "${cat?.name ?? 'Unknown'}" is currently disabled by Admin.`};
    }
    if (!item.isActive) {
      return {ok: false, reason: `"${item.name}" is disabled globally in the master menu.`};
    }
    if (!item.outletAvailability[outletId]) {
      return {ok: false, reason: `"${item.name}" is unavailable in this outlet.`};
    }
    return {ok: true};
  }

  addItemToOrder(params: {
    outletId: string;
    orderId: string;
    itemId: string;
    quantity?: number;
    notes?: string;
  }): ManagedOrder {
    const order = this.orders.find((o) => o.id === params.orderId && o.outletId === params.outletId);
    if (!order) throw new Error('Order not found in this outlet.');
    if (order.state === 'CLOSED' || order.state === 'CANCELLED') {
      throw new Error('Cannot modify a closed or cancelled order.');
    }
    if (order.billFrozen) {
      throw new Error('Bill is frozen after first payment. Complete payment to close.');
    }

    const check = this.isMenuItemOrderableInOutlet(params.itemId, params.outletId);
    if (!check.ok) throw new Error(check.reason);

    const item = this.menuItems.find((m) => m.id === params.itemId)!;
    const pricing = this.getEffectiveItemPricing(item.id, params.outletId);
    const qtyToAdd = Math.max(1, params.quantity ?? 1);

    // If an unsubmitted draft line exists with identical item & snapshotted price/tax/discount, increment it;
    // otherwise add a fresh line so previously submitted KOTs are never retroactively changed.
    const existingDraft = order.lines.find(
      (l) =>
        l.itemId === item.id &&
        l.submittedQuantity === 0 &&
        l.unitPriceSnapshot === item.basePrice &&
        l.taxRateSnapshot === item.gstRate &&
        l.categoryDiscountSnapshot === pricing.discountPercent &&
        (l.notes ?? '') === (params.notes?.trim() ?? ''),
    );

    if (existingDraft) {
      existingDraft.quantity += qtyToAdd;
      existingDraft.lineTotal = roundHalfUp2(existingDraft.quantity * pricing.effectivePrice);
    } else {
      const lineId = `ol-${++this.seq.line}`;
      const newLine: ManagedOrderLine = {
        id: lineId,
        itemId: item.id,
        nameSnapshot: item.name,
        quantity: qtyToAdd,
        submittedQuantity: 0,
        cancelledQuantity: 0,
        unitPriceSnapshot: item.basePrice,
        taxRateSnapshot: item.gstRate,
        categoryDiscountSnapshot: pricing.discountPercent,
        lineTotal: roundHalfUp2(qtyToAdd * pricing.effectivePrice),
        kotStage: 'NONE',
        notes: params.notes?.trim() || undefined,
      };
      order.lines.push(newLine);
    }

    // Reopen READY_FOR_BILLING -> ACTIVE when adding new items before payment starts
    if (order.state === 'READY_FOR_BILLING') {
      order.state = 'ACTIVE';
    }
    return order;
  }

  updateDraftLine(params: {
    outletId: string;
    orderId: string;
    lineId: string;
    deltaQty?: number;
    notes?: string;
  }): ManagedOrder {
    const order = this.orders.find((o) => o.id === params.orderId && o.outletId === params.outletId);
    if (!order) throw new Error('Order not found.');
    if (order.billFrozen || order.state === 'CLOSED') {
      throw new Error('Order cannot be edited after payment or closure.');
    }
    const line = order.lines.find((l) => l.id === params.lineId);
    if (!line) throw new Error('Order line not found.');

    if (params.notes !== undefined) {
      line.notes = params.notes.trim() || undefined;
    }

    if (params.deltaQty !== undefined) {
      const nextQty = line.quantity + params.deltaQty;
      if (nextQty < line.submittedQuantity) {
        throw new Error('Submitted quantities must be cancelled with a reason, not reduced directly.');
      }
      if (nextQty <= 0 && line.submittedQuantity === 0) {
        order.lines = order.lines.filter((l) => l.id !== line.id);
      } else {
        line.quantity = nextQty;
        line.lineTotal = roundHalfUp2(line.quantity * line.unitPriceSnapshot);
      }
    }

    return order;
  }

  sendToKitchen(params: {outletId: string; orderId: string}): {order: ManagedOrder; kot: KitchenTicket} {
    const order = this.orders.find((o) => o.id === params.orderId && o.outletId === params.outletId);
    if (!order) throw new Error('Order not found.');
    if (order.billFrozen || order.state === 'CLOSED') {
      throw new Error('Cannot send to kitchen on a frozen or closed order.');
    }

    const unsubmittedLines = order.lines.filter((l) => l.quantity > l.submittedQuantity);
    if (unsubmittedLines.length === 0) {
      throw new Error('No new unsubmitted items to send to kitchen.');
    }

    const code = this.getOutletCode(params.outletId);
    const kotNum = ++this.seq.kot;
    const kot: KitchenTicket = {
      id: `kot-${code.toLowerCase()}-${kotNum}`,
      kotNumber: `KOT-${code}-${String(kotNum).padStart(4, '0')}`,
      outletId: params.outletId,
      orderId: order.id,
      orderNumber: order.orderNumber,
      orderType: order.orderType,
      tableNumber: order.tableNumber,
      customerLabel: order.customerLabel,
      status: 'NEW',
      createdAt: new Date().toISOString(),
      stockDeducted: false,
      lines: unsubmittedLines.map((line, idx) => {
        const delta = line.quantity - line.submittedQuantity;
        line.submittedQuantity = line.quantity;
        line.kotStage = 'NEW';
        return {
          id: `kl-${kotNum}-${idx}`,
          orderLineId: line.id,
          itemId: line.itemId,
          nameSnapshot: line.nameSnapshot,
          quantity: delta,
          cancelledQuantity: 0,
          notes: line.notes,
          recipeSnapshot: snapshotRecipeForDish(line.itemId, this.recipes, this.ingredients),
        };
      }),
    };

    this.kots.unshift(kot);
    order.state = 'ACTIVE';
    return {order, kot};
  }

  cancelSubmittedLine(params: {
    outletId: string;
    orderId: string;
    lineId: string;
    cancelQty?: number;
    reason: string;
    actorName: string;
  }): ManagedOrder {
    const order = this.orders.find((o) => o.id === params.orderId && o.outletId === params.outletId);
    if (!order) throw new Error('Order not found.');
    if (order.billFrozen || order.state === 'CLOSED') {
      throw new Error('Cannot cancel items after payment has started.');
    }
    if (!params.reason.trim()) {
      throw new Error('A cancellation reason is required.');
    }

    const line = order.lines.find((l) => l.id === params.lineId);
    if (!line) throw new Error('Order line not found.');
    if (line.kotStage === 'READY') {
      throw new Error('Prepared (Ready) items cannot be cancelled in ordinary POS flow.');
    }

    const activeSubmitted = line.submittedQuantity - line.cancelledQuantity;
    if (activeSubmitted <= 0) {
      throw new Error('No active submitted quantity left to cancel.');
    }

    const requestedCancel = Math.max(
      1,
      Math.min(activeSubmitted, Math.round(params.cancelQty ?? activeSubmitted)),
    );

    // Cancel up to requestedCancel across open NEW or PREPARING KOTs containing this order line
    const matchingKots = this.kots.filter(
      (k) =>
        k.outletId === params.outletId &&
        k.orderId === order.id &&
        (k.status === 'NEW' || k.status === 'PREPARING'),
    );

    let remainingToCancel = requestedCancel;
    let cancelledNow = 0;

    for (const kot of matchingKots) {
      if (remainingToCancel <= 0) break;
      for (const kl of kot.lines) {
        if (remainingToCancel <= 0) break;
        if (kl.orderLineId === line.id) {
          const remainingInKot = kl.quantity - kl.cancelledQuantity;
          const take = Math.min(remainingInKot, remainingToCancel);
          if (take > 0) {
            kl.cancelledQuantity += take;
            cancelledNow += take;
            remainingToCancel -= take;

            // If stock was already deducted (KOT in PREPARING), post positive CANCEL_REVERSAL!
            if (kot.stockDeducted) {
              for (const snap of kl.recipeSnapshot) {
                const ing = this.ingredients.find((i) => i.id === snap.ingredientId);
                if (!ing) continue;
                const returnQty = roundHalfUp2(snap.quantityPerDish * take);
                const nextBal = roundHalfUp2((ing.outletBalances[params.outletId] ?? 0) + returnQty);
                ing.outletBalances[params.outletId] = nextBal;
                this.movements.unshift({
                  id: `mov-${++this.seq.mov}`,
                  outletId: params.outletId,
                  ingredientId: ing.id,
                  ingredientName: ing.name,
                  baseUnit: ing.baseUnit,
                  movementType: 'CANCEL_REVERSAL',
                  delta: returnQty,
                  balanceAfter: nextBal,
                  reason: `Cancelled ${take}× ${line.nameSnapshot}: ${params.reason.trim()}`,
                  referenceCode: kot.kotNumber,
                  createdAt: new Date().toISOString(),
                  actorName: params.actorName,
                });
              }
            }
          }
        }
      }
      // If KOT has zero remaining active units, mark CANCELLED
      const kotHasActive = kot.lines.some((kl) => kl.quantity - kl.cancelledQuantity > 0);
      if (!kotHasActive) {
        kot.status = 'CANCELLED';
      }
    }

    line.cancelledQuantity += Math.max(cancelledNow, Math.min(requestedCancel, activeSubmitted));
    line.cancelReason = params.reason.trim();
    this.recomputeOrderReadyState(order);
    return order;
  }

  // --- KITCHEN KDS MUTATIONS (Atomic Stock Deduction on Start Preparing!) ---
  startPreparingKot(params: {outletId: string; kotId: string; actorName: string}): KitchenTicket {
    const kot = this.kots.find((k) => k.id === params.kotId && k.outletId === params.outletId);
    if (!kot) throw new Error('Kitchen ticket not found in this outlet.');
    if (kot.status !== 'NEW') {
      throw new Error(`Invalid transition: ticket ${kot.kotNumber} is already ${kot.status}.`);
    }

    const activeLines = kot.lines.filter((kl) => kl.quantity - kl.cancelledQuantity > 0);
    if (activeLines.length === 0) {
      throw new Error('Cannot start a ticket with zero active quantities.');
    }

    // Aggregate required quantities per ingredient from the immutable KOT recipe snapshot (Scenario S9)
    const neededByIngredient = new Map<
      string,
      {name: string; unit: BaseUnit; required: number}
    >();

    for (const kl of activeLines) {
      const activeQty = kl.quantity - kl.cancelledQuantity;
      for (const snap of kl.recipeSnapshot) {
        const prev = neededByIngredient.get(snap.ingredientId);
        const add = snap.quantityPerDish * activeQty;
        if (prev) {
          prev.required += add;
        } else {
          neededByIngredient.set(snap.ingredientId, {
            name: snap.ingredientName,
            unit: snap.baseUnit,
            required: add,
          });
        }
      }
    }

    // Atomic verification BEFORE deducting anything (Scenario S5 rollback safety!)
    const shortages: string[] = [];
    for (const [ingId, req] of neededByIngredient.entries()) {
      const ing = this.ingredients.find((i) => i.id === ingId);
      const available = ing?.outletBalances[params.outletId] ?? 0;
      if (available < req.required) {
        shortages.push(`${req.name}: need ${req.required} ${req.unit}, have ${available} ${req.unit}`);
      }
    }

    if (shortages.length > 0) {
      throw new Error(`Insufficient stock — ${shortages.join('; ')}. No stock deducted.`);
    }

    // Deduct stock once per ingredient & append signed ledger entries (Scenario S4)
    if (!kot.stockDeducted) {
      for (const [ingId, req] of neededByIngredient.entries()) {
        const ing = this.ingredients.find((i) => i.id === ingId);
        if (!ing) continue;
        const current = ing.outletBalances[params.outletId] ?? 0;
        const nextBal = roundHalfUp2(current - req.required);
        ing.outletBalances[params.outletId] = nextBal;
        this.movements.unshift({
          id: `mov-${++this.seq.mov}`,
          outletId: params.outletId,
          ingredientId: ing.id,
          ingredientName: ing.name,
          baseUnit: ing.baseUnit,
          movementType: 'KOT_CONSUMPTION',
          delta: -req.required,
          balanceAfter: nextBal,
          reason: `Prepared ${kot.kotNumber} (${kot.tableNumber ? `Table ${kot.tableNumber}` : 'Takeaway'})`,
          referenceCode: kot.kotNumber,
          createdAt: new Date().toISOString(),
          actorName: params.actorName,
        });
      }
      kot.stockDeducted = true;
    }

    kot.status = 'PREPARING';
    kot.startedAt = new Date().toISOString();

    const order = this.orders.find((o) => o.id === kot.orderId);
    if (order) {
      for (const kl of activeLines) {
        const orderLine = order.lines.find((l) => l.id === kl.orderLineId);
        if (orderLine && orderLine.kotStage === 'NEW') {
          orderLine.kotStage = 'PREPARING';
        }
      }
    }

    return kot;
  }

  markKotReady(params: {outletId: string; kotId: string}): KitchenTicket {
    const kot = this.kots.find((k) => k.id === params.kotId && k.outletId === params.outletId);
    if (!kot) throw new Error('Kitchen ticket not found in this outlet.');
    if (kot.status !== 'PREPARING') {
      throw new Error(`Ticket must be PREPARING before marking READY (currently ${kot.status}).`);
    }

    const activeLines = kot.lines.filter((kl) => kl.quantity - kl.cancelledQuantity > 0);
    if (activeLines.length === 0) {
      throw new Error('A fully cancelled ticket cannot be marked Ready.');
    }

    kot.status = 'READY';
    kot.readyAt = new Date().toISOString();

    const order = this.orders.find((o) => o.id === kot.orderId);
    if (order) {
      for (const kl of activeLines) {
        const orderLine = order.lines.find((l) => l.id === kl.orderLineId);
        if (orderLine) {
          orderLine.kotStage = 'READY';
        }
      }
      this.recomputeOrderReadyState(order);
    }

    return kot;
  }

  private recomputeOrderReadyState(order: ManagedOrder): void {
    if (order.state === 'CLOSED' || order.state === 'CANCELLED') return;
    const chargeable = order.lines.filter((l) => l.quantity - l.cancelledQuantity > 0);
    if (chargeable.length === 0) return;

    const allSubmitted = chargeable.every((l) => l.submittedQuantity >= l.quantity);
    const orderKots = this.kots.filter((k) => k.orderId === order.id && k.status !== 'CANCELLED');
    const allKotsReady = orderKots.length > 0 && orderKots.every((k) => k.status === 'READY');

    if (allSubmitted && allKotsReady) {
      order.state = 'READY_FOR_BILLING';
      if (!order.billNumber) {
        const code = this.getOutletCode(order.outletId);
        order.billNumber = `${code}-2026-${String(++this.seq.bill).padStart(6, '0')}`;
      }
    }
  }

  // --- BILLING & PAYMENTS ---
  requestBill(params: {outletId: string; orderId: string}): ManagedOrder {
    const order = this.orders.find((o) => o.id === params.orderId && o.outletId === params.outletId);
    if (!order) throw new Error('Order not found.');
    const hasUnsubmitted = order.lines.some((l) => l.quantity > l.submittedQuantity);
    if (hasUnsubmitted) {
      throw new Error('Send all draft items to kitchen before generating the bill.');
    }
    const chargeable = order.lines.filter((l) => l.quantity - l.cancelledQuantity > 0);
    if (chargeable.length === 0) {
      throw new Error('Cannot bill an empty order.');
    }
    if (!order.billNumber) {
      const code = this.getOutletCode(order.outletId);
      order.billNumber = `${code}-2026-${String(++this.seq.bill).padStart(6, '0')}`;
    }
    order.state = 'READY_FOR_BILLING';
    return order;
  }

  applyOrderDiscount(params: {
    outletId: string;
    orderId: string;
    discount: OrderDiscount;
  }): ManagedOrder {
    const order = this.orders.find((o) => o.id === params.orderId && o.outletId === params.outletId);
    if (!order) throw new Error('Order not found.');
    if (order.billFrozen) {
      throw new Error('Discount cannot be changed once payment has started.');
    }
    if (params.discount.value < 0) {
      throw new Error('Discount cannot be negative.');
    }
    if (params.discount.type === 'PERCENT' && params.discount.value > 100) {
      throw new Error('Percentage discount cannot exceed 100%.');
    }
    order.discount = {...params.discount};
    return order;
  }

  recordPayment(params: {
    outletId: string;
    orderId: string;
    method: PaymentMethod;
    amount: number;
    reference?: string;
    actorName: string;
  }): ManagedOrder {
    const order = this.orders.find((o) => o.id === params.orderId && o.outletId === params.outletId);
    if (!order) throw new Error('Order not found.');
    if (order.state === 'CLOSED') {
      throw new Error('Order is already closed.');
    }

    const amount = roundHalfUp2(params.amount);
    if (amount <= 0) {
      throw new Error('Payment amount must be greater than ₹0.');
    }

    if (!order.billNumber) {
      const code = this.getOutletCode(order.outletId);
      order.billNumber = `${code}-2026-${String(++this.seq.bill).padStart(6, '0')}`;
    }

    const calc = calculateOrderBill(order);
    if (calc.outstandingBalance <= 0) {
      throw new Error('Bill is already settled in full.');
    }
    if (amount > calc.outstandingBalance + 0.001) {
      throw new Error(`Overpayment blocked: max remaining balance is ₹${calc.outstandingBalance.toFixed(2)}.`);
    }

    const payment: PaymentRecord = {
      id: `pay-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      outletId: params.outletId,
      orderId: order.id,
      billNumber: order.billNumber,
      method: params.method,
      amount,
      reference: params.reference?.trim() || undefined,
      recordedBy: params.actorName,
      createdAt: new Date().toISOString(),
    };

    order.payments.push(payment);
    order.billFrozen = true;
    return order;
  }

  closeOrder(params: {outletId: string; orderId: string}): ManagedOrder {
    const order = this.orders.find((o) => o.id === params.orderId && o.outletId === params.outletId);
    if (!order) throw new Error('Order not found.');
    if (order.state === 'CLOSED') {
      throw new Error('Order is already closed.');
    }

    const openKots = this.kots.filter(
      (k) => k.orderId === order.id && (k.status === 'NEW' || k.status === 'PREPARING'),
    );
    if (openKots.length > 0) {
      throw new Error('All kitchen tickets must be Ready before closing the order.');
    }

    const calc = calculateOrderBill(order);
    if (calc.payableTotal <= 0) {
      throw new Error('Cannot close an empty order with ₹0 payable.');
    }
    if (calc.outstandingBalance > 0.009) {
      throw new Error(`Outstanding balance ₹${calc.outstandingBalance.toFixed(2)} must be settled before closing.`);
    }

    order.state = 'CLOSED';
    order.closedAt = new Date().toISOString();
    this.logAudit({
      outletId: order.outletId,
      category: 'ORDER',
      action: `Bill ${order.billNumber ?? order.orderNumber} settled`,
      detail: `${order.tableNumber ? `Table ${order.tableNumber}` : 'Takeaway'} closed · ₹${calc.payableTotal.toFixed(2)} collected.`,
      actorName: order.serverName,
    });
    return order;
  }

  // --- AUTHENTICATION ---
  authenticate(
    email: string,
    password: string,
  ): {ok: boolean; user?: StaffUser; error?: string} {
    const cleanEmail = email.trim().toLowerCase();
    const user = this.staff.find((s) => s.email.toLowerCase() === cleanEmail);
    if (!user || user.password !== password) {
      return {ok: false, error: 'Invalid email or password. Try demo1234 for seeded accounts.'};
    }
    if (!user.isActive) {
      return {ok: false, error: 'This staff account has been deactivated by Brand Admin.'};
    }
    return {ok: true, user};
  }

  // --- BRAND ADMIN: OUTLETS & DYNAMIC FLOORS / ROOMS ---
  createOutlet(params: {
    name: string;
    city: string;
    code: string;
    actorName?: string;
  }): Outlet {
    const cleanName = params.name.trim();
    const cleanCity = params.city.trim() || cleanName;
    const cleanCode = params.code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
    if (!cleanName) throw new Error('Outlet name is required.');
    if (cleanCode.length < 2) throw new Error('Outlet code must be 2–5 letters or numbers.');
    if (this.outlets.some((o) => o.code.toUpperCase() === cleanCode)) {
      throw new Error(`Outlet code "${cleanCode}" is already in use.`);
    }

    const outletId = `outlet-${cleanCode.toLowerCase()}-${Date.now().toString(36).slice(-4)}`;
    const outlet: Outlet = {
      id: outletId,
      code: cleanCode,
      brandName: 'Urban Fork',
      name: cleanName,
      city: cleanCity,
      currency: 'INR',
      isActive: true,
      activeShift: {name: 'Dinner Shift', window: '6:00 – 11:30 PM'},
    };
    this.outlets.push(outlet);

    // Provision default Main Dining floor with 6 starter tables
    const mainFloorId = `floor-${cleanCode.toLowerCase()}-main-${Date.now().toString(36).slice(-3)}`;
    this.floors.push({
      id: mainFloorId,
      outletId,
      name: 'Main Dining',
      code: 'MD',
      description: 'Primary dining area.',
      canvasWidth: 960,
      canvasHeight: 560,
      fixtures: [],
    });

    const starterCapacities = [2, 4, 4, 4, 6, 4];
    const starterShapes: TableShape[] = ['round', 'square', 'square', 'booth', 'rectangle', 'round'];
    starterCapacities.forEach((cap, idx) => {
      this.addTableToFloor({
        outletId,
        floorId: mainFloorId,
        tableNumber: `T${String(idx + 1).padStart(2, '0')}`,
        capacity: cap,
        shape: starterShapes[idx],
      });
    });

    // Enable menu items by default in new outlet
    for (const item of this.menuItems) {
      item.outletAvailability[outletId] = true;
    }

    // Initialize independent ingredient stock balances for new outlet
    for (const ing of this.ingredients) {
      const openingBalance = Math.max(ing.lowStockThreshold * 2, ing.baseUnit === 'piece' ? 20 : 1000);
      ing.outletBalances[outletId] = openingBalance;
    }

    // Grant all Brand Admins access to the new outlet
    for (const member of this.staff) {
      if (member.role === 'BRAND_ADMIN' && !member.assignedOutletIds.includes(outletId)) {
        member.assignedOutletIds.push(outletId);
      }
    }

    this.logAudit({
      outletId,
      category: 'OUTLET',
      action: `Created outlet ${cleanName} (${cleanCode})`,
      detail: 'Provisioned Main Dining (6 tables) and independent ingredient stock.',
      actorName: params.actorName ?? 'Brand Admin',
    });

    return outlet;
  }

  updateOutlet(params: {
    outletId: string;
    name?: string;
    city?: string;
    code?: string;
    isActive?: boolean;
    actorName?: string;
  }): Outlet {
    const outlet = this.outlets.find((o) => o.id === params.outletId);
    if (!outlet) throw new Error('Outlet not found.');

    if (params.code !== undefined) {
      const cleanCode = params.code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
      if (cleanCode.length < 2) throw new Error('Outlet code must be 2–5 letters or numbers.');
      if (
        cleanCode !== outlet.code.toUpperCase() &&
        this.outlets.some((o) => o.id !== outlet.id && o.code.toUpperCase() === cleanCode)
      ) {
        throw new Error(`Outlet code "${cleanCode}" is already in use.`);
      }
      outlet.code = cleanCode;
    }

    if (params.name?.trim()) outlet.name = params.name.trim();
    if (params.city?.trim()) outlet.city = params.city.trim();
    if (params.isActive !== undefined) {
      if (!params.isActive && this.outlets.filter((o) => o.isActive !== false).length <= 1) {
        throw new Error('At least one restaurant outlet must remain active.');
      }
      outlet.isActive = params.isActive;
    }

    this.logAudit({
      outletId: outlet.id,
      category: 'OUTLET',
      action: `Updated outlet ${outlet.name}`,
      detail: `Code ${outlet.code} · ${outlet.isActive === false ? 'Inactive' : 'Active'}`,
      actorName: params.actorName ?? 'Brand Admin',
    });

    return outlet;
  }

  deleteOutlet(outletId: string, actorName?: string): Outlet {
    const idx = this.outlets.findIndex((o) => o.id === outletId);
    if (idx === -1) throw new Error('Outlet not found.');
    if (this.outlets.length <= 1) {
      throw new Error('At least one restaurant outlet must remain.');
    }

    const hasOpenOrders = this.orders.some(
      (o) => o.outletId === outletId && o.state !== 'CLOSED' && o.state !== 'CANCELLED',
    );
    if (hasOpenOrders) {
      throw new Error('Settle or cancel active orders at this outlet before deleting it.');
    }

    const [removed] = this.outlets.splice(idx, 1);

    // Clean up floors, tables, per-outlet stock, menu availability & scoped discounts
    this.floors = this.floors.filter((f) => f.outletId !== outletId);
    this.tableBlueprints = this.tableBlueprints.filter((t) => t.outletId !== outletId);

    for (const ing of this.ingredients) {
      delete ing.outletBalances[outletId];
    }

    for (const cat of this.categories) {
      if (Array.isArray(cat.discountScope)) {
        const remaining = cat.discountScope.filter((id) => id !== outletId);
        if (remaining.length === 0) {
          cat.discountScope = 'ALL';
          cat.discountPercent = 0;
        } else {
          cat.discountScope = remaining;
        }
      }
    }

    for (const item of this.menuItems) {
      delete item.outletAvailability[outletId];
      if (Array.isArray(item.discountScope)) {
        const remaining = item.discountScope.filter((id) => id !== outletId);
        if (remaining.length === 0) {
          item.discountScope = 'ALL';
          item.discountPercent = 0;
        } else {
          item.discountScope = remaining;
        }
      }
    }

    // Remove deleted outlet from Brand Admins and remove staff tied exclusively to this outlet
    this.staff = this.staff.filter((s) => {
      if (s.role === 'BRAND_ADMIN') {
        s.assignedOutletIds = s.assignedOutletIds.filter((id) => id !== outletId);
        return true;
      }
      s.assignedOutletIds = s.assignedOutletIds.filter((id) => id !== outletId);
      return s.assignedOutletIds.length > 0;
    });

    this.logAudit({
      outletId: 'ALL',
      category: 'OUTLET',
      action: `Deleted outlet ${removed.name}`,
      detail: 'Removed outlet floors, tables, stock balances, and outlet-only staff.',
      actorName: actorName ?? 'Brand Admin',
    });

    return removed;
  }

  addFloorToOutlet(params: {
    outletId: string;
    name: string;
    initialTables?: number;
    actorName?: string;
  }): FloorZone {
    const cleanName = params.name.trim();
    if (!cleanName) throw new Error('Floor or room name is required.');
    const outletFloors = this.floors.filter((f) => f.outletId === params.outletId);
    if (outletFloors.some((f) => f.name.toLowerCase() === cleanName.toLowerCase())) {
      throw new Error(`"${cleanName}" already exists in this outlet.`);
    }

    const words = cleanName.split(/\s+/).filter(Boolean);
    const code =
      words.length >= 2
        ? (words[0][0] + words[1][0]).toUpperCase()
        : cleanName.slice(0, 2).toUpperCase();

    const floor: FloorZone = {
      id: `floor-${params.outletId}-${Date.now().toString(36)}`,
      outletId: params.outletId,
      name: cleanName,
      code,
      description: `${cleanName} seating area.`,
      canvasWidth: 960,
      canvasHeight: 560,
      fixtures: [],
    };
    this.floors.push(floor);

    const starterCount = Math.max(1, Math.min(20, params.initialTables ?? 4));
    const prefix = code.replace(/[^A-Z]/g, '').slice(0, 1) || 'T';
    let idx = 1;
    for (let i = 0; i < starterCount; i++) {
      let tableLabel = '';
      while (!tableLabel) {
        const candidate = `${prefix}${String(idx).padStart(2, '0')}`;
        idx += 1;
        const exists = this.tableBlueprints.some(
          (t) =>
            t.outletId === params.outletId &&
            t.tableNumber.toUpperCase() === candidate.toUpperCase(),
        );
        if (!exists) tableLabel = candidate;
      }
      this.addTableToFloor({
        outletId: params.outletId,
        floorId: floor.id,
        tableNumber: tableLabel,
        capacity: 4,
        shape: 'square',
      });
    }

    this.logAudit({
      outletId: params.outletId,
      category: 'FLOOR',
      action: `Added floor "${cleanName}"`,
      detail: `Created with ${starterCount} tables.`,
      actorName: params.actorName ?? 'Brand Admin',
    });

    return floor;
  }

  renameFloor(params: {
    outletId: string;
    floorId: string;
    name: string;
    actorName?: string;
  }): FloorZone {
    const cleanName = params.name.trim();
    if (!cleanName) throw new Error('Floor or room name cannot be empty.');
    const floor = this.floors.find(
      (f) => f.id === params.floorId && f.outletId === params.outletId,
    );
    if (!floor) throw new Error('Floor not found.');

    const duplicate = this.floors.some(
      (f) =>
        f.outletId === params.outletId &&
        f.id !== floor.id &&
        f.name.toLowerCase() === cleanName.toLowerCase(),
    );
    if (duplicate) throw new Error(`"${cleanName}" already exists in this outlet.`);

    const previous = floor.name;
    floor.name = cleanName;
    floor.description = `${cleanName} seating area.`;

    this.logAudit({
      outletId: params.outletId,
      category: 'FLOOR',
      action: `Renamed floor "${previous}" to "${cleanName}"`,
      detail: 'Floor name updated across layout and staff views.',
      actorName: params.actorName ?? 'Brand Admin',
    });

    return floor;
  }

  removeFloorFromOutlet(outletId: string, floorId: string, actorName = 'Brand Admin'): void {
    const outletFloors = this.floors.filter((f) => f.outletId === outletId);
    if (outletFloors.length <= 1) {
      throw new Error('At least one floor must remain in an outlet.');
    }
    const target = outletFloors.find((f) => f.id === floorId);
    if (!target) throw new Error('Floor not found.');

    const floorTableIds = new Set(
      this.tableBlueprints
        .filter((t) => t.outletId === outletId && t.floorId === floorId)
        .map((t) => t.id),
    );
    const hasActiveOrder = this.orders.some(
      (o) =>
        o.outletId === outletId &&
        o.tableId !== null &&
        floorTableIds.has(o.tableId) &&
        o.state !== 'CLOSED' &&
        o.state !== 'CANCELLED',
    );
    if (hasActiveOrder) {
      throw new Error(`Cannot remove "${target.name}" while tables on this floor have open orders.`);
    }

    this.tableBlueprints = this.tableBlueprints.filter(
      (t) => !(t.outletId === outletId && t.floorId === floorId),
    );
    this.floors = this.floors.filter((f) => f.id !== floorId);

    this.logAudit({
      outletId,
      category: 'FLOOR',
      action: `Removed floor "${target.name}"`,
      detail: 'Removed floor and its tables from the outlet layout.',
      actorName,
    });
  }

  // --- BRAND ADMIN: MENU, CATEGORIES, SHARED IMAGES, SCOPED DISCOUNTS, TAX, PRICES ---
  createCategory(name: string): MenuCategory {
    const clean = name.trim();
    if (!clean) throw new Error('Category name is required.');
    if (this.categories.some((c) => c.name.toLowerCase() === clean.toLowerCase())) {
      throw new Error(`Category "${clean}" already exists.`);
    }
    const cat: MenuCategory = {
      id: `cat-${Date.now()}`,
      name: clean,
      displayOrder: this.categories.length + 1,
      isActive: true,
      discountPercent: 0,
      discountScope: 'ALL',
    };
    this.categories.push(cat);
    this.logAudit({
      outletId: 'ALL',
      category: 'MENU',
      action: `Added category "${clean}"`,
      detail: 'New menu category created for all outlets.',
      actorName: 'Brand Admin',
    });
    return cat;
  }

  updateCategory(params: {
    categoryId: string;
    isActive?: boolean;
    discountPercent?: number;
    discountScope?: DiscountScope;
    name?: string;
    actorName?: string;
  }): MenuCategory {
    const cat = this.categories.find((c) => c.id === params.categoryId);
    if (!cat) throw new Error('Category not found.');
    if (params.isActive !== undefined) cat.isActive = params.isActive;
    if (params.discountPercent !== undefined) {
      cat.discountPercent = Math.max(0, Math.min(90, roundHalfUp2(params.discountPercent)));
    }
    if (params.discountScope !== undefined) {
      cat.discountScope =
        params.discountScope === 'ALL' ? 'ALL' : [...new Set(params.discountScope)];
    }
    if (params.name?.trim()) cat.name = params.name.trim();

    const scopeLabel =
      cat.discountScope === 'ALL'
        ? 'All Outlets'
        : cat.discountScope
            .map((id) => this.outlets.find((o) => o.id === id)?.name ?? id)
            .join(', ');

    const auditOutletId =
      cat.discountScope !== 'ALL' && cat.discountScope.length === 1
        ? cat.discountScope[0]
        : 'ALL';

    this.logAudit({
      outletId: auditOutletId,
      category: 'MENU',
      action: `Updated category "${cat.name}"`,
      detail:
        params.discountPercent !== undefined || params.discountScope !== undefined
          ? `Discount ${cat.discountPercent}% (${scopeLabel}). Earlier KOTs unaffected.`
          : cat.isActive
            ? 'Category enabled.'
            : 'Category disabled.',
      actorName: params.actorName ?? 'Brand Admin',
    });
    return cat;
  }

  updateMenuItem(params: {
    itemId: string;
    name?: string;
    description?: string;
    categoryId?: string;
    basePrice?: number;
    gstRate?: number;
    imageUrl?: string;
    isActive?: boolean;
    discountPercent?: number;
    discountScope?: DiscountScope;
    outletAvailability?: Record<string, boolean>;
    actorName?: string;
  }): MenuItem {
    const item = this.menuItems.find((m) => m.id === params.itemId);
    if (!item) throw new Error('Menu item not found.');
    if (params.name?.trim()) item.name = params.name.trim();
    if (params.description !== undefined) item.description = params.description.trim();
    if (params.categoryId) item.categoryId = params.categoryId;
    if (params.basePrice !== undefined && params.basePrice >= 0) {
      item.basePrice = roundHalfUp2(params.basePrice);
    }
    if (params.gstRate !== undefined && params.gstRate >= 0 && params.gstRate <= 28) {
      item.gstRate = roundHalfUp2(params.gstRate);
    }
    if (params.imageUrl !== undefined) {
      item.imageUrl = params.imageUrl.trim() || undefined;
    }
    if (params.isActive !== undefined) item.isActive = params.isActive;
    if (params.discountPercent !== undefined) {
      item.discountPercent = Math.max(0, Math.min(90, roundHalfUp2(params.discountPercent)));
    }
    if (params.discountScope !== undefined) {
      item.discountScope =
        params.discountScope === 'ALL' ? 'ALL' : [...new Set(params.discountScope)];
    }
    if (params.outletAvailability) {
      item.outletAvailability = {...item.outletAvailability, ...params.outletAvailability};
    }

    const itemScopeLabel =
      item.discountScope === 'ALL'
        ? 'All Outlets'
        : item.discountScope
            .map((id) => this.outlets.find((o) => o.id === id)?.name ?? id)
            .join(', ');

    const itemAuditOutletId =
      item.discountScope !== 'ALL' && item.discountScope.length === 1
        ? item.discountScope[0]
        : 'ALL';

    this.logAudit({
      outletId: itemAuditOutletId,
      category: 'MENU',
      action: `Updated dish "${item.name}"`,
      detail:
        item.discountPercent > 0
          ? `Price ₹${item.basePrice} · ${item.discountPercent}% off (${itemScopeLabel}). Earlier KOTs unaffected.`
          : `Price ₹${item.basePrice} · Tax ${item.gstRate}%`,
      actorName: params.actorName ?? 'Brand Admin',
    });
    return item;
  }

  createMenuItem(params: {
    name: string;
    categoryId: string;
    description: string;
    basePrice: number;
    gstRate: number;
    imageUrl?: string;
    isVeg: boolean;
    discountPercent?: number;
    discountScope?: DiscountScope;
  }): MenuItem {
    if (!params.name.trim()) throw new Error('Dish name is required.');
    const outletAvailability: Record<string, boolean> = {};
    for (const o of this.outlets) {
      outletAvailability[o.id] = true;
    }
    const item: MenuItem = {
      id: `item-${Date.now()}`,
      categoryId: params.categoryId,
      name: params.name.trim(),
      description: params.description.trim() || 'Freshly prepared signature dish.',
      basePrice: Math.max(0, roundHalfUp2(params.basePrice)),
      gstRate: Math.max(0, Math.min(28, roundHalfUp2(params.gstRate))),
      imageUrl: params.imageUrl?.trim() || undefined,
      isActive: true,
      isVeg: params.isVeg,
      discountPercent: Math.max(0, Math.min(90, roundHalfUp2(params.discountPercent ?? 0))),
      discountScope: params.discountScope ?? 'ALL',
      outletAvailability,
    };
    this.menuItems.push(item);
    this.logAudit({
      outletId: 'ALL',
      category: 'MENU',
      action: `Added dish "${item.name}"`,
      detail: `Base price ₹${item.basePrice} · Enabled across ${this.outlets.length} outlets.`,
      actorName: 'Brand Admin',
    });
    return item;
  }

  // --- BRAND ADMIN: INVENTORY, STOCK ADJUSTMENTS & RECIPES ---
  createIngredient(params: {
    name: string;
    baseUnit: BaseUnit;
    lowStockThreshold: number;
    openingBalanceForOutlet?: {outletId: string; quantity: number};
    actorName: string;
  }): Ingredient {
    const clean = params.name.trim();
    if (!clean) throw new Error('Ingredient name is required.');
    if (this.ingredients.some((i) => i.name.toLowerCase() === clean.toLowerCase())) {
      throw new Error(`Ingredient "${clean}" already exists.`);
    }

    const threshold = Math.max(1, roundHalfUp2(params.lowStockThreshold));
    const outletBalances: Record<string, number> = {};
    for (const o of this.outlets) {
      outletBalances[o.id] =
        params.openingBalanceForOutlet?.outletId === o.id
          ? Math.max(0, roundHalfUp2(params.openingBalanceForOutlet.quantity))
          : 0;
    }

    const ing: Ingredient = {
      id: `ing-${Date.now().toString(36)}`,
      name: clean,
      baseUnit: params.baseUnit,
      lowStockThreshold: threshold,
      outletBalances,
    };
    this.ingredients.push(ing);

    if (params.openingBalanceForOutlet && params.openingBalanceForOutlet.quantity > 0) {
      this.movements.unshift({
        id: `mov-${++this.seq.mov}`,
        outletId: params.openingBalanceForOutlet.outletId,
        ingredientId: ing.id,
        ingredientName: ing.name,
        baseUnit: ing.baseUnit,
        movementType: 'OPENING',
        delta: params.openingBalanceForOutlet.quantity,
        balanceAfter: params.openingBalanceForOutlet.quantity,
        reason: 'Initial opening stock',
        createdAt: new Date().toISOString(),
        actorName: params.actorName,
      });
    }

    this.logAudit({
      outletId: params.openingBalanceForOutlet?.outletId ?? 'ALL',
      category: 'INVENTORY',
      action: `Added ingredient "${clean}"`,
      detail: `Unit ${params.baseUnit} · Low-stock threshold ${threshold} ${params.baseUnit}.`,
      actorName: params.actorName,
    });

    return ing;
  }

  updateIngredientThreshold(
    ingredientId: string,
    lowStockThreshold: number,
    actorName = 'Brand Admin',
  ): Ingredient {
    const ing = this.ingredients.find((i) => i.id === ingredientId);
    if (!ing) throw new Error('Ingredient not found.');
    const next = Math.max(1, roundHalfUp2(lowStockThreshold));
    ing.lowStockThreshold = next;
    this.logAudit({
      outletId: 'ALL',
      category: 'INVENTORY',
      action: `Updated threshold for ${ing.name}`,
      detail: `Low-stock alert set to ${next} ${ing.baseUnit}.`,
      actorName,
    });
    return ing;
  }

  adjustIngredientStock(params: {
    outletId: string;
    ingredientId: string;
    delta: number;
    movementType: 'ADDITION' | 'MANUAL_ADJUSTMENT';
    reason: string;
    actorName: string;
  }): Ingredient {
    const ing = this.ingredients.find((i) => i.id === params.ingredientId);
    if (!ing) throw new Error('Ingredient not found.');
    if (params.delta === 0) throw new Error('Adjustment quantity cannot be zero.');
    if (!params.reason.trim()) throw new Error('Please enter a reason for this stock update.');

    const current = ing.outletBalances[params.outletId] ?? 0;
    const nextBal = roundHalfUp2(current + params.delta);
    if (nextBal < 0) {
      throw new Error(
        `Adjustment rejected: ${ing.name} cannot go below 0 ${ing.baseUnit} (current balance ${current} ${ing.baseUnit}).`,
      );
    }

    ing.outletBalances[params.outletId] = nextBal;
    this.movements.unshift({
      id: `mov-${++this.seq.mov}`,
      outletId: params.outletId,
      ingredientId: ing.id,
      ingredientName: ing.name,
      baseUnit: ing.baseUnit,
      movementType: params.movementType,
      delta: params.delta,
      balanceAfter: nextBal,
      reason: params.reason.trim(),
      createdAt: new Date().toISOString(),
      actorName: params.actorName,
    });
    this.logAudit({
      outletId: params.outletId,
      category: 'INVENTORY',
      action: `${params.movementType === 'ADDITION' ? 'Restocked' : 'Adjusted'} ${ing.name}`,
      detail: `${params.delta > 0 ? '+' : ''}${params.delta} ${ing.baseUnit} (balance ${nextBal} ${ing.baseUnit}) · ${params.reason.trim()}`,
      actorName: params.actorName,
    });
    return ing;
  }

  updateDishRecipe(itemId: string, components: RecipeComponent[]): RecipeComponent[] {
    const cleaned = components.filter((c) => c.quantityPerUnit > 0);
    this.recipes[itemId] = cleaned;
    return cleaned;
  }

  // --- BRAND ADMIN: STAFF & SEATING CAPACITY ---
  createStaffMember(params: {
    name: string;
    email: string;
    password?: string;
    role: UserRole;
    outletId: string;
    pinCode: string;
  }): StaffUser {
    const name = params.name.trim();
    const email = params.email.trim().toLowerCase();
    if (!name || !email) throw new Error('Staff name and email are required.');
    if (this.staff.some((s) => s.email.toLowerCase() === email)) {
      throw new Error('A staff account with this email already exists.');
    }

    const parts = name.split(/\s+/);
    const initials = (
      (parts[0]?.[0] ?? 'U') + (parts[1]?.[0] ?? parts[0]?.[1] ?? 'S')
    ).toUpperCase();
    const outlet = this.outlets.find((o) => o.id === params.outletId);

    const assignedOutletIds =
      params.role === 'BRAND_ADMIN'
        ? this.outlets.map((o) => o.id)
        : [params.outletId];
    const roleLabel =
      params.role === 'BRAND_ADMIN'
        ? 'Brand Admin'
        : params.role === 'KITCHEN_STAFF'
          ? `Kitchen Staff · ${outlet?.name ?? 'Outlet'}`
          : `Outlet Staff · ${outlet?.name ?? 'Outlet'}`;

    const pinCode =
      params.role === 'BRAND_ADMIN'
        ? ''
        : /^\d{4}$/.test(params.pinCode)
          ? params.pinCode
          : '1234';

    const created: StaffUser = {
      id: `user-${Date.now()}`,
      name,
      email,
      password: params.password?.trim() || 'demo1234',
      initials,
      role: params.role,
      roleLabel,
      pinCode,
      pinChangedByStaff: false,
      assignedOutletIds,
      isActive: true,
    };
    this.staff.push(created);
    this.logAudit({
      outletId: params.role === 'BRAND_ADMIN' ? 'ALL' : params.outletId,
      category: 'STAFF',
      action: `Created staff account for ${name}`,
      detail: `${roleLabel} (${email})`,
      actorName: 'Brand Admin',
    });
    return created;
  }

  updateStaffLockPin(params: {
    userId: string;
    currentPin: string;
    newPin: string;
  }): StaffUser {
    const user = this.staff.find((s) => s.id === params.userId);
    if (!user) throw new Error('Staff account not found.');
    if (user.role === 'BRAND_ADMIN') {
      throw new Error('Admin accounts do not use a lock screen.');
    }
    if (params.currentPin.trim() !== user.pinCode) {
      throw new Error('Current lock PIN is incorrect.');
    }
    const nextPin = params.newPin.trim();
    if (!/^\d{4}$/.test(nextPin)) {
      throw new Error('New lock PIN must be exactly 4 digits.');
    }
    if (nextPin === user.pinCode) {
      throw new Error('New lock PIN must be different from your current PIN.');
    }

    user.pinCode = nextPin;
    user.pinChangedByStaff = true;
    this.logAudit({
      outletId: user.assignedOutletIds[0] ?? 'ALL',
      category: 'STAFF',
      action: `${user.name} updated lock PIN`,
      detail: `${user.roleLabel} changed their terminal lock PIN.`,
      actorName: user.name,
    });
    return user;
  }

  toggleStaffActive(userId: string): StaffUser {
    const user = this.staff.find((s) => s.id === userId);
    if (!user) throw new Error('Staff member not found.');
    if (user.id === 'user-admin-1') {
      throw new Error('Primary Brand Admin account cannot be deactivated.');
    }
    user.isActive = !user.isActive;
    return user;
  }

  deleteStaffMember(userId: string, currentUserId: string, actorName?: string): StaffUser {
    const idx = this.staff.findIndex((s) => s.id === userId);
    if (idx === -1) throw new Error('Staff member not found.');
    const user = this.staff[idx];
    if (user.id === currentUserId) {
      throw new Error('You cannot delete the account currently signed in.');
    }
    if (user.id === 'user-admin-1') {
      throw new Error('Primary Brand Admin account cannot be deleted.');
    }
    if (
      user.role === 'BRAND_ADMIN' &&
      this.staff.filter((s) => s.role === 'BRAND_ADMIN' && s.isActive).length <= 1
    ) {
      throw new Error('At least one active Brand Admin must remain.');
    }

    const [removed] = this.staff.splice(idx, 1);
    this.logAudit({
      outletId: removed.role === 'BRAND_ADMIN' ? 'ALL' : (removed.assignedOutletIds[0] ?? 'ALL'),
      category: 'STAFF',
      action: `Deleted staff account ${removed.name}`,
      detail: `${removed.roleLabel} (${removed.email})`,
      actorName: actorName ?? 'Brand Admin',
    });

    return removed;
  }

  updateTableCapacity(params: {
    outletId: string;
    tableId: string;
    tableNumber?: string;
    capacity: number;
    shape?: TableShape;
  }): TableBlueprint {
    const bp = this.tableBlueprints.find(
      (t) => t.id === params.tableId && t.outletId === params.outletId,
    );
    if (!bp) throw new Error('Table not found.');

    if (typeof params.tableNumber === 'string') {
      const nextNum = params.tableNumber.trim().toUpperCase();
      if (!nextNum) throw new Error('Table number cannot be empty.');
      if (
        nextNum !== bp.tableNumber.toUpperCase() &&
        this.tableBlueprints.some(
          (t) =>
            t.outletId === params.outletId &&
            t.id !== bp.id &&
            t.tableNumber.toUpperCase() === nextNum,
        )
      ) {
        throw new Error(`Table ${nextNum} already exists in this outlet.`);
      }
      if (nextNum !== bp.tableNumber) {
        bp.tableNumber = nextNum;
        for (const ord of this.orders) {
          if (ord.outletId === params.outletId && ord.tableId === bp.id) {
            ord.tableNumber = nextNum;
          }
        }
        for (const kot of this.kots) {
          const matchedOrder = this.orders.find((o) => o.id === kot.orderId);
          if (matchedOrder && matchedOrder.tableId === bp.id) {
            kot.tableNumber = nextNum;
          }
        }
      }
    }

    bp.capacity = Math.max(2, Math.min(10, Math.round(params.capacity)));
    if (params.shape) {
      bp.shape = params.shape;
      if (params.shape === 'rectangle') {
        bp.width = Math.max(bp.width, 168);
        bp.height = 94;
      } else if (params.shape === 'booth') {
        bp.width = 148;
        bp.height = 94;
      } else if (params.shape === 'bar-top') {
        bp.width = 108;
        bp.height = 74;
      } else if (params.shape === 'round') {
        bp.width = 100;
        bp.height = 100;
      } else if (params.shape === 'square') {
        bp.width = 108;
        bp.height = 98;
      }
    }
    return bp;
  }

  moveTablePosition(params: {
    outletId: string;
    tableId: string;
    x: number;
    y: number;
  }): TableBlueprint {
    const bp = this.tableBlueprints.find(
      (t) => t.id === params.tableId && t.outletId === params.outletId,
    );
    if (!bp) throw new Error('Table not found.');

    const nextX = Math.round(params.x);
    const nextY = Math.round(params.y);
    const minX = Math.ceil(bp.width / 2 + 28);
    const maxX = Math.floor(1400 - bp.width / 2 - 28);
    const minY = Math.ceil(bp.height / 2 + 28);
    const maxY = Math.floor(900 - bp.height / 2 - 28);

    if (nextX < minX || nextX > maxX || nextY < minY || nextY > maxY) {
      throw new Error('Table position must remain inside the floor boundary.');
    }

    const CHAIR_BUFFER = 20;
    const overlapping = this.tableBlueprints.find(
      (other) =>
        other.outletId === bp.outletId &&
        other.floorId === bp.floorId &&
        other.id !== bp.id &&
        Math.abs(nextX - other.x) < (bp.width + other.width) / 2 + CHAIR_BUFFER &&
        Math.abs(nextY - other.y) < (bp.height + other.height) / 2 + CHAIR_BUFFER,
    );
    if (overlapping) {
      throw new Error(`Cannot place Table ${bp.tableNumber} overlapping Table ${overlapping.tableNumber}.`);
    }

    bp.x = nextX;
    bp.y = nextY;
    return bp;
  }

  addTableToFloor(params: {
    outletId: string;
    floorId: string;
    tableNumber: string;
    capacity: number;
    shape: TableShape;
  }): TableBlueprint {
    const num = params.tableNumber.trim().toUpperCase();
    if (!num) throw new Error('Table number is required.');
    if (
      this.tableBlueprints.some(
        (t) => t.outletId === params.outletId && t.tableNumber.toUpperCase() === num,
      )
    ) {
      throw new Error(`Table ${num} already exists in this outlet.`);
    }

    const existingOnFloor = this.tableBlueprints.filter(
      (t) => t.outletId === params.outletId && t.floorId === params.floorId,
    );

    const width =
      params.shape === 'rectangle'
        ? 168
        : params.shape === 'booth'
          ? 124
          : params.shape === 'bar-top'
            ? 108
            : params.shape === 'round'
              ? 100
              : 108;
    const height = params.shape === 'bar-top' ? 74 : params.shape === 'round' ? 100 : 96;

    // Pick first open non-overlapping slot on the architectural canvas
    const colXs = [142, 368, 594, 818];
    let placedX = colXs[0];
    let placedY = 132;
    let found = false;
    for (let row = 0; row < 12 && !found; row++) {
      const cy = 132 + row * 148;
      for (const cx of colXs) {
        const collides = existingOnFloor.some(
          (t) => Math.abs(t.x - cx) < 155 && Math.abs(t.y - cy) < 125,
        );
        if (!collides) {
          placedX = cx;
          placedY = cy;
          found = true;
          break;
        }
      }
    }

    const bp: TableBlueprint = {
      id: `${params.outletId}-${num.toLowerCase()}-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      outletId: params.outletId,
      floorId: params.floorId,
      tableNumber: num,
      capacity: Math.max(2, Math.min(10, params.capacity)),
      shape: params.shape,
      x: placedX,
      y: placedY,
      width,
      height,
    };
    this.tableBlueprints.push(bp);
    return bp;
  }

  adjustFloorTableCount(params: {
    outletId: string;
    floorId: string;
    targetCount: number;
  }): number {
    const clampedTarget = Math.max(1, Math.min(24, Math.round(params.targetCount)));
    const floorTables = this.tableBlueprints.filter(
      (t) => t.outletId === params.outletId && t.floorId === params.floorId,
    );
    const currentCount = floorTables.length;
    if (clampedTarget === currentCount) return currentCount;

    if (clampedTarget > currentCount) {
      const toAdd = clampedTarget - currentCount;
      const floor = this.floors.find((f) => f.id === params.floorId);
      const samplePrefix =
        floorTables[0]?.tableNumber.replace(/[0-9]+$/, '') ||
        floor?.code?.replace(/[^A-Z]/g, '').slice(0, 1) ||
        'T';
      const defaultShape: TableShape = 'square';

      let nextIndex = 1;
      for (let i = 0; i < toAdd; i++) {
        let candidate = '';
        while (!candidate) {
          const formatted = `${samplePrefix}${String(nextIndex).padStart(2, '0')}`;
          nextIndex += 1;
          const exists = this.tableBlueprints.some(
            (t) => t.outletId === params.outletId && t.tableNumber.toUpperCase() === formatted.toUpperCase(),
          );
          if (!exists) candidate = formatted;
        }
        this.addTableToFloor({
          outletId: params.outletId,
          floorId: params.floorId,
          tableNumber: candidate,
          capacity: 4,
          shape: defaultShape,
        });
      }
      return clampedTarget;
    }

    // Reducing table count: remove from the end of this floor, skipping tables with active orders
    const toRemove = currentCount - clampedTarget;
    const removable = [...floorTables].reverse().filter(
      (t) =>
        !this.orders.some(
          (o) =>
            o.outletId === params.outletId &&
            o.tableId === t.id &&
            o.state !== 'CLOSED' &&
            o.state !== 'CANCELLED',
        ),
    );
    if (removable.length < toRemove) {
      throw new Error(
        `Only ${removable.length} table${removable.length === 1 ? '' : 's'} can be removed right now because other tables are currently in use.`,
      );
    }
    const removeIds = new Set(removable.slice(0, toRemove).map((t) => t.id));
    this.tableBlueprints = this.tableBlueprints.filter((t) => !removeIds.has(t.id));
    return clampedTarget;
  }

  removeTableFromFloor(outletId: string, tableId: string): void {
    const active = this.orders.find(
      (o) =>
        o.outletId === outletId &&
        o.tableId === tableId &&
        o.state !== 'CLOSED' &&
        o.state !== 'CANCELLED',
    );
    if (active) {
      throw new Error(
        'This table cannot be removed right now because it is currently in service.',
      );
    }
    this.tableBlueprints = this.tableBlueprints.filter(
      (t) => !(t.outletId === outletId && t.id === tableId),
    );
  }

  // --- DASHBOARD METRICS (Reconciled strictly to payment records + date range filter!) ---
  getDashboardMetrics(
    outletFilter: 'ALL' | string,
    dateRange: 'TODAY' | 'YESTERDAY' | 'LAST_7_DAYS' | 'ALL' = 'TODAY',
  ): DashboardMetrics {
    const targetOutlets =
      outletFilter === 'ALL'
        ? this.outlets
        : this.outlets.filter((o) => o.id === outletFilter);
    const outletIds = new Set(targetOutlets.map((o) => o.id));

    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const startOfYesterday = startOfToday - 24 * 60 * 60 * 1000;
    const startOf7Days = startOfToday - 6 * 24 * 60 * 60 * 1000;

    const matchesDate = (iso: string): boolean => {
      if (dateRange === 'ALL') return true;
      const ts = new Date(iso).getTime();
      if (dateRange === 'TODAY') return ts >= startOfToday;
      if (dateRange === 'YESTERDAY') return ts >= startOfYesterday && ts < startOfToday;
      if (dateRange === 'LAST_7_DAYS') return ts >= startOf7Days;
      return true;
    };

    const allPayments = this.orders
      .filter((o) => outletIds.has(o.outletId))
      .flatMap((o) => o.payments)
      .filter((p) => matchesDate(p.createdAt));

    const paymentBreakdown: Record<PaymentMethod, number> = {CASH: 0, UPI: 0, CARD: 0};
    for (const p of allPayments) {
      paymentBreakdown[p.method] = roundHalfUp2(paymentBreakdown[p.method] + p.amount);
    }

    const collectedRevenue = roundHalfUp2(
      paymentBreakdown.CASH + paymentBreakdown.UPI + paymentBreakdown.CARD,
    );

    const closedOrders = this.orders.filter(
      (o) =>
        outletIds.has(o.outletId) &&
        o.state === 'CLOSED' &&
        matchesDate(o.closedAt ?? o.openedAt),
    );
    const openOrders = this.orders.filter(
      (o) => outletIds.has(o.outletId) && o.state !== 'CLOSED' && o.state !== 'CANCELLED',
    );
    const pendingKots = this.kots.filter(
      (k) => outletIds.has(k.outletId) && (k.status === 'NEW' || k.status === 'PREPARING'),
    );

    let lowStockCount = 0;
    for (const o of targetOutlets) {
      for (const ing of this.ingredients) {
        if ((ing.outletBalances[o.id] ?? 0) <= ing.lowStockThreshold) {
          lowStockCount += 1;
        }
      }
    }

    const outletBreakdown = this.outlets.map((o) => {
      const oOrders = this.orders.filter((ord) => ord.outletId === o.id);
      const oCollected = roundHalfUp2(
        oOrders
          .flatMap((ord) => ord.payments)
          .filter((p) => matchesDate(p.createdAt))
          .reduce((s, p) => s + p.amount, 0),
      );
      const oClosed = oOrders.filter(
        (ord) => ord.state === 'CLOSED' && matchesDate(ord.closedAt ?? ord.openedAt),
      ).length;
      const oOpen = oOrders.filter(
        (ord) => ord.state !== 'CLOSED' && ord.state !== 'CANCELLED',
      ).length;
      const oLow = this.ingredients.filter(
        (ing) => (ing.outletBalances[o.id] ?? 0) <= ing.lowStockThreshold,
      ).length;

      return {
        outletId: o.id,
        outletName: o.name,
        code: o.code,
        collectedRevenue: oCollected,
        closedOrders: oClosed,
        openOrders: oOpen,
        lowStockCount: oLow,
      };
    });

    return {
      collectedRevenue,
      closedOrderCount: closedOrders.length,
      averageOrderValue:
        closedOrders.length > 0 ? roundHalfUp2(collectedRevenue / closedOrders.length) : 0,
      paymentBreakdown,
      openOrdersCount: openOrders.length,
      pendingKotsCount: pendingKots.length,
      lowStockCount,
      outletBreakdown,
    };
  }
}

export const operationsStore = new DineOSOperationsStore();
