console.log("Anime Logic Loaded - Version: TURBO_V2");
const API_URL = 'https://api.jikan.moe/v4';
// ⚡ Migrado a Vercel Serverless — actualiza VERCEL_PROJECT con tu nombre de proyecto
const VERCEL_PROJECT = 'pagina-ver-anime';
const PROD_URL = `https://${VERCEL_PROJECT}.vercel.app/api`;
const BACKEND_URL = (location.protocol === 'http:' && (location.hostname === 'localhost' || location.hostname === '127.0.0.1'))
    ? 'http://localhost:3000/api'
    : PROD_URL;

// === SESSION CACHE (evita re-fetches al navegar entre páginas) ===
const SESSION_CACHE_TTL = 5 * 60 * 1000; // 5 minutos

function getSessionCache(key) {
    try {
        const raw = sessionStorage.getItem('anc_' + key);
        if (!raw) return null;
        const { data, ts } = JSON.parse(raw);
        if (Date.now() - ts > SESSION_CACHE_TTL) {
            sessionStorage.removeItem('anc_' + key);
            return null;
        }
        return data;
    } catch { return null; }
}

function setSessionCache(key, data) {
    try {
        sessionStorage.setItem('anc_' + key, JSON.stringify({ data, ts: Date.now() }));
    } catch { /* storage full, ignore */ }
}

// Wrapper: fetch con caché de sesión
async function cachedFetch(cacheKey, url) {
    const cached = getSessionCache(cacheKey);
    if (cached) {
        console.log(`⚡ Cache HIT (session): ${cacheKey}`);
        return cached;
    }
    const response = await fetch(url);
    const data = await response.json();
    // Solo se cachean respuestas buenas: si el backend falló una vez, la
    // siguiente visita debe reintentar (antes el error duraba 5 minutos).
    const hasData = Array.isArray(data && data.data) ? data.data.length > 0 : !!(data && data.data);
    if (response.ok && data && data.success !== false && hasData) setSessionCache(cacheKey, data);
    return data;
}

// DOM Elements
const mainContent = document.getElementById('mainContent');
const playerView = document.getElementById('playerView');
const recentGrid = document.getElementById('recentGrid');
const popularGrid = document.getElementById('popularGrid');
const searchInput = document.getElementById('searchInput');
const searchBtn = document.getElementById('searchBtn');
const videoPlayer = document.getElementById('videoPlayer');
const placeholderMessage = document.getElementById('placeholderMessage');
const episodesList = document.getElementById('episodesList');

// Connection Check with Retry Logic
async function checkBackendConnection(retries = 3) {
    for (let i = 0; i < retries; i++) {
        try {
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 5000); // 5 second timeout

            await fetch(`${BACKEND_URL}/health`, {
                method: 'HEAD',
                signal: controller.signal
            });

            clearTimeout(timeoutId);
            console.log('✓ Backend connected:', BACKEND_URL);
            return true;
        } catch (e) {
            console.warn(`Backend connection attempt ${i + 1}/${retries} failed:`, e.message);
            if (i < retries - 1) {
                // Exponential backoff: wait 1s, then 2s, then 4s
                const waitTime = Math.pow(2, i) * 1000;
                await new Promise(resolve => setTimeout(resolve, waitTime));
            }
        }
    }

    console.warn('✗ Backend no disponible tras los reintentos.');
    showToast('⚠️ No se pudo conectar con el servidor. Revisa tu conexión y recarga.', 'warning');
    return false;
}

function showToast(msg, type = 'info') {
    const toast = document.createElement('div');
    toast.className = 'anv-toast';
    toast.style.cssText = `
        position: fixed; bottom: 20px; right: 20px; 
        background: ${type === 'warning' ? '#ff9800' : '#333'}; 
        color: white; padding: 12px 24px; border-radius: 8px; 
        z-index: 9999; box-shadow: 0 4px 12px rgba(0,0,0,0.3);
        font-family: 'Outfit', sans-serif; animation: slideUp 0.3s ease;
    `;
    toast.textContent = msg;
    document.body.appendChild(toast);
    setTimeout(() => toast.remove(), 5000);
}

document.addEventListener('DOMContentLoaded', () => {
    // No bloquear: check de conexión en paralelo con carga de datos
    checkBackendConnection();

    // Check which page we're on - CRITICAL FIX: detect by pathname, not just DOM
    const currentPath = window.location.pathname;
    const isPlayerPage = currentPath.includes('ver.html');
    const isDirectoryPage = currentPath.includes('directorio');
    const isEmisionPage = currentPath.includes('emision');

    if (isPlayerPage) {
        // Only setup player on ver.html
        setupPlayerPage();
    } else if (isDirectoryPage) {
        // Load directory content
        setupDirectoryPage();
    } else if (isEmisionPage) {
        // Load emision content
        setupEmisionPage();
    } else {
        // Main/Carousel logic for index.html
        setupHome();
    }

    // Search listener
    if (searchInput) {
        searchInput.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') handleSearch();
        });
        // Vaciar el buscador (o pulsar Escape) restaura el inicio
        searchInput.addEventListener('input', () => {
            if (searchInput.value.trim() === '') exitSearchMode();
        });
        searchInput.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') { searchInput.value = ''; exitSearchMode(); }
        });
    }
    if (searchBtn) {
        searchBtn.addEventListener('click', handleSearch);
    }
});

