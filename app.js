/* PV Ertrag Italia – Ertragssimulation, GME-Preisvarianten, Wirtschaftlichkeit, Bericht */
(() => {
'use strict';

const D2R = Math.PI / 180;
const MONTHS = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
const MONTHS_LONG = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const SCEN = {
  own:  { label: 'A · Eigene Preise',     short: 'Eigene Preise',    token: '--s-own' },
  hist: { label: 'B · Durchschnitt GME',  short: 'Ø GME',            token: '--s-hist' },
  base: { label: 'C · Prognose Basis',    short: 'Prognose Basis',   token: '--s-base' },
  low:  { label: 'C · Prognose Niedrig',  short: 'Prognose Niedrig', token: '--s-low' },
  high: { label: 'C · Prognose Hoch',     short: 'Prognose Hoch',    token: '--s-high' }
};
const MOUNT_LABEL = { fixed: 'Fest montiert', sat: '1-Achs-Tracker (horizontal)', dat: '2-Achs-Tracker' };
/* Modultemperatur nach Faiman: T = Tluft + G / (U0 + U1 · Wind). Freistehend = PVGIS-Werte, Dach als Näherung */
const MONTAGE = {
  open: { label: 'Freistehend', U0: 26.9, U1: 6.2 },
  roof: { label: 'Dach aufgeständert', U0: 22, U1: 4.5 },
  integrated: { label: 'Dachintegriert', U0: 16, U1: 2 }
};
/* Modulbelegung je Reihe/Tisch: Anzahl elektrisch getrennter Streifen über die Tischhöhe
   (Halbzellen hochkant: 2 je Modul, quer: 3 Bypass-Strings je Modul) */
const ROW_LAYOUT = { '1P': ['1 Modul hochkant (1P)', 2], '2P': ['2 Module hochkant (2P)', 4], '3P': ['3 Module hochkant (3P)', 6],
  '2L': ['2 Module quer (2L)', 6], '3L': ['3 Module quer (3L)', 9], '4L': ['4 Module quer (4L)', 12] };

const lastFullYear = new Date().getFullYear() - 1;
const DEFAULTS = {
  name: 'Beispielanlage Bozen', lat: 46.49835, lon: 11.35476,
  kwp: 100, acKw: 90, mount: 'fixed', tilt: 30, azim: 0,
  axisAz: 0, maxRot: 55, backtrack: true, gcr: 0.4, trkWidth: 2.38, trkPitch: 5.95,
  montage: 'open', gamma: -0.30, bifi: 0, albedo: 0.2,
  cellTech: 'topcon', bifFactor: 75,
  bifType: 'mono', groundType: 'grass', bifSetup: 'roofFlush', bifHeight: 0.12, bifGcr: 0.9,
  lossMode: 'pvgis', sysLoss: 14, horizon: true, wSource: 'sarah', pvgisProxy: '', satCorr: true, snow: true, rowLayout: '2P', ll200: 3,
  refMode: 'off', refYear: lastFullYear, refApply: false, refMonthly: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  lossShade: 0, lossSoil: 2, lossDc: 3, invEff: 97.5, lossAc: 1, avail: 99,
  wFrom: 2005, wTo: 2023,
  startYear: new Date().getFullYear() + 1, life: 25, capexKwp: 850, opexKwp: 15, opexEsc: 2, disc: 5,
  arrays: [{ name: 'Süddach', kwp: 100, tilt: 30, azim: 0 }],
  deg: 0.4, lid: 1, invRepl: 50, invReplYear: 13, selfShare: 0, retail: 0.25, retailEsc: 2,
  ownMode: 'flat', ownFlat: 100, ownMonthly: [110, 105, 95, 85, 85, 95, 105, 105, 100, 100, 110, 115], ownEsc: 0,
  histFrom: 2023, histTo: 2025, histEsc: 0,
  fHighP0: 125, fHighPL: 105, fBaseP0: 105, fBasePL: 80, fLowP0: 90, fLowPL: 55, fYears: 8, fInfl: 2,
  capture: 0.90, captureDecl: 0.005, zoneAdj: 0, fee: 0, mainScen: 'hist'
};

/* ---------------- Speicher ---------------- */
const store = {
  get(k, fb) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : fb; } catch { return fb; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* voll oder gesperrt */ } }
};

/* Zustand vervollständigen; ältere Projekte (eine Ausrichtung) in Dachflächen umwandeln */
function normalize(st) {
  const s = Object.assign({}, DEFAULTS, st);
  s.ownMonthly = [...s.ownMonthly];
  s.refMonthly = Array.from({ length: 12 }, (_, i) => +(s.refMonthly || [])[i] || 0);
  if (st.rowLayout == null && st.bifType !== 'bifi' && st.bifType != null) {
    // frühere Stände: Aufstellung wirkte nur auf den Bifazial-Ertrag. Monofaziale Anlagen ohne
    // ausdrückliche Wahl als dachparallel übernehmen, damit keine Reihenverschattung entsteht.
    s.bifSetup = 'roofFlush'; s.bifHeight = 0.12; s.bifGcr = 0.9;
  }
  if (!Array.isArray(st.arrays) || !st.arrays.length) s.arrays = [{ name: 'Dachfläche 1', kwp: s.kwp, tilt: s.tilt, azim: s.azim }];
  if (!st.lossMode) { s.lossMode = 'pvgis'; s.sysLoss = 14; s.horizon = true; s.wFrom = 2005; s.wTo = 2023; }
  if (st.bifType == null) {
    s.bifType = st.bifi > 0 ? 'manual' : 'mono';
    s.groundType = (st.albedo == null || +st.albedo === 0.2) ? 'grass' : 'custom';
  }
  if (st.cellTech == null) {
    // ältere Stände: Technologie aus dem früheren Modultyp bzw. Temperaturkoeffizienten ableiten
    if (['perc', 'topcon', 'hjt'].includes(s.bifType)) { s.cellTech = s.bifType; s.bifType = 'bifi'; }
    else s.cellTech = (st.gamma == null || +st.gamma === -0.30) ? 'topcon' : 'custom';
  }
  if (st.trkPitch == null && s.gcr > 0) s.trkPitch = +(s.trkWidth / s.gcr).toFixed(2);
  s.arrays = s.arrays.map(a => ({ name: a.name || '', kwp: +a.kwp || 0, tilt: +a.tilt || 0, azim: +a.azim || 0 }));
  return s;
}
let S = normalize(store.get('pv.current', {}));
const totalKwp = () => S.mount === 'fixed' ? S.arrays.reduce((a, r) => a + r.kwp, 0) : S.kwp;
let PRICES = store.get('pv.prices', null) || JSON.parse(JSON.stringify(window.GME_PUN_MONTHLY));
let SIM = null;        // Ergebnis der Ertragssimulation
let ECON = null;       // Ergebnis Wirtschaftlichkeit
let LOC = { name: '', region: '', zone: '', country: 'it', elevation: null };
const weatherCache = new Map();

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const nf = (d = 0) => new Intl.NumberFormat('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d });
const fmt = (v, d = 0) => (v == null || !isFinite(v)) ? '–' : nf(d).format(v);
const eur = (v, d = 0) => fmt(v, d) + ' €';
const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

function toast(msg, ms = 2600) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toast._t); toast._t = setTimeout(() => { t.hidden = true; }, ms);
}

/* ---------------- Formular-Bindung ---------------- */
function readInputs() {
  $$('[data-k]').forEach(el => {
    const k = el.dataset.k;
    if (el.type === 'checkbox') S[k] = el.checked;
    else if (el.type === 'number' || typeof DEFAULTS[k] === 'number') { const v = parseFloat(el.value); S[k] = isFinite(v) ? v : DEFAULTS[k]; }
    else S[k] = el.value;
  });
  // Temperaturkoeffizient ist immer negativ (falls ohne Minus eingegeben)
  if (S.gamma > 0) { S.gamma = -S.gamma; const gi = $('[data-k=gamma]'); if (gi) gi.value = S.gamma; }
  $$('#ownMonthly input').forEach((el, i) => { const v = parseFloat(el.value); S.ownMonthly[i] = isFinite(v) ? v : 0; });
  $$('#refMonthly input').forEach((el, i) => { const v = parseFloat(el.value); S.refMonthly[i] = isFinite(v) && v > 0 ? v : 0; });
  $$('#arrayList .arr-row').forEach((row, i) => {
    const a = S.arrays[i]; if (!a) return;
    a.name = row.querySelector('[data-a=name]').value;
    for (const k of ['kwp', 'tilt', 'azim']) { const v = parseFloat(row.querySelector(`[data-a=${k}]`).value); a[k] = isFinite(v) ? v : 0; }
  });
  if (S.mount === 'fixed') {
    S.kwp = +totalKwp().toFixed(3);
    const big = S.arrays.reduce((b, a) => a.kwp > b.kwp ? a : b, S.arrays[0]);
    S.tilt = big.tilt; S.azim = big.azim;   // Hauptausrichtung (für Kompatibilität)
    const kIn = $('[data-k=kwp]'); if (kIn) kIn.value = S.kwp;
  }
  updateArraySum();
  deriveBifacial();
}

/* ---------------- Untergrund (Albedo) und Bifazial-Mehrertrag ---------------- */
const GROUND = {
  grass: ['Wiese, grün', 0.20], grassDry: ['Wiese, im Sommer trocken', 0.25], soil: ['Erde / Acker', 0.15],
  gravel: ['Kies / Schotter, hell', 0.30], gravelWhite: ['Weißer Kies / Marmorsplitt', 0.45], concrete: ['Beton', 0.30],
  tiles: ['Ziegeldach', 0.20], metal: ['Blech- / Sandwichdach', 0.35], bitumen: ['Bitumen / Dachpappe', 0.10],
  roofGravel: ['Flachdach mit Kies', 0.25], membrane: ['Helle Dachfolie', 0.55], custom: ['Eigener Wert', null]
};
/* Zelltechnologie: [Bezeichnung, Temp.-Koeffizient Pmax %/K, Bifazialität %, Wirkungsgradverlust bei 200 W/m² in %]
   – typische Datenblattwerte */
const CELL = {
  perc: ['PERC', -0.35, 70, 3.5], topcon: ['TOPCon', -0.30, 80, 3], hjt: ['HJT / Heterojunction', -0.25, 85, 2.5],
  cdte: ['Dünnschicht CdTe', -0.28, 0, 2], custom: ['Eigene Werte (Datenblatt)', null, null, null]
};
const BIF_TYPE = { mono: 'Monofazial', bifi: 'Bifazial', manual: 'Bifazial' };
const cellBifaciality = () => { const c = CELL[S.cellTech] || CELL.topcon; return (c[2] != null ? c[2] : S.bifFactor) / 100; };
const BIF_SETUP = { roofFlush: { h: 0.12, gcr: 0.9 }, flatRack: { h: 0.3, gcr: 0.6 }, field: { h: 0.8, gcr: 0.45 }, agri: { h: 2.5, gcr: 0.3 } };
/* Rückseiten-Sichtfaktor (vereinfachtes Modell, kalibriert an veröffentlichten Messwerten):
   höher über dem Boden und weitere Reihen -> mehr reflektiertes Licht auf der Rückseite */
function bifView() {
  const h = Math.max(0, S.bifHeight);
  const gcr = S.mount === 'fixed' ? S.bifGcr : S.mount === 'sat' ? S.gcr : 0.25;
  return { h, gcr, vf: 0.63 * (1 - Math.exp(-h / 0.6)) * Math.pow(Math.max(0, 1 - Math.min(gcr, 1)), 0.7) };
}
function deriveBifacial() {
  const g = GROUND[S.groundType];
  if (g && g[1] != null) { S.albedo = g[1]; const a = $('[data-k=albedo]'); if (a) a.value = S.albedo; }
  // Zelltechnologie -> Temperaturkoeffizient
  const c = CELL[S.cellTech] || CELL.topcon;
  if (c[1] != null) { S.gamma = c[1]; const gi = $('[data-k=gamma]'); if (gi) gi.value = S.gamma; }
  if (c[3] != null) { S.ll200 = c[3]; const li = $('[data-k=ll200]'); if (li) li.value = S.ll200; }
  const ti = $('#techInfo');
  if (ti) ti.textContent = c[1] != null ? `Temp.-Koeffizient ${fmt(c[1], 2)} %/K` + (c[2] ? ` · Bifazialität ${fmt(c[2])} %` : '') + ` · Schwachlicht −${fmt(c[3], 1)} %` : '';
  if (S.bifType === 'mono') S.bifi = 0;
  else if (S.bifType === 'bifi') {
    const v = bifView(), phi = cellBifaciality();
    S.bifi = +(phi * S.albedo * v.vf * 100).toFixed(1);
    const r = $('#bifResult');
    if (r) r.innerHTML = phi > 0
      ? `Berechnet: Bifazial-Mehrertrag <b>${fmt(S.bifi, 1)} %</b> = Bifazialität ${fmt(phi * 100)} % × Albedo ${fmt(S.albedo, 2)} × Rückseiten-Faktor ${fmt(v.vf, 2)} (Höhe ${fmt(v.h, 2)} m, GCR ${fmt(v.gcr, 2)})`
      : `Dünnschicht-Module (CdTe) sind nicht bifazial – Mehrertrag <b>0 %</b>.`;
  }
  const b = $('[data-k=bifi]'); if (b && S.bifType !== 'manual') b.value = S.bifi;
  const info = $('#albedoInfo');
  if (info) info.textContent = S.groundType === 'custom' ? '' : `Albedo ${fmt(S.albedo, 2)}`;
  const lbl = $('#bifHeightLbl'), hint = $('#bifHeightHint');
  if (lbl) lbl.textContent = S.mount === 'fixed' ? 'Bodenabstand Modulunterkante (m)' : 'Achshöhe über Boden (m)';
  if (hint) hint.textContent = S.mount === 'fixed' ? 'Dachparallel ≈ 0,1 · Flachdach 0,2–0,4 · Freifläche 0,5–1 · Agri-PV 2–4'
    : S.mount === 'sat' ? 'Tracker meist 1,3–2,0 m; GCR kommt aus den Tracker-Feldern' : '2-Achs-Tracker meist 2–4 m';
}

