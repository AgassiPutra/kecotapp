import { useState } from 'react';
import { ChevronDown, RotateCcw, SlidersHorizontal } from 'lucide-react';
import {
  COMPRESSION_PRESETS,
  type CompressionPreset,
} from '../types/compression';
import { useCompressorStore } from '../store/useCompressorStore';

const PRESET_ORDER: CompressionPreset[] = ['extreme', 'balanced', 'light'];

export function PresetSelector() {
  const preset = useCompressorStore((state) => state.preset);
  const customQuality = useCompressorStore((state) => state.customQuality);
  const rasterizePdf = useCompressorStore((state) => state.rasterizePdf);
  const isCompressing = useCompressorStore((state) => state.isCompressing);
  const setPreset = useCompressorStore((state) => state.setPreset);
  const setCustomQuality = useCompressorStore((state) => state.setCustomQuality);
  const setRasterizePdf = useCompressorStore((state) => state.setRasterizePdf);

  const [advancedOpen, setAdvancedOpen] = useState(false);

  const activeConfig = COMPRESSION_PRESETS[preset];
  const effectiveQuality = customQuality ?? activeConfig.defaultImageQuality;
  const isCustomActive = customQuality !== null;
  const hasAdvancedOverrides = isCustomActive || rasterizePdf;

  return (
    <section
      aria-label="Compression preset"
      className="animate-fade-up rounded-xl border border-slate-200 bg-white p-3.5 shadow-2xs transition-colors sm:p-4 dark:border-[#232832] dark:bg-[#14171D]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-[#9CA3AF]">
            Compression Level
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-[#9CA3AF]">
            {activeConfig.shortDescription}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setAdvancedOpen((open) => !open)}
          aria-expanded={advancedOpen}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:border-slate-300 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3B82F6] dark:border-[#232832] dark:bg-[#0B0D10] dark:text-[#9CA3AF] dark:hover:border-[#323947] dark:hover:text-[#F3F4F6]"
        >
          <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Advanced</span>
          {hasAdvancedOverrides && (
            <span className="rounded bg-[#3B82F6]/15 px-1.5 py-0.5 text-[10px] font-semibold text-[#3B82F6] tabular-nums">
              {isCustomActive && rasterizePdf
                ? `${customQuality}% • Raster`
                : isCustomActive
                  ? `${customQuality}%`
                  : 'Raster'}
            </span>
          )}
          <ChevronDown
            className={`h-3.5 w-3.5 transition-transform duration-200 ${
              advancedOpen ? 'rotate-180' : ''
            }`}
            aria-hidden="true"
          />
        </button>
      </div>

      {/* Segmented Control */}
      <div
        role="radiogroup"
        aria-label="Compression preset options"
        className="mt-3 grid grid-cols-1 gap-1.5 rounded-xl border border-slate-200 bg-slate-100/80 p-1 sm:grid-cols-3 dark:border-[#232832] dark:bg-[#0B0D10]"
      >
        {PRESET_ORDER.map((presetId) => {
          const config = COMPRESSION_PRESETS[presetId];
          const selected = preset === presetId;

          return (
            <button
              key={presetId}
              type="button"
              role="radio"
              aria-checked={selected}
              disabled={isCompressing}
              onClick={() => setPreset(presetId)}
              className={[
                'flex flex-col items-start rounded-lg px-3 py-2 text-left transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3B82F6] disabled:cursor-not-allowed disabled:opacity-60',
                selected
                  ? 'border border-[#3B82F6]/35 bg-white text-slate-900 shadow-xs dark:border-[#3B82F6]/45 dark:bg-[#19202D] dark:text-[#F3F4F6]'
                  : 'border border-transparent text-slate-600 hover:bg-white/60 hover:text-slate-900 dark:text-[#9CA3AF] dark:hover:bg-[#14171D] dark:hover:text-[#F3F4F6]',
              ].join(' ')}
            >
              <div className="flex w-full items-center justify-between gap-2">
                <span className="text-xs font-semibold">{config.label}</span>
                <span
                  className={[
                    'text-[11px] font-medium tabular-nums',
                    selected
                      ? 'text-[#3B82F6]'
                      : 'text-slate-400 dark:text-slate-500',
                  ].join(' ')}
                >
                  {config.subtitle}
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Collapsible Advanced Drawer */}
      {advancedOpen && (
        <div className="animate-fade-up mt-3 rounded-lg border border-slate-200 bg-slate-50/90 p-3 dark:border-[#232832] dark:bg-[#0B0D10]/80">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="custom-quality-slider"
              className="text-xs font-medium text-slate-700 dark:text-[#F3F4F6]"
            >
              Custom Image Quality
              <span className="ml-1.5 text-[11px] font-normal text-slate-500 dark:text-[#9CA3AF]">
                ({isCustomActive ? 'Custom override' : `${activeConfig.label} default`})
              </span>
            </label>

            <div className="flex items-center gap-2">
              <span className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-xs font-semibold text-slate-800 tabular-nums dark:border-[#232832] dark:bg-[#14171D] dark:text-[#F3F4F6]">
                {effectiveQuality}%
              </span>
              {isCustomActive && (
                <button
                  type="button"
                  disabled={isCompressing}
                  onClick={() => setCustomQuality(null)}
                  className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium text-slate-500 transition-colors hover:bg-slate-200/70 hover:text-slate-800 disabled:opacity-50 dark:text-[#9CA3AF] dark:hover:bg-[#1B2028] dark:hover:text-[#F3F4F6]"
                >
                  <RotateCcw className="h-3 w-3" aria-hidden="true" />
                  Reset
                </button>
              )}
            </div>
          </div>

          <div className="mt-2.5 flex items-center gap-3">
            <span className="text-[11px] text-slate-400 tabular-nums dark:text-slate-500">
              10%
            </span>
            <input
              id="custom-quality-slider"
              type="range"
              min={10}
              max={100}
              step={1}
              disabled={isCompressing}
              value={effectiveQuality}
              onChange={(event) => setCustomQuality(Number(event.target.value))}
              className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-slate-200 accent-[#3B82F6] disabled:cursor-not-allowed disabled:opacity-60 dark:bg-[#232832]"
            />
            <span className="text-[11px] text-slate-400 tabular-nums dark:text-slate-500">
              100%
            </span>
          </div>

          <p className="mt-1.5 text-[11px] text-slate-500 dark:text-[#9CA3AF]">
            Applies to standalone images and embedded media inside PDF, DOCX, PPTX,
            and XLSX files.
          </p>

          {/* Opt-in PDF Rasterize Toggle */}
          <div className="mt-3 flex items-start justify-between gap-3 border-t border-slate-200/80 pt-3 dark:border-[#232832]">
            <div className="min-w-0">
              <label
                htmlFor="rasterize-pdf-toggle"
                className="block cursor-pointer text-xs font-medium text-slate-700 dark:text-[#F3F4F6]"
              >
                Rasterize PDF pages (max shrink, text becomes image)
              </label>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-[#9CA3AF]">
                Off by default to keep selectable text. Enable for scanned or
                heavy brochure PDFs.
              </p>
            </div>

            <button
              id="rasterize-pdf-toggle"
              type="button"
              role="switch"
              aria-checked={rasterizePdf}
              disabled={isCompressing}
              onClick={() => setRasterizePdf(!rasterizePdf)}
              className={[
                'relative mt-0.5 inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3B82F6] disabled:cursor-not-allowed disabled:opacity-60',
                rasterizePdf
                  ? 'border-[#3B82F6] bg-[#3B82F6]'
                  : 'border-slate-300 bg-slate-200 dark:border-[#323947] dark:bg-[#1B2029]',
              ].join(' ')}
            >
              <span
                aria-hidden="true"
                className={[
                  'pointer-events-none inline-block h-3.5 w-3.5 rounded-full bg-white shadow-xs transition-transform',
                  rasterizePdf ? 'translate-x-4' : 'translate-x-0.5',
                ].join(' ')}
              />
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
