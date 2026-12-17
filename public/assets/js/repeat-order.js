import { api } from './api.js';
import { t } from './i18n.js';
import {
  emptyState, esc, formatDate, formatDateTime, formatQty, inr, initProtectedPage, pageHeading, readQtyInput, setAlert, setBusy, statusBadge, toast,
} from './ui.js';

const main = document.getElementById('pageContent');
const params = new URLSearchParams(location.search);
let session;
try {
  session = await initProtectedPage('repeat-order');
} catch (err) {
  main.innerHTML = `<div class="card card-pad"><p class="text-error">${esc(err.message)}</p></div>`;
  throw err;
}

const state = {
  messages: [],
  customers: [],
  products: [],
  memory: null,
  selectedMessage: null,
  result: null,
  draft: null,
  draftItems: [],
  draftMeta: { due_date: '', delivery_date: '', delivery_slot: '' },
  lastQueryMessageId: params.get('message_id') ? Number(params.get('message_id')) : null,
  processing: false,
};

function memoryChip(m) {
  if (!m) return '';
  const label = !m.memory_enabled ? 'Memory OFF'
    : m.status === 'not_configured' ? 'Geniffy not connected'
      : m.status === 'degraded' ? 'Memory degraded' : 'Memory connected';
  const cls = !m.memory_enabled || m.status === 'not_configured' ? 'bg-warning-container text-on-warning-container'
    : m.status === 'degraded' ? 'bg-error-container text-on-error-container' : 'bg-success-container text-on-success-container';
  return `<span class="badge ${cls}">${esc(label)}</span>`;
}

function dataFromDraft(draft) {
  state.draft = draft;
  state.draftItems = draft.items.map((i) => ({ product_id: i.product_id, name: i.name, qty: i.qty, unit: i.unit, price_paise: i.price_paise }));
  state.draftMeta = {
    due_date: draft.due_date || '',
    delivery_date: draft.delivery_date || '',
    delivery_slot: draft.delivery_slot || '',
  };
}

function findCustomer(id) {
  return state.customers.find((c) => c.id === id);
}

function renderMemoryBanner() {
  const m = state.memory;
  if (!m) return '';
  const on = Boolean(session.shop.memory_enabled);
  return `<section class="card card-pad flex flex-col lg:flex-row lg:items-center justify-between gap-4" aria-label="Memory status and demo toggle">
    <div class="flex items-start gap-3 min-w-0">
      <span class="w-10 h-10 rounded bg-surface-container-low flex items-center justify-center text-primary shrink-0">
        <span class="material-symbols-outlined text-[22px]" aria-hidden="true">neurology</span>
      </span>
      <div class="min-w-0">
        <div class="flex flex-wrap items-center gap-2">
          <h2 class="font-title text-title-md text-on-surface">${esc(t('memory_toggle'))} · demo switch</h2>
          ${memoryChip(m)}
        </div>
        <p class="font-body text-label-md text-on-surface-variant mt-1">Space <code class="font-mono">${esc(m.space)}</code> · ${m.counts.synced} synced · ${m.counts.pending} pending · ${m.counts.failed} failed</p>
        <p class="font-body text-label-md text-on-surface-variant">${on
          ? 'Repeat orders need a Geniffy briefing before any draft is prepared. Labels separate each customer inside the shop space.'
          : esc(t('memory_off_note')) + ' No draft will be recalled from local order history.'}</p>
      </div>
    </div>
    <div class="flex flex-wrap items-center gap-2 shrink-0">
      <button type="button" id="toggleMemory" class="btn-${on ? 'secondary' : 'primary'}" aria-pressed="${on}">
        <span class="material-symbols-outlined text-[19px]" aria-hidden="true">${on ? 'toggle_on' : 'toggle_off'}</span>
        <span>${esc(on ? t('memory_on') : t('memory_off'))} — switch ${on ? 'OFF' : 'ON'}</span>
      </button>
      <a class="btn-ghost" href="/memory.html">Memory details</a>
    </div>
  </section>`;
}

