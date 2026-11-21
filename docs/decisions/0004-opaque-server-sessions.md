# 4. Opaque server-side sessions

Status: accepted

## Context

Members use a browser client; staff consoles share it; API clients and tests need bearer tokens. Deactivating a staff account, or logging out, should take effect immediately.

## Decision

Issue a random 32-byte token on login. Store only its SHA-256 hash in `sessions`, with an expiry. Send it as an httpOnly, SameSite=Lax cookie for the browser and in the response body for API clients. Each authenticated request looks up the session joined to the user, and requires the session to be unexpired and unrevoked and the user to be active. Passwords are hashed with Argon2id at OWASP baseline parameters. Login takes the same time whether or not the email exists.

## Consequences

- Logout and deactivation are immediate, with no token blocklist.
- Each request costs one indexed lookup, which is negligible here.
- Cross-site requests cannot carry the cookie (SameSite=Lax), and CORS allows only the configured web origin with credentials. JSON bodies force a preflight from any other origin.