/* ---------------- Dachflächen-Editor ---------------- */
function dirText(az) {
  const d = ['Süd', 'Südwest', 'West', 'Nordwest', 'Nord', 'Nordost', 'Ost', 'Südost'];
  return d[((Math.round(az / 45) % 8) + 8) % 8];
}
function buildArrays() {
  const list = $('#arrayList'); list.innerHTML = '';
  S.arrays.forEach((a, i) => {
    const row = document.createElement('div'); row.className = 'arr-row';
    row.innerHTML = `
      <label class="arr-name">Bezeichnung<input data-a="name" id="arr-name-${i}" type="text" value="${String(a.name).replace(/"/g, '&quot;')}"></label>
      <label>kWp<input data-a="kwp" id="arr-kwp-${i}" type="number" step="0.1" min="0" inputmode="decimal" value="${a.kwp}"></label>
      <label>Neigung °<input data-a="tilt" id="arr-tilt-${i}" type="number" step="1" min="0" max="90" inputmode="decimal" value="${a.tilt}"></label>
      <label>Azimut °<input data-a="azim" id="arr-azim-${i}" type="number" step="1" min="-180" max="180" value="${a.azim}"></label>
      <button type="button" class="arr-del" title="Fläche entfernen" aria-label="Fläche entfernen" ${S.arrays.length < 2 ? 'disabled' : ''}>×</button>
      <div class="arr-dir">${dirText(a.azim)} · ${fmt(a.tilt)}° geneigt</div>`;
    row.querySelector('.arr-del').addEventListener('click', () => {
      readInputs(); S.arrays.splice(i, 1); buildArrays(); readInputs(); saveCurrent(); drawOrientation();
    });
    $$('input', row).forEach(inp => inp.addEventListener('change', () => {
      readInputs(); saveCurrent(); drawOrientation();
      row.querySelector('.arr-dir').textContent = `${dirText(S.arrays[i].azim)} · ${fmt(S.arrays[i].tilt)}° geneigt`;
    }));
    list.appendChild(row);
  });
  updateArraySum();
}
function updateGcrGap() {
  const el = $('#gcrGap'); if (!el) return;
  const gap = S.trkPitch - S.trkWidth;
  el.textContent = gap > 0 ? `Freier Gang zwischen den Reihen (Tracker waagrecht): ${fmt(gap, 2)} m` : 'Reihenabstand muss größer als die Modulbreite sein';
}
function updateArraySum() {
  const el = $('#arraySum'); if (!el) return;
  el.textContent = `Summe ${fmt(totalKwp(), 1)} kWp`;
  const r = S.acKw > 0 ? totalKwp() / S.acKw : null;
  $('#dcac').textContent = r ? fmt(r, 2) : '–';
}
function writeInputs() {
  $$('[data-k]').forEach(el => {
    const k = el.dataset.k; if (!(k in S)) return;
    if (el.type === 'checkbox') el.checked = !!S[k];
    else el.value = S[k];
  });
  $$('#ownMonthly input').forEach((el, i) => { el.value = S.ownMonthly[i]; });
  $$('#refMonthly input').forEach((el, i) => { el.value = S.refMonthly[i] || ''; });
  updateGcrGap();
  updateVisibility();
}
function updateVisibility() {
  const m = S.mount;
  $$('.m-fixed').forEach(e => e.hidden = m !== 'fixed');
  $$('.m-sat').forEach(e => e.hidden = m !== 'sat');
  $$('.m-trk').forEach(e => e.hidden = m === 'fixed');
  $$('.lm-pvgis').forEach(e => e.hidden = S.lossMode !== 'pvgis');
  const bAuto = S.bifType === 'bifi';
  $$('.tc-custom').forEach(e => e.hidden = S.cellTech !== 'custom' || (e.classList.contains('tc-bif') && S.bifType !== 'bifi'));
  $$('.bf-auto').forEach(e => e.hidden = !bAuto || (e.classList.contains('bf-fixed') && m !== 'fixed'));
  $$('.bf-man').forEach(e => e.hidden = S.bifType !== 'manual');
  $$('.bf-custom').forEach(e => e.hidden = S.groundType !== 'custom');
  deriveBifacial();
  $$('.lm-detail').forEach(e => e.hidden = S.lossMode === 'pvgis');
  const rowsOn = (m === 'fixed' && S.bifSetup !== 'roofFlush') || m === 'sat';
  $$('.row-gcr').forEach(e => e.hidden = m !== 'fixed' || (S.bifSetup === 'roofFlush' && S.bifType !== 'bifi'));
  $$('.row-layout').forEach(e => e.hidden = !rowsOn);
  $$('.ref-on').forEach(e => e.hidden = S.refMode === 'off');
  $$('.ws-sarah').forEach(e => e.hidden = S.wSource !== 'sarah');
  $$('.ws-era5').forEach(e => e.hidden = S.wSource !== 'era5');
  $$('.ref-meas').forEach(e => e.hidden = S.refMode !== 'measured');
  $('.own-flat').hidden = S.ownMode !== 'flat';
  $('.own-monthly').hidden = S.ownMode !== 'monthly';
}
function saveCurrent() { store.set('pv.current', S); }

/* ---------------- Tabs ---------------- */
function showTab(name) {
  $$('.tab').forEach(t => t.classList.toggle('active', t.dataset.tab === name));
  $$('.view').forEach(v => v.classList.toggle('active', v.id === 'view-' + name));
  window.scrollTo(0, 0);
  if (name === 'anlage' && map) setTimeout(() => map.invalidateSize(), 50);
  if (name === 'bericht') setTimeout(() => { renderReportMap(); Object.values(charts).forEach(c => c && c.resize()); }, 60);
  try { history.replaceState(null, '', '#' + name); } catch { }
}

/* ---------------- Karte ---------------- */
let map, marker, orientLine, rMap, rMarker;
function tileLayers() {
  return {
    'Karte': L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }),
    'Satellit': L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, attribution: 'Esri World Imagery' })
  };
}
const pinIcon = () => L.divIcon({ className: '', html: '<div class="sun-pin"></div>', iconSize: [22, 22], iconAnchor: [11, 11] });

function initMap() {
  const layers = tileLayers();
  map = L.map('map', { center: [S.lat, S.lon], zoom: 13, layers: [layers['Satellit']] });
  L.control.layers(layers, null, { position: 'topright' }).addTo(map);
  marker = L.marker([S.lat, S.lon], { draggable: true, icon: pinIcon() }).addTo(map);
  marker.on('dragend', () => { const p = marker.getLatLng(); setLocation(p.lat, p.lng, false); });
  map.on('click', e => setLocation(e.latlng.lat, e.latlng.lng, false));
  map.on('zoomend moveend', drawOrientation);
  drawOrientation();
}
function drawOrientation() {
  if (!map) return;
  if (orientLine) { map.removeLayer(orientLine); orientLine = null; }
  const c = map.latLngToContainerPoint([S.lat, S.lon]);
  const col = css('--sun') || '#e09a12';
  if (S.mount === 'fixed') {
    // ein Pfeil je Dachfläche, Länge nach Leistungsanteil
    const tot = totalKwp() || 1;
    const lines = S.arrays.filter(a => a.kwp > 0).map(a => {
      const A = (a.azim + 180) * D2R, len = 40 + 50 * a.kwp / tot;
      const p = L.point(c.x + len * Math.sin(A), c.y - len * Math.cos(A));
      return [[S.lat, S.lon], map.containerPointToLatLng(p)];
    });
    orientLine = L.polyline(lines, { color: col, weight: 4, dashArray: '2 8', lineCap: 'round' }).addTo(map);
  } else if (S.mount === 'sat') {
    const A = S.axisAz * D2R;
    const p1 = L.point(c.x + 70 * Math.sin(A), c.y - 70 * Math.cos(A));
    const p2 = L.point(c.x - 70 * Math.sin(A), c.y + 70 * Math.cos(A));
    orientLine = L.polyline([map.containerPointToLatLng(p2), map.containerPointToLatLng(p1)], { color: col, weight: 4 }).addTo(map);
  }
}
function setLocation(lat, lon, pan = true) {
  S.lat = +(+lat).toFixed(5); S.lon = +(+lon).toFixed(5);
  $('#lat').value = S.lat; $('#lon').value = S.lon;
  if (marker) marker.setLatLng([S.lat, S.lon]);
  if (pan && map) map.setView([S.lat, S.lon], Math.max(map.getZoom(), 14));
  drawOrientation(); saveCurrent(); reverseGeocode();
}

let revTimer;
function reverseGeocode() {
  clearTimeout(revTimer);
  revTimer = setTimeout(async () => {
    $('#locName').textContent = 'Ort wird ermittelt …';
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=10&accept-language=de&lat=${S.lat}&lon=${S.lon}`);
      const j = await r.json(); const a = j.address || {};
      LOC.name = a.city || a.town || a.village || a.municipality || a.county || '';
      LOC.region = a.state || '';
      LOC.country = a.country_code || '';
      LOC.zone = window.IT_ZONES[LOC.region] || '';
      if (!LOC.zone && LOC.region.startsWith('Trentino')) LOC.zone = 'NORD';
    } catch { LOC.name = ''; LOC.region = ''; LOC.zone = ''; LOC.country = ''; }
    renderLoc();
  }, 500);
}
function renderLoc() {
  const nm = [LOC.name, LOC.region].filter(Boolean).join(', ');
  $('#locName').textContent = nm || `${fmt(S.lat, 4)}° N, ${fmt(S.lon, 4)}° O`;
  const z = $('#locZone');
  if (LOC.country && LOC.country !== 'it') { z.textContent = 'Außerhalb Italiens'; z.classList.add('warn'); }
  else { z.textContent = LOC.zone ? 'Marktzone ' + LOC.zone : 'Marktzone –'; z.classList.remove('warn'); }
  renderLocTable();
}

/* Ortssuche (Nominatim, auf Italien beschränkt) */
async function searchPlace(q) {
  const ul = $('#searchResults'); ul.innerHTML = '<li>Suche …</li>'; ul.hidden = false;
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&countrycodes=it&limit=6&accept-language=de&q=${encodeURIComponent(q)}`);
    const list = await r.json();
    ul.innerHTML = '';
    if (!list.length) { ul.innerHTML = '<li>Kein Treffer in Italien.</li>'; return; }
    list.forEach(it => {
      const li = document.createElement('li'); li.textContent = it.display_name;
      li.onclick = () => { ul.hidden = true; setLocation(+it.lat, +it.lon, true); };
      ul.appendChild(li);
    });
  } catch { ul.innerHTML = '<li>Suche nicht erreichbar. Bitte Koordinaten direkt eingeben.</li>'; }
}

/* ---------------- Wetterdaten PVGIS-SARAH3 (über den eigenen PVGIS-Vermittler) ----------------
   PVGIS lässt keine Browser-Abfragen zu; der Cloudflare Worker (worker/pvgis-proxy.js) reicht die
   Daten durch. Es sind dieselben Stundenwerte, mit denen PVGIS selbst rechnet. */
const SARAH_Y1 = 2005, SARAH_Y2 = 2023;
function proxyUrl(params) {
  const u = new URL(S.pvgisProxy.trim());
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  return u.toString();
}
async function proxyFetch(params) {
  let r;
  try { r = await fetch(proxyUrl(params)); } catch (e) { throw new Error('PVGIS-Vermittler nicht erreichbar'); }
  if (!r.ok) {
    let msg = 'Fehler ' + r.status; try { msg = (await r.json()).error || msg; } catch { /* kein JSON */ }
    throw new Error(msg);
  }
  return r;
}
async function loadSarah(lat, lon, y1, y2) {
  const key = `sarah,${lat.toFixed(4)},${lon.toFixed(4)},${y1},${y2}`;
  if (weatherCache.has(key)) return weatherCache.get(key);
  const txt = await (await proxyFetch({ type: 'hourly', lat: lat.toFixed(4), lon: lon.toFixed(4), startyear: y1, endyear: y2 })).text();
  const w = { t: [], ghi: [], bh: [], dhi: [], ta: [], ws: [], snowfall: null, snowDepth: null, elevation: null, model: 'sarah3', y1, y2, end: `${y2}-12-31` };
  const em = txt.match(/Elevation \(m\):\s*([-\d.]+)/);
  if (em) w.elevation = +em[1];
  for (const line of txt.split('\n')) {
    if (!/^\d{8}:\d{4},/.test(line)) continue;
    const f = line.split(',');
    const tm = f[0];
    const t = Date.UTC(+tm.slice(0, 4), +tm.slice(4, 6) - 1, +tm.slice(6, 8), +tm.slice(9, 11), +tm.slice(11, 13)) / 1000;
    const gb = +f[1], gd = +f[2];
    // PVGIS-Zeitstempel = Zeitpunkt des Werts; simulate() rechnet den Sonnenstand 30 min vor t
    w.t.push(t + 1800); w.bh.push(gb); w.dhi.push(gd); w.ghi.push(gb + gd); w.ta.push(+f[5]); w.ws.push(+f[6]);
  }
  if (w.t.length < 24 * 300) throw new Error('PVGIS lieferte keine Stundenwerte');
  weatherCache.set(key, w);
  return w;
}
/* Schneefall und Schneehöhe (nur für das Schneemodell) von Open-Meteo, auf die PVGIS-Stunden gelegt */
async function addSnow(w, lat, lon) {
  const base = `https://archive-api.open-meteo.com/v1/archive?latitude=${lat}&longitude=${lon}` +
    `&start_date=${w.y1}-01-01&end_date=${w.y2}-12-31&hourly=snowfall,snow_depth&timeformat=unixtime&timezone=GMT`;
  let r = await fetch(base + '&models=era5');
  if (r.status === 400) r = await fetch(base);
  if (!r.ok) throw new Error('Schneedaten nicht erreichbar (' + r.status + ')');
  const h = (await r.json()).hourly;
  if (!h || !h.time) throw new Error('keine Schneedaten');
  const idx = new Map(h.time.map((t, i) => [t, i]));
  w.snowfall = []; w.snowDepth = [];
  for (const t of w.t) {
    // Open-Meteo-Stunde endet zur vollen Stunde nach dem PVGIS-Zeitpunkt
    const i = idx.get(Math.ceil((t - 1800) / 3600) * 3600);
    w.snowfall.push(i == null ? 0 : h.snowfall[i] || 0);
    w.snowDepth.push(i == null ? null : h.snow_depth[i]);
  }
}
/* Horizontprofil wie in PVGIS (Gradwerte je Kompassrichtung, 0 = Nord) */
async function loadPvgisHorizon(lat, lon) {
  const key = 'pv.horP.' + `${lat.toFixed(4)},${lon.toFixed(4)}`;
  const stored = store.get(key, null);
  if (stored) return stored;
  const j = await (await proxyFetch({ type: 'horizon', lat: lat.toFixed(4), lon: lon.toFixed(4) })).json();
  const pr = j.outputs && j.outputs.horizon_profile;
  if (!pr || pr.length < 8) throw new Error('kein Horizontprofil');
  // PVGIS: A = −180 (Nord) … 0 (Süd) … +180 (Nord); Kompass = A + 180; letzter Wert doppelt
  const hor = pr.slice(0, -1).map(x => +x.H_hor);
  store.set(key, hor);
  return hor;
}

/* ---------------- Wetterdaten (Open-Meteo, ERA5) ---------------- */
async function loadWeather(lat, lon, y1, y2) {
  const key = `${lat.toFixed(3)},${lon.toFixed(3)},${y1},${y2}`;
  if (weatherCache.has(key)) return weatherCache.get(key);
  let end = `${y2}-12-31`;
  const maxEnd = new Date(Date.now() - 7 * 864e5);
  if (new Date(end) > maxEnd) end = maxEnd.toISOString().slice(0, 10);
  // ERA5 ausdrücklich anfordern: dazu passt die Satelliten-Korrektur (sat-korrektur.js)
  const base = `https://archive-api.open-meteo.com/v1/archive?latitude=${lat}&longitude=${lon}` +
    `&start_date=${y1}-01-01&end_date=${end}&hourly=shortwave_radiation,direct_radiation,diffuse_radiation,temperature_2m,wind_speed_10m,snowfall,snow_depth` +
    `&wind_speed_unit=ms&timeformat=unixtime&timezone=GMT`;
  let r = await fetch(base + '&models=era5'), model = 'era5';
  if (r.status === 400) { r = await fetch(base); model = 'best_match'; }
  if (!r.ok) {
    let reason = ''; try { reason = (await r.json()).reason || ''; } catch { /* keine Details */ }
    throw new Error('Wetterdienst antwortet mit Fehler ' + r.status + (reason ? ' (' + reason + ')' : ''));
  }
  const j = await r.json();
  if (!j.hourly) throw new Error(j.reason || 'Keine Wetterdaten erhalten');
  const h = j.hourly;
  const w = {
    t: h.time, ghi: h.shortwave_radiation, bh: h.direct_radiation, dhi: h.diffuse_radiation, ta: h.temperature_2m,
    ws: h.wind_speed_10m || null, snowfall: h.snowfall || null, snowDepth: h.snow_depth || null,
    elevation: j.elevation, model, y1, y2: +end.slice(0, 4), end
  };
  weatherCache.set(key, w);
  return w;
}

