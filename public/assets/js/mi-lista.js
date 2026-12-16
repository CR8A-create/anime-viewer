// ============================================================
// MI LISTA — favoritos, episodios vistos e historial
// ------------------------------------------------------------
// Se guarda en localStorage y, con sesión iniciada, se sincroniza
// con tu cuenta: el servidor FUSIONA lo de cada dispositivo
// (reglas en sync-merge.js), así móvil y ordenador ven lo mismo.
//
// API global: window.MiLista
//   toggleFav(item) / isFav(key) / getFavs()
//   markWatched(animeKey, ep) / isWatched(animeKey, ep) / watchedCount(animeKey)
//   pushHistory(entry) / getHistory()
// ============================================================
(function () {
    const K_FAVS = 'anv_favs';
    const K_WATCHED = 'anv_watched';
    const K_HISTORY = 'anv_history';
    const HISTORY_MAX = 30;

    function load(key, fallback) {
        try { return JSON.parse(localStorage.getItem(key)) || fallback; } catch { return fallback; }
    }
    function save(key, val) {
        try { localStorage.setItem(key, JSON.stringify(val)); } catch { /* lleno */ }
        queueSync();
    }

    // ---- CUENTA: aviso cuando algo requiere iniciar sesión ----
    function logged() { return !!(window.Auth && window.Auth.user()); }
    function authToast() {
        let t = document.getElementById('anvAuthToast');
        if (t) { t.remove(); }
        t = document.createElement('div');
        t.id = 'anvAuthToast';
        t.style.cssText = 'position:fixed;bottom:24px;left:50%;transform:translateX(-50%);background:#1c1d24;color:#eee;border:1px solid #3a3b45;border-radius:10px;padding:12px 18px;z-index:9999;font-size:.9rem;box-shadow:0 8px 30px rgba(0,0,0,.5);display:flex;gap:12px;align-items:center';
        const base = location.pathname.includes('/anime/') || location.pathname.includes('/movies/') || location.pathname.includes('/manga/') || location.pathname.includes('/novelas/') ? '../' : '';
        t.innerHTML = `<span>Crea un perfil para guardar favoritos e historial</span>
            <a href="${base}cuenta.html" style="color:#f47521;font-weight:700;text-decoration:none;white-space:nowrap">Crear cuenta →</a>`;
        document.body.appendChild(t);
        setTimeout(() => { t.remove(); }, 6000);
    }

    // ---- SINCRONIZACIÓN CON LA NUBE (si hay sesión) ----
    // Cada dispositivo sube lo suyo y el SERVIDOR lo fusiona con lo de los
    // demás (sync-merge.js, mismas reglas aquí y allí): ya no gana "el
    // último que guarda", así que móvil y ordenador ven el mismo historial.
    const SYNC_KEYS = (window.SyncMerge && SyncMerge.KEYS) ||
        ['anv_favs', 'anv_watched', 'anv_history', 'anv_manga_prog', 'anv_manga_read', 'anv_lists', 'anv_lists_at', 'anv_marks', 'anv_del', 'anv_status'];
    const ARRAY_KEYS = ['anv_favs', 'anv_history', 'anv_lists'];
    function fullState() {
        const out = {};
        SYNC_KEYS.forEach(k => { out[k] = load(k, ARRAY_KEYS.includes(k) ? [] : (k === 'anv_lists_at' ? 0 : {})); });
        return out;
    }
    function applyState(state) {
        if (!state) return;
        SYNC_KEYS.forEach(k => {
            if (state[k] !== undefined) {
                try { localStorage.setItem(k, JSON.stringify(state[k])); } catch { }
            }
        });
    }
    let syncTimer = null, syncing = null, syncAgain = false;
    function queueSync() {
        if (!logged()) return;
        clearTimeout(syncTimer);
        syncTimer = setTimeout(sync, 1200);
    }
    /** Sube lo local, recibe la versión fusionada de todos tus dispositivos
     *  y la guarda aquí. Avisa con el evento "milista:synced". */
    function sync() {
        if (!logged()) return Promise.resolve(false);
        clearTimeout(syncTimer); syncTimer = null;
        if (syncing) { syncAgain = true; return syncing; }
        syncing = (async () => {
            const merged = await window.Auth.syncPush(fullState());
            if (merged) {
                // Lo que se haya guardado mientras viajaba la petición se
                // conserva: se vuelve a fusionar con lo local de ahora.
                applyState(window.SyncMerge ? SyncMerge.merge(merged, fullState()) : merged);
                document.dispatchEvent(new CustomEvent('milista:synced'));
            }
            return !!merged;
        })().finally(() => {
            syncing = null;
            if (syncAgain) { syncAgain = false; queueSync(); }
        });
        return syncing;
    }
    // Si quedaba algo por subir al salir de la página, mandarlo ya
    const flushNow = () => { if (syncTimer) sync(); };
    window.addEventListener('pagehide', flushNow);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushNow(); });
    /** (compatibilidad) Al iniciar sesión: fusionar este dispositivo con la nube. */
    function mergeWithCloud() { return sync(); }

    // Clave estable a partir de un título ("One Piece" -> "one-piece")
    function keyOf(title) {
        return String(title || '').toLowerCase()
            .normalize('NFD').replace(/[̀-ͯ]/g, '')
            .replace(/[^a-z0-9\s-]/g, '').trim()
            .replace(/\s+/g, '-').replace(/-+/g, '-');
    }

    // ---- FAVORITOS ----
    // item: { key, title, image, url }
    function getFavs() { return load(K_FAVS, []); }
    function isFav(key) { return getFavs().some(f => f.key === key); }
    function toggleFav(item) {
        // Favoritos requieren perfil (se guardan en tu cuenta)
        if (!logged()) { authToast(); return false; }
        let favs = getFavs();
        if (favs.some(f => f.key === item.key)) {
            favs = favs.filter(f => f.key !== item.key);
            // Recordar el borrado para que otro dispositivo no lo resucite
            const del = load('anv_del', {});
            del['fav:' + item.key] = Date.now();
            try { localStorage.setItem('anv_del', JSON.stringify(del)); } catch { }
        } else {
            favs.unshift({ ...item, addedAt: Date.now() });
        }
        save(K_FAVS, favs);
        return isFav(item.key);
    }

    // ---- VISTOS ----
    function _watched() { return load(K_WATCHED, {}); }
    function markWatched(animeKey, ep) {
        const w = _watched();
        if (!w[animeKey]) w[animeKey] = {};
        w[animeKey][ep] = Date.now();
        save(K_WATCHED, w);
    }
    function isWatched(animeKey, ep) {
        const w = _watched();
        return !!(w[animeKey] && w[animeKey][ep]);
    }
    function watchedCount(animeKey) {
        const w = _watched();
        return w[animeKey] ? Object.keys(w[animeKey]).length : 0;
    }

    // ---- HISTORIAL (continuar viendo) ----
    // entry: { key, title, image, label, url }
    function pushHistory(entry) {
        // El historial vive en la cuenta: sin sesión no se guarda (silencioso)
        if (!logged()) return;
        let h = load(K_HISTORY, []);
        h = h.filter(e => e.key !== entry.key); // una entrada por título
        h.unshift({ ...entry, at: Date.now() });
        save(K_HISTORY, h.slice(0, HISTORY_MAX));
    }
    function getHistory() { return load(K_HISTORY, []); }

    // ---- MARCADORES (minuto en el que dejaste un episodio) ----
    // { "<animeKey>|<ep>": { t: segundos, at: timestamp } }
    const K_MARKS = 'anv_marks';
    const MARKS_MAX = 300;
    function setMark(animeKey, ep, seconds) {
        const marks = load(K_MARKS, {});
        const id = `${animeKey}|${ep}`;
        // "Olvidar" se guarda como 0 con fecha (borrarlo sin más haría que
        // la copia de otro dispositivo lo resucitara al fusionar)
        marks[id] = { t: seconds == null || seconds < 1 ? 0 : Math.round(seconds), at: Date.now() };
        const ids = Object.keys(marks);
        if (ids.length > MARKS_MAX) {
            ids.sort((a, b) => (marks[a].at || 0) - (marks[b].at || 0))
                .slice(0, ids.length - MARKS_MAX).forEach(k => delete marks[k]);
        }
        // Se guarda cada pocos segundos: escribir sin disparar una subida
        // a la nube en cada tic (flushMarks la lanza al salir/pausar).
        try { localStorage.setItem(K_MARKS, JSON.stringify(marks)); } catch { /* lleno */ }
    }
    function getMark(animeKey, ep) {
        const m = load(K_MARKS, {})[`${animeKey}|${ep}`];
        return m ? m.t : 0;
    }
    function flushMarks() { queueSync(); }

    // ---- ESTADOS DE TUS SERIES (Viendo / Pendiente / Terminado / Abandonado) ----
    // { "<key>": { s, title, image, url, at } } · s = '' es "quitado"
    // (se guarda con fecha para que otro dispositivo no lo resucite).
    const K_STATUS = 'anv_status';
    const STATUSES = {
        viendo: { label: 'Viendo', icon: 'fa-play' },
        pendiente: { label: 'Pendiente', icon: 'fa-clock' },
        terminado: { label: 'Terminado', icon: 'fa-check' },
        abandonado: { label: 'Abandonado', icon: 'fa-ban' },
    };
    function getStatus(key) { const e = load(K_STATUS, {})[key]; return e && STATUSES[e.s] ? e.s : ''; }
    function setStatus(item, s) {
        if (!item || !item.key) return;
        const all = load(K_STATUS, {});
        const prev = all[item.key] || {};
        all[item.key] = {
            s: STATUSES[s] ? s : '',
            title: item.title || prev.title || '', image: item.image || prev.image || '',
            url: item.url || prev.url || '', at: Date.now(),
        };
        save(K_STATUS, all);
    }
    /** Lista de series con estado, la más reciente primero. */
    function getStatuses(s) {
        const all = load(K_STATUS, {});
        return Object.keys(all).map(key => ({ key, ...all[key] }))
            .filter(e => STATUSES[e.s] && (!s || e.s === s))
            .sort((x, y) => (y.at || 0) - (x.at || 0));
    }

    // ---- PROGRESO DE MANGA ----
    const K_MANGA_PROG = 'anv_manga_prog';   // { mangaKey: ultimoCapLeido }
    const K_MANGA_READ = 'anv_manga_read';   // { mangaKey: { cap: ts } }
    function setMangaProgress(key, chapter) { const p = load(K_MANGA_PROG, {}); p[key] = chapter; save(K_MANGA_PROG, p); }
    function getMangaProgress(key) { return load(K_MANGA_PROG, {})[key] || null; }
    function markChapterRead(key, chapter) {
        const r = load(K_MANGA_READ, {});
        if (!r[key]) r[key] = {};
        r[key][chapter] = Date.now();
        save(K_MANGA_READ, r);
    }
    function getReadChapters(key) { return load(K_MANGA_READ, {})[key] || {}; }

    window.MiLista = {
        keyOf, getFavs, isFav, toggleFav, markWatched, isWatched, watchedCount, pushHistory, getHistory,
        setMangaProgress, getMangaProgress, markChapterRead, getReadChapters,
        setMark, getMark, flushMarks,
        STATUSES, getStatus, setStatus, getStatuses,
        mergeWithCloud, sync, fullState, applyState,
    };

    // Al abrir cualquier página con sesión: fusionar con la nube
    // (así el historial/favoritos siguen al usuario entre dispositivos).
    document.addEventListener('DOMContentLoaded', () => { if (logged()) sync(); });

    // ---- SECCIÓN "CONTINUAR VIENDO" EN EL INICIO DE ANIME ----
    // Se inyecta sola si estamos en el index de anime y hay historial.
    // Se vuelve a pintar cuando llegan los datos de tus otros dispositivos.
    function renderHomeSections() {
        if (document.body.dataset.page !== 'home') return;
        document.querySelectorAll('.milista-injected').forEach(el => el.remove());
        const recentSection = document.getElementById('recentGrid') && document.getElementById('recentGrid').closest('section');
        if (!recentSection) return;

        const history = getHistory().filter(e => e.url && e.url.includes('ver.html'));
        const favs = getFavs();
        if (history.length === 0 && favs.length === 0) return;

        const makeSection = (icon, titulo, items, isHistory) => {
            const sec = document.createElement('section');
            sec.className = 'container section milista-injected';
            sec.innerHTML = `
                <div class="section-header"><h3><i class="fas ${icon}"></i> ${titulo}</h3></div>
                <div class="anime-grid"></div>`;
            const grid = sec.querySelector('.anime-grid');
            items.slice(0, 12).forEach(e => {
                const card = document.createElement('div');
                card.className = 'anime-card';
                card.onclick = () => { location.href = e.url; };
                card.innerHTML = `
                    ${e.image ? `<img src="${e.image}" alt="" loading="lazy">` : ''}
                    <div class="card-info">
                        <span class="type">${isHistory ? (e.label || 'Continuar') : '❤ Favorito'}</span>
                        <h4>${e.title}</h4>
                    </div>`;
                grid.appendChild(card);
            });
            return sec;
        };

        if (history.length > 0) {
            recentSection.parentNode.insertBefore(
                makeSection('fa-clock-rotate-left', 'Continuar Viendo', history, true), recentSection);
        }
        if (favs.length > 0) {
            recentSection.parentNode.insertBefore(
                makeSection('fa-heart', 'Mis Favoritos', favs, false), recentSection);
        }
    }
    document.addEventListener('DOMContentLoaded', renderHomeSections);
    document.addEventListener('milista:synced', renderHomeSections);
})();
