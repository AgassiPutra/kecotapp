import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
} from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist/types/src/display/api';
import {
  Eraser,
  Highlighter,
  ImagePlus,
  Loader2,
  MousePointer2,
  PenTool,
  Save,
  Scissors,
  Type,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  isDesktop,
  loadPdfBytesForEditor,
  saveEditedPdfOutput,
} from '../../services/engineAdapter';
import {
  exportEditedPdf,
  openPdfJsProxy,
  readPdfMetadata,
} from '../../services/pdfEditorService';
import { useToastStore } from '../../store/useToastStore';
import type { QueueFileItem } from '../../types/compression';
import type {
  EditorPageItem,
  PdfAnnotation,
  PdfEditorTool,
  PdfMetadataSettings,
  PdfPageNumberSettings,
  PdfSourceDocument,
  PdfWatermarkSettings,
} from '../../types/pdfEditor';
import { formatBytes } from '../../utils/fileUtils';
import { InspectorPanel } from './InspectorPanel';
import { PageSidebar } from './PageSidebar';
import { PdfPageCanvas } from './PdfPageCanvas';
import { SignatureModal } from './SignatureModal';

interface PdfEditorModalProps {
  item: QueueFileItem;
  onClose: () => void;
  onAddOutputToQueue: (params: {
    file?: File;
    nativeEntry?: { sourcePath: string; name: string; size: number };
  }) => void;
}

const DEFAULT_WATERMARK: PdfWatermarkSettings = {
  enabled: false,
  text: 'CONFIDENTIAL',
  opacity: 0.2,
  fontSize: 48,
  color: '#64748B',
};

const DEFAULT_PAGE_NUMBERS: PdfPageNumberSettings = {
  enabled: false,
  format: 'n-of-total',
  position: 'bottom-center',
  startFromPage: 1,
  fontSize: 10,
  color: '#475569',
};

const DEFAULT_METADATA: PdfMetadataSettings = {
  title: '',
  author: '',
  subject: '',
  keywords: '',
  stripAll: false,
};

