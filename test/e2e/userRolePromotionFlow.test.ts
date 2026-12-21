import { describe, it, expect } from "vitest"
import { getBadges } from "@/lib/badges"
import type { MockUser } from "@/lib/mockAuth"

/**
 * Badge progression across roles. Role changes themselves are server-side
 * (RBAC + audit) and are exercised against the real Convex functions in
 * test/convex/auth.test.ts ("hero applications", "admins manage roles").
 */
describe("E2E Simulation: role progression -> badges", () => {
  const base: MockUser = { userId: "u", walletAddress: "SolanaPlanter777", role: "user", joinedAt: new Date().toISOString() }

  it("awards Nature Hero and Admin badges only for those server-assigned roles", () => {
    let badges = getBadges(base, [])
    expect(badges.find((b) => b.id === "nature-hero")?.earned).toBe(false)
    expect(badges.find((b) => b.id === "admin")?.earned).toBe(false)

    badges = getBadges({ ...base, role: "nature_hero_pending" }, [])
    expect(badges.find((b) => b.id === "nature-hero")?.earned).toBe(false)

    badges = getBadges({ ...base, role: "nature_hero" }, [])
    expect(badges.find((b) => b.id === "nature-hero")?.earned).toBe(true)
    expect(badges.find((b) => b.id === "admin")?.earned).toBe(false)

    badges = getBadges({ ...base, role: "admin" }, [])
    expect(badges.find((b) => b.id === "admin")?.earned).toBe(true)
  })
})
