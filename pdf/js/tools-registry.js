/* Single source of truth for all 23 VDS & CO tools */
window.ToolsRegistry = (function () {
  const CATEGORIES = [
    { id: 'all',      label: 'All Tools',         color: 'var(--ink)' },
    { id: 'organize', label: 'Organize',          color: 'var(--cat-organize)' },
    { id: 'convert',  label: 'Convert',           color: 'var(--cat-convert)' },
    { id: 'resize',   label: 'Resize & Optimize', color: 'var(--cat-resize)' },
    { id: 'edit',     label: 'Edit & Markup',     color: 'var(--cat-edit)' },
    { id: 'security', label: 'Security & Info',   color: 'var(--cat-security)' }
  ];

  const TOOLS = [
    /* ── ORGANIZE ──────────────────────────────────────────────────────── */
    {
      id: 'merge',
      title: 'Merge PDF',
      short: 'Combine multiple PDFs into one file in any order you choose.',
      category: 'organize',
      icon: 'merge',
      badge: 'Popular',
      badgeKind: 'popular',
      accept: '.pdf,application/pdf',
      acceptKind: 'pdf',
      multiple: true,
      keywords: 'join combine concat append bind multiple pdfs together',
      chains: ['compress', 'resize', 'page-numbers', 'watermark', 'protect']
    },
    {
      id: 'split',
      title: 'Split PDF',
      short: 'Split by custom page ranges, fixed chunks, or visual selection.',
      category: 'organize',
      icon: 'split',
      badge: 'ZIP',
      accept: '.pdf,application/pdf',
      acceptKind: 'pdf',
      multiple: false,
      keywords: 'extract separate break cut ranges pages chunk zip',
      chains: ['merge', 'resize', 'compress', 'watermark']
    },
    {
      id: 'organize',
      title: 'Organize Pages',
      short: 'Drag to reorder, rotate, duplicate, delete, or add blank pages.',
      category: 'organize',
      icon: 'organize',
      badge: 'Visual',
      accept: '.pdf,application/pdf',
      acceptKind: 'pdf',
      multiple: false,
      keywords: 'reorder sort rearrange duplicate blank page insert manage',
      chains: ['resize', 'page-numbers', 'compress', 'protect']
    },
    {
      id: 'rotate',
      title: 'Rotate PDF',
      short: 'Rotate all, even, odd, or individual pages by 90°, 180°, or 270°.',
      category: 'organize',
      icon: 'rotate',
      accept: '.pdf,application/pdf',
      acceptKind: 'pdf',
      multiple: false,
      keywords: 'turn orientation landscape portrait flip angle 90 180 270',
      chains: ['resize', 'crop', 'compress', 'watermark']
    },
    {
      id: 'delete-pages',
      title: 'Delete Pages',
      short: 'Click thumbnails or type ranges to remove unwanted pages.',
      category: 'organize',
      icon: 'deletePages',
      accept: '.pdf,application/pdf',
      acceptKind: 'pdf',
      multiple: false,
      keywords: 'remove drop erase discard pages trim',
      chains: ['compress', 'page-numbers', 'resize', 'protect']
    },

    /* ── CONVERT ───────────────────────────────────────────────────────── */
    {
      id: 'pdf-to-jpg',
      title: 'PDF to JPG / PNG',
      short: 'Export PDF pages as sharp JPG, PNG, or WebP images up to 300 DPI.',
      category: 'convert',
      icon: 'pdfToImg',
      badge: 'Popular',
      badgeKind: 'popular',
      accept: '.pdf,application/pdf',
      acceptKind: 'pdf',
      multiple: false,
      keywords: 'pdf to jpg jpeg png webp image photo convert render dpi zip',
      chains: []
    },
    {
      id: 'jpg-to-pdf',
      title: 'JPG to PDF',
      short: 'Turn JPG, PNG, or WebP photos into a clean, sized PDF document.',
      category: 'convert',
      icon: 'imgToPdf',
      badge: 'Popular',
      badgeKind: 'popular',
      accept: 'image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp',
      acceptKind: 'image',
      multiple: true,
      keywords: 'jpg jpeg png webp photo picture image to pdf batch combine',
      chains: ['compress', 'resize', 'watermark', 'page-numbers', 'protect']
    },
    {
      id: 'pdf-to-word',
      title: 'PDF to Word',
      short: 'Convert PDFs into editable Microsoft Word (.docx) documents.',
      category: 'convert',
      icon: 'pdfToWord',
      badge: 'DOCX',
      accept: '.pdf,application/pdf',
      acceptKind: 'pdf',
      multiple: false,
      keywords: 'pdf to word doc docx editable document convert ocr extract',
      chains: []
    },
    {
      id: 'pdf-to-excel',
      title: 'PDF to Excel',
      short: 'Extract PDF tables & columns into editable Excel (.xlsx) or CSV sheets.',
      category: 'convert',
      icon: 'pdfToExcel',
      badge: 'XLSX',
      badgeKind: 'popular',
      accept: '.pdf,application/pdf',
      acceptKind: 'pdf',
      multiple: false,
      keywords: 'pdf to excel xlsx xls csv spreadsheet table extract columns invoice statement',
      chains: []
    },
    {
      id: 'word-to-pdf',
      title: 'Word to PDF',
      short: 'Convert .docx Word documents into clean, paginated PDF files.',
      category: 'convert',
      icon: 'wordToPdf',
      badge: 'DOCX',
      accept: '.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      acceptKind: 'docx',
      multiple: false,
      keywords: 'word doc docx to pdf document convert office',
      chains: ['compress', 'watermark', 'page-numbers', 'protect']
    },
    {
      id: 'pdf-to-text',
      title: 'PDF to Text / MD',
      short: 'Extract clean selectable text or Markdown with page breaks.',
      category: 'convert',
      icon: 'textExtract',
      accept: '.pdf,application/pdf',
      acceptKind: 'pdf',
      multiple: false,
      keywords: 'extract copy text markdown txt plain scrape content',
      chains: []
    },
    {
      id: 'text-to-pdf',
      title: 'Text to PDF',
      short: 'Paste or upload text / Markdown and typeset a polished PDF.',
      category: 'convert',
      icon: 'textToPdf',
      accept: '.txt,.md,text/plain,text/markdown',
      acceptKind: 'text',
      multiple: false,
      noFileRequired: true,
      keywords: 'create generate write txt markdown notes to pdf',
      chains: ['watermark', 'page-numbers', 'protect', 'resize']
    },

    /* ── RESIZE & OPTIMIZE ─────────────────────────────────────────────── */
    {
      id: 'resize',
      title: 'Resize PDF',
      short: 'Change page size to A4, A3, Letter, Legal, or exact mm / in / pt.',
      category: 'resize',
      icon: 'resize',
      badge: 'Popular',
      badgeKind: 'popular',
      accept: '.pdf,application/pdf',
      acceptKind: 'pdf',
      multiple: false,
      keywords: 'resize scale dimensions paper size a4 a3 a5 letter legal custom mm cm inch',
      chains: ['compress', 'crop', 'page-numbers', 'watermark', 'protect']
    },
    {
      id: 'compress',
      title: 'Compress PDF',
      short: 'Shrink PDF by preset quality or exact target size (KB / MB).',
      category: 'resize',
      icon: 'compress',
      badge: 'Popular',
      badgeKind: 'popular',
      accept: '.pdf,application/pdf',
      acceptKind: 'pdf',
      multiple: false,
      keywords: 'reduce shrink optimize smaller file size mb kb target compress exact',
      chains: ['resize', 'watermark', 'protect']
    },
    {
      id: 'compress-image',
      title: 'Compress JPG / PNG',
      short: 'Compress JPG, PNG, or WebP images by quality or exact target KB / MB.',
      category: 'resize',
      icon: 'image',
      badge: 'KB / MB',
      badgeKind: 'popular',
      accept: 'image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp',
      acceptKind: 'image',
      multiple: true,
      keywords: 'compress jpg jpeg png webp image photo reduce shrink kb mb exact target size optimizer batch zip',
      chains: []
    },
    {
      id: 'crop',
      title: 'Crop PDF',
      short: 'Drag a live crop frame or set exact top, right, bottom, left margins.',
      category: 'resize',
      icon: 'crop',
      badge: 'Visual',
      accept: '.pdf,application/pdf',
      acceptKind: 'pdf',
      multiple: false,
      keywords: 'crop trim margins border cutout frame',
      chains: ['resize', 'compress', 'page-numbers']
    },
    {
      id: 'nup',
      title: 'Pages per Sheet (N-Up)',
      short: 'Lay out 2, 4, 6, or 9 pages neatly on one sheet for handouts.',
      category: 'resize',
      icon: 'nup',
      accept: '.pdf,application/pdf',
      acceptKind: 'pdf',
      multiple: false,
      keywords: 'nup n-up multiple pages per sheet grid handout booklet print 2up 4up',
      chains: ['compress', 'page-numbers', 'watermark']
    },

    /* ── EDIT & MARKUP ─────────────────────────────────────────────────── */
    {
      id: 'watermark',
      title: 'Watermark PDF',
      short: 'Stamp text or logo watermarks with live preview and tiled pattern.',
      category: 'edit',
      icon: 'watermark',
      badge: 'Live',
      accept: '.pdf,application/pdf',
      acceptKind: 'pdf',
      multiple: false,
      keywords: 'watermark stamp draft confidential logo overlay opacity tiled',
      chains: ['page-numbers', 'compress', 'protect']
    },
    {
      id: 'page-numbers',
      title: 'Add Page Numbers',
      short: 'Insert customizable page numbers, Roman numerals, or totals.',
      category: 'edit',
      icon: 'pageNumbers',
      accept: '.pdf,application/pdf',
      acceptKind: 'pdf',
      multiple: false,
      keywords: 'number paginate footer header page count roman index',
      chains: ['watermark', 'compress', 'protect']
    },
    {
      id: 'sign',
      title: 'Sign & Annotate',
      short: 'Draw or type signatures, add text, dates, highlights, and whiteout.',
      category: 'edit',
      icon: 'sign',
      badge: 'Interactive',
      accept: '.pdf,application/pdf',
      acceptKind: 'pdf',
      multiple: false,
      keywords: 'sign signature annotate edit draw text highlight whiteout date form fill',
      chains: ['compress', 'protect', 'watermark']
    },

    /* ── SECURITY & INFO ───────────────────────────────────────────────── */
    {
      id: 'protect',
      title: 'Protect PDF',
      short: 'Encrypt PDFs with a password and print / copy / edit permissions.',
      category: 'security',
      icon: 'lock',
      badge: 'AES/RC4',
      accept: '.pdf,application/pdf',
      acceptKind: 'pdf',
      multiple: false,
      keywords: 'lock encrypt password secure permissions protect privacy',
      chains: []
    },
    {
      id: 'unlock',
      title: 'Unlock PDF',
      short: 'Remove password protection from PDFs you know the password for.',
      category: 'security',
      icon: 'unlock',
      accept: '.pdf,application/pdf',
      acceptKind: 'pdf',
      multiple: false,
      keywords: 'decrypt unlock remove password open',
      chains: ['merge', 'split', 'resize', 'compress']
    },
    {
      id: 'metadata',
      title: 'Metadata & Inspector',
      short: 'Inspect exact page dimensions, stats, and edit or strip metadata.',
      category: 'security',
      icon: 'info',
      accept: '.pdf,application/pdf',
      acceptKind: 'pdf',
      multiple: false,
      keywords: 'metadata properties title author subject keywords info inspect strip clean',
      chains: ['resize', 'compress', 'protect']
    }
  ];

  function getById(id) {
    return TOOLS.find(t => t.id === id) || null;
  }

  function getByCategory(catId) {
    if (!catId || catId === 'all') return TOOLS;
    return TOOLS.filter(t => t.category === catId);
  }

  function search(query) {
    const q = (query || '').trim().toLowerCase();
    if (!q) return TOOLS;
    const words = q.split(/\s+/).filter(Boolean);
    return TOOLS.filter(t => {
      const hay = `${t.title} ${t.short} ${t.category} ${t.keywords}`.toLowerCase();
      return words.every(w => hay.includes(w));
    });
  }

  function recommendForFile(file) {
    const name = (file.name || '').toLowerCase();
    const type = (file.type || '').toLowerCase();
    if (type.startsWith('image/') || /\.(jpe?g|png|webp)$/.test(name)) {
      return ['compress-image', 'jpg-to-pdf'];
    }
    if (name.endsWith('.docx')) {
      return ['word-to-pdf'];
    }
    if (name.endsWith('.txt') || name.endsWith('.md')) {
      return ['text-to-pdf'];
    }
    return ['merge', 'split', 'resize', 'pdf-to-jpg', 'pdf-to-word', 'pdf-to-excel', 'compress'];
  }

  return { CATEGORIES, TOOLS, getById, getByCategory, search, recommendForFile };
})();
