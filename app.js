const state = { csrf: '', user: null, loginRequired: false, pendingBooking: null, packages: [], destinations: [], countries: [], cancellationPolicy: { feeCents: 2500, freeHours: 48 }, activeFilter: 'All', search: '', searchParams: null, reviews: 0, toastTimer: null, hotels: [], hotelBookings: [] };
if (localStorage.getItem('theme') === 'dark') document.documentElement.dataset.theme = 'dark';
const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const money = (cents) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(cents / 100);
const escapeHtml = (value = '') => String(value).replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
const dateLabel = (value) => new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${value}T00:00:00Z`));

async function api(url, options = {}) {
  const headers = { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...(options.method && options.method !== 'GET' ? { 'X-CSRF-Token': state.csrf } : {}), ...options.headers };
  const response = await fetch(url, { credentials: 'same-origin', ...options, headers });
  const data = response.status === 204 ? {} : await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Something went wrong. Please try again.');
  return data;
}

function toast(message) {
  const element = $('#toast');
  element.textContent = message;
  element.classList.add('visible');
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => element.classList.remove('visible'), 3300);
}

function themeToggleMarkup() {
  const dark = document.documentElement.dataset.theme === 'dark';
  const nextMode = dark ? 'light' : 'dark';
  return `<button class="text-button theme-toggle" type="button" data-action="theme" aria-label="Switch to ${nextMode} mode" aria-pressed="${dark}" title="Switch to ${nextMode} mode">${dark ? '☀️' : '🌙'}</button>`;
}

function syncThemeButton() {
  const dark = document.documentElement.dataset.theme === 'dark';
  const button = $('#nav-actions [data-action="theme"]');
  if (!button) return;
  button.textContent = dark ? '☀️' : '🌙';
  button.setAttribute('aria-label', `Switch to ${dark ? 'light' : 'dark'} mode`);
  button.setAttribute('aria-pressed', String(dark));
  button.title = `Switch to ${dark ? 'light' : 'dark'} mode`;
}

function userInitials(fullName) {
  return String(fullName || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => Array.from(part)[0].toLocaleUpperCase())
    .join('') || '?';
}

function setUser(user) {
  state.user = user;
  state.loginRequired = false;
  const closeButton = $('#auth-dialog .modal-close');
  if (closeButton) closeButton.hidden = state.loginRequired;
  const actions = $('#nav-actions');
  if (!user) {
    actions.innerHTML = `<button class="ai-nav-button" data-action="ai" aria-label="Open AI travel assistant"><span class="ai-nav-spark">✦</span> AI Assistant</button>${themeToggleMarkup()}`;
    return;
  }
  const photo = user.profilePhotoUrl
    ? `<img src="${escapeHtml(user.profilePhotoUrl)}" alt="" aria-hidden="true">`
    : '';
  actions.innerHTML = `<button class="ai-nav-button" data-action="ai" aria-label="Open AI travel assistant"><span class="ai-nav-spark">✦</span> AI Assistant</button><div class="account-menu"><button class="account-menu-trigger" type="button" data-action="account-menu" aria-label="Account options for ${escapeHtml(user.fullName)}" aria-haspopup="menu" aria-expanded="false"><span class="account-avatar" aria-hidden="true"><span>${escapeHtml(userInitials(user.fullName))}</span>${photo}</span><span class="account-menu-name">${escapeHtml(user.fullName.split(' ')[0])}</span><span class="account-menu-chevron" aria-hidden="true">⌄</span></button><div class="account-menu-dropdown" id="account-dropdown" role="menu" hidden><div class="account-menu-identity"><strong>${escapeHtml(user.fullName)}</strong><span>${escapeHtml(user.email)}</span></div><input id="profile-photo-input" type="file" accept="image/jpeg,image/png,image/webp" hidden><button type="button" role="menuitem" data-action="change-photo">${user.profilePhotoUrl ? 'Change profile photo' : 'Add profile photo'}</button>${user.profilePhotoUrl ? '<button type="button" role="menuitem" data-action="remove-profile-photo">Remove profile photo</button>' : ''}<button type="button" role="menuitem" data-action="switch-account">Switch account</button><button type="button" role="menuitem" data-action="logout">Log out</button></div></div>${themeToggleMarkup()}`;
  const avatarImage = $('.account-avatar img', actions);
  if (avatarImage) avatarImage.addEventListener('error', () => { avatarImage.hidden = true; }, { once: true });
  if (user.role === 'admin') actions.insertAdjacentHTML('afterbegin', '<a class="text-button" href="/admin">Admin</a>');
}

async function profilePhotoData(file) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 10 * 1024 * 1024) {
    throw new Error('Choose a JPEG, PNG, or WebP photo under 10 MB.');
  }
  const objectUrl = URL.createObjectURL(file);
  const image = new Image();
  try {
    await new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = () => reject(new Error('This image could not be opened. Choose a different photo.'));
      image.src = objectUrl;
    });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
  if (!image.naturalWidth || !image.naturalHeight) throw new Error('This image could not be opened. Choose a different photo.');
  const sourceSize = Math.min(image.naturalWidth, image.naturalHeight);
  const sourceX = (image.naturalWidth - sourceSize) / 2;
  const sourceY = (image.naturalHeight - sourceSize) / 2;
  let blob;
  for (const [size, quality] of [[256, 0.82], [224, 0.76], [192, 0.7], [160, 0.65]]) {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Your browser could not process this photo.');
    context.drawImage(image, sourceX, sourceY, sourceSize, sourceSize, 0, 0, size, size);
    blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
    if (blob && blob.size <= 19 * 1024) break;
  }
  if (!blob || blob.size > 19 * 1024) throw new Error('This photo is too detailed to upload. Choose a smaller image.');
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('This photo could not be prepared for upload.'));
    reader.readAsDataURL(blob);
  });
}

async function uploadProfilePhoto(file) {
  const imageData = await profilePhotoData(file);
  const result = await api('/api/auth/profile-photo', { method: 'PUT', body: JSON.stringify({ imageData }) });
  setUser(result.user);
  toast('Profile photo updated.');
}

async function signOut(switchAccount = false) {
  try {
    await api('/api/auth/logout', { method: 'POST', body: '{}' });
    const csrf = await api('/api/csrf');
    state.csrf = csrf.csrfToken;
  } catch (error) {
    toast(error.message);
    return;
  }
  setUser(null);
  if (window.location.pathname === '/orders') loadOrders();
  if (switchAccount) {
    showAuth('login');
    $('#login-form').elements.identifier.focus();
  } else {
    toast('You have been logged out.');
  }
}

syncThemeButton();

function showView(view) {
  const pages = ['home', 'destinations', 'packages', 'hotels', 'book', 'orders', 'admin'];
  const currentPage = pages.find(page => window.location.pathname === `/${page}` || (page === 'home' && window.location.pathname === '/')) || 'home';
  
  if (view === 'orders') window.location.href = '/orders';
  else if (view === 'admin') window.location.href = '/admin';
  else if (view === 'home') window.location.href = '/';
  else if (['destinations', 'packages', 'hotels', 'book'].includes(view)) window.location.href = `/${view}`;
  
  $('#main-nav').classList.remove('open');
  $('#menu-toggle').setAttribute('aria-expanded', 'false');
}

function showAuth(tab = 'login') {
  const dialog = $('#auth-dialog');
  $('#auth-message').textContent = '';
  setAuthTab(tab);
  dialog.showModal();
}

function resumePendingBooking() {
  const pending = state.pendingBooking;
  if (!pending) return;
  state.pendingBooking = null;
  if (pending.type === 'trip') openBooking(pending.pkgId, pending.searchParams);
  if (pending.type === 'hotel') openHotelBooking(pending.hotelId, pending.roomId);
}

function setAuthTab(tab) {
  const isLogin = tab === 'login';
  $('#login-form').hidden = !isLogin;
  $('#register-form').hidden = isLogin;
  const socialAuth = $('.social-auth');
  if (socialAuth) socialAuth.hidden = isLogin;
  $$('.auth-tab').forEach((button) => button.classList.toggle('active', button.dataset.authTab === tab));
  $('#auth-title').innerHTML = isLogin ? 'Welcome <em>back.</em>' : 'Make room for <em>elsewhere.</em>';
  $('#auth-message').textContent = '';
}

function renderDestinations() {
  const currentPage = window.location.pathname.slice(1) || 'home';
  const featured = currentPage === 'destinations' ? state.destinations : state.destinations.slice(0, 8);
  $('#destination-grid').innerHTML = featured.map((destination, index) => `
    <a class="destination-card" href="/packages" data-destination="${escapeHtml(destination.country)}" style="animation-delay:${index * 70}ms">
      <img loading="lazy" src="${escapeHtml(destination.image_url)}" alt="${escapeHtml(destination.name)}, ${escapeHtml(destination.country)}">
      <span class="destination-count">${String(index + 1).padStart(2, '0')} / ${String(featured.length).padStart(2, '0')}</span>
      <span class="destination-card-copy"><small>${escapeHtml(destination.region)}</small><h3>${escapeHtml(destination.name)}</h3><span>${escapeHtml(destination.country)}</span></span>
    </a>`).join('');
  
  // Only update search elements if they exist (on book page)
  const countryOptions = $('#country-options');
  if (countryOptions) {
    const extra = ['India','Pakistan','Paris','America','London','United States','United Kingdom']; 
    const suggestions = [...new Set([...state.countries, ...state.destinations.map((destination) => destination.name), ...extra])].sort((a, b) => a.localeCompare(b));
    countryOptions.innerHTML = suggestions.map((name) => `<option value="${escapeHtml(name)}"></option>`).join('');
  }
  
  const origin = $('#search-origin');
  if (origin) {
    const selectedOrigin = origin.value || 'United States';
    origin.innerHTML = state.countries.map((country) => `<option value="${escapeHtml(country)}" ${country === selectedOrigin ? 'selected' : ''}>${escapeHtml(country)}</option>`).join('');
  }
}

function renderPackages() {
  const filtered = state.packages.filter((pkg) => (state.activeFilter === 'All' || pkg.category === state.activeFilter) && (!state.search || pkg.destination_country.toLowerCase().includes(state.search.toLowerCase()) || pkg.destination_name.toLowerCase().includes(state.search.toLowerCase()) || pkg.title.toLowerCase().includes(state.search.toLowerCase())));
  if (!filtered.length) {
    $('#package-grid').innerHTML = '<div class="empty-state"><h3>No trips match that search.</h3><p>Try a different place or browse all trips.</p></div>';
    return;
  }
  $('#package-grid').innerHTML = filtered.map((pkg, index) => `
    <article class="package-card" style="animation-delay:${index * 70}ms">
      <div class="package-image"><img loading="lazy" src="${escapeHtml(pkg.image_url)}" alt="${escapeHtml(pkg.destination_name)} travel package"><span class="package-tag">${escapeHtml(pkg.category)}</span><button class="package-save" aria-label="Save ${escapeHtml(pkg.title)}" data-save="${pkg.id}">♡</button></div>
      <div class="package-body"><div class="package-destination">${escapeHtml(pkg.destination_country)} · ${pkg.duration_days} days</div><h3>${escapeHtml(pkg.title)}</h3><p>${escapeHtml(pkg.description)}</p><div class="package-meta"><span>From / person</span><span class="package-price">${money(pkg.base_price_cents)}<small>sample price</small></span></div><div class="package-actions"><button data-package="${pkg.id}">Explore trip <span>↗</span></button><button data-book="${pkg.id}">Book this trip <span>↗</span></button></div></div>
    </article>`).join('');
}

function getPackage(id) { return state.packages.find((pkg) => Number(pkg.id) === Number(id)); }
function renderHotels() {
  $('#hotel-grid').innerHTML = state.hotels.map((hotel, index) => `
    <article class="package-card hotel-card" style="animation-delay:${index * 70}ms" data-hotel="${hotel.id}">
      <div class="package-image"><img loading="lazy" src="${escapeHtml(hotel.image_url)}" alt="${escapeHtml(hotel.name)}"><span class="package-tag">★ ${Number(hotel.rating || 0).toFixed(1)}</span><button class="package-save" aria-label="Save ${escapeHtml(hotel.name)}" data-save-hotel="${hotel.id}">♡</button></div>
      <div class="package-body"><div class="package-destination">${escapeHtml(hotel.location)}</div><h3>${escapeHtml(hotel.name)}</h3><p>${escapeHtml(hotel.description)}</p><div class="package-meta"><span>Hotel · ${escapeHtml(hotel.location)}</span><span class="package-price">${hotel.rooms?.length ? `Rooms from ${money(Math.min(...hotel.rooms.map((room) => room.price_per_night_cents)))}/ night` : 'No rooms available'}</span></div><div class="package-actions"><button data-hotel="${hotel.id}">View rooms <span>↗</span></button></div></div>
    </article>`).join('');
}

async function loadHotels() {
  try {
    const [hotels, rooms] = await Promise.all([api('/api/hotels'), api('/api/rooms')]);
    state.hotels = hotels.map((hotel) => ({ ...hotel, rooms: rooms.filter((room) => Number(room.hotel_id) === Number(hotel.id)) }));
    renderHotels();
  } catch (error) { $('#hotel-grid').innerHTML = `<div class="loading-note">Could not load hotels.</div>`; }
}

function searchTripsAndHotels(query) {
  const q = query.toLowerCase().trim();
  if (!q) return { trips: [], hotels: [] };
  const trips = state.packages.filter((pkg) => pkg.destination_country.toLowerCase().includes(q) || pkg.destination_name.toLowerCase().includes(q) || pkg.title.toLowerCase().includes(q) || pkg.category.toLowerCase().includes(q));
  const hotels = state.hotels.filter((h) => h.name.toLowerCase().includes(q) || h.location.toLowerCase().includes(q) || h.address.toLowerCase().includes(q));
  return { trips, hotels };
}

function renderSearchResults(query) {
  const results = $('#search-results');
  const { trips, hotels } = searchTripsAndHotels(query);
  const all = [];
  for (const t of trips) all.push({ ...t, type: 'trip' });
  for (const h of hotels) all.push({ ...h, type: 'hotel' });
  if (!all.length) { results.innerHTML = '<div class="search-empty">No trips or hotels match your search.</div>'; return; }
  results.innerHTML = all.map((item) => {
    if (item.type === 'hotel') {
      const minPrice = item.rooms && item.rooms.length ? Math.min(...item.rooms.map((r) => r.price_per_night_cents)) : 0;
      return `<article class="search-result-item" data-search-hotel="${item.id}"><img src="${escapeHtml(item.image_url)}" alt="${escapeHtml(item.name)}"><div class="search-result-info"><div class="result-title">${escapeHtml(item.name)}</div><div class="result-sub">${escapeHtml(item.location)} · ★ ${Number(item.rating || 0).toFixed(1)}</div>${minPrice ? `<div class="result-price">From $${(minPrice / 100).toFixed(2)}/night</div>` : ''}</div></article>`;
    }
    return `<article class="search-result-item" data-search-trip="${item.id}"><img src="${escapeHtml(item.image_url)}" alt="${escapeHtml(item.title)}"><div class="search-result-info"><div class="result-title">${escapeHtml(item.title)}</div><div class="result-sub">${escapeHtml(item.destination_country)} · ${item.duration_days} days</div><div class="result-price">From $${(item.base_price_cents / 100).toFixed(2)}/person</div></div></article>`;
  }).join('');
}

function openBooking(pkgId, searchParams) {
  if (!state.user) {
    state.pendingBooking = { type: 'trip', pkgId, searchParams };
    showAuth('login');
    $('#auth-message').textContent = 'Sign in or create an account to book this trip.';
    return;
  }
  const pkg = getPackage(pkgId);
  if (!pkg) return toast('This sample package is no longer available.');
  const dialog = $('#booking-dialog');
  const form = $('#booking-form');
  form.reset();
  form.elements.packageId.value = pkg.id;
  form.elements.departureCountry.value = searchParams?.departureCountry || ($('#search-origin') ? $('#search-origin').value : '') || 'United States';
  form.elements.travelClass.value = searchParams?.travelClass || ($('#search-class') ? $('#search-class').value : '') || 'Economy';
  form.elements.contactEmail.value = state.user?.email || '';
  form.elements.adults.value = searchParams?.adults || ($('#search-travellers') ? $('#search-travellers').value : '') || 1;
  form.elements.departureDate.min = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  form.elements.returnDate.min = form.elements.departureDate.min;
  if (searchParams?.departureDate) form.elements.departureDate.value = searchParams.departureDate;
  if (searchParams?.returnDate) form.elements.returnDate.value = searchParams.returnDate;
  $('#booking-selected').innerHTML = `<strong>${escapeHtml(pkg.title)}</strong><span>${escapeHtml(pkg.destination_country)} · ${pkg.duration_days} days</span>`;
  updatePassengerFields();
  updatePriceBreakdown();
  $('#booking-message').textContent = '';
  dialog.showModal();
}

async function openHotelDetail(hotelId) {
  try {
    const hotel = await api(`/api/hotels/${hotelId}`);
    state.selectedHotel = hotel;
    const roomsHtml = (hotel.rooms || []).map((room, index) => `
      <article class="package-card hotel-room-card" style="animation-delay:${index * 70}ms" data-room="${room.id}" data-hotel="${hotel.id}">
        <div class="package-image"><img loading="lazy" src="${escapeHtml(room.image_url || hotel.image_url)}" alt="${escapeHtml(room.room_type)}"><span class="package-tag">Room</span><button class="package-save" aria-label="Save ${escapeHtml(room.room_type)}" data-save-room="${room.id}">♡</button></div>
        <div class="package-body"><div class="package-destination">${escapeHtml(hotel.location)} · ${room.capacity} guest${room.capacity === 1 ? '' : 's'}</div><h3>${escapeHtml(room.room_type)}</h3><p>${escapeHtml(hotel.description)}</p><div class="package-meta"><span>${escapeHtml(hotel.name)}</span><span class="package-price">${money(room.price_per_night_cents)}/night</span></div><div class="package-actions"><button data-book-room="${room.id}" data-hotel-id="${hotel.id}">Book this room <span>↗</span></button></div></div>
      </article>`).join('');
    $('#hotel-detail-content').innerHTML = `<p class="eyebrow">${escapeHtml(hotel.location)}</p><div class="detail-topline"><h1 class="detail-title">${escapeHtml(hotel.name)}</h1><span class="package-tag">★ ${Number(hotel.rating || 0).toFixed(1)}</span></div><p class="detail-meta">${escapeHtml(hotel.address)}</p><p>${escapeHtml(hotel.description)}</p><div class="price-breakdown" style="margin:1rem 0"><span class="price-note">Amenities: ${(hotel.amenities || []).join(', ') || '—'}</span></div><h3 style="margin:1.5rem 0 0.5rem">Available Rooms</h3><div class="package-grid">${roomsHtml}</div>`;
    $('#hotel-detail-dialog').showModal();
  } catch (error) { toast(error.message); }
}

function openHotelBooking(hotelId, roomId) {
  if (!state.user) {
    state.pendingBooking = { type: 'hotel', hotelId, roomId };
    showAuth('login');
    $('#auth-message').textContent = 'Sign in or create an account to book this room.';
    return;
  }
  const hotel = state.selectedHotel;
  const room = (hotel && hotel.rooms ? hotel.rooms : []).find((r) => Number(r.id) === Number(roomId));
  if (!hotel || !room) return toast('Room not available.');
  const form = $('#hotel-booking-form');
  form.reset();
  form.elements.hotelId.value = hotel.id;
  form.elements.roomId.value = room.id;
  const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  const dayAfter = new Date(Date.now() + 172800000).toISOString().slice(0, 10);
  form.elements.checkInDate.min = tomorrow;
  form.elements.checkOutDate.min = tomorrow;
  form.elements.checkInDate.value = tomorrow;
  form.elements.checkOutDate.value = dayAfter;
  form.elements.guests.value = Math.min(2, room.capacity);
  $('#hotel-booking-selected').innerHTML = `<strong>${escapeHtml(hotel.name)}</strong><span>${escapeHtml(room.room_type)} · ${escapeHtml(hotel.location)}</span>`;
  updateHotelPriceBreakdown();
  $('#hotel-booking-message').textContent = '';
  $('#hotel-booking-dialog').showModal();
}

function updateHotelPriceBreakdown() {
  const form = $('#hotel-booking-form');
  const hotelId = Number(form.elements.hotelId.value);
  const roomId = Number(form.elements.roomId.value);
  const hotel = state.selectedHotel;
  const room = (hotel && hotel.rooms ? hotel.rooms : []).find((r) => Number(r.id) === roomId);
  if (!room) return;
  const checkIn = form.elements.checkInDate.value;
  const checkOut = form.elements.checkOutDate.value;
  let nights = 1;
  if (checkIn && checkOut) nights = Math.max(1, (Date.parse(`${checkOut}T00:00:00Z`) - Date.parse(`${checkIn}T00:00:00Z`)) / 86400000);
  const subtotal = Math.round(room.price_per_night_cents * nights);
  const tax = Math.round(subtotal * 0.12);
  $('#hotel-price-breakdown').innerHTML = `<div class="price-line"><span>${nights} night${nights === 1 ? '' : 's'} · ${escapeHtml(room.room_type)}</span><span>${money(subtotal)}</span></div><div class="price-line"><span>Estimated taxes & fees (12%)</span><span>${money(tax)}</span></div><div class="price-line total"><span>Estimated total · USD</span><span>${money(subtotal + tax)}</span></div><small class="price-note">Estimate only. No payment is collected and no room is reserved.</small>`;
  form.elements.checkInDate.addEventListener('input', updateHotelPriceBreakdown);
  form.elements.checkOutDate.addEventListener('input', updateHotelPriceBreakdown);
}

function updatePassengerFields() {
  const form = $('#booking-form');
  const adults = Math.max(1, Math.min(9, Number(form.elements.adults.value) || 1));
  const children = Math.max(0, Math.min(8, Number(form.elements.children.value) || 0));
  const count = Math.min(9, adults + children);
  $('#passenger-fields').innerHTML = Array.from({ length: count }, (_, index) => `<label>${index < adults ? 'Adult' : 'Child'} ${index + 1} name<input name="passenger-${index}" required maxlength="100" placeholder="Full name"></label>`).join('');
  updatePriceBreakdown();
}

function updatePriceBreakdown() {
  const pkg = getPackage($('#booking-form').elements.packageId.value);
  if (!pkg) return;
  const adults = Math.max(1, Number($('#booking-form').elements.adults.value) || 1);
  const children = Math.max(0, Number($('#booking-form').elements.children.value) || 0);
  const multipliers = { 'Economy': 1, 'Premium economy': 1.35, 'Business': 2.2, 'First': 3.1 };
  const subtotal = Math.round(pkg.base_price_cents * (adults + children * 0.75) * multipliers[$('#booking-form').elements.travelClass.value]);
  const tax = Math.round(subtotal * .12);
  $('#price-breakdown').innerHTML = `<div class="price-line"><span>${adults} adult${adults === 1 ? '' : 's'}${children ? `, ${children} child${children === 1 ? '' : 'ren'}` : ''} · sample package</span><span>${money(subtotal)}</span></div><div class="price-line"><span>Estimated taxes & fees (12%)</span><span>${money(tax)}</span></div><div class="price-line total"><span>Estimated total · USD</span><span>${money(subtotal + tax)}</span></div><small class="price-note">Estimate only. No payment is collected and no travel services are booked.</small>`;
}

function statusClass(status) { return `status-${String(status).toLowerCase()}`; }
function bookingDetailMarkup(booking) {
  const steps = ['Pending', 'Confirmed', 'Processing', 'Completed'];
  const cancelled = booking.status === 'Cancelled';
  const activeIndex = steps.indexOf(booking.status);
  const tracker = cancelled ? '<div class="tracker-cancelled">Cancelled · no provider booking or refund was processed</div>' : `<div class="tracker">${steps.map((step, index) => `<div class="tracker-step ${index <= activeIndex ? 'done' : ''}">${step}</div>`).join('')}</div>`;
  const fee = booking.cancellation?.fee_cents || 0;
  const refundable = booking.cancellation?.refund_cents || 0;
  return `<p class="eyebrow">BOOKING ${escapeHtml(booking.booking_code)}</p><div class="detail-topline"><h2 class="detail-title">${escapeHtml(booking.destination_name)}</h2><span class="status-badge ${statusClass(booking.status)}">${escapeHtml(booking.status)}</span></div><p class="detail-meta">${escapeHtml(booking.package_title)} · placed ${dateLabel(booking.created_at.slice(0, 10))}</p>${tracker}<div class="detail-grid"><div><small>Departure</small><strong>${dateLabel(booking.departure_date)}</strong></div><div><small>Return</small><strong>${dateLabel(booking.return_date)}</strong></div><div><small>From</small><strong>${escapeHtml(booking.departure_country)}</strong></div><div><small>Travel class</small><strong>${escapeHtml(booking.travel_class)}</strong></div><div><small>Passengers</small><strong>${booking.adults} adults · ${booking.children} children</strong></div><div><small>Payment</small><strong>${escapeHtml(booking.payment_status)}</strong></div></div><p class="detail-passengers"><strong>Passenger names:</strong> ${booking.passengers.map((person) => escapeHtml(person.full_name)).join(', ') || 'Not provided'}</p>${cancelled ? `<p class="detail-demo">Cancellation recorded ${dateLabel(booking.cancellation.cancelled_at.slice(0, 10))}. Reason: ${escapeHtml(booking.cancellation.reason)}. Fee: ${money(fee)}. Estimated refund: ${money(refundable)}; no refund has been processed.</p>` : `<p class="detail-demo">Cancellation: requests more than ${state.cancellationPolicy.freeHours} hours before departure are fee-free. Within that window, the fee is ${money(state.cancellationPolicy.feeCents)}. Eligible requests only; unpaid demo bookings have no refund.</p>`}<div class="detail-actions"><button data-print>Print confirmation</button>${!cancelled && !['Processing', 'Completed'].includes(booking.status) && booking.departure_date > new Date().toISOString().slice(0, 10) ? `<button class="cancel-action" data-cancel="${escapeHtml(booking.booking_code)}">Cancel request</button>` : ''}</div><p class="detail-demo">Demonstration booking only. Status reflects this site's request workflow, not a travel provider confirmation.</p>`;
}

