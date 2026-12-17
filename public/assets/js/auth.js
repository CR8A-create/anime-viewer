// ============================================================
// AUTH (frontend) — sesión de usuario simple
// ------------------------------------------------------------
// Guarda { token, username, age } en localStorage (anv_auth).
// API global: window.Auth
//   user()            → { username, age } | null
//   token()           → string | null
//   register(u,p,age,accept) / login(u,p) → Promise (lanza Error con mensaje)
//   logout()
//   changePassword(actual, nueva) → Promise (lanza Error con mensaje)
//   deleteAccount(contraseña) → borra la cuenta y sus datos en el servidor y en este dispositivo
//   headers()         → cabecera Authorization si hay sesión
//   syncPush(data) / syncPull() → sincroniza "Mi Lista" con la nube
// ============================================================
(function () {
    const K = 'anv_auth';
    const API = (location.protocol === 'http:' && (location.hostname === 'localhost' || location.hostname === '127.0.0.1'))
        ? 'http://localhost:3000/api'
        : 'https://pagina-ver-anime.vercel.app/api';

    function read() {
        try { return JSON.parse(localStorage.getItem(K)) || null; } catch { return null; }
    }
    function save(s) { localStorage.setItem(K, JSON.stringify(s)); }

    function user() { const s = read(); return s ? { username: s.username, age: s.age } : null; }
    function token() { const s = read(); return s ? s.token : null; }

    function headers() {
        const t = token();
        return t ? { 'Authorization': `Bearer ${t}` } : {};
    }

    async function call(path, body) {
        const res = await fetch(`${API}/auth/${path}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...headers() },
            body: JSON.stringify(body),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) throw new Error(data.message || 'Error de conexión');
        return data;
    }

    async function register(username, password, age, acceptPrivacy) {
        const data = await call('register', { username, password, age, acceptPrivacy: acceptPrivacy === true });
        save({ token: data.token, username: data.user.username, age: data.user.age });
        return data.user;
    }

    async function login(username, password) {
        const data = await call('login', { username, password });
        save({ token: data.token, username: data.user.username, age: data.user.age });
        return data.user;
    }

    /** Cambia la contraseña (pide la actual). Lanza Error con el motivo. */
    async function changePassword(current, next) {
        await call('password', { current, next });
        return true;
    }

    function logout() { localStorage.removeItem(K); }

    /** Borra la cuenta en el servidor (pide la contraseña) y después todo lo
     *  que AniNova guarda en este dispositivo (listas, historial, ajustes). */
    async function deleteAccount(password) {
        const data = await call('delete', { password });
        Object.keys(localStorage).filter(k => k.startsWith('anv_')).forEach(k => localStorage.removeItem(k));
        return data;
    }

    // ---- Sincronización de "Mi Lista" ----
    /** Sube las listas; el servidor las FUSIONA con las de tus otros
     *  dispositivos y devuelve el resultado (o null si falla). */
    async function syncPush(data) {
        if (!token()) return null;
        try {
            const res = await fetch(`${API}/auth/sync`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', ...headers() },
                body: JSON.stringify({ data }),
                keepalive: JSON.stringify(data).length < 60000, // que llegue aunque cierres la página
            });
            const out = await res.json().catch(() => ({}));
            return res.ok && out.success ? (out.data || null) : null;
        } catch { return null; }
    }

    async function syncPull() {
        if (!token()) return null;
        try {
            const res = await fetch(`${API}/auth/sync`, { headers: headers() });
            const data = await res.json();
            return (data.success && data.data) ? data.data : null;
        } catch { return null; }
    }

    window.Auth = { user, token, register, login, logout, changePassword, deleteAccount, headers, syncPush, syncPull, API };
})();
