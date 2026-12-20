import {
  getYangonDateKey,
  parseYangonEndOfDayMs,
} from './dates';
import { calcInvoiceTotalKyat, calcLineTotalKyat } from './money';
import {
  Category,
  CounterState,
  Customer,
  IdempotencyRecord,
  Invoice,
  InvoiceLine,
  LedgerEvent,
  OpeningBalanceRequest,
  Payment,
  Product,
  RepaymentRequest,
  ReversalRequest,
  SaleRequest,
  StaffMember,
  StockAdjustmentRequest,
  StockMovement,
  StoreSettings,
} from './types';
import {
  buildSearchText,
  FIELD_LIMITS,
  formatSeqCode,
  formatVoucherNumber,
  isValidEmail,
} from './validation';

export interface StoreSnapshot {
  settings: StoreSettings;
  counters: CounterState;
  staff: StaffMember[];
  categories: Category[];
  products: Product[];
  customers: Customer[];
  invoices: Invoice[];
  payments: Payment[];
  ledgerEvents: LedgerEvent[];
  stockMovements: StockMovement[];
  idempotencyKeys: Record<string, IdempotencyRecord>;
}

export const DEFAULT_CATEGORIES_MM = [
  'ဆန်နှင့်ဆီ',
  'စားသောက်ကုန်',
  'အချိုရည်',
  'အိမ်သုံးပစ္စည်း',
  'တစ်ကိုယ်ရေသုံးပစ္စည်း',
];

export function createEmptySnapshot(shopName = 'ဆိုင်စာရင်း', updatedBy = 'system'): StoreSnapshot {
  const now = Date.now();
  return {
    settings: {
      storeId: 'main-store',
      shopName,
      phone: '',
      address: '',
      receiptFooter: 'ဝယ်ယူအားပေးမှုအတွက် ကျေးဇူးတင်ပါသည်။',
      updatedAtMs: now,
      updatedBy,
    },
    counters: {
      customerSeq: 0,
      invoiceSeq: 0,
      paymentSeq: 0,
      ledgerSeq: 0,
      openingSeq: 0,
      reversalSeq: 0,
    },
    staff: [],
    categories: [],
    products: [],
    customers: [],
    invoices: [],
    payments: [],
    ledgerEvents: [],
    stockMovements: [],
    idempotencyKeys: {},
  };
}

