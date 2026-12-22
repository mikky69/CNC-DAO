"use client"

import { useState } from "react"
import { useMutation, useQuery } from "convex/react"
import { useWallet } from "@solana/wallet-adapter-react"
import { WalletMultiButton } from "@solana/wallet-adapter-react-ui"
import bs58 from "bs58"
import { api } from "@/convex/_generated/api"
import { useSessionToken } from "@/lib/useAuth"
import { naturreApi } from "@/lib/solana/client"

/**
 * Links a Solana wallet to the signed-in Naturre account by signing a
 * one-time challenge (no transaction, no fee). The signature is verified
 * server-side; one wallet can belong to only one Naturre account.
 */
export function WalletLinkCard() {
  const sessionToken = useSessionToken()
  const linked = useQuery(api.wallets.myWallet, sessionToken ? { sessionToken } : "skip")
  const requestChallenge = useMutation(api.wallets.requestLinkChallenge)
  const verifyLink = useMutation(api.wallets.verifyLink)
  const unlink = useMutation(api.wallets.unlink)
  const { publicKey, signMessage, connected } = useWallet()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (!sessionToken) return null
  const connectedAddr = publicKey?.toBase58()
  const mismatch = linked && connectedAddr && linked.wallet !== connectedAddr

  async function link() {
    if (!publicKey || !signMessage || !sessionToken) return
    setBusy(true)
    setError(null)
    try {
      const wallet = publicKey.toBase58()
      const ch = await requestChallenge({ sessionToken, wallet })
      const sig = await signMessage(new TextEncoder().encode(ch.message))
      await verifyLink({ sessionToken, wallet, nonce: ch.nonce, signature: bs58.encode(sig) })
      // Derive the on-chain identity hash now (server-side) so validator approval and mints work immediately.
      await naturreApi("/api/account/identity", sessionToken, {}).catch(() => {})
    } catch (e: any) {
      setError(e?.data ?? e?.message ?? "Linking failed")
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="rounded-3xl border border-border bg-card p-5" data-testid="wallet-link-card">
      <div className="mb-1 text-sm font-bold text-foreground">Solana wallet</div>
      {linked ? (
        <p className="text-xs text-muted-foreground">
          Linked: <span className="font-mono text-foreground">{linked.wallet}</span>
          <br />
          Verified {new Date(linked.verifiedAt).toLocaleString()}
        </p>
      ) : (
        <p className="text-xs text-muted-foreground">No wallet linked. Link one to mint Clan Identity and Tree Certificates.</p>
      )}
      {mismatch && (
        <p className="mt-2 text-xs text-[#f0a830]">
          The connected wallet differs from your linked wallet. Transactions must be signed by the linked wallet.
        </p>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <WalletMultiButton />
        {connected && connectedAddr && linked?.wallet !== connectedAddr && (
          <button
            onClick={link}
            disabled={busy || !signMessage}
            className="rounded-full bg-[#1db954] px-4 py-2 text-xs font-bold text-black disabled:opacity-50"
          >
            {busy ? "Waiting for signature…" : linked ? "Replace with connected wallet" : "Link connected wallet"}
          </button>
        )}
        {linked && (
          <button
            onClick={() => unlink({ sessionToken }).catch((e) => setError(e?.data ?? e.message))}
            className="rounded-full border border-border px-4 py-2 text-xs text-muted-foreground hover:text-foreground"
          >
            Unlink
          </button>
        )}
      </div>
      {error && <p role="alert" className="mt-2 text-xs text-red-500">{error}</p>}
    </div>
  )
}
