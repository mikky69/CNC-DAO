# Location Privacy

- **On-chain:** certificate ID, tree ID, status and the metadata link. No coordinates or personal data.
- **IPFS / public metadata:** coordinates rounded to 1 decimal (~11 km) and `locationCommitment = sha256(salt || canonical coords)`.
- **Convex public queries** (`trees.listAll`, `getPublic`, certificate gallery, admin map for non-reviewers): coarse coordinates only.
- **Precise coordinates:** returned only to the owner (`trees.listMine`, `getPrivate`) and to users with `tree:review`.
- **Salt:** stored in Convex, never returned by any query. It lets the owner or an auditor later prove the exact location against the published commitment.

The precision levels are a default, not an approved privacy policy. Changing them is a policy decision for the project owner (and a data-protection review in jurisdictions where planters are located).
