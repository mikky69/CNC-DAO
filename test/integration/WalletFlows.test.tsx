import React from "react"
import { describe, it, expect, vi, beforeEach } from "vitest"
import { render, screen, fireEvent, waitFor } from "@testing-library/react"

const push = vi.fn()
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }))

const requestLoginChallenge = vi.fn(async () => ({ nonce: "n1", message: "Naturre wants you to sign in\\nNonce: n1", expiresAt: 0 }))
const verifyLogin = vi.fn(async () => ({ sessionToken: "d".repeat(64), expiresAt: "", user: { _id: "u1", walletAddress: "W", role: "user", displayName: null, bio: null, avatar: null, joinedAt: "" } }))
vi.mock("convex/react", () => ({
  useMutation: (ref: string) => (ref === "wallets:requestLoginChallenge" ? requestLoginChallenge : verifyLogin),
  useQuery: () => [],
}))
vi.mock("@/convex/_generated/api", () => ({
  api: {
    wallets: { requestLoginChallenge: "wallets:requestLoginChallenge", verifyLogin: "wallets:verifyLogin" },
    clan: { listCategories: "clan:listCategories", myMemberships: "clan:myMemberships", myGenerationJobs: "clan:myGenerationJobs" },
  },
}))

const signMessage = vi.fn(async () => new Uint8Array(64).fill(7))
let walletState: any = { connected: true, publicKey: { toBase58: () => "WalletPubkey1111111111111111111111111111111" }, signMessage, disconnect: vi.fn(async () => {}) }
vi.mock("@solana/wallet-adapter-react", () => ({ useWallet: () => walletState, useConnection: () => ({ connection: {} }) }))

import { WalletRedirect } from "@/components/WalletRedirect"
import { getSessionToken } from "@/lib/mockAuth"

describe("Wallet sign-in", () => {
  beforeEach(() => {
    localStorage.clear()
    vi.clearAllMocks()
  })

  it("signs the server challenge and stores the issued session", async () => {
    render(<WalletRedirect />)
    await waitFor(() => expect(push).toHaveBeenCalledWith("/dashboard"))
    expect(signMessage).toHaveBeenCalledWith(new TextEncoder().encode("Naturre wants you to sign in\\nNonce: n1"))
    expect(verifyLogin).toHaveBeenCalledWith(expect.objectContaining({ wallet: "WalletPubkey1111111111111111111111111111111", nonce: "n1" }))
    expect(getSessionToken()).toBe("d".repeat(64))
  })

  it("connecting alone grants nothing when signing is unavailable", async () => {
    walletState = { ...walletState, signMessage: undefined }
    render(<WalletRedirect />)
    expect(await screen.findByRole("alert")).toHaveTextContent(/does not support message signing/)
    expect(getSessionToken()).toBeNull()
    expect(push).not.toHaveBeenCalled()
  })
})
