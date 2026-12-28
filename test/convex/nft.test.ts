/** The NFT rules that Metaplex Core does NOT enforce: reviews, supply, recording, moderation. */
import { beforeEach, describe, expect, it } from "vitest"
import { api } from "../../convex/_generated/api"
import type { Id } from "../../convex/_generated/dataModel"
import { SERVER_SECRET, makeT, newWallet, signup, type T } from "./setup"

const serverSecret = SERVER_SECRET
type Wallet = ReturnType<typeof newWallet>
type Member = Awaited<ReturnType<typeof signup>> & { wallet: Wallet }

async function member(t: T, role?: string): Promise<Member> {
  const u = await signup(t, { role })
  const wallet = newWallet()
  const ch = await t.mutation(api.wallets.requestLinkChallenge, { sessionToken: u.sessionToken, wallet: wallet.address })
  await t.mutation(api.wallets.verifyLink, { sessionToken: u.sessionToken, wallet: wallet.address, nonce: ch.nonce, signature: wallet.sign(ch.message) })
  return { ...u, wallet }
}
async function draft(t: T, u: Member, plantingDate = "2026-11-30") {
  return (await t.mutation(api.trees.register, { sessionToken: u.sessionToken, name: "Neem", species: "Neem", location: "Lagos", lat: 6.5244321, lng: 3.3792123, plantingDate }))!
}
const addPhoto = (t: T, u: Member, treeId: Id<"trees">) =>
  t.run(async (ctx) => {
    const storageId = await ctx.storage.store(new Blob(["photo"]))
    await ctx.db.insert("treeEvidence", { treeId, userId: u.user._id, kind: "photo", storageId, sha256: String(treeId), contentType: "image/png", size: 5, createdAt: "" })
  })
async function submitted(t: T, u: Member, replacesTreeId?: Id<"trees">) {
  const tree = await draft(t, u)
  await addPhoto(t, u, tree._id)
  await t.mutation(api.server.submitTree, { serverSecret, userId: u.user._id, treeId: tree._id, evidenceHashHex: "cd".repeat(32), replacesTreeId })
  return tree._id
}
async function vote(t: T, hero: Member, treeId: Id<"trees">, approve = true) {
  const c = await t.mutation(api.trees.requestReview, { sessionToken: hero.sessionToken, treeId, approve, notes: "Visited the site" })
  return t.mutation(api.trees.submitReview, { sessionToken: hero.sessionToken, treeId, nonce: c.nonce, signature: hero.wallet.sign(c.message) })
}
const treeRow = (t: T, id: Id<"trees">) => t.run((ctx) => ctx.db.get(id))

