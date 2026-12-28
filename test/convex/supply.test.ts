/** Fills the last places of a clan through the real reserve and record functions. It must stop at exactly 2,222. */
import { expect, it } from "vitest"
import { api } from "../../convex/_generated/api"
import { SERVER_SECRET as serverSecret, makeT } from "./setup"

it("60 people compete for the last 40 places, 20 at a time: the clan ends at exactly 2,222", async () => {
  const t = makeT()
  for (const [categoryId, name] of [[1, "Terra"], [2, "Sylva"]] as const) {
    await t.mutation(api.server.upsertCategory, { serverSecret, categoryId, name, symbol: name, guardianTitle: "G", collection: `Col${categoryId}`, collectionUri: "ipfs://c" })
  }
  const START = 2182
  const people = await t.run(async (ctx) => {
    await ctx.db.patch((await ctx.db.query("clanCategories").first())!._id, { minted: START })
    const out = []
    for (let i = 0; i < 60; i++) {
      const userId = await ctx.db.insert("users", { role: "user", joinedAt: "" })
      const refId = await ctx.db.insert("generationJobs", {
        userId, categoryId: 1, character: "Terra", status: "ready", attempt: 1, generator: "g", templateSources: [], metadataUri: `ipfs://${i}`, createdAt: "", updatedAt: "",
      })
      out.push({ userId, refId, asset: `A${i}`, metadataUri: `ipfs://${i}` })
    }
    return out
  })
  const pay = { wallet: "W", treasury: "T", feeLamports: 20 }
  const refusals = new Set<string>()
  let minted = START
  for (let i = 0; i < people.length; i += 20) {
    const group = people.slice(i, i + 20)
    const held = await Promise.allSettled(
      group.map((p) => t.mutation(api.server.reserveMint, { serverSecret, kind: "clan", solUsd: 50, lastValidBlockHeight: 250, finalizedHeight: 100, onChainMinted: minted, ...p, ...pay })),
    )
    // Everyone who got a transaction mints. None may be left over the cap.
    for (const [n, r] of held.entries()) {
      if (r.status === "rejected") {
        refusals.add(String(r.reason.data ?? r.reason))
        continue
      }
      const { asset, metadataUri } = group[n]
      expect(await t.mutation(api.server.recordMint, { serverSecret, asset, metadataUri, owner: "W", txSignature: `s-${asset}`, slot: 1, ...pay })).toBe("recorded")
      minted++
    }
  }
  expect(minted).toBe(2222)
  expect([...refusals].every((r) => r.includes("fully minted"))).toBe(true)
  expect((await t.query(api.clan.listCategories, {})).map((c) => [c.name, c.minted, c.remaining])).toEqual([["Terra", 2222, 0], ["Sylva", 0, 2222]])
  const serials = await t.run(async (ctx) => (await ctx.db.query("clanMemberships").collect()).map((m) => m.serial))
  expect(new Set(serials).size).toBe(40)
  expect(Math.max(...serials)).toBe(2222)
})
