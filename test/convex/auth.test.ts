import { describe, expect, it } from "vitest"
import { api, internal } from "../../convex/_generated/api"
import { SERVER_SECRET, makeT, signup } from "./setup"

describe("sessions and identity", () => {
  it("register issues an opaque session; only its hash is stored", async () => {
    const t = makeT()
    const { sessionToken, user } = await signup(t)
    expect(sessionToken).toMatch(/^[0-9a-f]{64}$/)
    const me = await t.query(api.users.me, { sessionToken })
    expect(me?._id).toBe(user._id)
    const sessions = await t.run((ctx) => ctx.db.query("sessions").collect())
    expect(sessions).toHaveLength(1)
    expect(sessions[0].token).toBeUndefined()
    expect(sessions[0].tokenHash).not.toBe(sessionToken)
  })

  it("rejects unknown, malformed, expired and revoked sessions", async () => {
    const t = makeT()
    const { sessionToken } = await signup(t)
    expect(await t.query(api.users.me, { sessionToken: "f".repeat(64) })).toBeNull()
    expect(await t.query(api.users.me, { sessionToken: "short" })).toBeNull()
    await t.run(async (ctx) => {
      const s = (await ctx.db.query("sessions").collect())[0]
      await ctx.db.patch(s._id, { expiresAt: new Date(Date.now() - 1000).toISOString() })
    })
    expect(await t.query(api.users.me, { sessionToken })).toBeNull()

    const second = await t.mutation(api.users.login, { email: (await t.run((ctx) => ctx.db.query("users").first()))!.email!, password: "correct horse battery" })
    if (!second.ok) throw new Error("login failed")
    expect(await t.query(api.users.me, { sessionToken: second.sessionToken })).not.toBeNull()
    await t.mutation(api.users.logout, { sessionToken: second.sessionToken })
    expect(await t.query(api.users.me, { sessionToken: second.sessionToken })).toBeNull()
  })

  it("login gives one generic error and is rate limited", async () => {
    const t = makeT()
    const { email } = await signup(t)
    expect(await t.mutation(api.users.login, { email, password: "wrong-password" })).toEqual({ ok: false, error: "Invalid email or password" })
    expect(await t.mutation(api.users.login, { email: "nobody@example.com", password: "x" })).toEqual({ ok: false, error: "Invalid email or password" })
    // Failed attempts count towards the limit (10 per 15 min per email).
    for (let i = 0; i < 9; i++) await t.mutation(api.users.login, { email, password: "wrong-password" })
    await expect(t.mutation(api.users.login, { email, password: "correct horse battery" })).rejects.toThrow("Too many requests")
  })

  it("public profile lookup never exposes email", async () => {
    const t = makeT()
    const { user } = await signup(t)
    const pub = await t.query(api.users.get, { userId: user._id })
    expect(pub).not.toHaveProperty("email")
  })
})

