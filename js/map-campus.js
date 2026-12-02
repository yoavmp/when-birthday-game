// Custom pan/zoom viewer for an uploaded campus map image.
// Answers are stored as {x, y} fractions (0..1) of the ORIGINAL image's
// natural pixel dimensions, so they stay correct independent of the
// browser window size or current zoom/pan.
'use strict';

class CampusMapViewer {
  /**
   * @param {HTMLElement} container
   * @param {{onPick?: (frac:{x:number,y:number})=>void, locked?: boolean}} opts
   */
  constructor(container, opts = {}) {
    this.container = container;
    this.onPick = opts.onPick || null;
    this.locked = !!opts.locked;
    this.guess = null;
    this.actual = null;
    this.scale = 1;
    this.tx = 0;
    this.ty = 0;
    this.minScale = 1;
    this.maxScale = 1;
    this.naturalW = 0;
    this.naturalH = 0;
    this._pointers = new Map();
    this._pinchStartDist = null;
    this._pinchStartScale = 1;
    this._dragStart = null;

    container.innerHTML = '';
    container.classList.add('campus-viewer');

    this.stage = document.createElement('div');
    this.stage.className = 'campus-stage';
    container.appendChild(this.stage);

    this.img = document.createElement('img');
    this.img.className = 'campus-img';
    this.img.draggable = false;
    this.img.alt = 'Campus map';
    this.stage.appendChild(this.img);

    this.markerLayer = document.createElement('div');
    this.markerLayer.className = 'campus-marker-layer';
    container.appendChild(this.markerLayer);

    this.svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.svg.setAttribute('class', 'campus-line-svg');
    this.line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    this.line.setAttribute('stroke', '#ffffff');
    this.line.setAttribute('stroke-width', '3');
    this.line.setAttribute('stroke-dasharray', '6 8');
    this.line.setAttribute('opacity', '0.9');
    this.svg.appendChild(this.line);
    this.markerLayer.appendChild(this.svg);

    this.guessPinEl = this._makePin('pin-guess');
    this.actualPinEl = this._makePin('pin-actual');
    this.markerLayer.appendChild(this.guessPinEl);
    this.markerLayer.appendChild(this.actualPinEl);
    this.guessPinEl.style.display = 'none';
    this.actualPinEl.style.display = 'none';

    this._zoomControls = this._makeZoomControls();
    container.appendChild(this._zoomControls);

    this._bindEvents();

    this._resizeObserver = new ResizeObserver(() => this._onContainerResize());
    this._resizeObserver.observe(container);
  }

  _makePin(cls) {
    const el = document.createElement('div');
    el.className = 'pin ' + cls;
    el.innerHTML = '<div class="pin-dot"></div>';
    return el;
  }

