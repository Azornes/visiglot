### Security

- **Strict WebView2 Content Security Policy**: replaced `"csp": null` in `src-tauri/tauri.conf.json` with a restrictive production CSP (`script-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`, `form-action 'self'`, `base-uri 'self'`) after moving the startup script from `index.html` into `public/boot.js`. Added a matching `devCsp` for Vite HMR.