/* ---------------- Berghorizont aus Geländedaten (Copernicus DEM über Open-Meteo) ---------------- */
const HOR_STEP = 15;                       // Azimutschritt in Grad (Kompass, 0 = Nord)
const HOR_DIST = [0.2, 0.4, 0.7, 1, 1.5, 2, 3, 4, 5, 7, 10, 14, 20, 30]; // km (337 Punkte = 4 Abfragen)
const horizonCache = new Map();
async function loadHorizon(lat, lon, onWait) {
  const key = `${lat.toFixed(4)},${lon.toFixed(4)}`;
  if (horizonCache.has(key)) return horizonCache.get(key);
  const stored = store.get('pv.hor.' + key, null);
  if (stored) { horizonCache.set(key, stored); return stored; }
  const R = 6371, pts = [[lat, lon]];
  const nAz = 360 / HOR_STEP;
  for (let i = 0; i < nAz; i++) {
    const az = i * HOR_STEP * D2R;
    for (const d of HOR_DIST) pts.push([lat + (d / R) * Math.cos(az) / D2R, lon + (d / (R * Math.cos(lat * D2R))) * Math.sin(az) / D2R]);
  }
  const elev = [];
  for (let k = 0; k < pts.length; k += 100) {
    const chunk = pts.slice(k, k + 100);
    const url = `https://api.open-meteo.com/v1/elevation?latitude=${chunk.map(p => p[0].toFixed(5)).join(',')}&longitude=${chunk.map(p => p[1].toFixed(5)).join(',')}`;
    let r;
    for (let tries = 0; ; tries++) {
      r = await fetch(url);
      if (r.status !== 429 || tries >= 3) break;
      // Abfragelimit des kostenlosen Dienstes: kurz warten und erneut versuchen
      const sec = 20 + tries * 20;
      if (onWait) onWait(sec);
      await new Promise(res => setTimeout(res, sec * 1000));
    }
    if (!r.ok) throw new Error('Geländedaten nicht erreichbar (' + r.status + ')');
    const j = await r.json();
    elev.push(...j.elevation);
  }
  const h0 = elev[0] + 2;                  // Augenhöhe der Module ca. 2 m über Gelände
  const hor = [];
  for (let i = 0; i < nAz; i++) {
    let mx = 0;
    HOR_DIST.forEach((d, j) => {
      const h = elev[1 + i * HOR_DIST.length + j];
      const drop = 0.87 * (d * 1000) ** 2 / (2 * R * 1000);   // Erdkrümmung mit Refraktion
      const ang = Math.atan((h - h0 - drop) / (d * 1000)) / D2R;
      if (ang > mx) mx = ang;
    });
    hor.push(+mx.toFixed(1));
  }
  horizonCache.set(key, hor); store.set('pv.hor.' + key, hor);
  return hor;
}
/* Horizonthöhe in Grad für Kompass-Azimut (0 = Nord, 90 = Ost) */
function horAt(hor, azDeg) {
  const step = 360 / hor.length;
  const x = ((azDeg % 360) + 360) % 360 / step, i = Math.floor(x), f = x - i;
  return hor[i % hor.length] * (1 - f) + hor[(i + 1) % hor.length] * f;
}

/* ---------------- Sonnenstand ---------------- */
function sun(ms, lat, lon) {
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const doy = Math.floor((ms - Date.UTC(y, 0, 1)) / 864e5) + 1;
  const hr = d.getUTCHours() + d.getUTCMinutes() / 60;
  const g = 2 * Math.PI / 365 * (doy - 1 + (hr - 12) / 24);
  const eot = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const dec = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const ha = ((hr * 60 + eot + 4 * lon) / 4 - 180) * D2R;
  const la = lat * D2R;
  const cd = Math.cos(dec), sd = Math.sin(dec), cl = Math.cos(la), sl = Math.sin(la), ch = Math.cos(ha);
  return {
    e: -cd * Math.sin(ha), n: cl * sd - sl * cd * ch, u: sl * sd + cl * cd * ch,
    I0: 1367 * (1.00011 + 0.034221 * Math.cos(g) + 0.00128 * Math.sin(g) + 0.000719 * Math.cos(2 * g) + 0.000077 * Math.sin(2 * g)),
    month: d.getUTCMonth(), year: y, hourMEZ: (d.getUTCHours() + 1) % 24
  };
}

/* ---------------- Satelliten-Korrektur der ERA5-Strahlung ----------------
   sat-korrektur.js enthält je Rasterpunkt (Südtirol/Trentino 0,05°, sonst 0,25°) und Monat das Verhältnis Satellit (PVGIS-SARAH3)
   zu ERA5 für Direkt- und Diffusstrahlung, Mittel 2005–2023. ERA5 unterschätzt im Sommer und
   überschätzt bei Bewölkung im Winterhalbjahr; die Korrektur gleicht das an die Satellitendaten an. */
function satFactors(lat, lon) {
  const C = window.SAT_CORR;
  if (!C || !C.grids) return null;
  for (let gi = 0; gi < C.grids.length; gi++) {
    const f = gridFactors(C, C.grids[gi], lat, lon, gi === C.grids.length - 1);
    if (f) return { fb: f.slice(0, 12), fd: f.slice(12, 24) };
  }
  return null;
}
/* Faktoren aus einem Raster: bilinear zwischen den Nachbarpunkten, fehlende Punkte (Meer) auslassen.
   Nur das letzte (gröbste) Raster darf an der Küste auf den nächsten Landpunkt ausweichen. */
function gridFactors(C, g, lat, lon, coastFallback) {
  const fi = (lat - g.lat0) / g.step, fj = (lon - g.lon0) / g.step;
  if (!coastFallback && (fi < 0 || fj < 0 || fi > g.nLat - 1 || fj > g.nLon - 1)) return null;
  const i0 = Math.floor(fi), j0 = Math.floor(fj);
  const at = (i, j) => {
    if (i < 0 || j < 0 || i >= g.nLat || j >= g.nLon) return null;
    const off = (i * g.nLon + j) * 24;
    if (g.data[off] === C.missing) return null;
    const v = [];
    for (let k = 0; k < 24; k++) v.push(C.min + C.alpha.indexOf(g.data[off + k]) * C.q);
    return v;
  };
  const acc = new Array(24).fill(0);
  let wsum = 0;
  for (const [di, dj] of [[0, 0], [0, 1], [1, 0], [1, 1]]) {
    const v = at(i0 + di, j0 + dj); if (!v) continue;
    const wgt = (di ? fi - i0 : 1 - (fi - i0)) * (dj ? fj - j0 : 1 - (fj - j0)) + 1e-6;
    for (let k = 0; k < 24; k++) acc[k] += v[k] * wgt;
    wsum += wgt;
  }
  if (wsum) return acc.map(x => x / wsum);
  if (!coastFallback) return null;
  // Küste: nächster Landpunkt im Umkreis von 2 Rasterschritten
  let best = null, bd = 9;
  for (let di = -1; di <= 2; di++) for (let dj = -1; dj <= 2; dj++) {
    const v = at(i0 + di, j0 + dj); if (!v) continue;
    const d = Math.hypot(i0 + di - fi, j0 + dj - fj); if (d < bd) { bd = d; best = v; }
  }
  return best;
}

/* ---------------- Schwachlicht ----------------
   Relativer Wirkungsgrad bei wenig Licht in der Form des PVGIS-Modells (Huld et al. 2011),
   skaliert auf den Verlust bei 200 W/m² der gewählten Zelltechnologie. */
const HULD_K1 = -0.017237, HULD_K2 = -0.040465;
const HULD_200 = HULD_K1 * Math.log(0.2) + HULD_K2 * Math.log(0.2) ** 2;     // −7,7 % (PVGIS c-Si)
function lowLight(g, loss200) {
  if (g <= 0) return 1;
  const x = Math.log(Math.max(g, 2) / 1000);
  return Math.max(0, 1 + (loss200 / 100) / -HULD_200 * (HULD_K1 * x + HULD_K2 * x * x));
}

/* ---------------- Himmelssicht und Reihenverschattung ----------------
   Anteil des diffusen Himmelslichts, den die Modulfläche sieht, wenn Berge (Horizont) und die
   vordere Modulreihe Teile des Himmels verdecken. Verdeckter Himmel durch Gelände wird mit
   dessen Reflexion (Albedo 0,2) ersetzt, verdeckter Himmel durch die Nachbarreihe mit nichts.
   Numerische Integration über den Himmel, Ergebnis je Ausrichtung zwischengespeichert. */
const TERRAIN_ALB = 0.2;
const VF_FREE = { sky: 1, ter: 0 };
function skyView(cache, N, hor, row) {
  const tilt = Math.round(Math.acos(Math.max(-1, Math.min(1, N.u))) / D2R);
  const az = tilt ? (Math.round((((Math.atan2(N.e, N.n) / D2R) + 360) % 360) / 2) * 2) % 360 : 0;
  const key = `${tilt},${az},${hor ? 1 : 0},${row ? 1 : 0}`;
  let v = cache.get(key);
  if (v) return v;
  const b = tilt * D2R, A = az * D2R, sb = Math.sin(b), cb = Math.cos(b);
  const n = { e: sb * Math.sin(A), n: sb * Math.cos(A), u: cb };
  // Punkte über die Modulhöhe (unten verdeckt die Vorderreihe mehr als oben)
  const tans = row ? [0.1, 0.3, 0.5, 0.7, 0.9].map(t => (1 - t) * sb / (1 / row.gcr - (1 - t) * cb)) : [0];
  let free = 0, vis = 0, ter = 0;
  for (let ia = 0; ia < 72; ia++) {
    const azd = (ia + 0.5) * 5, ar = azd * D2R, sa = Math.sin(ar), ca = Math.cos(ar);
    const h = hor ? horAt(hor, azd) : 0;
    const cphi = Math.cos(ar - A);
    for (let ie = 0; ie < 45; ie++) {
      const el = (ie + 0.5) * 2, er = el * D2R, ce = Math.cos(er);
      const c = n.e * ce * sa + n.n * ce * ca + n.u * Math.sin(er);
      if (c <= 0) continue;
      const wgt = c * ce;                                   // cos(Einfallswinkel) · Raumwinkel
      for (const t0 of tans) {
        free += wgt;
        const rm = row && cphi > 0 ? Math.atan(t0 * cphi) / D2R : 0;
        if (el > Math.max(h, rm)) vis += wgt; else if (el > rm) ter += wgt;
      }
    }
  }
  v = free > 0 ? { sky: vis / free, ter: ter / free } : VF_FREE;
  cache.set(key, v);
  return v;
}
/* Verschatteter Anteil der Modulhöhe durch die vordere Reihe (unendlich lange Reihen) */
function rowShade(s, N, gcr) {
  const hz = Math.hypot(N.e, N.n);
  if (hz < 1e-6 || s.u <= 0) return 0;
  const x = (s.e * N.e + s.n * N.n) / hz;                   // Sonne waagrecht in Blickrichtung der Module
  const ap = Math.atan2(s.u, x), beta = Math.acos(Math.min(1, N.u));
  if (ap + beta >= Math.PI) return 0;
  return Math.max(0, Math.min(1, 1 - Math.sin(ap) / (gcr * Math.sin(ap + beta))));
}

