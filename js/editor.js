// Organizer Editor logic.
'use strict';

let game = null;
let dirty = false;
let selectedRoundId = null;
let roundMapViewer = null; // currently-mounted viewer in the round editor panel

const $ = (sel) => document.querySelector(sel);
const el = {
  unsavedBanner: $('#unsavedBanner'),
  issuesBanner: $('#issuesBanner'),
  gameTitle: $('#gameTitle'),
  gameMessage: $('#gameMessage'),
  yearMin: $('#yearMin'),
  yearMax: $('#yearMax'),
  dateModeBadge: $('#dateModeBadge'),
  dateModeHint: $('#dateModeHint'),
  convertToMonthModeBtn: $('#convertToMonthModeBtn'),
  scoringDefaultHint: $('#scoringDefaultHint'),
  applyDefaultThresholdsBtn: $('#applyDefaultThresholdsBtn'),
  worldMaxErrorKm: $('#worldMaxErrorKm'),
  worldMaxErrorKmVal: $('#worldMaxErrorKmVal'),
  campusMaxErrorFraction: $('#campusMaxErrorFraction'),
  campusMaxErrorFractionVal: $('#campusMaxErrorFractionVal'),
  campusRealDiag: $('#campusRealDiag'),
  campusFullScoreTolerance: $('#campusFullScoreTolerance'),
  campusToleranceHint: $('#campusToleranceHint'),
  yearScoringField: $('#yearScoringField'),
  yearMaxErrorYears: $('#yearMaxErrorYears'),
  yearMaxErrorYearsVal: $('#yearMaxErrorYearsVal'),
  dateScoringField: $('#dateScoringField'),
  dateMaxErrorMonths: $('#dateMaxErrorMonths'),
  dateMaxErrorMonthsVal: $('#dateMaxErrorMonthsVal'),
  campusMapInfo: $('#campusMapInfo'),
  campusMapPreviewImg: $('#campusMapPreviewImg'),
  campusMapInput: $('#campusMapInput'),
  addPhotosBtn: $('#addPhotosBtn'),
  addPhotosInput: $('#addPhotosInput'),
  shuffleRoundsBtn: $('#shuffleRoundsBtn'),
  roundCountHint: $('#roundCountHint'),
  roundList: $('#roundList'),
  roundEditorContent: $('#roundEditorContent'),
  newGameBtn: $('#newGameBtn'),
  importBtn: $('#importBtn'),
  importInput: $('#importInput'),
  exportBtn: $('#exportBtn'),
  previewBtn: $('#previewBtn'),
  imgModal: $('#imgModal'),
  imgModalStage: $('#imgModalStage'),
  imgModalImg: $('#imgModalImg'),
  imgModalClose: $('#imgModalClose'),
  imgZoomInBtn: $('#imgZoomInBtn'),
  imgZoomOutBtn: $('#imgZoomOutBtn'),
  imgZoomResetBtn: $('#imgZoomResetBtn'),
  loadingOverlay: $('#loadingOverlay'),
};

function markDirty() { dirty = true; pendingAutosave = true; el.unsavedBanner.classList.add('show'); scheduleAutosave(); }
function clearDirty() { dirty = false; el.unsavedBanner.classList.remove('show'); }

// Debounced autosave (IndexedDB) so a reload mid-edit doesn't lose work or
// re-trigger the 38-photo preload. Debounced because the game object can
// be tens of MB with embedded photos -- we don't want to persist it on
// every single keystroke. `pendingAutosave` tracks whether anything has
// changed since the last successful write (unlike `dirty`, which stays
// true all session once anything's ever been edited) -- Previous/Next
// navigation uses it to only pay for a save when there's actually
// something new to protect, so rapid browsing with no edits stays instant.
let autosaveTimer = null;
let pendingAutosave = false;
function scheduleAutosave() {
  if (autosaveTimer) clearTimeout(autosaveTimer);
  autosaveTimer = setTimeout(async () => { await autosaveGame(game); pendingAutosave = false; }, 800);
}

function showLoading(msg) { el.loadingOverlay.hidden = false; el.loadingOverlay.textContent = msg || 'Working...'; }
function hideLoading() { el.loadingOverlay.hidden = true; }

const photoViewer = new ImageZoomViewer({
  modal: el.imgModal,
  stage: el.imgModalStage,
  img: el.imgModalImg,
  closeBtn: el.imgModalClose,
  zoomInBtn: el.imgZoomInBtn,
  zoomOutBtn: el.imgZoomOutBtn,
  resetBtn: el.imgZoomResetBtn,
});
function openImageModal(dataUrl) { photoViewer.open(dataUrl); }

// ---------------- Settings form ----------------

