import React, { useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Download,
  FileText,
  History,
  IndianRupee,
  MessageCircle,
  Plus,
  Printer,
  Search,
  UserCheck,
  Wallet,
  X,
} from 'lucide-react';
import { Customer, Invoice, PaymentMode, PrintSize, ShopSettings } from '../types';
import {
  buildDueReceiptWhatsAppUrl,
  buildDueReminderWhatsAppUrl,
  calculateOldExchange,
  formatDateDisplay,
  formatINR,
  formatRs,
  generateNextOpeningKhataNo,
  getBillModeLabel,
  getOpeningDueDescription,
  getTodayIST,
  isAdvanceOrderInvoice,
  isConvertedOrderInvoice,
  isOpeningDueInvoice,
  round2,
  sanitizeIndianMobile,
} from '../utils/calculations';
import { exportRowsToCsvWithBom, exportSummaryReportPdf } from '../utils/exportUtils';
import { buildMultiPagePdfFromElement, printElementInPlace } from '../utils/printHelper';

interface BakirKhataTabProps {
  bills: Invoice[];
  customers: Customer[];
  settings: ShopSettings;
  isAdmin: boolean;
  onRecordDuePayment: (params: {
    invoiceNumber: string;
    amountPaid: number;
    paymentMode: PaymentMode;
    date: string;
    note?: string;
  }) => Promise<Invoice | null>;
  onSaveOpeningDue: (openingInvoice: Invoice) => Promise<void>;
  onOpenBillPreview: (invoice: Invoice, size: PrintSize) => void;
  onOpenPaymentLedger: (invoice: Invoice) => void;
}

const RECEIPT_PAYMENT_MODES: PaymentMode[] = ['Cash', 'UPI', 'Card', 'Bank Transfer'];

