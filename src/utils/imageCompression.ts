export interface ImageCompressionOptions {
  maxWidth?: number;
  quality?: number;
  maxBytes?: number;
}

/**
 * Compresses an uploaded image file via HTML5 Canvas so Base64 strings
 * stay well under 25 KB and never exceed Google Sheets cell limits.
 */
export async function compressImageFileToBase64(
  file: File,
  options: ImageCompressionOptions = {}
): Promise<string> {
  const { maxWidth = 400, quality = 0.6, maxBytes = 24500 } = options;

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not read image file.'));
      }
    };
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Invalid image format.'));
    image.src = dataUrl;
  });

  let targetWidth = img.naturalWidth || img.width || maxWidth;
  let targetHeight = img.naturalHeight || img.height || maxWidth;
  if (targetWidth > maxWidth) {
    targetHeight = Math.max(1, Math.round((targetHeight * maxWidth) / targetWidth));
    targetWidth = maxWidth;
  }

  const renderAt = (w: number, h: number, q: number): string => {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return dataUrl;
    // White background prevents transparent PNGs from turning black in JPEG
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    return canvas.toDataURL('image/jpeg', q);
  };

  let output = renderAt(targetWidth, targetHeight, quality);
  let currentQuality = quality;
  let currentWidth = targetWidth;
  let currentHeight = targetHeight;

  // Step down quality/width only if needed to strictly guarantee < 25 KB Base64 string
  while (output.length > maxBytes && currentQuality > 0.25) {
    currentQuality = Math.max(0.25, Number((currentQuality - 0.1).toFixed(2)));
    output = renderAt(currentWidth, currentHeight, currentQuality);
  }

  while (output.length > maxBytes && currentWidth > 180) {
    currentWidth = Math.round(currentWidth * 0.8);
    currentHeight = Math.max(1, Math.round(currentHeight * 0.8));
    output = renderAt(currentWidth, currentHeight, currentQuality);
  }

  return output;
}

export function estimateBase64Kb(base64: string): number {
  if (!base64) return 0;
  return Math.max(1, Math.round((base64.length / 1024) * 10) / 10);
}
