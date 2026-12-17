import { api } from './api.js';
import { getLang, setLang, t } from './i18n.js';

if (typeof document !== 'undefined' && !document.querySelector('link[rel~="icon"]')) {
  const icon = document.createElement('link');
  icon.rel = 'icon';
  icon.type = 'image/svg+xml';
  icon.href = '/assets/images/alpana-motif.svg';
  document.head.appendChild(icon);
}

export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function inr(paise) {
  const value = Number(paise) || 0;
  const abs = Math.abs(value) / 100;
  const formatted = abs.toLocaleString('en-IN', {
    minimumFractionDigits: Number.isInteger(abs) ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return `${value < 0 ? '−' : ''}₹${formatted}`;
}

export function formatQty(qty) {
  const n = Number(qty) || 0;
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 1000) / 1000);
}

export function unitLabel(unit) {
  return { litre: 'L', gram: 'g', piece: 'pcs', packet: 'packet' }[unit] || unit || '';
}

export function qtyUnit(qty, unit) {
  return `${formatQty(qty)} ${unitLabel(unit)}`.trim();
}

export function formatDate(dateStr) {
  if (!dateStr) return '—';
  const raw = String(dateStr).slice(0, 10);
  const d = new Date(`${raw}T00:00:00`);
  if (Number.isNaN(d.getTime())) return String(dateStr);
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function formatDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) + ' · ' +
    d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}

export function todayInput() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const STATUS_META = {
  draft: { label: 'Draft', icon: 'edit_note', cls: 'bg-surface-container text-on-surface-variant border-outline-variant' },
  confirmed: { label: 'Confirmed', icon: 'check_circle', cls: 'bg-primary-container text-on-primary-container border-primary-container' },
  ready: { label: 'Ready', icon: 'inventory_2', cls: 'bg-primary-container text-on-primary-container border-primary-container' },
  out_for_delivery: { label: 'Out for delivery', icon: 'local_shipping', cls: 'bg-warning-container text-on-warning-container border-warning-container' },
  delivered: { label: 'Delivered', icon: 'done_all', cls: 'bg-success-container text-on-success-container border-success-container' },
  cancelled: { label: 'Cancelled', icon: 'cancel', cls: 'bg-error-container text-on-error-container border-error-container' },
};

export function statusBadge(status) {
  const meta = STATUS_META[status] || { label: status, icon: 'info', cls: 'bg-surface-container text-on-surface-variant border-outline-variant' };
  return `<span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-sm border font-label text-label-md shrink-0 ${meta.cls}">
    <span class="material-symbols-outlined text-[16px]" aria-hidden="true">${meta.icon}</span>${esc(meta.label)}</span>`;
}

export function paymentBadge(order) {
  if (order.status === 'draft') return '<span class="inline-flex items-center px-2.5 py-1 rounded-sm bg-surface-container text-on-surface-variant font-label text-label-md">Not charged yet</span>';
  if (order.paid_paise <= 0) return '<span class="inline-flex items-center px-2.5 py-1 rounded-sm bg-error-container text-on-error-container font-label text-label-md">Unpaid</span>';
  if (order.remaining_paise <= 0) return '<span class="inline-flex items-center px-2.5 py-1 rounded-sm bg-success-container text-on-success-container font-label text-label-md">Paid</span>';
  return '<span class="inline-flex items-center px-2.5 py-1 rounded-sm bg-warning-container text-on-warning-container font-label text-label-md">Part paid</span>';
}

export function readQtyInput(value) {
  const n = Number(String(value).trim());
  return Number.isFinite(n) && n > 0 ? Math.round(n * 1000) / 1000 : null;
}

