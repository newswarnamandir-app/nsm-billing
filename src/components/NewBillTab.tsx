import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  Eye,
  FileDown,
  Hammer,
  History,
  ImagePlus,
  Layers,
  Lock,
  MessageCircle,
  Plus,
  Printer,
  QrCode,
  RotateCcw,
  Ruler,
  Save,
  Search,
  ShieldAlert,
  Tag,
  Trash2,
  UserCheck,
  Wallet,
  X,
} from 'lucide-react';
import {
  BillItem,
  Customer,
  Invoice,
  KarigorEntry,
  MetalCategory,
  OldExchangeMetalType,
  OldExchangeRow,
  PrintSize,
  ShopSettings,
  SinglePaymentMode,
  SplitPaymentRow,
  StockItem,
  StoneWeightUnit,
} from '../types';
import {
  aggregateOldExchangeItems,
  ALL_METAL_CATEGORIES,
  calculateInvoiceTotals,
  calculateOldExchange,
  calculateOldExchangeRow,
  convertBhoriAnaRottiToGrams,
  convertStoneToGrams,
  derive24kFrom22k,
  formatINR,
  getDefaultHsnForMetal,
  getDefaultRateForCategory,
  getInvoiceCashReceivedTotal,
  getMetalDisplayLabel,
  isAdvanceOrderInvoice,
  isSilverCategory,
  maskAadhaar,
  normalizeOldExchangeItems,
  normalizeSplitPayments,
  numberToIndianWords,
  recalculateItem,
  requiresBisHuidReminder,
  round2,
  round3,
  sanitizeIndianMobile,
  SINGLE_PAYMENT_MODES,
  summarizePaymentMode,
} from '../utils/calculations';
import { compressImageFileToBase64, estimateBase64Kb } from '../utils/imageCompression';
import { generateCustomerId } from '../utils/storage';
import { getItemGroupsForCategory } from '../utils/itemMaster';
import { shareInvoicePdfOnWhatsApp } from './InvoicePrintView';
import { KarigorJobSlipModal } from './KarigorJobSlipModal';
import { QrScannerModal } from './QrScannerModal';
import { SizeChartModal } from './SizeChartModal';

interface NumericInputProps {
  value: number;
  onChangeValue: (num: number) => void;
  placeholder?: string;
  step?: string;
  min?: number;
  max?: number;
  decimals?: number;
  className?: string;
}

/**
 * Allows natural decimal typing (e.g. "0.", "0.450") without React swallowing "0."
 * while calling onChangeValue(Number(raw) || 0) instantaneously on every keystroke.
 */
const NumericInput: React.FC<NumericInputProps> = ({
  value,
  onChangeValue,
  placeholder = '0',
  step = 'any',
  min = 0,
  max,
  decimals,
  className = '',
}) => {
  const formatVal = (num: number): string => {
    if (!num) return '';
    return decimals !== undefined ? Number(num).toFixed(decimals) : String(num);
  };

  const [text, setText] = useState<string>(() => formatVal(value));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setText(formatVal(value));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, focused, decimals]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    setText(raw);
    if (raw === '' || raw === '-' || raw === '.') {
      onChangeValue(0);
      return;
    }
    let parsed = Number(raw);
    if (!Number.isFinite(parsed)) parsed = 0;
    if (min !== undefined && parsed < min) parsed = min;
    if (max !== undefined && parsed > max) parsed = max;
    onChangeValue(parsed);
  };

  const handleBlur = () => {
    setFocused(false);
    setText(formatVal(value));
  };

  return (
    <input
      type="number"
      inputMode="decimal"
      step={step}
      min={min}
      max={max}
      value={text}
      placeholder={placeholder}
      onFocus={() => setFocused(true)}
      onBlur={handleBlur}
      onChange={handleChange}
      className={className}
    />
  );
};

interface NewBillTabProps {
  draftInvoice: Invoice;
  isEditing: boolean;
  isCurrentBillSaved: boolean;
  editingOriginalInvoiceNo?: string;
  settings: ShopSettings;
  customers: Customer[];
  stockItems: StockItem[];
  saving: boolean;
  onChangeDraft: (updated: Invoice) => void;
  onSaveBill: (invoice: Invoice) => Promise<Invoice | null>;
  onResetDraft: () => void;
  onCancelEdit: () => void;
  onOpenPrintPreview: (invoice: Invoice, size: PrintSize) => void;
  onOpenPaymentLedger: (invoice: Invoice) => void;
  currentUserName?: string;
  canLogCashOutflow?: boolean;
  onOpenCashOutflow?: () => void;
  hasUnsavedDraft?: boolean;
  knownKarigors?: string[];
  onSaveKarigorEntry?: (entry: KarigorEntry) => Promise<void>;
  onNotify?: (text: string, tone?: 'success' | 'info' | 'error') => void;
}

interface ItemComboboxProps {
  value: string;
  metalCategory: MetalCategory;
  onChange: (nextVal: string) => void;
}

