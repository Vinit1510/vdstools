/* PDF.js wrapper: safe worker init (works on http:// AND file://), rendering, text/layout extraction */
window.PdfRenderer = (function () {
  let _workerReady = null;

  function ensureWorker() {
    if (_workerReady) return _workerReady;
    _workerReady = new Promise((resolve) => {
      if (!window.pdfjsLib) {
        resolve();
        return;
      }
      if (location.protocol === 'file:') {
        // Load worker script into main thread so pdf.js fake-worker works with zero CORS error on file://
        if (window.pdfjsWorker) {
          resolve();
          return;
        }
        const s = document.createElement('script');
        s.src = 'vendor/pdf.worker.min.js';
        s.onload = () => resolve();
        s.onerror = () => resolve();
        document.head.appendChild(s);
      } else {
        window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js';
        resolve();
      }
    });
    return _workerReady;
  }

  async function openDocument(bytes, password) {
    await ensureWorker();
    if (!window.pdfjsLib) throw new Error('PDF rendering library failed to load.');
    const params = {
      data: bytes.slice(0),
      disableAutoFetch: false,
      stopAtErrors: false
    };
    if (password !== undefined && password !== null && password !== '') {
      params.password = password;
    }
    const task = window.pdfjsLib.getDocument(params);
    return task.promise;
  }

  async function renderPageToCanvas(pdfDoc, pageNum, opts = {}) {
    const page = await pdfDoc.getPage(pageNum);
    const rotation = opts.extraRotation ? ((page.rotate || 0) + opts.extraRotation) % 360 : undefined;
    const baseVp = page.getViewport({ scale: 1, rotation });
    let scale = opts.scale;
    if (!scale && opts.maxWidth) {
      scale = opts.maxWidth / baseVp.width;
    }
    if (!scale && opts.maxHeight) {
      scale = opts.maxHeight / baseVp.height;
    }
    if (!scale && opts.dpi) {
      scale = opts.dpi / 72;
    }
    if (!scale) scale = 1;

    const vp = page.getViewport({ scale, rotation });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(vp.width));
    canvas.height = Math.max(1, Math.round(vp.height));
    const ctx = canvas.getContext('2d', { alpha: opts.transparent === true });

    if (!opts.transparent) {
      ctx.fillStyle = opts.background || '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }

    await page.render({
      canvasContext: ctx,
      viewport: vp,
      background: opts.transparent ? 'rgba(0,0,0,0)' : (opts.background || '#ffffff')
    }).promise;

    return {
      canvas,
      width: canvas.width,
      height: canvas.height,
      pageWidthPt: baseVp.width,
      pageHeightPt: baseVp.height,
      rotation: page.rotate || 0
    };
  }

  async function renderPageToDataUrl(pdfDoc, pageNum, opts = {}) {
    const { canvas } = await renderPageToCanvas(pdfDoc, pageNum, opts);
    const mime = opts.mime || 'image/jpeg';
    const quality = opts.quality ?? 0.82;
    return canvas.toDataURL(mime, quality);
  }

  function canvasToBlob(canvas, mime, quality) {
    return new Promise((resolve, reject) => {
      canvas.toBlob(blob => {
        if (blob) resolve(blob);
        else reject(new Error('Failed to encode image canvas.'));
      }, mime, quality);
    });
  }

  /**
   * Extract structured lines & paragraphs per page with font size, bold/italic hints, and y-spacing.
   * Used by PDF to Word (.docx) and PDF to Text / Markdown.
   */
  async function extractStructuredPages(pdfDoc, pageNumbers, onProgress) {
    const pages = [];
    const total = pageNumbers.length;

    for (let idx = 0; idx < total; idx++) {
      const pageNum = pageNumbers[idx];
      const page = await pdfDoc.getPage(pageNum);
      const vp = page.getViewport({ scale: 1 });
      const content = await page.getTextContent({ includeMarkedContent: false });
      const styles = content.styles || {};

      // Filter meaningful items and compute PDF coordinates (top-down y)
      const items = [];
      for (const it of content.items) {
        if (!('str' in it)) continue;
        const text = it.str;
        if (!text && !it.hasEOL) continue;
        const tx = it.transform || [1, 0, 0, 1, 0, 0];
        const fontSize = Math.max(4, Math.hypot(tx[0], tx[1]) || it.height || 10);
        const x = tx[4];
        const y = vp.height - tx[5]; // top-down
        const style = styles[it.fontName] || {};
        const fname = `${it.fontName || ''} ${style.fontFamily || ''}`.toLowerCase();
        const bold = /bold|black|heavy|semibold|demi|medi/.test(fname);
        const italic = /italic|oblique/.test(fname);
        items.push({ str: text, x, y, width: it.width || 0, fontSize, bold, italic, hasEOL: !!it.hasEOL });
      }

      // Group items into visual lines by baseline Y proximity
      items.sort((a, b) => {
        const tol = Math.min(a.fontSize, b.fontSize) * 0.45;
        if (Math.abs(a.y - b.y) > tol) return a.y - b.y;
        return a.x - b.x;
      });

      const lines = [];
      for (const it of items) {
        if (!it.str.trim() && !it.hasEOL) continue;
        const prev = lines[lines.length - 1];
        const tol = prev ? Math.max(2.5, Math.min(prev.avgSize, it.fontSize) * 0.45) : 0;
        if (prev && Math.abs(prev.y - it.y) <= tol) {
          prev.runs.push(it);
          prev.avgSize = (prev.avgSize * prev.count + it.fontSize) / (prev.count + 1);
          prev.count++;
          prev.maxX = Math.max(prev.maxX, it.x + it.width);
        } else if (it.str.trim()) {
          lines.push({
            y: it.y,
            x: it.x,
            maxX: it.x + it.width,
            avgSize: it.fontSize,
            count: 1,
            runs: [it]
          });
        }
      }

      // Build clean text & column-gap metadata for each line
      const processedLines = lines.map(line => {
        line.runs.sort((a, b) => a.x - b.x);
        const segments = [];
        let lastEnd = null;
        let boldChars = 0;
        let totalChars = 0;

        for (const r of line.runs) {
          const cleanStr = r.str;
          if (!cleanStr) continue;
          const gap = lastEnd !== null ? (r.x - lastEnd) : 0;
          if (gap > line.avgSize * 0.25 && segments.length > 0) {
            const sep = gap > line.avgSize * 2.2 ? '\t' : ' ';
            segments.push({ text: sep, bold: false, italic: false, size: line.avgSize, gap });
          }
          segments.push({ text: cleanStr, bold: r.bold, italic: r.italic, size: r.fontSize, gap });
          lastEnd = r.x + r.width;
          const len = cleanStr.trim().length;
          totalChars += len;
          if (r.bold) boldChars += len;
        }
        const rawText = segments.map(s => s.text).join('').replace(/[ \t]+$/g, '');
        return {
          y: line.y,
          x: line.x,
          avgSize: line.avgSize,
          text: rawText,
          segments,
          isBold: totalChars > 0 && boldChars / totalChars >= 0.6,
          hasTabs: rawText.includes('\t'),
          pageWidth: vp.width
        };
      }).filter(l => l.text.trim().length > 0);

      // Compute median body font size on this page for heading detection
      const sizes = processedLines.map(l => Math.round(l.avgSize * 2) / 2).sort((a, b) => a - b);
      const bodySize = sizes.length ? sizes[Math.floor(sizes.length / 2)] : 11;

      pages.push({
        pageNum,
        width: vp.width,
        height: vp.height,
        bodySize,
        lines: processedLines,
        plainText: processedLines.map(l => l.text.replace(/\t/g, '   ')).join('\n')
      });

      if (onProgress) onProgress((idx + 1) / total);
    }

    return pages;
  }

  return {
    ensureWorker,
    openDocument,
    renderPageToCanvas,
    renderPageToDataUrl,
    canvasToBlob,
    extractStructuredPages
  };
})();
