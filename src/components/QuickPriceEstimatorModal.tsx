import React, { useMemo, useRef, useState } from 'react';
import { Calculator, MessageCircle, Plus, Printer, X } from 'lucide-react';
import { BillItem, MakingChargeUnit, MetalCategory, ShopSettings } from '../types';
import {
  ALL_METAL_CATEGORIES,
  formatDateDisplay,
  formatINR,
  getDefaultHsnForMetal,
  getDefaultRateForCategory,
  getMetalDisplayLabel,
  getTodayIST,
  isSilverCategory,
  recalculateItem,
  round2,
  round3,
  sanitizeIndianMobile,
} from '../utils/calculations';
import { printElementInPlace } from '../utils/printHelper';

interface QuickPriceEstimatorModalProps {
  settings: ShopSettings;
  onClose: () => void;
  onAddToNewBill: (item: BillItem) => void;
}

function openExternalSafely(url: string): void {
  const a = document.createElement('a');
  a.href = url;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

export const QuickPriceEstimatorModal: React.FC<QuickPriceEstimatorModalProps> = ({
  settings,
  onClose,
  onAddToNewBill,
}) => {
  const printQuoteRef = useRef<HTMLDivElement | null>(null);
  const todayIso = getTodayIST();

  const [customerName, setCustomerName] = useState('');
  const [customerMobile, setCustomerMobile] = useState('');
  const [itemName, setItemName] = useState('Gold Ring / Chain');
  const [metalCategory, setMetalCategory] = useState<MetalCategory>('Gold 22K');
  const [customMetalName, setCustomMetalName] = useState('');
  const [netWeight, setNetWeight] = useState('5.000');
  const [metalRate, setMetalRate] = useState(String(settings.defaultGold22kRate || 0));
  const [makingValue, setMakingValue] = useState('12');
  const [makingUnit, setMakingUnit] = useState<MakingChargeUnit>('%');
  const [stoneValue, setStoneValue] = useState('0');
  const [hallmarkCharge, setHallmarkCharge] = useState('45');
  const [includeGst, setIncludeGst] = useState(true);

  const handleMetalChange = (cat: MetalCategory) => {
    setMetalCategory(cat);
    const rate = getDefaultRateForCategory(cat, settings);
    setMetalRate(rate > 0 ? String(rate) : '');
    if (isSilverCategory(cat)) {
      setMakingUnit('per_gm');
      setMakingValue('20');
      setHallmarkCharge('0');
    } else if (cat === 'Diamond/Stone') {
      setMakingValue('0');
      setHallmarkCharge('0');
    } else {
      setMakingUnit('%');
      setMakingValue('12');
      setHallmarkCharge('45');
    }
  };

  const calc = useMemo(() => {
    const wt = round3(Math.max(0, Number(netWeight) || 0));
    const rate = Math.max(0, Number(metalRate) || 0);
    const metalVal = round2(wt * rate);
    const mcVal = Math.max(0, Number(makingValue) || 0);
    const makingAmt = round2(makingUnit === '%' ? (metalVal * mcVal) / 100 : wt * mcVal);
    const stVal = Math.max(0, Number(stoneValue) || 0);
    const hmVal = Math.max(0, Number(hallmarkCharge) || 0);
    const subTotal = Math.round(metalVal + makingAmt + stVal + hmVal);
    const gst = includeGst ? round2(subTotal * 0.03) : 0;
    const grandTotal = Math.round(subTotal + gst);
    return { wt, rate, metalVal, makingAmt, stVal, hmVal, subTotal, gst, grandTotal };
  }, [netWeight, metalRate, makingValue, makingUnit, stoneValue, hallmarkCharge, includeGst]);

  const metalDisplay = getMetalDisplayLabel(metalCategory, customMetalName);
  const displayItemName = itemName.trim() || `${metalDisplay} Ornament`;

  const handleCopyToBill = () => {
    const newItem = recalculateItem({
      id: `item-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      itemName: displayItemName,
      sizeNote: '',
      metalCategory,
      customMetalName: metalCategory === 'Custom Metal' ? customMetalName.trim() : undefined,
      huidCode: '',
      hsnCode: getDefaultHsnForMetal(metalCategory),
      grossWeight: calc.wt,
      stoneWeight: 0,
      stoneWeightUnit: 'gm',
      netWeight: calc.wt,
      metalRate: calc.rate,
      makingChargeValue: Math.max(0, Number(makingValue) || 0),
      makingChargeUnit: makingUnit,
      makingChargeAmount: 0,
      metalValue: 0,
      stoneValue: calc.stVal,
      hallmarkCharge: calc.hmVal,
      rowTotal: 0,
    });
    onAddToNewBill(newItem);
    onClose();
  };

  const handleShareWhatsAppQuote = () => {
    const lines: string[] = [
      `*${settings.shopName}*${settings.shopNameBn ? ` (${settings.shopNameBn})` : ''}`,
      `*PRICE ESTIMATE / QUOTATION*`,
      `Date: ${formatDateDisplay(todayIso)}`,
    ];
    if (customerName.trim()) {
      lines.push(`Prepared for: *${customerName.trim()}*`);
    }
    lines.push('---------------------------');
    lines.push(`Item: *${displayItemName}*`);
    lines.push(`Purity: *${metalDisplay}*`);
    lines.push(`Est. Net Wt: *${calc.wt.toFixed(3)} gm*`);
    lines.push(`Rate: ₹${calc.rate.toLocaleString('en-IN')}/gm`);
    lines.push(`Metal Value: ${formatINR(calc.metalVal)}`);
    lines.push(
      `Making (${makingValue || 0}${makingUnit === '%' ? '%' : ' ₹/gm'}): ${formatINR(calc.makingAmt)}`
    );
    if (calc.stVal > 0) lines.push(`Stone Value: ${formatINR(calc.stVal)}`);
    if (calc.hmVal > 0) lines.push(`BIS Hallmark / HUID: ${formatINR(calc.hmVal)}`);
    if (includeGst) {
      lines.push(`GST (3% — CGST 1.5% + SGST 1.5%): ${formatINR(calc.gst)}`);
    }
    lines.push('---------------------------');
    lines.push(`*ESTIMATED TOTAL: ${formatINR(calc.grandTotal, false)}*`);
    lines.push(
      `_Note: Price estimate valid for today's bullion rate only. Not a tax invoice._`
    );
    if (settings.address) {
      lines.push(`Showroom: ${settings.address}`);
    }
    if (settings.phone) {
      lines.push(`Contact: ${settings.phone}`);
    }

    const encoded = encodeURIComponent(lines.join('\n'));
    const cleanPhone = sanitizeIndianMobile(customerMobile);
    const waUrl = cleanPhone
      ? `https://wa.me/91${cleanPhone}?text=${encoded}`
      : `https://wa.me/?text=${encoded}`;

    openExternalSafely(waUrl);
  };

  const handlePrintEstimate = () => {
    printElementInPlace(printQuoteRef.current, {
      title: `Price_Estimate_${displayItemName.replace(/[^a-zA-Z0-9_-]/g, '_')}`,
      pageSize: 'A5',
      marginMm: 6,
    });
  };

  return (
    <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-[#0B132B]/75 p-3 sm:p-4 backdrop-blur-xs">
      <div className="flex max-h-[92dvh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-[#D4AF37]/70 bg-white shadow-2xl">
        <div className="flex shrink-0 items-center justify-between border-b border-[#D4AF37]/40 bg-[#0B132B] px-5 py-4 text-white">
          <div className="flex items-center gap-2.5">
            <Calculator className="h-5 w-5 text-[#D4AF37]" />
            <div>
              <h3 className="font-display text-lg font-bold text-[#F5E6C4]">
                Quick Price Estimator &amp; Quote Card
              </h3>
              <p className="text-xs text-[#C7CDD8]">
                Instant quote across 22K, 18K, 14K, 9K, Silver &amp; 925 · Share or Print without saving a bill
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[#F5E6C4]/80 hover:bg-white/10 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {/* Optional Customer Details for Branded Quote */}
          <div className="grid grid-cols-1 gap-2.5 rounded-xl border border-[#E8DFD1] bg-[#FAF7F2]/70 p-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-[#5C5346]">
                Customer Name (Optional for Quote)
              </label>
              <input
                type="text"
                placeholder="e.g. Ananya Sen"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                className="h-9 w-full rounded-lg border border-[#E8DFD1] bg-white px-2.5 text-xs font-medium text-[#0B132B] focus:border-[#D4AF37] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-[#5C5346]">
                WhatsApp Mobile (Optional)
              </label>
              <input
                type="tel"
                placeholder="10-digit WhatsApp no."
                value={customerMobile}
                onChange={(e) => setCustomerMobile(e.target.value)}
                className="h-9 w-full rounded-lg border border-[#E8DFD1] bg-white px-2.5 font-mono text-xs text-[#0B132B] focus:border-[#D4AF37] focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                Item Description
              </label>
              <input
                type="text"
                value={itemName}
                onChange={(e) => setItemName(e.target.value)}
                className="h-10 w-full rounded-lg border border-[#E8DFD1] px-3 text-sm font-medium text-[#0B132B] focus:border-[#D4AF37] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                Metal &amp; Purity
              </label>
              <select
                value={metalCategory}
                onChange={(e) => handleMetalChange(e.target.value as MetalCategory)}
                className="h-10 w-full rounded-lg border border-[#E8DFD1] bg-white px-3 text-sm font-semibold text-[#0B132B] focus:border-[#D4AF37] focus:outline-none"
              >
                {ALL_METAL_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            {metalCategory === 'Custom Metal' && (
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                  Custom Metal Name
                </label>
                <input
                  type="text"
                  placeholder="e.g. Platinum 950 / Rose Gold 14K"
                  value={customMetalName}
                  onChange={(e) => setCustomMetalName(e.target.value)}
                  className="h-10 w-full rounded-lg border border-[#E8DFD1] px-3 text-sm font-medium text-[#0B132B] focus:border-[#D4AF37] focus:outline-none"
                />
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                Net Weight (gm)
              </label>
              <input
                type="number"
                step="0.001"
                min="0"
                value={netWeight}
                onChange={(e) => setNetWeight(e.target.value)}
                className="h-10 w-full rounded-lg border border-[#E8DFD1] px-3 font-mono text-sm font-bold text-[#0B132B] tabular-nums focus:border-[#D4AF37] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                Rate (₹/gm)
              </label>
              <input
                type="number"
                step="any"
                min="0"
                value={metalRate}
                onChange={(e) => setMetalRate(e.target.value)}
                className="h-10 w-full rounded-lg border border-[#E8DFD1] px-3 font-mono text-sm font-bold text-[#785106] tabular-nums focus:border-[#D4AF37] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                Making Charge
              </label>
              <div className="flex">
                <input
                  type="number"
                  step="any"
                  min="0"
                  value={makingValue}
                  onChange={(e) => setMakingValue(e.target.value)}
                  className="h-10 w-full rounded-l-lg border border-[#E8DFD1] px-3 font-mono text-sm font-semibold tabular-nums focus:border-[#D4AF37] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setMakingUnit((u) => (u === '%' ? 'per_gm' : '%'))}
                  className="h-10 min-w-[54px] rounded-r-lg border border-l-0 border-[#E8DFD1] bg-[#FAF7F2] px-2.5 text-xs font-bold text-[#0B132B] hover:bg-[#FEF9EC]"
                >
                  {makingUnit === '%' ? '%' : '₹/gm'}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                  Stone Value (₹)
                </label>
                <input
                  type="number"
                  step="any"
                  min="0"
                  value={stoneValue}
                  onChange={(e) => setStoneValue(e.target.value)}
                  className="h-10 w-full rounded-lg border border-[#E8DFD1] px-2.5 font-mono text-sm tabular-nums focus:border-[#D4AF37] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                  HUID Chg (₹)
                </label>
                <input
                  type="number"
                  step="any"
                  min="0"
                  value={hallmarkCharge}
                  onChange={(e) => setHallmarkCharge(e.target.value)}
                  className="h-10 w-full rounded-lg border border-[#E8DFD1] px-2.5 font-mono text-sm tabular-nums focus:border-[#D4AF37] focus:outline-none"
                />
              </div>
            </div>
          </div>

          <label className="flex cursor-pointer items-center justify-between rounded-xl border border-[#E8DFD1] bg-[#FAF7F2] px-4 py-2.5">
            <span className="text-xs font-bold text-[#0B132B]">
              Include GST (3% — 1.5% CGST + 1.5% SGST)
            </span>
            <input
              type="checkbox"
              checked={includeGst}
              onChange={(e) => setIncludeGst(e.target.checked)}
              className="h-4 w-4 accent-[#B8860B]"
            />
          </label>

          {/* Breakdown Result */}
          <div className="rounded-xl border border-[#D4AF37]/60 bg-[#0B132B] p-4 text-white">
            <div className="grid grid-cols-2 gap-y-1.5 text-xs text-slate-300">
              <span>
                Metal Value ({calc.wt.toFixed(3)}g × ₹{calc.rate.toLocaleString('en-IN')})
              </span>
              <span className="text-right font-mono font-semibold text-white tabular-nums">
                {formatINR(calc.metalVal)}
              </span>
              <span>Making Charges</span>
              <span className="text-right font-mono font-semibold text-white tabular-nums">
                {formatINR(calc.makingAmt)}
              </span>
              {(calc.stVal > 0 || calc.hmVal > 0) && (
                <>
                  <span>Stone + Hallmark</span>
                  <span className="text-right font-mono font-semibold text-white tabular-nums">
                    {formatINR(calc.stVal + calc.hmVal)}
                  </span>
                </>
              )}
              {includeGst && (
                <>
                  <span>GST (3%)</span>
                  <span className="text-right font-mono font-semibold text-[#F5E6C4] tabular-nums">
                    {formatINR(calc.gst)}
                  </span>
                </>
              )}
            </div>
            <div className="mt-3 flex items-baseline justify-between border-t border-[#D4AF37]/30 pt-2.5">
              <span className="text-xs font-bold tracking-wider text-[#F5E6C4]">
                ESTIMATED TOTAL
              </span>
              <span className="font-mono text-2xl font-extrabold text-[#D4AF37] tabular-nums">
                {formatINR(calc.grandTotal, false)}
              </span>
            </div>
          </div>

          {/* Branded Printable Estimate Slip (off-screen source for printElementInPlace — never saves a fake bill) */}
          <div className="hidden" aria-hidden="true">
            <div
              id="quick-estimate-print-area"
              ref={printQuoteRef}
              className="rounded-lg border-2 border-[#B8860B] bg-white p-5 text-[#0B132B]"
            >
              <div className="flex items-start justify-between gap-3 border-b-2 border-[#0B132B] pb-3">
                <div>
                  <div className="text-[10px] font-extrabold uppercase tracking-widest text-[#8C6209]">
                    ROUGH ESTIMATE / QUOTATION (NOT A BILL)
                  </div>
                  <div className="font-display text-2xl font-bold text-[#0B132B]">
                    {settings.shopName}
                  </div>
                  {settings.shopNameBn && (
                    <div className="text-xs font-semibold text-[#4A433B]">{settings.shopNameBn}</div>
                  )}
                  {settings.address && (
                    <div className="mt-0.5 text-[10px] text-[#5C5346]">{settings.address}</div>
                  )}
                  {settings.phone && (
                    <div className="text-[10px] font-semibold text-[#5C5346]">
                      Phone / WhatsApp: {settings.phone}
                    </div>
                  )}
                </div>
                <div className="text-right font-mono text-xs">
                  <div className="font-bold">Date: {formatDateDisplay(todayIso)}</div>
                  {customerName.trim() && (
                    <div className="mt-1 font-sans font-bold text-[#0B132B]">
                      For: {customerName.trim()}
                    </div>
                  )}
                  {customerMobile.trim() && (
                    <div className="text-[11px] text-[#5C5346]">{customerMobile.trim()}</div>
                  )}
                </div>
              </div>

              <table className="mt-3 w-full border-collapse border border-[#D6C7B2] text-xs">
                <tbody>
                  <tr className="border-b border-[#E8DFD1]">
                    <td className="px-3 py-2 font-semibold text-[#5C5346]">Item &amp; Purity</td>
                    <td className="px-3 py-2 text-right font-bold text-[#0B132B]">
                      {displayItemName} ({metalDisplay})
                    </td>
                  </tr>
                  <tr className="border-b border-[#E8DFD1]">
                    <td className="px-3 py-2 font-semibold text-[#5C5346]">
                      Estimated Net Weight × Rate
                    </td>
                    <td className="px-3 py-2 text-right font-mono font-bold tabular-nums">
                      {calc.wt.toFixed(3)} g × ₹{calc.rate.toLocaleString('en-IN')}/g ={' '}
                      {formatINR(calc.metalVal)}
                    </td>
                  </tr>
                  <tr className="border-b border-[#E8DFD1]">
                    <td className="px-3 py-2 font-semibold text-[#5C5346]">
                      Making Charges ({makingValue || 0}
                      {makingUnit === '%' ? '%' : ' ₹/gm'})
                    </td>
                    <td className="px-3 py-2 text-right font-mono font-bold tabular-nums">
                      {formatINR(calc.makingAmt)}
                    </td>
                  </tr>
                  {(calc.stVal > 0 || calc.hmVal > 0) && (
                    <tr className="border-b border-[#E8DFD1]">
                      <td className="px-3 py-2 font-semibold text-[#5C5346]">
                        Stone &amp; BIS Hallmark
                      </td>
                      <td className="px-3 py-2 text-right font-mono font-bold tabular-nums">
                        {formatINR(calc.stVal + calc.hmVal)}
                      </td>
                    </tr>
                  )}
                  {includeGst && (
                    <tr className="border-b border-[#E8DFD1]">
                      <td className="px-3 py-2 font-semibold text-[#5C5346]">
                        GST (3% — CGST 1.5% + SGST 1.5%)
                      </td>
                      <td className="px-3 py-2 text-right font-mono font-bold tabular-nums">
                        {formatINR(calc.gst)}
                      </td>
                    </tr>
                  )}
                  <tr className="bg-[#FAF7F2]">
                    <td className="px-3 py-2.5 text-sm font-extrabold text-[#0B132B]">
                      ESTIMATED PAYABLE TOTAL
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-lg font-extrabold text-[#785106] tabular-nums">
                      {formatINR(calc.grandTotal, false)}
                    </td>
                  </tr>
                </tbody>
              </table>

              <p className="mt-3 text-[10px] italic text-[#5C5346]">
                * This is a counter quotation valid for today&apos;s gold/silver rate only and is not a final tax invoice or receipt.
              </p>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleShareWhatsAppQuote}
                className="inline-flex h-10 items-center gap-1.5 rounded-[10px] bg-emerald-700 px-3.5 text-xs font-bold text-white hover:bg-emerald-800"
              >
                <MessageCircle className="h-4 w-4" />
                Share Quote (WhatsApp)
              </button>
              <button
                type="button"
                onClick={handlePrintEstimate}
                className="btn-navy inline-flex h-10 items-center gap-1.5 px-3.5 text-xs font-bold"
              >
                <Printer className="h-4 w-4 text-[#D4AF37]" />
                Print Estimate
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopyToBill}
                className="btn-gold inline-flex h-10 items-center gap-1.5 rounded-lg px-4 text-xs font-bold"
              >
                <Plus className="h-4 w-4" />
                Add to New Bill
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
