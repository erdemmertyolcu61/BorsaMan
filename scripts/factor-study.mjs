#!/usr/bin/env node
// ════════════════════════════════════════════════════════════════════
// factor-study.mjs — KLASIK HISSE FAKTORLERI VE PIYASA ZAMANLAMASI AL HAVUZUNDA (06.12.2026)
// ════════════════════════════════════════════════════════════════════
//
// NEDEN VAR: kullanici — "daha iyi hisse okuyalim, daha karli olalim, eksik ne goruyorsan uygula".
// Olculen her sey (skor, yarin-potansiyeli, guven, sakinlik, ogrenen swing modeli, bilanço)
// AL havuzunu siralamadi. feature-edge-study satirlarinda ise hic siralayici olarak denenmemis
// klasik faktorler duruyor: 1/3/6/12 aylik getiri (momentum), 52 haftalik zirveye uzaklik,
// MA200'e gore konum, oynaklik, likidite, kisa vadeli geri donus. Ayrica gun-duzeyi piyasa
// durumu (XU100'un MA50/MA200'e gore yeri, 1-3 aylik endeks getirisi, genislik) — bugunku
// kapi yalniz MA20 + 5 gun egimine bakiyor.
//
// KARAR KURALI (sonuclar gorulmeden yazildi):
//   Faktor AL sirasina ancak su durumda girer: ust dilim − alt dilim farki (urunun cikisi
//   planL) A kesif VE B dogrulama kumesinde artı ve t(ay) >= 2, "sonra" doneminde artı,
//   eski paper cikisi (planP) ve 10 seans tutma (r10) ile ayni yon, 2023–2026 yillarinin
//   en az 3'unde artı. Ayrica ilk 3'un havuzdan farki ayni kosullarda artı.
//   Piyasa filtresi ancak su durumda girer: disarida kalan gunlerin islem basina neti hem
//   A hem B hisselerinde iceride kalanlardan dusuk ve eksi, yillarin en az 3'unde ayni yon,
//   "sonra" doneminde de ayni yon.
//   t(ay): gunluk farklarin AYLIK ortalamalari uzerinden t — ust uste binen tutma
//   pencereleri gunluk t'yi sisirir.
//
// KULLANIM: node --max-old-space-size=8000 scripts/factor-study.mjs [--only faktor,zaman]
// Onkosul: node scripts/feature-edge-study.mjs (satirlar .replay-cache/feature-rows-5y.json)
// ════════════════════════════════════════════════════════════════════

import { loadRows, COST_PCT, DISCOVERY_END } from './feature-edge-study.mjs';

const argv = process.argv.slice(2);
const arg = (k, d = null) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const ONLY = (arg('--only', '') || '').split(',').filter(Boolean);
const want = (s) => !ONLY.length || ONLY.includes(s);
const MIN_DAY = 10;

const isNum = (x) => typeof x === 'number' && Number.isFinite(x);
const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : NaN);
const sd = (a) => { const m = mean(a); return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / Math.max(1, a.length - 1)); };
const tstat = (a) => (a.length > 2 ? mean(a) / (sd(a) / Math.sqrt(a.length)) : NaN);
const f2 = (v, w = 6) => (Number.isFinite(v) ? (v >= 0 ? '+' : '') + v.toFixed(2) : '-').padStart(w);
const f1 = (v, w = 5) => (Number.isFinite(v) ? (v >= 0 ? '+' : '') + v.toFixed(1) : '-').padStart(w);
/** [{d, v}] → aylik ortalamalar uzerinden t */
function tMonthly(pts) {
  const m = new Map();
  for (const { d, v } of pts) { const k = d.slice(0, 7); if (!m.has(k)) m.set(k, []); m.get(k).push(v); }
  return tstat([...m.values()].map(mean));
}

