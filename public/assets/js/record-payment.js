import { api } from './api.js';
import { t } from './i18n.js';
import {
  emptyState, esc, formatDate, formatDateTime, inr, initProtectedPage, pageHeading, rupeesToPaise, setAlert, setBusy, toast,
} from './ui.js';

const main = document.getElementById('pageContent');
const params = new URLSearchParams(location.search);
let session;
try {
  session = await initProtectedPage('record-payment');
} catch (err) {
  main.innerHTML = `<div class="card card-pad"><p class="text-error">${esc(err.message)}</p></div>`;
  throw err;
}

const initialCustomerId = Number(params.get('customer_id')) || null;
const initialOrderId = Number(params.get('order_id')) || null;
const state = {
  customers: [],
  selectedCustomerId: initialCustomerId,
  selectedOrderId: initialOrderId,
  detail: null,
  payments: [],
  result: null,
  loading: true,
};

const METHOD_LABEL = { cash: 'Cash', upi: 'UPI', bank_transfer: 'Bank transfer', other: 'Other' };
const MEMORY_META = {
  synced: { label: 'Memory synced', cls: 'bg-success-container text-on-success-container' },
  pending: { label: 'Memory queued', cls: 'bg-warning-container text-on-warning-container' },
  unavailable: { label: 'Memory unavailable', cls: 'bg-warning-container text-on-warning-container' },
  skipped: { label: 'Memory OFF', cls: 'bg-surface-container text-on-surface-variant' },
};

