import { useState } from 'react';
import { Droplets, FileCog, Sliders, Trash2 } from 'lucide-react';
import type {
  PdfAnnotation,
  PdfMetadataSettings,
  PdfPageNumberSettings,
  PdfWatermarkSettings,
} from '../../types/pdfEditor';

interface InspectorPanelProps {
  selectedAnnotation: PdfAnnotation | null;
  watermark: PdfWatermarkSettings;
  pageNumbers: PdfPageNumberSettings;
  metadata: PdfMetadataSettings;
  onUpdateAnnotation: (id: string, patch: Partial<PdfAnnotation>) => void;
  onDeleteAnnotation: (id: string) => void;
  onUpdateWatermark: (patch: Partial<PdfWatermarkSettings>) => void;
  onUpdatePageNumbers: (patch: Partial<PdfPageNumberSettings>) => void;
  onUpdateMetadata: (patch: Partial<PdfMetadataSettings>) => void;
}

type InspectorTab = 'element' | 'watermark' | 'metadata';

const TEXT_SWATCHES = ['#111827', '#1D4ED8', '#DC2626', '#059669', '#FFFFFF'];
const WHITEOUT_SWATCHES = ['#FFFFFF', '#F8FAFC', '#FEFCE8', '#F3F4F6'];
const HIGHLIGHT_SWATCHES = ['#FDE047', '#86EFAC', '#93C5FD', '#F9A8D4'];

