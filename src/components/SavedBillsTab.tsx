import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRightCircle,
  Ban,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  Download,
  Edit3,
  FileSpreadsheet,
  FileText,
  Hammer,
  History,
  Lock,
  MessageCircle,
  Plus,
  Printer,
  Receipt,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import { BillMode, Invoice, PrintSize, ShopSettings } from '../types';
import {
  buildWhatsAppUrl,
  formatDateDisplay,
  formatINR,
  formatRs,
  getBillModeLabel,
  isAdvanceOrderInvoice,
  isConvertedOrderInvoice,
  isOpeningDueInvoice,
  round2,
} from '../utils/calculations';
import { exportRowsToCsvWithBom, exportSummaryReportPdf } from '../utils/exportUtils';

type BillFilter = 'ALL' | 'ORDER' | 'CASH_MEMO' | 'TAX_INVOICE' | 'OPENING_DUE' | 'CANCELLED';

interface SavedBillsTabProps {
  bills: Invoice[];
  settings: ShopSettings;
  isAdmin: boolean;
  initialFilter?: BillFilter;
  filterTrigger?: number;
  onEditBill: (invoice: Invoice) => void;
  onConvertOrderToBill: (order: Invoice, targetMode: 'CASH_MEMO' | 'TAX_INVOICE') => void;
  onReopenOrder: (order: Invoice) => Promise<void> | void;
  onReprintBill: (invoice: Invoice, size: PrintSize) => void;
  onCancelBill: (invoiceNumber: string, reason: string) => void;
  onStartBillMode: (mode: Extract<BillMode, 'CASH_MEMO' | 'ORDER' | 'TAX_INVOICE'>) => void;
  onOpenPaymentLedger: (invoice: Invoice) => void;
  onOpenKarigorSlip?: (order: Invoice) => void;
}

const CANCEL_REASON_PRESETS = [
  'Customer returned / exchanged',
  'Wrong weight or rate entry',
  'Order cancelled by customer',
  'Duplicate invoice entry',
];