export const BakirKhataTab: React.FC<BakirKhataTabProps> = ({
  bills,
  customers,
  settings,
  isAdmin,
  onRecordDuePayment,
  onSaveOpeningDue,
  onOpenBillPreview,
  onOpenPaymentLedger,
}) => {
  const [search, setSearch] = useState('');
  const [selectedInvoice, setSelectedInvoice] = useState<Invoice | null>(null);
  const [amountInput, setAmountInput] = useState<string>('');
  const [paymentMode, setPaymentMode] = useState<PaymentMode>('Cash');
  const [paymentDate, setPaymentDate] = useState<string>(() => getTodayIST());
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [reminderLang, setReminderLang] = useState<'en' | 'bn'>(
    settings.reminderLanguage || 'en'
  );

  // Purono Bakir Khata (Opening Due) Modal State
  const [openingModalOpen, setOpeningModalOpen] = useState(false);
  const [pkMobile, setPkMobile] = useState('');
  const [pkName, setPkName] = useState('');
  const [pkAddress, setPkAddress] = useState('');
  const [pkCustomerId, setPkCustomerId] = useState('');
  const [pkAutoFilled, setPkAutoFilled] = useState(false);
  const [pkShowSuggestions, setPkShowSuggestions] = useState(false);
  const [pkDate, setPkDate] = useState(() => getTodayIST());
  const [pkDescription, setPkDescription] = useState('');
  const [pkTotalValue, setPkTotalValue] = useState('');
  const [pkAlreadyPaid, setPkAlreadyPaid] = useState('0');
  const [pkError, setPkError] = useState<string | null>(null);
  const [pkSaving, setPkSaving] = useState(false);

  const [receiptData, setReceiptData] = useState<{
    invoice: Invoice;
    amountReceived: number;
    paymentMode: PaymentMode;
    paymentDate: string;
    remainingBalance: number;
    note?: string;
  } | null>(null);
  const receiptRef = useRef<HTMLDivElement | null>(null);

  const dueBills = useMemo(() => {
    return bills
      .filter(
        (b) =>
          b.status !== 'CANCELLED' &&
          !isConvertedOrderInvoice(b) &&
          !isAdvanceOrderInvoice(b) &&
          (Number(b.balanceDue ?? b.dueAmount) || 0) > 0.01
      )
      .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  }, [bills]);

  const filteredDueBills = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return dueBills;
    return dueBills.filter((b) => {
      const desc = getOpeningDueDescription(b).toLowerCase();
      return (
        b.invoiceNumber.toLowerCase().includes(q) ||
        (b.customerName || '').toLowerCase().includes(q) ||
        (b.customerMobile || '').toLowerCase().includes(q) ||
        (b.customerId || '').toLowerCase().includes(q) ||
        desc.includes(q)
      );
    });
  }, [dueBills, search]);

  const pkCustomerSuggestions = useMemo(() => {
    const q = pkMobile.trim().toLowerCase();
    const digits = sanitizeIndianMobile(pkMobile);
    if (!q) return [];
    return customers
      .filter(
        (c) =>
          (digits && sanitizeIndianMobile(c.mobile).includes(digits)) ||
          c.name.toLowerCase().includes(q) ||
          c.customerId.toLowerCase().includes(q)
      )
      .slice(0, 6);
  }, [customers, pkMobile]);

  const pkComputedTotal = Math.max(0, round2(Number(pkTotalValue) || 0));
  const pkComputedPaid = Math.max(0, round2(Number(pkAlreadyPaid) || 0));
  const pkComputedBalance = round2(Math.max(0, pkComputedTotal - pkComputedPaid));

  const openPuronoKhataModal = () => {
    setPkMobile('');
    setPkName('');
    setPkAddress('');
    setPkCustomerId('');
    setPkAutoFilled(false);
    setPkShowSuggestions(false);
    setPkDate(getTodayIST());
    setPkDescription('');
    setPkTotalValue('');
    setPkAlreadyPaid('0');
    setPkError(null);
    setOpeningModalOpen(true);
  };

  const handlePkMobileChange = (val: string) => {
    setPkMobile(val);
    setPkShowSuggestions(val.trim().length >= 2);
    const cleaned = sanitizeIndianMobile(val);
    if (cleaned.length === 10) {
      const match = customers.find((c) => sanitizeIndianMobile(c.mobile) === cleaned);
      if (match) {
        setPkName(match.name);
        setPkAddress(match.address || '');
        setPkCustomerId(match.customerId || '');
        setPkAutoFilled(true);
        setPkShowSuggestions(false);
        return;
      }
    }
    setPkAutoFilled(false);
    setPkCustomerId('');
  };

  const handleSelectPkCustomer = (c: Customer) => {
    setPkMobile(c.mobile);
    setPkName(c.name);
    setPkAddress(c.address || '');
    setPkCustomerId(c.customerId || '');
    setPkAutoFilled(true);
    setPkShowSuggestions(false);
  };

  const handleSubmitOpeningDue = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = pkName.trim();
    const cleanDesc = pkDescription.trim();
    if (!cleanName) {
      setPkError('Please enter Customer Name.');
      return;
    }
    if (!cleanDesc) {
      setPkError('Please enter the detailed Purono Khata item & balance description.');
      return;
    }
    if (pkComputedTotal <= 0) {
      setPkError('Please enter Total Item Value greater than ₹0.');
      return;
    }
    if (pkComputedPaid > pkComputedTotal) {
      setPkError('Already Paid amount cannot exceed Total Item Value.');
      return;
    }
    if (pkComputedBalance <= 0) {
      setPkError('Balance Due must be greater than ₹0 to record in Bakir Khata.');
      return;
    }

    setPkError(null);
    setPkSaving(true);
    const nowIso = new Date().toISOString();
    const khataRefNo = generateNextOpeningKhataNo(bills);
    const cleanMobile = sanitizeIndianMobile(pkMobile) || pkMobile.trim();

    const openingInvoice: Invoice = {
      id: `pk-${Date.now()}`,
      invoiceNumber: khataRefNo,
      date: pkDate || getTodayIST(),
      billMode: 'OPENING_DUE',
      billType: 'OPENING_DUE',
      itemsSummary: cleanDesc,
      customerId: pkCustomerId || undefined,
      customerName: cleanName,
      customerMobile: cleanMobile,
      customerAddress: pkAddress.trim(),
      items: [
        {
          id: `pk-item-${Date.now()}`,
          itemName: cleanDesc,
          name: cleanDesc,
          metalCategory: 'Custom Metal',
          metal: 'Opening Khata',
          customMetalName: 'Opening Khata',
          huidCode: '',
          grossWeight: 0,
          stoneWeight: 0,
          stoneWeightUnit: 'gm',
          netWeight: 0,
          metalRate: 0,
          makingChargeValue: 0,
          makingChargeUnit: '%',
          makingChargeAmount: 0,
          makingAmount: 0,
          metalValue: 0,
          stoneValue: 0,
          hallmarkCharge: 0,
          rowTotal: pkComputedTotal,
        },
      ],
      oldExchange: calculateOldExchange({ grossWeight: 0, purityPercent: 91.6, ratePerGm: 0 }),
      discount: 0,
      paymentMode: 'Cash',
      amountPaid: pkComputedPaid,
      paidAmount: pkComputedPaid,
      balanceDue: pkComputedBalance,
      dueAmount: pkComputedBalance,
      paymentHistory:
        pkComputedPaid > 0
          ? [
              {
                id: `pay-init-${khataRefNo}-1`,
                date: pkDate || getTodayIST(),
                amount: pkComputedPaid,
                mode: 'Cash',
                note: 'Purono Khata Already Paid (Opening Entry)',
              },
            ]
          : [],
      totalGoldValue: 0,
      totalSilverValue: 0,
      totalDiamondStoneValue: 0,
      totalMakingCharges: 0,
      totalHallmarkCharges: 0,
      subTotal: pkComputedTotal,
      lessExchangeAndDiscount: 0,
      taxableAmount: 0,
      cgst: 0,
      sgst: 0,
      totalGst: 0,
      roundOff: 0,
      grandTotal: pkComputedTotal,
      goldTotal: 0,
      silverTotal: 0,
      diamondTotal: 0,
      makingTotal: 0,
      oldGoldValue: 0,
      gstAmount: 0,
      status: 'ACTIVE',
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    await onSaveOpeningDue(openingInvoice);
    setPkSaving(false);
    setOpeningModalOpen(false);
  };

  const summary = useMemo(() => {
    let totalMarketDue = 0;
    let totalOrderValue = 0;
    let totalAdvancePaid = 0;
    for (const b of dueBills) {
      totalMarketDue += Number(b.balanceDue ?? b.dueAmount) || 0;
      totalOrderValue += Number(b.grandTotal) || 0;
      totalAdvancePaid += Number(b.amountPaid) || 0;
    }
    return {
      totalMarketDue: round2(totalMarketDue),
      totalOrderValue: round2(totalOrderValue),
      totalAdvancePaid: round2(totalAdvancePaid),
      count: dueBills.length,
    };
  }, [dueBills]);

  const openPaymentModal = (bill: Invoice) => {
    const due = round2(Number(bill.balanceDue ?? bill.dueAmount) || 0);
    setSelectedInvoice(bill);
    setAmountInput(String(due));
    setPaymentMode('Cash');
    setPaymentDate(getTodayIST());
    setNote('');
    setFormError(null);
    setReceiptData(null);
  };

  const closePaymentModal = () => {
    setSelectedInvoice(null);
    setReceiptData(null);
    setFormError(null);
  };

  const handleSubmitPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedInvoice) return;

    const currentDue = round2(Number(selectedInvoice.balanceDue ?? selectedInvoice.dueAmount) || 0);
    const parsedAmount = round2(Number(amountInput) || 0);

    if (parsedAmount <= 0) {
      setFormError('Please enter a valid received amount greater than 0.');
      return;
    }
    if (parsedAmount > currentDue + 0.01) {
      setFormError(`Amount cannot exceed remaining balance (${formatINR(currentDue)}).`);
      return;
    }

    setFormError(null);
    setSubmitting(true);
    const updated = await onRecordDuePayment({
      invoiceNumber: selectedInvoice.invoiceNumber,
      amountPaid: parsedAmount,
      paymentMode,
      date: paymentDate,
      note: note.trim() || undefined,
    });
    setSubmitting(false);

    if (updated) {
      setReceiptData({
        invoice: updated,
        amountReceived: parsedAmount,
        paymentMode,
        paymentDate,
        remainingBalance: round2(Number(updated.balanceDue) || 0),
        note: note.trim() || undefined,
      });
    }
  };

  const handlePrintReceipt = () => {
    if (!receiptRef.current || !receiptData) return;
    printElementInPlace(receiptRef.current, {
      title: `Receipt_${receiptData.invoice.invoiceNumber}`,
      pageSize: 'A5',
      marginMm: 8,
    });
  };

  const handleDownloadReceiptPdf = async () => {
    if (!receiptRef.current || !receiptData) return;
    const pdf = await buildMultiPagePdfFromElement(receiptRef.current, {
      format: 'a5',
      scale: 2,
      marginMm: 8,
      stripBackgrounds: true,
    });
    pdf.save(`Receipt_${receiptData.invoice.invoiceNumber}_${receiptData.paymentDate}.pdf`);
  };

  const handleExportCsv = () => {
    exportRowsToCsvWithBom(
      'Bakir_Khata_Dues',
      [
        'Invoice / Khata No',
        'Date',
        'Customer ID',
        'Customer Name',
        'Mobile',
        'Bill Type',
        'Khata Description',
        'Grand Total (Rs)',
        'Paid / Advance (Rs)',
        'Balance Due (Rs)',
      ],
      filteredDueBills.map((b) => [
        b.invoiceNumber,
        b.date,
        b.customerId || '',
        b.customerName || 'Walk-in Customer',
        b.customerMobile || '',
        getBillModeLabel(b.billMode),
        isOpeningDueInvoice(b) ? getOpeningDueDescription(b) : b.itemsSummary || '',
        (Number(b.grandTotal) || 0).toFixed(2),
        (Number(b.amountPaid) || 0).toFixed(2),
        (Number(b.balanceDue) || 0).toFixed(2),
      ])
    );
  };

  const handleExportPdf = async () => {
    setExportingPdf(true);
    try {
      await exportSummaryReportPdf({
        filenamePrefix: 'Bakir_Khata_Report',
        title: 'BAKIR KHATA (DUES LEDGER)',
        subtitle: `${filteredDueBills.length} Open Accounts`,
        settings,
        kpis: [
          { label: 'Total Market Due', value: formatRs(summary.totalMarketDue) },
          { label: 'Pending Orders Value', value: formatRs(summary.totalOrderValue) },
          { label: 'Advance Received', value: formatRs(summary.totalAdvancePaid) },
        ],
        headers: [
          'Invoice No',
          'Date',
          'Customer',
          'Mobile',
          'Bill Type',
          'Grand Total',
          'Paid',
          'Balance Due',
        ],
        rows: filteredDueBills.map((b) => [
          b.invoiceNumber,
          formatDateDisplay(b.date),
          b.customerName || 'Walk-in',
          b.customerMobile || '-',
          getBillModeLabel(b.billMode),
          formatRs(b.grandTotal),
          formatRs(b.amountPaid),
          formatRs(b.balanceDue),
        ]),
        rightAlignCols: [5, 6, 7],
      });
    } finally {
      setExportingPdf(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Top KPI Summary Strip */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="luxury-card rounded-2xl p-5">
          <div className="text-xs font-semibold text-[#6E6354]">Total Market Due (Bakir Khata)</div>
          <div className="mt-1.5 font-mono text-2xl font-extrabold text-red-700 tabular-nums">
            {formatINR(summary.totalMarketDue)}
          </div>
          <div className="mt-1 text-xs text-[#8A7E6E]">
            Receivable across {summary.count} pending bill{summary.count === 1 ? '' : 's'}
          </div>
        </div>

        <div className="luxury-card rounded-2xl p-5">
          <div className="text-xs font-semibold text-[#6E6354]">Total Value of Pending Orders</div>
          <div className="mt-1.5 font-mono text-2xl font-extrabold text-[#0B132B] tabular-nums">
            {formatINR(summary.totalOrderValue)}
          </div>
          <div className="mt-1 text-xs text-[#8A7E6E]">Combined grand total of open dues</div>
        </div>

        <div className="luxury-card rounded-2xl p-5">
          <div className="text-xs font-semibold text-[#6E6354]">Paid / Advance Received So Far</div>
          <div className="mt-1.5 font-mono text-2xl font-extrabold text-[#B8860B] tabular-nums">
            {formatINR(summary.totalAdvancePaid)}
          </div>
          <div className="mt-1 text-xs text-[#8A7E6E]">Collected towards open due bills</div>
        </div>
      </section>

      {/* Action Header & Search Toolbar */}
      <section className="luxury-card flex flex-col gap-3.5 rounded-2xl p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E8DFD1] pb-3.5">
          <div>
            <h1 className="font-display text-xl font-bold text-[#0B132B] sm:text-2xl">
              Bakir Khata (Customer Dues Ledger)
            </h1>
            <p className="mt-0.5 text-xs text-[#6E6354]">
              Track live counter dues &amp; migrate past paper khata balances without inflating current FY sales or GST turnover.
            </p>
          </div>
          <button
            type="button"
            onClick={openPuronoKhataModal}
            className="btn-gold inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap px-4 py-2 text-xs font-bold sm:text-sm"
          >
            <Plus className="h-4 w-4" />
            + Add Purono Khata Due (Opening Balance)
          </button>
        </div>

        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative flex-1 max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9B8E7E]" />
            <input
              type="text"
              placeholder="Search Invoice, Customer, Mobile, or Purono Khata note..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-11 w-full rounded-lg border border-[#E8DFD1] bg-[#FAF7F2]/60 pl-9 pr-3 text-sm text-[#0B132B] placeholder:text-[#9B8E7E] focus:border-[#D4AF37] focus:bg-white focus:outline-none"
            />
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="inline-flex h-10 items-center gap-1 rounded-lg border border-[#E8DFD1] bg-[#FAF7F2] px-2">
              <span className="text-[11px] font-bold text-[#6E6354]">Reminder:</span>
              <button
                type="button"
                onClick={() => setReminderLang('en')}
                className={`rounded px-2 py-1 text-xs font-bold transition-colors ${
                  reminderLang === 'en'
                    ? 'bg-[#0B132B] text-[#F5E6C4]'
                    : 'text-[#4A433B] hover:bg-white'
                }`}
              >
                English
              </button>
              <button
                type="button"
                onClick={() => setReminderLang('bn')}
                className={`rounded px-2 py-1 text-xs font-bold transition-colors ${
                  reminderLang === 'bn'
                    ? 'bg-[#0B132B] text-[#F5E6C4]'
                    : 'text-[#4A433B] hover:bg-white'
                }`}
              >
                বাংলা / Banglish
              </button>
            </div>
            <span className="text-xs font-semibold text-[#5C5346]">
              Showing {filteredDueBills.length} open due ledger account{filteredDueBills.length === 1 ? '' : 's'}
            </span>
            {isAdmin && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleExportCsv}
                  disabled={filteredDueBills.length === 0}
                  className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#E8DFD1] bg-white px-3.5 py-2 text-xs font-bold text-[#0B132B] transition-colors hover:bg-[#FAF7F2] disabled:opacity-50"
                >
                  <Download className="h-3.5 w-3.5 text-[#B8860B]" />
                  Export CSV / Excel
                </button>
                <button
                  type="button"
                  onClick={handleExportPdf}
                  disabled={filteredDueBills.length === 0 || exportingPdf}
                  className="btn-navy inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-lg px-3.5 py-2 text-xs font-bold disabled:opacity-50"
                >
                  <FileText className="h-3.5 w-3.5 text-[#D4AF37]" />
                  {exportingPdf ? 'Exporting...' : 'Export PDF'}
                </button>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Due Ledger Table */}
      <section className="luxury-card overflow-hidden rounded-2xl">
        {filteredDueBills.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
            <Wallet className="mb-3 h-10 w-10 text-emerald-600/60" />
            <h3 className="font-display text-lg font-bold text-[#0B132B]">
              {dueBills.length === 0 ? 'Zero pending dues in Bakir Khata' : 'No matching due accounts'}
            </h3>
            <p className="mt-1 max-w-sm text-sm text-[#6E6354]">
              {dueBills.length === 0
                ? 'All customer bills and estimates are settled in full.'
                : 'Try adjusting your search query.'}
            </p>
          </div>
        ) : (
          <>
            {/* Mobile Counter Cards (< 768px — Zero Horizontal Scroll) */}
            <div className="divide-y divide-[#E8DEC8] md:hidden">
              {filteredDueBills.map((bill) => {
                const isPurono = isOpeningDueInvoice(bill);
                const khataDesc = isPurono ? getOpeningDueDescription(bill) : '';
                return (
                  <article
                    key={bill.invoiceNumber}
                    className={`space-y-3.5 p-4 ${isPurono ? 'bg-[#FEF9EC]/45' : 'bg-white'}`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-sm font-extrabold text-[#0B132B]">
                            {bill.invoiceNumber}
                          </span>
                          {isPurono ? (
                            <span className="inline-flex items-center gap-1 rounded-md border border-[#D4AF37] bg-[#FEF9EC] px-2 py-0.5 text-[11px] font-bold text-[#785106]">
                              <BookOpen className="h-3 w-3" />
                              Purono Khata
                            </span>
                          ) : bill.billMode === 'TAX_INVOICE' ? (
                            <span className="inline-flex items-center rounded-md border border-[#0B132B]/20 bg-[#0B132B] px-2 py-0.5 text-[11px] font-bold text-[#F5E6C4]">
                              Tax Invoice
                            </span>
                          ) : (
                            <span className="inline-flex items-center rounded-md border border-[#D6C7B2] bg-[#FAF7F2] px-2 py-0.5 text-[11px] font-bold text-[#0B132B]">
                              Cash Memo
                            </span>
                          )}
                        </div>
                        <div className="mt-1 font-mono text-xs text-[#6E6354] tabular-nums">
                          {formatDateDisplay(bill.date)}
                        </div>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <div className="text-sm font-bold text-[#0B132B]">
                        {bill.customerName || 'Walk-in Customer'}
                        {bill.customerId && (
                          <span className="ml-1.5 font-mono text-xs font-bold text-[#B8860B]">
                            {bill.customerId}
                          </span>
                        )}
                      </div>
                      <div className="font-mono text-xs font-semibold text-[#5C5346] tabular-nums">
                        {bill.customerMobile || 'No mobile'}
                      </div>
                      {khataDesc && (
                        <div className="mt-1.5 rounded-lg border border-[#E5D3B3] bg-white px-3 py-2 text-xs leading-snug text-[#4A433B]">
                          {khataDesc}
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-3 gap-2 rounded-xl border border-[#E8DEC8] bg-[#FAF7F2] px-3 py-2.5">
                      <div>
                        <div className="text-[10px] font-semibold uppercase tracking-wide text-[#6E6354]">
                          Total
                        </div>
                        <div className="mt-0.5 font-mono text-sm font-bold text-[#0B132B] tabular-nums">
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
                          Balance Due
                        </div>
                        <div className="mt-0.5 font-mono text-sm font-extrabold text-red-700 tabular-nums">
                          {formatINR(bill.balanceDue, false)}
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 pt-0.5">
                      <button
                        type="button"
                        onClick={() => openPaymentModal(bill)}
                        className="btn-gold inline-flex min-h-[44px] items-center justify-center gap-1.5 px-3 text-xs font-bold"
                      >
                        <IndianRupee className="h-4 w-4" />
                        Receive Due
                      </button>
                      <a
                        href={buildDueReminderWhatsAppUrl({
                          invoice: bill,
                          settings,
                          language: reminderLang,
                        })}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-[10px] bg-emerald-700 px-3 text-xs font-bold text-white hover:bg-emerald-800"
                      >
                        <MessageCircle className="h-4 w-4" />
                        WhatsApp
                      </a>
                      <button
                        type="button"
                        onClick={() => onOpenPaymentLedger(bill)}
                        className="btn-navy inline-flex min-h-[42px] items-center justify-center gap-1.5 px-3 text-xs font-bold"
                      >
                        <History className="h-3.5 w-3.5 text-[#D4AF37]" />
                        Ledger
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenBillPreview(bill, settings.defaultPrintSize)}
                        className="btn-secondary inline-flex min-h-[42px] items-center justify-center gap-1.5 px-3 text-xs font-bold"
                      >
                        <Printer className="h-3.5 w-3.5 text-[#B8860B]" />
                        Print Bill
                      </button>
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
                    <th className="py-3.5 pl-5 pr-3">Date &amp; Invoice</th>
                    <th className="px-3 py-3.5">Customer &amp; ID</th>
                    <th className="px-3 py-3.5">Mobile</th>
                    <th className="px-3 py-3.5">Bill Type</th>
                    <th className="px-3 py-3.5 text-right">Grand Total (₹)</th>
                    <th className="px-3 py-3.5 text-right">Paid / Adv (₹)</th>
                    <th className="px-3 py-3.5 text-right">Balance Due (₹)</th>
                    <th className="py-3.5 pl-3 pr-5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E8DEC8] text-sm">
                  {filteredDueBills.map((bill) => {
                    const isPurono = isOpeningDueInvoice(bill);
                    const khataDesc = isPurono ? getOpeningDueDescription(bill) : '';
                    return (
                      <tr
                        key={bill.invoiceNumber}
                        className={`transition-colors ${
                          isPurono ? 'bg-[#FEF9EC]/45 hover:bg-[#FEF9EC]/80' : 'hover:bg-[#FEF9EC]/60'
                        }`}
                      >
                        <td className="py-3.5 pl-5 pr-3 align-top">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-sm font-bold text-[#0B132B]">
                              {bill.invoiceNumber}
                            </span>
                            {isPurono && (
                              <span className="inline-flex items-center gap-1 rounded-md border border-[#D4AF37] bg-[#FEF9EC] px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-[#785106]">
                                <BookOpen className="h-2.5 w-2.5" />
                                Purono Khata
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 font-mono text-xs text-[#6E6354] tabular-nums">
                            {formatDateDisplay(bill.date)}
                          </div>
                        </td>
                        <td className="px-3 py-3.5 align-top">
                          <div className="font-semibold text-[#0B132B]">
                            {bill.customerName || 'Walk-in Customer'}
                          </div>
                          {bill.customerId && (
                            <div className="font-mono text-xs font-bold text-[#B8860B]">
                              {bill.customerId}
                            </div>
                          )}
                          {khataDesc && (
                            <div className="mt-1.5 max-w-xs rounded-md border border-[#E5D3B3] bg-white px-2.5 py-1.5 text-xs leading-snug text-[#4A433B]">
                              {khataDesc}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-3.5 align-top font-mono text-xs font-semibold text-[#4A433B] tabular-nums">
                          {bill.customerMobile || '—'}
                        </td>
                        <td className="px-3 py-3.5 align-top">
                          {isPurono ? (
                            <span className="inline-flex items-center gap-1 rounded-md border border-[#D4AF37] bg-[#FEF9EC] px-2 py-0.5 text-[11px] font-bold text-[#785106] whitespace-nowrap">
                              Purono Khata
                            </span>
                          ) : bill.billMode === 'TAX_INVOICE' ? (
                            <span className="inline-flex items-center rounded-md border border-[#0B132B]/20 bg-[#0B132B] px-2 py-0.5 text-[11px] font-bold text-[#F5E6C4] whitespace-nowrap">
                              Tax Invoice
                            </span>
                          ) : (
                            <span className="inline-flex items-center rounded-md border border-[#D6C7B2] bg-[#FAF7F2] px-2 py-0.5 text-[11px] font-bold text-[#0B132B] whitespace-nowrap">
                              Cash Memo
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-3.5 align-top text-right font-mono font-semibold text-[#0B132B] tabular-nums">
                          {formatINR(bill.grandTotal)}
                        </td>
                        <td className="px-3 py-3.5 align-top text-right font-mono font-medium text-emerald-800 tabular-nums">
                          {formatINR(bill.amountPaid)}
                        </td>
                        <td className="px-3 py-3.5 align-top text-right font-mono text-base font-extrabold text-red-700 tabular-nums">
                          {formatINR(bill.balanceDue)}
                        </td>
                        <td className="py-3.5 pl-3 pr-5 align-top">
                          <div className="flex items-center justify-end gap-2">
                            <a
                              href={buildDueReminderWhatsAppUrl({
                                invoice: bill,
                                settings,
                                language: reminderLang,
                              })}
                              target="_blank"
                              rel="noopener noreferrer"
                              title={`Send ${reminderLang === 'bn' ? 'Bengali/Banglish' : 'English'} payment reminder on WhatsApp`}
                              className="inline-flex h-10 items-center gap-1.5 whitespace-nowrap rounded-lg bg-emerald-700 px-3.5 text-xs font-bold text-white transition-colors hover:bg-emerald-800"
                            >
                              <MessageCircle className="h-3.5 w-3.5" />
                              Send Reminder
                            </a>
                            <button
                              type="button"
                              onClick={() => openPaymentModal(bill)}
                              className="btn-gold inline-flex h-10 items-center gap-1.5 whitespace-nowrap rounded-lg px-3.5 text-xs font-bold"
                            >
                              <IndianRupee className="h-3.5 w-3.5" />
                              Receive Payment
                            </button>
                            <button
                              type="button"
                              onClick={() => onOpenPaymentLedger(bill)}
                              className="btn-navy inline-flex h-10 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-xs font-bold"
                            >
                              <History className="h-3.5 w-3.5 text-[#D4AF37]" />
                              Payment Ledger
                            </button>
                            <button
                              type="button"
                              onClick={() => onOpenBillPreview(bill, settings.defaultPrintSize)}
                              className="inline-flex h-10 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#E8DEC8] bg-white px-3 text-xs font-semibold text-[#0B132B] transition-colors hover:bg-[#FAF7F2]"
                            >
                              <Printer className="h-3.5 w-3.5 text-[#B8860B]" />
                              Bill
                            </button>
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

      {/* Receive Payment / Receipt Modal */}
      {selectedInvoice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B132B]/75 p-3 sm:p-4 backdrop-blur-xs">
          <div className="flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-[#D4AF37]/60 bg-white shadow-2xl">
            <div className="flex shrink-0 items-center justify-between border-b border-[#D4AF37]/40 bg-[#0B132B] px-5 py-4 text-white">
              <div>
                <h3 className="font-display text-lg font-bold text-[#F5E6C4]">
                  {receiptData ? 'Due Payment Receipt' : 'Receive Due Payment'}
                </h3>
                <p className="text-xs text-[#C7CDD8]">
                  Invoice {selectedInvoice.invoiceNumber} · {selectedInvoice.customerName}
                </p>
              </div>
              <button
                type="button"
                onClick={closePaymentModal}
                aria-label="Close modal"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[#F5E6C4]/80 transition-colors hover:bg-white/10 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {!receiptData ? (
              <form onSubmit={handleSubmitPayment} className="flex-1 space-y-4 overflow-y-auto p-5">
                <div className="grid grid-cols-3 gap-3 rounded-xl border border-[#E8DFD1] bg-[#FAF7F2] p-3.5 text-center">
                  <div>
                    <div className="text-[11px] font-semibold text-[#6E6354]">Grand Total</div>
                    <div className="mt-0.5 font-mono text-sm font-bold text-[#0B132B] tabular-nums">
                      {formatINR(selectedInvoice.grandTotal)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] font-semibold text-[#6E6354]">Paid So Far</div>
                    <div className="mt-0.5 font-mono text-sm font-bold text-emerald-700 tabular-nums">
                      {formatINR(selectedInvoice.amountPaid)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] font-semibold text-[#6E6354]">Balance Due</div>
                    <div className="mt-0.5 font-mono text-sm font-extrabold text-red-700 tabular-nums">
                      {formatINR(selectedInvoice.balanceDue)}
                    </div>
                  </div>
                </div>

                <div>
                  <div className="mb-1 flex items-center justify-between">
                    <label className="text-xs font-semibold text-[#4A433B]">
                      Amount Received (₹)
                    </label>
                    <button
                      type="button"
                      onClick={() => setAmountInput(String(selectedInvoice.balanceDue))}
                      className="text-xs font-bold text-[#B8860B] hover:underline"
                    >
                      Fill Full Balance
                    </button>
                  </div>
                  <input
                    type="number"
                    step="any"
                    min="1"
                    max={selectedInvoice.balanceDue}
                    required
                    value={amountInput}
                    onChange={(e) => setAmountInput(e.target.value)}
                    className="h-11 w-full rounded-lg border border-[#E8DFD1] px-3 font-mono text-base font-bold text-[#0B132B] tabular-nums focus:border-[#D4AF37] focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                      Payment Mode
                    </label>
                    <select
                      value={paymentMode}
                      onChange={(e) => setPaymentMode(e.target.value as PaymentMode)}
                      className="h-11 w-full rounded-lg border border-[#E8DFD1] bg-white px-3 text-sm font-semibold text-[#0B132B] focus:border-[#D4AF37] focus:outline-none"
                    >
                      {RECEIPT_PAYMENT_MODES.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                      Payment Date
                    </label>
                    <input
                      type="date"
                      required
                      value={paymentDate}
                      onChange={(e) => setPaymentDate(e.target.value)}
                      className="h-11 w-full rounded-lg border border-[#E8DFD1] px-3 font-mono text-sm font-medium text-[#0B132B] focus:border-[#D4AF37] focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                    Receipt Note (Optional)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g., 2nd installment via GPay"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    className="h-10 w-full rounded-lg border border-[#E8DFD1] px-3 text-sm text-[#0B132B] focus:border-[#D4AF37] focus:outline-none"
                  />
                </div>

                {formError && (
                  <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
                    {formError}
                  </div>
                )}

                <div className="flex items-center justify-end gap-2.5 border-t border-[#E8DFD1] pt-4">
                  <button
                    type="button"
                    onClick={closePaymentModal}
                    className="h-11 rounded-lg border border-[#E8DFD1] bg-white px-4 text-sm font-semibold text-[#5C5346] hover:bg-[#FAF7F2]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="btn-gold h-11 rounded-lg px-5 text-sm font-bold disabled:opacity-60"
                  >
                    {submitting ? 'Recording...' : 'Record Payment & Generate Receipt'}
                  </button>
                </div>
              </form>
            ) : (
              <div className="flex-1 space-y-4 overflow-y-auto p-5">
                <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-bold text-emerald-900">
                  <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                  Payment recorded! Remaining balance: {formatINR(receiptData.remainingBalance)}
                </div>

                {/* Pure HEX Receipt Card for Print & PDF */}
                <div
                  ref={receiptRef}
                  style={{
                    backgroundColor: '#ffffff',
                    color: '#111827',
                    border: '1px solid #d1d5db',
                    borderRadius: '6px',
                    padding: '16px',
                    fontFamily: 'Arial, Helvetica, sans-serif',
                    fontSize: '12px',
                    lineHeight: 1.45,
                    boxSizing: 'border-box',
                  }}
                >
                  <div
                    style={{
                      borderBottom: '2px solid #b45309',
                      paddingBottom: '8px',
                      marginBottom: '10px',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'flex-start',
                    }}
                  >
                    <div>
                      <div style={{ fontSize: '15px', fontWeight: 800, color: '#0f172a' }}>
                        {settings.shopName}
                      </div>
                      <div style={{ fontSize: '10px', color: '#4b5563' }}>{settings.address}</div>
                      <div style={{ fontSize: '10px', color: '#4b5563' }}>Ph: {settings.phone}</div>
                    </div>
                    <div
                      style={{
                        backgroundColor: '#0f172a',
                        color: '#ffffff',
                        padding: '4px 8px',
                        fontSize: '10px',
                        fontWeight: 700,
                        borderRadius: '4px',
                      }}
                    >
                      PAYMENT RECEIPT
                    </div>
                  </div>

                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11.5px' }}>
                    <tbody>
                      <tr>
                        <td style={{ padding: '4px 0', color: '#4b5563' }}>Invoice Reference</td>
                        <td style={{ padding: '4px 0', textAlign: 'right', fontWeight: 700 }}>
                          {receiptData.invoice.invoiceNumber}
                        </td>
                      </tr>
                      <tr>
                        <td style={{ padding: '4px 0', color: '#4b5563' }}>Customer</td>
                        <td style={{ padding: '4px 0', textAlign: 'right', fontWeight: 700 }}>
                          {receiptData.invoice.customerName}
                          {receiptData.invoice.customerId
                            ? ` (${receiptData.invoice.customerId})`
                            : ''}
                        </td>
                      </tr>
                      <tr>
                        <td style={{ padding: '4px 0', color: '#4b5563' }}>Payment Date</td>
                        <td style={{ padding: '4px 0', textAlign: 'right' }}>
                          {formatDateDisplay(receiptData.paymentDate)}
                        </td>
                      </tr>
                      <tr>
                        <td style={{ padding: '4px 0', color: '#4b5563' }}>Payment Mode</td>
                        <td style={{ padding: '4px 0', textAlign: 'right', fontWeight: 700 }}>
                          {receiptData.paymentMode}
                        </td>
                      </tr>
                      <tr style={{ borderTop: '1px solid #d1d5db' }}>
                        <td style={{ padding: '6px 0', fontWeight: 700, color: '#0f172a' }}>
                          Amount Received
                        </td>
                        <td
                          style={{
                            padding: '6px 0',
                            textAlign: 'right',
                            fontWeight: 800,
                            fontSize: '13px',
                            color: '#15803d',
                          }}
                        >
                          {formatRs(receiptData.amountReceived)}
                        </td>
                      </tr>
                      <tr style={{ borderTop: '1px solid #e5e7eb' }}>
                        <td style={{ padding: '5px 0', fontWeight: 700, color: '#374151' }}>
                          Remaining Balance Due
                        </td>
                        <td
                          style={{
                            padding: '5px 0',
                            textAlign: 'right',
                            fontWeight: 800,
                            color: receiptData.remainingBalance > 0 ? '#dc2626' : '#15803d',
                          }}
                        >
                          {formatRs(receiptData.remainingBalance)}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                  {receiptData.note && (
                    <div style={{ marginTop: '8px', fontSize: '10.5px', color: '#4b5563' }}>
                      Note: {receiptData.note}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={handleDownloadReceiptPdf}
                    className="inline-flex h-10 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#E8DFD1] bg-white px-3.5 text-xs font-bold text-[#0B132B] hover:bg-[#FAF7F2]"
                  >
                    <Download className="h-4 w-4 text-[#B8860B]" />
                    PDF Receipt
                  </button>
                  <button
                    type="button"
                    onClick={handlePrintReceipt}
                    className="btn-navy inline-flex h-10 items-center gap-1.5 whitespace-nowrap rounded-lg px-3.5 text-xs font-bold"
                  >
                    <Printer className="h-4 w-4 text-[#D4AF37]" />
                    Print Receipt
                  </button>
                  <a
                    href={buildDueReceiptWhatsAppUrl({
                      invoice: receiptData.invoice,
                      amountReceived: receiptData.amountReceived,
                      paymentMode: receiptData.paymentMode,
                      paymentDate: receiptData.paymentDate,
                      remainingBalance: receiptData.remainingBalance,
                      settings,
                    })}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex h-10 items-center gap-1.5 whitespace-nowrap rounded-lg bg-emerald-700 px-3.5 text-xs font-bold text-white hover:bg-emerald-800"
                  >
                    <MessageCircle className="h-4 w-4" />
                    WhatsApp Receipt
                  </a>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Add Purono Khata Due (Opening Balance) Modal */}
      {openingModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B132B]/75 p-4 backdrop-blur-xs">
          <div className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-[#D4AF37]/70 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#D4AF37]/40 bg-[#0B132B] px-5 py-4 text-white">
              <div>
                <h3 className="font-display text-lg font-bold text-[#F5E6C4]">
                  Add Purono Khata Due (Opening Balance)
                </h3>
                <p className="text-xs text-[#C7CDD8]">
                  Excluded from current FY New Sales &amp; GST turnover · Full WhatsApp &amp; installment tracking
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOpeningModalOpen(false)}
                aria-label="Close modal"
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[#F5E6C4]/80 hover:bg-white/10 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSubmitOpeningDue} className="space-y-4 p-5">
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <div className="relative">
                  <label className="mb-1 flex items-center justify-between text-xs font-semibold text-[#4A433B]">
                    <span>Mobile Number (Auto-fills saved)</span>
                    {pkAutoFilled && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700">
                        <UserCheck className="h-3 w-3" /> Matched
                      </span>
                    )}
                  </label>
                  <input
                    type="tel"
                    placeholder="10-digit mobile"
                    value={pkMobile}
                    onChange={(e) => handlePkMobileChange(e.target.value)}
                    onFocus={() => {
                      if (pkMobile.trim().length >= 2) setPkShowSuggestions(true);
                    }}
                    onBlur={() => setTimeout(() => setPkShowSuggestions(false), 180)}
                    className="h-11 w-full rounded-lg border border-[#D6C7B2] px-3 font-mono text-sm font-semibold text-[#0B132B] focus:border-[#B8860B] focus:outline-none"
                  />
                  {pkShowSuggestions && pkCustomerSuggestions.length > 0 && (
                    <div className="absolute left-0 right-0 top-full z-20 mt-1 overflow-hidden rounded-lg border border-[#D6C7B2] bg-white shadow-lg">
                      {pkCustomerSuggestions.map((c) => (
                        <button
                          key={c.customerId}
                          type="button"
                          onMouseDown={() => handleSelectPkCustomer(c)}
                          className="flex w-full items-center justify-between border-b border-[#E8DFD1] px-3 py-2 text-left text-xs hover:bg-[#FEF9EC] last:border-b-0"
                        >
                          <div>
                            <div className="font-bold text-[#0B132B]">{c.name}</div>
                            <div className="text-[11px] text-[#6E6354]">{c.customerId}</div>
                          </div>
                          <span className="font-mono font-semibold text-[#0B132B]">{c.mobile}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                    Customer Name *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Customer full name"
                    value={pkName}
                    onChange={(e) => setPkName(e.target.value)}
                    className="h-11 w-full rounded-lg border border-[#D6C7B2] px-3 text-sm font-medium text-[#0B132B] focus:border-[#B8860B] focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                    Purono Khata Date (When item was taken) *
                  </label>
                  <input
                    type="date"
                    required
                    value={pkDate}
                    onChange={(e) => setPkDate(e.target.value)}
                    className="h-11 w-full rounded-lg border border-[#D6C7B2] px-3 font-mono text-sm font-semibold text-[#0B132B] focus:border-[#B8860B] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                    Address (Optional)
                  </label>
                  <input
                    type="text"
                    placeholder="Locality / village"
                    value={pkAddress}
                    onChange={(e) => setPkAddress(e.target.value)}
                    className="h-11 w-full rounded-lg border border-[#D6C7B2] px-3 text-sm text-[#0B132B] focus:border-[#B8860B] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                  Detailed Item &amp; Khata Description *
                </label>
                <textarea
                  rows={3}
                  required
                  value={pkDescription}
                  onChange={(e) => setPkDescription(e.target.value)}
                  placeholder="e.g., Kaner - 2 gram - 25,000 taka dam - 21,000 paid, due 4,000"
                  className="w-full rounded-lg border border-[#D6C7B2] px-3 py-2.5 text-sm text-[#0B132B] placeholder:text-[#9B8E7E] focus:border-[#B8860B] focus:outline-none"
                />
                <p className="mt-1 text-[11px] text-[#6E6354]">
                  This exact description displays in Bakir Khata and is included inside 1-click WhatsApp reminders.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                    Total Item Value (₹) *
                  </label>
                  <input
                    type="number"
                    min="1"
                    step="any"
                    required
                    placeholder="25000"
                    value={pkTotalValue}
                    onChange={(e) => setPkTotalValue(e.target.value)}
                    className="h-11 w-full rounded-lg border border-[#D6C7B2] px-3 font-mono text-sm font-bold text-[#0B132B] tabular-nums focus:border-[#B8860B] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                    Already Paid Amount (₹)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    placeholder="21000"
                    value={pkAlreadyPaid}
                    onChange={(e) => setPkAlreadyPaid(e.target.value)}
                    className="h-11 w-full rounded-lg border border-[#D6C7B2] px-3 font-mono text-sm font-bold text-emerald-800 tabular-nums focus:border-[#B8860B] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                    Balance Due (Auto)
                  </label>
                  <div className="flex h-11 items-center justify-between rounded-lg border-2 border-red-200 bg-red-50/70 px-3 font-mono text-base font-extrabold text-red-700 tabular-nums">
                    <span>{formatINR(pkComputedBalance, false)}</span>
                  </div>
                </div>
              </div>

              {pkError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
                  {pkError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5 border-t border-[#E8DFD1] pt-4">
                <button
                  type="button"
                  onClick={() => setOpeningModalOpen(false)}
                  className="btn-secondary inline-flex h-11 items-center px-4 text-xs font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={pkSaving}
                  className="btn-gold inline-flex h-11 items-center gap-1.5 px-5 text-xs font-bold disabled:opacity-60"
                >
                  <BookOpen className="h-4 w-4" />
                  {pkSaving ? 'Saving to Khata...' : 'Save Purono Khata Due'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