function hotelBookingDetailMarkup(booking) {
  const steps = ['Pending', 'Confirmed', 'Processing', 'Completed'];
  const cancelled = booking.status === 'Cancelled';
  const activeIndex = steps.indexOf(booking.status);
  const tracker = cancelled ? '<div class="tracker-cancelled">Cancelled · no room booking or refund was processed</div>' : `<div class="tracker">${steps.map((step, index) => `<div class="tracker-step ${index <= activeIndex ? 'done' : ''}">${step}</div>`).join('')}</div>`;
  const fee = booking.cancellation?.fee_cents || 0;
  const refundable = booking.cancellation?.refund_cents || 0;
  const room = booking.room || {};
  const hotel = booking.hotel || {};
  return `<p class="eyebrow">HOTEL BOOKING ${escapeHtml(booking.booking_code)}</p><div class="detail-topline"><h2 class="detail-title">${escapeHtml(hotel.name || 'Hotel')}</h2><span class="status-badge ${statusClass(booking.status)}">${escapeHtml(booking.status)}</span></div><p class="detail-meta">${escapeHtml(room.room_type || 'Room')} · ${escapeHtml(hotel.location || '')} · placed ${dateLabel(booking.created_at.slice(0, 10))}</p>${tracker}<div class="detail-grid"><div><small>Check-in</small><strong>${dateLabel(booking.check_in_date)}</strong></div><div><small>Check-out</small><strong>${dateLabel(booking.check_out_date)}</strong></div><div><small>Guests</small><strong>${booking.guests}</strong></div><div><small>Room</small><strong>${escapeHtml(room.room_type || '—')}</strong></div><div><small>Hotel</small><strong>${escapeHtml(hotel.name || '—')}</strong></div><div><small>Payment</small><strong>${escapeHtml(booking.payment_status)}</strong></div></div>${cancelled ? `<p class="detail-demo">Cancellation recorded ${dateLabel(booking.cancellation?.cancelled_at?.slice(0, 10) || booking.created_at.slice(0, 10))}. Reason: ${escapeHtml(booking.cancellation?.reason || '')}. Fee: ${money(fee)}. Estimated refund: ${money(refundable)}; no refund has been processed.</p>` : `<p class="detail-demo">Cancellation: requests more than ${state.cancellationPolicy.freeHours} hours before check-in are fee-free. Within that window, the fee is ${money(state.cancellationPolicy.feeCents)}. Eligible requests only; unpaid demo bookings have no refund.</p>`}<div class="detail-actions"><button data-print>Print confirmation</button>${!cancelled && !['Processing', 'Completed'].includes(booking.status) && booking.check_in_date > new Date().toISOString().slice(0, 10) ? `<button class="cancel-action" data-cancel-hotel="${escapeHtml(booking.booking_code)}">Cancel request</button>` : ''}</div>`;
}

