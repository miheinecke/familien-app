(function () {
'use strict';
const CFG = { apiKey:'AIzaSyCVzWxj3jj2j4UYVW0t2L2lsYXHVYOk98s', projectId:'heinecke-family',
  databaseURL:'https://heinecke-family-default-rtdb.europe-west1.firebasedatabase.app' };
const LOKAL = location.hostname === 'localhost';
const app = document.getElementById('app');
const EMO = ['🥳','🦊','🐻','🐼','🦄','🐸','🐙','🦖','🐧','🦁','🐨','🐝','🦉','🐳','🍀','🌟','🚀','🎸'];
const FORM = ['▲','●','■','★'];
const ART = { quiz:['Quiz','f1'], schaetz:['Schätzen','f3'] };
const DAUER = { quiz:40, schaetz:60 };

const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const zahl = n => { const t = String(Math.round(n * 100) / 100); return Math.abs(n) < 10000 ? t : t.replace(/\B(?=(\d{3})+(?!\d))/g, '’'); };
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
if (modus === 'leitig') merk.setz('leitung_' + raum, '1');
const LINK = { handy: basis + '#' + raum, tv: basis + '#tv=' + raum, leitig: basis + '#leitig=' + raum };

firebase.initializeApp(CFG);
const db = firebase.database();
if (LOKAL) db.useEmulator('localhost', 9000);
const wurzel = db.ref('silvester/' + raum);
const JETZT = firebase.database.ServerValue.TIMESTAMP;
let versatz = 0;
db.ref('.info/serverTimeOffset').on('value', s => { versatz = s.val() || 0; });
const uhr = () => Date.now() + versatz;

let D = { players:{}, answers:{}, custom:{}, state:{ phase:'offen' }, ab:0, min:0 };
let da = false, letzte = '';

/* ---------- Spielregeln: jede Person spielt für sich, in eigener Reihenfolge ---------- */
const PROBE = raum.startsWith('probe');
const alleFragen = () => (PROBE ? PROBEFRAGEN : FRAGEN).concat(Object.keys(D.custom).map(id => Object.assign({ id, eigen:true }, D.custom[id])).sort((a, b) => (a.at || 0) - (b.at || 0)));
const frage = id => alleFragen().find(f => f.id === id);
const streu = t => { let h = 2166136261; for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619); } h ^= h >>> 15; h = Math.imul(h, 2246822507); return (h ^ h >>> 13) >>> 0; };
const meineFragen = () => alleFragen().map(f => [streu(ich + f.id), f]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
const antwort = id => (D.answers[id] || {})[ich];
const restFuer = (f, a) => Math.max(0, Math.ceil((a.s + DAUER[f.typ] * 1000 - uhr()) / 1000));
const hatGetippt = a => !!a && a.a !== undefined;
const laeuft = () => alleFragen().find(f => { const a = antwort(f.id); return a && !hatGetippt(a) && restFuer(f, a) > 0; });
const naechste = () => meineFragen().find(f => !antwort(f.id));
/* Schätzen: je näher, desto mehr Punkte. Bei Jahreszahlen zählt der Abstand in Jahren. */
function punkteFuer(f, v) {
  if (v === undefined) return 0;
  if (f.typ === 'quiz') return v === f.r ? 100 : 0;
  const ab = Math.abs(v - f.z), jahr = !f.e && f.z >= 1500 && f.z <= 2100;
  if (ab === 0) return 200;
  const st = jahr ? [3, 10, 25] : [.05, .15, .3].map(x => x * Math.abs(f.z));
  return ab <= st[0] ? 150 : ab <= st[1] ? 100 : ab <= st[2] ? 50 : 0;
}
/* Gewertet wird der Durchschnitt pro gespielter Frage. Eine Frage zählt als gespielt, sobald sie beantwortet oder die Zeit um ist.
   Im Spieler steht: s = Punktesumme, g = gespielte Fragen, p = Schnitt (0, solange zu wenig gespielt ist). Der Frame liest nur p. */
const mindest = () => D.min || (PROBE ? 3 : 10);
const schnitt = (s, g) => g ? Math.round(s / g * 10) / 10 : 0;
function standVon(pid, dazu) {
  let s = 0, g = 0;
  alleFragen().forEach(f => { let a = (D.answers[f.id] || {})[pid]; if (!a) return; if (dazu && dazu.id === f.id) a = { s:a.s, a:dazu.a }; if (hatGetippt(a)) { s += punkteFuer(f, a.a); g++; } else if (restFuer(f, a) === 0) g++; });
  return { s, g };
}
/* Schreibt die Stände in ein Update. Hat am Schluss niemand genug gespielt, zählen alle. */
function staende(n, min) {
  const st = Object.keys(D.players).map(id => Object.assign({ id }, standVon(id))), alle = !st.some(x => x.g >= min);
  st.forEach(x => { n[`players/${x.id}/s`] = x.s; n[`players/${x.id}/g`] = x.g; n[`players/${x.id}/p`] = x.g >= min || alle && n['state/phase'] === 'finale' ? schnitt(x.s, x.g) : 0; });
  return n;
}
const spieler = () => Object.keys(D.players).map(id => Object.assign({ id }, D.players[id]));
function rangliste() {
  const l = spieler().map(p => Object.assign(p, { ges:p.g || 0, pkt:schnitt(p.s || 0, p.g || 0) })), alle = D.state.phase === 'finale' && !l.some(p => p.ges >= mindest());
  l.forEach(p => { p.drin = p.ges > 0 && (alle || p.ges >= mindest()); p.fehlt = Math.max(0, mindest() - p.ges); });
  l.sort((a, b) => b.drin - a.drin || (a.drin ? b.pkt - a.pkt : 0) || b.ges - a.ges || (a.j || 0) - (b.j || 0));
  l.forEach(p => { p.rang = p.drin ? 1 + l.filter(x => x.drin && x.pkt > p.pkt).length : 0; });
  return l;
}
const wert = p => p.drin ? 'Ø ' + zahl(p.pkt) : `noch ${p.fehlt}`;
const nochText = n => n === 1 ? 'Noch 1 Frage' : `Noch ${n} Fragen`;
const zu = () => D.ab > uhr();
const abText = () => { const d = new Date(D.ab); return d.toLocaleDateString('de-CH', { day:'numeric', month:'long' }) + ' um ' + d.toLocaleTimeString('de-CH', { hour:'2-digit', minute:'2-digit' }) + ' Uhr'; };

/* ---------- Handy ---------- */
let ich = merk.hol('ich_' + raum); if (!ich) { ich = 'p' + zufall(12); }
let entw = { n:'', e:EMO[Math.floor(Math.random() * EMO.length)] }, bearbeite = false, meldung = '', zuletzt = null, lief = null;
function handy() {
  const p = D.players[ich], st = D.state;
  if (!p || bearbeite) return anmelden();
  const l = rangliste(), ichR = l.find(x => x.id === ich), alle = alleFragen(), dran = laeuft();
  if (lief && (!dran || dran.id !== lief)) zuletzt = lief;
  lief = dran ? dran.id : null;
  const fertig = alle.filter(f => antwort(f.id)).length;
  const kopf = `<div class="kopf"><button class="mini" data-t="aendern">${esc(p.e)} ${esc(p.n)}</button><span class="p">${ichR.ges ? 'Ø ' + zahl(ichR.pkt) + ' Punkte' : ''}</span></div>`;
  const leiste = merk.hol('leitung_' + raum) === '1' ? `<div class="leiste"><a class="mini" href="${esc(LINK.leitig)}">Spielleitung</a></div>` : '';
  const rahmen = i => `<main class="h">${kopf}${i}${leiste}</main>`;
  const mitte = (e, t, k, unten) => rahmen(`<div class="mitte"><div class="riesig">${e}</div><h1>${t}</h1>${k || ''}</div>${unten || ''}`);
  const platz = ichR.drin ? `<p>Dein Schnitt: ${zahl(ichR.pkt)} Punkte pro Frage. Damit bist du auf Platz ${ichR.rang} von ${l.filter(x => x.drin).length}.</p>` : `<p>Dein Schnitt: ${zahl(ichR.pkt)} Punkte pro Frage. ${nochText(ichR.fehlt)}, dann bist du in der Rangliste.</p>`;
  if (st.phase === 'finale') return mitte(!ichR.drin ? '✨' : ichR.rang < 4 ? ['🥇', '🥈', '🥉'][ichR.rang - 1] : '✨', !ichR.drin ? 'Danke fürs Mitspielen!' : ichR.rang === 1 ? 'Du hast gewonnen!' : 'Platz ' + ichR.rang, `<p>${ichR.drin ? `Im Schnitt ${zahl(ichR.pkt)} Punkte pro Frage` : `Für die Rangliste brauchte es ${mindest()} gespielte Fragen.`}</p><div class="podium">${l.filter(x => x.drin).slice(0, 3).map(x => `<p><strong>${x.rang}. ${esc(x.e)} ${esc(x.n)}</strong> ${wert(x)}</p>`).join('')}</div>`);
  if (st.phase === 'count') return uhr() >= st.bis ? mitte('🎆', 'Prosit Neujahr!') : mitte('🥂', 'Schau auf den Fernseher!', '<p>Zählt alle laut mit.</p>');
  if (zu()) return mitte(esc(p.e), 'Du bist dabei!', `<p>Los geht es am ${abText()}.</p>`);
  if (dran) {
    const h = `<div class="stand"><span>Frage ${fertig} von ${alle.length}</span><span class="zeit" data-rest></span></div><h2>${esc(dran.t)}</h2>`;
    if (dran.typ === 'quiz') return rahmen(h + `<div class="antw">${dran.o.map((o, i) => `<button class="f${i}" data-t="antwort" data-id="${dran.id}" data-a="${i}"><span class="zeichen">${FORM[i]}</span>${esc(o)}</button>`).join('')}</div>`);
    return rahmen(h + `<div><label for="sz">Deine Schätzung${dran.e ? ' (' + esc(dran.e) + ')' : ''}</label><input class="feld" id="sz" inputmode="decimal" autocomplete="off"></div>${meldung ? `<p class="fehler" role="alert">${esc(meldung)}</p>` : ''}<button class="knopf" data-t="schaetz" data-id="${dran.id}">Abschicken</button>`);
  }
  const n = naechste(), knopf = n ? `<button class="knopf" data-t="weiter">${fertig ? 'Nächste Frage' : 'Erste Frage'}</button><p class="klein" style="text-align:center">${fertig} von ${alle.length} gespielt. Du kannst jederzeit Pause machen.</p>` : PROBE ? `<button class="knopf" data-t="nochmals">Nochmals testen</button><p class="klein" style="text-align:center">Das war der Testlauf mit ${alle.length} Fragen.</p>` : `<p style="text-align:center">Alles gespielt! Der Sieg wird nach dem Znacht gekürt.</p>`;
  const f = zuletzt && frage(zuletzt), a = f && antwort(f.id);
  if (a) {
    const pk = punkteFuer(f, a.a), t = !hatGetippt(a) ? ['⏰', 'Zeit vorbei'] : pk ? ['🎉', '+' + pk + ' Punkte'] : ['🙈', 'Knapp daneben'];
    if (!pk && hatGetippt(a)) t[1] = 'Leider keine Punkte';
    return mitte(t[0], t[1], `<p>${esc(f.t)}</p><p class="loesung">${f.typ === 'quiz' ? esc(f.o[f.r]) : zahl(f.z) + ' ' + esc(f.e || '')}</p>${f.typ === 'schaetz' && hatGetippt(a) ? `<p>Du hast ${zahl(a.a)} geschätzt.</p>` : ''}${f.i ? `<p>${esc(f.i)}</p>` : ''}${platz}`, knopf);
  }
  return mitte(esc(p.e), n ? (fertig ? 'Weiter gehts!' : 'Du bist dabei!') : 'Geschafft!', fertig ? platz : `<p>Spiel, wann du willst, und so viel du willst. Für jede Frage hast du ${DAUER.quiz} Sekunden Zeit, zum Schätzen ${DAUER.schaetz}.</p><p>Es zählt dein Durchschnitt pro Frage, nicht die Menge. Ab ${mindest()} Fragen bist du in der Rangliste.</p>`, knopf);
}
function anmelden() {
  const alt = bearbeite && D.players[ich];
  return `<main class="h"><h1>${alt ? 'Das bist du' : 'Spiel mit!'}</h1>
  <div><label for="name">Dein Name</label><input class="feld" id="name" maxlength="16" autocomplete="off" value="${esc(entw.n)}"></div>
  <div><label>Dein Zeichen</label><div class="emo">${EMO.map(e => `<button data-t="emo" data-e="${e}" aria-pressed="${entw.e === e}">${e}</button>`).join('')}</div></div>
  ${meldung ? `<p class="fehler" role="alert">${esc(meldung)}</p>` : ''}
  <button class="knopf" data-t="rein">${alt ? 'Speichern' : 'Mitspielen'}</button></main>`;
}

/* ---------- Leitung ---------- */
let tab = 'spiel', form = null;
function leitung() {
  const st = D.state, l = rangliste();
  let j;
  if (st.phase === 'finale') j = `<h2>Siegerehrung</h2>${l.length && l[0].drin ? `<p>Gewonnen: ${l.filter(p => p.rang === 1).map(p => esc(p.e + ' ' + p.n)).join(' und ')} mit durchschnittlich ${zahl(l[0].pkt)} Punkten pro Frage</p>` : ''}<p class="klein">Auf den Handys sofort, auf dem Frame innert drei bis vier Minuten.</p><button class="knopf hell" data-t="oeffnen">Spiel wieder öffnen</button>`;
  else if (st.phase === 'count') j = `<h2>Der Countdown läuft</h2><button class="knopf" data-t="oeffnen">Countdown beenden</button>`;
  else if (zu()) j = `<h2>Startet am ${abText()}</h2><p>${l.length === 1 ? '1 Person ist' : l.length + ' Personen sind'} schon angemeldet</p><button class="knopf hell" data-t="jetzt">Schon jetzt öffnen</button>`;
  else j = `<h2>Das Spiel ist offen</h2><p>${l.length === 1 ? '1 Person spielt' : l.length + ' Personen spielen'} mit</p><button class="knopf" data-t="kueren">Sieg küren</button><p class="klein">Danach kann niemand mehr Punkte holen. Du kannst das Spiel wieder öffnen.</p>`;
  const t = { spiel:tabSpiel, fragen:tabFragen, leute:tabLeute, links:tabLinks }[tab]();
  return `<main class="h l"><h1>Spielleitung</h1><a class="knopf hell" href="${esc(LINK.handy)}">Selber mitspielen</a><section class="jetzt">${j}</section>
  <nav class="tabs">${[['spiel', 'Rangliste'], ['fragen', 'Eure Fragen'], ['leute', 'Leute'], ['links', 'Links']].map(x => `<button data-t="tab" data-id="${x[0]}" aria-pressed="${tab === x[0]}">${x[1]}</button>`).join('')}</nav>${t}</main>`;
}
function tabSpiel() {
  const alle = alleFragen().length;
  return `<ol class="liste">${rangliste().map(p => `<li><div>${p.drin ? p.rang + '. ' : ''}${esc(p.e)} ${esc(p.n)}<br><span class="art">${p.ges} von ${alle} gespielt${p.drin ? '' : `, ${p.fehlt} fehlen noch`}</span></div><strong>Ø ${zahl(p.pkt)}</strong></li>`).join('') || '<li>Noch niemand da.</li>'}</ol>
  <h2>In der Rangliste ab</h2><div class="zwei">${[5, 10, 15, 20].map(n => `<button class="wahl" data-t="min" data-n="${n}" aria-pressed="${mindest() === n}">${n} Fragen</button>`).join('')}</div><p class="klein">Es zählt der Durchschnitt pro gespielter Frage. Wer weniger gespielt hat, steht ohne Platz am Schluss.</p>
  <p class="klein">Für einen Fernseher mit offener Fernseh-Ansicht:</p><div class="zwei"><button class="wahl" data-t="count" data-s="60">Countdown 1 Minute</button><button class="wahl" data-t="count" data-s="0">Countdown bis Mitternacht</button></div>`;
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
    ${meldung ? `<p class="fehler" role="alert">${esc(meldung)}</p>` : ''}
    <button class="knopf" data-t="fsave">Speichern</button><button class="knopf hell" data-t="fweg">Abbrechen</button></div>`;
  } else s = `<p>Hier kommen eure persönlichen Fragen hinein, zum Beispiel zu den Ferien oder zur Familie. Sie mischen sich von selbst unter die anderen.</p><button class="knopf" data-t="fneu">Frage hinzufügen</button>`;
  return s + `<ol class="liste">${eig.map(f => `<li><div>${esc(f.t)}<br><span class="art">${f.typ === 'quiz' ? 'Richtig: ' + esc(f.o[f.r]) : 'Richtig: ' + zahl(f.z) + ' ' + esc(f.e || '')}</span></div><button class="mini" data-t="fedit" data-id="${f.id}">Ändern</button><button class="mini" data-t="fdel" data-id="${f.id}">Löschen</button></li>`).join('')}</ol>`;
}
function tabLeute() {
  return `<ol class="liste">${rangliste().map(p => `<li><div>${esc(p.e)} ${esc(p.n)}</div><button class="mini" data-t="raus" data-id="${p.id}">Entfernen</button></li>`).join('') || '<li>Noch niemand da.</li>'}</ol>
  <button class="knopf hell" data-t="leer">Alle Leute und Punkte löschen</button><p class="klein">Eure eigenen Fragen bleiben erhalten.</p>`;
}
function tabLinks() {
  const b = (t, x, u) => `<div class="linkblock"><h2>${t}</h2><p>${x}</p><div class="qrk">${qr(u)}</div><button class="mini" data-t="kopie" data-u="${esc(u)}">Link kopieren</button></div>`;
  return b('Mitspielen', 'Für alle Gäste. Dieser Code steht auch auf dem Frame.', LINK.handy) +
    `<div class="linkblock"><h2>Fernseh-Ansicht</h2><p>Zusätzlich zum Frame: Rangliste live und Countdown im Browser.</p><a class="knopf" target="_blank" rel="noopener" href="${esc(LINK.tv)}">Fernseh-Ansicht öffnen</a></div>` +
    b('Spielleitung', 'Nur für dich.', LINK.leitig);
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
  return `<ol class="rang" style="grid-template-rows:repeat(${z.length > 5 ? r : z.length},auto);${z.length > 5 ? '' : 'grid-template-columns:1fr'}">${z.map(p => `<li class="${p.rang === 1 && p.pkt ? 'top' : ''}"><span class="nr">${p.drin ? p.rang + '.' : '–'}</span><span>${esc(p.e)}</span><span class="n">${esc(p.n)}</span>${plus && plus[p.id] ? `<span class="plus">+${plus[p.id]}</span>` : ''}<span>${wert(p)}</span></li>`).join('')}</ol>`;
}
function tv() {
  const st = D.state, r = rangliste();
  const wrap = i => `<main class="tv">${i}${ton || st.phase === 'finale' ? '' : '<button class="tvstart" data-t="ton">Ton und Vollbild einschalten</button>'}</main>`;
  if (st.phase === 'finale') { const s = r.filter(p => p.drin), b = [s[1], s[0], s[2]], hoch = ['46vh', '58vh', '38vh'], fb = ['f1', 'f0', 'f2'];
    return wrap(`<h1 style="text-align:center">Bravo!</h1><div class="podest">${b.map((p, i) => p ? `<div class="${fb[i]}" style="height:${hoch[i]}"><div class="riesig">${esc(p.e)}</div>${esc(p.n)}<br>${wert(p)}<br><span style="font-size:6vh">${p.rang}.</span></div>` : '').join('')}</div>`); }
  if (st.phase === 'count') { const s = Math.ceil((st.bis - uhr()) / 1000);
    if (s <= 0) return wrap(`<div class="fl" style="text-align:center"><div class="gross">Prosit Neujahr!</div><div class="zahl" style="font-size:34vh;color:var(--gelb)">2027</div></div>`);
    if (s <= 10) return wrap(`<div class="fl"><div class="zahl" style="color:var(--gelb)">${s}</div></div>`);
    const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), z = x => String(x).padStart(2, '0');
    return wrap(`<div class="fl" style="text-align:center"><h1>Gleich ist es so weit</h1><div class="zahl" style="font-size:28vh">${h ? h + ':' + z(m) : m}:${z(s % 60)}</div></div>`); }
  return wrap(`<div class="start"><div><h1>Silvester-Spiel 2026</h1><p style="font-size:4.4vh;margin:2vh 0 4vh">${zu() ? 'Los geht es am ' + abText() + '.' : `Scanne den Code und spiel mit, wann du willst. Es zählt der Durchschnitt pro Frage, ab ${mindest()} Fragen.`}</p>${tafel(r, 8)}</div><div class="qr">${qr(LINK.handy)}</div></div>`);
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
  const st = D.state, f = modus === 'handy' && laeuft();
  if (da) gleicheAb();
  if (modus === 'tv') {
    const s = st.phase === 'count' ? Math.ceil((st.bis - uhr()) / 1000) : null;
    if (s !== alteZahl) { if (s !== null && s > 0 && s <= 10) piep(660, 140); if (s === 0 && alteZahl === 1) { fanfare(); konfetti(30000); } alteZahl = s; }
  }
  zeichne();
  if (f) { const r = restFuer(f, antwort(f.id)); document.querySelectorAll('[data-rest]').forEach(e => { if (e.textContent !== r + ' s') e.textContent = r + ' s'; e.classList.toggle('knapp', r <= 8); }); }
}
function phasenwechsel() {
  const p = D.state.phase; if (p === altePhase) return;
  const erst = altePhase === null; altePhase = p; kf++; cv.hidden = true;
  if (p === 'finale' && modus !== 'leitig') { if (modus === 'tv' && !erst) fanfare(); konfetti(12000); }
}

/* ---------- Tippen ---------- */
const feld = id => { const e = document.getElementById(id); return e ? e.value.trim() : ''; };
const alsZahl = s => { const t = s.replace(/['’\s]/g, '').replace(',', '.'); return /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : NaN; };
const fehler = () => { meldung = 'Das hat nicht geklappt. Prüfe die Verbindung und versuche es nochmals.'; zeichne(true); };
/* Antwort und Punktestand gehen zusammen raus, so passt die Rangliste immer */
function eigenerStand(dazu) { const x = standVon(ich, dazu), n = {}; n[`players/${ich}/s`] = x.s; n[`players/${ich}/g`] = x.g; n[`players/${ich}/p`] = x.g >= mindest() ? schnitt(x.s, x.g) : 0; return n; }
/* Läuft die Zeit ab, zählt die Frage mit 0 Punkten. Auch nach dem Zuklappen des Handys wird das hier nachgeholt. */
let abgleich = '';
function gleicheAb() {
  const p = D.players[ich]; if (modus !== 'handy' || !p || D.state.phase !== 'offen') return;
  const n = eigenerStand(), k = JSON.stringify(n);
  if (['s', 'g', 'p'].every(x => (p[x] || 0) === n[`players/${ich}/${x}`])) { abgleich = ''; return; }
  if (k === abgleich) return; abgleich = k; wurzel.update(n).catch(() => { abgleich = ''; });
}
function speichere(id, v) {
  const a = antwort(id), f = frage(id); if (!a || hatGetippt(a) || restFuer(f, a) === 0) return;
  meldung = ''; const n = {}; n[`answers/${id}/${ich}/a`] = v; Object.assign(n, eigenerStand({ id, a:v }));
  wurzel.update(n).catch(fehler); window.scrollTo(0, 0);
}
function formLesen() { if (!form) return; form.t = feld('ft'); if (form.typ === 'quiz') { form.o = [0, 1, 2, 3].map(i => feld('fo' + i)); const r = document.querySelector('input[name=fr]:checked'); form.r = r ? +r.value : null; } else { form.z = feld('fz'); form.e = feld('fe'); } }
const T = {
  emo(d) { entw.n = feld('name'); entw.e = d.e; zeichne(true); },
  aendern() { const p = D.players[ich]; entw = { n:p.n, e:p.e }; bearbeite = true; zeichne(true); },
  rein() {
    entw.n = feld('name'); if (!entw.n) { meldung = 'Gib noch deinen Namen ein.'; return zeichne(true); }
    meldung = ''; merk.setz('ich_' + raum, ich); bearbeite = false; const alt = D.players[ich];
    wurzel.child('players/' + ich).update({ n:entw.n.slice(0, 16), e:entw.e, j:alt ? alt.j : JETZT }).catch(fehler);
  },
  weiter() { const n = naechste(); if (!n || laeuft()) return; zuletzt = null; meldung = ''; wurzel.child(`answers/${n.id}/${ich}`).set({ s:JETZT }).catch(fehler); window.scrollTo(0, 0); },
  nochmals() { if (!PROBE) return; const n = {}; alleFragen().forEach(f => { n[`answers/${f.id}/${ich}`] = null; }); n[`players/${ich}/p`] = 0; n[`players/${ich}/g`] = 0; n[`players/${ich}/s`] = 0; zuletzt = null; wurzel.update(n).catch(fehler); },
  antwort(d) { speichere(d.id, +d.a); },
  schaetz(d) { const z = alsZahl(feld('sz')); if (isNaN(z)) { meldung = 'Gib eine Zahl ein.'; return zeichne(); } speichere(d.id, z); },
  tab(d) { formLesen(); tab = d.id; zeichne(true); },
  jetzt() { if (confirm('Das Spiel schon jetzt für alle öffnen?')) wurzel.child('ab').set(0).catch(fehler); },
  kueren() { if (confirm('Spiel beenden und den Sieg küren?')) wurzel.update(staende({ 'state/phase':'finale' }, mindest())).catch(fehler); },
  min(d) { wurzel.update(staende({ min:+d.n }, +d.n)).catch(fehler); },
  oeffnen() { wurzel.update(staende({ 'state/phase':'offen', 'state/bis':null }, mindest())).catch(fehler); },
  count(d) { let bis = uhr() + 1000 * d.s; if (d.s === '0') { const m = new Date(uhr()); m.setHours(24, 0, 0, 0); bis = m.getTime(); } wurzel.child('state').set({ phase:'count', bis }).catch(fehler); window.scrollTo(0, 0); },
  raus(d) { if (!confirm(`${D.players[d.id].n} entfernen?`)) return; const n = {}; n['players/' + d.id] = null; Object.keys(D.answers).forEach(i => { n[`answers/${i}/${d.id}`] = null; }); wurzel.update(n).catch(fehler); },
  leer() { if (confirm('Alle Leute und Punkte löschen?')) wurzel.update({ players:null, answers:null, state:{ phase:'offen' } }).catch(fehler); },
  fneu() { form = { typ:'quiz', t:'', o:['', '', '', ''], r:null, z:'', e:'' }; meldung = ''; zeichne(true); },
  fweg() { form = null; meldung = ''; zeichne(true); },
  ftyp(d) { formLesen(); form.typ = d.id; zeichne(true); },
  fedit(d) { const f = D.custom[d.id]; form = { id:d.id, at:f.at, typ:f.typ, t:f.t, o:[0, 1, 2, 3].map(i => (f.o || [])[i] || ''), r:f.r == null ? null : f.r, z:f.z == null ? '' : String(f.z), e:f.e || '' }; meldung = ''; zeichne(true); window.scrollTo(0, 0); },
  fdel(d) { if (confirm('Diese Frage löschen?')) wurzel.child('custom/' + d.id).remove().catch(fehler); },
  fsave() {
    formLesen(); const n = { typ:form.typ, t:form.t, at:form.at || JETZT }; meldung = '';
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
app.addEventListener('keydown', e => { if (e.key !== 'Enter' || e.target.tagName !== 'INPUT') return; if (e.target.id === 'sz') T.schaetz(app.querySelector('[data-t=schaetz]').dataset); if (e.target.id === 'name') T.rein(); });
function wach() { if (navigator.wakeLock && document.visibilityState === 'visible') navigator.wakeLock.request('screen').catch(() => {}); }
document.addEventListener('visibilitychange', wach); if (modus !== 'handy') wach();
if (modus === 'tv') document.documentElement.classList.add('tvk');

/* ---------- Verbindung ---------- */
let offT = null;
db.ref('.info/connected').on('value', s => { clearTimeout(offT); if (s.val()) document.getElementById('offline').hidden = true; else offT = setTimeout(() => { document.getElementById('offline').hidden = false; }, 4000); });
wurzel.on('value', s => {
  const v = s.val() || {}; da = true;
  D = { players:v.players || {}, answers:v.answers || {}, custom:v.custom || {}, state:v.state || { phase:'offen' }, ab:v.ab || 0, min:v.min || 0 };
  phasenwechsel(); takt();
}, () => { app.innerHTML = '<main class="h"><div class="mitte"><div class="riesig">🔒</div><h1>Das Spiel ist noch nicht offen</h1><p>Die Datenbank lässt noch niemanden hinein. Gib bitte Michèle Bescheid.</p></div></main>'; da = false; });
setInterval(takt, 250);
})();
