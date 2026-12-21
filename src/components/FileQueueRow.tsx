import {
  AlertCircle,
  ArrowRight,
  Download,
  Eye,
  FilePenLine,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Image as ImageIcon,
  Presentation,
  RotateCcw,
  X,
} from 'lucide-react';
import { isDesktop } from '../services/engineAdapter';
import type {
  QueueFileItem,
  SupportedFileCategory,
} from '../types/compression';
import { calculateSavingsPercent, formatBytes } from '../utils/fileUtils';

interface FileQueueRowProps {
  item: QueueFileItem;
  onRemove: (id: string) => void;
  onRetry: (id: string) => void;
  onSave: (item: QueueFileItem) => void;
  onEditPdf: (item: QueueFileItem) => void;
  onPreview: (item: QueueFileItem) => void;
}

const CATEGORY_VISUALS: Record<
  SupportedFileCategory,
  {
    label: string;
    icon: typeof FileText;
    containerClass: string;
    iconClass: string;
  }
> = {
  pdf: {
    label: 'PDF',
    icon: FileText,
    containerClass:
      'border-red-500/20 bg-red-500/10 dark:border-red-500/25 dark:bg-red-500/12',
    iconClass: 'text-red-600 dark:text-red-400',
  },
  docx: {
    label: 'DOCX',
    icon: FileText,
    containerClass:
      'border-blue-500/20 bg-blue-500/10 dark:border-blue-500/25 dark:bg-blue-500/12',
    iconClass: 'text-blue-600 dark:text-blue-400',
  },
  pptx: {
    label: 'PPTX',
    icon: Presentation,
    containerClass:
      'border-orange-500/20 bg-orange-500/10 dark:border-orange-500/25 dark:bg-orange-500/12',
    iconClass: 'text-orange-600 dark:text-orange-400',
  },
  xlsx: {
    label: 'XLSX',
    icon: FileSpreadsheet,
    containerClass:
      'border-emerald-500/20 bg-emerald-500/10 dark:border-emerald-500/25 dark:bg-emerald-500/12',
    iconClass: 'text-emerald-600 dark:text-emerald-400',
  },
  image: {
    label: 'IMG',
    icon: ImageIcon,
    containerClass:
      'border-purple-500/20 bg-purple-500/10 dark:border-purple-500/25 dark:bg-purple-500/12',
    iconClass: 'text-purple-600 dark:text-purple-400',
  },
};

