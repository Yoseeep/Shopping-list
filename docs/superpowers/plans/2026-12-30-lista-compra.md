# Lista de la compra Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Shared shopping list for any family: Google sign-in, groups, reusable product history with photos and per-store prices.

**Architecture:** One Cloudflare Worker (TypeScript) serves `/api/*`; static assets serve a no-build JS front end. D1 holds everything. The Mercadona catalogue is stored as ~150 compact JSON chunks refreshed by cron one file at a time, and searched in the browser.

**Tech Stack:** Workers, D1, rate-limit binding, WebCrypto, vitest + @cloudflare/vitest-pool-workers, puppeteer-core for browser checks.

**Spec:** documento de diseño del proyecto

## Global Constraints

- UI copy in Spanish. Mobile first, 44px targets, 16px inputs.
- Workers Free: 10 ms CPU, 50 subrequests, 100 bound params per query, 2 MB per row.
- No passwords, no Google secret, no stored email. Store Google `sub` and display name only.
- Invitations expire after 7 days and can be revoked. Prices older than 60 days look faded.
- Every `/api/f/:family/*` route checks membership first; a non-member gets 404.
- Cookies `__Host-`, HttpOnly, Secure, SameSite=Strict. Tokens stored only as SHA-256.
- Mutations require same Origin and `application/json` (photos: image/jpeg|png|webp by magic bytes).
- User text reaches the DOM only through `textContent`.

## Review Focus

- A product or photo id from another family used inside your own family's URL -> 404, nothing changes.
- Undoing "bought" after someone re-added the same thing -> quantities merge, no error.
- The only admin leaves or deletes the account -> the oldest member becomes admin; an empty group is deleted.
- Two people tap the same item as bought at once -> both succeed, one state.
- Names with accents, `<script>`, 200+ characters or only spaces -> searchable, inert, or a clear error.

## Tasks

### Task 1: Accounts
**Files:** `src/index.ts` (router, headers, origin check), `src/auth.ts`, `src/db.ts`, `migrations/0001_init.sql`, `test/auth.test.ts`
**Produces:** `verifyGoogle(credential, clientId, nonce): Promise<{sub,name}>`; `requireUser(req, env): Promise<User>`; `HttpError(status, message)`
- [ ] Tests: valid token signs in; wrong aud, iss, exp, nonce, signature, `alg:none` -> 401; foreign Origin -> 403; logout and "close all" kill sessions; DB holds only hashes
- [ ] Implement, run, commit

### Task 2: Groups and invitations
**Files:** `src/families.ts`, `test/families.test.ts`
**Consumes:** `requireUser`. **Produces:** `requireMember(env, familyId, userId, admin?)`
- [ ] Tests: create, invite, accept, expired/revoked/used-up invite -> 410; member cannot invite or remove -> 403; outsider -> 404; admin handover; account deletion
- [ ] Implement, run, commit

### Task 3: List, history, prices, photos
**Files:** `src/list.ts`, `src/photos.ts`, `test/list.test.ts`
- [ ] Tests: add new, re-add increments, buy, undo with merge, edit price/place, cross-family ids -> 404, photo type and size limits, limits on text
- [ ] Implement, run, commit

### Task 4: Mercadona catalogue
**Files:** `src/catalog.ts`, `scripts/seed-catalog.mjs`, `test/catalog.test.ts`
**Produces:** `compact(categoryJson): Row[]`, row = `[id, name, cents, format, photoFile]`; `refreshNext(env)`
- [ ] Tests: compact maps price and photo; bad upstream leaves old chunk untouched
- [ ] Implement, seed, commit

### Task 5: Front end
**Files:** `public/index.html`, `public/app.js`, `public/style.css`, `public/_headers`, `public/privacidad.html`, `public/manifest.webmanifest`, `public/icon.svg`
- [ ] Screens: sign-in, groups, list by person, list by store, add, product sheet, group settings
- [ ] Browser check at 390px with two users, `<script>` names, zero CSP errors

### Task 6: Attack pass and deploy
- [ ] Automated attack script against the running app; fix findings
- [ ] Deploy, seed catalogue, check live headers and sign-in
