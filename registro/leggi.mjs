// Lettura dei bollettini PDF (già convertiti in testo) del Centro Funzionale Valle d'Aosta
const MESI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
export const chiave = s => `${s.q}|${s.lat.toFixed(2)}|${s.lon.toFixed(2)}`;
function emesso(t) { const m = t.match(/(\d{1,2}) (\p{L}+) (\d{4}) - (\d{1,2}):(\d\d)/u), k = m ? MESI.indexOf(m[2].toLowerCase()) : -1; if (k < 0) throw Error('data non trovata'); return { d: new Date(Date.UTC(+m[3], k, +m[1])), h: +m[4] }; }
// stessa centralina scritta in due bollettini diversi
export const vicina = (a, b) => Math.hypot((a.lat - b.lat) * 111.2, (a.lon - b.lon) * 78) < .6 && Math.abs(a.q - b.q) <= 60;
export const nome = n => {
  n = n.replace(/^Gressoney-?LT/, 'Gressoney-La-Trinité').replace(/^Gressoney-?SJ/, 'Gressoney-Saint-Jean').replace(/^RhêmesSG/, 'Rhêmes-Saint-Georges').replace(/^RhêmesND/, 'Rhêmes-Notre-Dame').replace(/\bS\.\s?(?=\p{Lu})/gu, 'Saint-').replace('EauxRousses', 'Eaux Rousses').replace('CoopEnfer', 'Cooperativa Enfer').replace(/\s*–\s*/g, ' - ');
  return n.includes(' - ') ? n.replace(' - ', ', ') : n.replace(/^(Gressoney-La-Trinité|Gressoney-Saint-Jean|Rhêmes-Saint-Georges|Rhêmes-Notre-Dame|Pré-Saint-Didier|Saint-\p{L}+|La \p{L}+|\p{L}+)-/u, '$1, ');
};
// ogni punto una volta sola (due bollettini a volte ripetono la stessa stazione); esclusa quella con coordinate in contrasto fra i due
const DUBBIE = new Set(['2430|45.77|6.95']);
export const uniche = C => { const out = []; for (const e of Object.entries(C).sort((a, b) => !!b[1].neve - !!a[1].neve)) if (!DUBBIE.has(e[0]) && (e[1].neve || !out.some(o => vicina(o[1], e[1])))) out.push(e); return out; };
// massima, minima e ore 14 di un giorno, solo se ci sono almeno 20 ore misurate
export function giorno(o) { const T = o?.T?.filter(x => x != null) || []; return T.length < 20 ? null : { Tmax: Math.max(...T), Tmin: Math.min(...T), Th14: o.T[14] }; }
// Neve al suolo senza salti del sensore: mediana mobile su 5 ore, al primo e all'ultimo bordo solo se almeno 3 misure
const med = a => { const v = a.filter(x => x != null).sort((x, y) => x - y); return v.length < 3 ? null : v.length % 2 ? v[v.length >> 1] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2; };
// un salto di oltre 12 cm in un'ora non è neve che cade: si scarta, a meno che resti per 6 ore (allora è il nuovo livello)
const puliti = H => { let u = null, k = 0, via = 0; return H.map((x, i) => { if (x == null) return null; if (u != null && Math.abs(x - u) > 12 * (i - k) && via < 6) { via++; return null; } u = x; k = i; via = 0; return x; }); };
export const liscia = G => { const H = puliti(G); return H.map((_, i) => med(H.slice(Math.max(0, i - 2), i + 3))); };
// Neve nuova in una finestra: quanto è salita la neve al suolo sopra il livello di partenza, contando solo le salite avvenute col freddo (aria sotto +2,5 °C).
// Sotto i 3 cm è rumore del sensore e vale 0. null = misure insufficienti
export function fresca(H, T = []) {
  const S = liscia(H), ok = S.map((x, i) => [x, i]).filter(p => p[0] != null); if (ok.length < H.length * .75 || ok[0][1] > 5) return null;
  let base = ok[0][0], su = 0, best = 0; for (let k = 1; k < ok.length; k++) { const [x, i] = ok[k], t = T.slice(Math.max(0, i - 3), i + 2).filter(v => v != null), freddo = !t.length || Math.min(...t) <= 2.5; if (x - ok[k - 1][0] > 12 * (i - ok[k - 1][1])) base += x - ok[k - 1][0]; else if (!freddo) { if (x > base + su) base = x - su; } else su = Math.max(su, x - base); best = su; }
  return best < 3 ? 0 : Math.round(best);
}
const iso = d => d.toISOString().slice(0, 10);
// Temperature: ultime 6 ore. L'indice in prima pagina e i riquadri hanno lo stesso ordine
export function temperature(t) {
  const e = emesso(t), L = t.split('\n'), nomi = L.map(l => l.match(/^(.+?) - Quota (\d+) m s\.l\.m\./)).filter(Boolean).map(m => ({ n: m[1].trim(), q: +m[2] })), out = []; let c = null;
  for (const l of L) {
    const q = l.match(/Quota: (\d+) ?m s\.l\.m\./); if (q) { c = { q: +q[1], n: nomi[out.length]?.n, T: [] }; if (nomi[out.length]?.q !== c.q) throw Error('ordine centraline cambiato: ' + l.trim()); out.push(c); }
    if (!c) continue; const a = l.match(/latitudine ([\d.]+?);/), o = l.match(/longitudine ([\d.]+)/); if (a) c.lat = +a[1]; if (o) c.lon = parseFloat(o[1]);
    const r = l.match(/^\s*(\d{1,2}):00\s+(-?[\d.]+)\s*$/); if (r) { const h = +r[1], g = new Date(e.d); if (h > e.h) g.setUTCDate(g.getUTCDate() - 1); c.T.push([iso(g), h, +r[2]]); }
  }
  return out.filter(s => s.lat && s.lon);
}
// Nivometri: ultime 24 ore di temperatura e neve al suolo
export function nivometri(t) {
  const e = emesso(t), L = t.split('\n'), out = []; let c = null, xH = 0, xT = 0;
  L.forEach((l, i) => {
    const g = l.match(/WGS84: latitudine ([\d.]+); longitudine ([\d.]+?)\.?\s*$/); if (g) { c = { n: L[i - 2].trim(), q: +L[i - 1].match(/(\d+)/)[1], lat: +g[1], lon: +g[2], T: [], H: [], neve: false }; out.push(c); return; }
    if (/Giorno-Ora/.test(l)) { xT = l.indexOf('T('); xH = l.indexOf('H('); if (c && xH > 0) c.neve = true; return; }
    const r = l.match(/^\s*(\d{1,2}) - (\d\d):00(.*)$/); if (!r || !c) return;
    const d = new Date(e.d); if (+r[1] !== d.getUTCDate()) d.setUTCDate(d.getUTCDate() - 1); if (+r[1] !== d.getUTCDate()) return;
    for (const m of r[3].matchAll(/-?\d+(\.\d+)?/g)) { const x = l.length - r[3].length + m.index; (xH > 0 && x > (xT + xH) / 2 ? c.H : c.T).push([iso(d), +r[2], +m[0]]); }
  });
  return out;
}
