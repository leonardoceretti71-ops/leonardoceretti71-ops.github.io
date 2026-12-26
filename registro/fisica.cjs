// ---------- FISICA: da temperatura, umidità, vento e nuvole in quota a "neve o pioggia" ----------
const LEV = [1000, 925, 900, 850, 800, 700, 600, 500]; // piani di pressione letti, in hPa
const es = T => 6.112 * Math.exp(17.62 * T / (243.12 + T)); // pressione di vapore saturo (Magnus), hPa
// Temperatura di bulbo umido: quella a cui l'aria si raffredda mentre il fiocco evapora e si scioglie
function wetBulb(T, rh, p) {
  const e = es(T) * Math.max(1, Math.min(100, rh)) / 100; let a = T - 40, b = T;
  for (let k = 0; k < 22; k++) { const m = (a + b) / 2; es(m) - 0.000662 * p * (T - m) > e ? b = m : a = m; }
  return (a + b) / 2;
}
// Quota di neve sulla precipitazione: 50% a bulbo umido +1 °C, circa 90% a 0 °C, circa 10% a +2 °C
const snowFrac = tw => 1 / (1 + Math.exp(2.2 * (tw - 1)));
// cm di neve fresca per ogni mm d'acqua: più fa freddo più è leggera (densità di Hedstrom e Pomeroy, 1998)
const cmPerMm = T => 100 / (67.92 + 51.25 * Math.exp(Math.min(T, 1.5) / 2.59));
// Valore di una grandezza a una quota qualsiasi, tra un piano e l'altro
function atZ(prof, key, z) {
  if (!prof.length) return null;
  const lapse = key === 'T' ? .0065 : key === 'Tw' ? .0055 : 0;
  if (z <= prof[0].z) return prof[0][key] + (prof[0].z - z) * lapse;
  for (let k = 1; k < prof.length; k++) if (z <= prof[k].z) {
    const a = prof[k - 1], b = prof[k], f = (z - a.z) / (b.z - a.z); return a[key] + (b[key] - a[key]) * f;
  }
  const top = prof[prof.length - 1]; return top[key] - (z - top.z) * lapse;
}
// Quota più alta in cui la grandezza supera la soglia scendendo dall'alto (zero termico, quota neve)
function crossing(prof, key, thr) {
  if (!prof.length) return null;
  for (let k = prof.length - 1; k > 0; k--) {
    const up = prof[k], lo = prof[k - 1];
    if (up[key] > thr) return up.z;
    if (lo[key] > thr) return lo.z + (up.z - lo.z) * (lo[key] - thr) / (lo[key] - up[key]);
  }
  return prof[0][key] > thr ? prof[0].z : Math.max(0, prof[0].z - (thr - prof[0][key]) / (key === 'T' ? .0065 : .0055));
}
const num = v => typeof v === 'number' && isFinite(v);
function wMedian(pairs) { // [valore, peso]
  const p = pairs.filter(q => num(q[0])).sort((a, b) => a[0] - b[0]); if (!p.length) return null;
  const tot = p.reduce((s, q) => s + q[1], 0); let c = 0;
  for (let k = 0; k < p.length; k++) { c += p[k][1]; if (Math.abs(c - tot / 2) < 1e-9 && p[k + 1]) return (p[k][0] + p[k + 1][0]) / 2; if (c > tot / 2) return p[k][0]; }
  return p[p.length - 1][0];
}
const wMean = pairs => { const p = pairs.filter(q => num(q[0])); const t = p.reduce((s, q) => s + q[1], 0); return t ? p.reduce((s, q) => s + q[0] * q[1], 0) / t : null; };

