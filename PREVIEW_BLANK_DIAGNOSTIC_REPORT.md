# DIAGNOSTIC REPORT — GOOGLE AI STUDIO PREVIEW BLANK WHITE / REFUSED TO CONNECT

**Project:** CBT RAYZEN v1.0.0 — ZENPRO for Education (Internal Engine v9.3.0)  
**Creator & Copyright:** © 2026 Maher Zen. All Rights Reserved.  
**License:** ZENPRO Education License Version 1.1 (2026)  
**Target Preview URL:** `https://ais-dev-djbq7sh2thxhnujsa3bpoa-627528668279.asia-southeast1.run.app`  
**Diagnostic Mode:** Strictly Read-Only (0 source, config, dependency, header, or database modifications)

---

## 1. Root Cause Summary

**Status:** **ESTABLISHED WITH DIRECT EVIDENCE**

The blank white screen and browser error:

```text
ais-dev-djbq7sh2thxhnujsa3bpoa-627528668279.asia-southeast1.run.app refused to connect
```

are caused by **conflicting HTTP framing security headers emitted by the Express application (`server.ts` + `server/services/rateLimitUtils.ts`)**, specifically a **Phase 10.1 regression** that added `Content-Security-Policy: ...; frame-ancestors 'self'; ...` to every HTTP response.

### Exact Technical Mechanism

1. Google AI Studio Preview renders the running application (`https://ais-dev-djbq7sh2thxhnujsa3bpoa-627528668279.asia-southeast1.run.app`) inside a cross-origin `<iframe>` hosted on Google AI Studio (e.g., `https://aistudio.google.com`).
2. The container's built-in Nginx reverse proxy (`/etc/nginx/nginx.conf`, listening on `0.0.0.0:8080`, proxying to `http://localhost:3000`) intentionally adds a `Content-Security-Policy` header permitting Google AI Studio origins to frame the app:
   ```http
   Content-Security-Policy: frame-ancestors 'self' https://aistudio.google.com https://makersuite.google.com ...;
   ```
   However, Nginx does **not** strip upstream `Content-Security-Policy` or `X-Frame-Options` headers (`proxy_hide_header` is not configured).
3. Simultaneously, the Express server in `server.ts` (lines 115–128) calls `buildContentSecurityPolicy(isProdMode)` from `server/services/rateLimitUtils.ts` (lines 99–125) and sets **both**:
   - `X-Frame-Options: SAMEORIGIN`
   - `Content-Security-Policy: default-src 'self'; ...; frame-ancestors 'self'; base-uri 'self'; form-action 'self'`
4. Consequently, every HTML response leaving the Preview proxy carries **two `Content-Security-Policy` headers** plus `X-Frame-Options: SAMEORIGIN`:
   - Header #1 (from Express): `frame-ancestors 'self'`
   - Header #2 (from Nginx): `frame-ancestors 'self' https://aistudio.google.com ...`
5. Under **W3C Content Security Policy Level 3**, when multiple `Content-Security-Policy` headers are present on a response, the browser enforces the **intersection (logical AND)** of all policies — every policy must be satisfied independently. Nginx's broader header **cannot relax** Express's stricter `frame-ancestors 'self'`.
6. Because the embedding parent (`https://aistudio.google.com`) is cross-origin relative to `https://ais-dev-djbq7sh2thxhnujsa3bpoa-627528668279.asia-southeast1.run.app`, Chromium immediately blocks the iframe response with `net::ERR_BLOCKED_BY_RESPONSE`, navigates the iframe to `chrome-error://chromewebdata/`, and displays a blank white frame / `<host> refused to connect` **before any HTML is parsed or React initializes**.

### Why Preview Worked Prior to Phase 10.1 (Despite `X-Frame-Options: SAMEORIGIN`)

- Prior to Phase 10.1, `server.ts` sent `X-Frame-Options: SAMEORIGIN` **without** sending a `Content-Security-Policy` header.
- Nginx's `Content-Security-Policy: frame-ancestors 'self' https://aistudio.google.com ...` was therefore the **only** CSP header on the response.
- Under **W3C CSP3 Section 7.7.1**, modern browsers (Chromium, Firefox, Safari) **ignore `X-Frame-Options`** whenever a `Content-Security-Policy` header containing a `frame-ancestors` directive is present.
- Once Phase 10.1 introduced Express's own `Content-Security-Policy` containing `frame-ancestors 'self'`, Chromium had to satisfy **both** CSP headers, causing `frame-ancestors 'self'` to reject `https://aistudio.google.com` immediately.

