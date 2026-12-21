import pdfjsWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { PDFDocumentProxy } from 'pdfjs-dist/types/src/display/api';
import type {
  EditorPageItem,
  PdfAnnotation,
  PdfMetadataSettings,
  PdfPageNumberSettings,
  PdfSourceDocument,
  PdfWatermarkSettings,
} from '../types/pdfEditor';

let pdfjsReady = false;

async function getPdfJs() {
  const pdfjsLib = await import('pdfjs-dist');
  if (!pdfjsReady) {
    pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorkerUrl;
    pdfjsReady = true;
  }
  return pdfjsLib;
}

export async function openPdfJsProxy(
  bytes: Uint8Array,
): Promise<PDFDocumentProxy> {
  const pdfjsLib = await getPdfJs();
  // Clone bytes so pdf.js worker transfer does not detach our source buffer.
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const task = pdfjsLib.getDocument({
    data: copy,
    useSystemFonts: true,
  });
  return task.promise;
}

export async function renderPdfPageToCanvas(
  proxy: PDFDocumentProxy,
  pageIndex: number,
  canvas: HTMLCanvasElement,
  scale: number,
  addedRotation: 0 | 90 | 180 | 270,
): Promise<{ width: number; height: number; cancel: () => void }> {
  const page = await proxy.getPage(pageIndex + 1);
  const totalRotation = (page.rotate + addedRotation) % 360;
  const viewport = page.getViewport({ scale, rotation: totalRotation });
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  canvas.width = Math.max(1, Math.floor(viewport.width * dpr));
  canvas.height = Math.max(1, Math.floor(viewport.height * dpr));
  canvas.style.width = `${Math.floor(viewport.width)}px`;
  canvas.style.height = `${Math.floor(viewport.height)}px`;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Unable to acquire 2D canvas context.');
  }

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, viewport.width, viewport.height);

  const renderTask = page.render({
    canvas,
    canvasContext: ctx,
    viewport,
  });

  await renderTask.promise;

  return {
    width: viewport.width,
    height: viewport.height,
    cancel: () => renderTask.cancel(),
  };
}

export async function renderThumbnailDataUrl(
  proxy: PDFDocumentProxy,
  pageIndex: number,
  addedRotation: 0 | 90 | 180 | 270,
  targetWidth = 140,
): Promise<string> {
  const page = await proxy.getPage(pageIndex + 1);
  const totalRotation = (page.rotate + addedRotation) % 360;
  const baseViewport = page.getViewport({ scale: 1, rotation: totalRotation });
  const scale = Math.max(0.15, Math.min(0.6, targetWidth / baseViewport.width));
  const viewport = page.getViewport({ scale, rotation: totalRotation });

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));

  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  await page.render({
    canvas,
    canvasContext: ctx,
    viewport,
  }).promise;

  const url = canvas.toDataURL('image/jpeg', 0.72);
  canvas.width = 0;
  canvas.height = 0;
  return url;
}

export async function readPdfMetadata(
  bytes: Uint8Array,
): Promise<PdfMetadataSettings> {
  const { PDFDocument } = await import('pdf-lib');
  const doc = await PDFDocument.load(bytes, {
    ignoreEncryption: true,
    updateMetadata: false,
  });

  return {
    title: doc.getTitle() ?? '',
    author: doc.getAuthor() ?? '',
    subject: doc.getSubject() ?? '',
    keywords: doc.getKeywords() ?? '',
    stripAll: false,
  };
}

function parseHexColor(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((ch) => ch + ch)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6);

  const num = Number.parseInt(full, 16);
  if (Number.isNaN(num)) {
    return { r: 0, g: 0, b: 0 };
  }
  return {
    r: ((num >> 16) & 255) / 255,
    g: ((num >> 8) & 255) / 255,
    b: (num & 255) / 255,
  };
}

function sanitizeWinAnsi(input: string): string {
  return input
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, '?');
}

