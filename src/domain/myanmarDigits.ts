const MYANMAR_DIGITS = ['၀', '၁', '၂', '၃', '၄', '၅', '၆', '၇', '၈', '၉'];

/** Converts Myanmar Unicode digits (၀-၉) to ASCII Latin digits (0-9). */
export function normalizeDigits(input: string): string {
  if (!input) return '';
  let out = '';
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    const code = ch.charCodeAt(0);
    if (code >= 0x1040 && code <= 0x1049) {
      out += String(code - 0x1040);
    } else {
      out += ch;
    }
  }
  return out;
}

/** Converts Latin digits to Myanmar digits (used for Burmese month labels if needed). */
export function toMyanmarDigits(input: string | number): string {
  return String(input).replace(/[0-9]/g, (d) => MYANMAR_DIGITS[Number(d)]);
}

/**
 * Parses a whole-number integer input (accepting Myanmar or Latin digits, commas, and spaces).
 * Returns null if invalid or empty.
 */
export function parseKyatInput(raw: string): number | null {
  const cleaned = normalizeDigits(raw).replace(/[,\s]/g, '').trim();
  if (!cleaned) return null;
  if (!/^-?\d+$/.test(cleaned)) return null;
  const val = Number(cleaned);
  if (!Number.isSafeInteger(val)) return null;
  return val;
}

/**
 * Parses a non-negative integer input for money/prices. Rejects decimals and negatives.
 */
export function parseNonNegativeInt(raw: string): number | null {
  const val = parseKyatInput(raw);
  if (val === null || val < 0) return null;
  return val;
}

/**
 * Parses a quantity string into fixed-point thousandths (milli-units).
 * Accepts Myanmar or Latin digits. Rejects >3 decimal places.
 * If allowFractional is false, rejects any decimal part.
 */
export function parseQtyToMilli(raw: string, allowFractional: boolean): number | null {
  const cleaned = normalizeDigits(raw).replace(/[,\s]/g, '').trim();
  if (!cleaned) return null;
  const match = cleaned.match(/^(-)?(\d+)(?:\.(\d+))?$/);
  if (!match) return null;

  const isNegative = Boolean(match[1]);
  const intPart = match[2];
  const fracPart = match[3] ?? '';

  if (!allowFractional && fracPart.length > 0 && !/^0+$/.test(fracPart)) {
    return null;
  }
  if (fracPart.length > 3) {
    return null;
  }

  const paddedFrac = fracPart.padEnd(3, '0');
  const absMilli = Number(intPart) * 1000 + Number(paddedFrac);
  if (!Number.isSafeInteger(absMilli)) return null;
  return isNegative ? -absMilli : absMilli;
}

/**
 * Formats integer thousandths back into a clean editable string (e.g., 1500 -> "1.5", 2000 -> "2").
 */
export function milliToPlainString(milli: number): string {
  const negative = milli < 0;
  const abs = Math.abs(Math.round(milli));
  const intPart = Math.floor(abs / 1000);
  const fracPart = abs % 1000;
  if (fracPart === 0) {
    return `${negative ? '-' : ''}${intPart}`;
  }
  const trimmedFrac = String(fracPart).padStart(3, '0').replace(/0+$/, '');
  return `${negative ? '-' : ''}${intPart}.${trimmedFrac}`;
}
