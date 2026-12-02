// Zoomable / pannable full-screen photo viewer, shared by the Player and
// the Organizer Editor's "enlarge photo" modal. Always points the <img> at
// the same full-resolution data URL the caller already has (the original
// imported photo bytes) -- this file never substitutes a smaller preview.
'use strict';

class ImageZoomViewer {
  /**
   * @param {{modal:HTMLElement, stage:HTMLElement, img:HTMLImageElement,
   *   closeBtn?:HTMLElement, zoomInBtn?:HTMLElement, zoomOutBtn?:HTMLElement,
   *   resetBtn?:HTMLElement}} els
   */
  constructor(els) {
    this.modal = els.modal;
    this.stage = els.stage;
    this.img = els.img;
    this.scale = 1;
    this.minScale = 1;
    this.maxScale = 1;
    this.tx = 0;
    this.ty = 0;
    this.naturalW = 0;
    this.naturalH = 0;
    this._pointers = new Map();
    this._pinchStartDist = null;
    this._pinchStartScale = 1;
    this._dragStart = null;
    this._prevBodyOverflow = '';
    this._open = false;

    if (els.closeBtn) els.closeBtn.addEventListener('click', () => this.close());
    if (els.zoomInBtn) els.zoomInBtn.addEventListener('click', () => this._zoomBy(1.5));
    if (els.zoomOutBtn) els.zoomOutBtn.addEventListener('click', () => this._zoomBy(1 / 1.5));
    if (els.resetBtn) els.resetBtn.addEventListener('click', () => this.resetView());

    // Clicking the dark backdrop outside the stage (the thin margin around
    // it) also closes -- clicks inside the stage are handled by the
    // drag-vs-click logic in _bindStageEvents instead.
    this.modal.addEventListener('click', (e) => { if (e.target === this.modal) this.close(); });

    this._bindStageEvents();

    document.addEventListener('keydown', (e) => {
      if (this._open && e.key === 'Escape') this.close();
    });

    this._resizeObserver = new ResizeObserver(() => { if (this._open) this._onResize(); });
    this._resizeObserver.observe(this.stage);
  }

  /** Open the viewer on a (full-resolution) image data URL, fitted to the stage. */
  open(dataUrl) {
    this._open = true;
    this.modal.hidden = false;
    this._prevBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    this.naturalW = 0;
    this.naturalH = 0;
    const onLoad = () => {
      this.img.removeEventListener('load', onLoad);
      this.naturalW = this.img.naturalWidth;
      this.naturalH = this.img.naturalHeight;
      this.img.style.width = this.naturalW + 'px';
      this.img.style.height = this.naturalH + 'px';
      this.resetView();
    };
    this.img.addEventListener('load', onLoad);
    this.img.src = dataUrl;
  }

  close() {
    if (!this._open) return;
    this._open = false;
    this.modal.hidden = true;
    this.img.src = '';
    document.body.style.overflow = this._prevBodyOverflow;
  }

  /** Re-fit the complete photo inside the stage (used on open and by the Reset/Fit button). */
  resetView() {
    this._fitToContainer();
  }

  _fitToContainer() {
    const cw = this.stage.clientWidth || 1;
    const ch = this.stage.clientHeight || 1;
    if (!this.naturalW || !this.naturalH) return;
    const fit = Math.min(cw / this.naturalW, ch / this.naturalH, 1);
    this.minScale = fit;
    // Allow zooming well past 1:1 pixel resolution so the player can inspect detail.
    this.maxScale = Math.max(fit * 8, 1) * 2;
    this.scale = fit;
    this.tx = (cw - this.naturalW * fit) / 2;
    this.ty = (ch - this.naturalH * fit) / 2;
    this._applyTransform();
  }

  _onResize() {
    if (!this.naturalW) return;
    const cw = this.stage.clientWidth || 1;
    const ch = this.stage.clientHeight || 1;
    const centerImgX = (cw / 2 - this.tx) / this.scale;
    const centerImgY = (ch / 2 - this.ty) / this.scale;
    const fit = Math.min(cw / this.naturalW, ch / this.naturalH, 1);
    this.minScale = fit;
    this.maxScale = Math.max(fit * 8, 1) * 2;
    this.scale = clamp(this.scale, this.minScale, this.maxScale);
    this.tx = cw / 2 - centerImgX * this.scale;
    this.ty = ch / 2 - centerImgY * this.scale;
    this._clampPan();
    this._applyTransform();
  }

  _applyTransform() {
    this.img.style.transform = `translate(${this.tx}px, ${this.ty}px) scale(${this.scale})`;
  }

