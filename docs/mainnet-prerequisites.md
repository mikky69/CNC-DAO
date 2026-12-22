# Prerequisites Before Devnet or Mainnet

Nothing has been deployed. `NATURRE_ALLOW_MAINNET=true` is required for the app to accept a mainnet cluster; do not set it until all items are done.

1. External security audit of `naturre` and `naturre_clan`.
2. Fresh program keypairs and upgrade authority held by a multisig; documented upgrade process.
3. Attestor key in KMS/HSM; rotation drill on devnet.
4. Production secrets generated and stored in the hosting secret store (`NATURRE_SERVER_SECRET`, `INDEXER_SYNC_SECRET`, `ACCOUNT_HASH_PEPPER`, `NEXTAUTH_SECRET`, `PINATA_JWT`).
5. ~~Owner approval of Terra/Sylvia artwork mapping~~ Done 2026-12-21 (Terra = male, Sylvia = female).
6. Owner decisions on fees, treasury, refunds, recipient policy, lifecycle evidence, privacy precision. Until then fee configs stay disabled.
7. Session token moved to httpOnly cookie; challenge cleanup cron.
8. Devnet rehearsal: init protocol/clan, categories with real supply, validators, end-to-end mint, indexer on `finalized`, reconcile.
9. Legal review of metadata notice and terms.
