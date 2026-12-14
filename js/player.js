// Player Mode logic (shared-screen / TV play).
'use strict';

let game = null;
let roundIndex = 0;
let totalScore = 0;
let recap = [];
let mapViewer = null;
let currentGuessAnswer = null;
let yearChosen = false;
let guessYearValue = null;
// Only used when game.dateMode === 'month' (the year-mode path above is
// untouched, preserving older game files' original year-only behavior).
let monthChosen = false;
let guessMonthValue = null;
let roundLocked = false;

function isMonthMode() { return game && game.dateMode === DATE_MODE_MONTH_YEAR; }
function dateChosen() { return isMonthMode() ? (monthChosen && yearChosen) : yearChosen; }

// Every round offers both map types, regardless of which one the round's
// correct answer is set on -- the organizer's correct-answer map type is
// never revealed before the player submits a guess. Every round starts on
// the World Map. The two guesses are kept in separate slots so switching
// back and forth never converts/carries a pin from one coordinate system
// into the other -- only the slot matching the mode active at submission
// time is scored.
let answerMode = 'world';
let campusModeGuess = null;
let worldModeGuess = null;

// Original (0-based) indices of rounds the player explicitly skipped this
// game, kept separate from `recap` (which only ever holds rounds with a
// submitted guess) so the final screen can report answered/skipped/
// unplayed counts independently and compute the score denominator from
// answered rounds only. Reset on every new game and every Replay.
let skippedIndices = [];

const $ = (sel) => document.querySelector(sel);
const el = {
  playHeader: $('#playHeader'),
  roundPill: $('#roundPill'),
  scorePill: $('#scorePill'),
  fullscreenBtn: $('#fullscreenBtn'),

  welcomeScreen: $('#welcomeScreen'),
  welcomeBranding: $('#welcomeBranding'),
  welcomeLoaded: $('#welcomeLoaded'),
  loadedTitle: $('#loadedTitle'),
  loadedMessage: $('#loadedMessage'),
  loadedRoundCount: $('#loadedRoundCount'),
  startGameBtn: $('#startGameBtn'),
  loadGameBtn: $('#loadGameBtn'),
  loadGameInput: $('#loadGameInput'),
  changeGameBtn: $('#changeGameBtn'),
  loadError: $('#loadError'),

  roundScreen: $('#roundScreen'),
  roundPhoto: $('#roundPhoto'),
  endGameBtn: $('#endGameBtn'),
  answerModeToggle: $('#answerModeToggle'),
  modeCampusBtn: $('#modeCampusBtn'),
  modeWorldBtn: $('#modeWorldBtn'),
  worldQuickNav: $('#worldQuickNav'),
  navIsraelBtn: $('#navIsraelBtn'),
  navTelAvivBtn: $('#navTelAvivBtn'),
  revealMapTypeNote: $('#revealMapTypeNote'),
  revealPenaltyNote: $('#revealPenaltyNote'),
  mapPanel: $('#mapPanel'),
  actualLegend: $('#actualLegend'),
  yearOnlyControls: $('#yearOnlyControls'),
  yearSlider: $('#yearSlider'),
  yearNumber: $('#yearNumber'),
  yearOnlyError: $('#yearOnlyError'),
  monthYearControls: $('#monthYearControls'),
  monthSelect: $('#monthSelect'),
  monthYearNumber: $('#monthYearNumber'),
  monthSlider: $('#monthSlider'),
  monthYearError: $('#monthYearError'),
  guessBtn: $('#guessBtn'),
  skipBtn: $('#skipBtn'),
  revealPanel: $('#revealPanel'),
  revealPlaceName: $('#revealPlaceName'),
  statGuessDateBox: $('#statGuessDateBox'),
  statGuessDate: $('#statGuessDate'),
  statYear: $('#statYear'),
  statYearLabel: $('#statYearLabel'),
  statYearErr: $('#statYearErr'),
  statYearErrLabel: $('#statYearErrLabel'),
  statDist: $('#statDist'),
  statDistLabel: $('#statDist').closest('.stat-box').querySelector('.l'),
  statLocScore: $('#statLocScore'),
  statTimeScore: $('#statTimeScore'),
  statPoints: $('#statPoints'),
  revealCaption: $('#revealCaption'),
  nextRoundBtn: $('#nextRoundBtn'),

  finalScreen: $('#finalScreen'),
  finalScoreVal: $('#finalScoreVal'),
  finalScoreLine: $('#finalScoreLine'),
  finalMaxVal: $('#finalMaxVal'),
  finalNoAnswersNote: $('#finalNoAnswersNote'),
  finalRoundBreakdown: $('#finalRoundBreakdown'),
  recapTableWrap: $('#recapTableWrap'),
  recapBody: $('#recapBody'),
  replayBtn: $('#replayBtn'),
  backToWelcomeBtn: $('#backToWelcomeBtn'),

  imgModal: $('#imgModal'),
  imgModalStage: $('#imgModalStage'),
  imgModalImg: $('#imgModalImg'),
  imgModalClose: $('#imgModalClose'),
  imgZoomInBtn: $('#imgZoomInBtn'),
  imgZoomOutBtn: $('#imgZoomOutBtn'),
  imgZoomResetBtn: $('#imgZoomResetBtn'),
  loadingOverlay: $('#loadingOverlay'),
};

