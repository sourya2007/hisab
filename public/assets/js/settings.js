import { api } from './api.js';
import { setLang, t } from './i18n.js';
import {
  esc, initProtectedPage, pageHeading, setAlert, setBusy, toast,
} from './ui.js';

const main = document.getElementById('pageContent');
let session;
try {
  session = await initProtectedPage('settings');
} catch (err) {
  main.innerHTML = `<div class="card card-pad"><p class="text-error">${esc(err.message)}</p></div>`;
  throw err;
}

const state = { shop: null, memory: null, resetting: false };

const BUSINESS_TYPES = [
  ['grocery', 'Grocery / kirana'],
  ['dairy', 'Dairy'],
  ['vegetables', 'Vegetables & fruits'],
  ['meat_fish', 'Meat & fish'],
  ['bakery', 'Bakery'],
  ['general', 'General store'],
  ['other', 'Other'],
];

function memorySummary(m) {
  if (!m) return '';
  const label = !m.memory_enabled ? 'Memory switched OFF'
    : m.status === 'not_configured' ? 'Geniffy not connected'
      : m.status === 'degraded' ? 'Memory degraded — some events failed'
        : 'Memory connected';
  const cls = !m.memory_enabled || m.status === 'not_configured' ? 'bg-warning-container text-on-warning-container'
    : m.status === 'degraded' ? 'bg-error-container text-on-error-container' : 'bg-success-container text-on-success-container';
  return `<div class="flex flex-wrap items-center gap-2">
    <span class="badge ${cls}">${esc(label)}</span>
    <span class="font-body text-label-md text-on-surface-variant">Space <code class="font-mono">${esc(m.space)}</code> · ${m.counts.synced} synced · ${m.counts.pending} pending · ${m.counts.failed} failed</span>
  </div>`;
}

function render() {
  const shop = state.shop;
  const m = state.memory;
  main.innerHTML = `
    ${pageHeading(t('settings_title'), t('settings_sub'), '<a class="btn-secondary" href="/memory.html">Memory status</a>')}
    <div id="settingsAlert" hidden></div>
    <form id="settingsForm" class="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start" novalidate>
      <section class="card card-pad lg:col-span-2 flex flex-col gap-4">
        <div>
          <h2 class="font-headline text-headline-md text-on-surface">Shop profile</h2>
          <p class="font-body text-label-md text-on-surface-variant">Used on orders, reminders and customer messages.</p>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div class="field">
            <label class="label" for="shopName">Shop name</label>
            <input id="shopName" class="input" type="text" maxlength="100" required value="${esc(shop.name)}"/>
          </div>
          <div class="field">
            <label class="label" for="ownerName">Owner name</label>
            <input id="ownerName" class="input" type="text" maxlength="80" required value="${esc(shop.owner_name)}"/>
          </div>
          <div class="field">
            <label class="label" for="businessType">Business type</label>
            <select id="businessType" class="input">
              ${BUSINESS_TYPES.map(([value, label]) => `<option value="${value}" ${shop.business_type === value ? 'selected' : ''}>${esc(label)}</option>`).join('')}
              ${BUSINESS_TYPES.some(([v]) => v === shop.business_type) ? '' : `<option value="${esc(shop.business_type)}" selected>${esc(shop.business_type)}</option>`}
            </select>
          </div>
          <div class="field">
            <label class="label" for="shopPhone">Shop phone</label>
            <input id="shopPhone" class="input" type="tel" maxlength="20" value="${esc(shop.phone || '')}"/>
          </div>
          <div class="field">
            <label class="label" for="shopCity">City / town</label>
            <input id="shopCity" class="input" type="text" maxlength="80" required value="${esc(shop.city)}"/>
          </div>
          <div class="field">
            <label class="label" for="shopAddress">Address</label>
            <input id="shopAddress" class="input" type="text" maxlength="200" value="${esc(shop.address || '')}"/>
          </div>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div class="field">
            <label class="label" for="appLanguage">App language</label>
            <select id="appLanguage" class="input">
              <option value="en" ${shop.language === 'en' ? 'selected' : ''}>English</option>
              <option value="bn" ${shop.language === 'bn' ? 'selected' : ''}>বাংলা (Bengali)</option>
              <option value="hi" ${shop.language === 'hi' ? 'selected' : ''}>हिन्दी (Hindi)</option>
            </select>
          </div>
          <div class="field">
            <label class="label" for="reminderLanguage">Default reminder language</label>
            <select id="reminderLanguage" class="input">
              <option value="bn" ${shop.reminder_language === 'bn' ? 'selected' : ''}>বাংলা (Bengali)</option>
              <option value="hi" ${shop.reminder_language === 'hi' ? 'selected' : ''}>हिन्दी (Hindi)</option>
              <option value="en" ${shop.reminder_language === 'en' ? 'selected' : ''}>English</option>
            </select>
          </div>
          <div class="field">
            <label class="label" for="textSize">Text size</label>
            <select id="textSize" class="input">
              <option value="normal" ${shop.text_size !== 'large' ? 'selected' : ''}>Normal</option>
              <option value="large" ${shop.text_size === 'large' ? 'selected' : ''}>Large (easier to read)</option>
            </select>
          </div>
        </div>
        <div class="p-4 rounded border border-outline-variant bg-surface-container-low flex flex-col gap-2">
          <label class="flex items-start gap-3 cursor-pointer" for="memoryEnabled">
            <input id="memoryEnabled" type="checkbox" class="mt-1 w-5 h-5 accent-[#315B45]" ${shop.memory_enabled ? 'checked' : ''}/>
            <span>
              <span class="block font-label text-label-lg text-on-surface">Use Geniffy memory for repeat orders</span>
              <span class="block font-body text-label-md text-on-surface-variant">When ON, a repeat order needs a Geniffy briefing before a draft is prepared. When OFF, Hisab will not recall previous orders from local history.</span>
            </span>
          </label>
          ${memorySummary(m)}
        </div>
        <div class="flex flex-wrap gap-2 justify-end">
          <button type="submit" id="saveSettingsBtn" class="btn-primary">${esc(t('save_changes'))}</button>
        </div>
      </section>
      <aside class="flex flex-col gap-6 lg:sticky lg:top-24 w-full">
        <section class="card card-pad flex flex-col gap-3">
          <h2 class="font-headline text-headline-md text-on-surface">Account</h2>
          <dl class="font-body text-body-md">
            <dt class="font-label text-label-md text-on-surface-variant">Signed in as</dt>
            <dd class="text-on-surface">${esc(session.user.name)} · ${esc(session.user.phone)}</dd>
            <dt class="font-label text-label-md text-on-surface-variant mt-2">Demo shop</dt>
            <dd class="text-on-surface">${shop.is_demo ? 'Yes — fictional shop for the demo' : 'No — your own shop data'}</dd>
          </dl>
          <button type="button" id="logoutBtn" class="btn-secondary self-start"><span class="material-symbols-outlined text-[19px]" aria-hidden="true">logout</span>${esc(t('sign_out'))}</button>
        </section>
        ${shop.is_demo ? `<section class="card card-pad flex flex-col gap-3 border-terracotta">
          <h2 class="font-headline text-headline-md text-on-surface">Reset demo data</h2>
          <p class="font-body text-body-md text-on-surface-variant">Restores the fictional Maa Annapurna Stores shop to its starting state: Maya Das’s 09 Dec order with ₹450 outstanding, sample customers and inbox messages, and a fresh memory space. Only the demo shop is affected.</p>
          <button type="button" id="resetDemoBtn" class="btn-danger self-start" ${state.resetting ? 'disabled' : ''}>
            <span class="material-symbols-outlined text-[19px]" aria-hidden="true">restart_alt</span>${state.resetting ? 'Resetting…' : 'Reset demo shop'}
          </button>
        </section>` : ''}
        <section class="card card-pad flex flex-col gap-2">
          <h2 class="font-headline text-headline-md text-on-surface">More</h2>
          <a class="link-primary" href="/products.html">Manage products &amp; prices</a>
          <a class="link-primary" href="/memory.html">Geniffy memory status</a>
          <a class="link-primary" href="/onboarding.html">Re-run shop setup</a>
        </section>
      </aside>
    </form>`;
  main.setAttribute('aria-busy', 'false');
  attach();
}

