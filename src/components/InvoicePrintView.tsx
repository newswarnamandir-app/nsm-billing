import React, { useEffect, useRef, useState } from 'react';
import { FileDown, Maximize2, MessageCircle, Minimize2, Printer, Scissors, X } from 'lucide-react';
import { Invoice, PrintSize, ShopSettings } from '../types';
import {
  buildWhatsAppSummaryText,
  buildWhatsAppUrl,
  formatDateDisplay,
  formatRs,
  getDefaultHsnForMetal,
  getInvoiceCashReceivedTotal,
  getMetalDisplayLabel,
  normalizeOldExchangeItems,
  normalizeSplitPayments,
  numberToIndianWords,
  round3,
} from '../utils/calculations';
import {
  buildMultiPagePdfFromElement,
  isInEmbeddedIframe,
  openPrintPopupFallback,
} from '../utils/printHelper';

export type InvoicePrintLanguage = 'en' | 'bn';

const DEFAULT_INVOICE_TERMS_BN = [
  'ডেলিভারির সময় কাউন্টারে গহনার বিশুদ্ধতা ও ওজন যাচাই করে নেবেন।',
  'বিক্রিত গহনা শোরুমের বিনিময় নীতিমালা অনুযায়ী পরিবর্তনযোগ্য।',
  'যেকোনো বিবাদ স্থানীয় বিচারব্যবস্থার অধীন।',
];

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
 * Triggers the browser's Pure Vector Print / Save-as-PDF engine synchronously inside the click gesture.
 * Primary action: synchronous window.print().
 * Automatic iframe-sandbox fallback: if inside an embedded iframe (window.self !== window.top)
 * or if window.print() is blocked, opens a clean about:blank print popup containing the cloned
 * #invoice-print-area + print stylesheet and triggers popup.print() automatically.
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
  const docTitle = `${safeInv}_${layoutSuffix}`;
  document.title = docTitle;
  document.body.classList.add('printing-invoice-active');

  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    document.title = prevTitle;
    document.body.classList.remove('printing-invoice-active');
    window.removeEventListener('afterprint', cleanup);
  };
  window.addEventListener('afterprint', cleanup, { once: true });

  if (mode === 'pdf') {
    onNotify?.(
      'Print dialog opened — choose "Save as PDF" at 100% scale for crisp text & Bengali.',
      'info'
    );
  }

  let nativeBeforePrintFired = false;
  const onBeforePrint = () => {
    nativeBeforePrintFired = true;
  };
  window.addEventListener('beforeprint', onBeforePrint, { once: true });

  const inIframe = isInEmbeddedIframe();
  let printBlocked = false;

  // Primary action: synchronous native window.print()
  try {
    window.print();
  } catch {
    printBlocked = true;
  } finally {
    window.removeEventListener('beforeprint', onBeforePrint);
  }

  // Automatic iframe-sandbox fallback: open clean about:blank print popup with cloned #invoice-print-area
  if (printBlocked || (inIframe && !nativeBeforePrintFired)) {
    const printNode =
      document.getElementById('invoice-print-area') ||
      document.getElementById('invoice-preview-sheet');
    openPrintPopupFallback(printNode, {
      title: docTitle,
      pageSize: 'A4',
      marginMm: 6,
      onNotify,
    });
    cleanup();
    return;
  }

  // Fallback cleanup in case afterprint does not fire in embedded preview
  window.setTimeout(cleanup, 4000);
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
  const exchangeRowCount =
    Array.isArray(invoice.oldExchangeItems) && invoice.oldExchangeItems.length > 0
      ? invoice.oldExchangeItems.length
      : Number(invoice.oldExchange?.grossWeight) > 0
        ? 1
        : 0;
  const extraPaymentRows = Math.max(
    0,
    (Array.isArray(invoice.paymentHistory) ? invoice.paymentHistory.length : 0) - 1
  );
  const isMultiItem = invoice.items.length + exchangeRowCount + extraPaymentRows > 4;
  const useCompactHalf = isHalf && !isMultiItem;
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
  const baseFontSize = useCompactHalf ? '9.5px' : '10.8px';
  const tableFontSize = useCompactHalf ? '8.8px' : '9.6px';
  const cellPad = useCompactHalf ? '2.5px 3px' : '4.5px 4px';

  const numFontStyle: React.CSSProperties = {
    fontFamily: sansFont,
    fontVariantNumeric: 'tabular-nums',
    whiteSpace: 'nowrap',
    wordSpacing: 'normal',
    letterSpacing: 'normal',
    overflow: 'hidden',
  };

  const splitPayments = normalizeSplitPayments(invoice).filter((row) => row.amount > 0);
  const hasMultipleModes = splitPayments.length > 1;
  const exchangeRows = normalizeOldExchangeItems(invoice);
  const totalExchangeValue =
    exchangeRows.length > 0
      ? Math.round(exchangeRows.reduce((sum, r) => sum + (Number(r.exchangeValue) || 0), 0))
      : Math.round(Number(invoice.oldExchange?.exchangeValue) || 0);
  const totalExchangeGrossWt =
    exchangeRows.length > 0
      ? round3(exchangeRows.reduce((sum, r) => sum + (Number(r.grossWeight) || 0), 0))
      : round3(Number(invoice.oldExchange?.grossWeight) || 0);

  const customTermsEn = (settings.invoiceTerms || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const customTermsBn = (settings.invoiceTermsBn || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const termsToRender = isBn
    ? customTermsBn.length > 0
      ? customTermsBn
      : DEFAULT_INVOICE_TERMS_BN
    : customTermsEn.length > 0
      ? customTermsEn
      : [
          'Purity and weight verified at counter at the time of delivery.',
          isTaxInvoice
            ? 'Goods once sold can be exchanged per showroom policy.'
            : 'Non-GST Cash Memo / Estimate for customer reference.',
        ];

  const shopNameBn = (settings.shopNameBn || '').trim();
  const visibleTerms = useCompactHalf ? termsToRender.slice(0, 3) : termsToRender;

  return (
    <div
      className="print-sheet-wrapper"
      style={{ width: '190mm', maxWidth: '100%', margin: '0 auto', backgroundColor: '#FFFFFF' }}
    >
      <div
        id={id}
        ref={sheetRef}
        className={
          invoice.items.length > 10
            ? isHalf
              ? 'print-layout-a4-half print-multi-page'
              : 'print-layout-a4-full print-multi-page'
            : isHalf
              ? 'print-layout-a4-half print-single-half'
              : 'print-layout-a4-full'
        }
        style={{
          position: 'relative',
          width: '100%',
          maxWidth: '190mm',
          ...(useCompactHalf
            ? {
                minHeight: '126mm',
                padding: '5.5mm 6.5mm',
              }
            : {
                minHeight: isHalf ? '130mm' : '242mm',
                padding: isHalf ? '5.5mm 6.5mm' : '8mm 9mm',
              }),
          boxSizing: 'border-box',
          backgroundColor: '#FFFFFF',
          color: '#0B132B',
          fontFamily: sansFont,
          fontSize: baseFontSize,
          lineHeight: useCompactHalf ? 1.28 : 1.4,
          wordSpacing: 'normal',
          letterSpacing: 'normal',
          border: '1.5px solid #B8860B',
          outline: '1px solid #E5D3B3',
          outlineOffset: '-4px',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          overflow: 'visible',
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
                  className="print-monogram"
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
                  className={isTaxInvoice ? 'print-dark-badge' : undefined}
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
            className="print-avoid-break"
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
                    ? `Rate NOT Locked (Adv < ${settings.minAdvanceLockPct ?? 60}% — Delivery Date Rate Applies)`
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

          {/* Items Table (Fixed Proportional Columns — Zero Horizontal Overflow & Repeating Headers) */}
          <div style={{ position: 'relative', marginBottom: isHalf ? '5px' : '11px' }}>
            <table
              className="print-sheet-table"
              style={{
                position: 'relative',
                zIndex: 1,
                width: '100%',
                maxWidth: '100%',
                borderCollapse: 'collapse',
                tableLayout: 'fixed',
                fontSize: tableFontSize,
                border: '1px solid #E5D3B3',
              }}
            >
              <thead className="print-dark-header">
                <tr style={{ backgroundColor: '#0B132B' }}>
                  <th style={{ padding: cellPad, textAlign: 'left', fontWeight: 700, color: '#F5E6C4', width: '3%' }}>
                    #
                  </th>
                  <th style={{ padding: cellPad, textAlign: 'left', fontWeight: 700, color: '#F5E6C4', width: '22%' }}>
                    {isBn ? 'বিবরণ ও HUID' : isEstimate ? 'Ordered Item' : 'Item & HUID'}
                  </th>
                  <th style={{ padding: cellPad, textAlign: 'right', fontWeight: 700, color: '#FFFFFF', width: '8.5%' }}>
                    {isEstimate ? 'Est. Gr.' : 'Gross'}
                  </th>
                  <th style={{ padding: cellPad, textAlign: 'right', fontWeight: 700, color: '#FFFFFF', width: '7%' }}>
                    Stone
                  </th>
                  <th style={{ padding: cellPad, textAlign: 'right', fontWeight: 700, color: '#F5E6C4', width: '8.5%' }}>
                    {isEstimate ? 'Est. Wt' : 'Net Wt'}
                  </th>
                  <th style={{ padding: cellPad, textAlign: 'right', fontWeight: 700, color: '#FFFFFF', width: '9%' }}>
                    {isEstimate ? (invoice.isRateLocked === false ? 'Est. Rate' : 'Lock Rate') : 'Rate'}
                  </th>
                  <th style={{ padding: cellPad, textAlign: 'right', fontWeight: 700, color: '#FFFFFF', width: '10.5%' }}>
                    Metal
                  </th>
                  <th style={{ padding: cellPad, textAlign: 'right', fontWeight: 700, color: '#FFFFFF', width: '10%' }}>
                    Making
                  </th>
                  <th style={{ padding: cellPad, textAlign: 'right', fontWeight: 700, color: '#FFFFFF', width: '7.5%' }}>
                    St/HM
                  </th>
                  <th style={{ padding: cellPad, textAlign: 'right', fontWeight: 700, color: '#F5E6C4', width: '14%' }}>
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
                          {isTaxInvoice
                            ? ` · HSN: ${item.hsnCode || getDefaultHsnForMetal(item.metalCategory)}`
                            : ''}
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
                        <div style={{ lineHeight: 1.15 }}>
                          {Math.round(Number(item.makingChargeAmount || 0)).toLocaleString('en-IN')}
                        </div>
                        <div style={{ fontSize: isHalf ? '6.8px' : '7.5px', color: '#6b7280', lineHeight: 1.1 }}>
                          ({item.makingChargeValue}{item.makingChargeUnit === '%' ? '%' : '/g'})
                        </div>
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
            className="print-avoid-break"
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
                  Rate NOT Locked (Advance below required {settings.minAdvanceLockPct ?? 60}% — Prevailing Delivery Date Rate Applies).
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

              {totalExchangeValue > 0 && (
                <div
                  style={{
                    backgroundColor: '#FEF9EC',
                    border: '1px solid #D4AF37',
                    borderRadius: '4px',
                    padding: isHalf ? '3.5px 7px' : '6px 9px',
                    marginBottom: isHalf ? '4px' : '8px',
                    fontSize: isHalf ? '7.8px' : '9px',
                    color: '#785106',
                    fontFamily: isBn ? bengaliFont : sansFont,
                  }}
                >
                  <div style={{ fontWeight: 700, marginBottom: exchangeRows.length > 1 ? '2px' : 0 }}>
                    {isBn ? 'পুরনো সোনা / রূপা বিনিময়:' : 'Old Gold & Silver Exchange:'}
                  </div>
                  {exchangeRows.length > 0 ? (
                    exchangeRows.map((row, idx) => (
                      <div key={row.id || idx} style={{ marginTop: idx > 0 ? '1px' : 0 }}>
                        • <strong>{row.metalType}</strong>:{' '}
                        {round3(Number(row.grossWeight) || 0).toFixed(3)}g @ {row.purityPercent}% × Rs.{' '}
                        {row.ratePerGm}/gm = <strong>{formatRs(row.exchangeValue)}</strong>
                      </div>
                    ))
                  ) : (
                    <div>
                      {round3(Number(invoice.oldExchange.grossWeight) || 0).toFixed(3)}g @{' '}
                      {invoice.oldExchange.purityPercent}% × Rs. {invoice.oldExchange.ratePerGm}/gm ={' '}
                      <strong>{formatRs(invoice.oldExchange.exchangeValue)}</strong>
                    </div>
                  )}
                </div>
              )}

              {/* Custom Invoice Terms & Conditions (English or Automatic Bengali) */}
              <div
                style={{
                  border: '1px solid #E5D3B3',
                  backgroundColor: '#FDFBF7',
                  borderRadius: '4px',
                  padding: isHalf ? '4px 7px' : '7px 10px',
                  fontSize: isHalf ? '7.5px' : '8.8px',
                  color: '#4B5563',
                  lineHeight: isHalf ? 1.32 : 1.48,
                  fontFamily: isBn ? bengaliFont : sansFont,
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
                  {totalExchangeValue > 0 && (
                    <tr>
                      <td
                        style={{
                          padding: '1.5px 4px 1.5px 0',
                          color: '#B8860B',
                          fontWeight: 700,
                          fontFamily: isBn ? bengaliFont : sansFont,
                        }}
                      >
                        {isBn ? 'বাদ: পুরনো সোনা / রূপা বিনিময়' : 'Less: Old Gold / Silver Exchange'}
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
                        -{formatRs(totalExchangeValue)}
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

        {/* Signatures & Certificate Footer (Anchored cleanly at bottom, never split across pages) */}
        <div className="print-avoid-break" style={{ marginTop: useCompactHalf ? '8px' : '22px' }}>
          {(totalExchangeValue > 0 || totalExchangeGrossWt > 0) && (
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
              <div
                style={{
                  width: '66%',
                  fontSize: isHalf ? '7.2px' : '8.5px',
                  color: '#5C5346',
                  lineHeight: 1.35,
                  fontFamily: isBn ? bengaliFont : sansFont,
                }}
              >
                {isBn ? (
                  <>
                    <strong style={{ color: '#0B132B' }}>পুরনো সোনা / রূপা বিনিময় ঘোষণা:</strong>{' '}
                    আমি এতদ্বারা ঘোষণা করছি যে বিনিময়কৃত পুরনো গহনা (মোট ওজন{' '}
                    <strong>{totalExchangeGrossWt.toFixed(3)}g</strong>, মূল্য{' '}
                    <strong>{formatRs(totalExchangeValue)}</strong>) আমার সম্পূর্ণ বৈধ ব্যক্তিগত সম্পত্তি।
                  </>
                ) : (
                  <>
                    <strong style={{ color: '#0B132B' }}>Old Gold / Silver Exchange Declaration:</strong>{' '}
                    I hereby declare that the exchanged old gold/silver ornament(s) weighing{' '}
                    <strong>{totalExchangeGrossWt.toFixed(3)}g</strong>{' '}
                    (credited <strong>{formatRs(totalExchangeValue)}</strong>) is my lawful personal property.
                  </>
                )}
              </div>
              <div style={{ textAlign: 'center', width: '30%' }}>
                <div
                  style={{
                    borderTop: '1px solid #8C6209',
                    paddingTop: '2.5px',
                    fontSize: isHalf ? '7.8px' : '9.2px',
                    fontWeight: 700,
                    color: '#785106',
                    fontFamily: isBn ? bengaliFont : sansFont,
                  }}
                >
                  {isBn ? 'বিনিময়কারীর স্বাক্ষর' : 'Old Metal Seller Signature'}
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

      {/* Subtle Cut Guide for single-half A4 invoice so shopkeeper can cut & reuse bottom half of A4 sheet */}
      {useCompactHalf && showCutGuide && (
        <div
          className="print-avoid-break"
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
  const [printLang, setPrintLang] = useState<InvoicePrintLanguage>(
    settings.reminderLanguage === 'bn' ? 'bn' : 'en'
  );
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [fitToScreen, setFitToScreen] = useState(true);
  const [previewWidth, setPreviewWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1024
  );
  const [sheetHeightPx, setSheetHeightPx] = useState<number>(600);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const sheetRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setSize(initialSize);
    setPrintLang(settings.reminderLanguage === 'bn' ? 'bn' : 'en');
  }, [initialSize, invoice?.invoiceNumber, settings.reminderLanguage]);

  useEffect(() => {
    if (!invoice) return;
    document.body.classList.add('invoice-preview-open');
    return () => {
      document.body.classList.remove('invoice-preview-open');
      document.body.classList.remove('printing-invoice-active');
    };
  }, [invoice]);

  useEffect(() => {
    const container = viewportRef.current;
    if (!container || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) {
        setPreviewWidth(entry.contentRect.width);
      }
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, [invoice?.invoiceNumber]);

  useEffect(() => {
    const sheet = sheetRef.current;
    if (!sheet || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) {
        setSheetHeightPx(Math.ceil(entry.contentRect.height) + 48);
      }
    });
    observer.observe(sheet);
    return () => observer.disconnect();
  }, [invoice?.invoiceNumber, size, printLang]);

  if (!invoice) return null;

  const isHalf = size === 'A5';
  const exchangeRowCount =
    Array.isArray(invoice.oldExchangeItems) && invoice.oldExchangeItems.length > 0
      ? invoice.oldExchangeItems.length
      : Number(invoice.oldExchange?.grossWeight) > 0
        ? 1
        : 0;
  const extraPaymentRows = Math.max(
    0,
    (Array.isArray(invoice.paymentHistory) ? invoice.paymentHistory.length : 0) - 1
  );
  const isMultiItem = invoice.items.length + exchangeRowCount + extraPaymentRows > 4;
  // 190mm at 96dpi ≈ 718px + 16px card padding = 734px
  const naturalSheetWidthPx = 734;
  const needsMobileScale = previewWidth < naturalSheetWidthPx + 16;
  const previewScale =
    fitToScreen && needsMobileScale
      ? Math.max(0.36, Math.min(1, (previewWidth - 16) / naturalSheetWidthPx))
      : 1;

  const handleSavePdfFile = async () => {
    const el = sheetRef.current;
    if (!el) {
      triggerVectorInvoicePrint(invoice.invoiceNumber, size, 'pdf', onNotify);
      return;
    }
    setDownloadingPdf(true);
    try {
      const pdf = await buildMultiPagePdfFromElement(el, {
        format: 'a4',
        scale: 2,
        marginMm: 6,
        targetElementId: 'invoice-preview-sheet',
        rasterizeBengali: printLang === 'bn' || Boolean(settings.shopNameBn?.trim()),
        stripBackgrounds: true,
      });
      const safeInv = (invoice.invoiceNumber || 'Invoice').replace(/[^a-zA-Z0-9_-]/g, '_');
      const layoutSuffix = size === 'A5' ? 'A4_Half' : 'A4_Full';
      pdf.save(`${safeInv}_${layoutSuffix}.pdf`);
      onNotify?.('Clean print-ready PDF downloaded (multi-page & background-stripped).', 'success');
    } catch {
      // Fallback to native vector browser Print-to-PDF
      triggerVectorInvoicePrint(invoice.invoiceNumber, size, 'pdf', onNotify);
    } finally {
      setDownloadingPdf(false);
    }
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
        {/* Modal Toolbar (pinned close button on mobile + compact controls) */}
        <div className="shrink-0 space-y-2.5 border-b border-[#D4AF37]/40 bg-white px-3.5 py-3 shadow-xs sm:px-6 sm:py-3.5">
          {/* Top Row: Title + Always-Visible Close Button */}
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h3 className="font-display truncate text-base font-bold text-[#0B132B] sm:text-lg">
                Print &amp; PDF Preview · {invoice.invoiceNumber}
              </h3>
              <p className="hidden text-[11px] text-[#6E6354] sm:block">
                {isHalf && isMultiItem
                  ? 'Multi-item bill auto-expanded so all rows & totals break cleanly across pages'
                  : isHalf
                    ? 'Top Half of A4 (190mm × 136mm) · Clean ink-saving print with zero background fills'
                    : 'Full A4 Certificate (190mm × 272mm) · Clean multi-page breaks & crisp Bengali script'}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close preview"
              className="btn-secondary inline-flex h-10 w-10 shrink-0 items-center justify-center"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* Controls Row: Paper Layout + Language + Mobile Fit Toggle + Action Buttons */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {/* Paper Layout Selector */}
              <div className="flex items-center rounded-lg border border-[#D6C7B2] bg-[#FAF7F2] p-0.5">
                <button
                  type="button"
                  onClick={() => setSize('A5')}
                  className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md px-2.5 py-1.5 text-xs font-bold transition-colors ${
                    isHalf
                      ? 'bg-[#0B132B] text-[#F5E6C4] shadow-xs'
                      : 'text-[#5C5346] hover:text-[#0B132B]'
                  }`}
                >
                  <Scissors className="h-3.5 w-3.5" />
                  A4 Half
                </button>
                <button
                  type="button"
                  onClick={() => setSize('A4')}
                  className={`whitespace-nowrap rounded-md px-2.5 py-1.5 text-xs font-bold transition-colors ${
                    !isHalf
                      ? 'bg-[#0B132B] text-[#F5E6C4] shadow-xs'
                      : 'text-[#5C5346] hover:text-[#0B132B]'
                  }`}
                >
                  A4 Full
                </button>
              </div>

              {/* Language Switcher (English | বাংলা) */}
              <div className="flex items-center rounded-lg border border-[#D6C7B2] bg-[#FAF7F2] p-0.5">
                <button
                  type="button"
                  onClick={() => setPrintLang('en')}
                  className={`whitespace-nowrap rounded-md px-2.5 py-1.5 text-xs font-bold transition-colors ${
                    printLang === 'en'
                      ? 'bg-[#0B132B] text-[#F5E6C4] shadow-xs'
                      : 'text-[#5C5346] hover:text-[#0B132B]'
                  }`}
                >
                  EN
                </button>
                <button
                  type="button"
                  onClick={() => setPrintLang('bn')}
                  className={`whitespace-nowrap rounded-md px-2.5 py-1.5 text-xs font-bold transition-colors ${
                    printLang === 'bn'
                      ? 'bg-[#0B132B] text-[#F5E6C4] shadow-xs'
                      : 'text-[#5C5346] hover:text-[#0B132B]'
                  }`}
                >
                  বাংলা
                </button>
              </div>

              {/* Mobile Fit-to-Width vs 100% Zoom Toggle */}
              {needsMobileScale && (
                <button
                  type="button"
                  onClick={() => setFitToScreen((prev) => !prev)}
                  className="inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-lg border border-[#D6C7B2] bg-[#FAF7F2] px-2.5 text-[11px] font-bold text-[#0B132B]"
                >
                  {fitToScreen ? (
                    <>
                      <Maximize2 className="h-3.5 w-3.5 text-[#B8860B]" />
                      100% Zoom
                    </>
                  ) : (
                    <>
                      <Minimize2 className="h-3.5 w-3.5 text-[#B8860B]" />
                      Fit Screen
                    </>
                  )}
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleSavePdfFile}
                disabled={downloadingPdf}
                className="btn-gold inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap px-3.5 py-1.5 text-xs font-bold disabled:opacity-60"
              >
                <FileDown className="h-4 w-4" />
                {downloadingPdf ? 'Preparing PDF...' : 'Save PDF'}
              </button>

              <button
                type="button"
                onClick={handlePrintNow}
                className="btn-navy inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap px-3.5 py-1.5 text-xs font-bold"
              >
                <Printer className="h-4 w-4 text-[#D4AF37]" />
                Print
              </button>

              <button
                type="button"
                onClick={handleShareWhatsApp}
                className="inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-[10px] bg-emerald-700 px-3.5 py-1.5 text-xs font-bold text-white transition-colors hover:bg-emerald-800"
              >
                <MessageCircle className="h-4 w-4" />
                WhatsApp
              </button>
            </div>
          </div>
        </div>

        {/* Preview Canvas (auto-scales to fit mobile screens cleanly with zero horizontal overflow) */}
        <div ref={viewportRef} className="min-h-0 flex-1 overflow-auto p-2 sm:p-8">
          <div
            className="mx-auto"
            style={
              previewScale < 1
                ? {
                    width: `${Math.round(naturalSheetWidthPx * previewScale)}px`,
                    height: `${Math.round(sheetHeightPx * previewScale)}px`,
                  }
                : { width: 'fit-content' }
            }
          >
            <div
              className="rounded-md bg-white p-2 shadow-2xl"
              style={
                previewScale < 1
                  ? {
                      width: `${naturalSheetWidthPx}px`,
                      transform: `scale(${previewScale})`,
                      transformOrigin: 'top left',
                    }
                  : { width: 'fit-content' }
              }
            >
              <InvoiceSheet
                id="invoice-preview-sheet"
                sheetRef={sheetRef}
                invoice={invoice}
                settings={settings}
                size={size}
                printLang={printLang}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Pure Vector Print-Only Output (Unique #invoice-print-area printed cleanly on 1 white page) */}
      <div className="print-only-root hidden">
        <InvoiceSheet
          id="invoice-print-area"
          invoice={invoice}
          settings={settings}
          size={size}
          printLang={printLang}
        />
      </div>
    </>
  );
};