function decodeDataUrl(dataUrl: string): { mime: string; bytes: Uint8Array } {
  const match = /^data:([^;]+);base64,(.+)$/.exec(dataUrl);
  if (!match || !match[1] || !match[2]) {
    throw new Error('Invalid image data URL.');
  }
  const binary = atob(match[2]);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return { mime: match[1].toLowerCase(), bytes };
}

interface PdfMappedRect {
  x: number;
  y: number;
  width: number;
  height: number;
  rotateDeg: 0 | 90 | 180 | 270;
}

/**
 * Maps a normalized visual rectangle (top-left origin, 0..1) onto PDF page coordinates
 * accounting for the page's effective clockwise rotation (0, 90, 180, or 270 degrees).
 */
function visualRectToPdf(
  rect: { x: number; y: number; width: number; height: number },
  pageW: number,
  pageH: number,
  rotation: 0 | 90 | 180 | 270,
): PdfMappedRect {
  switch (rotation) {
    case 0:
      return {
        x: rect.x * pageW,
        y: (1 - rect.y - rect.height) * pageH,
        width: rect.width * pageW,
        height: rect.height * pageH,
        rotateDeg: 0,
      };
    case 90:
      return {
        x: (rect.y + rect.height) * pageW,
        y: rect.x * pageH,
        width: rect.width * pageH,
        height: rect.height * pageW,
        rotateDeg: 90,
      };
    case 180:
      return {
        x: (1 - rect.x) * pageW,
        y: (rect.y + rect.height) * pageH,
        width: rect.width * pageW,
        height: rect.height * pageH,
        rotateDeg: 180,
      };
    case 270:
      return {
        x: (1 - rect.y - rect.height) * pageW,
        y: (1 - rect.x) * pageH,
        width: rect.width * pageH,
        height: rect.height * pageW,
        rotateDeg: 270,
      };
  }
}

function normalizeRotation(angle: number): 0 | 90 | 180 | 270 {
  const norm = ((Math.round(angle / 90) * 90) % 360 + 360) % 360;
  if (norm === 90 || norm === 180 || norm === 270) return norm;
  return 0;
}

export function formatPageNumberLabel(
  pageNumber: number,
  totalPages: number,
  format: PdfPageNumberSettings['format'],
): string {
  switch (format) {
    case 'page-n-of-total':
      return `Page ${pageNumber} of ${totalPages}`;
    case 'n-only':
      return `${pageNumber}`;
    default:
      return `${pageNumber} / ${totalPages}`;
  }
}

