import { api } from './api.js';
import { t } from './i18n.js';
import {
  emptyState, esc, formatQty, inr, initProtectedPage, pageHeading, paiseToRupeesInput, rupeesToPaise, setAlert, setBusy, toast, unitLabel,
} from './ui.js';

const main = document.getElementById('pageContent');
try {
  await initProtectedPage('products');
} catch (err) {
  main.innerHTML = `<div class="card card-pad"><p class="text-error">${esc(err.message)}</p></div>`;
  throw err;
}

const UNITS = [
  ['kg', 'kg'], ['gram', 'gram (g)'], ['litre', 'litre (L)'], ['ml', 'ml'],
  ['piece', 'piece (pcs)'], ['packet', 'packet'], ['dozen', 'dozen'],
];

const state = {
  products: [],
  search: '',
  showInactive: true,
  formOpen: false,
  editing: null,
};

function visible() {
  const q = state.search.trim().toLowerCase();
  return state.products
    .filter((p) => state.showInactive || p.active)
    .filter((p) => !q || p.name.toLowerCase().includes(q) || p.aliases_list.some((a) => a.toLowerCase().includes(q)));
}

function renderForm() {
  const p = state.editing;
  if (!state.formOpen) return '';
  return `<section class="card card-pad" aria-label="${p ? 'Edit product' : 'Add product'}">
    <div class="flex items-center justify-between gap-3">
      <h2 class="font-headline text-headline-md text-on-surface">${p ? `Edit ${esc(p.name)}` : esc(t('add_product'))}</h2>
      <button type="button" id="closeFormBtn" class="btn-ghost">Close</button>
    </div>
    <form id="productForm" class="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-end" novalidate>
      <div class="field">
        <label class="label" for="prodName">Name</label>
        <input id="prodName" class="input" type="text" maxlength="100" required value="${esc(p?.name || '')}" placeholder="e.g. Basmati rice"/>
      </div>
      <div class="field">
        <label class="label" for="prodPrice">Price per unit (₹)</label>
        <input id="prodPrice" class="input text-right tabular-nums" type="text" inputmode="decimal" required value="${p ? esc(paiseToRupeesInput(p.price_paise)) : ''}" placeholder="e.g. 60"/>
      </div>
      <div class="field">
        <label class="label" for="prodUnit">Unit</label>
        <select id="prodUnit" class="input">
          ${UNITS.map(([value, label]) => `<option value="${value}" ${(p?.unit || 'kg') === value ? 'selected' : ''}>${esc(label)}</option>`).join('')}
        </select>
      </div>
      <div class="field">
        <label class="label" for="prodAliases">Aliases <span class="font-normal text-on-surface-variant">(optional)</span></label>
        <input id="prodAliases" class="input" type="text" maxlength="500" value="${esc(p?.aliases || '')}" placeholder="chal, chawal, rice"/>
      </div>
      <div class="sm:col-span-2 lg:col-span-4 flex flex-wrap items-center justify-between gap-3">
        <label class="flex items-center gap-2 font-body text-body-md text-on-surface cursor-pointer" for="prodActive">
          <input id="prodActive" type="checkbox" class="w-5 h-5 accent-[#315B45]" ${!p || p.active ? 'checked' : ''}/>
          Active for new orders
        </label>
        <div class="flex flex-wrap gap-2">
          <button type="button" id="cancelFormBtn" class="btn-secondary">${esc(t('cancel'))}</button>
          <button type="submit" id="saveProductBtn" class="btn-primary">${p ? esc(t('save_changes')) : esc(t('add_product'))}</button>
        </div>
      </div>
      <p class="sm:col-span-2 lg:col-span-4 font-body text-label-md text-on-surface-variant">Aliases help recognise customer wording like “chal” or “aata” when parsing messages. Separate them with commas.</p>
    </form>
  </section>`;
}

