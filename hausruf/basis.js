'use strict';
// Gemeinsamer Teil von «obe» (index.html) und «une» (une.html): Login, Datenbank, Töne, Sprachnachrichten.
// Daten liegen unter /hausruf. Bewusst nicht unter /familyApp: dort zeichnet jede Änderung die Familien-App neu.

firebase.initializeApp({
  apiKey: 'AIzaSyCVzWxj3jj2j4UYVW0t2L2lsYXHVYOk98s',
  authDomain: 'heinecke-family.firebaseapp.com',
  databaseURL: 'https://heinecke-family-default-rtdb.europe-west1.firebasedatabase.app',
  projectId: 'heinecke-family',
  appId: '1:164552911106:web:a4c841ea77f7f77049fa1b'
});
const db = firebase.database();
const HR = db.ref('hausruf');
const JETZT = firebase.database.ServerValue.TIMESTAMP;

const $ = id => document.getElementById(id);
const zeig = (id, an) => { $(id).hidden = !an; };
const MIN = 60000;
const RUF_GILT = 10 * MIN;       // danach lüütet ein Ruf nicht mehr nach
const STIMM_GILT = 10 * MIN;     // so lange wartet eine Nachricht nach unten
const POST_GILT = 24 * 60 * MIN; // so lange wartet eine Nachricht nach oben

const RUEF = {
  znacht: { bild: '🍝', text: 'Znacht isch parat', farb: '#FFD36B', antworte: ['Chume!', '5 Minute', 'Han dich scho s erscht Mal ghört'] },
  chind:  { bild: '👶', text: 'Chind-Alarm', gross: 'Chind-Alarm! Bitte sofort ufe cho.', farb: '#FFA48F', antworte: ['Chume sofort!', '2 Minute'] },
  kafi:   { bild: '☕', text: 'Kafi?', farb: '#9CCBF2', antworte: ['Ja, gern!', 'Nei, merci'] },
  alex:   { bild: '🔴', text: 'ALEEEX!', farb: '#C9B3F4', antworte: ['Chume!', '5 Minute', 'Han dich scho s erscht Mal ghört'] }
};

let versatz = 0;
db.ref('.info/serverTimeOffset').on('value', s => { versatz = s.val() || 0; });
const serverzeit = () => Date.now() + versatz;

function stoerung(text) { $('stoerung').textContent = text || ''; zeig('stoerung', !!text); }
let geprueft = false;
async function keinZugriff(e) {
  console.warn('Hausruf:', e);
  if (geprueft) return;
  geprueft = true;
  // Nach einem abgelehnten Zugriff bleiben die Abos tot: warten, bis es geht, dann neu laden
  setInterval(() => HR.child('geraet').once('value').then(() => location.reload()).catch(() => {}), 6000);
  const familie = await db.ref('familyApp/_sync/hausrufTest').once('value').then(() => true, () => false);
  const user = firebase.auth().currentUser;
  stoerung(familie
    ? 'S Login stimmt, aber bi Firebase sind d Regle für de Hausruef nonig aktiv. Sobald si veröffentlicht sind, gaht\'s da vo sälber wiiter.'
    : `S Login ${user ? user.email : ''} isch nöd für d Familie freigschaltet. Bitte s Login vo de Familie-App näh.`);
  if (!familie) {
    const b = document.createElement('button');
    b.className = 'leise'; b.textContent = 'Abmälde'; b.onclick = () => firebase.auth().signOut();
    $('stoerung').append(b);
  }
}

// ---------- Login ----------
let laeuft = false;
function mitLogin(los) {
  firebase.auth().onAuthStateChanged(user => {
    zeig('login', !user);
    if (user && !laeuft) { laeuft = true; los(); }
    else if (!user && laeuft) location.reload();
  });
  $('login').addEventListener('submit', ev => {
    ev.preventDefault();
    $('loginknopf').disabled = true;
    zeig('loginfehler', false);
    firebase.auth().signInWithEmailAndPassword($('mail').value.trim(), $('pw').value).catch(e => {
      const c = e.code || '';
      $('loginfehler').textContent = /network/.test(c) ? 'Kei Verbindig. Probier\'s gliich nomal.'
        : /too-many/.test(c) ? 'Z vill Versuech. Wart es paar Minute.'
        : 'E-Mail oder Passwort stimmt nöd.';
      zeig('loginfehler', true);
    }).finally(() => { $('loginknopf').disabled = false; });
  });
}

