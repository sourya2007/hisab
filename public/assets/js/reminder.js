import { api } from './api.js';
import { languageName, t } from './i18n.js';
import {
  emptyState, esc, formatDate, formatDateTime, inr, initProtectedPage, pageHeading, setAlert, setBusy, toast,
} from './ui.js';

const main = document.getElementById('pageContent');
const params = new URLSearchParams(location.search);
let session;
try {
  session = await initProtectedPage('reminder');
} catch (err) {
  main.innerHTML = `<div class="card card-pad"><p class="text-error">${esc(err.message)}</p></div>`;
  throw err;
}

const initialCustomerId = Number(params.get('customer_id')) || null;
const initialOrderId = Number(params.get('order_id')) || null;

const state = {
  customers: [],
  customerId: initialCustomerId,
  orderId: initialOrderId,
  language: '',
  reminder: null,
  history: [],
  busy: false,
  error: null,
};

function selectedCustomer() {
  return state.customers.find((c) => c.id === state.customerId) || null;
}

function waLink(phone, body) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length < 10) return '';
  const full = digits.length === 10 ? `91${digits}` : digits;
  return `https://wa.me/${full}?text=${encodeURIComponent(body)}`;
}

function render() {
  const c = selectedCustomer();
  const r = state.reminder;
  const history = state.history;

  const reminderCard = r ? `<section class="card card-pad flex flex-col gap-4" aria-label="Reminder draft">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 class="font-headline text-headline-md text-on-surface">Reminder draft for ${esc(c?.name || 'customer')}</h2>
          <p class="font-body text-label-md text-on-surface-variant">${esc(languageName(r.language))} · ${r.status === 'sent_demo' ? 'Marked as sent (demo — nothing left Hisab)' : 'Draft only — nothing is sent automatically'}</p>
        </div>
        <span class="badge ${r.status === 'sent_demo' ? 'bg-success-container text-on-success-container' : 'bg-surface-container text-on-surface-variant'}">${r.status === 'sent_demo' ? 'Sent (demo)' : 'Draft'}</span>
      </div>
      <div class="field">
        <label class="label" for="reminderBody">Message text (editable)</label>
        <textarea id="reminderBody" class="input font-body text-body-lg" rows="5" maxlength="2000">${esc(r.body)}</textarea>
        <p class="font-body text-label-md text-on-surface-variant mt-1">You can adjust the wording before copying or sharing it.</p>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <button type="button" id="copyReminder" class="btn-primary"><span class="material-symbols-outlined text-[19px]" aria-hidden="true">content_copy</span>Copy text</button>
        <button type="button" id="saveReminder" class="btn-secondary">${esc(t('save_changes'))}</button>
        ${r.status !== 'sent_demo' ? `<button type="button" id="markSent" class="btn-secondary"><span class="material-symbols-outlined text-[19px]" aria-hidden="true">mark_email_read</span>Mark as sent (demo)</button>` : ''}
        ${c?.phone ? `<a class="btn-ghost" id="whatsappLink" href="${esc(waLink(c.phone, r.body))}" target="_blank" rel="noopener noreferrer"><span class="material-symbols-outlined text-[19px]" aria-hidden="true">chat</span>Open in WhatsApp</a>` : ''}
      </div>
      ${!c?.phone ? '<p class="font-body text-label-md text-on-surface-variant">Add a mobile number to this customer to open the message in WhatsApp.</p>' : '<p class="font-body text-label-md text-on-surface-variant">WhatsApp opens with the text pre-filled; you still press send there yourself.</p>'}
      <div class="p-3 rounded bg-surface-container-low border border-outline-variant">
        <p class="font-body text-label-md text-on-surface-variant">Preview</p>
        <p class="font-body text-body-lg text-on-surface whitespace-pre-wrap break-words" id="reminderPreview">${esc(r.body)}</p>
      </div>
    </section>`
    : state.busy ? '<section class="card card-pad text-center font-body text-on-surface-variant">Preparing reminder draft…</section>'
      : state.error?.code === 'no_outstanding'
        ? `<section class="card card-pad flex flex-col gap-3">
            <div class="flex items-start gap-3"><span class="material-symbols-outlined text-[24px] text-success shrink-0" aria-hidden="true">task_alt</span>
            <div><h2 class="font-headline text-headline-md text-on-surface">Nothing outstanding to remind</h2>
            <p class="font-body text-body-md text-on-surface-variant">${esc(state.error.message)}</p></div></div>
            <a class="btn-secondary self-start" href="/khata.html">Back to khata</a>
          </section>`
        : `<section class="card card-pad">${emptyState('Choose a customer to draft a reminder.', 'The draft appears here with an editable text you can copy or share.')}</section>`;

  main.innerHTML = `
    ${pageHeading(t('reminder_title'), t('reminder_sub'), '<a class="btn-secondary" href="/khata.html">Back to khata</a>')}
    <div id="reminderAlert" hidden></div>
    <section class="card card-pad grid grid-cols-1 md:grid-cols-3 gap-4 items-end" aria-label="Reminder options">
      <div class="field md:col-span-2">
        <label class="label" for="remCustomer">Customer</label>
        <select id="remCustomer" class="input">
          <option value="">Select a customer…</option>
          ${state.customers.map((cu) => `<option value="${cu.id}" ${cu.id === state.customerId ? 'selected' : ''}>${esc(cu.name)} — ${esc(inr(cu.balance_paise))} ${cu.balance_paise > 0 ? 'due' : 'settled'}</option>`).join('')}
        </select>
      </div>
      <div class="field">
        <label class="label" for="remLanguage">Language</label>
        <select id="remLanguage" class="input">
          <option value="">Customer’s preference${c ? ` (${esc(languageName(c.language))})` : ''}</option>
          <option value="bn" ${state.language === 'bn' ? 'selected' : ''}>বাংলা (Bengali)</option>
          <option value="hi" ${state.language === 'hi' ? 'selected' : ''}>हिन्दी (Hindi)</option>
          <option value="en" ${state.language === 'en' ? 'selected' : ''}>English</option>
        </select>
      </div>
      <div class="md:col-span-3 flex flex-wrap items-center gap-3">
        <button type="button" id="draftBtn" class="btn-primary" ${state.busy || !state.customerId ? 'disabled' : ''}>
          <span class="material-symbols-outlined text-[20px]" aria-hidden="true">edit_note</span>
          ${state.busy ? 'Drafting…' : r ? 'Create another draft' : 'Draft reminder'}
        </button>
        ${c ? `<span class="font-body text-label-md text-on-surface-variant">Outstanding balance: <strong class="${c.balance_paise > 0 ? 'text-terracotta' : 'text-success'}">${esc(inr(c.balance_paise))}</strong>${c.phone ? ` · ${esc(c.phone)}` : ''}</span>` : ''}
        ${c ? `<a class="link-primary" href="/customer.html?id=${c.id}">Open customer khata</a>` : ''}
      </div>
    </section>
    ${reminderCard}
    ${state.customerId && history.length ? `<section class="card">
      <div class="p-4 lg:p-5 border-b border-outline-variant">
        <h2 class="font-headline text-headline-md text-on-surface">Earlier reminders${c ? ` for ${esc(c.name)}` : ''}</h2>
        <p class="font-body text-label-md text-on-surface-variant">Latest ${history.length} drafts</p>
      </div>
      <div class="divide-y divide-outline-variant">
        ${history.map((h) => `<div class="p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div class="min-w-0">
            <p class="font-body text-body-md text-on-surface whitespace-pre-wrap break-words">${esc(h.body)}</p>
            <p class="font-body text-label-md text-on-surface-variant mt-1">${esc(languageName(h.language))} · ${esc(formatDateTime(h.created_at))}</p>
          </div>
          <span class="badge ${h.status === 'sent_demo' ? 'bg-success-container text-on-success-container' : 'bg-surface-container text-on-surface-variant'} shrink-0">${h.status === 'sent_demo' ? 'Sent (demo)' : 'Draft'}</span>
        </div>`).join('')}
      </div>
    </section>` : ''}`;
  main.setAttribute('aria-busy', 'false');
  attach();
}

