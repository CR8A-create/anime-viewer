/*
 * AniNova · escudo anti-anuncios para la app Android
 * ------------------------------------------------------------
 * La app (MainActivity.java) inyecta este script AL PRINCIPIO de cada
 * página y de cada iframe, también los reproductores de otros dominios
 * (Streamtape, VOE, Filemoon…), algo que la web por sí sola no puede
 * hacer. No toca la propia web de AniNova, solo los marcos de terceros.
 *
 * Qué hace:
 *  1. window.open() devuelve una ventana falsa: los pop-ups y
 *     pop-unders no se abren y el reproductor no se entera.
 *  2. Los enlaces que intentan sacarte a otra web desde el reproductor
 *     se cancelan.
 *  3. Quita las capas invisibles que cubren el vídeo para que el primer
 *     toque abra un anuncio (y deja pasar el toque al reproductor).
 *  4. Oculta huecos de anuncios conocidos.
 *  5. Envía a AniNova el minuto real del vídeo (marcador exacto,
 *     siguiente automático) y acepta la orden de saltar a un minuto;
 *     a pantalla completa dibuja los botones "Saltar opening" y
 *     "Siguiente" dentro del reproductor.
 *
 * Este es el archivo maestro: la app descarga la versión publicada en
 * https://aninova.netlify.app/adblock/shield.js y la usa a partir del
 * siguiente arranque, así que se puede mejorar sin recompilar el APK.
 * Debe ser JavaScript ES5 sencillo (corre en WebViews antiguos) y no
 * debe lanzar errores nunca.
 */
