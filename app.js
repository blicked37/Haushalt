// Haushalt – gemeinsame Einkaufsliste und Vorrat (Kühlschrank, Tiefkühler, Vorrat)
import { firebaseConfig } from './config.js?v=2';

const VERSION = '9 (22.12.2026)';
const KAT = ['Obst & Gemüse', 'Brot', 'Kühlregal', 'Tiefkühl', 'Vorrat', 'Backen', 'Getränke', 'Drogerie & Haushalt', 'Sonstiges'];
const ORTE_STD = [{ id: 'k', name: 'Kühlschrank', icon: '🧊' }, { id: 't', name: 'Tiefkühler', icon: '❄️' }, { id: 'v', name: 'Vorrat', icon: '🥫' }];
const ORTE_DOC = 'einstellungen-orte'; // eigene Orte liegen als artikel/einstellungen-orte (kein Regel-Update nötig)
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ls = { get: (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { } }, del: k => { try { localStorage.removeItem(k); } catch { } } };

/* ---------- Hilfen ---------- */
const idOf = name => String(name).trim().toLowerCase()
  .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 100);
const cap = s => { s = String(s).trim().replace(/\s+/g, ' '); return s ? s[0].toUpperCase() + s.slice(1) : s; };
const katOf = s => { const t = String(s || '').trim().toLowerCase(); if (!t) return ''; return KAT.find(k => k.toLowerCase() === t) || KAT.find(k => k.toLowerCase().startsWith(t)) || (t.includes('drogerie') || t.includes('haushalt') ? 'Drogerie & Haushalt' : t.includes('obst') || t.includes('gemüse') ? 'Obst & Gemüse' : t.includes('tiefk') ? 'Tiefkühl' : ''); };
const orteList = () => { const o = S.artikel.get(ORTE_DOC)?.orte; return Array.isArray(o) && o.length ? o : ORTE_STD; };
const orteNames = () => orteList().map(o => o.name);
const ortIcon = n => orteList().find(o => o.name === n)?.icon || '📦';
const ortOf = s => { const t = String(s || '').trim().toLowerCase(); if (!t) return ''; const own = orteNames().find(n => n.toLowerCase() === t) || orteNames().find(n => t.length >= 3 && n.toLowerCase().startsWith(t)); if (own) return own; if (t.startsWith('kühls')) return 'Kühlschrank'; if (t.startsWith('tiefk') || t.startsWith('gefrier') || t.startsWith('froster') || t.startsWith('eisf')) return 'Tiefkühler'; if (t === 'vorrat' || t.startsWith('vorrats') || t.startsWith('speis') || t.startsWith('regal') || t.startsWith('schrank')) return 'Vorrat'; return ''; };
const defaultOrt = kat => { const n = orteNames(), w = kat === 'Kühlregal' ? 'Kühlschrank' : kat === 'Tiefkühl' ? 'Tiefkühler' : 'Vorrat'; return n.includes(w) ? w : n.find(x => /vorrat/i.test(x)) || n[0]; };
const mergeMenge = (a, b) => { a = String(a || '').trim(); b = String(b || '').trim(); if (!a) return b; if (!b) return a; return a + ' + ' + b; };
const today = () => new Date().toISOString().slice(0, 10);
const addDays = (d, n) => { const x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); };
const fmtDate = d => d ? d.slice(8, 10) + '.' + d.slice(5, 7) + '.' : '';
const katIdx = k => { const i = KAT.indexOf(k); return i < 0 ? KAT.length - 1 : i; };
const byName = (a, b) => a.name.localeCompare(b.name, 'de');

// „2 Bananen“, „500 g Pilze“, „2 Packungen Tofu“ → { menge, name }
const UNITS = 'kg|g|mg|liter|ml|cl|l|stück|stk|packungen|packung|pckg|pck|pkg|pack|dosen|dose|flaschen|flasche|becher|bund|gläser|glas|beutel|netze|netz|tüten|tüte|kisten|kiste|tafeln|tafel|scheiben|scheibe|köpfe|kopf|rollen|rolle|stangen|stange|el|tl|essl[öo]ffel|teel[öo]ffel|prisen|prise|msp|zehen|zehe|handvoll|tassen|tasse|schuss|spritzer|w[üu]rfel|blätter|blatt|zweige|zweig';
const RE_MENGE = new RegExp('^((?:\\d+(?:[.,]\\d+)?|½|¼|¾|ein(?:e|en)?|halbe?s?)\\s*(?:x\\s*)?(?:(?:' + UNITS + ')\\.?(?=\\s))?)\\s+(.+)$', 'i');
function splitMenge(txt) {
  txt = String(txt).trim().replace(/\s+/g, ' ');
  const m = RE_MENGE.exec(txt);
  if (m && /\d|½|¼|¾/.test(m[1])) return { menge: m[1].trim(), name: cap(m[2]) };
  return { menge: '', name: cap(txt) };
}

function neuerCode() {
  const r = new Uint32Array(20); crypto.getRandomValues(r);
  return Array.from(r, x => ALPHA[x % ALPHA.length]).join('');
}
const normCode = s => String(s || '').toUpperCase().split('').filter(c => ALPHA.includes(c)).join('');
const fmtCode = c => (c || '').replace(/(.{4})(?=.)/g, '$1 ');

/* ---------- Zustand ---------- */
const S = { einkauf: new Map(), vorrat: new Map(), artikel: new Map(), loaded: false }; // artikel: feste Infos je Artikel (Laden, Notiz)
let be = null, code = ls.get('ek_code', ''), stopListen = null;
let status = { pending: false, cache: true };
const hist = ls.get('ek_hist', {}); // id → { name, kategorie, ort } (nur auf diesem Gerät, für Vorschläge)
function remember(d) {
  if (!d?.name) return; const id = idOf(d.name); if (!id) return;
  const h = hist[id] || (hist[id] = {}); h.name = d.name; if (d.kategorie) h.kategorie = d.kategorie; if (d.ort) h.ort = d.ort; h.t = Date.now();
}
let histTimer = 0; const saveHist = () => { clearTimeout(histTimer); histTimer = setTimeout(() => ls.set('ek_hist', hist), 500); };

/* ---------- Schreiben mit Rückgängig ---------- */
function commit(ops, undoText) {
  if (!be || !code || !ops.length) return;
  let undoOps = null;
  if (undoText) {
    const seen = new Set(); undoOps = [];
    for (const o of ops) {
      const k = o.col + '/' + o.id; if (seen.has(k)) continue; seen.add(k);
      const prev = S[o.col].get(o.id);
      if (prev) { const { geaendert, ...data } = prev; undoOps.push({ t: 'set', col: o.col, id: o.id, data }); }
      else undoOps.push({ t: 'del', col: o.col, id: o.id });
    }
  }
  applyLocal(ops);
  be.commit(code, ops).catch(e => toast('Speichern fehlgeschlagen: ' + (e.code || e.message)));
  if (undoText) toast(undoText, () => { applyLocal(undoOps); be.commit(code, undoOps).catch(e => toast('Rückgängig fehlgeschlagen: ' + (e.code || e.message))); });
}
// sofort sichtbar machen (Firebase meldet lokale Änderungen ohnehin gleich per onSnapshot – das hier ist nur die Sicherheit)
function applyLocal(ops) {
  for (const o of ops) {
    if (o.t === 'del') S[o.col].delete(o.id);
    else S[o.col].set(o.id, o.merge ? { ...(S[o.col].get(o.id) || {}), ...o.data } : { ...o.data });
  }
  render();
}

/* ---------- Toast ---------- */
let toastTimer = 0;
function toast(msg, undo) {
  $('toastTxt').textContent = msg; $('toastUndo').hidden = !undo; $('toast').hidden = false;
  $('toastUndo').onclick = () => { $('toast').hidden = true; undo && undo(); };
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').hidden = true; }, undo ? 7000 : 3500);
}

/* ---------- Einkauf ---------- */
function addEinkauf(text) {
  const parts = String(text).split(/[,\n;]+/).map(s => s.trim()).filter(Boolean);
  const ops = []; const seen = new Map();
  for (const p of parts) {
    const { menge, name } = splitMenge(p); const id = idOf(name); if (!id) continue;
    if (seen.has(id)) { const o = seen.get(id); o.data.menge = mergeMenge(o.data.menge, menge); continue; }
    const ex = S.einkauf.get(id); let o;
    if (ex && !ex.erledigt) o = { t: 'set', col: 'einkauf', id, merge: true, data: { menge: mergeMenge(ex.menge, menge) } };
    else if (ex) o = { t: 'set', col: 'einkauf', id, merge: true, data: { erledigt: false, menge: menge || ex.menge || '' } };
    else {
      const h = hist[id], v = S.vorrat.get(id);
      o = { t: 'set', col: 'einkauf', id, data: { name: h?.name && !/\d/.test(name) ? h.name : name, menge, kategorie: S.artikel.get(id)?.kategorie || h?.kategorie || v?.kategorie || 'Sonstiges', erledigt: false } };
    }
    seen.set(id, o); ops.push(o);
  }
  ops.forEach(o => o.data.name && remember(o.data)); saveHist();
  commit(ops);
  return ops.length;
}
function toggle(id) { const it = S.einkauf.get(id); if (it) commit([{ t: 'set', col: 'einkauf', id, merge: true, data: { erledigt: !it.erledigt } }]); }

