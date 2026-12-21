/* ==========================================================================
   StudyTogether — клиентское приложение (ES6+, Fetch API, без фреймворков)
   ========================================================================== */

const MAX_FILE_SIZE = 26_214_400;
const ALLOWED_EXTENSIONS = ['pdf', 'docx', 'png', 'jpg', 'jpeg'];
const ALLOWED_LABEL = 'PDF, DOCX, PNG, JPG';
const MAX_FILE_MB = 25;
const ADMIN_EMAIL = 'kolapro999@gmail.com';

const state = {
  users: [],
  userId: null,
  admin: null,          // { token, user } после успешного входа
  rooms: [],
  room: null,
  topics: [],
  members: [],
  activeTopicId: null,
  progress: null,
  stats: null,
  materials: [],
  filters: { q: '', verifiedOnly: false, sort: 'new' },
  commentsOpen: new Set(),
  commentsCache: new Map(),
};

const appEl = document.getElementById('app');
const navEl = document.getElementById('topnav');
const userSelect = document.getElementById('user-select');
const toastRoot = document.getElementById('toast-root');
const themeToggle = document.getElementById('theme-toggle');
const adminBadge = document.getElementById('admin-badge');
const adminLoginBtn = document.getElementById('admin-login-btn');
const adminLogoutBtn = document.getElementById('admin-logout-btn');

/* ------------------------------ Утилиты ---------------------------------- */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function initials(name) {
  return String(name || '?')
    .replace(/\(.*?\)/g, '')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0] || '')
    .join('')
    .toUpperCase();
}

