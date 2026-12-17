import { api } from './api.js';
import { languageName, t } from './i18n.js';
import {
  emptyState, esc, formatDate, formatDateTime, inr, initProtectedPage, pageHeading, paymentBadge, setAlert, setBusy, statusBadge, toast,
} from './ui.js';

const main = document.getElementById('pageContent');
const params = new URLSearchParams(location.search);
let session;
try {
  session = await initProtectedPage('customer');
} catch (err) {
  main.innerHTML = `<div class="card card-pad"><p class="text-error">${esc(err.message)}</p></div>`;
  throw err;
}

const customerId = Number(params.get('id'));
const state = {
  detail: null,
  ledger: [],
  memories: { connected: false, memories: [] },
  editingProfile: false,
  editingMemoryId: null,
  memoryError: '',
};

const COMMITMENT_LABEL = { delivery: 'Delivery promise', payment_followup: 'Payment follow-up', delivery_change: 'Delivery change', other: 'Other promise' };

function ledgerRow(l) {
  const positive = l.amount_paise > 0;
  const meta = l.type === 'charge' ? { icon: 'receipt_long', label: 'Charge' } : l.type === 'payment' ? { icon: 'payments', label: 'Payment' } : { icon: 'tune', label: 'Adjustment' };
  return `<div class="p-4 grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-2 items-start">
    <div class="flex items-start gap-3 min-w-0">
      <span class="w-9 h-9 rounded bg-surface-container-low flex items-center justify-center text-primary shrink-0"><span class="material-symbols-outlined text-[19px]" aria-hidden="true">${meta.icon}</span></span>
      <div class="min-w-0">
        <p class="font-label text-label-lg text-on-surface">${esc(l.description || meta.label)}</p>
        <p class="font-body text-label-md text-on-surface-variant">${esc(formatDate(l.entry_date))} · ${esc(meta.label)}</p>
      </div>
    </div>
    <div class="text-left sm:text-right pl-12 sm:pl-0">
      <p class="font-label text-label-lg amount ${positive ? 'text-on-surface' : 'text-success'}">${esc(inr(l.amount_paise))}</p>
      <p class="font-body text-label-md text-on-surface-variant amount">Balance ${esc(inr(l.running_paise))}</p>
    </div>
  </div>`;
}

function memoryCard(m, connected) {
  const editing = state.editingMemoryId === m.id;
  const type = m.source?.labels?.record_type || m.kind || 'detail';
  return `<div class="p-4 lg:p-5 flex flex-col gap-3">
    <div class="flex flex-wrap items-center gap-2">
      <span class="badge bg-surface-container text-on-surface-variant">${esc(type)}</span>
      <span class="font-body text-label-md text-on-surface-variant">${m.learned_at ? `Learned ${esc(formatDateTime(m.learned_at))}` : m.status ? esc(m.status) : ''}</span>
      <span class="font-body text-label-md text-on-surface-variant">Memory #${esc(m.id)}</span>
    </div>
    ${editing ? `<div class="flex flex-col gap-2">
        <label class="label" for="correctionText">Corrected memory</label>
        <textarea id="correctionText" class="input" rows="3" maxlength="4000">${esc(m.text)}</textarea>
        <div class="flex flex-wrap gap-2">
          <button type="button" class="btn-primary" data-save-correction="${m.id}">Save correction</button>
          <button type="button" class="btn-secondary" data-cancel-correction>Cancel</button>
        </div>
      </div>`
      : `<p class="font-body text-body-md text-on-surface whitespace-pre-wrap break-words">${esc(m.text)}</p>
        ${connected ? `<div><button type="button" class="btn-ghost -ml-3" data-correct-memory="${m.id}"><span class="material-symbols-outlined text-[18px]" aria-hidden="true">edit</span>Correct memory</button></div>` : ''}`}
  </div>`;
}

