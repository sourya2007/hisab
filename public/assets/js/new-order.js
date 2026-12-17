import { api } from './api.js';
import { t } from './i18n.js';
import {
  emptyState, esc, formatQty, inr, initProtectedPage, pageHeading, readQtyInput, setAlert, setBusy, todayInput,
} from './ui.js';

const main = document.getElementById('pageContent');
let session;
try {
  session = await initProtectedPage('new-order');
} catch (err) {
  main.innerHTML = `<div class="card card-pad"><p class="text-error">${esc(err.message)}</p></div>`;
  throw err;
}

const params = new URLSearchParams(location.search);
const state = { customers: [], products: [], lines: [] };

function total() {
  return state.lines.reduce((sum, l) => sum + Math.round(l.qty * l.price_paise), 0);
}

function render() {
  const selectedCustomer = Number(params.get('customer_id')) || '';
  main.innerHTML = `
    ${pageHeading(t('new_order_title'), t('new_order_sub'), `<a class="btn-secondary" href="/orders.html">${esc(t('cancel'))}</a>`)}
    <div id="orderAlert" hidden></div>
    ${state.customers.length === 0 ? `<div class="card card-pad">${emptyState('No customers yet.', 'Add a customer before creating an order.')}<div class="text-center"><a class="btn-primary" href="/customers.html">Add customer</a></div></div>` : `
    <form id="newOrderForm" class="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start" novalidate>
      <div class="lg:col-span-2 flex flex-col gap-6">
        <section class="card card-pad flex flex-col gap-4">
          <h2 class="font-headline text-headline-md text-on-surface">Customer &amp; delivery</h2>
          <div class="field">
            <label class="label" for="customerId">Customer</label>
            <select id="customerId" class="input" required>
              <option value="">Choose a customer…</option>
              ${state.customers.map((c) => `<option value="${c.id}" ${String(c.id) === String(selectedCustomer) ? 'selected' : ''}>${esc(c.name)}${c.phone ? ` · ${esc(c.phone)}` : ''} — ${esc(inr(c.balance_paise))} outstanding</option>`).join('')}
            </select>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div class="field">
              <label class="label" for="orderDate">Order date</label>
              <input id="orderDate" class="input" type="date" value="${esc(todayInput())}"/>
            </div>
            <div class="field">
              <label class="label" for="deliverySlot">Delivery slot <span class="font-normal text-on-surface-variant">(optional)</span></label>
              <input id="deliverySlot" class="input" type="text" maxlength="80" placeholder="e.g. 10:00 AM – 11:00 AM"/>
            </div>
            <div class="field">
              <label class="label" for="deliveryDate">Delivery date <span class="font-normal text-on-surface-variant">(optional)</span></label>
              <input id="deliveryDate" class="input" type="date"/>
            </div>
            <div class="field">
              <label class="label" for="dueDate">Payment due date <span class="font-normal text-on-surface-variant">(optional)</span></label>
              <input id="dueDate" class="input" type="date"/>
            </div>
          </div>
          <div class="field">
            <label class="label" for="notes">Notes <span class="font-normal text-on-surface-variant">(optional)</span></label>
            <textarea id="notes" class="input" rows="2" maxlength="1000" placeholder="Anything to remember for this order"></textarea>
          </div>
        </section>

        <section class="card" aria-label="Order items">
          <div class="p-5 border-b border-outline-variant flex items-center justify-between gap-3">
            <div>
              <h2 class="font-headline text-headline-md text-on-surface">Items</h2>
              <p class="font-body text-label-md text-on-surface-variant">Prices come from your catalogue.</p>
            </div>
            <span class="font-title text-title-lg amount text-on-surface">${esc(inr(total()))}</span>
          </div>
          <div class="p-4 lg:p-5 border-b border-outline-variant flex flex-col sm:flex-row gap-3 sm:items-end bg-surface-container-low/50">
            <div class="flex-1 field">
              <label class="label" for="productSelect">Add product</label>
              <select id="productSelect" class="input">
                ${state.products.map((p) => `<option value="${p.id}">${esc(p.name)} — ${esc(inr(p.price_paise))} / ${esc(p.unit)}</option>`).join('')}
              </select>
            </div>
            <div class="field w-full sm:w-28">
              <label class="label" for="productQty">Qty</label>
              <input id="productQty" class="input text-right" type="number" inputmode="decimal" min="0.001" step="0.5" value="1"/>
            </div>
            <button type="button" id="addLineBtn" class="btn-secondary shrink-0" ${state.products.length === 0 ? 'disabled' : ''}><span class="material-symbols-outlined text-[19px]" aria-hidden="true">add</span>Add item</button>
          </div>
          <div id="linesWrap" class="divide-y divide-outline-variant">
            ${state.lines.length === 0
              ? `<div class="p-5 font-body text-body-md text-on-surface-variant">${state.products.length === 0 ? 'Your catalogue is empty. Add products first.' : 'No items yet. Add products from your catalogue above.'}</div>`
              : state.lines.map((l, idx) => `<div class="p-4 flex flex-col sm:flex-row sm:items-center gap-3">
                  <div class="flex-1 min-w-0">
                    <p class="font-title text-title-md text-on-surface">${esc(l.name)}</p>
                    <p class="font-body text-label-md text-on-surface-variant">${esc(inr(l.price_paise))} per ${esc(l.unit)}</p>
                  </div>
                  <div class="flex items-center gap-2">
                    <label class="sr-only" for="lineQty-${idx}">Quantity for ${esc(l.name)}</label>
                    <input id="lineQty-${idx}" data-line-qty="${idx}" class="input w-24 text-right tabular-nums" type="number" inputmode="decimal" min="0.001" step="0.5" value="${esc(formatQty(l.qty))}"/>
                    <span class="font-label text-label-md text-on-surface-variant w-12">${esc(l.unit)}</span>
                    <span class="font-title text-title-md text-on-surface amount w-24 text-right" data-line-total="${idx}">${esc(inr(Math.round(l.qty * l.price_paise)))}</span>
                    <button type="button" class="btn-ghost text-error" data-remove-line="${idx}" aria-label="Remove ${esc(l.name)}"><span class="material-symbols-outlined text-[19px]" aria-hidden="true">delete</span></button>
                  </div>
                </div>`).join('')}
          </div>
          <div class="p-4 lg:p-5 border-t border-outline-variant flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p class="font-body text-label-md text-on-surface-variant">This will be saved as a draft. Nothing is charged to the khata until you confirm it.</p>
            <button type="submit" id="createDraftBtn" class="btn-primary shrink-0" ${state.lines.length === 0 ? 'disabled' : ''}>
              <span class="material-symbols-outlined text-[19px]" aria-hidden="true">edit_note</span>Save draft order
            </button>
          </div>
        </section>
      </div>
      <aside class="card card-pad flex flex-col gap-3 lg:sticky lg:top-24">
        <h2 class="font-headline text-headline-md text-on-surface">Summary</h2>
        <div id="summaryLines" class="flex flex-col gap-2 font-body text-body-md">
          ${state.lines.length === 0 ? '<p class="text-on-surface-variant">No items yet.</p>' : state.lines.map((l) => `<div class="flex justify-between gap-3"><span>${esc(l.name)} × ${esc(formatQty(l.qty))} ${esc(l.unit)}</span><span class="amount">${esc(inr(Math.round(l.qty * l.price_paise)))}</span></div>`).join('')}
        </div>
        <div class="border-t border-outline-variant pt-3 flex justify-between items-center">
          <span class="font-label text-label-lg text-on-surface-variant">Draft total</span>
          <span id="summaryTotal" class="font-headline text-headline-lg amount text-on-surface">${esc(inr(total()))}</span>
        </div>
        <a class="link-primary" href="/products.html">Manage products</a>
      </aside>
    </form>`}`;
  main.setAttribute('aria-busy', 'false');
  attach();
}

