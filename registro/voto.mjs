// Pagella di Quota Neve: ogni giorno confronta cosa era stato previsto 1, 2, 3 e 5 giorni prima
// con cosa hanno misurato le centraline ufficiali della Valle d'Aosta negli ultimi 70 giorni.
// Misure: Centro Funzionale Valle d'Aosta (CC BY 4.0). Previsioni archiviate: Open-Meteo (CC BY 4.0).
import { readFileSync, writeFileSync, existsSync, appendFileSync } from 'node:fs'; import { vicina, nome, giorno, uniche } from './leggi.mjs';
const dir = new URL('.', import.meta.url).pathname, LD = [1, 2, 3, 5];
const NAME = { italia_meteo_arpae_icon_2i: 'italia_meteo_arpae_icon_2i', meteoswiss_icon_seamless: 'meteoswiss_icon_seamless', dwd_icon_d2: 'icon_d2', meteofrance_arome_france: 'meteofrance_arome_france', dwd_icon_eu: 'icon_eu', meteofrance_arpege_europe: 'meteofrance_arpege_europe', ecmwf_ifs025: 'ecmwf_ifs025', ukmo_seamless: 'ukmo_global_deterministic_10km', ncep_gfs_seamless: 'gfs_global', cmc_gem_seamless: 'gem_global' };
const FINE = new Set(['italia_meteo_arpae_icon_2i', 'meteoswiss_icon_seamless', 'icon_d2', 'meteofrance_arome_france']);
const GG = 20; // giorni recenti su cui si misura l'errore abituale di un posto
const r1 = v => Math.round(v * 10) / 10, r2 = v => Math.round(v * 100) / 100, mean = a => a.length ? a.reduce((s, x) => s + x, 0) / a.length : null;

