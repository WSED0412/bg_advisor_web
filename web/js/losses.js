// Why a lost combat was lost, from a report's rounds (used by the review and by the trends card).

// A common leveling pace: the Tavern tier most players have reached by a round. Being below
// it is not a mistake by itself; it is pointed out only in rounds that were lost.
const PACE = [[11, 6], [9, 5], [7, 4], [5, 3], [2, 2]];
export const typicalTier = rnd => (PACE.find(([r]) => rnd >= r) || [0, 1])[1];
const eqOf = o => (o ? o.win + 0.5 * o.tie : null);

/** The lost combats, most damage first, with what the simulation says about each. */
export function losses(result) {
  const out = [];
  for (const r of result.rounds) {
    if (r.result !== 'opp') continue;
    const eq = eqOf(r.sim_outcome);
    const best = r.positioning ? eqOf(r.positioning.best_outcome) : eq;
    let cause;
    if (eq === null) cause = 'unknown';
    else if (best - eq >= 0.10) cause = 'positioning';
    else if (best < 0.30) cause = 'weak';
    else if (eq >= 0.50) cause = 'unlucky';
    else cause = 'close';
    const myTier = r.my_tier || 0;
    out.push({ round: r.round, damage: r.damage || 0, equity: eq, best_equity: best, cause,
               my_tier: myTier, opp_tier: r.opp_tier || 0, behind: !!myTier && myTier < typicalTier(r.round) });
  }
  return out.sort((a, b) => b.damage - a.damage || a.round - b.round);
}
