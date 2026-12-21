use anchor_lang::prelude::*;
use naturre_clan::state::Membership;

use crate::constants::*;
use crate::errors::NaturreError;
use crate::events::*;
use crate::instructions::admin::validate_ipfs_uri;
use crate::metaplex::mint_into_collection_cpi;
use crate::state::*;

fn hex(bytes: &[u8]) -> String {
    const H: &[u8; 16] = b"0123456789abcdef";
    let mut s = String::with_capacity(bytes.len() * 2);
    for b in bytes {
        s.push(H[(b >> 4) as usize] as char);
        s.push(H[(b & 0xf) as usize] as char);
    }
    s
}

pub fn certificate_id_string(n: u64) -> String {
    format!("NTR-CERT-{:06}", n)
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct MintCertificateArgs {
    /// Attested Naturre identity of the minting account.
    pub account_hash: [u8; 32],
    /// ipfs:// certificate metadata produced by Naturre from the approved tree record.
    pub metadata_uri: String,
}

#[derive(Accounts)]
pub struct MintCertificate<'info> {
    /// Receives the certificate (attested linked wallet of the registering account).
    #[account(mut)]
    pub holder: Signer<'info>,
    pub attestor: Signer<'info>,
    #[account(mut, seeds = [CONFIG_SEED], bump = protocol_config.bump, has_one = attestor @ NaturreError::InvalidAttestor)]
    pub protocol_config: Box<Account<'info, ProtocolConfig>>,
    #[account(mut, seeds = [TREE_SEED, tree_record.tree_id.as_ref()], bump = tree_record.bump)]
    pub tree_record: Box<Account<'info, TreeRecord>>,
    /// One certificate per tree, ever.
    #[account(
        init, payer = holder, space = 8 + CertificateRecord::INIT_SPACE,
        seeds = [CERTIFICATE_SEED, tree_record.key().as_ref()], bump
    )]
    pub certificate: Box<Account<'info, CertificateRecord>>,
    /// Clan Identity membership (owner = naturre_clan program, checked by Anchor).
    pub clan_membership: Option<Box<Account<'info, Membership>>>,
    #[account(seeds = [VOTE_SEED, tree_record.key().as_ref(), vote_a.validator.as_ref()], bump = vote_a.bump)]
    pub vote_a: Box<Account<'info, VoteRecord>>,
    #[account(seeds = [VOTE_SEED, tree_record.key().as_ref(), vote_b.validator.as_ref()], bump = vote_b.bump)]
    pub vote_b: Box<Account<'info, VoteRecord>>,
    #[account(seeds = [VALIDATOR_SEED, vote_a.validator.as_ref()], bump = validator_a.bump)]
    pub validator_a: Box<Account<'info, ValidatorProfile>>,
    #[account(seeds = [VALIDATOR_SEED, vote_b.validator.as_ref()], bump = validator_b.bump)]
    pub validator_b: Box<Account<'info, ValidatorProfile>>,
    #[account(mut, seeds = [USER_STATS_SEED, tree_record.planter.as_ref()], bump = user_stats.bump)]
    pub user_stats: Box<Account<'info, UserStats>>,
    /// CHECK: must equal protocol_config.tree_collection
    #[account(mut)]
    pub collection: AccountInfo<'info>,
    #[account(mut)]
    pub nft_asset: Signer<'info>,
    /// CHECK: Metaplex Core program
    #[account(address = mpl_core::ID @ NaturreError::InvalidMplCoreProgram)]
    pub mpl_core_program: AccountInfo<'info>,
    pub system_program: Program<'info, System>,
}