function renderMessageSection() {
  const newMessages = state.messages.filter((m) => m.status === 'new');
  if (state.messages.length === 0) {
    return `<section class="card card-pad">${emptyState('No customer messages yet.', 'Simulate an inbound message below or wait for a customer message to arrive.')}</section>`;
  }
  const selected = state.selectedMessage;
  return `<section class="card" id="messages">
    <div class="p-5 border-b border-outline-variant flex flex-col md:flex-row md:items-end justify-between gap-4">
      <div class="flex-1 w-full">
        <label class="label" for="messageSelect">Choose a customer message (${newMessages.length} new)</label>
        <select id="messageSelect" class="input">
          ${state.messages.map((m) => `<option value="${m.id}" ${selected && selected.id === m.id ? 'selected' : ''}>${esc(m.customer_name)} · ${esc(m.status === 'new' ? 'New' : 'Processed')} · “${esc(m.body.length > 64 ? m.body.slice(0, 64) + '…' : m.body)}”</option>`).join('')}
        </select>
      </div>
    </div>
    ${selected ? `<div class="p-4 lg:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
      <div class="flex items-start gap-3 min-w-0">
        <span class="w-10 h-10 rounded bg-surface-container-low flex items-center justify-center text-terracotta shrink-0">
          <span class="material-symbols-outlined text-[21px]" aria-hidden="true">chat_bubble</span>
        </span>
        <div class="min-w-0">
          <div class="flex flex-wrap items-center gap-2">
            <a class="font-title text-title-md text-on-surface hover:underline" href="/customer.html?id=${selected.customer_id}">${esc(selected.customer_name)}</a>
            <span class="font-body text-label-md text-on-surface-variant">${esc(formatDateTime(selected.received_at))}</span>
            ${selected.status === 'new' ? '<span class="badge bg-secondary-container text-on-secondary-container">New</span>' : '<span class="badge bg-success-container text-on-success-container">Processed</span>'}
          </div>
          <p class="font-body text-body-lg text-on-surface mt-1 break-words">“${esc(selected.body)}”</p>
          ${selected.customer_id ? `<p class="font-body text-label-md text-on-surface-variant mt-1">Outstanding khata: ${esc(inr(findCustomer(selected.customer_id)?.balance_paise ?? 0))}</p>` : ''}
        </div>
      </div>
      <div class="flex flex-wrap gap-2 shrink-0">
        ${selected.status === 'processed' && selected.order_id
          ? `<a class="btn-secondary" href="/order.html?id=${selected.order_id}">${esc(t('view_order'))} ${esc(selected.order_no || '')}</a>`
          : `<button type="button" id="processBtn" class="btn-primary" ${state.processing ? 'disabled' : ''}>
              <span class="material-symbols-outlined text-[20px]" aria-hidden="true">auto_awesome</span>
              <span>${state.processing ? 'Recalling via Geniffy…' : esc(t('process_message'))}</span>
            </button>`}
      </div>
    </div>` : ''}
  </section>`;
}

