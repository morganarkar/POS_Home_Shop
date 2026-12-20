import {
  applyCreateCustomer,
  applyOpeningBalance,
  applyRepayment,
  applyReversal,
  applySale,
  applyStockAdjustment,
  createDemoSeedSnapshot,
  StoreSnapshot,
  validateStaffInput,
} from '../domain/storeEngine';
import {
  Category,
  Customer,
  Invoice,
  LedgerEvent,
  OpeningBalanceRequest,
  Payment,
  Product,
  RepaymentRequest,
  ReversalRequest,
  SaleRequest,
  StaffMember,
  StockAdjustmentRequest,
  StockMovement,
  StoreSettings,
  UserRole,
} from '../domain/types';
import { buildSearchText, FIELD_LIMITS } from '../domain/validation';
import { emailToStaffDocId } from './firebase';
import { SaveCustomerInput, SaveProductInput, StoreRepository } from './repository';

const DEMO_STORAGE_KEY = 'saing_sayin_isolated_demo_v1';

function readDemoSnapshot(): StoreSnapshot {
  try {
    const raw = localStorage.getItem(DEMO_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as StoreSnapshot;
      if (parsed && parsed.settings && Array.isArray(parsed.customers)) {
        return parsed;
      }
    }
  } catch {
    // Corrupted demo store resets safely without touching live data
  }
  const seeded = createDemoSeedSnapshot();
  writeDemoSnapshot(seeded);
  return seeded;
}

function writeDemoSnapshot(snap: StoreSnapshot): void {
  localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(snap));
}

export function resetDemoStore(): StoreSnapshot {
  const seeded = createDemoSeedSnapshot();
  writeDemoSnapshot(seeded);
  return seeded;
}

