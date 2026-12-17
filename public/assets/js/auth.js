import { api } from './api.js';
import { setBusy } from './ui.js';

const $ = (id) => document.getElementById(id);
const authMessage = $('authMessage');
let mode = 'signin';

function showMessage(text) {
  authMessage.hidden = false;
  authMessage.textContent = text;
  authMessage.className = 'mt-3 p-3 rounded font-label text-label-md bg-error-container text-on-error-container';
}

function clearMessage() {
  authMessage.hidden = true;
  authMessage.textContent = '';
}

function setMode(next) {
  mode = next;
  const signin = mode === 'signin';
  $('signinForm').hidden = !signin;
  $('signupForm').hidden = signin;
  $('tabSignin').setAttribute('aria-selected', String(signin));
  $('tabSignup').setAttribute('aria-selected', String(!signin));
  $('authTitle').textContent = signin ? 'Good to see you again.' : 'Set up your Hisab account.';
  $('authSubtitle').textContent = signin
    ? 'Sign in to pick up where your shop left off.'
    : 'A few details first. Your shop setup comes next.';
  clearMessage();
}

$('tabSignin').addEventListener('click', () => setMode('signin'));
$('tabSignup').addEventListener('click', () => setMode('signup'));

$('signinForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  clearMessage();
  const phone = $('signinPhone').value.replace(/[^\d+]/g, '');
  const password = $('signinPassword').value;
  if (phone.replace(/\D/g, '').length < 10) return showMessage('Enter a valid mobile number.');
  if (!password) return showMessage('Enter your password.');
  const button = $('signinButton');
  setBusy(button, true, 'Signing in…');
  try {
    const data = await api('/api/auth/login', { method: 'POST', body: { phone, password } });
    location.href = data.shop.onboarding_complete ? '/dashboard.html' : '/onboarding.html';
  } catch (err) {
    showMessage(err.message);
    setBusy(button, false);
  }
});

$('signupForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  clearMessage();
  const name = $('signupName').value.trim();
  const phone = $('signupPhone').value.replace(/[^\d+]/g, '');
  const password = $('signupPassword').value;
  if (name.length < 2) return showMessage('Enter your name.');
  if (phone.replace(/\D/g, '').length < 10) return showMessage('Enter a valid mobile number.');
  if (password.length < 6) return showMessage('Password must be at least 6 characters.');
  const button = $('signupButton');
  setBusy(button, true, 'Creating account…');
  try {
    await api('/api/auth/signup', { method: 'POST', body: { name, phone, password } });
    location.href = '/onboarding.html';
  } catch (err) {
    showMessage(err.message);
    setBusy(button, false);
  }
});

$('demoButton').addEventListener('click', async () => {
  clearMessage();
  const button = $('demoButton');
  setBusy(button, true, 'Opening demo shop…');
  try {
    await api('/api/auth/demo', { method: 'POST' });
    location.href = '/dashboard.html';
  } catch (err) {
    showMessage(err.message);
    setBusy(button, false);
  }
});

// If a valid session already exists, skip the sign-in screen.
api('/api/auth/me').then((session) => {
  location.replace(session.shop.onboarding_complete ? '/dashboard.html' : '/onboarding.html');
}).catch(() => undefined);
