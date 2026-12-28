# Security Findings and Residual Risks

No external audit has been performed. The items below come from internal review and tests.

## Fixed in this branch
| Finding | Fix |
|---|---|
| Client-supplied `userId`/`adminId` trusted by Convex (`auth.ts`, `admin.ts`, `connectWallet`) | Session-token identity everywhere; legacy modules removed |
| Plaintext session tokens | Only sha256 stored; revocation |
| One-click tree acceptance and verifier "Mint NFT" button | Two wallet-signed Nature Hero approvals; the planter mints after `verified` |
| Wallet provider defaulted to mainnet-beta RPC | Cluster config, localnet default, mainnet opt-in |
| Hardcoded `NEXTAUTH_SECRET` fallback | Removed; config validation |
| Public seed mutation creating fake minted trees and stats | Internal, opt-in, no fake data |
| Fabricated token id in NFT gallery | Shows only mints confirmed from chain |
| Login rate limit rolled back on throw | Failures returned |
| Session token in `localStorage` (readable by XSS) | httpOnly, SameSite=Strict cookie (`__Host-` prefix + Secure on HTTPS); the page holds only a 15-minute HMAC access token in memory; legacy tokens migrated once via `/api/auth/adopt` (2026-12-22) |
| No CSRF protection on cookie-authenticated routes | Every `/api/auth/*` route requires the `x-naturre-csrf` header and a same-origin `Origin` (`lib/server/session.ts`) |
| Tree registration dropped the planting date | `plantingDate` wired through to `trees.register` |

## Residual risks
- **Mint authority key.** Whoever has it can mint beyond the limits, skip Nature Hero approval and change any status. It cannot move or unfreeze users' NFTs. It never pays for mints. Keep it in a secret store, hold a small balance and watch for mints that Convex does not know about.
- **Losing the mint authority key** means no more mints or status changes in those collections. Back it up offline.
- **`ASSET_SEED_SECRET`.** Changing it allows a second NFT for the same account or tree. If it leaks, NFT addresses can be predicted, but minting still needs the authority.
- **Treasury wallet.** Its key is never on the server. A refund needs both a super admin and that wallet's signature.
- **Price feed.** Minting depends on Pyth's Solana price account. If it is stale or unavailable, minting pauses instead of guessing.
- **Two approvals are a backend rule.** Signed votes are stored, so approvals can be checked later, but Core does not check them. The system also cannot prove that a Hero visited the tree.
- **One person, several accounts.** Limits are per account and wallet. Naturre does not verify that accounts belong to different people.
- **Certificate owner may lag** until `nft:reconcile` runs. Check the chain before granting anything to a holder.
- **XSS.** The long-lived token is not readable by scripts, but injected code could act as the user while the page is open. Add a strict Content Security Policy before production.
- **Access tokens** work for 15 minutes for anyone who has one, unless the session is revoked.
- **Expired wallet challenges** are not cleaned up yet.
- **IPFS files** on a self-hosted Kubo node are available only while it is online.
