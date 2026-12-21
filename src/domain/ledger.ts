import { getYangonDateKey, getYangonMonthKey, getYangonMonthRange } from './dates';
import {
  Customer,
  CustomerCreditSummaryStatement,
  CustomerMonthRow,
  Invoice,
  LEDGER_TYPE_LABELS,
  LedgerEvent,
  MonthlyAllCustomersSummary,
  MonthlyCustomerStatement,
  MonthlySummaryTotals,
  Payment,
  StatementRow,
} from './types';
import { formatDDMMYYYY } from './dates';
import { milliToPlainString } from './myanmarDigits';

/**
 * Deterministic stable ordering for append-only ledger events:
 * 1) effectiveAtMs ascending
 * 2) sequenceNumber ascending
 * 3) id ascending (final tiebreaker)
 */
export function sortLedgerEvents(events: ReadonlyArray<LedgerEvent>): LedgerEvent[] {
  return [...events].sort((a, b) => {
    if (a.effectiveAtMs !== b.effectiveAtMs) return a.effectiveAtMs - b.effectiveAtMs;
    if (a.sequenceNumber !== b.sequenceNumber) return a.sequenceNumber - b.sequenceNumber;
    return a.id.localeCompare(b.id);
  });
}

/**
 * Computes a customer's monthly credit statement purely from append-only ledger events.
 * Viewing, printing, or exporting NEVER mutates data.
 * Opening = sum of signed debtDeltaKyat strictly before month start (Asia/Yangon midnight).
 * Closing = opening + newDebt - repayments + signed corrections within [startMs, endMs).
 * Carry-forward across December -> January and inactive months happens automatically.
 */
export function computeCustomerStatement(
  customer: Customer,
  monthKey: string,
  allCustomerEvents: ReadonlyArray<LedgerEvent>,
  invoicesById: ReadonlyMap<string, Invoice>,
  nowMs: number = Date.now()
): MonthlyCustomerStatement {
  const { startMs, endMs } = getYangonMonthRange(monthKey);
  const currentMonthKey = getYangonMonthKey(nowMs);
  const isCurrentMonth = monthKey === currentMonthKey;
  const asOfDateKey = isCurrentMonth
    ? getYangonDateKey(nowMs)
    : getYangonDateKey(endMs - 1);

  const sorted = sortLedgerEvents(
    allCustomerEvents.filter((ev) => ev.customerId === customer.id)
  );

  // Collect IDs of reversed original events for visual labeling (does not alter math)
  const reversedSourceIds = new Set<string>();
  for (const ev of sorted) {
    if (ev.reversedSourceId) {
      reversedSourceIds.add(ev.reversedSourceId);
    }
  }

  let openingDebtKyat = 0;
  let liveDebtKyat = 0;
  let salesTotalKyat = 0;
  let paidAtCheckoutTotalKyat = 0;
  let newDebtTotalKyat = 0;
  let repaymentsTotalKyat = 0;
  let correctionsTotalKyat = 0;

  const rows: StatementRow[] = [];
  let running = 0;

  for (const ev of sorted) {
    liveDebtKyat += ev.debtDeltaKyat;

    if (ev.effectiveAtMs < startMs) {
      openingDebtKyat += ev.debtDeltaKyat;
      running = openingDebtKyat;
      continue;
    }

    if (ev.effectiveAtMs >= endMs) {
      continue;
    }

    // Event is inside [startMs, endMs)
    running += ev.debtDeltaKyat;
    salesTotalKyat += ev.saleTotalKyat;
    paidAtCheckoutTotalKyat += ev.paidAtCheckoutKyat;
    newDebtTotalKyat += ev.newDebtKyat;
    repaymentsTotalKyat += ev.repaymentKyat;
    correctionsTotalKyat += ev.correctionKyat;

    const invoice =
      ev.type === 'sale_credit' || ev.type === 'reversal_sale'
        ? invoicesById.get(ev.type === 'reversal_sale' && ev.reversedSourceId ? ev.reversedSourceId : ev.sourceId)
        : undefined;

    rows.push({
      event: ev,
      runningBalanceKyat: running,
      invoiceLines: invoice ? invoice.lines : [],
      isReversedOriginal: reversedSourceIds.has(ev.sourceId) && !ev.reversedSourceId,
    });
  }

  const closingDebtKyat =
    openingDebtKyat + newDebtTotalKyat - repaymentsTotalKyat + correctionsTotalKyat;

  return {
    customer,
    monthKey,
    isCurrentMonth,
    asOfDateKey,
    openingDebtKyat,
    salesTotalKyat,
    paidAtCheckoutTotalKyat,
    newDebtTotalKyat,
    repaymentsTotalKyat,
    correctionsTotalKyat,
    totalCashReceivedKyat: paidAtCheckoutTotalKyat + repaymentsTotalKyat,
    closingDebtKyat,
    liveDebtKyat,
    rows,
  };
}

