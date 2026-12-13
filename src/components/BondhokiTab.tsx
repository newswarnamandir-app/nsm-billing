import React, { useEffect, useMemo, useRef, useState } from 'react';
import html2canvas from 'html2canvas';
import { jsPDF } from 'jspdf';
import {
  Camera,
  CheckCircle2,
  Download,
  FileText,
  IndianRupee,
  LockOpen,
  MessageCircle,
  Plus,
  Printer,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  BondhokiLoan,
  BondhokiMetal,
  BondhokiPaymentEntry,
  Customer,
  PaymentMode,
  PrintSize,
  ShopSettings,
} from '../types';
import {
  buildBondhokiWhatsAppText,
  buildBondhokiWhatsAppUrl,
  calculateBondhokiInterest,
  formatDateDisplay,
  formatINR,
  formatRs,
  generateNextTicketNo,
  round2,
  round3,
  sanitizeIndianMobile,
} from '../utils/calculations';
import { exportRowsToCsvWithBom, exportSummaryReportPdf } from '../utils/exportUtils';
import { compressImageFileToBase64, estimateBase64Kb } from '../utils/imageCompression';

interface BondhokiTabProps {
  loans: BondhokiLoan[];
  customers: Customer[];
  settings: ShopSettings;
  isAdmin: boolean;
  initialStatusFilter?: 'ACTIVE' | 'RELEASED' | 'ALL';
  openNewTrigger?: number;
  onSaveLoan: (loan: BondhokiLoan) => Promise<void>;
  onNotify?: (text: string, tone?: 'success' | 'info' | 'error') => void;
}

const PURE_HEX_BONDHOKI_CSS = `
  * {
    box-sizing: border-box;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  html, body {
    margin: 0;
    padding: 0;
    background-color: #ffffff;
    color: #111827;
    font-family: Arial, Helvetica, sans-serif;
  }
  table {
    border-collapse: collapse;
    width: 100%;
  }
`;

const METALS: BondhokiMetal[] = ['Gold 22K', 'Gold 18K', 'Gold 14K', 'Silver'];
const PAYMENT_MODES: PaymentMode[] = ['Cash', 'UPI', 'Card', 'Bank Transfer'];

function addMonthsIso(isoDate: string, months: number): string {
  const d = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(d.getTime())) return isoDate;
  d.setMonth(d.getMonth() + months);
  return d.toISOString().slice(0, 10);
}

