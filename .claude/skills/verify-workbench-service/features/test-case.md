# Test cases

The `case-library` entrance turns a requirement plus cited knowledge into a two-stage test-case design
(first checkpoints, then generated cases), and keeps the resulting library searchable, exportable and
stale-aware. Context recommendations themselves are deterministic and make no AI call.

## Sub-features

- `tc-context` recommends knowledge entries and code paths for a requirement text with no AI cost
  (`POST /projects/{id}/context-recommendations`).
- `tc-plan` creates a design plan from a requirement, a model binding and optional knowledge references;
  this calls `AiGateway.complete` and needs a reachable provider.
- `tc-generate` turns selected checkpoints into cases; also AI-backed.
- `tc-library` lists cases with a summary and filters by module, priority, stale status and text.
- `tc-export` exports the library as `json`, `csv` or `markdown`.
- `tc-mutate` updates, deletes and acknowledges stale cases; requires at least one generated case.

## How to get to it (user POV)

- Open `/entrances/case-library`. The page picks a project and model, takes requirement text, shows
  recommended knowledge/code context, then plans and generates cases.
- The case library tab lists generated cases with priority and stale markers, and offers export.

## Driving it with verifyctl

Preconditions:

- `verifyctl.sh doctor <run-id>` prints `OK`; `verifyctl.sh login <run-id>` succeeded.
- A project exists (`workbench-core.md`). A knowledge snapshot is optional; without one the recommender
  still returns code paths mentioned in the text.
- The AI-backed sub-features need a real provider and key. In an offline run they are
  **verified-unreachable** with that prerequisite; do not fake the gateway.

- **Context recommendations.** `verifyctl.sh req <run-id> /api/v1/projects/<project>/context-recommendations
  -X POST -H "Origin: http://127.0.0.1:<port>" -H 'Content-Type: application/json' --data
  '{"text":"支付单创建后重复提交，路径 src/pay/service.py 是否幂等","limit":5}'` → `200` with
  `recommendedKbEntries` and `recommendedCodePaths` arrays.
- **Bad input.** Same call with `{"text":"   "}` → `400 validation_error`; `{"text":"x","limit":999}` →
  `400` with the limit range in `details`.
- **Plans read.** `GET /api/v1/projects/<project>/test-case-designs` → `200 {"items":[]}` before any
  plan.
- **Library read.** `GET /api/v1/projects/<project>/test-cases` → `200 {"items":[],"summary":...}`.
- **Export empty.** `GET /api/v1/projects/<project>/test-cases/export?format=json` → `200 {"items":[]}`;
  `format=csv` and `format=markdown` → `200` text bodies (header only).
- **Bad export.** `format=xlsx` → `400 validation_error`.
- **Proof.** Save the recommendation, empty plan/library/export outputs and any unreachable attempt to
  `.verify/evidence/<run-id>/test-case.txt`.

## Gotchas

- `context-recommendations` is local and deterministic; it is the part you can always prove offline.
- Plan creation and generation call the real model gateway. A placeholder provider yields a recorded
  failed call, not a successful plan; report the prerequisite instead of asserting a broken product.
- Plans and cases are project-scoped. A session id is optional on a plan but, when supplied, must belong
  to the same project.
- `staleOnly` and the stale markers depend on knowledge snapshots referenced by case links; an empty
  library cannot demonstrate staleness.