export async function exportEditedPdf(params: {
  sources: Map<string, PdfSourceDocument>;
  pages: EditorPageItem[];
  annotations: PdfAnnotation[];
  watermark: PdfWatermarkSettings;
  pageNumbers: PdfPageNumberSettings;
  metadata: PdfMetadataSettings;
}): Promise<Uint8Array> {
  const { sources, pages, annotations, watermark, pageNumbers, metadata } = params;

  if (pages.length === 0) {
    throw new Error('Cannot save an empty PDF. Keep at least one page.');
  }

  const { PDFDocument, PDFName, StandardFonts, degrees, rgb } = await import(
    'pdf-lib'
  );

  const outDoc = await PDFDocument.create();
  const loadedSources = new Map<string, Awaited<ReturnType<typeof PDFDocument.load>>>();

  for (const [sourceId, source] of sources.entries()) {
    const srcDoc = await PDFDocument.load(source.bytes, {
      ignoreEncryption: true,
      updateMetadata: false,
    });
    loadedSources.set(sourceId, srcDoc);
  }

  const fontRegular = await outDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await outDoc.embedFont(StandardFonts.HelveticaBold);

  const annotationsByPage = new Map<string, PdfAnnotation[]>();
  for (const ann of annotations) {
    const list = annotationsByPage.get(ann.pageId) ?? [];
    list.push(ann);
    annotationsByPage.set(ann.pageId, list);
  }

  for (let pageOrderIdx = 0; pageOrderIdx < pages.length; pageOrderIdx += 1) {
    const pageItem = pages[pageOrderIdx];
    if (!pageItem) continue;
    const srcDoc = loadedSources.get(pageItem.sourceId);
    if (!srcDoc) continue;

    const [copiedPage] = await outDoc.copyPages(srcDoc, [
      pageItem.sourcePageIndex,
    ]);
    if (!copiedPage) continue;

    const existingRotation = copiedPage.getRotation().angle;
    const totalRotation = normalizeRotation(
      existingRotation + pageItem.addedRotation,
    );
    copiedPage.setRotation(degrees(totalRotation));
    outDoc.addPage(copiedPage);

    const { width: pageW, height: pageH } = copiedPage.getSize();
    const visualH =
      totalRotation === 90 || totalRotation === 270 ? pageW : pageH;
    const pageAnnotations = annotationsByPage.get(pageItem.id) ?? [];

    for (const ann of pageAnnotations) {
      const mapped = visualRectToPdf(ann, pageW, pageH, totalRotation);

      if (ann.kind === 'highlight') {
        const col = parseHexColor(ann.color);
        copiedPage.drawRectangle({
          x: mapped.x,
          y: mapped.y,
          width: mapped.width,
          height: mapped.height,
          color: rgb(col.r, col.g, col.b),
          opacity: Math.min(1, Math.max(0.1, ann.opacity)),
          rotate: degrees(mapped.rotateDeg),
        });
        continue;
      }

      if (ann.kind === 'whiteout') {
        const fill = parseHexColor(ann.fillColor);
        copiedPage.drawRectangle({
          x: mapped.x,
          y: mapped.y,
          width: mapped.width,
          height: mapped.height,
          color: rgb(fill.r, fill.g, fill.b),
          opacity: 1,
          rotate: degrees(mapped.rotateDeg),
        });

        const safeText = sanitizeWinAnsi(ann.text).trim();
        if (safeText.length > 0) {
          const textCol = parseHexColor(ann.textColor);
          const fontSizePt = Math.max(6, (ann.fontSize / 792) * visualH);
          const lines = safeText.split(/\r?\n/);
          const lineHeight = fontSizePt * 1.25;

          lines.forEach((line, lineIdx) => {
            const topOffsetRatio =
              ann.y + ((lineIdx + 0.85) * lineHeight) / visualH;
            const textMapped = visualRectToPdf(
              {
                x: ann.x + 0.004,
                y: topOffsetRatio,
                width: ann.width,
                height: 0,
              },
              pageW,
              pageH,
              totalRotation,
            );
            copiedPage.drawText(line, {
              x: textMapped.x,
              y: textMapped.y,
              size: fontSizePt,
              font: fontRegular,
              color: rgb(textCol.r, textCol.g, textCol.b),
              rotate: degrees(textMapped.rotateDeg),
            });
          });
        }
        continue;
      }

      if (ann.kind === 'text') {
        const safeText = sanitizeWinAnsi(ann.text);
        if (safeText.trim().length === 0) continue;

        const textCol = parseHexColor(ann.color);
        const fontSizePt = Math.max(6, (ann.fontSize / 792) * visualH);
        const chosenFont = ann.bold ? fontBold : fontRegular;
        const lines = safeText.split(/\r?\n/);
        const lineHeight = fontSizePt * 1.25;

        lines.forEach((line, lineIdx) => {
          const topOffsetRatio =
            ann.y + ((lineIdx + 0.9) * lineHeight) / visualH;
          const textMapped = visualRectToPdf(
            {
              x: ann.x,
              y: topOffsetRatio,
              width: ann.width,
              height: 0,
            },
            pageW,
            pageH,
            totalRotation,
          );
          copiedPage.drawText(line, {
            x: textMapped.x,
            y: textMapped.y,
            size: fontSizePt,
            font: chosenFont,
            color: rgb(textCol.r, textCol.g, textCol.b),
            rotate: degrees(textMapped.rotateDeg),
          });
        });
        continue;
      }

      if (ann.kind === 'signature' || ann.kind === 'image') {
        const { mime, bytes } = decodeDataUrl(ann.dataUrl);
        const embeddedImage =
          mime === 'image/jpeg' || mime === 'image/jpg'
            ? await outDoc.embedJpg(bytes)
            : await outDoc.embedPng(bytes);

        copiedPage.drawImage(embeddedImage, {
          x: mapped.x,
          y: mapped.y,
          width: mapped.width,
          height: mapped.height,
          rotate: degrees(mapped.rotateDeg),
        });
      }
    }

    // Optional diagonal watermark across every exported page.
    if (watermark.enabled && watermark.text.trim().length > 0) {
      const safeWm = sanitizeWinAnsi(watermark.text.trim());
      const wmCol = parseHexColor(watermark.color);
      const wmSize = Math.max(12, Math.min(120, watermark.fontSize));
      const textWidth = fontBold.widthOfTextAtSize(safeWm, wmSize);
      const angleRad = (45 * Math.PI) / 180;
      const cx = pageW / 2;
      const cy = pageH / 2;

      copiedPage.drawText(safeWm, {
        x: cx - (textWidth / 2) * Math.cos(angleRad),
        y: cy - (textWidth / 2) * Math.sin(angleRad),
        size: wmSize,
        font: fontBold,
        color: rgb(wmCol.r, wmCol.g, wmCol.b),
        opacity: Math.min(0.85, Math.max(0.05, watermark.opacity)),
        rotate: degrees(45),
      });
    }

    // Optional footer page numbering (supports skipping cover pages via startFromPage).
    const oneBasedPage = pageOrderIdx + 1;
    if (pageNumbers.enabled && oneBasedPage >= Math.max(1, pageNumbers.startFromPage)) {
      const label = sanitizeWinAnsi(
        formatPageNumberLabel(oneBasedPage, pages.length, pageNumbers.format),
      );
      const pnSize = Math.max(7, Math.min(20, pageNumbers.fontSize));
      const pnCol = parseHexColor(pageNumbers.color);
      const visualW =
        totalRotation === 90 || totalRotation === 270 ? pageH : pageW;
      const labelWidthRatio =
        fontRegular.widthOfTextAtSize(label, pnSize) / Math.max(1, visualW);

      let xRatio = 0.5 - labelWidthRatio / 2;
      if (pageNumbers.position === 'bottom-left') {
        xRatio = 0.05;
      } else if (pageNumbers.position === 'bottom-right') {
        xRatio = Math.max(0.05, 0.95 - labelWidthRatio);
      }

      const pnMapped = visualRectToPdf(
        { x: xRatio, y: 0.968, width: labelWidthRatio, height: 0 },
        pageW,
        pageH,
        totalRotation,
      );

      copiedPage.drawText(label, {
        x: pnMapped.x,
        y: pnMapped.y,
        size: pnSize,
        font: fontRegular,
        color: rgb(pnCol.r, pnCol.g, pnCol.b),
        rotate: degrees(pnMapped.rotateDeg),
      });
    }
  }

  // Metadata handling: strip all or apply custom properties.
  if (metadata.stripAll) {
    outDoc.catalog.delete(PDFName.of('Metadata'));
    outDoc.setTitle('');
    outDoc.setAuthor('');
    outDoc.setSubject('');
    outDoc.setKeywords([]);
    outDoc.setProducer('');
    outDoc.setCreator('');
  } else {
    if (metadata.title.trim()) outDoc.setTitle(sanitizeWinAnsi(metadata.title.trim()));
    if (metadata.author.trim()) outDoc.setAuthor(sanitizeWinAnsi(metadata.author.trim()));
    if (metadata.subject.trim()) outDoc.setSubject(sanitizeWinAnsi(metadata.subject.trim()));
    if (metadata.keywords.trim()) {
      const kwList = metadata.keywords
        .split(',')
        .map((k) => sanitizeWinAnsi(k.trim()))
        .filter(Boolean);
      outDoc.setKeywords(kwList);
    }
    outDoc.setProducer('Kecot PDF Editor');
  }

  return outDoc.save({ useObjectStreams: true });
}
