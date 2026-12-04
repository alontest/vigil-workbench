# Workbench core

The core loop of Vigil · 鸮巡: register a project, register an AI provider and its model bindings, open an
analysis session for one of the six entrances, add text input, and read the session timeline and call
audit records.

## Sub-features

- `core-project-crud` creates, lists, reads and updates `project_context` rows with camelCase JSON.
- `core-provider` registers an `openai_compatible` / `anthropic` provider, stores the key encrypted, and
  returns only `apiKeyMasked`.
- `core-model` registers model bindings under a provider and toggles them.
- `core-session` opens a session for a live entrance (`case-library`) with project, model and title.
- `core-input` appends a text input event and exposes it in `GET /sessions/{id}/events` and the session
  detail.
- `core-complete` completes a session and refuses further input with `409`.
- `core-calls-read` lists and reads `ai_call_record` audit rows (`GET /api/v1/calls`).
- `core-ai-complete` performs a real AI call through `AiGateway.complete`; needs a reachable provider,
  so it is unreachable in an offline verification run.

## How to get to it (user POV)

- `/projects` manages project context; `/providers` and `/providers/:id/models` manage providers and
  models; `/sessions` and `/sessions/:id` open a session, add text, and show the timeline; `/calls`
  shows every AI call with status, latency and error code.
- The home page lists the six entrances; `case-library` is the one currently live and creates
  `case-library` sessions.

## Driving it with verifyctl

Preconditions:

- `verifyctl.sh doctor <run-id>` prints `OK`; `verifyctl.sh login <run-id>` succeeded.
- `PORT=$(cat .verify/run/<run-id>/port)`; every write below sends `-H "Origin: http://127.0.0.1:$PORT"`.

```bash
V=.claude/skills/verify-workbench-service/verifyctl.sh; RUN=<run-id>
O="-H Origin:http://127.0.0.1:$(cat .verify/run/$RUN/port) -H Content-Type:application/json"
```

- **Project.** `$V req $RUN /api/v1/projects -X POST $O --data '{"name":"verify-core","techStack":"python"}'`
  → `201`, `projectId` present. Read it:
  `$V sql $RUN "SELECT project_id,name FROM project_context WHERE name='verify-core'"`. Then
  `GET /api/v1/projects`, `GET /api/v1/projects/<id>`, `PATCH` with `{"notes":"verified"}`.
- **Provider.** `$V req $RUN /api/v1/providers -X POST $O --data '{"name":"verify-openai",
  "protocol":"openai_compatible","baseUrl":"https://api.example.invalid/v1",
  "apiKey":"sk-verify-placeholder"}'` → `201`; the body has `apiKeyMasked` and never the raw key. Read
  `provider_id` from `provider_config`.
- **Model.** `$V req $RUN /api/v1/providers/<provider>/models -X POST $O --data '{"modelName":"verify-model",
  "displayName":"Verify Model"}'` → `201`; `PATCH /api/v1/models/<model>` with `{"enabled":false}` → `200`.
- **Session.** `$V req $RUN /api/v1/sessions -X POST $O --data '{"projectId":<project>,
  "entranceKey":"case-library","title":"verify session","modelId":<model>}'` → `201`, `sessionId`.
- **Input and timeline.** `$V req $RUN /api/v1/sessions/<session>/inputs/text -X POST $O --data
  '{"title":"需求","text":"支付单创建后重复提交应幂等"}'` → `201`; then `GET
  /api/v1/sessions/<session>/events` shows the input event, and `GET /api/v1/sessions/<session>` shows
  the project and model.
- **Complete.** `$V req $RUN /api/v1/sessions/<session>/complete -X POST $O` → `200`, `status=completed`;
  another `inputs/text` call → `409`, `code=session_closed`.
- **Call audit read.** `$V req $RUN /api/v1/calls` → `200`, `{"items":[],"nextCursor":null}` before any
  AI call.
- **Proof.** Save the create/list/patch outputs, the `SELECT` rows for project/provider/model/session,
  and the events response to `.verify/evidence/<run-id>/workbench-core.txt`.

## Gotchas

- Request bodies use camelCase (`projectId`, `modelId`, `entranceKey`, `apiKey`). Responses use camelCase
  too. `session_id` appears snake_case only in SQL, not in the API.
- Every write needs a same-origin `Origin`/`Referer`; the guard returns `403 forbidden_origin` otherwise.
- A provider with a placeholder key and an `.invalid` URL proves storage and masking only. Connection
  tests and real AI calls need a reachable provider; treat `core-ai-complete` as unreachable and say so
  in the report.
- Deleting a session is `DELETE /api/v1/sessions/{id}` → `204`; there is no project delete endpoint.
- `entrance_key` must exist and be `live`; unknown or planned keys fail with `entrance_unknown`.
