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
| **Importar Holyrics** | Respaldo completo **`.hbac`** (Herramientas → Copia de seguridad → Archivo → Guardar), `.zip`, carpeta extraída, "Holyrics File JSON", `.mufl`, `.hpls`, `.txt`, OpenLyrics. Reconoce cada archivo por su contenido (ZIP, GZIP, TAR, SQLite, Java, JSON, XML): canciones con secciones, orden, tono, BPM, compás y traducciones; listas; Biblias (MyBible, Zefania, OpenSong); imágenes, videos y audios. **Holyrics 2.x:** lee las canciones cifradas de `files/database.db` (estrofas repetidas → coro y orden automático) y las Biblias `.bib` (elegís cuáles traer). **Reporte previo**, **reporte final** y **diagnóstico** exportable |
| **Temas** | Fuente, grosor, tamaño con autoajuste, contorno, sombra, alineación, margen, mayúsculas, franja para transmisión, oscurecer fondo |
| **En vivo** | Avisos rápidos (barra o marquesina), temporizador / cuenta regresiva / reloj, pantalla negra, sin texto, logo, mensaje al escenario, presentaciones de anuncios, texto rápido |
| **Control remoto Wi-Fi** | Desde el celular/tablet (misma red): siguiente/anterior, negro, logo, avisos, elegir de la lista. Con PIN |
| **Respaldos** | Guardado automático al instante (escritura atómica), respaldo diario automático, respaldo con un clic, exportar a USB, restaurar |

## Novedades 1.4 — proyectar como en Holyrics

- **Biblia con navegador por colores:** libros agrupados por sección (Ley, Históricos, Poéticos, Profetas, Evangelios, Cartas…), capítulos y versículos en números grandes. Tocar un versículo lo proyecta y **←/→ pasan de versículo en versículo** (se carga el capítulo entero). Escribir el número ubica el versículo. El buscador con sugerencias sigue arriba. En Inicio, la pestaña Biblia trae el mismo navegador en versión compacta.
- **Solo fondo:** oculta la letra y deja el fondo (ideal cuando se ponen a ministrar). Se mantiene aunque cambies de diapositiva, con aviso visible en el panel. Tecla **C**.
- **Diapositivas en lista** con texto grande y etiquetas de color (Verso, Coro, Puente…); clic = proyectar. Se puede volver a las miniaturas.
- **Proyectar** (antes "Enviar en vivo") abre la ventana de proyección sola si estaba cerrada.

## Funciones al estilo Holyrics (versión 1.1)

| Holyrics | En Altarycs |
|---|---|
| Reproductor de audio y video sin arrastrar ventanas | Pestaña **Audios y videos** + barra de reproducción en Inicio: play/pausa, detener, barra de avance, **tiempo restante**, volumen, repetir. El video se ve a pantalla completa en la proyección con sonido; el audio suena en la PC |
| Presentación automática | Botón **Auto** (o tecla `M`): avanza cada N segundos, con o sin repetición. En Biblia: **Automático** para lectura continua |
| Barra de favoritos | ★ en canciones, presentaciones, versículos y elementos de la lista → barra de acceso rápido en Inicio |
| Monitor de escenario con su propia configuración | Acordes (`Hay li[D]bertad`), comentarios para músicos (`// sólo piano`), notas de la canción, tono y BPM, siguiente diapositiva, contador, reloj, mayúsculas, tamaño, fondo claro, **¡Llamar la atención!** |
| Letras en varios idiomas | Debajo de una línea `==` va la traducción: se proyecta debajo de la letra |
| Duplicar y reordenar estrofas sin editar la letra | Editor de **arreglo**: clic para agregar secciones, arrastrar para mover |
| Edición en tiempo real | Botón ✎ en "En vivo": corrige la diapositiva que está al aire y se guarda en la canción |
| Cuenta regresiva y reloj | Cuenta regresiva **a pantalla completa** (antes del culto), en la esquina o sólo en el escenario; reloj en la proyección |
| Mensajes personalizados / alertas | Plantillas con campos (`Auto mal estacionado, placas {placas}`), barra, marquesina o pantalla completa |
| Pie de diapositiva | Título y artista en la primera diapositiva, copyright/CCLI y contador `2/5` |
| Guardar presentación | **Guardar como imágenes** PNG/JPG en 720p, 1080p o 4K |
| Importar desde PowerPoint | Presentaciones → **PowerPoint**: texto de cada diapositiva + imagen de fondo |
| Cultos, eventos, miembros y escala | **Equipo y agenda**: miembros con funciones, cultos fijos (las fechas se calculan solas), eventos, escala por fecha y lista del servicio de cada culto |
| Reportes | **Reportes**: canciones más proyectadas (por período, día de la semana y grupo), canciones programadas, escala de miembros; exportar CSV |
| Títulos en la lista | Separadores ("Alabanza", "Ofrenda", "Palabra") dentro de la lista del servicio |
| Transmisión en vivo | Ventana **Transmisión**: letra en tercio inferior sobre croma para OBS |
| Control desde el celular | Además: Auto, reproducir/pausar, ¡Atención! y reloj |
| Sorteo | Herramientas → **Sorteo** y mostrar al ganador en pantalla |
| — | **Animar fondo** (gratis, sin internet): zoom/paneo lento, partículas, rayos de luz, bokeh, cambio de color y oscurecer; crea un video MP4 en bucle perfecto desde cualquier imagen o fondo de IA |
| Búsqueda rápida de versículos | **Sugerencias mientras escribís** en la Biblia (Inicio y vista Biblia): libros, capítulos, versículos con vista previa y búsqueda por palabras; Enter funciona igual que siempre |

<p align="center"><img src="docs/capturas/21-escenario-acordes.png" width="48%"> <img src="docs/capturas/22-proyeccion-pie-traduccion.png" width="48%"></p>

## Atajos de teclado

`→` / `Espacio` siguiente · `←` anterior · `1`–`9` ir a diapositiva · `B` negro · `L` logo · `C` sin texto · `A` aviso · `T` temporizador · `M` presentación automática · `P` reproducir/pausar · `Esc` limpiar · `Enter` enviar vista previa · `F5` abrir proyección · `Ctrl+F` buscar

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
