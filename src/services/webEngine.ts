import type {
  CompressionEngine,
  CompressionOptions,
  CompressionProgressEvent,
  CompressionResult,
  ImageOutputFormat,
  QueueFileItem,
  SaveAllResult,
  SupportedFileCategory,
} from '../types/compression';
import {
  getSuffixedFileName,
  triggerBrowserDownload,
} from '../utils/fileUtils';
import {
  computeScaledDimensions,
  normalizeRasterMime,
  resolveImageMaxEdge,
  resolveQuality,
} from '../workers/canvasUtils';
import type {
  WorkerCompressRequest,
  WorkerOutboundMessage,
} from '../workers/workerTypes';

function createAbortError(): DOMException {
  return new DOMException('Compression cancelled', 'AbortError');
}

function resolveOutputNameForOptions(
  item: QueueFileItem,
  options: CompressionOptions,
): string {
  if (
    item.category !== 'image' ||
    !options.imageOutputFormat ||
    options.imageOutputFormat === 'original'
  ) {
    return item.outputName;
  }

  const extMap: Record<Exclude<ImageOutputFormat, 'original'>, string> = {
    webp: 'webp',
    jpeg: 'jpg',
    png: 'png',
  };
  return getSuffixedFileName(
    item.name,
    'compressed',
    extMap[options.imageOutputFormat],
  );
}

function createWorkerForCategory(category: SupportedFileCategory): Worker {
  switch (category) {
    case 'image':
      return new Worker(
        new URL('../workers/imageWorker.ts', import.meta.url),
        { type: 'module' },
      );
    case 'docx':
    case 'pptx':
    case 'xlsx':
      return new Worker(
        new URL('../workers/officeWorker.ts', import.meta.url),
        { type: 'module' },
      );
    case 'pdf':
      return new Worker(
        new URL('../workers/pdfWorker.ts', import.meta.url),
        { type: 'module' },
      );
  }
}

/**
 * Fallback for older browsers that lack OffscreenCanvas inside Web Workers
 * (applies only to standalone image compression).
 */