function renderOutcome() {
  const r = state.result;
  if (!r) return '';
  const customer = selectedCustomer();
  const newOrderLink = r.message?.customer_id ? `/new-order.html?customer_id=${r.message.customer_id}` : '/new-order.html';
  const briefing = r.memory?.briefing
    ? `<details class="card card-pad" open>
        <summary class="cursor-pointer font-title text-title-md text-on-surface">Geniffy briefing <span class="font-body text-label-md text-on-surface-variant">(project customer_${r.message?.customer_id ?? ''})</span></summary>
        <pre class="mt-3 p-3 rounded bg-surface-container-low text-body-md text-on-surface whitespace-pre-wrap break-words font-body">${esc(r.memory.briefing)}</pre>
      </details>` : '';

  if (r.outcome === 'draft_ready') {
    const prev = r.memory?.previous_order;
    const prevHtml = prev ? `<div class="card card-pad">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h3 class="font-title text-title-md text-on-surface">Recalled from Geniffy memory</h3>
          <span class="badge bg-success-container text-on-success-container"><span class="material-symbols-outlined text-[16px]" aria-hidden="true">neurology</span>Memory recalled</span>
        </div>
        <p class="font-body text-label-md text-on-surface-variant mt-1">Previous order #${esc(prev.order_no)} · ${esc(formatDate(prev.order_date))} · total ${esc(inr(prev.total_paise))}</p>
        <ul class="mt-3 divide-y divide-outline-variant">
          ${prev.items.map((i) => `<li class="py-2 flex justify-between gap-3 font-body text-body-md"><span>${esc(i.name)} · ${esc(formatQty(i.qty))} ${esc(i.unit)}</span><span class="amount text-on-surface-variant">${esc(inr(i.price_paise))} / ${esc(i.unit)}</span></li>`).join('')}
        </ul>
      </div>` : '';
    const balance = r.previous_balance_paise ?? 0;
    return `${briefing}
      <div class="flex items-start gap-3 p-4 rounded border border-success-container bg-success-container text-on-success-container font-body text-body-md" role="status">
        <span class="material-symbols-outlined text-[21px] shrink-0" aria-hidden="true">check_circle</span>
        <div><strong class="font-title">Draft prepared — review before confirming.</strong><div>${esc(r.detail)}</div></div>
      </div>
      ${prevHtml}
      ${balance > 0 ? `<div class="flex items-start gap-3 p-4 rounded border border-warning-container bg-warning-container text-on-warning-container font-body text-body-md" role="status">
        <span class="material-symbols-outlined text-[21px] shrink-0" aria-hidden="true">account_balance_wallet</span>
        <div><strong class="font-title">Previous outstanding: ${esc(inr(balance))}</strong><div>Kept separate from this draft. The new draft total is ${esc(inr(state.draft?.total_paise ?? r.draft_total_paise ?? 0))}; the earlier balance is not added to the draft and stays on the khata until paid.</div></div>
      </div>` : ''}
      ${renderDraftEditor()}`;
  }

  if (r.outcome === 'memory_unavailable') {
    const stateLabel = r.memory?.state === 'disabled' ? 'Memory is OFF' : 'Memory unavailable';
    return `<div class="card card-pad flex flex-col gap-3" role="alert">
      <div class="flex items-center gap-2">
        <span class="material-symbols-outlined text-[22px] text-terracotta" aria-hidden="true">neurology</span>
        <h2 class="font-headline text-headline-md text-on-surface">${esc(stateLabel)} — no repeat-order draft created</h2>
      </div>
      <p class="font-body text-body-md text-on-surface">${esc(r.detail)}</p>
      <p class="font-body text-label-md text-on-surface-variant">Hisab does not fall back to local order history for recall. Turn memory ON (and connect Geniffy) to try again, or create the order manually.</p>
      ${r.memory?.request_id ? `<p class="font-body text-label-md text-on-surface-variant">Request ID: <code>${esc(r.memory.request_id)}</code></p>` : ''}
      <div class="flex flex-wrap gap-2">
        ${r.memory?.state === 'disabled' ? `<button type="button" id="inlineMemoryOn" class="btn-primary">Turn Memory ON in settings</button>` : ''}
        <a class="btn-secondary" href="${newOrderLink}">Create order manually</a>
      </div>
    </div>`;
  }

  if (r.outcome === 'manual_required') {
    const direct = r.parsed?.direct_items || [];
    return `<div class="card card-pad flex flex-col gap-3" role="status">
      <div class="flex items-center gap-2">
        <span class="material-symbols-outlined text-[22px] text-primary" aria-hidden="true">edit_note</span>
        <h2 class="font-headline text-headline-md text-on-surface">Manual order needed</h2>
      </div>
      <p class="font-body text-body-md text-on-surface">${esc(r.detail)}</p>
      ${direct.length ? `<div><p class="label">Understood items</p><ul class="list-disc pl-5 font-body text-body-md">${direct.map((d) => `<li>${esc(formatQty(d.qty))} ${esc(d.unit || '')} ${esc(d.hint)}</li>`).join('')}</ul></div>` : ''}
      <div><a class="btn-primary" href="${newOrderLink}">Start a new order</a></div>
    </div>`;
  }

  return `<div class="card card-pad flex flex-col gap-3" role="alert">
    <div class="flex items-center gap-2">
      <span class="material-symbols-outlined text-[22px] text-terracotta" aria-hidden="true">rule</span>
      <h2 class="font-headline text-headline-md text-on-surface">Needs your review — no draft created</h2>
    </div>
    <p class="font-body text-body-md text-on-surface">${esc(r.detail)}</p>
    <div><a class="btn-primary" href="${newOrderLink}">Create order manually</a></div>
  </div>${briefing}`;
}

