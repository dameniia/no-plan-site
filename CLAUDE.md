# CLAUDE.md

Marketing site for the **noplan** iOS app, live at https://no-plan.app. Moved here from adameniia.com/noplan (which now 301s to this site). The app itself lives in a separate private repo (`dameniia/no-plan-app`); never copy app code or the licensed exercise drawings into this repo — it is public.

## Commands

```bash
pnpm dev        # Vite dev server
pnpm build      # production build -> dist/
pnpm preview
pnpm lint
```

## Stack and structure

React 18 + React Router 7 + Vite (SWC), pnpm, no TypeScript. `pnpm build` also pre-renders every page to static HTML (`src/entry-server.jsx` + `scripts/prerender.js`, driven by the page list and per-page `<title>`/description in `src/routes.js`) so crawlers and AI agents that don't run JavaScript see the content; `main.jsx` hydrates that markup. Components must therefore render the same on the server and in the browser: touch `window`/`document` only inside effects. `index.html` holds the site's JSON-LD (Organization, WebSite, MobileApplication). Routes (`src/App.jsx`): `/` product page (`src/pages/NoPlan.jsx`), `/feedback` (`src/pages/Feedback.jsx`), `/faq` (`src/pages/Faq.jsx` — answers mirror app facts: min iOS, exercise count, AI providers, what leaves the device; keep in step with the app and `/privacy`), `/privacy` (`src/pages/Privacy.jsx` — the app's privacy policy, linked from the app and App Store Connect; it mirrors `docs/PRIVACY-POLICY.md` in the app repo, so change both together), `/roadmap` (`src/pages/Roadmap.jsx`), `/next` (`src/pages/Board.jsx`) and `/post` (a 1200x627 canvas used to screenshot a LinkedIn post). Styles are global: `src/css/noplan.css` owns the whole palette via `--np-*` variables on `.np-root` (the app's monochrome palette: black and white, no accent colour; links are underlined rather than coloured. Token values mirror `AppColors` in the app repo). The look is deliberately not Apple's: Archivo variable (`@fontsource-variable/archivo`, imported in `main.jsx`) with condensed heavy widths for headings and numbers, hard corners via `--np-r-sm` (4px) and `--np-r` (10px) instead of pills, and ink rules/borders instead of frosted glass and soft shadows; `src/index.css` is only a minimal reset. Hero video and screenshots are hosted on Cloudinary; the app icon and SVGs are in `public/images/`. The site has no links to the portfolio (adameniia.com); keep it that way. The app is live on the App Store as **noplan Fitness** (id `6838410863`, free): `src/lib/appStore.js` holds the link used by the nav CTA, hero, bottom bar, footer and FAQ; the same id is hard-coded in `index.html` (Smart App Banner `apple-itunes-app` meta and the MobileApplication JSON-LD) and `public/llms.txt`.

The product page has a parody "Loved by influencers (who don't exist)" section (`src/components/InfluencerReel.jsx`, personas in `src/data/influencers.js`, portraits in `public/images/influencers/`, generated with Higgsfield). Every persona is fictional and AI-generated: keep the disclosure in the heading and the "AI-generated" badge on every card, keep the quotes obviously over the top, never resemble a real creator or name a competitor, and don't reuse these images outside that labelled section (App Store, ads, `/post`).

Copy that mirrors the app (feature list and tech stack in `NoPlan.jsx`) should be updated when the app's `docs/BACKLOG.md` / roadmap changes; roadmap items live in `src/data/roadmap.json` (see below).

## Roadmap and board

**The live roadmap is edited on the site, with no deploy.** Open `/next?edit` or `/roadmap?edit` on any device and enter the editor password; the login lasts 30 days per device, with "Log out" next to the editing tools. Nothing links to `?edit`; the server checks every save. On phones, move a card through its edit form (status), since HTML5 drag needs a mouse.

