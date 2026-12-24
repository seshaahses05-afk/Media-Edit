// Help › Environment test: the report from the app process, grouped, each line Pass / Warning / Fail / Info,
// with a summary, Run again and Copy report (for sending to support). It only looks; nothing goes online.
import { api } from '../../api.js';
import { openModal, showTop, toast } from '../../components/modal.js';
import { fill, h } from '../../lib/dom.js';
import type { EnvRow } from '../../../shared/types.js';
import { APP_NAME } from '../../../shared/brand.js';

const MARK: Record<EnvRow['status'], [string, string]> = { ok: ['✓', 'Pass'], warn: ['!', 'Warning'], fail: ['✕', 'Fail'], info: ['i', 'Info'] };

export function openEnvTest(): void {
  const body = h('div', { class: 'env' });
  let rows: EnvRow[] = [];
  const run = async () => {
    fill(body, h('div', { class: 'env-wait muted' }, 'Checking this PC…'));
    rows = await api.envTest().catch(() => []);
    if (!rows.length) { fill(body, h('p', null, 'The test could not run.')); return; }
    const n = (s: EnvRow['status']) => rows.filter((r) => r.status === s).length;
    const groups = [...new Set(rows.map((r) => r.group))];
    fill(body,
      h('div', { class: `env-sum ${n('fail') ? 'fail' : n('warn') ? 'warn' : 'ok'}` },
        h('b', null, n('fail') ? `${n('fail')} problem${n('fail') === 1 ? '' : 's'} to fix` : n('warn') ? 'Ready, with notes' : 'Everything is ready'),
        h('span', { class: 'muted' }, ` · ${n('ok')} pass · ${n('warn')} warning${n('warn') === 1 ? '' : 's'} · ${n('fail')} fail`)),
      groups.map((g) => h('section', { class: 'env-group' }, h('div', { class: 'section-label' }, g),
        rows.filter((r) => r.group === g).map((r) => h('div', { class: `env-row ${r.status}` },
          h('span', { class: 'env-mark', title: MARK[r.status][1], 'aria-label': MARK[r.status][1] }, MARK[r.status][0]),
          h('span', { class: 'env-label' }, r.label),
          h('span', { class: 'env-value', title: r.value }, r.value))))));
    showTop(body);
  };
  const report = () => [`${APP_NAME} — Environment test · ${new Date().toLocaleString()}`, ...rows.map((r) => `[${MARK[r.status][1]}] ${r.group} › ${r.label}: ${r.value}`)].join('\n');
  openModal('Environment test', body, (close) => [
    h('button', { class: 'btn', onClick: () => void run() }, 'Run again'),
    h('button', { class: 'btn', onClick: () => void api.copyText(report()).then(() => toast('Report copied', 1200)) }, 'Copy report'),
    h('button', { class: 'btn accent', onClick: close }, 'Close'),
  ]);
  body.closest('.modal')?.classList.add('env-modal');
  void run();
}
