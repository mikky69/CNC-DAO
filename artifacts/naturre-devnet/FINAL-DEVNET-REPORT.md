# Naturre NFT: Devnet Deployment, Integration, Live Simulation and QA Report

- **Repository:** `mikky69/CNC-DAO`
- **Branch:** `feature/naturre-smart-contract`
- **Base commit:** `c6f8c56`. All work since then is uncommitted and has not been pushed.
- **Report date:** 2026-12-22

## Verdict

**DEVNET DEPLOYMENT BLOCKED**

The programs and the application were tested end to end on a clean local Solana validator (localnet):
- The real production app, driven in a real browser.
- Real wallet signatures.
- A real IPFS node.
- The real indexer.

Every step passed.

Nothing has been deployed to Devnet. The Devnet deployer wallet holds 0 SOL. Solana's automated Devnet faucet is closed: it returns HTTP 410, "The RPC faucet is closed on this cluster". The web faucet at faucet.solana.com requires a human GitHub login and a captcha, which an automated agent cannot complete.

No result in this report is a Devnet result. Localnet results are labelled as localnet throughout.

---

## A. Summary

| Area | Status | Evidence |
|---|---|---|
| Security hardening (cookie sessions, CSRF, deploy guards, separate Devnet keys) | Done | Section C |
| Clean localnet deploy and initialisation (guarded script) | Done | Section D |
| Live browser end-to-end test on localnet (12 checks) | 12/12 PASS | Section F |
| Terra and Sylvia clan mints (localnet) | Done, real transactions | Section F |
| Tree Certificate: register → 2 approvals → mint → transfer → lifecycle | Done, real transactions | Section F |
| Negative cases (duplicates, unauthorised actions, invalid transitions) | All refused | Section F |
| Screenshots | 37 localnet screenshots | Section H |
| Regression suites | All pass | Section G |
| Cost analysis | Measured on localnet, repriced at the live rent rate | Section I |
| **Devnet deploy and mints** | **Blocked: no Devnet SOL** | Section J |

## B. Environment

