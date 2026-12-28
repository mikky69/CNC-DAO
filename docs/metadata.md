# Metadata, Artwork and IPFS

## Metadata
Users never supply metadata. The server builds it in `lib/server/metadata.ts`:
- **Clan Identity:** name, clan, visual traits, image, and which generator and template made it.
- **Public tree record:** tree name, species, planting date, region, community, approximate location (1 decimal, about 11 km), evidence hash and location commitment.
- **Tree Certificate:** certificate ID, tree ID, species, region, verification date, number of approvals and the legal notice.

It never includes emails, exact GPS, evidence photos or account IDs. Tree name, region and community are typed by the planter and become public, so planters should not put personal details in them.

Current status is an attribute on the Core asset, not part of the IPFS file.

## Storage
| Option | Cost | Notes |
|---|---|---|
| Kubo (`IPFS_PROVIDER=kubo`) | Free | Files are reachable only while your node is online. Good for testing. |
| Pinata free plan (`PINATA_JWT`) | Free | 1 GB and 500 files. A Clan Identity uses 2 files and a certificate 2, so about 250 NFTs. |
| Pinata paid plan | $20/month | Needed beyond that. Not required for the demo. |
| Neither | | Publishing is off and routes return 503. Nothing is faked. |

Metaplex Core stores a link to the metadata. It does not host files, so files must stay pinned. Every upload is read back and its SHA-256 checked, and recorded in `ipfsUploads`.

## Artwork
- Approved templates are listed in `assets/nft-templates/manifest.json` and checked by SHA-256 before use. **Terra** is the male guardian, **Sylva** the female guardian. Originals are never changed.
- `lib/server/generator.ts` draws each variation on the server in about a second: colour grade, vignette, spirit lights and clan frame. No AI, outside service or cost. The character itself is never altered.
- The same account and attempt always gives the same image, and duplicate images are refused.
- Limits: one job at a time and `ARTWORK_MAX_PER_USER_PER_DAY` a day.
- Certificates have no artwork yet. Set `CERTIFICATE_IMAGE_URI` when the design is ready.
