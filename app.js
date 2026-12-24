let uid = 1, token = '', rid = null, tid = null;

const el = id => document.getElementById(id);

function toast(msg, err = false) {
  const d = document.createElement('div');
  d.className = `toast ${err ? 'is-error' : 'is-success'}`;
  d.textContent = msg;
  el('toast-root').appendChild(d);
  setTimeout(() => d.remove(), 3000);
}

async function api(url, opts = {}) {
  opts.headers = token ? { 'X-Admin-Token': token } : {};
  const res = await fetch(url, opts);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    toast(data.detail || 'Ошибка запроса', true);
    throw new Error(data.detail);
  }
  return data;
}

function syncAdmin() {
  el('admin-badge').hidden = !token;
  el('admin-badge').textContent = 'Юлин Николай · админ';
  el('admin-login-btn').hidden = !!token;
  el('admin-logout-btn').hidden = !token;
}

async function init() {
  const users = await api('/api/users');
  el('user-select').innerHTML = users.map(u => `<option value="${u.id}">${u.full_name}</option>`).join('');
  uid = users[0].id;
  el('user-select').onchange = e => { uid = +e.target.value; rid ? openRoom(rid) : loadRooms(); };

  el('theme-toggle').textContent = 'Тема';
  el('theme-toggle').onclick = () => {
    const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = t;
  };

  el('admin-login-btn').onclick = async () => {
    const pass = prompt('Пароль администратора:');
    if (!pass) return;
    const fd = new FormData();
    fd.append('email', 'kolapro999@gmail.com');
    fd.append('password', pass);
    const res = await api('/api/auth/admin', { method: 'POST', body: fd });
    token = res.token;
    syncAdmin();
    toast('Вход выполнен');
    rid ? openRoom(rid) : loadRooms();
  };

  el('admin-logout-btn').onclick = () => {
    token = '';
    syncAdmin();
    rid ? openRoom(rid) : loadRooms();
  };

  syncAdmin();
  loadRooms();
}

async function loadRooms() {
  rid = null;
  const rooms = await api('/api/rooms');
  el('topnav').innerHTML = `<a href="#" class="is-active" onclick="loadRooms();return false">Комнаты</a>`;
  el('app').innerHTML = `
    <div class="section-head">
      <h2>Учебные комнаты</h2>
      ${token ? `<button class="btn btn-primary btn-sm" onclick="addRoom()">+ Создать комнату</button>` : ''}
    </div>
    <div class="grid grid-rooms">
      ${rooms.map(r => `
        <div class="room-card" onclick="openRoom(${r.id})">
          <span class="badge badge-subject">${r.subject || 'Дисциплина'}</span>
          <h3>${r.title}</h3>
          <div class="desc">${r.description || ''}</div>
          <div class="room-card-footer">
            <span>Участников: ${r.members_count}</span>
            <span>Тем: ${r.topics_count}</span>
          </div>
        </div>`).join('')}
    </div>`;
}

async function addRoom() {
  const title = prompt('Название комнаты:');
  if (!title) return;
  const fd = new FormData();
  fd.append('title', title);
  fd.append('subject', prompt('Дисциплина:') || '');
  fd.append('description', prompt('Описание:') || '');
  await api('/api/rooms', { method: 'POST', body: fd });
  toast('Комната создана');
  loadRooms();
}

