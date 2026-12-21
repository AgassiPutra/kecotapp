# Project Rules: Dual-Environment File Compressor (Web + Desktop)

## 1. Core Objective
Build a lightweight, privacy-first file compression app supporting **PDF** and **Office Documents (DOCX, PPTX, XLSX)** plus **Images (JPG, PNG, WebP)** using a **single codebase** that runs on:
1. **Web (Vercel):** 100% client-side processing using WebAssembly (WASM) & Web Workers. Zero server-side file uploads.
2. **Desktop (Tauri v2):** Native performance using Rust backend + CLI sidecar (Ghostscript/MuPDF for PDF, Rust `zip` + `image` crates for Office/Images).

## 2. Tech Stack
- **Frontend:** Vite + React 19 + TypeScript + Tailwind CSS v4 + Lucide Icons
- **State Management:** Zustand (lightweight queue & settings state)
- **Desktop Wrapper:** Tauri v2 (Rust)
- **Web Compression Engine:**
  - PDF: `pdf-lib` + `pdfjs-dist` (for image re-encoding/flattening) or Ghostscript WASM inside a **Web Worker** (never block main UI thread).
  - Office (`.docx`, `.pptx`, `.xlsx`): `jszip` + browser Canvas/OffscreenCanvas image downscaling (extract `media/` folder, compress images, re-zip with DEFLATE level 9).
  - Images: `browser-image-compression` or Canvas WebP/JPEG encoder.
- **Desktop Compression Engine (Rust):**
  - PDF: Ghostscript sidecar (`gs` / `gswin64c`) invoked via `tauri-plugin-shell`.
  - Office: Rust `zip` crate + `image` crate (parallelized with `rayon`).
  - Images: Rust `image` / `oxipng` / `mozjpeg`.

## 3. Strict Architecture Rules (CRITICAL)
1. **Environment Isolation (Adapter Pattern):**
   - UI components MUST NEVER import `@tauri-apps/*` directly.
   - All compression and file-saving logic MUST go through `src/services/engineAdapter.ts`.
   - Detect environment using a safe helper:
     `export const isDesktop = () => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;`
   - Use dynamic imports (`await import(...)`) for Tauri APIs inside `tauriEngine.ts` so Vite/Vercel web builds NEVER fail or bundle desktop-only code.
2. **Non-Blocking UI:**
   - All Web WASM/JSZip compression MUST run inside Web Workers (`src/workers/`).
   - All Desktop Rust compression MUST run asynchronously with progress events emitted to the frontend.
3. **Vercel Compatibility:**
   - Output directory must be `dist/`.
   - Include `vercel.json` with proper COOP/COEP headers if SharedArrayBuffer/WASM threads are used, otherwise keep standard SPA rewrites.
   - No Node.js-only modules (`fs`, `path`, `child_process`) in `src/`.
4. **File Safety:**
   - Never overwrite the original file by default. Always append `-compressed` (e.g., `laporan-compressed.pdf`).

## 4. Directory Structure
```text
/
├── src/
│   ├── components/       # Pure UI (Dropzone, FileQueue, PresetSelector, SavingsBanner)
│   ├── store/            # Zustand store (files, status, presets, totalSavedBytes)
│   ├── services/
│   │   ├── engineAdapter.ts  # Routes to webEngine or tauriEngine
│   │   ├── webEngine.ts      # Web Worker orchestrator
│   │   └── tauriEngine.ts    # Dynamic Tauri invoke wrapper
│   ├── workers/          # Web Workers for PDF, Office, and Image compression
│   ├── utils/            # Format bytes, file type detection, download helper
│   └── types/            # Shared TypeScript interfaces
├── src-tauri/            # Tauri v2 Rust project (ignored by Vercel)
├── DESIGN.md             # UI/UX specifications
├── RULES.md              # This file
└── vercel.json
```

## 5. Quality & Verification Gates
- Before finishing any phase, run `npm run build` to guarantee the **Web (Vercel)** build passes with 0 TypeScript errors.
- Test environment detection fallback so Web mode works cleanly in a normal browser.
- Keep bundle size lean; lazy-load heavy WASM modules only when a matching file type is dropped.