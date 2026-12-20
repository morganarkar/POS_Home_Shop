import React, { useMemo, useState } from 'react';
import { Plus, Search, Edit2, PackagePlus, Archive } from 'lucide-react';
import { formatYangonDateTime } from '../domain/dates';
import { formatKyat, formatQty } from '../domain/money';
import {
  milliToPlainString,
  normalizeDigits,
  parseNonNegativeInt,
  parseQtyToMilli,
} from '../domain/myanmarDigits';
import {
  Category,
  PRODUCT_UNITS,
  Product,
  STOCK_MOVEMENT_LABELS,
  StockMovement,
  UserRole,
  WEIGHT_UNITS,
} from '../domain/types';
import { makeIdempotencyKey } from '../domain/validation';
import { SaveProductInput } from '../services/repository';
import { Modal } from './Modals';

interface ProductsViewProps {
  categories: Category[];
  products: Product[];
  movements: StockMovement[];
  role: UserRole;
  offline: boolean;
  onSaveCategory: (input: { id?: string; nameMm: string; sortOrder?: number; archived?: boolean }) => Promise<void>;
  onSaveProduct: (input: SaveProductInput) => Promise<void>;
  onAdjustStock: (payload: {
    idempotencyKey: string;
    productId: string;
    type: 'opening_stock' | 'stock_receipt' | 'adjustment';
    qtyDeltaMilli: number;
    reason: string;
  }) => Promise<void>;
}

const PAGE_SIZE = 30;

