// Ogni 4 ore: salva temperatura e neve al suolo ora per ora. Fonte: Centro Funzionale Valle d'Aosta, CC BY 4.0
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs'; import { temperature, nivometri, chiave } from './leggi.mjs';
const dir = new URL('.', import.meta.url).pathname, src = process.argv[2], C = existsSync(dir + 'centraline.json') ? JSON.parse(readFileSync(dir + 'centraline.json')) : {}, D = {}; let letti = 0;
mkdirSync(dir + 'ore', { recursive: true });
const day = d => D[d] ??= existsSync(`${dir}ore/${d}.json`) ? JSON.parse(readFileSync(`${dir}ore/${d}.json`)) : {};
const put = (id, k, [d, h, v]) => { ((day(d)[id] ??= {})[k] ??= Array(24).fill(null))[h] = v; };
for (const z of 'ABCD') for (const [f, fn] of [['nivometri', nivometri], ['temperature', temperature]]) try {
  for (const s of fn(readFileSync(`${src}/${f}_Zona_${z}.txt`, 'utf8'))) { const id = chiave(s); C[id] ??= { n: s.n, q: s.q, lat: s.lat, lon: s.lon }; if (f === 'nivometri') { C[id].n = s.n; if (s.neve) C[id].neve = true; } for (const r of s.T) put(id, 'T', r); for (const r of s.H || []) put(id, 'H', r); letti++; }
} catch (e) { console.log(f, z, 'saltato:', e.message); }
if (letti < 40) throw Error('lette solo ' + letti + ' centraline');
const lines = o => '{\n' + Object.entries(o).sort().map(([k, v]) => JSON.stringify(k) + ':' + JSON.stringify(v)).join(',\n') + '\n}\n';
writeFileSync(dir + 'centraline.json', lines(C)); for (const d in D) writeFileSync(`${dir}ore/${d}.json`, lines(D[d])); console.log(letti, 'letture,', Object.keys(C).length, 'centraline,', Object.keys(D).join(' '));