async function loadHotelBookings() {
  if (!state.user) return;
  const list = $('#orders-list');
  list.innerHTML = '<div class="loading-note">Loading your hotel stays…</div>';
  try {
    const params = new URLSearchParams();
    if ($('#order-status-filter').value) params.set('status', $('#order-status-filter').value);
    if ($('#order-search').value.trim()) params.set('search', $('#order-search').value.trim());
    const bookings = await api(`/api/hotel-bookings?${params}`);
    state.hotelBookings = bookings;
    if (!bookings.length) {
      list.innerHTML = '<div class="empty-state"><h3>No hotel stays just yet.</h3><p>Your next restful stop starts somewhere.</p><button class="button button-dark" data-action="home">Explore hotels <span>↗</span></button></div>';
      return;
    }
    list.innerHTML = bookings.map((booking) => {
      const room = booking.room || {};
      const hotel = booking.hotel || {};
      return `<article class="order-card"><div><span class="status-badge ${statusClass(booking.status)}">${escapeHtml(booking.status)}</span><h3>${escapeHtml(hotel.name || 'Hotel')}</h3><p>${escapeHtml(room.room_type || 'Room')} · ${escapeHtml(booking.booking_code)}</p><div class="order-card-meta"><span>${dateLabel(booking.check_in_date)} – ${dateLabel(booking.check_out_date)}</span><span>${booking.guests} guest${booking.guests === 1 ? '' : 's'}</span><span>Placed ${dateLabel(booking.created_at.slice(0, 10))}</span></div></div><div class="order-card-side"><strong>${money(booking.total_cents)}</strong><small>${escapeHtml(booking.payment_status)} · ${escapeHtml(booking.currency)}</small><div class="order-card-actions"><button data-open-hotel-order="${escapeHtml(booking.booking_code)}">View details ↗</button></div></div></article>`;
    }).join('');
  } catch (error) { list.innerHTML = `<div class="empty-state"><h3>We couldn't load your hotel stays.</h3><p>${escapeHtml(error.message)}</p></div>`; }
}

async function openHotelOrder(code) {
  try {
    const booking = await api(`/api/hotel-bookings/${encodeURIComponent(code)}`);
    $('#detail-content').innerHTML = hotelBookingDetailMarkup(booking);
    $('#detail-dialog').showModal();
  } catch (error) { toast(error.message); }
}

async function cancelHotelOrder(code) {
  const reason = window.prompt('Why are you cancelling this hotel booking?');
  if (!reason?.trim()) return;
  if (!window.confirm('Cancel this hotel booking request? A cancellation fee may apply. Any refund shown is an estimate only; no refund is processed by this demo.')) return;
  try {
    const booking = await api(`/api/hotel-bookings/${encodeURIComponent(code)}/cancel`, { method: 'POST', body: JSON.stringify({ reason: reason.trim() }) });
    $('#detail-content').innerHTML = hotelBookingDetailMarkup(booking);
    loadHotelBookings();
    toast('Cancellation recorded. No refund has been processed.');
  } catch (error) { toast(error.message); }
}

