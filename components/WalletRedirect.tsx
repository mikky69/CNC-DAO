"use client"

import { useEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { useWallet } from "@solana/wallet-adapter-react"
import { useMutation } from "convex/react"
import bs58 from "bs58"
import { api } from "@/convex/_generated/api"
import { authFetch, setSession } from "@/lib/mockAuth"

/**
 * Sign in with a Solana wallet. After the wallet connects, the user signs a
 * one-time challenge message (no transaction, no fee); Convex verifies the
 * ed25519 signature before issuing a session. Connecting alone grants nothing.
 *
 * Mount ONLY on /connect-wallet (the wallet stays connected across pages).
 */
export function WalletRedirect() {
  const { connected, publicKey, signMessage, disconnect } = useWallet()
  const router = useRouter()
  const requestChallenge = useMutation(api.wallets.requestLoginChallenge)
  const started = useRef(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!connected || !publicKey || started.current) return
    started.current = true
    const wallet = publicKey.toBase58()
    ;(async () => {
      try {
        if (!signMessage) throw new Error("This wallet does not support message signing.")
        const ch = await requestChallenge({ wallet })
        const sig = await signMessage(new TextEncoder().encode(ch.message))
        const r = await authFetch("/api/auth/wallet", { wallet, nonce: ch.nonce, signature: bs58.encode(sig) })
        const res = await r.json().catch(() => ({ error: "Unexpected server response" }))
        if (!r.ok) throw new Error(res.error ?? "Wallet sign-in failed")
        setSession(res)
        router.push("/dashboard")
      } catch (e: any) {
        setError(e?.data ?? e?.message ?? "Wallet sign-in failed")
        started.current = false
        disconnect().catch(() => {})
      }
    })()
  }, [connected, publicKey]) // eslint-disable-line

  return error ? (
    <p role="alert" className="mt-4 text-center text-xs text-red-500">
      {error}
    </p>
  ) : null
}
