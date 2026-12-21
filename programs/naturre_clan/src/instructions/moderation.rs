use anchor_lang::prelude::*;

use crate::constants::*;
use crate::errors::ClanError;
use crate::events::MembershipStatusChanged;
use crate::state::*;

/// Status-based revocation/restoration. Never burns, transfers, or closes anything.
/// Remains available while minting is paused.
#[derive(Accounts)]
pub struct ModerateMembership<'info> {
    #[account(mut)]
    pub moderation_authority: Signer<'info>,
    #[account(seeds = [CLAN_CONFIG_SEED], bump = config.bump, has_one = moderation_authority @ ClanError::Unauthorized)]
    pub config: Account<'info, ClanConfig>,
    #[account(
        mut,
        seeds = [MEMBERSHIP_SEED, membership.account_hash.as_ref(), &membership.category_id.to_le_bytes()],
        bump = membership.bump
    )]
    pub membership: Account<'info, Membership>,
    #[account(
        init, payer = moderation_authority, space = 8 + MembershipStatusRecord::INIT_SPACE,
        seeds = [MEMBERSHIP_STATUS_SEED, membership.key().as_ref(), &(membership.status_seq + 1).to_le_bytes()], bump
    )]
    pub status_record: Account<'info, MembershipStatusRecord>,
    pub system_program: Program<'info, System>,
}

fn transition(ctx: Context<ModerateMembership>, to: MembershipStatus, reason_code: u16, case_ref: [u8; 32]) -> Result<()> {
    let clock = Clock::get()?;
    let actor = ctx.accounts.moderation_authority.key();
    let m = &mut ctx.accounts.membership;
    let from = m.status;
    match to {
        MembershipStatus::Revoked => {
            require!(from.is_recognized(), ClanError::InvalidStatusTransition);
            m.revocation_count = m.revocation_count.saturating_add(1);
        }
        MembershipStatus::Restored => {
            require!(from == MembershipStatus::Revoked, ClanError::InvalidStatusTransition);
            m.restoration_count = m.restoration_count.saturating_add(1);
        }
        MembershipStatus::Active => return err!(ClanError::InvalidStatusTransition),
    }
    m.status = to;
    m.status_seq = m.status_seq.checked_add(1).ok_or(ClanError::MathOverflow)?;
    m.last_status_change_at = clock.unix_timestamp;
    m.last_reason_code = reason_code;
    m.last_case_ref = case_ref;
    m.last_actor = actor;

    let r = &mut ctx.accounts.status_record;
    r.membership = m.key();
    r.seq = m.status_seq;
    r.from = from;
    r.to = to;
    r.reason_code = reason_code;
    r.case_ref = case_ref;
    r.actor = actor;
    r.timestamp = clock.unix_timestamp;
    r.slot = clock.slot;
    r.bump = ctx.bumps.status_record;

    emit!(MembershipStatusChanged {
        membership: m.key(), category_id: m.category_id, from, to, reason_code, case_ref, actor,
        seq: m.status_seq, slot: clock.slot, timestamp: clock.unix_timestamp,
    });
    Ok(())
}

pub fn revoke_membership(ctx: Context<ModerateMembership>, reason_code: u16, case_ref: [u8; 32]) -> Result<()> {
    transition(ctx, MembershipStatus::Revoked, reason_code, case_ref)
}

pub fn restore_membership(ctx: Context<ModerateMembership>, reason_code: u16, case_ref: [u8; 32]) -> Result<()> {
    transition(ctx, MembershipStatus::Restored, reason_code, case_ref)
}
