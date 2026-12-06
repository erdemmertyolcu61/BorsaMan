#!/usr/bin/env node
// ════════════════════════════════════════════════════════════════════
// exit-time-study.mjs — TRAILING'E ZAMAN STOPU EKLEMEK KAZANDIRIR MI? (06.12.2026)
// ════════════════════════════════════════════════════════════════════
//
// NEDEN VAR: CLAUDE.md "Cikis" satirinda olculmemis bir ipucu duruyordu: paper motorunun eski
// cikisindan hedef kaldirilip 3. gun tabani birakilinca (+%1'in altindaysa kapat) 257 hissede
// islem basina +1,14, yalniz-trailing +0,70. "Walk-forward taramasi gerekir" diye birakilmisti.
// Bu calisma urunun kuralina (yalniz trailing) bir ZAMAN STOPU ekleyen aileyi tarar:
//   k seans sonra (k+1. seansin acilisinda) kazanc +g%'nin altindaysa acilistan sat
//   once  = yalniz o an bir kez bakilir; taban = k. seanstan sonra +g% surekli taban olur
// ve en iyisini GECMISTE secip GELECEKTE sinar (yil yil ileri-yuruyus, secim A hisselerinde,
// sinama B hisselerinde).
//
// KARAR KURALI (sonuclar gorulmeden yazildi):
//   Ileri-yuruyusle secilen degisken, sinama yillarinin (2024, 2025, 2026) HER BIRINDE ve
//   "sonra" doneminde trailing'den iyiyse VE ayni degisken A ve B kumelerinde ayri ayri
//   trailing'den iyi, kotu uc (p5) daha kotu degilse urunun kuralina girer. Aksi halde girmez.
//
// KULLANIM: node --max-old-space-size=8000 scripts/exit-time-study.mjs
// ════════════════════════════════════════════════════════════════════

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadRows, COST_PCT, DISCOVERY_END } from './feature-edge-study.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CACHE = path.join(HERE, '..', '.replay-cache');
const TODAY = new Date().toISOString().slice(0, 10);
const isNum = (x) => typeof x === 'number' && Number.isFinite(x);
const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : NaN);
const f2 = (v, w = 7) => (Number.isFinite(v) ? (v >= 0 ? '+' : '') + v.toFixed(2) : '-').padStart(w);
const q = (a, p) => { const s = a.slice().sort((x, y) => x - y); return s[Math.floor((s.length - 1) * p)]; };

/** urunun kurali (planSimulation) + istege bagli zaman stopu. */
function simExit(entry, stop0, bars, start, { k = null, g = 0, mode = 'once', maxBars = 30, be = 3, act = 5, lock = 0.5 } = {}) {
  let stop = isNum(stop0) ? stop0 : null, peak = entry, held = 0, last = null;
  const floorPx = entry * (1 + g / 100);
  for (let i = start; i < bars.length && held < maxBars; i++) {
    const b = bars[i]; held++; last = b.close;
    const done = held - 1;                                       // bu seanstan once tamamlanan seans
    const timeOn = k != null && (mode === 'once' ? done === k : done >= k);
    if (timeOn && b.open < floorPx) return { ret: (b.open / entry - 1) * 100, held, exit: 'time' };
    if (stop != null && b.low <= stop) return { ret: (Math.min(stop, b.open) / entry - 1) * 100, held, exit: 'stop' };
    if (timeOn && mode === 'floor' && b.low < floorPx) return { ret: g, held, exit: 'time' };
    if (b.high > peak) peak = b.high;
    const pg = (peak / entry - 1) * 100;
    if (pg >= act) { const l = entry + (peak - entry) * lock; if (stop == null || l > stop) stop = l; }
    else if (pg >= be && (stop == null || entry > stop)) stop = entry;
  }
  return last == null ? null : { ret: (last / entry - 1) * 100, held, exit: 'timeout', open: held < maxBars };
}

const VARIANTS = { trailing: {} };
for (const k of [2, 3, 5, 7, 10]) for (const g of [0, 1, 2]) for (const mode of ['once', 'floor']) VARIANTS[`${mode} k${k} g${g}`] = { k, g, mode };