async function openRoom(id) {
  rid = id;
  const q = el('q-in')?.value || '';
  const ver = el('ver-in')?.checked || false;
  const sort = el('sort-in')?.value || 'new';

  const [room, topics, stats, prog] = await Promise.all([
    api(`/api/rooms/${id}?user_id=${uid}`),
    api(`/api/rooms/${id}/topics?user_id=${uid}`),
    api(`/api/rooms/${id}/stats?user_id=${uid}`),
    api(`/api/rooms/${id}/progress?user_id=${uid}`)
  ]);

  if (!tid || !topics.some(t => t.id === tid)) tid = topics[0]?.id || null;
  const cur = topics.find(t => t.id === tid);
  const mats = tid ? await api(`/api/topics/${tid}/materials?q=${encodeURIComponent(q)}&verified_only=${ver}&sort=${sort}`) : [];
  const cards = tid ? await api(`/api/topics/${tid}/flashcards`) : [];

  el('topnav').innerHTML = `<a href="#" onclick="loadRooms();return false">Комнаты</a><a href="#" class="is-active" onclick="return false">${room.title}</a>`;
  el('app').innerHTML = `
    <div class="page-head">
      <div><h1 class="page-title">${room.title}</h1><p class="page-sub">${room.description}</p></div>
      <span class="badge ${room.can_moderate ? 'badge-success' : 'badge-muted'}">${room.can_moderate ? 'Администратор' : 'Участник'}</span>
    </div>
    <div class="stats-row">
      <div class="stat-card"><div><div class="stat-value">${stats.topics}</div><div class="stat-label">Тем</div></div></div>
      <div class="stat-card"><div><div class="stat-value">${stats.materials}</div><div class="stat-label">Конспектов</div></div></div>
      <div class="stat-card"><div><div class="stat-value">${stats.flashcards}</div><div class="stat-label">Карточек</div></div></div>
      <div class="stat-card"><div><div class="stat-value">${prog.group_percent}%</div><div class="stat-label">Прогресс группы</div></div></div>
    </div>
    <div class="room-layout">
      <aside>
        <div class="card progress-card">
          <div class="progress-title"><span>Ваш прогресс</span><span class="pct">${prog.user_percent}%</span></div>
          <div class="bar"><span style="width:${prog.user_percent}%"></span></div>
        </div>
        <div class="card members-card">
          <div class="invite-code"><span>${room.invite_code}</span><span>код</span></div>
          <button class="btn btn-secondary btn-sm btn-block" onclick="navigator.clipboard.writeText('${room.invite_code}');toast('Код скопирован')">Скопировать код</button>
        </div>
        <div class="card topic-nav">
          <div class="topic-nav-head"><span>Темы</span>${room.can_moderate ? `<button class="btn btn-primary btn-sm" onclick="addTopic()">+ Тема</button>` : ''}</div>
          <ul>${topics.map((t, i) => `<li><button class="${t.id === tid ? 'is-active' : ''} ${t.is_completed ? 'is-done' : ''}" onclick="tid=${t.id};openRoom(${id})"><span class="idx">${i + 1}</span><span class="label">${t.title}</span></button></li>`).join('')}</ul>
        </div>
      </aside>
      <section>
        ${cur ? `
          <div class="card topic-header">
            <div><h2>${cur.title}</h2><p class="topic-desc">${cur.description}</p></div>
            <button class="btn ${cur.is_completed ? 'btn-success' : 'btn-secondary'}" onclick="togDone(${cur.id}, ${!cur.is_completed})">${cur.is_completed ? '✓ Изучено' : 'Отметить изученной'}</button>
          </div>
          <div class="card panel">
            <div class="panel-head"><h3>Конспекты (${mats.length})</h3></div>
            <div class="toolbar">
              <input class="input" id="q-in" placeholder="Поиск..." value="${q}" onchange="openRoom(${id})">
              <label class="check-pill"><input type="checkbox" id="ver-in" ${ver ? 'checked' : ''} onchange="openRoom(${id})"> Проверенные</label>
              <select class="select" id="sort-in" onchange="openRoom(${id})"><option value="new" ${sort === 'new' ? 'selected' : ''}>Новые</option><option value="title" ${sort === 'title' ? 'selected' : ''}>По названию</option></select>
            </div>
            <div class="panel-body">
              <form onsubmit="addMat(event)" style="margin-bottom:14px">
                <input class="input" id="m-title" placeholder="Заголовок (3-200 символов)" style="margin-bottom:8px" required>
                <textarea class="textarea" id="m-text" rows="2" placeholder="Текст заметки" style="margin-bottom:8px"></textarea>
                <div style="display:flex;gap:8px;justify-content:space-between"><input type="file" id="m-file"><button class="btn btn-primary btn-sm">+ Добавить</button></div>
              </form>
              <div class="material-list">${mats.map(m => `
                <div class="material">
                  <div class="material-icon">${(m.file_type || 'TXT').toUpperCase()}</div>
                  <div class="material-body">
                    <div class="material-title"><h4>${m.title}</h4><span class="badge ${m.is_verified ? 'badge-success' : 'badge-warning'}">${m.is_verified ? 'Проверено' : 'На проверке'}</span></div>
                    <div class="material-text">${m.content}</div>
                    <div class="material-meta"><span>${m.author_name}</span>${m.file_url ? `<a href="${m.file_url}" target="_blank">Файл</a>` : ''}</div>
                  </div>
                  <div class="material-side">
                    ${room.can_moderate && !m.is_verified ? `<button class="btn btn-success btn-sm" onclick="verMat(${m.id})">✓</button>` : ''}
                    ${room.can_moderate ? `<button class="btn btn-danger btn-sm" onclick="delMat(${m.id})">✕</button>` : ''}
                  </div>
                </div>`).join('') || '<div class="empty">Нет материалов</div>'}</div>
            </div>
          </div>
          <div class="card panel">
            <div class="panel-head"><h3>Карточки (${cards.length})</h3></div>
            <div class="panel-body">
              <div class="flash-wrap">${cards.map(c => `<div class="flashcard" onclick="this.classList.toggle('is-flipped')"><div class="flash-inner"><div class="flash-face flash-front"><span class="flash-label">Вопрос</span><div>${c.question}</div></div><div class="flash-face flash-back"><span class="flash-label">Ответ</span><div>${c.answer}</div></div></div></div>`).join('')}</div>
              <form class="flash-form" onsubmit="addCard(event)">
                <div class="form-row"><input class="input" id="c-q" placeholder="Вопрос" required><input class="input" id="c-a" placeholder="Ответ" required></div>
                <button class="btn btn-secondary btn-sm" style="margin-top:8px">+ Карточка</button>
              </form>
            </div>
          </div>` : '<div class="card panel"><div class="empty">Нет тем</div></div>'}
      </section>
    </div>`;
}