function render() {
  const c = state.detail;
  const due = c.balance_paise > 0;
  const openCommitments = c.commitments.filter((x) => x.status === 'open');
  const closedCommitments = c.commitments.filter((x) => x.status !== 'open');

  const commitmentRow = (cm) => `<div class="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div class="min-w-0">
        <div class="flex flex-wrap items-center gap-2">
          <p class="font-label text-label-lg text-on-surface">${esc(COMMITMENT_LABEL[cm.type] || cm.type)}</p>
          <span class="badge ${cm.status === 'open' ? 'bg-warning-container text-on-warning-container' : cm.status === 'done' ? 'bg-success-container text-on-success-container' : 'bg-surface-container text-on-surface-variant'}">${esc(cm.status)}</span>
        </div>
        <p class="font-body text-body-md text-on-surface-variant">${cm.due_date ? `Due ${esc(formatDate(cm.due_date))} · ` : ''}${esc(cm.note || 'No note')}</p>
      </div>
      <div class="flex flex-wrap gap-2 shrink-0">
        ${cm.order_id ? `<a class="btn-ghost" href="/order.html?id=${cm.order_id}">View order</a>` : ''}
        ${cm.status === 'open' ? `<button type="button" class="btn-secondary" data-done-commitment="${cm.id}">Mark done</button>` : ''}
      </div>
    </div>`;

  main.innerHTML = `
    ${pageHeading(c.name, `${c.phone || 'No phone saved'}${c.address ? ` · ${c.address}` : ''}`, `
      <a class="btn-secondary" href="/customers.html">${esc(t('back'))} to customers</a>
      ${due ? `<a class="btn-secondary" href="/reminder.html?customer_id=${c.id}">Draft reminder</a>` : ''}
      <a class="btn-secondary" href="/new-order.html?customer_id=${c.id}"><span class="material-symbols-outlined text-[19px]" aria-hidden="true">add</span>${esc(t('new_order'))}</a>
      ${due ? `<a class="btn-primary" href="/record-payment.html?customer_id=${c.id}">${esc(t('record_payment'))}</a>` : ''}
    `)}
    <div id="customerAlert" hidden></div>
    <div class="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
      <div class="lg:col-span-2 flex flex-col gap-6">
        <section class="card card-pad flex flex-col gap-4" aria-label="Outstanding balance">
          <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            <div>
              <p class="font-label text-label-lg text-on-surface-variant">Outstanding khata balance</p>
              <p class="font-headline text-display-lg amount ${due ? 'text-terracotta' : 'text-success'}">${esc(inr(c.balance_paise))}</p>
              <p class="font-body text-label-md text-on-surface-variant mt-1">Calculated from charges − payments + adjustments in the ledger below.</p>
            </div>
            ${due ? `<div class="flex flex-wrap gap-2"><a class="btn-secondary" href="/reminder.html?customer_id=${c.id}">Reminder in ${esc(languageName(c.language))}</a></div>` : `<span class="badge bg-success-container text-on-success-container">All settled</span>`}
          </div>
          ${c.notes ? `<p class="font-body text-body-md text-on-surface bg-surface-container-low rounded p-3"><strong class="font-label">Notes:</strong> ${esc(c.notes)}</p>` : ''}
        </section>

        ${c.open_orders.length ? `<section class="card" aria-label="Open orders">
          <div class="p-4 lg:p-5 border-b border-outline-variant">
            <h2 class="font-headline text-headline-md text-on-surface">Open orders with balance</h2>
            <p class="font-body text-label-md text-on-surface-variant">Collect against a specific order or a general khata payment.</p>
          </div>
          <div class="divide-y divide-outline-variant">
            ${c.open_orders.map((o) => `<div class="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <a class="font-title text-title-md text-on-surface hover:underline" href="/order.html?id=${o.id}">#${esc(o.order_no)}</a>
                <p class="font-body text-label-md text-on-surface-variant">Ordered ${esc(formatDate(o.order_date))} · Total ${esc(inr(o.total_paise))} · Paid ${esc(inr(o.paid_paise))}</p>
              </div>
              <div class="flex items-center flex-wrap gap-2">
                <span class="font-title text-title-md amount text-terracotta">${esc(inr(o.remaining_paise))} due</span>
                <a class="btn-primary" href="/record-payment.html?customer_id=${c.id}&order_id=${o.id}">${esc(t('record_payment'))}</a>
              </div>
            </div>`).join('')}
          </div>
        </section>` : ''}

        <section class="card" id="orders">
          <div class="p-4 lg:p-5 border-b border-outline-variant flex items-center justify-between gap-3">
            <div>
              <h2 class="font-headline text-headline-md text-on-surface">Order history</h2>
              <p class="font-body text-label-md text-on-surface-variant">${c.orders.length} order${c.orders.length === 1 ? '' : 's'} including drafts</p>
            </div>
            <a class="link-primary" href="/new-order.html?customer_id=${c.id}">New order</a>
          </div>
          <div class="divide-y divide-outline-variant">
            ${c.orders.length ? c.orders.map((o) => `<div class="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div class="min-w-0">
                <div class="flex flex-wrap items-center gap-2">
                  <a class="font-title text-title-md text-on-surface hover:underline" href="/order.html?id=${o.id}">#${esc(o.order_no)}</a>
                  ${statusBadge(o.status)} ${paymentBadge(o)}
                </div>
                <p class="font-body text-body-md text-on-surface-variant mt-1">${o.items.map((i) => `${esc(i.name)} ${esc(i.qty)} ${esc(i.unit)}`).join(', ')}</p>
                <p class="font-body text-label-md text-on-surface-variant">${esc(formatDate(o.order_date))}${o.delivery_date ? ` · Delivery ${esc(formatDate(o.delivery_date))}` : ''}</p>
              </div>
              <div class="text-left sm:text-right shrink-0">
                <p class="font-title text-title-md amount">${esc(inr(o.total_paise))}</p>
                ${o.status !== 'draft' && o.remaining_paise > 0 ? `<p class="font-body text-label-md text-terracotta amount">${esc(inr(o.remaining_paise))} due</p>` : ''}
                <a class="link-primary" href="/order.html?id=${o.id}">Open order →</a>
              </div>
            </div>`).join('') : emptyState('No orders yet.', 'Create the first order for this customer.')}
          </div>
        </section>

        <section class="card" id="ledger">
          <div class="p-4 lg:p-5 border-b border-outline-variant">
            <h2 class="font-headline text-headline-md text-on-surface">Khata ledger</h2>
            <p class="font-body text-label-md text-on-surface-variant">Every charge, payment and adjustment in date order.</p>
          </div>
          <div class="divide-y divide-outline-variant">
            ${state.ledger.length ? state.ledger.map(ledgerRow).join('') : emptyState('No ledger entries yet.', 'Confirmed orders add a charge; payments reduce it.')}
          </div>
        </section>

        <section class="card" id="commitments">
          <div class="p-4 lg:p-5 border-b border-outline-variant">
            <h2 class="font-headline text-headline-md text-on-surface">Promises &amp; follow-ups</h2>
            <p class="font-body text-label-md text-on-surface-variant">${openCommitments.length} open · ${closedCommitments.length} completed or cancelled</p>
          </div>
          <div class="divide-y divide-outline-variant">
            ${c.commitments.length ? c.commitments.map(commitmentRow).join('') : emptyState('No promises recorded yet.', 'Payment due dates and delivery dates create follow-ups automatically.')}
          </div>
        </section>

        <section class="card" id="memories" aria-label="Geniffy customer memories">
          <div class="p-4 lg:p-5 border-b border-outline-variant flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 class="font-headline text-headline-md text-on-surface">Geniffy memories for ${esc(c.name)}</h2>
              <p class="font-body text-label-md text-on-surface-variant">Project <code class="font-mono">customer_${c.id}</code> inside space <code class="font-mono">shop_${session.shop.id}</code>. Only this customer’s labelled memories are shown.</p>
            </div>
            ${state.memories.connected && state.memories.memories.length ? `<button type="button" id="forgetMemoriesBtn" class="btn-danger shrink-0"><span class="material-symbols-outlined text-[19px]" aria-hidden="true">delete</span>Forget customer memory</button>` : ''}
          </div>
          <div class="divide-y divide-outline-variant" id="memoriesList">
            ${!state.memoryError && !state.memories.connected ? `<div class="p-5 flex items-start gap-3 bg-warning-container/40">
                <span class="material-symbols-outlined text-[22px] text-terracotta shrink-0" aria-hidden="true">neurology</span>
                <div>
                  <p class="font-title text-title-md text-on-surface">Geniffy memory is not connected</p>
                  <p class="font-body text-body-md text-on-surface-variant mt-1">No saved memories can be listed, corrected or forgotten until <code class="font-mono">GENIFFY_API_KEY</code> is configured on the server. Hisab never shows local order history as memory.</p>
                  <a class="link-primary inline-block mt-2" href="/memory.html">Open memory status</a>
                </div>
              </div>`
              : state.memoryError ? `<div class="p-5 font-body text-body-md text-error">${esc(state.memoryError)}</div>`
                : state.memories.memories.length ? state.memories.memories.map((m) => memoryCard(m, state.memories.connected)).join('')
                  : emptyState('No memories saved for this customer yet.', 'Confirm an order to write its first memory to Geniffy.')}
          </div>
        </section>
      </div>

      <aside class="flex flex-col gap-6 lg:sticky lg:top-24">
        <section class="card card-pad flex flex-col gap-3">
          <div class="flex items-center justify-between gap-2">
            <h2 class="font-headline text-headline-md text-on-surface">Profile</h2>
            <button type="button" id="editProfileBtn" class="btn-ghost">${state.editingProfile ? 'Close' : 'Edit'}</button>
          </div>
          ${state.editingProfile ? `<form id="editProfileForm" class="flex flex-col gap-3" novalidate>
              <div class="field"><label class="label" for="editName">Name</label><input id="editName" class="input" type="text" maxlength="100" value="${esc(c.name)}"/></div>
              <div class="field"><label class="label" for="editPhone">Phone</label><input id="editPhone" class="input" type="tel" maxlength="20" value="${esc(c.phone || '')}"/></div>
              <div class="field"><label class="label" for="editAddress">Address</label><input id="editAddress" class="input" type="text" maxlength="300" value="${esc(c.address || '')}"/></div>
              <div class="field"><label class="label" for="editLanguage">Reminder language</label>
                <select id="editLanguage" class="input">
                  <option value="bn" ${c.language === 'bn' ? 'selected' : ''}>বাংলা (Bengali)</option>
                  <option value="hi" ${c.language === 'hi' ? 'selected' : ''}>हिन्दी (Hindi)</option>
                  <option value="en" ${c.language === 'en' ? 'selected' : ''}>English</option>
                </select>
              </div>
              <div class="field"><label class="label" for="editNotes">Notes</label><textarea id="editNotes" class="input" rows="2" maxlength="1000">${esc(c.notes || '')}</textarea></div>
              <button type="submit" id="saveProfileBtn" class="btn-primary">${esc(t('save_changes'))}</button>
            </form>` : `<dl class="flex flex-col gap-2 font-body text-body-md">
              <div><dt class="font-label text-label-md text-on-surface-variant">Phone</dt><dd class="text-on-surface">${esc(c.phone || 'Not saved')}</dd></div>
              <div><dt class="font-label text-label-md text-on-surface-variant">Address</dt><dd class="text-on-surface">${esc(c.address || 'Not saved')}</dd></div>
              <div><dt class="font-label text-label-md text-on-surface-variant">Reminder language</dt><dd class="text-on-surface">${esc(languageName(c.language))}</dd></div>
              <div><dt class="font-label text-label-md text-on-surface-variant">Notes</dt><dd class="text-on-surface">${esc(c.notes || 'None')}</dd></div>
              <div><dt class="font-label text-label-md text-on-surface-variant">Customer since</dt><dd class="text-on-surface">${esc(formatDate(c.created_at))}</dd></div>
            </dl>`}
        </section>
        <section class="card card-pad flex flex-col gap-2">
          <h2 class="font-headline text-headline-md text-on-surface">Quick actions</h2>
          <a class="btn-primary" href="/record-payment.html?customer_id=${c.id}">${esc(t('record_payment'))}</a>
          <a class="btn-secondary" href="/new-order.html?customer_id=${c.id}">${esc(t('new_order'))}</a>
          <a class="btn-secondary" href="/reminder.html?customer_id=${c.id}">Draft payment reminder</a>
          <a class="btn-ghost" href="/khata.html">Back to khata</a>
        </section>
      </aside>
    </div>`;
  main.setAttribute('aria-busy', 'false');
  attach();
}

