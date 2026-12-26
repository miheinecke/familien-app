'use strict';
// Unten: Dauer-Anzeige auf dem alten Handy. Blinkt und lüütet bei einem Ruf und spielt Nachrichten ab.
const GERAET = localStorage.getItem('hausrufGeraet') || Math.random().toString(36).slice(2, 10);
localStorage.setItem('hausrufGeraet', GERAET);
const ich = HR.child('geraet/' + GERAET);

let an = false, verbunden = false, ruf = null, erledigt = null, akku = null;
let spielt = false, nimmtAuf = false, stimm = null, stimmSeit = 0, merciBis = 0;
let letzterTon = 0;
const wartet = [];

const aktiv = () => an && !document.hidden;
function rufGilt() {
  return ruf && RUEF[ruf.art] && ruf.id !== erledigt && !(ruf.antwort && ruf.antwort.id === ruf.id)
    && serverzeit() - ruf.am < RUF_GILT;
}

// ---------- Lebenszeichen ----------
function lebenszeichen() {
  if (!an || !verbunden || geprueft) return; // ohne Zugriff ist das Gerät taub und darf nicht «parat» melden
  ich.set({
    seen: JETZT, an: true, offe: !document.hidden, ton: tonLaeuft(),
    akku: akku ? Math.round(akku.level * 100) : null, laden: akku ? akku.charging : null
  }).catch(keinZugriff);
}
let sperre = null;
async function wachBleiben() {
  if (!aktiv() || !navigator.wakeLock || (sperre && !sperre.released)) return;
  try { sperre = await navigator.wakeLock.request('screen'); } catch (e) { console.warn('Wachbleiben:', e); }
}

// ---------- Anzeige ----------
function mal() {
  const r = rufGilt() ? ruf : null, merci = Date.now() < merciBis;
  const sicht = spielt ? 'stimm' : r ? 'alarm' : merci ? 'merci' : stimm ? 'stimm' : 'ruhe';
  for (const s of ['ruhe', 'alarm', 'stimm', 'merci']) zeig(s, s === sicht);
  document.body.dataset.sicht = sicht;
  document.body.dataset.art = sicht === 'alarm' ? r.art : '';
  document.body.classList.toggle('redt', spielt);
  if (sicht === 'alarm' && $('alarm').dataset.id !== r.id) {
    const a = RUEF[r.art];
    $('alarm').dataset.id = r.id;
    $('alarmbild').textContent = a.bild;
    $('alarmtext').textContent = a.gross || a.text;
    $('alarmvon').textContent = `${r.von || 'Obe'} rüeft`;
    $('antworte').replaceChildren(...a.antworte.map(t => {
      const b = document.createElement('button');
      b.textContent = t; b.onclick = () => antworten(r.id, t);
      return b;
    }));
  }
  if (sicht === 'stimm') {
    $('stimmtext').textContent = spielt ? `${stimm.von || 'Obe'} redt …` : `${stimm.von || 'Obe'} hät öppis gseit`;
    zeig('stimmchnoepf', !spielt);
  }
  const jetzt = new Date();
  $('zeit').textContent = jetzt.toLocaleTimeString('de-CH', { hour: '2-digit', minute: '2-digit' });
  $('netz').textContent = !verbunden ? 'Kei Verbindig. Rüef chömed grad nöd aa.' : !tonLaeuft() ? 'Ton isch us. Eimal tippe.' : '';
  // Uhr wandert, damit sich nichts in den Bildschirm einbrennt
  const m = jetzt.getMinutes();
  $('uhr').style.transform = `translate(${(m % 7 - 3) * 2.5}vw, ${(m % 11 - 5) * 2.2}vh)`;
}

