# Request identity

Every HTTP response Vigil · 鸮巡 serves, including `401` guards, `302` redirects, SPA pages and API
errors, carries an `X-Request-Id` header so a client, an operator and the server log can talk about the
same request.

## Sub-features

- `reqid-present` returns a non-empty `X-Request-Id` on responses the app handles itself.
- `reqid-unique` gives different requests different ids (12 hex characters from `uuid4`).
- `reqid-guard` still sets the header on the auth guard's `401` for an unregistered
  `/api/v1/...` path and on the `302` redirect for a non-API path.
- `reqid-envelope` puts the same id in the JSON error body (`requestId`) for `ApiError` and auth-guard
  responses.

## How to get to it (user POV)

- Any HTTP client sends a request to the service base URL; the response headers carry `X-Request-Id`.
- The browser surfaces it in API error payloads; operators quote that value when reading server logs or
  filing an issue.

## Driving it with verifyctl

Preconditions:

- `verifyctl.sh doctor <run-id>` prints `OK`.
- Run `verifyctl.sh login <run-id>` once for the authenticated variants.

- **Guard header.** `verifyctl.sh req-anon <run-id> /api/v1/__verify_ready`. Expect
  `HTTP/1.1 401 Unauthorized`, a header line `x-request-id: <12 hex chars>`, and a JSON body with
  `"requestId"` equal to that header.
- **Redirect header.** `verifyctl.sh req-anon <run-id> /sessions`. Expect `HTTP/1.1 302 Found`,
  `location: /login?next=%2Fsessions`, and a non-empty `x-request-id`.
- **SPA header.** `verifyctl.sh req <run-id> /login`. Expect `HTTP/1.1 200 OK`, `content-type:
  text/html`, and a non-empty `x-request-id`.
- **Unknown API path.** `verifyctl.sh req <run-id> /api/v1/_definitely_missing`. Expect
  `HTTP/1.1 404 Not Found`, `content-type: application/json`, the `{code, message, details, requestId}`
  envelope, and the same id in the header.
- **Ids differ.** Run the guard command twice; expect two different `x-request-id` values.
- **Compare with the log.** `grep -c 'api/v1/__verify_ready' .verify/run/<run-id>/uvicorn.log` shows the
  request reached the server, so a missing header is not "the request never arrived".
- **Proof.** Save the full responses (status line, headers, body) to
  `.verify/evidence/<run-id>/request-id.txt`.

## Gotchas

- The header value is `uuid4().hex[:12]`, so it is 12 lowercase hex characters, not a UUID.
- Unauthenticated `/api/*` responses short-circuit in the auth middleware with the
  `{code, message, details, requestId}` envelope; unauthenticated HTML paths get a `302`, not a body.
- Unknown `/api/*` paths are wrapped by the SPA fallback into the JSON envelope only when `web/dist`
  exists. Without a build, the default FastAPI 404 body is `{"detail":"Not Found"}`. Build `web/dist`
  before asserting the envelope.
- A `curl -I` HEAD request also gets the header; do not treat HEAD body differences as a defect.