export function createDemoSeedSnapshot(): StoreSnapshot {
  const snap = createEmptySnapshot('ရွှေမင်းသား ကုန်စုံဆိုင် (စမ်းသပ်)', 'demo-owner');
  snap.settings.phone = '09-791234567';
  snap.settings.address = 'အမှတ် ၁၂၊ ဗိုလ်ချုပ်လမ်း၊ ပဲခူးမြို့';

  const baseMs = parseYangonEndOfDayMs('2026-11-29');

  // Categories
  const catNames = DEFAULT_CATEGORIES_MM;
  catNames.forEach((nameMm, idx) => {
    snap.categories.push({
      id: `cat_${idx + 1}`,
      nameMm,
      sortOrder: idx + 1,
      archived: false,
      createdAtMs: baseMs,
      updatedAtMs: baseMs,
    });
  });

  // Products
  const productsSeed: Array<{
    id: string;
    sku: string;
    barcode: string;
    nameMm: string;
    categoryId: string;
    unit: string;
    allowFractional: boolean;
    priceKyat: number;
    stockMilli: number;
    lowStockMilli: number;
  }> = [
    {
      id: 'prod_rice',
      sku: 'RICE-001',
      barcode: '8850001001',
      nameMm: 'ရွှေဘိုပေါ်ဆန်း ဆန်အိတ်',
      categoryId: 'cat_1',
      unit: 'အိတ်',
      allowFractional: false,
      priceKyat: 15000,
      stockMilli: 25000,
      lowStockMilli: 5000,
    },
    {
      id: 'prod_oil',
      sku: 'OIL-001',
      barcode: '8850001002',
      nameMm: 'ပဲဆီသန့် (၁ ပိဿာ)',
      categoryId: 'cat_1',
      unit: 'ပိဿာ',
      allowFractional: true,
      priceKyat: 20000,
      stockMilli: 12000,
      lowStockMilli: 3000,
    },
    {
      id: 'prod_sugar',
      sku: 'SUG-001',
      barcode: '8850002001',
      nameMm: 'သကြားဖြူ',
      categoryId: 'cat_2',
      unit: 'ပိဿာ',
      allowFractional: true,
      priceKyat: 6500,
      stockMilli: 4000,
      lowStockMilli: 5000,
    },
    {
      id: 'prod_noodle',
      sku: 'NDL-001',
      barcode: '8850002002',
      nameMm: 'ခေါက်ဆွဲခြောက်ထုပ်',
      categoryId: 'cat_2',
      unit: 'ထုပ်',
      allowFractional: false,
      priceKyat: 850,
      stockMilli: 60000,
      lowStockMilli: 12000,
    },
    {
      id: 'prod_coffee',
      sku: 'BEV-001',
      barcode: '8850003001',
      nameMm: 'ကော်ဖီမစ် (၁ ကတ်)',
      categoryId: 'cat_3',
      unit: 'ကတ်',
      allowFractional: false,
      priceKyat: 4200,
      stockMilli: 3000,
      lowStockMilli: 5000,
    },
    {
      id: 'prod_soap',
      sku: 'HOM-001',
      barcode: '8850004001',
      nameMm: 'အဝတ်လျှော်ဆပ်ပြာမှုန့်',
      categoryId: 'cat_4',
      unit: 'ထုပ်',
      allowFractional: false,
      priceKyat: 2500,
      stockMilli: 18000,
      lowStockMilli: 4000,
    },
    {
      id: 'prod_paste',
      sku: 'PER-001',
      barcode: '8850005001',
      nameMm: 'သွားတိုက်ဆေး',
      categoryId: 'cat_5',
      unit: 'ဘူး',
      allowFractional: false,
      priceKyat: 3200,
      stockMilli: 14000,
      lowStockMilli: 3000,
    },
  ];

  for (const p of productsSeed) {
    snap.products.push({
      ...p,
      archived: false,
      searchText: buildSearchText([p.sku, p.barcode, p.nameMm, p.unit]),
      createdAtMs: baseMs,
      updatedAtMs: baseMs,
    });
    snap.stockMovements.push({
      id: `mov_init_${p.id}`,
      productId: p.id,
      sku: p.sku,
      productNameMm: p.nameMm,
      unit: p.unit,
      type: 'opening_stock',
      qtyDeltaMilli: p.stockMilli,
      stockBeforeMilli: 0,
      stockAfterMilli: p.stockMilli,
      referenceNumber: 'OPEN-DEMO',
      reason: 'စမ်းသပ်အဖွင့်လက်ကျန်',
      actorUid: 'demo-owner',
      actorName: 'ဆိုင်ပိုင်ရှင် (စမ်းသပ်)',
      effectiveAtMs: baseMs,
      idempotencyKey: `init_${p.id}`,
    });
  }

  // Two customers with the same name (C001 ဒေါ်မြ and C002 ဒေါ်မြ) to demonstrate isolation
  const c1 = applyCreateCustomer(snap, {
    name: 'ဒေါ်မြ',
    phone: '09-440011223',
    address: 'အင်းတကော်ရွာ၊ အိမ်အမှတ် ၄',
    notes: 'စမ်းသပ်ဖောက်သည် (ဥပမာ A/B)',
    actorEmail: 'demo@example.com',
    effectiveAtMs: baseMs,
  });
  const c2 = applyCreateCustomer(snap, {
    name: 'ဒေါ်မြ',
    phone: '09-778899001',
    address: 'ဘုရားကြီးရွာ၊ ဈေးတန်း',
    notes: 'နာမည်တူ သီးခြားဖောက်သည်',
    actorEmail: 'demo@example.com',
    effectiveAtMs: baseMs,
  });
  void c2;

  // Fictional Example A on C001 ဒေါ်မြ
  applyOpeningBalance(snap, {
    idempotencyKey: 'demo_opn_c001',
    customerId: c1.id,
    amountKyat: 50000,
    effectiveDateKey: '2026-11-30',
    note: 'စာအုပ်ဟောင်းမှ လက်ကျန် (၃၀/၁၁/၂၀၂၆)',
    actorUid: 'demo-owner',
    actorName: 'ဆိုင်ပိုင်ရှင် (စမ်းသပ်)',
  });

  applySale(snap, {
    idempotencyKey: 'demo_sale_1',
    customerId: c1.id,
    paymentMode: 'credit',
    paymentMethod: 'cash',
    paidAtCheckoutKyat: 0,
    cashTenderedKyat: 0,
    lines: [{ productId: 'prod_rice', qtyMilli: 2000 }],
    note: 'စမ်းသပ်အကြွေးအရောင်း',
    actorUid: 'demo-owner',
    actorName: 'ဆိုင်ပိုင်ရှင် (စမ်းသပ်)',
    effectiveAtMs: parseYangonEndOfDayMs('2026-12-02') - 6 * 3600 * 1000,
  });

  applySale(snap, {
    idempotencyKey: 'demo_sale_2',
    customerId: c1.id,
    paymentMode: 'partial',
    paymentMethod: 'cash',
    paidAtCheckoutKyat: 5000,
    cashTenderedKyat: 5000,
    lines: [{ productId: 'prod_oil', qtyMilli: 1000 }],
    note: 'တစ်စိတ်တစ်ပိုင်းပေးချေ',
    actorUid: 'demo-owner',
    actorName: 'ဆိုင်ပိုင်ရှင် (စမ်းသပ်)',
    effectiveAtMs: parseYangonEndOfDayMs('2026-12-08') - 6 * 3600 * 1000,
  });

  applyRepayment(snap, {
    idempotencyKey: 'demo_pay_1',
    customerId: c1.id,
    amountKyat: 25000,
    method: 'cash',
    reference: '',
    note: 'အကြွေးဆပ်ငွေ',
    actorUid: 'demo-owner',
    actorName: 'ဆိုင်ပိုင်ရှင် (စမ်းသပ်)',
    effectiveAtMs: parseYangonEndOfDayMs('2026-12-15') - 5 * 3600 * 1000,
  });

  return snap;
}

