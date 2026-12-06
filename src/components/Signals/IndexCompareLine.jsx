// v31.64: islemlerin ayni gunlerdeki XU100'e gore sonucu — Guvenilirlik karti ve AL listesi.
import { INDEX_VERDICT_TEXT } from '../../utils/indexRelative.js';

/** v31.64: islemler ayni gunlerdeki XU100'e gore (indexRelative.compareToIndex). */
export default function IndexCompareLine({ cmp, status, fmt, what = 'işlem' }) {
  if (!cmp) {
    return (
      <div style={{ fontSize: 10, color: 'var(--t3)', marginTop: 6 }}>
        Endekse göre: {status === 'unavailable' ? 'XU100 verisi alınamadı.' : 'XU100 bekleniyor…'}
      </div>
    );
  }
  if (!cmp.n) return <div style={{ fontSize: 10, color: 'var(--t3)', marginTop: 6 }}>Endekse göre: karşılaştırılacak kapanmış {what} yok.</div>;
  const c = cmp.verdict === 'above' ? 'var(--green)' : cmp.verdict === 'below' ? 'var(--red)' : 'var(--t2)';
  return (
    <div style={{ fontSize: 10.5, color: 'var(--t2)', marginTop: 6, lineHeight: 1.5, borderTop: '1px solid var(--border)', paddingTop: 6 }}>
      <span style={{ color: 'var(--t1)', fontWeight: 600 }}>Endekse göre: </span>
      <span style={{ color: c, fontWeight: 700 }}>{fmt(cmp.avgExcess)}</span> {what} başına
      {' '}(aynı günlerde XU100 {fmt(cmp.avgIdx)}; {cmp.n} {what}
      {Number.isFinite(cmp.beatPct) ? `, endeksi geçen oran %${Math.round(cmp.beatPct)}` : ''}
      {Number.isFinite(cmp.lo) ? `; %95 aralık ${fmt(cmp.lo)} … ${fmt(cmp.hi)}` : ''})
      <div style={{ color: cmp.verdict === 'few' ? 'var(--t3)' : c }}>{INDEX_VERDICT_TEXT[cmp.verdict]}</div>
    </div>
  );
}
