export type BillMode = 'ORDER' | 'ESTIMATE' | 'CASH_MEMO' | 'TAX_INVOICE' | 'OPENING_DUE';

export type MetalCategory =
  | 'Gold 22K'
  | 'Gold 18K'
  | 'Gold 14K'
  | 'Gold 9K'
  | 'Silver'
  | 'Sterling Silver (925)'
  | 'Diamond/Stone'
  | 'Custom Metal';

export type StoneWeightUnit = 'gm' | 'cent' | 'carat';

export type MakingChargeUnit = '%' | 'per_gm';

export type PaymentMode = 'Cash' | 'UPI' | 'Card' | 'Bank Transfer' | 'Split/Due';

export type SinglePaymentMode = 'Cash' | 'UPI' | 'Card' | 'Bank Transfer';

export interface SplitPaymentRow {
  id: string;
  mode: SinglePaymentMode;
  amount: number;
  note?: string;
}

export type PrintSize = 'A5' | 'A4';

export type UserRole = 'ADMIN' | 'SALESPERSON';

export type StaffPermissionKey =
  | 'new-bill'
  | 'saved-bills'
  | 'ready-stock'
  | 'bondhoki'
  | 'swarna-sanchay'
  | 'bakir-khata'
  | 'cash-outflow'
  | 'dashboard';

export interface AppUser {
  id: string;
  username: string;
  password: string;
  fullName: string;
  role: UserRole;
  allowedTabs?: StaffPermissionKey[];
  AllowedTabs?: StaffPermissionKey[];
  createdAt: string;
}

export interface SessionUser {
  id: string;
  username: string;
  fullName: string;
  role: UserRole;
  allowedTabs?: StaffPermissionKey[];
  AllowedTabs?: StaffPermissionKey[];
}

export type AppTab =
  | 'home'
  | 'new-bill'
  | 'saved-bills'
  | 'bakir-khata'
  | 'ready-stock'
  | 'rate-history'
  | 'karigor-ledger'
  | 'bondhoki'
  | 'swarna-sanchay'
  | 'customers'
  | 'whatsapp-marketing'
  | 'dashboard'
  | 'settings';

export interface BillItem {
  id: string;
  itemName: string;
  name?: string;
  sizeNote?: string;
  metalCategory: MetalCategory;
  metal?: string;
  customMetalName?: string;
  huidCode: string;
  grossWeight: number;
  stoneWeight: number;
  stoneWeightUnit: StoneWeightUnit;
  netWeight: number;
  metalRate: number;
  makingChargeValue: number;
  makingChargeUnit: MakingChargeUnit;
  makingChargeAmount: number;
  makingAmount?: number;
  metalValue: number;
  stoneValue: number;
  hallmarkCharge: number;
  rowTotal: number;
  stockId?: string;
  stockTagCode?: string;
  stockType?: StockType;
  stockPiecesDeducted?: number;
  lockedRatePerGm?: number;
  bookedWeightGm?: number;
  hsnCode?: string;
}

export type OldExchangeMetalType = 'Old Gold' | 'Old Silver';

export interface OldExchangeRow {
  id: string;
  metalType: OldExchangeMetalType;
  grossWeight: number;
  purityPercent: number;
  ratePerGm: number;
  exchangeValue: number;
}

export interface OldMetalExchange {
  grossWeight: number;
  purityPercent: number;
  ratePerGm: number;
  exchangeValue: number;
}

export interface PaymentHistoryEntry {
  id: string;
  date: string; // YYYY-MM-DD
  amount: number;
  mode: PaymentMode;
  note: string;
}

export interface DuePaymentRecord {
  id: string;
  date: string; // YYYY-MM-DD
  amountPaid: number;
  paymentMode: PaymentMode;
  remainingBalance: number;
  note?: string;
  recordedAt: string;
}

