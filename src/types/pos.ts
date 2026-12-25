import type { ConversionSettings } from '../lib/conversions';

export type Category =
  | 'Upholstery & Sofa'
  | 'Carpets & Mats'
  | 'Auto & Bike Rexine'
  | 'Genuine Leathers'
  | 'Foam & Padding'
  | 'Zippers & Fasteners'
  | 'Clips & Hardware'
  | 'Adhesives & Tools';

export const CATEGORIES: Category[] = [
  'Upholstery & Sofa',
  'Carpets & Mats',
  'Auto & Bike Rexine',
  'Genuine Leathers',
  'Foam & Padding',
  'Zippers & Fasteners',
  'Clips & Hardware',
  'Adhesives & Tools',
];

export type MeasurementUnit =
  | 'meter'
  | 'yard'
  | 'foot'
  | 'feet_inches'
  | 'inch'
  | 'sq.ft'
  | 'pcs'
  | 'pkt'
  | 'roll'
  | 'noz'
  | 'dozen'
  | 'bundle'
  | 'set'
  | 'sheet'
  | 'can'
  | 'spool';

export interface Outlet {
  id: string;
  name: string;
  shortName: string;
  /** Trading name on this shop's receipts, when it differs from the business name. */
  brand?: string;
  code: string;
  address: string;
  phone: string;
  vatRegNo: string;
  isWarehouse?: boolean;
  /** What the owner set for this shop's invoices and quotations. */
  letterhead?: Letterhead;
  /** How this shop's papers are numbered; the system's own format when not set. */
  numbering?: { invoice?: NumberRule; quotation?: NumberRule };
}

export interface NumberRule {
  /** May hold {YYYY}, {YY}, {MM} and {DD}. */
  prefix: string;
  start: number;
  digits: number;
}

export interface Letterhead {
  name?: string;
  tagline?: string;
  address?: string;
  phone?: string;
  email?: string;
  website?: string;
  regNo?: string;
  /** Pictures are kept as data URLs, so papers can be made with no internet. */
  logo?: string;
  signature?: string;
  signedBy?: string;
  footer?: string;
  bank?: string;
  invoiceTerms?: string;
  quotationTerms?: string;
  colour?: string;
}

export interface PaperLine {
  id: string;
  productId?: string;
  name: string;
  qty: number;
  unit: string;
  price: number;
}

/** unpaid, credit, paid, cancelled: invoices. open, accepted, cancelled: quotations. */
export type PaperStatus = 'unpaid' | 'credit' | 'paid' | 'cancelled' | 'open' | 'accepted';

/** An invoice or quotation. */
export interface SalesPaper {
  id: string;
  kind: 'invoice' | 'quotation';
  number: string;
  outletId: string;
  date: string; // ISO
  until?: string; // pay by, or valid until
  customerId?: string;
  customerName: string;
  customerPhone?: string;
  customerEmail?: string;
  customerAddress?: string;
  lines: PaperLine[];
  discount: number;
  vat: number; // percent
  note?: string;
  status: PaperStatus;
  /** The sale this invoice is for. Its items and payment are then taken from the sale. */
  orderId?: string;
  /** Payment slips and other files, kept in Google Drive. */
  slips: { id: string; name: string }[];
  createdBy: string;
  createdAt: string;
  updatedAt?: string;
}

export interface Product {
  id: string;
  name: string;
  brand: string; // manufacturer, origin, or brand (e.g. 'Deen Exclusive', 'Dunlop', 'YKK', 'Italian Nappa')
  barcode: string;
  category: Category;
  materialType?: string; // e.g. 'Artificial Rexine', '100% Genuine Leather', 'High Density Polyurethane'
  colour?: string; // e.g. 'Tan Brown', 'Dark Charcoal', 'Ivory Cream'
  baseUnit: MeasurementUnit; // the pricing and stock unit (meter, yard, pcs, pkt, roll, noz, etc.)
  isLengthBased?: boolean; // whether customer can buy in meters, feet, yards, or feet+inches
  price: number; // selling price per baseUnit
  costPrice: number; // cost price per baseUnit
  taxRate: number; // percent added on top of price (0 or 18)
  stock: Record<string, number>; // outletId -> quantity on hand in baseUnit
  image?: string; // no longer shown; photos use imageUrl
  imageUrl?: string; // uploaded or linked product image
  packQuantity?: number; // e.g. 100 pcs per pkt for curtain hooks, 10 pcs for helmet clips
  reorderLevel?: number; // reorder when a store holds this much or less (falls back to settings.lowStockLevel)
  reorderQty?: number; // usual quantity to order; when empty the system suggests one
  supplierId?: string; // preferred supplier for purchase orders
  description?: string;
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  email?: string;
  address?: string;
  companyName?: string;
  notes?: string;
  creditLimit: number;
  balance: number; // amount the customer currently owes on store credit
  points: number;
  createdAt: string;
}