(function () {
    'use strict';
    try {
        var APP_HOST = '__APP_HOST__';
        var host = String(location.hostname || '').toLowerCase();
        // La propia app (o su servidor local de desarrollo): no se toca
        if (!host || host === APP_HOST || host === 'localhost' || host === '127.0.0.1') return;
        if (window.__anvShield) return;
        window.__anvShield = true;

        var isTop = window === window.top;

        // ---------- 1. Sin ventanas emergentes ----------
        var noop = function () { };
        var fakeWindow = function () {
            var w = {
                closed: false, opener: window, name: '', length: 0,
                close: function () { this.closed = true; }, focus: noop, blur: noop, postMessage: noop,
                moveTo: noop, resizeTo: noop, print: noop, stop: noop,
                addEventListener: noop, removeEventListener: noop,
                document: { write: noop, writeln: noop, open: noop, close: noop, body: null },
                location: { href: 'about:blank', assign: noop, replace: noop, reload: noop }
            };
            w.window = w; w.self = w; w.top = w; w.parent = w; w.frames = w;
            return w;
        };
        var fakeOpen = function () { return fakeWindow(); };
        try {
            Object.defineProperty(window, 'open', { value: fakeOpen, writable: false, configurable: false });
        } catch (e) { try { window.open = fakeOpen; } catch (e2) { } }

        // ---------- 2. Enlaces que sacan del reproductor ----------
        var otherSite = function (href) {
            try {
                var u = new URL(href, location.href);
                if (u.protocol !== 'http:' && u.protocol !== 'https:') return u.protocol !== 'blob:' && u.protocol !== 'data:' && u.protocol !== 'about:' && u.protocol !== 'javascript:';
                return u.hostname.toLowerCase() !== host;
            } catch (e) { return false; }
        };
        var viewportArea = function () {
            return Math.max(1, (window.innerWidth || 1) * (window.innerHeight || 1));
        };
        var coverage = function (el) {
            try {
                var r = el.getBoundingClientRect();
                var w = Math.max(0, Math.min(r.right, window.innerWidth) - Math.max(r.left, 0));
                var h = Math.max(0, Math.min(r.bottom, window.innerHeight) - Math.max(r.top, 0));
                return (w * h) / viewportArea();
            } catch (e) { return 0; }
        };
        var hasMedia = function (el) {
            try { return !!el.querySelector('video,iframe,canvas,object,embed,audio'); } catch (e) { return true; }
        };

        document.addEventListener('click', function (e) {
            var t = e.target;
            var a = t && t.closest ? t.closest('a[href]') : null;
            if (!a) return;
            var href = a.getAttribute('href') || '';
            if (!href || href.charAt(0) === '#' || /^javascript:/i.test(href)) return;
            if (!otherSite(a.href)) return;
            var target = (a.getAttribute('target') || '').toLowerCase();
            // Dentro de un reproductor (iframe) ningún enlace a otra web es
            // legítimo; en una página suelta, solo los que abren otra ventana.
            if (!isTop || target === '_blank' || target === '_top' || target === '_parent' || target === '_new') {
                e.preventDefault();
                e.stopPropagation();
                if (e.stopImmediatePropagation) e.stopImmediatePropagation();
                if (coverage(a) > 0.25 && !hasMedia(a)) removeEl(a);
            }
        }, true);

        // Los enlaces fabricados por script y "pulsados" con .click()
        try {
            var origClick = HTMLAnchorElement.prototype.click;
            HTMLAnchorElement.prototype.click = function () {
                if (this.href && otherSite(this.href) && !this.isConnected) return;
                if (this.href && otherSite(this.href) && /_blank|_top|_new/i.test(this.target || '')) return;
                return origClick.apply(this, arguments);
            };
        } catch (e) { }

        // Formularios que envían a otra web en una ventana nueva (otro truco de pop-under)
        document.addEventListener('submit', function (e) {
            var f = e.target;
            if (f && f.action && otherSite(f.action) && /_blank|_top|_new/i.test(f.target || '')) {
                e.preventDefault();
                e.stopPropagation();
            }
        }, true);

        // ---------- 3. Capas invisibles sobre el vídeo ----------
        var removed = 0;
        function removeEl(el) {
            try {
                if (el && el.parentNode) { el.parentNode.removeChild(el); removed++; }
            } catch (e) { }
        }
        function zIndexOf(cs) {
            var z = parseInt(cs.zIndex, 10);
            return isNaN(z) ? 0 : z;
        }
        function looksLikeTrap(el) {
            if (!el || el.nodeType !== 1) return false;
            var tag = el.tagName;
            if (tag === 'VIDEO' || tag === 'IFRAME' || tag === 'SCRIPT' || tag === 'STYLE' || tag === 'LINK' || tag === 'META') return false;
            var cs;
            try { cs = window.getComputedStyle(el); } catch (e) { return false; }
            if (cs.position !== 'fixed' && cs.position !== 'absolute') return false;
            if (cs.display === 'none' || cs.visibility === 'hidden') return false;
            var cov = coverage(el);
            if (cov < 0.3) return false;
            if (hasMedia(el)) return false;
            // Enlace grande a otra web: trampa segura
            if (tag === 'A' && el.href && otherSite(el.href)) return true;
            // Capa colgada directamente de <body>/<html>, por encima de todo,
            // casi transparente y sin contenido: la típica del "primer toque"
            var parent = el.parentNode;
            var topLevel = parent === document.body || parent === document.documentElement;
            if (!topLevel || zIndexOf(cs) < 1000) return false;
            var transparent = parseFloat(cs.opacity) < 0.1 ||
                ((cs.backgroundColor === 'transparent' || /rgba\(.*,\s*0(\.0+)?\)$/.test(cs.backgroundColor)) &&
                    cs.backgroundImage === 'none' && !String(el.textContent || '').replace(/\s+/g, ''));
            return transparent;
        }
        function sweep() {
            if (!document.body) return;
            var kids = document.body.children;
            for (var i = kids.length - 1; i >= 0; i--) {
                if (looksLikeTrap(kids[i])) removeEl(kids[i]);
            }
            var anchors = document.querySelectorAll('a[target="_blank"], a[href^="http"]');
            for (var j = 0; j < anchors.length && j < 300; j++) {
                var a = anchors[j];
                if (a.tagName === 'A' && looksLikeTrap(a)) removeEl(a);
            }
        }
        var sweepTimer = null;
        function scheduleSweep() {
            if (sweepTimer) return;
            sweepTimer = setTimeout(function () { sweepTimer = null; sweep(); }, 120);
        }
        function startObserver() {
            try {
                new MutationObserver(scheduleSweep).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class'] });
            } catch (e) { }
            sweep();
            // Algunas capas aparecen al rato o tras el primer toque
            var n = 0;
            var iv = setInterval(function () { sweep(); if (++n > 40) clearInterval(iv); }, 1500);
            document.addEventListener('touchstart', scheduleSweep, true);
            document.addEventListener('mousedown', scheduleSweep, true);
        }
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startObserver);
        else startObserver();

        // ---------- 4. Huecos de anuncios conocidos ----------
        var css = [
            'ins.adsbygoogle', '.adsbygoogle', '[id^="google_ads"]', '[id^="div-gpt-ad"]',
            'iframe[id^="aswift"]', 'iframe[src*="doubleclick.net"]', 'iframe[src*="googlesyndication"]',
            '[id*="ScriptRoot"]', '.ad-banner', '#ad-banner', '.ads-banner', '.banner-ads',
            'div[data-ad-slot]', 'a[href*="/aff_c?"]', 'a[href*="/afu.php"]'
        ].join(',') + '{display:none!important;visibility:hidden!important}';
        var addStyle = function () {
            try {
                var s = document.createElement('style');
                s.textContent = css;
                (document.head || document.documentElement).appendChild(s);
            } catch (e) { }
        };
        if (document.documentElement) addStyle();
        else document.addEventListener('DOMContentLoaded', addStyle);

        // Evitar avisos de "desactiva tu bloqueador" basados en cebos (bait)
        try { window.canRunAds = true; window.isAdBlockActive = false; } catch (e) { }

        // ---------- 5. Puente del vídeo (marcador exacto) ----------
        // La web de AniNova no puede leer el vídeo de un reproductor ajeno.
        // Desde aquí sí: se envía a la página de arriba el minuto real y si
        // está en pausa, y se acepta la orden de saltar a un minuto.
        // Solo cuenta el vídeo largo (>2 min): los anuncios en vídeo no.
        var mainVideo = function () {
            var best = null, vids = document.getElementsByTagName('video');
            for (var i = 0; i < vids.length; i++) {
                var d = vids[i].duration;
                if (isFinite(d) && d > 120 && (!best || d > best.duration)) best = vids[i];
            }
            return best;
        };
        var lastPost = 0;
        var report = function (force) {
            var v = mainVideo();
            if (!v) return;
            var now = Date.now();
            if (!force && now - lastPost < 1000) return;
            lastPost = now;
            try {
                window.top.postMessage({ __anv: 'video', t: v.currentTime, d: v.duration, paused: !!(v.paused || v.ended), ended: !!v.ended }, '*');
            } catch (e) { }
        };
        var onMedia = function (e) {
            if (!e.target || e.target.tagName !== 'VIDEO') return;
            report(e.type !== 'timeupdate');
        };
        var evs = ['timeupdate', 'play', 'playing', 'pause', 'seeked', 'ended', 'loadedmetadata'];
        for (var k = 0; k < evs.length; k++) document.addEventListener(evs[k], onMedia, true);
        // Botones de AniNova (saltar opening / siguiente) DENTRO del
        // reproductor cuando está a pantalla completa: ahí no se ve nada
        // de la página de arriba. AniNova manda el estado ({__anv:'ui'}) y
        // los toques vuelven como {__anv:'action'}.
        var uiState = { skip: false, next: '' }, uiBox = null;
        var fsEl = function () { return document.fullscreenElement || document.webkitFullscreenElement || null; };
        var act = function (a) { return function (ev) { ev.preventDefault(); ev.stopPropagation(); try { window.top.postMessage({ __anv: 'action', a: a }, '*'); } catch (er) { } }; };
        var btnCss = 'all:initial;box-sizing:border-box;display:inline-flex;align-items:center;gap:8px;padding:10px 16px;border-radius:6px;' +
            'font:700 15px/1.2 system-ui,sans-serif;cursor:pointer;pointer-events:auto;';
        var renderUi = function () {
            var root = fsEl();
            var want = root && root.querySelector && (root.tagName === 'VIDEO' ? false : !!mainVideo()) && (uiState.skip || uiState.next);
            if (!want) { if (uiBox && uiBox.parentNode) uiBox.parentNode.removeChild(uiBox); return; }
            if (!uiBox) {
                uiBox = document.createElement('div');
                uiBox.setAttribute('data-anv-ui', '1');
                uiBox.style.cssText = 'all:initial;position:absolute;right:24px;bottom:84px;z-index:2147483647;display:flex;gap:10px;pointer-events:none;';
            }
            uiBox.innerHTML = '';
            if (uiState.skip) {
                var b = document.createElement('button');
                b.textContent = uiState.skip + ' \u23E9';
                b.style.cssText = btnCss + 'background:rgba(10,10,12,.8);color:#fff;border:1px solid rgba(255,255,255,.4);';
                b.addEventListener('click', act('skip'), true);
                uiBox.appendChild(b);
            }
            if (uiState.next) {
                var n = document.createElement('button');
                n.textContent = '\u25B6 ' + uiState.next;
                n.style.cssText = btnCss + 'background:#f47521;color:#0b0c10;border:0;';
                n.addEventListener('click', act('next'), true);
                var x = document.createElement('button');
                x.textContent = '\u2715';
                x.style.cssText = btnCss + 'background:rgba(10,10,12,.8);color:#fff;border:1px solid rgba(255,255,255,.3);padding:10px 13px;';
                x.addEventListener('click', act('cancel'), true);
                uiBox.appendChild(n); uiBox.appendChild(x);
            }
            if (uiBox.parentNode !== root) {
                try { if (window.getComputedStyle(root).position === 'static') root.style.position = 'relative'; } catch (er) { }
                root.appendChild(uiBox);
            }
        };
        document.addEventListener('fullscreenchange', renderUi);
        document.addEventListener('webkitfullscreenchange', renderUi);

        window.addEventListener('message', function (e) {
            var m = e.data;
            if (m && m.__anv === 'ui') {
                uiState = { skip: typeof m.skip === 'string' ? m.skip.slice(0, 40) : (m.skip ? 'Saltar opening' : ''), next: typeof m.next === 'string' ? m.next.slice(0, 40) : '' };
                renderUi();
                for (var j = 0; j < window.frames.length; j++) {
                    try { window.frames[j].postMessage(m, '*'); } catch (er) { }
                }
                return;
            }
            if (!m || m.__anv !== 'seek' || typeof m.t !== 'number' || !(m.t >= 0)) return;
            var v = mainVideo();
            if (v) { try { v.currentTime = Math.min(m.t, v.duration - 5); } catch (er) { } }
            // El vídeo puede estar en un marco más adentro: pasar la orden
            for (var i = 0; i < window.frames.length; i++) {
                try { window.frames[i].postMessage(m, '*'); } catch (er) { }
            }
        });
    } catch (err) { /* nunca romper la página */ }
})();
