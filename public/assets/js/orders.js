import { api } from './api.js';
import { t } from './i18n.js';
import {
  emptyState, esc, formatDate, formatDateTime, inr, initProtectedPage, pageHeading, paymentBadge, setAlert, statusBadge,
} from './ui.js';

const main = document.getElementById('pageContent');
let session;
try {
  session = await initProtectedPage('orders');
} catch (err) {
  main.innerHTML = `<div class="card card-pad"><p class="text-error">${esc(err.message)}</p></div>`;
  throw err;
}

let allOrders = [];
let activeFilter = new URLSearchParams(location.search).get('status') || 'all';

const FILTERS = ['all', 'draft', 'confirmed', 'ready', 'out_for_delivery', 'delivered', 'cancelled'];
const FILTER_LABELS = {
  all: 'All', draft: 'Drafts', confirmed: 'Confirmed', ready: 'Ready', out_for_delivery: 'Out for delivery', delivered: 'Delivered', cancelled: 'Cancelled',
};

function ordersHtml() {
  const rows = activeFilter === 'all' ? allOrders : allOrders.filter((o) => o.status === activeFilter);
  if (rows.length === 0) return emptyState(t('no_orders'), 'Try another status filter or create a new order.');
  return rows.map((o) => `<div class="p-4 lg:p-5 flex flex-col gap-3">
    <div class="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
      <div class="min-w-0">
        <div class="flex flex-wrap items-center gap-2">
          <a class="font-title text-title-md text-on-surface hover:underline" href="/order.html?id=${o.id}">${esc(o.customer_name)}</a>
          <span class="font-label text-label-md text-on-surface-variant tabular-nums">#${esc(o.order_no)}</span>
          ${statusBadge(o.status)}
          ${paymentBadge(o)}
        </div>
        <p class="font-body text-body-md text-on-surface-variant mt-1">${o.items.map((i) => `${esc(i.name)} ${esc(i.qty)} ${esc(i.unit)}`).join(', ')}</p>
        <p class="font-body text-label-md text-on-surface-variant mt-1">Ordered ${esc(formatDate(o.order_date))}${o.delivery_date ? ` · Delivery ${esc(formatDate(o.delivery_date))}` : ''}${o.source_message ? ' · From customer message' : ''}</p>
      </div>
      <div class="flex flex-col sm:items-end gap-1 shrink-0">
        <span class="font-title text-title-lg text-on-surface amount">${esc(inr(o.total_paise))}</span>
        ${o.status !== 'draft' && o.remaining_paise > 0 ? `<span class="font-body text-label-md text-terracotta">${esc(inr(o.remaining_paise))} due</span>` : ''}
        <a class="link-primary" href="/order.html?id=${o.id}">Open order →</a>
      </div>
    </div>
  </div>`).join('');
}

