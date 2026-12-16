# Anuncios: de dónde salen y cómo quitarlos

AniNova no pone ningún anuncio. Los anuncios vienen de los **reproductores de
terceros** (los iframes de Streamtape, VOE, Filemoon, Embed69…): pop-ups al
tocar el vídeo, pestañas nuevas, redirecciones a casas de apuestas, etc. Como
el reproductor vive dentro de un iframe de otro dominio, la web no puede
"limpiarlo" por dentro. Hay que bloquearlo desde fuera.

## 1. En la app de Android (AniNova.apk) — ya incluido

La app lleva su propio bloqueador
(`android/app/src/main/java/com/aninova/app/MainActivity.java`), en cuatro capas:

| Capa | Qué hace | Cómo |
| --- | --- | --- |
| Red | Bloquea las peticiones a redes de anuncios, también dentro de los reproductores | Lista de dominios (bloquea dominio + subdominios). Maestra: `public/adblock/hosts.txt` |
| Escudo (desde la 3.1) | Dentro de **cada reproductor**: `window.open` devuelve una ventana falsa (sin pop-ups ni pop-unders), se cancelan los enlaces que sacan del reproductor y se quitan las capas invisibles del "primer toque abre un anuncio" | `public/adblock/shield.js`, inyectado al principio de cada iframe con `WebViewCompat.addDocumentStartJavaScript` |
| Navegación | Toda navegación de la página principal fuera de AniNova se cancela (solo se abren en el navegador ZonaTMO, TMDB y GitHub); se ignoran `intent://`, `market://`… | `shouldOverrideUrlLoading` |
| Pantalla completa | El botón de pantalla completa gira a apaisado y oculta las barras; "Atrás" sale | `onShowCustomView` |

**Se actualiza sola.** Al arrancar, la app descarga de la web publicada
`/adblock/hosts.txt` y `/adblock/shield.js` (como mucho cada 6 horas). La
lista nueva se aplica en el momento; el escudo nuevo, en el siguiente
arranque. Así que para bloquear un dominio nuevo o mejorar el escudo basta
con editar esos archivos y publicar la web: **no hay que recompilar**.

Hay que recompilar solo si cambias el código nativo:

```bash
npm run app:build
```

El APK queda en `android/app/build/outputs/apk/debug/app-debug.apk`. Pásalo al
móvil e instálalo encima del anterior. `app:build` copia los archivos de
`public/adblock/` dentro del APK como versión de partida.

La app carga la web publicada (`https://aninova.netlify.app`, ver
`capacitor.config.json` → `server.url`), así que los cambios de la web llegan
solos.

### Si aún se cuela algún anuncio en la app

1. Fíjate en el dominio al que intenta llevarte (o conecta el móvil por USB y
   mira `chrome://inspect` → pestaña Network).
2. Añádelo en una línea nueva de `public/adblock/hosts.txt` y publica la web.
3. Cierra y abre la app (la lista se renueva cada 6 horas; para forzarlo,
   borra los datos de la app).

No añadas dominios de reproductores (streamtape, voe, filemoon, mp4upload…):
se quedarían sin vídeo. Si un servidor concreto es insufrible, pulsa
**Otro servidor** (o la tecla `S`).

### El siguiente paso (no hecho): reproducir sin el reproductor de terceros

La única forma de quitar el 100 % de los anuncios es no cargar el reproductor
del servidor: sacar el enlace directo del vídeo (`.m3u8`/`.mp4`) y
reproducirlo en nuestro propio reproductor (ya existe ArtPlayer + hls.js en
`movies/ver.html`). Es lo que hacen las apps "sin anuncios". Inconvenientes:
cada servidor esconde el enlace a su manera y lo cambia a menudo (hay que
mantener un extractor por servidor), muchos enlaces van atados a la IP que
los pidió (habría que extraerlos desde el propio móvil, como ya se hace con
JKAnime en `native-sources.js`) y algunos exigen cabeceras (`Referer`) que el
navegador no deja poner. Viable para 2–3 servidores concretos; no para todos.

### Extra de la app: JKAnime (Desu) y manga que la web no puede cargar

JKAnime y Manga Oni rechazan (403) a nuestro servidor, pero no a un móvil.
Dentro de la app esas páginas se piden desde el propio teléfono
(`public/assets/js/native-sources.js`, HTTP nativo de Capacitor), así que en
la app aparecen los servidores de JKAnime —**Desu** primero, que recuerda el
minuto por sí solo— y los capítulos de mangas como Solo Leveling. En el
navegador normal eso no es posible. Vale con el APK 3.0; no hay que recompilar.

### Si aún se cuela algún anuncio en la app

1. Fíjate en el dominio al que intenta llevarte (o conéctalo por USB y mira
   `chrome://inspect` → pestaña Network).
2. Añádelo en una línea nueva de `adblock_hosts.txt`.
3. `npm run app:build` e instala el APK.

No añadas dominios de reproductores (streamtape, voe, filemoon, mp4upload…):
se quedarían sin vídeo. Si un servidor concreto es insufrible, cambia a otro
con los botones de servidor.

## 2. En el navegador del móvil (sin la app)

Lo más eficaz, de más a menos:

1. **DNS privado de AdGuard (Android 9+, 1 minuto, afecta a todo el móvil)**
   Ajustes → Redes e Internet → DNS privado → "Nombre de host del proveedor"
   → `dns.adguard-dns.com`. Bloquea la mayoría de redes de anuncios en todas
   las apps y navegadores. Para quitarlo, vuelve a "Automático".
2. **Brave** (Android/iOS): bloquea anuncios y pop-ups de serie.
3. **Firefox para Android + uBlock Origin**: el bloqueo más fino (también
   elimina los huecos de los anuncios).
4. **iPhone/iPad**: Safari + un bloqueador de contenido (AdGuard para iOS), o
   Brave. También vale el DNS de AdGuard instalando su perfil desde
   adguard-dns.io.

El DNS privado (opción 1) también refuerza la app: lo que no esté en la lista
de la app lo para el DNS.

## 3. En el ordenador

uBlock Origin (Firefox) o uBlock Origin Lite (Chrome), o Brave.

## Lo que NO se hace (y por qué)

- **`sandbox` en los iframes**: se probó y se revirtió; varios reproductores
  detectan el sandbox y se niegan a cargar el vídeo.
- **Reordenar servidores por "limpieza"**: se probó y se revirtió; solo movía
  el problema.

El bloqueo va en el contenedor (app o navegador), no en la web.
