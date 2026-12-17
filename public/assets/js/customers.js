import { api } from './api.js';
import { languageName, t } from './i18n.js';
import {
  debounce, emptyState, esc, formatDate, inr, initProtectedPage, pageHeading, setAlert, setBusy, toast,
} from './ui.js';

const main = document.getElementById('pageContent');
const params = new URLSearchParams(location.search);
let session;
try {
  session = await initProtectedPage('customers');
} catch (err) {
  main.innerHTML = `<div class="card card-pad"><p class="text-error">${esc(err.message)}</p></div>`;
  throw err;
}

const state = {
  customers: [],
  search: params.get('search') || '',
  showForm: params.get('add') === '1',
  loading: false,
};

function customerRow(c) {
  const due = c.balance_paise > 0;
  return `<div class="p-4 lg:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
    <div class="flex items-start gap-3 min-w-0">
      <span class="w-11 h-11 rounded-full bg-surface-container-low border border-outline-variant flex items-center justify-center font-title text-title-md text-primary shrink-0" aria-hidden="true">${esc((c.name || '?').trim().charAt(0).toUpperCase())}</span>
      <div class="min-w-0">
        <div class="flex flex-wrap items-center gap-2">
          <a class="font-title text-title-md text-on-surface hover:underline" href="/customer.html?id=${c.id}">${esc(c.name)}</a>
          ${due
            ? `<span class="badge bg-warning-container text-on-warning-container">${esc(inr(c.balance_paise))} due</span>`
            : `<span class="badge bg-success-container text-on-success-container">Settled</span>`}
        </div>
        <p class="font-body text-body-md text-on-surface-variant mt-0.5">${c.phone ? `${esc(c.phone)} · ` : ''}${c.orders_count} order${c.orders_count === 1 ? '' : 's'}${c.last_order_date ? ` · Last ${esc(formatDate(c.last_order_date))}` : ''}</p>
        ${c.address ? `<p class="font-body text-label-md text-on-surface-variant">${esc(c.address)}</p>` : ''}
      </div>
    </div>
    <div class="flex flex-wrap items-center gap-2 md:justify-end shrink-0">
      ${due ? `<a class="btn-primary" href="/record-payment.html?customer_id=${c.id}">${esc(t('record_payment'))}</a>` : ''}
      <a class="btn-secondary" href="/new-order.html?customer_id=${c.id}">${esc(t('new_order'))}</a>
      <a class="btn-ghost" href="/customer.html?id=${c.id}">Open khata →</a>
    </div>
  </div>`;
}

