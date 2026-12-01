// Agente de IA para fondos. Arquitectura de proveedores intercambiables:
//   - "cloudflare": llama directo a la API REST de Cloudflare Workers AI con el token del usuario
//                   (guardado cifrado en la PC, nunca en el código).
//   - "worker":     llama a TU propio Cloudflare Worker (carpeta /worker del repo). El token vive
//                   en Cloudflare y el programa sólo conoce la URL y una clave de la app.
// Para agregar otro proveedor (OpenAI, Stability, local…) basta con crear un objeto con
// { enhance(text, opts), generateOne(prompt, opts), test() } y registrarlo en PROVIDERS.

const IMAGE_MODELS = [
  { id: '@cf/black-forest-labs/flux-2-klein-4b', name: 'FLUX.2 klein 4B — rápido, 16:9 nativo (recomendado)', format: 'multipart', width: 1360, height: 768 },
  { id: '@cf/black-forest-labs/flux-2-klein-9b', name: 'FLUX.2 klein 9B — más calidad, más lento', format: 'multipart', width: 1360, height: 768 },
  { id: '@cf/black-forest-labs/flux-1-schnell', name: 'FLUX.1 schnell — cuadrado 1024 (se recorta a 16:9)', format: 'json', steps: 6 },
  { id: '@cf/leonardo/lucid-origin', name: 'Leonardo Lucid Origin — 16:9', format: 'json', width: 1360, height: 768, steps: 20 }
];

const TEXT_MODELS = [
  { id: '@cf/meta/llama-3.1-8b-instruct-fast', name: 'Llama 3.1 8B (rápido)' },
  { id: '@cf/meta/llama-3.2-3b-instruct', name: 'Llama 3.2 3B (más ligero)' },
  { id: '@cf/mistralai/mistral-small-3.1-24b-instruct', name: 'Mistral Small 3.1 24B (mejor redacción)' }
];

const SYSTEM_PROMPT = `You are an expert prompt writer for AI image generators. The user describes (usually in Spanish) a BACKGROUND for projecting worship song lyrics or Bible verses in a church.
Write ONE English prompt for a text-to-image model that produces a beautiful 16:9 background with these rules:
- absolutely no text, letters, words, logos, watermarks or signatures
- no people's faces in the foreground; silhouettes only if requested
- calm, low-detail, slightly darker CENTER area (negative space) so white lyrics stay readable
- cinematic lighting, soft depth of field, high quality, wide landscape composition
- keep the user's subject, colors and mood; add concrete visual details (light, atmosphere, texture)
Reply with ONLY the prompt, max 90 words, no quotes, no explanations.`;

const VARIANT_HINTS = ['', ', soft bokeh, dreamy atmosphere', ', minimal composition, gentle gradient sky', ', volumetric light rays, rich colors'];

function sniffMime(buf) {
  if (buf[0] === 0x89 && buf[1] === 0x50) return 'image/png';
  if (buf[0] === 0xff && buf[1] === 0xd8) return 'image/jpeg';
  if (buf.slice(0, 4).toString() === 'RIFF') return 'image/webp';
  return 'image/png';
}

function friendlyError(status, body) {
  const errs = body?.errors || [];
  const msg = errs.map(e => `${e.code ? e.code + ': ' : ''}${e.message}`).join(' | ') || body?.error || `HTTP ${status}`;
  const low = msg.toLowerCase();
  if (status === 401 || status === 403 || /authentication|unauthorized|10000/.test(low)) return 'Cloudflare rechazó el token (revisá el Account ID y que el token tenga permiso "Workers AI").';
  if (/4006|neurons|daily free allocation|quota/.test(low)) return 'Se acabó la cuota gratuita de hoy (10,000 neuronas). Se reinicia a las 00:00 UTC (6:00 p.m. en Guatemala).';
  if (status === 429) return 'Demasiadas solicitudes seguidas; esperá unos segundos e intentá de nuevo.';
  if (/no such model|not found|5007/.test(low)) return 'El modelo no existe o cambió de nombre. Elegí otro en Configuración > IA.';
  return 'Error de Cloudflare: ' + msg;
}

async function readJson(res) {
  const txt = await res.text();
  try { return JSON.parse(txt); } catch { return { error: txt.slice(0, 300) }; }
}

function extractText(body) {
  const r = body?.result ?? body;
  if (typeof r === 'string') return r;
  if (typeof r?.response === 'string') return r.response;
  if (r?.choices?.[0]?.message?.content) return r.choices[0].message.content;
  if (r?.output_text) return r.output_text;
  return '';
}