function formatBytes(bytes) {
  if (!bytes && bytes !== 0) return '';
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} КБ`;
  return `${(bytes / 1024 / 1024).toFixed(1)} МБ`;
}

function formatDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' });
}

function formatDateTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

function plural(n, one, few, many) {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return few;
  return many;
}

const icons = {
  check: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>',
  plus: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  search: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
  paperclip: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5 12.5 20a5 5 0 0 1-7-7L14 4.5a3.5 3.5 0 0 1 5 5L10.5 18a2 2 0 0 1-3-3l8-8"/></svg>',
  shield: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 5 6v5c0 4.5 3 8 7 10 4-2 7-5.5 7-10V6l-7-3Z"/><path d="m9 12 2 2 4-4"/></svg>',
  clock: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  users: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
  book: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2Z"/></svg>',
  doc: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6"/></svg>',
  close: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>',
  trash: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/><path d="M10 11v5M14 11v5"/></svg>',
  upload: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 9 5-5 5 5M12 4v12"/></svg>',
  alert: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16.5v.01"/></svg>',
  info: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 16v-5M12 7.5v.01"/></svg>',
  lock: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>',
  cards: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="6" width="13" height="15" rx="2"/><path d="M8 3h11a2 2 0 0 1 2 2v11"/></svg>',
  chart: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>',
  layers: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="m3 13 9 5 9-5"/></svg>',
  flip: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 0 1 15-6.7L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-15 6.7L3 16"/><path d="M3 21v-5h5"/></svg>',
  empty: '<svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/></svg>',
  chev: '<svg class="chev" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>',
  chat: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H8l-5 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2Z"/></svg>',
  copy: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
  send: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 2 11 13"/><path d="M22 2 15 22l-4-9-9-4 20-7Z"/></svg>',
  key: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="7.5" cy="15.5" r="4.5"/><path d="m11 12 9-9M17 6l3 3M14 9l2 2"/></svg>',
  sun: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
  moon: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z"/></svg>',
};

/* ------------------------------ HTTP API --------------------------------- */
async function request(url, options = {}) {
  const opts = { ...options };
  opts.headers = { ...(opts.headers || {}) };
  if (state.admin) opts.headers['X-Admin-Token'] = state.admin.token;
  let res;
  try {
    res = await fetch(url, opts);
  } catch {
    throw new Error('Нет связи с сервером. Проверьте подключение и попробуйте ещё раз.');
  }
  const isJson = (res.headers.get('content-type') || '').includes('application/json');
  const data = isJson ? await res.json().catch(() => null) : null;
  if (!res.ok) {
    let message = 'Не удалось выполнить действие. Повторите попытку.';
    const detail = data && (data.detail ?? data.message);
    if (typeof detail === 'string') message = detail;
    else if (Array.isArray(detail) && detail.length) message = detail.map((d) => d.msg || String(d)).join('. ');
    const err = new Error(message);
    err.status = res.status;
    throw err;
  }
  return data;
}

const api = {
  users: () => request('/api/users'),
  loginAdmin: (email, password) => {
    const fd = new FormData();
    fd.append('email', email);
    fd.append('password', password);
    return request('/api/auth/admin', { method: 'POST', body: fd });
  },
  rooms: () => request('/api/rooms'),
  createRoom: (fd) => request('/api/rooms', { method: 'POST', body: fd }),
  room: (id, uid) => request(`/api/rooms/${id}?user_id=${uid}`),
  members: (id) => request(`/api/rooms/${id}/members`),
  stats: (id, uid) => request(`/api/rooms/${id}/stats?user_id=${uid}`),
  topics: (id, uid) => request(`/api/rooms/${id}/topics?user_id=${uid}`),
  createTopic: (id, fd) => request(`/api/rooms/${id}/topics`, { method: 'POST', body: fd }),
  progress: (id, uid) => request(`/api/rooms/${id}/progress?user_id=${uid}`),
  materials(topicId, { q }) {
    const params = new URLSearchParams({ q, verified_only: String(state.filters.verifiedOnly), sort: state.filters.sort });
    return request(`/api/topics/${topicId}/materials?${params}`);
  },
  verifyMaterial: (id) => request(`/api/materials/${id}/verify`, { method: 'POST' }),
  deleteMaterial: (id) => request(`/api/materials/${id}`, { method: 'DELETE' }),
  comments: (id) => request(`/api/materials/${id}/comments`),
  addComment: (id, fd) => request(`/api/materials/${id}/comments`, { method: 'POST', body: fd }),
  flashcards: (topicId) => request(`/api/topics/${topicId}/flashcards`),
  createFlashcard: (topicId, fd) => request(`/api/topics/${topicId}/flashcards`, { method: 'POST', body: fd }),
  setProgress: (topicId, isCompleted) => {
    const fd = new FormData();
    fd.append('user_id', state.userId);
    fd.append('is_completed', String(isCompleted));
    return request(`/api/topics/${topicId}/progress`, { method: 'POST', body: fd });
  },
};

/* ------------------------------- Toasts ---------------------------------- */
function toast(message, type = 'info', timeout = 4200) {
  const el = document.createElement('div');
  el.className = `toast is-${type}`;
  const icon = type === 'success' ? icons.check : type === 'error' ? icons.alert : icons.info;
  el.innerHTML = `${icon}<div>${esc(message)}</div>`;
  toastRoot.appendChild(el);
  setTimeout(() => {
    el.classList.add('is-leaving');
    setTimeout(() => el.remove(), 220);
  }, timeout);
}

/* ------------------------------- Modals ---------------------------------- */
function openModal({ title, subtitle = '', body, wide = false }) {
  closeModal();
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.innerHTML = `
    <div class="modal ${wide ? 'modal-wide' : ''}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="modal-head">
        <div>
          <h3>${esc(title)}</h3>
          ${subtitle ? `<p>${esc(subtitle)}</p>` : ''}
        </div>
        <button type="button" class="modal-close" data-close aria-label="Закрыть">${icons.close}</button>
      </div>
      <div class="modal-body"></div>
    </div>`;
  $('.modal-body', backdrop).append(body);
  backdrop.addEventListener('mousedown', (e) => { if (e.target === backdrop) closeModal(); });
  backdrop.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) closeModal(); });
  document.body.appendChild(backdrop);
  document.addEventListener('keydown', escClose);
  const firstInput = backdrop.querySelector('input, textarea, select');
  if (firstInput) setTimeout(() => firstInput.focus(), 30);
  return backdrop;
}

function closeModal() {
  const existing = $('.modal-backdrop');
  if (existing) existing.remove();
  document.removeEventListener('keydown', escClose);
}

function escClose(e) {
  if (e.key === 'Escape') closeModal();
}

/* ------------------------------ Тема ------------------------------------- */
function currentTheme() {
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
}

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  try { localStorage.setItem('st_theme', theme); } catch { /* приватный режим */ }
  themeToggle.innerHTML = theme === 'dark' ? icons.sun : icons.moon;
  const label = theme === 'dark' ? 'Включить светлую тему' : 'Включить тёмную тему';
  themeToggle.setAttribute('aria-label', label);
  themeToggle.title = label;
}

/* -------------------------- Валидация файла ------------------------------ */
function validateFileClient(file) {
  if (!file) return { ok: true, ext: null };
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  if (!ALLOWED_EXTENSIONS.includes(ext)) {
    return { ok: false, message: `Формат «.${ext || 'без расширения'}» не поддерживается. Разрешены только ${ALLOWED_LABEL}.` };
  }
  if (file.size > MAX_FILE_SIZE) {
    const mb = (file.size / 1024 / 1024).toFixed(1);
    return { ok: false, message: `Файл слишком большой: ${mb} МБ. Максимальный размер — ${MAX_FILE_MB} МБ (26 214 400 байт).` };
  }
  if (file.size === 0) return { ok: false, message: 'Файл пустой. Выберите корректный документ.' };
  return { ok: true, ext: ext === 'jpeg' ? 'jpg' : ext };
}

/* =============================== НАВИГАЦИЯ =============================== */
function renderNav(active) {
  navEl.innerHTML = `<a href="#/" class="${active === 'rooms' ? 'is-active' : ''}">Комнаты</a>`;
  if (state.room) {
    navEl.innerHTML += `<a href="#/room/${state.room.id}" class="${active === 'room' ? 'is-active' : ''}">${esc(state.room.title)}</a>`;
  }
}

async function route() {
  closeModal();
  syncAuthUI();
  const hash = location.hash || '#/';
  const roomMatch = hash.match(/^#\/room\/(\d+)/);
  try {
    if (roomMatch) await renderRoom(Number(roomMatch[1]));
    else await renderRooms();
  } catch (err) {
    appEl.innerHTML = `<div class="empty"><strong>Не удалось загрузить страницу</strong>${esc(err.message)}</div>`;
  }
}

/* ============================ АДМИНИСТРАТОР ============================== */
function syncAuthUI() {
  const isAdmin = Boolean(state.admin);
  adminBadge.hidden = !isAdmin;
  adminLoginBtn.hidden = isAdmin;
  adminLogoutBtn.hidden = !isAdmin;
  if (isAdmin) {
    adminBadge.innerHTML = `${icons.shield}<span class="admin-name">${esc(state.admin.user.full_name)} · админ</span>`;
    adminBadge.title = state.admin.user.email;
  }
}

function openAdminLogin() {
  const form = document.createElement('form');
  form.innerHTML = `
    <div class="admin-hint">${icons.lock}<div>Режим администратора доступен только для «Юлин Николай». Введите пароль, чтобы управлять комнатами, темами и модерацией конспектов.</div></div>
    <div class="auth-error" role="alert">${icons.alert}<span>Неверный пароль администратора</span></div>
    <div class="field">
      <label for="admin-email">E-mail администратора</label>
      <input class="input" id="admin-email" type="email" value="${esc(ADMIN_EMAIL)}" autocomplete="username" required />
    </div>
    <div class="field">
      <label for="admin-pass">Пароль</label>
      <input class="input" id="admin-pass" type="password" placeholder="Введите пароль" autocomplete="current-password" required />
    </div>
    <div class="form-actions">
      <button type="button" class="btn btn-ghost" data-close>Отмена</button>
      <button type="submit" class="btn btn-primary">${icons.lock} Войти</button>
    </div>`;

  openModal({ title: 'Вход администратора', subtitle: 'Создатель комнаты и модератор', body: form });

  const errorEl = $('.auth-error', form);
  const passEl = $('#admin-pass', form);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errorEl.classList.remove('is-visible');
    passEl.classList.remove('is-invalid');
    const btn = $('button[type="submit"]', form);
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span> Проверяем…';
    try {
      const res = await api.loginAdmin($('#admin-email', form).value.trim(), passEl.value);
      state.admin = { token: res.token, user: res.user };
      closeModal();
      syncAuthUI();
      toast(`Добро пожаловать, ${res.user.full_name}!`, 'success');
      await route();
    } catch (err) {
      errorEl.classList.add('is-visible');
      passEl.classList.add('is-invalid');
      passEl.focus();
      passEl.select();
      if (!String(err.message).includes('Неверный пароль')) $('span:last-child', errorEl).textContent = err.message;
      btn.disabled = false;
      btn.innerHTML = `${icons.lock} Войти`;
    }
  });
}

function logoutAdmin() {
  state.admin = null;
  syncAuthUI();
  toast('Вы вышли из режима администратора', 'info', 2500);
  route();
}

/* ============================ СПИСОК КОМНАТ ============================== */
async function renderRooms() {
  renderNav('rooms');
  const [rooms, users] = await Promise.all([api.rooms(), api.users()]);
  state.rooms = rooms;
  state.room = null;
  state.users = users;

  const currentUser = users.find((u) => u.id === state.userId) || users[0];
  const totalMaterials = rooms.reduce((sum, r) => sum + r.materials_count, 0);
  const isAdmin = Boolean(state.admin);

  appEl.innerHTML = `
    ${isAdmin ? '' : `
      <div class="admin-banner">${icons.lock}<span><strong>Вы вошли как участник.</strong> Участники могут читать конспекты, писать комментарии и отмечать прогресс. Создание комнат и подтверждение материалов доступно администратору.</span><button class="btn btn-primary btn-sm" id="banner-login">${icons.key} Войти как администратор</button></div>`}
    <section class="hero">
      <div>
        <span class="badge badge-subject">${icons.book} Учимся вместе</span>
        <h1 style="margin-top:12px">Привет, <span class="accent">${esc(currentUser.full_name.split(' ')[0])}</span>!<br>Что изучаем сегодня?</h1>
        <p>Открывайте учебные комнаты, делитесь конспектами, обсуждайте материалы в комментариях и отмечайте изученные темы вместе с группой.</p>
        <div class="hero-actions">
          ${isAdmin ? '<button class="btn btn-primary" id="hero-create">' + icons.plus + ' Создать комнату</button>' : ''}
          ${rooms[0] ? `<a class="btn btn-secondary" href="#/room/${rooms[0].id}">Продолжить обучение</a>` : ''}
        </div>
      </div>
      <div class="hero-art">
        <div class="hero-tile"><div class="num">${rooms.length}</div><div class="lbl">${plural(rooms.length, 'учебная комната', 'учебные комнаты', 'учебных комнат')}</div></div>
        <div class="hero-tile"><div class="num">${users.length}</div><div class="lbl">студентов в группе</div></div>
        <div class="hero-tile"><div class="num">${totalMaterials}</div><div class="lbl">${plural(totalMaterials, 'конспект', 'конспекта', 'конспектов')}</div></div>
        <div class="hero-tile"><div class="num">${isAdmin ? 'Админ' : 'Студент'}</div><div class="lbl">ваш режим сейчас</div></div>
      </div>
    </section>

    <div class="section-head">
      <h2>Учебные комнаты</h2>
      ${isAdmin ? `<button class="btn btn-secondary btn-sm" id="section-create">${icons.plus} Создать комнату</button>` : `<span class="badge badge-muted">${icons.lock} Создание комнат — для администратора</span>`}
    </div>

    <div class="grid grid-rooms" id="rooms-grid">
      ${rooms.map(roomCard).join('')}
      ${isAdmin ? `
        <button class="room-card room-card--new" id="new-room-card" type="button">
          <span class="plus">${icons.plus}</span>
          <h3>Создать новую комнату</h3>
          <span class="desc" style="color:var(--ink-500);font-size:13.5px">Соберите группу вокруг дисциплины и экзамена</span>
        </button>` : ''}
    </div>`;

  if (isAdmin) {
    $('#hero-create').addEventListener('click', openCreateRoom);
    $('#section-create').addEventListener('click', openCreateRoom);
    $('#new-room-card').addEventListener('click', openCreateRoom);
  } else {
    $('#banner-login').addEventListener('click', openAdminLogin);
  }
  $$('.room-card[data-room-id]').forEach((card) => {
    card.addEventListener('click', () => { location.hash = `#/room/${card.dataset.roomId}`; });
  });
}

