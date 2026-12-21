import assert from 'node:assert/strict';
import http from 'node:http';
import {
  formatDDMMYYYY,
  getYangonDateKey,
  getYangonMonthKey,
  getYangonMonthRange,
  parseYangonEndOfDayMs,
  parseYangonStartOfDayMs,
  YANGON_OFFSET_MS,
} from '../src/domain/dates.ts';
import {
  computeCustomerStatement,
  computeCustomerTotalCreditStatement,
  computeMonthlyAllCustomersSummary,
  generateMonthlySummaryCsv,
} from '../src/domain/ledger.ts';
import { calcInvoiceTotalKyat, calcLineTotalKyat } from '../src/domain/money.ts';
import { normalizeDigits, parseKyatInput, parseQtyToMilli } from '../src/domain/myanmarDigits.ts';
import {
  applyCreateCustomer,
  applyOpeningBalance,
  applyRepayment,
  applyReversal,
  applySale,
  createEmptySnapshot,
} from '../src/domain/storeEngine.ts';
import { findPotentialDuplicateCustomers } from '../src/domain/validation.ts';
import { createApp } from '../server.ts';

let passed = 0;

function test(name: string, fn: () => void | Promise<void>) {
  return Promise.resolve()
    .then(fn)
    .then(() => {
      passed += 1;
      console.log(`PASS  ${name}`);
    });
}

function makeBaseTestStore() {
  const snap = createEmptySnapshot('စမ်းသပ်ဆိုင်', 'test-owner');
  snap.categories.push({
    id: 'cat_1',
    nameMm: 'ဆန်နှင့်ဆီ',
    sortOrder: 1,
    archived: false,
    createdAtMs: 0,
    updatedAtMs: 0,
  });
  snap.products.push(
    {
      id: 'rice',
      sku: 'RICE-01',
      barcode: '1001',
      nameMm: 'ဆန်အိတ်',
      categoryId: 'cat_1',
      unit: 'အိတ်',
      allowFractional: false,
      priceKyat: 15000,
      stockMilli: 10000, // 10 bags
      lowStockMilli: 2000,
      archived: false,
      searchText: 'rice-01 1001 ဆန်အိတ် အိတ်',
      createdAtMs: 0,
      updatedAtMs: 0,
    },
    {
      id: 'oil',
      sku: 'OIL-01',
      barcode: '1002',
      nameMm: 'ဆီ',
      categoryId: 'cat_1',
      unit: 'ပိဿာ',
      allowFractional: true,
      priceKyat: 20000,
      stockMilli: 5000, // 5 viss
      lowStockMilli: 1000,
      archived: false,
      searchText: 'oil-01 1002 ဆီ ပိဿာ',
      createdAtMs: 0,
      updatedAtMs: 0,
    },
    {
      id: 'last_item',
      sku: 'LAST-01',
      barcode: '1003',
      nameMm: 'နောက်ဆုံးတစ်ခု',
      categoryId: 'cat_1',
      unit: 'ခု',
      allowFractional: false,
      priceKyat: 5000,
      stockMilli: 1000, // ONLY 1 left
      lowStockMilli: 1000,
      archived: false,
      searchText: 'last-01 1003 နောက်ဆုံးတစ်ခု ခု',
      createdAtMs: 0,
      updatedAtMs: 0,
    }
  );
  return snap;
}

