# Website and marketplace contract

The website owns authentication and profiles. The separate marketplace owns
the public catalog, install counters and star ratings. The browser talks to
each service directly. No GitHub token or service secret goes to browser JS.

## Website at https://intelicraft.dev

| Method and path                          | Behavior                                                                                                                                  |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/auth/github/login?return_to=…` | Redirect to GitHub with state and S256 PKCE. The return URL must be on the configured website origin.                                     |
| `GET /api/auth/github/callback`          | Consume a one-use, browser-bound state within 10 minutes, exchange the code, fetch GitHub identity, rotate the session and redirect back. |
| `GET /api/me`                            | Profile with `id`, `login`, `name`, `bio`, `avatar_url`, `created_at`. Missing or expired session returns 401.                            |
| `PATCH /api/me`                          | JSON with `name` (nonblank, up to 80 characters) and `bio` (up to 320). Edits affect Intelicraft only.                                    |
| `POST /api/auth/logout`                  | Revoke this session and expire its cookie.                                                                                                |
| `DELETE /api/me`                         | JSON with `confirm` equal to the exact GitHub login. Delete marketplace data first, then the local account and all sessions.              |
| `GET /api/session`                       | Marketplace server only. Requires the cookie and service credentials described below.                                                     |

Writes require the exact website Origin and `Content-Type: application/json`
even for empty requests. Successful writes return 204. Invalid input returns
400 or 422. Requests over 4096 bytes are rejected. Deletion returns 503 and
preserves the local account if the marketplace doesn't confirm deletion.
The operation spans two services, so the marketplace must tolerate retries.
Signing in after deletion creates a fresh profile.

### Session sharing

The production cookie is
`__Secure-intelicraft_session=<opaque>; Domain=intelicraft.dev; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=604800`.
The website stores the SHA-256 digest and expiration in SQLite. An OAuth
attempt uses a separate host-only cookie. GitHub access tokens are discarded
after fetching the profile. See [GitHub's OAuth flow](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps).

**Every subdomain receives the session cookie.** Serve only trusted applications
under the shared domain. Do not serve user-controlled pages or log cookies,
authorization headers or OAuth callback queries. See [OWASP's domain scope guidance](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html#domain-and-path-attributes).

For each authenticated marketplace request, send the session cookie alone to
`GET https://intelicraft.dev/api/session` with
`Authorization: Bearer <WEBSITE_SESSION_SECRET>`. Use a short timeout,
disable redirects and never cache the result. Trust only a successful,
well-formed response. A sample response follows.

```json
{
  "id": "123",
  "login": "octodev",
  "name": "Alex Developer",
  "avatar_url": "https://avatars.githubusercontent.com/u/123",
  "created_at": "2015-02-01T00:00:00Z"
}
```

The stable ID is the GitHub numeric ID as a decimal string. The timestamp is
the GitHub account creation time. A missing or expired session returns 401.
Wrong service credentials return 403. The marketplace maps service failures,
malformed responses and service credential errors to 503.

## Marketplace at https://plugins.intelicraft.dev

Set `PUBLIC_API_URL` to an origin without a trailing slash. Send
`Access-Control-Allow-Origin` for the configured website origin,
`Access-Control-Allow-Credentials: true` and `Vary: Origin`. Answer OPTIONS
preflight for GET, PUT, DELETE and Content-Type. Enforce the website Origin
and JSON content type on mutations. The browser uses credentials mode
`include` for all authenticated requests.

| Method and path                  | Behavior                                                                                                                                         |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /v1/index.json`             | Public schema-2 snapshot with ETag. Return 304 on a matching If-None-Match.                                                                      |
| `GET /v1/me`                     | Validated profile plus `ratings`, a map from plugin IDs to integer stars.                                                                        |
| `PUT /v1/plugins/<id>/rating`    | Set or replace a rating with `{"stars":5}`. Only integers from 1 through 5 are valid.                                                            |
| `DELETE /v1/plugins/<id>/rating` | Remove the rating. No body required.                                                                                                             |
| `DELETE /v1/me`                  | Idempotently remove marketplace data and recompute aggregates. The website sends the session cookie and website Origin before revoking sessions. |

Ratings have no review text. Return 401 for a missing session, 403 for a
GitHub account too new to rate, 404 for an unknown plugin and 429 for rate
limiting. A successful write returns 2xx. The client refreshes the index.

The index is `{"schema":2,"plugins":[…]}`. Each plugin contains `id`, `name`,
`description`, `repo`, `homepage`, `tags[]`, `verified`, `updated`, `readme`
(Markdown), `icon`, `rating` (average and count), `installs` and `versions[]`.
Each version contains `version`, `api`, `sha256`, `size`, `download_url`,
`attested`, `provenance` (repo, workflow, commit and run_url) and
`capabilities`. See [the types](../src/lib/catalog.ts) and
[example data](../dev/mock-api/fixtures.ts).

## Local development

`npm run dev` starts Astro on localhost:4321, the mock marketplace on
localhost:4322 and the Axum service on 127.0.0.1:4323. Astro proxies /api.
Use localhost in the browser so the Secure development cookie works across
ports. The Cargo mock feature skips GitHub and uses one in-memory identity.
The mock validates sessions against the Rust service using a random startup
secret. Restarting clears accounts and ratings. Playwright intercepts rating
responses to exercise account age and rate limit errors deterministically.