function nextId(prefix: string, seq: number): string {
  return `${prefix}_${seq}_${Math.random().toString(36).slice(2, 7)}`;
}

export function applyCreateCustomer(
  snap: StoreSnapshot,
  input: {
    name: string;
    phone: string;
    address: string;
    notes: string;
    actorEmail: string;
    effectiveAtMs?: number;
  }
): Customer {
  const name = input.name.trim();
  if (!name || name.length > FIELD_LIMITS.customerNameMax) {
    throw new Error('ဖောက်သည်အမည် ထည့်သွင်းပါ။');
  }
  const phone = input.phone.trim().slice(0, FIELD_LIMITS.phoneMax);
  const address = input.address.trim().slice(0, FIELD_LIMITS.addressMax);
  const notes = input.notes.trim().slice(0, FIELD_LIMITS.notesMax);
  const now = input.effectiveAtMs ?? Date.now();

  snap.counters.customerSeq += 1;
  const code = formatSeqCode('C', snap.counters.customerSeq, 3);
  const customer: Customer = {
    id: nextId('cust', snap.counters.customerSeq),
    code,
    name,
    phone,
    address,
    notes,
    archived: false,
    currentDebtKyat: 0,
    openingBalanceEntered: false,
    lastPaymentAtMs: null,
    lastPaymentAmountKyat: null,
    searchText: buildSearchText([code, name, phone, address]),
    createdAtMs: now,
    createdBy: input.actorEmail,
    updatedAtMs: now,
  };
  snap.customers.push(customer);
  return customer;
}

export function applyOpeningBalance(
  snap: StoreSnapshot,
  req: OpeningBalanceRequest
): { event: LedgerEvent; duplicate: boolean } {
  const existingKey = snap.idempotencyKeys[req.idempotencyKey];
  if (existingKey) {
    const ev = snap.ledgerEvents.find((e) => e.id === existingKey.resultId);
    if (!ev) throw new Error('အဖွင့်လက်ကျန် စာရင်းဟောင်း မတွေ့ပါ။');
    return { event: ev, duplicate: true };
  }

  const customer = snap.customers.find((c) => c.id === req.customerId);
  if (!customer) throw new Error('ဖောက်သည် မတွေ့ပါ။');
  if (customer.openingBalanceEntered) {
    throw new Error('ဤဖောက်သည်အတွက် စာအုပ်ဟောင်း အဖွင့်လက်ကျန် ထည့်သွင်းပြီးသား ဖြစ်ပါသည်။ ထပ်မံထည့်၍ မရပါ။');
  }
  if (!Number.isSafeInteger(req.amountKyat) || req.amountKyat <= 0) {
    throw new Error('အဖွင့်အကြွေးပမာဏသည် သုညထက် ကြီးရပါမည်။');
  }

  const effectiveAtMs = parseYangonEndOfDayMs(req.effectiveDateKey);
  const businessDate = getYangonDateKey(effectiveAtMs);

  snap.counters.openingSeq += 1;
  snap.counters.ledgerSeq += 1;
  const voucherNumber = formatVoucherNumber('OPN', businessDate, snap.counters.openingSeq);
  const eventId = nextId('opn', snap.counters.openingSeq);

  const event: LedgerEvent = {
    id: eventId,
    customerId: customer.id,
    customerCode: customer.code,
    type: 'opening_balance',
    voucherNumber,
    sourceId: eventId,
    reversedSourceId: null,
    idempotencyKey: req.idempotencyKey,
    businessDate,
    effectiveAtMs,
    sequenceNumber: snap.counters.ledgerSeq,
    saleTotalKyat: 0,
    paidAtCheckoutKyat: 0,
    newDebtKyat: 0, // Opening balance is NOT new sales!
    repaymentKyat: 0,
    correctionKyat: 0,
    debtDeltaKyat: req.amountKyat,
    note: req.note.trim().slice(0, FIELD_LIMITS.notesMax),
    actorUid: req.actorUid,
    actorName: req.actorName,
  };

  snap.ledgerEvents.push(event);
  customer.currentDebtKyat += req.amountKyat;
  customer.openingBalanceEntered = true;
  customer.updatedAtMs = Date.now();

  snap.idempotencyKeys[req.idempotencyKey] = {
    key: req.idempotencyKey,
    operationType: 'opening_balance',
    resultId: event.id,
    resultNumber: voucherNumber,
    createdAtMs: Date.now(),
  };

  return { event, duplicate: false };
}

