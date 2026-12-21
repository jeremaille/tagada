/* Tagada – application équestre (balade, parcours GPS, carnet du cheval)
   © Ducoeur J. Toutes les données restent sur le téléphone. */
'use strict';
(function () {

/* ---------- Outils ---------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const natif = window.Android || null;
const DIRECT = { code: null, iv: null, trace: [], dernierPt: null, chute: 0, n: 0 };
/* Garder l'écran allumé : l'application Android le fait elle-même, le site utilise le « Wake Lock » du navigateur. */
const Ecran = { verrou: null, voulu: false,
  garder(oui) {
    this.voulu = oui;
    if (natif?.keepScreenOn) { natif.keepScreenOn(oui); return; }
    if (oui && navigator.wakeLock && !this.verrou) navigator.wakeLock.request('screen').then(v => { this.verrou = v; v.addEventListener('release', () => { this.verrou = null; }); }).catch(() => {});
    if (!oui && this.verrou) { this.verrou.release().catch(() => {}); this.verrou = null; }
  } };
document.addEventListener('visibilitychange', () => { if (!document.hidden && Ecran.voulu) Ecran.garder(true); });
const CLE = 'criniere.v1';
const COUL = { pas: '#b9d1a8', trot: '#2f5d3a', galop: '#c9932e', arret: '#d8cfc4' };
const NOM_ALLURE = { pas: 'Pas', trot: 'Trot', galop: 'Galop', arret: 'Arrêt' };
const MET = { pas: 3.8, trot: 5.8, galop: 7.3, arret: 1 };      // intensité pour le cavalier (1 = repos)
/* On compte seulement les calories dues à la balade (au-dessus du repos) : à l'arrêt, 0 kcal. */
const kcalNettes = (g, sec) => Math.max(0, MET[g] - 1) * (Number(D.cavalier.poids) || 75) * sec / 3600;
const EFFORT = { pas: 1, trot: 2.5, galop: 4, arret: 0 };        // points de charge par minute pour le cheval

function aujourdHui() { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
function dateLocale(iso) { if (!iso) return ''; const [a, m, j] = iso.slice(0, 10).split('-').map(Number); return new Date(a, m - 1, j); }
function dateFr(iso) { if (!iso) return '—'; const d = dateLocale(iso); return d.toLocaleDateString('fr-BE', { day: 'numeric', month: 'short', year: 'numeric' }); }
function joursAvant(iso) { const d = dateLocale(iso); const t = dateLocale(aujourdHui()); return Math.round((d - t) / 86400000); }
function duree(s) { s = Math.round(s || 0); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return h ? h + ' h ' + String(m).padStart(2, '0') : m + ' min ' + String(x).padStart(2, '0'); }
function chrono(s) { s = Math.floor(s || 0); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); }
function km(m) { return (m / 1000).toLocaleString('fr-BE', { minimumFractionDigits: 1, maximumFractionDigits: 1 }); }
function nb(v, d = 0) { return Number(v || 0).toLocaleString('fr-BE', { maximumFractionDigits: d }); }
function id() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
function distanceGPS(a, b) { const R = 6371000, r = Math.PI / 180; const dLat = (b[0] - a[0]) * r, dLon = (b[1] - a[1]) * r; const x = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dLon / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); }

/* ---------- Données ---------- */
const VIDE = {
  version: 1,
  cavalier: { poids: 75, taille: '', urgence: '', urgenceNom: '' },
  cheval: { nom: '', race: '', sexe: '', naissance: '', taille: '', poids: '', robe: '', puce: '', proprio: '', proprioTel: '', photo: '', vaccin: '', vaccinProchain: '', vermifuge: '', vermifugeProchain: '', vermifugeMarque: '', vermifugeMarquePrec: '', veto: '', vetoTel: '', marechal: '', marechalTel: '', osteo: '', osteoTel: '', dentiste: '', dentisteTel: '', marechalDer: '', marechalProch: '', osteoDer: '', osteoProch: '', dentisteDer: '', dentisteProch: '', santeAllergies: '', santeTraitements: '', santeBlessures: '' },
  reprise: { actif: false, debut: '', semaines: 6, consigne: '' },
  soins: [], sorties: [], parcours: [], concours: [], itineraires: [], autres: [], journal: [],
  reglages: { foulee: 3.5, arene: { l: 60, h: 40 } }
};
let D;
function charger() {
  /* Application Android : à la première ouverture, on reprend les données de l'ancienne version. */
  try { if (!localStorage.getItem(CLE) && natif && natif.recupererAnciennes) { const a = natif.recupererAnciennes(); if (a && a.length > 2) localStorage.setItem(CLE, a); } } catch (e) {}
  try { D = JSON.parse(localStorage.getItem(CLE)) || null; } catch (e) { D = null; }
  D = Object.assign(JSON.parse(JSON.stringify(VIDE)), D || {});
  for (const k of ['cavalier', 'cheval', 'reprise', 'reglages']) D[k] = Object.assign({}, VIDE[k], D[k] || {});
  if (!Array.isArray(D.autres)) D.autres = [];
  if (!Array.isArray(D.journal)) D.journal = [];
}
function sauver() { try { localStorage.setItem(CLE, JSON.stringify(D)); } catch (e) { toast('Mémoire pleine : la sauvegarde a échoué.'); } if (typeof planifierCloud === 'function') planifierCloud(); }
const nomCheval = () => D.cheval.nom || 'ton cheval';


/* ---------- Plusieurs chevaux ----------
   Le cheval choisi occupe la place habituelle (D.cheval, D.soins…). Les autres chevaux
   sont rangés à part dans D.autres, chacun avec sa fiche, ses soins et ses séances. */
const CHAMPS_CHEVAL = ['cheval', 'reprise', 'soins', 'sorties', 'concours', 'parcours', 'journal'];
function paquetActif() { const o = {}; CHAMPS_CHEVAL.forEach(k => o[k] = D[k]); return o; }
function poserPaquet(o) {
  const v = JSON.parse(JSON.stringify(VIDE));
  D.cheval = Object.assign({}, v.cheval, o.cheval || {}); D.reprise = Object.assign({}, v.reprise, o.reprise || {});
  D.soins = o.soins || []; D.sorties = o.sorties || []; D.concours = o.concours || []; D.parcours = o.parcours || []; D.journal = o.journal || [];
}
function changerCheval(i) {
  const choisi = D.autres[i]; if (!choisi) return;
  D.autres[i] = paquetActif(); poserPaquet(choisi); sauver();
  toast('Cheval choisi : ' + nomCheval());
}
function ajouterCheval() {
  if (!D.cheval.nom) { toast('Donne d\'abord un nom à ton cheval actuel dans sa fiche.'); aller('carnet', 'fiche'); return; }
  D.autres.push(paquetActif()); poserPaquet({}); sauver();
  toast('Nouveau cheval : remplis sa fiche'); aller('carnet', 'fiche');
}
/* Suppression d'un cheval : toujours après une confirmation bien claire (pas d'effacement par erreur).
   i = -1 pour le cheval choisi en ce moment, sinon sa place dans D.autres. */
function supprimerCheval(i = -1, ensuite) {
  const seul = !D.autres.length, pk = i < 0 ? paquetActif() : D.autres[i], nom = (pk.cheval && pk.cheval.nom) || 'ce cheval';
  fenetre(`<h2>Es-tu sûr de vouloir supprimer ${esc(nom)} ?</h2>
    <p style="margin:0">Sa fiche, ses soins, ses balades, ses records et son journal seront <b>effacés définitivement</b>. On ne pourra pas les récupérer.${seul ? ' Tu repartiras avec une fiche vide, pour un nouveau cheval.' : ''}</p>
    <div class="rang r2"><button class="btn contour" id="sc-non">Non, le garder</button><button class="btn" id="sc-oui" style="background:var(--rouge,#b3261e);color:#fff">Oui, supprimer</button></div>`, b => {
    $('#sc-non', b).onclick = fermer;
    $('#sc-oui', b).onclick = () => {
      if (i < 0) poserPaquet(seul ? {} : D.autres.shift()); else D.autres.splice(i, 1);
      sauver(); fermer(); toast(nom + ' a été supprimé'); if (ensuite) ensuite(); else aller('ecurie');
    };
  });
}
/* Liste de tous les chevaux, avec une poubelle à côté de chacun. */
function gererChevaux() {
  const tous = [{ pk: paquetActif(), i: -1 }].concat(D.autres.map((pk, i) => ({ pk, i })));
  fenetre(`<h2>Mes chevaux</h2>
    <div class="liste">${tous.map(x => { const c = x.pk.cheval || {}; return `<div style="align-items:center;gap:10px">
      <span style="display:flex;align-items:center;gap:10px;min-width:0">${c.photo ? `<img src="${esc(c.photo)}" alt="" style="width:44px;height:44px;border-radius:50%;object-fit:cover;flex:none">` : fer(44)}
      <span style="min-width:0"><b>${esc(c.nom || 'Sans nom')}</b>${x.i < 0 ? '<br><span class="petit">choisi en ce moment</span>' : ''}</span></span>
      ${(tous.length > 1 || (x.pk.cheval && x.pk.cheval.nom)) ? `<button class="suppr" data-supch="${x.i}" aria-label="Supprimer ${esc(c.nom || 'ce cheval')}" style="font-size:20px;margin-left:auto">🗑</button>` : ''}</div>`; }).join('')}</div>
    <button class="btn laiton" id="gc-ajout">+ Ajouter un cheval</button>
    <button class="btn contour" id="gc-ok">Fermer</button>`, b => {
    $$('[data-supch]', b).forEach(bt => bt.onclick = () => supprimerCheval(+bt.dataset.supch, () => { rendreEcurie(); gererChevaux(); }));
    $('#gc-ajout', b).onclick = () => { fermer(); ajouterCheval(); };
    $('#gc-ok', b).onclick = () => { fermer(); rendreEcurie(); };
  });
}
function choixChevaux() {
  if (!D.autres.length) return `<div class="section"><div class="rang ${D.cheval.nom ? 'r2' : ''}"><button class="btn contour" id="ch-ajout" style="height:44px;font-size:14px;white-space:nowrap;padding:0 8px">+ Ajouter un cheval</button>${D.cheval.nom ? '<button class="btn contour" id="ch-gerer" style="height:44px;font-size:14px;white-space:nowrap;padding:0 8px">🐴 Mes chevaux</button>' : ''}</div></div>`;
  return `<div class="section"><div style="display:flex;justify-content:space-between;align-items:center"><h2 style="margin:0">Mes chevaux</h2><button class="btn contour" id="ch-gerer" style="width:auto;height:36px;padding:0 14px;font-size:14px">Gérer</button></div><div style="height:8px"></div><div style="display:flex;gap:8px;overflow-x:auto;padding-bottom:4px">
    <span class="puce" style="background:var(--cuir);color:#fff;padding:8px 12px;font-size:14px;white-space:nowrap">${esc(D.cheval.nom || 'Sans nom')}</span>
    ${D.autres.map((o, i) => `<button class="puce" data-cheval="${i}" style="border:0;padding:8px 12px;font-size:14px;white-space:nowrap">${esc((o.cheval && o.cheval.nom) || 'Sans nom')}</button>`).join('')}
    <button class="puce" id="ch-ajout" style="border:1px dashed var(--laiton);background:#fff;padding:8px 12px;font-size:14px;white-space:nowrap">+ Ajouter</button></div></div>`;
}
function lierChevaux(el) {
  $$('[data-cheval]', el).forEach(b => b.onclick = () => { changerCheval(+b.dataset.cheval); rendreEcurie(); });
  const a = $('#ch-ajout', el); if (a) a.onclick = ajouterCheval;
  const g = $('#ch-gerer', el); if (g) g.onclick = gererChevaux;
}

/* ---------- Interface commune ---------- */
let tToast;
function toast(t) { const el = $('#toast'); el.textContent = t; el.style.display = 'block'; clearTimeout(tToast); tToast = setTimeout(() => el.style.display = 'none', 3200); }
function fenetre(html, lier) { $('#fenetre-boite').innerHTML = html; $('#fenetre').classList.add('ouvert'); if (lier) lier($('#fenetre-boite')); }
function fermer() { $('#fenetre').classList.remove('ouvert'); }
$('#fenetre').addEventListener('click', e => { if (e.target.id === 'fenetre') fermer(); });
function confirmer(texte, oui, libelle = 'Oui') {
  fenetre(`<h2>${esc(texte)}</h2><div class="rang r2"><button class="btn contour" id="f-non">Annuler</button><button class="btn cuir" id="f-oui">${esc(libelle)}</button></div>`, b => {
    $('#f-non', b).onclick = fermer; $('#f-oui', b).onclick = () => { fermer(); oui(); };
  });
}

let ecranActif = 'ecurie';
function aller(nom, sous) {
  if (nom === ecranActif && nom === 'forum' && F.ecoute) return;
  ecranActif = nom;
  $$('.ecran').forEach(e => e.classList.toggle('actif', e.id === 'ecran-' + nom));
  $$('#barre button').forEach(b => b.classList.toggle('actif', b.dataset.ecran === nom));
  if (nom === 'ecurie') rendreEcurie();
  if (nom === 'balade') rendreBalade(); else veilleGPS(false);
  if (nom === 'parcours') rendreParcours();
  if (nom === 'carnet') { if (sous) C.vue = sous; rendreCarnet(); }
  if (nom === 'compte') rendreCompte();
  if (nom === 'forum') rendreForum(); else forumArreter();
  $('#ecran-' + nom).scrollTop = 0;
}
window.addEventListener('online', () => { if (ecranActif === 'forum' && !F.ecoute) rendreForum(); });
$$('#barre button').forEach(b => b.onclick = () => aller(b.dataset.ecran));

/* ---------- Capteurs de mouvement ---------- */
const M = { buf: [], ecoute: false, pic: null, surPic: null };
function autoriserMouvement() {
  /* Sur iPhone, Safari demande l'autorisation des capteurs de mouvement après un appui. */
  if (window.DeviceMotionEvent && typeof DeviceMotionEvent.requestPermission === 'function') return DeviceMotionEvent.requestPermission().catch(() => 'denied');
  return Promise.resolve('granted');
}
function demarrerMouvement() {
  if (M.ecoute) return; M.ecoute = true;
  window.addEventListener('devicemotion', surMouvement);
}
function arreterMouvement() { M.ecoute = false; window.removeEventListener('devicemotion', surMouvement); M.buf = []; }
function surMouvement(e) {
  const a = e.accelerationIncludingGravity; if (!a || a.x == null) return;
  const m = Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z), t = performance.now();
  M.buf.push({ t, m }); while (M.buf.length && t - M.buf[0].t > 4000) M.buf.shift();
  if (M.surPic) M.surPic(m, t);
}
/* Analyse des 3 dernières secondes : agitation (écart type) et rythme dominant (autocorrélation). */
function analyseMouvement() {
  const now = performance.now(), s = M.buf.filter(p => now - p.t < 3000);
  if (s.length < 40) return { ok: false };
  const n = s.length, fs = n / ((s[n - 1].t - s[0].t) / 1000 || 1);
  const moy = s.reduce((a, p) => a + p.m, 0) / n; const x = s.map(p => p.m - moy);
  const v = x.reduce((a, b) => a + b * b, 0) / n, std = Math.sqrt(v);
  let best = 0, bestLag = 0;
  const lagMin = Math.max(2, Math.floor(fs / 4)), lagMax = Math.min(n - 5, Math.ceil(fs / 0.8));
  for (let L = lagMin; L <= lagMax; L++) { let c = 0; for (let i = 0; i + L < n; i++) c += x[i] * x[i + L]; c /= (n - L) * (v || 1); if (c > best) { best = c; bestLag = L; } }
  return { ok: true, std, freq: bestLag ? fs / bestLag : 0, conf: best };
}

/* ---------- ÉCURIE ---------- */
function chargeSemaine() {
  const lim = Date.now() - 7 * 86400000; let pts = 0;
  for (const s of D.sorties) {
    if (new Date(s.debut).getTime() < lim) continue;
    if (s.type === 'balade') for (const g in EFFORT) pts += (s.allures?.[g] || 0) / 60 * EFFORT[g];
    else pts += (s.duree || 0) / 60 * 3 + (s.sauts || 0) * 1.5;
  }
  return Math.min(100, Math.round(pts / 6));
}
/* Rappels de TOUS les chevaux de l'écurie, chacun avec le nom de son cheval. */
const PROS_RDV = { marechal: { nom: 'Maréchal-ferrant', jours: 49, texte: '7 semaines' }, osteo: { nom: 'Ostéopathe', mois: 6, texte: '6 mois' }, dentiste: { nom: 'Dentiste équin', mois: 12, texte: '1 an' } };
function rappels() {
  const r = [], auj = aujourdHui();
  [paquetActif()].concat(D.autres || []).forEach(pk => {
    const c = pk.cheval || {}, nom = c.nom || 'ton cheval';
    if (c.vaccinProchain) r.push({ date: c.vaccinProchain, titre: 'Rappel de vaccin', nom });
    if (c.vermifugeProchain) r.push({ date: c.vermifugeProchain, titre: 'Vermifuge', nom });
    for (const k in PROS_RDV) if (c[k + 'Proch']) r.push({ date: c[k + 'Proch'], titre: PROS_RDV[k].nom, nom });
    for (const s of (pk.soins || [])) if (s.date >= auj) r.push({ date: s.date, titre: s.type + (s.note ? ' : ' + s.note : ''), nom });
  });
  return r.sort((a, b) => a.date < b.date ? -1 : 1);
}
function quand(iso) { const j = joursAvant(iso); if (j < 0) return 'en retard'; if (j === 0) return "aujourd'hui"; if (j === 1) return 'demain'; if (j <= 14) return 'dans ' + j + ' jours'; return dateFr(iso); }
function rendreEcurie() {
  $('#aujourdhui').textContent = new Date().toLocaleDateString('fr-BE', { weekday: 'short', day: 'numeric', month: 'long' });
  const c = D.cheval, ch = chargeSemaine();
  const conseil = ch < 35 ? `Semaine légère : ${esc(nomCheval())} est prêt(e) à travailler.` : ch < 75 ? 'Travail modéré. Une balade au pas ou un jour de repos fera du bien.' : 'Semaine chargée : prévois un jour de repos.';
  const a = Math.PI * (1 - ch / 100), ex = 66 + 56 * Math.cos(a), ey = 70 - 56 * Math.sin(a);
  const age = c.naissance ? Math.floor((dateLocale(aujourdHui()) - dateLocale(c.naissance)) / 31557600000) : null;
  const infos = [c.sexe, age != null ? age + ' ans' : '', c.taille ? (c.taille / 100).toLocaleString('fr-BE') + ' m' : ''].filter(Boolean).join(' · ');
  const plusieurs = (D.autres || []).length > 0;
  const r = rappels().slice(0, plusieurs ? 6 : 4);
  $('#ecurie-contenu').innerHTML = `
  <a class="plaque" href="#" id="vers-fiche">
    <div class="avatar">${c.photo ? `<img src="${esc(c.photo)}" alt="">` : fer(64)}</div>
    <div style="flex:1"><div class="titre" style="font-weight:800;font-size:22px"><span class="nom-or">${esc(c.nom || 'Ton cheval')}${paillettes(16)}</span></div>
    <div style="font-size:13px;color:var(--doux)">${esc(infos || 'Touche ici pour remplir sa fiche')}</div></div>
    <span class="puce" style="white-space:nowrap;background:${ch < 35 ? '#e3efdc' : ch < 75 ? '#fdecc8' : '#f8d7d3'};color:${ch < 35 ? '#2f5233' : ch < 75 ? '#7a4b00' : '#8a1f14'}">${ch < 75 ? 'En forme' : 'Fatigué'} · ${ch} %</span>
  </a>
  ${choixChevaux()}
  <div class="section" style="padding-top:4px"><button id="btn-compte" aria-label="Mon compte">👤 Mon compte <span class="petit">· contact d'urgence, sauvegarde…</span></button></div>
  <div class="section"><h2 style="margin-bottom:0">Que fait-on aujourd'hui ?</h2>
    <div class="petit" style="margin:2px 0 10px">${(d => d.charAt(0).toUpperCase() + d.slice(1))(new Date().toLocaleDateString('fr-BE', { weekday: 'long', day: 'numeric', month: 'long' }))}</div>
    <div class="rang r3 modes">
      <a href="#" data-va="balade" class="tuile" style="background-image:url(img/tuile-balade.jpg)"><span>Balade</span></a>
      <a href="#" data-va="parcours" class="tuile" style="background-image:url(img/tuile-parcours.jpg)"><span>Parcours</span></a>
      <a href="#" data-va="carnet" data-sous="travail" class="tuile" style="background-image:url(img/tuile-soins.jpg)"><span>Soins</span></a>
    </div></div>
  <div class="section"><h2>À ne pas oublier</h2>
    <div class="liste rappels-or">${r.length ? r.map((x, i) => `<div><span><b style="color:var(--cuir)">${esc(x.nom)}</b> · ${esc(x.titre)}</span><span style="display:flex;gap:8px;align-items:center"><span style="font-size:13px;font-weight:600;color:${joursAvant(x.date) <= 7 ? '#a35d00' : 'var(--doux)'}">${quand(x.date)}</span><button class="suppr" data-eagenda="${i}" aria-label="Ajouter à mon agenda" style="font-size:18px">📅</button></span></div>`).join('') : '<div><span class="petit">Aucun rendez-vous. Ajoute les soins dans le Carnet.</span></div>'}</div>
    ${boutonRappels()}
  </div>
  <p style="margin:6px 0 18px;text-align:center;font-size:12px;letter-spacing:.3px;color:var(--doux)">Tagada · © Ducoeur J.</p>`;
  $('#vers-fiche').onclick = e => { e.preventDefault(); aller('carnet', 'fiche'); };
  const bc = $('#btn-compte'); if (bc) { bc.onclick = () => aller('compte'); bc.classList.toggle('alerte-compte', !D.cavalier.urgence); }
  const br = $('#e-rappels'); if (br) br.onclick = activerRappels;
  $$('[data-eagenda]').forEach(b => b.onclick = () => { const x = r[+b.dataset.eagenda]; if (x) ajouterAgenda(x.titre + ' – ' + x.nom, x.date, ''); });
  lierChevaux($('#ecurie-contenu'));
  $$('[data-va]', $('#ecurie-contenu')).forEach(a => a.onclick = e => { e.preventDefault(); aller(a.dataset.va, a.dataset.sous); });
}
// Photo du cheval choisi s'il en a une ; sinon le fer à cheval par défaut.
function photoCheval(t) {
  const ph = D.cheval && D.cheval.photo;
  if (!ph) return fer(t);
  return `<img src="${esc(ph)}" alt="${esc(nomCheval())}" width="${t}" height="${t}" style="width:${t}px;height:${t}px;border-radius:50%;object-fit:cover;flex:none;border:3px solid #f0c14b;box-shadow:0 2px 8px rgba(0,0,0,.35)">`;
}
// Petites paillettes dorées qui scintillent autour du nom du cheval (positions et rythmes au hasard).
function paillettes(n) {
  let h = '';
  for (let i = 0; i < n; i++) {
    const x = Math.round(Math.random() * 104 - 2), y = Math.round(Math.random() * 130 - 15), t = (5 + Math.random() * 5).toFixed(1);
    h += `<i class="etoile" style="left:${x}%;top:${y}%;font-size:${t}px;animation-delay:${(Math.random() * 2.2).toFixed(2)}s;animation-duration:${(1.4 + Math.random() * 1.2).toFixed(2)}s">✦</i>`;
  }
  return h;
}
function fer(t) { return `<img src="img/fer.jpg" alt="" width="${t}" height="${t}" style="width:${t}px;height:${t}px;border-radius:50%;object-fit:cover;flex:none;box-shadow:0 2px 8px rgba(0,0,0,.35)">`; }

/* ---------- Carte gardée en mémoire (pour les bois sans réseau) ----------
   Chaque morceau de carte affiché est rangé dans le téléphone. Sans réseau, Tagada
   réutilise ces morceaux. Aucun téléchargement en masse : seulement ce qui a été regardé. */
const MEMOIRE_CARTE = 'tagada-cartes-v1', MAX_TUILES = 6000, RAFRAICHIR = 30 * 86400000;
let memoireCarte = null, tuilesAjoutees = 0;
/* Quand on choisit un parcours (avec du réseau), on range d'avance toute la carte autour du tracé,
   pour qu'elle s'affiche même sans réseau dans les bois. Zooms 14 à 16 seulement, quelques Mo au plus. */
function tuileDe(ll, z) {
  const n = 2 ** z, r = ll[0] * Math.PI / 180;
  return [Math.floor((ll[1] + 180) / 360 * n), Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n)];
}
function prechargerParcours(trace) {
  if (!trace || trace.length < 2 || !navigator.onLine || !window.caches) return;
  const urls = new Set();
  [14, 15, 16].forEach(z => {
    const marge = z < 16 ? 1 : 0;
    trace.forEach(ll => {
      const [x, y] = tuileDe(ll, z);
      for (let dx = -marge; dx <= marge; dx++) for (let dy = -marge; dy <= marge; dy++) {
        urls.add(`https://tile.openstreetmap.org/${z}/${x + dx}/${y + dy}.png`);
        urls.add(`https://tile.waymarkedtrails.org/riding/${z}/${x + dx}/${y + dy}.png`);
      }
    });
  });
  const liste = [...urls].slice(0, 1200);
  let nouvelles = 0;
  ouvrirMemoire().then(c => {
    if (!c) return;
    let i = 0;
    const suivant = () => {
      if (i >= liste.length || !navigator.onLine) return Promise.resolve();
      const url = liste[i++];
      return c.match(url).then(r => {
        if (r && Date.now() - Number(r.headers.get('x-tagada-date') || 0) < RAFRAICHIR) return;
        return fetch(url, { mode: 'cors', credentials: 'omit' }).then(rep => rep.ok ? rep.blob().then(b => {
          nouvelles++;
          return c.put(url, new Response(b, { headers: { 'Content-Type': b.type || 'image/png', 'x-tagada-date': String(Date.now()) } }));
        }) : null);
      }).catch(() => {}).then(suivant);
    };
    return Promise.all([suivant(), suivant(), suivant()]).then(() => {
      if (nouvelles) { toast('🗺️ Carte du parcours gardée dans le téléphone, même sans réseau ✓'); nettoyerMemoire(c); }
    });
  }).catch(() => {});
}
function ouvrirMemoire() { if (!memoireCarte && window.caches) memoireCarte = caches.open(MEMOIRE_CARTE).catch(() => null); return memoireCarte || Promise.resolve(null); }
function nettoyerMemoire(c) { c.keys().then(k => { const trop = k.length - MAX_TUILES; for (let i = 0; i < trop; i++) c.delete(k[i]); }).catch(() => {}); }
L.TileLayer.Memoire = L.TileLayer.extend({
  createTile(coords, fait) {
    const img = document.createElement('img');
    img.alt = ''; img.setAttribute('role', 'presentation');
    const url = this.getTileUrl(coords), cle = url.replace(/\/\/[abc]\.tile\.opentopomap/, '//tile.opentopomap');
    const montrer = blob => { const u = URL.createObjectURL(blob); img.onload = () => { URL.revokeObjectURL(u); fait(null, img); }; img.onerror = () => { URL.revokeObjectURL(u); fait(new Error('tuile'), img); }; img.src = u; };
    const direct = () => { img.onload = () => fait(null, img); img.onerror = () => fait(new Error('tuile'), img); img.src = url; };
    ouvrirMemoire().then(c => {
      if (!c) { direct(); return; }
      c.match(cle).then(r => {
        const age = r ? Date.now() - Number(r.headers.get('x-tagada-date') || 0) : Infinity;
        if (r && (age < RAFRAICHIR || !navigator.onLine)) { r.blob().then(montrer, direct); return; }
        /* Réseau d'abord ; s'il ne répond pas en 4 secondes (bois, mauvais signal), on prend la carte gardée. */
        const ctl = window.AbortController ? new AbortController() : null, minut = ctl && setTimeout(() => ctl.abort(), 4000);
        fetch(url, { mode: 'cors', credentials: 'omit', signal: ctl ? ctl.signal : undefined }).then(rep => {
          clearTimeout(minut);
          if (!rep.ok) throw new Error('http');
          return rep.blob().then(b => {
            montrer(b);
            c.put(cle, new Response(b, { headers: { 'Content-Type': b.type || 'image/png', 'x-tagada-date': String(Date.now()) } })).catch(() => {});
            if (++tuilesAjoutees % 200 === 0) nettoyerMemoire(c);
          });
        }).catch(() => { if (r) r.blob().then(montrer, direct); else direct(); });
      }).catch(direct);
    }, direct);
    return img;
  }
});
const coucheCarte = (url, o) => new L.TileLayer.Memoire(url, o);

