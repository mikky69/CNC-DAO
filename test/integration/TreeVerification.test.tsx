import { describe, it, expect, vi, beforeEach } from "vitest"
import { render, screen, fireEvent, waitFor } from "@testing-library/react"
import React from "react"
import TreeVerificationPage from "@/app/dashboard/verification/page"

// Mock auth hook
const mockUser = {
  userId: "verifier-1",
  walletAddress: "hero@cncdao.org",
  role: "nature_hero",
  displayName: "Nature Hero John",
}

vi.mock("@/lib/useAuth", () => ({
  useSessionUser: () => mockUser,
  useSessionToken: () => "a".repeat(64),
}))

const HERO = "Hero1111111111111111111111111111111111111111"
const signMessage = vi.fn(async (_m: Uint8Array) => new Uint8Array(64).fill(1))
let walletConnected = true
vi.mock("@solana/wallet-adapter-react", () => ({
  useWallet: () => (walletConnected ? { publicKey: { toBase58: () => HERO }, signMessage } : { publicKey: null, signMessage: undefined }),
}))

// Mock Convex mutations and queries
let linkedWallet = HERO
const requestReview = vi.fn(async (_a: unknown) => ({ nonce: "n1", message: "Decision: APPROVE", wallet: linkedWallet }))
const submitReview = vi.fn(async (_a: unknown) => ({ status: "pending" }))
let mockTrees: any[] = []

vi.mock("convex/react", () => ({
  useQuery: (ref: string) => (ref === "trees:listEvidence" ? [{ _id: "e1", url: "https://example.com/photo.jpg" }] : mockTrees),
  useMutation: (ref: string) => (ref === "trees:requestReview" ? requestReview : submitReview),
}))

vi.mock("@/convex/_generated/api", () => ({
  api: {
    trees: {
      listAll: "trees:listAll",
      listMine: "trees:listMine",
      listEvidence: "trees:listEvidence",
      requestReview: "trees:requestReview",
      submitReview: "trees:submitReview",
    },
  },
}))

describe("Tree Verification & Inspector Queue", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockTrees = [
      {
        _id: "tree-1",
        name: "Lekki Coast Neem",
        species: "Neem",
        location: "Lekki, Lagos",
        lat: 6.4698,
        lng: 3.5852,
        status: "pending",
        registrationStatus: "submitted",
        walletAddress: "0x1111111111111111",
        createdAt: new Date().toISOString(),
      },
      {
        _id: "tree-2",
        name: "Abuja Mahogany",
        species: "Mahogany",
        location: "Garki, Abuja",
        lat: 9.0765,
        lng: 7.3986,
        status: "verified",
        walletAddress: "0x2222222222222222",
        createdAt: new Date().toISOString(),
      },
    ]
  })

  it("renders verification queue with KPI cards and table list", () => {
    render(<TreeVerificationPage />)

    expect(screen.getByText("Tree Verification & Validation Queue")).toBeInTheDocument()
    expect(screen.getByText("Lekki Coast Neem")).toBeInTheDocument()
    expect(screen.getByText("Abuja Mahogany")).toBeInTheDocument()
    expect(screen.getByText("Approve")).toBeInTheDocument()
    // Verifiers cannot mint: only the owner mints after two approvals.
    expect(screen.queryByText("Mint NFT")).toBeNull()
    expect(screen.getByText("Awaiting owner's certificate mint")).toBeInTheDocument()
  })

  it("opens Tree Details & Inspection Modal when clicking a tree record", () => {
    render(<TreeVerificationPage />)

    // Click on the tree row
    const treeRow = screen.getByText("Lekki Coast Neem")
    fireEvent.click(treeRow)

    // Modal should now be open
    expect(screen.getByText("Geographical Location")).toBeInTheDocument()
    expect(screen.getByText("Open Satellite Map")).toBeInTheDocument()
    expect(screen.getByText("Ecological Impact & Stewardship Consensus")).toBeInTheDocument()
    expect(screen.getByText("Sign approval")).toBeInTheDocument()
    expect(screen.getByAltText("Tree evidence")).toBeInTheDocument()
  })

  it("asks the hero's wallet to sign the vote and sends the signature", async () => {
    vi.spyOn(window, "prompt").mockReturnValue("Visited site, tree healthy")
    render(<TreeVerificationPage />)
    fireEvent.click(screen.getByText("Approve"))
    await waitFor(() => expect(submitReview).toHaveBeenCalledTimes(1))
    expect(requestReview).toHaveBeenCalledWith(expect.objectContaining({ treeId: "tree-1", approve: true, notes: "Visited site, tree healthy" }))
    expect(new TextDecoder().decode(signMessage.mock.calls[0][0])).toBe("Decision: APPROVE")
    expect(submitReview).toHaveBeenCalledWith(expect.objectContaining({ treeId: "tree-1", nonce: "n1", signature: expect.any(String) }))
  })

  it("refuses without a wallet, or with a wallet that is not the linked one", async () => {
    vi.spyOn(window, "prompt").mockReturnValue("ok")
    walletConnected = false
    const { unmount } = render(<TreeVerificationPage />)
    fireEvent.click(screen.getByText("Approve"))
    expect(await screen.findByRole("alert")).toHaveTextContent(/Connect your linked wallet/)
    unmount()
    walletConnected = true
    linkedWallet = "SomeoneElse"
    render(<TreeVerificationPage />)
    fireEvent.click(screen.getByText("Approve"))
    expect(await screen.findByRole("alert")).toHaveTextContent(/not the wallet linked/)
    expect(signMessage).not.toHaveBeenCalled()
    linkedWallet = HERO
  })

  it("offers no vote on drafts", () => {
    mockTrees[0].registrationStatus = "draft"
    render(<TreeVerificationPage />)
    expect(screen.queryByText("Approve")).toBeNull()
  })
})