  _clampPan() {
    const cw = this.stage.clientWidth || 1;
    const ch = this.stage.clientHeight || 1;
    const w = this.naturalW * this.scale;
    const h = this.naturalH * this.scale;
    const margin = 80;
    const minTx = Math.min(cw - w - margin, (cw - w) / 2);
    const maxTx = Math.max(margin, (cw - w) / 2);
    const minTy = Math.min(ch - h - margin, (ch - h) / 2);
    const maxTy = Math.max(margin, (ch - h) / 2);
    this.tx = clamp(this.tx, Math.min(minTx, maxTx), Math.max(minTx, maxTx));
    this.ty = clamp(this.ty, Math.min(minTy, maxTy), Math.max(minTy, maxTy));
  }

  _zoomBy(factor, centerClientX, centerClientY) {
    if (!this.naturalW) return;
    const rect = this.stage.getBoundingClientRect();
    const cx = centerClientX != null ? centerClientX - rect.left : this.stage.clientWidth / 2;
    const cy = centerClientY != null ? centerClientY - rect.top : this.stage.clientHeight / 2;
    const imgX = (cx - this.tx) / this.scale;
    const imgY = (cy - this.ty) / this.scale;
    const newScale = clamp(this.scale * factor, this.minScale, this.maxScale);
    this.tx = cx - imgX * newScale;
    this.ty = cy - imgY * newScale;
    this.scale = newScale;
    this._clampPan();
    this._applyTransform();
  }

  _bindStageEvents() {
    const stage = this.stage;

    stage.addEventListener('wheel', (e) => {
      if (!this._open) return;
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
      this._zoomBy(factor, e.clientX, e.clientY);
    }, { passive: false });

    stage.addEventListener('pointerdown', (e) => {
      if (!this._open) return;
      stage.setPointerCapture(e.pointerId);
      this._pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this._pointers.size === 1) {
        this._dragStart = {
          x: e.clientX, y: e.clientY, tx: this.tx, ty: this.ty,
          startTarget: e.target, moved: false,
        };
        stage.classList.add('dragging');
      } else if (this._pointers.size === 2) {
        const pts = Array.from(this._pointers.values());
        this._pinchStartDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        this._pinchStartScale = this.scale;
        this._dragStart = null;
      }
    });

    stage.addEventListener('pointermove', (e) => {
      if (!this._pointers.has(e.pointerId)) return;
      this._pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (this._pointers.size === 2) {
        const pts = Array.from(this._pointers.values());
        const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        if (this._pinchStartDist) {
          const factor = dist / this._pinchStartDist;
          const midX = (pts[0].x + pts[1].x) / 2;
          const midY = (pts[0].y + pts[1].y) / 2;
          const targetScale = clamp(this._pinchStartScale * factor, this.minScale, this.maxScale);
          const rect = this.stage.getBoundingClientRect();
          const cx = midX - rect.left, cy = midY - rect.top;
          const imgX = (cx - this.tx) / this.scale;
          const imgY = (cy - this.ty) / this.scale;
          this.scale = targetScale;
          this.tx = cx - imgX * this.scale;
          this.ty = cy - imgY * this.scale;
          this._clampPan();
          this._applyTransform();
        }
      } else if (this._pointers.size === 1 && this._dragStart) {
        const dx = e.clientX - this._dragStart.x;
        const dy = e.clientY - this._dragStart.y;
        if (Math.hypot(dx, dy) > 5) this._dragStart.moved = true;
        this.tx = this._dragStart.tx + dx;
        this.ty = this._dragStart.ty + dy;
        this._clampPan();
        this._applyTransform();
      }
    });

    const endPointer = (e) => {
      // Only a genuine, un-dragged click/tap that started directly on the
      // stage background (not a drag that happened to end up over it)
      // closes the viewer -- this is what keeps panning from accidentally
      // closing the modal. The dedicated Close button and Escape key
      // always work regardless of this logic.
      const wasPlainClick =
        this._pointers.size === 1 &&
        this._dragStart &&
        !this._dragStart.moved &&
        this._dragStart.startTarget === this.stage;

      if (wasPlainClick) this.close();

      this._pointers.delete(e.pointerId);
      if (this._pointers.size < 2) this._pinchStartDist = null;
      if (this._pointers.size === 0) { this._dragStart = null; stage.classList.remove('dragging'); }
    };
    stage.addEventListener('pointerup', endPointer);
    stage.addEventListener('pointercancel', (e) => {
      this._pointers.delete(e.pointerId);
      this._dragStart = null;
      this._pinchStartDist = null;
      stage.classList.remove('dragging');
    });

    stage.addEventListener('dblclick', (e) => {
      if (!this._open) return;
      if (this.scale > this.minScale * 1.05) this.resetView();
      else this._zoomBy(2.2, e.clientX, e.clientY);
    });
  }

  destroy() {
    if (this._resizeObserver) this._resizeObserver.disconnect();
  }
}
