import { api } from './api.js';
import { t } from './i18n.js';
import {
  emptyState, esc, formatDate, formatDateTime, inr, initProtectedPage, pageHeading, setAlert, setBusy, statusBadge, toast,
} from './ui.js';

const main = document.getElementById('pageContent');
try {
  await initProtectedPage('today');
} catch (err) {
  main.innerHTML = `<div class="card card-pad"><p class="text-error">${esc(err.message)}</p></div>`;
  throw err;
}

const state = { data: null, loading: true };

function deliveryCard(d) {
  return `<div class="p-4 lg:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
    <div class="flex items-start gap-3 min-w-0">
      <span class="w-10 h-10 rounded bg-surface-container-low flex items-center justify-center text-primary shrink-0"><span class="material-symbols-outlined text-[21px]" aria-hidden="true">local_shipping</span></span>
      <div class="min-w-0">
        <div class="flex flex-wrap items-center gap-2">
          <a class="font-title text-title-md text-on-surface hover:underline" href="/customer.html?id=${d.customer_id}">${esc(d.customer_name)}</a>
          ${d.overdue ? '<span class="badge bg-error-container text-on-error-container">Overdue</span>' : ''}
          ${d.order_status ? statusBadge(d.order_status) : ''}
        </div>
        <p class="font-body text-body-md text-on-surface-variant">${d.order_id ? `#${esc(d.order_no)} · ` : ''}${d.slot ? `${esc(d.slot)} · ` : ''}${d.due_date ? `Due ${esc(formatDate(d.due_date))}` : 'No date set'}</p>
        ${d.items_summary ? `<p class="font-body text-body-md text-on-surface mt-1">${esc(d.items_summary)}</p>` : ''}
        ${d.address ? `<p class="font-body text-label-md text-on-surface-variant">${esc(d.address)}</p>` : ''}
        ${d.note ? `<p class="font-body text-label-md text-on-surface-variant">${esc(d.note)}</p>` : ''}
      </div>
    </div>
    <div class="flex flex-wrap items-center gap-2 shrink-0">
      ${d.order_id ? `<a class="btn-secondary" href="/order.html?id=${d.order_id}">Order</a>` : ''}
      ${d.phone ? `<a class="btn-ghost" href="tel:${esc(d.phone)}">Call</a>` : ''}
      ${d.order_id
        ? `<button type="button" class="btn-primary" data-deliver-order="${d.order_id}" data-commitment-id="${d.commitment_id || ''}"><span class="material-symbols-outlined text-[19px]" aria-hidden="true">done_all</span>${esc(t('mark_delivered'))}</button>`
        : d.commitment_id ? `<button type="button" class="btn-primary" data-done-commitment="${d.commitment_id}">Mark delivered</button>` : ''}
    </div>
  </div>`;
}

function collectionCard(c) {
  return `<div class="p-4 lg:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
    <div class="flex items-start gap-3 min-w-0">
      <span class="w-10 h-10 rounded bg-surface-container-low flex items-center justify-center text-terracotta shrink-0"><span class="material-symbols-outlined text-[21px]" aria-hidden="true">payments</span></span>
      <div class="min-w-0">
        <div class="flex flex-wrap items-center gap-2">
          <a class="font-title text-title-md text-on-surface hover:underline" href="/customer.html?id=${c.customer_id}">${esc(c.customer_name)}</a>
          ${c.overdue ? '<span class="badge bg-error-container text-on-error-container">Overdue</span>' : ''}
        </div>
        <p class="font-body text-body-md text-on-surface-variant">${c.order_no ? `Order #${esc(c.order_no)} · ` : ''}${c.due_date ? `Due ${esc(formatDate(c.due_date))}` : 'No date set'}${c.note ? ` · ${esc(c.note)}` : ''}</p>
      </div>
    </div>
    <div class="flex flex-wrap items-center gap-2 md:justify-end shrink-0">
      <span class="font-title text-title-lg amount text-terracotta mr-2">${esc(inr(c.amount_paise))}</span>
      <a class="btn-secondary" href="/record-payment.html?customer_id=${c.customer_id}${c.order_id ? `&order_id=${c.order_id}` : ''}">${esc(t('record_payment'))}</a>
      <a class="btn-secondary" href="/reminder.html?customer_id=${c.customer_id}${c.order_id ? `&order_id=${c.order_id}` : ''}">Reminder</a>
      <button type="button" class="btn-ghost" data-done-commitment="${c.commitment_id}">Mark done</button>
    </div>
  </div>`;
}

function render() {
  const data = state.data;
  if (!data) return;
  const s = data.summary;
  main.innerHTML = `
    ${pageHeading(t('today_title'), `${formatDate(data.date)} · ${t('today_sub')}`, '<a class="btn-secondary" href="/dashboard.html">Overview</a>')}
    <div id="todayAlert" hidden></div>
    <section class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      <div class="card p-5"><p class="font-label text-label-lg text-on-surface-variant">${esc(t('metric_deliver'))}</p><p class="font-headline text-display-lg amount mt-1">${s.deliveries_count}</p></div>
      <div class="card p-5"><p class="font-label text-label-lg text-on-surface-variant">Collections due</p><p class="font-headline text-display-lg amount mt-1">${s.collections_count}</p></div>
      <div class="card p-5"><p class="font-label text-label-lg text-on-surface-variant">${esc(t('metric_collect'))}</p><p class="font-headline text-display-lg amount mt-1 text-terracotta">${esc(inr(s.collections_total_paise))}</p></div>
      <div class="card p-5"><p class="font-label text-label-lg text-on-surface-variant">Overdue items</p><p class="font-headline text-display-lg amount mt-1 ${s.overdue_count > 0 ? 'text-error' : ''}">${s.overdue_count}</p></div>
    </section>
    <section class="card">
      <div class="p-4 lg:p-5 border-b border-outline-variant flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 class="font-headline text-headline-md text-on-surface">${esc(t('todays_deliveries'))}</h2>
          <p class="font-body text-label-md text-on-surface-variant">Confirmed, ready and out-for-delivery orders due today or earlier.</p>
        </div>
        <a class="link-primary" href="/orders.html">${esc(t('view_all'))}</a>
      </div>
      <div class="divide-y divide-outline-variant">
        ${data.deliveries.length ? data.deliveries.map(deliveryCard).join('') : emptyState(t('no_deliveries'), 'Confirmed orders with a delivery date up to today appear here.')}
      </div>
    </section>
    <section class="card">
      <div class="p-4 lg:p-5 border-b border-outline-variant flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 class="font-headline text-headline-md text-on-surface">${esc(t('todays_collections'))}</h2>
          <p class="font-body text-label-md text-on-surface-variant">Payment promises due today or earlier with money still owed.</p>
        </div>
        <a class="link-primary" href="/khata.html">${esc(t('view_all'))}</a>
      </div>
      <div class="divide-y divide-outline-variant">
        ${data.collections.length ? data.collections.map(collectionCard).join('') : emptyState(t('no_collections'), 'Payment follow-ups with a due date up to today appear here.')}
      </div>
    </section>`;
  main.setAttribute('aria-busy', 'false');
  attach();
}

async function load() {
  try {
    state.data = await api('/api/today');
    state.loading = false;
    render();
  } catch (err) {
    state.loading = false;
    main.setAttribute('aria-busy', 'false');
    main.innerHTML = `<div class="card card-pad"><p class="text-error">${esc(err.message)}</p></div>`;
  }
}

function attach() {
  const alertEl = () => document.getElementById('todayAlert');

  main.querySelectorAll('[data-deliver-order]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const orderId = btn.dataset.deliverOrder;
      const commitmentId = btn.dataset.commitmentId;
      setBusy(btn, true, 'Saving…');
      try {
        await api(`/api/orders/${orderId}/status`, { method: 'PATCH', body: { status: 'delivered' } });
        if (commitmentId) {
          try { await api(`/api/commitments/${commitmentId}`, { method: 'PATCH', body: { status: 'done' } }); } catch { /* promise may already be closed by the order update */ }
        }
        toast('Marked as delivered.');
        await load();
      } catch (err) {
        setBusy(btn, false);
        setAlert(alertEl(), err.message, 'error');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    });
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
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    });
  });
}

await load();
