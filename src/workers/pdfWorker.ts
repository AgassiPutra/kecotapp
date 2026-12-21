/// <reference lib="webworker" />

import type { PDFRawStream as PDFRawStreamType } from 'pdf-lib';
import pdfjsWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type {
  CompressionOptions,
  CompressionPreset,
} from '../types/compression';
import {
  OffscreenCanvasUnsupportedError,
  assertOffscreenCanvasSupport,
  computeScaledDimensions,
  reencodeRasterInWorker,
  resolveQuality,
} from './canvasUtils';
import type {
  WorkerCompressRequest,
  WorkerOutboundMessage,
} from './workerTypes';

const workerScope = self as DedicatedWorkerGlobalScope;

const MIN_EMBEDDED_IMAGE_BYTES = 12 * 1024; // Skip tiny logos/icons (< 12 KB)

function post(message: WorkerOutboundMessage, transfer?: Transferable[]): void {
  if (transfer && transfer.length > 0) {
    workerScope.postMessage(message, transfer);
  } else {
    workerScope.postMessage(message);
  }
}

function resolvePdfImageMaxEdge(preset: CompressionPreset): number {
  switch (preset) {
    case 'extreme':
      return 1200;
    case 'balanced':
      return 1800;
    case 'light':
      return 2400;
  }
}

function resolveRasterizeDpi(preset: CompressionPreset): number {
  switch (preset) {
    case 'extreme':
      return 96;
    case 'balanced':
      return 144;
    case 'light':
      return 200;
  }
}

async function inflateZlib(compressed: Uint8Array): Promise<Uint8Array | null> {
  if (typeof DecompressionStream === 'undefined') return null;

  try {
    const stream = new Blob([compressed as BlobPart])
      .stream()
      .pipeThrough(new DecompressionStream('deflate'));
    const buffer = await new Response(stream).arrayBuffer();
    return new Uint8Array(buffer);
  } catch {
    return null;
  }
}

async function reencodeRawPixelsToJpeg(
  rawBytes: Uint8Array,
  width: number,
  height: number,
  channels: 1 | 3,
  maxEdge: number,
  quality: number,
): Promise<{ bytes: Uint8Array; width: number; height: number } | null> {
  const expectedLength = width * height * channels;
  if (rawBytes.byteLength !== expectedLength) {
    return null;
  }

  const rgba = new Uint8ClampedArray(width * height * 4);
  if (channels === 3) {
    for (let src = 0, dst = 0; src < rawBytes.byteLength; src += 3, dst += 4) {
      rgba[dst] = rawBytes[src] ?? 0;
      rgba[dst + 1] = rawBytes[src + 1] ?? 0;
      rgba[dst + 2] = rawBytes[src + 2] ?? 0;
      rgba[dst + 3] = 255;
    }
  } else {
    for (let src = 0, dst = 0; src < rawBytes.byteLength; src += 1, dst += 4) {
      const gray = rawBytes[src] ?? 0;
      rgba[dst] = gray;
      rgba[dst + 1] = gray;
      rgba[dst + 2] = gray;
      rgba[dst + 3] = 255;
    }
  }

  const srcCanvas = new OffscreenCanvas(width, height);
  const srcCtx = srcCanvas.getContext('2d');
  if (!srcCtx) return null;
  srcCtx.putImageData(new ImageData(rgba, width, height), 0, 0);

  const target = computeScaledDimensions(width, height, maxEdge);
  let outCanvas = srcCanvas;
  if (target.resized) {
    outCanvas = new OffscreenCanvas(target.width, target.height);
    const outCtx = outCanvas.getContext('2d');
    if (!outCtx) return null;
    outCtx.imageSmoothingEnabled = true;
    outCtx.imageSmoothingQuality = 'high';
    outCtx.fillStyle = '#FFFFFF';
    outCtx.fillRect(0, 0, target.width, target.height);
    outCtx.drawImage(srcCanvas, 0, 0, target.width, target.height);
  }

  const blob = await outCanvas.convertToBlob({ type: 'image/jpeg', quality });
  const buffer = await blob.arrayBuffer();
  return {
    bytes: new Uint8Array(buffer),
    width: target.width,
    height: target.height,
  };
}

/**
 * Default PDF compression: preserves selectable text & vector graphics.
 * Strips heavy XMP/info metadata, recompresses safe embedded raster XObjects,
 * and saves with compressed object streams.
 */
