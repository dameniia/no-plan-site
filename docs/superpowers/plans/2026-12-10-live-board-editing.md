# Live board editing Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the owner log in on no-plan.app from any device and edit the roadmap (`/next`, `/roadmap`, home summary) with no build or deploy.

**Architecture:** A PHP endpoint (`public/api/roadmap.php`) stores the live list in a JSON file above `public_html` and guards writes with a password and an HMAC-signed cookie; its config (password hash, session key) lives above `public_html` too and is never in git. A small client module (`src/lib/roadmapApi.js`) talks to either that endpoint or the existing dev store, and `useRoadmap` becomes one hook for dev and production: it loads live items after hydration and turns editing on when the server says the visitor is the editor. `/next?edit` and `/roadmap?edit` show a login form.

**Tech Stack:** React 18, Vite 5, PHP 8.1+ on Hostinger (no framework, no database), Node `crypto` for the hash tool, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-10-live-board-editing-design.md`

## Changes from the spec (decided while planning)

- **Password hash format:** PBKDF2-SHA256 (`pbkdf2$sha256$<iterations>$<salt hex>$<hash hex>`), not bcrypt. Node has PBKDF2 built in and PHP has `hash_pbkdf2`, so no new dependency; bcrypt would need one in Node.
- **Editor flag rides on `GET`:** `GET /api/roadmap.php` returns `{ ok, items, version, editor }`, instead of a separate `?action=session` call.
- **Save is `POST ?action=save`,** not `PUT`, because some shared-hosting setups block `PUT`. The dev store accepts both.

## Global Constraints

- No secret (password, hash, `session_key`) in the repo or the client bundle. `roadmap-config.php` and the live `roadmap.json` live in `domains/no-plan.app/` (one level above `public_html`).
- `pnpm` only. No new dependencies. Tests run with `pnpm test` (`node --test`).
- Named exports, PascalCase components, PropTypes on components with props, lowercase CSS file names.
- Monochrome `--np-*` palette, hard corners (`--np-r-sm`, `--np-r`), ink borders, no accent colour.
- Server and first client render must match: read `window.location`, cookies and live data only in effects.
- Every endpoint response: `Content-Type: application/json; charset=utf-8`, `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`.
- Write requests: `Origin`, when present, must have host `no-plan.app` or `www.no-plan.app` (same rule as `feedback.php`).
- Cookie `np_editor`: `HttpOnly; Secure; SameSite=Strict; Path=/api/`, valid 30 days.
- Login rate limit: 5 failed attempts per visitor per 15 min, 30 failed attempts per hour globally.
- Body cap 1,000,000 characters. Validation rules are those of `validateRoadmap` in `src/lib/roadmap.js` (title 1–120 after trim, note ≤ 500, known status, unique ids, build only and always on released, build `^\d+(\.\d+){0,2}$`, `updated` `YYYY-MM-DD`).
- No PHP on the dev Mac: PHP is verified on production only (Task 8).

## Review Focus

1. **Wrong password / expired cookie mid-edit.** A save that gets `401` rolls back to the last saved list, shows "You're logged out. Log in again to keep editing." and turns editing off; it must not leave the page in an edited-but-unsaved state (Task 4 test `saveItems maps 401 to unauthorized`; Task 5 hook handling).
2. **Live file not created yet.** First visit after deploy: `GET` returns `items: null, version: "none"`; pages keep the bundled list, and the first save with `baseVersion: "none"` creates the file. A save with `"none"` when the file *does* exist is a `409` (Task 3 PHP, Task 4 test `getRoadmap keeps null items`, Task 8 check).
3. **Two devices editing.** Phone saves, then laptop (loaded earlier) saves: laptop gets `409`, reloads and shows the conflict message, as in dev today (Task 3 PHP version check under `flock`; Task 8 check).
4. **Endpoint unreachable or returning HTML** (CDN error page, PHP fatal). Public pages silently keep the bundled list; editing shows "Couldn't save. Check your connection and try again." (Task 4 tests `getRoadmap returns null on HTML` and `saveItems maps network failure to error`).
5. **Phone use.** HTML5 drag doesn't work on touch screens; on a phone, moving a card is done via the card's edit form (status select). The login form and the edit form must be usable at 375 px wide (Task 6 manual check).

---

### Task 1: Password hash tool

**Files:**
- Create: `scripts/roadmap-hash.js`
- Test: `scripts/roadmap-hash.test.js`
- Modify: `package.json` (script `"roadmap:hash": "node scripts/roadmap-hash.js"`)

**Interfaces:**
- Produces: `hashPassword(password: string, { salt?: Buffer, iterations?: number }) -> string` in format `pbkdf2$sha256$<iterations>$<salt hex>$<hash hex>`, default 600000 iterations, 16-byte random salt, 32-byte key. `verifyPassword(password: string, stored: string) -> boolean`. `newSessionKey() -> string` (64 hex chars). Run as a script: prompts for the password (no echo, asked twice), prints a ready-to-paste `roadmap-config.php` body.

- [ ] **Step 1: Write the failing tests**

```js
test("hashPassword produces the documented format", () => {
  const h = hashPassword("secret", { salt: Buffer.alloc(16, 1), iterations: 1000 });
  assert.match(h, /^pbkdf2\$sha256\$1000\$[0-9a-f]{32}\$[0-9a-f]{64}$/);
});
test("verifyPassword accepts the right password and rejects others", () => {
  const h = hashPassword("secret", { iterations: 1000 });
  assert.equal(verifyPassword("secret", h), true);
  assert.equal(verifyPassword("Secret", h), false);
  assert.equal(verifyPassword("secret", "garbage"), false);
});
test("known vector matches PHP hash_pbkdf2", () => {
  // php -r 'echo hash_pbkdf2("sha256","secret",hex2bin(str_repeat("01",16)),1000,64);'
  const h = hashPassword("secret", { salt: Buffer.alloc(16, 1), iterations: 1000 });
  assert.equal(h.split("$")[4], "b3b47371a14cd2002d72420cd9619439a7a66861360664c4b423b9e079581f53");
});
test("newSessionKey is 64 hex chars and differs each call", () => {
  assert.match(newSessionKey(), /^[0-9a-f]{64}$/);
  assert.notEqual(newSessionKey(), newSessionKey());
});
```

(The known vector pins the parameters `roadmap.php` uses: SHA-256, 32-byte key, i.e. `hash_pbkdf2(..., 64)` hex chars.)

- [ ] **Step 2: Run `pnpm test`** — expected: the new tests FAIL (module not found).
- [ ] **Step 3: Implement** with `crypto.pbkdf2Sync`, `crypto.randomBytes`, `crypto.timingSafeEqual`; the CLI part runs only when the file is the entry point (`import.meta.url === pathToFileURL(process.argv[1]).href`) and reads the password with `readline` with output muted. Refuse passwords under 12 characters.
- [ ] **Step 4: Run `pnpm test`** — expected: PASS. Run `pnpm roadmap:hash`, enter a test password twice, check the output is a PHP file body: `<?php return ['password_hash' => 'pbkdf2$...', 'session_key' => '<64 hex>'];`
- [ ] **Step 5: Commit** `feat: roadmap:hash tool for the editor password`

### Task 2: Dev store speaks the production protocol

**Files:**
- Modify: `scripts/roadmap-dev-store.js`
- Test: `scripts/roadmap-dev-store.test.js`

**Interfaces:**
- Produces (dev, at `/__roadmap`): `GET` → `{ ok, items, version, editor: true }`; `POST ?action=save` and `PUT` with `{ items, baseVersion }` → same results as today's `PUT`. `POST ?action=login` / `?action=logout` → `{ ok: true }` (no-op).

- [ ] **Step 1: Write failing tests** for an extracted pure helper `routeOf(method: string, url: string) -> "read" | "save" | "login" | "logout" | null`:
  `routeOf("GET","/")==="read"`, `routeOf("PUT","/")==="save"`, `routeOf("POST","/?action=save")==="save"`, `routeOf("POST","/?action=login")==="login"`, `routeOf("POST","/?action=logout")==="logout"`, `routeOf("POST","/")===null`, `routeOf("DELETE","/")===null`.
- [ ] **Step 2: Run `pnpm test`** — FAIL.
- [ ] **Step 3: Implement `routeOf`** and use it in the middleware (`null` → 405). Add `editor: true` to the GET body.
- [ ] **Step 4: Run `pnpm test`** — PASS.
- [ ] **Step 5: Commit** `feat: dev roadmap store accepts the production request shapes`

### Task 3: PHP endpoint

**Files:**
- Create: `public/api/roadmap.php`

**Interfaces:**
- Consumes: hash format from Task 1; validation rules from Global Constraints.
- Produces (production, at `/api/roadmap.php`):
  - `GET` → `200 { ok: true, items: Item[] | null, version: string, editor: boolean }` (`items: null, version: "none"` when the data file doesn't exist).
  - `POST ?action=login` `{ password }` → `200 { ok: true }` + cookie; `401 bad_password`; `429 rate_limited`; `503 not_configured` when the config file is missing.
  - `POST ?action=logout` → `200 { ok: true }`, cookie expired.
  - `POST ?action=save` `{ items, baseVersion }` → `200 { ok: true, version }`; `401 unauthorized`; `409 conflict`; `413 too_large`; `422 invalid_roadmap` with `details: string[]`; `400 invalid_request`; `500 write_failed`.
  - Any other method/action → `405 method_not_allowed`; bad `Origin` on POST → `403 forbidden`.

There is no PHP on the dev Mac, so this task has no automated test; it is verified on production in Task 8. Keep the file self-contained like `feedback.php` (no includes besides the config).

- [ ] **Step 1: Paths and config.** `const BASE = __DIR__ . '/../../';` (from `public_html/api/` up to `domains/no-plan.app/`). Data `BASE . 'roadmap-data/roadmap.json'` (create the folder `0700` on first save). Config `BASE . 'roadmap-config.php'`, loaded with `require` only when needed (login, save, cookie check), `503 not_configured` if missing.
- [ ] **Step 2: Cookie.** Value `"<expiry unix>.<hex hmac>"`, HMAC-SHA256 of the expiry string with `session_key`. Valid when expiry > now and `hash_equals` matches. Set with `setcookie('np_editor', $value, ['expires' => $expiry, 'path' => '/api/', 'secure' => true, 'httponly' => true, 'samesite' => 'Strict'])`.
- [ ] **Step 3: Login.** Rate-limit check first (copy `rate_limited` from `feedback.php`, temp subfolder `noplan-roadmap-login`, count **only failed** attempts: check limit, verify, record on failure). Verify: split the stored hash on `$`, `hash_pbkdf2('sha256', $password, hex2bin($salt), (int)$iter, 64)`, `hash_equals`. Visitor key = first `X-Forwarded-For` entry, else `REMOTE_ADDR` (as in `feedback.php`).
- [ ] **Step 4: Validation.** `validate_roadmap(mixed $items): array` returning error strings with the same rules and wording as `validateRoadmap` (use `mb_strlen` on trimmed title).
- [ ] **Step 5: Save.** Body cap, JSON decode, cookie check (`401`), then open the data file with `fopen(..., 'c+')` + `flock(LOCK_EX)`, read current bytes; current version = `sha1(bytes)` or `"none"` when empty/missing; mismatch → `409`. Validate → `422`. Write `json_encode(['items' => $items], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) . "\n"` to `roadmap.json.tmp`, `rename`, return `sha1` of the written bytes.
- [ ] **Step 6: GET** reads the file (shared lock), returns items/version and `editor` from the cookie check (`false` when config is missing).
- [ ] **Step 7: Check** `pnpm build` copies `dist/api/roadmap.php`. Commit `feat: roadmap API with password login for live editing`.

### Task 4: Client API module

**Files:**
- Create: `src/lib/roadmapApi.js`
- Test: `src/lib/roadmapApi.test.js`

**Interfaces:**
- Produces:
  - `ROADMAP_ENDPOINT` = `import.meta.env?.DEV ? "/__roadmap" : "/api/roadmap.php"` (optional chaining so `node --test` can import it).
  - `getRoadmap(fetchFn = fetch) -> Promise<{ items: Item[] | null, version: string, editor: boolean } | null>` (null on network error, non-2xx, non-JSON or `ok !== true`).
  - `saveItems(items, baseVersion, fetchFn = fetch) -> Promise<{ status: "ok", version } | { status: "conflict" } | { status: "unauthorized" } | { status: "error" }>` via `POST ${ROADMAP_ENDPOINT}?action=save`, `credentials: "same-origin"`.
  - `login(password, fetchFn = fetch) -> Promise<"ok" | "bad_password" | "rate_limited" | "error">`.
  - `logout(fetchFn = fetch) -> Promise<void>`.

- [ ] **Step 1: Write failing tests** with a fake `fetchFn` returning `new Response(...)`:
  - `getRoadmap returns items, version and editor`
  - `getRoadmap keeps null items` (`{ ok:true, items:null, version:"none", editor:false }` → same object)
  - `getRoadmap returns null on HTML` (`new Response("<html>", { status: 200 })`)
  - `saveItems posts to ?action=save with items and baseVersion` (assert URL ends with `?action=save`, method `POST`, parsed body)
  - `saveItems maps 409 to conflict`, `saveItems maps 401 to unauthorized`, `saveItems maps network failure to error` (fetchFn throws)
  - `login maps 401 to bad_password and 429 to rate_limited`
- [ ] **Step 2: Run `pnpm test`** — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run `pnpm test`** — PASS.
- [ ] **Step 5: Commit** `feat: client module for the roadmap API`

### Task 5: One `useRoadmap` for dev and production

**Files:**
- Modify: `src/lib/useRoadmap.js`

**Interfaces:**
- Consumes: Task 4.
- Produces: `useRoadmap() -> { items, editable, error, add, update, remove, move, ship, login, logout }`. `editable` = the last `getRoadmap` said `editor: true` (always true in dev). `login(password) -> Promise<string>` returns an error message or `""`, and on success re-syncs so `editable` turns on. `logout() -> Promise<void>` sets `editable` false.

- [ ] **Step 1:** Replace the local `getRoadmap`/`putItems` with the Task 4 functions. Delete `useReadonlyRoadmap` and the `import.meta.env.DEV` switch; the single hook starts from bundled `data.items`, `editable: false`, and loads live data in the existing mount/focus effect.
- [ ] **Step 2:** In `sync`: when `disk.items === null`, keep the current list and set `versionRef` to `"none"`; set `editable` from `disk.editor`.
- [ ] **Step 3:** In `commit`, handle `unauthorized`: roll back like an error, set `editable` false, message `LOGGED_OUT_ERROR = "You're logged out. Log in again to keep editing."`. Change `SAVE_ERROR` to `import.meta.env.DEV ? "Couldn't save: is pnpm dev running?" : "Couldn't save. Check your connection and try again."`.
- [ ] **Step 4:** `login` error copy: `bad_password` → "Wrong password.", `rate_limited` → "Too many attempts. Try again in 15 minutes.", `error` → "Couldn't reach the server. Try again."
- [ ] **Step 5: Run** `pnpm test && pnpm lint && pnpm build` — all pass; the build's pre-rendered `dist/next.html` still contains the bundled card titles.
- [ ] **Step 6: Commit** `feat: useRoadmap loads live items and edits in production when logged in`

### Task 6: Login form and editing guards on the pages

**Files:**
- Create: `src/components/EditorLogin.jsx`
- Modify: `src/pages/Board.jsx:28-32`, `src/pages/Roadmap.jsx:44-48`, `src/pages/NoPlan.jsx:8,65`, `src/css/roadmap.css`

**Interfaces:**
- Consumes: Task 5's `login`, `logout`, `editable`.
- Produces: `EditorLogin({ onLogin: (password) => Promise<string> })` — a password field (`type="password"`, `autoComplete="current-password"`), a "Log in" button, inline error text; disables the button while waiting.

- [ ] **Step 1:** In `Board.jsx` and `Roadmap.jsx`, replace `import.meta.env.DEV && canEdit` with `canEdit`, and drop the "Literal DEV check" comment.
- [ ] **Step 2:** In both pages, read `?edit` in an effect after mount (`new URLSearchParams(window.location.search).has("edit")`) into state `wantsEdit`. Render `<EditorLogin onLogin={login} />` above the board/list when `wantsEdit && !editable && !import.meta.env.DEV`.
- [ ] **Step 3:** When `editable && !import.meta.env.DEV`, show a "Log out" text button next to the existing editing controls, calling `logout`.
- [ ] **Step 4:** In `NoPlan.jsx`, compute the summary inside the component from `useRoadmap().items` instead of the module-level `summarize(roadmap.items)`, so the home page shows live data after load.
- [ ] **Step 5:** Styles in `roadmap.css` using existing `--np-*` tokens and the form styles `RoadmapItemForm` already uses; no new colours.
- [ ] **Step 6: Manual check** (`pnpm dev`): `/next` still edits as before with no login form; `/next?edit` shows no form in dev. `pnpm build && pnpm preview`: `/next?edit` shows the form (the API is absent there, so logging in shows "Couldn't reach the server. Try again."), and the page doesn't crash. At 375 px wide the form and the card edit form fit without horizontal scrolling.
- [ ] **Step 7: Run** `pnpm lint && pnpm test`, then commit `feat: log in at /next?edit to edit the live board`

### Task 7: `roadmap:pull` and docs

**Files:**
- Create: `scripts/roadmap-pull.js`
- Modify: `package.json` (`"roadmap:pull": "node scripts/roadmap-pull.js"`), `CLAUDE.md` ("Roadmap and board" section), `.gitignore` (add `roadmap-config.php`, belt and braces)

**Interfaces:**
- Produces: `roadmap:pull` fetches `https://no-plan.app/api/roadmap.php`, validates with `validateRoadmap`, writes `src/data/roadmap.json` (2-space JSON + newline). Exits non-zero with a message if items are `null`, invalid, or the request fails, and leaves the file untouched.

