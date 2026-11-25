# SPA hosting

The React 19 front end built into `web/dist` is served by the same FastAPI process as the API. The
browser loads the SPA at `/login` and at deep links such as `/sessions`, `/projects` and
`/extensions/skills`, and the SPA calls `/api/v1/*` on the same origin with the session cookie.

## Sub-features

- `spa-login` serves `index.html` at `/login` without authentication.
- `spa-deeplink` serves `index.html` for authenticated front-end routes (`/`, `/sessions`, `/projects`,
  `/providers`, `/calls`, `/knowledge`, `/repos`, `/extensions/*`).
- `spa-assets` serves built assets under `/assets/*`; a missing asset is a plain `404` and never falls
  back to `index.html`.
- `spa-api-404` keeps unknown `/api/*` paths as JSON `404` errors, not SPA HTML.
- `spa-entrance-html` serves `index.html` at `/entrances/<known-key>` and returns `400 entrance_unknown`
  for an unknown key.
- `spa-origin-guard` does not bypass the write-endpoint origin check: a cross-origin write is still `403`.

## How to get to it (user POV)

- Open `http://127.0.0.1:<port>/` in a browser; the SPA boots, checks the session, and either shows the
  login page or the home page with the six entrance cards.
- Click a link or refresh a deep link; the server returns the SPA shell and the client router renders the
  page.
- A stale or wrong asset URL shows a 404, and an unknown API call surfaces the JSON error envelope.

## Driving it with verifyctl

Preconditions:

- `web/dist` exists and was built before `start` (the app mounts it at process start).
- `verifyctl.sh doctor <run-id>` prints `OK` (it asserts `/login` is `200 text/html`).
- Run `verifyctl.sh login <run-id>` for the authenticated variants.

- **Login page.** `verifyctl.sh req-anon <run-id> /login` → `200`, `content-type: text/html`, body
  contains the SPA root.
- **Home redirect.** `verifyctl.sh req-anon <run-id> /` → `302`, `location: /login?next=%2F`.
- **Home shell.** `verifyctl.sh req <run-id> /` → `200 text/html` with the same shell.
- **Deep link.** `verifyctl.sh req <run-id> /sessions` → `200 text/html` (front-end route, not an API
  response).
- **Missing asset.** `verifyctl.sh req <run-id> /assets/_missing.js` → `404`, body `Not Found`, not HTML.
- **Unknown API.** `verifyctl.sh req <run-id> /api/v1/_definitely_missing` → `404 application/json` with
  the error envelope.
- **Entrance page.** `verifyctl.sh req <run-id> /entrances/case-library` → `200 text/html`;
  `verifyctl.sh req <run-id> /entrances/nope` → `400`, `code=entrance_unknown`.
- **Cross-origin write.** `verifyctl.sh req <run-id> /api/v1/projects -X POST -H 'Origin:
  https://evil.example' -H 'Content-Type: application/json' --data '{"name":"x"}'` → `403`,
  `code=forbidden_origin`.
- **Proof.** Save the status lines, `content-type` and a body excerpt for each case to
  `.verify/evidence/<run-id>/spa-hosting.txt`.

## Gotchas

- `web/dist` is mounted only when the app starts. Rebuild it before `start`; restarting is not enough if
  the files changed after the process was launched.
- Unauthenticated non-API paths redirect (`302`) before the SPA can render; only `/login` and the static
  exempt paths are reachable without a cookie.
- The SPA fallback is implemented as a 404 exception handler, not a catch-all route. It only fires for
  `GET`/`HEAD` 404s and never swallows API 404/405/400/500 responses.
- `dist/` and `web/node_modules/` are git-ignored; a fresh worktree has neither until you run the build.
