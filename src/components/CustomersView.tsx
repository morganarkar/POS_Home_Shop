import React, { useMemo, useState } from 'react';
import { Search, UserPlus, Banknote, FileText, FileDown, Printer, RotateCcw, Edit2, Archive } from 'lucide-react';
import { formatDDMMYYYY, formatYangonDateTime } from '../domain/dates';
import { sortLedgerEvents } from '../domain/ledger';
import { formatKyat } from '../domain/money';
import { normalizeDigits } from '../domain/myanmarDigits';
import {
  Customer,
  Invoice,
  LEDGER_TYPE_LABELS,
  LedgerEvent,
  Payment,
  UserRole,
} from '../domain/types';

interface CustomersViewProps {
  customers: Customer[];
  ledgerEvents: LedgerEvent[];
  invoices: Invoice[];
  payments: Payment[];
  role: UserRole;
  onAddCustomer: () => void;
  onEditCustomer: (customer: Customer) => void;
  onToggleArchive: (customer: Customer) => Promise<void>;
  onCollectRepayment: (customer: Customer) => void;
  onEnterOpeningBalance: (customer: Customer) => void;
  onViewStatement: (customer: Customer) => void;
  onExportCreditPdf: (customer: Customer) => void;
  onStartSaleForCustomer: (customer: Customer) => void;
  onReprintInvoice: (invoice: Invoice) => void;
  onReprintPayment: (payment: Payment) => void;
  onReverse: (targetType: 'invoice' | 'payment' | 'opening_balance', targetId: string, label: string) => void;
}

