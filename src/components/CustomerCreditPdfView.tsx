import { formatDDMMYYYY, formatYangonDateTime } from '../domain/dates';
import { formatKyat, formatQty } from '../domain/money';
import {
  CustomerCreditSummaryStatement,
  LEDGER_TYPE_LABELS,
  StoreSettings,
} from '../domain/types';

interface Props {
  settings: StoreSettings;
  statement: CustomerCreditSummaryStatement;
}

export function CustomerCreditPdfContent({ settings, statement }: Props) {
  const { customer } = statement;
  const isSettled = statement.currentBalanceKyat === 0;

  return (
    <div className="bg-white text-slate-900 font-sans">
      {/* Header */}
      <div className="flex items-start justify-between border-b-2 border-slate-900 pb-3 mb-4 gap-4">
        <div>
          <h1 className="text-xl font-bold">{settings.shopName}</h1>
          {settings.address && <p className="text-xs text-slate-700">{settings.address}</p>}
          {settings.phone && (
            <p className="text-xs text-slate-700 tabular-nums">ဖုန်း - {settings.phone}</p>
          )}
        </div>
        <div className="text-right">
          <div className="text-base font-bold">ဖောက်သည် အကြွေးစာရင်းရှင်းတမ်း</div>
          <div className="text-xs text-slate-700 tabular-nums">
            ထုတ်ယူသည့်အချိန် - {formatYangonDateTime(statement.asOfMs)}
          </div>
          <div className="text-[11px] text-slate-500 tabular-nums">
            ({formatDDMMYYYY(statement.asOfDateKey)} အထိ စုစုပေါင်းစာရင်း)
          </div>
        </div>
      </div>

      {/* Customer Info + Live Balance Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4 text-xs border-b border-slate-300 pb-4">
        <div className="space-y-1">
          <div>
            <span className="text-slate-500">ဖောက်သည်ကုဒ် - </span>
            <span className="font-mono font-semibold">{customer.code}</span>
          </div>
          <div>
            <span className="text-slate-500">အမည် - </span>
            <span className="font-semibold text-sm">{customer.name}</span>
          </div>
          {customer.phone && (
            <div>
              <span className="text-slate-500">ဖုန်း - </span>
              <span className="tabular-nums">{customer.phone}</span>
            </div>
          )}
          {customer.address && (
            <div>
              <span className="text-slate-500">လိပ်စာ/ရွာ - </span>
              <span>{customer.address}</span>
            </div>
          )}
          {customer.notes && (
            <div>
              <span className="text-slate-500">မှတ်ချက် - </span>
              <span>{customer.notes}</span>
            </div>
          )}
        </div>

        <div className="space-y-1.5 sm:text-right">
          {statement.openingBalanceTotalKyat !== 0 && (
            <div className="flex justify-between sm:justify-end gap-4">
              <span className="text-slate-500">ယခင်စာရင်းအဖွင့်</span>
              <span className="font-medium tabular-nums w-32 text-right">
                {formatKyat(statement.openingBalanceTotalKyat)}
              </span>
            </div>
          )}
          <div className="flex justify-between sm:justify-end gap-4">
            <span className="text-slate-500">အကြွေးတိုးငွေ စုစုပေါင်း</span>
            <span className="font-medium tabular-nums w-32 text-right">
              {formatKyat(statement.newDebtTotalKyat)}
            </span>
          </div>
          <div className="flex justify-between sm:justify-end gap-4">
            <span className="text-slate-500">စုစုပေါင်း အကြွေး</span>
            <span className="font-semibold tabular-nums w-32 text-right">
              {formatKyat(statement.totalCreditKyat)}
            </span>
          </div>
          <div className="flex justify-between sm:justify-end gap-4 text-teal-800">
            <span>ဆပ်ပြီးငွေ စုစုပေါင်း</span>
            <span className="font-semibold tabular-nums w-32 text-right">
              - {formatKyat(statement.repaymentsTotalKyat)}
            </span>
          </div>
          {statement.correctionsTotalKyat !== 0 && (
            <div className="flex justify-between sm:justify-end gap-4 text-slate-700">
              <span>စာရင်းပြင်ဆင်ချက်</span>
              <span className="font-medium tabular-nums w-32 text-right">
                {formatKyat(statement.correctionsTotalKyat, { showPlus: true })}
              </span>
            </div>
          )}
          <div
            className={`flex justify-between sm:justify-end gap-4 pt-2 border-t-2 border-slate-900 font-bold text-sm ${
              isSettled ? 'text-teal-800' : 'text-red-800'
            }`}
          >
            <span>{isSettled ? 'အကြွေးကျေပြီး' : 'ယခု ပေးရန်ကျန်ငွေ'}</span>
            <span className="tabular-nums w-32 text-right">
              {formatKyat(statement.currentBalanceKyat)}
            </span>
          </div>
        </div>
      </div>

      {/* Transaction History with Running Balance */}
      <table className="print-table w-full text-[10px]">
        <thead>
          <tr>
            <th className="text-left whitespace-nowrap">ရက်စွဲ</th>
            <th className="text-left whitespace-nowrap">ဘောက်ချာ</th>
            <th className="text-left">အမျိုးအစား / ပစ္စည်းအသေးစိတ်</th>
            <th className="text-right whitespace-nowrap">အကြွေးတိုး</th>
            <th className="text-right whitespace-nowrap">ဆပ်ငွေ</th>
            <th className="text-right whitespace-nowrap">ပြင်ဆင်ချက်</th>
            <th className="text-right whitespace-nowrap">လက်ကျန်</th>
          </tr>
        </thead>
        <tbody>
          {statement.rows.length === 0 ? (
            <tr>
              <td colSpan={7} className="text-center py-6 text-slate-500">
                အကြွေးနှင့် ငွေဆပ်မှတ်တမ်း မရှိသေးပါ။
              </td>
            </tr>
          ) : (
            statement.rows.map((row) => {
              const ev = row.event;
              const creditIncrease =
                ev.type === 'opening_balance' ? ev.debtDeltaKyat : ev.newDebtKyat;
              return (
                <tr key={ev.id} className={row.isReversedOriginal ? 'opacity-65' : ''}>
                  <td className="tabular-nums whitespace-nowrap">
                    {formatDDMMYYYY(ev.effectiveAtMs)}
                  </td>
                  <td className="font-mono whitespace-nowrap">{ev.voucherNumber}</td>
                  <td>
                    <div className="font-medium">
                      {LEDGER_TYPE_LABELS[ev.type]}
                      {row.isReversedOriginal ? ' (ပယ်ဖျက်ပြီး)' : ''}
                    </div>
                    {ev.type.startsWith('reversal_') && ev.note && (
                      <div className="text-[9px] text-slate-600">အကြောင်းရင်း - {ev.note}</div>
                    )}
                    {ev.type === 'repayment' && ev.note && (
                      <div className="text-[9px] text-slate-600">မှတ်ချက် - {ev.note}</div>
                    )}
                    {ev.type === 'opening_balance' && ev.note && (
                      <div className="text-[9px] text-slate-600">မှတ်ချက် - {ev.note}</div>
                    )}
                    {row.invoiceLines.length > 0 && (
                      <div className="mt-0.5 space-y-0.5 text-[9px] text-slate-700">
                        {row.invoiceLines.map((line, i) => (
                          <div key={`${line.productId}-${i}`} className="flex justify-between gap-2">
                            <span>
                              {line.nameMm} · {formatQty(line.qtyMilli, line.unit)} ×{' '}
                              {formatKyat(line.unitPriceKyat, { omitUnit: true })}
                            </span>
                            <span className="tabular-nums whitespace-nowrap">
                              {formatKyat(line.lineTotalKyat, { omitUnit: true })}
                            </span>
                          </div>
                        ))}
                        {ev.paidAtCheckoutKyat > 0 && (
                          <div className="text-[9px] text-teal-800">
                            (ဘောက်ချာတွင် ချက်ချင်းပေးငွေ -{' '}
                            {formatKyat(ev.paidAtCheckoutKyat)})
                          </div>
                        )}
                      </div>
                    )}
                  </td>
                  <td className="text-right tabular-nums whitespace-nowrap">
                    {creditIncrease !== 0 ? formatKyat(creditIncrease, { omitUnit: true }) : '-'}
                  </td>
                  <td className="text-right tabular-nums whitespace-nowrap text-teal-800">
                    {ev.repaymentKyat !== 0
                      ? formatKyat(ev.repaymentKyat, { omitUnit: true })
                      : '-'}
                  </td>
                  <td className="text-right tabular-nums whitespace-nowrap">
                    {ev.correctionKyat !== 0
                      ? formatKyat(ev.correctionKyat, { showPlus: true, omitUnit: true })
                      : '-'}
                  </td>
                  <td className="text-right tabular-nums font-semibold whitespace-nowrap">
                    {formatKyat(row.runningBalanceKyat, { omitUnit: true })}
                  </td>
                </tr>
              );
            })
          )}
        </tbody>
        <tfoot>
          <tr className="font-bold border-t border-slate-900">
            <td colSpan={3}>စုစုပေါင်း</td>
            <td className="text-right tabular-nums">
              {formatKyat(statement.totalCreditKyat, { omitUnit: true })}
            </td>
            <td className="text-right tabular-nums text-teal-800">
              {formatKyat(statement.repaymentsTotalKyat, { omitUnit: true })}
            </td>
            <td className="text-right tabular-nums">
              {statement.correctionsTotalKyat !== 0
                ? formatKyat(statement.correctionsTotalKyat, { showPlus: true, omitUnit: true })
                : '-'}
            </td>
            <td className="text-right tabular-nums">
              {formatKyat(statement.currentBalanceKyat, { omitUnit: true })}
            </td>
          </tr>
        </tfoot>
      </table>

      <div className="mt-4 text-[10px] text-slate-600 leading-relaxed">
        * အကြွေးဆပ်ငွေ ပေးသွင်းပြီးတိုင်း ဤရှင်းတမ်းရှိ လက်ကျန်ငွေသည် အလိုအလျောက် ပြောင်းလဲတွက်ချက်ပေးပါသည်။
      </div>

      {/* Signatures */}
      <div className="grid grid-cols-2 gap-12 mt-12 text-xs text-center">
        <div>
          <div className="border-t border-slate-400 pt-2">ဆိုင်ပိုင်ရှင် / စာရင်းကိုင် လက်မှတ်</div>
        </div>
        <div>
          <div className="border-t border-slate-400 pt-2">ဖောက်သည် စစ်ဆေးလက်ခံ လက်မှတ်</div>
        </div>
      </div>
    </div>
  );
}
