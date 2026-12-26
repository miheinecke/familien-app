'use strict';
// Oben: rufen, Antwort sehen, Walkie-Talkie, und ob das Gerät unten überhaupt bereit ist.
const NAME_KEY = 'hausrufName';
const name = () => $('name').value.trim() || 'Michèle';
let geraet = null, ruf = null, meinRuf = null, verbunden = false, letzteAntwort = null;
let zugriff = true, geladen = false, spielt = false, nimmtAuf = false;
const post = [];         // Nachrichten von unten, noch nicht gehört
let zuletzt = null;      // für «Nomal lose», nur im Speicher

const uhrzeit = t => new Date(t).toLocaleTimeString('de-CH', { hour: '2-digit', minute: '2-digit' });
function geraetParat() { return !!(verbunden && geraet && geraet.an && geraet.offe && serverzeit() - geraet.seen < 90000); }

function malGeraet() {
  const p = $('geraet');
  let art = 'nei', text;
  if (!zugriff) text = 'Kei Zuegriff';
  else if (!verbunden || !geladen) text = 'Dis Handy hät grad kei Verbindig …';
  else if (!geraet) text = 'S Alex-Phone isch no nöd iigrichtet.';
  else if (!geraetParat()) text = `S Alex-Phone isch nöd erreichbar. Zletscht gseh: ${new Date(geraet.seen).toDateString() === new Date().toDateString() ? '' : new Date(geraet.seen).toLocaleDateString('de-CH') + ', '}${uhrzeit(geraet.seen)}`;
  else if (!geraet.ton) { art = 'halb'; text = 'S Alex-Phone blinkt, aber de Ton isch us. Une eimal uf de Bildschirm tippe.'; }
  else if (geraet.laden === false && geraet.akku <= 30) { art = 'halb'; text = `S Alex-Phone isch parat, aber de Akku hät nur no ${geraet.akku} % und ladt nöd.`; }
  else { art = 'ja'; text = 'S Alex-Phone isch parat.'; }
  p.className = art;
  if (p.textContent !== text) p.textContent = text;
}

function malRuf() {
  const da = ruf && RUEF[ruf.art] && serverzeit() - ruf.am < RUF_GILT;
  zeig('ruf', da); zeig('chnoepf', !da);
  if (!da) return;
  const r = RUEF[ruf.art], alter = Math.max(0, serverzeit() - ruf.am);
  const antwort = ruf.antwort && ruf.antwort.id === ruf.id ? ruf.antwort : null;
  const blinkt = ruf.da === ruf.id;
  let stand, detail, art;
  if (antwort) { art = 'antwort'; stand = `«${antwort.text}»`; detail = `De Alex, ${uhrzeit(antwort.am)}`; }
  else if (blinkt && verbunden && !geraetParat()) { art = 'nei'; stand = 'Une isch usgfalle'; detail = 'De Ruef isch aacho, aber jetzt meldet sich s Alex-Phone nüme. Bitte rüef oder gang abe.'; }
  else if (blinkt) { art = 'blinkt'; stand = 'Une blinkt\'s'; detail = `No kei Antwort (${Math.floor(alter / MIN)}:${String(Math.floor(alter / 1000) % 60).padStart(2, '0')})`; }
  else if (alter < 8000) { art = 'wartet'; stand = 'Wird gschickt …'; detail = ''; }
  else { art = 'nei'; stand = 'Isch une nöd aacho'; detail = 'S Alex-Phone meldet sich nöd. Bitte rüef oder gang abe.'; }
  $('ruf').dataset.art = art;
  const setz = (id, t) => { if ($(id).textContent !== t) $(id).textContent = t; };
  setz('rufart', `${r.bild} ${r.text}`); setz('rufstand', stand); setz('rufdetail', detail);
  setz('rufende', antwort ? 'Fertig' : 'Abbräche');
}

function rufen(art) {
  tonWecken();
  meinRuf = HR.push().key;
  HR.child('ruf').set({ id: meinRuf, art, von: name(), am: JETZT }).catch(keinZugriff);
}

