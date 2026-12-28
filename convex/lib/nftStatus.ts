import { ConvexError } from "convex/values"
import type { Id } from "../_generated/dataModel"
import type { MutationCtx, QueryCtx } from "../_generated/server"

/**
 * Status rules for both NFT kinds. Metaplex Core stores the resulting status
 * on the asset but does not know these rules: they are enforced here.
 */
const CERTIFICATE_TRANSITIONS: Record<string, string[]> = {
  active: ["at_risk", "deceased"],
  at_risk: ["active", "deceased"],
  deceased: ["replaced"],
  replaced: [],
}

export function nextClanStatus(from: string, action: string): string {
  if (action === "revoke" && from !== "revoked") return "revoked"
  if (action === "restore" && from === "revoked") return "restored"
  throw new ConvexError(`A ${from} membership cannot be changed with "${action}"`)
}

/** `restore` returns to the status held before revocation. */
export function nextCertificateStatus(from: string, action: string, beforeRevocation?: string): string {
  if (action === "revoke" && from !== "revoked") return "revoked"
  if (action === "restore" && from === "revoked" && beforeRevocation) return beforeRevocation
  if (CERTIFICATE_TRANSITIONS[from]?.includes(action)) return action
  throw new ConvexError(`A certificate cannot go from ${from} to ${action}`)
}

export async function statusHistory(ctx: QueryCtx, asset: string) {
  return ctx.db.query("nftStatusHistory").withIndex("by_asset_seq", (q) => q.eq("asset", asset)).collect()
}

/** Public projection: who acted and the case reference stay internal. */
export async function publicHistory(ctx: QueryCtx, asset: string) {
  return (await statusHistory(ctx, asset)).map(({ seq, from, to, reasonCode, txSignature, timestamp }) => ({
    seq, from, to, reasonCode, txSignature: txSignature ?? null, timestamp,
  }))
}

/** Every moderation action and refund needs a reason. Returns the trimmed case reference. */
export function assertReason(reasonCode: number, caseRef: string): string {
  if (!Number.isInteger(reasonCode) || reasonCode < 1 || reasonCode > 65535) throw new ConvexError("A reason code (1-65535) is required")
  const ref = caseRef.trim()
  if (!ref || ref.length > 200) throw new ConvexError("A case reference is required")
  return ref
}

export async function appendHistory(
  ctx: MutationCtx,
  row: { asset: string; from: string; to: string; reasonCode: number; caseRef: string; actorUserId: Id<"users">; replacementTreeId?: Id<"trees"> },
) {
  const caseRef = assertReason(row.reasonCode, row.caseRef)
  const last = await ctx.db.query("nftStatusHistory").withIndex("by_asset_seq", (q) => q.eq("asset", row.asset)).order("desc").first()
  await ctx.db.insert("nftStatusHistory", { ...row, caseRef, seq: (last?.seq ?? 0) + 1, timestamp: new Date().toISOString() })
}
