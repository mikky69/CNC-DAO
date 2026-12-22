import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import * as session from "@/lib/mockAuth"
import { clearSession, getMockUser, getSessionToken, logoutSession, setMockUser, setSession, type MockUser } from "@/lib/mockAuth"

const future = () => new Date(Date.now() + 15 * 60 * 1000).toISOString()
const serverUser = {
  _id: "u-1", walletAddress: "Wallet111", role: "user" as const, displayName: "Alice", bio: null, avatar: null, joinedAt: new Date().toISOString(),
}
const access = (t = "at1.session.1.mac") => ({ accessToken: t, expiresAt: future(), user: serverUser })

describe("Client session (httpOnly cookie + in-memory access token)", () => {
  let fetchMock: ReturnType<typeof vi.fn>
  beforeEach(() => {
    localStorage.clear()
    fetchMock = vi.fn(async () => new Response(JSON.stringify({ error: "Not authenticated" }), { status: 401 }))
    vi.stubGlobal("fetch", fetchMock)
    clearSession()
  })
  afterEach(() => vi.unstubAllGlobals())

  it("returns null when there is no session", () => {
    expect(getMockUser()).toBeNull()
    expect(getSessionToken()).toBeNull()
  })

  it("keeps the access token in memory only, never in localStorage", () => {
    const listener = vi.fn()
    window.addEventListener("mockuser:change", listener)
    setSession(access("at1.abc.123.def"))
    expect(getSessionToken()).toBe("at1.abc.123.def")
    for (let i = 0; i < localStorage.length; i++) {
      expect(localStorage.getItem(localStorage.key(i)!)).not.toContain("at1.abc")
    }
    expect(getMockUser()).toMatchObject({ userId: "u-1", walletAddress: "Wallet111", role: "user", displayName: "Alice" })
    expect(listener).toHaveBeenCalled()
    window.removeEventListener("mockuser:change", listener)
  })

  it("does not return an expired access token", () => {
    setSession({ accessToken: "at1.x.1.y", expiresAt: new Date(Date.now() - 1000).toISOString() })
    expect(getSessionToken()).toBeNull()
  })

  it("no longer exposes client-side role switching or fake wallet connection", () => {
    expect("setRole" in session).toBe(false)
    expect("connectMockWallet" in session).toBe(false)
    expect("submitNatureHeroApplication" in session).toBe(false)
  })

  it("editing the cached role grants nothing: the access token is unchanged", () => {
    setSession(access())
    const tampered: MockUser = { ...(getMockUser() as MockUser), role: "admin" }
    setMockUser(tampered)
    expect(getSessionToken()).toBe("at1.session.1.mac")
  })

  it("logout revokes server-side with the CSRF header and clears local state", async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), { status: 200 }))
    setSession(access())
    await logoutSession()
    expect(fetchMock).toHaveBeenCalledWith("/api/auth/logout", expect.objectContaining({ method: "POST", headers: expect.objectContaining({ "x-naturre-csrf": "1" }) }))
    expect(getSessionToken()).toBeNull()
    expect(getMockUser()).toBeNull()
  })
})
