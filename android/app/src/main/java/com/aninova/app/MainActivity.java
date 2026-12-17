package com.aninova.app;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.util.Log;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.FrameLayout;

import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;
import com.getcapacitor.BridgeWebViewClient;

import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import java.io.BufferedReader;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Actividad principal de AniNova.
 *
 * Además de cargar la web (Capacitor), hace tres cosas que un navegador
 * normal no hace por ti:
 *
 *  1. BLOQUEO DE ANUNCIOS POR DOMINIO: cualquier petición (también las de
 *     dentro de los iframes de los reproductores) a un dominio de la lista
 *     se responde vacía. Lista de partida: res/raw/adblock_hosts.txt;
 *     la app descarga la versión publicada (public/adblock/hosts.txt)
 *     cada 6 horas como mucho, así que se amplía sin recompilar.
 *  2. ESCUDO DENTRO DE LOS REPRODUCTORES: inyecta public/adblock/shield.js
 *     al principio de cada iframe (WebViewCompat.addDocumentStartJavaScript):
 *     anula window.open, cancela enlaces que sacan del reproductor y quita
 *     las capas invisibles del "primer toque abre un anuncio".
 *  3. BLOQUEO DE POP-UPS Y REDIRECCIONES: toda navegación de la página
 *     principal fuera de la app se cancela, salvo unos pocos sitios de
 *     confianza que se abren en el navegador.
 *  4. PANTALLA COMPLETA REAL para el vídeo (apaisado + sin barras).
 */
public class MainActivity extends BridgeActivity {

    private static final String TAG = "AniNova";

    /** Sitios externos que SÍ pueden abrirse (en el navegador del sistema). */
    private static final Set<String> EXTERNAL_ALLOWED = new HashSet<>(Arrays.asList(
        "zonatmo.org", "themoviedb.org", "github.com", "githubusercontent.com", "aninova.netlify.app"
    ));

    /** Fragmentos que delatan un host de publicidad aunque no esté en la lista. */
    private static final String[] AD_HOST_HINTS = {
        "doubleclick", "googlesyndication", "googleads", "adservice", "adserver", "adsystem",
        "popads", "popcash", "popunder", "propeller", "adsterra", "exoclick", "exosrv",
        "juicyads", "hilltopads", "clickadu", "onclick", "trafficjunky", "pushnotif"
    };

    /** Web publicada de la que se descargan la lista y el escudo. */
    private static final String DEFAULT_SITE = "https://aninova.netlify.app";
    private static final long UPDATE_EVERY_MS = 6L * 60 * 60 * 1000;
    private static final String REMOTE_HOSTS_FILE = "adblock_hosts_remote.txt";
    private static final String REMOTE_SHIELD_FILE = "adblock_shield_remote.js";

    /** Se consulta desde hilos de red del WebView: tiene que ser concurrente. */
    private final Set<String> blockedHosts = ConcurrentHashMap.newKeySet();
    private String appHost = "localhost";

    // Estado de la pantalla completa
    private View fullscreenView;
    private android.webkit.WebChromeClient.CustomViewCallback fullscreenCallback;
    private int previousOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        loadBlocklist();

        // Android 15+ dibuja la app por debajo de la barra de estado: con
        // adjustMarginsForEdgeToEdge="auto" (capacitor.config.json) la web
        // queda debajo de la barra, y aquí se pinta esa franja del color de
        // la app con iconos claros (si no, el buscador quedaba bajo la hora
        // y no se podía tocar).
        getWindow().getDecorView().setBackgroundColor(Color.parseColor("#0b0c10"));
        WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        bars.setAppearanceLightStatusBars(false);
        bars.setAppearanceLightNavigationBars(false);

        Bridge bridge = getBridge();
        try {
            String host = Uri.parse(bridge.getAppUrl()).getHost();
            if (host != null) appHost = host.toLowerCase(Locale.ROOT);
        } catch (Exception ignored) { }

        WebView webView = bridge.getWebView();
        WebSettings settings = webView.getSettings();
        // Sin ventanas emergentes: window.open() no crea pestañas nuevas y
        // cualquier intento pasa por shouldOverrideUrlLoading (abajo).
        settings.setSupportMultipleWindows(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setMediaPlaybackRequiresUserGesture(false);

        bridge.setWebViewClient(new AdBlockWebViewClient(bridge));
        webView.setWebChromeClient(new FullscreenChromeClient(bridge));

        installShield(webView);
        updateAdblockInBackground();
    }

