import type { SupportedFileCategory } from '../types/compression';

const EXTENSION_CATEGORY_MAP: Record<string, SupportedFileCategory> = {
  pdf: 'pdf',
  docx: 'docx',
  pptx: 'pptx',
  xlsx: 'xlsx',
  jpg: 'image',
  jpeg: 'image',
  png: 'image',
  webp: 'image',
};

export const ACCEPTED_EXTENSIONS = Object.keys(EXTENSION_CATEGORY_MAP).map(
  (ext) => `.${ext}`,
);

export const ACCEPTED_FILE_INPUT = ACCEPTED_EXTENSIONS.join(',');

export function getFileExtension(fileName: string): string {
  const lastDot = fileName.lastIndexOf('.');
  if (lastDot <= 0 || lastDot === fileName.length - 1) {
    return '';
  }
  return fileName.slice(lastDot + 1).toLowerCase();
}

export function detectFileCategory(
  fileName: string,
): SupportedFileCategory | null {
  const ext = getFileExtension(fileName);
  return EXTENSION_CATEGORY_MAP[ext] ?? null;
}

export function getSuffixedFileName(
  originalName: string,
  suffix: string,
  overrideExtension?: string,
): string {
  const lastDot = originalName.lastIndexOf('.');
  const cleanExt = overrideExtension
    ? `.${overrideExtension.replace(/^\./, '').toLowerCase()}`
    : null;

  if (lastDot <= 0) {
    return cleanExt
      ? `${originalName}-${suffix}${cleanExt}`
      : `${originalName}-${suffix}`;
  }
  const baseName = originalName.slice(0, lastDot);
  const ext = cleanExt ?? originalName.slice(lastDot);
  if (baseName.endsWith(`-${suffix}`)) {
    return `${baseName}${ext}`;
  }
  return `${baseName}-${suffix}${ext}`;
}

/**
 * Ensures original files are never overwritten by appending `-compressed`
 * before the extension (e.g., `laporan.pdf` -> `laporan-compressed.pdf`).
 */
export function getCompressedFileName(originalName: string): string {
  return getSuffixedFileName(originalName, 'compressed');
}

export function formatBytes(bytes: number, decimals = 1): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const k = 1024;
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const index = Math.min(
    Math.floor(Math.log(bytes) / Math.log(k)),
    units.length - 1,
  );
  const value = bytes / Math.pow(k, index);
  const precision = index === 0 ? 0 : Math.max(0, decimals);
  return `${value.toFixed(precision)} ${units[index]}`;
}

export function calculateSavingsPercent(
  originalSize: number,
  compressedSize: number,
): number {
  if (originalSize <= 0 || compressedSize >= originalSize) return 0;
  return Math.round(((originalSize - compressedSize) / originalSize) * 100);
}

export function triggerBrowserDownload(blob: Blob, fileName: string): void {
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}