/* ---------- BALADE ---------- */
const B = { etat: 'pret', carte: null, trace: null, point: null, suivre: true, watch: null, tick: null, s: null, derniere: null, vitesse: null, precision: null, chute: null };
function nouvelleSortie() { return { id: id(), type: 'balade', debut: new Date().toISOString(), duree: 0, distance: 0, allures: { pas: 0, trot: 0, galop: 0, arret: 0 }, foulees: 0, kcal: 0, trace: [], ruban: [], allure: 'arret', cadence: 0 }; }
function initCarte() {
  if (B.carte || !window.L) return;
  B.carte = L.map('carte', { zoomControl: false, attributionControl: true }).setView([50.45, 4.6], 8);
  const plan = coucheCarte('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(B.carte);
  const relief = coucheCarte('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', { maxZoom: 17, subdomains: 'abc', attribution: '© OpenStreetMap, © OpenTopoMap' });
  const equi = coucheCarte('https://tile.waymarkedtrails.org/riding/{z}/{x}/{y}.png', { maxZoom: 18, opacity: 0.9, attribution: 'Pistes cavalières : © waymarkedtrails.org' }).addTo(B.carte);
  B.membres = L.layerGroup().addTo(B.carte);
  B.reperes = L.layerGroup().addTo(B.carte);
  L.control.layers({ 'Plan': plan, 'Relief et sentiers': relief }, { 'Pistes cavalières balisées (violet)': equi, 'Itinéraires des membres (orange)': B.membres, 'Points utiles (📍)': B.reperes }, { position: 'topright' }).addTo(B.carte);
  B.carte.on('popupopen', lierPopupRepere);
  setTimeout(() => { chargerCommunaute(); majCoucheMembres(); chargerReperes(); }, 1500);
  L.control.zoom({ position: 'bottomright' }).addTo(B.carte);
  B.trace = L.polyline([], { color: '#2b1d13', weight: 5 }).addTo(B.carte);
  B.point = L.marker([0, 0], { icon: L.divIcon({ className: '', html: '<div class="pt-gps"><div class="pt-dir"><i></i></div><b></b></div>', iconSize: [40, 40], iconAnchor: [20, 20] }), interactive: false, keyboard: false });
  B.carte.on('dragstart', () => B.suivre = false);
  localiser(false);
}
/* Le point bleu glisse en douceur d'une position à l'autre ; une flèche montre la direction quand on avance. */
function deplacerPoint(ll, cap) {
  if (!B.point) return;
  if (!B.carte.hasLayer(B.point)) { B.point.setLatLng(ll).addTo(B.carte); B.ptAff = ll; }
  const dep = B.ptAff || ll;
  if (distanceGPS(dep, ll) > 150) { B.ptAff = ll; B.point.setLatLng(ll); }
  else {
    cancelAnimationFrame(B.ptAnim); const t0 = performance.now(), duree = 900;
    const pas = now => { const k = Math.min(1, (now - t0) / duree), e = k * (2 - k);
      B.ptAff = [dep[0] + (ll[0] - dep[0]) * e, dep[1] + (ll[1] - dep[1]) * e]; B.point.setLatLng(B.ptAff);
      if (k < 1) B.ptAnim = requestAnimationFrame(pas); };
    B.ptAnim = requestAnimationFrame(pas);
  }
  const el = B.point.getElement && B.point.getElement();
  if (el) { const d = el.querySelector('.pt-dir'); if (cap != null) { d.style.opacity = 1; d.style.transform = 'rotate(' + Math.round(cap) + 'deg)'; } else d.style.opacity = 0; }
}
function capEntre(a, b) {   // direction (en degrés, 0 = nord) pour aller de a vers b
  const r = Math.PI / 180, y = Math.sin((b[1] - a[1]) * r) * Math.cos(b[0] * r), x = Math.cos(a[0] * r) * Math.sin(b[0] * r) - Math.sin(a[0] * r) * Math.cos(b[0] * r) * Math.cos((b[1] - a[1]) * r);
  return (Math.atan2(y, x) / r + 360) % 360;
}
/* ---------- Voyant GPS avant le départ ----------
   Tant qu'on est sur l'écran Balade (sans balade en cours), le GPS reste à l'écoute pour montrer
   la qualité du signal et laisser le téléphone « accrocher » les satellites avant de partir. */
function qualiteGPS(acc) { return acc == null ? { t: 'recherche…', c: '#6b5d50', f: '#efe6da', n: 0 } : acc <= 15 ? { t: 'bon', c: '#1d4321', f: '#dcefd8', n: 3 } : acc <= 35 ? { t: 'moyen', c: '#6b3a00', f: '#ffe2b8', n: 2 } : { t: 'faible', c: '#8a1f14', f: '#f8d7d3', n: 1 }; }
function majVoyantGPS() {
  const v = $('#b-voyant'); if (!v) return;
  const q = qualiteGPS(B.accPre);
  v.style.background = q.f; v.style.color = q.c;
  v.innerHTML = `<span class="barres-gps">${[1, 2, 3].map(i => `<i style="height:${4 + i * 4}px;background:${i <= q.n ? q.c : 'rgba(0,0,0,.15)'}"></i>`).join('')}</span><span><b>Signal GPS : ${q.t}</b>${B.accPre != null ? ` <span style="opacity:.8">(±${Math.round(B.accPre)} m)</span>` : ''}${q.n < 3 ? `<br><span style="font-size:12px;opacity:.85">${q.n === 0 ? 'Le téléphone cherche les satellites, reste à l\'extérieur.' : 'Attends quelques secondes à découvert, ça va s\'améliorer.'}</span>` : ''}</span>`;
}
function veilleGPS(on) {
  if (on && B.veillePre == null && B.watch == null && navigator.geolocation) {
    B.veillePre = navigator.geolocation.watchPosition(p => {
      if (B.watch != null) return;
      B.accPre = p.coords.accuracy; B.precision = p.coords.accuracy;
      const ll = [p.coords.latitude, p.coords.longitude];
      if (B.carte) { deplacerPoint(ll, null); if (B.suivre && B.accPre < 100) B.carte.setView(ll, Math.max(B.carte.getZoom(), 15), { animate: false }); }
      majVoyantGPS();
    }, () => {}, { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 });
  } else if (!on && B.veillePre != null) { navigator.geolocation.clearWatch(B.veillePre); B.veillePre = null; }
}
const DIAG = { perm: '?', err: '-', debut: 0 };
function localiser(appui) {
  if (!navigator.geolocation) { toast('La localisation n\'est pas disponible sur ce téléphone.'); return; }
  if (appui) toast('Recherche de ta position…');
  /* Le téléphone donne d'abord une position approximative (Wi-Fi, antennes), puis la vraie position GPS.
     On ne s'arrête donc pas à la première réponse : on garde à chaque fois la plus précise, jusqu'à ±25 m (ou 90 s). */
  if (B.loc) B.loc.stop(true);
  let recu = false, meilleure = Infinity, veille = null, arret = null;
  DIAG.debut = Date.now(); DIAG.err = '-';
  const stop = muet => {
    clearTimeout(garde); clearTimeout(arret);
    if (veille != null) { navigator.geolocation.clearWatch(veille); veille = null; }
    if (B.loc === etat) B.loc = null;
    if (muet || !appui) return;
    if (!recu) toast('Position introuvable pour l\'instant. Va près d\'une fenêtre ou à l\'extérieur, puis touche ◎.');
    if (recu && meilleure > 200) toast('Position seulement approximative (±' + Math.round(meilleure) + ' m). Va à l\'extérieur, ou active la « Position exacte » (bouton ◎ puis explications).');
  };
  const etat = { stop }; B.loc = etat;
  /* Pas de réponse après 12 s : si l'autorisation n'est pas sûre, on explique quoi faire. */
  /* Autorisation déjà donnée : le GPS cherche simplement encore (à l'intérieur, il peut lui falloir du temps). */
  const garde = setTimeout(() => { if (recu || !appui) return; if (DIAG.perm === 'granted') toast('Le GPS cherche encore… approche-toi d\'une fenêtre ou va dehors.'); else aideLocalisation('silence'); }, 12000);
  arret = setTimeout(stop, 90000);
  const ok = p => {
    if (B.loc !== etat) return;
    if (B.watch != null) { stop(true); return; } /* une balade est en cours : c'est elle qui suit la position */
    const acc = p.coords.accuracy || 9999;
    const premier = !recu; recu = true; clearTimeout(garde);
    if (acc >= meilleure) return; /* on ne remplace jamais une position par une moins précise */
    meilleure = acc;
    const ll = [p.coords.latitude, p.coords.longitude];
    deplacerPoint(ll, null); B.accPre = B.accPre == null ? acc : Math.min(B.accPre, acc); majVoyantGPS();
    if (premier || B.suivre) { B.carte.setView(ll, Math.max(B.carte.getZoom(), 15)); B.suivre = true; }
    if (acc <= 25) { if (appui) toast('Position trouvée ✓ (±' + Math.round(acc) + ' m)'); stop(); }
    else if (premier && appui) toast('Position approximative (±' + Math.round(acc) + ' m)… recherche du GPS, reste un instant à l\'extérieur.');
  };
  const ko = err => {
    DIAG.err = err.code + ' ' + (err.message || '');
    if (B.loc !== etat) return;
    if (err.code === 1) { stop(); aideLocalisation('refus'); return; }
    /* Délai dépassé ou signal absent : on n'abandonne pas, l'écoute continue du GPS reste active jusqu'à 90 s. */
  };
  if (navigator.permissions?.query) navigator.permissions.query({ name: 'geolocation' }).then(st => { DIAG.perm = st.state; if (st.state === 'denied' && !recu && B.loc === etat) { stop(); if (appui) aideLocalisation('refus'); } }).catch(() => {});
  /* Deux demandes en même temps : une position rapide (même approximative ou récente) pour afficher tout de suite un point,
     puis le vrai GPS qui vient la préciser dès qu'il capte. */
  navigator.geolocation.getCurrentPosition(ok, e => ko(e), { enableHighAccuracy: false, timeout: 30000, maximumAge: 300000 });
  navigator.geolocation.getCurrentPosition(ok, e => ko(e), { enableHighAccuracy: true, timeout: 60000, maximumAge: 0 });
  try { veille = navigator.geolocation.watchPosition(ok, e => ko(e), { enableHighAccuracy: true, maximumAge: 0 }); } catch (e) {}
}
function aideLocalisation(cas) {
  if (document.querySelector('#al-ok')) return;
  const iphone = /iPhone|iPad|iPod/.test(navigator.userAgent);
  const etapes = natif
    ? '<li>Ouvre les <b>Paramètres</b> du téléphone → <b>Applications</b> → <b>Tagada</b>.</li><li><b>Autorisations</b> → <b>Position</b> → <b>Autoriser seulement si l\'appli est en cours d\'utilisation</b>, et active <b>Position exacte</b>.</li>'
    : iphone
      ? '<li>Ouvre <b>Réglages</b> → <b>Confidentialité et sécurité</b> → <b>Service de localisation</b> : il doit être activé.</li><li>Dans la même liste, touche <b>Sites web Safari</b> → <b>Lorsque l\'app est active</b>, et active <b>Position exacte</b>.</li><li>Reviens dans Tagada et touche le bouton ◎ sur la carte.</li>'
      : '<li>Vérifie que la <b>Position</b> du téléphone est activée (menu du haut de l\'écran).</li><li>Ouvre <b>Chrome</b> → les <b>3 points</b> → <b>Paramètres</b> → <b>Paramètres des sites</b> → <b>Tous les sites</b>.</li><li>Touche <b>' + location.hostname + '</b> → <b>Position</b> → <b>Autoriser</b>.</li><li>Pour une position précise : <b>Paramètres</b> du téléphone → <b>Applications</b> → <b>Chrome</b> → <b>Autorisations</b> → <b>Position</b> → active <b>Utiliser la position exacte</b>.</li><li>Reviens dans Tagada et touche le bouton ◎ sur la carte.</li>';
  const titre = cas === 'silence' ? '📍 Ta position ne répond pas' : '📍 Tagada n\'a pas accès à ta position';
  const intro = cas === 'silence' ? 'Le téléphone ne donne pas la position à Tagada, sans doute parce que la demande d\'autorisation a été cachée ou bloquée. Autorise-la à la main :' : 'Sans la position, la carte et l\'enregistrement des balades ne peuvent pas fonctionner.';
  fenetre(`<h2>${titre}</h2><p style="margin:0 0 8px">${intro}</p>
    <ol style="margin:0 0 12px;padding-left:20px;display:flex;flex-direction:column;gap:6px">${etapes}</ol>
    <p class="petit" style="margin:0 0 10px;opacity:.7">Détails pour Jérémy : autorisation « ${DIAG.perm} » · réponse ${DIAG.err} · ${Math.round((Date.now() - DIAG.debut) / 1000)} s · ${window.isSecureContext ? 'sécurisé' : 'non sécurisé'} · ${matchMedia('(display-mode: standalone)').matches ? 'icône' : 'navigateur'}</p>
    <button class="btn laiton" id="al-ok">J'ai compris</button>`, b => { $('#al-ok', b).onclick = fermer; });
}
function rendreBalade() {
  const el = $('#ecran-balade');
  if (!$('#carte', el)) {
    el.innerHTML = `<div style="position:relative"><div id="carte"></div>
      <button id="recentrer" aria-label="Me recentrer" style="position:absolute;left:12px;bottom:34px;z-index:500;width:46px;height:46px;border:0;border-radius:12px;background:#fff;box-shadow:0 1px 4px rgba(0,0,0,.3)"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#4a2e1c" stroke-width="2"><circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg></button></div>
      <button id="b-repere" aria-label="Ajouter un point utile" style="position:absolute;left:12px;top:12px;z-index:500;width:46px;height:46px;border:0;border-radius:12px;background:#fff;box-shadow:0 1px 4px rgba(0,0,0,.3);font-size:22px">📍</button>
      <button id="b-legende" aria-label="Légende de la carte" style="position:absolute;left:12px;top:66px;z-index:500;width:46px;height:46px;border:0;border-radius:12px;background:#fff;box-shadow:0 1px 4px rgba(0,0,0,.3);font-size:20px;font-weight:800;color:#4a2e1c">ℹ️</button>
      <div id="legende-carte" hidden>
        <b>Légende</b>
        <div><i style="height:6px;background:#d62828;box-shadow:0 0 0 2.5px #fff,0 0 0 3.5px #ccc"></i>Le parcours que tu suis</div>
        <div><i style="height:0;border-top:4px dotted #1e6fd9"></i>Chemin pour rejoindre le parcours</div>
        <div><i style="height:3px;background:#e06a1f"></i>Itinéraires des membres</div>
        <div><i style="height:4px;background:#7b3fbf"></i>Pistes cavalières balisées</div>
        <div><span class="leg-pt"></span>Toi</div>
        <div><span style="width:34px;text-align:center">📍</span>Points utiles (eau, danger…)</div>
        <button class="btn contour" id="legende-ok" style="height:38px;font-size:14px;margin-top:4px">Fermer</button>
      </div></div>
      <div id="balade-panneau"></div>`;
    $('#b-repere').onclick = ajouterRepere;
    $('#b-legende').onclick = () => { const l = $('#legende-carte'); l.hidden = !l.hidden; };
    $('#legende-ok').onclick = () => { $('#legende-carte').hidden = true; };
    $('#recentrer').onclick = () => { B.suivre = true; const ll = B.point.getLatLng(); if (ll.lat && B.carte.hasLayer(B.point)) B.carte.setView(ll, Math.max(B.carte.getZoom(), 15)); /* hors balade : on redemande toujours la position, avec un message qui donne la précision */ if (B.watch == null) localiser(true); else toast('Position GPS : ±' + Math.round(B.precision || 0) + ' m'); };
    setTimeout(initCarte, 30);
  } else if (B.carte) setTimeout(() => B.carte.invalidateSize(), 30);
  panneauBalade();
}
function panneauBalade() {
  const p = $('#balade-panneau'); if (!p) return;
  if (B.etat === 'pret') {
    const dern = D.sorties.filter(s => s.type === 'balade').slice(-3).reverse();
    p.innerHTML = `<div class="section" style="display:flex;flex-direction:column;gap:12px">
      ${P.guide ? `<div class="alerte cadre-or" style="display:flex;justify-content:space-between;align-items:center;gap:10px"><span><strong>Parcours à suivre :</strong><br>${esc(P.guide.nom)} · ${km(P.guide.distance)} km</span><button class="btn contour" id="g-stop" style="width:auto;height:40px;font-size:14px">Retirer</button></div>` : `<button class="btn contour" id="g-choisir" style="height:44px;font-size:15px">Suivre un parcours enregistré</button>`}
      <div id="b-meteo" class="carte-blanche" style="font-size:15px">⛅ Météo : chargement…</div>
      <div id="b-voyant" class="voyant-gps"></div>
      <button class="btn foret" id="partir">Partir avec ${esc(nomCheval())}</button>
      <label style="display:flex;gap:10px;align-items:center;font-size:15px"><input type="checkbox" id="p-voix" style="width:22px;height:22px" ${D.reglages.voix ? 'checked' : ''}> 🔊 Annonces vocales (virages, sortie du parcours)</label>
      ${D.reglages.voix ? `<label style="display:flex;gap:10px;align-items:center;font-size:14px;margin-left:32px;margin-top:-6px"><input type="checkbox" id="p-voixkm" style="width:20px;height:20px" ${D.reglages.voixKm ? 'checked' : ''}> Bilan à chaque kilomètre</label>` : ''}
      <label style="display:flex;gap:10px;align-items:center;font-size:15px"><input type="checkbox" id="p-direct" style="width:22px;height:22px" ${D.reglages.directAuto ? 'checked' : ''}> 📍 Partager ma position en direct avec un proche</label>
      <div class="alerte"><strong>À cheval en forêt wallonne :</strong> routes et chemins (plus d'1 m de large) autorisés ; sentiers étroits interdits, sauf balisage spécial. En période de chasse, respectez les panneaux rouges.</div>
      <p class="petit" style="margin:0">Garde le téléphone dans une poche fermée ou une sacoche bien fixée : l'application reconnaît les allures grâce aux secousses. L'écran reste allumé pendant la balade (tu peux baisser la luminosité).</p>
      ${dern.length ? `<h2 style="margin:6px 0 0">Dernières balades</h2><div class="liste">${dern.map(s => `<div style="flex-wrap:wrap"><span>${dateFr(s.debut)}<br><span class="petit">${km(s.distance)} km · ${duree(s.duree)} · ${nb(s.kcal)} kcal${s.vmax ? ' · max ' + nb(s.vmax, 1) + ' km/h' : ''}</span></span><span style="display:flex;gap:6px;align-items:center;margin-left:auto"><button class="btn contour" data-garder="${s.id}" style="width:auto;height:40px;font-size:13px;padding:0 10px">Enregistrer le parcours</button><button class="btn contour" data-supbalade="${s.id}" aria-label="Supprimer cette balade" style="width:40px;height:40px;font-size:16px;padding:0">🗑</button></span></div>`).join('')}</div>` : ''}
    </div>`;
    majVoyantGPS(); veilleGPS(true);
    $('#partir').onclick = () => {
      if (qualiteGPS(B.accPre).n >= 2) { demarrerBalade(); return; }
      fenetre(`<h2>Le signal GPS est encore ${B.accPre == null ? 'introuvable' : 'faible'}</h2>
        <p style="margin:0">Pour une distance juste, attends quelques secondes à découvert que le voyant passe à <b>moyen</b> ou <b>bon</b>.</p>
        <div class="rang r2"><button class="btn contour" id="g-att">Attendre</button><button class="btn foret" id="g-go">Partir quand même</button></div>`, b => {
        $('#g-att', b).onclick = fermer; $('#g-go', b).onclick = () => { fermer(); demarrerBalade(); };
      });
    };
    $('#p-direct').onchange = e => { D.reglages.directAuto = e.target.checked; sauver(); };
    $('#p-voix').onchange = e => { D.reglages.voix = e.target.checked; sauver(); if (D.reglages.voix) parler('Annonces vocales activées.'); panneauBalade(); };
    const vk = $('#p-voixkm'); if (vk) vk.onchange = e => { D.reglages.voixKm = e.target.checked; sauver(); };
    afficherMeteo();
    const gs = $('#g-stop'); if (gs) gs.onclick = arreterGuide;
    const gc = $('#g-choisir'); if (gc) gc.onclick = () => { if (!D.itineraires.length) { toast('Aucun parcours enregistré pour l\'instant.'); return; } aller('parcours'); };
    $$('[data-supbalade]', p).forEach(b => b.onclick = () => confirmer('Supprimer cette balade de l\'historique ?', () => { D.sorties = D.sorties.filter(x => x.id !== b.dataset.supbalade); sauver(); panneauBalade(); toast('Balade supprimée'); }, 'Supprimer'));
    $$('[data-garder]', p).forEach(b => b.onclick = () => { const x = D.sorties.find(y => y.id === b.dataset.garder); if (x) enregistrerParcours(x.trace, 'Balade du ' + dateFr(x.debut)); });
    return;
  }
  const s = B.s;
  p.innerHTML = `<div style="background:var(--foret);color:#fff;padding:14px 20px">
      <div style="display:flex;justify-content:space-between;font-size:13px;color:#d7e6d3"><span>${esc(nomCheval())}</span><span>${B.etat === 'pause' ? '❚❚ en pause' : '● enregistrement'}</span></div>
      <div style="display:flex;justify-content:space-between;align-items:flex-end;gap:10px"><div>
        <div style="font-size:14px;color:#d7e6d3">Allure en ce moment</div>
        <div class="allure-grande" id="b-allure">${NOM_ALLURE[s.allure]}</div>
        <div style="font-size:14px;color:#d7e6d3" id="b-cadence"></div></div>${photoCheval(80)}</div></div>
    <div class="section" style="display:flex;flex-direction:column;gap:16px">
      <div id="b-gps" class="alerte" style="display:none"></div>
      ${P.guide ? `<div id="b-guide" class="alerte"><strong>${esc(P.guide.nom)}</strong> : en attente du GPS…</div>` : ''}
      <div class="chiffres"><div><b id="b-duree">0:00</b><span class="petit"> durée</span></div><div><b id="b-dist">0,0</b><span class="petit"> km</span></div><div><b id="b-vit">0</b><span class="petit"> km/h</span></div></div>
      <div><h2>Le ruban de la sortie</h2><div class="ruban" id="b-ruban"></div>
      <div class="legende" style="margin-top:8px">${['pas', 'trot', 'galop', 'arret'].map(g => `<span><i style="background:${COUL[g]}"></i>${NOM_ALLURE[g]}</span>`).join('')}</div></div>
      <div class="deux"><div><div class="petit">Pour ${esc(nomCheval())}</div><div class="gros" id="b-foulees">0 foulées</div></div>
        <div><div class="petit">Pour toi</div><div class="gros" id="b-kcal">0 kcal</div><div class="petit">estimation, ${nb(D.cavalier.poids)} kg</div></div></div>
      <button class="btn" id="b-poche" style="background:#1b1410;color:#fff">🌙 Mode poche</button>
      <button class="btn contour" id="b-direct" style="font-size:15px">${DIRECT.code ? '📍 Position partagée en direct ✓ · renvoyer le lien' : '📍 Partager ma position en direct'}</button>
      <div class="rang" style="grid-template-columns:1fr 1fr 88px">
        <button class="btn contour" id="b-pause">${B.etat === 'pause' ? 'Reprendre' : 'Pause'}</button>
        <button class="btn" style="background:var(--nuit);color:#fff" id="b-fin">Rentrer</button>
        <button class="btn rouge" id="b-sos">SOS</button></div>
    </div>`;
  $('#b-pause').onclick = () => { B.etat = B.etat === 'pause' ? 'route' : 'pause'; B.derniere = null; panneauBalade(); envoyerDirect(true); };
  $('#b-fin').onclick = () => confirmer('Terminer la balade ?', finirBalade, 'Terminer');
  $('#b-poche').onclick = entrerModePoche;
  $('#b-direct').onclick = () => { if (!DIRECT.code) demarrerDirect(); fenetreDirect(); };
  $('#b-sos').onclick = () => confirmer('Envoyer un SMS d\'alerte avec ta position ?', envoyerSOS, 'Envoyer');
  majBalade();
}
function demarrerBalade() {
  if (P.guide) demanderBoussole();
  preparerSon();
  autoriserMouvement().then(demarrerBaladeSuite);
}
function demarrerBaladeSuite() {
  if (!navigator.geolocation) { toast('Le GPS n\'est pas disponible sur ce téléphone.'); return; }
  veilleGPS(false); B.filtre = null;
  B.s = nouvelleSortie(); P.dits = {}; P.kmDit = 0; P.hors = 0; P.alerte = false; P.arrive = false; P.rejoint = false; P.sensOk = false; P.dernierLL = null; P.capMarche = null; B.etat = 'route'; B.derniere = null; B.vitesse = null; B.suivre = true;
  if (B.trace) B.trace.setLatLngs([]);
  Ecran.garder(true);
  demarrerMouvement();
  M.surPic = detecterChute;
  /* Application Android : c'est le service de Crinière qui suit le GPS (il continue téléphone verrouillé).
     Le site vient chercher les positions chaque seconde, y compris celles reçues pendant le verrouillage. */
  let gpsNatif = false; try { gpsNatif = !!(natif && natif.demarrerGPS && natif.demarrerGPS()); } catch (e) {}
  if (gpsNatif) { B.watch = 'natif'; B.dernierNatif = Date.now(); B.pollNatif = setInterval(lirePositionsNatives, 1000); }
  else B.watch = navigator.geolocation.watchPosition(surPosition, err => { const g = $('#b-gps'); if (g) { g.style.display = 'block'; g.textContent = err.code === 1 ? (aideLocalisation(), 'Autorise la localisation pour Tagada (voir les explications).') : 'Recherche du signal GPS…'; } }, { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 });
  B.dernierTick = null; B.allureCalc = null; B.candidat = null; B.tick = setInterval(tickBalade, 250);
  if (D.reglages.directAuto) { demarrerDirect(); panneauBalade(); fenetreDirect(); return; }
  panneauBalade();
}
/* Lissage des positions : chaque nouveau point compte d'autant plus qu'il est précis.
   Sous les arbres, un point à ±50 m n'est plus jeté : il ne fait que « tirer un peu » la position,
   ce qui évite les trous et les zigzags, sans perdre de distance. */
function lisserPosition(ll, acc, t) {
  const F = B.filtre;
  if (!F || t - F.t > 30000) { B.filtre = { ll, v: acc * acc, t }; return ll; }
  const dt = Math.max(0, (t - F.t) / 1000), q = 4 * 4;            // jusqu'à ~4 m/s de déplacement possible
  const v = F.v + q * dt, k = v / (v + acc * acc);
  const lat = F.ll[0] + k * (ll[0] - F.ll[0]), lng = F.ll[1] + k * (ll[1] - F.ll[1]);
  B.filtre = { ll: [lat, lng], v: (1 - k) * v, t };
  return B.filtre.ll;
}
function lirePositionsNatives() {
  if (B.watch !== 'natif') return;
  let liste = []; try { liste = JSON.parse(natif.positions() || '[]'); } catch (e) {}
  for (const x of liste) surPosition({ coords: { latitude: x.lat, longitude: x.lng, accuracy: x.acc, speed: x.spd != null ? x.spd : null, heading: x.hdg != null ? x.hdg : null }, timestamp: x.t });
  if (liste.length) B.dernierNatif = Date.now();
  else if (Date.now() - (B.dernierNatif || 0) > 20000) { const g = $('#b-gps'); if (g) { g.style.display = 'block'; g.textContent = 'Recherche du signal GPS…'; } }
}
function surPosition(p) {
  const c = p.coords, brut = [c.latitude, c.longitude], t = p.timestamp;
  B.precision = c.accuracy;
  const ll = c.accuracy <= 65 ? lisserPosition(brut, Math.max(c.accuracy, 3), t) : (B.filtre ? B.filtre.ll : brut);
  B.pos = ll;
  const cap = (c.heading != null && !isNaN(c.heading) && (c.speed || 0) > 0.8) ? c.heading : (B.derniere && distanceGPS(B.derniere.ll, ll) > 4 ? capEntre(B.derniere.ll, ll) : B.capAff);
  if ((B.vitesse || 0) > 0.6) B.capAff = cap; else if ((B.vitesse || 0) < 0.3) B.capAff = null;
  deplacerPoint(ll, B.capAff);
  if (B.suivre) B.carte.panTo(ll, { animate: true, duration: 0.8, easeLinearity: 0.5 });
  if (P.guide && B.etat === 'route') majGuide(ll, c.accuracy);
  const g = $('#b-gps'); if (g) { g.style.display = c.accuracy > 40 ? 'block' : 'none'; g.textContent = 'Signal GPS faible (±' + Math.round(c.accuracy) + ' m) : la distance peut être imprécise.'; }
  if (B.etat !== 'route' || c.accuracy > 65) return;
  if (B.derniere) {
    const d = distanceGPS(B.derniere.ll, ll), dt = (t - B.derniere.t) / 1000;
    if (dt > 0) { const v = c.speed != null && c.speed >= 0 ? c.speed : d / dt; B.vitesse = B.vitesse == null ? v : B.vitesse * 0.6 + v * 0.4; }
    if (d < 3) return;
    if (d / Math.max(dt, 1) < 20) B.s.distance += d;   // ignore les sauts GPS impossibles (> 70 km/h)
    const kmFaits = Math.floor(B.s.distance / 1000);
    if (D.reglages.voix && D.reglages.voixKm && kmFaits > (P.kmDit || 0)) { P.kmDit = kmFaits; const m = Math.round(B.s.duree / 60); parler(kmFaits + (kmFaits > 1 ? ' kilomètres' : ' kilomètre') + ', en ' + (m >= 60 ? Math.floor(m / 60) + ' heure ' + (m % 60 ? m % 60 + ' minutes' : '') : m + ' minutes') + '.'); }
  }
  B.derniere = { ll, t }; B.s.trace.push([+ll[0].toFixed(6), +ll[1].toFixed(6)]); B.trace.addLatLng(ll);
}
function classerAllure(kmh, mv) {
  const mouv = mv.ok, fiable = mouv && mv.conf > 0.3;
  if (kmh != null && B.precision != null && B.precision <= 30) {
    /* Vitesses moyennes d'un cheval de 1,60 m à 1,78 m au garrot :
       pas 4–7,5 km/h, trot 10–16 km/h, galop 17–27 km/h. */
    if (kmh < 1.5 && (!mouv || mv.std < 0.8)) return 'arret';
    if (kmh < 7.5) return 'pas';
    if (kmh < 10) return fiable && mv.freq > 2.2 ? 'trot' : (kmh < 8.5 ? 'pas' : 'trot');
    if (kmh < 17) return fiable && mv.freq < 2.0 && mv.std > 3 ? 'galop' : 'trot';
    return 'galop';
  }
  if (!mouv) return 'arret';
  if (mv.std < 0.6) return 'arret';
  if (fiable && mv.freq >= 2.3) return 'trot';
  if (fiable && mv.freq >= 1.4 && mv.std > 2.5) return 'galop';
  return 'pas';
}
function cadenceFoulees(g, mv) {
  const f = mv.ok && mv.conf > 0.3 ? mv.freq : 0;
  if (g === 'trot') return f >= 2 && f <= 3.6 ? f / 2 : 1.3;
  if (g === 'galop') return f >= 1.3 && f <= 2.4 ? f : 1.7;
  if (g === 'pas') return f >= 1.4 && f <= 2.8 ? f / 2 : 0.9;
  return 0;
}
function tickBalade() {
  if (B.etat !== 'route') { B.dernierTick = null; return; }
  /* Chrono à la seconde, calculé sur le temps réel écoulé (reste juste même si le téléphone ralentit). */
  const maintenant = Date.now(); let dt = B.dernierTick ? Math.max(0, (maintenant - B.dernierTick) / 1000) : 0.25;
  B.dernierTick = maintenant;
  if (dt > 8) {
    const s0 = B.s;
    if (B.watch === 'natif') {
      /* Téléphone verrouillé : le GPS de Crinière a continué. On récupère les positions de la pause
         et on déduit l'allure de la vitesse moyenne pendant ce temps. */
      const avant = s0.distance; lirePositionsNatives();
      const v = (s0.distance - avant) / dt, g = v < 0.4 ? 'arret' : v < 2.1 ? 'pas' : v < 4.7 ? 'trot' : 'galop';
      s0.duree += dt; s0.allures[g] += dt; s0.kcal += kcalNettes(g, dt); s0.ruban.push({ g, s: dt });
      majBalade(); return;
    }
    /* Le téléphone a été verrouillé ou l'appli mise de côté : on garde le temps écoulé (compté « à l'arrêt »,
       l'allure n'étant pas connue) et le trou sera relié au prochain point GPS. */
    s0.duree += dt; s0.allures.arret += dt; s0.kcal += kcalNettes('arret', dt);
    s0.coupures = (s0.coupures || 0) + dt; s0.ruban.push({ g: 'arret', s: dt });
    toast('Enregistrement interrompu pendant ' + duree(dt) + '. La balade continue.');
    majBalade(); return;
  }
  const s = B.s, kmh = B.vitesse != null ? B.vitesse * 3.6 : null;
  /* L'allure est recalculée chaque seconde ; le chrono, lui, avance tous les quarts de seconde. */
  if (!B.allureCalc || maintenant - B.allureCalc.t >= 1000) {
    const mv = analyseMouvement(), g0 = classerAllure(kmh, mv);
    /* Lissage : une nouvelle allure n'est retenue qu'après 3 secondes de suite (évite les sauts dus au GPS). */
    const avant = B.allureCalc ? B.allureCalc.g : g0;
    B.candidat = B.candidat && B.candidat.g === g0 ? { g: g0, n: B.candidat.n + 1 } : { g: g0, n: 1 };
    const g1 = g0 === avant || B.candidat.n >= 3 ? g0 : avant;
    B.allureCalc = { t: maintenant, g: g1, cad: cadenceFoulees(g1, mv) };
  }
  const g = B.allureCalc.g, cad = B.allureCalc.cad;
  s.allure = g; s.cadence = cad; s.duree += dt; s.allures[g] += dt; s.foulees += cad * dt;
  s.kcal += kcalNettes(g, dt);
  const der = s.ruban[s.ruban.length - 1]; if (der && der.g === g) der.s += dt; else s.ruban.push({ g, s: dt });
  if (kmh != null) B.vitesseAff = kmh;
  /* Vitesse maximale : seulement avec un GPS précis, et jamais un saut impossible (> 70 km/h). */
  if (kmh != null && kmh < 70 && B.precision != null && B.precision <= 15 && g !== 'arret') {
    if (kmh > (s.vmax || 0)) s.vmax = kmh;
    const lim = { pas: 9, trot: 22, galop: 70 }[g];   /* évite qu'un début de trot soit compté comme « pas » */
    s.vmaxA = s.vmaxA || {};
    if (kmh <= lim && kmh > (s.vmaxA[g] || 0)) s.vmaxA[g] = kmh;
  }
  majBalade();
}
function rubanHTML(ruban, total) { return ruban.map(r => `<div style="width:${(r.s / (total || 1) * 100).toFixed(2)}%;background:${COUL[r.g]}"></div>`).join(''); }
function majBalade() {
  const s = B.s; if (!s || !$('#b-duree')) return;
  $('#b-allure').textContent = NOM_ALLURE[s.allure];
  $('#b-cadence').textContent = s.cadence ? Math.round(s.cadence * 60) + ' foulées par minute' : 'à l\'arrêt';
  $('#b-duree').textContent = chrono(s.duree); $('#b-dist').textContent = km(s.distance);
  $('#b-vit').textContent = nb(B.vitesseAff || 0);
  $('#b-ruban').innerHTML = rubanHTML(s.ruban, s.duree);
  $('#b-foulees').textContent = nb(s.foulees) + ' foulées'; $('#b-kcal').textContent = nb(s.kcal) + ' kcal';
}
function arreterCapteursBalade() {
  quitterModePoche();
  if (B.watch === 'natif') { lirePositionsNatives(); clearInterval(B.pollNatif); B.pollNatif = null; try { natif.arreterGPS(); } catch (e) {} }
  else if (B.watch != null) navigator.geolocation.clearWatch(B.watch);
  B.watch = null;
  clearInterval(B.tick); B.tick = null; M.surPic = null; arreterMouvement(); Ecran.garder(false);
}
function finirBalade() {
  arreterDirect();
  arreterCapteursBalade();
  const s = B.s; B.etat = 'pret';
  if (s.duree >= 60) { s.foulees = Math.round(s.foulees); s.kcal = Math.round(s.kcal); s.distance = Math.round(s.distance); D.sorties.push(s); s.nouveauxRecords = majRecords(s); s.palier = ajouterAuCompteur(s); sauver(); bilanBalade(s);
    if (s.palier) parler('Bravo ! ' + nomCheval() + ' a parcouru ' + s.palier + ' kilomètres avec toi.'); }
  else toast('Balade trop courte (moins d\'une minute) : non enregistrée.');
  B.s = null; panneauBalade();
}
/* ---------- COMPTEUR TOTAL DU CHEVAL ----------
   Ne se remet jamais à zéro : ni par « Remettre les records à zéro », ni en supprimant une balade.
   La première fois, il reprend les balades déjà enregistrées. */
const PALIERS = [100, 250, 500, 1000, 1500, 2000, 3000, 4000, 5000, 7500, 10000];
function compteurCheval() {
  const c = D.cheval;
  if (!c.compteur) {
    const ss = D.sorties || [];
    c.compteur = { m: ss.reduce((a, x) => a + (x.distance || 0), 0), duree: ss.reduce((a, x) => a + (x.duree || 0), 0), n: ss.length,
      depuis: ss.length ? ss.map(x => x.debut).sort()[0] : new Date().toISOString() };
  }
  return c.compteur;
}
function ajouterAuCompteur(s) {
  const k = compteurCheval(), avant = k.m / 1000;
  k.m += s.distance || 0; k.duree += s.duree || 0; k.n += 1;
  const apres = k.m / 1000, p = PALIERS.filter(x => avant < x && apres >= x).pop();
  return p || null;
}
function compteurHTML() {
  const k = compteurCheval(), tot = k.m / 1000, proch = PALIERS.find(x => x > tot);
  return `<div class="deux"><div><div class="petit">Kilomètres parcourus</div><div class="gros">${nb(tot, tot < 100 ? 1 : 0)} km</div></div><div><div class="petit">Temps en selle</div><div class="gros">${duree(k.duree)}</div></div></div>
    <div class="liste"><div><span>Balades</span><b>${k.n}</b></div><div><span>Depuis le</span><b>${dateFr(k.depuis)}</b></div></div>
    ${proch ? `<div class="petit">🎯 Prochain palier : <b>${nb(proch)} km</b>, encore ${nb(proch - tot, proch - tot < 10 ? 1 : 0)} km</div>` : ''}
    <div class="petit">Ce compteur ne se remet jamais à zéro, même si tu effaces les records ou des balades.</div>`;
}
function bilanBalade(s) {
  const lignes = ['pas', 'trot', 'galop', 'arret'].map(g => `<div><span>${NOM_ALLURE[g]}</span><span>${duree(s.allures[g])}${g !== 'arret' ? ' · ' + nb(kcalNettes(g, s.allures[g])) + ' kcal' : ''}</span></div>`).join('');
  fenetre(`<div class="petit">${esc(nomCheval())} · ${dateFr(s.debut)}</div><h1>Balade terminée</h1>
    <div style="font-size:16px"><b>${km(s.distance)}</b> km · <b>${duree(s.duree)}</b> · <b>${nb(s.distance / 1000 / (s.duree / 3600 || 1), 1)}</b> km/h moy.${s.vmax ? ' · <b>' + nb(s.vmax, 1) + '</b> km/h max' : ''}</div>
    <div class="deux"><div><div class="petit">Foulées de ${esc(nomCheval())}</div><div class="gros">${nb(s.foulees)}</div></div><div><div class="petit">Tes calories</div><div class="gros">${nb(s.kcal)} kcal</div></div></div>
    ${s.palier ? `<div class="alerte" style="font-size:16px;border:2px solid #d9a732">🎉 <b>Bravo !</b> ${esc(nomCheval())} a parcouru <b>${nb(s.palier)} km</b> avec toi.</div>` : ''}
    ${s.nouveauxRecords && s.nouveauxRecords.length ? `<div class="alerte" style="font-size:15px">🏆 <b>Nouveau record</b> pour ${esc(nomCheval())} : ${s.nouveauxRecords.map(x => esc(x)).join(', ')} !</div>` : ''}
    <div class="ruban">${rubanHTML(s.ruban, s.duree)}</div>
    <div class="liste">${lignes}</div>
    <p class="petit" style="margin:0">Les calories et les foulées sont des estimations.</p>
    <button class="btn foret" id="f-garder">Enregistrer comme parcours</button>
    <button class="btn contour" id="f-ok">Fermer</button>`, b => {
    $('#f-ok', b).onclick = fermer; $('#f-garder', b).onclick = () => enregistrerParcours(s.trace, P.guide ? P.guide.nom : 'Balade du ' + dateFr(s.debut));
  });
}
function exporterGPX(s) {
  const pts = s.trace.map(p => `<trkpt lat="${p[0]}" lon="${p[1]}"></trkpt>`).join('');
  const gpx = `<?xml version="1.0" encoding="UTF-8"?><gpx version="1.1" creator="Tagada" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>Balade ${dateFr(s.debut)}</name><trkseg>${pts}</trkseg></trk></gpx>`;
  enregistrerFichier('balade-' + s.debut.slice(0, 10) + '.gpx', gpx, 'application/gpx+xml');
}
function enregistrerFichier(nom, contenu, type) {
  if (natif?.saveFile) { const ok = natif.saveFile(nom, contenu, type); toast(ok ? 'Fichier enregistré dans Téléchargements : ' + nom : 'Impossible d\'enregistrer le fichier.'); return; }
  try {
    const url = URL.createObjectURL(new Blob([contenu], { type })), a = document.createElement('a');
    a.href = url; a.download = nom; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000); toast('Fichier téléchargé : ' + nom);
  } catch (e) { toast('Impossible d\'enregistrer le fichier.'); }
}
/* ---------- POSITION EN DIRECT ----------
   Pendant la balade, la position part toutes les 5 secondes dans Firebase (direct/{code}).
   Le proche ouvre suivi.html?c=code dans son navigateur, sans installer Tagada.
   Le code est long et tiré au hasard : seul celui qui a le lien peut suivre. */
