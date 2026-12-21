import React, { useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Printer,
  Download,
  FileDown,
  Search,
} from 'lucide-react';
import {
  formatDDMMYYYY,
  formatMonthLabelMm,
  getYangonMonthKey,
  shiftMonthKey,
} from '../domain/dates';
import {
  computeCustomerStatement,
  computeMonthlyAllCustomersSummary,
  generateCustomerStatementCsv,
  generateMonthlySummaryCsv,
} from '../domain/ledger';
import { formatKyat, formatQty } from '../domain/money';
import { normalizeDigits } from '../domain/myanmarDigits';
import {
  AuthSession,
  Customer,
  Invoice,
  LEDGER_TYPE_LABELS,
  LedgerEvent,
  MonthlyCustomerStatement,
  Payment,
  StoreSettings,
} from '../domain/types';
import { auth } from '../services/firebase';

interface StatementsViewProps {
  settings: StoreSettings;
  session: AuthSession;
  customers: Customer[];
  ledgerEvents: LedgerEvent[];
  invoices: Invoice[];
  payments: Payment[];
  selectedCustomerId: string | null;
  onSelectCustomerId: (id: string) => void;
  onPrintA4Statement: (statement: MonthlyCustomerStatement) => void;
  onExportCreditPdf: (customer: Customer) => void;
  onReprintInvoice: (invoice: Invoice) => void;
  onReprintPayment: (payment: Payment) => void;
}

