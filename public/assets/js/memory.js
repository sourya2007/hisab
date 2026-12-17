import { api } from './api.js';
import { t } from './i18n.js';
import {
  emptyState, esc, formatDateTime, initProtectedPage, pageHeading, setAlert, setBusy, toast,
} from './ui.js';

const main = document.getElementById('pageContent');
let session;
try {
  session = await initProtectedPage('memory');
} catch (err) {
  main.innerHTML = `<div class="card card-pad"><p class="text-error">${esc(err.message)}</p></div>`;
  throw err;
}

const state = { memory: null, busy: false, retrying: false };

const EVENT_STATUS = {
  synced: 'bg-success-container text-on-success-container',
  pending: 'bg-warning-container text-on-warning-container',
  failed: 'bg-error-container text-on-error-container',
};

function statusMeta(m) {
  if (!m.memory_enabled) return { label: 'Memory OFF', cls: 'bg-surface-container text-on-surface-variant', icon: 'toggle_off' };
  if (m.status === 'not_configured') return { label: 'Geniffy not connected', cls: 'bg-warning-container text-on-warning-container', icon: 'link_off' };
  if (m.status === 'degraded') return { label: 'Degraded — some events failed', cls: 'bg-error-container text-on-error-container', icon: 'error' };
  return { label: 'Connected', cls: 'bg-success-container text-on-success-container', icon: 'check_circle' };
}

