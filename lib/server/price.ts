import "./guard"
import { Connection, PublicKey } from "@solana/web3.js"
import { HttpError } from "./context"

/**
 * SOL/USD from Pyth's sponsored price account on Solana Mainnet: a free,
 * read-only account read. Every network uses the Mainnet account because the
 * Devnet copy is updated too rarely. https://docs.pyth.network/price-feeds
 */
const PRICE_ACCOUNT = new PublicKey("7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE")
const PYTH_RECEIVER = "rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ"
const SOL_USD_FEED = "ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d"
const PRICE_UPDATE_V2 = "22f123639d7ef4cd"
const FULLY_VERIFIED = 1
const MAX_AGE_SECONDS = 120
const MAX_UNCERTAINTY = 0.01

export type SolPrice = { usd: number; publishedAt: string }

/** Decodes and validates the price account. Throws on anything but a fresh, precise, fully verified SOL/USD price. */
export function parseSolPrice(owner: string, data: Uint8Array, nowSeconds: number): SolPrice {
  const b = Buffer.from(data)
  if (owner !== PYTH_RECEIVER || b.length < 101 || b.subarray(0, 8).toString("hex") !== PRICE_UPDATE_V2) throw new Error("not a Pyth price account")
  if (b[40] !== FULLY_VERIFIED) throw new Error("price is not fully verified")
  if (b.subarray(41, 73).toString("hex") !== SOL_USD_FEED) throw new Error("not the SOL/USD feed")
  const scale = 10 ** b.readInt32LE(89)
  const usd = Number(b.readBigInt64LE(73)) * scale
  const uncertainty = Number(b.readBigUInt64LE(81)) * scale
  const published = Number(b.readBigInt64LE(93))
  if (!(usd > 0) || uncertainty / usd > MAX_UNCERTAINTY) throw new Error("price is too uncertain")
  if (Math.abs(nowSeconds - published) > MAX_AGE_SECONDS) throw new Error(`price is ${nowSeconds - published} s old`)
  return { usd, publishedAt: new Date(published * 1000).toISOString() }
}

export async function solPrice(rpcUrl: string): Promise<SolPrice> {
  const connection = new Connection(rpcUrl, "confirmed")
  for (let attempt = 1; ; attempt++) {
    try {
      const info = await connection.getAccountInfo(PRICE_ACCOUNT)
      if (!info) throw new Error("price account not found")
      return parseSolPrice(info.owner.toBase58(), info.data, Math.floor(Date.now() / 1000))
    } catch (e) {
      console.error("[price]", (e as Error).message)
      if (attempt === 3) throw new HttpError(503, "The SOL/USD price quote is temporarily unavailable. Please try again shortly.")
      await new Promise((r) => setTimeout(r, 1000))
    }
  }
}

/** Rounded up, so the fee is never below the stated dollar amount. */
export const usdToLamports = (usd: number, price: SolPrice) => Math.ceil((usd / price.usd) * 1_000_000_000)
