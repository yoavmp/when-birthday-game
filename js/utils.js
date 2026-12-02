// Shared small helpers used by both the organizer editor and the player.
'use strict';

function uid() {
  if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
  return 'id-' + Math.random().toString(36).slice(2) + Date.now().toString(36);
}

function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v));
}

/** Read a File as a data: URL (keeps original bytes, so EXIF orientation
 *  and resolution are preserved exactly; browsers auto-orient <img> tags
 *  using the embedded EXIF Orientation tag, so no pixel re-encoding
 *  is needed here). */
function fileToDataURL(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Could not read file: ' + file.name));
    reader.readAsDataURL(file);
  });
}

function readFileAsText(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Could not read file: ' + file.name));
    reader.readAsText(file);
  });
}

/** Load an <img> from a data URL and resolve with its rendered
 *  (orientation-corrected) natural dimensions. */
function loadImageDims(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = () => reject(new Error('Could not decode image'));
    img.src = dataUrl;
  });
}

function isImageFile(file) {
  return file && file.type && file.type.startsWith('image/');
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function downloadJSON(obj, filename) {
  const blob = new Blob([JSON.stringify(obj)], { type: 'application/json' });
  downloadBlob(blob, filename);
}

function slugify(str) {
  return (str || 'game')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '') || 'game';
}

function formatBytesApprox(n) {
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(0) + ' KB';
  return (n / (1024 * 1024)).toFixed(1) + ' MB';
}

/** Rough size estimate (bytes) of a data: URL's payload. */
function dataUrlApproxBytes(dataUrl) {
  if (!dataUrl) return 0;
  const idx = dataUrl.indexOf(',');
  const b64 = idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl;
  return Math.floor(b64.length * 0.75);
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str == null ? '' : String(str);
  return div.innerHTML;
}

// ---------------- Month + year date helpers ----------------
// Shared by the Organizer Editor and the Player for month+year date mode.
// Months are 1-12 (January = 1), matching how they're written in the
// exported JSON, so the raw data stays human-readable.

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'];
const MONTH_NAMES_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "March 2020". Returns null if month/year aren't both valid. */
function formatMonthYear(month, year) {
  if (typeof month !== 'number' || month < 1 || month > 12) return null;
  if (typeof year !== 'number' || !Number.isFinite(year)) return null;
  return MONTH_NAMES[month - 1] + ' ' + year;
}

/** A single continuous index for a (month, year) pair, 0 = January of baseYear. */
function dateToMonthIndex(month, year, baseYear) {
  return (year - baseYear) * 12 + (month - 1);
}

function monthIndexToDate(idx, baseYear) {
  const year = baseYear + Math.floor(idx / 12);
  const month = ((idx % 12) + 12) % 12 + 1;
  return { month, year };
}

/** The index of December of yearRange.max, i.e. the last valid slider position. */
function maxMonthIndex(yearRange) {
  return (yearRange.max - yearRange.min) * 12 + 11;
}

/** 14 -> "1 yr 2 mo"; 6 -> "6 mo"; 24 -> "2 yr"; 0 -> "0 mo". */
function monthsAsYearsAndMonths(totalMonths) {
  const years = Math.floor(totalMonths / 12);
  const months = totalMonths % 12;
  const parts = [];
  if (years > 0) parts.push(years + (years === 1 ? ' yr' : ' yrs'));
  if (months > 0 || years === 0) parts.push(months + (months === 1 ? ' mo' : ' mos'));
  return parts.join(' ');
}

/**
 * True only for a COMPLETE, in-range year: exactly four digits (so "2",
 * "20", "202" are never accidentally treated as valid just because they
 * parse to an in-range number) and numerically within [min, max]. Used to
 * gate year inputs so a value is only ever accepted once it's fully typed,
 * instead of being clamped/rewritten on every keystroke.
 */
function isCompleteValidYear(str, min, max) {
  const trimmed = (str == null ? '' : String(str)).trim();
  if (!/^\d{4}$/.test(trimmed)) return false;
  const v = parseInt(trimmed, 10);
  return v >= min && v <= max;
}