// ---------- Ton ----------
const ac = new (window.AudioContext || window.webkitAudioContext)();
const ausgang = ac.createDynamicsCompressor();
ausgang.connect(ac.destination);
const tonLaeuft = () => ac.state === 'running';

function tonArt(art) { // iPhone: sonst verschluckt der Stumm-Schalter die Antwort
  try { if (navigator.audioSession) navigator.audioSession.type = art; } catch (e) { /* nicht unterstützt */ }
}
tonArt('playback');
function tonWecken() { return tonLaeuft() ? Promise.resolve() : ac.resume().catch(() => {}); }

function pieps(freq, start, dauer, laut, form = 'sine', bis = freq) {
  const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + start;
  o.type = form;
  o.frequency.setValueAtTime(freq, t);
  if (bis !== freq) o.frequency.linearRampToValueAtTime(bis, t + dauer);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(laut, t + 0.015);
  if (form === 'sine') g.gain.exponentialRampToValueAtTime(0.0001, t + dauer);
  else { g.gain.setValueAtTime(laut, t + dauer - 0.03); g.gain.linearRampToValueAtTime(0, t + dauer); }
  o.connect(g).connect(ausgang);
  o.start(t); o.stop(t + dauer + 0.02);
}
const TON = {
  znacht(v) { for (let i = 0; i < 4; i++) { pieps(880, i * 0.55, 1.2, v); pieps(2217, i * 0.55, 0.7, v * 0.5); pieps(1318, i * 0.55 + 0.02, 0.9, v * 0.4); } },
  chind(v) { for (let i = 0; i < 6; i++) pieps(i % 2 ? 740 : 988, i * 0.32, 0.3, v * 0.7, 'square'); },
  kafi(v) { pieps(784, 0, 0.9, v); pieps(587, 0.45, 1.3, v); },
  alex(v) { for (let i = 0; i < 3; i++) { pieps(500, i * 1.1, 0.55, v * 0.7, 'sawtooth', 1300); pieps(1300, i * 1.1 + 0.55, 0.55, v * 0.7, 'sawtooth', 500); } },
  achtung(v) { pieps(660, 0, 0.25, v); pieps(990, 0.2, 0.5, v); }
};
const warte = ms => new Promise(r => setTimeout(r, ms));

// ---------- Sprachnachrichten ----------
// Aufnahmeformate unterscheiden sich je nach Handy. Darum wird jede Aufnahme in dasselbe einfache
// Format umgerechnet (16 kHz, µ-law, ca. 16 KB pro Sekunde), das beide Seiten sicher abspielen.
const RATE = 16000, MAX_SEK = 30;

function zuMulaw(f32) {
  let spitze = 0.05;
  for (const x of f32) spitze = Math.max(spitze, Math.abs(x));
  const mal = 0.95 / spitze, out = new Uint8Array(f32.length);
  for (let i = 0; i < f32.length; i++) {
    const x = f32[i] * mal;
    const y = Math.sign(x) * Math.log1p(255 * Math.abs(x)) / Math.log(256);
    out[i] = Math.round((y + 1) * 127.5);
  }
  return out;
}
function ausMulaw(bytes) {
  const f = new Float32Array(bytes.length);
  for (let i = 0; i < f.length; i++) {
    const y = bytes[i] / 127.5 - 1;
    f[i] = Math.sign(y) * (Math.pow(256, Math.abs(y)) - 1) / 255;
  }
  return f;
}
function zuText(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
  return btoa(s);
}
const ausText = t => Uint8Array.from(atob(t), c => c.charCodeAt(0));

async function umrechnen(blob) {
  const roh = await ac.decodeAudioData(await blob.arrayBuffer());
  const off = new OfflineAudioContext(1, Math.max(1, Math.ceil(Math.min(roh.duration, MAX_SEK + 1) * RATE)), RATE);
  const q = off.createBufferSource();
  q.buffer = roh; q.connect(off.destination); q.start();
  return zuMulaw((await off.startRendering()).getChannelData(0));
}
function spielStimm(text) {
  const f = ausMulaw(ausText(text));
  const buf = ac.createBuffer(1, f.length, RATE);
  buf.copyToChannel(f, 0);
  return new Promise(fertig => {
    const q = ac.createBufferSource();
    q.buffer = buf; q.connect(ausgang);
    q.onended = fertig; q.start();
    setTimeout(fertig, buf.duration * 1000 + 1500); // falls onended ausbleibt
  });
}

