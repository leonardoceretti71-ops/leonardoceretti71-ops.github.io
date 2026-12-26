// Ogni 4 ore: quanta neve c'è e quanta ne è caduta, dai nivometri ufficiali della Valle d'Aosta (Centro Funzionale, CC BY 4.0)
import { readFileSync, writeFileSync, existsSync } from 'node:fs'; import { nome, uniche, liscia, fresca } from './leggi.mjs';
const dir = (process.argv[2] || new URL('.', import.meta.url).pathname).replace(/\/?$/, '/'), read = f => existsSync(dir + f) ? JSON.parse(readFileSync(dir + f, 'utf8')) : null, C = uniche(read('centraline.json') || {}).filter(([, c]) => c.neve && c.q >= 1000);
const ora = +(process.env.ADESSO || Date.now() / 1000), loc = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }), ore = Array.from({ length: 76 }, (_, k) => { const s = loc.format(new Date((ora - (75 - k) * 3600) * 1000)); return [s.slice(0, 10), +s.slice(11, 13)]; }), G = Object.fromEntries([...new Set(ore.map(o => o[0]))].map(d => [d, read(`ore/${d}.json`) || {}]));
const posti = []; let ultima = null;
for (const [id, c] of C) {
  const H = ore.map(([d, h]) => G[d][id]?.H?.[h] ?? null), T = ore.map(([d, h]) => G[d][id]?.T?.[h] ?? null); let j = H.length - 1; while (j >= 0 && H[j] == null) j--; if (j < H.length - 9 || j < 24) continue; // muto da più di 8 ore
  const S = liscia(H), k = S.slice(0, j + 1).findLastIndex(x => x != null); if (k < 0) continue; let t = T.length - 1; while (t >= 0 && T[t] == null) t--;
  const q = ore[j]; if (!ultima || q[0] + String(q[1]).padStart(2, 0) > ultima[0] + String(ultima[1]).padStart(2, 0)) ultima = q;
  posti.push({ n: nome(c.n), q: c.q, lat: c.lat, lon: c.lon, h: Math.max(0, Math.round(S[k])), f24: fresca(H.slice(j - 24, j + 1), T.slice(j - 24, j + 1)), f72: j >= 72 ? fresca(H.slice(j - 72, j + 1), T.slice(j - 72, j + 1)) : null, T: t >= T.length - 9 ? T[t] : null });
}
if (posti.length < 15) throw Error('nivometri leggibili: ' + posti.length); writeFileSync(dir + 'neve.json', JSON.stringify({ aggiornato: new Date(ora * 1000).toISOString().slice(0, 16) + 'Z', ultima, posti }) + '\n');
console.log(posti.length, 'nivometri, ultima ora', ultima.join(' '), '| neve nuova 24 ore:', posti.filter(p => p.f24).map(p => `${p.n} ${p.f24}`).join(', ') || 'nessuna');