function renderSettingsForm() {
  el.gameTitle.value = game.title;
  el.gameMessage.value = game.message;
  el.yearMin.value = game.yearRange.min;
  el.yearMax.value = game.yearRange.max;

  const isMonthMode = game.dateMode === DATE_MODE_MONTH_YEAR;
  el.dateModeBadge.textContent = isMonthMode ? 'Month + Year' : 'Year only';
  el.dateModeBadge.className = 'badge ' + (isMonthMode ? 'badge-ok' : 'badge-warn');
  el.convertToMonthModeBtn.classList.toggle('hidden', isMonthMode);
  el.dateModeHint.textContent = isMonthMode
    ? 'Players enter both a month and a year for each round.'
    : 'This game uses year-only dates (from an older export, or not yet converted). Players only enter a year. Converting lets players also pick the month -- existing years are kept, but every round will need a month entered before the game is playable again.';
  el.yearScoringField.classList.toggle('hidden', isMonthMode);
  el.dateScoringField.classList.toggle('hidden', !isMonthMode);

  el.worldMaxErrorKm.value = game.scoring.worldMaxErrorKm;
  el.worldMaxErrorKmVal.textContent = game.scoring.worldMaxErrorKm + ' km';
  el.campusMaxErrorFraction.value = Math.round(game.scoring.campusMaxErrorFraction * 100);
  el.campusMaxErrorFractionVal.textContent = Math.round(game.scoring.campusMaxErrorFraction * 100) + '%';
  el.campusRealDiag.value = game.scoring.campusRealWorldDiagonalMeters || '';
  el.campusFullScoreTolerance.value = game.scoring.campusFullScoreToleranceMeters;
  renderCampusToleranceValidation();

  // The date-error slider's max has to stretch to cover whatever the
  // current year range's full span is (so an organizer can still dial the
  // threshold all the way up to "opposite end of the range"), as well as
  // the active value itself in case it's already set higher than that
  // (e.g. a deliberately customized older game file).
  const fullSpanMonths = (game.yearRange.max - game.yearRange.min) * 12 + 11;
  el.dateMaxErrorMonths.max = Math.max(155, fullSpanMonths, game.scoring.dateMaxErrorMonths);
  el.yearMaxErrorYears.max = Math.max(100, game.yearRange.max - game.yearRange.min, game.scoring.yearMaxErrorYears);

  el.yearMaxErrorYears.value = game.scoring.yearMaxErrorYears;
  el.yearMaxErrorYearsVal.textContent = game.scoring.yearMaxErrorYears + ' yrs';
  el.dateMaxErrorMonths.value = game.scoring.dateMaxErrorMonths;
  el.dateMaxErrorMonthsVal.textContent = game.scoring.dateMaxErrorMonths + ' mo';
  renderScoringDefaultHint();
  renderCampusMapInfo();
}

/** Shows the calculated default threshold for the game's *current* year
 *  range next to the "Apply default for current year range" button, so
 *  the organizer can see at a glance whether their active threshold
 *  (shown on the sliders above) still matches it or has been customized. */
function renderScoringDefaultHint() {
  const defYears = defaultYearMaxErrorYears(game.yearRange);
  const defMonths = defaultDateMaxErrorMonths(game.yearRange);
  el.scoringDefaultHint.textContent =
    `Calculated default for ${game.yearRange.min}-${game.yearRange.max}: ${defYears} yrs (year-only mode) / ${defMonths} mo (month+year mode).`;
}

/** Warns (without silently changing the organizer's typed value) when the
 *  full-score tolerance isn't smaller than the zero-point distance it falls
 *  off toward -- that combination makes scoreCampusDistanceWithTolerance's
 *  linear fall-off meaningless (see scoring.js). Only meaningful at all
 *  once a real-world diagonal is set, since the tolerance is in meters. */
function renderCampusToleranceValidation() {
  const diag = game.scoring.campusRealWorldDiagonalMeters;
  const tolerance = game.scoring.campusFullScoreToleranceMeters;
  if (!diag || diag <= 0) {
    el.campusToleranceHint.textContent = 'Only takes effect once the campus map diagonal (above) is set -- without it, campus scoring falls back to the plain % of map diagonal. Default: 25m.';
    el.campusToleranceHint.className = 'hint';
    return;
  }
  const maxErrorMeters = game.scoring.campusMaxErrorFraction * diag;
  if (!(tolerance < maxErrorMeters)) {
    el.campusToleranceHint.textContent = `⚠ This must be smaller than the current zero-point distance (${Math.round(maxErrorMeters)}m, from the % of map diagonal setting above and the ${diag}m diagonal) -- otherwise every campus guess would score 100. Lower it, or raise "error for 0 points" above.`;
    el.campusToleranceHint.className = 'hint error-text';
    return;
  }
  el.campusToleranceHint.textContent = `A campus guess within ${tolerance}m of the true spot scores a full 100 location points; beyond it, score falls off linearly down to 0 at ${Math.round(maxErrorMeters)}m. Default: 25m.`;
  el.campusToleranceHint.className = 'hint';
}

el.gameTitle.addEventListener('input', () => { game.title = el.gameTitle.value; markDirty(); });
el.gameMessage.addEventListener('input', () => { game.message = el.gameMessage.value; markDirty(); });
el.yearMin.addEventListener('change', () => { game.yearRange.min = parseInt(el.yearMin.value, 10) || 1900; markDirty(); renderIssuesAndCounts(); renderScoringDefaultHint(); });
el.yearMax.addEventListener('change', () => { game.yearRange.max = parseInt(el.yearMax.value, 10) || new Date().getFullYear(); markDirty(); renderIssuesAndCounts(); renderScoringDefaultHint(); });

el.applyDefaultThresholdsBtn.addEventListener('click', () => {
  const defYears = defaultYearMaxErrorYears(game.yearRange);
  const defMonths = defaultDateMaxErrorMonths(game.yearRange);
  const ok = confirm(
    `Apply the calculated default time-scoring threshold for the current year range ` +
    `(${game.yearRange.min}-${game.yearRange.max})?\n\n` +
    `Year-only mode: ${defYears} years\nMonth+Year mode: ${defMonths} months\n\n` +
    `This overwrites both threshold values below, including any you've customized. Continue?`
  );
  if (!ok) return;
  applyDefaultTimeScoringThresholds(game);
  markDirty();
  renderSettingsForm();
});