function setupHome() {
    if (window.location.pathname.includes('directorio') || window.location.pathname.includes('emision')) {
        return;
    }

    // ⚡ CARGA PARALELA: todas las secciones a la vez en lugar de una por una
    Promise.all([
        fetchSeasonAnimeForCarousel(),
        fetchRecentEpisodes(),
        fetchTopAnime()
    ]).then(() => {
        console.log('✓ Todas las secciones de inicio cargadas');
        // Show "Ver Más" button after initial load
        const loadMoreBtn = document.getElementById('loadMorePopular');
        if (loadMoreBtn) {
            loadMoreBtn.style.display = 'flex';
            loadMoreBtn.onclick = loadMorePopularAnime;
        }
    });
}

function setupDirectoryPage() {
    console.log('Setting up Directory page');
    const directoryGrid = document.getElementById('directoryGrid');
    const genreSelect = document.getElementById('genreSelect');
    const alphabetFilter = document.getElementById('alphabetFilter');

    if (directoryGrid) {
        directoryGrid.innerHTML = '<div class="loading">Cargando directorio...</div>';
        // Load all anime from Jikan API
        fetchAllAnime(directoryGrid);
    }

    // Setup alphabet filter buttons if they don't exist
    if (alphabetFilter && alphabetFilter.children.length <= 1) {
        'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').forEach(letter => {
            const btn = document.createElement('button');
            btn.className = 'alpha-btn';
            btn.textContent = letter;
            btn.dataset.letter = letter;
            btn.onclick = () => filterByLetter(letter);
            alphabetFilter.appendChild(btn);
        });
    }

    // Setup genre filter
    if (genreSelect) {
        genreSelect.addEventListener('change', (e) => {
            const genreId = e.target.value;
            if (genreId) {
                fetchAnimeByGenre(genreId, directoryGrid);
            } else {
                fetchAllAnime(directoryGrid);
            }
        });
    }
}

function setupEmisionPage() {
    console.log('Setting up Emision page');
    const emisionGrid = document.getElementById('emisionGrid');

    if (emisionGrid) {
        emisionGrid.innerHTML = '<div class="loading">Cargando animes en emisión...</div>';
        // Load airing anime
        fetchAiringAnime(emisionGrid);
    }
}

// Pagination state
let currentPage = 1;
let currentFilter = { type: 'all' }; // { type: 'all' | 'genre' | 'letter', value: '' }

async function fetchAllAnime(container, page = 1) {
    try {
        // Vía backend multi-fuente (Jikan da 504 con frecuencia)
        const response = await fetch(`${BACKEND_URL}/anime/top?page=${page}`);
        const data = await response.json();
        if (data.data && data.data.length > 0) {
            renderAnimeGrid(data.data, container);
            updatePagination(data.pagination, 'all');
        } else if (page === 1) {
            if (container) container.innerHTML = '<p class="error">No se encontraron animes.</p>';
        }
    } catch (error) {
        console.error('Error fetching all anime:', error);
        if (container) container.innerHTML = '<p class="error">Error al cargar el directorio.</p>';
    }
}

async function fetchAiringAnime(container) {
    try {
        const response = await fetch(`${BACKEND_URL}/anime/airing`);
        const data = await response.json();
        if (data.success && data.data.length > 0) {
            renderAnimeGrid(data.data, container);
        } else if (container) {
            container.innerHTML = '<p class="error">No hay animes en emisión disponibles ahora mismo.</p>';
        }
    } catch (error) {
        console.error('Error fetching airing anime:', error);
        if (container) container.innerHTML = '<p class="error">Error al cargar animes en emisión.</p>';
    }
}

async function fetchAnimeByGenre(genreId, container, page = 1) {
    try {
        if (container) container.innerHTML = '<div class="loading">Filtrando por género...</div>';
        const response = await fetch(`${BACKEND_URL}/anime/top?page=${page}&genre=${genreId}`);
        const data = await response.json();
        if (data.data && data.data.length > 0) {
            renderAnimeGrid(data.data, container);
            updatePagination(data.pagination, 'genre', genreId);
        } else {
            if (container) container.innerHTML = '<p class="error">No se encontraron animes en este género.</p>';
        }
    } catch (error) {
        console.error('Error fetching by genre:', error);
        if (container) container.innerHTML = '<p class="error">Error al filtrar por género.</p>';
    }
}

function filterByLetter(letter) {
    const directoryGrid = document.getElementById('directoryGrid');
    if (directoryGrid) {
        directoryGrid.innerHTML = '<div class="loading">Filtrando...</div>';
    }

    // Update active button
    document.querySelectorAll('.alpha-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.letter === letter || (letter === '' && btn.textContent === 'Todo'));
    });

    if (letter === '') {
        currentFilter = { type: 'all' };
        fetchAllAnime(directoryGrid, 1);
        return;
    }

    currentFilter = { type: 'letter', value: letter };
    currentPage = 1;

    // Fetch anime starting with letter (vía backend multi-fuente)
    fetch(`${BACKEND_URL}/anime/search?q=${letter}`)
        .then(res => res.json())
        .then(data => {
            if (data.data && data.data.length > 0) {
                renderAnimeGrid(data.data, directoryGrid);
                updatePagination(data.pagination, 'letter', letter);
            } else {
                if (directoryGrid) directoryGrid.innerHTML = '<p class="error">No se encontraron animes.</p>';
            }
        })
        .catch(error => {
            console.error('Error filtering by letter:', error);
            if (directoryGrid) directoryGrid.innerHTML = '<p class="error">Error al filtrar.</p>';
        });
}

