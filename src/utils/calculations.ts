import {
  BillItem,
  BillMode,
  BondhokiLoan,
  Invoice,
  MetalCategory,
  OldExchangeRow,
  OldMetalExchange,
  PaymentHistoryEntry,
  PaymentMode,
  SchemeBonusRule,
  SchemeDuration,
  ShopSettings,
  SinglePaymentMode,
  SplitPaymentRow,
  StaffPermissionKey,
  StoneWeightUnit,
  SwarnaSanchayScheme,
  UserRole,
} from '../types';

export function round2(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.round((val + Number.EPSILON) * 100) / 100;
}

export function round3(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Number(val.toFixed(3));
}

/**
 * Returns YYYY-MM-DD in India Standard Time (Asia/Kolkata), avoiding UTC date
 * drift between 12:00 AM and 5:30 AM IST.
 */
export function formatDateIST(date: Date): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);
  } catch {
    // Fallback: manual UTC+5:30 offset if Intl timezone data is unavailable
    const istMs = date.getTime() + 5.5 * 60 * 60 * 1000;
    return new Date(istMs).toISOString().slice(0, 10);
  }
}

export function getTodayIST(offsetDays = 0): string {
  const target = offsetDays ? new Date(Date.now() + offsetDays * 86400000) : new Date();
  return formatDateIST(target);
}

/**
 * Returns a full ISO-8601 timestamp anchored to India Standard Time (+05:30),
 * e.g. `2026-12-15T20:05:12.345+05:30`.
 */
export function getNowISTIso(): string {
  const istMs = Date.now() + 5.5 * 60 * 60 * 1000;
  return `${new Date(istMs).toISOString().slice(0, 23)}+05:30`;
}

/**
 * Masks any 12-digit Aadhaar number to XXXX-XXXX-1234 for customer privacy & compliance.
 * Preserves partial input (< 12 digits) while typing; masks immediately upon 12 digits or paste.
 */
export function maskAadhaar(raw: string | undefined | null): string {
  const str = String(raw ?? '').trim();
  if (!str) return '';
  if (/^X{4}-X{4}-\d{4}$/i.test(str)) {
    return str.toUpperCase();
  }
  const digits = str.replace(/\D/g, '');
  if (digits.length >= 12) {
    return `XXXX-XXXX-${digits.slice(-4)}`;
  }
  return str;
}

/**
 * Masks any embedded 12-digit Aadhaar sequence inside a free-text KYC field
 * (e.g. "Aadhaar: 1234 5678 9012" -> "Aadhaar: XXXX-XXXX-9012").
 */
export function maskKycId(raw: string | undefined | null): string {
  const str = String(raw ?? '').trim();
  if (!str) return '';
  return str.replace(/\b(\d{4})[\s-]?(\d{4})[\s-]?(\d{4})\b/g, 'XXXX-XXXX-$3');
}

/**
 * Neutralizes spreadsheet formula injection in CSV / Excel exports by prefixing
 * strings beginning with =, +, -, @, tab, or carriage return with a single quote.
 */
export function sanitizeSpreadsheetCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : '';
  }
  const str = String(value);
  if (/^[\t\r\s]*[=+\-@]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

export function convertStoneToGrams(weight: number, unit: StoneWeightUnit): number {
  const safeWeight = Math.max(0, Number(weight) || 0);
  if (unit === 'cent') {
    return safeWeight * 0.002;
  }
  if (unit === 'carat') {
    return safeWeight * 0.2;
  }
  return safeWeight;
}

export const ALL_METAL_CATEGORIES: MetalCategory[] = [
  'Gold 22K',
  'Gold 18K',
  'Gold 14K',
  'Gold 9K',
  'Silver',
  'Sterling Silver (925)',
  'Diamond/Stone',
  'Custom Metal',
];

export function isGoldCategory(category: MetalCategory): boolean {
  return (
    category === 'Gold 22K' ||
    category === 'Gold 18K' ||
    category === 'Gold 14K' ||
    category === 'Gold 9K'
  );
}

export function isSilverCategory(category: MetalCategory): boolean {
  return category === 'Silver' || category === 'Sterling Silver (925)';
}

/**
 * Standard Indian GST HSN codes for jewellery:
 * - 7113: Articles of jewellery of precious metal (Gold 22K/18K/14K/9K, Diamond/Stone)
 * - 7114: Articles of goldsmiths' or silversmiths' wares (Silver / 925 Sterling articles)
 */
export function getDefaultHsnForMetal(category: MetalCategory): string {
  return isSilverCategory(category) ? '7114' : '7113';
}

/**
 * Non-blocking BIS HUID compliance check:
 * 22K, 18K, and 14K gold jewellery require a 6-character alphanumeric HUID on Tax Invoices.
 */
export function requiresBisHuidReminder(
  item: Pick<BillItem, 'metalCategory' | 'huidCode' | 'netWeight' | 'grossWeight' | 'itemName'>
): boolean {
  const isHallmarkMandatoryPurity =
    item.metalCategory === 'Gold 22K' ||
    item.metalCategory === 'Gold 18K' ||
    item.metalCategory === 'Gold 14K';
  if (!isHallmarkMandatoryPurity) return false;
  const hasContent =
    (Number(item.netWeight) || 0) > 0 ||
    (Number(item.grossWeight) || 0) > 0 ||
    Boolean((item.itemName || '').trim());
  if (!hasContent) return false;
  return !/^[A-Z0-9]{6}$/.test((item.huidCode || '').trim().toUpperCase());
}

/**
 * Maps workshop metal labels to standard fine-metal purity percentages for Karigor Fine-Gold ledger math.
 */
export function getPurityPercentForMetalLabel(metal: string): number {
  const lower = (metal || '').toLowerCase();
  if (lower.includes('24k') || lower.includes('999') || lower.includes('fine')) return 99.9;
  if (lower.includes('22k') || lower.includes('916')) return 91.6;
  if (lower.includes('18k') || lower.includes('750')) return 75;
  if (lower.includes('14k') || lower.includes('585')) return 58.5;
  if (lower.includes('9k') || lower.includes('375')) return 37.5;
  if (lower.includes('925') || lower.includes('sterling')) return 92.5;
  if (lower.includes('silver')) return 80;
  return 91.6;
}

export function getMetalDisplayLabel(
  category: MetalCategory,
  customMetalName?: string
): string {
  if (category === 'Custom Metal' && customMetalName?.trim()) {
    return customMetalName.trim();
  }
  return category;
}

export function getDefaultRateForCategory(
  category: MetalCategory,
  settings: ShopSettings
): number {
  switch (category) {
    case 'Gold 22K':
      return Number(settings.defaultGold22kRate) || 0;
    case 'Gold 18K':
      return Number(settings.defaultGold18kRate) || 0;
    case 'Gold 14K':
      return Number(settings.defaultGold14kRate) || 0;
    case 'Gold 9K':
      return Number(settings.defaultGold9kRate) || 0;
    case 'Silver':
      return Number(settings.defaultSilverRate) || 0;
    case 'Sterling Silver (925)':
      return Number(settings.defaultSilver925Rate) || 0;
    case 'Diamond/Stone':
    case 'Custom Metal':
    default:
      return 0;
  }
}

export function calculateDerivedGoldRates(
  rate24k: number,
  markups?: Pick<
    ShopSettings,
    'markup22kPct' | 'markup18kPct' | 'markup14kPct' | 'markup9kPct'
  >
): { rate22k: number; rate18k: number; rate14k: number; rate9k: number } {
  const safe24 = Math.max(0, Number(rate24k) || 0);
  const m22 = Math.min(15, Math.max(0, Number(markups?.markup22kPct ?? 0) || 0));
  const m18 = Math.min(15, Math.max(0, Number(markups?.markup18kPct ?? 2) || 0));
  const m14 = Math.min(15, Math.max(0, Number(markups?.markup14kPct ?? 3) || 0));
  const m9 = Math.min(15, Math.max(0, Number(markups?.markup9kPct ?? 4) || 0));

  const factor22 = Number((0.916 + m22 / 100).toFixed(4));
  const factor18 = Number((0.75 + m18 / 100).toFixed(4));
  const factor14 = Number((0.585 + m14 / 100).toFixed(4));
  const factor9 = Number((0.375 + m9 / 100).toFixed(4));

  return {
    rate22k: Math.round(safe24 * factor22),
    rate18k: Math.round(safe24 * factor18),
    rate14k: Math.round(safe24 * factor14),
    rate9k: Math.round(safe24 * factor9),
  };
}

export function derive24kFrom22k(rate22k: number, markup22kPct = 0): number {
  const safe22 = Math.max(0, Number(rate22k) || 0);
  if (safe22 <= 0) return 0;
  const m22 = Math.min(15, Math.max(0, Number(markup22kPct) || 0));
  const factor22 = Number((0.916 + m22 / 100).toFixed(4));
  return factor22 > 0 ? Math.round(safe22 / factor22) : Math.round(safe22 / 0.916);
}

export const ALL_STAFF_PERMISSIONS: Array<{
  key: StaffPermissionKey;
  label: string;
  desc: string;
}> = [
  { key: 'new-bill', label: 'New Bill & Estimator', desc: 'Create invoices, estimates & advance orders' },
  { key: 'saved-bills', label: 'Saved Bills & Orders', desc: 'View, print, convert orders & edit bills' },
  { key: 'ready-stock', label: 'Ready Stock', desc: 'Manage tagged & bulk counter inventory' },
  { key: 'bondhoki', label: 'Bondhoki (Gold Loan)', desc: 'Create & collect gold pledge entries' },
  { key: 'swarna-sanchay', label: 'Swarna Sanchay', desc: 'Enroll & collect monthly gold schemes' },
  { key: 'bakir-khata', label: 'Bakir Khata (Dues)', desc: 'Collect dues, CRM & WhatsApp reminders' },
  { key: 'cash-outflow', label: 'Cash Outflow / Expenses', desc: 'Log shop khoroch, drawings & order refunds' },
  { key: 'dashboard', label: 'Executive Dashboard', desc: 'View daily Galla cashbox & business KPIs' },
];

export const DEFAULT_STAFF_PERMISSIONS: StaffPermissionKey[] = [
  'new-bill',
  'saved-bills',
  'ready-stock',
  'bakir-khata',
  'cash-outflow',
];

export function getEffectiveStaffPermissions(
  user:
    | {
        role: UserRole;
        allowedTabs?: StaffPermissionKey[];
        AllowedTabs?: StaffPermissionKey[];
      }
    | null
    | undefined
): Set<StaffPermissionKey> {
  if (!user) return new Set();
  if (user.role === 'ADMIN') {
    return new Set(ALL_STAFF_PERMISSIONS.map((p) => p.key));
  }
  const explicit = Array.isArray(user.allowedTabs)
    ? user.allowedTabs
    : Array.isArray(user.AllowedTabs)
      ? user.AllowedTabs
      : null;
  if (explicit) {
    return new Set(explicit);
  }
  return new Set(DEFAULT_STAFF_PERMISSIONS);
}

/**
 * Computes total Cash received on a single invoice (split payments + prior advances / installments)
 * to check Income Tax Section 269ST (₹2,00,000 single-transaction cash receipt limit).
 */
export function getInvoiceCashReceivedTotal(invoice: Invoice): number {
  const splitCash = Array.isArray(invoice.splitPayments)
    ? invoice.splitPayments
        .filter((r) => r.mode === 'Cash')
        .reduce((sum, r) => sum + Math.max(0, Number(r.amount) || 0), 0)
    : invoice.paymentMode === 'Cash'
      ? Math.max(0, Number(invoice.amountPaid) || 0)
      : 0;

  const history = Array.isArray(invoice.paymentHistory) ? invoice.paymentHistory : [];
  if (history.length > 0) {
    const historyCash = history
      .filter((h) => h.mode === 'Cash')
      .reduce((sum, h) => sum + Math.max(0, Number(h.amount) || 0), 0);
    const carriedOrderAdvanceCash = history
      .filter((h) => (h.id || '').startsWith('pay-ord-adv-') && h.mode === 'Cash')
      .reduce((sum, h) => sum + Math.max(0, Number(h.amount) || 0), 0);
    return round2(Math.max(historyCash, splitCash + carriedOrderAdvanceCash));
  }

  return round2(splitCash);
}

export function isOpeningDueInvoice(
  inv: Pick<Invoice, 'billMode' | 'billType'> | null | undefined
): boolean {
  if (!inv) return false;
  return inv.billMode === 'OPENING_DUE' || inv.billType === 'OPENING_DUE';
}

export function isAdvanceOrderInvoice(
  inv: Pick<Invoice, 'billMode' | 'billType'> | null | undefined
): boolean {
  if (!inv) return false;
  return inv.billMode === 'ORDER' || inv.billType === 'ORDER' || inv.billMode === 'ESTIMATE';
}

export function isConvertedOrderInvoice(
  inv: Pick<Invoice, 'status' | 'billMode' | 'billType' | 'convertedToInvoiceNo'> | null | undefined
): boolean {
  if (!inv) return false;
  return (
    inv.status === 'CONVERTED' ||
    (isAdvanceOrderInvoice(inv) && Boolean(inv.convertedToInvoiceNo))
  );
}

/**
 * True only for active finalized sales (CASH_MEMO / TAX_INVOICE).
 * Excludes CANCELLED, CONVERTED, OPENING_DUE, ORDER, and ESTIMATE records
 * so FY Sales Revenue, ₹40L GST Radar, CA Sales Register, and Customer totalSpent
 * never double-count advances or opening balances.
 */
export function isRevenueCountingBill(
  inv: Pick<Invoice, 'status' | 'billMode' | 'billType' | 'convertedToInvoiceNo'> | null | undefined
): boolean {
  if (!inv) return false;
  if (inv.status === 'CANCELLED' || isConvertedOrderInvoice(inv)) return false;
  if (isOpeningDueInvoice(inv) || isAdvanceOrderInvoice(inv)) return false;
  return true;
}

export function convertBhoriAnaRottiToGrams(bhori: number, ana: number, rotti: number): number {
  const b = Math.max(0, Number(bhori) || 0);
  const a = Math.max(0, Number(ana) || 0);
  const r = Math.max(0, Number(rotti) || 0);
  return round3(b * 11.664 + a * 0.729 + r * 0.1215);
}

export function getOpeningDueDescription(inv: Invoice): string {
  const summary = (inv.itemsSummary || '').trim();
  if (summary) return summary;
  const firstItem = inv.items?.[0];
  return (firstItem?.itemName || firstItem?.name || '').trim();
}

export function getCurrentIndianFinancialYear(refDate: Date = new Date()): {
  label: string;
  startIso: string;
  endIso: string;
} {
  const istToday = formatDateIST(refDate);
  const [yStr, mStr] = istToday.split('-');
  const year = parseInt(yStr, 10) || refDate.getFullYear();
  const month = parseInt(mStr, 10) || refDate.getMonth() + 1;
  const fyStartYear = month >= 4 ? year : year - 1;
  const fyEndYear = fyStartYear + 1;
  const shortEnd = String(fyEndYear).slice(-2);
  return {
    label: `FY ${fyStartYear}-${shortEnd}`,
    startIso: `${fyStartYear}-04-01`,
    endIso: `${fyEndYear}-03-31`,
  };
}

export function recalculateItem(item: BillItem): BillItem {
  if (
    item.metal === 'Opening Khata' ||
    item.customMetalName === 'Opening Khata'
  ) {
    const fixedTotal = Math.round(Math.max(0, Number(item.rowTotal) || 0));
    return {
      ...item,
      name: item.name || item.itemName,
      metal: 'Opening Khata',
      customMetalName: 'Opening Khata',
      grossWeight: 0,
      stoneWeight: 0,
      netWeight: 0,
      metalRate: 0,
      makingChargeValue: 0,
      makingChargeAmount: 0,
      makingAmount: 0,
      metalValue: 0,
      stoneValue: 0,
      hallmarkCharge: 0,
      rowTotal: fixedTotal,
    };
  }

  const grossWeight = round3(Math.max(0, Number(item.grossWeight) || 0));
  const stoneWeight = round3(Math.max(0, Number(item.stoneWeight) || 0));
  const stoneGrams = convertStoneToGrams(stoneWeight, item.stoneWeightUnit);
  const netWeight = round3(Math.max(0, grossWeight - stoneGrams));
  const metalRate = Math.max(0, Number(item.metalRate) || 0);
  const metalValue = Math.round(netWeight * metalRate);
  const makingChargeValue = Math.max(0, Number(item.makingChargeValue) || 0);
  const makingAmount = Math.round(
    item.makingChargeUnit === '%'
      ? (metalValue * makingChargeValue) / 100
      : netWeight * makingChargeValue
  );
  const stoneValue = Math.round(Math.max(0, Number(item.stoneValue) || 0));
  const hallmarkCharge = Math.round(Math.max(0, Number(item.hallmarkCharge) || 0));
  const rowTotal = Math.round(metalValue + makingAmount + stoneValue + hallmarkCharge);
  const huidCode = (item.huidCode || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6);
  const hsnCode = (item.hsnCode || '').trim() || getDefaultHsnForMetal(item.metalCategory);

  return {
    ...item,
    huidCode,
    hsnCode,
    grossWeight,
    stoneWeight,
    netWeight,
    metalRate,
    makingChargeValue,
    makingChargeAmount: makingAmount,
    makingAmount,
    metalValue,
    stoneValue,
    hallmarkCharge,
    rowTotal,
  };
}

export function calculateOldExchange(
  oldExchange: Pick<OldMetalExchange, 'grossWeight' | 'purityPercent' | 'ratePerGm'>
): OldMetalExchange {
  const grossWeight = round3(Math.max(0, Number(oldExchange.grossWeight) || 0));
  const purityPercent = Math.min(100, Math.max(0, Number(oldExchange.purityPercent) || 0));
  const ratePerGm = Math.max(0, Number(oldExchange.ratePerGm) || 0);
  const exchangeValue = Math.round(grossWeight * (purityPercent / 100) * ratePerGm);
  return {
    grossWeight,
    purityPercent,
    ratePerGm,
    exchangeValue,
  };
}

export function calculateOldExchangeRow(row: OldExchangeRow): OldExchangeRow {
  const calc = calculateOldExchange({
    grossWeight: row.grossWeight,
    purityPercent: row.purityPercent,
    ratePerGm: row.ratePerGm,
  });
  return {
    id: row.id || `ex-${Date.now()}`,
    metalType: row.metalType === 'Old Silver' ? 'Old Silver' : 'Old Gold',
    grossWeight: calc.grossWeight,
    purityPercent: calc.purityPercent,
    ratePerGm: calc.ratePerGm,
    exchangeValue: calc.exchangeValue,
  };
}

export function normalizeOldExchangeItems(
  invoice: Pick<Invoice, 'oldExchange' | 'oldExchangeItems'>
): OldExchangeRow[] {
  if (Array.isArray(invoice.oldExchangeItems) && invoice.oldExchangeItems.length > 0) {
    return invoice.oldExchangeItems.map((row, idx) =>
      calculateOldExchangeRow({
        ...row,
        id: row.id || `ex-${idx + 1}`,
      })
    );
  }
  const legacy = invoice.oldExchange;
  if (legacy && ((Number(legacy.grossWeight) || 0) > 0 || (Number(legacy.exchangeValue) || 0) > 0)) {
    return [
      calculateOldExchangeRow({
        id: 'ex-legacy-1',
        metalType: 'Old Gold',
        grossWeight: Number(legacy.grossWeight) || 0,
        purityPercent: Number(legacy.purityPercent) || 91.6,
        ratePerGm: Number(legacy.ratePerGm) || 0,
        exchangeValue: Number(legacy.exchangeValue) || 0,
      }),
    ];
  }
  return [];
}

export function aggregateOldExchangeItems(rows: OldExchangeRow[]): OldMetalExchange {
  const cleanRows = rows.map(calculateOldExchangeRow);
  const activeRows = cleanRows.filter((r) => r.grossWeight > 0 || r.exchangeValue > 0);
  if (activeRows.length === 0) {
    return {
      grossWeight: 0,
      purityPercent: 91.6,
      ratePerGm: 0,
      exchangeValue: 0,
    };
  }
  if (activeRows.length === 1) {
    const only = activeRows[0];
    return {
      grossWeight: only.grossWeight,
      purityPercent: only.purityPercent,
      ratePerGm: only.ratePerGm,
      exchangeValue: only.exchangeValue,
    };
  }
  const totalGross = round3(activeRows.reduce((s, r) => s + r.grossWeight, 0));
  const totalValue = Math.round(activeRows.reduce((s, r) => s + r.exchangeValue, 0));
  const weightedPurity =
    totalGross > 0
      ? round2(activeRows.reduce((s, r) => s + r.grossWeight * r.purityPercent, 0) / totalGross)
      : 91.6;
  const effectivePureWeight = activeRows.reduce(
    (s, r) => s + r.grossWeight * (r.purityPercent / 100),
    0
  );
  const effectiveRate = effectivePureWeight > 0 ? Math.round(totalValue / effectivePureWeight) : 0;
  return {
    grossWeight: totalGross,
    purityPercent: weightedPurity,
    ratePerGm: effectiveRate,
    exchangeValue: totalValue,
  };
}

export function calculateInvoiceTotals(
  items: BillItem[],
  oldExchange: OldMetalExchange,
  discount: number,
  billMode: BillMode,
  amountPaid: number
) {
  if (billMode === 'OPENING_DUE') {
    const subTotal = Math.round(
      items.reduce((sum, rawItem) => sum + Math.max(0, Number(rawItem.rowTotal) || 0), 0)
    );
    const safeDiscount = Math.max(0, Number(discount) || 0);
    const oldGoldValue = Math.max(0, Number(oldExchange.exchangeValue) || 0);
    const grandTotal = Math.round(Math.max(0, subTotal - safeDiscount - oldGoldValue));
    const paidAmount = Math.max(0, round2(Number(amountPaid) || 0));
    const dueAmount = round2(Math.max(0, grandTotal - paidAmount));
    return {
      totalGoldValue: 0,
      totalSilverValue: 0,
      totalDiamondStoneValue: 0,
      totalMakingCharges: 0,
      totalHallmarkCharges: 0,
      subTotal,
      lessExchangeAndDiscount: round2(safeDiscount + oldGoldValue),
      taxableAmount: 0,
      cgst: 0,
      sgst: 0,
      totalGst: 0,
      roundOff: 0,
      grandTotal,
      balanceDue: dueAmount,
      goldTotal: 0,
      silverTotal: 0,
      diamondTotal: 0,
      makingTotal: 0,
      oldGoldValue,
      gstAmount: 0,
      paidAmount,
      dueAmount,
    };
  }

  let totalGoldValue = 0;
  let totalSilverValue = 0;
  let totalDiamondStoneValue = 0;
  let totalMakingCharges = 0;
  let totalHallmarkCharges = 0;
  let subTotal = 0;

  for (const rawItem of items) {
    const item = recalculateItem(rawItem);
    if (isGoldCategory(item.metalCategory)) {
      totalGoldValue += Number(item.metalValue) || 0;
    } else if (isSilverCategory(item.metalCategory)) {
      totalSilverValue += Number(item.metalValue) || 0;
    } else if (item.metalCategory === 'Diamond/Stone') {
      totalDiamondStoneValue += Number(item.metalValue) || 0;
    } else if (item.metalCategory === 'Custom Metal') {
      totalGoldValue += Number(item.metalValue) || 0;
    }
    totalDiamondStoneValue += Number(item.stoneValue) || 0;
    totalMakingCharges += Number(item.makingChargeAmount) || 0;
    totalHallmarkCharges += Number(item.hallmarkCharge) || 0;
    subTotal += Number(item.rowTotal) || 0;
  }

  totalGoldValue = round2(totalGoldValue);
  totalSilverValue = round2(totalSilverValue);
  totalDiamondStoneValue = round2(totalDiamondStoneValue);
  totalMakingCharges = round2(totalMakingCharges);
  totalHallmarkCharges = round2(totalHallmarkCharges);
  subTotal = Math.round(subTotal);

  const safeDiscount = Math.max(0, Number(discount) || 0);
  const oldGoldValue = Math.max(0, Number(oldExchange.exchangeValue) || 0);
  const lessExchangeAndDiscount = round2(oldGoldValue + safeDiscount);

  // In TAX INVOICE mode, 3% GST applies strictly on new jewellery taxable value (Sub-Total - Discount).
  // Old Gold Exchange Credit is deducted AFTER GST from the payable total.
  const taxableAmount = round2(Math.max(0, subTotal - safeDiscount));
  const gstAmount = billMode === 'TAX_INVOICE' ? round2(taxableAmount * 0.03) : 0;
  const cgst = round2(gstAmount / 2);
  const sgst = round2(gstAmount - cgst);
  const totalGst = gstAmount;

  const rawPayable = round2(Math.max(0, taxableAmount + totalGst - oldGoldValue));
  const grandTotal = Math.round(rawPayable);
  const roundOff = round2(grandTotal - rawPayable);

  const paidAmount = Math.max(0, Number(amountPaid) || 0);
  const dueAmount = round2(Math.max(0, grandTotal - paidAmount));

  return {
    totalGoldValue,
    totalSilverValue,
    totalDiamondStoneValue,
    totalMakingCharges,
    totalHallmarkCharges,
    subTotal,
    lessExchangeAndDiscount,
    taxableAmount,
    cgst,
    sgst,
    totalGst,
    roundOff,
    grandTotal,
    balanceDue: dueAmount,
    // Explicit numeric summary properties
    goldTotal: totalGoldValue,
    silverTotal: totalSilverValue,
    diamondTotal: totalDiamondStoneValue,
    makingTotal: totalMakingCharges,
    oldGoldValue,
    gstAmount,
    paidAmount,
    dueAmount,
  };
}

export function formatINR(amount: number, showDecimals = true): string {
  const num = Number(amount) || 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: showDecimals ? 2 : 0,
    maximumFractionDigits: showDecimals ? 2 : 0,
  }).format(num);
}

