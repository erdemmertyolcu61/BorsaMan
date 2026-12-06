// useIndexBars — XU100 gunluk barlari (v31.64): sinyalleri ve AL listesini ayni gunlerdeki
// endeksle karsilastirmak icin (`utils/indexRelative.js`). fetchSingle'in tarama modu oturum
// boyunca onbellekler ve ayni anda gelen istekleri birlestirir; 30 dk'da bir tazelenir.
// Donus: { bars, status: 'loading' | 'ok' | 'unavailable' } — "veri yok" ile "henuz gelmedi" ayri.
import { useEffect, useState } from 'react';
import { fetchSingle } from '../utils/fetchEngine.js';
import { INDEX_SYMBOL } from '../utils/indexRelative.js';

const REFRESH_MS = 30 * 60 * 1000;

export function useIndexBars(range = '1y') {
  const [state, setState] = useState({ bars: null, status: 'loading' });
  useEffect(() => {
    let alive = true;
    const load = async () => {
      let bars = null;
      try {
        const d = await fetchSingle(INDEX_SYMBOL, range, '1d', true);
        bars = Array.isArray(d?.prices) && d.prices.length ? d.prices : null;
      } catch { bars = null; }
      if (!alive) return;
      setState((prev) => (bars ? { bars, status: 'ok' } : { bars: prev.bars, status: prev.bars ? 'ok' : 'unavailable' }));
    };
    load();
    const t = setInterval(load, REFRESH_MS);
    return () => { alive = false; clearInterval(t); };
  }, [range]);
  return state;
}
