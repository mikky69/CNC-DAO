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

## Residual risks
- **Session token in localStorage**: readable by any XSS. Move to an httpOnly cookie before production.
- **Attestor key on the Next.js server**: compromise allows minting badges/registering trees for arbitrary hashes (within supply and rules). Use a KMS/HSM, monitor `ClanBadgeMinted`, keep rotation tested.
- **Pepper rotation** changes all account hashes; no migration tool yet.
- **Challenge table growth**: unauthenticated `requestLoginChallenge` is rate limited but expired rows are not swept; add a cron.
- **Certificate reservation** serialises mints (ADR-5).
- **Terra/Sylva artwork mapping** pending owner approval; clan generation is disabled until then.
- **Image provider** (if enabled) receives the template images and prompt; check its terms.
- Upgrade authority is kept (not renounced) by design; protect it with a multisig before any public deploy.
