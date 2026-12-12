import {
  computeDHashFromGrayscale,
  computeOgCropRect,
  computeTargetDimensions,
  parseExifDateTimeOriginal,
  PHOTO_MAX_ORIGINAL_BYTES,
  PHOTO_WEBP_QUALITY,
  type PhotoVariant,
} from '@/lib/photo-pipeline';

export interface ProcessedPhotoResult {
  width: number;
  height: number;
  dhash: string;
  exifCapturedAt: number | null;
  blobs: Record<PhotoVariant, Blob>;
}

export const PHOTO_DECODE_ERROR_MESSAGE =
  'Không đọc được ảnh này (có thể là định dạng HEIC). Vui lòng chọn ảnh JPG/PNG, hoặc trên iPhone vào Cài đặt → Camera → Định dạng → chọn "Tương thích nhất".';

async function decodeImageSource(file: File): Promise<{
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
}> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        cleanup: () => bitmap.close(),
      };
    } catch {
      // Fall through to HTMLImageElement
    }
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error(PHOTO_DECODE_ERROR_MESSAGE));
      el.src = objectUrl;
    });
    return {
      source: img,
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      cleanup: () => URL.revokeObjectURL(objectUrl),
    };
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    throw err;
  }
}

function encodeCanvasToWebp(canvas: HTMLCanvasElement, quality = PHOTO_WEBP_QUALITY): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('Không thể nén ảnh sang WebP.'));
          return;
        }
        resolve(blob);
      },
      'image/webp',
      quality
    );
  });
}

function computeDHashFromSource(source: CanvasImageSource): string {
  const canvas = document.createElement('canvas');
  canvas.width = 9;
  canvas.height = 8;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('Trình duyệt không hỗ trợ xử lý ảnh.');
  }
  ctx.drawImage(source, 0, 0, 9, 8);
  const { data } = ctx.getImageData(0, 0, 9, 8);
  const gray = new Uint8Array(72);
  for (let i = 0; i < 72; i++) {
    const idx = i * 4;
    // Standard Rec.601 luminance
    gray[i] = Math.round(
      0.299 * (data[idx] ?? 0) + 0.587 * (data[idx + 1] ?? 0) + 0.114 * (data[idx + 2] ?? 0)
    );
  }
  return computeDHashFromGrayscale(gray);
}

async function renderVariantBlob(
  source: CanvasImageSource,
  srcWidth: number,
  srcHeight: number,
  variant: PhotoVariant
): Promise<Blob> {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Trình duyệt không hỗ trợ xử lý ảnh.');
  }

  if (variant === 'og') {
    const rect = computeOgCropRect(srcWidth, srcHeight);
    canvas.width = rect.dw;
    canvas.height = rect.dh;
    ctx.drawImage(source, rect.sx, rect.sy, rect.sw, rect.sh, 0, 0, rect.dw, rect.dh);
    return encodeCanvasToWebp(canvas);
  }

  const targetW = Number(variant);
  const dims = computeTargetDimensions(srcWidth, srcHeight, targetW);
  canvas.width = dims.width;
  canvas.height = dims.height;
  ctx.drawImage(source, 0, 0, dims.width, dims.height);
  return encodeCanvasToWebp(canvas);
}

/**
 * Client-side photo pipeline:
 * 1. Validate size <= 8 MB
 * 2. Parse EXIF DateTimeOriginal (before canvas strips EXIF)
 * 3. Compute 64-bit dHash on 9x8 grayscale canvas
 * 4. Encode WebP variants: 480, 960, 1600, and 1200x630 OG crop
 */
export async function processImageFile(file: File): Promise<ProcessedPhotoResult> {
  if (file.size > PHOTO_MAX_ORIGINAL_BYTES) {
    throw new Error('Ảnh vượt quá giới hạn 8 MB. Vui lòng chọn ảnh nhẹ hơn.');
  }
  if (file.size === 0) {
    throw new Error('Tệp ảnh rỗng.');
  }

  const buf = await file.arrayBuffer();
  const exifCapturedAt = parseExifDateTimeOriginal(new Uint8Array(buf));

  const decoded = await decodeImageSource(file);
  try {
    const dhash = computeDHashFromSource(decoded.source);
    const [b480, b960, b1600, bOg] = await Promise.all([
      renderVariantBlob(decoded.source, decoded.width, decoded.height, '480'),
      renderVariantBlob(decoded.source, decoded.width, decoded.height, '960'),
      renderVariantBlob(decoded.source, decoded.width, decoded.height, '1600'),
      renderVariantBlob(decoded.source, decoded.width, decoded.height, 'og'),
    ]);

    return {
      width: decoded.width,
      height: decoded.height,
      dhash,
      exifCapturedAt,
      blobs: {
        '480': b480,
        '960': b960,
        '1600': b1600,
        og: bOg,
      },
    };
  } finally {
    decoded.cleanup();
  }
}
