/* =========================================================
   Prywatny Kalendarz Finansowy — logika aplikacji
   Czysty JavaScript, bez bibliotek. Dane w localStorage.
   ========================================================= */
(() => {
  'use strict';

  /* ---------- pomocnicze ---------- */
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const pad = (n) => String(n).padStart(2, '0');
  const dkey = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`;
  const parseKey = (k) => { const [y, m, d] = k.split('-').map(Number); return { y, m: m - 1, d }; };
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const initials = (n) => n.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';

  const STORAGE_KEY = 'pkf:data:v1';
  const THEME_KEY = 'pkf:theme';
  const PALETTE = ['#6366f1', '#10b981', '#f59e0b', '#ec4899', '#06b6d4', '#8b5cf6', '#ef4444', '#84cc16', '#0ea5e9', '#f97316'];

  // [id, emoji, nazwa]
  const CATS = {
    income: [['praca', '💼', 'Praca'], ['zlecenie', '🛠️', 'Zlecenie'], ['premia', '🎯', 'Premia'], ['zaklady', '🎲', 'Zakłady'], ['sprzedaz', '🏷️', 'Sprzedaż'], ['prezent', '🎁', 'Prezent'], ['inne', '✨', 'Inne']],
    loss: [['zakupy', '🛒', 'Zakupy'], ['jedzenie', '🍽️', 'Jedzenie'], ['paliwo', '⛽', 'Paliwo'], ['rachunki', '🧾', 'Rachunki'], ['zaklady', '🎲', 'Zakłady'], ['rozrywka', '🎬', 'Rozrywka'], ['inne', '✨', 'Inne']],
  };
  const catInfo = (type, id) => CATS[type].find((c) => c[0] === id) || CATS[type][CATS[type].length - 1];

  const MONTHS = ['Styczeń', 'Luty', 'Marzec', 'Kwiecień', 'Maj', 'Czerwiec', 'Lipiec', 'Sierpień', 'Wrzesień', 'Październik', 'Listopad', 'Grudzień'];
  const MONTHS_GEN = ['stycznia', 'lutego', 'marca', 'kwietnia', 'maja', 'czerwca', 'lipca', 'sierpnia', 'września', 'października', 'listopada', 'grudnia'];
  const DOW = ['niedziela', 'poniedziałek', 'wtorek', 'środa', 'czwartek', 'piątek', 'sobota'];

  const nfMoney = new Intl.NumberFormat('pl-PL', { style: 'currency', currency: 'PLN' });
  const nf0 = new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 0 });
  const nf1 = new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 1 });
  const nf2 = new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 2 });

  // kwoty trzymamy w groszach (liczby całkowite) — brak błędów zaokrągleń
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
  const longDate = (k) => { const { y, m, d } = parseKey(k); return `${d} ${MONTHS_GEN[m]} ${y}`; };
  const shortDate = (k) => { const { m, d } = parseKey(k); return `${d} ${MONTHS_GEN[m]}`; };
  const todayKey = () => { const t = new Date(); return dkey(t.getFullYear(), t.getMonth(), t.getDate()); };

  function parseAmount(str) {
    const v = parseFloat(String(str).replace(/\s|zł/gi, '').replace(',', '.'));
    if (!Number.isFinite(v) || v <= 0 || v > 1e9) return 0;
    return Math.round(v * 100);
  }
  const amountToInput = (g) => nf2.format(g / 100).replace(/\s/g, '');

  /* ---------- stan ---------- */
  function defaultState() {
    const a = uid(), b = uid() + 'b';
    return { version: 1, people: [{ id: a, name: 'Ja', color: PALETTE[0] }, { id: b, name: 'Kolega', color: PALETTE[1] }], activeId: a, entries: {} };
  }

  function normalize(raw) {
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.people)) throw new Error('Brak listy osób w danych.');
    const seen = new Set();
    const people = raw.people
      .filter((p) => p && typeof p.name === 'string')
      .map((p, i) => {
        let id = String(p.id || uid());
        if (seen.has(id)) id = uid();
        seen.add(id);
        return { id, name: p.name.trim().slice(0, 32) || `Osoba ${i + 1}`, color: /^#[0-9a-f]{6}$/i.test(p.color) ? p.color : PALETTE[i % PALETTE.length] };
      });
    if (!people.length) throw new Error('Lista osób jest pusta.');
    const src = raw.entries && typeof raw.entries === 'object' ? raw.entries : {};
    const entries = {};
    for (const p of people) {
      const days = src[p.id];
      const out = {};
      if (days && typeof days === 'object') {
        for (const [k, list] of Object.entries(days)) {
          if (!/^\d{4}-\d{2}-\d{2}$/.test(k) || !Array.isArray(list)) continue;
          const clean = list
            .filter((e) => e && (e.type === 'income' || e.type === 'loss') && Number.isFinite(+e.amount) && +e.amount > 0)
            .map((e) => ({ id: String(e.id || uid()), type: e.type, amount: Math.round(+e.amount), cat: typeof e.cat === 'string' ? e.cat : 'inne', note: typeof e.note === 'string' ? e.note.slice(0, 120) : '', ts: +e.ts || Date.now() }));
          if (clean.length) out[k] = clean;
        }
      }
      entries[p.id] = out;
    }
    const activeId = people.some((p) => p.id === raw.activeId) ? raw.activeId : people[0].id;
    return { version: 1, people, activeId, entries };
  }

  function load() {
    try {
      const r = localStorage.getItem(STORAGE_KEY);
      if (r) return normalize(JSON.parse(r));
    } catch (e) { console.warn('Nie udało się wczytać danych:', e); }
    return defaultState();
  }
  function save() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); }
    catch (e) { toast('⚠️ Nie udało się zapisać danych w przeglądarce'); }
  }

  let state = load();
  const now = new Date();
  const view = { y: now.getFullYear(), m: now.getMonth() };
  let lastMonthRendered = '';

  const active = () => state.people.find((p) => p.id === state.activeId) || state.people[0];
  const daysOf = (pid = state.activeId) => (state.entries[pid] ||= {});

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
    const ms = monthStats(state.activeId, view.y, view.m);
    renderPeople();
    renderViewing();
    renderKpis(ms);
    renderCalendar(ms);
    renderChart(ms);
    renderStats(ms);
  }

  function renderPeople() {
    $('#peopleChips').innerHTML = state.people.map((p) => {
      const on = p.id === state.activeId;
      return `<button class="chip ${on ? 'active' : ''}" data-id="${esc(p.id)}" style="--c:${p.color}" role="tab" aria-selected="${on}"><span class="avatar">${esc(initials(p.name))}</span>${esc(p.name)}</button>`;
    }).join('');
    $('#btnRemovePerson').disabled = state.people.length <= 1;
  }

  function renderViewing() {
    const p = active();
    $('#viewing').innerHTML = `<span>Przeglądasz i edytujesz kalendarz osoby: <b style="color:${p.color}">${esc(p.name)}</b></span><small>Każda osoba w grupie ma własne wpisy i osobne saldo</small>`;
  }

  function renderKpis(ms) {
    const prev = view.m === 0 ? monthStats(state.activeId, view.y - 1, 11) : monthStats(state.activeId, view.y, view.m - 1);
    $('#kNet').textContent = signed(ms.net);
    const diff = ms.net - prev.net;
    let sub = `${MONTHS[view.m]} ${view.y}`;
    if (ms.active || prev.active) {
      sub += ` <span class="delta">${diff >= 0 ? '▲' : '▼'} ${short(Math.abs(diff)).replace(/^[+−]/, '')} vs poprz.</span>`;
    }
    $('#kNetSub').innerHTML = sub;

    $('#kInc').textContent = money(ms.inc);
    $('#kIncSub').textContent = `${ms.ni} ${plural(ms.ni, 'wpis', 'wpisy', 'wpisów')}`;
    $('#kLoss').textContent = money(ms.loss);
    $('#kLossSub').textContent = `${ms.nl} ${plural(ms.nl, 'wpis', 'wpisy', 'wpisów')}`;

    const lt = lifetime(state.activeId);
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
      const body = x.count
        ? `<span class="net">${short(x.net)}</span><span class="dots">${dots(x)}</span>`
        : '<span class="dash">—</span>';
      html += `<button class="${cls.join(' ')}" data-date="${x.k}" style="--i:${i};--n:${n++}" aria-label="${label}" title="${label}"><span class="num">${x.d}</span>${body}</button>`;
    }
    const trail = (7 - ((offset + ms.n) % 7)) % 7;
    for (let i = 0; i < trail; i++) html += `<div class="day blank" style="--n:${n++}" aria-hidden="true"></div>`;

    const el = $('#days');
    el.innerHTML = html;
    const key = `${view.y}-${view.m}-${state.activeId}`;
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
    // linie pomocnicze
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
      if (x.d === 1 || x.d % 5 === 0 || x.d === n || x.k === tk) {
        if (!(x.d === 30 && n === 31) || x.k === tk) {
          s += `<text class="lbl ${x.k === tk ? 'today' : ''}" x="${cx.toFixed(1)}" y="${H - 6}" text-anchor="middle">${x.d}</text>`;
        }
      }
    }
    s += `<line class="axis" x1="${pl}" x2="${W - pr}" y1="${zeroY.toFixed(1)}" y2="${zeroY.toFixed(1)}"/>`;
    if (!ms.active) s += `<text class="empty-lbl" x="${W / 2}" y="${zeroY - 12}" text-anchor="middle">Brak wpisów w tym miesiącu</text>`;
    // strefy najechania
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
          : '<span class="muted">Brak wpisów — kliknij, aby dodać</span>');
        tip.hidden = false;
        const left = Math.min(Math.max(box.left - host.left + box.width / 2, 80), host.width - 80);
        tip.style.left = left + 'px';
        tip.style.top = '24px';
      });
      r.addEventListener('mouseleave', () => { tip.hidden = true; });
      r.addEventListener('click', () => openDay(r.dataset.k));
    });
  }

  function renderStats(ms) {
    const p = active();
    $('#statsFor').innerHTML = `Dla: <b>${esc(p.name)}</b> · ${MONTHS[view.m]} ${view.y}`;
    let h = '';

    if (!ms.active) {
      h += `<div class="empty"><div class="empty-ico">🗓️</div><p>Brak wpisów w tym miesiącu</p><span>Kliknij dowolny dzień w kalendarzu, aby dodać zarobek lub stratę.</span></div>`;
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
      h += ms.maxInc ? stat('Największy zarobek', money(ms.maxInc.amount), `${shortDate(ms.maxInc.k)} · ${esc(ms.maxInc.note || catInfo('income', ms.maxInc.cat)[2])}`, 'pos-t', ms.maxInc.k) : stat('Największy zarobek', '—');
      h += ms.maxLoss ? stat('Największa strata', money(ms.maxLoss.amount), `${shortDate(ms.maxLoss.k)} · ${esc(ms.maxLoss.note || catInfo('loss', ms.maxLoss.cat)[2])}`, 'neg-t', ms.maxLoss.k) : stat('Największa strata', '—');
      h += '</div>';

      h += catBlock('Skąd przyszło', 'income', ms.cats.income, ms.inc);
      h += catBlock('Na co poszło', 'loss', ms.cats.loss, ms.loss);

      const recent = [...ms.all].sort((a, b) => b.ts - a.ts).slice(0, 5);
      h += `<div class="sub-h">Ostatnio dodane</div><ul class="recent">` + recent.map((e) => {
        const c = catInfo(e.type, e.cat);
        return `<li><button data-open="${e.k}"><span class="ri ${e.type}">${c[1]}</span><span class="rt"><b>${esc(e.note || c[2])}</b><small>${shortDate(e.k)} · ${c[2]}</small></span><span class="ra ${e.type === 'income' ? 'pos-t' : 'neg-t'}">${e.type === 'income' ? '+' : '−'}${money(e.amount)}</span></button></li>`;
      }).join('') + '</ul>';
    }

    if (state.people.length > 1) {
      const ranking = state.people
        .map((pp) => ({ p: pp, net: monthStats(pp.id, view.y, view.m).net }))
        .sort((a, b) => b.net - a.net);
      h += `<div class="sub-h">Ranking grupy w tym miesiącu</div><div class="rank">` + ranking.map((r, i) =>
        `<button class="rank-row ${r.p.id === state.activeId ? 'me' : ''}" data-person="${esc(r.p.id)}"><span class="pos-n">${i === 0 && r.net > 0 ? '🏆' : i + 1}</span><span class="avatar" style="background:${r.p.color}">${esc(initials(r.p.name))}</span><span class="nm">${esc(r.p.name)}</span><b class="${r.net > 0 ? 'pos-t' : r.net < 0 ? 'neg-t' : ''}">${signed(r.net)}</b></button>`
      ).join('') + '</div>';
    }
    $('#stats').innerHTML = h;
  }

  function catBlock(title, type, cats, total) {
    const rows = Object.entries(cats).sort((a, b) => b[1] - a[1]).slice(0, 4);
    if (!rows.length) return '';
    const color = type === 'income' ? 'var(--pos)' : 'var(--neg)';
    return `<div class="sub-h">${title}</div><div class="cat-rows">` + rows.map(([id, sum]) => {
      const c = catInfo(type, id);
      const pct = Math.round((sum / total) * 100);
      return `<div class="cat-row"><span class="em">${c[1]}</span><div class="meta"><div><span>${c[2]}</span><span class="muted">${pct}%</span></div><div class="track"><i style="width:${pct}%;background:${color}"></i></div></div><b>${money(sum)}</b></div>`;
    }).join('') + '</div>';
  }

  /* ---------- modal dnia ---------- */
  const dayModal = $('#dayModal');
  const form = $('#entryForm');
  let modalDate = null;
  let entryType = 'income';
  let entryCat = 'praca';
  let editingId = null;

  function setType(t, keepCat = false) {
    entryType = t;
    form.dataset.type = t;
    $$('.seg button', form).forEach((b) => { const on = b.dataset.type === t; b.classList.toggle('active', on); b.setAttribute('aria-checked', on); });
    if (!keepCat || !CATS[t].some((c) => c[0] === entryCat)) entryCat = CATS[t][0][0];
    renderCats();
  }
  function renderCats() {
    $('#fCats').innerHTML = CATS[entryType].map((c) =>
      `<button type="button" role="radio" aria-checked="${c[0] === entryCat}" class="${c[0] === entryCat ? 'active' : ''}" data-cat="${c[0]}">${c[1]} ${c[2]}</button>`).join('');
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
    setType(entryType, true);
    renderDayModal();
    if (!dayModal.open) dayModal.showModal();
    setTimeout(() => $('#fAmount').focus(), 60);
  }

  function renderDayModal() {
    if (!modalDate) return;
    const { y, m, d } = parseKey(modalDate);
    const dt = new Date(y, m, d);
    const p = active();
    $('#dmEyebrow').innerHTML = `${cap(DOW[dt.getDay()])} · <span style="color:${p.color}">${esc(p.name)}</span>${modalDate === todayKey() ? ' · dziś' : ''}`;
    $('#dmTitle').textContent = `${d} ${MONTHS_GEN[m]} ${y}`;
    const list = daysOf()[modalDate] || [];
    const t = totals(list);
    $('#dmSummary').innerHTML = `
      <div><span>Zarobki</span><b class="pos-t">${money(t.inc)}</b></div>
      <div><span>Straty</span><b class="neg-t">${money(t.loss)}</b></div>
      <div><span>Bilans dnia</span><b class="${t.net > 0 ? 'pos-t' : t.net < 0 ? 'neg-t' : ''}">${signed(t.net)}</b></div>`;
    $('#dmCount').textContent = t.count ? `${t.count} ${plural(t.count, 'wpis', 'wpisy', 'wpisów')}` : '';
    $('#dmEntries').innerHTML = list.length
      ? list.map((e) => {
        const c = catInfo(e.type, e.cat);
        return `<li class="entry ${e.type} ${e.id === editingId ? 'editing' : ''}" data-id="${esc(e.id)}">
          <span class="ei">${c[1]}</span>
          <span class="et"><b>${c[2]}</b>${e.note ? `<small>${esc(e.note)}</small>` : `<small>${e.type === 'income' ? 'Zarobek' : 'Strata'}</small>`}</span>
          <span class="ea">${e.type === 'income' ? '+' : '−'}${money(e.amount)}</span>
          <span class="eb">
            <button type="button" class="edit" aria-label="Edytuj wpis" title="Edytuj"><svg viewBox="0 0 24 24"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg></button>
            <button type="button" class="del" aria-label="Usuń wpis" title="Usuń"><svg viewBox="0 0 24 24"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/></svg></button>
          </span></li>`;
      }).join('')
      : '<li class="none">Brak wpisów tego dnia — dodaj pierwszy powyżej.</li>';
  }

  function shiftDay(delta) {
    const { y, m, d } = parseKey(modalDate);
    const dt = new Date(y, m, d + delta);
    const k = dkey(dt.getFullYear(), dt.getMonth(), dt.getDate());
    if (dt.getMonth() !== view.m || dt.getFullYear() !== view.y) { view.y = dt.getFullYear(); view.m = dt.getMonth(); render(); }
    modalDate = k;
    resetForm();
    renderDayModal();
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const input = $('#fAmount');
    const g = parseAmount(input.value);
    if (!g) {
      input.classList.remove('shake'); void input.offsetWidth; input.classList.add('shake');
      toast('Podaj poprawną kwotę większą od zera');
      input.focus();
      return;
    }
    const note = $('#fNote').value.trim();
    const days = daysOf();
    const list = (days[modalDate] ||= []);
    if (editingId) {
      const it = list.find((x) => x.id === editingId);
      if (it) Object.assign(it, { type: entryType, amount: g, cat: entryCat, note });
      toast('✏️ Zapisano zmiany');
    } else {
      list.push({ id: uid(), type: entryType, amount: g, cat: entryCat, note, ts: Date.now() });
      toast(`${entryType === 'income' ? '✅ Dodano zarobek' : '🔻 Dodano stratę'} ${money(g)}`);
    }
    save();
    resetForm();
    render();
    renderDayModal();
    input.focus();
  });

  $('#dmEntries').addEventListener('click', (e) => {
    const li = e.target.closest('.entry');
    if (!li) return;
    const list = daysOf()[modalDate] || [];
    const idx = list.findIndex((x) => x.id === li.dataset.id);
    if (idx < 0) return;
    const it = list[idx];
    if (e.target.closest('.edit')) {
      editingId = it.id;
      entryCat = it.cat;
      setType(it.type, true);
      $('#fAmount').value = amountToInput(it.amount);
      $('#fNote').value = it.note;
      $('#fSubmit').textContent = 'Zapisz zmiany';
      $('#fCancelEdit').hidden = false;
      renderDayModal();
      $('#fAmount').focus();
    } else if (e.target.closest('.del')) {
      const k = modalDate, pid = state.activeId;
      list.splice(idx, 1);
      if (!list.length) delete daysOf()[k];
      if (editingId === it.id) resetForm();
      save(); render(); renderDayModal();
      toast('🗑️ Usunięto wpis', {
        action: 'Cofnij',
        onAction: () => {
          const l = (daysOf(pid)[k] ||= []);
          l.splice(Math.min(idx, l.length), 0, it);
          save(); render(); if (dayModal.open) renderDayModal();
        },
      });
    }
  });

  $$('.seg button', form).forEach((b) => b.addEventListener('click', () => { setType(b.dataset.type); $('#fAmount').focus(); }));
  $('#fCats').addEventListener('click', (e) => {
    const b = e.target.closest('[data-cat]');
    if (!b) return;
    entryCat = b.dataset.cat;
    renderCats();
  });
  $('#quickAmounts').addEventListener('click', (e) => {
    const b = e.target.closest('[data-add]');
    if (!b) return;
    const inp = $('#fAmount');
    const add = +b.dataset.add * 100;
    if (!add) { inp.value = ''; inp.focus(); return; }
    inp.value = amountToInput((parseAmount(inp.value) || 0) + add);
    inp.focus();
  });
  $('#fCancelEdit').addEventListener('click', () => { resetForm(); renderDayModal(); });
  $('#dmPrev').addEventListener('click', () => shiftDay(-1));
  $('#dmNext').addEventListener('click', () => shiftDay(1));
  dayModal.addEventListener('keydown', (e) => {
    if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); shiftDay(e.key === 'ArrowLeft' ? -1 : 1); }
  });

  /* ---------- osoby ---------- */
  const personModal = $('#personModal');
  let personMode = 'add';
  let personColor = PALETTE[0];

  function renderSwatches() {
    $('#pColors').innerHTML = PALETTE.map((c) =>
      `<button type="button" data-color="${c}" class="${c === personColor ? 'active' : ''}" style="background:${c}" aria-label="Kolor ${c}"></button>`).join('');
  }
  function openPersonModal(mode) {
    personMode = mode;
    const p = active();
    if (mode === 'add') {
      const used = new Set(state.people.map((x) => x.color));
      personColor = PALETTE.find((c) => !used.has(c)) || PALETTE[state.people.length % PALETTE.length];
      $('#pmTitle').textContent = 'Dodaj osobę';
      $('#pName').value = '';
      $('#pSubmit').textContent = 'Dodaj';
    } else {
      personColor = p.color;
      $('#pmTitle').textContent = `Zmień imię: ${p.name}`;
      $('#pName').value = p.name;
      $('#pSubmit').textContent = 'Zapisz';
    }
    renderSwatches();
    personModal.showModal();
    setTimeout(() => { $('#pName').focus(); $('#pName').select(); }, 60);
  }
  $('#pColors').addEventListener('click', (e) => {
    const b = e.target.closest('[data-color]');
    if (b) { personColor = b.dataset.color; renderSwatches(); }
  });
  $('#personForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const inp = $('#pName');
    const name = inp.value.trim().slice(0, 32);
    if (!name) { inp.classList.remove('shake'); void inp.offsetWidth; inp.classList.add('shake'); return; }
    if (personMode === 'add') {
      const p = { id: uid(), name, color: personColor };
      state.people.push(p);
      state.entries[p.id] = {};
      state.activeId = p.id;
      toast(`👋 Dodano osobę: ${name}`);
    } else {
      const p = active();
      p.name = name; p.color = personColor;
      toast('✏️ Zapisano zmiany');
    }
    save(); render();
    personModal.close();
  });

  $('#btnAddPerson').addEventListener('click', () => openPersonModal('add'));
  $('#btnRename').addEventListener('click', () => openPersonModal('rename'));
  $('#btnRemovePerson').addEventListener('click', async () => {
    if (state.people.length <= 1) return;
    const p = active();
    const cnt = Object.values(daysOf(p.id)).reduce((a, l) => a + l.length, 0);
    const ok = await confirmDialog({
      title: `Usunąć osobę „${p.name}”?`,
      text: cnt ? `Razem z nią zniknie ${cnt} ${plural(cnt, 'wpis', 'wpisy', 'wpisów')}. Tej operacji nie można cofnąć.` : 'Ta osoba nie ma żadnych wpisów.',
      ok: 'Usuń osobę',
    });
    if (!ok) return;
    state.people = state.people.filter((x) => x.id !== p.id);
    delete state.entries[p.id];
    state.activeId = state.people[0].id;
    save(); render();
    toast(`Usunięto osobę: ${p.name}`);
  });

  $('#peopleChips').addEventListener('click', (e) => {
    const b = e.target.closest('[data-id]');
    if (!b || b.dataset.id === state.activeId) return;
    state.activeId = b.dataset.id;
    save(); render();
  });

  /* ---------- potwierdzenie ---------- */
  const confirmModal = $('#confirmModal');
  function confirmDialog({ title, text, ok = 'Usuń', icon = '⚠️' }) {
    $('#cmTitle').textContent = title;
    $('#cmText').textContent = text;
    $('#cmOk').textContent = ok;
    $('#cmIco').textContent = icon;
    confirmModal.showModal();
    $('#cmCancel').focus();
    return new Promise((res) => {
      const done = (v) => { cleanup(); confirmModal.close(); res(v); };
      const yes = () => done(true), no = () => done(false), onClose = () => { cleanup(); res(false); };
      function cleanup() {
        $('#cmOk').removeEventListener('click', yes);
        $('#cmCancel').removeEventListener('click', no);
        confirmModal.removeEventListener('close', onClose);
      }
      $('#cmOk').addEventListener('click', yes);
      $('#cmCancel').addEventListener('click', no);
      confirmModal.addEventListener('close', onClose);
    });
  }

  /* ---------- dane / JSON ---------- */
  const dataModal = $('#dataModal');
  $('#btnData').addEventListener('click', () => {
    $('#dtText').value = JSON.stringify(state, null, 2);
    dataModal.showModal();
  });
  $('#dtCopy').addEventListener('click', async () => {
    const t = $('#dtText');
    try { await navigator.clipboard.writeText(t.value); }
    catch { t.select(); document.execCommand('copy'); }
    toast('📋 Skopiowano kod danych');
  });
  $('#dtDownload').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `kalendarz-finansowy-${todayKey()}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    toast('⬇️ Pobrano kopię zapasową');
  });
  $('#dtFile').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    $('#dtText').value = await f.text();
    e.target.value = '';
    importFromText();
  });
  $('#dtImport').addEventListener('click', importFromText);

  async function importFromText() {
    let next;
    try { next = normalize(JSON.parse($('#dtText').value)); }
    catch (err) { toast('❌ Niepoprawny kod: ' + (err.message || 'błąd JSON')); return; }
    const cnt = Object.values(next.entries).reduce((a, d) => a + Object.values(d).reduce((b, l) => b + l.length, 0), 0);
    const ok = await confirmDialog({
      title: 'Zastąpić obecne dane?',
      text: `Zostanie wczytanych ${next.people.length} ${plural(next.people.length, 'osoba', 'osoby', 'osób')} i ${cnt} ${plural(cnt, 'wpis', 'wpisy', 'wpisów')}. Obecne dane w tej przeglądarce zostaną nadpisane.`,
      ok: 'Importuj',
      icon: '📥',
    });
    if (!ok) return;
    state = next;
    save(); render();
    dataModal.close();
    toast('📥 Zaimportowano dane');
  }
  $('#dtReset').addEventListener('click', async () => {
    const ok = await confirmDialog({ title: 'Wyczyścić wszystko?', text: 'Wszystkie osoby i wpisy zostaną usunięte z tej przeglądarki. Najpierw warto pobrać kopię .json.', ok: 'Wyczyść' });
    if (!ok) return;
    state = defaultState();
    save(); render();
    dataModal.close();
    toast('Wyczyszczono dane');
  });

  /* ---------- motyw ---------- */
  const THEMES = ['light', 'dark', 'system'];
  const THEME_LABEL = { light: 'Jasny', dark: 'Ciemny', system: 'Systemowy' };
  const mq = matchMedia('(prefers-color-scheme: dark)');
  let themePref = (() => { try { return localStorage.getItem(THEME_KEY) || 'light'; } catch { return 'light'; } })();
  if (!THEMES.includes(themePref)) themePref = 'light';

  function applyTheme() {
    const t = themePref === 'system' ? (mq.matches ? 'dark' : 'light') : themePref;
    document.documentElement.dataset.theme = t;
    $('#themeLabel').textContent = `Motyw: ${THEME_LABEL[themePref]}`;
    $('meta[name="theme-color"]').setAttribute('content', t === 'dark' ? '#090b14' : '#f3f4fb');
  }
  $('#btnTheme').addEventListener('click', () => {
    themePref = THEMES[(THEMES.indexOf(themePref) + 1) % THEMES.length];
    try { localStorage.setItem(THEME_KEY, themePref); } catch {}
    applyTheme();
    toast(`🎨 Motyw: ${THEME_LABEL[themePref]}`);
  });
  mq.addEventListener?.('change', () => themePref === 'system' && applyTheme());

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

  $('#prevMonth').addEventListener('click', () => goMonth(-1));
  $('#nextMonth').addEventListener('click', () => goMonth(1));
  $('#btnToday').addEventListener('click', goToday);
  $('#btnAddToday').addEventListener('click', () => { goToday(); openDay(todayKey()); });
  $('#days').addEventListener('click', (e) => { const b = e.target.closest('[data-date]'); if (b) openDay(b.dataset.date); });
  $('#stats').addEventListener('click', (e) => {
    const o = e.target.closest('[data-open]');
    if (o) { openDay(o.dataset.open); return; }
    const p = e.target.closest('[data-person]');
    if (p && p.dataset.person !== state.activeId) { state.activeId = p.dataset.person; save(); render(); }
  });

  // zamykanie modali: przycisk X, klik w tło
  $$('dialog.modal').forEach((dlg) => {
    dlg.addEventListener('click', (e) => {
      if (e.target.closest('[data-close]')) { dlg.close(); return; }
      if (e.target === dlg) dlg.close(); // klik w przyciemnione tło
    });
  });

  // skróty klawiszowe
  document.addEventListener('keydown', (e) => {
    if (document.querySelector('dialog[open]')) return;
    if (e.target.closest('input, textarea, select') || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'ArrowLeft') goMonth(-1);
    else if (e.key === 'ArrowRight') goMonth(1);
    else if (e.key.toLowerCase() === 't') goToday();
    else if (e.key.toLowerCase() === 'n') { e.preventDefault(); goToday(); openDay(todayKey()); }
  });

  // synchronizacja między kartami przeglądarki
  window.addEventListener('storage', (e) => {
    if (e.key !== STORAGE_KEY) return;
    state = load(); render();
    if (dayModal.open) renderDayModal();
  });

  // gdy aplikacja jest otwarta przez północ — odśwież „dziś”
  let lastToday = todayKey();
  setInterval(() => { if (todayKey() !== lastToday) { lastToday = todayKey(); render(); } }, 60000);

  /* ---------- start ---------- */
  applyTheme();
  setType('income');
  render();
})();
