import {
  useEffect,
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent,
} from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist/types/src/display/api';
import {
  formatPageNumberLabel,
  renderPdfPageToCanvas,
} from '../../services/pdfEditorService';
import type {
  EditorPageItem,
  PdfAnnotation,
  PdfEditorTool,
  PdfPageNumberSettings,
  PdfWatermarkSettings,
} from '../../types/pdfEditor';

interface PdfPageCanvasProps {
  page: EditorPageItem | null;
  pageOrderNumber: number;
  totalPages: number;
  proxy: PDFDocumentProxy | null;
  zoom: number;
  activeTool: PdfEditorTool;
  annotations: PdfAnnotation[];
  selectedAnnotationId: string | null;
  watermark: PdfWatermarkSettings;
  pageNumbers: PdfPageNumberSettings;
  onSelectAnnotation: (id: string | null) => void;
  onPlaceToolAt: (xPct: number, yPct: number) => void;
  onUpdateAnnotation: (id: string, patch: Partial<PdfAnnotation>) => void;
}

interface DragInteraction {
  kind: 'move' | 'resize';
  id: string;
  startClientX: number;
  startClientY: number;
  origX: number;
  origY: number;
  origW: number;
  origH: number;
}

export function PdfPageCanvas({
  page,
  pageOrderNumber,
  totalPages,
  proxy,
  zoom,
  activeTool,
  annotations,
  selectedAnnotationId,
  watermark,
  pageNumbers,
  onSelectAnnotation,
  onPlaceToolAt,
  onUpdateAnnotation,
}: PdfPageCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const interactionRef = useRef<DragInteraction | null>(null);

  const [canvasSize, setCanvasSize] = useState({ width: 595, height: 842 });
  const [rendering, setRendering] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!page || !proxy || !canvas) return;

    let cancelled = false;
    let cancelRender: (() => void) | null = null;
    setRendering(true);

    void renderPdfPageToCanvas(
      proxy,
      page.sourcePageIndex,
      canvas,
      zoom,
      page.addedRotation,
    )
      .then((res) => {
        if (cancelled) return;
        cancelRender = res.cancel;
        setCanvasSize({ width: res.width, height: res.height });
        setRendering(false);
      })
      .catch(() => {
        if (!cancelled) {
          setRendering(false);
        }
      });

    return () => {
      cancelled = true;
      cancelRender?.();
    };
  }, [page, proxy, zoom]);

  const handleStageClick = (event: MouseEvent<HTMLDivElement>) => {
    if (!stageRef.current) return;
    if (activeTool === 'select') {
      onSelectAnnotation(null);
      return;
    }

    const rect = stageRef.current.getBoundingClientRect();
    const xPct = Math.min(
      0.92,
      Math.max(0.02, (event.clientX - rect.left) / rect.width),
    );
    const yPct = Math.min(
      0.92,
      Math.max(0.02, (event.clientY - rect.top) / rect.height),
    );
    onPlaceToolAt(xPct, yPct);
  };

  const startDrag = (
    event: PointerEvent<HTMLElement>,
    ann: PdfAnnotation,
    kind: 'move' | 'resize',
  ) => {
    event.stopPropagation();
    onSelectAnnotation(ann.id);
    event.currentTarget.setPointerCapture(event.pointerId);

    interactionRef.current = {
      kind,
      id: ann.id,
      startClientX: event.clientX,
      startClientY: event.clientY,
      origX: ann.x,
      origY: ann.y,
      origW: ann.width,
      origH: ann.height,
    };
  };

  const handlePointerMove = (event: PointerEvent<HTMLElement>) => {
    const active = interactionRef.current;
    const stage = stageRef.current;
    if (!active || !stage) return;

    const rect = stage.getBoundingClientRect();
    const dx = (event.clientX - active.startClientX) / rect.width;
    const dy = (event.clientY - active.startClientY) / rect.height;

    if (active.kind === 'move') {
      onUpdateAnnotation(active.id, {
        x: Math.min(1 - active.origW, Math.max(0, active.origX + dx)),
        y: Math.min(1 - active.origH, Math.max(0, active.origY + dy)),
      });
    } else {
      onUpdateAnnotation(active.id, {
        width: Math.min(1 - active.origX, Math.max(0.04, active.origW + dx)),
        height: Math.min(1 - active.origY, Math.max(0.02, active.origH + dy)),
      });
    }
  };

  const endDrag = (event: PointerEvent<HTMLElement>) => {
    if (!interactionRef.current) return;
    interactionRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  if (!page) {
    return (
      <div className="flex flex-1 items-center justify-center text-sm text-slate-400">
        No page selected
      </div>
    );
  }

  return (
    <div className="flex flex-1 items-start justify-center overflow-auto bg-slate-200/75 p-6 dark:bg-[#080A0D]">
      <div
        ref={stageRef}
        onClick={handleStageClick}
        style={{
          width: `${Math.floor(canvasSize.width)}px`,
          height: `${Math.floor(canvasSize.height)}px`,
        }}
        className={`relative shrink-0 select-none bg-white shadow-2xl ring-1 ring-black/10 ${
          activeTool === 'select' ? 'cursor-default' : 'cursor-crosshair'
        }`}
      >
        <canvas ref={canvasRef} className="block h-full w-full" />

        {rendering && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-white/40 text-xs font-medium text-slate-600">
            Rendering…
          </div>
        )}

        {/* Watermark live preview */}
        {watermark.enabled && watermark.text.trim().length > 0 && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden">
            <span
              style={{
                color: watermark.color,
                opacity: watermark.opacity,
                fontSize: `${Math.round((watermark.fontSize / 792) * canvasSize.height)}px`,
                transform: 'rotate(-45deg)',
              }}
              className="whitespace-nowrap font-bold tracking-wider"
            >
              {watermark.text}
            </span>
          </div>
        )}

        {/* Auto Page Number live preview */}
        {pageNumbers.enabled &&
          pageOrderNumber >= Math.max(1, pageNumbers.startFromPage) && (
            <div
              className={`pointer-events-none absolute inset-x-0 bottom-[2.2%] flex px-[5%] ${
                pageNumbers.position === 'bottom-left'
                  ? 'justify-start'
                  : pageNumbers.position === 'bottom-right'
                    ? 'justify-end'
                    : 'justify-center'
              }`}
            >
              <span
                style={{
                  color: pageNumbers.color,
                  fontSize: `${Math.max(8, (pageNumbers.fontSize / 792) * canvasSize.height)}px`,
                }}
                className="tabular-nums"
              >
                {formatPageNumberLabel(
                  pageOrderNumber,
                  totalPages,
                  pageNumbers.format,
                )}
              </span>
            </div>
          )}

        {/* Annotations overlay */}
        {annotations.map((ann) => {
          const isSelected = ann.id === selectedAnnotationId;
          const scaledFontPx =
            ann.kind === 'text' || ann.kind === 'whiteout'
              ? Math.max(8, (ann.fontSize / 792) * canvasSize.height)
              : 12;

          return (
            <div
              key={ann.id}
              onClick={(e) => {
                e.stopPropagation();
                onSelectAnnotation(ann.id);
              }}
              onPointerDown={(e) => startDrag(e, ann, 'move')}
              onPointerMove={handlePointerMove}
              onPointerUp={endDrag}
              style={{
                left: `${ann.x * 100}%`,
                top: `${ann.y * 100}%`,
                width: `${ann.width * 100}%`,
                height: `${ann.height * 100}%`,
              }}
              className={`absolute cursor-move touch-none ${
                isSelected
                  ? 'ring-2 ring-[#3B82F6] ring-offset-1'
                  : 'hover:ring-1 hover:ring-[#3B82F6]/60'
              }`}
            >
              {ann.kind === 'highlight' && (
                <div
                  className="h-full w-full rounded-xs"
                  style={{
                    backgroundColor: ann.color,
                    opacity: ann.opacity,
                  }}
                />
              )}

              {ann.kind === 'whiteout' && (
                <div
                  className="h-full w-full overflow-hidden px-1 py-0.5 leading-tight whitespace-pre-wrap"
                  style={{
                    backgroundColor: ann.fillColor,
                    color: ann.textColor,
                    fontSize: `${scaledFontPx}px`,
                  }}
                >
                  {ann.text}
                </div>
              )}

              {ann.kind === 'text' && (
                <div
                  className="h-full w-full overflow-hidden leading-tight whitespace-pre-wrap"
                  style={{
                    color: ann.color,
                    fontSize: `${scaledFontPx}px`,
                    fontWeight: ann.bold ? 700 : 400,
                  }}
                >
                  {ann.text || 'Text'}
                </div>
              )}

              {(ann.kind === 'signature' || ann.kind === 'image') && (
                <img
                  src={ann.dataUrl}
                  alt={ann.kind}
                  draggable={false}
                  className="h-full w-full object-contain"
                />
              )}

              {/* Bottom-right resize handle */}
              {isSelected && (
                <div
                  onPointerDown={(e) => startDrag(e, ann, 'resize')}
                  onPointerMove={handlePointerMove}
                  onPointerUp={endDrag}
                  title="Drag to resize"
                  className="absolute -right-1.5 -bottom-1.5 h-3 w-3 cursor-nwse-resize rounded-xs border border-white bg-[#3B82F6] shadow-xs"
                />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