function roomCard(r) {
  return `
    <a class="room-card" href="#/room/${r.id}" data-room-id="${r.id}">
      <div style="display:flex;justify-content:space-between;gap:10px;align-items:center">
        <span class="badge badge-subject">${esc(r.subject || 'Дисциплина')}</span>
        <span class="avatar" title="Владелец: ${esc(r.owner_name)}">${esc(initials(r.owner_name))}</span>
      </div>
      <h3>${esc(r.title)}</h3>
      <div class="desc">${esc(r.description || 'Без описания')}</div>
      <div class="room-card-footer">
        <div class="room-stats">
          <span class="room-stat">${icons.users} ${r.members_count}</span>
          <span class="room-stat">${icons.book} ${r.topics_count} ${plural(r.topics_count, 'тема', 'темы', 'тем')}</span>
          <span class="room-stat">${icons.doc} ${r.materials_count}</span>
        </div>
        <span>${esc(r.owner_name.replace(/\s*\(.*?\)/, ''))}</span>
      </div>
    </a>`;
}

function openCreateRoom() {
  if (!state.admin) { openAdminLogin(); return; }
  const form = document.createElement('form');
  form.innerHTML = `
    <div class="field">
      <label for="room-title">Название комнаты <span class="hint">(минимум 3 символа)</span></label>
      <input class="input" id="room-title" name="title" maxlength="160" placeholder="Например, Алгоритмы - Зачёт" required />
      <div class="field-error" data-error-for="title"></div>
    </div>
    <div class="field">
      <label for="room-subject">Дисциплина</label>
      <input class="input" id="room-subject" name="subject" maxlength="120" placeholder="Например, Информатика" />
    </div>
    <div class="field">
      <label for="room-desc">Описание</label>
      <textarea class="textarea" id="room-desc" name="description" maxlength="1000" placeholder="Чем занимается группа, к чему готовится"></textarea>
    </div>
    <div class="form-error" role="alert"></div>
    <div class="form-actions">
      <button type="button" class="btn btn-ghost" data-close>Отмена</button>
      <button type="submit" class="btn btn-primary">Создать комнату</button>
    </div>`;

  openModal({ title: 'Новая учебная комната', subtitle: 'Все 23 студента автоматически попадут в новую группу.', body: form });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errorBox = $('.form-error', form);
    errorBox.textContent = '';
    const title = $('#room-title', form).value.trim();
    if (title.length < 3) {
      $('[data-error-for="title"]', form).textContent = 'Название должно содержать минимум 3 символа.';
      return;
    }
    const btn = $('button[type="submit"]', form);
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span> Создаём…';
    const fd = new FormData();
    fd.append('title', title);
    fd.append('subject', $('#room-subject', form).value.trim());
    fd.append('description', $('#room-desc', form).value.trim());
    try {
      const room = await api.createRoom(fd);
      closeModal();
      toast('Комната создана', 'success');
      location.hash = `#/room/${room.id}`;
    } catch (err) {
      errorBox.innerHTML = `${icons.alert}<div>${esc(err.message)}</div>`;
      btn.disabled = false;
      btn.textContent = 'Создать комнату';
    }
  });
}