export function stations(text) {
  const txt = text.split('\n'), S = []; let cur = null, cols = null;
  txt.forEach((l, i) => {
    const c = l.match(/WGS84: latitudine ([\d.]+); longitudine ([\d.]+)\./);
    if (c) { cur = { name: txt[i - 2].trim(), elev: +txt[i - 1].match(/(\d+) m/)[1], lat: +c[1], lon: +c[2], d: {} }; S.push(cur); return; }
    if (/^\s*Data\s+Tmed/.test(l)) { cols = l.trim().split(/\s+/).slice(1); return; }
    const r = l.match(/^\s*(\d\d)\/(\d\d)\/(\d{4})\s+(.+)$/); if (!r || !cur || !cols) return;
    const v = r[4].trim().split(/\s+/); if (v.length === cols.length) cur.d[`${r[3]}-${r[2]}-${r[1]}`] = Object.fromEntries(cols.map((k, j) => [k, k === 'Dir' ? v[j] : v[j] === 'NA' ? null : +v[j]]));
  });
  return S;
}
const fmt = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }), loc = t => { const s = fmt.format(new Date(t * 1000)); return [s.slice(0, 10), +s.slice(11, 13)]; };
export async function ask(u, n = 4) { // riprova: a volte il collegamento cade fra una richiesta e l'altra
  for (let k = 1; ; k++) try { const q = await fetch(u, { headers: { connection: 'close' }, signal: AbortSignal.timeout(90000) }), j = await q.json(); if (!q.ok || j.error) throw Error(j.reason || q.status); return j; }
    catch (e) { if (k === n) throw e; console.log('  riprovo', e.message); await new Promise(r => setTimeout(r, 8000 * k)); }
}
async function past(S, giorni = 71, pausa = 22000) {
  const vars = [...LD.map(d => 'temperature_2m_previous_day' + d), ...LD.map(d => 'precipitation_previous_day' + d), 'wind_speed_10m_previous_day1', 'wind_gusts_10m_previous_day1'], F = {};
  for (const m in NAME) {
    const u = `https://previous-runs-api.open-meteo.com/v1/forecast?latitude=${S.map(s => s.lat)}&longitude=${S.map(s => s.lon)}&elevation=${S.map(s => s.elev)}&models=${m}&hourly=${vars}&past_days=${giorni}&forecast_days=1&timeformat=unixtime&timezone=Europe%2FRome`;
    try {
      const j = await ask(u);
      const time = (Array.isArray(j) ? j[0] : j).hourly.time, now = time.map(loc), prev = time.map(t => loc(t - 1));
      F[NAME[m]] = (Array.isArray(j) ? j : [j]).map(o => { const D = {}, O = {};
        for (const v of vars) (o.hourly[v] || []).forEach((x, i) => { if (x == null) return; const k = { t: 'T', p: 'P', w: v.startsWith('wind_s') ? 'W' : 'G' }[v[0]] + v.at(-1), [d, h] = k[0] === 'P' ? prev[i] : now[i]; ((D[d] ??= {})[k] ??= []).push([h, x]); });
        for (const d in D) { const q = O[d] = {}; for (const k in D[d]) { const a = D[d][k]; if (a.length < 23) continue; const v = a.map(z => z[1]), L = k[1]; if (k[0] === 'T') { q['Tmax' + L] = Math.max(...v); q['Tmin' + L] = Math.min(...v); q['Th14' + L] = a.find(z => z[0] === 14)?.[1]; } else if (k[0] === 'P') q['Prec' + L] = v.reduce((s, z) => s + z, 0); else if (k[0] === 'W') q.Vmed1 = mean(v) / 3.6; else q.Vmax1 = Math.max(...v) / 3.6; } }
        return O; });
      console.log(m, 'ok');
    } catch (e) { console.log(m, 'non disponibile:', e.message); }
    await new Promise(r => setTimeout(r, pausa)); // sotto il limite di richieste al minuto
  }
  return F;
}
// Errore abituale di ogni centralina, modello per modello, tolto all'80%. "prima" e "dopo" usano solo giorni già passati al momento della previsione
export function corrections(S, F, pesi) {
  const ids = Object.keys(F), days = [...new Set(S.flatMap(s => Object.keys(s.d)))].sort(), N = days.length, tot = { p: [], d: [] };
  const out = S.map((s, i) => {
    const bias = (m, k, L, to) => { const e = []; for (let j = Math.max(0, to - GG); j < to; j++) { const o = s.d[days[j]]?.[k], f = F[m][i]?.[days[j]]?.[k + L]; if (o != null && f != null) e.push(f - o); } return e.length >= 8 ? .8 * mean(e) : null; };
    const P = [], D = [], avuti = days.filter(d => s.d[d]).length, via = days.findIndex(d => s.d[d]) + 11;
    for (const L of [1, 2, 3]) for (const k of ['Tmax', 'Tmin']) for (let j = via; j < N; j++) { const o = s.d[days[j]]?.[k]; if (o == null) continue; const a = [], b = []; for (const m of ids) { const f = F[m][i]?.[days[j]]?.[k + L]; if (f == null) continue; const w = pesi[m]?.[L] || 0; a.push([f, w]); b.push([f - (bias(m, k, L, j - L) ?? 0), w]); } const x = wmed(a), y = wmed(b); if (x == null || y == null) continue; P.push(Math.abs(x - o)); D.push(Math.abs(y - o)); }
    if (P.length < 20) return null; tot.p.push(...P); tot.d.push(...D); const c = {};
    for (const m of ids) for (const L of LD) { const x = bias(m, 'Tmax', L, N), y = bias(m, 'Tmin', L, N); if (x != null && y != null) (c[m] ??= {})[L] = [r1(x), r1(y)]; }
    return { n: nome(s.name), q: s.elev, giorni: avuti, lat: s.lat, lon: s.lon, prove: P.length, prima: r1(mean(P)), dopo: r1(mean(D)), ...(mean(D) < mean(P) ? { c } : {}) };
  }).filter(Boolean);
  return { giorni: GG, prima: r2(mean(tot.p)), dopo: r2(mean(tot.d)), posti: out.sort((a, b) => a.n.localeCompare(b.n, 'it')) };
}
// Neve: quanto è cresciuta la neve al suolo in un giorno contro quanta ne era prevista 1, 3 e 5 giorni prima
export function snow(read, days) {
  const C = read('centraline.json') || {}, R = { dal: '2026-12-26', confronti: 0, nevicate: 0, err: {}, viste: {}, falsi: {} }, med = a => { const v = a.filter(x => x != null).sort((x, y) => x - y); return v.length ? v[v.length >> 1] : null; };
  for (const L of [1, 3, 5]) { const e = []; let hit = 0, miss = 0, no = 0; for (const d of days) { const p = read(`previsioni/${new Date(Date.parse(d) - L * 864e5).toISOString().slice(0, 10)}.json`), o = read(`ore/${d}.json`); if (!p || !o) continue; for (const id in p.posti) { const H = o[id]?.H; if (!H || H.filter(x => x != null).length < 20) continue; const f = p.posti[id][d]; if (!f) continue; const run = H.map((_, h) => med(H.slice(Math.max(0, h - 1), h + 2))), fresh = Math.max(0, Math.max(...run.filter(x => x != null)) - med(H.slice(0, 3))); if (L === 1) R.confronti++; const real = fresh >= 3, said = f.cm >= 2; if (real && L === 1) R.nevicate++; if (real) { said ? hit++ : miss++; e.push(Math.abs(f.cm - fresh)); } else if (said) no++; } } if (e.length >= 5) { R.err[L] = r1(mean(e)); R.viste[L] = Math.round(100 * hit / (hit + miss)); R.falsi[L] = Math.round(100 * no / Math.max(1, hit + no)); } }
  return R;
}
function wmed(p) { p = p.filter(q => q[0] != null && isFinite(q[0]) && q[1] > 0).sort((a, b) => a[0] - b[0]); if (p.length < 2) return null; const t = p.reduce((s, q) => s + q[1], 0) / 2; let c = 0; for (let k = 0; k < p.length; k++) { c += p[k][1]; if (Math.abs(c - t) < 1e-9 && p[k + 1]) return (p[k][0] + p[k + 1][0]) / 2; if (c > t) return p[k][0]; } return p.at(-1)[0]; }