function lienDirect() { return 'https://jeremaille.github.io/tagada/suivi.html?c=' + DIRECT.code; }
function demarrerDirect() {
  if (DIRECT.code) return;
  const a = 'abcdefghijkmnpqrstuvwxyz23456789', r = new Uint8Array(20); crypto.getRandomValues(r);
  DIRECT.code = Array.from(r, x => a[x % a.length]).join(''); DIRECT.trace = []; DIRECT.dernierPt = null; DIRECT.n = 0;
  envoyerDirect(true);
  DIRECT.iv = setInterval(() => envoyerDirect(), 5000);   // toutes les 5 secondes : le proche voit le cheval avancer en direct
}
function envoyerDirect(etatForce) {
  if (!DIRECT.code || !B.s) return;
  const ll = B.pos;
  if (ll && (!DIRECT.dernierPt || distanceGPS(DIRECT.dernierPt, ll) > 15)) {
    DIRECT.dernierPt = ll; DIRECT.trace.push(+ll[0].toFixed(5), +ll[1].toFixed(5));
    if (DIRECT.trace.length > 1600) DIRECT.trace = DIRECT.trace.filter((x, i) => Math.floor(i / 2) % 2 === 0);   // on allège les longues balades
  }
  /* Après une alerte de chute, l'état reste « chute » chez le proche jusqu'à « Oui, ça va » ou une vraie reprise de la balade (2 min plus tard, à plus de 5 km/h). */
  if (DIRECT.chute && (B.vitesse || 0) > 1.4 && Date.now() - DIRECT.chute > 120000) DIRECT.chute = 0;
  const etat = etatForce === 'fini' ? 'fini' : DIRECT.chute ? 'chute' : B.etat === 'pause' ? 'pause' : 'route';
  /* Le chemin complet (plus lourd) ne part qu'une fois sur 6 (30 s) ; les autres fois, juste la position. */
  const complet = etatForce || DIRECT.n++ % 6 === 0;
  const s = B.s, code = DIRECT.code, tr = DIRECT.trace.slice();
  forumDemarrer().then(() => {
    const fb = window.TagadaFirebase;
    const d = { uid: F.uid, cheval: nomCheval(), etat, lat: ll ? ll[0] : null, lng: ll ? ll[1] : null, prec: Math.round(B.precision || 0),
      dist: Math.round(s.distance || 0), duree: Math.round(s.duree || 0), allure: s.allure || 'arret', debut: s.debut,
      t: Date.now(), maj: fb.serverTimestamp() };
    if (complet) d.tr = tr;
    return fb.setDoc(fb.doc(F.db, 'direct', code), d, { merge: true });
  }).catch(() => {});
}
function arreterDirect() {
  if (!DIRECT.code) return;
  clearInterval(DIRECT.iv); DIRECT.iv = null;
  envoyerDirect('fini'); DIRECT.code = null;
}
function ouvrirLien(url) {
  if (natif) location.href = url;          // application : Android ouvre WhatsApp / SMS, la balade continue
  else window.open(url, '_blank');
}
function fenetreDirect() {
  if (!DIRECT.code) return;
  const lien = lienDirect(), msg = 'Suis ma balade à cheval avec ' + nomCheval() + ' en direct : ' + lien;
  const num = (D.cavalier.urgence || '').replace(/[^\d+]/g, ''), nomU = D.cavalier.urgenceNom || 'ton contact d\'urgence';
  fenetre(`<h1>📍 Position en direct</h1>
    <p style="margin:0">Envoie ce lien à la personne qui doit te suivre. Elle verra où tu es sur une carte, <b>sans installer Tagada</b>. Le suivi s'arrête tout seul quand tu rentres.</p>
    <div class="carte-blanche" style="word-break:break-all;font-size:13px">${esc(lien)}</div>
    <button class="btn foret" id="d-wa">Envoyer par WhatsApp</button>
    ${num ? `<button class="btn contour" id="d-sms">Envoyer par SMS à ${esc(nomU)}</button>` : ''}
    <button class="btn contour" id="d-autre">Copier le lien</button>
    <button class="btn contour" id="d-stop" style="color:var(--rouge,#b3261e)">Arrêter le partage</button>
    <button class="btn contour" id="d-ok">Fermer</button>`, b => {
    $('#d-wa', b).onclick = () => ouvrirLien('https://wa.me/?text=' + encodeURIComponent(msg));
    const sm = $('#d-sms', b); if (sm) sm.onclick = () => { location.href = 'sms:' + num + (/iPhone|iPad|iPod/.test(navigator.userAgent) ? '&body=' : '?body=') + encodeURIComponent(msg); };
    $('#d-autre', b).onclick = () => {
      if (navigator.share) { navigator.share({ title: 'Ma balade en direct', text: msg, url: lien }).catch(() => {}); return; }
      (navigator.clipboard ? navigator.clipboard.writeText(msg) : Promise.reject()).then(() => toast('Lien copié : colle-le dans un message.'), () => toast('Recopie le lien affiché.'));
    };
    $('#d-stop', b).onclick = () => { arreterDirect(); fermer(); panneauBalade(); toast('Partage en direct arrêté'); };
    $('#d-ok', b).onclick = fermer;
  });
}
/* Chute : un choc fort, alors que le cavalier avançait (ou un choc très violent),
   puis plus aucun mouvement pendant 20 secondes. */
function detecterChute(m, t) {
  if (B.etat !== 'route' || !D.cavalier.urgence) return;
  if ((B.vitesse || 0) > 1.1) B.bougeT = t;                       // on avançait (plus de 4 km/h)
  /* Agitation juste avant le choc (cheval qui se cabre, qui saute de côté…) : même à l'arrêt, ça compte. */
  let agite = false;
  if (m > 35) {
    const av = M.buf.filter(x => x.t < t - 300 && x.t > t - 4000).map(x => x.m);
    if (av.length > 10) { const moy = av.reduce((a, b) => a + b, 0) / av.length; agite = Math.sqrt(av.reduce((a, b) => a + (b - moy) * (b - moy), 0) / av.length) > 2.5; }
  }
  const bougeait = (B.bougeT && t - B.bougeT < 15000) || agite;
  if (!B.chute && (m > 60 || (m > 35 && bougeait))) B.chute = { t };
  if (B.chute && !B.chute.alerte && t - B.chute.t > 20000) {
    const mv = analyseMouvement();
    if (mv.ok && mv.std < 0.35 && (B.vitesse || 0) < 0.5) alerteChute(); else B.chute = null;
  }
}
function alerteChute() {
  B.chute.alerte = true; let n = 30; DIRECT.chute = Date.now(); envoyerDirect(true);
  const auto = false;   /* envoi automatique abandonné : le SMS s'ouvre tout prêt */
  fenetre(`<h1>Tout va bien ?</h1><p>Une chute a peut-être été détectée. Sans réponse, ${auto ? 'le SMS d\'alerte sera <b>envoyé automatiquement</b>' : 'le SMS d\'alerte s\'ouvrira'} pour ${esc(D.cavalier.urgenceNom || D.cavalier.urgence)} dans <b id="f-n" style="font-size:28px">30</b> secondes.</p>
    <div class="rang r2"><button class="btn foret" id="f-ok" style="height:64px;font-size:20px">Oui, ça va</button><button class="btn rouge" id="f-sos" style="height:64px;font-size:20px">Alerter</button></div>`, b => {
    alarme(true);
    const stop = () => { clearInterval(iv); alarme(false); fermer(); B.chute = null; };
    const caVa = () => { stop(); DIRECT.chute = 0; envoyerDirect(true); };
    const iv = setInterval(() => { n--; const e = $('#f-n'); if (e) e.textContent = n; if (n <= 0) { stop(); envoyerSOS(); } }, 1000);
    $('#f-ok', b).onclick = caVa;
    $('#f-sos', b).onclick = () => { stop(); envoyerSOS(); };
  });
}
/* Alarme sonore forte et vibrations pendant le compte à rebours (entendue même téléphone en poche). */
function preparerSon() {
  try { if (!B.audio) B.audio = new (window.AudioContext || window.webkitAudioContext)(); if (B.audio.state === 'suspended') B.audio.resume(); } catch (e) {}
}
function alarme(on) {
  clearInterval(B.alarmeIv); B.alarmeIv = null;
  try { navigator.vibrate && navigator.vibrate(on ? [600, 300, 600, 300, 600] : 0); } catch (e) {}
  if (!on) return;
  preparerSon();
  const bip = () => {
    try {
      const ctx = B.audio; if (!ctx) return;
      [0, 0.35].forEach((dec, i) => {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = 'square'; o.frequency.value = i ? 1400 : 1000;
        g.gain.setValueAtTime(0.0001, ctx.currentTime + dec); g.gain.exponentialRampToValueAtTime(0.9, ctx.currentTime + dec + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + dec + 0.3);
        o.connect(g); g.connect(ctx.destination); o.start(ctx.currentTime + dec); o.stop(ctx.currentTime + dec + 0.32);
      });
    } catch (e) {}
    try { navigator.vibrate && navigator.vibrate([600, 300]); } catch (e) {}
  };
  bip(); B.alarmeIv = setInterval(bip, 1000);
}
function envoyerSOS() {
  const num = (D.cavalier.urgence || '').replace(/[^\d+]/g, '');
  if (!num) { toast('Ajoute un contact d\'urgence dans Mon compte (bouton 👤 de l\'Écurie).'); aller('compte'); return; }
  const ll = B.point && B.point.getLatLng();
  const pos = ll && ll.lat ? ` Ma position : https://maps.google.com/?q=${ll.lat.toFixed(5)},${ll.lng.toFixed(5)}` : '';
  const texte = 'Alerte Tagada : j\'ai besoin d\'aide pendant ma balade à cheval.' + pos + (DIRECT.code ? ' Suivi en direct : ' + lienDirect() : '');
  /* Application Android : le SMS part tout seul, sans toucher l'écran (réseau téléphone, même sans internet). */
  let parti = false;
  try { if (natif && natif.envoyerSMS) parti = natif.envoyerSMS(num, texte); } catch (e) {}
  if (parti) {
    fenetre(`<h1>SMS d'alerte envoyé</h1><p>Le message avec ta position a été envoyé à <b>${esc(D.cavalier.urgenceNom || D.cavalier.urgence)}</b>.</p>
      <button class="btn rouge" id="s-appel" style="height:56px;font-size:18px">📞 Appeler ${esc(D.cavalier.urgenceNom || 'le contact')}</button>
      <button class="btn contour" id="s-ok" style="margin-top:8px">Fermer</button>`, b => {
      $('#s-appel', b).onclick = () => { location.href = 'tel:' + num; };
      $('#s-ok', b).onclick = fermer;
    });
    return;
  }
  location.href = 'sms:' + num + (/iPhone|iPad|iPod/.test(navigator.userAgent) ? '&body=' : '?body=') + encodeURIComponent(texte);
}

/* ---------- PARCOURS : enregistrer, suivre comme un GPS, partager ---------- */
const P = { onglet: 'mes', guide: null, cumul: [], couche: null, depart: null, hors: 0, alerte: false, arrive: false };
function longueur(tr) { let d = 0; for (let i = 1; i < tr.length; i++) d += distanceGPS(tr[i - 1], tr[i]); return d; }
function simplifier(tr, pas = 8) {
  if (tr.length < 3) return tr.slice();
  const out = [tr[0]]; let der = tr[0];
  for (let i = 1; i < tr.length - 1; i++) if (distanceGPS(der, tr[i]) >= pas) { out.push(tr[i]); der = tr[i]; }
  out.push(tr[tr.length - 1]); return out;
}
function enregistrerParcours(trace, nomDefaut) {
  if (!trace || trace.length < 2) { toast('Pas assez de points GPS pour enregistrer ce parcours.'); return; }
  const fo = forumD();
  fenetre(`<h2>Enregistrer ce parcours</h2>
    <label class="champ">Nom du parcours<input id="p-nom" maxlength="60" value="${esc(nomDefaut)}"></label>
    <label class="champ">Remarque (facultatif)<input id="p-note" maxlength="200" placeholder="ex. passage boueux après le pont"></label>
    <label style="display:flex;gap:10px;align-items:center;font-size:15px"><input type="checkbox" id="p-pub" checked style="width:24px;height:24px;accent-color:var(--cuir);flex:none">Partager avec tous les cavaliers de Tagada</label>
    ${fo.pseudo ? '' : '<label class="champ">Ton pseudo (affiché avec le parcours)<input id="p-pseudo" maxlength="24" placeholder="ex. Cavalier de Cerfontaine"></label>'}
    <div class="petit">Pour protéger l'adresse de ton écurie, les 200 premiers et derniers mètres ne sont pas publiés.</div>
    <div class="rang r2"><button class="btn contour" id="p-non">Annuler</button><button class="btn laiton" id="p-oui">Enregistrer</button></div>`, b => {
    $('#p-non', b).onclick = fermer;
    $('#p-oui', b).onclick = () => {
      const pub = $('#p-pub', b).checked, ps = $('#p-pseudo', b);
      if (pub && ps) { const v = ps.value.replace(/\s+/g, ' ').trim(); if (pseudoReserve(v)) return; if (v.length < 2) { toast('Choisis un pseudo de 2 lettres au moins.'); return; } fo.pseudo = v; }
      const tr = simplifier(trace);
      const it = { id: id(), nom: $('#p-nom', b).value.trim() || nomDefaut, note: $('#p-note', b).value.trim(), date: aujourdHui(), distance: Math.round(longueur(tr)), trace: tr };
      D.itineraires.push(it); sauver(); fermer();
      if (pub) confirmerPartage(it); else toast('Parcours enregistré dans l\'onglet Parcours');
    };
  });
}
function gpxDe(it) {
  const pts = it.trace.map(p => `<trkpt lat="${p[0]}" lon="${p[1]}"></trkpt>`).join('');
  return `<?xml version="1.0" encoding="UTF-8"?><gpx version="1.1" creator="Tagada" xmlns="http://www.topografix.com/GPX/1/1"><metadata><name>${esc(it.nom)}</name><desc>${esc(it.note || '')}</desc></metadata><trk><name>${esc(it.nom)}</name><trkseg>${pts}</trkseg></trk></gpx>`;
}
function nomFichier(t) { return (t || 'parcours').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9 _-]/g, '').trim().replace(/\s+/g, '-').slice(0, 40) || 'parcours'; }
function partagerParcours(it) {
  const nom = nomFichier(it.nom) + '.gpx', gpx = gpxDe(it);
  if (natif?.shareFile) { if (!natif.shareFile(nom, gpx, 'application/gpx+xml')) toast('Le partage n\'a pas fonctionné.'); return; }
  try {
    const f = new File([gpx], nom, { type: 'application/gpx+xml' });
    if (navigator.canShare && navigator.canShare({ files: [f] })) { navigator.share({ files: [f], title: it.nom }).catch(() => {}); return; }
  } catch (e) {}
  enregistrerFichier(nom, gpx, 'application/gpx+xml');
}
function lireGPX(texte) {
  const doc = new DOMParser().parseFromString(texte, 'application/xml');
  let pts = Array.from(doc.getElementsByTagName('trkpt'));
  if (!pts.length) pts = Array.from(doc.getElementsByTagName('rtept'));
  if (!pts.length) pts = Array.from(doc.getElementsByTagName('wpt'));
  const trace = pts.map(p => [parseFloat(p.getAttribute('lat')), parseFloat(p.getAttribute('lon'))]).filter(p => isFinite(p[0]) && isFinite(p[1]));
  const n = doc.getElementsByTagName('name')[0], d = doc.getElementsByTagName('desc')[0];
  return { trace, nom: n ? n.textContent.trim() : '', note: d ? d.textContent.trim() : '' };
}
$('#fichier-gpx').onchange = e => {
  const f = e.target.files[0]; if (!f) return;
  const r = new FileReader();
  r.onload = () => {
    try {
      const g = lireGPX(r.result);
      if (g.trace.length < 2) throw 0;
      const tr = simplifier(g.trace);
      D.itineraires.push({ id: id(), nom: g.nom || f.name.replace(/\.gpx$/i, ''), note: g.note, date: aujourdHui(), distance: Math.round(longueur(tr)), trace: tr, recu: true });
      sauver(); toast('Parcours ajouté'); rendreParcours();
    } catch (er) { toast('Ce fichier n\'est pas un parcours GPX valide.'); }
  };
  r.readAsText(f); e.target.value = '';
};
/* ---------- Recherche, filtres et favoris des listes de parcours ----------
   Le filtrage se fait sans redessiner l'écran (la recherche garde le clavier ouvert). */
