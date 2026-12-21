import { useEffect, useState, type ChangeEvent } from 'react';
import {
  ArrowDown,
  ArrowLeftRight,
  ArrowUp,
  Download,
  FileImage,
  FileText,
  Loader2,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { loadFileBytesForPreview } from '../services/engineAdapter';
import { openPdfJsProxy } from '../services/pdfEditorService';
import { useToastStore } from '../store/useToastStore';
import type { QueueFileItem } from '../types/compression';
import { formatBytes, triggerBrowserDownload } from '../utils/fileUtils';

interface ConvertToolsModalProps {
  initialTab?: 'images-to-pdf' | 'pdf-to-images';
  queuedFiles: QueueFileItem[];
  onAddFileToQueue: (file: File) => void;
  onClose: () => void;
}

type PageSizeOption = 'fit' | 'a4-portrait' | 'a4-landscape' | 'letter';
type MarginOption = 0 | 18 | 36;

interface ImageEntry {
  id: string;
  name: string;
  size: number;
  bytes: Uint8Array;
  mimeType: string;
  previewUrl: string;
}

async function normalizeImageForPdfLib(
  bytes: Uint8Array,
  mimeType: string,
): Promise<{ kind: 'jpeg' | 'png'; data: Uint8Array }> {
  const lower = mimeType.toLowerCase();
  if (lower === 'image/jpeg' || lower === 'image/jpg') {
    return { kind: 'jpeg', data: bytes };
  }
  if (lower === 'image/png') {
    return { kind: 'png', data: bytes };
  }

  // Convert WebP (or other browser-decoded raster) to PNG via canvas so pdf-lib embeds it losslessly.
  const blob = new Blob([bytes as BlobPart], { type: mimeType || 'image/webp' });
  const bitmap = await createImageBitmap(blob);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable.');
    ctx.drawImage(bitmap, 0, 0);
    const pngBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/png'),
    );
    if (!pngBlob) throw new Error('Failed to convert WebP for PDF.');
    return { kind: 'png', data: new Uint8Array(await pngBlob.arrayBuffer()) };
  } finally {
    bitmap.close();
  }
}