async function loadOrders() {
  const list = $('#orders-list');
  if (!state.user) {
    list.innerHTML = '<div class="empty-state"><h3>Sign in to view your orders.</h3><p>Your bookings will appear here after you sign in.</p><button class="button button-dark" data-orders-login>Log in <span>↗</span></button></div>';
    return;
  }
  list.innerHTML = '<div class="loading-note">Loading your bookings…</div>';
  try {
    const params = new URLSearchParams();
    if ($('#order-status-filter').value) params.set('status', $('#order-status-filter').value);
    if ($('#order-search').value.trim()) params.set('search', $('#order-search').value.trim());
    const [tripBookings, hotelBookings] = await Promise.all([api(`/api/bookings?${params}`), api(`/api/hotel-bookings?${params}`)]);
    state.hotelBookings = hotelBookings;
    const all = [];
    for (const b of tripBookings) all.push({ ...b, type: 'trip' });
    for (const b of hotelBookings) all.push({ ...b, type: 'hotel' });
    all.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    if (!all.length) {
      list.innerHTML = '<div class="empty-state"><h3>No bookings just yet.</h3><p>Your next adventure starts somewhere.</p><button class="button button-dark" data-action="home">Explore trips & hotels <span>↗</span></button></div>';
      return;
    }
    list.innerHTML = all.map((booking) => {
      if (booking.type === 'hotel') {
        const room = booking.room || {};
        const hotel = booking.hotel || {};
        return `<article class="order-card"><div><span class="status-badge ${statusClass(booking.status)}">${escapeHtml(booking.status)}</span><h3>${escapeHtml(hotel.name || 'Hotel')}</h3><p>${escapeHtml(room.room_type || 'Room')} · ${escapeHtml(booking.booking_code)}</p><div class="order-card-meta"><span>${dateLabel(booking.check_in_date)} – ${dateLabel(booking.check_out_date)}</span><span>${booking.guests} guest${booking.guests === 1 ? '' : 's'}</span><span>Placed ${dateLabel(booking.created_at.slice(0, 10))}</span></div></div><div class="order-card-side"><strong>${money(booking.total_cents)}</strong><small>${escapeHtml(booking.payment_status)} · ${escapeHtml(booking.currency)}</small><div class="order-card-actions"><button data-open-hotel-order="${escapeHtml(booking.booking_code)}">View details ↗</button></div></div></article>`;
      }
      return `<article class="order-card"><div><span class="status-badge ${statusClass(booking.status)}">${escapeHtml(booking.status)}</span><h3>${escapeHtml(booking.destination_name)}</h3><p>${escapeHtml(booking.package_title)} · ${escapeHtml(booking.booking_code)}</p><div class="order-card-meta"><span>${dateLabel(booking.departure_date)} – ${dateLabel(booking.return_date)}</span><span>${booking.adults + booking.children} traveller${booking.adults + booking.children === 1 ? '' : 's'}</span><span>Placed ${dateLabel(booking.created_at.slice(0, 10))}</span></div></div><div class="order-card-side"><strong>${money(booking.total_cents)}</strong><small>${escapeHtml(booking.payment_status)} · ${escapeHtml(booking.currency)}</small><div class="order-card-actions"><button data-open-order="${escapeHtml(booking.booking_code)}">View details ↗</button></div></div></article>`;
    }).join('');
  } catch (error) { list.innerHTML = `<div class="empty-state"><h3>We couldn't load your bookings.</h3><p>${escapeHtml(error.message)}</p></div>`; }
}

async function openOrder(code) {
  try {
    const booking = await api(`/api/bookings/${encodeURIComponent(code)}`);
    $('#detail-content').innerHTML = bookingDetailMarkup(booking);
    $('#detail-dialog').showModal();
  } catch (error) { toast(error.message); }
}

async function cancelOrder(code) {
  const reason = window.prompt('Why are you cancelling this booking request?');
  if (!reason?.trim()) return;
  if (!window.confirm('Cancel this booking request? A cancellation fee may apply. Any refund shown is an estimate only; no refund is processed by this demo.')) return;
  try {
    const booking = await api(`/api/bookings/${encodeURIComponent(code)}/cancel`, { method: 'POST', body: JSON.stringify({ reason: reason.trim() }) });
    $('#detail-content').innerHTML = bookingDetailMarkup(booking);
    loadOrders();
    toast('Cancellation recorded. No refund has been processed.');
  } catch (error) { toast(error.message); }
}

async function loadAdmin() {
  if (!state.user) return showAuth('login');
  if (state.user.role !== 'admin') { window.location.href = '/'; return toast('Administrator access is required.'); }
  if (!window.location.pathname.includes('admin')) window.location.href = '/admin';
  $('#admin-stats').innerHTML = '<div class="loading-note">Loading overview…</div>';
  try {
    const data = await api('/api/admin/overview');
    $('#admin-stats').innerHTML = [['Customers', data.users], ['Booking requests', data.bookings], ['Awaiting review', data.pending], ['Request value', money(data.revenueCents)]].map(([title, value]) => `<div class="stat-card"><small>${title}</small><strong>${value}</strong></div>`).join('');
    $('#policy-fee').value = (data.settings.cancellationFeeCents / 100).toFixed(2);
    $('#policy-hours').value = data.settings.freeCancellationHours;
    $('#admin-bookings').innerHTML = data.bookingsList.length ? data.bookingsList.map((booking) => `<div class="admin-row" data-admin-row="${escapeHtml(`${booking.booking_code} ${booking.customer_name} ${booking.customer_email}`.toLowerCase())}"><strong>${escapeHtml(booking.booking_code)}</strong><span>${escapeHtml(booking.customer_name)}</span><span>${escapeHtml(booking.destination_name)}</span><span class="status-badge ${statusClass(booking.status)}">${escapeHtml(booking.status)}</span><select aria-label="Update ${escapeHtml(booking.booking_code)} status" data-admin-status="${escapeHtml(booking.booking_code)}"><option ${booking.status === 'Pending' ? 'selected' : ''} disabled>${escapeHtml(booking.status)}</option>${['Confirmed', 'Processing', 'Completed', 'Cancelled'].filter((status) => status !== booking.status).map((status) => `<option>${status}</option>`).join('')}</select></div>`).join('') : '<div class="empty-state">No booking requests yet.</div>';
    $('#admin-packages').innerHTML = data.packages.map((pkg) => `<div class="admin-package"><img src="${escapeHtml(pkg.image_url)}" alt=""><div class="admin-package-info"><strong>${escapeHtml(pkg.title)}</strong><small>${escapeHtml(pkg.destination_name)} · ${money(pkg.base_price_cents)} · ${pkg.active ? 'Active' : 'Hidden'}</small></div><button data-edit-package="${pkg.id}">Edit</button><button data-hide-package="${pkg.id}" data-active="${pkg.active}">${pkg.active ? 'Hide' : 'Restore'}</button></div>`).join('');
    state.destinations = data.destinations;
    state.hotels = data.hotels;
    $('#package-form').elements.destinationId.innerHTML = data.destinations.map((destination) => `<option value="${destination.id}">${escapeHtml(destination.name)}, ${escapeHtml(destination.country)}</option>`).join('');
    $('#admin-hotels').innerHTML = data.hotels.map((hotel) => `<div class="admin-package"><img src="${escapeHtml(hotel.image_url)}" alt=""><div class="admin-package-info"><strong>${escapeHtml(hotel.name)}</strong><small>${escapeHtml(hotel.location)} · ★ ${Number(hotel.rating || 0).toFixed(1)}</small></div><button data-edit-hotel="${hotel.id}">Edit</button><button data-delete-hotel="${hotel.id}">Delete</button></div>`).join('');
    $('#admin-rooms').innerHTML = data.rooms.map((room) => `<div class="admin-package"><img src="${escapeHtml(room.image_url)}" alt=""><div class="admin-package-info"><strong>${escapeHtml(room.room_type)}</strong><small>${escapeHtml(room.hotel_name)} · ${money(room.price_per_night_cents)}/night · capacity ${room.capacity}</small></div><button data-edit-room="${room.id}">Edit</button><button data-delete-room="${room.id}">Delete</button></div>`).join('');
    if (!$('#admin-destinations')) {
      const panel = document.createElement('div');
      panel.className = 'admin-panel';
      panel.innerHTML = '<div class="section-heading"><div><p class="eyebrow">PLACES IN YOUR COLLECTION</p><h2>Manage <em>destinations.</em></h2></div><button class="button button-dark" id="add-destination">Add destination +</button></div><div id="admin-destinations" class="admin-packages"></div>';
      $('#policy-form').closest('.admin-panel').before(panel);
    }
    $('#admin-destinations').innerHTML = data.destinations.map((destination) => `<div class="admin-package"><img src="${escapeHtml(destination.image_url)}" alt=""><div class="admin-package-info"><strong>${escapeHtml(destination.name)}</strong><small>${escapeHtml(destination.country)} · ${escapeHtml(destination.region)}</small></div><button data-edit-destination="${destination.id}">Edit</button></div>`).join('');
    if (!$('#admin-users')) {
      const panel = document.createElement('div');
      panel.className = 'admin-panel';
      panel.innerHTML = '<div class="section-heading"><div><p class="eyebrow">CUSTOMER ACCOUNTS</p><h2>Atlas <em>members.</em></h2></div></div><div id="admin-users" class="admin-users"></div>';
      $('#policy-form').closest('.admin-panel').before(panel);
    }
    const users = await api('/api/admin/users');
    $('#admin-users').innerHTML = users.length ? users.map((user) => `<div class="admin-user-row"><strong>${escapeHtml(user.full_name)}</strong><span>@${escapeHtml(user.username)}</span><span>${escapeHtml(user.email)}</span><span>${escapeHtml(user.country)}</span><small>${escapeHtml(user.role)}</small></div>`).join('') : '<div class="empty-state">No customer accounts yet.</div>';
  } catch (error) { $('#admin-stats').innerHTML = `<div class="empty-state">${escapeHtml(error.message)}</div>`; }
}

function openPackageForm(pkg = null) {
  const form = $('#package-form');
  form.reset();
  $('#package-message').textContent = '';
  $('#package-dialog-title').innerHTML = pkg ? 'Edit a <em>package.</em>' : 'Add a <em>package.</em>';
  form.elements.id.value = pkg?.id || '';
  form.elements.title.value = pkg?.title || '';
  form.elements.destinationId.value = pkg?.destination_id || state.destinations[0]?.id || '';
  form.elements.durationDays.value = pkg?.duration_days || 5;
  form.elements.price.value = pkg ? (pkg.base_price_cents / 100).toFixed(2) : '';
  form.elements.category.value = pkg?.category || 'Culture';
  form.elements.imageUrl.value = pkg?.image_url || '';
  form.elements.description.value = pkg?.description || '';
  $('#package-dialog').showModal();
}

