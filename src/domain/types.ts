export type UserRole = 'owner' | 'cashier';

export type PaymentMode = 'cash' | 'credit' | 'partial';

export type PaymentMethod = 'cash' | 'kbzpay' | 'wavepay' | 'bank';

export type LedgerEventType =
  | 'opening_balance'
  | 'sale_credit'
  | 'repayment'
  | 'reversal_sale'
  | 'reversal_repayment'
  | 'reversal_opening';

export type StockMovementType =
  | 'opening_stock'
  | 'stock_receipt'
  | 'adjustment'
  | 'sale_out'
  | 'reversal_sale';

export type ProductUnit = 'ခု' | 'ထုပ်' | 'ဘူး' | 'အိတ်' | 'ပိဿာ' | 'ကီလို' | 'လီတာ' | 'ဂျပ်' | 'ကတ်' | 'ဒါဇင်';

export const PRODUCT_UNITS: ProductUnit[] = [
  'ခု',
  'ထုပ်',
  'ဘူး',
  'အိတ်',
  'ပိဿာ',
  'ကီလို',
  'လီတာ',
  'ဂျပ်',
  'ကတ်',
  'ဒါဇင်',
];

export const WEIGHT_UNITS: ReadonlySet<string> = new Set(['ပိဿာ', 'ကီလို', 'လီတာ']);

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: 'လက်ငင်း',
  kbzpay: 'KBZPay',
  wavepay: 'Wave Money',
  bank: 'ဘဏ်လွှဲ',
};

export const PAYMENT_MODE_LABELS: Record<PaymentMode, string> = {
  cash: 'လက်ငင်း',
  credit: 'အကြွေး',
  partial: 'တစ်စိတ်တစ်ပိုင်းပေးချေ',
};

export const LEDGER_TYPE_LABELS: Record<LedgerEventType, string> = {
  opening_balance: 'ယခင်စာရင်းအဖွင့်',
  sale_credit: 'အရောင်းဘောက်ချာ',
  repayment: 'အကြွေးဆပ်ငွေ',
  reversal_sale: 'အရောင်းပယ်ဖျက်',
  reversal_repayment: 'ဆပ်ငွေပယ်ဖျက်',
  reversal_opening: 'အဖွင့်လက်ကျန်ပယ်ဖျက်',
};

export const STOCK_MOVEMENT_LABELS: Record<StockMovementType, string> = {
  opening_stock: 'အဖွင့်လက်ကျန်',
  stock_receipt: 'ပစ္စည်းအဝင်',
  adjustment: 'ပစ္စည်းညှိနှိုင်းချက်',
  sale_out: 'အရောင်းထွက်',
  reversal_sale: 'အရောင်းပယ်ဖျက် (ပြန်ဝင်)',
};

export interface StoreSettings {
  storeId: string;
  shopName: string;
  phone: string;
  address: string;
  receiptFooter: string;
  updatedAtMs: number;
  updatedBy: string;
}

export interface StaffMember {
  id: string; // email lowercased encoded or doc id
  email: string;
  displayName: string;
  role: UserRole;
  active: boolean;
  addedAtMs: number;
  addedBy: string;
}

