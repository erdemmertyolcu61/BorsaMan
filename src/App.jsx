import { useState, useEffect, useRef, useCallback } from 'react';
import { useAppState } from './hooks/useAppState.js';
import { useAIAdvisor, isMarketOpen } from './hooks/useAIAdvisor.js';
import { useAlertLog } from './hooks/useAlertLog.js';
import { useLivePrices } from './hooks/useLivePrices.js';
import { useSignalTracker, setSignalNotificationHandler } from './hooks/useSignalTracker.js';
import { useNotifications } from './hooks/useNotifications.jsx';
import { usePaperTrading } from './hooks/usePaperTrading.js';
import { usePaperTradeML } from './hooks/usePaperTradeML.js';
import { useForwardTestJournal } from './hooks/useForwardTestJournal.js';
import { useScanScorecard } from './hooks/useScanScorecard.js';
import { useMoversScorecard } from './hooks/useMoversScorecard.js';
import { useAlListScorecard } from './hooks/useAlListScorecard.js';
import { useIsMobile } from './hooks/useIsMobile.js';
import { runFreshRegimeReset } from './utils/resetStorage.js';
import PremiumHeader from './components/Layout/PremiumHeader.jsx';
import AnalyzeTab from './components/Analyze/AnalyzeTab.jsx';
import TradesTab from './components/Trades/TradesTab.jsx';
import SignalsTab from './components/Signals/SignalsTab.jsx';
import PaperTradingPanel from './components/PaperTrading/PaperTradingPanel.jsx';
import AIAdvisorPanel, { AIAdvisorDetailPanel } from './components/AIAdvisor/AIAdvisorPanel.jsx';
import Tabs from './components/Tabs/Tabs.jsx';
import MobileNav from './components/MobileNav/MobileNav.jsx';
import MobilePicksStrip from './components/MobileNav/MobilePicksStrip.jsx';
import ScanScorecardPanel from './components/Signals/ScanScorecardPanel.jsx';
import DataLayerEdgePanel from './components/Signals/DataLayerEdgePanel.jsx';
import DayMoversPanel from './components/Signals/DayMoversPanel.jsx';
import AlListPanel from './components/Signals/AlListPanel.jsx';
import StockDetailTab from './components/StockDetail/StockDetailTab.jsx';
import { VirtualPositionsPanel } from './components/Portfolio/PortfolioExtras.jsx';
import UpdateBanner from './components/Common/UpdateBanner.jsx';
import ConnectionBanner from './components/Common/ConnectionBanner.jsx';

// v31.50 (kullanici karari): Istihbarat, Gercek Portfoy ve Piyasa Nabzi kaldirildi;
// yerlerine Hisse detayi geldi. Intraday yalniz masaustunde (v31.38): mobilde mount
// edilmez, gizli TradesTab arka planda 15 dakikalik bar cekip duruyordu.
const DESKTOP_TABS = ['analyze', 'stock', 'trades', 'signals', 'paper'];
const MOBILE_TABS = ['analyze', 'stock', 'signals', 'paper'];

