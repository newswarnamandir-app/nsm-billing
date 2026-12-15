import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Receipt,
  RotateCcw,
  Trash2,
  UserMinus,
  Wallet,
  X,
} from 'lucide-react';
import {
  CashOutflowCategory,
  CashOutflowEntry,
  Invoice,
  SinglePaymentMode,
} from '../types';
import {
  formatDateDisplay,
  formatINR,
  getTodayIST,
  isAdvanceOrderInvoice,
  isConvertedOrderInvoice,
  SINGLE_PAYMENT_MODES,
} from '../utils/calculations';

interface CashOutflowModalProps {
  open: boolean;
  onClose: () => void;
  bills: Invoice[];
  cashOutflows: CashOutflowEntry[];
  recordedBy: string;
  isAdmin: boolean;
  onSaveOutflow: (
    entry: CashOutflowEntry,
    cancelOrderInvoiceNo?: string
  ) => Promise<void>;
  onDeleteOutflow?: (id: string) => Promise<void>;
}

const CATEGORY_OPTIONS: Array<{
  id: CashOutflowCategory;
  label: string;
  bengali: string;
  icon: React.ComponentType<{ className?: string }>;
  placeholder: string;
}> = [
  {
    id: 'SHOP_EXPENSE',
    label: 'Shop Expense',
    bengali: 'Dokan Khoroch (Tea, Electricity, Rent, Staff)',
    icon: Receipt,
    placeholder: 'e.g. Electric bill, Karigor tea/snacks, Packaging boxes...',
  },
  {
    id: 'OWNER_DRAWING',
    label: 'Owner Withdrawal',
    bengali: 'Personal Drawings (Malik Tola)',
    icon: UserMinus,
    placeholder: 'e.g. Home expense withdrawal, Personal bank transfer...',
  },
  {
    id: 'ORDER_REFUND',
    label: 'Order Cancel Refund',
    bengali: 'Advance Return & Auto-Cancel Order',
    icon: RotateCcw,
    placeholder: 'e.g. Advance refunded for cancelled order...',
  },
];

export function getOutflowCategoryLabel(cat: CashOutflowCategory): string {
  switch (cat) {
    case 'SHOP_EXPENSE':
      return 'Shop Expense (Dokan Khoroch)';
    case 'OWNER_DRAWING':
      return 'Owner Withdrawal (Drawings)';
    case 'ORDER_REFUND':
      return 'Order Cancel Refund';
  }
}

