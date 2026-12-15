import React, { useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Hammer,
  MessageCircle,
  Printer,
  ShieldCheck,
  X,
} from 'lucide-react';
import { Invoice, KarigorEntry, ShopSettings } from '../types';
import {
  formatDateDisplay,
  getMetalDisplayLabel,
  getPurityPercentForMetalLabel,
  getTodayIST,
  round2,
  round3,
  sanitizeIndianMobile,
} from '../utils/calculations';
import { printElementInPlace } from '../utils/printHelper';

interface KarigorJobSlipModalProps {
  order: Invoice;
  settings: ShopSettings;
  knownKarigors: string[];
  onSaveKarigorEntry: (entry: KarigorEntry) => Promise<void>;
  onLinkKarigorToOrder?: (karigorName: string, karigorJobId: string) => void;
  onClose: () => void;
  onNotify?: (text: string, tone?: 'success' | 'info' | 'error') => void;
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

export const KarigorJobSlipModal: React.FC<KarigorJobSlipModalProps> = ({
  order,
  settings,
  knownKarigors,
  onSaveKarigorEntry,
  onLinkKarigorToOrder,
  onClose,
  onNotify,
}) => {
  const slipRef = useRef<HTMLDivElement | null>(null);
  const todayIso = getTodayIST();

  const validItems = useMemo(
    () =>
      (order.items || []).filter(
        (it) =>
          (it.itemName || '').trim() ||
          (Number(it.netWeight) || 0) > 0 ||
          (Number(it.grossWeight) || 0) > 0
      ),
    [order.items]
  );

  const primaryMetal = useMemo(() => {
    const first = validItems[0];
    if (!first) return 'Gold 22K';
    return getMetalDisplayLabel(first.metalCategory, first.customMetalName);
  }, [validItems]);

  const totalTargetNetWt = useMemo(
    () => round3(validItems.reduce((sum, it) => sum + (Number(it.netWeight) || 0), 0)),
    [validItems]
  );

  const combinedSizeNotes = useMemo(() => {
    const itemSizes = validItems
      .map((it) => (it.sizeNote || '').trim())
      .filter(Boolean);
    if (order.orderDesignNote?.trim()) {
      itemSizes.push(order.orderDesignNote.trim());
    }
    return Array.from(new Set(itemSizes)).join(' · ');
  }, [validItems, order.orderDesignNote]);

  const [karigorName, setKarigorName] = useState(order.karigorName || knownKarigors[0] || '');
  const [karigorMobile, setKarigorMobile] = useState('');
  const [goldIssuedGm, setGoldIssuedGm] = useState(
    totalTargetNetWt > 0 ? totalTargetNetWt.toFixed(3) : ''
  );
  const [purityPercent, setPurityPercent] = useState(
    String(getPurityPercentForMetalLabel(primaryMetal))
  );
  const [majuriAmount, setMajuriAmount] = useState('');
  const [workshopNote, setWorkshopNote] = useState(order.orderDesignNote || '');
  const [saving, setSaving] = useState(false);
  const [savedJobId, setSavedJobId] = useState<string | null>(order.karigorJobId || null);

  const parsedIssued = Math.max(0, round3(parseFloat(goldIssuedGm) || 0));
  const parsedPurity = Math.min(100, Math.max(0, parseFloat(purityPercent) || 91.6));
  const fineGoldIssued = round3((parsedIssued * parsedPurity) / 100);
  const parsedMajuri = Math.max(0, round2(parseFloat(majuriAmount) || 0));

  const persistJobToLedger = async (): Promise<KarigorEntry | null> => {
    const cleanName = karigorName.trim();
    if (!cleanName) {
      onNotify?.('Please enter or select a Karigor Name first.', 'error');
      return null;
    }

    setSaving(true);
    try {
      const nowIso = new Date().toISOString();
      const jobId =
        savedJobId || `kar-ord-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
      const itemNamesSummary =
        validItems
          .map((it) => it.itemName?.trim())
          .filter(Boolean)
          .join(', ') || 'Custom Ornament';
      const entry: KarigorEntry = {
        id: jobId,
        date: todayIso,
        karigorName: cleanName,
        orderRef: `${order.invoiceNumber} · ${itemNamesSummary}`.slice(0, 90),
        metal: primaryMetal,
        goldIssuedGm: parsedIssued,
        ornamentReceivedGm: 0,
        wastageLossGm: 0,
        purityPercent: parsedPurity,
        fineGoldIssuedGm: fineGoldIssued,
        fineGoldReceivedGm: 0,
        approvedWastageFineGm: 0,
        majuriAmount: parsedMajuri,
        majuriPaid: 0,
        designPhotoBase64: order.designPhotoBase64 || undefined,
        deliveryDate: order.expectedDeliveryDate || undefined,
        sizeNote: combinedSizeNotes || undefined,
        status: 'IN_PROGRESS',
        note: [
          workshopNote.trim(),
          order.expectedDeliveryDate
            ? `Delivery: ${formatDateDisplay(order.expectedDeliveryDate)}`
            : '',
          combinedSizeNotes ? `Size: ${combinedSizeNotes}` : '',
        ]
          .filter(Boolean)
          .join(' | '),
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      await onSaveKarigorEntry(entry);
      setSavedJobId(jobId);
      onLinkKarigorToOrder?.(cleanName, jobId);
      return entry;
    } finally {
      setSaving(false);
    }
  };

  const handleSaveOnly = async () => {
    const saved = await persistJobToLedger();
    if (saved) {
      onNotify?.(
        `Logged job ${order.invoiceNumber} to ${saved.karigorName} in Karigor Ledger.`,
        'success'
      );
    }
  };

  const handlePrintSlip = async () => {
    if (karigorName.trim() && !savedJobId) {
      await persistJobToLedger();
    }
    printElementInPlace(slipRef.current, {
      title: `Karigor_Job_Slip_${order.invoiceNumber}`,
      pageSize: 'A5',
      marginMm: 6,
    });
  };

  const handleShareWhatsApp = async () => {
    if (karigorName.trim() && !savedJobId) {
      await persistJobToLedger();
    }

    // Privacy-first Karigor Slip: strictly EXCLUDES customer mobile & selling price
    const lines: string[] = [
      `*KARIGOR JOB SLIP — ${settings.shopName}*`,
      `Order Ref: *${order.invoiceNumber}*`,
      `Date: ${formatDateDisplay(order.date)}`,
    ];
    if (order.expectedDeliveryDate) {
      lines.push(`*Delivery Due:* ${formatDateDisplay(order.expectedDeliveryDate)}`);
    }
    if (karigorName.trim()) {
      lines.push(`Karigor: *${karigorName.trim()}*`);
    }
    lines.push('---------------------------');
    validItems.forEach((it, idx) => {
      const metalLbl = getMetalDisplayLabel(it.metalCategory, it.customMetalName);
      const sizeStr = it.sizeNote?.trim() ? ` | Size: ${it.sizeNote.trim()}` : '';
      lines.push(
        `${idx + 1}. *${it.itemName || 'Ornament'}* (${metalLbl}) — Target Net Wt: *${round3(
          it.netWeight || 0
        ).toFixed(3)}g*${sizeStr}`
      );
    });
    lines.push('---------------------------');
    if (parsedIssued > 0) {
      lines.push(
        `Metal Issued: *${parsedIssued.toFixed(3)}g* @ ${parsedPurity}% (Fine: ${fineGoldIssued.toFixed(
          3
        )}g)`
      );
    }
    if (workshopNote.trim()) {
      lines.push(`Design / Size Notes: ${workshopNote.trim()}`);
    }
    if (order.designPhotoBase64) {
      lines.push(`(Reference design photo attached at counter / print slip)`);
    }

    const encoded = encodeURIComponent(lines.join('\n'));
    const cleanPhone = sanitizeIndianMobile(karigorMobile);
    const waUrl = cleanPhone
      ? `https://wa.me/91${cleanPhone}?text=${encoded}`
      : `https://wa.me/?text=${encoded}`;

    openExternalSafely(waUrl);
    onNotify?.(
      'Opened WhatsApp Karigor Job Slip (customer mobile & price hidden).',
      'info'
    );
  };

  return (
    <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-[#0B132B]/80 p-3 sm:p-4 backdrop-blur-xs">
      <div className="flex max-h-[94dvh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-[#D4AF37]/70 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-[#D4AF37]/40 bg-[#0B132B] px-5 py-4 text-white">
          <div className="flex items-center gap-2.5">
            <Hammer className="h-5 w-5 text-[#D4AF37]" />
            <div>
              <h3 className="font-display text-lg font-bold text-[#F5E6C4]">
                Send to Karigor · Workshop Job Slip
              </h3>
              <p className="text-xs text-[#C7CDD8]">
                Auto-hides customer mobile &amp; selling price · Logs directly to Karigor Ledger
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-white/80 hover:bg-white/10"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {/* Privacy Assurance Strip */}
          <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2 text-xs font-semibold text-emerald-900">
            <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-700" />
            <span>
              Privacy Protected: Customer phone number, address &amp; selling price are strictly omitted from this Job Slip.
            </span>
          </div>

          {/* Karigor Assignment Controls */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                Karigor Name *
              </label>
              <input
                type="text"
                list="karigor-job-names-list"
                placeholder="e.g. Tapas Karmakar"
                value={karigorName}
                onChange={(e) => setKarigorName(e.target.value)}
                className="h-10 w-full rounded-lg border border-[#D6C7B2] px-3 text-sm font-semibold text-[#0B132B] focus:border-[#B8860B] focus:outline-none"
              />
              <datalist id="karigor-job-names-list">
                {knownKarigors.map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                Karigor WhatsApp (Optional)
              </label>
              <input
                type="tel"
                placeholder="10-digit WhatsApp no."
                value={karigorMobile}
                onChange={(e) => setKarigorMobile(e.target.value)}
                className="h-10 w-full rounded-lg border border-[#D6C7B2] px-3 font-mono text-sm text-[#0B132B] focus:border-[#B8860B] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                Agreed Majuri / Labour (₹)
              </label>
              <input
                type="number"
                min="0"
                step="any"
                placeholder="e.g. 1800"
                value={majuriAmount}
                onChange={(e) => setMajuriAmount(e.target.value)}
                className="h-10 w-full rounded-lg border border-[#D6C7B2] px-3 text-right font-mono text-sm font-bold text-[#0B132B] tabular-nums focus:border-[#B8860B] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                Metal Issued Now (gm)
              </label>
              <input
                type="number"
                min="0"
                step="0.001"
                placeholder="0.000"
                value={goldIssuedGm}
                onChange={(e) => setGoldIssuedGm(e.target.value)}
                className="h-10 w-full rounded-lg border border-[#D6C7B2] px-3 text-right font-mono text-sm font-bold text-[#0B132B] tabular-nums focus:border-[#B8860B] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                Issued Purity / Tunch (%)
              </label>
              <input
                type="number"
                min="0"
                max="100"
                step="0.1"
                value={purityPercent}
                onChange={(e) => setPurityPercent(e.target.value)}
                className="h-10 w-full rounded-lg border border-[#D6C7B2] px-3 text-right font-mono text-sm font-bold text-[#785106] tabular-nums focus:border-[#B8860B] focus:outline-none"
              />
            </div>

            <div className="flex flex-col justify-end">
              <div className="flex h-10 items-center justify-between rounded-lg border border-[#D4AF37]/50 bg-[#FEF9EC] px-3">
                <span className="text-[11px] font-semibold text-[#6E6354]">Fine Gold:</span>
                <span className="font-mono text-sm font-extrabold text-[#785106] tabular-nums">
                  {fineGoldIssued.toFixed(3)} g
                </span>
              </div>
            </div>

            <div className="sm:col-span-2 lg:col-span-3">
              <label className="mb-1 block text-xs font-semibold text-[#4A433B]">
                Workshop Instructions / Finishing Note
              </label>
              <input
                type="text"
                placeholder="e.g. Matte antique polish, screw back, exact bangle size 2.4..."
                value={workshopNote}
                onChange={(e) => setWorkshopNote(e.target.value)}
                className="h-10 w-full rounded-lg border border-[#D6C7B2] px-3 text-sm text-[#0B132B] focus:border-[#B8860B] focus:outline-none"
              />
            </div>
          </div>

          {/* Printable Karigor Job Slip Preview */}
          <div className="rounded-xl border-2 border-dashed border-[#D4AF37]/70 bg-[#FAF7F2]/60 p-3">
            <div
              id="karigor-job-slip-print-area"
              ref={slipRef}
              className="mx-auto rounded-lg border-2 border-[#0B132B] bg-white p-4 text-[#0B132B]"
            >
              <div className="flex items-start justify-between gap-3 border-b-2 border-[#0B132B] pb-2.5">
                <div>
                  <div className="text-[10px] font-extrabold uppercase tracking-widest text-[#8C6209]">
                    WORKSHOP JOB SLIP · KARIGOR COPY
                  </div>
                  <div className="font-display text-xl font-bold text-[#0B132B]">
                    {settings.shopName}
                  </div>
                  {settings.shopNameBn && (
                    <div className="text-xs font-semibold text-[#5C5346]">{settings.shopNameBn}</div>
                  )}
                </div>
                <div className="text-right font-mono text-xs">
                  <div className="font-extrabold text-[#0B132B]">Order: {order.invoiceNumber}</div>
                  <div className="text-[#5C5346]">Issued: {formatDateDisplay(todayIso)}</div>
                  {order.expectedDeliveryDate && (
                    <div className="mt-0.5 font-extrabold text-[#B8860B]">
                      Due: {formatDateDisplay(order.expectedDeliveryDate)}
                    </div>
                  )}
                </div>
              </div>

              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-12">
                <div className={order.designPhotoBase64 ? 'sm:col-span-8' : 'sm:col-span-12'}>
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded border border-[#E5D3B3] bg-[#FAF7F2] px-3 py-1.5 text-xs">
                    <span>
                      Karigor: <strong className="text-[#0B132B]">{karigorName.trim() || '__________________'}</strong>
                    </span>
                    <span className="font-mono font-bold text-[#785106] tabular-nums">
                      Issued: {parsedIssued.toFixed(3)}g ({parsedPurity}% · Fine {fineGoldIssued.toFixed(3)}g)
                    </span>
                  </div>

                  <table className="w-full border-collapse border border-[#0B132B]/30 text-xs">
                    <thead>
                      <tr className="bg-[#0B132B] text-white print-dark-header">
                        <th className="border border-[#0B132B]/30 px-2 py-1.5 text-left">#</th>
                        <th className="border border-[#0B132B]/30 px-2 py-1.5 text-left">
                          Ornament Description &amp; Size
                        </th>
                        <th className="border border-[#0B132B]/30 px-2 py-1.5 text-left">Purity</th>
                        <th className="border border-[#0B132B]/30 px-2 py-1.5 text-right">
                          Target Net Wt
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {validItems.map((it, idx) => (
                        <tr key={it.id || idx} className="border-t border-[#E5D3B3]">
                          <td className="border border-[#E5D3B3] px-2 py-1.5 font-mono">{idx + 1}</td>
                          <td className="border border-[#E5D3B3] px-2 py-1.5">
                            <div className="font-bold text-[#0B132B]">
                              {it.itemName || 'Custom Ornament'}
                            </div>
                            {it.sizeNote?.trim() && (
                              <div className="text-[11px] font-semibold text-[#785106]">
                                Size / Note: {it.sizeNote.trim()}
                              </div>
                            )}
                          </td>
                          <td className="border border-[#E5D3B3] px-2 py-1.5 font-semibold">
                            {getMetalDisplayLabel(it.metalCategory, it.customMetalName)}
                          </td>
                          <td className="border border-[#E5D3B3] px-2 py-1.5 text-right font-mono font-extrabold tabular-nums">
                            {round3(it.netWeight || 0).toFixed(3)} g
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>

                  {workshopNote.trim() && (
                    <div className="mt-2 rounded border border-[#E5D3B3] bg-[#FEF9EC]/60 px-2.5 py-1.5 text-xs">
                      <strong>Design / Finishing Instructions:</strong> {workshopNote.trim()}
                    </div>
                  )}
                </div>

                {order.designPhotoBase64 && (
                  <div className="flex flex-col items-center justify-center rounded-lg border border-[#D4AF37]/70 bg-[#FAF7F2] p-2 sm:col-span-4">
                    <img
                      src={order.designPhotoBase64}
                      alt="Ornament Reference Design"
                      className="max-h-40 w-full rounded object-contain"
                    />
                    <span className="mt-1 text-[10px] font-bold uppercase tracking-wider text-[#785106]">
                      Reference Design Photo
                    </span>
                  </div>
                )}
              </div>

              <div className="mt-4 flex items-end justify-between border-t border-dashed border-[#0B132B]/40 pt-3 text-[11px] text-[#5C5346]">
                <div>
                  <div>Return Gross / Net Wt: _______________ gm</div>
                </div>
                <div className="text-right">
                  <div>Karigor Signature: ___________________</div>
                </div>
              </div>
            </div>
          </div>

          {savedJobId && (
            <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              Logged to Karigor Ledger ({karigorName.trim()})
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E8DFD1] bg-[#FAF7F2] px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="btn-secondary h-10 px-4 text-xs font-bold"
          >
            Close
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={handleSaveOnly}
              className="btn-secondary inline-flex h-10 items-center gap-1.5 px-3.5 text-xs font-bold disabled:opacity-60"
            >
              <Hammer className="h-3.5 w-3.5 text-[#B8860B]" />
              {saving ? 'Logging...' : savedJobId ? 'Update Ledger' : 'Log to Karigor Ledger'}
            </button>

            <button
              type="button"
              onClick={handlePrintSlip}
              className="btn-navy inline-flex h-10 items-center gap-1.5 px-4 text-xs font-bold"
            >
              <Printer className="h-4 w-4 text-[#D4AF37]" />
              Print Job Slip
            </button>

            <button
              type="button"
              onClick={handleShareWhatsApp}
              className="inline-flex h-10 items-center gap-1.5 rounded-[10px] bg-emerald-700 px-4 text-xs font-bold text-white hover:bg-emerald-800"
            >
              <MessageCircle className="h-4 w-4" />
              Share on WhatsApp
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