- **Live data** is `domains/no-plan.app/roadmap-data/roadmap.json` on the server (one level above `public_html`, so neither the web nor the FTP deploy touches it). It is the source of truth. `public/api/roadmap.php` serves it (`GET`, public) and saves it (`POST ?action=save`, editor cookie only), with login/logout, a same-origin check and a failed-login limit counted before the password check (5 per visitor per 15 min, keyed on the last `X-Forwarded-For` entry, which the CDN adds, and 20 per connecting address, which someone going straight to the origin IP can't fake; no global cap, so nobody can lock the owner out). Each save carries the version the page last loaded; a stale page gets a conflict and reloads.
- **Password and session key** live in `domains/no-plan.app/roadmap-config.php`, never in git. `pnpm roadmap:hash` makes a new random password (keep it in a password manager) and prints the file to paste in through hPanel File Manager; the file holds only the password's SHA-256 and a session key. To change the password, run it again and replace the file; the new `session_key` also logs every device out. Without the file, logging in says editing isn't set up. Don't swap in a human-chosen password: with no attempt limit, only a random one is safe.
- **`src/data/roadmap.json`** is now a snapshot: it is built into the pre-rendered pages (what crawlers see) and shown until the live list loads. Refresh it with `pnpm roadmap:pull`, review the diff and commit. The build fails if it is invalid.
- **Under `pnpm dev`** editing is always on, with no login, and writes `src/data/roadmap.json` through the dev-only `roadmapDevStore` Vite plugin (`scripts/roadmap-dev-store.js`), which speaks the same protocol as `roadmap.php`. Dev edits don't reach the live site.
- **Validation** lives twice: `validateRoadmap` in `src/lib/roadmap.js` and `validate_roadmap` in `roadmap.php`. Change both together; the shared cases in `src/lib/fixtures/roadmap-validation.json` run in `pnpm test` (JS) and `pnpm check:php` (PHP, via WebAssembly PHP through `pnpm dlx`, since PHP isn't installed on the dev Mac). `pnpm test` runs the `node:test` suites.

## Feedback form

`/feedback` posts JSON to `public/api/feedback.php` (deployed to `/api/feedback.php`), which emails **admin@no-plan.app** with PHP `mail()`. Fields: category, message (5-4000 chars), optional email (used as Reply-To). Protections: same-origin check, hidden `website` honeypot, per-visitor (5/h) and global (60/h) rate limits keyed on a hashed IP in the system temp dir. Nothing else is stored. Client logic and error copy live in `src/lib/sendFeedback.js`; the PHP error codes map to those messages, so change both together. Vite's dev server doesn't run PHP (and PHP isn't installed on the dev Mac), so `vite.config.js` has a dev-only `feedbackDevMock` plugin that answers `/api/feedback.php` with the same validation and JSON but only logs the message to the terminal (nothing is emailed; it is not part of the production build). If you change validation rules in `feedback.php`, mirror them in the mock. The real PHP and the email are only exercised on production (a successful test sends a real email to admin@).

## Claude promo relay

`public/api/claude.php` relays the iOS app's Anthropic Messages requests with the owner's key, so the app can offer free Claude. It validates the body (model `claude-sonnet-5-5`, allowed keys only, custom tools only, effort low/medium, `max_tokens` <= 16000, header `X-Noplan-Client: ios/...`), forwards it with server-set `x-api-key` / `anthropic-version` / `anthropic-beta`, and returns Anthropic's status and body unchanged. Own errors are `{"error":{"type":code}}`: 400 `bad_request`, 405 `method_not_allowed`, 413 `bad_request`, 429 `promo_paused_today` / `rate_limited` / `promo_paused_month`, 503 `promo_paused`, 502 `upstream_unreachable`.

- **Stores**: only `promo-data/usage.json` (today's UTC date, dollar spend, per-address call counts keyed on a salted hash, never the raw IP). No prompts, no responses. Resets when the date changes.
- **Paths** (on the server, outside `public_html`): config `domains/no-plan.app/promo-config.php`, data `domains/no-plan.app/promo-data/`. Neither is in the repo or deployed by FTP.
- **Kill switch**: set `'enabled' => false` in `promo-config.php`. Missing or malformed config, or an unopenable data file, also answers 503 `promo_paused` (fails closed). Upstream 401/403 maps to the same, and a "spend limit" error from Anthropic to `promo_paused_month`.
- **Config**: `ANTHROPIC_PROMO_KEY=sk-ant-... pnpm promo:config` prints the file (fresh 64-hex salt, `enabled` false, daily budget 3.30 USD, 150 calls per address per day) to paste in by hand. Use a dedicated key with a monthly spend limit; never commit it.
- **Checks**: `pnpm check:php` runs the pure helpers (`scripts/promo-php-check.php`); `node --test scripts/promo-config.test.js` tests the config script. The routing itself needs a real PHP server and is only exercised on production.

## Deployment (Hostinger FTP — read before touching)

GitHub Actions (`.github/workflows/deploy.yml`) builds and uploads `dist/` on every push to `main`.

- The FTP account is `u103061112.no-plan.app`. Its home is `domains/no-plan.app/` and the web root is `public_html`, so the workflow uses the **absolute** `server-dir: /public_html/`. A relative `public_html/` nests into `public_html/public_html`; `/` writes above the web root. Both report green but nothing changes.
- Host (`FTP_SERVER`) is the bare IP `82.29.87.30`, no `ftp://`. Secrets are per repo: set them in the GitHub UI, or `gh secret set` after `cd`-ing into this repo (`gh` acts on the current repo — it once overwrote personal-site's secrets).
- `ECONNRESET (data socket)` is common and transient: re-run the job once before debugging.
- `public/.htaccess` serves real files as-is, maps the listed routes (`feedback|faq|privacy|post|roadmap|next`) to their pre-rendered `<route>.html`, and answers everything else with a real 404 (body is the pre-rendered `404.html`). It also sends a `Link` header pointing at `/llms.txt` on the homepage. **A new route goes in `src/App.jsx`, `src/routes.js` and that RewriteRule list**, or it 404s on production (the Vite dev server doesn't read `.htaccess`, so it works locally). It also sends `Cache-Control: no-cache` for HTML. `public/robots.txt`, `sitemap.xml` and `llms.txt` list the public pages: update them with the routes too. Hostinger's CDN (`server: hcdn`) previously cached a WordPress placeholder for 7 days; if the plain URL looks wrong but `?x=$RANDOM` is right, purge the cache in hPanel.
- Use the `verify-deploy` skill after every deploy. A workflow change needs a new commit on `main` (re-running an old run replays the old workflow).
- Docs-only commits to `main` also trigger a deploy (a no-op upload).

## Conventions

Named exports for components, PropTypes on components with props, `pnpm` only, PascalCase components, lowercase CSS file names. Branch off `main` for anything beyond a docs tweak.
