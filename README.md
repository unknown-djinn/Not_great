# PlateB

One engine, three checks, run before a student or society pays:

| Check | Question | Where |
|---|---|---|
| **Permission** (Society Desk, headline) | Is it approved by the right person? | `src/lib/rulebook/permission.ts`, `approval.ts` |
| **Time** (Gate-Aware Feasibility) | Will it reach the gate before this hostel block's cutoff? | `src/lib/rulebook/time.ts` |
| **Money** (Budget Guard) | Does it fit the budget or event caps, with a one-tap cheaper swap? | `src/lib/rulebook/budget.ts` |

Plus a **mess-menu photo flow**: upload, digitise, check and edit, save, build a plan (`src/lib/mess/*`).

Next.js 15 (App Router) + TypeScript + Tailwind. Deployable on Vercel with zero config.

> **Honest scope.** Society approvals, the wallet, the receipt pack and refunds are *simulated proposals*; Swiggy MCP has no refund or cancel tool. **No real order is ever placed**: `place_food_order` is not reachable from this app. The UI banner always says whether Swiggy data is live or simulated.

## Run it

```bash
npm install
cp .env.example .env.local     # then set SESSION_SECRET (command is in the file)
npm run dev                    # http://localhost:3000
npm test                       # 137 tests
npm run typecheck
npm run build && npm start     # production mode
```

With no extra keys it runs fully on fixtures (`MOCK_MCP`, `MOCK_OCR`), so it works offline and in tests.

## Try the three demo stories

Sign in as a demo role (switch roles from the footer link at any time).

1. **Society event** (tab "Society event"): as *member*, plan the default 60-person event → read the three checks and the gate timeline → *Send for approval* → switch to *approver* → *Approve* → switch to *treasurer* → *Pay from society wallet (simulated)* → receipt pack. Try "Pretend it's now: 18:50" to see the Time check block.
2. **Late order** (tab "Late order"): pick Tiffin Tales, add Veg Meals, set budget ₹140, time 18:20 → Time warns (tight), Money blocks → *Apply the cheaper swap* → re-checked.
3. **Mess menu** (tab "Mess menu"): upload any JPEG/PNG/WebP (sample menu is returned while `MOCK_OCR` is on) or paste lines like `Mon | Lunch | Dal, Rice` → fix highlighted cells → *Confirm and save* → tick meals you'll skip → *Build my plan*.

The *Rulebook trace* drawer shows every check you ran and your session's rejected uploads and errors.

## Deploy to Vercel

1. Push this folder to a GitHub repo (`.env*` files are git-ignored).
2. On vercel.com: **Add New → Project → import the repo**. Framework is detected as Next.js. Leave build settings alone.
3. **Settings → Environment Variables** (Production and Preview):
   - `SESSION_SECRET` = output of `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`  (**required**)
   - `APP_MODE` = `demo` (or `live`, which refuses to boot without a secret and ignores the simulated clock)
   - `DEMO_LOGIN` = `true` for a hackathon demo; **`false` for anything real people can reach** until real sign-in exists
   - Optional: `SWIGGY_MCP_ACCESS_TOKEN` + `MOCK_MCP=false`, `ANTHROPIC_API_KEY` + `MOCK_OCR=false`
4. **Deploy.** Then verify the headers:
   ```bash
   curl -sI https://YOUR-APP.vercel.app | grep -iE "content-security|x-frame|strict-transport|x-content-type"
   curl -s -o /dev/null -w "%{http_code}\n" https://YOUR-APP.vercel.app/.env             # 404
   curl -s -o /dev/null -w "%{http_code}\n" https://YOUR-APP.vercel.app/api/events        # 401
   ```
5. Keep the repo and the deployment URL private until Swiggy approves sharing (competition rules).

**Vercel caveat:** the in-memory store lives per serverless instance and resets on cold starts, so events and wallet balances can vanish between requests on a busy or idle deployment. Fine for a demo; replace `src/lib/store/index.ts` with a database before real use. The rate limiter has the same per-instance limit.

## Security model (what is and isn't possible)

**You cannot stop someone opening DevTools or "View source".** Everything sent to a browser is readable by whoever receives it, and no trick (disabling right-click, detecting DevTools, obfuscation) changes that; those only annoy honest users. The real defence is to **make sure nothing worth stealing, and nothing that can be abused, is ever sent to the browser, and to assume every request is hostile.** That is what this does:

