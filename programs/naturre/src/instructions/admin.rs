use anchor_lang::prelude::*;

use crate::constants::*;
use crate::errors::NaturreError;
use crate::events::*;
use crate::metaplex::create_collection_cpi;
use crate::state::*;

pub fn validate_ipfs_uri(uri: &str) -> Result<()> {
    require!(
        uri.len() > IPFS_PREFIX.len() && uri.len() <= MAX_URI_LEN && uri.starts_with(IPFS_PREFIX)
            && !uri.chars().any(|c| c.is_whitespace() || c.is_control()),
        NaturreError::InvalidMetadataUri
    );
    Ok(())
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct InitializeProtocolParams {
    pub verifier_manager: Pubkey,
    pub lifecycle_authority: Pubkey,
    pub pause_authority: Pubkey,
    pub fee_authority: Pubkey,
    pub attestor: Pubkey,
    pub required_approvals: u8,
    pub require_clan_membership: bool,
}

/// Only the program upgrade authority may initialize (closes the init front-running window).
#[derive(Accounts)]
pub struct InitializeProtocol<'info> {
    #[account(mut)]
    pub super_admin: Signer<'info>,
    #[account(init, payer = super_admin, space = 8 + ProtocolConfig::INIT_SPACE, seeds = [CONFIG_SEED], bump)]
    pub protocol_config: Account<'info, ProtocolConfig>,
    #[account(
        seeds = [crate::ID.as_ref()], bump,
        seeds::program = anchor_lang::solana_program::bpf_loader_upgradeable::ID,
        constraint = program_data.upgrade_authority_address == Some(super_admin.key()) @ NaturreError::NotUpgradeAuthority
    )]
    pub program_data: Account<'info, ProgramData>,
    pub system_program: Program<'info, System>,
}

pub fn handle_initialize_protocol(ctx: Context<InitializeProtocol>, p: InitializeProtocolParams) -> Result<()> {
    require!(
        (MIN_REQUIRED_APPROVALS..=MAX_REQUIRED_APPROVALS).contains(&p.required_approvals),
        NaturreError::InvalidRequiredApprovals
    );
    for k in [p.verifier_manager, p.lifecycle_authority, p.pause_authority, p.fee_authority, p.attestor] {
        require!(k != Pubkey::default(), NaturreError::Unauthorized);
    }
    let now = Clock::get()?.unix_timestamp;
    let c = &mut ctx.accounts.protocol_config;
    c.super_admin = ctx.accounts.super_admin.key();
    c.pending_super_admin = None;
    c.verifier_manager = p.verifier_manager;
    c.lifecycle_authority = p.lifecycle_authority;
    c.pause_authority = p.pause_authority;
    c.fee_authority = p.fee_authority;
    c.attestor = p.attestor;
    c.required_approvals = p.required_approvals;
    c.require_clan_membership = p.require_clan_membership;
    c.is_paused = false;
    c.tree_collection = None;
    c.badge_collection = None;
    c.tree_count = 0;
    c.certificate_count = 0;
    c.certificate_fee_mode = 0;
    c.created_at = now;
    c.updated_at = now;
    c.bump = ctx.bumps.protocol_config;
    emit!(ProtocolInitialized {
        super_admin: c.super_admin, attestor: c.attestor, required_approvals: c.required_approvals,
        require_clan_membership: c.require_clan_membership, timestamp: now,
    });
    Ok(())
}

#[derive(Accounts)]
pub struct SuperAdminOnly<'info> {
    pub super_admin: Signer<'info>,
    #[account(mut, seeds = [CONFIG_SEED], bump = protocol_config.bump, has_one = super_admin @ NaturreError::Unauthorized)]
    pub protocol_config: Account<'info, ProtocolConfig>,
}

pub fn handle_propose_super_admin(ctx: Context<SuperAdminOnly>, proposed: Pubkey) -> Result<()> {
    require!(proposed != Pubkey::default(), NaturreError::Unauthorized);
    let c = &mut ctx.accounts.protocol_config;
    c.pending_super_admin = Some(proposed);
    let now = Clock::get()?.unix_timestamp;
    c.updated_at = now;
    emit!(SuperAdminProposed { current: c.super_admin, proposed, timestamp: now });
    Ok(())
}

#[derive(Accounts)]
pub struct AcceptSuperAdmin<'info> {
    pub new_super_admin: Signer<'info>,
    #[account(mut, seeds = [CONFIG_SEED], bump = protocol_config.bump)]
    pub protocol_config: Account<'info, ProtocolConfig>,
}

pub fn handle_accept_super_admin(ctx: Context<AcceptSuperAdmin>) -> Result<()> {
    let c = &mut ctx.accounts.protocol_config;
    require!(c.pending_super_admin == Some(ctx.accounts.new_super_admin.key()), NaturreError::NoPendingSuperAdmin);
    let previous = c.super_admin;
    c.super_admin = ctx.accounts.new_super_admin.key();
    c.pending_super_admin = None;
    let now = Clock::get()?.unix_timestamp;
    c.updated_at = now;
    emit!(SuperAdminAccepted { previous, new_super_admin: c.super_admin, timestamp: now });
    Ok(())
}

pub fn handle_set_role(ctx: Context<SuperAdminOnly>, role: Role, new_authority: Pubkey) -> Result<()> {
    require!(new_authority != Pubkey::default(), NaturreError::Unauthorized);
    let c = &mut ctx.accounts.protocol_config;
    let slot = match role {
        Role::VerifierManager => &mut c.verifier_manager,
        Role::Lifecycle => &mut c.lifecycle_authority,
        Role::Pause => &mut c.pause_authority,
        Role::Fee => &mut c.fee_authority,
        Role::Attestor => &mut c.attestor,
    };
    let previous = *slot;
    *slot = new_authority;
    let now = Clock::get()?.unix_timestamp;
    c.updated_at = now;
    emit!(RoleUpdated { role, previous, new_authority, actor: ctx.accounts.super_admin.key(), timestamp: now });
    Ok(())
}

