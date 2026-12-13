import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Eye,
  FileDown,
  History,
  Layers,
  Lock,
  MessageCircle,
  Mic,
  MicOff,
  Plus,
  Printer,
  RotateCcw,
  Ruler,
  Save,
  Search,
  ShieldAlert,
  Tag,
  Trash2,
  Unlock,
  UserCheck,
  Wallet,
  X,
} from 'lucide-react';
import {
  BillItem,
  BillMode,
  Customer,
  Invoice,
  MetalCategory,
  PrintSize,
  ShopSettings,
  SinglePaymentMode,
  SplitPaymentRow,
  StockItem,
  StoneWeightUnit,
} from '../types';
import {
  ALL_METAL_CATEGORIES,
  calculateInvoiceTotals,
  calculateOldExchange,
  convertBhoriAnaRottiToGrams,
  formatINR,
  getDefaultRateForCategory,
  getInvoiceCashReceivedTotal,
  getMetalDisplayLabel,
  isAdvanceOrderInvoice,
  isSilverCategory,
  normalizeSplitPayments,
  numberToIndianWords,
  recalculateItem,
  round2,
  round3,
  sanitizeIndianMobile,
  SINGLE_PAYMENT_MODES,
  summarizePaymentMode,
} from '../utils/calculations';
import { generateCustomerId } from '../utils/storage';
import { getItemGroupsForCategory } from '../utils/itemMaster';
import { useVoiceInput } from '../utils/useVoiceInput';
import { shareInvoicePdfOnWhatsApp } from './InvoicePrintView';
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
  editingOriginalInvoiceNo?: string;
  settings: ShopSettings;
  customers: Customer[];
  stockItems: StockItem[];
  saving: boolean;
  onChangeDraft: (updated: Invoice) => void;
  onSaveBill: (invoice: Invoice) => Promise<void>;
  onResetDraft: () => void;
  onCancelEdit: () => void;
  onOpenPrintPreview: (invoice: Invoice, size: PrintSize) => void;
  onOpenPaymentLedger: (invoice: Invoice) => void;
  currentUserName?: string;
  canLogCashOutflow?: boolean;
  onOpenCashOutflow?: () => void;
  onNotify?: (text: string, tone?: 'success' | 'info' | 'error') => void;
}

interface ItemComboboxProps {
  value: string;
  metalCategory: MetalCategory;
  onChange: (nextVal: string) => void;
  isListening: boolean;
  onToggleVoice: () => void;
  voiceLangLabel: string;
}