/**
 * Computes a customer's complete lifetime credit summary statement purely from append-only ledger events.
 * Automatically reflects every new credit sale, partial payment, full repayment, and owner reversal.
 */
export function computeCustomerTotalCreditStatement(
  customer: Customer,
  allCustomerEvents: ReadonlyArray<LedgerEvent>,
  invoicesById: ReadonlyMap<string, Invoice>,
  nowMs: number = Date.now()
): CustomerCreditSummaryStatement {
  const sorted = sortLedgerEvents(
    allCustomerEvents.filter((ev) => ev.customerId === customer.id)
  );

  const reversedSourceIds = new Set<string>();
  for (const ev of sorted) {
    if (ev.reversedSourceId) {
      reversedSourceIds.add(ev.reversedSourceId);
    }
  }

  let openingBalanceTotalKyat = 0;
  let salesTotalKyat = 0;
  let paidAtCheckoutTotalKyat = 0;
  let newDebtTotalKyat = 0;
  let repaymentsTotalKyat = 0;
  let correctionsTotalKyat = 0;
  let running = 0;
  const rows: StatementRow[] = [];

  for (const ev of sorted) {
    running += ev.debtDeltaKyat;

    if (ev.type === 'opening_balance') {
      openingBalanceTotalKyat += ev.debtDeltaKyat;
    } else {
      salesTotalKyat += ev.saleTotalKyat;
      paidAtCheckoutTotalKyat += ev.paidAtCheckoutKyat;
      newDebtTotalKyat += ev.newDebtKyat;
      repaymentsTotalKyat += ev.repaymentKyat;
      correctionsTotalKyat += ev.correctionKyat;
    }

    const invoice =
      ev.type === 'sale_credit' || ev.type === 'reversal_sale'
        ? invoicesById.get(
            ev.type === 'reversal_sale' && ev.reversedSourceId ? ev.reversedSourceId : ev.sourceId
          )
        : undefined;

    rows.push({
      event: ev,
      runningBalanceKyat: running,
      invoiceLines: invoice ? invoice.lines : [],
      isReversedOriginal: reversedSourceIds.has(ev.sourceId) && !ev.reversedSourceId,
    });
  }

  const totalCreditKyat = openingBalanceTotalKyat + newDebtTotalKyat;
  const currentBalanceKyat = totalCreditKyat - repaymentsTotalKyat + correctionsTotalKyat;

  return {
    customer,
    asOfMs: nowMs,
    asOfDateKey: getYangonDateKey(nowMs),
    openingBalanceTotalKyat,
    salesTotalKyat,
    paidAtCheckoutTotalKyat,
    newDebtTotalKyat,
    totalCreditKyat,
    repaymentsTotalKyat,
    correctionsTotalKyat,
    currentBalanceKyat,
    rows,
  };
}

/**
 * Computes the owner-only monthly summary across all customers PLUS store-wide cash & sales KPIs.
 * Crucially:
 * - Net sales include BOTH anonymous cash sales AND customer-linked sales (minus reversed sales in that month).
 * - Debt repayments are NEVER counted as sales.
 * - Selected month closing debt is strictly distinguished from today's live debt.
 */
