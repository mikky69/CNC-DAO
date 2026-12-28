import type { MutationCtx } from "../_generated/server"

/** Adds to a stored counter and returns the new value. */
export async function bumpStat(ctx: MutationCtx, key: string, delta: number): Promise<number> {
  const updatedAt = new Date().toISOString()
  const row = await ctx.db.query("stats").withIndex("by_key", (q) => q.eq("key", key)).first()
  const value = Math.max(0, (row?.value ?? 0) + delta)
  if (row) await ctx.db.patch(row._id, { value, updatedAt })
  else await ctx.db.insert("stats", { key, value, updatedAt })
  return value
}
