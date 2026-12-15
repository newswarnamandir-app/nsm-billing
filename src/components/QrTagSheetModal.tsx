import React, { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { Printer, QrCode, X } from 'lucide-react';
import { MetalCategory, ShopSettings, StockItem } from '../types';
import { round3 } from '../utils/calculations';
import { printElementInPlace } from '../utils/printHelper';

interface QrTagSheetModalProps {
  items: StockItem[];
  settings: ShopSettings;
  onClose: () => void;
}

function getShopInitials(settings: ShopSettings): string {
  const prefix = (settings.shopPrefix || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (prefix.length >= 2 && prefix.length <= 5) return prefix;
  const words = (settings.shopName || 'NSM').trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return words
      .slice(0, 3)
      .map((w) => w[0]?.toUpperCase() || '')
      .join('');
  }
  return (settings.shopName || 'NSM').slice(0, 3).toUpperCase();
}

function getShortPurity(metal: MetalCategory, customName?: string): string {
  switch (metal) {
    case 'Gold 22K':
      return '22K 916';
    case 'Gold 18K':
      return '18K 750';
    case 'Gold 14K':
      return '14K 585';
    case 'Gold 9K':
      return '9K 375';
    case 'Silver':
      return 'SILVER';
    case 'Sterling Silver (925)':
      return '925 SIL';
    case 'Diamond/Stone':
      return 'DIAMOND';
    case 'Custom Metal':
    default:
      return (customName || 'CUSTOM').slice(0, 8).toUpperCase();
  }
}

export const QrTagSheetModal: React.FC<QrTagSheetModalProps> = ({
  items,
  settings,
  onClose,
}) => {
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const [qrMap, setQrMap] = useState<Record<string, string>>({});
  const [density, setDensity] = useState<'standard' | 'compact'>('standard');
  const [generating, setGenerating] = useState(true);

  const initials = useMemo(() => getShopInitials(settings), [settings]);

  useEffect(() => {
    let cancelled = false;
    setGenerating(true);

    const generateAll = async () => {
      const nextMap: Record<string, string> = {};
      for (const item of items) {
        const payload = item.tagCode.trim().toUpperCase();
        try {
          nextMap[item.id] = await QRCode.toDataURL(payload, {
            errorCorrectionLevel: 'M',
            margin: 1,
            width: 140,
            color: {
              dark: '#000000',
              light: '#FFFFFF',
            },
          });
        } catch {
          nextMap[item.id] = '';
        }
      }
      if (!cancelled) {
        setQrMap(nextMap);
        setGenerating(false);
      }
    };

    void generateAll();
    return () => {
      cancelled = true;
    };
  }, [items]);

  const handlePrint = () => {
    printElementInPlace(sheetRef.current, {
      title: `QR_Jewellery_Tags_${initials}_${items.length}`,
      pageSize: 'A4',
      marginMm: 6,
      extraCss: `
        .qr-tag-grid-standard {
          display: grid !important;
          grid-template-columns: repeat(3, 1fr) !important;
          gap: 3mm !important;
        }
        .qr-tag-grid-compact {
          display: grid !important;
          grid-template-columns: repeat(4, 1fr) !important;
          gap: 2.5mm !important;
        }
        .qr-tag-card {
          break-inside: avoid !important;
          page-break-inside: avoid !important;
          border: 1px dashed #334155 !important;
        }
      `,
    });
  };

  return (
    <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-[#0B132B]/80 p-3 sm:p-4 backdrop-blur-xs">
      <div className="flex max-h-[94dvh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-[#D4AF37]/70 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-[#D4AF37]/40 bg-[#0B132B] px-5 py-4 text-white">
          <div className="flex items-center gap-2.5">
            <QrCode className="h-5 w-5 text-[#D4AF37]" />
            <div>
              <h3 className="font-display text-lg font-bold text-[#F5E6C4]">
                Printable Jewellery QR Tag Sheet ({items.length} Tag{items.length === 1 ? '' : 's'})
              </h3>
              <p className="text-xs text-[#C7CDD8]">
                A4 sticker/tag sheet · Scan directly into New Bill with any phone camera
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-lg border border-[#D4AF37]/40 bg-[#162246] p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setDensity('standard')}
                className={`rounded-md px-2.5 py-1 font-bold transition-colors ${
                  density === 'standard' ? 'bg-[#D4AF37] text-[#0B132B]' : 'text-[#F5E6C4]'
                }`}
              >
                3×7 Standard
              </button>
              <button
                type="button"
                onClick={() => setDensity('compact')}
                className={`rounded-md px-2.5 py-1 font-bold transition-colors ${
                  density === 'compact' ? 'bg-[#D4AF37] text-[#0B132B]' : 'text-[#F5E6C4]'
                }`}
              >
                4×9 Compact
              </button>
            </div>

            <button
              type="button"
              onClick={handlePrint}
              disabled={generating || items.length === 0}
              className="btn-gold inline-flex h-9 items-center gap-1.5 px-4 text-xs font-bold disabled:opacity-60"
            >
              <Printer className="h-4 w-4" />
              Print QR Tags
            </button>

            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-white/80 hover:bg-white/10"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Tag Sheet Preview */}
        <div className="flex-1 overflow-y-auto bg-[#FAF7F2] p-4 sm:p-6">
          {generating ? (
            <div className="py-16 text-center text-sm font-semibold text-[#6E6354]">
              Generating scannable QR codes for {items.length} stock tag(s)...
            </div>
          ) : (
            <div
              id="qr-tag-sheet-print-area"
              ref={sheetRef}
              className="mx-auto max-w-[194mm] rounded-xl border border-[#E5D3B3] bg-white p-3 sm:p-4"
            >
              <div
                className={
                  density === 'standard'
                    ? 'qr-tag-grid-standard grid grid-cols-1 gap-2.5 sm:grid-cols-2 md:grid-cols-3'
                    : 'qr-tag-grid-compact grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4'
                }
              >
                {items.map((item) => {
                  const qrSrc = qrMap[item.id];
                  const purity = getShortPurity(item.metalCategory, item.customMetalName);
                  return (
                    <div
                      key={item.id}
                      className={`qr-tag-card flex items-center justify-between gap-2 rounded-md border border-dashed border-slate-400 bg-white text-[#0B132B] ${
                        density === 'standard' ? 'p-2.5' : 'p-1.5'
                      }`}
                    >
                      <div className="min-w-0 flex-1 leading-tight">
                        <div className="flex items-center justify-between gap-1 border-b border-slate-200 pb-0.5">
                          <span className="font-mono text-[10px] font-black tracking-wider text-[#0B132B]">
                            {initials}
                          </span>
                          <span className="font-mono text-[9px] font-extrabold text-[#785106]">
                            {purity}
                          </span>
                        </div>

                        <div
                          className={`mt-1 truncate font-mono font-black tracking-tight text-[#0B132B] ${
                            density === 'standard' ? 'text-xs' : 'text-[11px]'
                          }`}
                        >
                          {item.tagCode}
                        </div>

                        <div className="truncate text-[9.5px] font-semibold text-slate-700">
                          {item.itemName}
                        </div>

                        <div className="mt-1 space-y-0.5 font-mono text-[9px] font-bold tabular-nums text-[#0B132B]">
                          <div>
                            Gr:{round3(Number(item.grossWeight) || 0).toFixed(3)}g ·{' '}
                            <span className="font-black">
                              Nt:{round3(Number(item.netWeight) || 0).toFixed(3)}g
                            </span>
                          </div>
                          {item.huidCode && (
                            <div className="text-[8.5px] text-slate-700">
                              HUID: <span className="font-black">{item.huidCode}</span>
                            </div>
                          )}
                        </div>
                      </div>

                      {qrSrc && (
                        <img
                          src={qrSrc}
                          alt={`QR ${item.tagCode}`}
                          className={`shrink-0 ${
                            density === 'standard' ? 'h-14 w-14' : 'h-11 w-11'
                          }`}
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
