// Game data model: schema, defaults, validation, and import/export helpers.
// Shared by editor.js (organizer) and player.js.
'use strict';

const GAME_SCHEMA_VERSION = 1;

// Default allowed year range for a brand-new game.
const DEFAULT_YEAR_RANGE = { min: 2014, max: 2026 };

// Tel Aviv University, Israel -- the fixed world-map coordinate that stands
// in for "the campus" whenever a round is answered on a different map type
// than its correct answer was set on (see scoring.js /
// scoreWorldDistanceWithPenalty). Used both ways: a world-map guess on a
// campus-answer round is scored against this point, and a campus-map guess
// on a world-answer round has the *actual* answer scored against this
// point instead (a campus-image click never maps to real latitude/
// longitude -- see README.md). One fixed coordinate is used for every
// round in the game, rather than a per-round value, since it's meant to
// represent "the campus as a whole", not any single building. 32.1133N,
// 34.8043E is the commonly cited coordinate for TAU's central campus (near
// Entin Square), sourced from general geographic knowledge rather than
// survey-grade GPS -- it's precise enough for a "how close to campus were
// you" fallback score.
function defaultCampusWorldAnchor() {
  return { lat: 32.1133, lng: 34.8043, label: 'Tel Aviv University, Israel' };
}

// Points subtracted from the location score whenever a round is answered
// on a different map type than its correct answer was set on.
const WRONG_MAP_PENALTY = 10;

// Default zero-point thresholds for the two date-scoring modes: half of the
// allowed year span, so a guess exactly at the midpoint of the error range
// (half the span, in either direction) scores 0 date points. For the
// default 2014-2026 range (a 12-year span) that's 6 years / 72 months.
// Kept as plain functions (not baked into defaultScoring()'s return value)
// so the Organizer Editor's "Apply default for current year range" action
// can recompute them on demand for a game's *current* yearRange without
// needing to reconstruct a whole scoring object.
function defaultYearMaxErrorYears(yearRange) {
  return Math.round((yearRange.max - yearRange.min) / 2);
}
function defaultDateMaxErrorMonths(yearRange) {
  return (yearRange.max - yearRange.min) * 12 / 2;
}

function defaultScoring(yearRange) {
  const range = yearRange || DEFAULT_YEAR_RANGE;
  return {
    // World rounds (and the world-map fallback for campus rounds):
    // location error measured in kilometers (great-circle).
    worldMaxErrorKm: 2000,
    // Campus rounds: error measured as a fraction of the uploaded map
    // image's pixel diagonal (0..1+), independent of zoom/window size.
    // 0.25 (25% of the diagonal) is calibrated for the bundled Tel Aviv
    // University campus map -- see README.md "Campus map calibration" for
    // how this was estimated. If you replace the campus map image with a
    // very different one, you may want to revisit this value.
    campusMaxErrorFraction: 0.25,
    // Estimated real-world length (in meters) of the campus map image's
    // diagonal, used only to additionally display an approximate
    // real-world distance alongside the unitless map-fraction score.
    // 1200m is an estimate for the bundled TAU map (see README.md) -- it
    // is NOT a precise survey measurement, since the map itself is a
    // stylized illustration, not a geographically accurate scan. Set to
    // null to keep campus distances unitless only.
    campusRealWorldDiagonalMeters: 1200,
    // Campus rounds: any guess within this many real-world meters of the
    // true spot scores a full 100 location points (GPS-click-level
    // imprecision shouldn't cost points); beyond it, the score falls off
    // linearly down to 0 at the zero-point distance implied by
    // campusMaxErrorFraction * campusRealWorldDiagonalMeters (see
    // scoreCampusDistanceWithTolerance in scoring.js). Only has an effect
    // when campusRealWorldDiagonalMeters is set -- without a real-world
    // scale there's no meters basis to apply it against.
    campusFullScoreToleranceMeters: 25,
    // Year-only date mode (game.dateMode === 'year', used by older game
    // files -- see below): year error measured in years. Defaults to half
    // of the allowed year range (see defaultYearMaxErrorYears above).
    yearMaxErrorYears: defaultYearMaxErrorYears(range),
    // Month+year date mode (game.dateMode === 'month'): error measured in
    // calendar months. Defaults to half of the allowed year range, in
    // months (see defaultDateMaxErrorMonths above).
    dateMaxErrorMonths: defaultDateMaxErrorMonths(range),
  };
}

// Two ways a game can ask for "when": the original year-only mode (kept so
// older exported game files keep working exactly as before), and the
// newer month+year mode. A game's dateMode is set once (new games default
// to 'month'; older imported files without this field default to 'year'
// to preserve their original behavior) and only changes via an explicit
// "Convert to Month+Year Mode" action in the Organizer Editor.
const DATE_MODE_YEAR_ONLY = 'year';
const DATE_MODE_MONTH_YEAR = 'month';