function einkaufFertig() {
  const done = [...S.einkauf.entries()].filter(([, it]) => it.erledigt);
  if (!done.length) { toast('Noch nichts abgehakt.'); return; }
  const ops = [];
  for (const [id, it] of done) {
    const v = S.vorrat.get(id);
    if (v) ops.push({ t: 'set', col: 'vorrat', id, merge: true, data: { menge: v.immerDa && !v.menge ? (it.menge || '') : mergeMenge(v.menge, it.menge) } });
    else ops.push({ t: 'set', col: 'vorrat', id, data: { name: it.name, menge: it.menge || '', kategorie: it.kategorie || 'Sonstiges', ort: hist[id]?.ort || defaultOrt(it.kategorie), immerDa: false } });
    ops.push({ t: 'del', col: 'einkauf', id });
  }
  commit(ops, done.length + (done.length === 1 ? ' Artikel' : ' Artikel') + ' in den Vorrat verschoben.');
}

/* ---------- Zuhause ---------- */
function addVorrat(text, ort) {
  const parts = String(text).split(/[,\n;]+/).map(s => s.trim()).filter(Boolean); const ops = [];
  for (const p of parts) {
    const { menge, name } = splitMenge(p); const id = idOf(name); if (!id) continue;
    const ex = S.vorrat.get(id);
    if (ex) ops.push({ t: 'set', col: 'vorrat', id, merge: true, data: { menge: mergeMenge(ex.menge, menge), ...(ex.immerDa ? {} : { ort }) } });
    else { const kat = hist[id]?.kategorie || S.einkauf.get(id)?.kategorie || 'Sonstiges'; ops.push({ t: 'set', col: 'vorrat', id, data: { name: hist[id]?.name && !/\d/.test(name) ? hist[id].name : name, menge, kategorie: kat, ort, immerDa: false } }); }
  }
  ops.forEach(o => o.data.name && remember(o.data)); saveHist();
  commit(ops); return ops.length;
}
function istLeer(id) {
  const v = S.vorrat.get(id); if (!v) return; const ops = [];
  const e = S.einkauf.get(id);
  if (!e) ops.push({ t: 'set', col: 'einkauf', id, data: { name: v.name, menge: '', kategorie: v.kategorie || 'Sonstiges', erledigt: false } });
  else if (e.erledigt) ops.push({ t: 'set', col: 'einkauf', id, merge: true, data: { erledigt: false } });
  if (v.immerDa) ops.push({ t: 'set', col: 'vorrat', id, merge: true, data: { menge: '' } });
  else ops.push({ t: 'del', col: 'vorrat', id });
  commit(ops, v.name + ' steht auf der Einkaufsliste.');
}
function aufgebraucht(id) { const v = S.vorrat.get(id); if (v) commit([{ t: 'del', col: 'vorrat', id }], v.name + ' entfernt.'); }