async function runAll() {
  // 1. Myanmar & Latin digit parsing + fixed-point HALF-UP rounding
  await test('Myanmar & Latin digit parsing and fractional rules', () => {
    assert.equal(normalizeDigits('၁၂၅,၀၀၀'), '125,000');
    assert.equal(parseKyatInput('၁၂၅,၀၀၀'), 125000);
    assert.equal(parseQtyToMilli('၁.၂၅၅', true), 1255);
    assert.equal(parseQtyToMilli('1.255', true), 1255);
    assert.equal(parseQtyToMilli('1.25', false), null, 'Countable item rejects fractions');
    assert.equal(parseQtyToMilli('1.2345', true), null, 'Weight rejects >3 decimal places');
    assert.equal(parseQtyToMilli('၂.၀၀၀', false), 2000, 'Whole decimal zeros accepted');
  });

  await test('Fixed-point HALF-UP rounding once per line', () => {
    // 1001 * 500 / 1000 = 500.5 -> rounds half-up to 501
    assert.equal(calcLineTotalKyat(1001, 500), 501);
    // 1000 * 1500 / 1000 = 1500
    assert.equal(calcLineTotalKyat(1000, 1500), 1500);
    // Sum of rounded lines (NOT rounded sum): 501 + 501 = 1002
    assert.equal(calcInvoiceTotalKyat([{ lineTotalKyat: 501 }, { lineTotalKyat: 501 }]), 1002);
  });

  // 2. Yangon midnight boundary (UTC+06:30)
  await test('Asia/Yangon midnight boundary places 00:00+06:30 cleanly in new month', () => {
    const decRange = getYangonMonthRange('2026-12');
    const janRange = getYangonMonthRange('2027-01');
    assert.equal(decRange.endMs, janRange.startMs, 'Contiguous month boundaries');

    // 2026-11-30 23:59:59.999 +06:30 == 2026-11-30 17:29:59.999 UTC
    const justBeforeDec = parseYangonEndOfDayMs('2026-11-30');
    assert.equal(getYangonDateKey(justBeforeDec), '2026-11-30');
    assert.equal(getYangonMonthKey(justBeforeDec), '2026-11');
    assert.equal(justBeforeDec + 1, decRange.startMs);

    // 2026-12-01 00:00:00.000 +06:30 == 2026-11-30 17:30:00.000 UTC
    const decStart = parseYangonStartOfDayMs('2026-12-01');
    assert.equal(decStart, Date.UTC(2026, 10, 30, 17, 30, 0, 0));
    assert.equal(getYangonMonthKey(decStart), '2026-12');
    assert.equal(formatDDMMYYYY(decStart), '01/12/2026');
    assert.equal(YANGON_OFFSET_MS, 23_400_000);
  });

  // 3. Scenario A & B (Full lifecycle across Nov -> Dec -> Jan -> Feb + same-name C002)
  await test('Scenario A: Opening -> Credit -> Partial -> Repayment -> December statement', () => {
    const snap = makeBaseTestStore();
    const c1 = applyCreateCustomer(snap, {
      name: 'ဒေါ်မြ',
      phone: '09-111111',
      address: 'အင်းတကော်',
      notes: '',
      actorEmail: 'owner@test.com',
    });
    const c2 = applyCreateCustomer(snap, {
      name: 'ဒေါ်မြ',
      phone: '09-222222',
      address: 'ဘုရားကြီး',
      notes: '',
      actorEmail: 'owner@test.com',
    });
    assert.equal(c1.code, 'C001');
    assert.equal(c2.code, 'C002');
    const dupWarn = findPotentialDuplicateCustomers(snap.customers, 'ဒေါ်မြ', '09-333333');
    assert.equal(dupWarn.length, 2, 'Warns about identical names without merging');

    // Opening debt 50,000 on 30/11/2026
    applyOpeningBalance(snap, {
      idempotencyKey: 'opn-c1',
      customerId: c1.id,
      amountKyat: 50000,
      effectiveDateKey: '2026-11-30',
      note: 'စာအုပ်ဟောင်း',
      actorUid: 'u1',
      actorName: 'Owner',
    });
    // Duplicate opening debt import must be blocked
    assert.throws(() =>
      applyOpeningBalance(snap, {
        idempotencyKey: 'opn-c1-dup',
        customerId: c1.id,
        amountKyat: 10000,
        effectiveDateKey: '2026-11-30',
        note: 'ထပ်ထည့်',
        actorUid: 'u1',
        actorName: 'Owner',
      })
    );

    // 02/12/2026: 2 bags rice @ 15,000 on full credit
    applySale(snap, {
      idempotencyKey: 'sale-1',
      customerId: c1.id,
      paymentMode: 'credit',
      paymentMethod: 'cash',
      paidAtCheckoutKyat: 0,
      cashTenderedKyat: 0,
      lines: [{ productId: 'rice', qtyMilli: 2000 }],
      note: '',
      actorUid: 'u1',
      actorName: 'Cashier',
      effectiveAtMs: parseYangonStartOfDayMs('2026-12-02') + 3600_000,
    });

    // 08/12/2026: oil 20,000, pays 5,000 at checkout
    applySale(snap, {
      idempotencyKey: 'sale-2',
      customerId: c1.id,
      paymentMode: 'partial',
      paymentMethod: 'cash',
      paidAtCheckoutKyat: 5000,
      cashTenderedKyat: 5000,
      lines: [{ productId: 'oil', qtyMilli: 1000 }],
      note: '',
      actorUid: 'u1',
      actorName: 'Cashier',
      effectiveAtMs: parseYangonStartOfDayMs('2026-12-08') + 3600_000,
    });

    // 15/12/2026: repays 25,000
    applyRepayment(snap, {
      idempotencyKey: 'pay-1',
      customerId: c1.id,
      amountKyat: 25000,
      method: 'cash',
      reference: '',
      note: '',
      actorUid: 'u1',
      actorName: 'Cashier',
      effectiveAtMs: parseYangonStartOfDayMs('2026-12-15') + 3600_000,
    });

    const invMap = new Map(snap.invoices.map((i) => [i.id, i]));
    const decStmt = computeCustomerStatement(c1, '2026-12', snap.ledgerEvents, invMap, parseYangonStartOfDayMs('2026-12-20'));
    assert.equal(decStmt.openingDebtKyat, 50000);
    assert.deepEqual(
      decStmt.rows.map((r) => r.runningBalanceKyat),
      [80000, 95000, 70000],
      'Running balances 50k -> 80k -> 95k -> 70k'
    );
    assert.equal(decStmt.salesTotalKyat, 50000);
    assert.equal(decStmt.paidAtCheckoutTotalKyat, 5000);
    assert.equal(decStmt.newDebtTotalKyat, 45000);
    assert.equal(decStmt.repaymentsTotalKyat, 25000);
    assert.equal(decStmt.totalCashReceivedKyat, 30000);
    assert.equal(decStmt.closingDebtKyat, 70000);

    // Stock fell by 2 bags rice and 1 oil unit
    assert.equal(snap.products.find((p) => p.id === 'rice')!.stockMilli, 8000);
    assert.equal(snap.products.find((p) => p.id === 'oil')!.stockMilli, 4000);

    // Monthly summary does NOT count opening balance or repayments as sales
    const decAll = computeMonthlyAllCustomersSummary(
      snap.customers,
      '2026-12',
      snap.ledgerEvents,
      snap.invoices,
      snap.payments,
      parseYangonStartOfDayMs('2026-12-20')
    );
    assert.equal(decAll.totals.netSalesKyat, 50000);
    assert.equal(decAll.totals.checkoutReceiptsKyat, 5000);
    assert.equal(decAll.totals.laterCollectionsKyat, 25000);
    assert.equal(decAll.totals.totalCashReceivedKyat, 30000);
    assert.equal(decAll.totals.closingDebtKyat, 70000);

    // Scenario B: Jan 2027 inactive -> Feb 2027 pays 70,000 -> Dec reprint unchanged -> C002 unaffected
    const janStmt = computeCustomerStatement(c1, '2027-01', snap.ledgerEvents, invMap, parseYangonStartOfDayMs('2027-01-15'));
    assert.equal(janStmt.openingDebtKyat, 70000);
    assert.equal(janStmt.closingDebtKyat, 70000);
    assert.equal(janStmt.rows.length, 0);

    applyRepayment(snap, {
      idempotencyKey: 'pay-2',
      customerId: c1.id,
      amountKyat: 70000,
      method: 'kbzpay',
      reference: 'KBZ-123',
      note: 'အကုန်ဆပ်',
      actorUid: 'u1',
      actorName: 'Cashier',
      effectiveAtMs: parseYangonStartOfDayMs('2027-02-01') + 3600_000,
    });

    const febStmt = computeCustomerStatement(c1, '2027-02', snap.ledgerEvents, invMap, parseYangonStartOfDayMs('2027-02-10'));
    assert.equal(febStmt.openingDebtKyat, 70000);
    assert.equal(febStmt.closingDebtKyat, 0);
    assert.equal(febStmt.liveDebtKyat, 0);

    // Reprinting December STILL shows 70,000 closing, while liveDebt is 0
    const decReprint = computeCustomerStatement(c1, '2026-12', snap.ledgerEvents, invMap, parseYangonStartOfDayMs('2027-02-10'));
    assert.equal(decReprint.closingDebtKyat, 70000);
    assert.equal(decReprint.liveDebtKyat, 0);

    // C002 same name remains untouched at 0
    const c2Stmt = computeCustomerStatement(c2, '2026-12', snap.ledgerEvents, invMap, parseYangonStartOfDayMs('2027-02-10'));
    assert.equal(c2Stmt.closingDebtKyat, 0);
    assert.equal(c2Stmt.rows.length, 0);

    // CSV includes UTF-8 BOM and Burmese headers
    const csv = generateMonthlySummaryCsv(decAll, 'ဆိုင်စာရင်း', false);
    assert.ok(csv.startsWith('\uFEFF'), 'UTF-8 BOM present');
    assert.ok(csv.includes('ဒေါ်မြ'));
  });

  // 4. Scenario C: fully paid sale, idempotency, rejected overpayment, reversal, last-item race
  await test('Scenario C1: Fully paid sale leaves old debt unchanged & change never touches debt', () => {
    const snap = makeBaseTestStore();
    const c = applyCreateCustomer(snap, { name: 'ဦးဘ', phone: '', address: '', notes: '', actorEmail: 'o@t.com' });
    applyOpeningBalance(snap, {
      idempotencyKey: 'opn-ub',
      customerId: c.id,
      amountKyat: 40000,
      effectiveDateKey: '2026-11-30',
      note: '',
      actorUid: 'u1',
      actorName: 'Owner',
    });

    const res = applySale(snap, {
      idempotencyKey: 'cash-sale',
      customerId: c.id,
      paymentMode: 'cash',
      paymentMethod: 'cash',
      paidAtCheckoutKyat: 15000,
      cashTenderedKyat: 20000, // 5,000 change MUST NOT reduce old debt
      lines: [{ productId: 'rice', qtyMilli: 1000 }],
      note: '',
      actorUid: 'u1',
      actorName: 'Cashier',
    });
    assert.equal(res.invoice.changeKyat, 5000);
    assert.equal(res.invoice.debtAddedKyat, 0);
    assert.equal(c.currentDebtKyat, 40000);
  });

  await test('Scenario C2: Duplicate submission idempotency posts once', () => {
    const snap = makeBaseTestStore();
    const c = applyCreateCustomer(snap, { name: 'ဒေါ်လှ', phone: '', address: '', notes: '', actorEmail: 'o@t.com' });
    const req = {
      idempotencyKey: 'idem-same-key',
      customerId: c.id,
      paymentMode: 'credit' as const,
      paymentMethod: 'cash' as const,
      paidAtCheckoutKyat: 0,
      cashTenderedKyat: 0,
      lines: [{ productId: 'rice', qtyMilli: 1000 }],
      note: '',
      actorUid: 'u1',
      actorName: 'Cashier',
    };
    const r1 = applySale(snap, req);
    const r2 = applySale(snap, req);
    assert.equal(r1.duplicate, false);
    assert.equal(r2.duplicate, true);
    assert.equal(r1.invoice.id, r2.invoice.id);
    assert.equal(snap.invoices.length, 1);
    assert.equal(snap.products.find((p) => p.id === 'rice')!.stockMilli, 9000);
    assert.equal(c.currentDebtKyat, 15000);
  });

  await test('Scenario C3: Rejected overpayment, zero, and negative repayment change nothing', () => {
    const snap = makeBaseTestStore();
    const c = applyCreateCustomer(snap, { name: 'ဦးကျော်', phone: '', address: '', notes: '', actorEmail: 'o@t.com' });
    applyOpeningBalance(snap, {
      idempotencyKey: 'opn-k',
      customerId: c.id,
      amountKyat: 10000,
      effectiveDateKey: '2026-11-30',
      note: '',
      actorUid: 'u1',
      actorName: 'Owner',
    });

    for (const badAmount of [0, -5000, 10001]) {
      assert.throws(() =>
        applyRepayment(snap, {
          idempotencyKey: `bad-${badAmount}`,
          customerId: c.id,
          amountKyat: badAmount,
          method: 'cash',
          reference: '',
          note: '',
          actorUid: 'u1',
          actorName: 'Cashier',
        })
      );
    }
    assert.equal(c.currentDebtKyat, 10000);
    assert.equal(snap.payments.length, 0);
  });

  await test('Scenario C4: Reversal restores stock & debt once and blocks negative debt', () => {
    const snap = makeBaseTestStore();
    const c = applyCreateCustomer(snap, { name: 'ဒေါ်အေး', phone: '', address: '', notes: '', actorEmail: 'o@t.com' });
    const sale = applySale(snap, {
      idempotencyKey: 'sale-rev-1',
      customerId: c.id,
      paymentMode: 'credit',
      paymentMethod: 'cash',
      paidAtCheckoutKyat: 0,
      cashTenderedKyat: 0,
      lines: [{ productId: 'rice', qtyMilli: 2000 }],
      note: '',
      actorUid: 'u1',
      actorName: 'Cashier',
    });
    assert.equal(c.currentDebtKyat, 30000);
    assert.equal(snap.products.find((p) => p.id === 'rice')!.stockMilli, 8000);

    // Partial repayment of 20,000 leaves debt = 10,000
    const pay = applyRepayment(snap, {
      idempotencyKey: 'pay-rev-1',
      customerId: c.id,
      amountKyat: 20000,
      method: 'cash',
      reference: '',
      note: '',
      actorUid: 'u1',
      actorName: 'Cashier',
    });
    assert.equal(c.currentDebtKyat, 10000);

    // Reversing the 30,000 sale MUST be blocked because 10,000 - 30,000 < 0
    assert.throws(() =>
      applyReversal(snap, {
        idempotencyKey: 'rev-sale-blocked',
        targetType: 'invoice',
        targetId: sale.invoice.id,
        reason: 'မှားရိုက်မိ',
        actorUid: 'u1',
        actorName: 'Owner',
      })
    );

    // Reverse repayment first -> debt back to 30,000
    applyReversal(snap, {
      idempotencyKey: 'rev-pay-ok',
      targetType: 'payment',
      targetId: pay.payment.id,
      reason: 'ဆပ်ငွေမှား',
      actorUid: 'u1',
      actorName: 'Owner',
    });
    assert.equal(c.currentDebtKyat, 30000);

    // Now reverse sale -> debt 0, stock restored to 10 bags
    applyReversal(snap, {
      idempotencyKey: 'rev-sale-ok',
      targetType: 'invoice',
      targetId: sale.invoice.id,
      reason: 'ဘောက်ချာမှား',
      actorUid: 'u1',
      actorName: 'Owner',
    });
    assert.equal(c.currentDebtKyat, 0);
    assert.equal(snap.products.find((p) => p.id === 'rice')!.stockMilli, 10000);

    // Second reversal of same invoice is blocked
    assert.throws(() =>
      applyReversal(snap, {
        idempotencyKey: 'rev-sale-twice',
        targetType: 'invoice',
        targetId: sale.invoice.id,
        reason: 'ထပ်ဖျက်',
        actorUid: 'u1',
        actorName: 'Owner',
      })
    );
  });

  await test('Scenario C5: Two cashiers cannot both sell the last item', () => {
    const snap = makeBaseTestStore();
    const s1 = applySale(snap, {
      idempotencyKey: 'c1-last',
      customerId: null,
      paymentMode: 'cash',
      paymentMethod: 'cash',
      paidAtCheckoutKyat: 5000,
      cashTenderedKyat: 5000,
      lines: [{ productId: 'last_item', qtyMilli: 1000 }],
      note: '',
      actorUid: 'cashier-1',
      actorName: 'C1',
    });
    assert.equal(s1.invoice.totalKyat, 5000);
    assert.equal(snap.products.find((p) => p.id === 'last_item')!.stockMilli, 0);

    assert.throws(() =>
      applySale(snap, {
        idempotencyKey: 'c2-last',
        customerId: null,
        paymentMode: 'cash',
        paymentMethod: 'cash',
        paidAtCheckoutKyat: 5000,
        cashTenderedKyat: 5000,
        lines: [{ productId: 'last_item', qtyMilli: 1000 }],
        note: '',
        actorUid: 'cashier-2',
        actorName: 'C2',
      })
    );
    assert.equal(snap.products.find((p) => p.id === 'last_item')!.stockMilli, 0);
  });

  await test('Scenario C6: Price edits leave historical invoice snapshots unchanged', () => {
    const snap = makeBaseTestStore();
    const sale = applySale(snap, {
      idempotencyKey: 'snap-price',
      customerId: null,
      paymentMode: 'cash',
      paymentMethod: 'cash',
      paidAtCheckoutKyat: 15000,
      cashTenderedKyat: 15000,
      lines: [{ productId: 'rice', qtyMilli: 1000 }],
      note: '',
      actorUid: 'u1',
      actorName: 'Cashier',
    });
    // Edit live product price
    snap.products.find((p) => p.id === 'rice')!.priceKyat = 22000;
    assert.equal(sale.invoice.lines[0].unitPriceKyat, 15000);
    assert.equal(sale.invoice.totalKyat, 15000);
  });

  await test('QA1: Cross-month sale reversal preserves historical month and corrects on actual reversal date', () => {
    const snap = makeBaseTestStore();
    const c = applyCreateCustomer(snap, {
      name: 'ဦးမောင်',
      phone: '09-123456',
      address: 'ပဲခူး',
      notes: '',
      actorEmail: 'owner@test.com',
    });
    assert.ok(c.searchText.includes('09123456'), 'Stripped phone search token indexed');

    const sale = applySale(snap, {
      idempotencyKey: 'qa-dec-sale',
      customerId: c.id,
      paymentMode: 'partial',
      paymentMethod: 'cash',
      paidAtCheckoutKyat: 5000,
      cashTenderedKyat: 5000,
      lines: [{ productId: 'oil', qtyMilli: 1255 }], // 20000 * 1.255 = 25100
      note: '',
      actorUid: 'u1',
      actorName: 'Cashier',
      effectiveAtMs: parseYangonStartOfDayMs('2026-12-20') + 3600_000,
    });
    assert.equal(sale.invoice.totalKyat, 25100);
    assert.equal(sale.invoice.debtAddedKyat, 20100);
    assert.equal(snap.products.find((p) => p.id === 'oil')!.stockMilli, 3745);

    // Reverse in January 2027 (actual correction date)
    applyReversal(snap, {
      idempotencyKey: 'qa-jan-rev',
      targetType: 'invoice',
      targetId: sale.invoice.id,
      reason: 'ဇန်နဝါရီတွင် ပစ္စည်းပြန်အပ်',
      actorUid: 'u1',
      actorName: 'Owner',
      effectiveAtMs: parseYangonStartOfDayMs('2027-01-05') + 3600_000,
    });
    assert.equal(c.currentDebtKyat, 0);
    assert.equal(snap.products.find((p) => p.id === 'oil')!.stockMilli, 5000, 'Exact thousandth restored');

    const invMap = new Map(snap.invoices.map((i) => [i.id, i]));
    const decStmt = computeCustomerStatement(c, '2026-12', snap.ledgerEvents, invMap, parseYangonStartOfDayMs('2027-01-10'));
    assert.equal(decStmt.closingDebtKyat, 20100, 'December statement stays historically accurate');
    const janStmt = computeCustomerStatement(c, '2027-01', snap.ledgerEvents, invMap, parseYangonStartOfDayMs('2027-01-10'));
    assert.equal(janStmt.openingDebtKyat, 20100);
    assert.equal(janStmt.correctionsTotalKyat, -20100);
    assert.equal(janStmt.closingDebtKyat, 0);

    const janSummary = computeMonthlyAllCustomersSummary(
      snap.customers,
      '2027-01',
      snap.ledgerEvents,
      snap.invoices,
      snap.payments,
      parseYangonStartOfDayMs('2027-01-10')
    );
    assert.equal(janSummary.totals.netSalesKyat, -25100);
    assert.equal(janSummary.totals.checkoutReceiptsKyat, -5000);
    assert.equal(janSummary.totals.closingDebtKyat, 0);
  });

  await test('QA2: Opening balance reversal once-only & paymentMode consistency enforced', () => {
    const snap = makeBaseTestStore();
    const c = applyCreateCustomer(snap, {
      name: '=HYPERLINK("bad")',
      phone: '',
      address: '',
      notes: '',
      actorEmail: 'o@t.com',
    });
    const opn = applyOpeningBalance(snap, {
      idempotencyKey: 'qa-opn-1',
      customerId: c.id,
      amountKyat: 25000,
      effectiveDateKey: '2026-11-30',
      note: '',
      actorUid: 'u1',
      actorName: 'Owner',
    });
    assert.equal(c.openingBalanceEntered, true);
    applyReversal(snap, {
      idempotencyKey: 'qa-rev-opn-1',
      targetType: 'opening_balance',
      targetId: opn.event.id,
      reason: 'မှားထည့်မိ',
      actorUid: 'u1',
      actorName: 'Owner',
    });
    assert.equal(c.currentDebtKyat, 0);
    assert.equal(c.openingBalanceEntered, false);
    assert.throws(() =>
      applyReversal(snap, {
        idempotencyKey: 'qa-rev-opn-2',
        targetType: 'opening_balance',
        targetId: opn.event.id,
        reason: 'ထပ်ဖျက်',
        actorUid: 'u1',
        actorName: 'Owner',
      })
    );

    // paymentMode consistency
    assert.throws(() =>
      applySale(snap, {
        idempotencyKey: 'bad-cash-mode',
        customerId: c.id,
        paymentMode: 'cash',
        paymentMethod: 'cash',
        paidAtCheckoutKyat: 1000,
        cashTenderedKyat: 1000,
        lines: [{ productId: 'rice', qtyMilli: 1000 }],
        note: '',
        actorUid: 'u1',
        actorName: 'Cashier',
      })
    );
    assert.throws(() =>
      applySale(snap, {
        idempotencyKey: 'bad-credit-mode',
        customerId: c.id,
        paymentMode: 'credit',
        paymentMethod: 'cash',
        paidAtCheckoutKyat: 1000,
        cashTenderedKyat: 1000,
        lines: [{ productId: 'rice', qtyMilli: 1000 }],
        note: '',
        actorUid: 'u1',
        actorName: 'Cashier',
      })
    );

    // CSV formula neutralization
    const decSummary = computeMonthlyAllCustomersSummary(
      snap.customers,
      '2026-12',
      snap.ledgerEvents,
      snap.invoices,
      snap.payments,
      parseYangonStartOfDayMs('2026-12-10')
    );
    const csv = generateMonthlySummaryCsv(decSummary, 'ဆိုင်စာရင်း', false);
    assert.ok(csv.includes(`'=HYPERLINK`), 'CSV formula injection neutralized');
  });

  await test('QA3: Server rejects unauthenticated requests to owner CSV export & auth/me', async () => {
    const app = createApp();
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Bad address');
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      const r1 = await fetch(`${baseUrl}/api/health`);
      assert.equal(r1.status, 200);
      const health = (await r1.json()) as { ok: boolean };
      assert.equal(health.ok, true);

      const r2 = await fetch(`${baseUrl}/api/reports/export-csv`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ monthKey: '2026-12' }),
      });
      assert.equal(r2.status, 401, 'Unauthenticated export blocked');

      const r3 = await fetch(`${baseUrl}/api/auth/me`, {
        headers: { Authorization: 'Bearer invalid.token.here' },
      });
      assert.equal(r3.status, 401, 'Forged bearer token rejected');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  await test('PDF Statement: Total customer credit recalculates accurately after partial, full repayment & reversal', () => {
    const snap = createEmptySnapshot('main-store');
    snap.products.push({
      id: 'oil',
      sku: 'OIL-01',
      barcode: '',
      nameMm: 'စားသုံးဆီ',
      categoryId: 'cat-1',
      unit: 'ပိဿာ',
      allowFractional: true,
      priceKyat: 10000,
      stockMilli: 10000,
      lowStockMilli: 1000,
      archived: false,
      searchText: 'oil-01 စားသုံးဆီ',
      createdAtMs: 1,
      updatedAtMs: 1,
    });
    const cust = applyCreateCustomer(snap, {
      name: 'ဦးဘ',
      phone: '09999',
      address: 'အင်းစိန်',
      notes: '',
      actorEmail: 'owner@example.com',
    });

    applyOpeningBalance(snap, {
      idempotencyKey: 'pdf-open',
      customerId: cust.id,
      amountKyat: 50000,
      effectiveDateKey: '2026-11-30',
      note: 'စာအုပ်ဟောင်း',
      actorUid: 'owner',
      actorName: 'Owner',
    });

    const saleRes = applySale(snap, {
      idempotencyKey: 'pdf-sale-1',
      customerId: cust.id,
      paymentMode: 'partial',
      paymentMethod: 'cash',
      paidAtCheckoutKyat: 10000,
      cashTenderedKyat: 10000,
      lines: [{ productId: 'oil', qtyMilli: 3000 }], // 30,000 - 10,000 = 20,000 debt
      note: '',
      actorUid: 'owner',
      actorName: 'Owner',
      effectiveAtMs: parseYangonStartOfDayMs('2026-12-05'),
    });

    const buildInvMap = () => new Map(snap.invoices.map((i) => [i.id, i]));
    const s1 = computeCustomerTotalCreditStatement(
      cust,
      snap.ledgerEvents,
      buildInvMap(),
      parseYangonStartOfDayMs('2026-12-05')
    );
    assert.equal(s1.openingBalanceTotalKyat, 50000);
    assert.equal(s1.newDebtTotalKyat, 20000);
    assert.equal(s1.totalCreditKyat, 70000);
    assert.equal(s1.repaymentsTotalKyat, 0);
    assert.equal(s1.currentBalanceKyat, 70000);

    // Partial repayment of 25,000
    const p1 = applyRepayment(snap, {
      idempotencyKey: 'pdf-pay-1',
      customerId: cust.id,
      amountKyat: 25000,
      method: 'kbzpay',
      reference: 'KBZ-1',
      note: 'တစ်စိတ်တစ်ပိုင်း',
      actorUid: 'owner',
      actorName: 'Owner',
      effectiveAtMs: parseYangonStartOfDayMs('2026-12-10'),
    });
    const s2 = computeCustomerTotalCreditStatement(
      cust,
      snap.ledgerEvents,
      buildInvMap(),
      parseYangonStartOfDayMs('2026-12-10')
    );
    assert.equal(s2.repaymentsTotalKyat, 25000);
    assert.equal(s2.currentBalanceKyat, 45000);
    assert.equal(s2.rows[s2.rows.length - 1].runningBalanceKyat, 45000);

    // Reverse repayment p1 -> balance goes back to 70,000
    applyReversal(snap, {
      idempotencyKey: 'pdf-rev-p1',
      targetType: 'payment',
      targetId: p1.payment.id,
      reason: 'မှားယွင်းထည့်သွင်း',
      actorUid: 'owner',
      actorName: 'Owner',
      effectiveAtMs: parseYangonStartOfDayMs('2026-12-11'),
    });
    const s3 = computeCustomerTotalCreditStatement(
      cust,
      snap.ledgerEvents,
      buildInvMap(),
      parseYangonStartOfDayMs('2026-12-11')
    );
    assert.equal(s3.correctionsTotalKyat, 25000);
    assert.equal(s3.currentBalanceKyat, 70000);
    assert.equal(s3.rows[s3.rows.length - 1].runningBalanceKyat, 70000);

    // Reverse sale -> balance becomes 50,000
    applyReversal(snap, {
      idempotencyKey: 'pdf-rev-s1',
      targetType: 'invoice',
      targetId: saleRes.invoice.id,
      reason: 'ဘောက်ချာပယ်ဖျက်',
      actorUid: 'owner',
      actorName: 'Owner',
      effectiveAtMs: parseYangonStartOfDayMs('2026-12-12'),
    });
    const s4 = computeCustomerTotalCreditStatement(
      cust,
      snap.ledgerEvents,
      buildInvMap(),
      parseYangonStartOfDayMs('2026-12-12')
    );
    assert.equal(s4.correctionsTotalKyat, 5000);
    assert.equal(s4.currentBalanceKyat, 50000);

    // Full remaining repayment -> 0 kyat settled!
    applyRepayment(snap, {
      idempotencyKey: 'pdf-pay-final',
      customerId: cust.id,
      amountKyat: 50000,
      method: 'cash',
      reference: '',
      note: 'အကျေဆပ်',
      actorUid: 'owner',
      actorName: 'Owner',
      effectiveAtMs: parseYangonStartOfDayMs('2026-12-15'),
    });
    const s5 = computeCustomerTotalCreditStatement(
      cust,
      snap.ledgerEvents,
      buildInvMap(),
      parseYangonStartOfDayMs('2026-12-15')
    );
    assert.equal(s5.currentBalanceKyat, 0);
    assert.equal(s5.rows[s5.rows.length - 1].runningBalanceKyat, 0);
  });

  console.log(`\nALL ${passed} TESTS PASSED`);
}

runAll().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
