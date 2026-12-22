# Authentication, Identity and Wallet Linking

## Sessions
- `users.register` / `users.login` (email + password, ≥8 chars, PBKDF2-SHA256 with per-user salt) and `users.oauthSignIn` (Google, via `/api/auth/convex-session`, server-secret gated) return a random 64-hex session token.
- Only `sha256(token)` is stored (`sessions.by_tokenHash`). TTL 7 days. `users.logout` sets `revokedAt`.
- Every query/mutation that acts for a user takes `sessionToken` and resolves the viewer with `getViewer`/`requireViewer` (`convex/lib/auth.ts`). No public function accepts a `userId` as identity.
- Login failures are **returned** (`{ ok: false, error }`), not thrown, so the rate-limit counter commits (Convex rolls back thrown mutations). Error text is generic ("Invalid email or password").
- Deactivated users cannot log in and their sessions are revoked. Users are never deleted (`removeUser` = deactivate).

### Browser session model (2026-12-22)
- The 64-hex session token is set by the Next.js API (`/api/auth/login|register|wallet|convex-session`) as an **httpOnly** cookie: `naturre_session` on HTTP, `__Host-naturre_session` + `Secure` on HTTPS; `SameSite=Strict`; never returned in a response body.
- The page receives only an **access token** `at1.<sessionId>.<expMs>.<hmac>` (HMAC-SHA256 with `NATURRE_SERVER_SECRET`, 15-minute TTL), kept in memory (`lib/mockAuth.ts`) and refreshed from `/api/auth/token`. Convex resolves it through the session row, so logout/revocation also kills access tokens.
- Cookie-authenticated routes require the `x-naturre-csrf: 1` header and an `Origin` matching the host or `NATURRE_APP_DOMAIN`.
- A token left in `localStorage` by an older build is sent once to `/api/auth/adopt`, moved into the cookie and deleted from storage.
- First super-admin: `npx convex run bootstrap:bootstrapSuperAdmin '{"email":"…"}'` (internal; only works while no super-admin exists; audited).

## Roles and capabilities
Roles: `user`, `nature_hero_pending`, `nature_hero`, `admin`, `super_admin`. `ROLE_CAPABILITIES` maps roles to capabilities (`tree:review`, `hero:review`, `messages:manage`, `users:set_role`, `users:grant_admin`, `clan:review_art`, `certificate:lifecycle`, `audit:read`, ...). Checks use `requireCapability`.
- Only `super_admin` can grant or remove `admin`; nobody can change their own role; every change writes `auditLogs`.
- Off-chain roles never grant on-chain power. On-chain validators/authorities are managed by the programs (`approve_validator`, `set_role`, `propose/accept_super_admin`).

## Account hash (on-chain identity)
`accountHash = HMAC-SHA256(ACCOUNT_HASH_PEPPER, "naturre:account:v1:" + convexUserId)` (`lib/server/identity.ts`).
- Computed only on the Next.js server; stored once in Convex (`server.setAccountHash`; a later mismatch throws).
- Written on-chain in tree records, votes and clan memberships so the programs can enforce "one badge per account" and "planter cannot approve own tree" and "two **distinct identities** approve" without storing PII.
- Pepper rotation changes every hash: it is a migration, not a config change. See residual risks.

## Attestor
The server holds `ATTESTOR_SECRET_KEY`. Programs require the configured attestor to co-sign `mint_clan_badge`, `submit_tree` and `mint_certificate`, binding the account hash to the transaction. The user's wallet is always the fee payer and the only owner key; the server never handles user private keys.

Flow: browser → `/api/.../*-tx` (Bearer session) → server validates rules against chain state → builds tx, partially signs (attestor + new asset keypair) → browser wallet signs and sends → `/api/tx/confirm` verifies the landed transaction on-chain (`verifyLandedTransaction`) before Convex records anything.

## Wallet linking
`convex/wallets.ts`:
- `requestLinkChallenge` / `requestLoginChallenge` issue a single-use nonce (5-minute TTL) embedded in a domain-bound message (`buildChallengeMessage`, `NATURRE_APP_DOMAIN`).
- `verifyLink` / `verifyLogin` verify the ed25519 signature (`@noble/curves`), consume the nonce, and refuse a wallet already linked to another account. Relinking unlinks the previous wallet (history kept in `walletLinks`).
- Wallet-only login adopts a legacy wallet-only account only if it has no email and no password hash.
- The old `connectWallet(userId, address)` mutation, which trusted the client, was removed.
