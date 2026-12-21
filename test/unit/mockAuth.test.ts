import { describe, it, expect, beforeEach, vi } from "vitest"
import * as session from "@/lib/mockAuth"
import { clearSession, getMockUser, getSessionToken, setMockUser, setSession, type MockUser } from "@/lib/mockAuth"

const TOKEN = "c".repeat(64)
const serverUser = {
  _id: "u-1", walletAddress: "Wallet111", role: "user" as const, displayName: "Alice", bio: null, avatar: null, joinedAt: new Date().toISOString(),
}

describe("Client session storage (Unit Tests)", () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it("returns null when nothing is stored", () => {
    expect(getMockUser()).toBeNull()
    expect(getSessionToken()).toBeNull()
  })

  it("stores the server-issued token and a display cache, emitting a change event", () => {
    const listener = vi.fn()
    window.addEventListener("mockuser:change", listener)
    setSession(TOKEN, serverUser)
    expect(getSessionToken()).toBe(TOKEN)
    expect(getMockUser()).toMatchObject({ userId: "u-1", walletAddress: "Wallet111", role: "user", displayName: "Alice" })
    expect(listener).toHaveBeenCalled()
    window.removeEventListener("mockuser:change", listener)
  })

  it("ignores malformed tokens placed in storage", () => {
    localStorage.setItem("naturre_session_token", "not-a-token")
    expect(getSessionToken()).toBeNull()
  })

  it("no longer exposes client-side role switching or fake wallet connection", () => {
    expect("setRole" in session).toBe(false)
    expect("connectMockWallet" in session).toBe(false)
    expect("submitNatureHeroApplication" in session).toBe(false)
  })

  it("editing the cached role grants nothing: the token is the only credential", () => {
    setSession(TOKEN, serverUser)
    const tampered: MockUser = { ...(getMockUser() as MockUser), role: "admin" }
    setMockUser(tampered)
    // The token is unchanged; server functions derive the role from it (see test/convex/auth.test.ts).
    expect(getSessionToken()).toBe(TOKEN)
  })

  it("clearSession removes token and cache", () => {
    setSession(TOKEN, serverUser)
    clearSession()
    expect(getSessionToken()).toBeNull()
    expect(getMockUser()).toBeNull()
  })
})