export function ConvertToolsModal({
  initialTab = 'images-to-pdf',
  queuedFiles,
  onAddFileToQueue,
  onClose,
}: ConvertToolsModalProps) {
  const pushToast = useToastStore((state) => state.pushToast);

  const [tab, setTab] = useState<'images-to-pdf' | 'pdf-to-images'>(initialTab);

  // Images -> PDF state
  const [imageEntries, setImageEntries] = useState<ImageEntry[]>([]);
  const [pageSize, setPageSize] = useState<PageSizeOption>('a4-portrait');
  const [margin, setMargin] = useState<MarginOption>(18);
  const [addGeneratedToQueue, setAddGeneratedToQueue] = useState(false);
  const [convertingImages, setConvertingImages] = useState(false);

  // PDF -> Images state
  const queuedPdfs = queuedFiles.filter((f) => f.category === 'pdf');
  const [selectedPdfId, setSelectedPdfId] = useState<string>(
    queuedPdfs[0]?.id ?? '',
  );
  const [uploadedPdfFile, setUploadedPdfFile] = useState<File | null>(null);
  const [outputImgFormat, setOutputImgFormat] = useState<'jpeg' | 'png'>('jpeg');
  const [exportDpi, setExportDpi] = useState<100 | 150 | 200>(150);
  const [pdfProgress, setPdfProgress] = useState<string | null>(null);
  const [convertingPdf, setConvertingPdf] = useState(false);

  // Pre-populate Images -> PDF from queued images on open.
  useEffect(() => {
    let cancelled = false;
    const createdUrls: string[] = [];

    async function preloadQueuedImages() {
      const queuedImages = queuedFiles.filter((f) => f.category === 'image');
      if (queuedImages.length === 0) return;

      const entries: ImageEntry[] = [];
      for (const item of queuedImages) {
        try {
          const bytes = await loadFileBytesForPreview(
            item,
            item.status === 'done' ? 'compressed' : 'original',
          );
          if (cancelled) return;
          const mime = item.outputBlob?.type || item.mimeType || 'image/jpeg';
          const url = URL.createObjectURL(
            new Blob([bytes as BlobPart], { type: mime }),
          );
          createdUrls.push(url);
          entries.push({
            id: crypto.randomUUID(),
            name: item.name,
            size: bytes.byteLength,
            bytes,
            mimeType: mime,
            previewUrl: url,
          });
        } catch {
          // Skip unreadable image.
        }
      }
      if (!cancelled && entries.length > 0) {
        setImageEntries(entries);
      }
    }

    void preloadQueuedImages();
    return () => {
      cancelled = true;
      for (const url of createdUrls) {
        URL.revokeObjectURL(url);
      }
    };
  }, [queuedFiles]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !convertingImages && !convertingPdf) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [convertingImages, convertingPdf, onClose]);

  const handleAddImages = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (files.length === 0) return;

    const added: ImageEntry[] = [];
    for (const file of files) {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const mime = file.type || 'image/jpeg';
      const previewUrl = URL.createObjectURL(
        new Blob([bytes as BlobPart], { type: mime }),
      );
      added.push({
        id: crypto.randomUUID(),
        name: file.name,
        size: bytes.byteLength,
        bytes,
        mimeType: mime,
        previewUrl,
      });
    }

    setImageEntries((prev) => [...prev, ...added]);
  };

  const handleMoveImage = (id: string, dir: -1 | 1) => {
    setImageEntries((prev) => {
      const idx = prev.findIndex((item) => item.id === id);
      const next = idx + dir;
      if (idx < 0 || next < 0 || next >= prev.length) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(idx, 1);
      if (moved) copy.splice(next, 0, moved);
      return copy;
    });
  };

  const handleRemoveImage = (id: string) => {
    setImageEntries((prev) => {
      const target = prev.find((item) => item.id === id);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((item) => item.id !== id);
    });
  };

  const handleBuildPdfFromImages = async () => {
    if (imageEntries.length === 0) return;
    setConvertingImages(true);

    try {
      const { PDFDocument } = await import('pdf-lib');
      const pdfDoc = await PDFDocument.create();

      for (const entry of imageEntries) {
        const normalized = await normalizeImageForPdfLib(
          entry.bytes,
          entry.mimeType,
        );
        const embedded =
          normalized.kind === 'jpeg'
            ? await pdfDoc.embedJpg(normalized.data)
            : await pdfDoc.embedPng(normalized.data);

        const imgW = embedded.width;
        const imgH = embedded.height;

        let pageW = imgW + margin * 2;
        let pageH = imgH + margin * 2;
        if (pageSize === 'a4-portrait') {
          pageW = 595.28;
          pageH = 841.89;
        } else if (pageSize === 'a4-landscape') {
          pageW = 841.89;
          pageH = 595.28;
        } else if (pageSize === 'letter') {
          pageW = 612;
          pageH = 792;
        }

        const page = pdfDoc.addPage([pageW, pageH]);
        const availW = Math.max(10, pageW - margin * 2);
        const availH = Math.max(10, pageH - margin * 2);
        const scale = Math.min(availW / imgW, availH / imgH, 1);
        const drawW =
          pageSize === 'fit' ? imgW : imgW * Math.min(availW / imgW, availH / imgH);
        const drawH =
          pageSize === 'fit' ? imgH : imgH * Math.min(availW / imgW, availH / imgH);
        const finalW = pageSize === 'fit' ? imgW * scale : drawW;
        const finalH = pageSize === 'fit' ? imgH * scale : drawH;

        page.drawImage(embedded, {
          x: (pageW - finalW) / 2,
          y: (pageH - finalH) / 2,
          width: finalW,
          height: finalH,
        });
      }

      const pdfBytes = await pdfDoc.save({ useObjectStreams: true });
      const fileName = `kecot-images-${new Date().toISOString().slice(0, 10)}.pdf`;
      const blob = new Blob([pdfBytes as BlobPart], { type: 'application/pdf' });
      triggerBrowserDownload(blob, fileName);

      if (addGeneratedToQueue) {
        onAddFileToQueue(new File([blob], fileName, { type: 'application/pdf' }));
      }

      pushToast({
        variant: 'success',
        title: 'PDF created from images',
        description: `${fileName} (${imageEntries.length} page(s), ${formatBytes(blob.size)})`,
      });
    } catch (error) {
      pushToast({
        variant: 'error',
        title: 'Failed to create PDF',
        description:
          error instanceof Error ? error.message : 'Unexpected conversion error.',
      });
    } finally {
      setConvertingImages(false);
    }
  };

  const handleConvertPdfToImages = async () => {
    setConvertingPdf(true);
    setPdfProgress('Loading PDF…');

    try {
      let pdfBytes: Uint8Array;
      let baseName = 'document';

      if (uploadedPdfFile) {
        pdfBytes = new Uint8Array(await uploadedPdfFile.arrayBuffer());
        baseName = uploadedPdfFile.name.replace(/\.pdf$/i, '');
      } else {
        const queued = queuedPdfs.find((p) => p.id === selectedPdfId);
        if (!queued) {
          throw new Error('Select a PDF from the queue or upload one first.');
        }
        pdfBytes = await loadFileBytesForPreview(
          queued,
          queued.status === 'done' ? 'compressed' : 'original',
        );
        baseName = queued.name.replace(/\.pdf$/i, '');
      }

      const proxy = await openPdfJsProxy(pdfBytes);
      const ext = outputImgFormat === 'png' ? 'png' : 'jpg';
      const mime = outputImgFormat === 'png' ? 'image/png' : 'image/jpeg';
      const scale = exportDpi / 72;

      try {
        const total = proxy.numPages;
        const renderedBlobs: Array<{ name: string; blob: Blob }> = [];

        for (let pageNum = 1; pageNum <= total; pageNum += 1) {
          setPdfProgress(`Rendering page ${pageNum} of ${total} (${exportDpi} DPI)…`);
          const page = await proxy.getPage(pageNum);
          const viewport = page.getViewport({ scale });
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.ceil(viewport.width));
          canvas.height = Math.max(1, Math.ceil(viewport.height));
          const ctx = canvas.getContext('2d');
          if (!ctx) throw new Error('Canvas 2D context unavailable.');

          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, canvas.width, canvas.height);

          await page.render({ canvas, canvasContext: ctx, viewport }).promise;

          const imgBlob = await new Promise<Blob | null>((resolve) =>
            canvas.toBlob(
              resolve,
              mime,
              outputImgFormat === 'jpeg' ? 0.88 : undefined,
            ),
          );
          canvas.width = 0;
          canvas.height = 0;
          page.cleanup();

          if (imgBlob) {
            const padded = String(pageNum).padStart(
              String(total).length,
              '0',
            );
            renderedBlobs.push({
              name: `${baseName}-page-${padded}.${ext}`,
              blob: imgBlob,
            });
          }
        }

        if (renderedBlobs.length === 1 && renderedBlobs[0]) {
          triggerBrowserDownload(renderedBlobs[0].blob, renderedBlobs[0].name);
          pushToast({
            variant: 'success',
            title: 'Exported PDF page as image',
            description: renderedBlobs[0].name,
          });
        } else if (renderedBlobs.length > 1) {
          setPdfProgress('Packaging ZIP archive…');
          const { default: JSZip } = await import('jszip');
          const zip = new JSZip();
          for (const item of renderedBlobs) {
            zip.file(item.name, item.blob, { compression: 'STORE' });
          }
          const zipBlob = await zip.generateAsync({
            type: 'blob',
            compression: 'STORE',
          });
          const zipName = `${baseName}-pages.zip`;
          triggerBrowserDownload(zipBlob, zipName);
          pushToast({
            variant: 'success',
            title: `Exported ${renderedBlobs.length} pages`,
            description: `${zipName} (${formatBytes(zipBlob.size)})`,
          });
        }
      } finally {
        await proxy.cleanup();
      }
    } catch (error) {
      pushToast({
        variant: 'error',
        title: 'PDF to Images failed',
        description:
          error instanceof Error ? error.message : 'Unexpected conversion error.',
      });
    } finally {
      setConvertingPdf(false);
      setPdfProgress(null);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Images and PDF converter"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      onClick={() => {
        if (!convertingImages && !convertingPdf) onClose();
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-[#232832] dark:bg-[#14171D]"
      >
        {/* Header + Tabs */}
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-[#232832]">
          <div className="flex items-center gap-2">
            <ArrowLeftRight className="h-4 w-4 text-[#3B82F6]" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-[#F3F4F6]">
              Local Converter — Images ↔ PDF
            </h3>
          </div>
          <button
            type="button"
            disabled={convertingImages || convertingPdf}
            onClick={onClose}
            aria-label="Close converter"
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-[#232832]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-1.5 border-b border-slate-200 bg-slate-50 p-2 dark:border-[#232832] dark:bg-[#0B0D10]">
          <button
            type="button"
            onClick={() => setTab('images-to-pdf')}
            className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition-colors ${
              tab === 'images-to-pdf'
                ? 'bg-white text-[#3B82F6] shadow-2xs dark:bg-[#19202D] dark:text-[#60A5FA]'
                : 'text-slate-600 hover:text-slate-900 dark:text-[#9CA3AF] dark:hover:text-[#F3F4F6]'
            }`}
          >
            <FileImage className="h-3.5 w-3.5" />
            Images → PDF
          </button>
          <button
            type="button"
            onClick={() => setTab('pdf-to-images')}
            className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition-colors ${
              tab === 'pdf-to-images'
                ? 'bg-white text-[#3B82F6] shadow-2xs dark:bg-[#19202D] dark:text-[#60A5FA]'
                : 'text-slate-600 hover:text-slate-900 dark:text-[#9CA3AF] dark:hover:text-[#F3F4F6]'
            }`}
          >
            <FileText className="h-3.5 w-3.5" />
            PDF → Images
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 text-xs">
          {tab === 'images-to-pdf' ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-slate-600 dark:text-[#9CA3AF]">
                  Arrange images in order ({imageEntries.length} selected)
                </span>
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:border-[#3B82F6] hover:text-[#3B82F6] dark:border-[#2C3340] dark:bg-[#0B0D10] dark:text-[#F3F4F6]">
                  <Plus className="h-3.5 w-3.5" />
                  Add Images
                  <input
                    type="file"
                    multiple
                    accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                    onChange={(e) => void handleAddImages(e)}
                    className="sr-only"
                  />
                </label>
              </div>

              {imageEntries.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-slate-500 dark:border-[#232832] dark:text-[#9CA3AF]">
                  No images added yet. Click <strong>Add Images</strong> or add
                  JPG/PNG/WebP files to your main queue first.
                </div>
              ) : (
                <ul className="max-h-56 divide-y divide-slate-200 overflow-y-auto rounded-xl border border-slate-200 dark:divide-[#232832] dark:border-[#232832]">
                  {imageEntries.map((entry, idx) => (
                    <li
                      key={entry.id}
                      className="flex items-center justify-between gap-3 px-3 py-2"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <img
                          src={entry.previewUrl}
                          alt={entry.name}
                          className="h-9 w-9 shrink-0 rounded border border-slate-200 object-cover dark:border-[#232832]"
                        />
                        <div className="min-w-0">
                          <p className="truncate font-medium text-slate-800 dark:text-[#F3F4F6]">
                            {idx + 1}. {entry.name}
                          </p>
                          <p className="text-[11px] text-slate-500 tabular-nums dark:text-[#9CA3AF]">
                            {formatBytes(entry.size)}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => handleMoveImage(entry.id, -1)}
                          className="rounded p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-30 dark:hover:bg-[#232832]"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === imageEntries.length - 1}
                          onClick={() => handleMoveImage(entry.id, 1)}
                          className="rounded p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-30 dark:hover:bg-[#232832]"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveImage(entry.id)}
                          className="rounded p-1 text-slate-500 hover:bg-red-500/15 hover:text-red-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-medium text-slate-700 dark:text-[#F3F4F6]">
                    Page Size
                  </label>
                  <select
                    value={pageSize}
                    onChange={(e) =>
                      setPageSize(e.target.value as PageSizeOption)
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-[#2C3340] dark:bg-[#0B0D10] dark:text-[#F3F4F6]"
                  >
                    <option value="a4-portrait">A4 Portrait</option>
                    <option value="a4-landscape">A4 Landscape</option>
                    <option value="letter">US Letter</option>
                    <option value="fit">Fit to Image Size</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block font-medium text-slate-700 dark:text-[#F3F4F6]">
                    Page Margin
                  </label>
                  <select
                    value={margin}
                    onChange={(e) =>
                      setMargin(Number(e.target.value) as MarginOption)
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-[#2C3340] dark:bg-[#0B0D10] dark:text-[#F3F4F6]"
                  >
                    <option value={0}>None (0 pt)</option>
                    <option value={18}>Small (18 pt)</option>
                    <option value={36}>Normal (36 pt)</option>
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3 dark:border-[#232832]">
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-600 dark:text-[#9CA3AF]">
                  <input
                    type="checkbox"
                    checked={addGeneratedToQueue}
                    onChange={(e) => setAddGeneratedToQueue(e.target.checked)}
                    className="h-3.5 w-3.5 accent-[#3B82F6]"
                  />
                  Also add new PDF to compression queue
                </label>

                <button
                  type="button"
                  disabled={imageEntries.length === 0 || convertingImages}
                  onClick={() => void handleBuildPdfFromImages()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#3B82F6] px-4 py-2 font-semibold text-white hover:bg-[#2563EB] disabled:opacity-50"
                >
                  {convertingImages ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Download className="h-3.5 w-3.5" />
                  )}
                  Create PDF
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="space-y-2">
                <label className="block font-medium text-slate-700 dark:text-[#F3F4F6]">
                  Source PDF
                </label>
                {queuedPdfs.length > 0 && (
                  <select
                    value={uploadedPdfFile ? '' : selectedPdfId}
                    onChange={(e) => {
                      setUploadedPdfFile(null);
                      setSelectedPdfId(e.target.value);
                    }}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-[#2C3340] dark:bg-[#0B0D10] dark:text-[#F3F4F6]"
                  >
                    {queuedPdfs.map((p) => (
                      <option key={p.id} value={p.id}>
                        From Queue: {p.name} ({formatBytes(p.originalSize)})
                      </option>
                    ))}
                  </select>
                )}

                <label className="flex cursor-pointer items-center justify-between rounded-lg border border-dashed border-slate-300 bg-slate-50 px-3 py-2.5 text-slate-600 hover:border-[#3B82F6] dark:border-[#2C3340] dark:bg-[#0B0D10] dark:text-[#9CA3AF]">
                  <span className="truncate">
                    {uploadedPdfFile
                      ? `Selected: ${uploadedPdfFile.name} (${formatBytes(uploadedPdfFile.size)})`
                      : 'Or pick a PDF file from your device…'}
                  </span>
                  <span className="ml-2 shrink-0 font-semibold text-[#3B82F6]">
                    Browse
                  </span>
                  <input
                    type="file"
                    accept=".pdf,application/pdf"
                    onChange={(e) => {
                      const file = e.target.files?.[0] ?? null;
                      if (file) setUploadedPdfFile(file);
                      e.target.value = '';
                    }}
                    className="sr-only"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block font-medium text-slate-700 dark:text-[#F3F4F6]">
                    Image Format
                  </label>
                  <select
                    value={outputImgFormat}
                    onChange={(e) =>
                      setOutputImgFormat(e.target.value as 'jpeg' | 'png')
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-[#2C3340] dark:bg-[#0B0D10] dark:text-[#F3F4F6]"
                  >
                    <option value="jpeg">JPG (Smaller)</option>
                    <option value="png">PNG (Lossless)</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block font-medium text-slate-700 dark:text-[#F3F4F6]">
                    Render Resolution
                  </label>
                  <select
                    value={exportDpi}
                    onChange={(e) =>
                      setExportDpi(Number(e.target.value) as 100 | 150 | 200)
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-[#2C3340] dark:bg-[#0B0D10] dark:text-[#F3F4F6]"
                  >
                    <option value={100}>100 DPI (Fast / Web)</option>
                    <option value={150}>150 DPI (Balanced)</option>
                    <option value={200}>200 DPI (High Detail)</option>
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 border-t border-slate-200 pt-3 dark:border-[#232832]">
                <span className="text-[11px] text-slate-500 dark:text-[#9CA3AF]">
                  {pdfProgress ?? 'Multi-page PDFs are automatically zipped (.zip).'}
                </span>

                <button
                  type="button"
                  disabled={
                    convertingPdf || (!uploadedPdfFile && !selectedPdfId)
                  }
                  onClick={() => void handleConvertPdfToImages()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#3B82F6] px-4 py-2 font-semibold text-white hover:bg-[#2563EB] disabled:opacity-50"
                >
                  {convertingPdf ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Download className="h-3.5 w-3.5" />
                  )}
                  Export Images
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default ConvertToolsModal;
