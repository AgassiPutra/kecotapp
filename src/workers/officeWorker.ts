/// <reference lib="webworker" />

import {
  OffscreenCanvasUnsupportedError,
  assertOffscreenCanvasSupport,
  normalizeRasterMime,
  reencodeRasterInWorker,
  resolveOfficeMediaMaxEdge,
  resolveQuality,
} from './canvasUtils';
import type {
  WorkerCompressRequest,
  WorkerOutboundMessage,
} from './workerTypes';

const workerScope = self as DedicatedWorkerGlobalScope;

const MEDIA_PATH_REGEX = /^(word|ppt|xl)\/media\/.+/i;
const MIN_MEDIA_BYTES = 15 * 1024; // Skip small icons/thumbnails (< 15 KB)

function post(message: WorkerOutboundMessage, transfer?: Transferable[]): void {
  if (transfer && transfer.length > 0) {
    workerScope.postMessage(message, transfer);
  } else {
    workerScope.postMessage(message);
  }
}

workerScope.onmessage = async (event: MessageEvent<WorkerCompressRequest>) => {
  const { buffer, mimeType, options } = event.data;

  try {
    const originalSize = buffer.byteLength;
    assertOffscreenCanvasSupport();

    post({ type: 'progress', progress: 8, stage: 'Loading archive' });
    const { default: JSZip } = await import('jszip');
    const zip = await JSZip.loadAsync(buffer);

    const mediaEntries = Object.entries(zip.files).filter(
      ([path, entry]) => !entry.dir && MEDIA_PATH_REGEX.test(path),
    );

    const rasterTargets = mediaEntries.filter(([path]) => {
      // Strictly allow safe raster formats; skip .svg, .emf, .wmf, .gif, etc.
      return normalizeRasterMime(path) !== null;
    });

    const targetBytes =
      typeof options.targetSizeKb === 'number' && options.targetSizeKb > 0
        ? Math.max(10, options.targetSizeKb) * 1024
        : null;
    const aggressiveTarget = targetBytes !== null && originalSize > targetBytes;

    const maxEdge = aggressiveTarget
      ? Math.min(resolveOfficeMediaMaxEdge(options.preset), 1024)
      : resolveOfficeMediaMaxEdge(options.preset);
    const quality = aggressiveTarget
      ? Math.min(resolveQuality(options), 0.45)
      : resolveQuality(options);

    let replacedCount = 0;

    if (rasterTargets.length > 0) {
      for (let index = 0; index < rasterTargets.length; index += 1) {
        const entryPair = rasterTargets[index];
        if (!entryPair) continue;
        const [path, entry] = entryPair;

        const targetMime = normalizeRasterMime(path);
        if (!targetMime) continue;

        const progress = 15 + Math.round(((index + 1) / rasterTargets.length) * 65);
        post({
          type: 'progress',
          progress,
          stage: `Optimizing media (${index + 1}/${rasterTargets.length})`,
        });

        const mediaBytes = await entry.async('uint8array');
        if (mediaBytes.byteLength < MIN_MEDIA_BYTES) {
          continue;
        }

        try {
          const mediaBlob = new Blob([mediaBytes as BlobPart], {
            type: targetMime,
          });
          const { buffer: compressedMedia } = await reencodeRasterInWorker(
            mediaBlob,
            targetMime,
            maxEdge,
            quality,
          );

          // Keep original entry if re-encoded bytes are not strictly smaller.
          // Preserve exact path & format so [Content_Types].xml and .rels remain valid.
          if (compressedMedia.byteLength < mediaBytes.byteLength) {
            zip.file(path, new Uint8Array(compressedMedia), {
              binary: true,
              compression: 'DEFLATE',
              compressionOptions: {
                level: options.preset === 'extreme' ? 9 : 6,
              },
            });
            replacedCount += 1;
          }
        } catch {
          // If a specific embedded image fails decoding, keep it untouched to avoid corrupting the document.
        }
      }
    }

    const deflateLevel =
      options.preset === 'extreme' || aggressiveTarget ? 9 : 6;
    post({
      type: 'progress',
      progress: 85,
      stage:
        replacedCount > 0
          ? `Repacking archive (DEFLATE Lv. ${deflateLevel})`
          : `Recompressing archive (DEFLATE Lv. ${deflateLevel})`,
    });

    const outputBytes = await zip.generateAsync(
      {
        type: 'uint8array',
        compression: 'DEFLATE',
        compressionOptions: { level: deflateLevel },
      },
      (metadata) => {
        const mapped = 85 + Math.round((metadata.percent / 100) * 13);
        post({
          type: 'progress',
          progress: Math.min(98, mapped),
          stage: `Repacking archive (${Math.round(metadata.percent)}%)`,
        });
      },
    );

    const outputBuffer = outputBytes.buffer.slice(
      outputBytes.byteOffset,
      outputBytes.byteOffset + outputBytes.byteLength,
    );

    // Anti-bloat rule: never return a larger file than original.
    if (outputBuffer.byteLength >= originalSize) {
      post({
        type: 'result',
        buffer: new ArrayBuffer(0),
        mimeType: mimeType || 'application/octet-stream',
        compressedSize: originalSize,
        alreadyOptimized: true,
      });
      return;
    }

    post({ type: 'progress', progress: 100, stage: 'Done' });
    post(
      {
        type: 'result',
        buffer: outputBuffer,
        mimeType: mimeType || 'application/octet-stream',
        compressedSize: outputBuffer.byteLength,
        alreadyOptimized: false,
      },
      [outputBuffer],
    );
  } catch (error) {
    if (error instanceof OffscreenCanvasUnsupportedError) {
      post({
        type: 'error',
        code: 'OFFSCREEN_CANVAS_UNSUPPORTED',
        message: error.message,
      });
      return;
    }

    post({
      type: 'error',
      code: 'COMPRESSION_ERROR',
      message:
        error instanceof Error
          ? error.message
          : 'Office document compression failed.',
    });
  }
};