const FILTRE = { texte: '', fav: false, pres: false, dist: '' };
function favoris() { if (!Array.isArray(D.reglages.favoris)) D.reglages.favoris = []; return D.reglages.favoris; }
function ici() { return B.pos || PC.ici || null; }
function barreFiltres() {
  const ch = (cle, txt, on) => `<button class="puce-filtre${on ? ' on' : ''}" data-filtre="${cle}">${txt}</button>`;
  return `<div class="barre-filtres">
    <label class="recherche-parcours">🔍<input type="search" id="f-texte" placeholder="Rechercher un parcours (ex. Chimay, lacs…)" value="${esc(FILTRE.texte)}" autocomplete="off"></label>
    <div class="puces-filtres">${ch('fav', '⭐ Favoris', FILTRE.fav)}${ch('pres', '📍 Près de moi', FILTRE.pres)}${ch('d1', '&lt; 10 km', FILTRE.dist === 'd1')}${ch('d2', '10–20 km', FILTRE.dist === 'd2')}${ch('d3', '&gt; 20 km', FILTRE.dist === 'd3')}</div>
    <div class="petit" id="f-compte"></div></div>`;
}
function attrsParcours(cle, nom, distance, depart) {
  const p = ici(), loin = p && depart ? distanceGPS(p, depart) : null;
  return `data-fnom="${esc((nom || '').toLowerCase())}" data-fkm="${(distance || 0) / 1000}" data-floin="${loin == null ? '' : loin / 1000}" data-ffav="${favoris().includes(cle) ? 1 : 0}"`;
}
function etoile(cle) { const f = favoris().includes(cle); return `<button class="etoile-fav${f ? ' on' : ''}" data-fav="${esc(cle)}" aria-label="${f ? 'Retirer des favoris' : 'Ajouter aux favoris'}">${f ? '★' : '☆'}</button>`; }
/* Favoris d'abord, puis du plus proche au plus loin. */
function trierParcours(liste, cle, depart) {
  const p = ici(), fav = favoris();
  return liste.map(x => ({ x, f: fav.includes(cle(x)) ? 0 : 1, d: p && depart(x) ? distanceGPS(p, depart(x)) : 1e12 }))
    .sort((a, b) => a.f - b.f || a.d - b.d).map(o => o.x);
}
function appliquerFiltres(el) {
  const t = FILTRE.texte.trim().toLowerCase(); let n = 0, tot = 0;
  $$('[data-fnom]', el).forEach(c => {
    tot++;
    const kmv = +c.dataset.fkm, loin = c.dataset.floin === '' ? null : +c.dataset.floin;
    const ok = (!t || c.dataset.fnom.includes(t)) && (!FILTRE.fav || c.dataset.ffav === '1') && (!FILTRE.pres || (loin != null && loin <= 15))
      && (FILTRE.dist !== 'd1' || kmv < 10) && (FILTRE.dist !== 'd2' || (kmv >= 10 && kmv <= 20)) && (FILTRE.dist !== 'd3' || kmv > 20);
    c.style.display = ok ? '' : 'none'; if (ok) n++;
  });
  const cpt = $('#f-compte', el);
  if (cpt) cpt.textContent = tot ? (n === tot ? tot + ' parcours' : n + ' parcours sur ' + tot) + (FILTRE.pres && !ici() ? ' · position inconnue pour « Près de moi »' : '') : '';
}
function lierFiltres(el, redessiner) {
  const inp = $('#f-texte', el); if (inp) inp.oninput = () => { FILTRE.texte = inp.value; appliquerFiltres(el); };
  $$('[data-filtre]', el).forEach(b => b.onclick = () => {
    const k = b.dataset.filtre;
    if (k === 'fav' || k === 'pres') FILTRE[k] = !FILTRE[k]; else FILTRE.dist = FILTRE.dist === k ? '' : k;
    $$('[data-filtre]', el).forEach(x => { const kk = x.dataset.filtre; x.classList.toggle('on', kk === 'fav' ? FILTRE.fav : kk === 'pres' ? FILTRE.pres : FILTRE.dist === kk); });
    appliquerFiltres(el);
  });
  $$('[data-fav]', el).forEach(b => b.onclick = () => {
    const f = favoris(), i = f.indexOf(b.dataset.fav);
    if (i >= 0) f.splice(i, 1); else f.push(b.dataset.fav);
    sauver(); toast(i >= 0 ? 'Retiré des favoris' : 'Ajouté aux favoris ⭐'); redessiner();
  });
  appliquerFiltres(el);
}
function ongletsParcours(actif) {
  const sur = actif === 'tous' ? 'Balades partagées par les membres' : actif === 'officiel' ? 'Itinéraires équestres balisés' : 'Balades enregistrées et reçues';
  const bo = (cle, txt) => `<button class="btn ${actif === cle ? 'laiton' : 'contour'}" data-onglet="${cle}" style="height:auto;min-height:48px;font-size:13px;line-height:1.15;padding:4px 6px">${txt}</button>`;
  return `<div class="entete bandeau" style="--photo:url(img/entete-parcours.jpg)"><div class="sur">${sur}</div><h1>Parcours</h1>
    <div class="rang r3" style="margin-top:12px">${bo('mes', 'Mes parcours')}${bo('tous', 'Itinéraires des membres')}${bo('officiel', 'Pistes officielles')}</div></div>`;
}
function lierOnglets(el) { $$('[data-onglet]', el).forEach(b => b.onclick = () => { P.onglet = b.dataset.onglet; rendreParcours(); }); }
function rendreParcours() {
  if (P.onglet === 'tous') { rendreCommunaute(); return; }
  if (P.onglet === 'officiel') { rendrePistes(); return; }
  const el = $('#ecran-parcours'), liste = trierParcours(D.itineraires.slice().reverse(), it => it.id, it => it.trace && it.trace[0]);
  el.innerHTML = `${ongletsParcours('mes')}
    <div class="section" style="display:flex;flex-direction:column;gap:12px">
      ${P.guide ? `<div class="alerte cadre-or"><strong>Parcours suivi :</strong> ${esc(P.guide.nom)} <button class="btn contour" id="p-stop" style="height:40px;margin-top:8px;font-size:14px">Ne plus suivre</button></div>` : ''}
      ${liste.length > 1 ? barreFiltres() : ''}
      ${liste.length ? liste.map(it => `<div class="carte-blanche" ${attrsParcours(it.id, it.nom, it.distance, it.trace && it.trace[0])} style="display:flex;flex-direction:column;gap:8px">
          <div style="display:flex;gap:8px;align-items:flex-start"><div style="flex:1;min-width:0"><div class="titre" style="font-weight:800;font-size:18px">${esc(it.nom)}</div>
          <div class="petit">${km(it.distance)} km${ici() && it.trace && it.trace[0] ? ' · à ' + km(distanceGPS(ici(), it.trace[0])) + ' km de toi' : ''} · ${dateFr(it.date)}${String(it.source || '').startsWith('osm-') ? ' · piste officielle' : it.auteur ? ' · de ' + esc(it.auteur) : it.recu ? ' · reçu' : ''}${it.publie ? ' · partagé ✓' : ''}</div>
          ${it.note ? `<div style="font-size:14px;color:#4f3b2d;margin-top:4px">${esc(it.note)}</div>` : ''}</div>${etoile(it.id)}</div>
          <div class="rang" style="grid-template-columns:1fr 1fr 52px">
            <button class="btn foret" data-suivre="${it.id}" style="height:44px;font-size:15px">Suivre</button>
            <button class="btn contour" data-partager="${it.id}" style="height:44px;font-size:15px">Partager</button>
            <button class="btn contour" data-plus="${it.id}" style="height:44px;font-size:18px;padding:0" aria-label="Plus d'options">⋯</button></div>
        </div>`).join('') : `<p style="margin:0">Aucun parcours pour l'instant.</p><p class="petit" style="margin:0">À la fin d'une balade, touche « Enregistrer comme parcours ». Tu pourras ensuite le suivre comme un GPS ou l'envoyer à tes amis.</p>`}
      <button class="btn laiton" id="p-import">Importer un parcours reçu (fichier GPX)</button>
      <p class="petit" style="margin:0">Un ami t'a envoyé un parcours par WhatsApp ou par mail ? Enregistre le fichier sur ton téléphone, puis touche ce bouton pour l'ajouter.</p>
    </div>`;
  lierOnglets(el);
  const trouve = idp => D.itineraires.find(x => x.id === idp);
  $('#p-import').onclick = () => $('#fichier-gpx').click();
  const st = $('#p-stop'); if (st) st.onclick = () => { arreterGuide(); rendreParcours(); };
  $$('[data-suivre]', el).forEach(b => b.onclick = () => suivreParcours(trouve(b.dataset.suivre)));
  lierFiltres(el, rendreParcours);
  $$('[data-partager]', el).forEach(b => b.onclick = () => partagerParcours(trouve(b.dataset.partager)));
  $$('[data-plus]', el).forEach(b => b.onclick = () => {
    const it = trouve(b.dataset.plus);
    fenetre(`<h2>${esc(it.nom)}</h2>
      <label class="champ">Nom<input id="p-nom" value="${esc(it.nom)}"></label>
      <label class="champ">Remarque<input id="p-note" value="${esc(it.note || '')}"></label>
      ${it.source ? '' : it.publie ? (estAdmin() ? '<button class="btn contour" id="p-depub">Retirer du partage (administrateur)</button>' : '<p class="petit" style="margin:0">✓ Partagé avec tous les cavaliers. Seul l\'administrateur de Tagada peut le retirer.</p>') : '<button class="btn foret" id="p-pub">Partager avec tous les cavaliers</button>'}
      <div class="rang r2"><button class="btn rouge" id="p-sup">Supprimer</button><button class="btn laiton" id="p-ok">Enregistrer</button></div>`, f => {
      const bp = $('#p-pub', f); if (bp) bp.onclick = () => { fermer(); if (!forumD().pseudo) { demanderPseudo(() => confirmerPartage(it)); } else confirmerPartage(it); };
      const bd = $('#p-depub', f); if (bd) bd.onclick = () => { fermer(); retirerParcours(it.publie, () => { delete it.publie; sauver(); rendreParcours(); }); };
      $('#p-ok', f).onclick = () => { it.nom = $('#p-nom', f).value.trim() || it.nom; it.note = $('#p-note', f).value.trim(); sauver(); fermer(); rendreParcours(); };
      $('#p-sup', f).onclick = () => { fermer(); confirmer(it.publie ? (estAdmin() ? 'Supprimer ce parcours ? Il sera aussi retiré des itinéraires des membres.' : 'Supprimer ce parcours de ton téléphone ? Il reste partagé avec les membres.') : 'Supprimer ce parcours ?', () => {
        const pub = estAdmin() ? it.publie : null;
        D.itineraires = D.itineraires.filter(x => x.id !== it.id); if (P.guide && P.guide.id === it.id) arreterGuide(); sauver(); rendreParcours();
        if (pub) forumDemarrer().then(() => { const fb = window.TagadaFirebase; return fb.deleteDoc(fb.doc(F.db, 'parcours', pub)); })
          .then(() => { if (PC.liste) PC.liste = PC.liste.filter(x => x.id !== pub); majCoucheMembres(); toast('Parcours supprimé, aussi chez les membres.'); })
          .catch(() => toast('Supprimé de ton téléphone. Le retrait chez les membres a échoué : vérifie ta connexion.'));
      }, 'Supprimer'); };
    });
  });
}
function calculerCumul() {
  const tr = P.guide.trace; P.cumul = [0];
  for (let i = 1; i < tr.length; i++) P.cumul.push(P.cumul[i - 1] + distanceGPS(tr[i - 1], tr[i]));
  P.virages = trouverVirages(tr, P.cumul);
}
function suivreParcours(it) {
  if (!it) return;
  demanderBoussole();
  effacerApproche();
  P.guide = it; P.hors = 0; P.alerte = false; P.arrive = false; P.rejoint = false; P.sensOk = false; P.angle = null;
  calculerCumul();
  aller('balade'); afficherGuide();
  prechargerParcours(it.trace);
}
function afficherGuide() {
  if (!B.carte) { setTimeout(afficherGuide, 150); return; }
  if (P.couche) { P.couche.remove(); P.couche = null; } if (P.bord) { P.bord.remove(); P.bord = null; } if (P.depart) { P.depart.remove(); P.depart = null; }
  if (!P.guide) return;
  const officiel = String(P.guide.source || P.guide.id || '').startsWith('osm-');
  /* Le parcours suivi : gros trait rouge vif bordé de blanc, qu'on ne peut confondre avec rien d'autre. */
  if (P.bord) { P.bord.remove(); P.bord = null; }
  P.bord = L.polyline(P.guide.trace, { color: '#ffffff', weight: 11, opacity: 0.95, interactive: false }).addTo(B.carte);
  P.couche = L.polyline(P.guide.trace, { color: '#d62828', weight: 6, opacity: 1 }).addTo(B.carte);
  P.depart = L.circleMarker(P.guide.trace[0], { radius: 9, color: '#fff', weight: 3, fillColor: '#2f5d3a', fillOpacity: 1 }).addTo(B.carte).bindTooltip('Départ');
  B.carte.fitBounds(P.couche.getBounds(), { padding: [30, 30] }); B.suivre = false;
}
function redessinerGuide() {
  if (P.couche) P.couche.setLatLngs(P.guide.trace); if (P.bord) P.bord.setLatLngs(P.guide.trace);
  if (P.depart) P.depart.setLatLng(P.guide.trace[0]);
}
function arreterGuide() { effacerApproche(); P.guide = null; P.rejoint = false; P.sensOk = false; P.cible = null; if (P.couche) P.couche.remove(); if (P.bord) P.bord.remove(); if (P.depart) P.depart.remove(); P.couche = P.bord = P.depart = null; panneauBalade(); }

/* ---------- ITINÉRAIRE POUR REJOINDRE LE PARCOURS (par les chemins, avec les virages) ----------
   Calcul gratuit par le service OSRM d'OpenStreetMap (profil marche). */
function projeter(ll, tr, cumul) {
  const k = Math.cos(ll[0] * Math.PI / 180) * 111320, m = 110540;
  const xy = p => [(p[1] - ll[1]) * k, (p[0] - ll[0]) * m];
  let best = Infinity, bi = 0, bt = 0;
  for (let i = 0; i < tr.length - 1; i++) {
    const a = xy(tr[i]), b = xy(tr[i + 1]), dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
    let t = L2 ? -(a[0] * dx + a[1] * dy) / L2 : 0; t = Math.max(0, Math.min(1, t));
    const d = Math.hypot(a[0] + t * dx, a[1] + t * dy);
    if (d < best) { best = d; bi = i; bt = t; }
  }
  return { ecart: best, s: cumul[bi] + bt * (cumul[bi + 1] - cumul[bi]) };
}
function pointA(tr, cumul, s) {
  for (let i = 1; i < tr.length; i++) if (cumul[i] >= s) {
    const seg = cumul[i] - cumul[i - 1] || 1, t = (s - cumul[i - 1]) / seg;
    return [tr[i - 1][0] + t * (tr[i][0] - tr[i - 1][0]), tr[i - 1][1] + t * (tr[i][1] - tr[i - 1][1])];
  }
  return tr[tr.length - 1];
}
function effacerApproche() { if (P.appr && P.appr.couche) P.appr.couche.remove(); P.appr = null; }
function texteManoeuvre(st) {
  const m = st.maneuver || {}, mod = m.modifier || '', type = m.type || '';
  const rue = st.name ? ' sur ' + st.name : '';
  if (type === 'arrive') return { f: '🏁', t: 'Arrivée sur le parcours' };
  if (type === 'roundabout' || type === 'rotary') return { f: '⟳', t: 'Au rond-point, ' + (m.exit ? m.exit + (m.exit === 1 ? 're' : 'e') + ' sortie' : 'continue') + rue };
  const T = { 'left': ['↰', 'tourne à gauche'], 'sharp left': ['↰', 'tourne franchement à gauche'], 'slight left': ['↖', 'prends légèrement à gauche'],
    'right': ['↱', 'tourne à droite'], 'sharp right': ['↱', 'tourne franchement à droite'], 'slight right': ['↗', 'prends légèrement à droite'], 'uturn': ['↶', 'fais demi-tour'] };
  const x = T[mod]; if (!x) return null;
  return { f: x[0], t: x[1].charAt(0).toUpperCase() + x[1].slice(1) + rue };
}
function calculerApproche(ll, cible) {
  const A = P.appr = P.appr || {};
  A.charge = true; A.t = Date.now(); A.erreur = false;
  const url = 'https://routing.openstreetmap.de/routed-foot/route/v1/foot/' + ll[1].toFixed(6) + ',' + ll[0].toFixed(6) + ';' + cible[1].toFixed(6) + ',' + cible[0].toFixed(6)
    + '?overview=full&geometries=geojson&steps=true';
  fetch(url).then(r => { if (!r.ok) throw 0; return r.json(); }).then(j => {
    if (P.appr !== A || P.rejoint) return;
    const rt = j.routes && j.routes[0]; if (!rt) throw 0;
    const tr = rt.geometry.coordinates.map(c => [c[1], c[0]]); if (tr.length < 2) throw 0;
    const cumul = [0]; for (let i = 1; i < tr.length; i++) cumul.push(cumul[i - 1] + distanceGPS(tr[i - 1], tr[i]));
    A.trace = tr; A.cumul = cumul; A.total = cumul[cumul.length - 1];
    A.etapes = [];
    (rt.legs || []).forEach(lg => (lg.steps || []).forEach(st => {
      const txt = texteManoeuvre(st); if (!txt || !st.maneuver || !st.maneuver.location) return;
      A.etapes.push(Object.assign({ s: projeter([st.maneuver.location[1], st.maneuver.location[0]], tr, cumul).s }, txt));
    }));
    if (A.couche) A.couche.remove();
    if (B.carte) A.couche = L.polyline(tr, { color: '#1e6fd9', weight: 6, opacity: 0.85, dashArray: '2 9', lineCap: 'round' }).addTo(B.carte);
  }).catch(() => { A.erreur = true; }).then(() => { A.charge = false; });
}
function majApproche(ll, r, el) {
  const A = P.appr, maintenant = Date.now();
  const pa = A && A.trace ? projeter(ll, A.trace, A.cumul) : null;
  const recalcul = !A || (!A.trace && !A.charge && (!A.erreur || maintenant - A.t > 60000))
    || (pa && pa.ecart > 60 && !A.charge && maintenant - A.t > 30000);
  if (recalcul) calculerApproche(ll, r.proche);
  if (!pa) return false;
  const reste = Math.max(0, A.total - pa.s);
  P.cible = pointA(A.trace, A.cumul, Math.min(A.total, pa.s + 30));   // la flèche suit le chemin
  const et = (A.etapes || []).find(x => x.s > pa.s + 5);
  const d = et ? et.s - pa.s : 0;
  const consigne = et ? `<div style="display:flex;align-items:center;gap:10px;margin-top:6px"><span style="font-size:36px;line-height:1;font-weight:800">${et.f}</span>
    <span style="font-size:18px;font-weight:800">${d < 30 ? 'Maintenant' : 'Dans ' + texteDistance(d)} : ${esc(et.t)}</span></div>` : '';
  el.innerHTML = `<div style="display:flex;align-items:center;gap:14px">${boussoleHTML()}<div><strong>Itinéraire vers le parcours</strong> <span class="petit">(ligne bleue)</span><br>
    <span style="font-size:24px;font-weight:800">${texteDistance(reste)}</span> <span class="petit">par les chemins</span><br><span class="petit" id="b-cap"></span></div></div>${consigne}
    ${pa.ecart > 60 ? '<div class="petit" style="margin-top:6px">Tu t\'écartes de la ligne bleue : recalcul…</div>' : ''}
    <div class="petit" style="margin-top:6px;opacity:.75">À cheval : évite les sentiers de moins d'1 m. Itinéraire : OSRM, © OpenStreetMap.</div>`;
  return true;
}

/* Cap (en degrés, 0 = nord) pour aller du point a au point b. */
function capGPS(a, b) {
  const r = Math.PI / 180, dl = (b[1] - a[1]) * r;
  const y = Math.sin(dl) * Math.cos(b[0] * r), x = Math.cos(a[0] * r) * Math.sin(b[0] * r) - Math.sin(a[0] * r) * Math.cos(b[0] * r) * Math.cos(dl);
  return (Math.atan2(y, x) / r + 360) % 360;
}
function pointCardinal(c) { return ['nord', 'nord-est', 'est', 'sud-est', 'sud', 'sud-ouest', 'ouest', 'nord-ouest'][Math.round(c / 45) % 8]; }
function texteDistance(m) { return m < 1000 ? Math.max(10, Math.round(m / 10) * 10) + ' m' : km(m) + ' km'; }

/* Boussole : le téléphone donne la direction dans laquelle il pointe. Sinon, on prend le sens de marche (GPS). */
function demanderBoussole() {
  try {
    if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
      DeviceOrientationEvent.requestPermission().then(st => { if (st === 'granted') ecouterBoussole(); }).catch(() => {});
    } else ecouterBoussole();
  } catch (e) {}
}
function ecouterBoussole() {
  if (P.ecoute) return; P.ecoute = true;
  const f = e => {
    let h = null;
    if (e.webkitCompassHeading != null) h = e.webkitCompassHeading;
    else if (e.absolute && e.alpha != null) h = 360 - e.alpha;
    if (h == null) return;
    const o = (screen.orientation && screen.orientation.angle) || window.orientation || 0;
    P.capBoussole = (h + o + 360) % 360; P.tBoussole = Date.now(); orienterFleche();
  };
  window.addEventListener('deviceorientationabsolute', f);
  window.addEventListener('deviceorientation', f);
}
function capActuel() {
  if (P.tBoussole && Date.now() - P.tBoussole < 3000) return { cap: P.capBoussole, source: 'boussole' };
  if (P.capMarche != null) return { cap: P.capMarche, source: 'marche' };
  return null;
}
function boussoleHTML() {
  return `<div style="flex:none;width:70px;height:70px;border-radius:50%;background:#fff;border:3px solid #2f5d3a;display:flex;align-items:center;justify-content:center">
    <svg id="b-fleche" viewBox="0 0 40 40" width="50" height="50" style="transition:transform .25s linear"><path d="M20 3 L32 33 L20 26 L8 33 Z" fill="#e06a1f" stroke="#2b1d13" stroke-width="1.5" stroke-linejoin="round"/></svg></div>`;
}
function orienterFleche() {
  const f = document.getElementById('b-fleche'); if (!f || !P.cible || !P.ici) return;
  const vers = capGPS(P.ici, P.cible), c = capActuel();
  const voulu = c ? vers - c.cap : vers;
  if (P.angle == null) P.angle = voulu;
  else { let d = ((voulu - P.angle) % 360 + 540) % 360 - 180; P.angle += d; }   // tourne par le plus court chemin
  f.style.transform = 'rotate(' + P.angle + 'deg)';
  const t = document.getElementById('b-cap');
  if (t) t.textContent = !c ? 'Direction : vers le ' + pointCardinal(vers) + ' (le nord est en haut de la carte)'
    : c.source === 'boussole' ? 'Suis la flèche' : 'Suis la flèche (calculée sur ton sens de marche)';
}

/* Virages marqués du parcours, pour les annoncer à l'écran (sans voix). */
function trouverVirages(tr, cumul) {
  const res = [], n = tr.length;
  for (let i = 1; i < n - 1; i++) {
    let a = i - 1; while (a > 0 && cumul[i] - cumul[a] < 25) a--;
    let b = i + 1; while (b < n - 1 && cumul[b] - cumul[i] < 25) b++;
    if (cumul[i] - cumul[a] < 15 || cumul[b] - cumul[i] < 15) continue;
    const d = ((capGPS(tr[i], tr[b]) - capGPS(tr[a], tr[i])) % 360 + 540) % 360 - 180;
    if (Math.abs(d) < 50) continue;
    const v = { s: cumul[i], angle: d, sens: Math.abs(d) > 150 ? 'demi' : d > 0 ? 'droite' : 'gauche' };
    const der = res[res.length - 1];
    if (der && v.s - der.s < 40) { if (Math.abs(v.angle) > Math.abs(der.angle)) res[res.length - 1] = v; }
    else res.push(v);
  }
  return res;
}
/* ---------- ANNONCES VOCALES (option) ----------
   Crinière : voix d'Android (fiable, marche avec des écouteurs). Site : voix du navigateur. */
function parler(t, forcer) {
  if (!D.reglages.voix && !forcer) return;
  try { if (natif && natif.parler && natif.parler(t)) return; } catch (e) {}
  try { if (window.speechSynthesis) { const u = new SpeechSynthesisUtterance(t); u.lang = 'fr-FR'; u.rate = 1; speechSynthesis.cancel(); speechSynthesis.speak(u); } } catch (e) {}
}
function annoncerVirage(sAct) {
  if (!D.reglages.voix || !P.sensOk || !P.virages) return;
  const v = P.virages.find(x => x.s > sAct + 5); if (!v) return;
  const d = v.s - sAct, dit = P.dits || (P.dits = {}), cle = Math.round(v.s);
  const ordre = { gauche: 'tourne à gauche', droite: 'tourne à droite', demi: 'fais demi-tour' }[v.sens];
  if (d <= 40) { if (!dit[cle + 'm']) { dit[cle + 'm'] = dit[cle + '2'] = dit[cle + '5'] = 1; parler(ordre.charAt(0).toUpperCase() + ordre.slice(1) + ' maintenant.'); } }
  else if (d <= 220) { if (!dit[cle + '2']) { dit[cle + '2'] = dit[cle + '5'] = 1; parler('Dans ' + (d > 150 ? '200' : Math.round(d / 10) * 10) + ' mètres, ' + ordre + '.'); } }
  else if (d <= 520 && d > 420) { if (!dit[cle + '5']) { dit[cle + '5'] = 1; parler('Dans 500 mètres, ' + ordre + '.'); } }
}
function texteVirage(sAct) {
  if (!P.sensOk || !P.virages) return '';
  const v = P.virages.find(x => x.s > sAct + 5);
  if (!v || v.s - sAct > 600) return '';
  const fl = { gauche: '↰', droite: '↱', demi: '↶' }[v.sens], mot = { gauche: 'à gauche', droite: 'à droite', demi: 'demi-tour' }[v.sens];
  const d = v.s - sAct;
  return `<div style="display:flex;align-items:center;gap:12px;margin-top:8px"><span style="font-size:40px;line-height:1;font-weight:800">${fl}</span><span style="font-size:20px;font-weight:800">${d < 30 ? 'Maintenant' : 'Dans ' + texteDistance(d)} : ${mot}</span></div>`;
}

/* Distance entre la position et le tracé, point le plus proche, et distance restante jusqu'à l'arrivée. */
function suiviGuide(ll) {
  const tr = P.guide.trace, k = Math.cos(ll[0] * Math.PI / 180) * 111320, m = 110540;
  const xy = p => [(p[1] - ll[1]) * k, (p[0] - ll[0]) * m];
  let best = Infinity, bi = 0, bt = 0;
  for (let i = 0; i < tr.length - 1; i++) {
    const a = xy(tr[i]), b = xy(tr[i + 1]), dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
    let t = L2 ? -(a[0] * dx + a[1] * dy) / L2 : 0; t = Math.max(0, Math.min(1, t));
    const px = a[0] + t * dx, py = a[1] + t * dy, d = Math.hypot(px, py);
    if (d < best) { best = d; bi = i; bt = t; }
  }
  const seg = P.cumul[bi + 1] - P.cumul[bi], total = P.cumul[P.cumul.length - 1], s = P.cumul[bi] + bt * seg;
  const proche = [tr[bi][0] + bt * (tr[bi + 1][0] - tr[bi][0]), tr[bi][1] + bt * (tr[bi + 1][1] - tr[bi][1])];
  return { ecart: best, reste: Math.max(0, total - s), s, bi, proche, total };
}
/* Au moment où l'on rejoint une boucle, on la fait commencer (et finir) à cet endroit. */
function preparerBoucle(r) {
  const tr = P.guide.trace;
  if (tr.length < 4 || distanceGPS(tr[0], tr[tr.length - 1]) > 150) return;
  const base = tr.slice(0, -1);
  const tourne = [r.proche].concat(base.slice(r.bi + 1), base.slice(0, r.bi + 1), [r.proche]);
  P.guide = Object.assign({}, P.guide, { trace: tourne, boucle: true });
  calculerCumul(); redessinerGuide();
}
function inverserGuide() {
  P.guide = Object.assign({}, P.guide, { trace: P.guide.trace.slice().reverse() });
  calculerCumul(); redessinerGuide();
}
function majGuide(ll, precision) {
  const el = $('#b-guide'); if (!P.guide || !el) return;
  P.ici = ll;
  if (!P.dernierLL) P.dernierLL = ll;
  else if (precision <= 30 && distanceGPS(P.dernierLL, ll) >= 8) { P.capMarche = capGPS(P.dernierLL, ll); P.dernierLL = ll; }
  let r = suiviGuide(ll);

  /* 1. Pas encore sur le parcours : boussole vers le point le plus proche, aucune vibration. */
  if (!P.rejoint) {
    if (r.ecart <= 30 && precision <= 40) {
      P.rejoint = true; P.hors = 0; P.alerte = false; P.sensOk = false; effacerApproche();
      preparerBoucle(r); r = suiviGuide(ll); P.s0 = r.s;
      toast('Tu es sur le parcours. Bonne balade !'); parler('Tu es sur le parcours. Bonne balade !');
    } else {
      P.cible = r.proche;
      el.className = 'alerte';
      if (!majApproche(ll, r, el)) {
        el.innerHTML = `<div style="display:flex;align-items:center;gap:14px">${boussoleHTML()}<div><strong>Rejoins le parcours</strong><br>
          <span style="font-size:24px;font-weight:800">${texteDistance(r.ecart)}</span> <span class="petit">à vol d'oiseau</span><br><span class="petit" id="b-cap"></span>
          ${P.appr && P.appr.charge ? '<br><span class="petit">Calcul de l\'itinéraire…</span>' : P.appr && P.appr.erreur ? '<br><span class="petit">Itinéraire indisponible (réseau ?) : suis la flèche.</span>' : ''}</div></div>`;
      }
      P.angle = null; orienterFleche();
      return;
    }
  }

  /* 2. Sens de la balade : on le devine après 80 m sur le parcours. */
  if (!P.sensOk) {
    let d = r.s - P.s0;
    if (P.guide.boucle && d > r.total / 2) d -= r.total;
    if (Math.abs(d) >= 80) { if (d < 0) { inverserGuide(); r = suiviGuide(ll); } P.sensOk = true; }
  }

  /* 3. Sur le parcours : alerte (vibration) seulement si l'on en sort. */
  if (precision <= 30) P.hors = r.ecart > 40 ? P.hors + 1 : 0;
  if (P.hors >= 3 && !P.alerte) { P.alerte = true; try { navigator.vibrate && navigator.vibrate([300, 150, 300]); } catch (e) {} parler('Attention, tu t\'écartes du parcours.'); }
  if (P.alerte && r.ecart < 25) { P.alerte = false; parler('Tu es de retour sur le parcours.'); }
  if (P.sensOk && !P.arrive && r.reste < 30 && B.s && B.s.distance > 200) { P.arrive = true; toast('Arrivé au bout du parcours « ' + P.guide.nom + ' »'); parler('Tu es arrivé au bout du parcours.'); }
  el.className = P.alerte ? 'danger' : 'alerte';
  if (!P.alerte) annoncerVirage(r.s);
  if (P.alerte) {
    P.cible = r.proche;
    el.innerHTML = `<div style="display:flex;align-items:center;gap:14px">${boussoleHTML()}<div><strong>Tu t'écartes du parcours</strong><br>
      <span style="font-size:24px;font-weight:800">${texteDistance(r.ecart)}</span><br><span class="petit" id="b-cap"></span></div></div>`;
    P.angle = null; orienterFleche();
  } else {
    P.cible = null;
    el.innerHTML = P.sensOk
      ? `<strong>${esc(P.guide.nom)}</strong> : encore ${km(r.reste)} km${r.ecart > 25 ? ' · à ' + Math.round(r.ecart) + ' m du tracé' : ''}${texteVirage(r.s)}`
      : `<strong>${esc(P.guide.nom)}</strong> : parcours rejoint ✓<br><span class="petit">Avance un peu : Tagada repère dans quel sens tu fais le parcours.</span>`;
  }
}

