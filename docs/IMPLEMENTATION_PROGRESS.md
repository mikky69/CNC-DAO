# Naturre NFT Implementation — Progress Log

Working log for the multi-stage implementation. Newest entries last.

| # | Stage | Status | Evidence |
|---|---|---|---|
| 1 | Reinspection (specs in ~/Downloads, artwork folder, codebase) | Done | Specs: Clan Identity v1.0, Certificate v1.0 |
| 2 | `naturre_clan` program (Token-2022 NonTransferable badge) | Done | `cargo test -p naturre_clan` 10/10; Anchor localnet |
| 3 | `naturre` program hardening + certificate lifecycle | Done | `cargo test -p naturre` 3/3; Anchor localnet |
| 4 | Localnet tooling (upgradeable test deploy, mpl-core dump, Pyth fixtures, key setup, IDL sync) | Done | `npm run test:anchor` → 48/48 |
| 5 | Convex auth (sessions, RBAC, rate limits), wallet linking, sync/server modules | Done | `npm run test:convex` → 28/28 |
| 6 | Server services (attestor, IPFS, image generation, tx builders) | Done | `test/unit/server.test.ts` 15/15; builders on localnet (Anchor suite) |
| 7 | Frontend integration (wallet provider, clan, certificates, gallery, admin) | Done | `npx vitest run` 18 files / 69 tests (2026-12-21) |
| 8 | Indexer (clan/certificate events, pagination, runner) | Done | `test/indexer` 8/8; real-tx parsing on localnet; Anchor suite 52/52 |
| 10 | Cookie sessions + CSRF, Kubo IPFS, template image provider, owner artwork mapping | Done | vitest 77/77, Convex 33/33, Anchor 52/52, cargo 13 (2026-12-22) |
| 11 | Localnet clean-room live E2E (real app, browser, wallets, chain, IPFS, indexer) | Done | 12/12 checks, 37 screenshots: `artifacts/naturre-localnet/` |
| 12 | Devnet deployment | **Blocked** | Devnet faucet closed (HTTP 410); deployer needs ≈5.5 Devnet SOL. See `artifacts/naturre-devnet/FINAL-DEVNET-REPORT.md` |
| 9 | Docs, env template, final report | Done | `docs/*.md` (10 new docs), README testing section, `.env.example`, `npm run check:env` |

## Decisions recorded
- Clan token standard: Token-2022 (NonTransferable + MetadataPointer + TokenMetadata). Spec lists "SPL NFT" as confirmed.
- Certificate token standard: Metaplex Core (existing, transferable, collection-verified), program `naturre`
  (separate from `naturre_clan`, satisfying "separate certificate programme").
- Identity: HMAC-SHA256(ACCOUNT_HASH_PEPPER, "naturre:account:v1:" + Convex user id); attestor co-signature.
- Login failures are returned (`{ok:false}`), not thrown, so the rate-limit increment commits (Convex rolls back thrown mutations). Found by test.
- Legacy `convex/auth.ts`, `admin.ts`, `validators.ts` removed: plaintext session tokens, client-supplied admin ids, off-chain tree acceptance. Superseded by `convex/lib/auth.ts` + on-chain review.
- `convex/seed.ts` is internal + opt-in (`NATURRE_ALLOW_DEMO_SEED=true`); no fake "minted" trees or fabricated stats.
- Certificate number reservation: one outstanding certificate build at a time, lock lapses at blockhash expiry (`server.reserveCertificateNumber`).
- Wallet provider defaulted to mainnet-beta RPC; now uses lib/solana/config (localnet default). SolanaProvider mounted in app/layout.tsx.
- Verifier "Mint NFT"/"Reset to Pending" buttons removed: verifiers sign on-chain review_tree votes; only the owner mints after quorum.
- Tree registration no longer reports success when the backend write fails.
- NFT gallery no longer shows a fabricated `CNC…sol` token id; shows indexed asset address + explorer link or "Not yet minted".
