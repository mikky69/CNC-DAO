# Before Mainnet

Naturre runs on Devnet. The app refuses Mainnet unless `NATURRE_ALLOW_MAINNET=true`, and `npm run nft:setup` also needs `-- --mainnet`.

1. Try the full flow once on Devnet by hand with Phantom or Solflare.
2. Create the treasury wallet and set `MINT_FEE_TREASURY` to its public address. Keep its private key off the server.
3. Use a new mint authority key made for Mainnet, never a Devnet or test key. Decide who holds it, keep an offline backup and consider a key management service or multisig.
4. Generate new secrets (`NATURRE_SERVER_SECRET`, `ASSET_SEED_SECRET`, `NEXTAUTH_SECRET`) in the hosting provider's secret store. Back up `ASSET_SEED_SECRET`, because it can never change.
5. Choose storage that stays online, with a second copy of the files.
6. Use a dedicated RPC endpoint. The public one is rate limited.
7. Run `nft:reconcile` on a schedule, with alerts on errors and on a low mint authority balance (it pays for status changes and refund network fees).
8. Have someone independent review the backend, since it enforces the approval and supply rules.
9. Get legal review of the certificate notice, benefit wording and privacy policy.
10. Migrate or reset existing Convex data to the current schema.