/* ============================== КОМНАТА ================================== */
async function renderRoom(roomId) {
  const room = await api.room(roomId, state.userId);
  state.room = room;
  renderNav('room');

  const [topics, progress, stats, members] = await Promise.all([
    api.topics(roomId, state.userId),
    api.progress(roomId, state.userId),
    api.stats(roomId, state.userId),
    api.members(roomId),
  ]);
  state.topics = topics;
  state.progress = progress;
  state.stats = stats;
  state.members = members;
  if (!topics.some((t) => t.id === state.activeTopicId)) state.activeTopicId = topics[0]?.id ?? null;
  state.commentsOpen.clear();
  state.commentsCache.clear();

  appEl.innerHTML = `
    <nav class="crumbs"><a href="#/">Комнаты</a><span>/</span><span>${esc(room.title)}</span></nav>
    <div class="page-head">
      <div>
        <h1 class="page-title">${esc(room.title)}</h1>
        <p class="page-sub">${esc(room.description || 'Описание пока не добавлено.')}</p>
      </div>
      <span class="badge ${room.can_moderate ? 'badge-success' : 'badge-muted'}">
        ${room.can_moderate ? icons.shield : icons.users}
        ${room.can_moderate ? 'Режим администратора' : 'Вы участник'}
      </span>
    </div>

    ${room.can_moderate ? '' : `
      <div class="admin-banner">${icons.lock}<span><strong>Вы вошли как участник.</strong> Подтверждение конспектов, удаление материалов и добавление тем доступны после входа администратора.</span><button class="btn btn-primary btn-sm" id="room-admin-login">${icons.key} Войти как администратор</button></div>`}

    <section class="stats-row" id="stats-row">${statsCards(stats)}</section>

    <div class="room-layout">
      <aside>
        <div class="card progress-card">
          <div class="progress-title"><span>Ваш прогресс</span><span class="pct" id="pct-personal">${progress.user_percent}%</span></div>
          <div class="bar"><span id="bar-personal" style="width:${progress.user_percent}%"></span></div>
          <div class="progress-meta" id="meta-personal">${progressLabel(progress)}</div>
        </div>
        <div class="card progress-card">
          <div class="progress-title"><span>Прогресс группы</span><span class="pct group" id="pct-group">${progress.group_percent}%</span></div>
          <div class="bar group"><span id="bar-group" style="width:${progress.group_percent}%"></span></div>
          <div class="progress-meta" id="meta-group">${groupLabel(progress)}</div>
        </div>
        <div class="card members-card" id="members-card">${membersCard(room, members)}</div>
        <div class="card topic-nav">
          <div class="topic-nav-head">
            <span>Темы дисциплины</span>
            ${room.can_moderate ? `<button class="btn btn-primary btn-sm" id="add-topic">${icons.plus} Добавить тему</button>` : ''}
          </div>
          <ul id="topic-nav"></ul>
        </div>
      </aside>

      <section id="topic-area"></section>
    </div>`;

  if (!room.can_moderate) {
    const b = $('#room-admin-login');
    if (b) b.addEventListener('click', openAdminLogin);
  }
  const addTopicBtn = $('#add-topic');
  if (addTopicBtn) addTopicBtn.addEventListener('click', () => openTopicModal(room));

  bindMembersCard();
  renderTopicNav();
  renderTopicArea();
}

function progressLabel(p) {
  if (!p || p.total_topics === 0) return 'В комнате ещё нет тем';
  return `Изучено ${p.user_completed} из ${p.total_topics} ${plural(p.total_topics, 'темы', 'тем', 'тем')}`;
}

function groupLabel(p) {
  if (!p || p.total_topics === 0) return 'В комнате ещё нет тем';
  return `Отмечено ${p.group_completed} из ${p.group_possible} возможных отметок`;
}

function statsCards(s) {
  return `
    <div class="stat-card"><span class="stat-icon">${icons.book}</span><div><div class="stat-value">${s.topics}</div><div class="stat-label">${plural(s.topics, 'Тема', 'Темы', 'Тем')}</div></div></div>
    <div class="stat-card"><span class="stat-icon">${icons.layers}</span><div><div class="stat-value">${s.materials}</div><div class="stat-label">${plural(s.materials, 'Конспект', 'Конспекта', 'Конспектов')}</div></div></div>
    <div class="stat-card"><span class="stat-icon">${icons.cards}</span><div><div class="stat-value">${s.flashcards}</div><div class="stat-label">${plural(s.flashcards, 'Карточка', 'Карточки', 'Карточек')}</div></div></div>
    <div class="stat-card"><span class="stat-icon green">${icons.chart}</span><div style="flex:1;min-width:0"><div class="stat-value">${s.group_percent}%</div><div class="stat-label">Прогресс группы</div><div class="bar group"><span style="width:${s.group_percent}%"></span></div></div></div>`;
}

function membersCard(room, members) {
  const isOpen = membersCard.isOpen !== false;
  return `
    <div class="members-head">
      <h3>${icons.users} Участники <span class="count">${members.length}</span></h3>
      <button type="button" class="members-toggle ${isOpen ? 'is-open' : ''}" id="members-toggle" aria-expanded="${isOpen}">${isOpen ? 'Свернуть' : 'Показать'} ${icons.chev}</button>
    </div>
    <ul class="members-list" id="members-list" ${isOpen ? '' : 'hidden'}>
      ${members.map((m) => `
        <li class="${m.id === state.userId ? 'is-me' : ''} ${m.role === 'moderator' ? 'is-admin' : ''}">
          <span class="avatar">${esc(initials(m.full_name))}</span>
          <span class="name" title="${esc(m.full_name)}">${esc(m.full_name)}${m.role === 'moderator' ? ' ★' : ''}</span>
          <span class="mini">${m.completed > 0 ? `${m.completed} ✔` : ''}</span>
        </li>`).join('')}
    </ul>
    <div class="invite-box">
      <div class="invite-code"><span>${esc(room.invite_code)}</span><span class="mini">код приглашения</span></div>
      <button type="button" class="btn btn-secondary btn-sm btn-block" id="copy-invite">${icons.copy} Скопировать код приглашения</button>
    </div>`;
}

function bindMembersCard() {
  const toggle = $('#members-toggle');
  const list = $('#members-list');
  if (toggle && list) {
    toggle.addEventListener('click', () => {
      const open = list.hidden;
      list.hidden = !open;
      membersCard.isOpen = open;
      toggle.classList.toggle('is-open', open);
      toggle.setAttribute('aria-expanded', String(open));
      toggle.innerHTML = `${open ? 'Свернуть' : 'Показать'} ${icons.chev}`;
    });
  }
  const copyBtn = $('#copy-invite');
  if (copyBtn) {
    copyBtn.addEventListener('click', async () => {
      const code = state.room?.invite_code || '';
      try {
        await navigator.clipboard.writeText(code);
        toast(`Код приглашения ${code} скопирован`, 'success', 2500);
        copyBtn.innerHTML = `${icons.check} Скопировано`;
        setTimeout(() => { copyBtn.innerHTML = `${icons.copy} Скопировать код приглашения`; }, 2000);
      } catch {
        toast(`Код приглашения: ${code}. Скопируйте его вручную.`, 'info', 6000);
      }
    });
  }
}

