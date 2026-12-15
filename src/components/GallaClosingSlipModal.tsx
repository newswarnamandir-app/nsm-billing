import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  MessageCircle,
  Printer,
  Scale,
  X,
} from 'lucide-react';
import { ShopSettings } from '../types';
import {
  formatDateDisplay,
  formatINR,
  round2,
  sanitizeIndianMobile,
} from '../utils/calculations';
import { printElementInPlace } from '../utils/printHelper';

export interface DailyGallaSummaryData {
  openingCash: number;
  cashSales: number;
  cashOrderAdvances: number;
  cashDueRecovered: number;
  cashSchemeInstallments: number;
  cashBondhokiCollected: number;
  cashBondhokiDisbursed: number;
  bondhokiDisbursedCount: number;
  cashShopExpenses: number;
  cashOwnerDrawings: number;
  cashOrderRefunds: number;
  totalCashInflow: number;
  totalCashOutflow: number;
  netCashInDrawer: number;
  upi: number;
  bank: number;
  card: number;
  other: number;
  digitalTotal: number;
  totalCollection: number;
}

interface GallaClosingSlipModalProps {
  open: boolean;
  gallaDate: string;
  settings: ShopSettings;
  dailyGalla: DailyGallaSummaryData;
  onClose: () => void;
}

