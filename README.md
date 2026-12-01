<p align="center"><img src="build/logo-original.png" alt="Altarycs — Proyección y Letras en Vivo" width="420"></p>

# Altarycs — Proyección y Letras en Vivo

Programa de escritorio para proyectar **canciones, Biblia, anuncios, fondos e imágenes** en vivo, inspirado en Holyrics, FreeShow y ProPresenter, con una interfaz moderna en español, **modo oscuro / claro / automático**, **fondos creados con IA (Cloudflare Workers AI, gratis)** e **importador de respaldos de Holyrics**.

Pensado para **PCs modestas con 8 GB de RAM** y gráficos integrados.

![Inicio](docs/capturas/01-inicio.png)

## Funciones

| Módulo | Qué hace |
|---|---|
| **Inicio (consola del operador)** | Biblioteca → Lista del servicio → Vista previa → En vivo, cuadrícula de diapositivas (clic = al aire), fondos y temas en vivo |
| **3 ventanas** | Control (operador) · Proyección principal (pantalla completa en el proyector) · Monitor de escenario (estrofa actual + siguiente, reloj, temporizador, mensajes) |
| **Canciones** | Buscador instantáneo por título, artista o letra; editor por secciones `[Verso 1]`, `[Coro]`, `[Puente]`; orden de presentación (repetir coro); grupos/etiquetas; historial con fecha y hora |
| **Letras desde la web** | Navegador integrado con sitios configurables + botón "Importar esta letra"; importar desde URL; limpiar texto pegado y separar estrofas |
| **Biblia** | Búsqueda por referencia (`Juan 3:16-18`, `sal 23`, `1 co 13`) o por palabras; selector de libro/capítulo; rangos; **dos versiones a la vez**; importar JSON, Zefania XML y OpenSong XML. Incluye **Reina-Valera 1909** y **KJV** (dominio público) |
| **Fondos y medios** | PNG, JPG, JPEG, WEBP, GIF y MP4 (bucle, volumen/silencio); arrastrar y soltar; colores y degradados; logos con botón rápido; galerías web integradas (Pexels, Pixabay, Unsplash… editables) |
| **IA Asistente** | Describís el fondo → la IA mejora la descripción → FLUX genera 4 propuestas → elegís → recortás a 16:9 y ajustás brillo/contraste/oscurecer → se guarda y se aplica en vivo |
| **Importar Holyrics** | Respaldo `.zip`, carpeta extraída, "Holyrics File JSON", `.mufl`, `.hpls`, `.txt`, imágenes y videos. **Reporte previo** y **reporte final** (nada se pierde en silencio) |
| **Temas** | Fuente, grosor, tamaño con autoajuste, contorno, sombra, alineación, margen, mayúsculas, franja para transmisión, oscurecer fondo |
| **En vivo** | Avisos rápidos (barra o marquesina), temporizador / cuenta regresiva / reloj, pantalla negra, sin texto, logo, mensaje al escenario, presentaciones de anuncios, texto rápido |
| **Control remoto Wi-Fi** | Desde el celular/tablet (misma red): siguiente/anterior, negro, logo, avisos, elegir de la lista. Con PIN |
| **Respaldos** | Guardado automático al instante (escritura atómica), respaldo diario automático, respaldo con un clic, exportar a USB, restaurar |

## Atajos de teclado

`→` / `Espacio` siguiente · `←` anterior · `1`–`9` ir a diapositiva · `B` negro · `L` logo · `C` sin texto · `A` aviso · `T` temporizador · `Esc` limpiar · `Enter` enviar vista previa · `F5` abrir proyección · `Ctrl+F` buscar

## Instalar (Windows)

1. Andá a **Actions** (o **Releases**) de este repositorio y descargá `Altarycs-Setup-x.y.z.exe` (instalador) o `Altarycs-Portable-x.y.z.exe` (sin instalar).
2. Conectá el proyector como **pantalla extendida** (Windows + P → Extender).
3. Abrí Altarycs → botón **Proyección** (o `F5`). Elegí la pantalla en Configuración → Pantallas.

