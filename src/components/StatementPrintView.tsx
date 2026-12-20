import { formatDDMMYYYY, formatMonthLabelMm } from '../domain/dates';
import { formatKyat, formatQty } from '../domain/money';
import { LEDGER_TYPE_LABELS, MonthlyCustomerStatement, StoreSettings } from '../domain/types';

interface Props {
  settings: StoreSettings;
  statement: MonthlyCustomerStatement;
}

export function StatementPrintContent({ settings, statement }: Props) {
  const { customer } = statement;
  return (
    <div className="bg-white text-slate-900 font-sans">
      <div className="flex items-start justify-between border-b-2 border-slate-900 pb-3 mb-4 gap-4">
        <div>
          <h1 className="text-xl font-bold">{settings.shopName}</h1>
          {settings.address && <p className="text-xs text-slate-700">{settings.address}</p>}
          {settings.phone && <p className="text-xs text-slate-700 tabular-nums">ဖုန်း - {settings.phone}</p>}
        </div>
        <div className="text-right">
          <div className="text-base font-bold">လချုပ် အကြွေးစာရင်းရှင်းတမ်း</div>
          <div className="text-xs text-slate-700">
            {formatMonthLabelMm(statement.monthKey)}{' '}
            {statement.isCurrentMonth ? `(ယနေ့အထိ - ${formatDDMMYYYY(statement.asOfDateKey)})` : `(${formatDDMMYYYY(statement.asOfDateKey)} အထိ)`}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 mb-4 text-xs border-b border-slate-300 pb-3">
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
        </div>
        <div className="space-y-1 text-right">
          <div className="flex justify-end gap-4">
            <span className="text-slate-500">ယခင်လမှ လက်ကျန်</span>
            <span className="font-medium tabular-nums w-28">{formatKyat(statement.openingDebtKyat)}</span>
          </div>
          <div className="flex justify-end gap-4">
            <span className="text-slate-500">ယခုလ အကြွေးတိုးငွေ</span>
            <span className="font-medium tabular-nums w-28">{formatKyat(statement.newDebtTotalKyat)}</span>
          </div>
          <div className="flex justify-end gap-4">
            <span className="text-slate-500">အကြွေးဆပ်ငွေ</span>
            <span className="font-medium tabular-nums w-28">{formatKyat(statement.repaymentsTotalKyat)}</span>
          </div>
          {statement.correctionsTotalKyat !== 0 && (
            <div className="flex justify-end gap-4">
              <span className="text-slate-500">စာရင်းပြင်ဆင်ချက်</span>
              <span className="font-medium tabular-nums w-28">
                {formatKyat(statement.correctionsTotalKyat, { showPlus: true })}
              </span>
            </div>
          )}
          <div className="flex justify-end gap-4 pt-1 border-t border-slate-300 font-bold text-sm">
            <span>{statement.isCurrentMonth ? 'ယနေ့အထိ ကျန်ငွေ' : 'လကုန် ပေးရန်ကျန်ငွေ'}</span>
            <span className="tabular-nums w-28">{formatKyat(statement.closingDebtKyat)}</span>
          </div>
        </div>
      </div>

      <table className="print-table w-full text-[10px]">
        <thead>
          <tr>
            <th className="text-left whitespace-nowrap">ရက်စွဲ</th>
            <th className="text-left whitespace-nowrap">ဘောက်ချာ</th>
            <th className="text-left">အမျိုးအစား / ပစ္စည်းအသေးစိတ်</th>
            <th className="text-right whitespace-nowrap">ဝယ်ယူငွေ</th>
            <th className="text-right whitespace-nowrap">ချက်ချင်းပေး</th>
            <th className="text-right whitespace-nowrap">အကြွေးတိုး</th>
            <th className="text-right whitespace-nowrap">ဆပ်ငွေ</th>
            <th className="text-right whitespace-nowrap">ပြင်ဆင်ချက်</th>
            <th className="text-right whitespace-nowrap">လက်ကျန်</th>
          </tr>
        </thead>
        <tbody>
          <tr className="font-semibold bg-slate-50">
            <td colSpan={8}>ယခင်လမှ လက်ကျန်</td>
            <td className="text-right tabular-nums whitespace-nowrap">
              {formatKyat(statement.openingDebtKyat, { omitUnit: true })}
            </td>
          </tr>
          {statement.rows.length === 0 ? (
            <tr>
              <td colSpan={9} className="text-center py-4 text-slate-500">
                ဤလအတွင်း အရောင်းအဝယ်နှင့် ငွေဆပ်မှတ်တမ်း မရှိပါ။
              </td>
            </tr>
          ) : (
            statement.rows.map((row) => (
              <tr key={row.event.id}>
                <td className="tabular-nums whitespace-nowrap">{formatDDMMYYYY(row.event.effectiveAtMs)}</td>
                <td className="font-mono whitespace-nowrap">{row.event.voucherNumber}</td>
                <td>
                  <div className="font-medium">
                    {LEDGER_TYPE_LABELS[row.event.type]}
                    {row.isReversedOriginal ? ' (ပယ်ဖျက်ပြီး)' : ''}
                  </div>
                  {row.event.type.startsWith('reversal_') && row.event.note && (
                    <div className="text-[9px] text-slate-600">အကြောင်းရင်း - {row.event.note}</div>
                  )}
                  {row.invoiceLines.length > 0 && (
                    <div className="mt-0.5 space-y-0.5 text-[9px] text-slate-700">
                      {row.invoiceLines.map((line, i) => (
                        <div key={`${line.productId}-${i}`} className="flex justify-between gap-2">
                          <span>
                            {line.nameMm} · {formatQty(line.qtyMilli, line.unit)} × {formatKyat(line.unitPriceKyat, { omitUnit: true })}
                          </span>
                          <span className="tabular-nums whitespace-nowrap">
                            {formatKyat(line.lineTotalKyat, { omitUnit: true })}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </td>
                <td className="text-right tabular-nums whitespace-nowrap">
                  {row.event.saleTotalKyat !== 0 ? formatKyat(row.event.saleTotalKyat, { omitUnit: true }) : '-'}
                </td>
                <td className="text-right tabular-nums whitespace-nowrap">
                  {row.event.paidAtCheckoutKyat !== 0 ? formatKyat(row.event.paidAtCheckoutKyat, { omitUnit: true }) : '-'}
                </td>
                <td className="text-right tabular-nums whitespace-nowrap">
                  {row.event.newDebtKyat !== 0 ? formatKyat(row.event.newDebtKyat, { omitUnit: true }) : '-'}
                </td>
                <td className="text-right tabular-nums whitespace-nowrap">
                  {row.event.repaymentKyat !== 0 ? formatKyat(row.event.repaymentKyat, { omitUnit: true }) : '-'}
                </td>
                <td className="text-right tabular-nums whitespace-nowrap">
                  {row.event.correctionKyat !== 0 ? formatKyat(row.event.correctionKyat, { showPlus: true, omitUnit: true }) : '-'}
                </td>
                <td className="text-right tabular-nums font-semibold whitespace-nowrap">
                  {formatKyat(row.runningBalanceKyat, { omitUnit: true })}
                </td>
              </tr>
            ))
          )}
        </tbody>
        <tfoot>
          <tr className="font-bold border-t border-slate-900">
            <td colSpan={3}>လချုပ် စုစုပေါင်း</td>
            <td className="text-right tabular-nums">{formatKyat(statement.salesTotalKyat, { omitUnit: true })}</td>
            <td className="text-right tabular-nums">{formatKyat(statement.paidAtCheckoutTotalKyat, { omitUnit: true })}</td>
            <td className="text-right tabular-nums">{formatKyat(statement.newDebtTotalKyat, { omitUnit: true })}</td>
            <td className="text-right tabular-nums">{formatKyat(statement.repaymentsTotalKyat, { omitUnit: true })}</td>
            <td className="text-right tabular-nums">
              {statement.correctionsTotalKyat !== 0
                ? formatKyat(statement.correctionsTotalKyat, { showPlus: true, omitUnit: true })
                : '-'}
            </td>
            <td className="text-right tabular-nums">{formatKyat(statement.closingDebtKyat, { omitUnit: true })}</td>
          </tr>
        </tfoot>
      </table>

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
