const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const bcrypt = require('bcryptjs');

process.env.NODE_ENV = 'test';
process.env.SESSION_DIR = path.join(os.tmpdir(), `atlas-test-sessions-${process.pid}`);
const { app, initialize, exec, saltAndHashPassword } = require('../server');

let server;
let smtpServer;
let baseUrl;
let smtpMessages = [];
let smtpRejectedRecipient = '';

async function request(pathname, session, options = {}) {
  const headers = { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...(session.cookie ? { Cookie: session.cookie } : {}), ...(options.method && options.method !== 'GET' ? { 'X-CSRF-Token': session.csrf } : {}) };
  const response = await fetch(`${baseUrl}${pathname}`, { ...options, headers, body: options.body ? JSON.stringify(options.body) : undefined });
  const setCookie = response.headers.get('set-cookie');
  if (setCookie) session.cookie = setCookie.split(';')[0];
  const data = await response.json().catch(() => ({}));
  return { response, data, cookieHeader: setCookie };
}

async function anonymousSession() {
  const session = {};
  const result = await request('/api/csrf', session);
  session.csrf = result.data.csrfToken;
  return session;
}

async function register(session, { fullName, username, email, password = 'TravelSafe123!' }) {
  const result = await request('/api/auth/register', session, {
    method: 'POST',
    body: { fullName, username, email, phoneCountry: 'US', phoneNumber: '2025550123', country: 'United States', password, confirmPassword: password }
  });
  if (result.data.csrfToken) session.csrf = result.data.csrfToken;
  return result;
}

test.before(async () => {
  smtpServer = net.createServer((socket) => {
    socket.setEncoding('utf8');
    socket.write('220 test SMTP ready\r\n');
    let input = '';
    let message = '';
    let readingMessage = false;
    socket.on('data', (chunk) => {
      input += chunk;
      let end;
      while ((end = input.indexOf('\r\n')) !== -1) {
        const line = input.slice(0, end);
        input = input.slice(end + 2);
        if (readingMessage) {
          if (line === '.') {
            readingMessage = false;
            smtpMessages.push(message);
            message = '';
            socket.write('250 message accepted\r\n');
          } else {
            message += `${line}\r\n`;
          }
        } else if (/^(EHLO|HELO)\b/i.test(line)) socket.write('250-test.local\r\n250 PIPELINING\r\n');
        else if (/^MAIL FROM:/i.test(line)) socket.write('250 accepted\r\n');
        else if (/^RCPT TO:/i.test(line)) {
          socket.write(smtpRejectedRecipient && line.toLowerCase().includes(smtpRejectedRecipient.toLowerCase()) ? '550 recipient rejected\r\n' : '250 accepted\r\n');
        }
        else if (/^DATA$/i.test(line)) {
          readingMessage = true;
          socket.write('354 send message\r\n');
        } else if (/^QUIT$/i.test(line)) socket.write('221 goodbye\r\n');
        else socket.write('250 accepted\r\n');
      }
    });
  });
  await new Promise((resolve) => smtpServer.listen(0, '127.0.0.1', resolve));
  process.env.SMTP_HOST = '127.0.0.1';
  process.env.SMTP_PORT = String(smtpServer.address().port);
  process.env.SMTP_SECURE = 'false';
  process.env.SMTP_FROM = 'Atlas Journeys <noreply@example.test>';
  process.env.APP_BASE_URL = 'https://atlas.test';

  await initialize();
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  if (smtpServer) await new Promise((resolve) => smtpServer.close(resolve));
  fs.rmSync(process.env.SESSION_DIR, { recursive: true, force: true });
});

test('password hashes use unique bcrypt salts and remain verifiable', async () => {
  const password = 'TravelSafe123!';
  const firstHash = await saltAndHashPassword(password);
  const secondHash = await saltAndHashPassword(password);

  assert.notEqual(firstHash, secondHash);
  assert.equal(bcrypt.getRounds(firstHash), 12);
  assert.equal(await bcrypt.compare(password, firstHash), true);
  assert.equal(await bcrypt.compare('WrongPassword123!', firstHash), false);
});