async function compressPdfPreservingText(
  inputBuffer: ArrayBuffer,
  options: CompressionOptions,
): Promise<Uint8Array> {
  post({ type: 'progress', progress: 10, stage: 'Loading PDF structure' });

  const { PDFDocument, PDFName, PDFNumber, PDFRawStream } = await import(
    'pdf-lib'
  );

  const pdfDoc = await PDFDocument.load(inputBuffer, {
    ignoreEncryption: true,
    updateMetadata: false,
  });

  // Strip bloated XMP metadata stream and redundant document metadata.
  pdfDoc.catalog.delete(PDFName.of('Metadata'));
  pdfDoc.setProducer('');
  pdfDoc.setCreator('');
  pdfDoc.setKeywords([]);
  pdfDoc.setSubject('');

  const canUseOffscreen =
    typeof OffscreenCanvas !== 'undefined' &&
    typeof createImageBitmap === 'function';

  if (canUseOffscreen) {
    const indirectObjects = pdfDoc.context.enumerateIndirectObjects();
    const imageStreams: Array<{
      ref: (typeof indirectObjects)[number][0];
      stream: PDFRawStreamType;
    }> = [];

    const subtypeKey = PDFName.of('Subtype');
    const imageName = PDFName.of('Image');
    const imageMaskKey = PDFName.of('ImageMask');

    for (const [ref, object] of indirectObjects) {
      if (!(object instanceof PDFRawStream)) continue;
      if (object.dict.get(subtypeKey) !== imageName) continue;
      if (object.dict.get(imageMaskKey)) continue;
      if (object.contents.byteLength < MIN_EMBEDDED_IMAGE_BYTES) continue;
      imageStreams.push({ ref, stream: object });
    }

    const quality = resolveQuality(options);
    const maxEdge = resolvePdfImageMaxEdge(options.preset);
    const filterKey = PDFName.of('Filter');
    const dctName = PDFName.of('DCTDecode');
    const flateName = PDFName.of('FlateDecode');
    const widthKey = PDFName.of('Width');
    const heightKey = PDFName.of('Height');
    const lengthKey = PDFName.of('Length');
    const colorSpaceKey = PDFName.of('ColorSpace');
    const bpcKey = PDFName.of('BitsPerComponent');
    const sMaskKey = PDFName.of('SMask');
    const maskKey = PDFName.of('Mask');
    const decodeParmsKey = PDFName.of('DecodeParms');
    const decodeKey = PDFName.of('Decode');
    const deviceRgbName = PDFName.of('DeviceRGB');
    const deviceGrayName = PDFName.of('DeviceGray');

    for (let index = 0; index < imageStreams.length; index += 1) {
      const target = imageStreams[index];
      if (!target) continue;

      const progress =
        18 + Math.round(((index + 1) / imageStreams.length) * 62);
      post({
        type: 'progress',
        progress,
        stage: `Optimizing embedded images (${index + 1}/${imageStreams.length})`,
      });

      const { ref, stream } = target;
      const filterObj = stream.dict.get(filterKey);
      const hasAlphaMask = Boolean(
        stream.dict.get(sMaskKey) || stream.dict.get(maskKey),
      );

      // Case 1: Embedded JPEG (/DCTDecode)
      if (filterObj === dctName) {
        try {
          const jpegBlob = new Blob([stream.contents as BlobPart], {
            type: 'image/jpeg',
          });
          // Keep original pixel dimensions if an SMask/Mask is attached so alpha stays aligned.
          const effectiveMaxEdge = hasAlphaMask
            ? Number.POSITIVE_INFINITY
            : maxEdge;

          const {
            buffer: newBuffer,
            width,
            height,
          } = await reencodeRasterInWorker(
            jpegBlob,
            'image/jpeg',
            effectiveMaxEdge,
            quality,
          );

          if (newBuffer.byteLength < stream.contents.byteLength) {
            const newBytes = new Uint8Array(newBuffer);
            const nextDict = stream.dict.clone(pdfDoc.context);
            nextDict.set(widthKey, PDFNumber.of(width));
            nextDict.set(heightKey, PDFNumber.of(height));
            nextDict.set(lengthKey, PDFNumber.of(newBytes.byteLength));
            pdfDoc.context.assign(ref, PDFRawStream.of(nextDict, newBytes));
          }
        } catch {
          // Leave exotic JPEG streams (e.g. CMYK/YCCK) intact to avoid visual artifacts.
        }
        continue;
      }

      // Case 2: Simple uncompressed/Flate RGB or Grayscale raster without masks or custom decode params
      if (
        filterObj === flateName &&
        !hasAlphaMask &&
        !stream.dict.get(decodeParmsKey) &&
        !stream.dict.get(decodeKey)
      ) {
        const bpcObj = stream.dict.get(bpcKey);
        const widthObj = stream.dict.get(widthKey);
        const heightObj = stream.dict.get(heightKey);
        const colorSpaceObj = stream.dict.get(colorSpaceKey);

        const isSimpleColorSpace =
          colorSpaceObj === deviceRgbName || colorSpaceObj === deviceGrayName;

        if (
          isSimpleColorSpace &&
          bpcObj instanceof PDFNumber &&
          bpcObj.asNumber() === 8 &&
          widthObj instanceof PDFNumber &&
          heightObj instanceof PDFNumber
        ) {
          try {
            const inflated = await inflateZlib(stream.contents);
            if (!inflated) continue;

            const channels: 1 | 3 = colorSpaceObj === deviceRgbName ? 3 : 1;
            const reencoded = await reencodeRawPixelsToJpeg(
              inflated,
              widthObj.asNumber(),
              heightObj.asNumber(),
              channels,
              maxEdge,
              quality,
            );

            if (
              reencoded &&
              reencoded.bytes.byteLength < stream.contents.byteLength
            ) {
              const nextDict = stream.dict.clone(pdfDoc.context);
              nextDict.set(filterKey, dctName);
              nextDict.set(colorSpaceKey, deviceRgbName);
              nextDict.set(bpcKey, PDFNumber.of(8));
              nextDict.set(widthKey, PDFNumber.of(reencoded.width));
              nextDict.set(heightKey, PDFNumber.of(reencoded.height));
              nextDict.set(lengthKey, PDFNumber.of(reencoded.bytes.byteLength));
              nextDict.delete(decodeParmsKey);
              pdfDoc.context.assign(
                ref,
                PDFRawStream.of(nextDict, reencoded.bytes),
              );
            }
          } catch {
            // Skip safely if decoding fails.
          }
        }
      }
    }
  }

  post({ type: 'progress', progress: 88, stage: 'Rebuilding PDF streams' });
  return pdfDoc.save({
    useObjectStreams: true,
    addDefaultPage: false,
  });
}

