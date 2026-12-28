import React from "react"
import { describe, it, expect, vi } from "vitest"
import { render, screen, fireEvent } from "@testing-library/react"

vi.mock("@/lib/useAuth", () => ({
  useSessionUser: () => ({ userId: "u1", walletAddress: "W", role: "user", joinedAt: "" }),
  useSessionToken: () => "e".repeat(64),
}))
vi.mock("@/lib/useMint", () => ({ useMint: () => ({ stage: "idle", target: null, quote: null, error: null, signature: null }) }))
vi.mock("@/components/WalletLinkCard", () => ({ WalletLinkCard: () => null }))
const naturreApi = vi.fn(async () => {
  throw Object.assign(new Error("Terra artwork templates are not yet assigned and approved by the owner"), { code: "artwork_not_approved" })
})
vi.mock("@/lib/solana/client", () => ({ naturreApi: (...a: unknown[]) => naturreApi(...(a as [])) }))
vi.mock("@/convex/_generated/api", () => ({
  api: { clan: { listCategories: "clan:listCategories", myMemberships: "clan:myMemberships", myGenerationJobs: "clan:myGenerationJobs" }, wallets: { myWallet: "wallets:myWallet" } },
}))
vi.mock("convex/react", () => ({
  useQuery: (ref: string) =>
    ref === "clan:listCategories"
      ? [
          { categoryId: 1, name: "Terra", symbol: "TERRA", guardianTitle: "Terra Guardian", enabled: true, maxSupply: 2222, minted: 10, remaining: 2212, collectionUri: "", collection: "C" },
          { categoryId: 2, name: "Sylva", symbol: "SYLVA", guardianTitle: "Sylva Guardian", enabled: true, maxSupply: 2222, minted: 2222, remaining: 0, collectionUri: "", collection: "C" },
        ]
      : [],
}))

import ClanIdentityPage from "@/app/dashboard/clan/page"

describe("Clan Identity page", () => {
  it("shows supply and sold-out state", () => {
    render(<ClanIdentityPage />)
    expect(screen.getByText(/10 \/ 2,222 minted/)).toBeInTheDocument()
    expect(screen.getByText("Fully minted")).toBeInTheDocument()
  })

  it("surfaces the server refusal when artwork is not approved (no placeholder art)", async () => {
    render(<ClanIdentityPage />)
    fireEvent.click(screen.getByText("Generate my artwork"))
    expect(await screen.findByRole("alert")).toHaveTextContent(/not yet assigned and approved/)
    expect(naturreApi).toHaveBeenCalledWith("/api/clan/generate", "e".repeat(64), { categoryId: 1 })
  })
})
