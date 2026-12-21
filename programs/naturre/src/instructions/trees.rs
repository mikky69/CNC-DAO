use anchor_lang::prelude::*;

use crate::constants::*;
use crate::errors::NaturreError;
use crate::events::*;
use crate::state::*;

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct SubmitTreeArgs {
    /// Globally unique Tree ID = sha256("naturre:tree:v1:" || canonical tree UUID), assigned by Naturre.
    pub tree_id: [u8; 32],
    pub planter_account_hash: [u8; 32],
    pub evidence_hash: [u8; 32],
    pub location_commitment: [u8; 32],
    pub project_type: u8,
    pub metadata_cid: String,
    /// Original tree PDA when this registration is a replacement planting.
    pub replaces: Option<Pubkey>,
}

#[derive(Accounts)]
#[instruction(args: SubmitTreeArgs)]
pub struct SubmitTree<'info> {
    #[account(mut)]
    pub planter: Signer<'info>,
    pub attestor: Signer<'info>,
    #[account(mut, seeds = [CONFIG_SEED], bump = protocol_config.bump, has_one = attestor @ NaturreError::InvalidAttestor)]
    pub protocol_config: Box<Account<'info, ProtocolConfig>>,
    /// Global uniqueness: one record per Tree ID, independent of wallet.
    #[account(init, payer = planter, space = 8 + TreeRecord::INIT_SPACE, seeds = [TREE_SEED, args.tree_id.as_ref()], bump)]
    pub tree_record: Box<Account<'info, TreeRecord>>,
    /// Evidence bundles cannot be reused across trees.
    #[account(init, payer = planter, space = 8 + EvidenceRecord::INIT_SPACE, seeds = [EVIDENCE_SEED, args.evidence_hash.as_ref()], bump)]
    pub evidence_record: Box<Account<'info, EvidenceRecord>>,
    #[account(init_if_needed, payer = planter, space = 8 + UserStats::INIT_SPACE, seeds = [USER_STATS_SEED, planter.key().as_ref()], bump)]
    pub user_stats: Box<Account<'info, UserStats>>,
    /// Required iff `args.replaces` is set.
    #[account(mut)]
    pub original_tree: Option<Box<Account<'info, TreeRecord>>>,
    pub system_program: Program<'info, System>,
}

pub fn handle_submit_tree(ctx: Context<SubmitTree>, args: SubmitTreeArgs) -> Result<()> {
    require!(!ctx.accounts.protocol_config.is_paused, NaturreError::ProtocolPaused);
    require!(args.tree_id != [0u8; 32] && args.evidence_hash != [0u8; 32], NaturreError::InvalidAccountHash);
    require!(args.planter_account_hash != [0u8; 32], NaturreError::InvalidAccountHash);
    require!(
        !args.metadata_cid.is_empty() && args.metadata_cid.len() <= MAX_METADATA_CID_LEN
            && !args.metadata_cid.chars().any(|c| c.is_whitespace() || c.is_control()),
        NaturreError::InvalidMetadataUri
    );
    let now = Clock::get()?.unix_timestamp;
    let tree_key = ctx.accounts.tree_record.key();

    match (args.replaces, ctx.accounts.original_tree.as_mut()) {
        (None, None) => {}
        (Some(orig_key), Some(orig)) => {
            require_keys_eq!(orig.key(), orig_key, NaturreError::InvalidReplacement);
            require!(orig.certificate.is_some(), NaturreError::InvalidReplacement);
            require!(orig.replaced_by.is_none(), NaturreError::AlreadyReplaced);
            require!(orig.planter_account_hash == args.planter_account_hash, NaturreError::AccountMismatch);
        }
        _ => return err!(NaturreError::InvalidReplacement),
    }

    let t = &mut ctx.accounts.tree_record;
    t.tree_id = args.tree_id;
    t.planter = ctx.accounts.planter.key();
    t.planter_account_hash = args.planter_account_hash;
    t.evidence_hash = args.evidence_hash;
    t.location_commitment = args.location_commitment;
    t.metadata_cid = args.metadata_cid.clone();
    t.project_type = args.project_type;
    t.status = VerificationStatus::Pending;
    t.approvals_count = 0;
    t.rejections_count = 0;
    t.submitted_at = now;
    t.verified_at = None;
    t.certificate = None;
    t.replaces = args.replaces;
    t.replaced_by = None;
    t.bump = ctx.bumps.tree_record;

    let e = &mut ctx.accounts.evidence_record;
    e.tree = tree_key;
    e.bump = ctx.bumps.evidence_record;

    let s = &mut ctx.accounts.user_stats;
    if s.user == Pubkey::default() {
        s.user = ctx.accounts.planter.key();
        s.first_planted_at = now;
        s.bump = ctx.bumps.user_stats;
    }
    s.trees_planted = s.trees_planted.saturating_add(1);

    let c = &mut ctx.accounts.protocol_config;
    c.tree_count = c.tree_count.checked_add(1).ok_or(NaturreError::MathOverflow)?;

    emit!(TreeSubmitted {
        planter: t.planter, tree_pda: tree_key, tree_id: args.tree_id, planter_account_hash: args.planter_account_hash,
        evidence_hash: args.evidence_hash, location_commitment: args.location_commitment, project_type: args.project_type,
        metadata_cid: args.metadata_cid, replaces: args.replaces, timestamp: now,
    });
    Ok(())
}