function render() {
  const m = state.memory;
  if (!m) return;
  const meta = statusMeta(m);
  const events = m.events || [];

  main.innerHTML = `
    ${pageHeading(t('memory_title'), t('memory_sub'), `
      <a class="btn-secondary" href="/customers.html">Customer memories</a>
      <a class="btn-secondary" href="/repeat-order.html">Repeat-order demo</a>
    `)}
    <div id="memoryAlert" hidden></div>
    <section class="card card-pad flex flex-col gap-4" aria-label="Memory status">
      <div class="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
        <div class="flex items-start gap-3 min-w-0">
          <span class="w-11 h-11 rounded bg-surface-container-low flex items-center justify-center text-primary shrink-0"><span class="material-symbols-outlined text-[23px]" aria-hidden="true">neurology</span></span>
          <div class="min-w-0">
            <div class="flex flex-wrap items-center gap-2">
              <h2 class="font-headline text-headline-md text-on-surface">Space <code class="font-mono">${esc(m.space)}</code></h2>
              <span class="badge ${meta.cls}"><span class="material-symbols-outlined text-[16px]" aria-hidden="true">${meta.icon}</span>${esc(meta.label)}</span>
            </div>
            <p class="font-body text-body-md text-on-surface-variant mt-1">One Geniffy space per shop. Inside it, every customer is separated by labels <code class="font-mono">{ project: "customer_&lt;id&gt;", customer_id, record_type }</code> derived on the server.</p>
          </div>
        </div>
        <div class="flex flex-wrap gap-2 shrink-0">
          <button type="button" id="toggleMemoryBtn" class="btn-${m.memory_enabled ? 'secondary' : 'primary'}" ${state.busy ? 'disabled' : ''}>
            <span class="material-symbols-outlined text-[19px]" aria-hidden="true">${m.memory_enabled ? 'toggle_on' : 'toggle_off'}</span>
            ${esc(m.memory_enabled ? t('memory_on') : t('memory_off'))} — switch ${m.memory_enabled ? 'OFF' : 'ON'}
          </button>
          <button type="button" id="retryOutboxBtn" class="btn-secondary" ${state.retrying || !m.memory_enabled ? 'disabled' : ''}>
            <span class="material-symbols-outlined text-[19px]" aria-hidden="true">refresh</span>${state.retrying ? 'Retrying…' : 'Retry pending events'}
          </button>
        </div>
      </div>

      ${m.status === 'not_configured' ? `<div class="p-4 rounded border border-warning-container bg-warning-container/40 flex items-start gap-3">
        <span class="material-symbols-outlined text-[22px] text-terracotta shrink-0" aria-hidden="true">key_off</span>
        <div>
          <p class="font-title text-title-md text-on-surface">GENIFFY_API_KEY is not configured on the server</p>
          <p class="font-body text-body-md text-on-surface-variant mt-1">Hisab is running honestly without long-term memory. Events are queued in the outbox and will sync after the server is restarted with a valid key. Repeat-order processing will not fall back to local order history; it reports memory as unavailable instead.</p>
        </div>
      </div>` : ''}
      ${!m.memory_enabled ? `<div class="p-4 rounded border border-outline-variant bg-surface-container-low flex items-start gap-3">
        <span class="material-symbols-outlined text-[22px] text-on-surface-variant shrink-0" aria-hidden="true">toggle_off</span>
        <div>
          <p class="font-title text-title-md text-on-surface">Memory is switched OFF for this shop</p>
          <p class="font-body text-body-md text-on-surface-variant mt-1">${esc(t('memory_off_note'))} Switch memory ON to queue and sync new events.</p>
        </div>
      </div>` : ''}
      ${m.status === 'degraded' ? `<div class="p-4 rounded border border-error bg-error-container/50 flex items-start gap-3">
        <span class="material-symbols-outlined text-[22px] text-error shrink-0" aria-hidden="true">error</span>
        <div>
          <p class="font-title text-title-md text-on-surface">${m.counts.failed} memory event${m.counts.failed === 1 ? '' : 's'} failed to sync</p>
          <p class="font-body text-body-md text-on-surface-variant mt-1">Use “Retry pending events” to try again, or inspect the last error below. Orders and khata balances are always saved in SQLite even when Geniffy is unreachable.</p>
        </div>
      </div>` : ''}

      <div class="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div class="p-4 rounded bg-surface-container-low"><p class="font-body text-label-md text-on-surface-variant">Synced</p><p class="font-headline text-headline-lg amount text-success">${m.counts.synced}</p></div>
        <div class="p-4 rounded bg-surface-container-low"><p class="font-body text-label-md text-on-surface-variant">Pending</p><p class="font-headline text-headline-lg amount ${m.counts.pending > 0 ? 'text-terracotta' : ''}">${m.counts.pending}</p></div>
        <div class="p-4 rounded bg-surface-container-low"><p class="font-body text-label-md text-on-surface-variant">Failed</p><p class="font-headline text-headline-lg amount ${m.counts.failed > 0 ? 'text-error' : ''}">${m.counts.failed}</p></div>
        <div class="p-4 rounded bg-surface-container-low"><p class="font-body text-label-md text-on-surface-variant">API key</p><p class="font-title text-title-lg mt-1 ${m.configured ? 'text-success' : 'text-terracotta'}">${m.configured ? 'Configured' : 'Missing'}</p></div>
      </div>
      <p class="font-body text-label-md text-on-surface-variant">The Geniffy API key stays on the server and is never sent to the browser. Memory status: <code class="font-mono">${esc(m.status)}</code> · Shop <code class="font-mono">${esc(session.shop.name)}</code></p>
    </section>

    <section class="card">
      <div class="p-4 lg:p-5 border-b border-outline-variant flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h2 class="font-headline text-headline-md text-on-surface">Memory outbox</h2>
          <p class="font-body text-label-md text-on-surface-variant">Every confirmed order, payment, promise, preference and correction is written to the outbox first, then synced to Geniffy. Latest ${events.length} events.</p>
        </div>
      </div>
      <div class="overflow-x-auto">
        ${events.length ? `<table class="w-full text-left font-body text-body-md">
          <thead class="bg-surface-container-low text-on-surface-variant font-label text-label-md">
            <tr>
              <th class="px-4 py-3 font-medium">When</th>
              <th class="px-4 py-3 font-medium">Customer</th>
              <th class="px-4 py-3 font-medium">Event</th>
              <th class="px-4 py-3 font-medium">Status</th>
              <th class="px-4 py-3 font-medium">Attempts</th>
              <th class="px-4 py-3 font-medium">Memory / error</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-outline-variant">
            ${events.map((ev) => `<tr class="align-top">
              <td class="px-4 py-3 whitespace-nowrap text-on-surface-variant">${esc(formatDateTime(ev.updated_at || ev.created_at))}</td>
              <td class="px-4 py-3">${ev.customer_id ? `<a class="link-primary" href="/customer.html?id=${ev.customer_id}">${esc(ev.customer_name || `Customer #${ev.customer_id}`)}</a>` : '<span class="text-on-surface-variant">Shop</span>'}</td>
              <td class="px-4 py-3"><code class="font-mono text-label-md">${esc(ev.event_type)}</code></td>
              <td class="px-4 py-3"><span class="badge ${EVENT_STATUS[ev.status] || 'bg-surface-container text-on-surface-variant'}">${esc(ev.status)}</span></td>
              <td class="px-4 py-3 tabular-nums">${ev.attempts}</td>
              <td class="px-4 py-3 min-w-[220px] break-words">
                ${ev.memory_id ? `<span class="text-on-surface-variant">Memory #${esc(ev.memory_id)}</span>` : ''}
                ${ev.last_error ? `<div class="text-error text-label-md mt-0.5">${esc(ev.last_error)}</div>` : ''}
                ${ev.request_id ? `<div class="text-label-md text-on-surface-variant mt-0.5">Request ${esc(ev.request_id)}</div>` : ''}
                ${!ev.memory_id && !ev.last_error ? '<span class="text-on-surface-variant">—</span>' : ''}
              </td>
            </tr>`).join('')}
          </tbody>
        </table>` : emptyState('No memory events queued yet.', 'Confirm an order or record a payment to write the first event.')}
      </div>
    </section>

    <section class="card card-pad flex flex-col gap-2">
      <h2 class="font-headline text-headline-md text-on-surface">How Hisab uses memory</h2>
      <ul class="list-disc pl-5 font-body text-body-md text-on-surface-variant flex flex-col gap-1">
        <li>A repeat-order message always calls <code class="font-mono">briefing()</code> for that customer before a draft is prepared.</li>
        <li>The previous order is recalled from Geniffy memories, never from local order history.</li>
        <li>Memory corrections and “forget customer memory” only touch that customer’s labelled sources inside <code class="font-mono">${esc(m.space)}</code>.</li>
        <li>Resetting the demo shop forgets the old demo space and starts a fresh one.</li>
      </ul>
    </section>`;
  main.setAttribute('aria-busy', 'false');
  attach();
}

async function load() {
  try {
    state.memory = await api('/api/memory/status');
    render();
  } catch (err) {
    main.setAttribute('aria-busy', 'false');
    main.innerHTML = `<div class="card card-pad"><p class="text-error">${esc(err.message)}</p></div>`;
  }
}

function attach() {
  const alertEl = () => document.getElementById('memoryAlert');

  document.getElementById('toggleMemoryBtn')?.addEventListener('click', async (e) => {
    const next = !state.memory.memory_enabled;
    state.busy = true;
    setBusy(e.currentTarget, true, 'Saving…');
    try {
      const res = await api('/api/settings', { method: 'PATCH', body: { memory_enabled: next } });
      state.memory = res.memory;
      state.busy = false;
      toast(next ? 'Memory switched ON.' : 'Memory switched OFF.');
      render();
    } catch (err) {
      state.busy = false;
      setBusy(e.currentTarget, false);
      setAlert(alertEl(), err.message, 'error');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  });

  document.getElementById('retryOutboxBtn')?.addEventListener('click', async (e) => {
    state.retrying = true;
    setBusy(e.currentTarget, true, 'Retrying…');
    try {
      const res = await api('/api/memory/retry', { method: 'POST' });
      state.memory = res.memory;
      state.retrying = false;
      toast(`Retry finished: ${res.counts.synced ?? 0} synced, ${res.counts.pending ?? 0} pending, ${res.counts.failed ?? 0} failed.`);
      render();
    } catch (err) {
      state.retrying = false;
      setBusy(e.currentTarget, false);
      setAlert(alertEl(), err.message, 'error');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  });
}

await load();
