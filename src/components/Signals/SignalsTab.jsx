import { useState, useMemo } from 'react';
import { perfCheckpoint } from '../../utils/signalPerfHistory.js';
import { useIsMobile } from '../../hooks/useIsMobile.js';
import { resetTrackingData } from '../../utils/resetStorage.js';
import { shareExport } from '../../utils/dataExport.js';
import { planReliability, PLAN_VERDICT_TEXT, PLAN_MIN_SAMPLE } from '../../utils/planReliability.js';
import { useIndexBars } from '../../hooks/useIndexBars.js';
import IndexCompareLine from './IndexCompareLine.jsx';

function StatCard({ label, value, color = 'var(--t1)', sub, subColor }) {
  return (
    <div style={{ background: 'var(--bg2)', padding: '8px 12px', borderRadius: 6, textAlign: 'center' }}>
      <div style={{ fontSize: 9, color: 'var(--t3)', marginBottom: 4 }}>{label}</div>
      <div style={{ fontSize: 18, fontWeight: 700, color }}>{value}</div>
      {sub && <div style={{ fontSize: 9, color: subColor || 'var(--t3)', marginTop: 2 }}>{sub}</div>}
    </div>
  );
}

function DayChip({ value }) {
  if (value == null) return <span style={{ fontSize: 9, color: 'var(--t3)' }}>—</span>;
  const c = value > 0 ? 'var(--green)' : value < 0 ? 'var(--red)' : 'var(--t3)';
  return <span style={{ fontSize: 9, color: c, fontWeight: 600 }}>{value > 0 ? '+' : ''}{value.toFixed(1)}%</span>;
}

// v31.28: PLAN getirisi — sistemin ARTIK ÖĞRENDİĞİ sayı.
// Ham 1G/3G/5G "o gün fiyat neredeydi" der; bu ise "İŞLEM YÖNETİM PLANI'na
// (T1'de %40 sat, +%3'te stop başabaşa, +%5 üstü yarısını kilitle) uyulsaydı ne
// kalırdı" der. İkisi bilerek yan yana duruyor: fark denetlenebilir kalsın.
const PLAN_EXIT_TR = { stop: 'stop/trailing ile çıkış', targets: 'hedefler dolduruldu', timeout: 'süre doldu, kapanıştan çıkış' };
function PlanChip({ signal }) {
  const v = signal?.planReturn;
  if (!Number.isFinite(v)) return <span style={{ fontSize: 9, color: 'var(--t3)' }} title="Plan getirisi henüz hesaplanmadı — günlük barlar geldiğinde dolar.">—</span>;
  const c = v > 0 ? 'var(--green)' : v < 0 ? 'var(--red)' : 'var(--t3)';
  const why = PLAN_EXIT_TR[signal.planExitReason] || signal.planExitReason || '';
  return (
    <span
      title={`Plana uyulsaydı: ${v > 0 ? '+' : ''}${v}%${why ? ` (${why})` : ''}${signal.planBarsHeld ? ` · ${signal.planBarsHeld} bar` : ''}
Kademeli çıkış + başabaş/trailing stop uygulanmış hali. Kalibrasyon bu sayıdan öğrenir.`}
      style={{ fontSize: 9, color: c, fontWeight: 700, borderBottom: '1px dotted var(--border)' }}
    >{v > 0 ? '+' : ''}{v.toFixed(1)}%</span>
  );
}

// v31.14: gün-gün getiri mini-sparkline — her nokta bir günün giriş-göreli getirisi.
// Kullanıcı "hisseleri gün gün arttı azaldı" görebilsin diye kompakt bar-strip.
function DailySpark({ data }) {
  const arr = Array.isArray(data) ? data.filter(p => p && Number.isFinite(p.pct)) : [];
  if (!arr.length) return <span style={{ fontSize: 9, color: 'var(--t3)' }}>—</span>;
  const max = Math.max(1, ...arr.map(p => Math.abs(p.pct)));
  const latest = arr[arr.length - 1].pct;
  return (
    <span title={arr.map(p => `${p.d}: ${p.pct > 0 ? '+' : ''}${p.pct}%`).join('\n')}
      style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
      <span style={{ display: 'inline-flex', alignItems: 'flex-end', gap: 1, height: 14 }}>
        {arr.slice(-14).map((p, i) => {
          const h = Math.max(2, Math.round((Math.abs(p.pct) / max) * 12));
          return <span key={i} style={{
            width: 3, height: h, borderRadius: 1,
            background: p.pct > 0 ? 'var(--green)' : p.pct < 0 ? 'var(--red)' : 'var(--t3)',
            opacity: 0.35 + 0.65 * (i + 1) / Math.min(arr.length, 14),
          }} />;
        })}
      </span>
      <span style={{ fontSize: 8, fontWeight: 700, color: latest > 0 ? 'var(--green)' : latest < 0 ? 'var(--red)' : 'var(--t3)' }}>
        {latest > 0 ? '+' : ''}{latest.toFixed(1)}
      </span>
    </span>
  );
}

