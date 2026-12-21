import {
  COMPRESSION_PRESETS,
  type CompressionOptions,
  type CompressionPreset,
} from '../types/compression';

export type SupportedRasterMime = 'image/jpeg' | 'image/png' | 'image/webp';

export class OffscreenCanvasUnsupportedError extends Error {
  constructor() {
    super('OffscreenCanvas is not supported in this browser worker context.');
    this.name = 'OffscreenCanvasUnsupportedError';
  }
}

export function assertOffscreenCanvasSupport(): void {
  if (
    typeof OffscreenCanvas === 'undefined' ||
    typeof createImageBitmap !== 'function'
  ) {
    throw new OffscreenCanvasUnsupportedError();
  }
}

export function resolveQuality(options: CompressionOptions): number {
  const raw =
    typeof options.customQuality === 'number'
      ? options.customQuality
      : COMPRESSION_PRESETS[options.preset].defaultImageQuality;
  const clamped = Math.min(100, Math.max(10, raw));
  return clamped / 100;
}

export function resolveImageMaxEdge(preset: CompressionPreset): number {
  switch (preset) {
    case 'extreme':
      return 1600;
    case 'balanced':
      return 2560;
    case 'light':
      return Number.POSITIVE_INFINITY;
  }
}

export function resolveOfficeMediaMaxEdge(preset: CompressionPreset): number {
  switch (preset) {
    case 'extreme':
      return 1200;
    case 'balanced':
      return 1920;
    case 'light':
      return 2560;
  }
}

export function normalizeRasterMime(
  fileName: string,
  mimeType?: string,
): SupportedRasterMime | null {
  const lowerName = fileName.toLowerCase();
  if (lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg')) {
    return 'image/jpeg';
  }
  if (lowerName.endsWith('.png')) {
    return 'image/png';
  }
  if (lowerName.endsWith('.webp')) {
    return 'image/webp';
  }

  if (mimeType === 'image/jpeg' || mimeType === 'image/jpg') {
    return 'image/jpeg';
  }
  if (mimeType === 'image/png') {
    return 'image/png';
  }
  if (mimeType === 'image/webp') {
    return 'image/webp';
  }
  return null;
}

export function computeScaledDimensions(
  width: number,
  height: number,
  maxEdge: number,
): { width: number; height: number; resized: boolean } {
  if (!Number.isFinite(maxEdge) || maxEdge <= 0) {
    return { width, height, resized: false };
  }
  const longest = Math.max(width, height);
  if (longest <= maxEdge) {
    return { width, height, resized: false };
  }
  const scale = maxEdge / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
    resized: true,
  };
}

/**
 * Re-encodes a raster image using OffscreenCanvas while strictly preserving
 * the original MIME format (e.g., PNG stays PNG so transparency is never lost).
 */
export async function reencodeRasterInWorker(
  sourceBlob: Blob,
  targetMime: SupportedRasterMime,
  maxEdge: number,
  quality: number,
): Promise<{
  buffer: ArrayBuffer;
  width: number;
  height: number;
}> {
  assertOffscreenCanvasSupport();

  const bitmap = await createImageBitmap(sourceBlob);
  try {
    const { width, height } = computeScaledDimensions(
      bitmap.width,
      bitmap.height,
      maxEdge,
    );

    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Unable to acquire 2D context on OffscreenCanvas.');
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    if (targetMime === 'image/jpeg') {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, width, height);
    }

    ctx.drawImage(bitmap, 0, 0, width, height);

    const outputBlob =
      targetMime === 'image/png'
        ? await canvas.convertToBlob({ type: 'image/png' })
        : await canvas.convertToBlob({ type: targetMime, quality });

    const buffer = await outputBlob.arrayBuffer();
    return { buffer, width, height };
  } finally {
    bitmap.close();
  }
}
