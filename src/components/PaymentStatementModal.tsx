import React, { useMemo, useRef, useState } from 'react';
import html2canvas from 'html2canvas';
import { jsPDF } from 'jspdf';
import { Download, MessageCircle, Printer, X } from 'lucide-react';
import { Invoice, PaymentHistoryEntry, PrintSize, ShopSettings } from '../types';
import {
  buildPaymentStatementWhatsAppText,
  buildPaymentStatementWhatsAppUrl,
  formatDateDisplay,
  formatRs,
  normalizePaymentHistory,
  round2,
  sumPaymentHistory,
} from '../utils/calculations';

interface PaymentStatementModalProps {
  invoice: Invoice | null;
  allCustomerInvoices?: Invoice[];
  settings: ShopSettings;
  onClose: () => void;
  onNotify?: (text: string, tone?: 'success' | 'info' | 'error') => void;
}

const PURE_HEX_STATEMENT_CSS = `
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

export const PaymentStatementModal: React.FC<PaymentStatementModalProps> = ({
  invoice,
  allCustomerInvoices,
  settings,
  onClose,
  onNotify,
}) => {
  const [size, setSize] = useState<PrintSize>(settings.defaultPrintSize || 'A5');
  const [selectedInvoiceNo, setSelectedInvoiceNo] = useState<string>(
    invoice?.invoiceNumber || ''
  );
  const [downloading, setDownloading] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const statementRef = useRef<HTMLDivElement | null>(null);

  const activeInvoice = useMemo(() => {
    if (allCustomerInvoices && allCustomerInvoices.length > 0 && selectedInvoiceNo) {
      return (
        allCustomerInvoices.find((b) => b.invoiceNumber === selectedInvoiceNo) ||
        allCustomerInvoices[0]
      );
    }
    return invoice;
  }, [allCustomerInvoices, invoice, selectedInvoiceNo]);

  if (!activeInvoice) return null;

  const history: PaymentHistoryEntry[] = normalizePaymentHistory(activeInvoice);
  const totalPaid = sumPaymentHistory(history);
  const grandTotal = round2(Number(activeInvoice.grandTotal) || 0);
  const remainingDue = round2(Math.max(0, grandTotal - totalPaid));
  const isPaidFull = remainingDue <= 0.01;

  const isA5 = size === 'A5';
  const containerWidth = isA5 ? '148mm' : '210mm';
  const innerPadding = isA5 ? '10mm' : '14mm';
  const baseFont = isA5 ? '10px' : '12px';

  const buildStatementPdf = async (): Promise<jsPDF> => {
    const el = statementRef.current;
    if (!el) throw new Error('Statement layout not ready.');

    const canvas = await html2canvas(el, {
      scale: 2,
      useCORS: true,
      allowTaint: true,
      backgroundColor: '#ffffff',
      logging: false,
      onclone: (clonedDoc) => {
        clonedDoc.querySelectorAll('style, link[rel="stylesheet"]').forEach((n) => n.remove());
        const styleEl = clonedDoc.createElement('style');
        styleEl.textContent = PURE_HEX_STATEMENT_CSS;
        clonedDoc.head.appendChild(styleEl);

        const target = clonedDoc.getElementById('payment-statement-print-area');
        if (target) {
          clonedDoc.body.style.backgroundColor = '#ffffff';
          clonedDoc.body.style.color = '#111827';
          target.style.boxShadow = 'none';
        }
      },
    });

    const imgData = canvas.toDataURL('image/jpeg', 0.98);
    const pdf = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: size === 'A5' ? 'a5' : 'a4',
    });

    const pageW = pdf.internal.pageSize.getWidth();
    const pageH = pdf.internal.pageSize.getHeight();
    const margin = 2;
    const maxW = pageW - margin * 2;
    const maxH = pageH - margin * 2;

    let drawW = maxW;
    let drawH = (canvas.height * drawW) / canvas.width;
    if (drawH > maxH) {
      drawH = maxH;
      drawW = (canvas.width * drawH) / canvas.height;
    }
    pdf.addImage(imgData, 'JPEG', (pageW - drawW) / 2, margin, drawW, drawH);
    return pdf;
  };

  const handleDownloadPdf = async () => {
    setDownloading(true);
    setErrorMsg(null);
    try {
      const pdf = await buildStatementPdf();
      pdf.save(`Statement_${activeInvoice.invoiceNumber}_${size}.pdf`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'PDF export failed.');
    } finally {
      setDownloading(false);
    }
  };

  const handleShareWhatsApp = async () => {
    setSharing(true);
    setErrorMsg(null);
    try {
      const pdf = await buildStatementPdf();
      const blob = pdf.output('blob');
      const safeInv = activeInvoice.invoiceNumber.replace(/[^a-zA-Z0-9_-]/g, '_');
      const safeName = (activeInvoice.customerName || 'Customer').replace(/[^a-zA-Z0-9_-]/g, '_');
      const filename = `Statement_${safeInv}_${safeName}.pdf`;
      const pdfFile = new File([blob], filename, { type: 'application/pdf' });
      const text = buildPaymentStatementWhatsAppText(activeInvoice, history, settings);

      if (
        typeof navigator !== 'undefined' &&
        typeof navigator.canShare === 'function' &&
        typeof navigator.share === 'function'
      ) {
        try {
          if (navigator.canShare({ files: [pdfFile] })) {
            await navigator.share({
              files: [pdfFile],
              title: 'Customer Payment Statement',
              text,
            });
            setSharing(false);
            return;
          }
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') {
            setSharing(false);
            return;
          }
        }
      }

      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);

      onNotify?.('Statement PDF downloaded! Drag & drop it into WhatsApp opening now...', 'info');
      const waUrl = buildPaymentStatementWhatsAppUrl(activeInvoice, history, settings);
      setTimeout(() => {
        window.open(waUrl, '_blank', 'noopener,noreferrer');
      }, 800);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'WhatsApp share failed.');
    } finally {
      setSharing(false);
    }
  };

  const handlePrint = () => {
    const el = statementRef.current;
    if (!el) return;
    const win = window.open('', '_blank', 'width=900,height=1000');
    if (!win) {
      window.print();
      return;
    }
    const pageRule =
      size === 'A5'
        ? '@page { size: A5 portrait; margin: 6mm; }'
        : '@page { size: A4 portrait; margin: 10mm; }';
    win.document.open();
    win.document.write(`<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>Payment Statement - ${activeInvoice.invoiceNumber}</title>
    <style>
      ${pageRule}
      ${PURE_HEX_STATEMENT_CSS}
      #payment-statement-print-area {
        width: 100% !important;
        max-width: 100% !important;
        padding: ${isA5 ? '4mm' : '6mm'} !important;
        border: 1px solid #d1d5db !important;
      }
    </style>
  </head>
  <body>
    ${el.outerHTML}
    <script>
      window.onload = function() {
        setTimeout(function() { window.focus(); window.print(); }, 250);
      };
    </script>
  </body>