function updatePagination(pagination, filterType, filterValue = '') {
    const paginationContainer = document.getElementById('pagination');
    if (!paginationContainer || !pagination) return;

    const { current_page, last_visible_page, has_next_page } = pagination;
    currentPage = current_page;
    currentFilter = { type: filterType, value: filterValue };

    paginationContainer.innerHTML = '';

    // Previous button
    const prevBtn = document.createElement('button');
    prevBtn.className = 'page-btn';
    prevBtn.innerHTML = '<i class="fas fa-chevron-left"></i> Anterior';
    prevBtn.disabled = current_page === 1;
    prevBtn.onclick = () => goToPage(current_page - 1);
    paginationContainer.appendChild(prevBtn);

    // Page numbers (show current, previous, next)
    const pagesToShow = [];
    if (current_page > 1) pagesToShow.push(current_page - 1);
    pagesToShow.push(current_page);
    if (has_next_page) pagesToShow.push(current_page + 1);

    pagesToShow.forEach(pageNum => {
        const pageBtn = document.createElement('button');
        pageBtn.className = `page-btn ${pageNum === current_page ? 'active' : ''}`;
        pageBtn.textContent = pageNum;
        pageBtn.onclick = () => goToPage(pageNum);
        paginationContainer.appendChild(pageBtn);
    });

    // Next button
    const nextBtn = document.createElement('button');
    nextBtn.className = 'page-btn';
    nextBtn.innerHTML = 'Siguiente <i class="fas fa-chevron-right"></i>';
    nextBtn.disabled = !has_next_page;
    nextBtn.onclick = () => goToPage(current_page + 1);
    paginationContainer.appendChild(nextBtn);
}

function goToPage(page) {
    const directoryGrid = document.getElementById('directoryGrid');
    if (!directoryGrid) return;

    window.scrollTo({ top: 0, behavior: 'smooth' });

    switch (currentFilter.type) {
        case 'all':
            fetchAllAnime(directoryGrid, page);
            break;
        case 'genre':
            fetchAnimeByGenre(currentFilter.value, directoryGrid, page);
            break;
        case 'letter':
            directoryGrid.innerHTML = '<div class="loading">Cargando...</div>';
            fetch(`${BACKEND_URL}/anime/search?q=${currentFilter.value}`)
                .then(res => res.json())
                .then(data => {
                    if (data.data && data.data.length > 0) {
                        renderAnimeGrid(data.data, directoryGrid);
                        updatePagination(data.pagination, 'letter', currentFilter.value);
                    }
                })
                .catch(error => console.error('Error:', error));
            break;
    }
}

// State
let currentAnime = null;
let currentSlug = null;
let currentEpisodesList = [];
let currentEpisodeNumber = null;

// Anterior/Siguiente: mientras el episodio pedido no tiene servidores se
// ignoran más pulsaciones (antes, pulsar varias veces mientras cargaba
// saltaba del 2 al 7). Con la precarga suele ser instantáneo.
let episodeNavBusy = false;
function playRelativeEpisode(offset) {
    if (currentEpisodeNumber === null || episodeNavBusy) return;
    const newNumber = parseInt(currentEpisodeNumber) + offset;
    if (currentEpisodesList.length && !currentEpisodesList.some(e => e.number == newNumber)) return;
    fetchVideoLinks(newNumber);
}

// Servidores por episodio: se guardan 10 min y el siguiente episodio se
// pide en segundo plano en cuanto el actual ya está cargado.
const videoLinksCache = new Map();
function getVideoLinks(slug, ep) {
    const key = slug + '|' + ep;
    const hit = videoLinksCache.get(key);
    if (hit && Date.now() - hit.at < 10 * 60 * 1000) return hit.promise;
    const promise = fetch(`${BACKEND_URL}/anime/videos?slug=${encodeURIComponent(slug)}&episode=${ep}`)
        .then(r => r.json())
        .then(data => { if (!data.success) videoLinksCache.delete(key); return data; })
        .catch(err => { videoLinksCache.delete(key); throw err; });
    videoLinksCache.set(key, { at: Date.now(), promise });
    return promise;
}
function prefetchEpisode(ep) {
    if (!currentSlug || !currentEpisodesList.some(e => e.number == ep)) return;
    getVideoLinks(currentSlug, ep).catch(() => { });
    // En la app también lo que se pide desde el móvil (JKAnime)
    if (typeof window.prefetchDeviceServers === 'function') window.prefetchDeviceServers(ep);
}

// ---------------------------------------------------------
// FETCH FUNCTIONS
// ---------------------------------------------------------

async function fetchSeasonAnimeForCarousel() {
    try {
        const data = await cachedFetch('airing', `${BACKEND_URL}/anime/airing`);
        if (data.success && data.data.length > 0) {
            setupCarousel(data.data);
        }
    } catch (error) {
        console.error('Error fetching season anime for carousel:', error);
    }
}