test('password reset emails a single-use token, changes the password, and expires existing sessions', async () => {
  const session = await anonymousSession();
  const created = await register(session, { fullName: 'Morgan Reed', username: 'morgan', email: 'morgan@example.com' });
  assert.equal(created.response.status, 201);
  const signin = await request('/api/auth/login', session, {
    method: 'POST',
    body: { identifier: 'morgan@example.com', password: 'TravelSafe123!' }
  });
  assert.equal(signin.response.status, 200);
  session.csrf = signin.data.csrfToken;

  const unknownAccount = await request('/api/auth/forgot-password', session, {
    method: 'POST',
    body: { email: 'unknown@example.com' }
  });
  assert.equal(unknownAccount.response.status, 202);

  const sent = await request('/api/auth/forgot-password', session, {
    method: 'POST',
    body: { email: 'MORGAN@example.com' }
  });
  assert.equal(sent.response.status, 202);
  assert.match(sent.data.message, /If an account exists/);
  assert.deepEqual(sent.data, unknownAccount.data);
  const email = smtpMessages.at(-1);
  assert.match(email, /To: morgan@example\.com/i);
  const decodedEmail = email.replace(/=\r?\n/g, '').replace(/=3D/gi, '=');
  const token = decodedEmail.match(/reset-password\/([a-f0-9]{64})/i)?.[1];
  assert.ok(token, 'reset link should contain a 256-bit token');
  const resetPage = await request(`/reset-password/${token}`, {});
  assert.equal(resetPage.response.status, 200);
  assert.match(resetPage.response.headers.get('content-type'), /text\/html/);
  const verifiedToken = await request(`/api/auth/reset-password/${token}`, {});
  assert.equal(verifiedToken.response.status, 200);
  assert.deepEqual(verifiedToken.data, { valid: true });
  const invalidToken = await request(`/api/auth/reset-password/${'a'.repeat(64)}`, {});
  assert.equal(invalidToken.response.status, 400);
  const storedToken = exec('SELECT token_hash,expires_at FROM password_reset_tokens')[0];
  assert.equal(storedToken.token_hash, require('node:crypto').createHash('sha256').update(token).digest('hex'));
  assert.notEqual(storedToken.token_hash, token);
  const remainingMs = Date.parse(storedToken.expires_at) - Date.now();
  assert.ok(remainingMs > 14 * 60 * 1000);
  assert.ok(remainingMs <= 15 * 60 * 1000);

  const weakPassword = await request(`/api/auth/reset-password/${token}`, session, {
    method: 'POST',
    body: { password: 'weak', confirmPassword: 'weak' }
  });
  assert.equal(weakPassword.response.status, 400);
  const mismatchedPassword = await request(`/api/auth/reset-password/${token}`, session, {
    method: 'POST',
    body: { password: 'NewStrong8!', confirmPassword: 'OtherStrong8!' }
  });
  assert.equal(mismatchedPassword.response.status, 400);
  const changed = await request(`/api/auth/reset-password/${token}`, session, {
    method: 'POST',
    body: { password: 'NewStrong8!', confirmPassword: 'NewStrong8!' }
  });
  assert.equal(changed.response.status, 200);

  const reuseSession = await anonymousSession();
  const reused = await request(`/api/auth/reset-password/${token}`, reuseSession, {
    method: 'POST',
    body: { password: 'AnotherStrong8!', confirmPassword: 'AnotherStrong8!' }
  });
  assert.equal(reused.response.status, 400);
  const oldSession = await request('/api/bookings', session);
  assert.equal(oldSession.response.status, 401);

  smtpRejectedRecipient = 'morgan@example.com';
  const originalConsoleError = console.error;
  console.error = () => {};
  let failedDelivery;
  try {
    failedDelivery = await request('/api/auth/forgot-password', reuseSession, {
      method: 'POST',
      body: { email: 'morgan@example.com' }
    });
  } finally {
    console.error = originalConsoleError;
    smtpRejectedRecipient = '';
  }
  assert.equal(failedDelivery.response.status, 202);
  assert.deepEqual(failedDelivery.data, unknownAccount.data);
  assert.equal(exec('SELECT COUNT(*) AS count FROM password_reset_tokens')[0].count, 0);

  const nextRequest = await request('/api/auth/forgot-password', reuseSession, {
    method: 'POST',
    body: { email: 'morgan@example.com' }
  });
  assert.equal(nextRequest.response.status, 202);
  const expiredEmail = smtpMessages.at(-1).replace(/=\r?\n/g, '').replace(/=3D/gi, '=');
  const expiredToken = expiredEmail.match(/reset-password\/([a-f0-9]{64})/i)?.[1];
  assert.ok(expiredToken);
  exec("UPDATE password_reset_tokens SET expires_at='2000-01-01T00:00:00.000Z'");
  const expiredCheck = await request(`/api/auth/reset-password/${expiredToken}`, {});
  assert.equal(expiredCheck.response.status, 400);
  const expired = await request(`/api/auth/reset-password/${expiredToken}`, reuseSession, {
    method: 'POST',
    body: { password: 'ExpiredStrong8!', confirmPassword: 'ExpiredStrong8!' }
  });
  assert.equal(expired.response.status, 400);

  const loginSession = await anonymousSession();
  const oldPassword = await request('/api/auth/login', loginSession, {
    method: 'POST',
    body: { identifier: 'morgan@example.com', password: 'TravelSafe123!' }
  });
  assert.equal(oldPassword.response.status, 401);
  const newPassword = await request('/api/auth/login', loginSession, {
    method: 'POST',
    body: { identifier: 'morgan@example.com', password: 'NewStrong8!' }
  });
  assert.equal(newPassword.response.status, 200);

  const allowedRequest = await request('/api/auth/forgot-password', reuseSession, {
    method: 'POST',
    body: { email: 'unknown@example.com' }
  });
  assert.equal(allowedRequest.response.status, 202);
  const throttledRequest = await request('/api/auth/forgot-password', reuseSession, {
    method: 'POST',
    body: { email: 'unknown@example.com' }
  });
  assert.equal(throttledRequest.response.status, 429);
});

