import { normalizeDigits } from './myanmarDigits';
import { Customer } from './types';

// Exact bounds shared with firebase-blueprint.json and firestore.rules
export const FIELD_LIMITS = {
  shopNameMax: 120,
  phoneMax: 40,
  addressMax: 200,
  notesMax: 500,
  customerNameMax: 120,
  categoryNameMax: 80,
  productNameMax: 140,
  skuMax: 48,
  barcodeMax: 64,
  unitMax: 24,
  referenceMax: 100,
  reasonMax: 300,
  emailMax: 160,
  receiptFooterMax: 200,
} as const;

export const ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;

export function buildSearchText(parts: ReadonlyArray<string | undefined | null>): string {
  const tokens: string[] = [];
  for (const p of parts) {
    if (!p || !p.trim()) continue;
    const norm = normalizeDigits(p).toLowerCase().trim();
    tokens.push(norm);
    const digitsOnly = norm.replace(/[\s-]/g, '');
    if (digitsOnly !== norm && digitsOnly.length >= 4) {
      tokens.push(digitsOnly);
    }
  }
  return tokens.join(' ').slice(0, FIELD_LIMITS.notesMax);
}

export function normalizePhoneText(raw: string): string {
  return normalizeDigits(raw).replace(/[\s-]/g, '').trim();
}

/**
 * Warns about possible duplicate customers by exact/similar name or matching phone.
 * Never merges automatically; identical names are allowed.
 */
export function findPotentialDuplicateCustomers(
  existingCustomers: ReadonlyArray<Customer>,
  candidateName: string,
  candidatePhone: string,
  excludeId?: string
): Customer[] {
  const normName = candidateName.trim().toLowerCase();
  const normPhone = normalizePhoneText(candidatePhone);
  if (!normName && !normPhone) return [];

  return existingCustomers.filter((c) => {
    if (excludeId && c.id === excludeId) return false;
    const sameName = normName.length > 0 && c.name.trim().toLowerCase() === normName;
    const samePhone = normPhone.length >= 5 && normalizePhoneText(c.phone) === normPhone;
    return sameName || samePhone;
  });
}

export function isValidEmail(email: string): boolean {
  const trimmed = email.trim().toLowerCase();
  return trimmed.length <= FIELD_LIMITS.emailMax && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed);
}

export function makeIdempotencyKey(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
  return `${prefix}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 120);
}

export function formatSeqCode(prefix: string, seq: number, padLen = 3): string {
  return `${prefix}${String(seq).padStart(padLen, '0')}`;
}

export function formatVoucherNumber(prefix: 'INV' | 'PAY' | 'OPN' | 'REV', businessDate: string, seq: number): string {
  const ym = businessDate.slice(0, 7).replace('-', '');
  return `${prefix}-${ym}-${String(seq).padStart(4, '0')}`;
}