export function applySale(
  snap: StoreSnapshot,
  req: SaleRequest
): { invoice: Invoice; duplicate: boolean } {
  const existingKey = snap.idempotencyKeys[req.idempotencyKey];
  if (existingKey) {
    const inv = snap.invoices.find((i) => i.id === existingKey.resultId);
    if (!inv) throw new Error('ဘောက်ချာဟောင်း မတွေ့ပါ။');
    return { invoice: inv, duplicate: true };
  }

  if (!req.lines || req.lines.length === 0) {
    throw new Error('ရောင်းချမည့် ကုန်ပစ္စည်း မရှိပါ။');
  }

  // Combine duplicate product lines and revalidate prices & stock
  const qtyByProduct = new Map<string, number>();
  for (const line of req.lines) {
    if (!Number.isSafeInteger(line.qtyMilli) || line.qtyMilli <= 0) {
      throw new Error('အရေအတွက် မမှန်ပါ။');
    }
    qtyByProduct.set(line.productId, (qtyByProduct.get(line.productId) ?? 0) + line.qtyMilli);
  }

  const productUpdates: Array<{ product: Product; qtyMilli: number; before: number; after: number }> = [];
  const invoiceLines: InvoiceLine[] = [];

  for (const [productId, qtyMilli] of qtyByProduct.entries()) {
    const product = snap.products.find((p) => p.id === productId);
    if (!product || product.archived) {
      throw new Error('ကုန်ပစ္စည်း မတွေ့ပါ သို့မဟုတ် ပိတ်သိမ်းထားပါသည်။');
    }
    if (!product.allowFractional && qtyMilli % 1000 !== 0) {
      throw new Error(`${product.nameMm} အတွက် ကိန်းပြည့်အရေအတွက်သာ ထည့်သွင်းနိုင်ပါသည်။`);
    }
    if (product.stockMilli < qtyMilli) {
      throw new Error(`${product.nameMm} လက်ကျန် မလုံလောက်ပါ။`);
    }
    const lineTotalKyat = calcLineTotalKyat(product.priceKyat, qtyMilli);
    invoiceLines.push({
      productId: product.id,
      sku: product.sku,
      nameMm: product.nameMm,
      unit: product.unit,
      qtyMilli,
      unitPriceKyat: product.priceKyat,
      lineTotalKyat,
    });
    productUpdates.push({
      product,
      qtyMilli,
      before: product.stockMilli,
      after: product.stockMilli - qtyMilli,
    });
  }

  const totalKyat = calcInvoiceTotalKyat(invoiceLines);
  const paid = req.paidAtCheckoutKyat;
  if (!Number.isSafeInteger(paid) || paid < 0 || paid > totalKyat) {
    throw new Error('ယခုပေးငွေသည် ၀ နှင့် စုစုပေါင်းကျသင့်ငွေ ကြားတွင် ရှိရပါမည်။');
  }
  if (req.paymentMode === 'cash' && paid !== totalKyat) {
    throw new Error('လက်ငင်းအရောင်းတွင် ကျသင့်ငွေအပြည့် ပေးချေရပါမည်။');
  }
  if (req.paymentMode === 'credit' && paid !== 0) {
    throw new Error('အကြွေးအရောင်းတွင် ယခုပေးငွေသည် သုည ဖြစ်ရပါမည်။ တစ်စိတ်တစ်ပိုင်းပေးလိုပါက တစ်စိတ်တစ်ပိုင်းပေးချေ ကို ရွေးပါ။');
  }
  if (!Number.isSafeInteger(req.cashTenderedKyat) || req.cashTenderedKyat < 0) {
    throw new Error('ပေးသည့်ငွေ မမှန်ပါ။');
  }
  const debtAddedKyat = totalKyat - paid;
  const cashTendered = Math.max(req.cashTenderedKyat, paid);
  const changeKyat = cashTendered - paid;

  let customer: Customer | null = null;
  if (req.customerId) {
    customer = snap.customers.find((c) => c.id === req.customerId) ?? null;
    if (!customer) throw new Error('ရွေးချယ်ထားသော ဖောက်သည် မတွေ့ပါ။');
  }
  if (debtAddedKyat > 0 && !customer) {
    throw new Error('အကြွေးရောင်းရန် ဖောက်သည်ကို ဦးစွာ ရွေးချယ်ပါ။');
  }

  const effectiveAtMs = req.effectiveAtMs ?? Date.now();
  const businessDate = getYangonDateKey(effectiveAtMs);

  snap.counters.invoiceSeq += 1;
  snap.counters.ledgerSeq += 1;
  const invoiceNumber = formatVoucherNumber('INV', businessDate, snap.counters.invoiceSeq);
  const invoiceId = nextId('inv', snap.counters.invoiceSeq);

  const invoice: Invoice = {
    id: invoiceId,
    invoiceNumber,
    idempotencyKey: req.idempotencyKey,
    businessDate,
    effectiveAtMs,
    sequenceNumber: snap.counters.ledgerSeq,
    cashierUid: req.actorUid,
    cashierName: req.actorName,
    customerId: customer?.id ?? null,
    customerCode: customer?.code ?? null,
    customerName: customer?.name ?? null,
    paymentMode: req.paymentMode,
    paymentMethod: req.paymentMethod,
    lines: invoiceLines,
    totalKyat,
    paidAtCheckoutKyat: paid,
    cashTenderedKyat: cashTendered,
    changeKyat,
    debtAddedKyat,
    note: req.note.trim().slice(0, FIELD_LIMITS.notesMax),
    reversed: false,
    reversalId: null,
    reversedAtMs: null,
    reversedBy: null,
    reversalReason: null,
  };

  // Atomic commit mutations on snapshot
  for (const upd of productUpdates) {
    upd.product.stockMilli = upd.after;
    upd.product.updatedAtMs = effectiveAtMs;
    snap.stockMovements.push({
      id: nextId('mov', snap.stockMovements.length + 1),
      productId: upd.product.id,
      sku: upd.product.sku,
      productNameMm: upd.product.nameMm,
      unit: upd.product.unit,
      type: 'sale_out',
      qtyDeltaMilli: -upd.qtyMilli,
      stockBeforeMilli: upd.before,
      stockAfterMilli: upd.after,
      referenceNumber: invoiceNumber,
      reason: 'အရောင်းဘောက်ချာ',
      actorUid: req.actorUid,
      actorName: req.actorName,
      effectiveAtMs,
      idempotencyKey: `${req.idempotencyKey}_${upd.product.id}`,
    });
  }

  snap.invoices.push(invoice);

  if (customer) {
    const ledgerEv: LedgerEvent = {
      id: nextId('led', snap.counters.ledgerSeq),
      customerId: customer.id,
      customerCode: customer.code,
      type: 'sale_credit',
      voucherNumber: invoiceNumber,
      sourceId: invoice.id,
      reversedSourceId: null,
      idempotencyKey: req.idempotencyKey,
      businessDate,
      effectiveAtMs,
      sequenceNumber: snap.counters.ledgerSeq,
      saleTotalKyat: totalKyat,
      paidAtCheckoutKyat: paid,
      newDebtKyat: debtAddedKyat,
      repaymentKyat: 0,
      correctionKyat: 0,
      debtDeltaKyat: debtAddedKyat,
      note: req.note.trim().slice(0, FIELD_LIMITS.notesMax),
      actorUid: req.actorUid,
      actorName: req.actorName,
    };
    snap.ledgerEvents.push(ledgerEv);
    customer.currentDebtKyat += debtAddedKyat;
    customer.updatedAtMs = effectiveAtMs;
  }

  snap.idempotencyKeys[req.idempotencyKey] = {
    key: req.idempotencyKey,
    operationType: 'sale',
    resultId: invoice.id,
    resultNumber: invoiceNumber,
    createdAtMs: effectiveAtMs,
  };

  return { invoice, duplicate: false };
}