export default function App() {
  const state = useAppState();
  const advisor = useAIAdvisor(state.portfolio);
  const alertLog = useAlertLog();
  const signalTracker = useSignalTracker();
  const notifications = useNotifications();
  const paperTrading = usePaperTrading();
  const paperML = usePaperTradeML();
  // Gunluk tahmin defteri — kapanistan yerlesen d1/d3/d5. v31.51 (kullanici):
  // "Tahmin isabeti" paneli ekrandan kaldirildi, defter CALISMAYA DEVAM EDER:
  // profit governor ve adaptif stop onu okur; kapatmak skoru olcmeden degistirirdi.
  const forwardJournal = useForwardTestJournal();
  //   __bistForwardJournal.stats  → next-day directional hit rate, expectancy, etc.
  useEffect(() => {
    window.__bistForwardJournal = forwardJournal;
  }, [forwardJournal]);
  // v31.47: tahmin karnesi — gosterilen AL onerileri, yargilayan seansin kapanisiyla.
  const scorecard = useScanScorecard(signalTracker.signals);
  const moversCard = useMoversScorecard();   // v31.54: gun ici hareket listesinin ileri olcumu
  const alCard = useAlListScorecard();       // v31.59: AL listesinin ileri olcumu (acilista al, yalniz trailing)
  const isMobile = useIsMobile();
  const { activeTab, setActiveTab } = state;
  // A rotation / resize (or an old link to a removed tab) can leave the app on a
  // tab it no longer has.
  useEffect(() => {
    const allowed = isMobile ? MOBILE_TABS : DESKTOP_TABS;
    if (!allowed.includes(activeTab)) setActiveTab('analyze');
  }, [isMobile, activeTab, setActiveTab]);
  // v31.50: Hisse detayi, Analiz'de ya da bir AI kartinda acilan hisseyle acilir.
  // v31.54: Hisse sekmesi kendiliginden bir hisse yuklemez — kullanici secer.
  const [detailSymbol, setDetailSymbol] = useState(null);
  useEffect(() => {
    const onResult = (e) => { if (e.detail?.symbol) setDetailSymbol(e.detail.symbol); };
    window.addEventListener('analyze-result', onResult);
    return () => window.removeEventListener('analyze-result', onResult);
  }, []);
  const [watchlist, setWatchlist] = useState(() => {
    try {
      const parsed = JSON.parse(localStorage.getItem('bist_watchlist') || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const livePrice = useLivePrices(state.portfolio, state.updatePortfolio, watchlist, alertLog);



  // Register notification handler globally for signal tracker
  useEffect(() => {
    setSignalNotificationHandler(notifications);
  }, [notifications]);

  // ── One-time fresh regime reset (clears all tracking history on epoch bump) ──
  useEffect(() => {
    // v31.24: the ad-hoc bist_tracker_reset_v3 branch below used to clear ONE key
    // and force a reload, racing the epoch reset that had just run. Both jobs now
    // live in runFreshRegimeReset (which also clears the in-memory calibration),
    // and the reload is gone — nothing is loaded before this effect that needs it.
    runFreshRegimeReset();
  }, []);

  // ── Shared callback: TradesTab scan results flow to all systems ──
  const onTradesScanComplete = useCallback((scanData) => {
    window.__tradesLastScan = scanData;
  }, []);

  // ── Auto-record advisor top picks into signal tracker ──
  // Records the buy picks shown in "AI EN İYİ FIRSATLAR" so they land in Sinyal
  // Takibi. recordSignal dedups (4h, symbol+cls+source), so calling it from both
  // the live scan event AND the cached-picks seed below never double-records.
  const recordAdvisorPick = useCallback((pick, opts = {}) => {
    // The "AI EN İYİ FIRSATLAR" list surfaces buy OPPORTUNITIES, but many entries
    // carry an internal cls of 'hold'/'TUT' (genSignal gives most momentum names
    // TUT/AL/SAT — her tarama sonucunu sinyal takibine kaydet.
    // v30: sell pick'leri de kaydediliyor (kullanıcı talebi: "taramaları sinyallere kaydetsin").
    if (!pick || !pick.symbol) return;
    signalTracker.recordSignal({
      symbol: pick.symbol,
      cls: pick.cls || 'buy',
      signal: pick.signal,
      score: pick.score,
      confidence: pick.confidence,
      score100: pick.confidence,
      price: pick.price || pick.entry || pick.currentPrice,
      entry: pick.entry || pick.price,
      stop: pick.stop,
      target: pick.target || pick.t1,
      // v31.28: kademeli kar-alma bacaklari. planSimulation bunlarla "plana
      // uyulsaydi ne olurdu"yu barlardan yeniden kurar; yoksa tek hedefe duser.
      t2: pick.targetT2 ?? pick.t2 ?? null,
      t3: pick.targetT3 ?? pick.t3 ?? null,
      rr: pick.rr,
      source: 'advisor',
      sector: pick.sector,
      grade: pick.grade,
      tier: pick.tier,
      // v31.16: canlı-edge segmentasyon anahtarı — sinyal-takip kapanışları
      // convictionTier × regime hücrelerine düşsün (kalibrasyon döngüsünü besler).
      convictionTier: pick.convictionTier
        || ((pick.score || 0) >= 75 ? 'sniper' : (pick.score || 0) >= 65 ? 'flagged' : 'early'),
      regime: pick._regime || advisor.marketSentiment?.regime || null,
      // v31.67: AL kapisinin rejimi (XU100 trendi) — `regime` genislik rejimi olabilir. Canli-edge
      // hucreleri ve DUSUS kararinin (12.12.2026) ileri olcumu bunu okur.
      gateRegime: pick._gateRegime || null,
      liquidity: pick.liquidityScore || pick.liquidity,
      firedSignals: pick.firedSignals || [],
      mlConfidenceBoost: pick.mlConfidenceBoost,
      mlMatchedCount: pick.mlMatchedCount,
      mlBestRule: pick.mlBestRule,
      // v31.38: veri katmani olcumu (dataLayerEdge). Skoru etkilemez; sinyalin
      // sonucu belli olunca "yabanci girisi / KAP olayi olan AL'lar ne yapti?"
      // sorusunu bu alanlar cevaplar. kapChecked=false → o gun akis yoktu.
      foreignRatio: pick.foreignRatio ?? null,
      foreignChangeWeek: pick.foreignChangeWeek ?? null,
      foreignChangeMonth: pick.foreignChangeMonth ?? null,
      kapChecked: pick.kapChecked === true,
      kapCount: pick.kapCount ?? null,
      kapCategories: Array.isArray(pick.kapCategories) ? pick.kapCategories : [],
      kapCautions: Array.isArray(pick.kapCautions) ? pick.kapCautions : [],
      kapRisk: pick.kapRisk || null,
      // v31.41: KAP geri alim guven artisi uygulandi mi (0 = hayir) — olcum ayirabilsin.
      kapBuybackBoost: pick._kapBuybackBoost || 0,
      // v31.53: sakinlik sirasi (o gunun adaylari icinde 0-100). Secimi etkilemez; kayda
      // yazilir ki "ust uctebirdeki AL'lar ne yapti?" sorusu ileri veride olculsun.
      calmRank: Number.isFinite(pick._calmRank) ? pick._calmRank : null,
      // v31.58: bilanco kapisinin karari (red / ceza / temiz). Kapi elemez — ileride olculur.
      fundGate: typeof pick._fundGate === 'string' ? pick._fundGate : null,
      // v31.40: seans disinda kaydedilen sinyal bir sonraki seansin acilisinda dolar.
      marketOpen: isMarketOpen(),
      sessionDay: pick._sessionDay || null,
    });
    if (opts.notify && (pick.score >= 7.5 || pick.confidence >= 75)) {
      notifications.notifyAdvisorPick(pick);
    }
    // v31.55: rejim yedegi bagimliliklarda yoktu — `_regime` tasimayan secim, uygulamanin
    // ACILISTAKI rejimiyle (cogunlukla bos) kaydediliyordu.
  }, [signalTracker, notifications, advisor.marketSentiment?.regime]);

  // (1) Live scan: bind to the event payload (the non-empty finalPicks list that
  //     fills the panel) rather than advisor.topPicks state, which can be empty.
  useEffect(() => {
    const handler = (e) => {
      const topPicks = e.detail?.topPicks || [];
      const sellPicks = e.detail?.sellPicks || [];
      // v30: TÜM tarama sonuçlarını (buy + sell) sinyal takibine kaydet.
      // Fallback: topPicks boşsa scanResults'tan en iyi 8 pick al.
      const buySource = topPicks.length
        ? topPicks
        : (e.detail?.results || [])
            .filter(r => r && (r.score || 0) >= 45)
            .sort((a, b) => (b.confidence || 0) - (a.confidence || 0))
            .slice(0, 8);
      let recorded = 0;
      for (const pick of buySource) {
        if (pick && pick.symbol) { recordAdvisorPick(pick, { notify: true }); recorded++; }
      }
      // Sell sinyallerini de kaydet
      for (const pick of sellPicks) {
        if (pick && pick.symbol) { recordAdvisorPick(pick, { notify: false }); recorded++; }
      }
      console.info(`[SignalTracker] advisor-scan-complete → ${recorded} pick recorded (buy=${buySource.length}, sell=${sellPicks.length})`);
    };
    window.addEventListener('advisor-scan-complete', handler);
    return () => window.removeEventListener('advisor-scan-complete', handler);
  }, [recordAdvisorPick]);

  // ── (1b) MOBİL KALICILIK: açılışta bugünkü önbellek picks'lerini Sinyal Takibi'ne tohumla ──
  // Kayıt yalnız CANLI advisor-scan-complete olayında oluyordu; mobilde uygulama
  // tarama saatlerinde (09:55/18:15) açık olmadığından hiçbir şey birikmiyordu →
  // "mobilde veriler tutulmuyor". Açılışta son picks'i (bist_last_ai_picks) bir kez
  // kaydet. Sadece BUGÜN taranmış (_scanTs) + bugün henüz kaydedilmemiş sembolleri
  // al (advisor kaynağı dedup yapmaz → gün-bazlı guard bayat/çift kaydı önler).
  const seededRef = useRef(false);
  useEffect(() => {
    if (seededRef.current) return;
    seededRef.current = true;
    try {
      const raw = localStorage.getItem('bist_last_ai_picks');
      const picks = raw ? (JSON.parse(raw)?.picks || []) : [];
      if (!picks.length) return;
      const today = new Date().toDateString();
      const seenToday = new Set(
        (signalTracker.signals || [])
          .filter(s => s.source === 'advisor' && new Date(s.timestamp).toDateString() === today)
          .map(s => `${s.symbol}-${s.cls || 'buy'}`)
      );
      let seeded = 0;
      for (const p of picks) {
        if (!p?.symbol) continue;
        if (!p._scanTs || new Date(p._scanTs).toDateString() !== today) continue; // sadece bugünkü
        const key = `${p.symbol}-${p.cls || 'buy'}`;
        if (seenToday.has(key)) continue;
        recordAdvisorPick(p, { notify: false });
        seenToday.add(key);
        seeded++;
      }
      if (seeded) console.info(`[SignalTracker] Açılışta ${seeded} önbellek pick tohumlandı (mobil kalıcılık)`);
    } catch { /* best-effort */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Send notifications for new AI Advisor scan results ──
  useEffect(() => {
    const handler = (e) => {
      const { topPicks, results } = e.detail || {};

      // Consolidated scan-complete notification (works in background tabs)
      if (topPicks?.length > 0) {
        notifications.notifyScanComplete(topPicks);
      }

      if (results?.length > 0) {
        const eliteSignals = results.filter(r => r.score >= 8 && r.cls === 'buy');
        if (eliteSignals.length > 0) {
          const topSignal = eliteSignals.sort((a, b) => b.score - a.score)[0];
          notifications.notifySignal({
            symbol: topSignal.symbol,
            signal: topSignal.signal,
            cls: topSignal.cls,
            score: topSignal.score,
            price: topSignal.price,
            rr: topSignal.rr,
            message: `⭐ YENİ FIRSAT! ${topSignal.symbol} — ${topSignal.signal} | Skor: ${topSignal.score.toFixed(1)}`,
          });
        }
      }
    };

    window.addEventListener('advisor-scan-complete', handler);
    return () => window.removeEventListener('advisor-scan-complete', handler);
  }, [notifications]);

  // ── Record Active Agent opportunities to Signal Tracker ──
  useEffect(() => {
    const handler = (e) => {
      const { opportunities } = e.detail || {};
      if (!opportunities?.length) return;

      for (const opp of opportunities) {
        if (opp.score >= 40) {
          signalTracker.recordSignal({
            symbol: opp.symbol,
            cls: opp.cls,
            signal: opp.signal,
            score: opp.score,
            price: opp.price,
            entry: opp.entry,
            stop: opp.stop,
            target: opp.target,
            rr: opp.rr,
            source: 'active_agent',
            momentumScore: opp.momentumScore,
          });
        }
      }
    };

    window.addEventListener('active-agent-opportunity', handler);
    return () => window.removeEventListener('active-agent-opportunity', handler);
  }, [signalTracker]);

  // ── Send notifications for live price alerts ──
  useEffect(() => {
    if (!livePrice?.livePrices) return;

    const pos = state.portfolio?.positions?.filter(p => p.status === 'open') || [];
    for (const p of pos) {
      const lp = livePrice.livePrices[p.symbol];
      if (!lp) continue;

      if (p.stopLoss && lp.price <= p.stopLoss) {
        notifications.notifyAlert({
          type: 'critical',
          title: `🛑 STOP-LOSS — ${p.symbol}`,
          message: `Fiyat ${lp.price.toFixed(2)} TL'ye düştü! Stop: ${p.stopLoss.toFixed(2)} TL`,
          cooldownKey: `pos-stop-${p.symbol}`,
          cooldownMs: 300000,
        });
      }

      if (p.target && lp.price >= p.target) {
        notifications.notifyAlert({
          type: 'success',
          title: `🎯 HEDEF — ${p.symbol}`,
          message: `Fiyat ${lp.price.toFixed(2)} TL'ye yükseldi!`,
          cooldownKey: `pos-target-${p.symbol}`,
          cooldownMs: 300000,
        });
      }
    }
  }, [livePrice?.livePrices, state.portfolio?.positions, notifications]);

  const handleAIAnalyze = (symbol) => {
    state.setActiveTab('analyze');
    // v31.54: analiz edilen hisse Hisse sekmesine tasinmaz — o sekmede hisseyi kullanici secer.
    window.dispatchEvent(new CustomEvent('ai-analyze', { detail: { symbol } }));
  };
  const openStockDetail = (symbol) => {
    if (symbol) setDetailSymbol(symbol);
    state.setActiveTab('stock');
  };

  return (
    <>
      <PremiumHeader
        badge={state.badge}
        notifications={notifications}
        portfolio={state.portfolio}
      />

      <div className="desktop-only-panel">
        <AIAdvisorPanel
          advisor={advisor}
          addToPortfolio={state.addToPortfolio}
          portfolio={state.portfolio}
          onAnalyze={handleAIAnalyze}
        />
      </div>

      <MobilePicksStrip advisor={advisor} onAnalyze={handleAIAnalyze} />

      <Tabs activeTab={state.activeTab} onTabChange={state.setActiveTab} />

      <div className={`tab-content ${state.activeTab === 'analyze' ? 'active' : ''}`}>
        <AnalyzeTab
          gData={state.gData} setGData={state.setGData}
          gInd={state.gInd} setGInd={state.setGInd}
          gSig={state.gSig} setGSig={state.setGSig}
          log={state.log} setBadge={state.setBadge}
          onOpenDetail={openStockDetail}
        />
      </div>

      {/* v31.50: tam teknik + temel tablo. Veriyi yalniz sekme acikken ceker. */}
      <div className={`tab-content ${state.activeTab === 'stock' ? 'active' : ''}`}>
        <StockDetailTab
          active={state.activeTab === 'stock'}
          symbol={detailSymbol}
          onSymbolChange={setDetailSymbol}
          onAnalyze={handleAIAnalyze}
          watchlist={watchlist}
          setWatchlist={setWatchlist}
          livePrice={livePrice}
        />
      </div>

      {!isMobile && (
        <div className={`tab-content ${state.activeTab === 'trades' ? 'active' : ''}`}>
          <TradesTab
            addToPortfolio={state.addToPortfolio}
            portfolio={state.portfolio}
            signalTracker={signalTracker}
            advisorData={advisor}
            onScanComplete={onTradesScanComplete}
          />
        </div>
      )}

      <div className={`tab-content ${state.activeTab === 'signals' ? 'active' : ''}`}>
        <DayMoversPanel card={moversCard} onAnalyze={handleAIAnalyze} />
        <AlListPanel card={alCard} onAnalyze={handleAIAnalyze} />
        <ScanScorecardPanel scorecard={scorecard} onAnalyze={handleAIAnalyze} />
        <DataLayerEdgePanel signals={signalTracker.signals} />
        <SignalsTab
          tracker={signalTracker}
          onAnalyze={handleAIAnalyze}
        />
      </div>

      <div className={`tab-content ${state.activeTab === 'paper' ? 'active' : ''}`}>
        <PaperTradingPanel paperTrading={paperTrading} paperML={paperML} />
        {/* v31.50: Gercek Portfoy sekmesiyle birlikte buraya tasindi; acik sanal
            pozisyon yoksa hicbir sey cizmez. */}
        <div style={{ padding: '0 16px' }}>
          <VirtualPositionsPanel portfolio={state.portfolio} updatePortfolio={state.updatePortfolio} />
        </div>
      </div>

      <AIAdvisorDetailPanel
        advisor={advisor}
        portfolio={state.portfolio}
        onAnalyze={handleAIAnalyze}
        scorecard={scorecard}
        onOpenScorecard={() => state.setActiveTab('signals')}
      />
      <MobileNav activeTab={state.activeTab} onTabChange={state.setActiveTab} />
      <UpdateBanner isMobile={isMobile} />
      <ConnectionBanner isMobile={isMobile} />
    </>
  );
}