function openDestinationForm(destination = null) {
  let dialog = $('#destination-dialog');
  if (!dialog) {
    document.body.insertAdjacentHTML('beforeend', '<dialog id="destination-dialog" class="modal-dialog"><button class="modal-close" data-destination-close aria-label="Close">×</button><div class="modal-inner"><p class="eyebrow">ADMIN · DESTINATION DETAILS</p><h2 id="destination-dialog-title">Add a <em>destination.</em></h2><form id="destination-form" class="form-stack"><input type="hidden" name="id"><label>Destination name<input name="name" required maxlength="100"></label><div class="form-grid"><label>Country<input name="country" required maxlength="80"></label><label>Region<input name="region" required maxlength="80"></label></div><label>Image URL<input name="imageUrl" type="url" required></label><label>Description<textarea name="description" rows="3" maxlength="500" required></textarea></label><button class="button button-dark form-submit">Save destination <span>↗</span></button></form><p class="form-message" id="destination-message" role="alert"></p></div></dialog>');
    dialog = $('#destination-dialog');
    $('[data-destination-close]', dialog).addEventListener('click', () => dialog.close());
    $('#destination-form', dialog).addEventListener('submit', async (event) => {
      event.preventDefault();
      const values = Object.fromEntries(new FormData(event.currentTarget).entries());
      const id = values.id;
      const body = { name: values.name, country: values.country, region: values.region, imageUrl: values.imageUrl, description: values.description };
      try {
        await api(id ? `/api/admin/destinations/${id}` : '/api/admin/destinations', { method: id ? 'PATCH' : 'POST', body: JSON.stringify(body) });
        dialog.close();
        await refreshCatalog();
        await loadAdmin();
        toast('Destination saved.');
      } catch (error) { $('#destination-message').textContent = error.message; }
    });
  }
  const form = $('#destination-form', dialog);
  form.reset();
  $('#destination-message').textContent = '';
  $('#destination-dialog-title').innerHTML = destination ? 'Edit a <em>destination.</em>' : 'Add a <em>destination.</em>';
  form.elements.id.value = destination?.id || '';
  form.elements.name.value = destination?.name || '';
  form.elements.country.value = destination?.country || '';
  form.elements.region.value = destination?.region || '';
  form.elements.imageUrl.value = destination?.image_url || '';
  form.elements.description.value = destination?.description || '';
  dialog.showModal();
}

function openHotelForm(hotel = null) {
  const dialog = $('#hotel-dialog');
  const form = $('#hotel-form');
  form.reset();
  $('#hotel-message').textContent = '';
  $('#hotel-dialog-title').innerHTML = hotel ? 'Edit a <em>hotel.</em>' : 'Add a <em>hotel.</em>';
  form.elements.id.value = hotel?.id || '';
  form.elements.name.value = hotel?.name || '';
  form.elements.location.value = hotel?.location || '';
  form.elements.address.value = hotel?.address || '';
  form.elements.rating.value = hotel?.rating || '';
  form.elements.imageUrl.value = hotel?.image_url || '';
  form.elements.description.value = hotel?.description || '';
  form.elements.amenities.value = Array.isArray(hotel?.amenities) ? hotel.amenities.join(', ') : '';
  dialog.showModal();
}

function openRoomForm(room = null) {
  const dialog = $('#room-dialog');
  const form = $('#room-form');
  form.reset();
  $('#room-message').textContent = '';
  $('#room-dialog-title').innerHTML = room ? 'Edit a <em>room.</em>' : 'Add a <em>room.</em>';
  form.elements.id.value = room?.id || '';
  form.elements.hotelId.value = room?.hotel_id || state.hotels[0]?.id || '';
  form.elements.roomType.value = room?.room_type || '';
  form.elements.pricePerNightCents.value = room?.price_per_night_cents ? (room.price_per_night_cents / 100).toFixed(2) : '';
  form.elements.capacity.value = room?.capacity || '';
  form.elements.imageUrl.value = room?.image_url || '';
  form.elements.amenities.value = Array.isArray(room?.amenities) ? room.amenities.join(', ') : '';
  form.elements.active.checked = room?.active !== 0;
  $('#room-form').elements.hotelId.innerHTML = state.hotels.map((h) => `<option value="${h.id}" ${room && Number(room.hotel_id) === Number(h.id) ? 'selected' : ''}>${escapeHtml(h.name)}</option>`).join('');
  dialog.showModal();
}

async function submitAuth(form, type) {
  const message = $('#auth-message');
  if (type === 'register' && !/^[A-Za-z0-9]+@[A-Za-z0-9]+(?:\.[A-Za-z0-9]+)*\.[A-Za-z]{2,}$/.test(form.elements.email.value.trim())) {
    message.textContent = 'Use letters and numbers, one @, and a valid dotted domain.';
    form.elements.email.focus();
    return;
  }
  const button = $('button[type="submit"]', form);
  button.disabled = true;
  message.textContent = '';
  const original = button.innerHTML;
  button.textContent = type === 'login' ? 'Signing in…' : 'Creating account…';
  const values = Object.fromEntries(new FormData(form).entries());
  try {
    const result = await api(`/api/auth/${type === 'login' ? 'login' : 'register'}`, { method: 'POST', body: JSON.stringify(values) });
    state.csrf = result.csrfToken;
    form.reset();
    if (type === 'register') {
      if (!result.user) throw new Error('Your account was created, but we could not sign you in. Please log in.');
      setUser(result.user);
      $('#auth-dialog').close();
      toast(`Welcome, ${result.user.fullName.split(' ')[0]}.`);
      if (window.location.pathname === '/orders') loadOrders();
      resumePendingBooking();
      return;
    }
    setUser(result.user);
    $('#auth-dialog').close();
    toast(`Welcome back, ${result.user.fullName.split(' ')[0]}.`);
    if (window.location.pathname === '/orders') loadOrders();
    resumePendingBooking();
  } catch (error) { message.textContent = error.message; }
  finally { button.disabled = false; button.innerHTML = original; }
}

function configureAuthFields(phoneCountries) {
  const fullName = $('#register-form [name="fullName"]');
  fullName.pattern = '[A-Za-z]+( [A-Za-z]+)*';
  fullName.title = 'Use A–Z letters and spaces only.';
  const namePattern = /^[A-Za-z]+(?: [A-Za-z]+)*$/;
  fullName.addEventListener('input', () => {
    const original = fullName.value;
    const cursor = fullName.selectionStart ?? original.length;
    const cleaned = original.replace(/[^A-Za-z ]/g, '').replace(/ {2,}/g, ' ').replace(/^ +/, '');
    if (cleaned !== original) {
      const cleanCursor = original.slice(0, cursor).replace(/[^A-Za-z ]/g, '').replace(/ {2,}/g, ' ').replace(/^ +/, '').length;
      fullName.value = cleaned;
      fullName.setSelectionRange(cleanCursor, cleanCursor);
    }
    fullName.setCustomValidity(fullName.value && !namePattern.test(fullName.value) ? 'Use A–Z letters and spaces only.' : '');
  });

  const email = $('#register-form [name="email"]');
  email.pattern = '[A-Za-z0-9]+@[A-Za-z0-9]+(\\.[A-Za-z0-9]+)*\\.[A-Za-z]{2,}';
  email.title = 'Use letters and numbers, one @, and dots in the domain.';
  const emailPattern = /^[A-Za-z0-9]+@[A-Za-z0-9]+(?:\.[A-Za-z0-9]+)*\.[A-Za-z]{2,}$/;
  email.addEventListener('input', () => {
    const original = email.value;
    const cursor = email.selectionStart ?? original.length;
    let cleaned = original.replace(/[^A-Za-z0-9@.]/g, '');
    const atIndex = cleaned.indexOf('@');
    if (atIndex >= 0) cleaned = `${cleaned.slice(0, atIndex + 1)}${cleaned.slice(atIndex + 1).replace(/@/g, '')}`;
    if (cleaned !== original) {
      const cleanCursor = original.slice(0, cursor).replace(/[^A-Za-z0-9@.]/g, '').length;
      email.value = cleaned;
      email.setSelectionRange(cleanCursor, cleanCursor);
    }
    email.setCustomValidity(email.value && !emailPattern.test(email.value) ? 'Use letters and numbers, one @, and a valid dotted domain.' : '');
  });

  const oldPhone = $('#register-form [name="phone"]');
  const phoneLabel = oldPhone.closest('label');
  phoneLabel.textContent = 'Phone number';
  const phoneFields = document.createElement('span');
  phoneFields.className = 'phone-input';
  const countrySelect = document.createElement('select');
  countrySelect.name = 'phoneCountry';
  countrySelect.autocomplete = 'tel-country-code';
  countrySelect.setAttribute('aria-label', 'Phone country code');
  countrySelect.required = true;
  for (const country of phoneCountries) countrySelect.add(new Option(`${country.name} (+${country.callingCode})`, country.code));
  countrySelect.value = 'US';
  const phoneNumber = document.createElement('input');
  phoneNumber.name = 'phoneNumber';
  phoneNumber.type = 'tel';
  phoneNumber.inputMode = 'numeric';
  phoneNumber.autocomplete = 'tel-national';
  phoneNumber.placeholder = '2025550123';
  phoneNumber.pattern = '[0-9]{6,15}';
  phoneNumber.maxLength = 15;
  phoneNumber.required = true;
  phoneNumber.setAttribute('aria-label', 'Phone number, digits only');
  phoneNumber.addEventListener('input', () => { phoneNumber.value = phoneNumber.value.replace(/\D/g, '').slice(0, 15); });
  phoneFields.append(countrySelect, phoneNumber);
  phoneLabel.append(phoneFields);

  const password = $('#register-form [name="password"]');
  password.minLength = 8;
  password.nextElementSibling.textContent = '8+ characters with uppercase, lowercase, a number, and a symbol.';

  for (const input of $$('input[type="password"]', $('#auth-dialog'))) {
    const control = document.createElement('span');
    control.className = 'password-control';
    input.before(control);
    control.append(input);
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'password-toggle';
    toggle.textContent = 'Show';
    toggle.setAttribute('aria-label', 'Show password');
    toggle.setAttribute('aria-pressed', 'false');
    toggle.addEventListener('click', () => {
      const reveal = input.type === 'password';
      input.type = reveal ? 'text' : 'password';
      toggle.textContent = reveal ? 'Hide' : 'Show';
      toggle.setAttribute('aria-label', `${reveal ? 'Hide' : 'Show'} password`);
      toggle.setAttribute('aria-pressed', String(reveal));
    });
    control.append(toggle);
  }
}

