# Repo integration

Vigil · 鸮巡 manages code-platform connections (云效 / GitHub), binds a repository to a project for
read-only browsing, and records sync state. Tokens live only in the encrypted vault; responses show them
masked.

## Sub-features

- `repo-connection-crud` creates, lists, updates and deletes connections; creation stores the token
  encrypted, sets `status=unverified`, and returns only `tokenMasked`.
- `repo-connection-in-use` refuses to delete a connection that still has active bindings with
  `409 connection_in_use`.
- `repo-binding-crud` creates a project binding from a saved connection (or an inline token), lists,
  reads and unbinds it.
- `repo-binding-duplicate` refuses a second active binding for the same project + repo with `409`.
- `repo-probe` and `repo-test` probe organizations and test connectivity; both need the real platform
  and network, so they are unreachable offline.
- `repo-browse` and `repo-sync` read trees/files/commits and sync a branch; also external.

## How to get to it (user POV)

- `/repo-connections` manages code-platform connections and probes organizations.
- `/repos` lists project bindings; `/projects/:projectId/repos/:bindingId` browses the bound repository
  tree, files and commits.

## Driving it with verifyctl

Preconditions:

- `verifyctl.sh doctor <run-id>` prints `OK`; `verifyctl.sh login <run-id>` succeeded.
- A project exists (`workbench-core.md`).
- Use a placeholder token (`ghp_verify_placeholder`). It proves storage/masking and CRUD, not platform
  access.

- **Create connection.** `verifyctl.sh req <run-id> /api/v1/repo-connections -X POST -H
  "Origin: http://127.0.0.1:<port>" -H 'Content-Type: application/json' --data
  '{"name":"verify-github","provider":"github","token":"ghp_verify_placeholder"}'` → `201`;
  `connectionId` is 32 hex, `tokenMasked` contains `****`, `status=unverified`.
- **List and update.** `GET /api/v1/repo-connections` → the row; `PATCH
  /api/v1/repo-connections/<connectionId>` with `{"name":"verify-github-2"}` → `200`.
- **Create binding.** `POST /api/v1/projects/<project>/repo-bindings` with `{"connectionId":"<id>",
  "repoIdentifier":"acme/demo"}` → `201`, `bindingId`, `bindingStatus` / `status` unverified.
  `GET /api/v1/projects/<project>/repo-bindings` → the binding; `GET /api/v1/repo-bindings/<binding>`
  → detail.
- **Delete guard.** `DELETE /api/v1/repo-connections/<connectionId>` while the binding is active → `409
  connection_in_use`.
- **Unbind and delete.** `POST /api/v1/repo-bindings/<binding>/unbind` → `status=revoked`; then
  `DELETE /api/v1/repo-connections/<connectionId>` → `204`; `GET /api/v1/repo-connections` no longer
  lists it.
- **Unreachable.** `POST /api/v1/repo-connections/test` and `/repo-bindings/test-connection` require
  network access to the platform. Attempt once if you want the failure shape, then report the
  prerequisite instead of a product defect.
- **Proof.** Save the create/list/update/binding/unbind/delete outputs and
  `SELECT connection_id,name,provider,status,token_masked FROM repo_provider_connection` to
  `.verify/evidence/<run-id>/repo-integration.txt`.

## Gotchas

- 云效 connections require `orgId`; GitHub does not. GitHub `repoIdentifier` must be `owner/repo`.
- The raw token never appears in a response. Assert on `tokenMasked`, not on the input.
- A binding created from a connection copies the connection's masked token but keeps its own lifecycle;
  unbinding is a soft revoke (`status=revoked`), so the row stays for audit.
- Deleting a connection detaches revoked bindings first; it only refuses while an active binding exists.
- All browse/sync endpoints resolve tokens from the vault and call the platform. Offline they fail at
  the network boundary; that is expected, not drift.