</html>`);
    win.document.close();
  };

  return (
    <div className="no-print fixed inset-0 z-50 flex flex-col bg-[#0B132B]/85 backdrop-blur-xs">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#D4AF37]/40 bg-[#0B132B] px-4 py-3 text-white shadow-sm sm:px-6">
        <div className="flex flex-wrap items-center gap-3">
          <h3 className="font-display text-lg font-bold text-[#F5E6C4]">
            Customer Payment Statement
          </h3>

          {allCustomerInvoices && allCustomerInvoices.length > 1 && (
            <select
              value={activeInvoice.invoiceNumber}
              onChange={(e) => setSelectedInvoiceNo(e.target.value)}
              className="h-9 rounded-lg border border-[#D4AF37]/40 bg-white/10 px-2.5 font-mono text-xs font-bold text-[#F5E6C4] focus:border-[#D4AF37] focus:outline-none"
            >
              {allCustomerInvoices.map((inv) => (
                <option key={inv.invoiceNumber} value={inv.invoiceNumber} className="bg-[#0B132B] text-white">
                  {inv.invoiceNumber} ({formatDateDisplay(inv.date)})
                </option>
              ))}
            </select>
          )}

          <div className="flex items-center rounded-lg border border-[#D4AF37]/30 bg-white/10 p-0.5">
            <button
              type="button"
              onClick={() => setSize('A5')}
              className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-bold transition-colors ${
                size === 'A5'
                  ? 'bg-[#D4AF37] text-[#0B132B] shadow-xs'
                  : 'text-[#C7CDD8] hover:text-white'
              }`}
            >
              A5
            </button>
            <button
              type="button"
              onClick={() => setSize('A4')}
              className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-bold transition-colors ${
                size === 'A4'
                  ? 'bg-[#D4AF37] text-[#0B132B] shadow-xs'
                  : 'text-[#C7CDD8] hover:text-white'
              }`}
            >
              A4
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleDownloadPdf}
            disabled={downloading}
            className="btn-gold inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-lg px-4 py-2 text-xs font-bold disabled:opacity-60"
          >
            <Download className="h-4 w-4" />
            {downloading ? 'Generating PDF...' : 'Download Statement PDF'}
          </button>

          <button
            type="button"
            onClick={handlePrint}
            className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#D4AF37]/50 bg-white/10 px-4 py-2 text-xs font-bold text-[#F5E6C4] hover:bg-white/20"
          >
            <Printer className="h-4 w-4 text-[#D4AF37]" />
            Print Statement
          </button>

          <button
            type="button"
            onClick={handleShareWhatsApp}
            disabled={sharing}
            className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-lg bg-emerald-700 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-60"
          >
            <MessageCircle className="h-4 w-4" />
            {sharing ? 'Preparing...' : 'Share Statement on WhatsApp'}
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close statement"
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[#D4AF37]/30 text-[#F5E6C4]/80 hover:bg-white/10 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="bg-red-50 px-6 py-2 text-xs font-semibold text-red-700">{errorMsg}</div>
      )}

      {/* Pure HEX Printable Statement */}
      <div className="flex-1 overflow-auto bg-[#FAF7F2]/15 p-4 sm:p-8">
        <div className="mx-auto w-fit shadow-2xl">
          <div
            id="payment-statement-print-area"
            ref={statementRef}
            style={{
              width: containerWidth,
              maxWidth: '100%',
              backgroundColor: '#ffffff',
              color: '#111827',
              fontFamily: 'Arial, Helvetica, sans-serif',
              fontSize: baseFont,
              lineHeight: 1.4,
              padding: innerPadding,
              border: '1px solid #d1d5db',
              boxSizing: 'border-box',
              margin: '0 auto',
            }}
          >
            {/* Shop Header */}
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'flex-start',
                borderBottom: '2px solid #b45309',
                paddingBottom: isA5 ? '8px' : '12px',
                marginBottom: isA5 ? '10px' : '14px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', maxWidth: '66%' }}>
                {settings.shopLogoBase64 ? (
                  <img
                    src={settings.shopLogoBase64}
                    alt={settings.shopName}
                    referrerPolicy="no-referrer"
                    style={{
                      width: isA5 ? '38px' : '50px',
                      height: isA5 ? '38px' : '50px',
                      objectFit: 'contain',
                      border: '1px solid #e5e7eb',
                      borderRadius: '4px',
                      padding: '2px',
                    }}
                  />
                ) : (
                  <div
                    style={{
                      width: isA5 ? '36px' : '46px',
                      height: isA5 ? '36px' : '46px',
                      borderRadius: '6px',
                      backgroundColor: '#fffbeb',
                      border: '1px solid #b45309',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: '#b45309',
                      fontWeight: 700,
                      fontSize: isA5 ? '15px' : '19px',
                      flexShrink: 0,
                    }}
                  >
                    {(settings.shopName || 'S').charAt(0).toUpperCase()}
                  </div>
                )}
                <div>
                  <div style={{ fontSize: isA5 ? '14px' : '18px', fontWeight: 800, color: '#0f172a' }}>
                    {settings.shopName}
                  </div>
                  <div style={{ fontSize: isA5 ? '8.5px' : '10px', color: '#374151', marginTop: '2px' }}>
                    {settings.address}
                  </div>
                  <div style={{ fontSize: isA5 ? '8.5px' : '10px', color: '#374151' }}>
                    Ph: {settings.phone}
                  </div>
                </div>
              </div>

              <div style={{ textAlign: 'right' }}>
                <div
                  style={{
                    display: 'inline-block',
                    backgroundColor: '#0f172a',
                    color: '#fcd34d',
                    padding: isA5 ? '4px 8px' : '5px 10px',
                    fontSize: isA5 ? '8.5px' : '10px',
                    fontWeight: 700,
                    borderRadius: '4px',
                    letterSpacing: '0.03em',
                  }}
                >
                  PAYMENT STATEMENT
                </div>
                <div style={{ fontSize: isA5 ? '8.5px' : '10px', color: '#4b5563', marginTop: '5px' }}>
                  Generated: {formatDateDisplay(new Date().toISOString().slice(0, 10))}
                </div>
              </div>
            </div>

            {/* Customer & Order Meta Box */}
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                backgroundColor: '#f9fafb',
                border: '1px solid #d1d5db',
                borderRadius: '4px',
                padding: isA5 ? '7px 10px' : '10px 14px',
                marginBottom: isA5 ? '10px' : '14px',
              }}
            >
              <div>
                <div style={{ fontSize: isA5 ? '8px' : '9.5px', color: '#6b7280', fontWeight: 700 }}>
                  Customer Details
                </div>
                <div style={{ fontSize: isA5 ? '11px' : '13px', fontWeight: 800, color: '#111827' }}>
                  {activeInvoice.customerName || 'Walk-in Customer'}
                </div>
                <div style={{ fontSize: isA5 ? '9px' : '10.5px', color: '#374151' }}>
                  Mobile: {activeInvoice.customerMobile || '—'}
                  {activeInvoice.customerId ? `  |  Customer ID: ${activeInvoice.customerId}` : ''}
                </div>
              </div>

              <div style={{ textAlign: 'right' }}>
                <div style={{ fontSize: isA5 ? '8px' : '9.5px', color: '#6b7280', fontWeight: 700 }}>
                  Order / Invoice Reference
                </div>
                <div style={{ fontSize: isA5 ? '10.5px' : '12.5px', fontWeight: 800, color: '#0f172a' }}>
                  {activeInvoice.invoiceNumber}
                </div>
                <div style={{ fontSize: isA5 ? '8.5px' : '10px', color: '#374151' }}>
                  Order Date: {formatDateDisplay(activeInvoice.date)}
                </div>
                {activeInvoice.billMode === 'ESTIMATE' && activeInvoice.expectedDeliveryDate && (
                  <div style={{ fontSize: isA5 ? '8.5px' : '10px', color: '#b45309', fontWeight: 700 }}>
                    Expected Delivery: {formatDateDisplay(activeInvoice.expectedDeliveryDate)}
                  </div>
                )}
              </div>
            </div>

            {/* Itemized Payment History Table */}
            <table
              style={{
                width: '100%',
                borderCollapse: 'collapse',
                marginBottom: isA5 ? '10px' : '14px',
                fontSize: isA5 ? '9.5px' : '11px',
              }}
            >
              <thead>
                <tr
                  style={{
                    backgroundColor: '#0f172a',
                    color: '#ffffff',
                  }}
                >
                  <th style={{ padding: isA5 ? '5px 6px' : '7px 8px', textAlign: 'left', width: '8%' }}>
                    Sl
                  </th>
                  <th style={{ padding: isA5 ? '5px 6px' : '7px 8px', textAlign: 'left', width: '20%' }}>
                    Date
                  </th>
                  <th style={{ padding: isA5 ? '5px 6px' : '7px 8px', textAlign: 'left', width: '20%' }}>
                    Payment Mode
                  </th>
                  <th style={{ padding: isA5 ? '5px 6px' : '7px 8px', textAlign: 'left', width: '30%' }}>
                    Remarks
                  </th>
                  <th style={{ padding: isA5 ? '5px 6px' : '7px 8px', textAlign: 'right', width: '22%' }}>
                    Amount Paid
                  </th>
                </tr>
              </thead>
              <tbody>
                {history.length === 0 ? (
                  <tr>
                    <td
                      colSpan={5}
                      style={{
                        padding: '12px',
                        textAlign: 'center',
                        color: '#6b7280',
                        borderBottom: '1px solid #e5e7eb',
                      }}
                    >
                      No payments recorded yet.
                    </td>
                  </tr>
                ) : (
                  history.map((item, idx) => (
                    <tr key={item.id || idx} style={{ borderBottom: '1px solid #e5e7eb' }}>
                      <td style={{ padding: isA5 ? '5px 6px' : '7px 8px', color: '#4b5563' }}>
                        {idx + 1}
                      </td>
                      <td style={{ padding: isA5 ? '5px 6px' : '7px 8px' }}>
                        {formatDateDisplay(item.date)}
                      </td>
                      <td style={{ padding: isA5 ? '5px 6px' : '7px 8px', fontWeight: 700 }}>
                        {item.mode}
                      </td>
                      <td style={{ padding: isA5 ? '5px 6px' : '7px 8px', color: '#374151' }}>
                        {item.note || 'Installment / Payment'}
                      </td>
                      <td
                        style={{
                          padding: isA5 ? '5px 6px' : '7px 8px',
                          textAlign: 'right',
                          fontWeight: 700,
                          color: '#111827',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {formatRs(item.amount)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>

            {/* Summary Box */}
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'flex-start',
                gap: '12px',
              }}
            >
              <div style={{ width: '48%' }}>
                <div
                  style={{
                    display: 'inline-block',
                    padding: '6px 12px',
                    borderRadius: '4px',
                    border: isPaidFull ? '1px solid #15803d' : '1px solid #dc2626',
                    backgroundColor: isPaidFull ? '#f0fdf4' : '#fef2f2',
                    color: isPaidFull ? '#15803d' : '#dc2626',
                    fontWeight: 800,
                    fontSize: isA5 ? '10px' : '11.5px',
                  }}
                >
                  {isPaidFull ? 'PAID IN FULL' : 'BALANCE PENDING'}
                </div>
                <div style={{ marginTop: '8px', fontSize: isA5 ? '8.5px' : '10px', color: '#4b5563' }}>
                  • Computer-generated payment ledger statement for {activeInvoice.invoiceNumber}.
                </div>
              </div>

              <div
                style={{
                  width: '50%',
                  backgroundColor: '#f9fafb',
                  border: '1px solid #d1d5db',
                  borderRadius: '4px',
                  padding: isA5 ? '8px 10px' : '10px 12px',
                }}
              >
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: isA5 ? '9.5px' : '11px' }}>
                  <tbody>
                    <tr>
                      <td style={{ padding: '3px 0', color: '#374151' }}>Total Bill / Order Value</td>
                      <td style={{ padding: '3px 0', textAlign: 'right', fontWeight: 700, whiteSpace: 'nowrap' }}>
                        {formatRs(grandTotal)}
                      </td>
                    </tr>
                    <tr>
                      <td style={{ padding: '3px 0', color: '#15803d', fontWeight: 700 }}>
                        Total Amount Paid
                      </td>
                      <td
                        style={{
                          padding: '3px 0',
                          textAlign: 'right',
                          fontWeight: 800,
                          color: '#15803d',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {formatRs(totalPaid)}
                      </td>
                    </tr>
                    <tr style={{ borderTop: '1px solid #d1d5db' }}>
                      <td
                        style={{
                          padding: '5px 0 2px',
                          fontWeight: 800,
                          color: remainingDue > 0 ? '#dc2626' : '#15803d',
                        }}
                      >
                        Remaining Balance Due
                      </td>
                      <td
                        style={{
                          padding: '5px 0 2px',
                          textAlign: 'right',
                          fontWeight: 800,
                          fontSize: isA5 ? '10.5px' : '12.5px',
                          color: remainingDue > 0 ? '#dc2626' : '#15803d',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {formatRs(remainingDue)}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            {/* Signatory */}
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: isA5 ? '22px' : '32px' }}>
              <div style={{ textAlign: 'center', width: '42%' }}>
                <div
                  style={{
                    borderTop: '1px solid #9ca3af',
                    paddingTop: '4px',
                    fontSize: isA5 ? '8.5px' : '10px',
                    fontWeight: 700,
                    color: '#111827',
                  }}
                >
                  For {settings.shopName}
                </div>
                <div style={{ fontSize: isA5 ? '7.5px' : '9px', color: '#6b7280' }}>
                  Authorised Signatory
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