async function fetchRecentEpisodes() {
    try {
        const data = await cachedFetch('recent', `${BACKEND_URL}/anime/recent`);

        if (data.success && data.data.length > 0) {
            const recentEpisodes = data.data.map(item => ({
                ...item.entry,
                type: item.episodes[0].title
            }));
            renderAnimeGrid(recentEpisodes, recentGrid);
            renderNewForYou(data.data);
            document.addEventListener('milista:synced', () => renderNewForYou(data.data));
        } else if (recentGrid) {
            recentGrid.innerHTML = '<p class="error">No se pudieron cargar los episodios recientes.</p>';
        }
    } catch (error) {
        console.error('Error fetching recent episodes:', error);
        if (recentGrid) recentGrid.innerHTML = '<p class="error">Error al cargar recientes.</p>';
    }
}

let popularAnimePage = 1;

async function fetchTopAnime(page = 1, append = false) {
    try {
        const data = await cachedFetch(`top_anime_v2_p${page}`, `${BACKEND_URL}/anime/top?page=${page}`);

        if (data.data && data.data.length > 0) {
            if (append && popularGrid) {
                // Append to existing grid
                data.data.forEach(anime => {
                    const card = document.createElement('div');
                    card.className = 'anime-card';
                    card.onclick = () => openPlayer(anime);
                    const thumb = escapeForHeader(anime.images?.jpg?.image_url || anime.image_url || '');
                    const name = escapeForHeader(anime.title || 'Sin título');
                    card.innerHTML = `
                        <img src="${thumb}" alt="${name}" loading="lazy">
                        <div class="card-info">
                            <span class="type">${escapeForHeader(anime.type || 'Anime')}</span>
                            <h4>${name}</h4>
                        </div>`;
                    popularGrid.appendChild(card);
                });
            } else {
                renderAnimeGrid(data.data, popularGrid);
            }
        } else if (!append && popularGrid) {
            popularGrid.innerHTML = '<p class="error">No se pudieron cargar los populares.</p>';
        }
    } catch (error) {
        console.error('Error fetching top anime:', error);
        if (popularGrid) popularGrid.innerHTML = '<p class="error">Error al cargar populares.</p>';
    }
}

async function loadMorePopularAnime() {
    const btn = document.getElementById('loadMorePopular');
    if (!btn) return;
    btn.innerHTML = '<span class="spinner"></span> Cargando...';
    btn.disabled = true;
    popularAnimePage++;
    await fetchTopAnime(popularAnimePage, true);
    btn.innerHTML = '<i class="fas fa-plus"></i> Ver Más Animes';
    btn.disabled = false;
}

