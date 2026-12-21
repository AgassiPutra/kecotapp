import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Info,
  X,
} from 'lucide-react';
import { useToastStore, type ToastVariant } from '../store/useToastStore';

const VARIANT_STYLES: Record<
  ToastVariant,
  { icon: typeof Info; iconClass: string; borderClass: string }
> = {
  success: {
    icon: CheckCircle2,
    iconClass: 'text-emerald-600 dark:text-[#10B981]',
    borderClass: 'border-emerald-500/30 dark:border-[#10B981]/35',
  },
  error: {
    icon: AlertCircle,
    iconClass: 'text-red-600 dark:text-[#EF4444]',
    borderClass: 'border-red-500/30 dark:border-[#EF4444]/35',
  },
  warning: {
    icon: AlertTriangle,
    iconClass: 'text-amber-600 dark:text-[#F59E0B]',
    borderClass: 'border-amber-500/30 dark:border-[#F59E0B]/35',
  },
  info: {
    icon: Info,
    iconClass: 'text-[#3B82F6]',
    borderClass: 'border-[#3B82F6]/30 dark:border-[#3B82F6]/35',
  },
};

export function ToastContainer() {
  const toasts = useToastStore((state) => state.toasts);
  const dismissToast = useToastStore((state) => state.dismissToast);

  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      aria-atomic="false"
      className="pointer-events-none fixed right-4 bottom-20 z-50 flex w-[calc(100vw-2rem)] max-w-sm flex-col gap-2 sm:right-6"
    >
      {toasts.map((toast) => {
        const style = VARIANT_STYLES[toast.variant];
        const Icon = style.icon;

        return (
          <div
            key={toast.id}
            role="status"
            className={`animate-toast-in pointer-events-auto flex items-start gap-2.5 rounded-xl border bg-white/95 p-3 shadow-lg backdrop-blur-md dark:bg-[#14171D]/95 ${style.borderClass}`}
          >
            <Icon
              className={`mt-0.5 h-4 w-4 shrink-0 ${style.iconClass}`}
              aria-hidden="true"
            />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-slate-900 dark:text-[#F3F4F6]">
                {toast.title}
              </p>
              {toast.description && (
                <p className="mt-0.5 text-xs text-slate-500 dark:text-[#9CA3AF]">
                  {toast.description}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              aria-label="Dismiss notification"
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:text-slate-500 dark:hover:bg-[#232832] dark:hover:text-[#F3F4F6]"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