function renderTopicNav() {
  const ul = $('#topic-nav');
  if (!ul) return;
  if (!state.topics.length) {
    ul.innerHTML = `<li style="padding:10px;color:var(--ink-500);font-size:13px">Тем пока нет</li>`;
    return;
  }
  ul.innerHTML = state.topics
    .map((t, i) => `
      <li>
        <button type="button" class="${t.id === state.activeTopicId ? 'is-active' : ''} ${t.is_completed ? 'is-done' : ''}" data-topic-id="${t.id}">
          <span class="idx">${i + 1}</span>
          <span class="label" title="${esc(t.title)}">${esc(t.title)}</span>
          ${t.is_completed ? '<span class="dot" title="Тема изучена"></span>' : ''}
        </button>
      </li>`)
    .join('');
  $$('button[data-topic-id]', ul).forEach((b) => {
    b.addEventListener('click', () => {
      state.activeTopicId = Number(b.dataset.topicId);
      renderTopicNav();
      renderTopicArea();
    });
  });
}

function updateProgressUI(p) {
  state.progress = p;
  const personal = $('#pct-personal');
  if (!personal) return;
  personal.textContent = `${p.user_percent}%`;
  $('#bar-personal').style.width = `${p.user_percent}%`;
  $('#meta-personal').textContent = progressLabel(p);
  $('#pct-group').textContent = `${p.group_percent}%`;
  $('#bar-group').style.width = `${p.group_percent}%`;
  $('#meta-group').textContent = groupLabel(p);
}

function openTopicModal(room) {
  if (!state.admin) { openAdminLogin(); return; }
  const form = document.createElement('form');
  form.innerHTML = `
    <div class="field">
      <label for="topic-title">Название темы <span class="hint">(минимум 3 символа)</span></label>
      <input class="input" id="topic-title" maxlength="160" placeholder="Например, Транзакции и ACID" required />
      <div class="field-error" data-error-for="title"></div>
    </div>
    <div class="field">
      <label for="topic-desc">Описание</label>
      <textarea class="textarea" id="topic-desc" maxlength="1000" rows="3" placeholder="Что изучаем в этой теме"></textarea>
    </div>
    <div class="form-error" role="alert"></div>
    <div class="form-actions">
      <button type="button" class="btn btn-ghost" data-close>Отмена</button>
      <button type="submit" class="btn btn-primary">${icons.plus} Добавить тему</button>
    </div>`;
  openModal({ title: 'Новая тема', subtitle: `Комната: ${room.title}`, body: form });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errorBox = $('.form-error', form);
    errorBox.textContent = '';
    const title = $('#topic-title', form).value.trim();
    if (title.length < 3) {
      $('[data-error-for="title"]', form).textContent = 'Название должно содержать минимум 3 символа.';
      return;
    }
    const btn = $('button[type="submit"]', form);
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span> Добавляем…';
    const fd = new FormData();
    fd.append('title', title);
    fd.append('description', $('#topic-desc', form).value.trim());
    try {
      const topic = await api.createTopic(room.id, fd);
      closeModal();
      toast('Тема добавлена', 'success');
      state.topics = await api.topics(room.id, state.userId);
      state.activeTopicId = topic.id;
      const st = await api.stats(room.id, state.userId);
      state.stats = st;
      $('#stats-row').innerHTML = statsCards(st);
      renderTopicNav();
      renderTopicArea();
    } catch (err) {
      errorBox.innerHTML = `${icons.alert}<div>${esc(err.message)}</div>`;
      btn.disabled = false;
      btn.innerHTML = `${icons.plus} Добавить тему`;
    }
  });
}

async function renderTopicArea() {
  const area = $('#topic-area');
  if (!area) return;
  const topic = state.topics.find((t) => t.id === state.activeTopicId);
  if (!topic) {
    area.innerHTML = `
      <div class="card panel">
        <div class="empty">${icons.empty}<strong>В комнате пока нет тем</strong>${state.room?.can_moderate ? 'Добавьте первую тему кнопкой «Добавить тему».' : 'Темы добавляет администратор комнаты.'}</div>
      </div>`;
    return;
  }

  area.innerHTML = `
    <div class="card topic-header">
      <div>
        <h2>${esc(topic.title)}</h2>
        <p class="topic-desc">${esc(topic.description || 'Описание темы пока не добавлено.')}</p>
      </div>
      <label class="check-done ${topic.is_completed ? 'is-checked' : ''}" id="topic-done">
        <input type="checkbox" ${topic.is_completed ? 'checked' : ''} aria-label="Тема изучена" />
        <span class="box">${icons.check}</span>
        <span class="check-text">Тема изучена</span>
      </label>
    </div>

    <div class="card panel">
      <div class="panel-head">
        <h3>${icons.doc} Конспекты <span class="count" id="materials-count">0</span></h3>
        <button class="btn btn-primary btn-sm" id="add-material">${icons.plus} Добавить конспект</button>
      </div>
      <div class="toolbar">
        <div class="search-field">
          ${icons.search}
          <input class="input" id="search-input" type="search" placeholder="Поиск по заголовку или тексту" value="${esc(state.filters.q)}" />
        </div>
        <label class="check-pill"><input type="checkbox" id="verified-only" ${state.filters.verifiedOnly ? 'checked' : ''} /> Только проверенные</label>
        <select class="select" id="sort-select" aria-label="Сортировка">
          <option value="new" ${state.filters.sort === 'new' ? 'selected' : ''}>Сначала новые</option>
          <option value="title" ${state.filters.sort === 'title' ? 'selected' : ''}>По названию</option>
        </select>
      </div>
      <div class="panel-body">
        <div class="material-list" id="material-list"><div class="skeleton skeleton-line w-40"></div><div class="skeleton skeleton-card" style="height:90px"></div></div>
      </div>
    </div>

    <div class="card panel">
      <div class="panel-head">
        <h3><span style="display:inline-flex;color:var(--blue-600);transform:scale(.8)">${icons.cards}</span> Карточки самопроверки <span class="count" id="flash-count">0</span></h3>
      </div>
      <div class="panel-body">
        <div class="flash-wrap" id="flash-list"></div>
        <div class="flash-form">
          <form id="flash-form">
            <div class="form-row">
              <div class="field" style="margin-bottom:10px">
                <label for="flash-q">Вопрос</label>
                <input class="input" id="flash-q" maxlength="500" placeholder="Например, что такое 3НФ?" />
              </div>
              <div class="field" style="margin-bottom:10px">
                <label for="flash-a">Ответ</label>
                <input class="input" id="flash-a" maxlength="2000" placeholder="Краткий ответ" />
              </div>
            </div>
            <div class="form-error" role="alert"></div>
            <div class="form-actions">
              <button type="submit" class="btn btn-secondary btn-sm">${icons.plus} Добавить карточку</button>
            </div>
          </form>
        </div>
      </div>
    </div>`;

  const doneCheckbox = $('#topic-done input');
  doneCheckbox.addEventListener('change', async () => {
    const label = $('#topic-done');
    const next = doneCheckbox.checked;
    label.classList.add('is-busy');
    try {
      const p = await api.setProgress(topic.id, next);
      topic.is_completed = next ? 1 : 0;
      label.classList.toggle('is-checked', next);
      updateProgressUI(p);
      renderTopicNav();
      toast(next ? 'Тема отмечена как изученная' : 'Отметка снята', 'success', 2200);
    } catch (err) {
      doneCheckbox.checked = !next;
      toast(err.message, 'error');
    } finally {
      label.classList.remove('is-busy');
    }
  });

  let searchTimer;
  $('#search-input').addEventListener('input', (e) => {
    state.filters.q = e.target.value;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(loadMaterials, 220);
  });
  $('#verified-only').addEventListener('change', (e) => {
    state.filters.verifiedOnly = e.target.checked;
    loadMaterials();
  });
  $('#sort-select').addEventListener('change', (e) => {
    state.filters.sort = e.target.value;
    loadMaterials();
  });
  $('#add-material').addEventListener('click', () => openMaterialModal(topic));

  await Promise.all([loadMaterials(), loadFlashcards(topic)]);
}

