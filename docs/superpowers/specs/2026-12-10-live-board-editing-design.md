# Live board editing on production

Date: 2026-12-10. Status: draft, waiting for approval.

## Intent

Today the roadmap (`/next` board, `/roadmap`, home summary) can only be edited under
`pnpm dev`, and a change reaches no-plan.app only after commit, push and the FTP deploy.
The owner wants to update the board **from any device (phone included) with no build or
deploy**. Only the owner edits; everyone else keeps the read-only view.

## Goals

- Log in on the live site from any device and use the same create / edit / drag / Ship
  build tools that `/next` and `/roadmap` already have under `pnpm dev`.
- Changes are visible to all visitors on their next page load, with no deploy.
- Only someone with the password can write.

## Non-goals

- More than one editor, roles, or audit history.
- Real-time sync between open tabs (the existing reload-on-focus and conflict check are enough).
- Keeping `src/data/roadmap.json` in git automatically in step with the live data.

## Anti-goals

- Any secret (password, hash, signing key) in this public repo or in the client bundle.
- Relying on a hidden URL for security: the entrance can be hidden, the gate cannot.
- Losing an edit silently, or one device overwriting another's newer change.
- A deploy wiping the live data.

## Constraints

- Static site on Hostinger shared hosting with PHP (already used by `api/feedback.php`);
  no database, no Node on the server. FTP account home is `domains/no-plan.app/`, web root
  is `public_html/`, and the deploy only writes inside `/public_html/`.
- Pages are pre-rendered at build time and hydrated; server and first client render must
  match, so live data can only replace the bundled list in an effect after hydration.
- Hostinger's CDN sits in front: API responses must send `Cache-Control: no-store`.
- `.htaccess` already serves real files as-is, so `/api/roadmap.php` needs no rewrite rule.

## Approaches considered

- **A. Hidden entrance + password + session cookie (chosen).** A password box behind a
  hidden entrance; PHP checks it against a hash stored outside the web root and sets a
  signed, HttpOnly cookie. Works on any device; costs one login per device.
- **B. Secret link with a long key.** No login screen, but whoever gets the link (screenshot,
  browser sync, a paste) has full access. Rejected as too easy to leak.
- **C. Data in a third-party tool (e.g. a Google Sheet).** No auth code, but it throws away
  the board's drag / ship tools and adds a dependency. Rejected.

The owner picked A.

## Design

### Storage (server)

- Live data: `domains/no-plan.app/roadmap-data/roadmap.json`, i.e. one level above
  `public_html`, so neither the web nor the FTP deploy can reach it. Same `{ "items": [...] }`
  shape as `src/data/roadmap.json`.
- Config: `domains/no-plan.app/roadmap-config.php`, created once by hand (hPanel File Manager),
  returning `['password_hash' => '...', 'session_key' => '<64 random hex>']`. Never in git.
- Version = sha1 of the file's bytes, the same rule the dev store uses.
- Writes take an exclusive `flock`, re-check the version, write to a temp file and `rename`.
- **Seeding:** if the live file doesn't exist yet, GET returns `{ ok, items: null, version: "none" }`.
  The page then keeps the bundled list; the first save with `baseVersion: "none"` creates the file.

### Endpoint: `public/api/roadmap.php`

| Request | Auth | Result |
|---|---|---|
| `GET` | none | `{ ok, items, version }` (public: the roadmap is already public) |
| `POST ?action=login` `{ password }` | none | sets cookie, `{ ok }`; `401 bad_password`; `429 rate_limited` |
| `POST ?action=logout` | cookie | clears cookie |
| `GET ?action=session` | cookie | `{ ok, editor: true/false }` |
| `PUT` `{ items, baseVersion }` | cookie | `{ ok, version }`, `409 conflict`, `422 invalid_roadmap`, `401 unauthorized` |

- Same-origin check on every write (same rule as `feedback.php`: `Origin`, when present,
  must be `no-plan.app` / `www.no-plan.app`).
- Login rate limit: 5 failed attempts per visitor per 15 min, 30 per hour globally, reusing
  the hashed-IP limiter pattern from `feedback.php`. Password checked with `password_verify`.
- Cookie `np_editor`: `expiry.HMAC-SHA256(expiry, session_key)`, `HttpOnly; Secure;
  SameSite=Strict; Path=/api/`, 30 days. Changing `session_key` logs every device out.
- Validation mirrors `validateRoadmap` in `src/lib/roadmap.js` (statuses, title ≤ 120,
  note ≤ 500, build only on released items, version and date formats, unique ids), plus a
  1 MB body cap. A shared fixture of valid/invalid payloads keeps the JS and PHP rules in step.
- All responses: `Content-Type: application/json`, `Cache-Control: no-store`, `nosniff`.

### Client

- `useRoadmap` gets a production mode: on mount it fetches `GET /api/roadmap.php` and, if
  items come back, replaces the bundled list (in an effect, so hydration still matches).
  This applies to `/next`, `/roadmap` and the home summary.
- Editing: the existing editable hook is reused with the endpoint chosen by environment
  (`/__roadmap` under `pnpm dev`, `/api/roadmap.php` in production). The ordered save chain,
  conflict reload and rollback stay as they are; `401` becomes "Logged out: log in again".
- The `import.meta.env.DEV` guards in `Board.jsx` / `Roadmap.jsx` become "dev, or logged in
  as editor". The editing UI ships in the production bundle (acceptable: it holds no secret,
  and every write is checked server-side).
- **Entrance:** `/next?edit` (also `/roadmap?edit`) shows a small password form; a session
  check on load turns editing on automatically for a device that's already logged in.
  A "Log out" link sits next to the editing tools. No new route, so no `.htaccess` /
  `routes.js` change. Nothing on the public pages links to it.
- Error copy for the new codes lives next to the existing roadmap messages.

### Dev

- `pnpm dev` keeps writing `src/data/roadmap.json` through the existing `/__roadmap` store,
  with no login. Production login can't be exercised locally (no PHP on the dev Mac); the
  PHP gets unit-style checks where possible and a manual test on production.

### Setup and tooling

- `pnpm roadmap:hash` prints a `password_hash`-compatible bcrypt hash and a random
  `session_key` to paste into `roadmap-config.php`.
- `pnpm roadmap:pull` downloads the live list into `src/data/roadmap.json`, so the owner can
  refresh the git snapshot (used by crawlers and as the fallback) when they want to.
- Docs: CLAUDE.md "Roadmap and board" section rewritten (production is now editable,
  where the data and config live, how to rotate the password).

## Owner decisions

- Approach A (password + cookie).
- Edit from any device, no build or deploy.

## Calls I made (check these)

- Entrance at `/next?edit` rather than a new `/debug` route: no routing changes, and it
  opens straight onto the board.
- `GET` is public, since the roadmap is already public on the site.
- 30-day login per device.
- Crawlers and the pre-rendered HTML see the git snapshot, not live data; `roadmap:pull`
  refreshes it by hand.
- Built on top of `feat/roadmap-board` (the board isn't on `main` yet).

## Left to the builder

- Exact markup and styling of the login form (follow `noplan.css`).
- How to share the validation fixture between `node:test` and PHP checks.

## Revision (2026-12-10, after review)

The password is no longer chosen by the owner: `pnpm roadmap:hash` generates 24 random bytes and
the config stores its SHA-256. With a password that can't be guessed, the failed-login limit was
removed (reviews showed every form of it either could be bypassed or let strangers lock the owner
out), and PBKDF2 was replaced by a single SHA-256 so floods of guesses cost the server nothing.
The live-list GET carries a `?t=` cache-buster in case Hostinger's CDN ignores `no-store`.