async function addTopic() {
  const title = prompt('Название темы:');
  if (!title) return;
  const fd = new FormData();
  fd.append('title', title);
  fd.append('description', prompt('Описание:') || '');
  await api(`/api/rooms/${rid}/topics`, { method: 'POST', body: fd });
  openRoom(rid);
}

async function togDone(id, done) {
  const fd = new FormData();
  fd.append('user_id', uid);
  fd.append('is_completed', done);
  await api(`/api/topics/${id}/progress`, { method: 'POST', body: fd });
  openRoom(rid);
}

async function addMat(e) {
  e.preventDefault();
  const file = el('m-file').files[0];
  if (file && file.size > 26214400) return toast('Файл больше 25 МБ', true);
  const fd = new FormData();
  fd.append('author_id', uid);
  fd.append('title', el('m-title').value);
  fd.append('content', el('m-text').value);
  if (file) fd.append('file', file);
  await api(`/api/topics/${tid}/materials`, { method: 'POST', body: fd });
  toast('Конспект добавлен');
  openRoom(rid);
}

async function verMat(id) { await api(`/api/materials/${id}/verify`, { method: 'POST' }); openRoom(rid); }
async function delMat(id) { await api(`/api/materials/${id}`, { method: 'DELETE' }); openRoom(rid); }

async function addCard(e) {
  e.preventDefault();
  const fd = new FormData();
  fd.append('user_id', uid);
  fd.append('question', el('c-q').value);
  fd.append('answer', el('c-a').value);
  await api(`/api/topics/${tid}/flashcards`, { method: 'POST', body: fd });
  openRoom(rid);
}

init();
