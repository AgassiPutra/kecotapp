import type { QueueFileItem } from '../types/compression';
import { FileQueueRow } from './FileQueueRow';

interface FileQueueProps {
  files: QueueFileItem[];
  onRemove: (id: string) => void;
  onRetry: (id: string) => void;
  onSave: (item: QueueFileItem) => void;
  onEditPdf: (item: QueueFileItem) => void;
  onPreview: (item: QueueFileItem) => void;
}

export function FileQueue({
  files,
  onRemove,
  onRetry,
  onSave,
  onEditPdf,
  onPreview,
}: FileQueueProps) {
  const doneCount = files.filter((file) => file.status === 'done').length;
  const errorCount = files.filter((file) => file.status === 'error').length;

  return (
    <section
      aria-label="File compression queue"
      className="animate-fade-up overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xs transition-colors dark:border-[#232832] dark:bg-[#14171D]"
    >
      <div className="flex items-center justify-between border-b border-slate-200/90 bg-slate-50/70 px-4 py-2.5 dark:border-[#232832] dark:bg-[#101319]">
        <div className="flex items-center gap-2">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-[#9CA3AF]">
            Queue
          </h2>
          <span className="rounded-full bg-slate-200/80 px-2 py-0.5 text-[11px] font-semibold text-slate-700 tabular-nums dark:bg-[#232832] dark:text-[#F3F4F6]">
            {files.length}
          </span>
        </div>

        <div className="flex items-center gap-3 text-xs text-slate-500 tabular-nums dark:text-[#9CA3AF]">
          {doneCount > 0 && (
            <span className="text-emerald-600 dark:text-[#10B981]">
              {doneCount} completed
            </span>
          )}
          {errorCount > 0 && (
            <span className="text-red-600 dark:text-[#EF4444]">
              {errorCount} failed
            </span>
          )}
        </div>
      </div>

      <ul className="divide-y divide-slate-200/80 dark:divide-[#232832]">
        {files.map((item) => (
          <FileQueueRow
            key={item.id}
            item={item}
            onRemove={onRemove}
            onRetry={onRetry}
            onSave={onSave}
            onEditPdf={onEditPdf}
            onPreview={onPreview}
          />
        ))}
      </ul>
    </section>
  );
}
