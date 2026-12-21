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

// On-chain review path: wallet + Anchor programs are mocked; the real
// review_tree instruction is covered by tests/anchor (localnet).
const mockReviewTreeIx = vi.fn(async () => ({ ix: true }))
const mockSendWalletIxs = vi.fn(async () => "sig")
let walletConnected = true
vi.mock("@/lib/solana/client", () => ({
  useNaturrePrograms: () => (walletConnected ? { naturre: {} } : null),
  reviewTreeIx: (...a: unknown[]) => mockReviewTreeIx(...(a as [])),
  sendWalletIxs: (...a: unknown[]) => mockSendWalletIxs(...(a as [])),
}))
vi.mock("@solana/wallet-adapter-react", () => ({
  useConnection: () => ({ connection: {} }),
  useWallet: () =>
    walletConnected
      ? { publicKey: { toBase58: () => "Hero1111111111111111111111111111111111111111" }, signTransaction: vi.fn() }
      : { publicKey: null, signTransaction: undefined },
}))

// Mock Convex mutations and queries
const mockUpdateTreeStatus = vi.fn()
let mockTrees: any[] = []

vi.mock("convex/react", () => ({
  useQuery: () => mockTrees,
  useMutation: () => mockUpdateTreeStatus,
}))

vi.mock("@/convex/_generated/api", () => ({
  api: {
    trees: {
      listAll: "trees:listAll",
      listMine: "trees:listMine",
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
        onChainPda: "11111111111111111111111111111111",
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
    expect(screen.getByText("Approve (on-chain)")).toBeInTheDocument()
    // Verifiers cannot mint: only the owner mints after on-chain quorum.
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
    expect(screen.getByText("Sign on-chain approval")).toBeInTheDocument()
  })

  it("casts the approval as an on-chain review signed by the hero wallet", async () => {
    walletConnected = true
    vi.spyOn(window, "prompt").mockReturnValue("Visited site, tree healthy")
    render(<TreeVerificationPage />)
    fireEvent.click(screen.getByText("Approve (on-chain)"))
    await waitFor(() => expect(mockSendWalletIxs).toHaveBeenCalledTimes(1))
    const [, , treePda, approve, notes] = mockReviewTreeIx.mock.calls[0] as any[]
    expect(treePda.toBase58()).toBe("11111111111111111111111111111111")
    expect(approve).toBe(true)
    expect(notes).toBe("Visited site, tree healthy")
    expect(mockUpdateTreeStatus).not.toHaveBeenCalled()
  })

  it("refuses to review without a connected validator wallet", async () => {
    walletConnected = false
    render(<TreeVerificationPage />)
    fireEvent.click(screen.getByText("Approve (on-chain)"))
    expect(await screen.findByRole("alert")).toHaveTextContent(/Connect the wallet/)
    expect(mockReviewTreeIx).not.toHaveBeenCalled()
    walletConnected = true
  })
})
