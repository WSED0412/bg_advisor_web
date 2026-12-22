// Trends over the player's latest games: what costs the most health, whether positioning is
// getting better, and luck. Computed from the stored reports; nothing is simulated again.

import { losses } from './losses.js';

export const MIN_GAMES = 5;
const MAX_GAMES = 20, HALF = 10;

/** One cause per lost combat: 'weak' is split into being behind the leveling pace and, on pace,
 * the stage of the game. */
function causeOf(x) {
  if (x.cause !== 'weak') return x.cause;
  if (x.behind) return 'tempo';
  return x.round <= 5 ? 'weak_early' : x.round <= 9 ? 'weak_mid' : 'weak_late';
}

/** Finished games of the player's own. A report moved here from the player's other computer is
 * marked imported too: it counts when its name is the one on the games reviewed here. */
function ownGames(games) {
  const mine = new Set(games.filter(g => !g.imported && g.player).map(g => g.player));
  return games.filter(g => g.complete !== false && Array.isArray(g.rounds) && (!g.imported || mine.has(g.player)));
}

/** Average positioning score over all scored rounds of these games, or null. */
function positioningOf(games) {
  let sum = 0, n = 0;
  for (const { summary: s } of games) {
    if (!s || !Number.isFinite(s.positioning_avg) || !(s.positioning_n > 0)) continue;
    sum += s.positioning_avg * s.positioning_n;
    n += s.positioning_n;
  }
  return n ? Math.round(sum / n) : null;
}

/**
 * {games, damage, causes: [{cause, damage, fights}], top, positioning, luck}, or null with fewer
 * than MIN_GAMES games. causes: most damage first, 'unknown' (not simulated) last; top: the first
 * known one; positioning.before is null with fewer than MIN_GAMES earlier games.
 */
export function trends(all) {
  const games = ownGames(all).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)).slice(0, MAX_GAMES);
  if (games.length < MIN_GAMES) return null;
  const by = new Map();
  for (const g of games) {
    for (const x of losses(g)) {
      if (!(x.damage > 0)) continue;
      const cause = causeOf(x);
      const c = by.get(cause) || { cause, damage: 0, fights: 0 };
      c.damage += x.damage;
      c.fights += 1;
      by.set(cause, c);
    }
  }
  const causes = [...by.values()].sort((a, b) => (a.cause === 'unknown') - (b.cause === 'unknown') || b.damage - a.damage);
  const latest = games.slice(0, HALF), earlier = games.slice(HALF);
  const now = positioningOf(latest);
  const lucky = games.map(g => g.luck && g.luck.combat)
    .filter(c => c && Number.isFinite(c.expected_wins) && Number.isFinite(c.wins));
  return {
    games: games.length,
    damage: causes.reduce((a, c) => a + c.damage, 0),
    causes,
    top: causes.length && causes[0].cause !== 'unknown' ? causes[0].cause : null,
    positioning: now === null ? null : { now, before: earlier.length >= MIN_GAMES ? positioningOf(earlier) : null,
                                         nowGames: latest.length, beforeGames: earlier.length },
    luck: lucky.length ? { expected: lucky.reduce((a, c) => a + c.expected_wins, 0),
                           wins: lucky.reduce((a, c) => a + c.wins, 0) } : null,
  };
}
