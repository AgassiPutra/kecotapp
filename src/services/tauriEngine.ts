import type {
  CompressionEngine,
  CompressionOptions,
  CompressionProgressEvent,
  CompressionResult,
  DesktopCapabilities,
  NativeFileEntry,
  QueueFileItem,
  SaveAllResult,
} from '../types/compression';
import type { SavedEditedPdfResult } from '../types/pdfEditor';
import { webEngine } from './webEngine';

interface RustProgressPayload {
  id: string;
  progress: number;
  stage: string;
}

interface RustNativeCompressionResult {
  outputName: string;
  outputPath: string;
  originalSize: number;
  compressedSize: number;
  alreadyOptimized: boolean;
}

interface RustStructuredError {
  code?: string;
  message?: string;
}

const PROGRESS_EVENT_NAME = 'compression://progress';

function createAbortError(): DOMException {
  return new DOMException('Compression cancelled', 'AbortError');
}

function parseRustError(rawError: unknown): RustStructuredError {
  const rawText =
    typeof rawError === 'string'
      ? rawError
      : rawError instanceof Error
        ? rawError.message
        : String(rawError);

  try {
    const parsed = JSON.parse(rawText) as RustStructuredError;
    if (parsed && typeof parsed === 'object' && typeof parsed.message === 'string') {
      return parsed;
    }
  } catch {
    // Plain error string from Tauri command.
  }

  return { message: rawText };
}

/**
 * Fallback path when running on Desktop without Ghostscript installed:
 * reads the PDF from disk via Rust, runs our client-side Web Worker engine,
 * and saves the non-destructive `-compressed.pdf` output back to disk.
 */
async function compressPdfViaWebFallback(
  item: QueueFileItem,
  options: CompressionOptions,
  onProgress?: (event: CompressionProgressEvent) => void,
  signal?: AbortSignal,
): Promise<CompressionResult> {
  if (signal?.aborted) throw createAbortError();

  if (item.file) {
    return webEngine.compressFile(item, options, onProgress, signal);
  }

  if (!item.sourcePath) {
    throw new Error(`Missing source path for "${item.name}".`);
  }

  const { invoke } = await import('@tauri-apps/api/core');

  onProgress?.({
    progress: 6,
    stage: 'Ghostscript not found — using local PDF fallback',
  });

  const rawBuffer = await invoke<ArrayBuffer>('read_file_for_fallback', {
    sourcePath: item.sourcePath,
  });

  if (signal?.aborted) throw createAbortError();

  const virtualFile = new File([rawBuffer], item.name, {
    type: 'application/pdf',
  });

  const webResult = await webEngine.compressFile(
    { ...item, file: virtualFile },
    options,
    onProgress,
    signal,
  );

  if (signal?.aborted) throw createAbortError();

  if (
    !webResult.outputBlob ||
    webResult.compressedSize >= item.originalSize
  ) {
    return {
      outputName: item.name,
      outputPath: item.sourcePath,
      compressedSize: item.originalSize,
    };
  }

  const outputBuffer = await webResult.outputBlob.arrayBuffer();
  const persisted = await invoke<RustNativeCompressionResult>(
    'write_fallback_output',
    outputBuffer,
    {
      headers: {
        'x-source-path': encodeURIComponent(item.sourcePath),
      },
    },
  );

  return {
    outputName: persisted.outputName,
    outputPath: persisted.outputPath,
    compressedSize: persisted.compressedSize,
  };
}

export async function checkDesktopCapabilities(): Promise<DesktopCapabilities> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<DesktopCapabilities>('check_desktop_capabilities');
}

export async function readNativePdfBytes(sourcePath: string): Promise<Uint8Array> {
  const { invoke } = await import('@tauri-apps/api/core');
  const rawBuffer = await invoke<ArrayBuffer>('read_file_for_fallback', {
    sourcePath,
  });
  return new Uint8Array(rawBuffer);
}

export async function saveNativeEditedPdf(
  sourcePath: string,
  pdfBytes: Uint8Array,
  suffix: string,
): Promise<SavedEditedPdfResult> {
  const { invoke } = await import('@tauri-apps/api/core');
  const copy = new Uint8Array(pdfBytes.byteLength);
  copy.set(pdfBytes);

  const persisted = await invoke<RustNativeCompressionResult>(
    'write_edited_pdf',
    copy.buffer,
    {
      headers: {
        'x-source-path': encodeURIComponent(sourcePath),
        'x-output-suffix': suffix,
      },
    },
  );

  return {
    outputName: persisted.outputName,
    outputPath: persisted.outputPath,
    size: persisted.compressedSize,
  };
}

