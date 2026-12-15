# Beinex User Management: Go REST API + Angular 21

A user-management application built exactly to the assessment brief: a **Go API** (`backend/`) and an **Angular 21** app (`frontend/`)
in one repository. Sign in / sign up, user list with summary counts, search, filters and cursor pagination, full CRUD from side
panels, optimistic concurrency (ETag / `If-Match`), one reusable photo-upload component, Go middleware and Angular guards/interceptors.

> **Proof**: every feature below has a screenshot taken from the **running app** by `scripts/capture_screenshots.py`
> (38 automated end-to-end checks, all passing: [`docs/evidence/e2e-run.txt`](docs/evidence/e2e-run.txt)).
> Test output: [`go-test.txt`](docs/evidence/go-test.txt) (19 Go tests, `-race`) · [`angular-test.txt`](docs/evidence/angular-test.txt) (9 Angular tests).
> File-upload research: [`docs/FILE_UPLOAD_RESEARCH.md`](docs/FILE_UPLOAD_RESEARCH.md).

## Contents
1. [Quick start (under 5 minutes)](#1-quick-start-under-5-minutes) · 2. [Environment variables](#2-environment-variables) · 3. [Technology choices](#3-technology-choices)
4. [Architecture](#4-architecture) · 5. [Requirement → proof](#5-requirement--proof-with-screenshots) · 6. [File-upload research](#6-file-upload-research-summary)
7. [Tests](#7-tests) · 8. [Design decisions](#8-main-design-decisions) · 9. [Left out / improvements](#9-what-was-left-out-and-future-improvements) · 10. [Regenerating screenshots](#10-regenerating-the-screenshots) · 11. [Troubleshooting](#11-troubleshooting)

---
## 1. Quick start (under 5 minutes)
Requirements: **Go 1.25+**, **Node 20.19+ / 22+** and npm. No database to install (in-memory store).

**Terminal 1: API**
```bash
cd backend
cp .env.example .env              # demo values only, never commit .env
set -a; source .env; set +a       # Windows PowerShell: see the note below
go mod download
go run ./cmd/server               # → listening on :8080
```
**Terminal 2: Angular**
```bash
cd frontend
npm ci
npm start                         # → http://localhost:4200  (dev proxy forwards /api → :8080)
```
**Sign in** at http://localhost:4200 with the seeded admin `admin@example.com` / `ChangeMe123` (from `.env`).
Demo manager: `rahul.nair@beinex.com` / `Demo12345`. Anyone who registers becomes a **member**.

PowerShell: `Get-Content .env | % { if ($_ -match '^\s*([^#=]+)=(.*)$') { [Environment]::SetEnvironmentVariable($matches[1], $matches[2]) } }`

Run the tests: `cd backend && go test -race ./...` · `cd frontend && npm test -- --watch=false`

## 2. Environment variables
Read by `backend/internal/config` (no secrets in git; see `backend/.env.example`).

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `8080` | API port |
| `CORS_ORIGIN` | `http://localhost:4200` | The only origin the `CORS` middleware allows |
| `JWT_SECRET` | random per start | HS256 signing key, **≥ 32 chars**. If missing a random one is generated (tokens die on restart) |
| `TOKEN_TTL` | `8h` | Access-token lifetime (Go duration) |
| `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` | empty | Creates the first admin (sign-up only ever creates members) |
| `SEED_DEMO_USERS` | `false` | `true` adds 23 demo users so the list matches the design |

The frontend needs none: it calls `/api/...` on its own origin. `frontend/proxy.conf.json` points the dev server at `localhost:8080`.
In production serve the built app and the API behind one reverse proxy under the same origin.

## 3. Technology choices
The brief explicitly allows `net/http` and an in-memory store. I chose those to keep the assessment self-contained, while retaining a persistence interface so a database implementation can be added without coupling it to the HTTP handlers:

| Brief says | Used | Notes |
|---|---|---|
| Go 1.25+ with Gin, chi **or net/http** | **`net/http`** (Go 1.22+ method/path patterns) | Only third-party Go dependency: `golang.org/x/crypto` (bcrypt). JWT HS256 is ~40 lines of stdlib. Swapping to Gin later only touches `server.go` |
| Any DB **or in-memory store** | In-memory behind a `store.Store` interface | Layered: `api (HTTP) → store (interface) → memory`. A Postgres implementation is a drop-in |
| Angular 21: standalone, signals, Reactive Forms, lazy routes | Exactly that (zoneless, `OnPush`, signal state, `loadComponent`) | Verified building with Angular 21.2 |
| Poppins + Beinex colours | Self-hosted Poppins via `@fontsource/poppins`; tokens from Appendix A3 as CSS variables | Works offline |
| (not specified) | **SCSS with BEM** class names | `styles.scss`: `.panel__head`, `.field--changed` … |

## 4. Architecture
```
backend/
  cmd/server/main.go            wiring, graceful shutdown
  internal/config               env → Config
  internal/model                User entity + validation rules (Appendix A2)
  internal/store                Store interface + in-memory impl (cursor pagination, soft delete, versioning)
  internal/token                HS256 JWT + revocation list
  internal/api                  router, middleware, handlers, upload checks, tests
frontend/src/app
  core/        AuthService, UserService, guards, interceptors, validators, toast/confirm/loading services, models
  shared/      photo-upload, user-avatar, side-panel, multi-select, toast/confirm/progress hosts
  layout/      shell (top bar), forbidden / not-found
  features/    auth (login, register) · users (list page, store, form panel, details panel)
```
**Middleware order** (`server.go`): global `Recovery → RequestID → Logger → CORS`; per route `Auth → RequireRole → BodyLimit → RateLimit`
(only the pieces a route needs; handlers contain none of this logic). Extra: `RequireSelfOrAdmin` for the photo routes.

**API** (all under `/api/v1`, errors always `{"error":{"code","message","fields?"}}`): `POST /auth/register|login|logout`, `GET /auth/me`,
`GET|POST /users`, `GET|PUT|PATCH|DELETE /users/:id`, `PUT|GET|DELETE /users/:id/avatar`, plus one extension `POST /users/:id/restore` (powers **Undo**).

## 5. Requirement → proof (with screenshots)
### Part C, screens
| Requirement (brief §) | Proof |
|---|---|
| **Login** (Fig 1), responsive: brand panel hidden < 820 px (§9) | ![login](docs/screenshots/01-login.png) ![mobile](docs/screenshots/03-login-mobile.png) |
| **Login error**: one message for wrong email *or* password, password cleared + focused (Fig 2) | ![login error](docs/screenshots/02-login-error.png) |
| **Registration** with optional photo and strength meter (Fig 3) | ![register](docs/screenshots/04-register-photo-strength.png) |
| **Registration errors**: email taken, passwords differ, weak password, terms (Fig 4) | ![register errors](docs/screenshots/05-register-errors.png) |
| **User list**: summary counts, search, filters, pagination (Fig 5) | ![list](docs/screenshots/09-user-list.png) ![detail](docs/screenshots/10-user-list-detail.png) |
| **Pagination** (cursor-based) | ![page 2](docs/screenshots/11-pagination-page-2.png) |
| **Filtered** Role = Admin, Manager + Status = Active with Clear (Fig 6a) | ![filtered](docs/screenshots/12-filtered-admin-manager-active.png) |
| **Empty state** repeats the search term (Fig 6b) | ![empty](docs/screenshots/13-empty-state.png) |
| **Read one**: details panel (Fig 7b) | ![details](docs/screenshots/14-details-panel.png) |
| **Create**: Add panel (Fig 7a), client validation, server 422 duplicate-email field error | ![add](docs/screenshots/15-add-panel-empty.png) ![client validation](docs/screenshots/16-add-panel-client-validation.png) ![duplicate](docs/screenshots/17-add-panel-duplicate-email.png) |
| Create with photo → new user **at the top**, toast, counts refreshed | ![filled](docs/screenshots/18-add-panel-filled-with-photo.png) ![created](docs/screenshots/19-created-toast-top-of-list.png) |
| **Unsaved changes** guard: "Discard changes?" (Esc / ✕ / Cancel) | ![discard](docs/screenshots/20-discard-changes-modal.png) |
| **Row menu** with Delete last, in red (Fig 9a) | ![menu](docs/screenshots/21-row-menu-admin.png) |
| **Update**: changed fields marked "Changed" (Fig 8a) | ![changed](docs/screenshots/22-edit-panel-changed-fields.png) |
| **412 conflict** banner, edits kept (Fig 8b); "Reload latest" refreshes untouched fields only | ![412](docs/screenshots/23-edit-conflict-412.png) ![saved](docs/screenshots/24-edit-saved-toast.png) |
| **Activate / Deactivate** via PATCH, with toast | ![activate](docs/screenshots/27-activate-toast.png) |
| **Delete**: confirm modal naming the user, focus on Cancel (Fig 9b) → row removed → toast with **Undo** (Fig 9c) | ![confirm](docs/screenshots/28-delete-confirm-modal.png) ![undo](docs/screenshots/29-deleted-toast-undo.png) |
| **Members** see no Add/Edit/Delete controls | ![member menu](docs/screenshots/07-member-readonly-menu.png) |
| `roleGuard` → `/forbidden` for a member opening `/users/new` | ![forbidden](docs/screenshots/08-member-forbidden.png) |
| `authGuard` → `/login?returnUrl=%2Fusers%2Fnew`, then back after sign-in | ![return](docs/screenshots/06-guard-return-url-manager-add-panel.png) |
| **429 rate limit** on login (6th attempt in a minute) | ![429](docs/screenshots/30-login-rate-limited.png) |

### Photo upload component, the five states of Figure 10 (§11)
| 1 Empty | 2 Dragging over | 3 Uploading (progress) | 4 Done | 5 Rejected |
|---|---|---|---|---|
| ![](docs/screenshots/25a-photo-1-empty.png) | ![](docs/screenshots/25b-photo-2-dragging.png) | ![](docs/screenshots/25c-photo-3-uploading.png) | ![](docs/screenshots/25d-photo-4-done.png) | ![](docs/screenshots/25e-photo-5-rejected.png) |

State 3 was captured with the network throttled to 90 KB/s. In the Edit panel: ![photo in edit panel](docs/screenshots/26-photo-in-edit-panel.png)
(a 1200×1200 noise PNG over 2 MB is rejected: "too large").

### Rules from the brief, checklist
| Brief item | Where | Verified by |
|---|---|---|
| Users REST + status codes, soft delete | `api/users.go`, `store/store.go` | `users_test.go` |
| Server validation, 422 with `fields`, duplicate email is a field error | `model/user.go` | `TestCreateValidationAndDuplicate` |
| Search `q`, filters `role`/`status`, cursor pagination, `X-Total-Count` | `store.List` | `TestListSearchFilterPagination` |
| ETag + `If-Match` → 412 (PUT and PATCH) | `users.go` | `TestPutHonoursIfMatch`, `TestPatchHonoursIfMatch`, screenshot 23 |
| bcrypt, JWT, same 401 for wrong email/password, `me`, `logout` revokes | `auth.go`, `token/jwt.go` | `TestAuthFlow` |
| Middleware: Recovery (clean 500), RequestID, Logger, CORS, Auth, RequireRole, BodyLimit, RateLimit | `middleware.go` | `middleware_test.go` |
| Photo endpoint (bytes-checked type, 2 MB → 413, self/admin only) | `avatar.go` | `TestAvatarLifecycle`, `TestBodyLimit413` |
| Components never read the token/role: use `AuthService` | `core/auth.service.ts` | code search: only `AuthService` touches storage |
| `authGuard`, `guestGuard`, `roleGuard` (CanMatchFn), `unsavedChangesGuard` | `core/guards.ts` | `guards.spec.ts` + screenshots 06, 08, 20 |
| `authInterceptor` (API only), `errorInterceptor` (401 → login, 403/5xx/offline toast, 422 → form), progress bar | `core/interceptors.ts` | code + e2e |
| Reactive Forms with the same rules as the server; 422 under each field; busy labels ("Signing in…", "Adding…") | `core/validators.ts`, components | screenshots 16, 17 |
| `UserService`: list/get/create/replace/patch/remove/uploadAvatar, `If-Match`, `X-Total-Count` | `core/user.service.ts` | `user.service.spec.ts` |

## 6. File-upload research (summary)
Full write-up: [`docs/FILE_UPLOAD_RESEARCH.md`](docs/FILE_UPLOAD_RESEARCH.md). Key findings, all implemented:
* **multipart/form-data** over Base64-JSON (33 % bigger, no progress) and raw bodies; pre-signed URLs are the scale-up path.
* **Never trust the file name or the client `Content-Type`**: detect JPEG/PNG/WebP by **magic bytes**, then prove the header parses (`image.DecodeConfig`; hand-parsed WebP chunk) and check ≥ 128×128. Served back with the detected type + `nosniff`; SVG refused.
* **Limits before parsing**: `Content-Length` pre-check + `http.MaxBytesReader` (covers chunked bodies) → **413**; `ParseMultipartForm(1 MB)` spills big parts to disk.
* **Authorization in middleware** (`RequireSelfOrAdmin`), not in the handler.
* **Browser**: `reportProgress` for the progress bar, `unsubscribe()` to cancel, `dragover.preventDefault()` for drop, hidden accessible `<input type=file>`, validate first but let the server decide.
* **`<img>` cannot send a Bearer header** → photos are fetched as blobs through `HttpClient` and shown from object URLs.

## 7. Tests
| Suite | Count | Covers |
|---|---|---|
| Go `go test -race ./...` | **19** | every CRUD route (create, get, list, PUT, PATCH, DELETE + restore), auth flow, avatar lifecycle, WebP parser, and the middleware proofs: **401, 403, 413, 429 (+Retry-After, window reset), clean 500 (no stack in response, still logged)**, request id, logger fields, CORS preflight/expose headers |
| Angular `ng test` (Vitest) | **9** | `authGuard` (2) and `UserService` with `HttpTestingController` (7: params, X-Total-Count, ETag, If-Match, multipart + progress) |
| End-to-end (Playwright, real app) | **38 checks** | login/register flows, all three guards, role UI, CRUD, 412, undo, photo states, 429 |

## 8. Main design decisions
* **Auth re-checks the account on every request** (user exists, active, current role), so deleting/deactivating someone or changing their role takes effect immediately, not at token expiry.
* **Login timing**: unknown email still performs a bcrypt compare (dummy hash), so the response time doesn't reveal which emails exist.
* **Optimistic concurrency** with `version` as ETag. Photo changes do **not** bump `version`, so uploading a photo never causes a 412 while editing.
* **Undo = soft delete + restore**: `DELETE` really happens (204) and **Undo** calls `POST /users/:id/restore` (extension to the contract). Deleted emails stay reserved so a restore can never collide.
* **Cursor pagination** is keyset-based (created_at, id), so inserts/deletes don't shift pages. The store remembers each page's cursor to support numbered pages and prev/next.
* **Summary cards use the contract only**: four `GET /users?limit=1` calls and the `X-Total-Count` header (no extra endpoint).
* **Routed panels**: `/users/new`, `/users/:id`, `/users/:id/edit` are child routes, so `roleGuard` (CanMatch) and `unsavedChangesGuard` (CanDeactivate) are used for real, and links are shareable.
* **Open-redirect safe**: login only follows a `returnUrl` that starts with `/` and not `//`.
* Added `last_active_at` to the user JSON (needed for the "Last active" column).

## 9. What was left out and future improvements
Honest list (small, so it can be added later without rework):
* **Persistence**: in-memory store, so data resets on restart (Postgres implementation of `store.Store` + migrations is the next step; avatars → object storage).
* **Not implemented because outside the brief's rules**: "Sign in with Microsoft" (button shown disabled), "Forgot password?", e-mail to new users ("New users get an email…": the API creates an unusable random password), Dashboard/Reports/Settings pages (nav items are placeholders).
* **Details panel** "Recent activity" shows only what the API knows (last sign-in, last update, created); the design's role-change history and "updated by <name>" need an audit log. The 412 banner therefore says "Someone else changed…" instead of naming them.
* **Rate limiting** keys on the socket IP (`RemoteAddr`); behind a proxy configure trusted `X-Forwarded-For`. Limits are per process.
* Token revocation list is in memory (needs Redis/DB for multiple instances). Passwords can't be changed after sign-up yet.
* Ideas: audit log, bulk actions, column sorting, CSV export of *all* filtered rows (currently the visible page), a11y audit, i18n, Dockerfile/compose with Postgres, image re-encoding to strip EXIF.
* Verified in this workspace: `go test -race ./...`, `go vet ./...`, clean lockfile install, Angular tests/build, and the Playwright screenshot flow (38/38 checks). `npm audit --omit=dev` reports no production dependency advisories. The full audit reports advisories in Angular 21 build tooling (including one high-severity transitive `tar` advisory); compatible automatic fixes did not resolve all findings, and force-fixing some requires Angular 22, so the assessment-required Angular 21 version is retained.

### Production-readiness assessment (beyond the brief)

The assessment explicitly permits `net/http` and in-memory storage. The choices below satisfy its scope; they are not claims that the demo is production-deployed.

| Area | Included now | Production improvement |
|---|---|---|
| System design | Separated API, model, store interface, token and configuration packages; graceful shutdown and server timeouts. `Store` keeps handlers independent of the in-memory implementation. | Add a PostgreSQL adapter and versioned migrations, database-enforced unique normalized emails, transactions, and indexes matching filters and keyset ordering. Gin is a valid team preference, but is not required for this contract. |
| Testing | Go handler and middleware tests with race detection; Angular guard/service tests; Playwright flow with 38 checks; Go vet. A GitHub Actions workflow runs the repeatable Go and Angular checks. | Add PostgreSQL integration tests, upload/parser fuzz tests, browser tests in CI, and load tests with explicit latency/throughput targets. |
| Security | bcrypt, signed expiring JWTs, account/role re-checks, route-level authorization, request/body limits, rate limits, byte-sniffed image allow-list, and `nosniff`. No real credentials are checked in. | Replace browser-readable local/session-storage tokens with a secure HttpOnly cookie/BFF design plus CSRF protection (or document an XSS/CSP threat model); move rate limits and revocation to shared infrastructure; add key rotation, dependency review, and upload malware scanning/re-encoding. |
| Performance | Cursor pagination, bounded upload bodies, bounded HTTP timeouts, lazy routes, and independent photo fetching. | The memory store scans/sorts the full user set and keeps avatars in process memory. Use indexed PostgreSQL keyset queries, object storage/CDN for photos, then benchmark and profile before adding caches. |
| Technical decisions | The brief permits standard-library `net/http` and memory storage; using them keeps the assessment small while the `Store` interface preserves a database seam. The trade-offs are recorded here rather than presenting unneeded stack changes as requirements. | For a real deployment, replace the custom demo JWT implementation with a maintained, reviewed library and add deployment architecture, observability, backup/restore, and failure-recovery procedures. |

## 10. Regenerating the screenshots
With a **fresh** API process (the script uses the login rate-limit window) and the Angular dev server running:
```bash
pip install playwright && playwright install chromium
python3 scripts/capture_screenshots.py      # writes docs/screenshots/*.png, prints PASS/FAIL for 38 checks
```
**Manual screenshot guide** (if you prefer to take them yourself): browser at 1440×900; sign in as admin; capture in the order of the table in §5; for the five photo states open *Edit user* for a user without a photo, then: (1) nothing selected, (2) drag any image over the box, (3) pick a large PNG with DevTools → Network → throttling "Slow 3G", (4) wait for completion, (5) choose any `.pdf`.

## 11. Troubleshooting
| Symptom | Fix |
|---|---|
| `missing go.sum entry` | run `go mod tidy` in `backend/` once |
| Login says "Too many attempts" | login/register allow 5 requests/min/IP by design; wait a minute |
| Everything signs out after API restart | set a fixed `JWT_SECRET` in `.env` |
| `/api` 404 or network error in the browser | start the API first; use `npm start` (it enables the proxy), not a plain static server |
| Users list empty | set `SEED_DEMO_USERS=true` or add users |
