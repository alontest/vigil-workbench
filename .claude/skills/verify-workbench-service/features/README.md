# Vigil · 鸮巡 service verification map

This directory is the maintained source for verifying the user-facing behavior of the Vigil · 鸮巡
(`vigil-workbench`) service. Read this index before driving the app, then use the matching feature file
as the recipe.

## Baseline preconditions

- `uv sync --frozen` has been run in the repo (`.venv` exists).
- `web/dist` is built: `cd web && npm ci && npm run build`. The FastAPI app mounts `web/dist` as the
  same-origin React 19 SPA, and `doctor` fails when it is missing.
- Launch with `.claude/skills/verify-workbench-service/verifyctl.sh start <run-id>`, which creates a
  disposable data dir under `.verify/run/<run-id>/data` so concurrent runs never share state.
- Never drive an instance this verification run did not start. `doctor` must print `OK` first.
- The instance must be migrated to the Alembic head declared by `HEAD_REVISION` in
  `src/vigil_workbench/startup.py` (currently `0010`). A data dir from an older head fails startup on
  purpose (see `service-boot.md`). `verifyctl.sh` reads that value live; do not restate it as a constant
  in recipes.

## Driving conventions

- Start every recipe from the baseline state unless its preconditions say otherwise.
- Treat every command as literal; replace only `<run-id>` and the SQL you are running.
- Run `verifyctl.sh login <run-id>` before any authenticated recipe. `verifyctl.sh req` reuses the
  session cookie; `verifyctl.sh req-anon` deliberately sends no cookie.
- Write endpoints enforce same-origin. Add `-H "Origin: http://127.0.0.1:<port>"` (the port printed by
  `doctor`) when a request is not made through `login`.
- Run HTTP actions through `verifyctl.sh req` / `req-anon`, SQL reads through `verifyctl.sh sql`.
- Restore seeded data after a mutation. Do not remove proof artifacts during cleanup.
- The browser surface is the React SPA served from `web/dist`; the API surface is `/api/v1/*`. Both are
  real product paths. Do not invent an endpoint to make a recipe pass.

## Proof and skip reporting

- Capture the user action and the resulting state, not only the final output.
- Command proof includes the command, stdout/stderr, and exit code.
- Mutation proof includes a read-only second view of the stored value (`sql`).
- Record the feature ID and entry point used with every artifact.
- Report an unreachable path with the attempted command and the unmet precondition (for example an
  external provider token). Do not report a skipped entry point as verified through a different path.

## Feature entry contract

Each feature file starts with an H1 title and one paragraph describing the user-visible behavior. It
then uses exactly four H2 sections in this order: `Sub-features`, `How to get to it (user POV)`,
`Driving it with verifyctl`, `Gotchas`.

## Features

- [Service boot](./service-boot.md) covers the operator startup self-check: config validation, migration
  head, admin credential seeding, and merge ordering.
- [Auth and sessions](./auth-session.md) covers the login page, `POST /api/v1/auth/login`, the
  `vigil_session` cookie, the `401` API guard, HTML redirects, logout, and lockout.
- [SPA hosting](./spa-hosting.md) covers the same-origin React SPA, deep links, missing assets, API 404
  envelopes, and the entrance HTML route.
- [Request identity](./request-id.md) covers the `X-Request-Id` header on every response.
- [Workbench core](./workbench-core.md) covers projects, providers, model bindings, analysis sessions,
  text inputs, timelines, and call records.
- [Knowledge base](./knowledge-base.md) covers importing a knowledge snapshot, listing versions and
  entries, searching, and logical deletion.
- [Test cases](./test-case.md) covers context recommendations, test-case design, the case library, and
  export.
- [Repo integration](./repo-integration.md) covers code-platform connections, repo bindings, and
  read-only repository browsing.
- [Extensions](./extensions.md) covers the QA skill library and the approvals center.
- [Interrupted call recovery](./interrupted-call-merge.md) covers restart recovery of `running` AI call
  records into `failed(interrupted)` with a `call` event.
