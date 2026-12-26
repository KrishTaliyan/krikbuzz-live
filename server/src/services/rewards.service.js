// Levels, streaks and badges for prediction players. Everything here is worked out from the
// fan's stored, server-scored predictions, so nothing can be claimed from the browser: a badge is
// earned exactly when the stored record shows it.

// Points needed for each level (points never go down, so neither does a level).
export const LEVELS = [
  { id: 'rookie', name: 'Rookie', at: 0 },
  { id: 'club', name: 'Club player', at: 25 },
  { id: 'state', name: 'State player', at: 75 },
  { id: 'national', name: 'National player', at: 200 },
  { id: 'legend', name: 'Legend', at: 500 },
];

export function levelFor(points) {
  let index = 0;
  for (let i = 0; i < LEVELS.length; i += 1) if (points >= LEVELS[i].at) index = i;
  const level = LEVELS[index];
  const next = LEVELS[index + 1] ?? null;
  return {
    id: level.id,
    name: level.name,
    at: level.at,
    next: next ? { id: next.id, name: next.name, at: next.at, pointsToGo: next.at - points } : null,
  };
}

// Each badge: how it is earned, as a test on the record built below.
export const BADGES = [
  { id: 'off-the-mark', name: 'Off the mark', description: 'Your first scored prediction', earned: (r) => r.predictions >= 1 },
  { id: 'bullseye', name: 'Bullseye', description: 'Pick the exact runs bucket', earned: (r) => r.exact >= 1 },
  { id: 'hat-trick', name: 'Hat-trick', description: '3 scoring picks in a row', earned: (r) => r.bestStreak >= 3 },
  { id: 'maiden-reader', name: 'Maiden reader', description: 'Pick 0–5 for an over that went for 0', earned: (r) => r.calledMaiden },
  { id: 'carnage-call', name: 'Carnage call', description: 'Pick 11+ for an over that went for 11 or more', earned: (r) => r.calledCarnage },
  { id: 'wicket-whisperer', name: 'Wicket whisperer', description: 'Call "wicket" right 3 times', earned: (r) => r.wicketCallsRight >= 3 },
  { id: 'century', name: 'Century', description: 'Reach 100 points', earned: (r) => r.points >= 100 },
  { id: 'sharpshooter', name: 'Sharpshooter', description: '10 exact runs buckets', earned: (r) => r.exact >= 10 },
];

// `scored`: one fan's scored predictions, oldest first (void ones are left out: nobody can win or
// lose those). A pick "scores" when it earns any points; the streak counts scoring picks in a row.
export function buildRecord(scored) {
  const record = {
    points: 0,
    predictions: scored.length,
    exact: 0,
    close: 0,
    wicketCallsRight: 0,
    streak: 0,
    bestStreak: 0,
    calledMaiden: false,
    calledCarnage: false,
  };
  for (const prediction of scored) {
    const points = prediction.points ?? 0;
    record.points += points;
    if (prediction.market === 'wicket') {
      if (points > 0 && prediction.call === 'yes') record.wicketCallsRight += 1;
    } else {
      if (prediction.bucket === prediction.actualBucket) record.exact += 1;
      else if (points > 0) record.close += 1;
      if (prediction.bucket === '0-5' && prediction.actualRuns === 0) record.calledMaiden = true;
      if (prediction.bucket === '11+' && prediction.actualBucket === '11+') record.calledCarnage = true;
    }
    record.streak = points > 0 ? record.streak + 1 : 0;
    record.bestStreak = Math.max(record.bestStreak, record.streak);
  }

  return {
    points: record.points,
    predictions: record.predictions,
    exact: record.exact,
    close: record.close,
    streak: record.streak,
    bestStreak: record.bestStreak,
    level: levelFor(record.points),
    badges: BADGES.map(({ id, name, description, earned }) => ({ id, name, description, earned: earned(record) })),
  };
}