const ItemCombobox: React.FC<ItemComboboxProps> = ({
  value,
  metalCategory,
  onChange,
}) => {
  const [open, setOpen] = useState(false);
  const [browseAll, setBrowseAll] = useState(false);
  const [dropdownRect, setDropdownRect] = useState<{
    top: number;
    left: number;
    width: number;
  } | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const groups = useMemo(() => getItemGroupsForCategory(metalCategory), [metalCategory]);

  const filteredGroups = useMemo(() => {
    const q = value.trim().toLowerCase();
    if (browseAll || !q) return groups;
    return groups
      .map((g) => {
        if (g.group.toLowerCase().includes(q)) return g;
        const matchingItems = g.items.filter((item) => item.toLowerCase().includes(q));
        return { ...g, items: matchingItems };
      })
      .filter((g) => g.items.length > 0);
  }, [groups, value, browseAll]);

  const updateRect = () => {
    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const maxW = Math.max(rect.width, 285);
    const clampedLeft = Math.min(rect.left, Math.max(8, window.innerWidth - maxW - 12));
    setDropdownRect({
      top: rect.bottom + 4,
      left: clampedLeft,
      width: maxW,
    });
  };

  useEffect(() => {
    if (!open) return;
    updateRect();
    const handleReposition = () => updateRect();
    window.addEventListener('scroll', handleReposition, true);
    window.addEventListener('resize', handleReposition);
    return () => {
      window.removeEventListener('scroll', handleReposition, true);
      window.removeEventListener('resize', handleReposition);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative flex items-center">
      <input
        type="text"
        placeholder={`Search or type ${metalCategory} item...`}
        value={value}
        onFocus={() => {
          setBrowseAll(!value.trim());
          updateRect();
          setOpen(true);
        }}
        onBlur={() => setTimeout(() => setOpen(false), 180)}
        onChange={(e) => {
          setBrowseAll(false);
          onChange(e.target.value);
          if (!open) {
            updateRect();
            setOpen(true);
          }
        }}
        className="h-9 w-full rounded-md border border-slate-300 bg-white pl-2.5 pr-9 text-sm font-medium text-slate-900 placeholder:text-xs placeholder:text-slate-400 focus:border-amber-600 focus:outline-none"
      />
      <div className="absolute right-1 flex items-center">
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            setBrowseAll(true);
            updateRect();
            setOpen((prev) => !prev);
          }}
          title={`Browse ${metalCategory} items`}
          className="inline-flex h-7 w-7 items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-[#0B132B]"
        >
          <ChevronDown className="h-3.5 w-3.5" />
        </button>
      </div>

      {open && dropdownRect && (
        <div
          style={{
            position: 'fixed',
            top: dropdownRect.top,
            left: dropdownRect.left,
            width: dropdownRect.width,
          }}
          className="z-50 max-h-64 overflow-y-auto rounded-xl border border-[#D4AF37]/70 bg-white shadow-2xl"
        >
          <div className="sticky top-0 z-10 flex items-center justify-between border-b border-[#E8DFD1] bg-[#FAF7F2] px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-[#785106]">
            <span>{metalCategory} Item Master</span>
            <span className="font-normal normal-case text-slate-500">Pick or type custom</span>
          </div>

          {filteredGroups.length === 0 ? (
            <div className="px-3 py-3 text-xs text-slate-600">
              Using custom name:{' '}
              <strong className="text-[#0B132B]">“{value.trim()}”</strong>
            </div>
          ) : (
            filteredGroups.map((group) => (
              <div key={group.group} className="border-b border-[#F3EFE6] last:border-b-0">
                <div className="bg-[#FDFBF7] px-3 py-1 text-[10px] font-extrabold uppercase tracking-wider text-[#B8860B]">
                  {group.group}
                </div>
                {group.items.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onMouseDown={() => {
                      onChange(preset);
                      setOpen(false);
                    }}
                    className={`block w-full px-3 py-1.5 text-left text-xs font-semibold transition-colors hover:bg-[#FEF9EC] hover:text-[#785106] ${
                      preset.toLowerCase() === value.trim().toLowerCase()
                        ? 'bg-[#FEF9EC] text-[#785106]'
                        : 'text-[#0B132B]'
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
};

export function createEmptyBillItem(
  settings: ShopSettings,
  category: MetalCategory = 'Gold 22K'
): BillItem {
  const rate = getDefaultRateForCategory(category, settings);
  const silver = isSilverCategory(category);
  return recalculateItem({
    id: `item-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    itemName: '',
    sizeNote: '',
    metalCategory: category,
    customMetalName: '',
    huidCode: '',
    grossWeight: 0,
    stoneWeight: 0,
    stoneWeightUnit: 'gm',
    netWeight: 0,
    metalRate: rate,
    makingChargeValue: silver ? 20 : 10,
    makingChargeUnit: silver ? 'per_gm' : '%',
    makingChargeAmount: 0,
    makingAmount: 0,
    metalValue: 0,
    stoneValue: 0,
    hallmarkCharge: 0,
    rowTotal: 0,
  });
}

export const NewBillTab: React.FC<NewBillTabProps> = ({
  draftInvoice,
  isEditing,
  isCurrentBillSaved,
  editingOriginalInvoiceNo,
  settings,
  customers,
  stockItems,
  saving,
  onChangeDraft,
  onSaveBill,
  onResetDraft,
  onCancelEdit,
  onOpenPrintPreview,
  onOpenPaymentLedger,
  currentUserName = 'Staff',
  canLogCashOutflow = false,
  onOpenCashOutflow,
  hasUnsavedDraft = false,
  knownKarigors = [],
  onSaveKarigorEntry,
  onNotify,
}) => {
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [showKycFields, setShowKycFields] = useState(
    Boolean(
      draftInvoice.customerPan ||
        draftInvoice.customerAadhaar ||
        draftInvoice.customerDob ||
        draftInvoice.customerAnniversary
    )
  );
  const [autoFilledNotice, setAutoFilledNotice] = useState<string | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [confirmResetDraft, setConfirmResetDraft] = useState(false);
  const [sharingPdf, setSharingPdf] = useState(false);
  const [sizeChartModalOpen, setSizeChartModalOpen] = useState(false);
  const [sizeChartTargetIdx, setSizeChartTargetIdx] = useState(0);
  const [stockSearch, setStockSearch] = useState('');
  const [stockDropdownOpen, setStockDropdownOpen] = useState(false);
  const [stockFilterType, setStockFilterType] = useState<'ALL' | 'TAGGED' | 'BULK'>('ALL');
  const [qrScannerOpen, setQrScannerOpen] = useState(false);
  const [karigorSlipOpen, setKarigorSlipOpen] = useState(false);
  const [compressingOrderPhoto, setCompressingOrderPhoto] = useState(false);
  const orderPhotoInputRef = useRef<HTMLInputElement | null>(null);

  // Quick Bhori / Ana / Rotti to Gram Converter
  const [bhoriOpen, setBhoriOpen] = useState(false);
  const [bhoriInput, setBhoriInput] = useState('');
  const [anaInput, setAnaInput] = useState('');
  const [rottiInput, setRottiInput] = useState('');
  const convertedBhoriGrams = useMemo(
    () =>
      convertBhoriAnaRottiToGrams(
        parseFloat(bhoriInput) || 0,
        parseFloat(anaInput) || 0,
        parseFloat(rottiInput) || 0
      ),
    [bhoriInput, anaInput, rottiInput]
  );

  // Explicit Quick Payment / Advance Entry controls
  const [quickPayAmount, setQuickPayAmount] = useState<number>(0);
  const [quickPayMode, setQuickPayMode] = useState<SinglePaymentMode>('Cash');
  const [paymentAddedNotice, setPaymentAddedNotice] = useState<string | null>(null);

  const isEstimate = isAdvanceOrderInvoice(draftInvoice);
  const minAdvanceLockPct = Math.min(100, Math.max(0, Number(settings.minAdvanceLockPct ?? 60) || 0));
  const orderAdvancePct = useMemo(() => {
    const gt = Number(draftInvoice.grandTotal) || 0;
    const paid = Number(draftInvoice.amountPaid) || 0;
    if (gt <= 0) return 0;
    return round2((paid / gt) * 100);
  }, [draftInvoice.grandTotal, draftInvoice.amountPaid]);
  const meetsMinAdvanceLock = (Number(draftInvoice.grandTotal) || 0) > 0 && orderAdvancePct >= minAdvanceLockPct;
  const effectiveRateLocked = isEstimate
    ? draftInvoice.rateLockManualOverride === 'LOCKED'
      ? true
      : draftInvoice.rateLockManualOverride === 'UNLOCKED'
        ? false
        : meetsMinAdvanceLock || Boolean(draftInvoice.rateLockOverride)
    : false;

  const carriedForwardAdvance = useMemo(() => {
    if (!Array.isArray(draftInvoice.paymentHistory)) return 0;
    return round2(
      draftInvoice.paymentHistory
        .filter((p) => (p.id || '').startsWith('pay-ord-adv-'))
        .reduce((sum, p) => sum + Math.max(0, Number(p.amount) || 0), 0)
    );
  }, [draftInvoice.paymentHistory]);

  const totalCashOnInvoice = useMemo(
    () => getInvoiceCashReceivedTotal(draftInvoice),
    [draftInvoice]
  );
  const triggersSec269ST = totalCashOnInvoice >= 200000;

  const requiresPanCompliance = (Number(draftInvoice.grandTotal) || 0) >= 200000;
  const panTrimmed = (draftInvoice.customerPan || '').trim();
  const isPanMissing = requiresPanCompliance && panTrimmed.length < 10;

  useEffect(() => {
    if (requiresPanCompliance && !showKycFields) {
      setShowKycFields(true);
    }
  }, [requiresPanCompliance, showKycFields]);

  const matchedCustomer = useMemo(() => {
    const cleaned = sanitizeIndianMobile(draftInvoice.customerMobile);
    if (cleaned.length >= 10) {
      const byMobile = customers.find((c) => sanitizeIndianMobile(c.mobile) === cleaned);
      if (byMobile) return byMobile;
    }
    if (draftInvoice.customerId) {
      return customers.find((c) => c.customerId === draftInvoice.customerId);
    }
    return undefined;
  }, [customers, draftInvoice.customerMobile, draftInvoice.customerId]);

  const splitRows = useMemo(() => {
    if (Array.isArray(draftInvoice.splitPayments)) {
      return draftInvoice.splitPayments.filter((r) => (Number(r.amount) || 0) > 0);
    }
    return normalizeSplitPayments(draftInvoice).filter((r) => (Number(r.amount) || 0) > 0);
  }, [draftInvoice]);

  const exchangeRows = useMemo(() => normalizeOldExchangeItems(draftInvoice), [draftInvoice]);

  const recomputeDraft = (
    nextPartial: Partial<Invoice>,
    syncFullPaidIfMatched = false
  ): Invoice => {
    const merged: Invoice = {
      ...draftInvoice,
      ...nextPartial,
    };
    const items = merged.items.map(recalculateItem);
    const nextExchangeRows =
      nextPartial.oldExchangeItems !== undefined
        ? nextPartial.oldExchangeItems.map(calculateOldExchangeRow)
        : normalizeOldExchangeItems(merged);
    const oldExchange =
      nextPartial.oldExchangeItems !== undefined
        ? aggregateOldExchangeItems(nextExchangeRows)
        : nextExchangeRows.length > 0
          ? aggregateOldExchangeItems(nextExchangeRows)
          : calculateOldExchange(merged.oldExchange);

    const prevWasFullPaid =
      Math.abs((Number(draftInvoice.amountPaid) || 0) - (Number(draftInvoice.grandTotal) || 0)) < 0.5 &&
      (Number(draftInvoice.grandTotal) || 0) > 0;

    const priorOrderAdvance = Array.isArray(merged.paymentHistory)
      ? round2(
          merged.paymentHistory
            .filter((p) => (p.id || '').startsWith('pay-ord-adv-'))
            .reduce((acc, p) => acc + Math.max(0, Number(p.amount) || 0), 0)
        )
      : 0;

    let nextSplits: SplitPaymentRow[] =
      nextPartial.splitPayments !== undefined
        ? nextPartial.splitPayments
        : Array.isArray(merged.splitPayments)
          ? merged.splitPayments
          : normalizeSplitPayments(merged).filter((r) => (Number(r.amount) || 0) > 0);

    const prelimSplitSum = round2(
      nextSplits.reduce((acc, row) => acc + Math.max(0, Number(row.amount) || 0), 0)
    );
    const prelimTotalPaid = round2(priorOrderAdvance + prelimSplitSum);

    const prelimTotals = calculateInvoiceTotals(
      items,
      oldExchange,
      Number(merged.discount) || 0,
      merged.billMode,
      nextPartial.splitPayments !== undefined ? prelimTotalPaid : Number(merged.amountPaid) || 0
    );

    let finalPaid =
      nextPartial.splitPayments !== undefined
        ? prelimTotalPaid
        : Math.max(priorOrderAdvance, Number(merged.amountPaid) || 0);

    if (syncFullPaidIfMatched && prevWasFullPaid && nextSplits.length === 1) {
      const remainingAfterAdv = round2(Math.max(0, prelimTotals.grandTotal - priorOrderAdvance));
      finalPaid = round2(priorOrderAdvance + remainingAfterAdv);
      nextSplits = [{ ...nextSplits[0], amount: remainingAfterAdv }];
    }

    const totals = calculateInvoiceTotals(
      items,
      oldExchange,
      Number(merged.discount) || 0,
      merged.billMode,
      finalPaid
    );

    const nextPaymentMode = summarizePaymentMode(nextSplits);
    const isOrderMode = isAdvanceOrderInvoice(merged);
    const computedAdvPct =
      totals.grandTotal > 0 ? round2((finalPaid / totals.grandTotal) * 100) : 0;
    const meetsMinLock = totals.grandTotal > 0 && computedAdvPct >= minAdvanceLockPct;
    const manualChoice = merged.rateLockManualOverride;
    const nextIsRateLocked = isOrderMode
      ? manualChoice === 'LOCKED'
        ? true
        : manualChoice === 'UNLOCKED'
          ? false
          : meetsMinLock
      : merged.isRateLocked;
    const overrideOn = isOrderMode ? nextIsRateLocked && !meetsMinLock : false;

    return {
      ...merged,
      items,
      oldExchange,
      oldExchangeItems: nextExchangeRows,
      discount: Number(merged.discount) || 0,
      splitPayments: nextSplits,
      paymentMode: nextPaymentMode,
      amountPaid: finalPaid,
      ...(isOrderMode
        ? {
            isRateLocked: nextIsRateLocked,
            rateLocked: nextIsRateLocked,
            rateLockOverride: overrideOn,
            rateLockManualOverride: manualChoice,
            advancePctAtBooking: computedAdvPct,
            rateLockedDate: nextIsRateLocked ? merged.rateLockedDate || merged.date : undefined,
            rateLockedBy: overrideOn
              ? merged.rateLockedBy || currentUserName || 'Staff'
              : undefined,
          }
        : {}),
      ...totals,
    };
  };

  const handleMobileChange = (val: string) => {
    const cleaned = sanitizeIndianMobile(val);
    const match =
      cleaned.length === 10
        ? customers.find((c) => sanitizeIndianMobile(c.mobile) === cleaned)
        : undefined;

    if (match) {
      setAutoFilledNotice(`Auto-filled customer: ${match.name} (${match.customerId})`);
      setTimeout(() => setAutoFilledNotice(null), 3200);
      if (match.pan || match.aadhaar || match.dob || match.anniversary) {
        setShowKycFields(true);
      }
      onChangeDraft(
        recomputeDraft({
          customerMobile: val,
          customerName: match.name,
          customerAddress: match.address || draftInvoice.customerAddress,
          customerId: match.customerId,
          customerPan: match.pan || draftInvoice.customerPan || '',
          customerAadhaar: match.aadhaar || draftInvoice.customerAadhaar || '',
          customerDob: match.dob || draftInvoice.customerDob || '',
          customerAnniversary: match.anniversary || draftInvoice.customerAnniversary || '',
        })
      );
    } else {
      const assignedId =
        cleaned.length > 0
          ? draftInvoice.customerId && !customers.some((c) => c.customerId === draftInvoice.customerId)
            ? draftInvoice.customerId
            : generateCustomerId(customers, settings.shopPrefix)
          : '';
      onChangeDraft(
        recomputeDraft({
          customerMobile: val,
          customerId: assignedId || undefined,
        })
      );
    }
    setShowSuggestions(val.trim().length >= 3);
  };

  const matchingCustomers = useMemo(() => {
    const q = draftInvoice.customerMobile.trim().toLowerCase();
    if (q.length < 2) return [];
    return customers
      .filter(
        (c) =>
          c.mobile.includes(q) ||
          c.name.toLowerCase().includes(q) ||
          c.customerId.toLowerCase().includes(q)
      )
      .slice(0, 5);
  }, [customers, draftInvoice.customerMobile]);

  const handleSelectCustomer = (c: Customer) => {
    setShowSuggestions(false);
    setAutoFilledNotice(`Selected ${c.name} (${c.customerId})`);
    setTimeout(() => setAutoFilledNotice(null), 2800);
    if (c.pan || c.aadhaar || c.dob || c.anniversary) {
      setShowKycFields(true);
    }
    onChangeDraft(
      recomputeDraft({
        customerMobile: c.mobile,
        customerName: c.name,
        customerAddress: c.address,
        customerId: c.customerId,
        customerPan: c.pan || '',
        customerAadhaar: c.aadhaar || '',
        customerDob: c.dob || '',
        customerAnniversary: c.anniversary || '',
      })
    );
  };

  const handleItemChange = <K extends keyof BillItem>(
    index: number,
    field: K,
    value: BillItem[K]
  ) => {
    const nextItems = draftInvoice.items.map((item, idx) => {
      if (idx !== index) return item;
      const updated = { ...item, [field]: value };
      if (field === 'metalCategory') {
        const cat = value as MetalCategory;
        updated.metalRate = getDefaultRateForCategory(cat, settings);
        updated.hsnCode = getDefaultHsnForMetal(cat);
        if (isSilverCategory(cat)) {
          updated.makingChargeUnit = 'per_gm';
          updated.makingChargeValue = 20;
          updated.hallmarkCharge = 0;
        } else if (cat === 'Diamond/Stone') {
          updated.makingChargeValue = 0;
          updated.hallmarkCharge = 0;
        } else if (cat === 'Custom Metal') {
          updated.makingChargeUnit = '%';
          updated.makingChargeValue = 10;
        } else {
          updated.makingChargeUnit = '%';
          updated.makingChargeValue = 10;
        }
      }
      return recalculateItem(updated);
    });
    onChangeDraft(recomputeDraft({ items: nextItems }, true));
  };

  const handleAddItem = () => {
    const newItem = createEmptyBillItem(settings, 'Gold 22K');
    onChangeDraft(recomputeDraft({ items: [...draftInvoice.items, newItem] }, true));
  };

  const handleRemoveItem = (index: number) => {
    if (draftInvoice.items.length <= 1) {
      onChangeDraft(recomputeDraft({ items: [createEmptyBillItem(settings)] }, true));
      return;
    }
    const nextItems = draftInvoice.items.filter((_, idx) => idx !== index);
    onChangeDraft(recomputeDraft({ items: nextItems }, true));
  };

  const handleOpenSizeChartForRow = (rowIdx: number) => {
    setSizeChartTargetIdx(rowIdx);
    setSizeChartModalOpen(true);
  };

  const handleInsertSizeNote = (itemIndex: number, sizeLabel: string) => {
    const target = draftInvoice.items[itemIndex];
    if (!target) return;
    const existing = (target.sizeNote || '').trim();
    const nextNote = existing
      ? existing.includes(sizeLabel)
        ? existing
        : `${existing} | ${sizeLabel}`
      : sizeLabel;
    handleItemChange(itemIndex, 'sizeNote', nextNote);
    onNotify?.(`Added "${sizeLabel}" to Item #${itemIndex + 1}.`, 'success');
  };

  const matchedStockResults = useMemo(() => {
    const usedTaggedIds = new Set(
      draftInvoice.items
        .filter((it) => it.stockId && it.stockType === 'TAGGED')
        .map((it) => it.stockId as string)
    );

    const available = stockItems.filter((s) => {
      if (s.status !== 'AVAILABLE') return false;
      if (stockFilterType !== 'ALL' && s.stockType !== stockFilterType) return false;
      if (s.stockType === 'TAGGED' && usedTaggedIds.has(s.id)) return false;
      if (s.stockType === 'BULK' && (Number(s.pieceCount) || 0) <= 0 && (Number(s.netWeight) || 0) <= 0) {
        return false;
      }
      return true;
    });

    const q = stockSearch.trim().toLowerCase();
    if (!q) return available.slice(0, 12);

    const isNumericQuery = /^\d+(\.\d+)?$/.test(q);
    const numQ = isNumericQuery ? Number(q) : NaN;

    return available
      .map((s) => {
        const netStr = round3(Number(s.netWeight) || 0).toFixed(3);
        const grossStr = round3(Number(s.grossWeight) || 0).toFixed(3);
        const textMatch =
          s.tagCode.toLowerCase().includes(q) ||
          s.itemName.toLowerCase().includes(q) ||
          (s.designNote || '').toLowerCase().includes(q) ||
          (s.huidCode || '').toLowerCase().includes(q) ||
          netStr.includes(q) ||
          grossStr.includes(q);

        const weightDiff = isNumericQuery
          ? Math.min(
              Math.abs((Number(s.netWeight) || 0) - numQ),
              Math.abs((Number(s.grossWeight) || 0) - numQ)
            )
          : Infinity;
        const nearWeightMatch = isNumericQuery && weightDiff <= 0.08;

        if (!textMatch && !nearWeightMatch) return null;

        let score = 100;
        if (s.tagCode.toLowerCase() === q) score = 0;
        else if (s.tagCode.toLowerCase().startsWith(q)) score = 1;
        else if (isNumericQuery && nearWeightMatch) score = 2 + weightDiff;
        else if (textMatch) score = 20;

        return { stock: s, score };
      })
      .filter((entry): entry is { stock: StockItem; score: number } => entry !== null)
      .sort((a, b) => a.score - b.score)
      .slice(0, 15)
      .map((entry) => entry.stock);
  }, [stockItems, draftInvoice.items, stockFilterType, stockSearch]);

  const handlePickReadyStock = (stock: StockItem) => {
    const newItem = recalculateItem({
      id: `item-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      itemName: stock.itemName,
      sizeNote: stock.designNote || '',
      metalCategory: stock.metalCategory,
      customMetalName: stock.customMetalName || '',
      huidCode: stock.huidCode || '',
      grossWeight: stock.stockType === 'TAGGED' ? round3(stock.grossWeight) : 0,
      stoneWeight: stock.stockType === 'TAGGED' ? round3(stock.stoneWeight) : 0,
      stoneWeightUnit: stock.stoneWeightUnit || 'gm',
      netWeight: 0,
      metalRate: getDefaultRateForCategory(stock.metalCategory, settings),
      makingChargeValue: stock.makingChargeValue,
      makingChargeUnit: stock.makingChargeUnit,
      makingChargeAmount: 0,
      makingAmount: 0,
      metalValue: 0,
      stoneValue: 0,
      hallmarkCharge: 0,
      rowTotal: 0,
      stockId: stock.id,
      stockTagCode: stock.tagCode,
      stockType: stock.stockType,
      stockPiecesDeducted: 1,
    });

    const emptyRowIdx = draftInvoice.items.findIndex(
      (it) => !it.itemName.trim() && (Number(it.grossWeight) || 0) === 0 && !it.stockId
    );
    const nextItems =
      emptyRowIdx >= 0
        ? draftInvoice.items.map((it, idx) => (idx === emptyRowIdx ? newItem : it))
        : [...draftInvoice.items, newItem];

    onChangeDraft(recomputeDraft({ items: nextItems }, true));
    setStockSearch('');
    setStockDropdownOpen(false);

    if (stock.stockType === 'TAGGED') {
      onNotify?.(
        `Added ${stock.tagCode} (${round3(stock.netWeight).toFixed(3)}g) from Ready Stock.`,
        'success'
      );
    } else {
      onNotify?.(
        `Linked Tray ${stock.tagCode}. Enter exact scale weight (gm) & piece count on the row.`,
        'info'
      );
    }
  };

  const handleScannedTagCode = (rawScanned: string) => {
    const cleaned = rawScanned.trim().toUpperCase().replace(/^NSM[:\-\s]+/, '');
    if (!cleaned) return;
    const match = stockItems.find(
      (s) =>
        s.tagCode.trim().toUpperCase() === cleaned ||
        (s.huidCode && s.huidCode.trim().toUpperCase() === cleaned)
    );
    if (!match) {
      setStockSearch(cleaned);
      setStockDropdownOpen(true);
      onNotify?.(`Tag "${cleaned}" not found in Ready Stock.`, 'error');
      return;
    }
    if (match.status === 'SOLD') {
      onNotify?.(
        `Tag ${match.tagCode} is already marked SOLD${match.soldInvoiceNo ? ` (${match.soldInvoiceNo})` : ''}.`,
        'error'
      );
      return;
    }
    const alreadyAdded =
      match.stockType === 'TAGGED' &&
      draftInvoice.items.some((it) => it.stockId === match.id);
    if (alreadyAdded) {
      onNotify?.(`Tag ${match.tagCode} is already on this bill.`, 'info');
      return;
    }
    handlePickReadyStock(match);
  };

  const handleOrderPhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCompressingOrderPhoto(true);
    try {
      const base64 = await compressImageFileToBase64(file, {
        maxWidth: 420,
        quality: 0.62,
        maxBytes: 24000,
      });
      onChangeDraft({ ...draftInvoice, designPhotoBase64: base64 });
      onNotify?.(
        `Attached compressed ornament reference photo (${estimateBase64Kb(base64)} KB).`,
        'success'
      );
    } catch {
      onNotify?.('Could not process the selected design photo.', 'error');
    } finally {
      setCompressingOrderPhoto(false);
      if (orderPhotoInputRef.current) orderPhotoInputRef.current.value = '';
    }
  };

  const gstMissingHuidCount = useMemo(() => {
    if (draftInvoice.billMode !== 'TAX_INVOICE') return 0;
    return draftInvoice.items.filter(requiresBisHuidReminder).length;
  }, [draftInvoice.billMode, draftInvoice.items]);

  const handleUnlinkStockFromRow = (index: number) => {
    const nextItems = draftInvoice.items.map((it, idx) =>
      idx === index
        ? {
            ...it,
            stockId: undefined,
            stockTagCode: undefined,
            stockType: undefined,
            stockPiecesDeducted: undefined,
          }
        : it
    );
    onChangeDraft(recomputeDraft({ items: nextItems }, true));
  };

  const effectiveGold24kRate =
    Number(settings.defaultGold24kRate) > 0
      ? Number(settings.defaultGold24kRate)
      : derive24kFrom22k(
          Number(settings.defaultGold22kRate) || 7250,
          settings.markup22kPct ?? 0
        );

  const handleAddExchangeRow = (metalType: OldExchangeMetalType = 'Old Gold') => {
    const isSilver = metalType === 'Old Silver';
    const nextRow: OldExchangeRow = calculateOldExchangeRow({
      id: `ex-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      metalType,
      grossWeight: 0,
      purityPercent: isSilver ? 80 : 91.6,
      ratePerGm: isSilver ? Number(settings.defaultSilverRate) || 0 : effectiveGold24kRate,
      exchangeValue: 0,
    });
    const nextRows = [...exchangeRows, nextRow];
    onChangeDraft(recomputeDraft({ oldExchangeItems: nextRows }, true));
  };

  const handleUpdateExchangeRow = (
    rowId: string,
    patch: Partial<Pick<OldExchangeRow, 'metalType' | 'grossWeight' | 'purityPercent' | 'ratePerGm'>>
  ) => {
    const nextRows = exchangeRows.map((row) => {
      if (row.id !== rowId) return row;
      const merged: OldExchangeRow = { ...row, ...patch };
      if (patch.metalType && patch.metalType !== row.metalType) {
        if (patch.metalType === 'Old Silver') {
          merged.purityPercent = 80;
          merged.ratePerGm = Number(settings.defaultSilverRate) || 0;
        } else {
          merged.purityPercent = 91.6;
          merged.ratePerGm = effectiveGold24kRate;
        }
      }
      return calculateOldExchangeRow(merged);
    });
    onChangeDraft(recomputeDraft({ oldExchangeItems: nextRows }, true));
  };

  const handleRemoveExchangeRow = (rowId: string) => {
    const nextRows = exchangeRows.filter((row) => row.id !== rowId);
    onChangeDraft(recomputeDraft({ oldExchangeItems: nextRows }, true));
  };

  const rawBillBeforeExchange = round2(
    (Number(draftInvoice.taxableAmount) || 0) + (Number(draftInvoice.totalGst) || 0)
  );
  const excessOldExchangeCredit = round2(
    Math.max(0, (Number(draftInvoice.oldExchange.exchangeValue) || 0) - rawBillBeforeExchange)
  );
  const overpaidAmount = round2(
    Math.max(0, (Number(draftInvoice.amountPaid) || 0) - (Number(draftInvoice.grandTotal) || 0))
  );

  const applyCounterRoundDiscount = (step: 100 | 500) => {
    const preDiscountTotals = calculateInvoiceTotals(
      draftInvoice.items,
      draftInvoice.oldExchange,
      0,
      draftInvoice.billMode,
      0
    );
    const preGrand = preDiscountTotals.grandTotal;
    if (preGrand <= 0) return;

    const targetGrand = Math.floor(preGrand / step) * step;
    if (targetGrand >= preGrand) {
      if ((Number(draftInvoice.discount) || 0) > 0) {
        onChangeDraft(recomputeDraft({ discount: 0 }, true));
      }
      return;
    }

    const delta = preGrand - targetGrand;
    const taxFactor = draftInvoice.billMode === 'TAX_INVOICE' ? 1.03 : 1;
    const baseDisc = round2(delta / taxFactor);
    const candidates = [
      baseDisc,
      round2(Math.max(0, baseDisc - 0.5)),
      round2(baseDisc + 0.5),
      round2(Math.max(0, baseDisc - 1)),
      round2(baseDisc + 1),
    ];

    let bestDisc = baseDisc;
    let bestErr = Number.POSITIVE_INFINITY;
    for (const cand of candidates) {
      const testGrand = calculateInvoiceTotals(
        draftInvoice.items,
        draftInvoice.oldExchange,
        cand,
        draftInvoice.billMode,
        0
      ).grandTotal;
      const err = Math.abs(testGrand - targetGrand);
      if (err < bestErr) {
        bestErr = err;
        bestDisc = cand;
        if (err === 0) break;
      }
    }

    onChangeDraft(recomputeDraft({ discount: bestDisc }, true));
  };

  const handleRequestResetDraft = () => {
    if (hasUnsavedDraft && !confirmResetDraft) {
      setConfirmResetDraft(true);
      return;
    }
    setConfirmResetDraft(false);
    onResetDraft();
  };

  useEffect(() => {
    if (!hasUnsavedDraft && confirmResetDraft) {
      setConfirmResetDraft(false);
    }
  }, [hasUnsavedDraft, confirmResetDraft]);

  const handleSetFullPaid = () => {
    const primaryMode: SinglePaymentMode = quickPayMode || splitRows[0]?.mode || 'Cash';
    const remainingForToday = round2(
      Math.max(0, (Number(draftInvoice.grandTotal) || 0) - carriedForwardAdvance)
    );
    const nextSplits: SplitPaymentRow[] =
      remainingForToday > 0
        ? [
            {
              id: `split-${Date.now()}`,
              mode: primaryMode,
              amount: remainingForToday,
            },
          ]
        : [];
    const updated = recomputeDraft({
      splitPayments: nextSplits,
      rateLockManualOverride: undefined,
    });
    onChangeDraft(updated);
    if (remainingForToday > 0) {
      const msg = isEstimate
        ? `Advance ₹${remainingForToday.toLocaleString('en-IN')} received & added ✓`
        : `Payment ₹${remainingForToday.toLocaleString('en-IN')} received & added ✓`;
      setPaymentAddedNotice(msg);
      onNotify?.(msg, 'success');
      setTimeout(() => setPaymentAddedNotice(null), 3500);
    }
  };

  const handleAddQuickPayment = () => {
    const amt = round2(Math.max(0, Number(quickPayAmount) || 0));
    if (amt <= 0) {
      onNotify?.(
        isEstimate ? 'Enter an advance amount greater than ₹0 first.' : 'Enter a payment amount greater than ₹0 first.',
        'error'
      );
      return;
    }
    const newRow: SplitPaymentRow = {
      id: `split-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      mode: quickPayMode,
      amount: amt,
    };
    const nextSplits: SplitPaymentRow[] = [...splitRows, newRow];
    // When advance is added, clear manual unlock so >= 60% auto-lock kicks in cleanly
    const updated = recomputeDraft({
      splitPayments: nextSplits,
      rateLockManualOverride:
        draftInvoice.rateLockManualOverride === 'LOCKED' ? 'LOCKED' : undefined,
    });
    onChangeDraft(updated);
    setQuickPayAmount(0);

    const msg = isEstimate
      ? `Advance ₹${amt.toLocaleString('en-IN')} received & added ✓`
      : `Payment ₹${amt.toLocaleString('en-IN')} received & added ✓`;
    setPaymentAddedNotice(msg);
    onNotify?.(msg, 'success');
    setTimeout(() => setPaymentAddedNotice(null), 4000);
  };

  const handleRemoveSplitRow = (idx: number) => {
    const nextSplits = splitRows.filter((_, i) => i !== idx);
    onChangeDraft(recomputeDraft({ splitPayments: nextSplits }));
  };

  const handleToggleRateLockCheckbox = (checked: boolean) => {
    onChangeDraft(
      recomputeDraft({
        rateLockManualOverride: checked ? 'LOCKED' : 'UNLOCKED',
        rateLockedBy: checked ? currentUserName : undefined,
      })
    );
  };

  const validateBeforeAction = (): boolean => {
    if (!draftInvoice.invoiceNumber.trim()) {
      setValidationError('Please enter an Invoice Number.');
      return false;
    }
    const hasValidItem = draftInvoice.items.some(
      (i) => i.itemName.trim() !== '' || i.rowTotal > 0 || i.grossWeight > 0
    );
    if (!hasValidItem) {
      setValidationError('Please add at least one jewellery item with name or weight.');
      return false;
    }
    setValidationError(null);
    return true;
  };

  const handleSave = async () => {
    if (saving) return;
    if (!validateBeforeAction()) return;
    const finalized = recomputeDraft({
      invoiceNumber: isCurrentBillSaved && editingOriginalInvoiceNo
        ? editingOriginalInvoiceNo
        : draftInvoice.invoiceNumber,
    });
    onChangeDraft(finalized);
    await onSaveBill(finalized);
  };

  const handleSaveAndPrint = async () => {
    if (saving) return;
    if (!validateBeforeAction()) return;
    const finalized = recomputeDraft({
      invoiceNumber: isCurrentBillSaved && editingOriginalInvoiceNo
        ? editingOriginalInvoiceNo
        : draftInvoice.invoiceNumber,
    });

    // If this bill is already saved with no unsaved edits, print directly without saving a duplicate row
    if (isCurrentBillSaved && !hasUnsavedDraft) {
      onOpenPrintPreview(finalized, settings.defaultPrintSize);
      return;
    }

    onChangeDraft(finalized);
    const savedInvoice = await onSaveBill(finalized);
    onOpenPrintPreview(savedInvoice || finalized, settings.defaultPrintSize);
  };

  const handleOpenModalPreview = (size: PrintSize) => {
    if (!validateBeforeAction()) return;
    const finalized = recomputeDraft({});
    onChangeDraft(finalized);
    onOpenPrintPreview(finalized, size);
  };

  const handleSharePdfOnWhatsApp = async () => {
    if (!validateBeforeAction()) return;
    const finalized = recomputeDraft({});
    onChangeDraft(finalized);

    setSharingPdf(true);
    try {
      await shareInvoicePdfOnWhatsApp({
        invoice: finalized,
        settings,
        size: settings.defaultPrintSize,
        onNotify,
      });
    } catch (err) {
      onNotify?.(
        err instanceof Error ? err.message : 'Failed to prepare WhatsApp summary.',
        'error'
      );
    } finally {
      setSharingPdf(false);
    }
  };

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Compact Counter Invoice No & Utility Strip (Mode & title live in ModulePageBanner above) */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`hidden sm:inline-flex items-center rounded-lg px-2.5 py-1 text-[11px] font-extrabold tracking-wider uppercase ${
              draftInvoice.billMode === 'TAX_INVOICE'
                ? 'bg-[#0B132B] text-[#D4AF37] border border-[#D4AF37]/60'
                : isEstimate
                  ? 'bg-[#FEF9EC] text-[#785106] border border-[#D4AF37]'
                  : 'bg-[#0B132B] text-[#F5E6C4]'
            }`}
          >
            {draftInvoice.billMode === 'TAX_INVOICE'
              ? 'TAX INVOICE · GST 3%'
              : isEstimate
                ? 'ADVANCE ORDER'
                : 'CASH MEMO · NON-GST'}
          </span>
          <h2 className="font-display text-lg font-bold tracking-tight text-[#0B132B] sm:text-xl">
            {draftInvoice.invoiceNumber}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canLogCashOutflow && onOpenCashOutflow && (
            <button
              type="button"
              onClick={onOpenCashOutflow}
              className="btn-secondary inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap px-3 py-1.5 text-xs font-bold text-[#785106] sm:min-h-[40px] sm:px-3.5"
            >
              <Wallet className="h-3.5 w-3.5 text-[#B8860B]" />
              + Cash Outflow
            </button>
          )}

          <button
            type="button"
            onClick={() => handleOpenSizeChartForRow(0)}
            className="btn-secondary inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap px-3 py-1.5 text-xs font-bold sm:min-h-[40px] sm:px-3.5"
          >
            <Ruler className="h-3.5 w-3.5 text-[#B8860B]" />
            Size Chart
          </button>

          {hasUnsavedDraft && !isEditing && (
            confirmResetDraft ? (
              <div className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50 px-2.5 py-1 text-xs">
                <span className="font-bold text-rose-800">Clear saved draft?</span>
                <button
                  type="button"
                  onClick={handleRequestResetDraft}
                  className="rounded-lg bg-rose-700 px-2.5 py-1 font-bold text-white hover:bg-rose-800"
                >
                  Yes, Clear Draft
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmResetDraft(false)}
                  className="rounded-lg border border-rose-200 bg-white px-2 py-1 font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Keep
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={handleRequestResetDraft}
                className="btn-danger-soft inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap px-3 py-1.5 text-xs font-bold sm:min-h-[40px] sm:px-3.5"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Clear Draft
              </button>
            )
          )}

          {(!hasUnsavedDraft || isEditing) && (
            <button
              type="button"
              onClick={handleRequestResetDraft}
              className="btn-secondary inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap px-3.5 py-1.5 text-xs font-bold sm:min-h-[40px] sm:px-4"
            >
              + Create New Blank Bill
            </button>
          )}
        </div>
      </div>

      {/* Cancelled Invoice Audit Banner */}
      {draftInvoice.status === 'CANCELLED' && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border-2 border-red-400 bg-red-50 px-4 py-3 text-sm text-red-900">
          <div className="flex items-center gap-2 font-semibold">
            <AlertTriangle className="h-4 w-4 text-red-600" />
            <span>
              <strong>CANCELLED INVOICE</strong>
              {draftInvoice.cancelReason ? ` · Reason: ${draftInvoice.cancelReason}` : ''}
              {draftInvoice.cancelledBy ? ` · By ${draftInvoice.cancelledBy}` : ''}
            </span>
          </div>
          <button
            type="button"
            onClick={onResetDraft}
            className="whitespace-nowrap rounded-lg border border-red-300 bg-white px-3 py-1.5 text-xs font-bold text-red-800 hover:bg-red-100"
          >
            + Create New Blank Bill
          </button>
        </div>
      )}

      {/* Edit Mode Banner */}
      {isEditing && draftInvoice.status !== 'CANCELLED' && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#D4AF37]/60 bg-[#FEF9EC] px-4 py-3 text-sm text-[#785106]">
          <div className="font-medium">
            Active Invoice{' '}
            <span className="font-mono font-bold text-[#0B132B]">{editingOriginalInvoiceNo}</span> — any changes
            and <strong>Update Invoice</strong> will update this bill without creating a duplicate.
          </div>
          <button
            type="button"
            onClick={onCancelEdit}
            className="whitespace-nowrap rounded-lg border border-[#B8860B]/50 bg-white px-3 py-1.5 text-xs font-semibold text-[#0B132B] transition-colors hover:bg-[#FAF7F2]"
          >
            Start Fresh Bill
          </button>
        </div>
      )}

      {/* Converted Order to Final Bill Banner */}
      {draftInvoice.convertedFromOrderNo && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border-2 border-[#D4AF37] bg-[#FEF9EC] px-4 py-3 text-xs sm:text-sm text-[#785106]">
          <div className="space-y-0.5">
            <div className="font-bold text-[#0B132B]">
              Converting Advance Order{' '}
              <span className="font-mono text-[#B8860B]">{draftInvoice.convertedFromOrderNo}</span>{' '}
              to Final Delivery Bill
            </div>
            <div className="text-xs text-[#5C5346]">
              Original <strong>Locked Gold Rate</strong> is preserved &amp;{' '}
              <strong className="font-mono text-[#0B132B]">
                {formatINR(carriedForwardAdvance)}
              </strong>{' '}
              booking advance is carried forward in Payment History. Update actual final weight from
              the Karigor below!
            </div>
          </div>
          <button
            type="button"
            onClick={onCancelEdit}
            className="whitespace-nowrap rounded-lg border border-[#B8860B]/50 bg-white px-3 py-1.5 text-xs font-semibold text-[#0B132B] hover:bg-[#FAF7F2]"
          >
            Discard Conversion
          </button>
        </div>
      )}

      {/* Main 2-Column Desktop Workspace: Left Form (8 cols) + Sticky Right Totals & Action Rail (4 cols) */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12 xl:items-start">
        <div className="min-w-0 space-y-6 xl:col-span-8">
      {/* Top Quick Bar (Clean Document Details + Rates — No Mode Switch Box) */}
      <section className="luxury-card rounded-2xl p-5 sm:p-6">
        <div className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
          {/* Invoice/Order No, Date & Expected Delivery */}
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <label className="block text-xs font-semibold text-slate-600">
                  {isEstimate ? 'Order Number' : 'Invoice Number'}
                </label>
                {isCurrentBillSaved && (
                  <span className="text-[10px] font-bold text-emerald-700">Saved · Locked</span>
                )}
              </div>
              <input
                type="text"
                readOnly={isCurrentBillSaved}
                value={draftInvoice.invoiceNumber}
                onChange={(e) => {
                  if (isCurrentBillSaved) return;
                  onChangeDraft({ ...draftInvoice, invoiceNumber: e.target.value });
                }}
                title={
                  isCurrentBillSaved
                    ? 'Invoice number is locked once saved to prevent duplicate rows'
                    : undefined
                }
                className={`h-11 w-44 rounded-lg border px-3 font-mono text-sm font-bold text-[#0B132B] focus:outline-none ${
                  isCurrentBillSaved
                    ? 'cursor-not-allowed border-emerald-300 bg-emerald-50/50'
                    : 'border-[#E8DFD1] bg-white focus:border-[#D4AF37] focus:ring-2 focus:ring-[#D4AF37]/20'
                }`}
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                {isEstimate ? 'Booking Date' : 'Bill Date'}
              </label>
              <input
                type="date"
                value={draftInvoice.date}
                onChange={(e) => onChangeDraft({ ...draftInvoice, date: e.target.value })}
                className="h-11 rounded-lg border border-[#E8DFD1] bg-white px-3 font-mono text-sm font-medium text-[#0B132B] focus:border-[#D4AF37] focus:ring-2 focus:ring-[#D4AF37]/20 focus:outline-none"
              />
            </div>

            {isEstimate && (
              <div>
                <label className="mb-1 block text-xs font-bold text-[#B8860B]">
                  Expected Delivery Date
                </label>
                <input
                  type="date"
                  value={draftInvoice.expectedDeliveryDate || ''}
                  onChange={(e) =>
                    onChangeDraft({ ...draftInvoice, expectedDeliveryDate: e.target.value })
                  }
                  className="h-11 rounded-lg border-2 border-[#D4AF37] bg-[#FEF9EC] px-3 font-mono text-sm font-bold text-[#0B132B] focus:border-[#B8860B] focus:ring-2 focus:ring-[#D4AF37]/20 focus:outline-none"
                />
              </div>
            )}

            {/* Quick Bhori / Ana / Rotti to Gram Converter Toggle */}
            <button
              type="button"
              onClick={() => setBhoriOpen((prev) => !prev)}
              className={`inline-flex h-11 items-center gap-1.5 whitespace-nowrap rounded-lg border px-3 text-xs font-bold transition-colors ${
                bhoriOpen
                  ? 'border-[#B8860B] bg-[#0B132B] text-[#F5E6C4]'
                  : 'border-[#D4AF37]/70 bg-[#FEF9EC] text-[#785106] hover:bg-[#F5E6C4]/70'
              }`}
            >
              <Ruler className="h-3.5 w-3.5 text-[#D4AF37]" />
              Bhori / Ana / Rotti → gm
              {bhoriOpen ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </button>
          </div>

          {/* Today's Saved Rates Display (All 6 Metals) */}
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-[#E8DFD1] bg-[#FAF7F2] px-3.5 py-2">
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">22K</div>
              <div className="font-mono text-xs font-bold text-[#B8860B] tabular-nums">
                ₹{settings.defaultGold22kRate.toLocaleString('en-IN')}
              </div>
            </div>
            <div className="h-5 w-px bg-[#E8DFD1]" />
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">18K</div>
              <div className="font-mono text-xs font-bold text-[#B8860B] tabular-nums">
                ₹{settings.defaultGold18kRate.toLocaleString('en-IN')}
              </div>
            </div>
            <div className="h-5 w-px bg-[#E8DFD1]" />
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">14K</div>
              <div className="font-mono text-xs font-bold text-[#B8860B] tabular-nums">
                ₹{(settings.defaultGold14kRate || 0).toLocaleString('en-IN')}
              </div>
            </div>
            <div className="h-5 w-px bg-[#E8DFD1]" />
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">9K</div>
              <div className="font-mono text-xs font-bold text-[#B8860B] tabular-nums">
                ₹{(settings.defaultGold9kRate || 0).toLocaleString('en-IN')}
              </div>
            </div>
            <div className="h-5 w-px bg-[#E8DFD1]" />
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Silver</div>
              <div className="font-mono text-xs font-bold text-[#0B132B] tabular-nums">
                ₹{settings.defaultSilverRate.toLocaleString('en-IN')}
              </div>
            </div>
            <div className="h-5 w-px bg-[#E8DFD1]" />
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">925 Sil</div>
              <div className="font-mono text-xs font-bold text-[#0B132B] tabular-nums">
                ₹{(settings.defaultSilver925Rate || 0).toLocaleString('en-IN')}
              </div>
            </div>
          </div>
        </div>

        {/* Collapsible Bhori / Ana / Rotti to Gram Converter */}
        {bhoriOpen && (
          <div className="mt-4 rounded-xl border border-[#D4AF37]/60 bg-[#FAF7F2] p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-bold text-[#0B132B]">
                  Quick Bhori / Ana / Rotti → Gram Converter
                </div>
                <div className="text-[11px] text-[#6E6354]">
                  1 Bhori = 11.664g · 1 Ana = 0.729g · 1 Rotti = 0.1215g
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setBhoriInput('');
                  setAnaInput('');
                  setRottiInput('');
                }}
                className="text-xs font-semibold text-[#785106] hover:underline"
              >
                Clear
              </button>
            </div>
            <div className="flex flex-wrap items-end gap-3">
              <div className="w-24">
                <label className="mb-1 block text-[11px] font-semibold text-[#5C5346]">
                  Bhori (ভরি)
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  placeholder="0"
                  value={bhoriInput}
                  onChange={(e) => setBhoriInput(e.target.value)}
                  className="h-10 w-full rounded-lg border border-[#D6C7B2] bg-white px-2.5 text-right font-mono text-sm font-bold text-[#0B132B] tabular-nums focus:border-[#B8860B] focus:outline-none"
                />
              </div>
              <div className="w-24">
                <label className="mb-1 block text-[11px] font-semibold text-[#5C5346]">
                  Ana (আনা)
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  placeholder="0"
                  value={anaInput}
                  onChange={(e) => setAnaInput(e.target.value)}
                  className="h-10 w-full rounded-lg border border-[#D6C7B2] bg-white px-2.5 text-right font-mono text-sm font-bold text-[#0B132B] tabular-nums focus:border-[#B8860B] focus:outline-none"
                />
              </div>
              <div className="w-24">
                <label className="mb-1 block text-[11px] font-semibold text-[#5C5346]">
                  Rotti (রতি)
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  placeholder="0"
                  value={rottiInput}
                  onChange={(e) => setRottiInput(e.target.value)}
                  className="h-10 w-full rounded-lg border border-[#D6C7B2] bg-white px-2.5 text-right font-mono text-sm font-bold text-[#0B132B] tabular-nums focus:border-[#B8860B] focus:outline-none"
                />
              </div>

              <div className="flex h-10 items-center gap-2 rounded-lg border border-[#D4AF37] bg-white px-3.5">
                <span className="text-xs font-semibold text-[#6E6354]">Exact Weight:</span>
                <span className="font-mono text-base font-extrabold text-[#B8860B] tabular-nums">
                  {convertedBhoriGrams.toFixed(3)} g
                </span>
              </div>

              {convertedBhoriGrams > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    const targetIdx = Math.max(0, draftInvoice.items.length - 1);
                    handleItemChange(targetIdx, 'grossWeight', convertedBhoriGrams);
                    onNotify?.(
                      `Applied ${convertedBhoriGrams.toFixed(3)}g to Item #${targetIdx + 1} Gross Weight.`,
                      'success'
                    );
                  }}
                  className="btn-gold inline-flex h-10 items-center gap-1.5 whitespace-nowrap px-3.5 text-xs font-bold"
                >
                  Apply to Item #{draftInvoice.items.length}
                </button>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Customer Details */}
      <section className="luxury-card rounded-2xl p-5 sm:p-6">
        <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="font-display text-lg font-bold text-[#0B132B]">Customer Details</h2>
            {draftInvoice.customerId && (
              <span className="font-mono text-xs font-bold text-[#B8860B]">
                ID: {draftInvoice.customerId}
              </span>
            )}
            {matchedCustomer && matchedCustomer.totalDue > 0 && (
              <span className="text-xs font-bold text-red-700 tabular-nums">
                · Pending Prev. Due: {formatINR(matchedCustomer.totalDue)}
              </span>
            )}
          </div>
          {autoFilledNotice && (
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
              <UserCheck className="h-3.5 w-3.5" />
              {autoFilledNotice}
            </span>
          )}
        </div>

        {/* Income Tax Rule 114B: Customer PAN Mandatory Compliance Alert for Bills >= Rs. 2,00,000 */}
        {requiresPanCompliance && (
          <div
            role="alert"
            className={`mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border-2 px-4 py-2.5 text-xs font-bold ${
              isPanMissing
                ? 'border-red-500 bg-red-50 text-red-900 shadow-xs'
                : 'border-emerald-400 bg-emerald-50/70 text-emerald-900'
            }`}
          >
            <div className="flex items-center gap-2">
              <ShieldAlert
                className={`h-4 w-4 shrink-0 ${isPanMissing ? 'text-red-600' : 'text-emerald-700'}`}
              />
              <span>
                Income Tax Rule 114B: Customer PAN Card is MANDATORY for jewellery bills of ₹2,00,000 or more
              </span>
            </div>
            <span
              className={`rounded-md px-2.5 py-0.5 text-[11px] font-extrabold ${
                isPanMissing
                  ? 'bg-red-600 text-white'
                  : 'bg-emerald-700 text-white'
              }`}
            >
              {isPanMissing
                ? panTrimmed.length > 0
                  ? 'Incomplete PAN (10 chars needed)'
                  : 'PAN Mandatory — Enter Below'
                : `PAN Verified: ${panTrimmed}`}
            </span>
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
          <div className="relative md:col-span-3">
            <label className="mb-1 block text-xs font-semibold text-slate-600">
              Mobile Number (Auto-fills saved)
            </label>
            <input
              type="tel"
              placeholder="10-digit mobile"
              value={draftInvoice.customerMobile}
              onChange={(e) => handleMobileChange(e.target.value)}
              onFocus={() => {
                if (draftInvoice.customerMobile.trim().length >= 2) setShowSuggestions(true);
              }}
              onBlur={() => setTimeout(() => setShowSuggestions(false), 180)}
              className="h-11 w-full rounded-lg border border-[#E8DFD1] bg-white px-3 font-mono text-sm font-semibold text-[#0B132B] placeholder:font-sans placeholder:font-normal placeholder:text-slate-400 focus:border-[#D4AF37] focus:ring-2 focus:ring-[#D4AF37]/20 focus:outline-none"
            />
            {showSuggestions && matchingCustomers.length > 0 && (
              <div className="absolute left-0 right-0 top-full z-20 mt-1 overflow-hidden rounded-lg border border-slate-200 bg-white shadow-lg">
                {matchingCustomers.map((c) => (
                  <button
                    key={c.customerId}
                    type="button"
                    onMouseDown={() => handleSelectCustomer(c)}
                    className="flex w-full items-center justify-between border-b border-slate-100 px-3 py-2 text-left text-xs hover:bg-amber-50 last:border-b-0"
                  >
                    <div>
                      <div className="font-semibold text-slate-900">
                        {c.name}{' '}
                        <span className="font-mono text-[11px] font-bold text-amber-800">
                          ({c.customerId})
                        </span>
                      </div>
                      <div className="text-slate-500">{c.address || 'No address'}</div>
                    </div>
                    <div className="text-right">
                      <div className="font-mono font-semibold text-slate-800">{c.mobile}</div>
                      {c.totalDue > 0 && (
                        <div className="font-mono text-[11px] font-bold text-red-600">
                          Due: {formatINR(c.totalDue, false)}
                        </div>
                      )}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="md:col-span-4">
            <label className="mb-1 block text-xs font-semibold text-slate-600">
              Customer Name
            </label>
            <input
              type="text"
              placeholder="Enter customer full name"
              value={draftInvoice.customerName}
              onChange={(e) =>
                onChangeDraft({ ...draftInvoice, customerName: e.target.value })
              }
              className="h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:border-amber-600 focus:ring-2 focus:ring-amber-600/20 focus:outline-none"
            />
          </div>

          <div className="md:col-span-5">
            <label className="mb-1 block text-xs font-semibold text-slate-600">Address</label>
            <input
              type="text"
              placeholder="Street, locality, city"
              value={draftInvoice.customerAddress}
              onChange={(e) =>
                onChangeDraft({ ...draftInvoice, customerAddress: e.target.value })
              }
              className="h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-amber-600 focus:ring-2 focus:ring-amber-600/20 focus:outline-none"
            />
          </div>
        </div>

        {/* Expandable Optional KYC & Special Dates */}
        <div className="mt-3 border-t border-slate-100 pt-3">
          <button
            type="button"
            onClick={() => setShowKycFields((prev) => !prev)}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-800 hover:text-amber-950"
          >
            {showKycFields ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
            + Optional Customer KYC &amp; Special Dates (PAN, Aadhaar, DOB, Anniversary)
          </button>

          {showKycFields && (
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label
                  className={`mb-1 block text-xs font-semibold ${
                    isPanMissing ? 'font-bold text-red-700' : 'text-slate-600'
                  }`}
                >
                  Customer PAN Number{' '}
                  {requiresPanCompliance && (
                    <span className="font-extrabold text-red-600">* (Rule 114B Mandatory)</span>
                  )}
                </label>
                <input
                  type="text"
                  maxLength={10}
                  placeholder="ABCDE1234F"
                  value={draftInvoice.customerPan || ''}
                  onChange={(e) =>
                    onChangeDraft({
                      ...draftInvoice,
                      customerPan: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''),
                    })
                  }
                  className={`h-10 w-full rounded-lg px-3 font-mono text-xs font-bold uppercase focus:outline-none ${
                    isPanMissing
                      ? 'border-2 border-red-500 bg-red-50/50 text-red-950 ring-2 ring-red-500/20 placeholder:text-red-400 focus:border-red-600'
                      : 'border border-slate-300 bg-white text-slate-900 focus:border-amber-600'
                  }`}
                />
                {isPanMissing && (
                  <p className="mt-1 text-[10px] font-bold text-red-600">
                    Required under Income Tax Rule 114B for bills ≥ ₹2,00,000
                  </p>
                )}
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Aadhaar Number
                </label>
                <input
                  type="text"
                  maxLength={14}
                  placeholder="XXXX-XXXX-1234 (auto-masked)"
                  value={draftInvoice.customerAadhaar || ''}
                  onChange={(e) => {
                    const raw = e.target.value;
                    const digits = raw.replace(/\D/g, '');
                    onChangeDraft({
                      ...draftInvoice,
                      customerAadhaar: digits.length >= 12 ? maskAadhaar(raw) : raw,
                    });
                  }}
                  onBlur={(e) => {
                    const masked = maskAadhaar(e.target.value);
                    if (masked !== (draftInvoice.customerAadhaar || '')) {
                      onChangeDraft({ ...draftInvoice, customerAadhaar: masked });
                    }
                  }}
                  className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-xs text-slate-900 focus:border-amber-600 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Date of Birth (DOB)
                </label>
                <input
                  type="date"
                  value={draftInvoice.customerDob || ''}
                  onChange={(e) =>
                    onChangeDraft({ ...draftInvoice, customerDob: e.target.value })
                  }
                  className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-xs text-slate-900 focus:border-amber-600 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Anniversary Date
                </label>
                <input
                  type="date"
                  value={draftInvoice.customerAnniversary || ''}
                  onChange={(e) =>
                    onChangeDraft({ ...draftInvoice, customerAnniversary: e.target.value })
                  }
                  className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-xs text-slate-900 focus:border-amber-600 focus:outline-none"
                />
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Multi-Item Jewellery Table */}
      <section className="luxury-card overflow-hidden rounded-2xl">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E8DFD1] px-5 py-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-lg font-bold text-[#0B132B]">
                Jewellery Items ({draftInvoice.items.length})
              </h2>
              {draftInvoice.billMode === 'TAX_INVOICE' && (
                <span className="inline-flex items-center rounded-md border border-[#D4AF37]/60 bg-[#FEF9EC] px-2 py-0.5 font-mono text-[10px] font-extrabold text-[#785106]">
                  Auto HSN: 7113 Gold · 7114 Silver
                </span>
              )}
              {draftInvoice.billMode === 'TAX_INVOICE' && gstMissingHuidCount > 0 && (
                <span
                  title="Non-blocking BIS Hallmark reminder for 22K / 18K / 14K Gold items on GST Tax Invoices"
                  className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-800"
                >
                  <AlertTriangle className="h-3 w-3 shrink-0" />
                  {gstMissingHuidCount} gold item{gstMissingHuidCount === 1 ? '' : 's'} missing 6-char BIS HUID
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500">
              100 cent = 0.200 gm · 1 carat = 0.200 gm · Net Wt = Gross Wt − Stone Wt
            </p>
          </div>
          <button
            type="button"
            onClick={handleAddItem}
            className="btn-gold inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap px-4 py-2 text-xs font-bold sm:text-sm"
          >
            <Plus className="h-4 w-4" />
            + Add Item
          </button>
        </div>

        {/* Smart "Search by Tag or Scale Weight" Ready Stock Picker + Camera QR Scanner */}
        <div className="border-b border-[#E8DFD1] bg-[#FAF7F2]/80 px-5 py-3.5">
          <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-center gap-2">
              <Tag className="h-4 w-4 shrink-0 text-[#B8860B]" />
              <span className="text-xs font-bold text-[#0B132B]">
                Pick from Ready Stock (Scan QR Tag, Design, or Exact Scale Weight)
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setQrScannerOpen(true)}
                className="btn-navy inline-flex h-9 items-center gap-1.5 whitespace-nowrap px-3 text-xs font-bold"
              >
                <QrCode className="h-3.5 w-3.5 text-[#D4AF37]" />
                Scan Tag (Camera)
              </button>

              <div className="flex flex-wrap items-center gap-1 rounded-lg border border-[#E8DEC8] bg-white p-1">
                {(
                  [
                    { id: 'ALL', label: 'All Stock' },
                    { id: 'TAGGED', label: 'Tagged' },
                    { id: 'BULK', label: 'Bulk Trays' },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setStockFilterType(f.id)}
                    className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-bold transition-colors ${
                      stockFilterType === f.id
                        ? 'bg-[#0B132B] text-[#F5E6C4]'
                        : 'text-[#5C5346] hover:text-[#0B132B]'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="relative mt-2.5">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9B8E7E]" />
            <input
              type="text"
              value={stockSearch}
              onFocus={() => setStockDropdownOpen(true)}
              onBlur={() => setTimeout(() => setStockDropdownOpen(false), 200)}
              onChange={(e) => {
                setStockSearch(e.target.value);
                setStockDropdownOpen(true);
              }}
              placeholder="Type Tag (LR-02), Design (Peacock), HUID, or Scale Weight (3.85)..."
              className="h-10 w-full rounded-lg border border-[#D4AF37]/60 bg-white pl-9 pr-9 text-sm font-medium text-[#0B132B] placeholder:text-[#9B8E7E] focus:border-[#B8860B] focus:ring-2 focus:ring-[#D4AF37]/25 focus:outline-none"
            />
            {stockSearch && (
              <button
                type="button"
                onClick={() => setStockSearch('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-[#0B132B]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}

            {stockDropdownOpen && (
              <div className="absolute left-0 right-0 top-full z-40 mt-1.5 max-h-80 overflow-y-auto rounded-xl border border-[#D4AF37]/70 bg-white shadow-2xl">
                {matchedStockResults.length === 0 ? (
                  <div className="px-4 py-4 text-center text-xs text-[#6E6354]">
                    No matching AVAILABLE items in Ready Stock for &quot;{stockSearch}&quot;.
                  </div>
                ) : (
                  matchedStockResults.map((stock) => (
                    <button
                      key={stock.id}
                      type="button"
                      onMouseDown={() => handlePickReadyStock(stock)}
                      className="flex w-full items-center justify-between gap-3 border-b border-[#F3EFE6] px-4 py-2.5 text-left transition-colors hover:bg-[#FEF9EC] last:border-b-0"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        {stock.photoBase64 ? (
                          <img
                            src={stock.photoBase64}
                            alt={stock.itemName}
                            referrerPolicy="no-referrer"
                            className="h-10 w-10 shrink-0 rounded-lg border border-[#D4AF37]/50 object-cover"
                          />
                        ) : (
                          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#E8DFD1] bg-[#FAF7F2] text-[#B8860B]">
                            {stock.stockType === 'TAGGED' ? (
                              <Tag className="h-4 w-4" />
                            ) : (
                              <Layers className="h-4 w-4 text-[#0B132B]" />
                            )}
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-extrabold text-[#0B132B]">
                              {stock.tagCode}
                            </span>
                            <span className="text-xs font-bold text-[#785106]">
                              {stock.itemName}
                            </span>
                            <span className="text-[11px] font-semibold text-slate-500">
                              · {getMetalDisplayLabel(stock.metalCategory, stock.customMetalName)}
                            </span>
                          </div>
                          <div className="truncate text-[11px] text-[#5C5346]">
                            {stock.designNote ? (
                              <span className="italic">{stock.designNote}</span>
                            ) : (
                              <span>No design note</span>
                            )}
                            {stock.huidCode ? ` · HUID: ${stock.huidCode}` : ''}
                          </div>
                        </div>
                      </div>

                      <div className="shrink-0 text-right">
                        {stock.stockType === 'TAGGED' ? (
                          <>
                            <div className="font-mono text-sm font-extrabold text-[#785106] tabular-nums">
                              {round3(stock.netWeight).toFixed(3)}g Net
                            </div>
                            <div className="font-mono text-[10px] text-slate-500 tabular-nums">
                              Gr: {round3(stock.grossWeight).toFixed(3)}g · Tagged
                            </div>
                          </>
                        ) : (
                          <>
                            <div className="font-mono text-xs font-extrabold text-[#0B132B] tabular-nums">
                              Tray: {stock.pieceCount} pcs · {round3(stock.netWeight).toFixed(3)}g
                            </div>
                            <div className="text-[10px] font-semibold text-emerald-700">
                              Bulk Pool · Enter scale wt
                            </div>
                          </>
                        )}
                      </div>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>
        </div>

        {/* Desktop Multi-Column Billing Table */}
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full min-w-[1210px] border-collapse text-left">
            <thead>
              <tr className="border-b border-[#D4AF37]/40 bg-[#0B132B] text-[11px] font-bold text-[#F5E6C4]">
                <th className="py-3 pl-4 pr-2 w-8">#</th>
                <th className="px-2 py-3 min-w-[235px]">Item Name &amp; Size / Design Note</th>
                <th className="px-2 py-3 w-[132px]">Metal Category</th>
                <th className="px-2 py-3 w-[88px]">HUID</th>
                <th className="px-2 py-3 w-[96px] text-right">Gross (gm)</th>
                <th className="px-2 py-3 w-[144px]">Stone Wt &amp; Unit</th>
                <th className="px-2 py-3 w-[104px] text-right">Net Wt (gm)</th>
                <th className="px-2 py-3 w-[96px] text-right">Rate (₹/gm)</th>
                <th className="px-2 py-3 w-[142px]">Making Charge</th>
                <th className="px-2 py-3 w-[96px] text-right">Stone Val (₹)</th>
                <th className="px-2 py-3 w-[84px] text-right">HUID Chg</th>
                <th className="px-2 py-3 w-[120px] text-right">Row Total (₹)</th>
                <th className="py-3 pl-1 pr-3 w-10 text-center"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E8DFD1] text-sm">
              {draftInvoice.items.map((item, idx) => (
                <tr key={item.id} className="hover:bg-slate-50/70">
                  <td className="py-2.5 pl-4 pr-2 align-top font-mono text-xs font-semibold text-slate-400">
                    {idx + 1}
                  </td>

                  <td className="px-2 py-2.5 align-top">
                    <div className="space-y-1.5">
                      <ItemCombobox
                        value={item.itemName}
                        metalCategory={item.metalCategory}
                        onChange={(nextName) => handleItemChange(idx, 'itemName', nextName)}
                      />
                      <div className="flex items-center gap-1">
                        <input
                          type="text"
                          placeholder="Size / Design Note (e.g. Size 2.4)"
                          value={item.sizeNote || ''}
                          onChange={(e) => handleItemChange(idx, 'sizeNote', e.target.value)}
                          className="h-7 w-full rounded border border-[#E8DFD1] bg-[#FAF7F2]/70 px-2 text-xs text-[#0B132B] placeholder:text-[11px] placeholder:text-slate-400 focus:border-[#D4AF37] focus:bg-white focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => handleOpenSizeChartForRow(idx)}
                          title="Open Ring & Bangle Size Chart to insert size"
                          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded border border-[#E8DFD1] bg-[#FEF9EC] text-[#B8860B] transition-colors hover:border-[#D4AF37] hover:bg-[#FAF0D1]"
                        >
                          <Ruler className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      {item.stockId && (
                        <div className="flex flex-wrap items-center justify-between gap-1.5 rounded border border-[#D4AF37]/50 bg-[#FEF9EC] px-2 py-1 text-[11px]">
                          <span className="font-mono font-bold text-[#785106]">
                            {item.stockType === 'TAGGED' ? 'Tag' : 'Tray'}: {item.stockTagCode}
                          </span>
                          <div className="flex items-center gap-1.5">
                            {item.stockType === 'BULK' && (
                              <label className="inline-flex items-center gap-1 font-semibold text-[#0B132B]">
                                <span>Pcs:</span>
                                <input
                                  type="number"
                                  min="1"
                                  step="1"
                                  value={item.stockPiecesDeducted || 1}
                                  onChange={(e) =>
                                    handleItemChange(
                                      idx,
                                      'stockPiecesDeducted',
                                      Math.max(1, Math.round(Number(e.target.value) || 1))
                                    )
                                  }
                                  className="h-5 w-11 rounded border border-[#D4AF37] bg-white px-1 text-center font-mono text-[11px] font-bold text-[#0B132B]"
                                />
                              </label>
                            )}
                            <button
                              type="button"
                              onClick={() => handleUnlinkStockFromRow(idx)}
                              title="Unlink from Ready Stock"
                              className="rounded p-0.5 text-slate-500 hover:bg-white hover:text-red-600"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </td>

                  <td className="px-2 py-2.5 align-top">
                    <div className="space-y-1">
                      <select
                        value={item.metalCategory}
                        disabled={Boolean(item.stockId)}
                        title={
                          item.stockId
                            ? `Purity locked to stock item ${item.stockTagCode}. Unlink stock to change.`
                            : 'Select metal purity'
                        }
                        onChange={(e) =>
                          handleItemChange(idx, 'metalCategory', e.target.value as MetalCategory)
                        }
                        className={`h-9 w-full rounded-md border px-2 text-xs font-semibold focus:outline-none ${
                          item.stockId
                            ? 'cursor-not-allowed border-[#D4AF37]/60 bg-[#FEF9EC] text-[#785106]'
                            : 'border-slate-300 bg-white text-slate-900 focus:border-amber-600'
                        }`}
                      >
                        {ALL_METAL_CATEGORIES.map((cat) => (
                          <option key={cat} value={cat}>
                            {cat}
                          </option>
                        ))}
                      </select>
                      {item.stockId && (
                        <div className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#8C6209]">
                          <Lock className="h-2.5 w-2.5" />
                          <span>Locked to stock</span>
                        </div>
                      )}
                      {item.metalCategory === 'Custom Metal' && (
                        <input
                          type="text"
                          disabled={Boolean(item.stockId)}
                          placeholder="e.g. Platinum 950 / Rose Gold"
                          value={item.customMetalName || ''}
                          onChange={(e) =>
                            handleItemChange(idx, 'customMetalName', e.target.value)
                          }
                          className="h-7 w-full rounded border border-[#D4AF37]/60 bg-white px-2 text-[11px] font-medium text-[#0B132B] placeholder:text-slate-400 focus:border-[#B8860B] focus:outline-none disabled:bg-[#FAF7F2]"
                        />
                      )}
                      {draftInvoice.billMode === 'TAX_INVOICE' && (
                        <div className="flex items-center gap-1 text-[10px] font-mono text-[#6E6354]">
                          <span className="font-bold">HSN:</span>
                          <input
                            type="text"
                            maxLength={8}
                            value={item.hsnCode || getDefaultHsnForMetal(item.metalCategory)}
                            onChange={(e) =>
                              handleItemChange(
                                idx,
                                'hsnCode',
                                e.target.value.replace(/[^0-9]/g, '').slice(0, 8)
                              )
                            }
                            className="h-5 w-14 rounded border border-[#E8DFD1] bg-[#FAF7F2] px-1 font-mono text-[10px] font-bold text-[#0B132B] focus:border-[#D4AF37] focus:bg-white focus:outline-none"
                          />
                        </div>
                      )}
                    </div>
                  </td>

                  <td className="px-2 py-2.5">
                    {(() => {
                      const huidLen = (item.huidCode || '').length;
                      const isValidHuid = /^[A-Z0-9]{6}$/.test(item.huidCode || '');
                      const isPartialHuid = huidLen > 0 && huidLen < 6;
                      const showGstHuidReminder =
                        draftInvoice.billMode === 'TAX_INVOICE' && requiresBisHuidReminder(item);
                      return (
                        <div className="relative">
                          <input
                            type="text"
                            maxLength={6}
                            placeholder="6-char"
                            title={
                              isValidHuid
                                ? 'Valid 6-char BIS HUID'
                                : isPartialHuid
                                  ? `BIS HUID must be 6 alphanumeric chars (${huidLen}/6)`
                                  : showGstHuidReminder
                                    ? 'Reminder: 6-char BIS HUID recommended on GST Tax Invoice for 22K/18K/14K Gold'
                                    : 'Optional 6-character BIS HUID'
                            }
                            value={item.huidCode}
                            onChange={(e) =>
                              handleItemChange(
                                idx,
                                'huidCode',
                                e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6)
                              )
                            }
                            className={`h-9 w-full rounded-md border px-2 font-mono text-xs font-bold uppercase tracking-wider text-slate-900 placeholder:font-normal placeholder:normal-case placeholder:tracking-normal placeholder:text-slate-400 focus:outline-none ${
                              isValidHuid
                                ? 'border-emerald-500 bg-emerald-50/50 text-emerald-900 focus:border-emerald-600'
                                : isPartialHuid || showGstHuidReminder
                                  ? 'border-amber-400 bg-amber-50/60 text-amber-950 focus:border-amber-600'
                                  : 'border-slate-300 bg-white focus:border-amber-600'
                            }`}
                          />
                          {isPartialHuid ? (
                            <span className="mt-0.5 block text-center font-mono text-[10px] font-bold text-amber-700">
                              {huidLen}/6
                            </span>
                          ) : showGstHuidReminder ? (
                            <span className="mt-0.5 block text-center text-[9px] font-bold text-amber-700">
                              Add HUID
                            </span>
                          ) : null}
                        </div>
                      );
                    })()}
                  </td>

                  <td className="px-2 py-2.5">
                    <NumericInput
                      value={item.grossWeight}
                      decimals={3}
                      placeholder="0.000"
                      onChangeValue={(num) => handleItemChange(idx, 'grossWeight', round3(num))}
                      className="h-9 w-full rounded-md border border-slate-300 bg-white px-2 text-right font-mono text-sm font-semibold text-slate-900 tabular-nums focus:border-amber-600 focus:outline-none"
                    />
                  </td>

                  <td className="px-2 py-2.5">
                    <div className="flex items-center">
                      <NumericInput
                        value={item.stoneWeight}
                        decimals={item.stoneWeightUnit === 'gm' ? 3 : undefined}
                        placeholder="0"
                        onChangeValue={(num) => handleItemChange(idx, 'stoneWeight', round3(num))}
                        className="h-9 w-full min-w-[60px] rounded-l-md border border-slate-300 bg-white px-2 text-right font-mono text-xs text-slate-900 tabular-nums focus:border-amber-600 focus:outline-none"
                      />
                      <select
                        value={item.stoneWeightUnit}
                        onChange={(e) =>
                          handleItemChange(
                            idx,
                            'stoneWeightUnit',
                            e.target.value as StoneWeightUnit
                          )
                        }
                        className="h-9 rounded-r-md border border-l-0 border-slate-300 bg-slate-50 px-1.5 text-xs font-semibold text-slate-700 focus:border-amber-600 focus:outline-none"
                      >
                        <option value="gm">gm</option>
                        <option value="cent">cent</option>
                        <option value="carat">carat</option>
                      </select>
                    </div>
                  </td>

                  <td className="px-2 py-2.5">
                    {(() => {
                      const stoneExceedsGross =
                        (Number(item.stoneWeight) || 0) > 0 &&
                        convertStoneToGrams(item.stoneWeight, item.stoneWeightUnit) >
                          (Number(item.grossWeight) || 0);
                      return (
                        <div>
                          <div
                            className={`flex h-9 items-center justify-end rounded-md border px-2.5 font-mono text-sm font-extrabold tabular-nums ${
                              stoneExceedsGross
                                ? 'border-rose-400 bg-rose-50 text-rose-700'
                                : 'border-[#D4AF37]/60 bg-[#FEF9EC] text-[#785106]'
                            }`}
                          >
                            {round3(Number(item.netWeight) || 0).toFixed(3)}g
                          </div>
                          {stoneExceedsGross && (
                            <span className="mt-0.5 block text-[10px] font-bold leading-tight text-rose-700">
                              Stone &gt; Gross!
                            </span>
                          )}
                        </div>
                      );
                    })()}
                  </td>

                  <td className="px-2 py-2.5">
                    <NumericInput
                      value={item.metalRate}
                      placeholder="0"
                      onChangeValue={(num) => handleItemChange(idx, 'metalRate', num)}
                      className="h-9 w-full rounded-md border border-slate-300 bg-white px-2 text-right font-mono text-sm text-slate-900 tabular-nums focus:border-amber-600 focus:outline-none"
                    />
                  </td>

                  <td className="px-2 py-2.5">
                    <div className="flex items-center">
                      <NumericInput
                        value={item.makingChargeValue}
                        placeholder="0"
                        onChangeValue={(num) => handleItemChange(idx, 'makingChargeValue', num)}
                        className="h-9 w-full min-w-[58px] rounded-l-md border border-slate-300 bg-white px-2 text-right font-mono text-xs text-slate-900 tabular-nums focus:border-amber-600 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          handleItemChange(
                            idx,
                            'makingChargeUnit',
                            item.makingChargeUnit === '%' ? 'per_gm' : '%'
                          )
                        }
                        title="Toggle between % of metal value or ₹ per gram"
                        className="h-9 min-w-[48px] whitespace-nowrap rounded-r-md border border-l-0 border-slate-300 bg-slate-100 px-2 text-xs font-bold text-slate-800 transition-colors hover:bg-slate-200"
                      >
                        {item.makingChargeUnit === '%' ? '%' : '₹/gm'}
                      </button>
                    </div>
                  </td>

                  <td className="px-2 py-2.5">
                    <NumericInput
                      value={item.stoneValue}
                      placeholder="0"
                      onChangeValue={(num) => handleItemChange(idx, 'stoneValue', num)}
                      className="h-9 w-full rounded-md border border-slate-300 bg-white px-2 text-right font-mono text-sm text-slate-900 tabular-nums focus:border-amber-600 focus:outline-none"
                    />
                  </td>

                  <td className="px-2 py-2.5">
                    <NumericInput
                      value={item.hallmarkCharge}
                      placeholder="0"
                      onChangeValue={(num) => handleItemChange(idx, 'hallmarkCharge', num)}
                      className="h-9 w-full rounded-md border border-slate-300 bg-white px-2 text-right font-mono text-sm text-slate-900 tabular-nums focus:border-amber-600 focus:outline-none"
                    />
                  </td>

                  <td className="px-2 py-2.5 text-right font-mono text-sm font-extrabold text-slate-900 tabular-nums">
                    {formatINR(item.rowTotal)}
                  </td>

                  <td className="py-2.5 pl-1 pr-3 text-center">
                    <button
                      type="button"
                      onClick={() => handleRemoveItem(idx)}
                      aria-label={`Delete item row ${idx + 1}`}
                      className="btn-danger-soft inline-flex h-8 w-8 items-center justify-center"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Mobile-First Stacked Item Cards (< 768px — Zero Horizontal Scroll) */}
        <div className="divide-y divide-[#E8DFD1] md:hidden">
          {draftInvoice.items.map((item, idx) => {
            const huidLen = (item.huidCode || '').length;
            const isValidHuid = /^[A-Z0-9]{6}$/.test(item.huidCode || '');
            const isPartialHuid = huidLen > 0 && huidLen < 6;
            return (
              <div key={item.id} className="space-y-3.5 bg-white p-4">
                {/* Card Header: Item # + Row Total + Delete */}
                <div className="flex items-center justify-between gap-2 border-b border-[#F3EFE6] pb-2.5">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[#0B132B] font-mono text-xs font-bold text-[#F5E6C4]">
                      #{idx + 1}
                    </span>
                    <span className="font-mono text-base font-extrabold text-[#0B132B] tabular-nums">
                      {formatINR(item.rowTotal)}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRemoveItem(idx)}
                    aria-label={`Delete item ${idx + 1}`}
                    className="btn-danger-soft inline-flex min-h-[38px] items-center gap-1 px-2.5 text-xs font-bold"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Remove
                  </button>
                </div>

                {/* Item Name Combobox + Voice */}
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#5C5346]">
                    Jewellery Item Name
                  </label>
                  <ItemCombobox
                    value={item.itemName}
                    metalCategory={item.metalCategory}
                    onChange={(nextName) => handleItemChange(idx, 'itemName', nextName)}
                  />
                </div>

                {/* Size / Design Note + Size Chart Button */}
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    placeholder="Size / Design Note (e.g. Size 2.4)"
                    value={item.sizeNote || ''}
                    onChange={(e) => handleItemChange(idx, 'sizeNote', e.target.value)}
                    className="h-11 flex-1 rounded-lg border border-[#D6C7B2] bg-[#FAF7F2]/60 px-3 text-xs text-[#0B132B] placeholder:text-[#9B8E7E] focus:border-[#B8860B] focus:bg-white focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => handleOpenSizeChartForRow(idx)}
                    className="btn-secondary inline-flex h-11 items-center gap-1 px-3 text-xs font-bold"
                  >
                    <Ruler className="h-4 w-4 text-[#B8860B]" />
                    Size
                  </button>
                </div>

                {/* Stock Link Banner (if linked) */}
                {item.stockId && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#D4AF37]/60 bg-[#FEF9EC] px-3 py-2 text-xs">
                    <span className="font-mono font-bold text-[#785106]">
                      {item.stockType === 'TAGGED' ? 'Tag' : 'Tray'}: {item.stockTagCode}
                    </span>
                    <div className="flex items-center gap-2">
                      {item.stockType === 'BULK' && (
                        <label className="inline-flex items-center gap-1 font-semibold text-[#0B132B]">
                          <span>Pcs:</span>
                          <input
                            type="number"
                            min="1"
                            step="1"
                            value={item.stockPiecesDeducted || 1}
                            onChange={(e) =>
                              handleItemChange(
                                idx,
                                'stockPiecesDeducted',
                                Math.max(1, Math.round(Number(e.target.value) || 1))
                              )
                            }
                            className="h-8 w-14 rounded border border-[#D4AF37] bg-white px-2 text-center font-mono text-xs font-bold"
                          />
                        </label>
                      )}
                      <button
                        type="button"
                        onClick={() => handleUnlinkStockFromRow(idx)}
                        className="text-xs font-bold text-[#B91C1C] underline"
                      >
                        Unlink
                      </button>
                    </div>
                  </div>
                )}

                {/* Metal Purity + HUID */}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#5C5346]">
                      Metal Purity {item.stockId ? '(Locked)' : ''}
                    </label>
                    <select
                      value={item.metalCategory}
                      disabled={Boolean(item.stockId)}
                      onChange={(e) =>
                        handleItemChange(idx, 'metalCategory', e.target.value as MetalCategory)
                      }
                      className={`h-11 w-full rounded-lg border px-2.5 text-xs font-semibold focus:outline-none ${
                        item.stockId
                          ? 'cursor-not-allowed border-[#D4AF37]/60 bg-[#FEF9EC] text-[#785106]'
                          : 'border-[#D6C7B2] bg-white text-[#0B132B] focus:border-[#B8860B]'
                      }`}
                    >
                      {ALL_METAL_CATEGORIES.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <div className="mb-1 flex items-center justify-between gap-1">
                      <label className="block text-xs font-semibold text-[#5C5346]">
                        BIS HUID (6-char)
                      </label>
                      {draftInvoice.billMode === 'TAX_INVOICE' && (
                        <span className="font-mono text-[10px] font-bold text-[#785106]">
                          HSN {item.hsnCode || getDefaultHsnForMetal(item.metalCategory)}
                        </span>
                      )}
                    </div>
                    <input
                      type="text"
                      maxLength={6}
                      placeholder="6-char HUID"
                      value={item.huidCode}
                      onChange={(e) =>
                        handleItemChange(
                          idx,
                          'huidCode',
                          e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6)
                        )
                      }
                      className={`h-11 w-full rounded-lg border px-2.5 font-mono text-xs font-bold uppercase tracking-wider focus:outline-none ${
                        isValidHuid
                          ? 'border-emerald-500 bg-emerald-50/50 text-emerald-900'
                          : isPartialHuid ||
                              (draftInvoice.billMode === 'TAX_INVOICE' && requiresBisHuidReminder(item))
                            ? 'border-amber-500 bg-amber-50/70 text-amber-950'
                            : 'border-[#D6C7B2] bg-white text-[#0B132B]'
                      }`}
                    />
                    {draftInvoice.billMode === 'TAX_INVOICE' && requiresBisHuidReminder(item) && (
                      <span className="mt-0.5 block text-[10px] font-semibold text-amber-700">
                        BIS HUID missing (reminder)
                      </span>
                    )}
                  </div>
                </div>

                {item.metalCategory === 'Custom Metal' && (
                  <input
                    type="text"
                    disabled={Boolean(item.stockId)}
                    placeholder="Custom metal name (e.g. Platinum 950)"
                    value={item.customMetalName || ''}
                    onChange={(e) => handleItemChange(idx, 'customMetalName', e.target.value)}
                    className="h-10 w-full rounded-lg border border-[#D4AF37]/60 bg-white px-3 text-xs font-medium text-[#0B132B]"
                  />
                )}

                {/* Gross Wt + Stone Wt + Net Wt */}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#5C5346]">
                      Gross Wt (gm)
                    </label>
                    <NumericInput
                      value={item.grossWeight}
                      decimals={3}
                      placeholder="0.000"
                      onChangeValue={(num) => handleItemChange(idx, 'grossWeight', round3(num))}
                      className="h-11 w-full rounded-lg border border-[#D6C7B2] bg-white px-3 text-right font-mono text-sm font-bold text-[#0B132B] tabular-nums focus:border-[#B8860B] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#5C5346]">
                      Stone Wt &amp; Unit
                    </label>
                    <div className="flex items-center">
                      <NumericInput
                        value={item.stoneWeight}
                        decimals={item.stoneWeightUnit === 'gm' ? 3 : undefined}
                        placeholder="0"
                        onChangeValue={(num) => handleItemChange(idx, 'stoneWeight', round3(num))}
                        className="h-11 w-full min-w-[60px] rounded-l-lg border border-[#D6C7B2] bg-white px-2.5 text-right font-mono text-sm text-[#0B132B] tabular-nums focus:border-[#B8860B] focus:outline-none"
                      />
                      <select
                        value={item.stoneWeightUnit}
                        onChange={(e) =>
                          handleItemChange(
                            idx,
                            'stoneWeightUnit',
                            e.target.value as StoneWeightUnit
                          )
                        }
                        className="h-11 rounded-r-lg border border-l-0 border-[#D6C7B2] bg-[#FAF7F2] px-2 text-xs font-bold text-[#0B132B]"
                      >
                        <option value="gm">gm</option>
                        <option value="cent">cent</option>
                        <option value="carat">carat</option>
                      </select>
                    </div>
                  </div>
                </div>

                {(() => {
                  const stoneExceedsGross =
                    (Number(item.stoneWeight) || 0) > 0 &&
                    convertStoneToGrams(item.stoneWeight, item.stoneWeightUnit) >
                      (Number(item.grossWeight) || 0);
                  return (
                    <div
                      className={`rounded-xl border px-3.5 py-2.5 ${
                        stoneExceedsGross
                          ? 'border-rose-300 bg-rose-50'
                          : 'border-[#D4AF37]/60 bg-[#FEF9EC]'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span
                          className={`text-xs font-bold ${
                            stoneExceedsGross ? 'text-rose-800' : 'text-[#785106]'
                          }`}
                        >
                          Auto Net Weight
                        </span>
                        <span
                          className={`font-mono text-base font-extrabold tabular-nums ${
                            stoneExceedsGross ? 'text-rose-700' : 'text-[#785106]'
                          }`}
                        >
                          {round3(Number(item.netWeight) || 0).toFixed(3)} g
                        </span>
                      </div>
                      {stoneExceedsGross && (
                        <p className="mt-1 text-[11px] font-bold text-rose-700">
                          Stone weight exceeds Gross weight — Net Weight is clamped to 0.000g. Check unit (gm/cent/carat).
                        </p>
                      )}
                    </div>
                  );
                })()}

                {/* Rate + Making Charge */}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#5C5346]">
                      Rate (₹/gm)
                    </label>
                    <NumericInput
                      value={item.metalRate}
                      placeholder="0"
                      onChangeValue={(num) => handleItemChange(idx, 'metalRate', num)}
                      className="h-11 w-full rounded-lg border border-[#D6C7B2] bg-white px-3 text-right font-mono text-sm font-semibold text-[#0B132B] tabular-nums focus:border-[#B8860B] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#5C5346]">
                      Making Charge
                    </label>
                    <div className="flex items-center">
                      <NumericInput
                        value={item.makingChargeValue}
                        placeholder="0"
                        onChangeValue={(num) => handleItemChange(idx, 'makingChargeValue', num)}
                        className="h-11 w-full min-w-[56px] rounded-l-lg border border-[#D6C7B2] bg-white px-2.5 text-right font-mono text-sm text-[#0B132B] tabular-nums focus:border-[#B8860B] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          handleItemChange(
                            idx,
                            'makingChargeUnit',
                            item.makingChargeUnit === '%' ? 'per_gm' : '%'
                          )
                        }
                        className="h-11 min-w-[50px] whitespace-nowrap rounded-r-lg border border-l-0 border-[#D6C7B2] bg-[#FAF7F2] px-2 text-xs font-bold text-[#0B132B]"
                      >
                        {item.makingChargeUnit === '%' ? '%' : '₹/gm'}
                      </button>
                    </div>
                  </div>
                </div>

                {/* Stone Value + Hallmarking Charge */}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#5C5346]">
                      Stone Value (₹)
                    </label>
                    <NumericInput
                      value={item.stoneValue}
                      placeholder="0"
                      onChangeValue={(num) => handleItemChange(idx, 'stoneValue', num)}
                      className="h-11 w-full rounded-lg border border-[#D6C7B2] bg-white px-3 text-right font-mono text-sm text-[#0B132B] tabular-nums focus:border-[#B8860B] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#5C5346]">
                      HUID Charge (₹)
                    </label>
                    <NumericInput
                      value={item.hallmarkCharge}
                      placeholder="0"
                      onChangeValue={(num) => handleItemChange(idx, 'hallmarkCharge', num)}
                      className="h-11 w-full rounded-lg border border-[#D6C7B2] bg-white px-3 text-right font-mono text-sm text-[#0B132B] tabular-nums focus:border-[#B8860B] focus:outline-none"
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Advance Order Only: Ornament Reference Photo + Size Notes + 1-Tap "Send to Karigor" Job Slip */}
      {isEstimate && (
        <section className="luxury-card rounded-2xl border border-[#D4AF37]/60 bg-[#FDFBF7] p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#0B132B] text-[#D4AF37]">
                <Hammer className="h-4 w-4" />
              </div>
              <div>
                <h3 className="font-display text-base font-bold text-[#0B132B]">
                  Order Design Photo &amp; Karigor Job Slip
                </h3>
                <p className="text-xs text-[#6E6354]">
                  Attach 1 compressed ornament reference photo &amp; send a price-hidden slip directly to your Karigor
                </p>
              </div>
            </div>

            {onSaveKarigorEntry && (
              <button
                type="button"
                onClick={() => setKarigorSlipOpen(true)}
                className="btn-navy inline-flex min-h-[42px] items-center gap-1.5 whitespace-nowrap px-4 py-2 text-xs font-bold"
              >
                <Hammer className="h-4 w-4 text-[#D4AF37]" />
                {draftInvoice.karigorName
                  ? `Karigor Slip (${draftInvoice.karigorName})`
                  : 'Send to Karigor'}
              </button>
            )}
          </div>

          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-12 sm:items-center">
            {/* Reference Photo Uploader */}
            <div className="flex items-center gap-3 sm:col-span-5">
              <input
                ref={orderPhotoInputRef}
                type="file"
                accept="image/*"
                onChange={handleOrderPhotoChange}
                className="hidden"
              />
              {draftInvoice.designPhotoBase64 ? (
                <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-xl border-2 border-[#D4AF37] bg-white">
                  <img
                    src={draftInvoice.designPhotoBase64}
                    alt="Order Design Reference"
                    className="h-full w-full object-cover"
                  />
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => orderPhotoInputRef.current?.click()}
                  className="flex h-16 w-16 shrink-0 flex-col items-center justify-center rounded-xl border-2 border-dashed border-[#D4AF37]/70 bg-white text-[#B8860B] hover:bg-[#FEF9EC]"
                >
                  <ImagePlus className="h-5 w-5" />
                  <span className="mt-0.5 text-[9px] font-bold">Photo</span>
                </button>
              )}

              <div className="min-w-0 space-y-1.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={compressingOrderPhoto}
                    onClick={() => orderPhotoInputRef.current?.click()}
                    className="btn-secondary inline-flex h-8 items-center gap-1 px-2.5 text-xs font-bold disabled:opacity-60"
                  >
                    <Camera className="h-3.5 w-3.5 text-[#B8860B]" />
                    {compressingOrderPhoto
                      ? 'Compressing...'
                      : draftInvoice.designPhotoBase64
                        ? 'Change Photo'
                        : 'Attach Design Photo'}
                  </button>
                  {draftInvoice.designPhotoBase64 && (
                    <button
                      type="button"
                      onClick={() =>
                        onChangeDraft({ ...draftInvoice, designPhotoBase64: undefined })
                      }
                      className="btn-danger-soft inline-flex h-8 items-center px-2 text-[11px] font-bold"
                    >
                      Remove
                    </button>
                  )}
                </div>
                <div className="text-[11px] text-[#6E6354]">
                  {draftInvoice.designPhotoBase64
                    ? `Compressed (${estimateBase64Kb(draftInvoice.designPhotoBase64)} KB) · Syncs with Sheet`
                    : 'Auto-compressed < 24 KB for Google Sheets'}
                </div>
              </div>
            </div>

            {/* Ring / Bangle Size & Workshop Instructions */}
            <div className="sm:col-span-7">
              <div className="mb-1 flex items-center justify-between gap-2">
                <label className="text-xs font-semibold text-[#4A433B]">
                  Ring / Bangle Size &amp; Design Instructions for Karigor
                </label>
                <button
                  type="button"
                  onClick={() => handleOpenSizeChartForRow(0)}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-[#B8860B] hover:underline"
                >
                  <Ruler className="h-3 w-3" />
                  Open Size Chart
                </button>
              </div>
              <input
                type="text"
                placeholder="e.g. Ring Size 14, Bangle 2-4, antique matte finish, screw lock..."
                value={draftInvoice.orderDesignNote || ''}
                onChange={(e) =>
                  onChangeDraft({ ...draftInvoice, orderDesignNote: e.target.value })
                }
                className="h-10 w-full rounded-lg border border-[#D6C7B2] bg-white px-3 text-sm text-[#0B132B] placeholder:text-[#9B8E7E] focus:border-[#B8860B] focus:outline-none"
              />
            </div>
          </div>
        </section>
      )}

      {/* Old Gold Exchange + Split Payments Card */}
      <section className="luxury-card space-y-5 rounded-2xl p-5 sm:p-6">
        <div className="space-y-5">
          {/* Multi-Row Old Gold & Old Silver Exchange (Available in Orders, Cash Memo & Tax Invoice) */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-lg font-bold text-[#0B132B]">
                  Old Gold &amp; Old Silver Exchange
                </h3>
                <p className="text-[11px] text-slate-500">
                  Add Old Gold, Old Silver, or both to deduct exchange credit cleanly.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {draftInvoice.oldExchange.exchangeValue > 0 && (
                  <span className="font-mono text-xs font-bold text-[#B8860B] tabular-nums">
                    Total Deduction: -{formatINR(draftInvoice.oldExchange.exchangeValue)}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => handleAddExchangeRow('Old Gold')}
                  className="btn-secondary inline-flex min-h-[36px] items-center gap-1 whitespace-nowrap px-3 py-1.5 text-xs font-bold"
                >
                  <Plus className="h-3.5 w-3.5 text-[#B8860B]" />
                  Add Exchange
                </button>
              </div>
            </div>

            {exchangeRows.length === 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-[#D6C7B2] bg-[#FAF7F2]/60 px-4 py-3 text-xs text-[#6E6354]">
                <span>No old gold or silver exchanged on this {isEstimate ? 'order' : 'bill'}.</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleAddExchangeRow('Old Gold')}
                    className="rounded-lg border border-[#D4AF37]/70 bg-white px-2.5 py-1 text-[11px] font-bold text-[#785106] hover:bg-[#FEF9EC]"
                  >
                    + Old Gold
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAddExchangeRow('Old Silver')}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-bold text-[#0B132B] hover:bg-slate-50"
                  >
                    + Old Silver
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                {exchangeRows.map((row, rIdx) => {
                  const isSilverRow = row.metalType === 'Old Silver';
                  const presets = isSilverRow ? [92.5, 80, 70] : [91.6, 85, 75];
                  return (
                    <div
                      key={row.id}
                      className="rounded-xl border border-[#E8DFD1] bg-[#FDFBF7] p-3.5 space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] font-bold text-[#6E6354]">
                            #{rIdx + 1}
                          </span>
                          <select
                            value={row.metalType}
                            onChange={(e) =>
                              handleUpdateExchangeRow(row.id, {
                                metalType: e.target.value as OldExchangeMetalType,
                              })
                            }
                            className="h-8 rounded-lg border border-[#D6C7B2] bg-white px-2.5 text-xs font-bold text-[#0B132B] focus:border-[#D4AF37] focus:outline-none"
                          >
                            <option value="Old Gold">Old Gold</option>
                            <option value="Old Silver">Old Silver</option>
                          </select>
                        </div>

                        <div className="flex items-center gap-2.5">
                          <span className="font-mono text-xs font-extrabold text-[#B8860B] tabular-nums">
                            -{formatINR(row.exchangeValue)}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleRemoveExchangeRow(row.id)}
                            aria-label="Remove exchange row"
                            className="btn-danger-soft inline-flex h-8 w-8 items-center justify-center"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <div>
                          <label className="mb-1 block text-xs font-semibold text-slate-600">
                            Gross Wt (gm)
                          </label>
                          <NumericInput
                            value={row.grossWeight}
                            decimals={3}
                            placeholder="0.000"
                            onChangeValue={(num) =>
                              handleUpdateExchangeRow(row.id, { grossWeight: round3(num) })
                            }
                            className="h-10 w-full rounded-lg border border-[#E8DFD1] bg-white px-3 font-mono text-sm tabular-nums focus:border-[#D4AF37] focus:outline-none"
                          />
                        </div>

                        <div>
                          <div className="mb-1 flex items-center justify-between gap-1">
                            <label className="text-xs font-semibold text-slate-600">
                              Purity / Tunch (%)
                            </label>
                            <div className="flex items-center gap-1">
                              {presets.map((pct) => (
                                <button
                                  key={pct}
                                  type="button"
                                  onClick={() =>
                                    handleUpdateExchangeRow(row.id, { purityPercent: pct })
                                  }
                                  className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold transition-colors ${
                                    Math.abs((Number(row.purityPercent) || 0) - pct) < 0.1
                                      ? 'bg-[#0B132B] text-[#F5E6C4]'
                                      : 'bg-[#FAF7F2] text-[#5C5346] hover:bg-[#EFE7DA]'
                                  }`}
                                >
                                  {pct}%
                                </button>
                              ))}
                            </div>
                          </div>
                          <NumericInput
                            value={row.purityPercent}
                            max={100}
                            placeholder={isSilverRow ? '80' : '91.6'}
                            onChangeValue={(num) =>
                              handleUpdateExchangeRow(row.id, { purityPercent: num })
                            }
                            className="h-10 w-full rounded-lg border border-[#E8DFD1] bg-white px-3 font-mono text-sm tabular-nums focus:border-[#D4AF37] focus:outline-none"
                          />
                        </div>

                        <div>
                          <div className="mb-1 flex items-center justify-between gap-1">
                            <label className="text-xs font-semibold text-slate-600">
                              Rate (₹/gm)
                            </label>
                            {isSilverRow ? (
                              <button
                                type="button"
                                onClick={() =>
                                  handleUpdateExchangeRow(row.id, {
                                    ratePerGm: Number(settings.defaultSilverRate) || 0,
                                  })
                                }
                                className="text-[10px] font-bold text-[#0B132B] hover:underline"
                              >
                                Silver Rate
                              </button>
                            ) : (
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleUpdateExchangeRow(row.id, {
                                      ratePerGm: effectiveGold24kRate,
                                    })
                                  }
                                  className="text-[10px] font-bold text-[#B8860B] hover:underline"
                                >
                                  24K
                                </button>
                                <span className="text-[10px] text-slate-300">|</span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleUpdateExchangeRow(row.id, {
                                      purityPercent: 100,
                                      ratePerGm: settings.defaultGold22kRate || 0,
                                    })
                                  }
                                  className="text-[10px] font-bold text-[#0B132B] hover:underline"
                                >
                                  22K@100%
                                </button>
                              </div>
                            )}
                          </div>
                          <NumericInput
                            value={row.ratePerGm}
                            placeholder="0"
                            onChangeValue={(num) =>
                              handleUpdateExchangeRow(row.id, { ratePerGm: num })
                            }
                            className="h-10 w-full rounded-lg border border-[#E8DFD1] bg-white px-3 font-mono text-sm tabular-nums focus:border-[#D4AF37] focus:outline-none"
                          />
                        </div>
                      </div>

                      {row.grossWeight > 0 && (
                        <p className="font-mono text-[11px] text-slate-500 tabular-nums">
                          {row.metalType}: {round3(row.grossWeight).toFixed(3)}g × {row.purityPercent}% = Fine{' '}
                          {round3(row.grossWeight * (row.purityPercent / 100)).toFixed(3)}g × ₹
                          {row.ratePerGm}/gm ={' '}
                          <strong className="text-[#0B132B]">{formatINR(row.exchangeValue)}</strong>
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <hr className="border-[#E8DFD1]" />

          {/* Clean Advance / Payment Entry + Split Payments List */}
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E8DFD1] bg-[#FAF7F2] px-3.5 py-2.5">
              <div>
                <span className="text-xs font-semibold text-slate-600">
                  {isEstimate ? 'Total Advance Received' : 'Total Paid (All Modes)'}
                </span>
                {carriedForwardAdvance > 0 && (
                  <div className="text-[11px] font-semibold text-[#785106]">
                    Includes {formatINR(carriedForwardAdvance)} carried forward from Order{' '}
                    {draftInvoice.convertedFromOrderNo}
                  </div>
                )}
              </div>
              <span className="font-mono text-base font-extrabold text-[#0B132B] tabular-nums">
                {formatINR(draftInvoice.amountPaid)}
              </span>
            </div>

            {/* Clean Advance / Payment Box */}
            <div className="rounded-xl border border-[#D4AF37]/50 bg-[#FDFBF7] p-4 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-[#785106]">
                    {isEstimate ? 'Record Advance Payment' : 'Record Payment (Split Supported)'}
                  </h4>
                  <p className="text-[11px] text-slate-500">
                    Enter amount, pick mode, and click{' '}
                    <strong>{isEstimate ? '+ Add Advance' : '+ Add Payment'}</strong>.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleSetFullPaid}
                  className="whitespace-nowrap rounded-md border border-[#E8DFD1] bg-white px-2.5 py-1.5 text-[11px] font-bold text-[#785106] transition-colors hover:border-[#D4AF37] hover:bg-[#FEF9EC]"
                >
                  Mark Full Paid
                </button>
              </div>

              {/* Clean Compact 60% Rate Lock Checkbox for Advance Orders (Zero Warning Banners) */}
              {isEstimate && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E8DFD1] bg-white px-3.5 py-2.5">
                  <label className="inline-flex cursor-pointer items-center gap-2.5 text-xs font-bold text-[#0B132B]">
                    <input
                      type="checkbox"
                      checked={effectiveRateLocked}
                      onChange={(e) => handleToggleRateLockCheckbox(e.target.checked)}
                      className="h-4 w-4 rounded accent-[#B8860B]"
                    />
                    <Lock
                      className={`h-3.5 w-3.5 ${
                        effectiveRateLocked ? 'text-[#B8860B]' : 'text-slate-400'
                      }`}
                    />
                    <span>Lock Rate</span>
                  </label>
                  <span className="text-[11px] text-[#6E6354] tabular-nums">
                    Auto-locks at {minAdvanceLockPct}% advance ({orderAdvancePct.toFixed(0)}% paid)
                  </span>
                </div>
              )}

              {/* Income Tax Section 269ST Cash Limit (>= ₹2,00,000) Warning Banner */}
              {triggersSec269ST && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-xl border-2 border-red-400 bg-red-50 px-3.5 py-3 text-xs text-red-950"
                >
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                  <div>
                    <div className="font-bold text-red-800">
                      Income Tax Section 269ST Warning — Cash Receipt ≥ ₹2,00,000 (
                      <span className="font-mono tabular-nums">{formatINR(totalCashOnInvoice)}</span>)
                    </div>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-red-900">
                      Accepting ₹2,00,000 or more in Cash on a single invoice attracts a{' '}
                      <strong>100% penalty under Section 269ST</strong>. Split the excess amount into{' '}
                      <strong>UPI, Bank Transfer, or Card</strong>.
                    </p>
                  </div>
                </div>
              )}

              {/* Quick Payment Entry Bar: Amount ₹ + Mode + Explicit + Add Advance / + Add Payment */}
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <div className="relative flex-1">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-xs font-bold text-slate-400">
                    ₹
                  </span>
                  <NumericInput
                    value={quickPayAmount}
                    placeholder={isEstimate ? 'Enter advance ₹' : 'Enter amount ₹'}
                    onChangeValue={(num) => setQuickPayAmount(num)}
                    className="h-11 w-full rounded-lg border border-[#D6C7B2] bg-white pl-7 pr-16 text-right font-mono text-sm font-bold text-[#0B132B] tabular-nums focus:border-[#D4AF37] focus:outline-none"
                  />
                  {draftInvoice.balanceDue > 0 && (
                    <button
                      type="button"
                      onClick={() => setQuickPayAmount(round2(draftInvoice.balanceDue))}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded bg-[#FEF9EC] px-2 py-1 text-[10px] font-bold text-[#785106] hover:bg-[#F5E6C4]"
                    >
                      Bal
                    </button>
                  )}
                </div>

                <select
                  value={quickPayMode}
                  onChange={(e) => setQuickPayMode(e.target.value as SinglePaymentMode)}
                  className="h-11 rounded-lg border border-[#D6C7B2] bg-white px-3 text-xs font-bold text-[#0B132B] focus:border-[#D4AF37] focus:outline-none sm:w-40"
                >
                  {SINGLE_PAYMENT_MODES.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  onClick={handleAddQuickPayment}
                  className="btn-gold inline-flex h-11 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap px-4 text-xs font-bold"
                >
                  <Plus className="h-4 w-4" />
                  {isEstimate ? '+ Add Advance' : '+ Add Payment'}
                </button>
              </div>

              {/* Explicit Confirmation Message after Adding Payment / Advance */}
              {paymentAddedNotice && (
                <div
                  role="status"
                  className="flex items-center gap-2 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-900"
                >
                  <Check className="h-4 w-4 shrink-0 text-emerald-700" />
                  <span>{paymentAddedNotice}</span>
                </div>
              )}

              {/* Visible List of Recorded Payments */}
              {splitRows.length > 0 ? (
                <div className="space-y-2 pt-1">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[#6E6354]">
                    {isEstimate ? 'Added Advances' : 'Added Payments'} ({splitRows.length})
                  </div>
                  {splitRows.map((row, idx) => (
                    <div
                      key={row.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-[#E8DFD1] bg-white px-3.5 py-2"
                    >
                      <div className="flex items-center gap-2.5">
                        <span className="inline-flex rounded-md bg-[#FAF7F2] px-2 py-0.5 text-[11px] font-bold text-[#0B132B] border border-[#E8DFD1]">
                          {row.mode}
                        </span>
                        <span className="font-mono text-sm font-extrabold text-[#0B132B] tabular-nums">
                          {formatINR(row.amount)}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemoveSplitRow(idx)}
                        aria-label="Remove payment entry"
                        className="btn-danger-soft inline-flex h-8 w-8 shrink-0 items-center justify-center"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-xs text-[#6E6354]">
                  No {isEstimate ? 'advance' : 'payment'} added yet — balance remains due unless added above.
                </div>
              )}
            </div>
          </div>

          {/* Balance Due Row & Payment Ledger Trigger */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E8DFD1] bg-[#FAF7F2] px-4 py-3">
              <div>
                <span className="text-sm font-semibold text-[#0B132B]">
                  {isEstimate ? 'Balance Payable at Delivery' : 'Balance Due'}
                </span>
                <span
                  className={`ml-3 font-mono text-lg font-bold tabular-nums ${
                    draftInvoice.balanceDue > 0 ? 'text-red-600' : 'text-emerald-700'
                  }`}
                >
                  {draftInvoice.balanceDue > 0
                    ? formatINR(draftInvoice.balanceDue)
                    : '₹0.00 (Paid in Full)'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => onOpenPaymentLedger(draftInvoice)}
                className="btn-navy inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-lg px-3.5 py-1.5 text-xs font-bold"
              >
                <History className="h-3.5 w-3.5 text-[#D4AF37]" />
                Payment Ledger &amp; History
                {draftInvoice.paymentHistory && draftInvoice.paymentHistory.length > 0
                  ? ` (${draftInvoice.paymentHistory.length})`
                  : ''}
              </button>
            </div>

            {overpaidAmount > 0.5 && (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-900"
              >
                <div className="flex items-center gap-2 font-semibold">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600" />
                  <span>
                    Total Paid exceeds Grand Total by{' '}
                    <strong className="font-mono">{formatINR(overpaidAmount)}</strong>. Verify split
                    amounts or match Grand Total so Cash Galla stays accurate.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleSetFullPaid}
                  className="shrink-0 rounded-md bg-rose-700 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-rose-800"
                >
                  Match Grand Total
                </button>
              </div>
            )}
          </div>
        </div>
      </section>
        </div>

        {/* Right Sticky Rail: Bill Summary + Docked Counter Action Buttons (xl:sticky xl:top-20) */}
        <aside className="space-y-4 xl:col-span-4 xl:sticky xl:top-20">
        <div className="luxury-card flex flex-col justify-between rounded-2xl p-5 sm:p-6">
          <div>
            <div className="mb-3 flex items-center justify-between border-b border-[#E8DFD1] pb-2.5">
              <h3 className="font-display text-lg font-bold text-[#0B132B]">Bill Summary</h3>
              <span className="text-xs font-semibold text-[#B8860B]">
                {draftInvoice.billMode === 'TAX_INVOICE'
                  ? 'GST 3% Included'
                  : draftInvoice.billMode === 'CASH_MEMO'
                    ? 'CASH MEMO (Non-GST)'
                    : 'ESTIMATE / ORDER'}
              </span>
            </div>

            <dl className="space-y-2 text-sm">
              <div className="flex justify-between">
                <dt className="text-slate-600">Total Gold Value</dt>
                <dd className="font-mono font-medium text-[#0B132B] tabular-nums">
                  {formatINR(draftInvoice.totalGoldValue)}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-600">Total Silver Value</dt>
                <dd className="font-mono font-medium text-[#0B132B] tabular-nums">
                  {formatINR(draftInvoice.totalSilverValue)}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-600">Total Diamond / Stone Value</dt>
                <dd className="font-mono font-medium text-[#0B132B] tabular-nums">
                  {formatINR(draftInvoice.totalDiamondStoneValue)}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-600">Total Making Charges</dt>
                <dd className="font-mono font-medium text-[#0B132B] tabular-nums">
                  {formatINR(draftInvoice.totalMakingCharges)}
                </dd>
              </div>
              {draftInvoice.totalHallmarkCharges > 0 && (
                <div className="flex justify-between">
                  <dt className="text-slate-600">Hallmarking Charges</dt>
                  <dd className="font-mono font-medium text-[#0B132B] tabular-nums">
                    {formatINR(draftInvoice.totalHallmarkCharges)}
                  </dd>
                </div>
              )}

              <div className="flex justify-between border-t border-[#E8DFD1] pt-2 font-semibold">
                <dt className="text-[#0B132B]">Sub-Total</dt>
                <dd className="font-mono text-[#0B132B] tabular-nums">
                  {formatINR(draftInvoice.subTotal)}
                </dd>
              </div>

              {draftInvoice.discount > 0 && (
                <div className="flex justify-between text-[#B8860B]">
                  <dt>Less: Discount</dt>
                  <dd className="font-mono font-medium tabular-nums">
                    -{formatINR(draftInvoice.discount)}
                  </dd>
                </div>
              )}

              {draftInvoice.billMode === 'TAX_INVOICE' && (
                <>
                  <div className="flex justify-between border-t border-[#E8DFD1]/60 pt-1.5 font-medium">
                    <dt className="text-slate-700">Taxable Value (New Jewellery)</dt>
                    <dd className="font-mono text-[#0B132B] tabular-nums">
                      {formatINR(draftInvoice.taxableAmount)}
                    </dd>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <dt>CGST (1.5%)</dt>
                    <dd className="font-mono tabular-nums">{formatINR(draftInvoice.cgst)}</dd>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <dt>SGST (1.5%)</dt>
                    <dd className="font-mono tabular-nums">{formatINR(draftInvoice.sgst)}</dd>
                  </div>
                </>
              )}

              {draftInvoice.oldExchange.exchangeValue > 0 && (
                <div className="border-t border-[#E8DFD1]/60 pt-1.5 space-y-1">
                  {exchangeRows.filter((r) => r.exchangeValue > 0).length > 1 ? (
                    exchangeRows
                      .filter((r) => r.exchangeValue > 0)
                      .map((row) => (
                        <div
                          key={row.id}
                          className="flex justify-between text-xs font-semibold text-[#B8860B]"
                        >
                          <dt>
                            Less: {row.metalType} ({row.grossWeight.toFixed(3)}g)
                          </dt>
                          <dd className="font-mono tabular-nums">
                            -{formatINR(row.exchangeValue)}
                          </dd>
                        </div>
                      ))
                  ) : (
                    <div className="flex justify-between font-semibold text-[#B8860B]">
                      <dt>
                        Less:{' '}
                        {exchangeRows.find((r) => r.exchangeValue > 0)?.metalType || 'Old Metal'}{' '}
                        Exchange Credit
                      </dt>
                      <dd className="font-mono tabular-nums">
                        -{formatINR(draftInvoice.oldExchange.exchangeValue)}
                      </dd>
                    </div>
                  )}
                </div>
              )}

              <div className="flex justify-between border-t border-[#E8DFD1]/60 pt-1.5 text-slate-600">
                <dt>Round Off</dt>
                <dd className="font-mono tabular-nums">
                  {(() => {
                    const ro = Number(draftInvoice.roundOff) || 0;
                    if (Math.abs(ro) < 0.005) return '₹0.00';
                    return `${ro > 0 ? '+' : '-'}${formatINR(Math.abs(ro))}`;
                  })()}
                </dd>
              </div>
            </dl>

            {excessOldExchangeCredit > 0.5 && (
              <div
                role="alert"
                className="mt-3 flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                <span>
                  Old Gold Credit exceeds new jewellery value by{' '}
                  <strong className="font-mono">{formatINR(excessOldExchangeCredit)}</strong>. Net
                  Payable is clamped to <strong>₹0</strong> — record cash refund / credit note
                  separately.
                </span>
              </div>
            )}

            {/* Dedicated Counter Special Discount Box directly above Grand Total */}
            <div className="mt-3.5 rounded-xl border border-[#D4AF37]/60 bg-[#FEF9EC] p-3">
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-bold text-[#785106]">
                  Special Discount (₹) · Counter Bargaining
                </label>
                {draftInvoice.subTotal > 100 && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => applyCounterRoundDiscount(100)}
                      className="rounded border border-[#D4AF37]/60 bg-white px-2 py-0.5 text-[10px] font-bold text-[#785106] hover:bg-[#FAF0D1]"
                    >
                      Round ₹100
                    </button>
                    <button
                      type="button"
                      onClick={() => applyCounterRoundDiscount(500)}
                      className="rounded border border-[#D4AF37]/60 bg-white px-2 py-0.5 text-[10px] font-bold text-[#785106] hover:bg-[#FAF0D1]"
                    >
                      Round ₹500
                    </button>
                  </div>
                )}
              </div>
              <div className="relative">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-xs font-bold text-[#B8860B]">
                  ₹
                </span>
                <NumericInput
                  value={draftInvoice.discount}
                  placeholder="0"
                  onChangeValue={(num) =>
                    onChangeDraft(recomputeDraft({ discount: num }, true))
                  }
                  className="h-10 w-full rounded-lg border border-[#D4AF37]/70 bg-white pl-7 pr-3 text-right font-mono text-sm font-bold text-[#0B132B] tabular-nums focus:border-[#B8860B] focus:outline-none"
                />
              </div>
            </div>
          </div>

          <div className="mt-4 rounded-xl border border-[#D4AF37]/50 bg-[#0B132B] p-4 text-white">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-xs font-semibold tracking-wider text-[#F5E6C4]">
                {isEstimate ? 'ESTIMATED ORDER TOTAL' : 'GRAND TOTAL'}
              </span>
              <span className="font-mono text-2xl font-bold tracking-tight text-[#D4AF37] tabular-nums">
                {formatINR(draftInvoice.grandTotal, false)}
              </span>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-300">
              {numberToIndianWords(draftInvoice.grandTotal)}
            </p>
            <div className="mt-3 flex items-center justify-between border-t border-white/10 pt-2.5 text-xs">
              <span className="text-slate-300">
                Paid:{' '}
                <strong className="font-mono text-white tabular-nums">
                  {formatINR(draftInvoice.amountPaid, false)}
                </strong>
              </span>
              <span
                className={`font-mono font-bold tabular-nums ${
                  draftInvoice.balanceDue > 0.5 ? 'text-rose-300' : 'text-emerald-300'
                }`}
              >
                {draftInvoice.balanceDue > 0.5
                  ? `Due: ${formatINR(draftInvoice.balanceDue, false)}`
                  : 'Paid in Full ✓'}
              </span>
            </div>
          </div>
        </div>

        {/* Validation Message */}
        {validationError && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-semibold text-red-800">
            {validationError}
          </div>
        )}

        {/* Docked Counter Actions Card */}
        <div className="luxury-card space-y-2.5 rounded-2xl p-4 sm:p-5">
          <button
            type="button"
            onClick={handleSaveAndPrint}
            disabled={saving}
            className="btn-gold inline-flex min-h-[46px] w-full items-center justify-center gap-2 whitespace-nowrap px-5 py-2.5 text-sm font-bold disabled:opacity-60"
          >
            <Printer className="h-4 w-4" />
            {saving
              ? 'Saving...'
              : isCurrentBillSaved
                ? hasUnsavedDraft
                  ? 'Update & Print'
                  : 'Print Bill'
                : 'Save & Print'}
          </button>

          <button
            type="button"
            onClick={handleSave}
            disabled={saving || (isCurrentBillSaved && !hasUnsavedDraft)}
            className="btn-navy inline-flex min-h-[42px] w-full items-center justify-center gap-2 whitespace-nowrap px-4 py-2 text-sm font-bold disabled:opacity-65"
          >
            {isCurrentBillSaved ? (
              <Check className="h-4 w-4 text-emerald-400" />
            ) : (
              <Save className="h-4 w-4 text-[#D4AF37]" />
            )}
            {saving
              ? 'Saving...'
              : isCurrentBillSaved
                ? hasUnsavedDraft
                  ? 'Update Bill'
                  : 'Saved ✓'
                : 'Save Bill'}
          </button>

          <div className="grid grid-cols-2 gap-2 pt-1">
            <button
              type="button"
              onClick={() => handleOpenModalPreview('A5')}
              className="btn-secondary inline-flex min-h-[40px] items-center justify-center gap-1.5 whitespace-nowrap px-3 py-2 text-xs font-bold"
            >
              <FileDown className="h-3.5 w-3.5 text-[#B8860B]" />
              A4 Half Print
            </button>

            <button
              type="button"
              onClick={() => handleOpenModalPreview('A4')}
              className="btn-secondary inline-flex min-h-[40px] items-center justify-center gap-1.5 whitespace-nowrap px-3 py-2 text-xs font-bold"
            >
              <Eye className="h-3.5 w-3.5 text-[#B8860B]" />
              A4 Full Print
            </button>

            <button
              type="button"
              onClick={() => onOpenPaymentLedger(draftInvoice)}
              className="btn-secondary inline-flex min-h-[40px] items-center justify-center gap-1.5 whitespace-nowrap px-3 py-2 text-xs font-bold"
            >
              <History className="h-3.5 w-3.5 text-[#B8860B]" />
              Pay History
            </button>

            <button
              type="button"
              onClick={handleSharePdfOnWhatsApp}
              disabled={sharingPdf}
              className="inline-flex min-h-[40px] items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] bg-emerald-700 px-3 py-2 text-xs font-bold text-white transition-colors hover:bg-emerald-800 disabled:opacity-60"
            >
              <MessageCircle className="h-3.5 w-3.5" />
              {sharingPdf ? 'Opening...' : 'WhatsApp'}
            </button>
          </div>

          <div className="border-t border-[#F1E9DC] pt-2">
            {confirmResetDraft ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-xs">
                <span className="font-bold text-rose-800">Discard unsaved bill?</span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleRequestResetDraft}
                    className="rounded-lg bg-rose-700 px-2.5 py-1 font-bold text-white hover:bg-rose-800"
                  >
                    Yes, Clear
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmResetDraft(false)}
                    className="rounded-lg border border-rose-200 bg-white px-2 py-1 font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Keep
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={handleRequestResetDraft}
                className="btn-secondary inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 whitespace-nowrap px-3 py-1.5 text-xs font-semibold"
              >
                <RotateCcw className="h-3.5 w-3.5 text-[#B8860B]" />
                New Blank Bill
              </button>
            )}
          </div>
        </div>
        </aside>
      </div>

      {/* Sticky Bottom Counter Bar on Mobile (< 768px) */}
      <div className="no-print fixed inset-x-0 bottom-0 z-30 border-t border-[#D4AF37]/60 bg-[#0B132B]/95 px-4 py-2.5 text-white shadow-[0_-10px_28px_rgba(11,19,43,0.35)] backdrop-blur-md md:hidden">
        <div className="mx-auto flex max-w-lg items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-baseline gap-1.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#F5E6C4]/80">
                Total
              </span>
              <span className="truncate font-mono text-lg font-extrabold text-[#D4AF37] tabular-nums">
                {formatINR(draftInvoice.grandTotal, false)}
              </span>
            </div>
            <div className="font-mono text-[11px] font-semibold tabular-nums">
              {draftInvoice.balanceDue > 0 ? (
                <span className="text-rose-300">
                  Due: {formatINR(draftInvoice.balanceDue, false)}
                </span>
              ) : (
                <span className="text-emerald-300">Paid in Full · ₹0 Due</span>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={handleSaveAndPrint}
            disabled={saving}
            className="btn-gold inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap px-4 py-2 text-xs font-bold disabled:opacity-60"
          >
            <Printer className="h-4 w-4" />
            {saving
              ? 'Saving...'
              : isCurrentBillSaved
                ? hasUnsavedDraft
                  ? 'Update & Print'
                  : 'Print Bill'
                : 'Save & Print'}
          </button>
        </div>
      </div>

      {/* Interactive Ring & Bangle Size Chart Modal */}
      {sizeChartModalOpen && (
        <SizeChartModal
          items={draftInvoice.items}
          initialItemIndex={sizeChartTargetIdx}
          onInsertSize={handleInsertSizeNote}
          onClose={() => setSizeChartModalOpen(false)}
        />
      )}

      {/* Phone Camera QR Tag Scanner Modal */}
      <QrScannerModal
        open={qrScannerOpen}
        onClose={() => setQrScannerOpen(false)}
        onScanCode={handleScannedTagCode}
      />

      {/* 1-Tap Send to Karigor Job Slip Modal (Advance Orders) */}
      {karigorSlipOpen && onSaveKarigorEntry && (
        <KarigorJobSlipModal
          order={draftInvoice}
          settings={settings}
          knownKarigors={knownKarigors}
          onSaveKarigorEntry={onSaveKarigorEntry}
          onLinkKarigorToOrder={(karigorName, karigorJobId) => {
            onChangeDraft({ ...draftInvoice, karigorName, karigorJobId });
          }}
          onClose={() => setKarigorSlipOpen(false)}
          onNotify={onNotify}
        />
      )}
    </div>
  );
};