export function InspectorPanel({
  selectedAnnotation,
  watermark,
  pageNumbers,
  metadata,
  onUpdateAnnotation,
  onDeleteAnnotation,
  onUpdateWatermark,
  onUpdatePageNumbers,
  onUpdateMetadata,
}: InspectorPanelProps) {
  const [tab, setTab] = useState<InspectorTab>('element');

  return (
    <aside className="flex w-64 shrink-0 flex-col border-l border-slate-200 bg-slate-50/90 dark:border-[#232832] dark:bg-[#101319]">
      {/* Tab Bar */}
      <div className="grid grid-cols-3 gap-1 border-b border-slate-200 p-2 dark:border-[#232832]">
        {(
          [
            { id: 'element', label: 'Element', icon: Sliders },
            { id: 'watermark', label: 'Watermark', icon: Droplets },
            { id: 'metadata', label: 'Metadata', icon: FileCog },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`flex flex-col items-center gap-1 rounded-lg px-1.5 py-1.5 text-[11px] font-medium transition-colors ${
                active
                  ? 'bg-white text-[#3B82F6] shadow-2xs dark:bg-[#19202D] dark:text-[#60A5FA]'
                  : 'text-slate-500 hover:text-slate-800 dark:text-[#9CA3AF] dark:hover:text-[#F3F4F6]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {item.label}
            </button>
          );
        })}
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto p-3.5 text-xs">
        {tab === 'element' && (
          <>
            {!selectedAnnotation ? (
              <div className="rounded-xl border border-dashed border-slate-300 p-4 text-center text-slate-500 dark:border-[#232832] dark:text-[#9CA3AF]">
                Select a tool on the top bar and click the page to add Text,
                Whiteout, Highlight, Signature, or Image — or click an existing
                element to edit it.
              </div>
            ) : (
              <div className="space-y-3.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold uppercase tracking-wider text-slate-500 dark:text-[#9CA3AF]">
                    {selectedAnnotation.kind}
                  </span>
                  <button
                    type="button"
                    onClick={() => onDeleteAnnotation(selectedAnnotation.id)}
                    className="inline-flex items-center gap-1 rounded-md border border-red-500/30 bg-red-500/10 px-2 py-1 text-[11px] font-medium text-red-600 hover:bg-red-500/20 dark:text-[#F87171]"
                  >
                    <Trash2 className="h-3 w-3" />
                    Delete
                  </button>
                </div>

                {selectedAnnotation.kind === 'text' && (
                  <>
                    <div>
                      <label className="mb-1 block font-medium text-slate-700 dark:text-[#F3F4F6]">
                        Text Content
                      </label>
                      <textarea
                        rows={3}
                        value={selectedAnnotation.text}
                        onChange={(e) =>
                          onUpdateAnnotation(selectedAnnotation.id, {
                            text: e.target.value,
                          })
                        }
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#3B82F6] focus:outline-none dark:border-[#2C3340] dark:bg-[#0B0D10] dark:text-[#F3F4F6]"
                      />
                    </div>

                    <div>
                      <div className="mb-1 flex justify-between">
                        <span className="font-medium text-slate-700 dark:text-[#F3F4F6]">
                          Font Size
                        </span>
                        <span className="tabular-nums text-slate-500">
                          {selectedAnnotation.fontSize} pt
                        </span>
                      </div>
                      <input
                        type="range"
                        min={8}
                        max={48}
                        value={selectedAnnotation.fontSize}
                        onChange={(e) =>
                          onUpdateAnnotation(selectedAnnotation.id, {
                            fontSize: Number(e.target.value),
                          })
                        }
                        className="h-1.5 w-full accent-[#3B82F6]"
                      />
                    </div>

                    <div className="flex items-center justify-between">
                      <span className="font-medium text-slate-700 dark:text-[#F3F4F6]">
                        Bold
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateAnnotation(selectedAnnotation.id, {
                            bold: !selectedAnnotation.bold,
                          })
                        }
                        className={`rounded-md border px-2.5 py-1 text-[11px] font-semibold ${
                          selectedAnnotation.bold
                            ? 'border-[#3B82F6] bg-[#3B82F6]/15 text-[#3B82F6]'
                            : 'border-slate-300 text-slate-600 dark:border-[#2C3340] dark:text-[#9CA3AF]'
                        }`}
                      >
                        B
                      </button>
                    </div>

                    <div>
                      <span className="mb-1.5 block font-medium text-slate-700 dark:text-[#F3F4F6]">
                        Color
                      </span>
                      <div className="flex items-center gap-2">
                        {TEXT_SWATCHES.map((c) => (
                          <button
                            key={c}
                            type="button"
                            onClick={() =>
                              onUpdateAnnotation(selectedAnnotation.id, {
                                color: c,
                              })
                            }
                            className={`h-5 w-5 rounded-full border-2 ${
                              selectedAnnotation.color === c
                                ? 'border-[#3B82F6]'
                                : 'border-slate-300 dark:border-[#2C3340]'
                            }`}
                            style={{ backgroundColor: c }}
                          />
                        ))}
                        <input
                          type="color"
                          value={selectedAnnotation.color}
                          onChange={(e) =>
                            onUpdateAnnotation(selectedAnnotation.id, {
                              color: e.target.value,
                            })
                          }
                          className="h-6 w-6 cursor-pointer rounded border-0 bg-transparent"
                        />
                      </div>
                    </div>
                  </>
                )}

                {selectedAnnotation.kind === 'whiteout' && (
                  <>
                    <div>
                      <span className="mb-1.5 block font-medium text-slate-700 dark:text-[#F3F4F6]">
                        Cover Background Color
                      </span>
                      <div className="flex items-center gap-2">
                        {WHITEOUT_SWATCHES.map((c) => (
                          <button
                            key={c}
                            type="button"
                            onClick={() =>
                              onUpdateAnnotation(selectedAnnotation.id, {
                                fillColor: c,
                              })
                            }
                            className={`h-5 w-5 rounded-full border-2 ${
                              selectedAnnotation.fillColor === c
                                ? 'border-[#3B82F6]'
                                : 'border-slate-300 dark:border-[#2C3340]'
                            }`}
                            style={{ backgroundColor: c }}
                          />
                        ))}
                        <input
                          type="color"
                          value={selectedAnnotation.fillColor}
                          onChange={(e) =>
                            onUpdateAnnotation(selectedAnnotation.id, {
                              fillColor: e.target.value,
                            })
                          }
                          className="h-6 w-6 cursor-pointer rounded border-0 bg-transparent"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="mb-1 block font-medium text-slate-700 dark:text-[#F3F4F6]">
                        Replacement Text (optional)
                      </label>
                      <textarea
                        rows={3}
                        placeholder="Leave empty for blank whiteout..."
                        value={selectedAnnotation.text}
                        onChange={(e) =>
                          onUpdateAnnotation(selectedAnnotation.id, {
                            text: e.target.value,
                          })
                        }
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#3B82F6] focus:outline-none dark:border-[#2C3340] dark:bg-[#0B0D10] dark:text-[#F3F4F6]"
                      />
                    </div>

                    <div>
                      <div className="mb-1 flex justify-between">
                        <span className="font-medium text-slate-700 dark:text-[#F3F4F6]">
                          Font Size
                        </span>
                        <span className="tabular-nums text-slate-500">
                          {selectedAnnotation.fontSize} pt
                        </span>
                      </div>
                      <input
                        type="range"
                        min={8}
                        max={36}
                        value={selectedAnnotation.fontSize}
                        onChange={(e) =>
                          onUpdateAnnotation(selectedAnnotation.id, {
                            fontSize: Number(e.target.value),
                          })
                        }
                        className="h-1.5 w-full accent-[#3B82F6]"
                      />
                    </div>

                    <div>
                      <span className="mb-1.5 block font-medium text-slate-700 dark:text-[#F3F4F6]">
                        Text Color
                      </span>
                      <div className="flex items-center gap-2">
                        {TEXT_SWATCHES.slice(0, 4).map((c) => (
                          <button
                            key={c}
                            type="button"
                            onClick={() =>
                              onUpdateAnnotation(selectedAnnotation.id, {
                                textColor: c,
                              })
                            }
                            className={`h-5 w-5 rounded-full border-2 ${
                              selectedAnnotation.textColor === c
                                ? 'border-[#3B82F6]'
                                : 'border-slate-300 dark:border-[#2C3340]'
                            }`}
                            style={{ backgroundColor: c }}
                          />
                        ))}
                      </div>
                    </div>
                  </>
                )}

                {selectedAnnotation.kind === 'highlight' && (
                  <>
                    <div>
                      <span className="mb-1.5 block font-medium text-slate-700 dark:text-[#F3F4F6]">
                        Highlight Color
                      </span>
                      <div className="flex items-center gap-2">
                        {HIGHLIGHT_SWATCHES.map((c) => (
                          <button
                            key={c}
                            type="button"
                            onClick={() =>
                              onUpdateAnnotation(selectedAnnotation.id, {
                                color: c,
                              })
                            }
                            className={`h-5 w-5 rounded-full border-2 ${
                              selectedAnnotation.color === c
                                ? 'border-[#3B82F6]'
                                : 'border-slate-300 dark:border-[#2C3340]'
                            }`}
                            style={{ backgroundColor: c }}
                          />
                        ))}
                      </div>
                    </div>

                    <div>
                      <div className="mb-1 flex justify-between">
                        <span className="font-medium text-slate-700 dark:text-[#F3F4F6]">
                          Opacity
                        </span>
                        <span className="tabular-nums text-slate-500">
                          {Math.round(selectedAnnotation.opacity * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={15}
                        max={75}
                        value={Math.round(selectedAnnotation.opacity * 100)}
                        onChange={(e) =>
                          onUpdateAnnotation(selectedAnnotation.id, {
                            opacity: Number(e.target.value) / 100,
                          })
                        }
                        className="h-1.5 w-full accent-[#3B82F6]"
                      />
                    </div>
                  </>
                )}

                {(selectedAnnotation.kind === 'signature' ||
                  selectedAnnotation.kind === 'image') && (
                  <p className="text-slate-500 dark:text-[#9CA3AF]">
                    Drag the image on the page to reposition, or drag its
                    bottom-right corner handle to resize.
                  </p>
                )}
              </div>
            )}
          </>
        )}

        {tab === 'watermark' && (
          <div className="space-y-3.5">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-800 dark:text-[#F3F4F6]">
                Diagonal Watermark
              </span>
              <input
                type="checkbox"
                checked={watermark.enabled}
                onChange={(e) =>
                  onUpdateWatermark({ enabled: e.target.checked })
                }
                className="h-4 w-4 accent-[#3B82F6]"
              />
            </div>

            <div>
              <label className="mb-1 block font-medium text-slate-700 dark:text-[#F3F4F6]">
                Watermark Text
              </label>
              <input
                type="text"
                value={watermark.text}
                disabled={!watermark.enabled}
                onChange={(e) => onUpdateWatermark({ text: e.target.value })}
                placeholder="CONFIDENTIAL"
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 disabled:opacity-50 dark:border-[#2C3340] dark:bg-[#0B0D10] dark:text-[#F3F4F6]"
              />
            </div>

            <div>
              <div className="mb-1 flex justify-between">
                <span className="font-medium text-slate-700 dark:text-[#F3F4F6]">
                  Opacity
                </span>
                <span className="tabular-nums text-slate-500">
                  {Math.round(watermark.opacity * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={5}
                max={60}
                disabled={!watermark.enabled}
                value={Math.round(watermark.opacity * 100)}
                onChange={(e) =>
                  onUpdateWatermark({ opacity: Number(e.target.value) / 100 })
                }
                className="h-1.5 w-full accent-[#3B82F6]"
              />
            </div>

            <div>
              <div className="mb-1 flex justify-between">
                <span className="font-medium text-slate-700 dark:text-[#F3F4F6]">
                  Font Size
                </span>
                <span className="tabular-nums text-slate-500">
                  {watermark.fontSize} pt
                </span>
              </div>
              <input
                type="range"
                min={20}
                max={96}
                disabled={!watermark.enabled}
                value={watermark.fontSize}
                onChange={(e) =>
                  onUpdateWatermark({ fontSize: Number(e.target.value) })
                }
                className="h-1.5 w-full accent-[#3B82F6]"
              />
            </div>

            <div>
              <span className="mb-1.5 block font-medium text-slate-700 dark:text-[#F3F4F6]">
                Color
              </span>
              <input
                type="color"
                disabled={!watermark.enabled}
                value={watermark.color}
                onChange={(e) => onUpdateWatermark({ color: e.target.value })}
                className="h-7 w-10 cursor-pointer rounded border border-slate-300 bg-transparent dark:border-[#2C3340]"
              />
            </div>

            {/* Auto Page Numbers */}
            <div className="space-y-3 border-t border-slate-200 pt-3.5 dark:border-[#232832]">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-800 dark:text-[#F3F4F6]">
                  Auto Page Numbers
                </span>
                <input
                  type="checkbox"
                  checked={pageNumbers.enabled}
                  onChange={(e) =>
                    onUpdatePageNumbers({ enabled: e.target.checked })
                  }
                  className="h-4 w-4 accent-[#3B82F6]"
                />
              </div>

              <div>
                <label className="mb-1 block font-medium text-slate-700 dark:text-[#F3F4F6]">
                  Format
                </label>
                <select
                  disabled={!pageNumbers.enabled}
                  value={pageNumbers.format}
                  onChange={(e) =>
                    onUpdatePageNumbers({
                      format: e.target.value as PdfPageNumberSettings['format'],
                    })
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-900 disabled:opacity-50 dark:border-[#2C3340] dark:bg-[#0B0D10] dark:text-[#F3F4F6]"
                >
                  <option value="n-of-total">1 / 10</option>
                  <option value="page-n-of-total">Page 1 of 10</option>
                  <option value="n-only">1</option>
                </select>
              </div>

              <div>
                <span className="mb-1 block font-medium text-slate-700 dark:text-[#F3F4F6]">
                  Position
                </span>
                <div className="grid grid-cols-3 gap-1">
                  {(
                    [
                      { id: 'bottom-left', label: 'Left' },
                      { id: 'bottom-center', label: 'Center' },
                      { id: 'bottom-right', label: 'Right' },
                    ] as const
                  ).map((pos) => (
                    <button
                      key={pos.id}
                      type="button"
                      disabled={!pageNumbers.enabled}
                      onClick={() => onUpdatePageNumbers({ position: pos.id })}
                      className={`rounded-md border py-1 text-[11px] font-medium disabled:opacity-50 ${
                        pageNumbers.position === pos.id
                          ? 'border-[#3B82F6] bg-[#3B82F6]/15 text-[#3B82F6]'
                          : 'border-slate-300 text-slate-600 dark:border-[#2C3340] dark:text-[#9CA3AF]'
                      }`}
                    >
                      {pos.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <label className="font-medium text-slate-700 dark:text-[#F3F4F6]">
                  Start from page
                </label>
                <input
                  type="number"
                  min={1}
                  max={999}
                  disabled={!pageNumbers.enabled}
                  value={pageNumbers.startFromPage}
                  onChange={(e) =>
                    onUpdatePageNumbers({
                      startFromPage: Math.max(1, Number(e.target.value) || 1),
                    })
                  }
                  className="w-16 rounded-md border border-slate-300 bg-white px-2 py-1 text-right text-xs tabular-nums disabled:opacity-50 dark:border-[#2C3340] dark:bg-[#0B0D10] dark:text-[#F3F4F6]"
                />
              </div>
            </div>
          </div>
        )}

        {tab === 'metadata' && (
          <div className="space-y-3">
            <label className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white p-2.5 dark:border-[#232832] dark:bg-[#14171D]">
              <div>
                <span className="block font-semibold text-slate-800 dark:text-[#F3F4F6]">
                  Strip All Metadata
                </span>
                <span className="text-[11px] text-slate-500 dark:text-[#9CA3AF]">
                  Removes Title, Author, XMP &amp; Producer
                </span>
              </div>
              <input
                type="checkbox"
                checked={metadata.stripAll}
                onChange={(e) =>
                  onUpdateMetadata({ stripAll: e.target.checked })
                }
                className="h-4 w-4 accent-[#3B82F6]"
              />
            </label>

            {(
              [
                { key: 'title', label: 'Title', placeholder: 'Document Title' },
                { key: 'author', label: 'Author', placeholder: 'Author Name' },
                {
                  key: 'subject',
                  label: 'Subject',
                  placeholder: 'Document Subject',
                },
                {
                  key: 'keywords',
                  label: 'Keywords',
                  placeholder: 'invoice, 2026, signed',
                },
              ] as const
            ).map((field) => (
              <div key={field.key}>
                <label className="mb-1 block font-medium text-slate-700 dark:text-[#F3F4F6]">
                  {field.label}
                </label>
                <input
                  type="text"
                  disabled={metadata.stripAll}
                  value={metadata[field.key]}
                  placeholder={field.placeholder}
                  onChange={(e) =>
                    onUpdateMetadata({ [field.key]: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 disabled:opacity-50 dark:border-[#2C3340] dark:bg-[#0B0D10] dark:text-[#F3F4F6]"
                />
              </div>
            ))}
          </div>
        )}
      </div>
    </aside>
  );
}
