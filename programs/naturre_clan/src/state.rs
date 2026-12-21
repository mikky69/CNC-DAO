use anchor_lang::prelude::*;

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, Default, InitSpace)]
pub enum FeeMode {
    /// Fee collection disabled (default until pricing source + treasury are approved).
    #[default]
    Disabled,
    /// USD-denominated fee converted to lamports using a Pyth PriceUpdateV2 SOL/USD account.
    PythSolUsd,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, Default, InitSpace)]
pub struct FeeConfig {
    pub mode: FeeMode,
    /// Fee in USD micro-units (1_000_000 = USD $1.00).
    pub usd_micros: u64,
    /// Approved Pyth price feed id (SOL/USD).
    pub price_feed_id: [u8; 32],
    pub max_price_age_secs: u32,
    /// Maximum confidence interval as basis points of price.
    pub max_conf_bps: u16,
    pub min_lamports: u64,
    pub max_lamports: u64,
    pub treasury: Pubkey,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, InitSpace)]
pub enum AuthorityRole {
    Config,
    Fee,
    Moderation,
    Pause,
    Attestor,
}

#[account]
#[derive(InitSpace)]
pub struct ClanConfig {
    pub super_admin: Pubkey,
    pub pending_super_admin: Option<Pubkey>,
    pub config_authority: Pubkey,
    pub fee_authority: Pubkey,
    pub moderation_authority: Pubkey,
    pub pause_authority: Pubkey,
    /// Naturre backend key that co-signs mints after verifying account registration + linked wallet.
    pub attestor: Pubkey,
    pub is_paused: bool,
    pub max_total_supply: u32,
    /// Sum of max_supply over all categories (cannot exceed max_total_supply).
    pub allocated_supply: u32,
    pub total_minted: u32,
    pub category_count: u16,
    pub fee: FeeConfig,
    pub created_at: i64,
    pub updated_at: i64,
    pub bump: u8,
    pub reserved: [u8; 64],
}

#[account]
#[derive(InitSpace)]
pub struct ClanCategory {
    pub category_id: u16,
    #[max_len(20)]
    pub name: String,
    #[max_len(10)]
    pub symbol: String,
    #[max_len(64)]
    pub guardian_title: String,
    pub enabled: bool,
    /// Immutable after initialization.
    pub max_supply: u32,
    /// Successful historical mints. Never decremented.
    pub minted: u32,
    /// ipfs:// URI of the collection-level metadata document.
    #[max_len(200)]
    pub collection_uri: String,
    pub created_at: i64,
    pub updated_at: i64,
    pub bump: u8,
    pub reserved: [u8; 32],
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, InitSpace)]
pub enum MembershipStatus {
    Active,
    Revoked,
    /// Operationally active again after an appeal; history retained.
    Restored,
}

impl MembershipStatus {
    pub fn is_recognized(&self) -> bool {
        matches!(self, MembershipStatus::Active | MembershipStatus::Restored)
    }
}

/// Permanent record: one per (Naturre account hash, category). Never closed.
#[account]
#[derive(InitSpace)]
pub struct Membership {
    pub account_hash: [u8; 32],
    pub category_id: u16,
    pub serial: u32,
    /// Wallet that minted (initial holder). Current holder is derived from the token account.
    pub wallet: Pubkey,
    pub mint: Pubkey,
    #[max_len(200)]
    pub metadata_uri: String,
    pub minted_at: i64,
    pub minted_slot: u64,
    pub fee_paid_lamports: u64,
    pub status: MembershipStatus,
    pub status_seq: u32,
    pub revocation_count: u16,
    pub restoration_count: u16,
    pub last_status_change_at: i64,
    pub last_reason_code: u16,
    pub last_case_ref: [u8; 32],
    pub last_actor: Pubkey,
    pub bump: u8,
    pub reserved: [u8; 32],
}

/// Append-only status history entry.
#[account]
#[derive(InitSpace)]
pub struct MembershipStatusRecord {
    pub membership: Pubkey,
    pub seq: u32,
    pub from: MembershipStatus,
    pub to: MembershipStatus,
    pub reason_code: u16,
    pub case_ref: [u8; 32],
    pub actor: Pubkey,
    pub timestamp: i64,
    pub slot: u64,
    pub bump: u8,
}