  _makeZoomControls() {
    const wrap = document.createElement('div');
    wrap.className = 'campus-zoom-controls';
    const mk = (label, title, fn) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'zoom-btn';
      b.textContent = label;
      b.title = title;
      b.addEventListener('click', (e) => { e.stopPropagation(); fn(); });
      return b;
    };
    wrap.appendChild(mk('+', 'Zoom in', () => this._zoomBy(1.4)));
    wrap.appendChild(mk('−', 'Zoom out', () => this._zoomBy(1 / 1.4)));
    wrap.appendChild(mk('↻', 'Reset view', () => this.resetView()));
    return wrap;
  }

  loadImage(dataUrl, naturalWidth, naturalHeight) {
    return new Promise((resolve, reject) => {
      this.img.onload = () => {
        this.naturalW = naturalWidth || this.img.naturalWidth;
        this.naturalH = naturalHeight || this.img.naturalHeight;
        this.img.style.width = this.naturalW + 'px';
        this.img.style.height = this.naturalH + 'px';
        this._fitToContainer();
        this._render();
        resolve();
      };
      this.img.onerror = () => reject(new Error('Could not load campus map image.'));
      this.img.src = dataUrl;
    });
  }

  setLocked(locked) {
    this.locked = locked;
  }

  _fitToContainer() {
    const cw = this.container.clientWidth || 1;
    const ch = this.container.clientHeight || 1;
    if (!this.naturalW || !this.naturalH) return;
    const fit = Math.min(cw / this.naturalW, ch / this.naturalH);
    this.minScale = fit;
    this.maxScale = fit * 12;
    this.scale = fit;
    this.tx = (cw - this.naturalW * fit) / 2;
    this.ty = (ch - this.naturalH * fit) / 2;
    this._applyTransform();
  }

  resetView() {
    this._fitToContainer();
    this._render();
  }

  _onContainerResize() {
    if (!this.naturalW) return;
    // Preserve the current center point in image space across a resize.
    const cw = this.container.clientWidth || 1;
    const ch = this.container.clientHeight || 1;
    const centerImgX = (cw / 2 - this.tx) / this.scale;
    const centerImgY = (ch / 2 - this.ty) / this.scale;
    const fit = Math.min(cw / this.naturalW, ch / this.naturalH);
    this.minScale = fit;
    this.maxScale = fit * 12;
    this.scale = clamp(this.scale, this.minScale, this.maxScale);
    this.tx = cw / 2 - centerImgX * this.scale;
    this.ty = ch / 2 - centerImgY * this.scale;
    this._clampPan();
    this._applyTransform();
    this._render();
  }

  _applyTransform() {
    this.img.style.transform = `translate(${this.tx}px, ${this.ty}px) scale(${this.scale})`;
  }

  _clampPan() {
    // Allow generous panning but keep the image from flying off entirely.
    const cw = this.container.clientWidth || 1;
    const ch = this.container.clientHeight || 1;
    const w = this.naturalW * this.scale;
    const h = this.naturalH * this.scale;
    const margin = 120;
    const minTx = Math.min(cw - w - margin, (cw - w) / 2);
    const maxTx = Math.max(margin, (cw - w) / 2);
    const minTy = Math.min(ch - h - margin, (ch - h) / 2);
    const maxTy = Math.max(margin, (ch - h) / 2);
    this.tx = clamp(this.tx, Math.min(minTx, maxTx), Math.max(minTx, maxTx));
    this.ty = clamp(this.ty, Math.min(minTy, maxTy), Math.max(minTy, maxTy));
  }

  _zoomBy(factor, centerClientX, centerClientY) {
    const rect = this.container.getBoundingClientRect();
    const cx = centerClientX != null ? centerClientX - rect.left : this.container.clientWidth / 2;
    const cy = centerClientY != null ? centerClientY - rect.top : this.container.clientHeight / 2;
    const imgX = (cx - this.tx) / this.scale;
    const imgY = (cy - this.ty) / this.scale;
    const newScale = clamp(this.scale * factor, this.minScale, this.maxScale);
    this.tx = cx - imgX * newScale;
    this.ty = cy - imgY * newScale;
    this.scale = newScale;
    this._clampPan();
    this._applyTransform();
    this._render();
  }

  _bindEvents() {
    const el = this.stage;
    el.style.touchAction = 'none';

    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
      this._zoomBy(factor, e.clientX, e.clientY);
    }, { passive: false });

    el.addEventListener('pointerdown', (e) => {
      el.setPointerCapture(e.pointerId);
      this._pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this._pointers.size === 1) {
        this._dragStart = {
          x: e.clientX, y: e.clientY, tx: this.tx, ty: this.ty,
          moved: false, time: Date.now(),
        };
      } else if (this._pointers.size === 2) {
        const pts = Array.from(this._pointers.values());
        this._pinchStartDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        this._pinchStartScale = this.scale;
        this._dragStart = null;
      }
    });

    el.addEventListener('pointermove', (e) => {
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
          const rect = this.container.getBoundingClientRect();
          const cx = midX - rect.left, cy = midY - rect.top;
          const imgX = (cx - this.tx) / this.scale;
          const imgY = (cy - this.ty) / this.scale;
          this.scale = targetScale;
          this.tx = cx - imgX * this.scale;
          this.ty = cy - imgY * this.scale;
          this._clampPan();
          this._applyTransform();
          this._render();
        }
      } else if (this._pointers.size === 1 && this._dragStart) {
        const dx = e.clientX - this._dragStart.x;
        const dy = e.clientY - this._dragStart.y;
        if (Math.hypot(dx, dy) > 5) this._dragStart.moved = true;
        this.tx = this._dragStart.tx + dx;
        this.ty = this._dragStart.ty + dy;
        this._clampPan();
        this._applyTransform();
        this._render();
      }
    });

    const endPointer = (e) => {
      const wasSingleTap =
        this._pointers.size === 1 &&
        this._dragStart &&
        !this._dragStart.moved &&
        Date.now() - this._dragStart.time < 600;

      if (wasSingleTap && !this.locked) {
        this._handleTap(e.clientX, e.clientY);
      }
      this._pointers.delete(e.pointerId);
      if (this._pointers.size < 2) this._pinchStartDist = null;
      if (this._pointers.size === 0) this._dragStart = null;
    };
    el.addEventListener('pointerup', endPointer);
    el.addEventListener('pointercancel', (e) => { this._pointers.delete(e.pointerId); this._dragStart = null; this._pinchStartDist = null; });

    el.addEventListener('dblclick', (e) => {
      this._zoomBy(1.6, e.clientX, e.clientY);
    });
  }

  _handleTap(clientX, clientY) {
    const rect = this.img.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const x = clamp((clientX - rect.left) / rect.width, 0, 1);
    const y = clamp((clientY - rect.top) / rect.height, 0, 1);
    this.setGuess({ x, y });
    if (this.onPick) this.onPick(this.getGuess());
  }

  setGuess(frac) {
    this.guess = frac;
    this._render();
  }

  getGuess() {
    return this.guess ? { x: this.guess.x, y: this.guess.y } : null;
  }

  showActual(frac) {
    this.actual = frac;
    this._render();
    this._fitBothInView();
  }

  _fitBothInView() {
    if (!this.guess || !this.actual || !this.naturalW) return;
    const cw = this.container.clientWidth || 1;
    const ch = this.container.clientHeight || 1;
    const minX = Math.min(this.guess.x, this.actual.x) * this.naturalW;
    const maxX = Math.max(this.guess.x, this.actual.x) * this.naturalW;
    const minY = Math.min(this.guess.y, this.actual.y) * this.naturalH;
    const maxY = Math.max(this.guess.y, this.actual.y) * this.naturalH;
    const spanW = Math.max(maxX - minX, this.naturalW * 0.08);
    const spanH = Math.max(maxY - minY, this.naturalH * 0.08);
    const pad = 1.6;
    const fit = Math.min(cw / (spanW * pad), ch / (spanH * pad));
    const newScale = clamp(fit, this.minScale, this.maxScale);
    const cxImg = (minX + maxX) / 2;
    const cyImg = (minY + maxY) / 2;
    this.scale = newScale;
    this.tx = cw / 2 - cxImg * newScale;
    this.ty = ch / 2 - cyImg * newScale;
    this._clampPan();
    this._applyTransform();
    this._render();
  }

  _render() {
    if (!this.naturalW) return;
    const containerRect = this.container.getBoundingClientRect();
    const imgRect = this.img.getBoundingClientRect();
    const toLocal = (frac) => ({
      x: imgRect.left - containerRect.left + frac.x * imgRect.width,
      y: imgRect.top - containerRect.top + frac.y * imgRect.height,
    });

    if (this.guess) {
      const p = toLocal(this.guess);
      this.guessPinEl.style.display = '';
      this.guessPinEl.style.left = p.x + 'px';
      this.guessPinEl.style.top = p.y + 'px';
    } else {
      this.guessPinEl.style.display = 'none';
    }

    if (this.actual) {
      const p = toLocal(this.actual);
      this.actualPinEl.style.display = '';
      this.actualPinEl.style.left = p.x + 'px';
      this.actualPinEl.style.top = p.y + 'px';
    } else {
      this.actualPinEl.style.display = 'none';
    }

    this.svg.setAttribute('width', containerRect.width);
    this.svg.setAttribute('height', containerRect.height);
    if (this.guess && this.actual) {
      const a = toLocal(this.guess), b = toLocal(this.actual);
      this.line.setAttribute('x1', a.x); this.line.setAttribute('y1', a.y);
      this.line.setAttribute('x2', b.x); this.line.setAttribute('y2', b.y);
      this.line.style.display = '';
    } else {
      this.line.style.display = 'none';
    }
  }

  destroy() {
    if (this._resizeObserver) this._resizeObserver.disconnect();
  }
}