/* ---------- CARNET ---------- */
const C = { vue: 'fiche' };
const TYPES_SOIN = ['Maréchal-ferrant', 'Vétérinaire', 'Ostéopathe', 'Dentiste', 'Vaccin', 'Vermifuge', 'Autre'];
function champ(lib, cle, obj, opt = {}) {
  const v = obj[cle] == null ? '' : obj[cle];
  return `<label class="champ">${esc(lib)}<input data-obj="${opt.obj || 'cheval'}" data-cle="${cle}" type="${opt.type || 'text'}" ${opt.mode ? `inputmode="${opt.mode}"` : ''} value="${esc(v)}" placeholder="${esc(opt.ph || '')}"></label>`;
}
// Un professionnel : nom et prénom sur toute la largeur, téléphone en dessous, bouton pour appeler.
function texteHTML(lib, cle, c, ph) {
  return `<label class="champ">${esc(lib)}<textarea data-obj="cheval" data-cle="${cle}" rows="2" placeholder="${esc(ph)}">${esc(c[cle] || '')}</textarea></label>`;
}
function proHTML(lib, cle, c) {
  const tel = (c[cle + 'Tel'] || '').trim();
  return `<div style="display:flex;flex-direction:column;gap:6px;padding:10px;border-radius:12px;background:rgba(0,0,0,.04)">
    <b>${esc(lib)}</b>
    ${champ('Nom et prénom', cle, c, { ph: 'ex. Dr Jean Dupont' })}
    ${champ('Téléphone', cle + 'Tel', c, { type: 'tel', ph: '04xx xx xx xx' })}
    ${PROS_RDV[cle] ? `<div class="rang r2">${champ('Dernier passage', cle + 'Der', c, { type: 'date' })}${champ('Prochain rendez-vous', cle + 'Proch', c, { type: 'date' })}</div>
    <div class="petit" style="margin-top:-2px">Le prochain est proposé tout seul ${esc(PROS_RDV[cle].texte)} plus tard, et rappelé dans « À ne pas oublier ».</div>` : ''}
    ${tel ? `<a class="btn contour" style="font-size:15px;text-align:center;text-decoration:none" href="tel:${esc(tel.replace(/[^0-9+]/g, ''))}">📞 Appeler ${esc(c[cle] || lib)}</a>` : ''}
  </div>`;
}
function rendreCarnet() {
  const el = $('#ecran-carnet');
  el.innerHTML = `<div class="entete bandeau" style="--photo:url(img/entete-carnet.jpg)"><div class="sur">Carnet de ${esc(nomCheval())}</div><h1>${C.vue === 'fiche' ? 'Fiche du cheval' : 'Travail et soins'}</h1>
    <div class="onglets"><button data-v="fiche" class="${C.vue === 'fiche' ? 'actif' : ''}">Fiche du cheval</button><button data-v="travail" class="${C.vue === 'travail' ? 'actif' : ''}">Travail et soins</button></div></div><div id="c-contenu"></div>`;
  $$('.onglets button', el).forEach(b => b.onclick = () => { C.vue = b.dataset.v; rendreCarnet(); });
  if (C.vue === 'fiche') vueFiche(); else vueTravail();
}
/* Fiche du cheval rangée en rubriques qui s'ouvrent et se ferment (on retient celles qui sont ouvertes). */
const RUB_OUVERTES = new Set();
function dateCourte(iso) { return iso ? dateLocale(iso).toLocaleDateString('fr-BE', { day: 'numeric', month: 'short' }) : ''; }
function rubrique(cle, icone, titre, resume, contenu) {
  return `<details class="rubrique" data-rub="${cle}" ${RUB_OUVERTES.has(cle) ? 'open' : ''}><summary><span class="r-ic">${icone}</span><span class="r-txt"><b>${esc(titre)}</b>${resume ? `<span class="petit">${resume}</span>` : ''}</span><span class="r-fl">›</span></summary><div class="r-corps">${contenu}</div></details>`;
}
function vueFiche() {
  const c = D.cheval, k = D.cavalier, auj = aujourdHui();
  const age = c.naissance ? Math.floor((dateLocale(auj) - dateLocale(c.naissance)) / 31557600000) : null;
  const rIdent = [c.sexe, age != null ? age + ' ans' : '', c.taille ? (c.taille / 100).toLocaleString('fr-BE') + ' m' : '', c.robe].filter(Boolean).join(' · ') || 'à remplir';
  const rec = c.records || {};
  const rRec = rec.max ? 'max ' + nb(rec.max.v, 1) + ' km/h' : 'pas encore de record';
  const prochSoins = [['vaccin', c.vaccinProchain], ['vermifuge', c.vermifugeProchain]].filter(x => x[1]).sort((a, b) => a[1] < b[1] ? -1 : 1)[0];
  const rVac = prochSoins ? 'prochain ' + prochSoins[0] + ' le ' + dateCourte(prochSoins[1]) + (prochSoins[1] < auj ? ' ⚠️' : '') : 'aucune date notée';
  const nSante = ['santeAllergies', 'santeTraitements', 'santeBlessures'].filter(x => (c[x] || '').trim()).length;
  const rSante = nSante ? nSante + (nSante > 1 ? ' points notés' : ' point noté') : 'rien de noté';
  const prochPro = Object.keys(PROS_RDV).filter(x => c[x + 'Proch']).map(x => [x, c[x + 'Proch']]).sort((a, b) => a[1] < b[1] ? -1 : 1)[0];
  const NOM_COURT = { marechal: 'maréchal', osteo: 'ostéo', dentiste: 'dentiste' };
  const nPros = ['veto', 'marechal', 'osteo', 'dentiste'].filter(x => c[x] || c[x + 'Tel']).length;
  const rPros = prochPro ? NOM_COURT[prochPro[0]] + ' le ' + dateCourte(prochPro[1]) + (prochPro[1] < auj ? ' ⚠️' : '') : nPros ? nPros + ' contact' + (nPros > 1 ? 's' : '') : 'à remplir';
  $('#c-contenu').innerHTML = `<div class="section" style="display:flex;flex-direction:column;gap:10px">
    <div class="bloc-photo"><button class="photo-cheval${c.photo ? ' remplie' : ''}" id="c-photo" aria-label="${c.photo ? 'Changer la photo du cheval' : 'Ajouter une photo du cheval'}">${c.photo ? `<img src="${esc(c.photo)}" alt="">` : '<span class="vide"><span style="font-size:34px">📷</span><b>Ajouter une photo de mon cheval</b><span class="petit">Touche ici pour la choisir</span></span>'}</button>
    <div class="champs-photo">${champ('Nom du cheval', 'nom', c)}${champ('Race', 'race', c)}</div></div>
    ${rubrique('ident', '🐴', 'Identité et propriétaire', esc(rIdent), `<div class="rang r2">
      <label class="champ">Sexe<select data-obj="cheval" data-cle="sexe">${['', 'Jument', 'Hongre', 'Étalon'].map(s => `<option ${c.sexe === s ? 'selected' : ''}>${s}</option>`).join('')}</select></label>
      ${champ('Né(e) le', 'naissance', c, { type: 'date' })}
      ${champ('Taille au garrot (cm)', 'taille', c, { mode: 'numeric', ph: 'ex. 165' })}${champ('Poids (kg)', 'poids', c, { mode: 'numeric', ph: 'ex. 520' })}
      ${champ('Robe', 'robe', c, { ph: 'ex. bai' })}${champ('N° de puce', 'puce', c, { mode: 'numeric', ph: '15 chiffres' })}
    </div>
    <b style="margin-top:6px">Propriétaire</b>
    <div class="rang r2">${champ('Nom et prénom', 'proprio', c)}${champ('Téléphone', 'proprioTel', c, { type: 'tel' })}</div>`)}
    ${rubrique('records', '🏆', 'Records', esc(rRec), recordsHTML(true))}
    ${rubrique('compteur', '📏', 'Compteur de ' + nomCheval(), esc(nb(compteurCheval().m / 1000, compteurCheval().m < 100000 ? 1 : 0) + ' km au total'), compteurHTML())}
    ${rubrique('vaccins', '💉', 'Vaccins et vermifuge', esc(rVac), `<div class="rang r2">${champ('Dernier vaccin', 'vaccin', c, { type: 'date' })}${champ('Prochain rappel', 'vaccinProchain', c, { type: 'date' })}
      ${champ('Dernier vermifuge', 'vermifuge', c, { type: 'date' })}${champ('Prochain vermifuge', 'vermifugeProchain', c, { type: 'date' })}
      <div>${champ('Marque du dernier vermifuge', 'vermifugeMarque', c, { ph: 'ex. Equest Pramox' })}${c.vermifugeMarquePrec ? `<div class="petit" style="margin-top:4px">Fois d'avant : <b>${esc(c.vermifugeMarquePrec)}</b></div>` : ''}</div><div></div></div>
    <p style="margin:0;padding:8px 10px;border-radius:10px;background:#fff4c2;color:#6b4e00;font-size:13px;line-height:1.4">💡 <b>Conseil des vétérinaires :</b> change de vermifuge d'une fois à l'autre (une autre <b>molécule</b>, pas seulement une autre marque), pour que les vers ne s'y habituent pas. En général, on vermifuge <b>tous les 6 mois</b>. Ton vétérinaire peut aussi te conseiller une analyse de crottin avant de vermifuger.</p>`)}
    ${rubrique('sante', '🩺', 'Santé à retenir', esc(rSante), `${texteHTML('Allergies', 'santeAllergies', c, 'ex. allergique à la pénicilline, aux piqûres d\'insectes…')}
    ${texteHTML('Traitements en cours', 'santeTraitements', c, 'ex. pommade sur le paturon 2 fois par jour')}
    ${texteHTML('Anciennes blessures et points sensibles', 'santeBlessures', c, 'ex. ancienne blessure au-dessus du bassin, sensible du dos…')}`)}
    ${rubrique('pros', '📞', 'Professionnels', esc(rPros), `${proHTML('Vétérinaire', 'veto', c)}
    ${proHTML('Maréchal-ferrant', 'marechal', c)}
    ${proHTML('Ostéopathe', 'osteo', c)}
    ${proHTML('Dentiste équin', 'dentiste', c)}`)}
    ${D.autres.length || c.nom ? '<button class="btn contour" id="c-supcheval" style="font-size:15px;color:var(--rouge);border-color:var(--rouge)">🗑 Supprimer ce cheval</button>' : ''}
    <button class="btn contour" id="c-verscompte" style="font-size:15px">👤 Mon compte : contact d'urgence, sauvegarde…</button>
    <p class="petit" style="margin:6px 0 0;text-align:center">Tagada · © Ducoeur J.</p>
  </div>`;
  $$('#c-contenu details.rubrique').forEach(d => d.ontoggle = () => { if (d.open) RUB_OUVERTES.add(d.dataset.rub); else RUB_OUVERTES.delete(d.dataset.rub); });
  $('#c-verscompte').onclick = () => aller('compte');
  const rz = $('#c-rzrec'); if (rz) rz.onclick = () => confirmer(`Remettre à zéro tous les records de ${nomCheval()} ? Ils repartiront de la prochaine balade.`, () => { delete D.cheval.records; sauver(); toast('Records remis à zéro'); rendreCarnet(); }, 'Remettre à zéro');
  $$('#c-contenu [data-cle]').forEach(i => i.onchange = () => {
    let v = i.value; if (i.dataset.cle === 'poids' && i.dataset.obj === 'cavalier') v = parseFloat(v.replace(',', '.')) || 75;
    const c0 = D.cheval;
    if (i.dataset.obj === 'cheval' && i.dataset.cle === 'vermifuge' && v && v !== c0.vermifuge) {
      /* Nouveau vermifuge : la marque d'avant est gardée pour mémoire, et le suivant est proposé 6 mois plus tard. */
      if (c0.vermifugeMarque) { c0.vermifugeMarquePrec = c0.vermifugeMarque; c0.vermifugeMarque = ''; }
      if (!c0.vermifugeProchain || c0.vermifugeProchain <= v) {
        const d = new Date(v + 'T12:00:00'); d.setMonth(d.getMonth() + 6); c0.vermifugeProchain = d.toISOString().slice(0, 10);
      }
      c0.vermifuge = v; sauver(); toast('Enregistré · prochain vermifuge proposé dans 6 mois'); rendreCarnet(); return;
    }
    const mPro = i.dataset.obj === 'cheval' && /^(marechal|osteo|dentiste)Der$/.exec(i.dataset.cle);
    if (mPro && v) {
      const k = i.dataset.cle.slice(0, -3), P = PROS_RDV[k];
      c0[i.dataset.cle] = v;
      if (!c0[k + 'Proch'] || c0[k + 'Proch'] <= v) {
        const d = new Date(v + 'T12:00:00'); if (P.jours) d.setDate(d.getDate() + P.jours); else d.setMonth(d.getMonth() + P.mois);
        c0[k + 'Proch'] = d.toISOString().slice(0, 10);
      }
      sauver(); toast('Enregistré · prochain rendez-vous proposé dans ' + P.texte); rendreCarnet(); return;
    }
    D[i.dataset.obj][i.dataset.cle] = v; sauver(); toast('Enregistré'); if (/^(veto|marechal|osteo|dentiste)Tel$/.test(i.dataset.cle)) vueFiche();
  });
  $('#c-photo').onclick = () => $('#fichier-photo').click();
  const sc = $('#c-supcheval'); if (sc) sc.onclick = () => supprimerCheval(-1);
}
/* ---------- MON COMPTE (ouvert par le bouton 👤 de l'Écurie) ----------
   Tout ce qui concerne le cavalier et l'application, pas le cheval. */
function rendreCompte() {
  const k = D.cavalier, el = $('#ecran-compte');
  el.innerHTML = `<div class="entete" style="padding:14px 16px 16px"><button class="btn-retour" id="cp-retour">‹ Retour</button><h1 style="margin:8px 0 0">👤 Mon compte</h1><div class="sur">Ce qui te concerne, toi et l'application</div></div>
  <div class="section" style="display:flex;flex-direction:column;gap:10px">
    <div class="rubrique" style="padding:14px;display:flex;flex-direction:column;gap:10px">
      <b style="font-size:17px">👤 Toi, le cavalier</b>
      <div class="rang r2">${champ('Ta taille (cm)', 'taille', k, { obj: 'cavalier', mode: 'numeric', ph: 'ex. 178' })}${champ('Ton poids (kg)', 'poids', k, { obj: 'cavalier', mode: 'numeric' })}</div>
      <b style="margin-top:4px">Contact d'urgence</b>
      <div class="rang r2">${champ('Nom', 'urgenceNom', k, { obj: 'cavalier', ph: 'ex. ma femme' })}${champ('Téléphone', 'urgence', k, { obj: 'cavalier', type: 'tel', ph: '04xx xx xx xx' })}</div>
      ${k.urgence ? '' : '<div class="alerte" style="font-size:14px">⚠️ Sans contact d\'urgence, la détection de chute ne fonctionne pas.</div>'}
      <p class="petit" style="margin:0">Avec un contact d'urgence, la balade surveille les chutes : après un choc suivi de 20 secondes sans mouvement, une alarme sonne et l'application te demande si tout va bien. Sans réponse après 30 secondes, le SMS avec ta position s'ouvre tout prêt : il suffit d'appuyer sur Envoyer.</p>
    </div>
    <div class="rubrique" style="padding:14px;display:flex;flex-direction:column;gap:10px">
      <b style="font-size:17px">☁️ Sauvegarde et compte</b>
      <div id="c-compte">${compteHTML()}</div>
      <div class="rang r2"><button class="btn contour" id="c-export" style="font-size:15px">Sauvegarder mes données</button><button class="btn contour" id="c-import" style="font-size:15px">Restaurer</button></div>
    </div>
    <div class="rubrique" style="padding:14px;display:flex;flex-direction:column;gap:10px">
      <b style="font-size:17px">⚙️ Réglages</b>
      ${natif && natif.configurerNotif ? `<label style="display:flex;gap:10px;align-items:center;font-size:15px"><input type="checkbox" id="c-notifforum" style="width:22px;height:22px" ${D.reglages.notifForum !== false ? 'checked' : ''}> 🔔 Me prévenir des nouveaux messages du forum</label>` : ''}
      <button class="btn contour" id="c-pseudo" style="font-size:15px">✏️ Pseudo du forum : ${forumD().pseudo ? esc(forumD().pseudo) + ' · changer' : 'choisir'}</button>
      <button class="btn contour" id="c-codepoche" style="font-size:15px">🔒 Code du mode poche${D.reglages.codePoche ? ' : changer' : ' : choisir'}</button>
      <button class="btn contour" id="c-ident" style="font-size:15px">🆔 Mon identifiant Tagada${estAdmin() ? ' (administrateur ✓)' : ''}</button>
    </div>
    <p class="petit" style="margin:6px 0 0;text-align:center">Tagada · © Ducoeur J.</p>
  </div>`;
  $('#cp-retour').onclick = () => aller('ecurie');
  $('#c-ident').onclick = montrerIdentifiant;
  const nf = $('#c-notifforum'); if (nf) nf.onchange = () => { D.reglages.notifForum = nf.checked; sauver(); configurerNotifForum(); toast(nf.checked ? 'Tu seras prévenu des nouveaux messages' : 'Notifications du forum coupées'); };
  $('#c-pseudo').onclick = () => demanderPseudo(() => { rendreCompte(); toast('Pseudo changé ✓ Tes prochains messages porteront ce nom.'); });
  $('#c-codepoche').onclick = () => choisirCodePoche(() => rendreCompte());
  $('#c-export').onclick = () => enregistrerFichier('tagada-sauvegarde-' + aujourdHui() + '.json', JSON.stringify(D), 'application/json');
  $('#c-import').onclick = () => $('#fichier-sauvegarde').click();
  lierCompte();
  $$('#ecran-compte [data-cle]').forEach(i => i.onchange = () => {
    let v = i.value; if (i.dataset.cle === 'poids') v = parseFloat(v.replace(',', '.')) || 75;
    D.cavalier[i.dataset.cle] = v; sauver(); toast('Enregistré');
    if (i.dataset.cle === 'urgence') rendreCompte();
  });
}
$('#fichier-photo').onchange = e => {
  const f = e.target.files[0]; if (!f) return;
  const img = new Image(); const url = URL.createObjectURL(f);
  img.onload = () => { /* photo entière, sans recadrage, 1200 px maximum sur le plus grand côté : net sur les écrans de téléphone, sans remplir la mémoire */
    const k = Math.min(1, 1200 / Math.max(img.width, img.height)), W = Math.round(img.width * k), H = Math.round(img.height * k), cv = document.createElement('canvas');
    cv.width = W; cv.height = H; cv.getContext('2d').drawImage(img, 0, 0, W, H); D.cheval.photo = cv.toDataURL('image/jpeg', 0.82); URL.revokeObjectURL(url); sauver(); vueFiche(); };
  img.src = url; e.target.value = '';
};
$('#fichier-sauvegarde').onchange = e => {
  const f = e.target.files[0]; if (!f) return;
  const r = new FileReader(); r.onload = () => { try { const x = JSON.parse(r.result); if (!x || !x.cheval) throw 0; confirmer('Remplacer les données actuelles par cette sauvegarde ?', () => { localStorage.setItem(CLE, JSON.stringify(x)); charger(); toast('Sauvegarde restaurée'); aller('ecurie'); }, 'Remplacer'); } catch (er) { toast('Ce fichier n\'est pas une sauvegarde Tagada.'); } };
  r.readAsText(f); e.target.value = '';
};
/* ---------- JOURNAL DE SOINS ----------
   Une note par jour (avec une photo si on veut) pour suivre une blessure ou un soin
   et montrer l'évolution au vétérinaire. Rangé avec le cheval (D.journal). */
function journalHTML() {
  const j = (D.journal || []).slice().sort((a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : (b.t || 0) - (a.t || 0));
  return `<div class="section"><h2>📸 Journal de soins</h2>
    <p class="petit" style="margin:0 0 8px">Pour suivre une blessure jour après jour : une photo et ce que tu observes. Pratique à montrer au vétérinaire.</p>
    ${j.length ? `<div style="display:flex;flex-direction:column;gap:10px">${j.map(x => `<div class="carte-blanche" style="display:flex;flex-direction:column;gap:6px">
      <div style="display:flex;justify-content:space-between;align-items:center"><b>${dateFr(x.date)}</b><button class="suppr" data-supj="${x.id}" aria-label="Supprimer cette note">×</button></div>
      ${x.photo ? `<img src="${esc(x.photo)}" alt="Photo du ${dateFr(x.date)}" data-voirj="${x.id}" style="width:100%;max-height:220px;object-fit:cover;border-radius:10px;cursor:pointer">` : ''}
      ${x.texte ? `<div style="white-space:pre-wrap">${esc(x.texte)}</div>` : ''}</div>`).join('')}</div>` : ''}
    <button class="btn laiton" id="j-ajout" style="margin-top:10px">+ Ajouter une note de soin</button></div>`;
}
function lierJournal() {
  const a = $('#j-ajout'); if (a) a.onclick = nouvelleNoteJournal;
  $$('[data-supj]').forEach(b => b.onclick = () => confirmer('Supprimer cette note du journal ?', () => { D.journal = D.journal.filter(x => x.id !== b.dataset.supj); sauver(); vueTravail(); }, 'Supprimer'));
  $$('[data-voirj]').forEach(im => im.onclick = () => { const x = D.journal.find(y => y.id === im.dataset.voirj); if (x) fenetre(`<div class="petit">${esc(nomCheval())} · ${dateFr(x.date)}</div><img src="${esc(x.photo)}" alt="" style="width:100%;border-radius:12px">${x.texte ? `<p style="white-space:pre-wrap;margin:0">${esc(x.texte)}</p>` : ''}<button class="btn contour" id="jv-ok">Fermer</button>`, b => { $('#jv-ok', b).onclick = fermer; }); });
}
function nouvelleNoteJournal() {
  let photo = '';
  fenetre(`<h2>Note de soin</h2>
    <label class="champ">Date<input type="date" id="j-date" value="${aujourdHui()}"></label>
    <button class="btn contour" id="j-photo">📷 Ajouter une photo</button>
    <img id="j-apercu" alt="" style="display:none;width:100%;max-height:220px;object-fit:cover;border-radius:10px">
    <label class="champ">Ce que tu observes<textarea id="j-texte" rows="3" placeholder="ex. la plaie dégonfle, moins chaude qu'hier, désinfectée à la Bétadine"></textarea></label>
    <div class="rang r2"><button class="btn contour" id="j-non">Annuler</button><button class="btn laiton" id="j-oui">Enregistrer</button></div>`, b => {
    const champ = document.createElement('input'); champ.type = 'file'; champ.accept = 'image/*';
    champ.onchange = () => {
      const f = champ.files[0]; if (!f) return;
      const img = new Image(), url = URL.createObjectURL(f);
      img.onload = () => {   /* photo réduite (800 px) pour ne pas remplir la mémoire du téléphone */
        const k = Math.min(1, 800 / Math.max(img.width, img.height)), cv = document.createElement('canvas');
        cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
        cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height); photo = cv.toDataURL('image/jpeg', 0.72); URL.revokeObjectURL(url);
        const ap = $('#j-apercu', b); ap.src = photo; ap.style.display = 'block'; $('#j-photo', b).textContent = '📷 Changer la photo';
      };
      img.src = url;
    };
    $('#j-photo', b).onclick = () => champ.click();
    $('#j-non', b).onclick = fermer;
    $('#j-oui', b).onclick = () => {
      const date = $('#j-date', b).value, texte = $('#j-texte', b).value.trim();
      if (!date) { toast('Choisis une date.'); return; }
      if (!texte && !photo) { toast('Ajoute une photo ou écris ce que tu observes.'); return; }
      D.journal.push({ id: id(), date, texte, photo, t: Date.now() });
      const avant = localStorage.getItem(CLE);
      sauver();
      if (localStorage.getItem(CLE) === avant) { D.journal.pop(); toast('Mémoire du téléphone pleine : supprime d\'anciennes photos du journal.'); return; }
      fermer(); vueTravail(); toast('Note ajoutée au journal');
    };
  });
}
function vueTravail() {
  const jours = []; for (let i = 6; i >= 0; i--) { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - i); jours.push(d); }
  const parJour = jours.map(d => { const fin = d.getTime() + 86400000; const s = D.sorties.filter(x => { const t = new Date(x.debut).getTime(); return t >= d.getTime() && t < fin; }); const min = s.reduce((a, x) => a + (x.duree || 0) / 60, 0); const type = s.length ? s.sort((a, b) => b.duree - a.duree)[0].type : 'repos'; return { d, min, type }; });
  const maxM = Math.max(30, ...parJour.map(j => j.min));
  const cT = { balade: 'var(--foret)', jumping: 'var(--cuir)', concours: 'var(--laiton)', repos: 'var(--arret)' };
  const R = D.reprise; let semaine = 0;
  if (R.actif && R.debut) semaine = Math.min(R.semaines, Math.max(1, Math.floor(-joursAvant(R.debut) / 7) + 1));
  const soins = D.soins.slice().sort((a, b) => a.date < b.date ? 1 : -1);
  const hist = D.sorties.slice(-8).reverse();
  const ch = chargeSemaine(), ga = Math.PI * (1 - ch / 100), gx = 66 + 56 * Math.cos(ga), gy = 70 - 56 * Math.sin(ga);
  const conseil = ch < 35 ? `Semaine légère : ${esc(nomCheval())} est prêt(e) à travailler.` : ch < 75 ? 'Travail modéré. Une balade au pas ou un jour de repos fera du bien.' : 'Semaine chargée : prévois un jour de repos.';
  $('#c-contenu').innerHTML = `<div class="section" style="display:flex;gap:16px;align-items:center;padding-top:16px">
    <svg width="132" height="78" viewBox="0 0 132 78" role="img" aria-label="Charge de travail de la semaine : ${ch} %">
      <path d="M10 70 A56 56 0 0 1 122 70" stroke="#f1e9df" stroke-width="14" fill="none" stroke-linecap="round"/>
      ${ch > 0 ? `<path d="M10 70 A56 56 0 0 1 ${gx.toFixed(1)} ${gy.toFixed(1)}" stroke="#c9932e" stroke-width="14" fill="none" stroke-linecap="round"/>` : ''}
      <text x="66" y="66" text-anchor="middle" font-family="Archivo" font-weight="800" font-size="26" fill="#2b1d13">${ch} %</text>
    </svg>
    <div><div class="titre" style="font-weight:600;font-size:17px">Charge de la semaine</div><div style="font-size:14px;color:#4f3b2d">${conseil}</div></div>
  </div>
  <div class="section"><h2>Les 7 derniers jours</h2>
    <div class="barres" style="grid-template-columns:repeat(7,minmax(0,1fr));height:92px">${parJour.map(j => `<div style="height:${j.min ? Math.max(8, j.min / maxM * 90) : 5}px;background:${cT[j.type]}" title="${Math.round(j.min)} min"></div>`).join('')}</div>
    <div class="barres" style="grid-template-columns:repeat(7,minmax(0,1fr));height:auto;font-size:12px;text-align:center;color:#4f3b2d;margin-top:4px">${parJour.map(j => `<span>${j.d.toLocaleDateString('fr-BE', { weekday: 'short' }).replace('.', '')}<br>${j.min ? Math.round(j.min) + "'" : ''}</span>`).join('')}</div>
    <div class="legende" style="margin-top:8px"><span><i style="background:var(--foret)"></i>Balade</span><span><i style="background:var(--arret)"></i>Repos</span></div></div>
  <div class="section"><div style="background:#f4ede4;border-radius:14px;padding:12px 14px;display:flex;flex-direction:column;gap:8px">
    <div style="display:flex;justify-content:space-between;align-items:center"><span class="titre" style="font-weight:600;font-size:16px">Programme de reprise</span>
      <label style="display:flex;gap:6px;align-items:center;font-size:14px"><input type="checkbox" id="r-actif" ${R.actif ? 'checked' : ''} style="width:22px;height:22px;accent-color:var(--cuir)">actif</label></div>
    ${R.actif ? `<div style="display:grid;grid-template-columns:repeat(${R.semaines},minmax(0,1fr));gap:4px">${Array.from({ length: R.semaines }, (_, i) => `<div style="height:8px;border-radius:4px;background:${i + 1 < semaine ? 'var(--cuir)' : i + 1 === semaine ? 'var(--laiton)' : '#e0d3c4'}"></div>`).join('')}</div>
    <div style="font-size:14px;font-weight:600">${R.debut ? 'Semaine ' + semaine + ' sur ' + R.semaines : 'Indique la date de début'}</div>
    <div class="rang r2"><label class="champ">Début<input type="date" id="r-debut" value="${esc(R.debut)}"></label><label class="champ">Nombre de semaines<input id="r-sem" inputmode="numeric" value="${R.semaines}"></label></div>
    <label class="champ">Consigne (du vétérinaire)<input id="r-cons" value="${esc(R.consigne)}" placeholder="ex. 30 min de pas, 10 min de trot léger"></label>` : '<div class="petit">Pour suivre la reprise après une blessure, semaine par semaine.</div>'}
  </div></div>
  <div class="section"><h2>Soins et rendez-vous</h2>
    <div class="liste">${soins.length ? soins.map(s => `<div style="${s.date < aujourdHui() ? 'opacity:.6' : ''}"><span><b style="color:${s.date >= aujourdHui() ? '#a35d00' : 'inherit'}">${dateFr(s.date)}</b><br>${esc(s.type)}${s.note ? ' : ' + esc(s.note) : ''}</span><span style="display:flex;gap:6px;align-items:center">${s.date >= aujourdHui() ? `<button class="suppr" data-agenda="${s.id}" aria-label="Ajouter à mon agenda" style="font-size:18px">📅</button>` : ''}<button class="suppr" data-sup="${s.id}" aria-label="Supprimer">×</button></span></div>`).join('') : '<div><span class="petit">Aucun soin noté pour l\'instant.</span></div>'}</div>
    <button class="btn laiton" id="c-ajout" style="margin-top:10px">Ajouter un soin ou un rendez-vous</button></div>
  ${journalHTML()}
  ${hist.length ? `<div class="section"><h2>Dernières séances</h2><div class="liste">${hist.map(s => `<div><span>${dateFr(s.debut)} · ${s.type === 'balade' ? 'Balade' : s.type === 'concours' ? 'Concours' : 'Jumping'}<br><span class="petit">${s.type === 'balade' ? km(s.distance) + ' km · ' + duree(s.duree) + ' · ' + nb(s.kcal) + ' kcal' : duree(s.duree) + ' · ' + nb(s.points) + ' pts · ' + nb(s.sauts) + ' sauts'}</span></span><button class="suppr" data-supsortie="${s.id}" aria-label="Supprimer">×</button></div>`).join('')}</div></div>` : ''}`;
  $('#r-actif').onchange = e => { R.actif = e.target.checked; if (R.actif && !R.debut) R.debut = aujourdHui(); sauver(); vueTravail(); };
  if (R.actif) {
    $('#r-debut').onchange = e => { R.debut = e.target.value; sauver(); vueTravail(); };
    $('#r-sem').onchange = e => { const v = parseInt(e.target.value, 10); if (v >= 1 && v <= 52) R.semaines = v; sauver(); vueTravail(); };
    $('#r-cons').onchange = e => { R.consigne = e.target.value; sauver(); };
  }
  $$('[data-agenda]').forEach(b => b.onclick = () => { const x = D.soins.find(y => y.id === b.dataset.agenda); if (x) ajouterAgenda(x.type + ' – ' + nomCheval(), x.date, x.note); });
  $$('[data-sup]').forEach(b => b.onclick = () => confirmer('Supprimer ce soin ?', () => { D.soins = D.soins.filter(s => s.id !== b.dataset.sup); sauver(); vueTravail(); }, 'Supprimer'));
  $$('[data-supsortie]').forEach(b => b.onclick = () => confirmer('Supprimer cette séance ?', () => { D.sorties = D.sorties.filter(s => s.id !== b.dataset.supsortie); D.concours = D.concours.filter(s => s.id !== b.dataset.supsortie); sauver(); vueTravail(); }, 'Supprimer'));
  lierJournal();
  $('#c-ajout').onclick = () => fenetre(`<h2>Nouveau soin ou rendez-vous</h2>
    <label class="champ">Type<select id="s-type">${TYPES_SOIN.map(t => `<option>${t}</option>`).join('')}</select></label>
    <label class="champ">Date<input type="date" id="s-date" value="${aujourdHui()}"></label>
    <label class="champ">Note<input id="s-note" placeholder="ex. ferrure complète"></label>
    <div class="rang r2"><button class="btn contour" id="s-non">Annuler</button><button class="btn laiton" id="s-oui">Ajouter</button></div>`, b => {
    $('#s-non', b).onclick = fermer;
    $('#s-oui', b).onclick = () => { const date = $('#s-date', b).value; if (!date) { toast('Choisis une date.'); return; } D.soins.push({ id: id(), type: $('#s-type', b).value, date, note: $('#s-note', b).value.trim() }); sauver(); fermer(); vueTravail(); };
  });
}



/* ---------- MODE POCHE ----------
   Écran sombre mais visiblement actif ; touches bloquées. Sortie : appui de 3 s puis code à 4 chiffres.
   Le SOS reste accessible sans code ; « code oublié » : appui de 10 s. */
const MP = { el: null, minuterie: null, deplace: null, appui: null, saisie: '' };
function entrerModePoche() {
  const r = D.reglages;
  if (!r.codePoche) { choisirCodePoche(() => entrerModePoche()); return; }
  if (!r.pocheExplique) {
    fenetre(`<h2>🌙 Mode poche</h2>
      <p style="margin:0 0 8px">L'écran devient sombre et ne réagit plus aux frottements. Tagada continue d'enregistrer ta balade.</p>
      ${natif ? `<div class="alerte" style="margin-bottom:8px"><strong>Pourquoi le mode poche ?</strong> Si tu verrouilles le téléphone, le trajet continue d'être enregistré, mais la <b>détection de chute</b> et le comptage des foulées s'arrêtent. Le mode poche les garde actifs.</div>` : `<div class="alerte" style="margin-bottom:8px"><strong>Important :</strong> ne touche pas au bouton de verrouillage du téléphone pendant la balade, sinon l'enregistrement se met en pause.</div>`}
      <p style="margin:0 0 12px">Pour revenir : <b>appuie 3 secondes</b> sur l'écran, puis tape ton code.</p>
      <button class="btn laiton" id="mp-ok">J'ai compris</button>`, b => { $('#mp-ok', b).onclick = () => { r.pocheExplique = true; sauver(); fermer(); entrerModePoche(); }; });
    return;
  }
  quitterModePoche();
  const el = document.createElement('div'); el.id = 'mode-poche';
  el.innerHTML = `<div id="mp-bloc">
      <div id="mp-haut"><span id="mp-heure"></span><span id="mp-batt"></span></div>
      <div id="mp-etat"><i></i> Enregistrement en cours</div>
      <div id="mp-allure">—</div>
      <div id="mp-chiffres"><div><b id="mp-chrono">0:00</b><span>durée</span></div><div><b id="mp-km">0,0</b><span>km</span></div></div>
      <div id="mp-vit"></div>
      <div id="mp-guide" style="display:none"><div id="mp-fl"><svg viewBox="0 0 24 24" width="30" height="30"><path d="M12 2l6 18-6-4-6 4z" fill="#f0c14b"/></svg></div><div id="mp-gtxt"></div></div>
      <div id="mp-voyants"></div>
      <div id="mp-msg">${natif ? 'La détection de chute reste active.' : '🔒 Ne verrouille pas ton téléphone.'}<br>Appuie 3 secondes sur l'écran pour revenir.</div></div>
    <button id="mp-voix" aria-label="Couper ou remettre la voix"></button>
    <div id="mp-anneau"></div>`;
  document.body.appendChild(el); MP.el = el;
  /* Bouton de la voix : appui de 2 secondes (évite de le changer par erreur en poche). */
  const bv = $('#mp-voix', el);
  const libVoix = () => { bv.innerHTML = `<i class="ico-voix"><svg width="38" height="38" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/>${D.reglages.voix ? '<path d="M16 9a4 4 0 010 6M18.5 6.5a7.5 7.5 0 010 11"/>' : '<path d="M16.5 9.5l5 5M21.5 9.5l-5 5"/>'}</svg></i><span>${D.reglages.voix ? 'Voix activée' : 'Voix coupée'}<br><small>appui 2 s pour ${D.reglages.voix ? 'couper' : 'remettre'}</small></span>`; bv.classList.toggle('off', !D.reglages.voix); };
  libVoix();
  /* Pendant l'appui, un anneau doré se remplit autour du haut-parleur : on voit que ça charge. */
  let tVoix = null, finVoix = false;
  bv.addEventListener('pointerdown', e => {
    e.preventDefault(); e.stopPropagation(); finVoix = false;
    bv.classList.remove('appui'); void bv.offsetWidth; bv.classList.add('appui');
    tVoix = setTimeout(() => { tVoix = null; finVoix = true; bv.classList.remove('appui'); navigator.vibrate?.(80);
      D.reglages.voix = !D.reglages.voix; sauver(); parler(D.reglages.voix ? 'Voix activée.' : 'Voix coupée.', true); libVoix(); }, 2000);
  }, { passive: false });
  const relacheVoix = e => {
    e.stopPropagation(); bv.classList.remove('appui');
    if (tVoix) { clearTimeout(tVoix); tVoix = null;
      if (!finVoix) { const sm = bv.querySelector('small'); if (sm) { sm.textContent = 'garde le doigt 2 secondes'; sm.style.color = '#f0c14b'; setTimeout(libVoix, 2500); } } }
  };
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(t => bv.addEventListener(t, relacheVoix));
  const stop = e => { e.preventDefault(); e.stopPropagation(); };
  ['click', 'touchmove', 'contextmenu', 'wheel'].forEach(t => el.addEventListener(t, stop, { passive: false }));
  el.addEventListener('pointerdown', e => { stop(e); maintenir(e, 3000, () => clavierPoche()); }, { passive: false });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(t => el.addEventListener(t, lacher));
  try { if (navigator.getBattery && !MP.batt) navigator.getBattery().then(b => { MP.batt = b; }).catch(() => {}); } catch (e) {}
  const maj = () => {
    if (!B.s || !MP.el) return;
    const s = B.s;
    $('#mp-heure').textContent = new Date().toLocaleTimeString('fr-BE', { hour: '2-digit', minute: '2-digit' });
    $('#mp-batt').textContent = MP.batt ? '🔋 ' + Math.round(MP.batt.level * 100) + ' %' + (MP.batt.charging ? ' ⚡' : '') : '';
    $('#mp-allure').textContent = B.etat === 'pause' ? 'En pause' : NOM_ALLURE[s.allure] || '—';
    $('#mp-chrono').textContent = chrono(s.duree); $('#mp-km').textContent = km(s.distance);
    $('#mp-vit').textContent = nb(B.vitesseAff || 0) + ' km/h' + (s.vmax ? ' · max ' + nb(s.vmax, 0) + ' km/h' : '');
    /* Parcours suivi : flèche (pour rejoindre ou revenir sur le tracé) et prochain virage. */
    const g = $('#mp-guide'), bg = $('#b-guide');
    if (P.guide && bg) {
      g.style.display = 'flex'; g.classList.toggle('hors', !!P.alerte);
      const fl = $('#mp-fl'); fl.style.visibility = P.cible && P.angle != null ? 'visible' : 'hidden';
      if (P.angle != null) fl.firstChild.style.transform = 'rotate(' + Math.round(P.angle) + 'deg)';
      $('#mp-gtxt').textContent = bg.innerText.replace(/Suis la flèche.*$/m, '').replace(/\n+/g, ' · ').trim();
    } else g.style.display = 'none';
    $('#mp-voyants').innerHTML = (D.cavalier.urgence ? '<span>🛡️ Chute surveillée</span>' : '<span class="off">⚠️ Pas de contact d\'urgence</span>') + (DIRECT.code ? '<span>📍 Suivi en direct</span>' : '');
  };
  maj(); MP.minuterie = setInterval(maj, 500);
  const bouger = () => { const b = $('#mp-bloc'); if (b) b.style.transform = `translate(${Math.round(Math.random() * 40 - 20)}px,${Math.round(Math.random() * 80 - 40)}px)`; };
  MP.deplace = setInterval(bouger, 60000);
  Ecran.garder(true);
}
function maintenir(e, ms, fini) {
  lacher();
  const a = $('#mp-anneau'); if (a) { a.style.left = e.clientX + 'px'; a.style.top = e.clientY + 'px'; a.style.transition = 'none'; a.style.opacity = '1'; a.style.setProperty('--p', '0'); requestAnimationFrame(() => { a.style.transition = `--p ${ms}ms linear`; a.style.setProperty('--p', '1'); }); }
  MP.appui = setTimeout(() => { MP.appui = null; if (a) a.style.opacity = '0'; navigator.vibrate?.(60); fini(); }, ms);
}
function lacher() { if (MP.appui) { clearTimeout(MP.appui); MP.appui = null; } const a = $('#mp-anneau'); if (a) a.style.opacity = '0'; }
function clavierPoche() {
  if (!MP.el) return; MP.saisie = '';
  const k = document.createElement('div'); k.id = 'mp-clavier';
  k.innerHTML = `<div style="font-size:15px;color:#cbb9a6">Tape ton code</div><div id="mp-points"><i></i><i></i><i></i><i></i></div>
    <div id="mp-touches">${[1, 2, 3, 4, 5, 6, 7, 8, 9, '', 0, '⌫'].map(n => n === '' ? '<span></span>' : `<button data-t="${n}">${n}</button>`).join('')}</div>
    <button id="mp-sos" class="btn rouge" style="margin-top:14px">SOS</button>
    <div style="display:flex;gap:10px;margin-top:10px"><button id="mp-annuler" class="btn contour" style="height:44px;font-size:15px">Retour</button><button id="mp-oubli" class="btn contour" style="height:44px;font-size:15px">Code oublié</button></div>`;
  MP.el.appendChild(k);
  const stop = e => e.stopPropagation();
  k.addEventListener('pointerdown', stop); k.addEventListener('click', stop);
  const ferme = () => { k.remove(); };
  let attente = setTimeout(ferme, 20000);
  $$('[data-t]', k).forEach(b => b.onclick = () => {
    clearTimeout(attente); attente = setTimeout(ferme, 20000);
    const t = b.dataset.t; if (t === '⌫') MP.saisie = MP.saisie.slice(0, -1); else if (MP.saisie.length < 4) MP.saisie += t;
    $$('#mp-points i', k).forEach((p, i) => p.classList.toggle('plein', i < MP.saisie.length));
    if (MP.saisie.length === 4) {
      if (MP.saisie === D.reglages.codePoche) { clearTimeout(attente); quitterModePoche(); }
      else { navigator.vibrate?.([80, 60, 80]); MP.saisie = ''; setTimeout(() => $$('#mp-points i', k).forEach(p => p.classList.remove('plein')), 250); }
    }
  });
  $('#mp-annuler', k).onclick = () => { clearTimeout(attente); ferme(); };
  $('#mp-sos', k).onclick = () => { clearTimeout(attente); quitterModePoche(); confirmer('Envoyer un SMS d\'alerte avec ta position ?', envoyerSOS, 'Envoyer'); };
  const ob = $('#mp-oubli', k);
  ob.onpointerdown = e => { e.stopPropagation(); clearTimeout(attente); ob.textContent = 'Garde le doigt… 10 s'; MP.oubli = setTimeout(() => { quitterModePoche(); toast('Tu peux choisir un nouveau code dans le Carnet.'); }, 10000); };
  ob.onpointerup = ob.onpointerleave = () => { clearTimeout(MP.oubli); ob.textContent = 'Code oublié'; attente = setTimeout(ferme, 20000); };
  ob.onclick = () => toast('Garde le doigt appuyé 10 secondes sur « Code oublié ».');
}
function quitterModePoche() {
  clearInterval(MP.minuterie); clearInterval(MP.deplace); lacher(); clearTimeout(MP.oubli);
  if (MP.el) { MP.el.remove(); MP.el = null; }
}
function choisirCodePoche(ensuite) {
  fenetre(`<h2>Code du mode poche</h2><p style="margin:0 0 8px">Choisis 4 chiffres faciles à retenir. Ils serviront à sortir du mode poche.</p>
    <label class="champ">Code (4 chiffres)<input id="cp-v" inputmode="numeric" pattern="[0-9]*" maxlength="4" autocomplete="off"></label>
    <label class="champ">Encore une fois<input id="cp-v2" inputmode="numeric" pattern="[0-9]*" maxlength="4" autocomplete="off"></label>
    <div class="rang r2" style="margin-top:10px"><button class="btn contour" id="cp-non">Annuler</button><button class="btn laiton" id="cp-oui">Valider</button></div>`, b => {
    $('#cp-non', b).onclick = fermer;
    $('#cp-oui', b).onclick = () => {
      const a = $('#cp-v', b).value.trim(), c = $('#cp-v2', b).value.trim();
      if (!/^\d{4}$/.test(a)) { toast('Le code doit avoir 4 chiffres.'); return; }
      if (a !== c) { toast('Les deux codes ne sont pas pareils.'); return; }
      D.reglages.codePoche = a; sauver(); fermer(); toast('Code enregistré'); ensuite && ensuite();
    };
  });
}

