import html2canvas from 'html2canvas';
import { jsPDF } from 'jspdf';
import {
  BondhokiLoan,
  CashOutflowEntry,
  Invoice,
  MetalCategory,
  ShopSettings,
  StockItem,
  SwarnaSanchayScheme,
} from '../types';
import {
  getBillModeLabel,
  getDefaultRateForCategory,
  getMetalDisplayLabel,
  getTodayIST,
  isAdvanceOrderInvoice,
  isConvertedOrderInvoice,
  isOpeningDueInvoice,
  isRevenueCountingBill,
  normalizePaymentHistory,
  round2,
  round3,
  sanitizeSpreadsheetCell,
} from './calculations';

function escapeCsvCell(val: string | number | undefined | null): string {
  const str = sanitizeSpreadsheetCell(val);
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Exports rows to a UTF-8 BOM CSV file so Bengali/Hindi/English text and ₹ symbols
 * open cleanly in Microsoft Excel without garbled characters.
 */
export function exportRowsToCsvWithBom(
  filenamePrefix: string,
  headers: string[],
  rows: (string | number)[][]
): void {
  const csvLines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((r) => r.map(escapeCsvCell).join(',')),
  ];
  const csvContent = '\uFEFF' + csvLines.join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${filenamePrefix}_${getTodayIST()}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function escapeHtml(text: string | number | undefined | null): string {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const REPORT_PURE_HEX_CSS = `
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

export async function exportSummaryReportPdf(params: {
  filenamePrefix: string;
  title: string;
  subtitle?: string;
  settings: ShopSettings;
  kpis?: { label: string; value: string }[];
  headers: string[];
  rows: (string | number)[][];
  rightAlignCols?: number[];
  orientation?: 'portrait' | 'landscape';
}): Promise<void> {
  const {
    filenamePrefix,
    title,
    subtitle,
    settings,
    kpis = [],
    headers,
    rows,
    rightAlignCols = [],
    orientation = 'landscape',
  } = params;

  const containerWidthPx = orientation === 'landscape' ? 1060 : 750;
  const host = document.createElement('div');
  host.style.position = 'fixed';
  host.style.left = '-99999px';
  host.style.top = '0';
  host.style.width = `${containerWidthPx}px`;
  host.style.backgroundColor = '#ffffff';
  host.style.color = '#111827';
  host.style.fontFamily = 'Arial, Helvetica, sans-serif';
  host.style.padding = '28px';

  const kpiHtml =
    kpis.length > 0
      ? `<div style="display:flex;gap:12px;flex-wrap:wrap;margin-bottom:16px;">
          ${kpis
            .map(
              (k) => `
            <div style="flex:1;min-width:150px;background-color:#f9fafb;border:1px solid #d1d5db;border-radius:6px;padding:10px 12px;">
              <div style="font-size:10px;color:#4b5563;font-weight:700;">${escapeHtml(k.label)}</div>
              <div style="font-size:15px;color:#0f172a;font-weight:800;margin-top:4px;">${escapeHtml(k.value)}</div>
            </div>`
            )
            .join('')}
        </div>`
      : '';

  const thHtml = headers
    .map((h, idx) => {
      const align = rightAlignCols.includes(idx) ? 'right' : 'left';
      return `<th style="padding:8px 8px;text-align:${align};font-size:10.5px;font-weight:700;color:#ffffff;border-bottom:1px solid #0f172a;">${escapeHtml(h)}</th>`;
    })
    .join('');

  const rowsHtml =
    rows.length === 0
      ? `<tr><td colspan="${headers.length}" style="padding:18px;text-align:center;color:#6b7280;font-size:11px;">No records available.</td></tr>`
      : rows
          .map(
            (row, rIdx) => `
          <tr style="background-color:${rIdx % 2 === 1 ? '#f9fafb' : '#ffffff'};border-bottom:1px solid #e5e7eb;">
            ${row
              .map((cell, cIdx) => {
                const align = rightAlignCols.includes(cIdx) ? 'right' : 'left';
                return `<td style="padding:7px 8px;text-align:${align};font-size:10.5px;color:#111827;">${escapeHtml(cell)}</td>`;
              })
              .join('')}
          </tr>`
          )
          .join('');

  const todayStr = new Date().toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

  host.innerHTML = `
    <div id="universal-pdf-report-root" style="background-color:#ffffff;color:#111827;width:100%;">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #b45309;padding-bottom:12px;margin-bottom:14px;">
        <div>
          <div style="font-size:18px;font-weight:800;color:#0f172a;">${escapeHtml(settings.shopName)}</div>
          <div style="font-size:10.5px;color:#4b5563;margin-top:2px;">${escapeHtml(settings.address)} · Ph: ${escapeHtml(settings.phone)}</div>
        </div>
        <div style="text-align:right;">
          <div style="display:inline-block;background-color:#0f172a;color:#fcd34d;padding:4px 10px;border-radius:4px;font-size:10.5px;font-weight:800;">
            ${escapeHtml(title)}
          </div>
          <div style="font-size:10px;color:#4b5563;margin-top:4px;">Generated: ${escapeHtml(todayStr)}${subtitle ? ` · ${escapeHtml(subtitle)}` : ''}</div>
        </div>
      </div>

      ${kpiHtml}

      <table style="width:100%;border-collapse:collapse;border:1px solid #d1d5db;">
        <thead>
          <tr style="background-color:#0f172a;">
            ${thHtml}
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
        </tbody>
      </table>
    </div>
  `;

  document.body.appendChild(host);

  try {
    const canvas = await html2canvas(host, {
      scale: 2,
      backgroundColor: '#ffffff',
      logging: false,
      onclone: (clonedDoc) => {
        clonedDoc.querySelectorAll('style, link[rel="stylesheet"]').forEach((n) => n.remove());
        const styleEl = clonedDoc.createElement('style');
        styleEl.textContent = REPORT_PURE_HEX_CSS;
        clonedDoc.head.appendChild(styleEl);
        clonedDoc.body.style.backgroundColor = '#ffffff';
        clonedDoc.body.style.color = '#111827';
      },
    });

    const pdf = new jsPDF({
      orientation,
      unit: 'mm',
      format: 'a4',
    });

    const pageW = pdf.internal.pageSize.getWidth();
    const pageH = pdf.internal.pageSize.getHeight();
    const margin = 6;
    const drawW = pageW - margin * 2;
    const usablePageH = pageH - margin * 2;

    const totalImgHeightMm = (canvas.height * drawW) / canvas.width;

    if (totalImgHeightMm <= usablePageH) {
      const imgData = canvas.toDataURL('image/jpeg', 0.96);
      pdf.addImage(imgData, 'JPEG', margin, margin, drawW, totalImgHeightMm);
    } else {
      // Slice tall reports cleanly across multiple A4 pages
      const pxPerMm = canvas.width / drawW;
      const sliceHeightPx = Math.floor(usablePageH * pxPerMm);
      let yOffsetPx = 0;
      let pageIndex = 0;

      while (yOffsetPx < canvas.height) {
        const remainingPx = canvas.height - yOffsetPx;
        const currentSlicePx = Math.min(sliceHeightPx, remainingPx);
        const pageCanvas = document.createElement('canvas');
        pageCanvas.width = canvas.width;
        pageCanvas.height = currentSlicePx;
        const ctx = pageCanvas.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, pageCanvas.width, pageCanvas.height);
          ctx.drawImage(
            canvas,
            0,
            yOffsetPx,
            canvas.width,
            currentSlicePx,
            0,
            0,
            canvas.width,
            currentSlicePx
          );
          const sliceImg = pageCanvas.toDataURL('image/jpeg', 0.95);
          if (pageIndex > 0) pdf.addPage();
          const sliceHeightMm = (currentSlicePx * drawW) / canvas.width;
          pdf.addImage(sliceImg, 'JPEG', margin, margin, drawW, sliceHeightMm);
        }
        yOffsetPx += currentSlicePx;
        pageIndex += 1;
      }
    }

    pdf.save(`${filenamePrefix}_${getTodayIST()}.pdf`);
  } finally {
    document.body.removeChild(host);
  }
}

function escapeXml(val: string | number | undefined | null): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

interface ExcelCellSpec {
  value: string | number;
  type?: 'String' | 'Number';
  styleId?: string;
}

function buildXmlWorksheet(
  sheetName: string,
  titleBanner: string,
  headers: string[],
  rows: ExcelCellSpec[][],
  totalsRow?: ExcelCellSpec[]
): string {
  const safeName = sheetName.replace(/[\\/?*[\]:]/g, '').slice(0, 31) || 'Sheet';
  const colCount = Math.max(1, headers.length);

  const renderCells = (cells: ExcelCellSpec[], defaultStyle: string) =>
    cells
      .map((cell) => {
        const cellType = cell.type || (typeof cell.value === 'number' ? 'Number' : 'String');
        const styleAttr = ` ss:StyleID="${cell.styleId || defaultStyle}"`;
        const val =
          cellType === 'Number' && Number.isFinite(Number(cell.value))
            ? String(Number(cell.value))
            : escapeXml(sanitizeSpreadsheetCell(cell.value));
        return `<Cell${styleAttr}><Data ss:Type="${cellType}">${val}</Data></Cell>`;
      })
      .join('');

  const headerXml = `<Row ss:Height="24">${headers
    .map(
      (h) =>
        `<Cell ss:StyleID="Header"><Data ss:Type="String">${escapeXml(h)}</Data></Cell>`
    )
    .join('')}</Row>`;

  const bodyXml =
    rows.length === 0
      ? `<Row><Cell ss:MergeAcross="${colCount - 1}" ss:StyleID="Muted"><Data ss:Type="String">No records for selected period.</Data></Cell></Row>`
      : rows
          .map(
            (r) => `<Row ss:Height="20">${renderCells(r, 'Cell')}</Row>`
          )
          .join('');

  const totalsXml = totalsRow
    ? `<Row ss:Height="23">${renderCells(totalsRow, 'Total')}</Row>`
    : '';

  return `<Worksheet ss:Name="${escapeXml(safeName)}">
  <Table>
    <Row ss:Height="26">
      <Cell ss:MergeAcross="${colCount - 1}" ss:StyleID="Banner"><Data ss:Type="String">${escapeXml(titleBanner)}</Data></Cell>
    </Row>
    ${headerXml}
    ${bodyXml}
    ${totalsXml}
  </Table>
</Worksheet>`;
}

/**
 * Generates an Accountant-Ready Multi-Sheet CA Daybook & Tax Ledger Excel (.xls) workbook:
 *  1. Sales_Register (excludes CANCELLED and Purono Khata OPENING_DUE)
 *  2. Cash_Bank_Daybook (chronological Cash / UPI / Bank / Card receipts for reconciliation)
 *  3. Bondhoki_Interest_Income (strictly separates realized interest from principal repayments)
 *  4. Closing_Stock_Valuation (available net weight by purity + estimated metal value at today's rates)
 */
export function exportCaTaxLedgerExcel(params: {
  bills: Invoice[];
  bondhokiLoans: BondhokiLoan[];
  schemes: SwarnaSanchayScheme[];
  stockItems: StockItem[];
  cashOutflows?: CashOutflowEntry[];
  settings: ShopSettings;
  periodLabel: string;
  selectedYear?: string;
  selectedMonth?: string;
}): void {
  const {
    bills,
    bondhokiLoans,
    schemes,
    stockItems,
    cashOutflows = [],
    settings,
    periodLabel,
    selectedYear = 'ALL',
    selectedMonth = 'ALL',
  } = params;

  const matchesDate = (isoDate?: string) => {
    if (!isoDate) return selectedYear === 'ALL' && selectedMonth === 'ALL';
    const [y, m] = isoDate.split('-');
    if (selectedYear !== 'ALL' && y !== selectedYear) return false;
    if (selectedMonth !== 'ALL' && m !== selectedMonth) return false;
    return true;
  };

  const shopMeta = `${settings.shopName}${settings.gstin ? ` | GSTIN: ${settings.gstin}` : ' | Non-GST Mode'} | Period: ${periodLabel}`;

  // --- SECTION 1: SALES REGISTER (Excludes CANCELLED, CONVERTED, ORDER, ESTIMATE & OPENING_DUE) ---
  const salesBills = bills
    .filter((b) => isRevenueCountingBill(b) && matchesDate(b.date))
    .sort((a, b) => (a.date || '').localeCompare(b.date || '') || a.invoiceNumber.localeCompare(b.invoiceNumber));

  let sumMetalVal = 0;
  let sumMaking = 0;
  let sumOldGold = 0;
  let sumTaxable = 0;
  let sumGst = 0;
  let sumGrand = 0;
  let sumPaid = 0;
  let sumDue = 0;

  const salesRows: ExcelCellSpec[][] = salesBills.map((b) => {
    const metalVal = round2(
      (Number(b.totalGoldValue) || 0) +
        (Number(b.totalSilverValue) || 0) +
        (Number(b.totalDiamondStoneValue) || 0)
    );
    const making = round2(Number(b.totalMakingCharges) || 0);
    const oldGold = round2(Number(b.oldExchange?.exchangeValue) || 0);
    const taxable = round2(Number(b.taxableAmount) || 0);
    const gst = round2(Number(b.totalGst) || 0);
    const grand = round2(Number(b.grandTotal) || 0);
    const paid = round2(Number(b.amountPaid) || 0);
    const due = round2(Number(b.balanceDue ?? b.dueAmount) || 0);

    sumMetalVal = round2(sumMetalVal + metalVal);
    sumMaking = round2(sumMaking + making);
    sumOldGold = round2(sumOldGold + oldGold);
    sumTaxable = round2(sumTaxable + taxable);
    sumGst = round2(sumGst + gst);
    sumGrand = round2(sumGrand + grand);
    sumPaid = round2(sumPaid + paid);
    sumDue = round2(sumDue + due);

    return [
      { value: b.date || '', type: 'String' },
      { value: b.invoiceNumber, type: 'String' },
      { value: getBillModeLabel(b.billMode), type: 'String' },
      { value: b.customerName || 'Walk-in Customer', type: 'String' },
      { value: b.customerPan || '', type: 'String' },
      { value: metalVal, type: 'Number', styleId: 'Num' },
      { value: making, type: 'Number', styleId: 'Num' },
      { value: oldGold, type: 'Number', styleId: 'Num' },
      { value: taxable, type: 'Number', styleId: 'Num' },
      { value: gst, type: 'Number', styleId: 'Num' },
      { value: grand, type: 'Number', styleId: 'Num' },
      { value: paid, type: 'Number', styleId: 'Num' },
      { value: due, type: 'Number', styleId: 'Num' },
    ];
  });

  const salesTotalsRow: ExcelCellSpec[] = [
    { value: 'TOTAL', type: 'String', styleId: 'Total' },
    { value: `${salesBills.length} Bills`, type: 'String', styleId: 'Total' },
    { value: '', type: 'String', styleId: 'Total' },
    { value: '', type: 'String', styleId: 'Total' },
    { value: '', type: 'String', styleId: 'Total' },
    { value: sumMetalVal, type: 'Number', styleId: 'TotalNum' },
    { value: sumMaking, type: 'Number', styleId: 'TotalNum' },
    { value: sumOldGold, type: 'Number', styleId: 'TotalNum' },
    { value: sumTaxable, type: 'Number', styleId: 'TotalNum' },
    { value: sumGst, type: 'Number', styleId: 'TotalNum' },
    { value: sumGrand, type: 'Number', styleId: 'TotalNum' },
    { value: sumPaid, type: 'Number', styleId: 'TotalNum' },
    { value: sumDue, type: 'Number', styleId: 'TotalNum' },
  ];

  // --- SECTION 2: CASH & BANK DAYBOOK (Chronological Mode Split) ---
  interface DaybookEntry {
    date: string;
    source: string;
    refNo: string;
    party: string;
    cash: number;
    upi: number;
    bank: number;
    card: number;
    total: number;
    note: string;
  }
  const daybookEntries: DaybookEntry[] = [];

  const pushDaybook = (
    date: string,
    source: string,
    refNo: string,
    party: string,
    mode: string | undefined,
    amount: number,
    note: string
  ) => {
    const amt = round2(Number(amount) || 0);
    if (amt <= 0 || !matchesDate(date)) return;
    const isCash = mode === 'Cash';
    const isUpi = mode === 'UPI';
    const isBank = mode === 'Bank Transfer';
    const isCard = mode === 'Card';
    daybookEntries.push({
      date,
      source,
      refNo,
      party,
      cash: isCash ? amt : !isUpi && !isBank && !isCard ? amt : 0,
      upi: isUpi ? amt : 0,
      bank: isBank ? amt : 0,
      card: isCard ? amt : 0,
      total: amt,
      note,
    });
  };

  for (const bill of bills) {
    if (bill.status === 'CANCELLED' || isConvertedOrderInvoice(bill) || isAdvanceOrderInvoice(bill)) {
      continue;
    }
    const isOpening = isOpeningDueInvoice(bill);
    const history = normalizePaymentHistory(bill);
    for (const entry of history) {
      // Skip historical opening-balance already-paid entries so Daybook reflects real counter receipts
      if (isOpening && (entry.id || '').startsWith('pay-init-')) continue;
      pushDaybook(
        entry.date || bill.date,
        isOpening ? 'Purono Khata Recovery' : 'Retail Sale / Khata',
        bill.invoiceNumber,
        bill.customerName || 'Walk-in Customer',
        entry.mode,
        entry.amount,
        entry.note || ''
      );
    }
  }

  for (const loan of bondhokiLoans) {
    for (const p of loan.paymentHistory || []) {
      const total = round2((Number(p.interestPaid) || 0) + (Number(p.principalPaid) || 0));
      pushDaybook(
        p.date,
        'Bondhoki Receipt',
        loan.ticketNo,
        loan.customerName,
        p.mode,
        total,
        p.note ||
          `Int: ${round2(Number(p.interestPaid) || 0)} | Prin: ${round2(Number(p.principalPaid) || 0)}`
      );
    }
  }

  for (const scheme of schemes) {
    for (const inst of scheme.installments || []) {
      if (!inst.paid || !inst.paidDate) continue;
      pushDaybook(
        inst.paidDate,
        'Swarna Sanchay',
        scheme.schemeNo,
        scheme.customerName,
        inst.mode,
        inst.amount,
        inst.note || `Month ${inst.monthNumber} Installment`
      );
    }
  }

  daybookEntries.sort((a, b) => (a.date || '').localeCompare(b.date || ''));

  let dbCash = 0;
  let dbUpi = 0;
  let dbBank = 0;
  let dbCard = 0;
  let dbTotal = 0;

  const daybookRows: ExcelCellSpec[][] = daybookEntries.map((d) => {
    dbCash = round2(dbCash + d.cash);
    dbUpi = round2(dbUpi + d.upi);
    dbBank = round2(dbBank + d.bank);
    dbCard = round2(dbCard + d.card);
    dbTotal = round2(dbTotal + d.total);
    return [
      { value: d.date, type: 'String' },
      { value: d.source, type: 'String' },
      { value: d.refNo, type: 'String' },
      { value: d.party, type: 'String' },
      { value: d.cash, type: 'Number', styleId: 'Num' },
      { value: d.upi, type: 'Number', styleId: 'Num' },
      { value: d.bank, type: 'Number', styleId: 'Num' },
      { value: d.card, type: 'Number', styleId: 'Num' },
      { value: d.total, type: 'Number', styleId: 'Num' },
      { value: d.note, type: 'String' },
    ];
  });

  const daybookTotalsRow: ExcelCellSpec[] = [
    { value: 'TOTAL', type: 'String', styleId: 'Total' },
    { value: `${daybookEntries.length} Receipts`, type: 'String', styleId: 'Total' },
    { value: '', type: 'String', styleId: 'Total' },
    { value: '', type: 'String', styleId: 'Total' },
    { value: dbCash, type: 'Number', styleId: 'TotalNum' },
    { value: dbUpi, type: 'Number', styleId: 'TotalNum' },
    { value: dbBank, type: 'Number', styleId: 'TotalNum' },
    { value: dbCard, type: 'Number', styleId: 'TotalNum' },
    { value: dbTotal, type: 'Number', styleId: 'TotalNum' },
    { value: 'Reconcile UPI+Bank+Card with Bank Statement', type: 'String', styleId: 'Total' },
  ];

  // --- SECTION 3: BONDHOKI REALIZED INTEREST INCOME ---
  interface BondhokiLedgerRow {
    date: string;
    ticketNo: string;
    customer: string;
    mobile: string;
    mode: string;
    interestIncome: number;
    principalRepaid: number;
    total: number;
    note: string;
  }
  const bondhokiRowsRaw: BondhokiLedgerRow[] = [];

  for (const loan of bondhokiLoans) {
    for (const p of loan.paymentHistory || []) {
      if (!matchesDate(p.date)) continue;
      const intAmt = round2(Number(p.interestPaid) || 0);
      const prinAmt = round2(Number(p.principalPaid) || 0);
      if (intAmt <= 0 && prinAmt <= 0) continue;
      bondhokiRowsRaw.push({
        date: p.date,
        ticketNo: loan.ticketNo,
        customer: loan.customerName,
        mobile: loan.customerMobile,
        mode: p.mode || 'Cash',
        interestIncome: intAmt,
        principalRepaid: prinAmt,
        total: round2(intAmt + prinAmt),
        note: p.note || '',
      });
    }
  }
  bondhokiRowsRaw.sort((a, b) => (a.date || '').localeCompare(b.date || ''));

  let sumIntIncome = 0;
  let sumPrinRepaid = 0;
  let sumBondhokiTotal = 0;

  const bondhokiRows: ExcelCellSpec[][] = bondhokiRowsRaw.map((r) => {
    sumIntIncome = round2(sumIntIncome + r.interestIncome);
    sumPrinRepaid = round2(sumPrinRepaid + r.principalRepaid);
    sumBondhokiTotal = round2(sumBondhokiTotal + r.total);
    return [
      { value: r.date, type: 'String' },
      { value: r.ticketNo, type: 'String' },
      { value: r.customer, type: 'String' },
      { value: r.mobile, type: 'String' },
      { value: r.mode, type: 'String' },
      { value: r.interestIncome, type: 'Number', styleId: 'Num' },
      { value: r.principalRepaid, type: 'Number', styleId: 'Num' },
      { value: r.total, type: 'Number', styleId: 'Num' },
      { value: r.note, type: 'String' },
    ];
  });

  const bondhokiTotalsRow: ExcelCellSpec[] = [
    { value: 'TOTAL', type: 'String', styleId: 'Total' },
    { value: `${bondhokiRowsRaw.length} Entries`, type: 'String', styleId: 'Total' },
    { value: '', type: 'String', styleId: 'Total' },
    { value: '', type: 'String', styleId: 'Total' },
    { value: '', type: 'String', styleId: 'Total' },
    { value: sumIntIncome, type: 'Number', styleId: 'TotalNum' },
    { value: sumPrinRepaid, type: 'Number', styleId: 'TotalNum' },
    { value: sumBondhokiTotal, type: 'Number', styleId: 'TotalNum' },
    { value: 'Interest Income is Taxable Business Income; Principal is Capital Return', type: 'String', styleId: 'Total' },
  ];

  // --- SECTION 4: CLOSING STOCK VALUATION SUMMARY (AS-2 COMPLIANT) ---
  const stockByPurity = new Map<
    string,
    {
      label: string;
      category: MetalCategory;
      pieces: number;
      grossGm: number;
      netGm: number;
      purchaseCostBookVal: number;
      uncostedCount: number;
      ratePerGm: number;
      marketValue: number;
    }
  >();

  for (const s of stockItems) {
    if (s.status !== 'AVAILABLE') continue;
    const label = getMetalDisplayLabel(s.metalCategory, s.customMetalName);
    const rate = getDefaultRateForCategory(s.metalCategory, settings);
    const existing = stockByPurity.get(label) || {
      label,
      category: s.metalCategory,
      pieces: 0,
      grossGm: 0,
      netGm: 0,
      purchaseCostBookVal: 0,
      uncostedCount: 0,
      ratePerGm: rate,
      marketValue: 0,
    };
    const net = Math.max(0, Number(s.netWeight) || 0);
    const gross = Math.max(0, Number(s.grossWeight) || net);
    const pcs = Math.max(0, Number(s.pieceCount) || 0);
    const purchaseCost = Math.max(0, Number(s.purchaseCost) || 0);
    existing.pieces += pcs;
    existing.grossGm = round3(existing.grossGm + gross);
    existing.netGm = round3(existing.netGm + net);
    existing.purchaseCostBookVal = round2(existing.purchaseCostBookVal + purchaseCost);
    if (purchaseCost <= 0) existing.uncostedCount += 1;
    existing.marketValue = round2(existing.netGm * existing.ratePerGm);
    stockByPurity.set(label, existing);
  }

  let totStockPcs = 0;
  let totStockGross = 0;
  let totStockNet = 0;
  let totBookValue = 0;
  let totMarketValue = 0;

  const stockRows: ExcelCellSpec[][] = Array.from(stockByPurity.values()).map((row) => {
    totStockPcs += row.pieces;
    totStockGross = round3(totStockGross + row.grossGm);
    totStockNet = round3(totStockNet + row.netGm);
    totBookValue = round2(totBookValue + row.purchaseCostBookVal);
    totMarketValue = round2(totMarketValue + row.marketValue);
    return [
      { value: row.label, type: 'String' },
      { value: row.pieces, type: 'Number', styleId: 'Int' },
      { value: row.grossGm, type: 'Number', styleId: 'Wt' },
      { value: row.netGm, type: 'Number', styleId: 'Wt' },
      { value: row.purchaseCostBookVal, type: 'Number', styleId: 'Num' },
      { value: row.ratePerGm, type: 'Number', styleId: 'Num' },
      { value: row.marketValue, type: 'Number', styleId: 'Num' },
      {
        value:
          row.uncostedCount > 0
            ? `${row.uncostedCount} item(s) missing purchase cost`
            : 'AS-2 Costed',
        type: 'String',
      },
    ];
  });

  const stockTotalsRow: ExcelCellSpec[] = [
    { value: 'TOTAL CLOSING STOCK', type: 'String', styleId: 'Total' },
    { value: totStockPcs, type: 'Number', styleId: 'TotalInt' },
    { value: totStockGross, type: 'Number', styleId: 'TotalWt' },
    { value: totStockNet, type: 'Number', styleId: 'TotalWt' },
    { value: totBookValue, type: 'Number', styleId: 'TotalNum' },
    { value: '', type: 'String', styleId: 'Total' },
    { value: totMarketValue, type: 'Number', styleId: 'TotalNum' },
    {
      value: 'Use Legal Book Value (Purchase Cost) for Tax/CA Filing under AS-2',
      type: 'String',
      styleId: 'Total',
    },
  ];

  // --- SECTION 5: CASH OUTFLOWS (EXPENSES, OWNER DRAWINGS, ORDER REFUNDS) ---
  const filteredOutflows = cashOutflows
    .filter((e) => matchesDate(e.date))
    .sort((a, b) => (a.date || '').localeCompare(b.date || ''));

  let sumOutflowCash = 0;
  let sumOutflowDigital = 0;
  let sumOutflowTotal = 0;

  const outflowRows: ExcelCellSpec[][] = filteredOutflows.map((e) => {
    const amt = round2(Math.max(0, Number(e.amount) || 0));
    const isCash = e.paymentMode === 'Cash';
    if (isCash) sumOutflowCash = round2(sumOutflowCash + amt);
    else sumOutflowDigital = round2(sumOutflowDigital + amt);
    sumOutflowTotal = round2(sumOutflowTotal + amt);
    const catLabel =
      e.category === 'SHOP_EXPENSE'
        ? 'Shop Expense (Dokan Khoroch)'
        : e.category === 'OWNER_DRAWING'
          ? 'Owner Withdrawal (Drawings)'
          : 'Order Cancel Refund';
    return [
      { value: e.date, type: 'String' },
      { value: catLabel, type: 'String' },
      { value: e.paymentMode, type: 'String' },
      { value: e.referenceNo || '', type: 'String' },
      { value: e.description, type: 'String' },
      { value: amt, type: 'Number', styleId: 'Num' },
      { value: e.recordedBy || 'Admin', type: 'String' },
    ];
  });

  const outflowTotalsRow: ExcelCellSpec[] = [
    { value: 'TOTAL OUTFLOWS', type: 'String', styleId: 'Total' },
    { value: `${filteredOutflows.length} Entries`, type: 'String', styleId: 'Total' },
    { value: `Cash: ${sumOutflowCash.toFixed(2)}`, type: 'String', styleId: 'Total' },
    { value: `Digital: ${sumOutflowDigital.toFixed(2)}`, type: 'String', styleId: 'Total' },
    { value: 'Owner Drawings are Capital Withdrawals (not P&L Expense)', type: 'String', styleId: 'Total' },
    { value: sumOutflowTotal, type: 'Number', styleId: 'TotalNum' },
    { value: '', type: 'String', styleId: 'Total' },
  ];

  const workbookXml = `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
  xmlns:o="urn:schemas-microsoft-com:office:office"
  xmlns:x="urn:schemas-microsoft-com:office:excel"
  xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
  <Styles>
    <Style ss:ID="Default" ss:Name="Normal">
      <Font ss:FontName="Calibri" ss:Size="10" ss:Color="#0B132B"/>
    </Style>
    <Style ss:ID="Banner">
      <Font ss:FontName="Calibri" ss:Size="12" ss:Bold="1" ss:Color="#F5E6C4"/>
      <Interior ss:Color="#0B132B" ss:Pattern="Solid"/>
      <Alignment ss:Vertical="Center"/>
    </Style>
    <Style ss:ID="Header">
      <Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#FFFFFF"/>
      <Interior ss:Color="#8C6209" ss:Pattern="Solid"/>
      <Alignment ss:Vertical="Center"/>
    </Style>
    <Style ss:ID="Cell">
      <Alignment ss:Vertical="Center"/>
      <Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E8DFD1"/></Borders>
    </Style>
    <Style ss:ID="Num">
      <NumberFormat ss:Format="#,##0.00"/>
      <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
      <Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E8DFD1"/></Borders>
    </Style>
    <Style ss:ID="Wt">
      <NumberFormat ss:Format="0.000"/>
      <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
      <Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E8DFD1"/></Borders>
    </Style>
    <Style ss:ID="Int">
      <NumberFormat ss:Format="0"/>
      <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
      <Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E8DFD1"/></Borders>
    </Style>
    <Style ss:ID="Muted">
      <Font ss:FontName="Calibri" ss:Size="10" ss:Italic="1" ss:Color="#6E6354"/>
    </Style>
    <Style ss:ID="Total">
      <Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#0B132B"/>
      <Interior ss:Color="#FEF9EC" ss:Pattern="Solid"/>
      <Alignment ss:Vertical="Center"/>
    </Style>
    <Style ss:ID="TotalNum">
      <Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#0B132B"/>
      <Interior ss:Color="#FEF9EC" ss:Pattern="Solid"/>
      <NumberFormat ss:Format="#,##0.00"/>
      <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
    </Style>
    <Style ss:ID="TotalWt">
      <Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#0B132B"/>
      <Interior ss:Color="#FEF9EC" ss:Pattern="Solid"/>
      <NumberFormat ss:Format="0.000"/>
      <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
    </Style>
    <Style ss:ID="TotalInt">
      <Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#0B132B"/>
      <Interior ss:Color="#FEF9EC" ss:Pattern="Solid"/>
      <NumberFormat ss:Format="0"/>
      <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
    </Style>
  </Styles>
  ${buildXmlWorksheet(
    '1_Sales_Register',
    `SECTION 1: SALES REGISTER — ${shopMeta}`,
    [
      'Date',
      'Invoice No',
      'Bill Type',
      'Customer',
      'PAN',
      'Metal Value (Rs)',
      'Making (Rs)',
      'Old Gold Deduction (Rs)',
      'Taxable (Rs)',
      'GST (Rs)',
      'Grand Total (Rs)',
      'Paid (Rs)',
      'Due (Rs)',
    ],
    salesRows,
    salesTotalsRow
  )}
  ${buildXmlWorksheet(
    '2_Cash_Bank_Daybook',
    `SECTION 2: CASH & BANK DAYBOOK — ${shopMeta}`,
    [
      'Date',
      'Source',
      'Ref / Invoice No',
      'Party Name',
      'Cash (Rs)',
      'UPI (Rs)',
      'Bank Transfer (Rs)',
      'Card (Rs)',
      'Total Receipt (Rs)',
      'Note',
    ],
    daybookRows,
    daybookTotalsRow
  )}
  ${buildXmlWorksheet(
    '3_Bondhoki_Interest',
    `SECTION 3: BONDHOKI REALIZED INTEREST INCOME — ${shopMeta}`,
    [
      'Date',
      'Ticket No',
      'Customer',
      'Mobile',
      'Mode',
      'Realized Interest Income (Rs)',
      'Principal Repaid (Rs)',
      'Total Received (Rs)',
      'Note',
    ],
    bondhokiRows,
    bondhokiTotalsRow
  )}
  ${buildXmlWorksheet(
    '4_Closing_Stock_Valuation',
    `SECTION 4: AS-2 CLOSING STOCK VALUATION (BOOK COST vs MARKET REF) — ${shopMeta}`,
    [
      'Metal Purity',
      'Available Pieces',
      'Gross Weight (gm)',
      'Net Weight (gm)',
      'Legal Book Value - Purchase Cost (Rs) [AS-2 Tax/CA]',
      'Today Rate (Rs/gm)',
      'Current Market Value (Rs) [Ref Only]',
      'AS-2 Valuation Status',
    ],
    stockRows,
    stockTotalsRow
  )}
  ${buildXmlWorksheet(
    '5_Cash_Outflows_Expenses',
    `SECTION 5: SHOP EXPENSES, OWNER DRAWINGS & ORDER REFUNDS — ${shopMeta}`,
    [
      'Date',
      'Category',
      'Payment Mode',
      'Ref Order/Bill No',
      'Description',
      'Amount Paid Out (Rs)',
      'Recorded By',
    ],
    outflowRows,
    outflowTotalsRow
  )}
</Workbook>`;

  const blob = new Blob([workbookXml], {
    type: 'application/vnd.ms-excel;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  const safeShop = (settings.shopPrefix || 'Shop').replace(/[^a-zA-Z0-9_-]/g, '');
  link.download = `${safeShop}_CA_Tax_Ledger_${getTodayIST()}.xls`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

