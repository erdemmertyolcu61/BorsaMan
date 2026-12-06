// ════════════════════════════════════════════════════════════════════
// indexRelative.js — islemi ayni gunlerdeki XU100 ile karsilastir (v31.64)
// ════════════════════════════════════════════════════════════════════
//
// Neden: AL havuzunun 10 seanslik getirisinin ~%90'i piyasanin kendisi (586 hisse, 2022-09 →
// 2026-11: havuz +2,19, evren ortalamasinin ustunde +0,24 — her yil artı ama kucuk). Mutlak
// sonuc "secim mi kotu, piyasa mi dustu" ayrimini yapamaz: telefonda 06.12.2026'da kapanan 45
// AL sinyali −2,89, ayni gunlerde XU100 −1,71 (fark −1,19, aralik −2,17 … −0,20).
//
// Pencere: giris seansinin ACILISI → cikis seansinin KAPANISI (islem kac seans tuttuysa endekste
// de o kadar seans). Islemin neti maliyet sonrasi, endeks maliyetsiz — "ayni gunlerde endeksi
// alsaydim" karsilastirmasi. Seans ici girislerde (canli fiyat) endeks yine acilistan olculur:
// yaklasik. Endeks acilisi yoksa / yaklasiksa onceki kapanis kullanilir.
// ════════════════════════════════════════════════════════════════════

import { istanbulDayKey } from './signalPerfHistory.js';

export const INDEX_SYMBOL = 'XU100';

/**
 * @param {Array<{date:any, open?:number, close:number, _openApprox?:boolean, _isForming?:boolean}>} indexBars kronolojik
 * @param {string} startDay giris seansi (YYYY-MM-DD)
 * @param {number} sessions islemin tuttugu seans (>= 1)
 * @returns {{pct:number, startDay:string, endDay:string}|null} endekste o pencere yoksa / bitmediyse null
 */
export function indexWindowReturn(indexBars, startDay, sessions, dayKey = istanbulDayKey) {
  if (!Array.isArray(indexBars) || !indexBars.length || !startDay || !(Number(sessions) >= 1)) return null;
  let i0 = -1;
  for (let i = 0; i < indexBars.length; i++) {
    const k = dayKey(indexBars[i]?.date);
    if (k && k >= startDay) { i0 = i; break; }
  }
  if (i0 < 0 || dayKey(indexBars[i0].date) !== startDay) return null;
  const i1 = i0 + Math.round(Number(sessions)) - 1;
  if (i1 >= indexBars.length) return null;
  const b0 = indexBars[i0], b1 = indexBars[i1];
  if (!b1 || b1._isForming) return null;
  const prevClose = i0 > 0 ? Number(indexBars[i0 - 1]?.close) : NaN;
  const open = Number(b0.open) > 0 && !b0._openApprox ? Number(b0.open) : (prevClose > 0 ? prevClose : NaN);
  const close = Number(b1.close);
  if (!(open > 0) || !(close > 0)) return null;
  return { pct: (close / open - 1) * 100, startDay, endDay: dayKey(b1.date) };
}

/** Sinyal takibi kaydinin giris seansi — planSimulation'in kullandigi gunle ayni (sessionEntry.settlementView). */
export function signalStartDay(s, dayKey = istanbulDayKey) {
  if (!s) return null;
  if (s.entryBasis === 'next_session') return s.entryFillDay || null;
  return dayKey(s.timestamp) || null;
}

/** Ortalama + %95 aralik (n >= 3). */
export function meanCi(xs) {
  const n = xs.length;
  if (!n) return { n: 0, mean: null, lo: null, hi: null };
  const mean = xs.reduce((a, x) => a + x, 0) / n;
  if (n < 3) return { n, mean, lo: null, hi: null };
  const sd = Math.sqrt(xs.reduce((a, x) => a + (x - mean) ** 2, 0) / (n - 1));
  const half = 1.96 * sd / Math.sqrt(n);
  return { n, mean, lo: mean - half, hi: mean + half };
}

/**
 * Islem listesini endeksle karsilastir.
 * @param {Array<{net:number, startDay:string, sessions:number}>} trades
 * @returns {{n:number, avgNet:number|null, avgIdx:number|null, avgExcess:number|null, lo:number|null, hi:number|null,
 *   beatPct:number|null, verdict:'few'|'above'|'below'|'flat'}}
 */
export function compareToIndex(trades, indexBars, { minSample = 30, dayKey = istanbulDayKey } = {}) {
  const nets = [], idx = [], exc = [];
  for (const t of Array.isArray(trades) ? trades : []) {
    if (!Number.isFinite(t?.net)) continue;
    const w = indexWindowReturn(indexBars, t.startDay, t.sessions, dayKey);
    if (!w) continue;
    nets.push(t.net); idx.push(w.pct); exc.push(t.net - w.pct);
  }
  const ci = meanCi(exc);
  const avg = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
  const verdict = ci.n < minSample ? 'few' : ci.lo > 0 ? 'above' : ci.hi < 0 ? 'below' : 'flat';
  return {
    n: ci.n, avgNet: avg(nets), avgIdx: avg(idx), avgExcess: ci.mean, lo: ci.lo, hi: ci.hi,
    beatPct: ci.n ? (exc.filter((x) => x > 0).length / ci.n) * 100 : null, verdict,
  };
}

export const INDEX_VERDICT_TEXT = Object.freeze({
  few: 'Endeksle karşılaştırma için henüz az işlem.',
  above: 'Seçim aynı günlerde endeksten iyi (%95 aralığın tamamı artı).',
  below: 'Seçim aynı günlerde endeksin gerisinde (%95 aralığın tamamı eksi).',
  flat: 'Endeksten ayrışmıyor — sonucu çoğunlukla piyasanın yönü belirliyor.',
});
