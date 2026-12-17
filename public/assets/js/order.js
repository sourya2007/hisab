import { api } from './api.js';
import { t } from './i18n.js';
import {
  emptyState, esc, formatDate, formatDateTime, formatQty, inr, initProtectedPage, pageHeading, paymentBadge, readQtyInput, setAlert, setBusy, statusBadge, toast,
} from './ui.js';

const main = document.getElementById('pageContent');
let session;
try {
  session = await initProtectedPage('order');
} catch (err) {
  main.innerHTML = `<div class="card card-pad"><p class="text-error">${esc(err.message)}</p></div>`;
  throw err;
}

const orderId = Number(new URLSearchParams(location.search).get('id'));
const state = { order: null, products: [], lines: [], meta: {}, editing: false };

const ACTIONS = {
  confirmed: [
    { status: 'ready', label: 'Mark ready', icon: 'inventory_2', cls: 'btn-primary' },
    { status: 'out_for_delivery', label: 'Out for delivery', icon: 'local_shipping', cls: 'btn-secondary' },
    { status: 'delivered', label: 'Mark delivered', icon: 'done_all', cls: 'btn-secondary' },
    { status: 'cancelled', label: 'Cancel order', icon: 'cancel', cls: 'btn-danger' },
  ],
  ready: [
    { status: 'out_for_delivery', label: 'Out for delivery', icon: 'local_shipping', cls: 'btn-primary' },
    { status: 'delivered', label: 'Mark delivered', icon: 'done_all', cls: 'btn-secondary' },
    { status: 'cancelled', label: 'Cancel order', icon: 'cancel', cls: 'btn-danger' },
  ],
  out_for_delivery: [
    { status: 'delivered', label: 'Mark delivered', icon: 'done_all', cls: 'btn-primary' },
    { status: 'cancelled', label: 'Cancel order', icon: 'cancel', cls: 'btn-danger' },
  ],
};

function setFromOrder(order) {
  state.order = order;
  state.lines = order.items.map((i) => ({ product_id: i.product_id, name: i.name, qty: i.qty, unit: i.unit, price_paise: i.price_paise }));
  state.meta = {
    order_date: order.order_date || '',
    due_date: order.due_date || '',
    delivery_date: order.delivery_date || '',
    delivery_slot: order.delivery_slot || '',
    notes: order.notes || '',
  };
  state.editing = !['delivered', 'cancelled'].includes(order.status);
}

function draftTotal() {
  return state.lines.reduce((sum, l) => sum + Math.round(l.qty * l.price_paise), 0);
}