/* ---------------- Ertragssimulation ---------------- */
function simulate(w, p) {
  // Flächen: bei fester Montage jede Dachfläche, bei Trackern eine Fläche
  const surf = (p.mount === 'fixed' ? p.arrays.filter(a => a.kwp > 0) : [{ name: MOUNT_LABEL[p.mount], kwp: p.kwp, tilt: null, azim: null }])
    .map(a => {
      let N = null;
      if (p.mount === 'fixed') {
        const b = a.tilt * D2R, A = (a.azim + 180) * D2R;
        N = { e: Math.sin(b) * Math.sin(A), n: Math.sin(b) * Math.cos(A), u: Math.cos(b) };
      }
      return { name: a.name, kwp: a.kwp, tilt: a.tilt, azim: a.azim, N, e: 0, poa: 0, pdc: 0, cov: 0 };
    });
  const kwpTot = surf.reduce((s, a) => s + a.kwp, 0);
  if (!kwpTot) throw new Error('Keine Modulleistung angegeben');
  const ax = p.axisAz * D2R;
  const r = { e: Math.cos(ax), n: -Math.sin(ax) };   // horizontale Senkrechte zur Achse
  const maxRot = p.maxRot * D2R;
  const tK = MONTAGE[p.montage] || MONTAGE.open;
  const ll200 = p.ll200 != null ? p.ll200 : 3;
  const pv = p.lossMode === 'pvgis';
  const dcFactor = (1 - p.lossShade / 100) * (1 + p.bifi / 100) * (pv ? (1 - p.sysLoss / 100) : (1 - p.lossSoil / 100) * (1 - p.lossDc / 100));
  const acFactor = pv ? 1 : (1 - p.lossAc / 100) * (p.avail / 100);
  const invEff = pv ? 1 : p.invEff / 100;
  const hor = p.horizonProfile || null;
  const horSky = hor && p.horDiffuse !== false ? hor : null;   // Horizont auch für das diffuse Himmelslicht
  const acMax = p.acKw > 0 ? p.acKw : Infinity;
  const toAc = x => Math.min(x * invEff, acMax) * acFactor;
  // Modulreihen: feste Aufstellung in Reihen oder 1-Achs-Tracker (Dach parallel / 2-Achs: keine Reihen)
  let rows = null;
  if (p.mount === 'sat') rows = { gcr: p.gcr };
  else if (p.mount === 'fixed' && p.bifSetup && p.bifSetup !== 'roofFlush') rows = { gcr: p.bifGcr };
  if (rows && !(rows.gcr > 0.05 && rows.gcr < 0.98)) rows = null;
  const nb = (ROW_LAYOUT[p.rowLayout] || ROW_LAYOUT['2P'])[1];
  // elektrische Wirkung: ein Teilschatten legt den ganzen betroffenen Streifen lahm
  const stepLoss = f => f < 0.01 ? f : Math.min(1, Math.ceil(f * nb - 1e-9) / nb);
  const snowOn = p.snow !== false && !!w.snowfall && w.snowfall.some(v => v != null);
  const snowTilt = surf.map(a => (p.mount === 'fixed' ? a.tilt : p.mount === 'sat' ? p.maxRot : 60) * D2R);
  let snowAcc = 0;
  const satF = p.satF || null;
  const vfCache = new Map();

  const years = {};
  const daily = Array.from({ length: 12 }, () => ({ sum: new Float64Array(24), days: new Set() }));
  let clipped = 0, eAll = 0, eNoHor = 0, eNoRow = 0, eNoSnow = 0, dcAll = 0, dcNoLL = 0, ghiRaw = 0, ghiCor = 0;
  const n = w.t.length;
  for (let i = 0; i < n; i++) {
    let ghi = w.ghi[i], bh = w.bh[i] || 0, dhi = w.dhi[i] || 0;
    const ta = w.ta[i];
    if (ghi == null || ta == null) continue;
    const s = sun(w.t[i] * 1000 - 1800e3, p.lat, p.lon);
    const Y = s.year, m = s.month;
    if (!years[Y]) years[Y] = { ghi: new Float64Array(12), poa: new Float64Array(12), e: new Float64Array(12), hours: 0, surf: surf.map(() => ({ e: 0, poa: 0 })) };
    const yr = years[Y]; yr.hours++;
    ghiRaw += Math.max(ghi, 0);
    if (satF && ghi > 0) {
      bh = Math.max(bh, 0) * satF.fb[m]; dhi = Math.max(dhi, 0) * satF.fd[m];
      ghi = bh + dhi;
    }
    ghiCor += Math.max(ghi, 0);
    yr.ghi[m] += ghi / 1000;
    daily[m].days.add(Math.floor(w.t[i] / 86400));
    const ws = w.ws && w.ws[i] != null ? w.ws[i] : 1;
    // Schnee: Neuschnee bedeckt die Module, abrutschen bei Wärme bzw. Sonne (Marion et al., NREL)
    if (snowOn) {
      snowAcc = snowAcc * 0.8 + (w.snowfall[i] || 0);
      const sd = w.snowDepth ? w.snowDepth[i] : null;
      if (sd != null && sd < 0.01) surf.forEach(a => { a.cov = 0; });
      // ERA5-Schneefall gilt für die ganze Rasterzelle (im Gebirge eher Berglagen); nur zählen,
      // wenn es am Standort selbst kalt genug ist (Temperatur ist auf die Standorthöhe umgerechnet)
      else if (snowAcc >= 1 && ta <= 1) surf.forEach(a => { a.cov = 1; });
    }
    if (ghi <= 0) {
      if (snowOn && ta > 0) surf.forEach((a, j) => { if (a.cov > 0) a.cov = Math.max(0, a.cov - 0.197 * Math.sin(snowTilt[j])); });
      continue;
    }

    const cosZ = s.u;
    let dni = 0;
    if (cosZ > 0.02 && bh > 0) dni = Math.min(bh / Math.max(cosZ, 0.065), 1100);
    const Ai = Math.min(dni / s.I0, 1);

    // Tracker-Normale (für alle Flächen gleich)
    let NT = null;
    if (p.mount === 'dat') NT = s.u > 0 ? { e: s.e, n: s.n, u: s.u } : { e: 0, n: 0, u: 1 };
    else if (p.mount === 'sat') {
      let th = 0;
      if (s.u > 0) {
        th = Math.atan2(s.e * r.e + s.n * r.n, s.u);
        if (p.backtrack && p.gcr > 0) {
          const tmp = Math.cos(th) / p.gcr;
          if (tmp < 1) th = th - Math.sign(th) * Math.acos(tmp);
        }
        th = Math.max(-maxRot, Math.min(maxRot, th));
      }
      const st = Math.sin(th), ct = Math.cos(th);
      NT = { e: st * r.e, n: st * r.n, u: ct };
    }

    // Sonne hinter dem Berg? Dann keine Direktstrahlung (auch kein zirkumsolarer Anteil)
    let blocked = false;
    if (hor && s.u > 0) {
      const elev = Math.asin(Math.min(1, s.u)) / D2R;
      const azC = Math.atan2(s.e, s.n) / D2R;
      blocked = elev < horAt(hor, azC);
    }
    let pdcSum = 0, poaW = 0, sNoHor = 0, sNoRow = 0, sNoSnow = 0;
    for (let j = 0; j < surf.length; j++) {
      const a = surf[j], N = NT || a.N;
      const cosB = Math.max(-1, Math.min(1, N.u));
      const cosAOI = N.e * s.e + N.n * s.n + N.u * s.u;
      const Rb = Math.max(cosAOI, 0) / Math.max(cosZ, 0.087);
      const iam = cosAOI > 0 ? Math.max(0, 1 - 0.05 * (1 / cosAOI - 1)) : 0;
      const gnd = ghi * p.albedo * (1 - cosB) / 2;
      const iso = dhi * (1 - Ai) * (1 + cosB) / 2, terr = ghi * TERRAIN_ALB * (1 + cosB) / 2;
      const fs = rows && cosAOI > 0 ? stepLoss(rowShade(s, N, rows.gcr)) : 0;
      const vfFor = (h, rw) => h || rw ? skyView(vfCache, N, h, rw) : VF_FREE;
      const vfAll = vfFor(horSky, rows);
      const calc = (useHor, useRow, useSnow) => {
        const blk = useHor && blocked, sh = useRow ? fs : 0;
        const vf = (useHor || !horSky) && (useRow || !rows) ? vfAll : vfFor(useHor ? horSky : null, useRow ? rows : null);
        const beam = blk ? 0 : dni * Math.max(cosAOI, 0) * (1 - sh);
        const circ = blk ? 0 : dhi * Ai * Rb * (1 - sh);
        const sky = circ + iso * vf.sky + terr * vf.ter;
        const poa = beam + sky + gnd;
        const poaEff = beam * iam + (sky + gnd) * 0.95;
        const tc = ta + poa / (tK.U0 + tK.U1 * ws);
        const llf = lowLight(poaEff, ll200);
        let pdc = Math.max(0, a.kwp * poaEff / 1000 * llf * (1 + p.gamma / 100 * (tc - 25)) * dcFactor);
        if (useSnow && a.cov > 0) pdc *= 1 - (rows ? stepLoss(a.cov) : a.cov);
        return [pdc, poa, llf];
      };
      const [pFree, poa, llf] = calc(true, true, false);      // ohne Schnee
      if (snowOn && a.cov > 0 && ta > -poa / 80) a.cov = Math.max(0, a.cov - 0.197 * Math.sin(snowTilt[j]));
      const pdc = snowOn && a.cov > 0 ? calc(true, true, true)[0] : pFree;
      sNoSnow += pFree;
      sNoHor += hor ? calc(false, true, true)[0] : pdc;
      sNoRow += rows ? calc(true, false, true)[0] : pdc;
      dcNoLL += llf > 0 ? pdc / llf : pdc;
      a.pdc = pdc; pdcSum += pdc;
      poaW += poa * a.kwp / kwpTot;
      yr.surf[j].poa += poa / 1000;
    }
    dcAll += pdcSum;
    // gemeinsamer Wechselrichter: Summe der Flächen, Begrenzung auf AC-Leistung
    if (pdcSum * invEff > acMax) clipped += (pdcSum * invEff - acMax) * acFactor;
    const pac = toAc(pdcSum);
    eAll += pac; eNoHor += toAc(sNoHor); eNoRow += toAc(sNoRow); eNoSnow += toAc(sNoSnow);
    if (pdcSum > 0) for (let j = 0; j < surf.length; j++) yr.surf[j].e += pac * surf[j].pdc / pdcSum;
    yr.poa[m] += poaW / 1000;
    yr.e[m] += pac;
    daily[m].sum[s.hourMEZ] += pac;
  }

  // Nur vollständige Jahre mitteln (mind. 360 Tage)
  const fullYears = Object.keys(years).map(Number).filter(y => years[y].hours >= 360 * 24).sort();
  const useYears = fullYears.length ? fullYears : Object.keys(years).map(Number);
  const k = useYears.length;
  const avg = { ghi: new Array(12).fill(0), poa: new Array(12).fill(0), e: new Array(12).fill(0) };
  useYears.forEach(y => {
    for (let m = 0; m < 12; m++) { avg.ghi[m] += years[y].ghi[m] / k; avg.poa[m] += years[y].poa[m] / k; avg.e[m] += years[y].e[m] / k; }
    surf.forEach((a, j) => { a.e += years[y].surf[j].e / k; a.poa += years[y].surf[j].poa / k; });
  });
  const sum = a => a.reduce((x, y) => x + y, 0);
  const E = sum(avg.e), H = sum(avg.poa), G = sum(avg.ghi);
  const perYear = useYears.map(y => ({ year: y, e: sum(years[y].e) }));
  const yearMonthly = {};
  Object.keys(years).forEach(y => { yearMonthly[y] = Array.from(years[y].e); });
  const dailyProfile = daily.map(d => Array.from(d.sum, v => d.days.size ? v / d.days.size : 0));
  const rel = (a, b) => b > 0 ? 1 - a / b : 0;
  return {
    monthly: avg, E, H, G, kwp: kwpTot, spec: E / kwpTot, PR: H > 0 ? E / (kwpTot * H) : 0,
    surfaces: surf.map(a => ({ name: a.name, kwp: a.kwp, tilt: a.tilt, azim: a.azim, e: a.e, poa: a.poa, spec: a.kwp ? a.e / a.kwp : 0 })),
    perYear, years: useYears, yearMonthly, daily: dailyProfile, clipLoss: clipped / k, hours: n,
    horizon: hor, horLoss: hor ? rel(eAll, eNoHor) : 0,
    rows: !!rows, rowLoss: rows ? rel(eAll, eNoRow) : 0,
    snow: snowOn, snowLoss: snowOn ? rel(eAll, eNoSnow) : null,
    lowLightLoss: rel(dcAll, dcNoLL),
    satCorr: satF ? ghiCor / ghiRaw - 1 : null
  };
}

/* ---------------- Preise ---------------- */
function monthPrice(y, m) {
  if (PRICES[y] && isFinite(PRICES[y][m]) && PRICES[y][m] !== null) return PRICES[y][m];
  if (window.GME_PUN_ANNUAL[y]) return window.GME_PUN_ANNUAL[y];
  return null;
}
function yearAvg(y) {
  if (PRICES[y]) { const v = PRICES[y].filter(x => isFinite(x) && x !== null); if (v.length) return v.reduce((a, b) => a + b, 0) / v.length; }
  return window.GME_PUN_ANNUAL[y] ?? null;
}
function priceYears() {
  return Array.from(new Set([...Object.keys(window.GME_PUN_ANNUAL), ...Object.keys(PRICES)].map(Number))).sort((a, b) => a - b);
}
function histAvg(from, to) {
  const out = [];
  for (let m = 0; m < 12; m++) {
    let s = 0, c = 0;
    for (let y = Math.min(from, to); y <= Math.max(from, to); y++) { const v = monthPrice(y, m); if (v != null) { s += v; c++; } }
    out.push(c ? s / c : 0);
  }
  return out;
}
function monthShape() {
  const ys = Object.keys(PRICES).map(Number).filter(y => y >= 2019);
  const avg = histAvg(Math.min(...ys), Math.max(...ys));
  const mean = avg.reduce((a, b) => a + b, 0) / 12;
  return avg.map(v => v / mean);
}
const FUT = { base: ['fBaseP0', 'fBasePL'], low: ['fLowP0', 'fLowPL'], high: ['fHighP0', 'fHighPL'] };
function futureLevel(key, y) {
  const [a, b] = FUT[key];
  const p0 = S[a], pl = S[b];
  const lvl = p0 + (pl - p0) * Math.min(1, y / Math.max(1, S.fYears));
  return lvl * Math.pow(1 + S.fInfl / 100, y);
}
/* Markt-Preisniveau (vor Profilfaktor) im Betriebsjahr y – für Diagramm */
function marketLevel(key, y) {
  if (key === 'own') return (S.ownMode === 'flat' ? S.ownFlat : S.ownMonthly.reduce((a, b) => a + b, 0) / 12) * Math.pow(1 + S.ownEsc / 100, y);
  if (key === 'hist') return histAvg(S.histFrom, S.histTo).reduce((a, b) => a + b, 0) / 12 * Math.pow(1 + S.histEsc / 100, y);
  return futureLevel(key, y);
}
/* Erlöspreis €/MWh je Monat im Betriebsjahr y (0-basiert) */
function salePrices(key, y, ctx) {
  const cap = Math.max(0.3, S.capture - S.captureDecl * y) * (1 + S.zoneAdj / 100);
  let p;
  if (key === 'own') {
    const f = Math.pow(1 + S.ownEsc / 100, y);
    p = S.ownMode === 'flat' ? new Array(12).fill(S.ownFlat * f) : S.ownMonthly.map(v => v * f);
  } else if (key === 'hist') {
    const f = Math.pow(1 + S.histEsc / 100, y);
    p = ctx.hist.map(v => v * f * cap);
  } else {
    const lvl = futureLevel(key, y);
    p = ctx.shape.map(sh => lvl * sh * cap);
  }
  return p.map(v => Math.max(0, v - S.fee));
}

/* ---------------- Wirtschaftlichkeit ---------------- */
function economics(sim) {
  const ctx = { hist: histAvg(S.histFrom, S.histTo), shape: monthShape() };
  const capex = S.capexKwp * S.kwp;
  const d = S.disc / 100;
  const res = {};
  for (const key of Object.keys(SCEN)) {
    const rows = []; let cum = -capex, npv = -capex, pvCost = capex, pvE = 0, payback = null, totalRev = 0, totalFeed = 0;
    for (let y = 0; y < S.life; y++) {
      const ef = (1 - S.lid / 100) * Math.pow(1 - S.deg / 100, y);
      const prices = salePrices(key, y, ctx);
      let e = 0, feed = 0, rev = 0;
      for (let m = 0; m < 12; m++) {
        const em = sim.monthly.e[m] * ef; e += em;
        const fm = em * (1 - S.selfShare / 100); feed += fm;
        rev += fm * prices[m] / 1000;
      }
      const esc = Math.pow(1 + S.opexEsc / 100, y);
      const retailP = S.retail * Math.pow(1 + S.retailEsc / 100, y);
      const self = e - feed;
      const save = self * retailP;
      let cost = S.opexKwp * S.kwp * esc;
      if (S.invRepl > 0 && y + 1 === S.invReplYear) cost += S.invRepl * S.kwp * esc;
      const cf = rev + save - cost;
      const prev = cum; cum += cf;
      if (payback == null && cum >= 0) payback = y + (cf > 0 ? -prev / cf : 1);
      const disc = Math.pow(1 + d, y + 1);
      npv += cf / disc; pvCost += cost / disc; pvE += e / disc;
      totalRev += rev + save; totalFeed += feed;
      rows.push({ y: y + 1, cal: S.startYear + y, e, feed, self, retailP, price: feed > 0 ? rev / feed * 1000 : 0, rev, save, cost, cf, cum });
    }
    res[key] = {
      rows, npv, payback, irr: irr([-capex, ...rows.map(r => r.cf)]), lcoe: pvE > 0 ? pvCost / pvE : null,
      rev1: rows[0].rev + rows[0].save, sale1: rows[0].rev, save1: rows[0].save, totalSave: rows.reduce((a, r) => a + r.save, 0), price1: rows[0].price, totalRev, avgPrice: totalFeed > 0 ? rows.reduce((a, r) => a + r.rev, 0) / totalFeed * 1000 : 0
    };
  }
  res.capex = capex;
  return res;
}
function irr(cfs) {
  const f = r => cfs.reduce((a, c, i) => a + c / Math.pow(1 + r, i), 0);
  let lo = -0.99, hi = 1.0, flo = f(lo), fhi = f(hi);
  if (flo * fhi > 0) return null;
  for (let i = 0; i < 120; i++) {
    const mid = (lo + hi) / 2, fm = f(mid);
    if (flo * fm <= 0) { hi = mid; fhi = fm; } else { lo = mid; flo = fm; }
  }
  return (lo + hi) / 2;
}