function setupPageScrollControls() {
  if ($('.scroll-controls')) return;

  const controls = document.createElement('nav');
  controls.className = 'scroll-controls';
  controls.setAttribute('aria-label', 'Page navigation');
  controls.innerHTML = `
    <button class="scroll-button" type="button" data-scroll="up" aria-label="Page up" title="Page up">↑</button>
    <button class="scroll-button" type="button" data-scroll="down" aria-label="Page down" title="Page down">↓</button>
  `;
  document.body.append(controls);

  controls.addEventListener('click', (event) => {
    const button = event.target.closest('[data-scroll]');
    if (!button || button.disabled) return;
    window.scrollBy({
      top: button.dataset.scroll === 'up' ? -window.innerHeight : window.innerHeight,
      behavior: 'smooth'
    });
  });

  const updateButtons = () => {
    const upButton = $('[data-scroll="up"]', controls);
    const downButton = $('[data-scroll="down"]', controls);
    upButton.disabled = window.scrollY <= 2;
    downButton.disabled = window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2;
  };

  window.addEventListener('scroll', updateButtons, { passive: true });
  window.addEventListener('resize', updateButtons);
  updateButtons();
}

async function initialize() {
  setupPageScrollControls();

  const loginInput = $('#login-form')?.elements?.identifier;
  if (loginInput) {
    loginInput.type = 'text';
    loginInput.closest('label').firstChild.textContent = 'Email or username';
    $('#login-form [name="remember"]')?.closest('label').remove();
    $('#register-form').querySelector('label').insertAdjacentHTML('afterend', '<label>Username<input name="username" autocomplete="username" required minlength="3" maxlength="32" pattern="[A-Za-z0-9_]+" title="Use 3–32 letters, numbers, or underscores"></label>');
  }
  
  const currentPage = window.location.pathname.slice(1) || 'home';
  const searchQuery = new URLSearchParams(window.location.search);
  const destinationQuery = searchQuery.get('destination') || '';
  if (destinationQuery) state.search = destinationQuery;
  if (['departureDate', 'returnDate', 'adults', 'travelClass', 'departureCountry'].some((key) => searchQuery.has(key))) {
    state.searchParams = {
      departureDate: searchQuery.get('departureDate') || '',
      returnDate: searchQuery.get('returnDate') || '',
      adults: Number(searchQuery.get('adults')) || 1,
      travelClass: searchQuery.get('travelClass') || 'Economy',
      departureCountry: searchQuery.get('departureCountry') || 'United States'
    };
  }
  
  try {
    const csrf = await api('/api/csrf');
    state.csrf = csrf.csrfToken;
    const [destinations, packages, session, cancellationPolicy, countries, phoneCountries, hotels, rooms] = await Promise.all([api('/api/destinations'), api('/api/packages'), api('/api/auth/me'), api('/api/cancellation-policy'), api('/api/countries'), api('/api/phone-countries'), api('/api/hotels'), api('/api/rooms')]);
    state.destinations = destinations;
    state.packages = packages;
    state.countries = countries;
    state.cancellationPolicy = cancellationPolicy;
    state.hotels = hotels.map((hotel) => ({ ...hotel, rooms: rooms.filter((room) => Number(room.hotel_id) === Number(hotel.id)) }));
    configureAuthFields(phoneCountries);
    const countryOptions = $('#country-options');
    if (countryOptions) {
      const extra = ['India', 'Pakistan', 'Paris', 'America', 'London', 'United States', 'United Kingdom'];
      const suggestions = [...new Set([...state.countries, ...state.destinations.map((destination) => destination.name), ...extra])].sort((a, b) => a.localeCompare(b));
      countryOptions.innerHTML = suggestions.map((name) => `<option value="${escapeHtml(name)}"></option>`).join('');
    }
    const origin = $('#search-origin');
    if (origin) {
      const selectedOrigin = state.searchParams?.departureCountry || origin.value || 'United States';
      origin.innerHTML = state.countries.map((country) => `<option value="${escapeHtml(country)}" ${country === selectedOrigin ? 'selected' : ''}>${escapeHtml(country)}</option>`).join('');
    }
    if ($('#search-destination')) $('#search-destination').value = destinationQuery;
    if ($('#search-depart') && state.searchParams) $('#search-depart').value = state.searchParams.departureDate;
    if ($('#search-return') && state.searchParams) $('#search-return').value = state.searchParams.returnDate;
    if ($('#search-travellers') && state.searchParams) $('#search-travellers').value = String(state.searchParams.adults);
    if ($('#search-class') && state.searchParams) $('#search-class').value = state.searchParams.travelClass;
    if ($('#search-origin') && state.searchParams) $('#search-origin').value = state.searchParams.departureCountry;
    
    // Render content based on current page
    if (currentPage === 'destinations') {
      renderDestinations();
    } else if (currentPage === 'packages' || currentPage === 'book') {
      renderPackages();
    } else if (currentPage === 'hotels') {
      renderHotels();
    }
    
    setUser(session.user);
    initializeSocialAuth();
    if (searchQuery.get('auth') === 'login') showAuth('login');
    
    // Handle page-specific initialization
    if (currentPage === 'admin') {
      if (session.user?.role === 'admin') loadAdmin();
      else showAuth('login');
    } else if (currentPage === 'orders') {
      loadOrders();
    }
  } catch (error) {
    const errorElement = currentPage === 'destinations' ? $('#destination-grid') : 
                         currentPage === 'packages' || currentPage === 'book' ? $('#package-grid') :
                         currentPage === 'hotels' ? $('#hotel-grid') : 
                         currentPage === 'orders' ? $('#orders-list') :
                         $('#destination-grid');
    if (errorElement) {
      errorElement.innerHTML = `<div class="loading-note">The travel service is unavailable. ${escapeHtml(error.message)}</div>`;
    }
  }
  
  // Initialize search date constraints
  const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  if ($('#search-depart')) $('#search-depart').min = tomorrow;
  if ($('#search-return')) $('#search-return').min = tomorrow;
}

$('#nav-actions').addEventListener('change', async (event) => {
  if (event.target.id !== 'profile-photo-input' || !event.target.files?.[0]) return;
  try {
    await uploadProfilePhoto(event.target.files[0]);
  } catch (error) {
    toast(error.message);
  } finally {
    event.target.value = '';
  }
});

$('#menu-toggle').addEventListener('click', () => {
  const menu = $('#main-nav');
  menu.classList.toggle('open');
  $('#menu-toggle').setAttribute('aria-expanded', String(menu.classList.contains('open')));
});

$$('[data-close]').forEach((button) => button.addEventListener('click', () => {
  const dialog = button.closest('dialog');
  if (dialog.id === 'auth-dialog' && state.loginRequired) return;
  dialog.close();
}));
$$('dialog').forEach((dialog) => {
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog && !(dialog.id === 'auth-dialog' && state.loginRequired)) dialog.close();
  });
  dialog.addEventListener('cancel', (event) => {
    if (dialog.id === 'auth-dialog' && state.loginRequired) event.preventDefault();
  });
});
$$('.auth-tab').forEach((button) => button.addEventListener('click', () => setAuthTab(button.dataset.authTab)));

$$('.scroll-button').forEach((button) => button.addEventListener('click', () => {
  const direction = button.dataset.scroll;
  window.scrollBy({ top: direction === 'up' ? -window.innerHeight : window.innerHeight, behavior: 'smooth' });
}));

// Navigation links are now regular links, so we don't need hash-based navigation handling
// The browser will handle navigation to separate pages automatically

$('#nav-actions').addEventListener('click', async (event) => {
  const action = event.target.closest('[data-action]')?.dataset.action;
  if (action === 'account-menu') {
    const button = event.target.closest('[data-action="account-menu"]');
    const expanded = button.getAttribute('aria-expanded') === 'true';
    button.setAttribute('aria-expanded', String(!expanded));
    $('#account-dropdown').hidden = expanded;
    return;
  }
  if (action === 'change-photo') {
    $('#profile-photo-input').click();
    return;
  }
  if (action === 'remove-profile-photo') {
    try {
      const result = await api('/api/auth/profile-photo', { method: 'DELETE', body: '{}' });
      setUser(result.user);
      toast('Profile photo removed.');
    } catch (error) {
      toast(error.message);
    }
    return;
  }
  if (action === 'login') showAuth('login');
  if (action === 'register') showAuth('register');
  if (action === 'orders') window.location.href = '/orders';
  if (action === 'admin') window.location.href = '/admin';
  if (action === 'ai') {
    $('#ai-dialog').showModal();
    setTimeout(() => $('#ai-chat-input').focus(), 100);
  }
  if (action === 'logout' || action === 'switch-account') await signOut(action === 'switch-account');
  if (action === 'search') { $('#search-dialog').showModal(); $('#global-search-input').focus(); $('#search-results').innerHTML = ''; }
  if (action === 'theme') {
    const html = document.documentElement;
    const dark = html.dataset.theme !== 'dark';
    html.dataset.theme = dark ? 'dark' : '';
    localStorage.setItem('theme', html.dataset.theme);
    syncThemeButton();
  }
  const hotelCard = event.target.closest('[data-hotel]');
  if (hotelCard && !event.target.closest('[data-book-room]') && !event.target.closest('[data-save-hotel]')) openHotelDetail(hotelCard.dataset.hotel);
  const bookRoomButton = event.target.closest('[data-book-room]');
  if (bookRoomButton) openHotelBooking(bookRoomButton.dataset.hotelId, bookRoomButton.dataset.bookRoom);
  const saveHotelButton = event.target.closest('[data-save-hotel]');
  if (saveHotelButton) { saveHotelButton.textContent = saveHotelButton.textContent === '♡' ? '♥' : '♡'; saveHotelButton.setAttribute('aria-pressed', String(saveHotelButton.textContent === '♥')); }
  const saveRoomButton = event.target.closest('[data-save-room]');
  if (saveRoomButton) { saveRoomButton.textContent = saveRoomButton.textContent === '♡' ? '♥' : '♡'; saveRoomButton.setAttribute('aria-pressed', String(saveRoomButton.textContent === '♥')); }
  const orderButton = event.target.closest('[data-open-order]');
  if (orderButton) openOrder(orderButton.dataset.openOrder);
  const cancelButton = event.target.closest('[data-cancel]');
  if (cancelButton) cancelOrder(cancelButton.dataset.cancel);
  const openHotelOrderButton = event.target.closest('[data-open-hotel-order]');
  if (openHotelOrderButton) openHotelOrder(openHotelOrderButton.dataset.openHotelOrder);
  const cancelHotelButton = event.target.closest('[data-cancel-hotel]');
  if (cancelHotelButton) cancelHotelOrder(cancelHotelButton.dataset.cancelHotel);
  if (event.target.closest('[data-print]')) window.print();
  if (event.target.closest('#add-package')) openPackageForm();
  if (event.target.closest('#add-destination')) openDestinationForm();
  const editDestination = event.target.closest('[data-edit-destination]');
  if (editDestination) openDestinationForm(state.destinations.find((destination) => Number(destination.id) === Number(editDestination.dataset.editDestination)));
  if (event.target.closest('#add-hotel')) openHotelForm();
  if (event.target.closest('#add-room')) openRoomForm();
  const editHotel = event.target.closest('[data-edit-hotel]');
  if (editHotel) openHotelForm(state.hotels.find((h) => Number(h.id) === Number(editHotel.dataset.editHotel)));
  const editRoom = event.target.closest('[data-edit-room]');
  if (editRoom) {
    const data = await api('/api/admin/overview').catch((error) => { toast(error.message); return null; });
    const room = data?.rooms?.find((r) => Number(r.id) === Number(editRoom.dataset.editRoom));
    if (room) openRoomForm(room);
  }
  const deleteHotel = event.target.closest('[data-delete-hotel]');
  if (deleteHotel) {
    if (!window.confirm('Delete this hotel and all its rooms?')) return;
    try {
      await api(`/api/admin/hotels/${deleteHotel.dataset.deleteHotel}`, { method: 'DELETE' });
      await loadAdmin();
      toast('Hotel deleted.');
    } catch (error) { toast(error.message); }
  }
  const deleteRoom = event.target.closest('[data-delete-room]');
  if (deleteRoom) {
    if (!window.confirm('Delete this room?')) return;
    try {
      await api(`/api/admin/rooms/${deleteRoom.dataset.deleteRoom}`, { method: 'DELETE' });
      await loadAdmin();
      toast('Room deleted.');
    } catch (error) { toast(error.message); }
  }
  const editButton = event.target.closest('[data-edit-package]');
  if (editButton) {
    const response = await api('/api/admin/overview').catch((error) => { toast(error.message); return null; });
    const pkg = response?.packages.find((item) => Number(item.id) === Number(editButton.dataset.editPackage));
    if (pkg) openPackageForm(pkg);
  }
  const hideButton = event.target.closest('[data-hide-package]');
  if (hideButton) {
    try {
      if (hideButton.dataset.active === '1') await api(`/api/admin/packages/${hideButton.dataset.hidePackage}`, { method: 'DELETE' });
      else {
        const data = await api('/api/admin/overview');
        const pkg = data.packages.find((item) => Number(item.id) === Number(hideButton.dataset.hidePackage));
        if (pkg) await api(`/api/admin/packages/${pkg.id}`, { method: 'PATCH', body: JSON.stringify({ destinationId: pkg.destination_id, title: pkg.title, durationDays: pkg.duration_days, basePriceCents: pkg.base_price_cents, category: pkg.category, imageUrl: pkg.image_url, description: pkg.description, active: true }) });
      }
      await refreshCatalog(); await loadAdmin(); toast('Package visibility updated.');
    } catch (error) { toast(error.message); }
  }
  const reviewButton = event.target.closest('[data-review]');
  if (reviewButton) {
    const reviews = [
      ['“Every detail felt considered, but nothing felt overplanned. We came back with the kind of memories you keep bringing up at dinner.”', 'Alex Morgan', 'Lisbon & the coast · Sample review', 'AM'],
      ['“The best part was having room to get a little lost. Kyoto felt less like a checklist and more like a place we already knew.”', 'Mina Patel', 'Kyoto · Sample review', 'MP'],
      ['“A week on the coast, a table full of local food, and absolutely nowhere we needed to be. Exactly the reset we wanted.”', 'Jordan Lee', 'Amalfi Coast · Sample review', 'JL']
    ];
    state.reviews = (state.reviews + (reviewButton.dataset.review === 'next' ? 1 : 2)) % 3;
    const [quote, name, trip, initials] = reviews[state.reviews];
    $('.review-quote blockquote').textContent = quote;
    $('.review-person strong').textContent = name;
    $('.review-person small').textContent = trip;
    $('.avatar').textContent = initials;
    $('.review-controls span').innerHTML = `0${state.reviews + 1} <i></i> 03`;
  }
});

