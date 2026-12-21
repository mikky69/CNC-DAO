use anchor_lang::prelude::*;

use crate::constants::*;
use crate::errors::ClanError;
use crate::events::*;
use crate::state::*;

pub fn validate_ipfs_uri(uri: &str) -> Result<()> {
    require!(
        uri.len() > IPFS_PREFIX.len() && uri.len() <= MAX_URI_LEN && uri.starts_with(IPFS_PREFIX)
            && !uri.chars().any(|c| c.is_whitespace() || c.is_control()),
        ClanError::InvalidMetadataUri
    );
    Ok(())
}

fn validate_text(s: &str, max: usize) -> Result<()> {
    require!(!s.trim().is_empty() && s.len() <= max && !s.chars().any(|c| c.is_control()), ClanError::InvalidCategoryText);
    Ok(())
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct InitCategoryParams {
    pub category_id: u16,
    pub name: String,
    pub symbol: String,
    pub guardian_title: String,
    pub max_supply: u32,
    pub collection_uri: String,
    pub enabled: bool,
}

#[derive(Accounts)]
#[instruction(p: InitCategoryParams)]
pub struct InitCategory<'info> {
    #[account(mut)]
    pub config_authority: Signer<'info>,
    #[account(mut, seeds = [CLAN_CONFIG_SEED], bump = config.bump, has_one = config_authority @ ClanError::Unauthorized)]
    pub config: Account<'info, ClanConfig>,
    #[account(
        init, payer = config_authority, space = 8 + ClanCategory::INIT_SPACE,
        seeds = [CATEGORY_SEED, &p.category_id.to_le_bytes()], bump
    )]
    pub category: Account<'info, ClanCategory>,
    pub system_program: Program<'info, System>,
}

pub fn init_category(ctx: Context<InitCategory>, p: InitCategoryParams) -> Result<()> {
    validate_text(&p.name, MAX_CATEGORY_NAME_LEN)?;
    validate_text(&p.symbol, MAX_SYMBOL_LEN)?;
    validate_text(&p.guardian_title, MAX_GUARDIAN_TITLE_LEN)?;
    validate_ipfs_uri(&p.collection_uri)?;
    require!(p.max_supply > 0 && p.max_supply <= 9_999, ClanError::InvalidSupply);
    let c = &mut ctx.accounts.config;
    let allocated = c.allocated_supply.checked_add(p.max_supply).ok_or(ClanError::MathOverflow)?;
    require!(allocated <= c.max_total_supply, ClanError::SupplyAllocationExceeded);
    c.allocated_supply = allocated;
    c.category_count = c.category_count.checked_add(1).ok_or(ClanError::MathOverflow)?;
    let now = Clock::get()?.unix_timestamp;
    c.updated_at = now;

    let cat = &mut ctx.accounts.category;
    cat.category_id = p.category_id;
    cat.name = p.name.clone();
    cat.symbol = p.symbol.clone();
    cat.guardian_title = p.guardian_title;
    cat.enabled = p.enabled;
    cat.max_supply = p.max_supply;
    cat.minted = 0;
    cat.collection_uri = p.collection_uri.clone();
    cat.created_at = now;
    cat.updated_at = now;
    cat.bump = ctx.bumps.category;
    emit!(CategoryInitialized {
        category_id: p.category_id, name: p.name, symbol: p.symbol, max_supply: p.max_supply,
        collection_uri: p.collection_uri, actor: ctx.accounts.config_authority.key(), timestamp: now,
    });
    Ok(())
}

#[derive(Accounts)]
pub struct UpdateCategory<'info> {
    pub config_authority: Signer<'info>,
    #[account(seeds = [CLAN_CONFIG_SEED], bump = config.bump, has_one = config_authority @ ClanError::Unauthorized)]
    pub config: Account<'info, ClanConfig>,
    #[account(mut, seeds = [CATEGORY_SEED, &category.category_id.to_le_bytes()], bump = category.bump)]
    pub category: Account<'info, ClanCategory>,
}

/// Only enable flag and collection URI are mutable. Supply cap, name and symbol are immutable.
pub fn update_category(ctx: Context<UpdateCategory>, enabled: bool, collection_uri: Option<String>) -> Result<()> {
    let cat = &mut ctx.accounts.category;
    if let Some(uri) = collection_uri {
        validate_ipfs_uri(&uri)?;
        cat.collection_uri = uri;
    }
    cat.enabled = enabled;
    let now = Clock::get()?.unix_timestamp;
    cat.updated_at = now;
    emit!(CategoryUpdated {
        category_id: cat.category_id, enabled, collection_uri: cat.collection_uri.clone(),
        actor: ctx.accounts.config_authority.key(), timestamp: now,
    });
    Ok(())
}