| Item | Value |
|---|---|
| Toolchain | Anchor 0.30.1; Solana CLI 1.18.26; Next.js 14.2.5 (production build); Convex 1.45 (local backend); Kubo 0.43.2; Playwright-core 1.65.2 with Chromium |
| Program `naturre` (Tree Certificates) | `E6wG3g53YnSuzgzrpJF9zFXFGh7dhraSGejKpRQETjUp`. 763,824 bytes. |
| Program `naturre_clan` (Clan Identity) | `JYRtGkdzKyGPnUmepVXK2F4QtAWSsjHvFS2CZnJuwrJ`. 569,024 bytes. |
| Metaplex Core | `CoREENxT6tW1HoK8ypY1SxRMZTcVPm7R94rH4PZNhX7d`. On localnet it is loaded from a fixture; it already exists on Devnet. |
| Devnet deployer (dedicated, not the owner's wallet) | `EJDdgYYNzKEie9rTJfsATVStiVj9hymgSzXdcETPKDpq`. Balance 0 SOL at 2026-12-22T09:09Z. |
| Other Devnet test wallets (public addresses only) | Attestor `BeQbgoqcbnKxtUgNfGuN1nTqGzop79w3kmbCiwELiJtN`<br>Planter `3oMnKm3R6bjAevujDEjUegggvQVcDGDTMxCzfST2n8xn`<br>Hero A `BaGsmjCYyvhBC5GwBVEU7i9jEPiKFH9Yrr4GheaKJj3R`<br>Hero B `Eu48baaSw8xmWLCqnfN9bvrcwm1cX12TzQujuZNvkgwq`<br>User 2 `F6wmZ6ZpnqPzpgcJNVmG1quktnqPo5UteXjEr8HRRM6Q`<br>Outsider `HqpkT3xjf4Z28C8iUatfRt5L2C3gHyMMbdZvDvLCjrii` |
| Key storage | Keys are kept in `~/.config/solana/naturre-{devnet,localnet}/` (directory mode 700, files 600), outside the repository. They are never printed, logged, uploaded or shown in screenshots. |

## C. Security work

1. **Sessions moved into an httpOnly cookie.**
   - The long-lived session token now lives only in a cookie that page scripts cannot read: `naturre_session`, or `__Host-naturre_session` with the Secure flag on HTTPS; always SameSite=Strict.
   - The page holds only a 15-minute signed access token, kept in memory.
   - Tokens left in `localStorage` by older builds are migrated into the cookie once and then deleted.
   - Logout revokes the session and every access token issued from it.
2. **CSRF protection.** Every cookie-authenticated `/api/auth/*` route requires an `x-naturre-csrf` header and a same-origin `Origin` header. Both were tested by hand with curl and pass.
3. **First admin bootstrap.**
   - `bootstrap:bootstrapSuperAdmin` is an internal Convex function, run only from the command line.
   - It works only while no super-admin exists, and every run is audited.
   - Admin permissions were never bypassed.
4. **Guarded deploy script** (`scripts/deploy/deploy-program.sh`).
   - It refuses Mainnet in three ways: by cluster name, by an RPC URL containing "mainnet", and by the Mainnet genesis hash.
   - Before deploying it checks that the keypair, `declare_id!` and the IDL address all match.
   - It prints a funding preflight and refuses if the balance is too low.
   - It is a dry run unless `--yes` is passed.
   - It never passes `--final`, so upgrade authority is kept.
   - Tested: it correctly refused Mainnet, an empty cluster, a Mainnet RPC URL, and an insufficient Devnet balance.
5. **Dedicated Devnet keys.** The owner's personal wallet is not used. Deployment failure logs, which can contain a buffer recovery seed phrase, go to `artifacts/**/logs/`, which is gitignored.
6. **Secret scan of artifacts and scripts:** clean. No env secret values, keypair byte arrays or seed phrases were found.
7. **Fees stay disabled.** Clan fee mode is "disabled" and certificate fee mode is 0. No treasury address was guessed.

## D. Clean localnet deployment

Everything was reset first: a fresh ledger, a fresh Convex backend and new QA accounts. The ledger kept full transaction history (`--limit-ledger-size 50000000`).

| Step | Result |
|---|---|
| Deploy `naturre` (guarded script) | Slot 448; upgrade authority = localnet deployer `2tQFFHUYGGvWWD4Me8oHSqQFAfSVDQG3Se726XgzXwVs` |
| Deploy `naturre_clan` | Slot 565; same authority |
| `initializeClan` | `3qKBMc3uo2eDRJiwJ1R1FX5hEqDgU5w27ujLX7pqe1ukuxRHfMAUPtwKVAxWTruPZtms6kWsZzjLysocR6mbfBkP` |
| `initCategory` Terra (1, NTRA, 2,222) | `5YLgq1o8Spwp1jgvKTM4hUanK7m1B9jWHM6zr5G9qgiVgrqfkQFcJqaigqPnKFQqjfTzJugDqK2f2x4VUaxS9Yi` |
| `initCategory` Sylvia (2, NSYL, 2,222) | `3Q3mWDEfnjUDbUnLDwpriqujuLGrEsFP8eH3sDUnC2VF1MiL8E4a7Vm5tGrw1nNhJgfoG47bbvkLCDjfd4udM2B5` |
| `initializeProtocol` | `5FJukibum46z1XBu1vtqjK47HdheNT8pu7qZvekjhmF4rrKmNqE3AjzcJmoHEK8VAoWNTrMxWfbAoFwMvi59HbP4` |
| `initializeTreeCollection` | `52xJ5DtFAiSf8jYjsHG6QWsLvbBUSHqyrSnuvt26anPfFUvYA5yq3ubBXVg3AEJtyeZZH5vfxNHpCf3GCMrTBfQd` |
| Settings read back from the chain | `requiredApprovals` 2; `requireClanMembership` true; certificate fee mode 0; clan fee disabled; max total supply 4,444 |
| Indexer (first pass) | 7 transactions, 5 events, 0 errors; both categories reconciled |

The full public record is in `artifacts/naturre-localnet/deployment.json`.

**Artwork mapping (owner decision, 2026-12-21):**
- Terra = male artwork (`Pasted image.png`), Guardian of the Earth.
- Sylvia = female artwork (`Pasted image (2).png`), Guardian of the Forest.
- The original files are untouched.

**IPFS content IDs (CIDs)**, pinned on the self-hosted Kubo node:

| Item | CID |
|---|---|
| Terra image | `bafybeicou3gz6rxkv4ueevtaqtnf3anccj2xgksvke664cwdwobntx6pta` |
| Terra collection metadata | `bafkreibvg7s6q4ny5nm44si6woqtse6wca34suatbgcl5qrxhcn2ijngky` |
| Sylvia image | `bafybeiaa5qtdmkcejhj4a5oafzlfhqnww5gfkw2a5hvvxdc6kmm7lalcla` |
| Sylvia collection metadata | `bafkreic36ur5azhuvdpagrkpvaf5kvnutzjg7ayhv3xj5gnxtmibxelph4` |
| Tree Certificate collection metadata | `bafkreiakj7yzczcs7les4soegyjxmcepkffe3h6yk3c3hr2gsbfg35woue` |

## E. Devnet deployment

**Not performed.** No Devnet transactions exist, so none are listed. The full deployment sequence is scripted and has run cleanly on localnet. Section J lists the exact commands to run once the deployer is funded.

## F. Live end-to-end results (localnet)

**How the test ran.** The script `scripts/qa/e2e-live.ts`:
- Drives the production Next.js build in Chromium.
- Signs through a Wallet Standard test wallet. Its keys stay in the Node process; the page only receives signatures.
- Confirms each transaction at `finalized` commitment, then runs the indexer and reconciler.

**Test accounts.** The five test accounts use addresses of the form `<persona>+20261221-5cde@naturre-qa.test`.

### Transactions (real signatures, localnet)

| Action | Signature |
|---|---|
| Approve validator: Hero A | `5Ubv9Fe3TbC5tMhbRtdjfdayC7VctkjvHEbztwn7aKxng1ptCxzn4Srb3RPGitw7cbD17Z8GapqoPgmhtrz3hCfV` |
| Approve validator: Hero B | `4M3fpeZDqWQzQ2u9Zvx4bC1ba2VuChGRwqvdS5sex9pRjLSzgbFGdwZ17VbBwbvTcnvWh842b4eL8SLwXhBgopof` |
| **Terra Clan Identity mint** (planter) | `N1D7BkpKkF7QxsMvhihfjq3qUwref2koYDAmrAGNr5ATzbQfHrschC1MhB7nwV7zb88VBfMJzzPH129Sr1Wg2FM` |
| **Sylvia Clan Identity mint** (user 2) | `3amK5iAee8AvUyt9vqDpKgE8KydEhWJKzFaixt4FtFXPd5exVe8eeZkVto2tua1wg7vTq5uPCLdLb85VXzPL7mSN` |
| Submit tree | `4HTW4bScGheg5Kc2PmSZHArMbGKxbGJfXxXvZXXF9fkhkf5L5iVFFYLfyuH6X8W8w33wJSTvobR7BnpTRVGwCjaf` |
| Review tree: Hero A (approval 1) | `q5qFjgD2i8k1FtHthTgsAHC5sNkiM49baUNvqSLQwt5VUJiXRm85oap7WWnKo9Uugmrq2GGGBcfX2tg5dnTmenA` |
| Review tree: Hero B (approval 2) | `2zewXxxobZ1LzKcmDG32FvCqFX5bwxXqVVCKHn3rd9BWkwkbMgmAH11VwPSzTDTWKNScpx5hNu6z3k95o9rfjU8V` |
| **Tree Certificate mint** (NTR-CERT-000001) | `4CjHtr5o8CHajaUmyvkDcqWJA8rbEbEREQ2uqf5HyxHVeRuioaoFNHGRScNXhbKhnRUmZwYyXbKSfDR3jncAFDBp` |
| Certificate transfer, planter → user 2 (asset `AU3CMmBhrMxM6NzQo7j7Sb3C8t7KmM8mVabupu4mSEic`) | `xosW8rpgtc7RGwfJ62iLLmf2knqEvk6LYSW55aKXgL39pvkRbPsXRKLx8Rs3ctSr5YuQg9GAGdkVj9QJCPevm24` |
| Lifecycle: active → at risk | `2Lqoww38yiQFzNqkkP3Bmv3BanXzsYA86bZFjX9tsJMpsmTvnEBW4peRDXPBXJV7VchpV1fpZEJzHPj7eq5WG8kb` |
| Lifecycle: at risk → active | `2vnqRBBHu7WbrTrja448bNeuqhUNKUVjCQmEeRiSjG2coRXbmouRzrfni3EPn766K1z4jxbgrCFVFbpDtCoyDGCF` |
| Lifecycle: active → revoked | `2nMpd96YdDB3AGdA9rA3qBzEkWZaDBFuNqgdLtJuGgFkHmiixs6nm8cywaBgEVwLTPSoz6UMvfbkv8NdQjDfz6su` |
| Lifecycle: revoked → restored | `VBhQ7j7XB3SASH2eoHbNqFzWqcyh2eLLN2hAfFjjxhB477uBqyfJ7ewLiym7KjfLiHvbtzwnNDJpyU3BeNNYLNS` |
| Terra membership revoked | `5SSvNoDAtp2WMMZ2YQeVvMNQmoXRv6UsQaLtRSCQh9ZvTzMNLdwtMZuoULYuHZmCJpRpZzP8kosizqm41XFZnM7` |
| Terra membership restored | `4XAio99qGTXaRnbPbyZsRiQAcY4Kx62gUpg8Di3gWYaS9K4tipNvmDBhszDknaiuRVZ26sDoJvTPhL13GKGPBRV8` |

**Expected-failure attempt.** The test also tried to restore a certificate that was still active. The wallet signed `2r6Hs1wvc9UDTTA1hCXTApKxz5Qwf4gNCV5skJTX7GVNVQAwKbVDEduKAsFy4H5djHY4Ruayyu6FheTLmGGYTSBe`, and the program rejected it with `InvalidStatusTransition` (error 6026). The transaction never landed on-chain.

### Checks

| Check | Result |
|---|---|
| Session cookie is httpOnly + SameSite=Strict | PASS |
| No session token in `localStorage` | PASS |
| A wallet already linked to another account is refused | PASS |
| Duplicate Terra: UI shows "held" and no generate button | PASS |
| Duplicate Terra: server refuses generation (HTTP 409) | PASS |
| No certificate mint button before 2 approvals | PASS |
| Duplicate Nature Hero approval rejected | PASS |
| New owner sees the transferred certificate | PASS |
| Previous owner no longer holds the certificate | PASS |
| Invalid lifecycle transition refused, with a readable message | PASS |
| Non-admin cannot open the admin dashboard | PASS |
| Outsider wallet signing `revoke_certificate` directly is rejected on-chain (`Unauthorized`, 6000) | PASS |

### Other verified behaviour

- **Artwork pipeline.** Each badge image is made by the free local template provider (palette, vignette and clan frame on the approved artwork; no AI and no external service). It is pinned to Kubo and reviewed by the admin before the member can mint. The admin cannot review their own artwork.
- **Revoked badges.** A revoked membership shows as a greyscale card tagged REVOKED. After restore it shows RESTORED.
- **Status history.** The certificate's history lists every transition with its transaction link.
- **Ownership tracking.** Ownership changes made outside the app (the Metaplex Core transfer) are picked up by the ownership reconciler.

### Defects found and fixed during the run

1. **Tree registration dropped the planting date.** The form collected it but never sent it. It is now passed through (`app/tree-reg/page.tsx`).
2. **Clan "Guardian title" was empty in Convex.** The sync snapshot now copies name, symbol and title from the chain account.
3. **Nature Hero account hash was not recorded** after wallet linking, which blocked the validator approval step. Linking now calls `/api/account/identity`.
4. **The admin page showed raw simulation dumps** when the program rejected an action. It now shows "Rejected by the programme: <reason> (<code>)."
5. **Anonymous visitors caused 401 console noise** from `/api/auth/token`. It now returns `{accessToken: null}`.

### Observation (not a defect)

`solana-test-validator`'s on-chain clock ran about 6 hours 15 minutes behind wall time:
- Validator block time: 01:25Z.
- Actual time: 07:40Z.

As a result, certificate "Issued" times on localnet look early. Devnet uses real cluster time.

## G. Regression suites (2026-12-22, after all changes)

| Suite | Result |
|---|---|
| `npx tsc --noEmit` | Clean |
| `npx vitest run` | 18 files, 77/77 pass |
| `npx vitest run --config vitest.convex.config.ts` | 33/33 pass |
| `cargo test --workspace` | 13 pass |
| Anchor suite (`npm run test:anchor`) | 52/52 pass |
| `next build` (production) | Succeeds |

The first Anchor run failed 2 oracle tests with `StalePrice`. The synthetic Pyth price fixtures had been generated about 15 hours earlier, which exceeds the maximum price age. The suite's own command, `npm run test:anchor`, regenerates them first; with fresh fixtures all 52 pass. This is not a code regression.

## H. Screenshots

There are 37 localnet screenshots in `artifacts/naturre-localnet/screenshots/`:

| Files | Flow |
|---|---|
| `00`–`05` | Homepage, registration, dashboard, wallet connect, link, and link refused |
| `06`–`07` | Hero applications; validators approved on-chain |
| `08a`–`08e` | Terra: before, generated, admin review, ready to mint, minted |
| `09a`–`09e` | Sylvia: the same steps |
| `10a`–`12b` | Tree registration, evidence, awaiting approvals, verification queue, duplicate approval rejected, verified, certificate minted |
| `13`, `13b` | Transfer: new owner's view, previous owner's view |
| `14`–`16` | Admin lifecycle, status history, non-admin refused |
| `17a`–`17b` | Membership revoked and restored |
| `18`–`20` | NFT gallery (network tile: "Localnet"), the user's own NFTs, dashboard |
| `21`–`23` | Mobile (390 px wide): clan, gallery, certificates |

There are **no Devnet screenshots**: `artifacts/naturre-devnet/screenshots/` will be filled by the same script after the Devnet deploy. No screenshot contains a private key or secret.

## I. Cost analysis

### Method

- Every successful localnet transaction was read back from the chain (`scripts/qa/cost-report.ts`, output in `artifacts/naturre-localnet/costs.json`).
- **Fees** are the amounts actually charged: 5,000 lamports per signature, and 0 priority fee, because the app sets none.
- **Rent** is the rent-exempt deposit for each account a transaction creates, repriced at the **live Devnet/Mainnet rate of 2,575 lamports per byte**, including the 128-byte account overhead.
  - I verified this rate against `getMinimumBalanceForRentExemption` on both clusters.
  - `solana-test-validator` uses an older 6,960 lamports per byte, so raw localnet rent would overstate costs by about 2.7×.
- **Rent is effectively permanent.** Neither program has an instruction that closes accounts, so this rent is never returned.
- **Who pays.** The user's own wallet pays the fee and rent for their mint and tree submission. Each Nature Hero pays for their own review, and the admin pays for lifecycle actions. The server attestor co-signs and pays nothing.
- **Exchange rate.** SOL/USD **$56.71** from CoinGecko (`api.coingecko.com/api/v3/simple/price`, `last_updated_at` 1797927102 = 2026-12-22 08:11:42 UTC), fetched at 2026-12-22T08:12:27Z. A second source (Coinbase) did not respond.
- **Devnet costs.** No actual Devnet costs exist, because nothing was deployed there. Devnet uses the same rent rate and fee schedule as Mainnet, so the figures below also predict Devnet.

### Per action

Sizes are the data bytes of each account the transaction creates; lamports are at the live rate.

| Action | Signatures | Fee | Accounts created (bytes) | Rent | Total | USD |
|---|---|---|---|---|---|---|
| Clan Identity mint | 2 | 10,000 | membership record 454 + token account 174 + Token-2022 mint 515 | 3,932,025 | **3,942,025** | **$0.2236** |
| Tree submission | 2 | 10,000 | 94 + 425 + 41 | 2,430,800 | 2,440,800 | $0.1384 |
| Nature Hero review (each) | 1 | 5,000 | vote record 146 | 705,550 | 710,550 | $0.0403 |
| Tree Certificate mint | 3 | 15,000 | certificate record 516 + Metaplex Core asset 390 | 2,992,150 | 3,007,150 | $0.1705 |
| Certificate transfer | 1 | 5,000 | none | 0 | 5,000 | $0.0003 |
| Lifecycle change (each) | 1 | 5,000 | status record 162 | 746,750 | 751,750 | $0.0426 |
| Membership revoke or restore | 1 | 5,000 | record 129 | 661,775 | 666,775 | $0.0378 |
| Validator approval | 1 | 5,000 | 208 | 865,200 | 870,200 | $0.0493 |

**A full certificate** (submission, two reviews and the mint) costs 6,869,050 lamports (0.006869 SOL, $0.3895). Of that, the planter pays $0.3090 and each hero pays $0.0403. Fees are under 1% of every action's cost; rent dominates.

### Scaling

| Volume | Clan Identity mints | Full certificate flows |
|---|---|---|
| 10 | 0.0394 SOL ($2.24) | 0.0687 SOL ($3.90) |
| 100 | 0.3942 SOL ($22.36) | 0.6869 SOL ($38.95) |
| 1,000 | 3.9420 SOL ($223.55) | 6.8691 SOL ($389.54) |

### One-time deployment (Mainnet estimate; identical on Devnet)

| Item | Lamports | Source |
|---|---|---|
| `naturre` program data + program account | 1,967,714,575 | Live rent for 763,824 + 45 bytes, plus 36 bytes |
| `naturre_clan` program data + program account | 1,466,104,575 | Same method, 569,024 bytes |
| Deploy transaction fees | 6,989,179 | Measured: 798 + 595 write transactions at 1,000 micro-lamports per compute unit |
| Initialisation (5 transactions) | ≈ 6,107,000 | Measured at the localnet rate, then repriced (approximate) |
| **Total permanent cost** | **≈ 3,446,915,000 (3.447 SOL, ≈ $195.47)** | |

**Peak funding needed** is about **5.5 SOL** for programs deployed one after the other. Each deploy temporarily needs a second copy of the binary as a buffer account (1.967 SOL for `naturre`), which is refunded when the deploy completes. This is why the Devnet blocker asks for about 5.5 SOL even though only about 3.45 SOL is spent.

**Priority fees** were negligible here, about 4,200 lamports across all deploy transactions. Under Mainnet congestion, a price 1,000× higher would add only about 0.004 SOL.

## J. Blockers, risks and next steps

### Blocker 1: Devnet SOL

The deployer `EJDdgYYNzKEie9rTJfsATVStiVj9hymgSzXdcETPKDpq` needs about **5.5 Devnet SOL**. Devnet SOL has no monetary value; do not send real SOL.
- The RPC faucet returns HTTP 410. Ankr requires an API key.
- Fix (owner action, about 2 minutes): sign in at https://faucet.solana.com with GitHub and request Devnet SOL for the address above. Alternatively, send Devnet SOL from any Devnet wallet.

Once the deployer is funded, these commands complete the Devnet work. They are the same ones verified on localnet.

```bash
export NATURRE_DEPLOYER_KEYPAIR=~/.config/solana/naturre-devnet/deployer.json
scripts/deploy/deploy-program.sh devnet naturre --yes
scripts/deploy/deploy-program.sh devnet naturre_clan --yes
NATURRE_ATTESTOR_PUBKEY=BeQbgoqcbnKxtUgNfGuN1nTqGzop79w3kmbCiwELiJtN npx tsx scripts/deploy/init-cluster.ts devnet
node scripts/qa/make-local-env.mjs devnet ~/.config/solana/naturre-devnet/attestor.json
npx tsx scripts/qa/e2e-live.ts devnet
npx tsx scripts/qa/cost-report.ts devnet
```

The test wallets (planter, heroes, user 2) also need about 0.05 Devnet SOL each. The deployer can fund them.

### Blocker 2: public metadata hosting

- On-chain metadata URIs are `ipfs://` CIDs, never localhost URLs.
- The CIDs are pinned on a self-hosted Kubo node. Kubo is free and needs no account.
- Public gateways returned HTTP 429 (rate limited) for our test fetches. Public retrievability was therefore **not verified**.
- For Devnet, and especially for Mainnet, the content must be served by an always-on, publicly reachable IPFS node. Options:
  - Run Kubo on a server.
  - Use a pinning service. That would be a new third-party dependency and needs the owner's decision.
- No paid service was introduced, and no Pinata account was requested.

### Residual risks

- No external audit has been done.
- No account-closing instructions exist, so all record rent is permanent.
- The attestor key sits on the web server; a KMS or HSM is recommended.
- A Content Security Policy is still needed against XSS.
- The upgrade authority should move to a multisig before any public deployment.
- Fee and treasury decisions remain disabled until the owner approves them.

The full list is in `docs/security-and-risks.md`.

### Not done (by rule)

- No Mainnet action.
- Upgrade authority not renounced.
- No production NFTs.
- No commit or push since `c6f8c56`.