/* ---------------- Berechnung ---------------- */
async function calculate(goToReport = true) {
  readInputs(); saveCurrent();
  const st = $('#status'), btn = $('#calcBtn');
  st.classList.remove('err');
  if (!(S.lat >= 35 && S.lat <= 47.2 && S.lon >= 6 && S.lon <= 19)) {
    st.textContent = 'Der Standort liegt nicht in Italien. Bitte einen Punkt in Italien wählen.'; st.classList.add('err'); return;
  }
  const y1 = Math.max(1950, Math.min(S.wFrom, S.wTo)), y2 = Math.min(lastFullYear + 1, Math.max(S.wFrom, S.wTo));
  btn.disabled = true;
  try {
    // Wetterdaten: PVGIS-SARAH3 über den Vermittler; sonst bzw. bei Ausfall ERA5 mit Satelliten-Korrektur
    let w = null, srcNote = '';
    if (S.wSource === 'sarah') {
      if (!S.pvgisProxy.trim()) srcNote = ' Keine Adresse des PVGIS-Vermittlers eingetragen: gerechnet mit ERA5 und Satelliten-Korrektur.';
      else {
        const s1 = Math.max(SARAH_Y1, Math.min(y1, SARAH_Y2)), s2 = Math.min(SARAH_Y2, Math.max(y2, SARAH_Y1));
        st.textContent = `Lade PVGIS-SARAH3-Stundenwerte ${s1}–${s2} …`;
        try {
          w = await loadSarah(S.lat, S.lon, s1, s2);
          if (s1 !== y1 || s2 !== y2) srcNote = ` PVGIS-SARAH3 gibt es nur für ${SARAH_Y1}–${SARAH_Y2}: gerechnet mit ${s1}–${s2}.`;
        } catch (e) { srcNote = ` PVGIS-SARAH3 nicht verfügbar (${e.message || e}): gerechnet mit ERA5 und Satelliten-Korrektur.`; }
      }
    }
    const sarah = !!w;
    if (!w) { st.textContent = `Lade Wetterdaten ${y1}–${y2} …`; w = await loadWeather(S.lat, S.lon, y1, y2); }
    if (sarah && S.snow) {
      st.textContent = 'Lade Schneedaten …';
      try { await addSnow(w, S.lat, S.lon); } catch (e) { srcNote += ` Schnee nicht berücksichtigt (${e.message || e}).`; }
    }
    LOC.elevation = w.elevation;
    let hor = null, horErr = '', horSrc = null;
    if (S.horizon) {
      if (sarah) {
        st.textContent = 'Lade Horizont von PVGIS …';
        try { hor = await loadPvgisHorizon(S.lat, S.lon); horSrc = 'pvgis'; } catch (e) { /* eigener Horizont als Ersatz */ }
      }
      if (!hor) {
        st.textContent = 'Berechne Berghorizont aus Geländedaten …';
        try { hor = await loadHorizon(S.lat, S.lon, sec => { st.textContent = `Geländedienst ist ausgelastet – neuer Versuch in ${sec} s …`; }); horSrc = 'dem'; } catch (e) { horErr = ' Horizont konnte nicht geladen werden und ist nicht berücksichtigt.'; }
      }
    }
    st.textContent = 'Berechne Ertrag …';
    await new Promise(r => setTimeout(r, 20));
    const simP = Object.assign({}, S, { horizonProfile: hor, satF: !sarah && S.satCorr ? satFactors(S.lat, S.lon) : null });
    SIM = simulate(w, simP);
    SIM.meta = { y1: w.y1, y2: w.y2, end: w.end, model: w.model, horSrc, snowData: !!w.snowfall };
    SIM.lat = S.lat; SIM.lon = S.lon;
    let refErr = '';
    try { await compareRef(SIM, simP, st); } catch (e) { refErr = ' Abgleich nicht möglich: ' + (e.message || e) + '.'; }
    ECON = economics(SIM);
    renderReport();
    st.textContent = `Fertig: ${fmt(SIM.E / 1000, 1)} MWh/a aus ${SIM.years.length} Wetterjahren${hor ? `, Horizontverlust ${fmt(SIM.horLoss * 100, 1)} %` : ''}` +
      `${SIM.snowLoss ? `, Schnee ${fmt(SIM.snowLoss * 100, 1)} %` : ''}${SIM.ref && SIM.ref.applied ? ', an Vergleichswerte angepasst' : ''}` +
      ` (${sarah ? 'PVGIS-SARAH3' : 'ERA5'}).` + srcNote + horErr + refErr;
    if (goToReport === true) showTab('bericht');
  } catch (e) {
    st.textContent = 'Berechnung fehlgeschlagen: ' + (e.message || e) + '. Internetverbindung prüfen und erneut versuchen.';
    st.classList.add('err');
  } finally { btn.disabled = false; }
}
/* Abgleich mit gemessenen Monatswerten oder PVGIS; optional als Monatsfaktoren übernehmen */
async function compareRef(sim, simP, st) {
  sim.ref = null;
  if (S.refMode === 'off' || !S.refMonthly.some(v => v > 0)) return;
  let simM = sim.monthly.e.slice(), year = null;
  if (S.refMode === 'measured') {
    year = Math.round(S.refYear);
    if (sim.yearMonthly[year]) simM = sim.yearMonthly[year].slice();
    else {
      st.textContent = `Lade Wetterdaten ${year} für den Abgleich …`;
      // Jahr nachladen: PVGIS-SARAH3 wenn möglich, sonst ERA5 mit Satelliten-Korrektur
      let w2 = null, p2 = simP;
      if (sim.meta.model === 'sarah3' && year >= SARAH_Y1 && year <= SARAH_Y2) {
        w2 = await loadSarah(S.lat, S.lon, year, year);
        if (S.snow) { try { await addSnow(w2, S.lat, S.lon); } catch (e) { /* ohne Schnee */ } }
      } else {
        w2 = await loadWeather(S.lat, S.lon, year, year);
        p2 = Object.assign({}, simP, { satF: S.satCorr ? satFactors(S.lat, S.lon) : null });
      }
      const ym = simulate(w2, p2).yearMonthly[year];
      if (!ym) throw new Error('für ' + year + ' gibt es keine Wetterdaten');
      simM = ym.slice();
    }
  }
  const ref = S.refMonthly.slice();
  const use = ref.map((v, m) => v > 0 && simM[m] > 0);
  let sr = 0, ss = 0;
  use.forEach((u, m) => { if (u) { sr += ref[m]; ss += simM[m]; } });
  if (!ss) return;
  const overall = sr / ss;
  const factor = use.map((u, m) => Math.max(0.5, Math.min(1.5, u ? ref[m] / simM[m] : overall)));
  sim.ref = { mode: S.refMode, year, ref, sim: simM, use, factor, overall, applied: false, k: 1 };
  if (S.refApply) applyCalibration(sim);
}
function applyCalibration(sim) {
  const f = sim.ref.factor, E0 = sim.E;
  for (let m = 0; m < 12; m++) sim.monthly.e[m] *= f[m];
  sim.daily = sim.daily.map((d, m) => d.map(v => v * f[m]));
  sim.perYear = sim.perYear.map(py => ({ year: py.year, e: sim.yearMonthly[py.year].reduce((a, v, m) => a + v * f[m], 0) }));
  sim.E = sim.monthly.e.reduce((a, b) => a + b, 0);
  const k = E0 > 0 ? sim.E / E0 : 1;
  sim.surfaces.forEach(a => { a.e *= k; a.spec *= k; });
  sim.spec = sim.E / sim.kwp; sim.PR = sim.H > 0 ? sim.E / (sim.kwp * sim.H) : 0;
  sim.clipLoss *= k;
  sim.ref.applied = true; sim.ref.k = k;
}
function recalcEconomics() {
  readInputs(); saveCurrent(); renderHist();
  if (SIM) { ECON = economics(SIM); renderReport(); }
}

/* ---------------- Preis-UI ---------------- */
function buildRefMonthly() {
  const g = $('#refMonthly'); g.innerHTML = '';
  MONTHS.forEach((m, i) => {
    const l = document.createElement('label'); l.textContent = m + ' (kWh)';
    const inp = document.createElement('input'); inp.type = 'number'; inp.step = '1'; inp.min = '0'; inp.inputMode = 'decimal';
    inp.value = S.refMonthly[i] || ''; l.appendChild(inp); g.appendChild(l);
  });
}
function buildOwnMonthly() {
  const g = $('#ownMonthly'); g.innerHTML = '';
  MONTHS.forEach((m, i) => {
    const l = document.createElement('label'); l.textContent = m;
    const inp = document.createElement('input'); inp.type = 'number'; inp.step = '1'; inp.id = 'own-m-' + i; inp.inputMode = 'decimal';
    inp.value = S.ownMonthly[i]; l.appendChild(inp); g.appendChild(l);
  });
}
function buildYearSelects() {
  const ys = priceYears();
  ['#histFrom', '#histTo'].forEach(sel => {
    const el = $(sel); el.innerHTML = ys.map(y => `<option value="${y}">${y}</option>`).join('');
  });
  $('#histFrom').value = S.histFrom; $('#histTo').value = S.histTo;
}
function buildPriceTable() {
  const t = $('#priceTable');
  const ys = Object.keys(PRICES).map(Number).sort((a, b) => a - b);
  let h = '<thead><tr><th>Jahr</th>' + MONTHS.map(m => `<th>${m}</th>`).join('') + '<th>Ø</th></tr></thead><tbody>';
  ys.forEach(y => {
    h += `<tr><th>${y}</th>` + PRICES[y].map((v, m) => `<td><input type="number" step="0.01" id="pt-${y}-${m}" data-y="${y}" data-m="${m}" value="${v ?? ''}"></td>`).join('') + `<td class="avg">${fmt(yearAvg(y), 2)}</td></tr>`;
  });
  t.innerHTML = h + '</tbody>';
  $$('input', t).forEach(inp => inp.addEventListener('change', () => {
    const v = parseFloat(inp.value);
    PRICES[inp.dataset.y][+inp.dataset.m] = isFinite(v) ? v : null;
    store.set('pv.prices', PRICES);
    inp.closest('tr').querySelector('.avg').textContent = fmt(yearAvg(+inp.dataset.y), 2);
    recalcEconomics();
  }));
}
function renderHist() {
  const a = histAvg(S.histFrom, S.histTo);
  const mean = a.reduce((x, y) => x + y, 0) / 12;
  const w = SIM ? a.reduce((s, v, m) => s + v * SIM.monthly.e[m], 0) / SIM.E : null;
  $('#histOut').innerHTML = `<div>Mittelwert PUN ${Math.min(S.histFrom, S.histTo)}–${Math.max(S.histFrom, S.histTo)}</div>
    <div class="big-num">${fmt(mean, 2)} €/MWh</div>
    ${w ? `<div>PV-gewichtet nach Monatsertrag: <b>${fmt(w, 2)} €/MWh</b>, mit Profilfaktor: <b>${fmt(w * S.capture * (1 + S.zoneAdj / 100), 2)} €/MWh</b></div>` : ''}`;
}

/* ---------------- Bericht ---------------- */
const charts = {};
const col = t => css(t);

function kv(el, pairs) { el.innerHTML = pairs.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join(''); }

