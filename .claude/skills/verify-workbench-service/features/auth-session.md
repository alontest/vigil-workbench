# Auth and sessions

Vigil · 鸮巡 is a single-admin workbench. The browser opens `/login`, the admin enters the configured
password, the server sets an HttpOnly session cookie, and every API and SPA route is gated by that
session.

## Sub-features

- `auth-guard-401` answers unauthenticated `/api/*` requests with `401 unauthorized` and no `Set-Cookie`.
- `auth-html-redirect` sends unauthenticated non-API requests to `/login?next=<quoted path>` with `302`.
- `auth-login` accepts `POST /api/v1/auth/login` `{"password": "..."}` with a same-origin header, returns
  `{"authenticated": true}` and sets `vigil_session` (`HttpOnly`, `SameSite=Lax`, `Path=/`; `Secure`
  follows `VIGIL_COOKIE_SECURE`, which the run sets to `false`).
- `auth-session` returns `{"authenticated": true, "lastSeenAt", "idleExpiresAt"}` for a valid cookie and
  refreshes `lastSeenAt`.
- `auth-logout` revokes the token, clears the cookie with `204`, and makes the old token unusable.
- `auth-origin` rejects a login attempt with no same-origin `Origin`/`Referer` with `403 forbidden_origin`.
- `auth-lockout` locks the source IP after 5 consecutive failures in 5 minutes; the next attempt gets
  `429 login_locked` with `Retry-After` and `retryAfterSeconds`.

## How to get to it (user POV)

- Open the service base URL in a browser. An unauthenticated visit to any page redirects to `/login`.
- Enter the admin password on the login page and submit. On success the SPA loads the requested page;
  on failure the page shows the API error message, and after repeated failures a countdown.
- The SPA's `AuthGate` calls `GET /api/v1/auth/session` on load and redirects to `/login` when the
  session is missing or expired.
- Log out from the app; the cookie is cleared and the next request redirects to `/login` again.

## Driving it with verifyctl

Preconditions:

- `verifyctl.sh doctor <run-id>` prints `OK`.
- Start from a logged-out state: remove `<run-dir>/cookies.txt` (`rm .verify/run/<run-id>/cookies.txt`).

- **Guard.** `verifyctl.sh req-anon <run-id> /api/v1/projects` → `401`, body
  `{"code":"unauthorized","message":"未登录或会话已过期。","details":[],"requestId":...}`, no `Set-Cookie`.
- **Redirect.** `verifyctl.sh req-anon <run-id> /sessions` → `302`, `location: /login?next=%2Fsessions`.
- **Login.** `verifyctl.sh login <run-id>` → `login: http 200` and body `{"authenticated":true}`; the
  cookie jar exists and contains `vigil_session`.
- **Session.** `verifyctl.sh req <run-id> /api/v1/auth/session` → `200` with `authenticated`, `lastSeenAt`,
  `idleExpiresAt`.
- **Wrong password.** `verifyctl.sh req-anon <run-id> /api/v1/auth/login -X POST -H 'Origin:
  http://127.0.0.1:<port>' -H 'Content-Type: application/json' --data '{"password":"wrong"}'` → `401`,
  `code=login_failed`, no `Set-Cookie`.
- **Missing origin.** Same request without the `Origin` header → `403`, `code=forbidden_origin`.
- **Logout.** `verifyctl.sh req <run-id> /api/v1/auth/logout -X POST -H 'Origin:
  http://127.0.0.1:<port>'` → `204`; then `/api/v1/auth/session` with the stale cookie -> `401`. The
  helper keeps the old cookie file, so copy it before logout if you want to replay the stale token.
- **Lockout.** Send five wrong logins, then one more. The sixth returns `429 login_locked` with
  `Retry-After`. Reset with
  `verifyctl.sh sql <run-id> "DELETE FROM login_attempt"` so later recipes can log in.
- **Proof.** Save the guard, redirect, login, session, logout and lockout outputs to
  `.verify/evidence/<run-id>/auth-session.txt`.

## Gotchas

- Login is state-changing, so it needs a same-origin `Origin` or `Referer` matching
  `VIGIL_PUBLIC_ORIGIN`; plain `curl` without it fails with `403`. `verifyctl.sh login` adds it.
- The cookie is set by the server in the login response. `req` only reads the jar written by `login`;
  `req-anon` never sends it.
- Lockout is keyed by the hashed client IP in `login_attempt`, not by user, and survives restarts. Clear
  the row when a recipe needs a fresh slate.
- The admin password is the run's throwaway `VIGIL_ADMIN_PASSWORD` from `env.sh`; never print or paste
  it into evidence. `login` prints only the status line and the `{authenticated}` body.
- Logout of an already-revoked token returns `401 unauthorized`; that is the idempotency boundary, not a
  defect.