/* ---------- FORUM en direct (Firebase) ---------- */
const FIREBASE = {
  apiKey: 'AIzaSyC5ChNZGhZ3aqP3YBlxgFyCdr6Q8mMpWoM',
  authDomain: 'tagada-e9e52.firebaseapp.com',
  projectId: 'tagada-e9e52',
  storageBucket: 'tagada-e9e52.firebasestorage.app',
  messagingSenderId: '572056179426',
  appId: '1:572056179426:web:a44566c34d1b983f3844bb'
};
const F = { pret: null, auth: null, db: null, uid: null, ecoute: null, messages: [], dernierEnvoi: 0, etat: '', limite: 30, plein: false };
function forumD() { D.forum = Object.assign({ pseudo: '', accepte: false, masques: [] }, D.forum || {}); return D.forum; }
function forumDemarrer() {
  if (F.pret) return F.pret;
  const fb = window.TagadaFirebase;
  if (!fb) return Promise.reject(new Error('module'));
  F.pret = new Promise((ok, ko) => {
    try {
      const app = fb.initializeApp(FIREBASE);
      F.auth = fb.initializeAuth(app, { persistence: [fb.indexedDBLocalPersistence, fb.browserLocalPersistence] });
      F.db = fb.initializeFirestore(app, { experimentalAutoDetectLongPolling: true });
      let fini = false;
      fb.onAuthStateChanged(F.auth, u => {
        if (u) { F.uid = u.uid; if (!fini) { fini = true; ok(); } }
        else fb.signInAnonymously(F.auth).catch(e => { if (!fini) { fini = true; F.pret = null; ko(e); } });
      });
    } catch (e) { F.pret = null; ko(e); }
  });
  return F.pret;
}
function heureMsg(m) {
  if (!m.cree) return 'à l\'instant';
  const d = m.cree.toDate ? m.cree.toDate() : new Date(m.cree);
  const auj = new Date(); const memeJour = d.toDateString() === auj.toDateString();
  return (memeJour ? '' : d.toLocaleDateString('fr-BE', { day: 'numeric', month: 'short' }) + ' · ') + d.toLocaleTimeString('fr-BE', { hour: '2-digit', minute: '2-digit' });
}
function rendreForum() {
  const fo = forumD(), el = $('#ecran-forum');
  el.innerHTML = `<div class="entete bandeau" style="flex:none;--photo:url(img/entete-forum.jpg)"><div class="titre" style="font-weight:800;font-size:22px;color:var(--or)">Forum des cavaliers</div>
    <div class="sur" id="fo-etat">En direct · entre cavaliers</div>
    <div id="fo-modzone"></div></div>
    <div id="fo-corps" style="flex:1;overflow-y:auto;padding:12px 16px"></div>
    <div id="fo-bas" style="flex:none"></div>`;
  /* Le bouton Modération n'apparaît qu'une fois la connexion faite (on sait alors si tu es l'administrateur). */
  forumDemarrer().then(() => {
    const z = $('#fo-modzone'); if (!z || !estAdmin() || $('#fo-mod')) return;
    z.innerHTML = '<button class="btn contour" id="fo-mod" style="width:auto;height:36px;font-size:13px;margin-top:8px;background:#fff">🛡️ Modération</button>';
    $('#fo-mod').onclick = fenetreModeration;
  }).catch(() => {});
  if (!fo.pseudo || !fo.accepte) { forumAccueil(); return; }
  forumSalon();
}
function forumAccueil() {
  const fo = forumD();
  $('#fo-corps').innerHTML = `<div style="display:flex;flex-direction:column;gap:12px">
    <p style="margin:0">Discute en direct avec les autres cavaliers qui utilisent Tagada : balades, chemins, soins, bons conseils.</p>
    <label class="champ">Ton pseudo (2 à 24 lettres)<input id="fo-pseudo" maxlength="24" value="${esc(fo.pseudo)}" placeholder="ex. Cavalier de Cerfontaine" autocomplete="off"></label>
    <div class="carte-blanche" style="font-size:14px;display:flex;flex-direction:column;gap:6px">
      <b>Les règles du forum</b>
      <span>• Respecte les autres : pas d'insultes ni de moqueries.</span>
      <span>• Pas de publicité ni d'arnaque.</span>
      <span>• Ne donne pas ton adresse, ton téléphone ni ceux d'autres personnes.</span>
      <span>• Les messages sont publics : tout le monde peut les lire.</span>
      <span>• Un message qui ne respecte pas les règles peut être signalé et effacé.</span>
    </div>
    <div class="petit">Ton pseudo et tes messages sont enregistrés sur un serveur Google Firebase en Belgique. Aucun nom réel ni numéro n'est demandé. Tu peux effacer tes propres messages à tout moment.</div>
    <label style="display:flex;gap:10px;align-items:center;font-size:15px"><input type="checkbox" id="fo-ok" ${fo.accepte ? 'checked' : ''} style="width:24px;height:24px;accent-color:var(--cuir);flex:none">J'ai lu et j'accepte les règles</label>
    <button class="btn cuir" id="fo-entrer">Entrer dans le forum</button></div>`;
  $('#fo-entrer').onclick = () => {
    const p = $('#fo-pseudo').value.replace(/\s+/g, ' ').trim();
    if (pseudoReserve(p)) return;
    if (p.length < 2 || p.length > 24) { toast('Choisis un pseudo de 2 à 24 lettres.'); return; }
    if (!$('#fo-ok').checked) { toast('Coche la case pour accepter les règles.'); return; }
    fo.pseudo = p; fo.accepte = true; sauver(); rendreForum();
  };
}
function forumSalon() {
  const fo = forumD();
  $('#fo-bas').innerHTML = `<div id="fo-apercu" hidden></div><div style="display:flex;gap:8px;align-items:flex-end;padding:8px 12px;border-top:1px solid var(--ligne);background:#fff">
    <button id="fo-photo" aria-label="Prendre une photo" style="flex:none;width:44px;height:44px;border:2px solid #d9a732;border-radius:12px;background:#fff;font-size:20px">📷</button>
    <button id="fo-galerie" aria-label="Choisir une photo de la galerie" style="flex:none;width:44px;height:44px;border:2px solid #d9a732;border-radius:12px;background:#fff;font-size:20px">🖼️</button>
    <textarea id="fo-texte" maxlength="500" rows="1" placeholder="Message…" style="flex:1;min-width:0;box-sizing:border-box;height:44px;min-height:44px;max-height:120px;resize:none;border:1px solid #d9cbbb;border-radius:12px;padding:11px 12px;font:inherit;font-size:16px;line-height:20px;overflow-y:hidden"></textarea>
    <button class="btn laiton" id="fo-envoyer" style="width:auto;height:44px">Envoyer</button></div>
    `;
  const ta = $('#fo-texte');
  ta.oninput = () => { ta.style.height = '44px'; const h = Math.min(120, Math.max(44, ta.scrollHeight + 2)); ta.style.height = h + 'px'; ta.style.overflowY = h >= 120 ? 'auto' : 'hidden'; };
  $('#fo-envoyer').onclick = forumEnvoyer;
  $('#fo-photo').onclick = () => forumChoisirPhoto(true);
  $('#fo-galerie').onclick = () => forumChoisirPhoto(false);
  F.photo = '';
  forumListe();
  if (!navigator.onLine) { forumEtat('Pas de connexion internet'); }
  forumEcouter();
  forumDemarrer().then(() => { surveillerBlocage(); purgerVieillesPhotos(); annivVerifier(); }).catch(() => {});
}
function forumEcouter() {
  forumDemarrer().then(() => {
    if (ecranActif !== 'forum' || F.ecoute || document.hidden) return;
    const fb = window.TagadaFirebase;
    const q = fb.query(fb.collection(F.db, 'messages'), fb.orderBy('cree', 'desc'), fb.limit(F.limite));
    forumEtat('Connexion…');
    F.ecoute = fb.onSnapshot(q, snap => {
      F.plein = snap.docs.length >= F.limite;
      const limiteDate = Date.now() - 30 * 24 * 3600 * 1000;   /* le forum n'affiche que le dernier mois */
      F.messages = snap.docs.map(d => Object.assign({ id: d.id }, d.data({ serverTimestamps: 'estimate' })))
        .filter(m => !m.cree || !m.cree.toMillis || m.cree.toMillis() >= limiteDate).reverse();
      forumEtat(snap.metadata.fromCache && !navigator.onLine ? 'Hors ligne · derniers messages connus' : 'En direct · ' + F.messages.length + ' message' + (F.messages.length > 1 ? 's' : ''));
      forumListe();
      /* Messages lus : Crinière ne les annoncera pas en notification. */
      try { const m = F.messages[F.messages.length - 1]; if (natif && natif.messagesVus && m && m.cree && m.cree.toMillis) natif.messagesVus(m.cree.toMillis()); } catch (e) {}
    }, () => forumEtat('Connexion impossible pour l\'instant'));
  }).catch(() => forumEtat(navigator.onLine ? 'Connexion au forum impossible' : 'Pas de connexion internet'));
}
function forumEtat(t) { const e = $('#fo-etat'); if (e) e.textContent = t; }
function forumListe() {
  const corps = $('#fo-corps'); if (!corps || !$('#fo-texte')) return;
  const fo = forumD();
  const bas = corps.scrollHeight - corps.scrollTop - corps.clientHeight < 80;
  const vis = F.messages.filter(m => !fo.masques.includes(m.id));
  const plus = F.plein && F.limite < 300 ? '<div style="text-align:center;margin-bottom:10px"><button id="fo-plus" class="puce" style="border:0">Voir les messages plus anciens</button></div>' : '';
  corps.innerHTML = vis.length ? plus + vis.map(m => {
    const moi = m.uid === F.uid;
    if (m.auto === 'anniv') return bulleAnniv(m, moi);
    return `<div style="display:flex;flex-direction:column;align-items:${moi ? 'flex-end' : 'flex-start'};margin-bottom:10px">
      <div class="petit" style="margin:0 6px 2px"><b style="color:var(--cuir)">${esc(m.pseudo)}</b> · ${heureMsg(m)}</div>
      <div style="max-width:85%;padding:9px 12px;border-radius:14px;white-space:pre-wrap;overflow-wrap:anywhere;font-size:15px;${moi ? 'background:var(--cuir);color:#fff;border-bottom-right-radius:4px' : 'background:var(--sable);border-bottom-left-radius:4px'}">${m.photo ? `<img src="${m.photo}" alt="Photo de ${esc(m.pseudo)}" data-fophoto="${esc(m.id)}" style="display:block;width:220px;max-width:100%;max-height:260px;object-fit:cover;border-radius:10px;margin:-3px -6px ${m.texte !== '📷 Photo' ? '6px' : '-3px'};cursor:pointer">` : ''}${m.photo && m.texte === '📷 Photo' ? '' : esc(m.texte)}</div>
      <div style="display:flex;gap:4px">${moi ? `<button data-fo="eff" data-id="${esc(m.id)}" class="fo-act">Effacer</button>`
        : estAdmin() ? `<button data-fo="adm" data-id="${esc(m.id)}" class="fo-act" style="color:#b3261e">🗑 Effacer (admin)</button><button data-fo="blq" data-id="${esc(m.id)}" data-uid="${esc(m.uid || '')}" data-pseudo="${esc(m.pseudo || '')}" class="fo-act" style="color:#b3261e">🚫 Bloquer</button>`
        : `<button data-fo="sig" data-id="${esc(m.id)}" class="fo-act">Signaler</button>`}</div></div>`;
  }).join('') : `<div class="petit" style="text-align:center;margin-top:40px">${F.ecoute ? 'Aucun message pour l\'instant. Lance la discussion !' : 'Chargement des messages…'}</div>`;
  const bp = $('#fo-plus', corps); if (bp) bp.onclick = () => { F.limite += 30; const h = corps.scrollHeight; if (F.ecoute) { F.ecoute(); F.ecoute = null; } F.garder = h; forumEcouter(); };
  $$('[data-fophoto]', corps).forEach(im => im.onclick = () => { const m = F.messages.find(x => x.id === im.dataset.fophoto); if (m) voirPhotoForum(m); });
  $$('[data-fo]', corps).forEach(b => b.onclick = () => {
    const a = b.dataset.fo;
    if (a === 'eff') forumEffacer(b.dataset.id); else if (a === 'adm') forumEffacer(b.dataset.id, true);
    else if (a === 'blq') forumBloquer(b.dataset.uid, b.dataset.pseudo); else forumSignaler(b.dataset.id);
  });
  if (F.garder) { corps.scrollTop = corps.scrollHeight - F.garder; F.garder = 0; }
  else if (bas || !F.vu) { corps.scrollTop = corps.scrollHeight; F.vu = F.messages.length > 0; }
}
/* ---------- ANNIVERSAIRES DES CHEVAUX ----------
   Le jour de l'anniversaire, l'application du propriétaire publie un message signé « Tagada ».
   Seule l'application peut écrire sous ce nom (règles Firebase + pseudo réservé). */
function pseudoReserve(v) {
  if (/^\s*tagada\s*$/i.test(v || '')) { toast('« Tagada » est réservé à l\'application. Choisis un autre pseudo.'); return true; }
  return false;
}
function bulleAnniv(m, moi) {
  const r = /Joyeux anniversaire (.+?) ! (\d+) ans?/.exec(m.texte || '') || [];
  const nom = r[1] || 'notre ami', age = r[2] || '';
  const d = m.cree && m.cree.toDate ? m.cree.toDate() : new Date();
  const fete = d.toDateString() === new Date().toDateString();
  const confettis = fete ? ['#d9a732', '#d4537e', '#7f77dd', '#d9a732', '#1d9e75', '#d4537e', '#d9a732']
    .map((c, i) => `<span class="cf" style="left:${6 + i * 14}%;background:${c};animation-delay:${(i * 0.47) % 2.4}s"></span>`).join('') : '';
  const act = moi ? `<button data-fo="eff" data-id="${esc(m.id)}" class="fo-act">Effacer</button>`
    : estAdmin() ? `<button data-fo="adm" data-id="${esc(m.id)}" class="fo-act" style="color:#b3261e">🗑 Effacer (admin)</button>` : '';
  return `<div style="display:flex;flex-direction:column;align-items:center;margin:4px 0 14px">
    <div class="bulle-anniv">${confettis}
      <div class="ba-tete"><span class="ba-avatar">🎉</span><span class="bonbon ba-nom">Tagada</span></div>
      ${m.photo ? `<img src="${m.photo}" alt="Photo de ${esc(nom)}" data-fophoto="${esc(m.id)}" class="ba-photo">` : '<div class="ba-photo ba-vide">🐴</div>'}
      <div class="bonbon ba-voeu">🎂 Joyeux anniversaire ${esc(nom)}&nbsp;!</div>
      ${age ? `<div class="bonbon ba-age">${esc(age)} an${age === '1' ? '' : 's'}</div><div class="ba-auj">${fete ? 'aujourd\'hui' : heureMsg(m).split(' · ')[0]}</div>` : ''}
    </div>
    ${act ? `<div style="display:flex;gap:4px">${act}</div>` : ''}</div>`;
}
function photoAnniv(src) {
  return new Promise(ok => {
    if (!src) { ok(''); return; }
    const img = new Image();
    img.onload = () => {
      try {
        const k = Math.min(1, 480 / Math.max(img.width, img.height)), c = document.createElement('canvas');
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        const d = c.toDataURL('image/jpeg', 0.72); ok(d.length <= 380000 ? d : '');
      } catch (e) { ok(''); }
    };
    img.onerror = () => ok(''); img.src = src;
  });
}
function annivVerifier() {
  const fo = forumD(); if (!fo.pseudo || !fo.accepte) return;   // seulement pour ceux qui ont rejoint le forum
  const auj = new Date(), an = auj.getFullYear(), md = String(auj.getMonth() + 1).padStart(2, '0') + '-' + String(auj.getDate()).padStart(2, '0');
  D.anniv = D.anniv || {};
  const fetes = [paquetActif()].concat(D.autres || []).map(pk => pk && pk.cheval).filter(c => {
    if (!c || !c.nom || !/^\d{4}-\d{2}-\d{2}$/.test(c.naissance || '')) return false;
    const naiss = +c.naissance.slice(0, 4);
    return c.naissance.slice(5) === md && naiss < an && D.anniv[c.nom + '|' + c.naissance] !== an;
  });
  if (!fetes.length || F.annivEnCours) return;
  F.annivEnCours = true;
  forumDemarrer().then(() => {
    if (F.bloque) return;
    const fb = window.TagadaFirebase;
    return fetes.reduce((suite, c) => suite.then(() => photoAnniv(c.photo).then(photo => {
      const age = an - +c.naissance.slice(0, 4), nom = c.nom.replace(/\s+/g, ' ').trim().slice(0, 40);
      const doc = { pseudo: 'Tagada', texte: `🎂 Joyeux anniversaire ${nom} ! ${age} an${age > 1 ? 's' : ''} aujourd'hui !`, uid: F.uid, cree: fb.serverTimestamp(), auto: 'anniv' };
      if (photo) doc.photo = photo;
      return fb.addDoc(fb.collection(F.db, 'messages'), doc).then(() => { D.anniv[c.nom + '|' + c.naissance] = an; sauver(); });
    })), Promise.resolve()).catch(e => { if (estAdmin()) toast('🎂 Vœux non envoyés : ' + ((e && (e.code || e.message)) || 'erreur')); });
  }).catch(() => {}).then(() => { F.annivEnCours = false; });
}
function forumEnvoyer() {
  const fo = forumD(), ta = $('#fo-texte'), photo = F.photo || '';
  let texte = ta.value.trim();
  if (!texte && !photo) return;
  if (!texte) texte = '📷 Photo';
  if (texte.length > 500) { toast('Message trop long (500 caractères au maximum).'); return; }
  if (Date.now() - F.dernierEnvoi < 5000) { toast('Attends quelques secondes avant le message suivant.'); return; }
  if (!F.uid) { toast(navigator.onLine ? 'Connexion au forum en cours, réessaie.' : 'Pas de connexion internet.'); return; }
  if (F.bloque) { toast('L\'administrateur t\'a bloqué : tu ne peux plus écrire.'); return; }
  const fb = window.TagadaFirebase;
  F.dernierEnvoi = Date.now(); ta.value = ''; ta.style.height = '44px';
  const doc = { pseudo: fo.pseudo, texte, uid: F.uid, cree: fb.serverTimestamp() };
  if (photo) { doc.photo = photo; F.photo = ''; forumApercu(); toast('Envoi de la photo…'); }
  fb.addDoc(fb.collection(F.db, 'messages'), doc)
    .catch(() => { ta.value = texte === '📷 Photo' ? '' : texte; if (photo) { F.photo = photo; forumApercu(); } toast('Le message n\'a pas pu être envoyé.'); });
}
/* ---------- PHOTOS DU FORUM ----------
   Réduite (1 000 px, ~150 Ko) et rangée avec le message : reste dans la partie gratuite de Firebase.
   Les photos de plus d'un mois sont effacées automatiquement (par l'application de l'administrateur). */
