use anchor_lang::prelude::*;
use crate::state::{AuthorityRole, FeeConfig, MembershipStatus};

#[event]
pub struct ClanInitialized { pub super_admin: Pubkey, pub attestor: Pubkey, pub max_total_supply: u32, pub timestamp: i64 }
#[event]
pub struct SuperAdminProposed { pub current: Pubkey, pub proposed: Pubkey, pub timestamp: i64 }
#[event]
pub struct SuperAdminAccepted { pub previous: Pubkey, pub new_super_admin: Pubkey, pub timestamp: i64 }
#[event]
pub struct AuthorityUpdated { pub role: AuthorityRole, pub previous: Pubkey, pub new_authority: Pubkey, pub actor: Pubkey, pub timestamp: i64 }
#[event]
pub struct PauseToggled { pub actor: Pubkey, pub is_paused: bool, pub timestamp: i64 }
#[event]
pub struct MaxTotalSupplyUpdated { pub actor: Pubkey, pub max_total_supply: u32, pub timestamp: i64 }
#[event]
pub struct FeeConfigUpdated { pub actor: Pubkey, pub fee: FeeConfig, pub timestamp: i64 }
#[event]
pub struct CategoryInitialized { pub category_id: u16, pub name: String, pub symbol: String, pub max_supply: u32, pub collection_uri: String, pub actor: Pubkey, pub timestamp: i64 }
#[event]
pub struct CategoryUpdated { pub category_id: u16, pub enabled: bool, pub collection_uri: String, pub actor: Pubkey, pub timestamp: i64 }
#[event]
pub struct MembershipRegistered { pub membership: Pubkey, pub account_hash: [u8; 32], pub category_id: u16, pub serial: u32, pub wallet: Pubkey, pub timestamp: i64 }
#[event]
pub struct BadgeMinted { pub membership: Pubkey, pub mint: Pubkey, pub token_account: Pubkey, pub wallet: Pubkey, pub category_id: u16, pub serial: u32, pub metadata_uri: String, pub category_minted: u32, pub total_minted: u32, pub slot: u64, pub timestamp: i64 }
#[event]
pub struct FeeCharged { pub membership: Pubkey, pub payer: Pubkey, pub treasury: Pubkey, pub lamports: u64, pub usd_micros: u64, pub price: i64, pub exponent: i32, pub publish_time: i64, pub timestamp: i64 }
#[event]
pub struct MembershipStatusChanged { pub membership: Pubkey, pub category_id: u16, pub from: MembershipStatus, pub to: MembershipStatus, pub reason_code: u16, pub case_ref: [u8; 32], pub actor: Pubkey, pub seq: u32, pub slot: u64, pub timestamp: i64 }