async function handleSearch() {
    if (!searchInput) return;
    const query = searchInput.value.trim();
    if (!query) return;

    // Check if we are on Directory or Emision page
    if (window.location.pathname.includes('directorio') || window.location.pathname.includes('emision')) {
        showHome();

        const grid = document.getElementById('directoryGrid') || document.getElementById('emisionGrid');
        const pagination = document.getElementById('pagination');
        const headerTitle = document.querySelector('.section-header h3');
        if (headerTitle) headerTitle.innerHTML = `<i class="fas fa-search"></i> Resultados para: ${escapeForHeader(query)}`;

        if (grid) grid.innerHTML = '<div class="loading">Buscando...</div>';
        if (pagination) pagination.innerHTML = '';

        try {
            const response = await fetch(`${BACKEND_URL}/anime/search?q=${encodeURIComponent(query)}`);
            const data = await response.json();

            if (data.data && data.data.length > 0) {
                renderAnimeGrid(data.data, grid);
            } else {
                if (grid) grid.innerHTML = '<p class="error">No se encontraron resultados.</p>';
            }
        } catch (error) {
            console.error('Error searching:', error);
            if (grid) grid.innerHTML = '<p class="error">Error en la búsqueda.</p>';
        }
        return;
    }

    // Index Page Logic
    enterSearchMode();
    if (recentGrid) recentGrid.innerHTML = '<div class="loading">Buscando...</div>';

    const recentHeader = document.querySelector('#recentGrid').previousElementSibling.querySelector('h3');
    if (recentHeader) recentHeader.innerHTML = `<i class="fas fa-search"></i> Resultados para: ${escapeForHeader(query)}`;

    try {
        const response = await fetch(`${BACKEND_URL}/anime/search?q=${encodeURIComponent(query)}`);
        const data = await response.json();
        if (data.data && data.data.length > 0) {
            renderAnimeGrid(data.data, recentGrid);
        } else if (recentGrid) {
            recentGrid.innerHTML = '<p class="error">No se encontraron resultados.</p>';
        }
    } catch (error) {
        console.error('Error searching:', error);
        if (recentGrid) recentGrid.innerHTML = '<p class="error">Error en la búsqueda.</p>';
    }
    // Llevar la vista directo a los resultados (el carrusel ya está oculto)
    const resultsSection = recentGrid && recentGrid.closest('section');
    if (resultsSection) resultsSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// ---------------------------------------------------------
// MODO BÚSQUEDA EN EL INDEX
// Al buscar se ocultan carrusel, "Continuar Viendo", "Mis
// Favoritos" y "Populares" para que los resultados queden
// arriba sin scroll. Al vaciar el buscador se restaura todo.
// ---------------------------------------------------------
let preSearchState = null;

function escapeForHeader(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function searchModeSections() {
    const els = [];
    const hero = document.getElementById('heroCarousel');
    if (hero) els.push(hero);
    document.querySelectorAll('.milista-injected').forEach(el => els.push(el));
    if (popularGrid && popularGrid.closest('section')) els.push(popularGrid.closest('section'));
    return els;
}

function enterSearchMode() {
    if (!preSearchState) {
        const recentHeader = document.querySelector('#recentGrid') && document.querySelector('#recentGrid').previousElementSibling.querySelector('h3');
        preSearchState = {
            recentHtml: recentGrid ? recentGrid.innerHTML : '',
            headerHtml: recentHeader ? recentHeader.innerHTML : '',
        };
    }
    searchModeSections().forEach(el => { el.style.display = 'none'; });
}

function exitSearchMode() {
    if (!preSearchState) return;
    searchModeSections().forEach(el => { el.style.display = ''; });
    if (recentGrid) recentGrid.innerHTML = preSearchState.recentHtml;
    const recentHeader = document.querySelector('#recentGrid') && document.querySelector('#recentGrid').previousElementSibling.querySelector('h3');
    if (recentHeader) recentHeader.innerHTML = preSearchState.headerHtml;
    preSearchState = null;
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

// ---------------------------------------------------------
// UI RENDERING & CAROUSEL
// ---------------------------------------------------------

let carouselInterval;
let currentSlide = 0;
let carouselAnimes = [];

function setupCarousel(animes) {
    carouselAnimes = animes.slice(0, 5);
    const track = document.getElementById('carouselTrack');
    const indicators = document.getElementById('carouselIndicators');

    if (!track) return;

    track.innerHTML = '';
    indicators.innerHTML = '';

    carouselAnimes.forEach((anime, index) => {
        const slide = document.createElement('div');
        slide.className = `hero-slide ${index === 0 ? 'active' : ''}`;

        slide.innerHTML = `
        <div class="hero-backdrop" style="background-image: url('${anime.images.jpg.large_image_url}');"></div>
        <div class="hero-container container">
            <div class="hero-poster">
                <img src="${anime.images.jpg.large_image_url}" alt="${escapeForHeader(anime.title)}">
            </div>
            <div class="hero-content">
                <div class="hero-meta">
                    <span class="status-badge">En Emisión</span>
                </div>
                <h2>${escapeForHeader(anime.title)}</h2>
                <p>${anime.synopsis ? escapeForHeader(anime.synopsis.substring(0, 200)) + '...' : 'Sin descripción disponible.'}</p>
                <button class="btn-primary" onclick="openPlayerFromCarousel(${index})">Ver Ahora</button>
            </div>
        </div>
        `;
        track.appendChild(slide);

        const dot = document.createElement('div');
        dot.className = `indicator ${index === 0 ? 'active' : ''}`;
        dot.onclick = () => goToSlide(index);
        indicators.appendChild(dot);
    });

    const prevBtn = document.getElementById('prevBtn');
    const nextBtn = document.getElementById('nextBtn');
    if (prevBtn) prevBtn.onclick = prevSlide;
    if (nextBtn) nextBtn.onclick = nextSlide;

    startCarousel();
}

function openPlayerFromCarousel(index) {
    openPlayer(carouselAnimes[index]);
}

function startCarousel() {
    if (carouselInterval) clearInterval(carouselInterval);
    carouselInterval = setInterval(nextSlide, 5000);
}

function goToSlide(index) {
    const slides = document.querySelectorAll('.hero-slide');
    const dots = document.querySelectorAll('.indicator');
    if (!slides.length) return;

    slides[currentSlide].classList.remove('active');
    dots[currentSlide].classList.remove('active');

    currentSlide = index;

    slides[currentSlide].classList.add('active');
    dots[currentSlide].classList.add('active');

    startCarousel();
}

function nextSlide() {
    let next = currentSlide + 1;
    if (next >= carouselAnimes.length) next = 0;
    goToSlide(next);
}

function prevSlide() {
    let prev = currentSlide - 1;
    if (prev < 0) prev = carouselAnimes.length - 1;
    goToSlide(prev);
}

// "Nuevo en tus series": episodios recién salidos de tus favoritos o de
// lo que tienes en Viendo/Pendiente que todavía no has visto. Desaparecen
// solos al verlos (y se sincronizan con tu cuenta como el resto).
function renderNewForYou(recent) {
    const old = document.getElementById('newForYou');
    if (old) old.remove();
    if (!window.MiLista || !recentGrid || !Array.isArray(recent)) return;
    const mine = [];
    recent.forEach(item => {
        const entry = item.entry || {};
        const epTitle = (item.episodes && item.episodes[0] && item.episodes[0].title) || '';
        const ep = parseInt((epTitle.match(/(\d+(?:\.\d+)?)/) || [])[1], 10);
        if (!entry.title || !ep) return;
        const key = MiLista.keyOf(entry.title);
        const st = MiLista.getStatus(key);
        if (!(MiLista.isFav(key) || st === 'viendo' || st === 'pendiente')) return;
        if (MiLista.isWatched(key, ep)) return;
        mine.push({ entry, ep });
    });
    if (!mine.length) return;

    const sec = document.createElement('section');
    sec.id = 'newForYou';
    sec.className = 'container section new-for-you';
    sec.innerHTML = `
        <div class="section-header">
            <h3><i class="fas fa-bell"></i> Nuevo en tus series <span class="nfy-count">${mine.length}</span></h3>
        </div>
        <div class="anime-grid"></div>`;
    const grid = sec.querySelector('.anime-grid');
    mine.forEach(({ entry, ep }) => {
        const card = document.createElement('a');
        card.className = 'anime-card nfy-card';
        card.href = `ver.html?id=${encodeURIComponent(entry.mal_id || entry.title)}&title=${encodeURIComponent(entry.title)}&ep=${ep}`;
        const img = escapeForHeader((entry.images && entry.images.jpg && entry.images.jpg.image_url) || '');
        card.innerHTML = `
            <img src="${img}" alt="" loading="lazy">
            <span class="nfy-badge">Nuevo</span>
            <div class="card-info">
                <span class="type">Episodio ${ep}</span>
                <h4>${escapeForHeader(entry.title)}</h4>
            </div>`;
        grid.appendChild(card);
    });
    const recentSection = recentGrid.closest('section');
    const anchor = document.querySelector('.milista-injected') || recentSection;
    anchor.parentNode.insertBefore(sec, anchor);
}

function renderAnimeGrid(animeList, container) {
    if (!container) return;
    container.innerHTML = '';

    animeList.forEach(anime => {
        const card = document.createElement('div');
        card.className = 'anime-card';
        card.onclick = () => openPlayer(anime);

        const imageUrl = escapeForHeader((anime.images && anime.images.jpg && anime.images.jpg.image_url) || '');
        const title = escapeForHeader(anime.title);
        const type = escapeForHeader(anime.type || 'TV');

        card.innerHTML = `
            <img src="${imageUrl}" alt="${title}" loading="lazy">
            <div class="card-info">
                <span class="type">${type.replace('Episode', 'Episodio')}</span>
                <h4>${title}</h4>
            </div>
        `;

        container.appendChild(card);
    });
}

// ---------------------------------------------------------
// PLAYER & NAVIGATION Logic
// ---------------------------------------------------------

// CRITICAL: Must be defined before usage in onclick
// Las cards llevan a la FICHA del anime (anime.html); desde allí se elige episodio.
function openPlayer(anime) {
    const params = new URLSearchParams();
    params.set('id', anime.mal_id);
    params.set('title', anime.title);
    // Portada instantánea para la ficha (evita esperar al backend)
    try {
        const image = (anime.images && anime.images.jpg && (anime.images.jpg.large_image_url || anime.images.jpg.image_url)) || '';
        sessionStorage.setItem('anc_selected', JSON.stringify({ title: anime.title, image }));
    } catch { /* storage lleno, da igual */ }
    window.location.href = `anime.html?${params.toString()}`;
}
// Expose globally for inline onclicks
window.openPlayer = openPlayer;

async function setupPlayerPage() {
    const params = new URLSearchParams(window.location.search);
    const animeId = params.get('id');
    const animeTitle = params.get('title');

    if (!animeId && !animeTitle) {
        alert('No se especificó un anime.');
        window.location.href = 'index.html';
        return;
    }

    // 1. If we have a title (from strict local navigation), use it directly.
    if (animeTitle) {
        console.log('Using title for local backend:', animeTitle);
        currentAnime = { title: animeTitle, mal_id: animeId };
        initializePlayer(currentAnime);
        return;
    }

    // 2. If ID is a Slug (not a number), it's likely from our local backend but title param was lost.
    // We treat the ID as the title/slug.
    if (animeId && isNaN(animeId)) {
        console.log('ID is slug, bypassing Jikan:', animeId);
        // Clean slug to title approximation if needed, or just use slug as title for search
        // For better search, we might want to prettify it, but searchAnimeFLV handles some fuzziness.
        currentAnime = { title: animeId, mal_id: animeId };
        initializePlayer(currentAnime);
        return;
    }

    // 3. Fallback: Numeric ID -> Fetch Jikan Metadata first (English)
    if (animeId) {
        try {
            const response = await fetch(`${API_URL}/anime/${animeId}`);
            const data = await response.json();
            if (data.data) {
                currentAnime = data.data;
                initializePlayer(currentAnime);
            }
        } catch (e) {
            console.error('Error loading anime details:', e);
            document.getElementById('animeInfoDetailed').innerHTML = '<p>Error al cargar detalles.</p>';
        }
    } else {
        document.getElementById('animeInfoDetailed').innerHTML = '<p>ID de anime no encontrado.</p>';
    }
}

async function fetchDetailedInfo(title) {
    try {
        const cachedData = sessionStorage.getItem(`anime_${title}`);
        if (cachedData) {
            return JSON.parse(cachedData);
        }

        const response = await fetch(`${BACKEND_URL}/anime/info/${encodeURIComponent(title)}`);
        const json = await response.json();
        sessionStorage.setItem(`anime_${title}`, JSON.stringify(json));
        return json;
    } catch (e) {
        console.error('Error fetching detailed info:', e);
        return null;
    }
}

function animeInfoHtml(anime, data) {
    const esc = escapeForHeader;
    const d = data || {};
    const genres = d.genres || (anime.genres ? anime.genres.map(g => g.name) : []);
    const poster = d.image || '';
    const chips = [];
    if (d.status) chips.push(`<span class="hl">${esc(d.status)}</span>`);
    if (d.rate) chips.push(`<span>★ ${esc(d.rate)}</span>`);
    if (d.episodes && d.episodes.length) chips.push(`<span>${d.episodes.length} episodios</span>`);
    genres.forEach(g => chips.push(`<span>${esc(g)}</span>`));
    const synopsis = d.description || anime.synopsis || '';
    const ficha = `anime.html?title=${encodeURIComponent(anime.title)}&id=${encodeURIComponent(anime.mal_id || anime.title)}`;
    return `
        <div class="info-card">
            ${poster ? `<a href="${ficha}"><img class="info-poster" src="${esc(poster)}" alt="" loading="lazy"></a>` : ''}
            <div class="info-body">
                <h2><a href="${ficha}">${esc(d.title || anime.title)}</a></h2>
                ${chips.length ? `<div class="info-chips">${chips.join('')}</div>` : ''}
                ${synopsis ? `<p class="info-synopsis" id="infoSynopsis">${esc(synopsis)}</p>
                <button class="info-more" id="infoMore" hidden onclick="const p=document.getElementById('infoSynopsis');p.classList.toggle('open');this.textContent=p.classList.contains('open')?'Ver menos':'Leer más'">Leer más</button>` : ''}
            </div>
        </div>`;
}

function showMoreIfClamped() {
    const p = document.getElementById('infoSynopsis');
    const b = document.getElementById('infoMore');
    if (p && b) b.hidden = p.scrollHeight <= p.clientHeight + 2;
}

async function initializePlayer(anime) {
    console.log('Inicializando player para:', anime.title);
    const infoDiv = document.getElementById('animeInfoDetailed');
    if (infoDiv) infoDiv.innerHTML = animeInfoHtml(anime, null);

    const videoPlayer = document.getElementById('videoPlayer');
    const placeholderMessage = document.getElementById('placeholderMessage');
    const episodesList = document.getElementById('episodesList');
    const prevBtn = document.getElementById('prevEpBtn');
    const nextBtn = document.getElementById('nextEpBtn');

    if (prevBtn) prevBtn.onclick = () => playRelativeEpisode(-1);
    if (nextBtn) nextBtn.onclick = () => playRelativeEpisode(1);

    if (videoPlayer) videoPlayer.style.display = 'none';
    if (placeholderMessage) placeholderMessage.style.display = 'flex';
    if (episodesList) episodesList.innerHTML = '<div class="loading" style="padding:16px 14px">Cargando episodios…</div>';

    try {
        const fetchUrl = `${BACKEND_URL}/anime/info?title=${encodeURIComponent(anime.title)}`;
        const response = await fetch(fetchUrl);
        const data = await response.json();

        if (data.success) {
            // Exponer la info al script de la página (miniaturas de la lista lateral, etc.)
            window.currentAnimeInfo = data;
            if (infoDiv) { infoDiv.innerHTML = animeInfoHtml(anime, data); showMoreIfClamped(); }

            if (data.episodes.length > 0) {
                currentSlug = data.slug;
                currentEpisodesList = data.episodes;
                renderEpisodes(data.episodes);
                // ?ep=N (viene de la ficha anime.html); si no, el más reciente
                const epParam = parseInt(new URLSearchParams(window.location.search).get('ep'), 10);
                const startEp = data.episodes.some(e => e.number === epParam) ? epParam : data.episodes[0].number;
                fetchVideoLinks(startEp);
            } else {
                if (episodesList) episodesList.innerHTML = '<div class="loading" style="padding:16px 14px">No se encontraron episodios.</div>';
                setPlaceholder('No disponible', 'Este anime todavía no tiene episodios en nuestras fuentes.');
            }
        } else {
            if (episodesList) episodesList.innerHTML = '<div class="loading" style="padding:16px 14px">No se encontraron episodios.</div>';
            setPlaceholder('No encontrado', 'No hemos encontrado este anime en las fuentes. Prueba a buscarlo con otro nombre.');
        }
    } catch (error) {
        console.error('Error fetching episodes:', error);
        if (episodesList) episodesList.innerHTML = '<div class="loading" style="padding:16px 14px">Error al cargar episodios.</div>';
        setPlaceholder('Sin conexión', 'No se pudo contactar con el servidor. Revisa tu conexión y recarga.');
    }
}

function setPlaceholder(title, text) {
    const ph = document.getElementById('placeholderMessage');
    if (!ph) return;
    const h = ph.querySelector('h3'), p = ph.querySelector('p');
    if (h) h.textContent = title;
    if (p) p.textContent = text;
    ph.style.display = 'flex';
    const v = document.getElementById('videoPlayer');
    if (v) { v.style.display = 'none'; v.src = 'about:blank'; }
    if (window.PlayerKit) PlayerKit.hideLoading();
}

let videoRequestId = 0;

async function fetchVideoLinks(episodeNumber) {
    if (!currentSlug) return;
    currentEpisodeNumber = episodeNumber;
    const requestId = ++videoRequestId;

    const serverList = document.querySelector('.server-list');
    const prevBtn = document.getElementById('prevEpBtn');
    const nextBtn = document.getElementById('nextEpBtn');

    if (prevBtn && nextBtn && currentEpisodesList.length > 0) {
        const currentEp = parseInt(episodeNumber);
        const hasNext = currentEpisodesList.some(e => e.number == (currentEp + 1));
        const hasPrev = currentEpisodesList.some(e => e.number == (currentEp - 1));
        nextBtn.disabled = !hasNext;
        prevBtn.disabled = !hasPrev;
        prevBtn.innerHTML = `<i class="fas fa-chevron-left"></i> ${hasPrev ? `Ep ${currentEp - 1}` : 'Anterior'}`;
        nextBtn.innerHTML = `${hasNext ? `Ep ${currentEp + 1}` : 'Siguiente'} <i class="fas fa-chevron-right"></i>`;

        const activeTitle = document.getElementById('activeEpisodeTitle');
        if (activeTitle) {
            activeTitle.style.display = 'block';
            activeTitle.textContent = `Episodio ${currentEp}`;
        }
    }

    if (serverList) serverList.innerHTML = '<div class="loading">Obteniendo servidores…</div>';
    if (window.PlayerKit) PlayerKit.showLoading('');
    const ph = document.getElementById('placeholderMessage');
    if (ph) ph.style.display = 'none';

    episodeNavBusy = true;
    if (nextBtn) nextBtn.classList.add('pk-busy');
    if (prevBtn) prevBtn.classList.add('pk-busy');
    const navDone = () => {
        if (requestId !== videoRequestId) return;
        // Un respiro mínimo para que un doble toque no salte dos episodios
        setTimeout(() => {
            if (requestId !== videoRequestId) return;
            episodeNavBusy = false;
            if (nextBtn) nextBtn.classList.remove('pk-busy');
            if (prevBtn) prevBtn.classList.remove('pk-busy');
        }, 600);
    };

    try {
        const data = await getVideoLinks(currentSlug, episodeNumber);
        // Si mientras tanto se eligió otro episodio, esta respuesta ya no vale
        if (requestId !== videoRequestId) return;
        navDone();
        // Dejar listo el siguiente mientras se ve este
        setTimeout(() => { if (requestId === videoRequestId) prefetchEpisode(parseInt(episodeNumber) + 1); }, 2500);

        if (data.success && data.servers.length > 0) {
            // La página puede sustituir updateServerButtons; si devuelve true
            // ya se encargó de elegir y cargar el servidor (idioma/favorito).
            if (!updateServerButtons(data.servers)) changeServer(data.servers[0].name, data.servers[0].url);
        } else {
            if (serverList) serverList.innerHTML = '<div class="loading">No hay servidores para este episodio.</div>';
            setPlaceholder('Sin servidores', 'Este episodio aún no tiene enlaces. Prueba otro episodio o vuelve más tarde.');
        }
    } catch (error) {
        if (requestId !== videoRequestId) return;
        navDone();
        console.error('Error fetching video servers:', error);
        if (serverList) serverList.innerHTML = '<div class="loading">Error al cargar servidores.</div>';
        setPlaceholder('Error de conexión', 'No se pudieron obtener los servidores. Recarga la página.');
    }
}

function updateServerButtons(servers) {
    const serverList = document.querySelector('.server-list');
    if (!serverList) return;
    serverList.innerHTML = '';

    servers.forEach(server => {
        const btn = document.createElement('button');
        btn.className = 'server-btn';
        btn.textContent = server.name;
        btn.onclick = () => changeServer(server.name, server.url);
        serverList.appendChild(btn);
    });
}

function changeServer(serverName, url) {
    const videoPlayer = document.getElementById('videoPlayer');
    const placeholderMessage = document.getElementById('placeholderMessage');

    if (placeholderMessage) placeholderMessage.style.display = 'none';

    if (window.PlayerKit) {
        PlayerKit.load(url, serverName);
    } else if (videoPlayer) {
        videoPlayer.style.display = 'block';
        videoPlayer.src = url;
    }

    document.querySelectorAll('.server-btn').forEach(btn => {
        btn.classList.toggle('active', (btn.dataset.name || btn.textContent) === serverName);
    });
}

function renderEpisodes(episodes) {
    const episodesList = document.getElementById('episodesList');
    if (!episodesList) return;

    episodesList.innerHTML = '';
    const existingSelector = document.querySelector('.range-selector');
    if (existingSelector) existingSelector.remove();

    if (episodes.length <= 24) {
        renderEpisodeChunk(episodes);
    } else {
        const rangeSelector = document.createElement('div');
        rangeSelector.className = 'range-selector';
        const chunkSize = 24;
        const totalChunks = Math.ceil(episodes.length / chunkSize);

        for (let i = 0; i < totalChunks; i++) {
            const start = i * chunkSize;
            const end = Math.min(start + chunkSize, episodes.length);
            const chunk = episodes.slice(start, end);
            const firstEp = chunk[0].number;
            const lastEp = chunk[chunk.length - 1].number;

            const btn = document.createElement('button');
            btn.className = 'range-btn';
            btn.textContent = `${firstEp} - ${lastEp}`;
            if (i === 0) btn.classList.add('active');

            btn.onclick = () => {
                document.querySelectorAll('.range-btn').forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                renderEpisodeChunk(chunk);
            };
            rangeSelector.appendChild(btn);
        }
        episodesList.parentElement.insertBefore(rangeSelector, episodesList);
        renderEpisodeChunk(episodes.slice(0, chunkSize));
    }
}

function renderEpisodeChunk(chunk) {
    const episodesList = document.getElementById('episodesList');
    episodesList.innerHTML = '';
    chunk.forEach(ep => {
        const btn = document.createElement('button');
        btn.className = 'episode-btn';
        btn.innerHTML = `<i class="fas fa-play"></i> Episodio ${ep.number}`;
        btn.onclick = () => fetchVideoLinks(ep.number);
        episodesList.appendChild(btn);
    });
}

function showHome() {
    if (mainContent) mainContent.style.display = 'block';
    if (playerView) playerView.style.display = 'none';
    window.scrollTo(0, 0);
}
