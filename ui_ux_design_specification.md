# UI/UX Design Specification

## 1. Visual Direction
- **Aesthetic:** Minimalist, crisp, utilitarian, fast. Think *Linear* meets *native macOS/Windows 11 utility*.
- **Theme:** Support Dark Mode (default) and Light Mode toggle.
- **Color Palette (Dark Mode Default):**
  - Background Canvas: `#0B0D10`
  - Surface / Card: `#14171D` with subtle `1px solid #232832` border
  - Primary Accent: `#3B82F6` (Electric Blue) for primary actions
  - Success / Savings: `#10B981` (Emerald Green) for size reduction badges (e.g., `-68%`)
  - Warning / Error: `#F59E0B` / `#EF4444`
  - Text Primary: `#F3F4F6` | Text Muted: `#9CA3AF`
- **Typography:** `Inter` or system UI sans-serif. Use `tabular-nums` (`font-variant-numeric: tabular-nums`) for all file sizes, percentages, and progress numbers so numbers don't jitter.

## 2. Layout Structure
- **Desktop Window Target:** Minimum `800x600`, comfortable at `1000x700`. No clutter, zero marketing fluff inside the app workspace.
- **Web Layout:** Centered container (`max-w-4xl mx-auto`), responsive down to mobile.
- **Header (Minimal, 56px height):**
  - Left: App Logo + Name + subtle Environment Badge (`Web • Local WASM` or `Desktop • Native Engine`).
  - Right: Theme toggle + (If Web) subtle button `"Download Desktop App"` for large batch files.

## 3. Core User Flow & States

### State A: Empty State (Hero Dropzone)
- Large dashed-border dropzone occupying the main focus area.
- Clear icon + copy: **"Drop PDF, DOCX, PPTX, or Images here"** + subtext *"100% processed locally on your device. Files never leave your computer."*
- Visual file type pills (`PDF`, `DOCX`, `XLSX`, `PPTX`, `JPG/PNG`).
- Clicking anywhere in the dropzone opens the file picker.

### State B: Active Queue & Controls
Once 1+ files are added, the dropzone shrinks into a compact top bar (`+ Add more files`), revealing:
1. **Compression Preset Bar (Segmented Control):**
   - **Extreme** (Smallest size, ~72–100 DPI images — ideal for upload limits)
   - **Balanced** (Default — best ratio of quality vs size, ~150 DPI)
   - **Light / High Quality** (Lossless metadata strip + light optimization, ~220+ DPI)
   - *Optional collapsible "Advanced" drawer* for custom image quality slider (10–100%).
2. **File Queue List (Clean Rows):**
   Each row displays:
   - File type icon (color-coded: Red for PDF, Blue for DOCX, Orange for PPTX, Green for XLSX, Purple for Image).
   - File name (truncated with tooltip) & original size.
   - Status indicator:
     - *Queued*: Muted badge
     - *Compressing*: Smooth progress bar + percentage
     - *Done*: `4.2 MB → 1.1 MB` + green pill **`-74%`** + individual Download/Save button.
     - *Error*: Inline error message with retry icon.
   - Remove (`X`) button per item.
3. **Sticky Bottom Action Bar:**
   - Left: Summary stats (e.g., `3 files • Total saved: 12.4 MB (64%)`).
   - Right: Primary CTA **`Compress All`** (changes to **`Download All (.zip)`** on Web or **`Open Output Folder`** on Desktop once finished).

## 4. Micro-Interactions
- Dragging a file over the window highlights the entire dropzone with a subtle blue glow and scale-up effect (`scale-[1.01]`).
- Smooth transition when compression finishes (size savings pill pops in).
- Toast notification for completed batch or errors.