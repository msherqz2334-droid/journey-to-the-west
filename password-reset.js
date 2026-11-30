const forgotForm = document.querySelector('#forgot-form');
const resetForm = document.querySelector('#reset-form');
const message = document.querySelector('#reset-message');
const intro = document.querySelector('#reset-intro');
const token = new URLSearchParams(location.search).get('token') || '';
let csrfToken = '';

function showMessage(text, kind = 'error') {
  message.textContent = text;
  message.dataset.kind = kind;
}

async function postJson(path, body) {
  const response = await fetch(path, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
    body: JSON.stringify(body)
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || 'Something went wrong. Please try again.');
  return result;
}

async function initialize() {
  forgotForm.hidden = Boolean(token);
  resetForm.hidden = !token;
  if (token) {
    intro.textContent = 'Choose a new password for your account.';
    document.querySelector('#reset-title').innerHTML = 'Choose a new <em>password.</em>';
  }
  try {
    const response = await fetch('/api/csrf', { credentials: 'same-origin' });
    const result = await response.json();
    if (!response.ok || !result.csrfToken) throw new Error('Could not start a secure request. Refresh this page and try again.');
    csrfToken = result.csrfToken;
  } catch (error) {
    showMessage(error.message);
    forgotForm.querySelector('button').disabled = true;
    resetForm.querySelector('button').disabled = true;
  }
}

forgotForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = forgotForm.querySelector('button');
  button.disabled = true;
  showMessage('');
  try {
    const result = await postJson('/api/auth/forgot-password', { email: forgotForm.elements.email.value });
    showMessage(result.message, 'success');
    forgotForm.reset();
  } catch (error) {
    showMessage(error.message);
  } finally {
    button.disabled = false;
  }
});

resetForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const password = resetForm.elements.password.value;
  if (!/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/\d/.test(password) || !/[^A-Za-z0-9]/.test(password)) {
    showMessage('Use at least 8 characters with uppercase, lowercase, a number, and a symbol.');
    return;
  }
  const button = resetForm.querySelector('button');
  button.disabled = true;
  showMessage('');
  try {
    const result = await postJson('/api/auth/reset-password', {
      token,
      password,
      confirmPassword: resetForm.elements.confirmPassword.value
    });
    resetForm.hidden = true;
    intro.textContent = result.message;
    history.replaceState(null, '', '/password-reset.html');
    showMessage('Your password has been updated. You can now sign in.', 'success');
    document.querySelector('#back-to-login').textContent = 'Continue to login';
    window.setTimeout(() => { window.location.href = '/?auth=login'; }, 2500);
  } catch (error) {
    showMessage(error.message);
  } finally {
    button.disabled = false;
  }
});

initialize();