async function loadHistory() {
  if (!state.customerId) { state.history = []; return; }
  try {
    const res = await api(`/api/reminders?customer_id=${state.customerId}`);
    state.history = res.reminders || [];
  } catch { state.history = []; }
}

async function draft() {
  if (!state.customerId) return;
  state.busy = true;
  state.error = null;
  render();
  try {
    const body = { customer_id: state.customerId };
    if (state.orderId) body.order_id = state.orderId;
    if (state.language) body.language = state.language;
    const reminder = await api('/api/reminders/draft', { method: 'POST', body });
    state.reminder = reminder;
    state.busy = false;
    await loadHistory();
    render();
  } catch (err) {
    state.busy = false;
    state.reminder = null;
    state.error = err;
    await loadHistory();
    render();
    if (err.code !== 'no_outstanding') setAlert(document.getElementById('reminderAlert'), err.message, 'error');
  }
}

function attach() {
  const alertEl = () => document.getElementById('reminderAlert');

  document.getElementById('remCustomer')?.addEventListener('change', (e) => {
    state.customerId = Number(e.target.value) || null;
    state.orderId = null;
    state.reminder = null;
    state.error = null;
    state.language = '';
    const c = selectedCustomer();
    if (c) state.language = '';
    loadHistory().then(() => { render(); if (state.customerId) draft(); });
  });

  document.getElementById('remLanguage')?.addEventListener('change', (e) => {
    state.language = e.target.value;
  });

  document.getElementById('draftBtn')?.addEventListener('click', () => {
    const langEl = document.getElementById('remLanguage');
    if (langEl) state.language = langEl.value;
    draft();
  });

  const bodyEl = document.getElementById('reminderBody');
  bodyEl?.addEventListener('input', () => {
    const preview = document.getElementById('reminderPreview');
    if (preview) preview.textContent = bodyEl.value;
    const wa = document.getElementById('whatsappLink');
    if (wa && selectedCustomer()?.phone) wa.href = waLink(selectedCustomer().phone, bodyEl.value);
  });

  document.getElementById('copyReminder')?.addEventListener('click', async () => {
    const text = document.getElementById('reminderBody')?.value || '';
    if (!text.trim()) return;
    try {
      await navigator.clipboard.writeText(text);
      toast('Reminder text copied.');
    } catch {
      const ta = document.getElementById('reminderBody');
      ta?.select();
      toast('Press Ctrl+C to copy the selected text.', 'error');
    }
  });

  document.getElementById('saveReminder')?.addEventListener('click', async () => {
    if (!state.reminder) return;
    const body = (document.getElementById('reminderBody')?.value || '').trim();
    if (!body) { setAlert(alertEl(), 'Reminder text cannot be empty.', 'error'); return; }
    const btn = document.getElementById('saveReminder');
    setBusy(btn, true, 'Saving…');
    try {
      state.reminder = await api(`/api/reminders/${state.reminder.id}`, { method: 'PATCH', body: { body } });
      await loadHistory();
      toast('Reminder draft saved.');
      render();
    } catch (err) {
      setBusy(btn, false);
      setAlert(alertEl(), err.message, 'error');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  });

  document.getElementById('markSent')?.addEventListener('click', async () => {
    if (!state.reminder) return;
    const body = (document.getElementById('reminderBody')?.value || '').trim();
    if (!body) { setAlert(alertEl(), 'Reminder text cannot be empty.', 'error'); return; }
    const btn = document.getElementById('markSent');
    setBusy(btn, true, 'Saving…');
    try {
      state.reminder = await api(`/api/reminders/${state.reminder.id}`, { method: 'PATCH', body: { body, status: 'sent_demo' } });
      await loadHistory();
      toast('Marked as sent (demo only — nothing was actually sent).');
      render();
    } catch (err) {
      setBusy(btn, false);
      setAlert(alertEl(), err.message, 'error');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  });
}

try {
  const [customersRes] = await Promise.all([api('/api/customers')]);
  state.customers = customersRes.customers || [];
  if (state.customerId && !state.customers.some((c) => c.id === state.customerId)) {
    state.customerId = null;
    state.orderId = null;
  }
  if (!state.customerId) {
    const firstDue = state.customers.find((c) => c.balance_paise > 0);
    if (firstDue && initialCustomerId) state.customerId = firstDue.id;
  }
  state.busy = false;
  await loadHistory();
  render();
  if (state.customerId) await draft();
} catch (err) {
  main.setAttribute('aria-busy', 'false');
  main.innerHTML = `<div class="card card-pad"><p class="text-error">${esc(err.message)}</p></div>`;
}
