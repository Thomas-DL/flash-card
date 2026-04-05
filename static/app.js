'use strict';

// ── API ───────────────────────────────────────────────────────────────────
const API = {
  async _req(method, url, body) {
    const opts = { method, headers: {} };
    if (body !== undefined) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    const r = await fetch(url, opts);
    if (!r.ok) throw new Error(`${r.status} ${r.statusText}`);
    return r.json();
  },
  get:  (url)       => API._req('GET',    url),
  post: (url, data) => API._req('POST',   url, data),
  put:  (url, data) => API._req('PUT',    url, data),
  del:  (url)       => API._req('DELETE', url),
};

// ── state ─────────────────────────────────────────────────────────────────
const S = {
  view:         'home',   // 'home' | 'category' | 'session'
  categories:   [],
  currentCatId: null,
  currentCards: [],
  session:      null,     // { catId, mode, cards, index, revealed, results, done }
};

// ── utils ─────────────────────────────────────────────────────────────────
function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function scoreColor(score) {
  if (score === null || score === undefined) return 'gray';
  if (score >= 80) return 'green';
  if (score >= 60) return 'yellow';
  if (score >= 40) return 'orange';
  return 'red';
}

function dot(color) {
  return `<span class="color-dot ${color}"></span>`;
}

// Works for both card objects (score) and category objects (avg_score)
function badge(obj) {
  const val = obj.score ?? obj.avg_score;
  const color = obj.color ?? 'gray';
  const txt = val !== null && val !== undefined ? `${val}%` : '—';
  return `<span class="score-badge ${color}">${txt}</span>`;
}

function iconEdit() {
  return `<svg width="13" height="13" viewBox="0 0 20 20" fill="currentColor"><path d="M13.586 3.586a2 2 0 112.828 2.828l-.793.793-2.828-2.828.793-.793zM11.379 5.793L3 14.172V17h2.828l8.38-8.379-2.83-2.828z"/></svg>`;
}
function iconTrash() {
  return `<svg width="13" height="13" viewBox="0 0 20 20" fill="currentColor"><path fill-rule="evenodd" d="M9 2a1 1 0 00-.894.553L7.382 4H4a1 1 0 000 2v10a2 2 0 002 2h8a2 2 0 002-2V6a1 1 0 100-2h-3.382l-.724-1.447A1 1 0 0011 2H9zM7 8a1 1 0 012 0v6a1 1 0 11-2 0V8zm5-1a1 1 0 00-1 1v6a1 1 0 102 0V8a1 1 0 00-1-1z" clip-rule="evenodd"/></svg>`;
}

// ── toast ─────────────────────────────────────────────────────────────────
let _toastTimer;
function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(_toastTimer);
  _toastTimer = setTimeout(() => el.classList.add('hidden'), 2600);
}

// ── modal ─────────────────────────────────────────────────────────────────
function openModal(html) {
  document.getElementById('modal-body').innerHTML = html;
  document.getElementById('modal-overlay').classList.remove('hidden');
}
function closeModal() {
  document.getElementById('modal-overlay').classList.add('hidden');
}

// ── sidebar ───────────────────────────────────────────────────────────────
function renderSidebar() {
  const el = document.getElementById('sidebar-categories');
  document.querySelectorAll('.nav-item[data-action="home"]').forEach(b =>
    b.classList.toggle('active', S.view === 'home')
  );

  if (!S.categories.length) {
    el.innerHTML = '<div style="padding:8px 12px;font-size:12px;color:var(--muted)">Aucune catégorie</div>';
    return;
  }
  el.innerHTML = S.categories.map(c => `
    <div class="sidebar-cat-item ${S.currentCatId === c.id ? 'active' : ''}"
         data-action="goto-category" data-id="${c.id}">
      ${dot(c.color)}
      <span class="cat-name">${esc(c.name)}</span>
    </div>
  `).join('');
}

async function loadCategories() {
  S.categories = await API.get('/api/categories');
  renderSidebar();
}

