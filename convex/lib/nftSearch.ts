import type { Doc, Id } from "../_generated/dataModel"
import type { QueryCtx } from "../_generated/server"

/** Finds any NFT by its address, certificate ID, holder wallet or member email. Blank returns the newest. */
export async function findNfts(ctx: QueryCtx, search = "", limit = 50) {
  const q = search.trim()
  if (!q) {
    return {
      clan: await ctx.db.query("clanMemberships").order("desc").take(limit),
      certificates: await ctx.db.query("certificates").order("desc").take(limit),
    }
  }
  const users = new Set<Id<"users">>()
  for (const u of await ctx.db.query("users").withIndex("by_email", (x) => x.eq("email", q.toLowerCase())).collect()) users.add(u._id)
  // Includes unlinked wallets, so a badge is found by the wallet it was minted to.
  for (const l of await ctx.db.query("walletLinks").withIndex("by_wallet", (x) => x.eq("wallet", q)).collect()) users.add(l.userId)

  const clan = await ctx.db.query("clanMemberships").withIndex("by_asset", (x) => x.eq("asset", q)).collect()
  const certificates = [
    ...(await ctx.db.query("certificates").withIndex("by_asset", (x) => x.eq("asset", q)).collect()),
    ...(await ctx.db.query("certificates").withIndex("by_currentHolder", (x) => x.eq("currentHolder", q)).collect()),
  ]
  const byId = await certificateByRef(ctx, q)
  if (byId) certificates.push(byId)
  for (const id of users) {
    clan.push(...(await ctx.db.query("clanMemberships").withIndex("by_userId", (x) => x.eq("userId", id)).collect()))
    certificates.push(...(await ctx.db.query("certificates").withIndex("by_userId", (x) => x.eq("userId", id)).collect()))
    for (const l of await ctx.db.query("walletLinks").withIndex("by_userId", (x) => x.eq("userId", id)).collect()) {
      certificates.push(...(await ctx.db.query("certificates").withIndex("by_currentHolder", (x) => x.eq("currentHolder", l.wallet)).collect()))
    }
  }
  const unique = <T extends { asset: string }>(rows: T[]) => [...new Map(rows.map((r) => [r.asset, r])).values()]
  return { clan: unique(clan), certificates: unique(certificates) }
}

/** A certificate by NFT address or by its printed ID, e.g. NTR-CERT-000012. */
export async function certificateByRef(ctx: QueryCtx, ref: string): Promise<Doc<"certificates"> | null> {
  const id = /^NTR-CERT-(\d{6,12})$/i.exec(ref.trim())
  if (id) return ctx.db.query("certificates").withIndex("by_certificateNumber", (q) => q.eq("certificateNumber", Number(id[1]))).first()
  return ctx.db.query("certificates").withIndex("by_asset", (q) => q.eq("asset", ref.trim())).first()
}