describe("Nature Hero verification", () => {
  let t: T, planter: Member, h1: Member, h2: Member, treeId: Id<"trees">
  beforeEach(async () => {
    t = makeT()
    ;[planter, h1, h2] = [await member(t), await member(t, "nature_hero"), await member(t, "nature_hero")]
    treeId = await submitted(t, planter)
  })

  it("needs two different heroes, and keeps each signed message", async () => {
    expect((await vote(t, h1, treeId)).status).toBe("pending")
    await expect(vote(t, h1, treeId)).rejects.toThrow("already reviewed")
    await expect(t.mutation(api.server.prepareCertificate, { serverSecret, userId: planter.user._id, treeId })).rejects.toThrow("not been verified")
    expect((await vote(t, h2, treeId)).status).toBe("verified")
    const votes = await t.run((ctx) => ctx.db.query("validations").collect())
    expect(votes).toHaveLength(2)
    expect(votes[0].signedMessage).toContain("Decision: APPROVE")
    expect(votes[0].signedMessage).toContain("cd".repeat(32))
    expect((await t.query(api.stats.get, {})).verifiedTrees).toBe(1)
  })

  it("two rejections reject the tree and hide it from the public list", async () => {
    await vote(t, h1, treeId, false)
    expect((await vote(t, h2, treeId, false)).status).toBe("rejected")
    expect(await t.query(api.trees.listAll, {})).toHaveLength(0)
  })

  it("refuses planters, ordinary users, admins and heroes without a wallet", async () => {
    await t.run((ctx) => ctx.db.patch(planter.user._id, { role: "nature_hero" }))
    await expect(vote(t, planter, treeId)).rejects.toThrow("your own tree")
    await expect(vote(t, await member(t), treeId)).rejects.toThrow("tree:review")
    await expect(vote(t, await member(t, "admin"), treeId)).rejects.toThrow("Only Nature Heroes")
    const noWallet = await signup(t, { role: "nature_hero" })
    await expect(t.mutation(api.trees.requestReview, { sessionToken: noWallet.sessionToken, treeId, approve: true, notes: "x" })).rejects.toThrow("Link your wallet")
  })

  it("refuses a hero who planted the tree from another account with the same wallet", async () => {
    await t.run((ctx) => ctx.db.patch(treeId, { walletAddress: h1.wallet.address }))
    await expect(vote(t, h1, treeId)).rejects.toThrow("your own tree")
  })

  it("refuses forged, replayed, borrowed and redirected signatures", async () => {
    const other = await submitted(t, planter)
    const ask = () => t.mutation(api.trees.requestReview, { sessionToken: h1.sessionToken, treeId, approve: true, notes: "ok" })
    const c = await ask()
    const send = (over: object) => t.mutation(api.trees.submitReview, { sessionToken: h1.sessionToken, treeId, nonce: c.nonce, signature: h1.wallet.sign(c.message), ...over })
    await expect(send({ signature: h2.wallet.sign(c.message) })).rejects.toThrow("verification failed")
    await expect(send({ signature: h1.wallet.sign(c.message.replace("APPROVE", "REJECT")) })).rejects.toThrow("verification failed")
    await expect(send({ sessionToken: h2.sessionToken })).rejects.toThrow("Invalid or unknown challenge")
    await expect(send({ treeId: other })).rejects.toThrow("another tree")
    await send({})
    await expect(send({})).rejects.toThrow("already reviewed")
  })

  it("drafts cannot be voted on", async () => {
    const d = await draft(t, planter)
    await expect(vote(t, h1, d._id)).rejects.toThrow("not been submitted")
  })

  it("a tree without evidence or a real planting date cannot be submitted", async () => {
    const submit = (id: Id<"trees">) => t.mutation(api.server.submitTree, { serverSecret, userId: planter.user._id, treeId: id, evidenceHashHex: "cd" })
    await expect(submit((await draft(t, planter))._id)).rejects.toThrow("evidence photo")
    const undated = (await t.mutation(api.trees.register, { sessionToken: planter.sessionToken, name: "N", species: "N", location: "L", lat: 1, lng: 1 }))!
    await addPhoto(t, planter, undated._id)
    await expect(submit(undated._id)).rejects.toThrow("no planting date")
    for (const bad of ["yesterday", "2026-13-01", "2999-01-01"]) await expect(draft(t, planter, bad)).rejects.toThrow("valid planting date")
  })

  it("reviewers get the exact location to visit; the public list does not", async () => {
    expect((await t.query(api.trees.listPending, { sessionToken: h1.sessionToken }))[0]).toMatchObject({ lat: 6.5244321, lng: 3.3792123, alreadyReviewed: false })
    expect((await t.query(api.trees.listAll, {}))[0]).toMatchObject({ lat: 6.5, lng: 3.4 })
  })

  it("a verified tree that loses an approver returns to the queue, and a third hero completes it", async () => {
    await vote(t, h1, treeId)
    await vote(t, h2, treeId)
    const h3 = await member(t, "nature_hero")
    expect(await t.query(api.trees.listPending, { sessionToken: h3.sessionToken })).toHaveLength(0)
    await expect(vote(t, h3, treeId)).rejects.toThrow("no longer pending")
    await t.run((ctx) => ctx.db.patch(h2.user._id, { role: "user" }))
    expect(await t.query(api.trees.listPending, { sessionToken: h3.sessionToken })).toMatchObject([{ _id: treeId, status: "pending" }])
    await expect(vote(t, h1, treeId)).rejects.toThrow("already reviewed")
    expect(await vote(t, h3, treeId)).toMatchObject({ status: "verified", approvalsCount: 2 })
    await joinClan(t, planter)
    expect(await t.mutation(api.server.prepareCertificate, { serverSecret, userId: planter.user._id, treeId })).toMatchObject({ approvals: 2 })
    expect(await t.query(api.stats.get, {})).toMatchObject({ verifiedTrees: 1, pendingTrees: 0 })
  })

  it("a removed hero's vote does not help a tree that is still in review", async () => {
    await vote(t, h1, treeId)
    await t.run((ctx) => ctx.db.patch(h1.user._id, { isActive: false }))
    expect(await vote(t, h2, treeId)).toMatchObject({ status: "pending", approvalsCount: 1 })
  })

  it("an approval stops counting if that hero is removed before the certificate is minted", async () => {
    await vote(t, h1, treeId)
    await vote(t, h2, treeId)
    await joinClan(t, planter)
    await t.run((ctx) => ctx.db.patch(h2.user._id, { role: "user" }))
    await expect(t.mutation(api.server.prepareCertificate, { serverSecret, userId: planter.user._id, treeId })).rejects.toThrow("no longer active")
  })
})

