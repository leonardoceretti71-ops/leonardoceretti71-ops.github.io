// Due volte al giorno: previsione dell'app in ogni centralina e nelle località piemontesi. La prima del giorno resta congelata, per poterla giudicare dopo; l'ultima va nella schermata "Dove c'è neve"
import { createRequire } from 'node:module'; import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'; import { ask } from './voto.mjs'; import { vicina, uniche, nome } from './leggi.mjs';
const dir = new URL('.', import.meta.url).pathname, P = createRequire(import.meta.url)('./fisica.cjs'), C = JSON.parse(readFileSync(dir + 'centraline.json')), oggi = new Date(Date.now() + 36e5).toISOString().slice(0, 10);
const out = `${dir}previsioni/${oggi}.json`;
const VOTO = existsSync(dir + 'voto.json') ? JSON.parse(readFileSync(dir + 'voto.json')) : {}; P.setPesi(VOTO.pesi || {});
const M = [['italia_meteo_arpae_icon_2i', 2, 1], ['meteoswiss_icon_seamless', 1, 0], ['icon_d2', 2, 1, 'dwd_icon_d2'], ['meteofrance_arome_france', 2.5, 1], ['icon_eu', 7, 1, 'dwd_icon_eu'], ['meteofrance_arpege_europe', 11, 1], ['ecmwf_ifs025', 25, 1], ['ukmo_global_deterministic_10km', 10, 1, 'ukmo_seamless'], ['gfs_global', 13, 1, 'ncep_gfs_seamless'], ['gem_global', 15, 1, 'cmc_gem_seamless']];
// Piemonte: coordinate del paese, quota del terreno e quota a cui si calcola la neve (dove si va davvero, non in paese)
const PIEMONTE = [['Oropa', 45.62814, 7.97839, 1198, 1800], ['Bielmonte', 45.6625, 8.0886, 1499, 1499], ['Scopello', 45.77369, 8.09435, 659, 1500], ['Alagna Valsesia', 45.853, 7.937, 1191, 2000], ['Macugnaga', 45.96929, 7.96783, 1315, 2000], ['Sestriere', 44.958, 6.879, 2035, 2035], ['Bardonecchia', 45.078, 6.703, 1312, 2000], ["Sauze d'Oulx", 45.027, 6.859, 1509, 2000], ['Claviere', 44.939, 6.749, 1760, 2000], ['Prali', 44.889, 7.049, 1455, 2000], ['Balme', 45.302, 7.217, 1432, 2000], ['Ceresole Reale', 45.433, 7.232, 1620, 2000], ['Limone Piemonte', 44.201, 7.577, 1009, 1800], ['Prato Nevoso', 44.252, 7.782, 1480, 1800]].map(([n, lat, lon, q, alt]) => [n, { n, lat, lon, q, alt, pie: 1 }]);
const L = [...uniche(C), ...PIEMONTE], SU = ['temperature_2m', 'relative_humidity_2m', 'precipitation', 'freezing_level_height', 'wind_gusts_10m', 'cloud_cover_low', 'cloud_cover_mid', 'cloud_cover_high'], V = ['temperature', 'relative_humidity', 'geopotential_height'], raw = {};
for (const [id, , prof, api] of M) {
  const u = `https://api.open-meteo.com/v1/forecast?latitude=${L.map(l => l[1].lat)}&longitude=${L.map(l => l[1].lon)}&elevation=${L.map(l => l[1].q)}&models=${api || id}&hourly=${SU.concat(prof ? P.LEV.filter(p => p < 925).flatMap(p => V.map(v => `${v}_${p}hPa`)) : [])}&forecast_days=7&timeformat=unixtime&timezone=Europe%2FRome`;
  try { raw[id] = await ask(u); } catch (e) { console.log(id, 'mancante:', e.message); } await new Promise(r => setTimeout(r, 30000));
}
if (Object.keys(raw).length < 7) throw Error('troppi modelli mancanti');
const day = t => new Date((t + 3600) * 1000).toISOString().slice(0, 10), ore = t => new Date((t + 3600) * 1000).getUTCHours(), r1 = v => Math.round(v * 10) / 10, now = Date.now() / 1000, stamp = new Date().toISOString().slice(0, 16) + 'Z', R = {}, A = [];
const perGiorno = H => { const G = {}; for (const h of H) (G[day(h.t)] ??= []).push(h); for (const d in G) if (G[d].length < 20) delete G[d]; return G; };
L.forEach(([k, c], i) => {
  const ms = M.filter(m => raw[m[0]]).map(([id, km, prof]) => P.readModel({ id, km, prof }, raw[id][i])).filter(m => m.h.precipitation.some(x => x != null)), fix = c.pie ? null : VOTO.correzioni?.posti.find(p => p.c && vicina(p, c))?.c;
  const H0 = P.compute(ms, c.q, c.alt ?? c.q, now), G = fix ? perGiorno(P.compute(ms, c.q, c.q, now, 168, fix)) : perGiorno(H0), G0 = fix ? perGiorno(H0) : G, o = {}, a = {};
  for (const d in G) {
    const t = P.totals(G[d]), T = G[d].map(h => h.T), T0 = G0[d].map(h => h.T), neve = G0[d].filter(h => h.cm >= .05), tot = neve.reduce((s, h) => s + h.cm, 0), raf = Math.max(...G0[d].map(h => h.gust ?? 0));
    o[d] = { cm: r1(t.med), da: r1(t.min), a: r1(t.max), si: t.yes, su: t.n, min: r1(Math.min(...T)), max: r1(Math.max(...T)), ...(fix ? { min0: r1(Math.min(...T0)), max0: r1(Math.max(...T0)) } : {}) };
    a[d] = { cm: o[d].cm, da: o[d].da, a: o[d].a, si: t.yes, su: t.n, pio: r1(t.rain), T: tot > .3 ? r1(neve.reduce((s, h) => s + h.T * h.cm, 0) / tot) : null, raf: Math.round(raf), sole: G[d].filter(h => ore(h.t) >= 9 && ore(h.t) < 16 && /sereno|poco/.test(h.icon)).length };
    // per "Dove vado?": neve caduta nelle 48 ore prima delle 9 di quel giorno, poi com'è la giornata dalle 9 alle 16
    const nove = Date.parse(d + 'T08:00Z') / 1000, prima = H0.filter(h => h.t >= nove - 172800 && h.t < nove), pista = G0[d].filter(h => ore(h.t) >= 9 && ore(h.t) < 16); if (prima.length < 6 || !pista.length) continue;
    const f = P.totals(prima), z = P.totals(pista); Object.assign(a[d], { fr: r1(f.med), fda: r1(f.min), fa: r1(f.max), gi: r1(z.med), vg: Math.round(Math.max(...pista.map(h => h.gust ?? 0))), pp: r1(z.rain + P.totals(prima.slice(-24)).rain), t12: r1(G[d].find(h => ore(h.t) === 12)?.T ?? 0) });
  }
  if (!c.pie) R[k] = o; if (c.pie || (c.neve && c.q >= 1000)) A.push({ n: c.pie ? c.n : nome(c.n), q: c.alt ?? c.q, lat: c.lat, lon: c.lon, elev: c.q, ...(c.pie ? { pie: 1 } : {}), g: a });
});
writeFileSync(dir + 'arrivo.json', JSON.stringify({ calcolata: stamp, modelli: Object.keys(raw).length, posti: A }) + '\n'); console.log(oggi, L.length, 'posti,', Object.keys(raw).length, 'modelli');
// quella del giorno, una volta scritta, non si tocca più
if (existsSync(out)) console.log('previsione di oggi già congelata');
else { mkdirSync(dir + 'previsioni', { recursive: true }); writeFileSync(out, '{"congelata":' + JSON.stringify(stamp) + ',"modelli":' + Object.keys(raw).length + ',"posti":{\n' + Object.entries(R).map(([k, v]) => JSON.stringify(k) + ':' + JSON.stringify(v)).join(',\n') + '\n}}\n'); }
