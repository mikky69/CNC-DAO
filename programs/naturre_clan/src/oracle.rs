//! Minimal, dependency-free reader for Pyth Solana Receiver `PriceUpdateV2` accounts
//! plus the USD -> lamports fee computation.
use anchor_lang::prelude::*;

use crate::constants::*;
use crate::errors::ClanError;
use crate::state::FeeConfig;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct PriceData {
    pub feed_id: [u8; 32],
    pub price: i64,
    pub conf: u64,
    pub exponent: i32,
    pub publish_time: i64,
}

fn read<const N: usize>(data: &[u8], off: &mut usize) -> Result<[u8; N]> {
    let end = off.checked_add(N).ok_or(ClanError::InvalidPriceAccount)?;
    let slice = data.get(*off..end).ok_or(ClanError::InvalidPriceAccount)?;
    *off = end;
    let mut out = [0u8; N];
    out.copy_from_slice(slice);
    Ok(out)
}

/// Parse raw PriceUpdateV2 bytes. Only `VerificationLevel::Full` is accepted.
pub fn parse_price_update(data: &[u8]) -> Result<PriceData> {
    let mut off = 0usize;
    let disc: [u8; 8] = read(data, &mut off)?;
    require!(disc == PRICE_UPDATE_V2_DISCRIMINATOR, ClanError::InvalidPriceAccount);
    let _write_authority: [u8; 32] = read(data, &mut off)?;
    let level: [u8; 1] = read(data, &mut off)?;
    match level[0] {
        0 => return err!(ClanError::PriceNotFullyVerified), // Partial { num_signatures }
        1 => {}                                              // Full
        _ => return err!(ClanError::InvalidPriceAccount),
    }
    let feed_id: [u8; 32] = read(data, &mut off)?;
    let price = i64::from_le_bytes(read(data, &mut off)?);
    let conf = u64::from_le_bytes(read(data, &mut off)?);
    let exponent = i32::from_le_bytes(read(data, &mut off)?);
    let publish_time = i64::from_le_bytes(read(data, &mut off)?);
    Ok(PriceData { feed_id, price, conf, exponent, publish_time })
}

pub fn read_price_account(acc: &AccountInfo) -> Result<PriceData> {
    require_keys_eq!(*acc.owner, PYTH_RECEIVER_PROGRAM_ID, ClanError::InvalidPriceAccount);
    let data = acc.try_borrow_data()?;
    parse_price_update(&data)
}

/// lamports = ceil(usd_micros * 10^3 * 10^(-exponent) / price)
pub fn compute_fee_lamports(fee: &FeeConfig, p: &PriceData, now: i64) -> Result<u64> {
    require!(p.feed_id == fee.price_feed_id, ClanError::PriceFeedMismatch);
    require!(p.price > 0, ClanError::InvalidPrice);
    require!(p.exponent <= 0 && p.exponent >= -18, ClanError::InvalidPrice);
    require!(
        p.publish_time <= now.saturating_add(MAX_FUTURE_PUBLISH_SKEW_SECS),
        ClanError::InvalidPrice
    );
    let age = now.saturating_sub(p.publish_time);
    require!(age <= fee.max_price_age_secs as i64, ClanError::StalePrice);

    let price = p.price as u128;
    let conf_limit = price
        .checked_mul(fee.max_conf_bps as u128)
        .ok_or(ClanError::MathOverflow)?;
    require!(
        (p.conf as u128).checked_mul(10_000).ok_or(ClanError::MathOverflow)? <= conf_limit,
        ClanError::PriceConfidenceTooWide
    );

    let scale = 10u128
        .checked_pow((-p.exponent) as u32)
        .ok_or(ClanError::MathOverflow)?;
    let numerator = (fee.usd_micros as u128)
        .checked_mul(1_000)
        .and_then(|v| v.checked_mul(scale))
        .ok_or(ClanError::MathOverflow)?;
    let lamports = numerator
        .checked_add(price - 1)
        .ok_or(ClanError::MathOverflow)?
        / price;
    let lamports: u64 = lamports.try_into().map_err(|_| ClanError::MathOverflow)?;
    require!(
        lamports >= fee.min_lamports && lamports <= fee.max_lamports,
        ClanError::FeeOutOfBounds
    );
    Ok(lamports)
}

