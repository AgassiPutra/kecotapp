export type RuntimeEnvironment = 'web' | 'desktop';

export type SupportedFileCategory = 'pdf' | 'docx' | 'pptx' | 'xlsx' | 'image';

export type CompressionPreset = 'extreme' | 'balanced' | 'light';

export type ImageOutputFormat = 'original' | 'webp' | 'jpeg' | 'png';

export type QueueItemStatus = 'queued' | 'compressing' | 'done' | 'error';

export type ThemeMode = 'dark' | 'light';

export interface CompressionOptions {
  preset: CompressionPreset;
  /** Optional override from Advanced drawer (10 - 100). */
  customQuality?: number;
  /** Opt-in PDF page rasterization for maximum shrink (text becomes image). */
  rasterizePdf?: boolean;
  /** Optional target maximum output size in KB (e.g., 200, 500, 1024). */
  targetSizeKb?: number;
  /** Optional output format conversion for standalone images. */
  imageOutputFormat?: ImageOutputFormat;
}

export interface PresetConfig {
  id: CompressionPreset;
  label: string;
  subtitle: string;
  shortDescription: string;
  targetDpi: number;
  defaultImageQuality: number;
}

export const COMPRESSION_PRESETS: Record<CompressionPreset, PresetConfig> = {
  extreme: {
    id: 'extreme',
    label: 'Extreme',
    subtitle: '~72–100 DPI',
    shortDescription: 'Smallest size, ideal for strict upload limits',
    targetDpi: 96,
    defaultImageQuality: 55,
  },
  balanced: {
    id: 'balanced',
    label: 'Balanced',
    subtitle: '~150 DPI',
    shortDescription: 'Best balance of crisp quality and file size',
    targetDpi: 150,
    defaultImageQuality: 75,
  },
  light: {
    id: 'light',
    label: 'Light / High Quality',
    subtitle: '~220+ DPI',
    shortDescription: 'Metadata strip with minimal visual change',
    targetDpi: 220,
    defaultImageQuality: 90,
  },
};

export interface QueueFileItem {
  id: string;
  name: string;
  outputName: string;
  category: SupportedFileCategory;
  mimeType: string;
  originalSize: number;
  compressedSize?: number;
  progress: number;
  stage?: string;
  status: QueueItemStatus;
  error?: string;
  retryCount: number;
  /** Settings signature used when this item was last compressed (for Re-compress detection). */
  compressedSettingsKey?: string;
  /** Web runtime source file reference. */
  file?: File;
  /** Web runtime compressed output blob. */
  outputBlob?: Blob;
  /** Desktop runtime native source path. */
  sourcePath?: string;
  /** Desktop runtime native output path. */
  outputPath?: string;
}

export interface CompressionProgressEvent {
  progress: number;
  stage?: string;
}

export interface CompressionResult {
  outputName: string;
  compressedSize: number;
  outputBlob?: Blob;
  outputPath?: string;
}

export interface SaveAllResult {
  mode: 'single' | 'zip' | 'zip-stub' | 'folder';
  count: number;
  message: string;
}

export interface DesktopCapabilities {
  ghostscriptAvailable: boolean;
  ghostscriptPath: string | null;
  ghostscriptSource: string | null;
}

export interface NativeFileEntry {
  sourcePath: string;
  name: string;
  size: number;
}

export interface CompressionEngine {
  readonly environment: RuntimeEnvironment;
  compressFile(
    item: QueueFileItem,
    options: CompressionOptions,
    onProgress?: (event: CompressionProgressEvent) => void,
    signal?: AbortSignal,
  ): Promise<CompressionResult>;
  saveFile(item: QueueFileItem): Promise<void>;
  saveAllFiles(items: QueueFileItem[]): Promise<SaveAllResult>;
}
