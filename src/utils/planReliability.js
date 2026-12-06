// ════════════════════════════════════════════════════════════════════
// planReliability.js — "Guvenilirlik": AL sinyallerinin KURALLA sonucu (v31.62)
// ════════════════════════════════════════════════════════════════════
//
// Eski "guvenilirlik skoru" = kazanma orani × 0,5 + orneklem × 20 + 5G getirisi × 0,3 idi.
// Kazanma orani "fiyat +%5'e / hedefe degdi mi" tanimiyla sayiliyordu; urunun kurali ise yalniz
// trailing stop ve o kuralin olculmus kazanma orani zaten ~%38 (kazanclar az ama buyuk). Yani
// skor strateji para kazanirken bile yukselemezdi (telefonda 06.12.2026: 42). Yerine kuralin
// kendisi: sinyal basina net plan getirisi (planSimulation, resmi barlardan), karli oran ve
// sonucun sifirdan ayrisip ayrismadigi.
//
// Telefon her taramayi ayri kaydeder (ayni hisse ayni gun birkac kez) — olcum tekrarsiz:
// hisse + giris gunu basina bir kayit.
// ════════════════════════════════════════════════════════════════════

import { MAX_PLAN_BARS } from './planSimulation.js';
import { compareToIndex, signalStartDay } from './indexRelative.js';

export const PLAN_COST_PCT = 0.3;
export const PLAN_MIN_SAMPLE = 30;

const isNum = Number.isFinite;
const dayOf = (s) => String(s?.entryFillDay || s?.sessionDay || s?.timestamp || '').slice(0, 10);

/**
 * @param {Array} signals sinyal takibi kayitlari
 * @param {{indexBars?:Array}} [opts] indexBars: XU100 gunluk barlari — verilirse her kapanan sinyal
 *   ayni gunlerdeki endeksle karsilastirilir (v31.64, `indexRelative.js`)
 * @returns {{n:number, avgNet:number|null, winPct:number|null, lo:number|null, hi:number|null,
 *   open:number, avgOpenNet:number|null, verdict:'few'|'positive'|'negative'|'flat', index:object|null}}
 */
export function planReliability(signals, { cost = PLAN_COST_PCT, minSample = PLAN_MIN_SAMPLE, indexBars = null } = {}) {
  const seen = new Set();
  const closed = [], open = [], trades = [];
  for (const s of Array.isArray(signals) ? signals : []) {
    if (!s || s.cls !== 'buy' || !isNum(s.planReturn)) continue;
    const key = `${s.symbol}|${dayOf(s)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const net = s.planReturn - cost;
    const final = s.planExitReason === 'stop' || (isNum(s.planBarsHeld) && s.planBarsHeld >= MAX_PLAN_BARS);
    (final ? closed : open).push(net);
    if (final) trades.push({ net, startDay: signalStartDay(s), sessions: s.planBarsHeld });
  }
  const n = closed.length;
  const mean = n ? closed.reduce((a, x) => a + x, 0) / n : null;
  let lo = null, hi = null;
  if (n >= 3) {
    const sd = Math.sqrt(closed.reduce((a, x) => a + (x - mean) ** 2, 0) / (n - 1));
    const half = 1.96 * sd / Math.sqrt(n);
    lo = mean - half; hi = mean + half;
  }
  const verdict = n < minSample ? 'few' : lo > 0 ? 'positive' : hi < 0 ? 'negative' : 'flat';
  return {
    n, avgNet: mean, winPct: n ? (closed.filter((x) => x > 0).length / n) * 100 : null, lo, hi,
    open: open.length, avgOpenNet: open.length ? open.reduce((a, x) => a + x, 0) / open.length : null,
    verdict,
    index: Array.isArray(indexBars) && indexBars.length ? compareToIndex(trades, indexBars, { minSample }) : null,
  };
}

export const PLAN_VERDICT_TEXT = Object.freeze({
  few: 'Henüz az veri — 30 kapanan sinyalden önce bir şey söylemez.',
  positive: 'Artıda ve sıfırdan ayrışıyor (%95 aralığın tamamı artı).',
  negative: 'Ekside ve sıfırdan ayrışıyor (%95 aralığın tamamı eksi).',
  flat: 'Sıfırdan ayrışmıyor — artı da eksi de olabilir.',
});