export function FileQueueRow({
  item,
  onRemove,
  onRetry,
  onSave,
  onEditPdf,
  onPreview,
}: FileQueueRowProps) {
  const desktopMode = isDesktop();
  const visual = CATEGORY_VISUALS[item.category];
  const Icon = visual.icon;

  const isAlreadyOptimized =
    item.status === 'done' &&
    typeof item.compressedSize === 'number' &&
    item.compressedSize >= item.originalSize;

  const savingsPercent =
    item.status === 'done' && typeof item.compressedSize === 'number'
      ? calculateSavingsPercent(item.originalSize, item.compressedSize)
      : 0;

  return (
    <li className="group flex flex-col gap-3 px-4 py-3.5 transition-colors hover:bg-slate-50/80 sm:flex-row sm:items-center sm:justify-between dark:hover:bg-[#191D25]/80">
      {/* Left: File Icon + Name + Original Size / Error */}
      <div className="flex min-w-0 flex-1 items-start gap-3 sm:items-center">
        <div
          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border ${visual.containerClass}`}
          title={visual.label}
        >
          <Icon className={`h-4 w-4 ${visual.iconClass}`} aria-hidden="true" />
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <p
              className="truncate text-sm font-medium text-slate-900 dark:text-[#F3F4F6]"
              title={item.name}
            >
              {item.name}
            </p>
            <span className="hidden shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500 sm:inline dark:bg-[#0B0D10] dark:text-[#9CA3AF]">
              {visual.label}
            </span>
          </div>

          {/* Subline: size comparison or compressing stage or inline error */}
          {item.status === 'error' ? (
            <div className="mt-0.5 flex items-center gap-1.5 text-xs text-red-600 dark:text-[#EF4444]">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate" title={item.error}>
                {item.error ?? 'Compression failed'}
              </span>
            </div>
          ) : item.status === 'done' && typeof item.compressedSize === 'number' ? (
            <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-slate-500 tabular-nums dark:text-[#9CA3AF]">
              <span>{formatBytes(item.originalSize)}</span>
              <ArrowRight className="h-3 w-3 text-slate-400 dark:text-slate-600" aria-hidden="true" />
              <span className="font-medium text-slate-800 dark:text-[#F3F4F6]">
                {formatBytes(
                  isAlreadyOptimized ? item.originalSize : item.compressedSize,
                )}
              </span>
            </div>
          ) : (
            <div className="mt-0.5 flex items-center gap-2 text-xs text-slate-500 tabular-nums dark:text-[#9CA3AF]">
              <span>{formatBytes(item.originalSize)}</span>
              {item.status === 'compressing' && item.stage && (
                <>
                  <span aria-hidden="true">•</span>
                  <span className="truncate text-[#3B82F6]">{item.stage}</span>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Right: Status Indicator + Actions */}
      <div className="flex shrink-0 items-center justify-between gap-2.5 pl-12 sm:justify-end sm:pl-0">
        {item.status === 'queued' && (
          <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600 dark:border-[#232832] dark:bg-[#0B0D10] dark:text-[#9CA3AF]">
            Queued
          </span>
        )}

        {item.status === 'compressing' && (
          <div className="flex w-36 items-center gap-2.5 sm:w-40">
            <div
              className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-200 dark:bg-[#232832]"
              role="progressbar"
              aria-valuenow={item.progress}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label={`Compressing ${item.name}`}
            >
              <div
                className="h-full rounded-full bg-[#3B82F6] transition-all duration-200 ease-out"
                style={{ width: `${Math.max(4, item.progress)}%` }}
              />
            </div>
            <span className="w-9 text-right text-xs font-semibold text-[#3B82F6] tabular-nums">
              {item.progress}%
            </span>
          </div>
        )}

        {item.status === 'done' && (
          <div className="flex items-center gap-2">
            {isAlreadyOptimized ? (
              <span className="animate-pop-in inline-flex items-center rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600 dark:border-[#2C3340] dark:bg-[#1B2029] dark:text-[#9CA3AF]">
                Already optimized
              </span>
            ) : (
              <span className="animate-pop-in inline-flex items-center rounded-full border border-[#10B981]/25 bg-[#10B981]/12 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 tabular-nums dark:border-[#10B981]/30 dark:bg-[#10B981]/15 dark:text-[#10B981]">
                -{savingsPercent}%
              </span>
            )}

            {(item.category === 'image' || item.category === 'pdf') && (
              <button
                type="button"
                onClick={() => onPreview(item)}
                title="Compare Before / After visual quality"
                aria-label={`Preview before and after for ${item.name}`}
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:border-[#3B82F6]/45 hover:bg-[#3B82F6]/8 hover:text-[#3B82F6] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3B82F6] dark:border-[#232832] dark:bg-[#0B0D10] dark:text-[#9CA3AF] dark:hover:border-[#3B82F6]/50 dark:hover:text-[#60A5FA]"
              >
                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}

            <button
              type="button"
              onClick={() => onSave(item)}
              title={
                desktopMode
                  ? `Reveal ${item.outputName}`
                  : `Download ${item.outputName}`
              }
              aria-label={
                desktopMode
                  ? `Reveal ${item.outputName} in folder`
                  : `Download ${item.outputName}`
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-[#3B82F6]/40 hover:bg-[#3B82F6]/8 hover:text-[#3B82F6] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3B82F6] dark:border-[#232832] dark:bg-[#0B0D10] dark:text-[#F3F4F6] dark:hover:border-[#3B82F6]/50 dark:hover:bg-[#3B82F6]/12 dark:hover:text-[#60A5FA]"
            >
              {desktopMode ? (
                <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{desktopMode ? 'Reveal' : 'Save'}</span>
            </button>
          </div>
        )}

        {item.status === 'error' && (
          <button
            type="button"
            onClick={() => onRetry(item.id)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/30 bg-red-500/10 px-2.5 py-1.5 text-xs font-medium text-red-600 transition-colors hover:bg-red-500/18 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-500 dark:text-[#F87171] dark:hover:bg-red-500/20"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Retry
          </button>
        )}

        {item.category === 'pdf' && item.status !== 'compressing' && (
          <button
            type="button"
            onClick={() => onEditPdf(item)}
            title={`Edit ${item.name} (organize, annotate, sign, whiteout, metadata)`}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-[#3B82F6]/45 hover:bg-[#3B82F6]/10 hover:text-[#3B82F6] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3B82F6] dark:border-[#232832] dark:bg-[#0B0D10] dark:text-[#9CA3AF] dark:hover:border-[#3B82F6]/50 dark:hover:bg-[#3B82F6]/12 dark:hover:text-[#60A5FA]"
          >
            <FilePenLine className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Edit PDF</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => onRemove(item.id)}
          aria-label={
            item.status === 'compressing'
              ? `Cancel and remove ${item.name}`
              : `Remove ${item.name}`
          }
          title={
            item.status === 'compressing' ? 'Cancel & remove' : 'Remove file'
          }
          className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-200/70 hover:text-slate-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3B82F6] dark:text-slate-500 dark:hover:bg-[#232832] dark:hover:text-[#F3F4F6]"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </li>
  );
}