/** Gives a member a recorded Clan Identity, which certificates require. */
const joinClan = (t: T, u: Member, status = "active") =>
  t.run(async (ctx) => {
    const now = new Date().toISOString()
    return ctx.db.insert("clanMemberships", {
      asset: `clan-${u.user._id}`, userId: u.user._id, categoryId: 1, serial: 1, wallet: u.wallet.address, metadataUri: "ipfs://clan",
      status, chainStatus: status, feeLamports: 0, mintTx: "sig", mintedAt: now, updatedAt: now,
    })
  })
const reserve = (t: T, over: Record<string, unknown>) =>
  t.mutation(api.server.reserveMint, {
    serverSecret, wallet: "W", treasury: "T", solUsd: 50, feeLamports: 20, lastValidBlockHeight: 250, finalizedHeight: 100, onChainMinted: 0, ...over,
  } as any)
const record = (t: T, asset: string, metadataUri: string, owner = "W", over = {}) =>
  t.mutation(api.server.recordMint, { serverSecret, asset, owner, metadataUri, wallet: "W", treasury: "T", feeLamports: 20, txSignature: `sig-${asset}`, slot: 10, ...over })

describe("Clan Identity supply and recording", () => {
  let t: T
  beforeEach(async () => {
    t = makeT()
    for (const [categoryId, name] of [[1, "Terra"], [2, "Sylva"]] as const) {
      await t.mutation(api.server.upsertCategory, { serverSecret, categoryId, name, symbol: name, guardianTitle: "G", collection: `Col${categoryId}`, collectionUri: "ipfs://c" })
    }
  })
  async function readyJob(u: { user: { _id: Id<"users"> } }, categoryId = 1) {
    const jobId = await t.mutation(api.server.createGenerationJob, { serverSecret, userId: u.user._id, categoryId, character: "Terra", generator: "g", templateSources: [], maxActivePerUser: 1, maxPerDay: 3 })
    await t.mutation(api.server.updateGenerationJob, { serverSecret, jobId, status: "ready", metadataUri: `ipfs://${jobId}` })
    return jobId
  }
  const clanMint = async (u: { user: { _id: Id<"users"> } }, asset: string, over = {}) => {
    const refId = await readyJob(u)
    return { refId, uri: `ipfs://${refId}`, id: await reserve(t, { kind: "clan", userId: u.user._id, refId, asset, metadataUri: `ipfs://${refId}`, ...over }) }
  }
  const setMinted = (n: number) => t.run(async (ctx) => ctx.db.patch((await ctx.db.query("clanCategories").first())!._id, { minted: n }))

  it("has two clans of 2,222 and refuses a third (4,444 total)", async () => {
    const cats = await t.query(api.clan.listCategories, {})
    expect(cats.map((c) => c.maxSupply)).toEqual([2222, 2222])
    await expect(t.mutation(api.server.upsertCategory, { serverSecret, categoryId: 3, name: "X", symbol: "X", guardianTitle: "X", collection: "X", collectionUri: "x" })).rejects.toThrow("4,444")
  })

  it("two people racing for the last badge: only one gets a transaction", async () => {
    await setMinted(2221)
    const [a, b] = [await signup(t), await signup(t)]
    await clanMint(a, "A")
    await expect(clanMint(b, "B")).rejects.toThrow("fully minted")
  })

  it("the same person can rebuild an expired quote without using a second place", async () => {
    await setMinted(2221)
    const a = await signup(t)
    const m = await clanMint(a, "A")
    await reserve(t, { kind: "clan", userId: a.user._id, refId: m.refId, asset: "A", metadataUri: m.uri })
  })

  it("a lapsed reservation frees its place, unless the chain says it was minted", async () => {
    await setMinted(2221)
    const [a, b] = [await signup(t), await signup(t)]
    await clanMint(a, "A")
    const refId = await readyJob(b)
    const late = { kind: "clan", userId: b.user._id, refId, asset: "B", metadataUri: `ipfs://${refId}`, finalizedHeight: 251, lastValidBlockHeight: 400 }
    await expect(reserve(t, { ...late, onChainMinted: 2222 })).rejects.toThrow("fully minted")
    await reserve(t, { ...late, onChainMinted: 2221 })
  })

  it("records a mint once, gives it the next serial and blocks a second badge", async () => {
    const a = await signup(t)
    const m = await clanMint(a, "A")
    expect(await record(t, "A", m.uri)).toBe("recorded")
    expect(await record(t, "A", m.uri)).toBe("already_recorded")
    expect((await t.query(api.clan.listCategories, {}))[0].minted).toBe(1)
    expect(await t.query(api.clan.gallery, {})).toMatchObject([{ asset: "A", serial: 1, status: "active", mintTx: "sig-A" }])
    await expect(readyJob(a)).rejects.toThrow("already hold")
    await expect(t.query(api.server.checkClanEligibility, { serverSecret, userId: a.user._id, categoryId: 1 })).rejects.toThrow("already hold")
    expect(await t.query(api.server.checkClanEligibility, { serverSecret, userId: a.user._id, categoryId: 2 })).toMatchObject({ name: "Sylva" })
  })

  it("refuses unreviewed artwork, someone else's artwork and unknown assets", async () => {
    const [a, b] = [await signup(t), await signup(t)]
    const refId = await readyJob(a)
    const base = { kind: "clan", refId, asset: "A", metadataUri: `ipfs://${refId}` }
    await expect(reserve(t, { ...base, userId: b.user._id })).rejects.toThrow("not found")
    await t.mutation(api.server.updateGenerationJob, { serverSecret, jobId: refId, status: "awaiting_review" })
    await expect(reserve(t, { ...base, userId: a.user._id })).rejects.toThrow("not ready")
    await expect(record(t, "Nope", "ipfs://x")).rejects.toThrow("No mint record")
  })

  it("records a mint only when the payment on chain is the one we asked for", async () => {
    const a = await signup(t)
    const m = await clanMint(a, "A")
    for (const wrong of [{ feeLamports: 19 }, { treasury: "Other" }, { wallet: "Other" }]) {
      await expect(record(t, "A", m.uri, "W", wrong)).rejects.toThrow("payment made")
    }
    expect(await record(t, "A", m.uri)).toBe("recorded")
  })

  it("after a second quote at a new price, records the quote that was actually paid", async () => {
    const a = await signup(t)
    const m = await clanMint(a, "A")
    await reserve(t, { kind: "clan", userId: a.user._id, refId: m.refId, asset: "A", metadataUri: m.uri, feeLamports: 25 })
    await record(t, "A", m.uri, "W", { feeLamports: 25 })
    const rows = await t.run((ctx) => ctx.db.query("mintRecords").collect())
    expect(rows.map((r) => [r.feeLamports, r.status])).toEqual([[20, "expired"], [25, "confirmed"]])
  })

  it("revoke and restore need a moderator, a reason and a case, and queue an on-chain update", async () => {
    const a = await signup(t)
    await record(t, "A", (await clanMint(a, "A")).uri)
    const admin = await signup(t, { role: "admin" })
    const set = (sessionToken: string, action: "revoke" | "restore", over = {}) =>
      t.mutation(api.clan.setStatus, { sessionToken, asset: "A", action, reasonCode: 2, caseRef: "CASE-1", ...over })
    await expect(set(a.sessionToken, "revoke")).rejects.toThrow("clan:moderate")
    await expect(set(admin.sessionToken, "restore")).rejects.toThrow("cannot be changed")
    await expect(set(admin.sessionToken, "revoke", { caseRef: " " })).rejects.toThrow("case reference")
    await expect(set(admin.sessionToken, "revoke", { reasonCode: 0 })).rejects.toThrow("reason code")
    expect((await set(admin.sessionToken, "revoke")).status).toBe("revoked")
    expect(await t.query(api.server.listStatusSync, { serverSecret })).toMatchObject([{ asset: "A", status: "revoked", categoryId: 1 }])
    await t.mutation(api.server.markStatusSynced, { serverSecret, asset: "A", status: "revoked", txSignature: "s1" })
    expect(await t.query(api.server.listStatusSync, { serverSecret })).toEqual([])
    expect((await set(admin.sessionToken, "restore")).status).toBe("restored")
    const history = await t.query(api.clan.membershipHistory, { asset: "A" })
    expect(history.map((h) => [h.seq, h.from, h.to, h.txSignature])).toEqual([[1, "active", "revoked", "s1"], [2, "revoked", "restored", null]])
    expect(history[0]).not.toHaveProperty("caseRef") // internal
  })
})