    // ------------------------------------------------------------------
    // Escudo dentro de los reproductores (todas las páginas e iframes)
    // ------------------------------------------------------------------
    private void installShield(WebView webView) {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            Log.w(TAG, "Este WebView no permite scripts de inicio: escudo desactivado (el bloqueo por dominio sigue activo)");
            return;
        }
        String script = readText(new File(getFilesDir(), REMOTE_SHIELD_FILE));
        if (script == null || !script.contains("__anvShield")) script = readRaw(R.raw.adshield);
        if (script == null) return;
        script = script.replace("__APP_HOST__", appHost);
        try {
            WebViewCompat.addDocumentStartJavaScript(webView, script, Collections.singleton("*"));
            Log.i(TAG, "Escudo anti-anuncios instalado");
        } catch (Exception e) {
            Log.w(TAG, "No se pudo instalar el escudo", e);
        }
    }

    // ------------------------------------------------------------------
    // Actualización de la lista y del escudo desde la web publicada
    // ------------------------------------------------------------------
    private String siteBase() {
        if (appHost.equals("localhost") || appHost.isEmpty()) return DEFAULT_SITE;
        return "https://" + appHost;
    }

    private void updateAdblockInBackground() {
        final File hostsFile = new File(getFilesDir(), REMOTE_HOSTS_FILE);
        if (System.currentTimeMillis() - hostsFile.lastModified() < UPDATE_EVERY_MS) return;
        final String base = siteBase();
        new Thread(() -> {
            String hosts = download(base + "/adblock/hosts.txt");
            if (hosts != null && hosts.contains("doubleclick.net")) {
                writeText(hostsFile, hosts);
                int before = blockedHosts.size();
                addHosts(hosts);
                Log.i(TAG, "Lista de bloqueo actualizada: +" + (blockedHosts.size() - before) + " dominios");
            }
            // El escudo nuevo se usa a partir del siguiente arranque
            String shield = download(base + "/adblock/shield.js");
            if (shield != null && shield.contains("__anvShield")) {
                writeText(new File(getFilesDir(), REMOTE_SHIELD_FILE), shield);
            }
        }, "adblock-update").start();
    }

    private static String download(String url) {
        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL(url).openConnection();
            conn.setConnectTimeout(8000);
            conn.setReadTimeout(8000);
            conn.setRequestProperty("Cache-Control", "no-cache");
            if (conn.getResponseCode() != 200) return null;
            try (InputStream in = conn.getInputStream()) {
                return readAll(in, 2 * 1024 * 1024);
            }
        } catch (Exception e) {
            Log.i(TAG, "Sin actualización de " + url + ": " + e.getMessage());
            return null;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static String readAll(InputStream in, int max) throws java.io.IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int n;
        while ((n = in.read(buf)) > 0) {
            out.write(buf, 0, n);
            if (out.size() > max) return null;
        }
        return new String(out.toByteArray(), StandardCharsets.UTF_8);
    }

    private String readRaw(int resId) {
        try (InputStream in = getResources().openRawResource(resId)) {
            return readAll(in, 2 * 1024 * 1024);
        } catch (Exception e) {
            return null;
        }
    }

    private static String readText(File f) {
        if (!f.exists()) return null;
        try (InputStream in = new FileInputStream(f)) {
            return readAll(in, 2 * 1024 * 1024);
        } catch (Exception e) {
            return null;
        }
    }

    private static void writeText(File f, String text) {
        try (FileOutputStream out = new FileOutputStream(f)) {
            out.write(text.getBytes(StandardCharsets.UTF_8));
        } catch (Exception e) {
            Log.w(TAG, "No se pudo guardar " + f.getName(), e);
        }
    }

    // ------------------------------------------------------------------
    // Lista de bloqueo
    // ------------------------------------------------------------------
    private void loadBlocklist() {
        String bundled = readRaw(R.raw.adblock_hosts);
        if (bundled != null) addHosts(bundled);
        else Log.w(TAG, "No se pudo leer la lista de bloqueo");
        // La última lista descargada de la web (si la hay)
        String remote = readText(new File(getFilesDir(), REMOTE_HOSTS_FILE));
        if (remote != null) addHosts(remote);
        Log.i(TAG, "Bloqueador: " + blockedHosts.size() + " dominios cargados");
    }

    private void addHosts(String text) {
        try (BufferedReader reader = new BufferedReader(new java.io.StringReader(text))) {
            String line;
            while ((line = reader.readLine()) != null) {
                int hash = line.indexOf('#');
                if (hash >= 0) line = line.substring(0, hash);
                line = line.trim().toLowerCase(Locale.ROOT);
                // Admite también el formato "0.0.0.0 dominio" de las listas hosts
                int space = line.lastIndexOf(' ');
                if (space >= 0) line = line.substring(space + 1);
                if (line.isEmpty() || !line.contains(".") || line.equals(appHost)) continue;
                blockedHosts.add(line);
            }
        } catch (Exception ignored) { }
    }

    /** true si el host (o alguno de sus dominios padre) está bloqueado. */
    private boolean isAdHost(String host) {
        if (host == null || host.isEmpty()) return false;
        host = host.toLowerCase(Locale.ROOT);
        if (isAppHost(host)) return false;

        String h = host;
        while (true) {
            if (blockedHosts.contains(h)) return true;
            int dot = h.indexOf('.');
            if (dot < 0) break;
            h = h.substring(dot + 1);
        }
        for (String hint : AD_HOST_HINTS) {
            if (host.contains(hint)) return true;
        }
        return false;
    }

    private boolean isAppHost(String host) {
        return host != null && (host.equals(appHost) || host.equals("localhost"));
    }

    private static boolean matchesDomain(String host, Set<String> domains) {
        if (host == null) return false;
        String h = host.toLowerCase(Locale.ROOT);
        while (true) {
            if (domains.contains(h)) return true;
            int dot = h.indexOf('.');
            if (dot < 0) return false;
            h = h.substring(dot + 1);
        }
    }

    // ------------------------------------------------------------------
    // WebViewClient: bloqueo de peticiones y de navegaciones
    // ------------------------------------------------------------------
    private class AdBlockWebViewClient extends BridgeWebViewClient {

        AdBlockWebViewClient(Bridge bridge) {
            super(bridge);
        }

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri url = request.getUrl();
            if (url != null && isAdHost(url.getHost())) {
                return new WebResourceResponse("text/plain", "utf-8", new ByteArrayInputStream(new byte[0]));
            }
            return super.shouldInterceptRequest(view, request);
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri url = request.getUrl();
            String scheme = url.getScheme() == null ? "" : url.getScheme().toLowerCase(Locale.ROOT);
            String host = url.getHost();

            // intent://, market://, tg://… (anuncios que abren otras apps): fuera.
            if (!scheme.equals("http") && !scheme.equals("https")) {
                return !scheme.equals("about") && !scheme.equals("blob") && !scheme.equals("data");
            }

            if (isAdHost(host)) return true;

            // Dentro de un iframe (el reproductor): que navegue a su aire.
            if (!request.isForMainFrame()) return false;

            // Página principal: solo la propia app.
            if (isAppHost(host)) return false;

            // Enlaces externos de confianza pulsados por el usuario → navegador.
            if (request.hasGesture() && matchesDomain(host, EXTERNAL_ALLOWED)) {
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, url));
                } catch (ActivityNotFoundException ignored) { }
                return true;
            }

            // Todo lo demás es un pop-up o una redirección publicitaria.
            Log.i(TAG, "Navegación bloqueada: " + host);
            return true;
        }

        @SuppressWarnings("deprecation")
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, String url) {
            Uri uri = Uri.parse(url);
            String host = uri.getHost();
            if (isAppHost(host)) return false;
            return true;
        }
    }

    // ------------------------------------------------------------------
    // WebChromeClient: pantalla completa del vídeo
    // ------------------------------------------------------------------
    private class FullscreenChromeClient extends BridgeWebChromeClient {

        FullscreenChromeClient(Bridge bridge) {
            super(bridge);
        }

        @Override
        public void onShowCustomView(View view, CustomViewCallback callback) {
            if (fullscreenView != null) {
                callback.onCustomViewHidden();
                return;
            }
            fullscreenView = view;
            fullscreenCallback = callback;
            view.setBackgroundColor(Color.BLACK);

            FrameLayout decor = (FrameLayout) getWindow().getDecorView();
            decor.addView(view, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

            previousOrientation = getRequestedOrientation();
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);

            WindowInsetsControllerCompat insets = WindowCompat.getInsetsController(getWindow(), decor);
            insets.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            insets.hide(WindowInsetsCompat.Type.systemBars());
        }

        @Override
        public void onHideCustomView() {
            exitFullscreen();
        }
    }

    private boolean exitFullscreen() {
        if (fullscreenView == null) return false;

        FrameLayout decor = (FrameLayout) getWindow().getDecorView();
        decor.removeView(fullscreenView);
        fullscreenView = null;

        WindowCompat.getInsetsController(getWindow(), decor).show(WindowInsetsCompat.Type.systemBars());
        setRequestedOrientation(previousOrientation);

        if (fullscreenCallback != null) {
            fullscreenCallback.onCustomViewHidden();
            fullscreenCallback = null;
        }
        return true;
    }

    // ------------------------------------------------------------------
    // Botón Atrás: sale de pantalla completa → página anterior → cerrar
    // ------------------------------------------------------------------
    @SuppressWarnings("deprecation")
    @Override
    public void onBackPressed() {
        if (exitFullscreen()) return;
        WebView webView = getBridge().getWebView();
        if (webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }
}