// ── view: home ────────────────────────────────────────────────────────────
async function renderHome() {
  S.view = 'home';
  S.currentCatId = null;
  S.session = null;
  await loadCategories();

  const cats = S.categories;
  let html = `
    <div class="page-header">
      <div>
        <div class="page-title">Mes catégories</div>
        <div class="page-subtitle">${cats.length} catégorie${cats.length !== 1 ? 's' : ''}</div>
      </div>
      <div class="page-actions">
        <button class="btn btn-primary" data-action="new-category">+ Nouvelle catégorie</button>
      </div>
    </div>`;

  if (!cats.length) {
    html += `
      <div class="empty-state">
        <div class="empty-icon">🃏</div>
        <h3>Aucune catégorie</h3>
        <p>Créez votre première catégorie pour commencer.</p>
        <button class="btn btn-primary" data-action="new-category">Créer une catégorie</button>
      </div>`;
  } else {
    html += `<div class="categories-grid">` + cats.map(c => `
      <div class="category-card" data-action="goto-category" data-id="${c.id}">
        <div class="category-card-header">
          <div class="category-card-name">${esc(c.name)}</div>
          ${badge(c)}
        </div>
        <div class="category-card-desc">${esc(c.description)}</div>
        <div class="category-card-footer">
          <span class="category-card-count">${c.card_count} carte${c.card_count !== 1 ? 's' : ''}</span>
          <div class="category-card-actions" onclick="event.stopPropagation()">
            <button class="btn-icon" data-action="edit-category" data-id="${c.id}" title="Modifier">${iconEdit()}</button>
            <button class="btn-icon danger" data-action="delete-category" data-id="${c.id}" title="Supprimer">${iconTrash()}</button>
          </div>
        </div>
      </div>`).join('') + `</div>`;
  }

  document.getElementById('content').innerHTML = html;
}

// ── view: category detail ─────────────────────────────────────────────────
async function renderCategory(catId) {
  S.view = 'category';
  S.currentCatId = catId;
  S.session = null;
  await loadCategories();

  const cat = S.categories.find(c => c.id === catId);
  if (!cat) { renderHome(); return; }

  const cards = await API.get(`/api/flashcards?category_id=${catId}`);
  S.currentCards = cards;

  const revCount = cards.filter(c => ['red', 'orange', 'gray'].includes(c.color)).length;

  let html = `
    <div class="breadcrumb">
      <button data-action="home">Accueil</button>
      <span class="breadcrumb-sep">›</span>
      <span>${esc(cat.name)}</span>
    </div>
    <div class="page-header">
      <div>
        <div class="page-title" style="display:flex;align-items:center;gap:12px;flex-wrap:wrap">
          ${esc(cat.name)} ${badge(cat)}
        </div>
        ${cat.description ? `<div class="page-subtitle">${esc(cat.description)}</div>` : ''}
      </div>
      <div class="page-actions">
        ${cards.length ? `<button class="btn btn-secondary" data-action="start-session" data-mode="test" data-cat-id="${catId}">▶ Tester (${cards.length})</button>` : ''}
        ${revCount ? `<button class="btn btn-secondary" style="color:var(--c-orange);border-color:var(--c-orange)" data-action="start-session" data-mode="revision" data-cat-id="${catId}">⚡ Réviser (${revCount})</button>` : ''}
      </div>
    </div>`;

  if (cards.length) {
    const tested  = cards.filter(c => c.total_answers > 0).length;
    const mastered = cards.filter(c => c.color === 'green').length;
    const toRev   = cards.filter(c => ['red','orange','gray'].includes(c.color)).length;

    html += `<div class="cat-stats-bar">
      <div class="stat-item">
        <div class="stat-value">${cards.length}</div>
        <div class="stat-label">Cartes</div>
      </div>
      <div class="stat-item">
        <div class="stat-value">${tested}</div>
        <div class="stat-label">Testées</div>
      </div>
      <div class="stat-item">
        <div class="stat-value" style="color:var(--c-green)">${mastered}</div>
        <div class="stat-label">Maîtrisées</div>
      </div>
      <div class="stat-item">
        <div class="stat-value" style="color:var(--c-orange)">${toRev}</div>
        <div class="stat-label">À réviser</div>
      </div>
      ${cat.avg_score !== null && cat.avg_score !== undefined ? `
      <div class="stat-item">
        <div class="stat-value" style="color:var(--c-${cat.color})">${cat.avg_score}%</div>
        <div class="stat-label">Score moyen</div>
      </div>` : ''}
    </div>`;
  }

  html += `
    <div class="page-header" style="margin-bottom:12px">
      <div style="font-size:16px;font-weight:600">Cartes (${cards.length})</div>
      <button class="btn btn-primary" data-action="new-flashcard" data-cat-id="${catId}">+ Nouvelle carte</button>
    </div>`;

  if (!cards.length) {
    html += `
      <div class="empty-state">
        <div class="empty-icon">📝</div>
        <h3>Aucune carte</h3>
        <p>Ajoutez des cartes pour tester vos connaissances.</p>
        <button class="btn btn-primary" data-action="new-flashcard" data-cat-id="${catId}">Ajouter une carte</button>
      </div>`;
  } else {
    html += `<div class="cards-list">` + cards.map(c => `
      <div class="flashcard-item">
        <div class="flashcard-color-bar ${c.color}"></div>
        <div class="flashcard-content">
          <div class="flashcard-front">${esc(c.front)}</div>
          <div class="flashcard-back">${esc(c.back)}</div>
        </div>
        <div>${badge(c)}</div>
        <div class="flashcard-actions">
          <button class="btn-icon" data-action="edit-flashcard" data-id="${c.id}">${iconEdit()}</button>
          <button class="btn-icon danger" data-action="delete-flashcard" data-id="${c.id}">${iconTrash()}</button>
        </div>
      </div>`).join('') + `</div>`;
  }

  document.getElementById('content').innerHTML = html;
}

