//! Naturre Tree Certificate program: global tree registry, two-Nature-Hero verification,
//! transferable Metaplex Core certificates with lifecycle status history, and milestone badges.
use anchor_lang::prelude::*;

pub mod constants;
pub mod errors;
pub mod events;
pub mod instructions;
pub mod metaplex;
pub mod state;

use instructions::*;
use state::*;

declare_id!("E6wG3g53YnSuzgzrpJF9zFXFGh7dhraSGejKpRQETjUp");

#[program]
pub mod naturre {
    use super::*;

    pub fn initialize_protocol(ctx: Context<InitializeProtocol>, params: InitializeProtocolParams) -> Result<()> {
        handle_initialize_protocol(ctx, params)
    }
    pub fn propose_super_admin(ctx: Context<SuperAdminOnly>, proposed: Pubkey) -> Result<()> {
        handle_propose_super_admin(ctx, proposed)
    }
    pub fn accept_super_admin(ctx: Context<AcceptSuperAdmin>) -> Result<()> {
        handle_accept_super_admin(ctx)
    }
    pub fn set_role(ctx: Context<SuperAdminOnly>, role: Role, new_authority: Pubkey) -> Result<()> {
        handle_set_role(ctx, role, new_authority)
    }
    pub fn set_verification_policy(ctx: Context<SuperAdminOnly>, required_approvals: u8, require_clan_membership: bool) -> Result<()> {
        handle_set_verification_policy(ctx, required_approvals, require_clan_membership)
    }
    pub fn set_certificate_fee_mode(ctx: Context<SetCertificateFeeMode>, mode: u8) -> Result<()> {
        handle_set_certificate_fee_mode(ctx, mode)
    }
    pub fn update_pause(ctx: Context<UpdatePause>, is_paused: bool) -> Result<()> {
        handle_update_pause(ctx, is_paused)
    }
    pub fn initialize_tree_collection(ctx: Context<InitializeCollection>, name: String, uri: String) -> Result<()> {
        handle_initialize_tree_collection(ctx, name, uri)
    }
    pub fn initialize_milestone_collection(ctx: Context<InitializeCollection>, name: String, uri: String) -> Result<()> {
        handle_initialize_milestone_collection(ctx, name, uri)
    }
    pub fn approve_validator(ctx: Context<ApproveValidator>, account_hash: [u8; 32], badge_name: Option<String>, badge_uri: Option<String>) -> Result<()> {
        handle_approve_validator(ctx, account_hash, badge_name, badge_uri)
    }
    pub fn revoke_validator(ctx: Context<RevokeValidator>) -> Result<()> {
        handle_revoke_validator(ctx)
    }
    pub fn submit_tree(ctx: Context<SubmitTree>, args: SubmitTreeArgs) -> Result<()> {
        handle_submit_tree(ctx, args)
    }
    pub fn review_tree(ctx: Context<ReviewTree>, approve: bool, field_evidence_hash: [u8; 32]) -> Result<()> {
        handle_review_tree(ctx, approve, field_evidence_hash)
    }
    pub fn mint_certificate(ctx: Context<MintCertificate>, args: MintCertificateArgs) -> Result<()> {
        handle_mint_certificate(ctx, args)
    }
    pub fn update_certificate_status(ctx: Context<UpdateCertificateStatus>, to: CertificateStatus, reason_code: u16, case_ref: [u8; 32]) -> Result<()> {
        handle_update_certificate_status(ctx, to, reason_code, case_ref)
    }
    pub fn revoke_certificate(ctx: Context<UpdateCertificateStatus>, reason_code: u16, case_ref: [u8; 32]) -> Result<()> {
        handle_revoke_certificate(ctx, reason_code, case_ref)
    }
    pub fn restore_certificate(ctx: Context<UpdateCertificateStatus>, reason_code: u16, case_ref: [u8; 32]) -> Result<()> {
        handle_restore_certificate(ctx, reason_code, case_ref)
    }
    pub fn claim_milestone_badge(ctx: Context<ClaimMilestoneBadge>, tier: u8) -> Result<()> {
        handle_claim_milestone_badge(ctx, tier)
    }
}
