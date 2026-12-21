import type { CompressionOptions } from '../types/compression';

export interface WorkerCompressRequest {
  buffer: ArrayBuffer;
  fileName: string;
  mimeType: string;
  options: CompressionOptions;
}

export type WorkerErrorCode =
  | 'OFFSCREEN_CANVAS_UNSUPPORTED'
  | 'COMPRESSION_ERROR';

export type WorkerOutboundMessage =
  | {
      type: 'progress';
      progress: number;
      stage?: string;
    }
  | {
      type: 'result';
      buffer: ArrayBuffer;
      mimeType: string;
      compressedSize: number;
      alreadyOptimized: boolean;
    }
  | {
      type: 'error';
      message: string;
      code?: WorkerErrorCode;
    };
