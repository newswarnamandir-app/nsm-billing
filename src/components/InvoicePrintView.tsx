import React, { useEffect, useState } from 'react';
import { FileDown, MessageCircle, Printer, Scissors, X } from 'lucide-react';
import { Invoice, PrintSize, ShopSettings } from '../types';
import {
  buildWhatsAppSummaryText,
  buildWhatsAppUrl,
  formatDateDisplay,
  formatRs,
  getInvoiceCashReceivedTotal,
  getMetalDisplayLabel,
  normalizeSplitPayments,
  numberToIndianWords,
  round3,
} from '../utils/calculations';

export type InvoicePrintLanguage = 'en' | 'bn';

function openExternalLinkSafely(url: string): void {
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.target = '_blank';
  anchor.rel = 'noopener noreferrer';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
}

/**
 * Triggers the browser's Pure Vector Print / Save-as-PDF engine cleanly.
 * Sets document.title temporarily so "Save as PDF" proposes the exact invoice filename.
 */
export function triggerVectorInvoicePrint(
  invoiceNumber: string,
  size: PrintSize,
  mode: 'print' | 'pdf',
  onNotify?: (text: string, tone?: 'success' | 'info' | 'error') => void
): void {
  const prevTitle = document.title;
  const safeInv = (invoiceNumber || 'Invoice').replace(/[^a-zA-Z0-9_-]/g, '_');
  const layoutSuffix = size === 'A5' ? 'A4_Half' : 'A4_Full';
  document.title = `${safeInv}_${layoutSuffix}`;

  const restoreTitle = () => {
    document.title = prevTitle;
    window.removeEventListener('afterprint', restoreTitle);
  };
  window.addEventListener('afterprint', restoreTitle);

  if (mode === 'pdf') {
    onNotify?.(
      'Vector print dialog opened — choose "Save as PDF" at 100% scale for razor-sharp text & Bengali.',
      'info'
    );
  }

  const ready =
    typeof document !== 'undefined' && document.fonts?.ready
      ? document.fonts.ready
      : Promise.resolve();

  ready
    .catch(() => undefined)
    .finally(() => {
      setTimeout(() => {
        window.print();
        // Fallback title restore in case afterprint doesn't fire in embedded preview
        setTimeout(() => {
          document.title = prevTitle;
          window.removeEventListener('afterprint', restoreTitle);
        }, 2500);
      }, 120);
    });
}

export async function shareInvoicePdfOnWhatsApp(params: {
  element?: HTMLElement | null;
  invoice: Invoice;
  settings: ShopSettings;
  size: PrintSize;
  onNotify?: (text: string, tone?: 'success' | 'info' | 'error') => void;
}): Promise<void> {
  const { invoice, settings, onNotify } = params;
  const formattedSummary = buildWhatsAppSummaryText(invoice, settings);

  // Mobile native share sheet (Android/iOS)
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({
        title: `${settings.shopName} · Invoice ${invoice.invoiceNumber}`,
        text: formattedSummary,
      });
      return;
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
    }
  }

  const waUrl = buildWhatsAppUrl(invoice, settings);
  openExternalLinkSafely(waUrl);
  onNotify?.(
    'Opened WhatsApp with formatted bill summary. Use "Save as PDF" in Preview to attach a crisp vector PDF.',
    'info'
  );
}

interface InvoiceSheetProps {
  invoice: Invoice;
  settings: ShopSettings;
  size: PrintSize;
  printLang?: InvoicePrintLanguage;
  sheetRef?: React.RefObject<HTMLDivElement | null>;
  id?: string;
  showCutGuide?: boolean;
}

/**
 * Pure Vector Jewellery Showroom Certificate Invoice (#invoice-print-area).
 * - size === 'A5': A4 Half Page (Top Half of A4: 190mm × 136mm, max-height 138mm, 6mm 8mm padding, 9.5px table)
 * - size === 'A4': A4 Full Page (190mm × min-height 272mm, 10mm 12mm padding, spacious signature footer)
 * Uses crisp native vector typography (Cormorant Garamond, Plus Jakarta Sans, Noto Sans Bengali) with normal word/letter spacing.
 */