test('registration, username login, booking ownership, and cancellation', async () => {
  const owner = await anonymousSession();
  const weakPassword = await request('/api/auth/register', owner, {
    method: 'POST',
    body: { fullName: 'Avery Taylor', username: 'avery', email: 'avery@example.com', phoneCountry: 'US', phoneNumber: '2025550123', country: 'United States', password: 'weak', confirmPassword: 'weak' }
  });
  assert.equal(weakPassword.response.status, 400);

  const invalidName = await register(owner, { fullName: 'Avery Taylor2', username: 'avery', email: 'avery@example.com' });
  assert.equal(invalidName.response.status, 400);
  const invalidSymbolName = await register(owner, { fullName: 'Avery-Taylor', username: 'avery', email: 'avery@example.com' });
  assert.equal(invalidSymbolName.response.status, 400);
  const accentedName = await register(owner, { fullName: 'Élodie Martin', username: 'avery', email: 'avery@example.com' });
  assert.equal(accentedName.response.status, 400);
  const invalidEmail = await register(owner, { fullName: 'Avery Taylor', username: 'avery', email: 'avery!@example.com' });
  assert.equal(invalidEmail.response.status, 400);
  const invalidPhone = await request('/api/auth/register', owner, {
    method: 'POST',
    body: { fullName: 'Avery Taylor', username: 'avery', email: 'avery@example.com', phoneCountry: 'PK', phoneNumber: '03A00123456', country: 'Pakistan', password: 'Strong8!', confirmPassword: 'Strong8!' }
  });
  assert.equal(invalidPhone.response.status, 400);

  const created = await register(owner, { fullName: 'Avery Taylor', username: 'avery', email: 'avery@example.com', password: 'Strong8!' });
  assert.equal(created.response.status, 201);
  assert.equal(created.data.user.email, 'avery@example.com');
  const signedIn = await request('/api/auth/me', owner);
  assert.equal(signedIn.data.user.email, 'avery@example.com');
  const stored = exec('SELECT password_hash FROM users WHERE email=?', ['avery@example.com'])[0];
  assert.notEqual(stored.password_hash, 'Strong8!');
  assert.match(stored.password_hash, /^\$2/);

  const loginSession = owner;
  const login = await request('/api/auth/login', loginSession, { method: 'POST', body: { identifier: 'avery', password: 'Strong8!' } });
  assert.equal(login.response.status, 200);
  assert.equal(login.cookieHeader.match(/Expires=/), null);
  loginSession.csrf = login.data.csrfToken;
  assert.equal(login.data.user.email, 'avery@example.com');

  const catalog = await request('/api/packages', {});
  assert.equal(catalog.response.status, 200);
  assert.ok(catalog.data.length >= 20);
  assert.ok(catalog.data.some((item) => item.destination_name === 'Paris'));
  assert.ok(catalog.data.some((item) => item.destination_name === 'New York'));
  const countryList = await request('/api/countries', {});
  assert.ok(countryList.data.length >= 190);
  assert.ok(countryList.data.includes('Nigeria'));
  const phoneCountryList = await request('/api/phone-countries', {});
  assert.ok(phoneCountryList.data.some((item) => item.code === 'PK' && item.callingCode === '92'));
  assert.ok(phoneCountryList.data.some((item) => item.code === 'IN' && item.callingCode === '91'));
  assert.ok(phoneCountryList.data.some((item) => item.code === 'AE' && item.callingCode === '971'));
  const pkg = catalog.data[0];
  const departureDate = new Date(Date.now() + 45 * 86400000).toISOString().slice(0, 10);
  const returnDate = new Date(Date.now() + 50 * 86400000).toISOString().slice(0, 10);
  const bookingResult = await request('/api/bookings', loginSession, {
    method: 'POST',
    body: { packageId: pkg.id, departureCountry: 'United States', departureDate, returnDate, adults: 1, children: 0, travelClass: 'Economy', contactEmail: 'avery@example.com', contactPhone: '+1 555 010 2020', passengers: ['Avery Taylor'] }
  });
  assert.equal(bookingResult.response.status, 201);
  assert.equal(bookingResult.data.status, 'Pending');
  assert.equal(bookingResult.data.payment_status, 'Unpaid');
  assert.equal(bookingResult.data.passengers[0].full_name, 'Avery Taylor');

  const stranger = await anonymousSession();
  await register(stranger, { fullName: 'Riley Chen', username: 'riley', email: 'riley@example.com' });
  const strangerLogin = await request('/api/auth/login', stranger, {
    method: 'POST',
    body: { identifier: 'riley', password: 'TravelSafe123!' }
  });
  assert.equal(strangerLogin.response.status, 200);
  stranger.csrf = strangerLogin.data.csrfToken;
  const forbiddenAdmin = await request('/api/admin/overview', stranger);
  assert.equal(forbiddenAdmin.response.status, 403);
  const privateOrder = await request(`/api/bookings/${bookingResult.data.booking_code}`, stranger);
  assert.equal(privateOrder.response.status, 404);
  const stolenCancellation = await request(`/api/bookings/${bookingResult.data.booking_code}/cancel`, stranger, { method: 'POST', body: { reason: 'Not my booking' } });
  assert.equal(stolenCancellation.response.status, 404);

  const cancelled = await request(`/api/bookings/${bookingResult.data.booking_code}/cancel`, loginSession, { method: 'POST', body: { reason: 'Plans changed' } });
  assert.equal(cancelled.response.status, 200);
  assert.equal(cancelled.data.status, 'Cancelled');
  assert.equal(cancelled.data.cancellation.reason, 'Plans changed');
  assert.equal(cancelled.data.cancellation.fee_cents, 0);
  const repeatedCancel = await request(`/api/bookings/${bookingResult.data.booking_code}/cancel`, loginSession, { method: 'POST', body: { reason: 'Again' } });
  assert.equal(repeatedCancel.response.status, 409);

  const ownerOrders = await request('/api/bookings', loginSession);
  const strangerOrders = await request('/api/bookings', stranger);
  assert.equal(ownerOrders.data.length, 1);
  assert.equal(strangerOrders.data.length, 0);

  await request('/api/auth/logout', stranger, { method: 'POST', body: {} });
  const lockoutSession = await anonymousSession();
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const failedLogin = await request('/api/auth/login', lockoutSession, { method: 'POST', body: { identifier: 'riley', password: 'IncorrectPassword1!' } });
    assert.equal(failedLogin.response.status, 401);
  }
  const lockedLogin = await request('/api/auth/login', lockoutSession, { method: 'POST', body: { identifier: 'riley', password: 'TravelSafe123!' } });
  assert.equal(lockedLogin.response.status, 429);
});

