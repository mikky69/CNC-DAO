use anchor_lang::prelude::*;

#[error_code]
pub enum NaturreError {
    #[msg("Unauthorized: signer does not hold the required authority.")]
    Unauthorized,
    #[msg("Signer is not the program upgrade authority.")]
    NotUpgradeAuthority,
    #[msg("No pending super admin transfer for this signer.")]
    NoPendingSuperAdmin,
    #[msg("Protocol is currently paused by emergency circuit breaker.")]
    ProtocolPaused,
    #[msg("Attestation signer is not the configured Naturre attestor.")]
    InvalidAttestor,
    #[msg("Validator is not active or has been revoked.")]
    ValidatorNotActive,
    #[msg("Validator is already active.")]
    ValidatorAlreadyActive,
    #[msg("Conflict of interest: a planter cannot review their own tree.")]
    SelfValidationNotAllowed,
    #[msg("Tree record is not in Pending status and cannot be reviewed.")]
    TreeNotPending,
    #[msg("Invalid metadata CID or URI.")]
    InvalidMetadataUri,
    #[msg("Required approvals must be between 2 and 5.")]
    InvalidRequiredApprovals,
    #[msg("A certificate already exists for this tree.")]
    CertificateAlreadyIssued,
    #[msg("Tree record has not reached Verified status.")]
    TreeNotVerified,
    #[msg("Account identity does not match the tree's registering account.")]
    AccountMismatch,
    #[msg("Identity hash must not be zero.")]
    InvalidAccountHash,
    #[msg("An active Clan Identity membership is required.")]
    ClanMembershipRequired,
    #[msg("Clan Identity membership recognition is revoked.")]
    ClanMembershipRevoked,
    #[msg("Approval records are invalid, duplicated, or not approvals of this tree.")]
    InvalidApprovals,
    #[msg("An approving Nature Hero is no longer active.")]
    ApproverRevoked,
    #[msg("Milestone threshold has not been reached for this tier.")]
    MilestoneNotReached,
    #[msg("Milestone badge has already been claimed for this tier.")]
    MilestoneAlreadyClaimed,
    #[msg("Collection has already been initialized.")]
    CollectionAlreadyInitialized,
    #[msg("Collection has not been initialized yet.")]
    CollectionNotInitialized,
    #[msg("Invalid collection account.")]
    InvalidCollection,
    #[msg("Invalid milestone tier.")]
    InvalidMilestoneTier,
    #[msg("Invalid Metaplex Core program account.")]
    InvalidMplCoreProgram,
    #[msg("Invalid certificate status transition.")]
    InvalidStatusTransition,
    #[msg("A valid replacement tree that references this tree is required.")]
    InvalidReplacement,
    #[msg("The original tree has already been replaced.")]
    AlreadyReplaced,
    #[msg("Validator credential badge account must be supplied for revocation.")]
    BadgeAccountRequired,
    #[msg("This fee policy has not been approved and cannot be enabled.")]
    FeePolicyNotApproved,
    #[msg("Arithmetic overflow.")]
    MathOverflow,
}
