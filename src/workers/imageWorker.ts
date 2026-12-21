/// <reference lib="webworker" />

import type { ImageOutputFormat } from '../types/compression';
import {
  OffscreenCanvasUnsupportedError,
  assertOffscreenCanvasSupport,
  normalizeRasterMime,
  reencodeRasterInWorker,
  resolveImageMaxEdge,
  resolveQuality,
  type SupportedRasterMime,
} from './canvasUtils';
import type {
  WorkerCompressRequest,
  WorkerOutboundMessage,
} from './workerTypes';

const workerScope = self as DedicatedWorkerGlobalScope;

function post(message: WorkerOutboundMessage, transfer?: Transferable[]): void {
  if (transfer && transfer.length > 0) {
    workerScope.postMessage(message, transfer);
  } else {
    workerScope.postMessage(message);
  }
}

function resolveTargetMime(
  sourceMime: SupportedRasterMime,
  outputFormat?: ImageOutputFormat,
): SupportedRasterMime {
  switch (outputFormat) {
    case 'webp':
      return 'image/webp';
    case 'jpeg':
      return 'image/jpeg';
    case 'png':
      return 'image/png';
    default:
      return sourceMime;
  }
}

async function fitImageToTargetSize(
  sourceBlob: Blob,
  targetMime: SupportedRasterMime,
  initialMaxEdge: number,
  targetBytes: number,
): Promise<ArrayBuffer> {
  assertOffscreenCanvasSupport();
  const probe = await createImageBitmap(sourceBlob);
  const naturalLongest = Math.max(probe.width, probe.height);
  probe.close();

  let currentEdge = Number.isFinite(initialMaxEdge)
    ? Math.min(naturalLongest, initialMaxEdge)
    : naturalLongest;

  let bestBuffer: ArrayBuffer | null = null;

  for (let scaleStep = 0; scaleStep < 5; scaleStep += 1) {
    post({
      type: 'progress',
      progress: 30 + scaleStep * 12,
      stage: `Fitting under ${Math.round(targetBytes / 1024)} KB (pass ${scaleStep + 1})`,
    });

    if (targetMime === 'image/png') {
      const { buffer } = await reencodeRasterInWorker(
        sourceBlob,
        'image/png',
        currentEdge,
        0.8,
      );
      if (buffer.byteLength <= targetBytes) {
        return buffer;
      }
      if (!bestBuffer || buffer.byteLength < bestBuffer.byteLength) {
        bestBuffer = buffer;
      }
    } else {
      let low = 0.1;
      let high = 0.92;
      let localBest: ArrayBuffer | null = null;

      for (let iter = 0; iter < 6; iter += 1) {
        const mid = (low + high) / 2;
        const { buffer } = await reencodeRasterInWorker(
          sourceBlob,
          targetMime,
          currentEdge,
          mid,
        );

        if (buffer.byteLength <= targetBytes) {
          localBest = buffer;
          low = mid + 0.02;
        } else {
          if (!bestBuffer || buffer.byteLength < bestBuffer.byteLength) {
            bestBuffer = buffer;
          }
          high = mid - 0.02;
        }
        if (high < low) break;
      }

      if (localBest) {
        return localBest;
      }
    }

    if (currentEdge <= 360) break;
    currentEdge = Math.max(360, Math.round(currentEdge * 0.72));
  }

  if (!bestBuffer) {
    throw new Error('Unable to fit image to target size.');
  }
  return bestBuffer;
}

workerScope.onmessage = async (event: MessageEvent<WorkerCompressRequest>) => {
  const { buffer, fileName, mimeType, options } = event.data;

  try {
    const originalSize = buffer.byteLength;
    const sourceMime = normalizeRasterMime(fileName, mimeType);
    if (!sourceMime) {
      throw new Error(`Unsupported image format for "${fileName}".`);
    }

    const targetMime = resolveTargetMime(sourceMime, options.imageOutputFormat);
    const formatChanged = targetMime !== sourceMime;

    post({ type: 'progress', progress: 15, stage: 'Decoding image' });

    const maxEdge = resolveImageMaxEdge(options.preset);
    const quality = resolveQuality(options);
    const sourceBlob = new Blob([buffer], { type: sourceMime });

    let encodedBuffer: ArrayBuffer;

    if (typeof options.targetSizeKb === 'number' && options.targetSizeKb > 0) {
      const targetBytes = Math.max(10, options.targetSizeKb) * 1024;
      encodedBuffer = await fitImageToTargetSize(
        sourceBlob,
        targetMime,
        maxEdge,
        targetBytes,
      );
    } else {
      post({
        type: 'progress',
        progress: 45,
        stage: formatChanged
          ? `Converting to ${targetMime.replace('image/', '').toUpperCase()}`
          : 'Optimizing pixels',
      });
      const result = await reencodeRasterInWorker(
        sourceBlob,
        targetMime,
        maxEdge,
        quality,
      );
      encodedBuffer = result.buffer;
    }

    post({ type: 'progress', progress: 92, stage: 'Comparing output size' });

    // Anti-bloat rule applies when keeping original format; explicit conversions always keep new format.
    if (!formatChanged && encodedBuffer.byteLength >= originalSize) {
      post({
        type: 'result',
        buffer: new ArrayBuffer(0),
        mimeType: targetMime,
        compressedSize: originalSize,
        alreadyOptimized: true,
      });
      return;
    }

    post({ type: 'progress', progress: 100, stage: 'Done' });
    post(
      {
        type: 'result',
        buffer: encodedBuffer,
        mimeType: targetMime,
        compressedSize: encodedBuffer.byteLength,
        alreadyOptimized: false,
      },
      [encodedBuffer],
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
        error instanceof Error ? error.message : 'Image compression failed.',
    });
  }
};
