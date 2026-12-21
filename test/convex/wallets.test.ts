import { describe, expect, it } from "vitest"
import { api } from "../../convex/_generated/api"
import { makeT, newWallet, signup } from "./setup"

describe("wallet sign-in and linking (ed25519 challenges)", () => {
  it("signs in with a valid signature and creates a verified link", async () => {
    const t = makeT()
    const w = newWallet()
    const ch = await t.mutation(api.wallets.requestLoginChallenge, { wallet: w.address })
    expect(ch.message).toContain(w.address)
    expect(ch.message).toContain(ch.nonce)
    const res = await t.mutation(api.wallets.verifyLogin, { wallet: w.address, nonce: ch.nonce, signature: w.sign(ch.message) })
    expect(res.user.walletAddress).toBe(w.address)
    expect(await t.query(api.wallets.myWallet, { sessionToken: res.sessionToken })).toMatchObject({ wallet: w.address })
  })

  it("rejects replayed, forged, mismatched and expired challenges", async () => {
    const t = makeT()
    const w = newWallet()
    const other = newWallet()
    const ch = await t.mutation(api.wallets.requestLoginChallenge, { wallet: w.address })
    await expect(t.mutation(api.wallets.verifyLogin, { wallet: w.address, nonce: ch.nonce, signature: other.sign(ch.message) })).rejects.toThrow("Signature verification failed")
    await expect(t.mutation(api.wallets.verifyLogin, { wallet: other.address, nonce: ch.nonce, signature: other.sign(ch.message) })).rejects.toThrow("Invalid or unknown challenge")
    await t.mutation(api.wallets.verifyLogin, { wallet: w.address, nonce: ch.nonce, signature: w.sign(ch.message) })
    await expect(t.mutation(api.wallets.verifyLogin, { wallet: w.address, nonce: ch.nonce, signature: w.sign(ch.message) })).rejects.toThrow("already used")

    const ch2 = await t.mutation(api.wallets.requestLoginChallenge, { wallet: w.address })
    await t.run(async (ctx) => {
      const row = await ctx.db.query("walletChallenges").withIndex("by_nonce", (q) => q.eq("nonce", ch2.nonce)).first()
      await ctx.db.patch(row!._id, { expiresAt: Date.now() - 1 })
    })
    await expect(t.mutation(api.wallets.verifyLogin, { wallet: w.address, nonce: ch2.nonce, signature: w.sign(ch2.message) })).rejects.toThrow("expired")
    await expect(t.mutation(api.wallets.requestLoginChallenge, { wallet: "not-a-wallet" })).rejects.toThrow("Invalid wallet address")
  })

  it("links a wallet to an email account and refuses a wallet linked elsewhere", async () => {
    const t = makeT()
    const a = await signup(t)
    const b = await signup(t)
    const w = newWallet()
    const ch = await t.mutation(api.wallets.requestLinkChallenge, { sessionToken: a.sessionToken, wallet: w.address })
    // b cannot consume a's challenge
    await expect(t.mutation(api.wallets.verifyLink, { sessionToken: b.sessionToken, wallet: w.address, nonce: ch.nonce, signature: w.sign(ch.message) })).rejects.toThrow("another session")
    await t.mutation(api.wallets.verifyLink, { sessionToken: a.sessionToken, wallet: w.address, nonce: ch.nonce, signature: w.sign(ch.message) })
    const chB = await t.mutation(api.wallets.requestLinkChallenge, { sessionToken: b.sessionToken, wallet: w.address })
    await expect(t.mutation(api.wallets.verifyLink, { sessionToken: b.sessionToken, wallet: w.address, nonce: chB.nonce, signature: w.sign(chB.message) })).rejects.toThrow("already linked")
    // signing in with the wallet now resolves to a's account
    const lc = await t.mutation(api.wallets.requestLoginChallenge, { wallet: w.address })
    const login = await t.mutation(api.wallets.verifyLogin, { wallet: w.address, nonce: lc.nonce, signature: w.sign(lc.message) })
    expect(login.user._id).toBe(a.user._id)
  })

  it("does not let a wallet take over an email account that merely typed its address", async () => {
    const t = makeT()
    const victim = await signup(t)
    const w = newWallet()
    await t.run((ctx) => ctx.db.patch(victim.user._id, { walletAddress: w.address }))
    const ch = await t.mutation(api.wallets.requestLoginChallenge, { wallet: w.address })
    const res = await t.mutation(api.wallets.verifyLogin, { wallet: w.address, nonce: ch.nonce, signature: w.sign(ch.message) })
    expect(res.user._id).not.toBe(victim.user._id)
  })
})