function forumChoisirPhoto(camera) {
  if (F.bloque) { toast('L\'administrateur t\'a bloqué : tu ne peux plus écrire.'); return; }
  const champ = document.createElement('input'); champ.type = 'file'; champ.accept = 'image/*';
  if (camera) champ.setAttribute('capture', 'environment');   // 📷 ouvre directement l'appareil photo ; 🖼️ ouvre la galerie
  champ.onchange = () => {
    const f = champ.files[0]; if (!f) return;
    const img = new Image(), url = URL.createObjectURL(f);
    img.onload = () => {
      let q = 0.72, k = Math.min(1, 1000 / Math.max(img.width, img.height)), data = '';
      for (let essai = 0; essai < 4; essai++) {
        const cv = document.createElement('canvas'); cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
        cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height); data = cv.toDataURL('image/jpeg', q);
        if (data.length <= 380000) break; q -= 0.1; k *= 0.85;
      }
      URL.revokeObjectURL(url);
      if (data.length > 380000) { toast('Photo trop lourde, essaie-en une autre.'); return; }
      F.photo = data; forumApercu();
    };
    img.onerror = () => toast('Impossible de lire cette photo.');
    img.src = url;
  };
  champ.click();
}
function forumApercu() {
  const a = $('#fo-apercu'); if (!a) return;
  if (!F.photo) { a.hidden = true; a.innerHTML = ''; return; }
  a.hidden = false;
  a.innerHTML = `<div style="display:flex;gap:10px;align-items:center;padding:8px 12px;background:#fff;border-top:1px solid var(--ligne)">
    <img src="${F.photo}" alt="" style="width:64px;height:64px;object-fit:cover;border-radius:10px;border:2px solid #d9a732">
    <span class="petit" style="flex:1">Photo prête. Ajoute un mot si tu veux, puis <b>Envoyer</b>.<br>Elle sera visible par tous les cavaliers.</span>
    <button id="fo-photo-x" aria-label="Retirer la photo" style="border:0;background:none;font-size:22px;color:var(--doux)">✕</button></div>`;
  $('#fo-photo-x').onclick = () => { F.photo = ''; forumApercu(); };
}
function voirPhotoForum(m) {
  fenetre(`<div class="petit"><b style="color:var(--cuir)">${esc(m.pseudo)}</b> · ${heureMsg(m)}</div>
    <img src="${m.photo}" alt="" style="width:100%;border-radius:12px">
    ${m.texte && m.texte !== '📷 Photo' ? `<p style="margin:0;white-space:pre-wrap">${esc(m.texte)}</p>` : ''}
    <button class="btn laiton" id="ph-enr">📥 Enregistrer dans mon téléphone</button>
    <button class="btn contour" id="ph-ok">Fermer</button>`, b => {
    $('#ph-ok', b).onclick = fermer;
    $('#ph-enr', b).onclick = () => {
      const nom = 'tagada-' + (m.pseudo || 'photo').replace(/[^a-z0-9]+/gi, '-').toLowerCase() + '-' + Date.now() + '.jpg';
      try { if (natif && natif.enregistrerPhoto) { toast(natif.enregistrerPhoto(nom, m.photo.split(',')[1]) ? 'Photo enregistrée dans ta galerie (dossier Tagada)' : 'Impossible d\'enregistrer la photo.'); return; } } catch (e) {}
      if (natif) { toast('Mets à jour l\'application Tagada pour enregistrer les photos.'); return; }
      const a = document.createElement('a'); a.href = m.photo; a.download = nom; document.body.appendChild(a); a.click(); a.remove(); toast('Photo téléchargée');
    };
  });
}
/* L'application de l'administrateur fait le ménage : photos de plus de 31 jours effacées. */
function purgerVieillesPhotos() {
  if (!estAdmin() || F.purge) return; F.purge = true;
  const fb = window.TagadaFirebase, limite = Date.now() - 31 * 24 * 3600 * 1000;
  fb.getDocs(fb.query(fb.collection(F.db, 'messages'), fb.orderBy('cree', 'asc'), fb.limit(60))).then(snap => {
    snap.docs.forEach(d => { const m = d.data(); if (m.photo && m.cree && m.cree.toMillis && m.cree.toMillis() < limite) fb.deleteDoc(d.ref).catch(() => {}); });
  }).catch(() => {});
}
function forumEffacer(mid, admin, ensuite) {
  confirmer(admin ? 'Effacer ce message pour tous les cavaliers ? (administrateur)' : 'Effacer ton message pour tout le monde ?', () => {
    const fb = window.TagadaFirebase;
    fb.deleteDoc(fb.doc(F.db, 'messages', mid)).then(() => { toast('Message effacé.'); if (ensuite) ensuite(); }).catch(() => toast('Impossible d\'effacer pour l\'instant.'));
  }, 'Effacer');
}
/* ---------- Modération (administrateur) ---------- */
function forumBloquer(uid, pseudo) {
  if (!uid) { toast('Ce cavalier ne peut pas être identifié.'); return; }
  confirmer(`Bloquer « ${pseudo || 'ce cavalier'} » ? Il pourra encore lire le forum, mais plus écrire. Tu pourras le débloquer dans « Modération ».`, () => {
    const fb = window.TagadaFirebase;
    fb.setDoc(fb.doc(F.db, 'bloques', uid), { pseudo: pseudo || '', par: F.uid, cree: fb.serverTimestamp() })
      .then(() => toast(pseudo + ' est bloqué.')).catch(() => toast('Impossible de bloquer pour l\'instant.'));
  }, 'Bloquer');
}
function fenetreModeration() {
  const fb = window.TagadaFirebase;
  fenetre(`<h2>🛡️ Modération</h2><div id="mod-contenu" class="petit">Chargement…</div><button class="btn contour" id="mod-ok">Fermer</button>`, b => {
    $('#mod-ok', b).onclick = fermer;
    Promise.all([
      fb.getDocs(fb.query(fb.collection(F.db, 'signalements'), fb.orderBy('cree', 'desc'), fb.limit(40))),
      fb.getDocs(fb.query(fb.collection(F.db, 'bloques'), fb.limit(100)))
    ]).then(([sg, bq]) => {
      const sig = sg.docs.map(d => Object.assign({ id: d.id }, d.data())), blq = bq.docs.map(d => Object.assign({ id: d.id }, d.data()));
      const texteDe = mid => { const m = F.messages.find(x => x.id === mid); return m ? `<b>${esc(m.pseudo)}</b> : « ${esc(m.texte.slice(0, 140))}${m.texte.length > 140 ? '…' : ''} »` : '<i>message déjà effacé ou trop ancien</i>'; };
      $('#mod-contenu', b).innerHTML = `<b style="font-size:16px;color:var(--cuir)">⚠️ Messages signalés (${sig.length})</b>
        ${sig.length ? sig.map(x => { const parc = String(x.message || '').startsWith('parcours:'); const mid = parc ? '' : x.message;
          return `<div class="carte-blanche cadre-or" style="margin:8px 0;display:flex;flex-direction:column;gap:6px;font-size:14px">
            <div>${parc ? '🗺️ Un parcours partagé a été signalé (onglet Itinéraires des membres).' : texteDe(mid)}</div>
            <div class="rang r2">${!parc && F.messages.find(m => m.id === mid) ? `<button class="btn rouge" data-modeff="${esc(mid)}" data-sig="${esc(x.id)}" style="height:40px;font-size:14px">🗑 Effacer</button>` : '<span></span>'}
            <button class="btn contour" data-modign="${esc(x.id)}" style="height:40px;font-size:14px">Ignorer</button></div></div>`; }).join('') : '<p>Aucun signalement 👍</p>'}
        <b style="font-size:16px;color:var(--cuir);display:block;margin-top:12px">🚫 Cavaliers bloqués (${blq.length})</b>
        ${blq.length ? blq.map(x => `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin:6px 0"><span>${esc(x.pseudo || 'sans pseudo')}</span><button class="btn contour" data-debl="${esc(x.id)}" style="width:auto;height:36px;font-size:13px">Débloquer</button></div>`).join('') : '<p>Personne n\'est bloqué.</p>'}`;
      const ignorer = sid => fb.deleteDoc(fb.doc(F.db, 'signalements', sid));
      $$('[data-modign]', b).forEach(x => x.onclick = () => ignorer(x.dataset.modign).then(() => { toast('Signalement retiré'); fenetreModeration(); }).catch(() => toast('Impossible pour l\'instant.')));
      $$('[data-modeff]', b).forEach(x => x.onclick = () => fb.deleteDoc(fb.doc(F.db, 'messages', x.dataset.modeff)).then(() => ignorer(x.dataset.sig)).then(() => { toast('Message effacé pour tout le monde'); fenetreModeration(); }).catch(() => toast('Impossible pour l\'instant.')));
      $$('[data-debl]', b).forEach(x => x.onclick = () => fb.deleteDoc(fb.doc(F.db, 'bloques', x.dataset.debl)).then(() => { toast('Cavalier débloqué'); fenetreModeration(); }).catch(() => toast('Impossible pour l\'instant.')));
    }).catch(() => { $('#mod-contenu', b).textContent = 'Impossible de charger la modération. Vérifie la connexion, ou les règles Firebase.'; });
  });
}
/* Un cavalier bloqué ne peut plus écrire (les règles Firebase l'empêchent aussi). */
function surveillerBlocage() {
  if (F.blocEcoute || !F.uid) return;
  const fb = window.TagadaFirebase;
  F.blocEcoute = fb.onSnapshot(fb.doc(F.db, 'bloques', F.uid), d => {
    F.bloque = d.exists();
    const ta = $('#fo-texte'), be = $('#fo-envoyer'); if (!ta) return;
    ta.disabled = be.disabled = F.bloque;
    ta.placeholder = F.bloque ? 'L\'administrateur t\'a bloqué : tu peux lire, mais plus écrire.' : 'Message…';
  }, () => {});
}
function forumSignaler(mid) {
  confirmer('Signaler ce message ? Il sera caché sur ton téléphone et vérifié par l\'administrateur.', () => {
    const fo = forumD(), fb = window.TagadaFirebase;
    fo.masques.push(mid); if (fo.masques.length > 300) fo.masques = fo.masques.slice(-300); sauver(); forumListe();
    fb.addDoc(fb.collection(F.db, 'signalements'), { message: mid, uid: F.uid, cree: fb.serverTimestamp() })
      .then(() => toast('Merci, le message est signalé.')).catch(() => toast('Message caché. Le signalement n\'a pas pu être envoyé.'));
  }, 'Signaler');
}
function forumArreter() { if (F.ecoute) { F.ecoute(); F.ecoute = null; } F.vu = false; F.limite = 30; }
/* Économie : on coupe le direct quand Tagada passe en arrière-plan, on le relance au retour. */
document.addEventListener('visibilitychange', () => {
  if (ecranActif !== 'forum') return;
  if (document.hidden) { if (F.ecoute) { F.ecoute(); F.ecoute = null; } }
  else if (!F.ecoute && $('#fo-texte')) forumEcouter();
});


/* ---------- PARCOURS PARTAGÉS entre tous les cavaliers (Firebase) ---------- */
const PC = { liste: null, charge: false, erreur: '', ici: null };
function rognerDepart(tr, m = 200) {
  const total = longueur(tr); if (total < 1000 || tr.length < 6) return tr.slice();
  let d = 0, a = 0; while (a < tr.length - 1 && d < m) { d += distanceGPS(tr[a], tr[a + 1]); a++; }
  let e = 0, z = tr.length - 1; while (z > a && e < m) { e += distanceGPS(tr[z - 1], tr[z]); z--; }
  return z - a >= 2 ? tr.slice(a, z + 1) : tr.slice();
}
function coder(tr) { return tr.map(p => p[0].toFixed(5) + ',' + p[1].toFixed(5)).join(';'); }
function decoder(t) { return String(t || '').split(';').map(x => x.split(',').map(Number)).filter(p => p.length === 2 && isFinite(p[0]) && isFinite(p[1])); }
function demanderPseudo(ensuite) {
  fenetre(`<h2>Ton pseudo</h2><p style="margin:0 0 8px">Il sera affiché avec tes parcours partagés et dans le forum.</p>
    <label class="champ">Pseudo (2 à 24 lettres)<input id="ps-v" maxlength="24" value="${esc(forumD().pseudo || '')}" placeholder="ex. Cavalier de Cerfontaine"></label>
    <div class="rang r2" style="margin-top:10px"><button class="btn contour" id="ps-non">Annuler</button><button class="btn laiton" id="ps-oui">Valider</button></div>`, b => {
    $('#ps-non', b).onclick = fermer;
    $('#ps-oui', b).onclick = () => { const v = $('#ps-v', b).value.replace(/\s+/g, ' ').trim(); if (pseudoReserve(v)) return; if (v.length < 2) { toast('Choisis un pseudo de 2 lettres au moins.'); return; } forumD().pseudo = v; sauver(); fermer(); ensuite(); };
  });
}
function publierParcours(it) {
  const fo = forumD(); if (!fo.pseudo) { demanderPseudo(() => publierParcours(it)); return; }
  const tr = simplifier(rognerDepart(it.trace), 12).slice(0, 2500);
  if (tr.length < 2) { toast('Parcours trop court pour être partagé.'); return; }
  let la = 0, lo = 0; tr.forEach(p => { la += p[0]; lo += p[1]; });
  forumDemarrer().then(() => {
    const fb = window.TagadaFirebase;
    return fb.addDoc(fb.collection(F.db, 'parcours'), { nom: (it.nom || 'Parcours').slice(0, 60), note: (it.note || '').slice(0, 200), auteur: fo.pseudo, uid: F.uid, cree: fb.serverTimestamp(), distance: Math.round(longueur(tr)), lat: +(la / tr.length).toFixed(4), lon: +(lo / tr.length).toFixed(4), pts: coder(tr) });
  }).then(ref => { it.publie = ref.id; sauver(); PC.liste = null; toast('Parcours enregistré et partagé avec tous les cavaliers'); if (ecranActif === 'parcours') rendreParcours(); })
    .catch(() => { sauver(); toast(navigator.onLine ? 'Enregistré. Le partage a échoué : réessaie depuis « ⋯ ».' : 'Enregistré. Pas de réseau : partage-le plus tard depuis « ⋯ ».'); if (ecranActif === 'parcours') rendreParcours(); });
}
function retirerParcours(docId, ensuite) {
  confirmer('Retirer ce parcours du partage ? Les cavaliers qui l\'ont déjà ajouté le gardent.', () => {
    forumDemarrer().then(() => { const fb = window.TagadaFirebase; return fb.deleteDoc(fb.doc(F.db, 'parcours', docId)); })
      .then(() => { PC.liste = null; toast('Parcours retiré du partage.'); ensuite && ensuite(); })
      .catch(() => toast('Impossible pour l\'instant. Vérifie ta connexion.'));
  }, 'Retirer');
}
function chargerCommunaute(force) {
  if (PC.charge || (PC.liste && !force)) return;
  PC.charge = true; PC.erreur = '';
  try { navigator.geolocation.getCurrentPosition(p => { PC.ici = [p.coords.latitude, p.coords.longitude]; if (ecranActif === 'parcours' && P.onglet === 'tous') rendreCommunaute(); }, () => {}, { enableHighAccuracy: false, maximumAge: 600000, timeout: 15000 }); } catch (e) {}
  forumDemarrer().then(() => {
    const fb = window.TagadaFirebase;
    return fb.getDocs(fb.query(fb.collection(F.db, 'parcours'), fb.orderBy('cree', 'desc'), fb.limit(100)));
  }).then(snap => { PC.liste = snap.docs.map(d => Object.assign({ id: d.id }, d.data({ serverTimestamps: 'estimate' }))); })
    .catch(() => { PC.erreur = navigator.onLine ? 'Impossible de charger les parcours pour l\'instant.' : 'Pas de connexion internet. Tes parcours déjà ajoutés restent dans « Mes parcours ».'; })
    .then(() => { PC.charge = false; majCoucheMembres(); if (ecranActif === 'parcours' && P.onglet === 'tous') rendreCommunaute(); });
}
function rendreCommunaute() {
  const el = $('#ecran-parcours'), fo = forumD();
  chargerCommunaute();
  let liste = (PC.liste || []).filter(x => !fo.masques.includes('p:' + x.id));
  if (ici()) liste = liste.map(x => Object.assign({ loin: distanceGPS(ici(), [x.lat, x.lon]) }, x));
  liste = trierParcours(liste, x => 'm:' + x.id, x => isFinite(x.lat) ? [x.lat, x.lon] : null);
  const deja = idd => D.itineraires.find(x => x.source === idd || x.publie === idd);
  el.innerHTML = `${ongletsParcours('tous')}
    <div class="section" style="display:flex;flex-direction:column;gap:12px">
      <div class="petit">En Wallonie, à cheval : chemins et routes oui, sentiers de moins d'1 m non. Respecte les panneaux rouges de chasse.</div>
      ${PC.erreur ? `<div class="alerte">${esc(PC.erreur)}</div>` : ''}
      ${!PC.liste && !PC.erreur ? '<p class="petit" style="text-align:center;margin:30px 0">Chargement des parcours…</p>' : ''}
      ${PC.liste && !liste.length ? '<p style="margin:0">Aucun itinéraire partagé par les membres pour l\'instant. Enregistre ta prochaine balade : elle sera la première !</p>' : ''}
      ${liste.length > 1 ? barreFiltres() : ''}
      ${liste.map(x => { const a = deja(x.id), moi = x.uid === F.uid; return `<div class="carte-blanche" ${attrsParcours('m:' + x.id, x.nom, x.distance, isFinite(x.lat) ? [x.lat, x.lon] : null)} style="display:flex;flex-direction:column;gap:8px">
        <div><div style="display:flex;gap:8px;align-items:flex-start"><div class="titre" style="font-weight:800;font-size:18px;flex:1;min-width:0">${esc(x.nom)}</div>${etoile('m:' + x.id)}</div>
        <div class="petit">Itinéraire de ${moi ? 'toi' : esc(x.auteur || 'un membre')} · ${km(x.distance)} km${x.loin != null ? ' · à ' + km(x.loin) + ' km de toi' : ''}</div>
        ${x.note ? `<div style="font-size:14px;color:#4f3b2d;margin-top:4px">${esc(x.note)}</div>` : ''}${ligneAvis(x.id)}</div>
        <div class="rang" style="grid-template-columns:1fr 52px">
          ${a ? `<button class="btn foret" data-csuivre="${esc(x.id)}" style="height:44px;font-size:15px">Suivre</button>` : `<button class="btn laiton" data-cajout="${esc(x.id)}" style="height:44px;font-size:15px">Ajouter à mes parcours</button>`}
          <button class="btn contour" data-cplus="${esc(x.id)}" style="height:44px;font-size:18px;padding:0" aria-label="Plus d'options">⋯</button></div>
        <button class="btn contour" data-avis="${esc(x.id)}" data-avisnom="${esc(x.nom)}" style="height:40px;font-size:14px">💬 Donner un avis sur l'état du chemin</button>
      </div>`; }).join('')}
      ${PC.liste ? '<button class="btn contour" id="c-maj">Actualiser la liste</button>' : ''}
    </div>`;
  lierOnglets(el);
  lierAvis(el, rendreCommunaute);
  lierFiltres(el, rendreCommunaute);
  const t = idd => (PC.liste || []).find(x => x.id === idd);
  const cm = $('#c-maj'); if (cm) cm.onclick = () => { PC.liste = null; chargerCommunaute(true); rendreCommunaute(); };
  $$('[data-cajout]', el).forEach(b => b.onclick = () => {
    const x = t(b.dataset.cajout), tr = decoder(x.pts); if (tr.length < 2) { toast('Ce parcours est illisible.'); return; }
    D.itineraires.push({ id: id(), nom: x.nom, note: x.note || '', date: aujourdHui(), distance: Math.round(longueur(tr)), trace: tr, recu: true, auteur: x.auteur, source: x.id });
    sauver(); toast('Ajouté à « Mes parcours ». Il marche aussi sans réseau.'); rendreCommunaute();
  });
  $$('[data-csuivre]', el).forEach(b => b.onclick = () => suivreParcours(deja(b.dataset.csuivre)));
  $$('[data-cplus]', el).forEach(b => b.onclick = () => {
    const x = t(b.dataset.cplus), moi = x.uid === F.uid;
    fenetre(`<h2>${esc(x.nom)}</h2><p class="petit" style="margin:0 0 10px">Partagé par ${esc(x.auteur)}</p>
      ${estAdmin() ? '<button class="btn rouge" id="c-ret">Supprimer pour tout le monde (administrateur)</button>' : ''}${moi ? '' : '<button class="btn contour" id="c-sig" style="margin-top:10px">Signaler ce parcours</button>'}
      <button class="btn contour" id="c-fer" style="margin-top:10px">Fermer</button>`, f => {
      $('#c-fer', f).onclick = fermer;
      const r = $('#c-ret', f); if (r) r.onclick = () => { fermer(); retirerParcours(x.id, () => { const m = D.itineraires.find(i => i.publie === x.id); if (m) { delete m.publie; sauver(); } rendreCommunaute(); }); };
      const sg = $('#c-sig', f); if (sg) sg.onclick = () => { fermer(); confirmer('Signaler ce parcours (chemin interdit, propriété privée, contenu déplacé) ? Il sera caché sur ton téléphone.', () => {
        const fo = forumD(), fb = window.TagadaFirebase; fo.masques.push('p:' + x.id); sauver(); rendreCommunaute();
        fb.addDoc(fb.collection(F.db, 'signalements'), { message: 'parcours:' + x.id, uid: F.uid, cree: fb.serverTimestamp() }).then(() => toast('Merci, le parcours est signalé.')).catch(() => toast('Parcours caché.'));
      }, 'Signaler'); };
    });
  });
}

/* Couleurs sur la carte : pistes officielles en violet, itinéraires des membres en orange Tagada. */
const COULEUR_MEMBRES = '#e06a1f';
function majCoucheMembres() {
  if (!B.membres || !PC.liste) return;
  B.membres.clearLayers();
  const fo = forumD();
  PC.liste.filter(x => !fo.masques.includes('p:' + x.id)).forEach(x => {
    const tr = decoder(x.pts); if (tr.length < 2) return;
    L.polyline(tr, { color: COULEUR_MEMBRES, weight: 3.5, opacity: 0.75 })
      .bindPopup(`<strong>${esc(x.nom)}</strong><br>Itinéraire de ${esc(x.uid === F.uid ? 'toi' : (x.auteur || 'un membre'))} · ${km(x.distance)} km<br><span style="font-size:12px">Pour le suivre : onglet Parcours › Itinéraires des membres</span>`)
      .addTo(B.membres);
  });
}

/* ---------- COMPTE ET SAUVEGARDE EN LIGNE ----------
   Un compte (e-mail + mot de passe) garde toutes les données en ligne : rien n'est perdu si on efface
   le téléphone, et on les retrouve sur un autre appareil. Le compte garde le même identifiant. */
const CLOUD = { minuterie: null, enCours: false, derniere: 0 };
const compteActif = () => !!(F.auth && F.auth.currentUser && !F.auth.currentUser.isAnonymous);
function compteHTML() {
  const c = D.reglages.compte;
  if (c && c.email) {
    const quandMaj = D.reglages.cloudMaj ? ilYa(D.reglages.cloudMaj) : 'pas encore';
    return `<div class="carte-blanche" style="display:flex;flex-direction:column;gap:8px">
      <div><b>☁️ Sauvegarde en ligne : activée</b><br><span class="petit">Compte : ${esc(c.email)} · dernière sauvegarde : ${quandMaj}</span></div>
      <div class="rang r2"><button class="btn laiton" id="cp-sauve" style="height:44px;font-size:14px">Sauvegarder maintenant</button><button class="btn contour" id="cp-deco" style="height:44px;font-size:14px">Se déconnecter</button></div></div>`;
  }
  return `<div class="carte-blanche" style="display:flex;flex-direction:column;gap:8px">
    <div><b>☁️ Sauvegarde en ligne</b><br><span class="petit">Crée un compte avec ton e-mail : tes chevaux, soins et balades seront sauvegardés automatiquement, et tu les retrouves même si tu changes de téléphone.</span></div>
    <div class="rang r2"><button class="btn foret" id="cp-creer" style="height:44px;font-size:14px">Créer mon compte</button><button class="btn contour" id="cp-connex" style="height:44px;font-size:14px">J'ai déjà un compte</button></div></div>`;
}
function lierCompte() {
  const b = id => document.getElementById(id);
  if (b('cp-creer')) b('cp-creer').onclick = () => formulaireCompte('creer');
  if (b('cp-connex')) b('cp-connex').onclick = () => formulaireCompte('connexion');
  if (b('cp-sauve')) b('cp-sauve').onclick = () => sauvegardeCloud(true);
  if (b('cp-deco')) b('cp-deco').onclick = () => confirmer('Se déconnecter ? Les données restent sur ce téléphone, mais ne seront plus sauvegardées en ligne.', () => {
    const fb = window.TagadaFirebase; delete D.reglages.compte; sauver();
    fb.signOut(F.auth).catch(() => {}).then(() => { toast('Déconnecté'); rafraichirCompte(); });
  }, 'Se déconnecter');
}
function rafraichirCompte() { const el = document.getElementById('c-compte'); if (el) { el.innerHTML = compteHTML(); lierCompte(); } }
function messageErreurCompte(e) {
  const c = (e && e.code) || '';
  if (c.includes('email-already-in-use') || c.includes('credential-already-in-use')) return 'Ce compte existe déjà : utilise « J\'ai déjà un compte ».';
  if (c.includes('invalid-email')) return 'Cette adresse e-mail n\'est pas valable.';
  if (c.includes('weak-password')) return 'Mot de passe trop court : au moins 6 caractères.';
  if (c.includes('invalid-credential') || c.includes('wrong-password') || c.includes('user-not-found')) return 'E-mail ou mot de passe incorrect.';
  if (c.includes('too-many-requests')) return 'Trop d\'essais : réessaie dans quelques minutes.';
  if (c.includes('operation-not-allowed')) return 'Les comptes ne sont pas encore activés dans Firebase.';
  if (c.includes('network')) return 'Pas de connexion internet.';
  return 'Ça n\'a pas marché. Réessaie dans un moment.';
}
function formulaireCompte(mode) {
  const creer = mode === 'creer';
  fenetre(`<h2>${creer ? 'Créer mon compte' : 'Me connecter'}</h2>
    <p class="petit" style="margin:0 0 8px">${creer ? 'Tes données actuelles seront sauvegardées en ligne sur ce compte.' : 'Tu retrouveras les données sauvegardées sur ce compte.'}</p>
    <label class="champ">E-mail<input id="cpt-mail" type="email" autocomplete="email" inputmode="email"></label>
    <label class="champ">Mot de passe${creer ? ' (6 caractères minimum)' : ''}<input id="cpt-mdp" type="password" autocomplete="${creer ? 'new-password' : 'current-password'}"></label>
    <p id="cpt-err" style="color:#a3231a;margin:6px 0 0;font-weight:600"></p>
    <div class="rang r2" style="margin-top:10px"><button class="btn contour" id="cpt-non">Annuler</button><button class="btn foret" id="cpt-oui">${creer ? 'Créer' : 'Se connecter'}</button></div>
    ${creer ? '' : '<button class="btn contour" id="cpt-oubli" style="margin-top:8px;font-size:14px">Mot de passe oublié</button>'}`, bx => {
    const err = t => { $('#cpt-err', bx).textContent = t; };
    $('#cpt-non', bx).onclick = fermer;
    const oubli = $('#cpt-oubli', bx);
    if (oubli) oubli.onclick = () => {
      const mail = $('#cpt-mail', bx).value.trim(); if (!mail) { err('Écris d\'abord ton e-mail.'); return; }
      forumDemarrer().then(() => window.TagadaFirebase.sendPasswordResetEmail(F.auth, mail))
        .then(() => err('Un e-mail pour changer ton mot de passe vient d\'être envoyé (regarde aussi les indésirables).'))
        .catch(e => err(messageErreurCompte(e)));
    };
    $('#cpt-oui', bx).onclick = () => {
      const mail = $('#cpt-mail', bx).value.trim(), mdp = $('#cpt-mdp', bx).value;
      if (!mail || !mdp) { err('Remplis l\'e-mail et le mot de passe.'); return; }
      err('Un instant…');
      const fb = window.TagadaFirebase;
      forumDemarrer().then(() => creer
        ? fb.linkWithCredential(F.auth.currentUser, fb.EmailAuthProvider.credential(mail, mdp))
        : fb.signInWithEmailAndPassword(F.auth, mail, mdp))
        .then(r => {
          F.uid = r.user.uid;
          fermer();
          if (creer) {
            D.reglages.compte = { email: mail }; sauver(); sauvegardeCloud(true);
            toast('Compte créé : tes données sont sauvegardées en ligne ✓');
            rafraichirCompte();
          } else {
            D.reglages.compte = { email: mail };
            recupererCloud();
          }
        }).catch(e => err(messageErreurCompte(e)));
    };
  });
}
function planifierCloud() {
  if (!D || !D.reglages || !D.reglages.compte || !compteActif()) return;
  clearTimeout(CLOUD.minuterie);
  CLOUD.minuterie = setTimeout(() => sauvegardeCloud(false), 8000);
}
function sauvegardeCloud(manuel) {
  if (!compteActif()) { if (manuel) toast('Connecte-toi d\'abord à ton compte.'); return Promise.resolve(); }
  if (CLOUD.enCours) return Promise.resolve();
  CLOUD.enCours = true;
  const fb = window.TagadaFirebase, uid = F.auth.currentUser.uid;
  const copie = JSON.parse(JSON.stringify(D)); delete copie.reglages.cloudMaj;
  const texte = JSON.stringify(copie), TAILLE = 700000, morceaux = [];
  for (let i = 0; i < texte.length; i += TAILLE) morceaux.push(texte.slice(i, i + TAILLE));
  const avant = D.reglages.cloudN || 0;
  const lot = fb.writeBatch(F.db);
  morceaux.forEach((t, i) => lot.set(fb.doc(F.db, 'sauvegardes', uid, 'morceaux', String(i)), { t }));
  for (let i = morceaux.length; i < avant; i++) lot.delete(fb.doc(F.db, 'sauvegardes', uid, 'morceaux', String(i)));
  lot.set(fb.doc(F.db, 'sauvegardes', uid), { n: morceaux.length, maj: fb.serverTimestamp(), v: 1 });
  return lot.commit().then(() => {
    D.reglages.cloudN = morceaux.length; D.reglages.cloudMaj = Date.now();
    try { localStorage.setItem(CLE, JSON.stringify(D)); } catch (e) {}
    if (manuel) toast('Sauvegardé en ligne ✓');
    rafraichirCompte();
  }).catch(() => { if (manuel) toast('Sauvegarde en ligne impossible pour l\'instant.'); })
    .then(() => { CLOUD.enCours = false; });
}
function recupererCloud() {
  const fb = window.TagadaFirebase, uid = F.auth.currentUser.uid;
  fb.getDoc(fb.doc(F.db, 'sauvegardes', uid)).then(t => {
    if (!t.exists()) { sauver(); sauvegardeCloud(false); toast('Connecté. Pas encore de sauvegarde : celle de ce téléphone est envoyée.'); rafraichirCompte(); return; }
    const n = t.data().n || 0, maj = t.data().maj;
    return Promise.all(Array.from({ length: n }, (_, i) => fb.getDoc(fb.doc(F.db, 'sauvegardes', uid, 'morceaux', String(i)))))
      .then(parts => {
        const texte = parts.map(p => (p.exists() && p.data().t) || '').join('');
        const x = JSON.parse(texte);
        confirmer(`Récupérer ta sauvegarde en ligne${maj && maj.toDate ? ' du ' + maj.toDate().toLocaleDateString('fr-BE') : ''} ? Elle remplacera les données actuelles de ce téléphone.`, () => {
          x.reglages = Object.assign({}, x.reglages, { compte: D.reglages.compte, cloudN: n, cloudMaj: Date.now() });
          localStorage.setItem(CLE, JSON.stringify(x)); charger();
          toast('Tes données sont de retour ✓'); aller('ecurie');
        }, 'Récupérer');
      });
  }).catch(() => toast('Impossible de lire la sauvegarde en ligne pour l\'instant.')).then(() => rafraichirCompte());
}

/* ---------- ADMINISTRATEUR : seul lui peut retirer un parcours partagé ----------
   Mets ici ton identifiant Tagada (Carnet › Mon identifiant Tagada). */
const ADMIN_UIDS = ['dminqU19Z9cI0NGh9fJeWHfZZHe2', 'c1RXBDgHovTaMgB485XSkgwBS8t2'];   // Jérémy (administrateur)
const estAdmin = () => !!F.uid && ADMIN_UIDS.includes(F.uid);
function confirmerPartage(it) {
  fenetre(`<h2>Partager ce parcours ?</h2>
    <p style="margin:0 0 8px"><b>${esc(it.nom)}</b> · ${km(it.distance)} km</p>
    <p style="margin:0 0 8px">Il sera visible et utilisable par <b>tous les cavaliers de Tagada</b>.</p>
    <p class="petit" style="margin:0 0 12px">⚠️ Une fois partagé, il reste disponible pour tout le monde : seul l'administrateur de Tagada peut le retirer. Partage seulement un parcours que tu as réussi et qui est bon.</p>
    <div class="rang r2"><button class="btn contour" id="cp-non">Garder pour moi</button><button class="btn foret" id="cp-oui">Oui, partager</button></div>`, b => {
    $('#cp-non', b).onclick = () => { fermer(); toast('Parcours gardé pour toi, dans l\'onglet Parcours.'); if (ecranActif === 'parcours') rendreParcours(); };
    $('#cp-oui', b).onclick = () => { fermer(); publierParcours(it); };
  });
}
function montrerIdentifiant() {
  forumDemarrer().then(() => {
    fenetre(`<h2>Mon identifiant Tagada</h2><p style="margin:0 0 8px">Cet identifiant sert à reconnaître l'administrateur. Il est propre à ce téléphone et à ce navigateur.</p>
      <p style="font-family:monospace;font-size:16px;word-break:break-all;background:#f6efe6;padding:10px;border-radius:10px;user-select:all">${esc(F.uid)}</p>
      <div class="rang r2"><button class="btn contour" id="id-copie">Copier</button><button class="btn laiton" id="id-ok">Fermer</button></div>`, b => {
      $('#id-ok', b).onclick = fermer;
      $('#id-copie', b).onclick = () => { try { navigator.clipboard.writeText(F.uid).then(() => toast('Identifiant copié')); } catch (e) { toast('Sélectionne le texte pour le copier.'); } };
    });
  }).catch(() => toast('Connexion impossible pour l\'instant.'));
}

/* ---------- RECORDS DU CHEVAL (gardés en permanence dans sa fiche) ---------- */
const NOMS_RECORD = { max: 'Vitesse maximale', galop: 'Au galop', trot: 'Au trot', pas: 'Au pas' };
function majRecords(s) {
  const r = D.cheval.records = D.cheval.records || {}, nouveaux = [], date = s.debut.slice(0, 10);
  const essai = (cle, v) => { if (!v) return; if (!r[cle] || v > r[cle].v + 0.05) { const ancien = r[cle]; r[cle] = { v: Math.round(v * 10) / 10, date }; if (ancien) nouveaux.push(NOMS_RECORD[cle].toLowerCase() + ' ' + nb(r[cle].v, 1) + ' km/h'); } };
  essai('max', s.vmax);
  ['galop', 'trot', 'pas'].forEach(g => essai(g, s.vmaxA && s.vmaxA[g]));
  return nouveaux;
}
function recordsHTML(sansTitre) {
  const r = D.cheval.records || {};
  const ligne = cle => `<div><span>${cle === 'max' ? '<b>' + NOMS_RECORD[cle] + '</b>' : NOMS_RECORD[cle]}</span><span style="text-align:right">${r[cle] ? '<b>' + nb(r[cle].v, 1) + ' km/h</b><br><span class="petit">' + dateFr(r[cle].date) + '</span>' : '<span class="petit">pas encore</span>'}</span></div>`;
  return `${sansTitre ? '' : `<h2 style="margin:4px 0 0">🏆 Records de ${esc(nomCheval())}</h2>`}
    <div class="liste">${['max', 'galop', 'trot', 'pas'].map(ligne).join('')}</div>
    <p class="petit" style="margin:0">Mis à jour automatiquement à la fin de chaque balade (GPS précis uniquement).</p>
    ${Object.keys(r).length ? '<button class="btn contour" id="c-rzrec" style="height:42px;font-size:14px">Remettre les records à zéro</button>' : ''}`;
}