export const InvoiceSheet: React.FC<InvoiceSheetProps> = ({
  invoice,
  settings,
  size,
  printLang = 'en',
  sheetRef,
  id = 'invoice-print-area',
  showCutGuide = true,
}) => {
  const isHalf = size === 'A5';
  const isBn = printLang === 'bn';
  const isTaxInvoice = invoice.billMode === 'TAX_INVOICE';
  const isEstimate =
    invoice.billMode === 'ORDER' ||
    invoice.billType === 'ORDER' ||
    invoice.billMode === 'ESTIMATE';
  const isOpeningDue = invoice.billMode === 'OPENING_DUE' || invoice.billType === 'OPENING_DUE';

  const docTitle = isBn
    ? isOpeningDue
      ? 'পুরনো বাকির খাতা'
      : isTaxInvoice
        ? 'ট্যাক্স ইনভয়েস (GST)'
        : invoice.billMode === 'CASH_MEMO'
          ? 'ক্যাশ মেমো'
          : 'অর্ডার বুকিং ও অ্যাডভান্স রসিদ'
    : isOpeningDue
      ? 'PURONO KHATA STATEMENT'
      : isTaxInvoice
        ? 'TAX INVOICE'
        : invoice.billMode === 'CASH_MEMO'
          ? 'CASH MEMO (NON-GST)'
          : 'ORDER BOOKING & ADVANCE RECEIPT';

  const serifFont = '"Cormorant Garamond", Georgia, "Times New Roman", serif';
  const sansFont = '"Plus Jakarta Sans", "Noto Sans Bengali", Arial, Helvetica, sans-serif';
  const bengaliFont = '"Noto Sans Bengali", "Plus Jakarta Sans", sans-serif';
  const baseFontSize = isHalf ? '9.5px' : '11px';
  const tableFontSize = isHalf ? '9.5px' : '10.2px';
  const cellPad = isHalf ? '2.5px 3px' : '5px 5px';

  const numFontStyle: React.CSSProperties = {
    fontFamily: sansFont,
    fontVariantNumeric: 'tabular-nums',
    whiteSpace: 'nowrap',
    wordSpacing: 'normal',
    letterSpacing: 'normal',
  };

  const splitPayments = normalizeSplitPayments(invoice).filter((row) => row.amount > 0);
  const hasMultipleModes = splitPayments.length > 1;

  const customTermsLines = (settings.invoiceTerms || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const termsToRender =
    customTermsLines.length > 0
      ? customTermsLines
      : [
          'Purity and weight verified at counter at the time of delivery.',
          isTaxInvoice
            ? 'Goods once sold can be exchanged per showroom policy.'
            : 'Non-GST Estimate / Bill of Supply for customer reference.',
        ];

  const shopNameBn = (settings.shopNameBn || '').trim();
  const visibleTerms = isHalf ? termsToRender.slice(0, 3) : termsToRender;

  return (
    <div style={{ width: '190mm', margin: '0 auto', backgroundColor: '#FFFFFF' }}>
      <div
        id={id}
        ref={sheetRef}
        className={isHalf ? 'print-layout-a4-half' : 'print-layout-a4-full'}
        style={{
          position: 'relative',
          width: '190mm',
          ...(isHalf
            ? {
                height: '136mm',
                maxHeight: '138mm',
                padding: '6mm 8mm',
              }
            : {
                minHeight: '272mm',
                padding: '10mm 12mm',
              }),
          boxSizing: 'border-box',
          backgroundColor: '#FFFFFF',
          color: '#0B132B',
          fontFamily: sansFont,
          fontSize: baseFontSize,
          lineHeight: isHalf ? 1.28 : 1.42,
          wordSpacing: 'normal',
          letterSpacing: 'normal',
          border: '1.5px solid #B8860B',
          outline: '1px solid #E5D3B3',
          outlineOffset: '-4px',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          overflow: isHalf ? 'hidden' : 'visible',
        }}
      >
        {/* Diagonal Red CANCELLED Stamp Overlay */}
        {invoice.status === 'CANCELLED' && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              pointerEvents: 'none',
              zIndex: 20,
            }}
          >
            <div
              style={{
                border: '4px solid #dc2626',
                backgroundColor: 'rgba(255, 255, 255, 0.9)',
                color: '#dc2626',
                padding: isHalf ? '6px 18px' : '10px 28px',
                borderRadius: '6px',
                transform: 'rotate(-16deg)',
                textAlign: 'center',
              }}
            >
              <div
                style={{
                  fontSize: isHalf ? '22px' : '32px',
                  fontWeight: 900,
                  lineHeight: 1.1,
                }}
              >
                CANCELLED
              </div>
              {invoice.cancelReason && (
                <div
                  style={{
                    fontSize: isHalf ? '8.5px' : '10px',
                    fontWeight: 700,
                    marginTop: '3px',
                    color: '#991b1b',
                  }}
                >
                  {invoice.cancelReason}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Top & Body Content */}
        <div>
          {/* Showroom Header */}
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'flex-start',
              gap: '10px',
              paddingBottom: isHalf ? '4px' : '9px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: isHalf ? '8px' : '10px', maxWidth: '68%' }}>
              {settings.shopLogoBase64 ? (
                <img
                  src={settings.shopLogoBase64}
                  alt={settings.shopName}
                  referrerPolicy="no-referrer"
                  style={{
                    width: isHalf ? '36px' : '52px',
                    height: isHalf ? '36px' : '52px',
                    objectFit: 'contain',
                    borderRadius: '6px',
                    border: '1px solid #E5D3B3',
                    padding: '2px',
                    backgroundColor: '#FFFFFF',
                    flexShrink: 0,
                  }}
                />
              ) : (
                <div
                  style={{
                    width: isHalf ? '34px' : '48px',
                    height: isHalf ? '34px' : '48px',
                    borderRadius: '50%',
                    backgroundColor: '#0B132B',
                    border: '1.5px solid #D4AF37',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: '#D4AF37',
                    fontFamily: serifFont,
                    fontWeight: 700,
                    fontSize: isHalf ? '16px' : '23px',
                    flexShrink: 0,
                  }}
                >
                  {(settings.shopName || 'S').charAt(0).toUpperCase()}
                </div>
              )}
              <div style={{ minWidth: 0 }}>
                {shopNameBn && (
                  <div
                    style={{
                      fontFamily: bengaliFont,
                      fontSize: isHalf ? (isBn ? '14px' : '11px') : isBn ? '20px' : '14px',
                      fontWeight: 700,
                      color: '#B8860B',
                      lineHeight: 1.2,
                      marginBottom: '1px',
                    }}
                  >
                    {shopNameBn}
                  </div>
                )}
                <div
                  style={{
                    fontFamily: serifFont,
                    fontSize: isHalf ? '16px' : '24px',
                    fontWeight: 700,
                    color: '#0B132B',
                    lineHeight: 1.06,
                  }}
                >
                  {settings.shopName}
                </div>
                {settings.tagline && (
                  <div
                    style={{
                      fontSize: isHalf ? '7.5px' : '9px',
                      color: '#B8860B',
                      fontWeight: 700,
                      marginTop: '1px',
                    }}
                  >
                    {settings.tagline}
                  </div>
                )}
                <div style={{ fontSize: isHalf ? '8px' : '9.5px', color: '#374151', marginTop: '1.5px' }}>
                  {settings.address}
                  {settings.phone ? ` · Ph: ${settings.phone}` : ''}
                  {settings.bisHuidRegNo ? ` · BIS Reg: ${settings.bisHuidRegNo}` : ''}
                </div>
              </div>
            </div>

            {/* Right: BIS 916 Hallmarked Badge + Document Type */}
            <div style={{ textAlign: 'right', flexShrink: 0 }}>
              <div
                style={{
                  display: 'inline-block',
                  border: '1px solid #B8860B',
                  backgroundColor: '#FEF9EC',
                  color: '#785106',
                  padding: isHalf ? '1.5px 6px' : '3px 9px',
                  fontSize: isHalf ? '7px' : '8.5px',
                  fontWeight: 700,
                  borderRadius: '3px',
                  marginBottom: '3px',
                }}
              >
                BIS 916 HALLMARKED
              </div>
              <div>
                <span
                  style={{
                    display: 'inline-block',
                    backgroundColor: isTaxInvoice ? '#0B132B' : '#FEF9EC',
                    color: isTaxInvoice ? '#F5E6C4' : '#B8860B',
                    border: isTaxInvoice ? '1px solid #0B132B' : '1px solid #B8860B',
                    padding: isHalf ? '2px 7px' : '4px 10px',
                    fontFamily: isBn ? bengaliFont : sansFont,
                    fontSize: isHalf ? '8.5px' : '10px',
                    fontWeight: 700,
                    borderRadius: '3px',
                  }}
                >
                  {docTitle}
                </span>
              </div>
              {isTaxInvoice && settings.gstin && (
                <div
                  style={{
                    fontSize: isHalf ? '8px' : '9.5px',
                    color: '#374151',
                    marginTop: '2px',
                    fontWeight: 700,
                  }}
                >
                  GSTIN: {settings.gstin}
                </div>
              )}
            </div>
          </div>

          {/* Gold Divider Line */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              marginBottom: isHalf ? '5px' : '10px',
            }}
          >
            <div style={{ flex: 1, height: '1.2px', backgroundColor: '#D4AF37' }} />
            <div style={{ color: '#B8860B', fontSize: isHalf ? '8px' : '11px', lineHeight: 1 }}>◆</div>
            <div style={{ flex: 1, height: '1.2px', backgroundColor: '#D4AF37' }} />
          </div>

          {/* 2-Column Customer & Invoice Metadata Strip */}
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'stretch',
              border: '1px solid #E5D3B3',
              backgroundColor: '#FAF7F2',
              borderRadius: '4px',
              marginBottom: isHalf ? '5px' : '11px',
              boxSizing: 'border-box',
            }}
          >
            {/* Left: Billed To */}
            <div
              style={{
                width: '58%',
                padding: isHalf ? '4px 7px' : '8px 11px',
                borderRight: '1px solid #E5D3B3',
                boxSizing: 'border-box',
              }}
            >
              <div
                style={{
                  color: '#8C6209',
                  fontFamily: isBn ? bengaliFont : sansFont,
                  fontSize: isHalf ? '7.5px' : '9px',
                  fontWeight: 700,
                  marginBottom: '1px',
                }}
              >
                {isBn
                  ? 'গ্রাহকের বিবরণ'
                  : `BILLED TO${invoice.customerId ? ` · ID: ${invoice.customerId}` : ''}`}
              </div>
              <div style={{ fontWeight: 700, color: '#0B132B', fontSize: isHalf ? '10px' : '12px' }}>
                {invoice.customerName || 'Walk-in Customer'}
                <span style={{ fontWeight: 500, color: '#374151', fontSize: isHalf ? '8.5px' : '10px' }}>
                  {invoice.customerMobile ? ` · Mob: ${invoice.customerMobile}` : ''}
                </span>
              </div>
              {(invoice.customerAddress || invoice.customerPan) && (
                <div style={{ color: '#4B5563', fontSize: isHalf ? '8px' : '9.2px', marginTop: '1px' }}>
                  {invoice.customerAddress || ''}
                  {invoice.customerPan ? `${invoice.customerAddress ? ' · ' : ''}PAN: ${invoice.customerPan}` : ''}
                </div>
              )}
            </div>

            {/* Right: Document Metadata */}
            <div
              style={{
                width: '42%',
                padding: isHalf ? '4px 7px' : '8px 11px',
                textAlign: 'right',
                boxSizing: 'border-box',
              }}
            >
              <div style={{ fontSize: isHalf ? '9.5px' : '11px', color: '#0B132B', fontWeight: 700 }}>
                {isEstimate ? 'Order No: ' : 'Invoice No: '}
                <span style={{ color: '#B8860B' }}>{invoice.invoiceNumber}</span>
              </div>
              <div style={{ fontSize: isHalf ? '8.5px' : '9.8px', color: '#374151', marginTop: '1px' }}>
                {isEstimate ? 'Booking Date: ' : 'Date: '}
                <strong>{formatDateDisplay(invoice.date)}</strong>
                {' · '}
                Mode:{' '}
                <strong>
                  {hasMultipleModes
                    ? splitPayments.map((s) => s.mode).join(' + ')
                    : invoice.paymentMode}
                </strong>
              </div>
              {isEstimate && (
                <div
                  style={{
                    fontSize: isHalf ? '7.8px' : '9px',
                    color: invoice.isRateLocked === false ? '#B91C1C' : '#B8860B',
                    fontWeight: 700,
                    marginTop: '1px',
                  }}
                >
                  {invoice.expectedDeliveryDate
                    ? `Delivery: ${formatDateDisplay(invoice.expectedDeliveryDate)} · `
                    : ''}
                  {invoice.isRateLocked === false
                    ? `Rate NOT Locked (Adv < ${settings.minAdvanceLockPct ?? 50}% — Delivery Date Rate Applies)`
                    : invoice.rateLockOverride && invoice.rateLockedBy
                      ? `Rate Locked (Override: ${invoice.rateLockedBy})`
                      : 'Rate: Locked @ Booking Rate'}
                </div>
              )}
              {!isEstimate && invoice.convertedFromOrderNo && (
                <div style={{ fontSize: isHalf ? '7.8px' : '8.8px', color: '#785106', fontWeight: 700, marginTop: '1px' }}>
                  Ref Order: {invoice.convertedFromOrderNo} (Advance Adjusted)
                </div>
              )}
            </div>
          </div>

          {/* Items Table (Fixed Proportional Columns — Zero Clipping) */}
          <div style={{ position: 'relative', marginBottom: isHalf ? '5px' : '11px' }}>
            <table
              style={{
                position: 'relative',
                zIndex: 1,
                width: '100%',
                borderCollapse: 'collapse',
                tableLayout: 'fixed',
                fontSize: tableFontSize,
                border: '1px solid #E5D3B3',
              }}
            >
              <thead>
                <tr style={{ backgroundColor: '#0B132B' }}>
                  <th style={{ padding: cellPad, textAlign: 'left', fontWeight: 700, color: '#F5E6C4', width: '3.5%' }}>
                    #
                  </th>
                  <th style={{ padding: cellPad, textAlign: 'left', fontWeight: 700, color: '#F5E6C4', width: '23.5%' }}>
                    {isBn ? 'বিবরণ ও HUID' : isEstimate ? 'Ordered Item & Specs' : 'Item & HUID'}
                  </th>
                  <th style={{ padding: cellPad, textAlign: 'right', fontWeight: 700, color: '#FFFFFF', width: '9%' }}>
                    {isEstimate ? 'Est. Gross' : 'Gross'}
                  </th>
                  <th style={{ padding: cellPad, textAlign: 'right', fontWeight: 700, color: '#FFFFFF', width: '7%' }}>
                    Stone
                  </th>
                  <th style={{ padding: cellPad, textAlign: 'right', fontWeight: 700, color: '#F5E6C4', width: '9%' }}>
                    {isEstimate ? 'Est. Wt' : 'Net Wt'}
                  </th>
                  <th style={{ padding: cellPad, textAlign: 'right', fontWeight: 700, color: '#FFFFFF', width: '8.5%' }}>
                    {isEstimate ? (invoice.isRateLocked === false ? 'Est. Rate' : 'Locked Rate') : 'Rate'}
                  </th>
                  <th style={{ padding: cellPad, textAlign: 'right', fontWeight: 700, color: '#FFFFFF', width: '10%' }}>
                    Metal Val
                  </th>
                  <th style={{ padding: cellPad, textAlign: 'right', fontWeight: 700, color: '#FFFFFF', width: '9.5%' }}>
                    Making
                  </th>
                  <th style={{ padding: cellPad, textAlign: 'right', fontWeight: 700, color: '#FFFFFF', width: '7%' }}>
                    St/HM
                  </th>
                  <th style={{ padding: cellPad, textAlign: 'right', fontWeight: 700, color: '#F5E6C4', width: '13%' }}>
                    Total (Rs.)
                  </th>
                </tr>
              </thead>
              <tbody>
                {invoice.items.map((item, idx) => {
                  const extraCharges =
                    (Number(item.stoneValue) || 0) + (Number(item.hallmarkCharge) || 0);
                  const metalLabel = getMetalDisplayLabel(item.metalCategory, item.customMetalName);
                  return (
                    <tr
                      key={item.id || idx}
                      style={{
                        backgroundColor: idx % 2 === 1 ? '#FAF7F2' : '#FFFFFF',
                        borderBottom: '1px solid #E5D3B3',
                      }}
                    >
                      <td style={{ padding: cellPad, color: '#6b7280', verticalAlign: 'top' }}>
                        {idx + 1}
                      </td>
                      <td style={{ padding: cellPad, verticalAlign: 'top', wordWrap: 'break-word' }}>
                        <div style={{ fontWeight: 700, color: '#0B132B' }}>
                          {item.itemName || 'Jewellery Item'}
                        </div>
                        <div style={{ fontSize: isHalf ? '7.5px' : '8.2px', color: '#5C5346' }}>
                          {metalLabel}
                          {item.huidCode ? ` · HUID: ${item.huidCode}` : ''}
                          {item.sizeNote?.trim() ? ` · ${item.sizeNote.trim()}` : ''}
                        </div>
                      </td>
                      <td style={{ padding: cellPad, textAlign: 'right', ...numFontStyle, verticalAlign: 'top' }}>
                        {round3(Number(item.grossWeight) || 0).toFixed(3)}g
                      </td>
                      <td
                        style={{
                          padding: cellPad,
                          textAlign: 'right',
                          ...numFontStyle,
                          color: '#4B5563',
                          verticalAlign: 'top',
                        }}
                      >
                        {item.stoneWeight > 0
                          ? item.stoneWeightUnit === 'gm'
                            ? `${round3(Number(item.stoneWeight) || 0).toFixed(3)}g`
                            : `${round3(Number(item.stoneWeight) || 0)}${item.stoneWeightUnit === 'cent' ? 'c' : 'ct'}`
                          : '—'}
                      </td>
                      <td
                        style={{
                          padding: cellPad,
                          textAlign: 'right',
                          ...numFontStyle,
                          fontWeight: 700,
                          color: '#0B132B',
                          verticalAlign: 'top',
                        }}
                      >
                        {round3(Number(item.netWeight) || 0).toFixed(3)}g
                      </td>
                      <td style={{ padding: cellPad, textAlign: 'right', ...numFontStyle, verticalAlign: 'top' }}>
                        {item.metalRate > 0 ? Number(item.metalRate).toLocaleString('en-IN') : '—'}
                      </td>
                      <td style={{ padding: cellPad, textAlign: 'right', ...numFontStyle, verticalAlign: 'top' }}>
                        {item.metalValue > 0
                          ? Math.round(Number(item.metalValue)).toLocaleString('en-IN')
                          : '—'}
                      </td>
                      <td style={{ padding: cellPad, textAlign: 'right', ...numFontStyle, verticalAlign: 'top' }}>
                        <span>{Math.round(Number(item.makingChargeAmount || 0)).toLocaleString('en-IN')}</span>
                        <span style={{ fontSize: isHalf ? '7px' : '8px', color: '#6b7280', marginLeft: '2px' }}>
                          ({item.makingChargeValue}{item.makingChargeUnit === '%' ? '%' : '/g'})
                        </span>
                      </td>
                      <td style={{ padding: cellPad, textAlign: 'right', ...numFontStyle, verticalAlign: 'top' }}>
                        {extraCharges > 0 ? Math.round(extraCharges).toLocaleString('en-IN') : '—'}
                      </td>
                      <td
                        style={{
                          padding: cellPad,
                          textAlign: 'right',
                          ...numFontStyle,
                          fontWeight: 700,
                          color: '#0B132B',
                          verticalAlign: 'top',
                        }}
                      >
                        {Number(item.rowTotal || 0).toLocaleString('en-IN')}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Summary + Words + Custom Terms Grid */}
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'flex-start',
              gap: '12px',
            }}
          >
            {/* Left: Words, Old Exchange & Editable Terms */}
            <div style={{ width: '50%' }}>
              <div
                style={{
                  backgroundColor: '#FAF7F2',
                  border: '1px solid #E5D3B3',
                  borderRadius: '4px',
                  padding: isHalf ? '4px 7px' : '7px 10px',
                  marginBottom: isHalf ? '4px' : '8px',
                }}
              >
                <div style={{ fontSize: isHalf ? '7.2px' : '8.5px', color: '#8C6209', fontWeight: 700 }}>
                  AMOUNT IN WORDS
                </div>
                <div
                  style={{
                    fontWeight: 700,
                    color: '#0B132B',
                    fontSize: isHalf ? '8.5px' : '10px',
                    marginTop: '1px',
                  }}
                >
                  {numberToIndianWords(invoice.grandTotal)}
                </div>
              </div>

              {isEstimate && invoice.isRateLocked === false && (
                <div
                  style={{
                    backgroundColor: '#FEF2F2',
                    border: '1px solid #FCA5A5',
                    borderRadius: '4px',
                    padding: isHalf ? '3.5px 7px' : '6px 9px',
                    marginBottom: isHalf ? '4px' : '8px',
                    fontSize: isHalf ? '7.8px' : '9px',
                    color: '#991B1B',
                    fontWeight: 700,
                  }}
                >
                  Rate NOT Locked (Advance below required {settings.minAdvanceLockPct ?? 50}% — Prevailing Delivery Date Rate Applies).
                </div>
              )}

              {getInvoiceCashReceivedTotal(invoice) >= 200000 && (
                <div
                  style={{
                    backgroundColor: '#FEF2F2',
                    border: '1px solid #F87171',
                    borderRadius: '4px',
                    padding: isHalf ? '3px 7px' : '5px 9px',
                    marginBottom: isHalf ? '4px' : '8px',
                    fontSize: isHalf ? '7.5px' : '8.6px',
                    color: '#991B1B',
                    fontWeight: 700,
                  }}
                >
                  Income Tax Sec 269ST Notice: Cash receipt on this bill is {formatRs(getInvoiceCashReceivedTotal(invoice))} (≥ Rs. 2,00,000 limit).
                </div>
              )}

              {invoice.oldExchange.exchangeValue > 0 && (
                <div
                  style={{
                    backgroundColor: '#FEF9EC',
                    border: '1px solid #D4AF37',
                    borderRadius: '4px',
                    padding: isHalf ? '3.5px 7px' : '6px 9px',
                    marginBottom: isHalf ? '4px' : '8px',
                    fontSize: isHalf ? '8px' : '9.2px',
                    color: '#785106',
                  }}
                >
                  <strong>Old Metal Exchange:</strong>{' '}
                  {round3(Number(invoice.oldExchange.grossWeight) || 0).toFixed(3)}g @{' '}
                  {invoice.oldExchange.purityPercent}% × Rs. {invoice.oldExchange.ratePerGm}/gm ={' '}
                  <strong>{formatRs(invoice.oldExchange.exchangeValue)}</strong>
                </div>
              )}

              {/* Custom Invoice Terms & Conditions */}
              <div
                style={{
                  border: '1px solid #E5D3B3',
                  backgroundColor: '#FDFBF7',
                  borderRadius: '4px',
                  padding: isHalf ? '4px 7px' : '7px 10px',
                  fontSize: isHalf ? '7.5px' : '8.8px',
                  color: '#4B5563',
                  lineHeight: isHalf ? 1.3 : 1.45,
                }}
              >
                <div
                  style={{
                    fontWeight: 700,
                    color: '#0B132B',
                    marginBottom: '1.5px',
                    fontFamily: isBn ? bengaliFont : sansFont,
                  }}
                >
                  {isBn ? 'শর্তাবলী ও নিশ্চয়তা:' : 'Terms & Conditions:'}
                </div>
                {visibleTerms.map((line, i) => (
                  <div key={i} style={{ marginTop: i > 0 ? '1px' : 0 }}>
                    • {line.replace(/^[-•*]\s*/, '')}
                  </div>
                ))}
              </div>
            </div>

            {/* Right: Numeric Breakdown, Grand Total & Split Payment Breakdown */}
            <div style={{ width: '48%', boxSizing: 'border-box' }}>
              <table
                style={{
                  width: '100%',
                  borderCollapse: 'collapse',
                  fontSize: isHalf ? '8.8px' : '10.2px',
                  tableLayout: 'auto',
                }}
              >
                <tbody>
                  <tr style={{ borderBottom: '1px solid #F3EFE6' }}>
                    <td style={{ padding: isHalf ? '1.5px 4px 1.5px 0' : '3px 4px 3px 0', fontWeight: 700, color: '#0B132B' }}>
                      Sub-Total
                    </td>
                    <td
                      style={{
                        padding: isHalf ? '1.5px 0' : '3px 0',
                        textAlign: 'right',
                        fontWeight: 700,
                        color: '#0B132B',
                        ...numFontStyle,
                      }}
                    >
                      {formatRs(invoice.subTotal)}
                    </td>
                  </tr>
                  {!isHalf && invoice.totalGoldValue > 0 && (
                    <tr>
                      <td style={{ padding: '2px 4px 2px 0', color: '#4B5563' }}>Gold Value</td>
                      <td style={{ padding: '2px 0', textAlign: 'right', ...numFontStyle }}>
                        {formatRs(invoice.totalGoldValue)}
                      </td>
                    </tr>
                  )}
                  {!isHalf && invoice.totalSilverValue > 0 && (
                    <tr>
                      <td style={{ padding: '2px 4px 2px 0', color: '#4B5563' }}>Silver Value</td>
                      <td style={{ padding: '2px 0', textAlign: 'right', ...numFontStyle }}>
                        {formatRs(invoice.totalSilverValue)}
                      </td>
                    </tr>
                  )}
                  {!isHalf && invoice.totalMakingCharges > 0 && (
                    <tr>
                      <td style={{ padding: '2px 4px 2px 0', color: '#4B5563' }}>Making Charges</td>
                      <td style={{ padding: '2px 0', textAlign: 'right', ...numFontStyle }}>
                        {formatRs(invoice.totalMakingCharges)}
                      </td>
                    </tr>
                  )}
                  {invoice.discount > 0 && (
                    <tr>
                      <td style={{ padding: '1.5px 4px 1.5px 0', color: '#B8860B', fontWeight: 600 }}>
                        Less: Special Discount
                      </td>
                      <td
                        style={{
                          padding: '1.5px 0',
                          textAlign: 'right',
                          color: '#B8860B',
                          fontWeight: 600,
                          ...numFontStyle,
                        }}
                      >
                        -{formatRs(invoice.discount)}
                      </td>
                    </tr>
                  )}
                  {isTaxInvoice && (
                    <>
                      <tr>
                        <td style={{ padding: '1.5px 4px 1.5px 0', color: '#4B5563' }}>
                          CGST (1.5%) + SGST (1.5%)
                        </td>
                        <td style={{ padding: '1.5px 0', textAlign: 'right', ...numFontStyle }}>
                          {formatRs(invoice.cgst + invoice.sgst)}
                        </td>
                      </tr>
                    </>
                  )}
                  {invoice.oldExchange.exchangeValue > 0 && (
                    <tr>
                      <td style={{ padding: '1.5px 4px 1.5px 0', color: '#B8860B', fontWeight: 700 }}>
                        Less: Old Metal Exchange
                      </td>
                      <td
                        style={{
                          padding: '1.5px 0',
                          textAlign: 'right',
                          color: '#B8860B',
                          fontWeight: 700,
                          ...numFontStyle,
                        }}
                      >
                        -{formatRs(invoice.oldExchange.exchangeValue)}
                      </td>
                    </tr>
                  )}
                  {(() => {
                    const ro = Number(invoice.roundOff) || 0;
                    if (Math.abs(ro) < 0.005) return null;
                    return (
                      <tr>
                        <td style={{ padding: '1.5px 4px 1.5px 0', color: '#4B5563' }}>Round Off</td>
                        <td style={{ padding: '1.5px 0', textAlign: 'right', color: '#4B5563', ...numFontStyle }}>
                          {`${ro > 0 ? '+' : '-'}${formatRs(Math.abs(ro))}`}
                        </td>
                      </tr>
                    );
                  })()}

                  {/* Highlighted Champagne Gold Grand Total Row */}
                  <tr>
                    <td colSpan={2} style={{ padding: isHalf ? '3px 0' : '5px 0' }}>
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          backgroundColor: '#FEF9EC',
                          border: '1.5px solid #B8860B',
                          borderRadius: '4px',
                          padding: isHalf ? '4px 7px' : '6px 10px',
                          boxSizing: 'border-box',
                        }}
                      >
                        <span
                          style={{
                            fontFamily: isBn ? bengaliFont : sansFont,
                            fontWeight: 800,
                            fontSize: isHalf ? '9.8px' : '11.5px',
                            color: '#0B132B',
                          }}
                        >
                          {isBn ? 'সর্বমোট মূল্য' : 'GRAND TOTAL'}
                        </span>
                        <span
                          style={{
                            fontWeight: 800,
                            fontSize: isHalf ? '11.5px' : '13.5px',
                            color: '#0B132B',
                            ...numFontStyle,
                          }}
                        >
                          {formatRs(invoice.grandTotal, false)}
                        </span>
                      </div>
                    </td>
                  </tr>

                  {/* Payment Paid + Multi-Mode Split Breakdown */}
                  <tr>
                    <td
                      style={{
                        padding: '2px 4px 1.5px 0',
                        color: '#374151',
                        fontWeight: 700,
                        fontFamily: isBn ? bengaliFont : sansFont,
                      }}
                    >
                      {isBn
                        ? 'মোট জমা'
                        : isEstimate
                          ? `Advance Received${!hasMultipleModes ? ` (${invoice.paymentMode})` : ''}`
                          : `Total Paid${!hasMultipleModes ? ` (${invoice.paymentMode})` : ''}`}
                    </td>
                    <td
                      style={{
                        padding: '2px 0 1.5px 0',
                        textAlign: 'right',
                        fontWeight: 700,
                        color: '#0B132B',
                        ...numFontStyle,
                      }}
                    >
                      {formatRs(invoice.amountPaid)}
                    </td>
                  </tr>

                  {hasMultipleModes &&
                    splitPayments.map((split) => (
                      <tr key={split.id}>
                        <td
                          style={{
                            padding: '1px 4px 1px 8px',
                            fontSize: isHalf ? '7.8px' : '8.8px',
                            color: '#5C5346',
                          }}
                        >
                          ↳ {split.mode}
                        </td>
                        <td
                          style={{
                            padding: '1px 0',
                            textAlign: 'right',
                            fontSize: isHalf ? '7.8px' : '8.8px',
                            color: '#5C5346',
                            ...numFontStyle,
                          }}
                        >
                          {formatRs(split.amount)}
                        </td>
                      </tr>
                    ))}

                  <tr>
                    <td
                      style={{
                        padding: '1.5px 4px 1.5px 0',
                        fontWeight: 700,
                        fontFamily: isBn ? bengaliFont : sansFont,
                        color: invoice.balanceDue > 0 ? '#dc2626' : '#15803d',
                      }}
                    >
                      {isBn
                        ? 'বাকি (Balance Due)'
                        : isEstimate
                          ? 'Balance Payable at Delivery'
                          : 'Balance Due'}
                    </td>
                    <td
                      style={{
                        padding: '1.5px 0',
                        textAlign: 'right',
                        fontWeight: 700,
                        color: invoice.balanceDue > 0 ? '#dc2626' : '#15803d',
                        ...numFontStyle,
                      }}
                    >
                      {formatRs(invoice.balanceDue)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Signatures & Certificate Footer (Anchored cleanly at bottom) */}
        <div style={{ marginTop: isHalf ? '8px' : '24px' }}>
          {(invoice.oldExchange.exchangeValue > 0 || invoice.oldExchange.grossWeight > 0) && (
            <div
              style={{
                border: '1px dashed #B8860B',
                backgroundColor: '#FEF9EC',
                borderRadius: '4px',
                padding: isHalf ? '3.5px 7px' : '6px 10px',
                marginBottom: isHalf ? '8px' : '14px',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'flex-end',
                gap: '10px',
              }}
            >
              <div style={{ width: '66%', fontSize: isHalf ? '7.2px' : '8.5px', color: '#5C5346', lineHeight: 1.35 }}>
                <strong style={{ color: '#0B132B' }}>Old Gold / Metal Exchange Declaration:</strong>{' '}
                I hereby declare that the exchanged old gold/silver ornament(s) weighing{' '}
                <strong>{round3(Number(invoice.oldExchange.grossWeight) || 0).toFixed(3)}g</strong>{' '}
                (credited <strong>{formatRs(invoice.oldExchange.exchangeValue)}</strong>) is my lawful personal property.
              </div>
              <div style={{ textAlign: 'center', width: '30%' }}>
                <div
                  style={{
                    borderTop: '1px solid #8C6209',
                    paddingTop: '2.5px',
                    fontSize: isHalf ? '7.8px' : '9.2px',
                    fontWeight: 700,
                    color: '#785106',
                  }}
                >
                  Old Gold Seller Signature
                </div>
              </div>
            </div>
          )}

          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'flex-end',
              paddingTop: isHalf ? '4px' : '10px',
            }}
          >
            <div style={{ textAlign: 'center', width: '36%' }}>
              <div
                style={{
                  borderTop: '1px solid #9ca3af',
                  paddingTop: '3px',
                  fontFamily: isBn ? bengaliFont : sansFont,
                  fontSize: isHalf ? '8.5px' : '10px',
                  color: '#374151',
                }}
              >
                {isBn ? 'গ্রাহকের স্বাক্ষর' : 'Customer Signature'}
              </div>
            </div>
            <div style={{ textAlign: 'center', width: '42%' }}>
              <div
                style={{
                  borderTop: '1px solid #9ca3af',
                  paddingTop: '3px',
                  fontSize: isHalf ? '8.8px' : '10.5px',
                  color: '#0B132B',
                  fontWeight: 700,
                }}
              >
                For {settings.shopName}
              </div>
              <div
                style={{
                  fontFamily: isBn ? bengaliFont : sansFont,
                  fontSize: isHalf ? '7.5px' : '8.8px',
                  color: '#6b7280',
                }}
              >
                {isBn ? 'অনুমোদিত স্বাক্ষর' : 'Authorised Signatory'}
              </div>
            </div>
          </div>

          <div
            style={{
              marginTop: isHalf ? '4px' : '10px',
              paddingTop: '3px',
              borderTop: '1px solid #E5D3B3',
              textAlign: 'center',
              fontSize: isHalf ? '7.2px' : '8.2px',
              color: '#8C6209',
              fontWeight: 600,
            }}
          >
            Computer Generated Jewellery Certificate · Verified Purity &amp; Weight
          </div>
        </div>
      </div>

      {/* Subtle Cut Guide for A4 Half Page so shopkeeper can cut & reuse bottom half of A4 sheet */}
      {isHalf && showCutGuide && (
        <div
          style={{
            marginTop: '3.5mm',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            color: '#9B8E7E',
            fontSize: '8px',
            fontFamily: sansFont,
          }}
        >
          <div style={{ flex: 1, borderTop: '1px dashed #C7B9A5' }} />
          <span>✂ Cut along dotted line — bottom half of A4 sheet stays clean for next invoice</span>
          <div style={{ flex: 1, borderTop: '1px dashed #C7B9A5' }} />
        </div>
      )}
    </div>
  );
};