function createEmptyRound(mapType, photo) {
  return {
    id: uid(),
    mapType, // 'world' | 'campus'
    photo: photo || null, // { dataUrl, name, width, height }
    answer: null, // world: {lat,lng}  campus: {x,y} fractions 0..1
    year: null,
    month: null, // 1-12; only used/required when game.dateMode === 'month'. Never auto-filled.
    placeName: '',
    caption: '',
  };
}

/** A bare game shell with no rounds and no campus map -- the base that
 *  either gets filled in with real default content (see editor.js's
 *  bootstrapFreshGame, which fetches the bundled campus map + extracted
 *  photos) or used as-is if that fetch fails for some reason. */
function createEmptyGame() {
  return {
    schemaVersion: GAME_SCHEMA_VERSION,
    title: 'Happy Birthday!',
    message: 'Guess where and when each photo was taken. Good luck!',
    yearRange: { min: DEFAULT_YEAR_RANGE.min, max: DEFAULT_YEAR_RANGE.max },
    // New games default to month+year dates. Older imported files without
    // this field default to 'year' instead -- see validateImportedGame.
    dateMode: DATE_MODE_MONTH_YEAR,
    scoring: defaultScoring(DEFAULT_YEAR_RANGE),
    campusMap: null,
    campusWorldAnchor: defaultCampusWorldAnchor(),
    rounds: [],
  };
}

/** Used only as a last-resort fallback (e.g. this is a non-http context, or
 *  the bundled photos/map failed to load) so the editor still has *something*
 *  visible to demonstrate both map types. */
function createPlaceholderGame() {
  const worldPhoto = {
    dataUrl: placeholderPhotoDataUrl('World Map Example', '#ff8a65', '#6a5acd'),
    name: 'placeholder-world.svg',
    width: PLACEHOLDER_PHOTO_W,
    height: PLACEHOLDER_PHOTO_H,
  };
  const campusPhoto = {
    dataUrl: placeholderPhotoDataUrl('Campus Map Example', '#26a69a', '#5c6bc0'),
    name: 'placeholder-campus.svg',
    width: PLACEHOLDER_PHOTO_W,
    height: PLACEHOLDER_PHOTO_H,
  };

  const worldRound = createEmptyRound('world', worldPhoto);
  worldRound.caption = 'This is a placeholder round. Replace the photo and set the real answer in the Organizer editor.';

  const campusRound = createEmptyRound('campus', campusPhoto);
  campusRound.caption = 'This is a placeholder round. Replace the photo and set the real answer in the Organizer editor.';

  const game = createEmptyGame();
  game.campusMap = {
    dataUrl: placeholderCampusMapDataUrl(),
    name: 'placeholder-campus-map.svg',
    width: PLACEHOLDER_CAMPUS_W,
    height: PLACEHOLDER_CAMPUS_H,
  };
  game.rounds = [worldRound, campusRound];
  return game;
}

/** Is this round fully playable (has a photo, a located answer, and a valid date)?
 *  Whether the game as a whole has a campus map uploaded is checked once at
 *  the game level (see gameIssues) rather than per round, since every round
 *  -- regardless of its own correct-answer map type -- can be answered on
 *  the campus map during play. */
function roundIssues(game, round) {
  const issues = [];
  if (!round.photo || !round.photo.dataUrl) issues.push('missing photo');
  if (round.mapType === 'world') {
    if (!round.answer || typeof round.answer.lat !== 'number' || typeof round.answer.lng !== 'number') {
      issues.push('missing location');
    }
  } else if (round.mapType === 'campus') {
    if (!round.answer || typeof round.answer.x !== 'number' || typeof round.answer.y !== 'number') {
      issues.push('missing location');
    }
  } else {
    issues.push('unknown map type');
  }

  if (game.dateMode === DATE_MODE_MONTH_YEAR) {
    const hasMonth = typeof round.month === 'number' && round.month >= 1 && round.month <= 12;
    const hasYear = typeof round.year === 'number' && Number.isFinite(round.year);
    if (!hasMonth) issues.push('missing month');
    if (!hasYear) issues.push('missing year');
    if (hasMonth && hasYear && game.yearRange) {
      const idx = dateToMonthIndex(round.month, round.year, game.yearRange.min);
      const maxIdx = maxMonthIndex(game.yearRange);
      if (idx < 0 || idx > maxIdx) issues.push('date outside allowed range');
    }
  } else {
    // Original year-only behavior, unchanged, so older game files keep
    // working exactly as they always have.
    if (typeof round.year !== 'number' || !Number.isFinite(round.year)) {
      issues.push('missing year');
    } else if (game.yearRange && (round.year < game.yearRange.min || round.year > game.yearRange.max)) {
      issues.push('year outside allowed range');
    }
  }
  return issues;
}

function gameIssues(game) {
  const issues = [];
  if (!game.rounds || game.rounds.length === 0) issues.push('no rounds yet');
  // Every round can be answered on the campus map during play (even a round
  // whose own correct answer is a world location), so a campus map image is
  // required for any game with rounds -- not just games containing a
  // campus-answer round.
  if (game.rounds && game.rounds.length > 0 && (!game.campusMap || !game.campusMap.dataUrl)) {
    issues.push('no campus map uploaded -- every round can be answered on the campus map during play, so one is required');
  }
  (game.rounds || []).forEach((r, i) => {
    const ri = roundIssues(game, r);
    if (ri.length) issues.push(`Round ${i + 1}: ${ri.join(', ')}`);
  });
  return issues;
}

