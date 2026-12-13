import React, { useEffect, useMemo, useRef, useState } from 'react';
import html2canvas from 'html2canvas';
import { jsPDF } from 'jspdf';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Download,
  FileText,
  IndianRupee,
  MessageCircle,
  Plus,
  Printer,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import {
  Customer,
  PaymentMode,
  SchemeBonusRule,
  SchemeDuration,
  SchemeInstallment,
  ShopSettings,
  SwarnaSanchayScheme,
} from '../types';
import {
  buildSchemeWhatsAppUrl,
  calculateSchemeEconomics,
  formatDateDisplay,
  formatINR,
  formatRs,
  generateNextSchemeNo,
  getSchemePaidSummary,
  round2,
  sanitizeIndianMobile,
} from '../utils/calculations';
import { rasterizeBengaliNodesInClone } from '../utils/bengaliCanvas';
import { exportRowsToCsvWithBom, exportSummaryReportPdf } from '../utils/exportUtils';

interface SwarnaSanchayTabProps {
  schemes: SwarnaSanchayScheme[];
  customers: Customer[];
  settings: ShopSettings;
  isAdmin: boolean;
  openEnrollTrigger?: number;
  initialStatusFilter?: 'ALL' | 'ACTIVE' | 'MATURED' | 'REDEEMED' | 'CLOSED_EARLY';
  onSaveScheme: (scheme: SwarnaSanchayScheme) => Promise<void>;
  onNotify?: (text: string, tone?: 'success' | 'info' | 'error') => void;
}

const PURE_HEX_SCHEME_CSS = `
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
    font-family: "Plus Jakarta Sans", "Noto Sans Bengali", Arial, Helvetica, sans-serif;
  }
  #scheme-card-print-area,
  #scheme-card-print-area * {
    word-spacing: 2px !important;
    letter-spacing: 0px !important;
    white-space: normal;
  }
  table {
    border-collapse: collapse;
    width: 100%;
  }
`;

const PAYMENT_MODES: PaymentMode[] = ['Cash', 'UPI', 'Card', 'Bank Transfer'];