describe("Tree Certificates", () => {
  let t: T, planter: Member, heroes: Member[], admin: Awaited<ReturnType<typeof signup>>
  beforeEach(async () => {
    t = makeT()
    planter = await member(t)
    await joinClan(t, planter)
    heroes = [await member(t, "nature_hero"), await member(t, "nature_hero")]
    admin = await signup(t, { role: "admin" })
  })
  async function certified(asset: string) {
    const treeId = await submitted(t, planter)
    for (const h of heroes) await vote(t, h, treeId)
    const c = await t.mutation(api.server.prepareCertificate, { serverSecret, userId: planter.user._id, treeId })
    await reserve(t, { kind: "certificate", userId: planter.user._id, refId: treeId, asset, metadataUri: "ipfs://m" })
    await record(t, asset, "ipfs://m", planter.wallet.address)
    return { treeId, ...c }
  }
  const set = (asset: string, action: string) => t.mutation(api.certificates.setStatus, { sessionToken: admin.sessionToken, asset, action, reasonCode: 1, caseRef: "C" })

  it("needs a Clan Identity that is not revoked", async () => {
    const other = await member(t)
    const treeId = await submitted(t, other)
    for (const h of heroes) await vote(t, h, treeId)
    const prepare = () => t.mutation(api.server.prepareCertificate, { serverSecret, userId: other.user._id, treeId })
    await expect(prepare()).rejects.toThrow("Mint your Clan Identity first")
    const id = await joinClan(t, other, "revoked")
    await expect(prepare()).rejects.toThrow("Clan Identity is revoked")
    await t.run((ctx) => ctx.db.patch(id, { status: "restored" }))
    expect((await prepare()).certificateId).toBe("NTR-CERT-000001")
  })

  it("keeps the same certificate number across retries and issues one per tree", async () => {
    const treeId = await submitted(t, planter)
    for (const h of heroes) await vote(t, h, treeId)
    const prepare = () => t.mutation(api.server.prepareCertificate, { serverSecret, userId: planter.user._id, treeId })
    const [a, b] = [await prepare(), await prepare()]
    expect(a).toEqual(b)
    expect(a.certificateId).toBe("NTR-CERT-000001")
    await expect(t.mutation(api.server.prepareCertificate, { serverSecret, userId: admin.user._id, treeId })).rejects.toThrow("Tree not found")
    await reserve(t, { kind: "certificate", userId: planter.user._id, refId: treeId, asset: "A", metadataUri: "ipfs://m" })
    await record(t, "A", "ipfs://m", "Holder")
    await expect(prepare()).rejects.toThrow("already has a certificate")
    expect((await certified("B")).certificateId).toBe("NTR-CERT-000002")
    expect((await t.query(api.certificates.get, { ref: "A" }))!.approvers.sort()).toEqual(heroes.map((h) => h.wallet.address).sort())
    expect((await t.query(api.stats.get, {})).mintedTrees).toBe(2)
  })

  it("follows the lifecycle rules, including revoke and restore to the earlier status", async () => {
    const { treeId } = await certified("A")
    await expect(set("A", "replaced")).rejects.toThrow("cannot go")
    await expect(set("A", "nonsense")).rejects.toThrow("cannot go")
    await set("A", "at_risk")
    await set("A", "revoke")
    await expect(set("A", "deceased")).rejects.toThrow("cannot go")
    expect((await set("A", "restore")).status).toBe("at_risk")
    await set("A", "deceased")
    await expect(set("A", "active")).rejects.toThrow("cannot go")
    await expect(set("A", "replaced")).rejects.toThrow("must first submit")
    const replacement = await submitted(t, planter, treeId)
    expect((await set("A", "replaced")).status).toBe("replaced")
    expect(await treeRow(t, treeId)).toMatchObject({ certificateStatus: "replaced", replacedByTreeId: replacement })
    await expect(submitted(t, planter, treeId)).rejects.toThrow("already been replaced")
  })

  it("nobody can change the status of their own certificate or without the capability", async () => {
    await certified("A")
    const change = (sessionToken: string) => t.mutation(api.certificates.setStatus, { sessionToken, asset: "A", action: "at_risk", reasonCode: 1, caseRef: "C" })
    await expect(change(planter.sessionToken)).rejects.toThrow("certificate:lifecycle")
    await t.run((ctx) => ctx.db.patch(planter.user._id, { role: "admin" }))
    await expect(change(planter.sessionToken)).rejects.toThrow("your own certificate")
  })

  it("replacement needs your own certified tree", async () => {
    const { treeId } = await certified("A")
    await expect(submitted(t, await member(t), treeId)).rejects.toThrow("your own certified tree")
    const plain = await submitted(t, planter)
    await expect(submitted(t, planter, plain)).rejects.toThrow("your own certified tree")
  })

  it("follows ownership from chain and ignores older reads", async () => {
    await certified("A")
    const buyer = await member(t)
    const move = (holder: string, slot: number) => t.mutation(api.server.setCertificateHolder, { serverSecret, asset: "A", holder, slot })
    await move(buyer.wallet.address, 50)
    await move(planter.wallet.address, 40)
    expect(await t.query(api.certificates.mine, { sessionToken: buyer.sessionToken })).toMatchObject([{ asset: "A", currentHolder: buyer.wallet.address }])
  })
})

