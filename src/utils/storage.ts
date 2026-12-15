import {
  AppUser,
  BondhokiLoan,
  CashOutflowEntry,
  Customer,
  Invoice,
  KarigorEntry,
  RateHistoryEntry,
  SessionUser,
  ShopSettings,
  StockItem,
  SwarnaSanchayScheme,
} from '../types';
import {
  calculateInvoiceTotals,
  calculateOldExchange,
  calculateSchemeEconomics,
  convertStoneToGrams,
  formatDateIST,
  getTodayIST,
  isAdvanceOrderInvoice,
  isConvertedOrderInvoice,
  isOpeningDueInvoice,
  isRevenueCountingBill,
  maskAadhaar,
  recalculateItem,
  round2,
  round3,
  sanitizeIndianMobile,
  sanitizeSpreadsheetCell,
} from './calculations';

const SETTINGS_KEY = 'lj_shop_settings';
const LEGACY_SETTINGS_KEY = 'jewel_settings_v1';
const BILLS_KEY = 'jewel_bills_v1';
const CUSTOMERS_KEY = 'jewel_customers_v1';
const BONDHOKI_KEY = 'jewel_bondhoki_v1';
const SCHEMES_KEY = 'jewel_schemes_v1';
const USERS_KEY = 'jewel_users_v1';
const SESSION_KEY = 'jewel_session_v1';
const INITIALIZED_KEY = 'jewel_initialized_v1';
const BONDHOKI_INIT_KEY = 'jewel_bondhoki_init_v1';
const SCHEMES_INIT_KEY = 'jewel_schemes_init_v1';
const STOCK_KEY = 'jewel_stock_v1';
const STOCK_INIT_KEY = 'jewel_stock_init_v1';
const RATE_HISTORY_KEY = 'jewel_rate_history_v1';
const RATE_HISTORY_INIT_KEY = 'jewel_rate_history_init_v1';
const KARIGOR_KEY = 'jewel_karigor_v1';
const KARIGOR_INIT_KEY = 'jewel_karigor_init_v1';
const EXPENSES_KEY = 'jewel_expenses_v1';
const DRAFT_INVOICE_KEY = 'lj_unsaved_bill_draft';
const LEGACY_DRAFT_INVOICE_KEY = 'jewel_draft_invoice_v1';
export const GAS_URL_KEY = 'gas_url';

let lastStorageQuotaWarnAt = 0;

function safeSetItem(key: string, value: string): boolean {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch (err) {
    const now = Date.now();
    if (now - lastStorageQuotaWarnAt > 8000) {
      lastStorageQuotaWarnAt = now;
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('swarnalekha:storage-quota', {
            detail: {
              key,
              message:
                err instanceof Error
                  ? err.message
                  : 'Browser storage is full. Download a JSON backup or trim old item photos.',
            },
          })
        );
      }
    }
    return false;
  }
}

export function loadDraftInvoice(): Invoice | null {
  try {
    const raw =
      localStorage.getItem(DRAFT_INVOICE_KEY) || localStorage.getItem(LEGACY_DRAFT_INVOICE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && Array.isArray(parsed.items)) {
      if (!localStorage.getItem(DRAFT_INVOICE_KEY)) {
        safeSetItem(DRAFT_INVOICE_KEY, raw);
      }
      return parsed as Invoice;
    }
    return null;
  } catch {
    return null;
  }
}

export function saveDraftInvoice(draft: Invoice | null): void {
  try {
    if (!draft) {
      localStorage.removeItem(DRAFT_INVOICE_KEY);
      localStorage.removeItem(LEGACY_DRAFT_INVOICE_KEY);
    } else {
      safeSetItem(DRAFT_INVOICE_KEY, JSON.stringify(draft));
    }
  } catch {
    // Ignore storage errors
  }
}

export const DEFAULT_GAS_WEB_APP_URL =
  'https://script.google.com/macros/s/AKfycbyE6oA9pXYwbbQEK8xd24maUjvyjMGyEchsTUH_EVvuZC4qgvi1MPG1YP_sH4TSvV48/exec';

const LEGACY_PLACEHOLDER_ADDRESS = '42 Sonar Patti, Bowbazar, Kolkata - 700012';
const LEGACY_PLACEHOLDER_PHONE = '9830012345';
const LEGACY_PLACEHOLDER_BIS = 'HM/C-71904821';

/**
 * Normalizes a Google Apps Script Web App URL by trimming whitespace and stripping
 * any multi-account path segment such as `/u/0/` or `/u/3/` (e.g.
 * `https://script.google.com/macros/u/3/s/.../exec` -> `https://script.google.com/macros/s/.../exec`).
 */