function isGameReadyToPlay(game) {
  return gameIssues(game).length === 0;
}

/** Validate the shape of an imported object; throws a descriptive Error if invalid. */
function validateImportedGame(obj) {
  if (!obj || typeof obj !== 'object') throw new Error('File is not a valid game (not a JSON object).');
  if (obj.schemaVersion == null) throw new Error('File is missing a schemaVersion -- it may not be a When? Birthday Edition game file.');
  if (obj.schemaVersion > GAME_SCHEMA_VERSION) {
    throw new Error('This game file was created by a newer version of the app (schema v' + obj.schemaVersion + '). Please update the app.');
  }
  if (!Array.isArray(obj.rounds)) throw new Error('File is missing its rounds list.');
  obj.rounds.forEach((r, i) => {
    if (!r || typeof r !== 'object') throw new Error(`Round ${i + 1} is malformed.`);
    if (r.mapType !== 'world' && r.mapType !== 'campus') {
      throw new Error(`Round ${i + 1} has an unknown map type "${r.mapType}".`);
    }
  });
  if (!obj.yearRange) obj.yearRange = { min: DEFAULT_YEAR_RANGE.min, max: DEFAULT_YEAR_RANGE.max };
  if (!obj.scoring) obj.scoring = defaultScoring(obj.yearRange);
  // Older exported files predate the month+year date scoring, or predate
  // this threshold's existence entirely -- give them the calculated
  // default *for this file's own year range* so it's available/sane if the
  // game is later converted, without touching a threshold that's already
  // explicitly set (even to an old default value) -- see "Apply default
  // for current year range" in the Organizer Editor for the explicit,
  // organizer-triggered way to update an existing value instead.
  if (typeof obj.scoring.dateMaxErrorMonths !== 'number') obj.scoring.dateMaxErrorMonths = defaultDateMaxErrorMonths(obj.yearRange);
  if (typeof obj.scoring.yearMaxErrorYears !== 'number') obj.scoring.yearMaxErrorYears = defaultYearMaxErrorYears(obj.yearRange);
  // Older exported files predate the campus full-score tolerance -- give
  // them the same 25m default so existing imported games benefit from it
  // immediately, without needing to be recreated or manually edited.
  if (typeof obj.scoring.campusFullScoreToleranceMeters !== 'number') obj.scoring.campusFullScoreToleranceMeters = 25;
  // Older exported files predate month+year dates entirely (no dateMode
  // field at all) -- default THOSE to 'year' so they keep behaving exactly
  // as they always have (year-only, no month required) unless the
  // organizer explicitly converts them in the editor. A file that already
  // has an explicit dateMode (from this version or later) keeps whatever
  // it says, whether that's 'year' (an older file that just hasn't been
  // converted yet) or 'month'.
  if (obj.dateMode !== DATE_MODE_MONTH_YEAR && obj.dateMode !== DATE_MODE_YEAR_ONLY) {
    obj.dateMode = DATE_MODE_YEAR_ONLY;
  }
  // Older exported files predate the campus world-map fallback feature --
  // give them the same fixed anchor so it becomes available without
  // disturbing anything they already set.
  if (!obj.campusWorldAnchor || typeof obj.campusWorldAnchor.lat !== 'number' || typeof obj.campusWorldAnchor.lng !== 'number') {
    obj.campusWorldAnchor = defaultCampusWorldAnchor();
  }
  // Backfill ids / defaults for forward-compatible tolerance of hand-edited files.
  obj.rounds.forEach((r) => {
    if (!r.id) r.id = uid();
    if (typeof r.placeName !== 'string') r.placeName = '';
    if (typeof r.caption !== 'string') r.caption = '';
    if (r.year === undefined) r.year = null;
    if (r.answer === undefined) r.answer = null;
    // Never silently assign a month to an existing answer that doesn't
    // have one -- missing stays missing (and will be flagged by
    // roundIssues once/if the game is in month+year mode).
    if (typeof r.month !== 'number' || r.month < 1 || r.month > 12) r.month = null;
  });
  return obj;
}

/** Explicit, organizer-triggered action (the Organizer Editor's "Apply
 *  default for current year range" button): recompute both time-scoring
 *  thresholds from the game's *current* yearRange and overwrite whatever
 *  is there now, including a deliberately customized value. Only ever
 *  called in direct response to that button, never automatically on
 *  import/load -- see validateImportedGame's comment above. */
function applyDefaultTimeScoringThresholds(game) {
  game.scoring.yearMaxErrorYears = defaultYearMaxErrorYears(game.yearRange);
  game.scoring.dateMaxErrorMonths = defaultDateMaxErrorMonths(game.yearRange);
}

function cloneGame(game) {
  return JSON.parse(JSON.stringify(game));
}
