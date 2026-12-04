---
name: verify-workbench-service
description: Verify the Vigil · 鸮巡 (vigil-workbench) service the way an operator, browser, or API client does — launch an isolated instance with its React SPA, log in, drive the HTTP surface, and prove restart recovery of interrupted AI calls. Use when a change touches workbench startup, migrations, auth, request handling, the SPA host, or `AiGateway.complete`/session-event persistence, and you need evidence from a real running process rather than tests.
---

# Verify the Vigil · 鸮巡 service

Drives `vigil-workbench` (`src/vigil_workbench`, FastAPI + SQLAlchemy + Alembic) as a real process:
`alembic upgrade head` → `python -m vigil_workbench.startup` → `uvicorn` → HTTP requests, SPA responses,
and SQLite reads. `web/dist` is a React 19 SPA served by the same FastAPI app, so build it before you
start when the run covers browser-facing behavior.

## Launch

One-time setup at the repo root:

```bash
uv sync --frozen
cd web && npm ci && npm run build && cd ..
```

Then, with `<run-id>` any label you choose (for example `proof-$(date +%s)`):

```bash
.claude/skills/verify-workbench-service/verifyctl.sh start <run-id>
```

What it does, in order, from an empty data dir:

1. Picks a free loopback port, writes `<repo>/.verify/run/<run-id>/env.sh` with throwaway
   `VIGIL_ADMIN_PASSWORD`, fresh base64 `VIGIL_ENCRYPTION_KEY` / `VIGIL_REPO_TOKEN_KEY` keys,
   `VIGIL_DATABASE_URL=sqlite+aiosqlite:///<run-dir>/data/vigil.db`, `VIGIL_PUBLIC_ORIGIN`, and
   `VIGIL_COOKIE_SECURE=false`.
2. `alembic upgrade head` (log: `<run-dir>/alembic.log`).
3. `python -m vigil_workbench.startup` — the operator self-check (ADR-020). Non-zero exit fails the launch
   (log: `<run-dir>/startup.log`).
4. `uvicorn --factory vigil_workbench.main:create_app` in the background; its PID is in `<run-dir>/uvicorn.pid`
   (log: `<run-dir>/uvicorn.log`).

Ready means usable: the launcher polls `GET /api/v1/__verify_ready` (an unregistered path) until it gets
any HTTP status, then prints `running: pid <pid> url http://127.0.0.1:<port> http 401`. The `401` comes
from the auth guard, which proves the app, middleware and login enforcement are serving.

Re-running `start <run-id>` on the same id is a **restart**: same data dir and port, so startup
recovery runs against the data the previous instance left behind. Run `stop <run-id>` first if the old
process is still alive.

Teardown: `verifyctl.sh stop <run-id>`.

## Doctor

```bash
.claude/skills/verify-workbench-service/verifyctl.sh doctor <run-id>
```

One read-only check that the instance is worth driving. It prints URL, data dir, PID, port owner,
`alembic_version`, the readiness HTTP code, the `X-Request-Id` header, and the SPA response for `/login`,
and exits non-zero unless:

- the recorded PID is alive,
- `lsof -nP -iTCP:<port> -sTCP:LISTEN` shows **our** PID owning the port,
- `alembic_version.version_num` equals `HEAD_REVISION` read live from `src/vigil_workbench/startup.py`
  (currently `0010`; the script never hardcodes it),
- the readiness path returns `401`,
- the response carries a non-empty `X-Request-Id`,
- `GET /login` returns `200 text/html` from `web/dist`.

## Live lane

```bash
cd web && npm run test:e2e:live
```

One reproducible command: builds `web/dist`, starts an isolated instance with `verifyctl.sh start`, and
drives the served SPA with Playwright against the real backend (no mocks, no Vite dev server). The run
covers the knowledge-base import preflight flow and the knowledge-base health panel, writes
`preflight.json`, `import.json`, `health.json` and `summary.json` to `.verify/evidence/<run-id>/`, then
stops the instance on exit, including failure. Traces, videos and screenshots stay in
`.verify/run/<run-id>/playwright/`. `VIGIL_E2E_RUN_ID` overrides the generated run id. The specs live in
`web/e2e/live/`; `web/playwright.config.ts` ignores them so `npm run test:e2e` stays on the Vite lane.

