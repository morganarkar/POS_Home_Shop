import {
  collection,
  doc,
  getDoc,
  getDocs,
  runTransaction,
  setDoc,
  updateDoc,
  limit,
  query,
  orderBy,
} from 'firebase/firestore';
import { getYangonDateKey, parseYangonEndOfDayMs } from '../domain/dates';
import { calcInvoiceTotalKyat, calcLineTotalKyat } from '../domain/money';
import {
  DEFAULT_CATEGORIES_MM,
  StoreSnapshot,
  validateStaffInput,
} from '../domain/storeEngine';
import {
  Category,
  CounterState,
  Customer,
  Invoice,
  InvoiceLine,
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
import {
  buildSearchText,
  FIELD_LIMITS,
  formatSeqCode,
  formatVoucherNumber,
} from '../domain/validation';
import {
  db,
  DEFAULT_STORE_ID,
  emailToStaffDocId,
  handleFirestoreError,
  OperationType,
} from './firebase';
import { SaveCustomerInput, SaveProductInput, StoreRepository } from './repository';

const INITIAL_COUNTERS: CounterState = {
  customerSeq: 0,
  invoiceSeq: 0,
  paymentSeq: 0,
  ledgerSeq: 0,
  openingSeq: 0,
  reversalSeq: 0,
};

function requireDb() {
  if (!db) {
    throw new Error('Firebase ချိတ်ဆက်မှု မပြည့်စုံသေးပါ။');
  }
  return db;
}

function storeBase(storeId = DEFAULT_STORE_ID) {
  return `stores/${storeId}`;
}

function newDocId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  return `${prefix}_${rand}`;
}