el.convertToMonthModeBtn.addEventListener('click', () => {
  if (game.dateMode === DATE_MODE_MONTH_YEAR) return;
  const ok = confirm(
    'Convert this game to Month + Year mode?\n\n' +
    'Existing years are kept, but every round will need its correct MONTH ' +
    'entered before the game can be played again. This cannot be undone.\n\n' +
    'Convert now?'
  );
  if (!ok) return;
  game.dateMode = DATE_MODE_MONTH_YEAR;
  markDirty();
  renderSettingsForm();
  renderRoundList();
  if (selectedRoundId) renderRoundEditor(selectedRoundId);
});

el.worldMaxErrorKm.addEventListener('input', () => {
  game.scoring.worldMaxErrorKm = parseInt(el.worldMaxErrorKm.value, 10);
  el.worldMaxErrorKmVal.textContent = game.scoring.worldMaxErrorKm + ' km';
  markDirty();
});
el.campusMaxErrorFraction.addEventListener('input', () => {
  const pct = parseInt(el.campusMaxErrorFraction.value, 10);
  game.scoring.campusMaxErrorFraction = pct / 100;
  el.campusMaxErrorFractionVal.textContent = pct + '%';
  markDirty();
  renderCampusToleranceValidation();
});
el.campusRealDiag.addEventListener('change', () => {
  const v = parseFloat(el.campusRealDiag.value);
  game.scoring.campusRealWorldDiagonalMeters = Number.isFinite(v) && v > 0 ? v : null;
  markDirty();
  renderCampusToleranceValidation();
});
el.campusFullScoreTolerance.addEventListener('input', () => {
  const v = parseFloat(el.campusFullScoreTolerance.value);
  game.scoring.campusFullScoreToleranceMeters = Number.isFinite(v) && v >= 0 ? v : 0;
  markDirty();
  renderCampusToleranceValidation();
});
el.yearMaxErrorYears.addEventListener('input', () => {
  game.scoring.yearMaxErrorYears = parseInt(el.yearMaxErrorYears.value, 10);
  el.yearMaxErrorYearsVal.textContent = game.scoring.yearMaxErrorYears + ' yrs';
  markDirty();
});
el.dateMaxErrorMonths.addEventListener('input', () => {
  game.scoring.dateMaxErrorMonths = parseInt(el.dateMaxErrorMonths.value, 10);
  el.dateMaxErrorMonthsVal.textContent = game.scoring.dateMaxErrorMonths + ' mo';
  markDirty();
});

function renderCampusMapInfo() {
  if (game.campusMap && game.campusMap.dataUrl) {
    const sizeKb = formatBytesApprox(dataUrlApproxBytes(game.campusMap.dataUrl));
    el.campusMapInfo.innerHTML = `<div class="hint">${escapeHtml(game.campusMap.name || 'campus map')} &middot; ${game.campusMap.width}&times;${game.campusMap.height}px &middot; ${sizeKb}</div>`;
    el.campusMapPreviewImg.src = game.campusMap.dataUrl;
    el.campusMapPreviewImg.style.display = '';
  } else {
    el.campusMapInfo.innerHTML = '<div class="hint needs-attention">No campus map uploaded yet.</div>';
    el.campusMapPreviewImg.style.display = 'none';
  }
}

el.campusMapInput.addEventListener('change', async () => {
  const file = el.campusMapInput.files[0];
  el.campusMapInput.value = '';
  if (!file) return;
  if (!isImageFile(file)) { alert('Please choose an image file.'); return; }

  const campusRoundsWithAnswers = game.rounds.filter((r) => r.mapType === 'campus' && r.answer);
  if (game.campusMap && campusRoundsWithAnswers.length > 0) {
    const ok = confirm(
      `You already have ${campusRoundsWithAnswers.length} campus round(s) with a pin set.\n\n` +
      `Replacing the campus map image will NOT move those pins. If the new image shows a ` +
      `different layout, the saved pins may land on the wrong spot.\n\nReplace anyway?`
    );
    if (!ok) return;
  }

  showLoading('Loading campus map...');
  try {
    const dataUrl = await fileToDataURL(file);
    const dims = await loadImageDims(dataUrl);
    game.campusMap = { dataUrl, name: file.name, width: dims.width, height: dims.height };
    markDirty();
    renderCampusMapInfo();
    renderIssuesAndCounts();
    if (selectedRoundId) {
      const r = game.rounds.find((x) => x.id === selectedRoundId);
      if (r && r.mapType === 'campus') renderRoundEditor(r.id);
    }
  } catch (err) {
    alert('Could not load that image: ' + err.message);
  } finally {
    hideLoading();
  }
});

// ---------------- Round list ----------------