export function computeMonthlyAllCustomersSummary(
  customers: ReadonlyArray<Customer>,
  monthKey: string,
  allEvents: ReadonlyArray<LedgerEvent>,
  allInvoices: ReadonlyArray<Invoice>,
  allPayments: ReadonlyArray<Payment>,
  nowMs: number = Date.now()
): MonthlyAllCustomersSummary {
  const { startMs, endMs } = getYangonMonthRange(monthKey);
  const currentMonthKey = getYangonMonthKey(nowMs);
  const isCurrentMonth = monthKey === currentMonthKey;
  const asOfDateKey = isCurrentMonth
    ? getYangonDateKey(nowMs)
    : getYangonDateKey(endMs - 1);

  const sortedEvents = sortLedgerEvents(allEvents);
  const eventsByCustomer = new Map<string, LedgerEvent[]>();
  for (const ev of sortedEvents) {
    const arr = eventsByCustomer.get(ev.customerId);
    if (arr) {
      arr.push(ev);
    } else {
      eventsByCustomer.set(ev.customerId, [ev]);
    }
  }

  const rows: CustomerMonthRow[] = [];
  let sumOpening = 0;
  let sumNewDebt = 0;
  let sumRepayments = 0;
  let sumCorrections = 0;
  let sumClosing = 0;
  let sumLive = 0;

  const sortedCustomers = [...customers].sort((a, b) => a.code.localeCompare(b.code));
  for (const customer of sortedCustomers) {
    const cEvents = eventsByCustomer.get(customer.id) ?? [];
    let opening = 0;
    let newDebt = 0;
    let repayments = 0;
    let corrections = 0;
    let live = 0;
    let hadActivity = false;

    for (const ev of cEvents) {
      live += ev.debtDeltaKyat;
      if (ev.effectiveAtMs < startMs) {
        opening += ev.debtDeltaKyat;
      } else if (ev.effectiveAtMs < endMs) {
        hadActivity = true;
        newDebt += ev.newDebtKyat;
        repayments += ev.repaymentKyat;
        corrections += ev.correctionKyat;
      }
    }

    const closing = opening + newDebt - repayments + corrections;
    sumOpening += opening;
    sumNewDebt += newDebt;
    sumRepayments += repayments;
    sumCorrections += corrections;
    sumClosing += closing;
    sumLive += live;

    rows.push({
      customer,
      openingDebtKyat: opening,
      newDebtKyat: newDebt,
      repaymentsKyat: repayments,
      correctionsKyat: corrections,
      closingDebtKyat: closing,
      liveDebtKyat: live,
      hadActivity,
    });
  }

  // Store-wide Net Sales & Cash Received (includes anonymous cash sales!)
  let netSalesKyat = 0;
  let checkoutReceiptsKyat = 0;
  for (const inv of allInvoices) {
    if (inv.effectiveAtMs >= startMs && inv.effectiveAtMs < endMs) {
      netSalesKyat += inv.totalKyat;
      checkoutReceiptsKyat += inv.paidAtCheckoutKyat;
    }
    if (inv.reversed && inv.reversedAtMs !== null && inv.reversedAtMs >= startMs && inv.reversedAtMs < endMs) {
      netSalesKyat -= inv.totalKyat;
      checkoutReceiptsKyat -= inv.paidAtCheckoutKyat;
    }
  }

  let laterCollectionsKyat = 0;
  for (const pay of allPayments) {
    if (pay.effectiveAtMs >= startMs && pay.effectiveAtMs < endMs) {
      laterCollectionsKyat += pay.amountKyat;
    }
    if (pay.reversed && pay.reversedAtMs !== null && pay.reversedAtMs >= startMs && pay.reversedAtMs < endMs) {
      laterCollectionsKyat -= pay.amountKyat;
    }
  }

  const totals: MonthlySummaryTotals = {
    openingDebtKyat: sumOpening,
    newDebtKyat: sumNewDebt,
    repaymentsKyat: sumRepayments,
    correctionsKyat: sumCorrections,
    closingDebtKyat: sumClosing,
    liveDebtKyat: sumLive,
    netSalesKyat,
    checkoutReceiptsKyat,
    laterCollectionsKyat,
    totalCashReceivedKyat: checkoutReceiptsKyat + laterCollectionsKyat,
  };

  return {
    monthKey,
    isCurrentMonth,
    asOfDateKey,
    rows,
    totals,
  };
}

