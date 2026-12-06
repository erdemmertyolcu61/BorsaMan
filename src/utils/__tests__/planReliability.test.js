import { describe, it, expect } from 'vitest';
import { planReliability, PLAN_VERDICT_TEXT, PLAN_MIN_SAMPLE } from '../planReliability.js';

const sig = (symbol, day, planReturn, extra = {}) => ({ symbol, cls: 'buy', timestamp: `${day}T07:00:00Z`, planReturn, planExitReason: 'stop', planBarsHeld: 3, ...extra });

describe('planReliability', () => {
  it('kuralin sonucu: net (maliyet dusulur), karli oran; ayni hisse ayni gun bir kez', () => {
    const r = planReliability([sig('AAA', '2026-12-01', 5.3), sig('AAA', '2026-12-01', 5.3), sig('BBB', '2026-12-01', -2.7), sig('AAA', '2026-12-02', 0.3)]);
    expect(r.n).toBe(3);
    expect(r.avgNet).toBeCloseTo((5 - 3 + 0) / 3, 6);
    expect(r.winPct).toBeCloseTo(100 / 3, 6);
  });

  it('pencere bitmeyen islem kapanana sayilmaz; SAT ve plansiz kayit yok sayilir', () => {
    const r = planReliability([
      sig('AAA', '2026-12-01', 2.3, { planExitReason: 'timeout', planBarsHeld: 4 }),
      sig('BBB', '2026-12-01', 1, { planExitReason: 'timeout', planBarsHeld: 30 }),
      { ...sig('CCC', '2026-12-01', 9), cls: 'sell' },
      { symbol: 'DDD', cls: 'buy', timestamp: '2026-12-01' },
    ]);
    expect(r.n).toBe(1);
    expect(r.open).toBe(1);
    expect(r.avgOpenNet).toBeCloseTo(2, 6);
  });

  it('karar: az veri / artida / ekside / ayrismiyor', () => {
    expect(planReliability([sig('A', '2026-12-01', 1)]).verdict).toBe('few');
    const many = (f) => Array.from({ length: PLAN_MIN_SAMPLE }, (_, i) => sig(`S${i}`, '2026-12-01', f(i)));
    expect(planReliability(many((i) => -2.5 + (i % 3) * 0.2)).verdict).toBe('negative');
    expect(planReliability(many((i) => 3 + (i % 3) * 0.2)).verdict).toBe('positive');
    expect(planReliability(many((i) => (i % 2 ? 6 : -5))).verdict).toBe('flat');
    expect(Object.keys(PLAN_VERDICT_TEXT).sort()).toEqual(['few', 'flat', 'negative', 'positive']);
  });

  it('bos girdi', () => {
    expect(planReliability(null)).toMatchObject({ n: 0, avgNet: null, verdict: 'few' });
  });

  it('v31.64: XU100 verilirse kapanan sinyaller ayni gunlerdeki endeksle karsilastirilir', () => {
    const xu = [
      { date: '2026-11-27', open: 100, close: 100 }, { date: '2026-11-30', open: 100, close: 99 },
      { date: '2026-12-01', open: 99, close: 98 }, { date: '2026-12-02', open: 98, close: 97 },
    ];
    const r = planReliability([
      sig('AAA', '2026-11-30', -0.7),                                                      // 3 seans: XU100 100 → 97
      sig('BBB', '2026-11-27', 1.3, { entryBasis: 'next_session', entryFillDay: '2026-11-30' }),
      sig('CCC', '2026-11-30', 2.3, { planExitReason: 'timeout', planBarsHeld: 2 }),      // suruyor → karsilastirilmaz
    ], { indexBars: xu });
    expect(r.index.n).toBe(2);
    expect(r.index.avgIdx).toBeCloseTo(-3, 9);
    expect(r.index.avgExcess).toBeCloseTo(((-1 + 3) + (1 + 3)) / 2, 9);
    expect(planReliability([sig('AAA', '2026-11-30', 1)]).index).toBeNull();
  });
});
