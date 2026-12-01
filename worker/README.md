# Worker opcional de IA (token guardado en Cloudflare)

Si no querés guardar el API Token de Cloudflare en cada computadora, desplegá este Worker
y en Proyecta elegí **Configuración → IA → Proveedor: "Mi Worker de Cloudflare"**.

```bash
cd worker
npx wrangler login
npx wrangler secret put APP_KEY      # inventá una clave larga, p. ej. 32 caracteres
npx wrangler deploy                  # te devuelve una URL tipo https://proyecta-ia.TU-USUARIO.workers.dev
```

En Proyecta pegá la URL y la misma `APP_KEY`. El Worker usa la vinculación `AI` (Workers AI),
así que el token de Cloudflare nunca sale de tu cuenta. Funciona con el plan gratuito
(10,000 neuronas al día).
