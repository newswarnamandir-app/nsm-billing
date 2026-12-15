import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  CreditCard,
  Download,
  FileSpreadsheet,
  FileText,
  Landmark,
  Plus,
  Printer,
  Scale,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Trash2,
  Wallet,
} from 'lucide-react';
import { GallaClosingSlipModal } from './GallaClosingSlipModal';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  BondhokiLoan,
  CashOutflowEntry,
  Invoice,
  MetalCategory,
  PaymentMode,
  RateHistoryEntry,
  ShopSettings,
  StockItem,
  SwarnaSanchayScheme,
} from '../types';
import {
  calculateBondhokiInterest,
  formatDateDisplay,
  formatINR,
  formatRs,
  getCurrentIndianFinancialYear,
  getDefaultRateForCategory,
  getMetalDisplayLabel,
  getSchemePaidSummary,
  getTodayIST,
  isAdvanceOrderInvoice,
  isConvertedOrderInvoice,
  isGoldCategory,
  isOpeningDueInvoice,
  isRevenueCountingBill,
  isSilverCategory,
  normalizePaymentHistory,
  round2,
  round3,
} from '../utils/calculations';
import {
  exportCaTaxLedgerExcel,
  exportRowsToCsvWithBom,
  exportSummaryReportPdf,
} from '../utils/exportUtils';
import { getOutflowCategoryLabel } from './CashOutflowModal';

interface DashboardTabProps {
  bills: Invoice[];
  bondhokiLoans: BondhokiLoan[];
  schemes: SwarnaSanchayScheme[];
  stockItems: StockItem[];
  rateHistory: RateHistoryEntry[];
  cashOutflows?: CashOutflowEntry[];
  settings: ShopSettings;
  isAdmin?: boolean;
  canLogCashOutflow?: boolean;
  onOpenCashOutflow?: () => void;
  onDeleteCashOutflow?: (id: string) => Promise<void>;
  onOpenSettings?: () => void;
}

const MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

const PIE_COLORS = ['#B8860B', '#0B132B', '#0f766e', '#D4AF37', '#785106'];

function addToGallaBucket(
  buckets: { cash: number; upi: number; bank: number; card: number; other: number },
  mode: PaymentMode | string | undefined,
  amount: number
) {
  const cleanAmt = Number(amount) || 0;
  if (cleanAmt <= 0) return;
  if (mode === 'Cash') buckets.cash = round2(buckets.cash + cleanAmt);
  else if (mode === 'UPI') buckets.upi = round2(buckets.upi + cleanAmt);
  else if (mode === 'Bank Transfer') buckets.bank = round2(buckets.bank + cleanAmt);
  else if (mode === 'Card') buckets.card = round2(buckets.card + cleanAmt);
  else buckets.other = round2(buckets.other + cleanAmt);
}

const GST_GOODS_THRESHOLD_RS = 4000000; // Rs. 40,00,000 Indian GST Goods Limit

