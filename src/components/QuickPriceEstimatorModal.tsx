import React, { useMemo, useState } from 'react';
import { Calculator, Plus, X } from 'lucide-react';
import { BillItem, MakingChargeUnit, MetalCategory, ShopSettings } from '../types';
import {
  ALL_METAL_CATEGORIES,
  formatINR,
  getDefaultRateForCategory,
  getMetalDisplayLabel,
  isSilverCategory,
  recalculateItem,
  round2,
  round3,
} from '../utils/calculations';

interface QuickPriceEstimatorModalProps {
  settings: ShopSettings;
  onClose: () => void;
  onAddToNewBill: (item: BillItem) => void;
}

export const QuickPriceEstimatorModal: React.FC<QuickPriceEstimatorModalProps> = ({
  settings,
  onClose,
  onAddToNewBill,
}) => {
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

  const handleCopyToBill = () => {
    const newItem = recalculateItem({
      id: `item-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      itemName: itemName.trim() || `${getMetalDisplayLabel(metalCategory, customMetalName)} Item`,
      sizeNote: '',
      metalCategory,
      customMetalName: metalCategory === 'Custom Metal' ? customMetalName.trim() : undefined,
      huidCode: '',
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

  return (
    <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-[#0B132B]/75 p-3 sm:p-4 backdrop-blur-xs">
      <div className="flex max-h-[92dvh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-[#D4AF37]/70 bg-white shadow-2xl">
        <div className="flex shrink-0 items-center justify-between border-b border-[#D4AF37]/40 bg-[#0B132B] px-5 py-4 text-white">
          <div className="flex items-center gap-2.5">
            <Calculator className="h-5 w-5 text-[#D4AF37]" />
            <div>
              <h3 className="font-display text-lg font-bold text-[#F5E6C4]">
                Quick Price Estimator
              </h3>
              <p className="text-xs text-[#C7CDD8]">
                Instant counter quote across 22K, 18K, 14K, 9K, Silver &amp; 925 Sterling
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
            <span className="text-xs font-bold text-[#0B132B]">Include GST (3% — 1.5% CGST + 1.5% SGST)</span>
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
              <span>Metal Value ({calc.wt.toFixed(3)}g × ₹{calc.rate.toLocaleString('en-IN')})</span>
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

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-10 items-center rounded-lg border border-[#E8DFD1] bg-white px-4 text-xs font-bold text-[#4A433B] hover:bg-[#FAF7F2]"
            >
              Close
            </button>
            <button
              type="button"
              onClick={handleCopyToBill}
              className="btn-gold inline-flex h-10 items-center gap-1.5 rounded-lg px-5 text-xs font-bold"
            >
              <Plus className="h-4 w-4" />
              Add Item to New Bill
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