function updateTotals() {
  const tEl = document.getElementById('summaryTotal');
  if (tEl) tEl.textContent = inr(total());
  const wrap = document.getElementById('summaryLines');
  if (wrap) wrap.innerHTML = state.lines.length === 0 ? '<p class="text-on-surface-variant">No items yet.</p>' : state.lines.map((l) => `<div class="flex justify-between gap-3"><span>${esc(l.name)} × ${esc(formatQty(l.qty))} ${esc(l.unit)}</span><span class="amount">${esc(inr(Math.round(l.qty * l.price_paise)))}</span></div>`).join('');
}

function attach() {
  document.getElementById('addLineBtn')?.addEventListener('click', () => {
    const productId = Number(document.getElementById('productSelect').value);
    const qty = readQtyInput(document.getElementById('productQty').value);
    const product = state.products.find((p) => p.id === productId);
    if (!product || !qty) {
      setAlert(document.getElementById('orderAlert'), 'Choose a product and a positive quantity.', 'error');
      return;
    }
    const existing = state.lines.find((l) => l.product_id === productId);
    if (existing) existing.qty = Math.round((existing.qty + qty) * 1000) / 1000;
    else state.lines.push({ product_id: product.id, name: product.name, qty, unit: product.unit, price_paise: product.price_paise });
    setAlert(document.getElementById('orderAlert'), '');
    render();
  });

  main.querySelectorAll('[data-line-qty]').forEach((input) => {
    input.addEventListener('input', () => {
      const idx = Number(input.dataset.lineQty);
      const qty = readQtyInput(input.value);
      if (state.lines[idx] && qty) {
        state.lines[idx].qty = qty;
        const lineEl = main.querySelector(`[data-line-total="${idx}"]`);
        if (lineEl) lineEl.textContent = inr(Math.round(qty * state.lines[idx].price_paise));
        updateTotals();
      }
    });
  });

  main.querySelectorAll('[data-remove-line]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.lines.splice(Number(btn.dataset.removeLine), 1);
      render();
    });
  });

  document.getElementById('newOrderForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const alertEl = document.getElementById('orderAlert');
    const customerId = Number(document.getElementById('customerId').value);
    if (!customerId) { setAlert(alertEl, 'Choose a customer for this order.', 'error'); return; }
    if (state.lines.length === 0) { setAlert(alertEl, 'Add at least one item.', 'error'); return; }
    for (const l of state.lines) {
      if (!(l.qty > 0)) { setAlert(alertEl, `Enter a positive quantity for ${l.name}.`, 'error'); return; }
    }
    const btn = document.getElementById('createDraftBtn');
    setBusy(btn, true, 'Saving draft…');
    try {
      const order = await api('/api/orders', {
        method: 'POST',
        body: {
          customer_id: customerId,
          items: state.lines.map((l) => ({ product_id: l.product_id, qty: l.qty })),
          order_date: document.getElementById('orderDate').value || undefined,
          delivery_date: document.getElementById('deliveryDate').value || null,
          delivery_slot: document.getElementById('deliverySlot').value.trim() || null,
          due_date: document.getElementById('dueDate').value || null,
          notes: document.getElementById('notes').value.trim() || null,
        },
      });
      location.href = `/order.html?id=${order.id}`;
    } catch (err) {
      setBusy(btn, false);
      setAlert(alertEl, err.message, 'error');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  });
}

try {
  const [custRes, prodRes] = await Promise.all([api('/api/customers'), api('/api/products')]);
  state.customers = custRes.customers || [];
  state.products = prodRes.products || [];
  render();
} catch (err) {
  main.setAttribute('aria-busy', 'false');
  main.innerHTML = `<div class="card card-pad"><p class="text-error">${esc(err.message)}</p></div>`;
}
