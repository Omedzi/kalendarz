/* =========================================================
   Prywatny Kalendarz Finansowy — logika aplikacji
   Logowanie i wspólne dane: Firebase (Authentication + Firestore)
   ========================================================= */
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import {
  getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  signOut, sendPasswordResetEmail,
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';
import {
  getFirestore, collection, doc, getDoc, setDoc, deleteDoc, onSnapshot,
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
import { firebaseConfig } from './firebase-config.js?v=5';

/* ---------- pomocnicze ---------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
const pad = (n) => String(n).padStart(2, '0');
const dkey = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`;
const parseKey = (k) => { const [y, m, d] = k.split('-').map(Number); return { y, m: m - 1, d }; };
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const initials = (n) => String(n || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';

const PALETTE = ['#6366f1', '#10b981', '#f59e0b', '#ec4899', '#06b6d4', '#8b5cf6', '#ef4444', '#84cc16', '#0ea5e9', '#f97316'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const typeName = (t) => (t === 'income' ? 'Zarobek' : 'Strata');
const typeIcon = (t) => (t === 'income' ? '↗' : '↘');
const entryTitle = (e) => e.note || typeName(e.type);

const MONTHS = ['Styczeń', 'Luty', 'Marzec', 'Kwiecień', 'Maj', 'Czerwiec', 'Lipiec', 'Sierpień', 'Wrzesień', 'Październik', 'Listopad', 'Grudzień'];
const MONTHS_GEN = ['stycznia', 'lutego', 'marca', 'kwietnia', 'maja', 'czerwca', 'lipca', 'sierpnia', 'września', 'października', 'listopada', 'grudnia'];
const DOW = ['niedziela', 'poniedziałek', 'wtorek', 'środa', 'czwartek', 'piątek', 'sobota'];

const nfMoney = new Intl.NumberFormat('pl-PL', { style: 'currency', currency: 'PLN' });
const nf0 = new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 1 });
const nf2 = new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 2 });

// kwoty trzymamy w groszach (liczby całkowite)
const money = (g) => nfMoney.format(g / 100);
const signed = (g) => (g > 0 ? '+' : '') + money(g);
function short(g) {
  const a = Math.abs(g) / 100;
  const s = g > 0 ? '+' : g < 0 ? '−' : '';
  let t;
  if (a >= 1e6) t = nf1.format(a / 1e6) + ' mln';
  else if (a >= 1e4) t = nf1.format(a / 1e3) + ' tys.';
  else if (a >= 1000) t = nf0.format(a);
  else t = nf2.format(a);
  return `${s}${t} zł`;
}
function plural(n, one, few, many) {
  if (n === 1) return one;
  const d = n % 10, h = n % 100;
  return d >= 2 && d <= 4 && (h < 12 || h > 14) ? few : many;
}
const shortDate = (k) => { const { m, d } = parseKey(k); return `${d} ${MONTHS_GEN[m]}`; };
const todayKey = () => { const t = new Date(); return dkey(t.getFullYear(), t.getMonth(), t.getDate()); };
function parseAmount(str) {
  const v = parseFloat(String(str).replace(/\s|zł/gi, '').replace(',', '.'));
  if (!Number.isFinite(v) || v <= 0 || v > 1e9) return 0;
  return Math.round(v * 100);
}
const amountToInput = (g) => nf2.format(g / 100).replace(/\s/g, '');

function setScreen(name) { document.body.dataset.screen = name; }

/* ---------- start Firebase ---------- */
const configured = firebaseConfig && typeof firebaseConfig.apiKey === 'string' && firebaseConfig.apiKey && !firebaseConfig.apiKey.startsWith('WKLEJ');
let auth = null, db = null;
if (!configured) {
  setScreen('setup');
} else {
  const app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  db = getFirestore(app);
}

/* ---------- stan ---------- */
let me = null;            // zalogowany użytkownik Firebase
let users = [];           // [{id, name, color, createdAt}]
let entries = {};         // uid -> 'YYYY-MM-DD' -> [wpis]
let viewedId = null;      // czyj kalendarz oglądamy
let gotUsers = false, gotEntries = false;
let photos = {};          // uid -> 'YYYY-MM-DD' -> [{id, ts}]  (same metadane, bez obrazka)
let photosDenied = false;
const photoCache = new Map();   // id -> dataURL
const photoLoading = new Set();
const MAX_PHOTO_CHARS = 900000; // limit Firestore to 1 MB na dokument
const MAX_PHOTOS_PER_DAY = 6;
let unsubs = [];
let registering = null;   // imię podane przy rejestracji

const now = new Date();
const view = { y: now.getFullYear(), m: now.getMonth() };
let lastMonthRendered = '';

const myProfile = () => users.find((u) => u.id === me?.uid);
const viewed = () => users.find((u) => u.id === viewedId) || myProfile() || { id: me?.uid, name: 'Ty', color: PALETTE[0] };
const canEdit = () => !!me && viewedId === me.uid;
const daysOf = (pid) => entries[pid] || {};

/* ---------- logowanie ---------- */
const AUTH_ERRORS = {
  'auth/invalid-email': 'Niepoprawny adres e-mail.',
  'auth/missing-email': 'Wpisz adres e-mail.',
  'auth/missing-password': 'Wpisz hasło.',
  'auth/invalid-credential': 'Błędny e-mail lub hasło.',
  'auth/invalid-login-credentials': 'Błędny e-mail lub hasło.',
  'auth/wrong-password': 'Błędny e-mail lub hasło.',
  'auth/user-not-found': 'Nie ma konta z takim e-mailem.',
  'auth/email-already-in-use': 'Ten e-mail jest już zarejestrowany — zaloguj się.',
  'auth/weak-password': 'Hasło musi mieć co najmniej 6 znaków.',
  'auth/too-many-requests': 'Za dużo prób. Odczekaj chwilę i spróbuj ponownie.',
  'auth/network-request-failed': 'Brak połączenia z internetem.',
  'auth/operation-not-allowed': 'Logowanie e-mailem nie jest włączone w Firebase.',
  'auth/admin-restricted-operation': 'Rejestracja nowych kont jest wyłączona.',
  'auth/user-disabled': 'To konto zostało zablokowane.',
};
const authMsg = (e) => AUTH_ERRORS[e?.code] || 'Coś poszło nie tak. Spróbuj ponownie.';

let authMode = 'login';
function setAuthMode(mode) {
  authMode = mode;
  $('#authTabs').dataset.mode = mode;
  $('#authForm').dataset.mode = mode;
  $$('#authTabs button').forEach((b) => b.classList.toggle('active', b.dataset.mode === mode));
  $('#authSubmit').textContent = mode === 'login' ? 'Zaloguj się' : 'Załóż konto';
  $('#aPass').autocomplete = mode === 'login' ? 'current-password' : 'new-password';
  showAuthMsg('');
}
function showAuthMsg(msg, ok = false) {
  const el = $('#authErr');
  el.hidden = !msg;
  el.textContent = msg;
  el.classList.toggle('ok', ok);
}
$$('#authTabs button').forEach((b) => b.addEventListener('click', () => setAuthMode(b.dataset.mode)));

$('#authForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!auth) return;
  const email = $('#aEmail').value.trim();
  const pass = $('#aPass').value;
  const name = $('#aName').value.trim().slice(0, 32);
  if (authMode === 'register' && !name) { showAuthMsg('Wpisz swoje imię lub ksywkę.'); $('#aName').focus(); return; }
  if (!email) { showAuthMsg('Wpisz adres e-mail.'); $('#aEmail').focus(); return; }
  if (!pass) { showAuthMsg('Wpisz hasło.'); $('#aPass').focus(); return; }

  const btn = $('#authSubmit');
  btn.classList.add('loading');
  showAuthMsg('');
  try {
    if (authMode === 'login') {
      await signInWithEmailAndPassword(auth, email, pass);
    } else {
      registering = name;
      const cred = await createUserWithEmailAndPassword(auth, email, pass);
      await saveProfile(cred.user.uid, { name, color: PALETTE[Math.floor(Math.random() * PALETTE.length)], createdAt: Date.now() });
      registering = null;
    }
  } catch (err) {
    registering = null;
    showAuthMsg(authMsg(err));
  } finally {
    btn.classList.remove('loading');
  }
});

$('#btnForgot').addEventListener('click', async () => {
  const email = $('#aEmail').value.trim();
  if (!email) { showAuthMsg('Wpisz e-mail, a wyślemy link do zmiany hasła.'); $('#aEmail').focus(); return; }
  try {
    await sendPasswordResetEmail(auth, email);
    showAuthMsg('Wysłano link do zmiany hasła — sprawdź skrzynkę (także spam).', true);
  } catch (err) { showAuthMsg(authMsg(err)); }
});

$('#btnLogout').addEventListener('click', async () => {
  closeAllDialogs();
  await signOut(auth);
  toast('👋 Wylogowano');
});

/* ---------- synchronizacja danych ---------- */
function stopSync() {
  unsubs.forEach((u) => u());
  unsubs = [];
  users = []; entries = {}; photos = {}; photosDenied = false;
  gotUsers = gotEntries = false;
}

function startSync() {
  $('#loadingText').textContent = 'Wczytywanie danych grupy…';
  unsubs.push(onSnapshot(collection(db, 'users'), (snap) => {
    users = snap.docs.map((d) => {
      const x = d.data() || {};
      return {
        id: d.id,
        name: typeof x.name === 'string' && x.name.trim() ? x.name.trim().slice(0, 32) : 'Bez imienia',
        color: /^#[0-9a-f]{6}$/i.test(x.color) ? x.color : PALETTE[0],
        createdAt: Number(x.createdAt) || 0,
      };
    }).sort((a, b) => (a.id === me?.uid ? -1 : b.id === me?.uid ? 1 : a.createdAt - b.createdAt));
    gotUsers = true;
    onData();
  }, onSyncError));

  unsubs.push(onSnapshot(collection(db, 'entries'), (snap) => {
    const next = {};
    snap.docs.forEach((d) => {
      const x = d.data() || {};
      if (typeof x.uid !== 'string' || !DATE_RE.test(x.date) || (x.type !== 'income' && x.type !== 'loss')) return;
      const amount = Math.round(Number(x.amount));
      if (!(amount > 0)) return;
      ((next[x.uid] ||= {})[x.date] ||= []).push({
        id: d.id, uid: x.uid, date: x.date, type: x.type, amount,
        cat: typeof x.cat === 'string' ? x.cat : 'inne',
        note: typeof x.note === 'string' ? x.note : '',
        ts: Number(x.ts) || 0,
      });
    });
    for (const days of Object.values(next)) for (const list of Object.values(days)) list.sort((a, b) => a.ts - b.ts);
    entries = next;
    gotEntries = true;
    onData();
  }, onSyncError));

  // zdjęcia kuponów: osobno lekka lista (metadane), a same obrazki pobierane dopiero przy otwarciu dnia
  unsubs.push(onSnapshot(collection(db, 'photos'), (snap) => {
    const next = {};
    snap.docs.forEach((d) => {
      const x = d.data() || {};
      if (typeof x.uid !== 'string' || !DATE_RE.test(x.date)) return;
      ((next[x.uid] ||= {})[x.date] ||= []).push({ id: d.id, ts: Number(x.ts) || 0 });
    });
    for (const days of Object.values(next)) for (const list of Object.values(days)) list.sort((a, b) => a.ts - b.ts);
    photos = next;
    photosDenied = false;
    if (gotUsers && gotEntries) { render(); if (dayModal.open) renderPhotos(); }
  }, (err) => {
    console.error(err);
    if (err?.code === 'permission-denied') {
      photosDenied = true;
      toast('📷 Zdjęcia nie działają — wklej nowe reguły z firestore.rules w Firebase');
      if (dayModal.open) renderPhotos();
    }
  }));
}

function onSyncError(err) {
  console.error(err);
  if (err?.code === 'permission-denied') {
    $('#loadingText').textContent = 'Brak dostępu do danych. Sprawdź reguły Firestore (plik firestore.rules) albo czy Twój e-mail jest na liście grupy.';
    setScreen('loading');
    $('.spinner')?.setAttribute('hidden', '');
  } else {
    toast('⚠️ Problem z połączeniem — zmiany zapiszą się po odzyskaniu internetu');
  }
}

function onData() {
  if (!gotUsers || !gotEntries || !me) return;
  if (!users.some((u) => u.id === viewedId)) viewedId = me.uid;
  setScreen('app');
  if (!myProfile() && registering === null && !profileModal.open) openProfile(true);
  render();
  if (dayModal.open) renderDayModal();
}

if (auth) {
  onAuthStateChanged(auth, (user) => {
    stopSync();
    closeAllDialogs();
    me = user;
    if (!user) {
      setScreen('auth');
      $('#aPass').value = '';
      $('#aName').value = '';
      setAuthMode('login');
      return;
    }
    viewedId = user.uid;
    lastMonthRendered = '';
    setScreen('loading');
    $('.spinner')?.removeAttribute('hidden');
    startSync();
  });
}

/* ---------- zapisy ---------- */
async function saveProfile(id, data) {
  await setDoc(doc(db, 'users', id), data);
}
async function writeEntry(e) {
  await setDoc(doc(db, 'entries', e.id), {
    uid: me.uid, date: e.date, type: e.type, amount: e.amount, cat: e.cat, note: e.note, ts: e.ts,
  });
}
function writeFailed(err) {
  console.error(err);
  toast(err?.code === 'permission-denied' ? '⛔ Brak uprawnień do tej zmiany' : '⚠️ Nie udało się zapisać zmiany');
}

/* ---------- obliczenia ---------- */
function totals(list = []) {
  let inc = 0, loss = 0, ni = 0, nl = 0;
  for (const e of list) { if (e.type === 'income') { inc += e.amount; ni++; } else { loss += e.amount; nl++; } }
  return { inc, loss, net: inc - loss, ni, nl, count: ni + nl };
}

function monthStats(pid, y, m) {
  const days = daysOf(pid);
  const n = new Date(y, m + 1, 0).getDate();
  const perDay = [];
  const r = { n, perDay, inc: 0, loss: 0, ni: 0, nl: 0, active: 0, best: null, worst: null, maxInc: null, maxLoss: null, cats: { income: {}, loss: {} }, all: [] };
  for (let d = 1; d <= n; d++) {
    const k = dkey(y, m, d);
    const list = days[k] || [];
    const t = totals(list);
    perDay.push({ d, k, ...t });
    if (!t.count) continue;
    r.active++; r.inc += t.inc; r.loss += t.loss; r.ni += t.ni; r.nl += t.nl;
    if (!r.best || t.net > r.best.net) r.best = { k, net: t.net };
    if (!r.worst || t.net < r.worst.net) r.worst = { k, net: t.net };
    for (const e of list) {
      r.cats[e.type][e.cat] = (r.cats[e.type][e.cat] || 0) + e.amount;
      r.all.push({ ...e, k });
      if (e.type === 'income' && (!r.maxInc || e.amount > r.maxInc.amount)) r.maxInc = { ...e, k };
      if (e.type === 'loss' && (!r.maxLoss || e.amount > r.maxLoss.amount)) r.maxLoss = { ...e, k };
    }
  }
  r.net = r.inc - r.loss;
  return r;
}

function lifetime(pid) {
  let net = 0, days = 0;
  for (const list of Object.values(daysOf(pid))) if (list.length) { days++; net += totals(list).net; }
  return { net, days };
}

/* ---------- render ---------- */
function render() {
  if (!me) return;
  const ms = monthStats(viewedId, view.y, view.m);
  renderHeader();
  renderPeople();
  renderViewing();
  renderKpis(ms);
  renderCalendar(ms);
  renderChart(ms);
  renderStats(ms);
}

function renderHeader() {
  const p = myProfile();
  $('#meAvatar').textContent = initials(p?.name || me.email);
  $('#meAvatar').style.background = p?.color || PALETTE[0];
  $('#meName').textContent = p?.name || 'Ty';
  $('#meEmail').textContent = me.email || '';
}

function renderPeople() {
  $('#peopleChips').innerHTML = users.map((p) => {
    const on = p.id === viewedId;
    const mine = p.id === me.uid;
    return `<button class="chip ${on ? 'active' : ''}" data-id="${esc(p.id)}" style="--c:${p.color}" role="tab" aria-selected="${on}" title="${mine ? 'Twój kalendarz' : 'Podgląd (tylko do odczytu)'}"><span class="avatar">${esc(initials(p.name))}</span>${esc(p.name)}${mine ? '<span class="you">Ty</span>' : '<span class="eye">👁</span>'}</button>`;
  }).join('');
  $('#btnMine').hidden = canEdit();
  $('#btnAddToday').hidden = !canEdit();
  $('#legendHint').textContent = canEdit()
    ? 'Im mocniejszy kolor, tym większa kwota · kliknij dzień, aby dodać wpis'
    : 'Im mocniejszy kolor, tym większa kwota · kliknij dzień, aby zobaczyć wpisy';
}

function renderViewing() {
  const p = viewed();
  const el = $('#viewing');
  el.classList.toggle('readonly', !canEdit());
  el.innerHTML = canEdit()
    ? `<span>Edytujesz <b style="color:${p.color}">swój kalendarz</b> — tylko Ty możesz zmieniać swoje wpisy</span><small>Kliknij osobę z grupy, żeby zobaczyć jej bilans</small>`
    : `<span><span class="tag">👁 Podgląd</span>Kalendarz osoby: <b style="color:${p.color}">${esc(p.name)}</b> — tylko do odczytu</span><small>Zmieniać może go wyłącznie ${esc(p.name)}</small>`;
}

function renderKpis(ms) {
  const prev = view.m === 0 ? monthStats(viewedId, view.y - 1, 11) : monthStats(viewedId, view.y, view.m - 1);
  $('#kNet').textContent = signed(ms.net);
  const diff = ms.net - prev.net;
  let sub = `${MONTHS[view.m]} ${view.y}`;
  if (ms.active || prev.active) sub += ` <span class="delta">${diff >= 0 ? '▲' : '▼'} ${short(Math.abs(diff)).replace(/^[+−]/, '')} vs poprz.</span>`;
  $('#kNetSub').innerHTML = sub;

  $('#kInc').textContent = money(ms.inc);
  $('#kIncSub').textContent = `${ms.ni} ${plural(ms.ni, 'wpis', 'wpisy', 'wpisów')}`;
  $('#kLoss').textContent = money(ms.loss);
  $('#kLossSub').textContent = `${ms.nl} ${plural(ms.nl, 'wpis', 'wpisy', 'wpisów')}`;

  const lt = lifetime(viewedId);
  const kt = $('#kTotal');
  kt.textContent = signed(lt.net);
  kt.className = 'kpi-value ' + (lt.net > 0 ? 'pos' : lt.net < 0 ? 'neg' : '');
  $('#kTotalSub').textContent = `${lt.days} ${plural(lt.days, 'dzień', 'dni', 'dni')} z wpisami`;
}

function renderCalendar(ms) {
  $('#monthTitle').textContent = `${MONTHS[view.m]} ${view.y}`;
  const offset = (new Date(view.y, view.m, 1).getDay() + 6) % 7;
  const maxAbs = Math.max(1, ...ms.perDay.map((x) => Math.abs(x.net)));
  const tk = todayKey();
  let html = '', n = 0;
  for (let i = 0; i < offset; i++) html += `<div class="day blank" style="--n:${n++}" aria-hidden="true"></div>`;
  for (const x of ms.perDay) {
    const dow = (offset + x.d - 1) % 7;
    const cls = ['day'];
    if (x.k === tk) cls.push('today');
    if (dow >= 5) cls.push('weekend');
    if (x.count) cls.push('has', x.net > 0 ? 'pos' : x.net < 0 ? 'neg' : 'zero');
    const i = x.count ? (0.25 + 0.75 * Math.abs(x.net) / maxAbs).toFixed(2) : 0;
    const label = `${x.d} ${MONTHS_GEN[view.m]}${x.count ? `, bilans ${signed(x.net)}` : ', brak wpisów'}`;
    const hasPhoto = (photos[viewedId]?.[x.k] || []).length;
    const body = (hasPhoto ? `<span class="cam" title="Zdjęcia kuponów: ${hasPhoto}">📷${hasPhoto > 1 ? hasPhoto : ''}</span>` : '')
      + (x.count ? `<span class="net">${short(x.net)}</span><span class="dots">${dots(x)}</span>` : '<span class="dash">—</span>');
    html += `<button class="${cls.join(' ')}" data-date="${x.k}" style="--i:${i};--n:${n++}" aria-label="${label}" title="${label}"><span class="num">${x.d}</span>${body}</button>`;
  }
  const trail = (7 - ((offset + ms.n) % 7)) % 7;
  for (let i = 0; i < trail; i++) html += `<div class="day blank" style="--n:${n++}" aria-hidden="true"></div>`;

  const el = $('#days');
  el.innerHTML = html;
  const key = `${view.y}-${view.m}-${viewedId}`;
  if (key !== lastMonthRendered) {
    el.classList.remove('swap'); void el.offsetWidth; el.classList.add('swap');
    lastMonthRendered = key;
  }
}
function dots(x) {
  let s = '';
  for (let i = 0; i < Math.min(x.ni, 5); i++) s += '<i class="dot p"></i>';
  for (let i = 0; i < Math.min(x.nl, 5); i++) s += '<i class="dot n"></i>';
  return s;
}

function renderChart(ms) {
  const el = $('#chart');
  const tip = $('#chartTip');
  const W = 420, H = 210, pl = 4, pr = 4, pt = 20, pb = 24;
  const iw = W - pl - pr, ih = H - pt - pb;
  const n = ms.n, step = iw / n, bw = Math.max(4, step * 0.62);
  const maxP = Math.max(0, ...ms.perDay.map((x) => x.net));
  const maxN = Math.max(0, ...ms.perDay.map((x) => -x.net));
  const range = maxP + maxN;
  const zeroY = range ? pt + (ih * maxP) / range : pt + ih / 2;
  const tk = todayKey();

  let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Wykres dziennego bilansu">
    <defs>
      <linearGradient id="gPos" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#34d399"/><stop offset="1" stop-color="#059669"/></linearGradient>
      <linearGradient id="gNeg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e11d48"/><stop offset="1" stop-color="#fb7185"/></linearGradient>
    </defs>`;
  s += `<line class="grid-line" x1="${pl}" x2="${W - pr}" y1="${pt}" y2="${pt}"/><line class="grid-line" x1="${pl}" x2="${W - pr}" y1="${pt + ih}" y2="${pt + ih}"/>`;
  if (maxP) s += `<text class="lbl" x="${W - pr}" y="${pt - 5}" text-anchor="end">${short(maxP)}</text>`;
  if (maxN) s += `<text class="lbl" x="${W - pr}" y="${pt + ih - 4}" text-anchor="end">${short(-maxN)}</text>`;

  for (const x of ms.perDay) {
    const cx = pl + step * (x.d - 1) + step / 2;
    if (x.net && range) {
      const h = Math.max(2, (Math.abs(x.net) / range) * ih);
      const y = x.net > 0 ? zeroY - h : zeroY;
      s += `<rect class="bar" x="${(cx - bw / 2).toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" rx="${Math.min(4, bw / 2).toFixed(1)}" fill="url(#${x.net > 0 ? 'gPos' : 'gNeg'})"/>`;
    } else if (x.count) {
      s += `<circle cx="${cx.toFixed(1)}" cy="${zeroY.toFixed(1)}" r="2.5" fill="var(--muted)"/>`;
    }
    const labelDay = x.d === 1 || x.d % 5 === 0 || x.d === n;
    if ((labelDay && !(x.d === 30 && n === 31)) || x.k === tk) {
      s += `<text class="lbl ${x.k === tk ? 'today' : ''}" x="${cx.toFixed(1)}" y="${H - 6}" text-anchor="middle">${x.d}</text>`;
    }
  }
  s += `<line class="axis" x1="${pl}" x2="${W - pr}" y1="${zeroY.toFixed(1)}" y2="${zeroY.toFixed(1)}"/>`;
  if (!ms.active) s += `<text class="empty-lbl" x="${W / 2}" y="${zeroY - 12}" text-anchor="middle">Brak wpisów w tym miesiącu</text>`;
  for (const x of ms.perDay) {
    s += `<rect class="hit" data-k="${x.k}" x="${(pl + step * (x.d - 1)).toFixed(1)}" y="${pt - 6}" width="${step.toFixed(1)}" height="${ih + 12}" rx="4"/>`;
  }
  s += '</svg>';

  el.innerHTML = s;
  el.appendChild(tip);
  tip.hidden = true;

  const byKey = Object.fromEntries(ms.perDay.map((x) => [x.k, x]));
  $$('.hit', el).forEach((r) => {
    r.addEventListener('mouseenter', () => {
      const x = byKey[r.dataset.k];
      const box = r.getBoundingClientRect(), host = el.getBoundingClientRect();
      tip.innerHTML = `<b>${x.d} ${MONTHS_GEN[view.m]}</b>` + (x.count
        ? `<div class="r"><span>Zarobki</span><span class="pos">${money(x.inc)}</span></div><div class="r"><span>Straty</span><span class="neg">${money(x.loss)}</span></div><div class="r"><span>Bilans</span><b style="margin:0" class="${x.net >= 0 ? 'pos' : 'neg'}">${signed(x.net)}</b></div>`
        : `<span class="muted">Brak wpisów${canEdit() ? ' — kliknij, aby dodać' : ''}</span>`);
      tip.hidden = false;
      tip.style.left = Math.min(Math.max(box.left - host.left + box.width / 2, 80), host.width - 80) + 'px';
      tip.style.top = '24px';
    });
    r.addEventListener('mouseleave', () => { tip.hidden = true; });
    r.addEventListener('click', () => openDay(r.dataset.k));
  });
}

function renderStats(ms) {
  const p = viewed();
  $('#statsFor').innerHTML = `Dla: <b style="color:${p.color}">${esc(p.name)}</b> · ${MONTHS[view.m]} ${view.y}`;
  let h = '';

  if (!ms.active) {
    h += `<div class="empty"><div class="empty-ico">🗓️</div><p>Brak wpisów w tym miesiącu</p><span>${canEdit() ? 'Kliknij dowolny dzień w kalendarzu, aby dodać zarobek lub stratę.' : `${esc(p.name)} nie ma jeszcze wpisów w tym miesiącu.`}</span></div>`;
  } else {
    const sum = ms.inc + ms.loss || 1;
    h += `<div class="split"><div class="split-bar"><i class="p" style="width:${(ms.inc / sum) * 100}%"></i><i class="n" style="width:${(ms.loss / sum) * 100}%"></i></div>
      <div class="split-legend"><span class="pos">Zarobki ${Math.round((ms.inc / sum) * 100)}%</span><span class="neg">Straty ${Math.round((ms.loss / sum) * 100)}%</span></div></div>`;

    const avg = Math.round(ms.net / ms.active);
    const stat = (label, val, small = '', cls = '', k = '') =>
      `<div class="stat ${k ? 'clickable' : ''}" ${k ? `data-open="${k}"` : ''}><span>${label}</span><b class="${cls}">${val}</b>${small ? `<small>${small}</small>` : ''}</div>`;
    const tone = (g) => (g > 0 ? 'pos-t' : g < 0 ? 'neg-t' : '');

    h += '<div class="stat-grid">';
    h += stat('Dni z wpisami', `${ms.active} / ${ms.n}`, `${ms.ni + ms.nl} ${plural(ms.ni + ms.nl, 'wpis', 'wpisy', 'wpisów')}`);
    h += stat('Średnio na dzień', signed(avg), 'dzień z wpisami', tone(avg));
    h += stat('Najlepszy dzień', signed(ms.best.net), shortDate(ms.best.k), tone(ms.best.net), ms.best.k);
    h += stat('Najgorszy dzień', signed(ms.worst.net), shortDate(ms.worst.k), tone(ms.worst.net), ms.worst.k);
    h += ms.maxInc ? stat('Największy zarobek', money(ms.maxInc.amount), `${shortDate(ms.maxInc.k)} · ${esc(entryTitle(ms.maxInc))}`, 'pos-t', ms.maxInc.k) : stat('Największy zarobek', '—');
    h += ms.maxLoss ? stat('Największa strata', money(ms.maxLoss.amount), `${shortDate(ms.maxLoss.k)} · ${esc(entryTitle(ms.maxLoss))}`, 'neg-t', ms.maxLoss.k) : stat('Największa strata', '—');
    h += '</div>';


    const recent = [...ms.all].sort((a, b) => b.ts - a.ts).slice(0, 5);
    h += `<div class="sub-h">Ostatnio dodane</div><ul class="recent">` + recent.map((e) => {
      return `<li><button data-open="${e.k}"><span class="ri ${e.type}">${typeIcon(e.type)}</span><span class="rt"><b>${esc(entryTitle(e))}</b><small>${shortDate(e.k)} · ${typeName(e.type)}</small></span><span class="ra ${e.type === 'income' ? 'pos-t' : 'neg-t'}">${e.type === 'income' ? '+' : '−'}${money(e.amount)}</span></button></li>`;
    }).join('') + '</ul>';
  }

  if (users.length > 1) {
    const ranking = users.map((u) => ({ u, net: monthStats(u.id, view.y, view.m).net })).sort((a, b) => b.net - a.net);
    h += `<div class="sub-h">Ranking grupy w tym miesiącu</div><div class="rank">` + ranking.map((r, i) =>
      `<button class="rank-row ${r.u.id === viewedId ? 'me' : ''}" data-person="${esc(r.u.id)}"><span class="pos-n">${i === 0 && r.net > 0 ? '🏆' : i + 1}</span><span class="avatar" style="background:${r.u.color}">${esc(initials(r.u.name))}</span><span class="nm">${esc(r.u.name)}${r.u.id === me.uid ? ' <span class="muted">(Ty)</span>' : ''}</span><b class="${r.net > 0 ? 'pos-t' : r.net < 0 ? 'neg-t' : ''}">${signed(r.net)}</b></button>`
    ).join('') + '</div>';
  }
  $('#stats').innerHTML = h;
}

/* ---------- modal dnia ---------- */
const dayModal = $('#dayModal');
const form = $('#entryForm');
let modalDate = null;
let entryType = 'income';
let editingId = null;

function setType(t) {
  entryType = t;
  form.dataset.type = t;
  $$('.seg button', form).forEach((b) => { const on = b.dataset.type === t; b.classList.toggle('active', on); b.setAttribute('aria-checked', on); });
}
function resetForm() {
  editingId = null;
  $('#fAmount').value = '';
  $('#fNote').value = '';
  $('#fSubmit').textContent = 'Dodaj wpis';
  $('#fCancelEdit').hidden = true;
}

function openDay(k) {
  modalDate = k;
  resetForm();
  setType(entryType);
  renderDayModal();
  if (!dayModal.open) dayModal.showModal();
  if (canEdit()) setTimeout(() => $('#fAmount').focus(), 60);
}

function renderDayModal() {
  if (!modalDate) return;
  renderPhotos();
  const ro = !canEdit();
  form.classList.toggle('readonly', ro);
  const { y, m, d } = parseKey(modalDate);
  const dt = new Date(y, m, d);
  const p = viewed();
  $('#dmEyebrow').innerHTML = `${cap(DOW[dt.getDay()])} · <span style="color:${p.color}">${esc(p.name)}</span>${ro ? ' · podgląd' : ''}${modalDate === todayKey() ? ' · dziś' : ''}`;
  $('#dmTitle').textContent = `${d} ${MONTHS_GEN[m]} ${y}`;
  const list = daysOf(viewedId)[modalDate] || [];
  const t = totals(list);
  $('#dmSummary').innerHTML = `
    <div><span>Zarobki</span><b class="pos-t">${money(t.inc)}</b></div>
    <div><span>Straty</span><b class="neg-t">${money(t.loss)}</b></div>
    <div><span>Bilans dnia</span><b class="${t.net > 0 ? 'pos-t' : t.net < 0 ? 'neg-t' : ''}">${signed(t.net)}</b></div>`;
  $('#dmCount').textContent = t.count ? `${t.count} ${plural(t.count, 'wpis', 'wpisy', 'wpisów')}` : '';
  $('#dmEntries').innerHTML = list.length
    ? list.map((e) => {
      const actions = ro ? '' : `<span class="eb">
          <button type="button" class="edit" aria-label="Edytuj wpis" title="Edytuj"><svg viewBox="0 0 24 24"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg></button>
          <button type="button" class="del" aria-label="Usuń wpis" title="Usuń"><svg viewBox="0 0 24 24"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/></svg></button>
        </span>`;
      return `<li class="entry ${e.type} ${e.id === editingId ? 'editing' : ''}" data-id="${esc(e.id)}">
        <span class="ei">${typeIcon(e.type)}</span>
        <span class="et"><b>${esc(entryTitle(e))}</b>${e.note ? `<small>${typeName(e.type)}</small>` : ''}</span>
        <span class="ea">${e.type === 'income' ? '+' : '−'}${money(e.amount)}</span>${actions}</li>`;
    }).join('')
    : `<li class="none">${ro ? 'Brak wpisów tego dnia.' : 'Brak wpisów tego dnia — dodaj pierwszy powyżej.'}</li>`;
}

function shiftDay(delta) {
  const { y, m, d } = parseKey(modalDate);
  const dt = new Date(y, m, d + delta);
  if (dt.getMonth() !== view.m || dt.getFullYear() !== view.y) { view.y = dt.getFullYear(); view.m = dt.getMonth(); render(); }
  modalDate = dkey(dt.getFullYear(), dt.getMonth(), dt.getDate());
  resetForm();
  renderDayModal();
}

form.addEventListener('submit', (e) => {
  e.preventDefault();
  if (!canEdit()) return;
  const input = $('#fAmount');
  const g = parseAmount(input.value);
  if (!g) {
    input.classList.remove('shake'); void input.offsetWidth; input.classList.add('shake');
    toast('Podaj poprawną kwotę większą od zera');
    input.focus();
    return;
  }
  const note = $('#fNote').value.trim().slice(0, 80);
  const list = daysOf(me.uid)[modalDate] || [];
  const old = editingId ? list.find((x) => x.id === editingId) : null;
  const entry = { id: old ? old.id : uid(), date: modalDate, type: entryType, amount: g, cat: old ? old.cat : 'inne', note, ts: old ? old.ts : Date.now() };
  writeEntry(entry).catch(writeFailed);
  toast(old ? '✏️ Zapisano zmiany' : `${entryType === 'income' ? '✅ Dodano zarobek' : '🔻 Dodano stratę'} ${money(g)}`);
  resetForm();
  renderDayModal();
  input.focus();
});

$('#dmEntries').addEventListener('click', (e) => {
  if (!canEdit()) return;
  const li = e.target.closest('.entry');
  if (!li) return;
  const it = (daysOf(me.uid)[modalDate] || []).find((x) => x.id === li.dataset.id);
  if (!it) return;
  if (e.target.closest('.edit')) {
    editingId = it.id;
    setType(it.type);
    $('#fAmount').value = amountToInput(it.amount);
    $('#fNote').value = it.note;
    $('#fSubmit').textContent = 'Zapisz zmiany';
    $('#fCancelEdit').hidden = false;
    renderDayModal();
    $('#fAmount').focus();
  } else if (e.target.closest('.del')) {
    if (editingId === it.id) resetForm();
    deleteDoc(doc(db, 'entries', it.id)).catch(writeFailed);
    toast('🗑️ Usunięto wpis', { action: 'Cofnij', onAction: () => writeEntry(it).catch(writeFailed) });
  }
});

$$('.seg button', form).forEach((b) => b.addEventListener('click', () => { setType(b.dataset.type); $('#fAmount').focus(); }));
$('#quickAmounts').addEventListener('click', (e) => {
  const b = e.target.closest('[data-add]');
  if (!b) return;
  const inp = $('#fAmount');
  const add = +b.dataset.add * 100;
  inp.value = add ? amountToInput((parseAmount(inp.value) || 0) + add) : '';
  inp.focus();
});
$('#fCancelEdit').addEventListener('click', () => { resetForm(); renderDayModal(); });
$('#dmPrev').addEventListener('click', () => shiftDay(-1));
$('#dmNext').addEventListener('click', () => shiftDay(1));
dayModal.addEventListener('keydown', (e) => {
  if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); shiftDay(e.key === 'ArrowLeft' ? -1 : 1); }
});

/* ---------- zdjęcia kuponów ---------- */
const photoModal = $('#photoModal');
let lightboxId = null;

function dayPhotos(pid = viewedId, k = modalDate) { return photos[pid]?.[k] || []; }

function renderPhotos() {
  if (!modalDate) return;
  const list = dayPhotos();
  const ro = !canEdit();
  $('#dmPhotoCount').textContent = list.length ? `${list.length} / ${MAX_PHOTOS_PER_DAY}` : '';
  $('#photoAdd').hidden = ro || photosDenied || list.length >= MAX_PHOTOS_PER_DAY;
  const box = $('#dmPhotos');
  if (photosDenied) { box.innerHTML = '<div class="none">Zdjęcia są wyłączone — w Firebase trzeba wkleić nowe reguły z pliku firestore.rules.</div>'; return; }
  if (!list.length) { box.innerHTML = `<div class="none">${ro ? 'Brak zdjęć tego dnia.' : 'Brak zdjęć — dodaj zdjęcie kuponu przyciskiem poniżej.'}</div>`; return; }
  box.innerHTML = list.map((p) => {
    const src = photoCache.get(p.id);
    return `<div class="ph ${src ? '' : 'loading'}" data-id="${esc(p.id)}">
      <button type="button" class="ph-open" aria-label="Powiększ zdjęcie">${src ? `<img src="${src}" alt="Zdjęcie kuponu" />` : '<span class="spinner sm"></span>'}</button>
      ${ro ? '' : '<button type="button" class="ph-del" aria-label="Usuń zdjęcie" title="Usuń zdjęcie">✕</button>'}
    </div>`;
  }).join('');
  list.forEach((p) => loadPhoto(p.id));
}

async function loadPhoto(id) {
  if (photoCache.has(id) || photoLoading.has(id)) return;
  photoLoading.add(id);
  try {
    const snap = await getDoc(doc(db, 'photoData', id));
    const data = snap.exists() ? snap.data()?.data : null;
    if (typeof data === 'string' && data.startsWith('data:image/')) {
      photoCache.set(id, data);
      if (dayModal.open) renderPhotos();
      if (photoModal.open && lightboxId === id) $('#lbImg').src = data;
    }
  } catch (err) { console.error(err); }
  finally { photoLoading.delete(id); }
}

function compressImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      let max = 1600, q = 0.82;
      for (let i = 0; i < 7; i++) {
        const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.naturalWidth * scale));
        c.height = Math.max(1, Math.round(img.naturalHeight * scale));
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(img, 0, 0, c.width, c.height);
        const out = c.toDataURL('image/jpeg', q);
        if (out.length <= MAX_PHOTO_CHARS) { resolve(out); return; }
        max = Math.round(max * 0.8);
        q = Math.max(0.5, q - 0.08);
      }
      reject(new Error('too-big'));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('not-image')); };
    img.src = url;
  });
}

async function savePhoto(id, date, data, ts) {
  await setDoc(doc(db, 'photoData', id), { uid: me.uid, data });
  await setDoc(doc(db, 'photos', id), { uid: me.uid, date, ts });
}

$('#fPhoto').addEventListener('change', async (e) => {
  const files = [...e.target.files];
  e.target.value = '';
  if (!files.length || !canEdit()) return;
  const date = modalDate;
  const free = MAX_PHOTOS_PER_DAY - dayPhotos(me.uid, date).length;
  if (free <= 0) { toast(`Maksymalnie ${MAX_PHOTOS_PER_DAY} zdjęć na dzień`); return; }
  if (files.length > free) toast(`Dodam tylko ${free} — limit to ${MAX_PHOTOS_PER_DAY} zdjęć na dzień`);
  const btn = $('#photoAdd');
  btn.classList.add('loading');
  let ok = 0;
  for (const f of files.slice(0, free)) {
    try {
      const data = await compressImage(f);
      const id = uid();
      photoCache.set(id, data);
      await savePhoto(id, date, data, Date.now());
      ok++;
    } catch (err) {
      if (err?.message === 'not-image') toast('❌ To nie jest zdjęcie');
      else if (err?.message === 'too-big') toast('❌ Zdjęcie jest za duże');
      else writeFailed(err);
    }
  }
  btn.classList.remove('loading');
  if (ok) toast(ok === 1 ? '📷 Dodano zdjęcie kuponu' : `📷 Dodano ${ok} zdjęcia`);
});

async function removePhoto(id) {
  const meta = dayPhotos(me.uid).find((p) => p.id === id);
  const data = photoCache.get(id);
  const date = modalDate;
  try {
    await deleteDoc(doc(db, 'photos', id));
    await deleteDoc(doc(db, 'photoData', id));
  } catch (err) { writeFailed(err); return; }
  if (photoModal.open) photoModal.close();
  toast('🗑️ Usunięto zdjęcie', data ? {
    action: 'Cofnij',
    onAction: () => savePhoto(id, date, data, meta?.ts || Date.now()).catch(writeFailed),
  } : {});
}

function openLightbox(id) {
  lightboxId = id;
  const src = photoCache.get(id);
  const img = $('#lbImg');
  img.removeAttribute('src');
  if (src) img.src = src; else loadPhoto(id);
  const p = viewed();
  const { y, m, d } = parseKey(modalDate);
  $('#lbCaption').innerHTML = `<b style="color:${p.color}">${esc(p.name)}</b> · ${d} ${MONTHS_GEN[m]} ${y}`;
  $('#lbDelete').hidden = !canEdit();
  $('#lbDownload').onclick = () => {
    const data = photoCache.get(id);
    if (!data) return;
    const a = document.createElement('a');
    a.href = data;
    a.download = `kupon-${modalDate}.jpg`;
    document.body.appendChild(a); a.click(); a.remove();
  };
  photoModal.showModal();
}

$('#dmPhotos').addEventListener('click', (e) => {
  const ph = e.target.closest('.ph');
  if (!ph) return;
  if (e.target.closest('.ph-del')) { if (canEdit()) removePhoto(ph.dataset.id); return; }
  if (e.target.closest('.ph-open')) openLightbox(ph.dataset.id);
});
$('#lbDelete').addEventListener('click', () => { if (canEdit() && lightboxId) removePhoto(lightboxId); });

/* ---------- profil ---------- */
const profileModal = $('#profileModal');
let profileColor = PALETTE[0];
let profileForced = false;

function renderSwatches() {
  $('#pColors').innerHTML = PALETTE.map((c) =>
    `<button type="button" data-color="${c}" class="${c === profileColor ? 'active' : ''}" style="background:${c}" aria-label="Kolor ${c}"></button>`).join('');
}
function openProfile(forced = false) {
  profileForced = forced;
  const p = myProfile();
  profileColor = p?.color || PALETTE[users.length % PALETTE.length];
  $('#pName').value = p?.name || '';
  $('#pmTitle').textContent = forced ? 'Uzupełnij swój profil' : 'Jak mają Cię widzieć inni?';
  $('#pmClose').hidden = forced;
  renderSwatches();
  profileModal.showModal();
  setTimeout(() => { $('#pName').focus(); $('#pName').select(); }, 60);
}
profileModal.addEventListener('cancel', (e) => { if (profileForced) e.preventDefault(); });
$('#pColors').addEventListener('click', (e) => {
  const b = e.target.closest('[data-color]');
  if (b) { profileColor = b.dataset.color; renderSwatches(); }
});
$('#profileForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const inp = $('#pName');
  const name = inp.value.trim().slice(0, 32);
  if (!name) { inp.classList.remove('shake'); void inp.offsetWidth; inp.classList.add('shake'); return; }
  saveProfile(me.uid, { name, color: profileColor, createdAt: myProfile()?.createdAt || Date.now() }).catch(writeFailed);
  profileForced = false;
  profileModal.close();
  toast('✏️ Zapisano profil');
});
$('#btnProfile').addEventListener('click', () => openProfile());
$('#btnEditProfile').addEventListener('click', () => openProfile());

/* ---------- przełączanie osób ---------- */
function viewPerson(id) {
  if (!id || id === viewedId) return;
  viewedId = id;
  render();
}
$('#peopleChips').addEventListener('click', (e) => { const b = e.target.closest('[data-id]'); if (b) viewPerson(b.dataset.id); });
$('#btnMine').addEventListener('click', () => viewPerson(me.uid));

/* ---------- toasty ---------- */
function toast(msg, opts = {}) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.innerHTML = `<span>${esc(msg)}</span>`;
  if (opts.action) {
    const b = document.createElement('button');
    b.textContent = opts.action;
    b.onclick = () => { opts.onAction(); dismiss(); };
    el.appendChild(b);
  }
  const box = $('#toasts');
  // powiadomienie musi być nad otwartym oknem, żeby dało się kliknąć „Cofnij”
  const host = [...document.querySelectorAll('dialog[open]')].pop() || document.body;
  if (box.parentElement !== host) host.appendChild(box);
  box.appendChild(el);
  while (box.children.length > 3) box.firstChild.remove();
  const t = setTimeout(dismiss, opts.action ? 5000 : 2600);
  function dismiss() { clearTimeout(t); el.classList.add('out'); setTimeout(() => el.remove(), 250); }
}

/* ---------- nawigacja i zdarzenia ---------- */
function goMonth(delta) {
  const d = new Date(view.y, view.m + delta, 1);
  view.y = d.getFullYear(); view.m = d.getMonth();
  render();
}
function goToday() { const t = new Date(); view.y = t.getFullYear(); view.m = t.getMonth(); render(); }
function closeAllDialogs() { $$('dialog[open]').forEach((d) => d.close()); profileForced = false; }

$('#prevMonth').addEventListener('click', () => goMonth(-1));
$('#nextMonth').addEventListener('click', () => goMonth(1));
$('#btnToday').addEventListener('click', goToday);
$('#btnAddToday').addEventListener('click', () => { if (!canEdit()) return; goToday(); openDay(todayKey()); });
$('#days').addEventListener('click', (e) => { const b = e.target.closest('[data-date]'); if (b) openDay(b.dataset.date); });
$('#stats').addEventListener('click', (e) => {
  const o = e.target.closest('[data-open]');
  if (o) { openDay(o.dataset.open); return; }
  const p = e.target.closest('[data-person]');
  if (p) viewPerson(p.dataset.person);
});

$$('dialog.modal').forEach((dlg) => {
  dlg.addEventListener('close', () => {
    const box = $('#toasts');
    const host = [...document.querySelectorAll('dialog[open]')].pop() || document.body;
    if (box.parentElement !== host) host.appendChild(box);
  });
  dlg.addEventListener('click', (e) => {
    if (dlg === profileModal && profileForced) return;
    if (e.target.closest('[data-close]') || e.target === dlg) dlg.close();
  });
});

document.addEventListener('keydown', (e) => {
  if (document.body.dataset.screen !== 'app' || document.querySelector('dialog[open]')) return;
  if (e.target.closest('input, textarea, select') || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === 'ArrowLeft') goMonth(-1);
  else if (e.key === 'ArrowRight') goMonth(1);
  else if (e.key.toLowerCase() === 't') goToday();
  else if (e.key.toLowerCase() === 'n' && canEdit()) { e.preventDefault(); goToday(); openDay(todayKey()); }
});

// odśwież „dziś” po północy
let lastToday = todayKey();
setInterval(() => { if (todayKey() !== lastToday) { lastToday = todayKey(); render(); } }, 60000);

setType('income');
setAuthMode('login');
