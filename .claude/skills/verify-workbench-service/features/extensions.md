# Extensions

The QA skill library stores versioned Markdown methodologies, seeded with built-ins and editable by the
admin. The approvals center is the gate for agent-proposed asset changes and external writes.

## Sub-features

- `ext-skills-list` lists global skills (and project-scoped ones when `projectId` is given), seeding the
  built-in set on first read.
- `ext-skill-create` creates a skill with version 1 and a change summary.
- `ext-skill-update` writes a new version of the body.
- `ext-skill-rollback` restores an older version as a new current version.
- `ext-skill-proposal` asks the AI to propose a revision; needs a reachable provider and is unreachable
  offline.
- `ext-approvals-list` lists approvals, optionally filtered by `status` / `projectId`.
- `ext-approvals-decide` approves or rejects an existing approval; requires a proposal to exist.

## How to get to it (user POV)

- `/extensions/skills` browses and edits QA skills and shows version history.
- `/extensions/approvals` lists pending asset changes/external writes and approves or rejects them.
- `/extensions/mcp` and `/extensions/history` are planning placeholders, not live product routes.

## Driving it with verifyctl

Preconditions:

- `verifyctl.sh doctor <run-id>` prints `OK`; `verifyctl.sh login <run-id>` succeeded.

- **List built-ins.** `verifyctl.sh req <run-id> /api/v1/skills` → `200`; `items` includes built-in
  skills with `isBuiltin=true` and `skillId`.
- **Create.** `POST /api/v1/skills` with `{"scope":"global","slug":"verify-skill","name":"Verify Skill",
  "domain":"test-case","description":"verification","contentMd":"# 步骤\n1. 检查幂等",
  "changeSummary":"初始版本"}` → `201`, `currentVersion=1`. Read `skillId`.
- **Read.** `GET /api/v1/skills/<skillId>` → the skill with its `versions` array.
- **Update.** `PUT /api/v1/skills/<skillId>` with `{"contentMd":"# 步骤\n1. 检查幂等与并发",
  "changeSummary":"补充并发"}` → `currentVersion=2`.
- **Rollback.** `POST /api/v1/skills/<skillId>/rollback` with `{"targetVersion":1}` → a new current
  version whose body matches v1.
- **Approvals.** `GET /api/v1/approvals` → `200 {"items":[]}` on a fresh run; `GET
  /api/v1/approvals?status=pending` → `200`. Invalid status → `400 validation_error`.
- **Unreachable.** `POST /api/v1/skills/<skillId>/proposals` and approval decisions need a real
  provider / an existing approval; report the prerequisite.
- **Proof.** Save list/create/get/update/rollback/approvals outputs and
  `SELECT skill_id,slug,current_version FROM qa_skill` to `.verify/evidence/<run-id>/extensions.txt`.

## Gotchas

- Built-in skills appear even on an empty database because `list_skills` seeds them; do not treat the
  first read as a no-op or assert an empty list.
- Skill `slug` is unique per scope; a second create with the same slug returns `409 skill_slug_duplicate`.
- Rollback never rewrites history; it appends a new version whose `sourceType` reflects the rollback.
- The proposal endpoint and any approval mutation are AI-backed; offline runs are
  `verified-unreachable` with that prerequisite. Do not fabricate an approval row to force a pass.