function render() {
  const o = state.order;
  if (!o) return;
  const editable = state.editing;
  const isDraft = o.status === 'draft';
  const actions = ACTIONS[o.status] || [];
  const linesHtml = editable
    ? state.lines.map((l, idx) => `<div class="p-4 flex flex-col sm:flex-row sm:items-center gap-3">
        <div class="flex-1 min-w-0">
          <p class="font-title text-title-md text-on-surface">${esc(l.name)}</p>
          <p class="font-body text-label-md text-on-surface-variant">${esc(inr(l.price_paise))} per ${esc(l.unit)}</p>
        </div>
        <div class="flex items-center gap-2">
          <label class="sr-only" for="itemQty-${idx}">Quantity for ${esc(l.name)}</label>
          <input id="itemQty-${idx}" data-item-qty="${idx}" class="input w-24 text-right tabular-nums" type="number" inputmode="decimal" min="0.001" step="0.5" value="${esc(formatQty(l.qty))}"/>
          <span class="font-label text-label-md text-on-surface-variant w-12">${esc(l.unit)}</span>
          <span class="font-title text-title-md text-on-surface amount w-24 text-right" data-item-total="${idx}">${esc(inr(Math.round(l.qty * l.price_paise)))}</span>
          <button type="button" class="btn-ghost text-error" data-item-remove="${idx}" aria-label="Remove ${esc(l.name)}"><span class="material-symbols-outlined text-[19px]" aria-hidden="true">delete</span></button>
        </div>
      </div>`).join('')
    : o.items.map((i) => `<div class="p-4 flex items-center justify-between gap-3">
        <div>
          <p class="font-title text-title-md text-on-surface">${esc(i.name)}</p>
          <p class="font-body text-label-md text-on-surface-variant">${esc(formatQty(i.qty))} ${esc(i.unit)} × ${esc(inr(i.price_paise))}</p>
        </div>
        <span class="font-title text-title-md text-on-surface amount">${esc(inr(i.total_paise))}</span>
      </div>`).join('');

  const shownTotal = editable ? draftTotal() : o.total_paise;

  main.innerHTML = `
    ${pageHeading(`${t('order_title')} #${o.order_no}`, `${o.customer_name} · Ordered ${formatDate(o.order_date)}`, `
      <a class="btn-secondary" href="/orders.html">${esc(t('back'))}</a>
      <a class="btn-secondary" href="/customer.html?id=${o.customer_id}">Customer profile</a>
    `)}
    <div class="flex flex-wrap items-center gap-2">${statusBadge(o.status)} ${paymentBadge(o)}</div>
    <div id="orderAlert" hidden></div>
    ${o.source_message ? `<div class="card card-pad bg-soft-beige/40 flex items-start gap-3">
      <span class="material-symbols-outlined text-[21px] text-terracotta" aria-hidden="true">chat_bubble</span>
      <div><p class="font-label text-label-md text-on-surface-variant">Original customer message</p><p class="font-body text-body-lg text-on-surface">“${esc(o.source_message)}”</p></div>
    </div>` : ''}
    <div class="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
      <div class="lg:col-span-2 flex flex-col gap-6">
        <section class="card">
          <div class="p-5 border-b border-outline-variant flex items-center justify-between gap-3">
            <div>
              <h2 class="font-headline text-headline-md text-on-surface">Items</h2>
              <p class="font-body text-label-md text-on-surface-variant">${editable ? 'Edit quantities and save; any total change is posted to the khata as an adjustment.' : 'This order is closed and can no longer be edited.'}</p>
            </div>
            <span class="font-title text-title-lg amount">${esc(inr(shownTotal))}</span>
          </div>
          <div class="divide-y divide-outline-variant">${linesHtml || emptyState('No items on this order.')}</div>
          ${editable ? `<div class="p-4 lg:p-5 border-t border-outline-variant flex flex-col sm:flex-row gap-3 sm:items-end bg-surface-container-low/50">
            <div class="flex-1 field">
              <label class="label" for="addProduct">Add product</label>
              <select id="addProduct" class="input">
                ${state.products.map((p) => `<option value="${p.id}">${esc(p.name)} — ${esc(inr(p.price_paise))} / ${esc(p.unit)}</option>`).join('')}
              </select>
            </div>
            <div class="field w-full sm:w-28">
              <label class="label" for="addQty">Qty</label>
              <input id="addQty" class="input text-right" type="number" inputmode="decimal" min="0.001" step="0.5" value="1"/>
            </div>
            <button type="button" id="addItemBtn" class="btn-secondary shrink-0"><span class="material-symbols-outlined text-[19px]" aria-hidden="true">add</span>Add</button>
          </div>` : ''}
        </section>

        <section class="card card-pad flex flex-col gap-4">
          <h2 class="font-headline text-headline-md text-on-surface">Dates &amp; notes</h2>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div class="field">
              <label class="label" for="orderDate">Order date</label>
              <input id="orderDate" class="input" type="date" value="${esc(state.meta.order_date)}" ${editable ? '' : 'disabled'}/>
            </div>
            <div class="field">
              <label class="label" for="dueDate">Payment due date</label>
              <input id="dueDate" class="input" type="date" value="${esc(state.meta.due_date)}" ${editable ? '' : 'disabled'}/>
            </div>
            <div class="field">
              <label class="label" for="deliveryDate">Delivery date</label>
              <input id="deliveryDate" class="input" type="date" value="${esc(state.meta.delivery_date)}" ${editable ? '' : 'disabled'}/>
            </div>
            <div class="field">
              <label class="label" for="deliverySlot">Delivery slot</label>
              <input id="deliverySlot" class="input" type="text" maxlength="80" value="${esc(state.meta.delivery_slot)}" ${editable ? '' : 'disabled'}/>
            </div>
          </div>
          <div class="field">
            <label class="label" for="notes">Notes</label>
            <textarea id="notes" class="input" rows="2" maxlength="1000" ${editable ? '' : 'disabled'}>${esc(state.meta.notes)}</textarea>
          </div>
        </section>
      </div>

      <aside class="flex flex-col gap-6 lg:sticky lg:top-24">
        <section class="card card-pad flex flex-col gap-3">
          <h2 class="font-headline text-headline-md text-on-surface">Payment summary</h2>
          <div class="flex justify-between gap-3 font-body text-body-md"><span class="text-on-surface-variant">Order total</span><span class="amount font-label text-label-lg">${esc(inr(shownTotal))}</span></div>
          ${!isDraft ? `<div class="flex justify-between gap-3 font-body text-body-md"><span class="text-on-surface-variant">Paid</span><span class="amount font-label text-label-lg text-success">${esc(inr(o.paid_paise))}</span></div>
          <div class="flex justify-between gap-3 font-body text-body-md border-t border-outline-variant pt-3"><span class="text-on-surface-variant">Remaining</span><span class="amount font-title text-title-lg ${o.remaining_paise > 0 ? 'text-terracotta' : 'text-success'}">${esc(inr(o.remaining_paise))}</span></div>` : `<p class="font-body text-label-md text-on-surface-variant">Not charged to the khata yet. Confirming this draft posts ${esc(inr(shownTotal))} as a charge to ${esc(o.customer_name)}'s khata.</p>`}
          ${!isDraft && o.status !== 'cancelled' && o.remaining_paise > 0 ? `<div class="flex flex-col gap-2 mt-2">
            <a class="btn-primary" href="/record-payment.html?customer_id=${o.customer_id}&order_id=${o.id}">${esc(t('record_payment'))}</a>
            <a class="btn-secondary" href="/reminder.html?customer_id=${o.customer_id}&order_id=${o.id}">Draft payment reminder</a>
          </div>` : ''}
        </section>

        <section class="card card-pad flex flex-col gap-3">
          <h2 class="font-headline text-headline-md text-on-surface">Actions</h2>
          ${isDraft ? `<button type="button" id="confirmBtn" class="btn-primary"><span class="material-symbols-outlined text-[19px]" aria-hidden="true">check_circle</span>Confirm order</button>
            <p class="font-body text-label-md text-on-surface-variant">Confirming charges the khata and records memories. You can still edit or cancel afterwards.</p>` : ''}
          ${actions.map((a) => `<button type="button" class="${a.cls}" data-status="${a.status}"><span class="material-symbols-outlined text-[19px]" aria-hidden="true">${a.icon}</span>${esc(a.label)}</button>`).join('')}
          ${editable ? `<button type="button" id="saveChangesBtn" class="btn-secondary">${esc(t('save_changes'))}</button>` : ''}
          ${!isDraft && actions.length === 0 ? '<p class="font-body text-label-md text-on-surface-variant">No further status changes are available for this order.</p>' : ''}
        </section>

        <section class="card card-pad flex flex-col gap-2">
          <h2 class="font-headline text-headline-md text-on-surface">Customer</h2>
          <a class="font-title text-title-md text-primary hover:underline" href="/customer.html?id=${o.customer_id}">${esc(o.customer_name)}</a>
          ${o.customer_phone ? `<p class="font-body text-body-md text-on-surface-variant">${esc(o.customer_phone)}</p>` : ''}
          ${o.customer_address ? `<p class="font-body text-body-md text-on-surface-variant">${esc(o.customer_address)}</p>` : ''}
          <p class="font-body text-label-md text-on-surface-variant">Updated ${esc(formatDateTime(o.updated_at))}</p>
        </section>
      </aside>
    </div>`;

  main.setAttribute('aria-busy', 'false');
  attach();
}

function attach() {
  main.querySelectorAll('[data-item-qty]').forEach((input) => {
    input.addEventListener('input', () => {
      const idx = Number(input.dataset.itemQty);
      const qty = readQtyInput(input.value);
      if (state.lines[idx] && qty) {
        state.lines[idx].qty = qty;
        const lineEl = main.querySelector(`[data-item-total="${idx}"]`);
        if (lineEl) lineEl.textContent = inr(Math.round(qty * state.lines[idx].price_paise));
      }
    });
  });

  main.querySelectorAll('[data-item-remove]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.lines.splice(Number(btn.dataset.itemRemove), 1);
      render();
    });
  });

  document.getElementById('addItemBtn')?.addEventListener('click', () => {
    const productId = Number(document.getElementById('addProduct').value);
    const qty = readQtyInput(document.getElementById('addQty').value);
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

  const metaInputs = {
    orderDate: 'order_date', dueDate: 'due_date', deliveryDate: 'delivery_date', deliverySlot: 'delivery_slot', notes: 'notes',
  };
  for (const [id, key] of Object.entries(metaInputs)) {
    document.getElementById(id)?.addEventListener('input', (e) => { state.meta[key] = e.target.value; });
    document.getElementById(id)?.addEventListener('change', (e) => { state.meta[key] = e.target.value; });
  }

  async function saveChanges(btn) {
    if (state.lines.length === 0) throw new Error('An order needs at least one item.');
    for (const l of state.lines) if (!(l.qty > 0)) throw new Error(`Enter a positive quantity for ${l.name}.`);
    setBusy(btn, true, 'Saving…');
    const body = {
      order_date: state.meta.order_date || undefined,
      due_date: state.meta.due_date || null,
      delivery_date: state.meta.delivery_date || null,
      delivery_slot: state.meta.delivery_slot.trim() || null,
      notes: state.meta.notes.trim() || null,
    };
    if (state.editing) body.items = state.lines.map((l) => ({ product_id: l.product_id, qty: l.qty }));
    const updated = await api(`/api/orders/${state.order.id}`, { method: 'PATCH', body });
    setFromOrder(updated);
    return updated;
  }

  document.getElementById('saveChangesBtn')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    try {
      await saveChanges(btn);
      toast('Order updated.');
      render();
    } catch (err) {
      setBusy(btn, false);
      setAlert(document.getElementById('orderAlert'), err.message, 'error');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  });

  document.getElementById('confirmBtn')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    try {
      await saveChanges(btn);
      setBusy(btn, true, 'Confirming…');
      const confirmed = await api(`/api/orders/${state.order.id}/confirm`, {
        method: 'POST',
        body: {
          due_date: state.meta.due_date || null,
          delivery_date: state.meta.delivery_date || null,
          delivery_slot: state.meta.delivery_slot.trim() || null,
        },
      });
      setFromOrder(confirmed);
      toast(`Order ${confirmed.order_no} confirmed and charged to khata.`);
      render();
    } catch (err) {
      setBusy(btn, false);
      setAlert(document.getElementById('orderAlert'), err.message, 'error');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  });

  main.querySelectorAll('[data-status]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const next = btn.dataset.status;
      if (next === 'cancelled' && !window.confirm('Cancel this order? Any charge will be reversed on the khata.')) return;
      setBusy(btn, true, 'Updating…');
      try {
        const updated = await api(`/api/orders/${state.order.id}/status`, { method: 'POST', body: { status: next } });
        setFromOrder(updated);
        toast(`Order marked ${next.replaceAll('_', ' ')}.`);
        render();
      } catch (err) {
        setBusy(btn, false);
        setAlert(document.getElementById('orderAlert'), err.message, 'error');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    });
  });
}

async function load() {
  if (!Number.isInteger(orderId) || orderId <= 0) {
    main.setAttribute('aria-busy', 'false');
    main.innerHTML = `<div class="card card-pad"><p class="text-error">Order id is missing.</p><a class="btn-primary mt-3" href="/orders.html">Back to orders</a></div>`;
    return;
  }
  try {
    const [order, prodRes] = await Promise.all([api(`/api/orders/${orderId}`), api('/api/products')]);
    state.products = prodRes.products || [];
    setFromOrder(order);
    render();
  } catch (err) {
    main.setAttribute('aria-busy', 'false');
    main.innerHTML = `<div class="card card-pad"><p class="text-error">${esc(err.message)}</p><a class="btn-primary mt-3" href="/orders.html">Back to orders</a></div>`;
  }
}

if (session) await load();