pub fn handle_mint_certificate(ctx: Context<MintCertificate>, args: MintCertificateArgs) -> Result<()> {
    let config = &ctx.accounts.protocol_config;
    require!(!config.is_paused, NaturreError::ProtocolPaused);
    require!(config.certificate_fee_mode == 0, NaturreError::FeePolicyNotApproved);
    validate_ipfs_uri(&args.metadata_uri)?;
    let tree = &ctx.accounts.tree_record;
    require!(tree.status == VerificationStatus::Verified, NaturreError::TreeNotVerified);
    require!(tree.certificate.is_none(), NaturreError::CertificateAlreadyIssued);
    require!(args.account_hash != [0u8; 32], NaturreError::InvalidAccountHash);
    require!(args.account_hash == tree.planter_account_hash, NaturreError::AccountMismatch);

    // Clan Identity eligibility (active or restored recognition)
    if config.require_clan_membership {
        let m = ctx.accounts.clan_membership.as_ref().ok_or(NaturreError::ClanMembershipRequired)?;
        require!(m.account_hash == args.account_hash, NaturreError::ClanMembershipRequired);
        require!(m.status.is_recognized(), NaturreError::ClanMembershipRevoked);
    }

    // Two distinct, still-active approvers of this tree.
    let (va, vb) = (&ctx.accounts.vote_a, &ctx.accounts.vote_b);
    require!(va.validator != vb.validator, NaturreError::InvalidApprovals);
    require!(va.validator_account_hash != vb.validator_account_hash, NaturreError::InvalidApprovals);
    require!(va.approved && vb.approved, NaturreError::InvalidApprovals);
    require!(va.tree == tree.key() && vb.tree == tree.key(), NaturreError::InvalidApprovals);
    require!(ctx.accounts.validator_a.is_active && ctx.accounts.validator_b.is_active, NaturreError::ApproverRevoked);

    let expected = config.tree_collection.ok_or(NaturreError::CollectionNotInitialized)?;
    require_keys_eq!(ctx.accounts.collection.key(), expected, NaturreError::InvalidCollection);

    let number = config.certificate_count.checked_add(1).ok_or(NaturreError::MathOverflow)?;
    let cert_id = certificate_id_string(number);
    let name = format!("Naturre Tree Certificate #{:06}", number);
    let clock = Clock::get()?;
    let bump = config.bump;
    let approvers = [va.validator, vb.validator];
    let tree_key = tree.key();
    let tree_id = tree.tree_id;
    let verified_at = tree.verified_at.unwrap_or(0);

    mint_into_collection_cpi(
        &ctx.accounts.mpl_core_program,
        &ctx.accounts.nft_asset.to_account_info(),
        &ctx.accounts.collection,
        &ctx.accounts.protocol_config.to_account_info(),
        &ctx.accounts.holder.to_account_info(),
        &ctx.accounts.holder.to_account_info(),
        &ctx.accounts.system_program.to_account_info(),
        name,
        args.metadata_uri.clone(),
        vec![
            ("certificate_id".into(), cert_id),
            ("tree_id".into(), hex(&tree_id)),
            ("legal_notice".into(), "Does not convey legal title to the physical tree".into()),
        ],
        &[&[CONFIG_SEED, &[bump]]],
    )?;

    let cert = &mut ctx.accounts.certificate;
    cert.certificate_number = number;
    cert.tree = tree_key;
    cert.tree_id = tree_id;
    cert.asset = ctx.accounts.nft_asset.key();
    cert.initial_holder = ctx.accounts.holder.key();
    cert.issued_to_account_hash = args.account_hash;
    cert.metadata_uri = args.metadata_uri.clone();
    cert.issued_at = clock.unix_timestamp;
    cert.issued_slot = clock.slot;
    cert.verified_at = verified_at;
    cert.approvers = approvers;
    cert.status = CertificateStatus::Active;
    cert.status_before_revocation = None;
    cert.status_seq = 0;
    cert.last_status_change_at = clock.unix_timestamp;
    cert.bump = ctx.bumps.certificate;

    ctx.accounts.tree_record.certificate = Some(cert.key());
    ctx.accounts.protocol_config.certificate_count = number;
    let stats = &mut ctx.accounts.user_stats;
    stats.nfts_minted = stats.nfts_minted.saturating_add(1);

    emit!(CertificateMinted {
        certificate: cert.key(), certificate_number: number, tree_pda: tree_key, tree_id, asset: cert.asset,
        holder: cert.initial_holder, account_hash: args.account_hash, metadata_uri: args.metadata_uri,
        approvers, slot: clock.slot, timestamp: clock.unix_timestamp,
    });
    Ok(())
}

/// Lifecycle moderation. Remains available while the protocol is paused.
#[derive(Accounts)]
pub struct UpdateCertificateStatus<'info> {
    #[account(mut)]
    pub lifecycle_authority: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = protocol_config.bump, has_one = lifecycle_authority @ NaturreError::Unauthorized)]
    pub protocol_config: Box<Account<'info, ProtocolConfig>>,
    #[account(mut, seeds = [CERTIFICATE_SEED, certificate.tree.as_ref()], bump = certificate.bump)]
    pub certificate: Box<Account<'info, CertificateRecord>>,
    #[account(mut, address = certificate.tree)]
    pub tree_record: Box<Account<'info, TreeRecord>>,
    #[account(
        init, payer = lifecycle_authority, space = 8 + CertificateStatusRecord::INIT_SPACE,
        seeds = [CERT_STATUS_SEED, certificate.key().as_ref(), &(certificate.status_seq + 1).to_le_bytes()], bump
    )]
    pub status_record: Box<Account<'info, CertificateStatusRecord>>,
    /// Required for -> Replaced: a registered tree whose `replaces` points at `tree_record`.
    pub replacement_tree: Option<Box<Account<'info, TreeRecord>>>,
    pub system_program: Program<'info, System>,
}

