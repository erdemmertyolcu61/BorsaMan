import { describe, it, expect } from 'vitest';
import { EXPORT_KEYS, buildExport, exportFileName } from '../dataExport.js';
import { TRACKING_KEYS } from '../resetStorage.js';
import { APP_VERSION } from '../buildInfo.js';

const store = (obj) => ({ getItem: (k) => (k in obj ? obj[k] : null) });

describe('dataExport', () => {
  it('olcum yuzeyinin tamami: paper, karneler, sinyal gecmisi; JARVIS hafizasi yok', () => {
    for (const k of ['bist_paper_ml_engine_v1', 'bist_paper_ml_trail_v1', 'bist_paper_ml_pending_v1', 'bist_paper_trading_v1',
      'bist_signal_history_v2', 'bist_movers_scorecard_v1', 'bist_al_list_scorecard_v1', 'bist_scan_scorecard_v1', 'bist_forward_journal_v1']) {
      expect(EXPORT_KEYS).toContain(k);
    }
    expect(EXPORT_KEYS).not.toContain('bist_jarvis_memory');
    expect(EXPORT_KEYS.every((k) => TRACKING_KEYS.includes(k))).toBe(true);
  });

  it('ayarlar ve anahtarlar disa aktarilmaz', () => {
    const out = buildExport(store({ bist_evds_api_key: 'secret', bist_proxy_url: 'x', bist_real_portfolio: '[1]', bist_signal_history_v2: '[{"symbol":"AAA"}]' }));
    expect(Object.keys(out.keys)).toEqual(['bist_signal_history_v2']);
    expect(JSON.stringify(out)).not.toContain('secret');
  });

  it('JSON degerler cozulur, bozuk olanlar ham kalir; meta yazilir', () => {
    const out = buildExport(store({ bist_paper_ml_engine_v1: '{"cash":1}', bist_last_scan_day: '2026-12-05' }), new Date('2026-12-06T10:00:00Z'));
    expect(out.keys.bist_paper_ml_engine_v1).toEqual({ cash: 1 });
    expect(out.keys.bist_last_scan_day).toBe('2026-12-05');
    expect(out).toMatchObject({ app: 'bist-terminal', kind: 'tracking-export', version: APP_VERSION, exportedAt: '2026-12-06T10:00:00.000Z' });
    expect(out.sizes.bist_paper_ml_engine_v1).toBe(10);
  });

  it('depo okunamazsa bos ama gecerli', () => {
    const out = buildExport({ getItem: () => { throw new Error('blocked'); } });
    expect(out.keys).toEqual({});
  });

  it('dosya adi Istanbul saatiyle', () => {
    expect(exportFileName(new Date('2026-12-06T10:05:00Z'))).toBe('bist_kayitlar_2026-12-06_1305.json');
  });
});
