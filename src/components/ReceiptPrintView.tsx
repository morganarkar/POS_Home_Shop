import { formatYangonDateTime } from '../domain/dates';
import { formatKyat, formatQty } from '../domain/money';
import {
  Invoice,
  Payment,
  PAYMENT_METHOD_LABELS,
  PAYMENT_MODE_LABELS,
  StoreSettings,
} from '../domain/types';

export type PrintableReceipt =
  | { kind: 'invoice'; data: Invoice; isReprint?: boolean }
  | { kind: 'payment'; data: Payment; isReprint?: boolean };

export function triggerBrowserPrint(mode: 'receipt' | 'a4', pdfTitle?: string): void {
  const previousTitle = document.title;
  if (pdfTitle) {
    document.title = pdfTitle;
  }
  document.body.classList.remove('print-mode-receipt', 'print-mode-a4');
  document.body.classList.add(mode === 'receipt' ? 'print-mode-receipt' : 'print-mode-a4');
  const cleanup = () => {
    document.body.classList.remove('print-mode-receipt', 'print-mode-a4');
    if (pdfTitle) {
      document.title = previousTitle;
    }
    window.removeEventListener('afterprint', cleanup);
  };
  window.addEventListener('afterprint', cleanup);
  requestAnimationFrame(() => {
    window.print();
  });
}

interface Props {
  settings: StoreSettings;
  receipt: PrintableReceipt;
}

