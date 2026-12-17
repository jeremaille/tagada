/* =========================================================
   TAGADA – Parcours
   « Pistes officielles » (OpenStreetMap) + « Itinéraires des membres »
   © Ducoeur J.
   ---------------------------------------------------------
   À charger APRÈS Leaflet et Firebase, et AVANT app.js :
   <script src="parcours.js"></script>
   ========================================================= */
(function () {
  'use strict';

  if (!window.L) { console.warn('Tagada parcours : Leaflet introuvable'); return; }

  var COULEURS = {
    brun: '#4a2c1d', vert: '#2e5a3c', creme: '#fdf0dc',
    violet: '#7b3fbf', orange: '#d9822b', rouge: '#c0392b'
  };
  var ZOOM_MINI_RECHERCHE = 11;   // évite de demander toute la Belgique d'un coup
  var ECART_ALERTE_M = 60;        // au-delà : « tu t'éloignes du parcours »

  var carte = null;
  var calqueApercu = null;
  var pistesOfficielles = [];
  var suivi = null;

  /* ---------- 1. Trouver la carte Leaflet de l'application ---------- */
  L.Map.addInitHook(function () {
    if (!carte) { carte = this; installer(); }
  });
  window.addEventListener('load', function () {
    if (carte) return;
    for (var k in window) {
      try { if (window[k] instanceof L.Map) { carte = window[k]; installer(); return; } } catch (e) {}
    }
    console.warn('Tagada parcours : carte introuvable');
  });

  /* ---------- 2. Outils de calcul ---------- */
  var RAD = Math.PI / 180;
  function dist(a, b) {
    var dLat = (b.lat - a.lat) * RAD, dLng = (b.lng - a.lng) * RAD;
    var x = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
            Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * 6371000 * Math.asin(Math.sqrt(x));
  }
  // distance d'un point p au segment [a,b], en mètres, + position u (0 à 1) sur le segment
  function distSegment(p, a, b) {
    var m = 6371000 * RAD, k = Math.cos(p.lat * RAD) * m;
    var ax = (a.lng - p.lng) * k, ay = (a.lat - p.lat) * m;
    var bx = (b.lng - p.lng) * k, by = (b.lat - p.lat) * m;
    var dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy;
    var u = l ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l)) : 0;
    var x = ax + u * dx, y = ay + u * dy;
    return { d: Math.sqrt(x * x + y * y), u: u };
  }
  function longueurLigne(ligne) {
    var s = 0;
    for (var i = 1; i < ligne.length; i++) s += dist(ligne[i - 1], ligne[i]);
    return s;
  }
  function km(m) { return (m / 1000).toFixed(1).replace('.', ',') + ' km'; }
  function normaliserPoint(p) {
    if (!p) return null;
    if (Array.isArray(p)) return { lat: +p[0], lng: +p[1] };
    var lat = p.lat != null ? p.lat : p.latitude;
    var lng = p.lng != null ? p.lng : (p.lon != null ? p.lon : p.longitude);
    if (lat == null || lng == null) return null;
    return { lat: +lat, lng: +lng };
  }
  // garde un point tous les 10 m environ (fichier plus léger pour Firebase)
  function alleger(points) {
    var res = [];
    points.forEach(function (p) {
      p = normaliserPoint(p);
      if (!p || isNaN(p.lat) || isNaN(p.lng)) return;
      if (!res.length || dist(res[res.length - 1], p) >= 10) {
        res.push({ lat: Math.round(p.lat * 1e5) / 1e5, lng: Math.round(p.lng * 1e5) / 1e5 });
      }
    });
    return res;
  }

  /* ---------- 3. Prénom du cavalier ---------- */
  function prenom() {
    var cles = ['tagada_prenom', 'prenom', 'pseudo', 'tagada_pseudo', 'username', 'nom'];
    try {
      for (var i = 0; i < cles.length; i++) {
        var v = localStorage.getItem(cles[i]);
        if (v && v.trim()) return v.trim();
      }
    } catch (e) {}
    var p = (window.prompt('Quel prénom afficher sur tes itinéraires ?') || '').trim();
    if (p) { try { localStorage.setItem('tagada_prenom', p); } catch (e) {} }
    return p || 'Un membre';
  }

  /* ---------- 4. Firebase (Itinéraires des membres) ---------- */
  function base() {
    var f = window.firebase;
    if (!f || !f.apps || !f.apps.length) return null;
    if (typeof f.firestore === 'function') return 'firestore';
    if (typeof f.database === 'function') return 'database';
    return null;
  }

  function lireItinerairesMembres() {
    var b = base();
    if (b === 'firestore') {
      return firebase.firestore().collection('itineraires')
        .orderBy('date', 'desc').limit(100).get()
        .then(function (snap) {
          var l = []; snap.forEach(function (d) { var x = d.data(); x.id = d.id; l.push(x); }); return l;
        });
    }
    if (b === 'database') {
      return firebase.database().ref('itineraires').limitToLast(100).once('value')
        .then(function (snap) {
          var l = []; snap.forEach(function (d) { var x = d.val(); x.id = d.key; l.push(x); });
          return l.reverse();
        });
    }
    return Promise.reject(new Error('Firebase non connecté'));
  }

  function enregistrerItineraire(doc) {
    var b = base();
    if (b === 'firestore') return firebase.firestore().collection('itineraires').add(doc);
    if (b === 'database') return firebase.database().ref('itineraires').push(doc);
    return Promise.reject(new Error('Firebase non connecté'));
  }

  /* Appelé à la fin d'une balade :
     TagadaParcours.partager(listeDesPoints, { dureeMin: 75 })            */
  function partager(points, infos) {
    infos = infos || {};
    var pts = alleger(points || []);
    var longueur = longueurLigne(pts);
    if (pts.length < 2 || longueur < 200) {
      return Promise.resolve(null); // balade trop courte : on ne partage pas
    }
    var date = new Date();
    var nomParDefaut = 'Balade du ' + date.toLocaleDateString('fr-BE');
    var nom = (window.prompt('Donne un nom à ton parcours pour le partager avec le groupe :', nomParDefaut) || '').trim();
    if (!nom) return Promise.resolve(null); // l'utilisateur a annulé
    var doc = {
      auteur: prenom(),
      nom: nom.slice(0, 80),
      points: pts,
      distanceKm: Math.round(longueur / 100) / 10,
      dureeMin: infos.dureeMin ? Math.round(infos.dureeMin) : null,
      date: date.getTime()
    };
    return enregistrerItineraire(doc).then(function () {
      notifier('Parcours partagé dans « Itinéraires des membres » ✔');
      return doc;
    }).catch(function (e) {
      console.error(e);
      notifier('Le parcours n\'a pas pu être partagé (connexion ?)');
    });
  }

  /* ---------- 5. Pistes officielles (OpenStreetMap / Overpass) ---------- */
  function couleurBalisage(osmc) {
    var c = (osmc || '').split(':')[0];
    var table = { green: '#2e9e44', red: '#d23b3b', blue: '#2f6fd1', yellow: '#e6c200',
      white: '#ffffff', black: '#222222', orange: '#e67e22', purple: COULEURS.violet, brown: '#8b5a2b' };
    return table[c] || COULEURS.violet;
  }

  function chercherPistesOfficielles() {
    var z = carte.getBounds();
    var bbox = [z.getSouth(), z.getWest(), z.getNorth(), z.getEast()].map(function (v) { return v.toFixed(4); }).join(',');
    var requete = '[out:json][timeout:25];relation["route"="horse"](' + bbox + ');out geom;';
    return fetch('https://overpass-api.de/api/interpreter', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'data=' + encodeURIComponent(requete)
    }).then(function (r) {
      if (!r.ok) throw new Error('Overpass ' + r.status);
      return r.json();
    }).then(function (json) {
      return (json.elements || []).map(function (rel) {
        var t = rel.tags || {};
        var lignes = (rel.members || [])
          .filter(function (m) { return m.type === 'way' && m.geometry && m.geometry.length > 1; })
          .map(function (m) { return m.geometry.map(function (g) { return { lat: g.lat, lng: g.lon }; }); });
        var longueur = lignes.reduce(function (s, l) { return s + longueurLigne(l); }, 0);
        return {
          type: 'officiel',
          id: 'osm-' + rel.id,
          nom: t.name || t.ref || 'Piste balisée sans nom',
          couleur: couleurBalisage(t['osmc:symbol']),
          lignes: lignes,
          longueur: longueur
        };
      }).filter(function (p) { return p.lignes.length; })
        .sort(function (a, b) { return a.nom.localeCompare(b.nom, 'fr'); });
    });
  }

  /* ---------- 6. Affichage sur la carte ---------- */
  function lignesDe(parcours) {
    if (parcours.lignes) return parcours.lignes;
    return [(parcours.points || []).map(normaliserPoint).filter(Boolean)];
  }

  function apercu(parcours) {
    if (calqueApercu) carte.removeLayer(calqueApercu);
    var lignes = lignesDe(parcours);
    calqueApercu = L.featureGroup(lignes.map(function (l) {
      return L.polyline(l, { color: parcours.type === 'officiel' ? COULEURS.violet : COULEURS.orange, weight: 6, opacity: 0.9 });
    })).addTo(carte);
    if (parcours.type !== 'officiel' && lignes[0].length) {
      L.circleMarker(lignes[0][0], { radius: 8, color: '#fff', weight: 3, fillColor: COULEURS.vert, fillOpacity: 1 })
        .bindTooltip('Départ').addTo(calqueApercu);
    }
    carte.fitBounds(calqueApercu.getBounds(), { padding: [30, 30] });
  }

  /* ---------- 7. Suivre un parcours ---------- */
  function suivre(parcours) {
    arreterSuivi();
    fermerPanneau();
    apercu(parcours);
    var lignes = lignesDe(parcours);
    var bandeau = el('div', 'tg-bandeau');
    var titre = el('div', 'tg-bandeau-titre'); titre.textContent = titreParcours(parcours);
    var info = el('div', 'tg-bandeau-info'); info.textContent = 'Recherche de ta position…';
    var stop = el('button', 'tg-btn tg-btn-clair'); stop.textContent = 'Arrêter le suivi';
    stop.onclick = arreterSuivi;
    bandeau.appendChild(titre); bandeau.appendChild(info); bandeau.appendChild(stop);
    document.body.appendChild(bandeau);

    var moi = null, horsPiste = false;
    var watchId = null;
    if (navigator.geolocation) {
      watchId = navigator.geolocation.watchPosition(function (pos) {
        var p = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        if (!moi) moi = L.circleMarker(p, { radius: 9, color: '#fff', weight: 3, fillColor: '#1e88e5', fillOpacity: 1 }).addTo(carte);
        else moi.setLatLng(p);

        // point le plus proche sur le parcours
        var meilleur = { d: Infinity, ligne: 0, seg: 0, u: 0 };
        lignes.forEach(function (l, li) {
          for (var i = 1; i < l.length; i++) {
            var r = distSegment(p, l[i - 1], l[i]);
            if (r.d < meilleur.d) meilleur = { d: r.d, ligne: li, seg: i, u: r.u };
          }
        });

        var texte;
        if (parcours.type === 'officiel') {
          texte = meilleur.d <= ECART_ALERTE_M ? 'Tu es sur la piste ✔' : 'Piste à ' + Math.round(meilleur.d) + ' m';
        } else {
          var l = lignes[0], reste = 0;
          if (l.length > 1 && meilleur.seg) {
            var a = l[meilleur.seg - 1], b = l[meilleur.seg];
            reste = dist(a, b) * (1 - meilleur.u);
            for (var j = meilleur.seg + 1; j < l.length; j++) reste += dist(l[j - 1], l[j]);
          }
          texte = 'Distance restante : ' + km(reste);
          if (meilleur.d > ECART_ALERTE_M) texte += ' — parcours à ' + Math.round(meilleur.d) + ' m';
        }
        info.textContent = texte;

        var dehors = meilleur.d > ECART_ALERTE_M;
        bandeau.classList.toggle('tg-alerte', dehors);
        if (dehors && !horsPiste && navigator.vibrate) navigator.vibrate([300, 150, 300]);
        horsPiste = dehors;
      }, function () {
        info.textContent = 'Position GPS indisponible : active la localisation.';
      }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 });
    } else {
      info.textContent = 'GPS non disponible sur cet appareil.';
    }
    suivi = { bandeau: bandeau, watchId: watchId, marqueur: function () { return moi; } };
  }

  function arreterSuivi() {
    if (!suivi) return;
    if (suivi.watchId != null) navigator.geolocation.clearWatch(suivi.watchId);
    var m = suivi.marqueur(); if (m) carte.removeLayer(m);
    if (suivi.bandeau.parentNode) suivi.bandeau.parentNode.removeChild(suivi.bandeau);
    if (calqueApercu) { carte.removeLayer(calqueApercu); calqueApercu = null; }
    suivi = null;
  }

  /* ---------- 8. Panneau « Parcours » ---------- */
  var panneau = null;

  function el(tag, classe) { var e = document.createElement(tag); if (classe) e.className = classe; return e; }

  function titreParcours(p) {
    return p.type === 'officiel' ? p.nom : 'Itinéraire de ' + (p.auteur || 'un membre') + ' – ' + (p.nom || 'sans nom');
  }

  function carteParcours(p) {
    var bloc = el('div', 'tg-item');
    var haut = el('div', 'tg-item-haut');
    if (p.type === 'officiel') {
      var pastille = el('span', 'tg-pastille'); pastille.style.background = p.couleur;
      haut.appendChild(pastille);
    }
    var t = el('div', 'tg-item-titre'); t.textContent = titreParcours(p);
    haut.appendChild(t);
    var sous = el('div', 'tg-item-sous');
    if (p.type === 'officiel') {
      sous.textContent = 'Piste officielle · ' + km(p.longueur);
    } else {
      var morceaux = [];
      if (p.distanceKm != null) morceaux.push(String(p.distanceKm).replace('.', ',') + ' km');
      if (p.dureeMin) morceaux.push(Math.floor(p.dureeMin / 60) + ' h ' + String(p.dureeMin % 60).padStart(2, '0'));
      if (p.date) morceaux.push(new Date(p.date).toLocaleDateString('fr-BE'));
      sous.textContent = morceaux.join(' · ');
    }
    var boutons = el('div', 'tg-item-boutons');
    var voir = el('button', 'tg-btn tg-btn-clair'); voir.textContent = 'Voir';
    voir.onclick = function () { fermerPanneau(); apercu(p); };
    var go = el('button', 'tg-btn'); go.textContent = 'Suivre ce parcours';
    go.onclick = function () { suivre(p); };
    boutons.appendChild(voir); boutons.appendChild(go);
    bloc.appendChild(haut); bloc.appendChild(sous); bloc.appendChild(boutons);
    return bloc;
  }

  function ouvrirPanneau() {
    if (panneau) return;
    panneau = el('div', 'tg-panneau');
    var fond = el('div', 'tg-fond'); fond.onclick = fermerPanneau;
    var feuille = el('div', 'tg-feuille');
    var fermer = el('button', 'tg-fermer'); fermer.textContent = '✕'; fermer.onclick = fermerPanneau;
    feuille.appendChild(fermer);

    // Pistes officielles
    var h1 = el('h2'); h1.textContent = 'Pistes officielles'; feuille.appendChild(h1);
    var expl = el('p', 'tg-expl');
    expl.textContent = 'Itinéraires équestres balisés (OpenStreetMap) dans la zone affichée sur la carte.';
    feuille.appendChild(expl);
    var chercher = el('button', 'tg-btn tg-large'); chercher.textContent = 'Chercher les pistes autour de la carte';
    var listeOff = el('div');
    feuille.appendChild(chercher); feuille.appendChild(listeOff);
    function afficherOfficielles() {
      listeOff.innerHTML = '';
      pistesOfficielles.forEach(function (p) { listeOff.appendChild(carteParcours(p)); });
    }
    afficherOfficielles();
    chercher.onclick = function () {
      if (carte.getZoom() < ZOOM_MINI_RECHERCHE) {
        listeOff.innerHTML = ''; var m = el('p', 'tg-expl');
        m.textContent = 'Zoome un peu plus sur la carte (zone trop grande), puis réessaie.';
        listeOff.appendChild(m); return;
      }
      chercher.disabled = true; chercher.textContent = 'Recherche en cours…';
      chercherPistesOfficielles().then(function (liste) {
        pistesOfficielles = liste;
        afficherOfficielles();
        if (!liste.length) {
          var m = el('p', 'tg-expl'); m.textContent = 'Aucune piste balisée dans cette zone.'; listeOff.appendChild(m);
        }
      }).catch(function () {
        listeOff.innerHTML = ''; var m = el('p', 'tg-expl');
        m.textContent = 'Recherche impossible pour le moment (connexion ?). Réessaie dans un instant.';
        listeOff.appendChild(m);
      }).then(function () {
        chercher.disabled = false; chercher.textContent = 'Chercher les pistes autour de la carte';
      });
    };

    // Itinéraires des membres
    var h2 = el('h2'); h2.textContent = 'Itinéraires des membres'; feuille.appendChild(h2);
    var listeMembres = el('div');
    var attente = el('p', 'tg-expl'); attente.textContent = 'Chargement…';
    listeMembres.appendChild(attente);
    feuille.appendChild(listeMembres);
    lireItinerairesMembres().then(function (liste) {
      listeMembres.innerHTML = '';
      if (!liste.length) {
        var m = el('p', 'tg-expl');
        m.textContent = 'Aucun itinéraire partagé pour l\'instant. Pars avec ton cheval et partage le tien !';
        listeMembres.appendChild(m);
      }
      liste.forEach(function (p) { p.type = 'membre'; listeMembres.appendChild(carteParcours(p)); });
    }).catch(function () {
      listeMembres.innerHTML = '';
      var m = el('p', 'tg-expl'); m.textContent = 'Impossible de charger les itinéraires des membres.';
      listeMembres.appendChild(m);
    });

    var copy = el('p', 'tg-copy'); copy.textContent = 'Pistes : © OpenStreetMap · Tagada © Ducoeur J.';
    feuille.appendChild(copy);

    panneau.appendChild(fond); panneau.appendChild(feuille);
    document.body.appendChild(panneau);
  }

  function fermerPanneau() {
    if (panneau && panneau.parentNode) panneau.parentNode.removeChild(panneau);
    panneau = null;
  }

  function notifier(texte) {
    var n = el('div', 'tg-toast'); n.textContent = texte;
    document.body.appendChild(n);
    setTimeout(function () { if (n.parentNode) n.parentNode.removeChild(n); }, 3500);
  }

  /* ---------- 9. Styles ---------- */
  function styles() {
    var css = [
      '.tg-ctrl{background:' + COULEURS.vert + ';color:#fff;font-weight:700;font-size:15px;padding:10px 14px;border:none;border-radius:10px;box-shadow:0 2px 6px rgba(0,0,0,.3);cursor:pointer}',
      '.tg-panneau{position:fixed;inset:0;z-index:5000}',
      '.tg-fond{position:absolute;inset:0;background:rgba(0,0,0,.4)}',
      '.tg-feuille{position:absolute;left:0;right:0;bottom:0;max-height:85vh;overflow-y:auto;background:' + COULEURS.creme + ';border-radius:18px 18px 0 0;padding:18px 16px 28px;font-family:inherit;color:' + COULEURS.brun + '}',
      '.tg-feuille h2{font-size:20px;margin:18px 0 6px}',
      '.tg-fermer{position:absolute;top:10px;right:12px;background:none;border:none;font-size:22px;color:' + COULEURS.brun + '}',
      '.tg-expl{font-size:15px;margin:4px 0 10px}',
      '.tg-btn{background:' + COULEURS.vert + ';color:#fff;border:none;border-radius:10px;padding:10px 14px;font-size:15px;font-weight:700;cursor:pointer}',
      '.tg-btn:disabled{opacity:.6}',
      '.tg-btn-clair{background:#fff;color:' + COULEURS.brun + ';border:2px solid ' + COULEURS.brun + '}',
      '.tg-large{width:100%;margin-bottom:10px}',
      '.tg-item{background:#fff;border-radius:12px;padding:12px;margin:8px 0;box-shadow:0 1px 3px rgba(0,0,0,.12)}',
      '.tg-item-haut{display:flex;align-items:center;gap:8px}',
      '.tg-item-titre{font-weight:700;font-size:16px}',
      '.tg-item-sous{font-size:14px;opacity:.8;margin:4px 0 10px}',
      '.tg-item-boutons{display:flex;gap:8px}',
      '.tg-item-boutons .tg-btn{flex:1}',
      '.tg-pastille{width:16px;height:16px;border-radius:50%;border:2px solid ' + COULEURS.violet + ';flex:none}',
      '.tg-copy{font-size:12px;opacity:.7;margin-top:16px;text-align:center}',
      '.tg-bandeau{position:fixed;top:10px;left:10px;right:10px;z-index:4000;background:' + COULEURS.vert + ';color:#fff;border-radius:14px;padding:12px;box-shadow:0 3px 10px rgba(0,0,0,.3)}',
      '.tg-bandeau.tg-alerte{background:' + COULEURS.rouge + '}',
      '.tg-bandeau-titre{font-weight:700;font-size:15px}',
      '.tg-bandeau-info{font-size:20px;font-weight:700;margin:6px 0 10px}',
      '.tg-toast{position:fixed;left:50%;bottom:90px;transform:translateX(-50%);z-index:6000;background:' + COULEURS.brun + ';color:#fff;padding:12px 16px;border-radius:10px;font-size:15px;max-width:90%;text-align:center}'
    ].join('\n');
    var s = document.createElement('style'); s.textContent = css; document.head.appendChild(s);
  }

  /* ---------- 10. Installation du bouton « Parcours » sur la carte ---------- */
  function installer() {
    styles();
    var Controle = L.Control.extend({
      options: { position: 'topleft' },
      onAdd: function () {
        var b = L.DomUtil.create('button', 'tg-ctrl');
        b.textContent = '🐴 Parcours';
        L.DomEvent.disableClickPropagation(b);
        L.DomEvent.on(b, 'click', ouvrirPanneau);
        return b;
      }
    });
    // la carte n'est pas forcément prête tout de suite
    setTimeout(function () { new Controle().addTo(carte); }, 0);
  }

  /* ---------- Accès depuis app.js ---------- */
  window.TagadaParcours = {
    ouvrir: ouvrirPanneau,
    partager: partager,
    suivre: suivre,
    arreter: arreterSuivi
  };
})();
