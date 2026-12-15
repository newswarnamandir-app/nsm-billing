import html2canvas from 'html2canvas';
import { jsPDF } from 'jspdf';
import { rasterizeBengaliNodesInClone } from './bengaliCanvas';

export interface PrintElementOptions {
  title?: string;
  pageSize?: 'A4' | 'A5';
  marginMm?: number;
  extraCss?: string;
  onNotify?: (text: string, tone?: 'success' | 'info' | 'error') => void;
}

const PRINT_STAGE_ID = 'app-print-stage';
const PRINT_PAGE_STYLE_ID = 'app-dynamic-print-page-style';
export const IFRAME_PRINT_TOAST_MESSAGE =
  'If preview blocks printing, test on live Netlify URL or allow popups';

export function isInEmbeddedIframe(): boolean {
  try {
    return typeof window !== 'undefined' && window.self !== window.top;
  } catch {
    return true;
  }
}

function escapeHtmlText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Opens a clean about:blank print popup containing the cloned printable node
 * plus all active document stylesheets and print rules, then triggers popup.print().
 * Used automatically as a fallback when running inside a sandboxed iframe
 * (window.self !== window.top) or if window.print() is blocked.
 */
export function openPrintPopupFallback(
  sourceEl: HTMLElement | null,
  options: PrintElementOptions = {}
): boolean {
  if (!sourceEl || typeof window === 'undefined' || typeof document === 'undefined') {
    return false;
  }

  const {
    title = document.title || 'Print Document',
    pageSize = 'A4',
    marginMm = 6,
    extraCss = '',
    onNotify,
  } = options;

  let popup: Window | null = null;
  try {
    popup = window.open('', '_blank');
  } catch {
    popup = null;
  }

  onNotify?.(IFRAME_PRINT_TOAST_MESSAGE, 'info');

  if (!popup) {
    return false;
  }

  try {
    const popupDoc = popup.document;
    popupDoc.open();
    popupDoc.write(
      `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" /><title>${escapeHtmlText(
        title
      )}</title></head><body style="margin:0;padding:0;background:#ffffff;color:#0B132B;"></body></html>`
    );
    popupDoc.close();

    // Clone all active stylesheets & Google Fonts links from the host document
    const hostHeadNodes = document.querySelectorAll('link[rel="stylesheet"], style');
    hostHeadNodes.forEach((node) => {
      try {
        popupDoc.head.appendChild(popupDoc.importNode(node, true));
      } catch {
        // Ignore cross-origin or non-cloneable nodes
      }
    });

    // Inject crisp popup print layout rules
    const printStyle = popupDoc.createElement('style');
    printStyle.textContent = `
      @page {
        size: ${pageSize} portrait;
        margin: ${marginMm}mm;
      }
      html, body {
        margin: 0 !important;
        padding: 0 !important;
        background: #ffffff !important;
        color: #0B132B !important;
        width: 100% !important;
        height: auto !important;
        min-height: 0 !important;
      }
      .print-only-root,
      .print-only-root.hidden {
        display: block !important;
        visibility: visible !important;
        position: static !important;
        width: 100% !important;
      }
      #invoice-print-area,
      #${PRINT_STAGE_ID} {
        display: block !important;
        margin: 0 auto !important;
        background: #ffffff !important;
      }
      @media print {
        .no-print {
          display: none !important;
        }
      }
      ${extraCss}
    `;
    popupDoc.head.appendChild(printStyle);

    // Clone the printable DOM node safely via importNode
    const importedNode = popupDoc.importNode(sourceEl, true) as HTMLElement;
    importedNode.classList.remove('hidden');
    importedNode.style.display = 'block';
    importedNode.style.visibility = 'visible';
    importedNode.style.margin = '0 auto';
    popupDoc.body.appendChild(importedNode);

    const triggerPopupPrint = () => {
      try {
        popup?.focus();
        popup?.print();
      } catch {
        // Popup may have been closed by user
      }
    };

    popup.addEventListener(
      'afterprint',
      () => {
        try {
          popup?.close();
        } catch {
          // ignore
        }
      },
      { once: true }
    );

    // Wait briefly for stylesheets/fonts/images in popup to paint before invoking print
    const fontsReady = popupDoc.fonts?.ready;
    if (fontsReady) {
      Promise.race([
        fontsReady,
        new Promise((resolve) => window.setTimeout(resolve, 450)),
      ]).finally(() => {
        window.setTimeout(triggerPopupPrint, 120);
      });
    } else {
      window.setTimeout(triggerPopupPrint, 250);
    }

    return true;
  } catch {
    try {
      popup.close();
    } catch {
      // ignore
    }
    return false;
  }
}

/**
 * Prints any printable DOM node cleanly in-place via synchronous window.print().
 * Automatically falls back to a clean about:blank print popup window when running
 * inside a sandboxed iframe (window.self !== window.top) or if window.print() is blocked.
 */
