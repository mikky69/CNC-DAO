use anchor_lang::prelude::*;
use anchor_lang::system_program;
use anchor_spl::associated_token::{self, AssociatedToken};
use anchor_spl::token_2022::spl_token_2022::{
    self, extension::ExtensionType, instruction::AuthorityType, state::Mint as SplMint,
};
use anchor_spl::token_2022::{self, Token2022};
use anchor_spl::token_2022_extensions::spl_pod::optional_keys::OptionalNonZeroPubkey;
use anchor_spl::token_2022_extensions::spl_token_metadata_interface::state::{Field, TokenMetadata};
use anchor_spl::token_2022_extensions::{
    metadata_pointer_initialize, non_transferable_mint_initialize, token_metadata_initialize,
    token_metadata_update_field, MetadataPointerInitialize, NonTransferableMintInitialize,
    TokenMetadataInitialize, TokenMetadataUpdateField,
};

use crate::constants::*;
use crate::errors::ClanError;
use crate::events::*;
use crate::instructions::category::validate_ipfs_uri;
use crate::oracle::{compute_fee_lamports, read_price_account};
use crate::state::*;

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct MintBadgeArgs {
    /// HMAC-derived, fixed-length Naturre account identity (no PII on-chain).
    pub account_hash: [u8; 32],
    pub category_id: u16,
    /// ipfs:// metadata URI produced by the Naturre generation pipeline (attestor-approved).
    pub metadata_uri: String,
}

#[derive(Accounts)]
#[instruction(args: MintBadgeArgs)]
pub struct MintClanBadge<'info> {
    /// Wallet that receives the badge and pays rent/fee. Must be the wallet the attestor verified.
    #[account(mut)]
    pub wallet: Signer<'info>,
    /// Naturre attestor co-signature = proof of registered account + verified wallet link.
    pub attestor: Signer<'info>,
    #[account(mut, seeds = [CLAN_CONFIG_SEED], bump = config.bump, has_one = attestor @ ClanError::InvalidAttestor)]
    pub config: Box<Account<'info, ClanConfig>>,
    #[account(mut, seeds = [CATEGORY_SEED, &args.category_id.to_le_bytes()], bump = category.bump)]
    pub category: Box<Account<'info, ClanCategory>>,
    /// Permanent entitlement record. `init` fails if the account already claimed this category,
    /// regardless of wallet, token possession, burn or revocation.
    #[account(
        init, payer = wallet, space = 8 + Membership::INIT_SPACE,
        seeds = [MEMBERSHIP_SEED, args.account_hash.as_ref(), &args.category_id.to_le_bytes()], bump
    )]
    pub membership: Box<Account<'info, Membership>>,
    /// CHECK: Created and initialized in the handler as a Token-2022 mint (PDA, unique per membership).
    #[account(mut, seeds = [BADGE_MINT_SEED, membership.key().as_ref()], bump)]
    pub badge_mint: UncheckedAccount<'info>,
    /// CHECK: Associated token account (Token-2022) of `wallet` for `badge_mint`; created via the ATA program,
    /// which validates the derivation.
    #[account(mut)]
    pub badge_token_account: UncheckedAccount<'info>,
    /// CHECK: Pyth PriceUpdateV2 account; owner/discriminator/feed validated in `oracle` when the fee is enabled.
    pub price_update: Option<UncheckedAccount<'info>>,
    /// CHECK: Must equal `config.fee.treasury` when the fee is enabled.
    #[account(mut)]
    pub treasury: Option<UncheckedAccount<'info>>,
    pub token_program: Program<'info, Token2022>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