function selectedCustomer() {
  const id = state.selectedMessage?.customer_id;
  return id ? findCustomer(id) : null;
}

function renderDraftEditor() {
  const d = state.draft;
  if (!d) return '';
  const editable = d.status === 'draft';
  const total = state.draftItems.reduce((sum, i) => sum + Math.round(i.qty * i.price_paise), 0);
  const rows = state.draftItems.map((i, idx) => `<div class="p-4 flex flex-col sm:flex-row sm:items-center gap-3">
      <div class="flex-1 min-w-0">
        <p class="font-title text-title-md text-on-surface">${esc(i.name)}</p>
        <p class="font-body text-label-md text-on-surface-variant">${esc(inr(i.price_paise))} per ${esc(i.unit)}</p>
      </div>
      <div class="flex items-center gap-2">
        ${editable
          ? `<label class="sr-only" for="qty-${idx}">Quantity for ${esc(i.name)}</label>
            <input id="qty-${idx}" data-qty-index="${idx}" class="input w-24 text-right tabular-nums" type="number" inputmode="decimal" min="0.001" step="0.5" value="${esc(formatQty(i.qty))}"/>
            <span class="font-label text-label-md text-on-surface-variant w-12">${esc(i.unit)}</span>`
          : `<span class="font-label text-label-md text-on-surface">${esc(formatQty(i.qty))} ${esc(i.unit)}</span>`}
        <span class="font-title text-title-md text-on-surface amount w-24 text-right" data-line-total="${idx}">${esc(inr(Math.round(i.qty * i.price_paise)))}</span>
        ${editable ? `<button type="button" class="btn-ghost text-error" data-remove-index="${idx}" aria-label="Remove ${esc(i.name)}"><span class="material-symbols-outlined text-[19px]" aria-hidden="true">delete</span></button>` : ''}
      </div>
    </div>`).join('');

  return `<section class="card" aria-label="Repeat-order draft">
    <div class="p-4 lg:p-5 border-b border-outline-variant flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div>
        <h2 class="font-headline text-headline-md text-on-surface">Draft for ${esc(d.customer_name)} <span class="font-body text-label-md text-on-surface-variant">#${esc(d.order_no)}</span></h2>
        <p class="font-body text-label-md text-on-surface-variant">Draft only — nothing is charged to the khata until you confirm.</p>
      </div>
      ${statusBadge(d.status)}
    </div>
    ${d.source_message ? `<p class="px-4 lg:px-5 pt-4 font-body text-label-md text-on-surface-variant">Customer message: “${esc(d.source_message)}”</p>` : ''}
    <div class="divide-y divide-outline-variant">${rows || `<div class="p-4 text-on-surface-variant font-body">${esc(t('no_orders'))} Add an item below.</div>`}</div>
    ${editable ? `<div class="p-4 lg:p-5 border-t border-outline-variant flex flex-col lg:flex-row gap-3 lg:items-end">
      <div class="flex-1 field">
        <label class="label" for="addProduct">Add product</label>
        <select id="addProduct" class="input">
          ${state.products.map((p) => `<option value="${p.id}">${esc(p.name)} — ${esc(inr(p.price_paise))} / ${esc(p.unit)}</option>`).join('')}
        </select>
      </div>
      <div class="field w-full lg:w-32">
        <label class="label" for="addQty">Qty</label>
        <input id="addQty" class="input text-right" type="number" inputmode="decimal" min="0.001" step="0.5" value="1"/>
      </div>
      <button type="button" id="addItemBtn" class="btn-secondary shrink-0"><span class="material-symbols-outlined text-[19px]" aria-hidden="true">add</span>Add item</button>
    </div>` : ''}
    <div class="p-4 lg:p-5 border-t border-outline-variant grid grid-cols-1 sm:grid-cols-3 gap-4">
      <div class="field">
        <label class="label" for="draftDueDate">Payment due date</label>
        <input id="draftDueDate" class="input" type="date" value="${esc(state.draftMeta.due_date)}" ${editable ? '' : 'disabled'}/>
      </div>
      <div class="field">
        <label class="label" for="draftDeliveryDate">Delivery date</label>
        <input id="draftDeliveryDate" class="input" type="date" value="${esc(state.draftMeta.delivery_date)}" ${editable ? '' : 'disabled'}/>
      </div>
      <div class="field">
        <label class="label" for="draftSlot">Delivery slot</label>
        <input id="draftSlot" class="input" type="text" maxlength="80" placeholder="e.g. 10:00 AM – 11:00 AM" value="${esc(state.draftMeta.delivery_slot)}" ${editable ? '' : 'disabled'}/>
      </div>
    </div>
    <div class="p-4 lg:p-5 border-t border-outline-variant flex flex-col sm:flex-row sm:items-center justify-between gap-4">
      <div>
        <p class="font-body text-label-md text-on-surface-variant">Draft total</p>
        <p id="draftTotal" class="font-headline text-display-lg text-on-surface amount">${esc(inr(total))}</p>
        ${d.previous_balance_paise !== undefined ? '' : ''}
      </div>
      ${editable ? `<div class="flex flex-wrap gap-2">
        <button type="button" id="saveDraftBtn" class="btn-secondary">Save draft</button>
        <button type="button" id="confirmDraftBtn" class="btn-primary"><span class="material-symbols-outlined text-[19px]" aria-hidden="true">check_circle</span>Confirm order</button>
      </div>` : `<a class="btn-primary" href="/order.html?id=${d.id}">Open order</a>`}
    </div>
  </section>`;
}