export function printElementInPlace(
  sourceEl: HTMLElement | null,
  options: PrintElementOptions = {}
): void {
  if (!sourceEl || typeof document === 'undefined') return;

  const {
    title,
    pageSize = 'A4',
    marginMm = 8,
    extraCss = '',
    onNotify,
  } = options;

  // Clean up any previous leftover stage
  document.getElementById(PRINT_STAGE_ID)?.remove();
  document.getElementById(PRINT_PAGE_STYLE_ID)?.remove();

  const stage = document.createElement('div');
  stage.id = PRINT_STAGE_ID;
  stage.className = 'print-only-root print-stage-root';

  const clone = sourceEl.cloneNode(true) as HTMLElement;
  clone.style.width = '100%';
  clone.style.maxWidth = pageSize === 'A5' ? '138mm' : '190mm';
  clone.style.margin = '0 auto';
  clone.style.boxShadow = 'none';
  clone.style.height = 'auto';
  clone.style.maxHeight = 'none';
  clone.style.overflow = 'visible';
  stage.appendChild(clone);
  document.body.appendChild(stage);

  const pageStyle = document.createElement('style');
  pageStyle.id = PRINT_PAGE_STYLE_ID;
  pageStyle.textContent = `
    @page {
      size: ${pageSize} portrait;
      margin: ${marginMm}mm;
    }
    @media print {
      body.printing-stage-active > *:not(#${PRINT_STAGE_ID}) {
        display: none !important;
      }
      #${PRINT_STAGE_ID} {
        display: block !important;
        width: 100% !important;
        margin: 0 !important;
        padding: 0 !important;
        background: #ffffff !important;
      }
      ${extraCss}
    }
  `;
  document.head.appendChild(pageStyle);

  const prevTitle = document.title;
  if (title) {
    document.title = title;
  }
  document.body.classList.add('printing-stage-active');

  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    document.body.classList.remove('printing-stage-active');
    document.getElementById(PRINT_STAGE_ID)?.remove();
    document.getElementById(PRINT_PAGE_STYLE_ID)?.remove();
    document.title = prevTitle;
    window.removeEventListener('afterprint', cleanup);
  };

  window.addEventListener('afterprint', cleanup);

  let nativeBeforePrintFired = false;
  const onBeforePrint = () => {
    nativeBeforePrintFired = true;
  };
  window.addEventListener('beforeprint', onBeforePrint, { once: true });

  const inIframe = isInEmbeddedIframe();
  let printBlocked = false;

  // Primary action: synchronous native window.print() inside the click gesture
  try {
    window.print();
  } catch {
    printBlocked = true;
  } finally {
    window.removeEventListener('beforeprint', onBeforePrint);
  }

  // Automatic iframe-sandbox fallback: open clean about:blank print popup with cloned #app-print-stage
  if (printBlocked || (inIframe && !nativeBeforePrintFired)) {
    openPrintPopupFallback(stage, {
      title,
      pageSize,
      marginMm,
      extraCss,
      onNotify,
    });
    cleanup();
    return;
  }

  // Fallback cleanup if afterprint does not fire in embedded/mobile preview
  window.setTimeout(cleanup, 4000);
}

export interface MultiPagePdfOptions {
  format?: 'a4' | 'a5';
  scale?: number;
  marginMm?: number;
  extraCss?: string;
  targetElementId?: string;
  rasterizeBengali?: boolean;
  stripBackgrounds?: boolean;
}

const PDF_CLEAN_PRINT_CSS = `
  *, *::before, *::after {
    box-sizing: border-box !important;
    box-shadow: none !important;
  }
  html, body {
    margin: 0 !important;
    padding: 0 !important;
    background: #ffffff !important;
    color: #0B132B !important;
    word-spacing: normal !important;
    letter-spacing: normal !important;
  }
  table {
    width: 100% !important;
    border-collapse: collapse !important;
    table-layout: fixed !important;
  }
  th, td {
    overflow-wrap: anywhere !important;
    word-break: break-word !important;
  }
`;

const PDF_STRIP_BG_CSS = `
  .print-strip-bg,
  .print-dark-header,
  .print-dark-header tr,
  .print-dark-header th,
  .print-dark-badge,
  .print-monogram {
    background: #ffffff !important;
    background-color: #ffffff !important;
    background-image: none !important;
  }
  .print-dark-header th {
    color: #0B132B !important;
    border-top: 1.5px solid #0B132B !important;
    border-bottom: 1.5px solid #0B132B !important;
  }
  .print-dark-badge,
  .print-monogram {
    color: #0B132B !important;
    border: 1.5px solid #0B132B !important;
  }
`;

/**
 * Renders any printable sheet into a crisp, mobile-safe multi-page jsPDF document.
 * Forces a desktop-width capture viewport so 360px mobile screens never clip columns,
 * and slices tall multi-item tables cleanly across multiple pages instead of shrinking.
 */
