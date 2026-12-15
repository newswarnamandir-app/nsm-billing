import React, { useState } from 'react';
import { Check, Ruler, X } from 'lucide-react';
import { BillItem } from '../types';

interface SizeChartModalProps {
  items: BillItem[];
  initialItemIndex?: number;
  onInsertSize: (itemIndex: number, sizeLabel: string) => void;
  onClose: () => void;
}

const STANDARD_BANGLE_SIZES = [
  { size: '2.2', diameterMm: '54.0 mm', circumferenceMm: '169.6 mm', fit: '2-2 Anna · Extra Small / Petite' },
  { size: '2.4', diameterMm: '57.2 mm', circumferenceMm: '179.7 mm', fit: '2-4 Anna · Small / Regular' },
  { size: '2.6', diameterMm: '60.3 mm', circumferenceMm: '189.4 mm', fit: '2-6 Anna · Medium (Most Common)' },
  { size: '2.8', diameterMm: '63.5 mm', circumferenceMm: '199.5 mm', fit: '2-8 Anna · Large' },
  { size: '2.10', diameterMm: '66.7 mm', circumferenceMm: '209.5 mm', fit: '2-10 Anna · Extra Large' },
  { size: '2.12', diameterMm: '69.9 mm', circumferenceMm: '219.6 mm', fit: '2-12 Anna · Broad Wrist' },
];

const BABY_BANGLE_SIZES = [
  { size: '1.4', diameterMm: '31.8 mm', circumferenceMm: '99.9 mm', fit: 'Newborn · 0–6 Months' },
  { size: '1.6', diameterMm: '38.1 mm', circumferenceMm: '119.7 mm', fit: 'Infant · 6–18 Months' },
  { size: '1.8', diameterMm: '44.5 mm', circumferenceMm: '139.8 mm', fit: 'Toddler · 1.5–4 Years' },
  { size: '1.10', diameterMm: '50.8 mm', circumferenceMm: '159.6 mm', fit: 'Child · 4–8 Years' },
];

const INDIAN_RING_SIZES = [
  { size: '6', diameterMm: '14.6 mm', circumferenceMm: '45.9 mm' },
  { size: '7', diameterMm: '14.9 mm', circumferenceMm: '46.8 mm' },
  { size: '8', diameterMm: '15.3 mm', circumferenceMm: '48.1 mm' },
  { size: '9', diameterMm: '15.6 mm', circumferenceMm: '49.0 mm' },
  { size: '10', diameterMm: '15.9 mm', circumferenceMm: '50.0 mm' },
  { size: '11', diameterMm: '16.2 mm', circumferenceMm: '50.9 mm' },
  { size: '12', diameterMm: '16.5 mm', circumferenceMm: '51.8 mm' },
  { size: '13', diameterMm: '16.9 mm', circumferenceMm: '53.1 mm' },
  { size: '14', diameterMm: '17.2 mm', circumferenceMm: '54.0 mm' },
  { size: '15', diameterMm: '17.5 mm', circumferenceMm: '55.0 mm' },
  { size: '16', diameterMm: '17.8 mm', circumferenceMm: '55.9 mm' },
  { size: '17', diameterMm: '18.1 mm', circumferenceMm: '56.9 mm' },
  { size: '18', diameterMm: '18.5 mm', circumferenceMm: '58.1 mm' },
  { size: '19', diameterMm: '18.8 mm', circumferenceMm: '59.1 mm' },
  { size: '20', diameterMm: '19.1 mm', circumferenceMm: '60.0 mm' },
  { size: '21', diameterMm: '19.4 mm', circumferenceMm: '60.9 mm' },
  { size: '22', diameterMm: '19.7 mm', circumferenceMm: '61.9 mm' },
  { size: '23', diameterMm: '20.1 mm', circumferenceMm: '63.1 mm' },
  { size: '24', diameterMm: '20.4 mm', circumferenceMm: '64.1 mm' },
  { size: '25', diameterMm: '20.7 mm', circumferenceMm: '65.0 mm' },
  { size: '26', diameterMm: '21.0 mm', circumferenceMm: '66.0 mm' },
];

