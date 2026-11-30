# Atlas Journeys

A responsive international travel booking demonstration built with Express, server-side sessions, and SQLite. It includes account registration/sign-in, a seeded destination and package catalog, server-priced booking requests, customer order tracking, cancellation, and role-checked administration.

The trip search suggests countries worldwide for both origin and destination and filters a growing set of sample trips across the Americas, Africa, Europe, Asia, and Oceania. A country without a sample itinerary remains searchable but is not presented as bookable inventory.

**Demo boundary:** The sample itineraries, prices, reviews, and promotions are illustrative. Booking requests are not reservations. No airline, hotel, tour provider, ticketing system, email service, or payment processor is connected. Orders remain unpaid, provider confirmations are never fabricated, and cancellation refund amounts are estimates only.

## Requirements

- Node.js 20 or later and npm
- Windows, macOS, or Linux
- No separate database server or native build tools are required. SQLite is persisted locally using the portable `sql.js` WebAssembly runtime.

## Install and run on Windows PowerShell

From the project folder:

```powershell
npm install
Copy-Item .env.example .env
node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"
```

Copy the generated value into `.env` as `SESSION_SECRET`. Do not commit `.env` or share the secret. The example file is configuration guidance only.

Then start the app:

```powershell
npm start
```

Open [http://localhost:3000](http://localhost:3000). On the first start, the app creates `data/travel.sqlite`, applies `schema.sql`, and seeds sample destinations and packages. Existing databases receive the profile-photo columns automatically at startup; no manual migration or user-data changes are needed. The local database and session files are ignored by git.

Visitors can explore without signing in; authentication is requested when needed for a booking. Newly created accounts are signed in immediately and shown in the header account menu. Select the avatar to add or change a profile photo, switch accounts, or log out. Photos are resized to a small JPEG and stored with the user record; the server session keeps the account signed in across pages and tabs.

If Windows reports `EPERM` while renaming files under `data/sessions`, set `SESSION_STORE=memory` in the local `.env` to avoid file-backed session writes during development. Sessions are cleared when the server restarts; do not use this setting for production.

### Configure password reset email

Password recovery sends a single-use link over SMTP. The local `.env` uses Gmail SMTP on port 587 with STARTTLS. Set `SMTP_USER` and `SMTP_FROM` to your Gmail address and `SMTP_PASS` to a Google App Password (not your Google account password). Google requires 2-Step Verification to create an App Password. Keep the App Password private and enter it directly in `.env`; do not commit or share the file. Set `APP_BASE_URL` to the public HTTPS address of the site in production. Reset requests return a configuration error until SMTP and `APP_BASE_URL` are configured. Requests show the same confirmation for registered and unregistered addresses; reset links expire after 15 minutes and can only be used once.

The login dialog links to `/password-reset.html`. Reset emails open `/reset-password/<token>`; the page checks the token before accepting a new password. The API uses `/api/auth/forgot-password`, `/api/auth/reset-password/:token` (token check and submit), and retains `/api/auth/reset-password` for older reset links.

For local testing from another device on the same Wi-Fi, set `APP_BASE_URL` to `http://<computer-LAN-IP>:3000` instead of `localhost`. Keep the server running, allow it through Windows Firewall on private networks if prompted, and open the link while the other device is on that Wi-Fi. A LAN address works only on that network and may change; use a stable public HTTPS address for links that must work anywhere.

To use a different port or data location, edit `.env`. `DB_FILE` and `SESSION_DIR` can point to persistent writable paths.

## Create an administrator

With the server stopped and `.env` configured, run:

```powershell
node admin.js admin@example.com atlasadmin
```

Enter a strong password at the masked terminal prompt. The command hashes it with bcrypt and creates or promotes that account to the `admin` role. Sign in with the email or username; the Admin link appears for administrator accounts.

## Tests

```powershell
npm test
```

The HTTP workflow tests cover password validation and hashing, registration, username login, booking creation, unpaid payment status, cross-account order privacy, cancellation eligibility, duplicate-cancellation rejection, password-reset email delivery, token validation/expiry/reuse, password changes, session invalidation, delivery failures, reset-request rate limiting, and profile-photo upload, retrieval, and removal.

## Production configuration

Set `NODE_ENV=production`, use a newly generated `SESSION_SECRET`, configure `DB_FILE` and `SESSION_DIR` on durable private storage, configure the SMTP variables and `APP_BASE_URL` in the hosting provider's environment settings, and terminate HTTPS at the application or a trusted reverse proxy. On Render, set the SMTP credentials, sender, and deployed HTTPS `APP_BASE_URL` in the service's Environment page; `render.yaml` declares these variables without embedding secrets. Production cookies are marked `Secure`; serve the app only over HTTPS. Back up the SQLite database and session directory, apply least-privilege filesystem permissions, and monitor failed-login traffic. The sample file-backed session store is suitable for a single-instance demonstration deployment; use a shared production session store for multiple app instances.

Do not expose the database, session files, or `.env` publicly. Configure a real payment provider and travel supplier API before describing any order as paid or any travel service as reserved. Provider webhooks must be authenticated and should be the only source of payment or supplier-confirmation status.

## Project structure

```text
server.js             Express API, auth, session, validation, and booking rules
admin.js              Secure administrator bootstrap command
schema.sql            Relational SQLite schema and constraints
public/index.html     Responsive travel site and account/admin dialogs
public/styles.css     Responsive visual system and layouts
public/app.js         UI behavior and API integration
tests/booking.test.js HTTP workflow and ownership checks
.env.example          Local configuration template
```
