# Historial de versiones

Todas las versiones publicadas de AniNova. La app Android carga la web
publicada, así que muchas mejoras llegan sin reinstalar. Solo hace falta un APK
nuevo cuando cambia la parte nativa (bloqueador, pantalla completa, barra de
estado…).

Descargas: [Releases](https://github.com/CR8A-create/anime-viewer/releases)

---

## Sin publicar (llega a la app sin reinstalar)

### Añadido
- **Política de privacidad, condiciones de uso y aviso legal** en
  `privacidad.html`, enlazada desde la portada y desde la cuenta.
- **Eliminar cuenta** (Cuenta → Ajustes): borra el usuario, las listas y los
  comentarios en el servidor y los datos guardados en el dispositivo.
- Al registrarse hay que **aceptar la política de privacidad**. La **edad
  mínima es de 14 años**, la que exige la ley española para dar el
  consentimiento propio.

---

## [3.3] · 17 de diciembre de 2026

Primera versión pública de la serie 3. Reúne todo lo hecho desde la 2.0
(versiones internas 3.0, 3.1, 3.2 y 3.3).

### Añadido
- **Manga, manhwa y manhua**: sección nueva con lector propio, directorio con
  filtros por tipo y género, carrusel de novedades, búsqueda en varias fuentes y
  progreso de lectura. Si una fuente no tiene capítulos, se rescatan de otra.
- **Novelas ligeras**: sección nueva con lector de texto, tamaño de letra
  ajustable, directorio con filtros por estado y orden, y progreso de lectura.
- **Cuentas de usuario** sin email (usuario, contraseña y edad): favoritos,
  historial y listas personalizadas **sincronizados entre dispositivos**, y
  cambio de contraseña.
- **Estados por serie**: Viendo, Pendiente, Terminado y Abandonado, con la
  pestaña "Mis series" en la cuenta.
- **"Nuevo en tus series"**: aviso de episodios recién salidos de lo que sigues.
- **Saltar opening/ending** con los tiempos exactos de cada episodio y
  **siguiente episodio automático** con cuenta atrás de 5 s (se puede desactivar).
- **Marcador**: recuerda el minuto exacto en el que dejaste cada episodio.
- **Reproductores renovados**: "Probar otro servidor", recargar, modo cine,
  pantalla completa y atajos de teclado.
- **Escudo antianuncios** en la app: bloquea pop-ups, redirecciones y capas
  trampa dentro de los reproductores. La lista de bloqueo se actualiza sola.
- **Comentarios** firmados con tu usuario (puedes borrar los tuyos).
- **Diseño móvil**: barra inferior de pestañas, carruseles deslizables y
  rejillas a 3 columnas.

### Cambiado
- **Cine y TV deja la fase beta**: abre en **español/latino por defecto** (con
  opción de idioma original), las series muestran temporadas y episodios, y se
  retiraron los servidores caídos.
- **Anime**: los servidores de todas las fuentes se juntan en cada episodio y se
  descartan los que se quedan en negro. One Piece vuelve a tener todos sus
  episodios.
- Se recuerda tu servidor favorito y el idioma elegido.

### Corregido
- En Android 15 o superior, la cabecera ya no queda debajo de la hora y la batería.
- Pulsar varias veces "Siguiente" ya no salta varios episodios a la vez.
- El menú de arriba ya no repite las secciones de la barra inferior.
- El directorio de anime volvía vacío cuando caía la fuente principal.
- Desbordes del reproductor y de los buscadores en pantallas pequeñas.

---

## [2.0] · 8 de diciembre de 2025

### Añadido
- **Películas y series (fase beta)**: carrusel en la portada, populares y
  servidores en idioma original.
- Paleta de colores propia para la sección de películas.
- Más bloqueos de anuncios en los servidores.
- Botones "Episodio siguiente" y "Episodio anterior", e indicador del episodio
  por el que vas.
- Descripciones en español.

### Corregido
- Fallo de carga al iniciar la app.
- Botones que no respondían y enlaces que llevaban al sitio equivocado.
- El botón "Atrás" cerraba la app.

---

## [1.0] · 24 de noviembre de 2025

- Primera versión pública.
- Catálogo de animes en emisión y directorio completo.
- Reproductor de vídeo integrado.
- Diseño adaptado al móvil.

[3.3]: https://github.com/CR8A-create/anime-viewer/releases/tag/v3.3.0
[2.0]: https://github.com/CR8A-create/anime-viewer/releases/tag/v2.0%2C0
[1.0]: https://github.com/CR8A-create/anime-viewer/releases/tag/v1.0.0