function render(messages) {
  const newMessages = messages.filter((m) => m.status === 'new');
  const processedMessages = messages.filter((m) => m.status !== 'new');
  const messageCard = (m) => `<div class="p-4 lg:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
      <div class="flex items-start gap-3 min-w-0">
        <span class="w-10 h-10 rounded bg-surface-container-low flex items-center justify-center text-terracotta shrink-0">
          <span class="material-symbols-outlined text-[21px]" aria-hidden="true">chat_bubble</span>
        </span>
        <div class="min-w-0">
          <div class="flex flex-wrap items-center gap-2">
            <a class="font-title text-title-md text-on-surface hover:underline" href="/customer.html?id=${m.customer_id}">${esc(m.customer_name)}</a>
            <span class="font-body text-label-md text-on-surface-variant">${esc(formatDateTime(m.received_at))}</span>
            ${m.status === 'new' ? '<span class="badge bg-secondary-container text-on-secondary-container">New</span>' : '<span class="badge bg-success-container text-on-success-container">Processed</span>'}
          </div>
          <p class="font-body text-body-md text-on-surface mt-1 break-words">“${esc(m.body)}”</p>
          ${m.order_id ? `<p class="font-body text-label-md text-on-surface-variant mt-1">Draft/order ${esc(m.order_no || '#' + m.order_id)}</p>` : ''}
        </div>
      </div>
      <div class="flex flex-wrap gap-2 shrink-0">
        ${m.status === 'new'
          ? `<a class="btn-primary" href="/repeat-order.html?message_id=${m.id}"><span>${esc(t('process_message'))}</span><span class="material-symbols-outlined text-[19px]" aria-hidden="true">arrow_forward</span></a>`
          : m.order_id ? `<a class="btn-secondary" href="/order.html?id=${m.order_id}">${esc(t('view_order'))}</a>` : ''}
      </div>
    </div>`;

  main.innerHTML = `
    ${pageHeading(t('inbox_title'), t('inbox_sub'), `
      <a class="btn-secondary" href="/repeat-order.html">${esc(t('process_message'))}</a>
      <a class="btn-primary" href="/new-order.html"><span class="material-symbols-outlined text-[20px]" aria-hidden="true">add</span>${esc(t('new_order'))}</a>
    `)}
    <div id="ordersAlert" hidden></div>
    <section class="card" id="messages">
      <div class="p-5 border-b border-outline-variant flex items-center justify-between gap-3">
        <div>
          <h2 class="font-headline text-headline-md text-on-surface">${esc(t('incoming_messages'))}</h2>
          <p class="font-body text-label-md text-on-surface-variant">${newMessages.length} new · ${processedMessages.length} processed</p>
        </div>
      </div>
      <div class="divide-y divide-outline-variant">
        ${newMessages.length ? newMessages.map(messageCard).join('') : emptyState(t('no_messages'))}
        ${processedMessages.map(messageCard).join('')}
      </div>
    </section>
    <section class="card">
      <div class="p-5 border-b border-outline-variant flex flex-col gap-3">
        <div>
          <h2 class="font-headline text-headline-md text-on-surface">${esc(t('all_orders'))}</h2>
          <p class="font-body text-label-md text-on-surface-variant">${allOrders.length} order${allOrders.length === 1 ? '' : 's'} in your shop</p>
        </div>
        <div class="flex flex-wrap gap-2" role="group" aria-label="Filter orders by status">
          ${FILTERS.map((f) => `<button type="button" data-filter="${f}" class="px-3 py-1.5 rounded-sm font-label text-label-md border ${activeFilter === f ? 'bg-primary text-on-primary border-primary' : 'bg-surface-container-lowest text-on-surface border-outline-variant hover:bg-surface-container-low'}">${esc(FILTER_LABELS[f])}</button>`).join('')}
        </div>
      </div>
      <div class="divide-y divide-outline-variant" id="ordersList">${ordersHtml()}</div>
    </section>`;

  main.setAttribute('aria-busy', 'false');
  main.querySelectorAll('[data-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeFilter = btn.dataset.filter;
      main.querySelectorAll('[data-filter]').forEach((b) => {
        const on = b.dataset.filter === activeFilter;
        b.className = `px-3 py-1.5 rounded-sm font-label text-label-md border ${on ? 'bg-primary text-on-primary border-primary' : 'bg-surface-container-lowest text-on-surface border-outline-variant hover:bg-surface-container-low'}`;
      });
      document.getElementById('ordersList').innerHTML = ordersHtml();
    });
  });
}

try {
  const [msgRes, ordRes] = await Promise.all([api('/api/messages'), api('/api/orders')]);
  allOrders = ordRes.orders || [];
  render(msgRes.messages || []);
} catch (err) {
  main.setAttribute('aria-busy', 'false');
  setAlert(document.getElementById('ordersAlert'), err.message, 'error');
  main.innerHTML = `<div class="card card-pad"><p class="text-error">${esc(err.message)}</p></div>`;
}
