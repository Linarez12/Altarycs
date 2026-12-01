// Descargas de fondos desde el navegador integrado SIN perder calidad.
//
// Problema: al hacer clic derecho sobre una imagen o video, la página entrega la versión que
// está MOSTRANDO (miniatura de 400–600 px o video de vista previa en 360p), no el original.
// Solución: buscamos la mejor versión disponible:
//   1) en la página: srcset, <picture>, atributos data-* con la imagen grande, el enlace que
//      envuelve la imagen y las fuentes <source> del video;
//   2) reglas para los sitios de fondos más usados (Pexels, Unsplash, Pixabay, WordPress, imgix…);
//   3) comprobamos que cada candidata exista (petición HEAD) y elegimos la de mayor resolución.
// Imágenes: se baja el original. Videos: se prefiere 1080p (4K pesa mucho para PCs de 8 GB y
// en un proyector Full HD no se nota la diferencia); si no hay 1080p, la mayor disponible.

// ---- Reglas por sitio: devuelven candidatas ordenadas de mejor a peor ----
function siteCandidates(raw, kind) {
  let u; try { u = new URL(raw); } catch { return []; }
  const out = [];
  const host = u.hostname;

  // Pexels — imágenes: sin parámetros = archivo original
  if (host === 'images.pexels.com') { const o = new URL(u); o.search = ''; out.push(o.href); }
  // Pexels — videos: ...-sd_640_360_25fps.mp4 -> hd_1920_1080 / uhd / hd_1280_720
  const pv = /^(.*\/(\d+)-)(?:uhd|hd|sd)_(\d+)_(\d+)_(\d+)fps\.mp4$/.exec(u.origin + u.pathname);
  if (host.endsWith('pexels.com') && pv) {
    const fpsList = [...new Set([pv[5], '25', '30', '24', '60', '50'])];
    for (const [q, w, h] of [['hd', 1920, 1080], ['uhd', 2560, 1440], ['uhd', 3840, 2160], ['hd', 1280, 720]])
      for (const f of fpsList) out.push(`${pv[1]}${q}_${w}_${h}_${f}fps.mp4`);
  }
  // Unsplash (imgix): pedir ancho 3840 y calidad alta
  if (host === 'images.unsplash.com' || host === 'plus.unsplash.com') {
    const o = new URL(u);
    for (const k of ['w', 'h', 'q', 'dpr', 'fit', 'crop', 'auto', 'fm', 'cs']) o.searchParams.delete(k);
    o.searchParams.set('w', '3840'); o.searchParams.set('q', '90'); o.searchParams.set('fm', 'jpg');
    out.push(o.href);
  }
  // Pixabay — imágenes: nombre_640.jpg / __340.jpg -> _1920 / _1280 (máximo público)
  if (host === 'cdn.pixabay.com' && /\/photo\//.test(u.pathname)) {
    for (const size of ['_1920', '_1280']) out.push(u.href.replace(/_{1,2}\d{3,4}(\.\w+)(\?.*)?$/, `${size}$1`));
  }
  // Pixabay — videos: ..._tiny.mp4 / _small.mp4 -> _large / _medium
  if (host === 'cdn.pixabay.com' && /\/video\//.test(u.pathname)) {
    for (const size of ['large', 'medium']) out.push(u.href.replace(/_(tiny|small|medium|large)\.mp4/, `_${size}.mp4`));
  }
  // WordPress y similares: foto-300x200.jpg -> foto.jpg
  if (/-\d{2,4}x\d{2,4}\.(jpe?g|png|webp)$/i.test(u.pathname)) { const o = new URL(u); o.pathname = o.pathname.replace(/-\d{2,4}x\d{2,4}(\.\w+)$/i, '$1'); out.push(o.href); }
  // CDNs con parámetros de tamaño (imgix, cloudinary, shopify, etc.)
  if (kind === 'image' && [...u.searchParams.keys()].some(k => /^(w|width|h|height|resize|size|q|quality|dpr)$/i.test(k))) {
    const o = new URL(u);
    for (const k of [...o.searchParams.keys()]) if (/^(w|width|h|height|resize|size|q|quality|dpr|auto|fit|crop)$/i.test(k)) o.searchParams.delete(k);
    out.push(o.href);
  }
  return out.filter((x, i, a) => x !== raw && a.indexOf(x) === i);
}