const rows = (await loadRows()).filter((r) => !r.art && !r.artB && r.rej == null && isNum(r.planL) && isNum(r.stopLPct));
const bySym = new Map();
for (const r of rows) { if (!bySym.has(r.sym)) bySym.set(r.sym, []); bySym.get(r.sym).push(r); }
const names = Object.keys(VARIANTS);
const OUT = new Map(names.map((n) => [n, new Float64Array(rows.length).fill(NaN)]));
const idxOf = new Map(rows.map((r, i) => [r, i]));
let mism = 0, chk = 0;
for (const [sym, rs] of bySym) {
  const bars = JSON.parse(fs.readFileSync(path.join(CACHE, `${sym}_5y.json`), 'utf8'))
    .filter((b) => b && b.date < TODAY && [b.open, b.high, b.low, b.close].every((v) => isNum(v) && v > 0) && isNum(b.volume));
  const pos = new Map(bars.map((b, i) => [b.date, i]));
  for (const r of rs) {
    const t = pos.get(r.d), s = pos.get(r.fd); if (t == null || s == null) continue;
    const entry = bars[s].open, stop = bars[t].close * (1 - r.stopLPct / 100);
    for (const n of names) {
      const o = simExit(entry, stop, bars, s, VARIANTS[n]);
      if (o && !o.open) OUT.get(n)[idxOf.get(r)] = o.ret - COST_PCT;
    }
    const base = OUT.get('trailing')[idxOf.get(r)];
    if (isNum(base)) { chk++; if (Math.abs(base + COST_PCT - r.planL) > 0.02) mism++; }
  }
}
console.log(`havuz ${rows.length} aday; tamamlanan islemlerde planL ile esitlik: ${chk - mism}/${chk} (uyusmayan ${mism})`);

const SETS = {
  'A kesif': (r) => r.ab === 'A' && r.d <= DISCOVERY_END, 'B dogrul.': (r) => r.ab === 'B' && r.d <= DISCOVERY_END, sonra: (r) => r.d > DISCOVERY_END,
  2023: (r) => r.d.startsWith('2023'), 2024: (r) => r.d.startsWith('2024'), 2025: (r) => r.d.startsWith('2025'), 2026: (r) => r.d.startsWith('2026') && r.d <= DISCOVERY_END,
};
const statOf = (n, f) => { const v = []; rows.forEach((r, i) => { const x = OUT.get(n)[i]; if (isNum(x) && f(r)) v.push(x); }); return v; };
console.log('\n══ ISLEM BASINA NET (%0,3 maliyet) — degisken × orneklem; ayrica tumunde p5, karli %, ort. seans ══');
console.log('degisken'.padEnd(16) + Object.keys(SETS).map((s) => s.padStart(10)).join('') + '      p5  karli');
const allRes = {};
for (const n of names) {
  const vals = Object.fromEntries(Object.entries(SETS).map(([s, f]) => [s, mean(statOf(n, f))]));
  allRes[n] = vals;
  const all = statOf(n, () => true);
  console.log(n.padEnd(16) + Object.values(vals).map((v) => f2(v, 10)).join('') + f2(q(all, 0.05), 8) + ('%' + (100 * all.filter((x) => x > 0).length / all.length).toFixed(0)).padStart(6));
}

console.log('\n══ ILERI-YURUYUS: secim = sinama yilindan 45+ gun once biten A-hisse verisinde en iyi; sinama = o yilin B hisseleri ══');
const minus = (d, k) => new Date(Date.parse(d) - k * 864e5).toISOString().slice(0, 10);
for (const [Y, lo, hi] of [['2024', '2024-01-01', '2025-01-01'], ['2025', '2025-01-01', '2026-01-01'], ['2026', '2026-01-01', DISCOVERY_END], ['sonra', DISCOVERY_END, '9999']]) {
  const cut = minus(lo, 45);
  let best = null, bv = -Infinity;
  for (const n of names) { const v = mean(statOf(n, (r) => r.ab === 'A' && r.d < cut)); if (v > bv) { bv = v; best = n; } }
  const test = (n) => mean(statOf(n, (r) => (Y === 'sonra' ? r.d > lo : r.ab === 'B' && r.d >= lo && r.d < hi)));
  console.log(`  ${Y.padEnd(6)} secilen ${best.padEnd(14)} (egitim ${f2(bv)})  sinama: secilen ${f2(test(best))}  trailing ${f2(test('trailing'))}  fark ${f2(test(best) - test('trailing'))}`);
}

console.log('\n══ GECE BOSLUGU: havuzun aksam kapanisindan ertesi acilisa ortalama (puan) ══');
for (const [s, f] of Object.entries(SETS)) { const g = rows.filter(f).map((r) => r.gap).filter(isNum); console.log(`  ${s.padEnd(10)} ${f2(mean(g))}  (n ${g.length})`); }
