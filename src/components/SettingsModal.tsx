import React, { useState } from 'react';
import { StoreSettings, StaffMember, UserRole } from '../domain/types';
import { Modal } from './Modals';

interface ShopSettingsModalProps {
  settings: StoreSettings;
  onClose: () => void;
  onSave: (s: Pick<StoreSettings, 'shopName' | 'phone' | 'address' | 'receiptFooter'>) => Promise<void>;
  offline: boolean;
}

export function ShopSettingsModal({ settings, onClose, onSave, offline }: ShopSettingsModalProps) {
  const [shopName, setShopName] = useState(settings.shopName);
  const [phone, setPhone] = useState(settings.phone);
  const [address, setAddress] = useState(settings.address);
  const [receiptFooter, setReceiptFooter] = useState(settings.receiptFooter);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shopName.trim()) {
      setError('ဆိုင်အမည် ထည့်သွင်းပါ။');
      return;
    }
    setError('');
    setBusy(true);
    try {
      await onSave({
        shopName: shopName.trim(),
        phone: phone.trim(),
        address: address.trim(),
        receiptFooter: receiptFooter.trim(),
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'သိမ်းဆည်းမရပါ။');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="ဆိုင်အချက်အလက် ပြင်ဆင်ရန်" onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1">ဆိုင်အမည် *</label>
          <input
            type="text"
            value={shopName}
            onChange={(e) => setShopName(e.target.value)}
            className="w-full px-3.5 py-2.5 border border-slate-300 rounded-lg text-sm"
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1">ဖုန်းနံပါတ်</label>
          <input
            type="text"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="09-xxxxxxxxx"
            className="w-full px-3.5 py-2.5 border border-slate-300 rounded-lg text-sm tabular-nums"
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1">လိပ်စာ</label>
          <input
            type="text"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            className="w-full px-3.5 py-2.5 border border-slate-300 rounded-lg text-sm"
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1">ဘောက်ချာအောက်ခြေ စာသား</label>
          <input
            type="text"
            value={receiptFooter}
            onChange={(e) => setReceiptFooter(e.target.value)}
            className="w-full px-3.5 py-2.5 border border-slate-300 rounded-lg text-sm"
          />
        </div>
        {error && <p className="text-sm text-red-700">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="px-4 py-2 border border-slate-300 rounded-lg text-sm">
            ပယ်ဖျက်
          </button>
          <button
            type="submit"
            disabled={busy || offline}
            className="px-5 py-2 bg-teal-700 text-white rounded-lg text-sm font-medium hover:bg-teal-800 disabled:opacity-50"
          >
            {busy ? 'သိမ်းနေပါသည်...' : 'သိမ်းဆည်းမည်'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

interface StaffModalProps {
  staff: StaffMember[];
  onClose: () => void;
  onSave: (input: { email: string; displayName: string; role: UserRole; active: boolean }) => Promise<void>;
  offline: boolean;
}

export function StaffModal({ staff, onClose, onSave, offline }: StaffModalProps) {
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [role, setRole] = useState<UserRole>('cashier');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await onSave({ email: email.trim(), displayName: displayName.trim(), role, active: true });
      setEmail('');
      setDisplayName('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ထည့်သွင်းမရပါ။');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="ဝန်ထမ်း စီမံခန့်ခွဲမှု" onClose={onClose}>
      <div className="space-y-4">
        <form onSubmit={handleAdd} className="space-y-3 p-3.5 bg-slate-50 border border-slate-200 rounded-lg">
          <div className="text-xs font-semibold text-slate-700">ခွင့်ပြုမည့် Google အကောင့် ထည့်ရန်</div>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="cashier@gmail.com"
            className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
          />
          <div className="grid grid-cols-2 gap-2">
            <input
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="ဝန်ထမ်းအမည်"
              className="px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
            />
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as UserRole)}
              className="px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
            >
              <option value="cashier">အရောင်းဝန်ထမ်း</option>
              <option value="owner">ဆိုင်ပိုင်ရှင်</option>
            </select>
          </div>
          {error && <p className="text-xs text-red-700">{error}</p>}
          <button
            type="submit"
            disabled={busy || offline}
            className="w-full py-2 bg-teal-700 text-white rounded-lg text-sm font-medium hover:bg-teal-800 disabled:opacity-50"
          >
            {busy ? 'သိမ်းနေပါသည်...' : 'ဝန်ထမ်း ထည့်သွင်းမည်'}
          </button>
        </form>

        <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
          {staff.length === 0 ? (
            <div className="p-4 text-xs text-slate-500 text-center">
              အရောင်းဝန်ထမ်း မထည့်ရသေးပါ။ (မူလဆိုင်ပိုင်ရှင်သာ ဝင်ရောက်နိုင်ပါသည်)
            </div>
          ) : (
            staff.map((m) => (
              <div key={m.id} className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <div className="font-medium text-slate-900 truncate">
                    {m.displayName} · {m.role === 'owner' ? 'ဆိုင်ပိုင်ရှင်' : 'အရောင်းဝန်ထမ်း'}
                  </div>
                  <div className="text-slate-500 truncate">{m.email}</div>
                </div>
                <button
                  type="button"
                  onClick={() => onSave({ email: m.email, displayName: m.displayName, role: m.role, active: !m.active })}
                  className={`px-2.5 py-1 rounded border text-xs whitespace-nowrap ${
                    m.active
                      ? 'border-red-200 text-red-700 hover:bg-red-50'
                      : 'border-teal-200 text-teal-800 hover:bg-teal-50'
                  }`}
                >
                  {m.active ? 'ပိတ်မည်' : 'ပြန်ဖွင့်မည်'}
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </Modal>
  );
}

export function OwnerGuideModal({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="စတင်အသုံးပြုနည်း လမ်းညွှန် (ဆိုင်ပိုင်ရှင်အတွက်)" onClose={onClose} maxWidthClass="max-w-2xl">
      <div className="space-y-4 text-sm text-slate-700 leading-relaxed">
        <section className="space-y-1">
          <h3 className="font-semibold text-slate-900">၁။ ဆိုင်အချက်အလက်နှင့် ဝန်ထမ်းများ သတ်မှတ်ခြင်း</h3>
          <p>
            အပေါ်ညာဘက် မီနူးမှ <strong>ဆိုင်အပြင်အဆင်</strong> ကိုဖွင့်၍ ဆိုင်အမည်၊ ဖုန်းနှင့် လိပ်စာကို ပြင်ဆင်ပါ။ ထို့နောက် <strong>ဝန်ထမ်းစီမံခန့်ခွဲမှု</strong> တွင် အရောင်းဝန်ထမ်းများ၏ Google အီးမေးလ်ကို ထည့်သွင်းပေးပါ။
          </p>
        </section>

        <section className="space-y-1">
          <h3 className="font-semibold text-slate-900">၂။ စာအုပ်ဟောင်းမှ အကြွေးလက်ကျန် ထည့်သွင်းခြင်း</h3>
          <p>
            <strong>ဖောက်သည်များ</strong> စာမျက်နှာတွင် ဖောက်သည်အသစ် ထည့်သွင်းပြီး ဆိုင်ပိုင်ရှင်အနေဖြင့် <strong>အဖွင့်လက်ကျန် ထည့်ရန်</strong> ကိုနှိပ်ပါ။ စနစ်မစတင်မီ နေ့ကုန်ရက်စွဲ (ဥပမာ 30/11/2026) နှင့် ကျန်ရှိငွေကို ထည့်သွင်းပါ။ ဖောက်သည်တစ်ဦးလျှင် တစ်ကြိမ်သာ ထည့်သွင်းနိုင်ပြီး အရောင်းအသစ် သို့မဟုတ် ငွေဝင်အဖြစ် မတွက်ပါ။
          </p>
        </section>

        <section className="space-y-1">
          <h3 className="font-semibold text-slate-900">၃။ အရောင်းနှင့် အကြွေးဆပ်ငွေ လက်ခံခြင်း</h3>
          <p>
            <strong>အရောင်း</strong> စာမျက်နှာတွင် ကုန်ပစ္စည်းရွေး၍ လက်ငင်း၊ အကြွေး သို့မဟုတ် တစ်စိတ်တစ်ပိုင်းပေးချေ ရောင်းချနိုင်ပါသည်။ အကြွေးဆပ်ငွေကိုမူ <strong>ဖောက်သည်များ</strong> စာမျက်နှာမှ အရောင်းမစဘဲ တိုက်ရိုက် <strong>အကြွေးဆပ်ငွေ လက်ခံမည်</strong> ဖြင့် လက်ခံနိုင်ပါသည်။
          </p>
        </section>

        <section className="space-y-1">
          <h3 className="font-semibold text-slate-900">၄။ လချုပ်စာရင်းနှင့် ပရင့်ထုတ်ခြင်း</h3>
          <p>
            <strong>လချုပ်စာရင်း</strong> တွင် ဖောက်သည်နှင့် လကိုရွေး၍ <strong>A4 ပရင့်ထုတ် / PDF သိမ်းမည်</strong> ကိုနှိပ်ပါ။ ဘောက်ချာမိတ္တူများကိုမူ 80mm ပရင်တာပုံစံဖြင့် အချိန်မရွေး ပြန်ထုတ်နိုင်ပါသည်။ လကုန်စာရင်းများကို <strong>Excel CSV ထုတ်ယူမည်</strong> ဖြင့် ဒေါင်းလုဒ်ဆွဲသိမ်းနိုင်ပါသည်။
          </p>
        </section>

        <section className="space-y-1">
          <h3 className="font-semibold text-slate-900">၅။ အမှန်တကယ် အသုံးမပြုမီ ဒေတာအရန်သိမ်းခြင်း (Backup)</h3>
          <p>
            လစဉ်ကုန်တိုင်း <strong>လချုပ်စာရင်း → အားလုံး စုစုပေါင်း → Excel CSV ထုတ်ယူမည်</strong> ကိုနှိပ်၍ ကွန်ပျူတာ သို့မဟုတ် Google Drive တွင် သိမ်းဆည်းထားပါ။ Cloud Firestore ဒေတာအပြည့်အစုံ Backup အတွက် Firebase Console → Firestore Database → Export (သို့မဟုတ် Automated Backups) ကို အသုံးပြုနိုင်ပါသည်။
          </p>
        </section>

        <div className="pt-2 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 bg-teal-700 text-white rounded-lg text-sm font-medium hover:bg-teal-800"
          >
            နားလည်ပါပြီ
          </button>
        </div>
      </div>
    </Modal>
  );
}