export const SizeChartModal: React.FC<SizeChartModalProps> = ({
  items,
  initialItemIndex = 0,
  onInsertSize,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<'bangle' | 'ring'>('bangle');
  const [targetRowIdx, setTargetRowIdx] = useState<number>(() =>
    Math.min(Math.max(0, initialItemIndex), Math.max(0, items.length - 1))
  );

  const handleSelect = (label: string) => {
    onInsertSize(targetRowIdx, label);
    onClose();
  };

  return (
    <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-[#0B132B]/75 p-4 backdrop-blur-xs">
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-[#D4AF37]/60 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#D4AF37]/40 bg-[#0B132B] px-5 py-4 text-white">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#D4AF37]/50 bg-[#121D3D]">
              <Ruler className="h-4 w-4 text-[#D4AF37]" />
            </div>
            <div>
              <h3 className="font-display text-lg font-bold text-[#F5E6C4]">
                Indian Jewellery Size Reference Chart
              </h3>
              <p className="text-xs text-[#C7CDD8]">
                Click any size row to insert directly into the item&apos;s Size / Design Note
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Size Chart"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[#F5E6C4]/80 transition-colors hover:bg-white/10 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Target Row & Tabs Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E8DFD1] bg-[#FAF7F2] px-5 py-3">
          <div className="inline-flex rounded-lg border border-[#E8DFD1] bg-white p-1">
            <button
              type="button"
              onClick={() => setActiveTab('bangle')}
              className={`rounded-md px-3.5 py-1.5 text-xs font-bold transition-colors ${
                activeTab === 'bangle'
                  ? 'bg-[#0B132B] text-[#F5E6C4]'
                  : 'text-[#5C5346] hover:text-[#0B132B]'
              }`}
            >
              Indian Bangle Sizes
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('ring')}
              className={`rounded-md px-3.5 py-1.5 text-xs font-bold transition-colors ${
                activeTab === 'ring'
                  ? 'bg-[#0B132B] text-[#F5E6C4]'
                  : 'text-[#5C5346] hover:text-[#0B132B]'
              }`}
            >
              Indian Ring Sizes (6–26)
            </button>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-[#5C5346]">Insert into Item:</span>
            <select
              value={targetRowIdx}
              onChange={(e) => setTargetRowIdx(Number(e.target.value))}
              className="h-9 rounded-lg border border-[#E8DFD1] bg-white px-2.5 text-xs font-bold text-[#0B132B] focus:border-[#D4AF37] focus:outline-none"
            >
              {items.map((it, idx) => (
                <option key={it.id} value={idx}>
                  #{idx + 1} {it.itemName ? `· ${it.itemName}` : '(Blank Item)'}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Size Tables */}
        <div className="flex-1 overflow-y-auto p-5">
          {activeTab === 'bangle' ? (
            <div className="space-y-6">
              <div>
                <h4 className="mb-2.5 font-display text-sm font-bold uppercase tracking-wider text-[#785106]">
                  Standard Adult Bangle / Bala / Chur Sizes
                </h4>
                <div className="overflow-hidden rounded-xl border border-[#E8DFD1]">
                  <table className="w-full border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b border-[#D4AF37]/40 bg-[#0B132B] text-xs font-bold text-[#F5E6C4]">
                        <th className="py-2.5 pl-4 pr-3">Indian Size</th>
                        <th className="px-3 py-2.5">Inner Diameter</th>
                        <th className="px-3 py-2.5">Circumference</th>
                        <th className="px-3 py-2.5">Fit Guide</th>
                        <th className="py-2.5 pl-3 pr-4 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E8DFD1]">
                      {STANDARD_BANGLE_SIZES.map((row) => {
                        const cleanDia = row.diameterMm.replace(/\s+/g, '');
                        const label = `Bangle Size: ${row.size} (${cleanDia})`;
                        return (
                          <tr
                            key={row.size}
                            onClick={() => handleSelect(label)}
                            className="cursor-pointer transition-colors hover:bg-[#FEF9EC]"
                          >
                            <td className="py-2.5 pl-4 pr-3 font-mono text-sm font-extrabold text-[#B8860B]">
                              {row.size}
                            </td>
                            <td className="px-3 py-2.5 font-mono text-xs font-bold text-[#0B132B]">
                              {row.diameterMm}
                            </td>
                            <td className="px-3 py-2.5 font-mono text-xs text-[#5C5346]">
                              {row.circumferenceMm}
                            </td>
                            <td className="px-3 py-2.5 text-xs text-[#4A433B]">{row.fit}</td>
                            <td className="py-2.5 pl-3 pr-4 text-right">
                              <span className="inline-flex items-center gap-1 rounded-md border border-[#D4AF37]/60 bg-[#FEF9EC] px-2.5 py-1 text-[11px] font-bold text-[#785106]">
                                <Check className="h-3 w-3" />
                                Insert
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              <div>
                <h4 className="mb-2.5 font-display text-sm font-bold uppercase tracking-wider text-[#785106]">
                  Baby Gold &amp; Silver Bangle Sizes
                </h4>
                <div className="overflow-hidden rounded-xl border border-[#E8DFD1]">
                  <table className="w-full border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b border-[#D4AF37]/40 bg-[#0B132B] text-xs font-bold text-[#F5E6C4]">
                        <th className="py-2.5 pl-4 pr-3">Baby Size</th>
                        <th className="px-3 py-2.5">Inner Diameter</th>
                        <th className="px-3 py-2.5">Circumference</th>
                        <th className="px-3 py-2.5">Age Reference</th>
                        <th className="py-2.5 pl-3 pr-4 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E8DFD1]">
                      {BABY_BANGLE_SIZES.map((row) => {
                        const cleanDia = row.diameterMm.replace(/\s+/g, '');
                        const label = `Baby Bangle Size: ${row.size} (${cleanDia})`;
                        return (
                          <tr
                            key={row.size}
                            onClick={() => handleSelect(label)}
                            className="cursor-pointer transition-colors hover:bg-[#FEF9EC]"
                          >
                            <td className="py-2.5 pl-4 pr-3 font-mono text-sm font-extrabold text-[#B8860B]">
                              {row.size}
                            </td>
                            <td className="px-3 py-2.5 font-mono text-xs font-bold text-[#0B132B]">
                              {row.diameterMm}
                            </td>
                            <td className="px-3 py-2.5 font-mono text-xs text-[#5C5346]">
                              {row.circumferenceMm}
                            </td>
                            <td className="px-3 py-2.5 text-xs text-[#4A433B]">{row.fit}</td>
                            <td className="py-2.5 pl-3 pr-4 text-right">
                              <span className="inline-flex items-center gap-1 rounded-md border border-[#D4AF37]/60 bg-[#FEF9EC] px-2.5 py-1 text-[11px] font-bold text-[#785106]">
                                <Check className="h-3 w-3" />
                                Insert
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          ) : (
            <div>
              <h4 className="mb-2.5 font-display text-sm font-bold uppercase tracking-wider text-[#785106]">
                Indian Ring Sizes (6 to 26)
              </h4>
              <div className="overflow-hidden rounded-xl border border-[#E8DFD1]">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-[#D4AF37]/40 bg-[#0B132B] text-xs font-bold text-[#F5E6C4]">
                      <th className="py-2.5 pl-4 pr-3">Ring Size</th>
                      <th className="px-3 py-2.5">Inner Diameter (mm)</th>
                      <th className="px-3 py-2.5">Circumference (mm)</th>
                      <th className="py-2.5 pl-3 pr-4 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E8DFD1]">
                    {INDIAN_RING_SIZES.map((row) => {
                      const cleanDia = row.diameterMm.replace(/\s+/g, '');
                      const label = `Ring Size: ${row.size} (${cleanDia})`;
                      return (
                        <tr
                          key={row.size}
                          onClick={() => handleSelect(label)}
                          className="cursor-pointer transition-colors hover:bg-[#FEF9EC]"
                        >
                          <td className="py-2 pl-4 pr-3 font-mono text-sm font-extrabold text-[#B8860B]">
                            Size {row.size}
                          </td>
                          <td className="px-3 py-2 font-mono text-xs font-bold text-[#0B132B]">
                            {row.diameterMm}
                          </td>
                          <td className="px-3 py-2 font-mono text-xs text-[#5C5346]">
                            {row.circumferenceMm}
                          </td>
                          <td className="py-2 pl-3 pr-4 text-right">
                            <span className="inline-flex items-center gap-1 rounded-md border border-[#D4AF37]/60 bg-[#FEF9EC] px-2.5 py-1 text-[11px] font-bold text-[#785106]">
                              <Check className="h-3 w-3" />
                              Insert
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