---

## 2. Supporting Evidence

| Check | Observation | Conclusion |
|---|---|---|
| Process table (`ps aux`) | Express + Vite dev server (`PID 3296`, `tsx server.ts --port 3000 --host 0.0.0.0`), Nginx (`PIDs 5, 13–16`), and `control-plane-api` (`PID 6`) are all active | Application and proxy servers are running normally |
| Health check (`GET http://localhost:3000/api/health`) | `HTTP/1.1 200 OK` — `{"status":"ok","product":"CBT RAYZEN","productVersion":"1.0.0","brand":"ZENPRO for Education","internalVersion":"9.3.0","schemaVersion":13,"uptimeSeconds":382}` | Backend & SQLite database are healthy |
| Direct HTML check (`GET http://localhost:3000/`) | `HTTP/1.1 200 OK`, `Content-Type: text/html`, 1,362 bytes (`<div id="root"></div>`, `/@vite/client`, `/src/main.tsx`) | Vite SPA middleware is serving normally |
| Local Nginx proxy (`GET http://localhost:8080/`) | `HTTP/1.1 200 OK`, returns **two** `Content-Security-Policy` headers (`frame-ancestors 'self'` from Express + `frame-ancestors 'self' https://aistudio.google.com ...` from Nginx) plus `X-Frame-Options: SAMEORIGIN`; `/var/log/nginx/error.log` is `0` bytes | Nginx proxy is healthy, but Express's `frame-ancestors 'self'` overrides Nginx's framing allowlist via CSP intersection |
| Public endpoint check (`curl -I https://ais-dev-...run.app/`) | `HTTP/2 302` from Google Frontend (`server: Google Frontend`) redirecting to `/__cookie_check.html` with `Set-Cookie: __SECURE-aistudio_auth_flow_may_set_cookies=true; ...` | Cloud Run ingress & TLS are reachable and functioning |
| Direct headless Chromium (`http://localhost:3000` & `http://localhost:8080`) | React mounts cleanly (`#root` `innerHTML.length = 11069`, Setup Wizard rendered), **0 console errors**, **0 warnings**, **0 failed network requests** across all 85–87 requests (including `/_aistudio-iframe.js`, `/api/setup/status`, `/api/school/settings`) | Frontend bundle, Vite, React, CSS, and API calls have zero runtime defects |
| Cross-origin iframe reproduction in headless Chromium (`https://aistudio.google.com` framing `https://ais-dev-...run.app/` with verbatim `:8080` headers) | Frame navigates to `chrome-error://chromewebdata/` (blank white), network request fails with `net::ERR_BLOCKED_BY_RESPONSE`, console logs: `Framing 'https://ais-dev-djbq7sh2thxhnujsa3bpoa-627528668279.asia-southeast1.run.app/' violates the following Content Security Policy directive: "frame-ancestors 'self'". The request has been blocked.` | **Exact empirical reproduction of the reported failure** |

---

## 3. Server Status

### Running Processes (`ps aux`)

| PID | Process | Role | Status |
|---|---|---|---|
| `1` | `/bin/bash ./start.sh` | Container entrypoint | Running (`Ss`) |
| `5`, `13`–`16` | `nginx: master` + 4 worker processes (`nginx/1.22.1`) | AI Studio Cloud Run reverse proxy & auth bridge (`:8080` -> `localhost:3000`) | Running (`S`), `error.log` = 0 bytes |
| `6` | `/app/control-plane-api/control-plane-api --listen-addr=:8000 --app-dir=/app/applet --default-app-port=3000` | AI Studio dev lifecycle & control plane | Running (`Sl`) |
| `3271` | `npm run dev --port 3000 --host 0.0.0.0` | Dev launcher | Running (`Sl`) |
| `3283` / `3284` | `tsx server.ts --port 3000 --host 0.0.0.0` | TypeScript runtime wrapper | Running (`S`/`Sl`) |
| `3296` | `/usr/local/bin/node ... server.ts --port 3000 --host 0.0.0.0` | Combined Express backend + Vite middleware SPA server | Running (`Sl`), healthy (`uptimeSeconds: 382`) |

