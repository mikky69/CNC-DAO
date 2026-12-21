use anchor_lang::prelude::*;

use crate::constants::*;
use crate::errors::NaturreError;
use crate::events::MilestoneBadgeClaimed;
use crate::metaplex::mint_into_collection_cpi;
use crate::state::*;

#[derive(Accounts)]
pub struct ClaimMilestoneBadge<'info> {
    #[account(mut)]
    pub user: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = protocol_config.bump)]
    pub protocol_config: Account<'info, ProtocolConfig>,
    #[account(mut, seeds = [USER_STATS_SEED, user.key().as_ref()], bump = user_stats.bump, constraint = user_stats.user == user.key() @ NaturreError::Unauthorized)]
    pub user_stats: Account<'info, UserStats>,
    #[account(mut)]
    pub badge_asset: Signer<'info>,
    /// CHECK: validated against protocol_config.badge_collection
    #[account(mut)]
    pub milestone_collection: AccountInfo<'info>,
    /// CHECK: Metaplex Core program
    #[account(address = mpl_core::ID @ NaturreError::InvalidMplCoreProgram)]
    pub mpl_core_program: AccountInfo<'info>,
    pub system_program: Program<'info, System>,
}

/// Name/URI are fixed by the program (no caller-controlled metadata in the official collection).
/// The milestone metadata documents are placeholders until approved artwork is pinned (see docs).
pub fn handle_claim_milestone_badge(ctx: Context<ClaimMilestoneBadge>, tier: u8) -> Result<()> {
    require!(!ctx.accounts.protocol_config.is_paused, NaturreError::ProtocolPaused);
    let collection = ctx.accounts.protocol_config.badge_collection.ok_or(NaturreError::CollectionNotInitialized)?;
    require_keys_eq!(ctx.accounts.milestone_collection.key(), collection, NaturreError::InvalidCollection);
    let (required, flag, name) = match tier {
        0 => (MILESTONE_FIRST_ROOT, MILESTONE_FLAG_FIRST_ROOT, "First Root Milestone"),
        1 => (MILESTONE_GROVE_BUILDER, MILESTONE_FLAG_GROVE_BUILDER, "Grove Builder Milestone"),
        2 => (MILESTONE_FOREST_GUARDIAN, MILESTONE_FLAG_FOREST_GUARDIAN, "Forest Guardian Milestone"),
        _ => return err!(NaturreError::InvalidMilestoneTier),
    };
    let stats = &mut ctx.accounts.user_stats;
    require!(stats.trees_verified >= required, NaturreError::MilestoneNotReached);
    require!(stats.claimed_milestones & flag == 0, NaturreError::MilestoneAlreadyClaimed);
    let bump = ctx.accounts.protocol_config.bump;
    // Milestone badges inherit the collection metadata URI; per-tier JSON awaits approved artwork.
    mint_into_collection_cpi(
        &ctx.accounts.mpl_core_program,
        &ctx.accounts.badge_asset.to_account_info(),
        &ctx.accounts.milestone_collection,
        &ctx.accounts.protocol_config.to_account_info(),
        &ctx.accounts.user.to_account_info(),
        &ctx.accounts.user.to_account_info(),
        &ctx.accounts.system_program.to_account_info(),
        name.to_string(),
        String::new(),
        vec![("milestone_tier".into(), tier.to_string())],
        &[&[CONFIG_SEED, &[bump]]],
    )?;
    stats.claimed_milestones |= flag;
    emit!(MilestoneBadgeClaimed {
        user: ctx.accounts.user.key(), badge_asset: ctx.accounts.badge_asset.key(), tier,
        trees_verified: stats.trees_verified, timestamp: Clock::get()?.unix_timestamp,
    });
    Ok(())
}
