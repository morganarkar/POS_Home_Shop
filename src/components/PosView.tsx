import React, { useMemo, useState, useRef } from 'react';
import {
  Search,
  Plus,
  Minus,
  Trash2,
  UserPlus,
  ShoppingBag,
  Banknote,
  ChevronDown,
  ChevronUp,
  X,
} from 'lucide-react';
import { calcInvoiceTotalKyat, calcLineTotalKyat, formatKyat, formatQty } from '../domain/money';
import {
  milliToPlainString,
  normalizeDigits,
  parseNonNegativeInt,
  parseQtyToMilli,
} from '../domain/myanmarDigits';
import {
  CartItem,
  Category,
  Customer,
  PAYMENT_METHOD_LABELS,
  PAYMENT_MODE_LABELS,
  PaymentMethod,
  PaymentMode,
  Product,
} from '../domain/types';
import { makeIdempotencyKey } from '../domain/validation';
import { Modal } from './Modals';

interface PosViewProps {
  categories: Category[];
  products: Product[];
  customers: Customer[];
  cart: CartItem[];
  setCart: React.Dispatch<React.SetStateAction<CartItem[]>>;
  selectedCustomerId: string | null;
  setSelectedCustomerId: (id: string | null) => void;
  onQuickAddCustomer: () => void;
  onCollectRepayment: (customer: Customer) => void;
  onSubmitSale: (payload: {
    idempotencyKey: string;
    customerId: string | null;
    paymentMode: PaymentMode;
    paymentMethod: PaymentMethod;
    paidAtCheckoutKyat: number;
    cashTenderedKyat: number;
    lines: Array<{ productId: string; qtyMilli: number }>;
    note: string;
  }) => Promise<void>;
  offline: boolean;
  postingBlockedReason?: string | null;
}

const PAGE_SIZE = 24;