function showLoading(msg) { el.loadingOverlay.hidden = false; el.loadingOverlay.textContent = msg || 'Loading...'; }
function hideLoading() { el.loadingOverlay.hidden = true; }

MONTH_NAMES.forEach((name, i) => {
  const opt = document.createElement('option');
  opt.value = String(i + 1);
  opt.textContent = name;
  el.monthSelect.appendChild(opt);
});

const photoViewer = new ImageZoomViewer({
  modal: el.imgModal,
  stage: el.imgModalStage,
  img: el.imgModalImg,
  closeBtn: el.imgModalClose,
  zoomInBtn: el.imgZoomInBtn,
  zoomOutBtn: el.imgZoomOutBtn,
  resetBtn: el.imgZoomResetBtn,
});
el.roundPhoto.addEventListener('click', () => { if (game) photoViewer.open(game.rounds[roundIndex].photo.dataUrl); });

// ---------------- Loading a game ----------------

function loadGameFromObject(obj) {
  const validated = validateImportedGame(obj);
  game = validated;
  el.loadError.classList.add('hidden');
  el.welcomeBranding.classList.add('hidden');
  el.welcomeLoaded.classList.remove('hidden');
  el.changeGameBtn.classList.remove('hidden');
  el.loadedTitle.textContent = game.title || 'Happy Birthday!';
  el.loadedMessage.textContent = game.message || '';
  const issues = gameIssues(game);
  if (issues.length > 0) {
    el.loadedRoundCount.innerHTML = `<span class="error-text">This game has ${issues.length} unfinished round issue(s) and can't be played yet. Fix it in the Organizer Editor and re-export.</span>`;
    el.startGameBtn.classList.add('hidden');
  } else {
    el.loadedRoundCount.innerHTML = `<span class="ok-text">${game.rounds.length} round(s) ready to play.</span>`;
    el.startGameBtn.classList.remove('hidden');
  }
}

function showLoadError(message) {
  el.loadError.textContent = message;
  el.loadError.classList.remove('hidden');
}

el.loadGameBtn.addEventListener('click', () => el.loadGameInput.click());
el.changeGameBtn.addEventListener('click', () => el.loadGameInput.click());
el.loadGameInput.addEventListener('change', async () => {
  const file = el.loadGameInput.files[0];
  el.loadGameInput.value = '';
  if (!file) return;
  showLoading('Loading game file...');
  try {
    const text = await readFileAsText(file);
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch (err) {
      throw new Error('That file is not valid JSON -- make sure you selected the exported game file.');
    }
    loadGameFromObject(parsed);
  } catch (err) {
    showLoadError('Could not load that game: ' + err.message);
  } finally {
    hideLoading();
  }
});

(function initFromPreview() {
  const params = new URLSearchParams(location.search);
  if (params.get('preview') === '1') {
    try {
      const raw = sessionStorage.getItem('whenBirthdayPreviewGame');
      if (raw) loadGameFromObject(JSON.parse(raw));
      else showLoadError('No preview game found in this browser tab. Load a game file instead.');
    } catch (err) {
      showLoadError('Could not load the preview game: ' + err.message);
    }
  }
})();

// ---------------- Fullscreen ----------------

