/* Interactive drag/resize Crop Box Overlay synced with margin values */
window.CropEditor = (function () {
  function attach(overlayEl, getMargins, setMargins, pageWpt, pageHpt) {
    let state = null;

    function render() {
      const m = getMargins(); // { top, right, bottom, left } in pt
      const lPct = Math.max(0, Math.min(90, (m.left / pageWpt) * 100));
      const rPct = Math.max(0, Math.min(90, (m.right / pageWpt) * 100));
      const tPct = Math.max(0, Math.min(90, (m.top / pageHpt) * 100));
      const bPct = Math.max(0, Math.min(90, (m.bottom / pageHpt) * 100));
      const wPct = Math.max(5, 100 - lPct - rPct);
      const hPct = Math.max(5, 100 - tPct - bPct);

      overlayEl.innerHTML = `
        <div class="crop-shade" style="top:0;left:0;right:0;height:${tPct}%"></div>
        <div class="crop-shade" style="bottom:0;left:0;right:0;height:${bPct}%"></div>
        <div class="crop-shade" style="top:${tPct}%;bottom:${bPct}%;left:0;width:${lPct}%"></div>
        <div class="crop-shade" style="top:${tPct}%;bottom:${bPct}%;right:0;width:${rPct}%"></div>
        <div class="crop-box" style="left:${lPct}%;top:${tPct}%;width:${wPct}%;height:${hPct}%">
          <div class="crop-handle nw" data-handle="nw"></div>
          <div class="crop-handle ne" data-handle="ne"></div>
          <div class="crop-handle sw" data-handle="sw"></div>
          <div class="crop-handle se" data-handle="se"></div>
        </div>
      `;

      const box = overlayEl.querySelector('.crop-box');
      box.addEventListener('pointerdown', (e) => {
        const handle = e.target.dataset.handle || 'move';
        e.preventDefault();
        e.stopPropagation();
        const rect = overlayEl.getBoundingClientRect();
        state = {
          handle,
          startX: e.clientX,
          startY: e.clientY,
          rect,
          startM: { ...getMargins() }
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
      });
    }

    function onMove(e) {
      if (!state) return;
      const dxPt = ((e.clientX - state.startX) / state.rect.width) * pageWpt;
      const dyPt = ((e.clientY - state.startY) / state.rect.height) * pageHpt;
      const minBox = 36;
      let { top, right, bottom, left } = state.startM;

      if (state.handle === 'move') {
        const w = pageWpt - left - right;
        const h = pageHpt - top - bottom;
        left = Math.max(0, Math.min(pageWpt - w, left + dxPt));
        right = pageWpt - left - w;
        top = Math.max(0, Math.min(pageHpt - h, top + dyPt));
        bottom = pageHpt - top - h;
      } else {
        if (state.handle.includes('w')) left = Math.max(0, Math.min(pageWpt - right - minBox, left + dxPt));
        if (state.handle.includes('e')) right = Math.max(0, Math.min(pageWpt - left - minBox, right - dxPt));
        if (state.handle.includes('n')) top = Math.max(0, Math.min(pageHpt - bottom - minBox, top + dyPt));
        if (state.handle.includes('s')) bottom = Math.max(0, Math.min(pageHpt - top - minBox, bottom - dyPt));
      }

      setMargins({ top, right, bottom, left });
      render();
    }

    function onUp() {
      state = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    }

    render();
    return { update: render };
  }

  return { attach };
})();
