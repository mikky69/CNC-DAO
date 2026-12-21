use anchor_lang::prelude::*;
use crate::state::{CertificateStatus, Role, VerificationStatus};

#[event] pub struct ProtocolInitialized { pub super_admin: Pubkey, pub attestor: Pubkey, pub required_approvals: u8, pub require_clan_membership: bool, pub timestamp: i64 }
#[event] pub struct SuperAdminProposed { pub current: Pubkey, pub proposed: Pubkey, pub timestamp: i64 }
#[event] pub struct SuperAdminAccepted { pub previous: Pubkey, pub new_super_admin: Pubkey, pub timestamp: i64 }
#[event] pub struct RoleUpdated { pub role: Role, pub previous: Pubkey, pub new_authority: Pubkey, pub actor: Pubkey, pub timestamp: i64 }
#[event] pub struct ConfigUpdated { pub actor: Pubkey, pub required_approvals: u8, pub require_clan_membership: bool, pub certificate_fee_mode: u8, pub timestamp: i64 }
#[event] pub struct ProtocolPauseToggled { pub admin: Pubkey, pub is_paused: bool, pub timestamp: i64 }
#[event] pub struct ValidatorApproved { pub admin: Pubkey, pub validator: Pubkey, pub account_hash: [u8; 32], pub badge_asset: Option<Pubkey>, pub timestamp: i64 }
#[event] pub struct ValidatorRevoked { pub admin: Pubkey, pub validator: Pubkey, pub badge_burned: bool, pub timestamp: i64 }
#[event] pub struct TreeSubmitted { pub planter: Pubkey, pub tree_pda: Pubkey, pub tree_id: [u8; 32], pub planter_account_hash: [u8; 32], pub evidence_hash: [u8; 32], pub location_commitment: [u8; 32], pub project_type: u8, pub metadata_cid: String, pub replaces: Option<Pubkey>, pub timestamp: i64 }
#[event] pub struct TreeReviewed { pub tree_pda: Pubkey, pub validator: Pubkey, pub approved: bool, pub field_evidence_hash: [u8; 32], pub approvals_count: u8, pub rejections_count: u8, pub new_status: VerificationStatus, pub timestamp: i64 }
#[event] pub struct MilestoneReached { pub user: Pubkey, pub tier: u8, pub total_verified_trees: u32, pub timestamp: i64 }
#[event] pub struct TreeCollectionInitialized { pub admin: Pubkey, pub collection: Pubkey, pub name: String, pub uri: String, pub timestamp: i64 }
#[event] pub struct MilestoneCollectionInitialized { pub admin: Pubkey, pub collection: Pubkey, pub name: String, pub uri: String, pub timestamp: i64 }
#[event] pub struct CertificateMinted { pub certificate: Pubkey, pub certificate_number: u64, pub tree_pda: Pubkey, pub tree_id: [u8; 32], pub asset: Pubkey, pub holder: Pubkey, pub account_hash: [u8; 32], pub metadata_uri: String, pub approvers: [Pubkey; 2], pub slot: u64, pub timestamp: i64 }
#[event] pub struct CertificateStatusChanged { pub certificate: Pubkey, pub tree_pda: Pubkey, pub from: CertificateStatus, pub to: CertificateStatus, pub reason_code: u16, pub case_ref: [u8; 32], pub actor: Pubkey, pub replacement_tree: Option<Pubkey>, pub seq: u32, pub slot: u64, pub timestamp: i64 }
#[event] pub struct MilestoneBadgeClaimed { pub user: Pubkey, pub badge_asset: Pubkey, pub tier: u8, pub trees_verified: u32, pub timestamp: i64 }