el.fullscreenBtn.addEventListener('click', () => {
  if (!document.fullscreenElement) {
    document.documentElement.requestFullscreen().catch(() => {});
  } else {
    document.exitFullscreen().catch(() => {});
  }
});

// ---------------- Game flow ----------------

el.startGameBtn.addEventListener('click', () => {
  if (!game || !isGameReadyToPlay(game)) return;
  roundIndex = 0;
  totalScore = 0;
  recap = [];
  skippedIndices = [];
  el.welcomeScreen.classList.add('hidden');
  el.playHeader.classList.remove('hidden');
  el.roundScreen.classList.remove('hidden');
  el.finalScreen.classList.add('hidden');
  loadRound(0);
});

function teardownMapViewer() {
  if (mapViewer && mapViewer.destroy) mapViewer.destroy();
  mapViewer = null;
}

// Mounts whichever map the player currently has selected (answerMode) --
// this is completely independent of the round's own correct-answer map
// type, which is never consulted here and never shown before a guess is
// submitted. Both world and campus views always start neutral (the world
// map's default global view, or the campus map fitted to its full extent)
// -- never centered or zoomed based on the hidden answer.
function mountMapForRound() {
  teardownMapViewer();
  el.mapPanel.innerHTML = '';

  if (answerMode === 'world') {
    currentGuessAnswer = worldModeGuess;
    mapViewer = new WorldMapViewer(el.mapPanel, {
      onPick: (latlng) => { if (roundLocked) return; worldModeGuess = latlng; currentGuessAnswer = latlng; updateGuessButtonState(); },
    });
    mapViewer.resetView();
    if (worldModeGuess) mapViewer.setGuess(worldModeGuess);
  } else {
    if (!game.campusMap || !game.campusMap.dataUrl) {
      el.mapPanel.innerHTML = '<div class="empty-hint" style="color:#fff; padding:2em; text-align:center;">This game has no campus map uploaded.</div>';
      currentGuessAnswer = null;
      return;
    }
    currentGuessAnswer = campusModeGuess;
    mapViewer = new CampusMapViewer(el.mapPanel, {
      onPick: (frac) => { if (roundLocked) return; campusModeGuess = frac; currentGuessAnswer = frac; updateGuessButtonState(); },
    });
    mapViewer.loadImage(game.campusMap.dataUrl, game.campusMap.width, game.campusMap.height).then(() => {
      if (campusModeGuess) mapViewer.setGuess(campusModeGuess);
    });
  }
  if (mapViewer) mapViewer.setLocked(roundLocked);
}

// Both buttons are neutral -- neither label nor styling ever hints at which
// map type holds the correct answer. Only which one is CURRENTLY SELECTED
// is shown (solid vs outline).
function updateAnswerModeToggleUI() {
  el.modeCampusBtn.classList.toggle('btn-outline', answerMode !== 'campus');
  el.modeWorldBtn.classList.toggle('btn-outline', answerMode !== 'world');
  el.modeCampusBtn.disabled = roundLocked;
  el.modeWorldBtn.disabled = roundLocked;
  // Quick-nav shortcuts only make sense on the World Map, and only change
  // the viewport (never a guess pin) -- see navIsraelBtn/navTelAvivBtn.
  el.worldQuickNav.classList.toggle('hidden', answerMode !== 'world');
}

function switchAnswerMode(mode) {
  if (roundLocked || answerMode === mode) return;
  answerMode = mode;
  updateAnswerModeToggleUI();
  mountMapForRound();
  updateGuessButtonState();
}

el.modeCampusBtn.addEventListener('click', () => switchAnswerMode('campus'));
el.modeWorldBtn.addEventListener('click', () => switchAnswerMode('world'));

// Quick-nav viewport shortcuts: these only ever call Leaflet's setView --
// they never touch a guess marker, the actual-answer marker, or the date
// controls, and manual zoom/pan stays fully available afterward.
el.navIsraelBtn.addEventListener('click', () => {
  if (mapViewer && mapViewer.setView) mapViewer.setView(31.5, 35.0, 8);
});
el.navTelAvivBtn.addEventListener('click', () => {
  if (mapViewer && mapViewer.setView) mapViewer.setView(32.08, 34.82, 12);
});