function OutcomeBadge({ outcome }) {
  const map = {
    TARGET_HIT: { label: 'HEDEF', color: 'var(--green)' },
    STOP_HIT: { label: 'STOP', color: 'var(--red)' },
    WIN: { label: 'KAZANÇ', color: 'var(--green)' },
    LOSS: { label: 'KAYIP', color: 'var(--red)' },
    OPEN: { label: 'AÇIK', color: 'var(--t3)' },
  };
  const o = map[outcome] || { label: '—', color: 'var(--t3)' };
  return (
    <span style={{
      fontSize: 8, color: o.color, fontWeight: 700,
      background: o.color + '22', padding: '1px 6px', borderRadius: 3,
    }}>
      {o.label}
    </span>
  );
}

// v31.23: MOBILE CARD VIEW for the signal list.
// MEASURED: the desktop table is 754px wide inside a 337px viewport. It scrolls
// horizontally rather than breaking the page, but the GÜN-GÜN column — the whole
// point of the day-by-day feature — sits off-screen until you swipe sideways.
// Under 768px each signal becomes a card instead, with the daily series given
// full width. Same data, same click-to-analyze; only the layout differs.
function SignalCard({ s, onAnalyze }) {
  // v31.40: seans disi sinyal bir sonraki seansin acilisinda dolar — dolunca giris o fiyat.
  const entryPending = s.entryBasis === 'next_session' && !s.entryFillDay;
  const entryPrice = s.entryFillDay ? s.entryPrice : (s.price || s.entryPrice || null);
  const targetPrice = s.target || null;
  const potentialPct = (entryPrice && targetPrice && entryPrice > 0)
    ? ((targetPrice - entryPrice) / entryPrice) * 100 : null;
  const clsColor = s.cls === 'buy' ? 'var(--green)' : s.cls === 'sell' ? 'var(--red)' : 'var(--t2)';
  const days = [
    ['1G', perfCheckpoint(s, 'd1')], ['3G', perfCheckpoint(s, 'd3')],
    ['5G', perfCheckpoint(s, 'd5')], ['7G', perfCheckpoint(s, 'd7')],
  ];

  return (
    <div
      onClick={() => onAnalyze && onAnalyze(s.symbol)}
      style={{
        background: 'var(--bg2)', borderRadius: 8, padding: 12, marginBottom: 8,
        borderLeft: `3px solid ${clsColor}`, cursor: 'pointer',
      }}
    >
      {/* Row 1 — identity */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
        <span style={{ fontSize: 15, fontWeight: 700, color: 'var(--t1)' }}>{s.symbol}</span>
        <span style={{
          fontSize: 9, fontWeight: 700, color: clsColor, padding: '2px 6px', borderRadius: 3,
          background: 'var(--bg3)',
        }}>{s.cls?.toUpperCase() || '—'}</span>
        <OutcomeBadge outcome={s.outcome || 'OPEN'} />
        <div style={{ flex: 1 }} />
        <span style={{ fontSize: 9, color: 'var(--t3)', textAlign: 'right', lineHeight: 1.3 }}>
          {new Date(s.timestamp).toLocaleDateString('tr-TR')}<br />
          <span style={{ color: 'var(--cyan)' }}>
            {new Date(s.timestamp).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}
          </span>
        </span>
      </div>

      {/* Row 2 — the trade */}
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', fontSize: 10, marginBottom: 8 }}>
        <span style={{ color: 'var(--t3)' }} title={entryPending ? 'Seans dışında kaydedildi: bir sonraki seansın açılışında dolar' : s.entryFillDay ? `Açılışta doldu: ${s.entryFillDay}` : undefined}>
          Giriş <b style={{ color: 'var(--t1)' }}>{entryPrice ? entryPrice.toFixed(2) : '—'}</b>{entryPending ? ' ⏳ açılış' : ''}
        </span>
        <span style={{ color: 'var(--t3)' }}>Hedef <b style={{ color: 'var(--green)' }}>{targetPrice ? targetPrice.toFixed(2) : '—'}</b></span>
        {potentialPct != null && (
          <span style={{ color: potentialPct > 0 ? 'var(--green)' : 'var(--red)', fontWeight: 700 }}>
            {potentialPct > 0 ? '+' : ''}{potentialPct.toFixed(1)}%
          </span>
        )}
        {s.rr ? <span style={{ color: s.rr >= 2 ? 'var(--green)' : 'var(--t2)' }}>R/R 1:{s.rr.toFixed(1)}</span> : null}
        {s.score100 ? <span style={{ color: 'var(--t2)' }}>Skor {s.score100.toFixed(0)}</span> : null}
      </div>

      {/* Row 3 — day-by-day, the reason this view exists */}
      <div style={{ background: 'var(--bg3)', borderRadius: 5, padding: '7px 9px' }}>
        <div style={{ fontSize: 8, color: 'var(--t3)', marginBottom: 4, letterSpacing: 0.5 }}>GÜN-GÜN DEĞİŞİM</div>
        <DailySpark data={s.dailyPerf} />
        <div style={{ display: 'flex', gap: 10, marginTop: 6, flexWrap: 'wrap' }}>
          {days.map(([label, v]) => (
            <span key={label} style={{ fontSize: 9, color: 'var(--t3)' }}>
              {label} <DayChip value={v} />
            </span>
          ))}
          <span style={{ fontSize: 9, color: 'var(--t3)' }}>
            PLAN <PlanChip signal={s} />
          </span>
        </div>
      </div>
    </div>
  );
}

export default function SignalsTab({ tracker, onAnalyze }) {
  // v29: default 'signals' (liste) — kullanicilar Sinyal Takibi'ni acinca taranan
  // hisseleri HEMEN gorsun. Onceki 'overview' sadece istatistik gosteriyordu, liste
  // gizli kaliyordu → "cekilen hisseler eklenmiyor" izlenimi.
  const [tab, setTab] = useState('signals');
  const [filterSymbol, setFilterSymbol] = useState('');
  const [filterSrc, setFilterSrc] = useState('all');
  const [sortField, setSortField] = useState('timestamp');
  const [sortDir, setSortDir] = useState('desc');
  const [page, setPage] = useState(0);
  const PAGE_SIZE = 25;

  const {
    signals,
    stats,
    clearHistory,
    filterSignals,
    exportCSV,
    importCSV,
  } = tracker || {}; // tracker App.jsx'ten daima gecilir; hook'u kosullu cagirmak
                     // rules-of-hooks ihlaliydi — defansif {} fallback yeterli.

  // v31.62: "guvenilirlik" = kuralin sonucu (planReliability.js). Eski bilesik skor
  // (kazanma orani × 0,5 + orneklem + 5G) urunun kuralini olcmuyordu.
  // v31.64: ayni gunlerdeki XU100 ile karsilastirma — sonucun ne kadari secim, ne kadari piyasa.
  const xu = useIndexBars();
  const rel = useMemo(() => planReliability(signals, { indexBars: xu.bars }), [signals, xu.bars]);
  const relPct = (v) => (Number.isFinite(v) ? `${v > 0 ? '+' : v < 0 ? '−' : ''}%${Math.abs(v).toFixed(2).replace('.', ',')}` : '—');
  const relColor = rel.verdict === 'positive' ? 'var(--green)' : rel.verdict === 'negative' ? 'var(--red)'
    : Number.isFinite(rel.avgNet) ? (rel.avgNet > 0 ? 'var(--green)' : 'var(--red)') : 'var(--t3)';

  const filtered = useMemo(() => {
    const all = filterSignals ? filterSignals({}) : signals;
    return all
      .filter(s => {
        if (filterSymbol && !s.symbol.toLowerCase().includes(filterSymbol.toLowerCase())) return false;
        if (filterSrc !== 'all' && (s.source || 'manual') !== filterSrc) return false;
        return true;
      })
      .sort((a, b) => {
        let aVal, bVal;
        switch (sortField) {
          case 'timestamp':
            aVal = new Date(a.timestamp).getTime();
            bVal = new Date(b.timestamp).getTime();
            break;
          case 'score':
            aVal = a.score100 || a.score || 0;
            bVal = b.score100 || b.score || 0;
            break;
          case 'd1':
            aVal = perfCheckpoint(a, 'd1') ?? -999;
            bVal = perfCheckpoint(b, 'd1') ?? -999;
            break;
          case 'd3':
            aVal = perfCheckpoint(a, 'd3') ?? -999;
            bVal = perfCheckpoint(b, 'd3') ?? -999;
            break;
          case 'd5':
            aVal = perfCheckpoint(a, 'd5') ?? -999;
            bVal = perfCheckpoint(b, 'd5') ?? -999;
            break;
          case 'plan':
            aVal = Number.isFinite(a.planReturn) ? a.planReturn : -999;
            bVal = Number.isFinite(b.planReturn) ? b.planReturn : -999;
            break;
          case 'daily': {
            const last = (x) => {
              const arr = Array.isArray(x.dailyPerf) ? x.dailyPerf.filter(q => q && Number.isFinite(q.pct)) : [];
              return arr.length ? arr[arr.length - 1].pct : -999;
            };
            aVal = last(a);
            bVal = last(b);
            break;
          }
          case 'symbol':
            aVal = a.symbol;
            bVal = b.symbol;
            return sortDir === 'asc' ? aVal.localeCompare(bVal) : bVal.localeCompare(aVal);
          default:
            aVal = new Date(a.timestamp).getTime();
            bVal = new Date(b.timestamp).getTime();
        }
        return sortDir === 'asc' ? aVal - bVal : bVal - aVal;
      });
  }, [signals, filterSymbol, filterSrc, filterSignals, sortField, sortDir]);

  const isMobile = useIsMobile();

  const handleSort = (field) => {
    if (sortField === field) {
      setSortDir(sortDir === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(field);
      setSortDir('desc');
    }
    setPage(0);
  };

  const totalPages = Math.ceil(filtered.length / PAGE_SIZE);
  const paginated = filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);

  return (
    <div style={{ padding: '0 16px 16px', fontSize: 11 }}>

      {/* Tabs + Actions */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, borderBottom: '1px solid var(--border)', paddingBottom: 8 }}>
        <div style={{ display: 'flex', gap: 2 }}>
          {[
            { id: 'overview', label: 'Genel' },
            { id: 'signals', label: `Sinyaller (${signals.length})` },
            { id: 'breakdown', label: 'Kaynak' },
            { id: 'symbols', label: 'Hisse' },
          ].map(t => (
            <button key={t.id} onClick={() => setTab(t.id)} style={{
              padding: '5px 12px', fontSize: 10, fontWeight: 600,
              background: tab === t.id ? 'var(--bg3)' : 'transparent',
              color: tab === t.id ? 'var(--cyan)' : 'var(--t2)',
              border: 'none', borderBottom: tab === t.id ? '2px solid var(--cyan)' : '2px solid transparent',
              cursor: 'pointer', fontFamily: 'inherit',
            }}>
              {t.label}
            </button>
          ))}
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {/* v31.61: paper + karneler + sinyal gecmisi tek dosyada (dataExport.js) */}
          <button onClick={() => { shareExport().catch(err => alert('Dışa aktarılamadı: ' + (err?.message || err))); }} style={{
            fontSize: 9, background: 'var(--bg3)', border: '1px solid var(--blue)',
            color: 'var(--blue)', padding: '3px 10px', borderRadius: 4, cursor: 'pointer', fontFamily: 'inherit',
          }}>
            Tüm kayıtları paylaş
          </button>
          <button onClick={exportCSV} style={{
            fontSize: 9, background: 'var(--bg3)', border: '1px solid var(--border)',
            color: 'var(--t2)', padding: '3px 10px', borderRadius: 4, cursor: 'pointer', fontFamily: 'inherit',
          }}>
            CSV İndir
          </button>
          <label style={{
            fontSize: 9, background: 'var(--bg3)', border: '1px solid var(--border)',
            color: 'var(--t2)', padding: '3px 10px', borderRadius: 4, cursor: 'pointer', fontFamily: 'inherit',
          }}>
            CSV Yükle
            <input type="file" accept=".csv" style={{ display: 'none' }}
              onChange={e => {
                const f = e.target.files[0];
                if (!f) return;
                const reader = new FileReader();
                reader.onload = ev => {
                  const n = importCSV(ev.target.result);
                  if (n > 0) alert(`${n} sinyal yüklendi`);
                };
                reader.readAsText(f);
                e.target.value = '';
              }}
            />
          </label>
          {/* v31.24: this used to clear the in-React signal array only, leaving the
              paper-trade books, the ML store, the forward journal and — most
              importantly — the in-memory calibration model untouched, so the
              "reset" system kept scoring with the old learned weights. It now
              runs the same complete reset the app performs on an epoch bump. */}
          <button onClick={async () => {
            if (!window.confirm(
              'TAM SIFIRLAMA\n\nSilinecek: sinyal gecmisi + gun-gun seriler, paper trading ' +
              '(standart + ML), ogrenilmis kalibrasyon, forward-test kaydi, onbellekli tarama ' +
              'sonuclari ve sanal portfoy.\n\nKORUNACAK: gercek portfoy, izleme listesi, API ' +
              'anahtarlari, aracikurum ve proxy ayarlari.\n\nDevam edilsin mi?'
            )) return;
            const res = await resetTrackingData();
            clearHistory();
            window.alert(
              `Sifirlama tamam.\n\n${res.cleared.length} kayit alani temizlendi.\n` +
              `Ogrenilmis model: ${res.memoryCleared ? 'sifirlandi' : 'atlandi'}\n` +
              `SQLite paper tablolari: ${res.sqliteCleared ? 'sifirlandi' : 'yok (web/mobil)'}` +
              (res.failed.length ? `\nBASARISIZ: ${res.failed.join(', ')}` : '')
            );
            window.location.reload();
          }} style={{
            fontSize: 9, background: 'transparent', border: '1px solid var(--red)',
            color: 'var(--red)', padding: '3px 10px', borderRadius: 4, cursor: 'pointer', fontFamily: 'inherit',
          }}>
            Tumunu Sifirla
          </button>
        </div>
      </div>

      {/* Filters */}
      <div style={{ display: 'flex', gap: 10, marginBottom: 10 }}>
        <input
          placeholder="Sembol ara..."
          value={filterSymbol}
          onChange={e => setFilterSymbol(e.target.value)}
          style={{
            background: 'var(--bg2)', border: '1px solid var(--border)', color: 'var(--t1)',
            padding: '4px 10px', borderRadius: 4, fontSize: 11, fontFamily: 'inherit', width: 120,
          }}
        />
        <select value={filterSrc} onChange={e => setFilterSrc(e.target.value)} style={{
          background: 'var(--bg2)', border: '1px solid var(--border)', color: 'var(--t1)',
          padding: '4px 8px', borderRadius: 4, fontSize: 11, fontFamily: 'inherit',
        }}>
          <option value="all">Tüm Kaynaklar</option>
          {Object.keys(stats?.bySource || {}).map(s => <option key={s} value={s}>{s}</option>)}
        </select>
      </div>

      {/* Tab Content */}
      <div style={{ minHeight: 400 }}>
        {tab === 'overview' && (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            {/* Reliability — v31.62: kuralin sonucu */}
            <div style={{ background: 'var(--bg2)', padding: 14, borderRadius: 8, minWidth: 0 }}>
              <div style={{ fontSize: 10, color: 'var(--purple)', fontWeight: 700, marginBottom: 10 }}>GÜVENİLİRLİK — KURALIN SONUCU</div>
              <div style={{ fontSize: rel.n ? 30 : 18, fontWeight: 800, color: relColor, fontVariantNumeric: 'tabular-nums' }}>
                {rel.n ? relPct(rel.avgNet) : 'Veri yok'}
              </div>
              <div style={{ fontSize: 10.5, color: 'var(--t2)', marginTop: 4, lineHeight: 1.5 }}>
                AL sinyali başına net getiri (açılışta al, yalnız trailing stop, %0,3 maliyet) ·
                {' '}{rel.n} kapanan sinyal{Number.isFinite(rel.winPct) ? ` · kârlı %${Math.round(rel.winPct)}` : ''}
                {Number.isFinite(rel.lo) && <> · %95 aralık {relPct(rel.lo)} … {relPct(rel.hi)}</>}
                {rel.open > 0 && <> · {rel.open} sinyal sürüyor (şu an {relPct(rel.avgOpenNet)})</>}
              </div>
              <div style={{ fontSize: 10.5, color: rel.verdict === 'few' ? 'var(--t3)' : relColor, marginTop: 4 }}>
                {PLAN_VERDICT_TEXT[rel.verdict]}{rel.verdict === 'few' ? ` (${rel.n}/${PLAN_MIN_SAMPLE})` : ''}
              </div>
              <IndexCompareLine cmp={rel.index} status={xu.status} fmt={relPct} what="sinyal" />
              <div style={{ fontSize: 9.5, color: 'var(--t3)', marginTop: 6, lineHeight: 1.5 }}>
                Geçmiş ölçüm (2022–2026): listenin ilk 3'ü +%0,46, tüm AL adayları +%0,67; 2026'da eksi. Bu getirinin çoğu piyasanın kendisi: AL adayları 10 seansta evren ortalamasının yalnız +%0,24 üstünde (her yıl artı). Aynı hisse aynı gün bir kez sayılır.
              </div>
              {/* v31.22: gün-gün seriden gelen YOL kalitesi terimi. Ayni bitise sahip
                  "istikrarli yukseldi" serisi, "cakilip toparladi" serisinden yuksek puan
                  alir. Sinirli (+/-6) ve ornek sayisiyla olceklenir; veri yoksa tam no-op. */}
              {stats?.pathStats?.n > 0 && (
                <div style={{ fontSize: 9, color: 'var(--t3)', marginTop: 4 }}>
                  Yol:
                  {' '}({stats.pathStats.n} seri, ort. max düşüş {stats.pathStats.avgMaxDD}%)
                  {stats.pathStats.stopQuality?.ratio != null && (
                    <span> · stop sonrası toparlayan: {Math.round(stats.pathStats.stopQuality.ratio * 100)}%
                      {' '}({stats.pathStats.stopQuality.recovered}/{stats.pathStats.stopQuality.stopped})</span>
                  )}
                </div>
              )}
            </div>
            {/* Performance */}
            <div style={{ background: 'var(--bg2)', padding: 14, borderRadius: 8 }}>
              <div style={{ fontSize: 10, color: 'var(--purple)', fontWeight: 700, marginBottom: 10 }}>PERFORMANS ÖZETİ</div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                {[
                  { label: 'Aktif', value: stats?.active || 0 },
                  { label: 'Kapalı', value: stats?.closed || 0 },
                  { label: 'Kazançlı', value: stats?.wins || 0, color: 'var(--green)' },
                  { label: 'Kaybeden', value: stats?.losses || 0, color: 'var(--red)' },
                ].map(({ label, value, color }) => (
                  <div key={label} style={{ background: 'var(--bg3)', padding: '6px 8px', borderRadius: 4 }}>
                    <div style={{ fontSize: 8, color: 'var(--t3)' }}>{label}</div>
                    <div style={{ fontSize: 16, fontWeight: 700, color: color || 'var(--t1)' }}>{value}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {tab === 'signals' && (
          <div>
            {totalPages > 1 && (
              <div style={{ display: 'flex', gap: 4, alignItems: 'center', justifyContent: 'center', padding: '6px 0', borderBottom: '1px solid var(--border)', marginBottom: 6 }}>
                <button onClick={() => setPage(0)} disabled={page === 0} style={{ fontSize: 9, background: 'var(--bg3)', border: '1px solid var(--border)', color: 'var(--t2)', padding: '2px 8px', borderRadius: 3, cursor: 'pointer', fontFamily: 'inherit', opacity: page === 0 ? 0.4 : 1 }}>«</button>
                <button onClick={() => setPage(p => Math.max(0, p - 1))} disabled={page === 0} style={{ fontSize: 9, background: 'var(--bg3)', border: '1px solid var(--border)', color: 'var(--t2)', padding: '2px 8px', borderRadius: 3, cursor: 'pointer', fontFamily: 'inherit' }}>‹</button>
                <span style={{ fontSize: 10, color: 'var(--t2)', padding: '0 8px' }}>
                  {page + 1} / {totalPages} — {filtered.length} sinyal
                </span>
                <button onClick={() => setPage(p => Math.min(totalPages - 1, p + 1))} disabled={page === totalPages - 1} style={{ fontSize: 9, background: 'var(--bg3)', border: '1px solid var(--border)', color: 'var(--t2)', padding: '2px 8px', borderRadius: 3, cursor: 'pointer', fontFamily: 'inherit' }}>›</button>
                <button onClick={() => setPage(totalPages - 1)} disabled={page === totalPages - 1} style={{ fontSize: 9, background: 'var(--bg3)', border: '1px solid var(--border)', color: 'var(--t2)', padding: '2px 8px', borderRadius: 3, cursor: 'pointer', fontFamily: 'inherit' }}>»</button>
              </div>
            )}
            <div style={{ maxHeight: isMobile ? 'none' : 400, overflowY: isMobile ? 'visible' : 'auto' }}>
              {filtered.length === 0 ? (
                <div style={{ textAlign: 'center', color: 'var(--t3)', padding: 30, fontSize: 11 }}>
                  Henüz sinyal yok. AI Advisor çalışınca otomatik kaydedilecek.
                </div>
              ) : isMobile ? (
                paginated.map(s => <SignalCard key={s.id} s={s} onAnalyze={onAnalyze} />)
              ) : (
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 10 }}>
                  <thead>
                    <tr style={{ background: 'var(--bg3)', color: 'var(--t3)', fontSize: 9 }}>
                      {[
                        { key: 'timestamp', label: 'Tarih / Saat', align: 'left' },
                        { key: 'symbol', label: 'Sembol', align: 'left' },
                        { key: 'cls', label: 'Tip', align: 'center' },
                        { key: 'source', label: 'Kaynak', align: 'center' },
                        { key: 'entry', label: 'Giriş', align: 'center' },
                        { key: 'target', label: 'Hedef', align: 'center' },
                        { key: 'potential', label: 'Potansiyel', align: 'center' },
                        { key: 'rr', label: 'R/R', align: 'center' },
                        { key: 'd1', label: '1G', align: 'center' },
                        { key: 'd3', label: '3G', align: 'center' },
                        { key: 'd5', label: '5G', align: 'center' },
                        { key: 'd7', label: '7G', align: 'center' },
                        { key: 'plan', label: 'PLAN', align: 'center' },
                        { key: 'daily', label: 'GÜN-GÜN', align: 'center' },
                        { key: 'score', label: 'Skor', align: 'center' },
                        { key: 'outcome', label: 'Sonuç', align: 'center' },
                      ].map(h => (
                        <th key={h.key} onClick={() => handleSort(h.key)} style={{
                          padding: '4px 6px', textAlign: h.align, cursor: 'pointer',
                          background: sortField === h.key ? 'var(--bg2)' : 'transparent',
                        }}>
                          {h.label} {sortField === h.key && (sortDir === 'desc' ? '↓' : '↑')}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {paginated.map(s => {
                      const entryPending = s.entryBasis === 'next_session' && !s.entryFillDay;
                      const entryPrice = s.entryFillDay ? s.entryPrice : (s.price || s.entryPrice || null);
                      const targetPrice = s.target || null;
                      const potentialPct = (entryPrice && targetPrice && entryPrice > 0)
                        ? ((targetPrice - entryPrice) / entryPrice) * 100
                        : null;
                      return (
                        <tr key={s.id} onClick={() => onAnalyze && onAnalyze(s.symbol)} style={{
                          cursor: 'pointer', borderBottom: '1px solid var(--border)',
                        }}>
                          <td style={{ padding: '4px 6px', fontSize: 9, color: 'var(--t3)' }}>
                            <div>{new Date(s.timestamp).toLocaleDateString('tr-TR')}</div>
                            <div style={{ color: 'var(--cyan)', fontSize: 8, marginTop: 1 }}>
                              {new Date(s.timestamp).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}
                            </div>
                          </td>
                          <td style={{ padding: '4px 6px', fontWeight: 600, color: 'var(--t1)', fontSize: 11 }}>{s.symbol}</td>
                          <td style={{ padding: '4px 6px', textAlign: 'center', color: s.cls === 'buy' ? 'var(--green)' : s.cls === 'sell' ? 'var(--red)' : 'var(--t2)', fontSize: 9 }}>
                            {s.cls?.toUpperCase() || '—'}
                          </td>
                          <td style={{ padding: '4px 6px', textAlign: 'center', fontSize: 9, color: 'var(--t3)' }}>{s.source || 'manual'}</td>
                          <td style={{ padding: '4px 6px', textAlign: 'center', fontSize: 10 }}
                            title={entryPending ? 'Seans dışında kaydedildi: bir sonraki seansın açılışında dolar' : s.entryFillDay ? `Açılışta doldu: ${s.entryFillDay}` : undefined}>
                            {entryPrice?.toFixed(2) || '—'}{entryPending ? ' ⏳' : ''}
                          </td>
                          <td style={{ padding: '4px 6px', textAlign: 'center', fontSize: 10, color: 'var(--green)' }}>
                            {targetPrice ? targetPrice.toFixed(2) : '—'}
                          </td>
                          <td style={{ padding: '4px 6px', textAlign: 'center', fontSize: 9, fontWeight: 600,
                            color: potentialPct != null ? (potentialPct > 0 ? 'var(--green)' : 'var(--red)') : 'var(--t3)'
                          }}>
                            {potentialPct != null ? `${potentialPct > 0 ? '+' : ''}${potentialPct.toFixed(1)}%` : '—'}
                          </td>
                          <td style={{ padding: '4px 6px', textAlign: 'center', fontSize: 10, color: s.rr >= 2 ? 'var(--green)' : 'var(--t2)' }}>
                            {s.rr ? `1:${s.rr.toFixed(1)}` : '—'}
                          </td>
                          <td style={{ padding: '4px 6px', textAlign: 'center' }}><DayChip value={perfCheckpoint(s, 'd1')} /></td>
                          <td style={{ padding: '4px 6px', textAlign: 'center' }}><DayChip value={perfCheckpoint(s, 'd3')} /></td>
                          <td style={{ padding: '4px 6px', textAlign: 'center' }}><DayChip value={perfCheckpoint(s, 'd5')} /></td>
                          <td style={{ padding: '4px 6px', textAlign: 'center' }}><DayChip value={perfCheckpoint(s, 'd7')} /></td>
                          <td style={{ padding: '4px 6px', textAlign: 'center' }}><PlanChip signal={s} /></td>
                          <td style={{ padding: '4px 6px', textAlign: 'center' }}><DailySpark data={s.dailyPerf} /></td>
                          <td style={{ padding: '4px 6px', textAlign: 'center', fontSize: 10 }}>{s.score100 ? s.score100.toFixed(0) : '—'}</td>
                          <td style={{ padding: '4px 6px', textAlign: 'center' }}><OutcomeBadge outcome={s.outcome || 'OPEN'} /></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}

        {tab === 'breakdown' && (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            <div>
              <div style={{ fontSize: 10, color: 'var(--cyan)', fontWeight: 700, marginBottom: 8 }}>KAYNAK BAZINDA</div>
              {Object.keys(stats?.bySource || {}).length === 0 ? (
                <div style={{ color: 'var(--t3)', fontSize: 10 }}>Veri yok</div>
              ) : (
                Object.entries(stats.bySource).map(([src, s]) => {
                  const wr = s.total > 0 ? (s.wins / s.total) * 100 : 0;
                  const avgRoi = s.total > 0 ? (s.totalRoi / s.total) : 0;
                  return (
                    <div key={src} style={{
                      padding: '8px 10px', borderLeft: '3px solid var(--cyan)',
                      marginBottom: 6, background: 'var(--bg2)', borderRadius: '0 4px 4px 0',
                    }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 600 }}>
                        <span style={{ fontSize: 11 }}>{src}</span>
                        <span style={{ color: wr >= 50 ? 'var(--green)' : 'var(--red)' }}>%{wr.toFixed(0)}</span>
                      </div>
                      <div style={{ fontSize: 9, color: 'var(--t3)', marginTop: 2 }}>
                        {s.wins}/{s.total} sinyal · Ort. {avgRoi > 0 ? '+' : ''}{avgRoi.toFixed(1)}%
                      </div>
                    </div>
                  );
                })
              )}
            </div>
            <div>
              <div style={{ fontSize: 10, color: 'var(--purple)', fontWeight: 700, marginBottom: 8 }}>TÜR BAZINDA</div>
              {Object.keys(stats?.byClass || {}).length === 0 ? (
                <div style={{ color: 'var(--t3)', fontSize: 10 }}>Veri yok</div>
              ) : (
                Object.entries(stats.byClass).map(([cl, s]) => {
                  const wr = s.total > 0 ? (s.wins / s.total) * 100 : 0;
                  const avgRoi = s.total > 0 ? (s.totalRoi / s.total) : 0;
                  const clColor = cl === 'buy' ? 'var(--green)' : cl === 'sell' ? 'var(--red)' : 'var(--purple)';
                  return (
                    <div key={cl} style={{
                      padding: '8px 10px', borderLeft: `3px solid ${clColor}`,
                      marginBottom: 6, background: 'var(--bg2)', borderRadius: '0 4px 4px 0',
                    }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 600 }}>
                        <span style={{ fontSize: 11 }}>{cl.toUpperCase()}</span>
                        <span style={{ color: wr >= 50 ? 'var(--green)' : 'var(--red)' }}>%{wr.toFixed(0)}</span>
                      </div>
                      <div style={{ fontSize: 9, color: 'var(--t3)', marginTop: 2 }}>
                        {s.wins}/{s.total} sinyal · Ort. {avgRoi > 0 ? '+' : ''}{avgRoi.toFixed(1)}%
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {tab === 'symbols' && (
          <div>
            <div style={{ fontSize: 10, color: 'var(--orange)', fontWeight: 700, marginBottom: 8 }}>HİSSE BAZINDA PERFORMANS</div>
            {Object.entries(stats?.bySymbol || {}).length === 0 ? (
              <div style={{ color: 'var(--t3)', fontSize: 10 }}>Veri yok</div>
            ) : (
              <div style={{ maxHeight: 300, overflowY: 'auto' }}>
                {Object.entries(stats.bySymbol)
                  .sort((a, b) => (b[1].totalRoi / b[1].total) - (a[1].totalRoi / a[1].total))
                  .map(([sym, s]) => {
                    const wr = s.total > 0 ? (s.wins / s.total) * 100 : 0;
                    const avgRoi = s.total > 0 ? (s.totalRoi / s.total) : 0;
                    return (
                      <div key={sym} onClick={() => onAnalyze && onAnalyze(sym)} style={{
                        display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                        padding: '6px 10px', borderBottom: '1px solid var(--border)',
                        cursor: 'pointer', background: 'var(--bg2)', borderRadius: 4, marginBottom: 4,
                      }}>
                        <div>
                          <span style={{ fontWeight: 700, fontSize: 12, color: 'var(--t1)' }}>{sym}</span>
                          <span style={{ fontSize: 9, color: 'var(--t3)', marginLeft: 8 }}>{s.wins}/{s.total}</span>
                        </div>
                        <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
                          <span style={{ fontSize: 10, color: wr >= 50 ? 'var(--green)' : 'var(--red)' }}>%{wr.toFixed(0)} WR</span>
                          <span style={{ fontSize: 11, fontWeight: 700, color: avgRoi > 0 ? 'var(--green)' : 'var(--red)' }}>
                            {avgRoi > 0 ? '+' : ''}{avgRoi.toFixed(1)}%
                          </span>
                        </div>
                      </div>
                    );
                  })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* GLOBAL PERFORMANCE STATISTICS (FIXED AT BOTTOM) */}
      <div style={{ borderTop: '1px solid var(--border)', marginTop: 24, paddingTop: 16 }}>
        <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--cyan)', marginBottom: 12 }}>GENEL PERFORMANS TABLOSU</div>
        
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8, marginBottom: 14 }}>
          <StatCard label="Sinyal başına" value={rel.n ? relPct(rel.avgNet) : '—'} color={relColor} sub={`${rel.n} kapanan`} />
          {/* v31.62: kazanma = kuralin (trailing) sonucu; eski +%5/stop tanimi degil */}
          <StatCard label="Kârlı (kural)" value={Number.isFinite(rel.winPct) ? `%${Math.round(rel.winPct)}` : '—'} color={relColor} sub={`${rel.n} kapanan`} />
          <StatCard label="5G Ort." value={relPct(stats?.avgD5)} color={(stats?.avgD5 || 0) > 0 ? 'var(--green)' : 'var(--red)'} />
          <StatCard label="P/F" value={Number.isFinite(stats?.profitFactor) ? stats.profitFactor.toFixed(2).replace('.', ',') : '—'} color={(stats?.profitFactor || 0) >= 1 ? 'var(--green)' : 'var(--red)'} />
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: 6 }}>
          {[
            { label: '1G Ort.', key: 'avgD1' },
            { label: '3G Ort.', key: 'avgD3' },
            { label: '7G Ort.', key: 'avgD7' },
            { label: 'Kazanç Serisi', key: 'winStreak' },
            { label: 'Kayıp Serisi', key: 'loseStreak' },
            { label: 'Max Getiri', key: 'maxReturn' },
          ].map(({ key, label }) => {
            let v = stats?.[key] || '0';
            let c = 'var(--t1)';
            if (key === 'winStreak' || key === 'loseStreak') {
              c = parseInt(v) > 3 ? 'var(--orange)' : 'var(--t2)';
            } else if (key.includes('Return') || key.includes('avg')) {
              v = (typeof v === 'number' ? v.toFixed(1) : parseFloat(v).toFixed(1)) + '%';
              c = parseFloat(stats?.[key] || 0) > 0 ? 'var(--green)' : 'var(--red)';
            }
            return (
              <div key={key} style={{ background: 'var(--bg2)', padding: '6px 8px', borderRadius: 4, textAlign: 'center' }}>
                <div style={{ fontSize: 8, color: 'var(--t3)' }}>{label}</div>
                <div style={{ fontSize: 13, fontWeight: 700, color: c }}>{v}</div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}