test('profile photos are validated, persisted, and kept on the authenticated account', async () => {
  const session = await anonymousSession();
  const created = await register(session, {
    fullName: 'Jamie Rivera',
    username: 'jamierivera',
    email: 'jamie@example.com'
  });
  assert.equal(created.response.status, 201);
  assert.equal(created.data.user.profilePhotoUrl, null);

  const currentUser = await request('/api/auth/me', session);
  assert.equal(currentUser.data.user.email, 'jamie@example.com');

  const invalidPhoto = await request('/api/auth/profile-photo', session, {
    method: 'PUT',
    body: { imageData: 'data:image/jpeg;base64,bm90YW5pbWFnZQ==' }
  });
  assert.equal(invalidPhoto.response.status, 400);

  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
  const uploaded = await request('/api/auth/profile-photo', session, {
    method: 'PUT',
    body: { imageData: `data:image/jpeg;base64,${jpeg.toString('base64')}` }
  });
  assert.equal(uploaded.response.status, 200);
  assert.match(uploaded.data.user.profilePhotoUrl, /^\/api\/auth\/profile-photo\?v=/);

  const imageResponse = await fetch(`${baseUrl}${uploaded.data.user.profilePhotoUrl}`, {
    headers: { Cookie: session.cookie }
  });
  assert.equal(imageResponse.status, 200);
  assert.equal(imageResponse.headers.get('content-type'), 'image/jpeg');
  assert.deepEqual(Buffer.from(await imageResponse.arrayBuffer()), jpeg);

  const removed = await request('/api/auth/profile-photo', session, { method: 'DELETE', body: {} });
  assert.equal(removed.response.status, 200);
  assert.equal(removed.data.user.profilePhotoUrl, null);
  assert.equal((await request('/api/auth/me', session)).data.user.email, 'jamie@example.com');
});

