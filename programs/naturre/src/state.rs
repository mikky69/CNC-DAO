use anchor_lang::prelude::*;

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, InitSpace)]
pub enum Role {
    VerifierManager,
    Lifecycle,
    Pause,
    Fee,
    Attestor,
}

#[account]
#[derive(InitSpace)]
pub struct ProtocolConfig {
    pub super_admin: Pubkey,
    pub pending_super_admin: Option<Pubkey>,
    /// Approves/revokes Nature Hero verifiers.
    pub verifier_manager: Pubkey,
    /// Certificate lifecycle moderation (status changes, revoke/restore).
    pub lifecycle_authority: Pubkey,
    pub pause_authority: Pubkey,
    /// Fee policy authority (no fee policy is approved yet).
    pub fee_authority: Pubkey,
    /// Naturre backend key co-signing registrations/mints after verifying account + wallet link.
    pub attestor: Pubkey,
    pub required_approvals: u8,
    pub require_clan_membership: bool,
    pub is_paused: bool,
    pub tree_collection: Option<Pubkey>,
    pub badge_collection: Option<Pubkey>,
    pub tree_count: u64,
    pub certificate_count: u64,
    /// 0 = Disabled. No other certificate fee policy is approved.
    pub certificate_fee_mode: u8,
    pub created_at: i64,
    pub updated_at: i64,
    pub bump: u8,
    pub reserved: [u8; 64],
}

#[account]
#[derive(InitSpace)]
pub struct ValidatorProfile {
    pub validator: Pubkey,
    /// Naturre account identity hash of the Nature Hero (conflict-of-interest checks).
    pub account_hash: [u8; 32],
    pub is_active: bool,
    pub approved_at: i64,
    pub approved_by: Pubkey,
    pub revoked_at: Option<i64>,
    pub total_reviewed: u32,
    pub total_approved: u32,
    pub total_rejected: u32,
    pub last_reviewed_at: i64,
    pub badge_asset: Option<Pubkey>,
    pub bump: u8,
    pub reserved: [u8; 32],
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Default, Debug, InitSpace)]
pub enum VerificationStatus {
    #[default]
    Pending,
    Verified,
    Rejected,
}

/// Globally unique per Tree ID (PDA ["tree", tree_id]).
#[account]
#[derive(InitSpace)]
pub struct TreeRecord {
    pub tree_id: [u8; 32],
    /// Registering wallet (attested link to the planter account at submission time).
    pub planter: Pubkey,
    pub planter_account_hash: [u8; 32],
    /// sha256 of the canonical evidence bundle (photos/video manifest). Globally unique.
    pub evidence_hash: [u8; 32],
    /// sha256(precise GPS || salt). Precise location stays off-chain and access-controlled.
    pub location_commitment: [u8; 32],
    /// CID of the approved *public* tree metadata document.
    #[max_len(100)]
    pub metadata_cid: String,
    pub project_type: u8,
    pub status: VerificationStatus,
    pub approvals_count: u8,
    pub rejections_count: u8,
    pub submitted_at: i64,
    pub verified_at: Option<i64>,
    pub certificate: Option<Pubkey>,
    pub replaces: Option<Pubkey>,
    pub replaced_by: Option<Pubkey>,
    pub bump: u8,
    pub reserved: [u8; 32],
}

#[account]
#[derive(InitSpace)]
pub struct EvidenceRecord {
    pub tree: Pubkey,
    pub bump: u8,
}

#[account]
#[derive(InitSpace, Default)]
pub struct UserStats {
    pub user: Pubkey,
    pub trees_planted: u32,
    pub trees_verified: u32,
    pub nfts_minted: u32,
    pub claimed_milestones: u8,
    pub first_planted_at: i64,
    pub bump: u8,
    pub reserved: [u8; 32],
}

#[account]
#[derive(InitSpace)]
pub struct VoteRecord {
    pub tree: Pubkey,
    pub validator: Pubkey,
    pub validator_account_hash: [u8; 32],
    pub approved: bool,
    /// sha256 of the field-verification evidence captured in person.
    pub field_evidence_hash: [u8; 32],
    pub voted_at: i64,
    pub bump: u8,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, InitSpace)]
pub enum CertificateStatus {
    Active,
    AtRisk,
    Deceased,
    Replaced,
    Revoked,
}

/// One per tree (PDA ["certificate", tree_record]). Issuance facts are immutable;
/// the current holder is the owner of the Core asset, never stored here.
#[account]
#[derive(InitSpace)]
pub struct CertificateRecord {
    pub certificate_number: u64,
    pub tree: Pubkey,
    pub tree_id: [u8; 32],
    pub asset: Pubkey,
    pub initial_holder: Pubkey,
    pub issued_to_account_hash: [u8; 32],
    #[max_len(200)]
    pub metadata_uri: String,
    pub issued_at: i64,
    pub issued_slot: u64,
    pub verified_at: i64,
    pub approvers: [Pubkey; 2],
    pub status: CertificateStatus,
    pub status_before_revocation: Option<CertificateStatus>,
    pub status_seq: u32,
    pub last_status_change_at: i64,
    pub bump: u8,
    pub reserved: [u8; 32],
}

#[account]
#[derive(InitSpace)]
pub struct CertificateStatusRecord {
    pub certificate: Pubkey,
    pub seq: u32,
    pub from: CertificateStatus,
    pub to: CertificateStatus,
    pub reason_code: u16,
    pub case_ref: [u8; 32],
    pub actor: Pubkey,
    pub replacement_tree: Option<Pubkey>,
    pub timestamp: i64,
    pub slot: u64,
    pub bump: u8,
}