function loadRound(i) {
  const round = game.rounds[i];
  roundLocked = false;
  currentGuessAnswer = null;
  yearChosen = false;
  guessYearValue = null;
  monthChosen = false;
  guessMonthValue = null;
  // Every round starts on the World Map, regardless of which map type this
  // round's correct answer happens to be set on -- that stays hidden until
  // the reveal, after Guess! is clicked.
  answerMode = 'world';
  campusModeGuess = null;
  worldModeGuess = null;
  updateAnswerModeToggleUI();
  el.revealMapTypeNote.textContent = '';
  el.revealPenaltyNote.classList.add('hidden');
  el.revealPenaltyNote.textContent = '';
  // Skip is available for the whole guessing phase and hides once a guess
  // is actually submitted (see the guessBtn handler) -- show it fresh here
  // for every newly loaded round.
  el.skipBtn.classList.remove('hidden');
  el.skipBtn.disabled = false;

  el.roundPill.textContent = `Round ${i + 1} of ${game.rounds.length}`;
  el.scorePill.textContent = `Score: ${totalScore}`;
  el.roundPhoto.src = round.photo.dataUrl;
  el.roundPhoto.alt = 'Mystery photo';

  el.actualLegend.classList.add('hidden');
  el.revealPanel.classList.add('hidden');
  el.revealCaption.classList.add('hidden');
  // Clear previous round's reveal content from the DOM entirely (not just
  // hidden via CSS) so nothing about this round's answer is present before
  // the player actually guesses.
  el.revealPlaceName.textContent = '';
  el.statGuessDate.textContent = '';
  el.statYear.textContent = '';
  el.statYearErr.textContent = '';
  el.statDist.textContent = '';
  el.statLocScore.textContent = '';
  el.statTimeScore.textContent = '';
  el.statPoints.textContent = '';
  el.revealCaption.textContent = '';
  el.statGuessDateBox.classList.add('hidden');

  if (isMonthMode()) {
    el.yearOnlyControls.classList.add('hidden');
    el.monthYearControls.classList.remove('hidden');
    const maxIdx = maxMonthIndex(game.yearRange);
    el.monthSlider.min = 0;
    el.monthSlider.max = maxIdx;
    el.monthSlider.step = 1;
    el.monthSlider.value = Math.round(maxIdx / 2);
    el.monthSlider.disabled = false;
    el.monthSelect.value = '';
    el.monthSelect.disabled = false;
    el.monthYearNumber.min = game.yearRange.min;
    el.monthYearNumber.max = game.yearRange.max;
    el.monthYearNumber.value = '';
    el.monthYearNumber.disabled = false;
    el.monthYearError.classList.add('hidden');
    el.monthYearError.textContent = '';
  } else {
    el.yearOnlyControls.classList.remove('hidden');
    el.monthYearControls.classList.add('hidden');
    el.yearSlider.min = game.yearRange.min;
    el.yearSlider.max = game.yearRange.max;
    el.yearSlider.step = 1;
    el.yearSlider.value = Math.round((game.yearRange.min + game.yearRange.max) / 2);
    el.yearSlider.disabled = false;
    el.yearNumber.min = game.yearRange.min;
    el.yearNumber.max = game.yearRange.max;
    el.yearNumber.value = '';
    el.yearNumber.disabled = false;
    el.yearOnlyError.classList.add('hidden');
    el.yearOnlyError.textContent = '';
  }

  mountMapForRound();
  updateGuessButtonState();
}

function updateGuessButtonState() {
  el.guessBtn.disabled = roundLocked || currentGuessAnswer == null || !dateChosen();
}