pub fn mint_clan_badge(ctx: Context<MintClanBadge>, args: MintBadgeArgs) -> Result<()> {
    let clock = Clock::get()?;
    let config = &ctx.accounts.config;
    require!(!config.is_paused, ClanError::Paused);
    require!(args.account_hash != [0u8; 32], ClanError::InvalidAccountHash);
    validate_ipfs_uri(&args.metadata_uri)?;

    let category = &ctx.accounts.category;
    require!(category.enabled, ClanError::CategoryDisabled);
    require!(category.minted < category.max_supply, ClanError::CategorySupplyExhausted);
    require!(config.total_minted < config.max_total_supply, ClanError::TotalSupplyExhausted);

    // ── Fee (atomic with the mint: any later failure reverts the transfer) ──
    let mut fee_paid = 0u64;
    if config.fee.mode != FeeMode::Disabled {
        let price_acc = ctx.accounts.price_update.as_ref().ok_or(ClanError::PriceAccountRequired)?;
        let treasury = ctx.accounts.treasury.as_ref().ok_or(ClanError::InvalidTreasury)?;
        require_keys_eq!(treasury.key(), config.fee.treasury, ClanError::InvalidTreasury);
        let price = read_price_account(&price_acc.to_account_info())?;
        let lamports = compute_fee_lamports(&config.fee, &price, clock.unix_timestamp)?;
        system_program::transfer(
            CpiContext::new(
                ctx.accounts.system_program.to_account_info(),
                system_program::Transfer { from: ctx.accounts.wallet.to_account_info(), to: treasury.to_account_info() },
            ),
            lamports,
        )?;
        fee_paid = lamports;
        emit!(FeeCharged {
            membership: ctx.accounts.membership.key(), payer: ctx.accounts.wallet.key(), treasury: treasury.key(),
            lamports, usd_micros: config.fee.usd_micros, price: price.price, exponent: price.exponent,
            publish_time: price.publish_time, timestamp: clock.unix_timestamp,
        });
    }

    let serial = category.minted.checked_add(1).ok_or(ClanError::MathOverflow)?;
    let name = format!("{} #{:04}", category.name, serial);
    let symbol = category.symbol.clone();
    let category_name = category.name.clone();
    let config_key = config.key();
    let config_bump = config.bump;
    let mint_key = ctx.accounts.badge_mint.key();
    let membership_key = ctx.accounts.membership.key();

    let additional: Vec<(String, String)> = vec![
        ("badge_type".into(), "Clan Identity".into()),
        ("category_id".into(), args.category_id.to_string()),
        ("character".into(), category_name),
        ("transferability".into(), "Non-transferable".into()),
    ];

    // ── Create the Token-2022 mint with NonTransferable + MetadataPointer ──
    let base_len = ExtensionType::try_calculate_account_len::<SplMint>(&[
        ExtensionType::NonTransferable,
        ExtensionType::MetadataPointer,
    ])?;
    let meta = TokenMetadata {
        update_authority: OptionalNonZeroPubkey::try_from(Some(config_key))?,
        mint: mint_key,
        name: name.clone(),
        symbol: symbol.clone(),
        uri: args.metadata_uri.clone(),
        additional_metadata: additional.clone(),
    };
    let meta_len = meta.tlv_size_of()?;
    let lamports = Rent::get()?.minimum_balance(base_len + meta_len);

    let mint_bump = ctx.bumps.badge_mint;
    let mint_seeds: &[&[u8]] = &[BADGE_MINT_SEED, membership_key.as_ref(), &[mint_bump]];
    system_program::create_account(
        CpiContext::new_with_signer(
            ctx.accounts.system_program.to_account_info(),
            system_program::CreateAccount { from: ctx.accounts.wallet.to_account_info(), to: ctx.accounts.badge_mint.to_account_info() },
            &[mint_seeds],
        ),
        lamports,
        base_len as u64,
        &spl_token_2022::ID,
    )?;

    let tp = ctx.accounts.token_program.to_account_info();
    let mint_ai = ctx.accounts.badge_mint.to_account_info();
    let config_ai = ctx.accounts.config.to_account_info();
    let cfg_seeds: &[&[u8]] = &[CLAN_CONFIG_SEED, &[config_bump]];
    let signer: &[&[&[u8]]] = &[cfg_seeds];

    non_transferable_mint_initialize(CpiContext::new(
        tp.clone(),
        NonTransferableMintInitialize { token_program_id: tp.clone(), mint: mint_ai.clone() },
    ))?;
    metadata_pointer_initialize(
        CpiContext::new(tp.clone(), MetadataPointerInitialize { token_program_id: tp.clone(), mint: mint_ai.clone() }),
        Some(config_key),
        Some(mint_key),
    )?;
    // Freeze authority: none. Non-transferability comes from the NonTransferable extension.
    token_2022::initialize_mint2(
        CpiContext::new(tp.clone(), token_2022::InitializeMint2 { mint: mint_ai.clone() }),
        0,
        &config_key,
        None,
    )?;
    token_metadata_initialize(
        CpiContext::new_with_signer(
            tp.clone(),
            TokenMetadataInitialize {
                token_program_id: tp.clone(),
                metadata: mint_ai.clone(),
                update_authority: config_ai.clone(),
                mint_authority: config_ai.clone(),
                mint: mint_ai.clone(),
            },
            signer,
        ),
        name,
        symbol,
        args.metadata_uri.clone(),
    )?;
    for (k, v) in additional {
        token_metadata_update_field(
            CpiContext::new_with_signer(
                tp.clone(),
                TokenMetadataUpdateField { token_program_id: tp.clone(), metadata: mint_ai.clone(), update_authority: config_ai.clone() },
                signer,
            ),
            Field::Key(k),
            v,
        )?;
    }

    // ── Holder token account + mint exactly one, then remove mint authority ──
    associated_token::create(CpiContext::new(
        ctx.accounts.associated_token_program.to_account_info(),
        associated_token::Create {
            payer: ctx.accounts.wallet.to_account_info(),
            associated_token: ctx.accounts.badge_token_account.to_account_info(),
            authority: ctx.accounts.wallet.to_account_info(),
            mint: mint_ai.clone(),
            system_program: ctx.accounts.system_program.to_account_info(),
            token_program: tp.clone(),
        },
    ))?;
    token_2022::mint_to(
        CpiContext::new_with_signer(
            tp.clone(),
            token_2022::MintTo { mint: mint_ai.clone(), to: ctx.accounts.badge_token_account.to_account_info(), authority: config_ai.clone() },
            signer,
        ),
        1,
    )?;
    token_2022::set_authority(
        CpiContext::new_with_signer(
            tp.clone(),
            token_2022::SetAuthority { current_authority: config_ai.clone(), account_or_mint: mint_ai.clone() },
            signer,
        ),
        AuthorityType::MintTokens,
        None,
    )?;

    // ── Counters + permanent membership record ──
    let cat = &mut ctx.accounts.category;
    cat.minted = serial;
    let config = &mut ctx.accounts.config;
    config.total_minted = config.total_minted.checked_add(1).ok_or(ClanError::MathOverflow)?;

    let m = &mut ctx.accounts.membership;
    m.account_hash = args.account_hash;
    m.category_id = args.category_id;
    m.serial = serial;
    m.wallet = ctx.accounts.wallet.key();
    m.mint = mint_key;
    m.metadata_uri = args.metadata_uri.clone();
    m.minted_at = clock.unix_timestamp;
    m.minted_slot = clock.slot;
    m.fee_paid_lamports = fee_paid;
    m.status = MembershipStatus::Active;
    m.status_seq = 0;
    m.last_status_change_at = clock.unix_timestamp;
    m.last_actor = ctx.accounts.attestor.key();
    m.bump = ctx.bumps.membership;

    emit!(MembershipRegistered {
        membership: membership_key, account_hash: args.account_hash, category_id: args.category_id,
        serial, wallet: m.wallet, timestamp: clock.unix_timestamp,
    });
    emit!(BadgeMinted {
        membership: membership_key, mint: mint_key, token_account: ctx.accounts.badge_token_account.key(),
        wallet: m.wallet, category_id: args.category_id, serial, metadata_uri: args.metadata_uri,
        category_minted: cat.minted, total_minted: config.total_minted, slot: clock.slot, timestamp: clock.unix_timestamp,
    });
    Ok(())
}