/// Default transition policy (requires Naturre approval; see docs/certificate-nft.md):
///   Active <-> AtRisk; Active|AtRisk -> Deceased; Deceased -> Replaced (with linked replacement)
///   Revoked only via revoke_certificate; restore returns to the pre-revocation status.
pub fn is_allowed_transition(from: CertificateStatus, to: CertificateStatus) -> bool {
    use CertificateStatus::*;
    matches!(
        (from, to),
        (Active, AtRisk) | (AtRisk, Active) | (Active, Deceased) | (AtRisk, Deceased) | (Deceased, Replaced)
    )
}

fn apply(
    ctx: Context<UpdateCertificateStatus>,
    to: CertificateStatus,
    reason_code: u16,
    case_ref: [u8; 32],
    kind: u8, // 0 = lifecycle, 1 = revoke, 2 = restore
) -> Result<()> {
    use CertificateStatus::*;
    let clock = Clock::get()?;
    let actor = ctx.accounts.lifecycle_authority.key();
    let cert_key = ctx.accounts.certificate.key();
    let tree_key = ctx.accounts.tree_record.key();
    let cert = &mut ctx.accounts.certificate;
    let from = cert.status;
    let mut replacement = None;
    let to = match kind {
        0 => {
            require!(to != Revoked && is_allowed_transition(from, to), NaturreError::InvalidStatusTransition);
            if to == Replaced {
                let r = ctx.accounts.replacement_tree.as_ref().ok_or(NaturreError::InvalidReplacement)?;
                require!(r.replaces == Some(tree_key), NaturreError::InvalidReplacement);
                require!(ctx.accounts.tree_record.replaced_by.is_none(), NaturreError::AlreadyReplaced);
                replacement = Some(r.key());
            }
            to
        }
        1 => {
            require!(from != Revoked, NaturreError::InvalidStatusTransition);
            cert.status_before_revocation = Some(from);
            Revoked
        }
        _ => {
            require!(from == Revoked, NaturreError::InvalidStatusTransition);
            let prev = cert.status_before_revocation.ok_or(NaturreError::InvalidStatusTransition)?;
            cert.status_before_revocation = None;
            prev
        }
    };
    if let Some(r) = replacement {
        ctx.accounts.tree_record.replaced_by = Some(r);
    }
    cert.status = to;
    cert.status_seq = cert.status_seq.checked_add(1).ok_or(NaturreError::MathOverflow)?;
    cert.last_status_change_at = clock.unix_timestamp;

    let rec = &mut ctx.accounts.status_record;
    rec.certificate = cert_key;
    rec.seq = cert.status_seq;
    rec.from = from;
    rec.to = to;
    rec.reason_code = reason_code;
    rec.case_ref = case_ref;
    rec.actor = actor;
    rec.replacement_tree = replacement;
    rec.timestamp = clock.unix_timestamp;
    rec.slot = clock.slot;
    rec.bump = ctx.bumps.status_record;

    emit!(CertificateStatusChanged {
        certificate: cert_key, tree_pda: tree_key, from, to, reason_code, case_ref, actor,
        replacement_tree: replacement, seq: cert.status_seq, slot: clock.slot, timestamp: clock.unix_timestamp,
    });
    Ok(())
}

pub fn handle_update_certificate_status(ctx: Context<UpdateCertificateStatus>, to: CertificateStatus, reason_code: u16, case_ref: [u8; 32]) -> Result<()> {
    apply(ctx, to, reason_code, case_ref, 0)
}
pub fn handle_revoke_certificate(ctx: Context<UpdateCertificateStatus>, reason_code: u16, case_ref: [u8; 32]) -> Result<()> {
    apply(ctx, CertificateStatus::Revoked, reason_code, case_ref, 1)
}
pub fn handle_restore_certificate(ctx: Context<UpdateCertificateStatus>, reason_code: u16, case_ref: [u8; 32]) -> Result<()> {
    apply(ctx, CertificateStatus::Active, reason_code, case_ref, 2)
}

#[cfg(test)]
mod tests {
    use super::*;
    use CertificateStatus::*;
    #[test]
    fn transition_matrix() {
        assert!(is_allowed_transition(Active, AtRisk));
        assert!(is_allowed_transition(AtRisk, Active));
        assert!(is_allowed_transition(AtRisk, Deceased));
        assert!(is_allowed_transition(Deceased, Replaced));
        assert!(!is_allowed_transition(Deceased, Active));
        assert!(!is_allowed_transition(Replaced, Active));
        assert!(!is_allowed_transition(Active, Replaced));
        assert!(!is_allowed_transition(Active, Revoked));
    }
    #[test]
    fn cert_id_format() {
        assert_eq!(certificate_id_string(1), "NTR-CERT-000001");
        assert_eq!(hex(&[0xab, 0x01]), "ab01");
    }
}