export function grade(S, F) {
  const ids = Object.keys(F), days = [...new Set(S.flatMap(s => Object.keys(s.d)))].sort(), half = days[Math.floor(days.length / 2)], TV = ['Tmax', 'Tmin', 'Th14'];
  const each = (k, L, fn) => S.forEach((s, i) => days.forEach((d, j) => { const o = s.d[d]?.[k]; if (o == null) return; fn(o, m => F[m][i]?.[d]?.[k + L] ?? null, d, s, days[j - L] ? s.d[days[j - L]]?.[k] ?? null : null); }));
  // peso = 1 / errore^6: chi sbaglia meno conta molto di più
  const weights = keep => { const P = {}; for (const m of ids) for (const L of LD) { const e = []; for (const k of TV) each(k, L, (o, f, d) => { const x = f(m); if (x != null && keep(d)) e.push(Math.abs(x - o)); }); if (e.length > 200) (P[m] ??= {})[L] = mean(e) ** -6; } for (const L of LD) { const top = Math.max(...ids.map(m => P[m]?.[L] || 0)); for (const m of ids) if (P[m]?.[L]) P[m][L] = Math.max(.001, Math.round(P[m][L] / top * 1000) / 1000); } return P; };
  const late = weights(d => d >= half), early = weights(d => d < half); // ogni metà è giudicata con pesi imparati sull'altra
  const T = {}, P = {};
  for (const L of LD) {
    const e = [], old = [], naive = [];
    for (const k of TV) each(k, L, (o, f, d, s, y) => { const W = d < half ? late : early, a = wmed(ids.map(m => [f(m), W[m]?.[L] || 0])), b = wmed(ids.map(m => [f(m), FINE.has(m) ? 2 : 1])); if (a == null || b == null) return; e.push(a - o); old.push(Math.abs(b - o)); if (y != null) naive.push(Math.abs(y - o)); });
    T[L] = { err: r1(mean(e.map(Math.abs))), entro2: Math.round(100 * mean(e.map(x => Math.abs(x) <= 2 ? 1 : 0))), pesiVecchi: r2(mean(old)), pesiNuovi: r2(mean(e.map(Math.abs))), comeOggi: r1(mean(naive)), n: e.length };
    let h = 0, miss = 0, no = 0, so = 0, sf = 0; each('Prec', L, (o, f) => { const a = wmed(ids.map(m => [f(m), FINE.has(m) ? 2 : 1])); if (a == null) return; if (o >= 1) a >= 1 ? h++ : miss++; else if (a >= 1) no++; if (o >= 5) { so += o; sf += a; } });
    P[L] = { viste: Math.round(100 * h / (h + miss)), falsi: Math.round(100 * no / (h + no)), quantita: Math.round(100 * sf / so), n: h + miss };
  }
  const g = [[], []]; each('Vmax', 1, (o, f) => { const a = wmed(ids.map(m => [f(m), FINE.has(m) ? 2 : 1])); if (a != null && o >= 15) { g[0].push(o * 3.6); g[1].push(a * 3.6); } });
  // i pesi imparati si usano solo dove, su giorni non usati per impararli, battono quelli di partenza
  const pesi = weights(() => true); for (const L of LD) { T[L].imparati = T[L].pesiNuovi < T[L].pesiVecchi; if (!T[L].imparati) { T[L].err = r1(T[L].pesiVecchi); for (const m of ids) if (pesi[m]?.[L]) pesi[m][L] = FINE.has(m) ? 1 : .5; } }
  return { dal: days[0], al: days.at(-1), giorni: days.length, centraline: S.length, T, P, raffiche: { n: g[0].length, misurate: Math.round(mean(g[0]) || 0), previste: Math.round(mean(g[1]) || 0) }, pesi };
}
if (process.argv[1]?.endsWith('voto.mjs')) {
  const S = stations(readFileSync(process.argv[2], 'utf8')); if (S.length < 20) throw Error('bollettino illeggibile: ' + S.length + ' centraline');
  const F = await past(S); if (Object.keys(F).length < Object.keys(NAME).length) throw Error('mancano modelli (' + Object.keys(F).length + '), tengo la pagella precedente');
  // centraline nuove: entrano da sole quando hanno almeno 21 giorni di misure ora per ora
  const read0 = f => existsSync(dir + f) ? JSON.parse(readFileSync(dir + f, 'utf8')) : null, C = read0('centraline.json') || {}, dd = Array.from({ length: 71 }, (_, k) => new Date(Date.now() - (71 - k) * 864e5).toISOString().slice(0, 10)), O = Object.fromEntries(dd.map(d => [d, read0(`ore/${d}.json`)]));
  const E = uniche(C).filter(([, c]) => !S.some(s => vicina({ q: s.elev, lat: s.lat, lon: s.lon }, c))).map(([id, c]) => ({ name: c.n, elev: c.q, lat: c.lat, lon: c.lon, d: Object.fromEntries(dd.map(d => [d, giorno(O[d]?.[id])]).filter(x => x[1])) })).filter(s => Object.keys(s.d).length >= 21);
  const X = E.length ? await past(E, Math.min(40, Math.max(...E.map(s => Object.keys(s.d).length)) + 2), 40000) : {}; console.log('centraline nuove con abbastanza giorni:', E.length);
  const g = grade(S, F), read = f => existsSync(dir + f) ? JSON.parse(readFileSync(dir + f, 'utf8')) : null, tutti = Array.from({ length: 180 }, (_, k) => new Date(Date.now() - (k + 1) * 864e5).toISOString().slice(0, 10));
  const v = { aggiornato: new Date().toISOString().slice(0, 16) + 'Z', ...g, neve: snow(read, tutti), correzioni: corrections(S.concat(E), Object.fromEntries(Object.keys(F).map(m => [m, F[m].concat(X[m] || E.map(() => ({})))])), g.pesi) }; writeFileSync(dir + 'voto.json', JSON.stringify(v));
  const c = dir + 'storico.csv'; if (!existsSync(c)) appendFileSync(c, 'giorno,errore_1g,errore_2g,errore_3g,errore_5g,viste_1g,falsi_1g,viste_3g,falsi_3g\n');
  if (!readFileSync(c, 'utf8').includes('\n' + v.al + ',')) appendFileSync(c, [v.al, ...LD.map(L => v.T[L].pesiNuovi), v.P[1].viste, v.P[1].falsi, v.P[3].viste, v.P[3].falsi].join(',') + '\n');
}
