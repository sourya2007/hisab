import { api } from './api.js';
import { getLang, t } from './i18n.js';
import {
  emptyState, esc, formatDate, formatDateTime, inr, initProtectedPage, pageHeading, setAlert, setBusy, statusBadge, toast,
} from './ui.js';

const main = document.getElementById('pageContent');
let session;
try {
  session = await initProtectedPage('overview');
} catch (err) {
  main.innerHTML = `<div class="card card-pad"><p class="text-error">${esc(err.message)}</p></div>`;
  throw err;
}

function greetingKey() {
  const h = new Date().getHours();
  if (h < 12) return 'greeting_morning';
  if (h < 17) return 'greeting_afternoon';
  return 'greeting_evening';
}

function render(s, activity) {
  const owner = session.shop.owner_name || session.user.name || 'there';
  const newest = s.new_messages.newest;
  const messageBanner = newest
    ? `<section class="bg-soft-beige/50 border border-outline-variant rounded-md p-4 lg:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4" aria-label="New message needing attention">
        <div class="flex items-start gap-3 min-w-0">
          <div class="w-10 h-10 rounded bg-surface-container-lowest border border-outline-variant flex items-center justify-center shrink-0 text-terracotta">
            <span class="material-symbols-outlined text-[22px]" aria-hidden="true">chat_bubble</span>
          </div>
          <div class="flex flex-col gap-1 min-w-0">
            <div class="flex flex-wrap items-center gap-2">
              <span class="badge bg-secondary-container text-on-secondary-container">${esc(t('incoming_messages'))}</span>
              <span class="font-body text-label-md text-on-surface-variant">${esc(formatDateTime(newest.received_at))}</span>
            </div>
            <p class="font-title text-title-lg text-on-surface break-words">${esc(newest.customer_name)} — “${esc(newest.body)}”</p>
            <p class="font-body text-body-md text-on-surface-variant">Outstanding ${esc(inr(newest.balance_paise))}${newest.last_order_date ? ` · Last order ${esc(formatDate(newest.last_order_date))}` : ''} · ${s.new_messages.count} new message${s.new_messages.count === 1 ? '' : 's'}</p>
          </div>
        </div>
        <a class="btn-primary shrink-0" href="/repeat-order.html?message_id=${newest.id}">
          <span>${esc(t('process_message'))}</span>
          <span class="material-symbols-outlined text-[20px]" aria-hidden="true">arrow_forward</span>
        </a>
      </section>`
    : '';

  const deliveries = s.today_deliveries.length
    ? s.today_deliveries.map((d) => `<div class="p-4 lg:p-5 flex flex-col gap-3">
        <div class="flex items-start justify-between gap-3">
          <div class="min-w-0">
            <div class="flex flex-wrap items-center gap-2">
              <a class="font-title text-title-md text-on-surface hover:underline" href="/customer.html?id=${d.customer_id}">${esc(d.customer_name)}</a>
              ${d.order_no ? `<span class="font-label text-label-md text-on-surface-variant tabular-nums">#${esc(d.order_no)}</span>` : ''}
              ${d.overdue ? '<span class="badge bg-error-container text-on-error-container">Overdue</span>' : ''}
            </div>
            <p class="font-body text-body-md text-on-surface-variant">${esc(d.items_summary || d.note || 'Delivery promise')}</p>
            <p class="font-body text-label-md text-on-surface-variant mt-1">${esc(d.slot || (d.due_date ? formatDate(d.due_date) : 'Today'))}</p>
          </div>
          ${d.order_status ? statusBadge(d.order_status) : '<span class="badge bg-surface-container text-on-surface-variant">Promise</span>'}
        </div>
        <div class="flex flex-wrap items-center gap-2">
          ${d.order_id ? `<a class="btn-secondary" href="/order.html?id=${d.order_id}">${esc(t('view_order'))}</a>` : ''}
          <button type="button" class="btn-primary" data-deliver-order="${d.order_id ?? ''}" data-deliver-commitment="${d.commitment_id ?? ''}">
            <span class="material-symbols-outlined text-[18px]" aria-hidden="true">check_circle</span>
            <span>${esc(t('mark_delivered'))}</span>
          </button>
        </div>
      </div>`).join('')
    : emptyState(t('no_deliveries'));

  const collections = s.today_collections.length
    ? s.today_collections.map((c) => `<div class="p-4 lg:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div class="min-w-0">
          <div class="flex flex-wrap items-center gap-2">
            <a class="font-title text-title-md text-on-surface hover:underline" href="/customer.html?id=${c.customer_id}">${esc(c.customer_name)}</a>
            ${c.overdue ? '<span class="badge bg-error-container text-on-error-container">Overdue</span>' : ''}
          </div>
          <p class="font-body text-body-md text-on-surface-variant">${c.order_no ? `#${esc(c.order_no)} · ` : ''}${esc(c.note || 'Payment follow-up')}</p>
        </div>
        <div class="flex flex-wrap items-center gap-2 sm:justify-end">
          <span class="font-title text-title-lg amount text-terracotta">${esc(inr(c.amount_paise))}</span>
          <a class="btn-ghost" href="/reminder.html?customer_id=${c.customer_id}${c.order_id ? `&order_id=${c.order_id}` : ''}">Remind</a>
          <a class="btn-primary" href="/record-payment.html?customer_id=${c.customer_id}${c.order_id ? `&order_id=${c.order_id}` : ''}">${esc(t('record_payment'))}</a>
        </div>
      </div>`).join('')
    : emptyState(t('no_collections'));

  const metric = (href, label, value, detail, icon, iconCls) => `<a class="card p-5 flex flex-col justify-between gap-2 hover:bg-surface-container-low transition-colors" href="${href}">
      <div class="flex items-center justify-between gap-2">
        <span class="font-label text-label-lg text-on-surface-variant">${esc(label)}</span>
        <span class="material-symbols-outlined text-[20px] ${iconCls}" aria-hidden="true">${icon}</span>
      </div>
      <p class="font-headline text-display-lg text-on-surface amount">${esc(value)}</p>
      <p class="font-body text-label-md text-on-surface-variant">${esc(detail)}</p>
    </a>`;

  const activityHtml = activity.length
    ? activity.map((a) => {
        const icon = a.type === 'payment' ? 'payments' : a.type === 'charge' ? 'receipt_long' : a.type === 'message' ? 'chat_bubble' : a.type === 'order' ? 'edit_note' : 'tune';
        const amount = a.amount_paise !== undefined ? `<span class="font-label text-label-lg amount shrink-0 ${a.amount_paise < 0 ? 'text-success' : 'text-on-surface'}">${esc(inr(a.amount_paise))}</span>` : '';
        return `<div class="p-4 flex items-start gap-3">
          <span class="w-9 h-9 rounded bg-surface-container-low flex items-center justify-center text-primary shrink-0"><span class="material-symbols-outlined text-[19px]" aria-hidden="true">${icon}</span></span>
          <div class="min-w-0 flex-1">
            <p class="font-label text-label-lg text-on-surface">${esc(a.title)}</p>
            <p class="font-body text-body-md text-on-surface-variant break-words">${esc(a.detail)}</p>
            <p class="font-body text-label-md text-on-surface-variant mt-1">${esc(formatDateTime(a.created_at))}</p>
          </div>
          ${amount}
        </div>`;
      }).join('')
    : emptyState('No activity yet.');

  main.innerHTML = `
    ${pageHeading(t(greetingKey(), { name: owner }), t('dash_sub'), `
      <a class="btn-secondary" href="/record-payment.html"><span class="material-symbols-outlined text-[20px] text-primary" aria-hidden="true">payments</span>${esc(t('record_payment'))}</a>
      <a class="btn-primary" href="/new-order.html"><span class="material-symbols-outlined text-[20px]" aria-hidden="true">add</span>${esc(t('new_order'))}</a>
    `)}
    <div id="dashAlert" hidden></div>
    ${messageBanner}
    <section aria-label="Today's summary" class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-stretch">
      ${metric('/today.html', t('metric_deliver'), String(s.orders_to_deliver.count), `${s.orders_to_deliver.ready} ready · ${s.orders_to_deliver.packing} packing`, 'local_shipping', 'text-primary')}
      ${metric('/today.html#collections', t('metric_collect'), inr(s.money_to_collect_today.total_paise), `${s.money_to_collect_today.customers_count} customer${s.money_to_collect_today.customers_count === 1 ? '' : 's'} due today`, 'payments', 'text-terracotta')}
      ${metric('/khata.html', t('metric_outstanding'), inr(s.total_outstanding.total_paise), `Across ${s.total_outstanding.active_khatas} active khata${s.total_outstanding.active_khatas === 1 ? '' : 's'}`, 'account_balance_wallet', 'text-secondary')}
      ${metric('/orders.html#messages', t('metric_messages'), String(s.new_messages.count), s.new_messages.count ? 'Tap to review messages' : 'All caught up', 'mark_chat_unread', 'text-primary')}
    </section>
    <div class="grid grid-cols-1 lg:grid-cols-2 gap-6">
      <section class="card flex flex-col">
        <div class="p-5 border-b border-outline-variant flex items-center justify-between gap-3">
          <div>
            <h2 class="font-headline text-headline-md text-on-surface">${esc(t('todays_deliveries'))}</h2>
            <p class="font-body text-label-md text-on-surface-variant">${esc(formatDate(s.date))}</p>
          </div>
          <a class="link-primary" href="/today.html">${esc(t('view_all'))}</a>
        </div>
        <div class="divide-y divide-outline-variant">${deliveries}</div>
      </section>
      <section class="card flex flex-col" id="collections">
        <div class="p-5 border-b border-outline-variant flex items-center justify-between gap-3">
          <div>
            <h2 class="font-headline text-headline-md text-on-surface">${esc(t('todays_collections'))}</h2>
            <p class="font-body text-label-md text-on-surface-variant">${esc(formatDate(s.date))}</p>
          </div>
          <a class="link-primary" href="/today.html#collections">${esc(t('view_all'))}</a>
        </div>
        <div class="divide-y divide-outline-variant">${collections}</div>
      </section>
    </div>
    <section class="card">
      <div class="p-5 border-b border-outline-variant">
        <h2 class="font-headline text-headline-md text-on-surface">Recent activity</h2>
        <p class="font-body text-label-md text-on-surface-variant">Payments, charges, drafts and messages across your shop.</p>
      </div>
      <div class="divide-y divide-outline-variant">${activityHtml}</div>
    </section>`;

  main.setAttribute('aria-busy', 'false');
  main.querySelectorAll('[data-deliver-order], [data-deliver-commitment]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const orderId = btn.dataset.deliverOrder;
      const commitmentId = btn.dataset.deliverCommitment;
      setBusy(btn, true, 'Saving…');
      try {
        if (orderId) await api(`/api/orders/${orderId}/status`, { method: 'POST', body: { status: 'delivered' } });
        else if (commitmentId) await api(`/api/commitments/${commitmentId}`, { method: 'PATCH', body: { status: 'done' } });
        toast('Marked delivered.');
        await load();
      } catch (err) {
        setBusy(btn, false);
        setAlert(document.getElementById('dashAlert'), err.message, 'error');
        toast(err.message, 'error');
      }
    });
  });
}

async function load() {
  try {
    const [summary, act] = await Promise.all([api('/api/dashboard/summary'), api('/api/dashboard/activity')]);
    render(summary, act.activity || []);
  } catch (err) {
    main.setAttribute('aria-busy', 'false');
    main.innerHTML = `<div class="card card-pad"><p class="text-error">${esc(err.message)}</p></div>`;
  }
}

if (session) await load();