export const SwarnaSanchayTab: React.FC<SwarnaSanchayTabProps> = ({
  schemes,
  customers,
  settings,
  isAdmin,
  openEnrollTrigger,
  initialStatusFilter,
  onSaveScheme,
  onNotify,
}) => {
  const today = new Date().toISOString().slice(0, 10);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<
    'ALL' | 'ACTIVE' | 'MATURED' | 'REDEEMED' | 'CLOSED_EARLY'
  >(initialStatusFilter || 'ALL');
  const [exportingPdf, setExportingPdf] = useState(false);

  // Enroll Modal State
  const [showEnrollModal, setShowEnrollModal] = useState(false);
  const [schemeNo, setSchemeNo] = useState('');
  const [startDate, setStartDate] = useState(today);
  const [customerMobile, setCustomerMobile] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerAddress, setCustomerAddress] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [durationMonths, setDurationMonths] = useState<SchemeDuration>(12);
  const [monthlyInstallment, setMonthlyInstallment] = useState('5000');
  const [expectedMakingPct, setExpectedMakingPct] = useState('12');
  const [bonusRule, setBonusRule] = useState<SchemeBonusRule>('12M_50_PCT');
  const [customBonusAmount, setCustomBonusAmount] = useState('0');
  const [enrollError, setEnrollError] = useState<string | null>(null);
  const [savingScheme, setSavingScheme] = useState(false);

  // Record Monthly Installment Modal
  const [payingScheme, setPayingScheme] = useState<SwarnaSanchayScheme | null>(null);
  const [instDate, setInstDate] = useState(today);
  const [instMode, setInstMode] = useState<PaymentMode>('Cash');
  const [instNote, setInstNote] = useState('');

  // Premature Closure / Foreclose Modal
  const [closingScheme, setClosingScheme] = useState<SwarnaSanchayScheme | null>(null);
  const [closureDate, setClosureDate] = useState(today);
  const [closureBonusInput, setClosureBonusInput] = useState('0');
  const [closureNote, setClosureNote] = useState('');

  // Print Scheme Card / Settlement Voucher (A5) Modal
  const [cardScheme, setCardScheme] = useState<SwarnaSanchayScheme | null>(null);
  const [cardViewMode, setCardViewMode] = useState<'PASSBOOK' | 'SETTLEMENT'>('PASSBOOK');
  const [downloadingCardPdf, setDownloadingCardPdf] = useState(false);
  const cardRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (initialStatusFilter) {
      setStatusFilter(initialStatusFilter);
    }
  }, [initialStatusFilter]);

  useEffect(() => {
    if (openEnrollTrigger && openEnrollTrigger > 0) {
      openEnrollModal();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openEnrollTrigger]);

  const enrollEcon = useMemo(
    () =>
      calculateSchemeEconomics({
        durationMonths,
        monthlyInstallment: Number(monthlyInstallment) || 0,
        expectedMakingPct: Number(expectedMakingPct) || 0,
        bonusRule,
        customBonusAmount: Number(customBonusAmount) || 0,
      }),
    [durationMonths, monthlyInstallment, expectedMakingPct, bonusRule, customBonusAmount]
  );

  const kpi = useMemo(() => {
    let activeMembers = 0;
    let totalAdvanceCollected = 0;
    let totalMaturityValue = 0;
    let maturedOrRedeemed = 0;

    for (const s of schemes) {
      const summary = getSchemePaidSummary(s);
      if (s.status === 'ACTIVE') {
        activeMembers += 1;
      } else {
        maturedOrRedeemed += 1;
      }
      if (s.status !== 'REDEEMED' && s.status !== 'CLOSED_EARLY') {
        totalAdvanceCollected += summary.totalPaidAmount;
        totalMaturityValue += Number(s.maturityValue) || 0;
      }
    }

    return {
      activeMembers,
      totalAdvanceCollected: round2(totalAdvanceCollected),
      totalMaturityValue: round2(totalMaturityValue),
      maturedOrRedeemed,
    };
  }, [schemes]);

  const filteredSchemes = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...schemes]
      .filter((s) => {
        if (statusFilter !== 'ALL' && s.status !== statusFilter) return false;
        if (!q) return true;
        return (
          s.schemeNo.toLowerCase().includes(q) ||
          s.customerName.toLowerCase().includes(q) ||
          s.customerMobile.toLowerCase().includes(q) ||
          (s.customerId || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => (b.startDate || '').localeCompare(a.startDate || ''));
  }, [schemes, search, statusFilter]);

  const openEnrollModal = () => {
    const nowDate = new Date().toISOString().slice(0, 10);
    setSchemeNo(generateNextSchemeNo(schemes));
    setStartDate(nowDate);
    setCustomerMobile('');
    setCustomerName('');
    setCustomerAddress('');
    setCustomerId('');
    setDurationMonths(12);
    setMonthlyInstallment('5000');
    setExpectedMakingPct('12');
    setBonusRule('12M_50_PCT');
    setCustomBonusAmount('0');
    setEnrollError(null);
    setShowEnrollModal(true);
  };

  const handleDurationChange = (nextDuration: SchemeDuration) => {
    setDurationMonths(nextDuration);
    if (nextDuration === 12) setBonusRule('12M_50_PCT');
    else if (nextDuration === 18) setBonusRule('18M_1M_BONUS');
    else setBonusRule('24M_2M_BONUS');
  };

  const handleMobileInput = (val: string) => {
    setCustomerMobile(val);
    const cleaned = sanitizeIndianMobile(val);
    if (cleaned.length === 10) {
      const match = customers.find((c) => sanitizeIndianMobile(c.mobile) === cleaned);
      if (match) {
        setCustomerName(match.name);
        setCustomerAddress(match.address || '');
        setCustomerId(match.customerId || '');
      }
    }
  };

  const handleCreateScheme = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerName.trim()) {
      setEnrollError('Customer Name is required.');
      return;
    }
    const monthly = round2(Number(monthlyInstallment) || 0);
    if (monthly <= 0) {
      setEnrollError('Monthly Installment must be greater than 0.');
      return;
    }

    setEnrollError(null);
    setSavingScheme(true);
    const nowIso = new Date().toISOString();
    const newScheme: SwarnaSanchayScheme = {
      id: `scheme-${Date.now()}`,
      schemeNo: schemeNo.trim() || generateNextSchemeNo(schemes),
      startDate: startDate || today,
      customerId: customerId.trim() || undefined,
      customerName: customerName.trim(),
      customerMobile: customerMobile.trim(),
      customerAddress: customerAddress.trim(),
      durationMonths,
      monthlyInstallment: monthly,
      expectedMakingPct: Math.max(0, Number(expectedMakingPct) || 0),
      bonusRule,
      customBonusAmount: Math.max(0, Number(customBonusAmount) || 0),
      shopBonusAmount: enrollEcon.shopBonus,
      maturityValue: enrollEcon.maturityValue,
      installments: [],
      status: 'ACTIVE',
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    await onSaveScheme(newScheme);
    setSavingScheme(false);
    setShowEnrollModal(false);
    setCardViewMode('PASSBOOK');
    setCardScheme(newScheme);
  };

  const openInstallmentModal = (scheme: SwarnaSanchayScheme) => {
    const summary = getSchemePaidSummary(scheme);
    setPayingScheme(scheme);
    setInstDate(new Date().toISOString().slice(0, 10));
    setInstMode('Cash');
    setInstNote(`Month ${summary.paidCount + 1} Installment`);
  };

  const handleRecordInstallment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payingScheme) return;
    const summary = getSchemePaidSummary(payingScheme);
    const nextMonthNum = summary.paidCount + 1;
    if (nextMonthNum > summary.totalPayableCount) return;

    setSavingScheme(true);
    const newInst: SchemeInstallment = {
      monthNumber: nextMonthNum,
      paid: true,
      paidDate: instDate || today,
      amount: payingScheme.monthlyInstallment,
      mode: instMode,
      note: instNote.trim() || `Month ${nextMonthNum}`,
    };

    const nextInstallments = [...(payingScheme.installments || []), newInst];
    const isNowMatured = nextMonthNum >= summary.totalPayableCount;

    const updatedScheme: SwarnaSanchayScheme = {
      ...payingScheme,
      installments: nextInstallments,
      status: isNowMatured && payingScheme.status === 'ACTIVE' ? 'MATURED' : payingScheme.status,
      updatedAt: new Date().toISOString(),
    };

    await onSaveScheme(updatedScheme);
    setSavingScheme(false);
    setPayingScheme(null);
  };

  const handleMarkRedeemed = async (scheme: SwarnaSanchayScheme) => {
    setSavingScheme(true);
    const updatedScheme: SwarnaSanchayScheme = {
      ...scheme,
      status: 'REDEEMED',
      redeemedDate: new Date().toISOString().slice(0, 10),
      updatedAt: new Date().toISOString(),
    };
    await onSaveScheme(updatedScheme);
    setSavingScheme(false);
    onNotify?.(`Scheme ${scheme.schemeNo} marked as Redeemed.`, 'success');
  };

  const openPrematureClosureModal = (scheme: SwarnaSanchayScheme) => {
    const sum = getSchemePaidSummary(scheme);
    setClosingScheme(scheme);
    setClosureDate(new Date().toISOString().slice(0, 10));
    setClosureBonusInput('0');
    setClosureNote(
      sum.paidCount < 6
        ? `Premature closure after ${sum.paidCount} month(s). Zero bonus applied per <6-month exit rule.`
        : `Premature closure after ${sum.paidCount} months.`
    );
  };

  const handleConfirmPrematureClosure = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!closingScheme) return;
    const sum = getSchemePaidSummary(closingScheme);
    const isUnderSixMonths = sum.paidCount < 6;
    const bonusEarned = isUnderSixMonths
      ? 0
      : Math.max(0, round2(Number(closureBonusInput) || 0));
    const redeemableValue = round2(sum.totalPaidAmount + bonusEarned);

    setSavingScheme(true);
    const updatedScheme: SwarnaSanchayScheme = {
      ...closingScheme,
      status: 'CLOSED_EARLY',
      closedDate: closureDate || today,
      closureNote: closureNote.trim() || 'Premature Closure Settlement',
      earlyClosureBonusEarned: bonusEarned,
      redeemableValue,
      updatedAt: new Date().toISOString(),
    };
    await onSaveScheme(updatedScheme);
    setSavingScheme(false);
    setClosingScheme(null);
    setCardViewMode('SETTLEMENT');
    setCardScheme(updatedScheme);
    onNotify?.(
      `Scheme ${updatedScheme.schemeNo} closed early. Redeemable Jewellery Value: ${formatINR(redeemableValue)}.`,
      'success'
    );
  };

  const buildCardPdf = async (): Promise<jsPDF> => {
    const el = cardRef.current;
    if (!el) throw new Error('Scheme passbook card not ready.');

    if (typeof document !== 'undefined' && document.fonts?.ready) {
      try {
        await document.fonts.ready;
      } catch {
        // continue
      }
    }

    const canvas = await html2canvas(el, {
      scale: 2.2,
      useCORS: true,
      allowTaint: true,
      backgroundColor: '#ffffff',
      logging: false,
      onclone: (clonedDoc) => {
        clonedDoc.querySelectorAll('style, link[rel="stylesheet"]').forEach((n) => n.remove());
        const styleEl = clonedDoc.createElement('style');
        styleEl.textContent = PURE_HEX_SCHEME_CSS;
        clonedDoc.head.appendChild(styleEl);

        const target = clonedDoc.getElementById('scheme-card-print-area');
        if (target) {
          clonedDoc.body.style.backgroundColor = '#ffffff';
          clonedDoc.body.style.color = '#111827';
          target.style.boxShadow = 'none';
          rasterizeBengaliNodesInClone(target);
        }
      },
    });

    const imgData = canvas.toDataURL('image/jpeg', 0.98);
    const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a5' });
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

  const handleDownloadCardPdf = async () => {
    if (!cardScheme) return;
    setDownloadingCardPdf(true);
    try {
      const pdf = await buildCardPdf();
      const suffix = cardViewMode === 'SETTLEMENT' ? 'Settlement_Voucher_A5' : 'Passbook_Card_A5';
      pdf.save(`${cardScheme.schemeNo}_${suffix}.pdf`);
    } finally {
      setDownloadingCardPdf(false);
    }
  };

  const handlePrintCard = () => {
    const el = cardRef.current;
    if (!el || !cardScheme) return;
    const win = window.open('', '_blank', 'width=760,height=920');
    if (!win) {
      window.print();
      return;
    }
    win.document.open();
    win.document.write(`<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>Swarna Sanchay - ${cardScheme.schemeNo}</title>
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@600;700&family=Noto+Sans+Bengali:wght@400;600;700&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap" rel="stylesheet" />
    <style>
      @page { size: A5 portrait; margin: 5mm; }
      ${PURE_HEX_SCHEME_CSS}
      #scheme-card-print-area {
        width: 100% !important;
        max-width: 100% !important;
        padding: 7mm !important;
        border: 2px solid #B8860B !important;
      }
    </style>
  </head>
  <body>
    ${el.outerHTML}
    <script>
      window.onload = function() {
        var ready = document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
        ready.then(function() {
          setTimeout(function() { window.focus(); window.print(); }, 250);
        });
      };
    </script>
  </body>
</html>`);
    win.document.close();
  };

  const handleExportCsv = () => {
    exportRowsToCsvWithBom(
      'swarna_sanchay_schemes',
      [
        'Scheme No',
        'Start Date',
        'Customer Name',
        'Mobile',
        'Duration (Months)',
        'Monthly Installment (Rs.)',
        'Installments Paid',
        'Total Paid (Rs.)',
        'Shop Bonus (Rs.)',
        'Maturity Value (Rs.)',
        'Expected Making %',
        'Loss-Free Status',
        'Scheme Status',
      ],
      filteredSchemes.map((s) => {
        const sum = getSchemePaidSummary(s);
        return [
          s.schemeNo,
          s.startDate,
          s.customerName,
          s.customerMobile,
          s.durationMonths,
          s.monthlyInstallment.toFixed(2),
          `${sum.paidCount}/${sum.totalPayableCount}`,
          sum.totalPaidAmount.toFixed(2),
          s.shopBonusAmount.toFixed(2),
          s.maturityValue.toFixed(2),
          `${s.expectedMakingPct}%`,
          sum.isLossFree ? 'Profitable / Loss-Free' : 'Margin Warning',
          s.status,
        ];
      })
    );
  };

  const handleExportPdf = async () => {
    setExportingPdf(true);
    try {
      await exportSummaryReportPdf({
        filenamePrefix: 'swarna_sanchay_report',
        title: 'SWARNA SANCHAY SCHEME REPORT',
        subtitle: `${filteredSchemes.length} Scheme Accounts`,
        settings,
        kpis: [
          { label: 'Active Members', value: String(kpi.activeMembers) },
          { label: 'Advance Collected', value: formatRs(kpi.totalAdvanceCollected) },
          { label: 'Maturity Pool', value: formatRs(kpi.totalMaturityValue) },
        ],
        headers: [
          'Scheme No',
          'Start Date',
          'Customer',
          'Plan',
          'Paid Months',
          'Total Paid',
          'Bonus',
          'Maturity Val',
          'Status',
        ],
        rows: filteredSchemes.map((s) => {
          const sum = getSchemePaidSummary(s);
          return [
            s.schemeNo,
            formatDateDisplay(s.startDate),
            `${s.customerName} (${s.customerMobile || '-'})`,
            `${s.durationMonths}M @ ${formatRs(s.monthlyInstallment, false)}`,
            `${sum.paidCount}/${sum.totalPayableCount}`,
            formatRs(sum.totalPaidAmount),
            formatRs(s.shopBonusAmount),
            formatRs(s.maturityValue),
            s.status,
          ];
        }),
        rightAlignCols: [4, 5, 6, 7],
        orientation: 'landscape',
      });
    } finally {
      setExportingPdf(false);
    }
  };

  const cardSummary = cardScheme ? getSchemePaidSummary(cardScheme) : null;

  return (
    <div className="space-y-5">
      {/* Top KPI Cards */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="luxury-card rounded-2xl p-5">
          <div className="text-xs font-semibold text-[#6E6354]">Active Scheme Members</div>
          <div className="mt-1.5 font-mono text-2xl font-extrabold text-[#0B132B] tabular-nums">
            {kpi.activeMembers}
          </div>
          <div className="mt-1 text-xs text-[#8A7E6E]">Monthly gold depositors</div>
        </div>

        <div className="luxury-card rounded-2xl p-5">
          <div className="text-xs font-semibold text-[#6E6354]">Total Advance Collected (₹)</div>
          <div className="mt-1.5 font-mono text-2xl font-extrabold text-[#B8860B] tabular-nums">
            {formatINR(kpi.totalAdvanceCollected)}
          </div>
          <div className="mt-1 text-xs text-[#8A7E6E]">Deposits received across open schemes</div>
        </div>

        <div className="luxury-card rounded-2xl p-5">
          <div className="text-xs font-semibold text-[#6E6354]">Expected Maturity Value (₹)</div>
          <div className="mt-1.5 font-mono text-2xl font-extrabold text-[#0B132B] tabular-nums">
            {formatINR(kpi.totalMaturityValue)}
          </div>
          <div className="mt-1 text-xs text-[#8A7E6E]">Guaranteed future jewellery sales</div>
        </div>

        <div className="luxury-card rounded-2xl p-5">
          <div className="text-xs font-semibold text-[#6E6354]">Matured &amp; Redeemed</div>
          <div className="mt-1.5 font-mono text-2xl font-extrabold text-emerald-700 tabular-nums">
            {kpi.maturedOrRedeemed}
          </div>
          <div className="mt-1 text-xs text-[#8A7E6E]">Ready or converted to jewellery bills</div>
        </div>
      </section>

      {/* Toolbar */}
      <section className="luxury-card flex flex-col gap-3 rounded-2xl p-4 xl:flex-row xl:items-center xl:justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9B8E7E]" />
          <input
            type="text"
            placeholder="Search Scheme No, Customer Name, or Mobile..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-11 w-full rounded-lg border border-[#E8DFD1] bg-[#FAF7F2]/60 pl-9 pr-3 text-sm text-[#0B132B] placeholder:text-[#9B8E7E] focus:border-[#D4AF37] focus:bg-white focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex flex-wrap items-center gap-1 rounded-lg border border-[#E8DFD1] bg-[#FAF7F2] p-1">
            {(
              [
                { id: 'ALL', label: 'All' },
                { id: 'ACTIVE', label: 'Active' },
                { id: 'MATURED', label: 'Matured' },
                { id: 'REDEEMED', label: 'Redeemed' },
                { id: 'CLOSED_EARLY', label: 'Closed Early' },
              ] as const
            ).map((st) => (
              <button
                key={st.id}
                type="button"
                onClick={() => setStatusFilter(st.id)}
                className={`min-h-[36px] whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                  statusFilter === st.id
                    ? 'bg-[#0B132B] text-[#F5E6C4] shadow-xs'
                    : 'text-[#5C5346] hover:text-[#0B132B]'
                }`}
              >
                {st.label}
              </button>
            ))}
          </div>

          {isAdmin && (
            <>
              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex h-10 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#E8DFD1] bg-white px-3 text-xs font-bold text-[#0B132B] hover:bg-[#FAF7F2]"
              >
                <Download className="h-3.5 w-3.5 text-[#B8860B]" />
                Export CSV / Excel
              </button>
              <button
                type="button"
                onClick={handleExportPdf}
                disabled={exportingPdf}
                className="btn-navy inline-flex h-10 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-xs font-bold disabled:opacity-60"
              >
                <FileText className="h-3.5 w-3.5 text-[#D4AF37]" />
                {exportingPdf ? 'Exporting...' : 'Export PDF'}
              </button>
            </>
          )}

          <button
            type="button"
            onClick={openEnrollModal}
            className="btn-gold inline-flex h-10 items-center gap-1.5 whitespace-nowrap rounded-lg px-4 text-xs font-bold"
          >
            <Plus className="h-4 w-4" />
            Enroll New Customer in Scheme
          </button>
        </div>
      </section>

      {/* Scheme Tracker Table */}
      <section className="luxury-card overflow-hidden rounded-2xl">
        {filteredSchemes.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
            <Sparkles className="mb-3 h-10 w-10 text-[#D4AF37]/60" />
            <h3 className="font-display text-lg font-bold text-[#0B132B]">
              {schemes.length === 0 ? 'No Swarna Sanchay members enrolled yet' : 'No matching schemes'}
            </h3>
            <p className="mt-1 max-w-sm text-sm text-[#6E6354]">
              Enroll customers into 12, 18, or 24-month jewellery savings plans with loss-free margin protection.
            </p>
            <button
              type="button"
              onClick={openEnrollModal}
              className="btn-gold mt-4 inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-bold"
            >
              <Plus className="h-4 w-4" />
              Enroll First Member
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1140px] border-collapse text-left">
              <thead>
                <tr className="border-b border-[#D4AF37]/40 bg-[#0B132B] text-xs font-bold text-[#F5E6C4]">
                  <th className="py-3.5 pl-5 pr-3">Scheme No &amp; Start</th>
                  <th className="px-3 py-3.5">Customer</th>
                  <th className="px-3 py-3.5 text-right">Plan &amp; Monthly</th>
                  <th className="px-3 py-3.5 text-center">Installments</th>
                  <th className="px-3 py-3.5 text-right">Total Paid (₹)</th>
                  <th className="px-3 py-3.5 text-right">Bonus &amp; Maturity (₹)</th>
                  <th className="px-3 py-3.5">Status &amp; Margin</th>
                  <th className="py-3.5 pl-3 pr-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E8DFD1] text-sm">
                {filteredSchemes.map((s) => {
                  const sum = getSchemePaidSummary(s);
                  const canPayMore = s.status === 'ACTIVE' && sum.paidCount < sum.totalPayableCount;
                  return (
                    <tr key={s.id} className="transition-colors hover:bg-[#FEF9EC]/60">
                      <td className="py-3.5 pl-5 pr-3">
                        <div className="font-mono text-sm font-extrabold text-[#0B132B]">
                          {s.schemeNo}
                        </div>
                        <div className="font-mono text-xs text-[#6E6354] tabular-nums">
                          Started {formatDateDisplay(s.startDate)}
                        </div>
                      </td>

                      <td className="px-3 py-3.5">
                        <div className="font-semibold text-[#0B132B]">{s.customerName}</div>
                        <div className="font-mono text-xs text-[#5C5346] tabular-nums">
                          {s.customerMobile || 'No Mobile'}
                          {s.customerId ? ` · ${s.customerId}` : ''}
                        </div>
                      </td>

                      <td className="px-3 py-3.5 text-right">
                        <div className="font-mono font-bold text-[#0B132B] tabular-nums">
                          {formatINR(s.monthlyInstallment)} / mo
                        </div>
                        <div className="text-xs text-[#6E6354]">{s.durationMonths} Months Plan</div>
                      </td>

                      <td className="px-3 py-3.5 text-center">
                        <div className="font-mono text-sm font-extrabold text-[#785106] tabular-nums">
                          {sum.paidCount} / {sum.totalPayableCount}
                        </div>
                        <div className="text-[11px] text-[#6E6354]">
                          {sum.bonusMonths > 0 ? `+ ${sum.bonusMonths}M Bonus` : 'Custom Bonus'}
                        </div>
                      </td>

                      <td className="px-3 py-3.5 text-right font-mono font-bold text-emerald-800 tabular-nums">
                        {formatINR(sum.totalPaidAmount)}
                      </td>

                      <td className="px-3 py-3.5 text-right">
                        {s.status === 'CLOSED_EARLY' ? (
                          <>
                            <div className="font-mono font-bold text-[#0B132B] tabular-nums">
                              {formatINR(s.redeemableValue ?? sum.totalPaidAmount)}
                            </div>
                            <div className="font-mono text-xs text-red-700 tabular-nums">
                              Early Exit Bonus: {formatINR(s.earlyClosureBonusEarned ?? 0, false)}
                            </div>
                          </>
                        ) : (
                          <>
                            <div className="font-mono font-bold text-[#0B132B] tabular-nums">
                              {formatINR(s.maturityValue)}
                            </div>
                            <div className="font-mono text-xs text-[#B8860B] tabular-nums">
                              Bonus: {formatINR(s.shopBonusAmount, false)}
                            </div>
                          </>
                        )}
                      </td>

                      <td className="px-3 py-3.5">
                        <div
                          className={`text-xs font-extrabold ${
                            s.status === 'CLOSED_EARLY'
                              ? 'text-red-700'
                              : s.status === 'REDEEMED'
                                ? 'text-[#6E6354]'
                                : s.status === 'MATURED'
                                  ? 'text-emerald-700'
                                  : 'text-[#B8860B]'
                          }`}
                        >
                          {s.status === 'CLOSED_EARLY' ? 'CLOSED EARLY' : s.status}
                        </div>
                        {s.status === 'CLOSED_EARLY' && s.closedDate ? (
                          <div className="text-[11px] font-medium text-[#6E6354]">
                            Closed {formatDateDisplay(s.closedDate)}
                          </div>
                        ) : (
                          <div
                            className={`text-[11px] font-semibold ${
                              sum.isLossFree ? 'text-emerald-700' : 'text-[#B8860B]'
                            }`}
                          >
                            {sum.isLossFree
                              ? `Loss-Free (+${formatRs(sum.netProfitMargin, false)})`
                              : 'Margin Warning'}
                          </div>
                        )}
                      </td>

                      <td className="py-3.5 pl-3 pr-5">
                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                          {canPayMore && (
                            <button
                              type="button"
                              onClick={() => openInstallmentModal(s)}
                              className="btn-gold inline-flex h-9 items-center gap-1 whitespace-nowrap rounded-lg px-2.5 text-xs font-bold"
                            >
                              <IndianRupee className="h-3.5 w-3.5" />
                              + Installment
                            </button>
                          )}
                          {s.status === 'ACTIVE' && (
                            <button
                              type="button"
                              onClick={() => openPrematureClosureModal(s)}
                              className="inline-flex h-9 items-center gap-1 whitespace-nowrap rounded-lg border border-red-300 bg-red-50 px-2.5 text-xs font-bold text-red-800 transition-colors hover:bg-red-100"
                            >
                              <Ban className="h-3.5 w-3.5" />
                              Premature Closure
                            </button>
                          )}
                          {s.status === 'MATURED' && (
                            <button
                              type="button"
                              onClick={() => handleMarkRedeemed(s)}
                              className="inline-flex h-9 items-center gap-1 whitespace-nowrap rounded-lg bg-emerald-700 px-2.5 text-xs font-bold text-white hover:bg-emerald-800"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Mark Redeemed
                            </button>
                          )}
                          {s.status === 'CLOSED_EARLY' && (
                            <button
                              type="button"
                              onClick={() => {
                                setCardViewMode('SETTLEMENT');
                                setCardScheme(s);
                              }}
                              className="inline-flex h-9 items-center gap-1 whitespace-nowrap rounded-lg border border-amber-400 bg-[#FEF9EC] px-2.5 text-xs font-bold text-[#785106] hover:bg-[#FAF0D1]"
                            >
                              <FileText className="h-3.5 w-3.5" />
                              Settlement Voucher
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setCardViewMode('PASSBOOK');
                              setCardScheme(s);
                            }}
                            className="btn-navy inline-flex h-9 items-center gap-1 whitespace-nowrap rounded-lg px-2.5 text-xs font-bold"
                          >
                            <Printer className="h-3.5 w-3.5 text-[#D4AF37]" />
                            Print / Reprint Card (A5)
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

      {/* ENROLL NEW CUSTOMER MODAL WITH LOSS-FREE CALCULATOR */}
      {showEnrollModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B132B]/75 p-4 backdrop-blur-xs">
          <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-[#D4AF37]/60 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#D4AF37]/40 bg-[#0B132B] px-5 py-4 text-white">
              <div>
                <h3 className="font-display text-lg font-bold text-[#F5E6C4]">
                  Enroll New Customer in Swarna Sanchay Scheme
                </h3>
                <p className="text-xs text-[#C7CDD8]">
                  Monthly jewellery deposit plan with automatic loss-free profit protection
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowEnrollModal(false)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[#F5E6C4]/80 hover:bg-white/10 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleCreateScheme} className="flex-1 space-y-5 overflow-y-auto p-5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                    Scheme No
                  </label>
                  <input
                    type="text"
                    required
                    value={schemeNo}
                    onChange={(e) => setSchemeNo(e.target.value)}
                    className="h-10 w-full rounded-lg border border-[#E8DFD1] px-3 font-mono text-sm font-bold text-[#0B132B] focus:border-[#D4AF37] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                    Start Date
                  </label>
                  <input
                    type="date"
                    required
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="h-10 w-full rounded-lg border border-[#E8DFD1] px-3 font-mono text-xs focus:border-[#D4AF37] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                    Plan Duration
                  </label>
                  <div className="grid grid-cols-3 gap-1 rounded-lg border border-[#E8DFD1] bg-[#FAF7F2] p-1">
                    {([12, 18, 24] as SchemeDuration[]).map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => handleDurationChange(d)}
                        className={`h-8 rounded-md text-xs font-bold transition-colors ${
                          durationMonths === d
                            ? 'bg-[#0B132B] text-[#F5E6C4]'
                            : 'text-[#5C5346] hover:text-[#0B132B]'
                        }`}
                      >
                        {d}M
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 rounded-xl border border-[#E8DFD1] bg-[#FAF7F2] p-4 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                    Customer Mobile
                  </label>
                  <input
                    type="tel"
                    placeholder="10-digit mobile"
                    value={customerMobile}
                    onChange={(e) => handleMobileInput(e.target.value)}
                    className="h-10 w-full rounded-lg border border-[#E8DFD1] bg-white px-3 font-mono text-sm focus:border-[#D4AF37] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                    Customer Name *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Full Name"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    className="h-10 w-full rounded-lg border border-[#E8DFD1] bg-white px-3 text-sm font-semibold focus:border-[#D4AF37] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                    Address
                  </label>
                  <input
                    type="text"
                    placeholder="Residential address"
                    value={customerAddress}
                    onChange={(e) => setCustomerAddress(e.target.value)}
                    className="h-10 w-full rounded-lg border border-[#E8DFD1] bg-white px-3 text-sm focus:border-[#D4AF37] focus:outline-none"
                  />
                </div>
              </div>

              {/* Financial Terms & Loss-Free Benefit Calculator */}
              <div className="space-y-4 rounded-xl border border-[#D4AF37]/60 bg-[#FEF9EC] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="font-display text-base font-bold text-[#0B132B]">
                    Loss-Free Shop Profit &amp; Customer Benefit Calculator
                  </h4>
                  {enrollEcon.isLossFree ? (
                    <span className="inline-flex items-center gap-1.5 rounded-md border border-emerald-300 bg-emerald-100 px-2.5 py-1 text-xs font-extrabold text-emerald-900">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Profitable / Loss-Free Scheme
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 rounded-md border border-amber-400 bg-amber-100 px-2.5 py-1 text-xs font-extrabold text-amber-950">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      Warning: Bonus Exceeds Expected Making Margin
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                      Monthly Installment (₹) *
                    </label>
                    <input
                      type="number"
                      step="any"
                      min="100"
                      required
                      value={monthlyInstallment}
                      onChange={(e) => setMonthlyInstallment(e.target.value)}
                      className="h-10 w-full rounded-lg border border-[#D4AF37] bg-white px-3 font-mono text-sm font-extrabold tabular-nums focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                      Expected Min. Making Charge (%)
                    </label>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      required
                      value={expectedMakingPct}
                      onChange={(e) => setExpectedMakingPct(e.target.value)}
                      className="h-10 w-full rounded-lg border border-[#E8DFD1] bg-white px-3 font-mono text-sm font-bold tabular-nums focus:border-[#D4AF37] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                      Customer Benefit Rule
                    </label>
                    <select
                      value={bonusRule}
                      onChange={(e) => setBonusRule(e.target.value as SchemeBonusRule)}
                      className="h-10 w-full rounded-lg border border-[#E8DFD1] bg-white px-2.5 text-xs font-semibold focus:border-[#D4AF37] focus:outline-none"
                    >
                      <option value="12M_50_PCT">Pay 11M + 50% of 12th Month Bonus</option>
                      <option value="12M_100_PCT">Pay 11M + 100% 12th Month Bonus</option>
                      <option value="18M_1M_BONUS">18M Plan: Pay 17M + 1 Month Bonus</option>
                      <option value="24M_2M_BONUS">24M Plan: Pay 22M + 2 Months Bonus</option>
                      <option value="CUSTOM">Custom Bonus (₹)</option>
                    </select>
                  </div>
                </div>

                {bonusRule === 'CUSTOM' && (
                  <div className="max-w-xs">
                    <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                      Custom Shop Bonus Amount (₹)
                    </label>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      value={customBonusAmount}
                      onChange={(e) => setCustomBonusAmount(e.target.value)}
                      className="h-10 w-full rounded-lg border border-[#E8DFD1] bg-white px-3 font-mono text-sm font-bold"
                    />
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3 rounded-lg border border-[#E5D3B3] bg-white p-3 sm:grid-cols-4">
                  <div>
                    <div className="text-[11px] font-semibold text-[#6E6354]">
                      Customer Pays ({enrollEcon.customerPayMonths}M)
                    </div>
                    <div className="font-mono text-sm font-bold text-[#0B132B] tabular-nums">
                      {formatINR(enrollEcon.totalCustomerPays, false)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] font-semibold text-[#6E6354]">Shop Bonus Given</div>
                    <div className="font-mono text-sm font-bold text-[#B8860B] tabular-nums">
                      {formatINR(enrollEcon.shopBonus, false)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] font-semibold text-[#6E6354]">Maturity Value</div>
                    <div className="font-mono text-sm font-extrabold text-[#0B132B] tabular-nums">
                      {formatINR(enrollEcon.maturityValue, false)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] font-semibold text-[#6E6354]">
                      Est. Making Margin ({expectedMakingPct || 0}%)
                    </div>
                    <div
                      className={`font-mono text-sm font-extrabold tabular-nums ${
                        enrollEcon.isLossFree ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {formatINR(enrollEcon.estimatedMakingMargin, false)}
                    </div>
                  </div>
                </div>
              </div>

              {enrollError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
                  {enrollError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5 border-t border-[#E8DFD1] pt-4">
                <button
                  type="button"
                  onClick={() => setShowEnrollModal(false)}
                  className="h-11 rounded-lg border border-[#E8DFD1] bg-white px-4 text-sm font-semibold text-[#5C5346] hover:bg-[#FAF7F2]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingScheme}
                  className="btn-gold h-11 rounded-lg px-6 text-sm font-bold disabled:opacity-60"
                >
                  {savingScheme ? 'Enrolling...' : 'Save & Generate Passbook Card'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* RECORD MONTHLY INSTALLMENT MODAL */}
      {payingScheme && (() => {
        const sum = getSchemePaidSummary(payingScheme);
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B132B]/75 p-4 backdrop-blur-xs">
            <div className="w-full max-w-md overflow-hidden rounded-2xl border border-[#D4AF37]/60 bg-white shadow-2xl">
              <div className="flex items-center justify-between border-b border-[#D4AF37]/40 bg-[#0B132B] px-5 py-4 text-white">
                <div>
                  <h3 className="font-display text-lg font-bold text-[#F5E6C4]">
                    Record Month {sum.paidCount + 1} Installment
                  </h3>
                  <p className="text-xs text-[#C7CDD8]">
                    {payingScheme.schemeNo} · {payingScheme.customerName}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setPayingScheme(null)}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[#F5E6C4]/80 hover:bg-white/10 hover:text-white"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <form onSubmit={handleRecordInstallment} className="space-y-4 p-5">
                <div className="rounded-xl border border-[#D4AF37]/60 bg-[#FEF9EC] p-3.5 text-center">
                  <div className="text-xs font-semibold text-[#5C5346]">Installment Amount</div>
                  <div className="mt-1 font-mono text-2xl font-extrabold text-[#785106] tabular-nums">
                    {formatINR(payingScheme.monthlyInstallment)}
                  </div>
                  <div className="mt-1 text-xs text-[#6E6354]">
                    Installment {sum.paidCount + 1} of {sum.totalPayableCount}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Payment Date
                    </label>
                    <input
                      type="date"
                      required
                      value={instDate}
                      onChange={(e) => setInstDate(e.target.value)}
                      className="h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Payment Mode
                    </label>
                    <select
                      value={instMode}
                      onChange={(e) => setInstMode(e.target.value as PaymentMode)}
                      className="h-10 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm font-semibold"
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
                    Remarks
                  </label>
                  <input
                    type="text"
                    value={instNote}
                    onChange={(e) => setInstNote(e.target.value)}
                    className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm"
                  />
                </div>

                <div className="flex items-center justify-end gap-2.5 border-t border-[#E8DFD1] pt-4">
                  <button
                    type="button"
                    onClick={() => setPayingScheme(null)}
                    className="h-10 rounded-lg border border-[#E8DFD1] bg-white px-4 text-xs font-semibold text-[#5C5346] hover:bg-[#FAF7F2]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingScheme}
                    className="btn-gold h-10 rounded-lg px-5 text-xs font-bold disabled:opacity-60"
                  >
                    {savingScheme ? 'Saving...' : 'Mark Paid & Sync Sheet'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {/* PREMATURE CLOSURE / FORECLOSE MODAL */}
      {closingScheme &&
        (() => {
          const sum = getSchemePaidSummary(closingScheme);
          const isUnderSixMonths = sum.paidCount < 6;
          const bonusVal = isUnderSixMonths
            ? 0
            : Math.max(0, round2(Number(closureBonusInput) || 0));
          const redeemableVal = round2(sum.totalPaidAmount + bonusVal);
          return (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B132B]/75 p-4 backdrop-blur-xs">
              <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-red-300 bg-white shadow-2xl">
                <div className="flex items-center justify-between border-b border-red-200 bg-[#0B132B] px-5 py-4 text-white">
                  <div>
                    <h3 className="font-display text-lg font-bold text-[#F5E6C4]">
                      Premature Closure / Foreclose Scheme
                    </h3>
                    <p className="text-xs text-[#C7CDD8]">
                      {closingScheme.schemeNo} · {closingScheme.customerName}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setClosingScheme(null)}
                    className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[#F5E6C4]/80 hover:bg-white/10"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>

                <form onSubmit={handleConfirmPrematureClosure} className="space-y-4 p-5">
                  {isUnderSixMonths ? (
                    <div className="flex items-start gap-2.5 rounded-xl border border-amber-400 bg-amber-50 p-3.5 text-xs text-amber-950">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                      <div>
                        <div className="font-bold">
                          Early Exit Rule (&lt; 6 Months Completed — {sum.paidCount} month
                          {sum.paidCount === 1 ? '' : 's'} paid)
                        </div>
                        <p className="mt-0.5 leading-relaxed">
                          Per showroom scheme policy, closing before 6 installments awards{' '}
                          <strong>Bonus Earned = Rs. 0</strong>. Redeemable Jewellery Value equals{' '}
                          <strong>Total Customer Principal Paid</strong> only.
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-[#E8DFD1] bg-[#FAF7F2] p-3 text-xs text-[#4A433B]">
                      Member completed <strong>{sum.paidCount}</strong> installments. Enter any
                      approved pro-rata bonus (default Rs. 0) to finalize settlement.
                    </div>
                  )}

                  <div className="grid grid-cols-3 gap-3 rounded-xl border border-[#E8DFD1] bg-[#FAF7F2] p-3.5">
                    <div>
                      <div className="text-[11px] font-semibold text-[#6E6354]">Principal Paid</div>
                      <div className="mt-0.5 font-mono text-sm font-extrabold text-[#0B132B] tabular-nums">
                        {formatINR(sum.totalPaidAmount)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] font-semibold text-[#6E6354]">Bonus Earned</div>
                      <div className="mt-0.5 font-mono text-sm font-extrabold text-red-700 tabular-nums">
                        {formatINR(bonusVal)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] font-semibold text-[#6E6354]">Redeemable Value</div>
                      <div className="mt-0.5 font-mono text-sm font-extrabold text-emerald-700 tabular-nums">
                        {formatINR(redeemableVal)}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">
                        Closure Date
                      </label>
                      <input
                        type="date"
                        required
                        value={closureDate}
                        onChange={(e) => setClosureDate(e.target.value)}
                        className="h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-xs"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">
                        Bonus Earned (₹) {isUnderSixMonths && '(Locked to ₹0)'}
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        disabled={isUnderSixMonths}
                        value={isUnderSixMonths ? '0' : closureBonusInput}
                        onChange={(e) => setClosureBonusInput(e.target.value)}
                        className="h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-sm font-bold disabled:bg-slate-100 disabled:text-slate-500"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Settlement Note
                    </label>
                    <textarea
                      rows={2}
                      value={closureNote}
                      onChange={(e) => setClosureNote(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-[#0B132B] focus:border-[#D4AF37] focus:outline-none"
                    />
                  </div>

                  <div className="flex items-center justify-end gap-2.5 border-t border-[#E8DFD1] pt-4">
                    <button
                      type="button"
                      onClick={() => setClosingScheme(null)}
                      className="h-10 rounded-lg border border-[#E8DFD1] bg-white px-4 text-xs font-semibold text-[#5C5346] hover:bg-[#FAF7F2]"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={savingScheme}
                      className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-red-700 px-5 text-xs font-bold text-white hover:bg-red-800 disabled:opacity-60"
                    >
                      <Ban className="h-3.5 w-3.5" />
                      {savingScheme ? 'Closing...' : 'Confirm Foreclosure & Print Voucher'}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          );
        })()}

      {/* PRINTABLE A5 PASSBOOK CARD / SETTLEMENT VOUCHER MODAL (PURE INLINE HEX) */}
      {cardScheme &&
        cardSummary &&
        (() => {
          const isSettlement = cardViewMode === 'SETTLEMENT' && cardScheme.status === 'CLOSED_EARLY';
          const schemeTermsLines = (settings.schemeTerms || '')
            .split(/\r?\n/)
            .map((l) => l.trim())
            .filter(Boolean);
          const termsToPrint =
            schemeTermsLines.length > 0
              ? schemeTermsLines
              : [
                  'Redeemable against Gold/Diamond jewellery purchase only. Cash refund is not permitted.',
                  'Premature closure before 6 months earns Rs. 0 bonus; redeemable value equals customer principal paid.',
                ];
          const shopNameBn = (settings.shopNameBn || '').trim();
          const serifFont = '"Cormorant Garamond", Georgia, serif';
          const sansFont = '"Plus Jakarta Sans", "Noto Sans Bengali", Arial, sans-serif';
          const bengaliFont = '"Noto Sans Bengali", "Hind Siliguri", sans-serif';

          return (
            <div className="no-print fixed inset-0 z-50 flex flex-col bg-[#0B132B]/85 backdrop-blur-xs">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#D4AF37]/40 bg-[#0B132B] px-4 py-3 text-white shadow-sm sm:px-6">
                <div className="flex flex-wrap items-center gap-3">
                  <h3 className="font-display text-lg font-bold text-[#F5E6C4]">
                    {isSettlement
                      ? `Scheme Settlement Voucher (A5) · ${cardScheme.schemeNo}`
                      : `Swarna Sanchay Passbook Card (A5) · ${cardScheme.schemeNo}`}
                  </h3>
                  {cardScheme.status === 'CLOSED_EARLY' && (
                    <div className="inline-flex rounded-lg border border-[#D4AF37]/40 bg-white/10 p-0.5">
                      <button
                        type="button"
                        onClick={() => setCardViewMode('SETTLEMENT')}
                        className={`rounded-md px-2.5 py-1 text-xs font-bold ${
                          isSettlement ? 'bg-[#D4AF37] text-[#0B132B]' : 'text-[#F5E6C4]'
                        }`}
                      >
                        Settlement Voucher
                      </button>
                      <button
                        type="button"
                        onClick={() => setCardViewMode('PASSBOOK')}
                        className={`rounded-md px-2.5 py-1 text-xs font-bold ${
                          !isSettlement ? 'bg-[#D4AF37] text-[#0B132B]' : 'text-[#F5E6C4]'
                        }`}
                      >
                        Passbook Card
                      </button>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleDownloadCardPdf}
                    disabled={downloadingCardPdf}
                    className="btn-gold inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-lg px-4 py-2 text-xs font-bold disabled:opacity-60"
                  >
                    <Download className="h-4 w-4" />
                    {downloadingCardPdf
                      ? 'Generating...'
                      : isSettlement
                        ? 'Download Voucher PDF'
                        : 'Download Card PDF'}
                  </button>
                  <button
                    type="button"
                    onClick={handlePrintCard}
                    className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#D4AF37]/50 bg-white/10 px-4 py-2 text-xs font-bold text-[#F5E6C4] hover:bg-white/20"
                  >
                    <Printer className="h-4 w-4 text-[#D4AF37]" />
                    {isSettlement ? 'Print Settlement Voucher' : 'Print Scheme Card (A5)'}
                  </button>
                  <a
                    href={buildSchemeWhatsAppUrl(cardScheme, settings)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-lg bg-emerald-700 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-800"
                  >
                    <MessageCircle className="h-4 w-4" />
                    Share on WhatsApp
                  </a>
                  <button
                    type="button"
                    onClick={() => setCardScheme(null)}
                    className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[#D4AF37]/30 text-[#F5E6C4]/80 hover:bg-white/10 hover:text-white"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-auto bg-[#FAF7F2]/15 p-4 sm:p-8">
                <div className="mx-auto w-fit shadow-2xl">
                  <div
                    id="scheme-card-print-area"
                    ref={cardRef}
                    style={{
                      width: '148mm',
                      maxWidth: '100%',
                      backgroundColor: '#ffffff',
                      color: '#0B132B',
                      fontFamily: sansFont,
                      fontSize: '9.5px',
                      lineHeight: 1.38,
                      wordSpacing: '2px',
                      letterSpacing: '0px',
                      padding: '8mm',
                      border: '2px solid #B8860B',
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
                        borderBottom: '2px solid #B8860B',
                        paddingBottom: '7px',
                        marginBottom: '9px',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', maxWidth: '62%' }}>
                        {settings.shopLogoBase64 && (
                          <img
                            src={settings.shopLogoBase64}
                            alt={settings.shopName}
                            referrerPolicy="no-referrer"
                            style={{
                              width: '36px',
                              height: '36px',
                              objectFit: 'contain',
                              border: '1px solid #E5D3B3',
                              borderRadius: '4px',
                              padding: '2px',
                            }}
                          />
                        )}
                        <div>
                          {shopNameBn && (
                            <div
                              data-bengali-text={shopNameBn}
                              data-bengali-max-width="230"
                              style={{
                                fontFamily: bengaliFont,
                                fontSize: '12px',
                                fontWeight: 700,
                                color: '#B8860B',
                                lineHeight: 1.25,
                              }}
                            >
                              {shopNameBn}
                            </div>
                          )}
                          <div
                            style={{
                              fontFamily: serifFont,
                              fontSize: '15px',
                              fontWeight: 700,
                              color: '#0B132B',
                              lineHeight: 1.1,
                            }}
                          >
                            {settings.shopName}
                          </div>
                          <div style={{ fontSize: '8px', color: '#374151', marginTop: '2px' }}>
                            {settings.address}
                          </div>
                          <div style={{ fontSize: '8px', color: '#374151' }}>
                            Ph: {settings.phone}
                          </div>
                        </div>
                      </div>
                      <div style={{ textAlign: 'right' }}>
                        <div
                          style={{
                            display: 'inline-block',
                            backgroundColor: isSettlement ? '#991b1b' : '#0B132B',
                            color: isSettlement ? '#ffffff' : '#F5E6C4',
                            padding: '4px 8px',
                            fontSize: '8.2px',
                            fontWeight: 800,
                            borderRadius: '4px',
                          }}
                        >
                          {isSettlement ? 'SCHEME SETTLEMENT VOUCHER' : 'SWARNA SANCHAY PASSBOOK'}
                        </div>
                        <div style={{ fontSize: '10.5px', fontWeight: 800, color: '#0B132B', marginTop: '4px' }}>
                          {cardScheme.schemeNo}
                        </div>
                        <div style={{ fontSize: '8px', color: '#4b5563' }}>
                          Start: {formatDateDisplay(cardScheme.startDate)}
                        </div>
                        {cardScheme.closedDate && (
                          <div style={{ fontSize: '8px', color: '#991b1b', fontWeight: 700 }}>
                            Closed: {formatDateDisplay(cardScheme.closedDate)}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Member Box */}
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        backgroundColor: '#FAF7F2',
                        border: '1px solid #E5D3B3',
                        borderRadius: '4px',
                        padding: '6px 9px',
                        marginBottom: '9px',
                      }}
                    >
                      <div>
                        <div style={{ fontSize: '7.5px', color: '#8C6209', fontWeight: 700 }}>
                          SCHEME MEMBER
                        </div>
                        <div style={{ fontSize: '10.5px', fontWeight: 800, color: '#0B132B' }}>
                          {cardScheme.customerName}
                        </div>
                        <div style={{ fontSize: '8.5px', color: '#374151' }}>
                          Ph: {cardScheme.customerMobile || '—'}
                          {cardScheme.customerAddress ? ` · ${cardScheme.customerAddress}` : ''}
                        </div>
                      </div>
                      <div style={{ textAlign: 'right' }}>
                        <div style={{ fontSize: '7.5px', color: '#8C6209', fontWeight: 700 }}>
                          PLAN &amp; STATUS
                        </div>
                        <div style={{ fontSize: '9.5px', fontWeight: 800, color: '#B8860B' }}>
                          {cardScheme.durationMonths} Months ·{' '}
                          {formatRs(cardScheme.monthlyInstallment, false)}/mo
                        </div>
                        <div
                          style={{
                            fontSize: '8.5px',
                            fontWeight: 700,
                            color: cardScheme.status === 'CLOSED_EARLY' ? '#991b1b' : '#0B132B',
                          }}
                        >
                          Status:{' '}
                          {cardScheme.status === 'CLOSED_EARLY'
                            ? 'CLOSED EARLY (FORECLOSED)'
                            : cardScheme.status}
                        </div>
                      </div>
                    </div>

                    {isSettlement ? (
                      <>
                        {/* Premature Closure Settlement Summary Box */}
                        <div
                          style={{
                            backgroundColor: '#FEF9EC',
                            border: '1.5px solid #B8860B',
                            borderRadius: '4px',
                            padding: '8px 10px',
                            marginBottom: '9px',
                          }}
                        >
                          <div
                            style={{
                              fontSize: '9px',
                              fontWeight: 800,
                              color: '#785106',
                              marginBottom: '5px',
                            }}
                          >
                            PREMATURE CLOSURE SETTLEMENT STATEMENT
                          </div>
                          <table style={{ width: '100%', fontSize: '9.2px' }}>
                            <tbody>
                              <tr>
                                <td style={{ padding: '2.5px 0', color: '#374151' }}>
                                  Installments Completed
                                </td>
                                <td style={{ padding: '2.5px 0', textAlign: 'right', fontWeight: 700 }}>
                                  {cardSummary.paidCount} of {cardSummary.totalPayableCount} Months
                                </td>
                              </tr>
                              <tr>
                                <td style={{ padding: '2.5px 0', color: '#374151' }}>
                                  Total Customer Principal Paid
                                </td>
                                <td style={{ padding: '2.5px 0', textAlign: 'right', fontWeight: 700 }}>
                                  {formatRs(cardSummary.totalPaidAmount)}
                                </td>
                              </tr>
                              <tr>
                                <td style={{ padding: '2.5px 0', color: '#991b1b', fontWeight: 700 }}>
                                  Bonus Earned (Early Closure Rule)
                                </td>
                                <td
                                  style={{
                                    padding: '2.5px 0',
                                    textAlign: 'right',
                                    fontWeight: 700,
                                    color: '#991b1b',
                                  }}
                                >
                                  {formatRs(cardScheme.earlyClosureBonusEarned ?? 0)}
                                </td>
                              </tr>
                              <tr style={{ borderTop: '1.5px solid #B8860B' }}>
                                <td
                                  style={{
                                    padding: '5px 0 2px',
                                    fontWeight: 800,
                                    fontSize: '10px',
                                    color: '#0B132B',
                                  }}
                                >
                                  NET REDEEMABLE JEWELLERY VALUE
                                </td>
                                <td
                                  style={{
                                    padding: '5px 0 2px',
                                    textAlign: 'right',
                                    fontWeight: 800,
                                    fontSize: '11.5px',
                                    color: '#0B132B',
                                  }}
                                >
                                  {formatRs(
                                    cardScheme.redeemableValue ?? cardSummary.totalPaidAmount
                                  )}
                                </td>
                              </tr>
                            </tbody>
                          </table>
                          {cardScheme.closureNote && (
                            <div
                              style={{
                                marginTop: '6px',
                                paddingTop: '5px',
                                borderTop: '1px dashed #D4AF37',
                                fontSize: '8.2px',
                                color: '#4B5563',
                              }}
                            >
                              <strong>Settlement Note:</strong> {cardScheme.closureNote}
                            </div>
                          )}
                        </div>

                        {/* Paid Installments Audit Table */}
                        <table
                          style={{
                            width: '100%',
                            borderCollapse: 'collapse',
                            fontSize: '8.4px',
                            border: '1px solid #E5D3B3',
                            marginBottom: '9px',
                          }}
                        >
                          <thead>
                            <tr style={{ backgroundColor: '#0B132B', color: '#F5E6C4' }}>
                              <th style={{ padding: '4px 6px', textAlign: 'left' }}>Month</th>
                              <th style={{ padding: '4px 6px', textAlign: 'left' }}>Paid Date</th>
                              <th style={{ padding: '4px 6px', textAlign: 'left' }}>Mode</th>
                              <th style={{ padding: '4px 6px', textAlign: 'right' }}>Amount (Rs.)</th>
                            </tr>
                          </thead>
                          <tbody>
                            {(cardScheme.installments || []).filter((i) => i.paid).length === 0 ? (
                              <tr>
                                <td
                                  colSpan={4}
                                  style={{ padding: '6px', textAlign: 'center', color: '#6b7280' }}
                                >
                                  No installments recorded before closure.
                                </td>
                              </tr>
                            ) : (
                              (cardScheme.installments || [])
                                .filter((i) => i.paid)
                                .map((inst) => (
                                  <tr
                                    key={inst.monthNumber}
                                    style={{ borderBottom: '1px solid #E5D3B3' }}
                                  >
                                    <td style={{ padding: '3.5px 6px', fontWeight: 700 }}>
                                      Month {inst.monthNumber}
                                    </td>
                                    <td style={{ padding: '3.5px 6px' }}>
                                      {formatDateDisplay(inst.paidDate || '')}
                                    </td>
                                    <td style={{ padding: '3.5px 6px' }}>{inst.mode || 'Cash'}</td>
                                    <td
                                      style={{
                                        padding: '3.5px 6px',
                                        textAlign: 'right',
                                        fontWeight: 700,
                                      }}
                                    >
                                      {formatRs(inst.amount)}
                                    </td>
                                  </tr>
                                ))
                            )}
                          </tbody>
                        </table>
                      </>
                    ) : (
                      <>
                        {/* Installment Grid Boxes (12 / 18 / 24) */}
                        <div
                          style={{
                            display: 'grid',
                            gridTemplateColumns: 'repeat(4, 1fr)',
                            gap: '5px',
                            marginBottom: '9px',
                          }}
                        >
                          {Array.from({ length: cardScheme.durationMonths }, (_, i) => {
                            const monthNum = i + 1;
                            const isBonusMonth = monthNum > cardSummary.customerPayMonths;
                            const inst = (cardScheme.installments || []).find(
                              (x) => x.monthNumber === monthNum && x.paid
                            );
                            return (
                              <div
                                key={monthNum}
                                style={{
                                  border: isBonusMonth
                                    ? '1px solid #B8860B'
                                    : inst
                                      ? '1px solid #15803d'
                                      : '1px solid #d1d5db',
                                  backgroundColor: isBonusMonth
                                    ? '#FEF9EC'
                                    : inst
                                      ? '#f0fdf4'
                                      : '#ffffff',
                                  borderRadius: '4px',
                                  padding: '4px',
                                  textAlign: 'center',
                                  minHeight: '38px',
                                }}
                              >
                                <div style={{ fontSize: '7.8px', fontWeight: 700, color: '#4b5563' }}>
                                  Month {monthNum}
                                </div>
                                {isBonusMonth ? (
                                  <>
                                    <div style={{ fontSize: '8px', fontWeight: 800, color: '#B8860B', marginTop: '2px' }}>
                                      SHOP BONUS
                                    </div>
                                    <div style={{ fontSize: '7.5px', color: '#785106' }}>
                                      {cardScheme.bonusRule === '12M_50_PCT' ? '50% Bonus' : '100% Bonus'}
                                    </div>
                                  </>
                                ) : inst ? (
                                  <>
                                    <div style={{ fontSize: '8.5px', fontWeight: 800, color: '#15803d', marginTop: '2px' }}>
                                      PAID
                                    </div>
                                    <div style={{ fontSize: '7.2px', color: '#166534' }}>
                                      {formatDateDisplay(inst.paidDate || '')}
                                    </div>
                                  </>
                                ) : (
                                  <div style={{ fontSize: '8px', color: '#9ca3af', marginTop: '4px' }}>
                                    {cardScheme.status === 'CLOSED_EARLY' ? 'Closed' : 'Due'}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>

                        {/* Maturity / Early Closure Summary */}
                        <div
                          style={{
                            backgroundColor: '#FAF7F2',
                            border: '1px solid #E5D3B3',
                            borderRadius: '4px',
                            padding: '6px 9px',
                            marginBottom: '8px',
                          }}
                        >
                          <table style={{ width: '100%', fontSize: '9px' }}>
                            <tbody>
                              <tr>
                                <td style={{ padding: '2px 0', color: '#374151' }}>
                                  Installments Deposited ({cardSummary.paidCount}/
                                  {cardSummary.totalPayableCount})
                                </td>
                                <td style={{ padding: '2px 0', textAlign: 'right', fontWeight: 700 }}>
                                  {formatRs(cardSummary.totalPaidAmount)}
                                </td>
                              </tr>
                              <tr>
                                <td style={{ padding: '2px 0', color: '#B8860B', fontWeight: 700 }}>
                                  {cardScheme.status === 'CLOSED_EARLY'
                                    ? 'Bonus Earned (Early Closure)'
                                    : 'Shop Maturity Bonus'}
                                </td>
                                <td
                                  style={{
                                    padding: '2px 0',
                                    textAlign: 'right',
                                    fontWeight: 700,
                                    color: '#B8860B',
                                  }}
                                >
                                  {cardScheme.status === 'CLOSED_EARLY'
                                    ? formatRs(cardScheme.earlyClosureBonusEarned ?? 0)
                                    : `+${formatRs(cardScheme.shopBonusAmount)}`}
                                </td>
                              </tr>
                              <tr style={{ borderTop: '1px solid #B8860B' }}>
                                <td style={{ padding: '4px 0 1px', fontWeight: 800, color: '#0B132B' }}>
                                  {cardScheme.status === 'CLOSED_EARLY'
                                    ? 'Redeemable Jewellery Value'
                                    : 'Total Maturity Value'}
                                </td>
                                <td
                                  style={{
                                    padding: '4px 0 1px',
                                    textAlign: 'right',
                                    fontWeight: 800,
                                    fontSize: '10.5px',
                                    color: '#0B132B',
                                  }}
                                >
                                  {cardScheme.status === 'CLOSED_EARLY'
                                    ? formatRs(
                                        cardScheme.redeemableValue ?? cardSummary.totalPaidAmount
                                      )
                                    : formatRs(cardScheme.maturityValue)}
                                </td>
                              </tr>
                            </tbody>
                          </table>
                        </div>
                      </>
                    )}

                    {/* Editable Scheme Terms & Conditions Box */}
                    <div
                      style={{
                        border: '1px solid #E5D3B3',
                        backgroundColor: '#FDFBF7',
                        borderRadius: '4px',
                        padding: '5px 8px',
                        fontSize: '7.6px',
                        color: '#4B5563',
                        lineHeight: 1.4,
                        marginBottom: '14px',
                      }}
                    >
                      <div style={{ fontWeight: 700, color: '#0B132B', marginBottom: '2px' }}>
                        Scheme Terms &amp; Conditions:
                      </div>
                      {termsToPrint.map((line, idx) => (
                        <div key={idx} style={{ marginTop: idx > 0 ? '1.5px' : 0 }}>
                          • {line.replace(/^[-•*]\s*/, '')}
                        </div>
                      ))}
                    </div>

                    {/* Signatures */}
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <div style={{ textAlign: 'center', width: '40%' }}>
                        <div
                          style={{
                            borderTop: '1px solid #9ca3af',
                            paddingTop: '3px',
                            fontSize: '8.5px',
                            fontWeight: 700,
                          }}
                        >
                          Member Signature
                        </div>
                      </div>
                      <div style={{ textAlign: 'center', width: '44%' }}>
                        <div
                          style={{
                            borderTop: '1px solid #9ca3af',
                            paddingTop: '3px',
                            fontSize: '8.5px',
                            fontWeight: 700,
                          }}
                        >
                          For {settings.shopName}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          );
        })()}
    </div>
  );
};
