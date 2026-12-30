/* VDS & CO — Application Router, Hub View, Workspace Controller & All 23 Tools */
(function () {
  const I = window.Icons;
  const U = window.Utils;
  const R = window.ToolsRegistry;
  let PR = window.PdfRenderer;
  let PE = window.PdfEngines;

  // ── On-Demand Engine & Vendor Loader (keeps initial hub < 180 KB) ─────────
  const _scriptPromises = new Map();
  const CORE_ENGINE_SCRIPTS = [
    'vendor/pdf.min.js',
    'js/pdf-renderer.js',
    'vendor/cantoo-pdf-lib.min.js',
    'js/pdf-engines.js'
  ];
  const EXTRA_TOOL_DEPS = {
    split: ['vendor/jszip.min.js'],
    'pdf-to-jpg': ['vendor/jszip.min.js'],
    'jpg-to-pdf': ['vendor/jszip.min.js'],
    'compress-image': ['vendor/jszip.min.js'],
    'pdf-to-excel': ['vendor/jszip.min.js'],
    'pdf-to-word': ['vendor/docx.umd.js'],
    'word-to-pdf': ['vendor/mammoth.browser.min.js', 'vendor/html2canvas.min.js'],
    crop: ['js/crop-editor.js'],
    sign: ['js/sign-editor.js']
  };

  function getToolScripts(toolId) {
    const extra = EXTRA_TOOL_DEPS[toolId] || [];
    if (toolId === 'compress-image' || toolId === 'text-to-pdf' || toolId === 'jpg-to-pdf' || toolId === 'word-to-pdf') {
      return ['vendor/cantoo-pdf-lib.min.js', 'js/pdf-engines.js', ...extra];
    }
    return [...CORE_ENGINE_SCRIPTS, ...extra];
  }

  function loadScriptOnce(src) {
    if (_scriptPromises.has(src)) return _scriptPromises.get(src);
    const p = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.async = false;
      s.onload = () => resolve();
      s.onerror = () => {
        _scriptPromises.delete(src);
        reject(new Error(`Failed to load ${src}`));
      };
      document.head.appendChild(s);
    });
    _scriptPromises.set(src, p);
    return p;
  }

  async function ensureToolDeps(toolId) {
    const list = getToolScripts(toolId);
    let noticeTimer = null;
    const allDone = Promise.all(list.map(loadScriptOnce)).then(() => {
      PR = window.PdfRenderer;
      PE = window.PdfEngines;
    });
    // Only show a gentle loading notice if scripts aren't already cached
    noticeTimer = setTimeout(() => {
      U.toast('Loading PDF engine...', 'info', 2500);
    }, 220);
    try {
      await allDone;
    } finally {
      clearTimeout(noticeTimer);
    }
  }

  function scheduleCoreWarmup() {
    if (navigator.connection && navigator.connection.saveData) return;
    const kick = () => {
      CORE_ENGINE_SCRIPTS.forEach(src => {
        loadScriptOnce(src).then(() => {
          PR = window.PdfRenderer;
          PE = window.PdfEngines;
        }).catch(() => {});
      });
    };
    if (typeof requestIdleCallback === 'function') {
      requestIdleCallback(kick, { timeout: 2000 });
    } else {
      setTimeout(kick, 900);
    }
  }

  const appRoot = document.getElementById('app-root');

  // ── Persistent App State ──────────────────────────────────────────────────
  const state = {
    theme: localStorage.getItem('vdsco_theme') || localStorage.getItem('foliopdf_theme') || 'light',
    activeCat: 'all',
    searchQuery: '',
    smartFiles: null, // Files dropped on home screen
    pendingChain: null, // { bytes, filename } passed between tools in memory
    currentToolId: null,
    ws: null // active workspace state
  };

  function applyTheme(theme) {
    state.theme = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', state.theme);
    localStorage.setItem('vdsco_theme', state.theme);
    const btn = document.getElementById('theme-toggle');
    if (btn) btn.innerHTML = I(state.theme === 'dark' ? 'sun' : 'moon');
  }

  // ── Default Per-Tool Workspace Options ────────────────────────────────────
  function defaultOptions(toolId) {
    switch (toolId) {
      case 'merge':
        return { normalizeSize: 'none', marginMm: 0, filename: 'merged.pdf' };
      case 'split':
        return { mode: 'ranges', ranges: '1-1', mergeRanges: false, everyN: 1 };
      case 'rotate':
        return {};
      case 'delete-pages':
        return { rangeInput: '' };
      case 'pdf-to-jpg':
        return { format: 'jpeg', dpi: 150, quality: 88, scope: 'all', range: '', transparent: false, background: '#ffffff' };
      case 'jpg-to-pdf':
        return { pageSize: 'a4', orientation: 'auto', margin: 10, marginUnit: 'mm', fitMode: 'contain', background: '#ffffff', quality: 90, outputMode: 'single', customW: 210, customH: 297, unit: 'mm', filename: 'images.pdf' };
      case 'pdf-to-word':
        return { mode: 'editable', scope: 'all', range: '', dpi: 150, pageBreaks: true };
      case 'pdf-to-excel':
        return { format: 'xlsx', mode: 'smart', sheetMode: 'perPage', scope: 'all', range: '', parseNumbers: true };
      case 'word-to-pdf':
        return { pageSize: 'a4', orientation: 'portrait', marginMm: 16, fontSize: 13 };
      case 'pdf-to-text':
        return { format: 'txt', scope: 'all', range: '', pageHeaders: true };
      case 'text-to-pdf':
        return { text: '', pageSize: 'a4', orientation: 'portrait', marginMm: 18, fontFamily: 'helvetica', fontSize: 11.5, lineHeight: 1.48, color: '#18181b', parseMarkdown: true, pageNumbers: true, filename: 'document.pdf' };
      case 'resize':
        return { pageSize: 'a4', customW: 210, customH: 297, unit: 'mm', orientation: 'auto', fitMode: 'contain', margin: 0, marginUnit: 'mm', background: '#ffffff', scope: 'all', range: '' };
      case 'compress':
        return { mode: 'target', targetSize: 500, targetUnit: 'KB', stripMetadata: true };
      case 'compress-image':
        return { mode: 'target', targetSize: 100, targetUnit: 'KB', format: 'original', quality: 75, maxWidth: 0, allowPngFallback: true };
      case 'crop':
        return { scope: 'all', range: '', unit: 'mm', top: 0, right: 0, bottom: 0, left: 0 };
      case 'nup':
        return { perSheet: 4, pageSize: 'a4', orientation: 'auto', marginMm: 10, gapMm: 5, drawBorders: true };
      case 'watermark':
        return { type: 'text', text: 'CONFIDENTIAL', fontSize: 46, color: '#dc3f34', opacity: 24, rotation: -35, position: 'mc', scope: 'all', range: '', imageBytes: null, imageType: 'png', imageUrl: null, imageScale: 35 };
      case 'page-numbers':
        return { format: 'pageOf', template: 'Page {n} of {total}', position: 'bc', fontFamily: 'helvetica', fontSize: 10.5, bold: false, color: '#3f3f46', marginMm: 10, startNum: 1, skipFirst: false };
      case 'protect':
        return { userPassword: '', ownerPassword: '', allowPrint: true, allowCopy: false, allowModify: false, allowAnnotate: false };
      case 'unlock':
        return { password: '' };
      case 'metadata':
        return { title: '', author: '', subject: '', keywords: '', creator: '', producer: '' };
      default:
        return {};
    }
  }

  function createWs(toolId) {
    return {
      toolId,
      files: [],          // for multi-pdf merge: [{ id, name, size, bytes, pageCount, thumb }]
      images: [],         // for jpg-to-pdf: [{ id, file, name, size, dataUrl, width, height, rotation }]
      singleFile: null,   // { name, size, bytes, file }
      pdfJsDoc: null,
      pageCount: 0,
      pageSizes: [],      // [{ widthPt, heightPt, rotation }]
      pageThumbs: {},     // pageNum -> dataUrl
      thumbQueueToken: 0,
      pageDescriptors: [],// for organize: [{ id, srcPage, rotation, isBlank }]
      rotations: {},      // for rotate: { pageNum: deltaDeg }
      selectedPages: new Set(),
      deleteSet: new Set(),
      previewPage: 1,
      previewRender: null,// { dataUrl, widthPt, heightPt }
      annotations: [],    // for sign
      selectedAnnotId: null,
      metaInfo: null,     // for metadata inspector
      extractedText: '',  // for pdf-to-text
      docxFile: null,
      opts: defaultOptions(toolId),
      busy: false,
      progress: 0,
      progressLabel: '',
      result: null,
      error: null
    };
  }

  // ── Router ────────────────────────────────────────────────────────────────
  const IS_FILE = location.protocol === 'file:';
  const BASE_PATH = '/pdf';

  function getRouteToolId() {
    const hashRaw = (location.hash || '').replace(/^#\/?/, '').trim();
    if (hashRaw) return hashRaw;
    if (IS_FILE) return '';

    const clean = location.pathname.replace(/\/+$/, '');
    if (!clean || clean === BASE_PATH || clean === `${BASE_PATH}/index.html`) return '';
    if (clean.startsWith(`${BASE_PATH}/`)) {
      const seg = clean.slice(BASE_PATH.length + 1);
      return seg === 'index.html' ? '' : seg;
    }
    return '';
  }

  function navigate(target) {
    const toolId = (target || '').replace(/^#?\/?/, '').trim();
    if (IS_FILE) {
      const hash = toolId ? `#/${toolId}` : '#/';
      if (location.hash !== hash) location.hash = hash;
      else handleRoute();
      return;
    }
    const nextPath = toolId ? `${BASE_PATH}/${toolId}` : BASE_PATH;
    if (location.pathname.replace(/\/+$/, '') !== nextPath || location.hash) {
      history.pushState(null, '', nextPath);
    }
    handleRoute();
  }

  function updateSeoMeta(tool) {
    const title = tool
      ? `${tool.title} Online Free — VDSPDF | VDS Tools`
      : 'VDSPDF | 23 Free Private Online PDF & Image Tools — VDS Tools';
    const desc = tool
      ? `${tool.short} 100% private in your browser on VDSPDF — zero uploads, zero watermarks.`
      : 'VDSPDF — 23 private PDF & image tools in your browser. Merge, split, compress to exact KB/MB, convert PDF to Excel/Word & sign with zero uploads.';
    const url = tool ? `https://vdstools.vercel.app/pdf/${tool.id}` : 'https://vdstools.vercel.app/pdf';

    document.title = title;
    const setMeta = (id, attr, val) => { const el = document.getElementById(id); if (el) el.setAttribute(attr, val); };
    setMeta('meta-description', 'content', desc);
    setMeta('canonical-link', 'href', url);
    setMeta('og-title', 'content', title);
    setMeta('og-desc', 'content', desc);
    setMeta('og-url', 'content', url);
    setMeta('tw-title', 'content', title);
    setMeta('tw-desc', 'content', desc);
  }

  function handleRoute() {
    const raw = getRouteToolId();
    if (!raw) {
      if (!IS_FILE && (location.hash || location.pathname !== BASE_PATH)) {
        history.replaceState(null, '', BASE_PATH);
      }
      state.currentToolId = null;
      state.ws = null;
      updateSeoMeta(null);
      syncHeaderNav();
      renderHub();
      window.scrollTo({ top: 0 });
      return;
    }
    const tool = R.getById(raw);
    if (!tool) {
      navigate('#/');
      return;
    }
    if (!IS_FILE && (location.hash || location.pathname.replace(/\/+$/, '') !== `${BASE_PATH}/${tool.id}`)) {
      history.replaceState(null, '', `${BASE_PATH}/${tool.id}`);
    }
    state.currentToolId = tool.id;
    state.ws = createWs(tool.id);
    updateSeoMeta(tool);
    syncHeaderNav();
    renderWorkspace();
    window.scrollTo({ top: 0 });
    // Preload this tool's engine immediately while user picks/drops their file
    ensureToolDeps(tool.id).catch(() => {});

    // Consume pending chained output or smart-dropped home files
    if (state.pendingChain) {
      const { bytes, filename } = state.pendingChain;
      state.pendingChain = null;
      const f = new File([bytes], filename, { type: 'application/pdf' });
      ingestFiles([f]);
    } else if (state.smartFiles && state.smartFiles.length) {
      const files = state.smartFiles;
      state.smartFiles = null;
      ingestFiles(files);
    }
  }

  function syncHeaderNav() {
    document.querySelectorAll('#top-nav .nav-link').forEach(btn => {
      const isHome = !state.currentToolId;
      btn.classList.toggle('active', isHome && btn.dataset.cat === state.activeCat);
    });
  }

  // ── Landing / Tool Hub View ───────────────────────────────────────────────
  function renderHub() {
    const q = state.searchQuery.trim();
    const filtered = q
      ? R.search(q)
      : R.getByCategory(state.activeCat);

    const recommendedIds = state.smartFiles && state.smartFiles.length
      ? new Set(R.recommendForFile(state.smartFiles[0]))
      : new Set();

    const groupsHtml = (() => {
      if (!filtered.length) {
        return `
          <div class="empty-search">
            <h3>No matching tools</h3>
            <p>Try searching for "merge", "resize", "jpg", "word", "compress", or "sign".</p>
            <button class="btn btn-secondary" id="reset-search-btn">Clear Search</button>
          </div>
        `;
      }
      if (state.activeCat !== 'all' || q) {
        return `<div class="tools-grid">${filtered.map(t => toolCardHtml(t, recommendedIds.has(t.id))).join('')}</div>`;
      }
      return R.CATEGORIES.filter(c => c.id !== 'all').map(cat => {
        const items = filtered.filter(t => t.category === cat.id);
        return `
          <section class="tools-section-group">
            <h2 class="group-heading">
              <span class="swatch" style="background:${cat.color}"></span>
              ${cat.label}
            </h2>
            <div class="tools-grid">
              ${items.map(t => toolCardHtml(t, recommendedIds.has(t.id))).join('')}
            </div>
          </section>
        `;
      }).join('');
    })();

    const smartBanner = state.smartFiles && state.smartFiles.length ? `
      <div class="smart-file-banner">
        <div class="smart-file-info">
          <div class="smart-file-badge">${escapeExt(state.smartFiles[0].name)}</div>
          <div class="smart-file-meta">
            <div class="name">${U.escapeHtml(state.smartFiles.length === 1 ? state.smartFiles[0].name : `${state.smartFiles.length} files ready`)}</div>
            <div class="sub">${U.formatBytes(state.smartFiles.reduce((s, f) => s + f.size, 0))} · Pick a highlighted tool below to open immediately</div>
          </div>
        </div>
        <div class="smart-file-actions">
          <button class="btn btn-ghost btn-sm" id="clear-smart-file">Remove</button>
        </div>
      </div>
    ` : '';

    appRoot.innerHTML = `
      <section class="hero">
        <div class="hero-eyebrow">${I('shield')} Private browser-based PDF suite · ${R.TOOLS.length} tools</div>
        <h1>Every PDF tool you need,<br>in <em>one clean workspace.</em></h1>
        <p class="hero-subtitle">
          Merge, split, resize, compress, crop, sign, convert PDF to JPG or Word, and turn images into PDFs — fast, exact, and completely private.
        </p>
        <div class="hero-controls">
          <div class="hero-search">
            ${I('search', 'search-icon')}
            <input id="hub-search" type="text" autocomplete="off" value="${U.escapeHtml(state.searchQuery)}" placeholder="Search tools — merge, resize, split, PDF to Word, JPG to PDF...">
            <button class="clear-btn" id="hub-search-clear" aria-label="Clear search" ${q ? '' : 'hidden'}>${I('x')}</button>
          </div>
          <div class="quick-drop-bar" id="hub-drop-bar" tabindex="0" role="button">
            ${I('upload')}
            <span><strong>Drop any PDF, JPG, PNG, or DOCX</strong> here to jump straight to the right tool</span>
          </div>
        </div>
      </section>

      ${smartBanner}

      <div class="filter-bar">
        <div class="category-pills" role="tablist">
          ${R.CATEGORIES.map(c => {
            const count = R.getByCategory(c.id).length;
            return `
              <button class="cat-pill ${state.activeCat === c.id && !q ? 'active' : ''}" data-cat="${c.id}">
                ${c.label} <span class="count">${count}</span>
              </button>
            `;
          }).join('')}
        </div>
        <div class="tool-count-label">${filtered.length} tool${filtered.length === 1 ? '' : 's'}</div>
      </div>

      <div id="hub-grid-host">${groupsHtml}</div>

      <section class="trust-strip" aria-label="Privacy and quality guarantees">
        <div class="trust-item">
          <div class="trust-icon">${I('shield')}</div>
          <div>
            <h4>100% On-Device Privacy</h4>
            <p>Your documents are processed purely inside your browser memory. Zero files are ever uploaded.</p>
          </div>
        </div>
        <div class="trust-item">
          <div class="trust-icon">${I('zap')}</div>
          <div>
            <h4>Vector-Exact Precision</h4>
            <p>Resize, merge, split, rotate, crop, and watermark preserve crisp vector text and exact mm/in dimensions.</p>
          </div>
        </div>
        <div class="trust-item">
          <div class="trust-icon">${I('wifiOff')}</div>
          <div>
            <h4>Works Offline, No Watermarks</h4>
            <p>All PDF engines are bundled locally. Clean downloads, zero sign-ups, and one-click tool chaining.</p>
          </div>
        </div>
      </section>
    `;

    // Bind Hub Events
    const searchEl = document.getElementById('hub-search');
    const clearBtn = document.getElementById('hub-search-clear');
    const updateHubResults = () => {
      const q = state.searchQuery.trim();
      const nextFiltered = q ? R.search(q) : R.getByCategory(state.activeCat);
      const recIds = state.smartFiles && state.smartFiles.length
        ? new Set(R.recommendForFile(state.smartFiles[0]))
        : new Set();

      const host = document.getElementById('hub-grid-host');
      const countLbl = appRoot.querySelector('.tool-count-label');
      if (clearBtn) clearBtn.hidden = !q;
      if (countLbl) countLbl.textContent = `${nextFiltered.length} tool${nextFiltered.length === 1 ? '' : 's'}`;
      appRoot.querySelectorAll('.cat-pill').forEach(p => {
        p.classList.toggle('active', state.activeCat === p.dataset.cat && !q);
      });
      if (!host) return;
      if (!nextFiltered.length) {
        host.innerHTML = `
          <div class="empty-search">
            <h3>No matching tools</h3>
            <p>Try searching for "merge", "resize", "jpg", "word", "compress", or "sign".</p>
            <button class="btn btn-secondary" id="reset-search-btn">Clear Search</button>
          </div>`;
        const rb = document.getElementById('reset-search-btn');
        if (rb) rb.onclick = () => { state.searchQuery = ''; state.activeCat = 'all'; searchEl.value = ''; updateHubResults(); };
      } else if (state.activeCat !== 'all' || q) {
        host.innerHTML = `<div class="tools-grid">${nextFiltered.map(t => toolCardHtml(t, recIds.has(t.id))).join('')}</div>`;
      } else {
        host.innerHTML = R.CATEGORIES.filter(c => c.id !== 'all').map(cat => {
          const items = nextFiltered.filter(t => t.category === cat.id);
          return `
            <section class="tools-section-group">
              <h2 class="group-heading"><span class="swatch" style="background:${cat.color}"></span>${cat.label}</h2>
              <div class="tools-grid">${items.map(t => toolCardHtml(t, recIds.has(t.id))).join('')}</div>
            </section>`;
        }).join('');
      }
      host.querySelectorAll('.tool-card').forEach(card => {
        card.onclick = () => navigate(`#/${card.dataset.tool}`);
      });
    };
    searchEl.addEventListener('input', (e) => {
      state.searchQuery = e.target.value;
      updateHubResults();
    });
    if (clearBtn) clearBtn.onclick = () => { state.searchQuery = ''; searchEl.value = ''; searchEl.focus(); updateHubResults(); };
    const resetBtn = document.getElementById('reset-search-btn');
    if (resetBtn) resetBtn.onclick = () => { state.searchQuery = ''; state.activeCat = 'all'; renderHub(); };

    appRoot.querySelectorAll('.cat-pill').forEach(btn => {
      btn.onclick = () => {
        state.activeCat = btn.dataset.cat;
        state.searchQuery = '';
        syncHeaderNav();
        renderHub();
      };
    });

    appRoot.querySelectorAll('.tool-card').forEach(card => {
      card.onclick = () => navigate(`#/${card.dataset.tool}`);
    });

    const clearSmart = document.getElementById('clear-smart-file');
    if (clearSmart) clearSmart.onclick = () => { state.smartFiles = null; renderHub(); };

    // Smart Home Drop Bar
    const dropBar = document.getElementById('hub-drop-bar');
    const homeInput = document.getElementById('home-file-input');
    dropBar.onclick = () => homeInput.click();
    dropBar.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); homeInput.click(); } };
    bindDropZone(dropBar, (files) => handleSmartHomeDrop(files));
  }

  function handleSmartHomeDrop(files) {
    if (!files || !files.length) return;
    state.smartFiles = Array.from(files);
    const recs = R.recommendForFile(state.smartFiles[0]);
    if (recs.length === 1) {
      navigate(`#/${recs[0]}`);
      return;
    }
    state.activeCat = 'all';
    state.searchQuery = '';
    renderHub();
    U.toast(`Loaded ${state.smartFiles.length} file${state.smartFiles.length > 1 ? 's' : ''}. Choose a highlighted tool.`, 'success');
  }

  function escapeExt(name) {
    const ext = (name.split('.').pop() || 'FILE').toUpperCase().slice(0, 4);
    return U.escapeHtml(ext);
  }

  function toolCardHtml(t, recommended) {
    const badge = t.badge
      ? `<span class="tool-badge ${t.badgeKind === 'popular' ? 'popular' : ''}">${t.badge}</span>`
      : '';
    return `
      <button class="tool-card ${recommended ? 'recommended' : ''}" data-tool="${t.id}">
        <div class="tool-card-top">
          <div class="tool-icon cat-${t.category}">${I(t.icon)}</div>
          ${recommended ? `<span class="tool-badge popular">Suggested</span>` : badge}
        </div>
        <h3>${U.escapeHtml(t.title)}</h3>
        <p>${U.escapeHtml(t.short)}</p>
        ${I('arrowRight', 'tool-card-arrow')}
      </button>
    `;
  }

  // ── Drag & Drop Helper ────────────────────────────────────────────────────
  function bindDropZone(el, onFiles) {
    ['dragenter', 'dragover'].forEach(evt => {
      el.addEventListener(evt, (e) => {
        e.preventDefault();
        e.stopPropagation();
        el.classList.add('drag-over');
      });
    });
    ['dragleave', 'drop'].forEach(evt => {
      el.addEventListener(evt, (e) => {
        e.preventDefault();
        e.stopPropagation();
        el.classList.remove('drag-over');
      });
    });
    el.addEventListener('drop', (e) => {
      const files = e.dataTransfer && e.dataTransfer.files;
      if (files && files.length) onFiles(Array.from(files));
    });
  }

  // ── File Ingestion per Tool ───────────────────────────────────────────────
  async function ingestFiles(fileList) {
    const ws = state.ws;
    const tool = R.getById(ws.toolId);
    if (!ws || !tool) return;
    ws.error = null;
    ws.result = null;

    const files = Array.from(fileList);
    if (!files.length) return;

    try {
      await ensureToolDeps(tool.id);
      if (tool.id === 'merge') {
        const pdfs = files.filter(f => /\.pdf$/i.test(f.name) || f.type === 'application/pdf');
        if (!pdfs.length) throw new Error('Please choose PDF files to merge.');
        for (const f of pdfs) {
          const bytes = await U.readFileAsUint8(f);
          let pageCount = 0;
          let thumb = null;
          try {
            const doc = await PR.openDocument(bytes);
            pageCount = doc.numPages;
            thumb = await PR.renderPageToDataUrl(doc, 1, { maxWidth: 140, quality: 0.72 });
            await doc.destroy();
          } catch (e) {
            throw new Error(`"${f.name}": ${U.friendlyPdfError(e)}`);
          }
          ws.files.push({ id: U.uid('pdf'), name: f.name, size: f.size, bytes, pageCount, thumb });
        }
        renderWorkspace();
        return;
      }

      if (tool.id === 'jpg-to-pdf' || tool.id === 'compress-image') {
        const imgs = files.filter(f => f.type.startsWith('image/') || /\.(jpe?g|png|webp)$/i.test(f.name));
        if (!imgs.length) throw new Error('Please choose JPG, PNG, or WebP images.');
        for (const f of imgs) {
          const dataUrl = await U.readFileAsDataUrl(f);
          const imgEl = await U.loadImage(dataUrl);
          ws.images.push({
            id: U.uid('img'),
            file: f,
            name: f.name,
            size: f.size,
            dataUrl,
            width: imgEl.naturalWidth,
            height: imgEl.naturalHeight,
            rotation: 0
          });
        }
        renderWorkspace();
        return;
      }

      if (tool.id === 'word-to-pdf') {
        const f = files[0];
        if (!/\.docx$/i.test(f.name)) throw new Error('Please select a .docx Microsoft Word file.');
        ws.docxFile = f;
        ws.singleFile = { name: f.name, size: f.size, file: f };
        renderWorkspace();
        return;
      }

      if (tool.id === 'text-to-pdf') {
        const f = files[0];
        const text = await f.text();
        ws.opts.text = text;
        ws.opts.filename = `${U.stripExt(f.name)}.pdf`;
        renderWorkspace();
        return;
      }

      // Single PDF tools
      const f = files[0];
      if (!/\.pdf$/i.test(f.name) && f.type !== 'application/pdf') {
        throw new Error('Please choose a valid PDF file.');
      }
      const bytes = await U.readFileAsUint8(f);
      ws.singleFile = { name: f.name, size: f.size, bytes, file: f };
      ws.pageThumbs = {};
      ws.thumbQueueToken++;
      ws.rotations = {};
      ws.selectedPages = new Set();
      ws.deleteSet = new Set();
      ws.annotations = [];
      ws.selectedAnnotId = null;
      ws.previewPage = 1;
      ws.extractedText = '';

      if (tool.id === 'unlock') {
        ws.pdfJsDoc = null;
        ws.pageCount = 0;
        renderWorkspace();
        return;
      }

      if (tool.id === 'metadata') {
        ws.metaInfo = await PE.inspectPdf(bytes);
        ws.pageCount = ws.metaInfo.pageCount;
        Object.assign(ws.opts, {
          title: ws.metaInfo.title,
          author: ws.metaInfo.author,
          subject: ws.metaInfo.subject,
          keywords: ws.metaInfo.keywords,
          creator: ws.metaInfo.creator,
          producer: ws.metaInfo.producer
        });
        try {
          ws.pdfJsDoc = await PR.openDocument(bytes);
        } catch (_) {
          ws.pdfJsDoc = null;
        }
        renderWorkspace();
        return;
      }

      const pdfJsDoc = await PR.openDocument(bytes);
      ws.pdfJsDoc = pdfJsDoc;
      ws.pageCount = pdfJsDoc.numPages;
      ws.pageSizes = [];
      for (let i = 1; i <= ws.pageCount; i++) {
        const pg = await pdfJsDoc.getPage(i);
        const vp = pg.getViewport({ scale: 1 });
        ws.pageSizes.push({ widthPt: vp.width, heightPt: vp.height, rotation: pg.rotate || 0 });
      }
      ws.pageDescriptors = Array.from({ length: ws.pageCount }, (_, i) => ({
        id: U.uid('pg'),
        srcPage: i + 1,
        rotation: 0,
        isBlank: false
      }));

      if (tool.id === 'split') {
        ws.opts.ranges = `1-${Math.max(1, Math.ceil(ws.pageCount / 2))}, ${Math.min(ws.pageCount, Math.ceil(ws.pageCount / 2) + 1)}-${ws.pageCount}`;
        if (ws.pageCount === 1) ws.opts.ranges = '1';
      }

      renderWorkspace();
      // Start lazy thumbnails for grid tools
      if (['split', 'organize', 'rotate', 'delete-pages', 'pdf-to-jpg'].includes(tool.id)) {
        loadThumbsAsync(ws);
      }
    } catch (err) {
      ws.error = U.friendlyPdfError(err);
      U.toast(ws.error, 'error', 4600);
      renderWorkspace();
    }
  }

  async function loadThumbsAsync(ws) {
    const token = ws.thumbQueueToken;
    const doc = ws.pdfJsDoc;
    if (!doc) return;
    for (let p = 1; p <= ws.pageCount; p++) {
      if (state.ws !== ws || ws.thumbQueueToken !== token) return;
      if (ws.pageThumbs[p]) continue;
      try {
        const url = await PR.renderPageToDataUrl(doc, p, { maxWidth: 260, quality: 0.72 });
        if (state.ws !== ws || ws.thumbQueueToken !== token) return;
        ws.pageThumbs[p] = url;
        document.querySelectorAll(`[data-thumb-page="${p}"]`).forEach(slot => {
          slot.innerHTML = `<img src="${url}" alt="Page ${p}" draggable="false">`;
        });
      } catch (_) {}
      if (p % 3 === 0) await new Promise(r => setTimeout(r, 0));
    }
  }

  // ── Workspace Shell Renderer ──────────────────────────────────────────────
  function renderWorkspace() {
    const ws = state.ws;
    const tool = R.getById(ws.toolId);
    const cat = R.CATEGORIES.find(c => c.id === tool.category);

    const hasContent = (
      (tool.id === 'merge' && ws.files.length > 0) ||
      ((tool.id === 'jpg-to-pdf' || tool.id === 'compress-image') && ws.images.length > 0) ||
      tool.id === 'text-to-pdf' ||
      !!ws.singleFile
    );

    const switcherOpts = R.TOOLS.map(t =>
      `<option value="${t.id}" ${t.id === tool.id ? 'selected' : ''}>${U.escapeHtml(t.title)}</option>`
    ).join('');

    appRoot.innerHTML = `
      <div class="ws-topbar">
        <div class="ws-heading">
          <button class="ws-back" id="ws-back-btn" title="Back to all tools" aria-label="Back to all tools">${I('arrowLeft')}</button>
          <div class="tool-icon cat-${tool.category}">${I(tool.icon)}</div>
          <div class="ws-title-group">
            <div class="ws-breadcrumb">All Tools / ${cat ? cat.label : ''}</div>
            <div class="ws-title-row"><h1>${U.escapeHtml(tool.title)}</h1></div>
            <p class="ws-subtitle">${U.escapeHtml(tool.short)}</p>
          </div>
        </div>
        <div class="ws-actions">
          <select class="tool-switcher" id="tool-switcher" aria-label="Switch PDF tool">${switcherOpts}</select>
        </div>
      </div>

      ${ws.error ? `<div class="callout danger" id="ws-error-banner" style="margin-bottom:16px">${U.escapeHtml(ws.error)}</div>` : ''}

      <div class="ws-grid ${!hasContent ? 'single-col' : ''}">
        <div class="ws-stage" id="ws-stage"></div>
        ${hasContent ? `<aside class="ws-inspector" id="ws-inspector"></aside>` : ''}
      </div>

      <div id="ws-result-host"></div>
      <input type="file" id="ws-file-input" hidden ${tool.multiple ? 'multiple' : ''} accept="${tool.accept}">
    `;

    document.getElementById('ws-back-btn').onclick = () => navigate('#/');
    document.getElementById('tool-switcher').onchange = (e) => navigate(`#/${e.target.value}`);

    const fileInput = document.getElementById('ws-file-input');
    fileInput.onchange = (e) => {
      if (e.target.files && e.target.files.length) {
        ingestFiles(e.target.files);
        e.target.value = '';
      }
    };

    const stage = document.getElementById('ws-stage');
    if (!hasContent) {
      renderDropzone(stage, tool, fileInput);
    } else {
      renderStageContent(stage, tool, ws, fileInput);
      const inspector = document.getElementById('ws-inspector');
      if (inspector) renderInspector(inspector, tool, ws, fileInput);
    }

    if (ws.result) renderResultPanel(document.getElementById('ws-result-host'), tool, ws);
  }

  function renderDropzone(stage, tool, fileInput) {
    const labelMap = {
      pdf: tool.multiple ? 'Select PDF files' : 'Select PDF file',
      image: 'Select JPG, PNG, or WebP images',
      docx: 'Select Word (.docx) file',
      text: 'Select Text or Markdown file'
    };
    stage.innerHTML = `
      <div class="dropzone" id="ws-dropzone">
        <div class="dropzone-icon">${I(tool.icon)}</div>
        <h2>Drop your ${tool.multiple ? 'files' : 'file'} here</h2>
        <p>${U.escapeHtml(tool.short)}</p>
        <button class="btn btn-primary btn-lg" id="dz-pick-btn">${I('upload')} ${labelMap[tool.acceptKind] || 'Select file'}</button>
        <div class="dropzone-meta">${I('shield')} Processed 100% locally in your browser</div>
      </div>
    `;
    const dz = document.getElementById('ws-dropzone');
    document.getElementById('dz-pick-btn').onclick = (e) => { e.stopPropagation(); fileInput.click(); };
    dz.onclick = () => fileInput.click();
    bindDropZone(dz, ingestFiles);
  }

  // ── Stage Renderers ───────────────────────────────────────────────────────
  function renderStageContent(stage, tool, ws, fileInput) {
    if (tool.id === 'merge') return renderMergeStage(stage, ws, fileInput);
    if (tool.id === 'jpg-to-pdf' || tool.id === 'compress-image') return renderImagesStage(stage, ws, fileInput);
    if (tool.id === 'text-to-pdf') return renderTextToPdfStage(stage, ws, fileInput);
    if (tool.id === 'word-to-pdf') return renderWordStage(stage, ws, fileInput);
    if (tool.id === 'unlock') return renderUnlockStage(stage, ws, fileInput);
    if (tool.id === 'metadata') return renderMetadataStage(stage, ws, fileInput);
    if (tool.id === 'pdf-to-text') return renderPdfToTextStage(stage, ws, fileInput);
    if (['split', 'organize', 'rotate', 'delete-pages', 'pdf-to-jpg'].includes(tool.id)) {
      return renderThumbGridStage(stage, tool, ws, fileInput);
    }
    return renderLivePageStage(stage, tool, ws, fileInput);
  }

  function stageToolbarHtml(statsHtml, actionsHtml) {
    return `
      <div class="stage-toolbar">
        <div class="stage-stats">${statsHtml}</div>
        <div class="stage-toolbar-actions">${actionsHtml}</div>
      </div>
    `;
  }

  function orderToolbarHtml(prefix, count) {
    const dis = count < 2 ? ' disabled' : '';
    return `
      <button class="btn btn-ghost btn-sm" id="${prefix}-sort-az" title="Sort A to Z by filename"${dis}>A &rarr; Z</button>
      <button class="btn btn-ghost btn-sm" id="${prefix}-sort-za" title="Sort Z to A by filename"${dis}>Z &rarr; A</button>
      <button class="btn btn-ghost btn-sm" id="${prefix}-reverse" title="Reverse current order"${dis}>${I('arrowUpDown')} Reverse</button>
    `;
  }

  function bindOrderToolbar(prefix, arr, ws) {
    const cmp = (a, b) => (a.name || '').localeCompare(b.name || '', undefined, { numeric: true, sensitivity: 'base' });
    const apply = (fn) => {
      if (arr.length < 2) return;
      fn();
      ws.result = null;
      renderWorkspace();
    };
    const az = document.getElementById(`${prefix}-sort-az`);
    const za = document.getElementById(`${prefix}-sort-za`);
    const rev = document.getElementById(`${prefix}-reverse`);
    if (az) az.onclick = () => apply(() => arr.sort(cmp));
    if (za) za.onclick = () => apply(() => arr.sort((a, b) => cmp(b, a)));
    if (rev) rev.onclick = () => apply(() => arr.reverse());
  }

  function renderMergeStage(stage, ws, fileInput) {
    const totalPages = ws.files.reduce((s, f) => s + f.pageCount, 0);
    const totalSize = ws.files.reduce((s, f) => s + f.size, 0);
    stage.innerHTML = `
      ${stageToolbarHtml(
        `<strong>${ws.files.length} PDF${ws.files.length > 1 ? 's' : ''}</strong> · ${totalPages} pages · ${U.formatBytes(totalSize)}`,
        `${orderToolbarHtml('merge', ws.files.length)}
         <button class="btn btn-secondary btn-sm" id="add-more-btn">${I('plus')} Add PDFs</button>
         <button class="btn btn-ghost btn-sm" id="clear-all-btn">${I('trash')} Clear</button>`
      )}
      <p class="field-hint" style="margin:-6px 0 12px">Drag rows by the handle, use arrows, or sort A &rarr; Z / Reverse above to set the merge order.</p>
      <div class="file-list" id="merge-list">
        ${ws.files.map((f, idx) => `
          <div class="file-row" draggable="true" data-idx="${idx}">
            <div class="drag-handle" title="Drag to reorder">${I('grip')}</div>
            <div class="file-thumb-sm">${f.thumb ? `<img src="${f.thumb}" alt="">` : I('fileBlank')}</div>
            <div class="file-row-info">
              <div class="file-row-name">${U.escapeHtml(f.name)}</div>
              <div class="file-row-meta">
                <span>${f.pageCount} page${f.pageCount === 1 ? '' : 's'}</span>
                <span>·</span>
                <span>${U.formatBytes(f.size)}</span>
              </div>
            </div>
            <div class="file-row-actions">
              <button class="icon-btn" style="width:30px;height:30px" data-move-up="${idx}" ${idx === 0 ? 'disabled' : ''} title="Move up">${I('arrowUp')}</button>
              <button class="icon-btn" style="width:30px;height:30px" data-move-down="${idx}" ${idx === ws.files.length - 1 ? 'disabled' : ''} title="Move down">${I('arrowDown')}</button>
              <button class="icon-btn" style="width:30px;height:30px;color:var(--danger)" data-remove="${idx}" title="Remove">${I('trash')}</button>
            </div>
          </div>
        `).join('')}
      </div>
    `;
    bindOrderToolbar('merge', ws.files, ws);
    document.getElementById('add-more-btn').onclick = () => fileInput.click();
    document.getElementById('clear-all-btn').onclick = () => { ws.files = []; ws.result = null; renderWorkspace(); };
    stage.querySelectorAll('[data-remove]').forEach(b => b.onclick = () => {
      ws.files.splice(+b.dataset.remove, 1); ws.result = null; renderWorkspace();
    });
    stage.querySelectorAll('[data-move-up]').forEach(b => b.onclick = () => {
      const i = +b.dataset.moveUp; if (i > 0) { [ws.files[i - 1], ws.files[i]] = [ws.files[i], ws.files[i - 1]]; ws.result = null; renderWorkspace(); }
    });
    stage.querySelectorAll('[data-move-down]').forEach(b => b.onclick = () => {
      const i = +b.dataset.moveDown; if (i < ws.files.length - 1) { [ws.files[i + 1], ws.files[i]] = [ws.files[i], ws.files[i + 1]]; ws.result = null; renderWorkspace(); }
    });
    bindDragReorder(stage.querySelectorAll('.file-row'), ws.files, () => { ws.result = null; renderWorkspace(); });
    bindDropZone(stage, ingestFiles);
  }

  function renderImagesStage(stage, ws, fileInput) {
    const totalSize = ws.images.reduce((s, x) => s + x.size, 0);
    stage.innerHTML = `
      ${stageToolbarHtml(
        `<strong>${ws.images.length} image${ws.images.length > 1 ? 's' : ''}</strong> · ${U.formatBytes(totalSize)}`,
        `${orderToolbarHtml('img', ws.images.length)}
         <button class="btn btn-secondary btn-sm" id="add-imgs-btn">${I('plus')} Add Images</button>
         <button class="btn btn-ghost btn-sm" id="clear-imgs-btn">${I('trash')} Clear</button>`
      )}
      <p class="field-hint" style="margin:-6px 0 12px">Drag cards or sort A &rarr; Z / Reverse above to reorder. Hover any image to rotate or remove it.</p>
      <div class="thumb-grid">
        ${ws.images.map((im, idx) => `
          <div class="thumb-card" draggable="true" data-idx="${idx}">
            <div class="thumb-preview">
              <img src="${im.dataUrl}" alt="${U.escapeHtml(im.name)}" style="transform:rotate(${im.rotation}deg)" draggable="false">
              <span class="thumb-badge">${idx + 1}</span>
              <div class="thumb-hover-actions">
                <button class="mini-act" data-rot="${idx}" title="Rotate 90°">${I('rotateCw')}</button>
                <button class="mini-act danger" data-del="${idx}" title="Remove">${I('trash')}</button>
              </div>
            </div>
            <div class="thumb-caption" title="${U.escapeHtml(im.name)}">${U.escapeHtml(im.name)}</div>
            <div class="thumb-sub">${im.width} × ${im.height} px</div>
          </div>
        `).join('')}
      </div>
    `;
    bindOrderToolbar('img', ws.images, ws);
    document.getElementById('add-imgs-btn').onclick = () => fileInput.click();
    document.getElementById('clear-imgs-btn').onclick = () => { ws.images = []; ws.result = null; renderWorkspace(); };
    stage.querySelectorAll('[data-rot]').forEach(b => b.onclick = (e) => {
      e.stopPropagation();
      const im = ws.images[+b.dataset.rot];
      im.rotation = (im.rotation + 90) % 360;
      ws.result = null;
      renderWorkspace();
    });
    stage.querySelectorAll('[data-del]').forEach(b => b.onclick = (e) => {
      e.stopPropagation();
      ws.images.splice(+b.dataset.del, 1); ws.result = null; renderWorkspace();
    });
    bindDragReorder(stage.querySelectorAll('.thumb-card'), ws.images, () => { ws.result = null; renderWorkspace(); });
    bindDropZone(stage, ingestFiles);
  }

  function renderTextToPdfStage(stage, ws, fileInput) {
    const words = (ws.opts.text || '').trim() ? ws.opts.text.trim().split(/\s+/).length : 0;
    stage.innerHTML = `
      ${stageToolbarHtml(
        `<strong>${words}</strong> words · ${(ws.opts.text || '').length} characters`,
        `<button class="btn btn-secondary btn-sm" id="load-txt-btn">${I('upload')} Load .txt / .md</button>
         <button class="btn btn-ghost btn-sm" id="sample-md-btn">Insert Sample</button>`
      )}
      <textarea class="code-editor-area prose-editor-area" id="txt-pdf-area" placeholder="Start typing or paste text / Markdown here...

# Heading 1
## Section Heading
Write clean paragraphs, or use - bullet points.
---
Everything typesets into crisp, multi-page vector PDFs.">${U.escapeHtml(ws.opts.text)}</textarea>
    `;
    const area = document.getElementById('txt-pdf-area');
    area.oninput = () => { ws.opts.text = area.value; };
    document.getElementById('load-txt-btn').onclick = () => fileInput.click();
    document.getElementById('sample-md-btn').onclick = () => {
      ws.opts.text = `# Project Brief\n\nPrepared with VDS & CO — private, local, vector PDF typesetting.\n\n## Key Objectives\n- Deliver a clean, fast, multi-tool PDF & image website\n- Support merging, splitting, resizing, and exact KB/MB compression\n- Process every document privately inside the browser\n\n---\n\n## Next Steps\nReview the layout, adjust page size or typography in the right panel, and export your PDF.`;
      renderWorkspace();
    };
  }

  function renderWordStage(stage, ws, fileInput) {
    stage.innerHTML = `
      ${stageToolbarHtml(
        `<strong>Word Document Ready</strong>`,
        `<button class="btn btn-secondary btn-sm" id="replace-docx">${I('refresh')} Change File</button>`
      )}
      <div style="flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;padding:36px 20px;text-align:center">
        <div class="dropzone-icon" style="color:var(--cat-convert)">${I('wordToPdf')}</div>
        <div>
          <h3 style="margin:0 0 4px;font-size:18px">${U.escapeHtml(ws.docxFile.name)}</h3>
          <p style="margin:0;color:var(--ink-secondary);font-size:13.5px">${U.formatBytes(ws.docxFile.size)} · Ready to convert to paginated PDF</p>
        </div>
        <div class="callout" style="max-width:460px;text-align:left">
          Preserves headings, bold/italic styles, lists, tables, blockquotes, and embedded images. Choose page size and margins on the right.
        </div>
      </div>
    `;
    document.getElementById('replace-docx').onclick = () => fileInput.click();
  }

  function renderUnlockStage(stage, ws, fileInput) {
    stage.innerHTML = `
      ${stageToolbarHtml(
        `<strong>${U.escapeHtml(ws.singleFile.name)}</strong> · ${U.formatBytes(ws.singleFile.size)}`,
        `<button class="btn btn-secondary btn-sm" id="replace-pdf">${I('refresh')} Change File</button>`
      )}
      <div style="flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;padding:36px 20px;text-align:center">
        <div class="dropzone-icon" style="color:var(--cat-security)">${I('unlock')}</div>
        <div>
          <h3 style="margin:0 0 4px;font-size:18px">Ready to Unlock</h3>
          <p style="margin:0;color:var(--ink-secondary);font-size:13.5px">Enter the PDF's current password in the right panel to create an unlocked copy.</p>
        </div>
      </div>
    `;
    document.getElementById('replace-pdf').onclick = () => fileInput.click();
  }

  function renderMetadataStage(stage, ws, fileInput) {
    const m = ws.metaInfo;
    stage.innerHTML = `
      ${stageToolbarHtml(
        `<strong>${U.escapeHtml(ws.singleFile.name)}</strong> · ${U.formatBytes(ws.singleFile.size)}`,
        `<button class="btn btn-secondary btn-sm" id="replace-pdf">${I('refresh')} Change File</button>`
      )}
      <div class="meta-grid">
        <div class="stat-tile"><div class="k">Pages</div><div class="v">${m.pageCount}</div></div>
        <div class="stat-tile"><div class="k">File Size</div><div class="v">${U.formatBytes(ws.singleFile.size)}</div></div>
        <div class="stat-tile"><div class="k">Encrypted</div><div class="v">${m.isEncrypted ? 'Yes' : 'No'}</div></div>
        <div class="stat-tile"><div class="k">Created</div><div class="v" style="font-size:13.5px">${m.creationDate}</div></div>
      </div>
      <h4 style="margin:0 0 10px;font-size:13px;font-weight:700">Page Dimensions</h4>
      <div style="max-height:360px;overflow-y:auto;border:1px solid var(--border);border-radius:var(--r-md)">
        <table class="page-sizes-table">
          <thead><tr><th>Page</th><th>Detected Size</th><th>mm</th><th>inches</th><th>Rotation</th></tr></thead>
          <tbody>
            ${m.pages.map(p => `
              <tr>
                <td class="mono"><strong>#${p.page}</strong></td>
                <td>${U.escapeHtml(p.paper)}</td>
                <td class="mono">${U.formatDim(p.widthPt, p.heightPt, 'mm')}</td>
                <td class="mono">${U.formatDim(p.widthPt, p.heightPt, 'in')}</td>
                <td class="mono">${p.rotation}°</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;
    document.getElementById('replace-pdf').onclick = () => fileInput.click();
  }

  function renderPdfToTextStage(stage, ws, fileInput) {
    stage.innerHTML = `
      ${stageToolbarHtml(
        `<strong>${U.escapeHtml(ws.singleFile.name)}</strong> · ${ws.pageCount} pages`,
        `<button class="btn btn-secondary btn-sm" id="replace-pdf">${I('refresh')} Change File</button>`
      )}
      ${ws.extractedText
        ? `<textarea class="code-editor-area" readonly>${U.escapeHtml(ws.extractedText)}</textarea>`
        : `<div style="flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:36px 20px;text-align:center">
             <div class="dropzone-icon" style="color:var(--cat-convert)">${I('textExtract')}</div>
             <p style="margin:0;color:var(--ink-secondary)">Choose Plain Text or Markdown on the right, then click <strong>Extract Text</strong>.</p>
           </div>`
      }
    `;
    document.getElementById('replace-pdf').onclick = () => fileInput.click();
  }

  function renderThumbGridStage(stage, tool, ws, fileInput) {
    const isOrganize = tool.id === 'organize';
    const isDelete = tool.id === 'delete-pages';
    const isRotate = tool.id === 'rotate';
    const isSplit = tool.id === 'split';

    const items = isOrganize ? ws.pageDescriptors : Array.from({ length: ws.pageCount }, (_, i) => ({ srcPage: i + 1, isBlank: false }));

    const extraToolbar = isOrganize
      ? `<button class="btn btn-ghost btn-sm" id="org-stage-reverse" title="Reverse current page order"${items.length < 2 ? ' disabled' : ''}>${I('arrowUpDown')} Reverse</button>
         <button class="btn btn-secondary btn-sm" id="add-blank-btn">${I('plus')} Blank Page</button>`
      : isRotate
        ? `<button class="btn btn-secondary btn-sm" id="rot-all-left">${I('rotateCcw')} All -90°</button>
           <button class="btn btn-secondary btn-sm" id="rot-all-right">${I('rotateCw')} All +90°</button>`
        : isDelete
          ? `<button class="btn btn-secondary btn-sm" id="del-clear-btn">Clear Selection</button>`
          : isSplit && ws.opts.mode === 'selected'
            ? `<button class="btn btn-secondary btn-sm" id="sel-all-btn">Select All</button>
               <button class="btn btn-ghost btn-sm" id="sel-none-btn">Clear</button>`
            : '';

    const hintMap = {
      organize: 'Drag pages to reorder. Hover a page to rotate, duplicate, or delete it.',
      rotate: 'Rotate individual pages with hover buttons or rotate all at once above.',
      'delete-pages': 'Click any page to mark it for removal (shown in red).',
      split: ws.opts.mode === 'selected' ? 'Click the pages you want to extract into a new PDF.' : 'Preview your pages while configuring split ranges on the right.',
      'pdf-to-jpg': 'Preview your pages and choose output format, DPI resolution, and page scope on the right.'
    };

    stage.innerHTML = `
      ${stageToolbarHtml(
        `<strong>${U.escapeHtml(ws.singleFile.name)}</strong> · ${items.length} page${items.length === 1 ? '' : 's'} · ${U.formatBytes(ws.singleFile.size)}`,
        `${extraToolbar}<button class="btn btn-ghost btn-sm" id="replace-pdf">${I('refresh')} Replace</button>`
      )}
      <p class="field-hint" style="margin:-6px 0 12px">${hintMap[tool.id] || ''}</p>
      <div class="thumb-grid" id="page-thumb-grid">
        ${items.map((item, idx) => {
          const p = item.srcPage;
          const url = !item.isBlank ? ws.pageThumbs[p] : null;
          const rot = isOrganize ? (item.rotation || 0) : (ws.rotations[p] || 0);
          const isSelected = isSplit && ws.opts.mode === 'selected' && ws.selectedPages.has(p);
          const isDel = isDelete && ws.deleteSet.has(p);
          const cls = [
            'thumb-card',
            (isDelete || (isSplit && ws.opts.mode === 'selected')) ? 'selectable' : '',
            isSelected ? 'selected' : '',
            isDel ? 'marked-delete' : ''
          ].filter(Boolean).join(' ');
          const sz = !item.isBlank && ws.pageSizes[p - 1] ? U.formatDim(ws.pageSizes[p - 1].widthPt, ws.pageSizes[p - 1].heightPt, 'mm') : '';

          const hoverBtns = isOrganize ? `
            <div class="thumb-hover-actions">
              <button class="mini-act" data-org-rot="${idx}" title="Rotate 90°">${I('rotateCw')}</button>
              <button class="mini-act" data-org-dup="${idx}" title="Duplicate page">${I('copy')}</button>
              <button class="mini-act danger" data-org-del="${idx}" title="Remove page">${I('trash')}</button>
            </div>` : isRotate ? `
            <div class="thumb-hover-actions">
              <button class="mini-act" data-rot-l="${p}" title="Rotate left">${I('rotateCcw')}</button>
              <button class="mini-act" data-rot-r="${p}" title="Rotate right">${I('rotateCw')}</button>
            </div>` : '';

          return `
            <div class="${cls}" ${isOrganize ? `draggable="true" data-idx="${idx}"` : `data-page="${p}"`}>
              <div class="thumb-preview ${item.isBlank ? 'blank-page' : ''}">
                ${item.isBlank
                  ? `<span>Blank Page</span>`
                  : `<div data-thumb-page="${p}" style="width:100%;height:100%;display:grid;place-items:center;transform:rotate(${rot}deg);transition:transform 180ms ease">
                       ${url ? `<img src="${url}" alt="Page ${p}" draggable="false">` : `<div class="thumb-skeleton"></div>`}
                     </div>`
                }
                <span class="thumb-badge">${idx + 1}</span>
                ${(isDelete || (isSplit && ws.opts.mode === 'selected')) ? `<span class="thumb-check">${isDel ? I('x') : (isSelected ? I('check') : '')}</span>` : ''}
                ${hoverBtns}
              </div>
              <div class="thumb-caption">${item.isBlank ? 'Blank' : `Page ${p}`}${rot % 360 !== 0 ? ` · ${rot}°` : ''}</div>
              ${sz ? `<div class="thumb-sub">${sz}</div>` : ''}
            </div>
          `;
        }).join('')}
      </div>
    `;

    document.getElementById('replace-pdf').onclick = () => fileInput.click();

    if (isOrganize) {
      document.getElementById('org-stage-reverse').onclick = () => {
        if (ws.pageDescriptors.length < 2) return;
        ws.pageDescriptors.reverse();
        ws.result = null;
        renderWorkspace();
      };
      document.getElementById('add-blank-btn').onclick = () => {
        ws.pageDescriptors.push({ id: U.uid('blank'), srcPage: 0, rotation: 0, isBlank: true });
        ws.result = null;
        renderWorkspace();
      };
      stage.querySelectorAll('[data-org-rot]').forEach(b => b.onclick = (e) => {
        e.stopPropagation();
        const d = ws.pageDescriptors[+b.dataset.orgRot];
        d.rotation = ((d.rotation || 0) + 90) % 360;
        renderWorkspace();
      });
      stage.querySelectorAll('[data-org-dup]').forEach(b => b.onclick = (e) => {
        e.stopPropagation();
        const i = +b.dataset.orgDup;
        const copy = { ...ws.pageDescriptors[i], id: U.uid('dup') };
        ws.pageDescriptors.splice(i + 1, 0, copy);
        renderWorkspace();
      });
      stage.querySelectorAll('[data-org-del]').forEach(b => b.onclick = (e) => {
        e.stopPropagation();
        if (ws.pageDescriptors.length <= 1) { U.toast('Keep at least one page.', 'error'); return; }
        ws.pageDescriptors.splice(+b.dataset.orgDel, 1);
        renderWorkspace();
      });
      bindDragReorder(stage.querySelectorAll('.thumb-card'), ws.pageDescriptors, () => renderWorkspace());
    }

    if (isRotate) {
      document.getElementById('rot-all-left').onclick = () => {
        for (let p = 1; p <= ws.pageCount; p++) ws.rotations[p] = ((ws.rotations[p] || 0) + 270) % 360;
        renderWorkspace();
      };
      document.getElementById('rot-all-right').onclick = () => {
        for (let p = 1; p <= ws.pageCount; p++) ws.rotations[p] = ((ws.rotations[p] || 0) + 90) % 360;
        renderWorkspace();
      };
      stage.querySelectorAll('[data-rot-l]').forEach(b => b.onclick = (e) => {
        e.stopPropagation();
        const p = +b.dataset.rotL;
        ws.rotations[p] = ((ws.rotations[p] || 0) + 270) % 360;
        renderWorkspace();
      });
      stage.querySelectorAll('[data-rot-r]').forEach(b => b.onclick = (e) => {
        e.stopPropagation();
        const p = +b.dataset.rotR;
        ws.rotations[p] = ((ws.rotations[p] || 0) + 90) % 360;
        renderWorkspace();
      });
    }

    if (isDelete) {
      document.getElementById('del-clear-btn').onclick = () => { ws.deleteSet.clear(); ws.opts.rangeInput = ''; renderWorkspace(); };
      stage.querySelectorAll('.thumb-card[data-page]').forEach(card => {
        card.onclick = () => {
          const p = +card.dataset.page;
          if (ws.deleteSet.has(p)) ws.deleteSet.delete(p); else ws.deleteSet.add(p);
          ws.opts.rangeInput = Array.from(ws.deleteSet).sort((a, b) => a - b).join(', ');
          renderWorkspace();
        };
      });
    }

    if (isSplit && ws.opts.mode === 'selected') {
      document.getElementById('sel-all-btn').onclick = () => {
        for (let p = 1; p <= ws.pageCount; p++) ws.selectedPages.add(p);
        renderWorkspace();
      };
      document.getElementById('sel-none-btn').onclick = () => { ws.selectedPages.clear(); renderWorkspace(); };
      stage.querySelectorAll('.thumb-card[data-page]').forEach(card => {
        card.onclick = () => {
          const p = +card.dataset.page;
          if (ws.selectedPages.has(p)) ws.selectedPages.delete(p); else ws.selectedPages.add(p);
          renderWorkspace();
        };
      });
    }
  }

  /* Live Single-Page Interactive Stage (Resize, Compress, Crop, N-Up, Watermark, Page Numbers, Sign, Protect) */
  async function renderLivePageStage(stage, tool, ws, fileInput) {
    const pNum = Math.max(1, Math.min(ws.pageCount, ws.previewPage || 1));
    ws.previewPage = pNum;

    const signBar = tool.id === 'sign' ? `
      <div class="sign-toolbar">
        <button class="btn btn-primary btn-sm" id="add-sig-btn">${I('sign')} Add Signature</button>
        <button class="btn btn-secondary btn-sm" id="add-txt-btn">${I('type')} Text</button>
        <button class="btn btn-secondary btn-sm" id="add-date-btn">${I('calendar')} Date</button>
        <button class="btn btn-secondary btn-sm" id="add-check-btn">${I('check')} Check</button>
        <button class="btn btn-secondary btn-sm" id="add-hl-btn">${I('highlighter')} Highlight</button>
        <button class="btn btn-secondary btn-sm" id="add-rect-btn">${I('square')} Box</button>
        <button class="btn btn-secondary btn-sm" id="add-wo-btn">Whiteout</button>
        <button class="btn btn-ghost btn-sm" id="undo-annot-btn" ${ws.annotations.length ? '' : 'disabled'}>${I('undo')} Undo</button>
      </div>` : '';

    stage.innerHTML = `
      ${stageToolbarHtml(
        `<strong>${U.escapeHtml(ws.singleFile.name)}</strong> · ${ws.pageCount} page${ws.pageCount > 1 ? 's' : ''} · ${U.formatBytes(ws.singleFile.size)}`,
        `<button class="btn btn-ghost btn-sm" id="replace-pdf">${I('refresh')} Replace</button>`
      )}
      <div class="live-preview-wrap">
        ${signBar}
        <div class="live-canvas-frame" id="live-canvas-frame">
          <div class="paper-stage" id="paper-stage">
            <div style="width:420px;height:560px;display:grid;place-items:center;color:var(--ink-muted);font-size:13px">Rendering preview...</div>
          </div>
        </div>
        ${ws.pageCount > 1 ? `
          <div class="live-pager">
            <button class="icon-btn" style="width:28px;height:28px" id="pg-prev" ${pNum <= 1 ? 'disabled' : ''}>${I('chevronLeft')}</button>
            <span class="mono">Page ${pNum} / ${ws.pageCount}</span>
            <button class="icon-btn" style="width:28px;height:28px" id="pg-next" ${pNum >= ws.pageCount ? 'disabled' : ''}>${I('chevronRight')}</button>
          </div>
        ` : ''}
      </div>
    `;

    document.getElementById('replace-pdf').onclick = () => fileInput.click();
    const prevBtn = document.getElementById('pg-prev');
    const nextBtn = document.getElementById('pg-next');
    if (prevBtn) prevBtn.onclick = () => { ws.previewPage--; renderLivePageStage(stage, tool, ws, fileInput); };
    if (nextBtn) nextBtn.onclick = () => { ws.previewPage++; renderLivePageStage(stage, tool, ws, fileInput); };

    if (tool.id === 'sign') bindSignToolbar(ws, pNum, () => refreshLiveOverlay(tool, ws));

    // Render crisp preview canvas for current page
    const paperStage = document.getElementById('paper-stage');
    if (!paperStage || !ws.pdfJsDoc) return;
    const maxW = tool.id === 'sign' || tool.id === 'crop' ? 620 : 480;
    const rendered = await PR.renderPageToCanvas(ws.pdfJsDoc, pNum, { maxWidth: maxW });
    if (state.ws !== ws || !document.getElementById('paper-stage')) return;

    ws.previewRender = {
      widthPt: rendered.pageWidthPt,
      heightPt: rendered.pageHeightPt,
      canvasW: rendered.width,
      canvasH: rendered.height
    };

    paperStage.innerHTML = '';
    paperStage.style.width = `${rendered.width}px`;
    paperStage.style.maxWidth = '100%';
    paperStage.appendChild(rendered.canvas);
    rendered.canvas.style.width = '100%';
    rendered.canvas.style.height = 'auto';

    // Mount live tool-specific overlay
    refreshLiveOverlay(tool, ws);
  }

  function refreshLiveOverlay(tool, ws) {
    const paperStage = document.getElementById('paper-stage');
    if (!paperStage || !ws.previewRender) return;
    paperStage.querySelectorAll('.wm-overlay, .pn-overlay, .crop-overlay, .annot-layer, .resize-badge').forEach(el => el.remove());

    if (tool.id === 'crop') {
      const overlay = document.createElement('div');
      overlay.className = 'crop-overlay';
      paperStage.appendChild(overlay);
      const { widthPt, heightPt } = ws.previewRender;
      window.CropEditor.attach(
        overlay,
        () => ({
          top: U.toPt(ws.opts.top, ws.opts.unit),
          right: U.toPt(ws.opts.right, ws.opts.unit),
          bottom: U.toPt(ws.opts.bottom, ws.opts.unit),
          left: U.toPt(ws.opts.left, ws.opts.unit)
        }),
        (nextPt) => {
          const dp = ws.opts.unit === 'in' ? 2 : 1;
          ws.opts.top = Number(U.fromPt(nextPt.top, ws.opts.unit).toFixed(dp));
          ws.opts.right = Number(U.fromPt(nextPt.right, ws.opts.unit).toFixed(dp));
          ws.opts.bottom = Number(U.fromPt(nextPt.bottom, ws.opts.unit).toFixed(dp));
          ws.opts.left = Number(U.fromPt(nextPt.left, ws.opts.unit).toFixed(dp));
          ['top', 'right', 'bottom', 'left'].forEach(k => {
            const inp = document.getElementById(`crop-${k}`);
            if (inp) inp.value = ws.opts[k];
          });
        },
        widthPt, heightPt
      );
    }

    if (tool.id === 'watermark') {
      const o = ws.opts;
      const ov = document.createElement('div');
      ov.className = 'wm-overlay';
      ov.style.cssText = 'position:absolute;inset:0;pointer-events:none;overflow:hidden;';
      const opacity = (Number(o.opacity) || 24) / 100;
      const rot = Number(o.rotation ?? -35);

      const makeItem = () => {
        if (o.type === 'image' && o.imageUrl) {
          return `<img src="${o.imageUrl}" style="width:${o.imageScale || 35}%;opacity:${opacity};transform:rotate(${rot}deg);object-fit:contain">`;
        }
        const scaleRatio = ws.previewRender.canvasW / ws.previewRender.widthPt;
        const pxSize = Math.max(8, (Number(o.fontSize) || 46) * scaleRatio);
        return `<span style="color:${o.color};opacity:${opacity};font-size:${pxSize}px;font-weight:700;white-space:nowrap;transform:rotate(${rot}deg);display:inline-block">${U.escapeHtml(o.text || 'CONFIDENTIAL')}</span>`;
      };

      if (o.position === 'tiled') {
        ov.style.display = 'grid';
        ov.style.gridTemplateColumns = 'repeat(3, 1fr)';
        ov.style.gridTemplateRows = 'repeat(4, 1fr)';
        ov.style.placeItems = 'center';
        ov.innerHTML = Array(12).fill(0).map(() => makeItem()).join('');
      } else {
        const alignMap = {
          tl: ['flex-start', 'flex-start'], tc: ['flex-start', 'center'], tr: ['flex-start', 'flex-end'],
          ml: ['center', 'flex-start'],     mc: ['center', 'center'],     mr: ['center', 'flex-end'],
          bl: ['flex-end', 'flex-start'],   bc: ['flex-end', 'center'],   br: ['flex-end', 'flex-end']
        };
        const [ai, jc] = alignMap[o.position || 'mc'] || alignMap.mc;
        ov.style.display = 'flex';
        ov.style.alignItems = ai;
        ov.style.justifyContent = jc;
        ov.style.padding = '24px';
        ov.innerHTML = makeItem();
      }
      paperStage.appendChild(ov);
    }

    if (tool.id === 'page-numbers') {
      const o = ws.opts;
      const pNum = ws.previewPage || 1;
      if (!(o.skipFirst && pNum === 1)) {
        const n = (parseInt(o.startNum, 10) || 1) + (pNum - 1) - (o.skipFirst ? 1 : 0);
        const tot = (parseInt(o.startNum, 10) || 1) + ws.pageCount - 1 - (o.skipFirst ? 1 : 0);
        let label = `Page ${n} of ${tot}`;
        if (o.format === 'num') label = String(n);
        else if (o.format === 'page') label = `Page ${n}`;
        else if (o.format === 'slash') label = `${n} / ${tot}`;
        else if (o.format === 'roman') label = U.toRoman(n);
        else if (o.format === 'custom') label = (o.template || 'Page {n} of {total}').replace(/\{n\}/g, n).replace(/\{total\}/g, tot);

        const ov = document.createElement('div');
        ov.className = 'pn-overlay';
        const pos = o.position || 'bc';
        const scaleRatio = ws.previewRender.canvasW / ws.previewRender.widthPt;
        const mPx = Math.max(8, U.toPt(o.marginMm ?? 10, 'mm') * scaleRatio);
        const vAlign = pos.startsWith('t') ? `top:${mPx}px;` : `bottom:${mPx}px;`;
        const hAlign = pos.endsWith('l') ? `left:${mPx}px;` : pos.endsWith('r') ? `right:${mPx}px;` : 'left:50%;transform:translateX(-50%);';
        ov.style.cssText = `position:absolute;${vAlign}${hAlign}color:${o.color};font-size:${Math.max(8, (Number(o.fontSize) || 10.5) * scaleRatio)}px;font-weight:${o.bold ? 700 : 400};pointer-events:none;background:rgba(255,255,255,0.6);padding:1px 4px;border-radius:3px;`;
        ov.textContent = label;
        paperStage.appendChild(ov);
      }
    }

    if (tool.id === 'sign') {
      const layer = document.createElement('div');
      layer.className = 'annot-layer';
      paperStage.appendChild(layer);
      window.SignEditor.renderLayer(layer, ws, ws.previewPage || 1, () => {
        refreshLiveOverlay(tool, ws);
        const undoBtn = document.getElementById('undo-annot-btn');
        if (undoBtn) undoBtn.disabled = ws.annotations.length === 0;
        const runBtn = document.getElementById('run-tool-btn');
        if (runBtn) runBtn.disabled = ws.annotations.length === 0;
      });
    }

    if (tool.id === 'resize') {
      const sz = ws.pageSizes[ws.previewPage - 1];
      if (sz) {
        const badge = document.createElement('div');
        badge.className = 'resize-badge';
        badge.style.cssText = 'position:absolute;top:10px;right:10px;padding:4px 9px;border-radius:6px;background:rgba(15,16,20,0.8);color:#fff;font-size:11px;font-family:var(--font-mono);pointer-events:none;';
        badge.textContent = `Current: ${U.formatDim(sz.widthPt, sz.heightPt, ws.opts.unit)}`;
        paperStage.appendChild(badge);
      }
    }
  }

  function bindSignToolbar(ws, pageNum, rerender) {
    const add = (a) => {
      const item = { id: U.uid('an'), page: pageNum, ...a };
      ws.annotations.push(item);
      ws.selectedAnnotId = item.id;
      rerender();
    };
    document.getElementById('add-sig-btn').onclick = () => {
      window.SignEditor.openSignatureModal((dataUrl) => {
        add({ type: 'image', dataUrl, nx: 0.32, ny: 0.68, nw: 0.28, nh: 0.1 });
      });
    };
    document.getElementById('add-txt-btn').onclick = () => {
      const t = prompt('Enter text to place on this page:', 'Approved');
      if (t !== null && t.trim()) add({ type: 'text', text: t, color: '#18181b', fontSize: 16, bold: false, nx: 0.2, ny: 0.25, nw: 0.32, nh: 0.06 });
    };
    document.getElementById('add-date-btn').onclick = () => {
      const d = new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
      add({ type: 'text', text: d, color: '#18181b', fontSize: 14, bold: false, nx: 0.62, ny: 0.72, nw: 0.22, nh: 0.05 });
    };
    document.getElementById('add-check-btn').onclick = () => {
      add({ type: 'text', text: 'v', color: '#0f766e', fontSize: 22, bold: true, nx: 0.18, ny: 0.4, nw: 0.06, nh: 0.05 });
    };
    document.getElementById('add-hl-btn').onclick = () => {
      add({ type: 'highlight', color: '#facc15', nx: 0.15, ny: 0.3, nw: 0.45, nh: 0.045 });
    };
    document.getElementById('add-rect-btn').onclick = () => {
      add({ type: 'rect', color: '#dc3f34', nx: 0.2, ny: 0.35, nw: 0.3, nh: 0.12 });
    };
    document.getElementById('add-wo-btn').onclick = () => {
      add({ type: 'whiteout', nx: 0.2, ny: 0.5, nw: 0.28, nh: 0.05 });
    };
    document.getElementById('undo-annot-btn').onclick = () => {
      ws.annotations.pop();
      ws.selectedAnnotId = null;
      rerender();
    };
  }

  // ── Inspector Panel Builders ──────────────────────────────────────────────
  function paperSizeOptions(selected, includeFit = false) {
    const fitOpt = includeFit ? `<option value="fit" ${selected === 'fit' ? 'selected' : ''}>Fit to Image (Original)</option>` : '';
    const std = Object.entries(U.PAPER_SIZES).map(([k, v]) =>
      `<option value="${k}" ${selected === k ? 'selected' : ''}>${v.label} — ${v.desc}</option>`
    ).join('');
    return `${fitOpt}${std}<option value="custom" ${selected === 'custom' ? 'selected' : ''}>Custom Dimensions...</option>`;
  }

  function renderInspector(el, tool, ws) {
    const o = ws.opts;
    let body = '';
    let ctaLabel = `Process PDF`;

    switch (tool.id) {
      case 'merge':
        ctaLabel = `Merge ${ws.files.length} PDF${ws.files.length > 1 ? 's' : ''}`;
        body = `
          <div class="field">
            <label class="field-label">Page Size Normalization</label>
            <select class="select" id="opt-norm">
              <option value="none" ${o.normalizeSize === 'none' ? 'selected' : ''}>Keep Original Sizes (Lossless)</option>
              <option value="first" ${o.normalizeSize === 'first' ? 'selected' : ''}>Match First PDF's Size</option>
              <option value="a4" ${o.normalizeSize === 'a4' ? 'selected' : ''}>Fit All to A4</option>
              <option value="letter" ${o.normalizeSize === 'letter' ? 'selected' : ''}>Fit All to US Letter</option>
            </select>
          </div>
          <div class="field">
            <label class="field-label">Output Filename</label>
            <input class="input" id="opt-fname" value="${U.escapeHtml(o.filename)}">
          </div>
          <div class="inspector-summary">
            Combines <strong>${ws.files.length} file${ws.files.length > 1 ? 's' : ''}</strong> (${ws.files.reduce((s, f) => s + f.pageCount, 0)} pages) in the exact order shown.
          </div>
        `;
        break;

      case 'split':
        ctaLabel = o.mode === 'selected' ? `Extract ${ws.selectedPages.size} Page(s)` : 'Split PDF';
        body = `
          <div class="choice-stack">
            <button class="choice-card ${o.mode === 'ranges' ? 'active' : ''}" data-smode="ranges">
              <strong>Custom Ranges</strong><span>e.g. 1-3, 5, 7-end (creates PDF or ZIP)</span>
            </button>
            <button class="choice-card ${o.mode === 'all' ? 'active' : ''}" data-smode="all">
              <strong>Extract Every Page</strong><span>1 separate PDF per page (ZIP)</span>
            </button>
            <button class="choice-card ${o.mode === 'everyN' ? 'active' : ''}" data-smode="everyN">
              <strong>Every N Pages</strong><span>Split into equal-size chunks (ZIP)</span>
            </button>
            <button class="choice-card ${o.mode === 'selected' ? 'active' : ''}" data-smode="selected">
              <strong>Visual Selection</strong><span>Click pages on the left to extract</span>
            </button>
          </div>
          ${o.mode === 'ranges' ? `
            <div class="field">
              <label class="field-label">Page Ranges</label>
              <input class="input mono" id="opt-ranges" value="${U.escapeHtml(o.ranges)}" placeholder="${ws.pageCount <= 2 ? (ws.pageCount === 1 ? '1' : '1, 2') : `1-2, 3-${ws.pageCount}`}">
              <span class="field-hint">Separate groups with commas. Total pages: ${ws.pageCount}.</span>
            </div>
            <label class="check-row"><input type="checkbox" id="opt-merge-ranges" ${o.mergeRanges ? 'checked' : ''}> Merge all ranges into 1 PDF</label>
          ` : ''}
          ${o.mode === 'everyN' ? `
            <div class="field">
              <label class="field-label">Pages per Split File</label>
              <input class="input mono" id="opt-everyn" type="number" min="1" max="${ws.pageCount}" value="${o.everyN}">
            </div>
          ` : ''}
          ${o.mode === 'selected' ? `
            <div class="inspector-summary"><strong>${ws.selectedPages.size}</strong> of ${ws.pageCount} pages selected.</div>
          ` : ''}
        `;
        break;

      case 'organize':
        ctaLabel = `Save Organized PDF`;
        body = `
          <div class="inspector-summary">
            Output will contain <strong>${ws.pageDescriptors.length} page${ws.pageDescriptors.length > 1 ? 's' : ''}</strong> in your exact visual order.
          </div>
          <div class="field-row">
            <button class="btn btn-secondary btn-sm" id="org-reverse">Reverse Order</button>
            <button class="btn btn-secondary btn-sm" id="org-reset">Reset</button>
          </div>
        `;
        break;

      case 'rotate':
        ctaLabel = `Apply Rotations`;
        body = `
          <div class="field-row">
            <button class="btn btn-secondary btn-sm" id="rot-odd">+90° Odd Pages</button>
            <button class="btn btn-secondary btn-sm" id="rot-even">+90° Even Pages</button>
          </div>
          <div class="field-row">
            <button class="btn btn-secondary btn-sm" id="rot-180">Flip All 180°</button>
            <button class="btn btn-ghost btn-sm" id="rot-reset">Reset</button>
          </div>
          <div class="inspector-summary">
            Rotations are <strong>100% lossless</strong> — text and vectors stay razor sharp.
          </div>
        `;
        break;

      case 'delete-pages':
        ctaLabel = `Remove ${ws.deleteSet.size} Page(s)`;
        body = `
          <div class="field">
            <label class="field-label">Pages to Delete</label>
            <input class="input mono" id="opt-del-range" value="${U.escapeHtml(o.rangeInput)}" placeholder="e.g. 2, 4-6">
            <span class="field-hint">Type ranges or click thumbnails directly on the left.</span>
          </div>
          <div class="inspector-summary">
            Removing <strong>${ws.deleteSet.size}</strong> · Keeping <strong>${Math.max(0, ws.pageCount - ws.deleteSet.size)}</strong> of ${ws.pageCount} pages.
          </div>
        `;
        break;

      case 'pdf-to-jpg':
        ctaLabel = `Convert to ${(o.format === 'jpeg' ? 'JPG' : o.format).toUpperCase()}`;
        body = `
          <div class="field">
            <label class="field-label">Image Format</label>
            <div class="segmented" id="opt-img-fmt">
              <button class="seg-btn ${o.format === 'jpeg' ? 'active' : ''}" data-v="jpeg">JPG</button>
              <button class="seg-btn ${o.format === 'png' ? 'active' : ''}" data-v="png">PNG</button>
              <button class="seg-btn ${o.format === 'webp' ? 'active' : ''}" data-v="webp">WebP</button>
            </div>
          </div>
          <div class="field">
            <label class="field-label">Resolution (DPI)</label>
            <select class="select" id="opt-dpi">
              <option value="72" ${o.dpi == 72 ? 'selected' : ''}>72 DPI — Web / Smallest</option>
              <option value="150" ${o.dpi == 150 ? 'selected' : ''}>150 DPI — Balanced (Recommended)</option>
              <option value="200" ${o.dpi == 200 ? 'selected' : ''}>200 DPI — High Quality</option>
              <option value="300" ${o.dpi == 300 ? 'selected' : ''}>300 DPI — Print Ready</option>
            </select>
          </div>
          ${o.format !== 'png' ? `
            <div class="field">
              <label class="field-label">Quality <span class="val" id="q-val">${o.quality}%</span></label>
              <input type="range" id="opt-quality" min="35" max="100" value="${o.quality}">
            </div>` : `
            <label class="check-row"><input type="checkbox" id="opt-trans" ${o.transparent ? 'checked' : ''}> Transparent background</label>
          `}
          <div class="field">
            <label class="field-label">Pages</label>
            <select class="select" id="opt-scope">
              <option value="all" ${o.scope === 'all' ? 'selected' : ''}>All Pages (${ws.pageCount})</option>
              <option value="custom" ${o.scope === 'custom' ? 'selected' : ''}>Custom Range</option>
            </select>
            ${o.scope === 'custom' ? `<input class="input mono" id="opt-range" value="${U.escapeHtml(o.range)}" placeholder="1-3, 5">` : ''}
          </div>
        `;
        break;

      case 'jpg-to-pdf':
        ctaLabel = o.outputMode === 'separate'
          ? `Create ${ws.images.length} PDF${ws.images.length === 1 ? '' : 's'} (ZIP)`
          : `Create PDF (${ws.images.length} Page${ws.images.length === 1 ? '' : 's'})`;
        body = `
          <div class="field">
            <label class="field-label">Page Size</label>
            <select class="select" id="opt-psize">${paperSizeOptions(o.pageSize, true)}</select>
          </div>
          ${o.pageSize === 'custom' ? `
            <div class="field-row-3">
              <div class="field"><label class="field-label">Width</label><input class="input mono" type="number" id="opt-cw" value="${o.customW}"></div>
              <div class="field"><label class="field-label">Height</label><input class="input mono" type="number" id="opt-ch" value="${o.customH}"></div>
              <div class="field"><label class="field-label">Unit</label>
                <select class="select" id="opt-unit">
                  <option value="mm" ${o.unit === 'mm' ? 'selected' : ''}>mm</option>
                  <option value="cm" ${o.unit === 'cm' ? 'selected' : ''}>cm</option>
                  <option value="in" ${o.unit === 'in' ? 'selected' : ''}>in</option>
                  <option value="pt" ${o.unit === 'pt' ? 'selected' : ''}>pt</option>
                </select>
              </div>
            </div>` : ''}
          ${o.pageSize !== 'fit' ? `
            <div class="field">
              <label class="field-label">Orientation</label>
              <div class="segmented" id="opt-orient">
                <button class="seg-btn ${o.orientation === 'auto' ? 'active' : ''}" data-v="auto">Auto</button>
                <button class="seg-btn ${o.orientation === 'portrait' ? 'active' : ''}" data-v="portrait">Portrait</button>
                <button class="seg-btn ${o.orientation === 'landscape' ? 'active' : ''}" data-v="landscape">Landscape</button>
              </div>
            </div>
            <div class="field-row">
              <div class="field"><label class="field-label">Margin (mm)</label><input class="input mono" type="number" id="opt-margin" min="0" max="60" value="${o.margin}"></div>
              <div class="field"><label class="field-label">Image Fit</label>
                <select class="select" id="opt-fit">
                  <option value="contain" ${o.fitMode === 'contain' ? 'selected' : ''}>Contain (Fit)</option>
                  <option value="cover" ${o.fitMode === 'cover' ? 'selected' : ''}>Cover (Fill)</option>
                  <option value="stretch" ${o.fitMode === 'stretch' ? 'selected' : ''}>Stretch</option>
                </select>
              </div>
            </div>` : ''}
          <div class="field">
            <label class="field-label">JPEG Quality <span class="val" id="q-val">${o.quality}%</span></label>
            <input type="range" id="opt-quality" min="35" max="100" value="${o.quality}">
          </div>
          <div class="field">
            <label class="field-label">Output Mode</label>
            <div class="segmented" id="opt-outmode">
              <button class="seg-btn ${o.outputMode === 'single' ? 'active' : ''}" data-v="single">Single PDF</button>
              <button class="seg-btn ${o.outputMode === 'separate' ? 'active' : ''}" data-v="separate">Separate (ZIP)</button>
            </div>
          </div>
          ${o.outputMode === 'single' ? `
            <div class="field">
              <label class="field-label">Filename</label>
              <input class="input" id="opt-fname" value="${U.escapeHtml(o.filename)}">
            </div>` : ''}
        `;
        break;

      case 'pdf-to-word':
        ctaLabel = `Convert to Word (.docx)`;
        body = `
          <div class="choice-stack">
            <button class="choice-card ${o.mode === 'editable' ? 'active' : ''}" data-wmode="editable">
              <strong>Editable Document</strong><span>Extracts headings, paragraphs, bold/italic, bullets &amp; tables.</span>
            </button>
            <button class="choice-card ${o.mode === 'layout' ? 'active' : ''}" data-wmode="layout">
              <strong>Exact Visual Layout</strong><span>Best for brochures &amp; scanned PDFs (embeds crisp page images).</span>
            </button>
            <button class="choice-card ${o.mode === 'hybrid' ? 'active' : ''}" data-wmode="hybrid">
              <strong>Hybrid (Preview + Text)</strong><span>Page image followed by editable extracted text.</span>
            </button>
          </div>
          <div class="field">
            <label class="field-label">Pages</label>
            <select class="select" id="opt-scope">
              <option value="all" ${o.scope === 'all' ? 'selected' : ''}>All Pages (${ws.pageCount})</option>
              <option value="custom" ${o.scope === 'custom' ? 'selected' : ''}>Custom Range</option>
            </select>
            ${o.scope === 'custom' ? `<input class="input mono" id="opt-range" value="${U.escapeHtml(o.range)}" placeholder="1-3, 5">` : ''}
          </div>
          <label class="check-row"><input type="checkbox" id="opt-pbreaks" ${o.pageBreaks ? 'checked' : ''}> Preserve page breaks</label>
        `;
        break;

      case 'pdf-to-excel':
        ctaLabel = o.format === 'csv' ? 'Convert to CSV' : 'Convert to Excel (.xlsx)';
        body = `
          <div class="field">
            <label class="field-label">Output Format</label>
            <div class="segmented" id="opt-xfmt">
              <button class="seg-btn ${o.format === 'xlsx' ? 'active' : ''}" data-v="xlsx">Excel (.xlsx)</button>
              <button class="seg-btn ${o.format === 'csv' ? 'active' : ''}" data-v="csv">CSV (.csv)</button>
            </div>
          </div>
          <div class="choice-stack">
            <button class="choice-card ${o.mode === 'smart' ? 'active' : ''}" data-xmode="smart">
              <strong>Smart Table Columns</strong><span>Aligns columns &amp; numbers across rows (invoices, statements, tables).</span>
            </button>
            <button class="choice-card ${o.mode === 'lines' ? 'active' : ''}" data-xmode="lines">
              <strong>Row-by-Row Split</strong><span>Splits each line on column gaps without cross-row alignment.</span>
            </button>
          </div>
          <div class="field">
            <label class="field-label">Sheets Layout</label>
            <div class="segmented" id="opt-xsheet">
              <button class="seg-btn ${o.sheetMode === 'perPage' ? 'active' : ''}" data-v="perPage">Sheet per Page</button>
              <button class="seg-btn ${o.sheetMode === 'single' ? 'active' : ''}" data-v="single">Combine 1 Sheet</button>
            </div>
          </div>
          <div class="field">
            <label class="field-label">Pages</label>
            <select class="select" id="opt-scope">
              <option value="all" ${o.scope === 'all' ? 'selected' : ''}>All Pages (${ws.pageCount})</option>
              <option value="custom" ${o.scope === 'custom' ? 'selected' : ''}>Custom Range</option>
            </select>
            ${o.scope === 'custom' ? `<input class="input mono" id="opt-range" value="${U.escapeHtml(o.range)}" placeholder="1-3, 5">` : ''}
          </div>
          ${o.format === 'xlsx' ? `<label class="check-row"><input type="checkbox" id="opt-xnums" ${o.parseNumbers !== false ? 'checked' : ''}> Format numeric cells as Excel numbers</label>` : ''}
        `;
        break;

      case 'word-to-pdf':
        ctaLabel = `Convert to PDF`;
        body = `
          <div class="field">
            <label class="field-label">Paper Size</label>
            <select class="select" id="opt-psize">${paperSizeOptions(o.pageSize)}</select>
          </div>
          <div class="field-row">
            <div class="field"><label class="field-label">Margin (mm)</label><input class="input mono" type="number" id="opt-margin" min="4" max="40" value="${o.marginMm}"></div>
            <div class="field"><label class="field-label">Font Size (px)</label><input class="input mono" type="number" id="opt-fsize" min="9" max="20" value="${o.fontSize}"></div>
          </div>
        `;
        break;

      case 'pdf-to-text':
        ctaLabel = `Extract Text`;
        body = `
          <div class="field">
            <label class="field-label">Output Format</label>
            <div class="segmented" id="opt-tfmt">
              <button class="seg-btn ${o.format === 'txt' ? 'active' : ''}" data-v="txt">Plain Text (.txt)</button>
              <button class="seg-btn ${o.format === 'md' ? 'active' : ''}" data-v="md">Markdown (.md)</button>
            </div>
          </div>
          <label class="check-row"><input type="checkbox" id="opt-phead" ${o.pageHeaders ? 'checked' : ''}> Include page separators</label>
          <div class="field">
            <label class="field-label">Pages</label>
            <select class="select" id="opt-scope">
              <option value="all" ${o.scope === 'all' ? 'selected' : ''}>All Pages (${ws.pageCount})</option>
              <option value="custom" ${o.scope === 'custom' ? 'selected' : ''}>Custom Range</option>
            </select>
            ${o.scope === 'custom' ? `<input class="input mono" id="opt-range" value="${U.escapeHtml(o.range)}" placeholder="1-3">` : ''}
          </div>
        `;
        break;

      case 'text-to-pdf':
        ctaLabel = `Generate PDF`;
        body = `
          <div class="field">
            <label class="field-label">Paper Size</label>
            <select class="select" id="opt-psize">${paperSizeOptions(o.pageSize)}</select>
          </div>
          <div class="field-row">
            <div class="field"><label class="field-label">Font</label>
              <select class="select" id="opt-ffam">
                <option value="helvetica" ${o.fontFamily === 'helvetica' ? 'selected' : ''}>Helvetica (Sans)</option>
                <option value="times" ${o.fontFamily === 'times' ? 'selected' : ''}>Times (Serif)</option>
                <option value="courier" ${o.fontFamily === 'courier' ? 'selected' : ''}>Courier (Mono)</option>
              </select>
            </div>
            <div class="field"><label class="field-label">Size (pt)</label><input class="input mono" type="number" id="opt-fsize" min="7" max="28" step="0.5" value="${o.fontSize}"></div>
          </div>
          <div class="field-row">
            <div class="field"><label class="field-label">Margin (mm)</label><input class="input mono" type="number" id="opt-margin" min="5" max="50" value="${o.marginMm}"></div>
            <div class="field"><label class="field-label">Text Color</label><input type="color" id="opt-color" value="${o.color}"></div>
          </div>
          <label class="check-row"><input type="checkbox" id="opt-md" ${o.parseMarkdown ? 'checked' : ''}> Render Markdown (# Headings, - Lists)</label>
          <label class="check-row"><input type="checkbox" id="opt-pn" ${o.pageNumbers ? 'checked' : ''}> Add page numbers</label>
          <div class="field"><label class="field-label">Filename</label><input class="input" id="opt-fname" value="${U.escapeHtml(o.filename)}"></div>
        `;
        break;

      case 'resize': {
        const curSz = ws.pageSizes[ws.previewPage - 1];
        const target = o.pageSize === 'custom'
          ? { w: U.toPt(o.customW, o.unit), h: U.toPt(o.customH, o.unit) }
          : (U.PAPER_SIZES[o.pageSize] || U.PAPER_SIZES.a4);
        const tw = o.orientation === 'landscape' ? Math.max(target.w, target.h) : o.orientation === 'portrait' ? Math.min(target.w, target.h) : (curSz && curSz.widthPt > curSz.heightPt ? Math.max(target.w, target.h) : Math.min(target.w, target.h));
        const th = o.orientation === 'landscape' ? Math.min(target.w, target.h) : o.orientation === 'portrait' ? Math.max(target.w, target.h) : (curSz && curSz.widthPt > curSz.heightPt ? Math.min(target.w, target.h) : Math.max(target.w, target.h));
        ctaLabel = `Resize PDF`;
        body = `
          <div class="field">
            <label class="field-label">Target Paper Size</label>
            <select class="select" id="opt-psize">${paperSizeOptions(o.pageSize)}</select>
          </div>
          ${o.pageSize === 'custom' ? `
            <div class="field-row-3">
              <div class="field"><label class="field-label">Width</label><input class="input mono" type="number" id="opt-cw" min="1" value="${o.customW}"></div>
              <div class="field"><label class="field-label">Height</label><input class="input mono" type="number" id="opt-ch" min="1" value="${o.customH}"></div>
              <div class="field"><label class="field-label">Unit</label>
                <select class="select" id="opt-unit">
                  <option value="mm" ${o.unit === 'mm' ? 'selected' : ''}>mm</option>
                  <option value="cm" ${o.unit === 'cm' ? 'selected' : ''}>cm</option>
                  <option value="in" ${o.unit === 'in' ? 'selected' : ''}>in</option>
                  <option value="pt" ${o.unit === 'pt' ? 'selected' : ''}>pt</option>
                </select>
              </div>
            </div>` : `
            <div class="field">
              <label class="field-label">Display Unit</label>
              <div class="segmented" id="opt-unit-seg">
                <button class="seg-btn ${o.unit === 'mm' ? 'active' : ''}" data-v="mm">mm</button>
                <button class="seg-btn ${o.unit === 'cm' ? 'active' : ''}" data-v="cm">cm</button>
                <button class="seg-btn ${o.unit === 'in' ? 'active' : ''}" data-v="in">in</button>
                <button class="seg-btn ${o.unit === 'pt' ? 'active' : ''}" data-v="pt">pt</button>
              </div>
            </div>`}
          <div class="field">
            <label class="field-label">Orientation</label>
            <div class="segmented" id="opt-orient">
              <button class="seg-btn ${o.orientation === 'auto' ? 'active' : ''}" data-v="auto">Auto</button>
              <button class="seg-btn ${o.orientation === 'portrait' ? 'active' : ''}" data-v="portrait">Portrait</button>
              <button class="seg-btn ${o.orientation === 'landscape' ? 'active' : ''}" data-v="landscape">Landscape</button>
            </div>
          </div>
          <div class="field-row">
            <div class="field"><label class="field-label">Fit Mode</label>
              <select class="select" id="opt-fit">
                <option value="contain" ${o.fitMode === 'contain' ? 'selected' : ''}>Fit (Keep Ratio)</option>
                <option value="cover" ${o.fitMode === 'cover' ? 'selected' : ''}>Fill (Crop Excess)</option>
                <option value="stretch" ${o.fitMode === 'stretch' ? 'selected' : ''}>Stretch Exact</option>
              </select>
            </div>
            <div class="field"><label class="field-label">Margin (${o.unit})</label><input class="input mono" type="number" id="opt-margin" min="0" value="${o.margin}"></div>
          </div>
          <div class="field">
            <label class="field-label">Apply To</label>
            <select class="select" id="opt-scope">
              <option value="all" ${o.scope === 'all' ? 'selected' : ''}>All Pages (${ws.pageCount})</option>
              <option value="odd" ${o.scope === 'odd' ? 'selected' : ''}>Odd Pages</option>
              <option value="even" ${o.scope === 'even' ? 'selected' : ''}>Even Pages</option>
              <option value="custom" ${o.scope === 'custom' ? 'selected' : ''}>Custom Range</option>
            </select>
            ${o.scope === 'custom' ? `<input class="input mono" id="opt-range" value="${U.escapeHtml(o.range)}" placeholder="1-3, 5">` : ''}
          </div>
          <div class="inspector-summary">
            ${curSz ? `From: <strong>${U.formatDim(curSz.widthPt, curSz.heightPt, o.unit)}</strong><br>` : ''}
            To: <strong>${U.formatDim(tw, th, o.unit)}</strong> (Vector-exact)
          </div>
        `;
        break;
      }

      case 'compress': {
        const pdfPresets = [
          { v: 100, u: 'KB' }, { v: 200, u: 'KB' }, { v: 500, u: 'KB' },
          { v: 1, u: 'MB' }, { v: 2, u: 'MB' }, { v: 5, u: 'MB' }
        ];
        ctaLabel = o.mode === 'target' ? `Compress to ≤ ${o.targetSize} ${o.targetUnit}` : `Compress PDF`;
        body = `
          <div class="choice-stack">
            <button class="choice-card ${o.mode === 'target' ? 'active' : ''}" data-cmode="target">
              <strong>Exact Target Size <span>KB / MB</span></strong><span>Type the exact KB or MB limit you want to hit.</span>
            </button>
            <button class="choice-card ${o.mode === 'lossless' ? 'active' : ''}" data-cmode="lossless">
              <strong>Lossless Cleanup <span>Text Crisp</span></strong><span>Optimizes structure &amp; strips metadata while keeping vectors.</span>
            </button>
            <button class="choice-card ${o.mode === 'balanced' ? 'active' : ''}" data-cmode="balanced">
              <strong>Balanced (140 DPI) <span>Best</span></strong><span>Great readability with strong compression on heavy PDFs.</span>
            </button>
            <button class="choice-card ${o.mode === 'strong' ? 'active' : ''}" data-cmode="strong">
              <strong>Strong (105 DPI)</strong><span>Smaller files for email &amp; web uploads.</span>
            </button>
            <button class="choice-card ${o.mode === 'extreme' ? 'active' : ''}" data-cmode="extreme">
              <strong>Maximum (78 DPI)</strong><span>Smallest possible output size.</span>
            </button>
          </div>
          ${o.mode === 'target' ? `
            <div class="field">
              <label class="field-label">Maximum File Size</label>
              <div class="target-size-row">
                <input class="input mono" type="number" id="opt-target-size" min="1" step="any" value="${o.targetSize}" placeholder="e.g. 200">
                <select class="select mono" id="opt-target-unit">
                  <option value="KB" ${o.targetUnit === 'KB' ? 'selected' : ''}>KB</option>
                  <option value="MB" ${o.targetUnit === 'MB' ? 'selected' : ''}>MB</option>
                </select>
              </div>
              <div class="size-preset-row">
                ${pdfPresets.map(p => `<button type="button" class="size-chip ${Number(o.targetSize) === p.v && o.targetUnit === p.u ? 'active' : ''}" data-p-val="${p.v}" data-p-unit="${p.u}">${p.v} ${p.u}</button>`).join('')}
              </div>
              <span class="field-hint">Original size: <strong>${U.formatBytes(ws.singleFile.size)}</strong>. Automatically balances DPI &amp; quality to stay under your limit.</span>
            </div>
          ` : ''}
          ${o.mode === 'lossless' ? `<label class="check-row"><input type="checkbox" id="opt-strip" ${o.stripMetadata ? 'checked' : ''}> Strip unused metadata</label>` : `
            <div class="callout warn">Target / rasterize modes convert pages to compressed JPEGs if needed to meet your size limit.</div>
          `}
          <button type="button" class="btn btn-secondary btn-sm btn-block" id="switch-compress-img">${I('image')} Need to compress JPG / PNG? Open →</button>
        `;
        break;
      }

      case 'compress-image': {
        const imgPresets = [
          { v: 20, u: 'KB' }, { v: 50, u: 'KB' }, { v: 100, u: 'KB' },
          { v: 200, u: 'KB' }, { v: 500, u: 'KB' }, { v: 1, u: 'MB' }
        ];
        const totalImgSz = ws.images.reduce((s, x) => s + x.size, 0);
        ctaLabel = o.mode === 'target'
          ? `Compress ${ws.images.length} Image${ws.images.length > 1 ? 's' : ''} to ≤ ${o.targetSize} ${o.targetUnit}`
          : `Compress ${ws.images.length} Image${ws.images.length > 1 ? 's' : ''}`;
        body = `
          <div class="segmented" id="opt-ci-mode">
            <button class="seg-btn ${o.mode === 'target' ? 'active' : ''}" data-v="target">Target Size (KB / MB)</button>
            <button class="seg-btn ${o.mode === 'preset' ? 'active' : ''}" data-v="preset">Quality Slider</button>
          </div>
          ${o.mode === 'target' ? `
            <div class="field">
              <label class="field-label">Max Size per Image</label>
              <div class="target-size-row">
                <input class="input mono" type="number" id="opt-target-size" min="1" step="any" value="${o.targetSize}" placeholder="e.g. 100">
                <select class="select mono" id="opt-target-unit">
                  <option value="KB" ${o.targetUnit === 'KB' ? 'selected' : ''}>KB</option>
                  <option value="MB" ${o.targetUnit === 'MB' ? 'selected' : ''}>MB</option>
                </select>
              </div>
              <div class="size-preset-row">
                ${imgPresets.map(p => `<button type="button" class="size-chip ${Number(o.targetSize) === p.v && o.targetUnit === p.u ? 'active' : ''}" data-p-val="${p.v}" data-p-unit="${p.u}">${p.v} ${p.u}</button>`).join('')}
              </div>
              <span class="field-hint">Total input: <strong>${U.formatBytes(totalImgSz)}</strong> across ${ws.images.length} image${ws.images.length > 1 ? 's' : ''}.</span>
            </div>
          ` : `
            <div class="field">
              <label class="field-label">Quality <span class="val" id="q-val">${o.quality}%</span></label>
              <input type="range" id="opt-ci-quality" min="10" max="100" value="${o.quality}">
            </div>
            <div class="field">
              <label class="field-label">Max Width / Height</label>
              <select class="select" id="opt-ci-maxw">
                <option value="0" ${o.maxWidth == 0 ? 'selected' : ''}>Keep Original Resolution</option>
                <option value="1920" ${o.maxWidth == 1920 ? 'selected' : ''}>1920 px (Full HD)</option>
                <option value="1280" ${o.maxWidth == 1280 ? 'selected' : ''}>1280 px (HD Web)</option>
                <option value="1080" ${o.maxWidth == 1080 ? 'selected' : ''}>1080 px (Social)</option>
                <option value="800" ${o.maxWidth == 800 ? 'selected' : ''}>800 px (Small)</option>
              </select>
            </div>
          `}
          <div class="field">
            <label class="field-label">Output Format</label>
            <div class="segmented" id="opt-ci-fmt">
              <button class="seg-btn ${o.format === 'original' ? 'active' : ''}" data-v="original">Keep</button>
              <button class="seg-btn ${o.format === 'jpeg' ? 'active' : ''}" data-v="jpeg">JPG</button>
              <button class="seg-btn ${o.format === 'png' ? 'active' : ''}" data-v="png">PNG</button>
              <button class="seg-btn ${o.format === 'webp' ? 'active' : ''}" data-v="webp">WebP</button>
            </div>
          </div>
          ${o.mode === 'target' ? `
            <label class="check-row"><input type="checkbox" id="opt-png-fb" ${o.allowPngFallback ? 'checked' : ''}> Convert PNG to JPG if needed to hit KB target</label>
          ` : ''}
          <button type="button" class="btn btn-secondary btn-sm btn-block" id="switch-compress-pdf">${I('compress')} Need to compress a PDF? Open →</button>
        `;
        break;
      }

      case 'crop':
        ctaLabel = `Apply Crop`;
        body = `
          <div class="field">
            <label class="field-label">Unit</label>
            <div class="segmented" id="opt-unit-seg">
              <button class="seg-btn ${o.unit === 'mm' ? 'active' : ''}" data-v="mm">mm</button>
              <button class="seg-btn ${o.unit === 'in' ? 'active' : ''}" data-v="in">in</button>
              <button class="seg-btn ${o.unit === 'pt' ? 'active' : ''}" data-v="pt">pt</button>
            </div>
          </div>
          <div class="field-row">
            <div class="field"><label class="field-label">Top</label><input class="input mono" type="number" id="crop-top" min="0" step="0.5" value="${o.top}"></div>
            <div class="field"><label class="field-label">Bottom</label><input class="input mono" type="number" id="crop-bottom" min="0" step="0.5" value="${o.bottom}"></div>
          </div>
          <div class="field-row">
            <div class="field"><label class="field-label">Left</label><input class="input mono" type="number" id="crop-left" min="0" step="0.5" value="${o.left}"></div>
            <div class="field"><label class="field-label">Right</label><input class="input mono" type="number" id="crop-right" min="0" step="0.5" value="${o.right}"></div>
          </div>
          <div class="field">
            <label class="field-label">Apply To</label>
            <select class="select" id="opt-scope">
              <option value="all" ${o.scope === 'all' ? 'selected' : ''}>All Pages (${ws.pageCount})</option>
              <option value="odd" ${o.scope === 'odd' ? 'selected' : ''}>Odd Pages</option>
              <option value="even" ${o.scope === 'even' ? 'selected' : ''}>Even Pages</option>
              <option value="custom" ${o.scope === 'custom' ? 'selected' : ''}>Custom Range</option>
            </select>
            ${o.scope === 'custom' ? `<input class="input mono" id="opt-range" value="${U.escapeHtml(o.range)}" placeholder="1-3">` : ''}
          </div>
          <button class="btn btn-ghost btn-sm" id="crop-reset">Reset Crop Box</button>
        `;
        break;

      case 'nup':
        ctaLabel = `Create ${o.perSheet}-Up PDF`;
        body = `
          <div class="field">
            <label class="field-label">Pages per Sheet</label>
            <div class="segmented" id="opt-per">
              <button class="seg-btn ${o.perSheet == 2 ? 'active' : ''}" data-v="2">2</button>
              <button class="seg-btn ${o.perSheet == 4 ? 'active' : ''}" data-v="4">4</button>
              <button class="seg-btn ${o.perSheet == 6 ? 'active' : ''}" data-v="6">6</button>
              <button class="seg-btn ${o.perSheet == 9 ? 'active' : ''}" data-v="9">9</button>
            </div>
          </div>
          <div class="field">
            <label class="field-label">Sheet Size</label>
            <select class="select" id="opt-psize">${paperSizeOptions(o.pageSize)}</select>
          </div>
          <div class="field-row">
            <div class="field"><label class="field-label">Margin (mm)</label><input class="input mono" type="number" id="opt-margin" min="0" value="${o.marginMm}"></div>
            <div class="field"><label class="field-label">Gap (mm)</label><input class="input mono" type="number" id="opt-gap" min="0" value="${o.gapMm}"></div>
          </div>
          <label class="check-row"><input type="checkbox" id="opt-borders" ${o.drawBorders ? 'checked' : ''}> Draw thin frame around each page</label>
          <div class="inspector-summary">Output: <strong>${Math.ceil(ws.pageCount / o.perSheet)} sheet${Math.ceil(ws.pageCount / o.perSheet) > 1 ? 's' : ''}</strong> (from ${ws.pageCount} pages).</div>
        `;
        break;

      case 'watermark':
        ctaLabel = `Apply Watermark`;
        body = `
          <div class="segmented" id="opt-wm-type">
            <button class="seg-btn ${o.type === 'text' ? 'active' : ''}" data-v="text">Text</button>
            <button class="seg-btn ${o.type === 'image' ? 'active' : ''}" data-v="image">Image / Logo</button>
          </div>
          ${o.type === 'text' ? `
            <div class="field"><label class="field-label">Watermark Text</label><input class="input" id="opt-wm-text" value="${U.escapeHtml(o.text)}"></div>
            <div class="field-row">
              <div class="field"><label class="field-label">Font Size</label><input class="input mono" type="number" id="opt-wm-size" min="10" max="160" value="${o.fontSize}"></div>
              <div class="field"><label class="field-label">Color</label><input type="color" id="opt-wm-color" value="${o.color}"></div>
            </div>
          ` : `
            <div class="field">
              <label class="field-label">Logo Image (PNG / JPG)</label>
              <input class="input" type="file" id="opt-wm-file" accept="image/png,image/jpeg" style="padding:7px">
            </div>
            <div class="field">
              <label class="field-label">Image Width <span class="val">${o.imageScale}%</span></label>
              <input type="range" id="opt-wm-scale" min="10" max="90" value="${o.imageScale}">
            </div>
          `}
          <div class="field-row">
            <div class="field"><label class="field-label">Opacity <span class="val">${o.opacity}%</span></label><input type="range" id="opt-wm-op" min="5" max="100" value="${o.opacity}"></div>
            <div class="field"><label class="field-label">Angle <span class="val">${o.rotation}°</span></label><input type="range" id="opt-wm-rot" min="-90" max="90" value="${o.rotation}"></div>
          </div>
          <div class="field">
            <label class="field-label">Placement</label>
            <div style="display:flex;align-items:center;gap:14px">
              <div class="pos-grid" id="wm-pos-grid">
                ${['tl','tc','tr','ml','mc','mr','bl','bc','br'].map(k => `<button class="pos-cell ${o.position === k ? 'active' : ''}" data-pos="${k}" title="${k}"></button>`).join('')}
              </div>
              <button class="btn btn-sm ${o.position === 'tiled' ? 'btn-primary' : 'btn-secondary'}" id="wm-tile-btn">Tiled Pattern</button>
            </div>
          </div>
        `;
        break;

      case 'page-numbers':
        ctaLabel = `Add Page Numbers`;
        body = `
          <div class="field">
            <label class="field-label">Format</label>
            <select class="select" id="opt-pn-fmt">
              <option value="pageOf" ${o.format === 'pageOf' ? 'selected' : ''}>Page 1 of ${ws.pageCount}</option>
              <option value="page" ${o.format === 'page' ? 'selected' : ''}>Page 1</option>
              <option value="num" ${o.format === 'num' ? 'selected' : ''}>1</option>
              <option value="slash" ${o.format === 'slash' ? 'selected' : ''}>1 / ${ws.pageCount}</option>
              <option value="roman" ${o.format === 'roman' ? 'selected' : ''}>i, ii, iii</option>
              <option value="custom" ${o.format === 'custom' ? 'selected' : ''}>Custom Template...</option>
            </select>
          </div>
          ${o.format === 'custom' ? `<div class="field"><label class="field-label">Template</label><input class="input" id="opt-pn-tpl" value="${U.escapeHtml(o.template)}"><span class="field-hint">Use {n} and {total}.</span></div>` : ''}
          <div class="field">
            <label class="field-label">Position</label>
            <div class="field-row-3">
              ${[['tl','Top L'],['tc','Top C'],['tr','Top R'],['bl','Bot L'],['bc','Bot C'],['br','Bot R']].map(([k, lbl]) =>
                `<button class="btn btn-sm ${o.position === k ? 'btn-primary' : 'btn-secondary'}" data-pn-pos="${k}">${lbl}</button>`
              ).join('')}
            </div>
          </div>
          <div class="field-row">
            <div class="field"><label class="field-label">Size (pt)</label><input class="input mono" type="number" id="opt-pn-size" min="7" max="24" value="${o.fontSize}"></div>
            <div class="field"><label class="field-label">Start #</label><input class="input mono" type="number" id="opt-pn-start" min="1" value="${o.startNum}"></div>
          </div>
          <div class="field-row">
            <div class="field"><label class="field-label">Margin (mm)</label><input class="input mono" type="number" id="opt-pn-margin" min="3" max="35" value="${o.marginMm}"></div>
            <div class="field"><label class="field-label">Color</label><input type="color" id="opt-pn-color" value="${o.color}"></div>
          </div>
          <label class="check-row"><input type="checkbox" id="opt-pn-skip" ${o.skipFirst ? 'checked' : ''}> Skip first page (cover)</label>
          <label class="check-row"><input type="checkbox" id="opt-pn-bold" ${o.bold ? 'checked' : ''}> Bold text</label>
        `;
        break;

      case 'sign':
        ctaLabel = `Save Signed PDF`;
        body = `
          <div class="inspector-summary">
            <strong>${ws.annotations.length}</strong> element${ws.annotations.length === 1 ? '' : 's'} placed across this document.
          </div>
          <p class="field-hint">Use the toolbar above the page to add a drawn/typed signature, text, date, checkmark, highlight, box, or whiteout. Drag items to move and drag the bottom-right handle to resize.</p>
          ${ws.annotations.length ? `<button class="btn btn-danger-ghost btn-sm" id="sign-clear-all">${I('trash')} Clear All Elements</button>` : ''}
        `;
        break;

      case 'protect':
        ctaLabel = `Encrypt & Save PDF`;
        body = `
          <div class="field">
            <label class="field-label">Open Password (Required)</label>
            <input class="input" type="password" id="opt-pwd" value="${U.escapeHtml(o.userPassword)}" placeholder="Enter strong password">
          </div>
          <div class="field">
            <label class="field-label">Owner Password (Optional)</label>
            <input class="input" type="password" id="opt-opwd" value="${U.escapeHtml(o.ownerPassword)}" placeholder="Defaults to Open Password">
          </div>
          <div class="divider"></div>
          <div class="field-label">Permissions</div>
          <label class="check-row"><input type="checkbox" id="perm-print" ${o.allowPrint ? 'checked' : ''}> Allow printing</label>
          <label class="check-row"><input type="checkbox" id="perm-copy" ${o.allowCopy ? 'checked' : ''}> Allow copying text/images</label>
          <label class="check-row"><input type="checkbox" id="perm-mod" ${o.allowModify ? 'checked' : ''}> Allow editing/modifying</label>
          <label class="check-row"><input type="checkbox" id="perm-annot" ${o.allowAnnotate ? 'checked' : ''}> Allow annotations &amp; forms</label>
        `;
        break;

      case 'unlock':
        ctaLabel = `Unlock PDF`;
        body = `
          <div class="field">
            <label class="field-label">Current PDF Password</label>
            <input class="input" type="password" id="opt-upwd" value="${U.escapeHtml(o.password)}" placeholder="Enter password to decrypt">
          </div>
          <div class="callout">Only unlock PDFs you own or have permission to access. Processed 100% locally.</div>
        `;
        break;

      case 'metadata':
        ctaLabel = `Save Updated Metadata`;
        body = `
          <div class="field"><label class="field-label">Title</label><input class="input" id="meta-title" value="${U.escapeHtml(o.title)}"></div>
          <div class="field"><label class="field-label">Author</label><input class="input" id="meta-author" value="${U.escapeHtml(o.author)}"></div>
          <div class="field"><label class="field-label">Subject</label><input class="input" id="meta-subject" value="${U.escapeHtml(o.subject)}"></div>
          <div class="field"><label class="field-label">Keywords (comma-separated)</label><input class="input" id="meta-keywords" value="${U.escapeHtml(o.keywords)}"></div>
          <div class="field"><label class="field-label">Creator</label><input class="input" id="meta-creator" value="${U.escapeHtml(o.creator)}"></div>
          <button class="btn btn-secondary btn-sm" id="meta-strip-btn">${I('trash')} Strip All Metadata</button>
        `;
        break;
    }

    const runDisabled = ws.busy || (tool.id === 'sign' && ws.annotations.length === 0) || (tool.id === 'delete-pages' && ws.deleteSet.size === 0);

    el.innerHTML = `
      <h2 class="inspector-title">Settings</h2>
      ${body}
      <div class="divider"></div>
      <div id="ws-progress-host" ${ws.busy ? '' : 'hidden'}>
        <div class="progress-wrap">
          <div class="progress-label"><span id="prog-text">${U.escapeHtml(ws.progressLabel || 'Processing...')}</span><span class="mono" id="prog-pct">${Math.round(ws.progress * 100)}%</span></div>
          <div class="progress-bar"><div class="progress-fill" id="prog-fill" style="width:${Math.round(ws.progress * 100)}%"></div></div>
        </div>
      </div>
      <button class="btn btn-primary btn-lg btn-block" id="run-tool-btn" ${runDisabled ? 'disabled' : ''}>
        ${I(tool.icon)} ${U.escapeHtml(ctaLabel)}
      </button>
    `;

    bindInspectorEvents(el, tool, ws);
    document.getElementById('run-tool-btn').onclick = () => runTool(tool, ws);
  }

  function bindInspectorEvents(el, tool, ws) {
    const o = ws.opts;
    const on = (sel, evt, fn) => { const x = el.querySelector(sel); if (x) x.addEventListener(evt, fn); };
    const reLive = () => refreshLiveOverlay(tool, ws);

    // Segmented controls helper
    const bindSeg = (id, key, after) => {
      el.querySelectorAll(`${id} .seg-btn`).forEach(btn => {
        btn.onclick = () => {
          o[key] = btn.dataset.v;
          if (after) after(btn.dataset.v);
        };
      });
    };

    if (tool.id === 'merge') {
      on('#opt-norm', 'change', e => { o.normalizeSize = e.target.value; });
      on('#opt-fname', 'input', e => { o.filename = e.target.value; });
    }
    if (tool.id === 'split') {
      el.querySelectorAll('[data-smode]').forEach(b => b.onclick = () => { o.mode = b.dataset.smode; renderWorkspace(); });
      on('#opt-ranges', 'input', e => { o.ranges = e.target.value; });
      on('#opt-merge-ranges', 'change', e => { o.mergeRanges = e.target.checked; });
      on('#opt-everyn', 'input', e => { o.everyN = e.target.value; });
    }
    if (tool.id === 'organize') {
      on('#org-reverse', 'click', () => {
        if (ws.pageDescriptors.length < 2) return;
        ws.pageDescriptors.reverse();
        ws.result = null;
        renderWorkspace();
      });
      on('#org-reset', 'click', () => {
        ws.pageDescriptors = Array.from({ length: ws.pageCount }, (_, i) => ({ id: U.uid('pg'), srcPage: i + 1, rotation: 0, isBlank: false }));
        ws.result = null;
        renderWorkspace();
      });
    }
    if (tool.id === 'rotate') {
      on('#rot-odd', 'click', () => { for (let p = 1; p <= ws.pageCount; p += 2) ws.rotations[p] = ((ws.rotations[p] || 0) + 90) % 360; renderWorkspace(); });
      on('#rot-even', 'click', () => { for (let p = 2; p <= ws.pageCount; p += 2) ws.rotations[p] = ((ws.rotations[p] || 0) + 90) % 360; renderWorkspace(); });
      on('#rot-180', 'click', () => { for (let p = 1; p <= ws.pageCount; p++) ws.rotations[p] = ((ws.rotations[p] || 0) + 180) % 360; renderWorkspace(); });
      on('#rot-reset', 'click', () => { ws.rotations = {}; renderWorkspace(); });
    }
    if (tool.id === 'delete-pages') {
      on('#opt-del-range', 'input', e => {
        o.rangeInput = e.target.value;
        const parsed = U.parsePageRanges(o.rangeInput, ws.pageCount);
        if (!parsed.error) {
          ws.deleteSet = new Set(parsed.flat);
          document.querySelectorAll('#page-thumb-grid .thumb-card[data-page]').forEach(c => {
            const del = ws.deleteSet.has(+c.dataset.page);
            c.classList.toggle('marked-delete', del);
            const ck = c.querySelector('.thumb-check');
            if (ck) ck.innerHTML = del ? I('x') : '';
          });
          const btn = document.getElementById('run-tool-btn');
          if (btn) { btn.disabled = ws.deleteSet.size === 0; btn.innerHTML = `${I(tool.icon)} Remove ${ws.deleteSet.size} Page(s)`; }
        }
      });
    }
    if (tool.id === 'pdf-to-jpg') {
      bindSeg('#opt-img-fmt', 'format', () => renderInspector(el, tool, ws));
      on('#opt-dpi', 'change', e => { o.dpi = +e.target.value; });
      on('#opt-quality', 'input', e => { o.quality = +e.target.value; el.querySelector('#q-val').textContent = `${o.quality}%`; });
      on('#opt-trans', 'change', e => { o.transparent = e.target.checked; });
      on('#opt-scope', 'change', e => { o.scope = e.target.value; renderInspector(el, tool, ws); });
      on('#opt-range', 'input', e => { o.range = e.target.value; });
    }
    if (tool.id === 'jpg-to-pdf') {
      on('#opt-psize', 'change', e => { o.pageSize = e.target.value; renderInspector(el, tool, ws); });
      on('#opt-cw', 'input', e => { o.customW = +e.target.value; });
      on('#opt-ch', 'input', e => { o.customH = +e.target.value; });
      on('#opt-unit', 'change', e => { o.unit = e.target.value; });
      bindSeg('#opt-orient', 'orientation', () => renderInspector(el, tool, ws));
      on('#opt-margin', 'input', e => { o.margin = +e.target.value; });
      on('#opt-fit', 'change', e => { o.fitMode = e.target.value; });
      on('#opt-quality', 'input', e => { o.quality = +e.target.value; el.querySelector('#q-val').textContent = `${o.quality}%`; });
      bindSeg('#opt-outmode', 'outputMode', () => renderInspector(el, tool, ws));
      on('#opt-fname', 'input', e => { o.filename = e.target.value; });
    }
    if (tool.id === 'pdf-to-word') {
      el.querySelectorAll('[data-wmode]').forEach(b => b.onclick = () => { o.mode = b.dataset.wmode; renderInspector(el, tool, ws); });
      on('#opt-scope', 'change', e => { o.scope = e.target.value; renderInspector(el, tool, ws); });
      on('#opt-range', 'input', e => { o.range = e.target.value; });
      on('#opt-pbreaks', 'change', e => { o.pageBreaks = e.target.checked; });
    }
    if (tool.id === 'pdf-to-excel') {
      bindSeg('#opt-xfmt', 'format', () => renderInspector(el, tool, ws));
      el.querySelectorAll('[data-xmode]').forEach(b => b.onclick = () => { o.mode = b.dataset.xmode; renderInspector(el, tool, ws); });
      bindSeg('#opt-xsheet', 'sheetMode', () => renderInspector(el, tool, ws));
      on('#opt-scope', 'change', e => { o.scope = e.target.value; renderInspector(el, tool, ws); });
      on('#opt-range', 'input', e => { o.range = e.target.value; });
      on('#opt-xnums', 'change', e => { o.parseNumbers = e.target.checked; });
    }
    if (tool.id === 'word-to-pdf') {
      on('#opt-psize', 'change', e => { o.pageSize = e.target.value; });
      on('#opt-margin', 'input', e => { o.marginMm = +e.target.value; });
      on('#opt-fsize', 'input', e => { o.fontSize = +e.target.value; });
    }
    if (tool.id === 'pdf-to-text') {
      bindSeg('#opt-tfmt', 'format', () => renderInspector(el, tool, ws));
      on('#opt-phead', 'change', e => { o.pageHeaders = e.target.checked; });
      on('#opt-scope', 'change', e => { o.scope = e.target.value; renderInspector(el, tool, ws); });
      on('#opt-range', 'input', e => { o.range = e.target.value; });
    }
    if (tool.id === 'text-to-pdf') {
      on('#opt-psize', 'change', e => { o.pageSize = e.target.value; });
      on('#opt-ffam', 'change', e => { o.fontFamily = e.target.value; });
      on('#opt-fsize', 'input', e => { o.fontSize = +e.target.value; });
      on('#opt-margin', 'input', e => { o.marginMm = +e.target.value; });
      on('#opt-color', 'input', e => { o.color = e.target.value; });
      on('#opt-md', 'change', e => { o.parseMarkdown = e.target.checked; });
      on('#opt-pn', 'change', e => { o.pageNumbers = e.target.checked; });
      on('#opt-fname', 'input', e => { o.filename = e.target.value; });
    }
    if (tool.id === 'resize') {
      const convertResizeUnit = (nextUnit) => {
        const prevUnit = o.unit;
        if (prevUnit === nextUnit) return;
        const dp = nextUnit === 'in' ? 2 : nextUnit === 'cm' ? 1 : 0;
        o.customW = Number(U.fromPt(U.toPt(o.customW, prevUnit), nextUnit).toFixed(dp));
        o.customH = Number(U.fromPt(U.toPt(o.customH, prevUnit), nextUnit).toFixed(dp));
        o.margin = Number(U.fromPt(U.toPt(o.margin, prevUnit), nextUnit).toFixed(dp));
        o.marginUnit = nextUnit;
        o.unit = nextUnit;
        reLive();
        renderInspector(el, tool, ws);
      };
      on('#opt-psize', 'change', e => { o.pageSize = e.target.value; renderInspector(el, tool, ws); });
      on('#opt-cw', 'input', e => { o.customW = +e.target.value; renderInspector(el, tool, ws); });
      on('#opt-ch', 'input', e => { o.customH = +e.target.value; renderInspector(el, tool, ws); });
      on('#opt-unit', 'change', e => convertResizeUnit(e.target.value));
      el.querySelectorAll('#opt-unit-seg .seg-btn').forEach(btn => {
        btn.onclick = () => convertResizeUnit(btn.dataset.v);
      });
      bindSeg('#opt-orient', 'orientation', () => renderInspector(el, tool, ws));
      on('#opt-fit', 'change', e => { o.fitMode = e.target.value; });
      on('#opt-margin', 'input', e => { o.margin = +e.target.value; o.marginUnit = o.unit; });
      on('#opt-scope', 'change', e => { o.scope = e.target.value; renderInspector(el, tool, ws); });
      on('#opt-range', 'input', e => { o.range = e.target.value; });
    }
    if (tool.id === 'compress') {
      const syncCta = () => {
        const btn = document.getElementById('run-tool-btn');
        if (btn && o.mode === 'target') {
          btn.innerHTML = `${I(tool.icon)} Compress to ≤ ${o.targetSize} ${o.targetUnit}`;
        }
        el.querySelectorAll('.size-chip').forEach(ch => {
          ch.classList.toggle('active', Number(o.targetSize) === Number(ch.dataset.pVal) && o.targetUnit === ch.dataset.pUnit);
        });
      };
      el.querySelectorAll('[data-cmode]').forEach(b => b.onclick = () => { o.mode = b.dataset.cmode; renderInspector(el, tool, ws); });
      on('#opt-strip', 'change', e => { o.stripMetadata = e.target.checked; });
      on('#opt-target-size', 'input', e => { o.targetSize = e.target.value; syncCta(); });
      on('#opt-target-unit', 'change', e => { o.targetUnit = e.target.value; syncCta(); });
      el.querySelectorAll('.size-chip').forEach(ch => ch.onclick = () => {
        o.targetSize = Number(ch.dataset.pVal);
        o.targetUnit = ch.dataset.pUnit;
        const inp = el.querySelector('#opt-target-size');
        const sel = el.querySelector('#opt-target-unit');
        if (inp) inp.value = o.targetSize;
        if (sel) sel.value = o.targetUnit;
        syncCta();
      });
      on('#switch-compress-img', 'click', () => navigate('#/compress-image'));
    }
    if (tool.id === 'compress-image') {
      const syncCta = () => {
        const btn = document.getElementById('run-tool-btn');
        if (btn && o.mode === 'target') {
          btn.innerHTML = `${I(tool.icon)} Compress ${ws.images.length} Image${ws.images.length > 1 ? 's' : ''} to ≤ ${o.targetSize} ${o.targetUnit}`;
        }
        el.querySelectorAll('.size-chip').forEach(ch => {
          ch.classList.toggle('active', Number(o.targetSize) === Number(ch.dataset.pVal) && o.targetUnit === ch.dataset.pUnit);
        });
      };
      bindSeg('#opt-ci-mode', 'mode', () => renderInspector(el, tool, ws));
      bindSeg('#opt-ci-fmt', 'format', () => renderInspector(el, tool, ws));
      on('#opt-target-size', 'input', e => { o.targetSize = e.target.value; syncCta(); });
      on('#opt-target-unit', 'change', e => { o.targetUnit = e.target.value; syncCta(); });
      el.querySelectorAll('.size-chip').forEach(ch => ch.onclick = () => {
        o.targetSize = Number(ch.dataset.pVal);
        o.targetUnit = ch.dataset.pUnit;
        const inp = el.querySelector('#opt-target-size');
        const sel = el.querySelector('#opt-target-unit');
        if (inp) inp.value = o.targetSize;
        if (sel) sel.value = o.targetUnit;
        syncCta();
      });
      on('#opt-ci-quality', 'input', e => { o.quality = +e.target.value; el.querySelector('#q-val').textContent = `${o.quality}%`; });
      on('#opt-ci-maxw', 'change', e => { o.maxWidth = +e.target.value; });
      on('#opt-png-fb', 'change', e => { o.allowPngFallback = e.target.checked; });
      on('#switch-compress-pdf', 'click', () => navigate('#/compress'));
    }
    if (tool.id === 'crop') {
      el.querySelectorAll('#opt-unit-seg .seg-btn').forEach(btn => {
        btn.onclick = () => {
          const prevUnit = o.unit;
          const nextUnit = btn.dataset.v;
          if (prevUnit !== nextUnit) {
            const dp = nextUnit === 'in' ? 2 : 1;
            ['top', 'bottom', 'left', 'right'].forEach(k => {
              o[k] = Number(U.fromPt(U.toPt(o[k], prevUnit), nextUnit).toFixed(dp));
            });
            o.unit = nextUnit;
            reLive();
            renderInspector(el, tool, ws);
          }
        };
      });
      ['top', 'bottom', 'left', 'right'].forEach(k => {
        on(`#crop-${k}`, 'input', e => { o[k] = Math.max(0, Number(e.target.value) || 0); reLive(); });
      });
      on('#opt-scope', 'change', e => { o.scope = e.target.value; renderInspector(el, tool, ws); });
      on('#opt-range', 'input', e => { o.range = e.target.value; });
      on('#crop-reset', 'click', () => { o.top = o.right = o.bottom = o.left = 0; reLive(); renderInspector(el, tool, ws); });
    }
    if (tool.id === 'nup') {
      bindSeg('#opt-per', 'perSheet', (v) => { o.perSheet = +v; renderInspector(el, tool, ws); });
      on('#opt-psize', 'change', e => { o.pageSize = e.target.value; });
      on('#opt-margin', 'input', e => { o.marginMm = +e.target.value; });
      on('#opt-gap', 'input', e => { o.gapMm = +e.target.value; });
      on('#opt-borders', 'change', e => { o.drawBorders = e.target.checked; });
    }
    if (tool.id === 'watermark') {
      bindSeg('#opt-wm-type', 'type', () => { reLive(); renderInspector(el, tool, ws); });
      on('#opt-wm-text', 'input', e => { o.text = e.target.value; reLive(); });
      on('#opt-wm-size', 'input', e => { o.fontSize = +e.target.value; reLive(); });
      on('#opt-wm-color', 'input', e => { o.color = e.target.value; reLive(); });
      on('#opt-wm-op', 'input', e => { o.opacity = +e.target.value; reLive(); e.target.previousElementSibling.querySelector('.val').textContent = `${o.opacity}%`; });
      on('#opt-wm-rot', 'input', e => { o.rotation = +e.target.value; reLive(); e.target.previousElementSibling.querySelector('.val').textContent = `${o.rotation}°`; });
      on('#opt-wm-scale', 'input', e => { o.imageScale = +e.target.value; reLive(); e.target.previousElementSibling.querySelector('.val').textContent = `${o.imageScale}%`; });
      on('#opt-wm-file', 'change', async e => {
        const f = e.target.files[0]; if (!f) return;
        o.imageBytes = await U.readFileAsUint8(f);
        o.imageType = f.type === 'image/png' ? 'png' : 'jpg';
        o.imageUrl = await U.readFileAsDataUrl(f);
        reLive();
      });
      el.querySelectorAll('#wm-pos-grid .pos-cell').forEach(b => b.onclick = () => {
        o.position = b.dataset.pos; reLive(); renderInspector(el, tool, ws);
      });
      on('#wm-tile-btn', 'click', () => { o.position = 'tiled'; reLive(); renderInspector(el, tool, ws); });
    }
    if (tool.id === 'page-numbers') {
      on('#opt-pn-fmt', 'change', e => { o.format = e.target.value; reLive(); renderInspector(el, tool, ws); });
      on('#opt-pn-tpl', 'input', e => { o.template = e.target.value; reLive(); });
      el.querySelectorAll('[data-pn-pos]').forEach(b => b.onclick = () => { o.position = b.dataset.pnPos; reLive(); renderInspector(el, tool, ws); });
      on('#opt-pn-size', 'input', e => { o.fontSize = +e.target.value; reLive(); });
      on('#opt-pn-start', 'input', e => { o.startNum = +e.target.value; reLive(); });
      on('#opt-pn-margin', 'input', e => { o.marginMm = +e.target.value; reLive(); });
      on('#opt-pn-color', 'input', e => { o.color = e.target.value; reLive(); });
      on('#opt-pn-skip', 'change', e => { o.skipFirst = e.target.checked; reLive(); });
      on('#opt-pn-bold', 'change', e => { o.bold = e.target.checked; reLive(); });
    }
    if (tool.id === 'sign') {
      on('#sign-clear-all', 'click', () => { ws.annotations = []; ws.selectedAnnotId = null; reLive(); renderInspector(el, tool, ws); });
    }
    if (tool.id === 'protect') {
      on('#opt-pwd', 'input', e => { o.userPassword = e.target.value; });
      on('#opt-opwd', 'input', e => { o.ownerPassword = e.target.value; });
      on('#perm-print', 'change', e => { o.allowPrint = e.target.checked; });
      on('#perm-copy', 'change', e => { o.allowCopy = e.target.checked; });
      on('#perm-mod', 'change', e => { o.allowModify = e.target.checked; });
      on('#perm-annot', 'change', e => { o.allowAnnotate = e.target.checked; });
    }
    if (tool.id === 'unlock') {
      on('#opt-upwd', 'input', e => { o.password = e.target.value; });
    }
    if (tool.id === 'metadata') {
      on('#meta-title', 'input', e => { o.title = e.target.value; });
      on('#meta-author', 'input', e => { o.author = e.target.value; });
      on('#meta-subject', 'input', e => { o.subject = e.target.value; });
      on('#meta-keywords', 'input', e => { o.keywords = e.target.value; });
      on('#meta-creator', 'input', e => { o.creator = e.target.value; });
      on('#meta-strip-btn', 'click', () => runTool(tool, ws, { stripAll: true }));
    }
  }

  // ── Execution Controller ──────────────────────────────────────────────────
  async function runTool(tool, ws, extra = {}) {
    if (ws.busy) return;
    ws.busy = true;
    ws.error = null;
    const oldErr = document.getElementById('ws-error-banner');
    if (oldErr) oldErr.remove();
    ws.progress = 0.04;
    ws.progressLabel = 'Working...';

    const progHost = document.getElementById('ws-progress-host');
    const progFill = document.getElementById('prog-fill');
    const progPct = document.getElementById('prog-pct');
    const runBtn = document.getElementById('run-tool-btn');
    if (progHost) progHost.hidden = false;
    if (runBtn) runBtn.disabled = true;

    const onProgress = (p) => {
      const pct = Math.max(4, Math.min(100, Math.round(p * 100)));
      ws.progress = p;
      if (progFill) progFill.style.width = `${pct}%`;
      if (progPct) progPct.textContent = `${pct}%`;
    };

    try {
      await ensureToolDeps(tool.id);
      let res = null;
      const o = ws.opts;
      const f = ws.singleFile;

      switch (tool.id) {
        case 'merge':
          if (ws.files.length < 2) throw new Error('Add at least 2 PDF files to merge.');
          res = await PE.mergePdfs(ws.files, { normalizeSize: o.normalizeSize, marginPt: U.toPt(o.marginMm, 'mm'), filename: o.filename }, onProgress);
          break;
        case 'split':
          res = await PE.splitPdf(f.bytes, f.name, { ...o, selectedPages: Array.from(ws.selectedPages) }, onProgress);
          break;
        case 'organize':
          res = await PE.organizePdf(f.bytes, f.name, ws.pageDescriptors, onProgress);
          break;
        case 'rotate':
          res = await PE.rotatePdf(f.bytes, f.name, ws.rotations, onProgress);
          break;
        case 'delete-pages':
          res = await PE.deletePages(f.bytes, f.name, Array.from(ws.deleteSet), onProgress);
          break;
        case 'pdf-to-jpg':
          res = await PE.pdfToImages(ws.pdfJsDoc, f.name, o, onProgress);
          break;
        case 'jpg-to-pdf':
          res = await PE.imagesToPdf(ws.images, o, onProgress);
          break;
        case 'pdf-to-word':
          res = await PE.pdfToWord(ws.pdfJsDoc, f.name, o, onProgress);
          break;
        case 'pdf-to-excel':
          res = await PE.pdfToExcel(ws.pdfJsDoc, f.name, o, onProgress);
          break;
        case 'word-to-pdf':
          res = await PE.wordToPdf(ws.docxFile, o, onProgress);
          break;
        case 'pdf-to-text':
          res = await PE.pdfToText(ws.pdfJsDoc, f.name, o, onProgress);
          ws.extractedText = res.text;
          break;
        case 'text-to-pdf':
          if (!(o.text || '').trim()) throw new Error('Enter some text or Markdown before generating the PDF.');
          res = await PE.textToPdf(o.text, o, onProgress);
          break;
        case 'resize':
          res = await PE.resizePdf(f.bytes, f.name, o, onProgress);
          break;
        case 'compress':
          res = await PE.compressPdf(f.bytes, ws.pdfJsDoc, f.name, o, onProgress);
          break;
        case 'compress-image':
          res = await PE.compressImages(ws.images, o, onProgress);
          break;
        case 'crop':
          res = await PE.cropPdf(f.bytes, f.name, {
            top: U.toPt(o.top, o.unit),
            right: U.toPt(o.right, o.unit),
            bottom: U.toPt(o.bottom, o.unit),
            left: U.toPt(o.left, o.unit)
          }, o, onProgress);
          break;
        case 'nup':
          res = await PE.nupPdf(f.bytes, f.name, o, onProgress);
          break;
        case 'watermark':
          res = await PE.watermarkPdf(f.bytes, f.name, o, onProgress);
          break;
        case 'page-numbers':
          res = await PE.addPageNumbers(f.bytes, f.name, o, onProgress);
          break;
        case 'sign':
          res = await PE.applyAnnotations(f.bytes, f.name, ws.annotations, onProgress);
          break;
        case 'protect':
          res = await PE.protectPdf(f.bytes, f.name, o, onProgress);
          break;
        case 'unlock':
          res = await PE.unlockPdf(f.bytes, f.name, o.password, onProgress);
          break;
        case 'metadata':
          res = await PE.updateMetadata(f.bytes, f.name, o, !!extra.stripAll);
          break;
      }

      onProgress(1);
      ws.result = res;
      U.toast(`Done! ${res.filename} is ready.`, 'success');
    } catch (err) {
      ws.error = U.friendlyPdfError(err);
      U.toast(ws.error, 'error', 4800);
    } finally {
      ws.busy = false;
      if (tool.id === 'pdf-to-text' && ws.extractedText) {
        renderWorkspace();
      } else {
        const resHost = document.getElementById('ws-result-host');
        if (progHost) progHost.hidden = true;
        if (runBtn) runBtn.disabled = false;
        if (ws.error) {
          renderWorkspace();
        } else if (resHost && ws.result) {
          renderResultPanel(resHost, tool, ws);
          resHost.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
      }
    }
  }

  // ── Result Card with Preview & Tool Chaining ──────────────────────────────
  function renderResultPanel(host, tool, ws) {
    const r = ws.result;
    if (!host || !r) return;

    const origSize = r.originalSize || (ws.singleFile ? ws.singleFile.size : (ws.files.length ? ws.files.reduce((s, x) => s + x.size, 0) : null));
    const afterSize = r.totalOutSize || r.blob.size;
    const isCompressTool = tool.id === 'compress' || tool.id === 'compress-image';
    const deltaHtml = (isCompressTool && origSize && afterSize)
      ? (() => {
          const pct = Math.round((1 - afterSize / origSize) * 100);
          return pct > 0
            ? `<span class="metric-chip good">${U.formatBytes(origSize)} → ${U.formatBytes(afterSize)} (-${pct}%)</span>`
            : `<span class="metric-chip">${U.formatBytes(origSize)} → ${U.formatBytes(afterSize)}</span>`;
        })()
      : `<span class="metric-chip">${U.formatBytes(r.blob.size)}</span>`;
    const targetChip = (isCompressTool && r.targetBytes)
      ? `<span class="metric-chip ${r.targetHit ? 'good' : ''}">Target: ${U.formatBytes(r.targetBytes)} ${r.targetHit ? '✓' : '(Closest)'}</span>`
      : '';
    const imgBreakdownHtml = (tool.id === 'compress-image' && r.images && r.images.length)
      ? `<div class="compress-results-list">
           ${r.images.map(im => {
             const p = im.origSize > 0 ? Math.round((1 - im.newSize / im.origSize) * 100) : 0;
             return `<div class="compress-res-row">
               <span class="fname" title="${U.escapeHtml(im.name)}">${U.escapeHtml(im.name)}</span>
               <span class="sizes">
                 ${U.formatBytes(im.origSize)} → <strong>${U.formatBytes(im.newSize)}</strong>
                 ${p > 0 ? `(-${p}%)` : ''}
                 <span style="opacity:.7">· ${im.width}×${im.height}</span>
                 ${r.targetBytes ? `<span class="${im.targetHit ? 'badge-hit' : 'badge-miss'}">${im.targetHit ? 'Under Target' : 'Closest'}</span>` : ''}
               </span>
             </div>`;
           }).join('')}
         </div>`
      : '';

    const canPreview = r.mime === 'application/pdf' || (r.images && r.images.length > 0);
    const canChain = !!(r.bytes && tool.chains && tool.chains.length);

    host.innerHTML = `
      <section class="result-panel">
        <div class="result-head">
          <div class="result-title">
            <div class="result-check">${I('check')}</div>
            <div>
              <h3>Your file is ready</h3>
              <p class="mono">${U.escapeHtml(r.filename)}</p>
            </div>
          </div>
          <div class="result-metrics">
            ${deltaHtml}
            ${targetChip}
            ${r.pages ? `<span class="metric-chip">${r.pages} page${r.pages > 1 ? 's' : ''}</span>` : ''}
            ${r.sheets ? `<span class="metric-chip">${r.sheets} sheet${r.sheets > 1 ? 's' : ''}</span>` : ''}
            ${r.rows ? `<span class="metric-chip">${r.rows} row${r.rows > 1 ? 's' : ''}</span>` : ''}
            ${r.fileCount ? `<span class="metric-chip">${r.fileCount} files in ZIP</span>` : ''}
            ${r.wordCount ? `<span class="metric-chip">${r.wordCount} words</span>` : ''}
          </div>
        </div>
        ${r.note ? `<div class="callout ${r.targetHit ? 'success' : 'warn'}">${U.escapeHtml(r.note)}</div>` : ''}
        ${imgBreakdownHtml}
        <div class="result-actions">
          <button class="btn btn-primary btn-lg" id="res-dl-btn">${I('download')} Download ${r.mime === 'application/zip' ? 'ZIP' : 'File'}</button>
          ${canPreview ? `<button class="btn btn-secondary btn-lg" id="res-preview-btn">${I('eye')} Preview</button>` : ''}
          ${tool.id === 'pdf-to-text' ? `<button class="btn btn-secondary btn-lg" id="res-copy-btn">${I('copy')} Copy Text</button>` : ''}
        </div>
        ${canChain ? `
          <div class="chain-row">
            <span class="label">Continue with:</span>
            ${tool.chains.map(cid => {
              const ct = R.getById(cid);
              return ct ? `<button class="chain-chip" data-chain="${cid}">${ct.title} →</button>` : '';
            }).join('')}
          </div>
        ` : ''}
      </section>
    `;

    document.getElementById('res-dl-btn').onclick = () => U.downloadBlob(r.blob, r.filename);
    const prevBtn = document.getElementById('res-preview-btn');
    if (prevBtn) prevBtn.onclick = () => openOutputPreview(r);
    const copyBtn = document.getElementById('res-copy-btn');
    if (copyBtn) copyBtn.onclick = () => {
      navigator.clipboard.writeText(r.text || '').then(() => U.toast('Copied text to clipboard!', 'success'));
    };

    host.querySelectorAll('[data-chain]').forEach(btn => {
      btn.onclick = () => {
        state.pendingChain = { bytes: r.bytes, filename: r.filename };
        navigate(`#/${btn.dataset.chain}`);
      };
    });
  }

  function openOutputPreview(res) {
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    let bodyHtml = '';
    let objectUrl = null;

    if (res.images && res.images.length) {
      bodyHtml = `
        <div class="thumb-grid large">
          ${res.images.map(im => `
            <div class="thumb-card">
              <div class="thumb-preview"><img src="${im.previewUrl}" alt="${U.escapeHtml(im.name)}"></div>
              <div class="thumb-caption">${U.escapeHtml(im.name)}</div>
              <div class="thumb-sub">${im.width} × ${im.height} px</div>
            </div>
          `).join('')}
        </div>
      `;
    } else if (res.mime === 'application/pdf') {
      objectUrl = URL.createObjectURL(res.blob);
      bodyHtml = `<iframe class="preview-frame" src="${objectUrl}" title="PDF preview"></iframe>`;
    }

    backdrop.innerHTML = `
      <div class="modal-card wide">
        <div class="modal-header">
          <h3>Preview — ${U.escapeHtml(res.filename)}</h3>
          <button class="icon-btn" id="pv-close" aria-label="Close">${I('x')}</button>
        </div>
        <div class="modal-body">${bodyHtml}</div>
        <div class="modal-footer">
          <button class="btn btn-secondary" id="pv-close-2">Close</button>
          <button class="btn btn-primary" id="pv-dl">${I('download')} Download</button>
        </div>
      </div>
    `;
    document.body.appendChild(backdrop);
    const close = () => { if (objectUrl) URL.revokeObjectURL(objectUrl); backdrop.remove(); };
    backdrop.querySelector('#pv-close').onclick = close;
    backdrop.querySelector('#pv-close-2').onclick = close;
    backdrop.onclick = (e) => { if (e.target === backdrop) close(); };
    backdrop.querySelector('#pv-dl').onclick = () => U.downloadBlob(res.blob, res.filename);
  }

  // ── Drag-to-Reorder Utility ───────────────────────────────────────────────
  function bindDragReorder(nodeList, arr, onDone) {
    let dragIdx = null;
    nodeList.forEach(el => {
      el.addEventListener('dragstart', (e) => {
        dragIdx = +el.dataset.idx;
        el.classList.add('dragging');
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', String(dragIdx));
      });
      el.addEventListener('dragend', () => {
        el.classList.remove('dragging');
        nodeList.forEach(n => n.classList.remove('drag-target'));
      });
      el.addEventListener('dragover', (e) => {
        e.preventDefault();
        if (+el.dataset.idx !== dragIdx) el.classList.add('drag-target');
      });
      el.addEventListener('dragleave', () => el.classList.remove('drag-target'));
      el.addEventListener('drop', (e) => {
        e.preventDefault();
        const dropIdx = +el.dataset.idx;
        if (dragIdx === null || dragIdx === dropIdx) return;
        const [moved] = arr.splice(dragIdx, 1);
        arr.splice(dropIdx, 0, moved);
        dragIdx = null;
        onDone();
      });
    });
  }

  // ── Command Palette (Ctrl+K / /) ──────────────────────────────────────────
  function openCommandPalette() {
    if (document.getElementById('cmd-backdrop')) return;
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.id = 'cmd-backdrop';
    backdrop.innerHTML = `
      <div class="modal-card" style="max-width:520px;align-self:start;margin-top:9vh">
        <div class="cmd-input-row">
          ${I('search')}
          <input id="cmd-input" placeholder="Jump to any PDF tool..." autocomplete="off">
          <span class="kbd">ESC</span>
        </div>
        <div class="cmd-list" id="cmd-list"></div>
      </div>
    `;
    document.body.appendChild(backdrop);

    const input = backdrop.querySelector('#cmd-input');
    const list = backdrop.querySelector('#cmd-list');
    let activeIdx = 0;

    const renderList = () => {
      const items = R.search(input.value);
      activeIdx = Math.min(activeIdx, Math.max(0, items.length - 1));
      list.innerHTML = items.length
        ? items.map((t, i) => `
            <button class="cmd-item ${i === activeIdx ? 'active' : ''}" data-tool="${t.id}">
              <div class="tool-icon cat-${t.category}">${I(t.icon)}</div>
              <div class="cmd-item-text">
                <strong>${U.escapeHtml(t.title)}</strong>
                <span>${U.escapeHtml(t.short)}</span>
              </div>
            </button>
          `).join('')
        : `<div style="padding:20px;text-align:center;color:var(--ink-muted)">No tools found</div>`;
      list.querySelectorAll('.cmd-item').forEach(btn => {
        btn.onclick = () => { backdrop.remove(); navigate(`#/${btn.dataset.tool}`); };
      });
    };

    renderList();
    input.focus();
    input.oninput = () => { activeIdx = 0; renderList(); };
    input.onkeydown = (e) => {
      const items = R.search(input.value);
      if (e.key === 'ArrowDown') { e.preventDefault(); activeIdx = Math.min(items.length - 1, activeIdx + 1); renderList(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); activeIdx = Math.max(0, activeIdx - 1); renderList(); }
      else if (e.key === 'Enter' && items[activeIdx]) { backdrop.remove(); navigate(`#/${items[activeIdx].id}`); }
      else if (e.key === 'Escape') backdrop.remove();
    };
    backdrop.onclick = (e) => { if (e.target === backdrop) backdrop.remove(); };
  }

  function openShortcutsModal() {
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.innerHTML = `
      <div class="modal-card" style="max-width:420px">
        <div class="modal-header">
          <h3>Keyboard Shortcuts</h3>
          <button class="icon-btn" id="sc-close">${I('x')}</button>
        </div>
        <div class="modal-body" style="display:flex;flex-direction:column;gap:10px">
          <div style="display:flex;justify-content:space-between"><span>Quick jump to any tool</span><span class="kbd">Ctrl + K</span></div>
          <div style="display:flex;justify-content:space-between"><span>Search tools</span><span class="kbd">/</span></div>
          <div style="display:flex;justify-content:space-between"><span>Close dialog / preview</span><span class="kbd">Esc</span></div>
        </div>
      </div>
    `;
    document.body.appendChild(backdrop);
    backdrop.querySelector('#sc-close').onclick = () => backdrop.remove();
    backdrop.onclick = (e) => { if (e.target === backdrop) backdrop.remove(); };
  }

  // ── Bootstrap ─────────────────────────────────────────────────────────────
  function init() {
    document.getElementById('brand-logo').innerHTML = I('logo');
    document.getElementById('cmd-search-icon').innerHTML = I('search');
    applyTheme(state.theme);

    document.getElementById('theme-toggle').onclick = () => applyTheme(state.theme === 'dark' ? 'light' : 'dark');
    document.getElementById('open-cmd-btn').onclick = openCommandPalette;
    const brandLink = document.getElementById('brand-link');
    if (brandLink) {
      brandLink.onclick = (e) => {
        e.preventDefault();
        state.activeCat = 'all';
        state.searchQuery = '';
        navigate('#/');
      };
    }

    document.getElementById('footer-all-tools').onclick = () => { state.activeCat = 'all'; state.searchQuery = ''; navigate('#/'); };
    document.getElementById('footer-shortcuts').onclick = openShortcutsModal;

    document.querySelectorAll('#top-nav .nav-link').forEach(btn => {
      btn.onclick = () => {
        state.activeCat = btn.dataset.cat;
        state.searchQuery = '';
        navigate('#/');
      };
    });

    document.getElementById('home-file-input').onchange = (e) => {
      if (e.target.files && e.target.files.length) {
        handleSmartHomeDrop(e.target.files);
        e.target.value = '';
      }
    };

    window.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        openCommandPalette();
      } else if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) {
        e.preventDefault();
        openCommandPalette();
      } else if (e.key === 'Escape') {
        const b = document.querySelector('.modal-backdrop');
        if (b) b.remove();
      }
    });

    window.addEventListener('popstate', handleRoute);
    window.addEventListener('hashchange', handleRoute);
    handleRoute();
    scheduleCoreWarmup();
  }

  init();
})();