export const GallaClosingSlipModal: React.FC<GallaClosingSlipModalProps> = ({
  open,
  gallaDate,
  settings,
  dailyGalla,
  onClose,
}) => {
  const slipRef = useRef<HTMLDivElement | null>(null);
  const [actualCashInput, setActualCashInput] = useState<string>(
    String(Math.max(0, round2(dailyGalla.netCashInDrawer)))
  );
  const [closingRemarks, setClosingRemarks] = useState<string>('');

  const isNegativeExpected = dailyGalla.netCashInDrawer < -0.5;
  const safeCashDeficit = isNegativeExpected ? round2(Math.abs(dailyGalla.netCashInDrawer)) : 0;

  const parsedActualCash = useMemo(() => {
    const num = Number(actualCashInput);
    return Number.isFinite(num) ? round2(num) : 0;
  }, [actualCashInput]);

  const variance = useMemo(
    () => round2(parsedActualCash - dailyGalla.netCashInDrawer),
    [parsedActualCash, dailyGalla.netCashInDrawer]
  );

  const formattedExpectedDrawer = `${dailyGalla.netCashInDrawer < 0 ? '-' : ''}${formatINR(
    Math.abs(dailyGalla.netCashInDrawer)
  )}`;

  const whatsappUrl = useMemo(() => {
    const varianceLabel = isNegativeExpected
      ? `Safe Cash / Opening Float Used (${formatINR(safeCashDeficit)} deficit · Actual ${formatINR(parsedActualCash)})`
      : Math.abs(variance) < 0.5
        ? 'Exact Match (₹0)'
        : variance > 0
          ? `Excess +${formatINR(variance)}`
          : `Shortage -${formatINR(Math.abs(variance))}`;

    const lines = [
      `*${settings.shopName}${settings.shopNameBn ? ` (${settings.shopNameBn})` : ''}*`,
      `*DAILY GALLA CLOSING SLIP — ${formatDateDisplay(gallaDate)}*`,
      `--------------------------------`,
      `Opening Cash Float: ${formatINR(dailyGalla.openingCash)}`,
      `+ Cash Sales: ${formatINR(dailyGalla.cashSales)}`,
      `+ Order Advances (Cash): ${formatINR(dailyGalla.cashOrderAdvances)}`,
      `+ Cash Due Recovered: ${formatINR(dailyGalla.cashDueRecovered)}`,
      `+ Cash Scheme Inst.: ${formatINR(dailyGalla.cashSchemeInstallments)}`,
      `+ Cash Bondhoki Repaid: ${formatINR(dailyGalla.cashBondhokiCollected)}`,
      `Total Cash Inflow: ${formatINR(dailyGalla.totalCashInflow)}`,
      `--------------------------------`,
      `- Bondhoki Lent (Cash): ${formatINR(dailyGalla.cashBondhokiDisbursed)}`,
      `- Shop Expenses: ${formatINR(dailyGalla.cashShopExpenses)}`,
      `- Owner Drawings: ${formatINR(dailyGalla.cashOwnerDrawings)}`,
      `- Order Cash Refunds: ${formatINR(dailyGalla.cashOrderRefunds)}`,
      `Total Cash Outflow: ${formatINR(dailyGalla.totalCashOutflow)}`,
      `--------------------------------`,
      `*Expected Cash in Drawer: ${formattedExpectedDrawer}*`,
      `*Actual Counted Cash: ${formatINR(parsedActualCash)}*`,
      `Status: ${varianceLabel}`,
      `--------------------------------`,
      `UPI: ${formatINR(dailyGalla.upi)} | Bank: ${formatINR(dailyGalla.bank)} | Card: ${formatINR(dailyGalla.card)}`,
      `Digital Total: ${formatINR(dailyGalla.digitalTotal)}`,
      `*Total Day Collection: ${formatINR(dailyGalla.totalCollection)}*`,
    ];
    if (closingRemarks.trim()) {
      lines.push(`Remarks: ${closingRemarks.trim()}`);
    }
    const cleanPhone = sanitizeIndianMobile(settings.phone || '');
    const encoded = encodeURIComponent(lines.join('\n'));
    return cleanPhone
      ? `https://wa.me/91${cleanPhone}?text=${encoded}`
      : `https://wa.me/?text=${encoded}`;
  }, [
    settings,
    gallaDate,
    dailyGalla,
    parsedActualCash,
    variance,
    closingRemarks,
    isNegativeExpected,
    safeCashDeficit,
    formattedExpectedDrawer,
  ]);

  if (!open) return null;

  const handlePrintSlip = () => {
    printElementInPlace(slipRef.current, {
      title: `Galla_Closing_${gallaDate}`,
      pageSize: 'A5',
      marginMm: 8,
    });
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-[#0B132B]/75 p-3 sm:p-5 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Daily Galla Closing Slip"
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#B45309]/50 bg-white text-[#0B132B] shadow-2xl"
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[#B45309]/30 bg-[#1C1917] px-5 py-4 text-white">
          <div className="flex items-center gap-2.5">
            <Scale className="h-5 w-5 text-[#F59E0B]" />
            <div>
              <h3 className="font-display text-lg font-bold text-[#FEF3C7]">
                Close Today&apos;s Galla · {formatDateDisplay(gallaDate)}
              </h3>
              <p className="text-[11px] text-stone-300">
                Verify physical drawer cash count, print closing slip, or share on WhatsApp
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Galla closing slip"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-white/15 bg-white/5 text-stone-200 hover:bg-white/15"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
          {/* Interactive Counted Cash Input (No-Print Control) */}
          <div className="rounded-xl border border-[#E8DFD1] bg-[#FAF7F2] p-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-bold text-[#0B132B]">
                  Actual Physical Cash Counted in Drawer (₹)
                </label>
                <input
                  type="number"
                  step="any"
                  value={actualCashInput}
                  onChange={(e) => setActualCashInput(e.target.value)}
                  className="h-10 w-full rounded-lg border border-[#D4AF37] bg-white px-3 font-mono text-base font-extrabold text-[#0B132B] tabular-nums focus:border-[#B45309] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-[#0B132B]">
                  Closing Note / Handover Remark (Optional)
                </label>
                <input
                  type="text"
                  value={closingRemarks}
                  onChange={(e) => setClosingRemarks(e.target.value)}
                  placeholder="e.g. Cash verified & locked in safe"
                  className="h-10 w-full rounded-lg border border-[#E8DFD1] bg-white px-3 text-xs font-medium text-[#0B132B] focus:border-[#B45309] focus:outline-none"
                />
              </div>
            </div>

            {isNegativeExpected && (
              <div className="mt-3 flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2.5 text-xs text-amber-950">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                <div>
                  <div className="font-bold text-amber-900">
                    Opening Cash Float Needed / Safe Cash Used ({formattedExpectedDrawer})
                  </div>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-amber-900/90">
                    Today&apos;s cash outflows (such as Bondhoki cash lent or expenses) exceed the
                    recorded opening float + cash inflows by{' '}
                    <strong className="font-mono">{formatINR(safeCashDeficit)}</strong>. Set your
                    Opening Cash Float in Settings or note the safe cash brought into the counter
                    below.
                  </p>
                </div>
              </div>
            )}

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#E8DFD1] pt-2.5 text-xs">
              <span className="font-semibold text-[#5C5346]">Drawer Reconciliation Status:</span>
              {isNegativeExpected ? (
                <span className="font-mono font-bold text-amber-800 tabular-nums">
                  Safe Cash / Float Used: {formatINR(round2(safeCashDeficit + parsedActualCash))}
                </span>
              ) : Math.abs(variance) < 0.5 ? (
                <span className="inline-flex items-center gap-1 font-bold text-emerald-700">
                  <CheckCircle2 className="h-4 w-4" />
                  Exact Cash Match (₹0.00 Variance)
                </span>
              ) : variance > 0 ? (
                <span className="font-mono font-bold text-amber-800 tabular-nums">
                  Excess Cash: +{formatINR(variance)}
                </span>
              ) : (
                <span className="font-mono font-bold text-red-700 tabular-nums">
                  Cash Shortage: -{formatINR(Math.abs(variance))}
                </span>
              )}
            </div>
          </div>

          {/* Printable Crisp White Closing Slip */}
          <div
            ref={slipRef}
            className="rounded-xl border border-[#CBD5E1] bg-white p-5 text-[#0B132B]"
          >
            <div className="border-b-2 border-[#0B132B] pb-3 text-center">
              <div className="font-display text-xl font-bold tracking-wide text-[#0B132B]">
                {settings.shopName}
              </div>
              {settings.shopNameBn && (
                <div
                  className="text-sm font-semibold text-[#475569]"
                  style={{ fontFamily: "'Noto Sans Bengali', 'Plus Jakarta Sans', sans-serif" }}
                >
                  {settings.shopNameBn}
                </div>
              )}
              <div className="mt-1 text-xs font-bold uppercase tracking-[0.14em] text-[#0B132B]">
                DAILY GALLA CLOSING SLIP · {formatDateDisplay(gallaDate)}
              </div>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
              {/* Cash Inflows */}
              <div>
                <div className="mb-2 border-b border-[#CBD5E1] pb-1 text-[11px] font-bold uppercase tracking-wider text-[#0B132B]">
                  Cash Inflows (+)
                </div>
                <dl className="space-y-1.5 text-xs">
                  <div className="flex justify-between">
                    <dt className="text-[#475569]">Opening Cash Float</dt>
                    <dd className="font-mono font-semibold tabular-nums">
                      {formatINR(dailyGalla.openingCash)}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-[#475569]">Cash Sales (Bills)</dt>
                    <dd className="font-mono font-semibold tabular-nums">
                      {formatINR(dailyGalla.cashSales)}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-[#475569]">Order Advances (Cash)</dt>
                    <dd className="font-mono font-semibold tabular-nums">
                      {formatINR(dailyGalla.cashOrderAdvances)}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-[#475569]">Cash Due Recovered</dt>
                    <dd className="font-mono font-semibold tabular-nums">
                      {formatINR(dailyGalla.cashDueRecovered)}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-[#475569]">Scheme Installments (Cash)</dt>
                    <dd className="font-mono font-semibold tabular-nums">
                      {formatINR(dailyGalla.cashSchemeInstallments)}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-[#475569]">Bondhoki Repaid (Cash)</dt>
                    <dd className="font-mono font-semibold tabular-nums">
                      {formatINR(dailyGalla.cashBondhokiCollected)}
                    </dd>
                  </div>
                  <div className="flex justify-between border-t border-[#CBD5E1] pt-1.5 font-bold">
                    <dt>Total Cash Inflow</dt>
                    <dd className="font-mono tabular-nums">
                      {formatINR(dailyGalla.totalCashInflow)}
                    </dd>
                  </div>
                </dl>
              </div>

              {/* Cash Outflows & Digital */}
              <div className="space-y-4">
                <div>
                  <div className="mb-2 border-b border-[#CBD5E1] pb-1 text-[11px] font-bold uppercase tracking-wider text-[#0B132B]">
                    Cash Outflows (−)
                  </div>
                  <dl className="space-y-1.5 text-xs">
                    <div className="flex justify-between">
                      <dt className="text-[#475569]">
                        Bondhoki Lent ({dailyGalla.bondhokiDisbursedCount})
                      </dt>
                      <dd className="font-mono font-semibold tabular-nums">
                        {formatINR(dailyGalla.cashBondhokiDisbursed)}
                      </dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-[#475569]">Shop Expenses (Khoroch)</dt>
                      <dd className="font-mono font-semibold tabular-nums">
                        {formatINR(dailyGalla.cashShopExpenses)}
                      </dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-[#475569]">Owner Drawings</dt>
                      <dd className="font-mono font-semibold tabular-nums">
                        {formatINR(dailyGalla.cashOwnerDrawings)}
                      </dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-[#475569]">Order Cash Refunds</dt>
                      <dd className="font-mono font-semibold tabular-nums">
                        {formatINR(dailyGalla.cashOrderRefunds)}
                      </dd>
                    </div>
                    <div className="flex justify-between border-t border-[#CBD5E1] pt-1.5 font-bold">
                      <dt>Total Cash Outflow</dt>
                      <dd className="font-mono tabular-nums">
                        {formatINR(dailyGalla.totalCashOutflow)}
                      </dd>
                    </div>
                  </dl>
                </div>

                <div>
                  <div className="mb-2 border-b border-[#CBD5E1] pb-1 text-[11px] font-bold uppercase tracking-wider text-[#0B132B]">
                    Digital Collections (Bank / UPI)
                  </div>
                  <dl className="space-y-1 text-xs">
                    <div className="flex justify-between">
                      <dt className="text-[#475569]">UPI / QR</dt>
                      <dd className="font-mono font-semibold tabular-nums">
                        {formatINR(dailyGalla.upi)}
                      </dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-[#475569]">Bank Transfer</dt>
                      <dd className="font-mono font-semibold tabular-nums">
                        {formatINR(dailyGalla.bank)}
                      </dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-[#475569]">Card / Other</dt>
                      <dd className="font-mono font-semibold tabular-nums">
                        {formatINR(round2(dailyGalla.card + dailyGalla.other))}
                      </dd>
                    </div>
                    <div className="flex justify-between border-t border-[#CBD5E1] pt-1 font-bold">
                      <dt>Total Day Collection</dt>
                      <dd className="font-mono tabular-nums">
                        {formatINR(dailyGalla.totalCollection)}
                      </dd>
                    </div>
                  </dl>
                </div>
              </div>
            </div>

            {/* Final Closing Tally Box */}
            <div className="mt-4 rounded-lg border-2 border-[#0B132B] p-3 text-xs">
              <div className="flex justify-between py-0.5 font-bold">
                <span>Expected Physical Cash in Drawer</span>
                <span className="font-mono text-sm tabular-nums">
                  {formattedExpectedDrawer}
                </span>
              </div>
              <div className="flex justify-between py-0.5 font-bold">
                <span>Actual Counted Cash</span>
                <span className="font-mono text-sm tabular-nums">
                  {formatINR(parsedActualCash)}
                </span>
              </div>
              <div className="mt-1 flex justify-between border-t border-[#CBD5E1] pt-1.5 font-bold">
                <span>
                  {isNegativeExpected
                    ? 'Safe Cash / Opening Float Deficit'
                    : 'Variance (Actual − Expected)'}
                </span>
                <span className="font-mono tabular-nums">
                  {isNegativeExpected
                    ? `${formatINR(round2(safeCashDeficit + parsedActualCash))} (Float Needed)`
                    : Math.abs(variance) < 0.5
                      ? '₹0.00 (Matched)'
                      : `${variance > 0 ? '+' : '-'}${formatINR(Math.abs(variance))}`}
                </span>
              </div>
              {closingRemarks.trim() && (
                <div className="mt-2 border-t border-[#CBD5E1] pt-1.5 text-[11px] text-[#475569]">
                  <strong>Remarks:</strong> {closingRemarks.trim()}
                </div>
              )}
            </div>

            <div className="mt-6 flex items-end justify-between text-[11px] text-[#475569]">
              <div className="border-t border-[#94A3B8] pt-1 pr-6">Cashier Signature</div>
              <div className="border-t border-[#94A3B8] pt-1 pl-6">Proprietor Verification</div>
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-[#E8DFD1] bg-[#FAF7F2] px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="btn-secondary inline-flex h-10 items-center px-4 text-xs font-bold"
          >
            Close
          </button>
          <a
            href={whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-10 items-center gap-1.5 whitespace-nowrap rounded-lg bg-emerald-700 px-4 text-xs font-bold text-white hover:bg-emerald-800"
          >
            <MessageCircle className="h-4 w-4" />
            Share on WhatsApp
          </a>
          <button
            type="button"
            onClick={handlePrintSlip}
            className="btn-gold inline-flex h-10 items-center gap-1.5 whitespace-nowrap px-4 text-xs font-bold"
          >
            <Printer className="h-4 w-4" />
            Print Closing Slip
          </button>
        </div>
      </div>
    </div>
  );
};