function renderIssuesAndCounts() {
  const issues = gameIssues(game);
  if (issues.length === 0) {
    const dateWord = game.dateMode === DATE_MODE_MONTH_YEAR ? 'date (month and year)' : 'year';
    el.issuesBanner.innerHTML = `<div class="issues-banner" style="background:#e2f9ea; border-color:#7bd99a; color:#0a6b35;">✅ All ${game.rounds.length} round(s) have a photo, location, and ${dateWord}. Ready to export and play!</div>`;
  } else {
    el.issuesBanner.innerHTML = `<div class="issues-banner"><strong>⚠ This game isn't playable yet:</strong><ul>${issues.map((i) => `<li>${escapeHtml(i)}</li>`).join('')}</ul></div>`;
  }
  const incomplete = game.rounds.filter((r) => roundIssues(game, r).length > 0).length;
  el.roundCountHint.textContent = `${game.rounds.length} round(s) total` + (incomplete ? `, ${incomplete} need attention` : ', all complete');
}

function roundTitle(round, idx) {
  return round.placeName && round.placeName.trim() ? round.placeName : `Round ${idx + 1}`;
}

/** { text, ok } for the round list's date badge, aware of the game's date mode. */
function roundDateBadge(round) {
  if (game.dateMode === DATE_MODE_MONTH_YEAR) {
    const hasMonth = typeof round.month === 'number' && round.month >= 1 && round.month <= 12;
    const hasYear = typeof round.year === 'number' && Number.isFinite(round.year);
    if (hasMonth && hasYear) return { text: formatMonthYear(round.month, round.year), ok: true };
    if (!hasMonth && !hasYear) return { text: 'no date', ok: false };
    return { text: hasMonth ? 'no year' : 'no month', ok: false };
  }
  return round.year != null ? { text: String(round.year), ok: true } : { text: 'no year', ok: false };
}

// Builds the inner markup of one round row. Kept separate from row creation
// so a single row's content can be refreshed in place (see updateRoundRow)
// without tearing down and recreating every row -- rebuilding the whole list
// on every keystroke risks destroying the DOM node a user is mid-click on
// (e.g. editing the year field, then clicking a different round before the
// year field's blur/change handler has re-rendered).
function roundRowInnerHTML(round, idx) {
  const issues = roundIssues(game, round);
  const dateBadge = roundDateBadge(round);
  return `
      <img class="round-thumb" src="${round.photo ? round.photo.dataUrl : ''}" alt="">
      <div class="round-info">
        <div class="r-title">${idx + 1}. ${escapeHtml(roundTitle(round, idx))}</div>
        <div class="r-meta">
          <span class="badge ${round.mapType === 'world' ? 'badge-world' : 'badge-campus'}">${round.mapType}</span>
          <span class="badge ${dateBadge.ok ? 'badge-ok' : 'badge-warn'}">${escapeHtml(dateBadge.text)}</span>
          <span class="badge ${issues.some(i=>i.includes('location')) ? 'badge-warn' : 'badge-ok'}">${issues.some(i=>i.includes('location')) ? 'no location' : 'located'}</span>
        </div>
      </div>
      <div class="round-actions">
        <button class="btn btn-icon btn-sm btn-outline" data-act="up" title="Move up">↑</button>
        <button class="btn btn-icon btn-sm btn-outline" data-act="down" title="Move down">↓</button>
        <button class="btn btn-icon btn-sm btn-danger" data-act="remove" title="Remove round">🗑</button>
      </div>`;
}

function bindRoundRowActions(row, round, idx) {
  row.querySelector('[data-act="up"]').addEventListener('click', (e) => { e.stopPropagation(); moveRound(idx, -1); });
  row.querySelector('[data-act="down"]').addEventListener('click', (e) => { e.stopPropagation(); moveRound(idx, 1); });
  row.querySelector('[data-act="remove"]').addEventListener('click', (e) => { e.stopPropagation(); removeRound(round.id); });
}

function renderRoundList() {
  el.roundList.innerHTML = '';
  game.rounds.forEach((round, idx) => {
    const row = document.createElement('div');
    row.className = 'round-row' + (round.id === selectedRoundId ? ' selected' : '');
    row.dataset.roundId = round.id;
    row.innerHTML = roundRowInnerHTML(round, idx);
    row.addEventListener('click', (e) => {
      if (e.target.closest('[data-act]')) return;
      selectedRoundId = round.id;
      renderRoundList();
      renderRoundEditor(round.id);
    });
    bindRoundRowActions(row, round, idx);
    el.roundList.appendChild(row);
  });
  renderIssuesAndCounts();
}

// Lightweight refresh of a single row's content (thumbnail/title/badges)
// without touching any other row's DOM node. Safe to call from field-level
// input/change handlers.
function updateRoundRow(roundId) {
  const idx = game.rounds.findIndex((r) => r.id === roundId);
  if (idx === -1) return;
  const row = el.roundList.querySelector(`[data-round-id="${roundId}"]`);
  if (!row) { renderRoundList(); return; }
  row.innerHTML = roundRowInnerHTML(game.rounds[idx], idx);
  bindRoundRowActions(row, game.rounds[idx], idx);
  renderIssuesAndCounts();
}

function moveRound(idx, dir) {
  const j = idx + dir;
  if (j < 0 || j >= game.rounds.length) return;
  const tmp = game.rounds[idx];
  game.rounds[idx] = game.rounds[j];
  game.rounds[j] = tmp;
  markDirty();
  renderRoundList();
  refreshOpenRoundEditorNav();
}

