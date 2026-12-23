// "Report a problem": a GitHub issue with the details that help find the cause filled in. The
// player reads and edits it on GitHub before sending it. No player names, log path or game id.

import { t, card } from './i18n.js';

export const ISSUES_URL = 'https://github.com/WSED0412/bg_advisor_web/issues';

/** Address of a new issue about this report (and round), or about the page in general. */
export function issueUrl(res = null, round = null) {
  const lines = [t('fb.what'), '', ''];
  let title = '';
  if (res) {
    title = round === null ? t('fb.titleGame', { hero: card(res.hero) }) : t('fb.titleRound', { hero: card(res.hero), round });
    lines.push('---', t('fb.build', { build: res.build ?? '?' }), t('fb.hero', { hero: card(res.hero), id: res.hero || '?' }));
    if (round !== null) lines.push(t('fb.round', { round }));
    lines.push(t('fb.precision', { precision: res.precision || '?' }));
  }
  return `${ISSUES_URL}/new?${new URLSearchParams({ title, body: lines.join('\n') })}`;
}
