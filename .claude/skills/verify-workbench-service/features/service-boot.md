# Service boot

Starting Vigil · 鸮巡 as an operator runs a self-check that either refuses to start with a non-zero exit
and a variable-named reason, or seeds the single admin credential and brings up the service.

## Sub-features

- `boot-config` refuses to start when `VIGIL_ADMIN_PASSWORD` is missing/blank or `VIGIL_ENCRYPTION_KEY` /
  `VIGIL_REPO_TOKEN_KEY` is not a 32-byte base64 key; the message names the variable, never its value.
- `boot-migration` refuses to start when the database is not at the Alembic head declared by
  `HEAD_REVISION` in `src/vigil_workbench/startup.py` (currently `0010`).
- `boot-seed` creates the admin credential (Argon2id) on first boot and rotates it when the configured
  password changes.
- `boot-merge` terminalises leftover `running` AI calls before serving (see `interrupted-call-merge.md`).
- `boot-up` starts serving on the loopback port after the self-check passes; the auth guard answers
  unauthenticated `/api/*` with `401` and serves the SPA login page from `web/dist`.

## How to get to it (user POV)

- Run `alembic upgrade head`, then `python -m vigil_workbench.startup`, then the ASGI server.
- Operators see the exit code (`0` pass, `1` self-check failure, `2` invalid configuration) and the log
  line `启动自检失败：...` / `启动配置非法：...`.
- A passing boot leaves the user at the login page (`/login`) with the admin password they configured.

## Driving it with verifyctl

Preconditions:

- `.venv` exists (`uv sync --frozen`) and `web/dist` is built (`cd web && npm ci && npm run build`).
- You hold a `<run-id>` that either does not exist yet or whose process is stopped.

- **Happy path.** Run `verifyctl.sh start <run-id>`. Expect exit `0` and the line
  `running: pid <pid> url http://127.0.0.1:<port> http 401`. `verifyctl.sh doctor <run-id>` then prints
  `OK` and reports the live Alembic head.
- **Credential seeded.** Read the row:
  `verifyctl.sh sql <run-id> "SELECT credential_id, algorithm, length(password_hash) AS hash_len FROM admin_credential"`.
  Expect one row: `credential_id=1`, `algorithm=argon2id`, `hash_len` > 20. Then
  `verifyctl.sh login <run-id>` must return `login: http 200`.
- **Missing password refused.** With the instance stopped, run:
  `env -u VIGIL_ADMIN_PASSWORD VIGIL_DATA_DIR=.verify/run/<run-id>/data VIGIL_DATABASE_URL=sqlite+aiosqlite:///$PWD/.verify/run/<run-id>/data/vigil.db .venv/bin/python -m vigil_workbench.startup; echo "exit=$?"`.
  Expect `exit=2` and a message naming `VIGIL_ADMIN_PASSWORD`; the value must not appear anywhere.
- **Wrong migration head refused.** With the instance stopped, compute the expected head from source:
  `HEAD=$(sed -n 's/^HEAD_REVISION = "\([^"]*\)".*/\1/p' src/vigil_workbench/startup.py); echo "$HEAD"`.
  Pick any older revision (for example `0009` with today's head `0010`), then:
  `verifyctl.sh sql <run-id> "UPDATE alembic_version SET version_num='0009'"`, and run the self-check
  directly with the run's env — **not** through `start`, which re-runs `alembic upgrade head` first:
  `( set -a; . .verify/run/<run-id>/env.sh; set +a; .venv/bin/python -m vigil_workbench.startup ); echo "exit=$?"`.
  Expect `exit=1` and `数据库版本 0009 不是 $HEAD`. Restore with
  `verifyctl.sh sql <run-id> "UPDATE alembic_version SET version_num='$HEAD'"` before the next recipe.
- **Proof.** Save the `start` stdout, `doctor` output, the `admin_credential` SQL and the `login` output
  to `.verify/evidence/<run-id>/service-boot.txt`.

## Gotchas

- `start` runs the self-check once and then launches uvicorn separately; a passing self-check does not
  by itself prove the HTTP server came up. Always pair it with `doctor`.
- The encryption variables are spelled `VIGIL_ENCRYPTION_KEY` and `VIGIL_REPO_TOKEN_KEY` (defined in
  `src/vigil_workbench/config.py`).
- Startup never runs migrations. On a fresh data dir the self-check fails with `数据库未迁移到 head`
  until `alembic upgrade head` has run.
- `verifyctl.sh start` *does* run `alembic upgrade head` before the self-check, so it can never
  demonstrate the wrong-head refusal; run `python -m vigil_workbench.startup` directly for that recipe.
- Migration head has exactly one source of truth: `HEAD_REVISION` in `startup.py`. `verifyctl.sh` and
  `doctor` read it live, so a new migration does not need a skill edit.
- Changing `VIGIL_ADMIN_PASSWORD` between starts rotates the stored hash; that is expected, not drift.
