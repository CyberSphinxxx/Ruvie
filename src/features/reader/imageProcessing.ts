export interface PageImageMetadata {
  width: number;
  height: number;
  edgeColor: string | null;
}

export interface ProcessedPageResult {
  urls: string[];
  createdObjectUrls: string[];
  cropped: boolean;
  sliced: boolean;
  edgeColor: string | null;
}

function loadHtmlImage(url: string, withCors = true): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (withCors) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to load page image'));
    img.src = url;
  });
}

function rgbToCss(r: number, g: number, b: number): string {
  return `rgb(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)})`;
}

function isBorderRowOrCol(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  isRow: boolean,
  fixedCoord: number,
): boolean {
  const limit = isRow ? width : height;
  const step = Math.max(1, Math.floor(limit / 64));
  let lightCount = 0;
  let darkCount = 0;
  let sampled = 0;

  for (let i = 0; i < limit; i += step) {
    const x = isRow ? i : fixedCoord;
    const y = isRow ? fixedCoord : i;
    const offset = (y * width + x) * 4;
    const r = data[offset];
    const g = data[offset + 1];
    const b = data[offset + 2];
    const spread = Math.max(r, g, b) - Math.min(r, g, b);
    if (spread < 18) {
      if (r >= 240 && g >= 240 && b >= 240) lightCount += 1;
      else if (r <= 18 && g <= 18 && b <= 18) darkCount += 1;
    }
    sampled += 1;
  }
  if (sampled === 0) return false;
  return lightCount / sampled >= 0.96 || darkCount / sampled >= 0.96;
}

export async function inspectPageImage(url: string): Promise<PageImageMetadata> {
  let img: HTMLImageElement;
  try {
    img = await loadHtmlImage(url, true);
  } catch {
    img = await loadHtmlImage(url, false);
  }
  let edgeColor: string | null = null;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 8;
    canvas.height = 8;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.drawImage(img, 0, 0, 8, 8);
      const px = ctx.getImageData(0, 0, 1, 1).data;
      edgeColor = rgbToCss(px[0], px[1], px[2]);
    }
  } catch {
    edgeColor = null;
  }
  return {
    width: img.naturalWidth,
    height: img.naturalHeight,
    edgeColor,
  };
}

/**
 * Applies Mihon-style optional border cropping (`cropBorders`) and tall webtoon strip slicing
 * (`splitTallImages`) safely on an HTML5 Canvas without touching source archives on disk.
 */
export async function processPageImage(
  url: string,
  options: { cropBorders: boolean; splitTallImages: boolean; maxSliceHeight?: number },
): Promise<ProcessedPageResult> {
  const fallback: ProcessedPageResult = {
    urls: [url],
    createdObjectUrls: [],
    cropped: false,
    sliced: false,
    edgeColor: null,
  };
  if (!options.cropBorders && !options.splitTallImages) return fallback;

  let img: HTMLImageElement;
  try {
    img = await loadHtmlImage(url);
  } catch {
    return fallback;
  }

  const w = img.naturalWidth;
  const h = img.naturalHeight;
  if (w <= 0 || h <= 0) return fallback;

  const shouldSlice =
    options.splitTallImages && h > 4096 && h > w * 2.8;
  let cropRect = { sx: 0, sy: 0, sw: w, sh: h };
  let cropped = false;

  if (options.cropBorders && w > 80 && h > 80 && w * h <= 24_000_000) {
    try {
      const scanScale = Math.min(1, 900 / Math.max(w, h));
      const sw = Math.max(1, Math.round(w * scanScale));
      const sh = Math.max(1, Math.round(h * scanScale));
      const scanCanvas = document.createElement('canvas');
      scanCanvas.width = sw;
      scanCanvas.height = sh;
      const scanCtx = scanCanvas.getContext('2d');
      if (scanCtx) {
        scanCtx.drawImage(img, 0, 0, sw, sh);
        const imgData = scanCtx.getImageData(0, 0, sw, sh).data;
        const maxTrimX = Math.floor(sw * 0.22);
        const maxTrimY = Math.floor(sh * 0.22);

        let top = 0;
        while (top < maxTrimY && isBorderRowOrCol(imgData, sw, sh, true, top)) top += 1;
        let bottom = sh - 1;
        while (bottom > sh - 1 - maxTrimY && isBorderRowOrCol(imgData, sw, sh, true, bottom)) {
          bottom -= 1;
        }
        let left = 0;
        while (left < maxTrimX && isBorderRowOrCol(imgData, sw, sh, false, left)) left += 1;
        let right = sw - 1;
        while (right > sw - 1 - maxTrimX && isBorderRowOrCol(imgData, sw, sh, false, right)) {
          right -= 1;
        }

        if (right > left + sw * 0.45 && bottom > top + sh * 0.45 && (top > 2 || left > 2 || bottom < sh - 3 || right < sw - 3)) {
          const sx = Math.max(0, Math.min(w - 1, Math.round(left / scanScale)));
          const sy = Math.max(0, Math.min(h - 1, Math.round(top / scanScale)));
          const cropW = Math.max(1, Math.min(w - sx, Math.round((right - left + 1) / scanScale)));
          const cropH = Math.max(1, Math.min(h - sy, Math.round((bottom - top + 1) / scanScale)));
          cropRect = {
            sx,
            sy,
            sw: cropW,
            sh: cropH,
          };
          cropped = true;
        }
      }
    } catch {
      cropped = false;
    }
  }

  if (!cropped && !shouldSlice) return fallback;

  const createdObjectUrls: string[] = [];
  try {
    const sliceHeight = options.maxSliceHeight ?? 2400;
    const totalOutH = cropRect.sh;
    const numSlices = shouldSlice ? Math.max(1, Math.ceil(totalOutH / sliceHeight)) : 1;
    const urls: string[] = [];

    for (let s = 0; s < numSlices; s += 1) {
      const syOffset = s * sliceHeight;
      const sliceH = Math.min(sliceHeight, totalOutH - syOffset);
      if (sliceH <= 0) break;
      const canvas = document.createElement('canvas');
      canvas.width = cropRect.sw;
      canvas.height = sliceH;
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;
      ctx.drawImage(
        img,
        cropRect.sx,
        cropRect.sy + syOffset,
        cropRect.sw,
        sliceH,
        0,
        0,
        cropRect.sw,
        sliceH,
      );
      let blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/webp', 0.92),
      );
      if (!blob) {
        blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
      }
      if (blob) {
        const blobUrl = URL.createObjectURL(blob);
        createdObjectUrls.push(blobUrl);
        urls.push(blobUrl);
      }
    }

    if (urls.length !== numSlices || urls.length === 0) {
      for (const u of createdObjectUrls) {
        URL.revokeObjectURL(u);
      }
      return fallback;
    }
    return {
      urls,
      createdObjectUrls,
      cropped,
      sliced: shouldSlice && urls.length > 1,
      edgeColor: null,
    };
  } catch {
    for (const u of createdObjectUrls) {
      URL.revokeObjectURL(u);
    }
    return fallback;
  }
}

export async function exportPageAsPngBytes(url: string): Promise<Uint8Array> {
  const img = await loadHtmlImage(url);
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Image canvas is unavailable.');
  ctx.drawImage(img, 0, 0);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('Could not encode PNG image.');
  return new Uint8Array(await blob.arrayBuffer());
}

export async function buildSeriesCoverDataUrl(url: string): Promise<string> {
  const img = await loadHtmlImage(url);
  const maxW = 360;
  const maxH = 540;
  const scale = Math.min(1, maxW / img.naturalWidth, maxH / img.naturalHeight);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Image canvas is unavailable.');
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.86);
}
