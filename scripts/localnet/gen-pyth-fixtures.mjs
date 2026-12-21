#!/usr/bin/env node
// Generates Pyth PriceUpdateV2 fixture accounts for the local test validator.
// These are TEST FIXTURES ONLY (owner = Pyth receiver program id, synthetic SOL/USD price).
// Regenerated on every `npm run test:anchor` so the "fresh" price is fresh.
import { Keypair, PublicKey } from "@solana/web3.js";
import { createHash } from "node:crypto";
import { writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const outDir = path.join(root, "tests/fixtures/accounts");
mkdirSync(outDir, { recursive: true });

const RECEIVER = new PublicKey("rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ");
export const SOL_USD_FEED_ID = "ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d";
const DISC = createHash("sha256").update("account:PriceUpdateV2").digest().subarray(0, 8);

const addr = (label) => Keypair.fromSeed(createHash("sha256").update(`naturre-test-${label}`).digest()).publicKey;

function priceUpdate({ full = true, price, conf, expo, publishTime, feedHex = SOL_USD_FEED_ID }) {
  const b = Buffer.alloc(134);
  let o = 0;
  DISC.copy(b, o); o += 8;
  o += 32; // write_authority
  if (full) { b.writeUInt8(1, o); o += 1; } else { b.writeUInt8(0, o); b.writeUInt8(3, o + 1); o += 2; }
  Buffer.from(feedHex, "hex").copy(b, o); o += 32;
  b.writeBigInt64LE(BigInt(price), o); o += 8;
  b.writeBigUInt64LE(BigInt(conf), o); o += 8;
  b.writeInt32LE(expo, o); o += 4;
  b.writeBigInt64LE(BigInt(publishTime), o); o += 8;
  b.writeBigInt64LE(BigInt(publishTime), o); o += 8; // prev_publish_time
  b.writeBigInt64LE(BigInt(price), o); o += 8; // ema_price
  b.writeBigUInt64LE(BigInt(conf), o); o += 8; // ema_conf
  b.writeBigUInt64LE(1n, o); // posted_slot
  return b;
}

const now = Math.floor(Date.now() / 1000);
const fixtures = {
  "pyth-fresh": priceUpdate({ price: 150_00000000n, conf: 5000000n, expo: -8, publishTime: now }),
  "pyth-stale": priceUpdate({ price: 150_00000000n, conf: 5000000n, expo: -8, publishTime: now - 7200 }),
  "pyth-partial": priceUpdate({ full: false, price: 150_00000000n, conf: 5000000n, expo: -8, publishTime: now }),
  "pyth-wide-conf": priceUpdate({ price: 150_00000000n, conf: 50_00000000n, expo: -8, publishTime: now }),
};
const manifest = {};
for (const [label, data] of Object.entries(fixtures)) {
  const pubkey = addr(label).toBase58();
  manifest[label] = pubkey;
  writeFileSync(path.join(outDir, `${label}.json`), JSON.stringify({
    pubkey,
    account: { lamports: 1_000_000_000, data: [data.toString("base64"), "base64"], owner: RECEIVER.toBase58(), executable: false, rentEpoch: 0, space: data.length },
  }, null, 2));
}
writeFileSync(path.join(outDir, "manifest.json"), JSON.stringify({ feedId: SOL_USD_FEED_ID, generatedAt: now, accounts: manifest }, null, 2));
console.log("Pyth fixtures written:", manifest);