export function applyRepayment(
  snap: StoreSnapshot,
  req: RepaymentRequest
): { payment: Payment; duplicate: boolean } {
  const existingKey = snap.idempotencyKeys[req.idempotencyKey];
  if (existingKey) {
    const pay = snap.payments.find((p) => p.id === existingKey.resultId);
    if (!pay) throw new Error('ငွေလက်ခံဘောက်ချာဟောင်း မတွေ့ပါ။');
    return { payment: pay, duplicate: true };
  }

  const customer = snap.customers.find((c) => c.id === req.customerId);
  if (!customer) throw new Error('ဖောက်သည် မတွေ့ပါ။');
  if (!Number.isSafeInteger(req.amountKyat) || req.amountKyat <= 0) {
    throw new Error('အကြွေးဆပ်ငွေသည် သုညထက် ကြီးရပါမည်။');
  }
  if (req.amountKyat > customer.currentDebtKyat) {
    throw new Error(
      `လက်ရှိအကြွေး (${customer.currentDebtKyat.toLocaleString('en-US')} ကျပ်) ထက် ပိုဆပ်၍ မရပါ။`
    );
  }

  const effectiveAtMs = req.effectiveAtMs ?? Date.now();
  const businessDate = getYangonDateKey(effectiveAtMs);

  snap.counters.paymentSeq += 1;
  snap.counters.ledgerSeq += 1;
  const receiptNumber = formatVoucherNumber('PAY', businessDate, snap.counters.paymentSeq);
  const paymentId = nextId('pay', snap.counters.paymentSeq);

  const debtBeforeKyat = customer.currentDebtKyat;
  const debtAfterKyat = debtBeforeKyat - req.amountKyat;

  const payment: Payment = {
    id: paymentId,
    receiptNumber,
    idempotencyKey: req.idempotencyKey,
    businessDate,
    effectiveAtMs,
    sequenceNumber: snap.counters.ledgerSeq,
    customerId: customer.id,
    customerCode: customer.code,
    customerName: customer.name,
    amountKyat: req.amountKyat,
    debtBeforeKyat,
    debtAfterKyat,
    method: req.method,
    reference: req.reference.trim().slice(0, FIELD_LIMITS.referenceMax),
    note: req.note.trim().slice(0, FIELD_LIMITS.notesMax),
    staffUid: req.actorUid,
    staffName: req.actorName,
    reversed: false,
    reversalId: null,
    reversedAtMs: null,
    reversedBy: null,
    reversalReason: null,
  };

  snap.payments.push(payment);

  snap.ledgerEvents.push({
    id: nextId('led', snap.counters.ledgerSeq),
    customerId: customer.id,
    customerCode: customer.code,
    type: 'repayment',
    voucherNumber: receiptNumber,
    sourceId: payment.id,
    reversedSourceId: null,
    idempotencyKey: req.idempotencyKey,
    businessDate,
    effectiveAtMs,
    sequenceNumber: snap.counters.ledgerSeq,
    saleTotalKyat: 0,
    paidAtCheckoutKyat: 0,
    newDebtKyat: 0,
    repaymentKyat: req.amountKyat,
    correctionKyat: 0,
    debtDeltaKyat: -req.amountKyat,
    note: req.note.trim().slice(0, FIELD_LIMITS.notesMax),
    actorUid: req.actorUid,
    actorName: req.actorName,
  });

  customer.currentDebtKyat = debtAfterKyat;
  customer.lastPaymentAtMs = effectiveAtMs;
  customer.lastPaymentAmountKyat = req.amountKyat;
  customer.updatedAtMs = effectiveAtMs;

  snap.idempotencyKeys[req.idempotencyKey] = {
    key: req.idempotencyKey,
    operationType: 'repayment',
    resultId: payment.id,
    resultNumber: receiptNumber,
    createdAtMs: effectiveAtMs,
  };

  return { payment, duplicate: false };
}

