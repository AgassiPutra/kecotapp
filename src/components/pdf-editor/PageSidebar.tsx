import { useEffect, useState, type ChangeEvent } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist/types/src/display/api';
import {
  ArrowDown,
  ArrowUp,
  CheckSquare,
  FilePlus2,
  RotateCw,
  Square,
  Trash2,
} from 'lucide-react';
import { renderThumbnailDataUrl } from '../../services/pdfEditorService';
import type { EditorPageItem } from '../../types/pdfEditor';

interface PageSidebarProps {
  pages: EditorPageItem[];
  activePageId: string | null;
  proxies: Map<string, PDFDocumentProxy>;
  onSelectPage: (pageId: string) => void;
  onToggleSelect: (pageId: string) => void;
  onToggleSelectAll: () => void;
  onMovePage: (pageId: string, direction: -1 | 1) => void;
  onRotatePage: (pageId: string) => void;
  onDeletePage: (pageId: string) => void;
  onMergePdfFile: (file: File) => void;
}

export function PageSidebar({
  pages,
  activePageId,
  proxies,
  onSelectPage,
  onToggleSelect,
  onToggleSelectAll,
  onMovePage,
  onRotatePage,
  onDeletePage,
  onMergePdfFile,
}: PageSidebarProps) {
  const [thumbnails, setThumbnails] = useState<Record<string, string>>({});

  useEffect(() => {
    let cancelled = false;

    async function loadThumbs() {
      for (const page of pages) {
        if (cancelled) break;
        const cacheKey = `${page.id}:${page.addedRotation}`;
        if (thumbnails[cacheKey]) continue;

        const proxy = proxies.get(page.sourceId);
        if (!proxy) continue;

        try {
          const url = await renderThumbnailDataUrl(
            proxy,
            page.sourcePageIndex,
            page.addedRotation,
            130,
          );
          if (!cancelled && url) {
            setThumbnails((prev) => ({ ...prev, [cacheKey]: url }));
          }
        } catch {
          // Ignore individual thumbnail render failure.
        }
      }
    }

    void loadThumbs();
    return () => {
      cancelled = true;
    };
  }, [pages, proxies, thumbnails]);

  const selectedCount = pages.filter((p) => p.selected).length;
  const allSelected = pages.length > 0 && selectedCount === pages.length;

  const handleMergeInput = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      onMergePdfFile(file);
    }
    event.target.value = '';
  };

  return (
    <aside className="flex w-52 shrink-0 flex-col border-r border-slate-200 bg-slate-50/90 dark:border-[#232832] dark:bg-[#101319]">
      <div className="flex flex-col gap-2 border-b border-slate-200 p-3 dark:border-[#232832]">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-[#9CA3AF]">
            Pages ({pages.length})
          </span>
          <button
            type="button"
            onClick={onToggleSelectAll}
            title={allSelected ? 'Clear page selection' : 'Select all pages'}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-[#3B82F6] hover:underline"
          >
            {allSelected ? (
              <>
                <CheckSquare className="h-3 w-3" />
                None
              </>
            ) : (
              <>
                <Square className="h-3 w-3" />
                Select all
              </>
            )}
          </button>
        </div>

        <label className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-dashed border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-[#3B82F6] hover:text-[#3B82F6] dark:border-[#2C3340] dark:bg-[#14171D] dark:text-[#F3F4F6] dark:hover:border-[#3B82F6]">
          <FilePlus2 className="h-3.5 w-3.5 text-[#3B82F6]" />
          Merge PDF
          <input
            type="file"
            accept=".pdf,application/pdf"
            onChange={handleMergeInput}
            className="sr-only"
          />
        </label>
      </div>

      <div className="flex-1 space-y-2.5 overflow-y-auto p-3">
        {pages.map((page, index) => {
          const isActive = page.id === activePageId;
          const thumbUrl = thumbnails[`${page.id}:${page.addedRotation}`];

          return (
            <div
              key={page.id}
              onClick={() => onSelectPage(page.id)}
              className={`group relative cursor-pointer rounded-xl border p-2 transition-all ${
                isActive
                  ? 'border-[#3B82F6] bg-[#3B82F6]/8 ring-2 ring-[#3B82F6]/25'
                  : 'border-slate-200 bg-white hover:border-slate-300 dark:border-[#232832] dark:bg-[#14171D] dark:hover:border-[#323947]'
              }`}
            >
              {/* Selection Checkbox for Split/Extract */}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleSelect(page.id);
                }}
                aria-label={`Select page ${index + 1} for extract`}
                title="Select page for Split / Extract"
                className="absolute top-2.5 left-2.5 z-10 rounded bg-white/90 p-0.5 text-slate-600 shadow-xs dark:bg-[#0B0D10]/90 dark:text-[#9CA3AF]"
              >
                {page.selected ? (
                  <CheckSquare className="h-3.5 w-3.5 text-[#3B82F6]" />
                ) : (
                  <Square className="h-3.5 w-3.5" />
                )}
              </button>

              <div className="flex h-32 items-center justify-center overflow-hidden rounded-lg bg-slate-100 dark:bg-[#0B0D10]">
                {thumbUrl ? (
                  <img
                    src={thumbUrl}
                    alt={`Page ${index + 1}`}
                    className="max-h-full max-w-full object-contain shadow-xs"
                  />
                ) : (
                  <span className="text-[11px] text-slate-400">Loading…</span>
                )}
              </div>

              <div className="mt-2 flex items-center justify-between gap-1">
                <span className="text-[11px] font-semibold text-slate-600 tabular-nums dark:text-[#9CA3AF]">
                  #{index + 1}
                  {page.addedRotation !== 0 && ` • ${page.addedRotation}°`}
                </span>

                <div
                  className="flex items-center gap-0.5"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    disabled={index === 0}
                    onClick={() => onMovePage(page.id, -1)}
                    title="Move page up"
                    className="rounded p-1 text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 disabled:opacity-30 dark:text-[#9CA3AF] dark:hover:bg-[#232832] dark:hover:text-white"
                  >
                    <ArrowUp className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    disabled={index === pages.length - 1}
                    onClick={() => onMovePage(page.id, 1)}
                    title="Move page down"
                    className="rounded p-1 text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 disabled:opacity-30 dark:text-[#9CA3AF] dark:hover:bg-[#232832] dark:hover:text-white"
                  >
                    <ArrowDown className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onRotatePage(page.id)}
                    title="Rotate 90° clockwise"
                    className="rounded p-1 text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 dark:text-[#9CA3AF] dark:hover:bg-[#232832] dark:hover:text-white"
                  >
                    <RotateCw className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    disabled={pages.length <= 1}
                    onClick={() => onDeletePage(page.id)}
                    title="Delete page"
                    className="rounded p-1 text-slate-500 hover:bg-red-500/15 hover:text-red-600 disabled:opacity-30 dark:text-[#9CA3AF] dark:hover:text-[#EF4444]"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </aside>
  );
}
