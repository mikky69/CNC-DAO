pub const CONFIG_SEED: &[u8] = b"config";
pub const VALIDATOR_SEED: &[u8] = b"validator";
pub const TREE_SEED: &[u8] = b"tree";
pub const EVIDENCE_SEED: &[u8] = b"evidence";
pub const USER_STATS_SEED: &[u8] = b"user_stats";
pub const VOTE_SEED: &[u8] = b"vote";
pub const CERTIFICATE_SEED: &[u8] = b"certificate";
pub const CERT_STATUS_SEED: &[u8] = b"cert_status";

pub const MAX_METADATA_CID_LEN: usize = 100;
pub const MAX_URI_LEN: usize = 200;
pub const IPFS_PREFIX: &str = "ipfs://";

/// The certificate specification requires two Nature Hero approvals; this is a floor, not a default.
pub const MIN_REQUIRED_APPROVALS: u8 = 2;
pub const MAX_REQUIRED_APPROVALS: u8 = 5;

pub const MILESTONE_FIRST_ROOT: u32 = 1;
pub const MILESTONE_GROVE_BUILDER: u32 = 10;
pub const MILESTONE_FOREST_GUARDIAN: u32 = 50;
pub const MILESTONE_FLAG_FIRST_ROOT: u8 = 1 << 0;
pub const MILESTONE_FLAG_GROVE_BUILDER: u8 = 1 << 1;
pub const MILESTONE_FLAG_FOREST_GUARDIAN: u8 = 1 << 2;