export const DashboardTab: React.FC<DashboardTabProps> = ({
  bills,
  bondhokiLoans,
  schemes,
  stockItems,
  rateHistory,
  cashOutflows = [],
  settings,
  isAdmin = false,
  canLogCashOutflow = false,
  onOpenCashOutflow,
  onDeleteCashOutflow,
  onOpenSettings,
}) => {
  const todayIso = getTodayIST();
  const [gallaDate, setGallaDate] = useState<string>(todayIso);
  const [selectedYear, setSelectedYear] = useState<string>('ALL');
  const [selectedMonth, setSelectedMonth] = useState<string>('ALL');
  const [exportingPdf, setExportingPdf] = useState(false);
  const [closingSlipOpen, setClosingSlipOpen] = useState(false);

  const availableYears = useMemo(() => {
    const years = new Set<string>([todayIso.slice(0, 4)]);
    for (const b of bills) {
      if (b.date && b.date.length >= 4) years.add(b.date.slice(0, 4));
    }
    for (const l of bondhokiLoans) {
      if (l.loanDate && l.loanDate.length >= 4) years.add(l.loanDate.slice(0, 4));
    }
    return Array.from(years).sort((a, b) => b.localeCompare(a));
  }, [bills, bondhokiLoans, todayIso]);

  // Daily Galla (Cashbox) accurately reconciles exact Net Cash in Drawer vs UPI / Bank Transfer / Card
  // Formula: (Opening Cash + Cash Sales + Order Advances + Cash Due Recovered + Cash Scheme Installments + Cash Bondhoki Repaid)
  //        - (Bondhoki Cash Lent + Shop Expenses + Owner Personal Withdrawals + Order Cash Refunds)
  const dailyGalla = useMemo(() => {
    const buckets = { cash: 0, upi: 0, bank: 0, card: 0, other: 0 };
    const openingCash = Math.max(0, round2(Number(settings.openingCashBalance) || 0));
    let cashSales = 0;
    let cashOrderAdvances = 0;
    let cashDueRecovered = 0;
    let cashSchemeInstallments = 0;
    let cashBondhokiCollected = 0;
    let cashBondhokiDisbursed = 0;
    let bondhokiDisbursedCount = 0;
    let cashShopExpenses = 0;
    let cashOwnerDrawings = 0;
    let cashOrderRefunds = 0;

    let retailBillsTotal = 0;
    let retailTxnCount = 0;
    let bondhokiTotal = 0;
    let bondhokiTxnCount = 0;
    let schemeTotal = 0;
    let schemeTxnCount = 0;

    const billsByNo = new Map<string, Invoice>();
    for (const b of bills) {
      billsByNo.set(b.invoiceNumber, b);
    }

    for (const bill of bills) {
      // Skip CANCELLED bills and CONVERTED orders (their carried-forward pay-ord-adv-* entries
      // already live on the converted Final Bill, preventing any double-counting).
      if (bill.status === 'CANCELLED' || isConvertedOrderInvoice(bill)) {
        continue;
      }
      const isOrder = isAdvanceOrderInvoice(bill);
      const isOpening = isOpeningDueInvoice(bill);
      const history = normalizePaymentHistory(bill);
      for (const entry of history) {
        const entryId = entry.id || '';
        const isInitialEntry = entryId.startsWith('pay-init-');
        const isOrderAdvanceEntry = isOrder || entryId.startsWith('pay-ord-adv-');
        if (isOpening && isInitialEntry) continue;
        if (entry.date !== gallaDate) continue;
        const amt = Number(entry.amount) || 0;
        if (amt <= 0) continue;
        const entryMode: PaymentMode = entry.mode || 'Cash';
        addToGallaBucket(buckets, entryMode, amt);
        if (entryMode === 'Cash') {
          if (isOrderAdvanceEntry) {
            cashOrderAdvances = round2(cashOrderAdvances + amt);
          } else if (!isOpening && isInitialEntry) {
            cashSales = round2(cashSales + amt);
          } else {
            cashDueRecovered = round2(cashDueRecovered + amt);
          }
        }
        retailBillsTotal = round2(retailBillsTotal + amt);
        retailTxnCount += 1;
      }
    }

    for (const loan of bondhokiLoans) {
      if (loan.loanDate === gallaDate) {
        const disbursed = Math.max(0, Number(loan.principalAmount) || 0);
        if (disbursed > 0) {
          cashBondhokiDisbursed = round2(cashBondhokiDisbursed + disbursed);
          bondhokiDisbursedCount += 1;
        }
      }
      for (const entry of loan.paymentHistory || []) {
        if (entry.date !== gallaDate) continue;
        const amt = round2((Number(entry.interestPaid) || 0) + (Number(entry.principalPaid) || 0));
        if (amt <= 0) continue;
        const entryMode: PaymentMode = entry.mode || 'Cash';
        addToGallaBucket(buckets, entryMode, amt);
        if (entryMode === 'Cash') {
          cashBondhokiCollected = round2(cashBondhokiCollected + amt);
        }
        bondhokiTotal = round2(bondhokiTotal + amt);
        bondhokiTxnCount += 1;
      }
    }

    for (const scheme of schemes) {
      for (const inst of scheme.installments || []) {
        if (!inst.paid || inst.paidDate !== gallaDate) continue;
        const amt = Number(inst.amount) || 0;
        if (amt <= 0) continue;
        const instMode: PaymentMode = inst.mode || 'Cash';
        addToGallaBucket(buckets, instMode, amt);
        if (instMode === 'Cash') {
          cashSchemeInstallments = round2(cashSchemeInstallments + amt);
        }
        schemeTotal = round2(schemeTotal + amt);
        schemeTxnCount += 1;
      }
    }

    const dayOutflows = cashOutflows
      .filter((e) => e.date === gallaDate)
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));

    // Track remaining same-day excluded cash inflow per cancelled/order bill so same-day refunds
    // do not double-deduct cash that was already excluded from today's Galla inflows.
    const sameDayRefundOffsetRemaining = new Map<string, number>();

    for (const exp of dayOutflows) {
      if (exp.paymentMode !== 'Cash') continue;
      const amt = Math.max(0, Number(exp.amount) || 0);
      if (exp.category === 'SHOP_EXPENSE') {
        cashShopExpenses = round2(cashShopExpenses + amt);
      } else if (exp.category === 'OWNER_DRAWING') {
        cashOwnerDrawings = round2(cashOwnerDrawings + amt);
      } else if (exp.category === 'ORDER_REFUND') {
        let deductibleRefund = amt;
        if (exp.referenceNo) {
          const refBill = billsByNo.get(exp.referenceNo);
          // Only offset same-day cash inflow when the linked bill is CANCELLED (so its inflow was excluded above)
          if (refBill && refBill.status === 'CANCELLED') {
            if (!sameDayRefundOffsetRemaining.has(refBill.invoiceNumber)) {
              const sameDayCashOnRef = normalizePaymentHistory(refBill)
                .filter((p) => p.date === gallaDate && (p.mode || 'Cash') === 'Cash')
                .reduce((s, p) => s + Math.max(0, Number(p.amount) || 0), 0);
              sameDayRefundOffsetRemaining.set(refBill.invoiceNumber, round2(sameDayCashOnRef));
            }
            const offsetAvail = sameDayRefundOffsetRemaining.get(refBill.invoiceNumber) || 0;
            const absorbed = Math.min(deductibleRefund, offsetAvail);
            deductibleRefund = round2(deductibleRefund - absorbed);
            sameDayRefundOffsetRemaining.set(
              refBill.invoiceNumber,
              round2(offsetAvail - absorbed)
            );
          }
        }
        cashOrderRefunds = round2(cashOrderRefunds + deductibleRefund);
      }
    }

    const totalCashInflow = round2(
      cashSales +
        cashOrderAdvances +
        cashDueRecovered +
        cashSchemeInstallments +
        cashBondhokiCollected
    );
    const totalCashOutflow = round2(
      cashBondhokiDisbursed + cashShopExpenses + cashOwnerDrawings + cashOrderRefunds
    );
    const netCashInDrawer = round2(openingCash + totalCashInflow - totalCashOutflow);
    const totalCollection = round2(
      buckets.cash + buckets.upi + buckets.bank + buckets.card + buckets.other
    );
    const digitalTotal = round2(buckets.upi + buckets.bank + buckets.card + buckets.other);

    return {
      ...buckets,
      openingCash,
      cashSales,
      cashOrderAdvances,
      cashDueRecovered,
      cashSchemeInstallments,
      cashBondhokiCollected,
      cashBondhokiDisbursed,
      bondhokiDisbursedCount,
      cashShopExpenses,
      cashOwnerDrawings,
      cashOrderRefunds,
      dayOutflows,
      totalCashInflow,
      totalCashOutflow,
      netCashInDrawer,
      totalCollection,
      digitalTotal,
      retailBillsTotal,
      retailTxnCount,
      bondhokiTotal,
      bondhokiTxnCount,
      schemeTotal,
      schemeTxnCount,
    };
  }, [bills, bondhokiLoans, schemes, cashOutflows, gallaDate, settings.openingCashBalance]);

  // AS-2 Legal Closing Stock Valuation (Purchase Cost for Tax/CA Filing vs Current Market Value Ref)
  const as2StockValuation = useMemo(() => {
    const byPurity = new Map<
      string,
      {
        label: string;
        category: MetalCategory;
        pieces: number;
        netGm: number;
        purchaseCostTotal: number;
        costedItems: number;
        uncostedItems: number;
        marketRate: number;
        marketValue: number;
      }
    >();

    for (const s of stockItems) {
      if (s.status !== 'AVAILABLE') continue;
      const label = getMetalDisplayLabel(s.metalCategory, s.customMetalName);
      const rate = getDefaultRateForCategory(s.metalCategory, settings);
      const existing = byPurity.get(label) || {
        label,
        category: s.metalCategory,
        pieces: 0,
        netGm: 0,
        purchaseCostTotal: 0,
        costedItems: 0,
        uncostedItems: 0,
        marketRate: rate,
        marketValue: 0,
      };
      const net = Math.max(0, Number(s.netWeight) || 0);
      const pcs = Math.max(0, Number(s.pieceCount) || 0);
      const cost = Math.max(0, Number(s.purchaseCost) || 0);
      existing.pieces += pcs;
      existing.netGm = round3(existing.netGm + net);
      existing.purchaseCostTotal = round2(existing.purchaseCostTotal + cost);
      if (cost > 0) existing.costedItems += 1;
      else existing.uncostedItems += 1;
      existing.marketValue = round2(existing.netGm * existing.marketRate);
      byPurity.set(label, existing);
    }

    const rows = Array.from(byPurity.values());
    const totalBookValue = round2(rows.reduce((sum, r) => sum + r.purchaseCostTotal, 0));
    const totalMarketValue = round2(rows.reduce((sum, r) => sum + r.marketValue, 0));
    const totalNetGm = round3(rows.reduce((sum, r) => sum + r.netGm, 0));
    const totalPieces = rows.reduce((sum, r) => sum + r.pieces, 0);
    const totalUncosted = rows.reduce((sum, r) => sum + r.uncostedItems, 0);

    return {
      rows,
      totalBookValue,
      totalMarketValue,
      totalNetGm,
      totalPieces,
      totalUncosted,
    };
  }, [stockItems, settings]);

  const matchesDateFilter = (isoDate?: string) => {
    if (!isoDate) return selectedYear === 'ALL' && selectedMonth === 'ALL';
    const [y, m] = isoDate.split('-');
    if (selectedYear !== 'ALL' && y !== selectedYear) return false;
    if (selectedMonth !== 'ALL' && m !== selectedMonth) return false;
    return true;
  };

  // Strictly exclude CANCELLED, CONVERTED, ORDER/ESTIMATE, and Purono Khata OPENING_DUE from Sales Revenue & GST Turnover
  const filteredBills = useMemo(
    () => bills.filter((b) => isRevenueCountingBill(b) && matchesDateFilter(b.date)),
    [bills, selectedYear, selectedMonth]
  );

  // Active receivables (finalized sales + Purono Khata opening balances; excludes CANCELLED, CONVERTED, ORDER/ESTIMATE)
  const activeReceivableBills = useMemo(
    () =>
      bills.filter(
        (b) =>
          b.status !== 'CANCELLED' &&
          !isConvertedOrderInvoice(b) &&
          !isAdvanceOrderInvoice(b)
      ),
    [bills]
  );

  const openingDueCount = useMemo(
    () =>
      activeReceivableBills.filter(
        (b) => isOpeningDueInvoice(b) && (Number(b.balanceDue ?? b.dueAmount) || 0) > 0.01
      ).length,
    [activeReceivableBills]
  );

  const cancelledBillsCount = useMemo(
    () => bills.filter((b) => b.status === 'CANCELLED' && matchesDateFilter(b.date)).length,
    [bills, selectedYear, selectedMonth]
  );

  const filteredLoans = useMemo(
    () => bondhokiLoans.filter((l) => matchesDateFilter(l.loanDate)),
    [bondhokiLoans, selectedYear, selectedMonth]
  );

  // Smart GST Threshold Radar (Indian Financial Year: Apr 1 - Mar 31 vs Rs. 40,00,000)
  const isNonGstMode = !(settings.gstin || '').trim();
  const gstThresholdRadar = useMemo(() => {
    const fy = getCurrentIndianFinancialYear();
    let fySalesTurnover = 0;
    let fyBillCount = 0;
    for (const b of bills) {
      if (!isRevenueCountingBill(b)) continue;
      if (b.date && b.date >= fy.startIso && b.date <= fy.endIso) {
        fySalesTurnover += Number(b.grandTotal) || 0;
        fyBillCount += 1;
      }
    }
    fySalesTurnover = round2(fySalesTurnover);
    const pctRaw = (fySalesTurnover / GST_GOODS_THRESHOLD_RS) * 100;
    const pctCapped = Math.min(100, round2(pctRaw));
    const remaining = round2(Math.max(0, GST_GOODS_THRESHOLD_RS - fySalesTurnover));
    const status: 'SAFE' | 'AMBER' | 'RED' =
      pctRaw >= 95 ? 'RED' : pctRaw >= 80 ? 'AMBER' : 'SAFE';

    return {
      fy,
      fySalesTurnover,
      fyBillCount,
      pctRaw: round2(pctRaw),
      pctCapped,
      remaining,
      status,
    };
  }, [bills]);

  const salesMetrics = useMemo(() => {
    let totalRevenue = 0;
    let totalPendingDues = 0;
    let goldSalesRs = 0;
    let goldSoldGm = 0;
    let silverSalesRs = 0;
    let silverSoldGm = 0;
    let diamondStoneSalesRs = 0;

    for (const bill of filteredBills) {
      totalRevenue += Number(bill.grandTotal) || 0;

      for (const item of bill.items) {
        if (isGoldCategory(item.metalCategory)) {
          goldSalesRs += item.metalValue + item.makingChargeAmount + item.hallmarkCharge;
          goldSoldGm += item.netWeight;
        } else if (isSilverCategory(item.metalCategory)) {
          silverSalesRs += item.metalValue + item.makingChargeAmount + item.hallmarkCharge;
          silverSoldGm += item.netWeight;
        } else if (item.metalCategory === 'Diamond/Stone') {
          diamondStoneSalesRs += item.metalValue + item.makingChargeAmount;
        }
        diamondStoneSalesRs += item.stoneValue;
      }
    }

    // Market Receivable includes both current bills and Purono Khata opening balances
    for (const bill of activeReceivableBills) {
      if (isOpeningDueInvoice(bill) || matchesDateFilter(bill.date)) {
        totalPendingDues += Number(bill.balanceDue ?? bill.dueAmount) || 0;
      }
    }

    return {
      totalRevenue: round2(totalRevenue),
      totalInvoices: filteredBills.length,
      totalPendingDues: round2(totalPendingDues),
      goldSalesRs: round2(goldSalesRs),
      goldSoldGm: round3(goldSoldGm),
      silverSalesRs: round2(silverSalesRs),
      silverSoldGm: round3(silverSoldGm),
      diamondStoneSalesRs: round2(diamondStoneSalesRs),
    };
  }, [filteredBills, activeReceivableBills, selectedYear, selectedMonth]);

  const bondhokiMetrics = useMemo(() => {
    let activePrincipalLent = 0;
    let totalAccruedInterest = 0;
    let totalInterestCollected = 0;
    let activePledgedGoldGm = 0;

    for (const loan of bondhokiLoans) {
      totalInterestCollected += Number(loan.interestPaid) || 0;
      const calc = calculateBondhokiInterest(loan);
      if (loan.status === 'ACTIVE') {
        activePrincipalLent += calc.remainingPrincipal;
        totalAccruedInterest += Math.max(0, calc.accruedInterest - (Number(loan.interestPaid) || 0));
        if (loan.metal === 'Gold 22K' || loan.metal === 'Gold 18K' || loan.metal === 'Gold 14K') {
          activePledgedGoldGm += Number(loan.netWeight) || 0;
        }
      }
    }

    return {
      activePrincipalLent: round2(activePrincipalLent),
      totalAccruedInterest: round2(totalAccruedInterest),
      totalInterestCollected: round2(totalInterestCollected),
      activePledgedGoldGm: round3(activePledgedGoldGm),
    };
  }, [bondhokiLoans]);

  const schemeMetrics = useMemo(() => {
    let activeMembers = 0;
    let totalAdvanceCollected = 0;
    let totalMaturityCommitted = 0;

    for (const scheme of schemes) {
      const summary = getSchemePaidSummary(scheme);
      if (scheme.status === 'ACTIVE' || scheme.status === 'MATURED') {
        activeMembers += 1;
        totalAdvanceCollected += summary.totalPaidAmount;
        totalMaturityCommitted += Number(scheme.maturityValue) || 0;
      }
    }

    return {
      activeMembers,
      totalAdvanceCollected: round2(totalAdvanceCollected),
      totalMaturityCommitted: round2(totalMaturityCommitted),
    };
  }, [schemes]);

  const barChartData = useMemo(() => {
    if (selectedMonth !== 'ALL') {
      const dayMap = new Map<string, { sales: number; lending: number }>();
      for (const b of filteredBills) {
        const day = b.date?.slice(8, 10) || '01';
        const cur = dayMap.get(day) || { sales: 0, lending: 0 };
        cur.sales = round2(cur.sales + (Number(b.grandTotal) || 0));
        dayMap.set(day, cur);
      }
      for (const l of filteredLoans) {
        const day = l.loanDate?.slice(8, 10) || '01';
        const cur = dayMap.get(day) || { sales: 0, lending: 0 };
        cur.lending = round2(cur.lending + (Number(l.principalAmount) || 0));
        dayMap.set(day, cur);
      }
      return Array.from(dayMap.entries())
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([day, val]) => ({ label: `Day ${day}`, ...val }));
    }

    const monthTotals = Array.from({ length: 12 }, (_, idx) => ({
      label: MONTH_NAMES[idx],
      sales: 0,
      lending: 0,
    }));

    for (const b of filteredBills) {
      if (!b.date) continue;
      const mIdx = parseInt(b.date.slice(5, 7), 10) - 1;
      if (mIdx >= 0 && mIdx < 12) {
        monthTotals[mIdx].sales = round2(monthTotals[mIdx].sales + (Number(b.grandTotal) || 0));
      }
    }
    for (const l of filteredLoans) {
      if (!l.loanDate) continue;
      const mIdx = parseInt(l.loanDate.slice(5, 7), 10) - 1;
      if (mIdx >= 0 && mIdx < 12) {
        monthTotals[mIdx].lending = round2(
          monthTotals[mIdx].lending + (Number(l.principalAmount) || 0)
        );
      }
    }
    return monthTotals;
  }, [filteredBills, filteredLoans, selectedMonth]);

  const pieChartData = useMemo(() => {
    return [
      { name: 'Gold Sales', value: salesMetrics.goldSalesRs },
      { name: 'Silver Sales', value: salesMetrics.silverSalesRs },
      { name: 'Diamond / Stone', value: salesMetrics.diamondStoneSalesRs },
      { name: 'Bondhoki Lent', value: bondhokiMetrics.activePrincipalLent },
      { name: 'Scheme Advances', value: schemeMetrics.totalAdvanceCollected },
    ].filter((d) => d.value > 0);
  }, [salesMetrics, bondhokiMetrics, schemeMetrics]);

  const sortedRateHistoryAsc = useMemo(() => {
    return [...rateHistory]
      .sort((a, b) => (a.date || '').localeCompare(b.date || ''))
      .map((r) => ({
        ...r,
        rate14k: r.rate14k ?? Math.round((r.rate22k || 0) * 0.64),
        rate9k: r.rate9k ?? Math.round((r.rate22k || 0) * 0.41),
        rateSilver925: r.rateSilver925 ?? Math.round((r.rateSilver || 0) * 1.22),
        dateLabel: formatDateDisplay(r.date),
      }));
  }, [rateHistory]);

  const sortedRateHistoryDesc = useMemo(
    () => [...sortedRateHistoryAsc].reverse(),
    [sortedRateHistoryAsc]
  );

  const handleExportRatesCsv = () => {
    exportRowsToCsvWithBom(
      'Bullion_Rate_History',
      [
        'Date',
        '22K Gold (Rs/gm)',
        '18K Gold (Rs/gm)',
        '14K Gold (Rs/gm)',
        '9K Gold (Rs/gm)',
        'Silver (Rs/gm)',
        'Sterling 925 (Rs/gm)',
        'Updated By',
      ],
      sortedRateHistoryDesc.map((r) => [
        r.date,
        r.rate22k,
        r.rate18k,
        r.rate14k,
        r.rate9k,
        r.rateSilver,
        r.rateSilver925,
        r.updatedBy || 'Admin',
      ])
    );
  };

  const handleExportRatesPdf = async () => {
    setExportingPdf(true);
    try {
      await exportSummaryReportPdf({
        filenamePrefix: 'Bullion_Rate_History',
        title: 'GOLD & SILVER HISTORICAL RATE LOG (6 PURITIES)',
        subtitle: `${sortedRateHistoryDesc.length} Recorded Market Dates`,
        settings,
        kpis: [
          { label: '22K Gold', value: `${formatRs(settings.defaultGold22kRate, false)}/gm` },
          { label: '18K Gold', value: `${formatRs(settings.defaultGold18kRate, false)}/gm` },
          { label: '14K Gold', value: `${formatRs(settings.defaultGold14kRate, false)}/gm` },
          {
            label: 'Silver / 925',
            value: `${formatRs(settings.defaultSilverRate, false)} / ${formatRs(settings.defaultSilver925Rate, false)}`,
          },
        ],
        headers: ['Date', '22K', '18K', '14K', '9K', 'Silver', '925', 'By'],
        rows: sortedRateHistoryDesc.map((r) => [
          formatDateDisplay(r.date),
          formatRs(r.rate22k, false),
          formatRs(r.rate18k, false),
          formatRs(r.rate14k, false),
          formatRs(r.rate9k, false),
          formatRs(r.rateSilver, false),
          formatRs(r.rateSilver925, false),
          r.updatedBy || 'Admin',
        ]),
        rightAlignCols: [1, 2, 3, 4, 5, 6],
        orientation: 'landscape',
      });
    } finally {
      setExportingPdf(false);
    }
  };

  const periodLabel = `${
    selectedMonth === 'ALL' ? 'All Months' : MONTH_NAMES[parseInt(selectedMonth, 10) - 1]
  } · ${selectedYear === 'ALL' ? 'All Years' : selectedYear}`;

  const handleExportCsv = () => {
    exportRowsToCsvWithBom(
      'dashboard_summary',
      ['Section', 'Metric', 'Value'],
      [
        ['Daily Galla', `Date`, gallaDate],
        ['Daily Galla', 'Opening Cash Float (Rs.)', dailyGalla.openingCash.toFixed(2)],
        ['Daily Galla', 'Total Cash Inflows (Rs.)', dailyGalla.totalCashInflow.toFixed(2)],
        ['Daily Galla', 'Total Cash Outflows (Rs.)', dailyGalla.totalCashOutflow.toFixed(2)],
        ['Daily Galla', 'Net Cash in Drawer (Rs.)', dailyGalla.netCashInDrawer.toFixed(2)],
        ['Daily Galla', 'UPI Collections (Rs.)', dailyGalla.upi.toFixed(2)],
        ['Daily Galla', 'Bank Transfer Collections (Rs.)', dailyGalla.bank.toFixed(2)],
        ['Daily Galla', 'Card Collections (Rs.)', dailyGalla.card.toFixed(2)],
        ['Daily Galla', 'Total Day Collection (Rs.)', dailyGalla.totalCollection.toFixed(2)],
        ['Period Filter', 'Active Range', periodLabel],
        ['Sales', 'Total Revenue (Rs.)', salesMetrics.totalRevenue.toFixed(2)],
        ['Sales', 'Total Invoices', salesMetrics.totalInvoices],
        ['Sales', 'Total Pending Dues (Bakir Khata Rs.)', salesMetrics.totalPendingDues.toFixed(2)],
        ['Sales', 'Gold Sold (Rs.)', salesMetrics.goldSalesRs.toFixed(2)],
        ['Sales', 'Gold Sold (gm)', salesMetrics.goldSoldGm.toFixed(3)],
        ['Sales', 'Silver Sold (Rs.)', salesMetrics.silverSalesRs.toFixed(2)],
        ['Sales', 'Silver Sold (gm)', salesMetrics.silverSoldGm.toFixed(3)],
        ['Sales', 'Diamond / Stone Sold (Rs.)', salesMetrics.diamondStoneSalesRs.toFixed(2)],
        ['Bondhoki', 'Active Principal Lent (Rs.)', bondhokiMetrics.activePrincipalLent.toFixed(2)],
        ['Bondhoki', 'Pending Accrued Interest (Rs.)', bondhokiMetrics.totalAccruedInterest.toFixed(2)],
        ['Bondhoki', 'Total Interest Collected (Rs.)', bondhokiMetrics.totalInterestCollected.toFixed(2)],
        ['Bondhoki', 'Active Pledged Gold Weight (gm)', bondhokiMetrics.activePledgedGoldGm.toFixed(3)],
        ['Swarna Sanchay', 'Active Scheme Members', schemeMetrics.activeMembers],
        ['Swarna Sanchay', 'Total Advance Collected (Rs.)', schemeMetrics.totalAdvanceCollected.toFixed(2)],
      ]
    );
  };

  const handleExportPdf = async () => {
    setExportingPdf(true);
    try {
      await exportSummaryReportPdf({
        filenamePrefix: 'dashboard_analytics_report',
        title: 'SHOWROOM ANALYTICS & DAILY GALLA REPORT',
        subtitle: `${periodLabel} | Galla Date: ${formatDateDisplay(gallaDate)}`,
        settings,
        kpis: [
          { label: 'Net Cash in Drawer', value: formatRs(dailyGalla.netCashInDrawer) },
          { label: 'Galla UPI/Bank', value: formatRs(dailyGalla.digitalTotal) },
          { label: 'Total Revenue', value: formatRs(salesMetrics.totalRevenue) },
          { label: 'Bakir Khata Dues', value: formatRs(salesMetrics.totalPendingDues) },
        ],
        headers: ['Category', 'Business Metric', 'Measured Value'],
        rows: [
          ['Daily Galla', `Opening Cash Float`, formatRs(dailyGalla.openingCash)],
          ['Daily Galla', `Cash Inflows (Sales + Dues + Schemes + Bondhoki)`, formatRs(dailyGalla.totalCashInflow)],
          ['Daily Galla', `Cash Outflows (Loans + Expenses + Drawings + Refunds)`, formatRs(dailyGalla.totalCashOutflow)],
          ['Daily Galla', `Net Cash in Drawer (${formatDateDisplay(gallaDate)})`, formatRs(dailyGalla.netCashInDrawer)],
          ['Daily Galla', 'UPI Collections', formatRs(dailyGalla.upi)],
          ['Daily Galla', 'Bank Transfer Collections', formatRs(dailyGalla.bank)],
          ['Daily Galla', 'Card Collections', formatRs(dailyGalla.card)],
          ['Daily Galla', 'Total Day Collection', formatRs(dailyGalla.totalCollection)],
          ['Sales', 'Total Revenue', formatRs(salesMetrics.totalRevenue)],
          ['Sales', 'Total Invoices', String(salesMetrics.totalInvoices)],
          ['Sales', 'Total Pending Dues (Bakir Khata)', formatRs(salesMetrics.totalPendingDues)],
          ['Sales', 'Gold Sold (22K/18K/14K/9K)', `${formatRs(salesMetrics.goldSalesRs)} (${salesMetrics.goldSoldGm.toFixed(3)} gm)`],
          ['Sales', 'Silver Sold (Fine & 925)', `${formatRs(salesMetrics.silverSalesRs)} (${salesMetrics.silverSoldGm.toFixed(3)} gm)`],
          ['Sales', 'Diamond & Stone Sold', formatRs(salesMetrics.diamondStoneSalesRs)],
          ['Bondhoki', 'Active Principal Lent', formatRs(bondhokiMetrics.activePrincipalLent)],
          ['Bondhoki', 'Pending Accrued Interest', formatRs(bondhokiMetrics.totalAccruedInterest)],
          ['Bondhoki', 'Total Interest Collected', formatRs(bondhokiMetrics.totalInterestCollected)],
          ['Bondhoki', 'Active Pledged Gold Weight', `${bondhokiMetrics.activePledgedGoldGm.toFixed(3)} gm`],
          ['Swarna Sanchay', 'Active Scheme Members', String(schemeMetrics.activeMembers)],
          ['Swarna Sanchay', 'Total Scheme Advance Collected', formatRs(schemeMetrics.totalAdvanceCollected)],
        ],
        rightAlignCols: [2],
        orientation: 'portrait',
      });
    } finally {
      setExportingPdf(false);
    }
  };

  const handleExportCaLedgerExcel = () => {
    exportCaTaxLedgerExcel({
      bills,
      bondhokiLoans,
      schemes,
      stockItems,
      cashOutflows,
      settings,
      periodLabel,
      selectedYear,
      selectedMonth,
    });
  };

  return (
    <div className="space-y-5">
      {/* Compact Period Filters & CA Tax Ledger Export Strip (Heading lives in ModulePageBanner above) */}
      <section className="luxury-card flex flex-wrap items-center justify-between gap-2.5 rounded-2xl p-3 sm:p-4">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            aria-label="Filter dashboard by month"
            className="h-9 rounded-lg border border-[#E8DFD1] bg-[#FAF7F2]/60 px-3 text-xs font-semibold text-[#0B132B] focus:border-[#D4AF37] focus:bg-white focus:outline-none sm:h-10"
          >
            <option value="ALL">All Months</option>
            {MONTH_NAMES.map((name, idx) => {
              const val = String(idx + 1).padStart(2, '0');
              return (
                <option key={val} value={val}>
                  {name}
                </option>
              );
            })}
          </select>

          <select
            value={selectedYear}
            onChange={(e) => setSelectedYear(e.target.value)}
            aria-label="Filter dashboard by year"
            className="h-9 rounded-lg border border-[#E8DFD1] bg-[#FAF7F2]/60 px-3 text-xs font-semibold text-[#0B132B] focus:border-[#D4AF37] focus:bg-white focus:outline-none sm:h-10"
          >
            <option value="ALL">All Time</option>
            {availableYears.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportCaLedgerExcel}
            className="btn-gold inline-flex h-9 items-center gap-1.5 whitespace-nowrap px-3.5 text-xs font-bold sm:h-10 sm:px-4"
          >
            <FileSpreadsheet className="h-4 w-4" />
            Export CA / Tax Ledger (Excel)
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#E8DFD1] bg-white px-3 text-xs font-bold text-[#0B132B] hover:bg-[#FAF7F2] sm:h-10 sm:px-3.5"
          >
            <Download className="h-3.5 w-3.5 text-[#B8860B]" />
            Summary CSV
          </button>

          <button
            type="button"
            onClick={handleExportPdf}
            disabled={exportingPdf}
            className="btn-navy inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-xs font-bold disabled:opacity-60 sm:h-10 sm:px-3.5"
          >
            <FileText className="h-3.5 w-3.5 text-[#D4AF37]" />
            {exportingPdf ? 'Exporting...' : 'Export PDF'}
          </button>
        </div>
      </section>

      {/* SMART GST THRESHOLD RADAR (Shown when Non-GST mode — GSTIN is empty) */}
      {isNonGstMode && (
        <section
          className={`luxury-card overflow-hidden rounded-2xl border-2 ${
            gstThresholdRadar.status === 'RED'
              ? 'border-red-400'
              : gstThresholdRadar.status === 'AMBER'
                ? 'border-amber-400'
                : 'border-[#D4AF37]/50'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E8DFD1] bg-[#FAF7F2] px-5 py-3.5">
            <div className="flex items-center gap-2.5">
              {gstThresholdRadar.status === 'RED' ? (
                <ShieldAlert className="h-5 w-5 text-red-600" />
              ) : gstThresholdRadar.status === 'AMBER' ? (
                <AlertTriangle className="h-5 w-5 text-amber-600" />
              ) : (
                <ShieldCheck className="h-5 w-5 text-[#B8860B]" />
              )}
              <div>
                <h3 className="font-display text-base font-bold text-[#0B132B] sm:text-lg">
                  Financial Year Turnover &amp; GST Threshold Tracker ({gstThresholdRadar.fy.label})
                </h3>
                <p className="text-xs text-[#6E6354]">
                  Non-GST Mode Surveillance · Current FY Sales ({formatDateDisplay(gstThresholdRadar.fy.startIso)} – {formatDateDisplay(gstThresholdRadar.fy.endIso)}) vs. ₹40,00,000 Goods Limit (excludes Purono Khata opening dues)
                </p>
              </div>
            </div>

            <div className="text-right">
              <div className="font-mono text-lg font-extrabold text-[#0B132B] tabular-nums">
                {formatINR(gstThresholdRadar.fySalesTurnover, false)}{' '}
                <span className="text-xs font-semibold text-[#6E6354]">/ ₹40,00,000</span>
              </div>
              <div className="text-[11px] font-bold text-[#785106]">
                {gstThresholdRadar.pctRaw.toFixed(1)}% utilized · {formatINR(gstThresholdRadar.remaining, false)} remaining
              </div>
            </div>
          </div>

          <div className="space-y-3 p-5">
            <div className="h-3.5 w-full overflow-hidden rounded-full bg-[#EFE7DA]">
              <div
                style={{ width: `${Math.max(gstThresholdRadar.fySalesTurnover > 0 ? 2 : 0, gstThresholdRadar.pctCapped)}%` }}
                className={`h-full rounded-full transition-all duration-500 ${
                  gstThresholdRadar.status === 'RED'
                    ? 'bg-red-600'
                    : gstThresholdRadar.status === 'AMBER'
                      ? 'bg-amber-500'
                      : 'bg-gradient-to-r from-[#B8860B] to-[#D4AF37]'
                }`}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between text-[11px] font-semibold text-[#6E6354]">
              <span>₹0 (Start of {gstThresholdRadar.fy.label})</span>
              <span>80% Advisory: ₹32,00,000</span>
              <span>95% Action Alert: ₹38,00,000</span>
              <span className="font-bold text-[#0B132B]">GST Limit: ₹40,00,000</span>
            </div>

            {gstThresholdRadar.status === 'AMBER' && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-950">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
                  <span>
                    <strong>GST Threshold Advisory (≥80%):</strong> Current FY sales have crossed ₹32 Lakh. Please consult your CA to prepare GST registration documents before touching ₹40 Lakh.
                  </span>
                </div>
                {onOpenSettings && (
                  <button
                    type="button"
                    onClick={onOpenSettings}
                    className="btn-secondary inline-flex h-9 items-center gap-1.5 whitespace-nowrap px-3 text-xs font-bold"
                  >
                    <Settings className="h-3.5 w-3.5 text-[#B8860B]" />
                    Configure GSTIN
                  </button>
                )}
              </div>
            )}

            {gstThresholdRadar.status === 'RED' && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border-2 border-red-400 bg-red-50 px-4 py-3 text-xs font-semibold text-red-950">
                <div className="flex items-center gap-2">
                  <ShieldAlert className="h-5 w-5 shrink-0 text-red-600" />
                  <span>
                    <strong>Action Alert (≥95% of ₹40 Lakh Limit):</strong> Apply for GST Registration immediately and switch Showroom Settings to <strong>3% Tax Invoice Mode</strong> once GSTIN is allotted.
                  </span>
                </div>
                {onOpenSettings && (
                  <button
                    type="button"
                    onClick={onOpenSettings}
                    className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg bg-red-700 px-3.5 text-xs font-bold text-white hover:bg-red-800"
                  >
                    <Settings className="h-3.5 w-3.5" />
                    Switch to 3% GST Mode
                  </button>
                )}
              </div>
            )}
          </div>
        </section>
      )}

      {/* TODAY'S CASHBOX (GALLA) RECONCILIATION — EXACT DRAWER MATH + OUTFLOWS + DIGITAL SPLIT */}
      <section className="luxury-card overflow-hidden rounded-2xl border border-[#D4AF37]/70">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#D4AF37]/30 bg-[#0B132B] px-5 py-3.5 text-white">
          <div className="flex items-center gap-2.5">
            <Wallet className="h-5 w-5 text-[#D4AF37]" />
            <div>
              <h3 className="font-display text-lg font-bold text-[#F5E6C4]">
                Today&apos;s Cashbox (Galla) Reconciliation
              </h3>
              <p className="text-[11px] text-[#C7CDD8]">
                Exact physical Cash in Drawer after Bondhoki Lent, Shop Expenses, Owner Drawings &amp; Order Refunds
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setClosingSlipOpen(true)}
              className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#F59E0B]/60 bg-[#B45309] px-3.5 text-xs font-bold text-white transition-colors hover:bg-[#92400E]"
            >
              <Printer className="h-3.5 w-3.5" />
              Close Today&apos;s Galla
            </button>
            {canLogCashOutflow && onOpenCashOutflow && (
              <button
                type="button"
                onClick={onOpenCashOutflow}
                className="btn-gold inline-flex h-9 items-center gap-1.5 whitespace-nowrap px-3.5 text-xs font-bold"
              >
                <Plus className="h-3.5 w-3.5" />
                Cash Outflow / Khoroch / Refund
              </button>
            )}
            <input
              type="date"
              value={gallaDate}
              onChange={(e) => setGallaDate(e.target.value)}
              className="h-9 rounded-lg border border-[#D4AF37]/50 bg-[#121D3D] px-2.5 font-mono text-xs font-semibold text-[#F5E6C4] focus:border-[#D4AF37] focus:outline-none"
            />
            {gallaDate !== todayIso && (
              <button
                type="button"
                onClick={() => setGallaDate(todayIso)}
                className="h-9 rounded-lg border border-[#D4AF37]/50 bg-[#D4AF37]/15 px-3 text-xs font-bold text-[#F5E6C4] hover:bg-[#D4AF37] hover:text-[#0B132B]"
              >
                Today
              </button>
            )}
          </div>
        </div>

        <div className="space-y-4 p-4 sm:p-5">
          {/* Highlighted Exact Cash-in-Drawer Equation Bar */}
          <div className="rounded-xl border-2 border-[#D4AF37]/70 bg-[#FEF9EC] p-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5D3B3] pb-3">
              <div>
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#785106]">
                  <Banknote className="h-4 w-4 text-[#B8860B]" />
                  Net Cash in Drawer ({formatDateDisplay(gallaDate)})
                </div>
                <p className="mt-0.5 text-[11px] text-[#5C5346]">
                  (Opening Cash + Cash Sales + Order Advances + Cash Due Recovered + Cash Scheme + Cash Bondhoki Repaid) − (Bondhoki Lent + Shop Expenses + Owner Drawings + Order Refunds)
                </p>
              </div>
              <div
                className={`font-mono text-2xl sm:text-3xl font-extrabold tabular-nums ${
                  dailyGalla.netCashInDrawer < 0 ? 'text-red-700' : 'text-emerald-800'
                }`}
              >
                {dailyGalla.netCashInDrawer < 0 ? '-' : ''}
                {formatINR(Math.abs(dailyGalla.netCashInDrawer))}
              </div>
            </div>

            {/* Inflows Row */}
            <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              <div>
                <div className="text-[11px] font-semibold text-[#6E6354]">Opening Cash Float</div>
                <div className="mt-0.5 font-mono text-sm font-bold text-[#0B132B] tabular-nums">
                  {formatINR(dailyGalla.openingCash)}
                </div>
              </div>
              <div>
                <div className="text-[11px] font-semibold text-emerald-800">+ Cash Sales</div>
                <div className="mt-0.5 font-mono text-sm font-bold text-emerald-800 tabular-nums">
                  {formatINR(dailyGalla.cashSales)}
                </div>
              </div>
              <div>
                <div className="text-[11px] font-semibold text-emerald-800">+ Order Advances (Cash)</div>
                <div className="mt-0.5 font-mono text-sm font-bold text-emerald-800 tabular-nums">
                  {formatINR(dailyGalla.cashOrderAdvances)}
                </div>
              </div>
              <div>
                <div className="text-[11px] font-semibold text-emerald-800">+ Cash Due Recovered</div>
                <div className="mt-0.5 font-mono text-sm font-bold text-emerald-800 tabular-nums">
                  {formatINR(dailyGalla.cashDueRecovered)}
                </div>
              </div>
              <div>
                <div className="text-[11px] font-semibold text-emerald-800">+ Cash Scheme Inst.</div>
                <div className="mt-0.5 font-mono text-sm font-bold text-emerald-800 tabular-nums">
                  {formatINR(dailyGalla.cashSchemeInstallments)}
                </div>
              </div>
              <div>
                <div className="text-[11px] font-semibold text-emerald-800">+ Cash Bondhoki Repaid</div>
                <div className="mt-0.5 font-mono text-sm font-bold text-emerald-800 tabular-nums">
                  {formatINR(dailyGalla.cashBondhokiCollected)}
                </div>
              </div>
            </div>

            {/* Outflows Row */}
            <div className="mt-3 grid grid-cols-2 gap-3 border-t border-[#E5D3B3] pt-3 sm:grid-cols-4">
              <div>
                <div className="text-[11px] font-semibold text-red-700">− Bondhoki Cash Lent</div>
                <div className="mt-0.5 font-mono text-sm font-bold text-red-700 tabular-nums">
                  -{formatINR(dailyGalla.cashBondhokiDisbursed)}
                </div>
              </div>
              <div>
                <div className="text-[11px] font-semibold text-red-700">− Shop Expenses (Khoroch)</div>
                <div className="mt-0.5 font-mono text-sm font-bold text-red-700 tabular-nums">
                  -{formatINR(dailyGalla.cashShopExpenses)}
                </div>
              </div>
              <div>
                <div className="text-[11px] font-semibold text-red-700">− Owner Withdrawals</div>
                <div className="mt-0.5 font-mono text-sm font-bold text-red-700 tabular-nums">
                  -{formatINR(dailyGalla.cashOwnerDrawings)}
                </div>
              </div>
              <div>
                <div className="text-[11px] font-semibold text-red-700">− Order Cash Refunds</div>
                <div className="mt-0.5 font-mono text-sm font-bold text-red-700 tabular-nums">
                  -{formatINR(dailyGalla.cashOrderRefunds)}
                </div>
              </div>
            </div>
          </div>

          {/* Day's Logged Cash Outflows List (if any) */}
          {dailyGalla.dayOutflows.length > 0 && (
            <div className="rounded-xl border border-[#E8DFD1] bg-[#FAF7F2] p-3.5">
              <div className="mb-2 flex items-center justify-between text-xs font-bold text-[#0B132B]">
                <span>
                  Logged Outflows on {formatDateDisplay(gallaDate)} ({dailyGalla.dayOutflows.length})
                </span>
                <span className="font-mono text-red-700 tabular-nums">
                  Total Cash Outflow (Excl. Bondhoki): -
                  {formatINR(
                    dailyGalla.cashShopExpenses +
                      dailyGalla.cashOwnerDrawings +
                      dailyGalla.cashOrderRefunds
                  )}
                </span>
              </div>
              <div className="divide-y divide-[#E8DFD1]">
                {dailyGalla.dayOutflows.map((exp) => (
                  <div
                    key={exp.id}
                    className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs"
                  >
                    <div>
                      <span className="font-semibold text-[#0B132B]">{exp.description}</span>
                      <span className="ml-2 text-[11px] text-[#6E6354]">
                        {getOutflowCategoryLabel(exp.category)} · {exp.paymentMode}
                        {exp.referenceNo ? ` · Ref: ${exp.referenceNo}` : ''}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-red-700 tabular-nums">
                        -{formatINR(exp.amount, false)}
                      </span>
                      {isAdmin && onDeleteCashOutflow && (
                        <button
                          type="button"
                          onClick={() => onDeleteCashOutflow(exp.id)}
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
            </div>
          )}

          {/* Separate Digital / Bank Collections & Total Day Inflow */}
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-[#E8DFD1] bg-[#FAF7F2] p-4">
              <div className="flex items-center justify-between text-xs font-bold text-[#4A433B]">
                <span>UPI Collections</span>
                <Smartphone className="h-4 w-4 text-[#B8860B]" />
              </div>
              <div className="mt-1.5 font-mono text-xl font-extrabold text-[#0B132B] tabular-nums">
                {formatINR(dailyGalla.upi)}
              </div>
              <div className="mt-1 text-[11px] text-[#6E6354]">GPay / PhonePe / Paytm</div>
            </div>

            <div className="rounded-xl border border-[#E8DFD1] bg-[#FAF7F2] p-4">
              <div className="flex items-center justify-between text-xs font-bold text-[#4A433B]">
                <span>Bank Transfer</span>
                <Landmark className="h-4 w-4 text-[#B8860B]" />
              </div>
              <div className="mt-1.5 font-mono text-xl font-extrabold text-[#0B132B] tabular-nums">
                {formatINR(dailyGalla.bank)}
              </div>
              <div className="mt-1 text-[11px] text-[#6E6354]">NEFT / IMPS / RTGS</div>
            </div>

            <div className="rounded-xl border border-[#E8DFD1] bg-[#FAF7F2] p-4">
              <div className="flex items-center justify-between text-xs font-bold text-[#4A433B]">
                <span>Card Payments</span>
                <CreditCard className="h-4 w-4 text-[#B8860B]" />
              </div>
              <div className="mt-1.5 font-mono text-xl font-extrabold text-[#0B132B] tabular-nums">
                {formatINR(dailyGalla.card)}
              </div>
              <div className="mt-1 text-[11px] text-[#6E6354]">POS Debit / Credit</div>
            </div>

            <div className="rounded-xl border border-[#E8DFD1] bg-white p-4">
              <div className="text-xs font-bold text-[#785106]">Total Day Gross Inflow</div>
              <div className="mt-1.5 font-mono text-xl font-extrabold text-[#0B132B] tabular-nums">
                {formatINR(dailyGalla.totalCollection)}
              </div>
              <div className="mt-1 text-[11px] font-semibold text-[#5C5346]">
                Cash + UPI + Bank + Card
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E8DFD1] pt-3 text-xs text-[#5C5346]">
            <span>
              Retail Bills &amp; Khata:{' '}
              <strong className="font-mono text-[#0B132B] tabular-nums">
                {formatINR(dailyGalla.retailBillsTotal)}
              </strong>{' '}
              ({dailyGalla.retailTxnCount} entries)
            </span>
            <span>
              Bondhoki Repaid / Lent:{' '}
              <strong className="font-mono text-[#0B132B] tabular-nums">
                {formatINR(dailyGalla.bondhokiTotal)}
              </strong>{' '}
              / <strong className="font-mono text-red-700">-{formatINR(dailyGalla.cashBondhokiDisbursed)}</strong>{' '}
              ({dailyGalla.bondhokiDisbursedCount} new)
            </span>
            <span>
              Swarna Sanchay Installments:{' '}
              <strong className="font-mono text-[#0B132B] tabular-nums">
                {formatINR(dailyGalla.schemeTotal)}
              </strong>{' '}
              ({dailyGalla.schemeTxnCount} entries)
            </span>
          </div>
        </div>
      </section>

      {/* LEGAL AS-2 CLOSING STOCK VALUATION (PURCHASE COST vs CURRENT MARKET VALUE) */}
      <section className="luxury-card overflow-hidden rounded-2xl">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E8DFD1] bg-[#FAF7F2] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <Scale className="h-5 w-5 text-[#B8860B]" />
            <div>
              <h3 className="font-display text-base font-bold text-[#0B132B] sm:text-lg">
                Legal AS-2 Closing Stock Valuation (CA / Tax Filing)
              </h3>
              <p className="text-xs text-[#6E6354]">
                Indian Accounting Standard (AS-2) separates Legal Book Value (Purchase Cost) from Current Market Value (Reference Only)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleExportCaLedgerExcel}
            className="btn-secondary inline-flex h-9 items-center gap-1.5 px-3.5 text-xs font-bold"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-[#B8860B]" />
            Download AS-2 CA Excel
          </button>
        </div>

        <div className="space-y-4 p-5">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div className="rounded-xl border-2 border-[#D4AF37]/70 bg-[#FEF9EC] p-4">
              <div className="text-xs font-bold uppercase tracking-wider text-[#785106]">
                Legal Book Value (Purchase Cost)
              </div>
              <div className="mt-1.5 font-mono text-2xl font-extrabold text-[#0B132B] tabular-nums">
                {formatINR(as2StockValuation.totalBookValue)}
              </div>
              <div className="mt-1 text-[11px] font-semibold text-[#5C5346]">
                For Income Tax &amp; CA Balance Sheet Filing (AS-2)
              </div>
            </div>

            <div className="rounded-xl border border-[#E8DFD1] bg-[#FAF7F2] p-4">
              <div className="text-xs font-bold uppercase tracking-wider text-[#4A433B]">
                Current Market Value (Ref Only)
              </div>
              <div className="mt-1.5 font-mono text-2xl font-extrabold text-[#B8860B] tabular-nums">
                {formatINR(as2StockValuation.totalMarketValue)}
              </div>
              <div className="mt-1 text-[11px] text-[#6E6354]">
                Computed at today&apos;s bullion rates · Not for tax profit inflation
              </div>
            </div>

            <div className="rounded-xl border border-[#E8DFD1] bg-white p-4">
              <div className="text-xs font-bold uppercase tracking-wider text-[#4A433B]">
                Available Closing Inventory
              </div>
              <div className="mt-1.5 font-mono text-2xl font-extrabold text-[#0B132B] tabular-nums">
                {as2StockValuation.totalNetGm.toFixed(3)} g
              </div>
              <div className="mt-1 text-[11px] text-[#6E6354]">
                {as2StockValuation.totalPieces} available piece(s)
                {as2StockValuation.totalUncosted > 0
                  ? ` · ${as2StockValuation.totalUncosted} item(s) without Purchase Cost`
                  : ' · All items costed'}
              </div>
            </div>
          </div>

          {as2StockValuation.rows.length > 0 && (
            <div className="overflow-x-auto rounded-xl border border-[#E8DFD1]">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[#D4AF37]/40 bg-[#0B132B] text-[#F5E6C4]">
                    <th className="py-2.5 pl-4 pr-2 font-bold">Metal Purity</th>
                    <th className="px-2 py-2.5 text-right font-bold">Pieces</th>
                    <th className="px-2 py-2.5 text-right font-bold">Net Wt (gm)</th>
                    <th className="px-2 py-2.5 text-right font-bold">
                      Legal Book Value (Purchase Cost)
                    </th>
                    <th className="py-2.5 pl-2 pr-4 text-right font-bold">
                      Current Market Value (Ref Only)
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E8DFD1]">
                  {as2StockValuation.rows.map((r) => (
                    <tr key={r.label} className="hover:bg-[#FEF9EC]/50">
                      <td className="py-2.5 pl-4 pr-2 font-bold text-[#0B132B]">{r.label}</td>
                      <td className="px-2 py-2.5 text-right font-mono tabular-nums">{r.pieces}</td>
                      <td className="px-2 py-2.5 text-right font-mono font-semibold tabular-nums">
                        {r.netGm.toFixed(3)}g
                      </td>
                      <td className="px-2 py-2.5 text-right font-mono font-bold text-emerald-800 tabular-nums">
                        {formatINR(r.purchaseCostTotal)}
                      </td>
                      <td className="py-2.5 pl-2 pr-4 text-right font-mono font-semibold text-[#785106] tabular-nums">
                        {formatINR(r.marketValue)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      {/* Sales Cards */}
      <section className="space-y-2.5">
        <h3 className="font-display text-xs font-bold uppercase tracking-[0.14em] text-[#785106]">
          Retail Sales &amp; Dues
        </h3>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
          <div className="luxury-card rounded-2xl p-4">
            <div className="text-xs font-semibold text-[#6E6354]">Total Revenue</div>
            <div className="mt-1.5 font-mono text-xl font-extrabold text-[#0B132B] tabular-nums">
              {formatINR(salesMetrics.totalRevenue)}
            </div>
            <div className="mt-1 text-xs text-[#8A7E6E]">
              {salesMetrics.totalInvoices} invoice{salesMetrics.totalInvoices === 1 ? '' : 's'}
            </div>
          </div>

          <div className="luxury-card rounded-2xl p-4">
            <div className="text-xs font-semibold text-[#6E6354]">Total Invoices</div>
            <div className="mt-1.5 font-mono text-xl font-extrabold text-[#0B132B] tabular-nums">
              {salesMetrics.totalInvoices}
            </div>
            <div className="mt-1 text-xs text-[#8A7E6E]">
              {cancelledBillsCount > 0
                ? `Active · Excludes ${cancelledBillsCount} cancelled`
                : 'Filtered period count'}
            </div>
          </div>

          <div className="luxury-card rounded-2xl p-4">
            <div className="text-xs font-semibold text-[#6E6354]">Pending Dues (Khata)</div>
            <div
              className={`mt-1.5 font-mono text-xl font-extrabold tabular-nums ${
                salesMetrics.totalPendingDues > 0 ? 'text-red-700' : 'text-emerald-700'
              }`}
            >
              {formatINR(salesMetrics.totalPendingDues)}
            </div>
            <div className="mt-1 text-xs text-[#8A7E6E]">
              {openingDueCount > 0
                ? `Includes ${openingDueCount} Purono Khata due${openingDueCount === 1 ? '' : 's'}`
                : 'Market receivable'}
            </div>
          </div>

          <div className="luxury-card rounded-2xl p-4">
            <div className="text-xs font-semibold text-[#6E6354]">Gold Sold (22K–9K)</div>
            <div className="mt-1.5 font-mono text-xl font-extrabold text-[#B8860B] tabular-nums">
              {formatINR(salesMetrics.goldSalesRs, false)}
            </div>
            <div className="mt-1 font-mono text-xs font-semibold text-[#5C5346] tabular-nums">
              {salesMetrics.goldSoldGm.toFixed(3)} gm net
            </div>
          </div>

          <div className="luxury-card rounded-2xl p-4">
            <div className="text-xs font-semibold text-[#6E6354]">Silver &amp; 925 Sold</div>
            <div className="mt-1.5 font-mono text-xl font-extrabold text-[#0B132B] tabular-nums">
              {formatINR(salesMetrics.silverSalesRs, false)}
            </div>
            <div className="mt-1 font-mono text-xs font-semibold text-[#5C5346] tabular-nums">
              {salesMetrics.silverSoldGm.toFixed(3)} gm net
            </div>
          </div>

          <div className="luxury-card rounded-2xl p-4">
            <div className="text-xs font-semibold text-[#6E6354]">Diamond &amp; Stone Sold</div>
            <div className="mt-1.5 font-mono text-xl font-extrabold text-[#0B132B] tabular-nums">
              {formatINR(salesMetrics.diamondStoneSalesRs, false)}
            </div>
            <div className="mt-1 text-xs text-[#8A7E6E]">Studded &amp; stone value</div>
          </div>
        </div>
      </section>

      {/* Bondhoki + Swarna Sanchay Cards */}
      <section className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="space-y-2.5 lg:col-span-8">
          <h3 className="font-display text-xs font-bold uppercase tracking-[0.14em] text-[#785106]">
            Bondhoki (Gold Loan) Portfolio
          </h3>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="luxury-card rounded-2xl p-4">
              <div className="text-xs font-semibold text-[#6E6354]">Active Principal Lent</div>
              <div className="mt-1.5 font-mono text-xl font-extrabold text-[#0B132B] tabular-nums">
                {formatINR(bondhokiMetrics.activePrincipalLent, false)}
              </div>
              <div className="mt-1 text-xs text-[#8A7E6E]">Outstanding loan capital</div>
            </div>

            <div className="luxury-card rounded-2xl p-4">
              <div className="text-xs font-semibold text-[#6E6354]">Accrued Interest Due</div>
              <div className="mt-1.5 font-mono text-xl font-extrabold text-[#B8860B] tabular-nums">
                {formatINR(bondhokiMetrics.totalAccruedInterest, false)}
              </div>
              <div className="mt-1 text-xs text-[#8A7E6E]">Unrealized interest to date</div>
            </div>

            <div className="luxury-card rounded-2xl p-4">
              <div className="text-xs font-semibold text-[#6E6354]">Interest Collected</div>
              <div className="mt-1.5 font-mono text-xl font-extrabold text-emerald-700 tabular-nums">
                {formatINR(bondhokiMetrics.totalInterestCollected, false)}
              </div>
              <div className="mt-1 text-xs text-[#8A7E6E]">Realized loan earnings</div>
            </div>

            <div className="luxury-card rounded-2xl p-4">
              <div className="text-xs font-semibold text-[#6E6354]">Active Pledged Gold</div>
              <div className="mt-1.5 font-mono text-xl font-extrabold text-[#0B132B] tabular-nums">
                {bondhokiMetrics.activePledgedGoldGm.toFixed(3)} gm
              </div>
              <div className="mt-1 text-xs text-[#8A7E6E]">Vault gold weight held</div>
            </div>
          </div>
        </div>

        <div className="space-y-2.5 lg:col-span-4">
          <h3 className="font-display text-xs font-bold uppercase tracking-[0.14em] text-[#785106]">
            Swarna Sanchay Schemes
          </h3>
          <div className="rounded-2xl border border-[#D4AF37]/60 bg-[#FEF9EC] p-4 shadow-xs">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xs font-semibold text-[#5C5346]">
                  Total Advance Collected
                </div>
                <div className="mt-1.5 font-mono text-2xl font-extrabold text-[#785106] tabular-nums">
                  {formatINR(schemeMetrics.totalAdvanceCollected)}
                </div>
              </div>
              <div className="text-right">
                <div className="text-xs font-semibold text-[#5C5346]">Active Members</div>
                <div className="mt-1 font-mono text-2xl font-extrabold text-[#0B132B] tabular-nums">
                  {schemeMetrics.activeMembers}
                </div>
              </div>
            </div>
            <div className="mt-2.5 border-t border-[#E5D3B3] pt-2 text-xs text-[#5C5346]">
              Projected Maturity Pool:{' '}
              <strong className="font-mono text-[#0B132B] tabular-nums">
                {formatINR(schemeMetrics.totalMaturityCommitted)}
              </strong>
            </div>
          </div>
        </div>
      </section>

      {/* Visual Recharts Charts */}
      <section className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="luxury-card rounded-2xl p-4 sm:p-5 lg:col-span-8">
          <h3 className="font-display mb-4 text-base font-bold text-[#0B132B]">
            {selectedMonth === 'ALL'
              ? 'Monthly Sales vs. Bondhoki Lending (₹)'
              : 'Daily Sales vs. Bondhoki Lending (₹)'}
          </h3>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={barChartData} margin={{ top: 8, right: 12, left: 4, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E8DFD1" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 12, fill: '#5C5346' }}
                  axisLine={{ stroke: '#E8DFD1' }}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: '#5C5346' }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v) =>
                    v >= 100000
                      ? `₹${(v / 100000).toFixed(1)}L`
                      : v >= 1000
                        ? `₹${(v / 1000).toFixed(0)}k`
                        : `₹${v}`
                  }
                />
                <Tooltip
                  formatter={(val, name) => [
                    formatINR(Number(val) || 0),
                    name === 'sales' ? 'Jewellery Sales' : 'Bondhoki Lent',
                  ]}
                  contentStyle={{
                    borderRadius: '10px',
                    border: '1px solid #E8DFD1',
                    fontSize: '12px',
                  }}
                />
                <Legend
                  formatter={(value) =>
                    value === 'sales' ? 'Jewellery Sales' : 'Bondhoki Lending'
                  }
                  wrapperStyle={{ fontSize: '12px' }}
                />
                <Bar dataKey="sales" fill="#B8860B" radius={[4, 4, 0, 0]} maxBarSize={36} />
                <Bar dataKey="lending" fill="#0B132B" radius={[4, 4, 0, 0]} maxBarSize={36} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="luxury-card rounded-2xl p-4 sm:p-5 lg:col-span-4">
          <h3 className="font-display mb-4 text-base font-bold text-[#0B132B]">
            Sales &amp; Portfolio Share (₹)
          </h3>
          {pieChartData.length === 0 ? (
            <div className="flex h-72 items-center justify-center text-sm text-[#8A7E6E]">
              No sales or portfolio data for selected period
            </div>
          ) : (
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={pieChartData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="44%"
                    innerRadius={50}
                    outerRadius={80}
                    paddingAngle={3}
                  >
                    {pieChartData.map((_, idx) => (
                      <Cell key={idx} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(val) => formatINR(Number(val) || 0)} />
                  <Legend verticalAlign="bottom" height={42} wrapperStyle={{ fontSize: '11px' }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </section>

      {/* Gold & Silver Historical Rate Trend + 6-Metal Rate Log Table */}
      <section className="space-y-4">
        <div className="luxury-card flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4 sm:p-5">
          <div>
            <h3 className="font-display text-lg font-bold text-[#0B132B]">
              6-Purity Bullion Historical Rate Trend
            </h3>
            <p className="text-xs text-[#6E6354]">
              Daily bullion rate log (22K, 18K, 14K, 9K, Silver &amp; 925) synced with Google Sheet RateHistory
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportRatesCsv}
              disabled={sortedRateHistoryDesc.length === 0}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#E8DFD1] bg-white px-3 text-xs font-bold text-[#0B132B] hover:bg-[#FAF7F2] disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5 text-[#B8860B]" />
              Export Rate CSV
            </button>
            <button
              type="button"
              onClick={handleExportRatesPdf}
              disabled={sortedRateHistoryDesc.length === 0 || exportingPdf}
              className="btn-navy inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-bold disabled:opacity-50"
            >
              <FileText className="h-3.5 w-3.5 text-[#D4AF37]" />
              Export Rate PDF
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="luxury-card rounded-2xl p-4 sm:p-5 lg:col-span-6">
            <h4 className="mb-3 text-sm font-bold text-[#0B132B]">
              22K, 18K, 14K, 9K Gold &amp; Silver Rate Movement (₹/gm)
            </h4>
            {sortedRateHistoryAsc.length === 0 ? (
              <div className="flex h-64 items-center justify-center text-sm text-[#8A7E6E]">
                Update today&apos;s rate in the top header bar to start tracking rate trends.
              </div>
            ) : (
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart
                    data={sortedRateHistoryAsc}
                    margin={{ top: 8, right: 16, left: 4, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#E8DFD1" vertical={false} />
                    <XAxis
                      dataKey="dateLabel"
                      tick={{ fontSize: 11, fill: '#5C5346' }}
                      axisLine={{ stroke: '#E8DFD1' }}
                      tickLine={false}
                    />
                    <YAxis
                      yAxisId="gold"
                      tick={{ fontSize: 11, fill: '#785106' }}
                      axisLine={false}
                      tickLine={false}
                      domain={['auto', 'auto']}
                      tickFormatter={(v) => `₹${Number(v).toLocaleString('en-IN')}`}
                    />
                    <YAxis
                      yAxisId="silver"
                      orientation="right"
                      tick={{ fontSize: 11, fill: '#475569' }}
                      axisLine={false}
                      tickLine={false}
                      domain={['auto', 'auto']}
                      tickFormatter={(v) => `₹${v}`}
                    />
                    <Tooltip
                      formatter={(val, name) => [
                        `₹${Number(val).toLocaleString('en-IN')}/gm`,
                        String(name),
                      ]}
                      contentStyle={{
                        borderRadius: '10px',
                        border: '1px solid #E8DFD1',
                        fontSize: '12px',
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: '11px' }} />
                    <Line yAxisId="gold" type="monotone" dataKey="rate22k" name="22K Gold" stroke="#B8860B" strokeWidth={2.5} dot={{ r: 3 }} />
                    <Line yAxisId="gold" type="monotone" dataKey="rate18k" name="18K Gold" stroke="#0B132B" strokeWidth={2} dot={{ r: 2.5 }} />
                    <Line yAxisId="gold" type="monotone" dataKey="rate14k" name="14K Gold" stroke="#D97706" strokeWidth={1.6} dot={{ r: 2 }} />
                    <Line yAxisId="gold" type="monotone" dataKey="rate9k" name="9K Gold" stroke="#64748b" strokeWidth={1.5} dot={{ r: 2 }} />
                    <Line yAxisId="silver" type="monotone" dataKey="rateSilver" name="Silver" stroke="#0f766e" strokeWidth={2} strokeDasharray="4 3" dot={{ r: 2.5 }} />
                    <Line yAxisId="silver" type="monotone" dataKey="rateSilver925" name="925" stroke="#0369a1" strokeWidth={1.6} strokeDasharray="2 2" dot={{ r: 2 }} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          <div className="luxury-card overflow-hidden rounded-2xl lg:col-span-6">
            <div className="border-b border-[#E8DFD1] px-4 py-3">
              <h4 className="text-sm font-bold text-[#0B132B]">Date-Wise 6-Purity Rate Log</h4>
            </div>
            <div className="max-h-72 overflow-auto">
              <table className="w-full min-w-[520px] border-collapse text-left text-xs">
                <thead className="sticky top-0 bg-[#0B132B] text-[#F5E6C4]">
                  <tr>
                    <th className="py-2.5 pl-4 pr-2">Date</th>
                    <th className="px-2 py-2.5 text-right">22K</th>
                    <th className="px-2 py-2.5 text-right">18K</th>
                    <th className="px-2 py-2.5 text-right">14K</th>
                    <th className="px-2 py-2.5 text-right">9K</th>
                    <th className="px-2 py-2.5 text-right">Silver</th>
                    <th className="py-2.5 pl-2 pr-4 text-right">925</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E8DFD1]">
                  {sortedRateHistoryDesc.map((entry) => (
                    <tr key={entry.id || entry.date} className="hover:bg-[#FEF9EC]/60">
                      <td className="py-2 pl-4 pr-2 font-mono font-semibold text-[#0B132B] whitespace-nowrap">
                        {formatDateDisplay(entry.date)}
                      </td>
                      <td className="px-2 py-2 text-right font-mono font-bold text-[#B8860B] tabular-nums">
                        ₹{Number(entry.rate22k).toLocaleString('en-IN')}
                      </td>
                      <td className="px-2 py-2 text-right font-mono font-semibold text-[#0B132B] tabular-nums">
                        ₹{Number(entry.rate18k).toLocaleString('en-IN')}
                      </td>
                      <td className="px-2 py-2 text-right font-mono text-[#4A433B] tabular-nums">
                        ₹{Number(entry.rate14k).toLocaleString('en-IN')}
                      </td>
                      <td className="px-2 py-2 text-right font-mono text-[#6E6354] tabular-nums">
                        ₹{Number(entry.rate9k).toLocaleString('en-IN')}
                      </td>
                      <td className="px-2 py-2 text-right font-mono font-semibold text-teal-800 tabular-nums">
                        ₹{Number(entry.rateSilver).toLocaleString('en-IN')}
                      </td>
                      <td className="py-2 pl-2 pr-4 text-right font-mono font-semibold text-slate-700 tabular-nums">
                        ₹{Number(entry.rateSilver925).toLocaleString('en-IN')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>

      {/* 1-Click Close Today's Galla Closing Slip Modal */}
      {closingSlipOpen && (
        <GallaClosingSlipModal
          open={closingSlipOpen}
          gallaDate={gallaDate}
          settings={settings}
          dailyGalla={dailyGalla}
          onClose={() => setClosingSlipOpen(false)}
        />
      )}
    </div>
  );
};
