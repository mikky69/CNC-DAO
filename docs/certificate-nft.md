# Tree Certificate NFT (`naturre`)

Program ID (localnet keypair): `E6wG3g53YnSuzgzrpJF9zFXFGh7dhraSGejKpRQETjUp`. Not deployed to devnet or mainnet.

## Flow
1. **Register** (`trees.register`): server generates the tree UUID, 32-byte tree ID, location salt and commitment `sha256(salt || coords)`. Evidence is uploaded to Convex storage; its sha256 is taken from storage metadata, not from the client.
2. **Submit** (`/api/trees/register-tx` → `submit_tree`, attestor co-signed): creates the `tree` PDA with account hash, evidence hash, location commitment and public metadata CID. Optional `replaces` links a replacement tree.
3. **Review** (`review_tree`): approved Nature Hero validators vote from their own wallets. Rules on-chain: validator active, not the planter (account hash differs), one vote per validator, `required_approvals` (min 2, max 5) **distinct identities**.
4. **Mint** (`/api/certificates/mint-tx` → `mint_certificate`): only after `Verified`; the planter's account hash must match; clan membership is checked when required. Creates a Metaplex Core asset in the tree collection and a `certificate` PDA with the sequential number from `certificate_count` (displayed as the certificate ID).
5. **Lifecycle** (`update_certificate_status`): allowed transitions `Active↔AtRisk`, `Active/AtRisk→Deceased`, `Deceased→Replaced` (requires a replacement tree whose `replaces` is this tree). `revoke_certificate` / `restore_certificate` are separate, with reason code and case ref. Every change emits an event.

Other: `initialize_protocol`, `initialize_tree_collection`, `approve_validator`, `revoke_validator`, `set_role`, `set_verification_policy`, `update_pause`, `propose/accept_super_admin`, milestone badges (`initialize_milestone_collection`, `claim_milestone_badge`), `set_certificate_fee_mode`.

## Certificate fee (disabled)
`set_certificate_fee_mode` exists, but the program rejects any mode other than 0 (`FeePolicyNotApproved`). Enabling a fee requires a program upgrade after pricing/treasury policy is decided.

## What the certificate does not mean
Metadata carries `LEGAL_NOTICE`: it does not by itself confer carbon credits, financial returns, DAO voting rights, or ownership of land or of the tree.