function render() {
  const selected = state.selectedMessage;
  main.innerHTML = `
    ${pageHeading(t('repeat_title'), t('repeat_sub'), `<a class="btn-secondary" href="/orders.html">${esc(t('back'))} to orders</a>`)}
    <div id="repeatAlert" hidden></div>
    ${renderMemoryBanner()}
    ${renderMessageSection()}
    <div id="outcomeArea" class="flex flex-col gap-6">${renderOutcome()}</div>
    <details class="card card-pad" ${state.messages.length === 0 ? 'open' : ''}>
      <summary class="cursor-pointer font-title text-title-md text-on-surface">Simulate a new customer message</summary>
      <form id="simulateForm" class="mt-4 grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
        <div class="field md:col-span-1">
          <label class="label" for="simCustomer">Customer</label>
          <select id="simCustomer" class="input" required>
            ${state.customers.map((c) => `<option value="${c.id}" ${selected && selected.customer_id === c.id ? 'selected' : (!selected && c.name === 'Maya Das' ? 'selected' : '')}>${esc(c.name)}</option>`).join('')}
          </select>
        </div>
        <div class="field md:col-span-2">
          <label class="label" for="simBody">Message text</label>
          <div class="flex flex-col sm:flex-row gap-2">
            <input id="simBody" class="input flex-1" type="text" maxlength="2000" placeholder="e.g. Same as last time, plus 2 kg atta." value="Same as last time, plus 2 kg atta."/>
            <button type="submit" class="btn-primary shrink-0" ${state.processing ? 'disabled' : ''}>Receive &amp; process</button>
          </div>
        </div>
        <p class="md:col-span-3 font-body text-label-md text-on-surface-variant">This creates an inbound customer message and processes it immediately through the same Geniffy briefing flow.</p>
      </form>
    </details>`;

  main.setAttribute('aria-busy', 'false');
  attachHandlers();
}

