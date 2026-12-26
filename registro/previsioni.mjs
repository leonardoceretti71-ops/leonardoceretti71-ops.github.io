// Una volta al giorno: congela la previsione di neve e temperatura dove c'è un nivometro, per poterla giudicare dopo
import { createRequire } from 'node:module'; import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'; import { ask } from './voto.mjs'; import { vicina, uniche } from './leggi.mjs';
const dir = new URL('.', import.meta.url).pathname, P = createRequire(import.meta.url)('./fisica.cjs'), C = JSON.parse(readFileSync(dir + 'centraline.json')), oggi = new Date(Date.now() + 36e5).toISOString().slice(0, 10);
let out = `${dir}previsioni/${oggi}.json`;
// quella del giorno non si tocca più; quando cambia il programma si fa solo una prova a vuoto
if (existsSync(out)) { if (process.env.GITHUB_EVENT_NAME !== 'push') { console.log('già congelata'); process.exit(0); } out = '/tmp/prova.json'; console.log('prova a vuoto'); }
const VOTO = existsSync(dir + 'voto.json') ? JSON.parse(readFileSync(dir + 'voto.json')) : {}; P.setPesi(VOTO.pesi || {});
const M = [['italia_meteo_arpae_icon_2i', 2, 1], ['meteoswiss_icon_seamless', 1, 0], ['icon_d2', 2, 1, 'dwd_icon_d2'], ['meteofrance_arome_france', 2.5, 1], ['icon_eu', 7, 1, 'dwd_icon_eu'], ['meteofrance_arpege_europe', 11, 1], ['ecmwf_ifs025', 25, 1], ['ukmo_global_deterministic_10km', 10, 1, 'ukmo_seamless'], ['gfs_global', 13, 1, 'ncep_gfs_seamless'], ['gem_global', 15, 1, 'cmc_gem_seamless']];
const L = uniche(C), SU = ['temperature_2m', 'relative_humidity_2m', 'precipitation', 'freezing_level_height'], V = ['temperature', 'relative_humidity', 'geopotential_height'], raw = {};
for (const [id, , prof, api] of M) {
  const u = `https://api.open-meteo.com/v1/forecast?latitude=${L.map(l => l[1].lat)}&longitude=${L.map(l => l[1].lon)}&elevation=${L.map(l => l[1].q)}&models=${api || id}&hourly=${SU.concat(prof ? P.LEV.filter(p => p < 925).flatMap(p => V.map(v => `${v}_${p}hPa`)) : [])}&forecast_days=7&timeformat=unixtime&timezone=Europe%2FRome`;
  try { raw[id] = await ask(u); } catch (e) { console.log(id, 'mancante:', e.message); } await new Promise(r => setTimeout(r, 26000));
}
if (Object.keys(raw).length < 7) throw Error('troppi modelli mancanti');
const R = { congelata: new Date().toISOString().slice(0, 16) + 'Z', modelli: Object.keys(raw).length, posti: {} }, day = t => new Date((t + 3600) * 1000).toISOString().slice(0, 10), r1 = v => Math.round(v * 10) / 10;
L.forEach(([k, c], i) => {
  const ms = M.filter(m => raw[m[0]]).map(([id, km, prof]) => P.readModel({ id, km, prof }, raw[id][i])).filter(m => m.h.precipitation.some(x => x != null)), fix = VOTO.correzioni?.posti.find(p => p.c && vicina(p, c))?.c, H = P.compute(ms, c.q, c.q, Date.now() / 1000, 168, fix), H0 = fix ? P.compute(ms, c.q, c.q, Date.now() / 1000) : H, G = {}, o = R.posti[k] = {}, G0 = {}; for (const h of H0) (G0[day(h.t)] ??= []).push(h.T);
  for (const h of H) (G[day(h.t)] ??= []).push(h);
  for (const d in G) { if (G[d].length < 20) continue; const t = P.totals(G[d]), T = G[d].map(h => h.T); o[d] = { cm: r1(t.med), da: r1(t.min), a: r1(t.max), si: t.yes, su: t.n, min: r1(Math.min(...T)), max: r1(Math.max(...T)), ...(fix ? { min0: r1(Math.min(...G0[d])), max0: r1(Math.max(...G0[d])) } : {}) }; }
});
mkdirSync(dir + 'previsioni', { recursive: true }); writeFileSync(out, '{"congelata":' + JSON.stringify(R.congelata) + ',"modelli":' + R.modelli + ',"posti":{\n' + Object.entries(R.posti).map(([k, v]) => JSON.stringify(k) + ':' + JSON.stringify(v)).join(',\n') + '\n}}\n'); console.log(oggi, L.length, 'posti,', R.modelli, 'modelli'); { const z = R.posti['1998|45.93|7.63']; if (z) console.log('esempio Cervinia', JSON.stringify(z)); }
