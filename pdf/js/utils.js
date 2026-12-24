/* Shared utilities: units, paper sizes, range parsing, downloads, ZIP, toasts */
window.Utils = (function () {
  // Paper sizes in PDF points (1 inch = 72 pt, 1 mm = 72/25.4 pt)
  const MM_TO_PT = 72 / 25.4;
  const CM_TO_PT = 72 / 2.54;
  const IN_TO_PT = 72;

  const PAPER_SIZES = {
    a4:        { label: 'A4',        w: 210 * MM_TO_PT,   h: 297 * MM_TO_PT,   desc: '210 × 297 mm' },
    letter:    { label: 'US Letter', w: 8.5 * IN_TO_PT,   h: 11 * IN_TO_PT,    desc: '8.5 × 11 in' },
    legal:     { label: 'US Legal',  w: 8.5 * IN_TO_PT,   h: 14 * IN_TO_PT,    desc: '8.5 × 14 in' },
    a3:        { label: 'A3',        w: 297 * MM_TO_PT,   h: 420 * MM_TO_PT,   desc: '297 × 420 mm' },
    a5:        { label: 'A5',        w: 148 * MM_TO_PT,   h: 210 * MM_TO_PT,   desc: '148 × 210 mm' },
    a6:        { label: 'A6',        w: 105 * MM_TO_PT,   h: 148 * MM_TO_PT,   desc: '105 × 148 mm' },
    a2:        { label: 'A2',        w: 420 * MM_TO_PT,   h: 594 * MM_TO_PT,   desc: '420 × 594 mm' },
    a1:        { label: 'A1',        w: 594 * MM_TO_PT,   h: 841 * MM_TO_PT,   desc: '594 × 841 mm' },
    a0:        { label: 'A0',        w: 841 * MM_TO_PT,   h: 1189 * MM_TO_PT,  desc: '841 × 1189 mm' },
    tabloid:   { label: 'Tabloid',   w: 11 * IN_TO_PT,    h: 17 * IN_TO_PT,    desc: '11 × 17 in' },
    executive: { label: 'Executive', w: 7.25 * IN_TO_PT,  h: 10.5 * IN_TO_PT,  desc: '7.25 × 10.5 in' },
    b4:        { label: 'B4 (ISO)',  w: 250 * MM_TO_PT,   h: 353 * MM_TO_PT,   desc: '250 × 353 mm' },
    b5:        { label: 'B5 (ISO)',  w: 176 * MM_TO_PT,   h: 250 * MM_TO_PT,   desc: '176 × 250 mm' }
  };

  function toPt(value, unit) {
    const n = Number(value) || 0;
    if (unit === 'mm') return n * MM_TO_PT;
    if (unit === 'cm') return n * CM_TO_PT;
    if (unit === 'in') return n * IN_TO_PT;
    return n;
  }

  function fromPt(pt, unit) {
    const n = Number(pt) || 0;
    if (unit === 'mm') return n / MM_TO_PT;
    if (unit === 'cm') return n / CM_TO_PT;
    if (unit === 'in') return n / IN_TO_PT;
    return n;
  }

  function formatDim(wPt, hPt, unit = 'mm') {
    const w = fromPt(wPt, unit);
    const h = fromPt(hPt, unit);
    const dp = unit === 'in' ? 2 : unit === 'cm' ? 1 : 0;
    return `${w.toFixed(dp)} × ${h.toFixed(dp)} ${unit}`;
  }

  function detectPaperName(wPt, hPt) {
    const shortSide = Math.min(wPt, hPt);
    const longSide = Math.max(wPt, hPt);
    const orient = wPt > hPt + 1 ? 'Landscape' : hPt > wPt + 1 ? 'Portrait' : 'Square';
    for (const key of Object.keys(PAPER_SIZES)) {
      const p = PAPER_SIZES[key];
      if (Math.abs(shortSide - p.w) <= 3 && Math.abs(longSide - p.h) <= 3) {
        return `${p.label} ${orient}`;
      }
    }
    return `Custom (${formatDim(wPt, hPt, 'mm')})`;
  }

  function formatBytes(bytes) {
    if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10240 ? 1 : 0)} KB`;
    if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }

  function stripExt(name) {
    return (name || 'document').replace(/\.[^.]+$/, '');
  }

  function sanitizeFilename(name) {
    return (name || 'document').replace(/[<>:"/\\|?*\x00-\x1F]/g, '_').trim() || 'document';
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  let _id = 1;
  function uid(prefix = 'id') {
    return `${prefix}_${Date.now().toString(36)}_${(_id++).toString(36)}`;
  }

  /**
   * Parse range text like "1-3, 5, 7-end" into array of groups of 1-based page numbers.
   * Returns { groups: number[][], flat: number[], error: string | null }
   */
  function parsePageRanges(input, maxPages) {
    const raw = (input || '').trim();
    if (!raw) {
      return { groups: [], flat: [], error: 'Enter at least one page or range (e.g. 1-3, 5).' };
    }
    const parts = raw.split(/[,;]+/).map(s => s.trim()).filter(Boolean);
    const groups = [];
    const flatSet = new Set();

    for (const part of parts) {
      const m = part.match(/^(\d+|start)\s*(?:-\s*(\d+|end))?$/i);
      if (!m) {
        return { groups: [], flat: [], error: `Invalid range "${part}". Use formats like 1-3, 5, 8-end.` };
      }
      let a = m[1].toLowerCase() === 'start' ? 1 : parseInt(m[1], 10);
      let b = m[2] ? (m[2].toLowerCase() === 'end' ? maxPages : parseInt(m[2], 10)) : a;
      if (a < 1 || b < 1 || a > maxPages || b > maxPages) {
        return { groups: [], flat: [], error: `Page numbers must be between 1 and ${maxPages}.` };
      }
      const group = [];
      if (a <= b) {
        for (let i = a; i <= b; i++) { group.push(i); flatSet.add(i); }
      } else {
        for (let i = a; i >= b; i--) { group.push(i); flatSet.add(i); }
      }
      groups.push(group);
    }
    return { groups, flat: Array.from(flatSet).sort((x, y) => x - y), error: null };
  }

  function resolvePageScope(scope, customRange, totalPages) {
    if (scope === 'all') return Array.from({ length: totalPages }, (_, i) => i + 1);
    if (scope === 'even') return Array.from({ length: totalPages }, (_, i) => i + 1).filter(n => n % 2 === 0);
    if (scope === 'odd') return Array.from({ length: totalPages }, (_, i) => i + 1).filter(n => n % 2 === 1);
    if (scope === 'first') return totalPages >= 1 ? [1] : [];
    if (scope === 'last') return totalPages >= 1 ? [totalPages] : [];
    const parsed = parsePageRanges(customRange, totalPages);
    if (parsed.error) throw new Error(parsed.error);
    return parsed.flat;
  }

  function hexToRgb01(hex) {
    const clean = (hex || '#000000').replace('#', '');
    const full = clean.length === 3
      ? clean.split('').map(c => c + c).join('')
      : clean.padEnd(6, '0').slice(0, 6);
    const n = parseInt(full, 16);
    return {
      r: ((n >> 16) & 255) / 255,
      g: ((n >> 8) & 255) / 255,
      b: (n & 255) / 255
    };
  }

  function toRoman(num) {
    const map = [
      [1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'],
      [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'],
      [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']
    ];
    let n = Math.max(1, Math.floor(num));
    let out = '';
    for (const [val, sym] of map) {
      while (n >= val) { out += sym; n -= val; }
    }
    return out;
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = sanitizeFilename(filename);
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  async function createZipBlob(entries, onProgress) {
    if (!window.JSZip) throw new Error('ZIP library failed to load.');
    const zip = new JSZip();
    for (const entry of entries) {
      zip.file(sanitizeFilename(entry.name), entry.data);
    }
    return zip.generateAsync(
      { type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } },
      meta => { if (onProgress) onProgress(meta.percent / 100); }
    );
  }

  function readFileAsUint8(file) {
    return file.arrayBuffer().then(buf => new Uint8Array(buf));
  }

  function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result);
      r.onerror = () => reject(new Error('Could not read file.'));
      r.readAsDataURL(file);
    });
  }

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Could not decode image.'));
      img.src = src;
    });
  }

  function toast(message, type = 'info', duration = 3400) {
    let host = document.getElementById('toast-container');
    if (!host) {
      host = document.createElement('div');
      host.id = 'toast-container';
      host.className = 'toast-container';
      document.body.appendChild(host);
    }
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = message;
    host.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transform = 'translateY(8px)';
      el.style.transition = 'all 180ms ease';
      setTimeout(() => el.remove(), 200);
    }, duration);
  }

  function friendlyPdfError(err) {
    const msg = (err && err.message) ? err.message : String(err || 'Something went wrong.');
    if (/password/i.test(msg)) return 'This PDF is password-protected. Please enter its password or use Unlock PDF first.';
    if (/encrypted/i.test(msg)) return 'This PDF is encrypted. Use the Unlock PDF tool with its password first.';
    if (/invalid pdf|no pdf header|bad xref|corrupt/i.test(msg)) return 'This file does not appear to be a valid or readable PDF.';
    return msg;
  }

  return {
    MM_TO_PT, CM_TO_PT, IN_TO_PT,
    PAPER_SIZES, toPt, fromPt, formatDim, detectPaperName,
    formatBytes, stripExt, sanitizeFilename, escapeHtml, uid,
    parsePageRanges, resolvePageScope, hexToRgb01, toRoman,
    downloadBlob, createZipBlob, readFileAsUint8, readFileAsDataUrl,
    loadImage, toast, friendlyPdfError
  };
})();
