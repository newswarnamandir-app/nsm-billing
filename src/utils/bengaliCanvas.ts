/**
 * Offscreen HTML5 Canvas rasterizer for Bengali Unicode strings during html2canvas PDF capture.
 * Browser native printing (`window.print()`) uses crisp vector fonts directly;
 * html2canvas sometimes drops Bengali conjuncts (juktakkhor like "স্বর্ণ") when painting DOM text,
 * so replacing `[data-bengali-text]` nodes in html2canvas's cloned DOM with high-DPI canvas PNGs
 * guarantees zero dropped conjuncts in downloaded & WhatsApp-shared PDFs.
 */

export function containsBengali(text: string): boolean {
  return /[\u0980-\u09FF]/.test(text || '');
}

export function renderBengaliTextToDataUrl(params: {
  text: string;
  fontSizePx: number;
  fontWeight?: string | number;
  color?: string;
  maxWidthPx?: number;
  textAlign?: 'left' | 'right' | 'center';
  lineHeightRatio?: number;
}): { dataUrl: string; widthCss: number; heightCss: number } | null {
  if (typeof document === 'undefined' || !params.text.trim()) return null;

  const dpr = 3; // Crisp 3x rasterization for sharp PDF output
  const fontSize = Math.max(8, params.fontSizePx || 14);
  const weight = params.fontWeight || 700;
  const color = params.color || '#0B132B';
  const lineHeight = Math.ceil(fontSize * (params.lineHeightRatio || 1.38));
  const fontSpec = `${weight} ${fontSize}px "Noto Sans Bengali", "Hind Siliguri", "SolaimanLipi", "Vrinda", sans-serif`;

  const measureCanvas = document.createElement('canvas');
  const mCtx = measureCanvas.getContext('2d');
  if (!mCtx) return null;
  mCtx.font = fontSpec;

  const rawLines = params.text.split(/\r?\n/);
  const wrappedLines: string[] = [];
  const maxWidth = params.maxWidthPx && params.maxWidthPx > 20 ? params.maxWidthPx : 0;

  for (const rawLine of rawLines) {
    if (!maxWidth) {
      wrappedLines.push(rawLine);
      continue;
    }
    const words = rawLine.split(/\s+/);
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (mCtx.measureText(candidate).width <= maxWidth || !current) {
        current = candidate;
      } else {
        wrappedLines.push(current);
        current = word;
      }
    }
    if (current || rawLine === '') {
      wrappedLines.push(current);
    }
  }

  let measuredMaxW = 0;
  for (const line of wrappedLines) {
    const w = mCtx.measureText(line).width;
    if (w > measuredMaxW) measuredMaxW = w;
  }

  const widthCss = Math.ceil(Math.max(measuredMaxW + 6, 12));
  const heightCss = Math.ceil(Math.max(wrappedLines.length * lineHeight + 4, lineHeight + 2));

  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(widthCss * dpr);
  canvas.height = Math.ceil(heightCss * dpr);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, widthCss, heightCss);
  ctx.font = fontSpec;
  ctx.fillStyle = color;
  ctx.textBaseline = 'middle';

  const align = params.textAlign || 'left';
  ctx.textAlign = align;
  const xPos = align === 'right' ? widthCss - 3 : align === 'center' ? widthCss / 2 : 2;

  wrappedLines.forEach((line, idx) => {
    const yPos = idx * lineHeight + lineHeight / 2 + 1;
    ctx.fillText(line, xPos, yPos);
  });

  return {
    dataUrl: canvas.toDataURL('image/png'),
    widthCss,
    heightCss,
  };
}

/**
 * Inside html2canvas's `onclone` callback, converts any element with `data-bengali-text`
 * (or any leaf text element containing Bengali script) into a crisp canvas-rendered `<img>`
 * so Bengali conjuncts like "স্বর্ণ" never break or drop characters in PDFs.
 */
export function rasterizeBengaliNodesInClone(rootEl: HTMLElement): void {
  const doc = rootEl.ownerDocument;
  if (!doc) return;

  const markedNodes = Array.from(rootEl.querySelectorAll<HTMLElement>('[data-bengali-text]'));
  const visited = new Set<HTMLElement>(markedNodes);

  // Also catch any leaf elements inside rootEl containing Bengali characters (e.g., customer/item names)
  const allElements = Array.from(rootEl.querySelectorAll<HTMLElement>('*'));
  for (const el of allElements) {
    if (visited.has(el)) continue;
    if (el.children.length === 0 && el.textContent && containsBengali(el.textContent)) {
      markedNodes.push(el);
      visited.add(el);
    }
  }

  for (const el of markedNodes) {
    const rawText = (el.getAttribute('data-bengali-text') || el.textContent || '').trim();
    if (!rawText || !containsBengali(rawText)) continue;

    const inlineFontSize = parseFloat(el.style.fontSize || '') || 12;
    const inlineWeight = el.style.fontWeight || '700';
    const inlineColor = el.style.color || '#0B132B';
    const alignAttr = (el.style.textAlign || 'left') as 'left' | 'right' | 'center';
    const maxWidthAttr = parseFloat(el.getAttribute('data-bengali-max-width') || '');

    const rendered = renderBengaliTextToDataUrl({
      text: rawText,
      fontSizePx: inlineFontSize,
      fontWeight: inlineWeight,
      color: inlineColor,
      maxWidthPx: Number.isFinite(maxWidthAttr) && maxWidthAttr > 0 ? maxWidthAttr : undefined,
      textAlign: alignAttr === 'right' || alignAttr === 'center' ? alignAttr : 'left',
    });

    if (!rendered) continue;

    const img = doc.createElement('img');
    img.src = rendered.dataUrl;
    img.alt = rawText;
    img.style.width = `${rendered.widthCss}px`;
    img.style.height = `${rendered.heightCss}px`;
    img.style.maxWidth = '100%';
    img.style.display = alignAttr === 'center' ? 'block' : 'inline-block';
    if (alignAttr === 'center') {
      img.style.margin = '0 auto';
    }
    img.style.verticalAlign = 'middle';

    el.textContent = '';
    el.appendChild(img);
  }
}