pub fn validate_fee_config(fee: &FeeConfig) -> Result<()> {
    use crate::state::FeeMode;
    match fee.mode {
        FeeMode::Disabled => Ok(()),
        FeeMode::PythSolUsd => {
            require!(fee.usd_micros > 0 && fee.usd_micros <= MAX_FEE_USD_MICROS, ClanError::InvalidFeeConfig);
            require!(fee.price_feed_id != [0u8; 32], ClanError::InvalidFeeConfig);
            require!(
                fee.max_price_age_secs > 0 && fee.max_price_age_secs <= MAX_PRICE_AGE_LIMIT_SECS,
                ClanError::InvalidFeeConfig
            );
            require!(fee.max_conf_bps > 0 && fee.max_conf_bps <= MAX_CONF_BPS_LIMIT, ClanError::InvalidFeeConfig);
            require!(fee.max_lamports > 0 && fee.min_lamports <= fee.max_lamports, ClanError::InvalidFeeConfig);
            require!(fee.treasury != Pubkey::default(), ClanError::InvalidFeeConfig);
            Ok(())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::state::FeeMode;

    fn fee() -> FeeConfig {
        FeeConfig {
            mode: FeeMode::PythSolUsd,
            usd_micros: 1_000_000,
            price_feed_id: [7u8; 32],
            max_price_age_secs: 60,
            max_conf_bps: 200,
            min_lamports: 1,
            max_lamports: 1_000_000_000,
            treasury: Pubkey::new_unique(),
        }
    }
    fn price(p: i64, conf: u64, t: i64) -> PriceData {
        PriceData { feed_id: [7u8; 32], price: p, conf, exponent: -8, publish_time: t }
    }

    #[test]
    fn one_usd_at_150_usd_per_sol() {
        // $1 / $150 = 0.006666.. SOL = 6_666_667 lamports (rounded up)
        let l = compute_fee_lamports(&fee(), &price(150_00000000, 10_000_000, 1000), 1010).unwrap();
        assert_eq!(l, 6_666_667);
    }
    #[test]
    fn exact_division_has_no_rounding() {
        let l = compute_fee_lamports(&fee(), &price(100_00000000, 0, 1000), 1000).unwrap();
        assert_eq!(l, 10_000_000);
    }
    #[test]
    fn stale_rejected() {
        assert!(compute_fee_lamports(&fee(), &price(150_00000000, 0, 1000), 1061).is_err());
    }
    #[test]
    fn future_rejected() {
        assert!(compute_fee_lamports(&fee(), &price(150_00000000, 0, 2000), 1000).is_err());
    }
    #[test]
    fn wide_conf_rejected() {
        // 3% conf > 2% limit
        assert!(compute_fee_lamports(&fee(), &price(100_00000000, 3_00000000, 1000), 1000).is_err());
    }
    #[test]
    fn wrong_feed_rejected() {
        let mut p = price(100_00000000, 0, 1000);
        p.feed_id = [1u8; 32];
        assert!(compute_fee_lamports(&fee(), &p, 1000).is_err());
    }
    #[test]
    fn non_positive_price_rejected() {
        assert!(compute_fee_lamports(&fee(), &price(0, 0, 1000), 1000).is_err());
        assert!(compute_fee_lamports(&fee(), &price(-5, 0, 1000), 1000).is_err());
    }
    #[test]
    fn bounds_enforced() {
        let mut f = fee();
        f.max_lamports = 1_000_000;
        assert!(compute_fee_lamports(&f, &price(100_00000000, 0, 1000), 1000).is_err());
    }
    #[test]
    fn parse_roundtrip_and_partial_rejected() {
        let mut d = PRICE_UPDATE_V2_DISCRIMINATOR.to_vec();
        d.extend([0u8; 32]);
        d.push(1);
        d.extend([7u8; 32]);
        d.extend(123i64.to_le_bytes());
        d.extend(4u64.to_le_bytes());
        d.extend((-8i32).to_le_bytes());
        d.extend(99i64.to_le_bytes());
        let p = parse_price_update(&d).unwrap();
        assert_eq!((p.price, p.conf, p.exponent, p.publish_time), (123, 4, -8, 99));
        let mut partial = d.clone();
        partial[40] = 0;
        assert!(parse_price_update(&partial).is_err());
        let mut bad = d.clone();
        bad[0] ^= 1;
        assert!(parse_price_update(&bad).is_err());
    }
}
