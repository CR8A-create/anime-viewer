// ============================================================
// PLAYER KIT — capa común de los reproductores (anime y cine/TV)
// ------------------------------------------------------------
// Los vídeos son iframes de otras webs, así que no podemos tocar
// su reproductor por dentro. Lo que sí hacemos desde fuera:
//   - Pantalla de carga mientras el servidor responde, y aviso
//     con "Probar otro servidor" si tarda demasiado.
//   - Barra de herramientas: recargar, otro servidor, modo cine
//     y pantalla completa (también gira a apaisado en el móvil).
//   - Atajos de teclado (cuando el foco no está en el vídeo):
//       N / P  siguiente / anterior episodio
//       S      siguiente servidor      R  recargar
//       T      modo cine               F  pantalla completa
//
// Uso:
//   PlayerKit.attach({ wrapper, iframe, serverList, onPrev, onNext })
//   PlayerKit.load(url, nombreServidor)
// ============================================================
(function () {
    const SLOW_MS = 12000;
    let opts = null;
    let overlay, textEl, slowEl, toastEl;
    let slowTimer = null, hideTimer = null, toastTimer = null;
    let currentUrl = '';

    const $ = (sel, root = document) => (typeof sel === 'string' ? root.querySelector(sel) : sel);

    function buildOverlay(wrapper) {
        overlay = document.createElement('div');
        overlay.className = 'pk-loading';
        overlay.hidden = true;
        overlay.innerHTML = `
            <div class="pk-spinner" aria-hidden="true"></div>
            <p class="pk-loading-text"></p>
            <div class="pk-slow" hidden>
                <span>Este servidor está tardando.</span>
                <button type="button" class="pk-slow-btn"><i class="fas fa-shuffle"></i> Probar otro</button>
            </div>`;
        textEl = overlay.querySelector('.pk-loading-text');
        slowEl = overlay.querySelector('.pk-slow');
        overlay.querySelector('.pk-slow-btn').addEventListener('click', () => nextServer());
        wrapper.appendChild(overlay);

        toastEl = document.createElement('div');
        toastEl.className = 'pk-toast';
        toastEl.setAttribute('role', 'status');
        wrapper.appendChild(toastEl);
    }

    function showLoading(name) {
        if (!overlay) return;
        clearTimeout(slowTimer);
        clearTimeout(hideTimer);
        textEl.textContent = name ? `Conectando con ${name}…` : 'Cargando reproductor…';
        slowEl.hidden = true;
        overlay.hidden = false;
        overlay.classList.remove('pk-fade');
        slowTimer = setTimeout(() => { slowEl.hidden = false; }, SLOW_MS);
    }

    function hideLoading() {
        if (!overlay) return;
        clearTimeout(slowTimer);
        overlay.classList.add('pk-fade');
        hideTimer = setTimeout(() => { overlay.hidden = true; overlay.classList.remove('pk-fade'); }, 250);
    }

    function toast(msg) {
        if (!toastEl) return;
        toastEl.textContent = msg;
        toastEl.classList.add('show');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => toastEl.classList.remove('show'), 1800);
    }

    /** Carga una URL en el iframe con pantalla de carga. */
    function load(url, name) {
        if (!opts) return;
        const iframe = opts.iframe;
        currentUrl = url;
        showLoading(name);
        iframe.style.display = 'block';
        // Misma URL: forzar recarga (si no, el navegador no hace nada)
        if (iframe.src === url) iframe.src = 'about:blank';
        requestAnimationFrame(() => { iframe.src = url; });
    }

    function reload() {
        if (!opts || !currentUrl) return;
        const active = activeServerBtn();
        load(currentUrl, active ? active.dataset.name || active.textContent.trim() : '');
        toast('Recargando reproductor');
    }

    function serverButtons() {
        const list = opts && $(opts.serverList);
        return list ? [...list.querySelectorAll('.server-btn:not([disabled])')] : [];
    }
    function activeServerBtn() {
        return serverButtons().find(b => b.classList.contains('active')) || null;
    }

    /** Pasa al siguiente servidor de la lista (vuelve al primero al final). */
    function nextServer() {
        const btns = serverButtons();
        if (btns.length < 2) { toast('No hay más servidores'); return; }
        const i = btns.findIndex(b => b.classList.contains('active'));
        const next = btns[(i + 1) % btns.length];
        next.click();
        next.scrollIntoView({ block: 'nearest', inline: 'center' });
        toast(`Servidor ${btns.indexOf(next) + 1}/${btns.length} · ${next.dataset.name || next.textContent.trim()}`);
    }

    function isTheater() { return document.body.classList.contains('pk-theater'); }
    function setTheater(on) {
        document.body.classList.toggle('pk-theater', on);
        try { localStorage.setItem('anv_theater', on ? '1' : '0'); } catch { }
        document.querySelectorAll('[data-pk="theater"]').forEach(b => {
            b.classList.toggle('on', on);
            b.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        if (on && opts) opts.wrapper.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }

    function fullscreenEl() { return document.fullscreenElement || document.webkitFullscreenElement || null; }
    async function toggleFullscreen() {
        if (!opts) return;
        if (fullscreenEl()) {
            (document.exitFullscreen || document.webkitExitFullscreen).call(document);
            return;
        }
        const el = opts.wrapper;
        const req = el.requestFullscreen || el.webkitRequestFullscreen;
        if (!req) { toast('Usa el botón de pantalla completa del reproductor'); return; }
        try {
            await req.call(el);
            // En el móvil, girar a apaisado si el sistema lo permite
            if (screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape').catch(() => { });
        } catch { toast('Usa el botón de pantalla completa del reproductor'); }
    }
    function syncFullscreenIcon() {
        const fs = !!fullscreenEl();
        document.querySelectorAll('[data-pk="fullscreen"] i').forEach(i => {
            i.className = 'fas ' + (fs ? 'fa-compress' : 'fa-expand');
        });
    }

    function onKey(e) {
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        const t = e.target;
        if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
        const k = e.key.toLowerCase();
        const actions = {
            n: () => opts.onNext && opts.onNext(),
            p: () => opts.onPrev && opts.onPrev(),
            s: nextServer,
            r: reload,
            t: () => setTheater(!isTheater()),
            f: toggleFullscreen,
        };
        if (actions[k]) { e.preventDefault(); actions[k](); }
    }

    function attach(o) {
        opts = {
            wrapper: $(o.wrapper),
            iframe: $(o.iframe),
            serverList: o.serverList || '.server-list',
            onPrev: o.onPrev,
            onNext: o.onNext,
        };
        if (!opts.wrapper || !opts.iframe) return;
        buildOverlay(opts.wrapper);

        // El iframe avisa al terminar de cargar su página (aunque sea de otro dominio)
        opts.iframe.addEventListener('load', () => {
            if (opts.iframe.src && opts.iframe.src !== 'about:blank') hideLoading();
        });

        document.querySelectorAll('[data-pk]').forEach(btn => {
            const map = { reload, 'next-server': nextServer, theater: () => setTheater(!isTheater()), fullscreen: toggleFullscreen };
            const fn = map[btn.dataset.pk];
            if (fn) btn.addEventListener('click', fn);
        });

        let saved = '0';
        try { saved = localStorage.getItem('anv_theater') || '0'; } catch { }
        if (saved === '1' && matchMedia('(min-width: 961px)').matches) setTheater(true);

        document.addEventListener('keydown', onKey);
        document.addEventListener('fullscreenchange', syncFullscreenIcon);
        document.addEventListener('webkitfullscreenchange', syncFullscreenIcon);
    }

    window.PlayerKit = { attach, load, reload, nextServer, toast, setTheater, hideLoading, showLoading };
})();
