# Kecot — Dual-Environment Local File Compressor

Aplikasi kompresi file **100% lokal & privacy-first** untuk **PDF**, **Office Documents (DOCX, PPTX, XLSX)**, dan **Images (JPG, PNG, WebP)** dari satu codebase yang berjalan di **Web (Vercel)** maupun **Desktop (Tauri v2)**.

## Fitur Utama: Web vs Desktop

| Aspek | Web (Vercel) | Desktop (Tauri v2) |
| --- | --- | --- |
| **Pemrosesan** | 100% client-side di Dedicated Web Workers (nol upload ke server) | Native Rust (`image` + `zip` + `rayon`) + Ghostscript CLI untuk PDF |
| **Images (JPG/PNG/WebP)** | `createImageBitmap` + `OffscreenCanvas` (preservasi transparansi PNG) | Native Rust `image` crate (preservasi transparansi PNG, WebP lossless saat downscale) |
| **Office (DOCX/PPTX/XLSX)** | `jszip` + re-encode media raster `>= 15 KB` (anti-corrupt) | Paralel `rayon` + `zip` DEFLATE Lv. 6/9 (anti-corrupt) |
| **PDF** | `pdf-lib` (preserve selectable text) + opsi opt-in Rasterize via `pdfjs-dist` lokal | Ghostscript (`/screen`, `/ebook`, `/printer`) + fallback otomatis ke PDF Web Worker bila Ghostscript belum terpasang |
| **Edit PDF** | Tombol **Edit PDF** per baris: Merge, Split/Extract, Rotate, Reorder, Delete, Text, Whiteout, Highlight, Sign, Image/Stamp, Watermark, Auto Page Numbers, Metadata | Sama + simpan non-destruktif `<nama>-edited.pdf` langsung ke disk lewat raw binary IPC |
| **Produktivitas & Convert** | Target Max File Size (`200 KB` / `500 KB` / `1 MB` / custom), Batch Image Format Convert (`WebP`/`JPEG`/`PNG`), Re-compress tanpa drop ulang, Before/After Preview Slider, `Images ↔ PDF` Converter, & Paste Screenshot (`Ctrl+V`) | Sama, lengkap dengan dukungan binary search Target Size & konversi format di Rust native + Ghostscript |
| **Output & Keamanan File** | Suffix `-compressed`, anti-bengkak (`Already optimized`), batch `.zip` | Non-destruktif (`-compressed`, `(1)`, `(2)`), baca langsung dari disk (`sourcePath`), tombol *Reveal* & *Open Output Folder* |

## Menjalankan di Local Dev

### Mode Web
```bash
npm install
npm run dev
```
Buka `http://localhost:1420`.

### Mode Desktop (Tauri v2)
**Prasyarat:** Rust (`rustup`), C++ Build Tools (Windows MSVC + WebView2 / Xcode CLT di macOS / WebKitGTK 4.1 di Linux).
```bash
npm install
npm run tauri dev
```

## Deploy ke Vercel (Web)

1. Hubungkan repository ini ke Vercel (framework preset: **Vite**).
2. [vercel.json](vercel.json) sudah mengatur:
   - `outputDirectory: "dist"` dan SPA `rewrites` ke `/index.html`
   - Header `Cross-Origin-Opener-Policy: same-origin` dan `Cross-Origin-Embedder-Policy: require-corp`
   - `ignoreCommand` untuk melewati rebuild Web bila perubahan hanya menyentuh `src-tauri/`, `.github/`, atau `README.md`
3. [.vercelignore](.vercelignore) mengabaikan folder `src-tauri/`.

## Build Desktop & Ghostscript (Opsional)

```bash
npm run tauri build
```
Atau push tag `v*` (mis. `git tag v0.1.0 && git push origin v0.1.0`) untuk memicu matrix build otomatis lintas OS di `.github/workflows/release-desktop.yml` ke **Draft GitHub Release**.

### Menyiapkan Ghostscript (Native PDF)
Resolver di `src-tauri/src/compressor/pdf.rs` mencari Ghostscript secara berurutan:
1. **Bundled resources/sidecar** di sebelah executable / folder `resources/ghostscript/`. Di Windows, pastikan `gswin64c.exe` selalu didampingi **`gsdll64.dll`**.
2. **System `PATH`** (`gswin64c`, `gswin32c`, atau `gs`).
3. **Lokasi instalasi standar Windows** (`C:\Program Files\gs\gs*\bin\gswin64c.exe`).

Instalasi sistem cepat:
- **Windows:** `choco install ghostscript -y` (atau download installer 64-bit dari [Ghostscript Releases](https://github.com/ArtifexSoftware/ghostpdl-downloads/releases))
- **macOS:** `brew install ghostscript`
- **Linux (Debian/Ubuntu):** `sudo apt install ghostscript`

Jika Ghostscript tidak terpasang, aplikasi Desktop tidak crash — PDF secara otomatis dialihkan ke engine lokal built-in (`pdfWorker`) melalui binary IPC (`tauri::ipc::Response` / `InvokeBody::Raw`).

### Catatan Lisensi Ghostscript (AGPL-3.0)
Ghostscript open-source berada di bawah lisensi **GNU AGPL-3.0**.
- **Tanpa bundling (Rekomendasi):** Biarkan pengguna menginstal Ghostscript sendiri di OS mereka; aplikasi tetap bekerja penuh dengan fallback lokal bila belum terpasang.
- **Jika membundel binary Ghostscript (`gswin64c.exe` + `gsdll64.dll`):** Distribusi aplikasi wajib mematuhi persyaratan GNU AGPL-3.0 atau menggunakan lisensi komersial dari Artifex.
