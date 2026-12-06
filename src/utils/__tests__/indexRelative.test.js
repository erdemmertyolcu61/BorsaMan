import { describe, it, expect } from 'vitest';
import { indexWindowReturn, signalStartDay, compareToIndex, meanCi, INDEX_VERDICT_TEXT } from '../indexRelative.js';

const bar = (date, open, close, extra = {}) => ({ date, open, high: Math.max(open, close), low: Math.min(open, close), close, ...extra });
const XU = [
  bar('2026-11-27', 100, 100),
  bar('2026-11-30', 101, 102),
  bar('2026-12-01', 102, 99),
  bar('2026-12-02', 99, 98),
  bar('2026-12-03', 98, 103),
];

describe('indexWindowReturn', () => {
  it('giris seansinin acilisi → cikis seansinin kapanisi, islemle ayni seans sayisi', () => {
    expect(indexWindowReturn(XU, '2026-11-30', 1).pct).toBeCloseTo((102 / 101 - 1) * 100, 9);
    const w = indexWindowReturn(XU, '2026-11-30', 3);
    expect(w.pct).toBeCloseTo((98 / 101 - 1) * 100, 9);
    expect(w.endDay).toBe('2026-12-02');
  });
  it('endekste o seans yoksa ya da pencere bitmediyse karsilastirma yok', () => {
    expect(indexWindowReturn(XU, '2026-11-28', 1)).toBeNull();          // cumartesi
    expect(indexWindowReturn(XU, '2026-12-02', 5)).toBeNull();
    expect(indexWindowReturn([...XU.slice(0, 4), bar('2026-12-03', 98, 103, { _isForming: true })], '2026-12-02', 2)).toBeNull();
    expect(indexWindowReturn(null, '2026-12-02', 1)).toBeNull();
    expect(indexWindowReturn(XU, '2026-12-02', 0)).toBeNull();
  });
  it('acilis yoksa / yaklasiksa onceki kapanis', () => {
    const xu = [bar('2026-11-27', 100, 100), bar('2026-11-30', 104, 102, { _openApprox: true })];
    expect(indexWindowReturn(xu, '2026-11-30', 1).pct).toBeCloseTo(2, 9);
  });
});

describe('signalStartDay', () => {
  it('seans disi sinyal dolan seanstan, digerleri sinyal gununden (planSimulation ile ayni)', () => {
    expect(signalStartDay({ entryBasis: 'next_session', entryFillDay: '2026-11-30', timestamp: '2026-11-27T15:20:00Z' })).toBe('2026-11-30');
    expect(signalStartDay({ entryBasis: 'next_session', timestamp: '2026-11-27T15:20:00Z' })).toBeNull();
    expect(signalStartDay({ entryBasis: 'live', timestamp: '2026-12-02T07:06:21Z' })).toBe('2026-12-02');
  });
});

describe('compareToIndex', () => {
  it('islem neti − ayni gunlerde endeks; karar esikleri', () => {
    const r = compareToIndex([{ net: -1, startDay: '2026-11-30', sessions: 3 }, { net: 4, startDay: '2026-12-02', sessions: 2 }, { net: 9, startDay: '2026-12-04', sessions: 1 }], XU);
    expect(r.n).toBe(2);                                                   // son islemin seansi endekste yok
    const i1 = (98 / 101 - 1) * 100, i2 = (103 / 99 - 1) * 100;
    expect(r.avgIdx).toBeCloseTo((i1 + i2) / 2, 9);
    expect(r.avgExcess).toBeCloseTo(((-1 - i1) + (4 - i2)) / 2, 9);
    expect(r.beatPct).toBe(50);
    expect(r.verdict).toBe('few');
    const many = (net) => Array.from({ length: 30 }, (_, i) => ({ net: net + (i % 3) * 0.1, startDay: '2026-11-30', sessions: 1 }));
    expect(compareToIndex(many(3), XU).verdict).toBe('above');
    expect(compareToIndex(many(-3), XU).verdict).toBe('below');
    const idx = (102 / 101 - 1) * 100;
    expect(compareToIndex([...many(idx + 3), ...many(idx - 3)], XU).verdict).toBe('flat');
    expect(Object.keys(INDEX_VERDICT_TEXT).sort()).toEqual(['above', 'below', 'few', 'flat']);
  });
  it('meanCi', () => {
    expect(meanCi([]).mean).toBeNull();
    expect(meanCi([1, 2]).lo).toBeNull();
    const c = meanCi([1, 2, 3]);
    expect(c.mean).toBe(2);
    expect(c.hi - c.lo).toBeCloseTo(2 * 1.96 / Math.sqrt(3), 9);
  });
});
