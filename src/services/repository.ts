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
import { StoreSnapshot } from '../domain/storeEngine';

export interface SaveProductInput {
  id?: string;
  sku: string;
  barcode: string;
  nameMm: string;
  categoryId: string;
  unit: string;
  allowFractional: boolean;
  priceKyat: number;
  lowStockMilli: number;
  openingStockMilli?: number;
  archived?: boolean;
}

export interface SaveCustomerInput {
  id?: string;
  name: string;
  phone: string;
  address: string;
  notes: string;
  archived?: boolean;
}

export interface StoreRepository {
  readonly mode: 'live' | 'demo';
  loadSnapshot(): Promise<StoreSnapshot>;
  saveSettings(settings: Pick<StoreSettings, 'shopName' | 'phone' | 'address' | 'receiptFooter'>, actorEmail: string): Promise<StoreSettings>;
  saveStaff(input: { email: string; displayName: string; role: UserRole; active: boolean }, actorEmail: string): Promise<StaffMember>;
  saveCategory(input: { id?: string; nameMm: string; sortOrder?: number; archived?: boolean }): Promise<Category>;
  saveProduct(input: SaveProductInput, actor: { uid: string; name: string }): Promise<Product>;
  createCustomer(input: SaveCustomerInput, actorEmail: string): Promise<Customer>;
  updateCustomer(input: SaveCustomerInput & { id: string }): Promise<Customer>;
  postOpeningBalance(req: OpeningBalanceRequest): Promise<{ event: LedgerEvent; duplicate: boolean }>;
  postSale(req: SaleRequest): Promise<{ invoice: Invoice; duplicate: boolean }>;
  postRepayment(req: RepaymentRequest): Promise<{ payment: Payment; duplicate: boolean }>;
  postStockAdjustment(req: StockAdjustmentRequest): Promise<{ movement: StockMovement; duplicate: boolean }>;
  postReversal(req: ReversalRequest): Promise<{ reversalNumber: string; duplicate: boolean }>;
  checkIdempotencyKey?(key: string): Promise<boolean>;
}