async function compressImageFallbackOnMainThread(
  file: File,
  outputName: string,
  options: CompressionOptions,
  onProgress?: (event: CompressionProgressEvent) => void,
  signal?: AbortSignal,
): Promise<CompressionResult> {
  if (signal?.aborted) throw createAbortError();

  const targetMime = normalizeRasterMime(file.name, file.type);
  if (!targetMime) {
    throw new Error(`Unsupported image format for "${file.name}".`);
  }

  onProgress?.({ progress: 25, stage: 'Decoding image (fallback)' });

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () =>
        reject(new Error(`Unable to decode image "${file.name}".`));
      element.src = objectUrl;
    });

    if (signal?.aborted) throw createAbortError();

    const maxEdge = resolveImageMaxEdge(options.preset);
    const quality = resolveQuality(options);
    const { width, height } = computeScaledDimensions(
      img.naturalWidth,
      img.naturalHeight,
      maxEdge,
    );

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Browser 2D canvas context is unavailable.');
    }

    if (targetMime === 'image/jpeg') {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, width, height);
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, width, height);

    onProgress?.({ progress: 75, stage: 'Encoding image (fallback)' });

    const blob = await new Promise<Blob | null>((resolve) => {
      if (targetMime === 'image/png') {
        canvas.toBlob(resolve, 'image/png');
      } else {
        canvas.toBlob(resolve, targetMime, quality);
      }
    });

    if (signal?.aborted) throw createAbortError();
    if (!blob || blob.size >= file.size) {
      onProgress?.({ progress: 100, stage: 'Done' });
      return {
        outputName,
        compressedSize: file.size,
        outputBlob: file,
      };
    }

    onProgress?.({ progress: 100, stage: 'Done' });
    return {
      outputName,
      compressedSize: blob.size,
      outputBlob: blob,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function ensureUniqueZipEntryName(
  desiredName: string,
  usedNames: Set<string>,
): string {
  if (!usedNames.has(desiredName)) {
    usedNames.add(desiredName);
    return desiredName;
  }

  const lastDot = desiredName.lastIndexOf('.');
  const base = lastDot > 0 ? desiredName.slice(0, lastDot) : desiredName;
  const ext = lastDot > 0 ? desiredName.slice(lastDot) : '';

  let counter = 2;
  while (usedNames.has(`${base} (${counter})${ext}`)) {
    counter += 1;
  }
  const uniqueName = `${base} (${counter})${ext}`;
  usedNames.add(uniqueName);
  return uniqueName;
}

/**
 * Web Compression Engine (100% Client-Side via Dedicated Web Workers).
 * Uses Transferable ArrayBuffers, strict worker termination on AbortSignal,
 * lazy-loaded codecs, and anti-bloat protection.
 */
export const webEngine: CompressionEngine = {
  environment: 'web',

  async compressFile(
    item: QueueFileItem,
    options: CompressionOptions,
    onProgress?: (event: CompressionProgressEvent) => void,
    signal?: AbortSignal,
  ): Promise<CompressionResult> {
    if (signal?.aborted) {
      throw createAbortError();
    }

    const sourceFile = item.file;
    if (!sourceFile) {
      throw new Error(`Missing source file data for "${item.name}".`);
    }

    onProgress?.({ progress: 4, stage: 'Reading file' });
    const sourceBuffer = await sourceFile.arrayBuffer();

    if (signal?.aborted) {
      throw createAbortError();
    }

    const worker = createWorkerForCategory(item.category);

    const workerOutcome = await new Promise<
      | { kind: 'ok'; result: CompressionResult }
      | { kind: 'fallback-canvas' }
    >((resolve, reject) => {
      let settled = false;

      const cleanup = () => {
        signal?.removeEventListener('abort', handleAbort);
        worker.onmessage = null;
        worker.onerror = null;
        worker.terminate();
      };

      const finishResolve = (
        value:
          | { kind: 'ok'; result: CompressionResult }
          | { kind: 'fallback-canvas' },
      ) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(value);
      };

      const finishReject = (reason: unknown) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(reason);
      };

      const handleAbort = () => {
        finishReject(createAbortError());
      };

      if (signal) {
        if (signal.aborted) {
          handleAbort();
          return;
        }
        signal.addEventListener('abort', handleAbort, { once: true });
      }

      worker.onmessage = (event: MessageEvent<WorkerOutboundMessage>) => {
        const message = event.data;
        if (message.type === 'progress') {
          onProgress?.({
            progress: message.progress,
            stage: message.stage,
          });
          return;
        }

        if (message.type === 'result') {
          const resolvedOutputName = resolveOutputNameForOptions(item, options);
          const formatConverted =
            item.category === 'image' &&
            Boolean(options.imageOutputFormat) &&
            options.imageOutputFormat !== 'original';

          if (
            message.alreadyOptimized ||
            (!formatConverted && message.compressedSize >= item.originalSize) ||
            message.buffer.byteLength === 0
          ) {
            finishResolve({
              kind: 'ok',
              result: {
                outputName: item.outputName,
                compressedSize: item.originalSize,
                outputBlob: sourceFile,
              },
            });
            return;
          }

          const outputBlob = new Blob([message.buffer], {
            type: message.mimeType || item.mimeType || 'application/octet-stream',
          });

          finishResolve({
            kind: 'ok',
            result: {
              outputName: resolvedOutputName,
              compressedSize: outputBlob.size,
              outputBlob,
            },
          });
          return;
        }

        if (message.type === 'error') {
          if (
            message.code === 'OFFSCREEN_CANVAS_UNSUPPORTED' &&
            item.category === 'image'
          ) {
            finishResolve({ kind: 'fallback-canvas' });
            return;
          }
          finishReject(new Error(message.message));
        }
      };

      worker.onerror = (event) => {
        finishReject(
          new Error(event.message || 'Compression worker crashed unexpectedly.'),
        );
      };

      const request: WorkerCompressRequest = {
        buffer: sourceBuffer,
        fileName: item.name,
        mimeType: item.mimeType,
        options,
      };

      // Transfer ArrayBuffer ownership to the worker (zero memory duplication).
      worker.postMessage(request, [sourceBuffer]);
    });

    if (workerOutcome.kind === 'fallback-canvas') {
      return compressImageFallbackOnMainThread(
        sourceFile,
        item.outputName,
        options,
        onProgress,
        signal,
      );
    }

    return workerOutcome.result;
  },

  async saveFile(item: QueueFileItem): Promise<void> {
    if (!item.outputBlob) {
      throw new Error(`No compressed output available for "${item.name}".`);
    }
    triggerBrowserDownload(item.outputBlob, item.outputName);
  },

  async saveAllFiles(items: QueueFileItem[]): Promise<SaveAllResult> {
    const completed = items.filter(
      (item) => item.status === 'done' && item.outputBlob,
    );
    if (completed.length === 0) {
      throw new Error('No completed files available to download.');
    }

    if (completed.length === 1 && completed[0]?.outputBlob) {
      triggerBrowserDownload(completed[0].outputBlob, completed[0].outputName);
      return {
        mode: 'single',
        count: 1,
        message: `Downloaded ${completed[0].outputName}`,
      };
    }

    const { default: JSZip } = await import('jszip');
    const zip = new JSZip();
    const usedNames = new Set<string>();

    for (const item of completed) {
      if (!item.outputBlob) continue;
      const entryName = ensureUniqueZipEntryName(item.outputName, usedNames);
      zip.file(entryName, item.outputBlob, { compression: 'STORE' });
    }

    const zipBlob = await zip.generateAsync({
      type: 'blob',
      compression: 'STORE',
    });

    const timestamp = new Date().toISOString().slice(0, 10);
    const archiveName = `kecot-compressed-${timestamp}.zip`;
    triggerBrowserDownload(zipBlob, archiveName);

    return {
      mode: 'zip',
      count: completed.length,
      message: `Downloaded ${archiveName} (${completed.length} files)`,
    };
  },
};
