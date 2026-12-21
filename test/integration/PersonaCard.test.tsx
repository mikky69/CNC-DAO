import React from "react"
import { describe, it, expect, beforeEach, vi } from "vitest"
import { render, screen } from "@testing-library/react"

vi.mock("convex/react", () => ({ useMutation: () => vi.fn() }))
vi.mock("@/convex/_generated/api", () => ({ api: { users: { updateProfile: "users:updateProfile" } } }))

import { PersonaCard } from "@/components/PersonaCard"
import { setSession } from "@/lib/mockAuth"

describe("PersonaCard Component (Integration Tests)", () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it("renders 'Build your Nature Persona' banner when user is not signed in", () => {
    render(<PersonaCard />)
    expect(screen.getByText("Build your Nature Persona")).toBeInTheDocument()
    expect(screen.getByText("Connect")).toBeInTheDocument()
  })

  it("renders the profile card from the server-issued session", () => {
    setSession("b".repeat(64), {
      _id: "user_1", walletAddress: "SolanaWalletABC", role: "user", displayName: null, bio: null, avatar: null, joinedAt: new Date().toISOString(),
    })
    render(<PersonaCard />)
    expect(screen.getByText("SolanaWalletABC")).toBeInTheDocument()
    expect(screen.getByText("Registered User")).toBeInTheDocument()
    expect(screen.getByText("View full profile")).toBeInTheDocument()
  })
})