/**
 * Worker-safe CanvasFactory for pdfjs-dist v6 so rendering never accesses DOM `document`.
 */
class WorkerOffscreenCanvasFactory {
  create(width: number, height: number) {
    const safeW = Math.max(1, Math.ceil(width));
    const safeH = Math.max(1, Math.ceil(height));
    const canvas = new OffscreenCanvas(safeW, safeH);
    const context = canvas.getContext('2d');
    return { canvas, context };
  }

  reset(
    canvasAndContext: { canvas: OffscreenCanvas | null; context: unknown },
    width: number,
    height: number,
  ) {
    if (!canvasAndContext.canvas) return;
    canvasAndContext.canvas.width = Math.max(1, Math.ceil(width));
    canvasAndContext.canvas.height = Math.max(1, Math.ceil(height));
  }

  destroy(canvasAndContext: {
    canvas: OffscreenCanvas | null;
    context: unknown;
  }) {
    if (canvasAndContext.canvas) {
      canvasAndContext.canvas.width = 0;
      canvasAndContext.canvas.height = 0;
    }
    canvasAndContext.canvas = null;
    canvasAndContext.context = null;
  }

  getNoAlphaContext(canvas: OffscreenCanvas) {
    return canvas.getContext('2d', { alpha: false });
  }
}

/**
 * Worker-safe no-op FilterFactory for pdfjs-dist v6 (avoids DOM SVG filter nodes).
 */
class WorkerFilterFactory {
  addFilter() {
    return 'none';
  }
  addHCMFilter() {
    return 'none';
  }
  addAlphaFilter() {
    return 'none';
  }
  addLuminosityFilter() {
    return 'none';
  }
  addKnockoutFilter() {
    return 'none';
  }
  addHighlightHCMFilter() {
    return 'none';
  }
  addSelectionHCMFilter() {
    return 'none';
  }
  addSelectionFilter() {
    return 'none';
  }
  createSelectionStyle() {
    return null;
  }
  destroy() {
    // No DOM nodes to dispose.
  }
}

/**
 * Opt-in PDF rasterization: renders every page via local bundled pdfjs-dist
 * at preset DPI, encodes to JPEG, and rebuilds a compact PDF via pdf-lib.
 */