export function rupeesToPaise(value) {
  const cleaned = String(value ?? '').replace(/[₹,\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const [whole, frac = ''] = cleaned.split('.');
  return Number(whole) * 100 + Number((frac + '00').slice(0, 2));
}

export function paiseToRupeesInput(paise) {
  const v = (Number(paise) || 0) / 100;
  return Number.isInteger(v) ? String(v) : v.toFixed(2);
}

export function emptyState(title, detail = '') {
  return `<div class="p-8 text-center flex flex-col items-center gap-2">
    <span class="material-symbols-outlined text-[32px] text-on-surface-variant" aria-hidden="true">inbox</span>
    <p class="font-title text-title-md text-on-surface">${esc(title)}</p>
    ${detail ? `<p class="font-body text-body-md text-on-surface-variant max-w-md">${esc(detail)}</p>` : ''}
  </div>`;
}

export function alertBox(message, kind = 'error') {
  const cls = kind === 'error'
    ? 'bg-error-container text-on-error-container border-error'
    : kind === 'warning'
      ? 'bg-warning-container text-on-warning-container border-warning-container'
      : 'bg-primary-container text-on-primary-container border-primary-container';
  const icon = kind === 'error' ? 'error' : kind === 'warning' ? 'warning' : 'info';
  return `<div class="flex items-start gap-2.5 p-3.5 rounded border font-body text-body-md ${cls}" role="${kind === 'error' ? 'alert' : 'status'}">
    <span class="material-symbols-outlined text-[20px] shrink-0 mt-0.5" aria-hidden="true">${icon}</span>
    <div class="min-w-0 break-words">${message}</div>
  </div>`;
}

export function setAlert(el, message, kind = 'error') {
  if (!el) return;
  if (!message) { el.hidden = true; el.innerHTML = ''; return; }
  el.hidden = false;
  el.innerHTML = alertBox(esc(message), kind);
}

export function toast(message, kind = 'success') {
  document.getElementById('hisabToast')?.remove();
  const el = document.createElement('div');
  el.id = 'hisabToast';
  el.setAttribute('role', 'status');
  el.className = `fixed left-1/2 -translate-x-1/2 bottom-28 z-50 max-w-[92vw] px-4 py-3 rounded-md border shadow-lg font-label text-label-lg ${
    kind === 'error' ? 'bg-error-container text-on-error-container border-error' : 'bg-primary text-on-primary border-primary'}`;
  el.textContent = message;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 3600);
}

export function setBusy(button, busy, busyLabel = 'Working…') {
  if (!button) return;
  if (busy) {
    if (!button.dataset.originalHtml) button.dataset.originalHtml = button.innerHTML;
    button.disabled = true;
    button.classList.add('opacity-60');
    button.textContent = busyLabel;
  } else {
    button.disabled = false;
    button.classList.remove('opacity-60');
    if (button.dataset.originalHtml) {
      button.innerHTML = button.dataset.originalHtml;
      delete button.dataset.originalHtml;
    }
  }
}

export function debounce(fn, ms = 250) {
  let timer;
  return (...args) => { clearTimeout(timer); timer = setTimeout(() => fn(...args), ms); };
}

/** Fetches the session, applies preferences, and redirects when unauthenticated/not onboarded. */
export async function requireSession() {
  let session;
  try {
    session = await api('/api/auth/me');
  } catch (err) {
    if (err.status === 401) {
      location.replace('/index.html');
      return new Promise(() => {});
    }
    throw err;
  }
  document.documentElement.dataset.textSize = session.shop.text_size === 'large' ? 'large' : 'normal';
  if (!localStorage.getItem('hisab_lang') && session.shop.language) setLang(session.shop.language);
  if (!session.shop.onboarding_complete) {
    location.replace('/onboarding.html');
    return new Promise(() => {});
  }
  return session;
}

const DOCK_ACTIVE_MAP = {
  overview: 'overview', orders: 'orders', 'repeat-order': 'orders', order: 'orders', 'new-order': 'orders',
  today: 'today', reminder: 'today', customers: 'customers', customer: 'customers',
  khata: 'khata', 'record-payment': 'khata',
};

/** Fetches the session, mounts header + dock, and returns the session. */
export async function initProtectedPage(activePage) {
  const session = await requireSession();
  mountShell(activePage, session);
  return session;
}

export function mountShell(activePage, session) {
  const header = document.getElementById('app-header');
  const dock = document.getElementById('app-dock');
  const shop = session.shop;
  const owner = shop.owner_name || session.user.name || 'Owner';
  const initial = owner.trim().charAt(0).toUpperCase() || 'H';
  const lang = getLang();

  if (header) {
    header.innerHTML = `<header class="bg-surface-container-lowest border-b border-outline-variant px-4 lg:px-6 min-h-16 flex flex-wrap items-center justify-between gap-3 py-2">
      <div class="flex items-center gap-3 min-w-0">
        <a href="/dashboard.html" class="flex items-center gap-2.5 min-w-0" aria-label="Hisab home">
          <span class="w-9 h-9 rounded-md bg-primary text-on-primary flex items-center justify-center shrink-0" aria-hidden="true"><span class="material-symbols-outlined text-[21px]">menu_book</span></span>
          <span class="min-w-0">
            <span class="block font-title text-title-md text-on-surface truncate">${esc(shop.name)}</span>
            <span class="block font-body text-label-md text-on-surface-variant truncate">${esc(shop.city || 'Neighbourhood shop')}</span>
          </span>
        </a>
      </div>
      <div class="flex items-center gap-2 sm:gap-3 flex-wrap">
        <div class="relative hidden md:block w-56 lg:w-64">
          <span aria-hidden="true" class="material-symbols-outlined text-[20px] text-on-surface-variant absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none">search</span>
          <input id="headerSearch" class="w-full min-h-12 pl-10 pr-3 py-2 rounded bg-surface border border-outline-variant text-body-md text-on-surface placeholder:text-on-surface-variant focus:border-primary" placeholder="${esc(t('search_placeholder'))}" type="search" aria-label="${esc(t('search_placeholder'))}"/>
        </div>
        <div aria-label="Language switcher" class="inline-flex rounded border border-outline-variant bg-surface p-0.5" role="group">
          ${['en', 'bn', 'hi'].map((code) => `<button type="button" data-lang-btn="${code}" class="px-2.5 py-1.5 rounded-sm font-label text-label-md ${lang === code ? 'bg-primary text-on-primary' : 'text-on-surface hover:bg-surface-container-low'}">${{ en: 'EN', bn: 'বাংলা', hi: 'हिन्दी' }[code]}</button>`).join('')}
        </div>
        <a aria-label="${esc(t('notifications'))}" class="relative inline-flex items-center justify-center w-12 h-12 rounded border border-outline-variant bg-surface-container-lowest text-on-surface hover:bg-surface-container-low" href="/orders.html">
          <span aria-hidden="true" class="material-symbols-outlined text-[22px]">notifications</span>
          <span class="w-2 h-2 rounded-full bg-terracotta absolute top-3 right-3"></span>
        </a>
        <a class="hidden sm:inline-flex items-center gap-2 min-h-12 px-3 rounded border border-outline-variant bg-surface-container-lowest hover:bg-surface-container-low" href="/settings.html">
          <span class="w-7 h-7 rounded-full bg-primary text-on-primary flex items-center justify-center font-label text-label-md">${esc(initial)}</span>
          <span class="font-label text-label-md text-on-surface">${esc(owner)}</span>
        </a>
        <a class="inline-flex items-center justify-center gap-2 min-h-12 px-4 py-2.5 rounded bg-primary text-on-primary font-label text-label-lg hover:opacity-95" href="/new-order.html">
          <span aria-hidden="true" class="material-symbols-outlined text-[20px]">add</span>
          <span>${esc(t('new_order'))}</span>
        </a>
      </div>
    </header>`;

    header.querySelectorAll('[data-lang-btn]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const next = btn.dataset.langBtn;
        if (next === getLang()) return;
        setLang(next);
        try { await api('/api/settings', { method: 'PATCH', body: { language: next } }); } catch { /* language still applies locally */ }
        location.reload();
      });
    });
    const search = header.querySelector('#headerSearch');
    search?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const q = search.value.trim();
        location.href = `/customers.html${q ? `?search=${encodeURIComponent(q)}` : ''}`;
      }
    });
  }

  if (dock) {
    const mapped = DOCK_ACTIVE_MAP[activePage] || '';
    const moreActive = ['products', 'settings', 'memory'].includes(activePage);
    const item = (dockName, href, icon, label) => `<a class="hisab-dock-item ${mapped === dockName ? 'is-active' : ''}" data-dock="${dockName}" href="${href}" ${mapped === dockName ? 'aria-current="page"' : ''}>
      <span class="material-symbols-outlined" aria-hidden="true">${icon}</span><span>${esc(label)}</span></a>`;
    dock.innerHTML = `<nav class="hisab-dock" aria-label="Primary navigation">
        ${item('overview', '/dashboard.html', 'space_dashboard', t('nav_overview'))}
        ${item('orders', '/orders.html', 'receipt_long', t('nav_orders'))}
        ${item('today', '/today.html', 'today', t('nav_today'))}
        <a class="hisab-dock-add" href="/new-order.html" aria-label="${esc(t('new_order'))}" title="${esc(t('new_order'))}">
          <span class="material-symbols-outlined" aria-hidden="true">add</span>
        </a>
        ${item('customers', '/customers.html', 'group', t('nav_customers'))}
        ${item('khata', '/khata.html', 'account_balance_wallet', t('nav_khata'))}
        <div class="hisab-dock-more-wrap">
          <button type="button" class="hisab-dock-item hisab-dock-more ${moreActive ? 'is-active' : ''}" aria-expanded="false" aria-haspopup="true">
            <span class="material-symbols-outlined" aria-hidden="true">more_horiz</span><span>${esc(t('nav_more'))}</span>
          </button>
          <div class="hisab-more-menu" hidden>
            <a href="/products.html" class="${activePage === 'products' ? 'bg-surface-container-low text-primary' : ''}"><span class="material-symbols-outlined" aria-hidden="true">inventory_2</span>${esc(t('nav_products'))}</a>
            <a href="/settings.html" class="${activePage === 'settings' ? 'bg-surface-container-low text-primary' : ''}"><span class="material-symbols-outlined" aria-hidden="true">settings</span>${esc(t('nav_settings'))}</a>
            <a href="/memory.html" class="${activePage === 'memory' ? 'bg-surface-container-low text-primary' : ''}"><span class="material-symbols-outlined" aria-hidden="true">neurology</span>${esc(t('nav_memory'))}</a>
          </div>
        </div>
      </nav>`;

    const more = dock.querySelector('.hisab-dock-more');
    const menu = dock.querySelector('.hisab-more-menu');
    if (more && menu) {
      const close = () => { more.setAttribute('aria-expanded', 'false'); menu.hidden = true; };
      more.addEventListener('click', (e) => {
        e.stopPropagation();
        const open = more.getAttribute('aria-expanded') === 'true';
        more.setAttribute('aria-expanded', String(!open));
        menu.hidden = open;
      });
      document.addEventListener('click', (e) => { if (!dock.contains(e.target)) close(); });
      document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { close(); more.focus(); } });
    }
  }
}

/** Shared header block used at the top of every page main. */
export function pageHeading(title, subtitle, actionsHtml = '') {
  return `<div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
    <div>
      <h1 class="font-headline text-display-lg text-on-surface">${esc(title)}</h1>
      <p class="font-body text-body-lg text-on-surface-variant">${esc(subtitle)}</p>
    </div>
    ${actionsHtml ? `<div class="flex flex-wrap items-center gap-3">${actionsHtml}</div>` : ''}
  </div>`;
}