function attachHandlers() {
  document.getElementById('toggleMemory')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const next = !session.shop.memory_enabled;
    setBusy(btn, true, 'Saving…');
    try {
      const res = await api('/api/settings', { method: 'PATCH', body: { memory_enabled: next } });
      session.shop = res.shop;
      state.memory = res.memory;
      toast(next ? 'Memory is ON.' : 'Memory is OFF.');
      render();
    } catch (err) {
      setBusy(btn, false);
      setAlert(document.getElementById('repeatAlert'), err.message, 'error');
    }
  });

  document.getElementById('inlineMemoryOn')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    setBusy(btn, true, 'Turning ON…');
    try {
      const res = await api('/api/settings', { method: 'PATCH', body: { memory_enabled: true } });
      session.shop = res.shop;
      state.memory = res.memory;
      toast('Memory is ON. You can process the message again.');
      render();
    } catch (err) {
      setBusy(btn, false);
      setAlert(document.getElementById('repeatAlert'), err.message, 'error');
    }
  });

  document.getElementById('messageSelect')?.addEventListener('change', (e) => {
    const id = Number(e.target.value);
    state.selectedMessage = state.messages.find((m) => m.id === id) || null;
    state.result = null;
    state.draft = null;
    state.draftItems = [];
    render();
  });

  document.getElementById('processBtn')?.addEventListener('click', async (e) => {
    if (!state.selectedMessage) return;
    await processMessage({ message_id: state.selectedMessage.id }, e.currentTarget);
  });

  document.getElementById('simulateForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const customerId = Number(document.getElementById('simCustomer').value);
    const body = document.getElementById('simBody').value.trim();
    if (!customerId || !body) {
      setAlert(document.getElementById('repeatAlert'), 'Choose a customer and enter a message.', 'error');
      return;
    }
    const btn = e.submitter || e.target.querySelector('button[type="submit"]');
    await processMessage({ customer_id: customerId, body }, btn);
  });

  // Draft item quantity edits update totals live.
  main.querySelectorAll('[data-qty-index]').forEach((input) => {
    input.addEventListener('input', () => {
      const idx = Number(input.dataset.qtyIndex);
      const item = state.draftItems[idx];
      const qty = readQtyInput(input.value);
      if (item && qty) {
        item.qty = qty;
        const line = main.querySelector(`[data-line-total="${idx}"]`);
        if (line) line.textContent = inr(Math.round(item.qty * item.price_paise));
        const totalEl = document.getElementById('draftTotal');
        if (totalEl) totalEl.textContent = inr(state.draftItems.reduce((sum, i) => sum + Math.round(i.qty * i.price_paise), 0));
      }
    });
  });

  main.querySelectorAll('[data-remove-index]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.draftItems.splice(Number(btn.dataset.removeIndex), 1);
      render();
    });
  });

  document.getElementById('addItemBtn')?.addEventListener('click', () => {
    const productId = Number(document.getElementById('addProduct').value);
    const qty = readQtyInput(document.getElementById('addQty').value);
    const product = state.products.find((p) => p.id === productId);
    if (!product || !qty) {
      setAlert(document.getElementById('repeatAlert'), 'Choose a product and a positive quantity.', 'error');
      return;
    }
    const existing = state.draftItems.find((i) => i.product_id === productId);
    if (existing) existing.qty = Math.round((existing.qty + qty) * 1000) / 1000;
    else state.draftItems.push({ product_id: product.id, name: product.name, qty, unit: product.unit, price_paise: product.price_paise });
    setAlert(document.getElementById('repeatAlert'), '');
    render();
  });

  document.getElementById('draftDueDate')?.addEventListener('change', (e) => { state.draftMeta.due_date = e.target.value; });
  document.getElementById('draftDeliveryDate')?.addEventListener('change', (e) => { state.draftMeta.delivery_date = e.target.value; });
  document.getElementById('draftSlot')?.addEventListener('input', (e) => { state.draftMeta.delivery_slot = e.target.value; });

  document.getElementById('saveDraftBtn')?.addEventListener('click', async (e) => {
    setBusy(e.currentTarget, true, 'Saving…');
    try {
      await saveDraft();
      toast('Draft saved.');
      render();
    } catch (err) {
      setBusy(e.currentTarget, false);
      setAlert(document.getElementById('repeatAlert'), err.message, 'error');
    }
  });

  document.getElementById('confirmDraftBtn')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    setBusy(btn, true, 'Confirming…');
    try {
      const saved = await saveDraft();
      const confirmed = await api(`/api/orders/${saved.id}/confirm`, {
        method: 'POST',
        body: {
          due_date: state.draftMeta.due_date || null,
          delivery_date: state.draftMeta.delivery_date || null,
          delivery_slot: state.draftMeta.delivery_slot.trim() || null,
        },
      });
      toast(`Order ${confirmed.order_no} confirmed.`);
      location.href = `/order.html?id=${confirmed.id}`;
    } catch (err) {
      setBusy(btn, false);
      setAlert(document.getElementById('repeatAlert'), err.message, 'error');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  });
}