// ---------- Proveedor: Cloudflare directo ----------
function cloudflareProvider(cfg, getToken, fetchImpl) {
  const base = () => {
    if (!cfg.accountId) throw new Error('Falta el Account ID de Cloudflare (Configuración > IA).');
    const t = getToken();
    if (!t) throw new Error('Falta el API Token de Cloudflare (Configuración > IA).');
    return { url: `https://api.cloudflare.com/client/v4/accounts/${cfg.accountId.trim()}/ai/run/`, headers: { Authorization: `Bearer ${t.trim()}` } };
  };

  async function runText(model, messages, max_tokens = 220) {
    const { url, headers } = base();
    const res = await fetchImpl(url + model, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ messages, max_tokens, temperature: 0.7 }) });
    const body = await readJson(res);
    if (!res.ok || body.success === false) throw new Error(friendlyError(res.status, body));
    return extractText(body).trim();
  }

  return {
    async enhance(text) {
      const models = [cfg.textModel, ...TEXT_MODELS.map(m => m.id)].filter((v, i, a) => v && a.indexOf(v) === i);
      let lastErr;
      for (const m of models) { // si un modelo fue retirado, probar el siguiente
        try {
          const out = await runText(m, [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: text }]);
          if (out) return out.replace(/^["'“]|["'”]$/g, '').replace(/^prompt:\s*/i, '');
        } catch (e) { lastErr = e; if (/token|cuota|Account/.test(e.message)) throw e; }
      }
      throw lastErr || new Error('La IA no devolvió texto');
    },

    async generateOne(prompt, { model, seed, width, height } = {}) {
      const { url, headers } = base();
      const def = IMAGE_MODELS.find(m => m.id === model) || IMAGE_MODELS[0];
      let res;
      if (def.format === 'multipart') {
        const form = new FormData();
        form.append('prompt', prompt);
        form.append('width', String(width || def.width));
        form.append('height', String(height || def.height));
        if (seed != null) form.append('seed', String(seed));
        // Serializamos el multipart a mano: funciona igual con fetch de Node y con net.fetch de Electron.
        const packed = new Response(form);
        const body = Buffer.from(await packed.arrayBuffer());
        res = await fetchImpl(url + def.id, { method: 'POST', headers: { ...headers, 'Content-Type': packed.headers.get('content-type') }, body });
      } else {
        const payload = { prompt, seed };
        if (def.steps) payload.steps = def.steps;
        if (def.width) { payload.width = width || def.width; payload.height = height || def.height; }
        res = await fetchImpl(url + def.id, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      }
      const ct = res.headers.get('content-type') || '';
      if (res.ok && ct.startsWith('image/')) { const buf = Buffer.from(await res.arrayBuffer()); return { buf, mime: ct }; }
      const body = await readJson(res);
      if (!res.ok || body.success === false) throw new Error(friendlyError(res.status, body));
      const b64 = body?.result?.image || body?.image;
      if (!b64) throw new Error('La respuesta no trajo imagen.');
      const buf = Buffer.from(b64.replace(/^data:[^,]+,/, ''), 'base64');
      return { buf, mime: sniffMime(buf) };
    },

    async test() {
      const out = await runText(cfg.textModel || TEXT_MODELS[0].id, [{ role: 'user', content: 'Responde solo: OK' }], 5);
      return { ok: true, message: `Conexión correcta con Cloudflare Workers AI (respuesta: ${out || 'vacía'}).` };
    }
  };
}

// ---------- Proveedor: tu propio Worker (token guardado en Cloudflare) ----------
function workerProvider(cfg, getToken, fetchImpl) {
  const call = async (pathName, payload) => {
    if (!cfg.workerUrl) throw new Error('Falta la URL de tu Worker (Configuración > IA).');
    const res = await fetchImpl(cfg.workerUrl.replace(/\/$/, '') + pathName, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-App-Key': getToken() || '' }, body: JSON.stringify(payload)
    });
    const body = await readJson(res);
    if (!res.ok || body.ok === false) throw new Error(body.error || `El Worker respondió HTTP ${res.status}`);
    return body;
  };
  return {
    async enhance(text) { return (await call('/enhance', { text, model: cfg.textModel, system: SYSTEM_PROMPT })).prompt; },
    async generateOne(prompt, opts = {}) {
      const def = IMAGE_MODELS.find(m => m.id === opts.model) || IMAGE_MODELS[0];
      const body = await call('/generate', { prompt, model: def.id, format: def.format, width: opts.width || def.width, height: opts.height || def.height, steps: def.steps, seed: opts.seed });
      const buf = Buffer.from(body.image, 'base64');
      return { buf, mime: sniffMime(buf) };
    },
    async test() { const b = await call('/ping', {}); return { ok: true, message: 'Worker conectado: ' + (b.message || 'OK') }; }
  };
}

const PROVIDERS = { cloudflare: cloudflareProvider, worker: workerProvider };

class AIService {
  constructor({ getSettings, getToken, fetchImpl = globalThis.fetch }) {
    this.getSettings = getSettings; this.getToken = getToken; this.fetchImpl = fetchImpl;
  }
  provider() {
    const cfg = this.getSettings().ai;
    const factory = PROVIDERS[cfg.provider] || PROVIDERS.cloudflare;
    return factory(cfg, this.getToken, this.fetchImpl);
  }
  enhance(text) { return this.provider().enhance(text); }
  test() { return this.provider().test(); }

  // Genera N variantes con concurrencia 2 (amable con la cuota y con la conexión).
  async generate(prompt, { count, model, onProgress } = {}) {
    const cfg = this.getSettings().ai;
    const n = Math.max(1, Math.min(4, count || cfg.variants || 4));
    const p = this.provider();
    const results = new Array(n).fill(null);
    let next = 0, done = 0;
    const worker = async () => {
      while (next < n) {
        const i = next++;
        const seed = Math.floor(Math.random() * 2 ** 31);
        try {
          // Calidad alta: 1920×1088 (16:9 Full HD) en lugar de 1360×768; usa más cuota diaria
        const hq = cfg.quality === 'alta' ? { width: 1920, height: 1088 } : {};
        const r = await p.generateOne(prompt + VARIANT_HINTS[i % VARIANT_HINTS.length], { model: model || cfg.imageModel, seed, ...hq });
          results[i] = { ok: true, seed, mime: r.mime, dataURL: `data:${r.mime};base64,${r.buf.toString('base64')}` };
        } catch (e) { results[i] = { ok: false, error: e.message }; }
        onProgress?.(++done, n);
      }
    };
    await Promise.all([worker(), worker()]);
    if (results.every(r => !r.ok)) throw new Error(results[0].error);
    return results;
  }
}

module.exports = { AIService, IMAGE_MODELS, TEXT_MODELS, SYSTEM_PROMPT, friendlyError };