// ---- Year-only mode controls ----
// The number input is intentionally NOT clamped/rewritten on every
// keystroke -- that would make it impossible to type a full year at all
// (e.g. typing "2" would immediately become "2014"). A value is only
// accepted once it's a complete, in-range four-digit year; anything else
// (blank, "2", "20", "202", or out-of-range once complete) just leaves
// yearChosen false -- so the slider/Guess button go back to "not chosen"
// without ever touching what the player actually typed. A validation
// message only appears on blur/Enter, and only for non-empty input that
// still isn't a valid complete year.
el.yearSlider.addEventListener('input', () => {
  if (roundLocked) return;
  yearChosen = true;
  guessYearValue = parseInt(el.yearSlider.value, 10);
  el.yearNumber.value = guessYearValue;
  el.yearOnlyError.classList.add('hidden');
  updateGuessButtonState();
});
el.yearNumber.addEventListener('input', () => {
  if (roundLocked) return;
  const raw = el.yearNumber.value;
  if (isCompleteValidYear(raw, game.yearRange.min, game.yearRange.max)) {
    yearChosen = true;
    guessYearValue = parseInt(raw, 10);
    el.yearSlider.value = guessYearValue;
    el.yearOnlyError.classList.add('hidden');
  } else {
    yearChosen = false;
    guessYearValue = null;
    // Don't show the error mid-typing -- only on blur/Enter (below).
    el.yearOnlyError.classList.add('hidden');
  }
  updateGuessButtonState();
});
function validateYearOnlyOnCommit() {
  const raw = el.yearNumber.value.trim();
  if (raw === '') { el.yearOnlyError.classList.add('hidden'); return; }
  if (isCompleteValidYear(raw, game.yearRange.min, game.yearRange.max)) {
    el.yearOnlyError.classList.add('hidden');
  } else {
    el.yearOnlyError.textContent = `Enter a complete year between ${game.yearRange.min} and ${game.yearRange.max}.`;
    el.yearOnlyError.classList.remove('hidden');
  }
}
el.yearNumber.addEventListener('blur', () => { if (!roundLocked) validateYearOnlyOnCommit(); });
el.yearNumber.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !roundLocked) validateYearOnlyOnCommit(); });

// ---- Month + year mode controls ----
// The slider is a single continuous index (0 = January of yearRange.min)
// so each step is exactly one month; it's kept in sync with the month
// select + year number in both directions.
function syncDateControlsFromSlider() {
  const idx = parseInt(el.monthSlider.value, 10);
  const { month, year } = monthIndexToDate(idx, game.yearRange.min);
  guessMonthValue = month;
  guessYearValue = year;
  monthChosen = true;
  yearChosen = true;
  el.monthSelect.value = String(month);
  el.monthYearNumber.value = year;
  el.monthYearError.classList.add('hidden');
  updateGuessButtonState();
}
el.monthSlider.addEventListener('input', () => { if (roundLocked) return; syncDateControlsFromSlider(); });

// Same non-clamping approach as the year-only input above, plus: a
// previously-valid year is never allowed to keep Guess enabled once the
// field no longer shows a complete valid year (e.g. the player selects-all
// and starts retyping) -- yearChosen/guessYearValue are reset immediately.
function syncDateControlsFromInputs() {
  const m = parseInt(el.monthSelect.value, 10);
  const monthOk = Number.isFinite(m) && m >= 1 && m <= 12;
  monthChosen = monthOk;
  guessMonthValue = monthOk ? m : null;

  const raw = el.monthYearNumber.value;
  if (isCompleteValidYear(raw, game.yearRange.min, game.yearRange.max)) {
    yearChosen = true;
    guessYearValue = parseInt(raw, 10);
    el.monthYearError.classList.add('hidden');
  } else {
    yearChosen = false;
    guessYearValue = null;
    el.monthYearError.classList.add('hidden'); // only shown on blur/Enter, not mid-typing
  }

  if (monthChosen && yearChosen) {
    const idx = dateToMonthIndex(guessMonthValue, guessYearValue, game.yearRange.min);
    el.monthSlider.value = clamp(idx, 0, maxMonthIndex(game.yearRange));
  }
  updateGuessButtonState();
}
function validateMonthYearOnCommit() {
  const raw = el.monthYearNumber.value.trim();
  if (raw === '') { el.monthYearError.classList.add('hidden'); return; }
  if (isCompleteValidYear(raw, game.yearRange.min, game.yearRange.max)) {
    el.monthYearError.classList.add('hidden');
  } else {
    el.monthYearError.textContent = `Enter a complete year between ${game.yearRange.min} and ${game.yearRange.max}.`;
    el.monthYearError.classList.remove('hidden');
  }
}
el.monthSelect.addEventListener('change', () => { if (roundLocked) return; syncDateControlsFromInputs(); });
el.monthYearNumber.addEventListener('input', () => { if (roundLocked) return; syncDateControlsFromInputs(); });
el.monthYearNumber.addEventListener('blur', () => { if (!roundLocked) validateMonthYearOnCommit(); });
el.monthYearNumber.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !roundLocked) validateMonthYearOnCommit(); });