export async function pickNativeFiles(): Promise<NativeFileEntry[]> {
  const [{ open }, { invoke }] = await Promise.all([
    import('@tauri-apps/plugin-dialog'),
    import('@tauri-apps/api/core'),
  ]);

  const selection = await open({
    multiple: true,
    directory: false,
    title: 'Select files to compress',
    filters: [
      {
        name: 'Supported Files',
        extensions: ['pdf', 'docx', 'pptx', 'xlsx', 'jpg', 'jpeg', 'png', 'webp'],
      },
      { name: 'PDF Documents', extensions: ['pdf'] },
      { name: 'Office Documents', extensions: ['docx', 'pptx', 'xlsx'] },
      { name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'webp'] },
    ],
  });

  if (!selection) return [];

  const paths = Array.isArray(selection) ? selection : [selection];
  if (paths.length === 0) return [];

  return invoke<NativeFileEntry[]>('inspect_files', { paths });
}

export async function subscribeNativeFileDrop(handlers: {
  onDragChange: (dragging: boolean) => void;
  onDropEntries: (entries: NativeFileEntry[]) => void;
}): Promise<() => void> {
  const [{ getCurrentWebview }, { invoke }] = await Promise.all([
    import('@tauri-apps/api/webview'),
    import('@tauri-apps/api/core'),
  ]);

  const webview = getCurrentWebview();
  const unlisten = await webview.onDragDropEvent(async (event) => {
    const payload = event.payload;
    if (payload.type === 'enter' || payload.type === 'over') {
      handlers.onDragChange(true);
    } else if (payload.type === 'leave') {
      handlers.onDragChange(false);
    } else if (payload.type === 'drop') {
      handlers.onDragChange(false);
      if (payload.paths.length > 0) {
        const entries = await invoke<NativeFileEntry[]>('inspect_files', {
          paths: payload.paths,
        });
        if (entries.length > 0) {
          handlers.onDropEntries(entries);
        }
      }
    }
  });

  return unlisten;
}

/**
 * Desktop Compression Engine (Tauri v2 + Rust).
 * Uses dynamic imports exclusively so Vite/Vercel Web builds keep initial chunks lean
 * and never execute desktop-only modules in standard browsers.
 */
export const tauriEngine: CompressionEngine = {
  environment: 'desktop',

  async compressFile(
    item: QueueFileItem,
    options: CompressionOptions,
    onProgress?: (event: CompressionProgressEvent) => void,
    signal?: AbortSignal,
  ): Promise<CompressionResult> {
    if (signal?.aborted) {
      throw createAbortError();
    }

    // Safe fallback if a file was added without a native disk path.
    if (!item.sourcePath) {
      if (item.file) {
        return webEngine.compressFile(item, options, onProgress, signal);
      }
      throw new Error(`Missing native file path for "${item.name}".`);
    }

    const [{ invoke }, { listen }] = await Promise.all([
      import('@tauri-apps/api/core'),
      import('@tauri-apps/api/event'),
    ]);

    const unlisten = await listen<RustProgressPayload>(
      PROGRESS_EVENT_NAME,
      (event) => {
        if (event.payload.id === item.id) {
          onProgress?.({
            progress: event.payload.progress,
            stage: event.payload.stage,
          });
        }
      },
    );

    const handleAbort = () => {
      void invoke('cancel_compression', { id: item.id });
    };

    if (signal) {
      if (signal.aborted) {
        unlisten();
        throw createAbortError();
      }
      signal.addEventListener('abort', handleAbort, { once: true });
    }

    try {
      onProgress?.({ progress: 5, stage: 'Starting native engine' });

      const nativeResult = await invoke<RustNativeCompressionResult>(
        'compress_file',
        {
          id: item.id,
          sourcePath: item.sourcePath,
          category: item.category,
          options,
        },
      );

      return {
        outputName: nativeResult.outputName,
        outputPath: nativeResult.outputPath,
        compressedSize: nativeResult.compressedSize,
      };
    } catch (error) {
      const parsed = parseRustError(error);

      if (parsed.code === 'CANCELLED' || signal?.aborted) {
        throw createAbortError();
      }

      if (parsed.code === 'GS_NOT_FOUND' && item.category === 'pdf') {
        return compressPdfViaWebFallback(item, options, onProgress, signal);
      }

      throw new Error(parsed.message || 'Native compression failed.');
    } finally {
      signal?.removeEventListener('abort', handleAbort);
      unlisten();
    }
  },

  async saveFile(item: QueueFileItem): Promise<void> {
    if (!item.outputPath) {
      if (item.outputBlob) {
        return webEngine.saveFile(item);
      }
      throw new Error(`No native output path available for "${item.name}".`);
    }
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('reveal_in_folder', { path: item.outputPath });
  },

  async saveAllFiles(items: QueueFileItem[]): Promise<SaveAllResult> {
    const completedNative = items.filter(
      (item) => item.status === 'done' && item.outputPath,
    );
    const firstOutput = completedNative[0];
    if (!firstOutput?.outputPath) {
      const completedBlobs = items.filter(
        (item) => item.status === 'done' && item.outputBlob,
      );
      if (completedBlobs.length > 0) {
        return webEngine.saveAllFiles(items);
      }
      throw new Error('No native output folder available.');
    }

    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('open_output_folder', { path: firstOutput.outputPath });
    return {
      mode: 'folder',
      count: completedNative.length,
      message: 'Opened output folder',
    };
  },
};