function render() {
  const totalDue = state.customers.reduce((sum, c) => sum + Math.max(0, c.balance_paise), 0);
  const withDue = state.customers.filter((c) => c.balance_paise > 0).length;
  main.innerHTML = `
    ${pageHeading(t('customers_title'), t('customers_sub'), `
      <a class="btn-secondary" href="/record-payment.html">${esc(t('record_payment'))}</a>
      <button type="button" id="toggleAdd" class="btn-primary" aria-expanded="${state.showForm}"><span class="material-symbols-outlined text-[20px]" aria-hidden="true">${state.showForm ? 'close' : 'person_add'}</span>${esc(t('add_customer'))}</button>
    `)}
    <div id="customersAlert" hidden></div>
    <section class="card card-pad" ${state.showForm ? '' : 'hidden'} id="addCustomerCard" aria-label="Add a customer">
      <h2 class="font-headline text-headline-md text-on-surface">${esc(t('add_customer'))}</h2>
      <form id="addCustomerForm" class="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-4" novalidate>
        <div class="field">
          <label class="label" for="newName">Name</label>
          <input id="newName" class="input" type="text" maxlength="100" required placeholder="e.g. Maya Das"/>
        </div>
        <div class="field">
          <label class="label" for="newPhone">Mobile number <span class="font-normal text-on-surface-variant">(optional)</span></label>
          <input id="newPhone" class="input" type="tel" maxlength="20" placeholder="e.g. 9830012345"/>
        </div>
        <div class="field sm:col-span-2">
          <label class="label" for="newAddress">Address <span class="font-normal text-on-surface-variant">(optional)</span></label>
          <input id="newAddress" class="input" type="text" maxlength="300" placeholder="House, lane, area"/>
        </div>
        <div class="field">
          <label class="label" for="newLanguage">Reminder language</label>
          <select id="newLanguage" class="input">
            <option value="bn">বাংলা (Bengali)</option>
            <option value="hi">हिन्दी (Hindi)</option>
            <option value="en">English</option>
          </select>
        </div>
        <div class="field">
          <label class="label" for="newNotes">Notes <span class="font-normal text-on-surface-variant">(optional)</span></label>
          <input id="newNotes" class="input" type="text" maxlength="1000" placeholder="Preferences, delivery notes"/>
        </div>
        <div class="sm:col-span-2 flex flex-wrap gap-2 justify-end">
          <button type="button" id="cancelAdd" class="btn-secondary">${esc(t('cancel'))}</button>
          <button type="submit" id="saveCustomerBtn" class="btn-primary">${esc(t('add_customer'))}</button>
        </div>
      </form>
    </section>
    <section class="grid grid-cols-1 sm:grid-cols-3 gap-4">
      <div class="card p-5"><p class="font-label text-label-lg text-on-surface-variant">Total outstanding</p><p class="font-headline text-headline-lg amount mt-1 ${totalDue > 0 ? 'text-terracotta' : 'text-on-surface'}">${esc(inr(totalDue))}</p></div>
      <div class="card p-5"><p class="font-label text-label-lg text-on-surface-variant">Customers with dues</p><p class="font-headline text-headline-lg amount mt-1">${withDue}</p></div>
      <div class="card p-5"><p class="font-label text-label-lg text-on-surface-variant">All customers</p><p class="font-headline text-headline-lg amount mt-1">${state.customers.length}</p></div>
    </section>
    <section class="card">
      <div class="p-4 lg:p-5 border-b border-outline-variant flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 class="font-headline text-headline-md text-on-surface">Customer list</h2>
          <p class="font-body text-label-md text-on-surface-variant">${state.search ? `Showing matches for “${esc(state.search)}”` : 'Everyone in your shop’s khata'}</p>
        </div>
        <div class="relative w-full sm:w-72">
          <label class="sr-only" for="customerSearch">Search customers</label>
          <span class="material-symbols-outlined text-[20px] text-on-surface-variant absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true">search</span>
          <input id="customerSearch" class="input pl-10" type="search" placeholder="${esc(t('search_placeholder'))}" value="${esc(state.search)}"/>
        </div>
      </div>
      <div class="divide-y divide-outline-variant" id="customerList">
        ${state.loading ? '<div class="p-8 text-center text-on-surface-variant">Loading…</div>'
          : state.customers.length ? state.customers.map(customerRow).join('')
            : emptyState(state.search ? 'No customers matched your search.' : 'No customers yet.', state.search ? 'Try a different name or number.' : 'Add your first customer to start a khata and take orders.')}
      </div>
    </section>`;
  main.setAttribute('aria-busy', 'false');
  attach();
}

async function refresh(search = state.search) {
  state.loading = true;
  try {
    const res = await api(`/api/customers${search ? `?search=${encodeURIComponent(search)}` : ''}`);
    state.customers = res.customers || [];
    state.loading = false;
    render();
  } catch (err) {
    state.loading = false;
    setAlert(document.getElementById('customersAlert'), err.message, 'error');
  }
}

const onSearch = debounce((value) => {
  state.search = value.trim();
  const url = new URL(location.href);
  if (state.search) url.searchParams.set('search', state.search); else url.searchParams.delete('search');
  history.replaceState(null, '', url);
  refresh(state.search);
}, 250);

function attach() {
  document.getElementById('toggleAdd')?.addEventListener('click', () => {
    state.showForm = !state.showForm;
    render();
    if (state.showForm) document.getElementById('newName')?.focus();
  });
  document.getElementById('cancelAdd')?.addEventListener('click', () => {
    state.showForm = false;
    render();
  });
  document.getElementById('addCustomerForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const alertEl = document.getElementById('customersAlert');
    const name = document.getElementById('newName').value.trim();
    if (!name) { setAlert(alertEl, 'Enter the customer’s name.', 'error'); return; }
    const btn = document.getElementById('saveCustomerBtn');
    setBusy(btn, true, 'Saving…');
    try {
      const body = {
        name,
        phone: document.getElementById('newPhone').value.trim() || null,
        address: document.getElementById('newAddress').value.trim() || null,
        language: document.getElementById('newLanguage').value,
        notes: document.getElementById('newNotes').value.trim() || null,
      };
      const created = await api('/api/customers', { method: 'POST', body });
      state.showForm = false;
      toast(`${created.name} added.`);
      await refresh();
      const alert = document.getElementById('customersAlert');
      setAlert(alert, '', 'info');
      location.href = `/customer.html?id=${created.id}`;
    } catch (err) {
      setBusy(btn, false);
      setAlert(alertEl, err.message, 'error');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  });
  document.getElementById('customerSearch')?.addEventListener('input', (e) => onSearch(e.target.value));
}

try {
  const res = await api(`/api/customers${state.search ? `?search=${encodeURIComponent(state.search)}` : ''}`);
  state.customers = res.customers || [];
  render();
} catch (err) {
  main.setAttribute('aria-busy', 'false');
  main.innerHTML = `<div class="card card-pad"><p class="text-error">${esc(err.message)}</p></div>`;
}