### Relevant Environment Variables

- **Active Express/Vite Node process (`PID 3296`, `/proc/3296/environ`, non-secret subset):**
  - `NODE_ENV=development`
  - `PORT=3000`
  - `HOST=0.0.0.0`
  - `DISABLE_HMR=true`
  - `APP_URL=https://ais-dev-djbq7sh2thxhnujsa3bpoa-627528668279.asia-southeast1.run.app`
  - `K_SERVICE=ais-dev-djbq7sh2thxhnujsa3bpoa`
- **Container shell environment (Cloud Run outer container):**
  - `PORT=8080` (Nginx Cloud Run ingress port; `control-plane-api` passes `PORT=3000` specifically to the app process)
  - `K_REVISION=ais-dev-djbq7sh2thxhnujsa3bpoa-00001-pld`
  - `CLOUD_RUN_TIMEOUT_SECONDS=3600`

### Startup, Build & Runtime Health

- **Frontend dev server:** Running inside Express via Vite `middlewareMode: true` (`server.ts:224–232`).
- **Backend Express server:** Running and answering `/api/health`, `/api/setup/status`, and `/api/school/settings` with `200 OK`.
- **Build errors:** None (TypeScript `tsc --noEmit` and `vite build` both verified clean with 0 errors).
- **Runtime exceptions:** None observed in Express or browser runtime.
- **Nginx proxy errors:** None (`/var/log/nginx/error.log` is 0 bytes).

---

## 4. Actual Listening Ports (`ss -tlnp`)

| Interface & Port | Process | Purpose |
|---|---|---|
| `0.0.0.0:3000` | `node` (`PID 3296`, `server.ts`) | Express API + Vite SPA dev middleware |
| `*:24678` | `node` (`PID 3296`, Vite internal) | Vite dev server secondary socket |
| `0.0.0.0:8080` | `nginx` (`PIDs 5, 13–16`) | Cloud Run HTTP ingress & reverse proxy to `http://localhost:3000` |
| `*:8000` | `control-plane-api` (`PID 6`) | Internal AI Studio control plane API |
| `127.0.0.1:59366` | `control-plane-api` (`PID 6`) | Ephemeral loopback IPC socket |

---

## 5. Actual HTTP Response Headers

### 5.1 Direct Express + Vite (`GET http://localhost:3000/`)

```http
HTTP/1.1 200 OK
X-Content-Type-Options: nosniff
X-Frame-Options: SAMEORIGIN
Referrer-Policy: strict-origin-when-cross-origin
Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()
Content-Security-Policy: default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; img-src 'self' data: blob:; connect-src 'self' ws: wss:; frame-ancestors 'self'; base-uri 'self'; form-action 'self'
Vary: Origin
Content-Type: text/html
Cache-Control: no-cache
Etag: W/"552-6FutiRCCwLTUXmSHsujMDcSifn4"
```

### 5.2 Express Behind HTTPS Proxy (`GET http://localhost:3000/` with `X-Forwarded-Proto: https`)

Same as 5.1, **plus**:

```http
Strict-Transport-Security: max-age=31536000; includeSubDomains
```

### 5.3 Through Container Nginx Preview Proxy (`GET http://localhost:8080/`)

```http
HTTP/1.1 200 OK
Server: nginx/1.22.1
Content-Type: text/html
Transfer-Encoding: chunked
Connection: keep-alive
Vary: Accept-Encoding
X-Content-Type-Options: nosniff
X-Frame-Options: SAMEORIGIN
Referrer-Policy: strict-origin-when-cross-origin
Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()
Content-Security-Policy: default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; img-src 'self' data: blob:; connect-src 'self' ws: wss:; frame-ancestors 'self'; base-uri 'self'; form-action 'self'
Vary: Origin
Cache-Control: no-cache
Content-Security-Policy: frame-ancestors 'self' https://aistudio.google.com https://makersuite.google.com https://aistudio.corp.google.com https://aistudio-prod.corp.google.com https://aistudio-preprod.corp.google.com https://aistudio-staging.corp.google.com https://aistudio-autopush.corp.google.com https://aistudio-dev.corp.google.com https://aistudio-internal.corp.google.com https://aistudio-preprod-internal.corp.google.com https://aistudio-staging-internal.corp.google.com https://aistudio-autopush-internal.corp.google.com https://aistudio-dev-internal.corp.google.com https://localhost.corp.google.com:26001;
```