export function applyStockAdjustment(
  snap: StoreSnapshot,
  req: StockAdjustmentRequest
): { movement: StockMovement; duplicate: boolean } {
  const existingKey = snap.idempotencyKeys[req.idempotencyKey];
  if (existingKey) {
    const mov = snap.stockMovements.find((m) => m.id === existingKey.resultId);
    if (!mov) throw new Error('လက်ကျန်မှတ်တမ်းဟောင်း မတွေ့ပါ။');
    return { movement: mov, duplicate: true };
  }

  const product = snap.products.find((p) => p.id === req.productId);
  if (!product) throw new Error('ကုန်ပစ္စည်း မတွေ့ပါ။');
  if (!Number.isSafeInteger(req.qtyDeltaMilli) || req.qtyDeltaMilli === 0) {
    throw new Error('အရေအတွက်သည် သုည မဖြစ်ရပါ။');
  }
  if ((req.type === 'opening_stock' || req.type === 'stock_receipt') && req.qtyDeltaMilli < 0) {
    throw new Error('အဝင်လက်ကျန်သည် အပေါင်းကိန်း ဖြစ်ရပါမည်။');
  }
  if (!product.allowFractional && req.qtyDeltaMilli % 1000 !== 0) {
    throw new Error('ဤကုန်ပစ္စည်းအတွက် ကိန်းပြည့်အရေအတွက်သာ ထည့်သွင်းနိုင်ပါသည်။');
  }
  const after = product.stockMilli + req.qtyDeltaMilli;
  if (after < 0) {
    throw new Error('လက်ကျန်အရေအတွက် အနုတ်မဖြစ်နိုင်ပါ။');
  }
  const reason = req.reason.trim().slice(0, FIELD_LIMITS.reasonMax);
  if (req.type === 'adjustment' && !reason) {
    throw new Error('လက်ကျန်ညှိနှိုင်းရခြင်း အကြောင်းရင်း ရေးသားပါ။');
  }

  const effectiveAtMs = req.effectiveAtMs ?? Date.now();
  const mov: StockMovement = {
    id: nextId('mov', snap.stockMovements.length + 1),
    productId: product.id,
    sku: product.sku,
    productNameMm: product.nameMm,
    unit: product.unit,
    type: req.type,
    qtyDeltaMilli: req.qtyDeltaMilli,
    stockBeforeMilli: product.stockMilli,
    stockAfterMilli: after,
    referenceNumber: req.type === 'stock_receipt' ? 'IN' : req.type === 'opening_stock' ? 'OPEN' : 'ADJ',
    reason: reason || (req.type === 'opening_stock' ? 'အဖွင့်လက်ကျန်' : 'ပစ္စည်းအဝင်'),
    actorUid: req.actorUid,
    actorName: req.actorName,
    effectiveAtMs,
    idempotencyKey: req.idempotencyKey,
  };

  product.stockMilli = after;
  product.updatedAtMs = effectiveAtMs;
  snap.stockMovements.push(mov);
  snap.idempotencyKeys[req.idempotencyKey] = {
    key: req.idempotencyKey,
    operationType: 'stock_adjustment',
    resultId: mov.id,
    resultNumber: mov.referenceNumber,
    createdAtMs: effectiveAtMs,
  };
  return { movement: mov, duplicate: false };
}

