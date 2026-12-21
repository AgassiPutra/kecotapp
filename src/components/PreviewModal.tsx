import { useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  FolderOpen,
  Loader2,
  MoveHorizontal,
  X,
} from 'lucide-react';
import {
  isDesktop,
  loadFileBytesForPreview,
} from '../services/engineAdapter';
import {
  openPdfJsProxy,
  renderThumbnailDataUrl,
} from '../services/pdfEditorService';
import type { QueueFileItem } from '../types/compression';
import { calculateSavingsPercent, formatBytes } from '../utils/fileUtils';

interface PreviewModalProps {
  item: QueueFileItem;
  onSave: (item: QueueFileItem) => void;
  onClose: () => void;
}

export function PreviewModal({ item, onSave, onClose }: PreviewModalProps) {
  const desktopMode = isDesktop();
  const [splitPct, setSplitPct] = useState(50);
  const [beforeUrl, setBeforeUrl] = useState<string | null>(null);
  const [afterUrl, setAfterUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pageIndex, setPageIndex] = useState(0);
  const [pageCount, setPageCount] = useState(1);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  useEffect(() => {
    let cancelled = false;
    const objectUrls: string[] = [];

    async function load() {
      setLoading(true);
      setError(null);

      try {
        const [origBytes, compBytes] = await Promise.all([
          loadFileBytesForPreview(item, 'original'),
          loadFileBytesForPreview(item, 'compressed'),
        ]);
        if (cancelled) return;

        if (item.category === 'image') {
          const origBlob = new Blob([origBytes as BlobPart], {
            type: item.mimeType || 'image/png',
          });
          const compBlob = new Blob([compBytes as BlobPart], {
            type: item.outputBlob?.type || item.mimeType || 'image/png',
          });
          const u1 = URL.createObjectURL(origBlob);
          const u2 = URL.createObjectURL(compBlob);
          objectUrls.push(u1, u2);
          setBeforeUrl(u1);
          setAfterUrl(u2);
          setPageCount(1);
          setLoading(false);
          return;
        }

        if (item.category === 'pdf') {
          const [origProxy, compProxy] = await Promise.all([
            openPdfJsProxy(origBytes),
            openPdfJsProxy(compBytes),
          ]);
          try {
            if (cancelled) return;
            const total = Math.min(origProxy.numPages, compProxy.numPages);
            setPageCount(Math.max(1, total));
            const safeIdx = Math.min(pageIndex, Math.max(0, total - 1));
            const [beforeData, afterData] = await Promise.all([
              renderThumbnailDataUrl(origProxy, safeIdx, 0, 1080),
              renderThumbnailDataUrl(compProxy, safeIdx, 0, 1080),
            ]);
            if (cancelled) return;
            setBeforeUrl(beforeData);
            setAfterUrl(afterData);
            setLoading(false);
          } finally {
            await Promise.all([origProxy.cleanup(), compProxy.cleanup()]);
          }
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : 'Unable to generate preview.',
          );
          setLoading(false);
        }
      }
    }

    void load();

    return () => {
      cancelled = true;
      for (const u of objectUrls) {
        URL.revokeObjectURL(u);
      }
    };
  }, [item, pageIndex]);

  const compressedSize = item.compressedSize ?? item.originalSize;
  const savings = calculateSavingsPercent(item.originalSize, compressedSize);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Before and after preview for ${item.name}`}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-[#232832] dark:bg-[#14171D]"
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3 dark:border-[#232832]">
          <div className="min-w-0">
            <h3
              className="truncate text-sm font-semibold text-slate-900 dark:text-[#F3F4F6]"
              title={item.name}
            >
              Before / After Preview — {item.name}
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 tabular-nums dark:text-[#9CA3AF]">
              Original: <strong>{formatBytes(item.originalSize)}</strong> →
              Compressed: <strong>{formatBytes(compressedSize)}</strong>
              {savings > 0 && (
                <span className="ml-1.5 font-semibold text-emerald-600 dark:text-[#10B981]">
                  (-{savings}%)
                </span>
              )}
            </p>
          </div>

          <div className="flex items-center gap-2">
            {item.category === 'pdf' && pageCount > 1 && (
              <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-1.5 py-1 text-xs tabular-nums dark:border-[#232832] dark:bg-[#0B0D10]">
                <button
                  type="button"
                  disabled={pageIndex <= 0 || loading}
                  onClick={() => setPageIndex((p) => Math.max(0, p - 1))}
                  className="rounded p-0.5 hover:bg-slate-200 disabled:opacity-35 dark:hover:bg-[#232832]"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
                <span className="px-1 text-[11px] text-slate-600 dark:text-[#9CA3AF]">
                  {pageIndex + 1} / {pageCount}
                </span>
                <button
                  type="button"
                  disabled={pageIndex >= pageCount - 1 || loading}
                  onClick={() =>
                    setPageIndex((p) => Math.min(pageCount - 1, p + 1))
                  }
                  className="rounded p-0.5 hover:bg-slate-200 disabled:opacity-35 dark:hover:bg-[#232832]"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => onSave(item)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#3B82F6] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#2563EB]"
            >
              {desktopMode ? (
                <FolderOpen className="h-3.5 w-3.5" />
              ) : (
                <Download className="h-3.5 w-3.5" />
              )}
              {desktopMode ? 'Reveal' : 'Save'}
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close preview"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-100 dark:border-[#232832] dark:text-[#9CA3AF] dark:hover:bg-[#1B2029]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Comparison Viewport */}
        <div className="relative flex min-h-[380px] flex-1 items-center justify-center overflow-hidden bg-slate-100 p-4 dark:bg-[#0B0D10]">
          {loading ? (
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-[#9CA3AF]">
              <Loader2 className="h-4 w-4 animate-spin text-[#3B82F6]" />
              Rendering comparison…
            </div>
          ) : error ? (
            <p className="text-xs text-red-600 dark:text-[#EF4444]">{error}</p>
          ) : beforeUrl && afterUrl ? (
            <div className="relative inline-flex max-h-[68vh] max-w-full select-none overflow-hidden rounded-xl border border-slate-300 bg-white shadow-lg dark:border-[#232832]">
              {/* Right / Base Layer: Compressed */}
              <img
                src={afterUrl}
                alt="Compressed version"
                draggable={false}
                className="block max-h-[68vh] max-w-full object-contain"
              />

              {/* Left / Clipped Layer: Original */}
              <div
                className="pointer-events-none absolute inset-0 overflow-hidden"
                style={{ clipPath: `inset(0 ${100 - splitPct}% 0 0)` }}
              >
                <img
                  src={beforeUrl}
                  alt="Original version"
                  draggable={false}
                  className="h-full w-full object-contain"
                />
              </div>

              {/* Divider Line + Handle */}
              <div
                className="pointer-events-none absolute inset-y-0 w-0.5 bg-[#3B82F6] shadow-[0_0_8px_rgba(59,130,246,0.9)]"
                style={{ left: `${splitPct}%` }}
              >
                <div className="absolute top-1/2 left-1/2 flex h-8 w-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-white bg-[#3B82F6] text-white shadow-md">
                  <MoveHorizontal className="h-4 w-4" />
                </div>
              </div>

              {/* Corner Labels */}
              <span className="pointer-events-none absolute top-2.5 left-2.5 rounded-md bg-black/70 px-2 py-0.5 text-[11px] font-semibold text-white">
                Original ({formatBytes(item.originalSize)})
              </span>
              <span className="pointer-events-none absolute top-2.5 right-2.5 rounded-md bg-emerald-600/90 px-2 py-0.5 text-[11px] font-semibold text-white">
                Compressed ({formatBytes(compressedSize)})
              </span>

              {/* Accessible Invisible Full-Area Range Control */}
              <input
                type="range"
                min={0}
                max={100}
                value={splitPct}
                onChange={(e) => setSplitPct(Number(e.target.value))}
                aria-label="Before and after split position"
                className="absolute inset-0 h-full w-full cursor-ew-resize opacity-0"
              />
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export default PreviewModal;
