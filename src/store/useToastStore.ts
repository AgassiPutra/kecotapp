import { create } from 'zustand';

export type ToastVariant = 'info' | 'success' | 'warning' | 'error';

export interface ToastItem {
  id: string;
  variant: ToastVariant;
  title: string;
  description?: string;
  durationMs?: number;
}

interface ToastState {
  toasts: ToastItem[];
  pushToast: (toast: Omit<ToastItem, 'id'>) => string;
  dismissToast: (id: string) => void;
  clearToasts: () => void;
}

const DEFAULT_TOAST_DURATION = 4500;

export const useToastStore = create<ToastState>((set, get) => ({
  toasts: [],

  pushToast: (toast) => {
    const id = crypto.randomUUID();
    const durationMs = toast.durationMs ?? DEFAULT_TOAST_DURATION;

    set((state) => ({
      toasts: [...state.toasts.slice(-3), { ...toast, id, durationMs }],
    }));

    if (durationMs > 0) {
      window.setTimeout(() => {
        if (get().toasts.some((item) => item.id === id)) {
          get().dismissToast(id);
        }
      }, durationMs);
    }

    return id;
  },

  dismissToast: (id) =>
    set((state) => ({
      toasts: state.toasts.filter((toast) => toast.id !== id),
    })),

  clearToasts: () => set({ toasts: [] }),
}));
