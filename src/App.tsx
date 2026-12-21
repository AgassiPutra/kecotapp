import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Loader2 } from 'lucide-react';
import {
  ActionBar,
  Dropzone,
  FileQueue,
  Header,
  PresetSelector,
  ToastContainer,
} from './components';
import {
  checkDesktopCapabilities,
  compressFile,
  isDesktop,
  saveAllCompressedFiles,
  saveCompressedFile,
} from './services/engineAdapter';
import { useCompressorStore } from './store/useCompressorStore';
import { useToastStore } from './store/useToastStore';
import type {
  CompressionOptions,
  NativeFileEntry,
  QueueFileItem,
} from './types/compression';
import { formatBytes } from './utils/fileUtils';

const PdfEditorModal = lazy(
  () => import('./components/pdf-editor/PdfEditorModal'),
);
const PreviewModal = lazy(() => import('./components/PreviewModal'));
const ConvertToolsModal = lazy(() => import('./components/ConvertToolsModal'));

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

function buildClipboardFileName(file: File): string {
  if (file.name && file.name !== 'image.png' && file.name !== 'blob') {
    return file.name;
  }
  const stamp = new Date()
    .toISOString()
    .replace(/[-:T]/g, '')
    .slice(0, 14);
  const ext =
    file.type === 'image/jpeg'
      ? 'jpg'
      : file.type === 'image/webp'
        ? 'webp'
        : 'png';
  return `clipboard-${stamp}.${ext}`;
}