function formatDistanceStat(effectiveMode, result) {
  if (effectiveMode === 'world') {
    el.statDistLabel.textContent = 'Distance off';
    const km = result.distanceKm;
    return (km < 10 ? km.toFixed(1) : Math.round(km).toLocaleString()) + ' km';
  }
  if (result.realWorldDistance != null) {
    el.statDistLabel.textContent = 'Distance off (approx.)';
    const m = result.realWorldDistance;
    return (m < 10 ? m.toFixed(1) : Math.round(m).toLocaleString()) + ' m';
  }
  el.statDistLabel.textContent = 'Map distance off';
  return (result.errorFraction * 100).toFixed(1) + '% of map';
}

function mapTypeLabel(type) { return type === 'world' ? '🌍 World Map' : '🏫 Campus Map'; }

el.guessBtn.addEventListener('click', () => {
  if (el.guessBtn.disabled) return;
  const round = game.rounds[roundIndex];
  const usedMode = answerMode; // lock in the map the player had selected AT submission time
  roundLocked = true;
  if (mapViewer) mapViewer.setLocked(true);
  el.yearSlider.disabled = true;
  el.yearNumber.disabled = true;
  el.monthSelect.disabled = true;
  el.monthYearNumber.disabled = true;
  el.monthSlider.disabled = true;
  el.guessBtn.disabled = true;
  el.skipBtn.classList.add('hidden'); // Skip is only for the pre-guess phase
  updateAnswerModeToggleUI(); // also disables the mode buttons now that roundLocked is true

  const monthMode = isMonthMode();
  const dateResult = monthMode
    ? scoreDate(guessMonthValue, guessYearValue, round.month, round.year, game.scoring.dateMaxErrorMonths)
    : scoreYear(guessYearValue, round.year, game.scoring.yearMaxErrorYears);
  const datePoints = monthMode ? dateResult.dateScore : dateResult.yearScore;

  // Four cases, matching the correct answer's map type against the one the
  // player actually submitted on:
  const mapsMatch = usedMode === round.mapType;
  let locResult;
  let usedFallback = false; // true for either wrong-map case
  let roundMaxPoints = 200;
  // How the reveal map should be illustrated: which viewer to show it on,
  // and what "guess"/"actual" pins to put on it. For a map-type mismatch
  // this is always a WORLD map illustration (TAU vs. the one real-world
  // point involved), regardless of which map the player answered on --
  // campus-image pixels are never treated as real coordinates.
  let revealViewerMode = usedMode;
  let revealGuessPoint = currentGuessAnswer;
  let revealActualPoint = round.answer;

  if (mapsMatch && round.mapType === 'world') {
    locResult = scoreWorldRound(currentGuessAnswer, round.answer, game.scoring.worldMaxErrorKm);
  } else if (mapsMatch && round.mapType === 'campus') {
    locResult = scoreCampusRound(
      currentGuessAnswer, round.answer,
      game.campusMap.width, game.campusMap.height,
      game.scoring.campusMaxErrorFraction,
      game.scoring.campusRealWorldDiagonalMeters,
      game.scoring.campusFullScoreToleranceMeters
    );
  } else if (round.mapType === 'campus' && usedMode === 'world') {
    // Correct answer is on the campus map, but the player submitted a
    // world-map guess: score that guess against the fixed TAU anchor.
    usedFallback = true;
    roundMaxPoints = 190;
    locResult = scoreWorldDistanceWithPenalty(
      currentGuessAnswer, game.campusWorldAnchor, game.scoring.worldMaxErrorKm, WRONG_MAP_PENALTY
    );
    revealViewerMode = 'world';
    revealGuessPoint = currentGuessAnswer;
    revealActualPoint = game.campusWorldAnchor;
  } else {
    // Correct answer is a world location, but the player submitted a
    // campus-map guess: the campus pixel the player clicked is never
    // treated as a real coordinate -- instead, score how close the ACTUAL
    // world answer is to the fixed TAU anchor (what a campus-map guess
    // represents geographically), with the same penalty.
    usedFallback = true;
    roundMaxPoints = 190;
    locResult = scoreWorldDistanceWithPenalty(
      round.answer, game.campusWorldAnchor, game.scoring.worldMaxErrorKm, WRONG_MAP_PENALTY
    );
    revealViewerMode = 'world';
    revealGuessPoint = game.campusWorldAnchor;
    revealActualPoint = round.answer;
  }

  // Illustrate the reveal on the appropriate map: matched cases keep
  // showing whichever viewer is already mounted; mismatched cases always
  // switch to the world map (re-mounting it if the player had been on the
  // campus map) to show TAU against the one real-world point involved.
  if (revealViewerMode !== usedMode) {
    teardownMapViewer();
    el.mapPanel.innerHTML = '';
    mapViewer = new WorldMapViewer(el.mapPanel, {});
    mapViewer.setLocked(true);
  }
  if (mapViewer) {
    if (revealViewerMode === 'world') mapViewer.setGuess(revealGuessPoint);
    mapViewer.showActual(revealActualPoint);
    el.actualLegend.classList.remove('hidden');
  }

  el.revealMapTypeNote.textContent = `Correct map type: ${mapTypeLabel(round.mapType)}`;
  if (usedFallback) {
    el.revealPenaltyNote.textContent = round.mapType === 'campus'
      ? '🌍 You answered on the World Map, but this round’s correct answer was on the Campus Map -- scored against Tel Aviv University’s general location. −10 points; maximum 90/100.'
      : '🏫 You answered on the Campus Map, but this round’s correct answer was a world location -- a campus-map guess is scored as "near Tel Aviv University" against the actual spot. −10 points; maximum 90/100.';
    el.revealPenaltyNote.classList.remove('hidden');
  } else {
    el.revealPenaltyNote.classList.add('hidden');
  }

  const roundPoints = locResult.locationScore + datePoints;
  totalScore += roundPoints;
  el.scorePill.textContent = `Score: ${totalScore}`;

  el.revealPlaceName.textContent = round.placeName && round.placeName.trim() ? round.placeName : 'Revealed!';

  let guessDateLabel, actualDateLabel;
  if (monthMode) {
    guessDateLabel = formatMonthYear(guessMonthValue, guessYearValue);
    actualDateLabel = formatMonthYear(round.month, round.year);
    el.statGuessDate.textContent = guessDateLabel;
    el.statGuessDateBox.classList.remove('hidden');
    el.statYearLabel.textContent = 'Actual date';
    el.statYear.textContent = actualDateLabel;
    el.statYearErrLabel.textContent = 'Date off by';
    const err = dateResult.monthError;
    // Only append the years+months breakdown when it says something the
    // plain month count doesn't already say (i.e. a year or more) --
    // otherwise "4 months (4 mos)" is just the same number twice.
    el.statYearErr.textContent = (err + (err === 1 ? ' month' : ' months')) +
      (err >= 12 ? ` (${monthsAsYearsAndMonths(err)})` : '');
  } else {
    guessDateLabel = String(guessYearValue);
    actualDateLabel = String(round.year);
    el.statGuessDateBox.classList.add('hidden');
    el.statYearLabel.textContent = 'Actual year';
    el.statYear.textContent = round.year;
    el.statYearErrLabel.textContent = 'Year off by';
    el.statYearErr.textContent = dateResult.yearError + (dateResult.yearError === 1 ? ' yr' : ' yrs');
  }

  // Location score is always shown out of 100 -- a wrong-map guess's
  // 10-point penalty is already baked into locResult.locationScore (see
  // scoreWorldDistanceWithPenalty in scoring.js), so a perfect fallback
  // guess reads "90 / 100" here rather than getting a different
  // denominator or having the penalty subtracted again. revealPenaltyNote
  // (above) explains the 90/100 ceiling; roundMaxPoints (190 for a
  // mismatched round) only affects the combined Round total, not this box.
  // Either wrong-map case is always a km-based world distance (to TAU),
  // regardless of which map the player happened to submit on.
  el.statDist.textContent = formatDistanceStat(usedFallback ? 'world' : usedMode, locResult);
  el.statLocScore.textContent = locResult.locationScore + ' / 100';
  el.statTimeScore.textContent = datePoints + ' / 100';
  el.statPoints.textContent = roundPoints + ' / ' + roundMaxPoints;
  if (round.caption && round.caption.trim()) {
    el.revealCaption.textContent = round.caption;
    el.revealCaption.classList.remove('hidden');
  }
  el.revealPanel.classList.remove('hidden');

  recap.push({
    idx: roundIndex,
    placeName: round.placeName && round.placeName.trim() ? round.placeName : `Round ${roundIndex + 1}`,
    guessDateLabel,
    actualDateLabel,
    locationScore: locResult.locationScore,
    timeScore: datePoints,
    points: roundPoints,
    maxPoints: roundMaxPoints,
    usedFallback,
  });
});

