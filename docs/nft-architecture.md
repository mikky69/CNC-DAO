# NFT Architecture

Naturre's NFTs are standard **Metaplex Core** assets. There is no custom Solana program: the Next.js server builds each mint, Convex holds the rules and records, and Metaplex's already-deployed program (`CoREENxT6tW1HoK8ypY1SxRMZTcVPm7R94rH4PZNhX7d`) does the on-chain work.

Both technical specifications name Anchor as the framework. The project owner replaced it with Metaplex Core on 2026-12-28 to avoid the cost of deploying programs. The consequences are listed under "Who enforces what".

## Assets

| | Clan Identity | Tree Certificate |
|---|---|---|
| Collections | Terra, Sylva | Naturre Tree Certificates |
| Limit | 2,222 per clan, 4,444 total | One per verified tree |
| Transfer | Never (permanently frozen) | Free |
| Metadata link | Locked for good | Changeable only by the mint authority |
| On-chain attributes | `clan`, `status` | `certificate_id`, `tree_id`, `status` |
| Statuses | active, revoked, restored | active, at_risk, deceased, replaced, revoked |

Each NFT has a fixed address derived from `ASSET_SEED_SECRET` and what it stands for (account + clan, or tree ID). Core refuses to create a second asset at the same address, even after a burn. That is what makes duplicates impossible on chain, so the secret must never change after the first mint.

## Who enforces what

| Rule | Metaplex Core | Naturre backend |
|---|---|---|
| Clan badge cannot be transferred, burned or unfrozen | Yes | |
| Clan badge metadata link cannot change | Yes | |
| One NFT per account and clan, or per tree | Yes, for our derived addresses | Also checked |
| Fee and mint succeed or fail together | Yes (one transaction) | Sets the amount and checks what was paid |
| Only Naturre can mint into a collection or change a status | Yes (authority signature) | |
| Two different Nature Heroes approved the tree | **No** | Yes |
| Planter cannot approve their own tree | **No** | Yes, by account and by wallet |
| Certificate needs a Clan Identity that is not revoked | **No** | Yes |
| Supply limits | **No** | Yes, checked against Core's own counter |
| Artwork review, status order, reason codes | **No** | Yes |

Whoever holds the mint authority key could break every rule in the "No" rows. Protecting that key is the main security task (see [security-and-risks.md](security-and-risks.md)).

## Clan Identity

1. The user signs in, links a wallet and picks a clan.
2. `/api/clan/generate` draws the artwork locally, publishes image and metadata to IPFS and queues it for review.
3. A reviewer approves it on the admin page (`CLAN_ART_REVIEW_REQUIRED`).
4. `/api/clan/mint-tx` checks eligibility and supply, prices the $1 fee, signs as mint authority and simulates the transaction to get the exact total.
5. The user sees the price and signs in their wallet.
6. `/api/tx/confirm` reads the result from the finalized chain. The payer, treasury and amount must match the quote. The browser's word is never used.

## Tree Certificate

1. The planter saves a draft and adds private evidence photos.
2. `/api/trees/submit` publishes the public tree record (approximate location only) and locks the evidence. No transaction or fee.
3. Two Nature Heroes each sign a message with their linked wallet. The message covers the tree, the decision and the evidence hash, and the signature is stored. Two rejections reject the tree.
4. `/api/certificates/mint-tx` checks again that both approvers are still active Heroes and that the planter's Clan Identity is not revoked.
5. Signing and confirming work as above.

A replacement tree gets its own record and certificate, linked to the original, whose history stays.

## Status changes and ownership

An admin changes a status with a reason code and case reference. Convex records it, then the server writes it to the asset. If that write fails it stays queued.

`npm run nft:reconcile` settles unfinished mints, writes queued statuses and refreshes certificate owners. Run it on a schedule, or use `npm run nft:reconcile -- watch` for one pass a minute. Until it runs, a certificate sold elsewhere still shows its previous owner.

