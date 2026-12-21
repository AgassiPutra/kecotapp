import type {
  CompressionEngine,
  CompressionOptions,
  CompressionProgressEvent,
  CompressionResult,
  DesktopCapabilities,
  NativeFileEntry,
  QueueFileItem,
  RuntimeEnvironment,
  SaveAllResult,
} from '../types/compression';
import type { SavedEditedPdfResult } from '../types/pdfEditor';
import { getSuffixedFileName, triggerBrowserDownload } from '../utils/fileUtils';
import {
  checkDesktopCapabilities as checkTauriCapabilities,
  pickNativeFiles,
  readNativePdfBytes,
  saveNativeEditedPdf,
  subscribeNativeFileDrop,
  tauriEngine,
} from './tauriEngine';
import { webEngine } from './webEngine';

/**
 * Safe runtime check for Tauri v2 desktop context.
 * Falls back cleanly to Web mode in standard browsers and SSR/build contexts.
 */
export const isDesktop = (): boolean =>
  typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

export const getRuntimeEnvironment = (): RuntimeEnvironment =>
  isDesktop() ? 'desktop' : 'web';

export const getEnvironmentBadgeLabel = (): string =>
  isDesktop() ? 'Desktop • Native Engine' : 'Web • Local WASM';

export function getActiveEngine(): CompressionEngine {
  return isDesktop() ? tauriEngine : webEngine;
}

export async function compressFile(
  item: QueueFileItem,
  options: CompressionOptions,
  onProgress?: (event: CompressionProgressEvent) => void,
  signal?: AbortSignal,
): Promise<CompressionResult> {
  return getActiveEngine().compressFile(item, options, onProgress, signal);
}

export async function saveCompressedFile(item: QueueFileItem): Promise<void> {
  return getActiveEngine().saveFile(item);
}

export async function saveAllCompressedFiles(
  items: QueueFileItem[],
): Promise<SaveAllResult> {
  return getActiveEngine().saveAllFiles(items);
}

export async function checkDesktopCapabilities(): Promise<DesktopCapabilities | null> {
  if (!isDesktop()) return null;
  return checkTauriCapabilities();
}

export async function pickDesktopFiles(): Promise<NativeFileEntry[] | null> {
  if (!isDesktop()) return null;
  return pickNativeFiles();
}

export async function subscribeDesktopFileDrop(handlers: {
  onDragChange: (dragging: boolean) => void;
  onDropEntries: (entries: NativeFileEntry[]) => void;
}): Promise<() => void> {
  if (!isDesktop()) {
    return () => {};
  }
  return subscribeNativeFileDrop(handlers);
}

export async function loadPdfBytesForEditor(
  item: QueueFileItem,
): Promise<Uint8Array> {
  if (item.outputBlob) {
    return new Uint8Array(await item.outputBlob.arrayBuffer());
  }
  if (item.file) {
    return new Uint8Array(await item.file.arrayBuffer());
  }
  if (isDesktop()) {
    const targetPath = item.outputPath || item.sourcePath;
    if (targetPath) {
      return readNativePdfBytes(targetPath);
    }
  }
  throw new Error(`Unable to read PDF bytes for "${item.name}".`);
}

export async function loadFileBytesForPreview(
  item: QueueFileItem,
  variant: 'original' | 'compressed',
): Promise<Uint8Array> {
  if (variant === 'original') {
    if (item.file) {
      return new Uint8Array(await item.file.arrayBuffer());
    }
    if (isDesktop() && item.sourcePath) {
      return readNativePdfBytes(item.sourcePath);
    }
  } else {
    if (item.outputBlob) {
      return new Uint8Array(await item.outputBlob.arrayBuffer());
    }
    if (isDesktop() && item.outputPath) {
      return readNativePdfBytes(item.outputPath);
    }
    if (item.file) {
      return new Uint8Array(await item.file.arrayBuffer());
    }
  }
  throw new Error(`Unable to read ${variant} file data for "${item.name}".`);
}

export async function saveEditedPdfOutput(
  sourceItem: QueueFileItem,
  pdfBytes: Uint8Array,
  suffix: 'edited' | 'extracted' = 'edited',
): Promise<SavedEditedPdfResult> {
  if (isDesktop() && sourceItem.sourcePath) {
    return saveNativeEditedPdf(sourceItem.sourcePath, pdfBytes, suffix);
  }

  const outputName = getSuffixedFileName(sourceItem.name, suffix);
  const blob = new Blob([pdfBytes as BlobPart], { type: 'application/pdf' });
  triggerBrowserDownload(blob, outputName);
  return {
    outputName,
    size: blob.size,
  };
}
