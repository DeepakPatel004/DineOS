import Decimal from 'decimal.js';

export const MoneyDecimal = Decimal.clone({
  precision: 20,
  rounding: Decimal.ROUND_HALF_UP,
});

export function toDecimal(value) {
  return new MoneyDecimal(value ?? 0);
}

export function roundHalfUp2(value) {
  return toDecimal(value).toDecimalPlaces(2, MoneyDecimal.ROUND_HALF_UP);
}

export function toMoneyNumber(value) {
  return roundHalfUp2(value).toNumber();
}

export function toMoneyString(value) {
  return roundHalfUp2(value).toFixed(2);
}