/** Neutralizes CSV formula injection for Excel compatibility. */
function escapeCsvCell(value: string | number): string {
  let str = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/** Generates Excel-compatible UTF-8 with BOM CSV for the monthly all-customers report. */
export function generateMonthlySummaryCsv(
  summary: MonthlyAllCustomersSummary,
  shopName: string,
  debtOnly: boolean
): string {
  const rowsToExport = debtOnly
    ? summary.rows.filter((r) => r.closingDebtKyat > 0)
    : summary.rows;

  const lines: string[] = [];
  lines.push([escapeCsvCell(`ဆိုင်အမည်`), escapeCsvCell(shopName)].join(','));
  lines.push([escapeCsvCell(`လ`), escapeCsvCell(summary.monthKey)].join(','));
  lines.push([escapeCsvCell(`စာရင်းရက်စွဲ`), escapeCsvCell(formatDDMMYYYY(summary.asOfDateKey))].join(','));
  lines.push('');

  lines.push(
    [
      'ကုဒ်',
      'ဖောက်သည်အမည်',
      'ဖုန်း',
      'ရွာ/လိပ်စာ',
      'ယခင်လမှ လက်ကျန် (ကျပ်)',
      'ယခုလ အကြွေးတိုးငွေ (ကျပ်)',
      'အကြွေးဆပ်ငွေ (ကျပ်)',
      'စာရင်းပြင်ဆင်ချက် (ကျပ်)',
      'လကုန် ပေးရန်ကျန်ငွေ (ကျပ်)',
      'ယနေ့လက်ရှိ ကျန်ငွေ (ကျပ်)',
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  let sumOpen = 0;
  let sumNew = 0;
  let sumRepay = 0;
  let sumCorr = 0;
  let sumClose = 0;
  let sumLive = 0;

  for (const r of rowsToExport) {
    sumOpen += r.openingDebtKyat;
    sumNew += r.newDebtKyat;
    sumRepay += r.repaymentsKyat;
    sumCorr += r.correctionsKyat;
    sumClose += r.closingDebtKyat;
    sumLive += r.liveDebtKyat;
    lines.push(
      [
        r.customer.code,
        r.customer.name,
        r.customer.phone,
        r.customer.address,
        r.openingDebtKyat,
        r.newDebtKyat,
        r.repaymentsKyat,
        r.correctionsKyat,
        r.closingDebtKyat,
        r.liveDebtKyat,
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  lines.push(
    [
      'စုစုပေါင်း',
      '',
      '',
      '',
      sumOpen,
      sumNew,
      sumRepay,
      sumCorr,
      sumClose,
      sumLive,
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  // Prefix UTF-8 BOM so Excel displays Burmese Unicode cleanly.
  return `\uFEFF${lines.join('\r\n')}`;
}

/** Generates a single customer's monthly statement CSV (UTF-8 BOM). */
export function generateCustomerStatementCsv(
  statement: MonthlyCustomerStatement,
  shopName: string
): string {
  const lines: string[] = [];
  lines.push([escapeCsvCell('ဆိုင်အမည်'), escapeCsvCell(shopName)].join(','));
  lines.push([escapeCsvCell('ဖောက်သည်'), escapeCsvCell(`${statement.customer.code} - ${statement.customer.name}`)].join(','));
  lines.push([escapeCsvCell('လ'), escapeCsvCell(statement.monthKey)].join(','));
  lines.push([escapeCsvCell('ယခင်လမှ လက်ကျန်'), escapeCsvCell(statement.openingDebtKyat)].join(','));
  lines.push('');

  lines.push(
    [
      'ရက်စွဲ',
      'ဘောက်ချာနံပါတ်',
      'အမျိုးအစား',
      'ဝယ်ယူငွေ',
      'ချက်ချင်းပေးငွေ',
      'အကြွေးတိုးငွေ',
      'အကြွေးဆပ်ငွေ',
      'ပြင်ဆင်ချက်',
      'လက်ကျန်',
      'ပစ္စည်းအသေးစိတ်',
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  for (const row of statement.rows) {
    const itemsText = row.invoiceLines
      .map((l) => `${l.nameMm} ${milliToPlainString(l.qtyMilli)}${l.unit}x${l.unitPriceKyat}=${l.lineTotalKyat}`)
      .join('; ');
    lines.push(
      [
        formatDDMMYYYY(row.event.effectiveAtMs),
        row.event.voucherNumber,
        LEDGER_TYPE_LABELS[row.event.type],
        row.event.saleTotalKyat,
        row.event.paidAtCheckoutKyat,
        row.event.newDebtKyat,
        row.event.repaymentKyat,
        row.event.correctionKyat,
        row.runningBalanceKyat,
        itemsText,
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  lines.push('');
  lines.push([escapeCsvCell('လကုန် ပေးရန်ကျန်ငွေ'), escapeCsvCell(statement.closingDebtKyat)].join(','));
  return `\uFEFF${lines.join('\r\n')}`;
}
