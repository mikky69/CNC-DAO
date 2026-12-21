use anchor_lang::prelude::*;
use mpl_core::instructions::{BurnV1CpiBuilder, CreateCollectionV1CpiBuilder, CreateV1CpiBuilder};
use mpl_core::types::{
    Attribute, Attributes, DataState, PermanentBurnDelegate, PermanentFreezeDelegate, Plugin,
    PluginAuthority, PluginAuthorityPair,
};

/// Soulbound Nature Hero credential: frozen + burnable only by the protocol config PDA,
/// update authority = protocol config PDA (survives admin key rotation).
#[allow(clippy::too_many_arguments)]
pub fn issue_nature_hero_badge<'a>(
    mpl_core_program: &AccountInfo<'a>,
    asset: &AccountInfo<'a>,
    payer: &AccountInfo<'a>,
    owner: &AccountInfo<'a>,
    config_pda: &AccountInfo<'a>,
    system_program: &AccountInfo<'a>,
    badge_name: String,
    badge_uri: String,
) -> Result<()> {
    let plugins = vec![
        PluginAuthorityPair {
            plugin: Plugin::PermanentFreezeDelegate(PermanentFreezeDelegate { frozen: true }),
            authority: Some(PluginAuthority::Address { address: config_pda.key() }),
        },
        PluginAuthorityPair {
            plugin: Plugin::PermanentBurnDelegate(PermanentBurnDelegate {}),
            authority: Some(PluginAuthority::Address { address: config_pda.key() }),
        },
    ];
    CreateV1CpiBuilder::new(mpl_core_program)
        .asset(asset)
        .payer(payer)
        .owner(Some(owner))
        .update_authority(Some(config_pda))
        .system_program(system_program)
        .data_state(DataState::AccountState)
        .name(badge_name)
        .uri(badge_uri)
        .plugins(plugins)
        .invoke()?;
    Ok(())
}

pub fn burn_badge_signed<'a>(
    mpl_core_program: &AccountInfo<'a>,
    asset: &AccountInfo<'a>,
    payer: &AccountInfo<'a>,
    config_pda: &AccountInfo<'a>,
    system_program: &AccountInfo<'a>,
    signer_seeds: &[&[&[u8]]],
) -> Result<()> {
    BurnV1CpiBuilder::new(mpl_core_program)
        .asset(asset)
        .payer(payer)
        .authority(Some(config_pda))
        .system_program(Some(system_program))
        .invoke_signed(signer_seeds)?;
    Ok(())
}

pub fn create_collection_cpi<'a>(
    mpl_core_program: &AccountInfo<'a>,
    collection: &AccountInfo<'a>,
    payer: &AccountInfo<'a>,
    update_authority: &AccountInfo<'a>,
    system_program: &AccountInfo<'a>,
    name: String,
    uri: String,
) -> Result<()> {
    CreateCollectionV1CpiBuilder::new(mpl_core_program)
        .collection(collection)
        .payer(payer)
        .update_authority(Some(update_authority))
        .system_program(system_program)
        .name(name)
        .uri(uri)
        .invoke()?;
    Ok(())
}

#[allow(clippy::too_many_arguments)]
pub fn mint_into_collection_cpi<'a>(
    mpl_core_program: &AccountInfo<'a>,
    asset: &AccountInfo<'a>,
    collection: &AccountInfo<'a>,
    collection_authority: &AccountInfo<'a>,
    payer: &AccountInfo<'a>,
    owner: &AccountInfo<'a>,
    system_program: &AccountInfo<'a>,
    name: String,
    uri: String,
    attributes: Vec<(String, String)>,
    signer_seeds: &[&[&[u8]]],
) -> Result<()> {
    let mut b = CreateV1CpiBuilder::new(mpl_core_program);
    b.asset(asset)
        .collection(Some(collection))
        .authority(Some(collection_authority))
        .payer(payer)
        .owner(Some(owner))
        .system_program(system_program)
        .data_state(DataState::AccountState)
        .name(name)
        .uri(uri);
    if !attributes.is_empty() {
        b.plugins(vec![PluginAuthorityPair {
            plugin: Plugin::Attributes(Attributes {
                attribute_list: attributes.into_iter().map(|(key, value)| Attribute { key, value }).collect(),
            }),
            authority: None, // defaults to update authority (collection -> protocol config PDA)
        }]);
    }
    b.invoke_signed(signer_seeds)?;
    Ok(())
}
