/* PVGIS-Vermittler für PV Ertrag Italia (Cloudflare Worker)
 *
 * PVGIS erlaubt keine Abfragen direkt aus dem Browser (CORS). Dieser Worker holt die Daten
 * bei PVGIS ab und gibt sie mit passendem CORS-Kopf an die App weiter. Er reicht die Antwort
 * nur durch (kein Umrechnen), damit er im kostenlosen Cloudflare-Tarif bleibt, und speichert
 * Ergebnisse 30 Tage im Cloudflare-Cache.
 *
 * Abfragen:
 *   ?type=hourly&lat=46.5&lon=11.35&startyear=2005&endyear=2023
 *       Stundenwerte PVGIS-SARAH3 auf horizontaler Ebene (Direkt, Diffus, Temperatur, Wind), CSV
 *   ?type=horizon&lat=46.5&lon=11.35
 *       Horizontprofil wie in PVGIS, JSON
 *
 * Optional: Variable ALLOWED_ORIGIN (z. B. https://michaeln-blip.github.io) beschränkt die
 * Nutzung auf die eigene App. Ohne Variable darf jede Seite abfragen.
 */
const PVGIS = 'https://re.jrc.ec.europa.eu/api/v5_3/';

function cors(env) {
  return {
    'Access-Control-Allow-Origin': (env && env.ALLOWED_ORIGIN) || '*',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Max-Age': '86400'
  };
}
function fail(env, status, msg) {
  return new Response(JSON.stringify({ error: msg }), {
    status, headers: { ...cors(env), 'Content-Type': 'application/json; charset=utf-8' }
  });
}

export default {
  async fetch(request, env, ctx) {
    if (request.method === 'OPTIONS') return new Response(null, { headers: cors(env) });
    if (request.method !== 'GET') return fail(env, 405, 'Nur GET erlaubt');
    const origin = request.headers.get('Origin');
    if (env && env.ALLOWED_ORIGIN && origin && origin !== env.ALLOWED_ORIGIN) return fail(env, 403, 'Herkunft nicht erlaubt');

    const q = new URL(request.url).searchParams;
    const lat = Number(q.get('lat')), lon = Number(q.get('lon'));
    if (!(lat >= 34 && lat <= 48 && lon >= 5 && lon <= 20)) return fail(env, 400, 'Standort außerhalb des Gebiets (Italien)');
    const ll = `lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}`;
    const type = q.get('type') || 'hourly';
    let target, contentType;
    if (type === 'hourly') {
      const y1 = parseInt(q.get('startyear'), 10), y2 = parseInt(q.get('endyear'), 10);
      if (!(y1 >= 2005 && y2 <= 2023 && y1 <= y2)) return fail(env, 400, 'Jahre nur 2005–2023 (PVGIS-SARAH3)');
      target = `${PVGIS}seriescalc?${ll}&angle=0&aspect=0&raddatabase=PVGIS-SARAH3&startyear=${y1}&endyear=${y2}` +
        '&components=1&usehorizon=0&outputformat=csv';
      contentType = 'text/csv; charset=utf-8';
    } else if (type === 'horizon') {
      target = `${PVGIS}printhorizon?${ll}&outputformat=json`;
      contentType = 'application/json; charset=utf-8';
    } else return fail(env, 400, 'Unbekannte Abfrage');

    const cache = typeof caches !== 'undefined' ? caches.default : null;
    const key = new Request(target);
    if (cache) {
      const hit = await cache.match(key);
      if (hit) return new Response(hit.body, { headers: { ...cors(env), 'Content-Type': contentType, 'X-Cache': 'HIT' } });
    }
    let r;
    try { r = await fetch(target); } catch (e) { return fail(env, 502, 'PVGIS nicht erreichbar'); }
    if (!r.ok) {
      let msg = 'PVGIS antwortet mit Fehler ' + r.status;
      try { const j = await r.json(); if (j && j.message) msg = j.message; } catch { /* kein JSON */ }
      return fail(env, r.status === 429 ? 429 : 502, msg);
    }
    const out = new Response(r.body, {
      headers: { ...cors(env), 'Content-Type': contentType, 'Cache-Control': 'public, max-age=2592000' }
    });
    if (cache && ctx) ctx.waitUntil(cache.put(key, out.clone()));
    return out;
  }
};
