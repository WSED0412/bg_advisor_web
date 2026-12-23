// "Report a problem": a GitHub issue with the details that help find the cause filled in. The
// player reads and edits it on GitHub before sending it. No player names, log path or game id.

import { t, card } from './i18n.js';
import { esc } from './report.js';
import { anonymizeAll, downloadBlob } from './share.js';
import { shareableLog } from './logshare.js';

export const ISSUES_URL = 'https://github.com/WSED0412/bg_advisor_web/issues';

/** Address of a new issue about this report (and round), or about the page in general.
 * attach: with a line saying where to drop the downloaded file. */
export function issueUrl(res = null, round = null, attach = false) {
  const lines = [t('fb.what'), '', '', ...(attach ? [t('fb.dropHere'), '', ''] : [])];
  let title = '';
  if (res) {
    title = round === null ? t('fb.titleGame', { hero: card(res.hero) }) : t('fb.titleRound', { hero: card(res.hero), round });
    lines.push('---', t('fb.build', { build: res.build ?? '?' }), t('fb.hero', { hero: card(res.hero), id: res.hero || '?' }));
    if (round !== null) lines.push(t('fb.round', { round }));
    lines.push(t('fb.precision', { precision: res.precision || '?' }));
  }
  return `${ISSUES_URL}/new?${new URLSearchParams({ title, body: lines.join('\n') })}`;
}

/**
 * The dialog of a report's "Report a problem" links: optionally download a file without player
 * names first, to drop into the issue (a page cannot attach it by itself). getLog(res) gives the
 * log's files ([{text, source}]), or is null when there is no way to read them (no Bridge).
 */
export function openFeedback(res, round, getLog) {
  const dlg = document.createElement('dialog');
  dlg.className = 'card fb';
  const why = res.imported ? 'fb.log.imported' : getLog ? '' : 'fb.log.noBridge';
  const option = (value, disabled = '') => `<label class="fbopt${disabled ? ' mute' : ''}"><input type="radio" name="fb" value="${value}"`
    + `${value === 'none' ? ' checked' : ''}${disabled ? ' disabled' : ''}><span><b>${esc(t(`fb.opt.${value}`))}</b><br>`
    + `<span class="small mute">${esc(t(disabled || `fb.opt.${value}.sub`))}</span></span></label>`;
  dlg.innerHTML = `<h2>${esc(t('fb.link'))}</h2>${option('none')}${option('report')}${option('log', why)}`
    + `<div class="fbnext"></div><p class="note">${esc(t('fb.hint'))}</p>`
    + `<div class="actions"><button type="button" class="ghost" data-fb="close">${esc(t('fb.close'))}</button></div>`;
  const next = dlg.querySelector('.fbnext');
  const choice = () => dlg.querySelector('input[name=fb]:checked').value;
  const go = attach => `<div class="actions"><a class="btn" data-fb="go" href="${esc(issueUrl(res, round, attach))}" target="_blank" rel="noopener">${esc(t('fb.open'))}</a></div>`;
  const show = () => {
    next.innerHTML = choice() === 'none' ? go(false)
      : `<p class="warn">${esc(t('fb.public'))}</p><div class="actions"><button type="button" data-fb="make">${esc(t('fb.download'))}</button></div>`;
  };
  const make = async () => {
    const kind = choice();
    const inputs = [...dlg.querySelectorAll('input[name=fb]:not(:disabled)')];
    for (const i of inputs) i.disabled = true;  // one file at a time
    next.innerHTML = `<p>${esc(t('fb.working'))}</p>`;
    try {
      let name, blob;
      if (kind === 'report') {
        name = `bg_advisor_${res.key}.json`;
        blob = new Blob([JSON.stringify({ app: 'bg_advisor_web', kind: 'reports', version: 1, reports: [anonymizeAll(res)] })],
                        { type: 'application/json' });
      } else {
        const text = shareableLog(res.key, await getLog(res));
        if (text === null) throw new Error(t('fb.log.missing'));
        name = `Power_${res.key}.log.gz`;
        blob = await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).blob();
      }
      downloadBlob(blob, name);
      next.innerHTML = `<p>${esc(t('fb.done', { name, mb: (blob.size / 1e6).toFixed(1) }))}</p>${go(true)}`;
    } catch (e) {
      next.innerHTML = `<p class="warn err">${esc(t('fb.failed', { msg: (e && e.message) || String(e) }))}</p>${go(false)}`;
    }
    for (const i of inputs) i.disabled = false;
  };
  dlg.addEventListener('change', show);
  dlg.addEventListener('close', () => dlg.remove());
  dlg.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-fb]');
    if (!b) return;
    if (b.dataset.fb === 'make') make();
    else setTimeout(() => dlg.close(), 0);  // after the link has opened
  });
  show();
  document.body.appendChild(dlg);
  dlg.showModal();
}
