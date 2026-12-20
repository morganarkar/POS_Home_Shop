import React, { useState, useMemo } from 'react';
import { X, AlertTriangle } from 'lucide-react';
import { getYangonDateKey } from '../domain/dates';
import { formatKyat } from '../domain/money';
import { parseNonNegativeInt } from '../domain/myanmarDigits';
import {
  Customer,
  PaymentMethod,
  PAYMENT_METHOD_LABELS,
} from '../domain/types';
import {
  findPotentialDuplicateCustomers,
  makeIdempotencyKey,
} from '../domain/validation';

interface ModalProps {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  maxWidthClass?: string;
}

export function Modal({ title, onClose, children, maxWidthClass = 'max-w-lg' }: ModalProps) {
  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 flex items-end sm:items-center justify-center p-0 sm:p-4 no-print"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`animate-settle w-full ${maxWidthClass} bg-white sm:rounded-xl rounded-t-xl border border-slate-200 max-h-[92vh] flex flex-col overflow-hidden`}
      >
        <div className="flex items-center justify-between gap-4 px-5 py-3.5 border-b border-slate-200 shrink-0">
          <h2 className="text-base font-semibold text-slate-900 truncate">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="ပိတ်မည်"
            className="p-2 -mr-2 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="p-5 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}

// --- Customer Create / Edit Modal with Duplicate Warning ---
interface CustomerModalProps {
  existingCustomers: Customer[];
  editing?: Customer | null;
  onClose: () => void;
  onSubmit: (data: { id?: string; name: string; phone: string; address: string; notes: string }) => Promise<void>;
  disabled?: boolean;
}