export function applyReversal(
  snap: StoreSnapshot,
  req: ReversalRequest
): { reversalNumber: string; duplicate: boolean } {
  const existingKey = snap.idempotencyKeys[req.idempotencyKey];
  if (existingKey) {
    return { reversalNumber: existingKey.resultNumber, duplicate: true };
  }
  const reason = req.reason.trim().slice(0, FIELD_LIMITS.reasonMax);
  if (!reason) {
    throw new Error('ပယ်ဖျက်ရခြင်း အကြောင်းရင်းကို ထည့်သွင်းပါ။');
  }
  const effectiveAtMs = req.effectiveAtMs ?? Date.now();
  const businessDate = getYangonDateKey(effectiveAtMs);

  snap.counters.reversalSeq += 1;
  snap.counters.ledgerSeq += 1;
  const reversalNumber = formatVoucherNumber('REV', businessDate, snap.counters.reversalSeq);
  const reversalId = nextId('rev', snap.counters.reversalSeq);

  if (req.targetType === 'invoice') {
    const inv = snap.invoices.find((i) => i.id === req.targetId);
    if (!inv) throw new Error('ဘောက်ချာ မတွေ့ပါ။');
    if (inv.reversed) throw new Error('ဤဘောက်ချာကို ပယ်ဖျက်ပြီးသား ဖြစ်ပါသည်။');

    if (inv.customerId && inv.debtAddedKyat > 0) {
      const customer = snap.customers.find((c) => c.id === inv.customerId);
      if (!customer) throw new Error('ဖောက်သည် မတွေ့ပါ။');
      if (customer.currentDebtKyat - inv.debtAddedKyat < 0) {
        throw new Error(
          'ဤအရောင်းဘောက်ချာကို ပယ်ဖျက်ပါက ဖောက်သည်အကြွေး အနုတ်ဖြစ်သွားပါမည်။ ဆက်စပ်နေသော အကြွေးဆပ်ငွေဘောက်ချာကို အရင်ပယ်ဖျက်ပေးပါ။'
        );
      }
      customer.currentDebtKyat -= inv.debtAddedKyat;
      customer.updatedAtMs = effectiveAtMs;
    }

    // Restore stock for every line
    for (const line of inv.lines) {
      const product = snap.products.find((p) => p.id === line.productId);
      if (product) {
        const before = product.stockMilli;
        const after = before + line.qtyMilli;
        product.stockMilli = after;
        product.updatedAtMs = effectiveAtMs;
        snap.stockMovements.push({
          id: nextId('mov', snap.stockMovements.length + 1),
          productId: product.id,
          sku: product.sku,
          productNameMm: product.nameMm,
          unit: product.unit,
          type: 'reversal_sale',
          qtyDeltaMilli: line.qtyMilli,
          stockBeforeMilli: before,
          stockAfterMilli: after,
          referenceNumber: `${reversalNumber} (${inv.invoiceNumber})`,
          reason,
          actorUid: req.actorUid,
          actorName: req.actorName,
          effectiveAtMs,
          idempotencyKey: `${req.idempotencyKey}_${product.id}`,
        });
      }
    }

    inv.reversed = true;
    inv.reversalId = reversalId;
    inv.reversedAtMs = effectiveAtMs;
    inv.reversedBy = req.actorName;
    inv.reversalReason = reason;

    if (inv.customerId && inv.customerCode) {
      snap.ledgerEvents.push({
        id: reversalId,
        customerId: inv.customerId,
        customerCode: inv.customerCode,
        type: 'reversal_sale',
        voucherNumber: `${reversalNumber} (${inv.invoiceNumber})`,
        sourceId: reversalId,
        reversedSourceId: inv.id,
        idempotencyKey: req.idempotencyKey,
        businessDate,
        effectiveAtMs,
        sequenceNumber: snap.counters.ledgerSeq,
        saleTotalKyat: -inv.totalKyat,
        paidAtCheckoutKyat: -inv.paidAtCheckoutKyat,
        newDebtKyat: 0,
        repaymentKyat: 0,
        correctionKyat: -inv.debtAddedKyat,
        debtDeltaKyat: -inv.debtAddedKyat,
        note: reason,
        actorUid: req.actorUid,
        actorName: req.actorName,
      });
    }
  } else if (req.targetType === 'payment') {
    const pay = snap.payments.find((p) => p.id === req.targetId);
    if (!pay) throw new Error('ငွေလက်ခံဘောက်ချာ မတွေ့ပါ။');
    if (pay.reversed) throw new Error('ဤငွေလက်ခံဘောက်ချာကို ပယ်ဖျက်ပြီးသား ဖြစ်ပါသည်။');

    const customer = snap.customers.find((c) => c.id === pay.customerId);
    if (!customer) throw new Error('ဖောက်သည် မတွေ့ပါ။');

    pay.reversed = true;
    pay.reversalId = reversalId;
    pay.reversedAtMs = effectiveAtMs;
    pay.reversedBy = req.actorName;
    pay.reversalReason = reason;

    customer.currentDebtKyat += pay.amountKyat;
    customer.updatedAtMs = effectiveAtMs;

    snap.ledgerEvents.push({
      id: reversalId,
      customerId: customer.id,
      customerCode: customer.code,
      type: 'reversal_repayment',
      voucherNumber: `${reversalNumber} (${pay.receiptNumber})`,
      sourceId: reversalId,
      reversedSourceId: pay.id,
      idempotencyKey: req.idempotencyKey,
      businessDate,
      effectiveAtMs,
      sequenceNumber: snap.counters.ledgerSeq,
      saleTotalKyat: 0,
      paidAtCheckoutKyat: 0,
      newDebtKyat: 0,
      repaymentKyat: 0,
      correctionKyat: pay.amountKyat,
      debtDeltaKyat: pay.amountKyat,
      note: reason,
      actorUid: req.actorUid,
      actorName: req.actorName,
    });
  } else {
    const opn = snap.ledgerEvents.find((e) => e.id === req.targetId && e.type === 'opening_balance');
    if (!opn) throw new Error('အဖွင့်လက်ကျန်မှတ်တမ်း မတွေ့ပါ။');
    const alreadyRev = snap.ledgerEvents.some((e) => e.reversedSourceId === opn.id);
    if (alreadyRev) throw new Error('ဤအဖွင့်လက်ကျန်ကို ပယ်ဖျက်ပြီးသား ဖြစ်ပါသည်။');

    const customer = snap.customers.find((c) => c.id === opn.customerId);
    if (!customer) throw new Error('ဖောက်သည် မတွေ့ပါ။');
    if (customer.currentDebtKyat - opn.debtDeltaKyat < 0) {
      throw new Error(
        'အဖွင့်လက်ကျန်ကို ပယ်ဖျက်ပါက အကြွေး အနုတ်ဖြစ်သွားပါမည်။ ဆက်စပ်နေသော ဆပ်ငွေများကို အရင်ပယ်ဖျက်ပေးပါ။'
      );
    }

    customer.currentDebtKyat -= opn.debtDeltaKyat;
    customer.openingBalanceEntered = false;
    customer.updatedAtMs = effectiveAtMs;

    snap.ledgerEvents.push({
      id: reversalId,
      customerId: customer.id,
      customerCode: customer.code,
      type: 'reversal_opening',
      voucherNumber: `${reversalNumber} (${opn.voucherNumber})`,
      sourceId: reversalId,
      reversedSourceId: opn.id,
      idempotencyKey: req.idempotencyKey,
      businessDate,
      effectiveAtMs,
      sequenceNumber: snap.counters.ledgerSeq,
      saleTotalKyat: 0,
      paidAtCheckoutKyat: 0,
      newDebtKyat: 0,
      repaymentKyat: 0,
      correctionKyat: -opn.debtDeltaKyat,
      debtDeltaKyat: -opn.debtDeltaKyat,
      note: reason,
      actorUid: req.actorUid,
      actorName: req.actorName,
    });
  }

  snap.idempotencyKeys[req.idempotencyKey] = {
    key: req.idempotencyKey,
    operationType: 'reversal',
    resultId: reversalId,
    resultNumber: reversalNumber,
    createdAtMs: effectiveAtMs,
  };
  return { reversalNumber, duplicate: false };
}

export function validateStaffInput(email: string, displayName: string): { email: string; displayName: string } {
  const cleanEmail = email.trim().toLowerCase();
  if (!isValidEmail(cleanEmail)) {
    throw new Error('အီးမေးလ်ပုံစံ မမှန်ပါ။');
  }
  const cleanName = displayName.trim().slice(0, 120) || cleanEmail;
  return { email: cleanEmail, displayName: cleanName };
}