document.addEventListener('change', async (event) => {
  const statusSelect = event.target.closest('[data-admin-status]');
  if (!statusSelect || !statusSelect.value || statusSelect.selectedOptions[0].disabled) return;
  if (!window.confirm(`Update booking ${statusSelect.dataset.adminStatus} to ${statusSelect.value}?`)) return loadAdmin();
  try {
    await api(`/api/admin/bookings/${encodeURIComponent(statusSelect.dataset.adminStatus)}`, { method: 'PATCH', body: JSON.stringify({ status: statusSelect.value }) });
    await loadAdmin();
    toast('Booking status updated.');
  } catch (error) { toast(error.message); }
});

$('#login-form').addEventListener('submit', (event) => { event.preventDefault(); submitAuth(event.currentTarget, 'login'); });
$('#register-form').addEventListener('submit', (event) => { event.preventDefault(); submitAuth(event.currentTarget, 'register'); });

$('#trip-search')?.addEventListener('submit', (event) => {
  event.preventDefault();
  const departureDate = $('#search-depart').value;
  const returnDate = $('#search-return').value;
  if (departureDate && returnDate && returnDate <= departureDate) return toast('Choose a return date after your departure date.');
  const departureCountry = $('#search-origin').value.trim();
  const destinationQuery = $('#search-destination').value.trim();
  state.searchParams = { departureDate, returnDate, adults: Number($('#search-travellers').value), travelClass: $('#search-class').value, departureCountry };
  if (!$('#package-grid')) {
    const params = new URLSearchParams({ destination: destinationQuery, ...state.searchParams });
    window.location.href = `/book?${params}`;
    return;
  }
  state.activeFilter = 'All';
  state.search = destinationQuery;
  $$('.filter-chip').forEach((chip) => chip.classList.toggle('active', chip.dataset.filter === 'All'));
  renderPackages();
  // Scroll to package grid
  const packageGrid = $('#package-grid') || $('.package-grid');
  if (packageGrid) packageGrid.scrollIntoView({ behavior: 'smooth' });
  const matchCount = $('#package-grid') ? $('#package-grid').querySelectorAll('.package-card').length : 0;
  if (destinationQuery && matchCount === 0) toast(`No sample itineraries for ${destinationQuery} yet. Try another destination or browse all trips.`);
  else toast(`${matchCount} sample ${matchCount === 1 ? 'trip' : 'trips'} shown · departing from ${departureCountry}.`);
});

$('#package-filters')?.addEventListener('click', (event) => {
  const button = event.target.closest('[data-filter]');
  if (!button) return;
  state.activeFilter = button.dataset.filter;
  state.search = '';
  $$('.filter-chip').forEach((chip) => chip.classList.toggle('active', chip === button));
  renderPackages();
});

const packageSearch = $('#package-search');
if (packageSearch) packageSearch.addEventListener('input', (event) => {
  state.search = event.target.value.trim();
  state.activeFilter = 'All';
  $$('.filter-chip').forEach((chip) => chip.classList.toggle('active', chip.dataset.filter === 'All'));
  renderPackages();
});

const bookingForm = $('#booking-form');
bookingForm?.addEventListener('input', (event) => {
  if (['adults', 'children'].includes(event.target.name)) updatePassengerFields();
  if (['travelClass'].includes(event.target.name)) updatePriceBreakdown();
  if (event.target.name === 'departureDate') $('#booking-form').elements.returnDate.min = event.target.value;
});
bookingForm?.addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector('button[type="submit"]');
  const original = button.innerHTML;
  button.disabled = true;
  button.textContent = 'Placing request…';
  const values = Object.fromEntries(new FormData(form).entries());
  const passengers = [...$('#passenger-fields').querySelectorAll('input')].map((input) => input.value);
  const body = { packageId: Number(values.packageId), departureCountry: values.departureCountry, departureDate: values.departureDate, returnDate: values.returnDate, adults: Number(values.adults), children: Number(values.children), travelClass: values.travelClass, contactEmail: values.contactEmail, contactPhone: values.contactPhone, passengers };
  try {
    const booking = await api('/api/bookings', { method: 'POST', body: JSON.stringify(body) });
    $('#booking-dialog').close();
    $('#detail-content').innerHTML = `<p class="eyebrow">REQUEST RECEIVED</p><h2 class="detail-title">Your trip is <em>taking shape.</em></h2><p class="detail-meta">Request ID · ${escapeHtml(booking.booking_code)}</p><p class="modal-note">Your request is pending review. No flight, hotel, tour, ticket, or payment has been confirmed.</p>${bookingDetailMarkup(booking)}`;
    $('#detail-dialog').showModal();
    toast('Booking request created. No travel service has been reserved.');
  } catch (error) { $('#booking-message').textContent = error.message; }
  finally { button.disabled = false; button.innerHTML = original; }
});

$('#hotel-booking-form')?.addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector('button[type="submit"]');
  const original = button.innerHTML;
  button.disabled = true;
  button.textContent = 'Placing request…';
  const values = Object.fromEntries(new FormData(form).entries());
  const body = { hotelId: Number(values.hotelId), roomId: Number(values.roomId), checkInDate: values.checkInDate, checkOutDate: values.checkOutDate, guests: Number(values.guests), contactEmail: values.contactEmail };
  try {
    const booking = await api('/api/hotel-bookings', { method: 'POST', body: JSON.stringify(body) });
    $('#hotel-booking-dialog').close();
    $('#detail-content').innerHTML = `<p class="eyebrow">REQUEST RECEIVED</p><h2 class="detail-title">Your stay is <em>taking shape.</em></h2><p class="detail-meta">Request ID · ${escapeHtml(booking.booking_code)}</p><p class="modal-note">Your request is pending review. No room has been reserved and no payment is collected.</p>${hotelBookingDetailMarkup(booking)}`;
    $('#detail-dialog').showModal();
    toast('Hotel booking request created. No room has been reserved.');
  } catch (error) { $('#hotel-booking-message').textContent = error.message; }
  finally { button.disabled = false; button.innerHTML = original; }
});

$('#hotel-form')?.addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const values = Object.fromEntries(new FormData(form).entries());
  const id = values.id;
  const amenities = values.amenities ? values.amenities.split(',').map((a) => a.trim()).filter(Boolean) : [];
  const body = { name: values.name, location: values.location, address: values.address, description: values.description, imageUrl: values.imageUrl, rating: Number(values.rating), amenities };
  try {
    await api(id ? `/api/admin/hotels/${id}` : '/api/admin/hotels', { method: id ? 'PATCH' : 'POST', body: JSON.stringify(body) });
    $('#hotel-dialog').close();
    await loadAdmin();
    toast('Hotel saved.');
  } catch (error) { $('#hotel-message').textContent = error.message; }
});

$('#room-form')?.addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const values = Object.fromEntries(new FormData(form).entries());
  const id = values.id;
  const amenities = values.amenities ? values.amenities.split(',').map((a) => a.trim()).filter(Boolean) : [];
  const body = { hotelId: Number(values.hotelId), roomType: values.roomType, pricePerNightCents: Math.round(Number(values.pricePerNightCents) * 100), capacity: Number(values.capacity), amenities, imageUrl: values.imageUrl, active: form.elements.active.checked };
  try {
    await api(id ? `/api/admin/rooms/${id}` : '/api/admin/rooms', { method: id ? 'PATCH' : 'POST', body: JSON.stringify(body) });
    $('#room-dialog').close();
    await loadAdmin();
    toast('Room saved.');
  } catch (error) { $('#room-message').textContent = error.message; }
});

