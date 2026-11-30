const resetForm = document.querySelector('#reset-form');
const message = document.querySelector('#reset-message');
const intro = document.querySelector('#reset-intro');
const requestNewLink = document.querySelector('#request-new-link');
const passwordInput = resetForm.elements.password;
const confirmInput = resetForm.elements.confirmPassword;
const submitButton = resetForm.querySelector('button[type="submit"]');
const strengthMeter = document.querySelector('#strength-meter');
const strengthLabel = document.querySelector('#strength-label');
const passwordMatch = document.querySelector('#password-match');
const token = location.pathname.split('/').pop() || '';
let csrfToken = '';
let tokenIsValid = false;

function showMessage(text, kind = 'error') {
  message.textContent = text;
  message.dataset.kind = kind;
}

function passwordRules(password) {
  return {
    length: password.length >= 8,
    upper: /[A-Z]/.test(password),
    lower: /[a-z]/.test(password),
    number: /\d/.test(password),
    symbol: /[^A-Za-z0-9]/.test(password)
  };
}

function updatePasswordFeedback() {
  const rules = passwordRules(passwordInput.value);
  const score = Object.values(rules).filter(Boolean).length;
  document.querySelectorAll('[data-rule]').forEach((item) => {
    item.classList.toggle('met', rules[item.dataset.rule]);
  });
  strengthMeter.style.width = `${score * 20}%`;
  strengthMeter.dataset.strength = score <= 2 ? 'weak' : score === 3 ? 'fair' : score === 4 ? 'strong' : 'very-strong';
  strengthLabel.textContent = passwordInput.value
    ? ['Very weak', 'Very weak', 'Weak', 'Fair', 'Strong', 'Very strong'][score]
    : 'Enter a password to check its strength.';

  const matches = confirmInput.value.length > 0 && passwordInput.value === confirmInput.value;
  passwordMatch.textContent = !confirmInput.value ? '' : matches ? 'Passwords match.' : 'Passwords do not match.';
  passwordMatch.dataset.match = String(matches);
  submitButton.disabled = !tokenIsValid || score !== 5 || !matches;
}

async function requestJson(url, options = {}) {
  const response = await fetch(url, {
    credentials: 'same-origin',
    ...options,
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.method && options.method !== 'GET' ? { 'X-CSRF-Token': csrfToken } : {}),
      ...options.headers
    }
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || 'Something went wrong. Please try again.');
  return result;
}

async function initialize() {
  if (!/^[a-f0-9]{64}$/.test(token)) {
    showMessage('This password reset link is invalid or has expired. Request a new one.');
    requestNewLink.hidden = false;
    resetForm.hidden = true;
    return;
  }

  try {
    const csrf = await requestJson('/api/csrf');
    csrfToken = csrf.csrfToken;
    await requestJson(`/api/auth/reset-password/${token}`);
    tokenIsValid = true;
    resetForm.hidden = false;
    updatePasswordFeedback();
    passwordInput.focus();
  } catch (error) {
    resetForm.hidden = true;
    requestNewLink.hidden = false;
    showMessage(error.message);
  }
}

passwordInput.addEventListener('input', updatePasswordFeedback);
confirmInput.addEventListener('input', updatePasswordFeedback);

document.querySelectorAll('[data-toggle-password]').forEach((button) => {
  button.addEventListener('click', () => {
    const input = document.getElementById(button.dataset.togglePassword);
    const reveal = input.type === 'password';
    input.type = reveal ? 'text' : 'password';
    button.textContent = reveal ? 'Hide' : 'Show';
    button.setAttribute('aria-label', `${reveal ? 'Hide' : 'Show'} ${input.id === 'new-password' ? 'new password' : 'confirm password'}`);
    button.setAttribute('aria-pressed', String(reveal));
  });
});

resetForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  updatePasswordFeedback();
  if (submitButton.disabled) return;

  submitButton.disabled = true;
  const original = submitButton.innerHTML;
  submitButton.textContent = 'Updating password…';
  showMessage('');
  try {
    const result = await requestJson(`/api/auth/reset-password/${token}`, {
      method: 'POST',
      body: JSON.stringify({ password: passwordInput.value, confirmPassword: confirmInput.value })
    });
    resetForm.hidden = true;
    intro.textContent = result.message;
    document.querySelector('#back-to-login').textContent = 'Continue to login';
    showMessage('Password updated successfully. Redirecting you to login…', 'success');
    window.setTimeout(() => { window.location.href = '/?auth=login'; }, 2500);
  } catch (error) {
    showMessage(error.message);
    submitButton.disabled = false;
  } finally {
    submitButton.innerHTML = original;
  }
});

initialize();
