# Security notes

What the application defends against, where, and which test checks it. "Test" names a file under
`apps/api/src` unless stated.

| Risk                                        | Defence                                                                                                                                        | Evidence                                                            |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Guessing or stuffing passwords              | argon2id; 10 sign-in or sign-up attempts per 15 minutes per IP; the same reply for a wrong password and an unknown email (and similar timing)  | `modules/auth/auth.routes.test.ts`, `security/security.test.ts`     |
| Stolen session                              | HttpOnly cookies; 15-minute access token; refresh tokens rotate and are stored only as a keyed hash; reusing an old one ends the whole session | `auth.routes.test.ts` (reuse test)                                  |
| Cross-site request forgery                  | `SameSite=Lax` cookies plus an Origin check on state-changing requests                                                                         | `auth.routes.test.ts`                                               |
| Cross-site WebSocket hijacking              | Origin check on the handshake; the socket authenticates with a single-use ticket, not a cookie                                                 | `modules/collaboration/collaboration.test.ts`                       |
| Reading or changing someone else's document | One `PermissionService` for REST and WebSocket; 404 (not 403) when there is no access; roles enforced on the server for every write            | `modules/permissions/permission-matrix.test.ts`                     |
| An endpoint added without access control    | The route table lists every route and who may call it; a test fails if the code and the table disagree                                         | `security/route-inventory.test.ts`, `security/security.test.ts`     |
| Access that outlives its removal            | Removing someone or changing their role closes their live sockets at once, on every instance                                                   | `modules/sharing/sharing.routes.test.ts`                            |
| A viewer writing anyway                     | The server discards write messages from read-only connections, whatever the client sends                                                       | `permission-matrix.test.ts`, `collaboration.test.ts`                |
| Impersonation in presence                   | Identity and color in awareness updates are set by the server; extra fields and oversized cursors are dropped                                  | `modules/collaboration/awareness-state.test.ts`                     |
| Invite-link guessing                        | Links are `id.HMAC`; tampered tokens fail; following links is rate-limited; every bad link answers the same 404                                | `link-tokens.test.ts`, `sharing.routes.test.ts`, `security.test.ts` |
| Script in links, fonts or images            | Links limited to http, https and mailto; font sizes limited to plain pixel values; images must be https; React escapes everything else         | `apps/web/src/lib/urls.test.ts`, `formatting-options.test.ts`       |
| Malicious uploads                           | The file's real bytes are checked (PNG, JPEG, GIF, WebP); SVG is refused; 5 MB cap; upload rate limit                                          | `modules/uploads/*.test.ts`                                         |
| SQL injection                               | Every query goes through Drizzle with bound parameters; ids are validated before use                                                           | `security/security.test.ts`                                         |
| Mass assignment                             | Zod schemas strip unknown fields                                                                                                               | `security/security.test.ts`                                         |
| Oversized or abusive input                  | 1 MB JSON limit; 32 MB WebSocket message limit; per-connection message budget; connection cap per document; slow consumers dropped             | `security.test.ts`, `collaboration.test.ts`                         |
| Weak configuration                          | The API refuses to start with missing or malformed settings, and refuses development secrets in production                                     | `config/env.test.ts`                                                |
| Vulnerable dependencies                     | `pnpm audit` runs in CI                                                                                                                        | `.github/workflows/ci.yml`                                          |

## Deliberately not covered

These are outside the project's stated scope or need infrastructure it does not include:

- **Email verification, password reset and two-factor authentication.** There is no email sending.
- **Instant revocation of an access token.** A removed session's access token works until it
  expires (15 minutes); the refresh token is revoked immediately.
- **A Content-Security-Policy for the web app.** The API sends strict headers; the web app's CSP
  belongs to whatever serves its static files in deployment, which is out of scope.
- **Shared rate-limit counters across instances.** Limits are per process (the store is in memory).
  Behind a load balancer, set `TRUST_PROXY` and consider a shared store.
- **An audit log** of who shared, removed or restored what.
- **TLS, secrets management and network isolation.** Deployment is out of scope. The Compose file's
  Postgres and Redis are for local development only (default passwords, no authentication).
