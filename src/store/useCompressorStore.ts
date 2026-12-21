import { create } from 'zustand';
import type {
  CompressionPreset,
  ImageOutputFormat,
  NativeFileEntry,
  QueueFileItem,
  ThemeMode,
} from '../types/compression';
import {
  detectFileCategory,
  getCompressedFileName,
} from '../utils/fileUtils';

const THEME_STORAGE_KEY = 'kecot-theme';

function loadInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'dark';
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') {
      return saved;
    }
  } catch {
    // Ignore storage access errors in restricted browser contexts.
  }
  return 'dark';
}

function persistTheme(theme: ThemeMode): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore storage access errors.
  }
}

interface CompressorState {
  files: QueueFileItem[];
  preset: CompressionPreset;
  customQuality: number | null;
  rasterizePdf: boolean;
  targetSizeKb: number | null;
  imageOutputFormat: ImageOutputFormat;
  theme: ThemeMode;
  isCompressing: boolean;
  totalSavedBytes: number;
  addFiles: (incoming: File[]) => { addedCount: number; rejectedNames: string[] };
  addNativeFiles: (
    entries: NativeFileEntry[],
  ) => { addedCount: number; rejectedNames: string[] };
  removeFile: (id: string) => void;
  clearQueue: () => void;
  setPreset: (preset: CompressionPreset) => void;
  setCustomQuality: (quality: number | null) => void;
  setRasterizePdf: (enabled: boolean) => void;
  setTargetSizeKb: (kb: number | null) => void;
  setImageOutputFormat: (format: ImageOutputFormat) => void;
  toggleTheme: () => void;
  setTheme: (theme: ThemeMode) => void;
  updateFile: (id: string, patch: Partial<QueueFileItem>) => void;
  prepareRetry: (id: string) => void;
  resetAllForRecompress: () => void;
  setIsCompressing: (active: boolean) => void;
}

function computeTotalSavedBytes(files: QueueFileItem[]): number {
  return files.reduce((acc, item) => {
    if (
      item.status === 'done' &&
      typeof item.compressedSize === 'number' &&
      item.compressedSize < item.originalSize
    ) {
      return acc + (item.originalSize - item.compressedSize);
    }
    return acc;
  }, 0);
}

export const useCompressorStore = create<CompressorState>((set) => ({
  files: [],
  preset: 'balanced',
  customQuality: null,
  rasterizePdf: false,
  targetSizeKb: null,
  imageOutputFormat: 'original',
  theme: loadInitialTheme(),
  isCompressing: false,
  totalSavedBytes: 0,

  addFiles: (incoming) => {
    const accepted: QueueFileItem[] = [];
    const rejectedNames: string[] = [];

    for (const file of incoming) {
      const category = detectFileCategory(file.name);
      if (!category) {
        rejectedNames.push(file.name);
        continue;
      }

      accepted.push({
        id: crypto.randomUUID(),
        name: file.name,
        outputName: getCompressedFileName(file.name),
        category,
        mimeType: file.type || 'application/octet-stream',
        originalSize: file.size,
        progress: 0,
        status: 'queued',
        retryCount: 0,
        file,
      });
    }

    if (accepted.length > 0) {
      set((state) => ({
        files: [...state.files, ...accepted],
      }));
    }

    return { addedCount: accepted.length, rejectedNames };
  },

  addNativeFiles: (entries) => {
    const accepted: QueueFileItem[] = [];
    const rejectedNames: string[] = [];

    for (const entry of entries) {
      const category = detectFileCategory(entry.name);
      if (!category) {
        rejectedNames.push(entry.name);
        continue;
      }

      accepted.push({
        id: crypto.randomUUID(),
        name: entry.name,
        outputName: getCompressedFileName(entry.name),
        category,
        mimeType: 'application/octet-stream',
        originalSize: entry.size,
        progress: 0,
        status: 'queued',
        retryCount: 0,
        sourcePath: entry.sourcePath,
      });
    }

    if (accepted.length > 0) {
      set((state) => ({
        files: [...state.files, ...accepted],
      }));
    }

    return { addedCount: accepted.length, rejectedNames };
  },

  removeFile: (id) =>
    set((state) => {
      const nextFiles = state.files.filter((file) => file.id !== id);
      return {
        files: nextFiles,
        totalSavedBytes: computeTotalSavedBytes(nextFiles),
      };
    }),

  clearQueue: () =>
    set({
      files: [],
      totalSavedBytes: 0,
      isCompressing: false,
    }),

  setPreset: (preset) => set({ preset }),

  setCustomQuality: (customQuality) => set({ customQuality }),

  setRasterizePdf: (rasterizePdf) => set({ rasterizePdf }),

  setTargetSizeKb: (targetSizeKb) => set({ targetSizeKb }),

  setImageOutputFormat: (imageOutputFormat) => set({ imageOutputFormat }),

  toggleTheme: () =>
    set((state) => {
      const nextTheme: ThemeMode = state.theme === 'dark' ? 'light' : 'dark';
      persistTheme(nextTheme);
      return { theme: nextTheme };
    }),

  setTheme: (theme) => {
    persistTheme(theme);
    set({ theme });
  },

  updateFile: (id, patch) =>
    set((state) => {
      const nextFiles = state.files.map((item) =>
        item.id === id ? { ...item, ...patch } : item,
      );
      return {
        files: nextFiles,
        totalSavedBytes: computeTotalSavedBytes(nextFiles),
      };
    }),

  prepareRetry: (id) =>
    set((state) => {
      const nextFiles = state.files.map((item) =>
        item.id === id
          ? {
              ...item,
              status: 'queued' as const,
              progress: 0,
              stage: undefined,
              error: undefined,
              retryCount: item.retryCount + 1,
            }
          : item,
      );
      return {
        files: nextFiles,
        totalSavedBytes: computeTotalSavedBytes(nextFiles),
      };
    }),

  resetAllForRecompress: () =>
    set((state) => {
      const nextFiles = state.files.map((item) => ({
        ...item,
        status: 'queued' as const,
        progress: 0,
        stage: undefined,
        error: undefined,
        compressedSize: undefined,
        outputBlob: undefined,
        outputPath: undefined,
        compressedSettingsKey: undefined,
      }));
      return {
        files: nextFiles,
        totalSavedBytes: 0,
      };
    }),

  setIsCompressing: (isCompressing) => set({ isCompressing }),
}));