- [ ] **Step 1:** Write `scripts/roadmap-pull.js` with an exported `toFileText(body) -> string` (throws on null/invalid items); test it in `scripts/roadmap-pull.test.js`: valid body → JSON text ending in `\n`; `items: null` → throws "No live roadmap yet"; invalid item → throws with the validation detail.
- [ ] **Step 2: Run `pnpm test`** — PASS.
- [ ] **Step 3:** Rewrite CLAUDE.md "Roadmap and board": production is editable at `/next?edit` / `/roadmap?edit`; live data is `domains/no-plan.app/roadmap-data/roadmap.json` and is the source of truth; `src/data/roadmap.json` is the build-time snapshot for crawlers and the fallback, refreshed with `pnpm roadmap:pull`; config `domains/no-plan.app/roadmap-config.php` made with `pnpm roadmap:hash`; change the password by replacing the config (new `session_key` logs every device out); `validate_roadmap` in `roadmap.php` mirrors `validateRoadmap`, change both together.
- [ ] **Step 4: Commit** `feat: roadmap:pull and docs for live board editing`

### Task 8: Set up and verify on production (owner + agent)

Needs the branch merged to `main` (the deploy). The owner does the steps marked **owner**.

- [ ] **Step 1 (owner):** Run `pnpm roadmap:hash`, choose a password of at least 12 characters, and create `domains/no-plan.app/roadmap-config.php` in hPanel File Manager with the printed body (outside `public_html`).
- [ ] **Step 2:** After the deploy, run the `verify-deploy` skill.
- [ ] **Step 3:** `curl -s https://no-plan.app/api/roadmap.php?x=$RANDOM` → `{"ok":true,"items":null,"version":"none","editor":false}`. If you get `500`, or a later save gives `write_failed`, PHP can't write above `public_html`: switch `BASE` to a `public_html/api/roadmap-data/` folder protected by an `.htaccess` `Require all denied`, and redeploy.
- [ ] **Step 4:** `curl -s -X POST 'https://no-plan.app/api/roadmap.php?action=save' -d '{"items":[],"baseVersion":"none"}'` → `401 unauthorized`. `curl -s -X POST -H 'Origin: https://evil.example' 'https://no-plan.app/api/roadmap.php?action=login' -d '{"password":"x"}'` → `403 forbidden`. `curl -s https://no-plan.app/roadmap-config.php` → `404`.
- [ ] **Step 5 (owner):** On a phone, open `/next?edit`, log in, move a card via its edit form → the save goes through; reload on a laptop → the change shows. Edit on the laptop without reloading the phone, then edit on the phone → conflict message and reload.
- [ ] **Step 6:** Wrong password 6 times → the 6th says "Too many attempts".
- [ ] **Step 7:** Run `pnpm roadmap:pull` and check the diff matches the live board.