async function compressPdfByRasterizing(
  inputBuffer: ArrayBuffer,
  options: CompressionOptions,
  overrideParams?: { dpi: number; quality: number },
): Promise<Uint8Array> {
  assertOffscreenCanvasSupport();

  post({ type: 'progress', progress: 8, stage: 'Loading PDF renderer' });

  const [pdfjsLib, { PDFDocument }] = await Promise.all([
    import('pdfjs-dist'),
    import('pdf-lib'),
  ]);

  // Bundle pdfjs worker locally (same-origin asset) so COOP/COEP require-corp never blocks it.
  pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorkerUrl;

  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(inputBuffer.slice(0)),
    disableFontFace: true,
    useSystemFonts: false,
    CanvasFactory: WorkerOffscreenCanvasFactory as unknown as object,
    FilterFactory: WorkerFilterFactory as unknown as object,
  });

  const srcPdf = await loadingTask.promise;

  try {
    const outPdf = await PDFDocument.create();
    const dpi = overrideParams?.dpi ?? resolveRasterizeDpi(options.preset);
    const scale = dpi / 72;
    const quality = overrideParams?.quality ?? resolveQuality(options);
    const totalPages = srcPdf.numPages;

    for (let pageNum = 1; pageNum <= totalPages; pageNum += 1) {
      const progress = 12 + Math.round(((pageNum - 1) / totalPages) * 76);
      post({
        type: 'progress',
        progress,
        stage: `Rasterizing page ${pageNum}/${totalPages} (${dpi} DPI)`,
      });

      const page = await srcPdf.getPage(pageNum);
      const baseViewport = page.getViewport({ scale: 1 });
      const renderViewport = page.getViewport({ scale });

      const pixelW = Math.max(1, Math.ceil(renderViewport.width));
      const pixelH = Math.max(1, Math.ceil(renderViewport.height));
      const canvas = new OffscreenCanvas(pixelW, pixelH);
      const context = canvas.getContext('2d', { alpha: false });

      if (!context) {
        page.cleanup();
        throw new Error('Unable to acquire 2D context for PDF rasterization.');
      }

      context.fillStyle = '#FFFFFF';
      context.fillRect(0, 0, pixelW, pixelH);

      await page.render({
        canvas: canvas as unknown as HTMLCanvasElement,
        canvasContext: context as unknown as CanvasRenderingContext2D,
        viewport: renderViewport,
      }).promise;

      const jpegBlob = await canvas.convertToBlob({
        type: 'image/jpeg',
        quality,
      });
      const jpegBytes = new Uint8Array(await jpegBlob.arrayBuffer());

      const embeddedImage = await outPdf.embedJpg(jpegBytes);
      const outPage = outPdf.addPage([baseViewport.width, baseViewport.height]);
      outPage.drawImage(embeddedImage, {
        x: 0,
        y: 0,
        width: baseViewport.width,
        height: baseViewport.height,
      });

      // Release canvas and page memory promptly on every iteration.
      canvas.width = 0;
      canvas.height = 0;
      page.cleanup();
    }

    post({ type: 'progress', progress: 92, stage: 'Assembling rasterized PDF' });
    return outPdf.save({ useObjectStreams: true });
  } finally {
    await srcPdf.cleanup();
    await loadingTask.destroy();
  }
}

workerScope.onmessage = async (event: MessageEvent<WorkerCompressRequest>) => {
  const { buffer, options } = event.data;

  try {
    const originalSize = buffer.byteLength;
    const targetBytes =
      typeof options.targetSizeKb === 'number' && options.targetSizeKb > 0
        ? Math.max(10, options.targetSizeKb) * 1024
        : null;

    let outputBytes = options.rasterizePdf
      ? await compressPdfByRasterizing(buffer, options)
      : await compressPdfPreservingText(buffer, options);

    // Target Size Mode refinement: progressively tighten rasterized DPI/quality if needed.
    if (targetBytes !== null && outputBytes.byteLength > targetBytes) {
      const passes = [
        { dpi: 132, quality: 0.68 },
        { dpi: 104, quality: 0.5 },
        { dpi: 84, quality: 0.38 },
        { dpi: 72, quality: 0.28 },
      ];

      for (const pass of passes) {
        try {
          const candidate = await compressPdfByRasterizing(
            buffer,
            options,
            pass,
          );
          if (candidate.byteLength < outputBytes.byteLength) {
            outputBytes = candidate;
          }
          if (outputBytes.byteLength <= targetBytes) {
            break;
          }
        } catch {
          break;
        }
      }
    }

    const outputBuffer = outputBytes.buffer.slice(
      outputBytes.byteOffset,
      outputBytes.byteOffset + outputBytes.byteLength,
    );

    // Anti-bloat rule: never produce a PDF larger than or equal to the original.
    if (outputBuffer.byteLength >= originalSize) {
      post({
        type: 'result',
        buffer: new ArrayBuffer(0),
        mimeType: 'application/pdf',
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
        mimeType: 'application/pdf',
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
        error instanceof Error ? error.message : 'PDF compression failed.',
    });
  }
};