async function saveDraft() {
  if (!state.draft) throw new Error('No draft to save.');
  if (state.draftItems.length === 0) throw new Error('Add at least one item to the draft.');
  for (const item of state.draftItems) {
    if (!item.product_id || !(item.qty > 0)) throw new Error(`Enter a positive quantity for ${item.name}.`);
  }
  const updated = await api(`/api/orders/drafts/${state.draft.id}`, {
    method: 'PATCH',
    body: {
      items: state.draftItems.map((i) => ({ product_id: i.product_id, qty: i.qty })),
      due_date: state.draftMeta.due_date || null,
      delivery_date: state.draftMeta.delivery_date || null,
      delivery_slot: state.draftMeta.delivery_slot.trim() || null,
    },
  });
  dataFromDraft(updated);
  return updated;
}

async function refreshMessages() {
  const res = await api('/api/messages');
  state.messages = res.messages || [];
}

async function processMessage(payload, button) {
  if (state.processing) return;
  state.processing = true;
  setBusy(button, true, 'Recalling via Geniffy…');
  setAlert(document.getElementById('repeatAlert'), '');
  try {
    const result = await api('/api/messages/process', { method: 'POST', body: payload });
    state.result = result;
    state.draft = null;
    state.lastQueryMessageId = null;
    await refreshMessages();
    state.selectedMessage = state.messages.find((m) => m.id === result.message?.id) || state.messages.find((m) => m.id === payload.message_id) || null;
    if (result.outcome === 'draft_ready' && result.draft) dataFromDraft(result.draft);
    state.processing = false;
    render();
    if (result.outcome !== 'draft_ready') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      document.getElementById('outcomeArea')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  } catch (err) {
    state.processing = false;
    if (err.code === 'message_already_processed') {
      await refreshMessages().catch(() => undefined);
      state.selectedMessage = state.messages.find((m) => m.id === payload.message_id) || state.selectedMessage;
      if (state.selectedMessage?.order_id) {
        state.draft = null;
        state.result = null;
        state.processing = false;
        render();
        setAlert(document.getElementById('repeatAlert'), `${err.message}`, 'warning');
        return;
      }
    }
    render();
    setAlert(document.getElementById('repeatAlert'), err.message, 'error');
  }
}

function pickInitialMessage() {
  if (state.lastQueryMessageId) {
    const found = state.messages.find((m) => m.id === state.lastQueryMessageId);
    if (found) return found;
  }
  return state.messages.find((m) => m.status === 'new') || state.messages[0] || null;
}

try {
  const [msgRes, custRes, prodRes, memRes] = await Promise.all([
    api('/api/messages'), api('/api/customers'), api('/api/products'), api('/api/memory/status'),
  ]);
  state.messages = msgRes.messages || [];
  state.customers = custRes.customers || [];
  state.products = prodRes.products || [];
  state.memory = memRes;
  state.selectedMessage = pickInitialMessage();
  // If this message was already turned into a draft, show that draft read-only with its existing order link.
  if (state.selectedMessage?.status === 'processed' && state.selectedMessage.order_id) {
    try {
      const existing = await api(`/api/orders/${state.selectedMessage.order_id}`);
      dataFromDraft(existing);
    } catch { /* order link still shown */ }
  }
  render();
} catch (err) {
  main.setAttribute('aria-busy', 'false');
  main.innerHTML = `<div class="card card-pad"><p class="text-error">${esc(err.message)}</p></div>`;
}
