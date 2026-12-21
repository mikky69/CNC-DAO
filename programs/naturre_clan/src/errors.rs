use anchor_lang::prelude::*;

#[error_code]
pub enum ClanError {
    #[msg("Signer is not the program upgrade authority.")]
    NotUpgradeAuthority,
    #[msg("Program data account does not belong to this program.")]
    InvalidProgramData,
    #[msg("Signer does not hold the required authority.")]
    Unauthorized,
    #[msg("No pending super admin transfer for this signer.")]
    NoPendingSuperAdmin,
    #[msg("Clan minting is paused.")]
    Paused,
    #[msg("Attestation signer is not the configured Naturre attestor.")]
    InvalidAttestor,
    #[msg("This category is disabled.")]
    CategoryDisabled,
    #[msg("This category has reached its mint limit.")]
    CategorySupplyExhausted,
    #[msg("The collection has reached its total mint limit.")]
    TotalSupplyExhausted,
    #[msg("Category supply allocation would exceed the total supply cap.")]
    SupplyAllocationExceeded,
    #[msg("Invalid supply value.")]
    InvalidSupply,
    #[msg("Invalid category name, symbol or title.")]
    InvalidCategoryText,
    #[msg("Metadata URI must be a non-empty ipfs:// URI within the length limit.")]
    InvalidMetadataUri,
    #[msg("Account identity hash must not be zero.")]
    InvalidAccountHash,
    #[msg("Membership is not in a state that allows this transition.")]
    InvalidStatusTransition,
    #[msg("Fee configuration is invalid.")]
    InvalidFeeConfig,
    #[msg("A SOL/USD price update account is required while the fee is enabled.")]
    PriceAccountRequired,
    #[msg("The treasury account is missing or does not match the configured treasury.")]
    InvalidTreasury,
    #[msg("Price account is not a valid Pyth PriceUpdateV2 account.")]
    InvalidPriceAccount,
    #[msg("Price update is not fully verified.")]
    PriceNotFullyVerified,
    #[msg("Price feed does not match the approved SOL/USD feed.")]
    PriceFeedMismatch,
    #[msg("The SOL/USD price quote is stale.")]
    StalePrice,
    #[msg("The SOL/USD price is invalid.")]
    InvalidPrice,
    #[msg("The SOL/USD price confidence interval is too wide.")]
    PriceConfidenceTooWide,
    #[msg("Computed fee is outside the approved bounds.")]
    FeeOutOfBounds,
    #[msg("Arithmetic overflow.")]
    MathOverflow,
}
