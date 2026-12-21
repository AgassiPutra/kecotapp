import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type PointerEvent,
} from 'react';
import { Check, Eraser, PenTool, Upload, X } from 'lucide-react';

interface SignatureModalProps {
  onInsert: (dataUrl: string) => void;
  onClose: () => void;
}

const INK_COLORS = [
  { label: 'Black', value: '#111827' },
  { label: 'Navy Blue', value: '#1D4ED8' },
  { label: 'Crimson', value: '#B91C1C' },
];

export function SignatureModal({ onInsert, onClose }: SignatureModalProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const [inkColor, setInkColor] = useState('#111827');
  const [hasStroke, setHasStroke] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.width = 560;
    canvas.height = 200;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 3;
    }
  }, []);

  const getPoint = (event: PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / rect.width) * canvas.width,
      y: ((event.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const handlePointerDown = (event: PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    canvas.setPointerCapture(event.pointerId);
    drawingRef.current = true;
    const pt = getPoint(event);
    ctx.strokeStyle = inkColor;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(pt.x, pt.y);
    setHasStroke(true);
  };

  const handlePointerMove = (event: PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    const pt = getPoint(event);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
  };

  const handlePointerUp = (event: PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    canvasRef.current?.releasePointerCapture(event.pointerId);
  };

  const handleClear = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    setHasStroke(false);
  };

  const handleConfirmDraw = () => {
    const canvas = canvasRef.current;
    if (!canvas || !hasStroke) return;
    onInsert(canvas.toDataURL('image/png'));
  };

  const handleUpload = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onInsert(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Add signature"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs"
    >
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-[#232832] dark:bg-[#14171D]">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <PenTool className="h-4 w-4 text-[#3B82F6]" aria-hidden="true" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-[#F3F4F6]">
              Create or Upload Signature
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close signature dialog"
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-[#232832] dark:hover:text-[#F3F4F6]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-1 text-xs text-slate-500 dark:text-[#9CA3AF]">
          Draw your signature below (transparent PNG) or upload an existing
          signature image.
        </p>

        <div className="mt-3 overflow-hidden rounded-xl border border-slate-300 bg-white dark:border-[#2C3340]">
          <canvas
            ref={canvasRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerLeave={handlePointerUp}
            className="h-44 w-full touch-none cursor-crosshair"
          />
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-500 dark:text-[#9CA3AF]">
              Ink:
            </span>
            {INK_COLORS.map((item) => (
              <button
                key={item.value}
                type="button"
                title={item.label}
                onClick={() => setInkColor(item.value)}
                className={`h-5 w-5 rounded-full border-2 transition-transform ${
                  inkColor === item.value
                    ? 'scale-110 border-[#3B82F6]'
                    : 'border-slate-300 dark:border-[#2C3340]'
                }`}
                style={{ backgroundColor: item.value }}
              />
            ))}
            <button
              type="button"
              onClick={handleClear}
              className="ml-2 inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-xs text-slate-600 hover:bg-slate-100 dark:border-[#232832] dark:text-[#9CA3AF] dark:hover:bg-[#1B2029]"
            >
              <Eraser className="h-3.5 w-3.5" />
              Clear
            </button>
          </div>

          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-[#232832] dark:bg-[#0B0D10] dark:text-[#F3F4F6] dark:hover:bg-[#1B2029]">
            <Upload className="h-3.5 w-3.5 text-[#3B82F6]" />
            Upload PNG/JPG
            <input
              type="file"
              accept="image/png,image/jpeg"
              onChange={handleUpload}
              className="sr-only"
            />
          </label>
        </div>

        <div className="mt-4 flex items-center justify-end gap-2 border-t border-slate-200 pt-3 dark:border-[#232832]">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:border-[#232832] dark:text-[#9CA3AF] dark:hover:bg-[#1B2029]"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!hasStroke}
            onClick={handleConfirmDraw}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#3B82F6] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#2563EB] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Check className="h-3.5 w-3.5" />
            Insert Signature
          </button>
        </div>
      </div>
    </div>
  );
}