// Knopf: halten und loslassen, oder antippen und nochmals antippen.
function redeKnopf(ziel, von, melde) {
  const k = $('rede'), weg = $('verwerfe');
  let phase = 'ruhe', rec = null, strom = null, seit = 0, gehalten = false, uhr = 0, stopp = 0;
  const RUHE = 'Hebe und rede';

  function mal() {
    k.dataset.phase = phase;
    zeig('verwerfe', phase === 'nimmt' && !gehalten);
    if (phase === 'ruhe') k.textContent = RUHE;
    if (phase === 'holt') k.textContent = 'Moment …';
    if (phase === 'schickt') k.textContent = 'Wird gschickt …';
    if (phase === 'nimmt') {
      const s = Math.floor((Date.now() - seit) / 1000);
      k.textContent = `${gehalten ? 'Red jetzt! Loslah schickt\'s' : 'Red jetzt! Tippe schickt\'s'} (${MAX_SEK - s})`;
    }
  }
  function zu() {
    clearInterval(uhr); clearTimeout(stopp);
    if (strom) strom.getTracks().forEach(t => t.stop());
    strom = null; rec = null; phase = 'ruhe';
    tonArt('playback');
    document.dispatchEvent(new CustomEvent('aufnahme', { detail: false }));
    mal();
  }
  async function start() {
    phase = 'holt'; mal(); melde('');
    document.dispatchEvent(new CustomEvent('aufnahme', { detail: true }));
    tonWecken(); tonArt('play-and-record');
    try {
      strom = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      rec = new MediaRecorder(strom);
    } catch (e) {
      console.warn('Mikrofon:', e);
      zu();
      melde(e.name === 'NotAllowedError' ? 'S Mikrofon isch gsperrt. Bitte i de Browser-Iistellige für die Siite erlaube.' : 'S Mikrofon gaht grad nöd.');
      return;
    }
    const teile = [];
    rec.ondataavailable = e => { if (e.data.size) teile.push(e.data); };
    rec.onstop = () => schicken(new Blob(teile, { type: rec && rec.mimeType }));
    rec.start();
    seit = Date.now(); phase = 'nimmt';
    if (navigator.vibrate) navigator.vibrate(40);
    uhr = setInterval(mal, 250);
    stopp = setTimeout(ende, MAX_SEK * 1000);
    mal();
  }
  function ende() {
    if (phase !== 'nimmt') return;
    phase = 'schickt'; clearInterval(uhr); clearTimeout(stopp); mal();
    rec.stop();
  }
  async function schicken(blob) {
    if (phase !== 'schickt') return;
    if (strom) strom.getTracks().forEach(t => t.stop());
    try {
      const bytes = await umrechnen(blob);
      if (bytes.length < RATE * 0.4) { zu(); melde('Das isch z churz gsi. Bitte nomal.'); return; }
      const ref = HR.child('stimm/' + ziel).push();
      melde('Wird gschickt …', ref.key, 'unterwegs');
      const weg = ref.set({ von: von(), am: JETZT, d: zuText(bytes) });
      zu();
      await weg;
      melde('Gschickt.', ref.key, 'gschickt');
    } catch (e) {
      console.warn('Senden:', e);
      zu(); melde('Das hät nöd klappet. Bitte nomal.');
    }
  }
  function verwerfen() { if (phase !== 'nimmt') return; rec.onstop = null; rec.stop(); zu(); melde('Verworfe.'); }

  k.addEventListener('pointerdown', ev => {
    if (ev.button) return;
    if (phase === 'nimmt') { ende(); return; }
    if (phase !== 'ruhe') return;
    try { k.setPointerCapture(ev.pointerId); } catch (e) { /* egal */ }
    gehalten = true; start();
  });
  const los = () => {
    if (!gehalten) return;
    if (phase === 'nimmt' && Date.now() - seit > 500) { ende(); gehalten = false; return; }
    gehalten = false; mal(); // kurz getippt oder Mikrofon-Frage: läuft weiter bis zum nächsten Tippen
  };
  k.addEventListener('pointerup', los);
  k.addEventListener('pointercancel', los);
  k.addEventListener('contextmenu', ev => ev.preventDefault());
  k.addEventListener('keydown', ev => {
    if (ev.repeat || (ev.key !== ' ' && ev.key !== 'Enter')) return;
    ev.preventDefault();
    if (phase === 'nimmt') ende(); else if (phase === 'ruhe') { gehalten = false; start(); }
  });
  weg.addEventListener('click', verwerfen);
  mal();
}