// Move past the current round (because it was answered or skipped) to the
// next one, or to the final screen if that was the last round.
function advanceToNextRoundOrFinish() {
  if (roundIndex + 1 < game.rounds.length) {
    roundIndex++;
    loadRound(roundIndex);
  } else {
    showFinalScreen();
  }
}

el.nextRoundBtn.addEventListener('click', advanceToNextRoundOrFinish);

el.skipBtn.addEventListener('click', () => {
  if (roundLocked) return; // Skip is hidden once locked, but guard anyway
  skippedIndices.push(roundIndex);
  advanceToNextRoundOrFinish();
});

el.endGameBtn.addEventListener('click', () => {
  if (!game) return;
  const ok = confirm('End the game now and show the final results? This can\'t be undone -- any round still in progress (no guess submitted yet) will count as unplayed.');
  if (!ok) return;
  showFinalScreen();
});

function showFinalScreen() {
  teardownMapViewer();
  el.playHeader.classList.add('hidden');
  el.roundScreen.classList.add('hidden');
  el.finalScreen.classList.remove('hidden');

  // Skipped and never-reached ("unplayed") rounds must not affect the
  // score or its denominator -- only rounds with a submitted guess (i.e.
  // present in `recap`; see the guessBtn handler) count. `recap` entries
  // are pushed in play order, which is always ascending by original round
  // index, so no re-sort is needed to keep recap rows in that order.
  const totalRounds = game.rounds.length;
  const answeredCount = recap.length;
  const skippedCount = skippedIndices.length;
  const unplayedCount = Math.max(0, totalRounds - answeredCount - skippedCount);

  if (answeredCount === 0) {
    el.finalScoreVal.textContent = '0';
    el.finalScoreLine.classList.add('hidden');
    el.finalNoAnswersNote.classList.remove('hidden');
    el.recapTableWrap.classList.add('hidden');
  } else {
    el.finalScoreVal.textContent = totalScore;
    el.finalMaxVal.textContent = answeredCount * 200;
    el.finalScoreLine.classList.remove('hidden');
    el.finalNoAnswersNote.classList.add('hidden');
    el.recapTableWrap.classList.remove('hidden');
  }

  el.finalRoundBreakdown.textContent =
    `${answeredCount} answered, ${skippedCount} skipped, ${unplayedCount} unplayed ` +
    `(of ${totalRounds} round${totalRounds === 1 ? '' : 's'})`;

  el.recapBody.innerHTML = recap.map((r) => `
    <tr>
      <td>${r.idx + 1}</td>
      <td>${escapeHtml(r.placeName)}</td>
      <td>${escapeHtml(r.guessDateLabel)} / ${escapeHtml(r.actualDateLabel)}</td>
      <td>${r.locationScore} / 100${r.usedFallback ? ' 🌍' : ''}</td>
      <td>${r.timeScore} / 100</td>
      <td>${r.points} / ${r.maxPoints}</td>
    </tr>`).join('');
}

el.replayBtn.addEventListener('click', () => {
  el.finalScreen.classList.add('hidden');
  el.playHeader.classList.remove('hidden');
  el.roundScreen.classList.remove('hidden');
  roundIndex = 0;
  totalScore = 0;
  recap = [];
  skippedIndices = [];
  loadRound(0);
});

el.backToWelcomeBtn.addEventListener('click', () => {
  teardownMapViewer();
  el.finalScreen.classList.add('hidden');
  el.playHeader.classList.add('hidden');
  el.roundScreen.classList.add('hidden');
  el.welcomeScreen.classList.remove('hidden');
});

// Debug-only accessors (not used by the app itself) so dev tools / test
// scripts can inspect in-progress state without changing how these
// variables are declared/scoped for the app's own logic.
window.__debug = { getGame: () => game, getMapViewer: () => mapViewer };
