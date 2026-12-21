import { query } from "./_generated/server"

/**
 * Public counters. Values come from stored stats (written by the indexer) or
 * are computed from real rows. No fabricated defaults: an empty database
 * reports zeros.
 */
export const get = query({
  args: {},
  handler: async (ctx) => {
    const stats = await ctx.db.query("stats").collect()
    const map: Record<string, number> = {}
    for (const stat of stats) map[stat.key] = stat.value

    let countries = map.countries
    let heroes = map.heroes
    if (countries === undefined || heroes === undefined) {
      const users = await ctx.db.query("users").collect()
      if (heroes === undefined) {
        heroes = users.filter((u) => u.role === "nature_hero" && u.isActive !== false).length
      }
      if (countries === undefined) {
        countries = new Set(users.map((u) => u.country?.trim().toLowerCase()).filter(Boolean)).size
      }
    }
    return {
      totalTrees: map.total_trees ?? 0,
      pendingTrees: map.pending_trees ?? 0,
      verifiedTrees: map.verified_trees ?? 0,
      mintedTrees: map.minted_trees ?? 0,
      countries,
      heroes,
    }
  },
})