export function CustomersView({
  customers,
  ledgerEvents,
  invoices,
  payments,
  role,
  onAddCustomer,
  onEditCustomer,
  onToggleArchive,
  onCollectRepayment,
  onEnterOpeningBalance,
  onViewStatement,
  onExportCreditPdf,
  onStartSaleForCustomer,
  onReprintInvoice,
  onReprintPayment,
  onReverse,
}: CustomersViewProps) {
  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'debt' | 'archived'>('all');
  const [selectedId, setSelectedId] = useState<string | null>(customers[0]?.id ?? null);

  const filteredCustomers = useMemo(() => {
    const q = normalizeDigits(search).toLowerCase().trim();
    return customers
      .filter((c) => {
        if (filterMode === 'archived') return c.archived;
        if (c.archived) return false;
        if (filterMode === 'debt') return c.currentDebtKyat > 0;
        return true;
      })
      .filter((c) => !q || c.searchText.includes(q) || c.name.toLowerCase().includes(q))
      .sort((a, b) => a.code.localeCompare(b.code));
  }, [customers, search, filterMode]);

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.id === selectedId) ?? filteredCustomers[0] ?? null,
    [customers, selectedId, filteredCustomers]
  );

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

  const latestActivePaymentByCustomer = useMemo(() => {
    const map = new Map<string, Payment>();
    for (const pay of payments) {
      if (pay.reversed) continue;
      const prev = map.get(pay.customerId);
      if (!prev || pay.effectiveAtMs > prev.effectiveAtMs) {
        map.set(pay.customerId, pay);
      }
    }
    return map;
  }, [payments]);

  const customerHistory = useMemo(() => {
    if (!selectedCustomer) return [];
    const events = sortLedgerEvents(ledgerEvents.filter((e) => e.customerId === selectedCustomer.id));
    const reversedSet = new Set<string>();
    for (const ev of events) {
      if (ev.reversedSourceId) reversedSet.add(ev.reversedSourceId);
    }
    let running = 0;
    return events
      .map((ev) => {
        running += ev.debtDeltaKyat;
        return { event: ev, running, isReversedOriginal: reversedSet.has(ev.sourceId) && !ev.reversedSourceId };
      })
      .reverse();
  }, [selectedCustomer, ledgerEvents]);

  return (
    <div className="max-w-[1440px] mx-auto px-4 lg:px-6 py-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">ဖောက်သည်များ</h1>
          <p className="text-xs text-slate-600">
            အမည်တူ ဖောက်သည်များကို ကုဒ်၊ ဖုန်းနှင့် ရွာ/လိပ်စာဖြင့် သီးခြားခွဲခြားထားပါသည်။
          </p>
        </div>
        <button
          type="button"
          onClick={onAddCustomer}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-teal-700 text-white rounded-lg text-sm font-medium hover:bg-teal-800 whitespace-nowrap"
        >
          <UserPlus className="w-4 h-4" />
          ဖောက်သည်အသစ်
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left List */}
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-3 border-b border-slate-200 space-y-2.5">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="ကုဒ်၊ အမည်၊ ဖုန်း၊ ရွာ ဖြင့် ရှာရန်..."
                className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
            <div className="flex gap-1 p-1 bg-slate-100 rounded-lg">
              {(
                [
                  ['all', 'အားလုံး'],
                  ['debt', 'အကြွေးကျန်'],
                  ['archived', 'သိမ်းဆည်း'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFilterMode(key)}
                  className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors ${
                    filterMode === key ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="max-h-[600px] overflow-y-auto divide-y divide-slate-100">
            {filteredCustomers.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">ဖောက်သည် မတွေ့ပါ။</div>
            ) : (
              filteredCustomers.map((c) => {
                const active = selectedCustomer?.id === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setSelectedId(c.id)}
                    className={`w-full text-left px-4 py-3 flex items-center justify-between gap-3 transition-colors ${
                      active ? 'bg-teal-50/70' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900 truncate">
                        <span className="font-mono text-xs text-slate-500 mr-1.5">{c.code}</span>
                        {c.name}
                        {c.archived && <span className="ml-1.5 text-xs font-normal text-slate-500">(သိမ်းဆည်း)</span>}
                      </div>
                      <div className="text-xs text-slate-500 truncate">
                        {[c.phone, c.address].filter(Boolean).join(' · ') || 'လိပ်စာမထည့်ရသေး'}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className={`text-sm font-bold tabular-nums ${c.currentDebtKyat > 0 ? 'text-red-700' : 'text-slate-600'}`}>
                        {formatKyat(c.currentDebtKyat)}
                      </div>
                      {c.lastPaymentAtMs && (
                        <div className="text-[11px] text-slate-400 tabular-nums">
                          ဆပ်ပြီး {formatDDMMYYYY(c.lastPaymentAtMs)}
                        </div>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* Right Detail Panel */}
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 space-y-5">
          {!selectedCustomer ? (
            <div className="py-16 text-center text-sm text-slate-500">
              အသေးစိတ်ကြည့်ရန် ဖောက်သည်တစ်ဦးကို ရွေးချယ်ပါ။
            </div>
          ) : (
            <>
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-4 border-b border-slate-200">
                <div className="space-y-1">
                  <div className="text-xs font-mono text-slate-500">
                    {selectedCustomer.code}
                    {selectedCustomer.archived ? ' · သိမ်းဆည်းထားသော ဖောက်သည်' : ''}
                  </div>
                  <h2 className="text-xl font-bold text-slate-900">{selectedCustomer.name}</h2>
                  <div className="text-sm text-slate-600">
                    {[selectedCustomer.phone, selectedCustomer.address].filter(Boolean).join(' · ') || 'ဖုန်း/လိပ်စာ မရှိသေးပါ'}
                  </div>
                  {selectedCustomer.notes && (
                    <div className="text-xs text-slate-500 pt-1">မှတ်ချက် - {selectedCustomer.notes}</div>
                  )}
                </div>

                <div className="sm:text-right shrink-0">
                  <div className="text-xs text-slate-500">လက်ရှိ အကြွေးလက်ကျန်</div>
                  <div className={`text-2xl font-bold tabular-nums ${selectedCustomer.currentDebtKyat > 0 ? 'text-red-700' : 'text-slate-900'}`}>
                    {formatKyat(selectedCustomer.currentDebtKyat)}
                  </div>
                  {(() => {
                    const latestPay = latestActivePaymentByCustomer.get(selectedCustomer.id);
                    if (!latestPay) return null;
                    return (
                      <div className="text-xs text-slate-500 tabular-nums mt-0.5">
                        နောက်ဆုံးဆပ်ငွေ - {formatKyat(latestPay.amountKyat)} ({formatDDMMYYYY(latestPay.effectiveAtMs)})
                      </div>
                    );
                  })()}
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex flex-wrap gap-2">
                {selectedCustomer.currentDebtKyat > 0 && (
                  <button
                    type="button"
                    onClick={() => onCollectRepayment(selectedCustomer)}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-teal-700 text-white rounded-lg text-sm font-medium hover:bg-teal-800 whitespace-nowrap"
                  >
                    <Banknote className="w-4 h-4" />
                    အကြွေးဆပ်ငွေ လက်ခံမည်
                  </button>
                )}
                {!selectedCustomer.archived && (
                  <button
                    type="button"
                    onClick={() => onStartSaleForCustomer(selectedCustomer)}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-white border border-slate-300 text-slate-800 rounded-lg text-sm font-medium hover:bg-slate-50 whitespace-nowrap"
                  >
                    အကြွေးရောင်းမည်
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onExportCreditPdf(selectedCustomer)}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-white border border-teal-700 text-teal-800 rounded-lg text-sm font-medium hover:bg-teal-50 whitespace-nowrap"
                >
                  <FileDown className="w-4 h-4" />
                  အကြွေးစာရင်း PDF
                </button>
                <button
                  type="button"
                  onClick={() => onViewStatement(selectedCustomer)}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-white border border-slate-300 text-slate-800 rounded-lg text-sm font-medium hover:bg-slate-50 whitespace-nowrap"
                >
                  <FileText className="w-4 h-4" />
                  လချုပ်စာရင်း
                </button>
                <button
                  type="button"
                  onClick={() => onEditCustomer(selectedCustomer)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 bg-white border border-slate-300 text-slate-700 rounded-lg text-sm hover:bg-slate-50 whitespace-nowrap"
                >
                  <Edit2 className="w-4 h-4" />
                  ပြင်ဆင်
                </button>
                {role === 'owner' && !selectedCustomer.openingBalanceEntered && (
                  <button
                    type="button"
                    onClick={() => onEnterOpeningBalance(selectedCustomer)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2.5 bg-amber-50 border border-amber-300 text-amber-900 rounded-lg text-sm font-medium hover:bg-amber-100 whitespace-nowrap"
                  >
                    အဖွင့်လက်ကျန် ထည့်ရန်
                  </button>
                )}
                {role === 'owner' && (
                  <button
                    type="button"
                    onClick={() => onToggleArchive(selectedCustomer)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2.5 bg-white border border-slate-300 text-slate-600 rounded-lg text-sm hover:bg-slate-50 whitespace-nowrap"
                  >
                    <Archive className="w-4 h-4" />
                    {selectedCustomer.archived ? 'ပြန်ဖွင့်မည်' : 'သိမ်းဆည်းမည်'}
                  </button>
                )}
              </div>

              {/* Complete Transaction History */}
              <div className="space-y-2.5">
                <h3 className="text-sm font-semibold text-slate-900">စာရင်းမှတ်တမ်းအပြည့်အစုံ</h3>
                {customerHistory.length === 0 ? (
                  <div className="py-8 text-center text-sm text-slate-500 border border-dashed border-slate-200 rounded-lg">
                    အရောင်းနှင့် ငွေဆပ်မှတ်တမ်း မရှိသေးပါ။
                  </div>
                ) : (
                  <div className="overflow-x-auto border border-slate-200 rounded-lg">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                        <tr>
                          <th className="text-left px-3 py-2.5 font-medium whitespace-nowrap">ရက်စွဲ</th>
                          <th className="text-left px-3 py-2.5 font-medium whitespace-nowrap">ဘောက်ချာ / အမျိုးအစား</th>
                          <th className="text-right px-3 py-2.5 font-medium whitespace-nowrap">အပြောင်းအလဲ</th>
                          <th className="text-right px-3 py-2.5 font-medium whitespace-nowrap">လက်ကျန်</th>
                          <th className="text-right px-3 py-2.5 font-medium whitespace-nowrap">လုပ်ဆောင်ချက်</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {customerHistory.map(({ event, running, isReversedOriginal }) => {
                          const inv = event.type === 'sale_credit' ? invoicesById.get(event.sourceId) : undefined;
                          const pay = event.type === 'repayment' ? paymentsById.get(event.sourceId) : undefined;
                          const canReverse =
                            role === 'owner' &&
                            !isReversedOriginal &&
                            (event.type === 'sale_credit' || event.type === 'repayment' || event.type === 'opening_balance');

                          return (
                            <tr key={event.id} className={isReversedOriginal ? 'opacity-60' : 'hover:bg-slate-50'}>
                              <td className="px-3 py-2.5 tabular-nums whitespace-nowrap text-slate-600">
                                {formatYangonDateTime(event.effectiveAtMs)}
                              </td>
                              <td className="px-3 py-2.5">
                                <div className="font-mono text-slate-800">{event.voucherNumber}</div>
                                <div className="text-slate-500">
                                  {LEDGER_TYPE_LABELS[event.type]}
                                  {isReversedOriginal ? ' · ပယ်ဖျက်ပြီး' : ''}
                                </div>
                              </td>
                              <td
                                className={`px-3 py-2.5 text-right tabular-nums whitespace-nowrap font-medium ${
                                  event.debtDeltaKyat > 0
                                    ? 'text-red-700'
                                    : event.debtDeltaKyat < 0
                                      ? 'text-teal-700'
                                      : 'text-slate-500'
                                }`}
                              >
                                {event.debtDeltaKyat === 0
                                  ? '0 ကျပ်'
                                  : formatKyat(event.debtDeltaKyat, { showPlus: true })}
                              </td>
                              <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap font-semibold text-slate-900">
                                {formatKyat(running)}
                              </td>
                              <td className="px-3 py-2.5 text-right whitespace-nowrap space-x-1.5">
                                {inv && (
                                  <button
                                    type="button"
                                    onClick={() => onReprintInvoice(inv)}
                                    title="ဘောက်ချာ မိတ္တူထုတ်ရန်"
                                    className="inline-flex items-center gap-1 px-2 py-1 border border-slate-200 rounded text-slate-700 hover:bg-slate-100"
                                  >
                                    <Printer className="w-3.5 h-3.5" />
                                    မိတ္တူ
                                  </button>
                                )}
                                {pay && (
                                  <button
                                    type="button"
                                    onClick={() => onReprintPayment(pay)}
                                    title="ငွေလက်ခံ မိတ္တူထုတ်ရန်"
                                    className="inline-flex items-center gap-1 px-2 py-1 border border-slate-200 rounded text-slate-700 hover:bg-slate-100"
                                  >
                                    <Printer className="w-3.5 h-3.5" />
                                    မိတ္တူ
                                  </button>
                                )}
                                {canReverse && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onReverse(
                                        event.type === 'sale_credit'
                                          ? 'invoice'
                                          : event.type === 'repayment'
                                            ? 'payment'
                                            : 'opening_balance',
                                        event.sourceId,
                                        `${LEDGER_TYPE_LABELS[event.type]} · ${event.voucherNumber}`
                                      )
                                    }
                                    className="inline-flex items-center gap-1 px-2 py-1 border border-red-200 rounded text-red-700 hover:bg-red-50"
                                  >
                                    <RotateCcw className="w-3.5 h-3.5" />
                                    ပယ်ဖျက်
                                  </button>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
