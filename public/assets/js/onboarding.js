import { api } from './api.js';
import { setBusy } from './ui.js';

const $ = (id) => document.getElementById(id);
const state = { language: 'en', reminderLanguage: 'bn', textSize: 'normal', memoryEnabled: true };
const langLabel = { en: 'English', bn: 'বাংলা', hi: 'हिन्दी' };

let boot;
try {
  boot = await api('/api/onboarding');
} catch (err) {
  if (err.status === 401) location.replace('/index.html');
  else throw err;
}
if (boot?.complete) location.replace('/dashboard.html');

if (boot && !boot.complete) {
  state.language = boot.shop.language || 'en';
  state.reminderLanguage = boot.shop.reminder_language || 'bn';
  state.textSize = boot.shop.text_size === 'large' ? 'large' : 'normal';
  state.memoryEnabled = boot.shop.memory_enabled !== false;
  $('ownerName').value = boot.shop.owner_name || boot.user.name || '';
  $('shopName').value = boot.shop.name || '';
  $('city').value = boot.shop.city || '';
  $('address').value = boot.shop.address || '';
  $('memoryEnabled').checked = state.memoryEnabled;
}

function press(containerSelector, activeButton) {
  document.querySelectorAll(`${containerSelector} button`).forEach((b) => b.setAttribute('aria-pressed', String(b === activeButton)));
}

document.querySelectorAll('[data-language]').forEach((btn) => {
  btn.setAttribute('aria-pressed', String(btn.dataset.language === state.language));
  btn.addEventListener('click', () => {
    state.language = btn.dataset.language;
    press('.setup-language-grid', btn);
  });
});
document.querySelectorAll('[data-reminder-lang]').forEach((btn) => {
  btn.setAttribute('aria-pressed', String(btn.dataset.reminderLang === state.reminderLanguage));
  btn.addEventListener('click', () => {
    state.reminderLanguage = btn.dataset.reminderLang;
    press('#reminderLanguages', btn);
  });
});
document.querySelectorAll('[data-text-size]').forEach((btn) => {
  btn.setAttribute('aria-pressed', String(btn.dataset.textSize === state.textSize));
  btn.addEventListener('click', () => {
    state.textSize = btn.dataset.textSize;
    press('#textSizes', btn);
  });
});

function showStep(n) {
  document.querySelectorAll('[data-step]').forEach((section) => { section.hidden = Number(section.dataset.step) !== n; });
  document.querySelectorAll('[data-step-indicator]').forEach((el) => {
    const i = Number(el.dataset.stepIndicator);
    el.classList.toggle('is-current', i === n);
    el.classList.toggle('is-done', i < n);
  });
  if (n === 4) {
    $('reviewShop').textContent = $('shopName').value.trim() || 'Your shop';
    $('reviewOwner').textContent = $('ownerName').value.trim() || 'Owner';
    $('reviewCity').textContent = $('city').value.trim() || '—';
    $('reviewLanguage').textContent = langLabel[state.language];
    $('reviewReminder').textContent = langLabel[state.reminderLanguage];
  }
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

document.querySelectorAll('[data-next]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const target = Number(btn.dataset.next);
    if (target === 2) {
      const name = $('shopName').value.trim();
      const city = $('city').value.trim();
      if (name.length < 2 || city.length < 1) {
        $('step2Error').hidden = false;
        $('step2Error').textContent = 'Enter your shop name and city to continue.';
        return;
      }
      $('step2Error').hidden = true;
    }
    showStep(target);
  });
});

$('step2Continue').addEventListener('click', () => {
  const name = $('shopName').value.trim();
  const owner = $('ownerName').value.trim();
  const city = $('city').value.trim();
  if (name.length < 2 || owner.length < 1 || city.length < 1) {
    $('step2Error').hidden = false;
    $('step2Error').textContent = 'Shop name, your name and city are required.';
    return;
  }
  $('step2Error').hidden = true;
  showStep(3);
});

$('finishSetup').addEventListener('click', async () => {
  const errorEl = $('step4Error');
  errorEl.hidden = true;
  const button = $('finishSetup');
  setBusy(button, true, 'Setting up your shop…');
  try {
    await api('/api/onboarding/complete', {
      method: 'POST',
      body: {
        shop_name: $('shopName').value.trim(),
        owner_name: $('ownerName').value.trim(),
        business_type: $('businessType').value,
        city: $('city').value.trim(),
        address: $('address').value.trim(),
        language: state.language,
        reminder_language: state.reminderLanguage,
        text_size: state.textSize,
        memory_enabled: $('memoryEnabled').checked,
      },
    });
    localStorage.setItem('hisab_lang', state.language);
    location.href = '/dashboard.html';
  } catch (err) {
    errorEl.hidden = false;
    errorEl.textContent = err.message;
    setBusy(button, false);
  }
});