export async function lookupStaffRole(
  email: string,
  storeId = DEFAULT_STORE_ID
): Promise<{ active: boolean; role: UserRole } | null> {
  const firestore = requireDb();
  const staffId = emailToStaffDocId(email);
  const path = `${storeBase(storeId)}/staff/${staffId}`;
  try {
    const snap = await getDoc(doc(firestore, path));
    if (!snap.exists()) return null;
    const data = snap.data() as StaffMember;
    if (!data.active || data.email.toLowerCase() !== email.trim().toLowerCase()) {
      return null;
    }
    return { active: true, role: data.role };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

/**
 * Seeds default empty settings, counters, and starter Burmese categories once for a brand-new live store.
 * Called ONLY by the owner explicitly or when settings doc does not exist yet (<= 7 docs).
 */
export async function ensureLiveStoreInitialized(
  actorEmail: string,
  isOwner: boolean,
  storeId = DEFAULT_STORE_ID
): Promise<void> {
  if (!isOwner) return;
  const firestore = requireDb();
  const settingsPath = `${storeBase(storeId)}/meta/settings`;
  const countersPath = `${storeBase(storeId)}/meta/counters`;
  try {
    const settingsSnap = await getDoc(doc(firestore, settingsPath));
    if (!settingsSnap.exists()) {
      const now = Date.now();
      const settings: StoreSettings = {
        storeId,
        shopName: 'ဆိုင်စာရင်း',
        phone: '',
        address: '',
        receiptFooter: 'ဝယ်ယူအားပေးမှုအတွက် ကျေးဇူးတင်ပါသည်။',
        updatedAtMs: now,
        updatedBy: actorEmail,
      };
      await setDoc(doc(firestore, settingsPath), settings);

      // Seed starter categories once when initializing a new empty store
      for (let i = 0; i < DEFAULT_CATEGORIES_MM.length; i++) {
        const catId = `cat_default_${i + 1}`;
        const cat: Category = {
          id: catId,
          nameMm: DEFAULT_CATEGORIES_MM[i],
          sortOrder: i + 1,
          archived: false,
          createdAtMs: now,
          updatedAtMs: now,
        };
        await setDoc(doc(firestore, `${storeBase(storeId)}/categories/${catId}`), cat);
      }
    }

    const countersSnap = await getDoc(doc(firestore, countersPath));
    if (!countersSnap.exists()) {
      await setDoc(doc(firestore, countersPath), INITIAL_COUNTERS);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, settingsPath);
  }
}

export function createFirestoreRepository(
  userRole: UserRole,
  storeId = DEFAULT_STORE_ID
): StoreRepository {
  const base = storeBase(storeId);

  return {
    mode: 'live',

    async loadSnapshot(): Promise<StoreSnapshot> {
      const firestore = requireDb();
      const now = Date.now();
      const defaultSettings: StoreSettings = {
        storeId,
        shopName: 'ဆိုင်စာရင်း',
        phone: '',
        address: '',
        receiptFooter: 'ဝယ်ယူအားပေးမှုအတွက် ကျေးဇူးတင်ပါသည်။',
        updatedAtMs: now,
        updatedBy: 'system',
      };

      try {
        const [
          settingsSnap,
          countersSnap,
          catSnap,
          prodSnap,
          custSnap,
          invSnap,
          paySnap,
          ledSnap,
          movSnap,
          staffSnap,
        ] = await Promise.all([
          getDoc(doc(firestore, `${base}/meta/settings`)),
          getDoc(doc(firestore, `${base}/meta/counters`)),
          getDocs(query(collection(firestore, `${base}/categories`), orderBy('sortOrder'), limit(200))),
          getDocs(query(collection(firestore, `${base}/products`), limit(1000))),
          getDocs(query(collection(firestore, `${base}/customers`), limit(1000))),
          getDocs(query(collection(firestore, `${base}/invoices`), orderBy('effectiveAtMs', 'desc'), limit(2000))),
          getDocs(query(collection(firestore, `${base}/payments`), orderBy('effectiveAtMs', 'desc'), limit(2000))),
          getDocs(query(collection(firestore, `${base}/ledgerEvents`), orderBy('effectiveAtMs', 'asc'), limit(5000))),
          getDocs(query(collection(firestore, `${base}/stockMovements`), orderBy('effectiveAtMs', 'desc'), limit(1500))),
          userRole === 'owner'
            ? getDocs(query(collection(firestore, `${base}/staff`), limit(100)))
            : Promise.resolve(null),
        ]);

        return {
          settings: settingsSnap.exists() ? (settingsSnap.data() as StoreSettings) : defaultSettings,
          counters: countersSnap.exists() ? (countersSnap.data() as CounterState) : { ...INITIAL_COUNTERS },
          staff: staffSnap ? staffSnap.docs.map((d) => d.data() as StaffMember) : [],
          categories: catSnap.docs.map((d) => d.data() as Category),
          products: prodSnap.docs.map((d) => d.data() as Product),
          customers: custSnap.docs.map((d) => d.data() as Customer),
          invoices: invSnap.docs.map((d) => d.data() as Invoice),
          payments: paySnap.docs.map((d) => d.data() as Payment),
          ledgerEvents: ledSnap.docs.map((d) => d.data() as LedgerEvent),
          stockMovements: movSnap.docs.map((d) => d.data() as StockMovement),
          idempotencyKeys: {},
        };
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, base);
      }
    },

    async saveSettings(settings, actorEmail): Promise<StoreSettings> {
      const firestore = requireDb();
      const path = `${base}/meta/settings`;
      const shopName = settings.shopName.trim().slice(0, FIELD_LIMITS.shopNameMax);
      if (!shopName) throw new Error('ဆိုင်အမည် ထည့်သွင်းပါ။');
      const next: StoreSettings = {
        storeId,
        shopName,
        phone: settings.phone.trim().slice(0, FIELD_LIMITS.phoneMax),
        address: settings.address.trim().slice(0, FIELD_LIMITS.addressMax),
        receiptFooter: settings.receiptFooter.trim().slice(0, FIELD_LIMITS.receiptFooterMax),
        updatedAtMs: Date.now(),
        updatedBy: actorEmail,
      };
      try {
        await setDoc(doc(firestore, path), next);
        return next;
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, path);
      }
    },

    async saveStaff(input, actorEmail): Promise<StaffMember> {
      const firestore = requireDb();
      const clean = validateStaffInput(input.email, input.displayName);
      const id = emailToStaffDocId(clean.email);
      const path = `${base}/staff/${id}`;
      try {
        const existing = await getDoc(doc(firestore, path));
        const member: StaffMember = {
          id,
          email: clean.email,
          displayName: clean.displayName,
          role: input.role,
          active: input.active,
          addedAtMs: existing.exists() ? (existing.data() as StaffMember).addedAtMs : Date.now(),
          addedBy: existing.exists() ? (existing.data() as StaffMember).addedBy : actorEmail,
        };
        await setDoc(doc(firestore, path), member);
        return member;
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, path);
      }
    },

    async saveCategory(input): Promise<Category> {
      const firestore = requireDb();
      const nameMm = input.nameMm.trim().slice(0, FIELD_LIMITS.categoryNameMax);
      if (!nameMm) throw new Error('အမျိုးအစားအမည် ထည့်သွင်းပါ။');
      const id = input.id ?? newDocId('cat');
      const path = `${base}/categories/${id}`;
      const now = Date.now();
      try {
        if (input.id) {
          const snap = await getDoc(doc(firestore, path));
          if (!snap.exists()) throw new Error('အမျိုးအစား မတွေ့ပါ။');
          const old = snap.data() as Category;
          const updated: Category = {
            ...old,
            nameMm,
            sortOrder: input.sortOrder ?? old.sortOrder,
            archived: input.archived ?? old.archived,
            updatedAtMs: now,
          };
          await setDoc(doc(firestore, path), updated);
          return updated;
        }
        const cat: Category = {
          id,
          nameMm,
          sortOrder: input.sortOrder ?? 99,
          archived: false,
          createdAtMs: now,
          updatedAtMs: now,
        };
        await setDoc(doc(firestore, path), cat);
        return cat;
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, path);
      }
    },

    async saveProduct(input: SaveProductInput, actor): Promise<Product> {
      const firestore = requireDb();
      const sku = input.sku.trim().toUpperCase().slice(0, FIELD_LIMITS.skuMax);
      const barcode = input.barcode.trim().slice(0, FIELD_LIMITS.barcodeMax);
      const nameMm = input.nameMm.trim().slice(0, FIELD_LIMITS.productNameMax);
      if (!sku) throw new Error('SKU ကုဒ် ထည့်သွင်းပါ။');
      if (!nameMm) throw new Error('ကုန်ပစ္စည်းအမည် ထည့်သွင်းပါ။');

      // Check SKU / barcode uniqueness across catalog
      const allSnap = await getDocs(query(collection(firestore, `${base}/products`), limit(1000)));
      const allProds = allSnap.docs.map((d) => d.data() as Product);
      if (allProds.some((p) => p.sku.toLowerCase() === sku.toLowerCase() && p.id !== input.id)) {
        throw new Error('ဤ SKU ကုဒ်ကို အသုံးပြုပြီးသား ဖြစ်ပါသည်။');
      }
      if (barcode && allProds.some((p) => p.barcode === barcode && p.id !== input.id)) {
        throw new Error('ဤ Barcode နံပါတ်ကို အသုံးပြုပြီးသား ဖြစ်ပါသည်။');
      }

      const id = input.id ?? newDocId('prod');
      const path = `${base}/products/${id}`;
      const now = Date.now();
      const searchText = buildSearchText([sku, barcode, nameMm, input.unit]);

      try {
        if (input.id) {
          const oldSnap = await getDoc(doc(firestore, path));
          if (!oldSnap.exists()) throw new Error('ကုန်ပစ္စည်း မတွေ့ပါ။');
          const old = oldSnap.data() as Product;
          const updated: Product = {
            ...old,
            sku,
            barcode,
            nameMm,
            categoryId: input.categoryId,
            unit: input.unit,
            allowFractional: input.allowFractional,
            priceKyat: input.priceKyat,
            lowStockMilli: input.lowStockMilli,
            archived: input.archived ?? old.archived,
            searchText,
            updatedAtMs: now,
          };
          await setDoc(doc(firestore, path), updated);
          return updated;
        }

        const openingStockMilli = Math.max(0, Math.round(input.openingStockMilli ?? 0));
        const product: Product = {
          id,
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
        await runTransaction(firestore, async (tx) => {
          tx.set(doc(firestore, path), product);
          if (openingStockMilli > 0) {
            const movId = newDocId('mov');
            const mov: StockMovement = {
              id: movId,
              productId: product.id,
              sku: product.sku,
              productNameMm: product.nameMm,
              unit: product.unit,
              type: 'opening_stock',
              qtyDeltaMilli: openingStockMilli,
              stockBeforeMilli: 0,
              stockAfterMilli: openingStockMilli,
              referenceNumber: 'OPEN',
              reason: 'အဖွင့်လက်ကျန်',
              actorUid: actor.uid,
              actorName: actor.name,
              effectiveAtMs: now,
              idempotencyKey: `open_${product.id}`,
            };
            tx.set(doc(firestore, `${base}/stockMovements/${movId}`), mov);
          }
        });
        return product;
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, path);
      }
    },

    async createCustomer(input: SaveCustomerInput, actorEmail): Promise<Customer> {
      const firestore = requireDb();
      const name = input.name.trim().slice(0, FIELD_LIMITS.customerNameMax);
      if (!name) throw new Error('ဖောက်သည်အမည် ထည့်သွင်းပါ။');
      const phone = input.phone.trim().slice(0, FIELD_LIMITS.phoneMax);
      const address = input.address.trim().slice(0, FIELD_LIMITS.addressMax);
      const notes = input.notes.trim().slice(0, FIELD_LIMITS.notesMax);
      const now = Date.now();
      const id = newDocId('cust');
      const countersRef = doc(firestore, `${base}/meta/counters`);
      const customerRef = doc(firestore, `${base}/customers/${id}`);

      try {
        return await runTransaction(firestore, async (tx) => {
          const cSnap = await tx.get(countersRef);
          const counters: CounterState = cSnap.exists()
            ? (cSnap.data() as CounterState)
            : { ...INITIAL_COUNTERS };
          const nextSeq = counters.customerSeq + 1;
          const code = formatSeqCode('C', nextSeq, 3);
          const customer: Customer = {
            id,
            code,
            name,
            phone,
            address,
            notes,
            archived: false,
            currentDebtKyat: 0,
            openingBalanceEntered: false,
            lastPaymentAtMs: null,
            lastPaymentAmountKyat: null,
            searchText: buildSearchText([code, name, phone, address]),
            createdAtMs: now,
            createdBy: actorEmail,
            updatedAtMs: now,
          };
          tx.set(countersRef, { ...counters, customerSeq: nextSeq });
          tx.set(customerRef, customer);
          return customer;
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `${base}/customers/${id}`);
      }
    },

    async updateCustomer(input: SaveCustomerInput & { id: string }): Promise<Customer> {
      const firestore = requireDb();
      const path = `${base}/customers/${input.id}`;
      const name = input.name.trim().slice(0, FIELD_LIMITS.customerNameMax);
      if (!name) throw new Error('ဖောက်သည်အမည် ထည့်သွင်းပါ။');
      const now = Date.now();
      try {
        const snap = await getDoc(doc(firestore, path));
        if (!snap.exists()) throw new Error('ဖောက်သည် မတွေ့ပါ။');
        const old = snap.data() as Customer;
        const phone = input.phone.trim().slice(0, FIELD_LIMITS.phoneMax);
        const address = input.address.trim().slice(0, FIELD_LIMITS.addressMax);
        const notes = input.notes.trim().slice(0, FIELD_LIMITS.notesMax);
        const searchText = buildSearchText([old.code, name, phone, address]);

        if (userRole === 'owner' && input.archived !== undefined) {
          await updateDoc(doc(firestore, path), {
            name,
            phone,
            address,
            notes,
            archived: input.archived,
            searchText,
            updatedAtMs: now,
          });
          return { ...old, name, phone, address, notes, archived: input.archived, searchText, updatedAtMs: now };
        }
        await updateDoc(doc(firestore, path), {
          name,
          phone,
          address,
          notes,
          searchText,
          updatedAtMs: now,
        });
        return { ...old, name, phone, address, notes, searchText, updatedAtMs: now };
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    },

    async postOpeningBalance(req: OpeningBalanceRequest): Promise<{ event: LedgerEvent; duplicate: boolean }> {
      const firestore = requireDb();
      const idemRef = doc(firestore, `${base}/idempotencyKeys/${req.idempotencyKey}`);
      const countersRef = doc(firestore, `${base}/meta/counters`);
      const customerRef = doc(firestore, `${base}/customers/${req.customerId}`);

      try {
        return await runTransaction(firestore, async (tx) => {
          const idemSnap = await tx.get(idemRef);
          if (idemSnap.exists()) {
            const oldEv = await tx.get(doc(firestore, `${base}/ledgerEvents/${idemSnap.data().resultId}`));
            if (oldEv.exists()) {
              return { event: oldEv.data() as LedgerEvent, duplicate: true };
            }
          }

          const [custSnap, cSnap] = await Promise.all([tx.get(customerRef), tx.get(countersRef)]);
          if (!custSnap.exists()) throw new Error('ဖောက်သည် မတွေ့ပါ။');
          const customer = custSnap.data() as Customer;
          if (customer.openingBalanceEntered) {
            throw new Error('ဤဖောက်သည်အတွက် စာအုပ်ဟောင်း အဖွင့်လက်ကျန် ထည့်သွင်းပြီးသား ဖြစ်ပါသည်။');
          }
          if (!Number.isSafeInteger(req.amountKyat) || req.amountKyat <= 0) {
            throw new Error('အဖွင့်အကြွေးပမာဏသည် သုညထက် ကြီးရပါမည်။');
          }

          const counters: CounterState = cSnap.exists() ? (cSnap.data() as CounterState) : { ...INITIAL_COUNTERS };
          const openingSeq = counters.openingSeq + 1;
          const ledgerSeq = counters.ledgerSeq + 1;
          const effectiveAtMs = parseYangonEndOfDayMs(req.effectiveDateKey);
          const businessDate = getYangonDateKey(effectiveAtMs);
          const voucherNumber = formatVoucherNumber('OPN', businessDate, openingSeq);
          const eventId = newDocId('opn');

          const event: LedgerEvent = {
            id: eventId,
            customerId: customer.id,
            customerCode: customer.code,
            type: 'opening_balance',
            voucherNumber,
            sourceId: eventId,
            reversedSourceId: null,
            idempotencyKey: req.idempotencyKey,
            businessDate,
            effectiveAtMs,
            sequenceNumber: ledgerSeq,
            saleTotalKyat: 0,
            paidAtCheckoutKyat: 0,
            newDebtKyat: 0,
            repaymentKyat: 0,
            correctionKyat: 0,
            debtDeltaKyat: req.amountKyat,
            note: req.note.trim().slice(0, FIELD_LIMITS.notesMax),
            actorUid: req.actorUid,
            actorName: req.actorName,
          };

          tx.set(countersRef, { ...counters, openingSeq, ledgerSeq });
          tx.set(doc(firestore, `${base}/ledgerEvents/${eventId}`), event);
          tx.update(customerRef, {
            currentDebtKyat: customer.currentDebtKyat + req.amountKyat,
            openingBalanceEntered: true,
            updatedAtMs: Date.now(),
          });
          tx.set(idemRef, {
            key: req.idempotencyKey,
            operationType: 'opening_balance',
            resultId: eventId,
            resultNumber: voucherNumber,
            createdAtMs: Date.now(),
          });

          return { event, duplicate: false };
        });
      } catch (err) {
        if (err instanceof Error && !err.message.includes('permission')) {
          throw err;
        }
        handleFirestoreError(err, OperationType.WRITE, `${base}/ledgerEvents`);
      }
    },

    async postSale(req: SaleRequest): Promise<{ invoice: Invoice; duplicate: boolean }> {
      const firestore = requireDb();
      const idemRef = doc(firestore, `${base}/idempotencyKeys/${req.idempotencyKey}`);
      const countersRef = doc(firestore, `${base}/meta/counters`);

      try {
        return await runTransaction(firestore, async (tx) => {
          const idemSnap = await tx.get(idemRef);
          if (idemSnap.exists()) {
            const oldInvSnap = await tx.get(doc(firestore, `${base}/invoices/${idemSnap.data().resultId}`));
            if (oldInvSnap.exists()) {
              return { invoice: oldInvSnap.data() as Invoice, duplicate: true };
            }
          }

          if (!req.lines || req.lines.length === 0) {
            throw new Error('ရောင်းချမည့် ကုန်ပစ္စည်း မရှိပါ။');
          }

          const qtyByProduct = new Map<string, number>();
          for (const line of req.lines) {
            if (!Number.isSafeInteger(line.qtyMilli) || line.qtyMilli <= 0) {
              throw new Error('အရေအတွက် မမှန်ပါ။');
            }
            qtyByProduct.set(line.productId, (qtyByProduct.get(line.productId) ?? 0) + line.qtyMilli);
          }

          const productIds = [...qtyByProduct.keys()];
          const [countersSnap, custSnap, ...prodSnaps] = await Promise.all([
            tx.get(countersRef),
            req.customerId ? tx.get(doc(firestore, `${base}/customers/${req.customerId}`)) : Promise.resolve(null),
            ...productIds.map((pid) => tx.get(doc(firestore, `${base}/products/${pid}`))),
          ]);

          const lines: InvoiceLine[] = [];
          const prodUpdates: Array<{ product: Product; qtyMilli: number; before: number; after: number }> = [];

          for (let i = 0; i < productIds.length; i++) {
            const pSnap = prodSnaps[i];
            if (!pSnap.exists()) throw new Error('ကုန်ပစ္စည်း မတွေ့ပါ။');
            const product = pSnap.data() as Product;
            if (product.archived) throw new Error(`${product.nameMm} ကို ပိတ်သိမ်းထားပါသည်။`);
            const qtyMilli = qtyByProduct.get(product.id)!;
            if (!product.allowFractional && qtyMilli % 1000 !== 0) {
              throw new Error(`${product.nameMm} အတွက် ကိန်းပြည့်အရေအတွက်သာ ထည့်သွင်းနိုင်ပါသည်။`);
            }
            if (product.stockMilli < qtyMilli) {
              throw new Error(`${product.nameMm} လက်ကျန် မလုံလောက်ပါ။`);
            }
            lines.push({
              productId: product.id,
              sku: product.sku,
              nameMm: product.nameMm,
              unit: product.unit,
              qtyMilli,
              unitPriceKyat: product.priceKyat,
              lineTotalKyat: calcLineTotalKyat(product.priceKyat, qtyMilli),
            });
            prodUpdates.push({
              product,
              qtyMilli,
              before: product.stockMilli,
              after: product.stockMilli - qtyMilli,
            });
          }

          const totalKyat = calcInvoiceTotalKyat(lines);
          const paid = req.paidAtCheckoutKyat;
          if (!Number.isSafeInteger(paid) || paid < 0 || paid > totalKyat) {
            throw new Error('ယခုပေးငွေသည် ၀ နှင့် စုစုပေါင်းကျသင့်ငွေ ကြားတွင် ရှိရပါမည်။');
          }
          if (req.paymentMode === 'cash' && paid !== totalKyat) {
            throw new Error('လက်ငင်းအရောင်းတွင် ကျသင့်ငွေအပြည့် ပေးချေရပါမည်။');
          }
          if (req.paymentMode === 'credit' && paid !== 0) {
            throw new Error('အကြွေးအရောင်းတွင် ယခုပေးငွေသည် သုည ဖြစ်ရပါမည်။ တစ်စိတ်တစ်ပိုင်းပေးလိုပါက တစ်စိတ်တစ်ပိုင်းပေးချေ ကို ရွေးပါ။');
          }
          if (!Number.isSafeInteger(req.cashTenderedKyat) || req.cashTenderedKyat < 0) {
            throw new Error('ပေးသည့်ငွေ မမှန်ပါ။');
          }
          const debtAddedKyat = totalKyat - paid;
          const cashTendered = Math.max(req.cashTenderedKyat, paid);
          const changeKyat = cashTendered - paid;

          let customer: Customer | null = null;
          if (req.customerId) {
            if (!custSnap || !custSnap.exists()) throw new Error('ဖောက်သည် မတွေ့ပါ။');
            customer = custSnap.data() as Customer;
          }
          if (debtAddedKyat > 0 && !customer) {
            throw new Error('အကြွေးရောင်းရန် ဖောက်သည်ကို ဦးစွာ ရွေးချယ်ပါ။');
          }

          const counters: CounterState = countersSnap.exists()
            ? (countersSnap.data() as CounterState)
            : { ...INITIAL_COUNTERS };
          const invoiceSeq = counters.invoiceSeq + 1;
          const ledgerSeq = counters.ledgerSeq + 1;
          const effectiveAtMs = Date.now();
          const businessDate = getYangonDateKey(effectiveAtMs);
          const invoiceNumber = formatVoucherNumber('INV', businessDate, invoiceSeq);
          const invoiceId = newDocId('inv');

          const invoice: Invoice = {
            id: invoiceId,
            invoiceNumber,
            idempotencyKey: req.idempotencyKey,
            businessDate,
            effectiveAtMs,
            sequenceNumber: ledgerSeq,
            cashierUid: req.actorUid,
            cashierName: req.actorName,
            customerId: customer?.id ?? null,
            customerCode: customer?.code ?? null,
            customerName: customer?.name ?? null,
            paymentMode: req.paymentMode,
            paymentMethod: req.paymentMethod,
            lines,
            totalKyat,
            paidAtCheckoutKyat: paid,
            cashTenderedKyat: cashTendered,
            changeKyat,
            debtAddedKyat,
            note: req.note.trim().slice(0, FIELD_LIMITS.notesMax),
            reversed: false,
            reversalId: null,
            reversedAtMs: null,
            reversedBy: null,
            reversalReason: null,
          };

          tx.set(countersRef, { ...counters, invoiceSeq, ledgerSeq });
          tx.set(doc(firestore, `${base}/invoices/${invoiceId}`), invoice);

          for (const upd of prodUpdates) {
            tx.update(doc(firestore, `${base}/products/${upd.product.id}`), {
              stockMilli: upd.after,
              updatedAtMs: effectiveAtMs,
            });
            const movId = newDocId('mov');
            const mov: StockMovement = {
              id: movId,
              productId: upd.product.id,
              sku: upd.product.sku,
              productNameMm: upd.product.nameMm,
              unit: upd.product.unit,
              type: 'sale_out',
              qtyDeltaMilli: -upd.qtyMilli,
              stockBeforeMilli: upd.before,
              stockAfterMilli: upd.after,
              referenceNumber: invoiceNumber,
              reason: 'အရောင်းဘောက်ချာ',
              actorUid: req.actorUid,
              actorName: req.actorName,
              effectiveAtMs,
              idempotencyKey: `${req.idempotencyKey}_${upd.product.id}`,
            };
            tx.set(doc(firestore, `${base}/stockMovements/${movId}`), mov);
          }

          if (customer) {
            const ledId = newDocId('led');
            const ledgerEv: LedgerEvent = {
              id: ledId,
              customerId: customer.id,
              customerCode: customer.code,
              type: 'sale_credit',
              voucherNumber: invoiceNumber,
              sourceId: invoice.id,
              reversedSourceId: null,
              idempotencyKey: req.idempotencyKey,
              businessDate,
              effectiveAtMs,
              sequenceNumber: ledgerSeq,
              saleTotalKyat: totalKyat,
              paidAtCheckoutKyat: paid,
              newDebtKyat: debtAddedKyat,
              repaymentKyat: 0,
              correctionKyat: 0,
              debtDeltaKyat: debtAddedKyat,
              note: req.note.trim().slice(0, FIELD_LIMITS.notesMax),
              actorUid: req.actorUid,
              actorName: req.actorName,
            };
            tx.set(doc(firestore, `${base}/ledgerEvents/${ledId}`), ledgerEv);
            if (debtAddedKyat > 0) {
              tx.update(doc(firestore, `${base}/customers/${customer.id}`), {
                currentDebtKyat: customer.currentDebtKyat + debtAddedKyat,
                updatedAtMs: effectiveAtMs,
              });
            }
          }

          tx.set(idemRef, {
            key: req.idempotencyKey,
            operationType: 'sale',
            resultId: invoiceId,
            resultNumber: invoiceNumber,
            createdAtMs: effectiveAtMs,
          });

          return { invoice, duplicate: false };
        });
      } catch (err) {
        if (err instanceof Error && !err.message.toLowerCase().includes('permission')) {
          throw err;
        }
        handleFirestoreError(err, OperationType.WRITE, `${base}/invoices`);
      }
    },

    async postRepayment(req: RepaymentRequest): Promise<{ payment: Payment; duplicate: boolean }> {
      const firestore = requireDb();
      const idemRef = doc(firestore, `${base}/idempotencyKeys/${req.idempotencyKey}`);
      const countersRef = doc(firestore, `${base}/meta/counters`);
      const customerRef = doc(firestore, `${base}/customers/${req.customerId}`);

      try {
        return await runTransaction(firestore, async (tx) => {
          const idemSnap = await tx.get(idemRef);
          if (idemSnap.exists()) {
            const oldPay = await tx.get(doc(firestore, `${base}/payments/${idemSnap.data().resultId}`));
            if (oldPay.exists()) {
              return { payment: oldPay.data() as Payment, duplicate: true };
            }
          }

          const [custSnap, countersSnap] = await Promise.all([tx.get(customerRef), tx.get(countersRef)]);
          if (!custSnap.exists()) throw new Error('ဖောက်သည် မတွေ့ပါ။');
          const customer = custSnap.data() as Customer;

          if (!Number.isSafeInteger(req.amountKyat) || req.amountKyat <= 0) {
            throw new Error('အကြွေးဆပ်ငွေသည် သုညထက် ကြီးရပါမည်။');
          }
          if (req.amountKyat > customer.currentDebtKyat) {
            throw new Error(
              `လက်ရှိအကြွေး (${customer.currentDebtKyat.toLocaleString('en-US')} ကျပ်) ထက် ပိုဆပ်၍ မရပါ။`
            );
          }

          const counters: CounterState = countersSnap.exists()
            ? (countersSnap.data() as CounterState)
            : { ...INITIAL_COUNTERS };
          const paymentSeq = counters.paymentSeq + 1;
          const ledgerSeq = counters.ledgerSeq + 1;
          const effectiveAtMs = Date.now();
          const businessDate = getYangonDateKey(effectiveAtMs);
          const receiptNumber = formatVoucherNumber('PAY', businessDate, paymentSeq);
          const paymentId = newDocId('pay');

          const debtBeforeKyat = customer.currentDebtKyat;
          const debtAfterKyat = debtBeforeKyat - req.amountKyat;

          const payment: Payment = {
            id: paymentId,
            receiptNumber,
            idempotencyKey: req.idempotencyKey,
            businessDate,
            effectiveAtMs,
            sequenceNumber: ledgerSeq,
            customerId: customer.id,
            customerCode: customer.code,
            customerName: customer.name,
            amountKyat: req.amountKyat,
            debtBeforeKyat,
            debtAfterKyat,
            method: req.method,
            reference: req.reference.trim().slice(0, FIELD_LIMITS.referenceMax),
            note: req.note.trim().slice(0, FIELD_LIMITS.notesMax),
            staffUid: req.actorUid,
            staffName: req.actorName,
            reversed: false,
            reversalId: null,
            reversedAtMs: null,
            reversedBy: null,
            reversalReason: null,
          };

          const ledId = newDocId('led');
          const ledgerEv: LedgerEvent = {
            id: ledId,
            customerId: customer.id,
            customerCode: customer.code,
            type: 'repayment',
            voucherNumber: receiptNumber,
            sourceId: paymentId,
            reversedSourceId: null,
            idempotencyKey: req.idempotencyKey,
            businessDate,
            effectiveAtMs,
            sequenceNumber: ledgerSeq,
            saleTotalKyat: 0,
            paidAtCheckoutKyat: 0,
            newDebtKyat: 0,
            repaymentKyat: req.amountKyat,
            correctionKyat: 0,
            debtDeltaKyat: -req.amountKyat,
            note: req.note.trim().slice(0, FIELD_LIMITS.notesMax),
            actorUid: req.actorUid,
            actorName: req.actorName,
          };

          tx.set(countersRef, { ...counters, paymentSeq, ledgerSeq });
          tx.set(doc(firestore, `${base}/payments/${paymentId}`), payment);
          tx.set(doc(firestore, `${base}/ledgerEvents/${ledId}`), ledgerEv);
          tx.update(customerRef, {
            currentDebtKyat: debtAfterKyat,
            lastPaymentAtMs: effectiveAtMs,
            lastPaymentAmountKyat: req.amountKyat,
            updatedAtMs: effectiveAtMs,
          });
          tx.set(idemRef, {
            key: req.idempotencyKey,
            operationType: 'repayment',
            resultId: paymentId,
            resultNumber: receiptNumber,
            createdAtMs: effectiveAtMs,
          });

          return { payment, duplicate: false };
        });
      } catch (err) {
        if (err instanceof Error && !err.message.toLowerCase().includes('permission')) {
          throw err;
        }
        handleFirestoreError(err, OperationType.WRITE, `${base}/payments`);
      }
    },

    async postStockAdjustment(req: StockAdjustmentRequest): Promise<{ movement: StockMovement; duplicate: boolean }> {
      const firestore = requireDb();
      const idemRef = doc(firestore, `${base}/idempotencyKeys/${req.idempotencyKey}`);
      const prodRef = doc(firestore, `${base}/products/${req.productId}`);

      try {
        return await runTransaction(firestore, async (tx) => {
          const idemSnap = await tx.get(idemRef);
          if (idemSnap.exists()) {
            const oldMov = await tx.get(doc(firestore, `${base}/stockMovements/${idemSnap.data().resultId}`));
            if (oldMov.exists()) {
              return { movement: oldMov.data() as StockMovement, duplicate: true };
            }
          }

          const pSnap = await tx.get(prodRef);
          if (!pSnap.exists()) throw new Error('ကုန်ပစ္စည်း မတွေ့ပါ။');
          const product = pSnap.data() as Product;
          if (!Number.isSafeInteger(req.qtyDeltaMilli) || req.qtyDeltaMilli === 0) {
            throw new Error('အရေအတွက်သည် သုည မဖြစ်ရပါ။');
          }
          const after = product.stockMilli + req.qtyDeltaMilli;
          if (after < 0) throw new Error('လက်ကျန်အရေအတွက် အနုတ်မဖြစ်နိုင်ပါ။');
          const reason = req.reason.trim().slice(0, FIELD_LIMITS.reasonMax);
          if (req.type === 'adjustment' && !reason) {
            throw new Error('ညှိနှိုင်းရခြင်း အကြောင်းရင်း ရေးသားပါ။');
          }

          const effectiveAtMs = Date.now();
          const movId = newDocId('mov');
          const mov: StockMovement = {
            id: movId,
            productId: product.id,
            sku: product.sku,
            productNameMm: product.nameMm,
            unit: product.unit,
            type: req.type,
            qtyDeltaMilli: req.qtyDeltaMilli,
            stockBeforeMilli: product.stockMilli,
            stockAfterMilli: after,
            referenceNumber: req.type === 'stock_receipt' ? 'IN' : req.type === 'opening_stock' ? 'OPEN' : 'ADJ',
            reason: reason || (req.type === 'opening_stock' ? 'အဖွင့်လက်ကျန်' : 'ပစ္စည်းအဝင်'),
            actorUid: req.actorUid,
            actorName: req.actorName,
            effectiveAtMs,
            idempotencyKey: req.idempotencyKey,
          };

          tx.update(prodRef, { stockMilli: after, updatedAtMs: effectiveAtMs });
          tx.set(doc(firestore, `${base}/stockMovements/${movId}`), mov);
          tx.set(idemRef, {
            key: req.idempotencyKey,
            operationType: 'stock_adjustment',
            resultId: movId,
            resultNumber: mov.referenceNumber,
            createdAtMs: effectiveAtMs,
          });
          return { movement: mov, duplicate: false };
        });
      } catch (err) {
        if (err instanceof Error && !err.message.toLowerCase().includes('permission')) {
          throw err;
        }
        handleFirestoreError(err, OperationType.WRITE, `${base}/stockMovements`);
      }
    },

    async postReversal(req: ReversalRequest): Promise<{ reversalNumber: string; duplicate: boolean }> {
      const firestore = requireDb();
      const idemRef = doc(firestore, `${base}/idempotencyKeys/${req.idempotencyKey}`);
      const countersRef = doc(firestore, `${base}/meta/counters`);
      const reason = req.reason.trim().slice(0, FIELD_LIMITS.reasonMax);
      if (!reason) throw new Error('ပယ်ဖျက်ရခြင်း အကြောင်းရင်း ထည့်သွင်းပါ။');

      try {
        return await runTransaction(firestore, async (tx) => {
          const revLockKey = `revlock_${req.targetId}`.slice(0, 120);
          const revLockRef = doc(firestore, `${base}/idempotencyKeys/${revLockKey}`);
          const [idemSnap, revLockSnap, cSnap] = await Promise.all([
            tx.get(idemRef),
            tx.get(revLockRef),
            tx.get(countersRef),
          ]);
          if (idemSnap.exists()) {
            return { reversalNumber: idemSnap.data().resultNumber as string, duplicate: true };
          }
          if (revLockSnap.exists()) {
            throw new Error('ဤစာရင်းကို ပယ်ဖျက်ပြီးသား ဖြစ်ပါသည်။ နှစ်ကြိမ်ပယ်ဖျက်၍ မရပါ။');
          }
          const counters: CounterState = cSnap.exists() ? (cSnap.data() as CounterState) : { ...INITIAL_COUNTERS };
          const reversalSeq = counters.reversalSeq + 1;
          const ledgerSeq = counters.ledgerSeq + 1;
          const effectiveAtMs = Date.now();
          const businessDate = getYangonDateKey(effectiveAtMs);
          const reversalNumber = formatVoucherNumber('REV', businessDate, reversalSeq);
          const reversalId = newDocId('rev');

          if (req.targetType === 'invoice') {
            const invRef = doc(firestore, `${base}/invoices/${req.targetId}`);
            const invSnap = await tx.get(invRef);
            if (!invSnap.exists()) throw new Error('ဘောက်ချာ မတွေ့ပါ။');
            const inv = invSnap.data() as Invoice;
            if (inv.reversed) throw new Error('ဤဘောက်ချာကို ပယ်ဖျက်ပြီးသား ဖြစ်ပါသည်။');

            const custRef = inv.customerId ? doc(firestore, `${base}/customers/${inv.customerId}`) : null;
            const [custSnap, ...prodSnaps] = await Promise.all([
              custRef ? tx.get(custRef) : Promise.resolve(null),
              ...inv.lines.map((l) => tx.get(doc(firestore, `${base}/products/${l.productId}`))),
            ]);

            if (inv.customerId && inv.debtAddedKyat > 0) {
              if (!custSnap || !custSnap.exists()) throw new Error('ဖောက်သည် မတွေ့ပါ။');
              const cust = custSnap.data() as Customer;
              if (cust.currentDebtKyat - inv.debtAddedKyat < 0) {
                throw new Error(
                  'ဤအရောင်းဘောက်ချာကို ပယ်ဖျက်ပါက ဖောက်သည်အကြွေး အနုတ်ဖြစ်သွားပါမည်။ ဆက်စပ်နေသော အကြွေးဆပ်ငွေကို အရင်ပယ်ဖျက်ပေးပါ။'
                );
              }
              tx.update(custRef!, {
                currentDebtKyat: cust.currentDebtKyat - inv.debtAddedKyat,
                updatedAtMs: effectiveAtMs,
              });
            }

            for (let i = 0; i < inv.lines.length; i++) {
              const line = inv.lines[i];
              const pSnap = prodSnaps[i];
              if (pSnap.exists()) {
                const prod = pSnap.data() as Product;
                const after = prod.stockMilli + line.qtyMilli;
                tx.update(doc(firestore, `${base}/products/${prod.id}`), {
                  stockMilli: after,
                  updatedAtMs: effectiveAtMs,
                });
                const movId = newDocId('mov');
                tx.set(doc(firestore, `${base}/stockMovements/${movId}`), {
                  id: movId,
                  productId: prod.id,
                  sku: prod.sku,
                  productNameMm: prod.nameMm,
                  unit: prod.unit,
                  type: 'reversal_sale',
                  qtyDeltaMilli: line.qtyMilli,
                  stockBeforeMilli: prod.stockMilli,
                  stockAfterMilli: after,
                  referenceNumber: `${reversalNumber} (${inv.invoiceNumber})`,
                  reason,
                  actorUid: req.actorUid,
                  actorName: req.actorName,
                  effectiveAtMs,
                  idempotencyKey: `${req.idempotencyKey}_${prod.id}`,
                } satisfies StockMovement);
              }
            }

            tx.update(invRef, {
              reversed: true,
              reversalId,
              reversedAtMs: effectiveAtMs,
              reversedBy: req.actorName,
              reversalReason: reason,
            });

            if (inv.customerId && inv.customerCode) {
              tx.set(doc(firestore, `${base}/ledgerEvents/${reversalId}`), {
                id: reversalId,
                customerId: inv.customerId,
                customerCode: inv.customerCode,
                type: 'reversal_sale',
                voucherNumber: `${reversalNumber} (${inv.invoiceNumber})`,
                sourceId: reversalId,
                reversedSourceId: inv.id,
                idempotencyKey: req.idempotencyKey,
                businessDate,
                effectiveAtMs,
                sequenceNumber: ledgerSeq,
                saleTotalKyat: -inv.totalKyat,
                paidAtCheckoutKyat: -inv.paidAtCheckoutKyat,
                newDebtKyat: 0,
                repaymentKyat: 0,
                correctionKyat: -inv.debtAddedKyat,
                debtDeltaKyat: -inv.debtAddedKyat,
                note: reason,
                actorUid: req.actorUid,
                actorName: req.actorName,
              } satisfies LedgerEvent);
            }
          } else if (req.targetType === 'payment') {
            const payRef = doc(firestore, `${base}/payments/${req.targetId}`);
            const paySnap = await tx.get(payRef);
            if (!paySnap.exists()) throw new Error('ငွေလက်ခံဘောက်ချာ မတွေ့ပါ။');
            const pay = paySnap.data() as Payment;
            if (pay.reversed) throw new Error('ဤငွေလက်ခံဘောက်ချာကို ပယ်ဖျက်ပြီးသား ဖြစ်ပါသည်။');

            const custRef = doc(firestore, `${base}/customers/${pay.customerId}`);
            const custSnap = await tx.get(custRef);
            if (!custSnap.exists()) throw new Error('ဖောက်သည် မတွေ့ပါ။');
            const cust = custSnap.data() as Customer;

            tx.update(payRef, {
              reversed: true,
              reversalId,
              reversedAtMs: effectiveAtMs,
              reversedBy: req.actorName,
              reversalReason: reason,
            });
            tx.update(custRef, {
              currentDebtKyat: cust.currentDebtKyat + pay.amountKyat,
              updatedAtMs: effectiveAtMs,
            });
            tx.set(doc(firestore, `${base}/ledgerEvents/${reversalId}`), {
              id: reversalId,
              customerId: cust.id,
              customerCode: cust.code,
              type: 'reversal_repayment',
              voucherNumber: `${reversalNumber} (${pay.receiptNumber})`,
              sourceId: reversalId,
              reversedSourceId: pay.id,
              idempotencyKey: req.idempotencyKey,
              businessDate,
              effectiveAtMs,
              sequenceNumber: ledgerSeq,
              saleTotalKyat: 0,
              paidAtCheckoutKyat: 0,
              newDebtKyat: 0,
              repaymentKyat: 0,
              correctionKyat: pay.amountKyat,
              debtDeltaKyat: pay.amountKyat,
              note: reason,
              actorUid: req.actorUid,
              actorName: req.actorName,
            } satisfies LedgerEvent);
          } else {
            const opnSnap = await tx.get(doc(firestore, `${base}/ledgerEvents/${req.targetId}`));
            if (!opnSnap.exists()) throw new Error('အဖွင့်လက်ကျန်မှတ်တမ်း မတွေ့ပါ။');
            const opn = opnSnap.data() as LedgerEvent;
            if (opn.type !== 'opening_balance') throw new Error('မှတ်တမ်းအမျိုးအစား မမှန်ပါ။');
            const custRef = doc(firestore, `${base}/customers/${opn.customerId}`);
            const custSnap = await tx.get(custRef);
            if (!custSnap.exists()) throw new Error('ဖောက်သည် မတွေ့ပါ။');
            const cust = custSnap.data() as Customer;
            if (!cust.openingBalanceEntered) {
              throw new Error('ဤအဖွင့်လက်ကျန်ကို ပယ်ဖျက်ပြီးသား ဖြစ်ပါသည်။');
            }
            if (cust.currentDebtKyat - opn.debtDeltaKyat < 0) {
              throw new Error('အဖွင့်လက်ကျန်ကို ပယ်ဖျက်ပါက အကြွေး အနုတ်ဖြစ်သွားပါမည်။ ဆက်စပ်နေသော ဆပ်ငွေများကို အရင်ပယ်ဖျက်ပေးပါ။');
            }
            tx.update(custRef, {
              currentDebtKyat: cust.currentDebtKyat - opn.debtDeltaKyat,
              openingBalanceEntered: false,
              updatedAtMs: effectiveAtMs,
            });
            tx.set(doc(firestore, `${base}/ledgerEvents/${reversalId}`), {
              id: reversalId,
              customerId: cust.id,
              customerCode: cust.code,
              type: 'reversal_opening',
              voucherNumber: `${reversalNumber} (${opn.voucherNumber})`,
              sourceId: reversalId,
              reversedSourceId: opn.id,
              idempotencyKey: req.idempotencyKey,
              businessDate,
              effectiveAtMs,
              sequenceNumber: ledgerSeq,
              saleTotalKyat: 0,
              paidAtCheckoutKyat: 0,
              newDebtKyat: 0,
              repaymentKyat: 0,
              correctionKyat: -opn.debtDeltaKyat,
              debtDeltaKyat: -opn.debtDeltaKyat,
              note: reason,
              actorUid: req.actorUid,
              actorName: req.actorName,
            } satisfies LedgerEvent);
          }

          tx.set(countersRef, { ...counters, reversalSeq, ledgerSeq });
          tx.set(idemRef, {
            key: req.idempotencyKey,
            operationType: 'reversal',
            resultId: reversalId,
            resultNumber: reversalNumber,
            createdAtMs: effectiveAtMs,
          });
          tx.set(revLockRef, {
            key: revLockKey,
            operationType: 'reversal_lock',
            resultId: reversalId,
            resultNumber: reversalNumber,
            createdAtMs: effectiveAtMs,
          });
          return { reversalNumber, duplicate: false };
        });
      } catch (err) {
        if (err instanceof Error && !err.message.toLowerCase().includes('permission')) {
          throw err;
        }
        handleFirestoreError(err, OperationType.WRITE, `${base}/ledgerEvents`);
      }
    },

    async checkIdempotencyKey(key: string): Promise<boolean> {
      const firestore = requireDb();
      const snap = await getDoc(doc(firestore, `${base}/idempotencyKeys/${key}`));
      return snap.exists();
    },
  };
}