pub fn handle_set_verification_policy(ctx: Context<SuperAdminOnly>, required_approvals: u8, require_clan_membership: bool) -> Result<()> {
    require!(
        (MIN_REQUIRED_APPROVALS..=MAX_REQUIRED_APPROVALS).contains(&required_approvals),
        NaturreError::InvalidRequiredApprovals
    );
    let c = &mut ctx.accounts.protocol_config;
    c.required_approvals = required_approvals;
    c.require_clan_membership = require_clan_membership;
    let now = Clock::get()?.unix_timestamp;
    c.updated_at = now;
    emit!(ConfigUpdated {
        actor: ctx.accounts.super_admin.key(), required_approvals, require_clan_membership,
        certificate_fee_mode: c.certificate_fee_mode, timestamp: now,
    });
    Ok(())
}

#[derive(Accounts)]
pub struct SetCertificateFeeMode<'info> {
    pub fee_authority: Signer<'info>,
    #[account(mut, seeds = [CONFIG_SEED], bump = protocol_config.bump, has_one = fee_authority @ NaturreError::Unauthorized)]
    pub protocol_config: Account<'info, ProtocolConfig>,
}

/// Interface for the certificate fee policy. Only mode 0 (Disabled) exists until Naturre approves
/// a payment currency, conversion method and treasury.
pub fn handle_set_certificate_fee_mode(ctx: Context<SetCertificateFeeMode>, mode: u8) -> Result<()> {
    require!(mode == 0, NaturreError::FeePolicyNotApproved);
    let c = &mut ctx.accounts.protocol_config;
    c.certificate_fee_mode = mode;
    let now = Clock::get()?.unix_timestamp;
    c.updated_at = now;
    emit!(ConfigUpdated {
        actor: ctx.accounts.fee_authority.key(), required_approvals: c.required_approvals,
        require_clan_membership: c.require_clan_membership, certificate_fee_mode: mode, timestamp: now,
    });
    Ok(())
}

#[derive(Accounts)]
pub struct UpdatePause<'info> {
    pub admin: Signer<'info>,
    #[account(
        mut, seeds = [CONFIG_SEED], bump = protocol_config.bump,
        constraint = admin.key() == protocol_config.pause_authority || admin.key() == protocol_config.super_admin @ NaturreError::Unauthorized
    )]
    pub protocol_config: Account<'info, ProtocolConfig>,
}

pub fn handle_update_pause(ctx: Context<UpdatePause>, is_paused: bool) -> Result<()> {
    let c = &mut ctx.accounts.protocol_config;
    c.is_paused = is_paused;
    let now = Clock::get()?.unix_timestamp;
    c.updated_at = now;
    emit!(ProtocolPauseToggled { admin: ctx.accounts.admin.key(), is_paused, timestamp: now });
    Ok(())
}

#[derive(Accounts)]
pub struct InitializeCollection<'info> {
    #[account(mut)]
    pub super_admin: Signer<'info>,
    #[account(mut, seeds = [CONFIG_SEED], bump = protocol_config.bump, has_one = super_admin @ NaturreError::Unauthorized)]
    pub protocol_config: Account<'info, ProtocolConfig>,
    #[account(mut)]
    pub collection: Signer<'info>,
    /// CHECK: Metaplex Core program
    #[account(address = mpl_core::ID @ NaturreError::InvalidMplCoreProgram)]
    pub mpl_core_program: AccountInfo<'info>,
    pub system_program: Program<'info, System>,
}

fn init_collection(ctx: &Context<InitializeCollection>, name: &str, uri: &str) -> Result<()> {
    validate_ipfs_uri(uri)?;
    require!(!name.is_empty() && name.len() <= 32, NaturreError::InvalidMetadataUri);
    create_collection_cpi(
        &ctx.accounts.mpl_core_program,
        &ctx.accounts.collection.to_account_info(),
        &ctx.accounts.super_admin.to_account_info(),
        &ctx.accounts.protocol_config.to_account_info(),
        &ctx.accounts.system_program.to_account_info(),
        name.to_string(),
        uri.to_string(),
    )
}

pub fn handle_initialize_tree_collection(ctx: Context<InitializeCollection>, name: String, uri: String) -> Result<()> {
    require!(ctx.accounts.protocol_config.tree_collection.is_none(), NaturreError::CollectionAlreadyInitialized);
    init_collection(&ctx, &name, &uri)?;
    let now = Clock::get()?.unix_timestamp;
    let c = &mut ctx.accounts.protocol_config;
    c.tree_collection = Some(ctx.accounts.collection.key());
    c.updated_at = now;
    emit!(TreeCollectionInitialized { admin: ctx.accounts.super_admin.key(), collection: ctx.accounts.collection.key(), name, uri, timestamp: now });
    Ok(())
}

pub fn handle_initialize_milestone_collection(ctx: Context<InitializeCollection>, name: String, uri: String) -> Result<()> {
    require!(ctx.accounts.protocol_config.badge_collection.is_none(), NaturreError::CollectionAlreadyInitialized);
    init_collection(&ctx, &name, &uri)?;
    let now = Clock::get()?.unix_timestamp;
    let c = &mut ctx.accounts.protocol_config;
    c.badge_collection = Some(ctx.accounts.collection.key());
    c.updated_at = now;
    emit!(MilestoneCollectionInitialized { admin: ctx.accounts.super_admin.key(), collection: ctx.accounts.collection.key(), name, uri, timestamp: now });
    Ok(())
}
