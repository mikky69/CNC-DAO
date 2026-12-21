use anchor_lang::prelude::*;

pub const CLAN_CONFIG_SEED: &[u8] = b"clan_config";
pub const CATEGORY_SEED: &[u8] = b"category";
pub const MEMBERSHIP_SEED: &[u8] = b"membership";
pub const BADGE_MINT_SEED: &[u8] = b"badge_mint";
pub const MEMBERSHIP_STATUS_SEED: &[u8] = b"membership_status";

/// Category display name is used inside the on-chain token name
/// ("<name> #0001"), which must stay within 32 characters.
pub const MAX_CATEGORY_NAME_LEN: usize = 20;
pub const MAX_SYMBOL_LEN: usize = 10;
pub const MAX_GUARDIAN_TITLE_LEN: usize = 64;
pub const MAX_URI_LEN: usize = 200;
pub const IPFS_PREFIX: &str = "ipfs://";

/// Pyth Solana Receiver program (owner of PriceUpdateV2 accounts) — same address on devnet and mainnet.
pub const PYTH_RECEIVER_PROGRAM_ID: Pubkey = pubkey!("rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ");
/// sha256("account:PriceUpdateV2")[..8]
pub const PRICE_UPDATE_V2_DISCRIMINATOR: [u8; 8] = [34, 241, 35, 99, 157, 126, 244, 205];

/// Hard safety limits for fee configuration (the approved policy must sit inside these).
pub const MAX_PRICE_AGE_LIMIT_SECS: u32 = 3_600;
pub const MAX_CONF_BPS_LIMIT: u16 = 1_000; // 10%
pub const MAX_FEE_USD_MICROS: u64 = 100_000_000; // USD $100 upper sanity bound
pub const MAX_FUTURE_PUBLISH_SKEW_SECS: i64 = 60;
