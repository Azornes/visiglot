pub const POINT_PNG_BASE64: &str = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==";
pub const POINT_JPG_BASE64: &str = "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=";

pub fn resolve_url(mode: Option<&str>) -> String {
    match mode {
        Some("docs") => "https://cloud.google.com/vision/docs/drag-and-drop".to_string(),
        Some("local") => {
            let local_path = std::path::PathBuf::from("GoogleFreeVision/1.html");
            if local_path.exists() {
                format!(
                    "file:///{}",
                    local_path.to_string_lossy().replace('\\', "/")
                )
            } else {
                "https://www.gstatic.com/cloud-site-ux/vision/vision.min.html".to_string()
            }
        }
        _ => "https://www.gstatic.com/cloud-site-ux/vision/vision.min.html".to_string(),
    }
}

pub fn get_init_script() -> &'static str {
    r##"
    (function() {
        // Skrypt inicjalizacyjny uruchamia się we wszystkich ramkach, w tym iframe Google reCAPTCHA.
        // Pasek statusu i modyfikacje tworzymy TYLKO w oknie głównym (top frame)!
        // Zapobiega to wstrzykiwaniu podwójnego paska statusu do ramki iframe reCAPTCHA!
        if (window.top !== window) {
            return;
        }

        console.log('[Visiglot reCAPTCHA] Inicjalizacja skryptu w oknie głównym:', window.location.href);

        // Zweryfikowane dane obrazków w formatach PNG i JPEG
        const POINT_PNG_BASE64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==";
        const POINT_JPG_BASE64 = "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=";

        function createPointFile() {
            try {
                const bin = atob(POINT_PNG_BASE64);
                const u8 = new Uint8Array(bin.length);
                for (let i = 0; i < bin.length; i++) {
                    u8[i] = bin.charCodeAt(i);
                }
                return new File([u8], "point.png", { type: "image/png" });
            } catch(e) {
                try {
                    const bin = atob(POINT_JPG_BASE64);
                    const u8 = new Uint8Array(bin.length);
                    for (let i = 0; i < bin.length; i++) {
                        u8[i] = bin.charCodeAt(i);
                    }
                    return new File([u8], "point.jpg", { type: "image/jpeg" });
                } catch(e2) {
                    console.error('[Visiglot reCAPTCHA] Błąd tworzenia pliku obrazka:', e2);
                    return null;
                }
            }
        }

        let isSolved = false;
        function notifySolved(token) {
            const tok = (token || '').trim();
            if (!tok || tok.length < 20) return;
            if (isSolved) return;
            isSolved = true;
            window.__visiglotToken = tok;
            console.log('[Visiglot reCAPTCHA] Rozwiązano reCAPTCHA! Długość tokenu:', tok.length);
            
            // 1. Bezpośrednia zmiana tytułu i hasha URL - backend natychmiast odczytuje to przez CDP
            try {
                document.title = "VISIGLOT_SOLVED:" + tok;
                window.location.hash = "#visiglot_solved=" + encodeURIComponent(tok);
            } catch(e) {}

            try {
                window.top.postMessage({ type: 'VISIGLOT_CAPTCHA_SOLVED', token: tok }, '*');
            } catch(e) {}

            const statusEl = document.getElementById('visiglot-msg');
            if (statusEl) {
                statusEl.textContent = 'Sukces! Zamykanie okna...';
                statusEl.style.color = '#4ade80';
            }

            // Próba zamknięcia okna przeglądarki
            setTimeout(() => {
                try { window.close(); } catch(e) {}
            }, 600);
        }

        function safeAddStyle(id, css) {
            if (document.getElementById(id)) return true;
            const target = document.head || document.documentElement || document.body;
            if (!target) return false;
            try {
                const st = document.createElement('style');
                st.id = id;
                st.textContent = css;
                target.appendChild(st);
                return true;
            } catch(e) {
                return false;
            }
        }

        // =========================================================================
        // TRYB A: BEZPOŚREDNI STANDALONE MODUŁ VISION DEMO (gstatic.com/vision.min.html)
        // =========================================================================
        function setupStandaloneDemo() {
            console.log('[Visiglot reCAPTCHA] Uruchamianie trybu standalone dla vs-app...');

            const demoCss = `
                html, body {
                    background: #191918 !important;
                    color: #e0e0e0 !important;
                    overflow: hidden !important;
                    margin: 0 !important;
                    padding: 38px 0 0 0 !important;
                    width: 100vw !important;
                    height: 100vh !important;
                    box-sizing: border-box !important;
                    display: flex !important;
                    flex-direction: column !important;
                    align-items: center !important;
                    justify-content: center !important;
                    font-family: system-ui, -apple-system, sans-serif !important;
                }
                vs-app {
                    margin: 0 auto !important;
                    padding: 10px !important;
                    width: 100% !important;
                    max-width: 460px !important;
                }
                .dropzone {
                    border-color: #4a5568 !important;
                    background-color: #242424 !important;
                    color: #e2e8f0 !important;
                    cursor: pointer !important;
                }
                #tabs, paper-tabs, vs-landmarks, vs-faces, vs-objects, vs-logos, vs-labels, vs-web, vs-properties, vs-safe-search {
                    display: none !important;
                }
            `;

            setInterval(() => {
                safeAddStyle('visiglot-demo-style', demoCss);

                if (window === window.top && document.body && !document.getElementById('visiglot-status-bar')) {
                    const bar = document.createElement('div');
                    bar.id = 'visiglot-status-bar';
                    bar.style.cssText = 'position:fixed;top:0;left:0;right:0;height:34px;background:#1e1e1e;color:#a8c7fa;font-family:system-ui,-apple-system,sans-serif;font-size:12px;display:flex;align-items:center;justify-content:space-between;padding:0 12px;z-index:2147483647;border-bottom:1px solid #333;box-sizing:border-box;';
                    bar.innerHTML = '<span style="display:flex;align-items:center;gap:6px;"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#60a5fa" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block;vertical-align:middle;"><path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/></svg><b style="color:#e2e8f0;">Visiglot reCAPTCHA</b><span style="color:#666;">•</span><span id="visiglot-msg" style="color:#94a3b8;">Automatyczne wstrzykiwanie obrazka...</span></span><button id="visiglot-refresh" style="background:#2d3748;color:#e2e8f0;border:1px solid #4a5568;padding:2px 8px;border-radius:4px;cursor:pointer;font-size:11px;">Odśwież</button>';
                    document.body.prepend(bar);

                    const refBtn = document.getElementById('visiglot-refresh');
                    if (refBtn) {
                        refBtn.onclick = () => window.location.reload();
                    }
                }
            }, 200);

            let captchaFound = false;
            let attempts = 0;

            function doInject() {
                if (captchaFound || isSolved) return;
                attempts++;

                const vsApp = document.querySelector('vs-app');
                if (!vsApp) {
                    if (attempts < 150) setTimeout(doInject, 100);
                    return;
                }

                if (vsApp.shadowRoot && !vsApp.shadowRoot.querySelector('#visiglot-shadow-style')) {
                    try {
                        const s = document.createElement('style');
                        s.id = 'visiglot-shadow-style';
                        s.textContent = `
                            :host {
                                background: #191918 !important;
                                color: #e0e0e0 !important;
                                margin: 0 auto !important;
                                padding: 8px !important;
                            }
                            .dropzone {
                                background: #242424 !important;
                                border: 2px dashed #4b5563 !important;
                                color: #f3f4f6 !important;
                                cursor: pointer !important;
                            }
                            .dropzone-text, .dropzone-text-mobile {
                                color: #d1d5db !important;
                            }
                            #tabs, paper-tabs {
                                display: none !important;
                            }
                        `;
                        vsApp.shadowRoot.appendChild(s);
                    } catch(e) {}
                }

                const root = vsApp.shadowRoot || vsApp;
                const file = createPointFile();

                const dropzone = root.querySelector('.dropzone');
                if (dropzone && !dropzone._visiglotHooked) {
                    dropzone._visiglotHooked = true;
                    dropzone.addEventListener('click', (ev) => {
                        ev.preventDefault();
                        ev.stopPropagation();
                        triggerInjection(vsApp, file);
                    }, true);
                }

                const isPolymerReady = typeof vsApp.readFile_ === 'function' || typeof vsApp.set === 'function';
                if (!isPolymerReady && !dropzone) {
                    if (attempts < 150) setTimeout(doInject, 100);
                    return;
                }

                triggerInjection(vsApp, file);
                checkCaptchaVisible(vsApp);

                if (!captchaFound && attempts < 150) {
                    setTimeout(doInject, 350);
                }
            }

            function triggerInjection(vsApp, file) {
                console.log('[Visiglot reCAPTCHA] Próba aktywacji w vs-app (próba ' + attempts + ')');

                if (typeof vsApp.readFile_ === 'function' && file) {
                    try {
                        vsApp.readFile_([file]);
                        window.__visiglotInjected = true;
                    } catch(e) {
                        console.warn('[Visiglot reCAPTCHA] vsApp.readFile_ error:', e);
                    }
                }

                try {
                    if (typeof vsApp.set === 'function') {
                        vsApp.set('showCaptcha', true);
                        vsApp.set('showPreview', true);
                        if (file) {
                            vsApp.set('currentFile', file);
                            window.__visiglotInjected = true;
                        }
                    } else {
                        vsApp.showCaptcha = true;
                        vsApp.showPreview = true;
                        if (file) {
                            vsApp.currentFile = file;
                            window.__visiglotInjected = true;
                        }
                    }
                } catch(e) {}

                const root = vsApp.shadowRoot || vsApp;
                const fileInput = root.querySelector('#input') || root.querySelector('input[type="file"]');
                if (fileInput && file) {
                    try {
                        const dt = new DataTransfer();
                        dt.items.add(file);
                        fileInput.files = dt.files;
                        fileInput.dispatchEvent(new Event('change', { bubbles: true }));
                    } catch(e) {}
                }
            }

            function checkCaptchaVisible(vsApp) {
                const root = vsApp.shadowRoot || vsApp;
                const captchaEl = root.querySelector('cloud-demo-captcha') 
                    || document.querySelector('cloud-demo-captcha') 
                    || document.querySelector('iframe[src*="recaptcha"]');
                
                if (captchaEl) {
                    captchaFound = true;
                    const msg = document.getElementById('visiglot-msg');
                    if (msg && !isSolved) {
                        msg.textContent = 'Rozwiąż test reCAPTCHA poniżej...';
                        msg.style.color = '#38bdf8';
                    }
                }
            }

            if (document.readyState === 'loading') {
                document.addEventListener('DOMContentLoaded', doInject);
            } else {
                doInject();
            }

            window.addEventListener('cloud-demo-captcha-solved', (ev) => {
                const t = (ev && ev.detail && (ev.detail.token || ev.detail.response))
                    || (typeof ev.detail === 'string' ? ev.detail : '');
                if (t && t.length > 20) {
                    notifySolved(t);
                }
            }, true);

            setInterval(() => {
                if (isSolved) return;
                try {
                    const vsApp = document.querySelector('vs-app');
                    if (vsApp) {
                        if (!captchaFound) checkCaptchaVisible(vsApp);
                        if (vsApp.captchaToken && vsApp.captchaToken.length > 20) {
                            notifySolved(vsApp.captchaToken);
                            return;
                        }
                    }

                    const root = vsApp && vsApp.shadowRoot ? vsApp.shadowRoot : document;
                    const captcha = root.querySelector('cloud-demo-captcha');
                    if (captcha && captcha.captchaToken && captcha.captchaToken.length > 20) {
                        notifySolved(captcha.captchaToken);
                        return;
                    }

                    const cRoot = captcha && captcha.shadowRoot ? captcha.shadowRoot : root;
                    const tokenEl = cRoot.querySelector('input[name="g-recaptcha-response"], textarea[name="g-recaptcha-response"], #g-recaptcha-response')
                        || document.querySelector('input[name="g-recaptcha-response"], textarea[name="g-recaptcha-response"], #g-recaptcha-response');
                    if (tokenEl && tokenEl.value && tokenEl.value.trim().length > 20) {
                        notifySolved(tokenEl.value.trim());
                        return;
                    }

                    if (typeof grecaptcha !== 'undefined' && grecaptcha.getResponse) {
                        const resp = grecaptcha.getResponse();
                        if (resp && resp.trim().length > 20) {
                            notifySolved(resp.trim());
                            return;
                        }
                    }
                } catch(e) {}
            }, 250);
        }

        // =========================================================================
        // TRYB B: DOKUMENTACJA GOOGLE CLOUD (cloud.google.com/vision/docs/drag-and-drop)
        // =========================================================================
        function setupDocsPage() {
            console.log('[Visiglot reCAPTCHA] Uruchamianie trybu izolacji dla strony Google Docs...');

            const topCss = `
                html, body {
                    margin: 0 !important;
                    padding: 0 !important;
                    width: 100vw !important;
                    height: 100vh !important;
                    overflow: hidden !important;
                    background: #191918 !important;
                    color: #e0e0e0 !important;
                    font-family: system-ui, -apple-system, sans-serif !important;
                }
                header, nav, footer,
                devsite-header, devsite-footer, devsite-book-nav, devsite-toc, devsite-feedback,
                devsite-content-footer, devsite-hats-survey, .devsite-nav, .devsite-banner,
                .devsite-top-section, .devsite-collapsible-section, .devsite-doc-set-nav,
                .devsite-utility-footer, aside, .note, .special, ul, ol, h1, h2, h3, h4,
                #try-it-for-yourself {
                    display: none !important;
                }
                cloudx-demo {
                    position: fixed !important;
                    top: 34px !important;
                    left: 0 !important;
                    width: 100vw !important;
                    height: calc(100vh - 34px) !important;
                    z-index: 2147483640 !important;
                    background: #191918 !important;
                    margin: 0 !important;
                    padding: 0 !important;
                    display: flex !important;
                    align-items: center !important;
                    justify-content: center !important;
                }
                cloudx-demo iframe {
                    width: 100vw !important;
                    height: calc(100vh - 34px) !important;
                    border: none !important;
                    margin: 0 !important;
                    padding: 0 !important;
                    background: #191918 !important;
                }
            `;

            const topTimer = setInterval(() => {
                safeAddStyle('visiglot-top-style', topCss);

                if (window === window.top && document.body && !document.getElementById('visiglot-status-bar')) {
                    const bar = document.createElement('div');
                    bar.id = 'visiglot-status-bar';
                    bar.style.cssText = 'position:fixed;top:0;left:0;right:0;height:34px;background:#1e1e1e;color:#a8c7fa;font-family:system-ui,-apple-system,sans-serif;font-size:12px;display:flex;align-items:center;justify-content:space-between;padding:0 12px;z-index:2147483647;border-bottom:1px solid #333;box-sizing:border-box;';
                    bar.innerHTML = '<span style="display:flex;align-items:center;gap:6px;"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#60a5fa" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block;vertical-align:middle;"><path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/></svg><b style="color:#e2e8f0;">Visiglot reCAPTCHA</b><span style="color:#666;">•</span><span id="visiglot-msg" style="color:#94a3b8;">Ładowanie modułu Vision...</span></span><button id="visiglot-refresh" style="background:#2d3748;color:#e2e8f0;border:1px solid #4a5568;padding:2px 8px;border-radius:4px;cursor:pointer;font-size:11px;">Odśwież</button>';
                    document.body.prepend(bar);

                    const refBtn = document.getElementById('visiglot-refresh');
                    if (refBtn) {
                        refBtn.onclick = () => window.location.reload();
                    }
                }

                const demo = document.querySelector('cloudx-demo');
                if (demo && document.body) {
                    if (demo.parentElement !== document.body) {
                        document.body.prepend(demo);
                    }
                    for (const child of Array.from(document.body.children)) {
                        if (child !== demo && child.id !== 'visiglot-status-bar') {
                            child.style.setProperty('display', 'none', 'important');
                        }
                    }
                    const msg = document.getElementById('visiglot-msg');
                    if (msg && !isSolved) {
                        msg.textContent = 'Rozwiąż test reCAPTCHA poniżej...';
                    }
                }
            }, 50);

            window.addEventListener('message', (ev) => {
                if (ev.data && (ev.data.type === 'VISIGLOT_CAPTCHA_SOLVED' || ev.data === 'recaptcha-solved')) {
                    notifySolved(ev.data.token || '');
                }
            });
        }

        if (window.location.href.includes('vision.min.html') || !!document.querySelector('vs-app')) {
            setupStandaloneDemo();
        } else if (window.top !== window) {
            setupStandaloneDemo();
        } else {
            setupDocsPage();
        }
    })();
    "##
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_resolve_url_docs_mode() {
        assert_eq!(
            resolve_url(Some("docs")),
            "https://cloud.google.com/vision/docs/drag-and-drop"
        );
    }

    #[test]
    fn test_resolve_url_default_mode() {
        assert_eq!(
            resolve_url(None),
            "https://www.gstatic.com/cloud-site-ux/vision/vision.min.html"
        );
        assert_eq!(
            resolve_url(Some("unknown")),
            "https://www.gstatic.com/cloud-site-ux/vision/vision.min.html"
        );
    }

    #[test]
    fn test_point_jpg_base64_structure() {
        assert!(!POINT_JPG_BASE64.is_empty());
        assert!(POINT_JPG_BASE64.starts_with("/9j/"));
        assert_eq!(POINT_JPG_BASE64.len() % 4, 0);
    }

    #[test]
    fn test_point_png_base64_structure() {
        assert!(!POINT_PNG_BASE64.is_empty());
        assert_eq!(POINT_PNG_BASE64.len() % 4, 0);
    }

    #[test]
    fn test_init_script_contains_point_and_handlers() {
        let script = get_init_script();
        assert!(script.contains("POINT_PNG_BASE64"));
        assert!(script.contains("POINT_JPG_BASE64"));
        assert!(script.contains("notifySolved"));
        assert!(script.contains("setupStandaloneDemo"));
        assert!(script.contains("setupDocsPage"));
    }
}
