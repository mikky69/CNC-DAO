# Location Privacy

- **On-chain:** only `locationCommitment = sha256(salt || canonical coords)` and hashes. No coordinates, emails, phone numbers or names.
- **IPFS / public metadata:** coordinates rounded to 1 decimal (~11 km).
- **Convex public queries** (`trees.listAll`, `getPublic`, certificate gallery, admin map for non-reviewers): coarse coordinates only.
- **Precise coordinates:** returned only to the owner (`trees.listMine`, `getPrivate`) and to users with `tree:review`.
- **Salt:** stored in Convex, never returned by any query. It lets the owner or an auditor later prove the exact location against the on-chain commitment.

The precision levels are a default, not an approved privacy policy. Changing them is a policy decision for the project owner (and a data-protection review in jurisdictions where planters are located).
