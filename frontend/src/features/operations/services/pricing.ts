import type {
  BillCalculation,
  BillCalculationLine,
  DiscountScope,
  EffectiveItemPricing,
  ManagedOrder,
  MenuCategory,
  MenuItem,
} from '../types/operations.types';

export function roundHalfUp2(val: number): number {
  return Math.round((val + Number.EPSILON) * 100) / 100;
}

export function scopeAppliesToOutlet(scope: DiscountScope | undefined, outletId: string): boolean {
  if (!scope || scope === 'ALL') return true;
  if (Array.isArray(scope)) return scope.includes(outletId);
  return false;
}

export function resolveEffectiveItemPricing(
  item: MenuItem,
  categories: MenuCategory[],
  outletId: string,
): EffectiveItemPricing {
  const category = categories.find((c) => c.id === item.categoryId);

  if (item.discountPercent > 0 && scopeAppliesToOutlet(item.discountScope, outletId)) {
    return {
      basePrice: item.basePrice,
      effectivePrice: roundHalfUp2((item.basePrice * (100 - item.discountPercent)) / 100),
      discountPercent: item.discountPercent,
      discountSource: 'ITEM',
      discountScope: item.discountScope,
    };
  }

  if (
    category &&
    category.discountPercent > 0 &&
    scopeAppliesToOutlet(category.discountScope, outletId)
  ) {
    return {
      basePrice: item.basePrice,
      effectivePrice: roundHalfUp2((item.basePrice * (100 - category.discountPercent)) / 100),
      discountPercent: category.discountPercent,
      discountSource: 'CATEGORY',
      discountScope: category.discountScope,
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

/**
 * Exact client-side bill preview matching DineOS backend Part C.4a arithmetic
 * (server bill remains source of truth upon generation & payment).
 */
export function calculateOrderBill(order: ManagedOrder): BillCalculation {
  const chargeableLines = order.lines
    .map((line) => ({
      line,
      chargeableQty: Math.max(0, line.quantity - line.cancelledQuantity),
    }))
    .filter((entry) => entry.chargeableQty > 0);

  const lineBases = chargeableLines.map(({line, chargeableQty}) => ({
    line,
    chargeableQty,
    lineBase: roundHalfUp2(chargeableQty * line.unitPriceSnapshot),
  }));

  const subtotal = roundHalfUp2(lineBases.reduce((sum, entry) => sum + entry.lineBase, 0));

  let discountTotal = 0;
  if (order.discount.type === 'FIXED' && order.discount.value > 0) {
    discountTotal = Math.min(subtotal, roundHalfUp2(order.discount.value));
  } else if (order.discount.type === 'PERCENT' && order.discount.value > 0) {
    const pct = Math.min(100, order.discount.value);
    discountTotal = Math.min(subtotal, roundHalfUp2((subtotal * pct) / 100));
  }

  const totalDiscountPaise = Math.round(discountTotal * 100);
  const rawShares = lineBases.map((entry, idx) => {
    if (subtotal <= 0 || totalDiscountPaise <= 0) {
      return {idx, floorPaise: 0, remainder: 0};
    }
    const exactPaise = (entry.lineBase / subtotal) * totalDiscountPaise;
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
  for (let i = 0; i < sortedByRemainder.length && remainingPaise > 0; i += 1) {
    const target = sortedByRemainder[i];
    allocatedPaise.set(target.idx, (allocatedPaise.get(target.idx) ?? 0) + 1);
    remainingPaise -= 1;
  }

  const lines: BillCalculationLine[] = lineBases.map((entry, idx) => {
    const share = roundHalfUp2((allocatedPaise.get(idx) ?? 0) / 100);
    const netBase = roundHalfUp2(entry.lineBase - share);
    const taxAmount = roundHalfUp2((netBase * entry.line.taxRateSnapshot) / 100);
    const lineTotal = roundHalfUp2(netBase + taxAmount);

    return {
      orderLineId: entry.line.id,
      name: entry.line.nameSnapshot,
      chargeableQty: entry.chargeableQty,
      unitPrice: entry.line.unitPriceSnapshot,
      taxRate: entry.line.taxRateSnapshot,
      lineBase: entry.lineBase,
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