function removeRound(id) {
  const idx = game.rounds.findIndex((r) => r.id === id);
  if (idx === -1) return;
  if (!confirm(`Remove round ${idx + 1}? This cannot be undone (unless you re-import a saved file).`)) return;
  game.rounds.splice(idx, 1);
  if (selectedRoundId === id) {
    selectedRoundId = null;
    teardownRoundMapViewer();
    el.roundEditorContent.innerHTML = '<div class="empty-hint">Select a round on the left to edit it.</div>';
  }
  markDirty();
  renderRoundList();
  refreshOpenRoundEditorNav();
}

el.shuffleRoundsBtn.addEventListener('click', () => {
  if (!confirm('Shuffle the order of all rounds?')) return;
  for (let i = game.rounds.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [game.rounds[i], game.rounds[j]] = [game.rounds[j], game.rounds[i]];
  }
  markDirty();
  renderRoundList();
  refreshOpenRoundEditorNav();
});

el.addPhotosBtn.addEventListener('click', () => el.addPhotosInput.click());
el.addPhotosInput.addEventListener('change', async () => {
  const files = Array.from(el.addPhotosInput.files || []).filter(isImageFile);
  el.addPhotosInput.value = '';
  if (files.length === 0) return;
  files.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  showLoading(`Adding ${files.length} photo(s)...`);
  try {
    for (const file of files) {
      try {
        const dataUrl = await fileToDataURL(file);
        const dims = await loadImageDims(dataUrl);
        const round = createEmptyRound('world', { dataUrl, name: file.name, width: dims.width, height: dims.height });
        game.rounds.push(round);
      } catch (err) {
        console.error('Skipping file', file.name, err);
      }
    }
  } finally {
    hideLoading();
  }
  markDirty();
  renderRoundList();
});

// ---------------- Round editor ----------------

function monthSelectOptionsHtml(selectedMonth) {
  let html = `<option value=""${selectedMonth == null ? ' selected' : ''}>-- Select month --</option>`;
  MONTH_NAMES.forEach((name, i) => {
    const m = i + 1;
    html += `<option value="${m}"${selectedMonth === m ? ' selected' : ''}>${name}</option>`;
  });
  return html;
}

function dateFieldHtml(round) {
  if (game.dateMode === DATE_MODE_MONTH_YEAR) {
    return `
        <div class="field">
          <label>Correct date</label>
          <div class="two-col">
            <div>
              <label for="reMonth" class="hint">Month</label>
              <select id="reMonth">${monthSelectOptionsHtml(round.month)}</select>
            </div>
            <div>
              <label for="reYear" class="hint">Year</label>
              <input type="number" id="reYear" min="${game.yearRange.min}" max="${game.yearRange.max}" value="${round.year != null ? round.year : ''}">
            </div>
          </div>
        </div>`;
  }
  return `
        <div class="field">
          <label for="reYear">Correct year</label>
          <input type="number" id="reYear" min="${game.yearRange.min}" max="${game.yearRange.max}" value="${round.year != null ? round.year : ''}">
        </div>`;
}

function teardownRoundMapViewer() {
  if (roundMapViewer && roundMapViewer.destroy) roundMapViewer.destroy();
  roundMapViewer = null;
}

/** Reads the currently-focused/edited round editor fields straight out of
 *  the DOM and writes them into the round object, regardless of whether an
 *  input still has focus (i.e. without relying on blur/change firing
 *  first). Used before navigating away via Previous/Next so an edit
 *  mid-keystroke is never lost or silently dropped. Returns true if
 *  anything actually changed. The map pin and place/caption fields are
 *  already committed live via their own 'input'/onPick listeners, but are
 *  harmless to re-read here too. */
function commitRoundEditorFields() {
  if (!selectedRoundId) return false;
  const round = game.rounds.find((r) => r.id === selectedRoundId);
  if (!round) return false;

  let changed = false;
  const yearEl = $('#reYear');
  if (yearEl) {
    const v = parseInt(yearEl.value, 10);
    const newYear = Number.isFinite(v) ? v : null;
    if (newYear !== round.year) { round.year = newYear; changed = true; }
  }
  const monthEl = $('#reMonth');
  if (monthEl) {
    const v = parseInt(monthEl.value, 10);
    const newMonth = Number.isFinite(v) && v >= 1 && v <= 12 ? v : null;
    if (newMonth !== round.month) { round.month = newMonth; changed = true; }
  }
  const placeEl = $('#rePlaceName');
  if (placeEl && placeEl.value !== round.placeName) { round.placeName = placeEl.value; changed = true; }
  const capEl = $('#reCaption');
  if (capEl && capEl.value !== round.caption) { round.caption = capEl.value; changed = true; }

  if (changed) {
    markDirty();
    updateRoundRow(round.id);
  }
  return changed;
}

/** Reorder operations (move up/down, shuffle, remove-a-different-round)
 *  change a round's position without changing the round itself -- if that
 *  round is currently open in the editor, its header/nav-bar numbering
 *  ("Round X of Y", Previous/Next disabled state) would otherwise go stale
 *  without needing a full re-render (which would also needlessly tear down
 *  and remount the map viewer). */
function refreshOpenRoundEditorNav() {
  if (!selectedRoundId) return;
  const idx = game.rounds.findIndex((r) => r.id === selectedRoundId);
  if (idx === -1) return;
  const total = game.rounds.length;
  const h2 = el.roundEditorContent.querySelector('.round-editor-header h2');
  if (h2) h2.textContent = `Round ${idx + 1}`;
  const label = el.roundEditorContent.querySelector('.round-nav-label');
  if (label) label.textContent = `Round ${idx + 1} of ${total}`;
  const prevBtn = $('#rePrevBtn');
  if (prevBtn) prevBtn.disabled = idx === 0;
  const nextBtn = $('#reNextBtn');
  if (nextBtn) nextBtn.disabled = idx === total - 1;
}