// ---------- Rufe ----------
function pruefRuf() {
  if (rufGilt() && aktiv() && ruf.da !== ruf.id) HR.child('ruf/da').set(ruf.id).catch(keinZugriff);
  takt();
}
function takt() { // jede Sekunde: Anzeige und Lüüte
  mal();
  if (stimm && !spielt && Date.now() - stimmSeit > 5 * MIN) stimm = null;
  if (!rufGilt() || !aktiv() || spielt || nimmtAuf || !tonLaeuft()) return;
  const dringend = ruf.art === 'chind' || ruf.art === 'alex';
  if (Date.now() - letzterTon < (dringend ? 5000 : 10000)) return;
  letzterTon = Date.now();
  const stufe = Math.floor((serverzeit() - ruf.am) / 30000); // alle 30 Sekunden lauter
  TON[ruf.art](Math.min(1, (dringend ? 0.7 : 0.35) + stufe * 0.2));
  if (navigator.vibrate) navigator.vibrate([300, 150, 300]);
}
function antworten(id, text) {
  erledigt = id;
  $('mercitext').textContent = 'Wird gschickt …';
  merciBis = Date.now() + MIN; mal();
  HR.child('ruf').transaction(r => r && r.id === id ? { ...r, antwort: { id, text, am: JETZT } } : r === null ? null : undefined)
    .then(e => { $('mercitext').textContent = e.committed && e.snapshot.val() ? `«${text}» isch obe aacho.` : 'Obe hät\'s scho abbroche.'; merciBis = Date.now() + 4000; mal(); })
    .catch(e => { console.warn(e); erledigt = null; merciBis = 0; mal(); });
}

// ---------- Nachrichten ----------
async function spielNaechste() {
  if (spielt || nimmtAuf || !aktiv() || !tonLaeuft()) return;
  while (wartet.length && !nimmtAuf) {
    stimm = wartet.shift(); spielt = true; mal();
    TON.achtung(0.8); await warte(900);
    await spielStimm(stimm.d);
    HR.child('stimm/abe/' + stimm.id).remove();
    stimmSeit = Date.now();
  }
  spielt = false; mal();
}
let meine = null;
function melde(text, id) {
  $('funkstand').textContent = text;
  if (id) meine = id;
  setTimeout(() => { if ($('funkstand').textContent === text) $('funkstand').textContent = ''; }, 15000);
}

// ---------- Start ----------
function einschalten() {
  if (an) return;
  an = true;
  zeig('start', false); zeig('app', true);
  wachBleiben(); lebenszeichen(); pruefRuf(); spielNaechste();
}

mitLogin(() => {
  zeig('start', true);
  $('start').onclick = async () => {
    try { if (!document.fullscreenElement) await document.documentElement.requestFullscreen(); } catch (e) { /* egal */ }
    await tonWecken(); einschalten();
  };
  // Als App auf dem Startbildschirm erlaubt Chrome den Ton ohne Tippen: dann direkt loslegen
  let beruehrt = false;
  if (tonLaeuft()) einschalten();
  ac.onstatechange = () => { if (tonLaeuft() && !beruehrt) einschalten(); lebenszeichen(); spielNaechste(); mal(); };
  document.addEventListener('pointerdown', () => { beruehrt = true; tonWecken(); });
  $('nomal').onclick = async () => { if (spielt || !stimm) return; spielt = true; mal(); await spielStimm(stimm.d); spielt = false; stimmSeit = Date.now(); mal(); spielNaechste(); };
  $('ghoert').onclick = () => { stimm = null; mal(); };
  document.addEventListener('aufnahme', ev => { nimmtAuf = ev.detail; if (nimmtAuf && !spielt) stimm = null; if (!nimmtAuf) spielNaechste(); mal(); });
  redeKnopf('ufe', () => 'Alex', melde);

  document.addEventListener('visibilitychange', () => { lebenszeichen(); if (!document.hidden) { wachBleiben(); pruefRuf(); spielNaechste(); } });
  if (navigator.getBattery) navigator.getBattery().then(b => { akku = b; b.onchargingchange = lebenszeichen; lebenszeichen(); }).catch(() => {});

  db.ref('.info/connected').on('value', s => {
    verbunden = s.val() === true;
    if (verbunden) { ich.child('an').onDisconnect().set(false).catch(() => {}); lebenszeichen(); }
    mal();
  });
  HR.child('ruf').on('value', s => {
    const neu = s.val();
    if (neu && (!ruf || ruf.id !== neu.id)) { letzterTon = 0; merciBis = 0; }
    ruf = neu; pruefRuf();
  }, keinZugriff);
  HR.child('stimm/abe').on('child_added', s => {
    const n = s.val();
    if (serverzeit() - n.am > STIMM_GILT) { s.ref.remove(); return; }
    wartet.push({ id: s.key, von: n.von, d: n.d }); spielNaechste();
  }, keinZugriff);
  HR.child('stimm/ufe').on('child_removed', s => { if (s.key === meine) { meine = null; melde('Obe ghört.'); } });
  setInterval(takt, 1000);
  setInterval(() => { lebenszeichen(); wachBleiben(); }, 30000);
});
