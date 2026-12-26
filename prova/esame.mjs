// Esame sul passato: cosa avevano previsto i modelli 1, 2, 3 e 5 giorni prima, e cosa hanno misurato le centraline
import { readFileSync, writeFileSync } from 'node:fs'; import { gzipSync } from 'node:zlib';
const txt = readFileSync('bollettino_giornalieri.txt', 'utf8').split('\n'), S = []; let cur = null, cols = null;
txt.forEach((l, i) => {
  const c = l.match(/WGS84: latitudine ([\d.]+); longitudine ([\d.]+)\./);
  if (c) { cur = { name: txt[i - 2].trim(), elev: +txt[i - 1].match(/(\d+) m/)[1], lat: +c[1], lon: +c[2], d: {} }; S.push(cur); return; }
  if (/^\s*Data\s+Tmed/.test(l)) { cols = l.trim().split(/\s+/).slice(1); return; }
  const r = l.match(/^\s*(\d\d)\/(\d\d)\/(\d{4})\s+(.+)$/); if (r && cur && cols) { const v = r[4].trim().split(/\s+/), o = {}; if (v.length === cols.length) { cols.forEach((k, j) => o[k] = k === 'Dir' ? v[j] : v[j] === 'NA' ? null : +v[j]); cur.d[`${r[3]}-${r[2]}-${r[1]}`] = o; } }
});
const M = ['italia_meteo_arpae_icon_2i', 'meteoswiss_icon_seamless', 'dwd_icon_d2', 'meteofrance_arome_france', 'dwd_icon_eu', 'meteofrance_arpege_europe', 'ecmwf_ifs025', 'ukmo_seamless', 'ncep_gfs_seamless', 'cmc_gem_seamless'], LD = [1, 2, 3, 5];
const vars = [...LD.map(d => 'temperature_2m_previous_day' + d), ...LD.map(d => 'precipitation_previous_day' + d), 'wind_speed_10m_previous_day1', 'wind_gusts_10m_previous_day1'], F = {}, log = [];
const day = t => new Date((t + 3600) * 1000).toISOString().slice(0, 10), hour = t => new Date((t + 3600) * 1000).getUTCHours(), r1 = v => Math.round(v * 10) / 10;
for (const m of M) {
  const u = `https://previous-runs-api.open-meteo.com/v1/forecast?latitude=${S.map(s => s.lat)}&longitude=${S.map(s => s.lon)}&elevation=${S.map(s => s.elev)}&models=${m}&hourly=${vars}&past_days=71&forecast_days=1&timeformat=unixtime&timezone=Europe%2FRome`;
  try {
    const q = await fetch(u, { signal: AbortSignal.timeout(90000) }), j = await q.json(); if (!q.ok || j.error) throw Error(j.reason || q.status);
    F[m] = (Array.isArray(j) ? j : [j]).map(o => { const h = o.hourly, D = {}; const get = (a, d, f) => { const x = (D[d] ??= {}); (x[a] ??= []).push(f); };
      h.time.forEach((t, i) => { for (const v of vars) { const x = h[v]?.[i]; if (x == null) continue; const L = v.at(-1), k = v[0] === 't' ? 'T' : v[0] === 'p' ? 'P' : v.startsWith('wind_s') ? 'W' : 'G'; get(k + L, day(k === 'P' ? t - 1 : t), [hour(t), x]); } });
      const O = {}; for (const d in D) { const o = O[d] = {}; for (const k in D[d]) { const a = D[d][k]; if (a.length < 23) continue; const v = a.map(z => z[1]), c = k[0], L = k[1]; if (c === 'T') { o['x' + L] = r1(Math.max(...v)); o['n' + L] = r1(Math.min(...v)); o['h' + L] = a.find(z => z[0] === 14)?.[1]; } else if (c === 'P') o['p' + L] = r1(v.reduce((s, z) => s + z, 0)); else if (c === 'W') { o.w1 = r1(v.reduce((s, z) => s + z, 0) / v.length / 3.6); } else o.g1 = r1(Math.max(...v) / 3.6); } } return O; });
    log.push(m + ' ok ' + F[m].length + ' ' + JSON.stringify(Object.values(F[m][0])[30]));
  } catch (e) { log.push(m + ' ERRORE ' + e.message); }
  await new Promise(r => setTimeout(r, 22000));
}
writeFileSync('esame.json.gz', gzipSync(JSON.stringify({ S, F }))); writeFileSync('esame.log', S.length + ' centraline, giorni ' + S.map(s => Object.keys(s.d).length) + '\n' + log.join('\n') + '\n');