function downloadCsvFile(filename: string, csvContent: string) {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function StatementsView({
  settings,
  session,
  customers,
  ledgerEvents,
  invoices,
  payments,
  selectedCustomerId,
  onSelectCustomerId,
  onPrintA4Statement,
  onExportCreditPdf,
  onReprintInvoice,
  onReprintPayment,
}: StatementsViewProps) {
  const [subTab, setSubTab] = useState<'customer' | 'summary'>('customer');
  const [monthKey, setMonthKey] = useState(() => getYangonMonthKey(Date.now()));
  const [expandedRowIds, setExpandedRowIds] = useState<Set<string>>(() => new Set());

  const [summarySearch, setSummarySearch] = useState('');
  const [debtOnly, setDebtOnly] = useState(false);
  const [exportError, setExportError] = useState('');
  const [exporting, setExporting] = useState(false);

  const nowMs = Date.now();
  const isOwner = session.role === 'owner';

  const invoicesById = useMemo(() => {
    const map = new Map<string, Invoice>();
    for (const inv of invoices) map.set(inv.id, inv);
    return map;
  }, [invoices]);

  const paymentsById = useMemo(() => {
    const map = new Map<string, Payment>();
    for (const pay of payments) map.set(pay.id, pay);
    return map;
  }, [payments]);

  const sortedCustomers = useMemo(
    () => [...customers].sort((a, b) => a.code.localeCompare(b.code)),
    [customers]
  );

  const activeCustomer = useMemo(
    () => sortedCustomers.find((c) => c.id === selectedCustomerId) ?? sortedCustomers[0] ?? null,
    [sortedCustomers, selectedCustomerId]
  );

  const statement = useMemo(() => {
    if (!activeCustomer) return null;
    return computeCustomerStatement(activeCustomer, monthKey, ledgerEvents, invoicesById, nowMs);
  }, [activeCustomer, monthKey, ledgerEvents, invoicesById, nowMs]);

  const allSummary = useMemo(() => {
    if (!isOwner) return null;
    return computeMonthlyAllCustomersSummary(
      customers,
      monthKey,
      ledgerEvents,
      invoices,
      payments,
      nowMs
    );
  }, [isOwner, customers, monthKey, ledgerEvents, invoices, payments, nowMs]);

  const filteredSummaryRows = useMemo(() => {
    if (!allSummary) return [];
    const q = normalizeDigits(summarySearch).toLowerCase().trim();
    return allSummary.rows
      .filter((r) => (!debtOnly ? true : r.closingDebtKyat > 0))
      .filter((r) => !q || r.customer.searchText.includes(q) || r.customer.name.toLowerCase().includes(q));
  }, [allSummary, debtOnly, summarySearch]);

  const filteredSummaryTotals = useMemo(() => {
    return filteredSummaryRows.reduce(
      (acc, r) => ({
        opening: acc.opening + r.openingDebtKyat,
        newDebt: acc.newDebt + r.newDebtKyat,
        repayments: acc.repayments + r.repaymentsKyat,
        corrections: acc.corrections + r.correctionsKyat,
        closing: acc.closing + r.closingDebtKyat,
        live: acc.live + r.liveDebtKyat,
      }),
      { opening: 0, newDebt: 0, repayments: 0, corrections: 0, closing: 0, live: 0 }
    );
  }, [filteredSummaryRows]);

  const toggleExpand = (id: string) => {
    setExpandedRowIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleExportSummaryCsv = async () => {
    if (!isOwner || !allSummary) return;
    setExportError('');
    setExporting(true);
    try {
      // In Live mode, prefer server-verified owner CSV export when Express API is reachable.
      // Shared/static hosts (e.g. ais-pre-*) have no /api backend and return 404/HTML.
      if (session.mode === 'live') {
        const freshToken = auth?.currentUser ? await auth.currentUser.getIdToken() : session.idToken;
        if (!freshToken) {
          throw new Error('ဝင်ရောက်ခွင့် သက်တမ်းကုန်နေပါသည်။ ပြန်လည်ဝင်ရောက်ပါ။');
        }
        let csv: string | null = null;
        let serverRejection: string | null = null;
        try {
          const resp = await fetch('/api/reports/export-csv', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${freshToken}`,
            },
            body: JSON.stringify({
              monthKey,
              shopName: settings.shopName,
              debtOnly,
              customers,
              events: ledgerEvents,
              invoices,
              payments,
            }),
          });
          const contentType = resp.headers.get('content-type') || '';
          const isJson = contentType.includes('application/json');
          if (resp.ok && contentType.includes('text/csv')) {
            csv = await resp.text();
          } else if (!resp.ok && isJson && (resp.status === 401 || resp.status === 403 || resp.status === 400)) {
            const data = (await resp.json().catch(() => ({}))) as { error?: string };
            serverRejection = data.error || 'CSV ထုတ်ယူခွင့် မရှိပါ။';
          }
        } catch {
          // Static host fallback below
        }
        if (serverRejection) {
          throw new Error(serverRejection);
        }
        const output = csv ?? generateMonthlySummaryCsv(allSummary, settings.shopName, debtOnly);
        downloadCsvFile(`saing-sayin-${monthKey}${debtOnly ? '-debt' : ''}.csv`, output);
      } else {
        const csv = generateMonthlySummaryCsv(allSummary, settings.shopName, debtOnly);
        downloadCsvFile(`saing-sayin-demo-${monthKey}${debtOnly ? '-debt' : ''}.csv`, csv);
      }
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'CSV ထုတ်ယူရာတွင် အမှားဖြစ်ပေါ်နေပါသည်။');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="max-w-[1440px] mx-auto px-4 lg:px-6 py-5 space-y-5">
      {/* Header & Month Picker */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">လချုပ်စာရင်း</h1>
          <p className="text-xs text-slate-600">
            စာရင်းကြည့်ခြင်းနှင့် ပရင့်ထုတ်ခြင်းသည် မူရင်းဒေတာကို လုံးဝ မပြောင်းလဲစေပါ။
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center bg-white border border-slate-300 rounded-lg overflow-hidden">
            <button
              type="button"
              onClick={() => setMonthKey((m) => shiftMonthKey(m, -1))}
              aria-label="ယခင်လ"
              className="p-2 text-slate-600 hover:bg-slate-100"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <input
              type="month"
              value={monthKey}
              onChange={(e) => {
                if (/^\d{4}-\d{2}$/.test(e.target.value)) setMonthKey(e.target.value);
              }}
              className="px-2 py-1.5 text-sm font-medium text-slate-900 focus:outline-none tabular-nums"
            />
            <button
              type="button"
              onClick={() => setMonthKey((m) => shiftMonthKey(m, 1))}
              aria-label="နောက်လ"
              className="p-2 text-slate-600 hover:bg-slate-100"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {isOwner && (
            <div className="inline-flex gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setSubTab('customer')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
                  subTab === 'customer' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                တစ်ဦးချင်း
              </button>
              <button
                type="button"
                onClick={() => setSubTab('summary')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
                  subTab === 'summary' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                အားလုံး စုစုပေါင်း
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Individual Customer Monthly Statement */}
      {subTab === 'customer' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex-1 max-w-md">
              <label className="block text-xs text-slate-500 mb-1">ဖောက်သည် ရွေးချယ်ရန်</label>
              <select
                value={activeCustomer?.id ?? ''}
                onChange={(e) => onSelectCustomerId(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
              >
                {sortedCustomers.length === 0 ? (
                  <option value="">ဖောက်သည် မရှိသေးပါ</option>
                ) : (
                  sortedCustomers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code} · {c.name} {c.address ? `(${c.address})` : ''}
                    </option>
                  ))
                )}
              </select>
            </div>

            {statement && (
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => onExportCreditPdf(statement.customer)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-teal-700 rounded-lg text-xs font-medium text-teal-800 hover:bg-teal-50 whitespace-nowrap"
                >
                  <FileDown className="w-4 h-4" />
                  စုစုပေါင်း အကြွေး PDF
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadCsvFile(
                      `statement-${statement.customer.code}-${statement.monthKey}.csv`,
                      generateCustomerStatementCsv(statement, settings.shopName)
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-slate-300 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                >
                  <Download className="w-4 h-4" />
                  CSV သိမ်းမည်
                </button>
                <button
                  type="button"
                  onClick={() => onPrintA4Statement(statement)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-teal-700 text-white rounded-lg text-xs font-semibold hover:bg-teal-800 whitespace-nowrap"
                >
                  <Printer className="w-4 h-4" />
                  A4 လချုပ် PDF
                </button>
              </div>
            )}
          </div>

          {!statement ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
              လချုပ်စာရင်း ကြည့်ရန် ဖောက်သည်တစ်ဦးကို ရွေးချယ်ပါ။
            </div>
          ) : (
            <>
              {/* Statement Summary Strip */}
              <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <div className="text-xs text-slate-500">ယခင်လမှ လက်ကျန်</div>
                  <div className="text-lg font-bold text-slate-900 tabular-nums mt-1">
                    {formatKyat(statement.openingDebtKyat)}
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <div className="text-xs text-slate-500">ယခုလ အကြွေးတိုးငွေ</div>
                  <div className="text-lg font-bold text-red-700 tabular-nums mt-1">
                    {formatKyat(statement.newDebtTotalKyat)}
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <div className="text-xs text-slate-500">အကြွေးဆပ်ငွေ</div>
                  <div className="text-lg font-bold text-teal-700 tabular-nums mt-1">
                    {formatKyat(statement.repaymentsTotalKyat)}
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <div className="text-xs text-slate-500">စာရင်းပြင်ဆင်ချက်</div>
                  <div className="text-lg font-bold text-slate-900 tabular-nums mt-1">
                    {formatKyat(statement.correctionsTotalKyat, { showPlus: true })}
                  </div>
                </div>
                <div className="col-span-2 lg:col-span-1 bg-slate-900 text-white rounded-xl p-4">
                  <div className="text-xs text-slate-300">
                    {statement.isCurrentMonth
                      ? `ယနေ့အထိ (${formatDDMMYYYY(statement.asOfDateKey)})`
                      : 'လကုန် ပေးရန်ကျန်ငွေ'}
                  </div>
                  <div className="text-xl font-bold tabular-nums mt-1">
                    {formatKyat(statement.closingDebtKyat)}
                  </div>
                </div>
              </div>

              {/* Distinguish Closing vs Live Debt when viewing past/future months */}
              {!statement.isCurrentMonth && (
                <div className="px-4 py-2.5 bg-slate-100 border border-slate-200 rounded-lg text-xs text-slate-700 flex flex-wrap items-center justify-between gap-2">
                  <span>
                    {formatMonthLabelMm(statement.monthKey)} ({formatDDMMYYYY(statement.asOfDateKey)} အထိ) လကုန်ကျန်ငွေ:{' '}
                    <strong className="tabular-nums">{formatKyat(statement.closingDebtKyat)}</strong>
                  </span>
                  <span>
                    ယနေ့လက်ရှိ ကျန်ငွေ:{' '}
                    <strong className="tabular-nums">{formatKyat(statement.liveDebtKyat)}</strong>
                  </span>
                </div>
              )}

              {/* Chronological Running Balance Ledger */}
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                  <span className="font-semibold text-slate-900 text-sm">
                    {statement.customer.code} · {statement.customer.name} — {formatMonthLabelMm(statement.monthKey)}
                  </span>
                  <span className="tabular-nums">
                    ဝယ်ယူငွေ: {formatKyat(statement.salesTotalKyat)} · ချက်ချင်းပေး: {formatKyat(statement.paidAtCheckoutTotalKyat)} · စုစုပေါင်းငွေဝင်: {formatKyat(statement.totalCashReceivedKyat)}
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <tr>
                        <th className="text-left px-3 py-2.5 font-medium whitespace-nowrap">ရက်စွဲ</th>
                        <th className="text-left px-3 py-2.5 font-medium whitespace-nowrap">ဘောက်ချာ</th>
                        <th className="text-left px-3 py-2.5 font-medium whitespace-nowrap">အမျိုးအစား</th>
                        <th className="text-right px-3 py-2.5 font-medium whitespace-nowrap">ဝယ်ယူငွေ</th>
                        <th className="text-right px-3 py-2.5 font-medium whitespace-nowrap">ချက်ချင်းပေး</th>
                        <th className="text-right px-3 py-2.5 font-medium whitespace-nowrap">အကြွေးတိုး</th>
                        <th className="text-right px-3 py-2.5 font-medium whitespace-nowrap">ဆပ်ငွေ</th>
                        <th className="text-right px-3 py-2.5 font-medium whitespace-nowrap">ပြင်ဆင်ချက်</th>
                        <th className="text-right px-3 py-2.5 font-medium whitespace-nowrap">လက်ကျန်</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      <tr className="bg-slate-50/70 font-semibold">
                        <td className="px-3 py-2.5 text-slate-700" colSpan={8}>
                          ယခင်လမှ လက်ကျန်
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap">
                          {formatKyat(statement.openingDebtKyat)}
                        </td>
                      </tr>

                      {statement.rows.length === 0 ? (
                        <tr>
                          <td colSpan={9} className="px-4 py-8 text-center text-slate-500">
                            ဤလအတွင်း အရောင်းနှင့် ငွေဆပ်မှတ်တမ်း မရှိပါ (ယခင်လက်ကျန်အတိုင်း သယ်ဆောင်ထားပါသည်)။
                          </td>
                        </tr>
                      ) : (
                        statement.rows.map((row) => {
                          const hasItems = row.invoiceLines.length > 0;
                          const isExpanded = expandedRowIds.has(row.event.id);
                          const inv = row.event.type === 'sale_credit' ? invoicesById.get(row.event.sourceId) : undefined;
                          const pay = row.event.type === 'repayment' ? paymentsById.get(row.event.sourceId) : undefined;
                          return (
                            <React.Fragment key={row.event.id}>
                              <tr className={row.isReversedOriginal ? 'opacity-65' : 'hover:bg-slate-50'}>
                                <td className="px-3 py-2.5 tabular-nums whitespace-nowrap">
                                  {formatDDMMYYYY(row.event.effectiveAtMs)}
                                </td>
                                <td className="px-3 py-2.5 font-mono whitespace-nowrap">
                                  <div className="flex items-center gap-1.5">
                                    <span>{row.event.voucherNumber}</span>
                                    {(inv || pay) && (
                                      <button
                                        type="button"
                                        title="မိတ္တူထုတ်ရန်"
                                        onClick={() => (inv ? onReprintInvoice(inv) : pay && onReprintPayment(pay))}
                                        className="text-slate-400 hover:text-teal-700"
                                      >
                                        <Printer className="w-3.5 h-3.5" />
                                      </button>
                                    )}
                                  </div>
                                </td>
                                <td className="px-3 py-2.5 whitespace-nowrap">
                                  {hasItems ? (
                                    <button
                                      type="button"
                                      onClick={() => toggleExpand(row.event.id)}
                                      className="inline-flex items-center gap-1 text-teal-800 hover:underline font-medium"
                                    >
                                      {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                                      {LEDGER_TYPE_LABELS[row.event.type]}
                                      {row.isReversedOriginal ? ' (ပယ်ဖျက်ပြီး)' : ''}
                                    </button>
                                  ) : (
                                    <div>
                                      <span>
                                        {LEDGER_TYPE_LABELS[row.event.type]}
                                        {row.isReversedOriginal ? ' (ပယ်ဖျက်ပြီး)' : ''}
                                      </span>
                                      {row.event.type.startsWith('reversal_') && row.event.note && (
                                        <div className="text-[11px] text-slate-500 font-normal">
                                          {row.event.note}
                                        </div>
                                      )}
                                    </div>
                                  )}
                                </td>
                                <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap">
                                  {row.event.saleTotalKyat !== 0 ? formatKyat(row.event.saleTotalKyat, { omitUnit: true }) : '-'}
                                </td>
                                <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap">
                                  {row.event.paidAtCheckoutKyat !== 0 ? formatKyat(row.event.paidAtCheckoutKyat, { omitUnit: true }) : '-'}
                                </td>
                                <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap text-red-700 font-medium">
                                  {row.event.newDebtKyat !== 0 ? formatKyat(row.event.newDebtKyat, { omitUnit: true }) : '-'}
                                </td>
                                <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap text-teal-700 font-medium">
                                  {row.event.repaymentKyat !== 0 ? formatKyat(row.event.repaymentKyat, { omitUnit: true }) : '-'}
                                </td>
                                <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap">
                                  {row.event.correctionKyat !== 0
                                    ? formatKyat(row.event.correctionKyat, { showPlus: true, omitUnit: true })
                                    : '-'}
                                </td>
                                <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap font-bold text-slate-900">
                                  {formatKyat(row.runningBalanceKyat, { omitUnit: true })}
                                </td>
                              </tr>
                              {hasItems && isExpanded && (
                                <tr className="bg-slate-50/80">
                                  <td colSpan={9} className="px-6 py-2.5">
                                    <div className="space-y-1 text-xs">
                                      {row.invoiceLines.map((line, i) => (
                                        <div key={`${line.productId}-${i}`} className="flex justify-between gap-4 text-slate-700">
                                          <span>
                                            {line.nameMm} · {formatQty(line.qtyMilli, line.unit)} × {formatKyat(line.unitPriceKyat)}
                                          </span>
                                          <span className="tabular-nums font-medium">{formatKyat(line.lineTotalKyat)}</span>
                                        </div>
                                      ))}
                                    </div>
                                  </td>
                                </tr>
                              )}
                            </React.Fragment>
                          );
                        })
                      )}
                    </tbody>
                    <tfoot className="bg-slate-50 border-t-2 border-slate-300 font-bold">
                      <tr>
                        <td className="px-3 py-2.5" colSpan={3}>
                          လချုပ် စုစုပေါင်း
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums">{formatKyat(statement.salesTotalKyat, { omitUnit: true })}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums">{formatKyat(statement.paidAtCheckoutTotalKyat, { omitUnit: true })}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-red-700">{formatKyat(statement.newDebtTotalKyat, { omitUnit: true })}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-teal-700">{formatKyat(statement.repaymentsTotalKyat, { omitUnit: true })}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums">
                          {formatKyat(statement.correctionsTotalKyat, { showPlus: true, omitUnit: true })}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums">{formatKyat(statement.closingDebtKyat, { omitUnit: true })}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* Owner-only Monthly All-Customers Summary & Sales/Cash KPIs */}
      {subTab === 'summary' && isOwner && allSummary && (
        <div className="space-y-4">
          {/* Separated Sales vs Cash Collections vs Receivables */}
          <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">အသားတင်အရောင်း</div>
              <div className="text-lg font-bold text-slate-900 tabular-nums mt-1">
                {formatKyat(allSummary.totals.netSalesKyat)}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">အရောင်းချိန် လက်ခံငွေ</div>
              <div className="text-lg font-bold text-slate-900 tabular-nums mt-1">
                {formatKyat(allSummary.totals.checkoutReceiptsKyat)}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">နောက်ပိုင်း အကြွေးဆပ်ငွေ</div>
              <div className="text-lg font-bold text-teal-700 tabular-nums mt-1">
                {formatKyat(allSummary.totals.laterCollectionsKyat)}
              </div>
              <div className="text-[11px] text-slate-400">အရောင်းအဖြစ် မတွက်ပါ</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">စုစုပေါင်းငွေဝင်</div>
              <div className="text-lg font-bold text-teal-800 tabular-nums mt-1">
                {formatKyat(allSummary.totals.totalCashReceivedKyat)}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">
                {allSummary.isCurrentMonth ? 'ယနေ့အထိ ရရန်ရှိငွေ' : 'လကုန် ရရန်ရှိငွေ'}
              </div>
              <div className="text-lg font-bold text-red-700 tabular-nums mt-1">
                {formatKyat(allSummary.totals.closingDebtKyat)}
              </div>
            </div>
            <div className="bg-slate-900 text-white rounded-xl p-4">
              <div className="text-xs text-slate-300">ယနေ့လက်ရှိ စုစုပေါင်းအကြွေး</div>
              <div className="text-lg font-bold tabular-nums mt-1">
                {formatKyat(allSummary.totals.liveDebtKyat)}
              </div>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="p-3.5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3 flex-1">
                <div className="relative flex-1 min-w-[200px] max-w-sm">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={summarySearch}
                    onChange={(e) => setSummarySearch(e.target.value)}
                    placeholder="ကုဒ်၊ အမည်၊ ဖုန်း၊ ရွာ ဖြင့် ရှာရန်..."
                    className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                </div>
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer whitespace-nowrap">
                  <input
                    type="checkbox"
                    checked={debtOnly}
                    onChange={(e) => setDebtOnly(e.target.checked)}
                    className="rounded border-slate-300 text-teal-700"
                  />
                  အကြွေးကျန်သူများသာ
                </label>
              </div>
              <button
                type="button"
                disabled={exporting}
                onClick={handleExportSummaryCsv}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-teal-700 text-white rounded-lg text-xs font-semibold hover:bg-teal-800 whitespace-nowrap disabled:opacity-50"
              >
                <Download className="w-4 h-4" />
                {exporting ? 'ထုတ်ယူနေပါသည်...' : 'Excel CSV ထုတ်ယူမည်'}
              </button>
            </div>

            {exportError && <p className="px-4 py-2 text-xs text-red-700 bg-red-50">{exportError}</p>}

            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="text-left px-3 py-2.5 font-medium whitespace-nowrap">ကုဒ်</th>
                    <th className="text-left px-3 py-2.5 font-medium">ဖောက်သည်အမည်</th>
                    <th className="text-right px-3 py-2.5 font-medium whitespace-nowrap">ယခင်လလက်ကျန်</th>
                    <th className="text-right px-3 py-2.5 font-medium whitespace-nowrap">အကြွေးတိုး</th>
                    <th className="text-right px-3 py-2.5 font-medium whitespace-nowrap">ဆပ်ငွေ</th>
                    <th className="text-right px-3 py-2.5 font-medium whitespace-nowrap">ပြင်ဆင်ချက်</th>
                    <th className="text-right px-3 py-2.5 font-medium whitespace-nowrap">လကုန်ကျန်ငွေ</th>
                    <th className="text-right px-3 py-2.5 font-medium whitespace-nowrap">ယနေ့လက်ရှိ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredSummaryRows.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-10 text-center text-slate-500">
                        ဖောက်သည်စာရင်း မရှိပါ။
                      </td>
                    </tr>
                  ) : (
                    filteredSummaryRows.map((r) => (
                      <tr
                        key={r.customer.id}
                        onClick={() => {
                          onSelectCustomerId(r.customer.id);
                          setSubTab('customer');
                        }}
                        className="hover:bg-teal-50/50 cursor-pointer"
                      >
                        <td className="px-3 py-2.5 font-mono text-slate-600 whitespace-nowrap">{r.customer.code}</td>
                        <td className="px-3 py-2.5">
                          <div className="font-medium text-slate-900">{r.customer.name}</div>
                          {r.customer.address && <div className="text-[11px] text-slate-500">{r.customer.address}</div>}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap">{formatKyat(r.openingDebtKyat, { omitUnit: true })}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap text-red-700">{formatKyat(r.newDebtKyat, { omitUnit: true })}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap text-teal-700">{formatKyat(r.repaymentsKyat, { omitUnit: true })}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap">
                          {r.correctionsKyat !== 0 ? formatKyat(r.correctionsKyat, { showPlus: true, omitUnit: true }) : '-'}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap font-bold text-slate-900">
                          {formatKyat(r.closingDebtKyat, { omitUnit: true })}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap text-slate-600">
                          {formatKyat(r.liveDebtKyat, { omitUnit: true })}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
                <tfoot className="bg-slate-50 border-t-2 border-slate-300 font-bold">
                  <tr>
                    <td colSpan={2} className="px-3 py-2.5">
                      စုစုပေါင်း ({filteredSummaryRows.length} ဦး)
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{formatKyat(filteredSummaryTotals.opening, { omitUnit: true })}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-red-700">{formatKyat(filteredSummaryTotals.newDebt, { omitUnit: true })}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-teal-700">{formatKyat(filteredSummaryTotals.repayments, { omitUnit: true })}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">
                      {formatKyat(filteredSummaryTotals.corrections, { showPlus: true, omitUnit: true })}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{formatKyat(filteredSummaryTotals.closing, { omitUnit: true })}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{formatKyat(filteredSummaryTotals.live, { omitUnit: true })}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
