use anchor_lang::prelude::*;

use crate::constants::*;
use crate::errors::ClanError;
use crate::events::*;
use crate::oracle::validate_fee_config;
use crate::state::*;

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct InitializeClanParams {
    pub config_authority: Pubkey,
    pub fee_authority: Pubkey,
    pub moderation_authority: Pubkey,
    pub pause_authority: Pubkey,
    pub attestor: Pubkey,
    pub max_total_supply: u32,
}

/// Only the program's upgrade authority can initialize — prevents init front-running.
#[derive(Accounts)]
pub struct InitializeClan<'info> {
    #[account(mut)]
    pub super_admin: Signer<'info>,
    #[account(init, payer = super_admin, space = 8 + ClanConfig::INIT_SPACE, seeds = [CLAN_CONFIG_SEED], bump)]
    pub config: Account<'info, ClanConfig>,
    /// ProgramData of this program (PDA of the upgradeable loader seeded by the program id).
    #[account(
        seeds = [crate::ID.as_ref()], bump,
        seeds::program = anchor_lang::solana_program::bpf_loader_upgradeable::ID,
        constraint = program_data.upgrade_authority_address == Some(super_admin.key()) @ ClanError::NotUpgradeAuthority
    )]
    pub program_data: Account<'info, ProgramData>,
    pub system_program: Program<'info, System>,
}

pub fn initialize_clan(ctx: Context<InitializeClan>, p: InitializeClanParams) -> Result<()> {
    require!(p.max_total_supply > 0, ClanError::InvalidSupply);
    for k in [p.config_authority, p.fee_authority, p.moderation_authority, p.pause_authority, p.attestor] {
        require!(k != Pubkey::default(), ClanError::Unauthorized);
    }
    let now = Clock::get()?.unix_timestamp;
    let c = &mut ctx.accounts.config;
    c.super_admin = ctx.accounts.super_admin.key();
    c.pending_super_admin = None;
    c.config_authority = p.config_authority;
    c.fee_authority = p.fee_authority;
    c.moderation_authority = p.moderation_authority;
    c.pause_authority = p.pause_authority;
    c.attestor = p.attestor;
    c.is_paused = false;
    c.max_total_supply = p.max_total_supply;
    c.allocated_supply = 0;
    c.total_minted = 0;
    c.category_count = 0;
    c.fee = FeeConfig::default();
    c.created_at = now;
    c.updated_at = now;
    c.bump = ctx.bumps.config;
    emit!(ClanInitialized { super_admin: c.super_admin, attestor: c.attestor, max_total_supply: c.max_total_supply, timestamp: now });
    Ok(())
}

#[derive(Accounts)]
pub struct SuperAdminOnly<'info> {
    pub super_admin: Signer<'info>,
    #[account(mut, seeds = [CLAN_CONFIG_SEED], bump = config.bump, has_one = super_admin @ ClanError::Unauthorized)]
    pub config: Account<'info, ClanConfig>,
}

pub fn propose_super_admin(ctx: Context<SuperAdminOnly>, proposed: Pubkey) -> Result<()> {
    require!(proposed != Pubkey::default(), ClanError::Unauthorized);
    let c = &mut ctx.accounts.config;
    c.pending_super_admin = Some(proposed);
    let now = Clock::get()?.unix_timestamp;
    c.updated_at = now;
    emit!(SuperAdminProposed { current: c.super_admin, proposed, timestamp: now });
    Ok(())
}

#[derive(Accounts)]
pub struct AcceptSuperAdmin<'info> {
    pub new_super_admin: Signer<'info>,
    #[account(mut, seeds = [CLAN_CONFIG_SEED], bump = config.bump)]
    pub config: Account<'info, ClanConfig>,
}

pub fn accept_super_admin(ctx: Context<AcceptSuperAdmin>) -> Result<()> {
    let c = &mut ctx.accounts.config;
    require!(c.pending_super_admin == Some(ctx.accounts.new_super_admin.key()), ClanError::NoPendingSuperAdmin);
    let previous = c.super_admin;
    c.super_admin = ctx.accounts.new_super_admin.key();
    c.pending_super_admin = None;
    let now = Clock::get()?.unix_timestamp;
    c.updated_at = now;
    emit!(SuperAdminAccepted { previous, new_super_admin: c.super_admin, timestamp: now });
    Ok(())
}

pub fn set_authority(ctx: Context<SuperAdminOnly>, role: AuthorityRole, new_authority: Pubkey) -> Result<()> {
    require!(new_authority != Pubkey::default(), ClanError::Unauthorized);
    let c = &mut ctx.accounts.config;
    let slot = match role {
        AuthorityRole::Config => &mut c.config_authority,
        AuthorityRole::Fee => &mut c.fee_authority,
        AuthorityRole::Moderation => &mut c.moderation_authority,
        AuthorityRole::Pause => &mut c.pause_authority,
        AuthorityRole::Attestor => &mut c.attestor,
    };
    let previous = *slot;
    *slot = new_authority;
    let now = Clock::get()?.unix_timestamp;
    c.updated_at = now;
    emit!(AuthorityUpdated { role, previous, new_authority, actor: ctx.accounts.super_admin.key(), timestamp: now });
    Ok(())
}

pub fn set_max_total_supply(ctx: Context<SuperAdminOnly>, max_total_supply: u32) -> Result<()> {
    let c = &mut ctx.accounts.config;
    require!(max_total_supply >= c.allocated_supply && max_total_supply >= c.total_minted, ClanError::InvalidSupply);
    c.max_total_supply = max_total_supply;
    let now = Clock::get()?.unix_timestamp;
    c.updated_at = now;
    emit!(MaxTotalSupplyUpdated { actor: ctx.accounts.super_admin.key(), max_total_supply, timestamp: now });
    Ok(())
}

#[derive(Accounts)]
pub struct SetPause<'info> {
    pub authority: Signer<'info>,
    #[account(
        mut, seeds = [CLAN_CONFIG_SEED], bump = config.bump,
        constraint = authority.key() == config.pause_authority || authority.key() == config.super_admin @ ClanError::Unauthorized
    )]
    pub config: Account<'info, ClanConfig>,
}

pub fn set_pause(ctx: Context<SetPause>, is_paused: bool) -> Result<()> {
    let c = &mut ctx.accounts.config;
    c.is_paused = is_paused;
    let now = Clock::get()?.unix_timestamp;
    c.updated_at = now;
    emit!(PauseToggled { actor: ctx.accounts.authority.key(), is_paused, timestamp: now });
    Ok(())
}

#[derive(Accounts)]
pub struct SetFeeConfig<'info> {
    pub fee_authority: Signer<'info>,
    #[account(mut, seeds = [CLAN_CONFIG_SEED], bump = config.bump, has_one = fee_authority @ ClanError::Unauthorized)]
    pub config: Account<'info, ClanConfig>,
}

pub fn set_fee_config(ctx: Context<SetFeeConfig>, fee: FeeConfig) -> Result<()> {
    validate_fee_config(&fee)?;
    let c = &mut ctx.accounts.config;
    c.fee = fee;
    let now = Clock::get()?.unix_timestamp;
    c.updated_at = now;
    emit!(FeeConfigUpdated { actor: ctx.accounts.fee_authority.key(), fee, timestamp: now });
    Ok(())
}
