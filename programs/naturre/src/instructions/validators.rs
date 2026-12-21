use anchor_lang::prelude::*;

use crate::constants::*;
use crate::errors::NaturreError;
use crate::events::*;
use crate::instructions::admin::validate_ipfs_uri;
use crate::metaplex::{burn_badge_signed, issue_nature_hero_badge};
use crate::state::*;

#[derive(Accounts)]
pub struct ApproveValidator<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(
        seeds = [CONFIG_SEED], bump = protocol_config.bump,
        constraint = admin.key() == protocol_config.verifier_manager @ NaturreError::Unauthorized
    )]
    pub protocol_config: Account<'info, ProtocolConfig>,
    /// CHECK: Nature Hero wallet being approved (identity verified off-chain by Naturre).
    pub validator: AccountInfo<'info>,
    #[account(init_if_needed, payer = admin, space = 8 + ValidatorProfile::INIT_SPACE, seeds = [VALIDATOR_SEED, validator.key().as_ref()], bump)]
    pub validator_profile: Account<'info, ValidatorProfile>,
    #[account(mut)]
    pub badge_asset: Option<Signer<'info>>,
    /// CHECK: validated against mpl_core::ID when a badge is issued
    pub mpl_core_program: Option<AccountInfo<'info>>,
    pub system_program: Program<'info, System>,
}

pub fn handle_approve_validator(
    ctx: Context<ApproveValidator>,
    account_hash: [u8; 32],
    badge_name: Option<String>,
    badge_uri: Option<String>,
) -> Result<()> {
    require!(!ctx.accounts.protocol_config.is_paused, NaturreError::ProtocolPaused);
    require!(account_hash != [0u8; 32], NaturreError::InvalidAccountHash);
    let now = Clock::get()?.unix_timestamp;
    let profile = &mut ctx.accounts.validator_profile;
    require!(!profile.is_active, NaturreError::ValidatorAlreadyActive);
    // A previously issued (unburned) badge must be cleared via revocation first.
    require!(profile.badge_asset.is_none(), NaturreError::ValidatorAlreadyActive);
    profile.validator = ctx.accounts.validator.key();
    profile.account_hash = account_hash;
    profile.is_active = true;
    profile.approved_at = now;
    profile.approved_by = ctx.accounts.admin.key();
    profile.revoked_at = None;
    profile.bump = ctx.bumps.validator_profile;

    let mut minted_badge = None;
    if let (Some(badge), Some(mpl)) = (&ctx.accounts.badge_asset, &ctx.accounts.mpl_core_program) {
        require_keys_eq!(mpl.key(), mpl_core::ID, NaturreError::InvalidMplCoreProgram);
        let uri = badge_uri.ok_or(NaturreError::InvalidMetadataUri)?;
        validate_ipfs_uri(&uri)?;
        let name = badge_name.unwrap_or_else(|| "Nature Hero Credential".to_string());
        require!(!name.is_empty() && name.len() <= 32, NaturreError::InvalidMetadataUri);
        issue_nature_hero_badge(
            mpl,
            &badge.to_account_info(),
            &ctx.accounts.admin.to_account_info(),
            &ctx.accounts.validator,
            &ctx.accounts.protocol_config.to_account_info(),
            &ctx.accounts.system_program.to_account_info(),
            name,
            uri,
        )?;
        profile.badge_asset = Some(badge.key());
        minted_badge = Some(badge.key());
    }
    emit!(ValidatorApproved { admin: ctx.accounts.admin.key(), validator: profile.validator, account_hash, badge_asset: minted_badge, timestamp: now });
    Ok(())
}

/// Allowed while paused (emergency removal of a compromised verifier).
#[derive(Accounts)]
pub struct RevokeValidator<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(
        seeds = [CONFIG_SEED], bump = protocol_config.bump,
        constraint = admin.key() == protocol_config.verifier_manager || admin.key() == protocol_config.super_admin @ NaturreError::Unauthorized
    )]
    pub protocol_config: Account<'info, ProtocolConfig>,
    /// CHECK: validator wallet
    pub validator: AccountInfo<'info>,
    #[account(mut, seeds = [VALIDATOR_SEED, validator.key().as_ref()], bump = validator_profile.bump)]
    pub validator_profile: Account<'info, ValidatorProfile>,
    /// CHECK: must equal validator_profile.badge_asset when one was issued
    #[account(mut)]
    pub badge_asset: Option<AccountInfo<'info>>,
    /// CHECK: validated against mpl_core::ID
    pub mpl_core_program: Option<AccountInfo<'info>>,
    pub system_program: Program<'info, System>,
}

pub fn handle_revoke_validator(ctx: Context<RevokeValidator>) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let profile = &mut ctx.accounts.validator_profile;
    require!(profile.is_active, NaturreError::ValidatorNotActive);
    profile.is_active = false;
    profile.revoked_at = Some(now);

    let mut burned = false;
    if let Some(recorded) = profile.badge_asset {
        let badge = ctx.accounts.badge_asset.as_ref().ok_or(NaturreError::BadgeAccountRequired)?;
        let mpl = ctx.accounts.mpl_core_program.as_ref().ok_or(NaturreError::BadgeAccountRequired)?;
        require_keys_eq!(badge.key(), recorded, NaturreError::BadgeAccountRequired);
        require_keys_eq!(mpl.key(), mpl_core::ID, NaturreError::InvalidMplCoreProgram);
        let bump = ctx.accounts.protocol_config.bump;
        burn_badge_signed(
            mpl,
            badge,
            &ctx.accounts.admin.to_account_info(),
            &ctx.accounts.protocol_config.to_account_info(),
            &ctx.accounts.system_program.to_account_info(),
            &[&[CONFIG_SEED, &[bump]]],
        )?;
        profile.badge_asset = None;
        burned = true;
    }
    emit!(ValidatorRevoked { admin: ctx.accounts.admin.key(), validator: profile.validator, badge_burned: burned, timestamp: now });
    Ok(())
}
