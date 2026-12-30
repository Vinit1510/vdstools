/* Real, client-side PDF & Image processing engines for all 23 VDS & CO tools */
window.PdfEngines = (function () {
  const { PDFLib, docx, mammoth, html2canvas } = window;
  const U = window.Utils;

  function assertPdfLib() {
    if (!window.PDFLib) throw new Error('PDF engine library failed to load.');
    return window.PDFLib;
  }

  function sanitizeWinAnsi(str) {
    // Standard PDF fonts (Helvetica, Times, Courier) use WinAnsi encoding.
    // Replace common unsupported punctuation so encoding never throws.
    return String(str ?? '')
      .replace(/[\u2018\u2019\u201A]/g, "'")
      .replace(/[\u201C\u201D\u201E]/g, '"')
      .replace(/\u2013/g, '-')
      .replace(/\u2014/g, '--')
      .replace(/\u2026/g, '...')
      .replace(/\u2022/g, '*')
      .replace(/\u00A0/g, ' ')
      .replace(/\u2192/g, '->')
      .replace(/\u2190/g, '<-')
      .replace(/\u2713|\u2714/g, 'v')
      .replace(/\t/g, '    ')
      .replace(/[^\x0A\x0D\x20-\x7E\xA0-\xFF]/g, '?');
  }

  function getStandardFontName(family, bold, italic) {
    const f = (family || 'helvetica').toLowerCase();
    const { StandardFonts } = assertPdfLib();
    if (f === 'times' || f === 'serif') {
      if (bold && italic) return StandardFonts.TimesRomanBoldItalic;
      if (bold) return StandardFonts.TimesRomanBold;
      if (italic) return StandardFonts.TimesRomanItalic;
      return StandardFonts.TimesRoman;
    }
    if (f === 'courier' || f === 'mono') {
      if (bold && italic) return StandardFonts.CourierBoldOblique;
      if (bold) return StandardFonts.CourierBold;
      if (italic) return StandardFonts.CourierOblique;
      return StandardFonts.Courier;
    }
    if (bold && italic) return StandardFonts.HelveticaBoldOblique;
    if (bold) return StandardFonts.HelveticaBold;
    if (italic) return StandardFonts.HelveticaOblique;
    return StandardFonts.Helvetica;
  }

  async function savePdf(pdfDoc, opts = {}) {
    return pdfDoc.save({
      useObjectStreams: opts.useObjectStreams !== false,
      addDefaultPage: false
    });
  }

  function computeFittedRect(srcW, srcH, targetW, targetH, marginPt = 0, fitMode = 'contain') {
    const innerW = Math.max(10, targetW - marginPt * 2);
    const innerH = Math.max(10, targetH - marginPt * 2);
    const scaleX = innerW / srcW;
    const scaleY = innerH / srcH;

    let drawW, drawH;
    if (fitMode === 'stretch') {
      drawW = innerW;
      drawH = innerH;
    } else if (fitMode === 'cover') {
      const s = Math.max(scaleX, scaleY);
      drawW = srcW * s;
      drawH = srcH * s;
    } else if (fitMode === 'original') {
      drawW = srcW;
      drawH = srcH;
    } else {
      const s = Math.min(scaleX, scaleY);
      drawW = srcW * s;
      drawH = srcH * s;
    }
    return {
      x: (targetW - drawW) / 2,
      y: (targetH - drawH) / 2,
      width: drawW,
      height: drawH
    };
  }

  function getTargetPageSize(sizeKey, customW, customH, unit, orientation, refW, refH) {
    let w, h;
    if (sizeKey === 'custom') {
      w = Math.max(36, U.toPt(customW || 210, unit || 'mm'));
      h = Math.max(36, U.toPt(customH || 297, unit || 'mm'));
    } else if (sizeKey === 'fit') {
      w = refW;
      h = refH;
    } else {
      const p = U.PAPER_SIZES[sizeKey] || U.PAPER_SIZES.a4;
      w = p.w;
      h = p.h;
    }
    if (sizeKey !== 'fit') {
      const shortS = Math.min(w, h);
      const longS = Math.max(w, h);
      if (orientation === 'landscape') {
        w = longS; h = shortS;
      } else if (orientation === 'portrait') {
        w = shortS; h = longS;
      } else if (orientation === 'auto' && refW && refH) {
        if (refW > refH) { w = longS; h = shortS; }
        else { w = shortS; h = longS; }
      }
    }
    return { w, h };
  }

  /* ── 1. MERGE PDF ──────────────────────────────────────────────────────── */
  async function mergePdfs(items, opts = {}, onProgress) {
    const { PDFDocument, rgb } = assertPdfLib();
    const out = await PDFDocument.create();
    const normalize = opts.normalizeSize || 'none';
    const marginPt = opts.marginPt || 0;
    let firstRef = null;

    for (let i = 0; i < items.length; i++) {
      const srcDoc = await PDFDocument.load(items[i].bytes, { ignoreEncryption: false });
      const indices = srcDoc.getPageIndices();

      if (normalize === 'none') {
        const copied = await out.copyPages(srcDoc, indices);
        for (const p of copied) out.addPage(p);
      } else {
        for (const idx of indices) {
          const srcPage = srcDoc.getPage(idx);
          const { width: sw, height: sh } = srcPage.getSize();
          if (!firstRef) firstRef = { w: sw, h: sh };
          const refKey = normalize === 'first' ? 'custom' : normalize;
          const cw = normalize === 'first' ? firstRef.w : 210;
          const ch = normalize === 'first' ? firstRef.h : 297;
          const unit = normalize === 'first' ? 'pt' : 'mm';
          const { w: tw, h: th } = getTargetPageSize(refKey, cw, ch, unit, 'auto', sw, sh);
          const embedded = await out.embedPage(srcPage);
          const newPage = out.addPage([tw, th]);
          newPage.drawRectangle({ x: 0, y: 0, width: tw, height: th, color: rgb(1, 1, 1) });
          const rect = computeFittedRect(sw, sh, tw, th, marginPt, 'contain');
          newPage.drawPage(embedded, rect);
        }
      }
      if (onProgress) onProgress((i + 1) / items.length);
    }

    if (opts.title) out.setTitle(opts.title);
    const bytes = await savePdf(out);
    return {
      blob: new Blob([bytes], { type: 'application/pdf' }),
      bytes,
      filename: U.sanitizeFilename(opts.filename || 'merged.pdf'),
      pages: out.getPageCount(),
      mime: 'application/pdf'
    };
  }

  /* ── 2. SPLIT PDF ──────────────────────────────────────────────────────── */
  async function splitPdf(srcBytes, baseName, opts = {}, onProgress) {
    const { PDFDocument } = assertPdfLib();
    const srcDoc = await PDFDocument.load(srcBytes);
    const total = srcDoc.getPageCount();
    let groups = [];

    if (opts.mode === 'all') {
      groups = Array.from({ length: total }, (_, i) => ({
        pages: [i + 1],
        label: `page_${String(i + 1).padStart(String(total).length, '0')}`
      }));
    } else if (opts.mode === 'everyN') {
      const n = Math.max(1, parseInt(opts.everyN, 10) || 1);
      for (let i = 0; i < total; i += n) {
        const end = Math.min(total, i + n);
        const arr = [];
        for (let p = i + 1; p <= end; p++) arr.push(p);
        groups.push({ pages: arr, label: `p${i + 1}-${end}` });
      }
    } else if (opts.mode === 'selected') {
      const sel = (opts.selectedPages || []).slice().sort((a, b) => a - b);
      if (!sel.length) throw new Error('Select at least one page to extract.');
      groups = [{ pages: sel, label: 'selected' }];
    } else {
      // Custom ranges
      const parsed = U.parsePageRanges(opts.ranges, total);
      if (parsed.error) throw new Error(parsed.error);
      if (opts.mergeRanges) {
        groups = [{ pages: parsed.flat, label: 'extracted' }];
      } else {
        groups = parsed.groups.map((g, idx) => ({
          pages: g,
          label: `part_${String(idx + 1).padStart(2, '0')}_p${g[0]}${g.length > 1 ? '-' + g[g.length - 1] : ''}`
        }));
      }
    }

    const stem = U.stripExt(baseName);
    if (groups.length === 1) {
      const out = await PDFDocument.create();
      const copied = await out.copyPages(srcDoc, groups[0].pages.map(p => p - 1));
      copied.forEach(p => out.addPage(p));
      const bytes = await savePdf(out);
      if (onProgress) onProgress(1);
      return {
        blob: new Blob([bytes], { type: 'application/pdf' }),
        bytes,
        filename: `${stem}_${groups[0].label}.pdf`,
        pages: out.getPageCount(),
        mime: 'application/pdf'
      };
    }

    const entries = [];
    for (let i = 0; i < groups.length; i++) {
      const g = groups[i];
      const out = await PDFDocument.create();
      const copied = await out.copyPages(srcDoc, g.pages.map(p => p - 1));
      copied.forEach(p => out.addPage(p));
      const bytes = await savePdf(out);
      entries.push({ name: `${stem}_${g.label}.pdf`, data: bytes });
      if (onProgress) onProgress(((i + 1) / groups.length) * 0.85);
    }

    const zipBlob = await U.createZipBlob(entries, p => {
      if (onProgress) onProgress(0.85 + p * 0.15);
    });
    return {
      blob: zipBlob,
      filename: `${stem}_split_${groups.length}_files.zip`,
      pages: groups.reduce((s, g) => s + g.pages.length, 0),
      fileCount: groups.length,
      mime: 'application/zip'
    };
  }

  /* ── 3. ORGANIZE / REORDER / DUPLICATE / BLANK PAGES ───────────────────── */
  async function organizePdf(srcBytes, baseName, pageDescriptors, onProgress) {
    const { PDFDocument, degrees } = assertPdfLib();
    if (!pageDescriptors.length) throw new Error('At least one page must remain in the PDF.');
    const srcDoc = await PDFDocument.load(srcBytes);
    const out = await PDFDocument.create();

    for (let i = 0; i < pageDescriptors.length; i++) {
      const d = pageDescriptors[i];
      if (d.isBlank) {
        const refSize = srcDoc.getPage(0).getSize();
        out.addPage([d.blankW || refSize.width, d.blankH || refSize.height]);
      } else {
        const [copied] = await out.copyPages(srcDoc, [d.srcPage - 1]);
        const curRot = copied.getRotation().angle || 0;
        const delta = d.rotation || 0;
        if (delta % 360 !== 0) {
          copied.setRotation(degrees(((curRot + delta) % 360 + 360) % 360));
        }
        out.addPage(copied);
      }
      if (onProgress) onProgress((i + 1) / pageDescriptors.length);
    }

    const bytes = await savePdf(out);
    return {
      blob: new Blob([bytes], { type: 'application/pdf' }),
      bytes,
      filename: `${U.stripExt(baseName)}_organized.pdf`,
      pages: out.getPageCount(),
      mime: 'application/pdf'
    };
  }

  /* ── 4. ROTATE PDF ─────────────────────────────────────────────────────── */
  async function rotatePdf(srcBytes, baseName, rotationsByPage, onProgress) {
    const { PDFDocument, degrees } = assertPdfLib();
    const doc = await PDFDocument.load(srcBytes);
    const pages = doc.getPages();
    for (let i = 0; i < pages.length; i++) {
      const delta = rotationsByPage[i + 1] || 0;
      if (delta % 360 !== 0) {
        const cur = pages[i].getRotation().angle || 0;
        pages[i].setRotation(degrees(((cur + delta) % 360 + 360) % 360));
      }
      if (onProgress) onProgress((i + 1) / pages.length);
    }
    const bytes = await savePdf(doc);
    return {
      blob: new Blob([bytes], { type: 'application/pdf' }),
      bytes,
      filename: `${U.stripExt(baseName)}_rotated.pdf`,
      pages: pages.length,
      mime: 'application/pdf'
    };
  }

  /* ── 5. DELETE PAGES ───────────────────────────────────────────────────── */
  async function deletePages(srcBytes, baseName, pagesToDelete, onProgress) {
    const { PDFDocument } = assertPdfLib();
    const srcDoc = await PDFDocument.load(srcBytes);
    const total = srcDoc.getPageCount();
    const delSet = new Set(pagesToDelete);
    const keep = [];
    for (let i = 1; i <= total; i++) {
      if (!delSet.has(i)) keep.push(i - 1);
    }
    if (!keep.length) throw new Error('You cannot delete every page. Keep at least one page.');
    const out = await PDFDocument.create();
    const copied = await out.copyPages(srcDoc, keep);
    copied.forEach(p => out.addPage(p));
    if (onProgress) onProgress(1);
    const bytes = await savePdf(out);
    return {
      blob: new Blob([bytes], { type: 'application/pdf' }),
      bytes,
      filename: `${U.stripExt(baseName)}_trimmed.pdf`,
      pages: out.getPageCount(),
      mime: 'application/pdf'
    };
  }

  /* ── 6. PDF TO JPG / PNG / WEBP ────────────────────────────────────────── */
  async function pdfToImages(pdfJsDoc, baseName, opts = {}, onProgress) {
    const total = pdfJsDoc.numPages;
    const pages = U.resolvePageScope(opts.scope || 'all', opts.range, total);
    if (!pages.length) throw new Error('No pages selected.');
    const format = opts.format || 'jpeg'; // jpeg | png | webp
    const ext = format === 'jpeg' ? 'jpg' : format;
    const mime = `image/${format}`;
    const dpi = parseInt(opts.dpi, 10) || 150;
    const quality = (Number(opts.quality) || 88) / 100;
    const transparent = format === 'png' && !!opts.transparent;
    const padLen = Math.max(2, String(total).length);
    const stem = U.stripExt(baseName);

    const rendered = [];
    for (let i = 0; i < pages.length; i++) {
      const pNum = pages[i];
      const { canvas } = await window.PdfRenderer.renderPageToCanvas(pdfJsDoc, pNum, {
        dpi,
        transparent,
        background: opts.background || '#ffffff'
      });
      const blob = await window.PdfRenderer.canvasToBlob(canvas, mime, quality);
      const buf = new Uint8Array(await blob.arrayBuffer());
      rendered.push({
        name: `${stem}_page_${String(pNum).padStart(padLen, '0')}.${ext}`,
        data: buf,
        blob,
        previewUrl: URL.createObjectURL(blob),
        width: canvas.width,
        height: canvas.height
      });
      if (onProgress) onProgress(((i + 1) / pages.length) * 0.85);
    }

    if (rendered.length === 1) {
      if (onProgress) onProgress(1);
      return {
        blob: rendered[0].blob,
        filename: rendered[0].name,
        pages: 1,
        images: rendered,
        mime
      };
    }

    const zipBlob = await U.createZipBlob(
      rendered.map(r => ({ name: r.name, data: r.data })),
      p => { if (onProgress) onProgress(0.85 + p * 0.15); }
    );
    return {
      blob: zipBlob,
      filename: `${stem}_images_${ext.toUpperCase()}.zip`,
      pages: rendered.length,
      fileCount: rendered.length,
      images: rendered,
      mime: 'application/zip'
    };
  }

  /* ── 7. JPG / PNG / WEBP TO PDF ────────────────────────────────────────── */
  async function embedImageItem(pdfDoc, item, jpegQuality) {
    const rot = ((item.rotation || 0) % 360 + 360) % 360;
    const isJpeg = item.file.type === 'image/jpeg' || /\.jpe?g$/i.test(item.file.name);
    const isPng = item.file.type === 'image/png' || /\.png$/i.test(item.file.name);
    const reencode = !isJpeg && !isPng || rot !== 0 || jpegQuality < 0.99 && isJpeg;

    if (!reencode) {
      const bytes = await U.readFileAsUint8(item.file);
      return isPng ? pdfDoc.embedPng(bytes) : pdfDoc.embedJpg(bytes);
    }

    // Re-encode via canvas (handles WebP, EXIF rotation, user rotation, and quality compression)
    const img = await U.loadImage(item.dataUrl);
    const swap = rot === 90 || rot === 270;
    const cw = swap ? img.naturalHeight : img.naturalWidth;
    const ch = swap ? img.naturalWidth : img.naturalHeight;
    const canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext('2d');

    if (!isPng) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, cw, ch);
    }
    ctx.translate(cw / 2, ch / 2);
    ctx.rotate((rot * Math.PI) / 180);
    ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);

    const outMime = isPng ? 'image/png' : 'image/jpeg';
    const blob = await window.PdfRenderer.canvasToBlob(canvas, outMime, jpegQuality);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    return isPng ? pdfDoc.embedPng(bytes) : pdfDoc.embedJpg(bytes);
  }

  async function imagesToPdf(items, opts = {}, onProgress) {
    const { PDFDocument, rgb } = assertPdfLib();
    if (!items.length) throw new Error('Add at least one image.');
    const sizeKey = opts.pageSize || 'a4';
    const orientation = opts.orientation || 'auto';
    const marginPt = U.toPt(opts.margin ?? 10, opts.marginUnit || 'mm');
    const fitMode = opts.fitMode || 'contain';
    const bg = U.hexToRgb01(opts.background || '#ffffff');
    const jpegQuality = Math.max(0.25, Math.min(1, (Number(opts.quality) || 90) / 100));

    const buildOne = async (subset) => {
      const doc = await PDFDocument.create();
      for (const item of subset) {
        const embedded = await embedImageItem(doc, item, jpegQuality);
        const iw = embedded.width;
        const ih = embedded.height;
        const effMargin = sizeKey === 'fit' ? 0 : marginPt;
        const { w: pw, h: ph } = getTargetPageSize(sizeKey, opts.customW, opts.customH, opts.unit, orientation, iw, ih);
        const page = doc.addPage([pw, ph]);
        page.drawRectangle({ x: 0, y: 0, width: pw, height: ph, color: rgb(bg.r, bg.g, bg.b) });
        const rect = computeFittedRect(iw, ih, pw, ph, effMargin, sizeKey === 'fit' ? 'stretch' : fitMode);
        page.drawImage(embedded, rect);
      }
      return doc;
    };

    if (opts.outputMode === 'separate' && items.length > 1) {
      const entries = [];
      for (let i = 0; i < items.length; i++) {
        const doc = await buildOne([items[i]]);
        const bytes = await savePdf(doc);
        entries.push({ name: `${U.stripExt(items[i].file.name)}.pdf`, data: bytes });
        if (onProgress) onProgress(((i + 1) / items.length) * 0.85);
      }
      const zipBlob = await U.createZipBlob(entries, p => {
        if (onProgress) onProgress(0.85 + p * 0.15);
      });
      return {
        blob: zipBlob,
        filename: `images_to_pdf_${items.length}_files.zip`,
        pages: items.length,
        fileCount: items.length,
        mime: 'application/zip'
      };
    }

    const doc = await PDFDocument.create();
    for (let i = 0; i < items.length; i++) {
      const embedded = await embedImageItem(doc, items[i], jpegQuality);
      const iw = embedded.width;
      const ih = embedded.height;
      const effMargin = sizeKey === 'fit' ? 0 : marginPt;
      const { w: pw, h: ph } = getTargetPageSize(sizeKey, opts.customW, opts.customH, opts.unit, orientation, iw, ih);
      const page = doc.addPage([pw, ph]);
      page.drawRectangle({ x: 0, y: 0, width: pw, height: ph, color: rgb(bg.r, bg.g, bg.b) });
      const rect = computeFittedRect(iw, ih, pw, ph, effMargin, sizeKey === 'fit' ? 'stretch' : fitMode);
      page.drawImage(embedded, rect);
      if (onProgress) onProgress((i + 1) / items.length);
    }
    const bytes = await savePdf(doc);
    return {
      blob: new Blob([bytes], { type: 'application/pdf' }),
      bytes,
      filename: U.sanitizeFilename(opts.filename || 'images.pdf'),
      pages: doc.getPageCount(),
      mime: 'application/pdf'
    };
  }

  /* ── 8. PDF TO WORD (.docx) ────────────────────────────────────────────── */
  async function pdfToWord(pdfJsDoc, baseName, opts = {}, onProgress) {
    if (!window.docx) throw new Error('Word (.docx) generator library failed to load.');
    const {
      Document, Packer, Paragraph, TextRun, HeadingLevel,
      Table, TableRow, TableCell, WidthType, ImageRun, PageBreak, BorderStyle
    } = window.docx;

    const total = pdfJsDoc.numPages;
    const pageNums = U.resolvePageScope(opts.scope || 'all', opts.range, total);
    if (!pageNums.length) throw new Error('No pages selected.');
    const mode = opts.mode || 'editable'; // editable | layout | hybrid
    const sections = [];
    const stem = U.stripExt(baseName);

    let structured = [];
    if (mode !== 'layout') {
      structured = await window.PdfRenderer.extractStructuredPages(pdfJsDoc, pageNums, p => {
        if (onProgress) onProgress(p * (mode === 'hybrid' ? 0.45 : 0.78));
      });
    }

    const ptToTwip = pt => Math.round(pt * 20);
    const makeImageParagraph = async (pNum, targetWidthPt, dpi) => {
      const { canvas } = await window.PdfRenderer.renderPageToCanvas(pdfJsDoc, pNum, { dpi });
      const blob = await window.PdfRenderer.canvasToBlob(canvas, 'image/jpeg', 0.86);
      const data = new Uint8Array(await blob.arrayBuffer());
      const pxW = Math.min(680, Math.round((targetWidthPt / 72) * 96));
      const pxH = Math.round((pxW * canvas.height) / canvas.width);
      return new Paragraph({
        spacing: { before: 0, after: 120 },
        children: [
          new ImageRun({ data, transformation: { width: pxW, height: pxH }, type: 'jpg' })
        ]
      });
    };

    for (let i = 0; i < pageNums.length; i++) {
      const pNum = pageNums[i];
      const page = await pdfJsDoc.getPage(pNum);
      const vp = page.getViewport({ scale: 1 });
      const children = [];

      if (mode === 'layout') {
        const imgPara = await makeImageParagraph(pNum, vp.width - 24, opts.dpi || 150);
        children.push(imgPara);
        sections.push({
          properties: {
            page: {
              size: { width: ptToTwip(vp.width), height: ptToTwip(vp.height) },
              margin: { top: ptToTwip(12), right: ptToTwip(12), bottom: ptToTwip(12), left: ptToTwip(12) }
            }
          },
          children
        });
        if (onProgress) onProgress(0.1 + ((i + 1) / pageNums.length) * 0.78);
        continue;
      }

      const sp = structured[i];
      const hasText = sp && sp.lines.length > 0;

      if (mode === 'hybrid') {
        children.push(await makeImageParagraph(pNum, vp.width - 72, 110));
      }

      if (!hasText && mode === 'editable') {
        // Likely scanned image page — embed image so user loses nothing!
        children.push(await makeImageParagraph(pNum, vp.width - 72, 140));
      } else if (hasText) {
        const bodySize = sp.bodySize || 11;
        let lastY = null;

        for (let li = 0; li < sp.lines.length; li++) {
          const line = sp.lines[li];
          const trimmed = line.text.trim();
          if (!trimmed) continue;

          // If line has tab-separated columns -> render a clean borderless-subtle Word table row group
          if (line.hasTabs) {
            const tableRows = [];
            let j = li;
            let maxCols = 0;
            while (j < sp.lines.length && sp.lines[j].hasTabs) {
              const cells = sp.lines[j].text.split(/\t+/).map(c => c.trim());
              maxCols = Math.max(maxCols, cells.length);
              tableRows.push(cells);
              j++;
            }
            if (tableRows.length > 0 && maxCols >= 2) {
              const colW = Math.floor(100 / maxCols);
              const rows = tableRows.map(cols => {
                while (cols.length < maxCols) cols.push('');
                return new TableRow({
                  children: cols.map(cellText => new TableCell({
                    width: { size: colW, type: WidthType.PERCENTAGE },
                    borders: {
                      top: { style: BorderStyle.SINGLE, size: 2, color: 'E2E2DD' },
                      bottom: { style: BorderStyle.SINGLE, size: 2, color: 'E2E2DD' },
                      left: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
                      right: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' }
                    },
                    children: [new Paragraph({
                      spacing: { before: 40, after: 40 },
                      children: [new TextRun({ text: cellText, size: Math.round(Math.max(8, Math.min(24, bodySize)) * 2) })]
                    })]
                  }))
                });
              });
              children.push(new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows }));
              children.push(new Paragraph({ text: '', spacing: { after: 80 } }));
              li = j - 1;
              lastY = sp.lines[li].y;
              continue;
            }
          }

          const gapY = lastY !== null ? (line.y - lastY) : 0;
          lastY = line.y;
          const sizeRatio = line.avgSize / bodySize;
          let heading = undefined;
          if (sizeRatio >= 1.65 && trimmed.length < 140) heading = HeadingLevel.HEADING_1;
          else if (sizeRatio >= 1.32 && trimmed.length < 140) heading = HeadingLevel.HEADING_2;
          else if (sizeRatio >= 1.15 && line.isBold && trimmed.length < 110) heading = HeadingLevel.HEADING_3;

          const isBullet = /^[\u2022\u25CF\u25E6\-\*]\s+/.test(trimmed);
          const textRuns = line.segments.map(seg => new TextRun({
            text: seg.text === '\t' ? '    ' : seg.text,
            bold: seg.bold || !!heading,
            italics: seg.italic,
            size: Math.round(Math.max(8, Math.min(36, seg.size || bodySize)) * 2)
          }));

          children.push(new Paragraph({
            heading,
            bullet: isBullet ? { level: 0 } : undefined,
            spacing: {
              before: gapY > line.avgSize * 1.9 ? 160 : (heading ? 180 : 40),
              after: heading ? 80 : 60
            },
            children: textRuns.length ? textRuns : [new TextRun(trimmed)]
          }));
        }
      }

      if (i < pageNums.length - 1 && opts.pageBreaks !== false) {
        children.push(new Paragraph({ children: [new PageBreak()] }));
      }
      sections.push({
        properties: {
          page: {
            size: { width: ptToTwip(vp.width), height: ptToTwip(vp.height) },
            margin: { top: ptToTwip(42), right: ptToTwip(48), bottom: ptToTwip(42), left: ptToTwip(48) }
          }
        },
        children
      });

      if (mode === 'hybrid' && onProgress) {
        onProgress(0.45 + ((i + 1) / pageNums.length) * 0.42);
      }
    }

    // Merge consecutive sections cleanly if all same mode
    const doc = new Document({
      title: stem,
      creator: 'VDS & CO',
      sections
    });

    const blob = await Packer.toBlob(doc);
    if (onProgress) onProgress(1);
    return {
      blob,
      filename: `${stem}.docx`,
      pages: pageNums.length,
      mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    };
  }

  /* ── 9. WORD (.docx) TO PDF ────────────────────────────────────────────── */
  async function wordToPdf(file, opts = {}, onProgress) {
    if (!window.mammoth) throw new Error('Word parser library failed to load.');
    if (!window.html2canvas) throw new Error('HTML rendering library failed to load.');
    const { PDFDocument } = assertPdfLib();

    const arrayBuf = await file.arrayBuffer();
    if (onProgress) onProgress(0.15);

    const result = await window.mammoth.convertToHtml({ arrayBuffer: arrayBuf });
    const html = result.value || '<p>(Empty document)</p>';
    const sizeKey = opts.pageSize || 'a4';
    const marginMm = Number(opts.marginMm ?? 16);
    const { w: pw, h: ph } = getTargetPageSize(sizeKey, 210, 297, 'mm', opts.orientation || 'portrait');

    // Render offscreen container matching exact paper width
    const pxPerPt = 96 / 72;
    const contentWidthPx = Math.round(pw * pxPerPt);
    const marginPx = Math.round(U.toPt(marginMm, 'mm') * pxPerPt);
    const pageHeightPx = Math.round(ph * pxPerPt);

    const host = document.createElement('div');
    host.style.cssText = `
      position: fixed; left: -99999px; top: 0; width: ${contentWidthPx}px;
      background: #ffffff; color: #18181b; padding: ${marginPx}px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif;
      font-size: ${opts.fontSize || 13}px; line-height: 1.55; box-sizing: border-box;
    `;
    host.innerHTML = `
      <style>
        .wpdf h1 { font-size: 1.85em; margin: 0 0 0.55em; line-height: 1.2; color: #111; }
        .wpdf h2 { font-size: 1.4em; margin: 1.1em 0 0.45em; line-height: 1.25; color: #111; }
        .wpdf h3 { font-size: 1.15em; margin: 0.9em 0 0.35em; color: #222; }
        .wpdf p { margin: 0 0 0.65em; }
        .wpdf ul, .wpdf ol { margin: 0 0 0.7em; padding-left: 1.5em; }
        .wpdf li { margin-bottom: 0.25em; }
        .wpdf table { width: 100%; border-collapse: collapse; margin: 0.8em 0; }
        .wpdf td, .wpdf th { border: 1px solid #d4d4d8; padding: 6px 8px; text-align: left; vertical-align: top; }
        .wpdf th { background: #f4f4f5; font-weight: 600; }
        .wpdf img { max-width: 100%; height: auto; }
        .wpdf blockquote { margin: 0.7em 0; padding: 4px 12px; border-left: 3px solid #d4d4d8; color: #52525b; }
      </style>
      <div class="wpdf">${html}</div>
    `;
    document.body.appendChild(host);

    try {
      if (onProgress) onProgress(0.38);
      const scale = 2; // crisp 192 dpi effective
      const canvas = await window.html2canvas(host, {
        scale,
        useCORS: true,
        backgroundColor: '#ffffff',
        logging: false,
        windowWidth: contentWidthPx
      });

      const doc = await PDFDocument.create();
      const sliceHpx = Math.max(100, Math.floor((pageHeightPx - marginPx * 2) * scale));
      const padTopPx = Math.round(marginPx * scale);
      const innerH = canvas.height - padTopPx * 2;
      const totalSlices = Math.max(1, Math.ceil(Math.max(1, innerH) / sliceHpx));

      for (let i = 0; i < totalSlices; i++) {
        const sy = i === 0 ? 0 : padTopPx + i * sliceHpx;
        const sh = i === 0
          ? Math.min(canvas.height, padTopPx + sliceHpx)
          : Math.min(sliceHpx, canvas.height - sy);

        const pageCanvas = document.createElement('canvas');
        pageCanvas.width = canvas.width;
        pageCanvas.height = Math.round(pageHeightPx * scale);
        const ctx = pageCanvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, pageCanvas.width, pageCanvas.height);
        ctx.drawImage(canvas, 0, sy, canvas.width, sh, 0, i === 0 ? 0 : padTopPx, canvas.width, sh);

        const blob = await window.PdfRenderer.canvasToBlob(pageCanvas, 'image/jpeg', 0.9);
        const jpgBytes = new Uint8Array(await blob.arrayBuffer());
        const img = await doc.embedJpg(jpgBytes);
        const p = doc.addPage([pw, ph]);
        p.drawImage(img, { x: 0, y: 0, width: pw, height: ph });

        if (onProgress) onProgress(0.42 + ((i + 1) / totalSlices) * 0.55);
      }

      const bytes = await savePdf(doc);
      return {
        blob: new Blob([bytes], { type: 'application/pdf' }),
        bytes,
        filename: `${U.stripExt(file.name)}.pdf`,
        pages: doc.getPageCount(),
        warnings: (result.messages || []).length,
        mime: 'application/pdf'
      };
    } finally {
      host.remove();
    }
  }

  /* ── 10. PDF TO TEXT / MARKDOWN ────────────────────────────────────────── */
  async function pdfToText(pdfJsDoc, baseName, opts = {}, onProgress) {
    const total = pdfJsDoc.numPages;
    const pages = U.resolvePageScope(opts.scope || 'all', opts.range, total);
    const structured = await window.PdfRenderer.extractStructuredPages(pdfJsDoc, pages, onProgress);
    const isMd = opts.format === 'md';
    const chunks = structured.map(sp => {
      const header = opts.pageHeaders !== false
        ? (isMd ? `## Page ${sp.pageNum}\n\n` : `===== Page ${sp.pageNum} =====\n\n`)
        : '';
      if (!isMd) return header + sp.plainText;

      const bodySize = sp.bodySize || 11;
      const lines = sp.lines.map(l => {
        const t = l.text.trim();
        const ratio = l.avgSize / bodySize;
        if (ratio >= 1.6 && t.length < 130) return `# ${t}`;
        if (ratio >= 1.3 && t.length < 130) return `## ${t}`;
        if (ratio >= 1.14 && l.isBold && t.length < 110) return `### ${t}`;
        if (/^[\u2022\u25CF\*]\s+/.test(t)) return `- ${t.replace(/^[\u2022\u25CF\*]\s+/, '')}`;
        return l.text.replace(/\t/g, ' | ');
      });
      return header + lines.join('\n\n');
    });

    const text = chunks.join(isMd ? '\n\n---\n\n' : '\n\n\n');
    const ext = isMd ? 'md' : 'txt';
    const mime = isMd ? 'text/markdown;charset=utf-8' : 'text/plain;charset=utf-8';
    return {
      text,
      blob: new Blob([text], { type: mime }),
      filename: `${U.stripExt(baseName)}.${ext}`,
      pages: pages.length,
      wordCount: text.trim() ? text.trim().split(/\s+/).length : 0,
      charCount: text.length,
      mime
    };
  }

  /* ── 11. TEXT / MARKDOWN TO PDF ────────────────────────────────────────── */
  async function textToPdf(rawText, opts = {}, onProgress) {
    const { PDFDocument, rgb } = assertPdfLib();
    const doc = await PDFDocument.create();
    const { w: pw, h: ph } = getTargetPageSize(opts.pageSize || 'a4', 210, 297, 'mm', opts.orientation || 'portrait');
    const marginPt = U.toPt(opts.marginMm ?? 18, 'mm');
    const baseSize = Number(opts.fontSize) || 11.5;
    const lineMult = Number(opts.lineHeight) || 1.48;
    const family = opts.fontFamily || 'helvetica';
    const parseMd = opts.parseMarkdown !== false;

    const regularFont = await doc.embedFont(getStandardFontName(family, false, false));
    const boldFont = await doc.embedFont(getStandardFontName(family, true, false));
    const ink = U.hexToRgb01(opts.color || '#18181b');
    const textColor = rgb(ink.r, ink.g, ink.b);
    const maxW = pw - marginPt * 2;

    const wrapLines = (text, font, size, width) => {
      const words = text.split(/\s+/);
      const out = [];
      let line = '';
      for (const word of words) {
        const test = line ? `${line} ${word}` : word;
        if (font.widthOfTextAtSize(test, size) <= width || !line) {
          line = test;
        } else {
          out.push(line);
          line = word;
        }
      }
      if (line) out.push(line);
      return out;
    };

    const rawLines = sanitizeWinAnsi(rawText || '').replace(/\r\n/g, '\n').split('\n');
    let page = doc.addPage([pw, ph]);
    let y = ph - marginPt;

    const ensureSpace = (needed) => {
      if (y - needed < marginPt) {
        page = doc.addPage([pw, ph]);
        y = ph - marginPt;
      }
    };

    for (let i = 0; i < rawLines.length; i++) {
      let line = rawLines[i];
      if (!line.trim()) {
        y -= baseSize * 0.9;
        ensureSpace(baseSize);
        continue;
      }

      let font = regularFont;
      let size = baseSize;
      let indent = 0;
      let extraAfter = baseSize * 0.35;

      if (parseMd) {
        if (/^###\s+/.test(line)) {
          line = line.replace(/^###\s+/, '');
          font = boldFont; size = baseSize * 1.18; extraAfter = baseSize * 0.45;
          y -= baseSize * 0.4;
        } else if (/^##\s+/.test(line)) {
          line = line.replace(/^##\s+/, '');
          font = boldFont; size = baseSize * 1.42; extraAfter = baseSize * 0.55;
          y -= baseSize * 0.65;
        } else if (/^#\s+/.test(line)) {
          line = line.replace(/^#\s+/, '');
          font = boldFont; size = baseSize * 1.78; extraAfter = baseSize * 0.7;
          y -= baseSize * 0.5;
        } else if (/^[-*]\s+/.test(line)) {
          line = '- ' + line.replace(/^[-*]\s+/, '');
          indent = 12;
        } else if (/^---+$/.test(line.trim())) {
          ensureSpace(16);
          page.drawLine({
            start: { x: marginPt, y: y - 4 },
            end: { x: pw - marginPt, y: y - 4 },
            thickness: 0.7,
            color: rgb(0.8, 0.8, 0.8)
          });
          y -= 16;
          continue;
        }
      }

      const wrapped = wrapLines(line, font, size, maxW - indent);
      const step = size * lineMult;
      for (const wl of wrapped) {
        ensureSpace(step);
        page.drawText(wl, { x: marginPt + indent, y: y - size, size, font, color: textColor });
        y -= step;
      }
      y -= extraAfter;
      if (onProgress && i % 25 === 0) onProgress(i / rawLines.length);
    }

    if (opts.pageNumbers) {
      const pages = doc.getPages();
      const total = pages.length;
      for (let i = 0; i < total; i++) {
        const label = `${i + 1} / ${total}`;
        const tw = regularFont.widthOfTextAtSize(label, 9);
        pages[i].drawText(label, {
          x: (pw - tw) / 2,
          y: Math.max(14, marginPt * 0.45),
          size: 9,
          font: regularFont,
          color: rgb(0.45, 0.45, 0.48)
        });
      }
    }

    if (onProgress) onProgress(1);
    const bytes = await savePdf(doc);
    return {
      blob: new Blob([bytes], { type: 'application/pdf' }),
      bytes,
      filename: U.sanitizeFilename(opts.filename || 'document.pdf'),
      pages: doc.getPageCount(),
      mime: 'application/pdf'
    };
  }

  /* ── 12. RESIZE PDF (VECTOR-EXACT!) ────────────────────────────────────── */
  async function resizePdf(srcBytes, baseName, opts = {}, onProgress) {
    const { PDFDocument, rgb } = assertPdfLib();
    const srcDoc = await PDFDocument.load(srcBytes);
    const out = await PDFDocument.create();
    const total = srcDoc.getPageCount();
    const targetSet = new Set(U.resolvePageScope(opts.scope || 'all', opts.range, total));
    const marginPt = U.toPt(opts.margin ?? 0, opts.marginUnit || opts.unit || 'mm');
    const fitMode = opts.fitMode || 'contain';
    const bg = U.hexToRgb01(opts.background || '#ffffff');

    for (let i = 0; i < total; i++) {
      const pNum = i + 1;
      const srcPage = srcDoc.getPage(i);
      if (!targetSet.has(pNum)) {
        const [copied] = await out.copyPages(srcDoc, [i]);
        out.addPage(copied);
      } else {
        const { width: sw, height: sh } = srcPage.getSize();
        const { w: tw, h: th } = getTargetPageSize(
          opts.pageSize || 'a4',
          opts.customW, opts.customH,
          opts.unit || 'mm',
          opts.orientation || 'auto',
          sw, sh
        );
        const embedded = await out.embedPage(srcPage);
        const page = out.addPage([tw, th]);
        page.drawRectangle({ x: 0, y: 0, width: tw, height: th, color: rgb(bg.r, bg.g, bg.b) });
        const rect = computeFittedRect(sw, sh, tw, th, marginPt, fitMode);
        page.drawPage(embedded, rect);
      }
      if (onProgress) onProgress((i + 1) / total);
    }

    const bytes = await savePdf(out);
    return {
      blob: new Blob([bytes], { type: 'application/pdf' }),
      bytes,
      filename: `${U.stripExt(baseName)}_resized.pdf`,
      pages: out.getPageCount(),
      mime: 'application/pdf'
    };
  }

  /* ── 13. COMPRESS PDF (PRESETS + EXACT TARGET KB / MB) ────────────────── */
  function targetToBytes(value, unit) {
    const num = Number(value);
    if (!Number.isFinite(num) || num <= 0) {
      throw new Error('Enter a valid target size greater than 0.');
    }
    const u = (unit || 'KB').toUpperCase();
    if (u === 'MB') return Math.round(num * 1024 * 1024);
    if (u === 'B' || u === 'BYTES') return Math.round(num);
    return Math.round(num * 1024); // KB
  }

  function scaleCanvasToWidth(srcCanvas, targetW) {
    const scale = Math.min(1, targetW / srcCanvas.width);
    if (scale >= 0.995) return srcCanvas;
    const c = document.createElement('canvas');
    c.width = Math.max(16, Math.round(srcCanvas.width * scale));
    c.height = Math.max(16, Math.round(srcCanvas.height * scale));
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(srcCanvas, 0, 0, c.width, c.height);
    return c;
  }

  async function buildPdfFromCanvases(pageRenders, dpiScale, quality) {
    const { PDFDocument } = assertPdfLib();
    const out = await PDFDocument.create();
    for (const pr of pageRenders) {
      const scaled = scaleCanvasToWidth(pr.canvas, pr.canvas.width * dpiScale);
      const blob = await window.PdfRenderer.canvasToBlob(scaled, 'image/jpeg', quality);
      const jpgBytes = new Uint8Array(await blob.arrayBuffer());
      const img = await out.embedJpg(jpgBytes);
      const page = out.addPage([pr.pageWidthPt, pr.pageHeightPt]);
      page.drawImage(img, { x: 0, y: 0, width: pr.pageWidthPt, height: pr.pageHeightPt });
    }
    return savePdf(out);
  }

  async function compressPdf(srcBytes, pdfJsDoc, baseName, opts = {}, onProgress) {
    const { PDFDocument } = assertPdfLib();
    const mode = opts.mode || 'balanced';

    if (mode === 'lossless') {
      const doc = await PDFDocument.load(srcBytes);
      if (opts.stripMetadata !== false) {
        doc.setTitle('');
        doc.setAuthor('');
        doc.setSubject('');
        doc.setKeywords([]);
        doc.setCreator('');
        doc.setProducer('VDS & CO');
      }
      const bytes = await doc.save({ useObjectStreams: true, addDefaultPage: false });
      if (onProgress) onProgress(1);
      return {
        blob: new Blob([bytes], { type: 'application/pdf' }),
        bytes,
        filename: `${U.stripExt(baseName)}_optimized.pdf`,
        pages: doc.getPageCount(),
        originalSize: srcBytes.length,
        mime: 'application/pdf',
        note: bytes.length >= srcBytes.length
          ? 'This PDF was already tightly optimized losslessly. Try "Target Size (KB / MB)" or a rasterize preset for stronger reduction.'
          : null
      };
    }

    // Exact Target Size Mode (real binary search over DPI scale + JPEG quality)
    if (mode === 'target') {
      const targetBytes = targetToBytes(opts.targetSize, opts.targetUnit || 'KB');
      const total = pdfJsDoc.numPages;

      // Step 1: check lossless first — if already under target and user prefers keeping vector text when possible
      const losslessDoc = await PDFDocument.load(srcBytes);
      const losslessBytes = await losslessDoc.save({ useObjectStreams: true, addDefaultPage: false });
      if (losslessBytes.length <= targetBytes) {
        if (onProgress) onProgress(1);
        return {
          blob: new Blob([losslessBytes], { type: 'application/pdf' }),
          bytes: losslessBytes,
          filename: `${U.stripExt(baseName)}_compressed.pdf`,
          pages: total,
          originalSize: srcBytes.length,
          targetBytes,
          targetHit: true,
          mime: 'application/pdf',
          note: `Already fits under your ${U.formatBytes(targetBytes)} target while keeping crisp vector text!`
        };
      }

      // Step 2: render each page once at 160 DPI (max reasonable base)
      const baseDpi = total > 20 ? 120 : 160;
      const renders = [];
      for (let i = 1; i <= total; i++) {
        renders.push(await window.PdfRenderer.renderPageToCanvas(pdfJsDoc, i, { dpi: baseDpi, background: '#ffffff' }));
        if (onProgress) onProgress((i / total) * 0.45);
      }

      // Step 3: search DPI tiers (from high -> low) and binary search JPEG quality inside each tier
      const scales = [1.0, 0.82, 0.66, 0.52, 0.40, 0.30];
      let bestBytes = null;
      let bestMeta = null;
      let hit = false;

      for (let si = 0; si < scales.length; si++) {
        const s = scales[si];
        // Quick check at lowest quality for this tier
        const lowQ = 0.14;
        const lowBytes = await buildPdfFromCanvases(renders, s, lowQ);
        if (!bestBytes || lowBytes.length < bestBytes.length) {
          bestBytes = lowBytes;
          bestMeta = { dpi: Math.round(baseDpi * s), quality: Math.round(lowQ * 100) };
        }
        if (lowBytes.length <= targetBytes) {
          // Binary search highest quality still <= targetBytes
          let lo = lowQ;
          let hi = 0.92;
          let tierBest = lowBytes;
          let tierQ = lowQ;
          for (let iter = 0; iter < 5; iter++) {
            const mid = (lo + hi) / 2;
            const trial = await buildPdfFromCanvases(renders, s, mid);
            if (trial.length <= targetBytes) {
              tierBest = trial;
              tierQ = mid;
              lo = mid;
            } else {
              hi = mid;
            }
          }
          bestBytes = tierBest;
          bestMeta = { dpi: Math.round(baseDpi * s), quality: Math.round(tierQ * 100) };
          hit = true;
          break;
        }
        if (onProgress) onProgress(0.45 + ((si + 1) / scales.length) * 0.5);
      }

      if (onProgress) onProgress(1);
      const note = hit
        ? `Target met at ~${bestMeta.dpi} DPI, ${bestMeta.quality}% JPEG quality.`
        : `Closest achievable size is ${U.formatBytes(bestBytes.length)} (requested ${U.formatBytes(targetBytes)}). Try a slightly higher target size for this ${total}-page PDF.`;

      return {
        blob: new Blob([bestBytes], { type: 'application/pdf' }),
        bytes: bestBytes,
        filename: `${U.stripExt(baseName)}_compressed.pdf`,
        pages: total,
        originalSize: srcBytes.length,
        targetBytes,
        targetHit: hit,
        mime: 'application/pdf',
        note
      };
    }

    // Rasterize presets preserving exact page dimensions in points
    const presets = {
      light:    { dpi: 180, quality: 0.80 },
      balanced: { dpi: 140, quality: 0.65 },
      strong:   { dpi: 105, quality: 0.50 },
      extreme:  { dpi: 78,  quality: 0.36 }
    };
    const cfg = presets[mode] || presets.balanced;
    const dpi = opts.customDpi || cfg.dpi;
    const quality = opts.customQuality || cfg.quality;

    const out = await PDFDocument.create();
    const total = pdfJsDoc.numPages;

    for (let i = 1; i <= total; i++) {
      const { canvas, pageWidthPt, pageHeightPt } = await window.PdfRenderer.renderPageToCanvas(pdfJsDoc, i, {
        dpi,
        background: '#ffffff'
      });
      const blob = await window.PdfRenderer.canvasToBlob(canvas, 'image/jpeg', quality);
      const jpgBytes = new Uint8Array(await blob.arrayBuffer());
      const img = await out.embedJpg(jpgBytes);
      const page = out.addPage([pageWidthPt, pageHeightPt]);
      page.drawImage(img, { x: 0, y: 0, width: pageWidthPt, height: pageHeightPt });
      if (onProgress) onProgress(i / total);
    }

    const bytes = await savePdf(out);
    return {
      blob: new Blob([bytes], { type: 'application/pdf' }),
      bytes,
      filename: `${U.stripExt(baseName)}_compressed.pdf`,
      pages: total,
      originalSize: srcBytes.length,
      mime: 'application/pdf',
      note: bytes.length >= srcBytes.length
        ? 'The output is not smaller than the original (your file may already be heavily compressed vector text). Try "Target Size (KB / MB)" or "Maximum" mode.'
        : null
    };
  }

  /* ── 13b. COMPRESS JPG / PNG / WEBP (PRESETS + EXACT TARGET KB / MB) ───── */
  function drawScaledImage(img, scale, mime, rotationDeg) {
    const rot = ((rotationDeg || 0) % 360 + 360) % 360;
    const swap = rot === 90 || rot === 270;
    const baseW = swap ? img.naturalHeight : img.naturalWidth;
    const baseH = swap ? img.naturalWidth : img.naturalHeight;
    const w = Math.max(16, Math.round(baseW * scale));
    const h = Math.max(16, Math.round(baseH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { alpha: mime === 'image/png' || mime === 'image/webp' });
    if (mime === 'image/jpeg') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.translate(w / 2, h / 2);
    ctx.rotate((rot * Math.PI) / 180);
    const drawW = swap ? h : w;
    const drawH = swap ? w : h;
    ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
    return { canvas, width: w, height: h };
  }

  async function compressSingleImageToTarget(img, item, mime, targetBytes, allowFallback) {
    const isLossless = mime === 'image/png';
    let effMime = mime;
    let bestBlob = null;
    let bestW = img.naturalWidth;
    let bestH = img.naturalHeight;
    let hit = false;

    const tryScaleQuality = async (testMime, scale, quality) => {
      const { canvas, width, height } = drawScaledImage(img, scale, testMime, item.rotation);
      const blob = await window.PdfRenderer.canvasToBlob(canvas, testMime, quality);
      return { blob, width, height };
    };

    const runLossySearch = async (testMime) => {
      const scales = [1.0, 0.88, 0.76, 0.64, 0.52, 0.42, 0.34, 0.26, 0.20, 0.14];
      for (const s of scales) {
        const minRes = await tryScaleQuality(testMime, s, 0.08);
        if (!bestBlob || minRes.blob.size < bestBlob.size) {
          bestBlob = minRes.blob; bestW = minRes.width; bestH = minRes.height;
        }
        if (minRes.blob.size <= targetBytes) {
          let lo = 0.08;
          let hi = 0.96;
          let tierBest = minRes;
          for (let iter = 0; iter < 6; iter++) {
            const mid = (lo + hi) / 2;
            const trial = await tryScaleQuality(testMime, s, mid);
            if (trial.blob.size <= targetBytes) {
              tierBest = trial;
              lo = mid;
            } else {
              hi = mid;
            }
          }
          bestBlob = tierBest.blob; bestW = tierBest.width; bestH = tierBest.height;
          effMime = testMime;
          return true;
        }
      }
      return false;
    };

    if (!isLossless) {
      hit = await runLossySearch(effMime);
    } else {
      // PNG is lossless — try original PNG first, then downscale
      const scales = [1.0, 0.88, 0.76, 0.64, 0.52, 0.42, 0.34, 0.26, 0.20];
      for (const s of scales) {
        const res = await tryScaleQuality('image/png', s, 1);
        if (!bestBlob || res.blob.size < bestBlob.size) {
          bestBlob = res.blob; bestW = res.width; bestH = res.height;
        }
        if (res.blob.size <= targetBytes) {
          hit = true;
          effMime = 'image/png';
          break;
        }
      }
      if (!hit && allowFallback) {
        // Fallback to high-quality JPEG so exact KB target is reached cleanly
        hit = await runLossySearch('image/jpeg');
      }
    }

    return { blob: bestBlob, width: bestW, height: bestH, mime: effMime, targetHit: hit };
  }

  async function compressImages(items, opts = {}, onProgress) {
    if (!items.length) throw new Error('Add at least one JPG, PNG, or WebP image.');
    const mode = opts.mode || 'target'; // preset | target
    const formatOpt = opts.format || 'original'; // original | jpeg | png | webp
    const qualityPct = Math.max(10, Math.min(100, Number(opts.quality) || 75));
    const maxDim = Number(opts.maxWidth) || 0;
    const allowFallback = opts.allowPngFallback !== false;
    const targetBytes = mode === 'target' ? targetToBytes(opts.targetSize, opts.targetUnit || 'KB') : null;

    const results = [];
    let totalOrig = 0;
    let totalOut = 0;
    let allHit = true;

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      totalOrig += item.size;
      const img = await U.loadImage(item.dataUrl);

      let mime = item.file.type;
      if (formatOpt === 'jpeg') mime = 'image/jpeg';
      else if (formatOpt === 'png') mime = 'image/png';
      else if (formatOpt === 'webp') mime = 'image/webp';
      else if (!['image/jpeg', 'image/png', 'image/webp'].includes(mime)) {
        mime = /\.png$/i.test(item.name) ? 'image/png' : /\.webp$/i.test(item.name) ? 'image/webp' : 'image/jpeg';
      }

      let outObj;
      if (mode === 'target') {
        outObj = await compressSingleImageToTarget(img, item, mime, targetBytes, allowFallback);
        if (!outObj.targetHit) allHit = false;
      } else {
        const baseMax = Math.max(img.naturalWidth, img.naturalHeight);
        const scale = maxDim > 0 && baseMax > maxDim ? maxDim / baseMax : 1;
        const { canvas, width, height } = drawScaledImage(img, scale, mime, item.rotation);
        const blob = await window.PdfRenderer.canvasToBlob(canvas, mime, qualityPct / 100);
        outObj = { blob, width, height, mime, targetHit: true };
      }

      const ext = outObj.mime === 'image/png' ? 'png' : outObj.mime === 'image/webp' ? 'webp' : 'jpg';
      const data = new Uint8Array(await outObj.blob.arrayBuffer());
      totalOut += outObj.blob.size;
      results.push({
        name: `${U.stripExt(item.name)}_compressed.${ext}`,
        data,
        blob: outObj.blob,
        previewUrl: URL.createObjectURL(outObj.blob),
        width: outObj.width,
        height: outObj.height,
        origSize: item.size,
        newSize: outObj.blob.size,
        targetHit: outObj.targetHit,
        convertedFromPng: mime === 'image/png' && outObj.mime === 'image/jpeg'
      });

      if (onProgress) onProgress(((i + 1) / items.length) * (items.length > 1 ? 0.85 : 1));
    }

    const anyConverted = results.some(r => r.convertedFromPng);
    let note = null;
    if (mode === 'target') {
      if (!allHit) {
        note = `One or more images couldn't reach ${U.formatBytes(targetBytes)} strictly while staying readable. Try JPG/WebP format or a slightly larger target size.`;
      } else if (anyConverted) {
        note = `Converted PNG to JPG automatically to hit your ${U.formatBytes(targetBytes)} target cleanly.`;
      } else {
        note = `All images compressed to fit within your ${U.formatBytes(targetBytes)} target!`;
      }
    }

    if (results.length === 1) {
      return {
        blob: results[0].blob,
        filename: results[0].name,
        images: results,
        originalSize: totalOrig,
        targetBytes,
        targetHit: results[0].targetHit,
        mime: results[0].blob.type,
        note
      };
    }

    const zipBlob = await U.createZipBlob(
      results.map(r => ({ name: r.name, data: r.data })),
      p => { if (onProgress) onProgress(0.85 + p * 0.15); }
    );
    return {
      blob: zipBlob,
      filename: `compressed_images_${results.length}_files.zip`,
      images: results,
      fileCount: results.length,
      originalSize: totalOrig,
      totalOutSize: totalOut,
      targetBytes,
      targetHit: allHit,
      mime: 'application/zip',
      note
    };
  }

  /* ── 14. CROP PDF ──────────────────────────────────────────────────────── */
  async function cropPdf(srcBytes, baseName, marginsPt, opts = {}, onProgress) {
    const { PDFDocument } = assertPdfLib();
    const doc = await PDFDocument.load(srcBytes);
    const total = doc.getPageCount();
    const targets = new Set(U.resolvePageScope(opts.scope || 'all', opts.range, total));

    for (let i = 0; i < total; i++) {
      const pNum = i + 1;
      if (!targets.has(pNum)) continue;
      const page = doc.getPage(i);
      const box = page.getCropBox() || page.getMediaBox();
      const rot = ((page.getRotation().angle || 0) % 360 + 360) % 360;

      // Map visual margins (top, right, bottom, left) to unrotated PDF box coordinates
      let { top = 0, right = 0, bottom = 0, left = 0 } = marginsPt;
      let mL = left, mR = right, mT = top, mB = bottom;
      if (rot === 90)       { mL = bottom; mR = top;    mT = left;   mB = right; }
      else if (rot === 180) { mL = right;  mR = left;   mT = bottom; mB = top; }
      else if (rot === 270) { mL = top;    mR = bottom; mT = right;  mB = left; }

      const nx = box.x + mL;
      const ny = box.y + mB;
      const nw = Math.max(24, box.width - mL - mR);
      const nh = Math.max(24, box.height - mT - mB);
      page.setCropBox(nx, ny, nw, nh);
      page.setMediaBox(nx, ny, nw, nh);
      if (onProgress) onProgress(pNum / total);
    }

    const bytes = await savePdf(doc);
    return {
      blob: new Blob([bytes], { type: 'application/pdf' }),
      bytes,
      filename: `${U.stripExt(baseName)}_cropped.pdf`,
      pages: total,
      mime: 'application/pdf'
    };
  }

  /* ── 15. N-UP (MULTIPLE PAGES PER SHEET) ───────────────────────────────── */
  async function nupPdf(srcBytes, baseName, opts = {}, onProgress) {
    const { PDFDocument, rgb } = assertPdfLib();
    const srcDoc = await PDFDocument.load(srcBytes);
    const total = srcDoc.getPageCount();
    const perSheet = parseInt(opts.perSheet, 10) || 4;
    const layouts = {
      2: { cols: 2, rows: 1 },
      4: { cols: 2, rows: 2 },
      6: { cols: 3, rows: 2 },
      9: { cols: 3, rows: 3 }
    };
    const baseLayout = layouts[perSheet] || layouts[4];
    const orient = opts.orientation || (perSheet === 2 || perSheet === 6 ? 'landscape' : 'portrait');
    const { w: sheetW, h: sheetH } = getTargetPageSize(opts.pageSize || 'a4', 210, 297, 'mm', orient);
    const cols = sheetW > sheetH ? Math.max(baseLayout.cols, baseLayout.rows) : Math.min(baseLayout.cols, baseLayout.rows);
    const rows = sheetW > sheetH ? Math.min(baseLayout.cols, baseLayout.rows) : Math.max(baseLayout.cols, baseLayout.rows);
    const marginPt = U.toPt(opts.marginMm ?? 10, 'mm');
    const gapPt = U.toPt(opts.gapMm ?? 5, 'mm');

    const cellW = (sheetW - marginPt * 2 - gapPt * (cols - 1)) / cols;
    const cellH = (sheetH - marginPt * 2 - gapPt * (rows - 1)) / rows;

    const out = await PDFDocument.create();
    const embeddedPages = await out.embedPages(srcDoc.getPages());

    for (let i = 0; i < total; i += perSheet) {
      const sheet = out.addPage([sheetW, sheetH]);
      sheet.drawRectangle({ x: 0, y: 0, width: sheetW, height: sheetH, color: rgb(1, 1, 1) });

      for (let slot = 0; slot < perSheet && i + slot < total; slot++) {
        const col = slot % cols;
        const row = Math.floor(slot / cols);
        const cx = marginPt + col * (cellW + gapPt);
        const cy = sheetH - marginPt - (row + 1) * cellH - row * gapPt;
        const ep = embeddedPages[i + slot];
        const rect = computeFittedRect(ep.width, ep.height, cellW, cellH, opts.drawBorders ? 2 : 0, 'contain');

        sheet.drawPage(ep, {
          x: cx + rect.x,
          y: cy + rect.y,
          width: rect.width,
          height: rect.height
        });
        if (opts.drawBorders) {
          sheet.drawRectangle({
            x: cx, y: cy, width: cellW, height: cellH,
            borderColor: rgb(0.75, 0.75, 0.78), borderWidth: 0.6
          });
        }
      }
      if (onProgress) onProgress(Math.min(1, (i + perSheet) / total));
    }

    const bytes = await savePdf(out);
    return {
      blob: new Blob([bytes], { type: 'application/pdf' }),
      bytes,
      filename: `${U.stripExt(baseName)}_${perSheet}up.pdf`,
      pages: out.getPageCount(),
      mime: 'application/pdf'
    };
  }

  /* ── 16. WATERMARK PDF ─────────────────────────────────────────────────── */
  async function watermarkPdf(srcBytes, baseName, opts = {}, onProgress) {
    const { PDFDocument, rgb, degrees } = assertPdfLib();
    const doc = await PDFDocument.load(srcBytes);
    const total = doc.getPageCount();
    const targets = new Set(U.resolvePageScope(opts.scope || 'all', opts.range, total));
    const opacity = Math.max(0.03, Math.min(1, (Number(opts.opacity) ?? 25) / 100));
    const angle = Number(opts.rotation ?? -35);
    const tiled = opts.position === 'tiled';
    const font = await doc.embedFont(getStandardFontName('helvetica', true, false));
    const c = U.hexToRgb01(opts.color || '#dc3f34');

    let imgEmbedded = null;
    if (opts.type === 'image' && opts.imageBytes) {
      imgEmbedded = opts.imageType === 'png'
        ? await doc.embedPng(opts.imageBytes)
        : await doc.embedJpg(opts.imageBytes);
    }

    const getAnchor = (pos, pw, ph, ew, eh) => {
      const m = 36;
      const map = {
        'tl': [m, ph - eh - m],           'tc': [(pw - ew) / 2, ph - eh - m], 'tr': [pw - ew - m, ph - eh - m],
        'ml': [m, (ph - eh) / 2],         'mc': [(pw - ew) / 2, (ph - eh) / 2], 'mr': [pw - ew - m, (ph - eh) / 2],
        'bl': [m, m],                     'bc': [(pw - ew) / 2, m],           'br': [pw - ew - m, m]
      };
      return map[pos] || map.mc;
    };

    for (let i = 0; i < total; i++) {
      const pNum = i + 1;
      if (!targets.has(pNum)) continue;
      const page = doc.getPage(i);
      const { width: pw, height: ph } = page.getSize();

      if (opts.type === 'image' && imgEmbedded) {
        const scalePct = (Number(opts.imageScale) || 35) / 100;
        const iw = pw * scalePct;
        const ih = (iw * imgEmbedded.height) / imgEmbedded.width;
        if (tiled) {
          for (let y = -ih; y < ph + ih; y += ih + 90) {
            for (let x = -iw; x < pw + iw; x += iw + 90) {
              page.drawImage(imgEmbedded, { x, y, width: iw, height: ih, opacity, rotate: degrees(angle) });
            }
          }
        } else {
          const [x, y] = getAnchor(opts.position || 'mc', pw, ph, iw, ih);
          page.drawImage(imgEmbedded, { x, y, width: iw, height: ih, opacity, rotate: degrees(angle) });
        }
      } else {
        const text = sanitizeWinAnsi(opts.text || 'CONFIDENTIAL');
        const size = Number(opts.fontSize) || 44;
        const tw = font.widthOfTextAtSize(text, size);
        const rad = (angle * Math.PI) / 180;

        if (tiled) {
          const stepX = Math.max(150, tw + 70);
          const stepY = Math.max(120, size * 3.4);
          for (let y = -ph * 0.25; y < ph * 1.25; y += stepY) {
            for (let x = -pw * 0.25; x < pw * 1.25; x += stepX) {
              page.drawText(text, { x, y, size, font, color: rgb(c.r, c.g, c.b), opacity, rotate: degrees(angle) });
            }
          }
        } else {
          const [bx, by] = getAnchor(opts.position || 'mc', pw, ph, tw, size);
          // Center rotation around anchor midpoint
          const cx = bx + tw / 2;
          const cy = by + size / 2;
          const rx = cx - (tw / 2) * Math.cos(rad) + (size / 2) * Math.sin(rad);
          const ry = cy - (tw / 2) * Math.sin(rad) - (size / 2) * Math.cos(rad);
          page.drawText(text, { x: rx, y: ry, size, font, color: rgb(c.r, c.g, c.b), opacity, rotate: degrees(angle) });
        }
      }
      if (onProgress) onProgress(pNum / total);
    }

    const bytes = await savePdf(doc);
    return {
      blob: new Blob([bytes], { type: 'application/pdf' }),
      bytes,
      filename: `${U.stripExt(baseName)}_watermarked.pdf`,
      pages: total,
      mime: 'application/pdf'
    };
  }

  /* ── 17. ADD PAGE NUMBERS ──────────────────────────────────────────────── */
  async function addPageNumbers(srcBytes, baseName, opts = {}, onProgress) {
    const { PDFDocument, rgb } = assertPdfLib();
    const doc = await PDFDocument.load(srcBytes);
    const total = doc.getPageCount();
    const startNum = parseInt(opts.startNum, 10) || 1;
    const skipFirst = !!opts.skipFirst;
    const size = Number(opts.fontSize) || 10.5;
    const marginPt = U.toPt(opts.marginMm ?? 10, 'mm');
    const font = await doc.embedFont(getStandardFontName(opts.fontFamily || 'helvetica', !!opts.bold, false));
    const c = U.hexToRgb01(opts.color || '#3f3f46');
    const format = opts.format || 'pageOf';
    const pos = opts.position || 'bc';

    const makeLabel = (idx) => {
      const n = startNum + idx - (skipFirst ? 1 : 0);
      const tot = startNum + total - 1 - (skipFirst ? 1 : 0);
      if (format === 'num') return String(n);
      if (format === 'page') return `Page ${n}`;
      if (format === 'slash') return `${n} / ${tot}`;
      if (format === 'roman') return U.toRoman(n);
      if (format === 'custom') {
        return sanitizeWinAnsi((opts.template || 'Page {n} of {total}')
          .replace(/\{n\}/g, n)
          .replace(/\{total\}/g, tot));
      }
      return `Page ${n} of ${tot}`;
    };

    for (let i = 0; i < total; i++) {
      if (skipFirst && i === 0) continue;
      const page = doc.getPage(i);
      const { width: pw, height: ph } = page.getSize();
      const label = makeLabel(i);
      const tw = font.widthOfTextAtSize(label, size);
      let x = (pw - tw) / 2;
      if (pos.endsWith('l')) x = marginPt;
      if (pos.endsWith('r')) x = pw - tw - marginPt;
      const y = pos.startsWith('t') ? ph - marginPt - size : marginPt;

      page.drawText(label, { x, y, size, font, color: rgb(c.r, c.g, c.b) });
      if (onProgress) onProgress((i + 1) / total);
    }

    const bytes = await savePdf(doc);
    return {
      blob: new Blob([bytes], { type: 'application/pdf' }),
      bytes,
      filename: `${U.stripExt(baseName)}_numbered.pdf`,
      pages: total,
      mime: 'application/pdf'
    };
  }

  /* ── 18. SIGN & ANNOTATE PDF ───────────────────────────────────────────── */
  async function applyAnnotations(srcBytes, baseName, annotations, onProgress) {
    const { PDFDocument, rgb } = assertPdfLib();
    const doc = await PDFDocument.load(srcBytes);
    const total = doc.getPageCount();
    const fontReg = await doc.embedFont(getStandardFontName('helvetica', false, false));
    const fontBold = await doc.embedFont(getStandardFontName('helvetica', true, false));
    const imgCache = new Map();

    for (let idx = 0; idx < annotations.length; idx++) {
      const a = annotations[idx];
      const page = doc.getPage(a.page - 1);
      if (!page) continue;
      const { width: pw, height: ph } = page.getSize();

      // Normalized fractions (0..1) relative to rendered visual page top-left
      const x = a.nx * pw;
      const w = a.nw * pw;
      const h = a.nh * ph;
      const yTop = a.ny * ph;
      const y = ph - yTop - h;

      if (a.type === 'image' && a.dataUrl) {
        let embedded = imgCache.get(a.dataUrl);
        if (!embedded) {
          const res = await fetch(a.dataUrl);
          const bytes = new Uint8Array(await res.arrayBuffer());
          embedded = a.dataUrl.startsWith('data:image/jpeg')
            ? await doc.embedJpg(bytes)
            : await doc.embedPng(bytes);
          imgCache.set(a.dataUrl, embedded);
        }
        page.drawImage(embedded, { x, y, width: w, height: h });
      } else if (a.type === 'whiteout') {
        page.drawRectangle({ x, y, width: w, height: h, color: rgb(1, 1, 1) });
      } else if (a.type === 'highlight') {
        const c = U.hexToRgb01(a.color || '#facc15');
        page.drawRectangle({ x, y, width: w, height: h, color: rgb(c.r, c.g, c.b), opacity: 0.36 });
      } else if (a.type === 'rect') {
        const c = U.hexToRgb01(a.color || '#dc3f34');
        page.drawRectangle({ x, y, width: w, height: h, borderColor: rgb(c.r, c.g, c.b), borderWidth: 2 });
      } else if (a.type === 'text') {
        const font = a.bold ? fontBold : fontReg;
        const size = Math.max(7, (a.fontSize || 15) * (pw / (a.stageW || pw)));
        const c = U.hexToRgb01(a.color || '#18181b');
        const lines = sanitizeWinAnsi(a.text || '').split('\n');
        let ly = ph - yTop - size;
        for (const line of lines) {
          page.drawText(line, { x, y: ly, size, font, color: rgb(c.r, c.g, c.b) });
          ly -= size * 1.25;
        }
      }
      if (onProgress) onProgress((idx + 1) / annotations.length);
    }

    const bytes = await savePdf(doc);
    return {
      blob: new Blob([bytes], { type: 'application/pdf' }),
      bytes,
      filename: `${U.stripExt(baseName)}_signed.pdf`,
      pages: total,
      mime: 'application/pdf'
    };
  }

  /* ── 19. PROTECT PDF (REAL ENCRYPTION via @cantoo/pdf-lib) ─────────────── */
  async function protectPdf(srcBytes, baseName, opts = {}, onProgress) {
    const { PDFDocument } = assertPdfLib();
    const userPwd = (opts.userPassword || '').trim();
    const ownerPwd = (opts.ownerPassword || userPwd).trim();
    if (!userPwd && !ownerPwd) throw new Error('Enter a password to protect this PDF.');

    const doc = await PDFDocument.load(srcBytes);
    if (typeof doc.encrypt !== 'function') {
      throw new Error('Encryption module is unavailable in this browser.');
    }

    doc.encrypt({
      userPassword: userPwd,
      ownerPassword: ownerPwd,
      permissions: {
        printing: opts.allowPrint ? 'highResolution' : false,
        modifying: !!opts.allowModify,
        copying: !!opts.allowCopy,
        annotating: !!opts.allowAnnotate,
        fillingForms: !!opts.allowAnnotate,
        contentAccessibility: true,
        documentAssembly: !!opts.allowModify
      }
    });

    if (onProgress) onProgress(0.6);
    const bytes = await doc.save({ useObjectStreams: false });
    if (onProgress) onProgress(1);
    return {
      blob: new Blob([bytes], { type: 'application/pdf' }),
      bytes,
      filename: `${U.stripExt(baseName)}_protected.pdf`,
      pages: doc.getPageCount(),
      mime: 'application/pdf'
    };
  }

  /* ── 20. UNLOCK PDF ────────────────────────────────────────────────────── */
  async function unlockPdf(srcBytes, baseName, password, onProgress) {
    const { PDFDocument } = assertPdfLib();
    try {
      const doc = await PDFDocument.load(srcBytes, { password: password || '' });
      const out = await PDFDocument.create();
      const copied = await out.copyPages(doc, doc.getPageIndices());
      copied.forEach(p => out.addPage(p));
      const bytes = await savePdf(out);
      if (onProgress) onProgress(1);
      return {
        blob: new Blob([bytes], { type: 'application/pdf' }),
        bytes,
        filename: `${U.stripExt(baseName)}_unlocked.pdf`,
        pages: out.getPageCount(),
        mime: 'application/pdf'
      };
    } catch (e) {
      // Fallback: try pdf.js decryption + re-render if encryption variant isn't supported by pdf-lib
      if (!password) throw new Error('This PDF requires a password to unlock.');
      let pdfJsDoc;
      try {
        pdfJsDoc = await window.PdfRenderer.openDocument(srcBytes, password);
      } catch (err2) {
        throw new Error('Incorrect password or unsupported encryption format.');
      }
      const out = await PDFDocument.create();
      for (let i = 1; i <= pdfJsDoc.numPages; i++) {
        const { canvas, pageWidthPt, pageHeightPt } = await window.PdfRenderer.renderPageToCanvas(pdfJsDoc, i, { dpi: 180 });
        const blob = await window.PdfRenderer.canvasToBlob(canvas, 'image/jpeg', 0.9);
        const img = await out.embedJpg(new Uint8Array(await blob.arrayBuffer()));
        const page = out.addPage([pageWidthPt, pageHeightPt]);
        page.drawImage(img, { x: 0, y: 0, width: pageWidthPt, height: pageHeightPt });
        if (onProgress) onProgress(i / pdfJsDoc.numPages);
      }
      const bytes = await savePdf(out);
      return {
        blob: new Blob([bytes], { type: 'application/pdf' }),
        bytes,
        filename: `${U.stripExt(baseName)}_unlocked.pdf`,
        pages: pdfJsDoc.numPages,
        mime: 'application/pdf'
      };
    }
  }

  /* ── 21. METADATA & INSPECTOR ──────────────────────────────────────────── */
  async function inspectPdf(srcBytes) {
    const { PDFDocument } = assertPdfLib();
    const doc = await PDFDocument.load(srcBytes, { updateMetadata: false, ignoreEncryption: true });
    const pages = doc.getPages().map((p, i) => {
      const sz = p.getSize();
      return {
        page: i + 1,
        widthPt: sz.width,
        heightPt: sz.height,
        rotation: p.getRotation().angle || 0,
        paper: U.detectPaperName(sz.width, sz.height)
      };
    });
    return {
      pageCount: pages.length,
      pages,
      isEncrypted: !!doc.isEncrypted,
      title: doc.getTitle() || '',
      author: doc.getAuthor() || '',
      subject: doc.getSubject() || '',
      keywords: (doc.getKeywords() || ''),
      creator: doc.getCreator() || '',
      producer: doc.getProducer() || '',
      creationDate: doc.getCreationDate() ? doc.getCreationDate().toISOString().slice(0, 10) : '—',
      modificationDate: doc.getModificationDate() ? doc.getModificationDate().toISOString().slice(0, 10) : '—'
    };
  }

  async function updateMetadata(srcBytes, baseName, meta, stripAll) {
    const { PDFDocument } = assertPdfLib();
    const doc = await PDFDocument.load(srcBytes, { updateMetadata: false });
    if (stripAll) {
      doc.setTitle('');
      doc.setAuthor('');
      doc.setSubject('');
      doc.setKeywords([]);
      doc.setCreator('');
      doc.setProducer('');
    } else {
      doc.setTitle(meta.title || '');
      doc.setAuthor(meta.author || '');
      doc.setSubject(meta.subject || '');
      doc.setKeywords(meta.keywords ? meta.keywords.split(',').map(s => s.trim()).filter(Boolean) : []);
      doc.setCreator(meta.creator || '');
      doc.setProducer(meta.producer || '');
      doc.setModificationDate(new Date());
    }
    const bytes = await savePdf(doc);
    return {
      blob: new Blob([bytes], { type: 'application/pdf' }),
      bytes,
      filename: `${U.stripExt(baseName)}_${stripAll ? 'cleaned' : 'updated'}.pdf`,
      pages: doc.getPageCount(),
      mime: 'application/pdf'
    };
  }

  /* ── 8B. PDF TO EXCEL (.xlsx / .csv) ───────────────────────────────────── */
  async function extractExcelPageRows(pdfJsDoc, pageNum, mode) {
    const page = await pdfJsDoc.getPage(pageNum);
    const vp = page.getViewport({ scale: 1 });
    const content = await page.getTextContent({ includeMarkedContent: false });

    const items = [];
    for (const it of content.items) {
      if (!('str' in it) || !it.str.trim()) continue;
      const tx = it.transform || [1, 0, 0, 1, 0, 0];
      const fontSize = Math.max(4, Math.hypot(tx[0], tx[1]) || it.height || 10);
      const x = tx[4];
      const y = vp.height - tx[5];
      const width = Math.max(0, it.width || (it.str.length * fontSize * 0.5));
      const bold = /bold|black|heavy|semibold|demi|medi/i.test(it.fontName || '');
      items.push({ str: it.str, x, endX: x + width, y, width, fontSize, bold });
    }
    if (!items.length) return { rows: [], boldRows: new Set() };

    items.sort((a, b) => {
      const tol = Math.min(a.fontSize, b.fontSize) * 0.45;
      if (Math.abs(a.y - b.y) > tol) return a.y - b.y;
      return a.x - b.x;
    });

    // Group items into visual rows
    const rawRows = [];
    for (const it of items) {
      const prev = rawRows[rawRows.length - 1];
      const tol = prev ? Math.max(2.5, Math.min(prev.avgSize, it.fontSize) * 0.45) : 0;
      if (prev && Math.abs(prev.y - it.y) <= tol) {
        prev.items.push(it);
        prev.avgSize = (prev.avgSize * prev.count + it.fontSize) / (prev.count + 1);
        prev.count++;
      } else {
        rawRows.push({ y: it.y, avgSize: it.fontSize, count: 1, items: [it] });
      }
    }

    // Merge close horizontal items within each row into cell tokens
    const tokenRows = rawRows.map(r => {
      r.items.sort((a, b) => a.x - b.x);
      const tokens = [];
      let boldCount = 0;
      for (const it of r.items) {
        const clean = it.str.replace(/\s+/g, ' ').trim();
        if (!clean) continue;
        if (it.bold) boldCount++;
        const last = tokens[tokens.length - 1];
        const gap = last ? (it.x - last.endX) : Infinity;
        if (last && gap <= r.avgSize * 1.35) {
          last.text += (gap > r.avgSize * 0.2 ? ' ' : '') + clean;
          last.endX = Math.max(last.endX, it.endX);
        } else {
          tokens.push({ text: clean, x: it.x, endX: it.endX });
        }
      }
      return {
        tokens: tokens.filter(t => t.text.length > 0),
        isBold: r.items.length > 0 && (boldCount / r.items.length) >= 0.6
      };
    }).filter(r => r.tokens.length > 0);

    const boldRows = new Set();
    if (mode === 'lines') {
      const rows = tokenRows.map((r, i) => {
        if (r.isBold) boldRows.add(i);
        return r.tokens.map(t => t.text);
      });
      return { rows, boldRows };
    }

    // Smart column alignment: cluster X-intervals from multi-cell rows
    const candidates = [];
    for (const r of tokenRows) {
      if (r.tokens.length < 2) continue;
      for (const t of r.tokens) {
        if ((t.endX - t.x) < vp.width * 0.55) candidates.push(t);
      }
    }
    if (!candidates.length) {
      const rows = tokenRows.map((r, i) => {
        if (r.isBold) boldRows.add(i);
        return r.tokens.map(t => t.text);
      });
      return { rows, boldRows };
    }

    candidates.sort((a, b) => a.x - b.x);
    const cols = [];
    for (const t of candidates) {
      let best = null;
      let bestScore = -1;
      for (const c of cols) {
        const overlap = Math.min(c.maxX, t.endX) - Math.max(c.minX, t.x);
        if (overlap >= 2) {
          if (overlap > bestScore) { bestScore = overlap; best = c; }
        }
      }
      if (best) {
        best.minX = Math.min(best.minX, t.x);
        best.maxX = Math.max(best.maxX, t.endX);
      } else {
        cols.push({ minX: t.x, maxX: t.endX });
      }
    }
    cols.sort((a, b) => a.minX - b.minX);

    const rows = tokenRows.map((r, rowIdx) => {
      if (r.isBold) boldRows.add(rowIdx);
      if (r.tokens.length === 1 && (r.tokens[0].endX - r.tokens[0].x) > vp.width * 0.5) {
        return [r.tokens[0].text];
      }
      const rowArr = new Array(cols.length).fill('');
      for (const t of r.tokens) {
        let bestIdx = 0;
        let bestOverlap = -Infinity;
        const tMid = (t.x + t.endX) / 2;
        for (let ci = 0; ci < cols.length; ci++) {
          const c = cols[ci];
          const overlap = Math.min(c.maxX, t.endX) - Math.max(c.minX, t.x);
          if (overlap > bestOverlap) {
            bestOverlap = overlap;
            bestIdx = ci;
          }
        }
        if (bestOverlap < 0) {
          let minDist = Infinity;
          for (let ci = 0; ci < cols.length; ci++) {
            const cMid = (cols[ci].minX + cols[ci].maxX) / 2;
            const d = Math.abs(tMid - cMid);
            if (d < minDist) { minDist = d; bestIdx = ci; }
          }
        }
        rowArr[bestIdx] = rowArr[bestIdx] ? `${rowArr[bestIdx]} ${t.text}` : t.text;
      }
      while (rowArr.length > 1 && rowArr[rowArr.length - 1] === '') rowArr.pop();
      return rowArr;
    });

    return { rows, boldRows };
  }

  async function buildXlsxBlob(sheets, parseNumbers = true) {
    if (!window.JSZip) throw new Error('ZIP library failed to load.');
    const zip = new window.JSZip();

    const cleanXml = s => String(s == null ? '' : s).replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '');
    const escXml = s => cleanXml(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
    const colLetter = idx => {
      let s = '';
      let n = idx + 1;
      while (n > 0) {
        const rem = (n - 1) % 26;
        s = String.fromCharCode(65 + rem) + s;
        n = Math.floor((n - 1) / 26);
      }
      return s;
    };
    const tryNumber = val => {
      if (!parseNumbers) return null;
      const t = String(val || '').trim();
      if (!t || (t.length > 1 && /^-?0\d/.test(t))) return null;
      if (!/^-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?$/.test(t)) return null;
      const plain = t.replace(/,/g, '');
      const intDigits = plain.replace('-', '').split('.')[0];
      if (intDigits.length > 15) return null;
      const num = Number(plain);
      return Number.isFinite(num) ? num : null;
    };

    const sharedStrings = [];
    const sharedMap = new Map();
    const internString = val => {
      const s = cleanXml(val);
      if (sharedMap.has(s)) return sharedMap.get(s);
      const id = sharedStrings.length;
      sharedStrings.push(s);
      sharedMap.set(s, id);
      return id;
    };

    // Sanitize and deduplicate sheet names (Excel max 31 chars, forbidden \ / ? * [ ] :)
    const usedNames = new Set();
    const safeSheets = sheets.map((sh, i) => {
      let base = cleanXml(sh.name || `Page ${i + 1}`).replace(/[\\/?*\[\]:]/g, ' ').trim() || `Sheet ${i + 1}`;
      base = base.slice(0, 31);
      let candidate = base;
      let suffix = 2;
      while (usedNames.has(candidate.toLowerCase())) {
        const tag = ` (${suffix++})`;
        candidate = base.slice(0, 31 - tag.length) + tag;
      }
      usedNames.add(candidate.toLowerCase());
      return { ...sh, name: candidate };
    });

    const contentTypeOverrides = [
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>',
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>',
      '<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>'
    ];
    const wbRels = [];
    const wbSheets = [];

    safeSheets.forEach((sh, idx) => {
      const num = idx + 1;
      contentTypeOverrides.push(
        `<Override PartName="/xl/worksheets/sheet${num}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
      );
      wbRels.push(`<Relationship Id="rId${num}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${num}.xml"/>`);
      wbSheets.push(`<sheet name="${escXml(sh.name)}" sheetId="${num}" r:id="rId${num}"/>`);

      const maxCols = sh.rows.reduce((m, r) => Math.max(m, r.length), 1);
      const colWidths = new Array(maxCols).fill(10);
      for (const r of sh.rows) {
        for (let ci = 0; ci < r.length; ci++) {
          const len = String(r[ci] || '').length;
          if (len + 3 > colWidths[ci]) colWidths[ci] = Math.min(54, len + 3);
        }
      }
      const colsXml = `<cols>${colWidths.map((w, ci) => `<col min="${ci + 1}" max="${ci + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>`;

      const rowsXml = sh.rows.map((r, ri) => {
        const rNum = ri + 1;
        const styleId = (sh.boldRows && sh.boldRows.has(ri)) ? 1 : 0;
        const cellsXml = [];
        for (let ci = 0; ci < r.length; ci++) {
          const raw = r[ci];
          if (raw === '' || raw === null || raw === undefined) continue;
          const ref = `${colLetter(ci)}${rNum}`;
          const numVal = tryNumber(raw);
          if (numVal !== null) {
            cellsXml.push(`<c r="${ref}" t="n" s="${styleId}"><v>${numVal}</v></c>`);
          } else {
            const sIdx = internString(raw);
            cellsXml.push(`<c r="${ref}" t="s" s="${styleId}"><v>${sIdx}</v></c>`);
          }
        }
        return cellsXml.length ? `<row r="${rNum}">${cellsXml.join('')}</row>` : '';
      }).filter(Boolean).join('');

      const wsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
        colsXml + `<sheetData>${rowsXml}</sheetData></worksheet>`;
      zip.file(`xl/worksheets/sheet${num}.xml`, wsXml);
    });

    const stylesId = safeSheets.length + 1;
    const stringsId = safeSheets.length + 2;
    wbRels.push(`<Relationship Id="rId${stylesId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`);
    wbRels.push(`<Relationship Id="rId${stringsId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>`);

    zip.file('[Content_Types].xml',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
      `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
      `<Default Extension="xml" ContentType="application/xml"/>` +
      contentTypeOverrides.join('') + `</Types>`);

    zip.file('_rels/.rels',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
      `</Relationships>`);

    zip.file('xl/workbook.xml',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
      `<sheets>${wbSheets.join('')}</sheets></workbook>`);

    zip.file('xl/_rels/workbook.xml.rels',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${wbRels.join('')}</Relationships>`);

    zip.file('xl/styles.xml',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
      `<fonts count="2">` +
        `<font><sz val="11"/><name val="Calibri"/></font>` +
        `<font><b/><sz val="11"/><name val="Calibri"/></font>` +
      `</fonts>` +
      `<fills count="3">` +
        `<fill><patternFill patternType="none"/></fill>` +
        `<fill><patternFill patternType="gray125"/></fill>` +
        `<fill><patternFill patternType="solid"><fgColor rgb="FFF3F4F6"/></patternFill></fill>` +
      `</fills>` +
      `<borders count="2">` +
        `<border><left/><right/><top/><bottom/><diagonal/></border>` +
        `<border><left style="thin"><color rgb="FFE2E2DD"/></left><right style="thin"><color rgb="FFE2E2DD"/></right><top style="thin"><color rgb="FFE2E2DD"/></top><bottom style="thin"><color rgb="FFE2E2DD"/></bottom><diagonal/></border>` +
      `</borders>` +
      `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
      `<cellXfs count="2">` +
        `<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>` +
        `<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>` +
      `</cellXfs>` +
      `<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>` +
      `</styleSheet>`);

    const siXml = sharedStrings.map(s => `<si><t xml:space="preserve">${escXml(s)}</t></si>`).join('');
    zip.file('xl/sharedStrings.xml',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${sharedStrings.length}" uniqueCount="${sharedStrings.length}">${siXml}</sst>`);

    return zip.generateAsync({
      type: 'blob',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      compression: 'DEFLATE',
      compressionOptions: { level: 6 }
    });
  }

  async function pdfToExcel(pdfJsDoc, baseName, opts = {}, onProgress) {
    const total = pdfJsDoc.numPages;
    const pageNums = U.resolvePageScope(opts.scope || 'all', opts.range, total);
    if (!pageNums.length) throw new Error('No pages selected.');

    const mode = opts.mode || 'smart';
    const sheetMode = opts.sheetMode || 'perPage';
    const format = opts.format || 'xlsx';
    const parseNumbers = opts.parseNumbers !== false;
    const stem = U.stripExt(baseName);

    const perPage = [];
    let totalRows = 0;
    for (let i = 0; i < pageNums.length; i++) {
      const pNum = pageNums[i];
      const extracted = await extractExcelPageRows(pdfJsDoc, pNum, mode);
      totalRows += extracted.rows.length;
      perPage.push({ pageNum: pNum, ...extracted });
      if (onProgress) onProgress(0.1 + ((i + 1) / pageNums.length) * 0.72);
    }

    if (totalRows === 0) {
      throw new Error('No selectable text found on the selected pages. Scanned image PDFs require OCR to extract tables.');
    }

    let sheets = [];
    if (sheetMode === 'single') {
      const combinedRows = [];
      const combinedBold = new Set();
      perPage.forEach((pg, idx) => {
        if (!pg.rows.length) return;
        if (idx > 0 && combinedRows.length > 0) combinedRows.push([]);
        const offset = combinedRows.length;
        pg.rows.forEach((r, ri) => {
          combinedRows.push(r);
          if (pg.boldRows.has(ri)) combinedBold.add(offset + ri);
        });
      });
      sheets = [{ name: 'Extracted Data', rows: combinedRows, boldRows: combinedBold }];
    } else {
      sheets = perPage
        .filter(pg => pg.rows.length > 0)
        .map(pg => ({ name: `Page ${pg.pageNum}`, rows: pg.rows, boldRows: pg.boldRows }));
    }

    const toCsv = rows => '\uFEFF' + rows.map(r => r.map(cell => {
      const s = String(cell == null ? '' : cell);
      return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    }).join(',')).join('\r\n');

    if (format === 'csv') {
      if (sheets.length === 1) {
        const csv = toCsv(sheets[0].rows);
        if (onProgress) onProgress(1);
        return {
          blob: new Blob([csv], { type: 'text/csv;charset=utf-8' }),
          filename: `${stem}.csv`,
          pages: pageNums.length,
          rows: totalRows,
          sheets: 1,
          mime: 'text/csv;charset=utf-8'
        };
      }
      const entries = sheets.map(sh => ({
        name: `${stem}_${sh.name.toLowerCase().replace(/\s+/g, '_')}.csv`,
        data: new TextEncoder().encode(toCsv(sh.rows))
      }));
      const zipBlob = await U.buildZip(entries);
      if (onProgress) onProgress(1);
      return {
        blob: zipBlob,
        filename: `${stem}_csv_sheets.zip`,
        pages: pageNums.length,
        rows: totalRows,
        sheets: sheets.length,
        fileCount: entries.length,
        mime: 'application/zip'
      };
    }

    const xlsxBlob = await buildXlsxBlob(sheets, parseNumbers);
    if (onProgress) onProgress(1);
    return {
      blob: xlsxBlob,
      filename: `${stem}.xlsx`,
      pages: pageNums.length,
      rows: totalRows,
      sheets: sheets.length,
      mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    };
  }

  return {
    mergePdfs,
    splitPdf,
    organizePdf,
    rotatePdf,
    deletePages,
    pdfToImages,
    imagesToPdf,
    pdfToWord,
    pdfToExcel,
    wordToPdf,
    pdfToText,
    textToPdf,
    resizePdf,
    compressPdf,
    compressImages,
    cropPdf,
    nupPdf,
    watermarkPdf,
    addPageNumbers,
    applyAnnotations,
    protectPdf,
    unlockPdf,
    inspectPdf,
    updateMetadata
  };
})();
