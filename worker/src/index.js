// Altarycs — Worker proxy para Cloudflare Workers AI.
// Despliegue: npx wrangler deploy   •   Clave: npx wrangler secret put APP_KEY
// Endpoints (POST, JSON, cabecera X-App-Key):
//   /ping      -> { ok:true }
//   /enhance   { text, model?, system? }            -> { ok, prompt }
//   /generate  { prompt, model, format, width, height, steps, seed } -> { ok, image(base64) }

const ALLOWED_IMAGE = [
  '@cf/black-forest-labs/flux-2-klein-4b', '@cf/black-forest-labs/flux-2-klein-9b',
  '@cf/black-forest-labs/flux-1-schnell', '@cf/leonardo/lucid-origin'
];
const DEFAULT_TEXT = '@cf/meta/llama-3.1-8b-instruct-fast';

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });

export default {
  async fetch(request, env) {
    if (request.method !== 'POST') return json({ ok: false, error: 'Usá POST' }, 405);
    if (!env.APP_KEY || request.headers.get('X-App-Key') !== env.APP_KEY) return json({ ok: false, error: 'Clave de app inválida' }, 401);
    const url = new URL(request.url);
    let body = {};
    try { body = await request.json(); } catch {}

    try {
      if (url.pathname === '/ping') return json({ ok: true, message: 'Altarycs IA listo' });

      if (url.pathname === '/enhance') {
        const r = await env.AI.run(body.model || DEFAULT_TEXT, {
          messages: [{ role: 'system', content: String(body.system || '').slice(0, 4000) }, { role: 'user', content: String(body.text || '').slice(0, 1000) }],
          max_tokens: 220
        });
        return json({ ok: true, prompt: (r.response || r.choices?.[0]?.message?.content || '').trim() });
      }

      if (url.pathname === '/generate') {
        const model = ALLOWED_IMAGE.includes(body.model) ? body.model : ALLOWED_IMAGE[0];
        const prompt = String(body.prompt || '').slice(0, 2000);
        let r;
        if (model.includes('flux-2')) {
          const form = new FormData();
          form.append('prompt', prompt);
          form.append('width', String(body.width || 1360));
          form.append('height', String(body.height || 768));
          if (body.seed != null) form.append('seed', String(body.seed));
          const fr = new Response(form);
          r = await env.AI.run(model, { multipart: { body: fr.body, contentType: fr.headers.get('content-type') } });
        } else {
          const input = { prompt, seed: body.seed };
          if (body.steps) input.steps = body.steps;
          if (model.includes('lucid')) { input.width = body.width || 1360; input.height = body.height || 768; }
          r = await env.AI.run(model, input);
        }
        return json({ ok: true, image: r.image });
      }
      return json({ ok: false, error: 'Ruta desconocida' }, 404);
    } catch (e) {
      return json({ ok: false, error: e.message || String(e) }, 500);
    }
  }
};
