// Scoring formulas, shared by the player and the organizer's own reference.
//
// Both location scoring and year scoring use the same simple, explainable
// shape: a linear fall-off from 100 points at zero error down to 0 points
// at a configurable "max error" scale. See README.md for the exact formulas.
'use strict';

const EARTH_RADIUS_KM = 6371;

function haversineKm(lat1, lng1, lat2, lng2) {
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_KM * c;
}

/** Linear fall-off: 100 pts at error=0, 0 pts at error>=maxError. */
function linearScore(error, maxError) {
  if (!(maxError > 0)) return 0;
  const ratio = error / maxError;
  return Math.round(clamp(100 * (1 - ratio), 0, 100));
}

function scoreWorldRound(guessLatLng, actualLatLng, maxErrorKm) {
  const distanceKm = haversineKm(
    guessLatLng.lat, guessLatLng.lng,
    actualLatLng.lat, actualLatLng.lng
  );
  return { distanceKm, locationScore: linearScore(distanceKm, maxErrorKm) };
}

/**
 * Campus error is measured relative to the *original uploaded map image's*
 * pixel diagonal, using normalized (0..1) coordinates that are independent
 * of the viewer's current zoom/pan/window size. errorFraction is the guess
 * distance divided by the full image diagonal (so 1.0 = guess is a full
 * diagonal away from the true point).
 *
 * When the game has a real-world diagonal set (so distance can be expressed
 * in meters) and a full-score tolerance, scoring uses
 * scoreCampusDistanceWithTolerance below instead of the plain linear
 * fall-off, so a near-exact guess isn't docked points for GPS-click-level
 * imprecision. Without a real-world diagonal there's no meters basis to
 * apply a meters tolerance against, so this falls back to the plain
 * fraction-based linear score, unchanged from before this feature existed.
 */
function scoreCampusRound(guessFrac, actualFrac, mapWidthPx, mapHeightPx, maxErrorFraction, realWorldDiagonal, fullScoreToleranceMeters) {
  const dx = (guessFrac.x - actualFrac.x) * mapWidthPx;
  const dy = (guessFrac.y - actualFrac.y) * mapHeightPx;
  const pixelDistance = Math.sqrt(dx * dx + dy * dy);
  const diagonalPx = Math.sqrt(mapWidthPx * mapWidthPx + mapHeightPx * mapHeightPx);
  const errorFraction = diagonalPx > 0 ? pixelDistance / diagonalPx : 0;
  const hasRealWorldScale = !!(realWorldDiagonal && realWorldDiagonal > 0);

  let locationScore;
  if (hasRealWorldScale && fullScoreToleranceMeters > 0) {
    const distanceMeters = errorFraction * realWorldDiagonal;
    const maxErrorMeters = maxErrorFraction * realWorldDiagonal;
    locationScore = scoreCampusDistanceWithTolerance(distanceMeters, maxErrorMeters, fullScoreToleranceMeters);
  } else {
    locationScore = linearScore(errorFraction, maxErrorFraction);
  }

  const result = { errorFraction, locationScore };
  if (hasRealWorldScale) {
    result.realWorldDistance = errorFraction * realWorldDiagonal;
  }
  return result;
}

/**
 * 100 points for any error up to and including toleranceMeters (so a
 * sub-GPS-precision click, e.g. 3.8m, doesn't cost the player points), then
 * a linear fall-off from 100 at toleranceMeters down to 0 at maxErrorMeters
 * -- the same zero-point distance campus scoring already used before this
 * tolerance existed. Defensively degrades to a hard 100/0 step if
 * maxErrorMeters isn't strictly greater than toleranceMeters (an invalid
 * configuration the Organizer Editor validates against) rather than
 * dividing by a non-positive number.
 */
function scoreCampusDistanceWithTolerance(distanceMeters, maxErrorMeters, toleranceMeters) {
  if (distanceMeters <= toleranceMeters) return 100;
  if (!(maxErrorMeters > toleranceMeters)) return 0;
  return Math.round(Math.max(0, 100 *
    (maxErrorMeters - distanceMeters) /
    (maxErrorMeters - toleranceMeters)
  ));
}

function scoreYear(guessYear, actualYear, maxErrorYears) {
  const yearError = Math.abs(guessYear - actualYear);
  return { yearError, yearScore: linearScore(yearError, maxErrorYears) };
}

/**
 * Month+year date mode scoring: error measured in whole calendar months
 * (e.g. March 2020 -> April 2021 is 13 months, not 1 year). Same linear
 * fall-off shape as everything else:
 *   monthError = abs((guessYear - actualYear) * 12 + guessMonth - actualMonth)
 *   dateScore = round(100 * max(0, 1 - monthError / maxErrorMonths))
 */
function scoreDate(guessMonth, guessYear, actualMonth, actualYear, maxErrorMonths) {
  const monthError = Math.abs((guessYear - actualYear) * 12 + (guessMonth - actualMonth));
  return { monthError, dateScore: linearScore(monthError, maxErrorMonths) };
}

/**
 * Scores a round that was answered on a DIFFERENT map type than its correct
 * answer was set on. Since a campus-image click never maps to real
 * latitude/longitude, both wrong-map directions reduce to the same
 * computation: the normal world-distance formula between two real-world
 * points, with a flat penalty subtracted from the location score afterward
 * (never below 0):
 *   - correct=campus, submitted=world: pointA = the player's world-map
 *     guess, pointB = the game's fixed campusWorldAnchor (TAU).
 *   - correct=world, submitted=campus: pointA = the round's actual world
 *     answer, pointB = campusWorldAnchor. The player's campus-image guess
 *     pixel is never used here -- any campus-map pin represents "near TAU"
 *     for scoring purposes, not a specific invented coordinate.
 * A perfect (zero-distance) result therefore scores 100 - penalty (90 with
 * the default 10-point penalty) instead of 100, and the penalty is applied
 * exactly once.
 */
function scoreWorldDistanceWithPenalty(pointA, pointB, maxErrorKm, penalty) {
  const base = scoreWorldRound(pointA, pointB, maxErrorKm);
  return {
    distanceKm: base.distanceKm,
    rawLocationScore: base.locationScore,
    locationScore: Math.max(0, base.locationScore - penalty),
    penaltyApplied: penalty,
  };
}