export const demoRepository: StoreRepository = {
  mode: 'demo',

  async loadSnapshot(): Promise<StoreSnapshot> {
    return structuredClone(readDemoSnapshot());
  },

  async saveSettings(settings, actorEmail): Promise<StoreSettings> {
    const snap = readDemoSnapshot();
    const shopName = settings.shopName.trim().slice(0, FIELD_LIMITS.shopNameMax);
    if (!shopName) throw new Error('ဆိုင်အမည် ထည့်သွင်းပါ။');
    snap.settings = {
      ...snap.settings,
      shopName,
      phone: settings.phone.trim().slice(0, FIELD_LIMITS.phoneMax),
      address: settings.address.trim().slice(0, FIELD_LIMITS.addressMax),
      receiptFooter: settings.receiptFooter.trim().slice(0, FIELD_LIMITS.receiptFooterMax),
      updatedAtMs: Date.now(),
      updatedBy: actorEmail,
    };
    writeDemoSnapshot(snap);
    return snap.settings;
  },

  async saveStaff(input: { email: string; displayName: string; role: UserRole; active: boolean }, actorEmail): Promise<StaffMember> {
    const snap = readDemoSnapshot();
    const clean = validateStaffInput(input.email, input.displayName);
    const id = emailToStaffDocId(clean.email);
    const existing = snap.staff.find((s) => s.id === id);
    const member: StaffMember = {
      id,
      email: clean.email,
      displayName: clean.displayName,
      role: input.role,
      active: input.active,
      addedAtMs: existing?.addedAtMs ?? Date.now(),
      addedBy: existing?.addedBy ?? actorEmail,
    };
    if (existing) {
      Object.assign(existing, member);
    } else {
      snap.staff.push(member);
    }
    writeDemoSnapshot(snap);
    return member;
  },

  async saveCategory(input): Promise<Category> {
    const snap = readDemoSnapshot();
    const nameMm = input.nameMm.trim().slice(0, FIELD_LIMITS.categoryNameMax);
    if (!nameMm) throw new Error('အမျိုးအစားအမည် ထည့်သွင်းပါ။');
    const now = Date.now();
    if (input.id) {
      const cat = snap.categories.find((c) => c.id === input.id);
      if (!cat) throw new Error('အမျိုးအစား မတွေ့ပါ။');
      cat.nameMm = nameMm;
      if (input.sortOrder !== undefined) cat.sortOrder = input.sortOrder;
      if (input.archived !== undefined) cat.archived = input.archived;
      cat.updatedAtMs = now;
      writeDemoSnapshot(snap);
      return cat;
    }
    const cat: Category = {
      id: `cat_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      nameMm,
      sortOrder: input.sortOrder ?? snap.categories.length + 1,
      archived: false,
      createdAtMs: now,
      updatedAtMs: now,
    };
    snap.categories.push(cat);
    writeDemoSnapshot(snap);
    return cat;
  },

  async saveProduct(input: SaveProductInput, actor): Promise<Product> {
    const snap = readDemoSnapshot();
    const sku = input.sku.trim().toUpperCase().slice(0, FIELD_LIMITS.skuMax);
    const barcode = input.barcode.trim().slice(0, FIELD_LIMITS.barcodeMax);
    const nameMm = input.nameMm.trim().slice(0, FIELD_LIMITS.productNameMax);
    if (!sku) throw new Error('SKU ကုဒ် ထည့်သွင်းပါ။');
    if (!nameMm) throw new Error('ကုန်ပစ္စည်းအမည် ထည့်သွင်းပါ။');
    if (!Number.isSafeInteger(input.priceKyat) || input.priceKyat < 0) {
      throw new Error('ရောင်းဈေး မမှန်ပါ။');
    }

    const dupSku = snap.products.find((p) => p.sku.toLowerCase() === sku.toLowerCase() && p.id !== input.id);
    if (dupSku) throw new Error('ဤ SKU ကုဒ်ကို အသုံးပြုပြီးသား ဖြစ်ပါသည်။');
    if (barcode) {
      const dupBarcode = snap.products.find((p) => p.barcode === barcode && p.id !== input.id);
      if (dupBarcode) throw new Error('ဤ Barcode နံပါတ်ကို အသုံးပြုပြီးသား ဖြစ်ပါသည်။');
    }

    const now = Date.now();
    const searchText = buildSearchText([sku, barcode, nameMm, input.unit]);

    if (input.id) {
      const p = snap.products.find((x) => x.id === input.id);
      if (!p) throw new Error('ကုန်ပစ္စည်း မတွေ့ပါ။');
      p.sku = sku;
      p.barcode = barcode;
      p.nameMm = nameMm;
      p.categoryId = input.categoryId;
      p.unit = input.unit;
      p.allowFractional = input.allowFractional;
      p.priceKyat = input.priceKyat;
      p.lowStockMilli = input.lowStockMilli;
      if (input.archived !== undefined) p.archived = input.archived;
      p.searchText = searchText;
      p.updatedAtMs = now;
      writeDemoSnapshot(snap);
      return p;
    }

    const openingStockMilli = input.openingStockMilli ?? 0;
    const p: Product = {
      id: `prod_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      sku,
      barcode,
      nameMm,
      categoryId: input.categoryId,
      unit: input.unit,
      allowFractional: input.allowFractional,
      priceKyat: input.priceKyat,
      stockMilli: openingStockMilli,
      lowStockMilli: input.lowStockMilli,
      archived: false,
      searchText,
      createdAtMs: now,
      updatedAtMs: now,
    };
    snap.products.push(p);

    if (openingStockMilli > 0) {
      snap.stockMovements.push({
        id: `mov_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        productId: p.id,
        sku: p.sku,
        productNameMm: p.nameMm,
        unit: p.unit,
        type: 'opening_stock',
        qtyDeltaMilli: openingStockMilli,
        stockBeforeMilli: 0,
        stockAfterMilli: openingStockMilli,
        referenceNumber: 'OPEN',
        reason: 'အဖွင့်လက်ကျန်',
        actorUid: actor.uid,
        actorName: actor.name,
        effectiveAtMs: now,
        idempotencyKey: `open_${p.id}`,
      });
    }

    writeDemoSnapshot(snap);
    return p;
  },

  async createCustomer(input: SaveCustomerInput, actorEmail): Promise<Customer> {
    const snap = readDemoSnapshot();
    const customer = applyCreateCustomer(snap, {
      name: input.name,
      phone: input.phone,
      address: input.address,
      notes: input.notes,
      actorEmail,
    });
    writeDemoSnapshot(snap);
    return customer;
  },

  async updateCustomer(input: SaveCustomerInput & { id: string }): Promise<Customer> {
    const snap = readDemoSnapshot();
    const customer = snap.customers.find((c) => c.id === input.id);
    if (!customer) throw new Error('ဖောက်သည် မတွေ့ပါ။');
    const name = input.name.trim().slice(0, FIELD_LIMITS.customerNameMax);
    if (!name) throw new Error('ဖောက်သည်အမည် ထည့်သွင်းပါ။');
    customer.name = name;
    customer.phone = input.phone.trim().slice(0, FIELD_LIMITS.phoneMax);
    customer.address = input.address.trim().slice(0, FIELD_LIMITS.addressMax);
    customer.notes = input.notes.trim().slice(0, FIELD_LIMITS.notesMax);
    if (input.archived !== undefined) customer.archived = input.archived;
    customer.searchText = buildSearchText([customer.code, customer.name, customer.phone, customer.address]);
    customer.updatedAtMs = Date.now();
    writeDemoSnapshot(snap);
    return customer;
  },

  async postOpeningBalance(req: OpeningBalanceRequest): Promise<{ event: LedgerEvent; duplicate: boolean }> {
    const snap = readDemoSnapshot();
    const result = applyOpeningBalance(snap, req);
    writeDemoSnapshot(snap);
    return result;
  },

  async postSale(req: SaleRequest): Promise<{ invoice: Invoice; duplicate: boolean }> {
    const snap = readDemoSnapshot();
    const result = applySale(snap, req);
    writeDemoSnapshot(snap);
    return result;
  },

  async postRepayment(req: RepaymentRequest): Promise<{ payment: Payment; duplicate: boolean }> {
    const snap = readDemoSnapshot();
    const result = applyRepayment(snap, req);
    writeDemoSnapshot(snap);
    return result;
  },

  async postStockAdjustment(req: StockAdjustmentRequest): Promise<{ movement: StockMovement; duplicate: boolean }> {
    const snap = readDemoSnapshot();
    const result = applyStockAdjustment(snap, req);
    writeDemoSnapshot(snap);
    return result;
  },

  async postReversal(req: ReversalRequest): Promise<{ reversalNumber: string; duplicate: boolean }> {
    const snap = readDemoSnapshot();
    const result = applyReversal(snap, req);
    writeDemoSnapshot(snap);
    return result;
  },

  async checkIdempotencyKey(key: string): Promise<boolean> {
    const snap = readDemoSnapshot();
    return Boolean(snap.idempotencyKeys[key]);
  },
};
