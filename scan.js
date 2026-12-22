// Strichcode-/QR-Scanner: eingebauter BarcodeDetector (Android/Chrome), sonst zxing-wasm (iPhone)
const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'qr_code', 'code_128'];
let Detector = null;

async function getDetector() {
  if (Detector) return Detector;
  if ('BarcodeDetector' in self) {
    try { const ok = await self.BarcodeDetector.getSupportedFormats(); if (ok.includes('ean_13')) return (Detector = new self.BarcodeDetector({ formats: FORMATS.filter(f => ok.includes(f)) })); } catch { }
  }
  const z = await import('./vendor/barcode/ponyfill.js');
  z.setZXingModuleOverrides({ locateFile: (path, prefix) => path.endsWith('.wasm') ? new URL('./vendor/barcode/zxing_reader.wasm', import.meta.url).href : prefix + path });
  return (Detector = new z.BarcodeDetector({ formats: FORMATS }));
}

// Startet die Kamera im <video>, ruft onCode(text) für jeden neuen Code. Gibt eine Stopp-Funktion zurück.
export async function startScan(video, onCode) {
  const det = await getDetector();
  const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } });
  video.srcObject = stream; video.setAttribute('playsinline', ''); video.muted = true;
  await video.play().catch(() => { });
  let alive = true, last = '', lastAt = 0, busy = false;
  const loop = async () => {
    if (!alive) return;
    if (!busy && video.readyState >= 2 && !video.paused) {
      busy = true;
      try {
        const res = await det.detect(video);
        const c = res && res[0] && String(res[0].rawValue || '').trim();
        if (c && (c !== last || Date.now() - lastAt > 4000)) { last = c; lastAt = Date.now(); onCode(c); }
      } catch { }
      busy = false;
    }
    setTimeout(loop, 200);
  };
  loop();
  return () => { alive = false; stream.getTracks().forEach(t => t.stop()); video.srcObject = null; };
}

// Produkt nachschlagen (Open Food Facts, freie Datenbank). null, wenn unbekannt.
export async function lookup(code) {
  if (!/^\d{8,14}$/.test(code)) return null;
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 8000);
  try {
    const r = await fetch(`https://world.openfoodfacts.org/api/v2/product/${code}.json?fields=product_name,product_name_de,generic_name_de,brands,quantity,categories_tags`, { signal: ctl.signal });
    if (!r.ok) return null;
    const j = await r.json(); const p = j && j.product; if (!p || j.status === 0) return null;
    const name = (p.product_name_de || p.generic_name_de || p.product_name || '').trim();
    if (!name) return null;
    return { name, marke: String(p.brands || '').split(',')[0].trim(), menge: String(p.quantity || '').trim(), cats: p.categories_tags || [] };
  } catch { return null; } finally { clearTimeout(t); }
}
