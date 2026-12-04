# Knowledge base

A project owns versioned knowledge snapshots imported from an `index.json` plus Markdown bodies. Users
browse versions and entries, search by code or text, and logically delete a snapshot; the AI composer
and test-case planner can then cite entry codes.

## Sub-features

- `kb-import` accepts multipart `projectId` + `name` + files, requires an `index.json` with
  `schema: knowledge/v1`, and returns `201 {kb, importReport}`.
- `kb-preflight` (`POST /api/v1/knowledge-bases/preflight`, same multipart body) is the dry run behind
  the import page's 预检 step. It writes nothing and returns `200` with `projectId`, `name`, `version`,
  `existing` (`null` on first import), `diff` (`null` on first import), and `report`: `counts`,
  `typeCounts`, `codePaths` (`covered` / `total` / `ratio`) and `danglingNeighbors`.
- `kb-health` (`GET /api/v1/knowledge-bases/<kbId>/health`) returns `200` with `totalEntries`,
  `typeDistribution`, `codePathCoverage`, `danglingReferences` and `freshnessDistribution`
  (`fresh` / `stale` / `unknown`, stale after `VIGIL_KB_STALE_DAYS`, default 30).
- `kb-list` lists current snapshots, optionally filtered by `projectId` / `includeSuperseded`.
- `kb-get` and `kb-versions` read one snapshot and its version chain.
- `kb-entries` searches entries by `type` and `q`, paginated.
- `kb-entry` reads one entry by code.
- `kb-delete` deletes a snapshot and every version of that name with `204`; entries cascade and the
  stored files move to trash and are removed.
- `kb-reject` rejects unsupported extensions and an archive without `index.json` with `400`.

## How to get to it (user POV)

- `/knowledge-bases` lists snapshots; `/knowledge-bases/import` uploads the index and Markdown files;
  `/knowledge-bases/:kbId` browses entries; `/knowledge-bases/:kbId/entries/:code` shows one entry.
- The composer and the test-case planner show these entries as selectable context.

## Driving it with verifyctl

Preconditions:

- `verifyctl.sh doctor <run-id>` prints `OK`; `verifyctl.sh login <run-id>` succeeded.
- A project exists (see `workbench-core.md`). Read its id with
  `verifyctl.sh sql <run-id> "SELECT project_id,name FROM project_context"`.
- Prepare a snapshot in a scratch directory:

```bash
D=$(mktemp -d); printf '%s' '{"schema":"knowledge/v1","name":"支付域知识库","entries":[{"id":"ENT-001","zh_name":"支付单","zh_definition":"一次支付请求"},{"id":"TERM-001","zh_name":"收单","zh_definition":"受理支付"}]}' > "$D/index.json"
printf '# 支付单\n\n正文内容\n' > "$D/ENT-001.md"
```

- **Import.** `verifyctl.sh req <run-id> /api/v1/knowledge-bases -X POST -H "Origin: http://127.0.0.1:<port>"
  -F "projectId=<project>" -F "files=@$D/index.json;type=application/json"
  -F "files=@$D/ENT-001.md;type=text/markdown"` → `201`; capture `kb.kbId` (32 hex), `version=1`,
  `status=ready`, `entryCount=2`, `fileCount=2`.
- **List.** `GET /api/v1/knowledge-bases?projectId=<project>` → the snapshot with `current=true`.
- **Versions and entries.** `GET /api/v1/knowledge-bases/<kbId>/versions` → version 1;
  `GET /api/v1/knowledge-bases/<kbId>/entries?type=entity` → `ENT-001`;
  `GET /api/v1/knowledge-bases/<kbId>/entries?q=支付` → matching rows. Valid `type` values are
  `entity`, `term`, `state`, `rule`, `process`, `api`, `domain_event`, `other`.
- **Entry.** Read one entry from the list's `entryId`:
  `GET /api/v1/knowledge-entries/<entryId>` → `200` with `code`, `title` and body; the global
  `GET /api/v1/knowledge-entries?projectId=<project>&q=支付` searches across snapshots.
- **Reject.** Re-upload a `.txt` file or an index-less archive → `400` with a code in the
  `validation_error` / import-error family and details naming the file.
- **Delete.** `DELETE /api/v1/knowledge-bases/<kbId>` → `204`; both the default list and
  `?includeSuperseded=true` no longer contain it, and the `knowledge_base` / `knowledge_entry` rows are
  gone.
- **Preflight and health.** `POST /api/v1/knowledge-bases/preflight` with the same multipart body as the
  import returns the dry-run report; `GET /api/v1/knowledge-bases/<kbId>/health` returns the four health
  metrics. Both are exercised through the real UI by the live lane below.
- **Proof.** Save the import response, list, versions, entries, reject and delete outputs, plus
  `SELECT kb_id,project_id,version,status,current_flag FROM knowledge_base`, to
  `.verify/evidence/<run-id>/knowledge-base.txt`.

## Live lane

`cd web && npm run test:e2e:live` builds the SPA, starts a throwaway instance, creates a project and
imports the fixture at `web/e2e/fixtures/ontology/` through the real UI, then asserts the preflight
report and the health panel. Evidence lands in `.verify/evidence/<run-id>/` as `preflight.json`,
`import.json`, `health.json` and `summary.json`; the instance is stopped on exit.

## Gotchas

- The index is mandatory at the root of the uploaded set; bodies are optional and matched by entry code
  (`ENT-001.md`). Allowed extensions are `.json`, `.md`, `.markdown`.
- `kbId` is a 32-character hex string, not an integer. `projectId` is an integer.
- Names are derived from the index `name` unless the form supplies one; a duplicate name in the same
  project creates a new version instead of a second snapshot.
- The import is transactional; a rejected archive must leave no rows and no directories under
  `data/knowledge-bases/`. Verify with `sql` and `ls .verify/run/<run-id>/data/knowledge-bases`.
- Delete is physical: it removes every version of that name and cascades to entries. `includeSuperseded`
  only reveals older versions of a name that still exists (for example after re-import), not deleted
  snapshots.
- Entry `type` filters accept the English enum, not entry-code prefixes; `type=ENT` is a `400`.