const ItemCombobox: React.FC<ItemComboboxProps> = ({
  value,
  metalCategory,
  onChange,
  isListening,
  onToggleVoice,
  voiceLangLabel,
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
        className={`h-9 w-full rounded-md border bg-white pl-2.5 pr-14 text-sm font-medium text-slate-900 placeholder:text-xs placeholder:text-slate-400 focus:outline-none ${
          isListening
            ? 'border-red-500 ring-2 ring-red-500/20'
            : 'border-slate-300 focus:border-amber-600'
        }`}
      />
      <div className="absolute right-1 flex items-center gap-0.5">
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={onToggleVoice}
          title={
            isListening
              ? 'Listening... Click to stop'
              : `Voice input for Item Name (${voiceLangLabel})`
          }
          className={`inline-flex h-7 w-6 items-center justify-center rounded transition-colors ${
            isListening
              ? 'animate-pulse bg-red-100 text-red-600 ring-1 ring-red-400'
              : 'text-slate-400 hover:bg-[#FEF9EC] hover:text-[#B8860B]'
          }`}
        >
          {isListening ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            setBrowseAll(true);
            updateRect();
            setOpen((prev) => !prev);
          }}
          title={`Browse ${metalCategory} items`}
          className="inline-flex h-7 w-6 items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-[#0B132B]"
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
  const [sharingPdf, setSharingPdf] = useState(false);
  const [sizeChartModalOpen, setSizeChartModalOpen] = useState(false);
  const [sizeChartTargetIdx, setSizeChartTargetIdx] = useState(0);
  const [stockSearch, setStockSearch] = useState('');
  const [stockDropdownOpen, setStockDropdownOpen] = useState(false);
  const [stockFilterType, setStockFilterType] = useState<'ALL' | 'TAGGED' | 'BULK'>('ALL');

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

  const {
    listeningKey,
    voiceLang,
    setVoiceLang,
    toggleVoiceInput,
    iframeMicBannerOpen,
    dismissIframeMicBanner,
  } = useVoiceInput(onNotify);
  const voiceLangLabel = voiceLang === 'bn-IN' ? 'বাংলা (bn-IN)' : 'English (en-IN)';

  const isEstimate = isAdvanceOrderInvoice(draftInvoice);
  const minAdvanceLockPct = Math.min(100, Math.max(0, Number(settings.minAdvanceLockPct ?? 50) || 0));
  const orderAdvancePct = useMemo(() => {
    const gt = Number(draftInvoice.grandTotal) || 0;
    const paid = Number(draftInvoice.amountPaid) || 0;
    if (gt <= 0) return 0;
    return round2((paid / gt) * 100);
  }, [draftInvoice.grandTotal, draftInvoice.amountPaid]);
  const meetsMinAdvanceLock = (Number(draftInvoice.grandTotal) || 0) > 0 && orderAdvancePct >= minAdvanceLockPct;
  const effectiveRateLocked = isEstimate
    ? meetsMinAdvanceLock || Boolean(draftInvoice.rateLockOverride)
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

  const splitRows = useMemo(() => normalizeSplitPayments(draftInvoice), [draftInvoice]);

  const recomputeDraft = (
    nextPartial: Partial<Invoice>,
    syncFullPaidIfMatched = false
  ): Invoice => {
    const merged: Invoice = {
      ...draftInvoice,
      ...nextPartial,
    };
    const items = merged.items.map(recalculateItem);
    const oldExchange = calculateOldExchange(merged.oldExchange);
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
        : normalizeSplitPayments(merged);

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
    const overrideOn = Boolean(merged.rateLockOverride);
    const nextIsRateLocked = isOrderMode ? meetsMinLock || overrideOn : merged.isRateLocked;

    return {
      ...merged,
      items,
      oldExchange,
      discount: Number(merged.discount) || 0,
      splitPayments: nextSplits,
      paymentMode: nextPaymentMode,
      amountPaid: finalPaid,
      ...(isOrderMode
        ? {
            isRateLocked: nextIsRateLocked,
            rateLocked: nextIsRateLocked,
            advancePctAtBooking: computedAdvPct,
            rateLockedBy: overrideOn
              ? merged.rateLockedBy || currentUserName || 'Staff'
              : undefined,
          }
        : {}),
      ...totals,
    };
  };

  const handleBillModeChange = (mode: BillMode) => {
    const patch: Partial<Invoice> = {
      billMode: mode,
      billType: mode,
    };
    if (mode === 'ORDER') {
      patch.rateLockedDate = draftInvoice.date || new Date().toISOString().slice(0, 10);
      if (!isEditing && draftInvoice.invoiceNumber.startsWith('INV-')) {
        patch.invoiceNumber = draftInvoice.invoiceNumber.replace(/^INV-/, 'ORD-');
      }
      if (!draftInvoice.expectedDeliveryDate) {
        const d = new Date();
        d.setDate(d.getDate() + 10);
        patch.expectedDeliveryDate = d.toISOString().slice(0, 10);
      }
    } else {
      if (!isEditing && !draftInvoice.convertedFromOrderNo && draftInvoice.invoiceNumber.startsWith('ORD-')) {
        patch.invoiceNumber = draftInvoice.invoiceNumber.replace(/^ORD-/, 'INV-');
      }
    }
    onChangeDraft(recomputeDraft(patch, true));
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

  const handleOldExchangeChange = (
    field: 'grossWeight' | 'purityPercent' | 'ratePerGm',
    value: number
  ) => {
    const nextExchange = calculateOldExchange({
      ...draftInvoice.oldExchange,
      [field]: Number(value) || 0,
    });
    onChangeDraft(recomputeDraft({ oldExchange: nextExchange }, true));
  };

  const handleSetFullPaid = () => {
    const primaryMode: SinglePaymentMode = splitRows[0]?.mode || 'Cash';
    const remainingForToday = round2(
      Math.max(0, (Number(draftInvoice.grandTotal) || 0) - carriedForwardAdvance)
    );
    const nextSplits: SplitPaymentRow[] = [
      {
        id: splitRows[0]?.id || 'split-1',
        mode: primaryMode,
        amount: remainingForToday,
      },
    ];
    onChangeDraft(recomputeDraft({ splitPayments: nextSplits }));
  };

  const handleSplitRowChange = (
    idx: number,
    patch: Partial<Pick<SplitPaymentRow, 'mode' | 'amount'>>
  ) => {
    const nextSplits = splitRows.map((row, i) =>
      i === idx
        ? {
            ...row,
            ...patch,
            amount:
              patch.amount !== undefined ? Math.max(0, round2(Number(patch.amount) || 0)) : row.amount,
          }
        : row
    );
    onChangeDraft(recomputeDraft({ splitPayments: nextSplits }));
  };

  const handleAddSplitRow = () => {
    const usedModes = new Set(splitRows.map((r) => r.mode));
    const nextMode =
      SINGLE_PAYMENT_MODES.find((m) => !usedModes.has(m)) || SINGLE_PAYMENT_MODES[0];
    const remaining = Math.max(0, round2((Number(draftInvoice.grandTotal) || 0) - (Number(draftInvoice.amountPaid) || 0)));
    const nextSplits: SplitPaymentRow[] = [
      ...splitRows,
      {
        id: `split-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        mode: nextMode,
        amount: remaining,
      },
    ];
    onChangeDraft(recomputeDraft({ splitPayments: nextSplits }));
  };

  const handleRemoveSplitRow = (idx: number) => {
    if (splitRows.length <= 1) {
      handleSplitRowChange(0, { amount: 0 });
      return;
    }
    const nextSplits = splitRows.filter((_, i) => i !== idx);
    onChangeDraft(recomputeDraft({ splitPayments: nextSplits }));
  };

  const handleFillBalanceIntoSplit = (idx: number) => {
    const othersSum = splitRows.reduce(
      (sum, r, i) => (i === idx ? sum : sum + (Number(r.amount) || 0)),
      0
    );
    const fillAmount = Math.max(0, round2((Number(draftInvoice.grandTotal) || 0) - othersSum));
    handleSplitRowChange(idx, { amount: fillAmount });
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
    if (!validateBeforeAction()) return;
    const finalized = recomputeDraft({});
    onChangeDraft(finalized);
    await onSaveBill(finalized);
  };

  const handleSaveAndPrint = async () => {
    if (!validateBeforeAction()) return;
    const finalized = recomputeDraft({});
    onChangeDraft(finalized);
    await onSaveBill(finalized);
    onOpenPrintPreview(finalized, settings.defaultPrintSize);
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
    <div className="space-y-6">
      {/* Top Counter Header with explicit + Create New Blank Bill */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#0B132B]">
            {isEditing
              ? `Invoice ${draftInvoice.invoiceNumber}`
              : `Billing Counter · ${draftInvoice.invoiceNumber}`}
          </h1>
          <p className="text-xs text-slate-600">
            Bills stay loaded on screen after saving so you can print, download PDF, or share on WhatsApp.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className="inline-flex h-[42px] items-center rounded-lg border border-[#E8DFD1] bg-white p-1"
            title="Voice input language"
          >
            <Mic className="mx-1.5 h-3.5 w-3.5 text-[#B8860B]" />
            <button
              type="button"
              onClick={() => setVoiceLang('en-IN')}
              className={`rounded-md px-2.5 py-1 text-xs font-bold transition-colors ${
                voiceLang === 'en-IN'
                  ? 'bg-[#0B132B] text-[#F5E6C4]'
                  : 'text-slate-600 hover:bg-[#FAF7F2]'
              }`}
            >
              EN
            </button>
            <button
              type="button"
              onClick={() => setVoiceLang('bn-IN')}
              className={`rounded-md px-2.5 py-1 text-xs font-bold transition-colors ${
                voiceLang === 'bn-IN'
                  ? 'bg-[#0B132B] text-[#F5E6C4]'
                  : 'text-slate-600 hover:bg-[#FAF7F2]'
              }`}
            >
              বাংলা
            </button>
          </div>

          {canLogCashOutflow && onOpenCashOutflow && (
            <button
              type="button"
              onClick={onOpenCashOutflow}
              className="btn-secondary inline-flex min-h-[42px] items-center gap-1.5 whitespace-nowrap px-3.5 py-2 text-xs font-bold text-[#785106] sm:text-sm"
            >
              <Wallet className="h-4 w-4 text-[#B8860B]" />
              + Cash Outflow
            </button>
          )}

          <button
            type="button"
            onClick={() => handleOpenSizeChartForRow(0)}
            className="btn-secondary inline-flex min-h-[42px] items-center gap-1.5 whitespace-nowrap px-3.5 py-2 text-xs font-bold sm:text-sm"
          >
            <Ruler className="h-4 w-4 text-[#B8860B]" />
            Size Chart
          </button>

          <button
            type="button"
            onClick={onResetDraft}
            className="btn-secondary inline-flex min-h-[42px] items-center gap-1.5 whitespace-nowrap px-4 py-2 text-xs font-bold sm:text-sm"
          >
            + Create New Blank Bill
          </button>
        </div>
      </div>

      {/* Voice Typing Restricted-Iframe Banner */}
      {iframeMicBannerOpen && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#D4AF37]/70 bg-[#FEF9EC] px-4 py-3 text-xs text-[#785106] shadow-xs"
        >
          <div className="flex items-center gap-2.5">
            <Mic className="h-4 w-4 shrink-0 text-[#B8860B]" />
            <span>
              <strong>Voice Typing Needs Full Browser Tab:</strong> Embedded preview iframes restrict microphone access. Open in a standalone tab for smooth English &amp; Bengali voice billing.
            </span>
          </div>
          <div className="flex items-center gap-2">
            <a
              href={typeof window !== 'undefined' ? window.location.href : '#'}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-gold inline-flex min-h-[36px] items-center gap-1.5 whitespace-nowrap px-3.5 py-1.5 text-xs font-bold"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Open Full Browser Tab for Voice Typing
            </a>
            <button
              type="button"
              onClick={dismissIframeMicBanner}
              aria-label="Dismiss voice typing notice"
              className="btn-secondary inline-flex h-9 w-9 items-center justify-center"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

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

      {/* Top Quick Bar */}
      <section className="luxury-card rounded-2xl p-5 sm:p-6">
        <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
          {/* Bill Mode Toggle — 3 Distinct Indian Showroom Modes */}
          <div className="flex flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-slate-500">Bill Type</span>
              {isEstimate &&
                (effectiveRateLocked ? (
                  <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700">
                    <Lock className="h-3.5 w-3.5" />
                    {draftInvoice.rateLockOverride && !meetsMinAdvanceLock
                      ? `Rate Locked (Override by ${draftInvoice.rateLockedBy || currentUserName})`
                      : `Rate Locked @ Booking Rate (${orderAdvancePct.toFixed(0)}% Adv)`}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-xs font-bold text-red-700">
                    <Unlock className="h-3.5 w-3.5" />
                    Rate NOT Locked ({orderAdvancePct.toFixed(0)}% &lt; {minAdvanceLockPct}% Min)
                  </span>
                ))}
            </div>
            <div className="inline-flex flex-wrap gap-1.5 rounded-xl border border-[#E8DFD1] bg-[#FAF7F2] p-1">
              {(
                [
                  { id: 'ORDER', label: 'ADVANCE ORDER (Rate Lock)' },
                  { id: 'CASH_MEMO', label: 'CASH MEMO (Non-GST)' },
                  { id: 'TAX_INVOICE', label: 'TAX INVOICE (GST 3%)' },
                ] as const
              ).map((mode) => {
                const active =
                  mode.id === 'ORDER'
                    ? isAdvanceOrderInvoice(draftInvoice)
                    : draftInvoice.billMode === mode.id;
                return (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => handleBillModeChange(mode.id)}
                    className={`min-h-[42px] whitespace-nowrap rounded-lg px-3.5 py-2 text-xs font-bold tracking-wide transition-all sm:text-[13px] ${
                      active
                        ? 'bg-[#0B132B] text-[#F5E6C4] shadow-xs'
                        : 'text-[#0B132B]/70 hover:bg-white hover:text-[#0B132B]'
                    }`}
                  >
                    {mode.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Invoice No & Date + Expected Delivery (Order) + Bhori Helper + Saved Rates */}
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                {isEstimate ? 'Order Number' : 'Invoice Number'}
              </label>
              <input
                type="text"
                value={draftInvoice.invoiceNumber}
                onChange={(e) =>
                  onChangeDraft({ ...draftInvoice, invoiceNumber: e.target.value })
                }
                className="h-11 w-40 rounded-lg border border-[#E8DFD1] bg-white px-3 font-mono text-sm font-bold text-[#0B132B] focus:border-[#D4AF37] focus:ring-2 focus:ring-[#D4AF37]/20 focus:outline-none"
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
        </div>

        {/* Advance Order Rate Locked Status Strip */}
        {isEstimate && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#D4AF37]/70 bg-[#FEF9EC] px-4 py-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-2 text-[#785106]">
              <Lock className="h-4 w-4 text-[#B8860B]" />
              <strong className="text-[#0B132B]">Locked @ Today&apos;s Rate:</strong>
              <span>
                Booking gold rate is locked for this order (22K ₹
                {settings.defaultGold22kRate.toLocaleString('en-IN')}/g · 18K ₹
                {settings.defaultGold18kRate.toLocaleString('en-IN')}/g). Print produces an{' '}
                <strong>ORDER BOOKING &amp; ADVANCE RECEIPT</strong>.
              </span>
            </div>
            {draftInvoice.expectedDeliveryDate && (
              <span className="font-mono font-bold text-[#0B132B]">
                Delivery: {draftInvoice.expectedDeliveryDate}
              </span>
            )}
          </div>
        )}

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
            <label className="mb-1 flex items-center justify-between text-xs font-semibold text-slate-600">
              <span>Customer Name</span>
              {listeningKey === 'customer-name' && (
                <span className="animate-pulse text-[11px] font-bold text-red-600">
                  Listening ({voiceLang === 'bn-IN' ? 'বাংলা' : 'EN'})...
                </span>
              )}
            </label>
            <div className="relative flex items-center">
              <input
                type="text"
                placeholder="Enter full name or tap mic"
                value={draftInvoice.customerName}
                onChange={(e) =>
                  onChangeDraft({ ...draftInvoice, customerName: e.target.value })
                }
                className={`h-11 w-full rounded-lg border bg-white pl-3 pr-10 text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none ${
                  listeningKey === 'customer-name'
                    ? 'border-red-500 ring-2 ring-red-500/20'
                    : 'border-slate-300 focus:border-amber-600 focus:ring-2 focus:ring-amber-600/20'
                }`}
              />
              <button
                type="button"
                onClick={() =>
                  toggleVoiceInput('customer-name', (spokenText) =>
                    onChangeDraft({ ...draftInvoice, customerName: spokenText })
                  )
                }
                title={
                  listeningKey === 'customer-name'
                    ? 'Stop voice input'
                    : `Speak Customer Name (${voiceLangLabel})`
                }
                className={`absolute right-1.5 inline-flex h-8 w-8 items-center justify-center rounded-md transition-colors ${
                  listeningKey === 'customer-name'
                    ? 'animate-pulse bg-red-100 text-red-600 ring-1 ring-red-400'
                    : 'text-slate-400 hover:bg-[#FEF9EC] hover:text-[#B8860B]'
                }`}
              >
                {listeningKey === 'customer-name' ? (
                  <MicOff className="h-4 w-4" />
                ) : (
                  <Mic className="h-4 w-4" />
                )}
              </button>
            </div>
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
                  placeholder="12-digit Aadhaar"
                  value={draftInvoice.customerAadhaar || ''}
                  onChange={(e) =>
                    onChangeDraft({ ...draftInvoice, customerAadhaar: e.target.value })
                  }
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
            <h2 className="font-display text-lg font-bold text-[#0B132B]">
              Jewellery Items ({draftInvoice.items.length})
            </h2>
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

        {/* Smart "Search by Tag or Scale Weight" Ready Stock Picker */}
        <div className="border-b border-[#E8DFD1] bg-[#FAF7F2]/80 px-5 py-3.5">
          <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-center gap-2">
              <Tag className="h-4 w-4 shrink-0 text-[#B8860B]" />
              <span className="text-xs font-bold text-[#0B132B]">
                Pick from Ready Stock (Search by Tag, Design, or Exact Scale Weight)
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-lg border border-[#E8DFD1] bg-white p-0.5">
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
                    className={`rounded-md px-2.5 py-1 text-[11px] font-bold transition-colors ${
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
                        isListening={listeningKey === `item-name-${idx}`}
                        onToggleVoice={() =>
                          toggleVoiceInput(`item-name-${idx}`, (spokenText) =>
                            handleItemChange(idx, 'itemName', spokenText)
                          )
                        }
                        voiceLangLabel={voiceLangLabel}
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
                    </div>
                  </td>

                  <td className="px-2 py-2.5">
                    {(() => {
                      const huidLen = (item.huidCode || '').length;
                      const isValidHuid = /^[A-Z0-9]{6}$/.test(item.huidCode || '');
                      const isPartialHuid = huidLen > 0 && huidLen < 6;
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
                                : isPartialHuid
                                  ? 'border-amber-500 bg-amber-50/70 text-amber-950 focus:border-amber-600'
                                  : 'border-slate-300 bg-white focus:border-amber-600'
                            }`}
                          />
                          {isPartialHuid && (
                            <span className="mt-0.5 block text-center font-mono text-[10px] font-bold text-amber-700">
                              {huidLen}/6
                            </span>
                          )}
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
                    <div className="flex h-9 items-center justify-end rounded-md border border-[#D4AF37]/60 bg-[#FEF9EC] px-2.5 font-mono text-sm font-extrabold text-[#785106] tabular-nums">
                      {round3(Number(item.netWeight) || 0).toFixed(3)}g
                    </div>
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
                    isListening={listeningKey === `item-name-${idx}`}
                    onToggleVoice={() =>
                      toggleVoiceInput(`item-name-${idx}`, (spokenText) =>
                        handleItemChange(idx, 'itemName', spokenText)
                      )
                    }
                    voiceLangLabel={voiceLangLabel}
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
                    <label className="mb-1 block text-xs font-semibold text-[#5C5346]">
                      BIS HUID (6-char)
                    </label>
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
                          : isPartialHuid
                            ? 'border-amber-500 bg-amber-50/70 text-amber-950'
                            : 'border-[#D6C7B2] bg-white text-[#0B132B]'
                      }`}
                    />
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

                <div className="flex items-center justify-between rounded-xl border border-[#D4AF37]/60 bg-[#FEF9EC] px-3.5 py-2.5">
                  <span className="text-xs font-bold text-[#785106]">Auto Net Weight</span>
                  <span className="font-mono text-base font-extrabold text-[#785106] tabular-nums">
                    {round3(Number(item.netWeight) || 0).toFixed(3)} g
                  </span>
                </div>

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

      {/* Bottom Calculation & Payment Panel */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Old Gold Exchange + Discount + Payment */}
        <div className="luxury-card space-y-5 rounded-2xl p-5 sm:p-6 lg:col-span-7">
          <div>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-lg font-bold text-[#0B132B]">
                Old Gold / Silver Exchange Sub-Calculator
              </h3>
              <span className="font-mono text-xs font-bold text-[#B8860B] tabular-nums">
                Exchange Deduction: -{formatINR(draftInvoice.oldExchange.exchangeValue)}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Old Gold Gross Wt (gm)
                </label>
                <NumericInput
                  value={draftInvoice.oldExchange.grossWeight}
                  decimals={3}
                  placeholder="0.000"
                  onChangeValue={(num) => handleOldExchangeChange('grossWeight', round3(num))}
                  className="h-10 w-full rounded-lg border border-[#E8DFD1] px-3 font-mono text-sm tabular-nums focus:border-[#D4AF37] focus:outline-none"
                />
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between gap-1">
                  <label className="text-xs font-semibold text-slate-600">
                    Purity / Tunch (%)
                  </label>
                  <div className="flex items-center gap-1">
                    {[91.6, 85, 75].map((pct) => (
                      <button
                        key={pct}
                        type="button"
                        onClick={() => handleOldExchangeChange('purityPercent', pct)}
                        className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold transition-colors ${
                          Math.abs((Number(draftInvoice.oldExchange.purityPercent) || 0) - pct) < 0.1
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
                  value={draftInvoice.oldExchange.purityPercent}
                  max={100}
                  placeholder="91.6"
                  onChangeValue={(num) => handleOldExchangeChange('purityPercent', num)}
                  className="h-10 w-full rounded-lg border border-[#E8DFD1] px-3 font-mono text-sm tabular-nums focus:border-[#D4AF37] focus:outline-none"
                />
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between gap-1">
                  <label className="text-xs font-semibold text-slate-600">
                    Rate (₹/gm)
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      handleOldExchangeChange('ratePerGm', settings.defaultGold22kRate || 0)
                    }
                    className="text-[10px] font-bold text-[#B8860B] hover:underline"
                  >
                    Use 22K Rate
                  </button>
                </div>
                <NumericInput
                  value={draftInvoice.oldExchange.ratePerGm}
                  placeholder="0"
                  onChangeValue={(num) => handleOldExchangeChange('ratePerGm', num)}
                  className="h-10 w-full rounded-lg border border-[#E8DFD1] px-3 font-mono text-sm tabular-nums focus:border-[#D4AF37] focus:outline-none"
                />
              </div>
            </div>
            {draftInvoice.oldExchange.grossWeight > 0 && (
              <p className="mt-1.5 font-mono text-xs text-slate-500 tabular-nums">
                Formula: {round3(draftInvoice.oldExchange.grossWeight).toFixed(3)}g × (
                {draftInvoice.oldExchange.purityPercent}% / 100) = Fine{' '}
                {round3(
                  draftInvoice.oldExchange.grossWeight *
                    (draftInvoice.oldExchange.purityPercent / 100)
                ).toFixed(3)}
                g × ₹{draftInvoice.oldExchange.ratePerGm}/gm ={' '}
                <strong className="text-[#0B132B]">
                  {formatINR(draftInvoice.oldExchange.exchangeValue)}
                </strong>
              </p>
            )}
          </div>

          <hr className="border-[#E8DFD1]" />

          {/* Multi-Mode Split Payment Builder */}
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

            {/* Split Payment Builder Box */}
            <div className="rounded-xl border border-[#D4AF37]/50 bg-[#FDFBF7] p-3.5">
              <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-[#785106]">
                    Split Payment Builder (Cash · UPI · Bank Transfer · Card)
                  </h4>
                  <p className="text-[11px] text-slate-500">
                    Combine multiple payment modes in one bill — logged separately in Daily Galla.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleSetFullPaid}
                    className="whitespace-nowrap rounded-md border border-[#E8DFD1] bg-white px-2.5 py-1 text-[11px] font-bold text-[#785106] transition-colors hover:border-[#D4AF37] hover:bg-[#FEF9EC]"
                  >
                    Mark Full Paid
                  </button>
                  <button
                    type="button"
                    onClick={handleAddSplitRow}
                    className="btn-navy inline-flex items-center gap-1 whitespace-nowrap rounded-md px-2.5 py-1 text-[11px] font-bold"
                  >
                    <Plus className="h-3 w-3 text-[#D4AF37]" />
                    Add Payment Mode
                  </button>
                </div>
              </div>

              {/* Conditional Advance Order Rate-Lock Rule + Salesperson Override */}
              {isEstimate && (
                <div
                  className={`mb-3 rounded-xl border px-3.5 py-3 text-xs ${
                    effectiveRateLocked
                      ? 'border-emerald-200 bg-emerald-50/80 text-emerald-950'
                      : 'border-amber-300 bg-amber-50 text-amber-950'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2.5">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-1.5 font-bold">
                        {effectiveRateLocked ? (
                          <Lock className="h-3.5 w-3.5 text-emerald-700" />
                        ) : (
                          <Unlock className="h-3.5 w-3.5 text-amber-700" />
                        )}
                        {effectiveRateLocked
                          ? draftInvoice.rateLockOverride && !meetsMinAdvanceLock
                            ? `Rate Locked via Staff Override (Locked by ${draftInvoice.rateLockedBy || currentUserName})`
                            : `Rate Locked @ Today's Booking Rate`
                          : `Rate NOT Locked (Advance below required ${minAdvanceLockPct}% — Prevailing Delivery Date Rate Applies)`}
                      </div>
                      <div className="text-[11px] opacity-85 tabular-nums">
                        Advance Paid: <strong>{formatINR(draftInvoice.amountPaid)}</strong> of{' '}
                        <strong>{formatINR(draftInvoice.grandTotal)}</strong> (
                        <strong>{orderAdvancePct.toFixed(1)}%</strong> · Policy min:{' '}
                        <strong>{minAdvanceLockPct}%</strong>)
                      </div>
                    </div>

                    {!meetsMinAdvanceLock && (
                      <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-[#D4AF37]/70 bg-white px-3 py-1.5 text-[11px] font-bold text-[#0B132B]">
                        <input
                          type="checkbox"
                          checked={Boolean(draftInvoice.rateLockOverride)}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            onChangeDraft(
                              recomputeDraft({
                                rateLockOverride: checked,
                                rateLockedBy: checked ? currentUserName : undefined,
                              })
                            );
                          }}
                          className="h-3.5 w-3.5 accent-[#B8860B]"
                        />
                        <span>Salesperson / Owner Rate-Lock Override</span>
                      </label>
                    )}
                  </div>
                </div>
              )}

              {/* Income Tax Section 269ST Cash Limit (>= ₹2,00,000) Warning Banner */}
              {triggersSec269ST && (
                <div
                  role="alert"
                  className="mb-3 flex items-start gap-2.5 rounded-xl border-2 border-red-400 bg-red-50 px-3.5 py-3 text-xs text-red-950"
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
                      <strong>UPI, Bank Transfer, or Card</strong> below.
                    </p>
                  </div>
                </div>
              )}

              <div className="space-y-2">
                {splitRows.map((row, idx) => (
                  <div
                    key={row.id}
                    className="flex flex-wrap items-center gap-2 rounded-lg border border-[#E8DFD1] bg-white p-2 sm:flex-nowrap"
                  >
                    <select
                      value={row.mode}
                      onChange={(e) =>
                        handleSplitRowChange(idx, {
                          mode: e.target.value as SinglePaymentMode,
                        })
                      }
                      className="h-9 w-full rounded-md border border-[#E8DFD1] bg-[#FAF7F2] px-2.5 text-xs font-bold text-[#0B132B] focus:border-[#D4AF37] focus:outline-none sm:w-40"
                    >
                      {SINGLE_PAYMENT_MODES.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>

                    <div className="relative flex-1">
                      <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 font-mono text-xs font-bold text-slate-400">
                        ₹
                      </span>
                      <NumericInput
                        value={row.amount}
                        placeholder="0"
                        onChangeValue={(num) => handleSplitRowChange(idx, { amount: num })}
                        className="h-9 w-full rounded-md border border-[#E8DFD1] bg-white pl-6 pr-2.5 text-right font-mono text-sm font-bold text-[#0B132B] tabular-nums focus:border-[#D4AF37] focus:outline-none"
                      />
                    </div>

                    {draftInvoice.balanceDue > 0 && (
                      <button
                        type="button"
                        onClick={() => handleFillBalanceIntoSplit(idx)}
                        title="Fill remaining balance into this mode"
                        className="h-9 shrink-0 whitespace-nowrap rounded-md border border-[#D4AF37]/60 bg-[#FEF9EC] px-2.5 text-[11px] font-bold text-[#785106] hover:bg-[#FAF0D1]"
                      >
                        Fill Bal
                      </button>
                    )}

                    {splitRows.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleRemoveSplitRow(idx)}
                        aria-label="Remove payment mode"
                        className="btn-danger-soft inline-flex h-9 w-9 shrink-0 items-center justify-center"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Balance Due Row & Payment Ledger Trigger */}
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
        </div>

        {/* Right: Transparent Summary Card */}
        <div className="luxury-card flex flex-col justify-between rounded-2xl p-5 sm:p-6 lg:col-span-5">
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
                <div className="flex justify-between border-t border-[#E8DFD1]/60 pt-1.5 font-semibold text-[#B8860B]">
                  <dt>Less: Old Gold Exchange Credit</dt>
                  <dd className="font-mono tabular-nums">
                    -{formatINR(draftInvoice.oldExchange.exchangeValue)}
                  </dd>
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
                      onClick={() => {
                        const baseTotal =
                          draftInvoice.grandTotal + (Number(draftInvoice.discount) || 0);
                        const remainder = baseTotal % 100;
                        if (remainder > 0) {
                          onChangeDraft(recomputeDraft({ discount: remainder }, true));
                        }
                      }}
                      className="rounded border border-[#D4AF37]/60 bg-white px-2 py-0.5 text-[10px] font-bold text-[#785106] hover:bg-[#FAF0D1]"
                    >
                      Round ₹100
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const baseTotal =
                          draftInvoice.grandTotal + (Number(draftInvoice.discount) || 0);
                        const remainder = baseTotal % 500;
                        if (remainder > 0) {
                          onChangeDraft(recomputeDraft({ discount: remainder }, true));
                        }
                      }}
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
          </div>
        </div>
      </section>

      {/* Validation Message */}
      {validationError && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm font-medium text-red-800">
          {validationError}
        </div>
      )}

      {/* Action Buttons Bar */}
      <section className="luxury-card flex flex-wrap items-center justify-between gap-3 rounded-2xl p-5">
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleSaveAndPrint}
            disabled={saving}
            className="btn-gold inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap px-5 py-2.5 text-sm font-bold disabled:opacity-60"
          >
            <Printer className="h-4 w-4" />
            {saving ? 'Saving...' : 'Save & Print'}
          </button>

          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="btn-navy inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap px-4 py-2.5 text-sm font-bold disabled:opacity-60"
          >
            {isEditing ? <Check className="h-4 w-4 text-[#D4AF37]" /> : <Save className="h-4 w-4 text-[#D4AF37]" />}
            {saving
              ? 'Saving...'
              : isEditing
                ? 'Update Invoice'
                : 'Save Bill'}
          </button>

          <button
            type="button"
            onClick={onResetDraft}
            className="btn-secondary inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap px-4 py-2.5 text-sm font-semibold"
          >
            <RotateCcw className="h-4 w-4 text-[#B8860B]" />
            New Blank Bill
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => onOpenPaymentLedger(draftInvoice)}
            className="btn-secondary inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap px-4 py-2.5 text-sm font-bold"
          >
            <History className="h-4 w-4 text-[#B8860B]" />
            Payment History
          </button>

          <button
            type="button"
            onClick={() => handleOpenModalPreview('A5')}
            className="btn-secondary inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap px-4 py-2.5 text-sm font-bold"
          >
            <FileDown className="h-4 w-4 text-[#B8860B]" />
            A4 Half Print
          </button>

          <button
            type="button"
            onClick={() => handleOpenModalPreview('A4')}
            className="btn-secondary inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap px-4 py-2.5 text-sm font-bold"
          >
            <Eye className="h-4 w-4 text-[#B8860B]" />
            A4 Full Print
          </button>

          <button
            type="button"
            onClick={handleSharePdfOnWhatsApp}
            disabled={sharingPdf}
            className="inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap rounded-[10px] bg-emerald-700 px-4 py-2.5 text-sm font-bold text-white transition-all hover:-translate-y-0.5 hover:bg-emerald-800 disabled:opacity-60"
          >
            <MessageCircle className="h-4 w-4" />
            {sharingPdf ? 'Opening...' : 'WhatsApp'}
          </button>
        </div>
      </section>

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
            {saving ? 'Saving...' : 'Save & Print'}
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
    </div>
  );
};