describe("finding records", () => {
  it("admins reach any NFT, however old, by address, email or wallet; ordinary users reach none", async () => {
    const t = makeT()
    const old = await member(t)
    await joinClan(t, old)
    const other = await member(t)
    await t.run(async (ctx) => {
      for (let i = 0; i < 60; i++) await ctx.db.insert("clanMemberships", {
        asset: `new-${i}`, userId: other.user._id, categoryId: 2, serial: i, wallet: "Z", metadataUri: "", status: "active", chainStatus: "active", feeLamports: 0, mintTx: "s", mintedAt: "", updatedAt: "",
      })
    })
    const asset = `clan-${old.user._id}`
    const admin = await signup(t, { role: "admin" })
    const find = (search?: string, sessionToken = admin.sessionToken) => t.query(api.admin.findNftRecords, { sessionToken, search })
    const newest = (await find()).clan
    expect([newest.length, newest.some((m) => m.asset === asset)]).toEqual([50, false])
    for (const q of [asset, ` ${old.email.toUpperCase()} `, old.wallet.address]) expect((await find(q)).clan.map((m) => m.asset)).toEqual([asset])
    expect((await find("nothing")).clan).toEqual([])
    await expect(find(asset, old.sessionToken)).rejects.toThrow("clan:moderate")
    await t.mutation(api.clan.setStatus, { sessionToken: admin.sessionToken, asset, action: "revoke", reasonCode: 3, caseRef: "CASE-9" })
    expect((await find(asset)).clan[0]).toMatchObject({
      status: "revoked", onChain: false, member: { email: old.email, linkedWallet: old.wallet.address },
      history: [{ from: "active", to: "revoked", reasonCode: 3, caseRef: "CASE-9", actor: admin.email }],
    })
  })

  it("the public certificate record works by ID or address and holds nothing private", async () => {
    const t = makeT()
    const [planter, buyer, h1, h2] = [await member(t), await member(t), await member(t, "nature_hero"), await member(t, "nature_hero")]
    await joinClan(t, planter)
    const treeId = await submitted(t, planter)
    for (const h of [h1, h2]) await vote(t, h, treeId)
    await t.mutation(api.server.prepareCertificate, { serverSecret, userId: planter.user._id, treeId })
    await reserve(t, { kind: "certificate", userId: planter.user._id, refId: treeId, asset: "A", metadataUri: "m" })
    await record(t, "A", "m", planter.wallet.address)
    const byId = await t.query(api.certificates.get, { ref: "ntr-cert-000001" })
    expect(byId).toEqual(await t.query(api.certificates.get, { ref: "A" }))
    expect(byId!.tree).toMatchObject({ species: "Neem", plantingDate: "2026-11-30", lat: 6.5 })
    const text = JSON.stringify(byId)
    for (const secret of ["6.52", "3.37", planter.email, planter.user._id, "alt\":"]) expect(text).not.toContain(secret)
    expect(await t.query(api.certificates.get, { ref: "NTR-CERT-000002" })).toBeNull()
    await t.mutation(api.server.setCertificateHolder, { serverSecret, asset: "A", holder: buyer.wallet.address, slot: 99 })
    const admin = await signup(t, { role: "super_admin" })
    for (const search of [buyer.email, "NTR-CERT-000001"]) {
      expect((await t.query(api.admin.findNftRecords, { sessionToken: admin.sessionToken, search })).certificates).toMatchObject([{ asset: "A", wallet: buyer.wallet.address }])
      expect(await t.query(api.refunds.listFees, { sessionToken: admin.sessionToken, search })).toMatchObject([{ asset: "A" }])
    }
  })

  it("each stored file is recorded once and checked again only after a day", async () => {
    const t = makeT()
    const up = () => t.mutation(api.server.recordIpfsUpload, { serverSecret, cid: "c", kind: "image", sha256: "h", size: 1, provider: "p", pinStatus: "pinned" })
    expect(await up()).toBe(await up())
    const list = () => t.query(api.server.listUploadsToCheck, { serverSecret, limit: 20 })
    const [file] = await list()
    await t.mutation(api.server.markUploadChecked, { serverSecret, id: file._id, ok: false })
    expect(await list()).toEqual([])
    expect((await t.run((ctx) => ctx.db.get(file._id)))!.pinStatus).toBe("missing")
    await t.run((ctx) => ctx.db.patch(file._id, { checkedAt: Date.now() - 25 * 60 * 60 * 1000 }))
    expect(await list()).toHaveLength(1)
  })
})