function renderReport() {
  if (!SIM || !ECON) return;
  $('#report').hidden = false; $('#reportHint').textContent = 'Bericht aktuell. Änderungen an Preisen wirken sofort, Anlagendaten nach „Ertrag berechnen“.';
  const main = ECON[S.mainScen];
  $('#rTitle').textContent = S.name || 'PV-Anlage';
  $('#rMeta').textContent = `${fmt(S.kwp, 1)} kWp · ${MOUNT_LABEL[S.mount]} · erstellt am ${new Date().toLocaleDateString('de-DE')}`;

  renderLocTable();
  const plant = [
    ['Leistung DC / AC', `${fmt(S.kwp, 1)} kWp / ${fmt(S.acKw, 1)} kW`],
    ['Nachführung', MOUNT_LABEL[S.mount]]
  ];
  const surfs = SIM.surfaces || [];
  if (S.mount === 'fixed' && surfs.length === 1) plant.push(['Neigung / Azimut', `${fmt(surfs[0].tilt)}° / ${surfs[0].azim > 0 ? '+' : ''}${fmt(surfs[0].azim)}° ${azText(surfs[0].azim)}`]);
  if (S.mount === 'fixed' && surfs.length > 1) plant.push(['Dachflächen', surfs.map(a => `${fmt(a.kwp, 1)} kWp ${dirText(a.azim)}`).join(' · ')]);
  if (S.mount === 'sat') plant.push(['Achse / Drehwinkel', `${fmt(S.axisAz)}° / ±${fmt(S.maxRot)}°${S.backtrack ? ', Backtracking (GCR ' + fmt(S.gcr, 2) + ')' : ''}`]);
  if (S.mount === 'sat') plant.push(['Modulbreite / Reihenabstand', `${fmt(S.trkWidth, 2)} m / ${fmt(S.trkPitch, 2)} m`]);
  const cellName = S.cellTech === 'custom' ? 'Module laut Datenblatt' : (CELL[S.cellTech] || CELL.topcon)[0];
  plant.push(['Montage', MONTAGE[S.montage].label],
    ['Module', `${cellName}, ${BIF_TYPE[S.bifType] || 'Monofazial'}`],
    ['Temp.-Koeffizient', fmt(S.gamma, 2) + ' %/K']);
  plant.push(['Untergrund', `${GROUND[S.groundType] ? GROUND[S.groundType][0] : 'Eigener Wert'} (Albedo ${fmt(S.albedo, 2)})`]);
  if (S.bifType !== 'mono') {
    const bv = bifView(), auto = S.bifType === 'bifi';
    plant.push(['Bifazial-Mehrertrag', fmt(S.bifi, 1) + ' %' + (auto ? ` (berechnet; Bifazialität ${fmt(cellBifaciality() * 100)} %, Höhe ${fmt(bv.h, 2)} m, GCR ${fmt(bv.gcr, 2)})` : ' (manuell)')]);
  }
  const tl = S.lossMode === 'pvgis' ? S.sysLoss : (1 - (1 - S.lossSoil / 100) * (1 - S.lossDc / 100) * (S.invEff / 100) * (1 - S.lossAc / 100) * (S.avail / 100)) * 100;
  plant.push(['Systemverluste', fmt(tl, 1) + ' %' + (S.lossMode === 'pvgis' ? ' (wie PVGIS)' : '')]);
  if (S.lossShade > 0) plant.push(['Nahverschattung', fmt(S.lossShade, 1) + ' %']);
  plant.push(['Berghorizont', SIM.horizon ? 'automatisch, −' + fmt(SIM.horLoss * 100, 1) + ' %' : 'nicht berücksichtigt']);
  if (SIM.rows) plant.push(['Reihenverschattung', `−${fmt(SIM.rowLoss * 100, 1)} % (GCR ${fmt(S.mount === 'sat' ? S.gcr : S.bifGcr, 2)}, ${(ROW_LAYOUT[S.rowLayout] || ROW_LAYOUT['2P'])[0]})`]);
  plant.push(['Schnee auf Modulen', SIM.snowLoss != null ? '−' + fmt(SIM.snowLoss * 100, 1) + ' %' : 'nicht berücksichtigt']);
  plant.push(['Schwachlicht', '−' + fmt(SIM.lowLightLoss * 100, 1) + ' %']);
  const sarah = SIM.meta && SIM.meta.model === 'sarah3';
  plant.push(['Wetterdaten', sarah ? `PVGIS-SARAH3 (Satellit), ${SIM.years[0]}–${SIM.years[SIM.years.length - 1]}` : `ERA5 (Open-Meteo), ${SIM.years[0]}–${SIM.years[SIM.years.length - 1]}`]);
  if (!sarah) plant.push(['Satelliten-Korrektur', SIM.satCorr != null ? `Globalstrahlung ${SIM.satCorr >= 0 ? '+' : '−'}${fmt(Math.abs(SIM.satCorr) * 100, 1)} %` : (S.satCorr ? 'für diesen Ort keine Daten' : 'aus')]);
  if (SIM.ref && SIM.ref.applied) plant.push(['Abgleich', `Ertrag ${SIM.ref.k >= 1 ? '+' : '−'}${fmt(Math.abs(SIM.ref.k - 1) * 100, 1)} % an ${SIM.ref.mode === 'pvgis' ? 'PVGIS' : 'Messwerte ' + SIM.ref.year} angepasst`]);
  plant.push(['Investition', eur(ECON.capex)]);
  kv($('#rPlant'), plant);

  const kp = [
    { l: 'Jahresertrag', v: fmt(SIM.E / 1000, 1), u: 'MWh', s: `${fmt(SIM.E)} kWh im Mittel ${SIM.years[0]}–${SIM.years[SIM.years.length - 1]}${SIM.ref && SIM.ref.applied ? ', abgeglichen' : ''}`, hero: true },
    { l: 'Spezifischer Ertrag', v: fmt(SIM.spec), u: 'kWh/kWp', s: 'pro Jahr' },
    { l: 'Performance Ratio', v: fmt(SIM.PR * 100, 1), u: '%', s: `Modulebene ${fmt(SIM.H)} kWh/m²` },
    S.selfShare > 0
      ? { l: 'Erlös + Ersparnis Jahr 1', v: fmt(main.rev1), u: '€', s: `Verkauf ${eur(main.sale1)} · Ersparnis ${eur(main.save1)}`, hero: true }
      : { l: 'Erlös im Jahr 1', v: fmt(main.rev1), u: '€', s: SCEN[S.mainScen].label, hero: true },
    { l: 'Amortisation', v: main.payback != null ? fmt(main.payback, 1) : '> ' + S.life, u: 'Jahre', s: `IRR ${main.irr != null ? fmt(main.irr * 100, 1) + ' %' : '–'}` },
    { l: 'Stromgestehungskosten', v: fmt(main.lcoe * 100, 2), u: 'ct/kWh', s: `Kapitalwert ${eur(main.npv)}` }
  ];
  $('#rKpis').innerHTML = kp.map(k => `<div class="kpi${k.hero ? ' hero' : ''}"><div class="k-label">${k.l}</div><div class="k-val">${k.v}<span class="k-unit">${k.u}</span></div><div class="k-sub">${k.s}</div></div>`).join('');

  // Monatstabelle
  const m1 = main.rows[0];
  const ctx = { hist: histAvg(S.histFrom, S.histTo), shape: monthShape() };
  const p1 = salePrices(S.mainScen, 0, ctx);
  const ef1 = 1 - S.lid / 100;
  const sc = S.selfShare > 0;
  let th = '<thead><tr><th>Monat</th><th>Global kWh/m²</th><th>Modulebene kWh/m²</th><th>Ertrag kWh</th><th>kWh/kWp</th><th>Anteil</th><th>Preis €/MWh</th><th>Verkauf Jahr 1</th>' +
    (sc ? '<th>Ersparnis Jahr 1</th>' : '') + '</tr></thead><tbody>';
  let sumRev = 0, sumSave = 0;
  for (let m = 0; m < 12; m++) {
    const e = SIM.monthly.e[m];
    const rev = e * ef1 * (1 - S.selfShare / 100) * p1[m] / 1000; sumRev += rev;
    const save = e * ef1 * (S.selfShare / 100) * S.retail; sumSave += save;
    th += `<tr><td>${MONTHS_LONG[m]}</td><td>${fmt(SIM.monthly.ghi[m], 1)}</td><td>${fmt(SIM.monthly.poa[m], 1)}</td><td>${fmt(e)}</td><td>${fmt(e / SIM.kwp, 1)}</td><td>${fmt(e / SIM.E * 100, 1)} %</td><td>${fmt(p1[m], 1)}</td><td>${eur(rev)}</td>` +
      (sc ? `<td>${eur(save)}</td>` : '') + '</tr>';
  }
  th += `</tbody><tfoot><tr><td>Jahr</td><td>${fmt(SIM.G)}</td><td>${fmt(SIM.H)}</td><td>${fmt(SIM.E)}</td><td>${fmt(SIM.spec)}</td><td>100 %</td><td>${fmt(m1.price, 1)}</td><td>${eur(sumRev)}</td>` +
    (sc ? `<td>${eur(sumSave)}</td>` : '') + '</tr></tfoot>';
  $('#rMonthTable').innerHTML = th;

  // Abgleich mit Vergleichswerten
  const R = SIM.ref;
  $('#rRefSec').hidden = !R;
  if (R) {
    const src = R.mode === 'pvgis' ? 'PVGIS' : 'Messung ' + R.year;
    const simLbl = R.mode === 'pvgis' ? 'App (Mittel)' : 'App ' + R.year;
    let rt = `<thead><tr><th>Monat</th><th>${simLbl} kWh</th><th>${src} kWh</th><th>Abweichung</th><th>Faktor</th></tr></thead><tbody>`;
    let a = 0, b = 0;
    for (let m = 0; m < 12; m++) {
      const u = R.use[m];
      if (u) { a += R.sim[m]; b += R.ref[m]; }
      rt += `<tr><td>${MONTHS_LONG[m]}</td><td>${fmt(R.sim[m])}</td><td>${u ? fmt(R.ref[m]) : '–'}</td><td class="${u ? (R.ref[m] >= R.sim[m] ? 'pos' : 'neg') : ''}">${u ? (R.ref[m] >= R.sim[m] ? '+' : '') + fmt((R.ref[m] / R.sim[m] - 1) * 100, 1) + ' %' : '–'}</td><td>${fmt(R.factor[m], 2)}${u ? '' : ' *'}</td></tr>`;
    }
    rt += `</tbody><tfoot><tr><td>Verglichene Monate</td><td>${fmt(a)}</td><td>${fmt(b)}</td><td>${b >= a ? '+' : ''}${fmt((R.overall - 1) * 100, 1)} %</td><td>${fmt(R.overall, 2)}</td></tr></tfoot>`;
    $('#rRefTable').innerHTML = rt;
    $('#rRefNote').textContent = (R.mode === 'measured'
      ? `Die App hat ${R.year} mit dem Wetter dieses Jahres nachgerechnet; die Abweichung zeigt also den Modellfehler und Besonderheiten der Anlage (Ausfälle, Verschmutzung, Abregelung), nicht ein anderes Wetter.`
      : `PVGIS rechnet mit Satellitendaten 2005–2023. Für einen fairen Vergleich in der App dieselben Wetterjahre und dieselben Systemverluste wählen.`) +
      (R.applied ? ` Die Faktoren sind auf alle Monatserträge, die Wirtschaftlichkeit und den Bericht angewendet (* = Monat ohne Vergleichswert, Mittelwert verwendet).` : ` Die Faktoren sind nicht angewendet (Option „Abweichung als Korrektur übernehmen“).`);
  }

  // Dachflächen
  const showSurf = S.mount === 'fixed' && surfs.length > 1;
  $('#rSurfSec').hidden = !showSurf;
  if (showSurf) {
    let sh = '<thead><tr><th>Fläche</th><th>Leistung kWp</th><th>Anteil</th><th>Neigung</th><th>Azimut</th><th>Modulebene kWh/m²</th><th>Ertrag kWh/a</th><th>kWh/kWp</th></tr></thead><tbody>';
    surfs.forEach(a => {
      sh += `<tr><td>${(a.name || '–').replace(/</g, '&lt;')}</td><td>${fmt(a.kwp, 1)}</td><td>${fmt(a.kwp / SIM.kwp * 100, 0)} %</td><td>${fmt(a.tilt)}°</td><td>${a.azim > 0 ? '+' : ''}${fmt(a.azim)}° ${dirText(a.azim)}</td><td>${fmt(a.poa)}</td><td>${fmt(a.e)}</td><td>${fmt(a.spec)}</td></tr>`;
    });
    sh += `</tbody><tfoot><tr><td>Gesamt</td><td>${fmt(SIM.kwp, 1)}</td><td>100 %</td><td></td><td></td><td>${fmt(SIM.H)}</td><td>${fmt(SIM.E)}</td><td>${fmt(SIM.spec)}</td></tr></tfoot>`;
    $('#rSurfTable').innerHTML = sh;
  }

  // Variantenvergleich
  let st = `<thead><tr><th>Variante</th><th>Preis J1 €/MWh</th><th>${sc ? "Erlös + Ersparnis J1" : "Erlös Jahr 1"}</th><th>Ø Preis €/MWh</th><th>Erlöse gesamt</th><th>Kapitalwert</th><th>IRR</th><th>Amortis.</th></tr></thead><tbody>`;
  for (const key of Object.keys(SCEN)) {
    const r = ECON[key];
    st += `<tr class="${key === S.mainScen ? 'main' : ''}"><td><span class="dot" style="background:var(${SCEN[key].token})"></span>${SCEN[key].label}</td><td>${fmt(r.price1, 1)}</td><td>${eur(r.rev1)}</td><td>${fmt(r.avgPrice, 1)}</td><td>${eur(r.totalRev)}</td><td class="${r.npv >= 0 ? 'pos' : 'neg'}">${eur(r.npv)}</td><td>${r.irr != null ? fmt(r.irr * 100, 1) + ' %' : '–'}</td><td>${r.payback != null ? fmt(r.payback, 1) + ' J.' : '> ' + S.life + ' J.'}</td></tr>`;
  }
  $('#rScenTable').innerHTML = st + '</tbody>';
  const hf = Math.min(S.histFrom, S.histTo), ht = Math.max(S.histFrom, S.histTo);
  $('#rScenNote').innerHTML = `A: eigener Preis ${S.ownMode === 'flat' ? fmt(S.ownFlat, 1) + ' €/MWh' : 'je Monat'}${S.ownEsc ? ', ' + fmt(S.ownEsc, 1) + ' %/a' : ''}. ` +
    `B: Ø PUN Index GME ${hf}–${ht} je Monat. C: Start ${fmt(S.fLowP0)}/${fmt(S.fBaseP0)}/${fmt(S.fHighP0)} €/MWh → langfristig ${fmt(S.fLowPL)}/${fmt(S.fBasePL)}/${fmt(S.fHighPL)} €/MWh (real) über ${fmt(S.fYears)} Jahre, Inflation ${fmt(S.fInfl, 1)} %/a. ` +
    `B und C mit PV-Profilfaktor ${fmt(S.capture, 2)} (−${fmt(S.captureDecl, 3)}/a)${S.zoneAdj ? ', Zonenkorrektur ' + fmt(S.zoneAdj, 1) + ' %' : ''}${S.fee ? ', abzügl. ' + fmt(S.fee, 1) + ' €/MWh Vermarktung' : ''}. ` +
    `Betrachtung ${S.life} Jahre ab ${S.startYear}, Diskontsatz ${fmt(S.disc, 1)} %.` + (sc ? ` Eigenverbrauch ${fmt(S.selfShare)} % des Ertrags, bewertet mit dem Bezugspreis ${fmt(S.retail, 2)} €/kWh (+${fmt(S.retailEsc, 1)} %/a). „Erlös Jahr 1“ und „Erlöse gesamt“ enthalten die Ersparnis von ${eur(main.save1)} im Jahr 1 bzw. ${eur(main.totalSave)} über ${S.life} Jahre.` : '');

  // Cashflow-Tabelle
  $('#rCashTitle').textContent = 'Jahresübersicht · ' + SCEN[S.mainScen].label;
  const tot = main.rows.reduce((a, r) => ({ e: a.e + r.e, self: a.self + r.self, feed: a.feed + r.feed, sale: a.sale + r.rev, save: a.save + r.save, cost: a.cost + r.cost, cf: a.cf + r.cf }), { e: 0, self: 0, feed: 0, sale: 0, save: 0, cost: 0, cf: 0 });
  let ct;
  if (sc) {
    ct = `<thead><tr><th>Jahr</th><th>Ertrag kWh</th><th>Eigen&shy;verbrauch kWh</th><th>Bezugs&shy;preis €/kWh</th><th>Ersparnis</th><th>Einspeisung kWh</th><th>Verkaufs&shy;preis €/MWh</th><th>Verkauf</th><th>Kosten</th><th>Cashflow</th><th>Kumuliert</th></tr></thead><tbody>
      <tr><td>0 · ${S.startYear - 1}</td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td>${eur(-ECON.capex)}</td><td class="neg">${eur(-ECON.capex)}</td><td class="neg">${eur(-ECON.capex)}</td></tr>`;
    main.rows.forEach(r => {
      ct += `<tr><td>${r.y} · ${r.cal}</td><td>${fmt(r.e)}</td><td>${fmt(r.self)}</td><td>${fmt(r.retailP, 3)}</td><td>${eur(r.save)}</td><td>${fmt(r.feed)}</td><td>${fmt(r.price, 1)}</td><td>${eur(r.rev)}</td><td>${eur(-r.cost)}</td><td class="${r.cf >= 0 ? '' : 'neg'}">${eur(r.cf)}</td><td class="${r.cum >= 0 ? 'pos' : 'neg'}">${eur(r.cum)}</td></tr>`;
    });
    ct += `</tbody><tfoot><tr><td>Summe</td><td>${fmt(tot.e)}</td><td>${fmt(tot.self)}</td><td>${fmt(tot.self > 0 ? tot.save / tot.self : 0, 3)}</td><td>${eur(tot.save)}</td><td>${fmt(tot.feed)}</td><td>${fmt(main.avgPrice, 1)}</td><td>${eur(tot.sale)}</td><td>${eur(-tot.cost - ECON.capex)}</td><td>${eur(tot.cf - ECON.capex)}</td><td></td></tr></tfoot>`;
  } else {
    ct = `<thead><tr><th>Jahr</th><th>Ertrag kWh</th><th>Preis €/MWh</th><th>Erlöse</th><th>Kosten</th><th>Cashflow</th><th>Kumuliert</th></tr></thead><tbody>
      <tr><td>0 · ${S.startYear - 1}</td><td></td><td></td><td></td><td>${eur(-ECON.capex)}</td><td class="neg">${eur(-ECON.capex)}</td><td class="neg">${eur(-ECON.capex)}</td></tr>`;
    main.rows.forEach(r => {
      ct += `<tr><td>${r.y} · ${r.cal}</td><td>${fmt(r.e)}</td><td>${fmt(r.price, 1)}</td><td>${eur(r.rev)}</td><td>${eur(-r.cost)}</td><td class="${r.cf >= 0 ? '' : 'neg'}">${eur(r.cf)}</td><td class="${r.cum >= 0 ? 'pos' : 'neg'}">${eur(r.cum)}</td></tr>`;
    });
    ct += `</tbody><tfoot><tr><td>Summe</td><td>${fmt(tot.e)}</td><td>${fmt(main.avgPrice, 1)}</td><td>${eur(tot.sale)}</td><td>${eur(-tot.cost - ECON.capex)}</td><td>${eur(tot.cf - ECON.capex)}</td><td></td></tr></tfoot>`;
  }
  $('#rCashTable').innerHTML = ct;

  // Methodik
  $('#rMethod').innerHTML = [
    SIM.meta && SIM.meta.model === 'sarah3'
      ? `Wetterdaten: stündliche Direkt- und Diffusstrahlung aus PVGIS-SARAH3 (Satellitendaten EUMETSAT CM SAF), Lufttemperatur und Wind aus ERA5, abgerufen bei PVGIS (© Europäische Union, JRC) – dieselben Stundenwerte, mit denen PVGIS rechnet. Mittel der Jahre ${SIM.years.join(', ')}.` + (SIM.meta.snowData ? ' Schneefall und Schneehöhe aus ERA5 über Open-Meteo.' : '')
      : `Wetterdaten: stündliche Globalstrahlung, Direkt- und Diffusstrahlung, Lufttemperatur, Wind und Schnee aus der ERA5-Reanalyse (Copernicus/ECMWF) über Open-Meteo, Mittel der Jahre ${SIM.years.join(', ')}.`,
    `Strahlung auf Modulebene nach Hay-Davies, Sonnenstand stündlich berechnet; Nachführung ${S.mount === 'sat' ? 'mit idealem Tracking-Winkel' + (S.backtrack ? ' und Backtracking' : '') : S.mount === 'dat' ? 'ideal zweiachsig' : 'keine'}.` + (S.mount === 'fixed' && (SIM.surfaces || []).length > 1 ? ` Jede Dachfläche wird mit eigener Neigung und Ausrichtung berechnet; die Leistungen werden stündlich addiert und gemeinsam über den Wechselrichter begrenzt.` : ''),
    SIM.meta && SIM.meta.model === 'sarah3' ? '' : (SIM.satCorr != null ? `Satelliten-Korrektur: Direkt- und Diffusstrahlung je Monat an PVGIS-SARAH3 (Satellit, 2005–2023) angeglichen, da ERA5 im Sommer meist zu wenig und bei Bewölkung im Winter zu viel Sonne liefert; Globalstrahlung dadurch ${SIM.satCorr >= 0 ? '+' : '−'}${fmt(Math.abs(SIM.satCorr) * 100, 1)} %.` : `Keine Satelliten-Korrektur: Einstrahlung unverändert aus ERA5.`),
    `Einfallswinkelverluste (ASHRAE, b₀ = 0,05), Modultemperatur nach Faiman mit stündlichem Wind (U₀ = ${fmt((MONTAGE[S.montage] || MONTAGE.open).U0, 1)}, U₁ = ${fmt((MONTAGE[S.montage] || MONTAGE.open).U1, 1)}), lineare Temperaturkorrektur. Schwachlichtverhalten in der Form des PVGIS-Modells (Huld), ${fmt(S.ll200, 1)} % Wirkungsgradverlust bei 200 W/m²: −${fmt(SIM.lowLightLoss * 100, 1)} % im Jahr.` + (S.bifType === 'bifi' ? ` Bifazial-Mehrertrag als Richtwert: Bifazialität × Albedo × Rückseiten-Sichtfaktor (abhängig von Höhe über Boden und Reihenabstand); typische Unsicherheit ±2 Prozentpunkte.` : '') + (SIM.clipLoss > 1 ? ` Wechselrichter-Begrenzung kostet ca. ${fmt(SIM.clipLoss)} kWh/a.` : ''),
    `Strompreise: PUN bzw. PUN Index GME (Gestore dei Mercati Energetici), Monatsmittel. Für Jahre ohne Monatswerte wird das Jahresmittel verwendet.`,
    `Der PV-Profilfaktor bildet ab, dass PV-Strom überwiegend in Stunden mit niedrigeren Preisen verkauft wird. Eigenverbrauchte Energie wird mit dem Bezugspreis bewertet (Steigerung ${fmt(S.retailEsc, 1)} %/a), Betriebskosten steigen mit ${fmt(S.opexEsc, 1)} %/a.`,
    SIM.horizon
      ? (SIM.meta && SIM.meta.horSrc === 'pvgis' ? `Berghorizont: Horizontprofil von PVGIS (48 Richtungen, wie in PVGIS).` : `Berghorizont: aus dem Copernicus-Höhenmodell (90 m) über Open-Meteo in 24 Richtungen bis 30 km Entfernung berechnet.`) + ` Steht die Sonne unter dem Horizont, entfällt die Direktstrahlung; der von Bergen verdeckte Teil des Himmels liefert kein diffuses Himmelslicht, nur Geländereflexion. Ertragsverlust durch den Horizont: ${fmt(SIM.horLoss * 100, 1)} %. Nahverschattung durch Gebäude oder Bäume: ${fmt(S.lossShade, 1)} %.`
      : `Der Berghorizont ist nicht berücksichtigt. Verschattung wird nur über den Wert „Nahverschattung“ (${fmt(S.lossShade, 1)} %) abgebildet.`,
    SIM.rows ? `Reihenverschattung: Schatten der Vorderreihe stündlich aus Sonnenstand, Neigung und Belegungsgrad (GCR ${fmt(S.mount === 'sat' ? S.gcr : S.bifGcr, 2)}); ein Teilschatten legt den ganzen betroffenen Modulstreifen lahm (${(ROW_LAYOUT[S.rowLayout] || ROW_LAYOUT['2P'])[0]}). Die Vorderreihe verdeckt außerdem einen Teil des Himmels. Verlust: ${fmt(SIM.rowLoss * 100, 1)} %.` : `Keine Reihenverschattung (dachparallel bzw. 2-Achs-Tracker).`,
    SIM.snowLoss != null ? `Schnee: stündlicher Schneefall und Schneehöhe aus ERA5; Neuschnee bedeckt die Module, er rutscht je nach Neigung bei Plusgraden bzw. Sonne ab (Modell nach Marion, NREL). Ertragsverlust durch Schnee: ${fmt(SIM.snowLoss * 100, 1)} %.` : `Schnee auf den Modulen ist nicht berücksichtigt.`,
    S.lossMode === 'pvgis' ? `Verlustmodell wie PVGIS: ${fmt(S.sysLoss, 1)} % Systemverluste (Kabel, Wechselrichter, Verschmutzung usw.); Temperatur- und Reflexionsverluste werden zusätzlich stündlich berechnet.` : 'Verlustmodell detailliert: Verschmutzung, DC-Verluste, Wechselrichter, AC-Verluste und Verfügbarkeit einzeln.',
    `Alle Angaben sind Schätzungen ohne Gewähr. Tatsächliche Erträge hängen von Wetter, Verschattung, Komponenten und Betrieb ab; künftige Strompreise sind unsicher. Steuern, Förderungen und Finanzierung sind nicht berücksichtigt.`
  ].filter(Boolean).map(t => `<li>${t}</li>`).join('');

  $('#rFoot').textContent = `Soletec GmbH · Ertragsprognose „${S.name || 'PV-Anlage'}“ · erstellt am ${new Date().toLocaleDateString('de-DE')} mit PV Ertrag Italia`;

  renderReportMap();
  renderCharts();
  renderHist();
}