/* ---------- POINTS UTILES (repères partagés sur la carte) ---------- */
const TYPES_REPERE = [
  { k: 'eau', e: '💧', t: 'Point d\'eau pour les chevaux' }, { k: 'danger', e: '⚠️', t: 'Passage dangereux' },
  { k: 'gue', e: '🌊', t: 'Gué' }, { k: 'ferme', e: '⛔', t: 'Chemin fermé' }, { k: 'prive', e: '🚫', t: 'Propriété privée' },
  { k: 'attache', e: '🐴', t: 'Endroit pour attacher' }, { k: 'vue', e: '👀', t: 'Beau point de vue' }, { k: 'autre', e: '📌', t: 'Autre' }];
const typeRepere = k => TYPES_REPERE.find(x => x.k === k) || TYPES_REPERE[TYPES_REPERE.length - 1];
const RP = { liste: null, charge: false };
function ilYa(ts) {
  const t = ts && ts.toMillis ? ts.toMillis() : +ts; if (!t) return '';
  const j = Math.floor((Date.now() - t) / 86400000);
  return j <= 0 ? "aujourd'hui" : j === 1 ? 'hier' : 'il y a ' + j + ' jours';
}
function chargerReperes(force) {
  if (RP.charge || (RP.liste && !force)) return;
  RP.charge = true;
  forumDemarrer().then(() => { const fb = window.TagadaFirebase; return fb.getDocs(fb.query(fb.collection(F.db, 'reperes'), fb.orderBy('cree', 'desc'), fb.limit(500))); })
    .then(snap => { RP.liste = snap.docs.map(d => Object.assign({ id: d.id }, d.data({ serverTimestamps: 'estimate' }))); })
    .catch(() => {})
    .then(() => { RP.charge = false; majCoucheReperes(); });
}
function majCoucheReperes() {
  if (!B.reperes || !RP.liste) return;
  B.reperes.clearLayers();
  const fo = forumD();
  RP.liste.filter(x => !fo.masques.includes('r:' + x.id) && isFinite(x.lat) && isFinite(x.lon)).forEach(x => {
    const ty = typeRepere(x.type), moi = x.uid === F.uid;
    const icone = L.divIcon({ className: '', iconSize: [34, 34], iconAnchor: [17, 17],
      html: `<div style="width:34px;height:34px;border-radius:50%;background:#fff;border:2px solid #4a2e1c;display:flex;align-items:center;justify-content:center;font-size:18px;box-shadow:0 1px 4px rgba(0,0,0,.35)">${ty.e}</div>` });
    L.marker([x.lat, x.lon], { icon: icone }).bindPopup(`<div style="font-size:14px;min-width:180px"><strong>${ty.e} ${esc(ty.t)}</strong>
      ${x.note ? `<br>${esc(x.note)}` : ''}<br><span style="font-size:12px;color:#6b5444">par ${moi ? 'toi' : esc(x.auteur || 'un membre')} · ${ilYa(x.cree)}</span><br>
      ${moi ? `<button data-rsup="${esc(x.id)}" style="margin-top:8px;padding:6px 10px;border-radius:8px;border:1px solid #a33;background:#fff;color:#a33">Supprimer mon repère</button>`
        : `<button data-rsig="${esc(x.id)}" style="margin-top:8px;padding:6px 10px;border-radius:8px;border:1px solid #4a2e1c;background:#fff;color:#4a2e1c">Signaler / cacher</button>`}</div>`).addTo(B.reperes);
  });
}
function lierPopupRepere(e) {
  const el = e.popup.getElement(); if (!el) return;
  const sup = el.querySelector('[data-rsup]'), sig = el.querySelector('[data-rsig]');
  if (sup) sup.onclick = () => { const idr = sup.dataset.rsup; B.carte.closePopup(); confirmer('Supprimer ce repère pour tout le monde ?', () => {
    const fb = window.TagadaFirebase;
    fb.deleteDoc(fb.doc(F.db, 'reperes', idr)).then(() => { RP.liste = RP.liste.filter(x => x.id !== idr); majCoucheReperes(); toast('Repère supprimé'); }).catch(() => toast('Suppression impossible pour l\'instant.'));
  }, 'Supprimer'); };
  if (sig) sig.onclick = () => { const idr = sig.dataset.rsig; B.carte.closePopup(); confirmer('Signaler ce repère (faux, dépassé ou déplacé) ? Il sera caché sur ton téléphone.', () => {
    const fo = forumD(), fb = window.TagadaFirebase; fo.masques.push('r:' + idr); sauver(); majCoucheReperes();
    fb.addDoc(fb.collection(F.db, 'signalements'), { message: 'repere:' + idr, uid: F.uid, cree: fb.serverTimestamp() }).then(() => toast('Merci, le repère est signalé.')).catch(() => toast('Repère caché.'));
  }, 'Signaler'); };
}
function ajouterRepere() {
  if (!B.carte) return;
  const fo = forumD(); if (!fo.pseudo) { demanderPseudo(ajouterRepere); return; }
  const pos = B.point && B.carte.hasLayer(B.point) ? B.point.getLatLng() : null;
  const ll = pos && pos.lat ? pos : B.carte.getCenter();
  fenetre(`<h2>📍 Ajouter un point utile</h2>
    <p style="margin:0 0 8px">Il sera placé <b>${pos && pos.lat ? 'à ta position actuelle' : 'au centre de la carte'}</b> et visible par tous les cavaliers de Tagada.</p>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">${TYPES_REPERE.map((x, i) => `<label style="display:flex;gap:8px;align-items:center;padding:8px;border:1px solid #e3d6c6;border-radius:10px;font-size:14px"><input type="radio" name="rp-type" value="${x.k}" ${i === 0 ? 'checked' : ''} style="accent-color:var(--cuir)">${x.e} ${esc(x.t)}</label>`).join('')}</div>
    <label class="champ" style="margin-top:10px">Précision (facultatif)<input id="rp-note" maxlength="120" placeholder="ex. abreuvoir près de la barrière"></label>
    <div class="rang r2" style="margin-top:10px"><button class="btn contour" id="rp-non">Annuler</button><button class="btn laiton" id="rp-oui">Ajouter</button></div>`, b => {
    $('#rp-non', b).onclick = fermer;
    $('#rp-oui', b).onclick = () => {
      const type = ($('input[name="rp-type"]:checked', b) || {}).value || 'autre', note = $('#rp-note', b).value.trim().slice(0, 120);
      fermer();
      forumDemarrer().then(() => { const fb = window.TagadaFirebase;
        return fb.addDoc(fb.collection(F.db, 'reperes'), { type, note, lat: +ll.lat.toFixed(5), lon: +ll.lng.toFixed(5), auteur: forumD().pseudo, uid: F.uid, cree: fb.serverTimestamp() }); })
        .then(ref => { (RP.liste = RP.liste || []).unshift({ id: ref.id, type, note, lat: +ll.lat.toFixed(5), lon: +ll.lng.toFixed(5), auteur: forumD().pseudo, uid: F.uid, cree: Date.now() }); majCoucheReperes(); toast('Point utile ajouté pour tout le monde ✓'); })
        .catch(() => toast(navigator.onLine ? 'Le repère n\'a pas pu être enregistré.' : 'Pas de réseau : réessaie plus tard.'));
    };
  });
}

/* ---------- AVIS SUR L'ÉTAT DES CHEMINS ---------- */
const ETATS_AVIS = [{ k: 'bon', e: '✅', t: 'Praticable' }, { k: 'boue', e: '🟤', t: 'Boueux' }, { k: 'obstacle', e: '🌳', t: 'Arbre tombé / obstacle' }, { k: 'ferme', e: '⛔', t: 'Fermé (chasse, travaux…)' }];
const etatAvis = k => ETATS_AVIS.find(x => x.k === k) || ETATS_AVIS[0];
const AV = { liste: null, charge: false };
function chargerAvis(ensuite) {
  if (AV.charge) return; if (AV.liste) { return; }
  AV.charge = true;
  forumDemarrer().then(() => { const fb = window.TagadaFirebase; return fb.getDocs(fb.query(fb.collection(F.db, 'avis'), fb.orderBy('cree', 'desc'), fb.limit(300))); })
    .then(snap => { AV.liste = snap.docs.map(d => Object.assign({ id: d.id }, d.data({ serverTimestamps: 'estimate' }))); })
    .catch(() => { AV.liste = []; })
    .then(() => { AV.charge = false; if (ensuite) ensuite(); });
}
function avisDe(cible) {
  const limite = Date.now() - 60 * 86400000;
  return (AV.liste || []).filter(a => a.cible === cible && (!a.cree || !a.cree.toMillis || a.cree.toMillis() >= limite));
}
function ligneAvis(cible) {
  const l = avisDe(cible); if (!l.length) return '';
  const a = l[0], e = etatAvis(a.etat);
  return `<div style="font-size:14px;margin-top:6px;padding:6px 10px;border-radius:10px;background:#f6efe6">${e.e} <b>${esc(e.t)}</b> · ${ilYa(a.cree)}${a.note ? ' · ' + esc(a.note) : ''}<span class="petit"> (${l.length} avis)</span></div>`;
}
function lierAvis(el, rafraichir) {
  if (!AV.liste) chargerAvis(() => { if (ecranActif === 'parcours') rafraichir(); });
  $$('[data-avis]', el).forEach(b => b.onclick = () => donnerAvis(b.dataset.avis, b.dataset.avisnom, rafraichir));
}
function donnerAvis(cible, nom, rafraichir) {
  const fo = forumD(); if (!fo.pseudo) { demanderPseudo(() => donnerAvis(cible, nom, rafraichir)); return; }
  const anciens = avisDe(cible).slice(0, 4);
  fenetre(`<h2>💬 État du chemin</h2><p style="margin:0 0 8px"><b>${esc(nom)}</b></p>
    ${anciens.length ? `<div class="liste" style="margin-bottom:10px">${anciens.map(a => { const e = etatAvis(a.etat); return `<div><span>${e.e} ${esc(e.t)}${a.note ? ' : ' + esc(a.note) : ''}<br><span class="petit">par ${esc(a.uid === F.uid ? 'toi' : (a.auteur || 'un membre'))} · ${ilYa(a.cree)}</span></span></div>`; }).join('')}</div>` : '<p class="petit" style="margin:0 0 10px">Aucun avis récent sur ce chemin.</p>'}
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">${ETATS_AVIS.map((x, i) => `<label style="display:flex;gap:8px;align-items:center;padding:8px;border:1px solid #e3d6c6;border-radius:10px;font-size:14px"><input type="radio" name="av-etat" value="${x.k}" ${i === 0 ? 'checked' : ''} style="accent-color:var(--cuir)">${x.e} ${esc(x.t)}</label>`).join('')}</div>
    <label class="champ" style="margin-top:10px">Précision (facultatif)<input id="av-note" maxlength="120" placeholder="ex. gros arbre au km 3"></label>
    <div class="rang r2" style="margin-top:10px"><button class="btn contour" id="av-non">Annuler</button><button class="btn laiton" id="av-oui">Envoyer</button></div>`, b => {
    $('#av-non', b).onclick = fermer;
    $('#av-oui', b).onclick = () => {
      const etat = ($('input[name="av-etat"]:checked', b) || {}).value || 'bon', note = $('#av-note', b).value.trim().slice(0, 120);
      fermer();
      forumDemarrer().then(() => { const fb = window.TagadaFirebase;
        return fb.addDoc(fb.collection(F.db, 'avis'), { cible, etat, note, auteur: forumD().pseudo, uid: F.uid, cree: fb.serverTimestamp() }); })
        .then(ref => { (AV.liste = AV.liste || []).unshift({ id: ref.id, cible, etat, note, auteur: forumD().pseudo, uid: F.uid, cree: Date.now() }); toast('Merci pour ton avis ✓'); if (ecranActif === 'parcours') rafraichir(); })
        .catch(() => toast(navigator.onLine ? 'L\'avis n\'a pas pu être envoyé.' : 'Pas de réseau : réessaie plus tard.'));
    };
  });
}

/* ---------- AGENDA DU TÉLÉPHONE : le rappel sonne même quand Tagada est fermé ---------- */
function ajouterAgenda(titre, date, note) {
  const j = String(date).replace(/-/g, ''); if (!/^\d{8}$/.test(j)) return;
  const desc = (note ? note + '\n' : '') + 'Rappel ajouté depuis Tagada.';
  const iphone = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (iphone) {
    const t = x => String(x).replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1');
    const maintenant = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
    const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Tagada//FR', 'CALSCALE:GREGORIAN', 'BEGIN:VEVENT',
      'UID:' + id() + '@tagada', 'DTSTAMP:' + maintenant, 'DTSTART:' + j + 'T090000', 'DTEND:' + j + 'T100000',
      'SUMMARY:' + t('🐴 ' + titre), 'DESCRIPTION:' + t(desc),
      'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + t(titre), 'TRIGGER:-P3D', 'END:VALARM',
      'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + t(titre), 'TRIGGER:-PT1H', 'END:VALARM',
      'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
    try { location.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' })); }
    catch (e) { enregistrerFichier('rappel-tagada.ics', ics, 'text/calendar'); }
    return;
  }
  const url = 'https://calendar.google.com/calendar/render?action=TEMPLATE&text=' + encodeURIComponent('🐴 ' + titre)
    + '&dates=' + j + 'T090000/' + j + 'T100000&ctz=Europe/Brussels&details='
    + encodeURIComponent(desc + '\nAstuce : ajoute une notification « 3 jours avant » avant d\'enregistrer.');
  const w = window.open(url, '_blank'); if (!w) location.href = url;
  toast('Google Agenda s\'ouvre : vérifie la notification, puis touche « Enregistrer ».');
}

/* ---------- RAPPELS DE SOINS (notification à l'ouverture de Tagada) ---------- */
function rappelsTous() {
  const liste = [], paquets = [paquetActif()].concat(D.autres || []);
  paquets.forEach(pk => {
    const c = pk.cheval || {}, nom = c.nom || 'ton cheval';
    if (c.vaccinProchain) liste.push({ date: c.vaccinProchain, titre: 'Rappel de vaccin', nom });
    if (c.vermifugeProchain) liste.push({ date: c.vermifugeProchain, titre: 'Vermifuge', nom });
    for (const k in PROS_RDV) if (c[k + 'Proch']) liste.push({ date: c[k + 'Proch'], titre: PROS_RDV[k].nom, nom });
    (pk.soins || []).forEach(s => { if (s.date) liste.push({ date: s.date, titre: s.type + (s.note ? ' : ' + s.note : ''), nom }); });
  });
  return liste.filter(r => { const j = joursAvant(r.date); return j >= 0 && j <= 3; });
}
const notifPossible = () => 'Notification' in window && !natif;
function boutonRappels() {
  if (!notifPossible() || Notification.permission === 'granted') return '';
  if (Notification.permission === 'denied') return '<p class="petit" style="margin:8px 0 0">🔕 Les notifications sont bloquées pour Tagada dans les réglages du téléphone.</p>';
  return '<button class="btn contour" id="e-rappels" style="margin-top:10px;height:44px;font-size:15px">🔔 Me prévenir des soins à venir</button>';
}
function activerRappels() {
  if (!notifPossible()) return;
  Notification.requestPermission().then(r => {
    if (r === 'granted') { toast('Rappels activés : Tagada te préviendra 3 jours avant chaque soin.'); verifierRappels(true); }
    else toast('Rappels non activés.');
    if (ecranActif === 'ecurie') rendreEcurie();
  }).catch(() => {});
}
function notifier(titre, corps, tag) {
  const o = { body: corps, icon: 'icones/icone-192.png', badge: 'icones/icone-192.png', tag };
  const direct = () => { try { new Notification(titre, o); } catch (e) {} };
  if (navigator.serviceWorker && navigator.serviceWorker.getRegistration) {
    navigator.serviceWorker.getRegistration().then(reg => { if (reg && reg.showNotification) reg.showNotification(titre, o).catch(direct); else direct(); }).catch(direct);
  } else direct();
}
function verifierRappels(forcer) {
  if (!notifPossible() || Notification.permission !== 'granted') return;
  const deja = D.reglages.notifs = D.reglages.notifs || {}, auj = aujourdHui();
  rappelsTous().forEach(r => {
    const cle = r.nom + '|' + r.titre + '|' + r.date;
    if (deja[cle] === auj && !forcer) return;
    deja[cle] = auj;
    notifier('Tagada · ' + r.nom, r.titre + ' : ' + quand(r.date) + ' (' + dateFr(r.date) + ')', cle);
  });
  Object.keys(deja).forEach(k => { if (k.split('|').pop() < auj) delete deja[k]; });
  sauver();
}

/* ---------- MÉTÉO AVANT LA BALADE (Open-Meteo, gratuit, sans compte) ---------- */
const METEO = { donnees: null, quand: 0, charge: false };
const CODES_METEO = { 0: ['☀️', 'Ciel dégagé'], 1: ['🌤️', 'Plutôt dégagé'], 2: ['⛅', 'Partiellement nuageux'], 3: ['☁️', 'Couvert'], 45: ['🌫️', 'Brouillard'], 48: ['🌫️', 'Brouillard givrant'],
  51: ['🌦️', 'Bruine légère'], 53: ['🌦️', 'Bruine'], 55: ['🌧️', 'Bruine forte'], 56: ['🌧️', 'Bruine verglaçante'], 57: ['🌧️', 'Bruine verglaçante'],
  61: ['🌦️', 'Pluie faible'], 63: ['🌧️', 'Pluie'], 65: ['🌧️', 'Forte pluie'], 66: ['🌧️', 'Pluie verglaçante'], 67: ['🌧️', 'Pluie verglaçante'],
  71: ['🌨️', 'Neige faible'], 73: ['🌨️', 'Neige'], 75: ['❄️', 'Forte neige'], 77: ['🌨️', 'Grains de neige'], 80: ['🌦️', 'Averses'], 81: ['🌧️', 'Averses'], 82: ['⛈️', 'Fortes averses'],
  85: ['🌨️', 'Averses de neige'], 86: ['❄️', 'Fortes averses de neige'], 95: ['⛈️', 'Orage'], 96: ['⛈️', 'Orage avec grêle'], 99: ['⛈️', 'Orage avec grêle'] };
function conseilMeteo(m) {
  const c = m.current, code = c.weather_code, rafales = c.wind_gusts_10m || 0, t = c.temperature_2m;
  const pluie = Math.max(0, ...((m.hourly && m.hourly.precipitation_probability) || [0]).slice(0, 3));
  if ([95, 96, 99].includes(code)) return ['danger', '⚡ Orage : reste à l\'écurie, ne pars pas en forêt.'];
  if (rafales >= 60) return ['danger', '🌬️ Rafales fortes : évite la forêt (risque de chutes de branches).'];
  if ([56, 57, 66, 67].includes(code) || t <= 0) return ['alerte', '🧊 Risque de gel : sols glissants, prudence sur l\'asphalte.'];
  if (t >= 28) return ['alerte', '🥵 Chaleur : pars tôt ou tard, prévois des pauses et de l\'eau pour le cheval.'];
  if (pluie >= 70) return ['alerte', '🌧️ Pluie probable dans les 3 prochaines heures.'];
  if (rafales >= 45) return ['alerte', '🌬️ Vent assez fort : cheval possiblement plus nerveux.'];
  return ['ok', '👍 Bonnes conditions pour sortir.'];
}
function afficherMeteo() {
  const el = $('#b-meteo'); if (!el) return;
  if (METEO.donnees && Date.now() - METEO.quand < 15 * 60000) { dessinerMeteo(); return; }
  if (METEO.charge) return; METEO.charge = true;
  const chercher = ll => fetch('https://api.open-meteo.com/v1/forecast?latitude=' + ll[0].toFixed(3) + '&longitude=' + ll[1].toFixed(3)
      + '&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m,wind_gusts_10m&hourly=precipitation_probability&forecast_hours=4&timezone=auto')
    .then(r => { if (!r.ok) throw 0; return r.json(); })
    .then(j => { METEO.donnees = j; METEO.quand = Date.now(); });
  const pt = B.point && B.carte && B.carte.hasLayer(B.point) ? B.point.getLatLng() : null;
  new Promise(ok => {
    if (pt && pt.lat) { ok([pt.lat, pt.lng]); return; }
    try { navigator.geolocation.getCurrentPosition(p => ok([p.coords.latitude, p.coords.longitude]), () => ok([50.15, 4.43]), { enableHighAccuracy: false, maximumAge: 900000, timeout: 8000 }); } catch (e) { ok([50.15, 4.43]); }
  }).then(chercher).catch(() => { METEO.erreur = true; }).then(() => { METEO.charge = false; dessinerMeteo(); });
}
function dessinerMeteo() {
  const el = $('#b-meteo'); if (!el) return;
  const m = METEO.donnees;
  if (!m || !m.current) { el.innerHTML = '⛅ Météo indisponible pour l\'instant (pas de réseau ?).'; return; }
  const c = m.current, [ic, txt] = CODES_METEO[c.weather_code] || ['🌡️', ''];
  const pluie = Math.max(0, ...((m.hourly && m.hourly.precipitation_probability) || [0]).slice(0, 3));
  const [niv, conseil] = conseilMeteo(m);
  const couleur = niv === 'danger' ? '#a3231a' : niv === 'alerte' ? '#a35d00' : '#2f5d3a';
  el.innerHTML = `<div style="display:flex;align-items:center;gap:12px"><span style="font-size:36px;line-height:1">${ic}</span>
    <div><b style="font-size:20px">${Math.round(c.temperature_2m)} °C</b> <span class="petit">(ressenti ${Math.round(c.apparent_temperature)} °C)</span><br>
    <span>${esc(txt)} · vent ${Math.round(c.wind_speed_10m)} km/h${c.wind_gusts_10m ? ', rafales ' + Math.round(c.wind_gusts_10m) : ''} · pluie ${pluie} % (3 h)</span></div></div>
    <div style="margin-top:8px;font-weight:600;color:${couleur}">${conseil}</div>
    <div class="petit" style="margin-top:4px;opacity:.7">Météo : Open-Meteo.com</div>`;
}

/* ---------- PISTES OFFICIELLES : itinéraires équestres balisés d'OpenStreetMap ---------- */
const PO = { liste: null, charge: false, erreur: '', centre: null };
function couleurBalise(osmc) {
  const c = (osmc || '').split(':')[0];
  return { green: '#2e9e44', red: '#d23b3b', blue: '#2f6fd1', yellow: '#e6c200', white: '#ffffff', black: '#222', orange: '#e67e22', purple: '#7b3fbf', brown: '#8b5a2b' }[c] || '#7b3fbf';
}
/* Les pistes arrivent en morceaux : on les remet bout à bout pour pouvoir les suivre comme un GPS. */
function assemblerMorceaux(morceaux) {
  const reste = morceaux.filter(m => m.length > 1).map(m => m.slice());
  if (!reste.length) return [];
  reste.sort((a, b) => b.length - a.length);
  let chaine = reste.shift();
  while (reste.length) {
    let best = Infinity, bi = 0, mode = 0;
    const deb = chaine[0], fin = chaine[chaine.length - 1];
    reste.forEach((m, i) => {
      const a = m[0], z = m[m.length - 1];
      [[distanceGPS(fin, a), 0], [distanceGPS(fin, z), 1], [distanceGPS(deb, z), 2], [distanceGPS(deb, a), 3]].forEach(([d, k]) => { if (d < best) { best = d; bi = i; mode = k; } });
    });
    const m = reste.splice(bi, 1)[0];
    if (mode === 0) chaine = chaine.concat(m.slice(1));
    else if (mode === 1) chaine = chaine.concat(m.reverse().slice(1));
    else if (mode === 2) chaine = m.slice(0, -1).concat(chaine);
    else chaine = m.reverse().slice(0, -1).concat(chaine);
  }
  return chaine;
}
function chargerPistes(force) {
  if (PO.charge || (PO.liste && !force)) return;
  PO.charge = true; PO.erreur = '';
  const chercher = c => {
    PO.centre = c;
    const bbox = [c[0] - 0.15, c[1] - 0.22, c[0] + 0.15, c[1] + 0.22].map(v => v.toFixed(4)).join(',');
    const q = '[out:json][timeout:25];relation["route"="horse"](' + bbox + ');out geom;';
    return fetch('https://overpass-api.de/api/interpreter', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'data=' + encodeURIComponent(q) })
      .then(r => { if (!r.ok) throw new Error('overpass'); return r.json(); })
      .then(j => {
        PO.liste = (j.elements || []).map(rel => {
          const t = rel.tags || {};
          const morceaux = (rel.members || []).filter(m => m.type === 'way' && m.geometry && m.geometry.length > 1).map(m => m.geometry.map(g => [g.lat, g.lon]));
          const trace = simplifier(assemblerMorceaux(morceaux));
          if (trace.length < 2) return null;
          let loin = Infinity; for (let i = 0; i < trace.length; i += 5) loin = Math.min(loin, distanceGPS(c, trace[i]));
          return { id: 'osm-' + rel.id, nom: t.name || t.ref || 'Piste balisée sans nom', note: t.description || '', couleur: couleurBalise(t['osmc:symbol']), trace, distance: Math.round(longueur(trace)), loin };
        }).filter(Boolean).sort((a, b) => a.loin - b.loin);
      });
  };
  const fini = () => { PO.charge = false; if (ecranActif === 'parcours' && P.onglet === 'officiel') rendrePistes(); };
  const parDefaut = () => (B.carte ? [B.carte.getCenter().lat, B.carte.getCenter().lng] : [50.15, 4.43]);
  new Promise(ok => {
    try { navigator.geolocation.getCurrentPosition(p => ok([p.coords.latitude, p.coords.longitude]), () => ok(parDefaut()), { enableHighAccuracy: false, maximumAge: 600000, timeout: 10000 }); }
    catch (e) { ok(parDefaut()); }
  }).then(chercher)
    .catch(() => { PO.erreur = navigator.onLine ? 'Impossible de charger les pistes pour l\'instant. Réessaie dans un moment.' : 'Pas de connexion internet. Les pistes déjà ajoutées restent dans « Mes parcours ».'; })
    .then(fini);
}
function rendrePistes() {
  const el = $('#ecran-parcours');
  chargerPistes();
  const deja = idd => D.itineraires.find(x => x.source === idd);
  const liste = PO.liste || [];
  el.innerHTML = `${ongletsParcours('officiel')}
    <div class="section" style="display:flex;flex-direction:column;gap:12px">
      <div class="petit">Pistes balisées autour de toi (environ 15 km), reprises d'OpenStreetMap. Sur le terrain, suis le balisage de la couleur indiquée.</div>
      ${PO.erreur ? `<div class="alerte">${esc(PO.erreur)}</div>` : ''}
      ${PO.charge ? '<p class="petit" style="text-align:center;margin:30px 0">Recherche des pistes balisées…</p>' : ''}
      ${PO.liste && !liste.length ? '<p style="margin:0">Aucune piste balisée trouvée autour de toi. Les itinéraires des membres sont dans l\'autre onglet.</p>' : ''}
      ${PO.charge ? '' : liste.map(x => { const a = deja(x.id); return `<div class="carte-blanche" style="display:flex;flex-direction:column;gap:8px">
        <div style="display:flex;gap:10px;align-items:center"><span style="flex:none;width:18px;height:18px;border-radius:50%;background:${x.couleur};border:3px solid #7b3fbf"></span>
        <div class="titre" style="font-weight:800;font-size:18px">${esc(x.nom)}</div></div>
        <div class="petit">Piste officielle · ${km(x.distance)} km${isFinite(x.loin) ? ' · à ' + km(x.loin) + ' km de toi' : ''}</div>${ligneAvis(x.id)}
        <div class="rang r2">
          <button class="btn foret" data-osuivre="${esc(x.id)}" style="height:44px;font-size:15px">Suivre</button>
          ${a ? '<button class="btn contour" disabled style="height:44px;font-size:15px">Dans mes parcours ✓</button>' : `<button class="btn laiton" data-oajout="${esc(x.id)}" style="height:44px;font-size:15px">Ajouter à mes parcours</button>`}</div>
        <button class="btn contour" data-avis="${esc(x.id)}" data-avisnom="${esc(x.nom)}" style="height:40px;font-size:14px">💬 Donner un avis sur l'état du chemin</button>
      </div>`; }).join('')}
      ${PO.liste || PO.erreur ? '<button class="btn contour" id="o-maj">Actualiser autour de moi</button>' : ''}
      <p class="petit" style="margin:0">Seules les pistes inscrites dans OpenStreetMap apparaissent ici. Pistes : © OpenStreetMap.</p>
    </div>`;
  lierOnglets(el);
  lierAvis(el, rendrePistes);
  const t = idd => liste.find(x => x.id === idd);
  const om = $('#o-maj'); if (om) om.onclick = () => { PO.liste = null; chargerPistes(true); rendrePistes(); };
  $$('[data-oajout]', el).forEach(b => b.onclick = () => {
    const x = t(b.dataset.oajout);
    D.itineraires.push({ id: id(), nom: x.nom, note: 'Piste officielle balisée', date: aujourdHui(), distance: x.distance, trace: x.trace, recu: true, source: x.id });
    sauver(); toast('Ajoutée à « Mes parcours ». Elle marche aussi sans réseau.'); rendrePistes();
  });
  $$('[data-osuivre]', el).forEach(b => b.onclick = () => { const x = t(b.dataset.osuivre); suivreParcours(deja(x.id) || { id: x.id, nom: x.nom, trace: x.trace, distance: x.distance }); });
}

/* ---------- Version site internet ---------- */
/* Mise en cache pour fonctionner sans réseau : sur le site, et aussi dans l'application Android qui affiche le site. */
if ('serviceWorker' in navigator && location.hostname !== 'appassets.androidplatform.net' && (location.protocol === 'https:' || location.hostname === 'localhost')) navigator.serviceWorker.register('sw.js').catch(() => {});
navigator.storage?.persist?.().catch(() => {});
/* ---------- Démarrage ---------- */
charger();
aller('ecurie');
setTimeout(() => verifierRappels(), 2500);
if (D.reglages.compte) setTimeout(() => forumDemarrer().catch(() => {}), 1500);
setTimeout(annivVerifier, 5000);   // 🎂 anniversaire d'un cheval aujourd'hui ?
/* Notifications du forum (application Android) : Crinière vérifie le forum toutes les 15 minutes, même fermée. */
function configurerNotifForum() {
  if (!natif || !natif.configurerNotif) return;
  forumDemarrer().then(() => {
    const u = F.auth && F.auth.currentUser; if (!u || !u.refreshToken) return;
    natif.configurerNotif(JSON.stringify({ apiKey: FIREBASE.apiKey, projet: FIREBASE.projectId, refresh: u.refreshToken, uid: F.uid, actif: D.reglages.notifForum !== false }));
  }).catch(() => {});
}
setTimeout(configurerNotifForum, 3000);
/* Une notification du forum touchée : on ouvre directement le forum. */
window.__ouvrirEcranNatif = () => { try { const e = natif && natif.ecranDemande && natif.ecranDemande(); if (e === 'forum') aller('forum'); } catch (er) {} };
setTimeout(window.__ouvrirEcranNatif, 800);
document.addEventListener('visibilitychange', () => { if (!document.hidden) verifierRappels(); });
/* Vidéo du cheval à l'accueil : immobile si le téléphone demande moins d'animations. */
{ const v = $('#video-cheval'), mq = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)');
  const regler = () => { if (!v) return; if (mq && mq.matches) v.pause(); else { const p = v.play(); if (p && p.catch) p.catch(() => {}); } };
  regler(); if (mq && mq.addEventListener) mq.addEventListener('change', regler);
  document.addEventListener('visibilitychange', () => { if (!v) return; if (document.hidden) v.pause(); else regler(); }); }
window.criniere = {
  donnees: () => D, aller,
  retour() { if ($('#fenetre').classList.contains('ouvert')) { fermer(); return true; } if (ecranActif !== 'ecurie') { aller('ecurie'); return true; } return false; }
};
})();
