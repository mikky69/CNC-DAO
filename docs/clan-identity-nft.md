# Clan Identity NFT (`naturre_clan`)

Program ID (localnet keypair): `JYRtGkdzKyGPnUmepVXK2F4QtAWSsjHvFS2CZnJuwrJ`. Not deployed to devnet or mainnet.

## Model
- Categories: **Terra** (Guardian of the Earth) and **Sylvia** (Guardian of the Forest), 2,222 each, 4,444 total (`set_max_total_supply` cannot go below minted). Supply is enforced on-chain per category and globally.
- Badge = Token-2022 mint with **NonTransferable**, **MetadataPointer** and **TokenMetadata** extensions, supply 1, mint authority removed after minting. It cannot be transferred or sold.
- One active membership per account hash (`membership` PDA seeded by account hash), co-signed by the attestor.
- Solara is **not** a clan category (see `assets/nft-templates/manifest.json`, `separateCharacters`).

## Instructions
`initialize_clan`, `init_category`, `update_category`, `set_pause`, `set_authority`, `propose_super_admin`/`accept_super_admin`, `set_max_total_supply`, `mint_clan_badge`, `revoke_membership`, `restore_membership`, `set_fee_config`.
- Revoke/restore change a status PDA with a reason code and case reference (hash); the token is not burned, so history is permanent.
- Metadata URI must start with `ipfs://` and is built server-side only (`buildClanMetadata`).

## Fee (disabled)
`set_fee_config` supports a USD-denominated fee priced via a Pyth `PriceUpdateV2` account (staleness ≤ `max_price_age`, confidence bound, $100 cap). It ships **disabled**: pricing, treasury and refund policy are unresolved. The server only adds fee accounts when the on-chain config is enabled.

## Off-chain flow
1. `/api/clan/generate`: gates (session, linked wallet, no existing membership, rate limits, category art approved) run **before** any paid image call. Provider disabled → 503 `image_generation_disabled`.
2. Review (if `CLAN_ART_REVIEW_REQUIRED`, default true): `clan.reviewJob` by a different user with `clan:review_art`.
3. `/api/clan/mint-tx` → wallet signs → `/api/tx/confirm`; indexer records the `ClanBadgeMinted` event.