export interface Category {
  id: string;
  nameMm: string;
  sortOrder: number;
  archived: boolean;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface Product {
  id: string;
  sku: string;
  barcode: string;
  nameMm: string;
  categoryId: string;
  unit: string;
  allowFractional: boolean;
  priceKyat: number; // integer kyat
  stockMilli: number; // integer thousandths (1 unit = 1000)
  lowStockMilli: number; // integer thousandths
  archived: boolean;
  searchText: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface Customer {
  id: string;
  code: string; // C001, C002...
  name: string;
  phone: string;
  address: string;
  notes: string;
  archived: boolean;
  currentDebtKyat: number; // cached transactional balance from ledger
  openingBalanceEntered: boolean;
  lastPaymentAtMs: number | null;
  lastPaymentAmountKyat: number | null;
  searchText: string;
  createdAtMs: number;
  createdBy: string;
  updatedAtMs: number;
}

export interface InvoiceLine {
  productId: string;
  sku: string;
  nameMm: string;
  unit: string;
  qtyMilli: number; // integer thousandths
  unitPriceKyat: number; // snapshotted integer kyat
  lineTotalKyat: number; // rounded half-up once per line
}

export interface Invoice {
  id: string;
  invoiceNumber: string; // INV-YYYYMM-0001
  idempotencyKey: string;
  businessDate: string; // YYYY-MM-DD in Asia/Yangon
  effectiveAtMs: number;
  sequenceNumber: number;
  cashierUid: string;
  cashierName: string;
  customerId: string | null;
  customerCode: string | null;
  customerName: string | null;
  paymentMode: PaymentMode;
  paymentMethod: PaymentMethod;
  lines: InvoiceLine[];
  totalKyat: number;
  paidAtCheckoutKyat: number; // 0..totalKyat
  cashTenderedKyat: number; // >= paidAtCheckoutKyat
  changeKyat: number; // cashTenderedKyat - paidAtCheckoutKyat
  debtAddedKyat: number; // totalKyat - paidAtCheckoutKyat
  note: string;
  reversed: boolean;
  reversalId: string | null;
  reversedAtMs: number | null;
  reversedBy: string | null;
  reversalReason: string | null;
}

export interface Payment {
  id: string;
  receiptNumber: string; // PAY-YYYYMM-0001
  idempotencyKey: string;
  businessDate: string; // YYYY-MM-DD in Asia/Yangon
  effectiveAtMs: number;
  sequenceNumber: number;
  customerId: string;
  customerCode: string;
  customerName: string;
  amountKyat: number;
  debtBeforeKyat: number;
  debtAfterKyat: number;
  method: PaymentMethod;
  reference: string;
  note: string;
  staffUid: string;
  staffName: string;
  reversed: boolean;
  reversalId: string | null;
  reversedAtMs: number | null;
  reversedBy: string | null;
  reversalReason: string | null;
}

export interface LedgerEvent {
  id: string;
  customerId: string;
  customerCode: string;
  type: LedgerEventType;
  voucherNumber: string;
  sourceId: string; // invoice.id, payment.id, or opening id
  reversedSourceId: string | null;
  idempotencyKey: string;
  businessDate: string; // YYYY-MM-DD in Asia/Yangon
  effectiveAtMs: number;
  sequenceNumber: number;
  // Financial figures (unsigned display values; debtDelta is the single signed ledger effect)
  saleTotalKyat: number;
  paidAtCheckoutKyat: number;
  newDebtKyat: number;
  repaymentKyat: number;
  correctionKyat: number; // signed correction amount (only on reversal events)
  debtDeltaKyat: number; // single authoritative signed effect on debt
  note: string;
  actorUid: string;
  actorName: string;
}

export interface StockMovement {
  id: string;
  productId: string;
  sku: string;
  productNameMm: string;
  unit: string;
  type: StockMovementType;
  qtyDeltaMilli: number; // signed
  stockBeforeMilli: number;
  stockAfterMilli: number;
  referenceNumber: string;
  reason: string;
  actorUid: string;
  actorName: string;
  effectiveAtMs: number;
  idempotencyKey: string;
}

export interface CounterState {
  customerSeq: number;
  invoiceSeq: number;
  paymentSeq: number;
  ledgerSeq: number;
  openingSeq: number;
  reversalSeq: number;
}

export interface StatementRow {
  event: LedgerEvent;
  runningBalanceKyat: number;
  invoiceLines: InvoiceLine[];
  isReversedOriginal: boolean;
}

export interface MonthlyCustomerStatement {
  customer: Customer;
  monthKey: string; // YYYY-MM
  isCurrentMonth: boolean;
  asOfDateKey: string; // YYYY-MM-DD
  openingDebtKyat: number;
  salesTotalKyat: number;
  paidAtCheckoutTotalKyat: number;
  newDebtTotalKyat: number;
  repaymentsTotalKyat: number;
  correctionsTotalKyat: number; // signed
  totalCashReceivedKyat: number;
  closingDebtKyat: number;
  liveDebtKyat: number;
  rows: StatementRow[];
}

export interface CustomerCreditSummaryStatement {
  customer: Customer;
  asOfMs: number;
  asOfDateKey: string;
  openingBalanceTotalKyat: number;
  salesTotalKyat: number;
  paidAtCheckoutTotalKyat: number;
  newDebtTotalKyat: number;
  totalCreditKyat: number; // openingBalanceTotalKyat + newDebtTotalKyat
  repaymentsTotalKyat: number;
  correctionsTotalKyat: number; // signed
  currentBalanceKyat: number; // exact live remaining balance from ledger
  rows: StatementRow[];
}

export interface CustomerMonthRow {
  customer: Customer;
  openingDebtKyat: number;
  newDebtKyat: number;
  repaymentsKyat: number;
  correctionsKyat: number;
  closingDebtKyat: number;
  liveDebtKyat: number;
  hadActivity: boolean;
}

export interface MonthlySummaryTotals {
  openingDebtKyat: number;
  newDebtKyat: number;
  repaymentsKyat: number;
  correctionsKyat: number;
  closingDebtKyat: number;
  liveDebtKyat: number;
  netSalesKyat: number;
  checkoutReceiptsKyat: number;
  laterCollectionsKyat: number;
  totalCashReceivedKyat: number;
}

export interface MonthlyAllCustomersSummary {
  monthKey: string;
  isCurrentMonth: boolean;
  asOfDateKey: string;
  rows: CustomerMonthRow[];
  totals: MonthlySummaryTotals;
}

export interface CartItem {
  productId: string;
  qtyInput: string;
  qtyMilli: number;
}

export interface SaleRequest {
  idempotencyKey: string;
  customerId: string | null;
  paymentMode: PaymentMode;
  paymentMethod: PaymentMethod;
  paidAtCheckoutKyat: number;
  cashTenderedKyat: number;
  lines: Array<{ productId: string; qtyMilli: number }>;
  note: string;
  actorUid: string;
  actorName: string;
  effectiveAtMs?: number; // optional only in tests/demo
}

export interface RepaymentRequest {
  idempotencyKey: string;
  customerId: string;
  amountKyat: number;
  method: PaymentMethod;
  reference: string;
  note: string;
  actorUid: string;
  actorName: string;
  effectiveAtMs?: number;
}

export interface OpeningBalanceRequest {
  idempotencyKey: string;
  customerId: string;
  amountKyat: number;
  effectiveDateKey: string; // YYYY-MM-DD (end of day before tracking starts)
  note: string;
  actorUid: string;
  actorName: string;
}

export interface StockAdjustmentRequest {
  idempotencyKey: string;
  productId: string;
  type: 'opening_stock' | 'stock_receipt' | 'adjustment';
  qtyDeltaMilli: number; // for opening_stock/stock_receipt must be >0; for adjustment can be +/- non-zero
  reason: string;
  actorUid: string;
  actorName: string;
  effectiveAtMs?: number;
}

export interface ReversalRequest {
  idempotencyKey: string;
  targetType: 'invoice' | 'payment' | 'opening_balance';
  targetId: string;
  reason: string;
  actorUid: string;
  actorName: string;
  effectiveAtMs?: number;
}

export interface IdempotencyRecord {
  key: string;
  operationType: string;
  resultId: string;
  resultNumber: string;
  createdAtMs: number;
}

export interface AuthSession {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  mode: 'live' | 'demo';
  idToken?: string;
}