> Si la proyección parpadea o se ve negra en una PC muy vieja, creá un acceso directo con el parámetro `--no-gpu`.

## Configurar la IA (Cloudflare Workers AI — gratis)

1. En [dash.cloudflare.com](https://dash.cloudflare.com) → **AI → Workers AI → Use REST API**: copiá el **Account ID** y creá un **API Token** con permiso *Workers AI*.
2. En Altarycs: **IA Asistente** (o Configuración → Inteligencia artificial) → pegá ambos → **Guardar y probar**.

El token **se guarda cifrado con el sistema operativo** (DPAPI en Windows) y **nunca** se escribe en el código, en los respaldos ni en este repositorio.

**Alternativa más segura (token en la nube):** desplegá el Worker de la carpeta [`worker/`](worker/README.md). Así el token vive en Cloudflare y el programa sólo conoce la URL del Worker y una clave de app.

Modelos usados (cambiables en Configuración):

| Uso | Modelo |
|---|---|
| Imágenes (predeterminado) | `@cf/black-forest-labs/flux-2-klein-4b` — 1360×768 (16:9), multipart |
| Imágenes alternativos | `flux-2-klein-9b`, `flux-1-schnell` (cuadrado, se recorta), `@cf/leonardo/lucid-origin` |
| Mejorar descripciones | `@cf/meta/llama-3.1-8b-instruct-fast` (con respaldo automático a otros modelos) |

Plan gratuito: 10,000 neuronas por día (se reinicia a las 00:00 UTC = 6:00 p.m. en Guatemala).

## Optimización para PCs de 8 GB

- Sin frameworks pesados en la interfaz (JavaScript puro, módulos cargados bajo demanda).
- Las vistas previas usan **miniaturas JPEG de 320 px**; los videos sólo se decodifican en la ventana de proyección.
- Videos servidos por **rangos** (no se cargan enteros en memoria); al cambiar de fondo se liberan.
- Biblias con carga perezosa (máximo 3 versiones en memoria).
- El monitor de escenario no reproduce video (opcional).
- Se desactiva la "oclusión" de Windows para que la proyección no se congele si otra ventana la tapa.
- Datos en archivos JSON locales: sin servicios de base de datos en segundo plano.

## Desarrollo

```bash
npm install
npm start          # abrir el programa
npm test           # pruebas (letras, Biblia, importador Holyrics, IA con respuestas simuladas)
npm run dist:win   # compilar instalador de Windows (en Windows, o vía GitHub Actions)
```

Estructura:

```
src/main/            proceso principal (Electron)
  main.js            ventanas, protocolos, API IPC
  live.js            estado "en vivo" que se transmite a todas las salidas
  store.js           almacenamiento JSON con escritura atómica
  bible.js           Biblias (búsqueda, referencias, importación)
  songs.js           letras -> secciones -> diapositivas
  media.js           biblioteca de fondos/logos y miniaturas
  ai/index.js        proveedores de IA intercambiables (Cloudflare directo / Worker)
  importers/holyrics.js
  remote.js          control remoto por Wi-Fi (HTTP + SSE, sin dependencias)
  backup.js          respaldos .zip
src/renderer/
  control/           interfaz del operador
  output/            ventana de proyección y monitor de escenario
  shared/render.js   motor de dibujo compartido (autoajuste de texto, transiciones)
  remote/            página para el celular
worker/              Worker opcional de Cloudflare (token en la nube)
resources/bibles/    RV1909 y KJV (dominio público)
```

Agregar otro proveedor de IA: en `src/main/ai/index.js` creá una función que devuelva `{ enhance, generateOne, test }` y registrala en `PROVIDERS`.

## Derechos de autor

- Las letras de canciones que importes son responsabilidad de tu iglesia (licencias tipo CCLI).
- Versiones bíblicas como RVR1960, NVI, NTV o LBLA tienen derechos de autor y **no se incluyen**: importalas desde archivos que tengas con licencia.
- Revisá la licencia de cada sitio de fondos.

Licencia del código: MIT.