// ── session ───────────────────────────────────────────────────────────────
async function startSession(catId, mode) {
  const url = mode === 'revision'
    ? `/api/categories/${catId}/revision`
    : `/api/flashcards?category_id=${catId}`;
  const cards = await API.get(url);

  if (!cards.length) {
    toast(mode === 'revision'
      ? 'Bravo ! Toutes vos cartes sont maîtrisées. 🎉'
      : 'Cette catégorie ne contient aucune carte.');
    return;
  }

  S.session = {
    catId, mode,
    cards: shuffle(cards),
    index: 0,
    revealed: false,
    results: [],
    done: false,
  };
  S.view = 'session';
  renderSession();
}

function renderSession() {
  const s = S.session;
  if (s.done) { renderResults(); return; }

  const card  = s.cards[s.index];
  const total = s.cards.length;
  const pct   = Math.round((s.index / total) * 100);
  const label = s.mode === 'revision' ? 'Mode Révision ⚡' : 'Mode Test ▶';

  document.getElementById('content').innerHTML = `
    <div class="session-wrap">
      <div class="session-topbar">
        <button class="btn btn-secondary" data-action="exit-session">✕ Quitter</button>
        <span class="session-counter">Carte ${s.index + 1} / ${total}</span>
        <span class="session-label">${label}</span>
      </div>

      <div class="progress-track">
        <div class="progress-fill" style="width:${pct}%"></div>
      </div>

      <div class="flip-wrap" data-action="reveal-card">
        <div class="flip-inner ${s.revealed ? 'flipped' : ''}" id="flip-inner">
          <div class="flip-face flip-front">
            <div class="card-side-label">Question</div>
            <div class="card-body-text">${esc(card.front)}</div>
            ${!s.revealed ? `<div class="flip-hint">Cliquez pour révéler la réponse</div>` : ''}
          </div>
          <div class="flip-face flip-back">
            <div class="card-side-label">Réponse</div>
            <div class="card-body-text">${esc(card.back)}</div>
          </div>
        </div>
      </div>

      ${!s.revealed ? `
        <div class="session-cta">
          <button class="btn-reveal" data-action="reveal-card">Révéler la réponse</button>
        </div>
      ` : `
        <div class="answer-prompt">Aviez-vous la bonne réponse ?</div>
        <div class="answer-btns">
          <button class="btn-answer btn-wrong"  data-action="answer" data-correct="false">✗ &nbsp;Non</button>
          <button class="btn-answer btn-correct" data-action="answer" data-correct="true">✓ &nbsp;Oui</button>
        </div>
      `}
    </div>`;
}