export const BondhokiTab: React.FC<BondhokiTabProps> = ({
  loans,
  customers,
  settings,
  isAdmin,
  initialStatusFilter,
  openNewTrigger,
  onSaveLoan,
  onNotify,
}) => {
  const today = new Date().toISOString().slice(0, 10);
  const defaultInterestStr = String(settings.defaultBondhokiInterestRate ?? 2);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ACTIVE' | 'RELEASED' | 'ALL'>(
    initialStatusFilter || 'ACTIVE'
  );
  const [exportingLedgerPdf, setExportingLedgerPdf] = useState(false);

  // New Loan Modal State
  const [showNewModal, setShowNewModal] = useState(false);
  const [ticketNo, setTicketNo] = useState('');
  const [loanDate, setLoanDate] = useState(today);
  const [dueDate, setDueDate] = useState(() => addMonthsIso(today, 6));
  const [customerName, setCustomerName] = useState('');
  const [customerMobile, setCustomerMobile] = useState('');
  const [customerAddress, setCustomerAddress] = useState('');
  const [kycId, setKycId] = useState('');
  const [itemPhotoBase64, setItemPhotoBase64] = useState('');
  const [itemDescription, setItemDescription] = useState('');
  const [metal, setMetal] = useState<BondhokiMetal>('Gold 22K');
  const [grossWeight, setGrossWeight] = useState('');
  const [netWeight, setNetWeight] = useState('');
  const [estimatedValue, setEstimatedValue] = useState('');
  const [principalAmount, setPrincipalAmount] = useState('');
  const [monthlyInterestRate, setMonthlyInterestRate] = useState(defaultInterestStr);
  const [newFormError, setNewFormError] = useState<string | null>(null);
  const [savingLoan, setSavingLoan] = useState(false);

  useEffect(() => {
    if (initialStatusFilter) {
      setStatusFilter(initialStatusFilter);
    }
  }, [initialStatusFilter]);

  useEffect(() => {
    if (openNewTrigger && openNewTrigger > 0) {
      openNewLoanModal();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openNewTrigger]);

  // Interest / Part-Principal Payment Modal
  const [payingLoan, setPayingLoan] = useState<BondhokiLoan | null>(null);
  const [payDate, setPayDate] = useState(today);
  const [payInterest, setPayInterest] = useState('');
  const [payPrincipal, setPayPrincipal] = useState('');
  const [payMode, setPayMode] = useState<PaymentMode>('Cash');
  const [payNote, setPayNote] = useState('');
  const [payError, setPayError] = useState<string | null>(null);

  // Close & Release Modal
  const [releasingLoan, setReleasingLoan] = useState<BondhokiLoan | null>(null);
  const [releaseDate, setReleaseDate] = useState(today);
  const [releaseMode, setReleaseMode] = useState<PaymentMode>('Cash');
  const [releaseNote, setReleaseNote] = useState('Final Settlement & Gold Released');

  // Print / PDF / WhatsApp Parchi Modal
  const [previewLoan, setPreviewLoan] = useState<BondhokiLoan | null>(null);
  const [printSize, setPrintSize] = useState<PrintSize>(settings.defaultPrintSize || 'A5');
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [sharingPdf, setSharingPdf] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const printAreaRef = useRef<HTMLDivElement | null>(null);

  const kpi = useMemo(() => {
    let activePrincipalLent = 0;
    let activeCount = 0;
    let totalInterestCollected = 0;
    let activeGoldWt = 0;

    for (const loan of loans) {
      totalInterestCollected += Number(loan.interestPaid) || 0;
      if (loan.status === 'ACTIVE') {
        activeCount += 1;
        const remPrincipal = Math.max(
          0,
          (Number(loan.principalAmount) || 0) - (Number(loan.principalRepaid) || 0)
        );
        activePrincipalLent += remPrincipal;
        activeGoldWt += Number(loan.netWeight) || 0;
      }
    }

    return {
      activePrincipalLent: round2(activePrincipalLent),
      activeCount,
      totalInterestCollected: round2(totalInterestCollected),
      activeGoldWt: round2(activeGoldWt),
    };
  }, [loans]);

  const filteredLoans = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...loans]
      .filter((l) => {
        if (statusFilter !== 'ALL' && l.status !== statusFilter) return false;
        if (!q) return true;
        return (
          l.ticketNo.toLowerCase().includes(q) ||
          l.customerName.toLowerCase().includes(q) ||
          l.customerMobile.toLowerCase().includes(q) ||
          l.kycId.toLowerCase().includes(q) ||
          l.itemDescription.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (a.status !== b.status) return a.status === 'ACTIVE' ? -1 : 1;
        return (b.loanDate || '').localeCompare(a.loanDate || '');
      });
  }, [loans, search, statusFilter]);

  const openNewLoanModal = () => {
    const nowDate = new Date().toISOString().slice(0, 10);
    setTicketNo(generateNextTicketNo(loans));
    setLoanDate(nowDate);
    setDueDate(addMonthsIso(nowDate, 6));
    setCustomerName('');
    setCustomerMobile('');
    setCustomerAddress('');
    setKycId('');
    setItemPhotoBase64('');
    setItemDescription('');
    setMetal('Gold 22K');
    setGrossWeight('');
    setNetWeight('');
    setEstimatedValue('');
    setPrincipalAmount('');
    setMonthlyInterestRate(String(settings.defaultBondhokiInterestRate ?? 2));
    setNewFormError(null);
    setShowNewModal(true);
  };

  const handleCustomerMobileInput = (val: string) => {
    setCustomerMobile(val);
    const cleaned = sanitizeIndianMobile(val);
    if (cleaned.length === 10) {
      const match = customers.find((c) => sanitizeIndianMobile(c.mobile) === cleaned);
      if (match) {
        if (!customerName.trim()) setCustomerName(match.name);
        if (!customerAddress.trim() && match.address) setCustomerAddress(match.address);
        if (!kycId.trim()) {
          if (match.aadhaar) setKycId(`Aadhaar: ${match.aadhaar}`);
          else if (match.pan) setKycId(`PAN: ${match.pan}`);
        }
      }
    }
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageFileToBase64(file, {
        maxWidth: 400,
        quality: 0.6,
        maxBytes: 24500,
      });
      setItemPhotoBase64(compressed);
      const kb = estimateBase64Kb(compressed);
      onNotify?.(`Item photo compressed (${kb} KB) for Google Sheet sync.`, 'success');
    } catch (err) {
      onNotify?.(
        err instanceof Error ? err.message : 'Failed to process item photo.',
        'error'
      );
    } finally {
      e.target.value = '';
    }
  };

  const handleCreateLoan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerName.trim()) {
      setNewFormError('Customer Name is required.');
      return;
    }
    if (!kycId.trim()) {
      setNewFormError('Mandatory Aadhaar / PAN (KYC ID) is required for Bondhoki.');
      return;
    }
    if (!itemDescription.trim()) {
      setNewFormError('Pledged Item Description is required.');
      return;
    }
    const prin = round2(Number(principalAmount) || 0);
    if (prin <= 0) {
      setNewFormError('Principal Loan Amount must be greater than 0.');
      return;
    }

    setNewFormError(null);
    setSavingLoan(true);
    const nowIso = new Date().toISOString();
    const newLoan: BondhokiLoan = {
      id: `loan-${Date.now()}`,
      ticketNo: ticketNo.trim() || generateNextTicketNo(loans),
      loanDate: loanDate || today,
      dueDate: dueDate || addMonthsIso(loanDate || today, 6),
      customerName: customerName.trim(),
      customerMobile: customerMobile.trim(),
      customerAddress: customerAddress.trim(),
      kycId: kycId.trim(),
      itemPhotoBase64: itemPhotoBase64 || undefined,
      itemDescription: itemDescription.trim(),
      metal,
      grossWeight: round3(Math.max(0, Number(grossWeight) || 0)),
      netWeight: round3(Math.max(0, Number(netWeight) || 0)),
      estimatedValue: Math.max(0, Number(estimatedValue) || 0),
      principalAmount: prin,
      monthlyInterestRate: Math.max(0, Number(monthlyInterestRate) || 0),
      interestPaid: 0,
      principalRepaid: 0,
      paymentHistory: [],
      status: 'ACTIVE',
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    await onSaveLoan(newLoan);
    setSavingLoan(false);
    setShowNewModal(false);
    setPreviewLoan(newLoan);
  };

  const openPayModal = (loan: BondhokiLoan) => {
    const calc = calculateBondhokiInterest(loan);
    const pendingInterest = Math.max(0, round2(calc.accruedInterest - (Number(loan.interestPaid) || 0)));
    setPayingLoan(loan);
    setPayDate(new Date().toISOString().slice(0, 10));
    setPayInterest(pendingInterest > 0 ? String(pendingInterest) : '');
    setPayPrincipal('');
    setPayMode('Cash');
    setPayNote('');
    setPayError(null);
  };

  const handleRecordLoanPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payingLoan) return;
    const intAmt = Math.max(0, round2(Number(payInterest) || 0));
    const prinAmt = Math.max(0, round2(Number(payPrincipal) || 0));
    if (intAmt <= 0 && prinAmt <= 0) {
      setPayError('Enter either Interest Paid or Principal Repaid amount.');
      return;
    }

    const remPrincipal = Math.max(
      0,
      round2((Number(payingLoan.principalAmount) || 0) - (Number(payingLoan.principalRepaid) || 0))
    );
    if (prinAmt > remPrincipal + 0.01) {
      setPayError(`Principal repayment cannot exceed remaining principal (${formatINR(remPrincipal)}).`);
      return;
    }

    setPayError(null);
    setSavingLoan(true);
    const entry: BondhokiPaymentEntry = {
      id: `bl-pay-${Date.now()}`,
      date: payDate || today,
      interestPaid: intAmt,
      principalPaid: prinAmt,
      mode: payMode,
      note:
        payNote.trim() ||
        (intAmt > 0 && prinAmt > 0
          ? 'Interest + Part-Principal'
          : intAmt > 0
            ? 'Interest Payment'
            : 'Part-Principal Repayment'),
    };

    const updatedLoan: BondhokiLoan = {
      ...payingLoan,
      interestPaid: round2((Number(payingLoan.interestPaid) || 0) + intAmt),
      principalRepaid: round2((Number(payingLoan.principalRepaid) || 0) + prinAmt),
      paymentHistory: [...(payingLoan.paymentHistory || []), entry],
      updatedAt: new Date().toISOString(),
    };

    await onSaveLoan(updatedLoan);
    setSavingLoan(false);
    setPayingLoan(null);
  };

  const openReleaseModal = (loan: BondhokiLoan) => {
    setReleasingLoan(loan);
    setReleaseDate(new Date().toISOString().slice(0, 10));
    setReleaseMode('Cash');
    setReleaseNote('Final Settlement & Gold Released');
  };

  const handleConfirmRelease = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!releasingLoan) return;

    setSavingLoan(true);
    const calc = calculateBondhokiInterest(releasingLoan, releaseDate);
    const pendingInterest = Math.max(
      0,
      round2(calc.accruedInterest - (Number(releasingLoan.interestPaid) || 0))
    );
    const remainingPrincipal = Math.max(
      0,
      round2((Number(releasingLoan.principalAmount) || 0) - (Number(releasingLoan.principalRepaid) || 0))
    );

    const nextHistory = [...(releasingLoan.paymentHistory || [])];
    if (pendingInterest > 0 || remainingPrincipal > 0) {
      nextHistory.push({
        id: `bl-rel-${Date.now()}`,
        date: releaseDate || today,
        interestPaid: pendingInterest,
        principalPaid: remainingPrincipal,
        mode: releaseMode,
        note: releaseNote.trim() || 'Final Settlement & Gold Released',
      });
    }

    const updatedLoan: BondhokiLoan = {
      ...releasingLoan,
      interestPaid: round2((Number(releasingLoan.interestPaid) || 0) + pendingInterest),
      principalRepaid: round2((Number(releasingLoan.principalRepaid) || 0) + remainingPrincipal),
      paymentHistory: nextHistory,
      status: 'RELEASED',
      releasedDate: releaseDate || today,
      updatedAt: new Date().toISOString(),
    };

    await onSaveLoan(updatedLoan);
    setSavingLoan(false);
    setReleasingLoan(null);
    setPreviewLoan(updatedLoan);
  };

  const buildParchiPdf = async (): Promise<jsPDF> => {
    const el = printAreaRef.current;
    if (!el) throw new Error('Receipt layout not ready.');

    const canvas = await html2canvas(el, {
      scale: 2,
      useCORS: true,
      allowTaint: true,
      backgroundColor: '#ffffff',
      logging: false,
      onclone: (clonedDoc) => {
        clonedDoc.querySelectorAll('style, link[rel="stylesheet"]').forEach((n) => n.remove());
        const styleEl = clonedDoc.createElement('style');
        styleEl.textContent = PURE_HEX_BONDHOKI_CSS;
        clonedDoc.head.appendChild(styleEl);

        const target = clonedDoc.getElementById('bondhoki-print-area');
        if (target) {
          clonedDoc.body.style.backgroundColor = '#ffffff';
          clonedDoc.body.style.color = '#111827';
          target.style.boxShadow = 'none';
        }
      },
    });

    const imgData = canvas.toDataURL('image/jpeg', 0.98);
    const pdf = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: printSize === 'A5' ? 'a5' : 'a4',
    });

    const pageW = pdf.internal.pageSize.getWidth();
    const pageH = pdf.internal.pageSize.getHeight();
    const margin = 2;
    const maxW = pageW - margin * 2;
    const maxH = pageH - margin * 2;

    let drawW = maxW;
    let drawH = (canvas.height * drawW) / canvas.width;
    if (drawH > maxH) {
      drawH = maxH;
      drawW = (canvas.width * drawH) / canvas.height;
    }
    pdf.addImage(imgData, 'JPEG', (pageW - drawW) / 2, margin, drawW, drawH);
    return pdf;
  };

  const handleDownloadParchiPdf = async () => {
    if (!previewLoan) return;
    setDownloadingPdf(true);
    setPreviewError(null);
    try {
      const pdf = await buildParchiPdf();
      const suffix = previewLoan.status === 'RELEASED' ? 'Release_Receipt' : 'Girvi_Parchi';
      pdf.save(`${previewLoan.ticketNo}_${suffix}_${printSize}.pdf`);
    } catch (err) {
      setPreviewError(err instanceof Error ? err.message : 'PDF generation failed.');
    } finally {
      setDownloadingPdf(false);
    }
  };

  const handlePrintParchi = () => {
    const el = printAreaRef.current;
    if (!el || !previewLoan) return;
    const win = window.open('', '_blank', 'width=900,height=1000');
    if (!win) {
      window.print();
      return;
    }
    const isA5 = printSize === 'A5';
    const pageRule = isA5
      ? '@page { size: A5 portrait; margin: 6mm; }'
      : '@page { size: A4 portrait; margin: 10mm; }';
    win.document.open();
    win.document.write(`<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>${previewLoan.ticketNo} - Bondhoki Parchi</title>
    <style>
      ${pageRule}
      ${PURE_HEX_BONDHOKI_CSS}
      #bondhoki-print-area {
        width: 100% !important;
        max-width: 100% !important;
        padding: ${isA5 ? '4mm' : '6mm'} !important;
        border: 1px solid #d1d5db !important;
      }
    </style>
  </head>
  <body>
    ${el.outerHTML}
    <script>
      window.onload = function() {
        setTimeout(function() { window.focus(); window.print(); }, 250);
      };
    </script>
  </body>
</html>`);
    win.document.close();
  };

  const handleShareParchiWhatsApp = async () => {
    if (!previewLoan) return;
    setSharingPdf(true);
    setPreviewError(null);
    try {
      const pdf = await buildParchiPdf();
      const blob = pdf.output('blob');
      const safeTicket = previewLoan.ticketNo.replace(/[^a-zA-Z0-9_-]/g, '_');
      const filename = `${safeTicket}_${previewLoan.status === 'RELEASED' ? 'Release' : 'Parchi'}.pdf`;
      const pdfFile = new File([blob], filename, { type: 'application/pdf' });
      const text = buildBondhokiWhatsAppText(previewLoan, settings);

      if (
        typeof navigator !== 'undefined' &&
        typeof navigator.canShare === 'function' &&
        typeof navigator.share === 'function'
      ) {
        try {
          if (navigator.canShare({ files: [pdfFile] })) {
            await navigator.share({
              files: [pdfFile],
              title: previewLoan.ticketNo,
              text,
            });
            setSharingPdf(false);
            return;
          }
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') {
            setSharingPdf(false);
            return;
          }
        }
      }

      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);

      onNotify?.('Parchi PDF downloaded! Drag & drop it into WhatsApp opening now...', 'info');
      const waUrl = buildBondhokiWhatsAppUrl(previewLoan, settings);
      setTimeout(() => {
        window.open(waUrl, '_blank', 'noopener,noreferrer');
      }, 800);
    } catch (err) {
      setPreviewError(err instanceof Error ? err.message : 'WhatsApp share failed.');
    } finally {
      setSharingPdf(false);
    }
  };

  const handleExportCsv = () => {
    exportRowsToCsvWithBom(
      'Bondhoki_Girvi_Ledger',
      [
        'Ticket No',
        'Status',
        'Loan Date',
        'Due/Release Date',
        'Customer Name',
        'Mobile',
        'KYC ID',
        'Pledged Item',
        'Metal',
        'Net Wt (gm)',
        'Principal (Rs)',
        'Monthly Rate (%)',
        'Accrued Interest (Rs)',
        'Interest Paid (Rs)',
        'Net Release Amt (Rs)',
      ],
      filteredLoans.map((l) => {
        const calc = calculateBondhokiInterest(l);
        return [
          l.ticketNo,
          l.status,
          l.loanDate,
          l.status === 'RELEASED' ? l.releasedDate || '' : l.dueDate,
          l.customerName,
          l.customerMobile || '',
          l.kycId,
          l.itemDescription,
          l.metal,
          (Number(l.netWeight) || 0).toFixed(3),
          (Number(l.principalAmount) || 0).toFixed(2),
          l.monthlyInterestRate,
          calc.accruedInterest.toFixed(2),
          (Number(l.interestPaid) || 0).toFixed(2),
          l.status === 'RELEASED' ? '0.00' : calc.netReleaseAmount.toFixed(2),
        ];
      })
    );
  };

  const handleExportPdf = async () => {
    setExportingLedgerPdf(true);
    try {
      await exportSummaryReportPdf({
        filenamePrefix: 'Bondhoki_Girvi_Report',
        title: 'BONDHOKI (GIRVI) LEDGER',
        subtitle: `Filter: ${statusFilter}`,
        settings,
        kpis: [
          { label: 'Active Principal Lent', value: formatRs(kpi.activePrincipalLent) },
          { label: 'Active Pledges', value: `${kpi.activeCount} (${kpi.activeGoldWt.toFixed(3)} gm)` },
          { label: 'Total Interest Collected', value: formatRs(kpi.totalInterestCollected) },
        ],
        headers: [
          'Ticket No',
          'Status',
          'Loan Date',
          'Customer',
          'Item & Net Wt',
          'Principal',
          'Accrued Int.',
          'Net Release',
        ],
        rows: filteredLoans.map((l) => {
          const calc = calculateBondhokiInterest(l);
          return [
            l.ticketNo,
            l.status,
            formatDateDisplay(l.loanDate),
            `${l.customerName} (${l.customerMobile || '-'})`,
            `${l.itemDescription} (${(Number(l.netWeight) || 0).toFixed(3)}gm)`,
            formatRs(l.principalAmount),
            formatRs(calc.accruedInterest),
            l.status === 'RELEASED' ? 'Settled' : formatRs(calc.netReleaseAmount),
          ];
        }),
        rightAlignCols: [5, 6, 7],
      });
    } finally {
      setExportingLedgerPdf(false);
    }
  };

  const previewCalc = previewLoan ? calculateBondhokiInterest(previewLoan) : null;
  const isA5 = printSize === 'A5';

  return (
    <div className="space-y-5">
      {/* Top 3 Dashboard KPI Cards */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="luxury-card rounded-2xl p-5">
          <div className="text-xs font-semibold text-[#6E6354]">
            Total Active Principal Lent (₹)
          </div>
          <div className="mt-1.5 font-mono text-2xl font-extrabold text-[#0B132B] tabular-nums">
            {formatINR(kpi.activePrincipalLent)}
          </div>
          <div className="mt-1 text-xs text-[#8A7E6E]">
            Net principal currently pledged out
          </div>
        </div>

        <div className="luxury-card rounded-2xl p-5">
          <div className="text-xs font-semibold text-[#6E6354]">Total Active Pledges</div>
          <div className="mt-1.5 font-mono text-2xl font-extrabold text-[#B8860B] tabular-nums">
            {kpi.activeCount} Pledge{kpi.activeCount === 1 ? '' : 's'}
          </div>
          <div className="mt-1 font-mono text-xs text-[#6E6354] tabular-nums">
            {kpi.activeGoldWt.toFixed(3)} gm total net metal held
          </div>
        </div>

        <div className="luxury-card rounded-2xl p-5">
          <div className="text-xs font-semibold text-[#6E6354]">
            Total Interest Collected (₹)
          </div>
          <div className="mt-1.5 font-mono text-2xl font-extrabold text-emerald-700 tabular-nums">
            {formatINR(kpi.totalInterestCollected)}
          </div>
          <div className="mt-1 text-xs text-[#8A7E6E]">
            Cumulative interest received across all Girvi tickets
          </div>
        </div>
      </section>

      {/* Search, Filter & "+ New Bondhoki Entry" Bar */}
      <section className="luxury-card flex flex-col gap-3 rounded-2xl p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9B8E7E]" />
          <input
            type="text"
            placeholder="Search Ticket No, Customer, Mobile, KYC ID, or Item..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-11 w-full rounded-lg border border-[#E8DFD1] bg-[#FAF7F2]/60 pl-9 pr-3 text-sm text-[#0B132B] placeholder:text-[#9B8E7E] focus:border-[#D4AF37] focus:bg-white focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 rounded-lg border border-[#E8DFD1] bg-[#FAF7F2] p-1">
            {(
              [
                { id: 'ACTIVE', label: 'Active Pledges' },
                { id: 'RELEASED', label: 'Released' },
                { id: 'ALL', label: 'All Entries' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setStatusFilter(f.id)}
                className={`min-h-[38px] whitespace-nowrap rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                  statusFilter === f.id
                    ? 'bg-[#0B132B] text-[#F5E6C4] shadow-xs'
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
                disabled={filteredLoans.length === 0}
                className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#E8DFD1] bg-white px-3.5 py-2 text-xs font-bold text-[#0B132B] transition-colors hover:bg-[#FAF7F2] disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5 text-[#B8860B]" />
                Export CSV / Excel
              </button>
              <button
                type="button"
                onClick={handleExportPdf}
                disabled={filteredLoans.length === 0 || exportingLedgerPdf}
                className="btn-navy inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-lg px-3.5 py-2 text-xs font-bold disabled:opacity-50"
              >
                <FileText className="h-3.5 w-3.5 text-[#D4AF37]" />
                {exportingLedgerPdf ? 'Exporting...' : 'Export PDF'}
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={openNewLoanModal}
            className="btn-gold inline-flex min-h-[42px] items-center gap-1.5 whitespace-nowrap rounded-lg px-4 py-2 text-xs font-bold sm:text-sm"
          >
            <Plus className="h-4 w-4" />
            New Bondhoki Entry
          </button>
        </div>
      </section>

      {/* Active Bondhoki Ledger Table */}
      <section className="luxury-card overflow-hidden rounded-2xl">
        {filteredLoans.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
            <ShieldCheck className="mb-3 h-10 w-10 text-[#D4AF37]/60" />
            <h3 className="font-display text-lg font-bold text-[#0B132B]">
              {loans.length === 0 ? 'No Bondhoki (Girvi) entries yet' : 'No matching Girvi tickets'}
            </h3>
            <p className="mt-1 max-w-sm text-sm text-[#6E6354]">
              {loans.length === 0
                ? 'Click "+ New Bondhoki Entry" to record a pledged gold or silver loan with KYC & live interest tracking.'
                : 'Try adjusting your search or status filter.'}
            </p>
            <button
              type="button"
              onClick={openNewLoanModal}
              className="btn-gold mt-4 inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-bold"
            >
              <Plus className="h-4 w-4" />
              New Bondhoki Entry
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1160px] border-collapse text-left">
              <thead>
                <tr className="border-b border-[#D4AF37]/40 bg-[#0B132B] text-xs font-bold text-[#F5E6C4]">
                  <th className="py-3.5 pl-5 pr-3">Ticket &amp; Dates</th>
                  <th className="px-3 py-3.5">Customer &amp; KYC</th>
                  <th className="px-3 py-3.5">Pledged Item</th>
                  <th className="px-3 py-3.5 text-right">Principal &amp; Rate</th>
                  <th className="px-3 py-3.5 text-right">Elapsed &amp; Accrued Int.</th>
                  <th className="px-3 py-3.5 text-right">Paid (Int / Prin)</th>
                  <th className="px-3 py-3.5 text-right">Net Release Amt (₹)</th>
                  <th className="py-3.5 pl-3 pr-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E8DFD1] text-sm">
                {filteredLoans.map((loan) => {
                  const calc = calculateBondhokiInterest(loan);
                  const isReleased = loan.status === 'RELEASED';
                  return (
                    <tr key={loan.id} className="transition-colors hover:bg-[#FEF9EC]/60">
                      <td className="py-3.5 pl-5 pr-3">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-sm font-extrabold text-[#0B132B]">
                            {loan.ticketNo}
                          </span>
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                              isReleased
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-[#FEF9EC] border border-[#D4AF37]/50 text-[#785106]'
                            }`}
                          >
                            {isReleased ? 'RELEASED' : 'ACTIVE'}
                          </span>
                        </div>
                        <div className="mt-0.5 font-mono text-xs text-[#6E6354] tabular-nums">
                          {formatDateDisplay(loan.loanDate)} →{' '}
                          {isReleased && loan.releasedDate
                            ? `Rel: ${formatDateDisplay(loan.releasedDate)}`
                            : `Due: ${formatDateDisplay(loan.dueDate)}`}
                        </div>
                      </td>

                      <td className="px-3 py-3.5">
                        <div className="font-semibold text-[#0B132B]">{loan.customerName}</div>
                        <div className="font-mono text-xs text-[#5C5346] tabular-nums">
                          {loan.customerMobile || 'No Mobile'} · {loan.kycId}
                        </div>
                      </td>

                      <td className="px-3 py-3.5">
                        <div className="flex items-center gap-2.5">
                          {loan.itemPhotoBase64 && (
                            <img
                              src={loan.itemPhotoBase64}
                              alt={loan.itemDescription}
                              className="h-10 w-10 shrink-0 rounded-md border border-[#E8DFD1] object-cover"
                            />
                          )}
                          <div>
                            <div className="font-medium text-[#0B132B]">
                              {loan.itemDescription}
                            </div>
                            <div className="font-mono text-xs text-[#6E6354] tabular-nums">
                              {loan.metal} · Gross {(Number(loan.grossWeight) || 0).toFixed(3)}gm ·
                              Net {(Number(loan.netWeight) || 0).toFixed(3)}gm
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="px-3 py-3.5 text-right">
                        <div className="font-mono font-bold text-[#0B132B] tabular-nums">
                          {formatINR(loan.principalAmount)}
                        </div>
                        <div className="font-mono text-xs text-[#B8860B] tabular-nums">
                          @ {loan.monthlyInterestRate}% / month
                        </div>
                      </td>

                      <td className="px-3 py-3.5 text-right">
                        <div className="font-mono font-bold text-[#0B132B] tabular-nums">
                          {formatINR(calc.accruedInterest)}
                        </div>
                        <div className="font-mono text-xs text-[#6E6354] tabular-nums">
                          {calc.daysElapsed}d ({calc.monthsElapsed.toFixed(2)} mos)
                        </div>
                      </td>

                      <td className="px-3 py-3.5 text-right font-mono text-xs tabular-nums">
                        <div className="font-semibold text-emerald-700">
                          Int: {formatINR(loan.interestPaid, false)}
                        </div>
                        <div className="text-[#5C5346]">
                          Prin: {formatINR(loan.principalRepaid, false)}
                        </div>
                      </td>

                      <td className="px-3 py-3.5 text-right">
                        {isReleased ? (
                          <span className="font-mono text-xs font-bold text-emerald-700">
                            Settled (₹0.00)
                          </span>
                        ) : (
                          <span className="font-mono text-base font-extrabold text-red-700 tabular-nums">
                            {formatINR(calc.netReleaseAmount)}
                          </span>
                        )}
                      </td>

                      <td className="py-3.5 pl-3 pr-5">
                        <div className="flex items-center justify-end gap-1.5">
                          {!isReleased && (
                            <>
                              <button
                                type="button"
                                onClick={() => openPayModal(loan)}
                                className="btn-gold inline-flex h-9 items-center gap-1 whitespace-nowrap rounded-lg px-3 text-xs font-bold"
                              >
                                <IndianRupee className="h-3.5 w-3.5" />
                                Pay Int./Prin.
                              </button>
                              <button
                                type="button"
                                onClick={() => openReleaseModal(loan)}
                                className="btn-navy inline-flex h-9 items-center gap-1 whitespace-nowrap rounded-lg px-3 text-xs font-bold"
                              >
                                <LockOpen className="h-3.5 w-3.5 text-[#D4AF37]" />
                                Release
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => setPreviewLoan(loan)}
                            className="inline-flex h-9 items-center gap-1 whitespace-nowrap rounded-lg border border-[#E8DFD1] bg-white px-3 text-xs font-semibold text-[#0B132B] hover:bg-[#FAF7F2]"
                          >
                            <Printer className="h-3.5 w-3.5 text-[#B8860B]" />
                            {isReleased ? 'Receipt' : 'Parchi'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* + NEW BONDHOKI ENTRY MODAL */}
      {showNewModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B132B]/75 p-4 backdrop-blur-xs">
          <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-[#D4AF37]/60 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#D4AF37]/40 bg-[#0B132B] px-5 py-4 text-white">
              <div>
                <h3 className="font-display text-lg font-bold text-[#F5E6C4]">
                  New Bondhoki (Girvi) Loan Entry
                </h3>
                <p className="text-xs text-[#C7CDD8]">
                  Record pledged jewellery, KYC verification &amp; monthly interest terms
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowNewModal(false)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[#F5E6C4]/80 hover:bg-white/10 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleCreateLoan} className="flex-1 space-y-5 overflow-y-auto p-5">
              {/* Ticket & Dates */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Loan Ticket No
                  </label>
                  <input
                    type="text"
                    required
                    value={ticketNo}
                    onChange={(e) => setTicketNo(e.target.value)}
                    className="h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-sm font-bold text-slate-900 focus:border-amber-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Loan Date
                  </label>
                  <input
                    type="date"
                    required
                    value={loanDate}
                    onChange={(e) => setLoanDate(e.target.value)}
                    className="h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-xs text-slate-900 focus:border-amber-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Due / Maturity Date
                  </label>
                  <input
                    type="date"
                    required
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-xs text-slate-900 focus:border-amber-600 focus:outline-none"
                  />
                </div>
              </div>

              {/* Customer & Mandatory KYC */}
              <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Mobile Number
                  </label>
                  <input
                    type="tel"
                    placeholder="10-digit mobile"
                    value={customerMobile}
                    onChange={(e) => handleCustomerMobileInput(e.target.value)}
                    className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-sm text-slate-900 focus:border-amber-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Customer Name *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Full Name"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-900 focus:border-amber-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Mandatory Aadhaar / PAN (KYC ID) *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g., Aadhaar 4829-1920-3812 or PAN ABCDE1234F"
                    value={kycId}
                    onChange={(e) => setKycId(e.target.value)}
                    className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-xs font-semibold text-slate-900 focus:border-amber-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Customer Address
                  </label>
                  <input
                    type="text"
                    placeholder="Full residential address"
                    value={customerAddress}
                    onChange={(e) => setCustomerAddress(e.target.value)}
                    className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-amber-600 focus:outline-none"
                  />
                </div>
              </div>

              {/* Pledged Item Details & Photo */}
              <div className="space-y-3 rounded-xl border border-slate-200 p-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                  <div className="sm:col-span-6">
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Pledged Item Description *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="e.g., 22K Gold Haar & 2 Churi"
                      value={itemDescription}
                      onChange={(e) => setItemDescription(e.target.value)}
                      className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm font-semibold text-slate-900 focus:border-amber-600 focus:outline-none"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Metal
                    </label>
                    <select
                      value={metal}
                      onChange={(e) => setMetal(e.target.value as BondhokiMetal)}
                      className="h-10 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm font-semibold text-slate-900 focus:border-amber-600 focus:outline-none"
                    >
                      {METALS.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-3">
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Item Photo (Optional)
                    </label>
                    <div className="flex items-center gap-2">
                      <label className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-3 text-xs font-semibold text-slate-800 hover:bg-slate-100">
                        <Camera className="h-3.5 w-3.5" />
                        {itemPhotoBase64 ? 'Change' : 'Upload'}
                        <input
                          type="file"
                          accept="image/*"
                          onChange={handlePhotoUpload}
                          className="hidden"
                        />
                      </label>
                      {itemPhotoBase64 && (
                        <img
                          src={itemPhotoBase64}
                          alt="Item preview"
                          className="h-10 w-10 rounded border border-slate-200 object-cover"
                        />
                      )}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Gross Weight (gm)
                    </label>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      placeholder="0.000"
                      value={grossWeight}
                      onChange={(e) => setGrossWeight(e.target.value)}
                      className="h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-sm tabular-nums focus:border-amber-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Net Weight (gm)
                    </label>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      placeholder="0.000"
                      value={netWeight}
                      onChange={(e) => setNetWeight(e.target.value)}
                      className="h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-sm tabular-nums focus:border-amber-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Estimated Market Value (₹)
                    </label>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      placeholder="0"
                      value={estimatedValue}
                      onChange={(e) => setEstimatedValue(e.target.value)}
                      className="h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-sm tabular-nums focus:border-amber-600 focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              {/* Loan Terms */}
              <div className="grid grid-cols-1 gap-4 rounded-xl border border-[#D4AF37]/50 bg-[#FEF9EC] p-4 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                    Principal Amount Lent (₹) *
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="1"
                    required
                    placeholder="0"
                    value={principalAmount}
                    onChange={(e) => setPrincipalAmount(e.target.value)}
                    className="h-11 w-full rounded-lg border border-[#D4AF37] bg-white px-3 font-mono text-base font-extrabold text-[#0B132B] tabular-nums focus:border-[#B8860B] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                    Monthly Interest Rate (%)
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    required
                    value={monthlyInterestRate}
                    onChange={(e) => setMonthlyInterestRate(e.target.value)}
                    className="h-11 w-full rounded-lg border border-[#E8DFD1] bg-white px-3 font-mono text-base font-bold text-[#785106] tabular-nums focus:border-[#D4AF37] focus:outline-none"
                  />
                </div>
                <div className="flex flex-col justify-center">
                  <span className="text-xs font-semibold text-[#5C5346]">
                    Monthly Interest Due
                  </span>
                  <span className="font-mono text-lg font-extrabold text-[#785106] tabular-nums">
                    {formatINR(
                      ((Number(principalAmount) || 0) * (Number(monthlyInterestRate) || 0)) / 100
                    )}
                    <span className="text-xs font-medium text-[#6E6354]"> / mo</span>
                  </span>
                </div>
              </div>

              {newFormError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
                  {newFormError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5 border-t border-[#E8DFD1] pt-4">
                <button
                  type="button"
                  onClick={() => setShowNewModal(false)}
                  className="h-11 rounded-lg border border-[#E8DFD1] bg-white px-4 text-sm font-semibold text-[#5C5346] hover:bg-[#FAF7F2]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingLoan}
                  className="btn-gold h-11 rounded-lg px-6 text-sm font-bold disabled:opacity-60"
                >
                  {savingLoan ? 'Saving...' : 'Save Pledge & Generate Girvi Parchi'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* RECORD INTEREST / PART-PRINCIPAL PAYMENT MODAL */}
      {payingLoan && (() => {
        const calc = calculateBondhokiInterest(payingLoan, payDate);
        const pendingInterest = Math.max(
          0,
          round2(calc.accruedInterest - (Number(payingLoan.interestPaid) || 0))
        );
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B132B]/75 p-4 backdrop-blur-xs">
            <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-[#D4AF37]/60 bg-white shadow-2xl">
              <div className="flex items-center justify-between border-b border-[#D4AF37]/40 bg-[#0B132B] px-5 py-4 text-white">
                <div>
                  <h3 className="font-display text-lg font-bold text-[#F5E6C4]">
                    Record Interest / Part-Principal Payment
                  </h3>
                  <p className="text-xs text-[#C7CDD8]">
                    {payingLoan.ticketNo} · {payingLoan.customerName}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setPayingLoan(null)}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[#F5E6C4]/80 hover:bg-white/10 hover:text-white"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <form onSubmit={handleRecordLoanPayment} className="space-y-4 p-5">
                <div className="grid grid-cols-3 gap-3 rounded-xl border border-[#E8DFD1] bg-[#FAF7F2] p-3 text-center">
                  <div>
                    <div className="text-[11px] font-semibold text-[#6E6354]">Rem. Principal</div>
                    <div className="mt-0.5 font-mono text-sm font-bold text-[#0B132B] tabular-nums">
                      {formatINR(calc.remainingPrincipal)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] font-semibold text-[#6E6354]">
                      Accrued Int. ({calc.daysElapsed}d)
                    </div>
                    <div className="mt-0.5 font-mono text-sm font-bold text-[#B8860B] tabular-nums">
                      {formatINR(calc.accruedInterest)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] font-semibold text-[#6E6354]">Pending Int.</div>
                    <div className="mt-0.5 font-mono text-sm font-extrabold text-red-700 tabular-nums">
                      {formatINR(pendingInterest)}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <div className="mb-1 flex items-center justify-between">
                      <label className="text-xs font-semibold text-slate-700">
                        Interest Paid (₹)
                      </label>
                      {pendingInterest > 0 && (
                        <button
                          type="button"
                          onClick={() => setPayInterest(String(pendingInterest))}
                          className="text-[11px] font-bold text-amber-800 hover:underline"
                        >
                          Fill Pending
                        </button>
                      )}
                    </div>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      placeholder="0"
                      value={payInterest}
                      onChange={(e) => setPayInterest(e.target.value)}
                      className="h-11 w-full rounded-lg border border-slate-300 px-3 font-mono text-sm font-bold tabular-nums focus:border-amber-600 focus:outline-none"
                    />
                  </div>

                  <div>
                    <div className="mb-1 flex items-center justify-between">
                      <label className="text-xs font-semibold text-slate-700">
                        Principal Repaid (₹)
                      </label>
                      {calc.remainingPrincipal > 0 && (
                        <button
                          type="button"
                          onClick={() => setPayPrincipal(String(calc.remainingPrincipal))}
                          className="text-[11px] font-bold text-amber-800 hover:underline"
                        >
                          Full Prin.
                        </button>
                      )}
                    </div>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      placeholder="0"
                      value={payPrincipal}
                      onChange={(e) => setPayPrincipal(e.target.value)}
                      className="h-11 w-full rounded-lg border border-slate-300 px-3 font-mono text-sm font-bold tabular-nums focus:border-amber-600 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Payment Date
                    </label>
                    <input
                      type="date"
                      required
                      value={payDate}
                      onChange={(e) => setPayDate(e.target.value)}
                      className="h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Payment Mode
                    </label>
                    <select
                      value={payMode}
                      onChange={(e) => setPayMode(e.target.value as PaymentMode)}
                      className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold"
                    >
                      {PAYMENT_MODES.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Remarks / Note
                  </label>
                  <input
                    type="text"
                    placeholder="e.g., 2nd Month Interest Paid"
                    value={payNote}
                    onChange={(e) => setPayNote(e.target.value)}
                    className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm"
                  />
                </div>

                {payError && (
                  <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
                    {payError}
                  </div>
                )}

                <div className="flex items-center justify-end gap-2.5 border-t border-[#E8DFD1] pt-4">
                  <button
                    type="button"
                    onClick={() => setPayingLoan(null)}
                    className="h-11 rounded-lg border border-[#E8DFD1] bg-white px-4 text-sm font-semibold text-[#5C5346] hover:bg-[#FAF7F2]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingLoan}
                    className="btn-gold h-11 rounded-lg px-5 text-sm font-bold disabled:opacity-60"
                  >
                    {savingLoan ? 'Saving...' : 'Save Payment & Sync'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {/* CLOSE & RELEASE GOLD MODAL */}
      {releasingLoan && (() => {
        const calc = calculateBondhokiInterest(releasingLoan, releaseDate);
        const pendingInterest = Math.max(
          0,
          round2(calc.accruedInterest - (Number(releasingLoan.interestPaid) || 0))
        );
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B132B]/75 p-4 backdrop-blur-xs">
            <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-[#D4AF37]/60 bg-white shadow-2xl">
              <div className="flex items-center justify-between border-b border-[#D4AF37]/40 bg-[#0B132B] px-5 py-4 text-white">
                <div>
                  <h3 className="font-display text-lg font-bold text-[#F5E6C4]">
                    Close Pledge &amp; Release Gold
                  </h3>
                  <p className="text-xs text-[#C7CDD8]">
                    {releasingLoan.ticketNo} · {releasingLoan.customerName}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setReleasingLoan(null)}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[#F5E6C4]/80 hover:bg-white/10 hover:text-white"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <form onSubmit={handleConfirmRelease} className="space-y-4 p-5">
                <div className="space-y-2 rounded-xl border border-[#E8DFD1] bg-[#FAF7F2] p-4 text-sm">
                  <div className="flex justify-between">
                    <span className="text-slate-600">Original Principal Lent</span>
                    <span className="font-mono font-bold tabular-nums">
                      {formatINR(releasingLoan.principalAmount)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">
                      Accrued Interest ({calc.daysElapsed} days @ {releasingLoan.monthlyInterestRate}
                      %/mo)
                    </span>
                    <span className="font-mono font-bold tabular-nums">
                      {formatINR(calc.accruedInterest)}
                    </span>
                  </div>
                  <div className="flex justify-between text-emerald-700">
                    <span>Less Interest Already Paid</span>
                    <span className="font-mono font-semibold tabular-nums">
                      -{formatINR(releasingLoan.interestPaid)}
                    </span>
                  </div>
                  <div className="flex justify-between text-emerald-700">
                    <span>Less Principal Already Repaid</span>
                    <span className="font-mono font-semibold tabular-nums">
                      -{formatINR(releasingLoan.principalRepaid)}
                    </span>
                  </div>
                  <div className="flex justify-between border-t border-slate-300 pt-2 text-base font-extrabold text-slate-900">
                    <span>Final Settlement Payable Today</span>
                    <span className="font-mono text-red-700 tabular-nums">
                      {formatINR(calc.netReleaseAmount)}
                    </span>
                  </div>
                  <div className="text-xs text-slate-500">
                    Includes {formatINR(calc.remainingPrincipal)} remaining principal +{' '}
                    {formatINR(pendingInterest)} pending interest.
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Release Date
                    </label>
                    <input
                      type="date"
                      required
                      value={releaseDate}
                      onChange={(e) => setReleaseDate(e.target.value)}
                      className="h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Settlement Mode
                    </label>
                    <select
                      value={releaseMode}
                      onChange={(e) => setReleaseMode(e.target.value as PaymentMode)}
                      className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold"
                    >
                      {PAYMENT_MODES.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Release Remarks
                  </label>
                  <input
                    type="text"
                    value={releaseNote}
                    onChange={(e) => setReleaseNote(e.target.value)}
                    className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm"
                  />
                </div>

                <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 pt-4">
                  <button
                    type="button"
                    onClick={() => setReleasingLoan(null)}
                    className="h-11 rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingLoan}
                    className="inline-flex h-11 items-center gap-1.5 rounded-lg bg-emerald-700 px-5 text-sm font-bold text-white hover:bg-emerald-800 disabled:opacity-60"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    {savingLoan ? 'Releasing...' : 'Confirm Settlement & Print Release Receipt'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {/* GIRVI PARCHI / RELEASE RECEIPT PRINT & PDF MODAL (PURE INLINE HEX) */}
      {previewLoan && previewCalc && (
        <div className="no-print fixed inset-0 z-50 flex flex-col bg-[#0B132B]/85 backdrop-blur-xs">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#D4AF37]/40 bg-[#0B132B] px-4 py-3 text-white shadow-sm sm:px-6">
            <div className="flex items-center gap-3">
              <h3 className="font-display text-lg font-bold text-[#F5E6C4]">
                {previewLoan.status === 'RELEASED'
                  ? 'Bondhoki Release Receipt'
                  : 'Girvi (Bondhoki) Parchi'}{' '}
                · {previewLoan.ticketNo}
              </h3>

              <div className="flex items-center rounded-lg border border-[#D4AF37]/30 bg-white/10 p-0.5">
                <button
                  type="button"
                  onClick={() => setPrintSize('A5')}
                  className={`rounded-md px-3 py-1.5 text-xs font-bold ${
                    printSize === 'A5' ? 'bg-[#D4AF37] text-[#0B132B]' : 'text-[#C7CDD8] hover:text-white'
                  }`}
                >
                  A5
                </button>
                <button
                  type="button"
                  onClick={() => setPrintSize('A4')}
                  className={`rounded-md px-3 py-1.5 text-xs font-bold ${
                    printSize === 'A4' ? 'bg-[#D4AF37] text-[#0B132B]' : 'text-[#C7CDD8] hover:text-white'
                  }`}
                >
                  A4
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleDownloadParchiPdf}
                disabled={downloadingPdf}
                className="btn-gold inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-lg px-4 py-2 text-xs font-bold disabled:opacity-60"
              >
                <Download className="h-4 w-4" />
                {downloadingPdf ? 'Generating PDF...' : 'Download PDF'}
              </button>

              <button
                type="button"
                onClick={handlePrintParchi}
                className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#D4AF37]/50 bg-white/10 px-4 py-2 text-xs font-bold text-[#F5E6C4] hover:bg-white/20"
              >
                <Printer className="h-4 w-4 text-[#D4AF37]" />
                Print Now
              </button>

              <button
                type="button"
                onClick={handleShareParchiWhatsApp}
                disabled={sharingPdf}
                className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-lg bg-emerald-700 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-60"
              >
                <MessageCircle className="h-4 w-4" />
                {sharingPdf ? 'Preparing...' : 'Share on WhatsApp'}
              </button>

              <button
                type="button"
                onClick={() => setPreviewLoan(null)}
                aria-label="Close preview"
                className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[#D4AF37]/30 text-[#F5E6C4]/80 hover:bg-white/10 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>

          {previewError && (
            <div className="bg-red-50 px-6 py-2 text-xs font-semibold text-red-700">
              {previewError}
            </div>
          )}

          <div className="flex-1 overflow-auto bg-[#FAF7F2]/15 p-4 sm:p-8">
            <div className="mx-auto w-fit shadow-2xl">
              <div
                id="bondhoki-print-area"
                ref={printAreaRef}
                style={{
                  width: isA5 ? '148mm' : '210mm',
                  maxWidth: '100%',
                  backgroundColor: '#ffffff',
                  color: '#111827',
                  fontFamily: 'Arial, Helvetica, sans-serif',
                  fontSize: isA5 ? '10px' : '12px',
                  lineHeight: 1.4,
                  padding: isA5 ? '10mm' : '14mm',
                  border: '1px solid #d1d5db',
                  boxSizing: 'border-box',
                  margin: '0 auto',
                }}
              >
                {/* Header */}
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'flex-start',
                    borderBottom: '2px solid #b45309',
                    paddingBottom: isA5 ? '8px' : '12px',
                    marginBottom: isA5 ? '10px' : '14px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', maxWidth: '64%' }}>
                    {settings.shopLogoBase64 && (
                      <img
                        src={settings.shopLogoBase64}
                        alt={settings.shopName}
                        referrerPolicy="no-referrer"
                        style={{
                          width: isA5 ? '36px' : '48px',
                          height: isA5 ? '36px' : '48px',
                          objectFit: 'contain',
                          border: '1px solid #e5e7eb',
                          borderRadius: '4px',
                          padding: '2px',
                        }}
                      />
                    )}
                    <div>
                      <div style={{ fontSize: isA5 ? '14px' : '18px', fontWeight: 800, color: '#0f172a' }}>
                        {settings.shopName}
                      </div>
                      <div style={{ fontSize: isA5 ? '8.5px' : '10px', color: '#374151' }}>
                        {settings.address}
                      </div>
                      <div style={{ fontSize: isA5 ? '8.5px' : '10px', color: '#374151' }}>
                        Ph: {settings.phone}
                      </div>
                    </div>
                  </div>

                  <div style={{ textAlign: 'right' }}>
                    <div
                      style={{
                        display: 'inline-block',
                        backgroundColor:
                          previewLoan.status === 'RELEASED' ? '#15803d' : '#0f172a',
                        color: previewLoan.status === 'RELEASED' ? '#ffffff' : '#fcd34d',
                        padding: isA5 ? '4px 8px' : '5px 10px',
                        fontSize: isA5 ? '8.5px' : '10px',
                        fontWeight: 800,
                        borderRadius: '4px',
                      }}
                    >
                      {previewLoan.status === 'RELEASED'
                        ? 'BONDHOKI RELEASE RECEIPT'
                        : 'BONDHOKI (GIRVI) PARCHI'}
                    </div>
                    <div
                      style={{
                        marginTop: '5px',
                        fontWeight: 800,
                        fontSize: isA5 ? '11px' : '13px',
                        color: '#0f172a',
                      }}
                    >
                      Ticket: {previewLoan.ticketNo}
                    </div>
                    <div style={{ fontSize: isA5 ? '8.5px' : '10px', color: '#4b5563' }}>
                      Loan Date: {formatDateDisplay(previewLoan.loanDate)}
                    </div>
                    <div style={{ fontSize: isA5 ? '8.5px' : '10px', color: '#4b5563' }}>
                      {previewLoan.status === 'RELEASED' && previewLoan.releasedDate
                        ? `Released Date: ${formatDateDisplay(previewLoan.releasedDate)}`
                        : `Due Date: ${formatDateDisplay(previewLoan.dueDate)}`}
                    </div>
                  </div>
                </div>

                {/* Borrower & KYC Details + Optional Photo */}
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '10px',
                    backgroundColor: '#f9fafb',
                    border: '1px solid #d1d5db',
                    borderRadius: '4px',
                    padding: isA5 ? '7px 10px' : '10px 14px',
                    marginBottom: isA5 ? '10px' : '14px',
                  }}
                >
                  <div>
                    <div style={{ fontSize: isA5 ? '8px' : '9.5px', color: '#6b7280', fontWeight: 700 }}>
                      Pledger / Customer &amp; KYC Details
                    </div>
                    <div style={{ fontSize: isA5 ? '11px' : '13px', fontWeight: 800, color: '#111827' }}>
                      {previewLoan.customerName}
                    </div>
                    <div style={{ fontSize: isA5 ? '9px' : '10.5px', color: '#374151' }}>
                      Mobile: {previewLoan.customerMobile || '—'}  |  KYC: <strong>{previewLoan.kycId}</strong>
                    </div>
                    {previewLoan.customerAddress && (
                      <div style={{ fontSize: isA5 ? '8.5px' : '10px', color: '#4b5563' }}>
                        Address: {previewLoan.customerAddress}
                      </div>
                    )}
                  </div>

                  {previewLoan.itemPhotoBase64 && (
                    <img
                      src={previewLoan.itemPhotoBase64}
                      alt="Pledged Item"
                      style={{
                        width: isA5 ? '48px' : '64px',
                        height: isA5 ? '48px' : '64px',
                        objectFit: 'cover',
                        borderRadius: '4px',
                        border: '1px solid #d1d5db',
                      }}
                    />
                  )}
                </div>

                {/* Pledged Item Specification Table */}
                <table
                  style={{
                    width: '100%',
                    borderCollapse: 'collapse',
                    marginBottom: isA5 ? '10px' : '14px',
                    fontSize: isA5 ? '9.5px' : '11px',
                  }}
                >
                  <thead>
                    <tr style={{ backgroundColor: '#0f172a', color: '#ffffff' }}>
                      <th style={{ padding: isA5 ? '5px 6px' : '7px 8px', textAlign: 'left' }}>
                        Pledged Jewellery Description
                      </th>
                      <th style={{ padding: isA5 ? '5px 6px' : '7px 8px', textAlign: 'left' }}>
                        Metal
                      </th>
                      <th style={{ padding: isA5 ? '5px 6px' : '7px 8px', textAlign: 'right' }}>
                        Gross Wt
                      </th>
                      <th style={{ padding: isA5 ? '5px 6px' : '7px 8px', textAlign: 'right' }}>
                        Net Wt
                      </th>
                      <th style={{ padding: isA5 ? '5px 6px' : '7px 8px', textAlign: 'right' }}>
                        Est. Value
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr style={{ borderBottom: '1px solid #d1d5db' }}>
                      <td style={{ padding: isA5 ? '6px' : '8px', fontWeight: 700 }}>
                        {previewLoan.itemDescription}
                      </td>
                      <td style={{ padding: isA5 ? '6px' : '8px' }}>{previewLoan.metal}</td>
                      <td style={{ padding: isA5 ? '6px' : '8px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                        {(Number(previewLoan.grossWeight) || 0).toFixed(3)} gm
                      </td>
                      <td style={{ padding: isA5 ? '6px' : '8px', textAlign: 'right', fontWeight: 700, whiteSpace: 'nowrap' }}>
                        {(Number(previewLoan.netWeight) || 0).toFixed(3)} gm
                      </td>
                      <td style={{ padding: isA5 ? '6px' : '8px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                        {formatRs(previewLoan.estimatedValue)}
                      </td>
                    </tr>
                  </tbody>
                </table>

                {/* Loan & Interest Calculation Breakdown */}
                <div
                  style={{
                    backgroundColor: '#f9fafb',
                    border: '1px solid #d1d5db',
                    borderRadius: '4px',
                    padding: isA5 ? '8px 10px' : '10px 14px',
                    marginBottom: isA5 ? '10px' : '14px',
                  }}
                >
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: isA5 ? '9.5px' : '11px' }}>
                    <tbody>
                      <tr>
                        <td style={{ padding: '3px 0', color: '#374151' }}>Principal Loan Amount</td>
                        <td style={{ padding: '3px 0', textAlign: 'right', fontWeight: 800 }}>
                          {formatRs(previewLoan.principalAmount)}
                        </td>
                      </tr>
                      <tr>
                        <td style={{ padding: '3px 0', color: '#374151' }}>
                          Monthly Interest Rate &amp; Duration ({previewCalc.daysElapsed} days /{' '}
                          {previewCalc.monthsElapsed.toFixed(2)} mos)
                        </td>
                        <td style={{ padding: '3px 0', textAlign: 'right', fontWeight: 700 }}>
                          {previewLoan.monthlyInterestRate}% / month
                        </td>
                      </tr>
                      <tr>
                        <td style={{ padding: '3px 0', color: '#374151' }}>Total Accrued Interest</td>
                        <td style={{ padding: '3px 0', textAlign: 'right', fontWeight: 700 }}>
                          {formatRs(previewCalc.accruedInterest)}
                        </td>
                      </tr>
                      <tr>
                        <td style={{ padding: '3px 0', color: '#15803d' }}>Interest Paid So Far</td>
                        <td style={{ padding: '3px 0', textAlign: 'right', color: '#15803d', fontWeight: 700 }}>
                          -{formatRs(previewLoan.interestPaid)}
                        </td>
                      </tr>
                      <tr>
                        <td style={{ padding: '3px 0', color: '#15803d' }}>Principal Repaid So Far</td>
                        <td style={{ padding: '3px 0', textAlign: 'right', color: '#15803d', fontWeight: 700 }}>
                          -{formatRs(previewLoan.principalRepaid)}
                        </td>
                      </tr>
                      <tr style={{ borderTop: '1px solid #9ca3af' }}>
                        <td
                          style={{
                            padding: '6px 0 2px',
                            fontWeight: 800,
                            color: previewLoan.status === 'RELEASED' ? '#15803d' : '#dc2626',
                          }}
                        >
                          {previewLoan.status === 'RELEASED'
                            ? 'Final Status'
                            : 'Net Release Amount Payable'}
                        </td>
                        <td
                          style={{
                            padding: '6px 0 2px',
                            textAlign: 'right',
                            fontWeight: 800,
                            fontSize: isA5 ? '11px' : '13px',
                            color: previewLoan.status === 'RELEASED' ? '#15803d' : '#dc2626',
                          }}
                        >
                          {previewLoan.status === 'RELEASED'
                            ? 'SETTLED & GOLD RELEASED'
                            : formatRs(previewCalc.netReleaseAmount)}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                {/* Terms & Dual Signatures */}
                <div style={{ fontSize: isA5 ? '8px' : '9.5px', color: '#4b5563', marginBottom: isA5 ? '18px' : '24px' }}>
                  • Pledged items will be released only to the pledger upon full settlement of principal &amp; interest and presentation of this Parchi &amp; valid KYC ID.
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end' }}>
                  <div style={{ textAlign: 'center', width: '40%' }}>
                    <div
                      style={{
                        borderTop: '1px solid #9ca3af',
                        paddingTop: '4px',
                        fontSize: isA5 ? '8.5px' : '10px',
                        fontWeight: 700,
                        color: '#111827',
                      }}
                    >
                      Pledger / Customer Signature
                    </div>
                    <div style={{ fontSize: isA5 ? '7.5px' : '9px', color: '#6b7280' }}>
                      {previewLoan.status === 'RELEASED'
                        ? 'Received Gold Items Intact'
                        : 'Agreed to Girvi Terms'}
                    </div>
                  </div>

                  <div style={{ textAlign: 'center', width: '40%' }}>
                    <div
                      style={{
                        borderTop: '1px solid #9ca3af',
                        paddingTop: '4px',
                        fontSize: isA5 ? '8.5px' : '10px',
                        fontWeight: 700,
                        color: '#111827',
                      }}
                    >
                      For {settings.shopName}
                    </div>
                    <div style={{ fontSize: isA5 ? '7.5px' : '9px', color: '#6b7280' }}>
                      Authorised Signatory
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
