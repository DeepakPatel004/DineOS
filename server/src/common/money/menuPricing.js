import { roundHalfUp2, toDecimal, toMoneyNumber, toMoneyString } from './money.js';

export function scopeAppliesToOutlet(scope, outletId) {
  if (!outletId) return false;
  if (scope === 'ALL' || scope === undefined || scope === null) return true;
  if (Array.isArray(scope)) return scope.includes(outletId);
  return false;
}

export function resolveEffectiveMenuPricing({
  basePrice,
  itemDiscountPercent = 0,
  itemDiscountScope = 'ALL',
  categoryDiscountPercent = 0,
  categoryDiscountScope = 'ALL',
  outletId = null,
}) {
  const baseDec = roundHalfUp2(basePrice);
  const itemPct = Number(itemDiscountPercent || 0);
  const catPct = Number(categoryDiscountPercent || 0);

  let appliedPct = 0;
  let discountSource = 'NONE';
  let activeScope = 'ALL';

  if (itemPct > 0 && scopeAppliesToOutlet(itemDiscountScope, outletId)) {
    appliedPct = itemPct;
    discountSource = 'ITEM';
    activeScope = itemDiscountScope;
  } else if (catPct > 0 && scopeAppliesToOutlet(categoryDiscountScope, outletId)) {
    appliedPct = catPct;
    discountSource = 'CATEGORY';
    activeScope = categoryDiscountScope;
  }

  const effectiveDec =
    appliedPct > 0
      ? roundHalfUp2(baseDec.times(toDecimal(100).minus(appliedPct)).div(100))
      : baseDec;

  return {
    basePrice: toMoneyNumber(baseDec),
    effectivePrice: toMoneyNumber(effectiveDec),
    effectivePriceString: toMoneyString(effectiveDec),
    discountPercent: appliedPct,
    discountSource,
    discountScope: activeScope,
  };
}