export function sanitizeGasUrl(url?: string | null): string {
  const trimmed = (url || '').trim();
  if (!trimmed) return '';
  let cleaned = trimmed.replace(/(\/macros)\/u\/\d+(\/s\/)/i, '$1$2');
  if (/script\.google\.com/i.test(cleaned)) {
    cleaned = cleaned.replace(/\/u\/\d+\//i, '/');
  }
  return cleaned;
}

export function getStoredGasUrl(): string {
  try {
    const direct = sanitizeGasUrl(localStorage.getItem(GAS_URL_KEY));
    if (direct) return direct;
    const rawSettings =
      localStorage.getItem(SETTINGS_KEY) || localStorage.getItem(LEGACY_SETTINGS_KEY);
    if (rawSettings) {
      const parsed = JSON.parse(rawSettings);
      if (parsed && typeof parsed.gasWebAppUrl === 'string') {
        const cleaned = sanitizeGasUrl(parsed.gasWebAppUrl);
        if (cleaned) return cleaned;
      }
    }
    return DEFAULT_GAS_WEB_APP_URL;
  } catch {
    return DEFAULT_GAS_WEB_APP_URL;
  }
}

export function setStoredGasUrl(url: string): void {
  try {
    const clean = sanitizeGasUrl(url);
    if (clean) {
      localStorage.setItem(GAS_URL_KEY, clean);
    } else {
      localStorage.removeItem(GAS_URL_KEY);
    }
  } catch {
    // Ignore storage quota errors
  }
}

export const DEFAULT_SETTINGS: ShopSettings = {
  gasWebAppUrl: DEFAULT_GAS_WEB_APP_URL,
  shopLogoBase64: '',
  shopName: 'New Swarna Mandir',
  shopNameBn: 'নিউ স্বর্ণ মন্দির',
  shopPrefix: 'NSM',
  tagline: 'BIS Hallmarked 916 Gold, Silver & Certified Diamond Jewellery',
  address: '237 M.G. Road, Charial Rath-tola, Budge Budge, Kolkata - 700137',
  phone: '9836780445',
  gstin: '19AABCS1234F1Z5',
  bisHuidRegNo: 'HM/C-5191920120',
  defaultGold24kRate: 7915,
  defaultGold22kRate: 7250,
  defaultGold18kRate: 6095,
  defaultGold14kRate: 4868,
  defaultGold9kRate: 3285,
  markup22kPct: 0,
  markup18kPct: 2,
  markup14kPct: 3,
  markup9kPct: 4,
  defaultSilverRate: 94,
  defaultSilver925Rate: 115,
  defaultBondhokiInterestRate: 2,
  minAdvanceLockPct: 60,
  openingCashBalance: 0,
  defaultPrintSize: 'A5',
  defaultBillMode: 'CASH_MEMO',
  invoiceTerms:
    'Purity & weight verified at counter at the time of delivery.\nGoods once sold can be exchanged as per showroom buyback policy.\nAll disputes subject to local jurisdiction only.',
  invoiceTermsBn:
    'ডেলিভারির সময় কাউন্টারে গহনার বিশুদ্ধতা ও ওজন যাচাই করে নেবেন।\nবিক্রিত গহনা শোরুমের বিনিময় নীতিমালা অনুযায়ী পরিবর্তনযোগ্য।\nযেকোনো বিবাদ স্থানীয় বিচারব্যবস্থার অধীন।',
  schemeTerms:
    'Redeemable against Gold/Diamond jewellery purchase only. Cash refund is not permitted upon maturity or early closure.\nPremature closure before 6 months earns Rs. 0 bonus; customer receives 100% of principal deposited as redeemable jewellery value.\nGold rate prevailing on the date of redemption will apply.',
  reminderLanguage: 'en',
  enableBondhoki: true,
  enableScheme: true,
};

function createSampleBill(params: {
  id: string;
  invoiceNumber: string;
  date: string;
  billMode: Invoice['billMode'];
  customerMobile: string;
  customerName: string;
  customerAddress: string;
  items: Invoice['items'];
  oldGross?: number;
  oldPurity?: number;
  oldRate?: number;
  discount?: number;
  paymentMode: Invoice['paymentMode'];
  amountPaidOverride?: number;
}): Invoice {
  const recalculatedItems = params.items.map(recalculateItem);
  const oldExchange = calculateOldExchange({
    grossWeight: params.oldGross || 0,
    purityPercent: params.oldPurity ?? 91.6,
    ratePerGm: params.oldRate || 0,
  });
  const preliminaryTotals = calculateInvoiceTotals(
    recalculatedItems,
    oldExchange,
    params.discount || 0,
    params.billMode,
    0
  );
  const paid =
    params.amountPaidOverride !== undefined
      ? params.amountPaidOverride
      : preliminaryTotals.grandTotal;
  const totals = calculateInvoiceTotals(
    recalculatedItems,
    oldExchange,
    params.discount || 0,
    params.billMode,
    paid
  );

  return {
    id: params.id,
    invoiceNumber: params.invoiceNumber,
    date: params.date,
    billMode: params.billMode,
    customerMobile: params.customerMobile,
    customerName: params.customerName,
    customerAddress: params.customerAddress,
    items: recalculatedItems,
    oldExchange,
    discount: params.discount || 0,
    paymentMode: params.paymentMode,
    amountPaid: paid,
    ...totals,
    createdAt: `${params.date}T11:30:00.000Z`,
    updatedAt: `${params.date}T11:30:00.000Z`,
  };
}

export function createInitialSampleBills(): Invoice[] {
  const today = getTodayIST();
  const [year, month] = today.split('-');
  const day2 = `${year}-${month}-04`;
  const day3 = `${year}-${month}-08`;

  return [
    createSampleBill({
      id: 'sample-1',
      invoiceNumber: `INV-${year}-001`,
      date: day2,
      billMode: 'TAX_INVOICE',
      customerMobile: '9831145678',
      customerName: 'Ananya Chatterjee',
      customerAddress: '18B Rashbehari Avenue, Kolkata',
      items: [
        {
          id: 'item-s1-1',
          itemName: 'Gold Designer Bala (Pair)',
          metalCategory: 'Gold 22K',
          huidCode: 'A7K9P2',
          grossWeight: 22.45,
          stoneWeight: 0.45,
          stoneWeightUnit: 'gm',
          netWeight: 22,
          metalRate: 7250,
          makingChargeValue: 11,
          makingChargeUnit: '%',
          makingChargeAmount: 0,
          metalValue: 0,
          stoneValue: 1200,
          hallmarkCharge: 90,
          rowTotal: 0,
        },
      ],
      oldGross: 4.5,
      oldPurity: 91.6,
      oldRate: 7100,
      discount: 500,
      paymentMode: 'UPI',
      amountPaidOverride: 140000,
    }),
    createSampleBill({
      id: 'sample-2',
      invoiceNumber: `INV-${year}-002`,
      date: day3,
      billMode: 'CASH_MEMO',
      customerMobile: '9433088712',
      customerName: 'Subrata Mukherjee',
      customerAddress: 'Salt Lake Sector II, Kolkata',
      items: [
        {
          id: 'item-s2-1',
          itemName: 'Silver Bridal Payel',
          metalCategory: 'Silver',
          huidCode: '',
          grossWeight: 68.5,
          stoneWeight: 0,
          stoneWeightUnit: 'gm',
          netWeight: 68.5,
          metalRate: 94,
          makingChargeValue: 18,
          makingChargeUnit: 'per_gm',
          makingChargeAmount: 0,
          metalValue: 0,
          stoneValue: 0,
          hallmarkCharge: 0,
          rowTotal: 0,
        },
      ],
      paymentMode: 'Cash',
    }),
    createSampleBill({
      id: 'sample-3',
      invoiceNumber: `INV-${year}-003`,
      date: today,
      billMode: 'TAX_INVOICE',
      customerMobile: '9874512390',
      customerName: 'Rituparna Sen',
      customerAddress: 'Gariahat Road, Ballygunge, Kolkata',
      items: [
        {
          id: 'item-s3-1',
          itemName: 'Solitaire Diamond Ring',
          metalCategory: 'Gold 18K',
          huidCode: 'M4X8Q1',
          grossWeight: 4.62,
          stoneWeight: 60,
          stoneWeightUnit: 'cent',
          netWeight: 4.5,
          metalRate: 5980,
          makingChargeValue: 14,
          makingChargeUnit: '%',
          makingChargeAmount: 0,
          metalValue: 0,
          stoneValue: 32500,
          hallmarkCharge: 45,
          rowTotal: 0,
        },
      ],
      paymentMode: 'Card',
    }),
  ];
}

export function loadSettings(): ShopSettings {
  try {
    const raw =
      localStorage.getItem(SETTINGS_KEY) || localStorage.getItem(LEGACY_SETTINGS_KEY);
    const gasUrl = getStoredGasUrl();
    if (!raw) {
      return { ...DEFAULT_SETTINGS, gasWebAppUrl: gasUrl || DEFAULT_SETTINGS.gasWebAppUrl };
    }
    const parsed = JSON.parse(raw);
    const hydrated: ShopSettings = {
      ...DEFAULT_SETTINGS,
      ...parsed,
      shopName:
        typeof parsed.shopName === 'string' && parsed.shopName.trim()
          ? parsed.shopName
          : DEFAULT_SETTINGS.shopName,
      shopNameBn: parsed.shopNameBn ?? DEFAULT_SETTINGS.shopNameBn,
      address:
        typeof parsed.address === 'string' &&
        parsed.address.trim() &&
        parsed.address.trim() !== LEGACY_PLACEHOLDER_ADDRESS
          ? parsed.address
          : DEFAULT_SETTINGS.address,
      phone:
        typeof parsed.phone === 'string' &&
        parsed.phone.trim() &&
        parsed.phone.trim() !== LEGACY_PLACEHOLDER_PHONE
          ? parsed.phone
          : DEFAULT_SETTINGS.phone,
      bisHuidRegNo:
        typeof parsed.bisHuidRegNo === 'string' &&
        parsed.bisHuidRegNo.trim() &&
        parsed.bisHuidRegNo.trim() !== LEGACY_PLACEHOLDER_BIS
          ? parsed.bisHuidRegNo
          : DEFAULT_SETTINGS.bisHuidRegNo,
      defaultGold24kRate:
        parsed.defaultGold24kRate !== undefined && Number(parsed.defaultGold24kRate) > 0
          ? Number(parsed.defaultGold24kRate)
          : DEFAULT_SETTINGS.defaultGold24kRate,
      defaultGold22kRate:
        parsed.defaultGold22kRate !== undefined && Number(parsed.defaultGold22kRate) > 0
          ? Number(parsed.defaultGold22kRate)
          : DEFAULT_SETTINGS.defaultGold22kRate,
      defaultGold18kRate:
        parsed.defaultGold18kRate !== undefined && Number(parsed.defaultGold18kRate) > 0
          ? Number(parsed.defaultGold18kRate)
          : DEFAULT_SETTINGS.defaultGold18kRate,
      defaultGold14kRate:
        parsed.defaultGold14kRate !== undefined && Number(parsed.defaultGold14kRate) > 0
          ? Number(parsed.defaultGold14kRate)
          : DEFAULT_SETTINGS.defaultGold14kRate,
      defaultGold9kRate:
        parsed.defaultGold9kRate !== undefined && Number(parsed.defaultGold9kRate) > 0
          ? Number(parsed.defaultGold9kRate)
          : DEFAULT_SETTINGS.defaultGold9kRate,
      markup22kPct:
        parsed.markup22kPct !== undefined
          ? Math.max(0, Number(parsed.markup22kPct) || 0)
          : DEFAULT_SETTINGS.markup22kPct,
      markup18kPct:
        parsed.markup18kPct !== undefined
          ? Math.max(0, Number(parsed.markup18kPct) || 0)
          : DEFAULT_SETTINGS.markup18kPct,
      markup14kPct:
        parsed.markup14kPct !== undefined
          ? Math.max(0, Number(parsed.markup14kPct) || 0)
          : DEFAULT_SETTINGS.markup14kPct,
      markup9kPct:
        parsed.markup9kPct !== undefined
          ? Math.max(0, Number(parsed.markup9kPct) || 0)
          : DEFAULT_SETTINGS.markup9kPct,
      defaultSilverRate:
        parsed.defaultSilverRate !== undefined && Number(parsed.defaultSilverRate) > 0
          ? Number(parsed.defaultSilverRate)
          : DEFAULT_SETTINGS.defaultSilverRate,
      defaultSilver925Rate:
        parsed.defaultSilver925Rate !== undefined && Number(parsed.defaultSilver925Rate) > 0
          ? Number(parsed.defaultSilver925Rate)
          : DEFAULT_SETTINGS.defaultSilver925Rate,
      defaultBondhokiInterestRate:
        parsed.defaultBondhokiInterestRate !== undefined
          ? Number(parsed.defaultBondhokiInterestRate) || 2
          : DEFAULT_SETTINGS.defaultBondhokiInterestRate,
      minAdvanceLockPct:
        parsed.minAdvanceLockPct !== undefined
          ? Math.min(100, Math.max(0, Number(parsed.minAdvanceLockPct) || 0))
          : DEFAULT_SETTINGS.minAdvanceLockPct,
      openingCashBalance:
        parsed.openingCashBalance !== undefined
          ? Math.max(0, Number(parsed.openingCashBalance) || 0)
          : DEFAULT_SETTINGS.openingCashBalance,
      invoiceTerms:
        typeof parsed.invoiceTerms === 'string' && parsed.invoiceTerms.trim()
          ? parsed.invoiceTerms
          : DEFAULT_SETTINGS.invoiceTerms,
      invoiceTermsBn:
        typeof parsed.invoiceTermsBn === 'string' && parsed.invoiceTermsBn.trim()
          ? parsed.invoiceTermsBn
          : DEFAULT_SETTINGS.invoiceTermsBn,
      schemeTerms:
        typeof parsed.schemeTerms === 'string' && parsed.schemeTerms.trim()
          ? parsed.schemeTerms
          : DEFAULT_SETTINGS.schemeTerms,
      shopPrefix: (parsed.shopPrefix || DEFAULT_SETTINGS.shopPrefix).trim().toUpperCase(),
      gasWebAppUrl:
        sanitizeGasUrl(gasUrl) ||
        sanitizeGasUrl(parsed.gasWebAppUrl) ||
        DEFAULT_GAS_WEB_APP_URL,
      enableBondhoki: parsed.enableBondhoki !== undefined ? Boolean(parsed.enableBondhoki) : true,
      enableScheme: parsed.enableScheme !== undefined ? Boolean(parsed.enableScheme) : true,
      lastWipedAt:
        typeof parsed.lastWipedAt === 'string' && parsed.lastWipedAt.trim()
          ? parsed.lastWipedAt.trim()
          : undefined,
    };
    // Migrate legacy key or upgraded defaults into permanent lj_shop_settings key automatically
    if (
      !localStorage.getItem(SETTINGS_KEY) ||
      parsed.gasWebAppUrl !== hydrated.gasWebAppUrl ||
      parsed.address !== hydrated.address ||
      parsed.phone !== hydrated.phone ||
      parsed.bisHuidRegNo !== hydrated.bisHuidRegNo
    ) {
      safeSetItem(SETTINGS_KEY, JSON.stringify(hydrated));
      setStoredGasUrl(hydrated.gasWebAppUrl);
    }
    return hydrated;
  } catch {
    return { ...DEFAULT_SETTINGS, gasWebAppUrl: getStoredGasUrl() };
  }
}

/**
 * Merges remote Google Sheet settings on top of local settings without ever letting
 * blank strings or zeroed bullion rates overwrite valid local shop identity or rates.
 */
export function mergeRemoteSettingsSafely(
  local: ShopSettings,
  remote: Partial<ShopSettings> | undefined,
  gasUrl: string
): ShopSettings {
  if (!remote || typeof remote !== 'object') {
    return {
      ...local,
      gasWebAppUrl:
        sanitizeGasUrl(gasUrl) || sanitizeGasUrl(local.gasWebAppUrl) || DEFAULT_GAS_WEB_APP_URL,
    };
  }
  const next: ShopSettings = { ...local };
  const nonEmptyStringFields: Array<keyof ShopSettings> = [
    'shopName',
    'shopNameBn',
    'shopPrefix',
    'tagline',
    'address',
    'phone',
    'gstin',
    'bisHuidRegNo',
    'shopLogoBase64',
    'invoiceTerms',
    'invoiceTermsBn',
    'schemeTerms',
  ];
  for (const field of nonEmptyStringFields) {
    const val = remote[field];
    if (typeof val === 'string' && val.trim().length > 0) {
      const trimmedVal = val.trim();
      if (
        (field === 'address' && trimmedVal === LEGACY_PLACEHOLDER_ADDRESS) ||
        (field === 'phone' && trimmedVal === LEGACY_PLACEHOLDER_PHONE) ||
        (field === 'bisHuidRegNo' && trimmedVal === LEGACY_PLACEHOLDER_BIS)
      ) {
        continue;
      }
      (next as unknown as Record<string, unknown>)[field] = val;
    }
  }
  const positiveNumFields: Array<keyof ShopSettings> = [
    'defaultGold24kRate',
    'defaultGold22kRate',
    'defaultGold18kRate',
    'defaultGold14kRate',
    'defaultGold9kRate',
    'defaultSilverRate',
    'defaultSilver925Rate',
    'defaultBondhokiInterestRate',
  ];
  for (const field of positiveNumFields) {
    const num = Number(remote[field]);
    if (Number.isFinite(num) && num > 0) {
      (next as unknown as Record<string, unknown>)[field] = num;
    }
  }
  const nonNegNumFields: Array<keyof ShopSettings> = [
    'markup22kPct',
    'markup18kPct',
    'markup14kPct',
    'markup9kPct',
    'minAdvanceLockPct',
    'openingCashBalance',
  ];
  for (const field of nonNegNumFields) {
    if (remote[field] !== undefined && remote[field] !== null && String(remote[field]).trim() !== '') {
      const num = Number(remote[field]);
      if (Number.isFinite(num) && num >= 0) {
        (next as unknown as Record<string, unknown>)[field] = num;
      }
    }
  }
  if (remote.defaultPrintSize === 'A4' || remote.defaultPrintSize === 'A5') {
    next.defaultPrintSize = remote.defaultPrintSize;
  }
  if (
    remote.defaultBillMode === 'CASH_MEMO' ||
    remote.defaultBillMode === 'TAX_INVOICE' ||
    remote.defaultBillMode === 'ORDER' ||
    remote.defaultBillMode === 'ESTIMATE'
  ) {
    next.defaultBillMode = remote.defaultBillMode;
  }
  if (remote.reminderLanguage === 'en' || remote.reminderLanguage === 'bn') {
    next.reminderLanguage = remote.reminderLanguage;
  }
  if (remote.enableBondhoki !== undefined) {
    next.enableBondhoki = Boolean(remote.enableBondhoki);
  }
  if (remote.enableScheme !== undefined) {
    next.enableScheme = Boolean(remote.enableScheme);
  }
  const localWipeMs = local.lastWipedAt ? Date.parse(local.lastWipedAt) || 0 : 0;
  const remoteWipeMs =
    typeof remote.lastWipedAt === 'string' && remote.lastWipedAt.trim()
      ? Date.parse(remote.lastWipedAt) || 0
      : 0;
  if (remoteWipeMs > localWipeMs && typeof remote.lastWipedAt === 'string') {
    next.lastWipedAt = remote.lastWipedAt.trim();
  } else if (localWipeMs > 0 && local.lastWipedAt) {
    next.lastWipedAt = local.lastWipedAt;
  }
  next.gasWebAppUrl =
    sanitizeGasUrl(gasUrl) ||
    sanitizeGasUrl(remote.gasWebAppUrl) ||
    sanitizeGasUrl(local.gasWebAppUrl) ||
    DEFAULT_GAS_WEB_APP_URL;
  return next;
}

export function saveSettings(settings: ShopSettings): void {
  const sanitizedUrl = sanitizeGasUrl(settings.gasWebAppUrl) || DEFAULT_GAS_WEB_APP_URL;
  const normalized: ShopSettings = {
    ...settings,
    gasWebAppUrl: sanitizedUrl,
  };
  setStoredGasUrl(sanitizedUrl);
  safeSetItem(SETTINGS_KEY, JSON.stringify(normalized));
}

export function loadBills(): Invoice[] {
  try {
    const initialized = localStorage.getItem(INITIALIZED_KEY);
    const raw = localStorage.getItem(BILLS_KEY);
    if (!initialized && !raw) {
      const samples = createInitialSampleBills();
      safeSetItem(BILLS_KEY, JSON.stringify(samples));
      safeSetItem(INITIALIZED_KEY, '1');
      return samples;
    }
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveBills(bills: Invoice[]): void {
  safeSetItem(INITIALIZED_KEY, '1');
  safeSetItem(BILLS_KEY, JSON.stringify(bills));
}

export function loadStoredCustomers(): Customer[] {
  try {
    const raw = localStorage.getItem(CUSTOMERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCustomers(customers: Customer[]): void {
  safeSetItem(CUSTOMERS_KEY, JSON.stringify(customers));
}

export function normalizeShopPrefix(shopPrefix?: string): string {
  const cleaned = (shopPrefix || 'NSM').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  return cleaned || 'NSM';
}

export function generateCustomerId(
  existingCustomers: Customer[],
  shopPrefix = 'NSM',
  extraUsedIds: Set<string> = new Set()
): string {
  const prefix = normalizeShopPrefix(shopPrefix);
  let maxNum = 1000;
  const used = new Set<string>(extraUsedIds);

  for (const c of existingCustomers) {
    if (c.customerId) {
      used.add(c.customerId);
      const match = c.customerId.match(new RegExp(`^${prefix}-(\\d+)$`, 'i'));
      if (match) {
        const parsed = parseInt(match[1], 10);
        if (Number.isFinite(parsed) && parsed > maxNum) {
          maxNum = parsed;
        }
      }
    }
  }

  let candidateNum = maxNum + 1;
  let candidate = `${prefix}-${candidateNum}`;
  while (used.has(candidate)) {
    candidateNum += 1;
    candidate = `${prefix}-${candidateNum}`;
  }
  return candidate;
}

export function deriveCustomersFromBills(
  bills: Invoice[],
  existingCustomers: Customer[] = [],
  shopPrefix = 'NSM'
): Customer[] {
  const map = new Map<string, Customer>();
  const preservedKeys = new Set<string>();
  const prefix = normalizeShopPrefix(shopPrefix);

  for (const c of existingCustomers) {
    const key = sanitizeIndianMobile(c.mobile) || c.name.trim().toLowerCase();
    if (key) {
      preservedKeys.add(key);
      map.set(key, {
        ...c,
        totalBills: 0,
        totalSpent: 0,
        totalDue: 0,
      });
    }
  }

  // Sort oldest to newest so latest visit/name/address/CRM fields win cleanly
  const sortedBills = [...bills].sort((a, b) => (a.date || '').localeCompare(b.date || ''));

  const usedIds = new Set<string>();
  for (const c of existingCustomers) {
    if (c.customerId) usedIds.add(c.customerId);
  }

  let maxNum = 1000;
  for (const id of usedIds) {
    const m = id.match(new RegExp(`^${prefix}-(\\d+)$`, 'i'));
    if (m) {
      const n = parseInt(m[1], 10);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }

  const allocateId = () => {
    maxNum += 1;
    let candidate = `${prefix}-${maxNum}`;
    while (usedIds.has(candidate)) {
      maxNum += 1;
      candidate = `${prefix}-${maxNum}`;
    }
    usedIds.add(candidate);
    return candidate;
  };

  for (const bill of sortedBills) {
    if (bill.status === 'CANCELLED' || isConvertedOrderInvoice(bill)) continue;
    const mobileClean = sanitizeIndianMobile(bill.customerMobile);
    const nameClean = (bill.customerName || 'Walk-in Customer').trim();
    const key = mobileClean || nameClean.toLowerCase();
    if (!key) continue;

    const countsAsRevenue = isRevenueCountingBill(bill);
    const isOrderOrEstimate = isAdvanceOrderInvoice(bill);
    const billDue = isOrderOrEstimate
      ? 0
      : Math.max(0, Number(bill.balanceDue ?? bill.dueAmount) || 0);
    const maskedAadhaar = maskAadhaar(bill.customerAadhaar);
    const existing = map.get(key);
    if (existing) {
      existing.name = nameClean || existing.name;
      existing.mobile = mobileClean || existing.mobile;
      existing.address = bill.customerAddress?.trim() || existing.address;
      existing.pan = bill.customerPan?.trim().toUpperCase() || existing.pan;
      existing.aadhaar = maskedAadhaar || maskAadhaar(existing.aadhaar);
      existing.dob = bill.customerDob?.trim() || existing.dob;
      existing.anniversary = bill.customerAnniversary?.trim() || existing.anniversary;
      if (bill.customerId && !existing.customerId) {
        existing.customerId = bill.customerId;
      }
      if (countsAsRevenue) {
        existing.totalBills += 1;
        existing.totalSpent = round2(existing.totalSpent + (Number(bill.grandTotal) || 0));
      }
      existing.totalDue = round2((existing.totalDue || 0) + billDue);
      if (!existing.lastVisitDate || bill.date >= existing.lastVisitDate) {
        existing.lastVisitDate = bill.date;
      }
    } else {
      const cid = bill.customerId && !usedIds.has(bill.customerId) ? bill.customerId : allocateId();
      usedIds.add(cid);
      map.set(key, {
        customerId: cid,
        name: nameClean,
        mobile: mobileClean || bill.customerMobile,
        address: bill.customerAddress?.trim() || '',
        pan: bill.customerPan?.trim().toUpperCase() || '',
        aadhaar: maskedAadhaar,
        dob: bill.customerDob?.trim() || '',
        anniversary: bill.customerAnniversary?.trim() || '',
        totalBills: countsAsRevenue ? 1 : 0,
        totalSpent: countsAsRevenue ? round2(Number(bill.grandTotal) || 0) : 0,
        totalDue: round2(billDue),
        lastVisitDate: bill.date,
      });
    }
  }

  const seenCustomerIds = new Set<string>();
  return Array.from(map.entries())
    .filter(([key, c]) => c.totalBills > 0 || c.totalDue > 0 || preservedKeys.has(key))
    .map(([, c]) => {
      let cid = c.customerId;
      // Upgrade legacy CUST-001 IDs to prefixed NSM-1001 if no custom ID collision
      if (!cid || cid.startsWith('CUST-') || seenCustomerIds.has(cid)) {
        cid = allocateId();
      }
      seenCustomerIds.add(cid);
      return {
        ...c,
        customerId: cid,
        totalDue: round2(c.totalDue || 0),
      };
    })
    .sort((a, b) => (b.lastVisitDate || '').localeCompare(a.lastVisitDate || ''));
}

export function exportCustomersCSV(customers: Customer[]): void {
  const headers = [
    'Customer ID',
    'Name',
    'Mobile',
    'Address',
    'PAN',
    'Aadhaar',
    'DOB',
    'Anniversary',
    'Total Bills',
    'Total Spent (INR)',
    'Total Due (INR)',
    'Last Visit Date',
  ];
  const escapeCsv = (val: string | number) => {
    const str = sanitizeSpreadsheetCell(val);
    if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const rows = customers.map((c) =>
    [
      c.customerId,
      c.name,
      c.mobile,
      c.address,
      c.pan || '',
      maskAadhaar(c.aadhaar),
      c.dob || '',
      c.anniversary || '',
      c.totalBills,
      c.totalSpent.toFixed(2),
      (c.totalDue || 0).toFixed(2),
      c.lastVisitDate,
    ]
      .map(escapeCsv)
      .join(',')
  );

  const csvContent = '\uFEFF' + [headers.join(','), ...rows].join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `customers_${getTodayIST()}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function createInitialBondhokiLoans(): BondhokiLoan[] {
  const year = Number(getTodayIST().slice(0, 4)) || new Date().getFullYear();
  const loanDate = getTodayIST(-45);
  const dueDate = getTodayIST(135);

  return [
    {
      id: 'loan-sample-1',
      ticketNo: `GL-${year}-001`,
      loanDate,
      dueDate,
      customerName: 'Debashis Ghosh',
      customerMobile: '9830456123',
      customerAddress: 'Behala Chowrasta, Kolkata',
      kycId: 'PAN: BGHPG4129K',
      itemDescription: '22K Gold Haar & 2 Churi',
      metal: 'Gold 22K',
      grossWeight: 26.4,
      netWeight: 25.8,
      estimatedValue: 187000,
      principalAmount: 125000,
      monthlyInterestRate: 2,
      interestPaid: 2500,
      principalRepaid: 0,
      paymentHistory: [
        {
          id: 'bl-pay-1',
          date: getTodayIST(-15),
          interestPaid: 2500,
          principalPaid: 0,
          mode: 'Cash',
          note: '1st Month Interest',
        },
      ],
      status: 'ACTIVE',
      createdAt: `${loanDate}T12:00:00.000Z`,
      updatedAt: `${loanDate}T12:00:00.000Z`,
    },
  ];
}

export function loadBondhokiLoans(): BondhokiLoan[] {
  try {
    const initialized = localStorage.getItem(BONDHOKI_INIT_KEY);
    const raw = localStorage.getItem(BONDHOKI_KEY);
    if (!initialized && !raw) {
      const samples = createInitialBondhokiLoans();
      safeSetItem(BONDHOKI_KEY, JSON.stringify(samples));
      safeSetItem(BONDHOKI_INIT_KEY, '1');
      return samples;
    }
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveBondhokiLoans(loans: BondhokiLoan[]): void {
  safeSetItem(BONDHOKI_INIT_KEY, '1');
  safeSetItem(BONDHOKI_KEY, JSON.stringify(loans));
}

export function createDefaultAdminUser(): AppUser {
  return {
    id: 'user-admin-1',
    username: 'Admin',
    password: 'Admin',
    fullName: 'Shop Owner (Admin)',
    role: 'ADMIN',
    createdAt: new Date().toISOString(),
  };
}

export function loadUsers(): AppUser[] {
  try {
    const raw = localStorage.getItem(USERS_KEY);
    if (!raw) {
      const defaults = [createDefaultAdminUser()];
      safeSetItem(USERS_KEY, JSON.stringify(defaults));
      return defaults;
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) {
      const defaults = [createDefaultAdminUser()];
      safeSetItem(USERS_KEY, JSON.stringify(defaults));
      return defaults;
    }
    const hasAdmin = parsed.some((u: AppUser) => u.role === 'ADMIN');
    if (!hasAdmin) {
      return [createDefaultAdminUser(), ...parsed];
    }
    return parsed;
  } catch {
    return [createDefaultAdminUser()];
  }
}

export function saveUsers(users: AppUser[]): void {
  safeSetItem(USERS_KEY, JSON.stringify(users));
}

export function loadSession(): SessionUser | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && parsed.username && parsed.role) {
      return parsed as SessionUser;
    }
    return null;
  } catch {
    return null;
  }
}

export function saveSession(user: SessionUser | null): void {
  try {
    if (!user) {
      localStorage.removeItem(SESSION_KEY);
    } else {
      localStorage.setItem(SESSION_KEY, JSON.stringify(user));
    }
  } catch {
    // Ignore storage errors
  }
}

export function createInitialSchemes(): SwarnaSanchayScheme[] {
  const year = Number(getTodayIST().slice(0, 4)) || new Date().getFullYear();
  const startDate = getTodayIST(-90);
  const econ = calculateSchemeEconomics({
    durationMonths: 12,
    monthlyInstallment: 5000,
    expectedMakingPct: 12,
    bonusRule: '12M_50_PCT',
    customBonusAmount: 0,
  });

  return [
    {
      id: 'scheme-sample-1',
      schemeNo: `SCH-${year}-001`,
      startDate,
      customerId: 'NSM-1001',
      customerName: 'Ananya Chatterjee',
      customerMobile: '9831145678',
      customerAddress: '18B Rashbehari Avenue, Kolkata',
      durationMonths: 12,
      monthlyInstallment: 5000,
      expectedMakingPct: 12,
      bonusRule: '12M_50_PCT',
      customBonusAmount: 0,
      shopBonusAmount: econ.shopBonus,
      maturityValue: econ.maturityValue,
      installments: [
        {
          monthNumber: 1,
          paid: true,
          paidDate: startDate,
          amount: 5000,
          mode: 'Cash',
          note: 'Month 1',
        },
        {
          monthNumber: 2,
          paid: true,
          paidDate: getTodayIST(-60),
          amount: 5000,
          mode: 'UPI',
          note: 'Month 2',
        },
        {
          monthNumber: 3,
          paid: true,
          paidDate: getTodayIST(-30),
          amount: 5000,
          mode: 'UPI',
          note: 'Month 3',
        },
      ],
      status: 'ACTIVE',
      createdAt: `${startDate}T11:00:00.000Z`,
      updatedAt: `${startDate}T11:00:00.000Z`,
    },
  ];
}

export function loadSchemes(): SwarnaSanchayScheme[] {
  try {
    const initialized = localStorage.getItem(SCHEMES_INIT_KEY);
    const raw = localStorage.getItem(SCHEMES_KEY);
    if (!initialized && !raw) {
      const samples = createInitialSchemes();
      safeSetItem(SCHEMES_KEY, JSON.stringify(samples));
      safeSetItem(SCHEMES_INIT_KEY, '1');
      return samples;
    }
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveSchemes(schemes: SwarnaSanchayScheme[]): void {
  safeSetItem(SCHEMES_INIT_KEY, '1');
  safeSetItem(SCHEMES_KEY, JSON.stringify(schemes));
}

export function createInitialStockItems(): StockItem[] {
  const nowIso = new Date().toISOString();
  const makeTagged = (
    id: string,
    tagCode: string,
    itemName: string,
    metalCategory: StockItem['metalCategory'],
    huidCode: string,
    grossWeight: number,
    stoneWeight: number,
    stoneWeightUnit: StockItem['stoneWeightUnit'],
    makingChargeValue: number,
    makingChargeUnit: StockItem['makingChargeUnit'],
    designNote: string
  ): StockItem => {
    const stoneGm = convertStoneToGrams(stoneWeight, stoneWeightUnit);
    const netWeight = round3(Math.max(0, grossWeight - stoneGm));
    return {
      id,
      stockType: 'TAGGED',
      tagCode,
      itemName,
      metalCategory,
      huidCode,
      grossWeight: round3(grossWeight),
      stoneWeight: round3(stoneWeight),
      stoneWeightUnit,
      netWeight,
      pieceCount: 1,
      makingChargeValue,
      makingChargeUnit,
      designNote,
      status: 'AVAILABLE',
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  };

  return [
    makeTagged(
      'stk-sample-1',
      'LR-01',
      'Ladies Finger Ring (Angti)',
      'Gold 22K',
      'B9L2K4',
      3.85,
      0,
      'gm',
      12,
      '%',
      'Floral Filigree Band · Size 14'
    ),
    makeTagged(
      'stk-sample-2',
      'LR-02',
      'Ladies Finger Ring (Angti)',
      'Gold 22K',
      'C4M8P1',
      3.92,
      0.07,
      'gm',
      12,
      '%',
      'Peacock Design Meenakari · Size 15'
    ),
    makeTagged(
      'stk-sample-3',
      'GR-01',
      'Gents Ring',
      'Gold 22K',
      'D7R5N9',
      6.45,
      0,
      'gm',
      10,
      '%',
      'Matte Satin Classic Band · Size 22'
    ),
    makeTagged(
      'stk-sample-4',
      'PN-01',
      'Diamond Pendant',
      'Gold 18K',
      'F2W6Q8',
      3.15,
      25,
      'cent',
      14,
      '%',
      'Teardrop Solitaire Halo'
    ),
    {
      id: 'stk-sample-bulk-1',
      stockType: 'BULK',
      tagCode: 'BOX-NP-22K',
      itemName: 'Gold Nose Pin Box (22K)',
      metalCategory: 'Gold 22K',
      huidCode: '',
      grossWeight: 14.4,
      stoneWeight: 0,
      stoneWeightUnit: 'gm',
      netWeight: 14.4,
      pieceCount: 20,
      makingChargeValue: 12,
      makingChargeUnit: '%',
      designNote: 'Assorted Wire & Screw Nose Pins',
      status: 'AVAILABLE',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'stk-sample-bulk-2',
      stockType: 'BULK',
      tagCode: 'BOX-SLV-PAYEL',
      itemName: 'Silver Payel & Baby Bangles Tray',
      metalCategory: 'Silver',
      huidCode: '',
      grossWeight: 680.0,
      stoneWeight: 0,
      stoneWeightUnit: 'gm',
      netWeight: 680.0,
      pieceCount: 16,
      makingChargeValue: 22,
      makingChargeUnit: 'per_gm',
      designNote: 'Ghungroo Payel & Baby Churi Pool',
      status: 'AVAILABLE',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];
}

export function loadStockItems(): StockItem[] {
  try {
    const initialized = localStorage.getItem(STOCK_INIT_KEY);
    const raw = localStorage.getItem(STOCK_KEY);
    if (!initialized && !raw) {
      const samples = createInitialStockItems();
      safeSetItem(STOCK_KEY, JSON.stringify(samples));
      safeSetItem(STOCK_INIT_KEY, '1');
      return samples;
    }
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveStockItems(items: StockItem[]): void {
  safeSetItem(STOCK_INIT_KEY, '1');
  safeSetItem(STOCK_KEY, JSON.stringify(items));
}

export function createInitialRateHistory(settings: ShopSettings): RateHistoryEntry[] {
  const now = new Date();
  const base22 = Number(settings.defaultGold22kRate) || 7250;
  const base18 = Number(settings.defaultGold18kRate) || 5980;
  const base14 = Number(settings.defaultGold14kRate) || 4680;
  const base9 = Number(settings.defaultGold9kRate) || 3020;
  const baseSlv = Number(settings.defaultSilverRate) || 94;
  const base925 = Number(settings.defaultSilver925Rate) || 115;

  const offsets = [
    { daysAgo: 6, d22: -120, d18: -95, d14: -75, d9: -50, dSlv: -3, d925: -4 },
    { daysAgo: 5, d22: -80, d18: -65, d14: -50, d9: -30, dSlv: -2, d925: -3 },
    { daysAgo: 4, d22: -95, d18: -75, d14: -60, d9: -40, dSlv: -2, d925: -2 },
    { daysAgo: 3, d22: -40, d18: -30, d14: -25, d9: -15, dSlv: -1, d925: -1 },
    { daysAgo: 2, d22: 35, d18: 25, d14: 20, d9: 15, dSlv: 1, d925: 2 },
    { daysAgo: 1, d22: -20, d18: -15, d14: -10, d9: -5, dSlv: 0, d925: 0 },
    { daysAgo: 0, d22: 0, d18: 0, d14: 0, d9: 0, dSlv: 0, d925: 0 },
  ];

  return offsets.map((off) => {
    const d = new Date(now.getTime() - off.daysAgo * 24 * 60 * 60 * 1000);
    const dateStr = formatDateIST(d);
    return {
      id: `rate-${dateStr}`,
      date: dateStr,
      rate22k: Math.max(0, base22 + off.d22),
      rate18k: Math.max(0, base18 + off.d18),
      rate14k: Math.max(0, base14 + off.d14),
      rate9k: Math.max(0, base9 + off.d9),
      rateSilver: Math.max(0, baseSlv + off.dSlv),
      rateSilver925: Math.max(0, base925 + off.d925),
      updatedBy: 'Admin',
      updatedAt: `${dateStr}T10:00:00.000Z`,
    };
  });
}

export function loadRateHistory(settings: ShopSettings): RateHistoryEntry[] {
  try {
    const initialized = localStorage.getItem(RATE_HISTORY_INIT_KEY);
    const raw = localStorage.getItem(RATE_HISTORY_KEY);
    if (!initialized && !raw) {
      const samples = createInitialRateHistory(settings);
      safeSetItem(RATE_HISTORY_KEY, JSON.stringify(samples));
      safeSetItem(RATE_HISTORY_INIT_KEY, '1');
      return samples;
    }
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveRateHistory(entries: RateHistoryEntry[]): void {
  safeSetItem(RATE_HISTORY_INIT_KEY, '1');
  safeSetItem(RATE_HISTORY_KEY, JSON.stringify(entries));
}

export function createInitialKarigorEntries(): KarigorEntry[] {
  const today = getTodayIST();
  const nowIso = new Date().toISOString();
  return [
    {
      id: 'kar-sample-1',
      date: today,
      karigorName: 'Ramesh Karmakar',
      orderRef: 'ORD-SAMPLE-01',
      metal: 'Gold 22K',
      goldIssuedGm: 14.5,
      ornamentReceivedGm: 0,
      wastageLossGm: 0,
      status: 'IN_PROGRESS',
      note: 'Custom Bridal Bala Pair (expected next week)',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];
}

export function loadKarigorEntries(): KarigorEntry[] {
  try {
    const initialized = localStorage.getItem(KARIGOR_INIT_KEY);
    const raw = localStorage.getItem(KARIGOR_KEY);
    if (!initialized && !raw) {
      const samples = createInitialKarigorEntries();
      safeSetItem(KARIGOR_KEY, JSON.stringify(samples));
      safeSetItem(KARIGOR_INIT_KEY, '1');
      return samples;
    }
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveKarigorEntries(entries: KarigorEntry[]): void {
  safeSetItem(KARIGOR_INIT_KEY, '1');
  safeSetItem(KARIGOR_KEY, JSON.stringify(entries));
}

export function loadCashOutflows(): CashOutflowEntry[] {
  try {
    const raw = localStorage.getItem(EXPENSES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCashOutflows(entries: CashOutflowEntry[]): void {
  safeSetItem(EXPENSES_KEY, JSON.stringify(entries));
}

export function downloadFullJsonBackup(
  bills: Invoice[],
  customers: Customer[],
  settings: ShopSettings,
  bondhokiLoans: BondhokiLoan[] = [],
  schemes: SwarnaSanchayScheme[] = [],
  stockItems: StockItem[] = [],
  rateHistory: RateHistoryEntry[] = [],
  karigorEntries: KarigorEntry[] = [],
  cashOutflows: CashOutflowEntry[] = []
): void {
  const payload = {
    exportedAt: new Date().toISOString(),
    app: 'লক্ষ্মী ঝাঁপি | Lokkhi Jhapi — Jewellery Billing',
    settings,
    customers,
    bills,
    bondhokiLoans,
    schemes,
    stockItems,
    rateHistory,
    karigorEntries,
    cashOutflows,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `jewellery_shop_backup_${getTodayIST()}.json`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