function renderResults() {
  const s       = S.session;
  const total   = s.results.length;
  const correct = s.results.filter(r => r.correct).length;
  const wrong   = total - correct;
  const score   = total ? Math.round(correct / total * 100) : 0;
  const color   = scoreColor(total ? score : null);

  const msg = {
    green:  'Excellent travail ! 🎉',
    yellow: 'Bien joué, continuez ! 👍',
    orange: "Encore un peu d'effort ! 💪",
    red:    'Il faut réviser davantage ! 📚',
    gray:   'Session terminée.',
  }[color];

  document.getElementById('content').innerHTML = `
    <div class="results-wrap">
      <div class="results-title">${s.mode === 'revision' ? 'Révision terminée' : 'Session terminée'}</div>
      <div class="results-big-score ${color}">${score}%</div>
      <div class="results-msg">${msg}</div>
      <div class="results-breakdown">
        <div>
          <div class="res-stat-val ok">${correct}</div>
          <div class="res-stat-lbl">Correctes</div>
        </div>
        <div>
          <div class="res-stat-val nok">${wrong}</div>
          <div class="res-stat-lbl">Incorrectes</div>
        </div>
        <div>
          <div class="res-stat-val">${total}</div>
          <div class="res-stat-lbl">Total</div>
        </div>
      </div>
      <div class="results-actions">
        <button class="btn btn-secondary" data-action="goto-category" data-id="${s.catId}">Retour à la catégorie</button>
        <button class="btn btn-primary"   data-action="restart-session">Recommencer</button>
      </div>
    </div>`;
}

// ── modals ────────────────────────────────────────────────────────────────
function modalCategory(cat = null) {
  openModal(`
    <div class="modal-title">${cat ? 'Modifier la catégorie' : 'Nouvelle catégorie'}</div>
    <form id="mform">
      <div class="form-group">
        <label class="form-label">Nom *</label>
        <input class="form-input" name="name" required
          value="${esc(cat?.name)}"
          placeholder="Ex: Vocabulaire anglais" autocomplete="off">
      </div>
      <div class="form-group">
        <label class="form-label">Description</label>
        <input class="form-input" name="description"
          value="${esc(cat?.description)}"
          placeholder="Description optionnelle">
      </div>
      <div class="modal-actions">
        <button type="button" class="btn btn-secondary" data-action="close-modal">Annuler</button>
        <button type="submit" class="btn btn-primary">${cat ? 'Enregistrer' : 'Créer'}</button>
      </div>
    </form>`);

  document.getElementById('mform').onsubmit = async e => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const data = { name: fd.get('name').trim(), description: fd.get('description').trim() };
    try {
      if (cat) {
        await API.put(`/api/categories/${cat.id}`, data);
        toast('Catégorie modifiée');
      } else {
        await API.post('/api/categories', data);
        toast('Catégorie créée');
      }
      closeModal();
      S.view === 'category' ? renderCategory(S.currentCatId) : renderHome();
    } catch (err) { toast('Erreur : ' + err.message); }
  };
  setTimeout(() => document.querySelector('#mform input[name=name]')?.focus(), 50);
}

function modalFlashcard(card = null, defaultCatId = null) {
  if (!S.categories.length) {
    toast('Créez d\'abord une catégorie.');
    return;
  }
  const options = S.categories.map(c => {
    const sel = (card ? card.category_id : defaultCatId) === c.id ? 'selected' : '';
    return `<option value="${c.id}" ${sel}>${esc(c.name)}</option>`;
  }).join('');

  openModal(`
    <div class="modal-title">${card ? 'Modifier la carte' : 'Nouvelle carte'}</div>
    <form id="mform">
      <div class="form-group">
        <label class="form-label">Catégorie</label>
        <select class="form-select" name="category_id">${options}</select>
      </div>
      <div class="form-group">
        <label class="form-label">Recto — question *</label>
        <textarea class="form-textarea" name="front" required
          placeholder="La question ou le terme à mémoriser">${esc(card?.front)}</textarea>
      </div>
      <div class="form-group">
        <label class="form-label">Verso — réponse *</label>
        <textarea class="form-textarea" name="back" required
          placeholder="La réponse ou la définition">${esc(card?.back)}</textarea>
      </div>
      <div class="modal-actions">
        <button type="button" class="btn btn-secondary" data-action="close-modal">Annuler</button>
        <button type="submit" class="btn btn-primary">${card ? 'Enregistrer' : 'Créer'}</button>
      </div>
    </form>`);

  document.getElementById('mform').onsubmit = async e => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const data = {
      category_id: parseInt(fd.get('category_id')),
      front: fd.get('front').trim(),
      back:  fd.get('back').trim(),
    };
    try {
      if (card) {
        await API.put(`/api/flashcards/${card.id}`, data);
        toast('Carte modifiée');
      } else {
        await API.post('/api/flashcards', data);
        toast('Carte créée');
      }
      closeModal();
      if (S.currentCatId) renderCategory(S.currentCatId);
      else renderHome();
    } catch (err) { toast('Erreur : ' + err.message); }
  };
  setTimeout(() => document.querySelector('#mform textarea[name=front]')?.focus(), 50);
}