export interface CartLine {
  lineId?: string; // unique per cart row
  productId: string;
  name: string;
  brand: string;
  category: Category;
  colour?: string;
  image?: string;
  imageUrl?: string;
  baseUnit: MeasurementUnit;
  soldUnit: string; // 'meter' | 'foot' | 'yard' | 'feet_inches' | 'pcs' | 'pkt' | etc.
  inputQty: number; // user entered quantity (e.g. 4 for 4ft, or 8 for 8yd)
  inputInches?: number; // for compound 'feet_inches' (e.g. 4 in 4ft 4in)
  qty: number; // normalized quantity in product's baseUnit for stock and calculation
  displayQtyString: string; // e.g. "4 ft 4 in (1.32 m)" or "8 yd (7.32 m)" or "3 pkts"
  unitPrice: number; // base price per baseUnit
  customPrice?: number; // manual price override per baseUnit
  costPrice: number;
  taxRate: number;
  discountPercent: number;
  discountAmount?: number;
  packQuantity?: number; // pieces per packet, for breaking packets at the till
  lineNotes?: string;
}

export type PaymentMethod = 'cash' | 'card' | 'bank_transfer' | 'cheque' | 'credit' | 'split';

export interface PaymentBreakdown {
  cash: number;
  card: number;
  bankTransfer?: number;
  cheque?: number;
  credit: number;
}

export type OrderStatus = 'paid' | 'pending' | 'credit' | 'cancelled';
export type OrderSource = 'store' | 'remote_owner';

export interface Order {
  id: string;
  invoiceNo: string;
  outletId: string;
  shiftId: string;
  cashierName: string;
  customerId?: string;
  customerName?: string;
  customerPhone?: string;
  lines: CartLine[];
  taken?: Record<string, number>; // stock this bill really took, by product; less than sold when stock ran out
  subtotal: number;
  discount: number;
  tax: number;
  total: number;
  customDiscount?: number;
  isOverridden?: boolean;
  method: PaymentMethod;
  status: OrderStatus; // 'paid' | 'pending' | 'credit' | 'cancelled'
  source?: OrderSource; // 'remote_owner' when added from home/online
  paid: PaymentBreakdown; // how the total was settled
  tendered: number; // cash handed over
  change: number;
  cardType?: string;
  cardRef?: string;
  bankName?: string;
  bankRef?: string;
  chequeNo?: string;
  chequeDueDate?: string;
  note?: string; // owner or cashier remarks
  createdAt: string; // ISO
  updatedAt?: string;
}

export interface Supplier {
  id: string;
  name: string;
  contactPerson: string;
  phone: string;
  email?: string;
  address?: string;
  materialsSupplied: string; // e.g. "Grass Carpets & Mats", "Rexine & Cushion Foams", "Zippers & Clips"
  balance: number; // amount Deen Leather owes this supplier
  paymentTerms?: string; // e.g. "Net 30", "Cash on Delivery", "Cheque 14 days"
  notes?: string;
  createdAt: string;
}

export interface SupplierBill {
  id: string;
  supplierId: string;
  supplierName: string;
  billNo: string;
  outletId: string;
  date: string;
  items: { description: string; qty: number; unit: string; unitPrice: number; total: number }[];
  total: number;
  paid: number;
  status: 'paid' | 'partial' | 'pending';
  notes?: string;
  createdAt: string;
}

export type PurchaseOrderStatus = 'draft' | 'ordered' | 'partial' | 'received' | 'cancelled';

