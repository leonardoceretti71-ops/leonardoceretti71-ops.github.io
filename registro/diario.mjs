// Il controllo di ogni giorno: cosa aveva detto l'app per quel punto, cosa ha segnato il termometro
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs'; import { giorno, nome, uniche } from './leggi.mjs';
const dir = (process.argv[2] || new URL('.', import.meta.url).pathname).replace(/\/?$/, '/'), read = f => existsSync(dir + f) ? JSON.parse(readFileSync(dir + f, 'utf8')) : null, C = Object.fromEntries(uniche(read('centraline.json') || {})), r1 = v => Math.round(v * 10) / 10, mean = a => a.reduce((s, x) => s + x, 0) / a.length, prima = (d, n) => new Date(Date.parse(d) - n * 864e5).toISOString().slice(0, 10);
const oggi = new Date(Date.now() + 36e5).toISOString().slice(0, 10), G = existsSync(dir + 'ore') ? readdirSync(dir + 'ore').map(f => f.slice(0, 10)).filter(d => d < oggi).sort().slice(-90) : [], righe = []; let ieri = null;
for (const d of G) {
  const o = read(`ore/${d}.json`), riga = { d };
  for (const L of [1, 3, 5]) {
    const p = read(`previsioni/${prima(d, L)}.json`); if (!p) continue; const e = [], e0 = [], posti = [];
    for (const id in p.posti) { const f = p.posti[id][d], m = giorno(o[id]); if (!f || !m || !C[id]) continue; const a = f.max - m.Tmax, b = f.min - m.Tmin; e.push(Math.abs(a), Math.abs(b)); e0.push(Math.abs((f.max0 ?? f.max) - m.Tmax), Math.abs((f.min0 ?? f.min) - m.Tmin)); posti.push({ n: nome(C[id].n), q: C[id].q, lat: C[id].lat, lon: C[id].lon, max: [f.max, m.Tmax], min: [f.min, m.Tmin], e: r1((Math.abs(a) + Math.abs(b)) / 2) }); }
    if (posti.length < 20) continue; riga[L] = { posti: posti.length, err: r1(mean(e)), senza: r1(mean(e0)), entro2: Math.round(100 * mean(e.map(x => x <= 2 ? 1 : 0))) }; if (L === 1) ieri = { d, ...riga[1], lista: posti.sort((x, y) => x.e - y.e) };
  }
  if (riga[1] || riga[3] || riga[5]) righe.push(riga);
}
const P = existsSync(dir + 'previsioni') ? readdirSync(dir + 'previsioni').sort() : [];
writeFileSync(dir + 'diario.json', JSON.stringify({ aggiornato: new Date().toISOString().slice(0, 16) + 'Z', inizio: P[0]?.slice(0, 10) || null, ieri, giorni: righe }) + '\n'); console.log('giorni controllati', righe.length, ieri ? `ultimo ${ieri.d}: ${ieri.err}° su ${ieri.posti} posti` : 'primo controllo in arrivo');
