import { internalMutation } from "./_generated/server"

/**
 * Local demo seed. Internal only (run with `npx convex run seed:seed`) and
 * refused unless NATURRE_ALLOW_DEMO_SEED=true in the Convex environment.
 *
 * Seeded rows are clearly marked as demo and are NOT on-chain: they are
 * "pending" with no PDA, no certificate and no asset address. No stats are
 * fabricated; counters are derived from real data (convex/stats.ts).
 */
export const seed = internalMutation({
  args: {},
  handler: async (ctx) => {
    if (process.env.NATURRE_ALLOW_DEMO_SEED !== "true") return "refused: NATURRE_ALLOW_DEMO_SEED is not true"
    const existing = await ctx.db.query("trees").first()
    if (existing) return "already_seeded"

    const now = new Date().toISOString()
    for (const tree of [
      { name: "Demo: Neem tree", species: "Neem", location: "Lagos, Nigeria", lat: 6.5, lng: 3.4 },
      { name: "Demo: Mango tree", species: "Mango", location: "Yola, Nigeria", lat: 9.2, lng: 12.5 },
    ]) {
      await ctx.db.insert("trees", {
        ...tree,
        walletAddress: "demo",
        status: "pending",
        registrationStatus: "draft",
        createdAt: now,
      })
    }
    return "seeded"
  },
})