## Payment

The user pays for everything, in one transaction signed by their wallet:

- **Naturre's fee:** $1 in SOL, sent to `MINT_FEE_TREASURY`. Minting stays closed until that address is set.
- **Network cost:** account rent, Metaplex's 0.0015 SOL fee and the transaction fee.

The SOL price comes from Pyth's price account on Solana Mainnet (`7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE`). Reading it is free and needs no API key. The server refuses a price that is over 2 minutes old, more than 1% uncertain, not fully verified or from any other account, and minting pauses until a good price is available. Devnet also uses the Mainnet price, because the Devnet copy is rarely updated.

A quote lasts about a minute, until its Solana blockhash expires. The mint authority's signature covers the whole transaction, so the fee cannot be changed or removed.

## Refunds

A failed mint never takes the fee, because payment and mint are one transaction. A refund therefore only returns the $1 fee of a completed mint. The user keeps the NFT and their mint stays used.

1. A super admin opens the refund on the admin page with a reason code and case reference. They cannot refund their own mint.
2. The server takes the amount, payer and treasury from the recorded mint, never from the request.
3. The treasury wallet signs it in the browser. The server never holds the treasury key.
4. The result is read from the finalized chain.

A second payment is impossible: the mint authority signs first, so the transaction's signature is known and stored before anyone can send it. A new refund is prepared only after the stored one can no longer land, and a paid one is final. Each carries the NFT's address in a memo, so two equal refunds are never the same transaction.

The admin page needs an ordinary treasury wallet. A multisig treasury would need its own signing step.

## Costs

Measured on Devnet on 2026-12-28, with SOL at $59.12. Rent is 2,575 lamports per byte on both Devnet and Mainnet.

| Item | Paid by | SOL | USD |
|---|---|---|---|
| Custom program deployment | | 0 | $0 |
| Creating the three collections, once | Naturre | 0.0020385 | $0.12 |
| Clan Identity, network cost | User | 0.0024961 | $0.15 |
| Tree Certificate, network cost | User | 0.0027253 | $0.16 |
| Naturre fee, each NFT | User | 0.0169160 | $1.00 |
| Status change | Naturre | 0.000005 | under $0.01 |
| Refund network fee | Naturre | 0.00001 | under $0.01 |

Rent in a Clan Identity is locked for good, because the badge can never be burned. A certificate holder who burns their certificate gets most of its rent back.

## Setup

1. Copy `.env.example` to `.env.local`, fill it in, and run `npm run check:env`.
2. Set `NATURRE_SERVER_SECRET` and `NATURRE_APP_DOMAIN` in Convex as well.
3. Set `MINT_FEE_TREASURY`, and fund the mint authority with free Devnet SOL from <https://faucet.solana.com>.
4. Run `npm run nft:setup` once per network. It is safe to repeat.
5. Run `npm run test:live` for a full pass on localnet or Devnet. Set `QA_TREASURY_KEYPAIR` to a test treasury key file to include refunds.

## Devnet deployment

| | Address |
|---|---|
| Terra collection | `q48zP2ZX51ue16BabLTWsinVQrQ8bRVimnN67YZZzjk` |
| Sylva collection | `DeMHv4U5aYfyHctRjUCeAEPUdTcb5qeF2qFugYiyk8Jg` |
| Tree Certificates collection | `4LF3uyx1eAgzZaa34wqdxyxKMLuDhuvBqzNDv21zE6zz` |
| Mint authority | `CtQAgkRjTivtfstVKp4ejw8CZoraV2X5xdwW1wuVxtdy` |
| Test treasury | `9xZbSoTptYcjZ1Ngx9rRjjpJ6Jue25zYHuQqLzLYUGxC` |

## Not built, by specification

Carbon-credit proceeds, airdrops and other certificate benefits have no approved rules yet. Evidence is photos only; live video is not supported.