export interface PurchaseLine {
  productId: string;
  name: string;
  unit: MeasurementUnit;
  qtyOrdered: number;
  qtyReceived: number;
  unitCost: number;
}

export interface PurchaseOrder {
  id: string;
  poNo: string;
  supplierId: string;
  supplierName: string;
  outletId: string; // store or warehouse the goods are delivered to
  status: PurchaseOrderStatus;
  lines: PurchaseLine[];
  expectedDate?: string;
  notes?: string;
  createdBy: string;
  createdAt: string;
  updatedAt?: string;
}

/** Goods received note: the moment stock actually arrives and is counted in. */
export interface GoodsReceiptLine {
  productId: string;
  name: string;
  unit: MeasurementUnit;
  qty: number;
  unitCost: number;
}

export interface GoodsReceipt {
  id: string;
  grnNo: string;
  poId?: string;
  poNo?: string;
  supplierId: string;
  supplierName: string;
  outletId: string;
  lines: GoodsReceiptLine[];
  total: number;
  paid: number;
  supplierBillNo?: string;
  notes?: string;
  receivedBy: string;
  createdAt: string;
}

export interface CashMovement {
  type: 'in' | 'out';
  amount: number;
  reason: string;
  at: string;
}


export type ExpenseCategory =
  | 'Salaries & Wages'
  | 'Shop Rent'
  | 'Electricity & Utilities'
  | 'Transport & Delivery'
  | 'Tea, Meals & Refreshments'
  | 'Shop Maintenance & Repairs'
  | 'Advertising & Printing'
  | 'Bank Charges & Taxes'
  | 'Miscellaneous';

export const EXPENSE_CATEGORIES: ExpenseCategory[] = [
  'Salaries & Wages',
  'Shop Rent',
  'Electricity & Utilities',
  'Transport & Delivery',
  'Tea, Meals & Refreshments',
  'Shop Maintenance & Repairs',
  'Advertising & Printing',
  'Bank Charges & Taxes',
  'Miscellaneous',
];

export interface Expense {
  id: string;
  outletId: string;
  category: ExpenseCategory;
  description: string;
  amount: number;
  date: string;
  voucherNo?: string;
  recordedBy: string;
  createdAt: string;
}

export interface Shift {
  id: string;
  outletId: string;
  cashierName: string;
  openedAt: string;
  openingFloat: number;
  movements: CashMovement[];
  closedAt?: string;
  countedCash?: number;
  expectedCash?: number;
}

export interface Settings {
  businessName: string;
  tagline: string;
  receiptFooter: string;
  paperWidth: '58mm' | '80mm';
  autoPrint: boolean;
  tillOutletId: string;
  maxCashierDiscount: number;
  lowStockLevel: number;
  pointsPer100: number;
  conversions: ConversionSettings;
  hideProductNamesOnBill?: boolean;
  tinNumber?: string;
  vatNumber?: string;
  /** Shops whose tills leave out sales totals (outlet ids); set by the super admin. */
  hideTotalsAt?: string[];
}

/** Stock that went from one place to another, or in or out of one. */
export interface StockMove {
  id: string;
  at: string; // ISO
  by: string; // login
  kind: 'sold' | 'billChanged' | 'billDeleted' | 'moved' | 'delivery' | 'counted' | 'added' | 'removed' | 'edited';
  productId: string;
  name: string;
  unit: MeasurementUnit;
  qty: number;
  from?: string; // outletId
  to?: string;
}

export interface StoreData {
  version: number;
  outlets: Outlet[];
  products: Product[];
  customers: Customer[];
  suppliers: Supplier[];
  supplierBills: SupplierBill[];
  purchaseOrders: PurchaseOrder[];
  goodsReceipts: GoodsReceipt[];
  orders: Order[];
  shifts: Shift[];
  expenses: Expense[];
  papers: SalesPaper[];
  /** Newest first. */
  moves: StockMove[];
  settings: Settings;
}

export type Role = 'cashier' | 'admin' | 'warehouse' | 'super';

export interface SessionUser {
  username: string;
  name: string;
  role: Role;
  /** Branch a till login sells from. */
  outletId?: string;
}
