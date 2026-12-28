# Naturre Blockchain Integration Guide

For the engineers who maintain, operate and launch Naturre's NFTs. It describes the code on `feature/naturre-smart-contract` as of 28 December 2026.

**Status:** complete on Devnet, with the gaps listed in [section 24](#24-known-limitations). Nothing has been deployed or tested on Mainnet.

## 1. Architecture

Naturre issues two kinds of NFT on Solana. Both are standard Metaplex Core assets. There is no Naturre smart contract.

```
Browser ──────────── Convex queries and mutations (rules, records, roles)
   │
   └── Next.js API routes ── Convex (server secret)
          │                  IPFS (artwork, metadata)
          │                  Solana: Metaplex Core, Pyth price account
          └── returns a transaction → the user's wallet signs and pays
```

| Part | Responsibility | Code |
|---|---|---|
| Convex | Every business rule, all records, roles and audit log | `convex/` |
| Next.js API | Builds and co-signs mints, publishes files, reads results from chain | `app/api/`, `lib/server/` |
| Browser | Shows quotes and asks the wallet to sign | `app/`, `components/`, `lib/useMint.ts` |
| Metaplex Core | Holds the NFTs and enforces freeze and authority | `CoREENxT6tW1HoK8ypY1SxRMZTcVPm7R94rH4PZNhX7d` |

## 2. Why Metaplex Core instead of a custom contract

Both specifications name Anchor. The project owner replaced it with Metaplex Core on 28 December 2026 to avoid the cost of deploying and auditing programs. Core is already on Mainnet, so there is nothing to deploy.

The trade-off is that Core knows nothing about Naturre's rules:

| Rule | Enforced by the network | Enforced by Naturre's backend |
|---|---|---|
| Clan badge cannot be transferred, burned or unfrozen, even by Naturre | Yes | |
| Clan badge file link cannot change | Yes | |
| One NFT per account and clan, or per tree | Yes, through a fixed address | Also checked |
| Fee and mint succeed or fail together | Yes, one transaction | Sets the amount, checks what was paid |
| Only Naturre can mint into a collection or change a status | Yes, authority signature | |
| Registered, active account with a linked wallet | | Yes |
| 2,222 per clan | | Yes, checked against Core's own counter |
| Two different Nature Heroes approved the tree | | Yes, from stored wallet signatures |
| Certificate needs a Clan Identity that is not revoked | | Yes |
| Status order, reasons and roles | | Yes |

Whoever holds the mint authority key can bypass the backend rows. Protecting that key is the main security task.

## 3. Clan Identity NFTs

Two clans, **Terra** (category 1) and **Sylva** (category 2), with at most 2,222 badges each and 4,444 in total. An account can hold one badge in each.

- **Non-transferable:** created with `PermanentFreezeDelegate` frozen and no authority, plus `ImmutableMetadata`.
- **One per account and clan:** the address is derived from `ASSET_SEED_SECRET`, the account and the clan. Core never creates a second asset at the same address.
- **Kept for good:** changing wallet, revocation or a refund never reopens the mint. Membership belongs to the account.
- **On-chain attributes:** `clan`, `status`.
- **Statuses:** `active`, `revoked`, `restored`. Restored counts as active.

## 4. Tree Certificate NFTs

One transferable certificate per verified tree.

- **Eligibility:** the planter needs a linked wallet, a Clan Identity that is not revoked, and two approvals from different active Nature Heroes. Planters cannot approve their own tree.
- **One per tree:** the address is derived from the Tree ID.
- **Ownership** is read from chain. Any wallet can receive a certificate.
- **On-chain attributes:** `certificate_id`, `tree_id`, `status`.
- **Statuses:** `active`, `at_risk`, `deceased`, `replaced`, `revoked`.

If a Hero who approved a tree is removed before it is certified, the tree returns to the review queue for another Hero.

## 5. Collections

| Collection | Holds | Devnet address |
|---|---|---|
| Naturre Terra | Terra badges | `q48zP2ZX51ue16BabLTWsinVQrQ8bRVimnN67YZZzjk` |
| Naturre Sylva | Sylva badges | `DeMHv4U5aYfyHctRjUCeAEPUdTcb5qeF2qFugYiyk8Jg` |
| Naturre Tree Certificates | Certificates | `4LF3uyx1eAgzZaa34wqdxyxKMLuDhuvBqzNDv21zE6zz` |

Addresses come from `ASSET_SEED_SECRET`, so they need no configuration. Mainnet addresses will be different because Mainnet must have its own secret. None of the three exists on Mainnet (checked 28 December 2026). `npm run nft:setup` creates them.

## 6. Wallets

| Wallet | Role | Private key lives |
|---|---|---|
| Mint authority | Owns the collections, co-signs every mint, writes statuses, pays refund network fees. Cannot move anyone's NFT. | Server secret `MINT_AUTHORITY_SECRET_KEY`, plus an offline backup |
| Treasury | Receives the $1 fee and signs refunds | Only in the treasurer's own wallet. The server knows the public address. |
| User wallet | Pays for and receives the NFT | Only with the user |
| Nature Hero wallet | Signs tree reviews (a free message) | Only with the Hero |

The mint authority and the treasury must be different wallets. Devnet uses authority `CtQAgkRjTivtfstVKp4ejw8CZoraV2X5xdwW1wuVxtdy` and test treasury `9xZbSoTptYcjZ1Ngx9rRjjpJ6Jue25zYHuQqLzLYUGxC`. `npm run check:env` refuses both on Mainnet.

## 7. Administration

Everything is on `/dashboard/admin` unless noted. The page only hides buttons; Convex checks the role on every call.

| Action | Role |
|---|---|
| Approve or reject clan artwork (not your own) | admin |
| Find any NFT by address, certificate ID, wallet or email, with its member, wallets and full history | admin |
| Revoke or restore a Clan Identity (not your own) | admin |
| Change a certificate's status, revoke or restore (not your own) | admin |
| Read the audit log | admin |
| Approve Nature Hero applications (`/dashboard/hero-verification`) | admin |
| Refund a mint fee (not your own), with the treasury wallet connected | super_admin |
| Grant or remove admin roles (`/dashboard/users`) | super_admin |
| Vote on trees (`/dashboard/verification`) | nature_hero only |

Command line only:

- The first super admin: `npx convex run bootstrap:bootstrapSuperAdmin '{"email":"…"}'`. It works once.
- Opening or closing one clan: edit `enabled` in the `clanCategories` table in the Convex dashboard.
- Reactivating a deactivated user: there is no screen. Set `isActive` to `true` in the `users` table.
- Reconciliation: `npm run nft:reconcile`.

## 8. Eligibility and minting

**Clan Identity**

1. The user signs in and links a wallet by signing a one-time message.
2. `/dashboard/clan` → **Generate my artwork**. The server draws a variation of the approved artwork and publishes it.
3. An admin approves the artwork.
4. **Mint Clan Identity** returns a quote. The user approves it in their wallet.
5. The badge appears on `/dashboard/clan` and `/dashboard/nft` once the mint is final, about 15 seconds later.

**Tree Certificate**

1. `/tree-reg` saves a private draft.
2. `/dashboard/certificates` → add evidence photos and submit. The evidence locks. Nothing is published.
3. Two Heroes see the exact location and photos on `/dashboard/verification`, and each signs a decision with their notes. Two rejections reject the tree.
4. **Mint Tree Certificate** publishes the approved record, then works like a clan mint.
5. Anyone can check the result at `/verify`, without signing in.

**Mint transaction lifecycle**

| `mintRecords.status` | Meaning |
|---|---|
| `built` | Transaction handed to the wallet. Holds one place in the supply. |
| `submitted` | The browser reported a signature. |
| `confirmed` | Found on the finalized chain with the exact payer, treasury and amount. The NFT is recorded only now. |
| `expired` | Can no longer land. Nothing was charged and the place is free again. |

A transaction expires after about a minute. Retrying is always safe: every attempt targets the same address, so only one can succeed.

## 9. Fees and payment

The user signs one transaction with two instructions: the $1 transfer to the treasury, then the Core mint. If either fails, neither happens.

| User pays | SOL | USD at $58.93 |
|---|---|---|
| Naturre fee | 0.01697 | $1.00 |
| Clan Identity network cost | 0.002496 | $0.15 |
| Tree Certificate network cost | 0.002725 | $0.16 |

Network cost is account rent, Metaplex's 0.0015 SOL fee and the transaction fee. The browser refuses to sign if the transaction differs from the quote, and any change breaks the mint authority's signature.

## 10. SOL/USD price

`lib/server/price.ts` reads Pyth's sponsored SOL/USD account on Mainnet, `7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE`. It is free and needs no key. All networks use it because the Devnet copy is stale.

The price is refused if it is over 120 seconds old, more than 1% uncertain, not fully verified, or from any other account or feed. After three attempts the user sees "The SOL/USD price quote is temporarily unavailable" and cannot mint. There is no fallback price. Lamports are rounded up.

## 11. Treasury

Set `MINT_FEE_TREASURY` to a public address. Without it every mint is refused, so clearing it is also the emergency stop for all minting. Changing it affects new mints only; refunds use the treasury recorded with each mint. The refund screen needs an ordinary wallet: a multisig treasury can receive fees but cannot sign refunds there.

## 12. Refunds

A failed mint never takes the fee. A refund returns the $1 of a completed mint. The user keeps the NFT and the mint stays used. The network cost is not refunded.

1. A super admin with the treasury wallet connected presses **Refund fee** and enters a reason code and case reference.
2. The server takes payer, amount and treasury from the recorded mint, then signs first as fee payer. That fixes the transaction's signature, which is stored.
3. The treasury wallet signs and sends it.
4. The result is read from the finalized chain.

A new attempt is possible only after the stored one can no longer land, so a fee cannot be refunded twice.

## 13. Revocation, restoration and lifecycle

Every change needs a reason code (1–65535) and a case reference. Never put personal details in the case reference. Convex records the change first, then the server writes the `status` attribute on the NFT. If that write fails the page says it is queued, and the reconciler retries it.

| Certificate from | Allowed |
|---|---|
| active | at_risk, deceased, revoke |
| at_risk | active, deceased, revoke |
| deceased | replaced, revoke |
| replaced | revoke |
| revoked | restore, back to the earlier status |

**Replaced** requires the planter to submit the new tree first and mark it as the replacement. The new tree gets its own record and certificate. The original keeps its identity and history.

A revoked Clan Identity blocks new certificates unless the member has another clan that is not revoked. It does not remove existing certificates.

## 14. Metadata and artwork

The server builds all metadata in `lib/server/metadata.ts`. Users cannot supply it.

| File | Contents |
|---|---|
| Clan metadata | Name, clan, guardian title, traits, image and its hash, template and seed used |
| Tree record | Tree ID, name, species, region, approximate location, planting date, community, public photo, evidence hash, location commitment |
| Certificate metadata | Certificate ID, Tree ID, species, region, planting date, verification date, number of approvals, picture, link to the tree record, legal notice |

- **Private:** exact GPS, evidence photos, reviewers' notes, email and account IDs. Public coordinates are rounded to 0.1° (about 11 km). The published commitment, a salted hash, lets Naturre prove the exact location later.
- **Public by the planter's choice:** tree name, region, community and the photo on the registration form.
- **Certificate picture:** the planter's public photo, or `CERTIFICATE_IMAGE_URI` for one design on every certificate.
- **Artwork:** approved templates are listed in `assets/nft-templates/manifest.json` and checked by SHA-256. `lib/server/generator.ts` varies colour, vignette, lights and frame. No AI or paid service.
- **Status** is never in these files. Read it from the NFT.

| Storage | Cost | Use |
|---|---|---|
| Kubo node (`IPFS_PROVIDER=kubo`) | Free | Devnet only. Files vanish when the computer is off. |
| Pinata (`PINATA_JWT`) | Free for 1 GB and 500 files, then $20 a month | Mainnet. A badge uses 2 files, a certificate up to 3. |
| Neither | | Publishing is off and routes return 503 |

A Clan Identity's file link can never be changed, so **never mint on Mainnet with local storage**. The reconciler reads each stored file back about once a day and reports any that are missing or altered.

## 15. How the parts connect

| Task | Browser | API route | Convex | Chain |
|---|---|---|---|---|
| Artwork | `clan/page.tsx` | `clan/generate` | `checkClanEligibility`, `createGenerationJob` | |
| Clan mint | `MintPanel`, `useMint` | `clan/mint-tx` | `reserveMint` | Collection counter, simulation |
| Submit tree | `certificates/page.tsx` | `trees/submit` | `submitTree` | |
| Review | `useTreeReview` | | `trees.requestReview`, `submitReview` | |
| Certificate mint | `MintPanel`, `useMint` | `certificates/mint-tx` | `prepareCertificate`, `reserveMint` | Collection counter, simulation |
| Confirm | `useMint` | `tx/confirm` | `recordMint` | Asset, mint transaction |
| Status | `admin/page.tsx` | `admin/nft-status` | `clan.setStatus`, `certificates.setStatus` | `updatePlugin` |
| Refund | `MintFees` | `admin/refund` | `refunds.*` | Transfer and memo |
| Public check | `verify/page.tsx` | `certificates/verify` | `certificates.get` | Asset |

**Reconciler** (`npm run nft:reconcile`): settles unfinished mints and refunds, writes queued statuses, refreshes certificate owners and checks files. It is safe to run at any time, exits with an error code if anything failed, and `-- watch` repeats every minute. Without it, a mint whose page was closed stays unrecorded until the user tries again, and an owner change shows only after someone looks the certificate up.

## 16. API

All routes take and return JSON. `POST` routes need `Authorization: Bearer <access token>`, which the page gets from `/api/auth/token`. Errors are `{ "error": "readable message" }`.

| Route | Request | Success |
|---|---|---|
| `POST /api/clan/generate` | `{ categoryId }` | `{ jobId, status, imageCid, metadataUri }` |
| `POST /api/clan/mint-tx` | `{ jobId }` | `{ mintRecordId, transaction, asset, quote }` |
| `POST /api/trees/submit` | `{ treeId, replacesTreeId? }` | `{ status: "submitted" }` |
| `POST /api/certificates/mint-tx` | `{ treeId }` | As clan mint, plus `certificateId` |
| `POST /api/tx/confirm` | `{ mintRecordId, signature? }` | `{ status: "pending" \| "confirmed" \| "expired" }` |
| `POST /api/admin/nft-status` | `{ kind: "clan" \| "certificate", asset, action, reasonCode, caseRef }` | `{ status, onChain }` |
| `POST /api/admin/refund` | `{ asset, reasonCode, caseRef }` | `{ transaction, treasury, to, lamports }` |
| `POST /api/admin/refund` | `{ asset, confirm: true }` | `{ status: "open" \| "paid" \| "lapsed" }` |
| `GET /api/certificates/verify?ref=` | Certificate ID or NFT address. No sign-in. | `{ certificate, chain: { owner, burned, genuine, status } }` |

`transaction` is base64, already signed by the mint authority. `quote` is `{ feeUsd, feeLamports, solUsd, quotedAt, networkLamports, totalLamports }`. Clan actions are `revoke` and `restore`. Certificate actions are those in section 13.

| Code | Meaning |
|---|---|
| 400 | A rule refused it: not eligible, already claimed, fully minted, missing role |
| 401 | Not signed in |
| 402 | Not enough SOL |
| 403 | A sign-in route was called from another site |
| 404 | Not found, or not yours |
| 409 | Wrong state: no linked wallet, not reviewed, already minted, refund open or paid |
| 500 | Unexpected error. See the server log. |
| 502 | Storage failed, or the network rejected the mint |
| 503 | Not configured, or a service is unreachable. Try again. |

Accounts use `/api/auth/{register,login,wallet,convex-session,token,logout,adopt}`.

## 17. Database

Defined in `convex/schema.ts`.

| Table | Holds |
|---|---|
| `users`, `sessions`, `walletLinks`, `walletChallenges` | Accounts, hashed session tokens, verified wallets with history |
| `trees`, `treeEvidence`, `validations` | Tree records, private photos, signed Hero votes |
| `clanCategories`, `clanMemberships` | Clans with cap and count; one row per badge, never deleted |
| `certificates` | One row per certificate, with first and current holder |
| `nftStatusHistory` | Every status change: who, when, reason, case, transaction. Append-only. |
| `mintRecords`, `refunds` | Every mint attempt with price, fee and treasury; at most one refund per NFT |
| `generationJobs`, `ipfsUploads` | Artwork and review state; every stored file and its last check |
| `auditLogs`, `rateLimits` | Privileged actions; request limits |

Convex is the only source for approvals, membership history, reasons and case references. Back it up: `npx convex export --path backup.zip`.

## 18. Security

- **Sessions:** the long-lived token is in an httpOnly, SameSite=Strict cookie and only its hash is stored. Pages hold a 15-minute token in memory. Cookie routes require a same-origin `Origin` and the `x-naturre-csrf` header.
- **Passwords** are hashed with PBKDF2-SHA256 and a salt per user. Deactivating a user ends their sessions.
- **Roles** are mapped to permissions in `convex/lib/auth.ts`. Nobody can change their own role.
- **Identity** always comes from the session, never from the request body.
- **Server-only functions** in `convex/server.ts` need `NATURRE_SERVER_SECRET` and fail closed without it.
- **Wallet messages** are single-use, expire after 5 minutes and name the domain. One wallet belongs to one account.
- **Chain results** are read at finalized commitment. The browser's word is never used.
- **Limits:** 20 mint quotes an hour and 3 artworks a day per account, plus limits on sign-in, registration and uploads.

Remaining risks:

- **Mint authority key stolen:** the thief could mint without approval and change statuses, but not move users' NFTs.
- **Mint authority key lost:** no more mints or status changes in those collections.
- **`ASSET_SEED_SECRET` changed:** the same account or tree could mint twice, and the collections would no longer be found.
- **One person, several accounts:** Naturre does not check that accounts belong to different people.
- **Hero visits:** a signed vote proves who voted, not that they went to the tree.
- **`/api/certificates/verify` is public** and makes one chain read per call. Add a rate limit at the host if it is abused.
- **Script injection:** injected code cannot read the long-lived token but could act as the user while the page is open. There is no Content Security Policy yet.
- **No external security review has been done.**

## 19. Environment variables

Template: `.env.example`. Check with `npm run check:env`, which never prints secrets.

| Variable | Secret | Purpose |
|---|---|---|
| `NEXT_PUBLIC_SOLANA_CLUSTER` | | `localnet`, `devnet` or `mainnet-beta` |
| `NEXT_PUBLIC_SOLANA_RPC_URL` | | RPC used by the browser. Everyone can see it. |
| `SOLANA_RPC_URL` | Yes, if it holds a key | RPC used by the server |
| `PRICE_RPC_URL` | Yes, if it holds a key | Mainnet RPC for the price. Optional. |
| `NATURRE_ALLOW_MAINNET` | | Must be `true` on Mainnet |
| `NEXT_PUBLIC_CONVEX_URL` | | Convex deployment |
| `NATURRE_SERVER_SECRET` | **Yes** | Shared by Next.js and Convex. Set in both. |
| `NATURRE_APP_DOMAIN` | | Domain in wallet messages. Set in both. |
| `ASSET_SEED_SECRET` | **Yes** | Fixes every NFT address. Never change it after the first mint. |
| `MINT_AUTHORITY_SECRET_KEY` | **Yes** | Mint authority |
| `MINT_FEE_TREASURY` | | Public treasury address |
| `PINATA_JWT`, `PINATA_GATEWAY` | **JWT** | Hosted storage |
| `IPFS_PROVIDER`, `KUBO_API_URL` | | Local storage for testing |
| `NEXT_PUBLIC_IPFS_GATEWAY` | | Gateway for showing images |
| `NATURRE_ALLOW_DEMO_SEED` | | Convex only. Keep `false`. |
| `CERTIFICATE_IMAGE_URI` | | One picture for all certificates. Optional. |
| `CLAN_ART_REVIEW_REQUIRED`, `ARTWORK_MAX_PER_USER_PER_DAY` | | Default `true` and `3` |
| `NEXTAUTH_URL`, `NEXTAUTH_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | **Secrets** | Google sign-in |

## 20. Testing

| Command | What is real | Tests |
|---|---|---|
| `npm test` | Nothing: interface and server modules with fake services | 69 |
| `npm run test:convex` | The real backend functions, on an in-memory database | 60 |
| `npm run test:chain` | The real Metaplex Core program, on a local validator | 19 |
| `npm run test:live` | Devnet, Convex, IPFS and price feed. Calls the API code directly; test keys sign. | 92 checks |
| `npm run test:browser` | All of that through the interface in Chrome. A test wallet signs, not Phantom or Solflare. | 19 checks |

These categories overlap on purpose, so do not add them up. On a small computer add `-- --maxWorkers=1` and run one at a time.

**First-time setup**

1. Install the Solana CLI, then fetch Core for local tests: `solana program dump -u m CoREENxT6tW1HoK8ypY1SxRMZTcVPm7R94rH4PZNhX7d test/fixtures/mpl_core.so`
2. Create `.env.local`: `node scripts/qa/make-local-env.mjs devnet <mint-authority.json>`, then add `MINT_FEE_TREASURY`.
3. Put a Kubo binary in `~/.local/share/naturre-tools/kubo` and run `scripts/qa/local-stack.sh start`.
4. Set `NATURRE_SERVER_SECRET` and `NATURRE_APP_DOMAIN` in Convex with `npx convex env set`.
5. Fund the mint authority with free Devnet SOL from <https://faucet.solana.com>, then `npm run nft:setup`.

**Devnet runs** create test accounts, so use a throwaway database:

```bash
export QA_TREASURY_KEYPAIR=<test-treasury.json>   # enables the refund checks
QA_CONVEX_DIR=$PWD npm run test:live              # enables the supply cap check
npm run build && npm start                        # then, in a second terminal
npm run test:browser
```

**Supply cap:** minting 2,222 NFTs is impractical. Instead, `test/convex/supply.test.ts` fills the last 40 places with 60 people competing and must end at exactly 2,222. `test:live` sets a clan's cap to one above Devnet's real counter and checks that the last place is given once and the clan then closes.

## 21. Preparing Mainnet

Nothing needs a program deployment. Mainnet SOL is needed for creating the collections (once), status changes, refund network fees and each user's own mint.

1. **Treasury:** choose the wallet that receives fees.
2. **Mint authority:** create a new key for Mainnet. Keep an offline backup.
3. **Secrets:** generate new `ASSET_SEED_SECRET`, `NATURRE_SERVER_SECRET` and `NEXTAUTH_SECRET`. Back up `ASSET_SEED_SECRET` with the authority key.
4. **RPC:** get a free endpoint from a Solana RPC provider for the browser, restricted to your domain. The public Mainnet RPC refuses requests from web pages (HTTP 403, checked 28 December 2026).
5. **Storage:** create a Pinata account and set `PINATA_JWT`. The free plan covers the test.
6. **Convex:** use the deployment you will launch with, because the badges are permanent and their records must be too.
   - **If the live site already uses it, do not deploy this branch's functions there on their own.** They differ from the ones `main` calls, so the live site could break. Release the site and the functions together, or start a new production deployment that becomes the real one.
   - Existing data has not been checked against the new schema. Export a backup and try the deployment on a copy first.
7. **Check:** `npm run check:env` must pass. It refuses local storage, a missing treasury, shared wallets, the Devnet test wallets and non-Mainnet RPC addresses.

| Setting | Devnet | Mainnet |
|---|---|---|
| `NEXT_PUBLIC_SOLANA_CLUSTER` | `devnet` | `mainnet-beta` |
| `NATURRE_ALLOW_MAINNET` | `false` | `true` |
| `NEXT_PUBLIC_SOLANA_RPC_URL`, `SOLANA_RPC_URL` | Public Devnet | Your endpoint |
| `MINT_AUTHORITY_SECRET_KEY`, `ASSET_SEED_SECRET`, `NATURRE_SERVER_SECRET` | Test values | New values |
| `MINT_FEE_TREASURY` | Test treasury | Real treasury |
| Storage | Kubo | `PINATA_JWT`, `IPFS_PROVIDER` empty |
| Convex | Local | Production |

## 22. First Mainnet test

Prices use SOL at $58.93 (Pyth, 28 December 2026). $5 is about 0.0848 SOL.

| Step | Paid by | SOL | USD |
|---|---|---|---|
| Three collections | Mint authority | 0.002039 | $0.12 |
| First Terra mint | Test user | 0.019465 | $1.15 |
| Revoke, then restore | Mint authority | 0.000010 | under $0.01 |
| Refund network fee | Mint authority | 0.000010 | under $0.01 |
| **Smallest useful test** | | **0.0215** | **$1.27** |
| Sylva mint | Test user | 0.019465 | $1.15 |
| Tree Certificate mint | Test user | 0.019694 | $1.16 |
| **Everything** | | **0.0607** | **$3.58** |

Where the $3.58 goes:

- **$3.00 reaches Naturre's own treasury** and can be spent again.
- **$0.27 is Metaplex's fee** and about $0.01 is transaction fees: gone for good.
- **$0.30 is account rent.** Badge and collection rent stays locked. The certificate's rent (about $0.07) mostly returns if its holder burns it.

**$5 is enough.** Put 0.008 SOL in the mint authority and 0.065 SOL in the test user's wallet, and keep the rest in reserve. Solana does not let a wallet keep less than about 0.00033 SOL unless it is emptied, so never fund to the exact amount.

1. Complete section 21, then fund the two wallets.
2. `npm run nft:setup -- --mainnet`. Expect three "created" lines and about 0.002039 SOL spent. **Stop** if it differs.
3. Compare the three addresses on Solana Explorer with the output.
4. Run the site from this branch against the Convex deployment chosen in section 21. Use two accounts: an admin, and a test user, because admins cannot approve their own artwork or refund their own mint. As the test user, register, link the test wallet, generate Terra artwork and approve it from an admin account.
5. Open the artwork on a public IPFS gateway. **Do not mint until it loads.**
6. Mint Terra with Phantom or Solflare. The wallet should show about 0.0195 SOL.
7. Check that the badge appears in the app and the treasury received the fee, and that the wallet cannot send the badge.
8. Revoke and restore it from the admin page, and check the status on Explorer.
9. Refund the fee with the treasury wallet, and check that a second refund is refused.
10. Run `npm run nft:reconcile`. Expect no errors.
11. If all is well, mint Sylva, then take one real tree through review to a certificate and check it at `/verify`. This needs two more accounts with the Nature Hero role and their own linked wallets. Heroes need no SOL.

These mints are real and permanent: the test account uses one of 2,222 places in each clan.

## 23. Troubleshooting and recovery

| Problem | What to do |
|---|---|
| "Minting is not open yet" | Set `MINT_FEE_TREASURY` |
| "Minting is not set up on this network yet" | Run `npm run nft:setup`, or `ASSET_SEED_SECRET` is wrong |
| Price quote unavailable | Wait. If it lasts, set `PRICE_RPC_URL` to a dedicated endpoint. |
| Mint paid but not shown | Run `npm run nft:reconcile`. It finds the mint on chain. |
| Status says "queued" | Check the mint authority's balance, then reconcile |
| "A refund for this fee is still open" | Wait two minutes and try again |
| Reconciler reports missing files | Pin them again. Their IDs and hashes are in `ipfsUploads`. |
| Artwork stuck in progress | It frees itself after 10 minutes |
| Badge problem you must stop now | Clear `MINT_FEE_TREASURY` and restart. All minting stops. |
| Mint authority key exposed | Stop minting. Move the collections' update authority to a new key from a trusted machine, then replace the secret. There is no script for this. |
| Convex data lost | Import the latest export, then reconcile. Without a backup, approvals, history and account links cannot be rebuilt from chain. |

## 24. Known limitations

**Not built, and named in the specifications**

- Live video evidence. Evidence is photos only.
- Confirming email addresses, and password reset.
- Assigning Heroes to a tree. Any two active Heroes can pick it from the queue.
- An admin switch to pause minting. See sections 7 and 11.

**Not tested**

- Anything on Mainnet.
- The Phantom, Solflare and Coinbase extensions.
- Pinata against the real service. Its code is tested with a fake.
- 2,222 real mints. See section 20.
- Production Convex data against the new schema.

**Waiting for a Naturre decision** (the specifications say not to build these without approval)

- Airdrops and carbon-credit proceeds: shares, snapshots, claims.
- Whether a certificate buyer must be a registered member. Today any wallet can receive one.
- How long to keep evidence, and who may see it.
- A multisig for the treasury and the mint authority.
- Legal terms for certificates.

**Other**

- Sylva's artwork has a small "008" in the corner, which every Sylva badge will carry.
- NFTs from earlier Devnet runs belong to deleted test databases, so they are on chain but not in the app.

## 25. Before public launch

1. The Mainnet test in section 22 passes.
2. `nft:reconcile` runs every few minutes on a host that stays online, with an alert when it fails.
3. An alert for a low mint authority balance. Keep about 0.05 SOL in it.
4. Convex backups on a schedule, and a second copy of the IPFS files.
5. Someone independent has reviewed the backend, because it enforces the approval and supply rules.
6. Decisions in section 24 made, or the related wording removed from the site.
7. Legal review of the certificate notice and privacy policy.

## Interface rules and missing artwork

- Show the server's quote before the wallet opens. Never calculate a price in the browser.
- Show a mint as complete only when `/api/tx/confirm` says `confirmed`.
- Never show exact coordinates or evidence publicly, and never use placeholder artwork or transaction links.
- Do not say the blockchain enforces Hero approvals or supply limits.

Still needed from design (sRGB, PNG or SVG): logos for the three collections (1000×1000), collection banners (3000×1000) and, if wanted, one certificate design (1000×1000). The website also wants milestone and Nature Hero badges, which are not NFTs in the specifications.

## Specification compliance

**PASS** is implemented and verified. **PARTIAL** is implemented but incomplete or not fully verified. **FAIL** is missing. **N/A** does not apply to this architecture or awaits a decision the specification reserves for Naturre.

Evidence: **R** backend rules in memory, **L** local validator, **D** Devnet, **B** browser on Devnet, **U** unit tests with fakes, **C** code reading only.

### Clan Identity specification

| ID | Section | Requirement | Result | Evidence and gap |
|---|---|---|---|---|
| C1 | 3, R1 | Only registered, active accounts can mint | PASS | R, D |
| C2 | 5 | The person verifies their account | PARTIAL | Wallet and Google accounts are verified; email addresses are not confirmed |
| C3 | 5, 7 | Wallet linked by a signed challenge | PASS | R, D, B |
| C4 | 7 | Wallet change or recovery never resets a claim | PASS | R, D. Password reset is missing. |
| C5 | 3, R2 | One badge per account and category | PASS | R, L, D, B |
| C6 | R3 | One account may join several categories | PASS | L, D, B |
| C7 | 3, R4 | Loss, revocation or refund never reopens a mint | PASS | R, L, D |
| C8 | R5, 8 | Transfer blocked on chain, for holder and Naturre | PASS | L, D |
| C9 | R6, 10 | 2,222 per category, 4,444 in total, safe under concurrency | PASS | R at 2,222, D with a lowered cap. Backend rule. |
| C10 | R7, 11 | Membership history survives loss of the badge | PASS | R, D |
| C11 | 11 | App shows held, not held and revoked states | PASS | C, U |
| C12 | R8, 12 | Revocation keeps badge, membership and mint record | PASS | R, L, D, B |
| C13 | R9, 12 | Restoration mints nothing and keeps history | PASS | R, D, B |
| C14 | 12 | Reason, authority, time and transaction recorded | PASS | R, D, B |
| C15 | 12 | Appeals | PARTIAL | Handled by the contact form and an admin. No appeal record. |
| C16 | R10 | Contributions belong to the account, not the token | PASS | R |
| C17 | R11 | Kept separate from certificates | PASS | L, D |
| C18 | 3, 9 | $1 in SOL at a live, validated price | PASS | U, D |
| C19 | 9 | Stale or invalid price stops minting | PASS | U |
| C20 | 5, 9 | Network cost shown separately, with quote time | PASS | D, B |
| C21 | 9 | Fee and mint are atomic; a failed mint keeps no fee | PASS | L, D |
| C22 | 13 | Roles separated; unauthorized actions fail | PASS | R, D, B |
| C23 | 13 | Multisig for sensitive keys "where practical" | N/A | Owner's decision |
| C24 | 13, 16 | Disabled category or pause stops minting | PARTIAL | Enforced, but there is no admin switch |
| C25 | 14 | Artwork and metadata on IPFS, nothing personal | PASS | U, D |
| C26 | 14 | Reliable pinning and redundancy | PARTIAL | Files are re-checked daily. Hosted storage and a second copy are not set up. |
| C27 | 15 | Transactions, status changes and fees recorded | PASS | R, D |
| C28 | 15 | Finality, retries, duplicates and timeouts handled | PASS | R, L, D |
| C29 | 16 | Clear refusals for every listed case | PASS | R, D |
| C30 | 6, 7, 18 | Anchor program, PDAs, IDL, upgrade authority | N/A | Replaced by Metaplex Core |
| C31 | 18 | Rules not enforced on chain are disclosed | PASS | Section 2 |

### Certificate specification

| ID | Section | Requirement | Result | Evidence and gap |
|---|---|---|---|---|
| T1 | 1, 5 | One certificate per verified tree, ever | PASS | R, L, D |
| T2 | 3 | Registered user with a Clan Identity | PASS | R, D. A revoked identity does not count. |
| T3 | 3 | $1 fee | PASS | D, B |
| T4 | 4 | Unique tree record with required data and photos | PASS | R, D |
| T5 | 4 | Live video | FAIL | Not built. The capture method is an open decision. |
| T6 | 4 | Two authorized Heroes, both different people | PASS | R, D, B. "Different" means different accounts and wallets. |
| T7 | 4 | Heroes are assigned to a tree | PARTIAL | Heroes pick from a queue |
| T8 | 4 | Verified in person | PARTIAL | Heroes get the exact location and sign notes. A visit cannot be proven. |
| T9 | 4 | Third-party verifiers | N/A | Described as future |
| T10 | 5 | All required data fields | PASS | R, D |
| T11 | 5 | Exact location, identity and evidence stay private | PASS | R, D, B |
| T12 | 5 | Evidence retention and access policy | N/A | Owner's decision |
| T13 | 5, 7 | Current holder comes from chain | PASS | L, D, B |
| T14 | 6 | Replay-resistant, authorized verification | PASS | R, D |
| T15 | 6 | Failed mint keeps no fee or entitlement | PASS | L, D |
| T16 | 1, 7 | Transferable | PASS | L, D |
| T17 | 7 | Transfers indexed and reconciled | PARTIAL | Works (D), but no schedule is set up |
| T18 | 2, 7 | Benefits, snapshots, claims | N/A | Not approved |
| T19 | 7, 9 | Public lookup and verification view | PASS | R, D, B |
| T20 | 8 | Five statuses with controlled changes | PASS | R, D |
| T21 | 8 | Admin revoke and restore | PASS | R, D |
| T22 | 8 | Changes recorded with actor, time, reason and case | PASS | R, D |
| T23 | 8 | Replacement never rewrites the original | PASS | R, D |
| T24 | 8 | Separate roles, logged privileged actions | PASS | R, B |
| T25 | 9 | Only approved metadata is published | PASS | D |
| T26 | 9 | Pinned and monitored files | PARTIAL | As C26 |
| T27 | 6 | Anchor certificate program | N/A | Replaced by Metaplex Core |
| T28 | 10 | Local validator tests and Devnet demonstration | PASS | L, D, B |