## Drive

- **Login.** `verifyctl.sh login <run-id>` posts the run's admin password to `/api/v1/auth/login` with the
  matching `Origin` header and writes the `vigil_session` cookie jar to `<run-dir>/cookies.txt`.
- **Authenticated HTTP.** `verifyctl.sh req <run-id> <path> [extra curl args]` reuses that cookie jar and
  prints status line, headers and body. Example: `req <run-id> /api/v1/projects`.
- **Unauthenticated HTTP.** `verifyctl.sh req-anon <run-id> <path> [extra curl args]` sends no cookie.
  Use it to prove the `401` guard and the `/login` redirect.
- **SQL.** `verifyctl.sh sql <run-id> "<SQL>"` reads the instance's SQLite file with `sqlite3 -header -column`.
  Example: `sql <run-id> "SELECT call_id,status,error_code FROM ai_call_record"`.
- **Seed an interrupted call.** `verifyctl.sh seed-running <run-id>` inserts a project, provider, model,
  session and one `ai_call_record` with `status='running'` (created 5s ago) into the live DB, and prints
  `session_id=<n> call_id=<n>`. Use it only to reproduce what a killed process leaves behind; it is
  verification scaffolding, not a product path.
- **Restart.** `stop <run-id>` then `start <run-id>`: this is the real user path for startup recovery.

Every write endpoint also enforces same-origin: send `-H "Origin: http://127.0.0.1:<port>"` with `req`
when the cookie path is not enough (the login helper does this for you).

## Evidence

Write proof artifacts to `<repo>/.verify/evidence/<run-id>/`. They survive `stop`.

Proof standards:

- Exercise the real entry point: `python -m vigil_workbench.startup`, real HTTP requests and the built SPA.
  Do not call `run_startup()` or repository functions from a script and call that a proof.
- Capture the action and the resulting state: the command plus its exit code, then the SQL read that
  shows the row changed.
- Verify side effects alongside the visible result: for the interrupted-call feature, the record row
  **and** the appended `session_event` row, and that the session status is still `in_progress`.
- A `200`/`401`/`302` alone is not proof; record the header or row you asserted on.

Suggested capture for a proof:

```bash
RUN=<run-id>; E=.verify/evidence/$RUN; V=.claude/skills/verify-workbench-service/verifyctl.sh
mkdir -p "$E"
{ $V doctor $RUN; } 2>&1 | tee "$E/doctor.txt"
$V login $RUN | tee "$E/login.txt"
$V req $RUN /api/v1/projects | tr -d '\r' | tee "$E/projects.txt"
$V sql $RUN "SELECT call_id,status,error_code,finished_at FROM ai_call_record" | tee "$E/calls-after-restart.txt"
cp .verify/run/$RUN/startup.log "$E/startup.log"
```

## Cleanup

```bash
.claude/skills/verify-workbench-service/verifyctl.sh stop <run-id>
```

Kills only the PID recorded in `.verify/run/<run-id>/uvicorn.pid` (never by process name), waits up to
10s, then `kill -9` as a last resort. It removes the PID file and leaves `.verify/run/<run-id>/` and
`.verify/evidence/<run-id>/` in place. To reclaim disk after you have filed the evidence, delete the run
dir explicitly: `rm -rf .verify/run/<run-id>`.

## Helpers

`verifyctl.sh` (executable, next to this file) is the only helper. Its subcommands are `start`, `doctor`,
`login`, `req`, `req-anon`, `sql`, `seed-running`, `stop`, as invoked above. It resolves the repo root with
`git rev-parse --show-toplevel`, so it works from a worktree.

## Feature map

Read `features/README.md` before driving; it indexes the mapped user-facing features and the baseline
conditions every recipe assumes.
