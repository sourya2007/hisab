import { api } from './api.js';
import { t } from './i18n.js';
import {
  emptyState, esc, formatDate, inr, initProtectedPage, pageHeading, setAlert,
} from './ui.js';

const main = document.getElementById('pageContent');
let session;
try {
  session = await initProtectedPage('khata');
} catch (err) {
  main.innerHTML = `<div class="card card-pad"><p class="text-error">${esc(err.message)}</p></div>`;
  throw err;
}

const state = { customers: [], filter: 'outstanding', search: '' };

function visible() {
  const q = state.search.trim().toLowerCase();
  return state.customers
    .filter((c) => state.filter === 'all' || c.balance_paise > 0)
    .filter((c) => !q || c.name.toLowerCase().includes(q) || (c.phone || '').includes(q));
}

function row(c) {
  const due = c.balance_paise > 0;
  return `<div class="p-4 lg:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
    <div class="flex items-start gap-3 min-w-0">
      <span class="w-11 h-11 rounded-full bg-surface-container-low border border-outline-variant flex items-center justify-center font-title text-title-md text-primary shrink-0" aria-hidden="true">${esc((c.name || '?').trim().charAt(0).toUpperCase())}</span>
      <div class="min-w-0">
        <a class="font-title text-title-md text-on-surface hover:underline" href="/customer.html?id=${c.id}">${esc(c.name)}</a>
        <p class="font-body text-body-md text-on-surface-variant">${c.phone ? `${esc(c.phone)} · ` : ''}${c.orders_count} order${c.orders_count === 1 ? '' : 's'}${c.last_order_date ? ` · Last ${esc(formatDate(c.last_order_date))}` : ''}</p>
      </div>
    </div>
    <div class="flex flex-wrap items-center gap-3 sm:justify-end shrink-0">
      <div class="text-left sm:text-right">
        <p class="font-title text-title-lg amount ${due ? 'text-terracotta' : 'text-success'}">${esc(inr(c.balance_paise))}</p>
        <p class="font-body text-label-md text-on-surface-variant">${due ? 'Outstanding' : 'Settled'}</p>
      </div>
      ${due ? `<a class="btn-primary" href="/record-payment.html?customer_id=${c.id}">${esc(t('record_payment'))}</a>` : ''}
      <a class="btn-secondary" href="/customer.html?id=${c.id}#ledger">Ledger</a>
    </div>
  </div>`;
}

function render() {
  const withDue = state.customers.filter((c) => c.balance_paise > 0);
  const total = withDue.reduce((sum, c) => sum + c.balance_paise, 0);
  const rows = visible();
  main.innerHTML = `
    ${pageHeading(t('khata_title'), t('khata_sub'), `
      <a class="btn-secondary" href="/customers.html">${esc(t('customers_title'))}</a>
      <a class="btn-primary" href="/record-payment.html"><span class="material-symbols-outlined text-[20px]" aria-hidden="true">payments</span>${esc(t('record_payment'))}</a>
    `)}
    <div id="khataAlert" hidden></div>
    <section class="grid grid-cols-1 sm:grid-cols-3 gap-4">
      <div class="card p-5"><p class="font-label text-label-lg text-on-surface-variant">Total outstanding</p><p class="font-headline text-display-lg amount mt-1 ${total > 0 ? 'text-terracotta' : 'text-success'}">${esc(inr(total))}</p></div>
      <div class="card p-5"><p class="font-label text-label-lg text-on-surface-variant">Customers with dues</p><p class="font-headline text-display-lg amount mt-1">${withDue.length}</p></div>
      <div class="card p-5"><p class="font-label text-label-lg text-on-surface-variant">Settled customers</p><p class="font-headline text-display-lg amount mt-1">${state.customers.length - withDue.length}</p></div>
    </section>
    <section class="card">
      <div class="p-4 lg:p-5 border-b border-outline-variant flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <h2 class="font-headline text-headline-md text-on-surface">Customer khatas</h2>
          <p class="font-body text-label-md text-on-surface-variant">Balances are always computed from ledger entries, never stored totals.</p>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <div class="inline-flex rounded border border-outline-variant bg-surface p-0.5" role="group" aria-label="Filter khatas">
            <button type="button" data-khata-filter="outstanding" class="px-3 py-1.5 rounded-sm font-label text-label-md ${state.filter === 'outstanding' ? 'bg-primary text-on-primary' : 'text-on-surface hover:bg-surface-container-low'}" aria-pressed="${state.filter === 'outstanding'}">With dues</button>
            <button type="button" data-khata-filter="all" class="px-3 py-1.5 rounded-sm font-label text-label-md ${state.filter === 'all' ? 'bg-primary text-on-primary' : 'text-on-surface hover:bg-surface-container-low'}" aria-pressed="${state.filter === 'all'}">All customers</button>
          </div>
          <div class="relative w-full sm:w-64">
            <label class="sr-only" for="khataSearch">Search khata</label>
            <span class="material-symbols-outlined text-[20px] text-on-surface-variant absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true">search</span>
            <input id="khataSearch" class="input pl-10" type="search" placeholder="Search name or phone" value="${esc(state.search)}"/>
          </div>
        </div>
      </div>
      <div class="divide-y divide-outline-variant" id="khataList">
        ${rows.length ? rows.map(row).join('') : emptyState(state.filter === 'outstanding' && !state.search ? 'No outstanding balances.', 'Every customer is settled. Switch to “All customers” to see everyone.' : 'No customers match this view.', 'Try another search or filter.')}
      </div>
    </section>`;
  main.setAttribute('aria-busy', 'false');
  attach();
}

function attach() {
  document.querySelectorAll('[data-khata-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.filter = btn.dataset.khataFilter;
      render();
    });
  });
  const search = document.getElementById('khataSearch');
  search?.addEventListener('input', () => {
    state.search = search.value;
    const list = document.getElementById('khataList');
    const rows = visible();
    list.innerHTML = rows.length ? rows.map(row).join('') : emptyState('No customers match this view.', 'Try another search or filter.');
  });
}

try {
  const res = await api('/api/customers');
  state.customers = res.customers || [];
  if (paramsFilter() === 'all') state.filter = 'all';
  render();
} catch (err) {
  main.setAttribute('aria-busy', 'false');
  setAlert(document.getElementById('khataAlert'), err.message, 'error');
  main.innerHTML = `<div class="card card-pad"><p class="text-error">${esc(err.message)}</p></div>`;
}

function paramsFilter() {
  return new URLSearchParams(location.search).get('filter');
}