const rows = await loadRows();
const pass = rows.filter((r) => !r.art && !r.artB && r.rej == null && isNum(r.planL));
const EXITS = { planL: (r) => r.planL, planP: (r) => r.planP, r10: (r) => r.r10 };
const net = (ex, r) => { const v = EXITS[ex](r); return isNum(v) ? v - COST_PCT : NaN; };
const SAMPLES = [
  ['A kesif', (r) => r.ab === 'A' && r.d <= DISCOVERY_END],
  ['B dogrul.', (r) => r.ab === 'B' && r.d <= DISCOVERY_END],
  ['sonra', (r) => r.d > DISCOVERY_END],
];
const YEARS = ['2023', '2024', '2025', '2026'];
const byDay = (rs) => { const m = new Map(); for (const r of rs) { if (!m.has(r.d)) m.set(r.d, []); m.get(r.d).push(r); } return m; };
const days = [...new Set(pass.map((r) => r.d))].sort();
console.log(`AL havuzu (canli filtreden gecen, temiz): ${pass.length} aday · ${new Set(pass.map((r) => r.sym)).size} hisse · ${days.length} gun (${days[0]} → ${days[days.length - 1]})`);

// ── 1. faktorler ───────────────────────────────────────────────────
const FACTORS = {
  'geri donus 1h': (r) => (isNum(r.ret5) ? -r.ret5 : NaN),
  'mom 1a': (r) => r.ret20,
  'mom 3a': (r) => r.ret63,
  'mom 6a': (r) => r.ret126,
  'mom 12a': (r) => r.ret252,
  '52h zirve yak.': (r) => r.dHi252,
  '3a zirve yak.': (r) => r.dHi63,
  'MA200 ustu': (r) => r.m200,
  'dusuk oynaklik': (r) => (isNum(r.rv20) ? -r.rv20 : NaN),
  'likidite': (r) => r.tl20,
  'canli sira': (r) => r.confA + (r.near ? 15 : r.early ? 10 : 0) + (r.sc >= 75 ? 20 : r.sc >= 65 ? -8 : 0),
};
/** gun icinde faktore gore 5 dilim; donus: dilim ortalamalari + gunluk (ust−alt) ve (ilk3−havuz) */
function factorEval(fn, ex, filt) {
  const q = [[], [], [], [], []], spread = [], top3 = [];
  for (const [d, rs0] of byDay(pass.filter(filt))) {
    const rs = rs0.map((r) => [fn(r), net(ex, r)]).filter(([f, y]) => isNum(f) && isNum(y));
    if (rs.length < MIN_DAY) continue;
    rs.sort((a, b) => b[0] - a[0]);
    const n = rs.length, qq = [[], [], [], [], []];
    rs.forEach(([, y], i) => qq[Math.min(4, Math.floor((i / n) * 5))].push(y));
    qq.forEach((a, k) => q[k].push(...a));
    spread.push({ d, v: mean(qq[0]) - mean(qq[4]) });
    top3.push({ d, v: mean(rs.slice(0, 3).map((x) => x[1])) - mean(rs.map((x) => x[1])) });
  }
  return { q: q.map(mean), spread, top3 };
}
if (want('faktor')) {
  console.log('\n══ FAKTORLER: gun icinde ust dilim − alt dilim (islem basina net, puan) · t(ay) ══');
  console.log('faktor'.padEnd(16) + 'cikis ' + SAMPLES.map(([n]) => n.padStart(15)).join('') + '  | ilk3−havuz: ' + SAMPLES.map(([n]) => n.padStart(13)).join('') + ' | yillar (fark, planL)');
  for (const [name, fn] of Object.entries(FACTORS)) {
    for (const ex of Object.keys(EXITS)) {
      let line = (ex === 'planL' ? name : '').padEnd(16) + ex.padEnd(6);
      const t3 = [];
      for (const [, f] of SAMPLES) {
        const r = factorEval(fn, ex, f);
        line += (f2(mean(r.spread.map((p) => p.v))) + ' (' + f1(tMonthly(r.spread)) + ')').padStart(15);
        t3.push((f2(mean(r.top3.map((p) => p.v))) + '(' + f1(tMonthly(r.top3), 4) + ')').padStart(13));
      }
      line += '  | ' + t3.join('');
      if (ex === 'planL') {
        const ys = YEARS.map((y) => { const r = factorEval(fn, ex, (x) => x.d.startsWith(y)); return `${y.slice(2)} ${f2(mean(r.spread.map((p) => p.v)), 5)}`; });
        line += ' | ' + ys.join(' ');
      }
      console.log(line);
    }
  }
  console.log('\n  dilimler (tum donem, planL; 1 = faktorun en yuksek oldugu dilim):');
  for (const [name, fn] of Object.entries(FACTORS)) {
    const r = factorEval(fn, 'planL', () => true);
    console.log('  ' + name.padEnd(16) + r.q.map((v, k) => `${k + 1}: ${f2(v)}`).join('  '));
  }
}