export function PdfEditorModal({
  item,
  onClose,
  onAddOutputToQueue,
}: PdfEditorModalProps) {
  const pushToast = useToastStore((state) => state.pushToast);

  const sourcesRef = useRef<Map<string, PdfSourceDocument>>(new Map());
  const proxiesRef = useRef<Map<string, PDFDocumentProxy>>(new Map());
  const imageInputRef = useRef<HTMLInputElement | null>(null);

  const [proxiesVersion, setProxiesVersion] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [pages, setPages] = useState<EditorPageItem[]>([]);
  const [activePageId, setActivePageId] = useState<string | null>(null);
  const [activeTool, setActiveTool] = useState<PdfEditorTool>('select');
  const [zoom, setZoom] = useState(1.1);

  const [annotations, setAnnotations] = useState<PdfAnnotation[]>([]);
  const [selectedAnnotationId, setSelectedAnnotationId] = useState<
    string | null
  >(null);
  const [watermark, setWatermark] =
    useState<PdfWatermarkSettings>(DEFAULT_WATERMARK);
  const [pageNumbers, setPageNumbers] =
    useState<PdfPageNumberSettings>(DEFAULT_PAGE_NUMBERS);
  const [metadata, setMetadata] =
    useState<PdfMetadataSettings>(DEFAULT_METADATA);

  const [showSignatureModal, setShowSignatureModal] = useState(false);
  const [addToQueueOnSave, setAddToQueueOnSave] = useState(false);

  // Load initial PDF bytes & metadata on mount.
  useEffect(() => {
    let cancelled = false;
    const sourcesMap = sourcesRef.current;
    const proxiesMap = proxiesRef.current;

    async function init() {
      try {
        setLoading(true);
        const bytes = await loadPdfBytesForEditor(item);
        if (cancelled) return;

        const [proxy, initialMeta] = await Promise.all([
          openPdfJsProxy(bytes),
          readPdfMetadata(bytes),
        ]);
        if (cancelled) {
          await proxy.cleanup();
          return;
        }

        const sourceId = crypto.randomUUID();
        sourcesMap.set(sourceId, {
          sourceId,
          fileName: item.name,
          bytes,
          pageCount: proxy.numPages,
        });
        proxiesMap.set(sourceId, proxy);

        const initialPages: EditorPageItem[] = Array.from(
          { length: proxy.numPages },
          (_, idx) => ({
            id: crypto.randomUUID(),
            sourceId,
            sourcePageIndex: idx,
            addedRotation: 0,
            selected: false,
          }),
        );

        setMetadata(initialMeta);
        setPages(initialPages);
        setActivePageId(initialPages[0]?.id ?? null);
        setProxiesVersion((v) => v + 1);
        setLoading(false);
      } catch (error) {
        if (!cancelled) {
          setLoadError(
            error instanceof Error ? error.message : 'Failed to open PDF.',
          );
          setLoading(false);
        }
      }
    }

    void init();

    return () => {
      cancelled = true;
      for (const proxy of proxiesMap.values()) {
        void proxy.cleanup();
      }
      proxiesMap.clear();
      sourcesMap.clear();
    };
  }, [item]);

  // Keyboard shortcuts: Escape closes modal (if no sub-modal), Delete removes selected annotation.
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);

      if (event.key === 'Escape' && !showSignatureModal) {
        onClose();
        return;
      }

      if (
        (event.key === 'Delete' || event.key === 'Backspace') &&
        !isTyping &&
        selectedAnnotationId
      ) {
        event.preventDefault();
        setAnnotations((prev) =>
          prev.filter((ann) => ann.id !== selectedAnnotationId),
        );
        setSelectedAnnotationId(null);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, selectedAnnotationId, showSignatureModal]);

  const activePageIndex = pages.findIndex((p) => p.id === activePageId);
  const resolvedPageIdx = activePageIndex >= 0 ? activePageIndex : 0;
  const activePage = pages[resolvedPageIdx] ?? null;
  const activeProxy = activePage
    ? (proxiesRef.current.get(activePage.sourceId) ?? null)
    : null;
  const activePageAnnotations = activePage
    ? annotations.filter((ann) => ann.pageId === activePage.id)
    : [];
  const selectedAnnotation =
    annotations.find((ann) => ann.id === selectedAnnotationId) ?? null;

  const handlePlaceToolAt = useCallback(
    (xPct: number, yPct: number) => {
      if (!activePage) return;

      if (activeTool === 'text') {
        const id = crypto.randomUUID();
        setAnnotations((prev) => [
          ...prev,
          {
            id,
            pageId: activePage.id,
            kind: 'text',
            x: Math.min(0.75, xPct),
            y: Math.min(0.92, yPct),
            width: 0.24,
            height: 0.05,
            text: 'New text',
            fontSize: 16,
            color: '#111827',
            bold: false,
          },
        ]);
        setSelectedAnnotationId(id);
        setActiveTool('select');
      } else if (activeTool === 'whiteout') {
        const id = crypto.randomUUID();
        setAnnotations((prev) => [
          ...prev,
          {
            id,
            pageId: activePage.id,
            kind: 'whiteout',
            x: Math.min(0.72, xPct),
            y: Math.min(0.9, yPct),
            width: 0.26,
            height: 0.05,
            fillColor: '#FFFFFF',
            text: '',
            fontSize: 14,
            textColor: '#111827',
          },
        ]);
        setSelectedAnnotationId(id);
        setActiveTool('select');
      } else if (activeTool === 'highlight') {
        const id = crypto.randomUUID();
        setAnnotations((prev) => [
          ...prev,
          {
            id,
            pageId: activePage.id,
            kind: 'highlight',
            x: Math.min(0.72, xPct),
            y: Math.min(0.93, yPct),
            width: 0.28,
            height: 0.032,
            color: '#FDE047',
            opacity: 0.4,
          },
        ]);
        setSelectedAnnotationId(id);
        setActiveTool('select');
      }
    },
    [activePage, activeTool],
  );

  const insertImageOverlay = useCallback(
    (kind: 'signature' | 'image', dataUrl: string) => {
      if (!activePage) return;
      const id = crypto.randomUUID();
      setAnnotations((prev) => [
        ...prev,
        {
          id,
          pageId: activePage.id,
          kind,
          x: 0.34,
          y: 0.42,
          width: kind === 'signature' ? 0.28 : 0.3,
          height: kind === 'signature' ? 0.1 : 0.2,
          dataUrl,
        },
      ]);
      setSelectedAnnotationId(id);
      setActiveTool('select');
    },
    [activePage],
  );

  const handleImageFilePicked = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        insertImageOverlay('image', reader.result);
      }
    };
    reader.readAsDataURL(file);
    event.target.value = '';
  };

  const handleMergePdfFile = useCallback(
    async (file: File) => {
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const proxy = await openPdfJsProxy(bytes);
        const sourceId = crypto.randomUUID();

        sourcesRef.current.set(sourceId, {
          sourceId,
          fileName: file.name,
          bytes,
          pageCount: proxy.numPages,
        });
        proxiesRef.current.set(sourceId, proxy);

        const mergedPages: EditorPageItem[] = Array.from(
          { length: proxy.numPages },
          (_, idx) => ({
            id: crypto.randomUUID(),
            sourceId,
            sourcePageIndex: idx,
            addedRotation: 0,
            selected: false,
          }),
        );

        setPages((prev) => [...prev, ...mergedPages]);
        setProxiesVersion((v) => v + 1);
        pushToast({
          variant: 'success',
          title: 'PDF merged',
          description: `Added ${proxy.numPages} page(s) from ${file.name}.`,
        });
      } catch (error) {
        pushToast({
          variant: 'error',
          title: 'Failed to merge PDF',
          description:
            error instanceof Error ? error.message : 'Invalid PDF file.',
        });
      }
    },
    [pushToast],
  );

  const handleMovePage = (pageId: string, direction: -1 | 1) => {
    setPages((prev) => {
      const idx = prev.findIndex((p) => p.id === pageId);
      const nextIdx = idx + direction;
      if (idx < 0 || nextIdx < 0 || nextIdx >= prev.length) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(idx, 1);
      if (moved) {
        copy.splice(nextIdx, 0, moved);
      }
      return copy;
    });
  };

  const handleRotatePage = (pageId: string) => {
    setPages((prev) =>
      prev.map((p) => {
        if (p.id !== pageId) return p;
        const nextRot = ((p.addedRotation + 90) % 360) as 0 | 90 | 180 | 270;
        return { ...p, addedRotation: nextRot };
      }),
    );
  };

  const handleDeletePage = (pageId: string) => {
    if (pages.length <= 1) return;
    setPages((prev) => {
      const next = prev.filter((p) => p.id !== pageId);
      if (activePageId === pageId) {
        setActivePageId(next[0]?.id ?? null);
      }
      return next;
    });
    setAnnotations((prev) => prev.filter((ann) => ann.pageId !== pageId));
  };

  const handleToggleSelectPage = (pageId: string) => {
    setPages((prev) =>
      prev.map((p) => (p.id === pageId ? { ...p, selected: !p.selected } : p)),
    );
  };

  const handleToggleSelectAll = () => {
    const allSelected = pages.every((p) => p.selected);
    setPages((prev) => prev.map((p) => ({ ...p, selected: !allSelected })));
  };

  const handleUpdateAnnotation = useCallback(
    (id: string, patch: Partial<PdfAnnotation>) => {
      setAnnotations((prev) =>
        prev.map((ann) =>
          ann.id === id ? ({ ...ann, ...patch } as PdfAnnotation) : ann,
        ),
      );
    },
    [],
  );

  const handleDeleteAnnotation = useCallback((id: string) => {
    setAnnotations((prev) => prev.filter((ann) => ann.id !== id));
    setSelectedAnnotationId((curr) => (curr === id ? null : curr));
  }, []);

  const handleExport = async (mode: 'all' | 'selected') => {
    const targetPages =
      mode === 'selected' ? pages.filter((p) => p.selected) : pages;

    if (targetPages.length === 0) {
      pushToast({
        variant: 'warning',
        title: 'No pages selected',
        description: 'Check at least one page on the left sidebar to extract.',
      });
      return;
    }

    setSaving(true);
    try {
      const pdfBytes = await exportEditedPdf({
        sources: sourcesRef.current,
        pages: targetPages,
        annotations,
        watermark,
        pageNumbers,
        metadata,
      });

      const suffix = mode === 'selected' ? 'extracted' : 'edited';
      const saved = await saveEditedPdfOutput(item, pdfBytes, suffix);

      if (addToQueueOnSave) {
        if (isDesktop() && saved.outputPath) {
          onAddOutputToQueue({
            nativeEntry: {
              sourcePath: saved.outputPath,
              name: saved.outputName,
              size: saved.size,
            },
          });
        } else {
          const editedFile = new File(
            [pdfBytes as BlobPart],
            saved.outputName,
            { type: 'application/pdf' },
          );
          onAddOutputToQueue({ file: editedFile });
        }
      }

      pushToast({
        variant: 'success',
        title:
          mode === 'selected'
            ? `Extracted ${targetPages.length} page(s)`
            : 'Saved new PDF',
        description: `${saved.outputName} (${formatBytes(saved.size)})${
          saved.outputPath ? ' saved next to original file.' : ''
        }`,
      });
    } catch (error) {
      pushToast({
        variant: 'error',
        title: 'Failed to save PDF',
        description:
          error instanceof Error ? error.message : 'Unexpected export error.',
      });
    } finally {
      setSaving(false);
    }
  };

  const selectedPageCount = pages.filter((p) => p.selected).length;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Edit PDF ${item.name}`}
      className="fixed inset-0 z-40 flex flex-col bg-white text-slate-900 dark:bg-[#0B0D10] dark:text-[#F3F4F6]"
    >
      {/* Hidden input for Image/Stamp tool */}
      <input
        ref={imageInputRef}
        type="file"
        accept="image/png,image/jpeg"
        onChange={handleImageFilePicked}
        className="sr-only"
      />

      {/* Top Toolbar */}
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-4 py-2.5 dark:border-[#232832] dark:bg-[#14171D]">
        {/* Left: File title */}
        <div className="flex min-w-0 items-center gap-2.5">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close PDF editor"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-[#232832] dark:text-[#9CA3AF] dark:hover:bg-[#1B2029] dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
          <div className="min-w-0">
            <h2
              className="max-w-[200px] truncate text-sm font-semibold sm:max-w-xs"
              title={item.name}
            >
              {item.name}
            </h2>
            <p className="text-[11px] text-slate-500 tabular-nums dark:text-[#9CA3AF]">
              PDF Editor • {pages.length} {pages.length === 1 ? 'page' : 'pages'}
            </p>
          </div>
        </div>

        {/* Center: Tool Palette + Zoom */}
        <div className="flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 bg-slate-100/80 p-1 dark:border-[#232832] dark:bg-[#0B0D10]">
          {(
            [
              { id: 'select', label: 'Select', icon: MousePointer2 },
              { id: 'text', label: 'Text', icon: Type },
              { id: 'whiteout', label: 'Whiteout', icon: Eraser },
              { id: 'highlight', label: 'Highlight', icon: Highlighter },
            ] as const
          ).map((tool) => {
            const Icon = tool.icon;
            const active = activeTool === tool.id;
            return (
              <button
                key={tool.id}
                type="button"
                onClick={() => setActiveTool(tool.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
                  active
                    ? 'bg-[#3B82F6] text-white shadow-2xs'
                    : 'text-slate-600 hover:bg-white hover:text-slate-900 dark:text-[#9CA3AF] dark:hover:bg-[#14171D] dark:hover:text-[#F3F4F6]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span className="hidden md:inline">{tool.label}</span>
              </button>
            );
          })}

          <div className="mx-1 h-5 w-px bg-slate-300 dark:bg-[#232832]" />

          <button
            type="button"
            onClick={() => setShowSignatureModal(true)}
            className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-white hover:text-slate-900 dark:text-[#9CA3AF] dark:hover:bg-[#14171D] dark:hover:text-[#F3F4F6]"
          >
            <PenTool className="h-3.5 w-3.5 text-[#3B82F6]" />
            <span className="hidden md:inline">Sign</span>
          </button>

          <button
            type="button"
            onClick={() => imageInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-white hover:text-slate-900 dark:text-[#9CA3AF] dark:hover:bg-[#14171D] dark:hover:text-[#F3F4F6]"
          >
            <ImagePlus className="h-3.5 w-3.5 text-purple-500" />
            <span className="hidden md:inline">Image</span>
          </button>

          <div className="mx-1 h-5 w-px bg-slate-300 dark:bg-[#232832]" />

          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.6, +(z - 0.15).toFixed(2)))}
            aria-label="Zoom out"
            className="rounded-lg p-1.5 text-slate-600 hover:bg-white dark:text-[#9CA3AF] dark:hover:bg-[#14171D]"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <span className="w-10 text-center text-[11px] font-medium tabular-nums text-slate-600 dark:text-[#9CA3AF]">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(2.2, +(z + 0.15).toFixed(2)))}
            aria-label="Zoom in"
            className="rounded-lg p-1.5 text-slate-600 hover:bg-white dark:text-[#9CA3AF] dark:hover:bg-[#14171D]"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Right: Save Actions */}
        <div className="flex items-center gap-2">
          <label className="hidden cursor-pointer items-center gap-1.5 text-xs text-slate-600 xl:inline-flex dark:text-[#9CA3AF]">
            <input
              type="checkbox"
              checked={addToQueueOnSave}
              onChange={(e) => setAddToQueueOnSave(e.target.checked)}
              className="h-3.5 w-3.5 accent-[#3B82F6]"
            />
            Add to queue
          </label>

          {selectedPageCount > 0 && (
            <button
              type="button"
              disabled={saving || loading}
              onClick={() => void handleExport('selected')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-[#2C3340] dark:bg-[#0B0D10] dark:text-[#F3F4F6] dark:hover:bg-[#1B2029]"
            >
              <Scissors className="h-3.5 w-3.5 text-[#3B82F6]" />
              Extract ({selectedPageCount})
            </button>
          )}

          <button
            type="button"
            disabled={saving || loading || pages.length === 0}
            onClick={() => void handleExport('all')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#3B82F6] px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs hover:bg-[#2563EB] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {saving ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Save className="h-3.5 w-3.5" />
            )}
            Save New PDF
          </button>
        </div>
      </header>

      {/* Main Editor Workspace */}
      {loading ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 text-sm text-slate-500 dark:text-[#9CA3AF]">
          <Loader2 className="h-6 w-6 animate-spin text-[#3B82F6]" />
          <span>Loading PDF pages locally…</span>
        </div>
      ) : loadError ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
          <p className="text-sm font-semibold text-red-600 dark:text-[#EF4444]">
            {loadError}
          </p>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium dark:border-[#2C3340]"
          >
            Back to Queue
          </button>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 overflow-hidden">
          <PageSidebar
            key={proxiesVersion}
            pages={pages}
            activePageId={activePage?.id ?? null}
            proxies={proxiesRef.current}
            onSelectPage={(id) => {
              setActivePageId(id);
              setSelectedAnnotationId(null);
            }}
            onToggleSelect={handleToggleSelectPage}
            onToggleSelectAll={handleToggleSelectAll}
            onMovePage={handleMovePage}
            onRotatePage={handleRotatePage}
            onDeletePage={handleDeletePage}
            onMergePdfFile={(f) => void handleMergePdfFile(f)}
          />

          <PdfPageCanvas
            page={activePage}
            pageOrderNumber={resolvedPageIdx + 1}
            totalPages={pages.length}
            proxy={activeProxy}
            zoom={zoom}
            activeTool={activeTool}
            annotations={activePageAnnotations}
            selectedAnnotationId={selectedAnnotationId}
            watermark={watermark}
            pageNumbers={pageNumbers}
            onSelectAnnotation={setSelectedAnnotationId}
            onPlaceToolAt={handlePlaceToolAt}
            onUpdateAnnotation={handleUpdateAnnotation}
          />

          <InspectorPanel
            selectedAnnotation={selectedAnnotation}
            watermark={watermark}
            pageNumbers={pageNumbers}
            metadata={metadata}
            onUpdateAnnotation={handleUpdateAnnotation}
            onDeleteAnnotation={handleDeleteAnnotation}
            onUpdateWatermark={(patch) =>
              setWatermark((prev) => ({ ...prev, ...patch }))
            }
            onUpdatePageNumbers={(patch) =>
              setPageNumbers((prev) => ({ ...prev, ...patch }))
            }
            onUpdateMetadata={(patch) =>
              setMetadata((prev) => ({ ...prev, ...patch }))
            }
          />
        </div>
      )}

      {showSignatureModal && (
        <SignatureModal
          onInsert={(dataUrl) => {
            insertImageOverlay('signature', dataUrl);
            setShowSignatureModal(false);
          }}
          onClose={() => setShowSignatureModal(false)}
        />
      )}
    </div>
  );
}

export default PdfEditorModal;