export function App() {
  const files = useCompressorStore((state) => state.files);
  const preset = useCompressorStore((state) => state.preset);
  const customQuality = useCompressorStore((state) => state.customQuality);
  const rasterizePdf = useCompressorStore((state) => state.rasterizePdf);
  const targetSizeKb = useCompressorStore((state) => state.targetSizeKb);
  const imageOutputFormat = useCompressorStore(
    (state) => state.imageOutputFormat,
  );
  const theme = useCompressorStore((state) => state.theme);
  const isCompressing = useCompressorStore((state) => state.isCompressing);
  const totalSavedBytes = useCompressorStore((state) => state.totalSavedBytes);
  const addFiles = useCompressorStore((state) => state.addFiles);
  const addNativeFiles = useCompressorStore((state) => state.addNativeFiles);
  const removeFile = useCompressorStore((state) => state.removeFile);
  const clearQueue = useCompressorStore((state) => state.clearQueue);
  const updateFile = useCompressorStore((state) => state.updateFile);
  const prepareRetry = useCompressorStore((state) => state.prepareRetry);
  const resetAllForRecompress = useCompressorStore(
    (state) => state.resetAllForRecompress,
  );
  const setIsCompressing = useCompressorStore((state) => state.setIsCompressing);

  const pushToast = useToastStore((state) => state.pushToast);

  const controllersRef = useRef<Map<string, AbortController>>(new Map());
  const batchCancelledRef = useRef(false);

  const [editingPdfId, setEditingPdfId] = useState<string | null>(null);
  const [previewItemId, setPreviewItemId] = useState<string | null>(null);
  const [convertModalTab, setConvertModalTab] = useState<
    'images-to-pdf' | 'pdf-to-images' | null
  >(null);

  const buildOptions = useCallback((): CompressionOptions => {
    return {
      preset,
      ...(customQuality !== null ? { customQuality } : {}),
      rasterizePdf,
      ...(targetSizeKb !== null ? { targetSizeKb } : {}),
      ...(imageOutputFormat !== 'original' ? { imageOutputFormat } : {}),
    };
  }, [preset, customQuality, rasterizePdf, targetSizeKb, imageOutputFormat]);

  const currentSettingsKey = useMemo(
    () => JSON.stringify(buildOptions()),
    [buildOptions],
  );

  const settingsChangedSinceLastRun = useMemo(
    () =>
      files.some(
        (file) =>
          file.status === 'done' &&
          file.compressedSettingsKey !== undefined &&
          file.compressedSettingsKey !== currentSettingsKey,
      ),
    [files, currentSettingsKey],
  );

  // Sync theme state to <html> `.dark` class for Tailwind CSS v4 dark variant.
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }, [theme]);

  // Check native desktop capabilities (e.g., Ghostscript availability) once on mount.
  useEffect(() => {
    if (!isDesktop()) return;
    let active = true;

    void checkDesktopCapabilities()
      .then((caps) => {
        if (!active || !caps || caps.ghostscriptAvailable) return;
        pushToast({
          variant: 'info',
          title: 'Ghostscript not detected',
          description:
            'PDF files will automatically use the local built-in fallback engine. Install Ghostscript for fastest native PDF compression.',
          durationMs: 7000,
        });
      })
      .catch(() => {
        // Ignore capability probe error if runtime is not ready.
      });

    return () => {
      active = false;
    };
  }, [pushToast]);

  // Abort any in-flight tasks if the component unmounts.
  useEffect(() => {
    const controllers = controllersRef.current;
    return () => {
      for (const controller of controllers.values()) {
        controller.abort();
      }
      controllers.clear();
    };
  }, []);

  const notifyRejectedFiles = useCallback(
    (rejectedNames: string[]) => {
      if (rejectedNames.length === 0) return;
      const preview = rejectedNames.slice(0, 2).join(', ');
      const suffix =
        rejectedNames.length > 2
          ? ` and ${rejectedNames.length - 2} more`
          : '';

      pushToast({
        variant: 'warning',
        title: 'Unsupported file format skipped',
        description: `${preview}${suffix}. Supported: PDF, DOCX, PPTX, XLSX, JPG, PNG, WebP.`,
      });
    },
    [pushToast],
  );

  const handleFilesSelected = useCallback(
    (incoming: File[]) => {
      const { rejectedNames } = addFiles(incoming);
      notifyRejectedFiles(rejectedNames);
    },
    [addFiles, notifyRejectedFiles],
  );

  const handleNativeFilesSelected = useCallback(
    (entries: NativeFileEntry[]) => {
      const { rejectedNames } = addNativeFiles(entries);
      notifyRejectedFiles(rejectedNames);
    },
    [addNativeFiles, notifyRejectedFiles],
  );

  // Global Ctrl+V clipboard paste for screenshots & copied files.
  useEffect(() => {
    const handlePaste = (event: ClipboardEvent) => {
      if (isCompressing || editingPdfId || previewItemId || convertModalTab) {
        return;
      }

      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }

      const items = Array.from(event.clipboardData?.items ?? []);
      const pastedFiles: File[] = [];

      for (const item of items) {
        if (item.kind !== 'file') continue;
        const rawFile = item.getAsFile();
        if (!rawFile) continue;

        const cleanName = buildClipboardFileName(rawFile);
        const normalized =
          cleanName === rawFile.name
            ? rawFile
            : new File([rawFile], cleanName, { type: rawFile.type });
        pastedFiles.push(normalized);
      }

      if (pastedFiles.length === 0) return;

      event.preventDefault();
      const { addedCount, rejectedNames } = addFiles(pastedFiles);
      notifyRejectedFiles(rejectedNames);

      if (addedCount > 0) {
        pushToast({
          variant: 'info',
          title: `Pasted ${addedCount} ${addedCount === 1 ? 'file' : 'files'} from clipboard`,
          description: 'Ready to compress.',
        });
      }
    };

    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [
    addFiles,
    convertModalTab,
    editingPdfId,
    isCompressing,
    notifyRejectedFiles,
    previewItemId,
    pushToast,
  ]);

  const runSingleCompression = useCallback(
    async (
      targetId: string,
      options: CompressionOptions,
      settingsKey: string,
    ): Promise<'done' | 'error' | 'aborted'> => {
      const currentItem = useCompressorStore
        .getState()
        .files.find((item) => item.id === targetId);
      if (!currentItem) return 'aborted';

      const controller = new AbortController();
      controllersRef.current.set(targetId, controller);

      updateFile(targetId, {
        status: 'compressing',
        progress: 0,
        stage: 'Preparing',
        error: undefined,
      });

      try {
        const result = await compressFile(
          currentItem,
          options,
          ({ progress, stage }) => {
            if (controller.signal.aborted) return;
            updateFile(targetId, { progress, stage });
          },
          controller.signal,
        );

        if (controller.signal.aborted) return 'aborted';

        updateFile(targetId, {
          status: 'done',
          progress: 100,
          stage: 'Done',
          outputName: result.outputName,
          compressedSize: result.compressedSize,
          outputBlob: result.outputBlob,
          outputPath: result.outputPath,
          compressedSettingsKey: settingsKey,
          error: undefined,
        });
        return 'done';
      } catch (error) {
        if (isAbortError(error) || controller.signal.aborted) {
          const stillExists = useCompressorStore
            .getState()
            .files.some((item) => item.id === targetId);
          if (stillExists) {
            updateFile(targetId, {
              status: 'queued',
              progress: 0,
              stage: undefined,
            });
          }
          return 'aborted';
        }

        const message =
          error instanceof Error ? error.message : 'Unexpected compression error';
        updateFile(targetId, {
          status: 'error',
          progress: 0,
          stage: undefined,
          error: message,
        });
        return 'error';
      } finally {
        controllersRef.current.delete(targetId);
      }
    },
    [updateFile],
  );

  const handleCompressAll = useCallback(async () => {
    if (useCompressorStore.getState().isCompressing) return;

    const candidates = useCompressorStore
      .getState()
      .files.filter(
        (item) => item.status === 'queued' || item.status === 'error',
      );

    if (candidates.length === 0) return;

    batchCancelledRef.current = false;
    setIsCompressing(true);

    const options = buildOptions();
    const settingsKey = JSON.stringify(options);
    let doneCount = 0;
    let errorCount = 0;

    for (const candidate of candidates) {
      if (batchCancelledRef.current) break;

      if (candidate.status === 'error') {
        prepareRetry(candidate.id);
      }

      const outcome = await runSingleCompression(
        candidate.id,
        options,
        settingsKey,
      );
      if (outcome === 'done') doneCount += 1;
      if (outcome === 'error') errorCount += 1;
    }

    setIsCompressing(false);

    if (batchCancelledRef.current) {
      pushToast({
        variant: 'info',
        title: 'Compression cancelled',
        description: 'Remaining queued items were paused safely.',
      });
      return;
    }

    if (doneCount > 0 && errorCount === 0) {
      const savedBytes = useCompressorStore.getState().totalSavedBytes;
      pushToast({
        variant: 'success',
        title: `Compressed ${doneCount} ${doneCount === 1 ? 'file' : 'files'}`,
        description:
          savedBytes > 0
            ? `Total saved: ${formatBytes(savedBytes)}`
            : 'All processed files are ready.',
      });
    } else if (doneCount > 0 && errorCount > 0) {
      pushToast({
        variant: 'warning',
        title: 'Batch finished with errors',
        description: `${doneCount} completed, ${errorCount} failed. You can retry failed items individually.`,
      });
    } else if (errorCount > 0) {
      pushToast({
        variant: 'error',
        title: 'Compression failed',
        description: `${errorCount} ${errorCount === 1 ? 'file' : 'files'} failed. Click Retry on any row to try again.`,
      });
    }
  }, [
    buildOptions,
    prepareRetry,
    pushToast,
    runSingleCompression,
    setIsCompressing,
  ]);

  const handleRecompressAll = useCallback(() => {
    if (useCompressorStore.getState().isCompressing) return;
    resetAllForRecompress();
    void handleCompressAll();
  }, [handleCompressAll, resetAllForRecompress]);

  const handleCancelCompression = useCallback(() => {
    batchCancelledRef.current = true;
    for (const controller of controllersRef.current.values()) {
      controller.abort();
    }
    controllersRef.current.clear();
  }, []);

  const handleRemoveFile = useCallback(
    (id: string) => {
      const activeController = controllersRef.current.get(id);
      if (activeController) {
        activeController.abort();
        controllersRef.current.delete(id);
      }
      removeFile(id);
    },
    [removeFile],
  );

  const handleRetryFile = useCallback(
    async (id: string) => {
      prepareRetry(id);
      if (useCompressorStore.getState().isCompressing) return;

      batchCancelledRef.current = false;
      setIsCompressing(true);
      const options = buildOptions();
      const outcome = await runSingleCompression(
        id,
        options,
        JSON.stringify(options),
      );
      setIsCompressing(false);

      if (outcome === 'done') {
        const retried = useCompressorStore
          .getState()
          .files.find((item) => item.id === id);
        pushToast({
          variant: 'success',
          title: 'Retry succeeded',
          description: retried
            ? `${retried.name} compressed successfully.`
            : undefined,
        });
      } else if (outcome === 'error') {
        pushToast({
          variant: 'error',
          title: 'Retry failed',
          description: 'Please inspect the file or try another preset.',
        });
      }
    },
    [
      buildOptions,
      prepareRetry,
      pushToast,
      runSingleCompression,
      setIsCompressing,
    ],
  );

  const handleSaveSingle = useCallback(
    async (item: QueueFileItem) => {
      try {
        await saveCompressedFile(item);
      } catch (error) {
        pushToast({
          variant: 'error',
          title: 'Save failed',
          description:
            error instanceof Error ? error.message : 'Unable to save file.',
        });
      }
    },
    [pushToast],
  );

  const handleSaveAll = useCallback(async () => {
    try {
      const result = await saveAllCompressedFiles(
        useCompressorStore.getState().files,
      );
      pushToast({
        variant: result.mode === 'zip-stub' ? 'info' : 'success',
        title:
          result.mode === 'zip-stub'
            ? 'Batch ZIP Export (Phase 2 Stub)'
            : 'Export ready',
        description: result.message,
      });
    } catch (error) {
      pushToast({
        variant: 'error',
        title: 'Export failed',
        description:
          error instanceof Error ? error.message : 'Unable to export files.',
      });
    }
  }, [pushToast]);

  const handleClearQueue = useCallback(() => {
    handleCancelCompression();
    setEditingPdfId(null);
    setPreviewItemId(null);
    clearQueue();
  }, [clearQueue, handleCancelCompression]);

  const handleAddEditedPdfToQueue = useCallback(
    (params: {
      file?: File;
      nativeEntry?: { sourcePath: string; name: string; size: number };
    }) => {
      if (params.nativeEntry) {
        addNativeFiles([params.nativeEntry]);
      } else if (params.file) {
        addFiles([params.file]);
      }
    },
    [addFiles, addNativeFiles],
  );

  const editingPdfItem = editingPdfId
    ? (files.find((f) => f.id === editingPdfId) ?? null)
    : null;
  const previewItem = previewItemId
    ? (files.find((f) => f.id === previewItemId) ?? null)
    : null;

  const hasFiles = files.length > 0;

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900 transition-colors dark:bg-[#0B0D10] dark:text-[#F3F4F6]">
      <Header
        onOpenConvertTools={() => setConvertModalTab('images-to-pdf')}
      />

      <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col px-4 py-6 sm:px-6 sm:py-8">
        {!hasFiles ? (
          <div className="flex flex-1 items-center justify-center">
            <Dropzone
              compact={false}
              disabled={isCompressing}
              onFilesSelected={handleFilesSelected}
              onNativeFilesSelected={handleNativeFilesSelected}
            />
          </div>
        ) : (
          <div className="flex flex-col gap-4 pb-6">
            <Dropzone
              compact
              disabled={isCompressing}
              onFilesSelected={handleFilesSelected}
              onNativeFilesSelected={handleNativeFilesSelected}
            />
            <PresetSelector />
            <FileQueue
              files={files}
              onRemove={handleRemoveFile}
              onRetry={handleRetryFile}
              onSave={handleSaveSingle}
              onEditPdf={(item) => setEditingPdfId(item.id)}
              onPreview={(item) => setPreviewItemId(item.id)}
            />
          </div>
        )}
      </main>

      <ActionBar
        files={files}
        totalSavedBytes={totalSavedBytes}
        isCompressing={isCompressing}
        settingsChangedSinceLastRun={settingsChangedSinceLastRun}
        onCompressAll={handleCompressAll}
        onRecompressAll={handleRecompressAll}
        onCancelCompression={handleCancelCompression}
        onSaveAll={handleSaveAll}
        onClearQueue={handleClearQueue}
        onOpenConvertImagesToPdf={() => setConvertModalTab('images-to-pdf')}
      />

      <ToastContainer />

      {editingPdfItem && (
        <Suspense
          fallback={
            <div className="fixed inset-0 z-40 flex items-center justify-center bg-white/85 backdrop-blur-xs dark:bg-[#0B0D10]/85">
              <div className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs font-medium text-slate-700 shadow-lg dark:border-[#232832] dark:bg-[#14171D] dark:text-[#F3F4F6]">
                <Loader2 className="h-4 w-4 animate-spin text-[#3B82F6]" />
                Opening PDF Editor…
              </div>
            </div>
          }
        >
          <PdfEditorModal
            item={editingPdfItem}
            onClose={() => setEditingPdfId(null)}
            onAddOutputToQueue={handleAddEditedPdfToQueue}
          />
        </Suspense>
      )}

      {previewItem && (
        <Suspense fallback={null}>
          <PreviewModal
            item={previewItem}
            onSave={handleSaveSingle}
            onClose={() => setPreviewItemId(null)}
          />
        </Suspense>
      )}

      {convertModalTab && (
        <Suspense fallback={null}>
          <ConvertToolsModal
            initialTab={convertModalTab}
            queuedFiles={files}
            onAddFileToQueue={(file) => addFiles([file])}
            onClose={() => setConvertModalTab(null)}
          />
        </Suspense>
      )}
    </div>
  );
}

export default App;