function malPost() { zeig('post', post.length > 0 && !spielt); }
async function spielPost() {
  if (spielt || nimmtAuf || !post.length || !tonLaeuft() || document.hidden) { malPost(); return; }
  spielt = true;
  while (post.length && !nimmtAuf) {
    const n = post.shift();
    zuletzt = n.d; malPost();
    melde('De Alex redt …');
    TON.achtung(0.4); await warte(700);
    await spielStimm(n.d);
    HR.child('stimm/ufe/' + n.id).remove();
  }
  spielt = false; malPost();
  melde('', null, 'nomal');
}

let meine = null;
function melde(text, id, art) {
  const p = $('funkstand');
  p.textContent = text;
  if (id) {
    meine = id;
    if (art === 'gschickt') setTimeout(() => {
      if (meine === id) p.textContent = 'No nöd abgspielt. S Alex-Phone meldet sich grad nöd.';
    }, 20000);
    // Nicht abgeholte Aufnahmen bleiben nicht liegen
    if (art === 'gschickt') setTimeout(() => HR.child('stimm/abe/' + id).once('value', s => {
      if (s.exists()) { meine = null; s.ref.remove(); p.textContent = 'Nöd abgspielt und wieder glöscht.'; }
    }), STIMM_GILT);
  }
  if (art === 'nomal' && zuletzt) {
    const b = document.createElement('button');
    b.className = 'leise'; b.textContent = 'Nomal lose';
    b.onclick = async () => { if (spielt) return; spielt = true; await tonWecken(); await spielStimm(zuletzt); spielt = false; spielPost(); };
    p.append(b);
  }
}

mitLogin(() => {
  zeig('app', true);
  $('name').value = localStorage.getItem(NAME_KEY) || localStorage.getItem('familieHeineckeUserV2') || 'Michèle';
  $('name').addEventListener('change', () => localStorage.setItem(NAME_KEY, name()));
  Object.entries(RUEF).forEach(([art, r]) => {
    const b = document.createElement('button');
    b.style.background = r.farb; b.dataset.art = art;
    const i = document.createElement('span'); i.textContent = r.bild; i.setAttribute('aria-hidden', 'true');
    b.append(i, r.text);
    b.onclick = () => rufen(art);
    $('chnoepf').append(b);
  });
  $('rufende').onclick = () => { ruf = null; malRuf(); HR.child('ruf').remove(); };
  $('lose').onclick = () => tonWecken().then(spielPost);
  document.addEventListener('pointerdown', () => tonWecken().then(spielPost));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { malGeraet(); malRuf(); spielPost(); } });
  document.addEventListener('aufnahme', ev => { nimmtAuf = ev.detail; if (!nimmtAuf) spielPost(); });
  redeKnopf('abe', name, melde);

  const fehler = e => { zugriff = false; keinZugriff(e); malGeraet(); };
  db.ref('.info/connected').on('value', s => { verbunden = s.val() === true; malGeraet(); });
  HR.child('geraet').on('value', s => {
    geladen = true; geraet = null;
    s.forEach(c => { const g = c.val(); if (!geraet || g.seen > geraet.seen) geraet = g; });
    malGeraet();
  }, fehler);
  HR.child('ruf').on('value', s => {
    ruf = s.val();
    const a = ruf && ruf.antwort && ruf.antwort.id === ruf.id ? ruf.id : null;
    if (a && a !== letzteAntwort && ruf.id === meinRuf) {
      if (navigator.vibrate) navigator.vibrate([80, 60, 80]);
      if (tonLaeuft()) TON.achtung(0.5);
    }
    letzteAntwort = a;
    malRuf();
  }, fehler);
  HR.child('stimm/ufe').on('child_added', s => {
    const n = s.val();
    if (serverzeit() - n.am > POST_GILT) { s.ref.remove(); return; }
    post.push({ id: s.key, d: n.d }); spielPost();
  }, fehler);
  HR.child('stimm/ufe').on('child_removed', s => { // auf einem anderen Handy gehört
    const i = post.findIndex(n => n.id === s.key);
    if (i >= 0) { post.splice(i, 1); malPost(); }
  });
  HR.child('stimm/abe').on('child_removed', s => { if (s.key === meine) { meine = null; $('funkstand').textContent = 'Une abgspielt.'; } });
  HR.child('stimm/abe').once('value', s => s.forEach(c => { if (serverzeit() - c.val().am > STIMM_GILT) c.ref.remove(); })).catch(() => {});
  setInterval(() => { malGeraet(); malRuf(); }, 1000);
});
