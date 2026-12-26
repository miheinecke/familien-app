(function () {
'use strict';
const CFG = { apiKey:'AIzaSyCVzWxj3jj2j4UYVW0t2L2lsYXHVYOk98s', projectId:'heinecke-family',
  databaseURL:'https://heinecke-family-default-rtdb.europe-west1.firebasedatabase.app' };
const LOKAL = location.hostname === 'localhost';
const app = document.getElementById('app');
const EMO = ['🥳','🦊','🐻','🐼','🦄','🐸','🐙','🦖','🐧','🦁','🐨','🐝','🦉','🐳','🍀','🌟','🚀','🎸'];
const FORM = ['▲','●','■','★'];
const ART = { quiz:['Quiz','f1'], schaetz:['Schätzen','f3'], wer:['Wer von uns?','f4'], alle:['Alle zusammen','f0'], duell:['Bühne frei','f2'] };
const DAUER = { quiz:35, schaetz:50, wer:40, alle:45, duell:60 };

const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const zahl = n => String(Math.round(n * 100) / 100).replace(/\B(?=(\d{3})+(?!\d))/g, '’');
const zufall = n => { const a = new Uint32Array(n), z = 'abcdefghjkmnpqrstuvwxyz23456789'; crypto.getRandomValues(a); return Array.from(a, x => z[x % z.length]).join(''); };
const merk = { hol:k => { try { return localStorage.getItem('silv_' + k); } catch (e) { return null; } }, setz:(k, v) => { try { localStorage.setItem('silv_' + k, v); } catch (e) {} } };

/* ---------- Adresse: #RAUM = Handy, #tv=RAUM, #leitig=RAUM ---------- */
const hash = decodeURIComponent(location.hash.slice(1));
let modus = 'handy', raum = hash;
const treffer = /^(tv|leitig)(?:=(.*))?$/.exec(hash);
if (treffer) { modus = treffer[1]; raum = treffer[2] || ''; }
if (modus === 'leitig' && !raum) { raum = merk.hol('raum') || zufall(14); merk.setz('raum', raum); history.replaceState(null, '', '#leitig=' + raum); }
window.addEventListener('hashchange', () => location.reload());
if (!/^[a-z0-9]{12,40}$/.test(raum)) {
  app.innerHTML = '<main class="h"><div class="mitte"><div class="riesig">📺</div><h1>Silvester-Spiel</h1><p>Scanne den QR-Code auf dem Fernseher, um mitzuspielen.</p></div></main>';
  return;
}
const basis = location.origin + location.pathname;
const LINK = { handy: basis + '#' + raum, tv: basis + '#tv=' + raum, leitig: basis + '#leitig=' + raum };

firebase.initializeApp(CFG);
const db = firebase.database();
if (LOKAL) db.useEmulator('localhost', 9000);
const wurzel = db.ref('silvester/' + raum);
const JETZT = firebase.database.ServerValue.TIMESTAMP;
let versatz = 0;
db.ref('.info/serverTimeOffset').on('value', s => { versatz = s.val() || 0; });
const uhr = () => Date.now() + versatz;

let D = { players:{}, answers:{}, done:{}, custom:{}, state:{ phase:'lobby' } };
let da = false, letzte = '';

/* ---------- Spielregeln ---------- */
function alleFragen() {
  const eigene = Object.keys(D.custom).map(id => Object.assign({ id, eigen:true }, D.custom[id])).sort((a, b) => (a.at || 0) - (b.at || 0));
  const raus = [];
  FRAGEN.forEach((f, i) => { raus.push(f); if (i % 2 === 1 && eigene.length) raus.push(eigene.shift()); });
  return raus.concat(eigene);
}
const frage = id => alleFragen().find(f => f.id === id);
const spieler = () => Object.keys(D.players).map(id => Object.assign({ id }, D.players[id])).sort((a, b) => (a.j || 0) - (b.j || 0));
const darf = (f, p) => !f.kids || p.k;
/* Kinder sehen die richtige und eine falsche Antwort */
function sichtbar(f, p) {
  const alle = f.o.map((_, i) => i);
  if (!p.k || f.o.length < 3) return alle;
  const falsch = alle.filter(i => i !== f.r);
  let h = 0; for (const c of f.id) h = (h * 31 + c.charCodeAt(0)) % 997;
  return [f.r, falsch[h % falsch.length]].sort((a, b) => a - b);
}
/* Punkte entstehen immer frisch aus den Antworten, so kann nichts doppelt zählen */
function punkteFuer(f) {
  const a = D.answers[f.id] || {}, d = D.done[f.id] || {}, aus = {};
  const st = d.start || 0, s = d.dur || 30;
  const ids = Object.keys(a).filter(id => D.players[id] && darf(f, D.players[id]) && (!st || a[id].t <= st + (s + 2) * 1000));
  if (f.typ === 'quiz') ids.forEach(id => { if (a[id].a === f.r) aus[id] = 100 + Math.round(50 * Math.max(0, Math.min(1, 1 - (a[id].t - st) / (s * 1000)))); });
  if (f.typ === 'schaetz') {
    const ab = id => Math.abs(a[id].a - f.z);
    ids.forEach(id => { const rang = ids.filter(x => ab(x) < ab(id)).length; aus[id] = ab(id) === 0 ? 200 : [150, 100, 75][rang] || 25; });
  }
  if (f.typ === 'wer') {
    const z = {}; ids.forEach(id => { z[a[id].a] = (z[a[id].a] || 0) + 1; });
    const max = Math.max(0, ...Object.values(z));
    ids.forEach(id => { if (z[a[id].a] === max) aus[id] = 75; });
    Object.keys(z).forEach(id => { if (z[id] === max && D.players[id]) aus[id] = (aus[id] || 0) + 50; });
  }
  if (f.typ === 'alle') ids.forEach(id => { aus[id] = 100; });
  if (f.typ === 'duell') Object.keys(d.win || {}).forEach(id => { if (D.players[id]) aus[id] = 150; });
  return aus;
}
function rangliste() {
  const sum = {}; spieler().forEach(p => { sum[p.id] = 0; });
  Object.keys(D.done).forEach(id => { const f = frage(id); if (f) { const pk = punkteFuer(f); for (const p in pk) sum[p] += pk[p]; } });
  const l = spieler().map(p => Object.assign({}, p, { pkt: sum[p.id] })).sort((a, b) => b.pkt - a.pkt || (a.j || 0) - (b.j || 0));
  l.forEach(p => { p.rang = 1 + l.filter(x => x.pkt > p.pkt).length; });
  return l;
}
const rest = () => Math.max(0, Math.ceil(((D.state.start || 0) + (D.state.dur || 0) * 1000 - uhr()) / 1000));
const stimmenAn = (f, i) => Object.values(D.answers[f.id] || {}).filter(x => x.a === i).length;
const mitspielende = f => spieler().filter(p => darf(f, p));

/* ---------- Ablauf ---------- */
function starte(f) {
  const st = { phase:'frage', item:f.id, start:JETZT, dur:f.s || DAUER[f.typ] };
  const neu = {}; neu['answers/' + f.id] = null; neu['done/' + f.id] = null;
  if (f.typ === 'duell') {
    st.duell = ziehe(f.n || 2); if (f.geheim) st.geheim = f.geheim[Math.floor(Math.random() * f.geheim.length)];
    gewinner = {};
  }
  neu.state = st;
  return wurzel.update(neu);
}
let gewinner = {};
function ziehe(n) {
  const dran = {}; Object.keys(D.done).forEach(id => { Object.keys(D.done[id].dran || {}).forEach(p => { dran[p] = (dran[p] || 0) + 1; }); });
  const misch = l => l.map(p => [Math.random() + (dran[p.id] || 0) * 10, p]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
  const alle = misch(spieler()); if (!alle.length) return {};
  /* Kinder treten gegen Kinder an, Grosse gegen Grosse, wenn genug da sind */
  const gleich = alle.filter(p => !!p.k === !!alle[0].k);
  const raus = {}; (gleich.length >= n ? gleich : alle).slice(0, n).forEach(p => { raus[p.id] = true; });
  return raus;
}
function loese(st) {
  /* Fernseher und Leitung dürfen beide auflösen; die Transaktion lässt nur einmal zu */
  const eintrag = { at:JETZT, start:st.start, dur:st.dur };
  if (st.duell) { eintrag.dran = st.duell; eintrag.win = Object.keys(gewinner).length ? Object.assign({}, gewinner) : null; }
  return wurzel.child('done/' + st.item).set(eintrag).then(() => wurzel.child('state').transaction(s => {
    if (s === null) return s;
    if (s.phase !== 'frage' || s.item !== st.item) return;
    s.phase = 'aufloesung'; return s;
  }));
}
let loest = '';
function automatisch() {
  const st = D.state; if (st.phase !== 'frage') return;
  const f = frage(st.item); if (!f || f.typ === 'duell' || !st.start) return;
  const a = D.answers[f.id] || {}, soll = mitspielende(f);
  const fertig = f.typ !== 'alle' && soll.length > 0 && soll.every(p => a[p.id]);
  const vorbei = uhr() > st.start + (st.dur + 1) * 1000;
  const k = st.item + st.start;
  if ((fertig || vorbei) && loest !== k) { loest = k; loese(st).catch(() => { loest = ''; }); }
}
const naechste = () => alleFragen().find(f => !D.done[f.id] && f.id !== D.state.item && (!f.kids || spieler().some(p => p.k)));

/* ---------- Handy ---------- */
let ich = merk.hol('ich_' + raum); if (!ich) { ich = 'p' + zufall(12); }
let entw = { n:'', e:EMO[Math.floor(Math.random() * EMO.length)], k:null }, bearbeite = false, meldung = '';
function handy() {
  const p = D.players[ich], st = D.state;
  if (!p || bearbeite) return anmelden();
  const l = rangliste(), ichR = l.find(x => x.id === ich);
  const kopf = `<div class="kopf"><button class="mini" data-t="aendern">${esc(p.e)} ${esc(p.n)}</button><span class="p">${zahl(ichR.pkt)} Punkte</span></div>`;
  const rahmen = (i) => `<main class="h">${kopf}${i}</main>`;
  const mitte = (e, t, k) => rahmen(`<div class="mitte"><div class="riesig">${e}</div><h1>${t}</h1>${k ? `<p>${k}</p>` : ''}</div>`);
  const f = st.item && frage(st.item);
  if (st.phase === 'frage' && f) {
    const a = (D.answers[f.id] || {})[ich], h = `<h2>${esc(f.t)}</h2>`;
    if (f.typ === 'duell') {
      if ((st.duell || {})[ich]) return rahmen(`<div class="mitte"><div class="riesig">🎤</div><h1>Du bist dran!</h1><p>${esc(f.t)}</p>${st.geheim ? `<p>Dein Begriff, nicht verraten:</p><div class="geheim">${esc(st.geheim)}</div>` : ''}</div>`);
      return mitte('👏', 'Schau zu und feuere an!', '');
    }
    if (!darf(f, p)) return mitte('🤫', 'Jetzt spielen die Kinder', 'Nicht helfen!');
    if (rest() === 0 && !a) return mitte('⏰', 'Zeit vorbei', 'Die nächste Runde kommt gleich.');
    const zu = a ? ' zu' : '', dis = a ? 'disabled' : '';
    const danke = a ? '<p class="klein" role="status">Gespeichert. Schau auf den Fernseher.</p>' : '';
    if (f.typ === 'quiz') return rahmen(h + `<div class="antw${zu}">${sichtbar(f, p).map(i => `<button class="f${i}" data-t="antwort" data-a="${i}" ${dis} aria-pressed="${!!a && a.a === i}"><span class="zeichen">${FORM[i]}</span>${esc(f.o[i])}</button>`).join('')}</div>` + danke);
    if (f.typ === 'wer') return rahmen(h + `<div class="leute${zu}">${spieler().map(x => `<button data-t="antwort" data-p="${x.id}" ${dis} aria-pressed="${!!a && a.a === x.id}">${esc(x.e)} ${esc(x.n)}</button>`).join('')}</div>` + danke);
    if (f.typ === 'schaetz') return rahmen(h + (a ? `<div class="mitte"><div class="riesig">${zahl(a.a)}</div><p>${esc(f.e || '')}</p>${danke}</div>` :
      `<div><label for="sz">Deine Schätzung${f.e ? ' (' + esc(f.e) + ')' : ''}</label><input class="feld" id="sz" inputmode="decimal" autocomplete="off"></div>${meldung ? `<p class="fehler" role="alert">${esc(meldung)}</p>` : ''}<button class="knopf" data-t="schaetz">Abschicken</button>`));
    return rahmen(h + (f.i ? `<p>${esc(f.i)}</p>` : '') + `<button class="knopf" data-t="antwort" data-a="1" ${dis}>${a ? 'Geschafft! 🎉' : 'Geschafft!'}</button><p class="klein">Ehrlich tippen. Es gibt 100 Punkte.</p>`);
  }
  if (st.phase === 'aufloesung' && f) {
    const pk = punkteFuer(f)[ich] || 0;
    if (pk) return mitte('🎉', '+' + pk + ' Punkte', `Du bist auf Platz ${ichR.rang}.`);
    return darf(f, p) && f.typ !== 'duell' ? mitte('🙈', 'Diesmal keine Punkte', `Du bist auf Platz ${ichR.rang}.`) : mitte('👏', 'Applaus!', `Du bist auf Platz ${ichR.rang}.`);
  }
  if (st.phase === 'rangliste' || st.phase === 'finale') return mitte(ichR.rang < 4 ? ['🥇', '🥈', '🥉'][ichR.rang - 1] : '✨', 'Platz ' + ichR.rang, `${zahl(ichR.pkt)} Punkte`);
  if (st.phase === 'count') return uhr() >= st.bis ? mitte('🎆', 'Prosit Neujahr!', '') : mitte('🥂', 'Schau auf den Fernseher!', 'Zählt alle laut mit.');
  return mitte(esc(p.e), 'Du bist dabei!', 'Es geht gleich los. Lass diese Seite offen.');
}
function anmelden() {
  const alt = bearbeite && D.players[ich];
  return `<main class="h"><h1>${alt ? 'Das bist du' : 'Spiel mit!'}</h1>
  <div><label for="name">Dein Name</label><input class="feld" id="name" maxlength="16" autocomplete="off" value="${esc(entw.n)}"></div>
  <div><label>Dein Zeichen</label><div class="emo">${EMO.map(e => `<button data-t="emo" data-e="${e}" aria-pressed="${entw.e === e}">${e}</button>`).join('')}</div></div>
  <div><label>Du bist</label><div class="zwei"><button class="wahl" data-t="kind" data-k="" aria-pressed="${entw.k === false}">gross</button><button class="wahl" data-t="kind" data-k="1" aria-pressed="${entw.k === true}">ein Kind</button></div></div>
  <p class="klein">Kinder haben bei jeder Quizfrage nur zwei Antworten zur Auswahl und bekommen eigene Fragen.</p>
  ${meldung ? `<p class="fehler" role="alert">${esc(meldung)}</p>` : ''}
  <button class="knopf" data-t="rein">${alt ? 'Speichern' : 'Mitspielen'}</button></main>`;
}

/* ---------- Leitung ---------- */
let tab = 'spiel', form = null;
function leitung() {
  const st = D.state, f = st.item && frage(st.item), n = naechste(), l = spieler();
  let j = '';
  const weiter = n ? `<button class="knopf" data-t="start" data-id="${n.id}">Weiter: ${ART[n.typ][0]}</button>` : `<button class="knopf" data-t="phase" data-p="finale">Siegerehrung zeigen</button>`;
  const vorschau = n ? `<p class="klein">Als Nächstes: ${esc(n.t)}${n.m ? ' (braucht ' + esc(n.m) + ')' : ''}</p>` : '';
  if (st.phase === 'frage' && f) {
    j = `<p class="klein">${ART[f.typ][0]}, läuft noch <span data-rest></span> s</p><h2>${esc(f.t)}</h2>`;
    if (f.typ === 'duell') {
      const dr = st.duell || {}, reihe = l.slice().sort((a, b) => (dr[b.id] ? 1 : 0) - (dr[a.id] ? 1 : 0));
      j += `<p>Auf der Bühne: ${l.filter(p => dr[p.id]).map(p => esc(p.n)).join(' und ') || 'niemand'}</p><p class="klein">Tippe an, wer Punkte bekommt:</p><div class="leute" style="color:var(--ink)">${reihe.map(p => `<button data-t="gew" data-id="${p.id}" aria-pressed="${!!gewinner[p.id]}">${esc(p.e)} ${esc(p.n)}</button>`).join('')}</div>
      <button class="knopf" data-t="loese">Punkte vergeben</button><button class="knopf hell" data-t="neuziehen">Andere Personen ziehen</button>`;
    } else j += `<p>${f.typ === 'alle' ? 'Geschafft' : 'Getippt'}: ${mitspielende(f).filter(p => (D.answers[f.id] || {})[p.id]).length} von ${mitspielende(f).length}</p><button class="knopf" data-t="loese">Jetzt auflösen</button>`;
  } else if (st.phase === 'aufloesung' && f) {
    j = `<p class="klein">Auflösung läuft auf dem Fernseher</p><h2>${esc(f.t)}</h2>${weiter}<button class="knopf hell" data-t="phase" data-p="rangliste">Rangliste zeigen</button>${vorschau}`;
  } else if (st.phase === 'count') {
    j = `<h2>Der Countdown läuft</h2><button class="knopf" data-t="phase" data-p="rangliste">Countdown beenden</button>`;
  } else {
    j = `<h2>${st.phase === 'lobby' ? (l.length === 1 ? '1 Person ist dabei' : l.length + ' Personen sind dabei') : st.phase === 'finale' ? 'Siegerehrung' : 'Rangliste'}</h2>${l.length ? weiter : '<p>Sobald jemand mitspielt, kannst du starten.</p>'}${vorschau}`;
  }
  const t = { spiel:tabSpiel, fragen:tabFragen, leute:tabLeute, links:tabLinks }[tab]();
  return `<main class="h l"><h1>Spielleitung</h1><section class="jetzt${tab === 'spiel' && !(st.phase === 'frage' && f && f.typ === 'duell') ? ' klebt' : ''}">${j}</section>
  <nav class="tabs">${[['spiel', 'Ablauf'], ['fragen', 'Eure Fragen'], ['leute', 'Leute'], ['links', 'Links']].map(x => `<button data-t="tab" data-id="${x[0]}" aria-pressed="${tab === x[0]}">${x[1]}</button>`).join('')}</nav>${t}</main>`;
}
function tabSpiel() {
  return `<div class="zwei"><button class="wahl" data-t="count" data-s="60">Countdown 1 Minute für die Kinder</button><button class="wahl" data-t="count" data-s="0">Countdown bis Mitternacht</button></div>
  <button class="knopf hell" data-t="phase" data-p="finale">Siegerehrung zeigen</button>
  <ol class="liste">${alleFragen().map(f => `<li class="${D.done[f.id] ? 'fertig' : ''}"><div><span class="art">${ART[f.typ][0]}${f.kids ? ', nur Kinder' : ''}${f.eigen ? ', von euch' : ''}${f.m ? ', braucht ' + esc(f.m) : ''}</span><br>${esc(f.t)}</div><button class="mini" data-t="start" data-id="${f.id}" aria-label="Starten: ${esc(f.t)}">${D.done[f.id] ? 'Nochmals' : 'Start'}</button></li>`).join('')}</ol>`;
}
function tabFragen() {
  const eig = alleFragen().filter(f => f.eigen);
  let s = '';
  if (form) {
    s = `<div class="form"><h2>${form.id ? 'Frage ändern' : 'Neue Frage'}</h2>
    <div class="zwei"><button class="wahl" data-t="ftyp" data-id="quiz" aria-pressed="${form.typ === 'quiz'}">Quiz mit Antworten</button><button class="wahl" data-t="ftyp" data-id="schaetz" aria-pressed="${form.typ === 'schaetz'}">Zahl schätzen</button></div>
    <div><label for="ft">Frage</label><input class="feld" id="ft" maxlength="160" value="${esc(form.t)}"></div>
    ${form.typ === 'quiz' ? `<div><label>Antworten. Markiere die richtige.</label>${[0, 1, 2, 3].map(i => `<div class="optz" style="margin-bottom:8px"><input type="radio" name="fr" value="${i}" ${form.r === i ? 'checked' : ''} aria-label="Antwort ${i + 1} ist richtig"><input class="feld" id="fo${i}" maxlength="50" value="${esc(form.o[i])}" aria-label="Antwort ${i + 1}"></div>`).join('')}</div>`
      : `<div class="zwei"><div><label for="fz">Richtige Zahl</label><input class="feld" id="fz" inputmode="decimal" value="${esc(form.z)}"></div><div><label for="fe">Einheit</label><input class="feld" id="fe" maxlength="20" placeholder="Monate" value="${esc(form.e)}"></div></div>`}
    <button class="wahl" data-t="fkids" aria-pressed="${!!form.kids}">Nur für die Kinder</button>
    ${meldung ? `<p class="fehler" role="alert">${esc(meldung)}</p>` : ''}
    <button class="knopf" data-t="fsave">Speichern</button><button class="knopf hell" data-t="fweg">Abbrechen</button></div>`;
  } else s = `<p>Hier kommen eure persönlichen Fragen hinein, zum Beispiel zu den Ferien oder zur Familie. Sie mischen sich von selbst unter die anderen.</p><button class="knopf" data-t="fneu">Frage hinzufügen</button>`;
  return s + `<ol class="liste">${eig.map(f => `<li><div>${esc(f.t)}<br><span class="art">${f.typ === 'quiz' ? 'Richtig: ' + esc(f.o[f.r]) : 'Richtig: ' + zahl(f.z) + ' ' + esc(f.e || '')}</span></div><button class="mini" data-t="fedit" data-id="${f.id}">Ändern</button><button class="mini" data-t="fdel" data-id="${f.id}">Löschen</button></li>`).join('')}</ol>`;
}
function tabLeute() {
  return `<ol class="liste">${rangliste().map(p => `<li><div>${esc(p.e)} ${esc(p.n)}<br><span class="art">${p.k ? 'Kind' : 'gross'}, ${zahl(p.pkt)} Punkte</span></div><button class="mini" data-t="raus" data-id="${p.id}">Entfernen</button></li>`).join('') || '<li>Noch niemand da.</li>'}</ol>
  <button class="knopf hell" data-t="null">Punkte auf null setzen</button><button class="knopf hell" data-t="leer">Alle Leute entfernen</button>
  <p class="klein">Eure eigenen Fragen bleiben bei beidem erhalten.</p>`;
}
function tabLinks() {
  const b = (t, x, u) => `<div class="linkblock"><h2>${t}</h2><p>${x}</p><div class="qrk">${qr(u)}</div><button class="mini" data-t="kopie" data-u="${esc(u)}">Link kopieren</button></div>`;
  return b('Mitspielen', 'Für alle Gäste. Dieser Code steht auch auf dem Fernseher.', LINK.handy) +
    `<div class="linkblock"><h2>Fernseher</h2><p>Öffne diesen Link am Computer und zeige das Bild auf dem Fernseher.</p><a class="knopf" target="_blank" rel="noopener" href="${esc(LINK.tv)}">Fernseh-Ansicht öffnen</a><button class="mini" data-t="kopie" data-u="${esc(LINK.tv)}">Link kopieren</button></div>` +
    b('Spielleitung', 'Nur für dich. So leitest du das Spiel vom Handy aus.', LINK.leitig);
}

/* ---------- Fernseher ---------- */
const qrCache = {};
function qr(u) { if (!qrCache[u]) { const q = qrcode(0, 'M'); q.addData(u); q.make(); qrCache[u] = q.createSvgTag({ cellSize:4, margin:2, scalable:true }); } return qrCache[u]; }
let ton = null;
function piep(hz, ms, wann) {
  if (!ton) return; const o = ton.createOscillator(), g = ton.createGain(), t = ton.currentTime + (wann || 0);
  o.frequency.value = hz; o.type = 'triangle'; g.gain.setValueAtTime(.18, t); g.gain.exponentialRampToValueAtTime(.001, t + ms / 1000);
  o.connect(g); g.connect(ton.destination); o.start(t); o.stop(t + ms / 1000);
}
const fanfare = () => [523, 659, 784, 1047].forEach((h, i) => piep(h, 380, i * .13));
function tafel(l, max, plus) {
  const z = l.slice(0, max), r = Math.max(1, Math.ceil(z.length / 2));
  return `<ol class="rang" style="grid-template-rows:repeat(${z.length > 5 ? r : z.length},auto);${z.length > 5 ? '' : 'grid-template-columns:1fr'}">${z.map(p => `<li class="${p.rang === 1 && p.pkt ? 'top' : ''}"><span class="nr">${p.rang}.</span><span>${esc(p.e)}</span><span class="n">${esc(p.n)}</span>${plus && plus[p.id] ? `<span class="plus">+${plus[p.id]}</span>` : ''}<span>${zahl(p.pkt)}</span></li>`).join('')}</ol>`;
}
function tv() {
  const st = D.state, f = st.item && frage(st.item), l = spieler();
  const wrap = i => `<main class="tv">${i}${ton || D.state.phase === 'finale' ? '' : '<button class="tvstart" data-t="ton">Ton und Vollbild einschalten</button>'}</main>`;
  if (st.phase === 'frage' && f) {
    const a = D.answers[f.id] || {}, ar = ART[f.typ];
    const kopf = `<div class="tvkopf"><span class="marke ${ar[1]}">${ar[0]}</span>${f.kids ? '<span>Nur für die Kinder. Alle anderen: nicht helfen!</span>' : ''}<span class="uhr" data-rest></span></div>`;
    const h = `<h2 class="${f.t.length > 75 ? 'lang' : ''}">${esc(f.t)}</h2>`;
    let u = '';
    if (f.typ === 'quiz') u = `<div class="tvantw">${f.o.map((o, i) => `<div class="f${i}"><span class="zeichen">${FORM[i]}</span>${esc(o)}</div>`).join('')}</div>`;
    else if (f.typ === 'duell') u = `<div class="gross" style="font-size:9vh">${l.filter(p => (st.duell || {})[p.id]).map(p => esc(p.e + ' ' + p.n)).join(f.n > 1 ? ' gegen ' : ' ')}</div>${f.i ? `<p class="tvinfo">${esc(f.i)}</p>` : ''}`;
    else if (f.i && f.typ === 'alle') u = `<p class="tvinfo" style="font-size:4.4vh">${esc(f.i)}</p>`;
    const soll = mitspielende(f), hat = soll.filter(p => a[p.id]).length;
    const fuss = f.typ === 'duell' ? '' : `<p class="tvinfo">${f.typ === 'alle' ? `Geschafft: ${hat}` : `Getippt: ${hat} von ${soll.length}`}</p>`;
    return wrap(kopf + `<div class="fl">${h}${u}</div>${fuss}`);
  }
  if (st.phase === 'aufloesung' && f) {
    const pk = punkteFuer(f), a = D.answers[f.id] || {}, name = id => D.players[id] ? esc(D.players[id].e + ' ' + D.players[id].n) : '';
    let u = '';
    if (f.typ === 'quiz') u = `<div class="tvantw">${f.o.map((o, i) => `<div class="f${i} ${i === f.r ? '' : 'aus'}"><span class="zeichen">${i === f.r ? '✓' : FORM[i]}</span>${esc(o)}<span class="wieviel">${stimmenAn(f, i)}</span></div>`).join('')}</div>`;
    if (f.typ === 'schaetz') { const best = Object.keys(a).filter(id => pk[id]).sort((x, y) => Math.abs(a[x].a - f.z) - Math.abs(a[y].a - f.z)).slice(0, 3);
      u = `<div class="gross">${zahl(f.z)} ${esc(f.e || '')}</div><div class="wer">${best.map(id => `<span>${name(id)}: ${zahl(a[id].a)}</span>`).join('')}</div>`; }
    if (f.typ === 'wer') { const z = {}; Object.values(a).forEach(x => { z[x.a] = (z[x.a] || 0) + 1; }); const o = Object.keys(z).filter(id => D.players[id]).sort((x, y) => z[y] - z[x]).slice(0, 4);
      u = o.length ? `<div class="tvantw">${o.map((id, i) => `<div class="${z[id] === z[o[0]] ? 'f4' : 'f4 aus'}">${name(id)}<span class="wieviel">${z[id]}</span></div>`).join('')}</div>` : '<p>Niemand hat abgestimmt.</p>'; }
    if (f.typ === 'alle' || f.typ === 'duell') { const g = Object.keys(pk); u = `<div class="gross" style="font-size:9vh">${f.typ === 'alle' ? 'Geschafft haben es:' : g.length === 1 ? 'Gewonnen hat:' : 'Gewonnen haben:'}</div><div class="wer">${g.map(id => `<span>${name(id)}</span>`).join('') || 'Diesmal niemand'}</div>`; }
    return wrap(`<div class="tvkopf"><span class="marke ${ART[f.typ][1]}">Auflösung</span></div><div class="fl"><h2 class="${f.t.length > 75 ? 'lang' : ''}">${esc(f.t)}</h2>${u}${f.i && f.typ !== 'alle' ? `<p class="tvinfo" style="font-size:4vh">${esc(f.i)}</p>` : ''}</div>`);
  }
  if (st.phase === 'rangliste') { const pk = f && D.done[f.id] ? punkteFuer(f) : null; return wrap(`<h1>Rangliste</h1><div class="miniqr">${qr(LINK.handy)}</div><div class="fl">${tafel(rangliste(), 14, pk)}</div>`); }
  if (st.phase === 'finale') { const r = rangliste(), b = [r[1], r[0], r[2]], hoch = ['46vh', '58vh', '38vh'], fb = ['f1', 'f0', 'f2'];
    return wrap(`<h1 style="text-align:center">Bravo!</h1><div class="podest">${b.map((p, i) => p ? `<div class="${fb[i]}" style="height:${hoch[i]}"><div class="riesig">${esc(p.e)}</div>${esc(p.n)}<br>${zahl(p.pkt)}<br><span style="font-size:6vh">${p.rang}.</span></div>` : '').join('')}</div>`); }
  if (st.phase === 'count') { const s = Math.ceil((st.bis - uhr()) / 1000);
    if (s <= 0) return wrap(`<div class="fl" style="text-align:center"><div class="gross">Prosit Neujahr!</div><div class="zahl" style="font-size:34vh;color:var(--gelb)">2027</div></div>`);
    if (s <= 10) return wrap(`<div class="fl"><div class="zahl" style="color:var(--gelb)">${s}</div></div>`);
    const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), z = x => String(x).padStart(2, '0');
    return wrap(`<div class="fl" style="text-align:center"><h1>Gleich ist es so weit</h1><div class="zahl" style="font-size:28vh">${h ? h + ':' + z(m) : m}:${z(s % 60)}</div></div>`); }
  return wrap(`<div class="start"><div><h1>Silvester-Spiel 2026</h1><p style="font-size:4.4vh;margin:2vh 0 5vh">Scanne den Code mit der Kamera und spiel mit.</p><div class="wer">${l.slice(-15).map(p => `<span>${esc(p.e)} ${esc(p.n)}</span>`).join('')}${l.length > 15 ? `<span>und ${l.length - 15} mehr</span>` : ''}</div></div><div class="qr">${qr(LINK.handy)}</div></div>`);
}

/* ---------- Konfetti ---------- */
const cv = document.getElementById('konfetti'); let kf = 0;
function konfetti(ms) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  cv.hidden = false; cv.width = innerWidth; cv.height = innerHeight; const c = cv.getContext('2d'), F = ['#FFD36B', '#FFA48F', '#9CCBF2', '#C9B3F4', '#93D9B7'];
  const t = Array.from({ length:160 }, (_, i) => ({ x:Math.random() * cv.width, y:-Math.random() * cv.height, v:2 + Math.random() * 4, g:6 + Math.random() * 10, w:Math.random() * 6, f:F[i % 5] }));
  const ende = Date.now() + ms, lauf = ++kf;
  (function bild() { if (lauf !== kf) return; c.clearRect(0, 0, cv.width, cv.height); if (Date.now() > ende) { cv.hidden = true; return; }
    t.forEach(p => { p.y += p.v; p.w += .05; if (p.y > cv.height) p.y = -20; c.save(); c.translate(p.x + Math.sin(p.w) * 20, p.y); c.rotate(p.w); c.fillStyle = p.f; c.fillRect(-p.g / 2, -p.g / 4, p.g, p.g / 2); c.restore(); }); requestAnimationFrame(bild); })();
}

/* ---------- Zeichnen ---------- */
let gedrueckt = false;
addEventListener('pointerdown', () => { gedrueckt = true; }, true);
['pointerup', 'pointercancel'].forEach(n => addEventListener(n, () => setTimeout(() => { gedrueckt = false; }, 60), true));
function zeichne(zwang) {
  if (!da) return;
  const html = modus === 'tv' ? tv() : modus === 'leitig' ? leitung() : handy();
  if (html === letzte && !zwang) return;
  if (gedrueckt && !zwang) return; /* sonst geht ein Tipp verloren, der gerade läuft */
  /* Getipptes, Fokus und Cursor überleben ein Neuzeichnen */
  const akt = document.activeElement, id = akt && akt.id, pos = id && akt.selectionStart, werte = {};
  if (!zwang) app.querySelectorAll('input[id]').forEach(i => { werte[i.id] = i.value; });
  letzte = html; app.innerHTML = html;
  for (const k in werte) { const e = document.getElementById(k); if (e) e.value = werte[k]; }
  if (id) { const e = document.getElementById(id); if (e && app.contains(e)) { e.focus({ preventScroll:true }); try { e.setSelectionRange(pos, pos); } catch (x) {} } }
}
let altePhase = null, alteZahl = null;
function takt() {
  const st = D.state, s = st.phase === 'frage' ? rest() : st.phase === 'count' ? Math.ceil((st.bis - uhr()) / 1000) : null;
  if (modus === 'tv' && s !== alteZahl) {
    if (s !== null && s > 0 && s <= (st.phase === 'count' ? 10 : 5)) piep(st.phase === 'count' ? 660 : 440, 140);
    if (st.phase === 'count' && s === 0 && alteZahl === 1) { fanfare(); konfetti(30000); }
    alteZahl = s;
  }
  if (modus !== 'handy') automatisch();
  zeichne();
  document.querySelectorAll('[data-rest]').forEach(e => { const r = String(rest()); if (e.textContent !== r) e.textContent = r; });
  document.querySelectorAll('.uhr').forEach(e => e.classList.toggle('knapp', rest() <= 5));
}
function phasenwechsel() {
  const p = D.state.phase + (D.state.item || ''); if (p === altePhase) return;
  const erst = altePhase === null; altePhase = p; meldung = ''; if (erst) return;
  if (modus !== 'leitig') window.scrollTo(0, 0);
  kf++; cv.hidden = true;
  if (modus === 'tv') { if (D.state.phase === 'aufloesung') fanfare(); if (D.state.phase === 'finale') { fanfare(); konfetti(15000); } if (D.state.phase === 'frage') piep(784, 260); }
}

/* ---------- Tippen ---------- */
const feld = id => { const e = document.getElementById(id); return e ? e.value.trim() : ''; };
const alsZahl = s => { const t = s.replace(/['’\s]/g, '').replace(',', '.'); return /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : NaN; };
const fehler = () => { meldung = 'Das hat nicht geklappt. Prüfe die Verbindung und versuche es nochmals.'; zeichne(true); };
const antworte = v => wurzel.child(`answers/${D.state.item}/${ich}`).set({ a:v, t:JETZT }).catch(fehler);
function formLesen() { if (!form) return; form.t = feld('ft'); if (form.typ === 'quiz') { form.o = [0, 1, 2, 3].map(i => feld('fo' + i)); const r = document.querySelector('input[name=fr]:checked'); form.r = r ? +r.value : null; } else { form.z = feld('fz'); form.e = feld('fe'); } }
const T = {
  emo(d) { entw.n = feld('name'); entw.e = d.e; zeichne(true); },
  kind(d) { entw.n = feld('name'); entw.k = !!d.k; zeichne(true); },
  aendern() { const p = D.players[ich]; entw = { n:p.n, e:p.e, k:!!p.k }; bearbeite = true; zeichne(true); },
  rein() {
    entw.n = feld('name');
    if (!entw.n) { meldung = 'Gib noch deinen Namen ein.'; return zeichne(true); }
    if (entw.k === null) { meldung = 'Wähle noch, ob du gross oder ein Kind bist.'; return zeichne(true); }
    meldung = ''; merk.setz('ich_' + raum, ich); const alt = D.players[ich]; bearbeite = false;
    wurzel.child('players/' + ich).set({ n:entw.n.slice(0, 16), e:entw.e, k:entw.k, j:alt ? alt.j : JETZT }).catch(fehler); wach();
  },
  antwort(d) { if ((D.answers[D.state.item] || {})[ich]) return; antworte(d.p || +d.a); },
  schaetz() { const z = alsZahl(feld('sz')); if (isNaN(z)) { meldung = 'Gib eine Zahl ein.'; return zeichne(); } meldung = ''; antworte(z); },
  tab(d) { formLesen(); tab = d.id; zeichne(true); },
  start(d) { const f = frage(d.id); if (!spieler().length) return alert('Es spielt noch niemand mit.'); if (D.done[f.id] && !confirm('Diese Runde nochmals spielen? Die Punkte daraus werden ersetzt.')) return; starte(f).catch(fehler); window.scrollTo(0, 0); },
  loese() { loese(D.state).catch(fehler); },
  gew(d) { if (gewinner[d.id]) delete gewinner[d.id]; else gewinner[d.id] = true; zeichne(true); },
  neuziehen() { const f = frage(D.state.item); gewinner = {}; wurzel.child('state').update({ duell:ziehe(f.n || 2), start:JETZT }).catch(fehler); },
  phase(d) { wurzel.child('state').set({ phase:d.p, item:d.p === 'rangliste' && D.state.item || null }).catch(fehler); },
  count(d) { let bis = uhr() + 1000 * d.s; if (d.s === '0') { const m = new Date(uhr()); m.setHours(24, 0, 0, 0); bis = m.getTime(); } wurzel.child('state').set({ phase:'count', bis }).catch(fehler); window.scrollTo(0, 0); },
  raus(d) { if (confirm(`${D.players[d.id].n} entfernen?`)) wurzel.child('players/' + d.id).remove().catch(fehler); },
  null() { if (confirm('Alle Punkte löschen und von vorne beginnen?')) wurzel.update({ answers:null, done:null, state:{ phase:'lobby' } }).catch(fehler); },
  leer() { if (confirm('Alle Leute und Punkte löschen?')) wurzel.update({ players:null, answers:null, done:null, state:{ phase:'lobby' } }).catch(fehler); },
  fneu() { form = { typ:'quiz', t:'', o:['', '', '', ''], r:null, z:'', e:'', kids:false }; meldung = ''; zeichne(true); },
  fweg() { form = null; meldung = ''; zeichne(true); },
  ftyp(d) { formLesen(); form.typ = d.id; zeichne(true); },
  fkids() { formLesen(); form.kids = !form.kids; zeichne(true); },
  fedit(d) { const f = D.custom[d.id]; form = { id:d.id, at:f.at, typ:f.typ, t:f.t, o:[0, 1, 2, 3].map(i => (f.o || [])[i] || ''), r:f.r == null ? null : f.r, z:f.z == null ? '' : String(f.z), e:f.e || '', kids:!!f.kids }; meldung = ''; zeichne(true); window.scrollTo(0, 0); },
  fdel(d) { if (confirm('Diese Frage löschen?')) wurzel.child('custom/' + d.id).remove().catch(fehler); },
  fsave() {
    formLesen(); const n = { typ:form.typ, t:form.t, kids:form.kids || null, at:form.at || JETZT }; meldung = '';
    if (!n.t) meldung = 'Schreibe noch die Frage hinein.';
    else if (form.typ === 'quiz') { const voll = form.o.map((o, i) => [o, i]).filter(x => x[0]); if (voll.length < 2) meldung = 'Es braucht mindestens zwei Antworten.'; else if (form.r === null || !form.o[form.r]) meldung = 'Markiere noch die richtige Antwort.'; else { n.o = voll.map(x => x[0]); n.r = voll.findIndex(x => x[1] === form.r); } }
    else { const z = alsZahl(form.z); if (isNaN(z)) meldung = 'Gib die richtige Zahl ein.'; else { n.z = z; n.e = form.e || null; } }
    if (meldung) return zeichne(true);
    const id = form.id || 'x' + zufall(8); wurzel.child('custom/' + id).set(n).then(() => { form = null; zeichne(true); }).catch(fehler);
  },
  kopie(d, el) { const ok = () => { el.textContent = 'Kopiert'; }; navigator.clipboard ? navigator.clipboard.writeText(d.u).then(ok, () => prompt('Link kopieren:', d.u)) : prompt('Link kopieren:', d.u); },
  ton() { ton = new (window.AudioContext || window.webkitAudioContext)(); fanfare(); const r = document.documentElement; if (r.requestFullscreen) r.requestFullscreen().catch(() => {}); wach(); zeichne(true); }
};
app.addEventListener('click', e => { const b = e.target.closest('[data-t]'); if (b && !b.disabled) T[b.dataset.t](b.dataset, b); });
app.addEventListener('change', e => { if (e.target.name === 'fr') formLesen(); });
app.addEventListener('keydown', e => { if (e.key !== 'Enter' || e.target.tagName !== 'INPUT') return; if (e.target.id === 'sz') T.schaetz(); if (e.target.id === 'name') T.rein(); });
function wach() { if (navigator.wakeLock && document.visibilityState === 'visible') navigator.wakeLock.request('screen').catch(() => {}); }
document.addEventListener('visibilitychange', wach); if (modus !== 'handy') wach();
if (modus === 'tv') document.documentElement.classList.add('tvk');

/* ---------- Verbindung ---------- */
let offT = null;
db.ref('.info/connected').on('value', s => { clearTimeout(offT); if (s.val()) document.getElementById('offline').hidden = true; else offT = setTimeout(() => { document.getElementById('offline').hidden = false; }, 4000); });
wurzel.on('value', s => {
  const v = s.val() || {}; da = true;
  D = { players:v.players || {}, answers:v.answers || {}, done:v.done || {}, custom:v.custom || {}, state:v.state || { phase:'lobby' } };
  phasenwechsel(); takt();
}, () => { app.innerHTML = '<main class="h"><div class="mitte"><div class="riesig">🔒</div><h1>Das Spiel ist noch nicht offen</h1><p>Die Datenbank lässt noch niemanden hinein. Gib bitte Michèle Bescheid.</p></div></main>'; da = false; });
setInterval(takt, 250);
})();
