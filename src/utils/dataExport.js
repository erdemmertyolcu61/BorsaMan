// ════════════════════════════════════════════════════════════════════
// dataExport.js — telefondaki olcum kayitlarini tek dosyada paylas (v31.61)
// ════════════════════════════════════════════════════════════════════
//
// Kullanici (06.12.2026): "telefonda o gunden beri her gun analiz yaptim, onlara bak". Kayitlar
// yalniz telefonun localStorage'inda duruyor (sunucu tarafi takip kurulu degil); "CSV Indir" yalniz
// sinyal gecmisini veriyordu — paper islemleri, hareket / AL listesi karneleri ve tahmin karnesi
// disari alinamiyordu. Bu modul olcum yuzeyinin tamamini (resetStorage.TRACKING_KEYS) tek bir JSON
// dosyasinda toplar ve paylasim menusune (WhatsApp, Drive, e-posta) verir.
//
// GIZLILIK: yalniz takip anahtarlari. Ayarlar (API anahtarlari, proxy, sermaye), izleme listesi ve
// gercek portfoy BILEREK disarida — TRACKING_KEYS onlari zaten icermiyor; JARVIS sohbet hafizasi
// da cikarilir (kaldirilmis ozellik, olcum degil).

import { TRACKING_KEYS } from './resetStorage.js';
import { APP_VERSION } from './buildInfo.js';

const EXCLUDE = new Set(['bist_jarvis_memory']);
export const EXPORT_KEYS = Object.freeze(TRACKING_KEYS.filter((k) => !EXCLUDE.has(k)));

/**
 * Saf: depodan disa aktarim nesnesi kur. JSON olan degerler cozulmus, olmayanlar ham metin.
 * @param {{getItem:(k:string)=>string|null}} storage
 */
export function buildExport(storage, now = new Date()) {
  const keys = {};
  const sizes = {};
  for (const k of EXPORT_KEYS) {
    let raw = null;
    try { raw = storage?.getItem(k) ?? null; } catch { raw = null; }
    if (raw == null) continue;
    sizes[k] = raw.length;
    try { keys[k] = JSON.parse(raw); } catch { keys[k] = raw; }
  }
  return {
    app: 'bist-terminal', kind: 'tracking-export', version: APP_VERSION,
    exportedAt: now.toISOString(), keys, sizes,
  };
}

export function exportFileName(now = new Date()) {
  const d = new Date(now.getTime() + 3 * 3600e3).toISOString().slice(0, 16).replace('T', '_').replace(':', '');
  return `bist_kayitlar_${d}.json`;
}

/**
 * Paylasim menusu (telefon) ya da indirme (masaustu). Kullanici iptal ederse sessizce biter.
 * @returns {Promise<'shared'|'downloaded'|'cancelled'>}
 */
export async function shareExport() {
  const data = buildExport(localStorage);
  const name = exportFileName();
  const text = JSON.stringify(data);
  const file = typeof File === 'function' ? new File([text], name, { type: 'application/json' }) : null;
  if (file && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: name });
      return 'shared';
    } catch (e) {
      if (e?.name === 'AbortError') return 'cancelled';
      // paylasim basarisiz (izin / desteklenmeyen hedef) → indirmeye dus
    }
  }
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return 'downloaded';
}
