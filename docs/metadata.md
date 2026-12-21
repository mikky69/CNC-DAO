# Metadata, Artwork and IPFS

## Official metadata is server-built
Clients never supply metadata URIs. `lib/server/metadata.ts` builds:
- `buildClanMetadata`: name, symbol, category, traits, image CID, legal notice.
- `buildTreePublicMetadata`: species, planting date, **coarse** location (1 decimal), evidence hash, no email/phone/name.
- `buildCertificateMetadata`: certificate ID (on-chain number), tree PDA, status, legal notice.

JSON is canonicalised (`canonicalJson`) before upload so the CID is reproducible. Programs only accept `ipfs://` URIs within length limits.

## IPFS (`lib/server/ipfs`)
- `PinataProvider` when `PINATA_JWT` is set (`pinFileToIPFS`; CID validated; content re-fetched via `PINATA_GATEWAY` and sha256-checked). Uploads are recorded in `ipfsUploads`.
- Otherwise `DisabledIpfsProvider`: routes return 503 `ipfs_disabled`. Nothing is faked.

## Artwork (`assets/nft-templates/manifest.json`)
- Original artwork is referenced in place; files are never moved, renamed or overwritten. Each template is pinned by sha256 and verified at load (`loadTemplates`).
- Terra and Sylva are currently **`unassigned`**: the two unlabeled source PNGs are listed under `unassignedSources`. `categoryArt()` throws `ArtworkNotApprovedError` until the owner marks a category `approved` with `approvedBy`, `approvedAt` and templates.
- Solara images are under `separateCharacters` (`not_a_clan_identity_category`).

## Image generation (`lib/server/imagegen`)
- `OpenAIImageProvider` only when `IMAGE_PROVIDER=openai` and `OPENAI_API_KEY` are set (image edits using the approved templates as references). Otherwise disabled.
- Traits are deterministic per user + category (`pickTraits`). Output is validated (PNG, ≥512 px, ≤8 MB) and duplicate images are rejected by sha256.
- Limits: one active job per user, `IMAGE_MAX_PER_USER_PER_DAY` per day; no generation after a badge is minted.