async function load() {
  try {
    const [detail, ledgerRes, memoriesRes] = await Promise.all([
      api(`/api/customers/${customerId}`),
      api(`/api/customers/${customerId}/ledger`),
      api(`/api/customers/${customerId}/memories`).catch((err) => ({ connected: true, memories: [], __error: err.message })),
    ]);
    state.detail = detail;
    state.ledger = ledgerRes.entries || [];
    if (memoriesRes.__error) {
      state.memories = { connected: true, memories: [] };
      state.memoryError = memoriesRes.__error;
    } else {
      state.memories = memoriesRes;
      state.memoryError = '';
    }
    render();
  } catch (err) {
    main.setAttribute('aria-busy', 'false');
    main.innerHTML = `<div class="card card-pad flex flex-col gap-3"><p class="text-error">${esc(err.message)}</p><a class="btn-primary self-start" href="/customers.html">Back to customers</a></div>`;
  }
}

function attach() {
  const alertEl = () => document.getElementById('customerAlert');

  document.getElementById('editProfileBtn')?.addEventListener('click', () => {
    state.editingProfile = !state.editingProfile;
    render();
  });

  document.getElementById('editProfileForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = document.getElementById('editName').value.trim();
    if (!name) { setAlert(alertEl(), 'Customer name is required.', 'error'); return; }
    const btn = document.getElementById('saveProfileBtn');
    setBusy(btn, true, 'Saving…');
    try {
      await api(`/api/customers/${customerId}`, {
        method: 'PATCH',
        body: {
          name,
          phone: document.getElementById('editPhone').value.trim() || null,
          address: document.getElementById('editAddress').value.trim() || null,
          language: document.getElementById('editLanguage').value,
          notes: document.getElementById('editNotes').value.trim() || null,
        },
      });
      state.editingProfile = false;
      toast('Profile updated.');
      await load();
    } catch (err) {
      setBusy(btn, false);
      setAlert(alertEl(), err.message, 'error');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  });

  main.querySelectorAll('[data-done-commitment]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      setBusy(btn, true, 'Saving…');
      try {
        await api(`/api/commitments/${btn.dataset.doneCommitment}`, { method: 'PATCH', body: { status: 'done' } });
        toast('Promise marked done.');
        await load();
      } catch (err) {
        setBusy(btn, false);
        setAlert(alertEl(), err.message, 'error');
      }
    });
  });

  main.querySelectorAll('[data-correct-memory]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.editingMemoryId = Number(btn.dataset.correctMemory);
      render();
      document.getElementById('correctionText')?.focus();
    });
  });

  main.querySelectorAll('[data-cancel-correction]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.editingMemoryId = null;
      render();
    });
  });

  main.querySelectorAll('[data-save-correction]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const memoryId = Number(btn.dataset.saveCorrection);
      const text = document.getElementById('correctionText').value.trim();
      if (!text) { setAlert(alertEl(), 'Corrected memory text cannot be empty.', 'error'); return; }
      setBusy(btn, true, 'Correcting…');
      try {
        await api(`/api/customers/${customerId}/correct`, { method: 'POST', body: { memory_id: memoryId, text } });
        state.editingMemoryId = null;
        toast('Memory corrected in Geniffy.');
        const res = await api(`/api/customers/${customerId}/memories`);
        state.memories = res;
        state.memoryError = '';
        render();
        document.getElementById('memories')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } catch (err) {
        setBusy(btn, false);
        setAlert(alertEl(), err.message, 'error');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    });
  });

  document.getElementById('forgetMemoriesBtn')?.addEventListener('click', async (e) => {
    if (!window.confirm(`Forget all Geniffy memories for ${state.detail.name}? This only removes this customer’s labelled memories inside the shop space. This cannot be undone.`)) return;
    const btn = e.currentTarget;
    setBusy(btn, true, 'Forgetting…');
    try {
      const res = await api(`/api/customers/${customerId}/memories`, { method: 'DELETE' });
      toast(`Forgot ${res.deleted} labelled source${res.deleted === 1 ? '' : 's'} for ${state.detail.name}.`);
      await load();
      document.getElementById('memories')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (err) {
      setBusy(btn, false);
      setAlert(alertEl(), err.message, 'error');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  });
}

if (Number.isInteger(customerId) && customerId > 0) {
  await load();
} else {
  main.setAttribute('aria-busy', 'false');
  main.innerHTML = `<div class="card card-pad flex flex-col gap-3"><p class="text-error">Customer id is missing.</p><a class="btn-primary self-start" href="/customers.html">Back to customers</a></div>`;
}
