/* Interactive WYSIWYG Sign & Annotate Overlay + Signature Creator Modal */
window.SignEditor = (function () {
  const U = window.Utils;

  function renderLayer(layerEl, state, pageNum, onChange) {
    layerEl.innerHTML = '';
    const items = state.annotations.filter(a => a.page === pageNum);

    for (const a of items) {
      const el = document.createElement('div');
      el.className = 'annot-item' + (state.selectedAnnotId === a.id ? ' selected' : '');
      el.dataset.id = a.id;
      el.style.left = `${a.nx * 100}%`;
      el.style.top = `${a.ny * 100}%`;
      el.style.width = `${a.nw * 100}%`;
      el.style.height = `${a.nh * 100}%`;

      if (a.type === 'image') {
        el.innerHTML = `<img src="${a.dataUrl}" draggable="false" style="width:100%;height:100%;object-fit:contain;pointer-events:none">`;
      } else if (a.type === 'whiteout') {
        el.style.background = '#ffffff';
        el.style.boxShadow = 'inset 0 0 0 1px rgba(0,0,0,0.12)';
      } else if (a.type === 'highlight') {
        el.style.background = a.color || '#facc15';
        el.style.opacity = '0.38';
      } else if (a.type === 'rect') {
        el.style.border = `2px solid ${a.color || '#dc3f34'}`;
      } else if (a.type === 'text') {
        const txt = document.createElement('div');
        txt.textContent = a.text || 'Text';
        txt.style.cssText = `
          width:100%; height:100%; white-space:pre-wrap; word-break:break-word;
          color:${a.color || '#18181b'}; font-size:${a.fontSize || 15}px;
          font-weight:${a.bold ? '700' : '400'}; line-height:1.25; pointer-events:none;
        `;
        el.appendChild(txt);
      }

      const delBtn = document.createElement('button');
      delBtn.className = 'annot-del';
      delBtn.type = 'button';
      delBtn.innerHTML = '&times;';
      delBtn.title = 'Delete';
      delBtn.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        state.annotations = state.annotations.filter(x => x.id !== a.id);
        state.selectedAnnotId = null;
        onChange();
      });
      el.appendChild(delBtn);

      const resizeHandle = document.createElement('div');
      resizeHandle.className = 'annot-resize';
      resizeHandle.title = 'Resize';
      el.appendChild(resizeHandle);

      // Drag move
      el.addEventListener('pointerdown', (e) => {
        if (e.target === resizeHandle || e.target === delBtn) return;
        e.stopPropagation();
        state.selectedAnnotId = a.id;
        const layerRect = layerEl.getBoundingClientRect();
        a.stageW = layerRect.width;
        const startX = e.clientX;
        const startY = e.clientY;
        const origNx = a.nx;
        const origNy = a.ny;

        const move = (ev) => {
          const dx = (ev.clientX - startX) / layerRect.width;
          const dy = (ev.clientY - startY) / layerRect.height;
          a.nx = Math.max(0, Math.min(1 - a.nw, origNx + dx));
          a.ny = Math.max(0, Math.min(1 - a.nh, origNy + dy));
          el.style.left = `${a.nx * 100}%`;
          el.style.top = `${a.ny * 100}%`;
        };
        const up = () => {
          window.removeEventListener('pointermove', move);
          window.removeEventListener('pointerup', up);
          onChange();
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
      });

      // Resize
      resizeHandle.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        e.preventDefault();
        const layerRect = layerEl.getBoundingClientRect();
        const startX = e.clientX;
        const startY = e.clientY;
        const origW = a.nw;
        const origH = a.nh;
        const ratio = origW / Math.max(0.01, origH);

        const move = (ev) => {
          const dx = (ev.clientX - startX) / layerRect.width;
          const dy = (ev.clientY - startY) / layerRect.height;
          if (a.type === 'image') {
            a.nw = Math.max(0.05, Math.min(1 - a.nx, origW + dx));
            a.nh = Math.max(0.025, Math.min(1 - a.ny, a.nw / ratio));
          } else {
            a.nw = Math.max(0.04, Math.min(1 - a.nx, origW + dx));
            a.nh = Math.max(0.02, Math.min(1 - a.ny, origH + dy));
          }
          el.style.width = `${a.nw * 100}%`;
          el.style.height = `${a.nh * 100}%`;
        };
        const up = () => {
          window.removeEventListener('pointermove', move);
          window.removeEventListener('pointerup', up);
          onChange();
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
      });

      layerEl.appendChild(el);
    }

    layerEl.onclick = (e) => {
      if (e.target === layerEl) {
        state.selectedAnnotId = null;
        onChange();
      }
    };
  }

  /**
   * Opens modal to Draw, Type, or Upload a transparent signature PNG.
   * Calls onSave(dataUrl).
   */
  function openSignatureModal(onSave) {
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    let mode = 'draw';
    let inkColor = '#111827';
    let typedText = 'Your Name';
    let typedFont = '"Segoe Script", "Brush Script MT", "Georgia", cursive';
    let uploadedUrl = null;
    let hasStroke = false;

    backdrop.innerHTML = `
      <div class="modal-card">
        <div class="modal-header">
          <h3>Create Signature</h3>
          <button class="icon-btn" id="sig-close" aria-label="Close">${window.Icons('x')}</button>
        </div>
        <div class="modal-body" style="display:flex;flex-direction:column;gap:14px">
          <div class="segmented" id="sig-tabs">
            <button class="seg-btn active" data-tab="draw">Draw</button>
            <button class="seg-btn" data-tab="type">Type</button>
            <button class="seg-btn" data-tab="upload">Upload</button>
          </div>
          <div id="sig-pane-draw">
            <div class="sig-pad-wrap">
              <canvas id="sig-canvas" width="520" height="180"></canvas>
              <div class="sig-pad-hint" id="sig-hint">Draw your signature here</div>
            </div>
            <div style="display:flex;align-items:center;justify-content:space-between;margin-top:8px">
              <div style="display:flex;gap:8px;align-items:center">
                <span style="font-size:12px;color:var(--ink-secondary)">Ink:</span>
                <button class="pos-cell active" data-ink="#111827" style="width:26px;background:#111827;border-radius:50%" title="Black"></button>
                <button class="pos-cell" data-ink="#1d4ed8" style="width:26px;background:#1d4ed8;border-radius:50%" title="Blue"></button>
                <button class="pos-cell" data-ink="#b91c1c" style="width:26px;background:#b91c1c;border-radius:50%" title="Red"></button>
              </div>
              <button class="btn btn-ghost btn-sm" id="sig-clear">Clear</button>
            </div>
          </div>
          <div id="sig-pane-type" hidden style="display:flex;flex-direction:column;gap:10px">
            <input class="input" id="sig-type-input" value="Your Name" placeholder="Type your full name">
            <select class="select" id="sig-type-font">
              <option value='"Segoe Script", "Brush Script MT", cursive'>Cursive Script</option>
              <option value='Georgia, "Times New Roman", serif'>Classic Serif Italic</option>
              <option value='"Comic Sans MS", "Bradley Hand", cursive'>Casual Hand</option>
            </select>
            <div style="height:120px;border:1px solid var(--border);border-radius:12px;background:#fff;display:grid;place-items:center;overflow:hidden">
              <div id="sig-type-preview" style="font-size:44px;color:#111827;font-style:italic;padding:0 16px">Your Name</div>
            </div>
          </div>
          <div id="sig-pane-upload" hidden style="display:flex;flex-direction:column;gap:10px">
            <input type="file" id="sig-file-input" accept="image/png,image/jpeg,image/webp" class="input" style="padding:7px">
            <div id="sig-upload-preview" style="height:130px;border:1.5px dashed var(--border-strong);border-radius:12px;background:#fff;display:grid;place-items:center;color:var(--ink-muted);font-size:13px">
              Upload a PNG or JPG image of your signature
            </div>
          </div>
        </div>
        <div class="modal-footer">
          <button class="btn btn-secondary" id="sig-cancel">Cancel</button>
          <button class="btn btn-primary" id="sig-apply">Place Signature</button>
        </div>
      </div>
    `;
    document.body.appendChild(backdrop);

    const canvas = backdrop.querySelector('#sig-canvas');
    const ctx = canvas.getContext('2d');
    const hint = backdrop.querySelector('#sig-hint');
    let drawing = false;

    const getPt = (e) => {
      const r = canvas.getBoundingClientRect();
      return {
        x: ((e.clientX - r.left) / r.width) * canvas.width,
        y: ((e.clientY - r.top) / r.height) * canvas.height
      };
    };
    canvas.addEventListener('pointerdown', (e) => {
      drawing = true;
      hasStroke = true;
      hint.style.display = 'none';
      const p = getPt(e);
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.strokeStyle = inkColor;
      ctx.lineWidth = 3.2;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!drawing) return;
      const p = getPt(e);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
    });
    window.addEventListener('pointerup', () => { drawing = false; });

    backdrop.querySelectorAll('[data-ink]').forEach(btn => {
      btn.onclick = () => {
        inkColor = btn.dataset.ink;
        backdrop.querySelectorAll('[data-ink]').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        backdrop.querySelector('#sig-type-preview').style.color = inkColor;
      };
    });

    backdrop.querySelector('#sig-clear').onclick = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      hasStroke = false;
      hint.style.display = 'grid';
    };

    backdrop.querySelectorAll('#sig-tabs .seg-btn').forEach(btn => {
      btn.onclick = () => {
        mode = btn.dataset.tab;
        backdrop.querySelectorAll('#sig-tabs .seg-btn').forEach(b => b.classList.toggle('active', b === btn));
        backdrop.querySelector('#sig-pane-draw').hidden = mode !== 'draw';
        backdrop.querySelector('#sig-pane-type').hidden = mode !== 'type';
        backdrop.querySelector('#sig-pane-upload').hidden = mode !== 'upload';
      };
    });

    const typeInput = backdrop.querySelector('#sig-type-input');
    const typeFontSel = backdrop.querySelector('#sig-type-font');
    const typePreview = backdrop.querySelector('#sig-type-preview');
    const syncTyped = () => {
      typedText = typeInput.value || 'Your Name';
      typedFont = typeFontSel.value;
      typePreview.textContent = typedText;
      typePreview.style.fontFamily = typedFont;
    };
    typeInput.oninput = syncTyped;
    typeFontSel.onchange = syncTyped;
    syncTyped();

    backdrop.querySelector('#sig-file-input').onchange = async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      uploadedUrl = await U.readFileAsDataUrl(f);
      backdrop.querySelector('#sig-upload-preview').innerHTML = `<img src="${uploadedUrl}" style="max-height:118px;max-width:94%;object-fit:contain">`;
    };

    const close = () => backdrop.remove();
    backdrop.querySelector('#sig-close').onclick = close;
    backdrop.querySelector('#sig-cancel').onclick = close;
    backdrop.onclick = (e) => { if (e.target === backdrop) close(); };

    backdrop.querySelector('#sig-apply').onclick = () => {
      if (mode === 'draw') {
        if (!hasStroke) { U.toast('Please draw your signature first.', 'error'); return; }
        onSave(canvas.toDataURL('image/png'));
      } else if (mode === 'type') {
        const c = document.createElement('canvas');
        c.width = 520; c.height = 150;
        const cx = c.getContext('2d');
        cx.fillStyle = inkColor;
        cx.font = `italic 56px ${typedFont}`;
        cx.textAlign = 'center';
        cx.textBaseline = 'middle';
        cx.fillText(typedText, c.width / 2, c.height / 2);
        onSave(c.toDataURL('image/png'));
      } else {
        if (!uploadedUrl) { U.toast('Please upload a signature image.', 'error'); return; }
        onSave(uploadedUrl);
      }
      close();
    };
  }

  return { renderLayer, openSignatureModal };
})();