describe("RBAC", () => {
  it("normal users cannot list users or change roles", async () => {
    const t = makeT()
    const a = await signup(t)
    const b = await signup(t)
    await expect(t.query(api.users.listUsers, { sessionToken: a.sessionToken })).rejects.toThrow("missing capability users:list")
    await expect(t.mutation(api.users.setUserRole, { sessionToken: a.sessionToken, userId: b.user._id, role: "admin" })).rejects.toThrow("Forbidden")
  })

  it("admins manage roles but only a super admin can grant admin", async () => {
    const t = makeT()
    const admin = await signup(t, { role: "admin" })
    const sup = await signup(t, { role: "super_admin" })
    const u = await signup(t)
    expect((await t.query(api.users.listUsers, { sessionToken: admin.sessionToken })).length).toBe(3)
    await t.mutation(api.users.setUserRole, { sessionToken: admin.sessionToken, userId: u.user._id, role: "nature_hero" })
    await expect(t.mutation(api.users.setUserRole, { sessionToken: admin.sessionToken, userId: u.user._id, role: "admin" })).rejects.toThrow("super admin")
    await t.mutation(api.users.setUserRole, { sessionToken: sup.sessionToken, userId: u.user._id, role: "admin" })
    await expect(t.mutation(api.users.setUserRole, { sessionToken: sup.sessionToken, userId: sup.user._id, role: "user" })).rejects.toThrow("your own role")
    const logs = await t.query(api.users.listAuditLog, { sessionToken: sup.sessionToken })
    expect(logs.map((l) => l.action)).toContain("user.set_role")
  })

  it("removeUser deactivates (never deletes) and revokes sessions", async () => {
    const t = makeT()
    const admin = await signup(t, { role: "admin" })
    const u = await signup(t)
    await t.mutation(api.users.removeUser, { sessionToken: admin.sessionToken, userId: u.user._id })
    const row = await t.run((ctx) => ctx.db.get(u.user._id))
    expect(row).not.toBeNull()
    expect(row!.isActive).toBe(false)
    expect(await t.query(api.users.me, { sessionToken: u.sessionToken })).toBeNull()
    expect(await t.mutation(api.users.login, { email: u.email, password: "correct horse battery" })).toEqual({ ok: false, error: "Account is deactivated" })
  })

  it("OAuth bridge requires the server secret and fails closed when unset", async () => {
    const t = makeT()
    await expect(t.mutation(api.users.oauthSignIn, { serverSecret: "nope".repeat(12), provider: "google", email: "g@example.com" })).rejects.toThrow("Unauthorized")
    const ok = await t.mutation(api.users.oauthSignIn, { serverSecret: process.env.NATURRE_SERVER_SECRET!, provider: "google", email: "G@Example.com" })
    expect(ok.user.email).toBe("g@example.com")
    delete process.env.NATURRE_SERVER_SECRET
    await expect(t.mutation(api.users.oauthSignIn, { serverSecret: "s".repeat(48), provider: "google", email: "g@example.com" })).rejects.toThrow("misconfigured")
  })
})

describe("contact messages, campaigns, hero applications", () => {
  it("anyone may submit a message; only message managers can read it", async () => {
    const t = makeT()
    const u = await signup(t)
    const admin = await signup(t, { role: "admin" })
    await t.mutation(api.users.submitMessage, { name: "A", email: "a@example.com", message: "hello" })
    await expect(t.query(api.messages.list, { sessionToken: u.sessionToken })).rejects.toThrow("messages:manage")
    const list = await t.query(api.users.listMessages, { sessionToken: admin.sessionToken })
    expect(list).toHaveLength(1)
  })

  it("campaign join is per-user and capacity-bound; creation needs a hero", async () => {
    const t = makeT()
    const hero = await signup(t, { role: "nature_hero" })
    const u1 = await signup(t)
    const u2 = await signup(t)
    await expect(t.mutation(api.campaigns.create, { sessionToken: u1.sessionToken, name: "x", region: "y", participantLimit: 1, description: "" })).rejects.toThrow("campaign:create")
    const c = await t.mutation(api.campaigns.create, { sessionToken: hero.sessionToken, name: "Plant", region: "Lagos", participantLimit: 1, description: "d" })
    await t.mutation(api.campaigns.join, { sessionToken: u1.sessionToken, campaignId: c!._id })
    await expect(t.mutation(api.campaigns.join, { sessionToken: u1.sessionToken, campaignId: c!._id })).rejects.toThrow("already joined")
    await expect(t.mutation(api.campaigns.join, { sessionToken: u2.sessionToken, campaignId: c!._id })).rejects.toThrow("full")
    await expect(t.mutation(api.campaigns.remove, { sessionToken: hero.sessionToken, campaignId: c!._id })).rejects.toThrow("campaign:delete")
  })

  it("hero applications: self-review is blocked and approval sets the app role", async () => {
    const t = makeT()
    const admin = await signup(t, { role: "admin" })
    const u = await signup(t)
    const { application } = await t.mutation(api.natureHeroes.apply, {
      sessionToken: u.sessionToken, fullName: "U", email: "u@example.com", cityRegion: "Lagos", country: "NG", motivation: "trees",
    })
    await expect(t.mutation(api.natureHeroes.apply, {
      sessionToken: u.sessionToken, fullName: "U", email: "u@example.com", cityRegion: "Lagos", country: "NG", motivation: "trees",
    })).rejects.toThrow("pending application")
    await expect(t.query(api.natureHeroes.listApplications, { sessionToken: u.sessionToken })).rejects.toThrow("hero:review")
    await t.mutation(api.natureHeroes.setApplicationStatus, { sessionToken: admin.sessionToken, applicationId: application!._id, status: "approved" })
    expect((await t.query(api.users.me, { sessionToken: u.sessionToken }))!.role).toBe("nature_hero")
  })

  it("stats never fabricate counters", async () => {
    const t = makeT()
    const s = await t.query(api.stats.get, {})
    expect(s).toMatchObject({ totalTrees: 0, countries: 0, heroes: 0 })
  })
})