/** Toggles the round list's '.selected' highlight without rebuilding any
 *  row's DOM (cheap, and avoids disturbing anything else in the list). */
function setSelectedRowHighlight(roundId) {
  el.roundList.querySelectorAll('.round-row').forEach((row) => {
    row.classList.toggle('selected', row.dataset.roundId === roundId);
  });
}

/** Previous/Next round navigation. Commits any in-progress edit (even if
 *  an input is still focused) and, only when there's actually something
 *  new since the last save, *waits for* an immediate (non-debounced)
 *  autosave to finish writing before switching rounds -- so an edit is
 *  durable even if the page is reloaded immediately afterward, while
 *  rapid browsing with no edits in between stays instant (nothing to
 *  save, nothing to wait for). Navigating never validates or blocks on an
 *  incomplete round. */
async function navigateRound(offset) {
  if (!selectedRoundId) return;
  const idx = game.rounds.findIndex((r) => r.id === selectedRoundId);
  if (idx === -1) return;

  commitRoundEditorFields();
  if (pendingAutosave) {
    if (autosaveTimer) { clearTimeout(autosaveTimer); autosaveTimer = null; }
    await autosaveGame(game);
    pendingAutosave = false;
  }

  const newIdx = idx + offset;
  if (newIdx < 0 || newIdx >= game.rounds.length) return;
  selectedRoundId = game.rounds[newIdx].id;
  setSelectedRowHighlight(selectedRoundId);
  renderRoundEditor(selectedRoundId);
}

function renderRoundEditor(roundId) {
  const round = game.rounds.find((r) => r.id === roundId);
  teardownRoundMapViewer();
  if (!round) {
    el.roundEditorContent.innerHTML = '<div class="empty-hint">Select a round on the left to edit it.</div>';
    return;
  }
  const idx = game.rounds.indexOf(round);

  el.roundEditorContent.innerHTML = `
    <div class="round-editor-header">
      <h2 style="margin:0;">Round ${idx + 1}</h2>
      <div class="inline-row">
        <button class="btn btn-outline btn-sm" id="reClose">Close</button>
        <button class="btn btn-danger btn-sm" id="reRemove">Remove Round</button>
      </div>
    </div>

    <div class="round-nav-bar">
      <button class="btn btn-sm btn-outline" id="rePrevBtn" ${idx === 0 ? 'disabled' : ''}>← Previous</button>
      <span class="round-nav-label">Round ${idx + 1} of ${game.rounds.length}</span>
      <button class="btn btn-sm btn-outline" id="reNextBtn" ${idx === game.rounds.length - 1 ? 'disabled' : ''}>Next →</button>
    </div>

    <div class="two-col">
      <div>
        <img id="rePhotoPreview" src="${round.photo ? round.photo.dataUrl : ''}" style="width:100%; max-height:260px; object-fit:contain; background:#111; border-radius:12px; cursor:zoom-in;" alt="Round photo">
        <div class="inline-row" style="margin-top:0.6em;">
          <button class="btn btn-sm" id="reReplacePhotoBtn">Replace Photo</button>
          <input type="file" id="reReplacePhotoInput" accept="image/*" hidden>
          <label class="hint"><input type="checkbox" id="reClearAnswerOnReplace"> also clear answer when replacing</label>
        </div>
      </div>
      <div>
        <div class="field">
          <label>Correct answer's map type</label>
          <div class="inline-row">
            <button class="btn btn-sm ${round.mapType === 'world' ? '' : 'btn-outline'}" id="reMapWorldBtn">🌍 World Map</button>
            <button class="btn btn-sm ${round.mapType === 'campus' ? '' : 'btn-outline'}" id="reMapCampusBtn">🏫 Campus Map</button>
          </div>
          <div class="hint">Players can answer every round on either map during play (it starts on the World Map); this only sets where the correct pin actually is.</div>
        </div>
        ${dateFieldHtml(round)}
        <div class="field">
          <label for="rePlaceName">Place name (optional)</label>
          <input type="text" id="rePlaceName" value="${escapeHtml(round.placeName || '')}" maxlength="120">
        </div>
        <div class="field">
          <label for="reCaption">Reveal caption (optional, shown after guessing)</label>
          <textarea id="reCaption" maxlength="500">${escapeHtml(round.caption || '')}</textarea>
        </div>
      </div>
    </div>

    <div class="field">
      <label>Click the map to set the correct location${round.mapType === 'campus' ? ' (campus map)' : ' (world map)'}</label>
      <div class="map-panel" id="reMapPanel"></div>
      <div class="inline-row" style="margin-top:0.5em;">
        <button class="btn btn-outline btn-sm" id="reClearPinBtn">Clear Pin</button>
        <span class="hint" id="rePinStatus"></span>
      </div>
    </div>
  `;

  $('#reClose').addEventListener('click', () => {
    selectedRoundId = null;
    teardownRoundMapViewer();
    renderRoundList();
    el.roundEditorContent.innerHTML = '<div class="empty-hint">Select a round on the left to edit it.</div>';
  });
  $('#reRemove').addEventListener('click', () => removeRound(round.id));
  $('#rePrevBtn').addEventListener('click', () => navigateRound(-1));
  $('#reNextBtn').addEventListener('click', () => navigateRound(1));
  $('#rePhotoPreview').addEventListener('click', () => { if (round.photo) openImageModal(round.photo.dataUrl); });

  $('#reReplacePhotoBtn').addEventListener('click', () => $('#reReplacePhotoInput').click());
  $('#reReplacePhotoInput').addEventListener('change', async () => {
    const file = $('#reReplacePhotoInput').files[0];
    $('#reReplacePhotoInput').value = '';
    if (!file || !isImageFile(file)) return;
    showLoading('Replacing photo...');
    try {
      const dataUrl = await fileToDataURL(file);
      const dims = await loadImageDims(dataUrl);
      round.photo = { dataUrl, name: file.name, width: dims.width, height: dims.height };
      if ($('#reClearAnswerOnReplace').checked) {
        round.answer = null;
        round.year = null;
      }
      markDirty();
      renderRoundList();
      renderRoundEditor(round.id);
    } catch (err) {
      alert('Could not load that image: ' + err.message);
    } finally {
      hideLoading();
    }
  });

  $('#reMapWorldBtn').addEventListener('click', () => switchRoundMapType(round, 'world'));
  $('#reMapCampusBtn').addEventListener('click', () => switchRoundMapType(round, 'campus'));

  $('#reYear').addEventListener('change', (e) => {
    const v = parseInt(e.target.value, 10);
    round.year = Number.isFinite(v) ? v : null;
    markDirty();
    updateRoundRow(round.id);
  });
  if (game.dateMode === DATE_MODE_MONTH_YEAR) {
    $('#reMonth').addEventListener('change', (e) => {
      const v = parseInt(e.target.value, 10);
      round.month = Number.isFinite(v) && v >= 1 && v <= 12 ? v : null;
      markDirty();
      updateRoundRow(round.id);
    });
  }
  $('#rePlaceName').addEventListener('input', (e) => {
    round.placeName = e.target.value;
    markDirty();
    updateRoundRow(round.id);
  });
  $('#reCaption').addEventListener('input', (e) => {
    round.caption = e.target.value;
    markDirty();
  });

  $('#reClearPinBtn').addEventListener('click', () => {
    round.answer = null;
    if (roundMapViewer) roundMapViewer.setGuess(null);
    markDirty();
    updatePinStatus(round);
    updateRoundRow(round.id);
  });

  mountRoundMap(round);
  updatePinStatus(round);
}