/* Druck: Diagramme in Druckgröße und hoher Auflösung als Bild einsetzen,
   damit sie die Seitenbreite füllen und nicht abgeschnitten werden */
function chartsToImages() {
  for (const [id, ch] of Object.entries(charts)) {
    if (!ch) continue;
    const box = ch.canvas.parentElement;
    const narrow = box.classList.contains('small');
    const w = narrow ? 440 : 720, h = narrow ? 300 : box.classList.contains('hor') ? 210 : 240;
    const off = document.createElement('canvas');
    off.width = w * 3; off.height = h * 3;
    off.style.width = w + 'px'; off.style.height = h + 'px';
    const holder = document.createElement('div');
    holder.style.cssText = `position:fixed;left:-99999px;top:0;width:${w}px;height:${h}px`;
    holder.appendChild(off); document.body.appendChild(holder);
    const cfg = { type: ch.config.type, data: ch.config.data, options: Object.assign({}, ch.config.options, { responsive: false, devicePixelRatio: 3, animation: false }) };
    cfg.options.plugins = Object.assign({}, cfg.options.plugins, { legend: Object.assign({}, cfg.options.plugins.legend, { labels: Object.assign({}, cfg.options.plugins.legend.labels, { font: { size: 11 } }) }) });
    const tmp = new Chart(off, cfg);
    tmp.resize(w, h);
    let img = box.querySelector('img.chart-img');
    if (!img) { img = document.createElement('img'); img.className = 'chart-img'; img.alt = ''; box.appendChild(img); }
    img.src = off.toDataURL('image/png');
    tmp.destroy(); holder.remove();
  }
}
function renderLocTable() {
  if (!SIM) return;
  kv($('#rLoc'), [
    ['Ort', [LOC.name, LOC.region].filter(Boolean).join(', ') || '–'],
    ['Koordinaten', `${fmt(SIM.lat, 5)}° N, ${fmt(SIM.lon, 5)}° O`],
    ['Höhe', LOC.elevation != null ? fmt(LOC.elevation) + ' m ü. M.' : '–'],
    ['Marktzone', LOC.zone || '–'],
    ['Globalstrahlung', fmt(SIM.G) + ' kWh/m²·a'],
    ['Horizontverlust', SIM.horizon ? fmt(SIM.horLoss * 100, 1) + ' % (Berge, automatisch)' : 'nicht berechnet']
  ]);
}
function azText(a) {
  const d = ['Süd', 'Südwest', 'West', 'Nordwest', 'Nord', 'Nordost', 'Ost', 'Südost'];
  return '(' + d[((Math.round(a / 45) % 8) + 8) % 8] + ')';
}

/* Berichtskarte nur aufbauen, wenn sie sichtbar ist (Leaflet braucht die echte Größe) */
function renderReportMap() {
  if (!SIM || !$('#view-bericht').classList.contains('active')) return;
  if (rMap) { rMap.remove(); rMap = null; }
  rMap = L.map('rMap', { zoomControl: false, dragging: false, scrollWheelZoom: false, doubleClickZoom: false, touchZoom: false, boxZoom: false, keyboard: false });
  tileLayers()['Satellit'].addTo(rMap);
  L.marker([SIM.lat, SIM.lon], { icon: pinIcon(), interactive: false }).addTo(rMap);
  rMap.setView([SIM.lat, SIM.lon], 16);
}

function mkChart(id, cfg) {
  if (charts[id]) charts[id].destroy();
  charts[id] = new Chart(document.getElementById(id), cfg);
}
function baseOpts(extra = {}) {
  const grid = col('--line'), tick = col('--muted');
  return Object.assign({
    responsive: true, maintainAspectRatio: false, animation: false,
    interaction: { mode: 'index', intersect: false },
    plugins: { legend: { labels: { color: tick, boxWidth: 12, font: { size: 11 }, usePointStyle: true, pointStyle: 'rectRounded' } }, tooltip: { callbacks: {} } },
    scales: {
      x: { grid: { display: false }, ticks: { color: tick, font: { size: 10 } } },
      y: { grid: { color: grid }, ticks: { color: tick, font: { size: 10 } }, title: { display: true, color: tick, font: { size: 10 } } }
    }
  }, extra);
}
function renderCharts() {
  if (!SIM || !ECON || typeof Chart === 'undefined') return;
  Chart.defaults.font.family = getComputedStyle(document.body).fontFamily;

  // Monatsertrag + Einstrahlung
  const o1 = baseOpts();
  o1.scales.y.title.text = 'kWh';
  o1.scales.y2 = { position: 'right', beginAtZero: true, grid: { display: false }, ticks: { color: col('--muted'), font: { size: 10 } }, title: { display: true, text: 'kWh/m²', color: col('--muted'), font: { size: 10 } } };
  o1.plugins.tooltip.callbacks.label = c => `${c.dataset.label}: ${fmt(c.parsed.y, c.datasetIndex ? 1 : 0)}`;
  mkChart('cMonthly', {
    data: {
      labels: MONTHS,
      datasets: [
        { type: 'bar', label: 'Ertrag (kWh)', data: SIM.monthly.e, backgroundColor: col('--cell'), borderRadius: 4, yAxisID: 'y', order: 2 },
        { type: 'line', label: 'Einstrahlung Modulebene (kWh/m²)', data: SIM.monthly.poa, borderColor: col('--sun-dark'), backgroundColor: col('--sun-dark'), pointRadius: 3, tension: .35, yAxisID: 'y2', order: 1 }
      ]
    }, options: o1
  });

  // Tagesverlauf
  const o2 = baseOpts(); o2.scales.y.title.text = 'kW (Mittel)'; o2.scales.x.title = { display: true, text: 'Uhrzeit (MEZ)', color: col('--muted'), font: { size: 10 } };
  o2.plugins.tooltip.callbacks.label = c => `${c.dataset.label}: ${fmt(c.parsed.y, 1)} kW`;
  const dm = [[5, 'Juni', '--sun-dark'], [2, 'März', '--blue'], [8, 'September', '--gray'], [11, 'Dezember', '--cell']];
  mkChart('cDaily', {
    type: 'line',
    data: { labels: Array.from({ length: 24 }, (_, h) => h), datasets: dm.map(([m, l, t]) => ({ label: l, data: SIM.daily[m], borderColor: col(t), backgroundColor: col(t), pointRadius: 0, tension: .35, borderWidth: 2 })) },
    options: o2
  });

  // Jahre
  const o3 = baseOpts(); o3.scales.y.title.text = 'MWh'; o3.plugins.legend.display = false;
  o3.scales.y.beginAtZero = true;
  o3.plugins.tooltip.callbacks.label = c => `${fmt(c.parsed.y, 1)} MWh`;
  const meanE = SIM.E / 1000;
  mkChart('cYears', {
    data: {
      labels: SIM.perYear.map(p => p.year),
      datasets: [
        { type: 'bar', label: 'Ertrag', data: SIM.perYear.map(p => p.e / 1000), backgroundColor: col('--cell'), borderRadius: 4 },
        { type: 'line', label: 'Mittel', data: SIM.perYear.map(() => meanE), borderColor: col('--sun-dark'), borderDash: [6, 4], pointRadius: 0 }
      ]
    }, options: o3
  });

  // Preise
  const histYears = priceYears().filter(y => y >= 2010);
  const futYears = Array.from({ length: S.life }, (_, i) => S.startYear + i);
  const allYears = Array.from(new Set([...histYears, ...futYears])).sort((a, b) => a - b);
  const o4 = baseOpts(); o4.scales.y.title.text = '€/MWh';
  o4.plugins.tooltip.callbacks.label = c => c.parsed.y == null ? null : `${c.dataset.label}: ${fmt(c.parsed.y, 1)} €/MWh`;
  o4.scales.x.ticks.maxTicksLimit = 10;
  const scenDs = Object.keys(SCEN).map(key => ({
    type: 'line', label: SCEN[key].short,
    data: allYears.map(y => y >= S.startYear && y < S.startYear + S.life ? marketLevel(key, y - S.startYear) : null),
    borderColor: col(SCEN[key].token), backgroundColor: col(SCEN[key].token), pointRadius: 0, borderWidth: key === S.mainScen ? 3 : 1.6,
    borderDash: key === 'low' || key === 'high' ? [5, 4] : []
  }));
  mkChart('cPrices', {
    data: {
      labels: allYears,
      datasets: [{ type: 'bar', label: 'PUN Jahresmittel', data: allYears.map(y => y <= Math.max(...histYears) ? yearAvg(y) : null), backgroundColor: col('--muted') + '66', borderRadius: 3 }, ...scenDs]
    }, options: o4
  });

  // Horizont und Sonnenbahn
  $('#rHorSec').hidden = !SIM.horizon;
  if (SIM.horizon) {
    const toApp = c => { let a = c - 180; if (a > 180) a -= 360; if (a < -180) a += 360; return a; };
    const horPts = [];
    for (let a = -180; a <= 180; a += 5) horPts.push({ x: a, y: horAt(SIM.horizon, a + 180) });
    const path = (mon, day) => {
      const pts = [], yr = new Date().getFullYear();
      for (let t = 0; t < 1440; t += 10) {
        const s = sun(Date.UTC(yr, mon, day, 0, t), SIM.lat, SIM.lon);
        if (s.u > 0) pts.push({ x: toApp(Math.atan2(s.e, s.n) / D2R), y: Math.asin(s.u) / D2R });
      }
      return pts.sort((a, b) => a.x - b.x);
    };
    const dirLbl = { '-180': 'N', '-135': 'NO', '-90': 'O', '-45': 'SO', '0': 'S', '45': 'SW', '90': 'W', '135': 'NW', '180': 'N' };
    const o6 = baseOpts();
    o6.interaction = { mode: 'nearest', intersect: false };
    o6.scales.x = { type: 'linear', min: -180, max: 180, grid: { color: col('--line') }, ticks: { stepSize: 45, color: col('--muted'), font: { size: 10 }, callback: v => dirLbl[String(v)] ?? '' } };
    o6.scales.y.min = 0; o6.scales.y.suggestedMax = 70; o6.scales.y.title.text = 'Höhe °';
    o6.plugins.tooltip.callbacks.label = c => `${c.dataset.label}: ${fmt(c.parsed.y, 1)}° bei Azimut ${fmt(c.parsed.x)}°`;
    mkChart('cHorizon', {
      type: 'line',
      data: { datasets: [
        { label: 'Horizont (Berge)', data: horPts, borderColor: col('--gray'), backgroundColor: col('--gray') + '66', fill: 'origin', pointRadius: 0, borderWidth: 1.5, tension: .2, order: 3 },
        { label: 'Sonnenbahn 21. Juni', data: path(5, 21), borderColor: col('--sun-dark'), backgroundColor: col('--sun-dark'), pointRadius: 0, borderWidth: 2.5, order: 1 },
        { label: 'Sonnenbahn 21. März/Sept.', data: path(2, 20), borderColor: col('--blue'), backgroundColor: col('--blue'), pointRadius: 0, borderWidth: 2, order: 1 },
        { label: 'Sonnenbahn 21. Dezember', data: path(11, 21), borderColor: col('--cell'), backgroundColor: col('--cell'), pointRadius: 0, borderWidth: 2, order: 1 }
      ] }, options: o6
    });
    const maxH = Math.max(...SIM.horizon);
    $('#rHorNote').textContent = `Graue Fläche: Geländehorizont aus dem Höhenmodell (höchster Punkt ${fmt(maxH, 1)}°). Wo die Sonnenbahn unter der grauen Fläche liegt, steht die Sonne hinter dem Berg. Ertragsverlust durch den Horizont: ${fmt(SIM.horLoss * 100, 1)} %.`;
  }

  // Kumulierter Cashflow
  const o5 = baseOpts(); o5.scales.y.title.text = '€';
  o5.scales.y.ticks.callback = v => fmt(v / 1000) + ' T';
  o5.plugins.tooltip.callbacks.label = c => `${c.dataset.label}: ${eur(c.parsed.y)}`;
  mkChart('cCash', {
    type: 'line',
    data: {
      labels: Array.from({ length: S.life + 1 }, (_, i) => i),
      datasets: Object.keys(SCEN).map(key => ({
        label: SCEN[key].short, data: [-ECON.capex, ...ECON[key].rows.map(r => r.cum)],
        borderColor: col(SCEN[key].token), backgroundColor: col(SCEN[key].token), pointRadius: 0, borderWidth: key === S.mainScen ? 3 : 1.6,
        borderDash: key === 'low' || key === 'high' ? [5, 4] : []
      }))
    }, options: o5
  });
  try { chartsToImages(); } catch (e) { console.warn(e); }
}