export async function buildMultiPagePdfFromElement(
  sourceEl: HTMLElement,
  options: MultiPagePdfOptions = {}
): Promise<jsPDF> {
  const {
    format = 'a4',
    scale = 2,
    marginMm = 6,
    extraCss = '',
    targetElementId,
    rasterizeBengali = false,
    stripBackgrounds = true,
  } = options;

  if (typeof document !== 'undefined' && document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // proceed
    }
  }

  const captureWidth = Math.max(sourceEl.scrollWidth, sourceEl.offsetWidth, format === 'a5' ? 600 : 794);

  const canvas = await html2canvas(sourceEl, {
    scale,
    useCORS: true,
    allowTaint: true,
    backgroundColor: '#ffffff',
    logging: false,
    windowWidth: captureWidth + 40,
    onclone: (clonedDoc) => {
      clonedDoc.querySelectorAll('style, link[rel="stylesheet"]').forEach((n) => n.remove());
      const styleEl = clonedDoc.createElement('style');
      styleEl.textContent = `${PDF_CLEAN_PRINT_CSS}\n${stripBackgrounds ? PDF_STRIP_BG_CSS : ''}\n${extraCss}`;
      clonedDoc.head.appendChild(styleEl);

      const target = targetElementId
        ? clonedDoc.getElementById(targetElementId)
        : (clonedDoc.body.firstElementChild as HTMLElement | null);

      clonedDoc.body.style.backgroundColor = '#ffffff';
      clonedDoc.body.style.color = '#0B132B';

      if (target) {
        target.style.boxShadow = 'none';
        target.style.backgroundColor = '#ffffff';
        target.style.overflow = 'visible';
        target.style.height = 'auto';
        target.style.maxHeight = 'none';
        if (stripBackgrounds) {
          target.querySelectorAll<HTMLElement>('*').forEach((node) => {
            const bg = node.style.backgroundColor;
            if (bg && bg !== 'transparent' && bg !== 'rgb(255, 255, 255)' && bg !== '#ffffff' && bg !== '#FFFFFF') {
              const lowerBg = bg.toLowerCase();
              const isDarkNavy =
                lowerBg.includes('11, 19, 43') ||
                lowerBg === '#0b132b' ||
                lowerBg.includes('15, 23, 42') ||
                lowerBg === '#0f172a';
              node.style.backgroundColor = '#ffffff';
              node.style.backgroundImage = 'none';
              if (isDarkNavy) {
                node.style.color = '#0B132B';
                node.style.borderColor = '#0B132B';
                node.querySelectorAll<HTMLElement>('th, td, span, div').forEach((child) => {
                  child.style.color = '#0B132B';
                });
              }
            }
          });
        }
        if (rasterizeBengali) {
          rasterizeBengaliNodesInClone(target);
        }
      }
    },
  });

  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format,
  });

  const pageW = pdf.internal.pageSize.getWidth();
  const pageH = pdf.internal.pageSize.getHeight();
  const usableW = pageW - marginMm * 2;
  const usableH = pageH - marginMm * 2;

  const imgWidthMm = usableW;
  const totalHeightMm = (canvas.height * imgWidthMm) / canvas.width;

  // Fits comfortably on a single page
  if (totalHeightMm <= usableH + 1) {
    const imgData = canvas.toDataURL('image/jpeg', 0.96);
    pdf.addImage(imgData, 'JPEG', marginMm, marginMm, imgWidthMm, Math.min(totalHeightMm, usableH));
    return pdf;
  }

  // Clean multi-page slicing (never shrinks tall invoices/statements into unreadable text)
  const pxPerMm = canvas.width / imgWidthMm;
  const pageHeightPx = Math.floor(usableH * pxPerMm);
  let yOffsetPx = 0;
  let pageIndex = 0;

  while (yOffsetPx < canvas.height) {
    const sliceHeightPx = Math.min(pageHeightPx, canvas.height - yOffsetPx);
    const sliceCanvas = document.createElement('canvas');
    sliceCanvas.width = canvas.width;
    sliceCanvas.height = sliceHeightPx;

    const ctx = sliceCanvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, sliceCanvas.width, sliceCanvas.height);
      ctx.drawImage(
        canvas,
        0,
        yOffsetPx,
        canvas.width,
        sliceHeightPx,
        0,
        0,
        canvas.width,
        sliceHeightPx
      );
    }

    if (pageIndex > 0) {
      pdf.addPage();
    }
    const sliceHeightMm = sliceHeightPx / pxPerMm;
    const sliceData = sliceCanvas.toDataURL('image/jpeg', 0.96);
    pdf.addImage(sliceData, 'JPEG', marginMm, marginMm, imgWidthMm, sliceHeightMm);

    yOffsetPx += sliceHeightPx;
    pageIndex += 1;
  }

  return pdf;
}
