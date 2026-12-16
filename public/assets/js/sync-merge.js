// ============================================================
// SYNC MERGE — fusiona "Mi Lista" de dos dispositivos
// ------------------------------------------------------------
// Lo usan los dos lados con EXACTAMENTE las mismas reglas:
//   · el navegador (window.SyncMerge) al recibir la respuesta
//   · la API (require) al guardar: nunca pisa lo que subió otro
//     dispositivo, así que el móvil y el ordenador ven lo mismo.
//
// Reglas (cada dato lleva su fecha y gana lo más reciente):
//   favoritos     unión por key; un borrado ("anv_del") gana si es
//                 posterior a cuando se añadió
//   historial     unión por key, se queda la visita más reciente
//   vistos        unión de episodios/capítulos
//   progreso      el capítulo leído más recientemente
//   marcadores    por episodio, el más reciente
//   listas        la versión guardada más tarde (anv_lists_at)
//   estados       por serie, el último cambio (Viendo, Pendiente…)
//   avisos        por serie, el último episodio nuevo ya avisado
// ============================================================
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.SyncMerge = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    var HISTORY_MAX = 30;
    var MARKS_MAX = 300;
    var DEL_TTL = 90 * 24 * 3600 * 1000; // los borrados se olvidan a los 90 días

    var KEYS = ['anv_favs', 'anv_watched', 'anv_history', 'anv_manga_prog', 'anv_manga_read',
        'anv_lists', 'anv_lists_at', 'anv_marks', 'anv_del', 'anv_status'];

    function obj(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; }
    function arr(v) { return Array.isArray(v) ? v : []; }
    function num(v) { return typeof v === 'number' && isFinite(v) ? v : 0; }

    /** Une dos listas de objetos con .key quedándose con el de fecha mayor. */
    function unionBy(a, b, dateField) {
        var map = {};
        arr(a).concat(arr(b)).forEach(function (e) {
            if (!e || typeof e.key !== 'string') return;
            var old = map[e.key];
            if (!old || num(e[dateField]) > num(old[dateField])) map[e.key] = e;
        });
        return Object.keys(map).map(function (k) { return map[k]; })
            .sort(function (x, y) { return num(y[dateField]) - num(x[dateField]); });
    }

    /** { titulo: { ep: fecha } } de los dos lados, fecha mayor. */
    function unionNested(a, b) {
        var out = {};
        [obj(a), obj(b)].forEach(function (src) {
            Object.keys(src).forEach(function (k) {
                var inner = obj(src[k]);
                if (!out[k]) out[k] = {};
                Object.keys(inner).forEach(function (ep) {
                    var t = num(inner[ep]) || 1;
                    if (!out[k][ep] || t > out[k][ep]) out[k][ep] = t;
                });
            });
        });
        return out;
    }

    function merge(a, b) {
        a = obj(a); b = obj(b);
        var now = Date.now();
        var m = {};

        // Borrados (lápidas): la más reciente, y se olvidan las muy viejas
        var del = {};
        [obj(a.anv_del), obj(b.anv_del)].forEach(function (src) {
            Object.keys(src).forEach(function (k) {
                var t = num(src[k]);
                if (now - t < DEL_TTL && (!del[k] || t > del[k])) del[k] = t;
            });
        });
        m.anv_del = del;

        m.anv_favs = unionBy(a.anv_favs, b.anv_favs, 'addedAt').filter(function (f) {
            var d = del['fav:' + f.key];
            return !(d && d >= num(f.addedAt));
        });

        m.anv_history = unionBy(a.anv_history, b.anv_history, 'at').slice(0, HISTORY_MAX);

        m.anv_watched = unionNested(a.anv_watched, b.anv_watched);
        m.anv_manga_read = unionNested(a.anv_manga_read, b.anv_manga_read);

        // Progreso de manga: el capítulo que se leyó más tarde
        m.anv_manga_prog = {};
        var pa = obj(a.anv_manga_prog), pb = obj(b.anv_manga_prog);
        Object.keys(pa).concat(Object.keys(pb)).forEach(function (k) {
            if (k in m.anv_manga_prog) return;
            if (!(k in pa)) { m.anv_manga_prog[k] = pb[k]; return; }
            if (!(k in pb)) { m.anv_manga_prog[k] = pa[k]; return; }
            var read = m.anv_manga_read[k] || {};
            m.anv_manga_prog[k] = num(read[pb[k]]) > num(read[pa[k]]) ? pb[k] : pa[k];
        });

        // Marcadores: por episodio, el más reciente; tope de tamaño
        var marks = {};
        [obj(a.anv_marks), obj(b.anv_marks)].forEach(function (src) {
            Object.keys(src).forEach(function (id) {
                var e = obj(src[id]);
                if (!marks[id] || num(e.at) > num(marks[id].at)) marks[id] = e;
            });
        });
        var ids = Object.keys(marks);
        if (ids.length > MARKS_MAX) {
            ids.sort(function (x, y) { return num(marks[x].at) - num(marks[y].at); })
                .slice(0, ids.length - MARKS_MAX).forEach(function (id) { delete marks[id]; });
        }
        m.anv_marks = marks;

        // Estados (Viendo/Pendiente/Terminado/Abandonado): el cambio más reciente
        var st = {};
        [obj(a.anv_status), obj(b.anv_status)].forEach(function (src) {
            Object.keys(src).forEach(function (k) {
                var e = obj(src[k]);
                if (!st[k] || num(e.at) > num(st[k].at)) st[k] = e;
            });
        });
        m.anv_status = st;

        // Listas personalizadas: la versión más reciente entera
        var la = num(a.anv_lists_at), lb = num(b.anv_lists_at);
        if (lb > la || (lb === la && !arr(a.anv_lists).length)) {
            m.anv_lists = arr(b.anv_lists); m.anv_lists_at = lb;
        } else {
            m.anv_lists = arr(a.anv_lists); m.anv_lists_at = la;
        }
        return m;
    }

    return { merge: merge, KEYS: KEYS, HISTORY_MAX: HISTORY_MAX, MARKS_MAX: MARKS_MAX };
});
