import { milliToPlainString } from './myanmarDigits';

/**
 * Fixed-point line total calculation with HALF-UP rounding once per line to the nearest whole kyat.
 * unitPriceKyat: integer >= 0
 * qtyMilli: integer thousandths >= 0 (e.g., 1.500 units = 1500)
 */
export function calcLineTotalKyat(unitPriceKyat: number, qtyMilli: number): number {
  if (!Number.isSafeInteger(unitPriceKyat) || unitPriceKyat < 0) {
    throw new Error('ဈေးနှုန်း မမှန်ပါ');
  }
  if (!Number.isSafeInteger(qtyMilli) || qtyMilli <= 0) {
    throw new Error('အရေအတွက် မမှန်ပါ');
  }
  const product = BigInt(unitPriceKyat) * BigInt(qtyMilli);
  const rounded = (product + 500n) / 1000n;
  const asNumber = Number(rounded);
  if (!Number.isSafeInteger(asNumber)) {
    throw new Error('ငွေပမာဏ ကြီးလွန်းပါသည်');
  }
  return asNumber;
}

/** Sums already-rounded integer line totals. */
export function calcInvoiceTotalKyat(lines: ReadonlyArray<{ lineTotalKyat: number }>): number {
  let total = 0;
  for (const line of lines) {
    total += line.lineTotalKyat;
  }
  if (!Number.isSafeInteger(total)) {
    throw new Error('ဘောက်ချာ စုစုပေါင်း ငွေပမာဏ မမှန်ပါ');
  }
  return total;
}

/** Formats an integer kyat amount like "125,000 ကျပ်" (with optional explicit + sign). */
export function formatKyat(amount: number, opts?: { showPlus?: boolean; omitUnit?: boolean }): string {
  const rounded = Math.round(amount);
  const sign = rounded < 0 ? '-' : opts?.showPlus && rounded > 0 ? '+' : '';
  const absFormatted = Math.abs(rounded).toLocaleString('en-US');
  return opts?.omitUnit ? `${sign}${absFormatted}` : `${sign}${absFormatted} ကျပ်`;
}

/** Formats quantity in thousandths with unit, e.g. "2 အိတ်" or "1.25 ပိဿာ". */
export function formatQty(qtyMilli: number, unit: string): string {
  return `${milliToPlainString(qtyMilli)} ${unit}`;
}