function render() {
  const c = state.detail;
  const balance = c ? c.balance_paise : 0;
  const canPay = Boolean(c && balance > 0);
  const openOrders = c ? c.open_orders || [] : [];
  const selectedOrder = state.selectedOrderId && openOrders.some((o) => o.id === state.selectedOrderId) ? state.selectedOrderId : '';
  state.selectedOrderId = selectedOrder || null;
  const orderRemaining = selectedOrder ? openOrders.find((o) => o.id === selectedOrder)?.remaining_paise : null;

  const resultHtml = state.result ? (() => {
    const mem = MEMORY_META[state.result.memory?.status] || MEMORY_META.pending;
    const p = state.result.payment;
    return `<section class="card card-pad flex flex-col gap-3" role="status" aria-label="Payment recorded">
      <div class="flex items-start gap-3">
        <span class="material-symbols-outlined text-[26px] text-success shrink-0" aria-hidden="true">check_circle</span>
        <div>
          <h2 class="font-headline text-headline-md text-on-surface">Payment of ${esc(inr(p.amount_paise))} recorded</h2>
          <p class="font-body text-body-md text-on-surface-variant">${esc(METHOD_LABEL[p.method] || p.method)} · ${esc(formatDate(p.paid_at))}${state.result.order_no ? ` · Order #${esc(state.result.order_no)}` : ' · General khata payment'}${p.note ? ` · ${esc(p.note)}` : ''}</p>
        </div>
      </div>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div class="p-3 rounded bg-surface-container-low"><p class="font-body text-label-md text-on-surface-variant">Customer balance now</p><p class="font-title text-title-lg amount ${state.result.customer_balance_paise > 0 ? 'text-terracotta' : 'text-success'}">${esc(inr(state.result.customer_balance_paise))}</p></div>
        ${state.result.order_remaining_paise !== null && state.result.order_remaining_paise !== undefined ? `<div class="p-3 rounded bg-surface-container-low"><p class="font-body text-label-md text-on-surface-variant">Order remaining</p><p class="font-title text-title-lg amount">${esc(inr(state.result.order_remaining_paise))}</p></div>` : ''}
      </div>
      <div class="flex items-start gap-2 p-3 rounded ${mem.cls} font-body text-body-md">
        <span class="material-symbols-outlined text-[20px] shrink-0" aria-hidden="true">neurology</span>
        <div><strong class="font-label">${esc(mem.label)}</strong><div>${esc(state.result.memory?.detail || '')}</div></div>
      </div>
      <div class="flex flex-wrap gap-2">
        ${state.selectedCustomerId ? `<a class="btn-secondary" href="/customer.html?id=${state.selectedCustomerId}">Open customer khata</a>` : ''}
        <a class="btn-ghost" href="/khata.html">Back to khata</a>
      </div>
    </section>`;
  })() : '';

  const formHtml = !c ? `<div class="card card-pad">${emptyState('Choose a customer to record a payment.', 'Add a customer first if the list is empty.')}</div>` : `
    <form id="paymentForm" class="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start" novalidate>
      <section class="card card-pad lg:col-span-2 flex flex-col gap-4">
        <div>
          <h2 class="font-headline text-headline-md text-on-surface">Payment details</h2>
          <p class="font-body text-label-md text-on-surface-variant">Recorded in one database transaction with its khata ledger entry.</p>
        </div>
        <div class="field">
          <label class="label" for="payCustomer">Customer</label>
          <select id="payCustomer" class="input" ${state.loading ? 'disabled' : ''}>
            ${state.customers.map((cu) => `<option value="${cu.id}" ${cu.id === state.selectedCustomerId ? 'selected' : ''}>${esc(cu.name)}${cu.phone ? ` · ${esc(cu.phone)}` : ''} — ${esc(inr(cu.balance_paise))} due</option>`).join('')}
          </select>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div class="field">
            <label class="label" for="payOrder">Apply to</label>
            <select id="payOrder" class="input" ${!canPay || openOrders.length === 0 ? 'disabled' : ''}>
              <option value="">General khata payment${openOrders.length === 0 ? ' (no open orders)' : ''}</option>
              ${openOrders.map((o) => `<option value="${o.id}" ${o.id === selectedOrder ? 'selected' : ''}>Order #${esc(o.order_no)} — ${esc(inr(o.remaining_paise))} remaining</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label class="label" for="payMethod">Method</label>
            <select id="payMethod" class="input">
              <option value="cash">Cash</option>
              <option value="upi" selected>UPI</option>
              <option value="bank_transfer">Bank transfer</option>
              <option value="other">Other</option>
            </select>
          </div>
          <div class="field">
            <label class="label" for="payAmount">Amount (₹)</label>
            <input id="payAmount" class="input text-right tabular-nums text-title-md" type="text" inputmode="decimal" autocomplete="off" placeholder="0.00" ${canPay ? '' : 'disabled'}/>
            ${canPay ? `<div class="flex flex-wrap gap-2 mt-2">
              ${orderRemaining ? `<button type="button" class="btn-ghost min-h-8 px-2 py-1" data-fill-amount="${orderRemaining / 100}">Fill order due ${esc(inr(orderRemaining))}</button>` : ''}
              <button type="button" class="btn-ghost min-h-8 px-2 py-1" data-fill-amount="${balance / 100}">Full balance ${esc(inr(balance))}</button>
            </div>` : ''}
          </div>
          <div class="field">
            <label class="label" for="payDate">Payment date</label>
            <input id="payDate" class="input" type="date" value="${esc(new Date().toISOString().slice(0, 10))}" ${canPay ? '' : 'disabled'}/>
          </div>
        </div>
        <div class="field">
          <label class="label" for="payNote">Note <span class="font-normal text-on-surface-variant">(optional)</span></label>
          <input id="payNote" class="input" type="text" maxlength="500" placeholder="e.g. UPI reference or part payment" ${canPay ? '' : 'disabled'}/>
        </div>
        ${!canPay ? `<div class="p-3 rounded bg-warning-container text-on-warning-container font-body text-body-md" role="status">${esc(c.name)} has no outstanding balance, so there is nothing to collect right now.</div>` : `<button type="submit" id="submitPaymentBtn" class="btn-primary w-full sm:w-auto sm:self-start"><span class="material-symbols-outlined text-[20px]" aria-hidden="true">payments</span>Record ${esc(inr(balance))} max</button>`}
      </section>
      <aside class="flex flex-col gap-6 lg:sticky lg:top-24">
        <section class="card card-pad flex flex-col gap-3">
          <h2 class="font-headline text-headline-md text-on-surface">Khata summary</h2>
          <div>
            <p class="font-body text-label-md text-on-surface-variant">Outstanding balance</p>
            <p class="font-headline text-display-lg amount ${balance > 0 ? 'text-terracotta' : 'text-success'}">${esc(inr(balance))}</p>
          </div>
          <p class="font-body text-body-md text-on-surface-variant">${c.orders_count} order${c.orders_count === 1 ? '' : 's'} · ${openOrders.length} open with balance</p>
          ${c.phone ? `<p class="font-body text-body-md text-on-surface">${esc(c.phone)}</p>` : ''}
          <a class="link-primary" href="/customer.html?id=${c.id}">View full khata</a>
        </section>
        <section class="card card-pad flex flex-col gap-2">
          <h2 class="font-headline text-headline-md text-on-surface">Payment rules</h2>
          <ul class="list-disc pl-5 font-body text-body-md text-on-surface-variant flex flex-col gap-1">
            <li>Amounts are saved as whole paise.</li>
            <li>A payment cannot exceed the order or khata balance.</li>
            <li>The balance is recomputed from the ledger after saving.</li>
            <li>Each payment is saved as dated memory and corrects the order memory in Geniffy.</li>
          </ul>
        </section>
      </aside>
    </form>`;

  const paymentsHtml = state.payments.length
    ? state.payments.map((p) => `<div class="p-4 flex items-start justify-between gap-3">
        <div class="min-w-0">
          <p class="font-label text-label-lg text-on-surface">${esc(METHOD_LABEL[p.method] || p.method)}${p.order_no ? ` · Order #${esc(p.order_no)}` : ' · General khata'}</p>
          <p class="font-body text-body-md text-on-surface-variant">${esc(formatDate(p.paid_at))}${p.note ? ` · ${esc(p.note)}` : ''}</p>
        </div>
        <span class="font-title text-title-md amount text-success shrink-0">${esc(inr(p.amount_paise))}</span>
      </div>`).join('')
    : emptyState('No payments recorded for this customer yet.');

  main.innerHTML = `
    ${pageHeading(t('record_payment'), 'Record cash or UPI against a customer’s order or khata.', `<a class="btn-secondary" href="/khata.html">${esc(t('back'))} to khata</a>`)}
    <div id="paymentAlert" hidden></div>
    ${resultHtml}
    ${formHtml}
    ${c ? `<section class="card">
      <div class="p-4 lg:p-5 border-b border-outline-variant">
        <h2 class="font-headline text-headline-md text-on-surface">Recent payments — ${esc(c.name)}</h2>
        <p class="font-body text-label-md text-on-surface-variant">Latest ${state.payments.length} payment${state.payments.length === 1 ? '' : 's'}</p>
      </div>
      <div class="divide-y divide-outline-variant">${paymentsHtml}</div>
    </section>` : ''}`;
  main.setAttribute('aria-busy', 'false');
  attach();
}

async function loadCustomer(customerId, { preserveResult = false } = {}) {
  state.loading = true;
  try {
    const [detail, payRes] = await Promise.all([
      api(`/api/customers/${customerId}`),
      api(`/api/payments?customer_id=${customerId}`),
    ]);
    state.selectedCustomerId = customerId;
    state.detail = detail;
    state.payments = payRes.payments || [];
    if (!preserveResult) state.result = null;
    state.loading = false;
    render();
  } catch (err) {
    state.loading = false;
    setAlert(document.getElementById('paymentAlert'), err.message, 'error');
  }
}

function attach() {
  document.getElementById('payCustomer')?.addEventListener('change', async (e) => {
    const id = Number(e.target.value);
    state.selectedOrderId = null;
    state.result = null;
    await loadCustomer(id);
  });

  document.getElementById('payOrder')?.addEventListener('change', (e) => {
    state.selectedOrderId = Number(e.target.value) || null;
    render();
    const amount = document.getElementById('payAmount');
    const chosen = (state.detail?.open_orders || []).find((o) => o.id === state.selectedOrderId);
    if (chosen && amount && !amount.value) amount.placeholder = String(chosen.remaining_paise / 100);
    amount?.focus();
  });

  main.querySelectorAll('[data-fill-amount]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const input = document.getElementById('payAmount');
      if (input) { input.value = btn.dataset.fillAmount; input.focus(); }
    });
  });

  document.getElementById('paymentForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const alertEl = document.getElementById('paymentAlert');
    const rawAmount = document.getElementById('payAmount').value;
    const amountPaise = rupeesToPaise(rawAmount);
    if (amountPaise === null || amountPaise <= 0) {
      setAlert(alertEl, 'Enter a valid payment amount in rupees, e.g. 450 or 450.50.', 'error');
      return;
    }
    const btn = document.getElementById('submitPaymentBtn');
    setBusy(btn, true, 'Recording…');
    try {
      const body = {
        customer_id: state.selectedCustomerId,
        order_id: state.selectedOrderId || null,
        amount_paise: amountPaise,
        method: document.getElementById('payMethod').value,
        paid_at: document.getElementById('payDate').value || undefined,
        note: document.getElementById('payNote').value.trim() || null,
      };
      const result = await api('/api/payments', { method: 'POST', body });
      toast(`Payment of ${inr(result.payment.amount_paise)} recorded.`);
      state.result = result;
      state.selectedOrderId = null;
      const [detail, payRes] = await Promise.all([
        api(`/api/customers/${state.selectedCustomerId}`),
        api(`/api/payments?customer_id=${state.selectedCustomerId}`),
      ]);
      state.detail = detail;
      state.payments = payRes.payments || [];
      const idx = state.customers.findIndex((cu) => cu.id === detail.id);
      if (idx >= 0) state.customers[idx] = { ...state.customers[idx], balance_paise: detail.balance_paise, orders_count: detail.orders_count, last_order_date: detail.last_order_date };
      render();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setBusy(btn, false);
      setAlert(alertEl, err.message, 'error');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  });
}

try {
  const res = await api('/api/customers');
  state.customers = res.customers || [];
  const wanted = state.customers.find((c) => c.id === initialCustomerId)
    || state.customers.find((c) => c.balance_paise > 0)
    || state.customers[0];
  if (wanted) await loadCustomer(wanted.id);
  else { state.loading = false; render(); }
} catch (err) {
  state.loading = false;
  main.setAttribute('aria-busy', 'false');
  main.innerHTML = `<div class="card card-pad"><p class="text-error">${esc(err.message)}</p></div>`;
}