describe("short-lived access tokens (cookie session model)", () => {
  it("exchanges a session token for an access token that authenticates queries", async () => {
    const t = makeT()
    const s = await signup(t)
    const a = await t.query(api.server.issueAccessToken, { serverSecret: SERVER_SECRET, sessionToken: s.sessionToken })
    expect(a?.accessToken).toMatch(/^at1\.[^.]+\.\d{13}\.[0-9a-f]{64}$/)
    expect(new Date(a!.expiresAt).getTime() - Date.now()).toBeLessThanOrEqual(15 * 60 * 1000)
    const me = await t.query(api.users.me, { sessionToken: a!.accessToken })
    expect(me?._id).toBe(s.user._id)
  })

  it("requires the server secret and refuses to mint from an access token", async () => {
    const t = makeT()
    const s = await signup(t)
    await expect(t.query(api.server.issueAccessToken, { serverSecret: "x".repeat(48), sessionToken: s.sessionToken })).rejects.toThrow(/Unauthorized/)
    const a = await t.query(api.server.issueAccessToken, { serverSecret: SERVER_SECRET, sessionToken: s.sessionToken })
    expect(await t.query(api.server.issueAccessToken, { serverSecret: SERVER_SECRET, sessionToken: a!.accessToken })).toBeNull()
  })

  it("rejects tampered and expired access tokens", async () => {
    const t = makeT()
    const s = await signup(t)
    const a = (await t.query(api.server.issueAccessToken, { serverSecret: SERVER_SECRET, sessionToken: s.sessionToken }))!
    const [p, id, exp, mac] = a.accessToken.split(".")
    const flipped = mac.slice(0, -1) + (mac.endsWith("0") ? "1" : "0")
    expect(await t.query(api.users.me, { sessionToken: `${p}.${id}.${exp}.${flipped}` })).toBeNull()
    expect(await t.query(api.users.me, { sessionToken: `${p}.${id}.${Number(exp) + 3_600_000}.${mac}` })).toBeNull()
    expect(await t.query(api.users.me, { sessionToken: `${p}.${id}.${Date.now() - 1000}.${mac}` })).toBeNull()
  })

  it("revoking the session revokes its access tokens", async () => {
    const t = makeT()
    const s = await signup(t)
    const a = (await t.query(api.server.issueAccessToken, { serverSecret: SERVER_SECRET, sessionToken: s.sessionToken }))!
    await t.mutation(api.users.logout, { sessionToken: s.sessionToken })
    expect(await t.query(api.users.me, { sessionToken: a.accessToken })).toBeNull()
  })
})

describe("operator bootstrap", () => {
  it("promotes the first super admin once, then refuses", async () => {
    const t = makeT()
    const a = await signup(t, { email: "owner@example.com" })
    const b = await signup(t, { email: "second@example.com" })
    await t.mutation(internal.bootstrap.bootstrapSuperAdmin, { email: "Owner@Example.com" })
    const me = await t.query(api.users.me, { sessionToken: a.sessionToken })
    expect(me?.role).toBe("super_admin")
    await expect(t.mutation(internal.bootstrap.bootstrapSuperAdmin, { email: "second@example.com" })).rejects.toThrow(/already exists/)
    expect((await t.query(api.users.me, { sessionToken: b.sessionToken }))?.role).toBe("user")
  })
})