// Legge la risposta di un modello e ne ricava il profilo dell'aria ora per ora
function readModel(meta, js) {
  const h = js.hourly, n = h.time.length, prof = [];
  for (let i = 0; i < n; i++) {
    const p = [];
    if (meta.prof) for (const L of LEV) {
      const g = k => h[k + '_' + L + 'hPa']?.[i], z = g('geopotential_height'), T = g('temperature'), rh = g('relative_humidity');
      if (num(z) && num(T) && num(rh)) p.push({ L, z, T, rh, Tw: wetBulb(T, rh, L), ws: g('wind_speed'), wd: g('wind_direction'), cc: g('cloud_cover') });
    }
    prof.push(p.sort((a, b) => a.z - b.z));
  }
  return { ...meta, t0: h.time[0], n, h, prof, w: meta.km <= 3 ? 2 : 1 };
}
// Profilo medio fra i modelli
function blendProfile(list) {
  const out = [];
  for (const L of LEV) {
    const r = list.map(p => p.find(q => q.L === L)).filter(Boolean); if (!r.length) continue;
    const m = k => wMedian(r.map(q => [q[k], 1])); let u = 0, v = 0, c = 0;
    for (const q of r) if (num(q.ws) && num(q.wd)) { const a = q.wd * Math.PI / 180; u -= q.ws * Math.sin(a); v -= q.ws * Math.cos(a); c++; }
    if (c) { u /= c; v /= c; }
    out.push({ L, z: m('z'), T: m('T'), rh: m('rh'), Tw: m('Tw'), cc: wMean(r.map(q => [q.cc, 1])), u, v, ws: c ? Math.hypot(u, v) : null, wd: c ? (Math.atan2(-u, -v) * 180 / Math.PI + 360) % 360 : null });
  }
  return out.sort((a, b) => a.z - b.z);
}
// Pesi per la temperatura imparati dalla pagella (registro/voto.json), per giorni di anticipo
let PESI = {};
const ahead = j => j < 36 ? 1 : j < 60 ? 2 : j < 96 ? 3 : 5;
function tw(id, w, j) { const p = PESI[id]; if (!p) return Object.keys(PESI).length ? .05 : w; for (const L of [ahead(j), 3, 2, 1, 5]) if (p[L]) return p[L]; return .05; }
// Il cuore: per ogni ora e ogni modello decide quanta neve cade alla quota scelta
// fix: errore abituale misurato dalla centralina del posto (di giorno e di notte), da togliere alla temperatura
function habit(m, fix, j, i, T2) {
  const c = fix?.[m.id], q = c && (c[ahead(j)] || c[3] || c[2] || c[1]); if (!q) return 0;
  m.dd ??= {}; const d = Math.floor((m.t0 + i * 3600 + 3600) / 86400), r = m.dd[d] ??= (() => { let a = 99, b = -99; for (let k = 0; k < m.n; k++) if (Math.floor((m.t0 + k * 3600 + 3600) / 86400) === d) { const v = m.h.temperature_2m[k]; if (num(v)) { a = Math.min(a, v); b = Math.max(b, v); } } return [a, b]; })();
  const f = r[1] - r[0] > .5 ? Math.min(1, Math.max(0, (T2 - r[0]) / (r[1] - r[0]))) : .5; return q[1] + (q[0] - q[1]) * f;
}
function compute(models, elev, alt, now, hours = 168, fix = null) {
  // i piani di pressione sotto il terreno non sono aria vera: i modelli li riempiono con una formula
  const H = [], air = p => { const q = p.filter(l => l.z > elev - 250); return q.length > 2 ? q : p; }, k2 = Math.max(0, 1 - Math.abs(alt - elev) / 300), start = Math.floor(now / 3600) * 3600;
  for (let j = 0; j < hours; j++) {
    const t = start + j * 3600, live = models.map(m => ({ m, i: (t - m.t0) / 3600 })).filter(o => o.i >= 0 && o.i < o.m.n);
    const P = blendProfile(live.map(o => o.m.prof[o.i]).filter(p => p.length)), R = [];
    for (const { m, i } of live) {
      const g = k => m.h[k]?.[i], p1 = m.h.precipitation?.[i + 1], mm = num(p1) ? Math.max(0, p1) : null, T2 = g('temperature_2m'), rh2 = g('relative_humidity_2m');
      if (!num(mm) || !num(T2)) continue; // la pioggia di un'ora è scritta alla fine di quell'ora
      const own = m.prof[i].length > 3, p = own ? m.prof[i] : P; let T = T2, Tw = num(rh2) ? wetBulb(T2, rh2, 1013 * Math.exp(-elev / 8000)) : T2 - 1;
      if (p.length && k2 < 1) { const a = air(p); T = T * k2 + atZ(a, 'T', alt) * (1 - k2); Tw = Tw * k2 + atZ(a, 'Tw', alt) * (1 - k2); }
      // senza dati in quota (sola fonte di riserva): gradiente medio, 6,5 °C ogni 1.000 m
      let line = p.length ? crossing(p, 'Tw', 1) : null, zero = p.length ? crossing(p, 'T', 0) : g('freezing_level_height');
      if (!p.length) { line = Math.max(0, elev + (Tw - 1) / .0055); zero ??= Math.max(0, elev + T / .0065); T += (elev - alt) * .0065; Tw += (elev - alt) * .0055; }
      const f = snowFrac(Tw);
      const cold = T; T -= k2 * habit(m, fix, j, i, T2); // solo la temperatura mostrata: con la perturbazione l'aria si rimescola e la conca non conta
      R.push({ id: m.id, w: m.w, wt: tw(m.id, m.w, j), mm, T, Tw, f, cm: mm * f * cmPerMm(cold), rain: mm * (1 - f), line, zero,
        low: g('cloud_cover_low'), mid: g('cloud_cover_mid'), high: g('cloud_cover_high'), wind: g('wind_speed_10m'), dir: g('wind_direction_10m'), gust: g('wind_gusts_10m'), day: g('is_day') });
    }
    if (!R.length) continue;
    const med = k => wMedian(R.map(r => [r[k], r.w])), avg = k => wMean(R.map(r => [r[k], r.w]));
    const o = { t, R, P, n: R.length, snowN: R.filter(r => r.cm >= .1).length, wetN: R.filter(r => r.mm >= .1).length };
    for (const k of ['T', 'Tw']) o[k] = wMedian(R.map(r => [r[k], r.wt]));
    for (const k of ['line', 'zero', 'low', 'mid', 'high', 'wind', 'gust']) o[k] = med(k);
    for (const k of ['cm', 'rain', 'mm']) o[k] = avg(k);
    o.Tlo = Math.min(...R.map(r => r.T)); o.Thi = Math.max(...R.map(r => r.T));
    o.day = (R.find(r => num(r.day))?.day ?? 1) === 1; o.icon = sky(o); H.push(o);
  }
  return H;
}
// Sole sopra l'orizzonte? (declinazione e angolo orario)
function sunUp(lat, lon, t) { const d = new Date(t * 1000), n = (Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - Date.UTC(d.getUTCFullYear(), 0, 0)) / 864e5, r = Math.PI / 180, dec = -23.44 * r * Math.cos(2 * Math.PI * (n + 10) / 365), h = (d.getUTCHours() + d.getUTCMinutes() / 60 + lon / 15 - 12) * 15 * r; return Math.sin(lat * r) * Math.sin(dec) + Math.cos(lat * r) * Math.cos(dec) * Math.cos(h) > -.01; }
// Fonte di riserva: MET Norvegia. Un valore all'ora per circa 2 giorni e mezzo, poi uno ogni 6 ore (le ore in mezzo sono interpolate)
function readMet(js, lat, lon) {
  const S = js.properties.timeseries.map(s => ({ t: Date.parse(s.time) / 1000, d: s.data.instant.details, p1: s.data.next_1_hours?.details?.precipitation_amount, p6: s.data.next_6_hours?.details?.precipitation_amount }));
  const K = { temperature_2m: 'air_temperature', relative_humidity_2m: 'relative_humidity', cloud_cover_low: 'cloud_area_fraction_low', cloud_cover_mid: 'cloud_area_fraction_medium', cloud_cover_high: 'cloud_area_fraction_high', wind_speed_10m: 'wind_speed' }, h = { time: [], precipitation: [null], wind_direction_10m: [], is_day: [] };
  for (const k in K) h[k] = [];
  S.forEach((a, j) => { const b = S[j + 1], n = b ? Math.round((b.t - a.t) / 3600) : 1; if (n < 1 || n > 12) return;
    for (let i = 0; i < n; i++) { const t = a.t + i * 3600, f = i / n; h.time.push(t); for (const k in K) { const x = a.d[K[k]], y = b ? b.d[K[k]] : x; h[k].push(num(x) ? (num(y) ? x + (y - x) * f : x) * (k === 'wind_speed_10m' ? 3.6 : 1) : null); } h.wind_direction_10m.push(a.d.wind_from_direction ?? null); h.is_day.push(sunUp(lat, lon, t) ? 1 : 0); h.precipitation.push(num(a.p1) && n === 1 ? a.p1 : num(a.p6) ? a.p6 / 6 : null); } });
  return { elevation: js.geometry.coordinates[2], hourly: h };
}
function sky(o) {
  if (o.mm >= .1 && o.wetN / o.n >= .4) { const f = o.mm - o.rain, q = f / o.mm; return q > .7 ? 'neve' : q < .3 ? 'pioggia' : 'mista'; }
  const c = Math.max(o.low ?? 0, o.mid ?? 0, (o.high ?? 0) * .5); return c < 20 ? 'sereno' : c < 55 ? 'poco' : c < 88 ? 'nuvoloso' : 'coperto';
}
// Somma i centimetri di ogni modello su un gruppo di ore
function totals(hrs) {
  const by = {}; for (const o of hrs) for (const r of o.R) { const b = by[r.id] ??= { id: r.id, w: r.w, cm: 0, rain: 0, k: 0 }; b.cm += r.cm; b.rain += r.rain; b.k++; }
  const v = Object.values(by).filter(b => b.k >= hrs.length * .8), cm = v.map(b => b.cm);
  return { v, n: v.length, yes: v.filter(b => b.cm >= 1).length, med: wMedian(v.map(b => [b.cm, b.w])) ?? 0, min: v.length ? Math.min(...cm) : 0, max: v.length ? Math.max(...cm) : 0, rain: wMedian(v.map(b => [b.rain, b.w])) ?? 0 };
}
// Nevicate: ore in cui almeno metà dei modelli vede neve, unendo le pause fino a 3 ore
function episodes(H) {
  const E = []; let c = null;
  H.forEach((o, j) => { if (o.snowN / o.n >= .5) { if (c && j - c.b <= 4) c.b = j; else E.push(c = { a: j, b: j }); } });
  return E.map(e => {
    const s = totals(H.slice(e.a, e.b + 1)), starts = [];
    for (const b of s.v) for (let j = Math.max(0, e.a - 6); j <= e.b; j++) if (H[j].R.find(r => r.id === b.id && r.cm >= .1)) { starts.push(H[j].t); break; }
    const lead = (H[e.a].t - H[0].t) / 3600, yes = s.v.filter(b => b.cm >= .5).length, q = s.n ? yes / s.n * (lead <= 48 ? 1 : lead <= 96 ? .75 : .5) : 0;
    return { ...e, ...s, yes, from: H[e.a].t, to: H[e.b].t + 3600, first: Math.min(...starts), last: Math.max(...starts), lead, conf: s.n < 3 ? 'bassa' : q >= .75 ? 'alta' : q >= .45 ? 'media' : 'bassa', line: wMedian(H.slice(e.a, e.b + 1).map(o => [o.line, 1])) };
  }).filter(e => e.med >= .5);
}
if (typeof module !== 'undefined') module.exports = { LEV, es, wetBulb, snowFrac, cmPerMm, atZ, crossing, wMedian, readModel, blendProfile, compute, totals, episodes, readMet, sunUp, setPesi: p => { PESI = p; } };
