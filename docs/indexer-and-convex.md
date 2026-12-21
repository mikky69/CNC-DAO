# Indexer and Convex

## Authority
The chain is the source of truth for ownership, supply, votes, verification and mint history. Convex is a cache and workflow store. Records reach Convex only from `/api/tx/confirm` (after on-chain verification) or the indexer.

## Indexer (`server/indexer`)
- `npm run indexer` (watch), `indexer:once`, `indexer:reconcile`.
- Pages `getSignaturesForAddress` (`before`/`until`) per program, processes oldest first, parses Anchor events from logs (`NaturreLogParser`), normalises payloads (camelCase, base58 keys, hex bytes, BN as string, snake_case enums).
- Commitment: `INDEXER_COMMITMENT` (default `finalized`). Checkpoints per program and commitment never move backwards.
- Dedup key `signature:eventIndex`, so replays are safe.
- `reconcile` re-reads tree, certificate, membership and category accounts and writes snapshots; `trackOwnership` reads Metaplex Core asset owners (bytes 1..33) into `ownershipSnapshots`.

## Protected sync functions
`convex/sync.ts` (indexer) requires `INDEXER_SYNC_SECRET`; `convex/server.ts` (Next.js API) requires `NATURRE_SERVER_SECRET`. Both ≥32 chars and fail closed when unset. Public read-only: `sync.indexerHealth`, `sync.programConfigs`.
