// Shared by login.html and signup.html: details -> OTP -> next step.
const $ = (id) => document.getElementById(id);
const signup = $('detailsForm').dataset.mode === 'signup';
const PAGES = { payment: 'payment.html', 'verify-phone': 'verify-phone.html' };
let phone = '', timer;

function pageFor(me) {
  const next = new URLSearchParams(location.search).get('next') || '';
  const safe = /^[a-z0-9-]+\.html$/i.test(next) && !['login.html', 'signup.html'].includes(next);
  return PAGES[me.account && me.account.nextStep] || (safe ? next : 'dashboard.html');
}

function showError(message) {
  $('error').textContent = message || '';
  $('error').hidden = !message;
}
const textOf = (err) => (err.status ? err.message : 'Cannot reach the server. Please try again.');

function cooldown() {
  let left = 60;
  clearInterval(timer);
  const tick = () => {
    $('resend').disabled = left > 0;
    $('resend').textContent = left > 0 ? 'Resend code in ' + left + 's' : 'Resend code';
    if (left-- <= 0) clearInterval(timer);
  };
  tick();
  timer = setInterval(tick, 1000);
}

function showStep(otp) {
  $('detailsForm').hidden = otp;
  $('otpForm').hidden = !otp;
  showError('');
  if (otp) { $('sentTo').textContent = phone; $('otp').value = ''; $('otp').focus(); }
}

$('detailsForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  phone = $('phone').value.trim();
  if (phone.replace(/\D/g, '').length < 10) return showError('Enter a valid WhatsApp number.');
  const body = { phone };
  if (signup) {
    body.fullName = $('fullName').value.trim();
    body.businessName = $('businessName').value.trim();
    body.email = $('email').value.trim();
  }
  const btn = e.submitter;
  btn.disabled = true;
  showError('');
  try {
    await api(signup ? '/auth/signup' : '/auth/login/send-code', { method: 'POST', body });
    showStep(true);
    cooldown();
  } catch (err) {
    // A code was sent recently: let them type that one
    const recent = err.status === 429 && /60 seconds/.test(err.message);
    if (recent) showStep(true);
    showError(textOf(err));
  }
  btn.disabled = false;
});

$('otpForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const otp = $('otp').value.trim();
  if (!/^\d{6}$/.test(otp)) return showError('Enter the six-digit code.');
  const btn = e.submitter;
  btn.disabled = true;
  try {
    const me = await api('/auth/login/verify', { method: 'POST', body: { phone, otp } });
    location.replace(pageFor(me));
  } catch (err) {
    showError(textOf(err));
    btn.disabled = false;
  }
});

$('resend').addEventListener('click', async () => {
  showError('');
  try {
    await api('/auth/login/send-code', { method: 'POST', body: { phone } });
    cooldown();
  } catch (err) { showError(textOf(err)); }
});
$('change').addEventListener('click', () => showStep(false));

api('/auth/me').then((me) => location.replace(pageFor(me))).catch(() => {});