export function CustomerFormModal({
  existingCustomers,
  editing,
  onClose,
  onSubmit,
  disabled,
}: CustomerModalProps) {
  const [name, setName] = useState(editing?.name ?? '');
  const [phone, setPhone] = useState(editing?.phone ?? '');
  const [address, setAddress] = useState(editing?.address ?? '');
  const [notes, setNotes] = useState(editing?.notes ?? '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const duplicates = useMemo(
    () => findPotentialDuplicateCustomers(existingCustomers, name, phone, editing?.id),
    [existingCustomers, name, phone, editing?.id]
  );

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('ဖောက်သည်အမည် ထည့်သွင်းပါ။');
      return;
    }
    setError('');
    setBusy(true);
    try {
      await onSubmit({ id: editing?.id, name: name.trim(), phone: phone.trim(), address: address.trim(), notes: notes.trim() });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'သိမ်းဆည်းမရပါ။');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={editing ? `ဖောက်သည်ပြင်ဆင်ရန် (${editing.code})` : 'ဖောက်သည်အသစ် ထည့်သွင်းရန်'} onClose={onClose}>
      <form onSubmit={handleSave} className="space-y-4">
        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1">အမည် *</label>
          <input
            type="text"
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="ဥပမာ - ဒေါ်မြ"
            className="w-full px-3.5 py-2.5 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1">ဖုန်းနံပါတ် (ရှိလျှင်)</label>
          <input
            type="text"
            inputMode="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="09-xxxxxxxxx"
            className="w-full px-3.5 py-2.5 border border-slate-300 rounded-lg text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-600"
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1">ရွာ / လိပ်စာ</label>
          <input
            type="text"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="ဥပမာ - အင်းတကော်ရွာ"
            className="w-full px-3.5 py-2.5 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1">မှတ်ချက်</label>
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="မှတ်သားစရာ ရှိလျှင် ရေးပါ"
            className="w-full px-3.5 py-2.5 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
          />
        </div>

        {duplicates.length > 0 && (
          <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900 space-y-1">
            <div className="flex items-center gap-1.5 font-semibold">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>နာမည် သို့မဟုတ် ဖုန်းတူနေသော ဖောက်သည် ရှိပါသည် (သီးခြားအသစ် ထည့်နိုင်ပါသည်)</span>
            </div>
            {duplicates.slice(0, 3).map((d) => (
              <div key={d.id} className="pl-5 text-amber-800">
                <span className="font-mono font-medium">{d.code}</span> · {d.name}
                {d.phone ? ` · ${d.phone}` : ''}
                {d.address ? ` · ${d.address}` : ''}
              </div>
            ))}
          </div>
        )}

        {error && <p className="text-sm text-red-700">{error}</p>}

        <div className="flex items-center justify-end gap-3 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 border border-slate-300 rounded-lg text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            ပယ်ဖျက်
          </button>
          <button
            type="submit"
            disabled={busy || disabled}
            className="px-5 py-2.5 bg-teal-700 text-white rounded-lg text-sm font-medium hover:bg-teal-800 disabled:opacity-50"
          >
            {busy ? 'သိမ်းနေပါသည်...' : editing ? 'ပြင်ဆင်မှု သိမ်းမည်' : 'ဖောက်သည် ထည့်မည်'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// --- Repayment Modal ---
interface RepaymentModalProps {
  customer: Customer;
  onClose: () => void;
  onSubmit: (payload: {
    idempotencyKey: string;
    customerId: string;
    amountKyat: number;
    method: PaymentMethod;
    reference: string;
    note: string;
  }) => Promise<void>;
  offline: boolean;
}

export function RepaymentModal({ customer, onClose, onSubmit, offline }: RepaymentModalProps) {
  const [amountStr, setAmountStr] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // Stable operation key preserved across retries until success or explicit reset
  const [idemKey] = useState(() => makeIdempotencyKey('pay'));

  const parsedAmount = parseNonNegativeInt(amountStr);
  const isValidAmount =
    parsedAmount !== null && parsedAmount > 0 && parsedAmount <= customer.currentDebtKyat;
  const afterDebt =
    parsedAmount !== null && parsedAmount >= 0
      ? customer.currentDebtKyat - parsedAmount
      : customer.currentDebtKyat;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (offline) {
      setError('အင်တာနက်ချိတ်ဆက်မှု ပြတ်နေပါသည်။');
      return;
    }
    if (parsedAmount === null || parsedAmount <= 0) {
      setError('အကြွေးဆပ်ငွေကို သုညထက်ကြီးသော ဂဏန်းဖြင့် ထည့်သွင်းပါ။');
      return;
    }
    if (parsedAmount > customer.currentDebtKyat) {
      setError(`လက်ရှိအကြွေး (${formatKyat(customer.currentDebtKyat)}) ထက် ပိုဆပ်၍ မရပါ။`);
      return;
    }
    setError('');
    setBusy(true);
    try {
      await onSubmit({
        idempotencyKey: idemKey,
        customerId: customer.id,
        amountKyat: parsedAmount,
        method,
        reference: reference.trim(),
        note: note.trim(),
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ငွေလက်ခံမှု မအောင်မြင်ပါ။');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="အကြွေးဆပ်ငွေ လက်ခံမည်" onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg text-sm space-y-1">
          <div className="font-semibold text-slate-900">
            <span className="font-mono text-slate-600 mr-1.5">{customer.code}</span>
            {customer.name}
          </div>
          {customer.address && <div className="text-xs text-slate-600">{customer.address}</div>}
          <div className="flex justify-between pt-2 mt-2 border-t border-slate-200">
            <span className="text-slate-600">ယခင်အကြွေး</span>
            <span className="font-semibold text-red-700 tabular-nums">
              {formatKyat(customer.currentDebtKyat)}
            </span>
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="text-sm font-medium text-slate-700">ဆပ်ငွေပမာဏ (ကျပ်) *</label>
            <button
              type="button"
              onClick={() => setAmountStr(String(customer.currentDebtKyat))}
              className="text-xs font-medium text-teal-700 hover:underline"
            >
              အကုန်ဆပ်မည် ({formatKyat(customer.currentDebtKyat)})
            </button>
          </div>
          <input
            type="text"
            autoFocus
            value={amountStr}
            onChange={(e) => setAmountStr(e.target.value)}
            placeholder="မြန်မာ/အင်္ဂလိပ် ဂဏန်းထည့်ပါ (ဥပမာ 25000)"
            className="w-full px-3.5 py-2.5 border border-slate-300 rounded-lg text-base text-right tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-600"
          />
        </div>

        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1.5">ငွေလက်ခံနည်းလမ်း (မှတ်တမ်းသာ)</label>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {(['cash', 'kbzpay', 'wavepay', 'bank'] as PaymentMethod[]).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMethod(m)}
                className={`py-2 px-2.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                  method === m
                    ? 'bg-teal-700 text-white border-teal-700'
                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                }`}
              >
                {PAYMENT_METHOD_LABELS[m]}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">အကိုးအကားနံပါတ် (ရှိလျှင်)</label>
            <input
              type="text"
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              placeholder="ဥပမာ - KPay Ref"
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">မှတ်ချက်</label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="မှတ်ချက် (မထည့်လည်းရပါသည်)"
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
            />
          </div>
        </div>

        <div className="p-3 bg-teal-50 border border-teal-200 rounded-lg flex items-center justify-between text-sm">
          <span className="text-slate-700">ဆပ်ပြီး ကျန်ရှိမည့်အကြွေး</span>
          <span className={`font-bold tabular-nums ${afterDebt < 0 ? 'text-red-700' : 'text-teal-900'}`}>
            {formatKyat(afterDebt)}
          </span>
        </div>

        {error && <p className="text-sm text-red-700">{error}</p>}

        <div className="flex items-center justify-end gap-3 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 border border-slate-300 rounded-lg text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            ပယ်ဖျက်
          </button>
          <button
            type="submit"
            disabled={busy || offline || !isValidAmount}
            className="px-5 py-2.5 bg-teal-700 text-white rounded-lg text-sm font-medium hover:bg-teal-800 disabled:opacity-50"
          >
            {busy ? 'လက်ခံနေပါသည်...' : 'ငွေလက်ခံ အတည်ပြုမည်'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// --- One-time Opening Balance Modal (Owner only) ---
interface OpeningModalProps {
  customer: Customer;
  onClose: () => void;
  onSubmit: (payload: {
    idempotencyKey: string;
    customerId: string;
    amountKyat: number;
    effectiveDateKey: string;
    note: string;
  }) => Promise<void>;
  offline: boolean;
}

export function OpeningBalanceModal({ customer, onClose, onSubmit, offline }: OpeningModalProps) {
  const [amountStr, setAmountStr] = useState('');
  const [effectiveDateKey, setEffectiveDateKey] = useState(() => {
    const yesterday = Date.now() - 24 * 3600 * 1000;
    return getYangonDateKey(yesterday);
  });
  const [note, setNote] = useState('စာအုပ်ဟောင်းမှ လက်ကျန်');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [idemKey] = useState(() => makeIdempotencyKey('opn'));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (offline) {
      setError('အင်တာနက်ချိတ်ဆက်မှု ပြတ်နေပါသည်။');
      return;
    }
    const amt = parseNonNegativeInt(amountStr);
    if (amt === null || amt <= 0) {
      setError('အဖွင့်အကြွေးပမာဏကို သုညထက်ကြီးသော ဂဏန်းဖြင့် ထည့်သွင်းပါ။');
      return;
    }
    setError('');
    setBusy(true);
    try {
      await onSubmit({
        idempotencyKey: idemKey,
        customerId: customer.id,
        amountKyat: amt,
        effectiveDateKey,
        note: note.trim(),
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ထည့်သွင်းမရပါ။');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={`စာအုပ်ဟောင်း အဖွင့်လက်ကျန် (${customer.code})`} onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg p-3 leading-relaxed">
          ဤပမာဏသည် စနစ်မစတင်မီ နေ့ကုန်အထိ စာအုပ်ဟောင်းတွင် ကျန်ရှိသော အကြွေးဖြစ်ပါသည်။ အရောင်းအသစ် သို့မဟုတ် ငွေဝင်အဖြစ် မတွက်ပါ။ ဖောက်သည်တစ်ဦးလျှင် တစ်ကြိမ်သာ ထည့်သွင်းနိုင်ပါသည်။
        </p>
        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1">အဖွင့်အကြွေးပမာဏ (ကျပ်) *</label>
          <input
            type="text"
            autoFocus
            value={amountStr}
            onChange={(e) => setAmountStr(e.target.value)}
            placeholder="ဥပမာ 50000"
            className="w-full px-3.5 py-2.5 border border-slate-300 rounded-lg text-base text-right tabular-nums"
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1">ရက်စွဲ (နေ့ကုန်အထိ) *</label>
          <input
            type="date"
            value={effectiveDateKey}
            onChange={(e) => setEffectiveDateKey(e.target.value)}
            className="w-full px-3.5 py-2.5 border border-slate-300 rounded-lg text-sm tabular-nums"
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1">မှတ်ချက်</label>
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="w-full px-3.5 py-2.5 border border-slate-300 rounded-lg text-sm"
          />
        </div>
        {error && <p className="text-sm text-red-700">{error}</p>}
        <div className="flex justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 border border-slate-300 rounded-lg text-sm font-medium text-slate-700"
          >
            ပယ်ဖျက်
          </button>
          <button
            type="submit"
            disabled={busy || offline}
            className="px-5 py-2.5 bg-teal-700 text-white rounded-lg text-sm font-medium hover:bg-teal-800 disabled:opacity-50"
          >
            {busy ? 'သိမ်းနေပါသည်...' : 'အတည်ပြု သိမ်းဆည်းမည်'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// --- Owner Reversal Modal ---
interface ReversalModalProps {
  label: string;
  onClose: () => void;
  onSubmit: (reason: string, idemKey: string) => Promise<void>;
  offline: boolean;
}

export function ReversalModal({ label, onClose, onSubmit, offline }: ReversalModalProps) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [idemKey] = useState(() => makeIdempotencyKey('rev'));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reason.trim()) {
      setError('ပယ်ဖျက်ရခြင်း အကြောင်းရင်းကို ထည့်သွင်းပါ။');
      return;
    }
    setError('');
    setBusy(true);
    try {
      await onSubmit(reason.trim(), idemKey);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ပယ်ဖျက်မရပါ။');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="စာရင်းပယ်ဖျက်ရန် (ဆိုင်ပိုင်ရှင်)" onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-900 leading-relaxed">
          <div className="font-semibold mb-1">{label}</div>
          မူရင်းစာရင်းကို မဖျက်ပစ်ဘဲ ယနေ့ရက်စွဲဖြင့် ဆန့်ကျင်ဘက် ပြင်ဆင်ချက် (ပယ်ဖျက်စာရင်း) အဖြစ်သာ ထည့်သွင်းပါမည်။
        </div>
        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1">ပယ်ဖျက်ရခြင်း အကြောင်းရင်း *</label>
          <textarea
            rows={3}
            autoFocus
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="ဥပမာ - ပစ္စည်းအရေအတွက် မှားရိုက်မိသဖြင့် ပြန်ပြင်ရန်"
            className="w-full px-3.5 py-2.5 border border-slate-300 rounded-lg text-sm"
          />
        </div>
        {error && <p className="text-sm text-red-700">{error}</p>}
        <div className="flex justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 border border-slate-300 rounded-lg text-sm font-medium text-slate-700"
          >
            မလုပ်တော့ပါ
          </button>
          <button
            type="submit"
            disabled={busy || offline}
            className="px-5 py-2.5 bg-red-700 text-white rounded-lg text-sm font-medium hover:bg-red-800 disabled:opacity-50"
          >
            {busy ? 'ပယ်ဖျက်နေပါသည်...' : 'ပယ်ဖျက်မှု အတည်ပြုမည်'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
