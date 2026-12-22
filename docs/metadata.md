# Metadata, Artwork and IPFS

## Official metadata is server-built
Clients never supply metadata URIs. `lib/server/metadata.ts` builds:
- `buildClanMetadata`: name, symbol, category, traits, image CID, legal notice.
- `buildTreePublicMetadata`: species, planting date, **coarse** location (1 decimal), evidence hash, no email/phone/name.
- `buildCertificateMetadata`: certificate ID (on-chain number), tree PDA, status, legal notice.

JSON is canonicalised (`canonicalJson`) before upload so the CID is reproducible. Programs only accept `ipfs://` URIs within length limits.

## IPFS (`lib/server/ipfs`)
- `PinataProvider` when `PINATA_JWT` is set (`pinFileToIPFS`; CID validated; content re-fetched via `PINATA_GATEWAY` and sha256-checked). Uploads are recorded in `ipfsUploads`.
- `KuboProvider` when `IPFS_PROVIDER=kubo` and `KUBO_API_URL` point at a self-hosted IPFS (Kubo) node: no account or paid service. Adds with CIDv1 + raw leaves, pins, then re-reads via `/api/v0/cat` and sha256-checks. Content is public only while the node is online and reachable by the IPFS network; `IPFS_PUBLIC_GATEWAY` / `NEXT_PUBLIC_IPFS_GATEWAY` choose the gateway used for display.
- Otherwise `DisabledIpfsProvider`: routes return 503 `ipfs_disabled`. Nothing is faked.

## Artwork (`assets/nft-templates/manifest.json`)
- Original artwork is referenced in place; files are never moved, renamed or overwritten. Each template is pinned by sha256 and verified at load (`loadTemplates`).
- Owner-approved mapping (2026-12-21): **Terra** = male artwork (`Pasted image.png`), Guardian of the Earth; **Sylvia** = female artwork (`Pasted image (2).png`), Guardian of the Forest. Both are `approved` with `approvedBy`/`approvedAt`; `categoryArt()` still throws `ArtworkNotApprovedError` for any category that is not.
- Solara images are under `separateCharacters` (`not_a_clan_identity_category`).

## Image generation (`lib/server/imagegen`)
- `TemplateVariationProvider` when `IMAGE_PROVIDER=template`: deterministic, local, free (no AI, no external call). Applies a colour palette (dawn/midday/dusk/moonlit), vignette and clan frame to the approved template; metadata records only the traits actually applied (`appliedTraits`). Pose/character are unchanged.
- `OpenAIImageProvider` only when `IMAGE_PROVIDER=openai` and `OPENAI_API_KEY` are set (image edits using the approved templates as references). Otherwise disabled.
- Traits are deterministic per user + category (`pickTraits`). Output is validated (PNG, ≥512 px, ≤8 MB) and duplicate images are rejected by sha256.
- Limits: one active job per user, `IMAGE_MAX_PER_USER_PER_DAY` per day; no generation after a badge is minted.
