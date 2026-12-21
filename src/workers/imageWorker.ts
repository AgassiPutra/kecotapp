/// <reference lib="webworker" />

import {
  OffscreenCanvasUnsupportedError,
  normalizeRasterMime,
  reencodeRasterInWorker,
  resolveImageMaxEdge,
  resolveQuality,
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

workerScope.onmessage = async (event: MessageEvent<WorkerCompressRequest>) => {
  const { buffer, fileName, mimeType, options } = event.data;

  try {
    const originalSize = buffer.byteLength;
    const targetMime = normalizeRasterMime(fileName, mimeType);
    if (!targetMime) {
      throw new Error(`Unsupported image format for "${fileName}".`);
    }

    post({ type: 'progress', progress: 15, stage: 'Decoding image' });

    const maxEdge = resolveImageMaxEdge(options.preset);
    const quality = resolveQuality(options);
    const sourceBlob = new Blob([buffer], { type: targetMime });

    post({ type: 'progress', progress: 45, stage: 'Optimizing pixels' });

    const { buffer: encodedBuffer } = await reencodeRasterInWorker(
      sourceBlob,
      targetMime,
      maxEdge,
      quality,
    );

    post({ type: 'progress', progress: 92, stage: 'Comparing output size' });

    // Anti-bloat rule: never return a file larger than or equal to the original.
    if (encodedBuffer.byteLength >= originalSize) {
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