export function PosView({
  categories,
  products,
  customers,
  cart,
  setCart,
  selectedCustomerId,
  setSelectedCustomerId,
  onQuickAddCustomer,
  onCollectRepayment,
  onSubmitSale,
  offline,
  postingBlockedReason,
}: PosViewProps) {
  const [search, setSearch] = useState('');
  const [activeCatId, setActiveCatId] = useState<string>('all');
  const [page, setPage] = useState(1);

  const [customerSearch, setCustomerSearch] = useState('');
  const [customerPickerOpen, setCustomerPickerOpen] = useState(false);

  const [paymentMode, setPaymentMode] = useState<PaymentMode>('credit');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [paidInput, setPaidInput] = useState('');
  const [tenderedInput, setTenderedInput] = useState('');
  const [saleNote, setSaleNote] = useState('');

  const [mobileCartOpen, setMobileCartOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [checkoutError, setCheckoutError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [uncertainError, setUncertainError] = useState<string | null>(null);
  const pendingIdemKeyRef = useRef<string | null>(null);

  const productById = useMemo(() => {
    const map = new Map<string, Product>();
    for (const p of products) map.set(p.id, p);
    return map;
  }, [products]);

  const activeCategories = useMemo(
    () => categories.filter((c) => !c.archived).sort((a, b) => a.sortOrder - b.sortOrder),
    [categories]
  );

  const filteredProducts = useMemo(() => {
    const q = normalizeDigits(search).toLowerCase().trim();
    return products
      .filter((p) => !p.archived)
      .filter((p) => activeCatId === 'all' || p.categoryId === activeCatId)
      .filter((p) => !q || p.searchText.includes(q) || p.nameMm.toLowerCase().includes(q) || p.barcode.toLowerCase() === q)
      .sort((a, b) => a.sku.localeCompare(b.sku));
  }, [products, activeCatId, search]);

  const totalPages = Math.max(1, Math.ceil(filteredProducts.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageProducts = useMemo(
    () => filteredProducts.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [filteredProducts, safePage]
  );

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.id === selectedCustomerId) ?? null,
    [customers, selectedCustomerId]
  );

  const filteredCustomers = useMemo(() => {
    const q = normalizeDigits(customerSearch).toLowerCase().trim();
    return customers
      .filter((c) => !c.archived)
      .filter((c) => !q || c.searchText.includes(q) || c.name.toLowerCase().includes(q))
      .sort((a, b) => a.code.localeCompare(b.code))
      .slice(0, 30);
  }, [customers, customerSearch]);

  // Compute cart lines and fixed-point totals immediately
  const cartSummary = useMemo(() => {
    const resolved: Array<{
      item: CartItem;
      product: Product;
      lineTotalKyat: number;
      valid: boolean;
      error?: string;
    }> = [];

    for (const item of cart) {
      const product = productById.get(item.productId);
      if (!product) continue;
      if (item.qtyMilli <= 0) {
        resolved.push({ item, product, lineTotalKyat: 0, valid: false, error: 'အရေအတွက် ထည့်ပါ' });
        continue;
      }
      if (!product.allowFractional && item.qtyMilli % 1000 !== 0) {
        resolved.push({ item, product, lineTotalKyat: 0, valid: false, error: 'ကိန်းပြည့်သာ' });
        continue;
      }
      if (item.qtyMilli > product.stockMilli) {
        resolved.push({
          item,
          product,
          lineTotalKyat: calcLineTotalKyat(product.priceKyat, item.qtyMilli),
          valid: false,
          error: `လက်ကျန်မလုံလောက် (${formatQty(product.stockMilli, product.unit)})`,
        });
        continue;
      }
      resolved.push({
        item,
        product,
        lineTotalKyat: calcLineTotalKyat(product.priceKyat, item.qtyMilli),
        valid: true,
      });
    }

    const totalKyat = calcInvoiceTotalKyat(resolved);
    const hasInvalidLine = resolved.some((r) => !r.valid);
    return { resolved, totalKyat, hasInvalidLine };
  }, [cart, productById]);

  const partialInputInvalid = useMemo(() => {
    if (paymentMode !== 'partial' || !paidInput.trim()) return false;
    const parsed = parseNonNegativeInt(paidInput);
    return parsed === null || parsed > cartSummary.totalKyat;
  }, [paymentMode, paidInput, cartSummary.totalKyat]);

  const paidAtCheckoutKyat = useMemo(() => {
    if (paymentMode === 'cash') return cartSummary.totalKyat;
    if (paymentMode === 'credit') return 0;
    const parsed = parseNonNegativeInt(paidInput);
    if (parsed === null) return 0;
    return Math.min(Math.max(0, parsed), cartSummary.totalKyat);
  }, [paymentMode, paidInput, cartSummary.totalKyat]);

  const debtAddedKyat = Math.max(0, cartSummary.totalKyat - paidAtCheckoutKyat);
  const cashTenderedKyat = useMemo(() => {
    if (paidAtCheckoutKyat === 0) return 0;
    const parsed = parseNonNegativeInt(tenderedInput);
    if (parsed === null || parsed < paidAtCheckoutKyat) return paidAtCheckoutKyat;
    return parsed;
  }, [tenderedInput, paidAtCheckoutKyat]);
  const changeKyat = Math.max(0, cashTenderedKyat - paidAtCheckoutKyat);

  const addProductToCart = (product: Product) => {
    if (product.stockMilli <= 0) return;
    setCheckoutError('');
    pendingIdemKeyRef.current = null;
    setUncertainError(null);
    setCart((prev) => {
      const existing = prev.find((i) => i.productId === product.id);
      if (existing) {
        const nextMilli = Math.min(product.stockMilli, existing.qtyMilli + 1000);
        return prev.map((i) =>
          i.productId === product.id
            ? { ...i, qtyMilli: nextMilli, qtyInput: milliToPlainString(nextMilli) }
            : i
        );
      }
      const initialMilli = Math.min(product.stockMilli, 1000);
      return [...prev, { productId: product.id, qtyMilli: initialMilli, qtyInput: milliToPlainString(initialMilli) }];
    });
  };

  // Barcode scanner keyboard handler (Enter adds exact barcode/SKU match immediately)
  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    const code = normalizeDigits(search).trim().toLowerCase();
    if (!code) return;
    const exactMatch = products.find(
      (p) => !p.archived && ((p.barcode && p.barcode.toLowerCase() === code) || p.sku.toLowerCase() === code)
    );
    if (exactMatch) {
      e.preventDefault();
      addProductToCart(exactMatch);
      setSearch('');
      setPage(1);
    }
  };

  const updateCartQtyInput = (product: Product, raw: string) => {
    const parsed = parseQtyToMilli(raw, product.allowFractional);
    pendingIdemKeyRef.current = null;
    setCart((prev) =>
      prev.map((i) =>
        i.productId === product.id
          ? { ...i, qtyInput: raw, qtyMilli: parsed !== null && parsed > 0 ? parsed : 0 }
          : i
      )
    );
  };

  const stepCartQty = (product: Product, deltaMilli: number) => {
    pendingIdemKeyRef.current = null;
    setCart((prev) => {
      const item = prev.find((i) => i.productId === product.id);
      if (!item) return prev;
      const next = item.qtyMilli + deltaMilli;
      if (next <= 0) return prev.filter((i) => i.productId !== product.id);
      const clamped = Math.min(next, product.stockMilli);
      return prev.map((i) =>
        i.productId === product.id
          ? { ...i, qtyMilli: clamped, qtyInput: milliToPlainString(clamped) }
          : i
      );
    });
  };

  const removeCartItem = (productId: string) => {
    pendingIdemKeyRef.current = null;
    setCart((prev) => prev.filter((i) => i.productId !== productId));
  };

  const openCheckoutConfirm = () => {
    setCheckoutError('');
    if (offline) {
      setCheckoutError('အင်တာနက်ချိတ်ဆက်မှု ပြတ်နေပါသည်။');
      return;
    }
    if (postingBlockedReason) {
      setCheckoutError(postingBlockedReason);
      return;
    }
    if (cart.length === 0) {
      setCheckoutError('ကုန်ပစ္စည်း အနည်းဆုံး တစ်မျိုး ရွေးချယ်ပါ။');
      return;
    }
    if (cartSummary.hasInvalidLine) {
      setCheckoutError('အရေအတွက် သို့မဟုတ် လက်ကျန် မမှန်သော ကုန်ပစ္စည်း ရှိနေပါသည်။');
      return;
    }
    if (paymentMode === 'partial') {
      const parsed = parseNonNegativeInt(paidInput);
      if (parsed === null || parsed < 0 || parsed > cartSummary.totalKyat) {
        setCheckoutError('ယခုပေးငွေသည် ၀ နှင့် စုစုပေါင်းကျသင့်ငွေ ကြားတွင် ရှိရပါမည်။');
        return;
      }
    }
    if (debtAddedKyat > 0 && !selectedCustomer) {
      setCheckoutError('အကြွေးရောင်းရန် ဖောက်သည်ကို ဦးစွာ ရွေးချယ်ပါ။');
      return;
    }
    setMobileCartOpen(false);
    setConfirmOpen(true);
  };

  const handleConfirmSale = async () => {
    if (submitting) return;
    if (offline) {
      setCheckoutError('အင်တာနက်ချိတ်ဆက်မှု ပြတ်နေပါသည်။');
      return;
    }
    const key = pendingIdemKeyRef.current ?? makeIdempotencyKey('sale');
    pendingIdemKeyRef.current = key;
    setSubmitting(true);
    setCheckoutError('');
    setUncertainError(null);
    try {
      await onSubmitSale({
        idempotencyKey: key,
        customerId: selectedCustomer?.id ?? null,
        paymentMode,
        paymentMethod,
        paidAtCheckoutKyat,
        cashTenderedKyat,
        lines: cartSummary.resolved.map((r) => ({
          productId: r.product.id,
          qtyMilli: r.item.qtyMilli,
        })),
        note: saleNote.trim(),
      });
      // Reset cart & customer ONLY after confirmed commit
      pendingIdemKeyRef.current = null;
      setCart([]);
      setSelectedCustomerId(null);
      setPaidInput('');
      setTenderedInput('');
      setSaleNote('');
      setPaymentMode('credit');
      setPaymentMethod('cash');
      setConfirmOpen(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'အရောင်းသိမ်းဆည်းမှု မအောင်မြင်ပါ။';
      setCheckoutError(msg);
      setUncertainError('စာရင်းထပ်မံမပွားစေရန် ဤတောင်းဆိုမှုကုဒ်ဖြင့်သာ ပြန်လည်စမ်းသပ်ပါမည်။');
    } finally {
      setSubmitting(false);
    }
  };

  const cartPanel = (
    <div className="flex flex-col h-full">
      {/* Selected Customer Panel */}
      <div className="pb-3.5 border-b border-slate-200 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-600">ဖောက်သည်</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onQuickAddCustomer}
              className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-900 whitespace-nowrap"
            >
              <UserPlus className="w-3.5 h-3.5" />
              ဖောက်သည်အသစ်
            </button>
          </div>
        </div>

        {selectedCustomer ? (
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="font-semibold text-sm text-slate-900 truncate">
                  <span className="font-mono text-slate-600 mr-1.5">{selectedCustomer.code}</span>
                  {selectedCustomer.name}
                </div>
                {(selectedCustomer.phone || selectedCustomer.address) && (
                  <div className="text-xs text-slate-600 truncate">
                    {[selectedCustomer.phone, selectedCustomer.address].filter(Boolean).join(' · ')}
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => setSelectedCustomerId(null)}
                aria-label="ဖောက်သည် ဖယ်ရှားမည်"
                className="p-1 text-slate-400 hover:text-slate-700 rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200">
              <div className="text-xs text-slate-600">
                ယခင်အကြွေး{' '}
                <span className={`font-bold tabular-nums ml-1 ${selectedCustomer.currentDebtKyat > 0 ? 'text-red-700' : 'text-slate-900'}`}>
                  {formatKyat(selectedCustomer.currentDebtKyat)}
                </span>
              </div>
              {selectedCustomer.currentDebtKyat > 0 && (
                <button
                  type="button"
                  onClick={() => onCollectRepayment(selectedCustomer)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-white border border-teal-700 text-teal-800 rounded-md hover:bg-teal-50 whitespace-nowrap"
                >
                  <Banknote className="w-3.5 h-3.5" />
                  အကြွေးဆပ်မည်
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="relative">
            <button
              type="button"
              onClick={() => setCustomerPickerOpen((o) => !o)}
              className="w-full flex items-center justify-between px-3.5 py-2.5 bg-white border border-slate-300 rounded-lg text-sm text-slate-700 hover:border-teal-600"
            >
              <span>ဖောက်သည် ရွေးချယ်ပါ (လက်ငင်းဆိုလျှင် မရွေးလည်းရ)</span>
              {customerPickerOpen ? <ChevronUp className="w-4 h-4 shrink-0" /> : <ChevronDown className="w-4 h-4 shrink-0" />}
            </button>
            {customerPickerOpen && (
              <div className="mt-1.5 bg-white border border-slate-300 rounded-lg p-2 space-y-2 shadow-sm">
                <input
                  type="text"
                  autoFocus
                  value={customerSearch}
                  onChange={(e) => setCustomerSearch(e.target.value)}
                  placeholder="ကုဒ်၊ အမည်၊ ဖုန်း၊ ရွာ ဖြင့် ရှာရန်"
                  className="w-full px-3 py-2 border border-slate-200 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
                <div className="max-h-52 overflow-y-auto divide-y divide-slate-100">
                  {filteredCustomers.length === 0 ? (
                    <div className="p-3 text-xs text-slate-500 text-center">ဖောက်သည် မတွေ့ပါ</div>
                  ) : (
                    filteredCustomers.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => {
                          setSelectedCustomerId(c.id);
                          setCustomerPickerOpen(false);
                          setCustomerSearch('');
                        }}
                        className="w-full text-left px-2.5 py-2 hover:bg-slate-50 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-medium text-slate-900 truncate">
                            <span className="font-mono text-slate-500 mr-1">{c.code}</span>
                            {c.name}
                          </div>
                          <div className="text-slate-500 truncate">
                            {[c.phone, c.address].filter(Boolean).join(' · ')}
                          </div>
                        </div>
                        <span className={`tabular-nums whitespace-nowrap font-medium ${c.currentDebtKyat > 0 ? 'text-red-700' : 'text-slate-500'}`}>
                          {formatKyat(c.currentDebtKyat)}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Cart Items */}
      <div className="flex-1 overflow-y-auto py-3 divide-y divide-slate-100 min-h-[140px]">
        {cartSummary.resolved.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center py-8 text-center text-slate-400 text-sm">
            <ShoppingBag className="w-8 h-8 mb-2 stroke-1" />
            <p>ကုန်ပစ္စည်း နှိပ်၍ စာရင်းထဲ ထည့်ပါ</p>
          </div>
        ) : (
          cartSummary.resolved.map(({ item, product, lineTotalKyat, valid, error }) => (
            <div key={product.id} className="py-2.5 space-y-1.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900 truncate">{product.nameMm}</div>
                  <div className="text-xs text-slate-500 tabular-nums">
                    {formatKyat(product.priceKyat)} / {product.unit}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-sm font-semibold text-slate-900 tabular-nums">
                    {formatKyat(lineTotalKyat)}
                  </div>
                </div>
              </div>
              <div className="flex items-center justify-between gap-2">
                <div className="inline-flex items-center border border-slate-300 rounded-lg overflow-hidden bg-white">
                  <button
                    type="button"
                    onClick={() => stepCartQty(product, -1000)}
                    aria-label="လျှော့မည်"
                    className="p-2 text-slate-600 hover:bg-slate-100"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <input
                    type="text"
                    value={item.qtyInput}
                    onChange={(e) => updateCartQtyInput(product, e.target.value)}
                    aria-label={`${product.nameMm} အရေအတွက်`}
                    className="w-16 text-center text-sm tabular-nums py-1 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => stepCartQty(product, 1000)}
                    aria-label="တိုးမည်"
                    className="p-2 text-slate-600 hover:bg-slate-100"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
                <span className="text-xs text-slate-500 mr-auto">{product.unit}</span>
                <button
                  type="button"
                  onClick={() => removeCartItem(product.id)}
                  aria-label="ဖယ်ရှားမည်"
                  className="p-1.5 text-slate-400 hover:text-red-700 rounded"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
              {!valid && error && <div className="text-xs text-red-700">{error}</div>}
            </div>
          ))
        )}
      </div>

      {/* Payment Mode & Totals */}
      <div className="pt-3 border-t border-slate-200 space-y-3">
        <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg">
          {(['credit', 'partial', 'cash'] as PaymentMode[]).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => {
                setPaymentMode(mode);
                pendingIdemKeyRef.current = null;
                setUncertainError(null);
                setCheckoutError('');
              }}
              className={`py-2 px-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap truncate ${
                paymentMode === mode
                  ? 'bg-white text-teal-800 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {mode === 'partial' ? 'တစ်စိတ်တစ်ပိုင်း' : PAYMENT_MODE_LABELS[mode]}
            </button>
          ))}
        </div>

        {paymentMode === 'partial' && (
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">ယခုပေးငွေ (ကျပ်)</label>
            <input
              type="text"
              value={paidInput}
              onChange={(e) => {
                setPaidInput(e.target.value);
                pendingIdemKeyRef.current = null;
                setUncertainError(null);
              }}
              placeholder="ဥပမာ 5000"
              className={`w-full px-3 py-2 border rounded-lg text-sm text-right tabular-nums focus:outline-none focus:ring-2 ${
                partialInputInvalid
                  ? 'border-red-500 focus:ring-red-500'
                  : 'border-slate-300 focus:ring-teal-600'
              }`}
            />
            {partialInputInvalid && (
              <p className="text-xs text-red-700 mt-1">
                ယခုပေးငွေသည် ၀ နှင့် {formatKyat(cartSummary.totalKyat)} ကြားတွင် ရှိရပါမည်။
              </p>
            )}
          </div>
        )}

        {paymentMode !== 'credit' && (
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs text-slate-600 mb-1">ငွေပေးနည်းလမ်း</label>
              <select
                value={paymentMethod}
                onChange={(e) => {
                  setPaymentMethod(e.target.value as PaymentMethod);
                  pendingIdemKeyRef.current = null;
                  setUncertainError(null);
                }}
                className="w-full px-2.5 py-2 border border-slate-300 rounded-lg text-xs bg-white"
              >
                {(['cash', 'kbzpay', 'wavepay', 'bank'] as PaymentMethod[]).map((m) => (
                  <option key={m} value={m}>
                    {PAYMENT_METHOD_LABELS[m]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-600 mb-1">ပေးသည့်ငွေ (ပြန်အမ်းတွက်ရန်)</label>
              <input
                type="text"
                value={tenderedInput}
                onChange={(e) => {
                  setTenderedInput(e.target.value);
                  pendingIdemKeyRef.current = null;
                  setUncertainError(null);
                }}
                placeholder={String(paidAtCheckoutKyat)}
                className="w-full px-2.5 py-2 border border-slate-300 rounded-lg text-xs text-right tabular-nums"
              />
            </div>
          </div>
        )}

        <div className="space-y-1 text-sm pt-1">
          <div className="flex justify-between font-bold text-base text-slate-900">
            <span>ယခုဝယ်ယူငွေ</span>
            <span className="tabular-nums">{formatKyat(cartSummary.totalKyat)}</span>
          </div>
          {debtAddedKyat > 0 && (
            <div className="flex justify-between text-xs text-red-700 font-medium">
              <span>အကြွေးတိုးငွေ</span>
              <span className="tabular-nums">{formatKyat(debtAddedKyat)}</span>
            </div>
          )}
          {changeKyat > 0 && (
            <div className="flex justify-between text-xs text-teal-800 font-medium">
              <span>ပြန်အမ်းငွေ (အကြွေးဟောင်းထဲ မနုတ်ပါ)</span>
              <span className="tabular-nums">{formatKyat(changeKyat)}</span>
            </div>
          )}
        </div>

        {checkoutError && <p className="text-xs text-red-700">{checkoutError}</p>}

        <button
          type="button"
          onClick={openCheckoutConfirm}
          disabled={cart.length === 0 || offline || Boolean(postingBlockedReason)}
          className="w-full py-3.5 px-4 bg-teal-700 text-white rounded-lg text-sm font-semibold hover:bg-teal-800 transition-colors disabled:opacity-50"
        >
          {paymentMode === 'credit'
            ? 'အကြွေးရောင်းမည်'
            : paymentMode === 'cash'
              ? 'လက်ငင်းရောင်းမည်'
              : 'တစ်စိတ်တစ်ပိုင်း ပေးချေရောင်းမည်'}
        </button>
      </div>
    </div>
  );

  return (
    <div className="max-w-[1440px] mx-auto px-4 lg:px-6 py-4 pb-24 lg:pb-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Search, Category Filters, Products */}
        <section className="lg:col-span-8 space-y-4">
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                onKeyDown={handleSearchKeyDown}
                placeholder="ကုန်ပစ္စည်းအမည်၊ SKU သို့မဟုတ် Barcode စကင်ဖတ်ပါ..."
                className="w-full pl-10 pr-4 py-2.5 bg-white border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => {
                setActiveCatId('all');
                setPage(1);
              }}
              className={`px-3.5 py-2 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 transition-colors ${
                activeCatId === 'all'
                  ? 'bg-slate-900 text-white'
                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
              }`}
            >
              အားလုံး
            </button>
            {activeCategories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => {
                  setActiveCatId(cat.id);
                  setPage(1);
                }}
                className={`px-3.5 py-2 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 transition-colors ${
                  activeCatId === cat.id
                    ? 'bg-slate-900 text-white'
                    : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                {cat.nameMm}
              </button>
            ))}
          </div>

          {pageProducts.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
              ရှာဖွေမှုနှင့် ကိုက်ညီသော ကုန်ပစ္စည်း မတွေ့ပါ။
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3">
              {pageProducts.map((product) => {
                const outOfStock = product.stockMilli <= 0;
                const lowStock = !outOfStock && product.stockMilli <= product.lowStockMilli;
                const inCart = cart.find((i) => i.productId === product.id);
                return (
                  <button
                    key={product.id}
                    type="button"
                    disabled={outOfStock}
                    onClick={() => addProductToCart(product)}
                    className={`text-left p-3.5 bg-white border rounded-xl transition-colors flex flex-col justify-between gap-2 min-h-[112px] ${
                      outOfStock
                        ? 'border-slate-200 opacity-55 cursor-not-allowed'
                        : inCart
                          ? 'border-teal-600 ring-1 ring-teal-600'
                          : 'border-slate-200 hover:border-teal-600 hover:bg-teal-50/30'
                    }`}
                  >
                    <div className="space-y-1">
                      <div className="text-xs text-slate-500 font-mono">{product.sku}</div>
                      <div className="text-sm font-semibold text-slate-900 line-clamp-2 leading-snug">
                        {product.nameMm}
                      </div>
                    </div>
                    <div className="flex items-end justify-between gap-2 pt-1">
                      <div>
                        <div className="text-sm font-bold text-teal-800 tabular-nums">
                          {formatKyat(product.priceKyat)}
                        </div>
                        <div
                          className={`text-xs tabular-nums ${
                            outOfStock
                              ? 'text-red-700 font-medium'
                              : lowStock
                                ? 'text-amber-700 font-medium'
                                : 'text-slate-500'
                          }`}
                        >
                          {outOfStock
                            ? 'ကုန်နေပါသည်'
                            : lowStock
                              ? `လက်ကျန်နည်း · ${formatQty(product.stockMilli, product.unit)}`
                              : formatQty(product.stockMilli, product.unit)}
                        </div>
                      </div>
                      {inCart && (
                        <span className="text-xs font-bold text-teal-800 tabular-nums whitespace-nowrap">
                          ×{milliToPlainString(inCart.qtyMilli)}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {totalPages > 1 && (
            <div className="flex items-center justify-between text-xs text-slate-600 pt-2">
              <span className="tabular-nums">
                စုစုပေါင်း {filteredProducts.length} မျိုး · စာမျက်နှာ {safePage}/{totalPages}
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="px-3 py-1.5 bg-white border border-slate-300 rounded-md disabled:opacity-40"
                >
                  ယခင်
                </button>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="px-3 py-1.5 bg-white border border-slate-300 rounded-md disabled:opacity-40"
                >
                  နောက်
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Right: Desktop Visible Cart & Totals */}
        <aside className="hidden lg:block lg:col-span-4 sticky top-[72px] bg-white border border-slate-200 rounded-xl p-4 max-h-[calc(100vh-92px)] overflow-y-auto">
          {cartPanel}
        </aside>
      </div>

      {/* Mobile Sticky Bottom Cart Total & Checkout Trigger (<= 15% viewport cap) */}
      <div className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-slate-200 px-4 py-2.5 no-print">
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setMobileCartOpen(true)}
            className="text-left min-w-0"
          >
            <div className="text-xs text-slate-500 truncate">
              {selectedCustomer ? `${selectedCustomer.code} · ${selectedCustomer.name}` : 'လက်ငင်းဝယ်သူ'} · {cart.length} မျိုး
            </div>
            <div className="text-base font-bold text-slate-900 tabular-nums">
              {formatKyat(cartSummary.totalKyat)}
            </div>
          </button>
          <button
            type="button"
            onClick={() => setMobileCartOpen(true)}
            className="px-5 py-2.5 bg-teal-700 text-white rounded-lg text-sm font-semibold whitespace-nowrap shrink-0 hover:bg-teal-800"
          >
            စာရင်းကြည့် / ရောင်းမည်
          </button>
        </div>
      </div>

      {/* Mobile Cart Sheet */}
      {mobileCartOpen && (
        <Modal title={`ရောင်းချမည့်စာရင်း (${cart.length} မျိုး)`} onClose={() => setMobileCartOpen(false)}>
          {cartPanel}
        </Modal>
      )}

      {/* Pre-Commit Sale Confirmation Modal */}
      {confirmOpen && (
        <Modal title="အရောင်းဘောက်ချာ အတည်ပြုရန်" onClose={() => !submitting && setConfirmOpen(false)}>
          <div className="space-y-4">
            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg text-sm space-y-1">
              <div className="text-xs text-slate-500">ဖောက်သည်</div>
              <div className="font-semibold text-slate-900">
                {selectedCustomer
                  ? `${selectedCustomer.code} · ${selectedCustomer.name}`
                  : 'လက်ငင်းဝယ်သူ (အမည်မသတ်မှတ်)'}
              </div>
              {selectedCustomer?.address && (
                <div className="text-xs text-slate-600">{selectedCustomer.address}</div>
              )}
            </div>

            <div className="divide-y divide-slate-200 text-sm border border-slate-200 rounded-lg px-3.5">
              <div className="flex justify-between py-2.5">
                <span className="text-slate-600">ယခင်အကြွေး</span>
                <span className="tabular-nums font-medium">
                  {formatKyat(selectedCustomer?.currentDebtKyat ?? 0)}
                </span>
              </div>
              <div className="flex justify-between py-2.5">
                <span className="text-slate-600">ယခုဝယ်ယူငွေ</span>
                <span className="tabular-nums font-semibold">{formatKyat(cartSummary.totalKyat)}</span>
              </div>
              <div className="flex justify-between py-2.5">
                <span className="text-slate-600">
                  ယခုပေးငွေ ({PAYMENT_METHOD_LABELS[paymentMethod]})
                </span>
                <span className="tabular-nums font-medium">{formatKyat(paidAtCheckoutKyat)}</span>
              </div>
              <div className="flex justify-between py-2.5">
                <span className="text-slate-600">အကြွေးတိုးငွေ</span>
                <span className={`tabular-nums font-semibold ${debtAddedKyat > 0 ? 'text-red-700' : 'text-slate-900'}`}>
                  {formatKyat(debtAddedKyat)}
                </span>
              </div>
              <div className="flex justify-between py-2.5 font-bold text-base">
                <span>စုစုပေါင်းပေးရန်ကျန်ငွေ</span>
                <span className="tabular-nums text-slate-900">
                  {formatKyat((selectedCustomer?.currentDebtKyat ?? 0) + debtAddedKyat)}
                </span>
              </div>
              {changeKyat > 0 && (
                <div className="flex justify-between py-2.5 text-teal-800 font-medium">
                  <span>ပြန်အမ်းငွေ (သီးခြား)</span>
                  <span className="tabular-nums">{formatKyat(changeKyat)}</span>
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">ဘောက်ချာမှတ်ချက် (ရှိလျှင်)</label>
              <input
                type="text"
                value={saleNote}
                onChange={(e) => setSaleNote(e.target.value)}
                placeholder="မှတ်ချက်"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>

            {uncertainError && (
              <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900">
                {uncertainError}
              </div>
            )}
            {checkoutError && <p className="text-sm text-red-700">{checkoutError}</p>}

            <div className="flex justify-end gap-3 pt-1">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setConfirmOpen(false)}
                className="px-4 py-2.5 border border-slate-300 rounded-lg text-sm font-medium text-slate-700"
              >
                ပြန်ပြင်မည်
              </button>
              <button
                type="button"
                disabled={submitting || offline}
                onClick={handleConfirmSale}
                className="px-5 py-2.5 bg-teal-700 text-white rounded-lg text-sm font-semibold hover:bg-teal-800 disabled:opacity-50"
              >
                {submitting ? 'သိမ်းဆည်းနေပါသည်...' : 'အတည်ပြုမည်'}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