export function ProductsView({
  categories,
  products,
  movements,
  role,
  offline,
  onSaveCategory,
  onSaveProduct,
  onAdjustStock,
}: ProductsViewProps) {
  const [subTab, setSubTab] = useState<'products' | 'categories' | 'movements'>('products');
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('all');
  const [lowOnly, setLowOnly] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [page, setPage] = useState(1);

  const [editingProduct, setEditingProduct] = useState<Product | 'new' | null>(null);
  const [adjustingProduct, setAdjustingProduct] = useState<Product | null>(null);
  const [newCatName, setNewCatName] = useState('');
  const [editingCat, setEditingCat] = useState<Category | null>(null);
  const [catError, setCatError] = useState('');

  const categoryNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of categories) map.set(c.id, c.nameMm);
    return map;
  }, [categories]);

  const filteredProducts = useMemo(() => {
    const q = normalizeDigits(search).toLowerCase().trim();
    return products
      .filter((p) => (showArchived ? p.archived : !p.archived))
      .filter((p) => catFilter === 'all' || p.categoryId === catFilter)
      .filter((p) => !lowOnly || p.stockMilli <= p.lowStockMilli)
      .filter((p) => !q || p.searchText.includes(q) || p.nameMm.toLowerCase().includes(q))
      .sort((a, b) => a.sku.localeCompare(b.sku));
  }, [products, showArchived, catFilter, lowOnly, search]);

  const totalPages = Math.max(1, Math.ceil(filteredProducts.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageProducts = useMemo(
    () => filteredProducts.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [filteredProducts, safePage]
  );

  const lowStockCount = useMemo(
    () => products.filter((p) => !p.archived && p.stockMilli <= p.lowStockMilli).length,
    [products]
  );

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCatName.trim()) return;
    setCatError('');
    try {
      await onSaveCategory({ nameMm: newCatName.trim(), sortOrder: categories.length + 1 });
      setNewCatName('');
    } catch (err) {
      setCatError(err instanceof Error ? err.message : 'သိမ်းဆည်းမရပါ။');
    }
  };

  return (
    <div className="max-w-[1440px] mx-auto px-4 lg:px-6 py-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">ကုန်ပစ္စည်းများ</h1>
          <p className="text-xs text-slate-600">
            စုစုပေါင်း {products.filter((p) => !p.archived).length} မျိုး
            {lowStockCount > 0 ? ` · လက်ကျန်နည်းနေသည် ${lowStockCount} မျိုး` : ''}
          </p>
        </div>
        {role === 'owner' && (
          <button
            type="button"
            onClick={() => setEditingProduct('new')}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-teal-700 text-white rounded-lg text-sm font-medium hover:bg-teal-800 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            ကုန်ပစ္စည်းအသစ်
          </button>
        )}
      </div>

      {/* Sub-tabs */}
      <div className="inline-flex gap-1 p-1 bg-slate-100 rounded-lg">
        {(
          [
            ['products', 'ပစ္စည်းစာရင်း'],
            ['categories', 'အမျိုးအစားများ'],
            ['movements', 'လက်ကျန်လှုပ်ရှားမှု'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setSubTab(key)}
            className={`px-3.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              subTab === key ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {subTab === 'products' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-3.5 border-b border-slate-200 flex flex-col md:flex-row gap-3 md:items-center">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="SKU၊ Barcode၊ အမည်ဖြင့် ရှာရန်..."
                className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>
            <select
              value={catFilter}
              onChange={(e) => {
                setCatFilter(e.target.value);
                setPage(1);
              }}
              className="px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
            >
              <option value="all">အမျိုးအစားအားလုံး</option>
              {categories.filter((c) => !c.archived).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nameMm}
                </option>
              ))}
            </select>
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 whitespace-nowrap cursor-pointer">
              <input
                type="checkbox"
                checked={lowOnly}
                onChange={(e) => {
                  setLowOnly(e.target.checked);
                  setPage(1);
                }}
                className="rounded border-slate-300 text-teal-700"
              />
              လက်ကျန်နည်းသာ
            </label>
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 whitespace-nowrap cursor-pointer">
              <input
                type="checkbox"
                checked={showArchived}
                onChange={(e) => {
                  setShowArchived(e.target.checked);
                  setPage(1);
                }}
                className="rounded border-slate-300 text-teal-700"
              />
              ပိတ်သိမ်းထားသည်
            </label>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                <tr>
                  <th className="text-left px-4 py-2.5 font-medium whitespace-nowrap">SKU / Barcode</th>
                  <th className="text-left px-4 py-2.5 font-medium">ကုန်ပစ္စည်းအမည်</th>
                  <th className="text-left px-4 py-2.5 font-medium whitespace-nowrap">အမျိုးအစား</th>
                  <th className="text-right px-4 py-2.5 font-medium whitespace-nowrap">ရောင်းဈေး</th>
                  <th className="text-right px-4 py-2.5 font-medium whitespace-nowrap">လက်ကျန်</th>
                  {role === 'owner' && <th className="text-right px-4 py-2.5 font-medium whitespace-nowrap">လုပ်ဆောင်ချက်</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pageProducts.length === 0 ? (
                  <tr>
                    <td colSpan={role === 'owner' ? 6 : 5} className="py-10 text-center text-slate-500">
                      ကုန်ပစ္စည်း မတွေ့ပါ။
                    </td>
                  </tr>
                ) : (
                  pageProducts.map((p) => {
                    const isOut = p.stockMilli <= 0;
                    const isLow = !isOut && p.stockMilli <= p.lowStockMilli;
                    return (
                      <tr key={p.id} className="hover:bg-slate-50">
                        <td className="px-4 py-2.5 text-xs font-mono text-slate-600 whitespace-nowrap">
                          <div>{p.sku}</div>
                          {p.barcode && <div className="text-slate-400">{p.barcode}</div>}
                        </td>
                        <td className="px-4 py-2.5 font-medium text-slate-900">
                          {p.nameMm}
                          <div className="text-xs text-slate-500 font-normal">
                            ယူနစ် - {p.unit} {p.allowFractional ? '· အလေးချိန်/ဒသမရ' : '· ကိန်းပြည့်'}
                          </div>
                        </td>
                        <td className="px-4 py-2.5 text-xs text-slate-600 whitespace-nowrap">
                          {categoryNameById.get(p.categoryId) ?? '-'}
                        </td>
                        <td className="px-4 py-2.5 text-right tabular-nums font-medium whitespace-nowrap">
                          {formatKyat(p.priceKyat)}
                        </td>
                        <td className="px-4 py-2.5 text-right tabular-nums whitespace-nowrap">
                          <div
                            className={`font-semibold ${
                              isOut ? 'text-red-700' : isLow ? 'text-amber-700' : 'text-slate-900'
                            }`}
                          >
                            {formatQty(p.stockMilli, p.unit)}
                          </div>
                          {isOut && <div className="text-[11px] text-red-700">ကုန်နေပါသည်</div>}
                          {isLow && <div className="text-[11px] text-amber-700">လက်ကျန်နည်းနေသည်</div>}
                        </td>
                        {role === 'owner' && (
                          <td className="px-4 py-2.5 text-right whitespace-nowrap space-x-1.5">
                            <button
                              type="button"
                              onClick={() => setAdjustingProduct(p)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-slate-300 rounded-md text-xs text-slate-700 hover:bg-slate-100"
                            >
                              <PackagePlus className="w-3.5 h-3.5" />
                              အဝင်/ညှိ
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingProduct(p)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-slate-300 rounded-md text-xs text-slate-700 hover:bg-slate-100"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                              ပြင်
                            </button>
                          </td>
                        )}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {totalPages > 1 && (
            <div className="px-4 py-3 border-t border-slate-200 flex items-center justify-between text-xs text-slate-600">
              <span className="tabular-nums">
                စာမျက်နှာ {safePage}/{totalPages} ({filteredProducts.length} မျိုး)
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((x) => Math.max(1, x - 1))}
                  className="px-3 py-1 border border-slate-300 rounded disabled:opacity-40"
                >
                  ယခင်
                </button>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((x) => Math.min(totalPages, x + 1))}
                  className="px-3 py-1 border border-slate-300 rounded disabled:opacity-40"
                >
                  နောက်
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {subTab === 'categories' && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 max-w-2xl">
          {role === 'owner' && (
            <form onSubmit={handleAddCategory} className="flex gap-2">
              <input
                type="text"
                value={newCatName}
                onChange={(e) => setNewCatName(e.target.value)}
                placeholder="အမျိုးအစားအသစ်အမည် (ဥပမာ - မုန့်မျိုးစုံ)"
                className="flex-1 px-3.5 py-2 border border-slate-300 rounded-lg text-sm"
              />
              <button
                type="submit"
                disabled={offline}
                className="px-4 py-2 bg-teal-700 text-white rounded-lg text-sm font-medium hover:bg-teal-800 whitespace-nowrap disabled:opacity-50"
              >
                ထည့်မည်
              </button>
            </form>
          )}
          {catError && <p className="text-xs text-red-700">{catError}</p>}

          <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
            {categories.map((cat) => (
              <div key={cat.id} className="px-4 py-3 flex items-center justify-between gap-3 text-sm">
                <div>
                  <span className={`font-medium ${cat.archived ? 'text-slate-400 line-through' : 'text-slate-900'}`}>
                    {cat.nameMm}
                  </span>
                  {cat.archived && <span className="ml-2 text-xs text-slate-500">(ပိတ်သိမ်း)</span>}
                </div>
                {role === 'owner' && (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingCat(cat)}
                      className="px-2.5 py-1 border border-slate-300 rounded text-xs text-slate-700 hover:bg-slate-50"
                    >
                      အမည်ပြင်
                    </button>
                    <button
                      type="button"
                      onClick={() => onSaveCategory({ id: cat.id, nameMm: cat.nameMm, archived: !cat.archived })}
                      className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-300 rounded text-xs text-slate-600 hover:bg-slate-50"
                    >
                      <Archive className="w-3.5 h-3.5" />
                      {cat.archived ? 'ပြန်ဖွင့်' : 'ပိတ်သိမ်း'}
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {subTab === 'movements' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="text-left px-4 py-2.5 font-medium whitespace-nowrap">အချိန်</th>
                  <th className="text-left px-4 py-2.5 font-medium">ကုန်ပစ္စည်း</th>
                  <th className="text-left px-4 py-2.5 font-medium whitespace-nowrap">အမျိုးအစား</th>
                  <th className="text-right px-4 py-2.5 font-medium whitespace-nowrap">အပြောင်းအလဲ</th>
                  <th className="text-right px-4 py-2.5 font-medium whitespace-nowrap">ကျန်ရှိ</th>
                  <th className="text-left px-4 py-2.5 font-medium">အကြောင်းရင်း / အကိုးအကား</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {movements.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-500">
                      လက်ကျန်လှုပ်ရှားမှု မှတ်တမ်း မရှိသေးပါ။
                    </td>
                  </tr>
                ) : (
                  [...movements]
                    .sort((a, b) => b.effectiveAtMs - a.effectiveAtMs)
                    .slice(0, 150)
                    .map((m) => (
                      <tr key={m.id} className="hover:bg-slate-50">
                        <td className="px-4 py-2.5 tabular-nums whitespace-nowrap text-slate-600">
                          {formatYangonDateTime(m.effectiveAtMs)}
                        </td>
                        <td className="px-4 py-2.5">
                          <div className="font-medium text-slate-900">{m.productNameMm}</div>
                          <div className="font-mono text-slate-400">{m.sku}</div>
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap">{STOCK_MOVEMENT_LABELS[m.type]}</td>
                        <td
                          className={`px-4 py-2.5 text-right tabular-nums whitespace-nowrap font-semibold ${
                            m.qtyDeltaMilli > 0 ? 'text-teal-700' : 'text-red-700'
                          }`}
                        >
                          {m.qtyDeltaMilli > 0 ? '+' : ''}
                          {formatQty(m.qtyDeltaMilli, m.unit)}
                        </td>
                        <td className="px-4 py-2.5 text-right tabular-nums whitespace-nowrap">
                          {formatQty(m.stockAfterMilli, m.unit)}
                        </td>
                        <td className="px-4 py-2.5 text-slate-600">
                          {m.referenceNumber} {m.reason ? `· ${m.reason}` : ''}
                          <div className="text-[11px] text-slate-400">{m.actorName}</div>
                        </td>
                      </tr>
                    ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {editingProduct && (
        <ProductFormModal
          categories={categories.filter((c) => !c.archived)}
          editing={editingProduct === 'new' ? null : editingProduct}
          onClose={() => setEditingProduct(null)}
          onSubmit={onSaveProduct}
          offline={offline}
        />
      )}

      {adjustingProduct && (
        <StockAdjustModal
          product={adjustingProduct}
          onClose={() => setAdjustingProduct(null)}
          onSubmit={onAdjustStock}
          offline={offline}
        />
      )}

      {editingCat && (
        <Modal title="အမျိုးအစား အမည်ပြင်ရန်" onClose={() => setEditingCat(null)}>
          <RenameCategoryForm
            category={editingCat}
            onClose={() => setEditingCat(null)}
            onSubmit={onSaveCategory}
          />
        </Modal>
      )}
    </div>
  );
}

function RenameCategoryForm({
  category,
  onClose,
  onSubmit,
}: {
  category: Category;
  onClose: () => void;
  onSubmit: (input: { id: string; nameMm: string }) => Promise<void>;
}) {
  const [name, setName] = useState(category.nameMm);
  const [busy, setBusy] = useState(false);
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        if (!name.trim()) return;
        setBusy(true);
        try {
          await onSubmit({ id: category.id, nameMm: name.trim() });
          onClose();
        } finally {
          setBusy(false);
        }
      }}
      className="space-y-4"
    >
      <input
        type="text"
        autoFocus
        value={name}
        onChange={(e) => setName(e.target.value)}
        className="w-full px-3.5 py-2.5 border border-slate-300 rounded-lg text-sm"
      />
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onClose} className="px-4 py-2 border border-slate-300 rounded-lg text-sm">
          ပယ်ဖျက်
        </button>
        <button type="submit" disabled={busy} className="px-4 py-2 bg-teal-700 text-white rounded-lg text-sm font-medium">
          သိမ်းမည်
        </button>
      </div>
    </form>
  );
}

function ProductFormModal({
  categories,
  editing,
  onClose,
  onSubmit,
  offline,
}: {
  categories: Category[];
  editing: Product | null;
  onClose: () => void;
  onSubmit: (input: SaveProductInput) => Promise<void>;
  offline: boolean;
}) {
  const [sku, setSku] = useState(editing?.sku ?? '');
  const [barcode, setBarcode] = useState(editing?.barcode ?? '');
  const [nameMm, setNameMm] = useState(editing?.nameMm ?? '');
  const [categoryId, setCategoryId] = useState(editing?.categoryId ?? categories[0]?.id ?? '');
  const [unit, setUnit] = useState(editing?.unit ?? 'ခု');
  const [allowFractional, setAllowFractional] = useState(editing?.allowFractional ?? false);
  const [priceStr, setPriceStr] = useState(editing ? String(editing.priceKyat) : '');
  const [lowStr, setLowStr] = useState(editing ? milliToPlainString(editing.lowStockMilli) : '5');
  const [openingStr, setOpeningStr] = useState('');
  const [archived, setArchived] = useState(editing?.archived ?? false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const priceKyat = parseNonNegativeInt(priceStr);
    if (priceKyat === null) {
      setError('ရောင်းဈေးကို ဂဏန်းဖြင့် မှန်ကန်စွာ ထည့်သွင်းပါ။');
      return;
    }
    const lowStockMilli = parseQtyToMilli(lowStr || '0', allowFractional);
    if (lowStockMilli === null || lowStockMilli < 0) {
      setError('လက်ကျန်နည်းသတိပေး အရေအတွက် မမှန်ပါ။');
      return;
    }
    let openingStockMilli = 0;
    if (!editing && openingStr.trim()) {
      const parsedOpen = parseQtyToMilli(openingStr, allowFractional);
      if (parsedOpen === null || parsedOpen < 0) {
        setError('အဖွင့်လက်ကျန် အရေအတွက် မမှန်ပါ။');
        return;
      }
      openingStockMilli = parsedOpen;
    }

    setError('');
    setBusy(true);
    try {
      await onSubmit({
        id: editing?.id,
        sku: sku.trim(),
        barcode: barcode.trim(),
        nameMm: nameMm.trim(),
        categoryId,
        unit,
        allowFractional,
        priceKyat,
        lowStockMilli,
        openingStockMilli,
        archived,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'သိမ်းဆည်းမရပါ။');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={editing ? `ကုန်ပစ္စည်းပြင်ဆင်ရန် (${editing.sku})` : 'ကုန်ပစ္စည်းအသစ် ထည့်သွင်းရန်'} onClose={onClose}>
      <form onSubmit={handleSave} className="space-y-3.5">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">SKU ကုဒ် *</label>
            <input
              type="text"
              value={sku}
              onChange={(e) => setSku(e.target.value)}
              placeholder="RICE-001"
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Barcode (ရှိလျှင်)</label>
            <input
              type="text"
              value={barcode}
              onChange={(e) => setBarcode(e.target.value)}
              placeholder="8850..."
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono"
            />
          </div>
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">ကုန်ပစ္စည်းအမည် (မြန်မာ) *</label>
          <input
            type="text"
            value={nameMm}
            onChange={(e) => setNameMm(e.target.value)}
            placeholder="ဥပမာ - ရွှေဘိုပေါ်ဆန်း ဆန်အိတ်"
            className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">အမျိုးအစား</label>
            <select
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
            >
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nameMm}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">ယူနစ်</label>
            <select
              value={unit}
              onChange={(e) => {
                const u = e.target.value;
                setUnit(u);
                if (WEIGHT_UNITS.has(u)) setAllowFractional(true);
              }}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
            >
              {PRODUCT_UNITS.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>
          </div>
        </div>
        <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
          <input
            type="checkbox"
            checked={allowFractional}
            onChange={(e) => setAllowFractional(e.target.checked)}
          />
          ဒသမ ၃ နေရာအထိ အလေးချိန်/အပိုင်းအစ ရောင်းချခွင့်ပြုမည်
        </label>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">ရောင်းဈေး (ကျပ်) *</label>
            <input
              type="text"
              value={priceStr}
              onChange={(e) => setPriceStr(e.target.value)}
              placeholder="15000"
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm text-right tabular-nums"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">လက်ကျန်နည်း သတိပေး</label>
            <input
              type="text"
              value={lowStr}
              onChange={(e) => setLowStr(e.target.value)}
              placeholder="5"
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm text-right tabular-nums"
            />
          </div>
        </div>
        {!editing && (
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">အဖွင့်လက်ကျန် ({unit})</label>
            <input
              type="text"
              value={openingStr}
              onChange={(e) => setOpeningStr(e.target.value)}
              placeholder="0"
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm text-right tabular-nums"
            />
          </div>
        )}
        {editing && (
          <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={archived}
              onChange={(e) => setArchived(e.target.checked)}
            />
            ဤကုန်ပစ္စည်းကို ပိတ်သိမ်းထားမည် (အရောင်းစာရင်းတွင် မပြတော့ပါ)
          </label>
        )}
        {error && <p className="text-sm text-red-700">{error}</p>}
        <div className="flex justify-end gap-2 pt-2">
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

function StockAdjustModal({
  product,
  onClose,
  onSubmit,
  offline,
}: {
  product: Product;
  onClose: () => void;
  onSubmit: (payload: {
    idempotencyKey: string;
    productId: string;
    type: 'opening_stock' | 'stock_receipt' | 'adjustment';
    qtyDeltaMilli: number;
    reason: string;
  }) => Promise<void>;
  offline: boolean;
}) {
  const [type, setType] = useState<'stock_receipt' | 'adjustment' | 'opening_stock'>('stock_receipt');
  const [qtyStr, setQtyStr] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [idemKey] = useState(() => makeIdempotencyKey('stk'));

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const delta = parseQtyToMilli(qtyStr, product.allowFractional);
    if (delta === null || delta === 0) {
      setError('အရေအတွက်ကို သုညမဟုတ်သော ဂဏန်းဖြင့် ထည့်သွင်းပါ။');
      return;
    }
    if (type !== 'adjustment' && delta < 0) {
      setError('ပစ္စည်းအဝင်သည် အပေါင်းကိန်း ဖြစ်ရပါမည်။');
      return;
    }
    if (product.stockMilli + delta < 0) {
      setError('လက်ကျန်အရေအတွက် အနုတ်မဖြစ်နိုင်ပါ။');
      return;
    }
    if (type === 'adjustment' && !reason.trim()) {
      setError('ညှိနှိုင်းရခြင်း အကြောင်းရင်း ရေးသားပါ။');
      return;
    }
    setError('');
    setBusy(true);
    try {
      await onSubmit({
        idempotencyKey: idemKey,
        productId: product.id,
        type,
        qtyDeltaMilli: delta,
        reason: reason.trim(),
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'သိမ်းဆည်းမရပါ။');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={`လက်ကျန်အဝင် / ညှိနှိုင်းမှု (${product.nameMm})`} onClose={onClose}>
      <form onSubmit={handleSave} className="space-y-4">
        <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-sm flex justify-between">
          <span className="text-slate-600">လက်ရှိ လက်ကျန်</span>
          <span className="font-bold tabular-nums">{formatQty(product.stockMilli, product.unit)}</span>
        </div>
        <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg text-xs">
          {(
            [
              ['stock_receipt', 'ပစ္စည်းအဝင်'],
              ['adjustment', 'ညှိနှိုင်း (+ / -)'],
              ['opening_stock', 'အဖွင့်လက်ကျန်'],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setType(k)}
              className={`py-2 rounded-md font-medium ${type === k ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}
            >
              {label}
            </button>
          ))}
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">
            အရေအတွက် ({product.unit}) {type === 'adjustment' ? '— လျှော့လိုပါက အနုတ် (-) ထည့်ပါ' : ''}
          </label>
          <input
            type="text"
            autoFocus
            value={qtyStr}
            onChange={(e) => setQtyStr(e.target.value)}
            placeholder={type === 'adjustment' ? 'ဥပမာ -2 သို့မဟုတ် 5' : 'ဥပမာ 10'}
            className="w-full px-3 py-2.5 border border-slate-300 rounded-lg text-sm text-right tabular-nums"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">
            အကြောင်းရင်း {type === 'adjustment' ? '*' : '(ရှိလျှင်)'}
          </label>
          <input
            type="text"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="ဥပမာ - ပျက်စီး၍ နုတ်ခြင်း / ကုန်သည်မှ ဝယ်ယူခြင်း"
            className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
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
            {busy ? 'သိမ်းနေပါသည်...' : 'အတည်ပြုမည်'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