export const CashOutflowModal: React.FC<CashOutflowModalProps> = ({
  open,
  onClose,
  bills,
  cashOutflows,
  recordedBy,
  isAdmin,
  onSaveOutflow,
  onDeleteOutflow,
}) => {
  const todayIso = getTodayIST();
  const [date, setDate] = useState(todayIso);
  const [category, setCategory] = useState<CashOutflowCategory>('SHOP_EXPENSE');
  const [amount, setAmount] = useState('');
  const [paymentMode, setPaymentMode] = useState<SinglePaymentMode>('Cash');
  const [description, setDescription] = useState('');
  const [selectedOrderNo, setSelectedOrderNo] = useState('');
  const [cancelLinkedOrder, setCancelLinkedOrder] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const refundableBills = useMemo(() => {
    return bills
      .filter(
        (b) =>
          b.status !== 'CANCELLED' &&
          !isConvertedOrderInvoice(b) &&
          (Number(b.amountPaid) || 0) > 0
      )
      .sort((a, b) => {
        const aOrder = isAdvanceOrderInvoice(a) ? 0 : 1;
        const bOrder = isAdvanceOrderInvoice(b) ? 0 : 1;
        if (aOrder !== bOrder) return aOrder - bOrder;
        return (b.date || '').localeCompare(a.date || '');
      });
  }, [bills]);

  const todaysOutflows = useMemo(() => {
    return cashOutflows
      .filter((e) => e.date === date)
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  }, [cashOutflows, date]);

  const todaysTotalCashOutflow = useMemo(() => {
    return todaysOutflows
      .filter((e) => e.paymentMode === 'Cash')
      .reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
  }, [todaysOutflows]);

  if (!open) return null;

  const activeCategoryMeta =
    CATEGORY_OPTIONS.find((c) => c.id === category) || CATEGORY_OPTIONS[0];

  const handleSelectOrderForRefund = (invNo: string) => {
    setSelectedOrderNo(invNo);
    if (!invNo) return;
    const matched = refundableBills.find((b) => b.invoiceNumber === invNo);
    if (matched) {
      setAmount(String(Math.round(Number(matched.amountPaid) || 0)));
      setDescription(
        `Advance cash refund for cancelled ${isAdvanceOrderInvoice(matched) ? 'Order' : 'Bill'} ${matched.invoiceNumber} (${matched.customerName})`
      );
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const numericAmt = parseFloat(amount) || 0;
    if (numericAmt <= 0) {
      setErrorMsg('Please enter a valid outflow amount greater than ₹0.');
      return;
    }
    if (!description.trim()) {
      setErrorMsg('Please enter a short description or reason.');
      return;
    }

    setErrorMsg(null);
    setSaving(true);
    try {
      const entry: CashOutflowEntry = {
        id: `exp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        date: date || todayIso,
        category,
        amount: Math.round(numericAmt * 100) / 100,
        paymentMode,
        description: description.trim(),
        referenceNo:
          category === 'ORDER_REFUND' && selectedOrderNo ? selectedOrderNo : undefined,
        recordedBy,
        createdAt: new Date().toISOString(),
      };

      const orderToCancel =
        category === 'ORDER_REFUND' && selectedOrderNo && cancelLinkedOrder
          ? selectedOrderNo
          : undefined;

      await onSaveOutflow(entry, orderToCancel);
      setAmount('');
      setDescription('');
      setSelectedOrderNo('');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-[#0B132B]/70 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Log Cash Outflow, Expense or Refund"
    >
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#D4AF37]/60 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#D4AF37]/40 bg-[#0B132B] px-5 py-4 text-white">
          <div className="flex items-center gap-2.5">
            <Wallet className="h-5 w-5 text-[#D4AF37]" />
            <div>
              <h2 className="font-display text-lg font-bold text-[#F5E6C4]">
                Cash Outflow / Khoroch / Refund
              </h2>
              <p className="text-[11px] text-slate-300">
                Deducted automatically from Daily Galla Cashbox &amp; synced to Google Sheet
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-300 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Category Selector */}
            <div>
              <label className="mb-1.5 block text-xs font-bold text-[#0B132B]">
                Outflow Category
              </label>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {CATEGORY_OPTIONS.map((opt) => {
                  const Icon = opt.icon;
                  const active = category === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        setCategory(opt.id);
                        if (opt.id !== 'ORDER_REFUND') {
                          setSelectedOrderNo('');
                        }
                      }}
                      className={`flex flex-col items-start rounded-xl border p-3 text-left transition-all ${
                        active
                          ? 'border-[#B8860B] bg-[#FEF9EC] shadow-xs'
                          : 'border-[#E8DFD1] bg-white hover:bg-[#FAF7F2]'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 text-xs font-bold text-[#0B132B]">
                        <Icon className="h-4 w-4 text-[#B8860B]" />
                        {opt.label}
                      </div>
                      <span className="mt-1 text-[10px] leading-snug text-[#6E6354]">
                        {opt.bengali}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Optional Order Selection for ORDER_REFUND */}
            {category === 'ORDER_REFUND' && (
              <div className="space-y-2.5 rounded-xl border border-amber-300 bg-amber-50/70 p-3.5">
                <div>
                  <label className="mb-1 block text-xs font-bold text-amber-950">
                    Link Active Order / Bill to Cancel &amp; Refund (Optional)
                  </label>
                  <select
                    value={selectedOrderNo}
                    onChange={(e) => handleSelectOrderForRefund(e.target.value)}
                    className="h-10 w-full rounded-lg border border-amber-300 bg-white px-3 text-xs font-semibold text-[#0B132B] focus:border-[#B8860B] focus:outline-none"
                  >
                    <option value="">-- Manual Refund (Do not cancel any order) --</option>
                    {refundableBills.map((b) => (
                      <option key={b.id} value={b.invoiceNumber}>
                        {b.invoiceNumber} · {b.customerName} · Paid {formatINR(b.amountPaid, false)}{' '}
                        {isAdvanceOrderInvoice(b) ? '[ORDER]' : `[${b.billMode}]`}
                      </option>
                    ))}
                  </select>
                </div>

                {selectedOrderNo && (
                  <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-amber-950">
                    <input
                      type="checkbox"
                      checked={cancelLinkedOrder}
                      onChange={(e) => setCancelLinkedOrder(e.target.checked)}
                      className="h-3.5 w-3.5 accent-[#B8860B]"
                    />
                    <span>
                      Mark <strong>{selectedOrderNo}</strong> as{' '}
                      <strong className="text-red-700">CANCELLED</strong> &amp; restore any tagged
                      stock back to Available
                    </span>
                  </label>
                )}
              </div>
            )}

            {/* Date, Amount, Payment Mode */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#4A433B]">Date</label>
                <input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="h-10 w-full rounded-lg border border-[#E8DFD1] bg-white px-3 font-mono text-xs font-semibold text-[#0B132B] focus:border-[#D4AF37] focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                  Amount Paid Out (₹) *
                </label>
                <div className="relative">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-xs font-bold text-[#B8860B]">
                    ₹
                  </span>
                  <input
                    type="number"
                    min="1"
                    step="any"
                    required
                    placeholder="0"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    className="h-10 w-full rounded-lg border border-[#E8DFD1] bg-white pl-7 pr-3 font-mono text-sm font-bold text-[#0B132B] tabular-nums focus:border-[#D4AF37] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                  Paid From Mode
                </label>
                <select
                  value={paymentMode}
                  onChange={(e) => setPaymentMode(e.target.value as SinglePaymentMode)}
                  className="h-10 w-full rounded-lg border border-[#E8DFD1] bg-white px-3 text-xs font-bold text-[#0B132B] focus:border-[#D4AF37] focus:outline-none"
                >
                  {SINGLE_PAYMENT_MODES.map((m) => (
                    <option key={m} value={m}>
                      {m === 'Cash' ? 'Cash (Deduct from Galla)' : m}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Description */}
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                Particulars / Description *
              </label>
              <input
                type="text"
                required
                placeholder={activeCategoryMeta.placeholder}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="h-10 w-full rounded-lg border border-[#E8DFD1] bg-white px-3 text-xs text-[#0B132B] focus:border-[#D4AF37] focus:outline-none"
              />
            </div>

            {errorMsg && (
              <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
                <AlertCircle className="h-4 w-4 shrink-0" />
                {errorMsg}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="btn-secondary h-10 px-4 text-xs font-bold"
              >
                Close
              </button>
              <button
                type="submit"
                disabled={saving}
                className="btn-gold inline-flex h-10 items-center gap-1.5 px-5 text-xs font-bold disabled:opacity-60"
              >
                <CheckCircle2 className="h-4 w-4" />
                {saving ? 'Saving...' : 'Save Cash Outflow'}
              </button>
            </div>
          </form>

          {/* Logged Outflows for Selected Date */}
          <div className="border-t border-[#E8DFD1] pt-4">
            <div className="mb-2.5 flex items-center justify-between">
              <div className="text-xs font-bold text-[#0B132B]">
                Outflows on {formatDateDisplay(date)} ({todaysOutflows.length})
              </div>
              <div className="font-mono text-xs font-bold text-red-700 tabular-nums">
                Cash Outflow: -{formatINR(todaysTotalCashOutflow, false)}
              </div>
            </div>

            {todaysOutflows.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#E8DFD1] bg-[#FAF7F2] px-4 py-4 text-center text-xs text-[#6E6354]">
                No shop expenses, owner drawings, or order refunds recorded on {formatDateDisplay(date)}.
              </div>
            ) : (
              <div className="max-h-48 divide-y divide-[#E8DFD1] overflow-y-auto rounded-xl border border-[#E8DFD1] bg-[#FAF7F2]/50">
                {todaysOutflows.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-[#0B132B]">{item.description}</div>
                      <div className="mt-0.5 text-[11px] text-[#6E6354]">
                        {getOutflowCategoryLabel(item.category)} · {item.paymentMode} · By{' '}
                        {item.recordedBy}
                        {item.referenceNo ? ` · Ref: ${item.referenceNo}` : ''}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="font-mono font-bold text-red-700 tabular-nums">
                        -{formatINR(item.amount, false)}
                      </span>
                      {isAdmin && onDeleteOutflow && (
                        <button
                          type="button"
                          onClick={() => onDeleteOutflow(item.id)}
                          title="Delete outflow entry"
                          className="btn-danger-soft inline-flex h-7 w-7 items-center justify-center"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
