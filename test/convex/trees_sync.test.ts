import { describe, expect, it } from "vitest"
import { api } from "../../convex/_generated/api"
import { INDEXER_SECRET, SERVER_SECRET, makeT, signup, type T } from "./setup"

const LAT = 6.5244321
const LNG = 3.3792123

async function registerTree(t: T, sessionToken: string) {
  return (await t.mutation(api.trees.register, {
    sessionToken, name: "Neem", species: "Neem", location: "Lagos", lat: LAT, lng: LNG,
  }))!
}

const ev = (name: string, data: Record<string, unknown>, sig: string, slot: number, program: "naturre" | "naturre_clan" = "naturre") => ({
  syncSecret: INDEXER_SECRET, program, name, signature: sig, eventIndex: 0, slot, blockTime: 1_700_000_000, data,
})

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

  it("exposes no off-chain verification bypass", async () => {
    const mod = await import("../../convex/trees")
    expect("updateStatus" in mod).toBe(false)
    const exported = Object.keys(mod)
    expect(exported.some((k) => /status/i.test(k))).toBe(false)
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

describe("sync: fail-closed indexer ingestion", () => {
  it("rejects missing, wrong and unconfigured secrets", async () => {
    const t = makeT()
    await expect(t.mutation(api.sync.applyEvent, { ...ev("ProtocolPauseToggled", { isPaused: true }, "s1", 1), syncSecret: "x".repeat(48) })).rejects.toThrow("Unauthorized")
    delete process.env.INDEXER_SYNC_SECRET
    await expect(t.mutation(api.sync.applyEvent, ev("ProtocolPauseToggled", { isPaused: true }, "s1", 1))).rejects.toThrow("misconfigured")
  })

  it("applies the tree → review → certificate → lifecycle event chain idempotently", async () => {
    const t = makeT()
    const u = await signup(t)
    const tree = await registerTree(t, u.sessionToken)
    const treePda = "TreePda1111111111111111111111111111111111111"
    const submitted = ev("TreeSubmitted", {
      planter: "Planter11111111111111111111111111111111111", treePda, treeId: tree.treeIdBytesHex,
      planterAccountHash: "ab".repeat(32), evidenceHash: "cd".repeat(32), locationCommitment: tree.locationCommitmentHex,
      projectType: 1, metadataCid: "bafytree", replaces: null, timestamp: "1700000000",
    }, "sigSubmit", 10)
    expect((await t.mutation(api.sync.applyEvent, submitted)).result).toBe("applied")
    expect((await t.mutation(api.sync.applyEvent, submitted)).result).toBe("duplicate")

    await t.mutation(api.sync.applyEvent, ev("TreeReviewed", { treePda, validator: "V1", approved: true, fieldEvidenceHash: "00".repeat(32), approvalsCount: 1, rejectionsCount: 0, newStatus: "pending", timestamp: "1" }, "sigR1", 11))
    await t.mutation(api.sync.applyEvent, ev("TreeReviewed", { treePda, validator: "V2", approved: true, fieldEvidenceHash: "00".repeat(32), approvalsCount: 2, rejectionsCount: 0, newStatus: "verified", timestamp: "2" }, "sigR2", 12))
    let row = (await t.query(api.trees.listMine, { sessionToken: u.sessionToken }))[0]
    expect(row.status).toBe("verified")
    expect(row.onChainPda).toBe(treePda)

    const certPda = "CertPda1111111111111111111111111111111111111"
    await t.mutation(api.sync.applyEvent, ev("CertificateMinted", {
      certificate: certPda, certificateNumber: "1", treePda, treeId: tree.treeIdBytesHex, asset: "Asset1", holder: "Holder1",
      accountHash: "ab".repeat(32), metadataUri: "ipfs://bafycert", approvers: ["V1", "V2"], slot: "13", timestamp: "3",
    }, "sigMint", 13))
    const cert = await t.query(api.certificates.get, { certificatePda: certPda })
    expect(cert!.certificateId).toBe("NTR-CERT-000001")
    expect(cert!.status).toBe("active")

    const change = ev("CertificateStatusChanged", {
      certificate: certPda, treePda, from: "active", to: "at_risk", reasonCode: 3, caseRef: "00".repeat(32), actor: "Lifecycle", replacementTree: null, seq: 1, slot: "14", timestamp: "4",
    }, "sigStatus", 14)
    await t.mutation(api.sync.applyEvent, change)
    await t.mutation(api.sync.applyEvent, { ...change, eventIndex: 1 }) // same seq through another key: still one row
    const after = await t.query(api.certificates.get, { certificatePda: certPda })
    expect(after!.status).toBe("at_risk")
    expect(after!.history).toHaveLength(1)
    row = (await t.query(api.trees.listMine, { sessionToken: u.sessionToken }))[0]
    expect(row.certificateStatus).toBe("at_risk")
    expect((await t.query(api.stats.get, {})).mintedTrees).toBe(1)
  })

  it("refuses chain events for trees Convex never registered (records nothing)", async () => {
    const t = makeT()
    await expect(t.mutation(api.sync.applyEvent, ev("TreeSubmitted", { treePda: "X", treeId: "ff".repeat(32) }, "sigX", 5))).rejects.toThrow("unknown tree")
  })

  it("tracks clan categories, memberships, mints and revocations", async () => {
    const t = makeT()
    await t.mutation(api.sync.applyEvent, ev("CategoryInitialized", { categoryId: 1, name: "Terra", symbol: "TERRA", maxSupply: 2222, collectionUri: "ipfs://terra", actor: "A", timestamp: "1" }, "c1", 1, "naturre_clan"))
    await t.mutation(api.sync.applyEvent, ev("MembershipRegistered", { membership: "M1", accountHash: "ab".repeat(32), categoryId: 1, serial: 1, wallet: "W1", timestamp: "2" }, "c2", 2, "naturre_clan"))
    await t.mutation(api.sync.applyEvent, { ...ev("BadgeMinted", { membership: "M1", mint: "Mint1", tokenAccount: "TA1", wallet: "W1", categoryId: 1, serial: 1, metadataUri: "ipfs://m1", categoryMinted: 1, totalMinted: 1, slot: "2", timestamp: "2" }, "c2", 2, "naturre_clan"), eventIndex: 1 })
    const cats = await t.query(api.clan.listCategories, {})
    expect(cats[0]).toMatchObject({ name: "Terra", minted: 1, remaining: 2221 })
    expect((await t.query(api.clan.gallery, {}))[0]).toMatchObject({ mint: "Mint1", status: "active" })
    await t.mutation(api.sync.applyEvent, ev("MembershipStatusChanged", { membership: "M1", categoryId: 1, from: "active", to: "revoked", reasonCode: 2, caseRef: "00".repeat(32), actor: "Mod", seq: 1, slot: "3", timestamp: "3" }, "c3", 3, "naturre_clan"))
    expect((await t.query(api.clan.gallery, {}))[0].status).toBe("revoked")
    expect(await t.query(api.clan.membershipHistory, { membershipPda: "M1" })).toHaveLength(1)
  })

  it("checkpoints never move backwards", async () => {
    const t = makeT()
    await t.mutation(api.sync.saveCheckpoint, { syncSecret: INDEXER_SECRET, key: "k", lastSlot: 100, processedEventsCount: 5 })
    await t.mutation(api.sync.saveCheckpoint, { syncSecret: INDEXER_SECRET, key: "k", lastSlot: 50, processedEventsCount: 6 })
    expect((await t.query(api.sync.getCheckpoint, { syncSecret: INDEXER_SECRET, key: "k" }))!.lastSlot).toBe(100)
  })
})

describe("server functions", () => {
  it("require the server secret", async () => {
    const t = makeT()
    const u = await signup(t)
    await expect(t.query(api.server.resolveSession, { serverSecret: "x".repeat(48), sessionToken: u.sessionToken })).rejects.toThrow("Unauthorized")
    const s = await t.query(api.server.resolveSession, { serverSecret: SERVER_SECRET, sessionToken: u.sessionToken })
    expect(s!.userId).toBe(u.user._id)
    expect(s!.wallet).toBeNull()
  })

  it("account hash can be set once and never changed", async () => {
    const t = makeT()
    const u = await signup(t)
    await t.mutation(api.server.setAccountHash, { serverSecret: SERVER_SECRET, userId: u.user._id, accountHash: "ab".repeat(32) })
    await expect(t.mutation(api.server.setAccountHash, { serverSecret: SERVER_SECRET, userId: u.user._id, accountHash: "cd".repeat(32) })).rejects.toThrow("mismatch")
  })

  it("serialises certificate number reservations until the blockhash expires", async () => {
    const t = makeT()
    const u = await signup(t)
    const a = await registerTree(t, u.sessionToken)
    const b = await registerTree(t, u.sessionToken)
    const base = { serverSecret: SERVER_SECRET, userId: u.user._id, wallet: "W", expectedAccount: "C", assetAddress: "A", onChainCertificateCount: 4, currentBlockHeight: 100, lastValidBlockHeight: 250 }
    const r1 = await t.mutation(api.server.reserveCertificateNumber, { ...base, treeId: a._id })
    expect(r1.reservedNumber).toBe(5)
    await expect(t.mutation(api.server.reserveCertificateNumber, { ...base, treeId: b._id })).rejects.toThrow("Another certificate")
    const r2 = await t.mutation(api.server.reserveCertificateNumber, { ...base, treeId: b._id, currentBlockHeight: 300, lastValidBlockHeight: 450 })
    expect(r2.reservedNumber).toBe(5)
    const expired = await t.query(api.server.getMintRecord, { serverSecret: SERVER_SECRET, mintRecordId: r1.mintRecordId })
    expect(expired!.status).toBe("expired")
  })
})