/* ---------------- Projekte ---------------- */
function projects() { return store.get('pv.projects', {}); }
function buildProjSelect() {
  const p = projects(), sel = $('#projSelect');
  sel.innerHTML = '<option value="">Gespeicherte Projekte …</option>' + Object.keys(p).sort().map(n => `<option value="${encodeURIComponent(n)}">${n.replace(/</g, '&lt;')}</option>`).join('');
}
function saveProject() {
  readInputs();
  const name = (S.name || '').trim() || 'Projekt ' + new Date().toLocaleDateString('de-DE');
  S.name = name; $('[data-k="name"]').value = name;
  const p = projects(); p[name] = JSON.parse(JSON.stringify(S)); store.set('pv.projects', p);
  buildProjSelect(); $('#projSelect').value = encodeURIComponent(name);
  toast('Projekt „' + name + '“ gespeichert');
}
function loadProject(enc) {
  const name = decodeURIComponent(enc); const p = projects()[name]; if (!p) return;
  S = normalize(JSON.parse(JSON.stringify(p))); writeInputs(); buildArrays(); saveCurrent();
  setLocation(S.lat, S.lon, true); buildYearSelects(); SIM = null; ECON = null;
  $('#report').hidden = true; $('#reportHint').textContent = 'Projekt geladen. Unter „Anlage“ auf „Ertrag berechnen“ tippen.';
  toast('Projekt „' + name + '“ geladen'); calculate(false);
}
let delArmed = false;
function deleteProject() {
  const enc = $('#projSelect').value; if (!enc) { toast('Zuerst ein Projekt auswählen'); return; }
  const name = decodeURIComponent(enc);
  if (!delArmed) { delArmed = true; toast('Nochmals auf „Löschen“ tippen, um „' + name + '“ zu löschen'); setTimeout(() => delArmed = false, 4000); return; }
  delArmed = false;
  const p = projects(); delete p[name]; store.set('pv.projects', p); buildProjSelect(); toast('Projekt gelöscht');
}

/* ---------------- Projekte als Datei sichern / einlesen ----------------
   Die Projekte liegen nur im Speicher des jeweiligen Geräts. Über eine Datei lassen sie sich
   sichern und auf ein anderes Gerät (z. B. vom Handy auf den PC) übertragen. */
async function exportProjects() {
  readInputs(); saveCurrent();
  const p = projects(), n = Object.keys(p).length;
  const data = { app: 'PV Ertrag Italia', format: 1, exported: new Date().toISOString(), projects: p, current: S, prices: PRICES };
  const fname = `pv-ertrag-projekte-${new Date().toISOString().slice(0, 10)}.json`;
  const blob = new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' });
  // iPhone/iPad: Teilen-Menü („In Dateien sichern“), sonst normaler Download
  if (/iPhone|iPad|iPod/.test(navigator.userAgent) && navigator.canShare) {
    const file = new File([blob], fname, { type: 'application/json' });
    if (navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: 'PV Ertrag Italia – Projekte' }); toast(`${n} Projekte gesichert`); return; }
      catch (e) { if (e && e.name === 'AbortError') return; /* sonst Download versuchen */ }
    }
  }
  const url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = fname; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  toast(`${n} Projekte in „${fname}“ gesichert`, 4000);
}
async function importProjects(file) {
  let data;
  try { data = JSON.parse(await file.text()); } catch { toast('Die Datei ist keine Projektdatei dieser App.'); return; }
  if (!data || data.app !== 'PV Ertrag Italia' || typeof data.projects !== 'object') { toast('Die Datei ist keine Projektdatei dieser App.'); return; }
  const p = projects();
  let added = 0, same = 0, renamed = 0;
  for (const [name, proj] of Object.entries(data.projects)) {
    if (!proj || typeof proj !== 'object') continue;
    if (!p[name]) { p[name] = proj; added++; continue; }
    if (JSON.stringify(p[name]) === JSON.stringify(proj)) { same++; continue; }
    // gleicher Name, anderer Inhalt: nichts überschreiben, eingelesene Fassung umbenennen
    let k = 2, nn; do { nn = `${name} (${k++})`; } while (p[nn]);
    p[nn] = Object.assign({}, proj, { name: nn }); renamed++;
  }
  store.set('pv.projects', p);
  if (data.prices && typeof data.prices === 'object') {
    // eigene Preiseingaben übernehmen, vorhandene Werte bleiben, fehlende Jahre/Monate werden ergänzt
    for (const [y, arr] of Object.entries(data.prices)) {
      if (!Array.isArray(arr)) continue;
      if (!PRICES[y]) PRICES[y] = arr.slice();
      else arr.forEach((v, m) => { if (PRICES[y][m] == null && v != null) PRICES[y][m] = v; });
    }
    store.set('pv.prices', PRICES); buildPriceTable(); buildYearSelects();
  }
  buildProjSelect();
  toast(`${added} Projekte neu eingelesen` + (renamed ? `, ${renamed} mit gleichem Namen als „… (2)“` : '') + (same ? `, ${same} schon vorhanden` : '') + '.', 5000);
}

/* ---------------- Start ---------------- */
function init() {
  buildOwnMonthly(); buildRefMonthly(); buildYearSelects(); buildPriceTable(); writeInputs(); buildArrays(); buildProjSelect();
  $('#addArray').addEventListener('click', () => {
    readInputs();
    const last = S.arrays[S.arrays.length - 1] || { tilt: 30, azim: 0 };
    S.arrays.push({ name: 'Dachfläche ' + (S.arrays.length + 1), kwp: 10, tilt: last.tilt, azim: last.azim });
    buildArrays(); readInputs(); saveCurrent(); drawOrientation();
  });
  $('#ewPreset').addEventListener('click', () => {
    readInputs();
    const tot = totalKwp() || 20, tilt = S.arrays.length ? Math.min(S.arrays[0].tilt, 20) || 15 : 15;
    S.arrays = [{ name: 'Ostseite', kwp: +(tot / 2).toFixed(2), tilt, azim: -90 }, { name: 'Westseite', kwp: +(tot / 2).toFixed(2), tilt, azim: 90 }];
    buildArrays(); readInputs(); saveCurrent(); drawOrientation();
    toast('Auf Ost/West aufgeteilt. Leistung, Neigung und Azimut bei Bedarf anpassen.');
  });
  initMap(); setLocation(S.lat, S.lon, false);

  $$('.tab').forEach(t => t.addEventListener('click', () => showTab(t.dataset.tab)));
  $('#calcBtn').addEventListener('click', () => calculate(true));
  $('#searchForm').addEventListener('submit', e => { e.preventDefault(); const q = $('#searchInput').value.trim(); if (q) searchPlace(q); });
  $('#gpsBtn').addEventListener('click', () => {
    if (!navigator.geolocation) { toast('GPS ist auf diesem Gerät nicht verfügbar'); return; }
    navigator.geolocation.getCurrentPosition(p => setLocation(p.coords.latitude, p.coords.longitude, true), () => toast('Standort nicht freigegeben'), { enableHighAccuracy: true, timeout: 10000 });
  });
  ['#lat', '#lon'].forEach(s => $(s).addEventListener('change', () => {
    const la = parseFloat($('#lat').value), lo = parseFloat($('#lon').value);
    if (isFinite(la) && isFinite(lo)) setLocation(la, lo, true);
  }));
  // Anlage-Eingaben: speichern, Sichtbarkeit; Preis-/Wirtschaftlichkeitsfelder: sofort neu rechnen
  $$('#view-anlage [data-k]').forEach(el => el.addEventListener('change', () => {
    readInputs(); saveCurrent(); updateVisibility(); drawOrientation();
    if (el.closest('details') && el.closest('details').querySelector('summary').textContent.startsWith('Wirtschaft')) recalcEconomics();
  }));
  $$('#refMonthly input').forEach(el => el.addEventListener('change', () => { readInputs(); saveCurrent(); }));
  // GCR-Rechner: Modulbreite / Reihenabstand <-> Belegungsgrad
  const gcrSync = src => {
    if (src === 'gcr') { if (S.gcr > 0 && S.trkWidth > 0) S.trkPitch = +(S.trkWidth / S.gcr).toFixed(2); }
    else if (S.trkWidth > 0 && S.trkPitch > 0) S.gcr = +Math.min(0.9, S.trkWidth / S.trkPitch).toFixed(3);
    $('[data-k=gcr]').value = S.gcr; $('[data-k=trkPitch]').value = S.trkPitch;
    updateGcrGap(); deriveBifacial(); saveCurrent();
  };
  // Aufstellung (Bifazial): Vorschlag für Bodenabstand und Reihen-GCR übernehmen
  $('[data-k=bifSetup]').addEventListener('change', () => {
    const p = BIF_SETUP[S.bifSetup]; if (!p) return;
    S.bifHeight = p.h; S.bifGcr = p.gcr;
    $('[data-k=bifHeight]').value = p.h; $('[data-k=bifGcr]').value = p.gcr;
    deriveBifacial(); saveCurrent();
  });
  ['trkWidth', 'trkPitch', 'gcr'].forEach(k => $(`[data-k=${k}]`).addEventListener('change', () => gcrSync(k)));
  updateGcrGap();
  $$('#view-preise [data-k], #ownMonthly input').forEach(el => el.addEventListener('change', () => { readInputs(); updateVisibility(); recalcEconomics(); }));
  $('#resetPrices').addEventListener('click', () => {
    PRICES = JSON.parse(JSON.stringify(window.GME_PUN_MONTHLY)); store.set('pv.prices', PRICES);
    buildPriceTable(); buildYearSelects(); recalcEconomics(); toast('GME-Standardwerte wiederhergestellt');
  });
  $('#addYear').addEventListener('click', () => {
    const ys = Object.keys(PRICES).map(Number); const ny = Math.max(...ys) + 1;
    PRICES[ny] = new Array(12).fill(null); store.set('pv.prices', PRICES);
    buildPriceTable(); buildYearSelects(); toast('Jahr ' + ny + ' hinzugefügt. Monatswerte eintragen.');
  });
  $('#printBtn').addEventListener('click', () => {
    if (!SIM) { toast('Zuerst den Ertrag berechnen'); return; }
    window.print();
  });
  window.addEventListener('beforeprint', () => { if (rMap) rMap.invalidateSize(); });
  $('#projSave').addEventListener('click', saveProject);
  $('#projDel').addEventListener('click', deleteProject);
  $('#projExport').addEventListener('click', exportProjects);
  $('#projImport').addEventListener('click', () => $('#projFile').click());
  $('#projFile').addEventListener('change', e => { const f = e.target.files[0]; if (f) importProjects(f); e.target.value = ''; });
  $('#projSelect').addEventListener('change', e => { if (e.target.value) loadProject(e.target.value); });

  const h = (location.hash || '').slice(1);
  if (['anlage', 'preise', 'bericht'].includes(h)) showTab(h);
  renderHist();
  calculate(false);

  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('sw.js').catch(() => { });
  }
}

if (typeof L === 'undefined') {
  document.addEventListener('DOMContentLoaded', () => { $('#status').textContent = 'Kartenbibliothek konnte nicht geladen werden. Internetverbindung prüfen.'; });
} else init();
})();