interface PrintPreviewModalProps {
  invoice: Invoice | null;
  settings: ShopSettings;
  initialSize: PrintSize;
  onClose: () => void;
  onNotify?: (text: string, tone?: 'success' | 'info' | 'error') => void;
}

export const PrintPreviewModal: React.FC<PrintPreviewModalProps> = ({
  invoice,
  settings,
  initialSize,
  onClose,
  onNotify,
}) => {
  const [size, setSize] = useState<PrintSize>(initialSize);
  const [printLang, setPrintLang] = useState<InvoicePrintLanguage>('en');

  useEffect(() => {
    setSize(initialSize);
  }, [initialSize, invoice?.invoiceNumber]);

  if (!invoice) return null;

  const isHalf = size === 'A5';

  const handleSaveVectorPdf = () => {
    triggerVectorInvoicePrint(invoice.invoiceNumber, size, 'pdf', onNotify);
  };

  const handlePrintNow = () => {
    triggerVectorInvoicePrint(invoice.invoiceNumber, size, 'print', onNotify);
  };

  const handleShareWhatsApp = async () => {
    await shareInvoicePdfOnWhatsApp({
      invoice,
      settings,
      size,
      onNotify,
    });
  };

  return (
    <>
      {/* Full-Screen Vector Print Preview Modal */}
      <div className="no-print fixed inset-0 z-50 flex flex-col bg-[#0B132B]/85 backdrop-blur-xs">
        {/* Modal Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#D4AF37]/40 bg-white px-4 py-3.5 shadow-xs sm:px-6">
          <div className="flex flex-wrap items-center gap-3">
            <div>
              <h3 className="font-display text-lg font-bold text-[#0B132B]">
                Vector Print &amp; PDF Preview · {invoice.invoiceNumber}
              </h3>
              <p className="text-[11px] text-[#6E6354]">
                {isHalf
                  ? 'Top Half of A4 (190mm × 136mm) · Print on normal A4 paper & cut bottom half for next bill'
                  : 'Full A4 Certificate (190mm × 272mm) · Crisp vector text & native Bengali script'}
              </p>
            </div>

            {/* Paper Layout Selector */}
            <div className="flex items-center gap-1.5">
              <span className="hidden text-[11px] font-bold uppercase tracking-wider text-[#6E6354] xl:inline">
                Paper Layout:
              </span>
              <div className="flex items-center rounded-lg border border-[#D6C7B2] bg-[#FAF7F2] p-0.5">
                <button
                  type="button"
                  onClick={() => setSize('A5')}
                  className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-bold transition-colors ${
                    isHalf
                      ? 'bg-[#0B132B] text-[#F5E6C4] shadow-xs'
                      : 'text-[#5C5346] hover:text-[#0B132B]'
                  }`}
                >
                  <Scissors className="h-3.5 w-3.5" />
                  A4 Half Page (Top Half of A4)
                </button>
                <button
                  type="button"
                  onClick={() => setSize('A4')}
                  className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-bold transition-colors ${
                    !isHalf
                      ? 'bg-[#0B132B] text-[#F5E6C4] shadow-xs'
                      : 'text-[#5C5346] hover:text-[#0B132B]'
                  }`}
                >
                  A4 Full Page
                </button>
              </div>
            </div>

            {/* Language Switcher (English | বাংলা) */}
            <div className="flex items-center gap-1.5">
              <span className="hidden text-[11px] font-bold uppercase tracking-wider text-[#6E6354] xl:inline">
                Language:
              </span>
              <div className="flex items-center rounded-lg border border-[#D6C7B2] bg-[#FAF7F2] p-0.5">
                <button
                  type="button"
                  onClick={() => setPrintLang('en')}
                  className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-bold transition-colors ${
                    printLang === 'en'
                      ? 'bg-[#0B132B] text-[#F5E6C4] shadow-xs'
                      : 'text-[#5C5346] hover:text-[#0B132B]'
                  }`}
                >
                  English
                </button>
                <button
                  type="button"
                  onClick={() => setPrintLang('bn')}
                  className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-bold transition-colors ${
                    printLang === 'bn'
                      ? 'bg-[#0B132B] text-[#F5E6C4] shadow-xs'
                      : 'text-[#5C5346] hover:text-[#0B132B]'
                  }`}
                >
                  বাংলা
                </button>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleSaveVectorPdf}
              className="btn-gold inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap px-4 py-2 text-xs font-bold"
            >
              <FileDown className="h-4 w-4" />
              Save as PDF
            </button>

            <button
              type="button"
              onClick={handlePrintNow}
              className="btn-navy inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap px-4 py-2 text-xs font-bold"
            >
              <Printer className="h-4 w-4 text-[#D4AF37]" />
              Print Now
            </button>

            <button
              type="button"
              onClick={handleShareWhatsApp}
              className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-[10px] bg-emerald-700 px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-emerald-800"
            >
              <MessageCircle className="h-4 w-4" />
              WhatsApp Summary
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close preview"
              className="btn-secondary ml-1 inline-flex h-10 w-10 items-center justify-center"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Preview Canvas */}
        <div className="flex-1 overflow-auto p-4 sm:p-8">
          <div className="mx-auto w-fit rounded-md bg-white p-2 shadow-2xl">
            <InvoiceSheet
              id="invoice-print-area"
              invoice={invoice}
              settings={settings}
              size={size}
              printLang={printLang}
            />
          </div>
        </div>
      </div>

      {/* Pure Vector Print-Only Output (Printed at 100% vector crispness via @media print) */}
      <div className="print-only-root hidden">
        <InvoiceSheet
          id="invoice-print-fallback"
          invoice={invoice}
          settings={settings}
          size={size}
          printLang={printLang}
        />
      </div>
    </>
  );
};
