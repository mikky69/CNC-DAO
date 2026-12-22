# Security Findings and Residual Risks

No external audit has been performed. The items below come from internal review and tests.

## Fixed in this branch
| Finding | Fix |
|---|---|
| Client-supplied `userId`/`adminId` trusted by Convex (`auth.ts`, `admin.ts`, `connectWallet`) | Session-token identity everywhere; legacy modules removed |
| Plaintext session tokens | Only sha256 stored; revocation |
| Off-chain tree acceptance and verifier "Mint NFT" button | On-chain `review_tree` quorum; owner mints after `Verified` |
| Wallet provider defaulted to mainnet-beta RPC | Cluster config, localnet default, mainnet opt-in |
| Hardcoded `NEXTAUTH_SECRET` fallback | Removed; config validation |
| Public seed mutation creating fake minted trees and stats | Internal, opt-in, no fake data |
| Fabricated token id in NFT gallery | Shows indexed asset or "Not yet minted" |
| Login rate limit rolled back on throw | Failures returned |
| Session token in `localStorage` (readable by XSS) | httpOnly, SameSite=Strict cookie (`__Host-` prefix + Secure on HTTPS); the page holds only a 15-minute HMAC access token in memory; legacy tokens migrated once via `/api/auth/adopt` (2026-12-22) |
| No CSRF protection on cookie-authenticated routes | Every `/api/auth/*` route requires the `x-naturre-csrf` header and a same-origin `Origin` (`lib/server/session.ts`) |
| Program errors shown as raw simulation dumps | Admin page maps Anchor errors to "Rejected by the programme: …" |
| Tree registration dropped the planting date | `plantingDate` wired through to `registerTree` |

## Residual risks
- **XSS still matters**: the long-lived token is no longer script-readable, but an XSS can call the API as the user while the page is open (and read the 15-minute access token). Add a strict CSP before production.
- **Access tokens are bearer tokens for 15 minutes**; revoking the session revokes them (lookup goes through the session), but a leaked one is usable until then by anyone who also passes CORS/origin checks on Convex calls.
- **Attestor key on the Next.js server**: compromise allows minting badges/registering trees for arbitrary hashes (within supply and rules). Use a KMS/HSM, monitor `ClanBadgeMinted`, keep rotation tested.
- **Pepper rotation** changes all account hashes; no migration tool yet.
- **Challenge table growth**: unauthenticated `requestLoginChallenge` is rate limited but expired rows are not swept; add a cron.
- **Certificate reservation** serialises mints (ADR-5).
- **Artwork mapping** approved by the owner on 2026-12-21 (Terra = male artwork, Guardian of the Earth; Sylvia = female artwork, Guardian of the Forest).
- **No close instructions**: tree, vote, certificate, status-history and membership accounts can never be closed, so their rent is permanently locked (see the Devnet report cost section).
- **Public IPFS availability**: content pinned on a self-hosted Kubo node is only retrievable while that node is online and dialable; public gateways rate-limited (429) our test fetches. A production deployment needs an always-on pinning node or a pinning service.
- **Image provider** (if enabled) receives the template images and prompt; check its terms.
- Upgrade authority is kept (not renounced) by design; protect it with a multisig before any public deploy.