describe("mint fee refunds", () => {
  let t: T, planter: Member, root: Awaited<ReturnType<typeof signup>>
  beforeEach(async () => {
    t = makeT()
    planter = await member(t)
    root = await signup(t, { role: "super_admin" })
    await t.run((ctx) => ctx.db.insert("mintRecords", {
      kind: "clan", userId: planter.user._id, refId: "r", wallet: "Payer", asset: "A", metadataUri: "u", feeLamports: 20, solUsd: 50, treasury: "T",
      status: "confirmed", lastValidBlockHeight: 1, createdAt: "", updatedAt: "",
    }))
  })
  const target = (sessionToken = root.sessionToken, asset = "A") => t.query(api.refunds.target, { serverSecret, sessionToken, asset })
  const open = (signature: string, previousSignature: string | null, over = {}) =>
    t.mutation(api.refunds.open, { serverSecret, sessionToken: root.sessionToken, asset: "A", reasonCode: 1, caseRef: "C-1", signature, previousSignature, lastValidBlockHeight: 9, ...over })
  const paid = (signature: string) => t.mutation(api.refunds.markPaid, { serverSecret, asset: "A", signature })

  it("only a super admin can refund, never their own mint, and only a confirmed mint", async () => {
    await expect(target(planter.sessionToken)).rejects.toThrow("fee:refund")
    await expect(target((await signup(t, { role: "admin" })).sessionToken)).rejects.toThrow("fee:refund")
    await expect(target(root.sessionToken, "Unknown")).rejects.toThrow("No confirmed mint")
    await t.run((ctx) => ctx.db.patch(planter.user._id, { role: "super_admin" }))
    await expect(target(planter.sessionToken)).rejects.toThrow("your own mint")
    await expect(open("s1", null, { sessionToken: planter.sessionToken })).rejects.toThrow("your own mint")
    await expect(t.query(api.refunds.target, { serverSecret: "x".repeat(48), sessionToken: root.sessionToken, asset: "A" })).rejects.toThrow("Unauthorized")
  })

  it("takes the amount and the payer from the recorded mint", async () => {
    expect(await target()).toEqual({ to: "Payer", treasury: "T", lamports: 20, previous: null })
    await expect(open("s1", null, { caseRef: " " })).rejects.toThrow("case reference")
  })

  it("two admins racing: only one attempt is stored", async () => {
    await open("s1", null)
    await expect(open("s2", null)).rejects.toThrow("just started")
    expect(await t.query(api.refunds.listOpen, { serverSecret })).toEqual([{ asset: "A", signature: "s1", lastValidBlockHeight: 9 }])
  })

  it("a lapsed attempt can be replaced; a paid one is final", async () => {
    await open("s1", null)
    await open("s2", "s1")
    await expect(paid("s1")).rejects.toThrow("not the open refund")
    await paid("s2")
    await paid("s2")
    await expect(open("s3", "s2")).rejects.toThrow("already been refunded")
    expect(await t.query(api.refunds.listFees, { sessionToken: root.sessionToken })).toMatchObject([{ asset: "A", refund: "paid", refundTx: "s2" }])
    const log = await t.run((ctx) => ctx.db.query("auditLogs").collect())
    expect(log.filter((l) => l.action.startsWith("refund.")).map((l) => l.action)).toEqual(["refund.opened", "refund.opened", "refund.paid"])
  })
})

describe("server functions", () => {
  it("refuse callers without the server secret, and fail closed when it is not configured", async () => {
    const t = makeT()
    const u = await signup(t)
    const call = (s: string) => t.query(api.server.resolveSession, { serverSecret: s, sessionToken: u.sessionToken })
    await expect(call("x".repeat(48))).rejects.toThrow("Unauthorized")
    expect(await call(serverSecret)).toMatchObject({ userId: u.user._id, wallet: null })
    await expect(t.mutation(api.server.recordMint, { serverSecret: "x".repeat(48), asset: "A", owner: "O", metadataUri: "u", wallet: "W", treasury: "T", txSignature: "s", slot: 1, feeLamports: 0 })).rejects.toThrow("Unauthorized")
    delete process.env.NATURRE_SERVER_SECRET
    await expect(call(serverSecret)).rejects.toThrow("misconfigured")
  })

  it("limits how many mints one account can request", async () => {
    const t = makeT()
    const u = await signup(t)
    const one = () => reserve(t, { kind: "certificate", userId: u.user._id, refId: "r", asset: "A", metadataUri: "m" })
    for (let i = 0; i < 20; i++) await one()
    await expect(one()).rejects.toThrow("Too many requests")
  })
})