/* ---------- Text-Format ---------- */
// „Lidl, Edeka“ / „Lidl; Edeka“ / „Lidl/Edeka“ / "Lidl" "Edeka" → ['Lidl', 'Edeka']
const splitLaeden = t => [...new Set(String(t || '').split(/[,;/|"„“]+|\s+(?:und|oder|&)\s+/i).map(x => cap(x.trim())).filter(Boolean))];
const normLaeden = t => splitLaeden(t).join(', ');
// Infos zu einem Artikel: eigener Eintrag + alle Vorlieben (stichwort), deren Begriff im Namen steckt (z. B. „schnitzel“ in „vegane-schnitzel“)
function infoFor(id) {
  const out = { laeden: [], notizen: [], quellen: [] }; let eigene = false;
  const add = (a, k) => { const l = splitLaeden(a.laden); if (l.length && !eigene) { for (const x of l) if (!out.laeden.includes(x)) out.laeden.push(x); if (k === id) eigene = true; } if (a.notiz && !out.notizen.includes(a.notiz)) out.notizen.push(a.notiz); out.quellen.push(k); };
  const own = S.artikel.get(id); if (own) add(own, id);
  S.artikel.forEach((a, k) => { if (a.stichwort && k !== id && k.length >= 3 && id.includes(k)) add(a, k); });
  return out;
}
const info = x => { const i = infoFor(idOf(x.name)); const t = [i.laeden.length ? 'bei ' + i.laeden.join(' oder ') : '', ...i.notizen].filter(Boolean).join(', '); return t ? ' [' + t.replace(/[\[\]\n]/g, ' ') + ']' : ''; };
function exportText(which) {
  const out = [];
  const vor = [...S.vorrat.values()];
  if (which !== 'einkauf') {
    out.push('# Zuhause');
    const on = orteNames(); for (const o of [...on, '']) vor.filter(v => !v.immerDa && (o ? (v.ort || on[0]) === o : !on.includes(v.ort || on[0]))).sort((a, b) => katIdx(a.kategorie) - katIdx(b.kategorie) || byName(a, b))
      .forEach(v => out.push([v.name, v.menge || '', v.kategorie || '', v.ort || on[0]].join('; ') + (v.haltbarBis ? ' (haltbar bis ' + fmtDate(v.haltbarBis) + ')' : '') + info(v)));
    out.push('# Grundvorrat');
    vor.filter(v => v.immerDa).sort(byName).forEach(v => out.push(v.name + info(v)));
  }
  if (which !== 'bestand') {
    out.push('# Einkauf');
    [...S.einkauf.values()].filter(e => !e.erledigt).sort((a, b) => katIdx(a.kategorie) - katIdx(b.kategorie) || byName(a, b))
      .forEach(e => out.push([e.name, e.menge || '', e.kategorie || ''].join('; ') + info(e)));
  }
  return out.join('\n');
}
function parseText(txt) {
  const res = { zuhause: [], grund: [], einkauf: [] }; let sec = 'einkauf';
  for (let line of String(txt).split(/\r?\n/)) {
    line = line.trim(); if (!line) continue;
    if (line.startsWith('#')) {
      const h = line.replace(/^#+/, '').trim().toLowerCase();
      sec = h.startsWith('zuhause') || h.startsWith('bestand') || h.startsWith('kühl') ? 'zuhause' : h.startsWith('grund') ? 'grund' : 'einkauf'; continue;
    }
    line = line.replace(/^[-*•]\s*/, '').replace(/\s*\[[^\]]*\]\s*$/, '').replace(/\s*\(haltbar bis [^)]*\)\s*$/i, '');
    const p = line.split(';').map(s => s.trim());
    const name = cap(p[0]); if (!idOf(name)) continue;
    let menge = '', kategorie = '', ort = '';
    const rest = p.slice(1);
    if (sec === 'einkauf') {
      if (rest.length >= 2) { menge = rest[0]; kategorie = katOf(rest[1]); }
      else if (rest.length === 1) { if (katOf(rest[0])) kategorie = katOf(rest[0]); else menge = rest[0]; }
    } else {
      if (rest.length >= 3) { menge = rest[0]; kategorie = katOf(rest[1]); ort = ortOf(rest[2]); }
      else if (rest.length === 2) { ort = ortOf(rest[1]); if (katOf(rest[0]) && !ort) { kategorie = katOf(rest[0]); ort = ortOf(rest[1]); } else if (ort && katOf(rest[0])) kategorie = katOf(rest[0]); else menge = rest[0]; if (!ort && !kategorie) kategorie = katOf(rest[1]); }
      else if (rest.length === 1) { if (ortOf(rest[0])) ort = ortOf(rest[0]); else if (katOf(rest[0])) kategorie = katOf(rest[0]); else menge = rest[0]; }
    }
    if (!kategorie) kategorie = hist[idOf(name)]?.kategorie || S.vorrat.get(idOf(name))?.kategorie || S.einkauf.get(idOf(name))?.kategorie || 'Sonstiges';
    if (sec !== 'einkauf' && !ort) ort = sec === 'grund' ? 'Vorrat' : defaultOrt(kategorie);
    res[sec].push({ name, menge, kategorie, ort });
  }
  return res;
}
function importOps(p) {
  const ops = [];
  for (const it of [...p.zuhause, ...p.grund.map(x => ({ ...x, immerDa: true }))]) {
    const id = idOf(it.name), ex = S.vorrat.get(id);
    const data = { name: it.name, kategorie: it.kategorie, ort: it.ort, immerDa: !!it.immerDa || !!ex?.immerDa };
    if (it.menge || !ex) data.menge = it.menge || '';
    ops.push({ t: 'set', col: 'vorrat', id, merge: true, data });
  }
  for (const it of p.einkauf) ops.push({ t: 'set', col: 'einkauf', id: idOf(it.name), merge: true, data: { name: it.name, menge: it.menge, kategorie: it.kategorie, erledigt: false } });
  ops.forEach(o => remember(o.data)); saveHist();
  return ops;
}

/* ---------- Rendern ---------- */
let tab = ls.get('ek_tab', 'einkauf'), suche = '', ladenFilter = '';
function render() {
  if (!$('main')) return;
  document.querySelectorAll('.nav button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
  ['einkauf', 'zuhause', 'rezepte', 'mehr'].forEach(t => { $('pg-' + t).hidden = t !== tab; });
  renderStatus();
  if (tab === 'einkauf') renderEinkauf(); else if (tab === 'zuhause') renderZuhause(); else if (tab === 'rezepte') renderRezepte(); else renderMehr();
  if (sheetOpen === 'rview' && rview) drawRview();
}
function renderStatus() {
  const off = !navigator.onLine || (status.cache && !S.loaded);
  const st = !navigator.onLine ? (status.pending ? 'offline – Änderungen werden nachgeholt' : 'offline') : status.pending ? 'Änderungen werden gesendet …' : status.cache ? 'verbinde …' : 'verbunden';
  $('dot').className = 'dot ' + (!navigator.onLine ? 'off' : status.pending || status.cache ? 'wait' : 'ok');
  $('dot').title = st; if ($('stTxt')) $('stTxt').textContent = st; void off;
}
function infoHTML(id) { const i = infoFor(id); return i.laeden.map(l => `<span class="laden">📍 ${esc(l)}</span>`).join('') + i.notizen.map(n => `<span class="notiz">📝 ${esc(n)}</span>`).join(''); }
function itemRow(col, id, it, extra = '') {
  const done = col === 'einkauf' && it.erledigt;
  const bis = it.haltbarBis ? `<span class="bis ${it.haltbarBis < today() ? 'weg' : it.haltbarBis <= addDays(today(), 3) ? 'bald' : ''}">bis ${esc(fmtDate(it.haltbarBis))}</span>` : '';
  extra += infoHTML(id);
  return `<li class="it${done ? ' done' : ''}" data-col="${col}" data-id="${esc(id)}">
    ${col === 'einkauf' ? `<button class="chk" data-act="toggle" aria-label="${done ? 'Haken entfernen' : 'Abhaken'}">${done ? '✓' : ''}</button>` : ''}
    <button class="itx" data-act="${col === 'einkauf' ? 'toggle' : 'edit'}"><span class="nm">${esc(it.name)}</span>${it.menge ? `<span class="mg">${esc(it.menge)}</span>` : ''}${bis}${extra}</button>
    <button class="more" data-act="edit" aria-label="Bearbeiten">⋯</button></li>`;
}
function renderEinkauf() {
  const alle = [...S.einkauf.entries()].map(([id, it]) => ({ id, ...it }));
  const laeden = [...new Set(alle.flatMap(x => infoFor(x.id).laeden))].sort((a, b) => a.localeCompare(b, 'de'));
  if (ladenFilter && !laeden.includes(ladenFilter)) ladenFilter = '';
  $('ekLaeden').hidden = !laeden.length;
  $('ekLaeden').innerHTML = laeden.length ? [['', 'Alle'], ...laeden.map(l => [l, '📍 ' + l])].map(([v, t]) => `<button data-laden="${esc(v)}" class="${v === ladenFilter ? 'on' : ''}">${esc(t)}</button>`).join('') : '';
  const all = ladenFilter ? alle.filter(x => { const l = infoFor(x.id).laeden; return !l.length || l.includes(ladenFilter); }) : alle;
  const open = all.filter(x => !x.erledigt), done = all.filter(x => x.erledigt).sort(byName);
  let h = '';
  if (ladenFilter) h += `<p class="hint">Zeigt Artikel für ${esc(ladenFilter)} und alle ohne festen Laden.</p>`;
  if (!all.length) h += `<p class="leer">${S.loaded ? 'Die Einkaufsliste ist leer. Oben eintippen, mehrere mit Komma trennen.' : 'Lade …'}</p>`;
  for (const k of KAT) {
    const g = open.filter(x => (KAT.includes(x.kategorie) ? x.kategorie : 'Sonstiges') === k).sort(byName);
    if (g.length) h += `<h3>${esc(k)} <small>${g.length}</small></h3><ul class="list">${g.map(x => itemRow('einkauf', x.id, x)).join('')}</ul>`;
  }
  if (done.length) h += `<h3 class="dh">Im Wagen <small>${done.length}</small></h3><ul class="list">${done.map(x => itemRow('einkauf', x.id, x)).join('')}</ul>`;
  $('ekList').innerHTML = h;
  $('btnFertig').hidden = !done.length; $('btnFertig').textContent = `✔ Einkauf fertig (${done.length} in den Vorrat)`;
  $('ekCount').textContent = open.length ? open.length + ' offen' : '';
  renderSugg();
}
function renderSugg() {
  const v = $('ekIn').value, last = v.split(/[,\n]/).pop().trim();
  const box = $('ekSugg');
  if (last.length < 1) { box.innerHTML = ''; box.hidden = true; return; }
  const q = splitMenge(last).name.toLowerCase();
  const cand = new Map();
  const add = (id, name, kat, rank) => { if (!id || !name) return; const n = name.toLowerCase(); if (!n.includes(q)) return; const r = (n.startsWith(q) || n.split(/\s+/).some(w => w.startsWith(q)) ? 0 : 1) + rank; const c = cand.get(id); if (!c || c.r > r) cand.set(id, { id, name, kat: kat || c?.kat, r }); };
  S.artikel.forEach((a, id) => { if (a.laden || a.notiz) add(id, a.name, hist[id]?.kategorie || S.vorrat.get(id)?.kategorie, 0); }); // Vorlieben und gespeicherte Artikel zuerst
  Object.entries(hist).sort((a, b) => (b[1].t || 0) - (a[1].t || 0)).forEach(([id, h]) => add(id, h.name, h.kategorie, 0.5));
  S.vorrat.forEach((x, id) => add(id, x.name, x.kategorie, 0.5));
  const list = [...cand.values()].filter(c => !(S.einkauf.get(c.id) && !S.einkauf.get(c.id).erledigt)).sort((a, b) => a.r - b.r || a.name.length - b.name.length).slice(0, 8);
  box.innerHTML = list.map(c => { const i = infoFor(c.id); const tip = [i.laeden.length ? '📍 ' + i.laeden.join(', ') : '', i.notizen[0] || ''].filter(Boolean).join(' · ');
    return `<button data-sugg="${esc(c.name)}"><b>${esc(c.name)}</b>${tip ? `<small>${esc(tip.length > 40 ? tip.slice(0, 38) + '…' : tip)}</small>` : c.kat ? `<small>${esc(c.kat)}</small>` : ''}</button>`; }).join('');
  box.hidden = !list.length;
}
function renderZuhause() {
  const q = suche.trim().toLowerCase();
  const all = [...S.vorrat.entries()].map(([id, it]) => ({ id, ...it })).filter(x => !q || x.name.toLowerCase().includes(q));
  const normal = all.filter(x => !x.immerDa), grund = all.filter(x => x.immerDa).sort(byName);
  const grenze = addDays(today(), 3);
  const bald = normal.filter(x => x.haltbarBis && x.haltbarBis <= grenze).sort((a, b) => a.haltbarBis.localeCompare(b.haltbarBis));
  const sort = (a, b) => (a.haltbarBis || '9999').localeCompare(b.haltbarBis || '9999') || katIdx(a.kategorie) - katIdx(b.kategorie) || byName(a, b);
  let h = '';
  if (!all.length) h = `<p class="leer">${q ? 'Nichts gefunden.' : S.loaded ? 'Noch nichts eingetragen. Oben hinzufügen oder unter „Mehr“ Text einfügen.' : 'Lade …'}</p>`;
  if (bald.length) h += `<details class="blk baldb" open><summary>⏰ Bald aufbrauchen <small>${bald.length} Artikel</small></summary><ul class="list">${bald.map(x => itemRow('vorrat', x.id, x, `<span class="ort">${esc(x.ort || '')}</span>`)).join('')}</ul></details>`;
  const on = orteNames(), zu = ls.get('ek_zu', []);
  for (const o of [...on, '']) {
    const g = normal.filter(x => (o ? (x.ort || on[0]) === o : !on.includes(x.ort || on[0])) && !bald.includes(x)).sort(sort);
    if (!g.length && (q || !o)) continue;
    const open = !!q || !zu.includes(o);
    h += `<details class="ortg blk${g.length ? '' : ' leer'}" data-ort="${esc(o)}" ${open ? 'open' : ''}><summary>${o ? ortIcon(o) + ' ' + esc(o) : '📦 Ohne Ort'} <small>${g.length ? g.length + (g.length === 1 ? ' Artikel' : ' Artikel') : 'leer'}</small></summary>${g.length ? `<ul class="list">${g.map(x => itemRow('vorrat', x.id, x)).join('')}</ul>` : ''}</details>`;
  }
  if (grund.length) {
    const open = ls.get('ek_grund', false) || !!q;
    h += `<details class="grund blk" ${open ? 'open' : ''}><summary>Grundvorrat <small>${grund.length} · immer im Haus</small></summary><ul class="list">${grund.map(x => {
      const auf = S.einkauf.get(x.id) && !S.einkauf.get(x.id).erledigt;
      return `<li class="it" data-col="vorrat" data-id="${esc(x.id)}"><button class="itx" data-act="edit"><span class="nm">${esc(x.name)}</span>${auf ? '<span class="auf">🛒 auf der Liste</span>' : ''}${infoHTML(x.id)}</button>${auf ? '' : '<button class="leerb" data-act="leer">Ist leer</button>'}<button class="more" data-act="edit" aria-label="Bearbeiten">⋯</button></li>`;
    }).join('')}</ul></details>`;
  }
  $('zhList').innerHTML = h;
  const g = $('zhList').querySelector('details.grund'); if (g) g.addEventListener('toggle', () => { if (!q) ls.set('ek_grund', g.open); });
  $('zhList').querySelectorAll('details.ortg').forEach(d => d.addEventListener('toggle', () => { if (q) return; const z = new Set(ls.get('ek_zu', [])); d.open ? z.delete(d.dataset.ort) : z.add(d.dataset.ort); ls.set('ek_zu', [...z]); }));
  const cur = $('zhOrt').value; $('zhOrt').innerHTML = orteList().map(o => `<option value="${esc(o.name)}" ${o.name === cur ? 'selected' : ''}>${esc(o.icon + ' ' + o.name)}</option>`).join('');
  $('zhCount').textContent = normal.length ? normal.length + ' Artikel' : '';
}
function renderVorl() {
  const list = [...S.artikel.entries()].map(([id, a]) => ({ id, ...a })).filter(a => a.laden || a.notiz).sort((a, b) => (b.stichwort ? 1 : 0) - (a.stichwort ? 1 : 0) || byName(a, b));
  $('vorlList').innerHTML = list.length ? `<ul class="list">${list.map(a => `<li class="it" data-vorl="${esc(a.id)}"><button class="itx" data-act="vedit"><span class="nm">${esc(a.name)}</span>${a.stichwort ? '<span class="ort">alles mit „' + esc(a.name) + '“</span>' : ''}${splitLaeden(a.laden).map(l => `<span class="laden">📍 ${esc(l)}</span>`).join('')}${a.notiz ? `<span class="notiz">📝 ${esc(a.notiz)}</span>` : ''}</button><button class="more" data-act="vedit" aria-label="Bearbeiten">⋯</button></li>`).join('')}</ul>` : '<p class="hint">Noch keine Vorlieben.</p>';
}
let vedit = null;
function openVorl(id) {
  const a = id ? S.artikel.get(id) : null; vedit = id || null;
  $('vName').value = a?.name || ''; $('vName').disabled = !!a; $('vStich').checked = a ? !!a.stichwort : true;
  $('vLaden').value = a?.laden || ''; $('vNotiz').value = a?.notiz || ''; $('vDel').hidden = !a;
  $('vKat').innerHTML = '<option value="">– keine –</option>' + KAT.map(k => `<option ${k === a?.kategorie ? 'selected' : ''}>${esc(k)}</option>`).join('');
  $('vTitle').textContent = a ? 'Vorliebe bearbeiten' : 'Neue Vorliebe';
  $('ladenList2').innerHTML = $('ladenList').innerHTML || ['Lidl', 'Aldi', 'Rewe', 'Edeka', 'Kaufland', 'Netto', 'Penny', 'dm', 'Rossmann'].map(l => `<option value="${l}">`).join('');
  openSheet('vorl');
}
function saveVorl() {
  const name = cap($('vName').value), id = vedit || idOf(name);
  if (!id) { toast('Bitte einen Begriff eingeben.'); return; }
  if ($('vStich').checked && id.length < 3) { toast('Für „alles mit …“ bitte mindestens 3 Buchstaben.'); return; }
  const laden = normLaeden($('vLaden').value), notiz = $('vNotiz').value.trim();
  if (!laden && !notiz) { toast('Bitte Laden oder Notiz eintragen.'); return; }
  commit([{ t: 'set', col: 'artikel', id, merge: true, data: { name: S.artikel.get(id)?.name || name, laden, notiz, kategorie: $('vKat').value, stichwort: $('vStich').checked } }]);
  closeSheet(); toast('Vorliebe gespeichert.');
}
function renderMehr() {
  renderVorl();
  $('codeTxt').textContent = fmtCode(code);
  $('verTxt').textContent = 'Version ' + VERSION + (be ? ' · ' + (be.kind === 'firebase' ? 'Firebase' : 'Testspeicher') : '');
  $('cnt').textContent = `${S.vorrat.size} Artikel zu Hause, ${[...S.einkauf.values()].filter(e => !e.erledigt).length} auf der Einkaufsliste`;
  document.querySelectorAll('#themeSeg button').forEach(b => b.classList.toggle('on', b.dataset.theme === ls.get('ek_theme', 'auto')));
}

/* ---------- Eigene Orte ---------- */
let orteEdit = [];
function openOrte() { orteEdit = orteList().map(o => ({ ...o, alt: o.name })); drawOrte(); openSheet('orte'); }
function drawOrte() {
  $('orteList').innerHTML = orteEdit.map((o, i) => {
    const n = [...S.vorrat.values()].filter(v => !v.immerDa && (v.ort || orteNames()[0]) === (o.alt || '\u0000')).length;
    return `<div class="orow" data-i="${i}"><input class="in oic" value="${esc(o.icon)}" maxlength="4" aria-label="Symbol"><input class="in onm" value="${esc(o.name)}" maxlength="30" aria-label="Name"><small>${n || ''}</small>
      <button class="x" data-o="up" aria-label="Nach oben" ${i ? '' : 'disabled'}>▲</button><button class="x" data-o="down" aria-label="Nach unten" ${i < orteEdit.length - 1 ? '' : 'disabled'}>▼</button><button class="x" data-o="del" aria-label="Löschen">🗑</button></div>`;
  }).join('');
  const keep = $('orteTarget').value; $('orteTarget').innerHTML = orteEdit.map(o => `<option ${o.name === keep ? 'selected' : ''}>${esc(o.name)}</option>`).join('');
}
function readOrte() { $('orteList').querySelectorAll('.orow').forEach(r => { const o = orteEdit[+r.dataset.i]; o.icon = r.querySelector('.oic').value.trim() || '📦'; o.name = cap(r.querySelector('.onm').value) || o.name; }); }
function saveOrte() {
  readOrte();
  const names = orteEdit.map(o => o.name.toLowerCase()); if (new Set(names).size !== names.length) { toast('Zwei Orte heißen gleich.'); return; }
  const ziel = orteEdit.find(o => o.name === $('orteTarget').value)?.name || orteEdit[0].name;
  const ren = new Map(orteEdit.filter(o => o.alt && o.alt !== o.name).map(o => [o.alt, o.name]));
  const bleibt = new Set(orteEdit.filter(o => o.alt).map(o => o.alt)), ops = [];
  const altErst = orteNames()[0];
  S.vorrat.forEach((v, id) => {
    const cur = v.ort || altErst; let neu = null;
    if (ren.has(cur)) neu = ren.get(cur); else if (!bleibt.has(cur) && !v.immerDa) neu = ziel;
    if (neu && neu !== v.ort) ops.push({ t: 'set', col: 'vorrat', id, merge: true, data: { ort: neu } });
  });
  ops.unshift({ t: 'set', col: 'artikel', id: ORTE_DOC, data: { name: 'Orte (Einstellung)', orte: orteEdit.map(({ id, name, icon }) => ({ id, name, icon })) } });
  closeSheet(); commit(ops, 'Orte gespeichert' + (ops.length > 1 ? ', ' + (ops.length - 1) + ' Artikel umsortiert.' : '.'));
}

/* ---------- Rezepte (liegen als artikel/rezept-… mit typ 'rezept', Kategorien in artikel/einstellungen-rezeptkategorien) ---------- */
const RKAT_DOC = 'einstellungen-rezeptkategorien';
const RKAT_STD = [{ id: 'vor', name: 'Vorspeisen', icon: '🥗' }, { id: 'haupt', name: 'Hauptgerichte', icon: '🍝' }, { id: 'nach', name: 'Nachspeisen', icon: '🍰' }, { id: 'drink', name: 'Getränke', icon: '🍹' }];
const rkatList = () => { const k = S.artikel.get(RKAT_DOC)?.kategorien; return Array.isArray(k) && k.length ? k : RKAT_STD; };
const rezepte = () => [...S.artikel.entries()].filter(([, a]) => a.typ === 'rezept').map(([id, a]) => ({ id, ...a }));
const zuHause = name => { const id = idOf(name), v = S.vorrat.get(id); if (v) return true; for (const [vid, x] of S.vorrat) if (!x.immerDa && vid.length >= 3 && (id.includes(vid) || vid.includes(id))) return true; return S.vorrat.get(id)?.immerDa || false; };
const aufListe = name => { const e = S.einkauf.get(idOf(name)); return !!e && !e.erledigt; };
let rkat = ls.get('ek_rkat', ''), rsuche = '';
function renderRezepte() {
  const ks = rkatList(); if (rkat && !ks.some(k => k.id === rkat)) rkat = '';
  $('rzKats').innerHTML = [['', 'Alle'], ...ks.map(k => [k.id, k.icon + ' ' + k.name])].map(([v, t]) => `<button data-rk="${esc(v)}" class="${v === rkat ? 'on' : ''}">${esc(t)}</button>`).join('');
  const q = rsuche.trim().toLowerCase();
  const list = rezepte().filter(r => (!rkat || r.kat === rkat) && (!q || r.name.toLowerCase().includes(q) || (r.zutaten || []).some(z => z.name.toLowerCase().includes(q)))).sort(byName);
  let h = '';
  if (!list.length) h = `<p class="leer">${q ? 'Nichts gefunden.' : S.loaded ? 'Noch keine Rezepte' + (rkat ? ' in dieser Kategorie' : '') + '. Mit „＋ Rezept“ anlegen.' : 'Lade …'}</p>`;
  const groups = rkat ? [ks.find(k => k.id === rkat)] : [...ks, { id: '', name: 'Ohne Kategorie', icon: '📖' }];
  for (const k of groups) {
    const g = list.filter(r => k.id ? r.kat === k.id : !ks.some(x => x.id === r.kat)); if (!g.length) continue;
    h += `<h3>${esc(k.icon + ' ' + k.name)} <small>${g.length}</small></h3><ul class="list">${g.map(r => {
      const z = r.zutaten || [], da = z.filter(x => zuHause(x.name)).length;
      return `<li class="it" data-rz="${esc(r.id)}"><button class="itx" data-act="rview"><span class="nm">${esc(r.name)}</span><span class="mg">${z.length ? da + ' von ' + z.length + ' Zutaten da' : 'keine Zutaten'}</span>${r.portionen ? `<span class="ort">${esc(r.portionen)} Portionen</span>` : ''}</button><button class="more" data-act="redit" aria-label="Bearbeiten">⋯</button></li>`;
    }).join('')}</ul>`;
  }
  $('rzList').innerHTML = h;
}
// Ansicht: Zutaten zum Ankreuzen → Einkaufszettel
let rview = null, rsel = new Set();
function openRview(id) { const r = S.artikel.get(id); if (!r) return; rview = id; rsel = new Set((r.zutaten || []).map((z, i) => !zuHause(z.name) && !aufListe(z.name) ? i : -1).filter(i => i >= 0)); drawRview(); openSheet('rview'); }
function drawRview() {
  const r = S.artikel.get(rview); if (!r) { closeSheet(); return; }
  const k = rkatList().find(x => x.id === r.kat);
  $('rvTitle').textContent = r.name;
  $('rvMeta').textContent = [k ? k.icon + ' ' + k.name : '', r.portionen ? r.portionen + ' Portionen' : ''].filter(Boolean).join(' · ');
  const z = r.zutaten || [];
  $('rvZutaten').innerHTML = z.length ? `<ul class="list">${z.map((x, i) => {
    const da = zuHause(x.name), auf = aufListe(x.name);
    return `<li class="it${rsel.has(i) ? '' : ' off'}" data-zi="${i}"><button class="chk${rsel.has(i) ? ' sel' : ''}" aria-label="${rsel.has(i) ? 'Nicht mitnehmen' : 'Auf den Einkaufszettel'}">${rsel.has(i) ? '✓' : ''}</button><button class="itx" data-zt="${i}"><span class="nm">${esc(x.name)}</span>${x.menge ? `<span class="mg">${esc(x.menge)}</span>` : ''}${da ? '<span class="auf">🏠 zu Hause</span>' : ''}${auf ? '<span class="auf">🛒 schon auf der Liste</span>' : ''}${infoHTML(idOf(x.name))}</button></li>`;
  }).join('')}</ul>` : '<p class="hint">Noch keine Zutaten eingetragen.</p>';
  $('rvAdd').disabled = !rsel.size; $('rvAdd').textContent = rsel.size ? `🛒 ${rsel.size} ${rsel.size === 1 ? 'Zutat' : 'Zutaten'} auf den Einkaufszettel` : 'Nichts ausgewählt';
  $('rvAnl').hidden = !r.anleitung; $('rvAnl').textContent = r.anleitung || '';
  $('rvHinweis').hidden = !r.hinweis; $('rvHinweis').textContent = r.hinweis ? '📝 ' + r.hinweis : '';
}
function rezeptAufListe() {
  const r = S.artikel.get(rview); if (!r) return;
  const ops = [];
  for (const i of rsel) {
    const z = (r.zutaten || [])[i]; if (!z) continue; const id = idOf(z.name); if (!id) continue;
    const ex = S.einkauf.get(id), prev = ops.find(o => o.col === 'einkauf' && o.id === id);
    if (prev) { prev.data.menge = mergeMenge(prev.data.menge, z.menge); continue; }
    if (ex && !ex.erledigt) ops.push({ t: 'set', col: 'einkauf', id, merge: true, data: { menge: mergeMenge(ex.menge, z.menge) } });
    else if (ex) ops.push({ t: 'set', col: 'einkauf', id, merge: true, data: { erledigt: false, menge: z.menge || '' } });
    else ops.push({ t: 'set', col: 'einkauf', id, data: { name: hist[id]?.name || z.name, menge: z.menge || '', kategorie: S.artikel.get(id)?.kategorie || hist[id]?.kategorie || S.vorrat.get(id)?.kategorie || 'Sonstiges', erledigt: false } });
  }
  closeSheet(); commit(ops, ops.length + (ops.length === 1 ? ' Zutat' : ' Zutaten') + ' für „' + r.name + '“ auf dem Einkaufszettel.');
}
// Bearbeiten
let redit = null;
function openRedit(id) {
  const r = id ? S.artikel.get(id) : null; redit = id || null;
  $('reTitle').textContent = r ? 'Rezept bearbeiten' : 'Neues Rezept';
  $('reName').value = r?.name || ''; $('rePort').value = r?.portionen || '';
  $('reKat').innerHTML = rkatList().map(k => `<option value="${esc(k.id)}" ${k.id === (r?.kat || rkat || rkatList()[0].id) ? 'selected' : ''}>${esc(k.icon + ' ' + k.name)}</option>`).join('');
  $('reZut').value = (r?.zutaten || []).map(z => (z.menge ? z.menge + ' ' : '') + z.name).join('\n');
  $('reAnl').value = r?.anleitung || ''; $('reHinweis').value = r?.hinweis || ''; $('reDel').hidden = !r;
  openSheet('redit');
}
function saveRedit() {
  const name = cap($('reName').value); if (!name) { toast('Bitte einen Namen eingeben.'); return; }
  const zutaten = $('reZut').value.split(/\n|,(?![^(]*\))/).map(x => x.trim().replace(/^[-*•]\s*/, '')).filter(Boolean).map(splitMenge).filter(z => idOf(z.name)).slice(0, 80);
  const id = redit || 'rezept-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  zutaten.forEach(z => remember({ name: z.name })); saveHist();
  commit([{ t: 'set', col: 'artikel', id, data: { typ: 'rezept', name, kat: $('reKat').value, portionen: $('rePort').value.trim(), zutaten, anleitung: $('reAnl').value.trim(), hinweis: $('reHinweis').value.trim() } }]);
  closeSheet(); toast('Rezept gespeichert.');
}
function copyRezept() {
  const r = S.artikel.get(rview); if (!r) return;
  copy(['# ' + r.name + (r.portionen ? ' (' + r.portionen + ' Portionen)' : ''), ...(r.zutaten || []).map(z => '- ' + (z.menge ? z.menge + ' ' : '') + z.name), r.anleitung ? '\n' + r.anleitung : '', r.hinweis ? '\nHinweis: ' + r.hinweis : ''].filter(Boolean).join('\n'), 'Rezept');
}
// Kategorien verwalten
let rkEdit = [];
function openRkat() { rkEdit = rkatList().map(k => ({ ...k })); drawRkat(); openSheet('rkat'); }
function drawRkat() {
  $('rkList').innerHTML = rkEdit.map((k, i) => { const n = rezepte().filter(r => r.kat === k.id).length;
    return `<div class="orow" data-i="${i}"><input class="in oic" value="${esc(k.icon)}" maxlength="4" aria-label="Symbol"><input class="in onm" value="${esc(k.name)}" maxlength="30" aria-label="Name"><small>${n || ''}</small><button class="x" data-o="up" aria-label="Nach oben" ${i ? '' : 'disabled'}>▲</button><button class="x" data-o="down" aria-label="Nach unten" ${i < rkEdit.length - 1 ? '' : 'disabled'}>▼</button><button class="x" data-o="del" aria-label="Löschen">🗑</button></div>`; }).join('');
}
function readRkat() { $('rkList').querySelectorAll('.orow').forEach(r => { const k = rkEdit[+r.dataset.i]; k.icon = r.querySelector('.oic').value.trim() || '📖'; k.name = cap(r.querySelector('.onm').value) || k.name; }); }
function saveRkat() {
  readRkat(); if (!rkEdit.length) { toast('Mindestens eine Kategorie muss bleiben.'); return; }
  const ids = new Set(rkEdit.map(k => k.id)), ops = [{ t: 'set', col: 'artikel', id: RKAT_DOC, data: { name: 'Rezept-Kategorien (Einstellung)', kategorien: rkEdit.map(({ id, name, icon }) => ({ id, name, icon })) } }];
  rezepte().forEach(r => { if (!ids.has(r.kat)) ops.push({ t: 'set', col: 'artikel', id: r.id, merge: true, data: { kat: rkEdit[0].id } }); });
  closeSheet(); commit(ops, 'Kategorien gespeichert' + (ops.length > 1 ? ', ' + (ops.length - 1) + ' Rezepte nach „' + rkEdit[0].name + '“ verschoben.' : '.'));
}

/* ---------- Bearbeiten-Fenster ---------- */
let edit = null;
function openEdit(col, id) {
  const it = S[col].get(id); if (!it) return; edit = { col, id };
  $('edTitle').textContent = it.name;
  $('edMenge').value = it.menge || '';
  $('edKat').innerHTML = KAT.map(k => `<option ${k === (it.kategorie || 'Sonstiges') ? 'selected' : ''}>${esc(k)}</option>`).join('');
  const isV = col === 'vorrat';
  $('edVorrat').hidden = !isV;
  if (isV) {
    const on = orteNames(), io = on.includes(it.ort) ? it.ort : on[0];
    $('edOrt').innerHTML = orteList().map(o => `<option value="${esc(o.name)}" ${o.name === io ? 'selected' : ''}>${esc(o.icon + ' ' + o.name)}</option>`).join('');
    $('edBis').value = it.haltbarBis || ''; $('edGrund').checked = !!it.immerDa;
  }
  const a = S.artikel.get(id) || {};
  const fremd = infoFor(id).quellen.filter(k => k !== id).map(k => S.artikel.get(k));
  $('edVorl').innerHTML = fremd.length ? 'Aus deinen Vorlieben: ' + fremd.map(v => `<b>${esc(v.name)}</b>${v.laden ? ' 📍 ' + esc(v.laden) : ''}${v.notiz ? ' – ' + esc(v.notiz) : ''}`).join('; ') : '';
  $('edVorl').hidden = !fremd.length;
  $('edLaden').value = a.laden || ''; $('edNotiz').value = a.notiz || '';
  $('ladenList').innerHTML = [...new Set(['Lidl', 'Aldi', 'Rewe', 'Edeka', 'Kaufland', 'Netto', 'Penny', 'dm', 'Rossmann', ...[...S.artikel.values()].flatMap(x => splitLaeden(x.laden))])].map(l => `<option value="${esc(l)}">`).join('');
  $('edLeer').hidden = !isV; $('edAuf').hidden = !isV || !!it.immerDa;
  $('edDel').textContent = isV ? '🗑 Ganz löschen' : '🗑 Von der Liste löschen';
  $('edDel').hidden = isV && !it.immerDa;
  openSheet('edit');
}
function saveEdit() {
  if (!edit) return; const { col, id } = edit; const it = S[col].get(id); if (!it) return closeSheet();
  const data = { menge: $('edMenge').value.trim(), kategorie: $('edKat').value };
  if (col === 'vorrat') { data.ort = $('edOrt').value; data.haltbarBis = $('edBis').value || ''; data.immerDa = $('edGrund').checked; }
  remember({ name: it.name, ...data }); saveHist();
  const ops = [{ t: 'set', col, id, merge: true, data }];
  const laden = normLaeden($('edLaden').value), notiz = $('edNotiz').value.trim(), a = S.artikel.get(id);
  if (laden || notiz) { if (laden !== (a?.laden || '') || notiz !== (a?.notiz || '')) ops.push({ t: 'set', col: 'artikel', id, merge: true, data: { name: a?.name || it.name, laden, notiz } }); }
  else if (a && !a.stichwort && !(a.eans || []).length) ops.push({ t: 'del', col: 'artikel', id });
  else if (a) ops.push({ t: 'set', col: 'artikel', id, merge: true, data: { laden: '', notiz: '' } });
  commit(ops); closeSheet();
}

/* ---------- Scanner ---------- */
let scanStop = null, scanCur = null, scanMod = null;
const OFF_KAT = [['frozen', 'Tiefkühl'], ['beverage', 'Getränke'], ['drinks', 'Getränke'], ['dairies', 'Kühlregal'], ['cheese', 'Kühlregal'], ['yogurt', 'Kühlregal'], ['tofu', 'Kühlregal'], ['meat', 'Kühlregal'], ['sausage', 'Kühlregal'], ['bread', 'Brot'], ['fruit', 'Obst & Gemüse'], ['vegetable', 'Obst & Gemüse'], ['baking', 'Backen'], ['flour', 'Backen'], ['sugar', 'Backen'], ['hygiene', 'Drogerie & Haushalt'], ['cleaning', 'Drogerie & Haushalt'], ['pasta', 'Vorrat'], ['rice', 'Vorrat'], ['canned', 'Vorrat'], ['sauce', 'Vorrat'], ['spread', 'Vorrat'], ['snack', 'Vorrat'], ['cereal', 'Vorrat']];
const katFromOff = cats => { for (const [k, v] of OFF_KAT) if ((cats || []).some(c => c.includes(k))) return v; return ''; };
const idForEan = code => { for (const [id, a] of S.artikel) if ((a.eans || []).includes(code)) return id; return null; };
const nameOf = id => S.einkauf.get(id)?.name || S.vorrat.get(id)?.name || S.artikel.get(id)?.name || hist[id]?.name || '';
function markenWarnung(id, marke) {
  if (!marke) return '';
  const words = marke.toLowerCase().split(/[\s\-,&.]+/).filter(w => w.length >= 4);
  return infoFor(id).notizen.find(n => /nicht|kein|ohne/i.test(n) && words.some(w => n.toLowerCase().includes(w))) || '';
}
function inDenWagen(id, data, code, wagen = true) {
  const ex = S.einkauf.get(id), ops = [];
  if (ex && ex.erledigt && wagen) { const n = /^\d+$/.test(ex.menge || '') ? +ex.menge + 1 : !ex.menge ? 2 : null; ops.push({ t: 'set', col: 'einkauf', id, merge: true, data: n ? { menge: String(n) } : { erledigt: true } }); }
  else if (ex) ops.push({ t: 'set', col: 'einkauf', id, merge: true, data: { erledigt: wagen } });
  else ops.push({ t: 'set', col: 'einkauf', id, data: { name: data.name, menge: '', kategorie: data.kategorie || 'Sonstiges', erledigt: wagen } });
  if (code) { const a = S.artikel.get(id); if (!(a?.eans || []).includes(code)) ops.push({ t: 'set', col: 'artikel', id, merge: true, data: { name: a?.name || data.name, eans: [...(a?.eans || []), code].slice(-20) } }); }
  remember({ name: data.name, kategorie: data.kategorie }); saveHist();
  commit(ops, (nameOf(id) || data.name) + (wagen ? ' im Wagen.' : ' auf der Liste.'));
}
async function openScan() {
  openSheet('scan'); $('scRes').hidden = true; $('scMsg').textContent = 'Kamera startet …';
  try {
    scanMod = scanMod || await import('./scan.js?v=1');
    scanStop = await scanMod.startScan($('scVideo'), onScan);
    $('scMsg').textContent = 'Strichcode oder QR-Code ins Bild halten.';
  } catch (e) {
    console.error(e);
    $('scMsg').textContent = e.name === 'NotAllowedError' ? 'Kein Kamera-Zugriff. Bitte in den Einstellungen des Browsers erlauben.' : 'Scanner startet nicht' + (navigator.onLine ? ': ' + (e.message || e.name) : ' – beim ersten Mal braucht er Internet.');
  }
}
function stopScan() { if (scanStop) { scanStop(); scanStop = null; } scanCur = null; }
async function onScan(code) {
  if (scanCur && !$('scRes').hidden) return; // erst das aktuelle Produkt erledigen
  navigator.vibrate?.(40);
  const known = idForEan(code);
  if (known) { inDenWagen(known, { name: nameOf(known) }, null); $('scMsg').textContent = '✓ ' + nameOf(known) + ' – weiter scannen …'; return; }
  scanCur = { code }; $('scMsg').textContent = 'Suche Produkt …';
  const p = navigator.onLine && scanMod ? await scanMod.lookup(code) : null;
  if (!scanCur || scanCur.code !== code) return;
  const name = p ? cap(p.name) : '';
  scanCur = { code, p, kategorie: p ? katFromOff(p.cats) : '' };
  $('scName').value = name;
  $('scInfo').textContent = p ? [p.marke, p.menge].filter(Boolean).join(' · ') : (/^\d{8,14}$/.test(code) ? (navigator.onLine ? 'Produkt unbekannt – bitte Namen eintippen.' : 'Offline – bitte Namen eintippen.') : 'Code: ' + code.slice(0, 80));
  // vorhandene Artikel, die im Produktnamen stecken (z. B. „Tofu“ in „Bio Räuchertofu“)
  const pid = idOf(name), seen = new Set(), chips = [];
  for (const src of [S.artikel, S.vorrat, S.einkauf]) src.forEach((x, id) => { if (id.length >= 3 && pid.includes(id) && id !== pid && !seen.has(id) && (x.name || nameOf(id))) { seen.add(id); chips.push(id); } });
  Object.keys(hist).forEach(id => { if (id.length >= 3 && pid.includes(id) && id !== pid && !seen.has(id)) { seen.add(id); chips.push(id); } });
  chips.sort((a, b) => b.length - a.length);
  $('scChips').innerHTML = chips.slice(0, 4).map(id => `<button data-as="${esc(id)}">als „${esc(nameOf(id))}“</button>`).join('');
  $('scChips').hidden = !chips.length;
  scanWarn(); $('scRes').hidden = false; $('scMsg').textContent = 'Gefunden:';
}
function scanWarn() {
  const id = idOf($('scName').value), w = markenWarnung(id, scanCur?.p?.marke) || (scanCur?.as ? markenWarnung(scanCur.as, scanCur?.p?.marke) : '');
  $('scWarn').textContent = w ? '⚠ Laut eurer Vorliebe: ' + w : ''; $('scWarn').hidden = !w;
}
function scanTake(wagen, asId) {
  if (!scanCur) return;
  const name = cap($('scName').value); const id = asId || idOf(name);
  if (!id) { toast('Bitte einen Namen eingeben.'); return; }
  const kat = S.artikel.get(id)?.kategorie || hist[id]?.kategorie || S.vorrat.get(id)?.kategorie || scanCur.kategorie || 'Sonstiges';
  inDenWagen(id, { name: asId ? nameOf(asId) : name, kategorie: kat }, scanCur.code, wagen);
  scanCur = null; $('scRes').hidden = true; $('scMsg').textContent = 'Weiter scannen oder schließen.';
}

/* ---------- Fenster (Sheets) mit Zurück-Geste ---------- */
let sheetOpen = null, ignorePop = false;
function openSheet(name) {
  document.querySelectorAll('.sheet').forEach(s => s.hidden = s.id !== 'sh-' + name);
  $('veil').hidden = false; sheetOpen = name; document.body.classList.add('sheeton'); history.pushState({ sheet: name }, '');
  setTimeout(() => $('sh-' + name).querySelector('input,textarea,select')?.focus?.({ preventScroll: true }), 50);
  if (name === 'edit' || name === 'scan') document.activeElement?.blur?.();
}
function closeSheet(fromPop) {
  if (!sheetOpen) return; if (sheetOpen === 'scan') stopScan(); sheetOpen = null; document.body.classList.remove('sheeton'); $('veil').hidden = true; document.querySelectorAll('.sheet').forEach(s => s.hidden = true);
  if (!fromPop && history.state?.sheet) { ignorePop = true; history.back(); }
}
addEventListener('popstate', () => { if (ignorePop) { ignorePop = false; return; } if (sheetOpen) closeSheet(true); });

/* ---------- Kopieren / Teilen / Datei ---------- */
async function copy(txt, what) {
  try { await navigator.clipboard.writeText(txt); toast(what + ' kopiert.'); }
  catch { const t = document.createElement('textarea'); t.value = txt; document.body.appendChild(t); t.select(); try { document.execCommand('copy'); toast(what + ' kopiert.'); } catch { toast('Kopieren ging nicht.'); } t.remove(); }
}
function download(name, text, type) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

/* ---------- Start / Haushalt ---------- */
function showSetup(msg, prefill) {
  $('setup').hidden = false; $('app').hidden = true;
  $('setupMsg').textContent = msg || ''; $('setupMsg').hidden = !msg;
  if (prefill) $('joinIn').value = fmtCode(prefill);
  $('setupBtns').hidden = !be;
}
function startHaushalt() {
  $('setup').hidden = true; $('app').hidden = false;
  if (stopListen) stopListen();
  S.loaded = false; render();
  stopListen = be.listen(code, data => {
    S.einkauf = data.einkauf; S.vorrat = data.vorrat; S.artikel = data.artikel || new Map(); S.loaded = true;
    S.einkauf.forEach(remember); S.vorrat.forEach(remember); saveHist();
    if (!sheetOpen || sheetOpen !== 'edit') render(); else { render(); }
  }, st => { status = st; renderStatus(); if (tab === 'mehr') renderMehr(); }, err => {
    console.error(err);
    if (err.code === 'permission-denied') { const c = code; showSetup('Kein Zugriff auf diesen Haushalt mehr (z. B. weil die Browserdaten gelöscht wurden). Bitte mit dem Code neu beitreten.', c); }
    else toast('Abgleich-Fehler: ' + (err.code || err.message));
  });
}
async function doCreate() {
  if (!navigator.onLine) { showSetup('Zum Anlegen braucht es einmal Internet.'); return; }
  $('btnNew').disabled = true; $('setupMsg').hidden = true;
  try {
    const c = neuerCode(); await be.create(c);
    code = c; ls.set('ek_code', c); startHaushalt(); tab = 'mehr'; ls.set('ek_tab', tab); render();
    toast('Haushalt angelegt. Teile den Code mit deiner Freundin.');
  } catch (e) { showSetup('Anlegen ging nicht: ' + (e.code || e.message)); }
  $('btnNew').disabled = false;
}
async function doJoin() {
  const c = normCode($('joinIn').value);
  if (c.length !== 20) { showSetup('Der Code hat 20 Zeichen (Buchstaben und Ziffern). Bitte prüfen.'); return; }
  if (!navigator.onLine) { showSetup('Zum Beitreten braucht es einmal Internet.'); return; }
  $('btnJoin').disabled = true; $('setupMsg').hidden = true;
  try { await be.join(c); code = c; ls.set('ek_code', c); startHaushalt(); toast('Beigetreten – ihr teilt jetzt eine Liste.'); }
  catch (e) { showSetup(e.code === 'not-found' ? 'Diesen Haushalt gibt es nicht. Code bitte genau prüfen.' : e.code === 'timeout' ? 'Keine Antwort vom Server – Internet prüfen und nochmal versuchen.' : 'Beitreten ging nicht: ' + (e.code || e.message)); }
  $('btnJoin').disabled = false;
}

/* ---------- Thema ---------- */
function applyTheme() { const t = ls.get('ek_theme', 'auto'); document.documentElement.dataset.theme = t === 'auto' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : t; }
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);

/* ---------- Ereignisse ---------- */
function wire() {
  document.querySelectorAll('.nav button').forEach(b => b.onclick = () => { tab = b.dataset.tab; ls.set('ek_tab', tab); render(); scrollTo(0, 0); });
  $('ekForm').onsubmit = e => { e.preventDefault(); const n = addEinkauf($('ekIn').value); if (n) { $('ekIn').value = ''; renderSugg(); } };
  $('ekIn').oninput = renderSugg;
  $('ekSugg').onclick = e => {
    const b = e.target.closest('[data-sugg]'); if (!b) return;
    const parts = $('ekIn').value.split(','); const last = parts.pop(); const { menge } = splitMenge(last.trim());
    const rest = parts.join(',').trim();
    addEinkauf((rest ? rest + ',' : '') + (menge ? menge + ' ' : '') + b.dataset.sugg); $('ekIn').value = ''; renderSugg(); $('ekIn').focus();
  };
  $('btnFertig').onclick = einkaufFertig;
  $('btnScan').onclick = openScan;
  $('scName').oninput = scanWarn;
  $('scWagen').onclick = () => scanTake(true);
  $('scListe').onclick = () => scanTake(false);
  $('scChips').onclick = e => { const b = e.target.closest('[data-as]'); if (b) scanTake(true, b.dataset.as); };
  $('ekLaeden').onclick = e => { const b = e.target.closest('[data-laden]'); if (!b) return; ladenFilter = b.dataset.laden; renderEinkauf(); };
  const listClick = e => {
    const b = e.target.closest('[data-act]'); if (!b) return; const li = b.closest('[data-id]'); if (!li) return;
    const { col, id } = li.dataset;
    if (b.dataset.act === 'toggle') toggle(id); else if (b.dataset.act === 'edit') openEdit(col, id); else if (b.dataset.act === 'leer') istLeer(id);
  };
  $('ekList').onclick = listClick; $('zhList').onclick = listClick;
  $('zhForm').onsubmit = e => { e.preventDefault(); const n = addVorrat($('zhIn').value, $('zhOrt').value); if (n) { $('zhIn').value = ''; toast(n === 1 ? 'Eingetragen.' : n + ' Artikel eingetragen.'); } };
  $('zhSuche').oninput = () => { suche = $('zhSuche').value; renderZuhause(); };
  $('zhOrt').innerHTML = orteList().map(o => `<option value="${esc(o.name)}">${esc(o.icon + ' ' + o.name)}</option>`).join('');
  $('btnOrte').onclick = openOrte;
  $('rzNeu').onclick = () => openRedit(null);
  $('rzKatBtn').onclick = openRkat;
  $('rzSuche').oninput = () => { rsuche = $('rzSuche').value; renderRezepte(); };
  $('rzKats').onclick = e => { const b = e.target.closest('[data-rk]'); if (!b) return; rkat = b.dataset.rk; ls.set('ek_rkat', rkat); renderRezepte(); };
  $('rzList').onclick = e => { const b = e.target.closest('[data-act]'), li = e.target.closest('[data-rz]'); if (!b || !li) return; b.dataset.act === 'redit' ? openRedit(li.dataset.rz) : openRview(li.dataset.rz); };
  $('rvZutaten').onclick = e => { const li = e.target.closest('[data-zi]'); if (!li) return; const i = +li.dataset.zi; rsel.has(i) ? rsel.delete(i) : rsel.add(i); drawRview(); };
  $('rvAdd').onclick = rezeptAufListe;
  $('rvEdit').onclick = () => { const id = rview; closeSheet(); setTimeout(() => openRedit(id), 50); };
  $('rvCopy').onclick = copyRezept;
  $('reSave').onclick = saveRedit;
  $('reDel').onclick = () => { if (!redit) return; const r = S.artikel.get(redit), id = redit; closeSheet(); commit([{ t: 'del', col: 'artikel', id }], '„' + (r?.name || 'Rezept') + '“ gelöscht.'); };
  $('rkList').onclick = e => {
    const b = e.target.closest('[data-o]'); if (!b) return; const i = +b.closest('[data-i]').dataset.i; readRkat();
    if (b.dataset.o === 'up' && i > 0) [rkEdit[i - 1], rkEdit[i]] = [rkEdit[i], rkEdit[i - 1]];
    if (b.dataset.o === 'down' && i < rkEdit.length - 1) [rkEdit[i + 1], rkEdit[i]] = [rkEdit[i], rkEdit[i + 1]];
    if (b.dataset.o === 'del') { if (rkEdit.length <= 1) { toast('Mindestens eine Kategorie muss bleiben.'); return; } rkEdit.splice(i, 1); }
    drawRkat();
  };
  $('rkAdd').onclick = () => { readRkat(); const n = cap($('rkNeu').value); if (!n) return; if (rkEdit.some(k => k.name.toLowerCase() === n.toLowerCase())) { toast('Die Kategorie gibt es schon.'); return; } rkEdit.push({ id: 'k' + Date.now().toString(36), name: n, icon: $('rkNeuIcon').value.trim() || '📖' }); $('rkNeu').value = ''; $('rkNeuIcon').value = ''; drawRkat(); };
  $('rkSave').onclick = saveRkat;
  $('orteList').onclick = e => {
    const b = e.target.closest('[data-o]'); if (!b) return; const i = +b.closest('[data-i]').dataset.i; readOrte();
    if (b.dataset.o === 'up' && i > 0) [orteEdit[i - 1], orteEdit[i]] = [orteEdit[i], orteEdit[i - 1]];
    if (b.dataset.o === 'down' && i < orteEdit.length - 1) [orteEdit[i + 1], orteEdit[i]] = [orteEdit[i], orteEdit[i + 1]];
    if (b.dataset.o === 'del') { if (orteEdit.length <= 1) { toast('Mindestens ein Ort muss bleiben.'); return; } orteEdit.splice(i, 1); }
    drawOrte();
  };
  $('orteAdd').onclick = () => { readOrte(); const n = cap($('orteNeu').value); if (!n) return; if (orteEdit.some(o => o.name.toLowerCase() === n.toLowerCase())) { toast('Den Ort gibt es schon.'); return; } orteEdit.push({ id: 'o' + Date.now().toString(36), name: n, icon: $('orteNeuIcon').value.trim() || '📦' }); $('orteNeu').value = ''; $('orteNeuIcon').value = ''; drawOrte(); };
  $('orteSave').onclick = saveOrte;
  // Bearbeiten
  $('edSave').onclick = saveEdit;
  $('edLeer').onclick = () => { const id = edit?.id; closeSheet(); id && istLeer(id); };
  $('edAuf').onclick = () => { const id = edit?.id; closeSheet(); id && aufgebraucht(id); };
  $('edDel').onclick = () => { if (!edit) return; const { col, id } = edit; const it = S[col].get(id); closeSheet(); if (it) commit([{ t: 'del', col, id }], it.name + ' gelöscht.'); };
  document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => closeSheet());
  $('veil').onclick = () => closeSheet();
  // Mehr
  $('btnVorlNeu').onclick = () => openVorl(null);
  $('vorlList').onclick = e => { const li = e.target.closest('[data-vorl]'); if (li) openVorl(li.dataset.vorl); };
  $('vSave').onclick = saveVorl;
  $('vDel').onclick = () => { if (!vedit) return; const a = S.artikel.get(vedit), id = vedit; closeSheet(); commit([{ t: 'del', col: 'artikel', id }], (a?.name || 'Vorliebe') + ' gelöscht.'); };
  $('btnCopyCode').onclick = () => copy(fmtCode(code), 'Code');
  $('btnShareCode').onclick = async () => {
    const text = 'Tritt meinem Haushalt bei: App öffnen → „Mit Code beitreten“ → ' + fmtCode(code) + '\n' + location.origin + location.pathname;
    if (navigator.share) { try { await navigator.share({ title: 'Haushalt', text }); } catch { } } else copy(text, 'Einladung');
  };
  $('btnCopyBestand').onclick = () => copy(exportText('bestand'), 'Bestand');
  $('btnCopyListe').onclick = () => copy(exportText('einkauf'), 'Einkaufsliste');
  $('btnCopyAlles').onclick = () => copy(exportText('alles'), 'Alles');
  $('btnPaste').onclick = () => { $('pasteIn').value = ''; $('pastePrev').innerHTML = ''; $('pasteSave').disabled = true; openSheet('paste'); };
  $('pasteIn').oninput = () => {
    const p = parseText($('pasteIn').value), n = p.zuhause.length + p.grund.length + p.einkauf.length;
    const li = (arr, f) => arr.slice(0, 40).map(x => `<li>${f(x)}</li>`).join('') + (arr.length > 40 ? `<li>… und ${arr.length - 40} weitere</li>` : '');
    $('pastePrev').innerHTML = !n ? '<p class="hint">Noch nichts erkannt.</p>' :
      (p.zuhause.length ? `<h4>Zuhause (${p.zuhause.length})</h4><ul>${li(p.zuhause, x => `<b>${esc(x.name)}</b> ${esc(x.menge)} <small>${esc(x.kategorie)} · ${esc(x.ort)}</small>`)}</ul>` : '') +
      (p.grund.length ? `<h4>Grundvorrat (${p.grund.length})</h4><ul>${li(p.grund, x => `<b>${esc(x.name)}</b>`)}</ul>` : '') +
      (p.einkauf.length ? `<h4>Einkauf (${p.einkauf.length})</h4><ul>${li(p.einkauf, x => `<b>${esc(x.name)}</b> ${esc(x.menge)} <small>${esc(x.kategorie)}</small>`)}</ul>` : '');
    $('pasteSave').disabled = !n; $('pasteSave').textContent = n ? `${n} Einträge übernehmen` : 'Übernehmen';
  };
  $('pasteSave').onclick = () => { const ops = importOps(parseText($('pasteIn').value)); closeSheet(); commit(ops, ops.length + ' Einträge übernommen.'); };
  $('btnBackup').onclick = () => {
    const strip = m => [...m.entries()].map(([id, d]) => { const { geaendert, ...x } = d; return { id, ...x }; });
    download('Haushalt_Sicherung_' + today() + '.json', JSON.stringify({ app: 'haushalt', version: 1, datum: new Date().toISOString(), einkauf: strip(S.einkauf), vorrat: strip(S.vorrat), artikel: strip(S.artikel) }, null, 1), 'application/json');
  };
  $('fileBackup').onchange = async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try {
      const d = JSON.parse(await f.text()); if (d.app !== 'haushalt') throw new Error('keine Haushalt-Sicherung');
      const ops = [];
      for (const col of ['einkauf', 'vorrat', 'artikel']) for (const x of d[col] || []) { const { id, ...data } = x; const i = idOf(id || data.name); if (i && data.name) ops.push({ t: 'set', col, id: i, data }); }
      if (!confirm(`Sicherung vom ${String(d.datum || '').slice(0, 10)} laden?\n${(d.vorrat || []).length} Vorrat, ${(d.einkauf || []).length} Einkauf.\nGleichnamige Einträge werden überschrieben, andere bleiben.`)) return;
      commit(ops, ops.length + ' Einträge aus der Sicherung geladen.');
    } catch (err) { toast('Sicherung nicht lesbar: ' + err.message); }
  };
  $('themeSeg').onclick = e => { const b = e.target.closest('[data-theme]'); if (!b) return; ls.set('ek_theme', b.dataset.theme); applyTheme(); renderMehr(); };
  $('btnLeave').onclick = () => {
    if (!confirm('Diesen Haushalt auf diesem Handy verlassen?\nDie Liste bleibt für die anderen erhalten. Mit dem Code kannst du jederzeit wieder beitreten – schreib ihn dir vorher auf.')) return;
    if (stopListen) stopListen(); stopListen = null; ls.del('ek_code'); code = ''; S.einkauf = new Map(); S.vorrat = new Map(); S.artikel = new Map(); showSetup();
  };
  // Start
  $('btnNew').onclick = doCreate;
  $('joinForm').onsubmit = e => { e.preventDefault(); doJoin(); };
  addEventListener('online', renderStatus); addEventListener('offline', renderStatus);
}

/* ---------- Los ---------- */
async function main() {
  applyTheme(); wire();
  document.querySelectorAll('.ver').forEach(x => x.textContent = 'Version ' + VERSION);
  try {
    if (window.EK_TEST_BACKEND) be = await window.EK_TEST_BACKEND();
    else if (firebaseConfig) be = await (await import('./backend-firebase.js?v=1')).create(firebaseConfig);
  } catch (e) {
    console.error(e);
    showSetup(e.code === 'offline' ? 'Beim allerersten Start braucht die App Internet.' : 'Anmeldung beim Server ging nicht: ' + (e.code || e.message)); return;
  }
  if (!be) { showSetup('Die App ist noch nicht mit dem Online-Speicher verbunden (Firebase-Einrichtung fehlt).'); return; }
  const qp = new URLSearchParams(location.search);
  if (['einkauf', 'zuhause', 'rezepte', 'mehr'].includes(qp.get('tab'))) { tab = qp.get('tab'); ls.set('ek_tab', tab); }
  if (qp.has('tab') || qp.has('neu')) history.replaceState(null, '', location.pathname);
  if (code) startHaushalt(); else showSetup();
  if (code && qp.get('neu')) setTimeout(() => $('ekIn').focus(), 300);
}
main();

if ('serviceWorker' in navigator && (!window.EK_TEST_BACKEND || window.EK_TEST_SW)) {
  const had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').catch(() => { });
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had && !sheetOpen) location.reload(); });
}
