//! Naturre Clan Identity NFT program.
//!
//! Non-transferable Token-2022 badge (NonTransferable + MetadataPointer + TokenMetadata),
//! one per (Naturre account identity hash, category), with permanent membership records,
//! on-chain supply caps, status-based revocation/restoration and an optional Pyth-priced fee.
use anchor_lang::prelude::*;

pub mod constants;
pub mod errors;
pub mod events;
pub mod instructions;
pub mod oracle;
pub mod state;

use instructions::*;
use state::*;

declare_id!("JYRtGkdzKyGPnUmepVXK2F4QtAWSsjHvFS2CZnJuwrJ");

#[program]
pub mod naturre_clan {
    use super::*;

    pub fn initialize_clan(ctx: Context<InitializeClan>, params: InitializeClanParams) -> Result<()> {
        instructions::admin::initialize_clan(ctx, params)
    }
    pub fn propose_super_admin(ctx: Context<SuperAdminOnly>, proposed: Pubkey) -> Result<()> {
        instructions::admin::propose_super_admin(ctx, proposed)
    }
    pub fn accept_super_admin(ctx: Context<AcceptSuperAdmin>) -> Result<()> {
        instructions::admin::accept_super_admin(ctx)
    }
    pub fn set_authority(ctx: Context<SuperAdminOnly>, role: AuthorityRole, new_authority: Pubkey) -> Result<()> {
        instructions::admin::set_authority(ctx, role, new_authority)
    }
    pub fn set_max_total_supply(ctx: Context<SuperAdminOnly>, max_total_supply: u32) -> Result<()> {
        instructions::admin::set_max_total_supply(ctx, max_total_supply)
    }
    pub fn set_pause(ctx: Context<SetPause>, is_paused: bool) -> Result<()> {
        instructions::admin::set_pause(ctx, is_paused)
    }
    pub fn set_fee_config(ctx: Context<SetFeeConfig>, fee: FeeConfig) -> Result<()> {
        instructions::admin::set_fee_config(ctx, fee)
    }
    pub fn init_category(ctx: Context<InitCategory>, params: InitCategoryParams) -> Result<()> {
        instructions::category::init_category(ctx, params)
    }
    pub fn update_category(ctx: Context<UpdateCategory>, enabled: bool, collection_uri: Option<String>) -> Result<()> {
        instructions::category::update_category(ctx, enabled, collection_uri)
    }
    pub fn mint_clan_badge(ctx: Context<MintClanBadge>, args: MintBadgeArgs) -> Result<()> {
        instructions::mint::mint_clan_badge(ctx, args)
    }
    pub fn revoke_membership(ctx: Context<ModerateMembership>, reason_code: u16, case_ref: [u8; 32]) -> Result<()> {
        instructions::moderation::revoke_membership(ctx, reason_code, case_ref)
    }
    pub fn restore_membership(ctx: Context<ModerateMembership>, reason_code: u16, case_ref: [u8; 32]) -> Result<()> {
        instructions::moderation::restore_membership(ctx, reason_code, case_ref)
    }
}
