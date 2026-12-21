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
import {
  checkDesktopCapabilities as checkTauriCapabilities,
  pickNativeFiles,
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
