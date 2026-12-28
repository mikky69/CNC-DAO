"use client"

import { useState } from "react"
import { useConnection, useWallet } from "@solana/wallet-adapter-react"
import { naturreApi, signAndSendMint } from "@/lib/solana/client"
import { useSessionToken } from "@/lib/useAuth"

export type MintQuoteData = {
  feeUsd: number
  feeLamports: number
  solUsd: number
  quotedAt: string
  networkLamports: number
  totalLamports: number
}
type Prepared = { mintRecordId: string; transaction: string; quote: MintQuoteData }
export type MintStage = "idle" | "preparing" | "quoted" | "signing" | "confirming" | "confirmed"

const friendly = (e: any): string => {
  const m = String(e?.message ?? e)
  if (/reject|denied|cancel/i.test(m)) return "You cancelled the mint. Nothing was charged."
  if (/block ?hash not found|block height exceeded|expired/i.test(m)) return "This quote expired. Please try again. Nothing was charged."
  return m
}

/**
 * Mint flow: the server prepares a transaction with its exact cost → the user
 * reviews and signs it → the server confirms the result from chain.
 */
export function useMint() {
  const sessionToken = useSessionToken()
  const { connection } = useConnection()
  const wallet = useWallet()
  const [stage, setStage] = useState<MintStage>("idle")
  const [target, setTarget] = useState<string | null>(null)
  const [prepared, setPrepared] = useState<Prepared | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [signature, setSignature] = useState<string | null>(null)

  function fail(message: string) {
    setError(message)
    setPrepared(null)
    setStage("idle")
  }

  /** Step 1. `id` identifies the item on the page the quote belongs to. */
  async function prepare(id: string, path: string, body: unknown) {
    setError(null)
    setSignature(null)
    setTarget(id)
    if (!sessionToken) return fail("Sign in first")
    if (!wallet.publicKey || !wallet.signTransaction) return fail("Connect your linked wallet first")
    setStage("preparing")
    try {
      setPrepared(await naturreApi<Prepared>(path, sessionToken, body))
      setStage("quoted")
    } catch (e) {
      fail(friendly(e))
    }
  }

  /** Step 2, after the user accepts the quote. */
  async function approve() {
    if (!prepared || !sessionToken || !wallet.publicKey || !wallet.signTransaction) return
    setStage("signing")
    try {
      const { signature: sig, resend } = await signAndSendMint(
        connection,
        { publicKey: wallet.publicKey, signTransaction: wallet.signTransaction },
        prepared.transaction,
        prepared.quote.feeLamports,
      )
      setSignature(sig)
      setStage("confirming")
      // Finality takes about 15 seconds. If this page closes first, the reconciler records the mint.
      for (let i = 0; i < 20; i++) {
        const res = await naturreApi<{ status: string }>("/api/tx/confirm", sessionToken, { mintRecordId: prepared.mintRecordId, signature: sig }).catch(() => null)
        if (res?.status === "confirmed") return setStage("confirmed")
        if (res?.status === "expired") return fail("The network did not process this mint in time. Nothing was charged. Please try again.")
        await resend()
        await new Promise((r) => setTimeout(r, 4000))
      }
      fail("Your mint was sent but is taking longer than usual to confirm. It will appear here once it is final.")
    } catch (e) {
      fail(friendly(e))
    }
  }

  function cancel() {
    setPrepared(null)
    setStage("idle")
  }

  return { stage, target, quote: prepared?.quote ?? null, error, signature, prepare, approve, cancel }
}