// ── 2. piyasa zamanlamasi ──────────────────────────────────────────
if (want('zaman')) {
  const dayRows = byDay(pass);
  const D = [...dayRows].map(([d, rs]) => ({ d, rs, x: rs[0] }));
  const CONDS = {
    'kapi YUKSELIS': (x) => x.regT === 'BULL', 'kapi YATAY': (x) => x.regT === 'NEUTRAL', 'kapi DUSUS': (x) => x.regT === 'BEAR',
    'XU100 > MA50': (x) => x.x50 > 0, 'XU100 < MA50': (x) => x.x50 <= 0,
    'XU100 > MA200': (x) => x.x200 > 0, 'XU100 < MA200': (x) => x.x200 <= 0,
    'XU100 1a > 0': (x) => x.xr20 > 0, 'XU100 1a <= 0': (x) => x.xr20 <= 0,
    'XU100 3a > 0': (x) => x.xr63 > 0, 'XU100 3a <= 0': (x) => x.xr63 <= 0,
    'genislik50 >60': (x) => x.br50 > 60, 'genislik50 40-60': (x) => x.br50 > 40 && x.br50 <= 60, 'genislik50 <=40': (x) => x.br50 <= 40,
    'YATAY & MA50 ustu': (x) => x.regT === 'NEUTRAL' && x.x50 > 0, 'YATAY & MA50 alti': (x) => x.regT === 'NEUTRAL' && x.x50 <= 0,
    'YUKS. & MA200 alti': (x) => x.regT === 'BULL' && x.x200 <= 0, 'YUKS. & MA200 ustu': (x) => x.regT === 'BULL' && x.x200 > 0,
  };
  const SYMS = [['A hisse', (r) => r.ab === 'A'], ['B hisse', (r) => r.ab === 'B']];
  console.log('\n══ PIYASA DURUMU: o gunun AL havuzunun islem basina neti (planL), kosula gore ══');
  console.log('kosul'.padEnd(20) + '  gun   islem ' + SYMS.map(([n]) => n.padStart(9)).join('') + '  oncesi  sonra  t(ay) | yillar');
  for (const [name, c] of Object.entries(CONDS)) {
    const ds = D.filter((o) => isNum(o.x.x50) && c(o.x));
    const all = ds.flatMap((o) => o.rs.map((r) => net('planL', r)).filter(isNum));
    const per = (f) => mean(ds.flatMap((o) => o.rs.filter(f).map((r) => net('planL', r)).filter(isNum)));
    const pts = ds.map((o) => ({ d: o.d, v: mean(o.rs.map((r) => net('planL', r)).filter(isNum)) })).filter((p) => isNum(p.v));
    const ys = YEARS.map((y) => `${y.slice(2)} ${f2(mean(ds.filter((o) => o.d.startsWith(y)).flatMap((o) => o.rs.map((r) => net('planL', r)).filter(isNum))), 5)}`);
    console.log(name.padEnd(20) + String(ds.length).padStart(5) + String(all.length).padStart(8) + SYMS.map(([, f]) => f2(per(f), 9)).join('')
      + f2(per((r) => r.d <= DISCOVERY_END), 8) + f2(per((r) => r.d > DISCOVERY_END), 7) + f1(tMonthly(pts), 6) + ' | ' + ys.join(' '));
  }
}