### 5.4 Public Cloud Run Endpoint (`HEAD https://ais-dev-djbq7sh2thxhnujsa3bpoa-627528668279.asia-southeast1.run.app/` unauthenticated)

```http
HTTP/2 302
content-type: text/html
set-cookie: __SECURE-aistudio_auth_flow_may_set_cookies=true; Path=/; Secure; SameSite=None; Domain=ais-dev-djbq7sh2thxhnujsa3bpoa-627528668279.asia-southeast1.run.app; Partitioned; Max-Age=60;
location: /__cookie_check.html?return_url=https%3A%2F%2Fais-dev-djbq7sh2thxhnujsa3bpoa-627528668279.asia-southeast1.run.app%2F
content-security-policy: frame-ancestors 'self' https://aistudio.google.com https://makersuite.google.com ...;
server: Google Frontend
```

*(Note: Once the browser completes the AI Studio auth cookie check, Nginx proxies `/` to `http://localhost:3000`, producing the exact header set in Section 5.3 plus `Strict-Transport-Security` because Cloud Run GFE forwards `X-Forwarded-Proto: https`.)*

### 5.5 Per-Header Audit

| Header | Observed Value | Blocks AI Studio Preview Embedding? | Explanation |
|---|---|---|---|
| `Content-Security-Policy` (`frame-ancestors`) | **Effective intersected policy:** `frame-ancestors 'self'` (from Express `Content-Security-Policy` #1) **AND** `frame-ancestors 'self' https://aistudio.google.com ...` (from Nginx `Content-Security-Policy` #2) -> **effective result: `'self'` only** | **YES — PRIMARY CAUSE** | Under W3C CSP3, multiple `Content-Security-Policy` headers are intersected. Express's `frame-ancestors 'self'` rejects `https://aistudio.google.com` regardless of Nginx's allowlist header. |
| `X-Frame-Options` | `SAMEORIGIN` (set in `server.ts:120`) | **CONFLICTS WITH PREVIEW ORIGIN (Secondary / Legacy)** | `SAMEORIGIN` only allows framing by `https://ais-dev-...run.app` itself, NOT `https://aistudio.google.com`. Modern browsers ignore `X-Frame-Options` when a valid CSP `frame-ancestors` directive is present (which is why Preview worked before Phase 10.1), but older user agents or responses lacking `frame-ancestors` would still be blocked by `X-Frame-Options: SAMEORIGIN`. |
| `Content-Type` | `text/html` (for `/`), `application/json; charset=utf-8` (for `/api/health`), `application/javascript` (for `/_aistudio-iframe.js`) | No | Proper MIME types returned with `X-Content-Type-Options: nosniff`. |
| `Strict-Transport-Security` | `max-age=31536000; includeSubDomains` (only when `req.secure` or `X-Forwarded-Proto: https`) | No | `ais-dev-...run.app` is served over valid HTTPS; HSTS does not block HTTPS framing. |
| `Cross-Origin-Resource-Policy` | *Not sent* | No | Absent; no CORP blocking occurs. |
| `Cross-Origin-Opener-Policy` | *Not sent* | No | Absent; no COOP blocking occurs. |

---

## 6. Browser Console Errors

### 6.1 Direct Top-Level Access (`http://localhost:3000/` and `http://localhost:8080/`)

- **Errors:** `0`
- **Warnings:** `0`
- **Info messages (1):**
  ```text
  [INFO] %cDownload the React DevTools for a better development experience: https://react.dev/link/react-devtools
  ```
- **React Initialization:** Succeeds fully (`#root` `innerHTML.length = 11069`, title `"CBT RAYZEN - Satuan Pendidikan"`, Setup Wizard rendered cleanly, Nginx-injected `/_aistudio-iframe.js` loads with 0 CSP violations).

### 6.2 Cross-Origin Iframe Embedding (`https://aistudio.google.com` -> `https://ais-dev-...run.app/` with verbatim `:8080` headers)

- **Errors (`1`):**
  ```text
  [ERROR] Framing 'https://ais-dev-djbq7sh2thxhnujsa3bpoa-627528668279.asia-southeast1.run.app/' violates the following Content Security Policy directive: "frame-ancestors 'self'". The request has been blocked.
  ```
- **Stage of Failure:** **Before HTML parsing and before React initializes.** The browser aborts the iframe document navigation upon receiving the HTTP response headers and loads `chrome-error://chromewebdata/` instead of the application HTML.

---

## 7. Failed Network Requests

### 7.1 Direct Top-Level Access (`http://localhost:3000/` and `http://localhost:8080/`)

- **Failed requests:** `0`
- **Static & module requests:** 84 (on `:3000`) / 85 (on `:8080`, including `/_aistudio-iframe.js?v=659ba4cc`) — all returned `200 OK` / `304 Not Modified`.
- **API requests:**
  - `GET /api/setup/status` -> `200 OK`
  - `GET /api/school/settings` -> `200 OK`
- **CORS / Mixed-content errors:** `0`.

### 7.2 Cross-Origin Iframe Embedding (`https://aistudio.google.com` -> `https://ais-dev-...run.app/`)

- **Failed request (`1`):**
  ```text
  https://ais-dev-djbq7sh2thxhnujsa3bpoa-627528668279.asia-southeast1.run.app/ => net::ERR_BLOCKED_BY_RESPONSE
  ```
- No subresources (CSS, JS modules, Vite client, API requests) are ever requested because the top-level iframe document response is rejected by the browser's CSP `frame-ancestors` check.

---

## 8. Relevant Source Files & Phase 10.1 / 10.2 Regression Assessment

### Relevant Files

| File | Lines | Role in This Issue |
|---|---|---|
| `server.ts` | `115–128` | Applies `X-Frame-Options: SAMEORIGIN` and `Content-Security-Policy: defaultCsp` globally on every Express response |
| `server/services/rateLimitUtils.ts` | `99–125` | `buildContentSecurityPolicy(isProduction)` unconditionally appends `"frame-ancestors 'self'"` in both production (`line 108`) and development (`line 121`) |
| `server/tests/phase10_1_public_readiness.test.ts` | `278–294` | Unit test verifying `buildContentSecurityPolicy(true)` includes `"frame-ancestors 'self'"` |
| `vite.config.ts` | `1–23` | Clean; `DISABLE_HMR` and Vite plugins have no conflict with Preview |
| `.env.example` | `1–47` | Currently defines `PORT`, `APP_URL`, `TRUST_PROXY`, etc., with no option to allowlist trusted framing ancestors |
| `/etc/nginx/nginx.conf` *(container runtime, read-only)* | `50–96` | Proxies `0.0.0.0:8080` -> `http://localhost:3000`, injects `/_aistudio-iframe.js`, and appends `Content-Security-Policy: frame-ancestors 'self' https://aistudio.google.com ...;` without hiding upstream CSP/XFO headers |

### Phase 10.1 vs. Phase 10.2 Regression Analysis

- **Phase 10.1 (`Public Repository Readiness, Security & Privacy Hardening`) — DIRECTLY RESPONSIBLE:**
  - `PHASE_10_1_REPORT.md` (line 59) and `CHANGELOG.md` (line 22) document that Phase 10.1 introduced `buildContentSecurityPolicy()` and the `Content-Security-Policy` header in `server.ts`, adding `frame-ancestors 'self'` in both production and development modes.
- **Phase 10.2 (`XLSX Security Advisory Resolution & Spreadsheet Hardening`) — NOT RESPONSIBLE:**
  - Phase 10.2 did not modify `server.ts`, `server/services/rateLimitUtils.ts`, `vite.config.ts`, or any global HTTP framing/CSP headers. Its changes were scoped to spreadsheet parsing/export (`spreadsheetEngine.ts`, 5 services, spreadsheet API routes, 3 file-input components, and tests/docs).

---

## 9. Origin Classification

| Layer | Implicated? | Finding |
|---|---|---|
| **HTTP Security Headers (Application Code — Phase 10.1)** | **YES (Primary Cause)** | `server.ts:120,123` + `server/services/rateLimitUtils.ts:108,121` emit `Content-Security-Policy: ... frame-ancestors 'self'` and `X-Frame-Options: SAMEORIGIN` unconditionally, even in non-production AI Studio Preview mode. |
| **Preview Infrastructure / Reverse Proxy** | **Contributing Architecture (Expected Behavior)** | Nginx (`:8080`) is reachable and healthy, and intentionally adds `Content-Security-Policy: frame-ancestors 'self' https://aistudio.google.com ...`, assuming the upstream app does not send a narrower `frame-ancestors` policy. |
| **Server Startup / Ports / Binding** | **No** | Express + Vite is listening on `0.0.0.0:3000`, Nginx on `0.0.0.0:8080`, `control-plane-api` on `:8000`; zero startup errors. |
| **Frontend Runtime (React / Vite / CSS / API)** | **No** | Loads cleanly with 0 console errors and 0 failed network requests on direct access. |

---

## 10. Recommended Minimal Fix (Not Applied — Read-Only Diagnostic)

Keep the **production default 100% locked down** (`frame-ancestors 'self'` and `X-Frame-Options: SAMEORIGIN`) for all school LAN, standalone, and Cloudflare Tunnel deployments, while allowing **strictly scoped, explicit framing origins** only in non-production AI Studio Preview or via explicit opt-in configuration:

1. **Extend `buildContentSecurityPolicy` in `server/services/rateLimitUtils.ts`:**
   - Add an optional `extraFrameAncestors: string[] = []` parameter (validated to strict `https://` origins only — **never** allow `*`, `http:`, or wildcards).
   - Construct `frame-ancestors 'self'` when `extraFrameAncestors` is empty, or `frame-ancestors 'self' ${extraFrameAncestors.join(' ')}` when non-empty.
2. **Determine allowed preview ancestors conservatively in `server.ts`:**
   - Support an optional `CSP_FRAME_ANCESTORS` environment variable (space- or comma-separated `https://` origins, empty by default in `.env.example`).
   - Additionally, **only when `!isProdMode` (`NODE_ENV !== 'production'`)** AND the runtime environment explicitly identifies Google AI Studio Preview (`APP_URL` matching `^https://ais-(dev|pre)-[a-z0-9-]+-[0-9]+\.[a-z0-9-]+\.run\.app$`), automatically include the exact trusted Google AI Studio host origins:
     - `https://aistudio.google.com`
     - `https://makersuite.google.com`
   - Set `X-Frame-Options: SAMEORIGIN` whenever `extraFrameAncestors.length === 0` (which covers **100% of production school deployments**). Only omit `X-Frame-Options` when explicit `extraFrameAncestors` are active so `Content-Security-Policy: frame-ancestors 'self' https://aistudio.google.com ...` is the authoritative policy without legacy header conflict.
3. **Preserve & extend unit tests (`server/tests/phase10_1_public_readiness.test.ts`):**
   - Keep the existing assertion that `buildContentSecurityPolicy(true)` defaults to `frame-ancestors 'self'`.
   - Add tests verifying that invalid origins (such as `*`, `http://...`, or injected `;` directives) are rejected by the `extraFrameAncestors` sanitizer, while valid `https://aistudio.google.com` is emitted cleanly when explicitly passed.

---

## 11. Potential Security Impact of the Proposed Fix

- **Production School Deployments (`NODE_ENV=production`, LAN / Cloudflare Tunnel):** **Zero security reduction.** Because `CSP_FRAME_ANCESTORS` defaults to empty and automatic Preview detection is strictly disabled when `NODE_ENV=production` (and absent outside `ais-dev-*`/`ais-pre-*` Cloud Run URLs), production installations continue emitting both `X-Frame-Options: SAMEORIGIN` and `Content-Security-Policy: ...; frame-ancestors 'self'`, preserving full clickjacking protection.
- **Google AI Studio Preview (`NODE_ENV=development` on `ais-dev-*.run.app`):**
  - Framing is **never** opened globally (no `*` wildcard, no `http:` origins, no removal of `frame-ancestors`).
  - Only explicitly enumerated Google AI Studio HTTPS origins (`https://aistudio.google.com`, `https://makersuite.google.com`) can frame the dev preview — matching the exact trust boundary already enforced by the AI Studio Nginx proxy (`user_auth_verification.lua` + Nginx `frame-ancestors`).
  - Arbitrary third-party websites remain completely blocked from clickjacking the preview instance.
- **Directive Injection Risk (Mitigated):** Any value supplied via `CSP_FRAME_ANCESTORS` must be strictly validated with `new URL(origin)` checking `protocol === 'https:'` and rejecting whitespace, semicolons, paths, or wildcard tokens (`*`) so environment misconfiguration cannot inject arbitrary CSP directives.