function updatePinStatus(round) {
  const span = $('#rePinStatus');
  if (!span) return;
  if (!round.answer) { span.textContent = 'No location set yet.'; span.className = 'hint needs-attention'; return; }
  if (round.mapType === 'world') {
    span.textContent = `Set at ${round.answer.lat.toFixed(5)}, ${round.answer.lng.toFixed(5)}`;
  } else {
    span.textContent = `Set at ${(round.answer.x * 100).toFixed(1)}%, ${(round.answer.y * 100).toFixed(1)}% of the campus map`;
  }
  span.className = 'hint';
}

function switchRoundMapType(round, type) {
  if (round.mapType === type) return;
  if (round.answer && !confirm('Switching map type will clear the currently set location. Continue?')) return;
  round.mapType = type;
  round.answer = null;
  markDirty();
  renderRoundList();
  renderRoundEditor(round.id);
}

function mountRoundMap(round) {
  const panel = $('#reMapPanel');
  if (!panel) return;
  if (round.mapType === 'world') {
    roundMapViewer = new WorldMapViewer(panel, {
      onPick: (latlng) => { round.answer = latlng; markDirty(); updatePinStatus(round); updateRoundRow(round.id); },
    });
    if (round.answer) roundMapViewer.setGuess(round.answer);
  } else {
    if (!game.campusMap || !game.campusMap.dataUrl) {
      panel.innerHTML = '<div class="empty-hint" style="color:#fff;">Upload a campus map image above first.</div>';
      roundMapViewer = null;
      return;
    }
    roundMapViewer = new CampusMapViewer(panel, {
      onPick: (frac) => { round.answer = frac; markDirty(); updatePinStatus(round); updateRoundRow(round.id); },
    });
    roundMapViewer.loadImage(game.campusMap.dataUrl, game.campusMap.width, game.campusMap.height).then(() => {
      if (round.answer) roundMapViewer.setGuess(round.answer);
    });
  }
}

// ---------------- New / Import / Export / Preview ----------------

function confirmDiscardIfDirty(actionLabel) {
  if (!dirty) return true;
  return confirm(`You have unsaved changes. ${actionLabel} without exporting first will lose them. Continue anyway?`);
}

el.newGameBtn.addEventListener('click', async () => {
  if (!confirmDiscardIfDirty('Starting a new game')) return;
  showLoading('Loading default photos and campus map...');
  try {
    game = await bootstrapFreshGame();
  } catch (err) {
    console.error('bootstrapFreshGame failed', err);
    game = createPlaceholderGame();
  } finally {
    hideLoading();
  }
  selectedRoundId = game.rounds[0] ? game.rounds[0].id : null;
  teardownRoundMapViewer();
  clearDirty();
  await autosaveGame(game);
  renderSettingsForm();
  renderRoundList();
  if (selectedRoundId) renderRoundEditor(selectedRoundId);
  else el.roundEditorContent.innerHTML = '<div class="empty-hint">Select a round on the left to edit it.</div>';
});