export const SavedBillsTab: React.FC<SavedBillsTabProps> = ({
  bills,
  settings,
  isAdmin,
  initialFilter = 'ALL',
  filterTrigger = 0,
  onEditBill,
  onConvertOrderToBill,
  onReopenOrder,
  onReprintBill,
  onCancelBill,
  onStartBillMode,
  onOpenPaymentLedger,
  onOpenKarigorSlip,
}) => {
  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<BillFilter>(initialFilter);
  const [cancelTarget, setCancelTarget] = useState<Invoice | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [convertModalOrder, setConvertModalOrder] = useState<Invoice | null>(null);

  useEffect(() => {
    setFilterMode(initialFilter);
  }, [initialFilter, filterTrigger]);

  const orderStats = useMemo(() => {
    const allOrders = bills.filter(
      (b) => isAdvanceOrderInvoice(b) && b.status !== 'CANCELLED'
    );
    const activeOrders = allOrders.filter((b) => !isConvertedOrderInvoice(b));
    const convertedOrders = allOrders.filter((b) => isConvertedOrderInvoice(b));
    const activeAdvanceTotal = round2(
      activeOrders.reduce((s, o) => s + Math.max(0, Number(o.amountPaid) || 0), 0)
    );
    return {
      activeCount: activeOrders.length,
      convertedCount: convertedOrders.length,
      activeAdvanceTotal,
    };
  }, [bills]);

  const filteredBills = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...bills]
      .filter((b) => {
        if (filterMode === 'CANCELLED') {
          if (b.status !== 'CANCELLED') return false;
        } else if (filterMode === 'ORDER') {
          if (!isAdvanceOrderInvoice(b)) return false;
        } else if (filterMode !== 'ALL' && b.billMode !== filterMode) {
          return false;
        }
        if (!q) return true;
        return (
          b.invoiceNumber.toLowerCase().includes(q) ||
          b.customerName.toLowerCase().includes(q) ||
          b.customerMobile.toLowerCase().includes(q) ||
          (b.itemsSummary || '').toLowerCase().includes(q) ||
          (b.cancelReason || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => (b.date || '').localeCompare(a.date || '') || b.invoiceNumber.localeCompare(a.invoiceNumber));
  }, [bills, search, filterMode]);

  const openCancelModal = (bill: Invoice) => {
    setCancelTarget(bill);
    setCancelReason('');
    setCancelError(null);
  };

  const handleConfirmCancel = (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelTarget) return;
    if (!cancelReason.trim()) {
      setCancelError('Please enter a reason for cancelling this invoice.');
      return;
    }
    onCancelBill(cancelTarget.invoiceNumber, cancelReason.trim());
    setCancelTarget(null);
    setCancelReason('');
    setCancelError(null);
  };

  const handleExportCsv = () => {
    exportRowsToCsvWithBom(
      'Saved_Bills_Register',
      [
        'Date',
        'Invoice No',
        'Status',
        'Cancel Reason',
        'Customer ID',
        'Customer Name',
        'Mobile',
        'Bill Type',
        'Items',
        'Grand Total (Rs)',
        'Paid (Rs)',
        'Balance Due (Rs)',
        'Created By',
      ],
      filteredBills.map((b) => [
        b.date,
        b.invoiceNumber,
        b.status === 'CANCELLED'
          ? 'CANCELLED'
          : isConvertedOrderInvoice(b)
            ? 'CONVERTED'
            : 'ACTIVE',
        b.cancelReason || '',
        b.customerId || '',
        b.customerName || 'Walk-in Customer',
        b.customerMobile || '',
        getBillModeLabel(b.billMode),
        b.items.length,
        (Number(b.grandTotal) || 0).toFixed(2),
        (Number(b.amountPaid) || 0).toFixed(2),
        (Number(b.balanceDue) || 0).toFixed(2),
        b.createdBy || '',
      ])
    );
  };

  const handleExportPdf = async () => {
    setExportingPdf(true);
    try {
      const activeOnly = filteredBills.filter(
        (b) => b.status !== 'CANCELLED' && !isConvertedOrderInvoice(b)
      );
      const totalVal = activeOnly.reduce((s, b) => s + (Number(b.grandTotal) || 0), 0);
      const totalDue = activeOnly.reduce((s, b) => s + (Number(b.balanceDue) || 0), 0);
      await exportSummaryReportPdf({
        filenamePrefix: 'Saved_Bills_Report',
        title: 'SAVED INVOICES REGISTER',
        subtitle:
          filterMode === 'ALL'
            ? 'All Bill Types'
            : filterMode === 'CANCELLED'
              ? 'Cancelled Bills Audit'
              : getBillModeLabel(filterMode),
        settings,
        kpis: [
          { label: 'Active Invoices', value: String(activeOnly.length) },
          { label: 'Active Billing Value', value: formatRs(totalVal) },
          { label: 'Active Pending Dues', value: formatRs(totalDue) },
        ],
        headers: [
          'Date',
          'Invoice No',
          'Status',
          'Customer',
          'Mobile',
          'Bill Type',
          'Grand Total',
          'Paid',
          'Due',
        ],
        rows: filteredBills.map((b) => [
          formatDateDisplay(b.date),
          b.invoiceNumber,
          b.status === 'CANCELLED'
            ? 'CANCELLED'
            : isConvertedOrderInvoice(b)
              ? 'CONVERTED'
              : 'ACTIVE',
          b.customerName || 'Walk-in',
          b.customerMobile || '-',
          getBillModeLabel(b.billMode),
          formatRs(b.grandTotal, false),
          formatRs(b.amountPaid),
          b.status === 'CANCELLED'
            ? 'Cancelled'
            : isConvertedOrderInvoice(b)
              ? 'Converted'
              : formatRs(b.balanceDue),
        ]),
        rightAlignCols: [6, 7, 8],
      });
    } finally {
      setExportingPdf(false);
    }
  };

  const renderBillStatusBadge = (bill: Invoice) => {
    if (bill.status === 'CANCELLED') {
      return (
        <span className="inline-flex items-center rounded-md border border-red-300 bg-red-50 px-2 py-0.5 text-[11px] font-bold text-red-800 whitespace-nowrap">
          Cancelled
        </span>
      );
    }
    if (isConvertedOrderInvoice(bill)) {
      return (
        <span className="inline-flex items-center gap-1 rounded-md border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-800 whitespace-nowrap">
          <CheckCircle2 className="h-3 w-3" />
          Converted
        </span>
      );
    }
    if (isOpeningDueInvoice(bill)) {
      return (
        <span className="inline-flex items-center gap-1 rounded-md border border-[#D4AF37] bg-[#FEF9EC] px-2 py-0.5 text-[11px] font-bold text-[#785106] whitespace-nowrap">
          <BookOpen className="h-3 w-3" />
          Purono Khata
        </span>
      );
    }
    if (isAdvanceOrderInvoice(bill)) {
      const rateLocked = bill.isRateLocked !== false && bill.rateLocked !== false;
      return rateLocked ? (
        <span className="inline-flex items-center gap-1 rounded-md border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-800 whitespace-nowrap">
          <Lock className="h-3 w-3" />
          Order · Rate Locked
        </span>
      ) : (
        <span className="inline-flex items-center gap-1 rounded-md border border-[#D4AF37]/70 bg-[#FEF9EC] px-2 py-0.5 text-[11px] font-bold text-[#785106] whitespace-nowrap">
          <CalendarClock className="h-3 w-3" />
          Advance Order
        </span>
      );
    }
    if (bill.billMode === 'TAX_INVOICE') {
      return (
        <span className="inline-flex items-center rounded-md border border-[#0B132B]/20 bg-[#0B132B] px-2 py-0.5 text-[11px] font-bold text-[#F5E6C4] whitespace-nowrap">
          Tax Invoice
        </span>
      );
    }
    return (
      <span className="inline-flex items-center rounded-md border border-[#D6C7B2] bg-[#FAF7F2] px-2 py-0.5 text-[11px] font-bold text-[#0B132B] whitespace-nowrap">
        Cash Memo
      </span>
    );
  };

  return (
    <div className="space-y-5">
      {/* Dedicated View Orders Header Strip when Viewing Orders */}
      {filterMode === 'ORDER' && (
        <section className="flex flex-col justify-between gap-4 rounded-2xl border border-[#D4AF37]/60 bg-[#0B132B] px-5 py-4 text-white sm:flex-row sm:items-center">
          <div>
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#D4AF37]">
              <CalendarClock className="h-4 w-4" />
              Customer Orders Queue
            </div>
            <h2 className="mt-1 font-display text-2xl font-bold text-[#F5E6C4]">
              View Orders ({orderStats.activeCount} Active · {orderStats.convertedCount} Converted)
            </h2>
            <p className="mt-0.5 text-xs text-slate-300">
              Active Advances Held:{' '}
              <strong className="font-mono text-[#D4AF37]">
                {formatINR(orderStats.activeAdvanceTotal, false)}
              </strong>{' '}
              · Click <strong>Convert to Bill</strong> on any order to choose Cash Memo or Tax Invoice.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onStartBillMode('ORDER')}
            className="btn-gold inline-flex min-h-[42px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap px-4 py-2 text-xs font-bold"
          >
            <Plus className="h-4 w-4" />
            New Advance Order
          </button>
        </section>
      )}

      {/* Search & Filter Toolbar */}
      <section className="luxury-card flex flex-col gap-3 rounded-2xl p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9B8E7E]" />
          <input
            type="text"
            placeholder={
              filterMode === 'ORDER'
                ? 'Search Order No, Customer Name, or Mobile...'
                : 'Search by Invoice No, Customer Name, or Mobile...'
            }
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-11 w-full rounded-lg border border-[#E8DFD1] bg-[#FAF7F2]/60 pl-9 pr-3 text-sm text-[#0B132B] placeholder:text-[#9B8E7E] focus:border-[#D4AF37] focus:bg-white focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex flex-wrap items-center gap-1 rounded-lg border border-[#E8DFD1] bg-[#FAF7F2] p-1">
            {(
              [
                { id: 'ORDER', label: `View Orders (${orderStats.activeCount})` },
                { id: 'ALL', label: 'All Bills' },
                { id: 'CASH_MEMO', label: 'Cash Memo' },
                { id: 'TAX_INVOICE', label: 'Tax Invoice' },
                { id: 'OPENING_DUE', label: 'Purono Khata' },
                { id: 'CANCELLED', label: 'Cancelled' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilterMode(f.id)}
                className={`min-h-[38px] whitespace-nowrap rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                  filterMode === f.id
                    ? f.id === 'CANCELLED'
                      ? 'bg-red-700 text-white shadow-xs'
                      : 'bg-[#0B132B] text-[#F5E6C4] shadow-xs'
                    : 'text-[#5C5346] hover:text-[#0B132B]'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          {isAdmin && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleExportCsv}
                disabled={filteredBills.length === 0}
                className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#E8DFD1] bg-white px-3.5 py-2 text-xs font-bold text-[#0B132B] transition-colors hover:bg-[#FAF7F2] disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5 text-[#B8860B]" />
                Export CSV / Excel
              </button>
              <button
                type="button"
                onClick={handleExportPdf}
                disabled={filteredBills.length === 0 || exportingPdf}
                className="btn-navy inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-lg px-3.5 py-2 text-xs font-bold disabled:opacity-50"
              >
                <FileText className="h-3.5 w-3.5 text-[#D4AF37]" />
                {exportingPdf ? 'Exporting...' : 'Export PDF'}
              </button>
            </div>
          )}
        </div>
      </section>

      {/* Invoices Table */}
      <section className="luxury-card overflow-hidden rounded-2xl">
        {filteredBills.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
            <FileText className="mb-3 h-10 w-10 text-[#D4AF37]/60" />
            <h3 className="font-display text-lg font-bold text-[#0B132B]">
              {bills.length === 0 ? 'No saved invoices yet' : 'No matching invoices found'}
            </h3>
            <p className="mt-1 max-w-sm text-sm text-[#6E6354]">
              {bills.length === 0
                ? 'Create your first jewellery bill on the counter to see it listed here.'
                : 'Try clearing your search text or switching the bill type filter.'}
            </p>
            {filterMode === 'ORDER' ? (
              <button
                type="button"
                onClick={() => onStartBillMode('ORDER')}
                className="btn-gold mt-4 rounded-lg px-5 py-2.5 text-sm font-semibold"
              >
                + Book First Advance Order
              </button>
            ) : bills.length === 0 ? (
              <button
                type="button"
                onClick={() => onStartBillMode('CASH_MEMO')}
                className="btn-gold mt-4 rounded-lg px-5 py-2.5 text-sm font-semibold"
              >
                Create First Bill
              </button>
            ) : null}
          </div>
        ) : (
          <>
            {/* Mobile Counter Cards (< 768px — Zero Horizontal Scroll) */}
            <div className="divide-y divide-[#E8DEC8] md:hidden">
              {filteredBills.map((bill) => {
                const isCancelled = bill.status === 'CANCELLED';
                const isConverted = isConvertedOrderInvoice(bill);
                const isOrder = isAdvanceOrderInvoice(bill);
                return (
                  <article
                    key={bill.invoiceNumber}
                    className={`space-y-3.5 p-4 ${
                      isCancelled
                        ? 'bg-red-50/40'
                        : isConverted
                          ? 'bg-emerald-50/25'
                          : 'bg-white'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`font-mono text-sm font-extrabold ${
                              isCancelled ? 'line-through text-red-800' : 'text-[#0B132B]'
                            }`}
                          >
                            {bill.invoiceNumber}
                          </span>
                          {renderBillStatusBadge(bill)}
                        </div>
                        <div className="mt-1 font-mono text-xs text-[#6E6354] tabular-nums">
                          {formatDateDisplay(bill.date)}
                          {isOrder && bill.expectedDeliveryDate
                            ? ` · Del: ${formatDateDisplay(bill.expectedDeliveryDate)}`
                            : ''}
                          {bill.createdBy ? ` · ${bill.createdBy}` : ''}
                        </div>
                      </div>
                    </div>

                    <div className="space-y-0.5">
                      <div className="text-sm font-bold text-[#0B132B]">
                        {bill.customerName || 'Walk-in Customer'}
                        {bill.customerId && (
                          <span className="ml-1.5 font-mono text-xs font-bold text-[#B8860B]">
                            {bill.customerId}
                          </span>
                        )}
                      </div>
                      <div className="font-mono text-xs text-[#5C5346] tabular-nums">
                        {bill.customerMobile || 'No mobile'} · {bill.items.length} item
                        {bill.items.length === 1 ? '' : 's'}
                      </div>
                      {bill.convertedFromOrderNo && (
                        <div className="text-xs font-semibold text-[#785106]">
                          Converted from {bill.convertedFromOrderNo}
                        </div>
                      )}
                      {bill.convertedToInvoiceNo && (
                        <div className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Delivered → {bill.convertedToInvoiceNo}
                        </div>
                      )}
                      {isCancelled && bill.cancelReason && (
                        <div className="text-xs font-semibold text-red-700">
                          Reason: {bill.cancelReason}
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-3 gap-2 rounded-xl border border-[#E8DEC8] bg-[#FAF7F2] px-3 py-2.5">
                      <div>
                        <div className="text-[10px] font-semibold uppercase tracking-wide text-[#6E6354]">
                          Total
                        </div>
                        <div
                          className={`mt-0.5 font-mono text-sm font-extrabold tabular-nums ${
                            isCancelled ? 'line-through text-slate-400' : 'text-[#0B132B]'
                          }`}
                        >
                          {formatINR(bill.grandTotal, false)}
                        </div>
                      </div>
                      <div className="border-l border-[#E8DEC8] pl-2.5">
                        <div className="text-[10px] font-semibold uppercase tracking-wide text-[#6E6354]">
                          Paid
                        </div>
                        <div className="mt-0.5 font-mono text-sm font-bold text-emerald-800 tabular-nums">
                          {formatINR(bill.amountPaid, false)}
                        </div>
                      </div>
                      <div className="border-l border-[#E8DEC8] pl-2.5">
                        <div className="text-[10px] font-semibold uppercase tracking-wide text-[#6E6354]">
                          Balance
                        </div>
                        <div
                          className={`mt-0.5 font-mono text-sm font-extrabold tabular-nums ${
                            isCancelled
                              ? 'text-red-700'
                              : isConverted
                                ? 'text-emerald-700'
                                : bill.balanceDue > 0
                                  ? 'text-red-700'
                                  : 'text-emerald-700'
                          }`}
                        >
                          {isCancelled
                            ? 'Cancelled'
                            : isConverted
                              ? 'Converted'
                              : bill.balanceDue > 0
                                ? formatINR(bill.balanceDue, false)
                                : 'Paid'}
                        </div>
                      </div>
                    </div>

                    <div className="space-y-2 pt-0.5">
                      {!isCancelled && isOrder && !isConverted && (
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          <button
                            type="button"
                            onClick={() => setConvertModalOrder(bill)}
                            className="btn-gold inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 px-3.5 text-xs font-bold"
                          >
                            <ArrowRightCircle className="h-4 w-4" />
                            Convert to Bill
                          </button>
                          {onOpenKarigorSlip && (
                            <button
                              type="button"
                              onClick={() => onOpenKarigorSlip(bill)}
                              className="btn-navy inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 px-3.5 text-xs font-bold"
                            >
                              <Hammer className="h-4 w-4 text-[#D4AF37]" />
                              {bill.karigorName ? `Karigor: ${bill.karigorName}` : 'Send to Karigor'}
                            </button>
                          )}
                        </div>
                      )}

                      {!isCancelled && isOrder && isConverted && (
                        <button
                          type="button"
                          onClick={() => setConvertModalOrder(bill)}
                          className="btn-secondary inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 border-[#D4AF37] px-3.5 text-xs font-bold text-[#785106]"
                        >
                          <RotateCcw className="h-3.5 w-3.5 text-[#B8860B]" />
                          Re-open / Convert Again
                        </button>
                      )}

                      <div className="grid grid-cols-2 gap-2">
                        {!isCancelled && !isConverted && (
                          <button
                            type="button"
                            onClick={() => onEditBill(bill)}
                            className="btn-secondary inline-flex min-h-[42px] items-center justify-center gap-1.5 px-3 text-xs font-bold"
                          >
                            <Edit3 className="h-3.5 w-3.5 text-[#B8860B]" />
                            Edit Bill
                          </button>
                        )}
                        {!isCancelled && (
                          <button
                            type="button"
                            onClick={() => onOpenPaymentLedger(bill)}
                            className="btn-navy inline-flex min-h-[42px] items-center justify-center gap-1.5 px-3 text-xs font-bold"
                          >
                            <History className="h-3.5 w-3.5 text-[#D4AF37]" />
                            Payments
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onReprintBill(bill, settings.defaultPrintSize)}
                          className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-[10px] border border-[#D4AF37]/60 bg-[#FEF9EC] px-3 text-xs font-bold text-[#785106] hover:bg-[#F5E6C4]/60"
                        >
                          <Printer className="h-3.5 w-3.5" />
                          {isCancelled ? 'View Stamp' : 'Print'}
                        </button>
                        {!isCancelled && (
                          <a
                            href={buildWhatsAppUrl(bill, settings)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-[10px] bg-emerald-700 px-3 text-xs font-bold text-white hover:bg-emerald-800"
                          >
                            <MessageCircle className="h-3.5 w-3.5" />
                            WhatsApp
                          </a>
                        )}
                      </div>

                      {isAdmin && !isCancelled && !isConverted && (
                        <button
                          type="button"
                          onClick={() => openCancelModal(bill)}
                          className="btn-danger-soft inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 px-3 text-xs font-bold"
                        >
                          <Ban className="h-3.5 w-3.5" />
                          Cancel Invoice
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>

            {/* Structured Desktop Table (md+) */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[960px] border-collapse text-left">
                <thead>
                  <tr className="border-b border-[#D4AF37]/40 bg-[#0B132B] text-xs font-bold text-[#F5E6C4]">
                    <th className="py-3.5 pl-5 pr-3">Date</th>
                    <th className="px-3 py-3.5">Invoice No</th>
                    <th className="px-3 py-3.5">Customer</th>
                    <th className="px-3 py-3.5">Mobile</th>
                    <th className="px-3 py-3.5">Bill Type &amp; Status</th>
                    <th className="px-3 py-3.5 text-right">Grand Total (₹)</th>
                    <th className="px-3 py-3.5 text-right">Due (₹)</th>
                    <th className="py-3.5 pl-3 pr-5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E8DEC8] text-sm">
                  {filteredBills.map((bill) => {
                    const isCancelled = bill.status === 'CANCELLED';
                    const isConverted = isConvertedOrderInvoice(bill);
                    const isOrder = isAdvanceOrderInvoice(bill);
                    return (
                      <tr
                        key={bill.invoiceNumber}
                        className={`transition-colors ${
                          isCancelled
                            ? 'bg-red-50/40 hover:bg-red-50/70'
                            : isConverted
                              ? 'bg-emerald-50/25 hover:bg-emerald-50/45'
                              : 'hover:bg-[#FEF9EC]/60'
                        }`}
                      >
                        <td className="py-3.5 pl-5 pr-3 font-mono text-xs text-[#5C5346] tabular-nums">
                          <div>{formatDateDisplay(bill.date)}</div>
                          {isOrder && bill.expectedDeliveryDate && (
                            <div className="font-sans text-[11px] font-semibold text-[#B8860B]">
                              Del: {formatDateDisplay(bill.expectedDeliveryDate)}
                            </div>
                          )}
                          {bill.createdBy && (
                            <div className="font-sans text-[11px] text-[#8A7E6E]">
                              By: {bill.createdBy}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-3.5 font-mono text-sm font-bold text-[#0B132B]">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className={isCancelled ? 'line-through text-red-800' : ''}>
                              {bill.invoiceNumber}
                            </span>
                          </div>
                          {bill.convertedFromOrderNo && (
                            <div className="mt-0.5 font-sans text-[11px] font-semibold text-[#785106]">
                              From {bill.convertedFromOrderNo}
                            </div>
                          )}
                          {bill.convertedToInvoiceNo && (
                            <div className="mt-0.5 inline-flex items-center gap-1 font-sans text-[11px] font-semibold text-emerald-700">
                              <CheckCircle2 className="h-3 w-3" />
                              Delivered → {bill.convertedToInvoiceNo}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-3.5 font-semibold text-[#0B132B]">
                          <div>
                            {bill.customerName || 'Walk-in Customer'}
                            {bill.customerId && (
                              <span className="ml-2 font-mono text-xs font-bold text-[#B8860B]">
                                {bill.customerId}
                              </span>
                            )}
                            <span className="ml-2 text-xs font-normal text-[#6E6354]">
                              · {bill.items.length} item{bill.items.length === 1 ? '' : 's'}
                            </span>
                          </div>
                          {isCancelled && bill.cancelReason && (
                            <div className="mt-0.5 text-xs font-medium text-red-700">
                              Reason: {bill.cancelReason}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-3.5 font-mono text-xs text-[#4A433B] tabular-nums">
                          {bill.customerMobile || '—'}
                        </td>
                        <td className="px-3 py-3.5">{renderBillStatusBadge(bill)}</td>
                        <td
                          className={`px-3 py-3.5 text-right font-mono font-bold tabular-nums ${
                            isCancelled ? 'line-through text-slate-400' : 'text-[#0B132B]'
                          }`}
                        >
                          {formatINR(bill.grandTotal, false)}
                        </td>
                        <td
                          className={`px-3 py-3.5 text-right font-mono font-bold tabular-nums ${
                            isCancelled
                              ? 'text-red-700'
                              : isConverted
                                ? 'text-emerald-700'
                                : bill.balanceDue > 0
                                  ? 'text-red-700'
                                  : 'text-emerald-700'
                          }`}
                        >
                          {isCancelled
                            ? 'Cancelled'
                            : isConverted
                              ? 'Converted'
                              : bill.balanceDue > 0
                                ? formatINR(bill.balanceDue)
                                : 'Paid'}
                        </td>
                        <td className="py-3.5 pl-3 pr-5">
                          <div className="flex flex-wrap items-center justify-end gap-2">
                            {!isCancelled && isOrder && !isConverted && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => setConvertModalOrder(bill)}
                                  className="btn-gold inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-xs font-bold"
                                >
                                  <ArrowRightCircle className="h-3.5 w-3.5" />
                                  Convert to Bill
                                </button>
                                {onOpenKarigorSlip && (
                                  <button
                                    type="button"
                                    onClick={() => onOpenKarigorSlip(bill)}
                                    className="btn-navy inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-xs font-bold"
                                  >
                                    <Hammer className="h-3.5 w-3.5 text-[#D4AF37]" />
                                    {bill.karigorName ? bill.karigorName : 'Send to Karigor'}
                                  </button>
                                )}
                              </>
                            )}

                            {!isCancelled && isOrder && isConverted && (
                              <button
                                type="button"
                                onClick={() => setConvertModalOrder(bill)}
                                className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#D4AF37] bg-[#FEF9EC] px-3 text-xs font-bold text-[#785106] transition-colors hover:bg-[#F5E6C4]/70"
                              >
                                <RotateCcw className="h-3.5 w-3.5 text-[#B8860B]" />
                                Re-open / Convert Again
                              </button>
                            )}

                            {!isCancelled && !isConverted && (
                              <button
                                type="button"
                                onClick={() => onEditBill(bill)}
                                className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#E8DEC8] bg-white px-3 text-xs font-semibold text-[#0B132B] transition-colors hover:bg-[#FAF7F2]"
                              >
                                <Edit3 className="h-3.5 w-3.5 text-[#B8860B]" />
                                Edit
                              </button>
                            )}

                            {!isCancelled && (
                              <button
                                type="button"
                                onClick={() => onOpenPaymentLedger(bill)}
                                className="btn-navy inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-xs font-bold"
                              >
                                <History className="h-3.5 w-3.5 text-[#D4AF37]" />
                                Payments
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => onReprintBill(bill, settings.defaultPrintSize)}
                              className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#D4AF37]/60 bg-[#FEF9EC] px-3 text-xs font-semibold text-[#785106] transition-colors hover:bg-[#F5E6C4]/60"
                            >
                              <Printer className="h-3.5 w-3.5" />
                              {isCancelled ? 'View Stamp' : 'Reprint A5 / A4'}
                            </button>

                            {!isCancelled && (
                              <a
                                href={buildWhatsAppUrl(bill, settings)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg bg-emerald-700 px-3 text-xs font-semibold text-white transition-colors hover:bg-emerald-800"
                              >
                                <MessageCircle className="h-3.5 w-3.5" />
                                WhatsApp
                              </a>
                            )}

                            {isAdmin && !isCancelled && !isConverted && (
                              <button
                                type="button"
                                onClick={() => openCancelModal(bill)}
                                title={`Cancel Invoice ${bill.invoiceNumber}`}
                                className="inline-flex h-9 items-center gap-1 whitespace-nowrap rounded-lg border border-red-200 bg-red-50 px-2.5 text-xs font-bold text-red-700 transition-colors hover:bg-red-100"
                              >
                                <Ban className="h-3.5 w-3.5" />
                                Cancel
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      {/* Safe Bill Cancellation Modal (Audit Trail) */}
      {cancelTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B132B]/75 p-3 sm:p-4 backdrop-blur-xs">
          <div className="flex max-h-[92dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-red-300 bg-white shadow-2xl">
            <div className="flex shrink-0 items-center justify-between border-b border-red-200 bg-red-700 px-5 py-4 text-white">
              <div>
                <h3 className="font-display text-lg font-bold">
                  Cancel Invoice · {cancelTarget.invoiceNumber}
                </h3>
                <p className="text-xs text-red-100">
                  Audit trail is preserved — invoice number cannot be reused
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCancelTarget(null)}
                aria-label="Close modal"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-white/80 hover:bg-white/10 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleConfirmCancel} className="flex-1 space-y-4 overflow-y-auto p-5">
              <div className="rounded-xl border border-[#E8DFD1] bg-[#FAF7F2] p-3 text-xs text-[#4A433B]">
                <div>
                  Customer: <strong className="text-[#0B132B]">{cancelTarget.customerName}</strong>
                </div>
                <div className="mt-1">
                  Bill Amount:{' '}
                  <strong className="font-mono text-[#0B132B]">
                    {formatINR(cancelTarget.grandTotal, false)}
                  </strong>
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#4A433B]">
                  Quick Reason
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {CANCEL_REASON_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setCancelReason(preset)}
                      className={`rounded-md border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                        cancelReason === preset
                          ? 'border-red-600 bg-red-50 text-red-800'
                          : 'border-[#E8DFD1] bg-white text-[#5C5346] hover:bg-[#FAF7F2]'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                  Cancellation Reason (Required) *
                </label>
                <input
                  type="text"
                  required
                  placeholder="Enter reason for audit log..."
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  className="h-11 w-full rounded-lg border border-[#E8DFD1] px-3 text-sm text-[#0B132B] focus:border-red-600 focus:outline-none"
                />
              </div>

              {cancelError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
                  {cancelError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5 border-t border-[#E8DFD1] pt-4">
                <button
                  type="button"
                  onClick={() => setCancelTarget(null)}
                  className="h-10 rounded-lg border border-[#E8DFD1] bg-white px-4 text-xs font-semibold text-[#5C5346] hover:bg-[#FAF7F2]"
                >
                  Keep Active
                </button>
                <button
                  type="submit"
                  className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-red-600 px-4 text-xs font-bold text-white hover:bg-red-700"
                >
                  <Ban className="h-3.5 w-3.5" />
                  Mark as CANCELLED
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 2-Button Convert Order to Cash Memo / Tax Invoice Modal */}
      {convertModalOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B132B]/75 p-3 sm:p-4 backdrop-blur-xs">
          <div className="w-full max-w-md overflow-hidden rounded-2xl border border-[#D4AF37]/70 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#D4AF37]/40 bg-[#0B132B] px-5 py-4 text-white">
              <div>
                <h3 className="font-display text-lg font-bold text-[#F5E6C4]">
                  {isConvertedOrderInvoice(convertModalOrder)
                    ? `Convert Again · ${convertModalOrder.invoiceNumber}`
                    : `Convert Order · ${convertModalOrder.invoiceNumber}`}
                </h3>
                <p className="text-xs text-slate-300">
                  Choose the final bill format to open pre-filled with this order
                </p>
              </div>
              <button
                type="button"
                onClick={() => setConvertModalOrder(null)}
                aria-label="Close modal"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-300 hover:bg-white/10 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-4 p-5">
              <div className="rounded-xl border border-[#E8DFD1] bg-[#FAF7F2] px-4 py-3 text-xs text-[#4A433B] space-y-1">
                <div className="flex justify-between">
                  <span>Customer</span>
                  <strong className="text-[#0B132B]">
                    {convertModalOrder.customerName || 'Walk-in Customer'}
                  </strong>
                </div>
                <div className="flex justify-between">
                  <span>Order Total</span>
                  <strong className="font-mono text-[#0B132B] tabular-nums">
                    {formatINR(convertModalOrder.grandTotal, false)}
                  </strong>
                </div>
                <div className="flex justify-between">
                  <span>Advance Carried Forward</span>
                  <strong className="font-mono text-emerald-700 tabular-nums">
                    {formatINR(convertModalOrder.amountPaid, false)}
                  </strong>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => {
                    const ord = convertModalOrder;
                    setConvertModalOrder(null);
                    onConvertOrderToBill(ord, 'CASH_MEMO');
                  }}
                  className="btn-gold flex min-h-[64px] flex-col items-center justify-center gap-1 rounded-xl px-4 py-3 text-center"
                >
                  <Receipt className="h-5 w-5" />
                  <span className="text-sm font-bold">Cash Memo</span>
                  <span className="text-[11px] opacity-90">Non-GST Bill</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const ord = convertModalOrder;
                    setConvertModalOrder(null);
                    onConvertOrderToBill(ord, 'TAX_INVOICE');
                  }}
                  className="btn-navy flex min-h-[64px] flex-col items-center justify-center gap-1 rounded-xl border border-[#D4AF37]/60 px-4 py-3 text-center"
                >
                  <FileSpreadsheet className="h-5 w-5 text-[#D4AF37]" />
                  <span className="text-sm font-bold text-[#F5E6C4]">Tax Invoice</span>
                  <span className="text-[11px] text-[#D4AF37]">GST 3% (CGST + SGST)</span>
                </button>
              </div>

              {isConvertedOrderInvoice(convertModalOrder) && (
                <div className="flex items-center justify-between gap-2 border-t border-[#E8DFD1] pt-3">
                  <span className="text-[11px] text-[#6E6354]">
                    Previously linked to <strong>{convertModalOrder.convertedToInvoiceNo}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const ord = convertModalOrder;
                      setConvertModalOrder(null);
                      void onReopenOrder(ord);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#D6C7B2] bg-white px-3 py-1.5 text-xs font-bold text-[#0B132B] hover:bg-[#FAF7F2]"
                  >
                    <RotateCcw className="h-3.5 w-3.5 text-[#B8860B]" />
                    Re-open as Active
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