- **Logic and secrets stay on the server.** The rulebook, planner, session signing, MCP client and vision calls are `server-only`. Verified on the production build: zero server-logic strings, secrets or source maps in the browser JavaScript.
- **The browser can't set prices, roles or hostel blocks.** The server looks up prices from its own catalogue and takes the role and block from the signed session. Unknown JSON fields are rejected (`.strict()` schemas).
- **Sessions:** HMAC-signed, `HttpOnly`, `SameSite=Strict`, `Secure` + `__Host-` prefix in production, constant-time verification, expiry, role re-derived from the server's table.
- **CSRF:** every state-changing request must come from the same origin (`Origin`/`Sec-Fetch-Site` check).
- **Rate limits** per IP and per session on every route (tighter on login and uploads).
- **Body limits** enforced from `Content-Length` *and* while streaming; JSON only; schema-validated with `zod`.
- **Uploads:** magic-byte type detection (not extension or `Content-Type`), 5 MB hard cap, polyglot/markup scan, EXIF/GPS/comment stripping (JPEG, PNG, WebP), images are read once and never stored.
- **Output safety:** all free text is sanitised server-side and escaped again by React.
- **Headers:** per-request nonce CSP with `strict-dynamic` (no inline scripts), `frame-ancestors 'none'`, HSTS, `nosniff`, COOP/CORP, `Referrer-Policy`, `Permissions-Policy`, `X-Robots-Tag: noindex`, `X-Powered-By` removed, source maps off.
- **Probing:** middleware returns an identical 404 for dotfiles, `.env`, `.git`, `.map`, `package.json`, `src/`, `node_modules/` and similar; unsupported HTTP methods on `/api` get 405.
- **Errors:** the browser only ever sees a generic message plus a trace id; details go to a redacted server log. The diagnostics panel shows only your own session's entries.
- **MCP proxy:** a fixed allow-list of read tools; ordering is unreachable; arguments are size-limited; poll interval for tracking is enforced at 10 s.

## Added beyond the brief

Server-side sessions and role enforcement (the spec had roles but no way to establish them) · same-origin CSRF checks · rate limiting · nonce-based CSP and probe-blocking middleware · request-size limits · strict schemas on every route · privacy: sign-out deletes your mess-menu data and diagnostics are per-session · wallet idempotency (paying twice never debits twice) · re-running Time and Money checks on submit and on pay · server-side demo clock limited to ±36 h and ignored in live mode · a gate timeline visual · accessible labels and non-colour status cues · `/api/health` · a PNG/WebP/JPEG metadata stripper with tests · a pasted-text fallback for the mess menu when a photo can't be read · test suite for the security layer and a full API flow test.

## Not implemented (and why)

- **Swiggy OAuth 2.1 + PKCE login flow.** The client takes a bearer token from `SWIGGY_MCP_ACCESS_TOKEN`; the interactive consent flow needs a registered client with Swiggy.
- **Verification against Swiggy's real tool schemas.** Argument and response field names were not available to test against. Live restaurant and menu mapping is best-effort (`normaliseRestaurants`) and falls back to fixtures, visibly, when it doesn't match. Confirm against the Builders Club reference before relying on it.
- **MongoDB.** `MONGODB_URI` is not wired; the store is in-memory (see the Vercel caveat). The store module is the single seam to replace.
- **Real college sign-in.** Demo personas only.
- **Real vision calls are untested.** The Anthropic adapter is written and schema-validated, but needs a key to try; with no key the sample menu is returned and the banner says so.
- **Placing, cancelling or refunding orders**, by design.
- **GST invoices, real payments, a durable wallet ledger.**
- **Distributed rate limiting** (needs Upstash/Vercel KV) and **CAPTCHA/bot protection.**
- **ESLint** isn't configured; TypeScript strict mode, `noUncheckedIndexedAccess` and the test suite are the safety net.
- **Browser-level (Playwright) tests** of the UI flows; the UI is covered by component tests, API-flow tests and a manual walkthrough above.
- **Dependency audit:** run `npm audit` before deploying.

## Layout

```
src/middleware.ts            CSP nonce, probe blocking, method allow-list
src/lib/rulebook/            time, budget, permission, approval, planner, index
src/lib/mess/                validate (magic bytes, strip), schema, digitiser, plan
src/lib/mcp/                 fixtures + Mock / Http / Fallback client, poll gate
src/lib/security/            session, origin, rateLimit, body, guard
src/app/api/*                thin route handlers, all through guard.handle()
src/components/*             Swiggy-style UI
tests/*                      137 tests
```
