import {
  Archive,
  ArrowLeftRight,
  FolderOpen,
  Loader2,
  Play,
  RefreshCw,
  Square,
  Trash2,
} from 'lucide-react';
import { isDesktop } from '../services/engineAdapter';
import type { QueueFileItem } from '../types/compression';
import { calculateSavingsPercent, formatBytes } from '../utils/fileUtils';

interface ActionBarProps {
  files: QueueFileItem[];
  totalSavedBytes: number;
  isCompressing: boolean;
  settingsChangedSinceLastRun: boolean;
  onCompressAll: () => void;
  onRecompressAll: () => void;
  onCancelCompression: () => void;
  onSaveAll: () => void;
  onClearQueue: () => void;
  onOpenConvertImagesToPdf: () => void;
}

export function ActionBar({
  files,
  totalSavedBytes,
  isCompressing,
  settingsChangedSinceLastRun,
  onCompressAll,
  onRecompressAll,
  onCancelCompression,
  onSaveAll,
  onClearQueue,
  onOpenConvertImagesToPdf,
}: ActionBarProps) {
  if (files.length === 0) return null;

  const desktopMode = isDesktop();
  const totalCount = files.length;
  const doneFiles = files.filter((file) => file.status === 'done');
  const imageCount = files.filter((file) => file.category === 'image').length;
  const pendingFiles = files.filter(
    (file) => file.status === 'queued' || file.status === 'error',
  );
  const allDone = totalCount > 0 && doneFiles.length === totalCount;

  const totalOriginalBytes = files.reduce(
    (sum, item) => sum + item.originalSize,
    0,
  );
  const completedOriginalBytes = doneFiles.reduce(
    (sum, item) => sum + item.originalSize,
    0,
  );
  const totalSavedPercent =
    completedOriginalBytes > 0
      ? calculateSavingsPercent(
          completedOriginalBytes,
          completedOriginalBytes - totalSavedBytes,
        )
      : 0;

  return (
    <footer className="sticky bottom-0 z-20 border-t border-slate-200/90 bg-white/90 backdrop-blur-md transition-colors dark:border-[#232832] dark:bg-[#14171D]/92">
      <div className="mx-auto flex max-w-4xl flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        {/* Left: Summary Stats */}
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600 tabular-nums dark:text-[#9CA3AF]">
          <span className="font-semibold text-slate-900 dark:text-[#F3F4F6]">
            {totalCount} {totalCount === 1 ? 'file' : 'files'}
          </span>
          <span aria-hidden="true">•</span>

          {doneFiles.length > 0 ? (
            totalSavedBytes > 0 ? (
              <span className="inline-flex items-center gap-1.5">
                <span>Total saved:</span>
                <strong className="font-semibold text-emerald-600 dark:text-[#10B981]">
                  {formatBytes(totalSavedBytes)} ({totalSavedPercent}%)
                </strong>
              </span>
            ) : (
              <span>
                {doneFiles.length}/{totalCount} processed • Already optimized
              </span>
            )
          ) : (
            <span>{formatBytes(totalOriginalBytes)} total</span>
          )}
        </div>

        {/* Right: Secondary & Primary CTA */}
        <div className="flex items-center justify-end gap-2">
          {isCompressing ? (
            <>
              <button
                type="button"
                onClick={onCancelCompression}
                className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs font-medium text-red-600 transition-colors hover:bg-red-500/18 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-500 dark:text-[#F87171] dark:hover:bg-red-500/20"
              >
                <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                Cancel
              </button>
              <button
                type="button"
                disabled
                className="inline-flex items-center gap-2 rounded-lg bg-[#3B82F6] px-4 py-2 text-xs font-semibold text-white opacity-85 shadow-xs"
              >
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                Compressing…
              </button>
            </>
          ) : (
            <>
              {imageCount > 0 && (
                <button
                  type="button"
                  onClick={onOpenConvertImagesToPdf}
                  title="Combine queued images into a single PDF"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:border-[#3B82F6]/45 hover:bg-[#3B82F6]/8 hover:text-[#3B82F6] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3B82F6] dark:border-[#232832] dark:bg-[#0B0D10] dark:text-[#9CA3AF] dark:hover:border-[#3B82F6]/50 dark:hover:text-[#60A5FA]"
                >
                  <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">Images → PDF</span>
                </button>
              )}

              <button
                type="button"
                onClick={onClearQueue}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-600 transition-colors hover:border-slate-300 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3B82F6] dark:border-[#232832] dark:bg-[#0B0D10] dark:text-[#9CA3AF] dark:hover:border-[#323947] dark:hover:bg-[#1B2028] dark:hover:text-[#F3F4F6]"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                Clear
              </button>

              {allDone ? (
                <>
                  <button
                    type="button"
                    onClick={onRecompressAll}
                    title="Re-run compression on all files using the current preset & settings"
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3B82F6] ${
                      settingsChangedSinceLastRun
                        ? 'border-[#3B82F6] bg-[#3B82F6]/15 text-[#3B82F6] hover:bg-[#3B82F6]/25'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-[#232832] dark:bg-[#0B0D10] dark:text-[#9CA3AF] dark:hover:bg-[#1B2028] dark:hover:text-[#F3F4F6]'
                    }`}
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    Re-compress
                  </button>

                  <button
                    type="button"
                    onClick={onSaveAll}
                    className="inline-flex items-center gap-2 rounded-lg bg-[#10B981] px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-emerald-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#10B981]"
                  >
                    {desktopMode ? (
                      <>
                        <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
                        Open Output Folder
                      </>
                    ) : (
                      <>
                        <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                        Download All (.zip)
                      </>
                    )}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={onCompressAll}
                  disabled={pendingFiles.length === 0}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#3B82F6] px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-[#2563EB] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3B82F6] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                  {doneFiles.length > 0 ? 'Compress Remaining' : 'Compress All'}
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </footer>
  );
}