// Only add order event listeners if elements exist (on orders page)
const orderSearch = $('#order-search');
if (orderSearch) {
  orderSearch.addEventListener('input', () => { clearTimeout(state.orderTimer); state.orderTimer = setTimeout(loadOrders, 250); });
}
const orderStatusFilter = $('#order-status-filter');
if (orderStatusFilter) {
  orderStatusFilter.addEventListener('change', loadOrders);
}
const adminSearch = $('#admin-search');
if (adminSearch) {
  adminSearch.addEventListener('input', (event) => {
    const search = event.target.value.trim().toLowerCase();
    $$('[data-admin-row]').forEach((row) => { row.hidden = !row.dataset.adminRow.includes(search); });
  });
}

// Only add policy form listener if element exists (on admin page)
const policyForm = $('#policy-form');
if (policyForm) {
  policyForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    try { await api('/api/admin/policy', { method: 'PUT', body: JSON.stringify({ cancellationFeeCents: Math.round(Number($('#policy-fee').value) * 100), freeCancellationHours: Number($('#policy-hours').value) }) }); toast('Cancellation policy saved.'); }
    catch (error) { toast(error.message); }
  });
}

// Only add package form listener if element exists (on admin page)
const packageForm = $('#package-form');
if (packageForm) {
  packageForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form).entries());
    const id = values.id;
    const body = { destinationId: Number(values.destinationId), title: values.title, durationDays: Number(values.durationDays), basePriceCents: Math.round(Number(values.price) * 100), category: values.category, imageUrl: values.imageUrl, description: values.description, active: true };
    try {
      if (id) {
        const current = await api('/api/admin/overview');
        const pkg = current.packages.find((item) => Number(item.id) === Number(id));
        await api(`/api/admin/packages/${id}`, { method: 'PATCH', body: JSON.stringify({ ...body, active: Boolean(pkg?.active) }) });
      } else await api('/api/admin/packages', { method: 'POST', body: JSON.stringify(body) });
      $('#package-dialog').close();
      await refreshCatalog();
      await loadAdmin();
      toast('Travel package saved.');
  } catch (error) { $('#package-message').textContent = error.message; }
});
}

$('#newsletter-form')?.addEventListener('submit', (event) => { event.preventDefault(); event.currentTarget.reset(); toast('Thanks for your interest. This demo does not store email addresses.'); });
$$('.experience-card').forEach((card) => card.addEventListener('click', (event) => {
  if (card.dataset.experience === 'flight') { event.preventDefault(); window.location.href = '/book'; }
  else { event.preventDefault(); window.location.href = '/packages'; }
}));

async function refreshCatalog() {
  const [destinations, packages] = await Promise.all([api('/api/destinations'), api('/api/packages')]);
  state.destinations = destinations;
  state.packages = packages;
  renderDestinations();
  renderPackages();
}

initialize();

function renderCountrySuggestions(query = '') {
  const input = $('#search-destination');
  const list = $('#country-suggestions');
  if (!input || !list) return;
  const normalized = query.trim().toLowerCase();
  const countries = [...new Set([...(state.countries || []), ...(state.destinations || []).map((destination) => destination.country)])].filter(Boolean).sort((a, b) => a.localeCompare(b)).filter((country) => !normalized || country.toLowerCase().includes(normalized)).slice(0, 8);
  list.innerHTML = countries.map((country) => `<button type="button" role="option" class="country-suggestion" data-country="${escapeHtml(country)}">${escapeHtml(country)}</button>`).join('');
  list.hidden = countries.length === 0;
  input.setAttribute('aria-expanded', String(!list.hidden));
}

const destinationInput = $('#search-destination');
if (destinationInput) {
  destinationInput.addEventListener('focus', () => renderCountrySuggestions(destinationInput.value));
  destinationInput.addEventListener('input', () => renderCountrySuggestions(destinationInput.value));
  destinationInput.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      $('#country-suggestions').hidden = true;
      destinationInput.setAttribute('aria-expanded', 'false');
    }
  });
}

$('#country-suggestions')?.addEventListener('click', (event) => {
  const option = event.target.closest('[data-country]');
  if (!option) return;
  destinationInput.value = option.dataset.country;
  $('#country-suggestions').hidden = true;
  destinationInput.setAttribute('aria-expanded', 'false');
  destinationInput.focus();
});

document.addEventListener('click', (event) => {
  const action = event.target.closest('[data-action]')?.dataset.action;
  const accountDropdown = $('#account-dropdown');
  if (accountDropdown && !event.target.closest('.account-menu')) {
    accountDropdown.hidden = true;
    $('.account-menu-trigger')?.setAttribute('aria-expanded', 'false');
  }
  if (action === 'orders') window.location.href = '/orders';
  if (event.target.closest('[data-forgot-password]')) window.location.href = '/password-reset.html';
  if (event.target.closest('[data-orders-login]')) showAuth('login');
  if (!event.target.closest('.destination-field')) {
    const list = $('#country-suggestions');
    if (list) list.hidden = true;
  }
  const hotelCard = event.target.closest('.hotel-card[data-hotel]');
  if (hotelCard && !event.target.closest('[data-save-hotel]')) openHotelDetail(hotelCard.dataset.hotel);
  const saveHotelButton = event.target.closest('[data-save-hotel]');
  if (saveHotelButton) {
    saveHotelButton.textContent = saveHotelButton.textContent === '♡' ? '♥' : '♡';
    saveHotelButton.setAttribute('aria-pressed', String(saveHotelButton.textContent === '♥'));
  }
  const bookRoomButton = event.target.closest('[data-book-room]');
  if (bookRoomButton) openHotelBooking(bookRoomButton.dataset.hotelId, bookRoomButton.dataset.bookRoom);
  const saveRoomButton = event.target.closest('[data-save-room]');
  if (saveRoomButton) {
    saveRoomButton.textContent = saveRoomButton.textContent === '♡' ? '♥' : '♡';
    saveRoomButton.setAttribute('aria-pressed', String(saveRoomButton.textContent === '♥'));
  }
  const orderButton = event.target.closest('[data-open-order]');
  if (orderButton) openOrder(orderButton.dataset.openOrder);
  const cancelButton = event.target.closest('[data-cancel]');
  if (cancelButton) cancelOrder(cancelButton.dataset.cancel);
  const openHotelOrderButton = event.target.closest('[data-open-hotel-order]');
  if (openHotelOrderButton) openHotelOrder(openHotelOrderButton.dataset.openHotelOrder);
  const cancelHotelButton = event.target.closest('[data-cancel-hotel]');
  if (cancelHotelButton) cancelHotelOrder(cancelHotelButton.dataset.cancelHotel);
  const bookingButton = event.target.closest('[data-book]');
  if (bookingButton) openBooking(bookingButton.dataset.book, state.searchParams);
  const packageButton = event.target.closest('[data-package]');
  if (packageButton) openBooking(packageButton.dataset.package, state.searchParams);
  
  // Handle "back to home" buttons
  if (action === 'home') {
    window.location.href = '/';
  }
});

document.addEventListener('keydown', (event) => {
  const accountDropdown = $('#account-dropdown');
  const trigger = $('.account-menu-trigger');
  if (!accountDropdown || !trigger) return;
  if (event.target === trigger && event.key === 'ArrowDown') {
    event.preventDefault();
    trigger.setAttribute('aria-expanded', 'true');
    accountDropdown.hidden = false;
    accountDropdown.querySelector('[role="menuitem"]').focus();
    return;
  }
  if (accountDropdown.hidden) return;
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    const items = [...accountDropdown.querySelectorAll('[role="menuitem"]')];
    const currentIndex = items.indexOf(document.activeElement);
    const direction = event.key === 'ArrowDown' ? 1 : -1;
    event.preventDefault();
    items[(currentIndex + direction + items.length) % items.length].focus();
    return;
  }
  if (event.key !== 'Escape') return;
  accountDropdown.hidden = true;
  trigger.setAttribute('aria-expanded', 'false');
  trigger.focus();
});

function loadExternalScript(id, src) {
  return new Promise((resolve, reject) => {
    if (document.getElementById(id)) return resolve();
    const script = document.createElement('script');
    script.id = id;
    script.src = src;
    script.async = true;
    script.defer = true;
    script.onload = resolve;
    script.onerror = () => reject(new Error('The sign-in provider could not be loaded.'));
    document.head.appendChild(script);
  });
}

async function completeSocialSignIn(provider, body) {
  const message = $('#auth-message');
  message.textContent = '';
  try {
    const result = await api(`/api/auth/social/${provider}`, { method: 'POST', body: JSON.stringify(body) });
    state.csrf = result.csrfToken;
    if (!result.user) {
      message.textContent = result.message;
      return;
    }
    setUser(result.user);
    $('#auth-dialog').close();
    toast(`Welcome, ${result.user.fullName.split(' ')[0]}.`);
    resumePendingBooking();
  } catch (error) {
    message.textContent = error.message;
  }
}

async function initializeSocialAuth() {
  try {
    const config = await api('/api/auth/social-config');

    if (config.googleClientId) {
      await loadExternalScript('google-signin-sdk', 'https://accounts.google.com/gsi/client');
      window.google.accounts.id.initialize({
        client_id: config.googleClientId,
        callback: (response) => completeSocialSignIn('google', { credential: response.credential }),
        auto_select: false,
        cancel_on_tap_outside: true,
        ux_mode: 'popup',
        context: 'signin'
      });
      window.google.accounts.id.renderButton($('#google-signin-button'), {
        theme: 'outline',
        size: 'large',
        width: 300,
        text: 'continue_with',
        shape: 'rectangular'
      });
    } else {
      $('#google-signin-button').innerHTML = '<div class="social-unconfigured">Google sign-in is not configured</div>';
    }
  } catch (error) {
    $('#auth-message').textContent = error.message;
  }
}

$('#ai-chat-form')?.addEventListener('submit', async (event) => {
  event.preventDefault();
  const input = $('#ai-chat-input');
  const message = input.value.trim();
  if (!message) return;
  const messages = $('#ai-messages');
  const userBubble = document.createElement('div');
  userBubble.className = 'ai-message ai-message-user';
  userBubble.textContent = message;
  messages.appendChild(userBubble);
  const thinking = document.createElement('div');
  thinking.className = 'ai-message ai-message-assistant';
  thinking.textContent = 'Thinking…';
  messages.appendChild(thinking);
  input.value = '';
  messages.scrollTop = messages.scrollHeight;

  try {
    const result = await api('/api/ai/chat', { method: 'POST', body: JSON.stringify({ message }) });
    thinking.textContent = result.text;
  } catch (error) {
    thinking.textContent = error.message;
  }
  messages.scrollTop = messages.scrollHeight;
});