#[derive(Accounts)]
pub struct ReviewTree<'info> {
    #[account(mut)]
    pub validator: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = protocol_config.bump)]
    pub protocol_config: Box<Account<'info, ProtocolConfig>>,
    #[account(mut, seeds = [VALIDATOR_SEED, validator.key().as_ref()], bump = validator_profile.bump)]
    pub validator_profile: Box<Account<'info, ValidatorProfile>>,
    #[account(mut, seeds = [TREE_SEED, tree_record.tree_id.as_ref()], bump = tree_record.bump)]
    pub tree_record: Box<Account<'info, TreeRecord>>,
    #[account(
        init, payer = validator, space = 8 + VoteRecord::INIT_SPACE,
        seeds = [VOTE_SEED, tree_record.key().as_ref(), validator.key().as_ref()], bump
    )]
    pub vote_record: Box<Account<'info, VoteRecord>>,
    #[account(mut, seeds = [USER_STATS_SEED, tree_record.planter.as_ref()], bump = user_stats.bump)]
    pub user_stats: Box<Account<'info, UserStats>>,
    pub system_program: Program<'info, System>,
}

pub fn handle_review_tree(ctx: Context<ReviewTree>, approve: bool, field_evidence_hash: [u8; 32]) -> Result<()> {
    require!(!ctx.accounts.protocol_config.is_paused, NaturreError::ProtocolPaused);
    let profile = &mut ctx.accounts.validator_profile;
    require!(profile.is_active, NaturreError::ValidatorNotActive);
    let tree = &mut ctx.accounts.tree_record;
    require!(tree.status == VerificationStatus::Pending, NaturreError::TreeNotPending);
    // Conflict of interest: by wallet AND by Naturre account identity.
    require!(tree.planter != ctx.accounts.validator.key(), NaturreError::SelfValidationNotAllowed);
    require!(tree.planter_account_hash != profile.account_hash, NaturreError::SelfValidationNotAllowed);
    if approve {
        require!(field_evidence_hash != [0u8; 32], NaturreError::InvalidAccountHash);
    }

    let now = Clock::get()?.unix_timestamp;
    let v = &mut ctx.accounts.vote_record;
    v.tree = tree.key();
    v.validator = ctx.accounts.validator.key();
    v.validator_account_hash = profile.account_hash;
    v.approved = approve;
    v.field_evidence_hash = field_evidence_hash;
    v.voted_at = now;
    v.bump = ctx.bumps.vote_record;

    profile.total_reviewed = profile.total_reviewed.saturating_add(1);
    profile.last_reviewed_at = now;
    if approve {
        tree.approvals_count = tree.approvals_count.saturating_add(1);
        profile.total_approved = profile.total_approved.saturating_add(1);
    } else {
        tree.rejections_count = tree.rejections_count.saturating_add(1);
        profile.total_rejected = profile.total_rejected.saturating_add(1);
    }

    let required = ctx.accounts.protocol_config.required_approvals;
    let stats = &mut ctx.accounts.user_stats;
    if tree.approvals_count >= required {
        tree.status = VerificationStatus::Verified;
        tree.verified_at = Some(now);
        stats.trees_verified = stats.trees_verified.saturating_add(1);
        let tier = match stats.trees_verified {
            MILESTONE_FIRST_ROOT => Some(0u8),
            MILESTONE_GROVE_BUILDER => Some(1u8),
            MILESTONE_FOREST_GUARDIAN => Some(2u8),
            _ => None,
        };
        if let Some(tier) = tier {
            emit!(MilestoneReached { user: tree.planter, tier, total_verified_trees: stats.trees_verified, timestamp: now });
        }
    } else if tree.rejections_count >= required {
        tree.status = VerificationStatus::Rejected;
    }

    emit!(TreeReviewed {
        tree_pda: tree.key(), validator: ctx.accounts.validator.key(), approved: approve, field_evidence_hash,
        approvals_count: tree.approvals_count, rejections_count: tree.rejections_count, new_status: tree.status, timestamp: now,
    });
    Ok(())
}
