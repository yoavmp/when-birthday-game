// Leaflet-based world map viewer. Answers are stored as {lat, lng}.
'use strict';

class WorldMapViewer {
  /**
   * @param {HTMLElement} container
   * @param {{onPick?: (latlng:{lat:number,lng:number})=>void, locked?: boolean}} opts
   */
  constructor(container, opts = {}) {
    this.container = container;
    this.onPick = opts.onPick || null;
    this.locked = !!opts.locked;
    this.guessMarker = null;
    this.actualMarker = null;
    this.line = null;

    container.innerHTML = '';
    this.mapEl = document.createElement('div');
    this.mapEl.className = 'world-map-el';
    container.appendChild(this.mapEl);

    this.map = L.map(this.mapEl, {
      worldCopyJump: true,
      minZoom: 2,
      maxZoom: 18,
    }).setView([20, 10], 2);

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors',
    }).addTo(this.map);

    this.guessIcon = L.divIcon({
      className: 'pin pin-guess',
      html: '<div class="pin-dot"></div>',
      iconSize: [28, 28],
      iconAnchor: [14, 28],
    });
    this.actualIcon = L.divIcon({
      className: 'pin pin-actual',
      html: '<div class="pin-dot"></div>',
      iconSize: [28, 28],
      iconAnchor: [14, 28],
    });

    this.map.on('click', (e) => {
      if (this.locked) return;
      this.setGuess({ lat: e.latlng.lat, lng: e.latlng.lng });
      if (this.onPick) this.onPick(this.getGuess());
    });

    // Leaflet needs a layout pass after being inserted/resized.
    requestAnimationFrame(() => this.map.invalidateSize());
    this._resizeObserver = new ResizeObserver(() => this.map.invalidateSize());
    this._resizeObserver.observe(container);
  }

  setLocked(locked) {
    this.locked = locked;
  }

  setGuess(latlng) {
    this.guess = latlng;
    if (!latlng) {
      if (this.guessMarker) { this.map.removeLayer(this.guessMarker); this.guessMarker = null; }
      return;
    }
    if (this.guessMarker) {
      this.guessMarker.setLatLng(latlng);
    } else {
      this.guessMarker = L.marker(latlng, { icon: this.guessIcon, zIndexOffset: 500 }).addTo(this.map);
    }
    this._updateLine();
  }

  getGuess() {
    return this.guess ? { lat: this.guess.lat, lng: this.guess.lng } : null;
  }

  showActual(latlng) {
    this.actual = latlng;
    if (this.actualMarker) this.map.removeLayer(this.actualMarker);
    this.actualMarker = L.marker(latlng, { icon: this.actualIcon, zIndexOffset: 600 }).addTo(this.map);
    this._updateLine();
    // Fit both points in view.
    if (this.guess) {
      const bounds = L.latLngBounds([this.guess, latlng]);
      this.map.fitBounds(bounds, { padding: [60, 60], maxZoom: 15 });
    } else {
      this.map.setView(latlng, 13);
    }
  }

  _updateLine() {
    if (this.line) { this.map.removeLayer(this.line); this.line = null; }
    if (this.guess && this.actual) {
      this.line = L.polyline([this.guess, this.actual], {
        color: '#ffffff', weight: 3, dashArray: '6 8', opacity: 0.9,
      }).addTo(this.map);
    }
  }

  resetView() {
    this.map.setView([20, 10], 2);
  }

  /** Repositions/zooms the viewport only -- never touches the guess marker,
   *  the actual-answer marker, or the line between them. Used by the
   *  Israel/Tel Aviv quick-nav shortcuts; normal manual zoom/pan remains
   *  fully available afterward since this is just Leaflet's own setView. */
  setView(lat, lng, zoom) {
    this.map.setView([lat, lng], zoom);
  }

  invalidateSize() {
    this.map.invalidateSize();
  }

  destroy() {
    if (this._resizeObserver) this._resizeObserver.disconnect();
    this.map.remove();
  }
}
