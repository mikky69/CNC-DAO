# Localnet Development and Tests

Localnet only. Do not deploy with the default Solana CLI config: on this machine it points at mainnet-beta.

```bash
npm install
npm run localnet:setup          # scripts/localnet/setup-keys.sh + fetch-programs.sh (mpl-core dump)
node scripts/localnet/gen-pyth-fixtures.mjs
anchor build && npm run sync-idl
cp .env.example .env.local      # fill secrets locally; never commit
npm run check:env
```

| Command | What it covers |
|---|---|
| `npm run test:rust` | `cargo test` unit tests for both programs |
| `npm run test:anchor` | `anchor test` on a local validator: programs, server tx builders and indexer against real transactions |
| `npm run test:convex` | Convex functions with `convex-test` (in-memory, not a deployment) |
| `npm run test` | Frontend, server unit, indexer (mocked RPC), e2e flows (mocked Convex) |
| `npx tsc --noEmit` / `npx next build` | Types and production build |

Only `test:anchor` exercises a blockchain. Everything else uses mocks or in-memory backends.