/* ============================= КОНСПЕКТЫ ================================= */
async function loadMaterials() {
  const list = $('#material-list');
  if (!list) return;
  try {
    const materials = await api.materials(state.activeTopicId, { q: state.filters.q.trim() });
    state.materials = materials;
    const counter = $('#materials-count');
    if (counter) counter.textContent = materials.length;

    if (!materials.length) {
      const hasFilters = state.filters.q.trim() || state.filters.verifiedOnly;
      list.innerHTML = `
        <div class="empty">
          ${icons.empty}
          <strong>${hasFilters ? 'По вашему запросу материалы не найдены' : 'Конспектов пока нет'}</strong>
          ${hasFilters ? 'Попробуйте изменить ключевое слово или снять фильтр «Только проверенные».' : 'Добавьте первый конспект — им смогут пользоваться все участники комнаты.'}
        </div>`;
      return;
    }

    list.innerHTML = materials.map(materialCard).join('');
    $$('.link-more', list).forEach((btn) => {
      btn.addEventListener('click', () => {
        const text = btn.previousElementSibling;
        const collapsed = text.classList.toggle('is-collapsed');
        btn.textContent = collapsed ? 'Показать полностью' : 'Свернуть';
      });
    });
    $$('[data-verify]', list).forEach((btn) => {
      btn.addEventListener('click', () => verifyMaterial(Number(btn.dataset.verify), btn));
    });
    $$('[data-delete]', list).forEach((btn) => {
      btn.addEventListener('click', () => deleteMaterial(Number(btn.dataset.delete), btn));
    });
    $$('.comments-toggle', list).forEach((btn) => {
      btn.addEventListener('click', () => toggleComments(Number(btn.dataset.comments), btn));
    });
    // восстановить уже раскрытые блоки комментариев
    state.commentsOpen.forEach((id) => {
      if (materials.some((m) => m.id === id)) openComments(id, null, true);
    });
  } catch (err) {
    list.innerHTML = `<div class="form-error">${icons.alert}<div>${esc(err.message)}</div></div>`;
  }
}

function fileLabel(m) {
  if (!m.file_type) return null;
  if (m.file_type === 'pdf') return 'PDF';
  if (m.file_type === 'docx') return 'DOCX';
  return 'IMG';
}

function materialCard(m) {
  const label = fileLabel(m);
  const long = (m.content || '').length > 220;
  const isAdmin = Boolean(state.room?.can_moderate);
  return `
    <article class="material" data-material="${m.id}">
      <div class="material-icon ${label ? m.file_type : 'none'}" aria-hidden="true">${label || icons.doc}</div>
      <div class="material-body">
        <div class="material-title">
          <h4>${esc(m.title)}</h4>
          ${m.is_verified
            ? `<span class="badge badge-success">${icons.shield} Проверено</span>`
            : `<span class="badge badge-warning">${icons.clock} На проверке</span>`}
        </div>
        ${m.content ? `<div class="material-text ${long ? 'is-collapsed' : ''}">${esc(m.content)}</div>` : ''}
        ${long ? '<button type="button" class="link-more">Показать полностью</button>' : ''}
        <div class="material-meta">
          <span>${esc(m.author_name)}</span>
          <span>${formatDate(m.created_at)}</span>
          ${m.file_url
            ? `<a class="file-chip" href="${esc(m.file_url)}" target="_blank" rel="noopener">${icons.paperclip} ${esc((m.file_type || '').toUpperCase())} · ${formatBytes(m.file_size)}</a>`
            : ''}
        </div>
        <div class="comments" data-comments-for="${m.id}">
          <button type="button" class="comments-toggle ${state.commentsOpen.has(m.id) ? 'is-open' : ''}" data-comments="${m.id}" aria-expanded="${state.commentsOpen.has(m.id)}">
            ${icons.chat} Комментарии <span class="count">${m.comments_count}</span> ${icons.chev}
          </button>
          <div class="comments-body" hidden></div>
        </div>
      </div>
      <div class="material-side">
        ${isAdmin && !m.is_verified ? `<button class="btn btn-success btn-sm" data-verify="${m.id}">${icons.check} Подтвердить</button>` : ''}
        ${isAdmin ? `<button class="btn btn-danger btn-sm btn-icon-sm" data-delete="${m.id}" title="Удалить конспект" aria-label="Удалить конспект">${icons.trash}</button>` : ''}
      </div>
    </article>`;
}

async function verifyMaterial(id, btn) {
  btn.disabled = true;
  btn.innerHTML = '<span class="spinner"></span> Проверяем…';
  try {
    await api.verifyMaterial(id);
    toast('Конспект подтверждён', 'success', 2500);
    await loadMaterials();
  } catch (err) {
    toast(err.message, 'error');
    btn.disabled = false;
    btn.innerHTML = `${icons.check} Подтвердить`;
    if (err.status === 401) openAdminLogin();
  }
}