el.importBtn.addEventListener('click', () => {
  if (!confirmDiscardIfDirty('Importing a file')) return;
  el.importInput.click();
});
el.importInput.addEventListener('change', async () => {
  const file = el.importInput.files[0];
  el.importInput.value = '';
  if (!file) return;
  showLoading('Loading game file...');
  try {
    const text = await readFileAsText(file);
    const parsed = JSON.parse(text);
    const validated = validateImportedGame(parsed);
    game = validated;
    selectedRoundId = game.rounds[0] ? game.rounds[0].id : null;
    teardownRoundMapViewer();
    clearDirty();
    await autosaveGame(game);
    renderSettingsForm();
    renderRoundList();
    if (selectedRoundId) renderRoundEditor(selectedRoundId); else el.roundEditorContent.innerHTML = '<div class="empty-hint">No rounds yet -- click "+ Add Photos".</div>';
  } catch (err) {
    alert('Could not import that file:\n\n' + err.message);
  } finally {
    hideLoading();
  }
});

el.exportBtn.addEventListener('click', () => {
  const issues = gameIssues(game);
  if (issues.length > 0) {
    const proceed = confirm(
      `This game has ${issues.length} unresolved issue(s) (missing locations/dates). ` +
      `You can still export and finish it later, but it won't be playable until fixed.\n\nExport anyway?`
    );
    if (!proceed) return;
  }
  const filename = slugify(game.title) + '-birthday-game.json';
  downloadJSON(game, filename);
  clearDirty();
});

el.previewBtn.addEventListener('click', () => {
  try {
    sessionStorage.setItem('whenBirthdayPreviewGame', JSON.stringify(game));
    window.open('game.html?preview=1', '_blank');
  } catch (err) {
    alert('Could not open preview (the game may be too large for this browser\'s session storage). Try exporting and loading the file instead.');
  }
});

window.addEventListener('beforeunload', (e) => {
  if (dirty) { e.preventDefault(); e.returnValue = ''; }
});

// ---------------- Default content bootstrap ----------------

const DEFAULT_CAMPUS_MAP_URL = 'maps/Campus map.png';
const EXTRACTED_PHOTOS_MANIFEST_URL = 'extracted_photos/manifest.json';
const EXTRACTED_PHOTOS_DIR = 'extracted_photos/';

async function fetchAsDataUrlWithDims(url) {
  const resp = await fetch(url);
  if (!resp.ok) throw new Error(`HTTP ${resp.status} fetching ${url}`);
  const blob = await resp.blob();
  const dataUrl = await fileToDataURL(blob);
  const dims = await loadImageDims(dataUrl);
  return { dataUrl, width: dims.width, height: dims.height };
}

/** Builds the default fresh-session game: the bundled TAU campus map, plus
 *  all photos already extracted from the PowerPoint, as blank rounds in
 *  their existing (randomized) order. Requires the app to be served over
 *  http(s) -- fetch() of local files doesn't work from a file:// page. */
async function bootstrapFreshGame() {
  const freshGame = createEmptyGame();

  try {
    const mapData = await fetchAsDataUrlWithDims(DEFAULT_CAMPUS_MAP_URL);
    freshGame.campusMap = { dataUrl: mapData.dataUrl, name: 'Campus map.png', width: mapData.width, height: mapData.height };
  } catch (err) {
    console.warn('Could not load the default campus map (maps/Campus map.png):', err);
  }

  try {
    const manifestResp = await fetch(EXTRACTED_PHOTOS_MANIFEST_URL);
    if (manifestResp.ok) {
      const manifest = await manifestResp.json();
      const rounds = await Promise.all(manifest.map(async (entry) => {
        try {
          const photoData = await fetchAsDataUrlWithDims(EXTRACTED_PHOTOS_DIR + entry.file);
          return createEmptyRound('world', { dataUrl: photoData.dataUrl, name: entry.file, width: photoData.width, height: photoData.height });
        } catch (err) {
          console.warn('Could not load extracted photo', entry.file, err);
          return null;
        }
      }));
      freshGame.rounds = rounds.filter(Boolean);
    }
  } catch (err) {
    console.warn('Could not load extracted_photos/manifest.json:', err);
  }

  return freshGame;
}

// ---------------- Init ----------------

async function initEditor() {
  showLoading('Loading your game...');
  try {
    const saved = await loadAutosavedGame();
    if (saved && Array.isArray(saved.rounds)) {
      game = validateImportedGame(saved);
      // This restored draft has not been exported in this session -- treat
      // it as unsaved so New Game / Import warn before discarding it,
      // instead of silently losing work just because `dirty` starts false
      // on every fresh page load.
      dirty = true;
      el.unsavedBanner.classList.add('show');
    } else {
      game = await bootstrapFreshGame();
      await autosaveGame(game);
    }
  } catch (err) {
    console.error('Editor init failed, falling back to placeholder game:', err);
    game = createPlaceholderGame();
  } finally {
    hideLoading();
  }

  selectedRoundId = game.rounds[0] ? game.rounds[0].id : null;
  renderSettingsForm();
  renderRoundList();
  if (selectedRoundId) renderRoundEditor(selectedRoundId);
  else el.roundEditorContent.innerHTML = '<div class="empty-hint">No rounds yet. Click "Import File" above to continue editing an existing game, or "+ Add Photos" on the left to start a new one.</div>';
}

initEditor();