function modalConfirm(title, body, onConfirm) {
  openModal(`
    <div class="confirm-title">${title}</div>
    <div class="confirm-body">${body}</div>
    <div class="modal-actions">
      <button class="btn btn-secondary" data-action="close-modal">Annuler</button>
      <button class="btn btn-danger" id="confirm-ok">Supprimer</button>
    </div>`);
  document.getElementById('confirm-ok').onclick = async () => {
    try { await onConfirm(); closeModal(); }
    catch (err) { toast('Erreur : ' + err.message); }
  };
}

// ── event delegation ──────────────────────────────────────────────────────
document.addEventListener('click', async e => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const action = el.dataset.action;
  const id     = el.dataset.id ? parseInt(el.dataset.id) : null;

  switch (action) {

    case 'home':
      renderHome();
      break;

    case 'goto-category':
      renderCategory(id);
      break;

    case 'new-category':
      await loadCategories();
      modalCategory();
      break;

    case 'edit-category': {
      await loadCategories();
      const cat = S.categories.find(c => c.id === id);
      if (cat) modalCategory(cat);
      break;
    }

    case 'delete-category': {
      await loadCategories();
      const cat = S.categories.find(c => c.id === id);
      if (!cat) break;
      modalConfirm(
        'Supprimer la catégorie',
        `Voulez-vous vraiment supprimer <strong>${esc(cat.name)}</strong> et toutes ses cartes ? Cette action est irréversible.`,
        async () => {
          await API.del(`/api/categories/${id}`);
          toast('Catégorie supprimée');
          renderHome();
        }
      );
      break;
    }

    case 'new-flashcard': {
      const catId = el.dataset.catId ? parseInt(el.dataset.catId) : S.currentCatId;
      await loadCategories();
      modalFlashcard(null, catId);
      break;
    }

    case 'edit-flashcard': {
      const card = S.currentCards.find(c => c.id === id);
      if (!card) break;
      await loadCategories();
      modalFlashcard(card);
      break;
    }

    case 'delete-flashcard': {
      const card = S.currentCards.find(c => c.id === id);
      modalConfirm(
        'Supprimer la carte',
        'Voulez-vous vraiment supprimer cette carte ? Cette action est irréversible.',
        async () => {
          await API.del(`/api/flashcards/${id}`);
          toast('Carte supprimée');
          if (S.currentCatId) renderCategory(S.currentCatId);
          else renderHome();
        }
      );
      break;
    }

    case 'start-session': {
      const catId = el.dataset.catId ? parseInt(el.dataset.catId) : S.currentCatId;
      startSession(catId, el.dataset.mode || 'test');
      break;
    }

    case 'reveal-card':
      if (S.session && !S.session.revealed) {
        S.session.revealed = true;
        renderSession();
      }
      break;

    case 'answer': {
      const correct = el.dataset.correct === 'true';
      const s = S.session;
      const card = s.cards[s.index];
      await API.post('/api/answers', { flashcard_id: card.id, correct });
      s.results.push({ cardId: card.id, correct });
      s.index++;
      s.revealed = false;
      if (s.index >= s.cards.length) s.done = true;
      renderSession();
      break;
    }

    case 'exit-session':
      S.session?.catId ? renderCategory(S.session.catId) : renderHome();
      break;

    case 'restart-session': {
      const { catId, mode } = S.session;
      startSession(catId, mode);
      break;
    }

    case 'close-modal':
      closeModal();
      break;
  }
});

// close modal on backdrop click or Escape
document.getElementById('modal-overlay').addEventListener('click', e => {
  if (e.target === document.getElementById('modal-overlay')) closeModal();
});
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeModal(); });

// ── boot ──────────────────────────────────────────────────────────────────
renderHome();