function deleteMaterial(id, btn) {
  const material = state.materials.find((m) => m.id === id);
  const form = document.createElement('div');
  form.innerHTML = `
    <p style="color:var(--ink-700);margin-bottom:18px">Удалить конспект «${esc(material?.title || '')}»? Действие необратимо, прикреплённый файл тоже будет удалён.</p>
    <div class="form-actions">
      <button type="button" class="btn btn-ghost" data-close>Отмена</button>
      <button type="button" class="btn btn-danger" id="confirm-delete">${icons.trash} Удалить</button>
    </div>`;
  openModal({ title: 'Удаление конспекта', body: form });
  $('#confirm-delete', form).addEventListener('click', async (e) => {
    const b = e.currentTarget;
    b.disabled = true;
    b.innerHTML = '<span class="spinner"></span> Удаляем…';
    try {
      await api.deleteMaterial(id);
      closeModal();
      toast('Конспект удалён', 'success', 2500);
      const [st, stats] = await Promise.all([api.topics(state.room.id, state.userId), api.stats(state.room.id, state.userId)]);
      state.topics = st;
      const row = $('#stats-row');
      if (row) row.innerHTML = statsCards(stats);
      await loadMaterials();
    } catch (err) {
      toast(err.message, 'error');
      b.disabled = false;
      b.innerHTML = `${icons.trash} Удалить`;
    }
  });
}

/* ------------------------------ Комментарии ------------------------------ */
function toggleComments(id, btn) {
  const container = $(`[data-comments-for="${id}"]`);
  if (!container) return;
  const body = $('.comments-body', container);
  if (body.hidden) {
    state.commentsOpen.add(id);
    openComments(id, btn);
  } else {
    state.commentsOpen.delete(id);
    body.hidden = true;
    btn.classList.remove('is-open');
    btn.setAttribute('aria-expanded', 'false');
  }
}

async function openComments(id, btn, quiet = false) {
  const container = $(`[data-comments-for="${id}"]`);
  if (!container) return;
  const body = $('.comments-body', container);
  body.hidden = false;
  const toggle = btn || $('.comments-toggle', container);
  if (toggle) {
    toggle.classList.add('is-open');
    toggle.setAttribute('aria-expanded', 'true');
  }
  if (!quiet) body.innerHTML = '<div class="comments-loading">Загружаем комментарии…</div>';
  let comments;
  try {
    comments = await api.comments(id);
  } catch (err) {
    body.innerHTML = `<div class="form-error">${icons.alert}<div>${esc(err.message)}</div></div>`;
    return;
  }
  state.commentsCache.set(id, comments);
  body.innerHTML = `
    <div class="comments-list">
      ${comments.length ? comments.map(commentItem).join('') : '<div class="comments-empty">Комментариев пока нет. Будьте первым!</div>'}
    </div>
    <form class="comment-form" data-comment-form="${id}">
      <textarea class="textarea" rows="2" maxlength="2000" placeholder="Оставьте комментарий от имени ${esc(currentUserName())}…" aria-label="Текст комментария"></textarea>
      <button type="submit" class="btn btn-primary btn-sm">${icons.send} Отправить</button>
    </form>`;
  $('.comments-toggle .count', container).textContent = comments.length;
  bindCommentForm(id, body);
}

function commentItem(c) {
  return `
    <div class="comment">
      <span class="avatar">${esc(initials(c.author_name))}</span>
      <div class="comment-main">
        <div class="comment-head">
          <strong>${esc(c.author_name)}</strong>
          ${c.author_role === 'moderator' ? '<span class="badge badge-success" style="padding:0 7px;font-size:11px">админ</span>' : ''}
          <span class="when">${formatDateTime(c.created_at)}</span>
        </div>
        <div class="comment-text">${esc(c.body)}</div>
      </div>
    </div>`;
}

function bindCommentForm(materialId, root) {
  const form = $(`[data-comment-form="${materialId}"]`, root);
  if (!form) return;
  const textarea = $('textarea', form);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const value = textarea.value.trim();
    if (!value) { textarea.focus(); return; }
    const btn = $('button[type="submit"]', form);
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span>';
    const fd = new FormData();
    fd.append('user_id', state.userId);
    fd.append('body', value);
    try {
      await api.addComment(materialId, fd);
      textarea.value = '';
      btn.disabled = false;
      btn.innerHTML = `${icons.send} Отправить`;
      const comments = await api.comments(materialId);
      state.commentsCache.set(materialId, comments);
      const container = $(`[data-comments-for="${materialId}"]`);
      $('.comments-list', container).innerHTML = comments.map(commentItem).join('');
      $('.comments-toggle .count', container).textContent = comments.length;
      toast('Комментарий добавлен', 'success', 2000);
    } catch (err) {
      toast(err.message, 'error');
      btn.disabled = false;
      btn.innerHTML = `${icons.send} Отправить`;
    }
  });
}

function currentUserName() {
  if (state.admin) return state.admin.user.full_name;
  return state.users.find((u) => u.id === state.userId)?.full_name || 'гостя';
}

