import {
  MoneyDecimal,
  roundHalfUp2,
  toDecimal,
  toMoneyNumber,
  toMoneyString,
} from '../../common/money/money.js';

export function normalizeDiscountType(discountType) {
  if (!discountType || discountType === 'NONE') {
    return null;
  }
  if (discountType === 'PERCENT') {
    return 'PERCENTAGE';
  }
  return discountType;
}

/**
 * Exact Part C.4a billing arithmetic:
 * - Tax-exclusive base prices
 * - Fixed or percentage discount capped at subtotal
 * - Proportional discount allocation at paise precision using largest-remainder rule (ties -> earliest line)
 * - Per-line tax calculated on net discounted base using snapshotted GST rate, ROUND_HALF_UP to 2 decimals
 */
export function calculateBillAmounts({
  lines,
  discountType = null,
  discountValue = null,
  existingPaidAmount = 0,
}) {
  const normalizedType = normalizeDiscountType(discountType);
  const numericDiscountVal =
    normalizedType && discountValue !== null && discountValue !== undefined
      ? roundHalfUp2(discountValue)
      : null;

  const activeEntries = [];
  let subtotalDec = toDecimal(0);

  for (const line of lines) {
    const qty = Number(line.quantity) || 0;
    const cancelledQty = Number(line.cancelled_quantity ?? line.cancelledQuantity ?? 0) || 0;
    const chargeableQty = qty - cancelledQty;
    if (chargeableQty <= 0) {
      continue;
    }

    const unitPriceDec = roundHalfUp2(line.unit_price_snapshot ?? line.unitPriceSnapshot ?? 0);
    const taxRateDec = roundHalfUp2(line.tax_rate_snapshot ?? line.taxRateSnapshot ?? 0);
    const lineBaseDec = roundHalfUp2(unitPriceDec.times(chargeableQty));
    subtotalDec = subtotalDec.plus(lineBaseDec);

    activeEntries.push({
      orderLineId: line.id,
      itemNameSnapshot: line.item_name_snapshot ?? line.itemNameSnapshot,
      chargeableQuantity: chargeableQty,
      unitPriceDec,
      taxRateDec,
      lineBaseDec,
    });
  }

  subtotalDec = roundHalfUp2(subtotalDec);

  let discountTotalDec = toDecimal(0);
  if (normalizedType === 'FIXED' && numericDiscountVal && numericDiscountVal.gt(0)) {
    discountTotalDec = MoneyDecimal.min(subtotalDec, roundHalfUp2(numericDiscountVal));
  } else if (
    normalizedType === 'PERCENTAGE' &&
    numericDiscountVal &&
    numericDiscountVal.gt(0)
  ) {
    const clampedPct = MoneyDecimal.min(toDecimal(100), numericDiscountVal);
    discountTotalDec = MoneyDecimal.min(
      subtotalDec,
      roundHalfUp2(subtotalDec.times(clampedPct).div(100))
    );
  }
  discountTotalDec = roundHalfUp2(discountTotalDec);

  const totalDiscountPaise = discountTotalDec.times(100).round().toNumber();
  const rawShares = activeEntries.map((entry, idx) => {
    if (subtotalDec.lte(0) || totalDiscountPaise <= 0) {
      return { idx, floorPaise: 0, remainder: toDecimal(0) };
    }
    const exactPaise = entry.lineBaseDec.div(subtotalDec).times(totalDiscountPaise);
    const floorPaise = exactPaise.floor().toNumber();
    return {
      idx,
      floorPaise,
      remainder: exactPaise.minus(floorPaise),
    };
  });

  let remainingPaise =
    totalDiscountPaise - rawShares.reduce((sum, item) => sum + item.floorPaise, 0);

  const sortedByRemainder = [...rawShares].sort((a, b) => {
    const cmp = b.remainder.comparedTo(a.remainder);
    if (cmp !== 0) return cmp;
    return a.idx - b.idx;
  });

  const allocatedPaise = new Map(rawShares.map((s) => [s.idx, s.floorPaise]));
  for (let i = 0; i < sortedByRemainder.length && remainingPaise > 0; i += 1) {
    const target = sortedByRemainder[i];
    allocatedPaise.set(target.idx, (allocatedPaise.get(target.idx) || 0) + 1);
    remainingPaise -= 1;
  }

  let taxableDec = toDecimal(0);
  let taxTotalDec = toDecimal(0);
  let payableDec = toDecimal(0);

  const computedLines = activeEntries.map((entry, idx) => {
    const discountShareDec = toDecimal(allocatedPaise.get(idx) || 0).div(100);
    const netBaseDec = roundHalfUp2(entry.lineBaseDec.minus(discountShareDec));
    const taxAmountDec = roundHalfUp2(netBaseDec.times(entry.taxRateDec).div(100));
    const lineTotalDec = roundHalfUp2(netBaseDec.plus(taxAmountDec));

    taxableDec = taxableDec.plus(netBaseDec);
    taxTotalDec = taxTotalDec.plus(taxAmountDec);
    payableDec = payableDec.plus(lineTotalDec);

    return {
      orderLineId: entry.orderLineId,
      itemNameSnapshot: entry.itemNameSnapshot,
      chargeableQuantity: entry.chargeableQuantity,
      unitPriceSnapshot: toMoneyString(entry.unitPriceDec),
      taxRateSnapshot: toMoneyString(entry.taxRateDec),
      lineBase: toMoneyString(entry.lineBaseDec),
      discountShare: toMoneyString(discountShareDec),
      netBase: toMoneyString(netBaseDec),
      taxAmount: toMoneyString(taxAmountDec),
      lineTotal: toMoneyString(lineTotalDec),
      unitPriceNumber: toMoneyNumber(entry.unitPriceDec),
      taxRateNumber: toMoneyNumber(entry.taxRateDec),
      lineBaseNumber: toMoneyNumber(entry.lineBaseDec),
      discountShareNumber: toMoneyNumber(discountShareDec),
      netBaseNumber: toMoneyNumber(netBaseDec),
      taxAmountNumber: toMoneyNumber(taxAmountDec),
      lineTotalNumber: toMoneyNumber(lineTotalDec),
    };
  });

  taxableDec = roundHalfUp2(taxableDec);
  taxTotalDec = roundHalfUp2(taxTotalDec);
  payableDec = roundHalfUp2(payableDec);
  const paidDec = roundHalfUp2(existingPaidAmount);
  const outstandingDec = MoneyDecimal.max(toDecimal(0), payableDec.minus(paidDec));

  return {
    discountType: normalizedType,
    discountValue: numericDiscountVal ? toMoneyString(numericDiscountVal) : null,
    discountValueNumber: numericDiscountVal ? toMoneyNumber(numericDiscountVal) : null,
    subtotal: toMoneyString(subtotalDec),
    discountAmount: toMoneyString(discountTotalDec),
    taxableAmount: toMoneyString(taxableDec),
    taxAmount: toMoneyString(taxTotalDec),
    payableAmount: toMoneyString(payableDec),
    paidAmount: toMoneyString(paidDec),
    outstandingBalance: toMoneyString(outstandingDec),
    subtotalNumber: toMoneyNumber(subtotalDec),
    discountAmountNumber: toMoneyNumber(discountTotalDec),
    taxableAmountNumber: toMoneyNumber(taxableDec),
    taxAmountNumber: toMoneyNumber(taxTotalDec),
    payableAmountNumber: toMoneyNumber(payableDec),
    paidAmountNumber: toMoneyNumber(paidDec),
    outstandingBalanceNumber: toMoneyNumber(outstandingDec),
    lines: computedLines,
  };
}