function render() {
  const rows = visible();
  const activeCount = state.products.filter((p) => p.active).length;
  main.innerHTML = `
    ${pageHeading(t('product_title'), t('product_sub'), `
      <a class="btn-secondary" href="/new-order.html">${esc(t('new_order'))}</a>
      <button type="button" id="openFormBtn" class="btn-primary"><span class="material-symbols-outlined text-[20px]" aria-hidden="true">add</span>${esc(t('add_product'))}</button>
    `)}
    <div id="productsAlert" hidden></div>
    ${renderForm()}
    <section class="card">
      <div class="p-4 lg:p-5 border-b border-outline-variant flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 class="font-headline text-headline-md text-on-surface">Catalogue</h2>
          <p class="font-body text-label-md text-on-surface-variant">${activeCount} active of ${state.products.length} products</p>
        </div>
        <div class="flex flex-wrap items-center gap-3">
          <label class="flex items-center gap-2 font-body text-body-md text-on-surface cursor-pointer" for="showInactive">
            <input id="showInactive" type="checkbox" class="w-4 h-4 accent-[#315B45]" ${state.showInactive ? 'checked' : ''}/>
            Show inactive
          </label>
          <div class="relative w-full sm:w-64">
            <label class="sr-only" for="productSearch">Search products</label>
            <span class="material-symbols-outlined text-[20px] text-on-surface-variant absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true">search</span>
            <input id="productSearch" class="input pl-10" type="search" placeholder="Search name or alias" value="${esc(state.search)}"/>
          </div>
        </div>
      </div>
      <div class="divide-y divide-outline-variant">
        ${rows.length ? rows.map((p) => `<div class="p-4 lg:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${p.active ? '' : 'opacity-70'}">
          <div class="min-w-0">
            <div class="flex flex-wrap items-center gap-2">
              <p class="font-title text-title-md text-on-surface">${esc(p.name)}</p>
              <span class="badge bg-surface-container text-on-surface-variant">${esc(unitLabel(p.unit))}</span>
              ${p.active ? '' : '<span class="badge bg-warning-container text-on-warning-container">Inactive</span>'}
            </div>
            <p class="font-body text-label-md text-on-surface-variant">${p.aliases_list.length ? `Aliases: ${esc(p.aliases_list.join(', '))}` : 'No aliases saved'}</p>
          </div>
          <div class="flex flex-wrap items-center gap-3 sm:justify-end shrink-0">
            <p class="font-title text-title-lg amount text-on-surface">${esc(inr(p.price_paise))}<span class="font-body text-label-md text-on-surface-variant"> / ${esc(formatQty(1))} ${esc(unitLabel(p.unit))}</span></p>
            <button type="button" class="btn-secondary" data-edit-product="${p.id}">Edit</button>
            <button type="button" class="btn-ghost" data-toggle-product="${p.id}">${p.active ? 'Deactivate' : 'Activate'}</button>
          </div>
        </div>`).join('') : emptyState(state.search ? 'No products matched your search.' : 'No products yet.', state.search ? 'Try a different name or alias.' : 'Add products with prices so new orders can use them.')}
      </div>
    </section>`;
  main.setAttribute('aria-busy', 'false');
  attach();
}

async function reload() {
  const res = await api('/api/products?include_inactive=1');
  state.products = res.products || [];
  render();
}

function attach() {
  const alertEl = () => document.getElementById('productsAlert');
  const closeForm = () => {
    state.formOpen = false;
    state.editing = null;
    render();
  };

  document.getElementById('openFormBtn')?.addEventListener('click', () => {
    state.formOpen = true;
    state.editing = null;
    render();
    document.getElementById('prodName')?.focus();
  });
  document.getElementById('closeFormBtn')?.addEventListener('click', closeForm);
  document.getElementById('cancelFormBtn')?.addEventListener('click', closeForm);

  document.getElementById('showInactive')?.addEventListener('change', (e) => {
    state.showInactive = e.target.checked;
    render();
  });

  document.getElementById('productSearch')?.addEventListener('input', (e) => {
    state.search = e.target.value;
    render();
    const input = document.getElementById('productSearch');
    if (input) { input.focus(); input.setSelectionRange(input.value.length, input.value.length); }
  });

  main.querySelectorAll('[data-edit-product]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.editing = state.products.find((p) => p.id === Number(btn.dataset.editProduct)) || null;
      state.formOpen = Boolean(state.editing);
      render();
      document.getElementById('prodName')?.focus();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  });

  main.querySelectorAll('[data-toggle-product]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const p = state.products.find((x) => x.id === Number(btn.dataset.toggleProduct));
      if (!p) return;
      setBusy(btn, true, 'Saving…');
      try {
        await api(`/api/products/${p.id}`, { method: 'PATCH', body: { active: !p.active } });
        toast(`${p.name} ${p.active ? 'deactivated' : 'activated'}.`);
        await reload();
      } catch (err) {
        setBusy(btn, false);
        setAlert(alertEl(), err.message, 'error');
      }
    });
  });

  document.getElementById('productForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = document.getElementById('prodName').value.trim();
    const pricePaise = rupeesToPaise(document.getElementById('prodPrice').value);
    if (!name) { setAlert(alertEl(), 'Product name is required.', 'error'); return; }
    if (pricePaise === null) { setAlert(alertEl(), 'Enter a valid price in rupees, e.g. 60 or 60.50.', 'error'); return; }
    const body = {
      name,
      unit: document.getElementById('prodUnit').value,
      price_paise: pricePaise,
      aliases: document.getElementById('prodAliases').value.trim(),
      active: document.getElementById('prodActive').checked,
    };
    const btn = document.getElementById('saveProductBtn');
    setBusy(btn, true, 'Saving…');
    try {
      if (state.editing) {
        await api(`/api/products/${state.editing.id}`, { method: 'PATCH', body });
        toast(`${name} updated.`);
      } else {
        await api('/api/products', { method: 'POST', body });
        toast(`${name} added.`);
      }
      state.formOpen = false;
      state.editing = null;
      await reload();
    } catch (err) {
      setBusy(btn, false);
      setAlert(alertEl(), err.message, 'error');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  });
}

try {
  await reload();
} catch (err) {
  main.setAttribute('aria-busy', 'false');
  main.innerHTML = `<div class="card card-pad"><p class="text-error">${esc(err.message)}</p></div>`;
}