function attach() {
  const alertEl = () => document.getElementById('settingsAlert');

  document.getElementById('settingsForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const shopName = document.getElementById('shopName').value.trim();
    const ownerName = document.getElementById('ownerName').value.trim();
    const city = document.getElementById('shopCity').value.trim();
    if (shopName.length < 2) { setAlert(alertEl(), 'Shop name is too short.', 'error'); return; }
    if (!ownerName) { setAlert(alertEl(), 'Owner name is required.', 'error'); return; }
    if (!city) { setAlert(alertEl(), 'Enter your city or town.', 'error'); return; }
    const body = {
      shop_name: shopName,
      owner_name: ownerName,
      business_type: document.getElementById('businessType').value,
      city,
      phone: document.getElementById('shopPhone').value.trim(),
      address: document.getElementById('shopAddress').value.trim(),
      language: document.getElementById('appLanguage').value,
      reminder_language: document.getElementById('reminderLanguage').value,
      text_size: document.getElementById('textSize').value,
      memory_enabled: document.getElementById('memoryEnabled').checked,
    };
    const btn = document.getElementById('saveSettingsBtn');
    setBusy(btn, true, 'Saving…');
    try {
      const res = await api('/api/settings', { method: 'PATCH', body });
      state.shop = res.shop;
      state.memory = res.memory;
      session.shop = res.shop;
      document.documentElement.dataset.textSize = res.shop.text_size === 'large' ? 'large' : 'normal';
      if (res.shop.language !== document.documentElement.lang) setLang(res.shop.language);
      toast('Settings saved.');
      // Re-render the shell header with the updated shop name.
      location.reload();
    } catch (err) {
      setBusy(btn, false);
      setAlert(alertEl(), err.message, 'error');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  });

  document.getElementById('logoutBtn')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    setBusy(btn, true, 'Signing out…');
    try {
      await api('/api/auth/logout', { method: 'POST' });
    } catch { /* cookie is cleared client-side by redirecting to sign in */ }
    location.replace('/index.html');
  });

  document.getElementById('resetDemoBtn')?.addEventListener('click', async (e) => {
    if (!window.confirm('Reset the demo shop? This restores the starting demo data and replaces the current demo shop data.')) return;
    const btn = e.currentTarget;
    state.resetting = true;
    setBusy(btn, true, 'Resetting demo…');
    try {
      const res = await api('/api/demo/reset', { method: 'POST' });
      if (res.warnings?.length) {
        toast('Demo reset done with memory warnings.', 'error');
      } else {
        toast('Demo shop reset.');
      }
      location.href = '/dashboard.html';
    } catch (err) {
      state.resetting = false;
      setBusy(btn, false);
      setAlert(alertEl(), err.message, 'error');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  });
}

try {
  const res = await api('/api/settings');
  state.shop = res.shop;
  state.memory = res.memory;
  render();
} catch (err) {
  main.setAttribute('aria-busy', 'false');
  main.innerHTML = `<div class="card card-pad"><p class="text-error">${esc(err.message)}</p></div>`;
}