export interface Invoice {
  id: string;
  invoiceNumber: string;
  date: string; // YYYY-MM-DD
  expectedDeliveryDate?: string; // Expected delivery date for ORDER / ESTIMATE
  billMode: BillMode;
  billType?: BillMode | 'CANCELLED';
  rateLocked?: boolean;
  isRateLocked?: boolean;
  rateLockOverride?: boolean;
  rateLockManualOverride?: 'LOCKED' | 'UNLOCKED';
  rateLockedBy?: string;
  advancePctAtBooking?: number;
  rateLockedDate?: string;
  convertedFromOrderNo?: string;
  convertedToInvoiceNo?: string;
  itemsSummary?: string;
  designPhotoBase64?: string;
  orderDesignNote?: string;
  karigorName?: string;
  karigorJobId?: string;
  createdBy?: string;
  customerId?: string;
  customerMobile: string;
  customerName: string;
  customerAddress: string;
  customerPan?: string;
  customerAadhaar?: string;
  customerDob?: string;
  customerAnniversary?: string;
  items: BillItem[];
  oldExchange: OldMetalExchange;
  oldExchangeItems?: OldExchangeRow[];
  discount: number;
  paymentMode: PaymentMode;
  amountPaid: number;
  splitPayments?: SplitPaymentRow[];
  paymentHistory?: PaymentHistoryEntry[];
  duePayments?: DuePaymentRecord[];
  // Computed totals
  totalGoldValue: number;
  totalSilverValue: number;
  totalDiamondStoneValue: number;
  totalMakingCharges: number;
  totalHallmarkCharges: number;
  subTotal: number;
  lessExchangeAndDiscount: number;
  taxableAmount: number;
  cgst: number;
  sgst: number;
  totalGst: number;
  roundOff?: number;
  grandTotal: number;
  balanceDue: number;
  // Audit trail cancellation & order conversion fields
  status?: 'ACTIVE' | 'CANCELLED' | 'CONVERTED';
  cancelledAt?: string;
  cancelledBy?: string;
  cancelReason?: string;
  // Explicit numeric summary fields for Google Sheets & API clarity
  goldTotal?: number;
  silverTotal?: number;
  diamondTotal?: number;
  makingTotal?: number;
  oldGoldValue?: number;
  gstAmount?: number;
  paidAmount?: number;
  dueAmount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface Customer {
  customerId: string;
  name: string;
  mobile: string;
  address: string;
  pan?: string;
  aadhaar?: string;
  dob?: string;
  anniversary?: string;
  totalBills: number;
  totalSpent: number;
  totalDue: number;
  lastVisitDate: string;
}

export type BondhokiMetal = 'Gold 22K' | 'Gold 18K' | 'Gold 14K' | 'Silver';
export type BondhokiStatus = 'ACTIVE' | 'RELEASED';

export interface BondhokiPaymentEntry {
  id: string;
  date: string; // YYYY-MM-DD
  interestPaid: number;
  principalPaid: number;
  mode: PaymentMode;
  note: string;
}

export interface BondhokiLoan {
  id: string;
  ticketNo: string;
  loanDate: string; // YYYY-MM-DD
  dueDate: string; // YYYY-MM-DD
  customerName: string;
  customerMobile: string;
  customerAddress: string;
  kycId: string; // Mandatory Aadhaar / PAN
  itemPhotoBase64?: string;
  itemDescription: string;
  metal: BondhokiMetal;
  grossWeight: number;
  netWeight: number;
  estimatedValue: number;
  principalAmount: number;
  monthlyInterestRate: number;
  interestPaid: number;
  principalRepaid: number;
  paymentHistory: BondhokiPaymentEntry[];
  status: BondhokiStatus;
  releasedDate?: string;
  createdAt: string;
  updatedAt: string;
}

export type SchemeDuration = 12 | 18 | 24;
export type SchemeStatus = 'ACTIVE' | 'MATURED' | 'REDEEMED' | 'CLOSED_EARLY';
export type SchemeBonusRule =
  | '12M_50_PCT'
  | '12M_100_PCT'
  | '18M_1M_BONUS'
  | '24M_2M_BONUS'
  | 'CUSTOM';

export interface SchemeInstallment {
  monthNumber: number;
  paid: boolean;
  paidDate?: string;
  amount: number;
  mode?: PaymentMode;
  note?: string;
}

export interface SwarnaSanchayScheme {
  id: string;
  schemeNo: string;
  startDate: string;
  customerId?: string;
  customerName: string;
  customerMobile: string;
  customerAddress: string;
  durationMonths: SchemeDuration;
  monthlyInstallment: number;
  expectedMakingPct: number;
  bonusRule: SchemeBonusRule;
  customBonusAmount: number;
  shopBonusAmount: number;
  maturityValue: number;
  installments: SchemeInstallment[];
  status: SchemeStatus;
  redeemedDate?: string;
  closedDate?: string;
  closureNote?: string;
  earlyClosureBonusEarned?: number;
  redeemableValue?: number;
  createdAt: string;
  updatedAt: string;
}

export interface ShopSettings {
  gasWebAppUrl: string;
  shopLogoBase64: string;
  shopName: string;
  shopNameBn?: string;
  shopPrefix: string;
  tagline: string;
  address: string;
  phone: string;
  gstin: string;
  bisHuidRegNo: string;
  defaultGold24kRate?: number;
  defaultGold22kRate: number;
  defaultGold18kRate: number;
  defaultGold14kRate: number;
  defaultGold9kRate: number;
  markup22kPct?: number;
  markup18kPct?: number;
  markup14kPct?: number;
  markup9kPct?: number;
  defaultSilverRate: number;
  defaultSilver925Rate: number;
  defaultBondhokiInterestRate: number;
  minAdvanceLockPct?: number;
  openingCashBalance?: number;
  defaultPrintSize: PrintSize;
  defaultBillMode: BillMode;
  invoiceTerms: string;
  invoiceTermsBn?: string;
  schemeTerms: string;
  reminderLanguage?: 'en' | 'bn';
  enableBondhoki: boolean;
  enableScheme: boolean;
  lastWipedAt?: string;
}

export type StockType = 'TAGGED' | 'BULK';
export type StockStatus = 'AVAILABLE' | 'SOLD';

export interface StockItem {
  id: string;
  stockType: StockType;
  tagCode: string; // e.g., LR-01 or BOX-14K-NP-01
  itemName: string; // Piece Name or Tray Name
  metalCategory: MetalCategory;
  customMetalName?: string;
  huidCode?: string;
  grossWeight: number;
  stoneWeight: number;
  stoneWeightUnit: StoneWeightUnit;
  netWeight: number; // TAGGED net weight, or BULK remaining pool net weight (gm)
  pieceCount: number; // 1 for TAGGED, >=0 Qty for BULK
  makingChargeValue: number;
  makingChargeUnit: MakingChargeUnit;
  purchaseCost?: number; // Legal AS-2 Purchase / Acquisition Cost Value (₹)
  designNote?: string;
  photoBase64?: string;
  status: StockStatus;
  soldInvoiceNo?: string;
  soldDate?: string;
  createdAt: string;
  updatedAt: string;
}

export interface RateHistoryEntry {
  id: string;
  date: string; // YYYY-MM-DD
  rate24k?: number;
  rate22k: number;
  rate18k: number;
  rate14k?: number;
  rate9k?: number;
  rateSilver: number;
  rateSilver925?: number;
  updatedBy: string;
  updatedAt: string;
}

export type CashOutflowCategory = 'SHOP_EXPENSE' | 'OWNER_DRAWING' | 'ORDER_REFUND';

export interface CashOutflowEntry {
  id: string;
  date: string; // YYYY-MM-DD
  category: CashOutflowCategory;
  amount: number;
  paymentMode: SinglePaymentMode;
  description: string;
  referenceNo?: string;
  recordedBy: string;
  createdAt: string;
}

export type KarigorStatus = 'IN_PROGRESS' | 'RECEIVED' | 'SETTLED';

export interface KarigorEntry {
  id: string;
  date: string; // YYYY-MM-DD
  karigorName: string;
  orderRef: string;
  metal: string;
  goldIssuedGm: number;
  ornamentReceivedGm: number;
  wastageLossGm: number;
  purityPercent?: number;
  fineGoldIssuedGm?: number;
  fineGoldReceivedGm?: number;
  approvedWastageFineGm?: number;
  majuriAmount?: number;
  majuriPaid?: number;
  designPhotoBase64?: string;
  deliveryDate?: string;
  sizeNote?: string;
  status: KarigorStatus;
  note?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SyncStatus {
  state: 'idle' | 'syncing' | 'success' | 'error';
  message?: string;
  lastSyncedAt?: string;
}