/**
 * Print-safe currency formatting using "Rs." so PDF/A5/A4 columns never suffer
 * from Unicode rupee glyph width issues or right-edge clipping.
 */
export function formatRs(amount: number, showDecimals = true): string {
  const num = Number(amount) || 0;
  const formatted = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: showDecimals ? 2 : 0,
    maximumFractionDigits: showDecimals ? 2 : 0,
  }).format(num);
  return `Rs. ${formatted}`;
}

export function formatWeight(gm: number): string {
  return `${round3(Number(gm) || 0).toFixed(3)}g`;
}

export function formatDateDisplay(isoDate: string): string {
  if (!isoDate) return '';
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function numberToIndianWords(amount: number): string {
  const safeAmount = Math.max(0, round2(Number(amount) || 0));
  if (safeAmount === 0) return 'Rupees Zero Only';

  const ones = [
    '',
    'One',
    'Two',
    'Three',
    'Four',
    'Five',
    'Six',
    'Seven',
    'Eight',
    'Nine',
    'Ten',
    'Eleven',
    'Twelve',
    'Thirteen',
    'Fourteen',
    'Fifteen',
    'Sixteen',
    'Seventeen',
    'Eighteen',
    'Nineteen',
  ];
  const tens = [
    '',
    '',
    'Twenty',
    'Thirty',
    'Forty',
    'Fifty',
    'Sixty',
    'Seventy',
    'Eighty',
    'Ninety',
  ];

  const twoDigits = (n: number): string => {
    if (n === 0) return '';
    if (n < 20) return ones[n];
    const t = Math.floor(n / 10);
    const o = n % 10;
    return `${tens[t]}${o ? ` ${ones[o]}` : ''}`;
  };

  const threeDigits = (n: number): string => {
    if (n === 0) return '';
    const h = Math.floor(n / 100);
    const rem = n % 100;
    const parts: string[] = [];
    if (h > 0) parts.push(`${ones[h]} Hundred`);
    if (rem > 0) parts.push(twoDigits(rem));
    return parts.join(' ');
  };

  const convertInt = (n: number): string => {
    if (n === 0) return 'Zero';
    const crore = Math.floor(n / 10000000);
    const lakh = Math.floor((n % 10000000) / 100000);
    const thousand = Math.floor((n % 100000) / 1000);
    const rest = n % 1000;

    const parts: string[] = [];
    if (crore > 0) parts.push(`${convertInt(crore)} Crore`);
    if (lakh > 0) parts.push(`${twoDigits(lakh)} Lakh`);
    if (thousand > 0) parts.push(`${twoDigits(thousand)} Thousand`);
    if (rest > 0) parts.push(threeDigits(rest));
    return parts.join(' ').trim();
  };

  const rupees = Math.floor(safeAmount);
  const paise = Math.round((safeAmount - rupees) * 100);

  let result = `Rupees ${convertInt(rupees)}`;
  if (paise > 0) {
    result += ` and ${twoDigits(paise)} Paise`;
  }
  return `${result} Only`;
}

export function generateNextInvoiceNumber(bills: Invoice[]): string {
  const currentYear = Number(getTodayIST().slice(0, 4)) || new Date().getFullYear();
  const prefix = `INV-${currentYear}-`;
  let maxSeq = 0;

  for (const bill of bills) {
    if (bill.invoiceNumber?.startsWith(prefix)) {
      const suffix = bill.invoiceNumber.slice(prefix.length);
      const parsed = parseInt(suffix, 10);
      if (Number.isFinite(parsed) && parsed > maxSeq) {
        maxSeq = parsed;
      }
    }
  }

  const nextSeq = String(maxSeq + 1).padStart(3, '0');
  return `${prefix}${nextSeq}`;
}

export function generateNextOpeningKhataNo(bills: Invoice[]): string {
  const currentYear = Number(getTodayIST().slice(0, 4)) || new Date().getFullYear();
  const prefix = `PK-${currentYear}-`;
  let maxSeq = 0;

  for (const bill of bills) {
    if (bill.invoiceNumber?.startsWith(prefix)) {
      const suffix = bill.invoiceNumber.slice(prefix.length);
      const parsed = parseInt(suffix, 10);
      if (Number.isFinite(parsed) && parsed > maxSeq) {
        maxSeq = parsed;
      }
    }
  }

  return `${prefix}${String(maxSeq + 1).padStart(3, '0')}`;
}

export function generateNextOrderNumber(bills: Invoice[]): string {
  const currentYear = Number(getTodayIST().slice(0, 4)) || new Date().getFullYear();
  const prefix = `ORD-${currentYear}-`;
  let maxSeq = 0;

  for (const bill of bills) {
    if (bill.invoiceNumber?.startsWith(prefix)) {
      const suffix = bill.invoiceNumber.slice(prefix.length);
      const parsed = parseInt(suffix, 10);
      if (Number.isFinite(parsed) && parsed > maxSeq) {
        maxSeq = parsed;
      }
    }
  }

  return `${prefix}${String(maxSeq + 1).padStart(3, '0')}`;
}

export function sanitizeIndianMobile(mobile: string): string {
  const digits = (mobile || '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    return digits.slice(2);
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    return digits.slice(1);
  }
  return digits;
}

export function getBillModeLabel(mode: BillMode): string {
  switch (mode) {
    case 'ORDER':
      return 'Advance Order (Rate Lock)';
    case 'ESTIMATE':
      return 'Advance Order / Estimate';
    case 'CASH_MEMO':
      return 'Cash Memo (Non-GST)';
    case 'TAX_INVOICE':
      return 'Tax Invoice (GST 3%)';
    case 'OPENING_DUE':
      return 'Purono Khata (Opening Due)';
  }
}

export const SINGLE_PAYMENT_MODES: SinglePaymentMode[] = [
  'Cash',
  'UPI',
  'Card',
  'Bank Transfer',
];

export function isSinglePaymentMode(mode: string): mode is SinglePaymentMode {
  return (SINGLE_PAYMENT_MODES as string[]).includes(mode);
}

export function normalizeSplitPayments(invoice: Invoice): SplitPaymentRow[] {
  if (Array.isArray(invoice.splitPayments) && invoice.splitPayments.length > 0) {
    return invoice.splitPayments.map((row, idx) => ({
      id: row.id || `split-${idx + 1}`,
      mode: isSinglePaymentMode(row.mode) ? row.mode : 'Cash',
      amount: Math.max(0, round2(Number(row.amount) || 0)),
    }));
  }

  if (Array.isArray(invoice.paymentHistory) && invoice.paymentHistory.length > 0) {
    const initEntries = invoice.paymentHistory.filter((p) =>
      (p.id || '').startsWith('pay-init-')
    );
    const source = initEntries.length > 0 ? initEntries : invoice.paymentHistory;
    if (source.length > 0) {
      return source.map((entry, idx) => ({
        id: `split-${idx + 1}`,
        mode: isSinglePaymentMode(entry.mode) ? entry.mode : 'Cash',
        amount: Math.max(0, round2(Number(entry.amount) || 0)),
      }));
    }
  }

  const fallbackMode: SinglePaymentMode = isSinglePaymentMode(invoice.paymentMode)
    ? invoice.paymentMode
    : 'Cash';
  return [
    {
      id: 'split-1',
      mode: fallbackMode,
      amount: Math.max(0, round2(Number(invoice.amountPaid) || 0)),
    },
  ];
}

export function summarizePaymentMode(rows: SplitPaymentRow[]): PaymentMode {
  const nonZero = rows.filter((r) => (Number(r.amount) || 0) > 0);
  const uniqueModes = Array.from(new Set(nonZero.map((r) => r.mode)));
  if (uniqueModes.length > 1) return 'Split/Due';
  if (uniqueModes.length === 1) return uniqueModes[0];
  return rows[0]?.mode || 'Cash';
}

export function buildWhatsAppSummaryText(invoice: Invoice, settings: ShopSettings): string {
  const isOpening = isOpeningDueInvoice(invoice);
  const isOrder = isAdvanceOrderInvoice(invoice);
  const docTitle = isOpening
    ? 'PURONO KHATA (OPENING DUE)'
    : isOrder
      ? 'ORDER BOOKING & ADVANCE RECEIPT'
      : invoice.billMode === 'TAX_INVOICE'
        ? 'TAX INVOICE'
        : 'CASH MEMO';
  const isEstimate = isOrder;

  const itemLines = isOpening
    ? `Khata Details: ${getOpeningDueDescription(invoice) || 'Purono Bakir Khata Entry'}`
    : invoice.items
        .map((item, idx) => {
          const huid = item.huidCode ? ` [HUID: ${item.huidCode}]` : '';
          const notePart = item.sizeNote?.trim() ? ` (${item.sizeNote.trim()})` : '';
          const metalLabel = getMetalDisplayLabel(item.metalCategory, item.customMetalName);
          const wtLabel = isOrder ? 'Est. Wt' : 'Net Wt';
          return `${idx + 1}. ${item.itemName || 'Jewellery Item'}${notePart} (${metalLabel})${huid}\n   ${wtLabel}: ${round3(Number(item.netWeight) || 0).toFixed(3)}g | Total: ${formatRs(item.rowTotal)}`;
        })
        .join('\n');

  const lines: string[] = [
    `*${settings.shopName}*`,
    settings.phone ? `Ph: ${settings.phone}` : '',
    `------------------------------`,
    invoice.status === 'CANCELLED'
      ? `*${docTitle} — [CANCELLED]*`
      : `*${docTitle}*`,
    `${isOrder ? 'Order No' : 'Invoice No'}: *${invoice.invoiceNumber}*`,
    `${isOrder ? 'Booking Date' : 'Date'}: ${formatDateDisplay(invoice.date)}`,
    isOrder && invoice.expectedDeliveryDate
      ? `Expected Delivery: ${formatDateDisplay(invoice.expectedDeliveryDate)}`
      : '',
    `Customer: ${invoice.customerName || 'Walk-in Customer'}${invoice.customerId ? ` (${invoice.customerId})` : ''}`,
    `------------------------------`,
    itemLines,
    `------------------------------`,
    `Sub-Total: ${formatRs(invoice.subTotal)}`,
  ];

  if (invoice.discount > 0) {
    lines.push(`Less: Special Discount: -${formatRs(invoice.discount)}`);
  }
  if (invoice.billMode === 'TAX_INVOICE') {
    lines.push(`Taxable Value: ${formatRs(invoice.taxableAmount)}`);
    lines.push(`CGST (1.5%): ${formatRs(invoice.cgst)}`);
    lines.push(`SGST (1.5%): ${formatRs(invoice.sgst)}`);
  }
  const exchangeRows = normalizeOldExchangeItems(invoice).filter((r) => r.exchangeValue > 0);
  if (exchangeRows.length > 0) {
    exchangeRows.forEach((row) => {
      lines.push(
        `Less: ${row.metalType} Exchange (${row.grossWeight.toFixed(3)}g @ ${row.purityPercent}%): -${formatRs(row.exchangeValue)}`
      );
    });
  } else if (invoice.oldExchange.exchangeValue > 0) {
    lines.push(`Less: Old Metal Exchange Credit: -${formatRs(invoice.oldExchange.exchangeValue)}`);
  }
  if (invoice.roundOff && Math.abs(invoice.roundOff) > 0) {
    const sign = invoice.roundOff > 0 ? '+' : '-';
    lines.push(`Round Off: ${sign}${formatRs(Math.abs(invoice.roundOff))}`);
  }

  lines.push(`*Grand Total: ${formatRs(invoice.grandTotal)}*`);

  const splitPaid = normalizeSplitPayments(invoice).filter((r) => r.amount > 0);
  if (splitPaid.length > 1) {
    const breakdown = splitPaid.map((r) => `${r.mode}: ${formatRs(r.amount)}`).join(' + ');
    lines.push(
      isEstimate
        ? `Advance Received: ${formatRs(invoice.amountPaid)} (${breakdown})`
        : `Paid: ${formatRs(invoice.amountPaid)} (${breakdown})`
    );
  } else {
    lines.push(
      isEstimate
        ? `Advance Received (${invoice.paymentMode}): ${formatRs(invoice.amountPaid)}`
        : `Paid (${invoice.paymentMode}): ${formatRs(invoice.amountPaid)}`
    );
  }

  if (invoice.balanceDue > 0) {
    lines.push(
      isEstimate
        ? `*Balance Payable at Delivery: ${formatRs(invoice.balanceDue)}*`
        : `*Balance Due: ${formatRs(invoice.balanceDue)}*`
    );
  } else {
    lines.push(`Status: Paid in Full`);
  }
  lines.push(`------------------------------`);
  lines.push(`Thank you for shopping with ${settings.shopName}!`);
  if (settings.address) lines.push(settings.address);

  return lines.filter(Boolean).join('\n');
}

export function buildWhatsAppUrl(invoice: Invoice, settings: ShopSettings): string {
  const cleanMobile = sanitizeIndianMobile(invoice.customerMobile);
  const text = buildWhatsAppSummaryText(invoice, settings);
  const encoded = encodeURIComponent(text);

  if (cleanMobile.length === 10) {
    return `https://wa.me/91${cleanMobile}?text=${encoded}`;
  }
  return `https://wa.me/?text=${encoded}`;
}

export function buildDueReceiptWhatsAppUrl(params: {
  invoice: Invoice;
  amountReceived: number;
  paymentMode: string;
  paymentDate: string;
  remainingBalance: number;
  settings: ShopSettings;
}): string {
  const { invoice, amountReceived, paymentMode, paymentDate, remainingBalance, settings } = params;
  const cleanMobile = sanitizeIndianMobile(invoice.customerMobile);
  const lines = [
    `*${settings.shopName}*`,
    settings.phone ? `Ph: ${settings.phone}` : '',
    `------------------------------`,
    `*DUE PAYMENT RECEIPT*`,
    `Invoice No: *${invoice.invoiceNumber}*`,
    `Customer: ${invoice.customerName}${invoice.customerId ? ` (${invoice.customerId})` : ''}`,
    `Payment Date: ${formatDateDisplay(paymentDate)}`,
    `Payment Mode: ${paymentMode}`,
    `*Amount Received: ${formatRs(amountReceived)}*`,
    remainingBalance > 0
      ? `*Remaining Balance Due: ${formatRs(remainingBalance)}*`
      : `Status: *Settled in Full (Zero Due)*`,
    `------------------------------`,
    `Thank you for your payment!`,
  ]
    .filter(Boolean)
    .join('\n');

  const encoded = encodeURIComponent(lines);
  if (cleanMobile.length === 10) {
    return `https://wa.me/91${cleanMobile}?text=${encoded}`;
  }
  return `https://wa.me/?text=${encoded}`;
}

export function buildDueReminderWhatsAppText(params: {
  invoice: Invoice;
  settings: ShopSettings;
  language?: 'en' | 'bn';
}): string {
  const { invoice, settings, language = settings.reminderLanguage || 'en' } = params;
  const custName = invoice.customerName || 'Valued Customer';
  const totalBill = formatRs(invoice.grandTotal, false);
  const paidAmt = formatRs(invoice.amountPaid);
  const pendingDue = formatRs(invoice.balanceDue);
  const isOpening = isOpeningDueInvoice(invoice);
  const khataDesc = isOpening ? getOpeningDueDescription(invoice) : (invoice.itemsSummary || '').trim();

  if (language === 'bn') {
    return [
      `*${settings.shopName}*`,
      settings.phone ? `Ph: ${settings.phone}` : '',
      `------------------------------`,
      `Namaskar *${custName}*,`,
      isOpening
        ? `${settings.shopName} theke apnar Purono Bakir Khata (Ref: *${invoice.invoiceNumber}*, Date: ${formatDateDisplay(invoice.date)}) er hiseb niche dewa holo:`
        : `${settings.shopName} theke apnake sador anurodh janachi je apnar Invoice/Order No: *${invoice.invoiceNumber}* (Date: ${formatDateDisplay(invoice.date)}) er hiseb niche dewa holo:`,
      khataDesc ? `• Khata Biboron: ${khataDesc}` : '',
      `• Total Value: ${totalBill}`,
      `• Joma (Paid): ${paidAmt}`,
      `• *Baki (Pending Due): ${pendingDue}*`,
      `Dayakore apnar subidha moto baki taka ti parishodh korben. Kono proyojone amader sathe jogajog korun.`,
      `Dhanyabad!`,
    ]
      .filter(Boolean)
      .join('\n');
  }

  return [
    `*${settings.shopName}*`,
    settings.phone ? `Ph: ${settings.phone}` : '',
    `------------------------------`,
    `Dear *${custName}*,`,
    isOpening
      ? `Gentle payment reminder from *${settings.shopName}* regarding your Purono Khata entry (*${invoice.invoiceNumber}*, Date: ${formatDateDisplay(invoice.date)}):`
      : `Gentle payment reminder from *${settings.shopName}* regarding your Invoice/Order No: *${invoice.invoiceNumber}* (Date: ${formatDateDisplay(invoice.date)}):`,
    khataDesc ? `• Item / Khata Details: ${khataDesc}` : '',
    `• Total Value: ${totalBill}`,
    `• Paid Amount: ${paidAmt}`,
    `• *Pending Balance Due: ${pendingDue}*`,
    `Kindly clear the pending balance at your convenience. Please reply or call us if you need any assistance.`,
    `Thank you for your continued patronage!`,
  ]
    .filter(Boolean)
    .join('\n');
}

export function buildDueReminderWhatsAppUrl(params: {
  invoice: Invoice;
  settings: ShopSettings;
  language?: 'en' | 'bn';
}): string {
  const cleanMobile = sanitizeIndianMobile(params.invoice.customerMobile);
  const encoded = encodeURIComponent(buildDueReminderWhatsAppText(params));
  if (cleanMobile.length === 10) {
    return `https://wa.me/91${cleanMobile}?text=${encoded}`;
  }
  return `https://wa.me/?text=${encoded}`;
}

export function getDaysUntilMonthDay(isoDate?: string): number | null {
  if (!isoDate || isoDate.length < 10) return null;
  const parts = isoDate.split('-');
  if (parts.length !== 3) return null;
  const month = parseInt(parts[1], 10);
  const day = parseInt(parts[2], 10);
  if (!Number.isFinite(month) || !Number.isFinite(day)) return null;

  const todayIstStr = getTodayIST();
  const todayYear = parseInt(todayIstStr.slice(0, 4), 10);
  const todayMs = Date.parse(`${todayIstStr}T00:00:00+05:30`);
  if (!Number.isFinite(todayMs) || !Number.isFinite(todayYear)) return null;

  const mm = String(month).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  let targetMs = Date.parse(`${todayYear}-${mm}-${dd}T00:00:00+05:30`);
  if (!Number.isFinite(targetMs)) return null;
  if (targetMs < todayMs) {
    targetMs = Date.parse(`${todayYear + 1}-${mm}-${dd}T00:00:00+05:30`);
  }
  const diffMs = targetMs - todayMs;
  return Math.round(diffMs / (1000 * 60 * 60 * 24));
}

export function buildCustomerWishWhatsAppUrl(params: {
  name: string;
  mobile: string;
  occasion: 'Birthday' | 'Anniversary' | 'Greeting';
  settings: ShopSettings;
}): string {
  const { name, mobile, occasion, settings } = params;
  const cleanMobile = sanitizeIndianMobile(mobile);
  let message = '';
  if (occasion === 'Birthday') {
    message = `Warmest Birthday Wishes to you, ${name}! Wishing you a year filled with radiance, joy, and golden moments. With warm regards, ${settings.shopName}`;
  } else if (occasion === 'Anniversary') {
    message = `Happy Anniversary, ${name}! May your bond continue to shine brighter every year. Warm wishes from ${settings.shopName}`;
  } else {
    message = `Warm greetings from ${settings.shopName}, ${name}! Visit our showroom to explore our latest hallmarked gold & diamond collections.`;
  }
  const encoded = encodeURIComponent(message);
  if (cleanMobile.length === 10) {
    return `https://wa.me/91${cleanMobile}?text=${encoded}`;
  }
  return `https://wa.me/?text=${encoded}`;
}

export function normalizePaymentHistory(invoice: Invoice): PaymentHistoryEntry[] {
  if (Array.isArray(invoice.paymentHistory)) {
    return invoice.paymentHistory.map((entry, idx) => ({
      id: entry.id || `pay-${idx}-${Date.now()}`,
      date: entry.date || invoice.date,
      amount: Math.max(0, round2(Number(entry.amount) || 0)),
      mode: entry.mode || invoice.paymentMode || 'Cash',
      note: entry.note || '',
    }));
  }

  const paid = Math.max(0, round2(Number(invoice.amountPaid) || 0));
  if (Array.isArray(invoice.duePayments) && invoice.duePayments.length > 0) {
    const dueSum = invoice.duePayments.reduce((acc, p) => acc + (Number(p.amountPaid) || 0), 0);
    const initialAmt = round2(Math.max(0, paid - dueSum));
    const entries: PaymentHistoryEntry[] = [];
    if (initialAmt > 0) {
      entries.push({
        id: `pay-init-${invoice.invoiceNumber}`,
        date: invoice.date,
        amount: initialAmt,
        mode: invoice.paymentMode || 'Cash',
        note: invoice.billMode === 'ESTIMATE' ? 'Initial Advance' : 'Payment at Billing',
      });
    }
    invoice.duePayments.forEach((p, idx) => {
      entries.push({
        id: p.id || `pay-due-${idx}`,
        date: p.date || invoice.date,
        amount: round2(Number(p.amountPaid) || 0),
        mode: p.paymentMode || 'Cash',
        note: p.note || 'Due Installment',
      });
    });
    return entries;
  }

  if (paid > 0) {
    return [
      {
        id: `pay-init-${invoice.invoiceNumber}`,
        date: invoice.date,
        amount: paid,
        mode: invoice.paymentMode || 'Cash',
        note: invoice.billMode === 'ESTIMATE' ? 'Initial Advance' : 'Payment at Billing',
      },
    ];
  }

  return [];
}

export function sumPaymentHistory(history: PaymentHistoryEntry[]): number {
  return round2(
    history.reduce((sum, item) => sum + Math.max(0, Number(item.amount) || 0), 0)
  );
}

export function buildPaymentStatementWhatsAppText(
  invoice: Invoice,
  history: PaymentHistoryEntry[],
  settings: ShopSettings
): string {
  const paidTotal = sumPaymentHistory(history);
  const dueTotal = round2(Math.max(0, (Number(invoice.grandTotal) || 0) - paidTotal));
  const lines = [
    `*${settings.shopName}*`,
    settings.phone ? `Ph: ${settings.phone}` : '',
    `------------------------------`,
    `*PAYMENT HISTORY STATEMENT*`,
    `Invoice/Order No: *${invoice.invoiceNumber}*`,
    `Date: ${formatDateDisplay(invoice.date)}`,
    invoice.billMode === 'ESTIMATE' && invoice.expectedDeliveryDate
      ? `Expected Delivery: ${formatDateDisplay(invoice.expectedDeliveryDate)}`
      : '',
    `Customer: ${invoice.customerName}${invoice.customerId ? ` (${invoice.customerId})` : ''}`,
    `------------------------------`,
    ...history.map(
      (h, i) =>
        `${i + 1}. ${formatDateDisplay(h.date)} | ${h.mode}${h.note ? ` (${h.note})` : ''}: *${formatRs(h.amount)}*`
    ),
    history.length === 0 ? 'No payments recorded yet.' : '',
    `------------------------------`,
    `Total Order/Bill Value: ${formatRs(invoice.grandTotal)}`,
    `Total Paid: *${formatRs(paidTotal)}*`,
    dueTotal > 0 ? `*Remaining Balance Due: ${formatRs(dueTotal)}*` : `Status: *PAID IN FULL*`,
    `------------------------------`,
    `Thank you for shopping with ${settings.shopName}!`,
  ]
    .filter(Boolean)
    .join('\n');
  return lines;
}

export function buildPaymentStatementWhatsAppUrl(
  invoice: Invoice,
  history: PaymentHistoryEntry[],
  settings: ShopSettings
): string {
  const cleanMobile = sanitizeIndianMobile(invoice.customerMobile);
  const encoded = encodeURIComponent(
    buildPaymentStatementWhatsAppText(invoice, history, settings)
  );
  if (cleanMobile.length === 10) {
    return `https://wa.me/91${cleanMobile}?text=${encoded}`;
  }
  return `https://wa.me/?text=${encoded}`;
}

export function calculateBondhokiInterest(loan: BondhokiLoan, asOfDateIso?: string) {
  const startStr = loan.loanDate || getTodayIST();
  const endStr =
    asOfDateIso ||
    (loan.status === 'RELEASED' && loan.releasedDate
      ? loan.releasedDate
      : getTodayIST());

  const start = new Date(`${startStr}T00:00:00+05:30`);
  const end = new Date(`${endStr}T00:00:00+05:30`);
  const diffMs = end.getTime() - start.getTime();
  const daysElapsed = Number.isFinite(diffMs)
    ? Math.max(0, Math.round(diffMs / (1000 * 60 * 60 * 24)))
    : 0;
  const monthsElapsed = round2(daysElapsed / 30);

  const principal = Math.max(0, Number(loan.principalAmount) || 0);
  const rate = Math.max(0, Number(loan.monthlyInterestRate) || 0);
  const interestPaid = Math.max(0, Number(loan.interestPaid) || 0);
  const principalRepaid = Math.max(0, Number(loan.principalRepaid) || 0);

  const accruedInterest = Math.round(principal * (rate / 100) * (daysElapsed / 30));
  const netReleaseAmount = Math.max(
    0,
    Math.round(principal + accruedInterest - interestPaid - principalRepaid)
  );
  const remainingPrincipal = Math.max(0, round2(principal - principalRepaid));

  return {
    daysElapsed,
    monthsElapsed,
    accruedInterest,
    netReleaseAmount,
    remainingPrincipal,
  };
}

export function generateNextTicketNo(loans: BondhokiLoan[]): string {
  const year = Number(getTodayIST().slice(0, 4)) || new Date().getFullYear();
  const prefix = `GL-${year}-`;
  let maxSeq = 0;
  for (const loan of loans) {
    if (loan.ticketNo?.startsWith(prefix)) {
      const parsed = parseInt(loan.ticketNo.slice(prefix.length), 10);
      if (Number.isFinite(parsed) && parsed > maxSeq) {
        maxSeq = parsed;
      }
    }
  }
  return `${prefix}${String(maxSeq + 1).padStart(3, '0')}`;
}

export function buildBondhokiWhatsAppText(loan: BondhokiLoan, settings: ShopSettings): string {
  const calc = calculateBondhokiInterest(loan);
  const isReleased = loan.status === 'RELEASED';
  const lines = [
    `*${settings.shopName}*`,
    settings.phone ? `Ph: ${settings.phone}` : '',
    `------------------------------`,
    isReleased ? `*BONDHOKI RELEASE RECEIPT*` : `*BONDHOKI (GIRVI) PARCHI*`,
    `Ticket No: *${loan.ticketNo}*`,
    `Loan Date: ${formatDateDisplay(loan.loanDate)}`,
    isReleased && loan.releasedDate
      ? `Released Date: ${formatDateDisplay(loan.releasedDate)}`
      : `Due Date: ${formatDateDisplay(loan.dueDate)}`,
    `Customer: ${loan.customerName}`,
    `KYC Status: Verified on file`,
    `------------------------------`,
    `Item: ${loan.itemDescription} (${loan.metal})`,
    `Gross Wt: ${(Number(loan.grossWeight) || 0).toFixed(3)} gm | Net Wt: ${(Number(loan.netWeight) || 0).toFixed(3)} gm`,
    `Principal Loan: ${formatRs(loan.principalAmount)}`,
    `Interest Rate: ${loan.monthlyInterestRate}% / month`,
    `Duration: ${calc.daysElapsed} days (${calc.monthsElapsed.toFixed(2)} mos)`,
    `Accrued Interest: ${formatRs(calc.accruedInterest)}`,
    `Interest Paid: ${formatRs(loan.interestPaid)} | Principal Repaid: ${formatRs(loan.principalRepaid)}`,
    isReleased
      ? `Status: *GOLD RELEASED & SETTLED*`
      : `*Net Release Amount Today: ${formatRs(calc.netReleaseAmount)}*`,
    `------------------------------`,
    `${settings.shopName}`,
  ]
    .filter(Boolean)
    .join('\n');
  return lines;
}

export function buildBondhokiWhatsAppUrl(loan: BondhokiLoan, settings: ShopSettings): string {
  const cleanMobile = sanitizeIndianMobile(loan.customerMobile);
  const encoded = encodeURIComponent(buildBondhokiWhatsAppText(loan, settings));
  if (cleanMobile.length === 10) {
    return `https://wa.me/91${cleanMobile}?text=${encoded}`;
  }
  return `https://wa.me/?text=${encoded}`;
}

export function generateNextSchemeNo(schemes: SwarnaSanchayScheme[]): string {
  const year = Number(getTodayIST().slice(0, 4)) || new Date().getFullYear();
  const prefix = `SCH-${year}-`;
  let maxSeq = 0;
  for (const scheme of schemes) {
    if (scheme.schemeNo?.startsWith(prefix)) {
      const parsed = parseInt(scheme.schemeNo.slice(prefix.length), 10);
      if (Number.isFinite(parsed) && parsed > maxSeq) {
        maxSeq = parsed;
      }
    }
  }
  return `${prefix}${String(maxSeq + 1).padStart(3, '0')}`;
}

export function calculateSchemeEconomics(params: {
  durationMonths: SchemeDuration;
  monthlyInstallment: number;
  expectedMakingPct: number;
  bonusRule: SchemeBonusRule;
  customBonusAmount: number;
}) {
  const monthly = Math.max(0, round2(Number(params.monthlyInstallment) || 0));
  const makingPct = Math.max(0, Number(params.expectedMakingPct) || 0);
  const duration = params.durationMonths;

  let customerPayMonths: number = duration;
  let bonusMonths = 0;
  let shopBonus = 0;

  if (params.bonusRule === '12M_50_PCT') {
    customerPayMonths = Math.max(1, duration - 1);
    bonusMonths = 1;
    shopBonus = round2(monthly * 0.5);
  } else if (params.bonusRule === '12M_100_PCT') {
    customerPayMonths = Math.max(1, duration - 1);
    bonusMonths = 1;
    shopBonus = round2(monthly);
  } else if (params.bonusRule === '18M_1M_BONUS') {
    customerPayMonths = Math.max(1, duration - 1);
    bonusMonths = 1;
    shopBonus = round2(monthly);
  } else if (params.bonusRule === '24M_2M_BONUS') {
    customerPayMonths = Math.max(1, duration - 2);
    bonusMonths = 2;
    shopBonus = round2(monthly * 2);
  } else {
    customerPayMonths = duration;
    bonusMonths = 0;
    shopBonus = Math.max(0, round2(Number(params.customBonusAmount) || 0));
  }

  const totalCustomerPays = round2(customerPayMonths * monthly);
  const maturityValue = round2(totalCustomerPays + shopBonus);
  const estimatedMakingMargin = round2(maturityValue * (makingPct / 100));
  const netProfitMargin = round2(estimatedMakingMargin - shopBonus);
  const isLossFree = estimatedMakingMargin >= shopBonus;

  return {
    customerPayMonths,
    bonusMonths,
    totalCustomerPays,
    shopBonus,
    maturityValue,
    estimatedMakingMargin,
    netProfitMargin,
    isLossFree,
  };
}

export function getSchemePaidSummary(scheme: SwarnaSanchayScheme) {
  const paidInstallments = (scheme.installments || []).filter((i) => i.paid);
  const totalPaidAmount = round2(
    paidInstallments.reduce((sum, i) => sum + (Number(i.amount) || 0), 0)
  );
  const econ = calculateSchemeEconomics({
    durationMonths: scheme.durationMonths,
    monthlyInstallment: scheme.monthlyInstallment,
    expectedMakingPct: scheme.expectedMakingPct,
    bonusRule: scheme.bonusRule,
    customBonusAmount: scheme.customBonusAmount,
  });
  return {
    paidCount: paidInstallments.length,
    totalPayableCount: econ.customerPayMonths,
    totalPaidAmount,
    ...econ,
  };
}

export function buildSchemeWhatsAppUrl(
  scheme: SwarnaSanchayScheme,
  settings: ShopSettings
): string {
  const summary = getSchemePaidSummary(scheme);
  const cleanMobile = sanitizeIndianMobile(scheme.customerMobile);
  const isClosedEarly = scheme.status === 'CLOSED_EARLY';
  const lines = [
    `*${settings.shopName}*`,
    settings.phone ? `Ph: ${settings.phone}` : '',
    `------------------------------`,
    isClosedEarly
      ? `*SWARNA SANCHAY — PREMATURE CLOSURE SETTLEMENT*`
      : `*SWARNA SANCHAY GOLD SCHEME PASSBOOK*`,
    `Scheme No: *${scheme.schemeNo}*`,
    `Customer: ${scheme.customerName}`,
    `Plan: ${scheme.durationMonths} Months (${formatRs(scheme.monthlyInstallment)}/mo)`,
    `Installments Paid: *${summary.paidCount} / ${summary.totalPayableCount}*`,
    `Total Deposited (Principal): *${formatRs(summary.totalPaidAmount)}*`,
    isClosedEarly
      ? `Bonus Earned (Early Exit): ${formatRs(scheme.earlyClosureBonusEarned ?? 0)}`
      : `Shop Bonus on Maturity: ${formatRs(scheme.shopBonusAmount)}`,
    isClosedEarly
      ? `*Redeemable Jewellery Value: ${formatRs(scheme.redeemableValue ?? summary.totalPaidAmount)}*`
      : `Maturity Value: *${formatRs(scheme.maturityValue)}*`,
    isClosedEarly && scheme.closedDate
      ? `Closure Date: ${formatDateDisplay(scheme.closedDate)}`
      : '',
    `Status: *${isClosedEarly ? 'CLOSED EARLY' : scheme.status}*`,
    `------------------------------`,
    `Redeemable against Gold/Diamond jewellery purchase only.`,
    `Thank you for saving with ${settings.shopName}!`,
  ]
    .filter(Boolean)
    .join('\n');

  const encoded = encodeURIComponent(lines);
  if (cleanMobile.length === 10) {
    return `https://wa.me/91${cleanMobile}?text=${encoded}`;
  }
  return `https://wa.me/?text=${encoded}`;
}

export function isMonthDayToday(isoDate?: string): boolean {
  if (!isoDate || isoDate.length < 10) return false;
  const parts = isoDate.split('-');
  if (parts.length !== 3) return false;
  const m = parseInt(parts[1], 10);
  const d = parseInt(parts[2], 10);
  const todayIst = getTodayIST().split('-');
  return parseInt(todayIst[1], 10) === m && parseInt(todayIst[2], 10) === d;
}

export function isMonthDayThisMonth(isoDate?: string): boolean {
  if (!isoDate || isoDate.length < 10) return false;
  const parts = isoDate.split('-');
  if (parts.length !== 3) return false;
  const m = parseInt(parts[1], 10);
  const todayIst = getTodayIST().split('-');
  return parseInt(todayIst[1], 10) === m;
}

export function buildMarketingWhatsAppUrl(mobile: string, message: string): string {
  const cleanMobile = sanitizeIndianMobile(mobile);
  const encoded = encodeURIComponent(message);
  if (cleanMobile.length === 10) {
    return `https://wa.me/91${cleanMobile}?text=${encoded}`;
  }
  return `https://wa.me/?text=${encoded}`;
}
