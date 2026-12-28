import { describe, expect, it } from "vitest"
import { api } from "../../convex/_generated/api"
import { makeT, signup, type T } from "./setup"

const LAT = 6.5244321
const LNG = 3.3792123

async function registerTree(t: T, sessionToken: string) {
  return (await t.mutation(api.trees.register, {
    sessionToken, name: "Neem", species: "Neem", location: "Lagos", lat: LAT, lng: LNG,
  }))!
}

describe("trees: privacy and authority", () => {
  it("requires a session, derives the Tree ID server-side and hides precise GPS publicly", async () => {
    const t = makeT()
    const u = await signup(t)
    await expect(t.mutation(api.trees.register, { sessionToken: "0".repeat(64), name: "x", species: "x", location: "x", lat: 0, lng: 0 })).rejects.toThrow("Not authenticated")
    const tree = await registerTree(t, u.sessionToken)
    expect(tree.treeUuid).toMatch(/^[0-9a-f-]{36}$/)
    expect(tree.treeIdBytesHex).toMatch(/^[0-9a-f]{64}$/)
    expect(tree.locationCommitmentHex).toMatch(/^[0-9a-f]{64}$/)
    expect(tree).not.toHaveProperty("locationSalt")

    const pub = (await t.query(api.trees.listAll, {}))[0]
    expect(pub.lat).toBe(6.5)
    expect(pub.lng).toBe(3.4)
    expect(pub).not.toHaveProperty("treeUuid")
    expect(pub).not.toHaveProperty("locationSalt")
    const mine = (await t.query(api.trees.listMine, { sessionToken: u.sessionToken }))[0]
    expect(mine.lat).toBe(LAT)
  })

  it("other users cannot read private tree data; reviewers can", async () => {
    const t = makeT()
    const owner = await signup(t)
    const other = await signup(t)
    const hero = await signup(t, { role: "nature_hero" })
    const tree = await registerTree(t, owner.sessionToken)
    await expect(t.query(api.trees.getPrivate, { sessionToken: other.sessionToken, treeId: tree._id })).rejects.toThrow("Forbidden")
    expect((await t.query(api.trees.getPrivate, { sessionToken: hero.sessionToken, treeId: tree._id }))!.lat).toBe(LAT)
    await expect(t.query(api.trees.listPending, { sessionToken: other.sessionToken })).rejects.toThrow("tree:review")
  })

  it("evidence hash comes from storage, not the client, and cannot be reused", async () => {
    const t = makeT()
    const u = await signup(t)
    const tree = await registerTree(t, u.sessionToken)
    const tree2 = await registerTree(t, u.sessionToken)
    const storeImage = () => t.run(async (ctx) => {
      const id = await ctx.storage.store(new Blob([new Uint8Array([1, 2, 3, 4])], { type: "image/png" }))
      await (ctx.db as any).patch(id, { contentType: "image/png" }) // convex-test does not record contentType
      return id
    })
    const { sha256 } = await t.mutation(api.trees.attachEvidence, { sessionToken: u.sessionToken, treeId: tree._id, storageId: await storeImage() })
    expect(sha256).toBe("9f64a747e1b97f131fabb6b447296c9b6f0201e79fb3c5356e6c77e89b6a806a")
    await expect(t.mutation(api.trees.attachEvidence, { sessionToken: u.sessionToken, treeId: tree2._id, storageId: await storeImage() })).rejects.toThrow("already been used")
  })
})
