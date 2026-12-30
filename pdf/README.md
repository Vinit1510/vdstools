# VDS & CO — Complete Private PDF & Image Studio

A fast, zero-build, 100% browser-based PDF & image studio containing **23 real tools**. All files are processed locally inside your browser memory — zero uploads, zero watermarks, works offline.

## Quick Start

Double-click **`index.html`** in this folder to open **VDS & CO** in Chrome, Edge, Firefox, or Safari.
*(Optional: serve with any static HTTP server for Web Worker acceleration.)*

## Included Tools (23)

### Organize
- **Merge PDF** — Combine multiple PDFs in any drag-and-drop order, with optional A4/Letter/first-page normalization.
- **Split PDF** — Custom ranges (`1-3, 5, 7-end`), extract every page to ZIP, split every N pages, or visual selection.
- **Organize Pages** — Drag to reorder, rotate, duplicate, delete, or insert blank pages.
- **Rotate PDF** — Lossless 90°/180°/270° rotation for all, odd, even, or individual pages.
- **Delete Pages** — Click thumbnails or enter ranges to remove unwanted pages.

### Convert
- **PDF to JPG / PNG / WebP** — Export pages up to 300 DPI with quality slider, transparency option (PNG), and ZIP download.
- **JPG to PDF** — Convert JPG, PNG, or WebP photos with custom paper size, orientation, margins, fit mode, rotation, single PDF or separate PDFs (ZIP).
- **PDF to Word (.docx)** — Genuine editable Microsoft Word documents (headings, bold/italic, bullets, tables, page breaks), plus Exact Visual Layout and Hybrid modes.
- **PDF to Excel (.xlsx / .csv)** — Extract PDF tables & columns into styled Excel `.xlsx` workbooks or UTF-8 `.csv` files with automatic numeric cell formatting.
- **Word to PDF (.docx)** — Convert `.docx` files into paginated PDFs preserving headings, lists, tables, and embedded images.
- **PDF to Text / MD** — Extract clean plain text or Markdown with word/character stats.
- **Text to PDF** — Typeset plain text or Markdown into crisp multi-page vector PDFs.

### Resize & Optimize
- **Resize PDF** — Vector-exact resizing to A0–A6, Letter, Legal, Tabloid, Executive, B4, B5, or custom `mm`/`cm`/`in`/`pt` dimensions with orientation, fit mode, and margins.
- **Compress PDF** — Exact **Target Size (KB / MB)** input with quick preset chips, Lossless Cleanup (keeps crisp vector text), and Smart Rasterize presets with exact size reduction %.
- **Compress JPG / PNG** — Batch compress JPG, PNG, or WebP images by **exact Target Size (KB / MB)** or quality slider, with format conversion, per-image before/after size breakdown, and ZIP download.
- **Crop PDF** — Interactive drag-handle crop box synced bidirectionally with exact margins.
- **Pages per Sheet (N-Up)** — Lay out 2, 4, 6, or 9 pages per sheet with optional borders.

### Edit & Markup
- **Watermark PDF** — Live preview text or logo/image watermarks with opacity, rotation, 3×3 anchor, or tiled pattern.
- **Add Page Numbers** — Customizable header/footer page numbers, Roman numerals, or custom templates (`{n}` / `{total}`).
- **Sign & Annotate** — Draw, type, or upload signatures plus text boxes, dates, checkmarks, highlights, rectangles, and whiteout.

### Security & Info
- **Protect PDF** — Real PDF encryption with open/owner passwords and print/copy/edit/annotate permissions.
- **Unlock PDF** — Decrypt password-protected PDFs locally when you know the password.
- **Metadata & Inspector** — Inspect exact per-page dimensions, edit metadata fields, or strip all metadata.

## Folder Structure
```
pdf project web/
├── index.html          # Main application shell
├── css/
│   ├── styles.css      # Design system, light/dark themes, hub layout
│   └── workspace.css   # Workspace, thumbnails, editors, modals
├── js/
│   ├── icons.js        # Inline SVG icons
│   ├── utils.js        # Units, paper sizes, range parser, ZIP, downloads
│   ├── tools-registry.js
│   ├── pdf-renderer.js # PDF.js wrapper (works on http:// and file://)
│   ├── pdf-engines.js  # All 21 real client-side PDF engines
│   ├── crop-editor.js  # Interactive drag-handle crop box
│   ├── sign-editor.js  # Interactive WYSIWYG signature/annotation editor
│   └── app.js          # Router, hub, workspace controller, command palette
└── vendor/             # Offline bundled PDF libraries
```