export function ReceiptContent({ settings, receipt }: Props) {
  if (receipt.kind === 'invoice') {
    const inv = receipt.data;
    return (
      <div className="bg-white text-slate-900 font-sans text-xs leading-relaxed">
        <div className="text-center border-b border-dashed border-slate-400 pb-2 mb-2">
          <div className="text-base font-bold">{settings.shopName}</div>
          {settings.address && <div className="text-[11px]">{settings.address}</div>}
          {settings.phone && <div className="text-[11px] tabular-nums">ဖုန်း - {settings.phone}</div>}
          <div className="mt-1 font-semibold">
            အရောင်းဘောက်ချာ {receipt.isReprint ? '(မိတ္တူ)' : ''}
          </div>
          {inv.reversed && (
            <div className="font-bold text-red-700">*** ပယ်ဖျက်ပြီး ***</div>
          )}
        </div>

        <div className="space-y-0.5 border-b border-dashed border-slate-400 pb-2 mb-2 text-[11px]">
          <div className="flex justify-between gap-2">
            <span>နံပါတ်</span>
            <span className="font-mono font-medium">{inv.invoiceNumber}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span>ရက်စွဲ/အချိန်</span>
            <span className="tabular-nums">{formatYangonDateTime(inv.effectiveAtMs)}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span>အရောင်းဝန်ထမ်း</span>
            <span className="truncate">{inv.cashierName}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span>ဖောက်သည်</span>
            <span className="truncate">
              {inv.customerName ? `${inv.customerCode} · ${inv.customerName}` : 'လက်ငင်းဝယ်သူ'}
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span>ပေးချေမှု</span>
            <span>
              {PAYMENT_MODE_LABELS[inv.paymentMode]} ({PAYMENT_METHOD_LABELS[inv.paymentMethod]})
            </span>
          </div>
        </div>

        <table className="w-full text-[11px] border-b border-dashed border-slate-400 mb-2">
          <thead>
            <tr className="border-b border-slate-300">
              <th className="text-left py-1 font-semibold">ပစ္စည်း</th>
              <th className="text-right py-1 font-semibold">အရေ</th>
              <th className="text-right py-1 font-semibold">သင့်ငွေ</th>
            </tr>
          </thead>
          <tbody>
            {inv.lines.map((line, i) => (
              <tr key={`${line.productId}-${i}`} className="border-b border-slate-100">
                <td className="py-1 pr-1">
                  <div>{line.nameMm}</div>
                  <div className="text-[10px] text-slate-500 tabular-nums">
                    @{formatKyat(line.unitPriceKyat, { omitUnit: true })}
                  </div>
                </td>
                <td className="text-right py-1 align-top whitespace-nowrap tabular-nums">
                  {formatQty(line.qtyMilli, line.unit)}
                </td>
                <td className="text-right py-1 align-top whitespace-nowrap tabular-nums">
                  {formatKyat(line.lineTotalKyat, { omitUnit: true })}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="space-y-1 text-[11px] pb-2 border-b border-dashed border-slate-400">
          <div className="flex justify-between font-semibold text-xs">
            <span>ယခုဝယ်ယူငွေ</span>
            <span className="tabular-nums">{formatKyat(inv.totalKyat)}</span>
          </div>
          <div className="flex justify-between">
            <span>ယခုပေးငွေ</span>
            <span className="tabular-nums">{formatKyat(inv.paidAtCheckoutKyat)}</span>
          </div>
          {inv.debtAddedKyat > 0 && (
            <div className="flex justify-between font-semibold">
              <span>အကြွေးတိုးငွေ</span>
              <span className="tabular-nums">{formatKyat(inv.debtAddedKyat)}</span>
            </div>
          )}
          {inv.cashTenderedKyat > inv.paidAtCheckoutKyat && (
            <>
              <div className="flex justify-between">
                <span>လက်ခံငွေ</span>
                <span className="tabular-nums">{formatKyat(inv.cashTenderedKyat)}</span>
              </div>
              <div className="flex justify-between font-medium">
                <span>ပြန်အမ်းငွေ</span>
                <span className="tabular-nums">{formatKyat(inv.changeKyat)}</span>
              </div>
            </>
          )}
        </div>

        {inv.reversed && inv.reversalReason && (
          <div className="mt-2 text-[10px] text-red-700">
            ပယ်ဖျက်အကြောင်းရင်း - {inv.reversalReason}
          </div>
        )}

        <div className="text-center text-[10px] text-slate-600 mt-2">
          {settings.receiptFooter || 'ဝယ်ယူအားပေးမှုအတွက် ကျေးဇူးတင်ပါသည်။'}
        </div>
      </div>
    );
  }

  const pay = receipt.data;
  return (
    <div className="bg-white text-slate-900 font-sans text-xs leading-relaxed">
      <div className="text-center border-b border-dashed border-slate-400 pb-2 mb-2">
        <div className="text-base font-bold">{settings.shopName}</div>
        {settings.address && <div className="text-[11px]">{settings.address}</div>}
        {settings.phone && <div className="text-[11px] tabular-nums">ဖုန်း - {settings.phone}</div>}
        <div className="mt-1 font-semibold">
          အကြွေးဆပ်ငွေ လက်ခံဘောက်ချာ {receipt.isReprint ? '(မိတ္တူ)' : ''}
        </div>
        {pay.reversed && (
          <div className="font-bold text-red-700">*** ပယ်ဖျက်ပြီး ***</div>
        )}
      </div>

      <div className="space-y-0.5 border-b border-dashed border-slate-400 pb-2 mb-2 text-[11px]">
        <div className="flex justify-between gap-2">
          <span>နံပါတ်</span>
          <span className="font-mono font-medium">{pay.receiptNumber}</span>
        </div>
        <div className="flex justify-between gap-2">
          <span>ရက်စွဲ/အချိန်</span>
          <span className="tabular-nums">{formatYangonDateTime(pay.effectiveAtMs)}</span>
        </div>
        <div className="flex justify-between gap-2">
          <span>လက်ခံသူ</span>
          <span className="truncate">{pay.staffName}</span>
        </div>
        <div className="flex justify-between gap-2">
          <span>ဖောက်သည်</span>
          <span className="truncate">
            {pay.customerCode} · {pay.customerName}
          </span>
        </div>
        <div className="flex justify-between gap-2">
          <span>နည်းလမ်း</span>
          <span>{PAYMENT_METHOD_LABELS[pay.method]}</span>
        </div>
        {pay.reference && (
          <div className="flex justify-between gap-2">
            <span>အကိုးအကား</span>
            <span className="tabular-nums truncate">{pay.reference}</span>
          </div>
        )}
      </div>

      <div className="space-y-1 text-[11px] pb-2 border-b border-dashed border-slate-400">
        <div className="flex justify-between">
          <span>ယခင်အကြွေး</span>
          <span className="tabular-nums">{formatKyat(pay.debtBeforeKyat)}</span>
        </div>
        <div className="flex justify-between font-bold text-xs">
          <span>ယခုဆပ်ငွေ</span>
          <span className="tabular-nums">{formatKyat(pay.amountKyat)}</span>
        </div>
        <div className="flex justify-between font-semibold">
          <span>လက်ကျန်အကြွေး</span>
          <span className="tabular-nums">{formatKyat(pay.debtAfterKyat)}</span>
        </div>
      </div>

      {pay.note && <div className="mt-2 text-[10px] text-slate-600">မှတ်ချက် - {pay.note}</div>}
      {pay.reversed && pay.reversalReason && (
        <div className="mt-2 text-[10px] text-red-700">
          ပယ်ဖျက်အကြောင်းရင်း - {pay.reversalReason}
        </div>
      )}

      <div className="text-center text-[10px] text-slate-600 mt-2">
        ကျေးဇူးတင်ပါသည်။ ဤဘောက်ချာကို သိမ်းဆည်းထားပေးပါ။
      </div>
    </div>
  );
}