/* --------------------------- Форма конспекта ----------------------------- */
function openMaterialModal(topic) {
  const form = document.createElement('form');
  form.innerHTML = `
    <div class="field">
      <label for="m-title">Заголовок <span class="hint">от 3 до 200 символов</span></label>
      <input class="input" id="m-title" name="title" maxlength="200" placeholder="Например, Конспект: первичные ключи" required />
      <div class="field-error" data-error-for="title"></div>
    </div>
    <div class="field">
      <label for="m-content">Текст заметки</label>
      <textarea class="textarea" id="m-content" name="content" maxlength="20000" rows="6" placeholder="Основные определения, примеры, выводы"></textarea>
    </div>
    <div class="field">
      <label>Прикрепление файла</label>
      <div class="file-drop" id="file-drop">
        <input type="file" id="m-file" accept=".pdf,.docx,.png,.jpg,.jpeg" />
        <span class="file-drop-icon">${icons.upload}</span>
        <div class="file-drop-text" id="file-text">
          <strong>Выберите файл</strong> или перетащите его сюда
          <span class="muted">Разрешены ${ALLOWED_LABEL}, до ${MAX_FILE_MB} МБ</span>
        </div>
        <button type="button" class="btn btn-ghost btn-sm file-clear" id="file-clear" hidden>Убрать</button>
      </div>
      <div class="field-error" data-error-for="file"></div>
    </div>
    <div class="form-error" role="alert"></div>
    <div class="form-actions">
      <button type="button" class="btn btn-ghost" data-close>Отмена</button>
      <button type="submit" class="btn btn-primary">${icons.upload} Загрузить конспект</button>
    </div>`;

  openModal({
    title: 'Новый конспект',
    subtitle: `Тема: ${topic.title}. Конспект попадёт на проверку администратору.`,
    body: form,
  });

  const fileInput = $('#m-file', form);
  const fileText = $('#file-text', form);
  const fileDrop = $('#file-drop', form);
  const clearBtn = $('#file-clear', form);
  const fileError = $('[data-error-for="file"]', form);

  const resetFileUI = () => {
    fileText.innerHTML = `<strong>Выберите файл</strong> или перетащите его сюда<span class="muted">Разрешены ${ALLOWED_LABEL}, до ${MAX_FILE_MB} МБ</span>`;
    clearBtn.hidden = true;
    fileDrop.classList.remove('is-invalid');
    fileError.textContent = '';
  };

  const showFile = (file) => {
    if (!file) { resetFileUI(); return; }
    const check = validateFileClient(file);
    if (!check.ok) {
      fileInput.value = '';
      resetFileUI();
      fileError.textContent = check.message;
      fileDrop.classList.add('is-invalid');
      return;
    }
    fileDrop.classList.remove('is-invalid');
    fileError.textContent = '';
    fileText.innerHTML = `<strong>${esc(file.name)}</strong><span class="muted">${formatBytes(file.size)} · ${check.ext.toUpperCase()}</span>`;
    clearBtn.hidden = false;
  };

  fileInput.addEventListener('change', () => showFile(fileInput.files[0]));
  clearBtn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    fileInput.value = '';
    resetFileUI();
  });
  fileDrop.addEventListener('dragover', (e) => { e.preventDefault(); fileDrop.classList.add('is-drag'); });
  fileDrop.addEventListener('dragleave', () => fileDrop.classList.remove('is-drag'));
  fileDrop.addEventListener('drop', (e) => {
    e.preventDefault();
    fileDrop.classList.remove('is-drag');
    if (e.dataTransfer.files.length) {
      fileInput.files = e.dataTransfer.files;
      showFile(e.dataTransfer.files[0]);
    }
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errorBox = $('.form-error', form);
    errorBox.textContent = '';
    $('[data-error-for="title"]', form).textContent = '';
    $('#m-title', form).classList.remove('is-invalid');

    const title = $('#m-title', form).value.trim();
    if (title.length < 3) {
      $('[data-error-for="title"]', form).textContent = 'Заголовок должен содержать от 3 до 200 символов.';
      $('#m-title', form).classList.add('is-invalid');
      return;
    }
    const file = fileInput.files[0];
    if (file) {
      const check = validateFileClient(file);
      if (!check.ok) {
        fileError.textContent = check.message;
        fileDrop.classList.add('is-invalid');
        return;
      }
    }

    const btn = $('button[type="submit"]', form);
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span> Загружаем…';

    const fd = new FormData();
    fd.append('author_id', state.userId);
    fd.append('title', title);
    fd.append('content', $('#m-content', form).value.trim());
    if (file) fd.append('file', file);

    try {
      await request(`/api/topics/${topic.id}/materials`, { method: 'POST', body: fd });
      closeModal();
      toast('Конспект добавлен и отправлен на проверку', 'success');
      await loadMaterials();
      const stats = await api.stats(state.room.id, state.userId);
      const row = $('#stats-row');
      if (row) row.innerHTML = statsCards(stats);
    } catch (err) {
      errorBox.innerHTML = `${icons.alert}<div>${esc(err.message)}</div>`;
      btn.disabled = false;
      btn.innerHTML = `${icons.upload} Загрузить конспект`;
    }
  });
}

/* ============================== КАРТОЧКИ ================================= */
async function loadFlashcards(topic) {
  const list = $('#flash-list');
  if (!list) return;
  try {
    const cards = await api.flashcards(topic.id);
    const counter = $('#flash-count');
    if (counter) counter.textContent = cards.length;

    if (!cards.length) {
      list.innerHTML = `<div class="empty" style="grid-column:1/-1">${icons.cards}<strong>Карточек пока нет</strong>Добавьте первую карточку «вопрос — ответ» для самопроверки.</div>`;
      return;
    }
    list.innerHTML = cards.map((c, i) => `
      <div class="flashcard" role="button" tabindex="0" aria-label="Карточка ${i + 1}. Нажмите, чтобы перевернуть">
        <div class="flash-inner">
          <div class="flash-face flash-front">
            <span class="flash-label">Вопрос</span>
            <div class="flash-text">${esc(c.question)}</div>
            <div class="flash-hint">${icons.flip} Нажмите, чтобы увидеть ответ</div>
          </div>
          <div class="flash-face flash-back">
            <span class="flash-label">Ответ</span>
            <div class="flash-text">${esc(c.answer)}</div>
            <div class="flash-hint">${icons.flip} Нажмите, чтобы вернуться</div>
          </div>
        </div>
      </div>`).join('');

    $$('.flashcard', list).forEach((card) => {
      const flip = () => card.classList.toggle('is-flipped');
      card.addEventListener('click', flip);
      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); flip(); }
      });
    });
  } catch (err) {
    list.innerHTML = `<div class="form-error">${icons.alert}<div>${esc(err.message)}</div></div>`;
  }
}

document.addEventListener('submit', async (e) => {
  const form = e.target.closest('#flash-form');
  if (!form) return;
  e.preventDefault();
  const errorBox = $('.form-error', form);
  errorBox.textContent = '';
  const question = $('#flash-q', form).value.trim();
  const answer = $('#flash-a', form).value.trim();
  if (question.length < 3) { errorBox.textContent = 'Вопрос должен содержать минимум 3 символа.'; return; }
  if (!answer) { errorBox.textContent = 'Ответ не может быть пустым.'; return; }

  const btn = $('button[type="submit"]', form);
  btn.disabled = true;
  const fd = new FormData();
  fd.append('user_id', state.userId);
  fd.append('question', question);
  fd.append('answer', answer);
  try {
    await api.createFlashcard(state.activeTopicId, fd);
    $('#flash-q', form).value = '';
    $('#flash-a', form).value = '';
    toast('Карточка добавлена', 'success', 2200);
    const topic = state.topics.find((t) => t.id === state.activeTopicId);
    if (topic) await loadFlashcards(topic);
  } catch (err) {
    errorBox.textContent = err.message;
  } finally {
    btn.disabled = false;
  }
});

/* ============================== ЗАПУСК =================================== */
async function bootstrap() {
  applyTheme(currentTheme());
  themeToggle.addEventListener('click', () => {
    applyTheme(currentTheme() === 'dark' ? 'light' : 'dark');
  });
  adminLoginBtn.addEventListener('click', openAdminLogin);
  adminLogoutBtn.addEventListener('click', logoutAdmin);
  syncAuthUI();

  try {
    const users = await api.users();
    state.users = users;
    userSelect.innerHTML = users
      .map((u) => `<option value="${u.id}">${esc(u.full_name)}</option>`)
      .join('');
    const saved = Number(localStorage.getItem('st_user_id'));
    const initial = users.find((u) => u.id === saved) || users[0];
    state.userId = initial?.id ?? null;
    userSelect.value = String(state.userId);

    userSelect.addEventListener('change', () => {
      state.userId = Number(userSelect.value);
      try { localStorage.setItem('st_user_id', state.userId); } catch { /* приватный режим */ }
      route();
    });

    await route();
  } catch (err) {
    appEl.innerHTML = `<div class="empty"><strong>Сервер недоступен</strong>${esc(err.message)}</div>`;
  }
}

window.addEventListener('hashchange', route);
bootstrap();
