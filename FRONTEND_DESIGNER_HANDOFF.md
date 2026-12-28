# Frontend and Designer Handoff

Naturre's NFTs use Metaplex Core with no custom Solana program. Read [docs/nft-architecture.md](docs/nft-architecture.md) first. This page covers what the interface already does and what artwork is still needed.

## Pages connected to the NFT flow

| Page | What it does |
|---|---|
| `app/tree-reg/page.tsx` | Saves a tree as a private draft |
| `app/dashboard/certificates/page.tsx` | Adds evidence, submits for review and mints the Tree Certificate |
| `app/dashboard/clan/page.tsx` | Generates Clan artwork and mints the Clan Identity |
| `app/dashboard/verification/page.tsx` | Nature Heroes approve or reject with a wallet signature |
| `app/dashboard/admin/page.tsx` | Reviews artwork, changes NFT status and refunds mint fees |
| `app/dashboard/nft/page.tsx` | Shows minted certificates |

Shared pieces: `lib/useMint.ts` (mint steps), `components/MintPanel.tsx` (price and confirm), `components/MintFees.tsx` (refunds), `lib/useTreeReview.ts` (signed votes), `components/WalletLinkCard.tsx`, `components/ClanBadgeCard.tsx`, `components/CertificateCard.tsx`.

## Rules for interface work

- Show the price from the server before the wallet opens. Do not calculate it in the browser.
- Show a mint as complete only when `/api/tx/confirm` returns `confirmed`.
- Do not say the blockchain enforces Nature Hero approvals or supply limits. Naturre's backend does.
- Never show exact coordinates or evidence photos publicly.
- Clan Identities cannot be transferred. Tree Certificates can.
- Never add placeholder artwork or made-up transaction links.

## Artwork

Supply SVG or PNG, sRGB, at least 1000×1000 px.

| Item | Size | Status |
|---|---|---|
| Terra and Sylva character templates | | Approved and in use |
| Tree Certificate image or frame | 1000×1000 | **Needed.** Certificates have no image until it is set |
| Terra, Sylva and Tree Certificate collection logos | 1000×1000 | Needed. Clans use their template for now |
| Collection banners | 3000×1000 | Needed |
| First Root, Grove Builder and Forest Guardian milestone badges | 1000×1000, transparent | Wanted for the website. Not NFTs in the current specifications |
| Nature Hero credential badge | 1000×1000, transparent | Wanted for the website. Not an NFT in the current specifications |