// ---- Candidatas desde la propia página (se ejecuta dentro de la página) ----
const PAGE_SCRIPT = (x, y) => `(() => {
  const out = [];
  const abs = s => { try { return new URL(s, location.href).href; } catch { return null; } };
  const add = (url, w, why) => { const a = abs(url); if (a && /^https?:/.test(a)) out.push({ url: a, w: w || 0, why }); };
  const fromSrcset = (ss, why) => { for (const part of String(ss || '').split(/,\\s+(?=\\S)/)) { const [u, d] = part.trim().split(/\\s+/); const w = /w$/.test(d || '') ? parseInt(d) : /x$/.test(d || '') ? parseFloat(d) * 1000 : 0; if (u) add(u, w, why); } };
  const els = document.elementsFromPoint(${x}, ${y}).slice(0, 8);
  for (const el of els) {
    if (el.tagName === 'IMG') {
      fromSrcset(el.srcset, 'srcset'); add(el.currentSrc || el.src, el.naturalWidth, 'img');
      const pic = el.closest('picture'); if (pic) pic.querySelectorAll('source').forEach(s => fromSrcset(s.srcset, 'picture'));
    }
    if (el.tagName === 'VIDEO') {
      add(el.currentSrc || el.src, el.videoWidth, 'video');
      el.querySelectorAll('source').forEach(s => add(s.src, parseInt(s.getAttribute('size') || s.dataset.size || s.dataset.width || 0), 'source'));
    }
    for (const n of [el, el.parentElement, el.closest('a')].filter(Boolean)) {
      for (const [k, v] of Object.entries(n.dataset || {})) if (/(src|url|large|big|full|original|hd|zoom|image|video)/i.test(k) && /^(https?:|\\/)/.test(v)) add(v, /large|big|full|original|hd|zoom/i.test(k) ? 99999 : 0, 'data-' + k);
      if (n.tagName === 'A' && /\\.(jpe?g|png|webp|gif|mp4|webm)(\\?|$)/i.test(n.href)) add(n.href, 99998, 'enlace');
    }
    const bg = getComputedStyle(el).backgroundImage; const m = /url\\(["']?([^"')]+)/.exec(bg || ''); if (m) add(m[1], 0, 'css');
  }
  return out;
})()`;

function guessWidth(url) {
  const m = /(?:[?&](?:w|width)=|_|-)(\d{3,4})(?:x\d{3,4})?(?:[_.&?/-]|$)/i.exec(url) || /(\d{3,4})_\d{3,4}_\d+fps/.exec(url);
  const n = m ? Number(m[1]) : 0;
  return n >= 100 && n <= 8000 ? n : 0;
}

async function probe(ses, url, referer) {
  try {
    let res = await ses.fetch(url, { method: 'HEAD', headers: referer ? { Referer: referer } : {} });
    if (res.status === 405 || res.status === 403) res = await ses.fetch(url, { headers: { Range: 'bytes=0-0', ...(referer ? { Referer: referer } : {}) } });
    if (!res.ok && res.status !== 206) return null;
    const type = res.headers.get('content-type') || '';
    if (!/^(image|video)\//.test(type) && !/octet-stream/.test(type)) return null;
    const len = Number((res.headers.get('content-range') || '').split('/')[1] || res.headers.get('content-length') || 0);
    return { url, type, bytes: len };
  } catch { return null; }
}

// Devuelve la mejor URL para descargar (o la original si no hay nada mejor)
async function bestMediaURL({ wc, ses, params }) {
  const kind = params.mediaType === 'video' ? 'video' : 'image';
  const referer = wc.getURL();
  const cands = [];
  try { cands.push(...(await wc.executeJavaScript(PAGE_SCRIPT(params.x, params.y), true)).filter(c => kind === 'video' ? /\.(mp4|webm|m4v|mov)(\?|$)/i.test(c.url) || c.why === 'video' || c.why === 'source' : !/\.(mp4|webm)(\?|$)/i.test(c.url))); } catch {}
  const seeds = [params.srcURL, ...cands.map(c => c.url)];
  for (const s of seeds) for (const u of siteCandidates(s, kind)) cands.push({ url: u, w: kind === 'video' && /_1920_1080_/.test(u) ? 100000 : guessWidth(u) || 50000, why: 'regla' });
  cands.push({ url: params.srcURL, w: guessWidth(params.srcURL), why: 'mostrada' });
  // Únicas, de mayor a menor ancho declarado
  const seen = new Set();
  const list = cands.filter(c => c.url && !seen.has(c.url) && seen.add(c.url)).sort((a, b) => (b.w || 0) - (a.w || 0)).slice(0, 14);
  // Probar en orden; quedarnos con la primera válida (o la más pesada si no hay datos de ancho)
  const ok = [];
  for (const c of list) {
    const p = await probe(ses, c.url, referer);
    if (p && (kind === 'video' ? /video|octet/.test(p.type) : /image|octet/.test(p.type))) { ok.push({ ...c, ...p }); if (c.w >= 1280 && ok.length >= 1 && c.why !== 'mostrada') break; }
  }
  if (!ok.length) return { url: params.srcURL, improved: false };
  ok.sort((a, b) => (b.w || 0) - (a.w || 0) || (b.bytes || 0) - (a.bytes || 0));
  return { url: ok[0].url, improved: ok[0].url !== params.srcURL, why: ok[0].why };
}

// Busca una imagen o video debajo del cursor aunque la página lo tape con capas transparentes
// (muchos sitios ponen un <div> encima de la foto para que no se pueda hacer clic derecho).
async function findMediaAt(wc, x, y) {
  try {
    const list = await wc.executeJavaScript(PAGE_SCRIPT(x, y), true);
    const vid = list.find(c => c.why === 'video' || c.why === 'source' || /\.(mp4|webm|m4v)(\?|$)/i.test(c.url));
    if (vid) return { mediaType: 'video', srcURL: vid.url };
    const img = list.filter(c => !/\.(mp4|webm)(\?|$)/i.test(c.url) && !/^data:/.test(c.url)).sort((a, b) => (b.w || 0) - (a.w || 0))[0];
    return img ? { mediaType: 'image', srcURL: img.url } : null;
  } catch { return null; }
}

module.exports = { bestMediaURL, siteCandidates, guessWidth, findMediaAt };