test('Google sign-in uses the Google account photo unless a custom photo is set', async () => {
  const session = await anonymousSession();

  const originalFetch = global.fetch;
  const originalClientId = process.env.GOOGLE_CLIENT_ID;
  const googlePhotoUrl = 'https://lh3.googleusercontent.com/a/test-profile-photo';
  process.env.GOOGLE_CLIENT_ID = 'test-google-client-id';
  global.fetch = async (input, options) => {
    if (String(input).startsWith('https://oauth2.googleapis.com/tokeninfo?')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          aud: process.env.GOOGLE_CLIENT_ID,
          email_verified: true,
          name: 'Taylor Brooks',
          email: 'taylorgoogle@example.com',
          picture: googlePhotoUrl
        })
      };
    }
    return originalFetch(input, options);
  };

  try {
    const signedIn = await request('/api/auth/social/google', session, {
      method: 'POST',
      body: { credential: 'verified-test-credential' }
    });
    assert.equal(signedIn.response.status, 200);
    session.csrf = signedIn.data.csrfToken;
    assert.equal(signedIn.data.user.profilePhotoUrl, googlePhotoUrl);
    assert.equal((await request('/api/auth/me', session)).data.user.profilePhotoUrl, googlePhotoUrl);

    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
    const customPhoto = await request('/api/auth/profile-photo', session, {
      method: 'PUT',
      body: { imageData: `data:image/jpeg;base64,${jpeg.toString('base64')}` }
    });
    assert.match(customPhoto.data.user.profilePhotoUrl, /^\/api\/auth\/profile-photo\?v=/);

    const removed = await request('/api/auth/profile-photo', session, { method: 'DELETE', body: {} });
    assert.equal(removed.data.user.profilePhotoUrl, googlePhotoUrl);
  } finally {
    global.fetch = originalFetch;
    if (originalClientId === undefined) delete process.env.GOOGLE_CLIENT_ID;
    else process.env.GOOGLE_CLIENT_ID = originalClientId;
  }
});
