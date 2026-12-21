import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
} from 'react';
import { Plus, ShieldCheck, UploadCloud } from 'lucide-react';
import {
  isDesktop,
  pickDesktopFiles,
  subscribeDesktopFileDrop,
} from '../services/engineAdapter';
import type { NativeFileEntry } from '../types/compression';
import { ACCEPTED_FILE_INPUT } from '../utils/fileUtils';

interface DropzoneProps {
  compact: boolean;
  disabled?: boolean;
  onFilesSelected: (files: File[]) => void;
  onNativeFilesSelected?: (entries: NativeFileEntry[]) => void;
}

const FILE_TYPE_PILLS = [
  { label: 'PDF', dotClass: 'bg-red-500' },
  { label: 'DOCX', dotClass: 'bg-blue-500' },
  { label: 'XLSX', dotClass: 'bg-emerald-500' },
  { label: 'PPTX', dotClass: 'bg-orange-500' },
  { label: 'JPG / PNG / WebP', dotClass: 'bg-purple-500' },
];

function isFileDragEvent(event: DragEvent): boolean {
  const types = event.dataTransfer?.types;
  if (!types) return false;
  return Array.from(types).includes('Files');
}

export function Dropzone({
  compact,
  disabled = false,
  onFilesSelected,
  onNativeFilesSelected,
}: DropzoneProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dragCounterRef = useRef(0);
  const [isDragging, setIsDragging] = useState(false);

  useEffect(() => {
    if (isDesktop()) {
      let active = true;
      let unlistenFn: (() => void) | null = null;

      void subscribeDesktopFileDrop({
        onDragChange: (dragging) => {
          if (!active) return;
          setIsDragging(!disabled && dragging);
        },
        onDropEntries: (entries) => {
          if (!active || disabled) return;
          onNativeFilesSelected?.(entries);
        },
      }).then((fn) => {
        if (!active) {
          fn();
        } else {
          unlistenFn = fn;
        }
      });

      return () => {
        active = false;
        unlistenFn?.();
      };
    }

    const handleWindowDragEnter = (event: DragEvent) => {
      if (!isFileDragEvent(event)) return;
      event.preventDefault();
      dragCounterRef.current += 1;
      if (!disabled) {
        setIsDragging(true);
      }
    };

    const handleWindowDragOver = (event: DragEvent) => {
      if (!isFileDragEvent(event)) return;
      event.preventDefault();
      if (event.dataTransfer) {
        event.dataTransfer.dropEffect = disabled ? 'none' : 'copy';
      }
    };

    const handleWindowDragLeave = (event: DragEvent) => {
      if (!isFileDragEvent(event)) return;
      event.preventDefault();
      dragCounterRef.current = Math.max(0, dragCounterRef.current - 1);
      if (dragCounterRef.current === 0) {
        setIsDragging(false);
      }
    };

    const handleWindowDrop = (event: DragEvent) => {
      if (!isFileDragEvent(event)) return;
      event.preventDefault();
      dragCounterRef.current = 0;
      setIsDragging(false);

      if (disabled) return;
      const droppedFiles = Array.from(event.dataTransfer?.files ?? []);
      if (droppedFiles.length > 0) {
        onFilesSelected(droppedFiles);
      }
    };

    window.addEventListener('dragenter', handleWindowDragEnter);
    window.addEventListener('dragover', handleWindowDragOver);
    window.addEventListener('dragleave', handleWindowDragLeave);
    window.addEventListener('drop', handleWindowDrop);

    return () => {
      window.removeEventListener('dragenter', handleWindowDragEnter);
      window.removeEventListener('dragover', handleWindowDragOver);
      window.removeEventListener('dragleave', handleWindowDragLeave);
      window.removeEventListener('drop', handleWindowDrop);
    };
  }, [disabled, onFilesSelected, onNativeFilesSelected]);

  const openPicker = () => {
    if (disabled) return;
    if (isDesktop() && onNativeFilesSelected) {
      void pickDesktopFiles().then((entries) => {
        if (entries && entries.length > 0) {
          onNativeFilesSelected(entries);
        }
      });
      return;
    }
    fileInputRef.current?.click();
  };

  const handleInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(event.target.files ?? []);
    if (selected.length > 0) {
      onFilesSelected(selected);
    }
    // Reset so the user can re-select the same file later.
    event.target.value = '';
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      openPicker();
    }
  };

  const hiddenInput = (
    <input
      ref={fileInputRef}
      type="file"
      multiple
      accept={ACCEPTED_FILE_INPUT}
      onChange={handleInputChange}
      className="sr-only"
      aria-hidden="true"
      tabIndex={-1}
    />
  );

  if (compact) {
    return (
      <>
        {hiddenInput}
        <div
          role="button"
          tabIndex={disabled ? -1 : 0}
          aria-disabled={disabled}
          onClick={openPicker}
          onKeyDown={handleKeyDown}
          className={[
            'group flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-dashed px-4 py-3 transition-all duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3B82F6]',
            disabled ? 'pointer-events-none opacity-60' : '',
            isDragging
              ? 'scale-[1.01] border-[#3B82F6] bg-[#3B82F6]/10 ring-2 ring-[#3B82F6]/35 shadow-[0_0_28px_-8px_rgba(59,130,246,0.5)]'
              : 'border-slate-300 bg-white hover:border-[#3B82F6]/60 hover:bg-slate-50/80 dark:border-[#2A313E] dark:bg-[#14171D] dark:hover:border-[#3B82F6]/60 dark:hover:bg-[#181C24]',
          ].join(' ')}
        >
          <div className="flex min-w-0 items-center gap-3">
            <div
              className={[
                'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border transition-colors',
                isDragging
                  ? 'border-[#3B82F6]/40 bg-[#3B82F6]/20 text-[#3B82F6]'
                  : 'border-slate-200 bg-slate-100 text-slate-600 group-hover:border-[#3B82F6]/30 group-hover:bg-[#3B82F6]/10 group-hover:text-[#3B82F6] dark:border-[#232832] dark:bg-[#0B0D10] dark:text-[#9CA3AF]',
              ].join(' ')}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-slate-900 dark:text-[#F3F4F6]">
                {isDragging ? 'Release to add files to queue' : 'Add more files'}
              </p>
              <p className="truncate text-xs text-slate-500 dark:text-[#9CA3AF]">
                Drop PDF, DOCX, PPTX, XLSX, or Images anywhere on this window
              </p>
            </div>
          </div>

          <span className="hidden shrink-0 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-600 transition-colors group-hover:border-[#3B82F6]/40 group-hover:text-[#3B82F6] sm:inline-flex dark:border-[#232832] dark:bg-[#0B0D10] dark:text-[#9CA3AF]">
            Browse
          </span>
        </div>
      </>
    );
  }

  return (
    <>
      {hiddenInput}
      <div
        role="button"
        tabIndex={disabled ? -1 : 0}
        aria-disabled={disabled}
        onClick={openPicker}
        onKeyDown={handleKeyDown}
        className={[
          'group relative flex min-h-[340px] w-full cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-12 text-center transition-all duration-200 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#3B82F6] sm:min-h-[380px] sm:px-10',
          disabled ? 'pointer-events-none opacity-60' : '',
          isDragging
            ? 'scale-[1.01] border-[#3B82F6] bg-[#3B82F6]/[0.08] ring-4 ring-[#3B82F6]/20 shadow-[0_0_40px_-10px_rgba(59,130,246,0.55)]'
            : 'border-slate-300/90 bg-white hover:border-[#3B82F6]/60 hover:bg-slate-50/70 dark:border-[#262C38] dark:bg-[#14171D] dark:hover:border-[#3B82F6]/60 dark:hover:bg-[#161A22]',
        ].join(' ')}
      >
        <div
          className={[
            'mb-5 flex h-14 w-14 items-center justify-center rounded-2xl border transition-all duration-200',
            isDragging
              ? 'scale-105 border-[#3B82F6]/40 bg-[#3B82F6]/15 text-[#3B82F6]'
              : 'border-slate-200 bg-slate-100/90 text-slate-600 group-hover:border-[#3B82F6]/30 group-hover:bg-[#3B82F6]/12 group-hover:text-[#3B82F6] dark:border-[#232832] dark:bg-[#0B0D10] dark:text-[#9CA3AF]',
          ].join(' ')}
        >
          <UploadCloud className="h-7 w-7" aria-hidden="true" />
        </div>

        <h1 className="text-lg font-semibold tracking-tight text-slate-900 sm:text-xl dark:text-[#F3F4F6]">
          {isDragging
            ? 'Drop files to start preparing queue'
            : 'Drop PDF, DOCX, PPTX, or Images here'}
        </h1>

        <p className="mt-2 max-w-md text-sm text-slate-500 dark:text-[#9CA3AF]">
          100% processed locally on your device. Files never leave your computer.
        </p>

        {/* Supported format pills */}
        <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
          {FILE_TYPE_PILLS.map((pill) => (
            <span
              key={pill.label}
              className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-600 dark:border-[#232832] dark:bg-[#0B0D10]/90 dark:text-[#9CA3AF]"
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${pill.dotClass}`}
                aria-hidden="true"
              />
              {pill.label}
            </span>
          ))}
        </div>

        <div className="mt-7 inline-flex items-center gap-2 rounded-lg bg-[#3B82F6] px-4 py-2 text-xs font-medium text-white shadow-xs transition-colors group-hover:bg-[#2563EB]">
          Select files from device
        </div>

        <div className="mt-5 inline-flex items-center gap-1.5 text-[11px] text-slate-400 dark:text-slate-500">
          <ShieldCheck className="h-3.5 w-3.5 text-[#10B981]" aria-hidden="true" />
          Zero uploads • Originals never overwritten • Press Ctrl+V to paste
          screenshots
        </div>
      </div>
    </>
  );
}
