/**
 * Single source of truth for PDA derivation (frontend, server, indexer, tests).
 * Seeds mirror programs/naturre/src/constants.rs and programs/naturre_clan/src/constants.rs.
 */
import { PublicKey } from "@solana/web3.js"

const enc = (s: string) => Buffer.from(s)
const u16le = (n: number) => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b }
const u32le = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b }
const pda = (seeds: (Buffer | Uint8Array)[], programId: PublicKey) =>
  PublicKey.findProgramAddressSync(seeds as Buffer[], programId)[0]

export const BPF_LOADER_UPGRADEABLE = new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111")
export const programDataPda = (programId: PublicKey) => pda([programId.toBuffer()], BPF_LOADER_UPGRADEABLE)

// ── naturre_clan ──
export const clanConfigPda = (p: PublicKey) => pda([enc("clan_config")], p)
export const clanCategoryPda = (p: PublicKey, categoryId: number) => pda([enc("category"), u16le(categoryId)], p)
export const membershipPda = (p: PublicKey, accountHash: Uint8Array, categoryId: number) =>
  pda([enc("membership"), Buffer.from(accountHash), u16le(categoryId)], p)
export const badgeMintPda = (p: PublicKey, membership: PublicKey) => pda([enc("badge_mint"), membership.toBuffer()], p)
export const membershipStatusPda = (p: PublicKey, membership: PublicKey, seq: number) =>
  pda([enc("membership_status"), membership.toBuffer(), u32le(seq)], p)

// ── naturre (certificates) ──
export const protocolConfigPda = (p: PublicKey) => pda([enc("config")], p)
export const validatorPda = (p: PublicKey, validator: PublicKey) => pda([enc("validator"), validator.toBuffer()], p)
export const treePda = (p: PublicKey, treeId: Uint8Array) => pda([enc("tree"), Buffer.from(treeId)], p)
export const evidencePda = (p: PublicKey, evidenceHash: Uint8Array) => pda([enc("evidence"), Buffer.from(evidenceHash)], p)
export const userStatsPda = (p: PublicKey, wallet: PublicKey) => pda([enc("user_stats"), wallet.toBuffer()], p)
export const votePda = (p: PublicKey, tree: PublicKey, validator: PublicKey) =>
  pda([enc("vote"), tree.toBuffer(), validator.toBuffer()], p)
export const certificatePda = (p: PublicKey, tree: PublicKey) => pda([enc("certificate"), tree.toBuffer()], p)
export const certStatusPda = (p: PublicKey, certificate: PublicKey, seq: number) =>
  pda([enc("cert_status"), certificate.toBuffer(), u32le(seq)], p)

export const toHex = (b: Uint8Array) => Buffer.from(b).toString("hex")
export const fromHex = (h: string) => {
  if (!/^[0-9a-f]{64}$/i.test(h)) throw new Error("expected 32-byte hex")
  return Uint8Array.from(Buffer.from(h, "hex"))
}
export const certificateIdString = (n: number | bigint) => `NTR-CERT-${String(n).padStart(6, "0")}`
